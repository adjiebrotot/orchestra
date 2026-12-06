// The local server of a built site for the load measures: `pnpm load-probe` and `pnpm lighthouse`.
// It serves a folder such as `dist/` over HTTP/2 with TLS (and HTTP/1.1), and copies the answers
// of one host:
//
// - GitHub Pages (`pages`): gzip for the text types, ETag, and `Cache-Control: max-age=600`.
// - Vercel (`vercel`): brotli or gzip for the text types, ETag, the default
//   `Cache-Control: public, max-age=0, must-revalidate`, and the headers of the routes of
//   `vercel.json` for a browser request.
//
// The network of the server can delay each request and share one link rate among all bodies, so
// that the fetches of the Workers also get it (`--phone` of `pnpm load-probe`).
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync } from 'node:fs';
import type { IncomingHttpHeaders, OutgoingHttpHeaders } from 'node:http';
import { createSecureServer } from 'node:http2';
import type { Http2ServerRequest, Http2ServerResponse } from 'node:http2';
import { extname, join, normalize } from 'node:path';
import { brotliCompressSync, constants, gzipSync } from 'node:zlib';

import { ROOT } from '@pawchestra/site/ref-tree.ts';

const TEXT_TYPES = new Set(['.html', '.js', '.css', '.json', '.svg', '.txt', '.xml']);

const CONTENT_TYPES = new Map([
  ['.html', 'text/html'],
  ['.js', 'text/javascript'],
  ['.css', 'text/css'],
  ['.json', 'application/json'],
  ['.svg', 'image/svg+xml'],
  ['.txt', 'text/plain'],
  ['.xml', 'application/xml'],
  ['.wav', 'audio/wav'],
  ['.flac', 'audio/flac'],
  ['.mid', 'audio/midi'],
  ['.png', 'image/png'],
  ['.jpg', 'image/jpeg'],
  ['.webp', 'image/webp'],
]);

export interface Network {
  /** In ms. */
  readonly latencyMs: number;
  readonly bytesPerSecond: number;
}

/**
 * 60 ms of round trip x 2.75 for each request, and 9 Mbit/s x 0.9 down for all requests together.
 */
export const FAST_4G: Network = { latencyMs: 165, bytesPerSecond: (9e6 / 8) * 0.9 };

export const NO_LIMIT: Network = { latencyMs: 0, bytesPerSecond: Infinity };

const LINK_TURN_BYTES = 4096;

const BROTLI_QUALITY = 3;

type SiteHost = 'pages' | 'vercel';

const PAGES_CACHE = 'max-age=600';

const VERCEL_CACHE = 'public, max-age=0, must-revalidate';

interface VercelConfig {
  readonly routes: readonly VercelRoute[];
}

interface VercelRoute {
  /** A regular expression of the whole path. */
  readonly src?: string;
  readonly headers?: Readonly<Record<string, string>>;
  readonly has?: readonly { readonly type: string; readonly key: string }[];
  readonly handle?: string;
}

interface HeaderRule {
  readonly pattern: RegExp;
  readonly headers: readonly (readonly [string, string])[];
}

/**
 * A route with conditions does not apply, because a browser request of the load measures meets none
 * of them (design 7.4).
 */
function vercelRules(): HeaderRule[] {
  // SAFETY: vercel.json of the repository follows the schema of Vercel.
  const config = JSON.parse(readFileSync(join(ROOT, 'vercel.json'), 'utf8')) as VercelConfig;
  const end = config.routes.findIndex((route) => route.handle !== undefined);
  const routes = end === -1 ? config.routes : config.routes.slice(0, end);
  return routes.flatMap(({ src, headers, has }) =>
    src && headers && !has
      ? [
          {
            pattern: new RegExp(`^${src}$`, 'u'),
            headers: Object.entries(headers).map(
              ([key, value]) => [key.toLowerCase(), value] as const,
            ),
          },
        ]
      : [],
  );
}

interface LinkBody {
  rest: Buffer;
  readonly write: (chunk: Buffer) => void;
  readonly end: () => void;
}

type Coding = 'br' | 'gzip';

interface SiteFile {
  readonly body: Buffer;
  readonly text: boolean;
  readonly coded: Map<Coding, Buffer>;
  /** A part of the SHA-1 of the bytes. */
  readonly etag: string;
}

/**
 * The server makes its network itself, so that the fetches of the Workers also get it: each body
 * gets a turn of {@link LINK_TURN_BYTES} bytes, so that each body keeps the order of its own bytes.
 */
class SiteServer {
  readonly #root: string;
  readonly #host: SiteHost;
  readonly #rules: readonly HeaderRule[];
  readonly #latencyMs: number;
  readonly #bytesPerSecond: number;
  readonly #files = new Map<string, SiteFile>();
  readonly #bodies: LinkBody[] = [];
  #budget = 0;
  #last = performance.now();
  #pageAt = 0;
  sent = new Map<string, number>();
  timeline: [string, number, number, number][] = [];

  constructor(root: string, host: SiteHost, network: Network) {
    this.#root = root;
    this.#host = host;
    this.#rules = host === 'vercel' ? vercelRules() : [];
    this.#latencyMs = network.latencyMs;
    this.#bytesPerSecond = network.bytesPerSecond;
  }

  reset(): void {
    this.sent = new Map();
    this.timeline = [];
  }

  tick(): void {
    const now = performance.now();
    this.#budget = Math.min(
      this.#budget + ((now - this.#last) / 1000) * this.#bytesPerSecond,
      this.#bytesPerSecond * 0.02,
    );
    this.#last = now;
    while (this.#bodies.length > 0 && this.#budget >= 1) {
      for (let i = 0; i < this.#bodies.length && this.#budget >= 1;) {
        const body = this.#bodies[i];
        if (!body) {
          break;
        }
        const take = Math.min(body.rest.length, LINK_TURN_BYTES, Math.floor(this.#budget));
        body.write(body.rest.subarray(0, take));
        body.rest = body.rest.subarray(take);
        this.#budget -= take;
        if (body.rest.length === 0) {
          this.#bodies.splice(i, 1);
          body.end();
        } else {
          i++;
        }
      }
    }
  }

  /** No request waits for a compression, which would stop all other answers. */
  prepare(): void {
    const codings: readonly Coding[] = this.#host === 'vercel' ? ['br', 'gzip'] : ['gzip'];
    for (const name of readdirSync(this.#root, { recursive: true, encoding: 'utf8' })) {
      if (!TEXT_TYPES.has(extname(name))) {
        continue;
      }

      const entry = this.#file(`/${name}`);
      if (!entry) {
        continue;
      }
      for (const coding of codings) {
        codedBody(entry, coding);
      }
    }
  }

  #file(path: string): SiteFile | null {
    let file = join(this.#root, normalize(decodeURIComponent(path)));
    if (!file.startsWith(this.#root)) {
      return null;
    }
    if (existsSync(file) && statSync(file).isDirectory()) {
      file = join(file, 'index.html');
    }
    if (!existsSync(file)) {
      return null;
    }

    let entry = this.#files.get(file);
    if (!entry) {
      const body = readFileSync(file);
      entry = {
        body,
        text: TEXT_TYPES.has(extname(file)),
        coded: new Map(),
        etag: `"${createHash('sha1').update(body).digest('hex').slice(0, 16)}"`,
      };
      this.#files.set(file, entry);
    }
    return entry;
  }

  #coding(entry: SiteFile, accepted: string): Coding | null {
    if (!entry.text) {
      return null;
    }
    if (this.#host === 'vercel' && accepted.includes('br')) {
      return 'br';
    }
    return accepted.includes('gzip') ? 'gzip' : null;
  }

  serve(request: Http2ServerRequest, response: Http2ServerResponse): void {
    const path = new URL(request.url ?? '/', 'https://localhost').pathname;
    const reply = (): void => {
      this.#reply(path, request.headers, response);
    };
    if (this.#latencyMs > 0) {
      setTimeout(reply, this.#latencyMs);
    } else {
      reply();
    }
  }

  #reply(path: string, headers: IncomingHttpHeaders, response: Http2ServerResponse): void {
    const entry = this.#file(path);
    if (!entry) {
      response.writeHead(404);
      response.end();
      return;
    }

    if (path === '/') {
      this.#pageAt = performance.now();
    }
    const filePath = path.endsWith('/') ? `${path}index.html` : path;
    const replyHeaders: OutgoingHttpHeaders = {
      'content-type': CONTENT_TYPES.get(extname(filePath)) ?? 'application/octet-stream',
      'cache-control': this.#host === 'vercel' ? VERCEL_CACHE : PAGES_CACHE,
      etag: entry.etag,
    };
    for (const rule of this.#rules) {
      if (rule.pattern.test(path)) {
        for (const [name, value] of rule.headers) {
          replyHeaders[name] = value;
        }
      }
    }
    if (headers['if-none-match'] === entry.etag) {
      response.writeHead(304, replyHeaders);
      response.end();
      return;
    }

    const coding = this.#coding(entry, String(headers['accept-encoding']));
    let body = entry.body;
    if (coding) {
      body = codedBody(entry, coding);
      replyHeaders['content-encoding'] = coding;
    }
    replyHeaders['content-length'] = String(body.length);
    response.writeHead(200, replyHeaders);
    this.sent.set(path, (this.sent.get(path) ?? 0) + body.length);
    const row: [string, number, number, number] = [
      path,
      Math.round(performance.now() - this.#pageAt),
      -1,
      body.length,
    ];
    this.timeline.push(row);
    response.on('finish', () => {
      row[2] = Math.round(performance.now() - this.#pageAt);
    });
    if (this.#bytesPerSecond === Infinity) {
      response.end(body);
      return;
    }

    this.#bodies.push({
      rest: body,
      write: (chunk) => {
        response.write(chunk);
      },
      end: () => {
        response.end();
      },
    });
  }
}

function codedBody(entry: SiteFile, coding: Coding): Buffer {
  let body = entry.coded.get(coding);
  if (!body) {
    body =
      coding === 'br'
        ? brotliCompressSync(entry.body, {
            params: { [constants.BROTLI_PARAM_QUALITY]: BROTLI_QUALITY },
          })
        : gzipSync(entry.body);
    entry.coded.set(coding, body);
  }
  return body;
}

interface Certificate {
  readonly key: Buffer;
  readonly cert: Buffer;
  readonly spki: string;
}

/**
 * Chrome trusts the key, so it keeps an HTTP cache: with a certificate error, it keeps none, and a
 * repeat visit loads each file again.
 */
function certificate(): Certificate {
  const dir = join(ROOT, 'scratch', 'site-server-cert');
  const keyFile = join(dir, 'key.pem');
  const certFile = join(dir, 'cert.pem');
  if (!existsSync(certFile)) {
    mkdirSync(dir, { recursive: true });
    execFileSync('openssl', [
      'req',
      '-x509',
      '-newkey',
      'rsa:2048',
      '-nodes',
      '-subj',
      '/CN=localhost',
      '-days',
      '365',
      '-keyout',
      keyFile,
      '-out',
      certFile,
    ]);
  }

  const spki = execFileSync('sh', [
    '-c',
    `openssl x509 -in '${certFile}' -pubkey -noout | openssl pkey -pubin -outform der | openssl dgst -sha256 -binary | base64`,
  ])
    .toString()
    .trim();
  return { key: readFileSync(keyFile), cert: readFileSync(certFile), spki };
}

export interface RunningSite {
  readonly server: SiteServer;
  readonly trustFlag: string;
  readonly close: () => void;
}

interface SiteOptions {
  readonly root: string;
  readonly host: SiteHost;
  readonly network: Network;
  readonly port: number;
}

export async function startSiteServer(options: SiteOptions): Promise<RunningSite> {
  const { root, host, network, port } = options;
  const server = new SiteServer(root, host, network);
  server.prepare();
  const linkTimer = setInterval(() => {
    server.tick();
  }, 5);
  const { key, cert, spki } = certificate();
  const listener = createSecureServer({ key, cert, allowHTTP1: true }, (request, response) => {
    server.serve(request, response);
  });
  await new Promise<void>((done) => listener.listen(port, done));
  return {
    server,
    trustFlag: `--ignore-certificate-errors-spki-list=${spki}`,
    close: () => {
      clearInterval(linkTimer);
      listener.close();
    },
  };
}

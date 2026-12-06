// Usage: node tools/site/src/serve-output.ts [--port <n>]   (pnpm serve-output, after pnpm vercel-output)
//
// Serves .vercel/output/ on one local port (default 4190), so that a person checks the bundle of
// the function with no deploy (design 10.11). The bundle refuses each dev flag, so the tool gives
// it a PGlite database in memory with the migrations and one public piece of the default demo
// (seedPiece()), behind the PostgreSQL socket of @electric-sql/pglite-socket. That socket serves
// one connection, so the function gets PAWCHESTRA_DB_POOL=1. The tool also gives the function a
// random session secret and key secret, and BETTER_AUTH_URL of the local port. It applies the
// routes of config.json as Vercel does for the cases of this site: the headers, the conditions on
// a header, the phase filesystem, and the destinations, with /api and /m/ to the function. It
// prints the link of the piece. Ctrl+C stops the server and the database.
import { randomBytes } from 'node:crypto';
import { readFile, stat } from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { createServer } from 'node:http';
import { extname, join, normalize, sep } from 'node:path';
import { parseArgs } from 'node:util';
import { pathToFileURL } from 'node:url';
import { gunzipSync } from 'node:zlib';

import { DEFAULT_DEMO } from '@pawchestra/core/contract/demos.ts';
import { seedPiece } from '@pawchestra/server/db/seed.ts';
import { openSocketDatabase } from '@pawchestra/server/db/socket.ts';
import { DEV_HOST } from '@pawchestra/server/env.ts';
import { FUNCTION_DIR, FUNCTION_FILE, FUNCTION_PATH, OUTPUT_DIR } from './vercel-output.ts';

/** The default port of the server. */
const DEFAULT_PORT = 4190;

/** The folder of the static files of the output. */
const STATIC_DIR = join(OUTPUT_DIR, 'static');

/** The content type of each file extension of the site. */
const CONTENT_TYPES: ReadonlyMap<string, string> = new Map([
  ['.html', 'text/html; charset=utf-8'],
  ['.js', 'text/javascript; charset=utf-8'],
  ['.css', 'text/css; charset=utf-8'],
  ['.json', 'application/json'],
  ['.webmanifest', 'application/manifest+json'],
  ['.svg', 'image/svg+xml'],
  ['.png', 'image/png'],
  ['.jpg', 'image/jpeg'],
  ['.webp', 'image/webp'],
  ['.woff2', 'font/woff2'],
  ['.mid', 'audio/midi'],
  ['.flac', 'audio/flac'],
  ['.wasm', 'application/wasm'],
  ['.md', 'text/markdown; charset=utf-8'],
  ['.txt', 'text/plain; charset=utf-8'],
  ['.xml', 'application/xml'],
]);

/** A condition of a route on a request header. */
interface RouteCondition {
  /** The kind of the condition. This site uses only `header`. */
  readonly type: string;
  /** The name of the header. */
  readonly key: string;
  /** The pattern of the value. */
  readonly value?: string;
}

/** One route of `config.json`. */
interface Route {
  /** The pattern of the path. */
  readonly src?: string;
  /** The new path, with `$1` for the first group. */
  readonly dest?: string;
  /** A phase, such as `filesystem`. */
  readonly handle?: string;
  /** The headers of the answer. */
  readonly headers?: Readonly<Record<string, string>>;
  /** The status of the answer. */
  readonly status?: number;
  /** True to apply the next routes too. */
  readonly continue?: boolean;
  /** The conditions on the request. */
  readonly has?: readonly RouteCondition[];
}

/** The handler of the function: the Node listener of the Hono app. */
type Listener = (request: IncomingMessage, response: ServerResponse) => void;

/**
 * Makes a pattern of Vercel match the whole text.
 *
 * @param pattern The pattern.
 * @returns The regular expression.
 */
function whole(pattern: string): RegExp {
  return new RegExp(`^(?:${pattern.replace(/^\^/u, '').replace(/\$$/u, '')})$`, 'u');
}

/**
 * Gives the static file of a path, or `null`. A path of a folder gives its `index.html`.
 *
 * @param path The path of the request.
 * @returns The file, or `null` when no file has the path.
 */
async function staticFile(path: string): Promise<string | null> {
  const relative = normalize(decodeURIComponent(path)).replace(/^[/\\]+/u, '');
  const file = join(STATIC_DIR, relative);
  if (file !== STATIC_DIR && !file.startsWith(`${STATIC_DIR}${sep}`)) {
    return null;
  }
  try {
    const info = await stat(file);
    if (info.isFile()) {
      return file;
    }
    return info.isDirectory() ? await staticFile(`${path.replace(/\/$/u, '')}/index.html`) : null;
  } catch {
    return null;
  }
}

/**
 * Sends a static file with the headers of the routes.
 *
 * @param response The answer.
 * @param file The file.
 * @param headers The headers of the routes.
 * @param status The status of the routes, or 200.
 */
async function sendFile(
  response: ServerResponse,
  file: string,
  headers: Record<string, string>,
  status: number,
): Promise<void> {
  const body = await readFile(file);
  const type = CONTENT_TYPES.get(extname(file)) ?? 'application/octet-stream';
  response.writeHead(status, { 'Content-Type': type, ...headers });
  response.end(body);
}

/**
 * Answers one request with the routes of the output.
 *
 * @param routes The routes of `config.json`.
 * @param listener The function.
 * @param request The request.
 * @param response The answer.
 */
async function route(
  routes: readonly Route[],
  listener: Listener,
  request: IncomingMessage,
  response: ServerResponse,
): Promise<void> {
  let path = new URL(request.url ?? '/', 'http://localhost').pathname;
  const headers: Record<string, string> = {};
  let status = 200;
  for (const next of routes) {
    if (next.handle === 'filesystem') {
      const file = await staticFile(path);
      if (file) {
        await sendFile(response, file, headers, status);
        return;
      }
      continue;
    }
    const match = next.src === undefined ? null : whole(next.src).exec(path);
    const accepted = (next.has ?? []).every((condition) => {
      const value = request.headers[condition.key.toLowerCase()];
      const text = Array.isArray(value) ? value.join(', ') : (value ?? '');
      return condition.type === 'header' && whole(condition.value ?? '.*').test(text);
    });
    if (!match || !accepted) {
      continue;
    }

    Object.assign(headers, next.headers ?? {});
    status = next.status ?? status;
    if (next.dest !== undefined) {
      const dest = next.dest.replaceAll(
        /\$(\d+)/gu,
        (_, group: string) => match[Number(group)] ?? '',
      );
      if (dest === FUNCTION_PATH) {
        // The function gets the URL of the request, as on Vercel.
        listener(request, response);
        return;
      }
      path = dest;
    }
    if (!next.continue) {
      break;
    }
  }

  const file = await staticFile(path);
  if (file) {
    await sendFile(response, file, headers, status);
    return;
  }
  response.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
  response.end('Not found\n');
}

/**
 * Reads the bytes of a demo file of the output. The build gzips the demo files in place, so the
 * tool removes the gzip layer when the file has one.
 *
 * @param file The path of the file.
 * @returns The MIDI bytes.
 */
async function demoBytes(file: string): Promise<Uint8Array> {
  const bytes = await readFile(file);
  const gzipped = bytes[0] === 0x1f && bytes[1] === 0x8b;
  return new Uint8Array(gzipped ? gunzipSync(bytes) : bytes);
}

async function main(): Promise<void> {
  const { values } = parseArgs({ options: { port: { type: 'string' } } });
  const port = Number(values.port ?? DEFAULT_PORT);
  const site = `http://localhost:${port}`;
  try {
    await stat(join(FUNCTION_DIR, FUNCTION_FILE));
  } catch {
    console.error('The output has no function. Run pnpm vercel-output first.');
    process.exit(1);
  }

  const database = await openSocketDatabase(0);
  const demo = `${DEFAULT_DEMO}.mid`;
  const pieceId = await seedPiece(
    database.db,
    await demoBytes(join(STATIC_DIR, 'demos', demo)),
    demo,
  );
  const databaseUrl = await database.serve();
  Object.assign(process.env, {
    BETTER_AUTH_URL: site,
    BETTER_AUTH_SECRET: randomBytes(32).toString('base64url'),
    PAWCHESTRA_KEY_SECRET: randomBytes(32).toString('base64'),
    DATABASE_URL: databaseUrl,
    PAWCHESTRA_DB_POOL: '1',
  });
  for (const name of ['PAWCHESTRA_DEV_SIGN_IN', 'PAWCHESTRA_AI_FAKE', 'PAWCHESTRA_DB_DIR']) {
    delete process.env[name];
  }

  // SAFETY: the bundle of tools/site/src/vercel-output.ts exports the listener of getRequestListener().
  const bundle = (await import(pathToFileURL(join(FUNCTION_DIR, FUNCTION_FILE)).href)) as {
    default: Listener;
  };
  // SAFETY: tools/site/src/vercel-output.ts writes config.json with the routes of the output.
  const config = JSON.parse(await readFile(join(OUTPUT_DIR, 'config.json'), 'utf8')) as {
    routes: Route[];
  };
  const server = createServer((request, response) => {
    route(config.routes, bundle.default, request, response).catch(() => {
      response.writeHead(500);
      response.end();
    });
  });
  server.listen(port, DEV_HOST, () => {
    console.log(
      `Output: ${site}/ with the function ${FUNCTION_PATH} and PGlite on ${databaseUrl}.`,
    );
    console.log(`Link of the seed piece: ${site}/m/${pieceId}`);
  });

  const stop = (): void => {
    server.close();
    server.closeAllConnections();
    database.close().then(
      () => process.exit(0),
      () => process.exit(1),
    );
  };
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
}

if (import.meta.main) {
  await main();
}

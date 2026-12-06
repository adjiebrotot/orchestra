import { PIECE_EVENT, PIECE_ID_PATTERN } from '@pawchestra/core/contract/api.ts';
import type {
  PieceDetail,
  PieceSummary,
  PieceUpdate,
  ScoreAnswer,
  ScoreSave,
} from '@pawchestra/core/contract/api.ts';
import {
  ApiFailure,
  base64Text,
  getPiece,
  listPieces,
  pieceMidi,
  request,
  updatePiece,
  uploadPiece,
} from '../library/client.ts';
import { LIBRARY_TEXTS } from '../library/texts.ts';
import type { AgentContext } from './context.ts';
import { AGENT_TEXTS, saveQuestion, savedText, startedText, visibilityText } from './indicator.ts';
import { midiFileName } from './player-tools.ts';
import type { ToolRun } from './player-tools.ts';
import { failure, pageOf } from './result.ts';
import type { ToolFailure } from './result.ts';
import type { ToolName } from './specs.ts';

interface AgentPiece {
  readonly id: string;
  readonly title: string;
  readonly composer: string;
  readonly visibility: PieceSummary['visibility'];
  readonly kind: PieceSummary['kind'];
  readonly durationSec: number;
  readonly link: string;
}

function agentPiece(piece: PieceSummary): AgentPiece {
  return {
    id: piece.id,
    title: piece.title,
    composer: piece.composer,
    visibility: piece.visibility,
    kind: piece.kind,
    durationSec: Math.round(piece.durationSec * 10) / 10,
    link: new URL(`/m/${piece.id}`, location.href).href,
  };
}

/** Tells the library panel about a piece that a tool added or changed (design 12.6). */
function tellPiece(piece: PieceSummary): void {
  document.dispatchEvent(new CustomEvent(PIECE_EVENT, { detail: piece }));
}

function pieceId(text: string): string | null {
  if (PIECE_ID_PATTERN.test(text)) {
    return text;
  }
  try {
    const id = /^\/m\/([^/]+)\/?$/u.exec(new URL(text, location.href).pathname)?.[1] ?? '';
    return PIECE_ID_PATTERN.test(id) ? id : null;
  } catch {
    return null;
  }
}

/** Makes the `execute()` function of each tool of the library group (design 12.4). */
export function libraryTools(
  context: AgentContext,
  signedOut: () => void,
): ReadonlyMap<ToolName, ToolRun> {
  const { controls, indicator } = context;

  const apiFailure = (error: Error): ToolFailure => {
    if (!(error instanceof ApiFailure)) {
      console.error(error);
      return failure('server', 'The page failed. Try again later.');
    }
    switch (error.code) {
      case 'signed-out':
        signedOut();
        return failure('signed-out', 'The session ended. Ask the user to sign in again.');
      case 'not-found':
        return failure('not-found', 'The library of the user has no piece with this id.');
      case 'limit':
        return failure(
          'limit',
          'The library of the user is full. The user must delete music first.',
        );
      case 'too-large':
        return failure('too-large', 'The file is larger than the library permits (1 MB).');
      case 'rate':
        return {
          ok: false,
          error: {
            code: 'rate',
            message: 'Too many requests. Wait one minute.',
            retryAfterSec: 60,
          },
        };
      case 'file': {
        const refused = failure('file', 'The server refused the MIDI file.');
        if (error.fileError) {
          return { ok: false, error: { ...refused.error, fileError: error.fileError } };
        }
        return refused;
      }
      default:
        return failure('server', 'The server did not answer. Try again later.');
    }
  };

  const attempt = async <T>(work: Promise<T>): Promise<{ readonly value: T } | ToolFailure> => {
    try {
      return { value: await work };
    } catch (error) {
      return apiFailure(error instanceof Error ? error : new Error(String(error)));
    }
  };

  const runs: [ToolName, ToolRun][] = [
    [
      'list_my_pieces',
      async (values) => {
        const listed = await attempt(listPieces());
        if (!('value' in listed)) {
          return listed;
        }
        const rows = listed.value.map(agentPiece);
        const page = pageOf(rows, values.numbers.get('offset') ?? 0, 60);
        return { ok: true, pieces: page.rows, total: rows.length, nextOffset: page.nextOffset };
      },
    ],
    [
      'open_piece',
      async (values) => {
        const id = pieceId(values.texts.get('piece') ?? '');
        if (id === null) {
          return failure(
            'invalid',
            'The field piece must be the id of a piece or its link /m/<id>.',
          );
        }
        if (controls.editing()) {
          return failure('busy', 'The user edits a score with changes that are not saved.');
        }
        const loaded = await attempt(Promise.all([getPiece(id), pieceMidi(id)]));
        if (!('value' in loaded)) {
          return loaded;
        }
        const [detail, bytes] = loaded.value;
        let text: string | null = null;
        if (detail.kind === 'score') {
          const answer = await attempt(
            request(`/pieces/${id}/score`).then(async (r) => {
              // SAFETY: the route answers with the body of `ScoreAnswer` (design 10.6).
              return (await r.json()) as ScoreAnswer;
            }),
          );
          if ('value' in answer && answer.value.text !== null) {
            text = answer.value.text;
            context.texts.set(bytes, text);
          }
        }
        const { title, composer, sharedBy, owner, kind } = detail;
        const play = values.flags.get('play') ?? true;
        const running = play ? await context.audioRuns() : true;
        const shown = await controls.openPiece(
          { id, title, composer, sharedBy, bytes, score: null, owner, kind, text },
          play && running,
        );
        if (!shown) {
          return failure('busy', 'A later selection replaced this piece before it showed.');
        }
        indicator.show(startedText(title));
        if (play && !running) {
          context.waitForGesture();
        }
        return { ok: true, state: context.state() };
      },
    ],
    [
      'save_piece',
      async (values) => {
        const piece = context.piece();
        if (!piece) {
          return failure('no-piece', 'No piece shows on the stage.');
        }
        if (piece.source === 'demo') {
          return failure(
            'invalid',
            'A demo cannot go into a library. Save music of play_abc, play_midi, or a file of the user.',
          );
        }
        if (piece.source === 'library' && piece.id !== null) {
          const found = await attempt(getPiece(piece.id));
          if (!('value' in found)) {
            return found;
          }
          return found.value.owner
            ? { ok: true, piece: agentPiece(found.value) }
            : failure(
                'invalid',
                'This piece belongs to a different person, so the user cannot save it.',
              );
        }
        if (!context.given.has(piece.bytes)) {
          const agreed = await indicator.ask({
            className: 'agent-save',
            heading: LIBRARY_TEXTS.saveFile,
            lines: [saveQuestion(piece.title)],
            check: null,
            yes: AGENT_TEXTS.save,
          });
          if (!agreed) {
            return failure('declined', 'The user did not agree to save the file.');
          }
        }

        const upload = await attempt(
          uploadPiece({ fileName: midiFileName(piece.title), midi: base64Text(piece.bytes) }),
        );
        if (!('value' in upload)) {
          return upload;
        }
        let detail: PieceDetail = upload.value;
        const text = context.texts.get(piece.bytes);
        if (text !== undefined) {
          // The head gets the kind `score`, so the score text stays with the music (design 11.7).
          const save: ScoreSave = { parent: detail.revision, text, origin: 'manual', note: '' };
          const saved = await attempt(
            request(`/pieces/${detail.id}/revisions`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(save),
            }).then(async (answer) => {
              // SAFETY: the route answers with the body of `PieceDetail` (design 10.6).
              return (await answer.json()) as PieceDetail;
            }),
          );
          if (!('value' in saved)) {
            return saved;
          }
          detail = saved.value;
        }
        const title = values.texts.get('title');
        const composer = values.texts.get('composer');
        if (title !== undefined || composer !== undefined) {
          let update: PieceUpdate = {};
          if (title !== undefined) {
            update = { ...update, title };
          }
          if (composer !== undefined) {
            update = { ...update, composer };
          }
          const changed = await attempt(updatePiece(detail.id, update));
          if (!('value' in changed)) {
            return changed;
          }
          detail = changed.value;
        }
        // The bytes play already, so the stage only takes the title and the link.
        await controls.openPiece(
          {
            id: detail.id,
            title: detail.title,
            composer: detail.composer,
            sharedBy: null,
            bytes: piece.bytes,
            score: null,
            owner: true,
            kind: detail.kind,
            text: context.texts.get(piece.bytes) ?? null,
          },
          false,
        );
        tellPiece(detail);
        indicator.show(savedText(detail.title));
        return { ok: true, piece: agentPiece(detail) };
      },
    ],
    [
      'set_piece_visibility',
      async (values) => {
        const id = values.texts.get('id') ?? '';
        const visibility = values.texts.get('visibility') === 'public' ? 'public' : 'private';
        if (!PIECE_ID_PATTERN.test(id)) {
          return failure('not-found', 'The library of the user has no piece with this id.');
        }
        const found = await attempt(getPiece(id));
        if (!('value' in found)) {
          return found;
        }
        if (!found.value.owner) {
          return failure('not-found', 'The library of the user has no piece with this id.');
        }
        if (visibility === 'public' && found.value.visibility !== 'public') {
          const agreed = await indicator.ask({
            className: 'agent-share',
            heading: LIBRARY_TEXTS.share,
            lines: [AGENT_TEXTS.shareLine, `"${found.value.title}"`, LIBRARY_TEXTS.publicHelp],
            check: LIBRARY_TEXTS.rights,
            yes: LIBRARY_TEXTS.makePublic,
          });
          if (!agreed) {
            return failure('declined', 'The user did not make the music public.');
          }
        }
        const changed = await attempt(updatePiece(id, { visibility }));
        if (!('value' in changed)) {
          return changed;
        }
        tellPiece(changed.value);
        indicator.show(visibilityText(changed.value.title, visibility));
        return { ok: true, piece: agentPiece(changed.value) };
      },
    ],
  ];
  return new Map(runs);
}

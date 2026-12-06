import { assignSeatsSteps } from '@pawchestra/core/score/seats.ts';
import { buildTimelineSteps } from '@pawchestra/core/score/timeline.ts';
import type { SheetMusic, SheetTools } from '../sheet/sheet.ts';
import { createIcon } from '../ui/icons.ts';
import type { NoteLights } from '../ui/note-lights.ts';
import type { Ui } from '../ui/ui.ts';
import { ACCOUNTS } from './accounts.ts';
import type { LibraryHead, Piece } from './piece.ts';
import type { NoteLightsSetting, SheetSetting } from './settings.ts';
import { runSliced } from '@pawchestra/render/slices.ts';

export function sheetTools(): SheetTools {
  return {
    run: runSliced,
    timelineSteps: buildTimelineSteps,
    seatSteps: assignSeatsSteps,
    closeIcon: () => createIcon('close'),
  };
}

interface StripHost {
  onChange(): void;
  onSheetFail(): void;
  editScore(): void;
}

interface StripFrame {
  readonly piece: Piece;
  readonly names: readonly string[];
  /** In seconds. */
  readonly songSec: number;
  readonly lit: boolean;
}

/**
 * Manages the lazy note lights and sheet music strips above the bar (design 2.8, 7.2, 11.6).
 * Turning one on turns the other off.
 */
export class Strips {
  readonly #ui: Pick<Ui, 'placeNoteLights' | 'placeSheet'>;
  readonly #host: StripHost;
  #noteLightsSetting: NoteLightsSetting = 'off';
  #noteLights: NoteLights | null = null;
  #noteLightsAsked = false;
  #sheetSetting: SheetSetting = 'off';
  #sheet: SheetMusic | null = null;
  #sheetAsked = false;
  #sheetFailed = false;
  #sheetBytes: Uint8Array | null = null;
  #sheetHead: LibraryHead | null = null;

  constructor(ui: Pick<Ui, 'placeNoteLights' | 'placeSheet'>, host: StripHost) {
    this.#ui = ui;
    this.#host = host;
  }

  get noteLights(): NoteLightsSetting {
    return this.#noteLightsSetting;
  }

  get sheet(): SheetSetting {
    return this.#sheetSetting;
  }

  get sheetFailed(): boolean {
    return this.#sheetFailed;
  }

  /** In CSS pixels, or 0 while off or loading. */
  get sheetHeight(): number {
    return this.#sheetSetting === 'on' ? (this.#sheet?.height ?? 0) : 0;
  }

  toggleNoteLights(): void {
    this.setNoteLights(this.#noteLightsSetting === 'on' ? 'off' : 'on');
  }

  toggleSheet(): void {
    this.setSheet(this.#sheetSetting === 'on' ? 'off' : 'on');
  }

  setNoteLights(setting: NoteLightsSetting): void {
    this.#noteLightsSetting = setting;
    // The sheet music takes the place of the note lights (design 11.6).
    if (setting === 'on' && this.#sheetSetting === 'on') {
      this.setSheet('off');
    }
    this.#host.onChange();
    this.#noteLights?.setShown(setting === 'on');
    if (setting === 'off' || this.#noteLightsAsked) {
      return;
    }

    this.#noteLightsAsked = true;
    import('../ui/note-lights.ts')
      .then(({ NoteLights: Lights }) => {
        const lights = new Lights(window);
        this.#ui.placeNoteLights(lights.element);
        lights.setShown(this.#noteLightsSetting === 'on');
        this.#noteLights = lights;
      })
      .catch((error: Error) => {
        // A later click on "On" loads the module again.
        this.#noteLightsAsked = false;
        this.#noteLightsSetting = 'off';
        this.#host.onChange();
        reportError(error);
      });
  }

  setSheet(setting: SheetSetting): void {
    this.#sheetSetting = setting;
    this.#sheetFailed = false;
    if (setting === 'on' && this.#noteLightsSetting === 'on') {
      this.setNoteLights('off');
    }
    this.#host.onChange();
    this.#sheet?.setShown(setting === 'on');
    if (setting === 'off' || this.#sheetAsked) {
      return;
    }

    this.#sheetAsked = true;
    import('../sheet/sheet.ts')
      .then(({ SheetMusic: Sheet }) => {
        const sheet = new Sheet(
          window,
          () => {
            this.setSheet('off');
          },
          () => {
            this.#host.editScore();
          },
          sheetTools(),
        );
        this.#ui.placeSheet(sheet.element);
        sheet.setShown(this.#sheetSetting === 'on');
        this.#sheet = sheet;
      })
      .catch((error: Error) => {
        // "Try again" loads the chunk again.
        this.#sheetAsked = false;
        this.#sheetSetting = 'off';
        this.#sheetFailed = true;
        this.#host.onChange();
        this.#host.onSheetFail();
        reportError(error);
      });
  }

  draw(frame: StripFrame): void {
    const { piece, names, songSec, lit } = frame;
    this.#noteLights?.draw({ score: piece.score, names, songSec, audible: piece.audible, lit });
    this.#drawSheet(piece, names, songSec);
  }

  #drawSheet(piece: Piece, names: readonly string[], songSec: number): void {
    const sheet = this.#sheet;
    if (!sheet || this.#sheetSetting !== 'on') {
      return;
    }
    const head = piece.library;
    if (this.#sheetBytes !== piece.bytes || this.#sheetHead !== head) {
      this.#sheetBytes = piece.bytes;
      this.#sheetHead = head;
      const id = piece.libraryId;
      let text: Promise<string | null> | null = null;
      if (head?.text) {
        text = Promise.resolve(head.text);
      } else if (piece.givenText !== null) {
        text = Promise.resolve(piece.givenText);
      } else if (ACCOUNTS && id !== null && head?.kind === 'score') {
        text = import('../library/piece-client.ts').then(async (client) =>
          client.loadScoreText(id),
        );
      }
      const source = { text, editable: id !== null && head?.owner === true };
      sheet.setPiece(piece.bytes, names, source).catch(reportError);
    }
    sheet.draw({ songSec, flags: piece.flags });
  }
}

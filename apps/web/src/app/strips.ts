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

/**
 * Gives the chunk `sheet` the functions of the first download that it uses (design 11.6).
 *
 * @returns The tools.
 */
export function sheetTools(): SheetTools {
  return {
    run: runSliced,
    timelineSteps: buildTimelineSteps,
    seatSteps: assignSeatsSteps,
    closeIcon: () => createIcon('close'),
  };
}

/** The parts of the app that {@link Strips} uses. */
interface StripHost {
  /** Shows the settings and the toggles of the bar again after a change of a strip. */
  onChange(): void;
  /** Shows the message of a chunk `sheet` that did not load, with "Try again" (design 2.8). */
  onSheetFail(): void;
  /** Opens the score editor: the button "Edit the score" of the sheet music (design 11.7). */
  editScore(): void;
}

/** The frame of the strips: the current piece and the song time that the bar shows. */
interface StripFrame {
  /** The current piece. */
  readonly piece: Piece;
  /** The name of each seat of the piece, for the lanes and the staves (design 2.8, 11.6). */
  readonly names: readonly string[];
  /** The song time that the bar shows, in seconds. */
  readonly songSec: number;
  /** True after the start of the piece: the note lights light the notes that sound. */
  readonly lit: boolean;
}

/**
 * The strip above the bar: the note lights (design 2.8) and the sheet music (11.6). Each one
 * loads its module at its first use, so that the first download does not hold it (7.2). The
 * sheet music takes the place of the note lights, so a change to one turns the other off.
 */
export class Strips {
  /** The UI, which places each strip at its first use. */
  readonly #ui: Pick<Ui, 'placeNoteLights' | 'placeSheet'>;
  /** The parts of the app that the strips use. */
  readonly #host: StripHost;
  /** The value of the setting "Note lights" (design 2.8). */
  #noteLightsSetting: NoteLightsSetting = 'off';
  /** The note lights, or `null` until their module loads at the first use (design 2.8). */
  #noteLights: NoteLights | null = null;
  /** True after the start of the load of the module of the note lights. */
  #noteLightsAsked = false;
  /** The value of the setting "Sheet music" (design 11.6). */
  #sheetSetting: SheetSetting = 'off';
  /** The sheet music, or `null` until the chunk `sheet` loads at the first use (design 11.6). */
  #sheet: SheetMusic | null = null;
  /** True after the start of the load of the chunk `sheet`. */
  #sheetAsked = false;
  /** True after the chunk `sheet` did not load: "Try again" loads it again. */
  #sheetFailed = false;
  /** The bytes of the piece that the sheet music shows, or `null` for none. */
  #sheetBytes: Uint8Array | null = null;
  /** The head of the piece of a library that the sheet music shows, or `null` for none. */
  #sheetHead: LibraryHead | null = null;

  /**
   * Makes the strips with no strip shown.
   *
   * @param ui The UI, which places each strip at its first use.
   * @param host The parts of the app that the strips use.
   */
  constructor(ui: Pick<Ui, 'placeNoteLights' | 'placeSheet'>, host: StripHost) {
    this.#ui = ui;
    this.#host = host;
  }

  /** The value of the setting "Note lights" (design 2.8). */
  get noteLights(): NoteLightsSetting {
    return this.#noteLightsSetting;
  }

  /** The value of the setting "Sheet music" (design 11.6). */
  get sheet(): SheetSetting {
    return this.#sheetSetting;
  }

  /** True after the chunk `sheet` did not load: "Try again" loads it again. */
  get sheetFailed(): boolean {
    return this.#sheetFailed;
  }

  /** The height of the shown sheet music in CSS pixels, or 0 while it is off or loads. */
  get sheetHeight(): number {
    return this.#sheetSetting === 'on' ? (this.#sheet?.height ?? 0) : 0;
  }

  /** Toggles the note lights: the toggle of the bar, or the key N (design 2.4, 2.8). */
  toggleNoteLights(): void {
    this.setNoteLights(this.#noteLightsSetting === 'on' ? 'off' : 'on');
  }

  /** Toggles the sheet music: the toggle of the bar, or the key S (design 2.4, 11.6). */
  toggleSheet(): void {
    this.setSheet(this.#sheetSetting === 'on' ? 'off' : 'on');
  }

  /**
   * Shows or hides the note lights (design 2.8). The first use loads their module, so that the
   * first download does not hold it (7.2).
   *
   * @param setting The value of the setting "Note lights".
   */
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

  /**
   * Shows or hides the sheet music (design 11.6): the toggle of the bar, the key S, the setting,
   * and the button "Close the score". The first use loads the chunk `sheet`, so that the first
   * download does not hold it, and a failed load shows the message with "Try again".
   *
   * @param setting The value of the setting "Sheet music".
   */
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

  /**
   * Draws the note lights and the sheet music of a frame.
   *
   * @param frame The piece and the song time of the frame.
   */
  draw(frame: StripFrame): void {
    const { piece, names, songSec, lit } = frame;
    this.#noteLights?.draw({ score: piece.score, names, songSec, audible: piece.audible, lit });
    this.#drawSheet(piece, names, songSec);
  }

  /**
   * Gives the sheet music the frame of a song time (design 11.6). A shown strip prepares the score
   * of a new piece first, from the bytes that play.
   *
   * @param piece The current piece.
   * @param names The name of each seat of the piece.
   * @param songSec The song time that the bar shows, in seconds.
   */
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

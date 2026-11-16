import { createButton, createElement, setAttribute, setText } from '../ui/dom.ts';
import type { ModalDialog } from '../ui/modal-dialog.ts';
import { LIMITS } from './api.ts';
import type { AuthProvider, DevUser, PieceSummary, ServerConfig, Visibility } from './api.ts';
import { shareImageUrl } from './client.ts';
import type { LibraryTools } from './host.ts';
import { googleMark } from './icons.ts';
import { LIBRARY_TEXTS } from './texts.ts';

/** The time that the status of "Copy link" stays, in milliseconds, as in the settings (2.8). */
const LINK_STATUS_MS = 4000;

/** The path of the privacy page (design 7.4, 10.9). */
const PRIVACY_PATH = '/privacy';

/** The actions of the sign-in dialog. */
interface SignInActions {
  /** A click on the button of a provider. */
  readonly onProvider: (provider: AuthProvider) => void;
  /** A click on a button of the dev sign-in. */
  readonly onDevUser: (user: DevUser) => void;
}

/**
 * Creates a paragraph of the dim text of a dialog.
 *
 * @param text The text.
 * @returns The paragraph.
 */
function paragraph(text: string): HTMLParagraphElement {
  return createElement('p', '', text);
}

/**
 * Creates a field: a label or a heading, its controls, and its help lines.
 *
 * @param label The label element.
 * @param parts The controls and the help lines.
 * @returns The field.
 */
function field(label: HTMLElement, ...parts: HTMLElement[]): HTMLElement {
  const box = createElement('div', 'field');
  box.append(label, ...parts);
  return box;
}

/**
 * Creates a button with a text in one of the three kinds of design 10.2: `button-primary`,
 * `button-line`, or `button-danger`.
 *
 * @param kind The class.
 * @param text The text.
 * @returns The button.
 */
export function textButton(kind: string, text: string): HTMLButtonElement {
  const button = createButton(kind, '');
  button.textContent = text;
  return button;
}

/**
 * Creates a modal dialog of the library: a `ModalDialog` of design 2.8 with the class
 * `library-dialog`, whose body stands in a grid.
 *
 * @param tools The functions of the first download.
 * @param className The class of the dialog, also the start of the id of its heading.
 * @param heading The heading.
 * @param content The content of the body.
 * @returns The closed dialog.
 */
export function libraryDialog(
  tools: LibraryTools,
  className: string,
  heading: string,
  ...content: Element[]
): ModalDialog {
  const dialog = tools.dialog(className, heading, ...content);
  dialog.element.classList.add('library-dialog');
  return dialog;
}

/**
 * The sign-in dialog (design 10.2): one button for each provider of the server, the dev sign-in
 * of a local server, and the line about the cookie with the link to the privacy page.
 */
export class SignInDialog {
  readonly #dialog: ModalDialog;

  /**
   * Creates the closed dialog.
   *
   * @param tools The functions of the first download.
   * @param config The settings of the server.
   * @param actions The actions of the buttons.
   */
  constructor(tools: LibraryTools, config: ServerConfig, actions: SignInActions) {
    const parts: HTMLElement[] = [];
    const providers: readonly [AuthProvider, string, () => SVGSVGElement][] = [
      ['google', LIBRARY_TEXTS.google, googleMark],
      ['github', LIBRARY_TEXTS.github, () => tools.icon('github', 'github')],
    ];
    for (const [provider, text, mark] of providers) {
      if (config.providers.includes(provider)) {
        const button = textButton('provider', text);
        button.prepend(mark());
        button.addEventListener('click', () => {
          actions.onProvider(provider);
        });
        parts.push(button);
      }
    }
    if (config.devSignIn) {
      parts.push(createElement('div', 'rule-text', LIBRARY_TEXTS.localServer));
      const users: readonly [DevUser, string][] = [
        ['fox', LIBRARY_TEXTS.devFox],
        ['bear', LIBRARY_TEXTS.devBear],
      ];
      for (const [user, text] of users) {
        const button = textButton('provider dev', text);
        button.addEventListener('click', () => {
          actions.onDevUser(user);
        });
        parts.push(button);
      }
      parts.push(paragraph(LIBRARY_TEXTS.devNote));
    }
    if (parts.length === 0) {
      parts.push(paragraph(LIBRARY_TEXTS.noProvider));
    }
    const privacy = paragraph(LIBRARY_TEXTS.privacyStart);
    const link = createElement('a', '', LIBRARY_TEXTS.privacyLink);
    link.href = PRIVACY_PATH;
    privacy.append(link, '.');
    parts.push(privacy);
    this.#dialog = libraryDialog(tools, 'sign-in-dialog', LIBRARY_TEXTS.signIn, ...parts);
  }

  /** The `<dialog>` element. */
  get element(): HTMLDialogElement {
    return this.#dialog.element;
  }

  /**
   * Opens the dialog.
   *
   * @param opener The control that opens it, which gets the focus when it closes.
   */
  show(opener: HTMLElement): void {
    this.#dialog.show(opener);
  }

  /** Closes the dialog. */
  close(): void {
    this.#dialog.close();
  }
}

/**
 * A dialog that asks before a delete (design 10.2): the question, "Cancel", and the red button.
 * It is an alert dialog, because the action cannot be undone.
 */
export class ConfirmDialog {
  readonly #dialog: ModalDialog;
  readonly #question: HTMLParagraphElement;
  readonly #confirm: HTMLButtonElement;
  /** Ends the open question, or `null` while the dialog is closed. */
  #answer: ((confirmed: boolean) => void) | null = null;

  /**
   * Creates the closed dialog.
   *
   * @param tools The functions of the first download.
   * @param className The class of the dialog.
   * @param heading The heading.
   * @param confirmText The text of the red button.
   * @param cancelText The text of the button that keeps the state.
   */
  constructor(
    tools: LibraryTools,
    className: string,
    heading: string,
    confirmText: string,
    cancelText: string = LIBRARY_TEXTS.cancel,
  ) {
    this.#question = paragraph('');
    const cancel = textButton('button-line', cancelText);
    this.#confirm = textButton('button-danger', confirmText);
    const actions = createElement('div', 'modal-actions');
    actions.append(cancel, this.#confirm);
    this.#dialog = libraryDialog(tools, className, heading, this.#question, actions);
    this.#dialog.element.setAttribute('role', 'alertdialog');
    cancel.addEventListener('click', () => {
      this.#dialog.close();
    });
    this.#confirm.addEventListener('click', () => {
      this.#end(true);
      this.#dialog.close();
    });
    this.#dialog.element.addEventListener('close', () => {
      this.#end(false);
    });
  }

  /** The `<dialog>` element. */
  get element(): HTMLDialogElement {
    return this.#dialog.element;
  }

  /**
   * Gives the answer to the open question once.
   *
   * @param confirmed True after a click on the red button.
   */
  #end(confirmed: boolean): void {
    const answer = this.#answer;
    this.#answer = null;
    answer?.(confirmed);
  }

  /**
   * Opens the dialog with a question, and waits for the answer. The focus starts on "Cancel".
   *
   * @param question The question.
   * @param opener The control that opens it, which gets the focus when it closes.
   * @returns True after a click on the red button, false after "Cancel" or a close.
   */
  ask(question: string, opener: HTMLElement): Promise<boolean> {
    this.#end(false);
    setText(this.#question, question);
    return new Promise((resolve) => {
      this.#answer = resolve;
      this.#dialog.show(opener);
    });
  }
}

/** The field of the public name, with its text input. */
export interface NameField {
  /** The field: the label, the text input, and the help line. */
  readonly element: HTMLElement;
  /** The text input. */
  readonly input: HTMLInputElement;
}

/**
 * Creates the field of the public name (design 10.2): the label, the text field, and its help
 * line. A change saves the name when the field loses the focus or at Enter. The field keeps its
 * text after a failure.
 *
 * @param id The id of the text field.
 * @param onSave Saves the name: the trimmed text, or `null` for an empty field.
 * @returns The field and its text input.
 */
export function nameField(id: string, onSave: (name: string | null) => void): NameField {
  const label = createElement('label', '', LIBRARY_TEXTS.nameLabel);
  label.htmlFor = id;
  const input = createElement('input', 'text-input');
  input.id = id;
  input.maxLength = LIMITS.nameChars;
  input.addEventListener('change', () => {
    onSave(input.value.trim() || null);
  });
  input.addEventListener('keydown', (event) => {
    // The page does not get the keys of a text field, so that Escape closes only the dialog.
    event.stopPropagation();
  });
  return { element: field(label, input, paragraph(LIBRARY_TEXTS.nameHelp)), input };
}

/** The actions of the dialog "Share". */
export interface ShareActions {
  /**
   * Changes the visibility of the piece.
   *
   * @param piece The piece.
   * @param visibility The new visibility.
   * @returns The changed piece, or `null` after a failure.
   */
  readonly onVisibility: (
    piece: PieceSummary,
    visibility: Visibility,
  ) => Promise<PieceSummary | null>;
  /**
   * Makes the share image from the current view, and stores it.
   *
   * @param piece The piece.
   * @returns The image, or `null` after a failure.
   */
  readonly onImage: (piece: PieceSummary) => Promise<Blob | null>;
  /**
   * Saves the public name of the user.
   *
   * @param name The name, or `null` for none.
   */
  readonly onName: (name: string | null) => void;
}

/**
 * The dialog "Share" (design 10.2): the visibility, the link with "Copy link", the public name,
 * and the share image with "Use the current view".
 */
export class ShareDialog {
  readonly #dialog: ModalDialog;
  readonly #tools: LibraryTools;
  readonly #actions: ShareActions;
  readonly #private: HTMLButtonElement;
  readonly #public: HTMLButtonElement;
  /** The help line of the visibility, a polite live region. */
  readonly #help: HTMLParagraphElement;
  /** The checkbox of the right to share, and the button "Make public". */
  readonly #confirm: HTMLElement;
  readonly #rights: HTMLInputElement;
  readonly #makePublic: HTMLButtonElement;
  readonly #link: HTMLInputElement;
  readonly #linkStatus: HTMLElement;
  readonly #privateLine: HTMLParagraphElement;
  readonly #name: HTMLInputElement;
  readonly #preview: HTMLImageElement;
  readonly #useView: HTMLButtonElement;
  /** The address of the image that the preview shows when it is a new image in memory. */
  #previewUrl: string | null = null;
  #statusTimer: ReturnType<typeof setTimeout> | undefined;
  /** The piece of the open dialog. */
  #piece: PieceSummary | null = null;

  /**
   * Creates the closed dialog.
   *
   * @param tools The functions of the first download.
   * @param actions The actions of its controls.
   */
  constructor(tools: LibraryTools, actions: ShareActions) {
    this.#tools = tools;
    this.#actions = actions;

    const segmented = createElement('div', 'segmented');
    segmented.setAttribute('role', 'group');
    segmented.setAttribute('aria-label', LIBRARY_TEXTS.visibility);
    this.#private = textButton('', LIBRARY_TEXTS.private);
    this.#public = textButton('', LIBRARY_TEXTS.public);
    segmented.append(this.#private, this.#public);
    this.#help = paragraph('');
    this.#help.setAttribute('aria-live', 'polite');
    const rightsLabel = createElement('label', 'check');
    this.#rights = createElement('input');
    this.#rights.type = 'checkbox';
    rightsLabel.append(this.#rights, ` ${LIBRARY_TEXTS.rights}`);
    this.#makePublic = textButton('button-primary', LIBRARY_TEXTS.makePublic);
    const confirmRow = createElement('div', 'modal-actions');
    confirmRow.append(this.#makePublic);
    this.#confirm = createElement('div', 'field');
    this.#confirm.append(rightsLabel, confirmRow);
    const visibility = createElement('div', 'field');
    visibility.append(segmented, this.#help, this.#confirm);

    const linkLabel = createElement('label', '', LIBRARY_TEXTS.link);
    linkLabel.htmlFor = 'share-link';
    this.#link = createElement('input', 'text-input');
    this.#link.id = 'share-link';
    this.#link.readOnly = true;
    const copy = textButton('button-line', LIBRARY_TEXTS.copyLink);
    const linkRow = createElement('div', 'input-row');
    linkRow.append(this.#link, copy);
    this.#linkStatus = createElement('span', 'status-text');
    this.#linkStatus.setAttribute('role', 'status');
    this.#privateLine = paragraph(LIBRARY_TEXTS.privateLink);
    const link = field(linkLabel, linkRow, this.#linkStatus, this.#privateLine);

    const name = nameField('share-name', (value) => {
      actions.onName(value);
    });
    this.#name = name.input;

    this.#preview = createElement('img', 'preview');
    this.#preview.alt = '';
    this.#preview.width = 200;
    this.#preview.height = 105;
    this.#useView = textButton('button-line', LIBRARY_TEXTS.useView);
    const imageSide = createElement('div', 'field');
    imageSide.append(this.#useView, paragraph(LIBRARY_TEXTS.imageHelp));
    const imageRow = createElement('div', 'share-image');
    imageRow.append(this.#preview, imageSide);
    const image = field(createElement('span', 'label', LIBRARY_TEXTS.shareImage), imageRow);

    this.#dialog = libraryDialog(
      tools,
      'share-dialog',
      LIBRARY_TEXTS.share,
      visibility,
      link,
      name.element,
      image,
    );
    this.#dialog.element.classList.add('wide');

    this.#private.addEventListener('click', () => {
      this.#setVisibility('private');
    });
    this.#public.addEventListener('click', () => {
      this.#askPublic();
    });
    this.#rights.addEventListener('change', () => {
      this.#makePublic.disabled = !this.#rights.checked;
    });
    this.#makePublic.addEventListener('click', () => {
      this.#setVisibility('public');
    });
    copy.addEventListener('click', () => {
      this.#copyLink();
    });
    this.#useView.addEventListener('click', () => {
      this.#makeImage();
    });
    this.#dialog.element.addEventListener('close', () => {
      this.#piece = null;
    });
  }

  /** The `<dialog>` element. */
  get element(): HTMLDialogElement {
    return this.#dialog.element;
  }

  /** The piece of the open dialog, or `null`. */
  get piece(): PieceSummary | null {
    return this.#piece;
  }

  /**
   * Opens the dialog for a piece.
   *
   * @param piece The piece.
   * @param publicName The public name of the user, or `null`.
   * @param opener The control that opens it, which gets the focus when it closes.
   */
  show(piece: PieceSummary, publicName: string | null, opener: HTMLElement): void {
    this.#piece = piece;
    this.#name.value = publicName ?? '';
    setText(this.#linkStatus, '');
    this.#link.value = new URL(`/m/${piece.id}`, window.location.href).href;
    this.#showPiece(piece, false);
    this.#showImage(piece);
    this.#dialog.show(opener);
  }

  /**
   * Shows the visibility of the piece, and the parts of a change to "Public".
   *
   * @param piece The piece.
   * @param asking True while the change to "Public" waits for the checkbox and the button.
   */
  #showPiece(piece: PieceSummary, asking: boolean): void {
    const shownPublic = asking || piece.visibility === 'public';
    setAttribute(this.#private, 'aria-pressed', String(!shownPublic));
    setAttribute(this.#public, 'aria-pressed', String(shownPublic));
    // The help line of "Public" stays while the change waits, so that the user reads what the
    // checkbox and the button do.
    setText(this.#help, shownPublic ? LIBRARY_TEXTS.publicHelp : LIBRARY_TEXTS.privateHelp);
    this.#confirm.hidden = !asking;
    this.#rights.checked = false;
    this.#makePublic.disabled = true;
    this.#privateLine.hidden = piece.visibility === 'public';
  }

  /**
   * Shows the share image of the piece in the preview: the stored image, or the share image of
   * the start page for a piece with no image (design 10.4).
   *
   * @param piece The piece.
   */
  #showImage(piece: PieceSummary): void {
    if (this.#previewUrl) {
      URL.revokeObjectURL(this.#previewUrl);
      this.#previewUrl = null;
    }
    this.#preview.src = piece.hasShareImage ? shareImageUrl(piece) : '/share.jpg';
  }

  /** Shows the checkbox and the button of a change to "Public". */
  #askPublic(): void {
    const piece = this.#piece;
    if (piece?.visibility === 'private') {
      this.#showPiece(piece, true);
      this.#rights.focus();
    }
  }

  /**
   * Changes the visibility. The first change to "Public" also makes the share image.
   *
   * @param visibility The new visibility.
   */
  #setVisibility(visibility: Visibility): void {
    const piece = this.#piece;
    if (!piece) {
      return;
    }
    if (piece.visibility === visibility) {
      this.#showPiece(piece, false);
      return;
    }
    this.#makePublic.disabled = true;
    this.#actions
      .onVisibility(piece, visibility)
      .then((changed) => {
        if (this.#piece?.id !== piece.id) {
          return;
        }
        const shown = changed ?? piece;
        this.#piece = shown;
        this.#showPiece(shown, false);
        if (changed?.visibility === 'public' && !changed.hasShareImage) {
          this.#makeImage();
        }
      })
      .catch(reportError);
  }

  /** Copies the link, or opens the share sheet of a touch device (design 2.2). */
  #copyLink(): void {
    const touch = window.matchMedia('(pointer: coarse)').matches;
    const title = this.#piece?.title ?? document.title;
    this.#tools
      .shareLink(navigator, this.#link.value, title, touch)
      .then((result) => {
        clearTimeout(this.#statusTimer);
        setText(this.#linkStatus, this.#tools.shareStatusText(result));
        this.#statusTimer = setTimeout(() => {
          setText(this.#linkStatus, '');
        }, LINK_STATUS_MS);
      })
      .catch(reportError);
  }

  /** Makes the share image from the current view, and shows it in the preview. */
  #makeImage(): void {
    const piece = this.#piece;
    if (!piece) {
      return;
    }
    this.#useView.disabled = true;
    this.#actions
      .onImage(piece)
      .then((image) => {
        this.#useView.disabled = false;
        if (!image || this.#piece?.id !== piece.id) {
          return;
        }
        this.#piece = { ...this.#piece, hasShareImage: true };
        if (this.#previewUrl) {
          URL.revokeObjectURL(this.#previewUrl);
        }
        this.#previewUrl = URL.createObjectURL(image);
        this.#preview.src = this.#previewUrl;
      })
      .catch(reportError);
  }
}

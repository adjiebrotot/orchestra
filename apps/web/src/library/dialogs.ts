import { createButton, createElement, setText } from '../ui/dom.ts';
import type { ModalDialog } from '../ui/modal-dialog.ts';
import { LIMITS, REPORT_REASONS } from '@pawchestra/core/contract/api.ts';
import type {
  AuthProvider,
  DevUser,
  PieceSummary,
  PieceUpdate,
  ReportReason,
  ServerConfig,
} from '@pawchestra/core/contract/api.ts';
import { shareImageUrl } from './client.ts';
import type { LibraryTools } from './host.ts';
import { googleMark, libraryIcon } from './icons.ts';
import { DISCOVER_TEXTS, LIBRARY_TEXTS, REPORT_TEXTS, reportText } from './texts.ts';

/** In milliseconds (design 2.8). */
const LINK_STATUS_MS = 4000;

const PRIVACY_PATH = '/privacy';

interface SignInActions {
  readonly onProvider: (provider: AuthProvider) => Promise<void>;
  readonly onDevUser: (user: DevUser) => Promise<void>;
}

function paragraph(text: string): HTMLParagraphElement {
  return createElement('p', '', text);
}

function field(label: HTMLElement, ...parts: HTMLElement[]): HTMLElement {
  const box = createElement('div', 'field');
  box.append(label, ...parts);
  return box;
}

/** Keeps the keys of a text field from the page, so that Escape closes only the dialog (design 2.4). */
function keepKeys(input: HTMLElement): void {
  input.addEventListener('keydown', (event) => {
    event.stopPropagation();
  });
}

function showStatus(
  line: HTMLElement,
  text: string,
  timer: ReturnType<typeof setTimeout> | undefined,
): ReturnType<typeof setTimeout> {
  clearTimeout(timer);
  setText(line, text);
  return setTimeout(() => {
    setText(line, '');
  }, LINK_STATUS_MS);
}

export function textButton(kind: string, text: string): HTMLButtonElement {
  const button = createButton(kind, '');
  button.textContent = text;
  return button;
}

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

/** The sign-in dialog (design 10.2). */
export class SignInDialog {
  readonly #dialog: ModalDialog;
  readonly #reason: HTMLParagraphElement;
  /** `null` when the server has no provider that leaves the page. */
  readonly #note: HTMLParagraphElement | null = null;
  readonly #buttons: HTMLButtonElement[] = [];

  constructor(tools: LibraryTools, config: ServerConfig, actions: SignInActions) {
    this.#reason = createElement('p', 'lead');
    const parts: HTMLElement[] = [this.#reason];
    const providers: readonly [AuthProvider, string, () => SVGSVGElement][] = [
      ['google', LIBRARY_TEXTS.google, googleMark],
      ['github', LIBRARY_TEXTS.github, () => tools.icon('github', 'github')],
    ];
    for (const [provider, text, mark] of providers) {
      if (config.providers.includes(provider)) {
        const button = textButton('provider', text);
        button.prepend(mark());
        button.addEventListener('click', () => {
          this.#wait(actions.onProvider(provider));
        });
        this.#buttons.push(button);
        parts.push(button);
      }
    }
    if (config.providers.length > 0) {
      this.#note = paragraph('');
      parts.push(paragraph(LIBRARY_TEXTS.newAccount), this.#note);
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
          this.#wait(actions.onDevUser(user));
        });
        this.#buttons.push(button);
        parts.push(button);
      }
      parts.push(paragraph(LIBRARY_TEXTS.devNote));
    }
    if (this.#buttons.length === 0) {
      parts.push(paragraph(LIBRARY_TEXTS.noProvider));
    }
    const privacy = paragraph(LIBRARY_TEXTS.privacyStart);
    const link = createElement('a', '', LIBRARY_TEXTS.privacyLink);
    link.href = PRIVACY_PATH;
    privacy.append(link, '.');
    parts.push(privacy);
    this.#dialog = libraryDialog(tools, 'sign-in-dialog', LIBRARY_TEXTS.signIn, ...parts);
  }

  get element(): HTMLDialogElement {
    return this.#dialog.element;
  }

  #wait(done: Promise<void>): void {
    for (const button of this.#buttons) {
      button.disabled = true;
    }
    done
      .finally(() => {
        for (const button of this.#buttons) {
          button.disabled = false;
        }
      })
      .catch(reportError);
  }

  show(opener: HTMLElement, reason: string, note: string | null): void {
    setText(this.#reason, reason);
    if (this.#note) {
      setText(this.#note, note ?? '');
      this.#note.hidden = note === null;
    }
    this.#dialog.show(opener);
    this.#buttons[0]?.focus();
  }

  close(): void {
    this.#dialog.close();
  }
}

/** A dialog that asks before a delete (design 10.2). */
export class ConfirmDialog {
  readonly #dialog: ModalDialog;
  readonly #question: HTMLParagraphElement;
  readonly #confirm: HTMLButtonElement;
  #answer: ((confirmed: boolean) => void) | null = null;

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

  get element(): HTMLDialogElement {
    return this.#dialog.element;
  }

  #end(confirmed: boolean): void {
    const answer = this.#answer;
    this.#answer = null;
    answer?.(confirmed);
  }

  ask(question: string, opener: HTMLElement): Promise<boolean> {
    this.#end(false);
    setText(this.#question, question);
    return new Promise((resolve) => {
      this.#answer = resolve;
      this.#dialog.show(opener);
    });
  }
}

interface NameField {
  readonly element: HTMLElement;
  readonly input: HTMLInputElement;
}

/** Creates the field of the public name (design 10.2). */
export function nameField(
  id: string,
  onSave: (name: string | null) => Promise<boolean>,
): NameField {
  const label = createElement('label', '', LIBRARY_TEXTS.nameLabel);
  label.htmlFor = id;
  const input = createElement('input', 'text-input');
  input.id = id;
  input.maxLength = LIMITS.nameChars;
  input.autocomplete = 'off';
  const status = createElement('span', 'status-text');
  status.setAttribute('role', 'status');
  let timer: ReturnType<typeof setTimeout> | undefined;
  input.addEventListener('change', () => {
    onSave(input.value.trim() || null)
      .then((saved) => {
        if (saved) {
          timer = showStatus(status, LIBRARY_TEXTS.saved, timer);
        }
      })
      .catch(reportError);
  });
  keepKeys(input);
  const help = paragraph(LIBRARY_TEXTS.nameHelp);
  return { element: field(label, input, help, status), input };
}

interface ShareActions {
  readonly onUpdate: (piece: PieceSummary, update: PieceUpdate) => Promise<PieceSummary | null>;
  readonly onImage: (piece: PieceSummary) => Promise<Blob | null>;
  readonly onName: (name: string | null) => Promise<boolean>;
}

/** The dialog "Share" (design 10.2). */
export class ShareDialog {
  readonly #dialog: ModalDialog;
  readonly #tools: LibraryTools;
  readonly #actions: ShareActions;
  readonly #stateIcon: HTMLElement;
  readonly #stateName: HTMLElement;
  readonly #stateHelp: HTMLElement;
  readonly #privateParts: HTMLElement;
  readonly #rights: HTMLInputElement;
  readonly #makePublic: HTMLButtonElement;
  readonly #publicParts: HTMLElement;
  readonly #link: HTMLInputElement;
  readonly #copy: HTMLButtonElement;
  readonly #linkStatus: HTMLElement;
  readonly #listed: HTMLInputElement;
  readonly #listedStatus: HTMLElement;
  readonly #name: HTMLInputElement;
  readonly #preview: HTMLImageElement;
  readonly #useView: HTMLButtonElement;
  readonly #makePrivate: HTMLButtonElement;
  #previewUrl: string | null = null;
  #linkTimer: ReturnType<typeof setTimeout> | undefined;
  #listedTimer: ReturnType<typeof setTimeout> | undefined;
  #piece: PieceSummary | null = null;

  constructor(tools: LibraryTools, actions: ShareActions) {
    this.#tools = tools;
    this.#actions = actions;

    this.#stateIcon = createElement('span', 'state-icon');
    this.#stateIcon.setAttribute('aria-hidden', 'true');
    this.#stateName = createElement('strong', '');
    this.#stateHelp = createElement('span', '');
    const stateText = createElement('p', 'state-text');
    stateText.setAttribute('aria-live', 'polite');
    stateText.append(this.#stateName, this.#stateHelp);
    const state = createElement('div', 'share-state');
    state.append(this.#stateIcon, stateText);

    const rightsLabel = createElement('label', 'check');
    this.#rights = createElement('input');
    this.#rights.type = 'checkbox';
    rightsLabel.append(this.#rights, ` ${LIBRARY_TEXTS.rights}`);
    this.#makePublic = textButton('button-primary', LIBRARY_TEXTS.makePublic);
    const publicRow = createElement('div', 'modal-actions');
    publicRow.append(this.#makePublic);
    this.#privateParts = createElement('div', 'field');
    this.#privateParts.append(paragraph(LIBRARY_TEXTS.shareHow), rightsLabel, publicRow);

    const linkLabel = createElement('label', '', LIBRARY_TEXTS.link);
    linkLabel.htmlFor = 'share-link';
    this.#link = createElement('input', 'text-input');
    this.#link.id = 'share-link';
    this.#link.readOnly = true;
    this.#link.addEventListener('focus', () => {
      this.#link.select();
    });
    keepKeys(this.#link);
    this.#copy = textButton('button-primary', LIBRARY_TEXTS.copyLink);
    this.#copy.prepend(libraryIcon('link'));
    const linkRow = createElement('div', 'input-row');
    linkRow.append(this.#link, this.#copy);
    this.#linkStatus = createElement('span', 'status-text');
    this.#linkStatus.setAttribute('role', 'status');
    const link = field(linkLabel, linkRow, this.#linkStatus);

    const listedLabel = createElement('label', 'check');
    this.#listed = createElement('input');
    this.#listed.type = 'checkbox';
    this.#listed.setAttribute('aria-describedby', 'share-listed-help');
    listedLabel.append(this.#listed, ` ${LIBRARY_TEXTS.listed}`);
    const listedHelp = paragraph(LIBRARY_TEXTS.listedHelp);
    listedHelp.id = 'share-listed-help';
    this.#listedStatus = createElement('span', 'status-text');
    this.#listedStatus.setAttribute('role', 'status');
    const listed = createElement('div', 'field');
    listed.append(listedLabel, listedHelp, this.#listedStatus);

    const name = nameField('share-name', (value) => actions.onName(value));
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

    this.#makePrivate = textButton('button-line', LIBRARY_TEXTS.makePrivate);
    this.#makePrivate.prepend(libraryIcon('lock'));
    const privateRow = createElement('div', 'share-end');
    privateRow.append(this.#makePrivate);

    this.#publicParts = createElement('div', 'share-public');
    this.#publicParts.append(link, listed, name.element, image, privateRow);

    this.#dialog = libraryDialog(
      tools,
      'share-dialog',
      LIBRARY_TEXTS.share,
      state,
      this.#privateParts,
      this.#publicParts,
    );
    this.#dialog.element.classList.add('wide');

    this.#rights.addEventListener('change', () => {
      this.#makePublic.disabled = !this.#rights.checked;
    });
    this.#makePublic.addEventListener('click', () => {
      this.#update({ visibility: 'public' });
    });
    this.#makePrivate.addEventListener('click', () => {
      this.#update({ visibility: 'private' });
    });
    this.#listed.addEventListener('change', () => {
      this.#update({ listed: this.#listed.checked });
    });
    this.#copy.addEventListener('click', () => {
      this.#copyLink();
    });
    this.#useView.addEventListener('click', () => {
      this.#makeImage();
    });
    this.#dialog.element.addEventListener('close', () => {
      this.#piece = null;
    });
  }

  get element(): HTMLDialogElement {
    return this.#dialog.element;
  }

  get piece(): PieceSummary | null {
    return this.#piece;
  }

  show(piece: PieceSummary, publicName: string | null, opener: HTMLElement): void {
    this.#piece = piece;
    this.#name.value = publicName ?? '';
    setText(this.#linkStatus, '');
    setText(this.#listedStatus, '');
    this.#link.value = new URL(`/m/${piece.id}`, window.location.href).href;
    this.#showPiece(piece);
    this.#showImage(piece);
    this.#dialog.show(opener);
    this.#focusMain(piece);
  }

  #showPiece(piece: PieceSummary): void {
    const shared = piece.visibility === 'public';
    this.#stateIcon.replaceChildren(libraryIcon(shared ? 'globe' : 'lock'));
    this.#dialog.element.classList.toggle('is-public', shared);
    setText(this.#stateName, shared ? LIBRARY_TEXTS.public : LIBRARY_TEXTS.private);
    setText(this.#stateHelp, shared ? LIBRARY_TEXTS.publicHelp : LIBRARY_TEXTS.privateHelp);
    this.#privateParts.hidden = shared;
    this.#publicParts.hidden = !shared;
    this.#rights.checked = false;
    this.#makePublic.disabled = true;
    this.#makePrivate.disabled = false;
    this.#listed.disabled = false;
    this.#listed.checked = piece.listed;
  }

  #focusMain(piece: PieceSummary): void {
    if (piece.visibility === 'public') {
      this.#copy.focus();
    } else {
      this.#rights.focus();
    }
  }

  #showImage(piece: PieceSummary): void {
    if (this.#previewUrl) {
      URL.revokeObjectURL(this.#previewUrl);
      this.#previewUrl = null;
    }
    this.#preview.src = piece.hasShareImage ? shareImageUrl(piece) : '/share.jpg';
  }

  #update(update: PieceUpdate): void {
    const piece = this.#piece;
    if (!piece) {
      return;
    }
    this.#makePublic.disabled = true;
    this.#makePrivate.disabled = true;
    this.#listed.disabled = true;
    this.#actions
      .onUpdate(piece, update)
      .then((changed) => {
        if (this.#piece?.id !== piece.id) {
          return;
        }
        const shown = changed ?? piece;
        this.#piece = shown;
        this.#showPiece(shown);
        if (!changed) {
          return;
        }
        if (update.visibility !== undefined) {
          this.#focusMain(changed);
        }
        if (update.listed !== undefined) {
          const text = changed.listed ? LIBRARY_TEXTS.nowListed : LIBRARY_TEXTS.notListed;
          this.#listedTimer = showStatus(this.#listedStatus, text, this.#listedTimer);
          this.#listed.focus();
        }
        if (changed.visibility === 'public' && !changed.hasShareImage) {
          this.#makeImage();
        }
      })
      .catch(reportError);
  }

  #copyLink(): void {
    const touch = window.matchMedia('(pointer: coarse)').matches;
    const title = this.#piece?.title ?? document.title;
    this.#tools
      .shareLink(navigator, this.#link.value, title, touch)
      .then((result) => {
        const text = this.#tools.shareStatusText(result);
        this.#linkTimer = showStatus(this.#linkStatus, text, this.#linkTimer);
      })
      .catch(reportError);
  }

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

/** The dialog "Rename" (design 10.2). */
export class DetailsDialog {
  readonly #dialog: ModalDialog;
  readonly #title: HTMLInputElement;
  readonly #composer: HTMLInputElement;
  readonly #error: HTMLElement;
  readonly #save: HTMLButtonElement;
  #piece: PieceSummary | null = null;

  constructor(
    tools: LibraryTools,
    onSave: (piece: PieceSummary, title: string, composer: string) => Promise<boolean>,
  ) {
    const titleLabel = createElement('label', '', LIBRARY_TEXTS.title);
    titleLabel.htmlFor = 'details-title';
    this.#title = createElement('input', 'text-input');
    this.#title.id = 'details-title';
    this.#title.maxLength = LIMITS.titleChars;
    this.#title.autocomplete = 'off';
    const composerLabel = createElement('label', '', LIBRARY_TEXTS.composer);
    composerLabel.htmlFor = 'details-composer';
    this.#composer = createElement('input', 'text-input');
    this.#composer.id = 'details-composer';
    this.#composer.maxLength = LIMITS.titleChars;
    this.#composer.autocomplete = 'off';
    this.#error = createElement('p', 'form-error');
    this.#error.setAttribute('role', 'alert');
    this.#error.hidden = true;
    const cancel = textButton('button-line', LIBRARY_TEXTS.cancel);
    this.#save = textButton('button-primary', LIBRARY_TEXTS.save);
    this.#save.type = 'submit';
    const actions = createElement('div', 'modal-actions');
    actions.append(cancel, this.#save);
    const form = createElement('form', 'form');
    form.noValidate = true;
    form.append(
      field(titleLabel, this.#title),
      field(composerLabel, this.#composer),
      this.#error,
      actions,
    );
    this.#dialog = libraryDialog(tools, 'details-dialog', LIBRARY_TEXTS.rename, form);
    keepKeys(this.#title);
    keepKeys(this.#composer);
    cancel.addEventListener('click', () => {
      this.#dialog.close();
    });
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      const piece = this.#piece;
      const title = this.#title.value.trim();
      if (!piece || this.#save.disabled) {
        return;
      }
      if (!title) {
        this.#error.hidden = false;
        this.#title.focus();
        return;
      }
      this.#error.hidden = true;
      this.#save.disabled = true;
      onSave(piece, title, this.#composer.value.trim())
        .then((saved) => {
          this.#save.disabled = false;
          if (saved) {
            this.#dialog.close();
          }
        })
        .catch(reportError);
    });
  }

  get element(): HTMLDialogElement {
    return this.#dialog.element;
  }

  show(piece: PieceSummary, opener: HTMLElement): void {
    this.#piece = piece;
    this.#title.value = piece.title;
    this.#composer.value = piece.composer;
    setText(this.#error, LIBRARY_TEXTS.noTitle);
    this.#error.hidden = true;
    this.#save.disabled = false;
    this.#dialog.show(opener);
    this.#title.focus();
    this.#title.select();
  }
}

export interface ReportedPiece {
  readonly id: string;
  readonly title: string;
}

/**
 * The dialog "Report this music" (design 10.2, 10.8). The report holds no free text, so that a
 * report needs no moderation.
 */
export class ReportDialog {
  readonly #dialog: ModalDialog;
  readonly #question: HTMLElement;
  readonly #reasons: HTMLInputElement[] = [];
  readonly #send: HTMLButtonElement;
  #piece: ReportedPiece | null = null;

  constructor(
    tools: LibraryTools,
    onSend: (piece: ReportedPiece, reason: ReportReason) => Promise<boolean>,
  ) {
    const group = createElement('fieldset', 'reasons');
    this.#question = createElement('legend', '');
    group.append(this.#question);
    for (const reason of REPORT_REASONS) {
      const label = createElement('label', 'check');
      const input = createElement('input');
      input.type = 'radio';
      input.name = 'report-reason';
      input.value = reason;
      input.addEventListener('change', () => {
        this.#send.disabled = false;
      });
      label.append(input, ` ${REPORT_TEXTS[reason]}`);
      this.#reasons.push(input);
      group.append(label);
    }
    const cancel = textButton('button-line', LIBRARY_TEXTS.cancel);
    this.#send = textButton('button-primary', DISCOVER_TEXTS.reportSend);
    const actions = createElement('div', 'modal-actions');
    actions.append(cancel, this.#send);
    this.#dialog = libraryDialog(
      tools,
      'report-dialog',
      DISCOVER_TEXTS.reportHeading,
      group,
      actions,
    );
    cancel.addEventListener('click', () => {
      this.#dialog.close();
    });
    this.#send.addEventListener('click', () => {
      const piece = this.#piece;
      const reason = REPORT_REASONS.find(
        (value) => this.#reasons.find((input) => input.checked)?.value === value,
      );
      if (!piece || !reason) {
        return;
      }
      this.#send.disabled = true;
      onSend(piece, reason)
        .then((sent) => {
          this.#send.disabled = false;
          if (sent) {
            this.#dialog.close();
          }
        })
        .catch(reportError);
    });
  }

  get element(): HTMLDialogElement {
    return this.#dialog.element;
  }

  show(piece: ReportedPiece, opener: HTMLElement): void {
    this.#piece = piece;
    setText(this.#question, reportText(piece.title));
    for (const input of this.#reasons) {
      input.checked = false;
    }
    this.#send.disabled = true;
    this.#dialog.show(opener);
    this.#reasons[0]?.focus();
  }
}

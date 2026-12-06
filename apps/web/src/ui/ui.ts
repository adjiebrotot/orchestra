import type { DemoId } from '@pawchestra/core/contract/demos.ts';
import type { AppPage } from '../app/pages.ts';
import type { SeatFlag } from '../app/seat-flags.ts';
import { ACCOUNTS } from '../app/accounts.ts';
import { CLOSE_CREDITS_LABEL, CREDITS_TEXT, licensesUrl } from '../app/credits.ts';
import { REPOSITORY_LABEL } from '@pawchestra/core/contract/page-title.ts';
import { DRAG_HINT_TEXT, TURN_HINT_TEXT } from '../app/camera-mode.ts';
import { PHONE_LAYOUT_QUERY } from '../app/phone-layout.ts';
import { SHARE_TEXT, shareLink, shareStatusText } from '../app/share-link.ts';
import { isWideLayout } from '../app/wide-layout.ts';
import type { ScreenBox } from '@pawchestra/core/shots/frame.ts';
import { Bar } from './bar.ts';
import type { BarActions } from './bar.ts';
import { Credits } from './credits.ts';
import { DemoList } from './demo-list.ts';
import { createButton, createElement } from './dom.ts';
import { Drawer } from './drawer.ts';
import { createIcon } from './icons.ts';
import { DropOverlay } from './drop-overlay.ts';
import { EndCard } from './end-card.ts';
import { FilePicker } from './file-picker.ts';
import { FirstScreen } from './first-screen.ts';
import { MessageBox } from './message-box.ts';
import { ModalDialog } from './modal-dialog.ts';
import { Postcard } from './postcard.ts';
import type { VenueChange } from './postcard.ts';
import { SeatList } from './seat-list.ts';
import { Settings } from './settings.ts';
import type { SettingsActions } from './settings.ts';
import { Title } from './title.ts';
import { TitleCard } from './title-card.ts';
import { Tooltips } from './tooltip.ts';
import { TopNav } from './top-nav.ts';

/** In milliseconds, as in `ui.css`. */
const STAGE_FADE_MS = 150;

const PICK_LABEL_MS = 2000;

const SHOW_STAGE_TEXT = 'Show the stage';

function createPage(page: Exclude<AppPage, 'stage'>): HTMLElement {
  const element = createElement('main', 'page');
  element.id = `page-${page}`;
  element.tabIndex = -1;
  element.hidden = true;
  return element;
}

const LINK_STATUS_MS = 4000;

interface UiActions extends BarActions, SettingsActions {
  readonly onResetView: () => void;
  readonly onFirstPlay: () => void;
  readonly onWatchFilm: () => void;
  readonly onSelectDemo: (id: DemoId) => void;
  readonly onSelectFile: () => void;
  readonly onPage: (page: AppPage) => void;
  readonly onSignIn: (opener: HTMLElement) => void;
  readonly onSaveFile: (button: HTMLButtonElement) => void;
  readonly onNextDemo: () => void;
  readonly onFile: (file: File) => void;
  readonly onSeatFlag: (seatIndex: number, flag: SeatFlag) => void;
  readonly onRetry: () => void;
  readonly onCloseMessage: () => void;
}

/**
 * The UI over the canvas (design 2.3, 2.8). The DOM order gives the focus order of design 2.8:
 * the title, the bar, then the drawer.
 */
export class Ui {
  readonly title: Title;
  readonly titleCard = new TitleCard();
  readonly endCard: EndCard;
  readonly firstScreen: FirstScreen;
  readonly bar: Bar;
  readonly message: MessageBox;
  readonly drawer: Drawer;
  readonly demoList: DemoList;
  readonly #topNav: TopNav | null = null;
  readonly #pages: Readonly<Record<Exclude<AppPage, 'stage'>, HTMLElement>> | null = null;
  readonly seatList: SeatList;
  readonly settings: Settings;
  readonly credits = new Credits(licensesUrl(import.meta.env.BASE_URL));
  readonly #creditsDialog: ModalDialog;
  readonly #dropOverlay: DropOverlay;
  readonly #tooltips: Tooltips;
  readonly #dragHint = createElement('div', 'drag-hint', DRAG_HINT_TEXT);
  readonly #resetView: HTMLButtonElement;
  readonly #pickLabel = createElement('div', 'pick-label');
  #pickTimer: ReturnType<typeof setTimeout> | undefined;
  readonly #phone: MediaQueryList;
  #covers = 0;
  readonly #postcard: Postcard;

  /** Sets `--sheet-height` in CSS pixels (design 11.6). */
  showSheetHeight(height: number): void {
    this.#sheetHeight = this.#showPixels('--sheet-height', this.#sheetHeight, height);
  }

  readonly #root: HTMLElement;
  readonly #parent: HTMLElement;
  #letterboxHeight = 0;
  #letterboxBottom = 0;
  #letterboxWidth = 0;
  #noteLightsHeight = 0;
  #sheetHeight = 0;

  constructor(
    parent: HTMLElement,
    actions: UiActions,
    volume: number,
    canFullScreen: boolean,
    target: Window,
  ) {
    this.#root = parent.ownerDocument.documentElement;
    this.#parent = parent;
    // The static title of index.html stays in its place (design 2.8, 7.2).
    this.title = new Title(parent.querySelector<HTMLElement>(':scope > header.title'));
    this.#tooltips = new Tooltips(target);
    this.#tooltips.attach(this.title.repositoryLink, () => REPOSITORY_LABEL);
    // The close button gives the focus to the drawer button, as the Escape key does (design 2.4).
    this.drawer = new Drawer(() => {
      this.drawer.setOpen(false);
      this.bar.focusDrawerButton();
    });
    this.bar = new Bar(actions, volume, canFullScreen, this.#tooltips);
    this.endCard = new EndCard({ onPlayAgain: actions.onPlay, onNext: actions.onNextDemo });
    this.firstScreen = new FirstScreen(
      actions.onFirstPlay,
      () => {
        this.#openDemoList();
      },
      actions.onWatchFilm,
      () => {
        this.bar.focusPlay();
      },
    );
    this.message = new MessageBox({
      onRetry: actions.onRetry,
      onClose: actions.onCloseMessage,
      focusAfterClose: () => {
        this.bar.focusPlay();
      },
    });
    this.demoList = new DemoList(
      actions.onSelectDemo,
      actions.onSelectFile,
      ACCOUNTS ? actions.onSaveFile : null,
    );
    // The file button stands below the demo list, because it also selects a piece (design 2.8).
    const picker = new FilePicker(actions.onFile);
    this.drawer.addTab('demos', 'Music', this.demoList.element, picker.element);
    if (ACCOUNTS) {
      // With the server, the top nav holds the logo and the links of the pages (design 2.3).
      this.#topNav = new TopNav(this.title.logo, import.meta.env.BASE_URL, actions);
      this.#topNav.show('stage');
      this.#pages = { discover: createPage('discover'), create: createPage('create') };
      const stageButton = createButton('stage-button', '');
      stageButton.append(createElement('span', '', SHOW_STAGE_TEXT), createIcon('chevron'));
      stageButton.addEventListener('click', () => {
        actions.onPage('stage');
      });
      this.bar.addStageButton(stageButton);
    }
    this.seatList = new SeatList(actions.onSeatFlag, this.#tooltips, () => {
      this.drawer.focusTab('seats');
    });
    this.settings = new Settings(actions);
    this.#postcard = new Postcard(target);
    // The postcard stands over the canvas and below the rest of the UI (design 2.8).
    const stage = parent.querySelector(':scope > #stage');
    if (stage) {
      stage.after(this.#postcard.element);
    } else {
      parent.prepend(this.#postcard.element);
    }
    // A pointer or the focus on the setting "Scene" loads the pictures of the backs of the cards.
    const preload = (event: Event): void => {
      if (event.target instanceof Element && event.target.closest('.has-pictures')) {
        this.#postcard.preload();
      }
    };
    this.settings.element.addEventListener('pointerover', preload);
    this.settings.element.addEventListener('focusin', preload);
    this.drawer.addTab('seats', 'Seats', this.seatList.element);
    // The link "Credits" is a button, because it opens a dialog and goes to no page (design 2.8).
    this.#creditsDialog = new ModalDialog(
      'credits-dialog',
      CREDITS_TEXT,
      CLOSE_CREDITS_LABEL,
      this.credits.element,
    );
    const creditsLink = createButton('text-link', '');
    creditsLink.textContent = CREDITS_TEXT;
    creditsLink.setAttribute('aria-haspopup', 'dialog');
    creditsLink.addEventListener('click', () => {
      this.#creditsDialog.show(creditsLink);
    });
    const creditsLine = createElement('div', 'credits-line');
    creditsLine.append(creditsLink);
    // "Share" stands in the top nav, beside the account (design 2.2). A build with no nav keeps it
    // below the composer.
    const share = this.#createShare(target);
    if (this.#topNav) {
      this.#topNav.addShare(share);
    } else {
      this.title.addShare(share);
    }
    this.drawer.addTab('settings', 'Settings', this.settings.element, creditsLine);
    // A wide window opens the drawer at start, at the tab "Music" (design 2.8).
    if (isWideLayout(target.innerWidth, target.innerHeight)) {
      this.drawer.setOpen(true);
    }
    this.#dropOverlay = new DropOverlay(target, actions.onFile);
    // On a phone, the "Playback" group of the tab "Settings" holds two controls of the bar (2.8).
    const phone = target.matchMedia(PHONE_LAYOUT_QUERY);
    this.#phone = phone;
    const placePlayback = (): void => {
      this.bar.placePlayback(phone.matches ? this.settings.playback : null);
    };
    phone.addEventListener('change', placePlayback);
    placePlayback();
    // A move of the static title would paint its text again, as a later contentful paint.
    if (this.title.element.parentElement !== parent) {
      parent.append(this.title.element);
    }
    this.#resetView = createButton('reset-view', '');
    this.#resetView.append(createIcon('reset-view'), createElement('span', '', 'Reset view'));
    this.#resetView.hidden = true;
    this.#resetView.addEventListener('click', actions.onResetView);
    // The hint is for a pointer, and a keyboard does not drag, so a screen reader skips it.
    this.#dragHint.setAttribute('aria-hidden', 'true');
    this.#dragHint.hidden = true;
    // A screen reader also hears the seat of a click on a player.
    this.#pickLabel.setAttribute('role', 'status');
    this.#pickLabel.hidden = true;
    // `ui.css` shows the hint only in Cinematic mode on a touch screen in portrait (design 2.5).
    const turnHint = createElement('p', 'turn-hint', TURN_HINT_TEXT);
    turnHint.setAttribute('aria-hidden', 'true');
    if (this.#topNav && this.#pages) {
      // The nav and the pages come first in the focus order, before the title (design 2.8).
      this.title.element.before(this.#topNav.element, this.#pages.discover, this.#pages.create);
    }
    parent.append(
      this.titleCard.element,
      this.#dragHint,
      this.#resetView,
      this.#pickLabel,
      turnHint,
      this.endCard.element,
      this.firstScreen.element,
      this.bar.element,
      this.message.element,
      this.drawer.element,
      this.#creditsDialog.element,
      this.#dropOverlay.element,
      this.#tooltips.element,
    );
  }

  #createShare(target: Window): HTMLElement {
    const button = createButton('share', 'Share the link of this piece');
    button.append(createIcon('share'));
    // The top nav shows only the icon. The title of a build with no server also shows the text.
    if (!this.#topNav) {
      button.append(createElement('span', 'share-text', SHARE_TEXT));
    }
    this.#tooltips.attach(button, () => 'Share the link of this piece');
    const status = createElement('span', 'link-status');
    status.setAttribute('aria-live', 'polite');
    let timer: ReturnType<typeof setTimeout> | undefined;
    button.addEventListener('click', () => {
      const touch = target.matchMedia('(pointer: coarse)').matches;
      shareLink(target.navigator, target.location.href, target.document.title, touch)
        .then((result) => {
          clearTimeout(timer);
          status.textContent = shareStatusText(result);
          timer = setTimeout(() => {
            status.textContent = '';
          }, LINK_STATUS_MS);
        })
        .catch(reportError);
    });
    const group = createElement('div', 'share-line');
    group.append(button, status);
    return group;
  }

  /** Covers the stage with the postcard or a fade before a build (design 2.8). */
  coverStage(change: VenueChange | null = null): Promise<void> {
    this.#covers += 1;
    const turned = change ? this.#postcard.cover(change, this.#freeBox()) : null;
    if (turned) {
      // The canvas hides behind the dark of the card, so the test tools see the build.
      return turned.then(() => {
        document.body.classList.add('is-building');
      });
    }
    document.body.classList.add('is-building');
    return new Promise((resolve) => {
      setTimeout(() => {
        requestAnimationFrame(() => {
          resolve();
        });
      }, STAGE_FADE_MS);
    });
  }

  /**
   * Shows the stage again after a build. The cover stays for two more frames, so that the first
   * render of the new scene, with its uploads to the GPU, also happens behind it.
   */
  uncoverStage(): void {
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        this.#covers = Math.max(0, this.#covers - 1);
        if (this.#covers === 0) {
          document.body.classList.remove('is-building');
          this.#postcard.uncover();
        }
      });
    });
  }

  /** Gives the uncovered part of the window in CSS pixels, for the postcard (design 2.8). */
  #freeBox(): ScreenBox {
    const view = this.#parent.ownerDocument.documentElement;
    let top = 0;
    let right = view.clientWidth;
    let bottom = view.clientHeight;
    if (this.drawer.open) {
      const drawer = this.drawer.element.getBoundingClientRect();
      if (this.#phone.matches) {
        bottom = Math.min(bottom, drawer.top);
      } else {
        right = Math.min(right, drawer.left);
      }
    }
    const bar = this.bar.element.getBoundingClientRect();
    // A bar that hides moves out of the window, so its box does not limit the card.
    if (bar.height > 0 && bar.top > bottom / 2) {
      bottom = Math.min(bottom, bar.top);
    }
    if (this.#topNav) {
      top = Math.max(top, this.#topNav.element.getBoundingClientRect().bottom);
    }
    return { left: 0, top, right, bottom };
  }

  #openDemoList(): void {
    this.drawer.showTab('demos');
    this.drawer.setOpen(true);
    this.demoList.element.scrollTop = 0;
    this.demoList.focusCurrent();
  }

  showPage(page: AppPage, focus: boolean): void {
    const pages = this.#pages;
    if (!pages) {
      return;
    }
    if (page === 'stage') {
      delete document.body.dataset['page'];
    } else {
      document.body.dataset['page'] = page;
      this.drawer.setOpen(false);
    }
    pages.discover.hidden = page !== 'discover';
    pages.create.hidden = page !== 'create';
    this.#topNav?.show(page);
    if (focus && page !== 'stage') {
      pages[page].focus({ preventScroll: true });
    }
  }

  openCredits(opener: HTMLElement): void {
    this.#creditsDialog.show(opener);
  }

  placeLibrary(create: HTMLElement, discover: HTMLElement, account: HTMLElement): void {
    this.#pages?.create.append(create);
    this.#pages?.discover.append(discover);
    this.#topNav?.account.append(account);
  }

  placeNoteLights(strip: HTMLElement): void {
    this.#parent.insertBefore(strip, this.titleCard.element);
  }

  placeSheet(strip: HTMLElement): void {
    this.#parent.insertBefore(strip, this.titleCard.element);
  }

  /** Sets `--note-lights-height` in CSS pixels (design 2.8). */
  showNoteLightsHeight(height: number): void {
    if (height > 0) {
      this.#noteLightsHeight = this.#showPixels(
        '--note-lights-height',
        this.#noteLightsHeight,
        height,
      );
    }
  }

  /** `point` is in CSS pixels (design 2.3). */
  showPickLabel(text: string, point: { readonly x: number; readonly y: number }): void {
    const label = this.#pickLabel;
    label.textContent = text;
    label.style.left = `${Math.round(point.x)}px`;
    label.style.top = `${Math.round(point.y)}px`;
    label.hidden = false;
    clearTimeout(this.#pickTimer);
    this.#pickTimer = setTimeout(() => {
      label.hidden = true;
    }, PICK_LABEL_MS);
  }

  showDragHint(shown: boolean): void {
    if (this.#dragHint.hidden === shown) {
      this.#dragHint.hidden = !shown;
    }
  }

  showResetView(shown: boolean): void {
    if (this.#resetView.hidden !== shown) {
      return;
    }
    if (!shown && this.#resetView === document.activeElement) {
      this.bar.focusPlay();
    }
    this.#resetView.hidden = !shown;
  }

  get panelHovered(): boolean {
    return this.title.hovered || this.drawer.hovered;
  }

  get panelFocused(): boolean {
    return this.title.focusShown || this.drawer.focusShown;
  }

  showPanels(shown: boolean): void {
    if (this.#parent.classList.contains('is-ui-hidden') !== shown) {
      return;
    }
    this.#parent.classList.toggle('is-ui-hidden', !shown);
    if (!shown) {
      this.#tooltips.hide();
    }
  }

  /** Sets the Cinematic mode letterbox bar sizes in CSS pixels (design 2.3, 2.5). */
  showLetterbox(height: number, bottom: number, width: number): void {
    this.#letterboxHeight = this.#showPixels('--letterbox', this.#letterboxHeight, height);
    this.#letterboxBottom = this.#showPixels('--letterbox-bottom', this.#letterboxBottom, bottom);
    this.#letterboxWidth = this.#showPixels('--letterbox-side', this.#letterboxWidth, width);
  }

  #showPixels(name: string, shown: number, size: number): number {
    const rounded = Math.round(size * 2) / 2;
    if (rounded !== shown) {
      this.#root.style.setProperty(name, `${rounded}px`);
    }
    return rounded;
  }

  closeSheetAfterSelection(): void {
    if (this.#phone.matches) {
      this.closeDrawer();
    }
  }

  closeDrawer(): void {
    const refocus = this.drawer.focused;
    this.drawer.setOpen(false);
    if (refocus) {
      this.bar.focusDrawerButton();
    }
  }

  /**
   * Moves focus to the drawer button only when the drawer held keyboard focus; pointer focus
   * blurs so that the bar hides during play, no tooltip stays, and Space pauses (design 2.3, 2.8).
   */
  closeDrawerForFilm(): void {
    const focused = this.drawer.focused;
    const keyboard = this.drawer.keyboardFocused;
    const active = document.activeElement;
    if (focused && !keyboard && active instanceof HTMLElement) {
      active.blur();
    }
    this.drawer.setOpen(false);
    if (keyboard) {
      this.bar.focusDrawerButton();
    }
  }
}

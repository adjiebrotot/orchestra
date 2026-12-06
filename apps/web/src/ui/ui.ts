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

/** The time of the fade of the stage before a build, in milliseconds, as in `ui.css`. */
const STAGE_FADE_MS = 150;

/** The time that the label of a clicked player stays, in milliseconds (design 2.3). */
const PICK_LABEL_MS = 2000;

/** The text of the button of the bar that goes back to the stage from a page (design 2.3). */
const SHOW_STAGE_TEXT = 'Show the stage';

/**
 * Creates the empty element of a page of the top nav (design 2.3). It takes the focus after a
 * click on its link, and it is not in the Tab order.
 *
 * @param page The page.
 * @returns The hidden page.
 */
function createPage(page: Exclude<AppPage, 'stage'>): HTMLElement {
  const element = createElement('main', 'page');
  element.id = `page-${page}`;
  element.tabIndex = -1;
  element.hidden = true;
  return element;
}

/** The time that the status of "Share" stays, in milliseconds (design 2.8). */
const LINK_STATUS_MS = 4000;

/** The actions of all controls of the UI. */
interface UiActions extends BarActions, SettingsActions {
  /** A click on "Reset view" over the stage (design 2.5). */
  readonly onResetView: () => void;
  /** A click on the play button of the first screen. */
  readonly onFirstPlay: () => void;
  /** A click on "Watch as a film" of the first screen: the piece starts in Cinematic mode. */
  readonly onWatchFilm: () => void;
  /** A click on a row of the demo list. */
  readonly onSelectDemo: (id: DemoId) => void;
  /** A click on the row of the last file of the user. */
  readonly onSelectFile: () => void;
  /** A click on a link of the top nav or on "Show the stage" (design 2.3). */
  readonly onPage: (page: AppPage) => void;
  /** A click on "Sign in" of the top nav (design 10.2). */
  readonly onSignIn: (opener: HTMLElement) => void;
  /** A click on "Save to the library" of the row of the last file of the user (design 10.2). */
  readonly onSaveFile: (button: HTMLButtonElement) => void;
  /** A click on "Next: {title}" of the end card. */
  readonly onNextDemo: () => void;
  /** A file that the user selected with the file button or dropped on the page. */
  readonly onFile: (file: File) => void;
  /** A click on the mute or the solo button of a seat. */
  readonly onSeatFlag: (seatIndex: number, flag: SeatFlag) => void;
  /** A click on "Try again" in the message of a failure. */
  readonly onRetry: () => void;
  /** A click on the close button of the message, or the Escape key in it. */
  readonly onCloseMessage: () => void;
}

/**
 * The UI over the canvas (design 2.3, 2.8): the title, the first screen, the bar, the drawer with
 * the tabs "Music" (the demo list and the file button), "Seats" (the section size and the seat
 * list), and "Settings" (the settings and the link "Credits"), the credits dialog, the message,
 * and the drop overlay. The DOM order gives the focus order of 2.8: the title, the bar, then the
 * drawer. The play button of the first screen comes before the bar, and the buttons of a message
 * come after it.
 */
export class Ui {
  readonly title: Title;
  /** The title card of Cinematic mode at the song start (design 2.8). */
  readonly titleCard = new TitleCard();
  /** The end card at the song end (design 2.8). */
  readonly endCard: EndCard;
  readonly firstScreen: FirstScreen;
  readonly bar: Bar;
  readonly message: MessageBox;
  readonly drawer: Drawer;
  readonly demoList: DemoList;
  /** The top nav, or `null` in a build with no server (design 2.3). */
  readonly topNav: TopNav | null = null;
  /**
   * The full-width pages "Discover" and "Create" below the top nav, or `null` in a build with no
   * server (design 2.3, 10.2). The chunk `library` fills them.
   */
  readonly #pages: Readonly<Record<Exclude<AppPage, 'stage'>, HTMLElement>> | null = null;
  readonly seatList: SeatList;
  readonly settings: Settings;
  readonly credits = new Credits(licensesUrl(import.meta.env.BASE_URL));
  /** The modal dialog that holds the credits (design 2.8). */
  readonly #creditsDialog: ModalDialog;
  readonly #dropOverlay: DropOverlay;
  readonly #tooltips: Tooltips;
  /** The hint "Drag to look around" above the bar in Free mode (design 2.8). */
  readonly #dragHint = createElement('div', 'drag-hint', DRAG_HINT_TEXT);
  /** The button "Reset view" over the stage, after a change of the view in Free mode (2.5). */
  readonly #resetView: HTMLButtonElement;
  /** The label of the seat of a clicked player (design 2.3). */
  readonly #pickLabel = createElement('div', 'pick-label');
  #pickTimer: ReturnType<typeof setTimeout> | undefined;
  readonly #phone: MediaQueryList;
  /** The number of builds that cover the stage now. */
  #covers = 0;
  /** The postcard of a change of the venue (design 2.8). */
  readonly #postcard: Postcard;
  /** The root element of the page, which holds the sizes of the letterbox bars. */
  /**
   * Gives the CSS the height of the strip of the sheet music, `--sheet-height` (design 11.6). The
   * play button of the first screen stands above the strip. It writes the DOM only on a change.
   *
   * @param height The height of the strip, in CSS pixels, or 0 while the strip does not show.
   */
  showSheetHeight(height: number): void {
    this.#sheetHeight = this.#showPixels('--sheet-height', this.#sheetHeight, height);
  }

  readonly #root: HTMLElement;
  /** The element that holds the UI, which gets the class `is-ui-hidden`. */
  readonly #parent: HTMLElement;
  /** The height of the top bar of the letterbox that the page shows, in CSS pixels. */
  #letterboxHeight = 0;
  /** The height of the bottom bar of the letterbox that the page shows, in CSS pixels. */
  #letterboxBottom = 0;
  /** The width of each side bar of the letterbox that the page shows, in CSS pixels. */
  #letterboxWidth = 0;
  /** The height of the roll of the note lights that the page shows, in CSS pixels. */
  #noteLightsHeight = 0;
  /** The height of the strip of the sheet music that the page shows, in CSS pixels. */
  #sheetHeight = 0;

  /**
   * Creates the UI and adds it to a parent element.
   *
   * @param parent The element that gets the UI, after the canvas.
   * @param actions The actions of the controls.
   * @param volume The position of the volume slider at start, from 0 to 100.
   * @param canFullScreen False if the browser has no full screen for the page.
   * @param target The window that gets the drags of files, with the media query of the phone
   *   layout and the size of the wide layout.
   */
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
      this.topNav = new TopNav(this.title.logo, import.meta.env.BASE_URL, actions);
      this.topNav.show('stage');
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
    if (this.topNav) {
      this.topNav.addShare(share);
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
    if (this.topNav && this.#pages) {
      // The nav and the pages come first in the focus order, before the title (design 2.8).
      this.title.element.before(this.topNav.element, this.#pages.discover, this.#pages.create);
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

  /**
   * Creates the button "Share" and its status line (design 2.2, 2.8). A
   * touch device opens the share sheet of the system, and another device copies the link into the
   * clipboard. The status line is a polite live region, and it clears after
   * {@link LINK_STATUS_MS}.
   *
   * @param target The window of the page.
   * @returns The button and its status line.
   */
  #createShare(target: Window): HTMLElement {
    const button = createButton('share', 'Share the link of this piece');
    button.append(createIcon('share'));
    // The top nav shows only the icon. The title of a build with no server also shows the text.
    if (!this.topNav) {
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

  /**
   * Covers the stage before the app builds a new scene, and waits until a frame shows the cover
   * (design 2.8). The build then stops the frames behind the cover. A change of the venue turns
   * the postcard. Each other build, and a change with reduced motion or with no copy of a frame,
   * fades the stage to the page background. With reduced motion, the stage hides at once.
   *
   * @param change The change of the venue, or `null` for another build.
   * @returns A promise that resolves when the stage is covered.
   */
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
   * render of the new scene, with its uploads to the GPU, also happens behind it. Then the
   * postcard grows into the live view.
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

  /**
   * Gives the part of the window that no panel covers, for the postcard (design 2.8): the window
   * above the bar, below the top nav, and beside the open drawer, or above the open sheet of a
   * phone.
   *
   * @returns The box, in CSS pixels.
   */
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
    if (this.topNav) {
      top = Math.max(top, this.topNav.element.getBoundingClientRect().bottom);
    }
    return { left: 0, top, right, bottom };
  }

  /**
   * Opens the drawer at the demo list, and gives the focus to the row of the current demo (design
   * 2.8). The button "Select music" of the first screen uses it.
   */
  #openDemoList(): void {
    this.drawer.showTab('demos');
    this.drawer.setOpen(true);
    this.demoList.element.scrollTop = 0;
    this.demoList.focusCurrent();
  }

  /**
   * Shows a page of the top nav over the stage, or the stage (design 2.3). A page closes the
   * drawer, and the bar shows "Show the stage" in place of the buttons of the view. The page gets the focus, so that a screen reader starts at its heading.
   *
   * @param page The page.
   * @param focus True to give the focus to the page.
   */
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
    this.topNav?.show(page);
    if (focus && page !== 'stage') {
      pages[page].focus({ preventScroll: true });
    }
  }

  /**
   * Opens the credits dialog (design 2.8): the link "Credits" of the footer of a page.
   *
   * @param opener The control that gets the focus after the dialog.
   */
  openCredits(opener: HTMLElement): void {
    this.#creditsDialog.show(opener);
  }

  /**
   * Puts the pages "Create" and "Discover" into their elements `main`, and the account into the
   * top nav (design 2.3, 10.2). The chunk `library` makes them, so the app gives them here.
   *
   * @param create The page "Create", `CreatePage.element`.
   * @param discover The page "Discover", `DiscoverPage.element`.
   * @param account The account button, `LibraryPanel.account`.
   */
  placeLibrary(create: HTMLElement, discover: HTMLElement, account: HTMLElement): void {
    this.#pages?.create.append(create);
    this.#pages?.discover.append(discover);
    this.topNav?.account.append(account);
  }

  /**
   * Puts the strip of the note lights on the page, below each other part of the UI (design 2.8).
   * The module of the lights loads at the first use, so the app gives the strip here.
   *
   * @param strip The strip, `NoteLights.element`.
   */
  placeNoteLights(strip: HTMLElement): void {
    this.#parent.insertBefore(strip, this.titleCard.element);
  }

  /**
   * Puts the strip of the sheet music on the page, below each other part of the UI (design
   * 11.6). The chunk `sheet` loads at the first use, so the app gives the strip here.
   *
   * @param strip The strip, `SheetMusic.element`.
   */
  placeSheet(strip: HTMLElement): void {
    this.#parent.insertBefore(strip, this.titleCard.element);
  }

  /**
   * Gives the CSS the height of the roll of the note lights, `--note-lights-height` (design 2.8).
   * The roll has one lane for each seat, so a new piece changes it. It writes the DOM only on a
   * change.
   *
   * @param height The height of the roll, in CSS pixels, or 0 while the lights do not show.
   */
  showNoteLightsHeight(height: number): void {
    if (height > 0) {
      this.#noteLightsHeight = this.#showPixels(
        '--note-lights-height',
        this.#noteLightsHeight,
        height,
      );
    }
  }

  /**
   * Shows the seat of a clicked player above the point of the click for 2 s (design 2.3), for
   * example "Violins 1, 4 rabbits".
   *
   * @param text The text.
   * @param point The point of the click on the page, in CSS pixels.
   */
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

  /**
   * Shows or hides the hint "Drag to look around" (design 2.8).
   *
   * @param shown True to show it.
   */
  showDragHint(shown: boolean): void {
    if (this.#dragHint.hidden === shown) {
      this.#dragHint.hidden = !shown;
    }
  }

  /**
   * Shows or hides the button "Reset view" over the stage (design 2.5, 2.8). The bar keeps its
   * focus when the button hides under the keyboard focus.
   *
   * @param shown True to show it.
   */
  showResetView(shown: boolean): void {
    if (this.#resetView.hidden !== shown) {
      return;
    }
    if (!shown && this.#resetView === document.activeElement) {
      this.bar.focusPlay();
    }
    this.#resetView.hidden = !shown;
  }

  /** True while the pointer is over a control of the title or over the open drawer. */
  get panelHovered(): boolean {
    return this.title.hovered || this.drawer.hovered;
  }

  /** True while a control of the title or the drawer shows the focus of the keyboard. */
  get panelFocused(): boolean {
    return this.title.focusShown || this.drawer.focusShown;
  }

  /**
   * Shows or hides the panels: the open drawer and the tooltips (design 2.3). The title always
   * shows. The hidden panels keep their place, their state, and their place in the focus order, so
   * that the drawer comes back open, and a Tab shows them again. They ignore the pointer, so that
   * the first tap only shows them. They fade in 0.2 s, at once with reduced motion.
   *
   * @param shown True to show them.
   */
  showPanels(shown: boolean): void {
    if (this.#parent.classList.contains('is-ui-hidden') !== shown) {
      return;
    }
    this.#parent.classList.toggle('is-ui-hidden', !shown);
    if (!shown) {
      this.#tooltips.hide();
    }
  }

  /**
   * Gives the CSS the sizes of the bars of the letterbox of Cinematic mode (design 2.3, 2.5):
   * `--letterbox`, the height of the top bar, `--letterbox-bottom`, the height of the bottom bar,
   * and `--letterbox-side`, the width of each side bar. A strip above the bar makes the bottom bar
   * higher. The title stands at the top-left corner of the frame. The bar of the controls keeps
   * its place. It writes the DOM only when a size changes by half a pixel or more.
   *
   * @param height The height of the top bar, in CSS pixels: 0 for none.
   * @param bottom The height of the bottom bar, in CSS pixels: 0 for none.
   * @param width The width of each side bar, in CSS pixels: 0 for none.
   */
  showLetterbox(height: number, bottom: number, width: number): void {
    this.#letterboxHeight = this.#showPixels('--letterbox', this.#letterboxHeight, height);
    this.#letterboxBottom = this.#showPixels('--letterbox-bottom', this.#letterboxBottom, bottom);
    this.#letterboxWidth = this.#showPixels('--letterbox-side', this.#letterboxWidth, width);
  }

  /**
   * Writes a size into a CSS variable of the root, rounded to half a pixel, when the rounded size
   * differs from the shown size.
   *
   * @param name The name of the CSS variable.
   * @param shown The size that the page shows, in CSS pixels.
   * @param size The new size, in CSS pixels.
   * @returns The rounded size, which the page now shows.
   */
  #showPixels(name: string, shown: number, size: number): number {
    const rounded = Math.round(size * 2) / 2;
    if (rounded !== shown) {
      this.#root.style.setProperty(name, `${rounded}px`);
    }
    return rounded;
  }

  /**
   * Closes the sheet of the phone layout after a selection in it, so that the new piece shows
   * (design 2.8). The drawer of a wider screen stays open, so that the user can select again. The
   * drawer button gets the focus that the sheet held, as after the Escape key.
   */
  closeSheetAfterSelection(): void {
    if (this.#phone.matches) {
      this.closeDrawer();
    }
  }

  /**
   * Closes the drawer (design 2.4, 2.8). The drawer button gets the focus that the drawer held, so
   * that the focus does not fall back to the page.
   */
  closeDrawer(): void {
    const refocus = this.drawer.focused;
    this.drawer.setOpen(false);
    if (refocus) {
      this.bar.focusDrawerButton();
    }
  }

  /**
   * Closes the drawer at the change to Cinematic mode (design 2.3, 2.8). The drawer button gets
   * the focus only when the focus in the drawer came from the keyboard. A focus from a click goes
   * away, so that the bar hides during play, no tooltip stays on the film, and Space plays and
   * pauses.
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

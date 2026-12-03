import type { ReportReason } from './api.ts';

/** The texts of the library screens (design 10.2). */
export const LIBRARY_TEXTS = {
  heading: 'Your library',
  signIn: 'Sign in',
  newAccount: 'No account yet? The first sign-in makes one.',
  signInIntro: 'Sign in to make music with AI, to save your MIDI files, and to share your music.',
  signInToMake: 'Sign in to make music with AI.',
  signInToSave: 'Sign in to save this file to your library.',
  signInToReport: 'Sign in to report this music.',
  signInKeepsFile:
    'Your file stays in this browser during the sign-in. It goes to the server only after you sign in.',
  signedInUploadAgain:
    'You are signed in, but the browser did not keep your file. To save it, select "Upload a MIDI file".',
  google: 'Continue with Google',
  github: 'Continue with GitHub',
  devFox: 'Dev sign-in: Fox',
  devBear: 'Dev sign-in: Bear',
  devNote: 'Only a local server shows the dev sign-in.',
  localServer: 'Local server',
  privacyStart: 'The sign-in sets a cookie for your session. Read the ',
  privacyLink: 'privacy page',
  noProvider: 'The sign-in is not set up on this server.',
  signInFailed: 'The sign-in did not finish. Try again.',
  loading: 'Loading your library',
  loadFailed: 'The library did not load. Check the connection.',
  tryAgain: 'Try again',
  empty: 'Your library is empty.',
  emptyHelp: 'Make music with AI, or upload a MIDI file. Your music then shows here.',
  upload: 'Upload a MIDI file',
  uploadHint: 'An uploaded file goes to the server. Your music stays private until you share it.',
  search: 'Search your library',
  private: 'Private',
  public: 'Public',
  inDiscover: 'In Discover',
  share: 'Share',
  editScore: 'Edit the score',
  changeWithAi: 'Change with AI',
  versions: 'Versions',
  aiKeys: 'AI keys',
  rename: 'Rename',
  title: 'Title',
  composer: 'Composer (optional)',
  noTitle: 'Give the music a title.',
  save: 'Save',
  download: 'Download the MIDI file',
  delete: 'Delete',
  cancel: 'Cancel',
  saveFile: 'Save to the library',
  uploadTooLarge: 'This file is larger than 1 MB. The library keeps files of at most 1 MB.',
  uploadFailed: 'The upload did not finish. Check the connection.',
  full: 'Your library is full. Delete music to add more.',
  account: 'Account',
  publicName: 'Public name',
  signOut: 'Sign out',
  deleteAccount: 'Delete account',
  deleteAccountText: 'Delete your account and all your music? You cannot undo this.',
  privateHelp: 'Only you can open this music.',
  shareHow: 'To share this music, make it public. You then get a link for other people.',
  publicHelp: 'Each person with the link can open this music.',
  rights: 'I have the right to share this music.',
  makePublic: 'Make public',
  makePrivate: 'Make private',
  link: 'Link',
  copyLink: 'Copy link',
  listed: 'Show in Discover',
  listedHelp: 'The list Discover shows this music to each visitor.',
  nowListed: 'Discover now shows this music.',
  notListed: 'Discover does not show this music now.',
  nameLabel: 'Public name (optional)',
  nameHelp: 'It shows with your public music. With no name, the music shows no person.',
  saved: 'Saved',
  shareImage: 'Share image',
  useView: 'Use the current view',
  imageHelp: 'The image shows in the preview of the link.',
  missing: 'No music is at this link. It can be private or deleted.',
  sessionEnded: 'Your session ended. Sign in again.',
  serverFailed: 'The server did not answer. Try again.',
} as const;

/** The texts of the pages "Discover" and "Create" of the top nav (design 2.3, 10.2). */
export const PAGE_TEXTS = {
  discover: 'Discover',
  discoverLead: 'Find music to watch on the stage: the classics, and the music that people share.',
  search: 'Search by title, composer, or name',
  featured: 'Featured',
  featuredLine: 'Of a spring morning: a short, bright piece for the full orchestra.',
  featuredAlt:
    'The orchestra of animals on the stage. The bear conducts, and the polar bear plays the piano.',
  playOnStage: 'Play on the stage',
  classics: 'Classics',
  community: 'From the community',
  communityNote: 'The newest first',
  makeHeading: 'Make your own music',
  makeText:
    'Describe a piece in a few words, or upload a MIDI file. The orchestra plays it on the stage, and you can share it here.',
  makeAlt: 'Rabbits play the violin on the stage, beside a fox.',
  goToCreate: 'Go to Create',
  footer: 'An orchestra of animals plays classical music. It also plays your MIDI file.',
  openSource: 'Open source',
  credits: 'Credits',
  privacy: 'Privacy',
  noClassic: 'No classic piece has this text.',
  create: 'Create',
  createLead: 'Make new music for the orchestra, and keep your music in one place.',
  brassAlt: 'A rhino plays the tuba beside the pandas of the trombone section.',
  uploadHelp: 'It goes to your library, and it stays private until you share it.',
  columns: ['Title', 'Visibility', 'Length', 'Changed'],
  edit: 'Edit',
  createHeading: 'Make music for the orchestra',
  createIntro:
    'Describe a piece in a few words, or upload a MIDI file. The animals play it on the stage, and you can share it in Discover.',
  signInToStart: 'Sign in to start',
  privateNote: 'Your music stays private until you share it.',
  introAlt: 'Foxes and rabbits play the violin on the stage.',
  howItWorks: 'How it works',
  steps: [
    {
      title: 'Describe the music',
      text: 'Write a few words, such as “a happy waltz for flute and strings”. Or upload a MIDI file.',
      alt: 'A cat plays the violin.',
    },
    {
      title: 'The orchestra plays it',
      text: 'The AI writes the notes in about one minute. Then each animal plays its part on the stage.',
      alt: 'The full orchestra of animals on the stage.',
    },
    {
      title: 'Change it, and share it',
      text: 'Change the notes in the score editor, or ask for a change in words. Then share it in Discover.',
      alt: 'A rhino plays the tuba beside the pandas.',
    },
  ],
} as const;

/**
 * Gives the name of the button "Edit" of a row of the library (design 10.2).
 *
 * @param title The title of the piece.
 * @returns For example "Edit Morning".
 */
export function editText(title: string): string {
  return `Edit ${title}`;
}

/**
 * Gives the count of the classics (design 2.3).
 *
 * @param count The number of pieces.
 * @returns For example "18 pieces".
 */
export function pieceCountText(count: number): string {
  return count === 1 ? '1 piece' : `${count} pieces`;
}

/** The texts of the list "Discover" and of a report (design 10.2). */
export const DISCOVER_TEXTS = {
  intro: 'Music that other people shared.',
  search: 'Search by title, composer, or name',
  loading: 'Loading Discover',
  loadFailed: 'Discover did not load. Check the connection.',
  empty: 'Discover has no music yet.',
  emptyHelp: 'To add your music, open Share in your library, and select "Show in Discover".',
  showMore: 'Show more',
  gone: 'This music is not public now.',
  report: 'Report',
  reportHeading: 'Report this music',
  reportSend: 'Send the report',
  reported: 'Thank you. The project owner will check this music.',
} as const;

/** The text of each reason of a report (design 10.2). */
export const REPORT_TEXTS: Readonly<Record<ReportReason, string>> = {
  rights: 'It uses music with no right to share it',
  offensive: 'Its title or its name is offensive',
  spam: 'It is spam',
  other: 'It has a different problem',
};

/**
 * Gives the text of the dialog "Delete" (design 10.2).
 *
 * @param title The title of the piece.
 * @returns The question.
 */
export function deleteText(title: string): string {
  return `Delete "${title}" and all its versions? You cannot undo this.`;
}

/**
 * Gives the status line of the library after the AI made a piece (design 11.8).
 *
 * @param title The title of the new piece.
 * @returns The text.
 */
export function aiMadeText(title: string): string {
  return `The AI made "${title}". It plays now.`;
}

/**
 * Gives the status line of the library after "Change with AI" (design 11.8).
 *
 * @param title The title of the piece.
 * @returns The text.
 */
export function aiChangedText(title: string): string {
  return `The AI changed "${title}". It plays now.`;
}

/**
 * Gives the name of the row during an upload (design 10.2).
 *
 * @param fileName The name of the file.
 * @returns The text.
 */
export function uploadingText(fileName: string): string {
  return `Uploading ${fileName}`;
}

/**
 * Gives the name of the menu button of a row (design 10.2).
 *
 * @param title The title of the piece.
 * @returns The text.
 */
export function moreText(title: string): string {
  return `More actions for ${title}`;
}

/**
 * Gives the name of the account button (design 10.2).
 *
 * @param name The name of the user.
 * @returns The text.
 */
export function accountText(name: string): string {
  return `${LIBRARY_TEXTS.account}: ${name}`;
}

/**
 * Gives the line of a search with no result (design 10.2).
 *
 * @param query The search text.
 * @returns The text.
 */
export function noMatchText(query: string): string {
  return `No music matches "${query}".`;
}

/**
 * Gives the count line below the list of the library (design 10.2).
 *
 * @param count The number of pieces.
 * @param limit The largest number of pieces.
 * @returns The text, such as "3 of 100".
 */
export function countText(count: number, limit: number): string {
  return `${count} of ${limit}`;
}

/**
 * Gives the question of the dialog "Report this music" (design 10.2).
 *
 * @param title The title of the piece.
 * @returns The text.
 */
export function reportText(title: string): string {
  return `What is wrong with "${title}"?`;
}

/** One day, in milliseconds. */
const DAY_MS = 86_400_000;

/** The date of a row for a change of 7 or more days before. */
const ROW_DATE = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
});

/**
 * Gives the date of the last change of a piece for its row (design 10.2): "Today", "Yesterday",
 * "{n} days ago" to 6 days, and then the date.
 *
 * @param time The time of the change, in ISO 8601.
 * @param now The time of now.
 * @returns The text.
 */
export function changedText(time: string, now: Date): string {
  const changed = new Date(time);
  const startOfDay = (date: Date): number =>
    new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
  const days = Math.round((startOfDay(now) - startOfDay(changed)) / DAY_MS);
  if (days <= 0) {
    return 'Today';
  }
  if (days === 1) {
    return 'Yesterday';
  }
  return days < 7 ? `${days} days ago` : ROW_DATE.format(changed);
}

/**
 * Gives the second line of a row of "Discover" (design 10.2): "{composer} · Shared by {public
 * name}", or one of the two parts, as the second title line of a link (`sharedLine()`).
 *
 * @param composer The composer, or an empty text.
 * @param sharedBy The public name of the owner, or `null`.
 * @returns The line, or an empty text.
 */
export function sharedText(composer: string, sharedBy: string | null): string {
  const shared = sharedBy ? `Shared by ${sharedBy}` : '';
  return composer && shared ? `${composer} · ${shared}` : composer || shared;
}

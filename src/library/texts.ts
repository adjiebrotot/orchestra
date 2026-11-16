/** The texts of the library screens (design 10.2). */
export const LIBRARY_TEXTS = {
  heading: 'Your library',
  signedOut: 'Sign in to save MIDI files, to make music with AI, and to share a link.',
  signIn: 'Sign in',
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
  empty: 'Your library is empty. Upload a MIDI file, or make music with AI.',
  upload: 'Upload a MIDI file',
  uploadHint: 'An uploaded file goes to the server. It is private until you share it.',
  private: 'Private',
  public: 'Public',
  midiKind: 'MIDI file',
  scoreKind: 'Score',
  share: 'Share',
  editScore: 'Edit the score',
  makeWithAi: 'Make music with AI',
  aiKeys: 'AI keys',
  rename: 'Rename',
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
  publicHelp: 'Each person with the link can open this music.',
  visibility: 'Who can open this music',
  rights: 'I have the right to share this music.',
  makePublic: 'Make public',
  link: 'Link',
  copyLink: 'Copy link',
  privateLink: 'The link opens only for you while the music is private.',
  nameLabel: 'Public name (optional)',
  nameHelp: 'It shows with your public music. With no name, the music shows no person.',
  shareImage: 'Share image',
  useView: 'Use the current view',
  imageHelp: 'The image shows in the preview of the link.',
  missing: 'No music is at this link. It can be private or deleted.',
  sessionEnded: 'Your session ended. Sign in again.',
  serverFailed: 'The server did not answer. Try again.',
} as const;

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

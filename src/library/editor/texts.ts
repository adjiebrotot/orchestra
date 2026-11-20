import type { AiBarCount, AiErrorCode, AiEvent, AiProvider, RevisionInfo } from '../api.ts';
import type { EditRefusal } from '../../notation/edit.ts';
import { LIBRARY_TEXTS } from '../texts.ts';

/** The texts of the score editor and of the AI screens (design 11.7, 11.8). */
export const EDITOR_TEXTS = {
  heading: 'Score editor',
  saved: 'Saved',
  notSaved: 'Not saved',
  undo: 'Undo',
  redo: 'Redo',
  save: 'Save',
  close: 'Close the editor',
  notes: 'Notes',
  text: 'Text',
  versions: 'Versions',
  ai: 'AI',
  barsBefore: 'Bars before',
  barsAfter: 'Next bars',
  fromMidi:
    'This score comes from your MIDI file. After you save an edit, the music plays from the score. The MIDI file stays in the versions.',
  page: 'Score editor, notes',
  tools: 'Note tools',
  noSelection: 'Select a note or a rest. The arrow keys move the selection.',
  dynamics: 'Dynamics',
  noMark: 'No mark',
  saveProblems: 'Correct the problems before you save.',
  newerHead: 'A newer version of this music exists. Load it, and then make your change again.',
  loadNewer: 'Load the new version',
  discardQuestion: 'Discard the changes?',
  discard: 'Discard',
  keepEditing: 'Keep editing',
  atLimit: 'This music has 50 versions. Delete a version to save a new one.',
  original: 'Original',
  current: 'Current',
  listen: 'Listen',
  restore: 'Restore',
  delete: 'Delete',
  deleteVersion: 'Delete this version? You cannot undo this.',
  loading: 'Loading the score',
  tooLong: 'This music is too long for the score.',
  aiHeading: 'Make music with AI',
  describe: 'Describe the music',
  example: 'A happy waltz for flute, two violins, and cello',
  ideas: 'Ideas',
  describeFirst: 'Describe the music first.',
  length: 'Length',
  model: 'AI model',
  make: 'Make music',
  takesTime: 'This can take one minute. The music plays when it is ready.',
  stop: 'Stop',
  change: 'Tell the AI what to change',
  changeExample: 'Make the flute play one octave higher',
  scope: 'Scope',
  wholeScore: 'The whole score',
  changeButton: 'Change the score',
  changed: 'The AI changed the score. Listen, and then save or undo.',
  changeHeading: 'Change the music with AI',
  changeFirst: 'Tell the AI what to change first.',
  changeMusic: 'Change the music',
  changeVersions:
    'Each change makes a new version. You can restore an earlier version in "Versions".',
  changeConflict: 'A newer version of this music exists. Try the change again.',
  changeTooLong:
    'This music is too long for one change. Select "Edit the score", and change the bars of one page.',
  addKey: 'Add an API key to use the AI.',
  freeUsed: 'You used the free requests of today. Add your own key to make more music.',
  ownKey: 'Use your own key',
  keysHeading: 'AI keys',
  keysIntro:
    'You need no key for the free requests. With your own key, you have no free limit, and you select the AI model.',
  keysHelp:
    'The server keeps your key encrypted. It uses the key only for your requests, and it does not show the key again.',
  noKey: 'No key',
  newKey: 'New key',
  key: 'Key',
  remove: 'Remove',
  getKey: 'Get a key',
  badKey: 'A key has 8 to 500 characters with no space.',
} as const;

/** One idea of an AI dialog: the text of its button, and the text that it writes. */
export interface AiIdea {
  /** The text of the button. */
  readonly label: string;
  /** The description that the button writes into the text field. */
  readonly prompt: string;
}

/**
 * The ideas of the dialog "Make music with AI" (design 11.8). Each one names instruments of
 * `PROMPT_INSTRUMENTS`, and the first is the example of the text field.
 */
export const AI_IDEAS: readonly AiIdea[] = [
  { label: 'Happy waltz', prompt: EDITOR_TEXTS.example },
  { label: 'Sad piano', prompt: 'A slow, sad piece for piano and cello' },
  { label: 'Brass march', prompt: 'A proud march for trumpets, horns, trombone, and timpani' },
  { label: 'Lullaby', prompt: 'A calm lullaby for harp, flute, and violins' },
];

/**
 * The ideas of the dialog "Change the music with AI" (design 11.8). Each one is an instruction
 * for the whole score that needs no knowledge of the notes.
 */
export const CHANGE_IDEAS: readonly AiIdea[] = [
  { label: 'More dramatic', prompt: 'Make the music more dramatic' },
  { label: 'A soft introduction', prompt: 'Add a soft introduction' },
  { label: 'Faster', prompt: 'Make the music faster' },
  { label: 'Add a flute', prompt: 'Add a flute that plays the melody' },
];

/**
 * Gives the first line of the dialog "Change the music with AI" (design 11.8), which names the
 * piece that the AI changes.
 *
 * @param title The title of the piece.
 * @returns The text.
 */
export function changeLeadText(title: string): string {
  return `The AI changes "${title}", and the result plays.`;
}

/** The name and the help line of one length of the dialog "Make music with AI". */
interface LengthText {
  /** The text of the button. */
  readonly label: string;
  /** The line below the buttons, with the bars and the time at a moderate tempo. */
  readonly help: string;
}

/** The texts of each length of a new score (design 11.8). */
export const LENGTH_TEXTS: Readonly<Record<AiBarCount, LengthText>> = {
  8: { label: 'Short', help: '8 bars, about 15 seconds.' },
  16: { label: 'Medium', help: '16 bars, about 30 seconds.' },
  32: { label: 'Long', help: '32 bars, about 1 minute.' },
  64: { label: 'Very long', help: '64 bars, about 2 minutes. The AI needs more time for it.' },
};

/** The name of each AI service (design 11.8). */
export const PROVIDER_NAMES: Readonly<Record<AiProvider, string>> = {
  gateway: 'Vercel AI Gateway',
  openrouter: 'OpenRouter',
};

/** The page of each service that tells how to get a key (design 11.8). */
export const KEY_PAGES: Readonly<Record<AiProvider, string>> = {
  gateway: 'https://vercel.com/docs/ai-gateway/authentication',
  openrouter: 'https://openrouter.ai/settings/keys',
};

/** The text of each reason of a refused note action (design 11.7). */
export const REFUSAL_TEXTS: Readonly<Record<EditRefusal, string>> = {
  tuplet: 'A tuplet keeps its notes.',
  'note-value': 'These two notes do not make one note value.',
  split: 'This note does not split into two note values.',
  'no-next': 'The bar has no next note to join.',
  rest: 'This tool acts only on a note.',
  range: 'The note cannot go higher or lower.',
  unknown: 'The editor cannot change this element. Change it in the tab Text.',
};

/** The text of each error code of an AI request (design 11.8). */
export const AI_ERROR_TEXTS: Readonly<Record<AiErrorCode, string>> = {
  'no-key': EDITOR_TEXTS.addKey,
  'bad-key': 'The AI service refused the key. Check the key.',
  limit: 'You reached the limit of today. Try again tomorrow.',
  rate: 'Too many requests. Wait one minute.',
  invalid: 'The AI did not make a valid score. Try again, or correct the text.',
  service: 'The AI service did not answer. Try again later.',
  full: LIBRARY_TEXTS.full,
};

/** The name of each origin of a revision in the versions list (design 11.7). */
const ORIGIN_TEXTS: Readonly<Record<RevisionInfo['origin'], string>> = {
  upload: 'Upload',
  manual: 'Edit',
  'ai-generate': 'AI',
  'ai-edit': 'AI edit',
  restore: 'Restored',
};

/**
 * Gives the text of a bar range, such as "Bars 5 to 8".
 *
 * @param first The first bar, from 1.
 * @param last The last bar, from 1.
 * @returns The text.
 */
export function barsText(first: number, last: number): string {
  return `Bars ${first} to ${last}`;
}

/**
 * Gives the count line of the problems (design 11.7).
 *
 * @param count The number of problems.
 * @returns The text, such as "3 problems".
 */
export function problemsText(count: number): string {
  return count === 1 ? '1 problem' : `${count} problems`;
}

/**
 * Gives the head of one revision in the versions list: "Version {n} · {MIDI file or Score} ·
 * {origin}" (design 11.7).
 *
 * @param revision The revision.
 * @returns The text.
 */
export function versionText(revision: RevisionInfo): string {
  const kind = revision.kind === 'midi' ? 'MIDI file' : 'Score';
  return `Version ${revision.number} · ${kind} · ${ORIGIN_TEXTS[revision.origin]}`;
}

/**
 * Gives the line of a restored revision (design 11.5).
 *
 * @param parent The number of the restored revision.
 * @returns The text.
 */
export function restoredText(parent: number): string {
  return `Restored from version ${parent}`;
}

/**
 * Gives the progress line of a status event of an AI request (design 11.8).
 *
 * @param event The status event.
 * @param calls The largest number of calls of one request.
 * @returns The text.
 */
export function progressText(event: Extract<AiEvent, { type: 'status' }>, calls: number): string {
  switch (event.phase) {
    case 'write':
      return `The AI writes the music: ${event.bars} bars`;
    case 'check':
      return 'The app checks the score.';
    case 'repair':
      return `The AI corrects ${event.problems} problems (call ${event.call} of ${calls}).`;
  }
}

/**
 * Gives the key line of the AI screens (design 11.8).
 *
 * @param provider The service of the key of the user, or `null` with no key.
 * @param freeLeft The free requests that remain today, or `null` with no key of the server.
 * @returns The text.
 */
export function keyLineText(provider: AiProvider | null, freeLeft: number | null): string {
  if (provider) {
    return `Uses your key of ${PROVIDER_NAMES[provider]}.`;
  }
  if (freeLeft === null) {
    return EDITOR_TEXTS.addKey;
  }
  return freeLeft > 0 ? `Free requests left today: ${freeLeft}.` : EDITOR_TEXTS.freeUsed;
}

/**
 * Gives the state of one service in the dialog "AI keys" (design 11.8).
 *
 * @param last4 The last four characters of the stored key, or `null` with none.
 * @returns The text.
 */
export function keyStateText(last4: string | null): string {
  return last4 === null ? EDITOR_TEXTS.noKey : `Key ends with ${last4}`;
}

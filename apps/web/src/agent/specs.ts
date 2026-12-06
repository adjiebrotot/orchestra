import { LIMITS } from '@pawchestra/core/contract/api.ts';
import { GUIDE_TOPICS } from '@pawchestra/core/notation/guide.ts';
import { AGENT_LIMITS } from './limits.ts';
import type { CallKind } from './limits.ts';
import type { InputSchema, PropertySchema, ToolAnnotations } from './model-context.ts';

/**
 * The group of a tool (design 12.4). The player group is always registered, and the library group
 * only while a user is signed in.
 */
export type ToolGroup = 'player' | 'library';

/** The name of each tool (design 12.4). */
export type ToolName =
  | 'get_state'
  | 'list_demos'
  | 'play_demo'
  | 'play_abc'
  | 'play_midi'
  | 'set_playback'
  | 'set_view'
  | 'list_seats'
  | 'set_seats'
  | 'get_score_text'
  | 'get_score_guide'
  | 'download_midi'
  | 'list_my_pieces'
  | 'open_piece'
  | 'save_piece'
  | 'set_piece_visibility';

/**
 * What a tool does, for the default text of the agent chip (design 12.5): it reads the page, or
 * it controls the player. A tool with a title in its text sets its own text after its act.
 */
type ToolAct = 'read' | 'control';

/** One tool: the data that the agent reads and the rules of the page (design 12.4). */
export interface ToolSpec {
  readonly name: ToolName;
  readonly title: string;
  /** The text that the agent reads, at most 500 characters (design 12.2). */
  readonly description: string;
  readonly group: ToolGroup;
  readonly inputSchema: InputSchema;
  readonly annotations: ToolAnnotations;
  /** The kind of the call for the limits of design 12.5. */
  readonly kind: CallKind;
  readonly act: ToolAct;
}

/** The values of the first download that the schemas name. The app or a tool gives them. */
interface SpecValues {
  /** The ids of the demos (design 8.2). */
  readonly demoIds: readonly string[];
  /** The speeds of the speed menu (design 2.4). */
  readonly speeds: readonly number[];
  /** The largest MIDI file, in bytes (design 3.3). */
  readonly maxFileBytes: number;
}

/**
 * Makes the schema of an input (design 12.4): an object with no other property. A property with
 * no `?` in `ToolInputs` is in `required`.
 *
 * @param properties The properties.
 * @param required The names of the required properties.
 * @returns The schema.
 */
function input(
  properties: Readonly<Record<string, PropertySchema>> = {},
  required: readonly string[] = [],
): InputSchema {
  return { type: 'object', properties, required, additionalProperties: false };
}

/** The property `play`, with the default true. */
const PLAY: PropertySchema = {
  type: 'boolean',
  description: 'True (the default) plays the music when it is ready. False only shows it.',
};

/**
 * Makes the property of the first row of a page of a list.
 *
 * @param what The rows, such as "seats".
 * @returns The property.
 */
function offset(what: string): PropertySchema {
  return {
    type: 'integer',
    minimum: 0,
    description: `The index of the first of the ${what}, from 0 (the default). A result gives nextOffset for the next page.`,
  };
}

/**
 * Makes the property of a title, a composer, or a file name.
 *
 * @param description The description of the property.
 * @returns The property.
 */
function titleText(description: string): PropertySchema {
  return { type: 'string', minLength: 1, maxLength: LIMITS.titleChars, description };
}

/**
 * Gives the tools of the page (design 12.4): the 12 tools of the player group, then the 4 tools of
 * the library group. It is plain data with no DOM, so `tools/site/src/site-pages.ts` writes the page
 * `/agents` from it too (design 12.7).
 *
 * @param values The ids of the demos and the speeds.
 * @returns The tools, in the order of the page `/agents`.
 */
export function toolSpecs(values: SpecValues): readonly ToolSpec[] {
  const read: ToolAnnotations = { readOnlyHint: true };
  const readText: ToolAnnotations = { readOnlyHint: true, untrustedContentHint: true };
  const changeText: ToolAnnotations = { untrustedContentHint: true };
  const player = 'player';
  return [
    {
      name: 'get_state',
      title: 'Get the player state',
      description:
        'Gets the state of the Pawchestra player: the piece with its link, the playback, the view, and the library status.',
      group: player,
      inputSchema: input(),
      annotations: readText,
      kind: 'call',
      act: 'read',
    },
    {
      name: 'list_demos',
      title: 'List the demos',
      description: 'Lists the demo pieces with their ids, titles, composers, and lengths.',
      group: player,
      inputSchema: input({ offset: offset('demos') }),
      annotations: read,
      kind: 'call',
      act: 'read',
    },
    {
      name: 'play_demo',
      title: 'Play a demo',
      description: 'Shows a demo piece, and the animal orchestra plays it.',
      group: player,
      inputSchema: input(
        {
          id: {
            type: 'string',
            enum: values.demoIds,
            description: 'The id of the demo, from list_demos.',
          },
          play: PLAY,
        },
        ['id'],
      ),
      annotations: {},
      kind: 'load',
      act: 'control',
    },
    {
      name: 'play_abc',
      title: 'Play ABC notation',
      description:
        'Plays music that you write as ABC notation text. Read get_score_guide first. A text with faults gives the faults with line and column, so correct it and call again.',
      group: player,
      inputSchema: input(
        {
          text: {
            type: 'string',
            minLength: 1,
            maxLength: LIMITS.scoreChars,
            description: 'The full score text in the profile of get_score_guide.',
          },
          play: PLAY,
        },
        ['text'],
      ),
      annotations: changeText,
      kind: 'load',
      act: 'control',
    },
    {
      name: 'play_midi',
      title: 'Play a MIDI file',
      description:
        'Plays a Standard MIDI File of format 0 or 1, from base64 text or from an https URL whose host permits CORS. Give one of base64 and url.',
      group: player,
      inputSchema: input({
        base64: {
          type: 'string',
          minLength: 1,
          maxLength: Math.ceil(values.maxFileBytes / 3) * 4,
          description: 'The bytes of the file as base64 text.',
        },
        url: {
          type: 'string',
          minLength: 1,
          maxLength: AGENT_LIMITS.urlChars,
          description:
            'An https URL of the file, or a path of this site. The host must permit CORS.',
        },
        fileName: titleText('The name of the file, such as bolero.mid. The title comes from it.'),
        play: PLAY,
      }),
      annotations: changeText,
      kind: 'load',
      act: 'control',
    },
    {
      name: 'set_playback',
      title: 'Change the playback',
      description:
        'Changes the playback: play or pause, the position in seconds, the speed (0.5 to 1.5), the volume (0 to 100), and the mute. Give only the values that change.',
      group: player,
      inputSchema: input({
        playing: { type: 'boolean', description: 'True plays, and false pauses.' },
        positionSec: {
          type: 'number',
          minimum: 0,
          description: 'The position to go to, in seconds from the start.',
        },
        speed: { type: 'number', enum: values.speeds, description: 'The speed of the music.' },
        volume: {
          type: 'integer',
          minimum: 0,
          maximum: 100,
          description: 'The volume, from 0 to 100. A volume turns the mute off.',
        },
        muted: { type: 'boolean', description: 'True mutes the sound.' },
      }),
      annotations: {},
      kind: 'call',
      act: 'control',
    },
    {
      name: 'set_view',
      title: 'Change the view',
      description:
        'Changes the view: the free or the cinematic camera, and the strip above the bar (note lights, sheet music, or none).',
      group: player,
      inputSchema: input({
        camera: {
          type: 'string',
          enum: ['free', 'cinematic'],
          description: 'free: the user turns the view. cinematic: the camera follows the music.',
        },
        strip: {
          type: 'string',
          enum: ['none', 'note-lights', 'sheet'],
          description: 'The strip above the bar: none, the note lights, or the sheet music.',
        },
      }),
      annotations: {},
      kind: 'call',
      act: 'control',
    },
    {
      name: 'list_seats',
      title: 'List the seats',
      description:
        'Lists the seats: the index, the instrument, the animals, and the mute and solo flags.',
      group: player,
      inputSchema: input({ offset: offset('seats') }),
      annotations: read,
      kind: 'call',
      act: 'read',
    },
    {
      name: 'set_seats',
      title: 'Mute or solo seats',
      description:
        'Mutes seats or plays seats alone (solo). Each list replaces its flag for all seats: solo [2] plays only seat 2, and solo [] plays all.',
      group: player,
      inputSchema: input({
        mute: {
          type: 'array',
          items: { type: 'integer', minimum: 0 },
          maxItems: 200,
          description: 'The indexes of the seats to mute. The other seats lose the mute.',
        },
        solo: {
          type: 'array',
          items: { type: 'integer', minimum: 0 },
          maxItems: 200,
          description: 'The indexes of the seats to play alone. An empty list plays all seats.',
        },
      }),
      annotations: {},
      kind: 'call',
      act: 'control',
    },
    {
      name: 'get_score_text',
      title: 'Get the score text',
      description:
        'Gets the score of the piece as ABC notation text, for a range of bars. To change the music, send the changed full text to play_abc.',
      group: player,
      inputSchema: input({
        fromBar: {
          type: 'integer',
          minimum: 1,
          description: 'The first bar, from 1 (the default).',
        },
        toBar: {
          type: 'integer',
          minimum: 1,
          description: 'The last bar. The result stops earlier when it is full, and gives nextBar.',
        },
      }),
      annotations: readText,
      kind: 'call',
      act: 'read',
    },
    {
      name: 'get_score_guide',
      title: 'Get the score guide',
      description:
        'Gets the rules of the score text for play_abc: the header, the body, the instruments, and an example. Read all four before you write a score.',
      group: player,
      inputSchema: input(
        {
          topic: {
            type: 'string',
            enum: GUIDE_TOPICS,
            description: 'The part of the guide: header, body, instruments, or example.',
          },
        },
        ['topic'],
      ),
      annotations: read,
      kind: 'call',
      act: 'read',
    },
    {
      name: 'download_midi',
      title: 'Download the MIDI file',
      description: 'Saves the piece as a MIDI file in the downloads of the user.',
      group: player,
      inputSchema: input(),
      annotations: changeText,
      kind: 'write',
      act: 'control',
    },
    {
      name: 'list_my_pieces',
      title: 'List my music',
      description:
        'Lists the music in the library of the user, with ids, titles, visibility, lengths, and links.',
      group: 'library',
      inputSchema: input({ offset: offset('pieces') }),
      annotations: readText,
      kind: 'call',
      act: 'read',
    },
    {
      name: 'open_piece',
      title: 'Open my music',
      description: 'Shows a piece of the library and plays it. Give its id or its link.',
      group: 'library',
      inputSchema: input(
        {
          piece: {
            type: 'string',
            minLength: 1,
            maxLength: AGENT_LIMITS.urlChars,
            description: 'The id of the piece, from list_my_pieces, or its link.',
          },
          play: PLAY,
        },
        ['piece'],
      ),
      annotations: changeText,
      kind: 'load',
      act: 'control',
    },
    {
      name: 'save_piece',
      title: 'Save to my library',
      description:
        'Saves the piece into the library of the user as private music, and gives its id and its link.',
      group: 'library',
      inputSchema: input({
        title: titleText('The title. With no title, the piece keeps its title.'),
        composer: titleText('The composer. With no composer, the piece keeps its composer.'),
      }),
      annotations: changeText,
      kind: 'write',
      act: 'control',
    },
    {
      name: 'set_piece_visibility',
      title: 'Make my music public or private',
      description:
        'Makes a piece of the library private or public. For public, the user must confirm in a dialog of the page.',
      group: 'library',
      inputSchema: input(
        {
          id: { type: 'string', minLength: 1, maxLength: 40, description: 'The id of the piece.' },
          visibility: {
            type: 'string',
            enum: ['private', 'public'],
            description: 'private: only the user opens it. public: each person with the link.',
          },
        },
        ['id', 'visibility'],
      ),
      annotations: { consequentialHint: true, untrustedContentHint: true },
      kind: 'write',
      act: 'control',
    },
  ];
}

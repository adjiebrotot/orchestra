# 11. Score and AI

This section adds the score of a piece (the sheet music) with its play cursor, and the score
editor. It also adds the AI that writes and changes a score. Section 10 gives the accounts, the
library, and the server. The prototype [`prototype/library.html`](../prototype/library.html) shows
the screens.

## 11.1 Engine and format

- **Score text.** The score text of a piece is ABC 2.1 text in the profile of 11.2. It is the
  one form that a person edits, that an AI model writes, and that the engine draws.
- **Engine.** abcjs 6.7.2 (MIT) parses and draws the score text in the browser. The server uses
  its parser for the checks.

The format decides the engine. An AI model must write the format with few faults, so the format
must be short and common in public text. ABC gives a note in one to four characters, and many
public tunes use it. MusicXML and MEI need about 10 lines of XML for one note.

| Engine | License | Input | Result |
|---|---|---|---|
| abcjs 6.7.2 | MIT | ABC, with many voices | Used. 149 kB after gzip, plain JavaScript, and each drawn note knows its place in the text. |
| Verovio 6.4.1 | LGPL-3.0 | MEI, MusicXML, Humdrum, ABC | Refused. Its ABC import warns "Multi-voice music is not supported", its other inputs are long XML or column text, and its WASM file has 2.4 MB after gzip. Its engraving is better. |
| OpenSheetMusicDisplay 2.3.1 | BSD-3-Clause | MusicXML | Refused for the format. |
| VexFlow 5.1.0 | MIT | API calls | Refused. It has no text format and no layout of a full score. |
| alphaTab 1.9.0 | MPL-2.0 | alphaTex, MusicXML | Refused. It serves guitar tablature first. |
| LilyPond | GPL-3.0 | LilyPond text | Refused. It is a native program, so a browser and a function of Vercel cannot run it. |

Three facts of abcjs shape the design:

- `parseOnly()` and `setUpAudio()` need no DOM, so the same code checks a text in the browser
  and on the server.
- Each parsed element has `startChar` and `endChar`, its place in the text. The cursor, a click,
  and each edit use these places.
- A draw of a full symphony movement takes more than 1 s and makes about 170,000 SVG nodes. A
  draw of 4 bars of 13 staves takes about 20 ms. Thus the page draws one system at a time (11.6).

## 11.2 Score text

A **voice** is one staff. A **system** is `PAGE_BARS` bars of each voice.

```text
X:1
T:Morning Walk
C:Example
M:3/4
L:1/8
Q:1/4=96
K:G
V:flute1 name="Flute" clef=treble
%%MIDI program 73
V:cello1 name="Cellos" clef=bass
%%MIDI program 42
V:perc1 name="Percussion" clef=perc
%%MIDI channel 10
% bars 1-4
[V:flute1] !mf! d2 g2 b2 | a4 g2 | (3fga b2 a2 | g6 |
[V:cello1] !p! G,6 | D,6 | D,4 D,2 | G,6 |
[V:perc1] [K:C] z6 | z6 | z6 | C,,2 z4 |
% bars 5-8
[V:flute1] [Q:1/4=88] e2 g2 c'2 | b4 a2 | g2 f2 a2 | g6 |]
[V:cello1] C,6 | D,6 | D,6 | G,,6 |]
[V:perc1] [K:C] z6 | z6 | z6 | C,,6 |]
```

**Header.** The fields come in this order.

| Line | Rule |
|---|---|
| `X:1` | Always. |
| `T:`, `C:` | The title, and the composer (optional). No `<`, `>`, `"`, or control character. |
| `M:n/d` | The meter: `n` from 1 to 12, and `d` 2, 4, 8, or 16. |
| `L:1/d` | The unit length: 1/4, 1/8, or 1/16. |
| `Q:1/4=n` | Quarter notes for each minute, from 20 to 300. |
| `K:` | A major or a minor key, such as `G`, `Bb`, or `F#m`. |
| `V:id name="..." clef=...` | One line for each voice. The id has letters and digits. The clef is `treble`, `alto`, `tenor`, `bass`, or `perc`. |
| `%%MIDI program n` | After each `V:` line: the GM program, 0 to 127. The program gives the seat and the animal (3.5). |
| `%%MIDI channel 10` | In place of the program for a percussion voice. A line `%%MIDI program n` after it selects the drum kit (3.6). |

**Body.**

- A comment line `% bars a-b` starts each system. The text has no empty line, because an empty
  line ends a tune in ABC.
- Each voice has one line in each system, in the order of the header: `[V:id]`, then the bars.
  `|` or `||` ends each bar, and `|]` ends the last bar of the piece.
- Each bar is full: its lengths sum to the meter. A piece has no pickup bar. A piece starts with
  rests in its place.
- Each voice has the same number of bars.
- An inline field stands only at the start of a bar. `[M:n/d]` and `[K:key]` stand in each voice
  at the same bar. `[Q:1/4=n]` stands only in the first voice.
- A percussion voice writes each drum key as a pitch (3.6). Each of its lines starts with
  `[K:C]`, so that the key of the piece does not change a drum key, also on a page or in an
  excerpt of one system.
- Each pitch is the pitch that sounds. No voice transposes.

| Permitted | Refused |
|---|---|
| Notes, rests `z`, chords `[CEG]`, ties, slurs, tuplets `(3` and `(p:q:r`, grace notes | Repeats and endings (`\|:`, `:\|`, `[1`), and parts `P:` |
| The dynamics `!pp!` to `!ff!`, crescendo and diminuendo marks, staccato, accent, tenuto, fermata, trill | Lyrics (`w:`, `W:`), and voice overlays `&` |
| Text above a staff (`"^pizz."`) and chord names. They make no sound. | Multi-bar rests `Z`, hidden rests `x`, and broken rhythm `>` `<` |
| | Each other field and each other `%%` line |

- **No repeats.** With no repeat, each drawn note has one time, so the cursor needs no jump
  (11.6). A text writes a repeated part two times.
- **Fixed lines.** One line holds the bars of one voice in one system. Thus a page, a bar range
  for the AI, and an edit are line operations on the text (`notation/bars.ts`).
- **Few fields.** A field that the profile refuses can change the sound or the layout in a way
  that the checks do not know.

`normalizeScore()` writes this layout for a text whose lines hold whole bars in a different
grouping, such as two bars in each line. A music line can also follow a line `V:id`. The server
runs it on each text of an AI model before the checks.

abcjs 6.7.2 gives a whole rest the length of the meter of the header when that meter is shorter
than a whole note, also after a `[M:]` field (`durationOfMeasure()` of abcjs). Such a bar does not
fill its meter, and the check gives its problem. `transcribe()` thus writes no whole rest under
such a header.

## 11.3 From MIDI to score text

`transcribe()` of `notation/from-midi.ts` writes the score text of MIDI bytes. It is a pure
function of the timeline and the seats of the file (3.1), so a file gives the same text each
time. The page makes the text of each piece, also of a demo. `Note` of `score/timeline.ts` gives
the start tick and the end tick of each note for it.

- **Voices.** Each seat with notes gives one voice, in the order of the seats (3.2). A seat of
  the piano or the harp gives two voices with the same name: the notes from `SPLIT_PITCH` up,
  and the notes below it. The name is the seat name of 2.8, and the program is the program of
  the first note. The notes of a rhythm channel give a percussion voice with their kit. The id
  is the section and a count, such as `violin2`, and `other1` for the sound-only seat.
- **Clef.** A viola seat gets `alto`. Each other voice gets `bass` when its median pitch is below
  `BASS_CLEF_PITCH`, else `treble`. A percussion voice gets `perc`.
- **Bars.** The time signatures of the file give the bars, from tick 0. A time signature inside
  a bar acts from the next bar. A time signature that the profile cannot write, such as 13/8,
  gives bars of the same length in parts of at most 12 sixteenth notes (`profileMeters()`).
- **Grid.** The unit length is 1/16. In each quarter note of each voice, the onsets go to the
  nearer of two grids: four steps, or three steps. The three steps win only when their summed
  distance to the onsets is smaller by `TRIPLET_MARGIN`. Three steps give a tuplet `(3` of three
  triplet eighths, with ties for a longer note. Two onsets on one step make a chord. The
  elements of one quarter note stand together, so that abcjs beams them.
- **Lengths.** A note lasts to the next onset of its voice when that onset comes within one
  quarter note. A note that sounds for less than `STACCATO_SHARE` of this time gets a staccato
  dot. With a later next onset, the note keeps its own length on the grid, at least one step, and
  rests fill the gap.
- **Held notes.** A note can still sound at the next onset of its voice. It then joins the next
  chord with a tie, so the text keeps its length. A tie follows the length of a note (`c2-`), and
  stands on each note of a chord that goes on (`[c-e]2`).
- **Note values.** A note across a bar line splits into tied notes. Inside a bar, a length that
  is no single note value becomes tied notes, the largest value first. Rests split in the same
  way, and an empty bar is one rest when its length is one note value (11.2 gives the exception
  of the whole rest).
- **Tempo.** `Q:` is the tempo at tick 0. A bar whose mean tempo differs from the tempo in effect
  by more than `TEMPO_STEP` starts with `[Q:]` and its mean tempo. Thus each bar of the text
  lasts about as long as the bar of the file.
- **Key.** One key for the piece, from the pitch classes of the melodic notes, weighted by their
  lengths, against the major and the minor key profiles of Krumhansl and Kessler
  (`estimateKey()` of `notation/key.ts`). The key gives the spelling of each pitch
  (`spellPitch()`). A note out of the scale is a natural when it can be, else a sharp in a sharp
  key and a flat in a flat key. A minor key raises its sixth and seventh degree, and C major
  uses C♯, E♭, F♯, G♯, and B♭. An accidental acts on its letter and octave to the end of the
  bar, as in abcjs, so the text writes it again after a bar line, also on a tied note.
- **Dynamics.** The mean velocity of a voice in a bar gives one of six marks, `!pp!` to `!ff!`.
  `VELOCITY_MARKS` holds the velocity that abcjs plays for each mark. A voice gets a mark at its
  first note and at each bar where the mark changes.
- **Limits.** A file with more than `SCORE_LIMITS.bars` bars or `SCORE_LIMITS.voices` voices has
  no score text (`transcribe()` gives `null`), and the strip shows a message (11.6).

The text of a file keeps the pitches, the bars, and the rhythm on the grid. It loses the exact
times, the velocity of each note, the controllers, the pedal, and the pitch bends. It also loses
a program change inside a seat, such as pizzicato. The file itself stays the sound (11.5).

`transcribeSteps()` is the step form (7.2), because a symphony movement has about 28,000 notes
and gives a text of about 160,000 characters.

## 11.4 From score text to MIDI

`checkScore()` of `notation/check.ts` checks a score text and makes its MIDI bytes. The page and
the server run the same checks, so a text that the editor accepts also saves. The checks are
`checkScoreWith(text, checkBytes)` of `notation/score-check.ts`. `checkScore()` gives it
`buildScore()` as the check of the bytes. The editor gets that check from the app, so that the
chunk `editor` imports no module of the first download (10.10).

```typescript
/** One fault of a score text, at a place of the text. */
interface Problem {
  /** The line of the text, from 1. */
  line: number;
  /** The column of the line, from 1. */
  column: number;
  code: 'size' | 'header' | 'layout' | 'refused' | 'syntax' | 'bar-length' | 'bar-count' | 'file';
  /** A full sentence, such as "Bar 5 of the voice flute1 has 5 eighth notes of 6." */
  message: string;
}

type ScoreCheck =
  | { ok: true; tune: ScoreTune; midi: ScoreMidi }
  | { ok: false; problems: Problem[] };
```

The checks run in this order, and a failed step ends the run:

1. **Size.** At most `SCORE_LIMITS.chars` characters, the value of `LIMITS.scoreChars` (10.5).
   `notation/` imports only the types of `library/api.ts`, so that the chunk `sheet` and the
   server hold no API code.
2. **Profile.** `readHeader()` and `scoreLines()` of `notation/` read the header and the lines
   with their own small reader. They give the problems of the header, of the layout, and of each
   refused field.
3. **Syntax.** `readScore()` of `notation/engine.ts` parses the text with `parseOnly()` of
   abcjs. Each warning of abcjs is a problem. The reader takes the line, the column, and the
   message from the warning. It drops the HTML part, which holds a part of the text (10.8).
4. **Bars.** The reader sums the lengths of each bar. Each element of a tuplet has its length
   times the `tripletMultiplier` of the first element of the tuplet. A bar that does not fill its
   meter is a problem, and so are voices with different bar counts.
5. **File.** `scoreMidi()` writes the MIDI bytes, and the check of the bytes (`buildScore()`)
   reads them with the file rules of 3.3. Thus each saved text gives a score that the stage can
   show.

**Layout.** `readLayout()` gives the header, the bars, and the drawn elements with one parse and
no `setUpAudio()`. The sheet music needs only this part (11.6). `readScore()` adds the notes.

**Notes.** `setUpAudio({ chordsOff: true })` of abcjs gives the notes of each voice, with the
ties joined. A note has its pitch after the key and the accidentals, and its velocity after the
dynamics. Its start and its length are in whole notes. The reader calls the function on a copy
of the text in which spaces replace each `[Q:]` field, because abcjs scales the times after a
tempo change. The copy keeps the times in whole notes, and the spaces keep each place of the
text. A note with no place in the text is a grace note.

**Bytes.** `scoreMidi()` of `notation/to-midi.ts` writes a format 1 file with `SCORE_PPQ` ticks
for each quarter note (`writeSmf()` of `midi/smf.ts`).

- Track 0 holds the title, the tempos, and the time signatures: `Q:` and `M:` at tick 0, and
  each `[Q:]` and `[M:]` at the start of its bar.
- Each voice has one track with its name, its port, its program, and its notes. The sounding
  length of a note is its length minus the `gap` that abcjs gives a staccato note.
- The melodic voices take the channels 1 to 9 and 11 to 16 of port 0, then of port 1 (3.4). A
  voice with the name and the program of the voice before it shares its channel
  (`voiceChannels()`), so that the two staves of a piano or a harp stay one seat (3.7). The
  percussion voice number `n` takes channel 10 of port `n − 1`.

`buildScore()` then gives the seats from the programs (3.5), as for each MIDI file. Thus the
sound and the visuals of a score text come from one `Score`.

## 11.5 Revisions

A revision has one of two kinds (10.5).

| Kind | Holds | Sound | Score that the page shows |
|---|---|---|---|
| `midi` | The bytes of an uploaded file | The bytes | The text of `transcribe()`, with the chip "From the MIDI file" |
| `score` | A score text, and the MIDI bytes that the server made from it | The bytes of the server | The text |

- **An edit of a file makes a score.** The editor opens a `midi` revision with the text of
  `transcribe()`. A save adds a revision of the kind `score` with the `midi` revision as its
  parent. From then, the music plays from the score, so the notes that the user sees are the
  notes that sound.
- **The file stays.** The `midi` revision keeps the played file with each detail. The versions
  list shows it as "Original", and "Restore" makes a new head from it (11.7). The editor tells
  this fact before the first save.
- **The server makes the bytes.** A save sends only the text. The server runs `checkScore()` and
  stores its own bytes, so the stored sound always comes from the stored text.
- **A draft plays from the page.** The editor runs the checks of 11.4 on its draft and gives the
  bytes to the stage. Thus a user hears a change before the save.
- **No merge.** A new upload is a new piece. No function joins a new file into an edited score.
- **One head for one parent.** `addRevision()` of `routes/revisions.ts` updates the head only
  where it still has the number of the parent. Thus two saves from one parent give one new head
  and one 409 `conflict`.
- **A restore copies.** The new head gets the kind, the bytes, and the text of the old revision,
  the origin `restore`, and that revision as its parent. Thus the versions list can show
  "Restored from version {n}".
- **The title stays.** A save changes the head, the kind, and the length of the piece, and keeps
  its title and its composer. The editor changes them with `PATCH` (10.6).

## 11.6 Sheet music and play cursor

The sheet music shows the score of the current piece in a strip above the bar. It works for each
piece and needs no account.

```text
┌──────────────────────────────────────────────────────────────────────────┐
│ Title                                                                    │
│                          3D scene                                        │
│ ┌──────────────────────────────────────────────────────────────────────┐ │
│ │ Bars 5 to 8 of 64   (From the MIDI file)       [Edit the score] [x]  │ │
│ │ Flute    ──o──o──┃──o───o─│─────────│─────────│   ┃ = the play line   │ │
│ │ Cellos   ──o─────┃────────│──o──────│─────────│                       │ │
│ └──────────────────────────────────────────────────────────────────────┘ │
│ [>] 1:23 ---o----------- 5:16  1.0×  vol --o-  [c] [o] [s] [ ] [|]       │
└──────────────────────────────────────────────────────────────────────────┘
```

**Controls.** The bar has the toggle button "Sheet music" with the key S. The settings have "Sheet
music" (Off, On). The note lights have the same controls (2.8). The strip takes the place of the
note lights, so a change to one turns the other off. A bar narrower than 900 px shows no button,
and the setting stays. The first use loads the chunk `sheet` (10.10). The chunk gets the
functions of the first download that it uses from the app (`SheetTools`), because an import of
such a module makes common chunks (7.2).

**Place.** The strip follows the place rules of the note lights (2.8). It stands above the bar,
and it moves down while the bar hides. It ends at the left of the open drawer. Its height is the
height of its staves, at most 45% of the window, and 40% on a phone (`sheet/sheet.css`). A taller
system scrolls inside the strip. A `ResizeObserver` gives the height (`SheetMusic.height`), so a frame
reads no layout. The camera fits the stage and the players between the top of the page and the
strip, in Free mode and in Cinematic mode (`stageCover()`, 2.5). The
hint "Drag to look around" hides while the strip shows, because it would stand behind it.

**First screen.** The strip can show before the first play, as the note lights cannot. The page
gives its height to the CSS (`--sheet-height`, `showSheetHeight()` of `ui/ui.ts`), and the play
button and the load text of the first screen (2.8) stand above the strip (`--play-y` of
`ui/ui.css`). The intro line and its two buttons hide while the strip shows, because a tall strip
leaves no room for them, and a user who opened the score already knows the app. The camera frame
clears the play button in its new place (`clearFirstScreen()`, 2.5).

**Look.** The strip has the glass panel of the drawer (`--panel-glass`). The notes have `--text`,
the staff lines `--text-dim`, and the play line and the notes that sound `--accent`. The theme
stays dark (2.3). abcjs draws with `currentColor`, and the classes of `add_classes`, such as
`abcjs-staff` and `abcjs-voice-name`, give these colors in `sheet/sheet.css`. The drawing gets a
view box with the scale `SHEET.scale`, because the option `scale` of abcjs scales with a CSS
transform and keeps the large layout box.

**Staves.** The strip shows each voice. While one or more seats have a solo, it shows only the
voices of these seats. Thus a click on an animal (2.3) also shows its part. `Transcript.seats` and
`ScoreMidi.channels` give the seat of each voice.

**Text.** A `score` revision of a library gives its text from the server (10.6):
`loadScoreText()` of `library/piece-client.ts` reads it when a shown strip prepares the piece. A
draft of the editor gives its own text. A piece of `play_abc` (12.4) gives the text of the agent
(`Piece.givenText` of `app/piece.ts`), so it shows no chip. For each other piece, and after a failed
load, the page makes the text with `transcribe()` from the bytes that play (11.5), in slices of
the main thread (7.2). `readLayout()` then reads it in one task. A given text gives each voice the seat of the
first note on its port and channel (`voiceChannels()`, `voiceSeats()` of `sheet/pages.ts`). A
shown strip prepares a new piece at its first frame. A hidden strip prepares nothing.

**Pages.** A page is one system. `pageText()` of `notation/bars.ts` makes the text of a page: the
meter and the key in effect at the system, the lines of the shown voices, and the lines of the
system. It has no title, no composer, and no tempo, so abcjs draws only the staves. The
directives `%%barnumbers`, `%%setbarnb`, and `%%stretchlast` give the bar numbers of the piece
and fill the width. It gives the place of each copied line in the full text, so a place on the
page maps to the score text. `renderAbc()` of abcjs draws the page with `add_classes`, and with
the width of the strip as `staffwidth`, at least `SHEET.minWidth`.

**Cursor.** `cursorTable()` of `notation/cursor.ts` gives each drawn note and rest its start and
its end in song seconds.

- The place of an element is its bar and its offset in the bar, in whole notes. The tick is that
  place times the ticks of a whole note. The tempo map of the bytes that play (`TempoMap`, 3.3)
  gives the seconds. Thus the cursor follows each tempo change of the sound, also for a played
  file whose notes are not on the grid.
- `cursorAt(table, songSec)` is a pure function of the table and the song time of `Player.now()`
  (6.7), the clock of the poses. Thus a seek, a pause, and the speed are always correct, as for
  the note lights.
- In each frame, the strip marks the elements that sound (`is-now`), and moves a play line. The
  line moves between the x places of two onsets with the song time (`playLineX()` of
  `sheet/pages.ts`). With reduced motion, it jumps from onset to onset. The x of an onset is the
  leftmost element that starts there, because abcjs draws a rest of a full bar in the middle of
  the bar, and the line never moves back. After the last onset, the line moves to the last bar
  line, which it reaches at the start of the next bar.
- At the end of a page, the next page shows. The strip draws that page in a hidden host
  `SHEET.aheadSec` before the turn, so the turn itself draws nothing. The hidden host keeps its
  layout and only hides, because abcjs measures its text.

**Head line.** The line shows "Bars {a} to {b} of {n}" and the button "Close the score". A text
of `transcribe()` adds the chip "From the MIDI file": a `midi` revision, a demo, and a file of the
device. The owner of a piece of a library also gets the button "Edit the score", which loads the
chunk `library` and opens the editor (11.7). The chip has the tooltip "The app made this score
from the MIDI file. It can differ from the printed score."

**Phone.** The page keeps a least width (`SHEET.minWidth`) and scrolls sideways, so that the play
line stays in view. In a narrow head line, the chip shortens with an ellipsis, so that "Edit the
score" and "Close the score" keep their size, 44 px on a touch screen.

**Accessibility.** The drawn page is an image with the label "Score, bars {a} to {b}", and its
SVG is hidden from a screen reader. A screen reader reads the notes in the editor (11.7). The
strip itself takes no focus, and its buttons do.

**Size.** The chunk `sheet` is about 160 kB after gzip, and abcjs is most of it. The toggle, the
key, the setting, and the code that loads the chunk add about 0.6 kB to the first download.

| Case | Text |
|---|---|
| Bar button, tooltip, and setting | Sheet music (S) / Sheet music: Off, On |
| Help line of the setting | Shows the score of the music above the bar. |
| Head line | Bars {a} to {b} of {n} / From the MIDI file / Edit the score / Close the score |
| A file above `SCORE_LIMITS` (a line in the strip) | This music is too long for the score. |
| The chunk did not load (with "Try again") | The score did not load. Check the connection. |

## 11.7 Editor

"Edit the score" opens the score editor for a piece that the user owns: an item of the row menu
(10.2) and a button of the sheet music (11.6). The editor is a panel over the stage, from the top
of the window to the bar, and it closes the drawer. A piece that the stage does not show opens
there first, with no play. The bar stays, so the user plays the music during an edit. The
strip of the sheet music and the note lights hide while the editor shows, because the editor
covers them, and a strip that moves down with the hidden bar (2.3) showed below the editor.
"Close the editor" shows the stage again.

```text
┌ Score editor ────────────────────────────────────────────────────────────┐
│ Morning Walk   Not saved                      [Undo] [Redo] [Save] [x]   │
│ [Notes] [Text] [Versions]                       < Bars 5 to 8 of 64 >    │
│ ┌──────────────────────────────────────────────┐ ┌ AI ─────────────────┐ │
│ │ Flute   ──o──[o]──│──o───o─│────────│─────   │ │ Tell the AI what    │ │
│ │ Cellos  ──o───────│────────│──o─────│─────   │ │ to change           │ │
│ └──────────────────────────────────────────────┘ │ [                 ] │ │
│ [Up][Down] [Oct up][Oct down] [#][b][n]          │ (o) Bars 5 to 8     │ │
│ [Rest][Split][Join] [Tie][Staccato] [Dynamics v] │ [Change the score]  │ │
│ Flute, bar 5, note G5, quarter note              └─────────────────────┘ │
└──────────────────────────────────────────────────────────────────────────┘
```

**Draft.** The editor holds a draft: the score text, the selected element, and the undo steps
(`EditorState` of `library/editor/state.ts`). The draft of a `midi` revision is the text of
`transcribe()`. Each change gives a new text. `checkScoreWith()` (11.4) runs on each new text, and
the page draws again. Undo and redo move between the texts, at most `EDITOR.undoSteps`. The draft
is changed when its text differs from the saved text. The check compares the texts, because a new
step after an undo can take the place of the saved step.

**Notes.** A click selects a note or a rest: the drawn element of the clicked node, else the
nearest drawn element within `CLICK_REACH`. The editor finds the element itself, because the
view box of the drawing (11.6) moves the places that the `clickListener` of abcjs gives. The left
and the right arrow keys move the selection in its voice, and turn the page at its end. With no
selection, the first arrow key selects the first element of the page.
`editElement(text, layout, element, action)` of `notation/edit.ts` is a pure function that
changes the text at the element. It needs the layout for the key and for the next element of a
join.

| Action | Key | Effect on the text |
|---|---|---|
| Pitch up, Pitch down | ↑ ↓ | One step of the scale of the key |
| Octave up, Octave down | Shift + ↑ ↓ | 12 semitones |
| Sharp, Flat, Natural | `+` `-` `N` | Sets the accidental of the note |
| Note name | A to G | Sets the pitch, in the octave nearest to the old pitch. A rest becomes a note near the middle line of its clef. |
| Rest | Delete, Backspace | The note becomes a rest of the same length, with no tie and no staccato dot |
| Split | `[` | Two elements of half the length each. The second keeps the tie. |
| Join | `]` | One element with the pitches of the element and the length of both. The tie of the next element stays only on the same pitches. |
| Tie | T | Adds or removes the tie to the next note |
| Staccato | `.` | Adds or removes the dot |
| Dynamics | the menu | Sets or removes the mark before the note |

- **The bar stays full.** Each action keeps the length of its bar, so no action can make a bar
  that the checks refuse. A split and a join give each rhythm.
- **Other notes keep their sound.** An accidental acts to the end of its bar (11.3). After each
  action, `editElement()` writes the accidentals of the bar again: each other note gets the
  accidental that keeps its pitch.
- **Refused actions.** A join needs a sum that is one note value, and a split a half that is one
  note value of at least a sixty-fourth note. A split and a join do not act inside a tuplet. A
  pitch stays in the MIDI range. A refused action changes nothing and shows its reason.
- **Score menu.** The menu "Score" is a plan. It will have the actions on the full score: it
  hides and shows staves, "Add a staff" asks for a name and an instrument of
  `PROMPT_INSTRUMENTS` (11.8), and "Remove the staff" removes the staff of the selection. "Add 4
  bars" adds a system of rests at the end, and "Remove the last bars" removes the last system.
  "Title, composer, and tempo" opens a dialog with these three fields. `PROMPT_INSTRUMENTS` moves
  into a pure module of `notation/` when "Add a staff" needs it.

**Text.** The tab "Text" shows the lines of the page in a text field with a fixed-width font, and
the header on page 1. A change acts after `EDITOR.textDelayMs` as one undo step. Below it, a list
gives each problem with its line and column in the full text. This tab is also the way for a
screen reader to read and write each note. A draft with problems shows their count in place of
the drawing.

**Play.** Space plays and pauses, also in the editor, except in a text field and on a control
that the keyboard focused. Before a play, a changed draft with no problem replaces the bytes of
the stage (`LibraryHost.replaceBytes()`). The music then starts at the first bar of the page
(`barStartSec()`). The play button of the bar plays the bytes on the stage.

**Save.** "Save" (also Ctrl or Cmd + S) sends the draft.

```typescript
/** The body of `POST /api/pieces/:id/revisions` (10.6). */
type SaveRequest =
  | { parent: number; text: string; origin: 'manual' | 'ai-edit'; note: string }
  | { parent: number; restore: number };
```

- `parent` is the head that the editor loaded. With a different head, the server gives 409, and
  the editor keeps the draft and offers "Load the new version".
- The origin is `ai-edit` when the draft holds a change of the AI since the last save, with the
  last instruction as the note. Else it is `manual`, with an empty note.
- The server runs `normalizeScore()` and `checkScore()`, and stores the normalized text. Problems
  give 422 `score` with the problems, and the editor shows the tab "Text". The new revision is
  the head. A save, a restore, and a delete count as writes (10.8).
- After a save, a stage that plays a different text gets the bytes of the saved text, and the
  strip shows the saved text (`LibraryHost.setHead()`). The row of the piece shows "Score".
- A draft with a problem cannot save. "Save" then shows the tab "Text" with the reason.
- "Save" is off while a save waits for the server, and Ctrl+S then does nothing. Thus a double
  click makes one revision, and no false conflict.
- A close with a changed draft opens a dialog first. After "Discard", a stage that plays a draft
  gets the bytes of the head again.

**Versions.** The tab lists the revisions, the newest first: the number, the kind, the origin,
the date, and the note. The uploaded file has the mark "Original", and the head the mark
"Current". "Listen" plays a revision on the stage with no change of the head. "Restore" adds a
new head with the content of that revision, after a dialog for a changed draft. The draft then
starts from the new head, and the stage gets its bytes. "Delete" removes a revision that is not
the head, after a dialog. A piece at `LIMITS.revisions` saves no new version until the user
deletes one.

**AI.** The AI panel stands at the right of the page, in each tab. It changes the draft with an
AI model (11.8). The result is one undo step, and the user listens before a save.

**Accessibility.** The drawn page has `role="application"` with the label "Score editor, notes".
A polite live region names the selected element (`elementLabel()` of `notation/edit.ts`): the
voice, the bar, the pitch or "rest", and the note value. A refused action shows its reason in the
same region. Each tool is a button with its key in `aria-keyshortcuts` and in its tooltip.

**Phone.** The editor fills the screen above the bar. The tools scroll sideways in one row of
44 px. The AI panel is a fourth tab, "AI".

| Case | Text |
|---|---|
| Heading, state | Score editor / Saved / Not saved |
| Buttons | Undo / Redo / Save / Close the editor |
| Tabs | Notes / Text / Versions, and AI on a phone |
| Pager | Bars before / Next bars / Bars {a} to {b} of {n} |
| Before the first save of a `midi` revision | This score comes from your MIDI file. After you save an edit, the music plays from the score. The MIDI file stays in the versions. |
| Load | Loading the score / This music is too long for the score. |
| Tools | Pitch up / Pitch down / Octave up / Octave down / Sharp / Flat / Natural / Rest / Split / Join / Tie / Staccato / Dynamics / No mark |
| No selection | Select a note or a rest. The arrow keys move the selection. |
| Refused actions | A tuplet keeps its notes. / These two notes do not make one note value. / This note does not split into two note values. / The bar has no next note to join. / This tool acts only on a note. / The note cannot go higher or lower. / The editor cannot change this element. Change it in the tab Text. |
| Selected element | {voice}, bar {n}, note {pitch}, {note value} / {voice}, bar {n}, chord {pitches}, {note value} / {voice}, bar {n}, rest, {note value} |
| Problems | {n} problems / Line {line}, column {column}: {message} |
| "Save" with problems | Correct the problems before you save. |
| A newer head | A newer version of this music exists. Load it, and then make your change again. / Load the new version |
| Close with a changed draft | Discard the changes? / Discard / Keep editing |
| Versions row | Version {n} · {MIDI file or Score} · {origin} / {date}, {time} · {note} / Restored from version {n} |
| Origins | Upload / Edit / AI / AI edit / Restored |
| Marks of a row | Original / Current |
| Versions buttons | Listen / Restore / Delete |
| Delete a version | Delete this version? You cannot undo this. |
| Versions at the limit | This music has 50 versions. Delete a version to save a new one. |

## 11.8 AI

An AI model writes a new score from a text of the user, and changes a score from an instruction.
The server calls the model with the AI SDK (`ai` 7): `streamText()` with `instructions`,
`messages`, `maxOutputTokens`, and `abortSignal` (`runScoreTask()` of `ai/run.ts`).

**Providers and keys.**

```typescript
/** The two AI services: the Vercel AI Gateway and OpenRouter. */
type AiProvider = 'gateway' | 'openrouter';
```

- `createGateway({ apiKey })` of `ai` and `createOpenRouter({ apiKey })` of
  `@openrouter/ai-sdk-provider` make the model of a request (`modelFor()` of `ai/providers.ts`).
- **Both key kinds.** A user stores an own key for each service ("AI keys"). The server can also
  hold `AI_GATEWAY_API_KEY` and `OPENROUTER_API_KEY`. A key of the user lets a person use the AI
  with no cost for the project. A key of the server lets a new user try the AI at once, inside a
  small free limit.
- **Order.** A request uses the key of the user for its service, else the other key of the user.
  With no key of the user, it uses the key of the server while the free limit lasts, with
  `SERVER_MODEL` (`chooseKey()` of `ai/providers.ts`). With no key, the page shows "Add an API
  key to use the AI."
- **Stored keys.** `PUT /api/ai/keys/:provider` with `{ key }` stores the key with AES-256-GCM
  (`sealKey()` of `ai/keys.ts`). The secret is `PAWCHESTRA_KEY_SECRET`, and the nonce is random.
  The user id and the service name are the additional data, so a row does not open for a
  different user. `secret` holds the encrypted key and its tag. A row that does not open counts
  as no key. The answer, `GET /api/ai/keys`, and `Me.keys` give only the last four characters
  (`AiKeyInfo`). `DELETE` removes the key. A key has 8 to 500 printable ASCII characters and no
  space. A save and a removal count as writes (10.8).
- **Models.** `AI_MODELS` of `ai/models.ts` lists the models that the page offers. Both services
  use the same ids (the public lists `https://ai-gateway.vercel.sh/v1/models` and
  `https://openrouter.ai/api/v1/models`, read on 16 November 2026).

| Model id | Use |
|---|---|
| `anthropic/claude-sonnet-5.5` | The default with a key of the user |
| `anthropic/claude-haiku-5.5` | The model with the key of the server, because its price is the lowest of the list |
| `anthropic/claude-opus-5.5`, `openai/gpt-6-luna`, `google/gemini-4-hydrogen` | Other choices with a key of the user |

**Requests.** Both routes answer with an event stream (`text/event-stream`), because a call can
take more than one minute, and the page shows its progress. Each event has the name of its type
and one JSON line.

```typescript
/** The body of `POST /api/ai/generate`. */
interface GenerateRequest {
  /** The text of the user, at most `AI_LIMITS.promptChars`. */
  prompt: string;
  bars: 8 | 16 | 32 | 64;
  provider?: AiProvider;
  model?: string;
}

/** The body of `POST /api/ai/edit`. */
interface EditRequest {
  pieceId: string;
  /** The draft of the editor. */
  text: string;
  instruction: string;
  /** The whole score, or the systems that hold the bars `from` to `to`. */
  scope: { kind: 'all' } | { kind: 'bars'; from: number; to: number };
  provider?: AiProvider;
  model?: string;
}

/** `bars` is the number of bars of the first voice in the text that the model wrote so far. */
type AiEvent =
  | { type: 'status'; phase: 'write' | 'check' | 'repair'; call: number; bars: number; problems: number }
  | { type: 'done'; piece?: PieceDetail; text?: string }
  | { type: 'error'; code: AiErrorCode; problems?: Problem[]; text?: string };

type AiErrorCode = 'no-key' | 'bad-key' | 'limit' | 'rate' | 'invalid' | 'service' | 'full';
```

- **Generate.** The server saves a valid result at once as a new private piece, with the origin
  `ai-generate` and the prompt as the note. The title and the composer come from `T:` and `C:`.
  Thus a result that cost tokens is never lost. `done` gives the piece, and the page plays it.
  The limits of the library count again in the transaction of the save (10.8), because another
  tab can add music during the stream. A full library then gives the `error` event `full`.
- **Edit.** `done` gives the new text of the draft, and the server saves nothing. The editor
  owns the draft.
- **Bar range.** For the scope `bars`, the server sends the model the header and the systems of
  the range (`sliceBars()`). It puts the answer back with `spliceBars()`. The answer must keep the
  voices and the number of bars. A text above `AI_LIMITS.editChars` needs a bar range.
- **Stop.** "Stop" closes the stream. The server then stops the call of the model.
- **One answer form.** A request that the server refuses before the call of the model, such as
  `no-key` or `limit`, also gets a stream with one `error` event. Thus the page reads each result
  in one way. Only the faults of the page get a JSON error before the stream (`ApiError`, 10.6):
  401 with no session, 400 for a body off its schema, a scope above its limit, or a bar range
  that ends after the last bar, 404 for a piece of the scope `edit` that the user does not own,
  and 409 `limit` for a full library of `generate`. These cases have no text of 11.8, and the
  page checks them first.
- **Events.** The event name is the type, and the data is the JSON of the event. A call sends
  `write` each time the first voice gets a bar, then `check`. A repair sends `repair` with the
  next call and the number of problems that it sends, for the progress line. A request that ends
  with `done` or `error` closes the stream.
- **Usage rows.** A request adds its row to `ai_usage` before the first call, with the result
  `running`. `reserveRequest()` of `routes/ai.ts` counts the limits and adds the row in one
  transaction that holds the advisory lock `USAGE_LOCK`. Thus two requests at the same time both
  count, also on two instances. At the end, the row gets the tokens, the calls, and `ok`,
  `invalid`, `error`, or `stopped`.

**Prompt.** `SCORE_PROMPT` of `ai/prompts.ts` is the instruction text. It holds:

1. The task: write music as a score text, and answer with one code block that holds the full
   text and no other text.
2. The rules of 11.2, as a short list.
3. `PROMPT_INSTRUMENTS`: a table of the instruments with their GM program, clef, and range that
   sounds, one for each section of 3.5, and the drum kit. The piano has two voices. The
   percussion voice plays the standard kit, because the Orchestra kit puts timpani on the keys of
   the hi-hat and the crash cymbal (3.6).
4. The example of 11.2.

The user message of a new score is the text of the user and the number of bars. The user message
of a change is the instruction, the scope, and the score text. Each message starts with fixed
words (`GENERATE_START`, `EDIT_START`, `REPAIR_START`), which the offline model reads. The model has no tools, and the
server uses its answer only as a score text. Thus a text of the user cannot make the server do a
different task.

**Check and repair.** The server takes the code block of the answer (`answerText()`), and runs
`normalizeScore()` and `checkScore()` (11.4). With problems, it calls the model again with its
answer and the first `AI_LIMITS.problems` problems as the next messages, at most
`AI_LIMITS.calls` calls for one request. The answer of a bar range must also keep the voices
and the number of bars of the excerpt, and the whole text after `spliceBars()` gets the checks
of a save. The HTTP status 401 or 403 of the service gives `bad-key`, 429 gives `rate`, and
each other failure, a call above `AI_LIMITS.callSeconds`, and a task above
`AI_LIMITS.taskSeconds` give `service`. The task deadline holds all calls of one request, and it
stays below the function limit of Vercel (10.11). After the last
call, `error` with the code `invalid` gives the problems and the text. The page then offers the
text in the tab "Text" of the editor, where the user corrects it by hand.

**Limits.** `AI_LIMITS` of `library/api.ts` holds each value, because the page checks the same
limits first, as for `LIMITS` (10.5). `usageCounts()` of `ai/limits.ts` counts the rows of
`ai_usage` (10.5) since the start of the UTC day and in the last minute. Above `perMinute`, the
answer is `rate`. Above `perDay` or the free limit, it is `limit`. The counts of a user use the
account key of a row (`accountKey()`): the HMAC-SHA256 of the email address in lower case, with
the secret of the sessions. A delete of the account keeps the rows, so a new account with the same
address cannot reset the limits.

| Limit | First value | Reason |
|---|---|---|
| `promptChars` | 2,000 | A description of music is short. |
| `outputTokens` | 32,000 | Several times the text of 64 bars of 12 voices. |
| `calls` | 3 | One call and two repairs. |
| `problems` | 20 | The first problems show the faults of a text, and a long list costs tokens. |
| `callSeconds` | 120 | A call that hangs must end. |
| `taskSeconds` | 270 | The stream ends with an event before the 300 s limit of the function. |
| `perMinute`, `perDay` | 4, 100 | For each user, with each key. |
| `freePerDay`, `freeTotalPerDay` | 5, 100 | With the key of the server: for each user, and for all users. |
| `editChars`, `editBars` | 24,000, 32 | The largest whole-score change, and the largest bar range. |

The free limit is the cost guard. A call of 3,000 input tokens and 8,000 output tokens costs
about 0.005 USD with the model of the server key. Thus 100 free requests of three calls each
cost at most about 1.50 USD for each day.

**Offline model.** `PAWCHESTRA_AI_FAKE=1` replaces both services with `fakeModel()` of
`ai/fake.ts`: a `MockLanguageModelV4` of `ai/test` that streams a text in parts. Thus the local
run needs no key, and the stream, the checks, and the repair run through the code of
production. The module loads only with the variable.

- With no key of the user, the offline model serves the free requests as a key of the server
  does: the row has the key source `fake`, the free limit counts it, and `ServerConfig.ai.serverKey`
  is true. Thus the local run shows the key line and the free count of production.
  `AI_FREE_PER_DAY` raises the limit for a long check.

- `fakeScore()` makes the text from the prompt with a seeded generator. The word "waltz" gives
  3/4, and each other prompt gives 4/4. The voices are the instruments that the prompt names, or
  flute, violin, and cello. The title is the first six words of the prompt.
- A prompt with the word "broken" gives one short bar in the first answer and a correct second
  answer. Thus a check can see the repair.
- A change moves the first voice of the scope up by one octave, so a person hears it.
- The production entry stops at its start when the variable is set (10.11).

**Privacy.** A request sends the prompt and the score text to the service, and through it to
the company of the model. It sends no name, no email address, and no user id (10.9).

**Screens.** The chunk `editor` holds the three screens (`library/editor/`, 10.10).
`runAiRequest()` of `library/editor/stream.ts` sends a request with `fetch` and reads the events
of its stream. A JSON error before the stream gives the text of its code: `limit` gives the text
of a full library (10.2).

- **Key line.** "Uses your key of {service}." names the service of the first key of the user. A
  request then sends that service, and the server uses the other key when this one is missing.
  With no key of the user, the line gives the free requests of the key of the server, or tells
  that the user used them. With no key at all, it says "Add an API key to use the AI.". The link
  of the line opens the dialog "AI keys". Its text is "Use your own key" for a user with no key,
  because "AI keys" tells a new user nothing (`showKeyLine()`).
- **Make music with AI.** The dialog opens from the first screen, the tab "Music", and the
  library (10.2). It has the text field "Describe the music", the ideas, "Length", and one row
  at its end: the key line at the left, and "Make music" at the right. Thus the main button
  stands beside the requests that remain. On a narrow screen, the button stands below the
  line.
  - **Ideas.** Four small buttons write a description into the text field (`AI_IDEAS`), so that
    a user with no idea starts with one click and then changes the text.
  - **Length.** A segmented control of four names, "Medium" first (`LENGTH_TEXTS`). A help line
    gives the bars and the time of the selection, because most users do not count in bars.
  - **Model.** A key of the user adds "AI model" with the models of `ServerConfig.ai`.
  - **Send.** "Make music", or Ctrl or Cmd with Enter in the text field. An empty description
    shows "Describe the music first." and keeps the focus in the field.
  - **Run.** The fields are off. The progress and "Stop" take the place of the button. The bar
    shows the part of the bars that the AI wrote, from the `bars` of the status events, and it
    moves with no known part during a repair. One line tells that the run can take one minute.
    A close of the dialog also stops the request.
  - **End.** The dialog closes, the new piece plays, and the tab "Music" shows its row in
    "Library". The status line of the library names the new piece. A failure shows its text in
    the dialog, and the description stays.
- **Change the music with AI.** The dialog `ChangeDialog` changes a piece of the user with one
  instruction and no editor, so that a user with no knowledge of notes can go on after the first
  result. It opens from "Change with AI": the button below the current row of the library, and
  an item of the row menu (10.2). It has a line that names the piece, the text field "Tell the AI
  what to change", four ideas (`CHANGE_IDEAS`), a line about the versions, and the key line with
  "Change the music".
  - **Run.** The piece shows on the stage first, because `transcribe()` uses its seat names for
    a head of the kind `midi`. The request is `POST /api/ai/edit` with the text of the head and
    the scope `all`. The page then saves the result as a new revision with the origin `ai-edit`
    and the instruction as its note (11.5), and plays it. The dialog closes, and the status line
    of the library tells the result.
  - **Limits.** A text above `AI_LIMITS.editChars` shows a line that sends the user to the
    editor, where a change takes the bars of one page. A newer head and a full list of versions
    show their own lines. An open score editor closes before the dialog opens, because a draft
    of the editor has the old head.
- **AI panel of the editor.** The panel has the text field "Tell the AI what to change", the
  scope, the button "Change the score", and the key line. The scope is "Bars {a} to {b}", the
  bars of the page, or "The whole score". A draft above `AI_LIMITS.editChars` has only the bar
  range. The request sends no model, so the server uses the default model. The result line tells
  the end. An `invalid` result with a text becomes one undo step, and the tab "Text" shows its
  problems.
- **AI keys.** A dialog with one row for each service: the state, a password field, "Save", and
  "Remove". Its first line tells that the free requests need no key, and what an own key gives. The page checks the form of a key before the request. The status line tells each
  result. A link "Get a key" opens the key page of the service in a new tab, with no referrer
  (2.7): `KEY_PAGES` of `library/editor/texts.ts`.

| Case | Text |
|---|---|
| Dialog | Make music with AI / Describe the music / Ideas / Length / AI model / Make music / Stop |
| Example in the text field | A happy waltz for flute, two violins, and cello |
| Ideas | Happy waltz / Sad piano / Brass march / Lullaby |
| Lengths | Short: 8 bars, about 15 seconds. / Medium: 16 bars, about 30 seconds. / Long: 32 bars, about 1 minute. / Very long: 64 bars, about 2 minutes. The AI needs more time for it. |
| An empty description | Describe the music first. |
| Key line | Uses your key of {service}. / Free requests left today: {n}. / You used the free requests of today. Add your own key to make more music. / Add an API key to use the AI. |
| Key line, the link | AI keys / Use your own key |
| Progress | The AI writes the music: {n} bars / The app checks the score. / The AI corrects {n} problems (call {k} of 3). / This can take one minute. The music plays when it is ready. |
| Editor panel | Tell the AI what to change / The whole score / Bars {a} to {b} / Change the score |
| After a change | The AI changed the score. Listen, and then save or undo. |
| Change dialog | Change the music with AI / The AI changes "{title}", and the result plays. / Tell the AI what to change / Ideas / Each change makes a new version. You can restore an earlier version in "Versions". / Change the music / Stop |
| Change dialog, the ideas | More dramatic / A soft introduction / Faster / Add a flute |
| Change dialog, an empty instruction | Tell the AI what to change first. |
| Change dialog, a text above the limit | This music is too long for one change. Select "Edit the score", and change the bars of one page. |
| Change dialog, a newer head | A newer version of this music exists. Try the change again. |
| Library, after the AI made or changed a piece | The AI made "{title}". It plays now. / The AI changed "{title}". It plays now. |
| `invalid` | The AI did not make a valid score. Try again, or correct the text. |
| `bad-key` | The AI service refused the key. Check the key. |
| `service` | The AI service did not answer. Try again later. |
| `limit` | You reached the limit of today. Try again tomorrow. |
| `rate` | Too many requests. Wait one minute. |
| `full` | Your library is full. Delete music to add more. |
| AI keys | AI keys / Vercel AI Gateway / OpenRouter / No key / Key ends with {last4} / Key / New key / Save / Remove / Get a key |
| AI keys, help | You need no key for the free requests. With your own key, you have no free limit, and you select the AI model. / The server keeps your key encrypted. It uses the key only for your requests, and it does not show the key again. |
| AI keys, a key of a wrong form | A key has 8 to 500 characters with no space. |
| AI keys, status | {service}: Key ends with {last4} / {service}: No key |

## 11.9 Modules

| Module | Job | Pure | Loads |
|---|---|---|---|
| `notation/` | The score text: the profile, the lines, the checks, both conversions, the cursor table, and the edits | yes | chunk `sheet`, chunk `editor`, and the server |
| `sheet/` | The strip: the pages that abcjs draws, the play line, and the staves | no | chunk `sheet` |
| `library/` | The API client, the library panel, the dialogs, and the share image | no | chunk `library` |
| `library/editor/` | The score editor, the versions, and the AI screens: `editor.ts` (`ScoreEditor`), `state.ts` (`EditorState`), `ai-dialogs.ts` (`GenerateDialog`, `ChangeDialog`, `KeysDialog`), `stream.ts`, `context.ts` (`EditorContext`), `texts.ts`, and `editor.css` | no | chunk `editor` |
| `packages/server/` | The server of 10.11 | no | server only |

The AI code of the server is in `packages/server/src/ai/`: `keys.ts` (`sealKey()`, `openKey()`),
`key-store.ts` (the rows of `ai_key`), `limits.ts` (the counts), `models.ts` (`AI_MODELS`),
`prompts.ts`, `providers.ts`, `run.ts` (the calls, the checks, and the repairs), and `fake.ts`.
The routes are `routes/revisions.ts` (11.5, 11.7), `routes/keys.ts`, and `routes/ai.ts` (11.8).

`notation/` follows the rules of a pure module (7.1): each input is an argument, and it reads no
clock and no DOM. It uses `parseOnly()` and `setUpAudio()` of abcjs, which read neither. Only
`notation/engine.ts` imports abcjs, and only `sheet/` and the editor call `renderAbc()`. The
files of `notation/` are `types.ts`, `profile.ts`, `bars.ts`, `engine.ts`, `score-check.ts`,
`check.ts`, `to-midi.ts`, `from-midi.ts`, `key.ts`, `cursor.ts`, and `edit.ts`. The files of
`sheet/` are `sheet.ts` (`SheetMusic`, and `transcribeBytes()` for the editor), `pages.ts` (the
pure helpers of the strip), and `sheet.css`.

`notation/types.ts` holds the types, with `readonly` on each field. The snippet leaves it out.
`Problem` comes from `library/api.ts` as a type.

```typescript
/** The header of a score text (11.2). */
interface ScoreHeader {
  title: string;
  composer: string;
  meter: { beats: number; unit: number };
  /** The unit length of `L:`: 4, 8, or 16. */
  unitLength: number;
  /** Quarter notes for each minute. */
  tempo: number;
  key: string;
  voices: VoiceInfo[];
}

interface VoiceInfo {
  id: string;
  name: string;
  clef: 'treble' | 'alto' | 'tenor' | 'bass' | 'perc';
  /** The GM program, or the drum kit of a percussion voice. */
  program: number;
  percussion: boolean;
  /** The line of the `V:` field, from 1. */
  line: number;
}

/** One bar of the piece. All voices share it. */
interface ScoreBar {
  /** Whole notes from the start of the piece. */
  start: number;
  length: number;
  meter: { beats: number; unit: number };
  /** Quarter notes for each minute at the start of the bar. */
  tempo: number;
}

/** One drawn note or rest. */
interface ScoreElement {
  voice: number;
  bar: number;
  /** Whole notes from the start of the bar. */
  offset: number;
  length: number;
  kind: 'note' | 'rest';
  /** The place in the score text. */
  startChar: number;
  endChar: number;
  tuplet: boolean;
}

/** One sounding note, with its ties joined. */
interface ScoreNote {
  voice: number;
  pitch: number;
  velocity: number;
  /** Whole notes from the start of the piece. */
  start: number;
  length: number;
  /** The place in the score text, or `null` for a grace note. */
  startChar: number | null;
}

/** The drawn part of a score text: the input of the cursor table. */
interface ScoreLayout {
  header: ScoreHeader;
  bars: ScoreBar[];
  elements: ScoreElement[];
}

interface ScoreTune extends ScoreLayout {
  notes: ScoreNote[];
}

interface ScoreMidi {
  bytes: Uint8Array;
  /** The port and the channel of each voice (11.4). */
  channels: { port: number; channel: number }[];
}

interface Transcript {
  text: string;
  /** The index of the seat of each voice (11.3). */
  seats: number[];
}

/** One system: its comment line and one line for each voice, with the place of each bar. */
interface ScoreSystem {
  /** The first bar of the system, from 0. */
  firstBar: number;
  line: number;
  start: number;
  end: number;
  lines: VoiceLine[];
}

/** The text of one page, and the place of each copied line in the score text (11.6). */
interface PageText {
  text: string;
  lines: { pageStart: number; textStart: number; length: number }[];
  firstBar: number;
  barCount: number;
}

/** The time of one drawn element (11.6). */
interface CursorEntry {
  startSec: number;
  endSec: number;
  /** The latest end of this entry and of each entry before it, for the search of cursorAt(). */
  reachSec: number;
  startChar: number;
  voice: number;
  bar: number;
}

/** The entries from `first` to `end` (excluded) whose end is after the time sound. */
interface CursorPlace {
  first: number;
  end: number;
  /** The bar of the last entry that starts at or before the time. */
  bar: number;
}

// notation/profile.ts and notation/bars.ts
function readHeader(text: string): { header: ScoreHeader | null; problems: Problem[] };
function scoreLines(text: string): { systems: ScoreSystem[]; problems: Problem[] };
function normalizeScore(text: string): string;
function pageCount(text: string): number;
function pageText(text: string, page: number, voices: readonly string[]): PageText;
function sliceBars(text: string, from: number, to: number): string;
function spliceBars(text: string, from: number, to: number, excerpt: string): string;

// notation/engine.ts, notation/check.ts, and notation/to-midi.ts
function readLayout(text: string): { layout: ScoreLayout | null; problems: Problem[] };
function readScore(text: string): { tune: ScoreTune | null; problems: Problem[] };
function checkScore(text: string): ScoreCheck;
function scoreMidi(tune: ScoreTune): ScoreMidi;

// notation/from-midi.ts and notation/key.ts
function transcribe(
  timeline: Timeline,
  seating: Seating,
  names: readonly string[],
): Transcript | null;
/** The step form of transcribe() (7.2): one step for each voice. */
function transcribeSteps(
  timeline: Timeline,
  seating: Seating,
  names: readonly string[],
): Steps<Transcript | null>;
function estimateKey(weights: readonly number[]): KeyInfo;

// notation/cursor.ts
function cursorTable(layout: ScoreLayout, timeline: Timeline): CursorEntry[];
function cursorAt(table: readonly CursorEntry[], songSec: number): CursorPlace;

// notation/score-check.ts and notation/edit.ts
function checkScoreWith(text: string, checkBytes: BytesCheck): ScoreCheck;
function editElement(
  text: string,
  layout: ScoreLayout,
  element: ScoreElement,
  action: EditAction,
): EditResult;
function elementLabel(text: string, layout: ScoreLayout, element: ScoreElement): string;
/** The state of the tools for an element: its accidental, tie, staccato dot, and mark. */
function elementMarks(text: string, layout: ScoreLayout, element: ScoreElement): ElementMarks | null;
```

The server imports `notation/` with relative paths, as the tools do: `checkScore()` of
`src/notation/check.ts` gives the bytes of a saved text. It runs in Node with no DOM, because
`notation/engine.ts` imports the CommonJS entry of abcjs as a default import.

The app shows a piece of a library with `App.openPiece()` (10.3). The piece carries its owner
flag, the kind of its head, and its score text when the page has it (`LibraryPiece`). The
editor reaches the stage through `LibraryHost` of `library/host.ts`:

```typescript
/** Makes the score text of MIDI bytes with transcribe() of the chunk `sheet` (11.3). */
transcribe(bytes: Uint8Array): Promise<string | null>;
/** Replaces the bytes of the piece on the stage, and keeps its link, its title, and its owner. */
replaceBytes(bytes: Uint8Array, text: string | null, startSec: number, play: boolean): Promise<boolean>;
/** Gives the piece on the stage the new head of a save or a restore, for the strip (11.6). */
setHead(id: string, kind: RevisionKind, text: string | null): void;
/** buildScore() as the check of the bytes of checkScoreWith() (11.4). */
readonly checkBytes: BytesCheck;
/** Loads the chunk `editor` (10.10). */
loadEditor(): Promise<typeof EditorScreens>;
```

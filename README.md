# Pawchestra

Pawchestra is a WebGL MIDI player where an orchestra of 3D animals plays music on a small stage.

Try it live: <https://www.pawchestra.com/>

![Pawchestra](docs/pawchestra.webp)

## Features

- **3D animal orchestra.** Animals play strings, woodwinds, brass, percussion, piano, and harp,
  and an animal choir sings. Their movements match each note: fingers, bow strokes, breaths, mallet
  strokes, and keys.
- **Classical music and your own MIDI files.** Open the "Music" tab in the drawer to browse the
  built-in public domain pieces. To play your own file, choose "Open a MIDI file" or drop a `.mid`
  file onto the page. You can also link directly to a demo with `#demo=<id>`, such as
  <https://www.pawchestra.com/#demo=bach-bwv1047>.
- **SoundFont synth.** An AudioWorklet plays the instruments from a SoundFont with real concert
  hall reverb.
- **Three venues.** Change "Scene" in the "Settings" tab to put the stage in one of three places:
  - "Concert hall": a shoebox hall of wood, ivory, and gold, with an organ (the default).
  - "Town": a Christmas market in an old Nordic town on a winter evening.
  - "Island": a tropical island beach on a sunny day.
- **Camera.** Drag to orbit the stage with the free camera. Switch to the Cinematic camera (using
  the clapperboard button on the bar or the C key) to cut between shots of the sections as they
  play, in a 21:9 frame.
- **Seats.** The "Seats" tab lists every seat with "Mute" and "Solo" buttons. In the free camera,
  click an animal to toggle solo for its seat, or click the floor to clear all solos. Soloing moves
  the spotlight to the soloed players.
- **Notes on screen.** Use the "Show notes" setting to display note lights or sheet music for the
  piece above the bar. The note lights show a roll of notes with one lane per seat.
- **Other settings.** "Section size" adjusts how many animals appear in the strings and choir.
  "Quality", "Frame rate", and "Wireframe" control how the scene renders.
- **Small static app.** Pawchestra runs in the browser using WebGL and Web Audio, with an initial
  download under 1 MB after gzip.

## Getting started

### Prerequisites

- [Node.js](https://nodejs.org/) version 24 or newer
- [pnpm](https://pnpm.io/) version 12

### Run locally

1. Install dependencies:
   ```bash
   pnpm install
   ```

2. Start the local development server:
   ```bash
   pnpm dev
   ```

3. Open the address the command prints (`http://localhost:5173` by default).

### Build for production

Create a static build in `dist/`:
```bash
pnpm build
```

## Controls

| Key or gesture | Action |
|---|---|
| `Space` | Play or pause |
| `Left` / `Right` | Seek backward or forward 5 seconds |
| `Up` / `Down` | Turn the volume up or down |
| `Home` | Return to the start |
| `C` | Switch between the free camera and the Cinematic camera |
| `N` | Show or hide note lights |
| `S` | Show or hide sheet music |
| `M` | Toggle mute |
| `F` | Toggle full screen |
| `Escape` | Close the drawer, a message, or a dialog |
| Drag (> 4 px) | Orbit the free camera (switches from Cinematic to free camera) |
| Scroll / Pinch | Zoom in or out |
| Click on an animal | Toggle solo for that animal's seat (free camera only) |
| Click on the floor | Clear all solos (free camera only) |

## Browser support

Pawchestra requires WebGL2 and supports the current and previous major versions of Chrome, Firefox,
and Safari (on macOS and iOS), as well as Chrome on Android. Desktop browsers are the primary
target. Phones play the music at lower visual quality.

## Privacy

The site counts page views with Vercel Web Analytics, which sets no cookies and stores no personal
identifiers. There is no service worker. Any MIDI file you open stays on your device and is never
sent to a server. The live site's [`/privacy`](https://www.pawchestra.com/privacy) page lists the
same details.

## Technology

- [Three.js](https://threejs.org/) renders the stage with WebGL2.
- Built with [TypeScript](https://www.typescriptlang.org/) and [Vite](https://vite.dev/). The UI is
  small, so it does not use a framework.
- [spessasynth_core](https://github.com/spessasus/spessasynth_core) plays the SoundFont in an
  AudioWorklet.
- [abcjs](https://abcjs.net/) draws the sheet music.
- [Oxlint](https://oxc.rs/) lints the code, and oxfmt formats it.
- [Vercel](https://vercel.com/) hosts the static site, and Vercel Web Analytics counts page views.

## Architecture

A single `Score` drives both the audio and the animals. `poseAt()` computes each pose solely from
the score, the stage layout, and the song time, so seeking, pausing, or changing speed always
produces the right pose.

```text
 .mid file
     │
     v
 ┌────────┐    ┌────────┐    ┌────────┐    ┌──────────┐
 │ midi/  │───>│ score/ │─┬─>│ pose/  │───>│ render   │───> canvas
 │ parse  │    │ Score  │ │  │ poseAt │    │ Three.js │
 └────────┘    └────────┘ │  └────────┘    └──────────┘
                          │      ^              ^
                          │   models/        shots/
                          │
                          │  ┌──────────────────────────┐
                          └─>│ audio: SoundFont synth   │───> speakers
                             └──────────────────────────┘
```

- `packages/core/src/midi/`: Parses Standard MIDI File bytes into tracks of events.
- `packages/core/src/score/`: Builds the `Score` with timed notes, sections, and player seats.
- `packages/core/src/pose/`: Calculates each animal's pose at a given song time: bow strokes,
  fingers, breaths, and mallet strokes.
- `packages/core/src/models/`: Builds the animal bodies, instruments, and stage layout.
- `packages/core/src/shots/`: Plans camera shots and computes the camera for a given song time.
- `packages/render/src/`: Renders the stage with Three.js: venues, lights, the spotlight, quality
  tiers, and animal bones.
- `packages/audio/src/`: Plays the SoundFont in an AudioWorklet. A Worker decodes the SoundFont
  files before playback.
- `packages/core/src/notation/`: Converts between MIDI and score text, and checks score text.
- `apps/web/src/sheet/`: Displays the sheet music drawn by abcjs along with the play line.
- `apps/web/src/app/`, `apps/web/src/ui/`: Handles the load flow, transport, seat list, URL hash,
  and settings.
- `apps/web/src/agent/`: Browser tools for an AI agent via WebMCP, letting the agent play ABC
  notation text or a MIDI file on the stage.
- `apps/web/src/gallery/`: Development pages `gallery.html` and `views.html`.
- `apps/web/src/test-page/`: Development page `test.html` at `/test`, where one animal plays or
  conducts a test phrase for its role on the app's stage.
- `tools/`: Build scripts, probes, and image tools
  ([`docs/agents/commands.md`](docs/agents/commands.md)).

The modules of `packages/core` (`midi/`, `score/`, `seating/`, `pose/`, `models/`, `shots/`,
`lens/`, `notation/`, and `contract/`) are pure. They take
all inputs as arguments, read no clock, and touch no DOM, so they also run in Node. See
Design 7.1 in [`docs/design/07-architecture.md`](docs/design/07-architecture.md) for details.

## Contributing

See [`CONTRIBUTING.md`](CONTRIBUTING.md) for setup, checks, and rules for changes. The design is
in [`docs/design.md`](docs/design.md). All unit tests are currently paused: `pnpm test` runs no
tests, and `pnpm test:paused <path>` runs a single paused file.

## Credits

Pawchestra includes the third-party files below. The build writes all their licenses into
`third-party-licenses.txt`, linked from the app's credits dialog.

- **Demo pieces:** [`demos/README.md`](demos/README.md) lists the source, license, and checksum
  of each piece.
- **SoundFont:** [`assets/soundfont/README.md`](assets/soundfont/README.md) (GeneralUser GS and
  the Versilian Studios libraries).
- **Hall reverb:** [`assets/hall/README.md`](assets/hall/README.md) (St Paul's Hall, University
  of Huddersfield, and the Konzerthaus Detmold, CC BY 4.0).
- **Font:** [`assets/fraunces/README.md`](assets/fraunces/README.md) (Fraunces, SIL Open Font
  License).
- **GitHub mark:** [`assets/github-mark/README.md`](assets/github-mark/README.md) (MIT license).
- **Animal models:** Each folder in [`assets/models/`](assets/models/) has a README with the origin
  and checksums of its files.

## License

- **Code:** Licensed under the [Apache License 2.0](LICENSE).
- **Animal models:** The files in `assets/models/` and `packages/core/src/models/bodies/` are
  licensed under [CC BY-NC 4.0](assets/models/LICENSE). You can use, change, and share them, but not
  for commercial purposes.
- **Your output:** You own the videos, images, and audio you make with Pawchestra, and you can use
  them for any purpose, including commercial use. This grant covers the animals as they appear in
  your output, but it does not cover the model files.
- **Name and logo:** The licenses do not cover the name "Pawchestra" or the paw logo. Give any fork
  a different name, though it can say that it is "based on Pawchestra".
- **Third-party files:** The demo files, SoundFont, and hall reverb keep their own licenses, listed
  in the app's credits dialog and in each folder's README file.

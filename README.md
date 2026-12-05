# Pawchestra

Pawchestra is a WebGL MIDI player. An orchestra of 3D animals plays the music on a small stage.

Live site: <https://www.pawchestra.com/>

![Pawchestra](docs/pawchestra.webp)

## Features

- **3D animal orchestra.** The animals play the strings, the woodwinds, the brass, the
  percussion, the piano, and the harp, and a choir of animals sings. The poses follow each note:
  the fingers, the bow strokes, the breaths, the mallet strokes, and the keys.
- **Classical music and your own MIDI files.** The tab "Music" of the drawer lists the built-in
  public domain pieces. To play your own file, select "Open a MIDI file", or drop a `.mid` file on
  the page. A link with `#demo=<id>` opens a demo, for example
  <https://www.pawchestra.com/#demo=bach-bwv1047>.
- **SoundFont synth.** An AudioWorklet plays the instruments from a SoundFont, with the reverb of
  a real concert hall.
- **Three venues.** The setting "Scene" in the tab "Settings" puts the stage in one of three
  places:
  - "Concert hall": a shoebox hall of wood, ivory, and gold, with an organ. This venue is the
    default.
  - "Town": the Christmas market of an old Nordic town on a winter evening.
  - "Island": the beach of a tropical island on a sunny day.
- **Camera.** The free camera orbits the stage with a drag. The Cinematic camera (the clapperboard
  button of the bar, or the key C) cuts between film shots of the sections that play, in a 21:9
  frame.
- **Seats.** The tab "Seats" has a row for each seat, with the buttons "Mute" and "Solo". With the
  free camera, a click on an animal turns the solo of its seat on or off, and a click on the floor
  clears each solo. A solo moves the spotlight to the soloed players.
- **Notes on screen.** The setting "Show notes" shows the note lights or the sheet music of the
  piece above the bar. The note lights are a roll of the notes, with one lane for each seat.
- **Other settings.** "Section size" sets the number of animals in the strings and the choir.
  "Quality", "Frame rate", and "Wireframe" change the render.
- **Small static app.** The app runs in the browser with WebGL and Web Audio. The first download
  is less than 1 MB after gzip.

### Server features

The repository also holds a server in `packages/server/`. It adds "Sign in", the pages "Discover"
and "Create", a library of pieces for each account, and an AI model that edits a score or writes
new music. A launch flag hides these features until their launch (design 10.11 in
[`docs/design/10-accounts-library.md`](docs/design/10-accounts-library.md)). The live site shows
only the player.

## Getting started

### Prerequisites

- [Node.js](https://nodejs.org/) version 24 or newer
- [pnpm](https://pnpm.io/) version 10

### Run locally

1. Install dependencies:
   ```bash
   pnpm install
   ```

2. Start the local development server:
   ```bash
   pnpm dev
   ```
   `pnpm dev` also starts the local server of the server features, with an embedded database and
   a dev sign-in. It needs no `.env` file. `pnpm dev:static` starts only the player, as on the
   live site.

3. Open the address that the command prints. The default is `http://localhost:5173`.

### Build for production

Create a static build in `dist/`:
```bash
pnpm build
```

## Controls

| Key or gesture | Action |
|---|---|
| `Space` | Play or pause |
| `Left` / `Right` | Seek 5 seconds backward or forward |
| `Up` / `Down` | Turn the volume up or down |
| `Home` | Return to start |
| `C` | Change between the free camera and the Cinematic camera |
| `N` | Show or hide the note lights |
| `S` | Show or hide the sheet music |
| `M` | Toggle mute |
| `F` | Toggle full screen |
| `Escape` | Close the drawer, a message, or a dialog |
| Drag (> 4 px) | Orbit the free camera. A drag with the Cinematic camera changes to the free camera |
| Scroll / Pinch | Zoom in or out |
| Click on an animal | Turn the solo of its seat on or off (free camera only) |
| Click on the floor | Clear each solo (free camera only) |

## Browser support

The app needs WebGL2. It supports the current and the previous major versions of Chrome, Firefox,
and Safari (macOS and iOS), and Chrome on Android. Desktop browsers come first. A phone plays the
music with a lower visual quality.

## Privacy

The site counts the page views with Vercel Web Analytics, which sets no cookies and stores no
personal identifier. The site has no service worker. A MIDI file that you open stays on your
device: the app sends it to no server. The page
[`/privacy`](https://www.pawchestra.com/privacy) of the live site gives the same facts.

## Technology

- [Three.js](https://threejs.org/) renders the stage with WebGL2.
- [TypeScript](https://www.typescriptlang.org/) and [Vite](https://vite.dev/). The UI uses no
  framework, because it is small.
- [spessasynth_core](https://github.com/spessasus/spessasynth_core) plays the SoundFont in an
  AudioWorklet.
- [abcjs](https://abcjs.net/) draws the sheet music.
- [Oxlint](https://oxc.rs/) checks the code, and oxfmt formats it.
- The live site is the static player. [Vercel](https://vercel.com/) hosts it, and Vercel Web
  Analytics counts the page views.
- The server of the flagged features is a [Hono](https://hono.dev/) app with
  [Better Auth](https://better-auth.com/) and [Drizzle ORM](https://orm.drizzle.team/) on
  PostgreSQL.

## Architecture

One `Score` drives both the sound and the animals. `poseAt()` calculates each pose only from the
score, the layout of the stage, and the song time. Thus a seek, a pause, or a change of the speed
always gives the correct pose.

```text
 .mid file
     │
     v
 ┌────────┐    ┌────────┐    ┌────────┐    ┌──────────┐
 │ midi/  │───>│ score/ │─┬─>│ pose/  │───>│ scene/   │───> canvas
 │ parse  │    │ Score  │ │  │ poseAt │    │ Three.js │
 └────────┘    └────────┘ │  └────────┘    └──────────┘
                          │      ^              ^
                          │   models/        shots/
                          │
                          │  ┌──────────────────────────┐
                          └─>│ audio/: SoundFont synth  │───> speakers
                             └──────────────────────────┘
```

- `src/midi/`: Parses the bytes of a Standard MIDI File into tracks of events.
- `src/score/`: Builds the `Score`: the timed notes, the sections, and the seats of the players.
- `src/pose/`: Calculates the pose of each animal at a song time: the bow strokes, the fingers,
  the breaths, and the mallet strokes.
- `src/models/`: Builds the animal bodies, the instruments, and the layout of the stage.
- `src/shots/`: Plans the camera shots, and calculates the camera at a song time.
- `src/scene/`: Renders the stage with Three.js: the venues, the lights, the stage beam, the
  quality tiers, and the bones of the animals.
- `src/audio/`: Plays the SoundFont in an AudioWorklet. A Worker decodes the SoundFont files
  before play.
- `src/notation/`: The score text: the conversions between MIDI and the score text, and the
  checks of the score text.
- `src/sheet/`: Shows the sheet music that abcjs draws, with the play line.
- `src/app/`, `src/ui/`: The load flow, the transport, the seat list, the URL hash, and the
  settings.
- `src/library/`: The client of the server features: the library, the dialogs, and the pages
  "Discover" and "Create".
- `src/agent/`: The tools of an AI agent in a browser with WebMCP. The agent plays ABC notation
  text or a MIDI file on the stage.
- `packages/server/`: The server of the flagged features: the accounts, the library, and the AI
  requests.
- `src/gallery/`: The development pages `gallery.html` and `views.html`.
- `src/test-page/`: The development page `test.html` at `/test`: one animal plays or conducts a
  test phrase of its role on the stage of the app.
- `tools/`: The build scripts, the probes, and the image tools
  ([`docs/agents/commands.md`](docs/agents/commands.md)).

The modules `midi/`, `score/`, `pose/`, `models/`, `shots/`, and `notation/` are pure. They get all inputs as
arguments, read no clock, and touch no DOM, so they also run in Node. Design 7.1 in
[`docs/design/07-architecture.md`](docs/design/07-architecture.md) gives the details.

## Contributing

[`CONTRIBUTING.md`](CONTRIBUTING.md) gives the setup, the checks, and the rules of a change. The
design is in [`docs/design.md`](docs/design.md). All unit tests are paused now: `pnpm test` runs
no test, and `pnpm test:paused <path>` runs one paused file.

## Credits

The app includes the third-party files below. The build writes all their licenses into
`third-party-licenses.txt`, and the credits dialog of the app links it.

- **Demo pieces:** [`demos/README.md`](demos/README.md) gives the source, the license, and the
  checksum of each piece.
- **SoundFont:** [`assets/soundfont/README.md`](assets/soundfont/README.md) (GeneralUser GS and
  the Versilian Studios libraries).
- **Hall reverb:** [`assets/hall/README.md`](assets/hall/README.md) (St Paul's Hall, University
  of Huddersfield).
- **Font:** [`assets/fraunces/README.md`](assets/fraunces/README.md) (Fraunces, SIL Open Font
  License).
- **GitHub mark:** [`assets/github-mark/README.md`](assets/github-mark/README.md) (MIT license).
- **Google mark:** [`assets/google-g/README.md`](assets/google-g/README.md) (the "G" of the
  sign-in button of the server features). The mark is a trademark of Google LLC and has no license
  text, so the license file has no entry for it.
- **Animal models:** each folder of [`assets/models/`](assets/models/) has a README with the
  origin and the checksums of its files.

## License

- **Code:** the [Apache License 2.0](LICENSE).
- **Animal models:** the files in `assets/models/` and `src/models/bodies/` are under
  [CC BY-NC 4.0](assets/models/LICENSE). You can use, change, and share
  them, but not for commercial purposes.
- **Your output:** you own the videos, images, and audio that you make with Pawchestra. You can use
  them for any purpose, including commercial use. This grant covers the animals as they appear in
  your output. It does not cover the model files.
- **Name and logo:** the licenses do not cover the name "Pawchestra" or the paw logo. Give a fork a
  different name. It can say that it is "based on Pawchestra".
- **Third-party files:** the demo files, the SoundFont, and the hall reverb keep their own
  licenses. The credits dialog of the app and the README file of each folder list them.

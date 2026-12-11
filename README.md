# Orchestra

A WebGL MIDI player in which an orchestra of 3D animals plays your music on a small stage, with a
camera director, a stage designer, and an MP4 render.

Live site: <https://orchestra.adjiebrotots.com/>

This line is a test edit from Claude Duet. It changes no code.

Orchestra is based on [Pawchestra](https://github.com/qiao/pawchestra) by Xueqiao (Joe) Xu. The
fork follows upstream with git merges. See [License](#license) below.

## Features

- **3D animal orchestra.** Animals play strings, woodwinds, brass, percussion, piano, and harp,
  and an animal choir sings. Their movements match each note: fingers, bow strokes, breaths,
  mallet strokes, and keys.
- **Your own MIDI files.** Open the "Music" tab of the drawer to play our demo pieces, choose
  "Open a MIDI file", or drop a `.mid` file on the page. A link with `#demo=<id>` opens a demo.
- **SoundFont synth.** An AudioWorklet plays the instruments from a SoundFont with real concert
  hall reverb.
- **Four venues.** Change "Scene" in the "Settings" tab:
  - "Concert hall": a shoebox hall of wood, ivory, and gold, with an organ (the default).
  - "Wood hall": a modern concert hall of curved shells of light maple.
  - "Town": a Christmas market in an old Nordic town on a winter evening.
  - "Island": a tropical island beach on a sunny day.
- **Camera.** Drag to orbit the stage with the free camera. The Cinematic camera (the
  clapperboard button or the C key) cuts between shots of the sections as they play, in a 21:9
  frame.
- **Seats.** The "Seats" tab lists every seat with "Mute" and "Solo" buttons. In the free camera,
  click an animal to solo its seat, or click the floor to clear all solos.
- **Notes on screen.** The "Show notes" setting shows the note lights (a roll of the notes with
  one lane per seat, key N) or the sheet music of the piece (key S) above the bar.
- **Other settings.** "Section size" sets how many animals play in the strings and the choir.
  "No pig" puts a bear in place of the pig. "Quality", "Frame rate", and "Wireframe" control the
  render.

## What this fork adds

[`docs/fork-features.md`](docs/fork-features.md) lists each feature of the fork with its code. Use
it as the checklist after each merge of upstream. The main features:

- **Camera director.** Click **Camera director** at the top of the stage. The panel shows a
  timeline with the notes of each instrument and the time. Click a row at a time to point the
  camera at that instrument from there, or use **+ Cue at playhead**. For each cue, choose:
  - **Camera focus:** Automatic (the built-in film), Whole stage, High view, the conductor, a
    background move (Helicopter view, Low-angle orbit, or Backdrop orbit), a part seen from
    behind a player, or any instrument.
  - **Motion:** Static, Push in, Pull out, Orbit left, Orbit right, Crane up, Crane down.
  - **Into shot:** a smooth move from the previous shot, or a hard cut.

  Each cue holds until the next cue. Before the first cue, the built-in film plays. **Preview**
  plays the piece with the cinematic camera. The cues of each piece stay in your browser, and
  **Export** / **Import** save and load them as JSON (`packages/core/src/shots/directed.ts`,
  `apps/web/src/ui/director.ts`).
- **Stage design.** Click **Stage design** to dress the stage. Each object has a switch:
  - **Standing banners** and **Hanging banners:** the number, the shape, the aspect ratio, the
    arrangement, and the images.
  - **Flags:** the stand, the groups, the arrangement, the limpness, waving, and the flags of more
    than 40 countries.
  - **Screen:** an LED wall or a projection cloth with images or a video. In the Camera director,
    the **Screen** row (or **+ Screen cue at playhead**) changes the screen image at a time.
  - **Stage text:** one line of text in the wood of the stage near the conductor.
  - **Stand banner** on the music desks and a **folder logo** on the choir folders.
  - **Stage style:** Classic hall (the stage of the venue), Royal gala, Midnight blue, Festival,
    or Modern white.
  - **Light:** the setups Concert, Front, Side, Top, Back, Cross, and Low, the center light, and
    the haze, beams, brightness, and screen controls. Each visible beam comes from a lamp over the
    stage, so a custom camera view never shows light with no source.

  Upload your own images, or pick a built-in flag. The settings and the images stay in your
  browser (`packages/render/src/backdrop.ts`, `apps/web/src/ui/stage-panel.ts`).
- **Orchestra.** Click **Orchestra** to move each section in the rows of the seating and to set
  the number of players of each section.
- **Capture.** Click **Capture** to make a still image, such as a thumbnail, with texts and flag
  stickers.
- **Render MP4.** Click **Render MP4**, choose a format (16:9 full frame or with 21:9 bars,
  ultrawide 21:9, or vertical 9:16 and 4:5, at 30 or 60 fps), and click **Render**. The piece
  plays once from the start with the cinematic camera (your cues when they are on), and the page
  encodes the canvas and the audio with WebCodecs into an MP4 file. Keep the tab visible: the
  render runs in real time. The file downloads at the end (`apps/web/src/app/render-video.ts`).
- **Real parts on the stands.** The music stands show the real part of each player, and the
  conductor stand shows the full score.
- **Logo inlay on the stage floor.** The circled A of adjiebrotots.com is set into the planks as a
  darker stained disc with a pale-wood letter (`logoCover()` in `packages/render/src/stage.ts`).
- **No server and no analytics.** The site is static on GitHub Pages. It has no accounts, no
  cookies, and no page counts, and your files stay in your browser.

## Add your songs

Put MIDI files in `demos/src/` and list them in `demos/demos.json`. The fork ships its own demo
list and none of the upstream pieces. With no songs, the start page asks for a MIDI file.
[`demos/README.md`](demos/README.md) gives the details.

## Run locally

Needs [Node.js](https://nodejs.org/) 24 and [pnpm](https://pnpm.io/) 12. The `packageManager`
field of `package.json` pins the pnpm version, so `corepack enable` (Corepack 0.37 or later)
gives you the right pnpm.

```bash
pnpm install
pnpm dev:static
```

Open the address that the command prints (`http://localhost:5173` by default). `pnpm dev:static`
runs the player with no server, as the live site does. `pnpm build` writes the static site to
`dist/`. [`CONTRIBUTING.md`](CONTRIBUTING.md) gives the other commands.

## Repository layout

The repository is a pnpm workspace:

- `apps/web/`: the player (HTML entries, `public/`, `vite.config.ts`, and `src/` with the app,
  the UI, the sheet music, and the agent tools).
- `packages/core/`: the pure modules (MIDI, score, seating, poses, models, and shots).
- `packages/render/`: the Three.js scene: the venues, the lights, the stage dressing, and the
  post effects.
- `packages/audio/`: the SoundFont synth in an AudioWorklet.
- `apps/server/`: the account server of upstream. The fork does not deploy it.
- `tools/`: build scripts, probes, and image tools.
- `docs/`: the design (`docs/design.md`) and the rules for agents (`AGENTS.md`).

## Deploy (GitHub Pages)

`.github/workflows/pages.yml` builds the site and publishes it on each push to `main` (or by hand
from the Actions tab).

1. In the repository settings, open **Pages** and set **Source** to **GitHub Actions**.
2. Set the custom domain to `orchestra.adjiebrotots.com` (`apps/web/public/CNAME` holds it too),
   and turn on **Enforce HTTPS** when GitHub offers it.
3. At the DNS host of adjiebrotots.com, add a `CNAME` record `orchestra` → `adjiebrotot.github.io`.

## Controls

| Key or gesture | Action |
|---|---|
| `Space` | Play or pause |
| `Left` / `Right` | Seek 5 seconds backward or forward |
| `Up` / `Down` | Turn the volume up or down |
| `Home` | Return to start |
| `C` | Toggle the cinematic camera |
| `N` | Show or hide the note lights |
| `S` | Show or hide the sheet music |
| `M` | Toggle mute |
| `F` | Toggle full screen |
| `Escape` | Close the drawer, a message, or a dialog |
| Drag (> 4 px) | Orbit the free camera |
| Scroll / Pinch | Zoom in or out |
| Click on an animal | Solo the seat of the animal (free camera only) |
| Click on the floor | Clear all solos (free camera only) |

## Technology

[Three.js](https://threejs.org/) (WebGL2), TypeScript, [Vite](https://vite.dev/),
[spessasynth_core](https://github.com/spessasus/spessasynth_core) (SoundFont synth in an
AudioWorklet), [abcjs](https://abcjs.net/) for the sheet music, and
[mp4-muxer](https://github.com/Vanilagy/mp4-muxer) for the MP4 file. The site is static and
uses no analytics. The design docs are in `docs/`.

## License

- **Code:** the [Apache License 2.0](LICENSE). See [`NOTICE`](NOTICE).
- **Animal models:** the files in `assets/models/` and `packages/core/src/models/bodies/` are
  under [CC BY-NC 4.0](assets/models/LICENSE): no commercial use.
- **Your output:** per the Pawchestra README, you own the videos, images, and audio that you make
  with the app, including for commercial use.
- **Name and logo:** the licenses of Pawchestra do not cover its name or its paw logo, so this
  fork has its own name and says that it is based on Pawchestra.
- **Third-party files:** the SoundFont, the hall reverb, and the font keep their own licenses. The
  build writes them all into `third-party-licenses.txt`, and the credits dialog of the app links
  it. The flag art is public domain from Wikimedia Commons
  ([`assets/flags/README.md`](assets/flags/README.md)).

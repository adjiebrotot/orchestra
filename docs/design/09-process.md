# 9. Process

## 9.1 Repository

- Git, with the branch `main` and many fine-grained commits.
- The code license is Apache-2.0. The animal models are under CC BY-NC 4.0 (the license section
  of `README.md`).
- Each round merges into the local `main`. The project owner decides when to push `main` and
  when to deploy the site (9.2).

## 9.2 CI

GitHub Actions runs these checks:

| Check | Blocks a merge |
|---|---|
| Type check | yes |
| Oxlint, with `.oxlintrc.json` and the anti-slop plugin in `tools/oxlint-plugin/src/anti-slop/` | yes |
| oxfmt format check | yes |
| Vitest (`pnpm test`, with no paused test, 9.3) | yes |
| Size check (7.2) | yes |
| Vitest speed tests (`pnpm test:perf`, 9.3) | paused (9.3) |
| Playwright in Chromium, WebKit, and Firefox | paused (9.3) |
| Keyboard check (`pnpm keyboard`), frame target (`pnpm frame`, 9.7), paused tests | not in CI |

- Headless WebKit and Firefox on Linux have weak support for WebGL2 and audio output, so their
  Playwright runs do not block a merge (`continue-on-error: true`).
- The Linux runners have no GPU, so Chromium uses ANGLE on SwiftShader. The slow frames of
  SwiftShader make the keyboard check fail, and the frame target needs the GPU of the development
  Mac, so both checks stay local.
- While all tests are paused (9.3), the step `pnpm test:perf` and the job `playwright` have
  `if: false`. To end the pause, set `ALL_TESTS_PAUSED` of `vitest.config.ts` to false, add
  `pnpm test` and `pnpm test:e2e` to `tools/measure/round-checks.sh`, and remove each `if: false`. Then run
  `pnpm test`, `pnpm test:perf`, and `pnpm test:e2e` before the next merge.

`pnpm deploy:vercel` builds the site at the base path `/` with Vercel Web Analytics (2.7), and
deploys it to Vercel, with the routes of `vercel.json`: the cache headers and the Markdown copies
of 7.4. The routes use the form
`routes`, because only a route after `handle: filesystem` can send `404.md` with the status 404. CI does not deploy. `PAWCHESTRA_BASE` sets a different base path, and each
URL of the app starts from `import.meta.env.BASE_URL` or `import.meta.url`. The files of `assets/` and the preset files have a content hash in their
names, so they stay in the cache for one year with no new check. `index.html` and
`sf/index.json` hold the new names, so the browser checks them on each load. The demo files keep
their names, so they stay in the cache for one hour.

`pnpm deploy:vercel --accounts` deploys the site with the function of the server of section 10
(10.11): `pnpm vercel-output` writes the Build Output of Vercel, and `vercel deploy --prebuilt`
sends it. Before such a deploy, the Vercel project needs its database and the variables of 10.11.
`pnpm serve-output` serves the same output on a local port with PGlite, so a person checks the
bundle with no deploy. No deploy of that server exists.

## 9.3 Tests

All tests are paused, because they took too long while the project changes fast. The switch
`ALL_TESTS_PAUSED` of `vitest.config.ts` puts each unit test file into the Vitest project `paused`,
which `pnpm test`, CI, and the check scripts skip. No test is deleted. While the pause lasts, a
change adds no test and runs no break test, unless the project owner asks, because a test that no
check runs goes out of date. A change that needs a check runs one file with
`pnpm test:paused <path>`. A section of this design that names a paused test keeps its rule.

- Vitest tests the pure modules, all rules of section 3, and the demo files (8.3, 8.5).
- A test checks behavior, such as no clipping and the budgets. It pins no tuned value, no hash,
  and no geometry of a look, because a deliberate change of the look would then edit the test. A
  limit leaves a clear margin, and its comment gives the reason.
- A speed test (`*-speed.test.ts`) compares its work with a reference work in the same run
  (`packages/core/src/test-speed.ts`), and keeps the least time of many rounds, because load only adds time.
- The clearance sweep of each role (`SWEEP_ROLES`) measures the depth of the paws, the arms, and a
  held part in the body and the instrument. A real player touches the instrument with the body,
  and the instrument does not go into the body (`INSTRUMENT_CONTACT`). `pnpm pose-depth <role>`
  prints the same depths, with the region of the body and the part of a bowed string at each
  deepest point (`BODY_REGIONS`, `bowedPlace()`), so that a hold fit sees the cause of a clip.
  The work loop of a round sweeps one demo with `--every 4`, which keeps each fourth play sample.
  One full sweep runs at the end of the round, because a full sweep of all demos takes minutes.
  The row `tree` of its tables is the working tree, and the commit of `--base` has its own row.
- The Playwright smoke test (`tools/measure/e2e/smoke.e2e.ts`) plays the default demo on the built site, so that
  it tests the files that deploy. The built site has no dev hook, so `App` writes the song time
  into the attribute `data-song-time` of the stage canvas.

## 9.4 Manual test before each release

Test on real Safari on macOS, real Safari on iOS (also with the silent switch on, 2.4), and
Android Chrome. In real Safari, the hall loads from its FLAC file (6.8). The author of spessasynth
does not test on Safari, and Playwright WebKit is no real Safari, so this manual test is
necessary.

## 9.5 Order of work

The steps put the largest risks first. A step is done only when its "done" criterion is true and
its review (9.8) is done.

| Step | Work | Done when |
|---|---|---|
| 0. Skeleton | Vite, TypeScript (`docs/agents/code.md`), Vitest, Oxlint, oxfmt, the size check, the license file, and CI. | A clean clone runs `pnpm install`, `lint`, `typecheck`, `test`, `format:check`, `build`, and `size` with no error, and CI runs the same commands. |
| 1. Audio | The worklet, the Worker decode, and the SF3 split (6). | A demo plays to the end with no dropout in Chrome, Firefox, and Safari, and the step 1 targets of 9.7 pass. |
| 2. MIDI and score | `midi/`, `score/`, and `demos/patches.json` (8.3). | Each rule of section 3 has a test, the demo tests of 8.5 pass, and the step 2 targets pass. |
| 3. Scene | The stage, the light, the camera, and one player in sync. | The default view has the composition of the reference, and the clock target passes. |
| 4. Models | `models/` for all species and instruments, the gallery, and the layout. | The gallery shows each species with its instrument, and the chairs of each demo do not overlap. |
| 5. Motion | `pose/`, the idle motion, the rest pose, the conductor, and `perf-60.mid` of the frame target. | The pose and frame targets of 9.7 pass. |
| 6. UI | The bar, the drawer, the lists, the settings, the credits, the tiers, the file drop, the hash, and the messages of 2.8. | The UI matches `docs/prototype/ui.html` at both sizes, and a keyboard alone can use each control. |
| 6b. Cinematic camera | `shots/` (5.6) and the two camera modes of 2.5. | The shot targets and the frame target pass in Cinematic mode. |
| 7. Deploy | The demo build, the Playwright tests, and the deploy to Vercel. | CI passes on `main`, and the site deploys and plays the default demo. |
| 8. Accounts, library, score, and AI | The six rounds of 10.13. | The "done" check of each round passes on a local machine with no secret. |
| 9. Agent tools | Round 7 of 12.9: the WebMCP tools, the agent chip, the page `/agents`, and `pnpm agent-check`. | `pnpm agent-check` passes each step of 12.9 against `pnpm dev` with no secret. |

## 9.6 Docs

All docs, comments, commit messages, and UI text use ASD-STE100 Simplified Technical English.
The docs keep only the high level and the most important details, because each agent reads them in
each round. `docs/agents/writing.md` gives the length limits.

A new decision goes into its design section with its reason and no history. There are no decision
files. A research result goes into the design, or into a technique reference of
`docs/reference/`. A design section holds the current state, the rules, and the reasons, and names
the constant of a tuned value. The git history keeps the old records.

## 9.7 Targets

The development Mac is an Apple M1 Max with Chrome.

| Target | Value | How to measure | Step |
|---|---|---|---|
| First download | less than 1 MB after gzip | the size check (7.2) in CI | 0 |
| Score build | at most 100 ms for the largest demo | `score/score-speed.test.ts` | 2 |
| Clock | `Player.now()` within 20 ms of the audible time | an offline render, and the two clock methods of 6.7 in each browser | 1, 3 |
| Pose timing | each note event of `poseAt()` within 5 ms of its note, before the seeded offset | `pose/pose-timing.test.ts` | 5 |
| Seeded offset | at most ±20 ms for each player | Vitest | 5 |
| Audio render | at most 1.3 ms for each 128-frame block (half of the budget) | `node tools/measure/src/measure-targets.ts`, also for a seek and a solo | 2 |
| Frame time | 120 fps on the high tier, `perf-60.mid`, 1440 × 900 and 1728 × 1117 at the device scale 2, in each venue, in Free mode at the default view and in Cinematic mode: GPU time and main-thread time each at most 6 ms for 99% of the frames (`FRAME_LIMIT_MS`, `FRAME_SHARE`), and no frame above 8.3 ms (`FRAME_MAX_MS`) | `pnpm frame --scene=<id> [--free]` (`tools/measure/src/measure-frame.ts`) | 5 |
| Load | the presets of the default demo load and decode in at most 2 s at 50 Mbit/s | `pnpm load-probe` | 1 |
| First sound | the first note sounds at its song time after the downbeat, never late. The count-in starts at most 300 ms after the click | `audio/clock-render.test.ts`, and the first anchor against the click in the browser | 1 |
| Memory | at most 100 MB of decoded samples for each demo | `tools/measure/src/pcm-memory.test.ts` | 2 |
| Shot plan | `prepareShots()` at most 20 ms for the largest demo | `shots/shots-speed.test.ts` | 6b |
| Camera | `cameraAt()` at most 0.01 ms for each call | the same test | 6b |
| Model shading | `shadeMesh()` of the models of `perf-60.mid` at most 90 ms | `models/shading-speed.test.ts` | 8 |

- Each timed measure runs through the fair lock `tools/measure/measure-lock.sh`, so that two agents on one
  machine do not measure at the same time.
- A timed test fails when the ratio of its work to the reference work is more than 2 times its
  ratio on the development Mac. Thus a loaded machine passes, and a work 3 times slower fails.
- The frame target holds in each venue and in both modes (2.5). `--free` measures Free mode, and
  `--size=<width>x<height>` measures a larger window, such as the 1728 × 1117 of the development
  Mac at full screen. The pixel count of the canvas scales the GPU time, so a larger window needs
  a margin. The automatic tier (2.6) aims at the refresh rate of the display, so a slower device
  drops its quality to hold 120 fps on a 120 Hz display.
- The GPU row of the last runs on the development Mac, as p50 / p99 / max in milliseconds
  (high tier, `perf-60.mid`, one valid record each). The 1440 × 900 column is from 2026-12-05
  (a36372ab9), with the cast of 35 players, the organ, and the haze. The 1728 × 1117 column is
  from an older run with a smaller cast:

  | Venue | Mode | 1440 × 900 | 1728 × 1117 |
  |---|---|---|---|
  | hall | Free | 5.50 / 5.86 / 7.08 | 5.01 / 6.12 / 6.41 |
  | hall | Cinematic | 3.54 / 4.04 / 4.43 | 4.43 / 4.84 / 5.31 |
  | christmas-town | Free | 5.52 / 6.63 / 6.93 | 6.77 / 8.89 / 9.67 |
  | christmas-town | Cinematic | 3.84 / 4.04 / 4.44 | 4.64 / 5.10 / 5.23 |
  | sunny-island | Free | 5.35 / 6.18 / 7.03 | 6.08 / 7.66 / 8.87 |
  | sunny-island | Cinematic | 3.86 / 4.81 / 4.96 | 4.31 / 4.63 / 4.88 |

  At 1440 × 900, the target holds in Cinematic mode and in the hall in Free mode. In Free mode,
  it fails in the island (p99) and in this record of the town (p99). A second record of the
  town gave p99 5.77 ms, so the tail of the town changes from record to record. At
  1728 × 1117, the old run failed in Free mode in each venue.
- The players decide the miss in the town in Free mode. A run that hides them takes 4.6 ms at
  1728 × 1117 against 6.8 ms. Their vertex stage takes 0.85 ms in the main pass and about 0.5 ms
  in the shadow and depth passes. Their fragment stage takes about 1 ms. A part of the frames
  (16% at 1728 × 1117) has a slow first blit that adds up to 2 ms. The uploads of the bone
  matrices and of the moved key corners explain most of it. Thus the p99 stands about 2 ms above
  the p50. A run that draws half of the triangles of each player (a test only, the models stay
  the same) gives 6.0 / 6.2 / 6.4 ms, with no slow blit.
- `pnpm cpu-profile --scene <id> [--cinematic]` profiles the main thread of a venue and a mode.
  The per-pass GPU time comes from the table `metal-gpu-intervals` of the kept Metal trace
  (`--keep`): the render encoders of a frame, with the vertex and the fragment time of each.
- The GPU time depends on the view: a view of the stage top and the players costs more than a
  view of the dark hall. The shot plan follows the layout, so a change of a model, such as the
  size of the piano, can move the shot of the Metal trace. Before a GPU change counts as a
  regression, compare the frames of the trace time on both commits.
- The GPU time of a frame comes from a Metal System Trace with no frame cap, because at 60 fps the
  GPU lowers its clock and a timer query measures the clock more than the work. Guards check a
  quiet CPU, no long row of a lower GPU state, the thermal state "Nominal", and no other GPU work.
  The tool pins the setting "Quality" at "High" (2.6), because with no frame cap the automatic
  tier can drop to the medium tier. After each record, the tool removes the temporary file of
  xctrace (`instruments*.ktrace`, 1.3 to 1.8 GB), because xctrace keeps it and such files filled
  the disk. The row of the state "Maximum" is no guard: it can end early
  with no change of the frame time.
- A change does not need a `pnpm frame` run. The check runs when the user or the manager asks,
  or for a change whose goal is speed, with the table in the report or the commit message. The
  reason: a run takes about 3 minutes, its guards often refuse the GPU phase while other work runs,
  and a run for each change cost more than it found. CI has no GPU, so this check is local.
- A frame poses only the players that it can draw (`scene/pose-cull.ts`). Each player has a cull
  sphere: its bind sphere plus `POSE_CULL.margin`, which is about two times the largest move of
  its pose sphere past the bind sphere over all demos. After the stage sets the camera and the key
  shadow, it needs each player whose sphere meets the view of the camera. It also needs each
  player in the view of the key shadow whose shadow can fall into the view of the camera: the
  capsule from the sphere along the line from the key light down to the hall floor. Its radius
  reaches the far point of the ellipse where the shadow cone meets the floor, so the capsule holds
  each shaded point. A cone whose far edge is almost level keeps its player (`markNeeded()`).
  Thus a zoomed view of Free mode skips
  the players outside it, though its key shadow holds the full stage. Then the stage calls
  `poseAt()` with the flags of the needed players (`FramePoser`). Each other player gets no pose
  and no bone matrices, and hides. The pose is a function of the song time (5.1), so a player that shows
  again has the correct pose. No player reads the pose of another player, so the bone matrices of
  a posed player do not change. The frozen shots keep each pixel.
- The stage, the hall, the props, and the player meshes do not move after the build, so they keep
  their matrices (`fixMatrices()` of `scene/stage-scene.ts`), and the scene root does not update
  all world matrices in each frame. Only a moved object, such as a light, updates its matrices.
- The frame target leaves a margin of about 4 times for an integrated GPU of the Intel Iris Xe
  class. The manual test (9.4) checks on a real phone which step of the automatic tier (2.6) holds
  30 fps or more.

## 9.8 Reviews

No round gets a review agent. The manager reviews each round from the report and the images, and
the project owner judges the look from the images. The implementation agent or a fix agent makes
each requested change as a commit in the same worktree. `tools/rig/merge-worktree.sh` merges the
round and runs the end checks of `tools/measure/round-checks.sh`. `AGENTS.md` ("Checks") lists the gates
that stay on. Each other gate, such as the arm gate (`pnpm arm-check`, 4.4), runs on request.

When the manager asks at the end of a step or a round of the look, take the images at 1440 × 900
and at 390 × 844 (`pnpm screenshots`, `pnpm close-views`, `docs/agents/commands.md`). Each close
view has a fill light from the camera, so that the dark side shows. The images of a mesh, a hold,
or a clip show the front, the back, and each side, in the playing pose and in the rest pose. Give
the images to the manager with the report and the results of the targets of the step. The images
stay in the folder `reports/`, which git ignores, because report images made most of the size of
the git history. The hook `tools/git-hooks/pre-commit` stops a commit that adds one.

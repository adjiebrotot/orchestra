# Commands

This module of `AGENTS.md` lists the commands and the steps of CI. Use Node 24 or later, and the
pnpm of the `packageManager` field of `package.json`.

A row gives the main options. The head comment of `tools/<package>/src/<name>.ts` gives each
option of `pnpm <name>`, unless the row names another file. The packages are `site`, `measure`,
and `rig` (design 10.12).

## Shared options

- **`--set <changes>`.** One variant of a hold in memory, with its changes separated by `;`, such
  as `piano.lean=16deg`. The root `<instrument>@<species>` changes the own hold of one species, and
  the root `<species>` an instrument scale, a cymbal form, or a tuba pipe. Code:
  `tools/rig/src/hold-sets.ts`.
- **`--base <ref>`.** Runs a commit in a child process (`tools/site/src/ref-tree.ts`), and compares it with
  the working tree. A cache by tree keeps the result. `PROBE_NO_CACHE=1` runs the commit again.
- **`--glb <file>`.** Gives the animal the body of another GLB file, in a copy of `packages/`
  (`tools/rig/src/glb-swap.ts`), with no `pnpm body-module`. With `--base`, only the working tree takes it.
- **Recast role `<role>@<species>`.** The role tools take a role with another species, such as
  `violinist@wolf`, with the size rule of `tools/rig/src/recast-scale.ts`. `close-views play --recast`
  puts it into the app.
- **`--midi <path>`.** A MIDI file of the user, read from its path and never copied into the
  repository. In `pose-depth`, `hold-fit`, `arm-check`, and `clip-probe`, it is one more `--demo`.
- **Image tools.** The tools of the table "Images" use headless Chromium with ANGLE on Metal
  (`pnpm exec playwright install chromium` one time). Do not edit the working tree while they
  build.

## Build and site

| Command | Action |
|---|---|
| `pnpm install` | Installs the dependencies. `prepare` sets the git hooks of `tools/git-hooks/`. |
| `pnpm prepare-site` | Writes the SF3 presets into `apps/web/public/sf/` and the changed demos into `apps/web/public/demos/` (design 8.3). `dev`, `build`, `smoke`, `frame`, and `frozen` run it first. |
| `pnpm dev [<vite option>...]` | Starts the account server and the Vite dev server (`tools/site/src/dev.ts`, design 10.11) on the port of `BETTER_AUTH_URL` (5173) with `--strictPort`. No `.env` is needed. Pages: `/gallery.html`, `/views.html`, `/test#<species>-<instrument>` or `/test#bear-conductor` (`&rest` for rest mode, design 7.1), and `/#demo=<id>`. |
| `pnpm dev:static` | Starts only the Vite dev server, with no account control. |
| `pnpm --filter @pawchestra/server <script>` | `dev` (the server alone), `db:generate` (`drizzle-kit generate` after a change of `db/schema.ts`), and `db:migrate` (on `DATABASE_URL`, or on PGlite). `PAWCHESTRA_DB_DIR=memory` gives a database in memory. |
| `pnpm build` | Builds the site into `dist/` with the license file (design 7.3) and the gzipped presets and demos (design 7.2). A second pass (`--mode side-pages`) adds the test page. `PAWCHESTRA_ANALYTICS=1` adds Vercel Web Analytics (design 2.7). |
| `pnpm size [--base <ref>]` | Prints the gzip size of the first download after `pnpm build`, and fails above 1 MB (design 7.2). |
| `pnpm deploy:vercel [--preview] [--accounts]` | Builds the site with analytics, and deploys `dist/` to the Vercel project `pawchestra` (design 9.2). `--preview` adds the preview alias. `--accounts` deploys `vercel-output` (`--prebuilt`). Production only with the approval of the user. Code: `tools/site/deploy-vercel.sh`. |
| `pnpm vercel-output` | Writes `.vercel/output/` (design 10.11): `dist/` and one bundle of the function. Run `PAWCHESTRA_ACCOUNTS=1 pnpm build` first. It deploys nothing. |
| `pnpm serve-output [--port <n>]` | Serves `.vercel/output/` with its routes and the function, and prints the link of a public piece. |
| `pnpm load-probe [--phone] [--base <ref>]` | Measures the load of the default demo after `pnpm build`. |
| `pnpm lighthouse [--quick]` | Audits the page with the pinned Lighthouse after `pnpm build`. |
| `pnpm typecheck`, `pnpm lint` | Runs `tsc` with no output files (the root, then `packages/core`, `packages/render`, `packages/audio`, `apps/server`, and `apps/web`), or `oxlint --type-aware .` with the anti-slop plugin. |
| `pnpm format`, `pnpm format:check` | Formats the source paths with oxfmt, or checks their format. |

## Sign-in from the console

With `pnpm dev`, the console of the page signs in a dev user (design 10.7):

```js
await fetch('/api/dev/sign-in', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"user":"fox"}' });
await (await fetch('/api/me')).json();
```

`POST /api/auth/sign-out` signs out. A `curl` call needs a cookie jar (`-c` and `-b`) and the
header `Origin: http://localhost:5173` on each write.

The AI routes answer with an event stream, with the offline model when no AI key is set (design
11.8). `curl -N` shows the events:

```bash
curl -sN -b jar -H 'Origin: http://localhost:5173' -H 'Content-Type: application/json' \
  -d '{"prompt":"A broken waltz for flute","bars":8}' http://localhost:5173/api/ai/generate
```

## Images

| Command | Action |
|---|---|
| `pnpm screenshots <dir> [--sheet] [--play] [--ui]` | Writes the review screenshots of design 9.8: each demo at 1440 × 900 and 390 × 844, the gallery, and the animal views. |
| `pnpm share-image` | Writes `apps/web/public/share.jpg` (design 7.4) from `SHARE_CAMERA`. Run it after a change of the look. |
| `node tools/site/src/wordmark.ts [--write]` | Makes the wordmark of the logo from `APP_NAME` with HarfBuzz (`hb-view`, design 2.8). `--write` puts it into `apps/web/src/ui/icons.ts` and `index.html`. |
| `pnpm snapshot` | Saves the play frame of the default demo and a close view of each gallery model into `scratch/snapshots/<date>-<hash>/`. |
| `pnpm choir-check <dir>` | Puts the gallery penguin beside a penguin of each of the two newest reference images. |
| `pnpm close-views <role> <dir> [--lineup] [--base <ref>] [--set <changes>]... [--no-fill]`, or `<mode> <dir>` | Writes the moments and the views of `ROLE_VIEWS` of a role, and a grid. `--no-fill` turns off the fill light. Only `play --at <species>` shows the light of the app. Only the role mode takes `--glb`. Modes: `lineup`, `species`, `batch`, `play`, `audit`, and `parts` (next row). `play --quality <tier>` pins "Quality", and `play --scene <id>` opens a venue, such as `christmas-town`. |
| `pnpm close-views parts <dir> [--roles <list>] [--parts <list>] [--moments <list>] [--base <ref>]` | Writes 720 px close-ups of each part of `BODY_PARTS` of each role into `<dir>/<role>/<part>/`, and one sheet `<dir>/<role>-<part>.png` for each part. `--base` puts the commit above the working tree. |
| `pnpm clip-views <dir> --clip <file>[:<animation>]` | Shows a clip of `scratch/clips/<file>.glb` on each species from the four sides (design 4.4), with the depth of each arm part in the body. |
| `pnpm look-lab <dir>`, `pnpm look-variants <file> --out <dir>` | Measure frames of `close-views play` against `orchestra-latest.png`: one tree, or each variant. |
| `pnpm keyboard` | Checks each control with the keyboard alone at 1440 × 900 and 390 × 844. |

## Sound

| Command | Action |
|---|---|
| `pnpm loudness [--demo <id>]... [--fit [--write]] [--check]` | Measures the loudness of each demo at the output of the app (design 6.8). `--fit --write` writes `DEMO_LOUDNESS`, and `--check` fails a demo off `TARGET_LOUDNESS`. |

## Pose and body probes

These probes need no build and change no source file. [`rigging.md`](rigging.md) gives the roles.

A hold fix loops on the fast probes first: `hold-reach --set` (about 1 s) and `wind-grip --set`
(about 11 s). Run `hold-fit` and `arm-check` (2 to 6 minutes) only on the last variants, with all
variants as `--set` options of one run.

| Command | Action |
|---|---|
| `pnpm pose-preview <role> [--moments <list>] [--skin] [--glb <file>]` | Writes the app pose of the first player of a role at the moments of `ROLE_VIEWS` into `scratch/pose-preview/<role>.json`, for `tools/rig/blender/body_preview.py`. `--skin` adds the skins of its `--check`. |
| `pnpm pose-depth <role> [--demo <id>]... [--every <n>] [--base <ref>]`, or `<role> --where <bone> <demo>:<time>` | The clearance sweep of a role (design 9.3): the deepest point and the share over the limit of each moving part in each obstacle. In the work loop, sweep one demo with `--every 4`. Run one full sweep at the end of a round. The row `tree` is the working tree. `--where` gives the corners of a bone in the axes of the instrument. |
| `pnpm hold-scan <role> [--grid <path>=<a>:<b>:<step>]...` | Scores the grids and the moves of a bowed instrument. A bow arm that reaches no hair, or less than 0.1 m, gets `no reach` or `short` (`tools/rig/src/bow-warning.ts`), also in `pair-scan`, `pose-depth`, and `hold-fit`. |
| `pnpm pair-scan <role> --pairs <set>:<part>:<obstacle>,...` | Scores the base and named variants on chosen pairs of parts. |
| `pnpm trunk-form <role> [--base <ref>]` | Measures the form of the trunk of the first player in the bind and in the worst pose of each set. |
| `pnpm body-shape <role> [--base <ref>]` | Measures the body form of design 4.4 ("Replacing body") and the rest pose of a role. |
| `pnpm hold-reach <species> [--instrument <id>]` | Measures the reach of the arms to the instrument (design 4.6). `--instrument harp` gives the spare reach of each arm to each string (`tools/rig/src/harp-reach.ts`). |
| `pnpm hold-fit <role> [--set <changes>]... [--base <ref>]`, or `--scan` | Fits a hold of a role, one row for each variant: the folds, the depths, the note-target errors, and the play turns of the arms. |
| `pnpm wind-grip <role>...` | Measures each paw on its tube over each sample set, and tells if it grasps the tube. |
| `pnpm fold-probe <role> [--faces <n>] [--base <ref>]` | Gives the share of the samples of each set in which a face of the body skin folds. |
| `pnpm arm-shape <role> [--rings]` | Measures the twist along the upper arm, the flat and girth shares of four rings, and the shoulder spikes. |
| `pnpm arm-check <role>... \| --all [--base <ref>] [--views <dir>]`, or `--world --base <ref>` | The arm gate (design 4.4): the `ARM_LIMITS` of each arm, with `FAIL` (exit code 1), `OPEN`, `WORSE`, `REBIND`, or `PASS`. `--world` compares the arm joints and the palms with the commit: `SAME` or `MOVED` (exit code 1). |
| `pnpm cast-matrix [--roles <list>] [--species <list>] [--quick] [--base <ref>]` | Recasts each species into each role (design 4.4), and writes a table of `PASS`, `OPEN`, or `FAIL` with the worst arm gate value and the deepest clip. |
| `pnpm bind-supination <species> [--glb <file>]` | Gives the bind supination of each paw by the rule of design 4.4, with the signed paw twists of each role. |
| `pnpm carry-check <role,...> [--base <ref>]` | Measures the carry of the violin or the viola in the left paw over each lift and lowering (design 5.2). |
| `pnpm body-probe [--out <file>]`, `--compare <a> <b>`, or `--base <ref>` | Probes the rest joints and a mesh hash of each species, and a hash of the poses of each player of each demo. `--compare` and `--base` fail on a difference. |
| `pnpm camera-probe [--out <file>]`, `--compare <a> <b>`, or `--base <ref>` | Prints a hash of the camera of `cameraAt()` for each demo (design 5.6). `--compare` and `--base` print the changed samples. |
| `pnpm room-probe [--no-room] [--worst <n>] [--kind <kind>] [--json <file>] [--verbose]` | Counts the cameras of Cinematic mode outside the room of the hall (design 5.6), for each demo and each section size: the samples, the shots, and the songs. It also prints how far the room moves the cameras and the cuts that break the 30° rule. `--no-room` shows the plan before the room. About 30 s. |
| `pnpm sight-lines [--demo <id>]...` | Prints the players that do not see the conductor, and the players that the default view or the wide shots do not see (design 4.5). The count has no goal. |
| `pnpm beat-rates [--demo <id>]... [--limit <bpm>]` | Prints the rate of each beat or note motion over a song (design 5.1, 5.4), and fails above the limit. |
| `pnpm clip-probe [--demo <id>]... [--base <ref>]` | Finds the clips of all players over the whole song. Of the body, it tests the paws only: use `body-clip` for the trunk, the arms, and the legs. |
| `pnpm body-clip <role\|<species>:<instrument>> [--demo <id>]... [--limit <H share>] [--set <changes>]...`, or `--demo <id>...` | Measures the depth of each body region in each closed part of the instrument and in the seat. A row clips (exit code 1) over the limit (default 0.045 H). Only closed shells count: a tube with no end caps drops out. |
| `pnpm shot-trace <demo> [--from <s>] [--to <s>]`, or `--rules` | Prints the choice of the shot planner at each cut (design 5.6). |
| `pnpm scene-pictures [--base <url>] [--out <dir>] [--settle <ms>]` | Makes the pictures of the venues (design 2.8): each venue with no stage and no players, cropped above the stage, in WebP. It writes 192 × 120 px for the setting "Scene" in `apps/web/public/scenes/`, and 1280 × 800 px for the postcard of a scene change in `apps/web/public/scenes/postcards/`. It needs a running dev server at `--base`, Google Chrome, `ffmpeg`, and `cwebp`. Run it after a change of a venue. |
| `pnpm plan-time [--base <ref>]...` | Times `prepareShots()` on each demo (design 5.6) on each tree, in turns. |
| `pnpm light-probe [--look <JSON>]` | Prints the light on the players by row, and the lux for a goal. |

## Rig tools

Blender 5.2 or later comes from the variable `BLENDER`, or from the path.

| Command | Action |
|---|---|
| `pnpm rig-export <animal> [--blend <file>] [--out <file.glb>]` | Exports the hand rig `assets/models/<animal>/tripo-hand/<animal>.blend` (design 4.4, "Hand rig") into `<animal>.rig.glb` and the summary `<animal>.rig.json` with headless Blender. It stops at the first fault of the layout (exit code 1). |
| `blender -b --factory-startup --python tools/rig/blender/simple_rig.py -- <config.json> --out <file.blend>` | Rigs a clean quad source by the simple route (design 4.4) with a config of `tools/rig/mesh-rigs/simple/` into the `.blend` of a hand rig. Then run `pnpm rig-export` and `pnpm body-module`. |
| `pnpm hand-chain <species>... \| --all [--build \| --check]` | Rebuilds the hand rig of a Tripo body from `tools/rig/blender/hand/<species>/` (`tools/rig/hand-chain.sh`). `--build` then runs `pnpm build`. `--check` runs on a copy, writes no tracked file, and compares each output with `HEAD`. |
| `pnpm rig-trial <animal> <role> <tag> <step.py\|-> [--base <tag>] [--probes fold,depth] [--pair <tag>]`, or `<animal> --apply <tag>` | Tries a scripted edit of a hand rig on a copy, and renders its close views. `--apply` keeps its result only when its GLB file equals that of the trial. |
| `pnpm bind-view <file.blend> [--box <box>] [--view <axis>] [--pose <file> --moment <name>]` | Draws a part of the seated bind with its vertex ids (`tools/rig/blender/bind_view.py`), and prints its thin faces and sharp edges. `--pose` draws the app pose of a file of `pose-preview --glb`. |
| `blender -b --factory-startup --python tools/rig/blender/body_armature.py -- --drive <file.blend>`, or `--rolls <file.blend>` | Keys the arm segments of the Action `bind` of a hand rig (`--drive`), or gives each bone the roll of its hint (`--rolls`). |
| `blender -b --factory-startup <copy.blend> --python tools/rig/blender/body_preview.py -- --check <pose.json>` | Prints for each moment of a file of `pose-preview --skin` the largest gap of the preview from the GLB skin and from the app skin. |
| `blender -b --factory-startup --python tools/rig/blender/mannequin.py -- <human\|animal> --out <dir>` | Writes the test mannequin of a preset (design 4.4) as GLB and FBX files, with the test clips (`assets/models/mannequin/README.md`). |
| `pnpm mixamo-import <file> --out <dir>` | Converts a Mixamo file into a GLB file in meters with one animation for each take (design 4.4). The folder must be one that git ignores (design 8.1). |
| `pnpm body-module <animal> [--inspect]`, or `--heights` | Writes `packages/core/src/models/bodies/<animal>.ts` and its texture points `<animal>-uvs.ts` from `glb` of `ANIMALS` with no Blender, then `packages/core/src/models/body-heights.ts`. `--heights` writes only the heights. `--inspect` prints the joints and the clips. Above the budget of the body (`bodyBudget()` of `packages/core/src/models/test-body-budgets.ts`), it writes no file (exit code 1). |
| `pnpm regen-bodies [<animal>...]`, or `--heights` | Runs `body-module` for each animal (default: all) and `--heights`, and compares each file with `HEAD`. Code: `tools/rig/regen-bodies.sh`. |
| `pnpm view-point [<x>,<y>,<z>]...` | Projects each point into the default view with no render, and prints its pixel and its depth. |

## Tests and scripts

All tests are paused ([`workflow.md`](workflow.md), "Tests").

| Command | Action |
|---|---|
| `pnpm test` | Runs the Vitest project `unit` (design 9.3). During the pause, it runs no test. |
| `pnpm test:paused [--base <ref>] [<path>]...` | Runs the paused tests, or only the file of each path. `--base` prints only the failures of the working tree. |
| `pnpm test:perf` | Runs the speed tests (`*-speed.test.ts`) one file at a time. |
| `pnpm test:e2e` | Runs the Playwright tests of `tools/measure/e2e/*.e2e.ts` on the built site, on the port `PAWCHESTRA_E2E_PORT` (4182 by default). |
| `pnpm e2e-base <ref>` | Runs the Chromium e2e tests on the working tree and on `<ref>`, and prints the failures of the tree that pass on the base. |
| `pnpm smoke [--port <p>]` | Runs the smoke test on the Vite dev server: the bow arm of a violin and the camera modes. `--port` sets the port of the server (default 4180). |
| `pnpm agent-check [--url <page>] [--out <dir>] [--size-base <ref>]` | Runs the done steps of the agent tools (design 12.9) against `pnpm dev` with the dev sign-in and the variables of the head comment. `--size-base` also builds both trees for the size step. |
| `pnpm round-checks [--fast] [<log dir>]` | Runs the end checks of a round (`AGENTS.md`, "Checks") one at a time. `--fast` skips the smoke test. Code: `tools/measure/round-checks.sh`. |
| `pnpm frame [--demo=<id>] [--scene=<id>] [--free] [--size=<w>x<h>] [--keep=<dir>] [--port=<p>]` | Measures the frame target of design 9.7 in Google Chrome with a Metal System Trace (`tools/measure/src/measure-frame.ts`). `--scene` opens a venue, such as `sunny-island`. `--free` measures Free mode, and the default is Cinematic mode. `--size` sets the page size in CSS pixels. `--keep` saves the raw traces. `--port` sets the port of the dev server (default 4191). The tool pins "Quality" at "High". About 7 minutes. |
| `pnpm frozen [--base <ref>] [--port <p>]` | Renders the frozen shots: four of the hall, and `town` and `island`. `--base` also renders the commit, and exits with 1 when a pixel changed. `--port` sets the port of the dev server (default 4192). |
| `pnpm cpu-profile [--demo <id>] [--scene <id>] [--cinematic] [--port <p>]` | Profiles the main thread during play, and prints the top functions for each frame. `--port` sets the port of the dev server (default 4196). |
| `pnpm frame-compare <ref\|patch>...` | Measures `pnpm frame` in turns on each commit, or on `HEAD` with each `.patch` file, and compares the frozen shots. |
| `tools/measure/check-commits.sh <base>` | Checks each commit of `<base>..HEAD` ([`workflow.md`](workflow.md), "The check script"): the lint, the typecheck, the format, and the tests that a commit reaches. |
| `tools/measure/measure-lock.sh run --owner <name> -- <cmd>`, or `status` | The fair lock of the timed measures ([`workflow.md`](workflow.md), "Performance rounds"). |
| `tools/rig/merge-worktree.sh [--into <path>] [--resume] <name> [<base>]` | Merges the round of `.claude/worktrees/<name>` into the main checkout with cherry-picks ([`workflow.md`](workflow.md), "Where to work"). Its head comment gives the steps and the exit codes. |
| `tools/site/base-tree.sh <ref>`, or `--remove <folder>...` | Extracts a commit into a temporary folder for a base run of a tool with no `--base`. There, `measure-lock.sh` uses the lock of the main checkout. `--remove` removes only `base-tree-*` temporary folders. |
| `tools/measure/break-test.sh '<perl expr>' <file> <test files>...` | Applies one temporary break to a tracked file, and prints each test that fails. |

## CI

CI (`.github/workflows/ci.yml`) runs the checks of design 9.2 on each push, with no deploy.

# AGENTS.md

Pawchestra is a WebGL MIDI player in which 3D animals play orchestral music on a small stage.
It uses Three.js, TypeScript, Vite, and pnpm, and it is a static site on Vercel.

This file holds the rules of each round for an agent, and the modules in `docs/agents/` hold the
details. [`CONTRIBUTING.md`](CONTRIBUTING.md) gives the setup, the workspace, and the core commands.
Read only those sections of it: its other sections serve a person who sends a pull request.

## Where the truth lives

- **Design.** `docs/design.md` is the index of the design files `docs/design/01-*.md` to
  `12-*.md`, the single source of truth for the product. A pointer "design X.Y" names the heading
  "X.Y" in the file whose number is X. Read the section of an area before you change it.
- **Conflicts.** When a change conflicts with the design, ask the user if possible. Else follow
  the newest request of the user and the reference images, and update the design section in the
  same commit.
- **Reference images.** The images of `docs/reference/` win over the values of design 4.5 to 4.7.
  Design 1 gives the role of each image and the image that wins where they differ.
- **Technique references.** The motion of each player follows a real musician, the cinematic
  camera follows a concert film, and the concert hall follows real shoebox halls. The
  `*-technique.md` files and `hall-reference.md` of `docs/reference/` give each target with its
  sources. A change of the motion, the shots, or the hall updates the section "Use in the app" of
  its reference in the same commit.
- **UI.** `docs/prototype/ui.html`. Design 2.8 gives the tokens and the exact message texts.
  `docs/prototype/library.html` shows the screens of design 10 and 11.
- **Assets.** The `README.md` files of `demos/` and of each folder of `assets/` give the sources,
  the licenses, and the checksums.

## Hard rules

- **Pure core.** The package `@pawchestra/core` (`packages/core/src/`) and the block scheduler of
  the worklet (`packages/audio/src/block-scheduler.ts`) get all inputs as arguments, read no clock,
  use only seeded randomness, and touch no DOM. They can use the math classes of `three/src/math/`,
  and `notation/` can use `parseOnly()` and `setUpAudio()` of abcjs. They use no scene-graph object,
  such as `Object3D`, `Mesh`, or a material. Their results stay plain: typed arrays, tuples, or
  plain objects. A point or a rotation at a module boundary is a `Vec3` or a `Quat` of
  `models/tuples.ts`. A module scratch object holds no state. `pnpm typecheck` refuses a DOM or Node
  global in the core (design 7.1).
- **Stateless poses.** `poseAt()` calculates each pose only from the score, the scene layout, the
  song time, the wall time, the transport, the audibility of the seats, and the seed. Thus seek,
  pause, speed, mute, and solo changes are always correct. `cameraAt()` calculates the camera only
  from the shot plan, the song time, the transport, and the view (design 5.6).
- **One score.** The sound and the visuals come from one `Score`. Put each MIDI rule in `score/`.
- **Size budget.** The first download is less than 1 MB after gzip (design 7.2). Load the audio
  code, the Worker, the worklet, and the SoundFont files after the first frame. A change that moves
  the size by more than 5 KB states the reason in its commit message. Raise the limit only with
  the approval of the user.
- **Licenses.** Before you add a MIDI file, a score, a SoundFont, or a dependency, check design 8.1
  and 7.3. Add each new dependency to `BUNDLED_PACKAGES` or `SERVER_PACKAGES` of
  `tools/site/src/licenses.ts`, which writes the third-party license file.
- **Privacy.** Send no email address or name of the user to an outside service, in a header, a
  User-Agent, a URL, or a payload. When an API asks for contact data, send a neutral value such as
  `pawchestra-build/1.0`.
- **Work order.** Follow the steps of design 9.5, which put the largest risks first. A step is
  done when its "done" criterion is true and the manager (the agent or the person who gave the
  task) accepts the report and the images (design 9.8).

## Work rules

- **Where.** An agent that works alone commits on `main` in the main checkout. An agent that works
  beside another agent works in its own detached worktree. Push nothing.
- **Commits.** Make very fine-grained commits: one logical change in each, with a Conventional
  Commit subject. Stage each path by its name, never with `git add -A` or `git add .`. Add no
  attribution line, such as `Co-Authored-By`.
- **Checks.** The user verifies each result by hand in the app. Each commit passes `pnpm lint`,
  `pnpm typecheck`, and `pnpm format:check`. These gates also stay on:
  - At the end of a round: `pnpm round-checks`, with `--fast` when the app and the UI do not
    change.
  - The pre-commit hook.
  - The fast loop (`loop`) of the skill `pawchestra-body`, in a body round.

  Each other gate runs only on request: `tools/measure/check-commits.sh`, the arm gate, the
  clearance sweep, the body probe, the cast matrix, and the image sets. A change whose goal is speed
  also runs `pnpm frame` and puts its table into the commit message (design 9.7). This rule wins
  over the check rules of the modules. Use a probe that finds a cause (`fold-probe`, `arm-shape`,
  `pose-depth`, a render) when it is faster than a guess.
- **Tests.** All tests are paused. A change adds no test and runs no break test. A change that
  needs a check runs one file with `pnpm test:paused <path>`.
- **Docs.** A change of behavior updates its design section in the same session. Write all prose
  in ASD-STE100 Simplified Technical English, keep each doc in its limit, and run the prose checks
  of [`writing.md`](docs/agents/writing.md).
- **Processes.** Stop each server and browser that you start, and no other process. Leave the
  ports 5173 (`pnpm dev`) and 4182 (the e2e tests) free. Remove only named files: never run
  `rm -rf`.

## Modules

- [`workflow.md`](docs/agents/workflow.md): the docs rules, commits, worktrees, merges, probes,
  and report images. Read it in each round.
- [`writing.md`](docs/agents/writing.md): Simplified Technical English, the prose checks, the
  length limits, and the comments. Read it before you write prose or a comment.
- [`code.md`](docs/agents/code.md): the compiler options, the lint rules, and the code style.
  Read it before you write TypeScript.
- [`commands.md`](docs/agents/commands.md): each command with its options. Read it before you
  run a tool that you do not know.
- [`rigging.md`](docs/agents/rigging.md): the bodies, the rig routes, the arm gate, and the traps.
  Read it before work on a body, a rig, a hold, or a seat.
- [`rig-rounds.md`](docs/agents/rig-rounds.md): the brief of a rigging round, the docs
  checklist, and the images of a mesh. Read it before you brief or start a rigging round.
- [`perf-work.md`](docs/agents/perf-work.md): the measure lock and the traps of a speed or load
  round. Read it before work on the frame time or the load time.
- [`look-work.md`](docs/agents/look-work.md): the look rounds. Read it before work on the light,
  the colors, or the grade.

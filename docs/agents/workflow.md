# Workflow

This module of `AGENTS.md` gives the rules of each round: the docs, the commits, the place of the
work and the merges, the tests, the probes, the report images, and the end of a turn.
[`perf-work.md`](perf-work.md) gives the rules of a speed or load round, and
[`rig-rounds.md`](rig-rounds.md) the images of a mesh.

## Simplicity over compatibility

Nobody depends on this code yet, so simplicity outranks compatibility. Rename, move, and delete
symbols freely, and update all call sites in the same commit. Add no deprecation shims, legacy
branches, or compatibility aliases.

## Keep the docs true

- A change that alters behavior updates its file in `docs/design/` in the same session.
- A new decision goes into its design section, with its reason and no history. There are no
  decision files. The git history keeps the old records.
- A research result goes into the design, or into a technique reference of `docs/reference/`, with
  a source for each fact.
- A design section follows the rule of [`writing.md`](writing.md) ("Length limits"): it names the
  constant of a tuned value in place of the value.
- When you move or delete code, update all pointers and comments. Grep for the old names before
  you finish.
- A commit that changes a setting or its reason updates its design text and its code comment in
  the same commit. Before the commit, grep `docs/`, `packages/`, `apps/`, and `tools/` for the
  words of the old reason.
- `AGENTS.md` and its modules in `docs/agents/` are in scope. Update them when one of their
  statements becomes wrong.

## Commits

Make one logical change in each commit, and keep every commit green: each commit passes
`pnpm lint`, `pnpm typecheck`, and `pnpm format:check`. `AGENTS.md` ("Checks") lists the gates
that stay on. Each other check of this module runs on request.

- Commit each verified change. Leave no verified work in the working tree.
- Write the subject as a Conventional Commit: `type(scope): subject`, in the imperative mood, in
  lower case, and with no full stop. Wrap the body at 75 characters.
- The types are `feat`, `fix`, `refactor`, `perf`, `test`, `docs`, `style`, `build`, `ci`, and
  `revert`. A revert names the reverted commit in its body.
- The scope names the area: a module (`midi`, `score`, `pose`, `models`, `shots`, `audio`, `ui`,
  `app`), a package (`core`, `render`, `web`, `server`), or `demos`, `tools`, `ci`,
  `design`, or `agents`. Reuse the spelling of the log.
- Split a refactor of several steps into separate commits. For example, add the new path first,
  then remove the old code.
- Commit each change before the next edit. Never stage zero-context hunks
  (`git apply --unidiff-zero`), because a hunk can land at the wrong line. Join a check and its
  commit with `&&`, because a `;` commits after a failed check.

### The check script

`tools/measure/check-commits.sh` runs only on request. Its head comment gives the cache and the
exit codes. When the manager asks for it:

- Before your report, run `tools/measure/check-commits.sh --tip <base>` one time. `<base>` is
  `main` on a branch. On `main`, `<base>` is the parent of your first commit.
- The script caches each passed result by tree, so the merge gets a `hit` for each commit.
- Run it in the background, and wait for its exit notice ("Probes and the shell"). A new commit
  during the run gives the exit code 4: run it again.

## Where to work

An agent that works alone commits on `main` in the main checkout, so that each commit shows at once
in the running app. It needs no merge. A cloud session commits on its
session branch, pushes that branch, and opens a pull request when the user asks. An agent uses its
own worktree only when another agent works on the repository at the same time. Then these rules
hold:

- The manager makes the worktree with `git worktree add --detach .claude/worktrees/<name> main`.
  At the start, check its base. When `git merge-base HEAD main` differs from `git rev-parse main`,
  run `git reset --hard main` before your first change.
- Give the start commit of your worktree to each `--base` option. The other agent commits on `main`
  during your round, so `--base main` also shows its changes as false differences.
- The manager merges a round with `tools/measure/merge-worktree.sh <name>` from the main checkout.
  Its head comment gives the steps. It stops before the cherry-pick when the main checkout has an
  uncommitted edit of a file that the commits touch: wait, and run it again.
- Never merge a conflict in a generated file by hand. The merge script writes a body module or
  `packages/core/src/models/body-heights.ts` again. Write a fitted table, such as `DEMO_LOUDNESS`
  (`pnpm loudness --fit --write`), again with its tool after the merge.
- Git ignores `scratch/` and `reports/`, so `git worktree remove --force` deletes them. The merge
  script copies them first. Do the same before a remove by hand.

In both cases:

- On request, a change of `apps/web/src/ui/` runs `pnpm e2e-base <base>`: the Chromium tests on
  the tree and on the base, with the failures of the tree that pass on the base. Run Firefox and
  WebKit too only for code that one browser alone uses. A failure is a fault of the change only
  when the same test passes on the base.
- `pgrep -fl 'vite|playwright|chrome-headless'` shows the servers and browsers that remain.

## Tests

All tests are paused (`AGENTS.md`), because they took too long while the project changes fast.
`pnpm test` runs no test. Until the pause ends:

- A change that breaks the typecheck or the lint of a test file fixes that file, because both
  checks still read it.
- Remove the tests and the test helpers of a body or a part that no species uses.

These rules hold for each test:

- A test checks behavior, such as the same pose after a seek. It pins no tuned value, hash, or
  geometry of a look, and it tests each body against its own rule.
- A unit test goes beside its module, as `<name>.test.ts`. Build its inputs with the real `midi/`
  and `score/` modules.
- The lint refuses `vi.mock`. Move the logic under test into a function with plain values, as
  `renderScenePass()` of `packages/render/src/stage-scene.ts` does.

## Probes and the shell

- Use a probe that finds a cause (`fold-probe`, `arm-shape`, `pose-depth`, a render) when it is
  faster than a guess.
- In an isolated worktree, the guard of the shell can refuse a heredoc, a `$VAR` operand, and
  several git calls in one line. Write a command of many steps as a script in `scratch/` and run
  it, and keep each git call plain.
- Put a probe script in `scratch/` of your worktree. Git ignores the folder, and the checks skip
  it. Run it with `node scratch/<name>.ts`. Import a package by its name, such as
  `@pawchestra/core/models/species.ts` or `@pawchestra/render/player.ts`, and the other code
  with relative imports, such as `../apps/web/src/app/app.ts`.
- Run an image probe in Python with
  `uv run --no-project --with pillow --with numpy --with scipy python -I <script>`. The other
  Pythons of the machine have no numpy or no Pillow.
- Read the text of a PDF with `uv run --no-project --with pypdf python -I <script>`, because the
  machine has no `pdftotext`.
- Start each long job in the background: a render, a measure, a sweep, or a check script. Wait for
  its exit notice, and write the docs during the wait. A subagent runs each command in the
  foreground with a Bash timeout of 600000, because its background command can fail to start.
- Never wait in a loop such as `until ! pgrep -f '<name>'`. The shell of the loop has `<name>` in
  its own command line, so `pgrep` always finds it, and the loop never ends.
- A sweep, such as `pnpm pose-depth` or `pnpm fold-probe`, reads the modules at its start. Do not
  edit or commit a module that it reads while it runs.
- The probe cache keys each result by the tree. A commit during a run that you will read again
  from the cache changes the key, and the next run starts cold. The key has no environment
  variable, so run a variant that only the environment sets with `PROBE_NO_CACHE=1`.
- The key also holds no file of `assets/`. After a change of only a rig file or a color map, run
  the role views of `pnpm close-views` with `PROBE_NO_CACHE=1`, because a cached role view can
  show the old body.
- In the shell of an agent, `grep` is a shell function that runs ugrep with `--ignore-files`, so it
  skips `scratch/` and `node_modules/`. `command grep` runs the grep of the system.
- Make a temporary edit with `perl -0pi -e`, because the `sed -i` of macOS needs a suffix. Make a
  lasting edit of code with the Edit tool, because a `|` or a `/` in TypeScript text can break a
  `perl` substitution.

## Report images

Write the images of a report into `reports/<date>-<topic>/` of your checkout. Git ignores this
folder, and the manager reads the images there before the merge. Commit no report image. The hook
`tools/git-hooks/pre-commit` stops a commit that adds an image or a video outside the folders of
the product images, such as `apps/web/src/`, `apps/web/public/`, and `docs/reference/`, because
report images make the git history large.

## Ending a turn

When work remains open, end the turn with the next concrete step. Give one recommendation, or two
for different goals, with its cost and scope. When the task is finished, or when you answer a
direct question, give no next step.

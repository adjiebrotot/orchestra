# Rigging rounds

This module of `AGENTS.md` gives the brief of a rigging round: the work before the brief, the brief,
the rules of a round, the common rules of the agents, and the docs checklist.
[`rigging.md`](rigging.md) gives the bodies, the arm gate, and the traps.

A manager briefs one implementation agent for each round, with no review agent and no test step.

```text
 manager                 agent                      manager
 +--------------+        +------------------+       +-------------------+
 | baseline,    | -----> | rig, hold fit,   | ----> | report, images,   |
 | inspect,     |        | probes, docs     |       | merge, retro      |
 | brief        |        +------------------+       +-------------------+
 +--------------+
```

## Before the brief

The manager runs these commands on `main` and puts the numbers into the brief:
`pnpm body-module <a> --inspect`, `pnpm pose-depth <role> --gaps`, `pnpm arm-check <role>`,
`pnpm hold-reach <species> --instrument <id>` (with `--glb <file>` for a new file), and
`pnpm build && pnpm size`. The brief gives the posture of a real player from the technique
references of `docs/reference/`.

- When the violin shop rule gives a violin outside the real sizes, ask the user before the round:
  longer arms or a smaller instrument.
- Start a hold round only after each form round of the same body merges, because a form change
  moves the joints.
- Of two mesh rounds side by side, the second makes its docs commits after the first merges.

## Brief

```markdown
# Brief: the <species> as the <role> of the app

Start commit `<hash>`. <Alone on `main`, or detached worktree `.claude/worktrees/<name>`>. Handoff
`scratch/handoff-<round>.md`. Time box <minutes>. Read `<scratch>/rules-common.md`.

## Goal
<the request in neutral words>. Done when:
1. `pnpm body-module <a>` writes the module, and the species has the body.
2. <the pose claims: the seat, the feet, the hold>.
3. The role is in `SWEEP_ROLES`, `FOLD_ROLES`, `ROLE_VIEWS`, and "Bodies and roles".
4. On request only: `pnpm arm-check <role> --base <start> --views <dir>` gives no `FAIL`.
5. The docs checklist is true. On request only: `tools/measure/check-commits.sh --tip <base>` passed.

## Facts and baseline
<the output of "Before the brief", and the open form rounds of the body>

## Scale, seat, and poses
<the landmark, the seat that fits the legs, and the posture of a real player with its source>

## Range and stop
<the range of each fallback result. Outside it, stop, and report the measures.>

## Report format
The report of the common rules, with the gate table and the crop pairs.
```

## Rules of a round

The sweeps, the arm gate, the image sets, and the probes with `--base` below run only when the
brief asks for them (`AGENTS.md`, "Checks").

- Commit the mechanism first, with values that change nothing. Then tune with `--set`, and commit
  the tuned values. Only the last commit of a rig series writes the GLB file and its module.
- When a measure chooses a value, check that the reference lies inside the range of the variants.
  Else stop, and send the table to the manager.
- When two goals conflict, keep this order: the clearance, the arm gate, the range of the
  instrument, and the look of the hold.
- A hold fix loops on the fast probes first: `hold-reach --set` and `wind-grip --set`. Run the
  slow `hold-fit` and `arm-check` only on the last variants, with all variants as `--set` options
  of one run.
- Run `pnpm pose-depth <role> --glb <file> --every 4` on the first variant of a mesh edit, and
  the full sweep only on the final rig.
- Before a bind move edits a config, gate the straight variant with supination 0
  (`pnpm arm-check <role> --glb <file> --base <start>`). Two parallel rounds run each sweep
  through `tools/measure/measure-lock.sh`.
- Make the images with one `pnpm close-views batch`, from the four sides of
  "Images of a mesh" below, at a note and at rest. Run `pnpm close-views audit` before the
  report.
- After the commit of the body, run `pnpm test:paused packages/core/src/shots/` and
  `pnpm body-probe --base <start>`, and give the line of `pnpm size --base <start>`.
- After the merge, ask each agent what would make the next task faster, and apply the items that
  are worth the cost.

## Common rules of the agents

Each brief of a round needs these rules. Copy this list into `<scratch>/rules-common.md`.

- Work where the brief says: alone on `main` in the main checkout, or in the detached worktree
  `.claude/worktrees/<name>` from `main`. Read `AGENTS.md` first. Give the start commit to each
  `--base`.
- Make very fine-grained Conventional Commits, and stage each path by its name. Add no
  attribution line, such as `Co-Authored-By`.
- Remove only named files. Never run `rm -rf`.
- Use `perl -0pi -e` for a temporary edit, and the Edit tool for a lasting edit of code.
- Never take ports 5173 (`pnpm dev`) or 4182 (the e2e tests). Stop each process that you start
  by its PID.
- Do not edit the working tree while a tool builds the site.
- No merge and no push. End with a clean tree and no rebase in progress.
- At the end, run `tools/measure/round-checks.sh scratch/<round>/checks`, with `--fast` when the app
  and the UI do not change. Read the exit code of each line.
- Ask no questions when the user is not available. Report each open choice.
- Write all prose in ASD-STE100 Simplified Technical English, with no em dashes. Keep the handoff
  file current.
- The report gives the result, the numbers (| Measure | main | round |), the choices, the commit
  hashes, the image paths, the lines of `round-checks.sh`, and the open problems with the next
  step.

## Docs checklist

- **A new species.** Design 1 (its reference sheet), 4.3 (the species and the seat heights), 4.4
  (the body and its rig rules), 4.5 (the accent color and the triangles), 4.6 (the instrument
  scale and the reach), 4.7 (the optional bones), the table "Bodies and
  roles" and the traps of [`rigging.md`](rigging.md), and `assets/models/<s>/README.md` (the
  source, the license, and the checksum).
- **A new role.** In the same commit: `SWEEP_ROLES` of `packages/core/src/pose/test-sweep-roles.ts`,
  `FOLD_ROLES` of `tools/rig/src/fold-probe.ts`, `ROLE_VIEWS` of
  `tools/rig/src/close-views/roles.ts`, the pose index of design 5, the moments of
  `pnpm close-views` in design 7.1, the sweep of design 9.3, and the role column of "Bodies and
  roles" of [`rigging.md`](rigging.md).
- **A new hold.** The pose index of design 5, design 5.2 (the rest), 5.3 (the hold), and 4.6 (the
  reach). Put each choice and its reason into its design section.

The code lists are `ANIMALS`, `BODIES`, `SPECIES`, `SWEEP_ROLES`, `ROLE_VIEWS`,
`FOLD_ROLES`, and the hold tables of step 3 of "Steps of a new body" of [`rigging.md`](rigging.md).

## Images of a mesh

An image set runs on request (`AGENTS.md`, "Checks"). Each image set that checks a mesh, a hold,
or a clip shows the front, the back, the left side, and the right side (azimuth 0, 180, -90, and
90). This rule applies to a lineup, a crop set, and the crop pairs of a report. Add other views
only after these four. A clip, a fold, or a dark line that shows only from one direction is a
fail.

Render each moment of the role (`--moments` with each name of `ROLE_VIEWS`) at `--elevation 20`
and `--elevation 40`, and add az150 and az-150. The stage camera looks from behind and above, so a
defect can show only from there. A measure that says that no view shows a defect is no proof. Show
the images.

`pnpm close-views parts` is the set that checks the arms, the paws, the seat, and the ankles. It
frames each part of each role in its pose, with the thing that the paw holds, the seat, or the
floor. Open the cells of a part before you report its fault or its fix.

When a change has a side effect on the look that you cannot explain, render one pair of the base
and the change with only the suspected cause removed. Report the side effect as an open problem
with the images.

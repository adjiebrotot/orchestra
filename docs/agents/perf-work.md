# Performance work

This module of `AGENTS.md` gives the rules of a round on the frame time or the load time: the
measure lock, the tools, and the traps that make a measure wrong or a task of the main thread
long. Design 9.7 gives the targets.

## Measures

- Run each timed measure through `tools/measure/measure-lock.sh run --owner <name> -- <cmd>`: a
  trace, `pnpm frame`, and each timed probe. The lock serves the tickets in order, so two agents do
  not measure at the same time. `--gate <load>` also waits for a quiet CPU.
- Run `pnpm load-probe`, `pnpm lighthouse`, `pnpm frame-compare`, and `pnpm plan-time` directly.
  They take the lock themselves, and the lock is not reentrant, so a second lock around them waits
  forever.
- When another agent measures, run a long `pnpm loudness` fit and each headless Blender build or
  render through the same lock. These jobs use many CPU cores, so the gates of `pnpm frame` refuse
  runs, and a shot of `pnpm frozen` can change.
- A load round measures the times of the app with `pnpm load-probe`, and the scores and the metrics
  of Lighthouse with `pnpm lighthouse`. Use the saved tool, because the Lighthouse of the
  chrome-devtools MCP server has no performance category. `--url https://www.pawchestra.com/`
  audits the live site. Use `--quick` while you change the page, and the default runs for a report.
- An ablation of a GPU cost reads the Metal trace of `pnpm frame`. With no frame cap, the main
  thread limits the frame rate, so the frame time alone does not show a GPU change.
- The Metal trace needs the `xctrace` of Xcode. A `DEVELOPER_DIR` at the Command Line Tools hides
  it, and `pnpm frame` then gives only the timer-query rows, which only inform.
- A change of the material IDs can change the order of the draws, and thus the pixels. Run
  `pnpm frozen` after such a change.
- `pnpm frozen` and `pnpm close-views` do not repeat exactly: one tree against itself
  (`--base HEAD`) changes some pixels by small steps. Run the same tree two times, and compare a
  difference with that run before you look for its cause.

These traps make a load measure wrong:

- Start each preload after the first contentful paint, and keep the link of the site server at
  40 Mbit/s. Lighthouse adds each request that ends before the observed paint to the simulated
  LCP, and each high-priority one, such as a module preload, to FCP.
- Make each body of a Node server before the first request. A synchronous compression in a
  request handler stops all other answers, so the first preset of a run gets wrong times.
- To see the static HTML in a Playwright probe, hold `**/*.js` and wait for `commit`. A module
  script runs before `DOMContentLoaded`, so a probe at that event sees the page after the script.
- Skip each CSS file of the Vite manifest that the page does not link, as
  `tools/measure/src/size.ts` does. The build puts the CSS inline, and the manifest still names
  the removed file.
- Commit or set aside each later edit before a build for a measure. The build reads the working
  tree, so the edit goes into the measure.
- Check the chunks of the build after a new dynamic import. The top-level await of
  `apps/web/src/gallery/views-main.ts` turns off the chunk merge of Rolldown, so a lazy chunk that
  imports a module of the first download makes a common chunk (design 7.2).

These traps make a task of the main thread long:

- Compile each pass with its render target set (`compileInto()` of
  `packages/render/src/programs.ts`). `renderer.compile()` with no target makes the programs of
  the canvas, and a pass into a target needs other programs.
- With `KHR_parallel_shader_compile`, poll `isReady()` of each program in steps, then call
  `getUniforms()` before the first frame. The first draw with a new program waits for the link.
- Keep one `PMREMGenerator`, because a disposed generator frees its programs. three.js r187 makes
  the blur, GGX, and integration materials only in the first draw. Make them with no draw, and
  compile them with `_compileMaterial()` (`createMaterials()` of
  `packages/render/src/pmrem-steps.ts`).
- Wait on a fence at the end of each long GPU step, such as the bake. With no wait, the next buffer
  upload blocks the main thread.
- Call `navigator.mediaDevices.enumerateDevices()` at the start of the app
  (`apps/web/src/app/audio-session.ts`). It starts the audio service of Chrome, so the first
  `AudioContext` starts fast.
- Read no layout value, such as `clientWidth`, in the start task, and make no throwaway WebGL2
  context. A layout read puts the first layout into that task, and each context costs time.
- Yield with `scheduler.yield()` or a `MessageChannel` message, as `runSliced()` of
  `packages/render/src/slices.ts` does. The browser clamps nested `setTimeout` calls to 4 ms.
- Let a step poll a fence or a program status, and never wait on a promise. `runAll()` runs the
  steps with no yield, so a promise wait stops it.

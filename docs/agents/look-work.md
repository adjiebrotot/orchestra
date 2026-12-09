# Look work

This module of `AGENTS.md` gives the tools of a round of the light, the colors, or the grade, the
steps of a new venue, and their traps. The head comment or the `USAGE` text of each tool file gives its options.

## The loop of a round

1. Probe the direct light with no render: `pnpm light-probe`. `--grid` and `--goal` solve the
   lux of the back-row lights for each cell.
2. Render the variants: `pnpm look-variants <file> --out <dir>`. Each variant holds look paths and
   values, and the key `solo`. The tool prints one row of the measures for each variant.
3. Change the code to the chosen variant, and compare it with `pnpm look-lab <dir> --base <start>`.
4. After each look change, render the close shots of `beethoven-9` at 28 s and 146 s
   (`pnpm close-views play <dir> --demo beethoven-9 --cinematic --time 28 --time 146`), and
   compare them with the base. The default view alone does not show a glare of the light toward
   the camera.
5. Put the chosen values and their reason into design 4.1 or 4.5.

## The look override

- The dev server reads the query `look`: JSON of look paths, such as `BACK_ROW_LIGHT.position.1`,
  and their values (`apps/web/src/app/look-override.ts`). Add a new constant of the look to
  `LOOK_ROOTS` of `packages/render/src/look-values.ts`.
- A value that a module reads at its load needs a read at use time, as `gradeLutDataSteps()` reads
  the tone curve. Until then, `LOAD_TIME_PATHS` refuses its path.
- The query `solo` takes seats or species, such as `panda` or `13,14`. It clicks the solo buttons
  after the load, so the light, the sound, and the poses follow the solo.
- The regions of the camera `default` of `pnpm look-lab` come from the layout of the default demo
  (`tools/measure/src/look-regions.ts`). Check `regions-default.png` after a change of the layout or
  the camera.

## A new venue

The wood hall is the model of these steps. `git diff --stat edbebe7c0 f0a69eddd` lists its
files.

1. Put the modules of the venue in its own folder, `packages/render/src/<venue>/`. `stage-scene.ts`
   loads the main module only when a layout needs it, so the first download does not hold it. Only
   a small module, such as the camera room, can be a static import.
2. In `packages/render/src/venue.ts`, add the id to `SCENE_IDS`, the look values, and the camera
   room of a venue with walls (design 5.6). Add the look values to `LOOK_ROOTS` of
   `look-values.ts`.
3. In `apps/web/`, add the option and its help text (`app/settings.ts`), and the paths of the two
   pictures (`ui/settings.ts`, `ui/postcard.ts`).
4. Add the crop of the small picture of the venue to `tools/site/src/scene-pictures.ts`, and run
   `pnpm scene-pictures`. The postcard picture needs no crop. A change of the default view or of
   the first screen changes `POSTCARD_CAPTURE`: the tool prints the new values.
5. Describe the venue in design 4.5, its camera room in design 5.6, and the setting in design 2.8.
6. Check `pnpm size`, a still of each view, and `pnpm frozen --base main` for the other venues.
   Compare `pnpm frame --free --scene=<id>` with `--scene=hall`. For a venue with walls, add its
   room to `VENUE_ROOMS` of `tools/measure/src/room-probe.ts`, and run
   `pnpm room-probe --scene <id>`.

Keep the rules of the venues: a flat orchestra floor, the shared default view `VENUE_VIEW`, and no
camera inside a wall or a shell.

## Traps

- **Gallery light.** The role views of `pnpm close-views` show the gallery (design 7.1). It has no
  hall, no back-row lights, no rim lights, and no post effects, so it has no contact shade. Prove
  a fault of the light in a frame of the app (`pnpm close-views play <dir> --at <species>`) before
  a fix.
- **Pixel sets.** The white-fur mask (a saturation below 0.4) moves with the color of the light,
  so the pixel counts of two variants can differ by a factor of 2 or more. Compare variants on one
  pixel set, as `pnpm look-variants` and the row "pixel sets of base" of `pnpm look-lab` do.
- **Hot spot.** On the high and the medium tier, `SPOT_POOL_GLSL` multiplies each spotlight with a
  shadow map by the hot spot. On the players, the hot spot holds only the podium
  (`LIGHT_POOL.playerSpot`). Keep the hot spot of `pnpm light-probe` on, and use `--tier low` for
  the low tier.
- **Shared palettes.** Another species can use the face colors of a rig through `palettes`, as
  the tan fox uses the red fox rig. A color rule of a rig changes only `COLOR_0`, and each palette
  maps from the colors before the rule (`COLOR_1`). Check that `pnpm body-probe` shows only the
  target species.
- **Floor light.** The captured environment (`captureEnvironmentSteps()`) sees the lit floor, so a
  stronger hot spot on the floor can clip a close shot with no more light on the player. After a
  change of the light of the floor, measure the close shots too.
- **Gamut.** A darker color reaches the sRGB gamut early, and a larger chroma factor then has no
  effect. Read the gamut count of the color shift for each variant.

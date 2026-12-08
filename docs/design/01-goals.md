# 1. Goals and budgets

### Goals

- The player is a static site on Vercel, and it needs no server. The accounts and the library
  of section 10 add a server, and the player works with no server (10.1).
- Desktop browsers come first. Phones must play the music, with lower visual quality.
- The code license is Apache-2.0. The animal models are under CC BY-NC 4.0 (the license
  section of `README.md`).

### Budgets

- **First download.** Less than 1 MB after gzip. Design 7.2 defines what the check counts.
- **Samples.** The app loads the instrument samples after the first frame, and only the presets
  that the file uses.
- **Frame time.** The scene renders at 60 fps on a laptop with an integrated GPU. Design 9.7
  gives the limit and its check.
- **Triangles.** The triangle budget of a body allows round forms (4.4). The first
  download and the frame time stay the limits.

### Reference images

The images in `docs/reference/` are the target of each visual change. They win over the values
in the code, because these values describe the current models. Design 4 gives the look that
they set.

| Image | It shows | It wins for |
|---|---|---|
| `orchestra-latest.png` | The newest target: our cast, the logo, and the title | The scene, over each other scene image |
| `orchestra-side.png` | The same scene from the front left | A second side of the forms |
| `mockup.png`, `scene.png` | The app during play, and nine views of the scene | The look, over the prototype of 2.8 |
| `town-target.webp` | The Christmas town venue in the app, with the settings drawer | Only the 3D scene of the town |
| `island-target.webp` | The sunny island venue in the app, with the settings drawer | Only the 3D scene of the island |
| `hall-target.webp` | The concert hall: the stage end, the organ, the boxes, and the warm light | The look of the hall only: the cast, the clothes, and the risers do not apply |
| `wood-hall-app-target.webp` | The wood hall in the app from a low Free view, with the drawer | Only the 3D scene of the wood hall, over `wood-hall-target.webp` |
| `wood-hall-target.webp` | The wood hall: curved shells and canopies of light wood, the side balconies, the slat wall, and the warm cove light | The look of the wood hall only: the piano and the seating of the orchestra do not apply |
| `cat-views.png`, `*-turnaround.png` | One species from each side | The form, the face, and the colors of the species |

The navigation menu at the top of `mockup.png` is out of scope.

These rules decide where two sources differ:

- A newer product choice wins over an image, and this section names it.
- The source mesh of a species wins over its sheet for the form and the colors.
- A turnaround sheet wins over an older sheet of the same species. A turnaround sheet has no
  scale, so the size comes from the rules below and from design 4.4.
- The concert hall follows `hall-target.webp` for the look: the stage end, the organ, the boxes,
  the colors, and the light. It wins over the hall of `scene.png` and `mockup.png`. The image is a
  guide that the app does not copy. `docs/reference/hall-reference.md` gives the real forms and
  sizes.
- The wood hall follows `wood-hall-app-target.webp` for the forms, the colors, and the light.
  The image shows a Free view that is lower and farther back than the default view ("Reset view"
  shows in it). `wood-hall-target.webp` adds the details of the shells, the cove light, and the
  canopies. Where the two differ, the image of the app wins. Each image is a guide that
  the app does not copy.
- The orchestra sits on a flat stage floor. Only the choir stands on risers (4.5), also where
  `hall-target.webp` shows risers under the orchestra.
- The rows of the orchestra follow the seating of a real orchestra
  (`docs/reference/orchestra-seating.md`): the strings sit in wedges, and only the first desk of
  each section sits next to the podium (4.2, seating plan).

### The animals

The bodies shade smooth and clean, and they follow the form of each animal (4.1). Each species
keeps its own anatomy, with short animal legs, small paws, and a tail that shows. These product
choices win over the images:

- **Seat.** The feet of a seated player rest on the floor, also where a sheet shows them above it.
- **Conductor.** The bear holds one baton, in the right paw. Its sheet shows a baton in each paw.
- **Species with no reference image.** The mouse, the beaver, the pig, the rhino, the badger,
  the monkey, and the deer have no image. The source mesh sets the form, and `height` of `ANIMALS`
  in `tools/rig/src/body-module.ts` sets the size.
- **Penguin.** The Tripo FBX sets the form and the colors, and `height` of `ANIMALS` sets the
  size. The orchestra images set the folder.
- **Wolf.** The body is lower and wider than the orchestra images give, with a head of the size
  of the red fox. Thus the seated wolf is about as high as the dog cellists.
- **Badger.** The bass drum stands in front of the badger, as for a real player. Thus from the
  front, the drum hides the right arm and the beater.
- **Polar bear.** The size comes from the keys of the piano. The body keeps the part ratios and
  the legs of its mesh, because longer legs make the bear look human. Thus the bear sits on a low
  bench, with the feet flat. The piano is larger than a real piano (`PIANO_SCALE`), so that the
  elbows stand a little above the keys.
- **Cat.** A seated cat curls its tail on the seat.

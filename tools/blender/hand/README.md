# Hand chains

Each folder `<species>/` holds the chain that makes the hand rig of one Tripo body
(`assets/models/<species>/tripo-hand/`, design 4.4, "Hand rig"). The chain is the source of the
body. The `.blend` and the files after it are outputs of the chain.

```text
tools/blender/hand/<species>/params.json + base-config.json
  ->  make_config.py (uv, python -I)    ->  tools/mesh-rigs/simple/<species>-tripo.json
  ->  build.py (headless Blender)       ->  assets/models/<species>/tripo-hand/<species>.blend
  ->  pnpm rig-export <species>         ->  <species>.rig.glb + <species>.rig.json
  ->  pnpm body-module <species>        ->  src/models/bodies/<species>.ts + body-heights.ts
```

## Run

```bash
pnpm hand-chain <species>            # the four steps above
pnpm hand-chain <species> --build    # the four steps, then pnpm build
```

`tools/hand-chain.sh` stops at the first fault and prints the tail of its log. The logs and the
side files of the build (`build.log`, `band-near.json`) go into `scratch/hand/<species>/`, which
git ignores. At the end, the script prints the head height and the seat height of the body.
Blender comes from the variable `BLENDER`, or from the path.

## Files of a chain

| File | Job |
|---|---|
| `params.json` | The values of the body: the point edits, the rings, the rows, the seat, the eyes, and the scale `metersPerUnit` |
| `base-config.json` | The start of the rig config: the body settings, the colors, and the notes |
| `make_config.py` | Maps the joints of the source through the point edits, and writes the rig config |
| `build.py` | Builds the `.blend` from the source FBX file: the point edits, the rings, the armature, the weights, the bind, the eyes, and the facts |
| `redits.py` | The point edits that `make_config.py` and `build.py` share |
| `rings.py`, `rimport.py`, `tail.py` | The ring splits, the import of the source, and the tail rows |
| `eye-centers.json` | The eye faces of the source, for a body whose params name it in `eyeFaces` |
| `assets/models/<species>/tripo-hand/<species>-palms.json` | Output: the paw triangles of a body with digits (`digits.palm` of its params, `tools/blender/hand_digits.py`). The maps tool of the species paints the end of each paw as plain skin (`tools/palm_paint.py`), so run that tool after the chain |
| `assets/models/<species>/tripo-hand/<species>-bands.json` | Output: the band faces of the paw turns, for a body whose params name it in `bandFade`. The maps tool of the species (`tools/tripo-maps.py <species>` or `tools/<species>-maps.py`) reads it, so run that tool after the chain |

The scripts also import `body_armature.py`, `body_eyes.py`, `bind_edit.py`,
`band_faces.py`, and `hand_digits.py` of `tools/blender/`.

## Digits

The rule `digits` of `params.json` gives a paw digits (`tools/blender/hand_digits.py`, design 4.4,
"Hand rig"): the polar bear and the elephant have it. Each entry of `digits.list` is one digit in
the frame of the left paw, from the knuckle joint, in body units: along the fingers, toward the
thumb, and toward the palm.

| Key | Job |
|---|---|
| `root`, `dir`, `length` | The head of the bone, the first direction, and the length of the middle line |
| `width`, `thick`, `taper` | The size of the tube across the digit and from its back to its pad, and its taper to the tip |
| `curve`, `toward` | The turn of the digit along its length, in degrees, toward the palm or toward another direction |
| `parent` | `fingers` (the default), or `hand` for a thumb that does not turn with the curl of the fingers |
| `nail` | The faces of the back of the tip that take the nail color: from a share of the length, over an arc |
| `claw` | The seat of a claw of the source on the tip |

`digits.yaw` turns the row of the digits on a round stump, `digits.uv` and `digits.srgb` give the
clean skin patch and the nail point of the color map, and `digits.palm` the paint of the end of
the paw. Keep the digits short and thick on the paw of the source, so that the paw keeps the look
of the animal.

## Change a body

1. Edit the chain. A size change is `metersPerUnit` (meters for each unit) in `params.json`: the
   body scales by the ratio of the new value to the old value.
2. Run `pnpm hand-chain <species>`, and check the body in the app.
3. Commit the change of the chain with its outputs, and update the `README.md` of the species.

Do not edit a `.blend` of a chain in Blender, because the next run of the chain writes it again.
A run writes the `.blend` with other bytes each time. The rig file, its summary, the body module,
and the rig config are the same byte for byte for the same chain.

## One copy of build.py for each species

Each `build.py` is a copy that grew from the build of another species. The copies share most
functions, but the eyes, the lids, the tail rows, and the hooves differ in code. One shared `build.py` can
replace them.

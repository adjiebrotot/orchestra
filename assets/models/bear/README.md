# Bear model

This folder holds the Tripo P2 source mesh of the bear (`tripo-p2/`) and its hand rig
(`tripo-hand/`). The app does not serve these files. It loads the module
`packages/core/src/models/bodies/bear.ts`, which this chain writes:

```text
tripo-p2/bear.fbx             source mesh with quad faces
   │  pnpm hand-chain bear    chain tools/rig/blender/hand/bear/
   v
tripo-hand/bear.blend         hand rig (design 4.4, "Hand rig")
   │  pnpm rig-export bear    the same run
   v
tripo-hand/bear.rig.glb       rigged mesh, with its summary bear.rig.json
   │  pnpm body-module bear   the same run
   v
packages/core/src/models/bodies/bear.ts     body of the app
```

`tools/rig/blender/hand/README.md` gives the steps of the chain. The section "Tripo hand rig" below
gives the files, their sources, their licenses, and their checksums.

## Tripo hand rig

`tripo-hand/` holds the body of the app: a hand rig of the Tripo P2 mesh `tripo-p2/bear.fbx`,
made by one build script in a headless Blender 5.2, by the route of the Tripo badger
(`../badger/README.md`). The source FBX is the target of the look: the body keeps the form, the
eye paint, the eyes, the brows, the claws, the round belly, and the tail ball of the source, with
a crease angle of 180°. The edits are a scale to the eye height of the older bear, smaller front
paws, a paw turn, closed holes in the eyeballs, a small move of the upper lids, and a lower
lightness of the color map. The arms and
the legs keep the length of the source, with no cut and no split from the trunk. The `ANIMALS`
entry of the bear in `tools/rig/src/body-module.ts` points to `tripo-hand/bear.rig.glb`.

| File | Origin | Rebuild |
|---|---|---|
| `tripo-p2/bear.fbx`, `tripo-p2/bear.fbm/` | Source mesh with quad faces, and its color map and normal map (below) | None |
| `tripo-hand/bear.blend` | Made from `tripo-p2/bear.fbx` by the scripted edits below. License as the FBX file | `pnpm hand-chain bear` |
| `tripo-hand/bear.rig.glb` | Export of `tripo-hand/bear.blend`. License as the FBX file | `pnpm rig-export bear --blend assets/models/bear/tripo-hand/bear.blend --out assets/models/bear/tripo-hand/bear.rig.glb` |
| `tripo-hand/bear.rig.json` | Text summary of the export, for diffs | The same run |
| `tripo-hand/bear-bands.json` | The band faces of the paw turns, for the band fade of the maps (`tools/rig/blender/band_faces.py`) | `pnpm hand-chain bear` |
| `tripo-hand/bear-color.webp`, `tripo-hand/bear-normal.webp` | Web copies of the color map and the normal map of the FBX, with fur strands and the band fade ("Maps" below). License as the FBX file | `uv run --no-project --with numpy==2.5.4 --with pillow==13.0.0 python -I tools/rig/bear-maps.py`, after the chain (the tool reads the eyes of the rig file and the band faces) |
| `tripo-hand/bear-flow.webp` | Direction and amount of the fur, from the maps of the FBX (design 4.5, "Fine strands"). License as the FBX file | `uv run --no-project --with numpy==2.5.4 --with pillow==13.0.0 python -I tools/rig/fur-flow.py bear` |

### tripo-p2/bear.fbx

A round, furry brown bear in a T-pose with quad faces, made with Tripo P2 from the turnaround
sheet of the bear. It stands upright on short legs, with the arms 36° forward, a round belly,
round ears at the back of the head, a light tan muzzle, a dark brown nose, brows, dark claws on
the paws and the feet, and a round tail ball. The older source is at commit `d3da2b5b7`.

| Item | Value |
|---|---|
| Origin | Made with Tripo by the project author on a paid plan, and given on 2026-11-25. The author holds the rights |
| License | CC BY-NC 4.0 (`../LICENSE`). It is no third-party file, so the third-party license file (design 7.3) has no entry for it |
| Writer | Tripo, FBX 7.4 binary. The maps lie beside the FBX file in the zip file |
| Contents | One mesh object, with no armature and no animation. 5,280 vertices and 5,646 faces: 4,841 quads and 805 triangles (10,487 triangles), no n-gon. One UV layer. No vertices merge at 1e-5 |
| Parts | 5 parts: the body with the head, the claws, and the tail (5,005 vertices), two full eyeballs (128 and 126 vertices, a sphere of radius 0.0196 units about (±0.040, 0.886, 0.078)), each with a hole of 10 edges in the iris, and two discs of 11 and 10 vertices (about 0.003 units wide) on the eyeballs. Each eyeball goes through the closed skin of the head, so the body has no open socket. 63 open edges in 8 loops: the 4 loops of the eyes, the root of the tail ball (12 edges), a hole of 5 edges at the front of the mouth, and 2 slits of 3 edges at the mouth. No edge has more than two faces |
| Box | In the body units (1 unit from the soles to the top of the ears): x ±0.48 (the claw tips of the paws), z ±0.2528 (the claws and the tail). The bear faces -y in Blender, with its left side at +x, so the import needs no turn. The mirror gap is at most 0.0316 units (p99 0.0174) |

The folder `bear.fbm/` keeps two maps of the zip file under new names, as bytes. The roughness and
the metallic maps are not kept.

| File | Name in the zip file | Size | Pixels | SHA-256 |
|---|---|---|---|---|
| `bear.fbx` | `tripo_convert_64a5d7ab-006b-465f-8597-6e7a321520ea.fbx` | 343,932 bytes | | `e2de3c9073a98b6785074f494746dc8cd8642c737960564151c6be29a449d98d` |
| `bear.fbm/bear_basecolor.jpg` | `tripo_rgb_3d6d4ebf-dbb6-4c6c-a3a5-1e1829c9e07e.jpg` | 2,676,078 bytes | 4096 × 4096 | `7a93c579bdb99283279fb1a1580a524342be0b60cb930f02c5735cc03b13a78c` |
| `bear.fbm/bear_normal.jpg` | `tripo_normal_4e06e0cd-cdc2-48ce-bc1b-5a26ae2a6fa4.jpg` | 1,325,418 bytes | 4096 × 4096 | `0c00e3c70403fcee144fb5d80e118a9f481c96340d259edc96791c78066dfa25` |

The color map paints orange brown fur (sRGB 156, 79, 25 in the middle of the map), a lighter
belly, a tan muzzle, a dark brown nose (median sRGB 80, 51, 31), dark claws, brows, and on each
eyeball a white ball with a brown iris and a black pupil. The chain reads the base color by its
path in this folder (`sourceTexture` of the params), so the FBX needs no new paths.

### tripo-hand/bear.blend

The hand rig (design 4.4, "Hand rig"). The chain of the body is in `tools/rig/blender/hand/bear/`
(`build.py`, `make_config.py`, `params.json`, `base-config.json`, `redits.py`), and
`pnpm hand-chain bear` runs it. Its scripts are those of the Tripo badger with the changes below.
`make_config.py` writes `tools/rig/mesh-rigs/simple/bear-tripo.json`: the joints of the source,
mapped by the point edits.

| Item | Value |
|---|---|
| Size | 526,347 bytes (each run writes other bytes) |
| SHA-256 | `2dc36d431fcb43d6b7e6a293a059b84ec08721b687fb5093f5fa34814b3ac867` |
| Axes | The body units in the axes of Blender: 1 unit from the soles to the top of the ears, the soles at z = 0, the bear faces -y, and +x is its left side. No object has a transform |
| Mesh | One object `bear`: 5,611 vertices and 5,914 faces (5,141 quads and 773 triangles, 11,055 triangles), flat faces, and the surface of `sa.add_surface()`. No face is gloss: the nose takes the slot `fur` and the color map. The 266 faces of the two eyeballs have the face attribute `eye`, and the 312 faces of the two lids the face attribute `lid`. The UV map of the FBX, and the property `texture` (`assets/models/bear/tripo-hand/bear-color.webp`) |
| Armature | `bear_rig`: the 30 body bones and the 20 arm segments and helpers, at the joints of the config. The Action `bind` holds the standing bind of the older bear: no leg turn, no trunk recline, straight arms, and no bind supination. The properties `palm`, `hinges`, `seat`, and `lids` come from the steps below |
| Facts | `height` 1.118547 (the shoulder joints at y 0.669, 1.671968 m for each unit), `crease` 180, and the cue facts `cueHeadLeft` 35, `cueHeadRight` 30, and `cueLift` 12 of the older bear (design 5.4, `rigFacts` of the params) |
| Eyes | The eyeballs of the source, with the finish `eye` and the eye light, and a blink lid on each. No eye objects, so the app adds no bead eyes |

**Scale.** The eyes of the standing bear (the middles of the eyeballs, y 0.885786) stand 1.481006 m
high, as on the older bear, so that the seats and the camera framing do not move (design 4.2). H
goes from 0.346565 m to 0.339713 m, the crown from 1.677 m to 1.672 m. The baton, the conductor
stand, and the podium keep their sizes in meters. The feet stand on the podium (1.05 m wide), at
most 0.373 m from its middle.

The edits, in the order of the build (`sa` is `tools/rig/blender/body_armature.py`, x is the x of the
left side):

- **Import.** `sa.import_source('assets/models/bear/tripo-p2/bear.fbx', 1e-5)`. No vertex merges,
  and each face is flat.
- **Discs.** `drop_small()` removes each loose part of fewer than 20 vertices (`dropSmall`): the
  two discs on the eyeballs, 21 vertices. They lie on the ball surface and paint iris brown, so
  they flicker against the ball.
- **Holes.** `fill_holes()` closes each open loop of the body of 4 edges or fewer (`holes`): the 2
  slits of 3 edges at the mouth. It also closes each open loop of a loose part of 10 edges or
  fewer (`ballHoles`): the hole in the iris of each eyeball, with 8 triangles. Each new corner of
  the body takes the UV of a face of its vertex. The corners of a ball hole take one UV, because
  the hole lies across the UV seams of its ball. With the UVs of two islands, a triangle spanned
  the map, and the eye texels of `tools/rig/bear-maps.py` kept their lightness in stripes over the
  fur of the head, the chest, and the back. The hole of 5 edges at the front of the mouth and the root
  of the tail ball stay open.
- **No rings.** The closed arm rings of the source have 17 vertices (x 0.3032, 0.3375, and 0.3633
  on the left, and x 0.2111, 0.3064, 0.3397, and 0.3646 on the right). Between the shoulder and x
  0.30, the left arm has triangles and poles. No band is split, because the arm gate passes with
  no ring.
- **Folds.** `fold_relax()` with the rule of the beaver and a box that keeps its folds
  (`foldRelax.keep`: x ±0.08, y 0.78 to 0.84, z 0.08 to 0.2): 9 fold triangles become 0 in 3
  rounds. 33 vertices move, at most 0.003 units. Reason: the deep mouth line of the source has 56
  fold triangles, and the relax moved the lips by up to 0.02 units.
- **Paw turn.** Each paw past the closed ring at x 0.3375 (left) or 0.3397 (right) turns rigidly
  about the rest forearm axis by whole steps of the ring of 17 edges (21.2°): -84.7° on the left
  (-4 steps) and 84.7° on the right (4 steps), 525 vertices on each side. `turnRings` (0.3386,
  0.364) lies within 0.003 units of the rings of both sides. A paw vertex turns within 0.09 units
  of the axis (`turnRadius`, default 0.08). Reason: 6 vertices of the inner side of each large paw
  lie 0.080 to 0.081 units from the axis. They did not turn, and their faces hung from the paw as a
  fin. The band to the next ring goes, 17
  new quads on each side join the two rings with the step offset, and the turned ring takes the
  form of the ring before the turn, with a fade over 0.03 units (`turnFit`). The palm hint turns
  with the paw. Reason: with no turn, `pnpm hold-fit conductor` gave a paw twist of -92° (left)
  and 84° (right) on the forearms in the play. The near ring does not turn, because it is slanted.
- **Band fade.** The 34 new quads keep the UVs of the old band, and the chain writes them to
  `tripo-hand/bear-bands.json` (`bandFade`). Both maps paint their texels as a fade from the
  forearm fur to the turned paw fur (`tools/rig/band_fade.py`).
- **Surface.** `sa.add_surface(bear, 'bear', <base color>, eye_fans=False,
  config=<bear-tripo.json>)`. The 207 gloss faces of the nose box go back to the slot `fur`, so
  that the nose takes the color map with its painted nostrils.
- **Eyes.** The eyeballs are the two loose parts of 100 to 140 vertices in the eye box (`eyeVerts`,
  and `smallPart` 200 so that they count as loose parts). Their 266 faces take the face attribute
  `eye`.
- **Armature.** The joints of the source, on sections of the mesh: the arm axis at y 0.669 to
  0.662, from z -0.014 at the shoulder to z 0.121 at the wrist (the arm points 36° forward). The
  shoulder at x 0.165 (the arm leaves the trunk at x 0.205), the elbow at x 0.27, the wrist at x
  0.355 between the closed rings, the knuckles at x 0.42, and the tip at x 0.478. The hip at
  (0.12, 0.23, -0.003), the knee at (0.127, 0.13, -0.016), the ankle at (0.134, 0.06, -0.036), and
  the toes from (0.138, 0.025, 0.078) to (0.143, 0.012, 0.15). The spine bones lie at 0.35 of the
  depth from the back, the head from (0, 0.78, -0.045) to (0, 0.97, -0.035), and the ears at
  (0.088, 0.94, -0.078) at the back of the head. The tail bone goes from (0, 0.30, -0.18) to (0,
  0.295, -0.262) through the tail ball. The palm is the mean normal of the paw faces with a
  normal y below -0.5 (x from 0.37), (0.161, -0.987, -0.001), turned with the paw.
- **Paw size.** The front paws keep the size of the source: no point edit `paw` (`edits` of the
  params is empty). From the wrist joint along the forearm, each paw is 0.79 H long. A point edit
  that made each paw 0.75 times as long, 0.8 times as wide, and 0.9 times as thick gave a paw
  thinner than its wrist (a mean radius of 0.040 units past the wrist joint, against 0.050 units
  before it), and the user saw paws smaller than the source.
- **Upper lids.** `lower_lids()` turns the skin of each upper lid down by 5° about the middle of the
  ball (`lidLower`: psi 12° to 60°, reach 1.15 to 1.6 ball radii, lam 20° to 35°): 29 vertices on
  the left and 23 on the right, at most 0.0019 units.
- **Seat.** The bear stands on the podium, so the app does not read the seat. The seat is the
  crotch between the legs (half width 0.02, front 0.03, back -0.06), inside the inner sides of the
  legs.

The weights, in the rest pose:

1. Automatic Weights, then Limit Total 4 and Normalize All, on a copy of the mesh with no loose
   part.
2. Arm rows: each vertex of a side with |x| from 0.165, within 0.085 units of the line of the rest
   arm, takes one exact row (`sa.set_weight_row()`): a clavicle share of 0.6 at x 0.165, 0.4 at
   0.18, 0.2 at 0.195, 0.06 at 0.21, and 0 from 0.22, an elbow helper share that grows from 0 at x
   0.22 to 1 at the elbow joint (x 0.27) and falls to 0 at x 0.325, and the rest on the 4 roll
   segments. The place of a vertex in these rows fades from its |x| to its place along the rest
   arm by a smoothstep from x 0.19 to 0.24 (`rows.axial`, `arm_place()` of the chain). Reason: a
   ring square to the arm spans 0.07 units of x. With rows by x, the arm gate on `mozart-k525`
   gave folds p95 of 7 (left) and 14 (right) and a stretch p95 of 0.40 and 0.41, and with the
   place along the arm 4 and 7, and 0.25 and 0.30. With the clavicle share of 0.4 of the older bear, the left upper arm went 3.2
   cm into the arm root in the play of `mozart-k525`, and now 1.9 cm. With the elbow at x 0.265,
   the right forearm went 1.8 cm into the chest in `brahms-2` at 305.38 s (limit 1.5 cm), and now
   0.7 cm.
3. Wrist rows as on the badger: the bend share of the paw grows in 12 equal steps of 0.004 from
   0.03 units before the head of `hand_<side>`. Knuckle rows: the fingers share grows in 14 equal
   steps of 0.006 from 0.03 units before the head of `fingers_<side>`. Reason: with the knuckle
   rows of the older bear (12 steps of 0.0035 from 0.02 units before), 16 thin faces of the knuckle
   crease of the baton paw (smallest corners 3.6° to 9.5°) folded in each sample, and now none.
4. Ear rows: a plane through the ear base, from (0.05, 0.958) at the inner side to (0.137, 0.925)
   at the outer side, splits the head and each ear (`earPlane`): 233 ear vertices, 62 base
   vertices. The plane has no z part, so it also holds for the ears at the back of the head.
5. Throat rows (`throat_rows()`): each vertex at y 0.77 to 0.86 and z above 0 with a head and neck
   share of at least 0.6 gives its clavicle and ear shares to the head and the neck, in the ratio of
   its head and neck shares: 455 vertices, at most 0.29 moves.
6. Muzzle rows (`muzzle_rows()`): each vertex takes the share smoothstep(0.77, 0.80, y) times
   smoothstep(0.06, 0.10, z) of the row {`head` 1} (`muzzleRows`): 1,150 vertices. Reason: bone heat
   gave the muzzle neck shares up to the nose, and up to 19 thin faces of the mouth and the nose
   sides folded in up to 74% of the lift samples of `mozart-k525`. Now none folds.
7. The eyeballs and the lids take {`head` 1}. The tail ball keeps the automatic weights.

**Lids.** A lid on each eye, as on the badger (`lids` of the params). Each eyeball is a full sphere
of radius 0.0196 units through the closed skin of the head. The skin hugs the ball at 1.02 to 1.10
ball radii in a band of 10° to 20° around the open part, so each lid edge lies where the skin is at
least 1.16 radii from the middle of the ball. Each closed lid spans psi from -60° to 70° and lam
from -50° to 80° (the inner side first) in 12 steps each, at 1.07 times the ball radius, with a
lower strip at 1.03 times the radius. The open lid lies 130° up. The 44 back ball faces with each
corner more than 135° from the open eye go. In 21 steps of the blink, no point of the side edges
or of the back edge leaves the head. The lid faces take the fur patch at UV (0.5, 0.5) at 0.68 UV
for each unit (median sRGB 159, 82, 28, p5 139, 67, 20, p95 165, 87, 33).

### Maps

`tools/rig/bear-maps.py` writes both maps, as `tools/rig/badger-maps.py` does: the color map of the source
at 2048 pixels, with the soft fur strands of `strands()` of `tools/rig/fur_maps.py` (tilt 0.03, luma
0.08, half length 11 texels: a luma step along the strands), and the normal map of the source with
the limit 0.2, at 1024 pixels, with the slope of the same strands. 0.37% of the source tilts reach
the limit.

Each texel of the color map, except the eyeballs, takes 0.87 times its Oklab lightness
(`LIGHTNESS`). The chroma and the hue stay. The factor comes from the hall view of the older source
(`d3da2b5b7`): the colors of that source read lighter in the key light of the hall than in the
source. The hall view of this source is not measured again.

| File | Size | SHA-256 |
|---|---|---|
| `bear-color.webp` | 120,114 bytes, 2048 × 2048, WebP quality 60 | `82b6f5cf31ae6651b3a1ca80df2ecedd3eaa8c460200f22875255ff99efdad06` |
| `bear-normal.webp` | 113,434 bytes, 1024 × 1024 | `c11b4a7a3caa82e80dc598161fe63cc4415187510eab2cc4e2ae3aa3215e62db` |
| `bear-flow.webp` | 23,106 bytes, 256 × 256 | `922f32125ea15715f173f599a0131a4a7bea5044a98a6b724f70087e1f29c7ff` |

### Export

License of both files: CC BY-NC 4.0, as the FBX file. Two runs of the chain give the same bytes.

| File | Size | SHA-256 |
|---|---|---|
| `tripo-hand/bear.rig.glb` | 1,635,860 bytes | `c8dc129f3348d18ae51c4cb9ac47d519ceb9d789c1a2ecd00ab7c94123db72ec` |
| `tripo-hand/bear.rig.json` | 19,867 bytes | `ec4940ea780e2a3e63074c5e1e8511dfb8c19cfebea24e9af85fa509abdc36c2` |

The body has 11,055 triangles and a packed mesh of 57,689 bytes after gzip, over the default budget
of a body. Its entry of `BODY_BUDGET_EXCEPTIONS` in `packages/core/src/models/test-body-budgets.ts` allows 11,200
triangles and 59,000 bytes.

### Conductor

`CONDUCTOR_HOLD` of `packages/core/src/pose/conductor.ts` and the baton grip of `packages/core/src/models/instruments/baton.ts`
keep the values that fit the body of `d3da2b5b7` (design 5.4). The measures of `pnpm arm-check
conductor` and `pnpm pose-depth conductor` (all demos), the body of `d3da2b5b7` against this body:

| Measure | d3da2b5b7 | This body |
|---|---|---|
| Paws in the body, play | 0.0 cm | 1.3 cm (limit 4.5 cm) |
| Forearms in the body, play | 0.4 cm | 0.7 cm (limit 1.5 cm) |
| Upper arms in the body, play | 3.2 cm | 1.7 cm (the left arm root) |
| Upper arms in the body, lift and lowering | 3.7 cm | 1.4 cm (limit 4 cm) |
| Upper arms in the body, rest | 3.6 cm | 1.0 cm (limit 4 cm) |
| Arm gate folds p95, L / R | 5 / 6 | 0 / 3 (limit 8) |
| Arm gate stretch p95, L / R | 0.33 / 0.29 | 0.24 / 0.30 (limit 0.35) |
| Arm gate flat p5, L / R | 0.84 / 0.80 | 0.84 / 0.74 (limit 0.55, `REBIND` on the right) |
| Arm gate paw twist p95, L / R | 47° / 40° | 45° / 17° (limit 170°) |

The baton paw curls 50° (`batonCurl`), as before.

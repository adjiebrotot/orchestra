# Rabbit model

This folder holds the Tripo P2 source mesh of the rabbit (`tripo-p2/`) and its hand rig
(`tripo-hand/`). The app does not serve these files. It loads the module
`packages/core/src/models/bodies/rabbit.ts`, which this chain writes:

```text
tripo-p2/rabbit.fbx             source mesh with quad faces
   │  pnpm hand-chain rabbit    chain tools/rig/blender/hand/rabbit/
   v
tripo-hand/rabbit.blend         hand rig (design 4.4, "Hand rig")
   │  pnpm rig-export rabbit    the same run
   v
tripo-hand/rabbit.rig.glb       rigged mesh, with its summary rabbit.rig.json
   │  pnpm body-module rabbit   the same run
   v
packages/core/src/models/bodies/rabbit.ts     body of the app
```

`tools/rig/blender/hand/README.md` gives the steps of the chain. The section "Hand rig" below gives the
files, their sources, their licenses, and their checksums.

## Hand rig

`tripo-hand/` holds the hand rig of the rabbit ("tripo-hand/rabbit.blend" below), from the fifth
Tripo P2 mesh `tripo-p2/rabbit.fbx`, made in headless Blender by the route of the Tripo wolf: the
form, the eye paint, the brows, the whiskers, and the mouth of the source, with no arm cut, and with
arms 1.28 times longer than the arms of the source (the point edit `armStretch`). The `ANIMALS` entry of the rabbit points to `tripo-hand/rabbit.rig.glb`.

| File | Origin | Rebuild |
|---|---|---|
| `tripo-p2/rabbit.fbx`, `tripo-p2/rabbit.fbm/` | Source mesh with quad faces, and its color map and normal map (below) | None |
| `tripo-hand/rabbit.blend` | Made in headless Blender 5.2 from `tripo-p2/rabbit.fbx` (below). License as the FBX file | `pnpm hand-chain rabbit` |
| `tripo-hand/rabbit.rig.glb` | Export of `tripo-hand/rabbit.blend`. License as the FBX file | `pnpm rig-export rabbit --blend assets/models/rabbit/tripo-hand/rabbit.blend --out assets/models/rabbit/tripo-hand/rabbit.rig.glb` |
| `tripo-hand/rabbit.rig.json` | Text summary of the export, for diffs | The same run |
| `tripo-hand/rabbit-bands.json` | The band faces of the paw turn, for the band fade of the maps (`tools/rig/blender/band_faces.py`) | `pnpm hand-chain rabbit` |
| `tripo-hand/rabbit-color.webp`, `tripo-hand/rabbit-normal.webp` | Web copies of the color map and the normal map of the FBX, with fur strands and the band fade ("Maps" below). License as the FBX file | `uv run --no-project --with numpy==2.5.4 --with pillow==13.0.0 python -I tools/rig/rabbit-maps.py` |
| `tripo-hand/rabbit-flow.webp` | Direction and amount of the fur, from the maps of the FBX (design 4.5, "Fine strands"). License as the FBX file | `uv run --no-project --with numpy==2.5.4 --with pillow==13.0.0 python -I tools/rig/fur-flow.py rabbit` |

### tripo-p2/rabbit.fbx

The fifth Tripo rabbit: a rabbit in a T-pose with quad faces, long ears with pink insides, large
dark eyes with dark brows, whiskers, a smiling mouth, pink paw pads, and a round tail, made with
Tripo P2. Its form is near the form of the fourth rabbit, with thicker arms, a fuller trunk, larger
eyes, and wider ears. Its upper arm tubes have 12 or 13 vertices around, its forearm tubes 13, and
its shin tubes 13. It replaces the fourth Tripo P2 rabbit (FBX SHA-256
`467a5a800374a1df5a14e335c095dc1a3cefced4f90ca64f01f6f6f34fd0b716`, at commit `d3da2b5b7`).

| Item | Value |
|---|---|
| Origin | Made with Tripo by the project author on a paid plan, and given on 2026-11-26. The author holds the rights |
| License | CC BY-NC 4.0 (`../LICENSE`). It is no third-party file, so the third-party license file (design 7.3) has no entry for it |
| Writer | Tripo, FBX 7.4 binary. The maps lie beside the FBX file |
| Contents | One mesh object, with no armature and no animation. 3,664 vertices and 3,989 faces: 3,217 quads and 772 triangles, no n-gon. One UV layer |
| Parts | 11 parts: the body with the tail (3,480 vertices), two closed eyeballs (56 vertices each, spheres of radius 0.0225 units), and eight whisker strips of 9 vertices. No vertices merge at 1e-5. 106 open edges in 11 loops (the 8 whisker strips, the 2 eye sockets, and a hole of 8 edges under the chin), and 2 edges with more than two faces |
| Axes | The rabbit faces -y of Blender, but it turns 2.1 degrees to its right: the left arm is 0.019 units more forward at the wrist than the right arm. The chain turns it back ("Source turn" below). Then 1 unit from the soles to the ear tips, x ±0.3329 (the paw tips), and z -0.1546 (the tail) to 0.1546 (a whisker tip) in the body axes |

The folder `rabbit.fbm/` keeps two maps of the Tripo files under new names, as bytes: the base
color map and the normal map. The roughness and the metallic maps are not kept.

| File | Size | Pixels | SHA-256 |
|---|---|---|---|
| `rabbit.fbx` | 246,476 bytes | | `d09847120824ef8d154e5eafcef9b328fef6fe343811e092da081b3d16107464` |
| `rabbit.fbm/rabbit_basecolor.jpg` | 2,190,265 bytes | 4096 × 4096 | `e52ea74fb4b6d12a43e0e802273c9cd14777c75cc98a4986a347ba4b41d9aaca` |
| `rabbit.fbm/rabbit_normal.jpg` | 1,316,220 bytes | 4096 × 4096 | `4c6b88e925c2aa648fc88b735106a99e2bbaa2714b5d5e2766b3cdfa21cd963e` |

The color map paints a full eye on each eyeball (a large black pupil, a brown ring, and a white
light), dark brows above the eyes, a pink nose, a pink mouth line, pink inner ears and paw pads,
dark whiskers, and smooth cream fur (Oklab L 0.836, C 0.046, h 70).

### tripo-hand/rabbit.blend

The hand rig of the fifth Tripo P2 rabbit (design 4.4, "Hand rig"), made in headless Blender 5.2
(`blender -b --factory-startup`) by one build script, by the route of the Tripo wolf
(`../wolf/README.md`). The source FBX is the target of the look: the body keeps the form, the eye
paint, the brows, the whiskers, and the mouth of the source, with a crease angle of 180 and one
scale of the whole body. One form edit changes the source: the length of the arms ("Arm length"
below). The arms have no cut and no split from the trunk. The legs keep the length of the source.

| Item | Value |
|---|---|
| Size | 420,707 bytes |
| SHA-256 | `c466276f4c1302c10d04664572dce0232544d3f82837b92d07fcb81c867e5fa7` |
| Origin | Made in Blender 5.2 from `tripo-p2/rabbit.fbx` |
| License | CC BY-NC 4.0, as the FBX file |
| Axes | The body units in the axes of Blender: 1 unit from the soles to the ear tips, the soles at z = 0, the rabbit faces -y, and +x is its left side. No object has a transform |
| Mesh | One object `rabbit`: 4,007 vertices and 4,243 faces (3,541 quads and 702 triangles, 7,784 triangles), flat faces, and the surface of `sa.add_surface()`. The 115 faces of the two eyeballs have the face attribute `eye`, and the 180 faces of the two lids the face attribute `lid`. The UV map of the FBX, and the property `texture` (`assets/models/rabbit/tripo-hand/rabbit-color.webp`) |
| Armature | `rabbit_rig`: the 30 body bones and the 20 arm segments and helpers of the simple route, at the joints of `tools/rig/mesh-rigs/simple/rabbit-tripo.json` (the source joints, mapped by the point edits). The Action `bind` holds the seated bind of the bind rules of that config, with no bind supination. The properties `palm`, `hinges`, `seat`, and `lids` come from the steps below |
| Facts | `height` 0.776196 (the shoulder joints at 1.470069 m for each unit, so that H is 0.304499 m), `crease` 180, `backRoom` 0.01 |
| Eyes | The eyeballs of the mesh at the size of the source, with the finish `eye` and the eye light (no `eyeFinish` in the entry), and a blink lid on each. No eye objects, so the app adds no bead eyes |

The export of the file (`pnpm rig-export rabbit --blend assets/models/rabbit/tripo-hand/rabbit.blend
--out assets/models/rabbit/tripo-hand/rabbit.rig.glb`). License of both files: CC BY-NC 4.0, as the
FBX file.

| File | Size | SHA-256 |
|---|---|---|
| `tripo-hand/rabbit.rig.glb` | 1,306,844 bytes | `fdd89b3674e8a8c6f18164fc96a320f0b923ba7f287efb9a2995bbabaf2dbf76` |
| `tripo-hand/rabbit.rig.json` | 13,354 bytes | `a37913261fd2d92083d351cd7d779ed58f289ff8765ec478247417245beccbdb` |

The chain of the body is in `tools/rig/blender/hand/rabbit/` (`build.py`, `make_config.py`,
`params.json`, `base-config.json`, `redits.py`, `edge_rings.py`), and `pnpm hand-chain rabbit`
runs it (`tools/rig/blender/hand/README.md`). Two runs give the same bytes of the rig file, its
summary, the rig config, and the module. Only the `.blend` differs. The edits, in the order of the
work (`sa` is `tools/rig/blender/body_armature.py`, x is the x of the left arm). Each edit is a need
of the rig, the seat, or the look:

- **Import.** `sa.import_source('assets/models/rabbit/tripo-p2/rabbit.fbx', 1e-5)`. No vertex
  merges. Each face is flat.
- **Source turn.** `turn_source()` of `build.py` (`sourceTurn` of the params, `{"angle": 2.1,
  "shift": -0.001}`): the whole mesh turns 2.1 degrees about the up axis (+x toward +z), then moves
  -0.001 units along x. Then the two sides are mirror images: the mean distance of a mirrored
  vertex from the mesh goes from 0.0061 to 0.0015 units, and the eyeball middles are at x 0.0417
  and -0.0429. Each place below is a place after this turn.
- **Arm rings.** Edge ring Subdivide (`bmesh.ops.subdivide_edges(bm, edges=<ring>, cuts=1,
  use_grid_fill=True)`) of the closed strips of quads around each arm: 12 quads from x 0.1005 to
  0.116 and from 0.116 to 0.1335 on the upper arm, and 13 quads from x 0.1933 to 0.2135 and from
  0.2135 to 0.2344 on the forearm. The two arms have the same clean strips.
- **Knee rings.** The same call on the strips of 13 quads from y 0.1407 to 0.163 and from 0.163 to
  0.1844 of each leg.
- **Rings with no split.** The elbow from x 0.1335 to 0.1528 (a band of poles), the wrist from x
  0.2344 to 0.2503, the paw, the hip, and the feet.
- **Paw turned.** Each vertex past the arm ring at x 0.2034 of the left arm turns rigidly about
  the rest forearm axis by whole ring steps of 27.7 degrees (360 / 13): -221.5 degrees (-8 steps),
  261 vertices. The right paw keeps the turn of the source. New quads join the two rings of
  the strip x 0.2034 to 0.2135 with the same step offset ("Arm twist"). The turned ring takes the
  form of the ring before the turn, with a fade to 0 at 0.05 units (`turnFit`). Reason: the
  forearm is oval at the band (1.6 times as wide as thick) and the left paw turns 221.5 degrees,
  so with a fade over 0.02 units the oval met the turned oval over 1 cm, and a dent showed along
  the wrist. The 13 new quads keep the
  UVs of the old band, and the chain writes them to `tripo-hand/rabbit-bands.json` (`bandFade`).
  Both maps paint their texels as a fade from the forearm fur to the turned paw fur
  (`tools/rig/band_fade.py`). Reason: with the planar UVs of one clean fur patch, each quad showed
  the same fur piece, and the band read as a ring of tiles around the wrist.
- **Arm stretch.** The point edit `armStretch` of `redits.py` (`{"kind": "armStretch", "k": 1.28,
  "ramp": 0.01, "reach": [0.08, 0.1]}`): each arm point moves along the line from the shoulder
  joint to the wrist joint, so that the upper arm and the forearm grow by 1.28. The paw past the
  wrist moves as one piece by 0.049 units. The share is 1 up to 0.08 units from the line and 0 at
  0.1, so each point of the arm tube (at most 0.04 units from the line) and of the paw (at most
  0.066 units) moves fully, and each ring keeps its form. The nearest point of the trunk past the
  shoulder lies 0.116 units from the line and does not move. Reason: with a share from 0.05 to
  0.07 units, the outer half of each paw moved up to 0.025 units less than the rest of the paw,
  and the arm showed a dent ("Arm length" below).
- **Paw size.** The point edit `paw` of `redits_lib.py` (`{"kind": "paw", "length": 0.88, "wide":
  0.88, "thick": 0.88, "ramp": 0.03, "width": [0, 0, 1]}`) scales each front paw past the wrist
  joint by 0.88 in each axis ("Paw size" below).
- **Surface.** `sa.add_surface(rabbit, 'rabbit', 'assets/models/rabbit/tripo-p2/rabbit.fbm/rabbit_basecolor.jpg',
  eye_fans=False, config=<rabbit-tripo.json>)`. The faces of the two eyeballs get the face
  attribute `eye`. The eye box holds the two balls (|x| 0 to 0.072, y 0.673 to 0.734, z 0.04 to
  0.101), and the nose box the pink nose (|x| up to 0.025, y 0.64 to 0.675, z 0.128 to 0.16) and
  not the pink mouth line at y 0.62. 48 light faces of the nose box leave the gloss nose, so that
  they show the color map.
- **Armature.** The armature of the config with a palm for each side: the true palm of the
  source, (0, -0.991, 0.135) in the body axes, from the mean normal of the pink paw pads of the
  two sides, turned on the left by the paw turn. The property `hinges` holds the elbow axis of the config of
  each side, turned about its bind upper arm by 6 degrees on the left and -37 degrees on the
  right. The hip joint lies at (0.062, 0.27, 0.012), 11.6 degrees in front of the knee joint
  (0.063, 0.163, -0.01), so that the export finds the frame of the thigh.

The joints of the source come from sections of the turned mesh and its rings: the arm axis at y
0.525 to 0.528, the shoulder at x 0.07, the elbow at x 0.145 in the band of poles, the wrist at x
0.245 between the last forearm ring and the first paw ring, the knuckles at x 0.297, and the paw
tip at x 0.333. The knee lies at the ring at y 0.163, the ankle at y 0.06, and the toe tips at z
0.115. The neck lies at y 0.57, where the neck is narrowest, and the head from y 0.598 to 0.785.
The ear roots lie at (0.045, 0.79, -0.035), and the ear tips at (0.098, 1.0, -0.081): the ears of
the source lean back. The tail bone goes from (0, 0.276, -0.095) back to z -0.15.

The weights, in the order of the work, in the rest pose:

1. Automatic Weights, then Limit Total 4 and Normalize All, on a copy of the mesh with no loose
   part and no face of the 2 edges of more than two faces. Each vertex takes the row of its copy.
2. Arm rows: each vertex of a side with |x| from 0.075, within 0.045 units of the line of the rest
   arm, takes one exact row with `sa.set_weight_row()`: a clavicle share and an elbow helper share,
   linear between the control rows below, and the rest on the 4 roll segments of the upper arm or
   the forearm. The elbow bend spreads over x 0.1143 to 0.1753. Each x of this step is the x of the
   source: the build maps the x of a vertex back through the edit `armStretch`
   (`redits.arm_source_x()`).

   | x | 0.0755 | 0.0866 | 0.0955 | 0.1043 | 0.1143 | 0.145 | 0.1753 |
   |---|---|---|---|---|---|---|---|
   | Clavicle | 0.40 | 0.25 | 0.12 | 0.04 | 0 | 0 | 0 |
   | Elbow helper | 0 | 0 | 0 | 0 | 0 | 1 | 0 |

   The helper share reaches 1 at the elbow joint (x 0.145), so that the bend share grows
   linearly over the elbow.

3. Wrist rows and knuckle rows: the bend share of the paw grows in 12 equal steps of 0.0035 from
   0.035 before the wrist joint, and the fingers share in 12 equal steps of 0.003 from 0.02 before
   the knuckle joint. The paw rows reach 0.07 units from the arm line (`rows.handReach`), so each
   vertex of the thumb takes a row. The thumb takes no fingers share (`rows.thumb`): the share
   falls by a smoothstep from 1 at 0.005 units to 0 at 0.04 units from the forearm axis toward
   the thumb, (0, -0.37, -0.93) on the turned left paw. Reason: the thumb curled 75 degrees with
   the digits around the violin neck at rest and folded in its middle, so it read as cut, and
   one thumb vertex past the arm reach kept 0.4 of its automatic weight on the wrist. With a fade
   from 0.02 to 0.03 units, the skin between the thumb and the curled digits stretched into a fin.
4. The vertices of the loose parts (the eyeballs and the whisker strips) and of the gloss nose
   take {`head` 1}: 250 vertices.
5. Ear rows: a plane across the base of each ear, through (0.045, 0.795, 0), (0.045, 0.79, -0.07),
   (0.015, 0.8, -0.035), and (0.08, 0.785, -0.035) (body axes, x mirrored on the right). Each
   head vertex above the plane by 0.008 or more and with |x| above 0.002 takes {`ear_<side>` 1},
   the band of 0.008 takes {`ear_<side>` 0.5, `head` 0.5}, and each other vertex gives its ear
   share to `head` (620 ear, 8 base, and 351 head rows).

The trunk, the neck, the head, the hips, the legs, and the tail keep the automatic weights.

**Elbow.** At the rest grip, the left elbow bends 106°, and the skin of the inner elbow lost up to
56 % of its bind distance from the arm line, with no triangle turned over. It showed as a dent
between the upper arm and the forearm. A wider elbow helper band (x 0.1043 to 0.19) made a thin
waist at the elbow, so the weights stay. A corrective shape `arm_raise_L` of the bent elbow (the
entry `raise` of `params.json`, `bone` `forearm`) moves each vertex of the upper arm, the elbow,
and the forearm out from the arm line until it keeps 1.05 of its bind distance (`keep` of the
entry, `keep_volume()` of `build_lib.py`). The moves spread over the neighbors in 6 grow passes
and 1 plain pass, and each move stops at 0.025 units: 193 vertices move, at most 1.5 cm in the
pose. The pose of the entry is the rest pose of the violinist, from `pnpm pose-preview
violinist`. The shape has its full weight within 12° of the rest bend and none from 40°, so it
has 0.7 of its weight at the middle of the lift and none at the play (44° from the rest bend).

**Scale.** The scale of the whole body is 1.470069 m for each unit (`metersPerUnit` of
`params.json`): the eyes of the seated rabbit are then at the height of the eyes of the third
Tripo rabbit, 0.947 m, because the seat search of the layout reads the eye height (design 4.2).
The landmark is the lower eye bone of `packages/core/src/models/bodies/rabbit.ts`. The heights of the app, the
fourth rabbit (`d3da2b5b7`) against this body:

| Measure | Fourth rabbit | Fifth rabbit |
|---|---|---|
| H (head height) | 0.304675 m | 0.304499 m |
| Eyes, seated (the lower eye bone) | 0.946944 m | 0.946943 m |
| Shoulder joints, standing (`height`) | 0.834507 m | 0.776196 m |
| Seat | 0.229 m | 0.201 m |

The shoulders of the fifth rabbit are 0.036 units lower in the source than the shoulders of the
fourth rabbit, and its eyes only 0.010 units lower, so the same eye height gives lower shoulders.

**Arm girth.** The arms of the source are thick: in the source, the girth of the ring at the
middle of the upper arm is 0.197 units (0.290 m, 0.953 H), and of the ring at the middle
of the forearm 0.180 units (0.264 m, 0.867 H). The edit `armGirth` of the fourth rabbit
gave its arms 0.306 m (1.003 H) and 0.258 m (0.848 H). The fifth rabbit is within 5 % of these
girths with no edit, so it takes no `armGirth`.

**Arm length.** The arms of the source reach 0.296 m from the shoulder joint to the middle of
the palm. The edit `armStretch` makes the upper arm and the forearm 1.28 times longer, so that
the arms reach 0.368 m, as the arms of the fourth rabbit (0.367 m, `pnpm hold-reach rabbit
--instrument violin`). With the smaller paws ("Paw size"), the arms reach 0.363 m.

**Paw size.** In the app, the front paws of the source read too large beside the thin wrists:
0.088 units from the wrist joint to the tip (0.067 units on the fourth rabbit), and 1.4 times as
wide as the wrist. The point edit `paw` scales each front paw past the wrist joint of its side
about that joint by 0.88 in each axis, so the paw keeps the form of the source. A point at the
distance d past the wrist joint takes the share smoothstep(0, 0.03, d) of the scale, so the wrist
rings scale step by step and the wrist has no step. The paw is then 0.077 units long. The joints of the config move with the edit: the
knuckles from x 0.345 to 0.339.

**Arm twist.** With the paw turn, the left paw twists 99 degrees at rest and -23 to -3
degrees in the play (`pnpm bind-supination rabbit`), so the lift and the lowering turn the paw the
short way, through 0. With the turn of the source, the paw twisted past 180 degrees on the short
way, where the twist bone turns over, so the lift turned the paw and the instrument the long way.
A turn of the forearm rings in place of the paw turn twisted the rest forearm about 240 degrees.

**Violin.** The violin is 0.75 of the violin of the app (0.380 m, `violinScale` of
`packages/core/src/models/species.ts`), as for the fourth rabbit: the left paw reaches the fingerboard from the
nut (`stopRange` 0 to 1), and the bow paw 0.150 m to 0.320 m of the hair (`frogHair` of
`RABBIT_HOLD`). The rule of a violin shop gives 0.650 (0.329 m), below the smallest real violin, so
the violin keeps its size.

**Seat.** The thighs slope 15 degrees down and 8 degrees out in the bind, the shins lean 6
degrees forward, and each foot turns 15 degrees with the heel up, with the toes flat on the floor
(`legTurns` of the config). The front of the seat lies 0.05 units behind the knee joint of the
bind, and 52 % of the thigh lies on the seat. The legs keep the length of the source, so the seat
height of the app is 0.201 m (`seatHeight` of `packages/core/src/models/bodies/rabbit.ts`).

**Lids.** Each closed eyeball loses its back: the 78 ball faces whose corners all lie more
than 80 degrees from the eye axis go, so that the vector area of each ball gives the eye axis and
the body stays in its triangle budget. A lid on each eye: 11 × 10 points from psi -50 to 58
degrees and lam -62 to 66 degrees (the right lid mirrors the range) at 1.12 ball radii, and a
lower strip at 1.07 radii, held turned up 110 degrees into the head. The property `lids` holds the
angle 1.919862 and the hinge axes, left (0.755291, 0.65539, 0) and right (0.753877, -0.657016, 0).
The lid faces take the UVs of the clean fur patch at UV (0.6221, 0.8057) at 0.93 UV for each unit,
the face color sRGB (206, 180, 152), and the row `head` 1. In the 21 steps of the blink no open
lid point, side edge, or back edge leaves the head (ray casts), and each open lid point lies
0.002 units or more under the skin. The eye of the source opens less than the eye of the fourth
rabbit (psi -34 to 29 degrees and lam -41 to 41 degrees of the ball show), and with the ranges of
the fourth rabbit (psi -48 to 50, lam -55 to 60), up to 6 edge points left the head.

**Upper lid skin.** The rule `lidLower` of the chain (`lower_lids()` of `tools/rig/blender/hand/build_lib.py`)
turns the skin above each ball up by 11 degrees (angle -11, psi 0 to 90 with the full turn from 20 to
65, reach 1.5 to 2.4 ball radii, lam 50 to 80). It moves 78 vertices on the left and 77 on the right,
at most 0.0088 units, and no vertex goes into a ball. The balls and the lids keep their size. Reason:
in the default view of the app, the camera sees the ball 60 to 100 degrees off its axis and 30 degrees
above it, and the socket rim hid 72 to 100 % of the ball (ray casts from the camera side). The eyes
looked sleepy. With the closed lid, 3 directions of 221 show the ball through the skin (9 before).

**Maps.** `tools/rig/rabbit-maps.py` writes `rabbit-color.webp` and `rabbit-normal.webp` from the
source maps, as `tools/rig/mouse-maps.py`:

- The color map is the source scaled to 2048 pixels (Lanczos). The fur takes 0.35 of its Oklab
  chroma (`FUR_CHROMA`): the source paints it cream (C 0.046), and the reference images show it
  white (C 0.009 to 0.020). Then the fur takes the strands of `tools/rig/fox-maps.py` (`STRANDS`: the
  RMS tilt 0.03, the luma factor 0.08, and the half length 11 texels). The pink skin (Oklab C
  0.073 to 0.090, h 28 to 41, `SKIN` with the hue middle 36) and the eyeballs keep their color
  and take no strands. Then the 6,439 texels of the band faces take the band fade. WebP quality
  60, method 6 (Pillow 13.0.0).
- The normal map: each x, y tilt of the normal map of the FBX limited to 0.2 (0.53 % of the
  texels), a box scale to 1024 pixels, the slopes of the strands added, the tilts times 4
  (`NORMAL_MAP_GAIN` of `packages/render/src/fur.ts`) in red and green, 255 in blue, and `cwebp -q 60
  -sharp_yuv -m 6` (libwebp 1.5.0). The mean normal of the source is (0.0, -0.004, 0.993).

| File | Size | SHA-256 |
|---|---|---|
| `tripo-hand/rabbit-color.webp` | 175,912 bytes | `99dc3a5f28cfadea3c0a49e6b597e7ddca546e75d51ce157aa23c544064ac9eb` |
| `tripo-hand/rabbit-normal.webp` | 122,630 bytes | `fd26de982bc17d37acd4efe3ae002358162744f36e53b7748bcfcb7de0bf1db2` |
| `tripo-hand/rabbit-flow.webp` | 24,826 bytes, 256 × 256 | `2fb60f676d87fad70da64d670ab330deaffc22c01de9b7993b2f9f00705394ad` |

**Differences from the source.** The app light is warm and comes from above, so the fur reads
warmer than in the even gray light of an FBX viewer. The fur has the chroma of the reference
images and fur strands. The body faces straight forward, 2.1 degrees from the source. The arms
are longer, the front paws are smaller, and the paw turn moves the seam of the left forearm band.
Each eye has a blink lid and
takes the eye light.

### History

The first Tripo P2 rabbit (FBX SHA-256
`6ee4f87a767c16e80576e976244b013391857b53ef33e4a59996a6f120a85c44`) had a hand rig made in a live
Blender through the Blender MCP tools. Its files and the steps of each edit are in the git history
of this folder, at a385ad8ba^. The hand rig of the second mesh is at 12edbabec. The hand rig of the
third mesh (FBX SHA-256 `5eedb256218d3e71cc4fe7879b496f9a18c3483adc48badb4f1680cfdc04354c`) is at
931b150dd: smaller eyeballs and paws, a lifted smile, irises moved out, and lighter lash lines.
The hand rig of the fourth mesh is at d3da2b5b7: arms 15 % thicker by the point edit `armGirth`,
arms 1.25 times longer, and the left paw turned 6 steps of an 11-edge ring. The fifth mesh
replaces it.

# Hand chains

Each folder `<species>/` holds the chain that makes the hand rig of one Tripo body
(`assets/models/<species>/tripo-hand/`, design 4.4, "Hand rig"). The chain is the source of the
body. The `.blend` and the files after it are outputs of the chain.

```text
tools/rig/blender/hand/<species>/params.json + base-config.json
  ->  make_config.py (uv, python -I)    ->  tools/rig/mesh-rigs/simple/<species>-tripo.json
  ->  build.py (headless Blender)       ->  assets/models/<species>/tripo-hand/<species>.blend
  ->  pnpm rig-export <species>         ->  <species>.rig.glb + <species>.rig.json
  ->  pnpm body-module <species>        ->  packages/core/src/models/bodies/<species>.ts + <species>-uvs.ts + body-heights.ts
```

## Run

```bash
pnpm hand-chain <species>            # the four steps above
pnpm hand-chain <species> --build    # the four steps, then pnpm build
pnpm hand-chain --all --check        # each chain on a copy, compared with HEAD
```

`tools/rig/hand-chain.sh` stops at the first fault and prints the tail of its log. The logs and the
side files of the build (`build.log`, `band-near.json`) go into `scratch/hand/<species>/`, which
git ignores. At the end, the script prints the head height and the seat height of the body.
Blender comes from the variable `BLENDER`, or from the path. The script stops below Blender 5.2.
It pins numpy (`numpy_pin`), and `make_config.py` runs `tools/rig/leg_turns.py` with its own
Python, so both use that numpy. `versions.log` of the log folder gives the versions of Blender,
Python, and numpy.

`--check` copies the tracked files of `tools/`, `packages/`, and `assets/models/` into
`scratch/chain-check/tree/`, and runs the four steps there. It writes no tracked file. It prints
`same` or `DIFF` for each output against `HEAD`: the rig config, the rig file, its summary, the
body module, and the band faces. It does not compare the `.blend`. The exit code is 1 on a
difference or a fault.

A body that no chain rebuilt after the move of the rig tools (`24a37cd34`) shows `DIFF` for the
rig file, its summary, and the body module. The cause is only the `generator` text of the GLB
file, which names the old path of `export_rig.py`, and the hash of the file. The mesh data is the
same. The next rebuild of the body ends this difference.

## Files of a chain

| File | Job |
|---|---|
| `params.json` | The values of the body: the point edits, the rings, the rows, the seat, the eyes, and the scale `metersPerUnit` |
| `base-config.json` | The start of the rig config: the body settings, the colors, and the notes |
| `make_config.py` | Maps the joints of the source through the point edits, and writes the rig config |
| `build.py` | Builds the `.blend` from the source FBX file: the point edits, the rings, the armature, the weights, the bind, the eyes, and the facts |
| `redits.py` | The point edits that `make_config.py` and `build.py` share: the table `EDITS` of the edit kinds, the edits of the chain alone, and `map_points = point_map(EDITS)`. It imports the shared edits of `redits_lib.py` |
| `edge_rings.py` | The quad rings of the limbs of the rabbit only |
| `eye-centers.json` | The eye faces of the source, for a body whose params name it in `eyeFaces` |
| `assets/models/<species>/tripo-hand/<species>-bands.json` | Output: the band faces of the paw turns, for a body whose params name it in `bandFade`. The maps tool of the species (`tools/rig/tripo-maps.py <species>` or `tools/<species>-maps.py`) reads it, so run that tool after the chain |

The scripts also import `body_armature.py`, `body_eyes.py`, `bind_edit.py`, and
`band_faces.py` of `tools/rig/blender/`.

## Change a body

1. Edit the chain. A size change is `metersPerUnit` (meters for each unit) in `params.json`: the
   body scales by the ratio of the new value to the old value.
2. Run `pnpm hand-chain <species>`, and check the body in the app.
3. Commit the change of the chain with its outputs, and update the `README.md` of the species.

Do not edit a `.blend` of a chain in Blender, because the next run of the chain writes it again.
A run writes the `.blend` with other bytes each time. The rig file, its summary, the body module,
and the rig config are the same byte for byte for the same chain.

## Shared code

Each `build.py` and `make_config.py` puts its chain folder first on `sys.path`, then this folder
and `tools/rig/blender/`. Thus a file of the chain wins over a shared file with the same name. These
files of this folder are shared:

| File | Job |
|---|---|
| `build_lib.py` | The build steps with one body in two or more chains, with `P`, `CONFIG`, `LOG`, and `log()`. It imports `make_config` and `redits` of the chain that runs. `raise_key()` fits the keys `arm_raise_*` of the entries `raise` of the params: it poses the bind at the turns of an entry, untangles the triangles that the skin turns over (`untangle()`), and writes the move back through the inverse skin |
| `redits_lib.py` | The point edits with one body in two or more chains, for example `paw()`, `eyes_by_part()`, `eyes_by_side()`, and `smile()`, and `point_map()`, which makes the `map_points()` of a chain. Each `redits.py` imports the names that it and its callers read |
| `make_config_lib.py` | The steps of `make_config.py` with one body in two or more chains: the source joints, the mapped joints, the mapped boxes, the tail bind, the call of `tools/rig/leg_turns.py`, and the write of the config. Each `make_config.py` keeps `SOURCE`, `ROLLS`, and the keys of its own config |
| `rings.py` | The edge loops and the quad bands around a limb |
| `tail.py` | The tail tube of the badger, the bear, the beaver, the cat, the fox, the mouse, and the panda. The fox gives its own tip vertex and tube mask to `middle_line()` |

A `raise` entry can have two more keys. With `bone` (`forearm` or `hand`), the key takes its
weight from the turn of that bone (`BodyRaise.bone`): `turn` is the turn of the forearm from the
upper arm, or of the paw from the forearm, and `pose` gives the turns of all posed bones, with the
upper arm. `region` names the roots of the bone names of the side whose weight lets a vertex move,
for example `["hand", "fingers"]` for a key of the paw alone. With no `region`, the step uses
`ARM_ROOTS`: the clavicle and all bones of the arm.

Five more keys of a `raise` entry are optional, and each one is off when the entry does not give
it:

| Key | Job |
|---|---|
| `stack` | True: the fit starts from the skin with the keys before it of the same side at their weights at its turn, because the app adds the shapes. A key of a bone compares the upper arm of its `pose` with a key of the upper arm |
| `clipShare`, `clipLow` | The move limit of a vertex goes from `clipLow` (units, 0 when not given) at no share of the region to `clip` at the share `clipShare` and more, so that the move fades out toward the other side |
| `minMove` | Drops each move of the pose up to that length (units), so that the key holds fewer vertices and the mesh stays in its budget |
| `keep` | `{share, passes: [grow, plain], clip}`: before the untangle, each vertex of the region moves out from the arm line of the side (the upper arm and the forearm) until it keeps `share` of its bind distance (`keep_volume()`). For a skin that collapses with no triangle turned over, such as the inner elbow of the rabbit at its rest grip |

The hippo chain has one more step, `mesh_edits()` of `hippo/build.py`: the edge edits of
`meshEdits` of the params. It runs after the weights and before the lids and the shape keys, so
each vertex that stays keeps its weights and its bind place, and the keys fit on the new faces.
With the step before the weights, the bone heat of the new faces moved the bind of the hippo
armpit by up to 1.3 cm at vertices that stay. An entry names an edge by the places
of its two vertices in the axes of Blender (`at`, each within `tol`, 1e-4 units by default), or
by the vertex ids at the step (`ids`). Places stay valid when an earlier step changes the ids.

| Kind | Job |
|---|---|
| `flip` | The edge between two triangles becomes the other diagonal of their quad. The edge can also be the diagonal on which the export divides a quad (its first and third corner): the quad then becomes two triangles on its other diagonal. The triangle count stays |
| `collapse` | The second vertex goes into the first vertex, which keeps its place and its UV. The two faces of the edge lose one corner, so the mesh has two triangles less |

No vertex moves. The step stops on an edge on a seam of the UV map or on an open loop, on a new
triangle that turns more than `maxTurn` degrees (30) from the face that it replaces, and on an
edit whose smallest new corner is below `minCorner` degrees (15) and below the smallest corner of
the faces that it replaces. The build log gives the smallest corner before and after each edit.
A fold count is a property of the triangles: a crushed or thin triangle of the bind, with corners
of different weights, turns over in a pose. Find such faces with `pnpm fold-probe --faces`, and
measure the folds after each edit.

Each `build.py` imports from `build_lib.py` only the steps that it runs. When a step has more than
one body, `build_lib.py` holds the body of the largest group of chains. A named variant or a
keyword argument with a default gives the body of another group, for example `sphere_lids()`,
`corner_lid_frames()`, `lids(body, far_rows=False)`, `ball_eyes(body, verts=(80, 100))`, and
`exact_rows(..., skip_parts=...)`. Each other chain keeps its own body in its `build.py`, for
example `point_edits()`. A shared function of `build_lib.py` calls only functions of
`build_lib.py` that each chain of its group imports. When a shared step calls a step that differs
between the chains of its group, it takes that step as an argument: `lower_lids()` and
`round_lids()` take `lid_frames()`, `line_tail_rows()` takes `tail_line()`, and `subdivide()`
and `turn_paws()` take `limb_loops()`. A chain binds its own box of the limb rings to
`limb_loops()` with `functools.partial()`. A small value that differs between chains comes from
`params.json`, for example `smallPart` (the vertex count below which a loose part is small) and
`ballVerts`. Fix a shared step once, and run `pnpm hand-chain --all --check`: the check shows
each chain that the fix changes.

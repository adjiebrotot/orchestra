"""Builds the hand rig of the Tripo penguin in headless Blender, from the FBX of the source, with the
point edits, the rings, the surface, the rig, and the exact weight rows of params.json.

    blender -b --factory-startup --python tools/blender/hand/penguin/build.py -- --out <file.blend>

Each step is a scripted point edit on chosen vertices. assets/models/wolf/README.md gives each
call and value.
"""

import json
import os
import sys
from functools import partial

import bmesh
import bpy
import numpy as np
from mathutils import Vector

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, '..', '..', '..', '..'))
OUT = os.path.join(ROOT, 'scratch', 'hand', os.path.basename(HERE))
os.makedirs(OUT, exist_ok=True)
sys.path.insert(0, os.path.join(ROOT, 'tools', 'blender'))
sys.path.insert(0, os.path.dirname(HERE))
sys.path.insert(0, HERE)
import redits as ce  # noqa: E402
import rings  # noqa: E402
import body_armature as sa  # noqa: E402

import make_config as mc  # noqa: E402
import build_lib  # noqa: E402
from build_lib import (  # noqa: E402
    CONFIG,
    LOG,
    arm_row,
    auto_weights,
    band_uvs,
    bead_eyes,
    belly_key,
    body_points,
    build_rig,
    color_map,
    drop_small,
    ear_rows,
    exact_rows,
    facts,
    leg_rows,
    lid_frames,
    lids,
    log,
    loose_vertices,
    lower_lids,
    map_ball_eyes,
    nose_trim,
    path_tail_rows,
    point_edits,
    region_colors,
    relax,
    remove_balls,
    round_lids,
    subdivide,
    thicken_trunk,
    trim_balls,
    turn_paws,
)

P = mc.P

#: The box of the limb rings of the penguin (limb_loops() of build_lib.py): the arm rings from y
#: 0.50 to 0.80 and behind z 0.03.
limb_loops = partial(build_lib.limb_loops, arm_y=(0.50, 0.80), arm_z=(None, 0.03))


def beak_plane():
    """The mouth plane of the beak rule in the body axes: a point A, and the normal n that points
    up from the lower beak. The plane holds the x axis and the line from A (the mouth corners) to B
    (the tip)."""
    rule = P['beak']
    a, b = np.array(rule['a'], float), np.array(rule['b'], float)
    n = np.array([0.0, b[2] - a[2], -(b[1] - a[1])])
    return a, n / np.linalg.norm(n)


def in_beak_box(p):
    lo, hi = P['beak']['box']
    return all(lo[k] <= p[k] <= hi[k] for k in range(3))


def in_jaw_box(p):
    """The box of the lower beak flood: `jawBox` of the rule, or the beak box."""
    lo, hi = P['beak'].get('jawBox', P['beak']['box'])
    return all(lo[k] <= p[k] <= hi[k] for k in range(3))


def split_beak(body):
    """Splits the closed beak of the source along the mouth plane, so that the jaw opens the lower
    beak (design 5.3, the singer). The plane cuts the faces of the beak box (bisect, no vertex
    moves). The faces split along the cut path from one mouth corner around the tip to the other
    corner, and each corner stays one vertex. The path vertices of the upper part move gap / 2 up
    along the normal, and those of the lower part gap / 2 down. A cap closes each part, with the
    UV of the dark patch capUv of the rule. The vertices of the lower part take the point
    attribute `jaw` 1."""
    rule = P.get('beak')
    if not rule:
        return
    me = body.data
    a, n = beak_plane()
    to_b = lambda p: Vector((p[0], -p[2], p[1]))
    bm = bmesh.new()
    bm.from_mesh(me)
    uv = bm.loops.layers.uv.active
    jaw = bm.verts.layers.float.get('jaw') or bm.verts.layers.float.new('jaw')
    box = [f for f in bm.faces if in_beak_box(rings.body(f.calc_center_median()))]
    verts = {v for f in box for v in f.verts}
    edges = {e for f in box for e in f.edges}
    cut = bmesh.ops.bisect_plane(
        bm, geom=list(verts) + list(edges) + box, dist=1e-7, plane_co=to_b(a), plane_no=to_b(n)
    )
    path = [g for g in cut['geom_cut'] if isinstance(g, bmesh.types.BMEdge)]
    beak_face = lambda f: in_beak_box(rings.body(f.calc_center_median()))
    path = [e for e in path if len(e.link_faces) == 2 and all(beak_face(f) for f in e.link_faces)]
    pset = set(path)
    ends = [
        v
        for v in {v for e in path for v in e.verts}
        if sum(1 for e in v.link_edges if e in pset) == 1
    ]
    # The cut path can have more than one part: keep the part that goes from the outer mouth
    # corners around the tip of the beak (the part of the cut vertex nearest to the corner of the
    # rule).
    corner = np.array(P['beak']['corner'], float)
    json.dump(
        [[rings.body(v.co).tolist() for v in e.verts] for e in path],
        open(os.path.join(OUT, 'beak-cut.json'), 'w'),
    )
    comp, stack = (
        set(),
        [
            min(
                {v for e in path for v in e.verts},
                key=lambda v: np.linalg.norm(rings.body(v.co) - corner),
            )
        ],
    )
    while stack:
        v = stack.pop()
        if v in comp:
            continue
        comp.add(v)
        stack.extend(e.other_vert(v) for e in v.link_edges if e in pset)
    other = []
    for e in path:
        if e.verts[0] not in comp:
            info = [np.round(rings.body(v.co), 4).tolist() for v in e.verts]
            other.append(info)
    path = [e for e in path if e.verts[0] in comp]
    pset = set(path)
    log(
        f'beak split: {len(other)} cut edges of other parts stay joined, z from '
        f'{min(min(p[2] for p in o) for o in other) if other else 0:.4f} to '
        f'{max(max(p[2] for p in o) for o in other) if other else 0:.4f}'
    )
    ends = [v for v in comp if sum(1 for e in v.link_edges if e in pset) == 1]
    if rule.get('loop') and ends:
        raise SystemExit(f'The mouth loop has {len(ends)} ends, not 0.')
    if not rule.get('loop') and len(ends) != 2:
        raise SystemExit(
            f'The mouth path ({len(path)} edges of {len(cut["geom_cut"])} cut items, {len(box)} box faces) has {len(ends)} ends, not 2: '
            f'{[np.round(rings.body(v.co), 4).tolist() for v in ends]}'
        )
    corners = [np.round(rings.body(v.co), 4).tolist() for v in ends]
    bmesh.ops.split_edges(bm, edges=path)
    side = lambda p: float((p - a) @ n)
    on = [
        e
        for e in bm.edges
        if e.is_boundary
        and all(abs(side(rings.body(v.co))) < 1e-6 for v in e.verts)
        and beak_face(e.link_faces[0])
    ]
    parts = {'upper': [], 'lower': []}
    for e in on:
        parts[
            'upper' if side(rings.body(e.link_faces[0].calc_center_median())) > 0 else 'lower'
        ].append(e)
    end_set = set(ends)
    lower_path = set()
    caps = []
    for name, es in parts.items():
        left = set(es)
        start = (
            next(v for v in end_set if any(v in e.verts for e in es)) if end_set else es[0].verts[0]
        )
        chain = [start]
        while left:
            e = next(e for e in left if chain[-1] in e.verts)
            left.discard(e)
            chain.append(e.other_vert(chain[-1]))
        closed = chain[-1] is chain[0]
        if not closed and chain[-1] not in end_set:
            raise SystemExit(f'The {name} mouth path does not end at a mouth corner.')
        shift = (1 if name == 'upper' else -1) * rule['gap'] / 2
        for v in chain[:-1] if closed else chain[1:-1]:
            v.co = v.co + to_b(n) * shift
            if name == 'lower':
                lower_path.add(v)
        cap = bm.faces.new(chain[:-1] if chain[-1] is chain[0] else chain)
        cap.material_index = es[0].link_faces[0].material_index
        cap.smooth = False
        bm.normal_update()
        up = float(
            np.array(
                rings.body(cap.normal) if False else [cap.normal.x, cap.normal.z, -cap.normal.y]
            )
            @ n
        )
        if (up < 0) != (name == 'upper'):
            cap.normal_flip()
        for loop in cap.loops:
            loop[uv].uv = rule['capUv']
        caps.append(cap)
    # The lower part: a flood from the lower path through the vertices of the box below the plane.
    seen, stack = set(lower_path), list(lower_path)
    while stack:
        v = stack.pop()
        for e in v.link_edges:
            w = e.other_vert(v)
            p = rings.body(w.co)
            if w not in seen and w not in end_set and side(p) < 0 and in_jaw_box(p):
                seen.add(w)
                stack.append(w)
    for v in seen:
        v[jaw] = 1.0
    big = [f for f in bm.faces if len(f.verts) > 4]
    bmesh.ops.triangulate(bm, faces=big)
    bm.to_mesh(me)
    bm.free()
    me.update()
    log(
        f'beak split: {len(path)} path edges, corners {corners}, '
        f'{len(parts["upper"])} upper and {len(parts["lower"])} lower edges, {len(seen)} lower beak vertices, '
        f'{len(big)} n-gons triangulated'
    )


def jaw_rows(body, rig):
    """The lower beak (point attribute `jaw`) follows the jaw: {jaw s, head 1 - s}, with
    s = smoothstep(0, ramp) of the place along the jaw bone from its head (the hinge at the mouth
    corners)."""
    rule = P.get('beak')
    if not rule:
        return
    me = body.data
    S = body_points(me)
    flag = np.zeros(len(S))
    me.attributes['jaw'].data.foreach_get('value', flag)
    hb = np.array(rig.data.bones['jaw'].head_local) @ sa.TO_BODY.T
    tb = np.array(rig.data.bones['jaw'].tail_local) @ sa.TO_BODY.T
    d = (tb - hb) / np.linalg.norm(tb - hb)
    # Bone heat gives the jaw a share of the upper beak and the face around the jaw bone. Each
    # vertex out of the lower beak gives its jaw share to the head.
    body.vertex_groups['jaw']  # A KeyError stops the build with no jaw group.
    names = {g.index: g.name for g in body.vertex_groups}
    moved = 0
    for v in me.vertices:
        if flag[v.index] > 0.5:
            continue
        row = {names[g.group]: g.weight for g in v.groups if g.weight > 0}
        if row.get('jaw', 0) > 0:
            row['head'] = row.get('head', 0.0) + row.pop('jaw')
            sa.set_weight_row(body, v.index, row)
            moved += 1
    log(f'jaw rows: {moved} vertices out of the lower beak give their jaw share to the head')
    count = 0
    for i in np.nonzero(flag > 0.5)[0]:
        s = float(ce.smoothstep(rule['ramp'][0], rule['ramp'][1], (S[i] - hb) @ d))
        sa.set_weight_row(
            body, int(i), {k: w for k, w in (('jaw', s), ('head', 1 - s)) if w > 1e-6}
        )
        count += 1
    log(f'jaw rows: {count} vertices')


def main():
    rest = sys.argv[sys.argv.index('--') + 1 :]
    out = os.path.abspath(rest[rest.index('--out') + 1])
    bpy.ops.wm.read_factory_settings(use_empty=True)
    body = sa.import_source(os.path.join(ROOT, CONFIG['source']), CONFIG['weld'])
    body.data.polygons.foreach_set('use_smooth', [False] * len(body.data.polygons))
    log('import', len(body.data.vertices), 'vertices', len(body.data.polygons), 'faces')
    drop_small(body)
    split_beak(body)
    subdivide(body, limb_loops)
    turn_paws(body, limb_loops, keep_ring_a=False)
    point_edits(body)
    trim_balls(body)
    counts = sa.add_surface(body, 'penguin', CONFIG['texture'], eye_fans=False, config=CONFIG)
    log('surface', counts)
    if P.get('noGloss'):
        back = [p.index for p in body.data.polygons if p.material_index == 1]
        for i in back:
            body.data.polygons[i].material_index = 0
        body.data.materials.pop(index=1)
        log(
            'no gloss nose:',
            len(back),
            'nose faces keep the slot fur and the color map; the slot gloss goes',
        )
    domes = remove_balls(body) if P.get('beadEyes') else None
    eyes = map_ball_eyes(body)
    color_map(body, eyes)
    rm = sa.rig_mesh_lib()
    rm['BONES'] = sa.config_bones(rm, CONFIG)
    rig = build_rig(rm)
    gloss = {v for p in body.data.polygons if p.material_index == 1 for v in p.vertices}
    head_ids = sorted(gloss | set(loose_vertices(body.data)) | set(eyes))
    auto_weights(body, rig, set(head_ids))
    exact_rows(body, rig, set(head_ids), arm_row)
    leg_rows(body, rig)
    if P.get('tailRows'):
        path_tail_rows(body, rig)
    jaw_rows(body, rig)
    thicken_trunk(body)
    ear_rows(body)
    if P.get('smooth'):
        region_colors(body)
        relax(body)
    if P.get('noseTrim'):
        nose_trim(body)
    band_uvs(body)
    lower_lids(body, lid_frames)
    round_lids(body, lid_frames)
    lids(body)
    belly_key(body, rig)
    if domes:
        bead_eyes(body, rig, domes)
    if P.get('noseFur'):
        # The nose takes the color map of the source, with its painted nostrils, and the smooth
        # normals of the fur. The flat gloss faces in one dark color showed flat facets and no
        # nostrils. The step comes last, so that the weights and the other steps do not change.
        fur = [p for p in body.data.polygons if p.material_index == 1]
        for p in fur:
            p.material_index = 0
        log(f'nose: {len(fur)} gloss faces go to fur')
    facts(rig)
    body.name, rig.name = 'penguin', 'penguin_rig'
    body.data.name, rig.data.name = 'penguin', 'penguin_rig'
    bpy.data.orphans_purge(do_recursive=True)
    bpy.context.preferences.filepaths.save_version = 0
    bpy.ops.wm.save_as_mainfile(filepath=out)
    with open(os.path.join(OUT, 'build.log'), 'w') as f:
        f.write('\n'.join(LOG) + '\n')
    log('wrote', out)


if __name__ == '__main__':
    main()

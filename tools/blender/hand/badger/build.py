"""Builds the hand rig of the Tripo badger in headless Blender, from the FBX of the source, with the
point edits, the rings, the surface, the rig, and the exact weight rows of params.json.

    blender -b --factory-startup --python tools/blender/hand/badger/build.py -- --out <file.blend>

Each step is a scripted point edit on chosen vertices. assets/models/badger/README.md gives each
call and value.
"""

import os
import sys
from functools import partial

import bpy
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, '..', '..', '..', '..'))
OUT = os.path.join(ROOT, 'scratch', 'hand', os.path.basename(HERE))
os.makedirs(OUT, exist_ok=True)
sys.path.insert(0, os.path.join(ROOT, 'tools', 'blender'))
sys.path.insert(0, os.path.dirname(HERE))
sys.path.insert(0, HERE)
import redits as ce  # noqa: E402
import body_armature as sa  # noqa: E402

import make_config as mc  # noqa: E402
import build_lib  # noqa: E402
from build_lib import (  # noqa: E402
    CONFIG,
    LOG,
    arm_row,
    auto_weights,
    ball_eyes,
    band_uvs,
    belly_key,
    body_points,
    build_rig,
    color_map,
    corner_lid_frames,
    ear_rows,
    exact_rows,
    facts,
    fold_relax,
    line_tail_rows,
    log,
    loose_vertices,
    lower_lids,
    mouth_rim,
    nose_trim,
    part_roots,
    paw_size,
    region_colors,
    relax,
    round_balls,
    seed_rings,
    set_body_points,
    smile,
    sphere_lids,
    subdivide,
    tail_key,
    tail_line,
    thicken_trunk,
    turn_paws,
)

P = mc.P

#: The box of the limb rings of the badger (limb_loops() of build_lib.py): the arm rings from y
#: 0.50 to 0.70, the leg rings in front of z 0.
limb_loops = partial(build_lib.limb_loops, arm_y=(0.50, 0.70), leg_z=0.0)


def point_edits(body):
    me = body.data
    S = body_points(me)
    # The tail of the badger is a part of the body: its points lie behind the haunch.
    tail = tail_mask(S)
    roots = part_roots(me)
    count = np.bincount(roots)
    part = np.where(count[roots] < 100, roots, -1)
    # The edits marked `after` run later in the build (paw_size()), after the automatic weights.
    T = ce.map_points(
        S, dict(P, edits=[e for e in P.get('edits', []) if 'after' not in e]), tail, part=part
    )
    set_body_points(me, T)
    log(
        'point edits',
        [e['kind'] for e in P.get('edits', [])],
        'largest move',
        round(float(np.linalg.norm(T - S, axis=1).max()), 4),
    )
    move = np.linalg.norm(T - S, axis=1)
    eyeball = (part >= 0) & (count[roots] > 80)
    log(
        'point edits: moved',
        int((move > 1e-6).sum()),
        'points;',
        int(((move > 1e-6) & (part >= 0) & ~eyeball).sum()),
        'loose non-ball points; largest skin move',
        round(float(move[part < 0].max()), 4) if len(move) else 0,
        '; largest move below y 0.75',
        round(float(move[(S[:, 1] < 0.75) & ~eyeball].max()), 4),
    )


def fold_faces(S, tris, rule):
    """The triangles of the body with a corner whose app normal (crease 180: the angle-weighted
    mean of the normals of all triangles at its vertex) turns more than rule.angle degrees from
    the normal of the triangle, in the region of the rule: no paw (|x| below rule.pawX) and no foot
    (y above rule.footY)."""
    Pt = S[tris]
    n = np.cross(Pt[:, 1] - Pt[:, 0], Pt[:, 2] - Pt[:, 0])
    n /= np.maximum(np.linalg.norm(n, axis=1), 1e-12)[:, None]
    acc = np.zeros_like(S)
    for k in range(3):
        u = Pt[:, (k + 1) % 3] - Pt[:, k]
        v = Pt[:, (k + 2) % 3] - Pt[:, k]
        c = (u * v).sum(1) / np.maximum(
            np.linalg.norm(u, axis=1) * np.linalg.norm(v, axis=1), 1e-12
        )
        np.add.at(acc, tris[:, k], n * np.arccos(np.clip(c, -1, 1))[:, None])
    acc /= np.maximum(np.linalg.norm(acc, axis=1), 1e-12)[:, None]
    dots = np.stack([(acc[tris[:, k]] * n).sum(1) for k in range(3)], 1)
    mid = Pt.mean(1)
    inside = (np.abs(mid[:, 0]) < rule['pawX']) & (mid[:, 1] > rule['footY'])
    return np.nonzero((dots.min(1) < np.cos(np.radians(rule['angle']))) & inside)[0]


def back_rows(body):
    """Exact rows of the back of each armpit (params backRows): each vertex of a side with |x| from
    x0 to x1, y from y0 to y1, and z at most zMax (body units) moves the share of its upper arm
    and elbow bones onto the clavicle of its side, and keeps its other shares. When the elbow goes
    back, the bone heat arm shares of these trunk vertices pulled the back of the armpit into a
    fold, and the fold showed as a dark slit behind the upper arm."""
    rule = P.get('backRows')
    if not rule:
        return
    me = body.data
    S = body_points(me)
    x0, x1 = rule['x']
    y0, y1 = rule['y']
    names = {g.index: g.name for g in body.vertex_groups}
    count = 0
    for i, p in enumerate(S):
        if not (x0 <= abs(p[0]) <= x1 and y0 <= p[1] <= y1 and p[2] <= rule['zMax']):
            continue
        side = 'L' if p[0] > 0 else 'R'
        row = {}
        moved = 0.0
        for g in me.vertices[i].groups:
            name = names[g.group]
            if name.startswith(('upper_arm', 'elbow')):
                moved += g.weight
            elif g.weight > 0:
                row[name] = row.get(name, 0.0) + g.weight
        row[f'clavicle_{side}'] = row.get(f'clavicle_{side}', 0.0) + moved
        sa.set_weight_row(body, i, row)
        count += 1
    log(f'back rows: {count} vertices')


def tail_mask(S):
    """The vertices of the flat tail, a part of the body: rest z below tailRule.z (behind the
    haunch) and y below tailRule.yMax."""
    rule = P['tailRule']
    return (S[:, 2] < rule['z']) & (S[:, 1] < rule['yMax'])


def tail_rows_body(body, rig):
    """Exact rows of the flat tail along its two bones: {hips 1 - a, tail a (1 - c), tail_tip a c},
    with a = smoothstep(rowRoot) of the distance along the bone tail from its head, and c =
    smoothstep(-bend, bend) of the distance along tail_tip from its head. Each other vertex gives its
    tail weights to the hips, so that the haunch follows the pelvis."""
    rule = P['tailRule']
    me = body.data
    S = body_points(me)
    ids = np.nonzero(tail_mask(S))[0]
    bone = lambda n: (
        np.array(rig.data.bones[n].head_local) @ sa.TO_BODY.T,
        np.array(rig.data.bones[n].tail_local) @ sa.TO_BODY.T,
    )
    th, tt = bone('tail')
    kh, kt = bone('tail_tip')
    a1 = (tt - th) / np.linalg.norm(tt - th)
    a2 = (kt - kh) / np.linalg.norm(kt - kh)
    for i in ids:
        p = S[i]
        a = float(ce.smoothstep(rule['rowRoot'][0], rule['rowRoot'][1], (p - th) @ a1))
        c = float(ce.smoothstep(-rule['bend'], rule['bend'], (p - kh) @ a2))
        row = {'hips': 1 - a, 'tail': a * (1 - c), 'tail_tip': a * c}
        sa.set_weight_row(body, int(i), {n: w for n, w in row.items() if w > 1e-6})
    tube = set(ids.tolist())
    moved = 0
    for v in me.vertices:
        if v.index in tube:
            continue
        row = {body.vertex_groups[g.group].name: g.weight for g in v.groups if g.weight > 0}
        tw = row.pop('tail', 0.0) + row.pop('tail_tip', 0.0)
        if tw > 0:
            row['hips'] = row.get('hips', 0.0) + tw
            sa.set_weight_row(body, v.index, row)
            moved += 1
    log(
        f'tail rows: {len(ids)} tail vertices, y {S[ids, 1].min():.3f} to {S[ids, 1].max():.3f}, '
        f'z {S[ids, 2].min():.3f} to {S[ids, 2].max():.3f}; {moved} other vertices give their tail '
        f'weights to the hips'
    )


def main():
    rest = sys.argv[sys.argv.index('--') + 1 :]
    out = os.path.abspath(rest[rest.index('--out') + 1])
    bpy.ops.wm.read_factory_settings(use_empty=True)
    body = sa.import_source(os.path.join(ROOT, CONFIG['source']), CONFIG['weld'])
    body.data.polygons.foreach_set('use_smooth', [False] * len(body.data.polygons))
    log('import', len(body.data.vertices), 'vertices', len(body.data.polygons), 'faces')
    subdivide(body, limb_loops)
    seed_rings(body)
    fold_relax(body, fold_faces)
    turn_paws(body, limb_loops, keep_ring_a=False)
    point_edits(body)
    counts = sa.add_surface(body, 'badger', CONFIG['texture'], eye_fans=False, config=CONFIG)
    log('surface', counts)
    eyes = ball_eyes(body, verts=P.get('eyeVerts', [80, 100]), fuse=True)
    round_balls(body, eyes)
    color_map(body, eyes)
    rm = sa.rig_mesh_lib()
    rm['BONES'] = sa.config_bones(rm, CONFIG)
    rig = build_rig(rm)
    gloss = {v for p in body.data.polygons if p.material_index == 1 for v in p.vertices}
    head_ids = sorted(gloss | set(loose_vertices(body.data)) | set(eyes))
    auto_weights(body, rig, set(head_ids))
    paw_size(body)
    exact_rows(body, rig, set(head_ids), arm_row)
    back_rows(body)
    if P.get('tailRows'):
        line_tail_rows(body, rig, tail_line)
    if 'tailRule' in P:
        tail_rows_body(body, rig)
    thicken_trunk(body)
    if 'tailLay' in P:
        line_tail_rows(body, rig, tail_line)
    ear_rows(body)
    smile(body)
    if P.get('smooth'):
        region_colors(body)
        relax(body)
    nose_trim(body)
    band_uvs(body)
    lower_lids(body, corner_lid_frames)
    sphere_lids(body)
    mouth_rim(body)
    belly_key(body, rig)
    if 'tailLay' in P:
        tail_key(body, rig, tail_line)
    if P.get('noseFur'):
        # The nose takes the color map of the source, with its painted nostrils, and the smooth
        # normals of the fur. The flat gloss faces in one dark color showed flat facets and no
        # nostrils. The step comes last, so that the weights and the other steps do not change.
        fur = [p for p in body.data.polygons if p.material_index == 1]
        for p in fur:
            p.material_index = 0
        log(f'nose: {len(fur)} gloss faces go to fur')
        if 'headShift' in P:
            # The nose now counts in the head box of `pnpm body-module`, which moves the head
            # center of the holds forward. The shift keeps the head center of the gloss nose, so
            # that no hold moves.
            rig['headShift'] = P['headShift']
            log('head shift', P['headShift'])
    facts(rig)
    body.name, rig.name = 'badger', 'badger_rig'
    body.data.name, rig.data.name = 'badger', 'badger_rig'
    bpy.data.orphans_purge(do_recursive=True)
    bpy.context.preferences.filepaths.save_version = 0
    bpy.ops.wm.save_as_mainfile(filepath=out)
    with open(os.path.join(OUT, 'build.log'), 'w') as f:
        f.write('\n'.join(LOG) + '\n')
    log('wrote', out)


if __name__ == '__main__':
    main()

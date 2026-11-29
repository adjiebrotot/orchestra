"""Builds the hand rig of the new Tripo rabbit in headless Blender, from the FBX of the source, with the
point edits, the rings, the surface, the rig, and the exact weight rows of params.json.

    blender -b --factory-startup --python tools/blender/hand/rabbit/build.py -- --out <file.blend>

Each step is a scripted point edit on chosen vertices. assets/models/rabbit/README.md gives each
call and value.
"""

import os
import sys
from functools import partial

import bmesh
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
import rings  # noqa: E402
from edge_rings import edge_rings  # noqa: E402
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
    blend_share,
    body_points,
    bone_tail_rows,
    build_rig,
    color_map,
    corner_lid_frames,
    ear_rows,
    facts,
    log,
    loose_vertices,
    lower_lids,
    nose_trim,
    part_roots,
    region_colors,
    relax,
    set_body_points,
    smile,
    sphere_lids,
    tail_vertices,
    thicken_trunk,
    turn_paws,
)

P = mc.P

#: The box of the limb rings of the rabbit (limb_loops() of build_lib.py): the arm rings from y
#: 0.45 to 0.60.
limb_loops = partial(build_lib.limb_loops, arm_y=(0.45, 0.60))


def turn_source(body):
    """Turns the whole source rigidly about the up axis of the body by `sourceTurn.angle` degrees
    (+x toward +z), then moves it along x by `sourceTurn.shift` units, so that the two sides are
    mirror images: the FBX faces 2.1 degrees to its right. No form changes."""
    rule = P.get('sourceTurn')
    if not rule:
        return
    me = body.data
    S = body_points(me)
    a = np.radians(rule['angle'])
    T = S.copy()
    T[:, 0] = np.cos(a) * S[:, 0] + np.sin(a) * S[:, 2] + rule['shift']
    T[:, 2] = -np.sin(a) * S[:, 0] + np.cos(a) * S[:, 2]
    set_body_points(me, T)
    log(f'source turn {rule["angle"]} deg, shift {rule["shift"]}')


def point_edits(body):
    me = body.data
    S = body_points(me)
    tail = np.zeros(len(S), bool)
    tail[tail_vertices(me)] = True
    roots = part_roots(me)
    count = np.bincount(roots)
    part = np.where(count[roots] < 100, roots, -1)
    T = ce.map_points(S, P, tail, part=part)
    set_body_points(me, T)
    log(
        'point edits',
        [e['kind'] for e in P.get('edits', [])],
        'largest move',
        round(float(np.linalg.norm(T - S, axis=1).max()), 4),
    )


def subdivide(body):
    """Edge ring Subdivide of the clean quad bands of params rings: arms by x, legs by y. A band
    is a closed strip of quads around the limb (edge_rings()), with its mean ends at the
    given places (each within 0.004). Its end loops can have poles."""
    me = body.data
    for kind in ('arm', 'leg'):
        for sign in (1.0, -1.0):
            for a, b, cuts, *only in P['rings'][kind]:
                if only and only[0] != ('L' if sign > 0 else 'R'):
                    continue
                bm = bmesh.new()
                bm.from_mesh(me)
                S_ = np.array([rings.body(v.co) for v in bm.verts])
                if kind == 'arm':
                    inside = (sign * S_[:, 0] > 0.06) & (S_[:, 1] > 0.45) & (S_[:, 1] < 0.60)
                    axis = (sign, 0, 0)
                else:
                    inside = (
                        (sign * S_[:, 0] > 0.0)
                        & (S_[:, 1] < 0.30)
                        & (S_[:, 1] > 0.03)
                        & (S_[:, 2] > -0.06)
                    )
                    axis = (0, 1, 0)
                found = edge_rings(bm, inside, axis)
                best = min(found, key=lambda r: abs(r[0] - a) + abs(r[1] - b))
                if abs(best[0] - a) > 0.004 or abs(best[1] - b) > 0.004:
                    raise SystemExit(
                        f'No clean ring at {a} to {b} of the {kind} ({sign}): {best[0]:.4f} to {best[1]:.4f}'
                    )
                ring = best[2]
                bmesh.ops.subdivide_edges(bm, edges=ring, cuts=cuts, use_grid_fill=True)
                bm.to_mesh(me)
                bm.free()
                log(
                    f'{kind} {"L" if sign > 0 else "R"}: band {a} to {b}, {len(ring)} edges, {cuts} cuts'
                )
    me.update()


def exact_rows(body, rig, head_ids):
    """The exact rows of the arms and the paws, and {head 1} for the loose parts and the gloss
    nose. An arm vertex is a vertex of a side with |x| from rows.start (x of the source, mapped
    back through the edit armStretch), y below the shoulder joint plus 0.07, and a
    distance below rows.reach from the line of the rest arm (from the head of upper_arm to the
    head of hand). Its place is its x on the upper arm and the forearm, and the wrist place plus
    its distance d along the rest forearm axis past the head of hand on the paw.

    - Arm: {clavicle c, elbow e, the roll segments of the part the rest}, with c and e linear
      between the control rows (rows.control: x, clavicle, elbow helper).
    - Wrist: the bend share b of the paw (half the wrist helper, plus the paw bones) grows in
      rows.wrist.count equal steps, one in each band of rows.wrist.band from d = rows.wrist.start
      (the cat and the bear of round 12: one short step takes the whole bend and folds the palm).
      A row with b of 0.5 or less is {wrist 2b, the forearm row the rest}; above 0.5 it is
      {wrist 2 (1 - b), hand 2b - 1}.
    - Knuckles: from d = rows.knuckle.start past the head of fingers, the hand share of each row
      splits into hand and fingers by the fingers share f, which grows in rows.knuckle.count steps
      of rows.knuckle.band."""
    R = P['rows']
    me = body.data
    S = body_points(me)
    count = {'arm': 0, 'wrist': 0, 'paw': 0}
    W, K = R['wrist'], R['knuckle']
    for side, sign in (('L', 1.0), ('R', -1.0)):
        bone = lambda n: np.array(rig.data.bones[f'{n}_{side}'].head_local) @ sa.TO_BODY.T
        ua, fh, hh, gh = bone('upper_arm'), bone('forearm'), bone('hand'), bone('fingers')
        axis = (hh - fh) / np.linalg.norm(hh - fh)
        line = (hh - ua) / np.linalg.norm(hh - ua)
        elbow_x, wrist_x = sign * fh[0], sign * hh[0]
        knuckle_d = (gh - hh) @ axis
        Rx = dict(
            R,
            shoulder=sign * ua[0],
            elbow=elbow_x,
            wrist=wrist_x,
            control=[[x, c, e, 0.0] for x, c, e in R['control']],
        )
        for i, p in enumerate(S):
            if i in head_ids or ce.arm_source_x(sign * p[0], P) < R['start'] or p[1] > ua[1] + 0.07:
                continue
            v = p - ua
            if np.linalg.norm(v - (v @ line) * line) > R['reach']:
                continue
            d = (p - hh) @ axis
            x = sign * p[0]
            base = arm_row(min(x, wrist_x - 1e-4), Rx)
            b = blend_share(d, W['start'], W['band'], W['count'])
            if b <= 0:
                row, kind = base, 'arm'
            elif b <= 0.5:
                row = {n: w * (1 - 2 * b) for n, w in base.items()}
                row['wrist'] = row.get('wrist', 0.0) + 2 * b
                kind = 'wrist'
            else:
                row, kind = {'wrist': 2 * (1 - b), 'hand': 2 * b - 1}, 'paw'
            f = blend_share(d - knuckle_d, K['start'], K['band'], K['count'])
            if f > 0 and 'hand' in row:
                h = row.pop('hand')
                row['hand'] = h * (1 - f)
                row['fingers'] = h * f
            row = {n: w for n, w in row.items() if w > 1e-6}
            sa.set_weight_row(body, i, {f'{n}_{side}': w for n, w in row.items()})
            count[kind] += 1
    for i in head_ids:
        sa.set_weight_row(body, i, {'head': 1.0})
    log('exact rows:', count, 'head rows', len(head_ids))


def main():
    rest = sys.argv[sys.argv.index('--') + 1 :]
    out = os.path.abspath(rest[rest.index('--out') + 1])
    bpy.ops.wm.read_factory_settings(use_empty=True)
    body = sa.import_source(os.path.join(ROOT, CONFIG['source']), CONFIG['weld'])
    body.data.polygons.foreach_set('use_smooth', [False] * len(body.data.polygons))
    log('import', len(body.data.vertices), 'vertices', len(body.data.polygons), 'faces')
    turn_source(body)
    subdivide(body)
    turn_paws(body, limb_loops, keep_ring_a=False)
    point_edits(body)
    counts = sa.add_surface(body, 'rabbit', CONFIG['texture'], eye_fans=False, config=CONFIG)
    log('surface', counts)
    eyes = ball_eyes(body, verts=(30, 80))
    color_map(body, eyes)
    rm = sa.rig_mesh_lib()
    rm['BONES'] = sa.config_bones(rm, CONFIG)
    rig = build_rig(rm)

    gloss = {v for p in body.data.polygons if p.material_index == 1 for v in p.vertices}
    head_ids = sorted(gloss | set(loose_vertices(body.data)) | set(eyes))
    auto_weights(body, rig, set(head_ids))
    exact_rows(body, rig, set(head_ids))
    if P.get('tailRows'):
        bone_tail_rows(body, rig)
    thicken_trunk(body)
    ear_rows(body)
    smile(body)
    if P.get('smooth'):
        region_colors(body)
        relax(body)
    nose_trim(body)
    band_uvs(body)
    lower_lids(body, corner_lid_frames)
    sphere_lids(body)
    belly_key(body, rig)

    facts(rig)
    body.name, rig.name = 'rabbit', 'rabbit_rig'
    body.data.name, rig.data.name = 'rabbit', 'rabbit_rig'
    bpy.data.orphans_purge(do_recursive=True)
    bpy.context.preferences.filepaths.save_version = 0
    bpy.ops.wm.save_as_mainfile(filepath=out)
    with open(os.path.join(OUT, 'build.log'), 'w') as f:
        f.write('\n'.join(LOG) + '\n')
    log('wrote', out)


if __name__ == '__main__':
    main()

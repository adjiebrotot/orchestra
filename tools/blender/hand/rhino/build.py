"""Builds the hand rig of the Tripo rhino in headless Blender, from the FBX of the source, with the
point edits, the rings, the surface, the rig, and the exact weight rows of params.json.

    blender -b --factory-startup --python tools/blender/hand/rhino/build.py -- --out <file.blend>

Each step is a scripted point edit on chosen vertices. assets/models/rhino/README.md gives each
call and value of the rhino, and assets/models/wolf/README.md the origin of each step.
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
    band_uvs,
    bead_eyes,
    belly_key,
    blend_share,
    body_points,
    bone_tail_rows,
    build_rig,
    color_map,
    drop_small,
    ear_rows,
    facts,
    lid_frames,
    lids,
    log,
    loose_vertices,
    lower_lids,
    map_ball_eyes,
    nose_trim,
    point_edits,
    region_colors,
    relax,
    remove_balls,
    round_lids,
    subdivide,
    thicken_trunk,
    trim_balls,
    turn_paws,
    weights_of,
)

P = mc.P

#: The box of the limb rings of the rhino (limb_loops() of build_lib.py): the arm rings past x
#: 0.10 and from y 0.48 to 0.76.
limb_loops = partial(build_lib.limb_loops, arm_x=0.10, arm_y=(0.48, 0.76))


def exact_rows(body, rig, head_ids):
    """The exact rows of the arms and the paws, and {head 1} for the loose parts and the gloss
    nose. An arm vertex is a vertex of a side with |x| from rows.start, y below the shoulder joint plus 0.07, and a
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
    # The round belly bulges out under each arm root: a vertex that the automatic weights give
    # mostly to the head, the ears, the neck, or the trunk takes no arm row.
    headish = (
        weights_of(body, {'head', 'ear_L', 'ear_R', 'neck', 'chest', 'spine1', 'spine', 'hips'})
        > 0.5
    )
    count['ear'] = 0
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
            if i in head_ids or sign * p[0] < R['start'] or p[1] > ua[1] + 0.07:
                continue
            if headish[i]:
                count['ear'] += 1
                continue
            v = p - ua
            reach = R['reach']
            if 'reachByX' in R:
                tab = np.array(R['reachByX'])
                reach = float(
                    np.interp(float(ce.arm_source_x(sign * p[0], P)), tab[:, 0], tab[:, 1])
                )
            if np.linalg.norm(v - (v @ line) * line) > reach:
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


def face_rows(body):
    """Face rows (faceRows of the params), after the ear rows: each vertex in a box of
    faceRows.boxes (y above y0 and z above z0, in the units of the source) with a head and ear share
    of at least faceRows.share keeps its ear shares above y faceRows.earFloor and gives each other
    share to head. Bone heat gave the muzzle, the horns, and the cheeks shares of the ears and the
    neck, because the long muzzle lies as far from the head bone as from the ear bones, so the
    muzzle moved with the ears, and body-module found no muzzle vertex with the row head 1 (the tip
    of the nose and the mouth)."""
    rule = P.get('faceRows')
    if not rule:
        return
    me = body.data
    S = body_points(me)
    names = {g.index: g.name for g in body.vertex_groups}
    keep = set(loose_vertices(me))
    count = 0
    for v in me.vertices:
        p = S[v.index]
        if v.index in keep or not any(p[1] > y0 and p[2] > z0 for y0, z0 in rule['boxes']):
            continue
        row = {names[g.group]: g.weight for g in v.groups if g.weight > 0}
        ears = ('ear_L', 'ear_R') if p[1] >= rule['earFloor'] else ()
        share = sum(w for k, w in row.items() if k in ('head', 'ear_L', 'ear_R'))
        if share < rule['share'] or set(row) <= {'head', *ears}:
            continue
        new = {k: w for k, w in row.items() if k in ears}
        new['head'] = sum(w for k, w in row.items() if k not in new)
        sa.set_weight_row(body, v.index, new)
        count += 1
    log(f'face rows: {count} vertices in the boxes {rule["boxes"]}')


def main():
    rest = sys.argv[sys.argv.index('--') + 1 :]
    out = os.path.abspath(rest[rest.index('--out') + 1])
    bpy.ops.wm.read_factory_settings(use_empty=True)
    body = sa.import_source(os.path.join(ROOT, CONFIG['source']), CONFIG['weld'])
    body.data.polygons.foreach_set('use_smooth', [False] * len(body.data.polygons))
    log('import', len(body.data.vertices), 'vertices', len(body.data.polygons), 'faces')
    drop_small(body)
    subdivide(body, limb_loops, poles=True)
    turn_paws(body, limb_loops)
    point_edits(body)
    trim_balls(body)
    counts = sa.add_surface(body, 'rhino', CONFIG['texture'], eye_fans=False, config=CONFIG)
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
    exact_rows(body, rig, set(head_ids))
    if P.get('tailRows'):
        bone_tail_rows(body, rig)
    thicken_trunk(body)
    ear_rows(body)
    face_rows(body)
    if P.get('smooth'):
        region_colors(body)
        relax(body)
    if P.get('noseTrim'):
        nose_trim(body)
    band_uvs(body)
    lower_lids(body, lid_frames)
    round_lids(body, lid_frames)
    lids(body, eyes_in_head=True)
    belly_key(body, rig)
    if domes:
        bead_eyes(body, rig, domes)
    facts(rig)
    body.name, rig.name = 'rhino', 'rhino_rig'
    body.data.name, rig.data.name = 'rhino', 'rhino_rig'
    bpy.data.orphans_purge(do_recursive=True)
    bpy.context.preferences.filepaths.save_version = 0
    bpy.ops.wm.save_as_mainfile(filepath=out)
    with open(os.path.join(OUT, 'build.log'), 'w') as f:
        f.write('\n'.join(LOG) + '\n')
    log('wrote', out)


if __name__ == '__main__':
    main()

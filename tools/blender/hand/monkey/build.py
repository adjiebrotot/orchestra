"""Builds the hand rig of the Tripo monkey in headless Blender, from the FBX of the source, with the
point edits, the rings, the surface, the rig, and the exact weight rows of params.json.

    blender -b --factory-startup --python tools/blender/hand/monkey/build.py -- --out <file.blend>

Each step is a scripted point edit on chosen vertices. assets/models/wolf/README.md gives each
call and value.
"""

import os
import sys

import bpy
import numpy as np
from mathutils import Matrix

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
    build_rig,
    color_map,
    drop_small,
    ear_rows,
    facts,
    fold_relax,
    leg_rows,
    lid_frames,
    lids,
    limb_loops,
    log,
    loose_vertices,
    lower_lids,
    nose_trim,
    part_roots,
    point_edits,
    region_colors,
    relax,
    remove_balls,
    round_lids,
    subdivide,
    tail_vertices,
    thicken_trunk,
    trim_balls,
    turn_paws,
)

P = mc.P


def fold_faces(S, tris, rule):
    """The triangles of the body with a corner whose app normal (crease 180: the angle-weighted
    mean of the normals of all triangles at its vertex) turns more than rule.angle degrees from
    the normal of the triangle, in the region of the rule: no paw (|x| below rule.pawX), no foot
    (y above rule.footY), and no head or neck (y below rule.headY, when the rule gives it)."""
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
    inside &= mid[:, 1] < rule.get('headY', np.inf)
    return np.nonzero((dots.min(1) < np.cos(np.radians(rule['angle']))) & inside)[0]


def own_eyes(body):
    """Gives the faces of the two eyeballs (the loose parts of 30 to 99 vertices in the eye box)
    the face attribute `eye`. The color map paints a full eye on each eyeball, so the faces keep
    their colors."""
    me = body.data
    S = body_points(me)
    roots = part_roots(me)
    count = np.bincount(roots)
    lo, hi = np.array(CONFIG['colors']['eyeBox'][0]), np.array(CONFIG['colors']['eyeBox'][1])
    eyes = set()
    for r in np.unique(roots):
        ids = np.nonzero(roots == r)[0]
        q = S[ids] * [np.sign(S[ids, 0].mean()) or 1, 1, 1]
        if 30 < len(ids) < 100 and np.all(q.min(0) > lo - 0.005) and np.all(q.max(0) < hi + 0.005):
            eyes |= set(ids.tolist())
    faces = [p.index for p in me.polygons if all(v in eyes for v in p.vertices)]
    attr = me.attributes.get('eye') or me.attributes.new('eye', 'BOOLEAN', 'FACE')
    flags = np.zeros(len(me.polygons), bool)
    flags[faces] = True
    attr.data.foreach_set('value', flags)
    for p in me.polygons:
        if flags[p.index]:
            p.material_index = 0
    log('own eyes:', len(faces), 'faces,', len(eyes), 'vertices')
    return sorted(eyes)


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
            v = p - ua
            reach = R['reach'] if sign * p[0] < wrist_x else R.get('handReach', R['reach'])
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


def tail_rows(body, rig):
    """Exact rows of the tail along its own length: with g the length of the shortest edge path
    over the tail from the tail root (the tail vertices next to a body vertex), and g_tip the g of
    the tail vertex nearest to the head of tail_tip, each tail vertex takes
    {hips 1 - a, tail a (1 - c), tail_tip a c}, with a = smoothstep(rowRoot) of g and
    c = smoothstep(-bend, bend) of g - g_tip. A share by the place along the straight bone gave the
    top of the curl, which lies behind the head of the bone, the row hips 1, so the curl bent."""
    import heapq

    rule = P['tailRows']
    me = body.data
    S = body_points(me)
    ids = tail_vertices(me)
    inside = set(ids)
    nbr = {i: [] for i in ids}
    root = set()
    for e in me.edges:
        a, b = e.vertices
        if a in inside and b in inside:
            w = float(np.linalg.norm(S[a] - S[b]))
            nbr[a].append((b, w))
            nbr[b].append((a, w))
        elif a in inside:
            root.add(a)
        elif b in inside:
            root.add(b)
    g = {i: np.inf for i in ids}
    heap = [(0.0, i) for i in root]
    for i in root:
        g[i] = 0.0
    while heap:
        d, i = heapq.heappop(heap)
        if d > g[i]:
            continue
        for j, w in nbr[i]:
            if d + w < g[j]:
                g[j] = d + w
                heapq.heappush(heap, (d + w, j))
    kh = np.array(rig.data.bones['tail_tip'].head_local) @ sa.TO_BODY.T
    near = min(ids, key=lambda i: np.linalg.norm(S[i] - kh))
    g_tip = g[near]
    for i in ids:
        a = float(ce.smoothstep(rule['rowRoot'][0], rule['rowRoot'][1], g[i]))
        c = (
            float(ce.smoothstep(-rule['bend'], rule['bend'], g[i] - g_tip))
            if rule.get('tip', True)
            else 0.0
        )
        row = {'hips': 1 - a, 'tail': a * (1 - c), 'tail_tip': a * c}
        sa.set_weight_row(body, i, {n: w for n, w in row.items() if w > 1e-6})
    log(
        f'tail rows: {len(ids)} vertices, {len(root)} root vertices, tip at g {g_tip:.4f}, '
        f'longest g {max(g.values()):.4f}'
    )


def main():
    rest = sys.argv[sys.argv.index('--') + 1 :]
    out = os.path.abspath(rest[rest.index('--out') + 1])
    bpy.ops.wm.read_factory_settings(use_empty=True)
    body = sa.import_source(os.path.join(ROOT, CONFIG['source']), CONFIG['weld'])
    body.data.polygons.foreach_set('use_smooth', [False] * len(body.data.polygons))
    log('import', len(body.data.vertices), 'vertices', len(body.data.polygons), 'faces')
    drop_small(body)
    subdivide(body, limb_loops)
    fold_relax(body, fold_faces)
    turn_paws(body, limb_loops)
    point_edits(body)
    trim_balls(body)
    counts = sa.add_surface(body, 'monkey', CONFIG['texture'], eye_fans=False, config=CONFIG)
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
    eyes = own_eyes(body)
    color_map(body, eyes)
    rm = sa.rig_mesh_lib()
    rm['BONES'] = sa.config_bones(rm, CONFIG)
    rig = build_rig(rm)
    gloss = {v for p in body.data.polygons if p.material_index == 1 for v in p.vertices}
    head_ids = sorted(gloss | set(loose_vertices(body.data)) | set(eyes))
    auto_weights(body, rig, set(head_ids))
    exact_rows(body, rig, set(head_ids))
    leg_rows(body, rig)
    if P.get('tailRows'):
        tail_rows(body, rig)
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
    body.name, rig.name = 'monkey', 'monkey_rig'
    body.data.name, rig.data.name = 'monkey', 'monkey_rig'
    bpy.data.orphans_purge(do_recursive=True)
    bpy.context.preferences.filepaths.save_version = 0
    bpy.ops.wm.save_as_mainfile(filepath=out)
    with open(os.path.join(OUT, 'build.log'), 'w') as f:
        f.write('\n'.join(LOG) + '\n')
    log('wrote', out)


if __name__ == '__main__':
    main()

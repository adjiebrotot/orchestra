"""Builds the hand rig of the Tripo wolf in headless Blender, from the FBX of the source, with the
point edits, the rings, the surface, the rig, and the exact weight rows of params.json.

    blender -b --factory-startup --python tools/blender/hand/dog/build.py -- --out <file.blend>

Each step is a scripted point edit on chosen vertices. assets/models/wolf/README.md gives each
call and value.
"""

import os
import sys

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector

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
    color_map,
    drop_small,
    ear_rows,
    facts,
    lid_frames,
    lids,
    limb_loops,
    log,
    loose_vertices,
    lower_lids,
    nose_trim,
    own_eyes,
    point_edits,
    region_colors,
    relax,
    remove_balls,
    round_lids,
    set_body_points,
    tail_vertices,
    thicken_trunk,
    trim_balls,
    weights_of,
)

P = mc.P


def subdivide(body):
    """Edge ring Subdivide of the clean quad bands of params rings: arms by x, legs by y. A band
    is the band between two closed loops, at the given places (each within 0.004)."""
    me = body.data
    for kind in ('arm', 'leg'):
        for sign in (1.0, -1.0):
            for a, b, cuts in P['rings'][kind]:
                bm = bmesh.new()
                bm.from_mesh(me)
                loops = limb_loops(bm, kind, sign)
                la = min(loops, key=lambda r: abs(r[0] - a))
                lb = min(loops, key=lambda r: abs(r[0] - b))
                if abs(la[0] - a) <= 0.004 and abs(lb[0] - b) <= 0.004:
                    ring = rings.band_ring(bm, la[1], lb[1])
                else:
                    # One end of the band is no closed loop (it holds poles): the band next to the
                    # closed loop at the other end.
                    a_ok = abs(la[0] - a) <= 0.004
                    start, end = (la, b) if a_ok else (lb, a)
                    if not a_ok and abs(lb[0] - b) > 0.004:
                        raise SystemExit(
                            f'No loops at {a}, {b} of the {kind} ({sign}): {la[0]}, {lb[0]}'
                        )
                    axis = (sign, 0, 0) if kind == 'arm' else (0, 1, 0)
                    d = np.sign(end - start[0])
                    got = rings.band_next(bm, start[1], axis, d)
                    if got is None or abs(got[1] - end) > 0.004:
                        raise SystemExit(
                            f'The band {a} to {b} of the {kind} is no clean quad ring: {got and got[1]}'
                        )
                    ring = got[0]
                if ring is None:
                    raise SystemExit(f'The band {a} to {b} of the {kind} is no clean quad ring.')
                bmesh.ops.subdivide_edges(bm, edges=ring, cuts=cuts, use_grid_fill=True)
                bm.to_mesh(me)
                bm.free()
                log(
                    f'{kind} {"L" if sign > 0 else "R"}: band {a} to {b}, {len(ring)} edges, {cuts} cuts'
                )
    me.update()


def turn_paws(body):
    """Turns each paw rigidly about the rest forearm axis by whole ring steps (pawTurn of the
    params, 45 degrees for the rings of 8 edges): each vertex past the wrist ring at x `turnRing`
    turns, the 8 quads of the band from the ring before it go, and new quads join the two rings
    with the same step offset, with the UVs of the old quads."""
    me = body.data
    for side, sign in (('L', 1.0), ('R', -1.0)):
        k = P.get('pawTurn', {}).get(side, 0)
        if not k:
            continue
        angle = ce.paw_turn_angle(P, side)
        f, axis = ce.paw_axis(P['sourceJoints'], side)
        R = ce.rotation(axis, angle)
        bm = bmesh.new()
        bm.from_mesh(me)
        uv = bm.loops.layers.uv.active
        loops = limb_loops(bm, 'arm', sign)
        a_pos, b_pos = P['turnRings']
        la = min(loops, key=lambda r: abs(r[0] - a_pos))
        lb = min(loops, key=lambda r: abs(r[0] - b_pos))
        assert abs(la[0] - a_pos) < 0.003 and abs(lb[0] - b_pos) < 0.003, (la[0], lb[0])
        bm.verts.ensure_lookup_table()
        A = la[1]
        sb = set(lb[1])
        B = []
        for i in A:
            v = bm.verts[i]
            B.append(
                next(e.other_vert(v).index for e in v.link_edges if e.other_vert(v).index in sb)
            )
        n = len(A)
        old = []
        for i in range(n):
            quad = [
                bm.verts[A[i]],
                bm.verts[A[(i + 1) % n]],
                bm.verts[B[(i + 1) % n]],
                bm.verts[B[i]],
            ]
            face = next(fc for fc in quad[0].link_faces if set(fc.verts) == set(quad))
            order = [v.index for v in face.verts]
            forward = order[(order.index(A[i]) + 1) % 4] == A[(i + 1) % n]
            uvs = {l.vert.index: tuple(l[uv].uv) for l in face.loops}
            old.append((forward, [uvs[q.index] for q in quad]))
            bm.faces.remove(face)
        # The paw: each arm vertex past ring A along the axis, on the side of the paw. Ring A
        # stays: it is slanted, so 2 of its 13 vertices lay past the mean, turned with the paw, and
        # sheared the quads before the ring into a pinched wrist with a stretched texture.
        S = np.array([rings.body(v.co) for v in bm.verts])
        Borig = S[B].copy()
        t_a = float(np.mean((S[A] - f) @ axis))
        r = np.linalg.norm((S - f) - np.outer((S - f) @ axis, axis), axis=1)
        move = (((S - f) @ axis) > t_a + 0.002) & (r < 0.08) & (sign * S[:, 0] > 0.15)
        move[A] = False
        S[move] = (S[move] - f) @ R.T + f
        for i in np.nonzero(move)[0]:
            bm.verts[i].co = Vector((S[i] @ sa.TO_BODY).tolist())
        # The new quads join A[i] to the turned vertex that now lies where B[i] lay before.
        Bold = np.array([R.T @ (S[b] - f) + f for b in B])
        shift = min(
            range(n),
            key=lambda s_: sum(np.linalg.norm(S[B[(i + s_) % n]] - Bold[i]) for i in range(n)),
        )
        fade = P.get('turnFit')
        if fade:
            # The turned ring B takes the form of the ring before the turn: each vertex B[i + shift]
            # moves to the old place of B[i], and the move fades along the paw to 0 at `fade`
            # units past the ring, so that the join has no step. Each moved vertex takes the move
            # of the ring vertex nearest to it by its angle about the axis.
            delta = np.array([Borig[i] - S[B[(i + shift) % n]] for i in range(n)])
            ring = np.array([S[B[(i + shift) % n]] for i in range(n)])
            t_b = float(np.mean((ring - f) @ axis))

            def angle_of(p):
                v = (p - f) - np.outer((p - f) @ axis, axis)
                e1 = np.cross(axis, [0.0, 1.0, 0.0])
                e1 /= np.linalg.norm(e1)
                e2 = np.cross(axis, e1)
                return np.arctan2(v @ e2, v @ e1)

            ring_ang = angle_of(ring)
            ids = np.nonzero(move)[0]
            ang = angle_of(S[ids])
            diff = np.abs((ang[:, None] - ring_ang[None, :] + np.pi) % (2 * np.pi) - np.pi)
            near = diff.argmin(axis=1)
            w = 1 - ce.smoothstep(0.0, fade, (S[ids] - f) @ axis - t_b)
            S[ids] += w[:, None] * delta[near]
            for i in ids:
                bm.verts[i].co = Vector((S[i] @ sa.TO_BODY).tolist())
        band = bm.faces.layers.int.get('band') or bm.faces.layers.int.new('band')
        for i in range(n):
            forward, uvs = old[i]
            quad = [
                bm.verts[A[i]],
                bm.verts[A[(i + 1) % n]],
                bm.verts[B[(i + 1 + shift) % n]],
                bm.verts[B[(i + shift) % n]],
            ]
            vs, uv_list = (quad, uvs) if forward else (quad[::-1], uvs[::-1])
            face = bm.faces.new(vs)
            face[band] = 1 if side == 'L' else 2
            face.smooth = False
            for l, u in zip(face.loops, uv_list):
                l[uv].uv = u
        gap = max(np.linalg.norm(S[B[(i + shift) % n]] - Bold[i]) for i in range(n))
        bm.normal_update()
        bm.to_mesh(me)
        bm.free()
        log(
            f'paw {side}: turn {np.degrees(angle):.1f} deg ({k} steps), {int(move.sum())} vertices, '
            f'ring offset {shift}, largest gap of a turned ring vertex from its old place {gap:.4f}'
        )
    me.update()


def build_rig(rm):
    """build_armature() of body_armature.py with a palm for each side: the palm of the config
    turned by the paw turn of the side about its rest forearm axis. With hingeTurn of the params,
    the elbow axis of a side turns about its bind upper arm by that angle in degrees."""
    config = rest_config()
    bones = rm['BONES']
    rm['BONES'] = tuple(b for b in bones if b not in rm['SEGMENT_PARENTS'])
    heads, ends, rolls, children = rm['joints_of'](config)
    rm['BONES'] = bones
    rm['segment_joints'](heads, ends, rolls, children, config['armSegments'])
    palms = {}
    for side in 'LR':
        m = np.array([1.0 if side == 'L' else -1.0, 1, 1])
        palm = np.array(config['palm'], float) * m
        palm /= np.linalg.norm(palm)
        f, axis = ce.paw_axis(config['joints'], side)
        palms[side] = ce.rotation(axis, ce.paw_turn_angle(P, side)) @ palm
    for name in rolls:
        stem = name[:-2].split('_seg')[0] if name[-2:] in ('_L', '_R') else name
        if stem in sa.PALM_STEMS:
            rolls[name] = palms[name[-1]]
    to_blender = rm['to_blender']
    rig = bpy.data.objects.new('rig', bpy.data.armatures.new('rig'))
    bpy.context.scene.collection.objects.link(rig)
    bpy.context.view_layer.objects.active = rig
    bpy.ops.object.mode_set(mode='EDIT')
    for name in rm['BONES']:
        eb = rig.data.edit_bones.new(name)
        eb.head, eb.tail = to_blender(heads[name]).tolist(), to_blender(ends[name]).tolist()
        eb.align_roll(Vector(to_blender(rolls[name]).tolist()))
    for name in rm['BONES']:
        if rm['PARENTS'][name]:
            rig.data.edit_bones[name].parent = rig.data.edit_bones[rm['PARENTS'][name]]
    bpy.ops.object.mode_set(mode='OBJECT')
    for bone in rig.data.bones:
        bone.bbone_segments = 1
        bone.use_deform = bone.name not in sa.DRIVERS
        rig.pose.bones[bone.name].rotation_quaternion = (1, 0, 0, 0)
        rig.pose.bones[bone.name].rotation_mode = 'QUATERNION'
    rig['palm'] = {side: [round(float(x), 6) for x in to_blender(p)] for side, p in palms.items()}
    trunk = rm['trunk_turn'](config, heads, ends, rolls)
    turns = rm['bind_turns'](config, heads, ends, rolls, trunk)
    posed = rm['posed_heads'](heads, turns)
    hip, knee = posed['thigh_L'], posed['shin_L']
    seat = {k: float(config['chair'][k]) for k in ('front', 'back', 'halfWidth')}
    if 'seatGap' in P:
        seat['front'] = round(float(knee[2] - P['seatGap']), 4)
    share = (seat['front'] - hip[2]) / (knee[2] - hip[2])
    rig['seat'] = {'prop': config['chair'].get('prop', 'chair'), **seat}
    log(
        f'seat: bind hip z {hip[2]:.4f}, knee z {knee[2]:.4f}, front {seat["front"]}, back '
        f'{seat["back"]}: {100 * share:.0f} % of the thigh over the seat, front edge '
        f'{knee[2] - seat["front"]:.4f} units behind the knee; tail root {np.round(posed["tail"], 3).tolist()}'
    )
    hinges = rm['bind_hinges'](config, turns, heads, ends)
    for side, deg in P.get('hingeTurn', {}).items():
        up = turns[f'upper_arm_{side}'] @ rm['unit'](
            heads[f'forearm_{side}'] - heads[f'upper_arm_{side}']
        )
        hinges[side] = ce.rotation(up, np.radians(deg)) @ np.asarray(hinges[side], float)
    rig['hinges'] = {
        side: [round(float(x), 6) for x in to_blender(axis)] for side, axis in hinges.items()
    }
    action = bpy.data.actions.new('bind')
    action.use_fake_user = True
    rig.animation_data_create().action = action
    sa.set_world_turns(rig, turns, sa.pose_worlds(rig), key_frame=1)
    log('rig: palms', rig['palm'].to_dict(), 'hinges', rig['hinges'].to_dict())
    return rig


def rest_config():
    """The config with the head and ear joints of the rig before the head scale (headScale of the
    params): the rig takes the weights at these joints, and scale_head() then moves them to the
    joints of the config."""
    if not P.get('headScale'):
        return CONFIG
    rest = mc.mapped_joints(scale=False)
    joints = dict(CONFIG['joints'])
    for name in mc.HEAD_JOINTS:
        joints[name] = rest[name]
    return dict(CONFIG, joints=joints)


def scale_head(body, rig):
    """Makes the head smaller (headScale of the params): each vertex moves toward the neck joint N by
    p' = p + s (f - 1) (p - N), with f the factor and s the summed weight of the vertex on head,
    ear_L, and ear_R. The head, the ears, the eyeballs, the nose, and the muzzle (s = 1) scale as one
    piece, and the move fades with the head weight over the neck rings, so no step shows. The arms,
    the paws, and the trunk have no head weight, so they stay. The bones head, ear_L, and ear_R
    scale about N with the mesh, so each weight row stays. This is the growth of the head of `pnpm
    rig-mesh` (headFactor), so the armature takes the property headFactor, and `pnpm body-module`
    measures H and the head center before the factor (ungrown()): the holds keep their places."""
    rule = P.get('headScale')
    if not rule:
        return
    f = float(rule['factor'])
    N = np.array(CONFIG['joints']['neck']['head'], float)
    me = body.data
    S = body_points(me)
    s = np.minimum(weights_of(body, {'head', 'ear_L', 'ear_R'}), 1.0)
    T = S + (s * (f - 1))[:, None] * (S - N)
    set_body_points(me, T)
    fade = (s > 1e-4) & (s < 1 - 1e-4)
    log(
        f'head scale {f} about the neck joint {N.tolist()}: {int((s > 1e-4).sum())} vertices move, '
        f'{int((s >= 1 - 1e-4).sum())} as one piece, {int(fade.sum())} in the fade (y '
        f'{S[fade, 1].min():.3f} to {S[fade, 1].max():.3f}); largest move '
        f'{float(np.linalg.norm(T - S, axis=1).max()):.4f} units'
    )
    to_b = lambda p: (np.asarray(p, float) @ sa.TO_BODY).tolist()
    to_s = lambda v: sa.TO_BODY @ np.array(v[:], float)
    bpy.context.view_layer.objects.active = rig
    bpy.ops.object.mode_set(mode='EDIT')
    ebs = rig.data.edit_bones
    for name in ('head', 'ear_L', 'ear_R'):
        eb = ebs[name]
        head, tail = to_s(eb.head), to_s(eb.tail)
        roll = eb.roll
        eb.head = to_b(N + f * (head - N))
        eb.tail = to_b(N + f * (tail - N))
        eb.roll = roll
    ebs['neck'].tail = ebs['head'].head.copy()
    found = {n: (to_s(ebs[n].head), to_s(ebs[n].tail)) for n in ('head', 'ear_L', 'ear_R', 'neck')}
    bpy.ops.object.mode_set(mode='OBJECT')
    for name in mc.HEAD_JOINTS:
        for side, m in (('L', np.array([1.0, 1, 1])), ('R', np.array([-1.0, 1, 1]))):
            if name == 'head' and side == 'R':
                continue
            bone = name if name == 'head' else f'ear_{side}'
            want = CONFIG['joints'][name]
            for k, key in enumerate(('head', 'tail')):
                if not isinstance(want[key], str):
                    err = np.abs(found[bone][k] - np.array(want[key], float) * m).max()
                    assert err < 2e-6, (bone, key, err)
    rig['headFactor'] = f
    log(
        'head scale: bones',
        {n: [np.round(h, 4).tolist(), np.round(t, 4).tolist()] for n, (h, t) in found.items()},
    )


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
    # The long ears of the beagle hang near the top of each shoulder: a vertex that the automatic
    # weights give mostly to the head, the ears, and the neck takes no arm row.
    headish = weights_of(body, {'head', 'ear_L', 'ear_R', 'neck'}) > 0.5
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


def tail_rows(body, rig):
    """Exact rows of the tail (a loose part of the source) along the line of its bones: with u the
    place of the vertex along the bone tail (0 at its head, 1 at its tail) and on to tail_tip,
    {hips 1 - a, tail a (1 - c), tail_tip a c}, with a = smoothstep(rowRoot) of the distance along
    the tail bone and c = smoothstep(-bend, bend) of the distance along tail_tip from its head."""
    rule = P['tailRows']
    me = body.data
    S = body_points(me)
    ids = tail_vertices(me)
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
        sa.set_weight_row(body, i, {n: w for n, w in row.items() if w > 1e-6})
    log(f'tail rows: {len(ids)} vertices')


def main():
    rest = sys.argv[sys.argv.index('--') + 1 :]
    out = os.path.abspath(rest[rest.index('--out') + 1])
    bpy.ops.wm.read_factory_settings(use_empty=True)
    body = sa.import_source(os.path.join(ROOT, CONFIG['source']), CONFIG['weld'])
    body.data.polygons.foreach_set('use_smooth', [False] * len(body.data.polygons))
    log('import', len(body.data.vertices), 'vertices', len(body.data.polygons), 'faces')
    drop_small(body)
    subdivide(body)
    turn_paws(body)
    point_edits(body)
    trim_balls(body)
    counts = sa.add_surface(body, 'dog', CONFIG['texture'], eye_fans=False, config=CONFIG)
    log('surface', counts)
    if P.get('noGloss'):
        back = [p.index for p in body.data.polygons if p.material_index == 1]
        for i in back:
            body.data.polygons[i].material_index = 0
        log('no gloss nose:', len(back), 'nose faces keep the slot fur and the color map')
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
    if P.get('tailRows'):
        tail_rows(body, rig)
    thicken_trunk(body)
    ear_rows(body)
    scale_head(body, rig)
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
        if 'headShift' in P:
            # The nose now counts in the head box of `pnpm body-module`, which moves the head
            # center of the holds forward. The shift keeps the head center of the gloss nose, so
            # that no hold moves.
            rig['headShift'] = P['headShift']
            log('head shift', P['headShift'])
    facts(rig)
    body.name, rig.name = 'dog', 'dog_rig'
    body.data.name, rig.data.name = 'dog', 'dog_rig'
    bpy.data.orphans_purge(do_recursive=True)
    bpy.context.preferences.filepaths.save_version = 0
    bpy.ops.wm.save_as_mainfile(filepath=out)
    with open(os.path.join(OUT, 'build.log'), 'w') as f:
        f.write('\n'.join(LOG) + '\n')
    log('wrote', out)


if __name__ == '__main__':
    main()

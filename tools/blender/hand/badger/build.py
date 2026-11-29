"""Builds the hand rig of the Tripo badger in headless Blender, from the FBX of the source, with the
point edits, the rings, the surface, the rig, and the exact weight rows of params.json.

    blender -b --factory-startup --python tools/blender/hand/badger/build.py -- --out <file.blend>

Each step is a scripted point edit on chosen vertices. assets/models/badger/README.md gives each
call and value.
"""

import os
import sys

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
import tail as tl  # noqa: E402
import body_armature as sa  # noqa: E402

import make_config as mc  # noqa: E402
from build_lib import (  # noqa: E402
    CONFIG,
    LOG,
    arm_row,
    auto_weights,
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
    fused_ball,
    log,
    loose_vertices,
    lower_lids,
    mesh_edges,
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
    tail_vertices,
    thicken_trunk,
)

P = mc.P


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


def limb_loops(bm, kind, sign):
    P_ = np.array([rings.body(v.co) for v in bm.verts])
    if kind == 'arm':
        inside = (sign * P_[:, 0] > 0.07) & (P_[:, 1] > 0.50) & (P_[:, 1] < 0.70)
        axis = (sign, 0, 0)
    else:
        me = bpy.data.meshes.new('tmp')
        bm.to_mesh(me)
        tail = np.zeros(len(P_), bool)
        tail[tail_vertices(me)] = True
        bpy.data.meshes.remove(me)
        inside = (sign * P_[:, 0] > 0.0) & (P_[:, 1] < 0.45) & (P_[:, 2] > 0.0) & ~tail
        axis = (0, 1, 0)
    out, _ = rings.loops_around(bm, inside, axis)
    return [(abs(a), v) for a, v, closed, _ in out if closed]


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
        # The paw: each arm vertex past ring A along the axis, on the side of the paw.
        S = np.array([rings.body(v.co) for v in bm.verts])
        Borig = S[B].copy()
        t_a = float(np.mean((S[A] - f) @ axis))
        r = np.linalg.norm((S - f) - np.outer((S - f) @ axis, axis), axis=1)
        move = (((S - f) @ axis) > t_a + 0.002) & (r < 0.08) & (sign * S[:, 0] > 0.15)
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


def own_eyes(body):
    """Gives the faces of the two eyeballs (the loose parts in the eye box) the face attribute
    `eye` and the eye color of the app."""
    me = body.data
    bm = bmesh.new()
    bm.from_mesh(me)
    bm.verts.ensure_lookup_table()
    part = {}
    for v in bm.verts:
        if v.index in part:
            continue
        stack, comp = [v], []
        part[v.index] = len(comp)
        while stack:
            u = stack.pop()
            comp.append(u.index)
            for e in u.link_edges:
                w = e.other_vert(u)
                if w.index not in part:
                    part[w.index] = 0
                    stack.append(w)
        for i in comp:
            part[i] = comp[0]
    bm.free()
    S = body_points(me)
    lo, hi = np.array(CONFIG['colors']['eyeBox'][0]), np.array(CONFIG['colors']['eyeBox'][1])
    roots = {}
    for i, r in part.items():
        roots.setdefault(r, []).append(i)
    eyes = set()
    for r, ids in roots.items():
        q = S[ids]
        q = q * [np.sign(q[:, 0].mean()) or 1, 1, 1]
        n_lo, n_hi = P.get('eyeVerts', [80, 100])
        if (
            n_lo < len(ids) < n_hi
            and np.all(q.min(0) > lo - 0.005)
            and np.all(q.max(0) < hi + 0.005)
        ):
            eyes |= set(ids)
    faces = [p.index for p in me.polygons if all(v in eyes for v in p.vertices)]
    fused, fused_faces = fused_ball(body, sorted(eyes))
    eyes |= fused
    faces = sorted(set(faces) | fused_faces)
    attr = me.attributes.get('eye') or me.attributes.new('eye', 'BOOLEAN', 'FACE')
    flags = np.zeros(len(me.polygons), bool)
    flags[faces] = True
    attr.data.foreach_set('value', flags)
    rgb = np.array([0x15, 0x11, 0x0E]) / 255
    lin = np.where(rgb <= 0.04045, rgb / 12.92, ((rgb + 0.055) / 1.055) ** 2.4)
    for name in ('color', 'color_base'):
        data = me.attributes[name].data
        for f in faces:
            data[f].color = (*lin, 1.0)
    log('own eyes:', len(faces), 'faces,', len(eyes), 'vertices')
    return sorted(eyes)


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


def tail_line(body):
    """The middle line of the rest tail (tail.py), the tube vertices, and their places."""
    rule = P['tailLay']
    S = body_points(body.data)
    line, dist = tl.middle_line(S, mesh_edges(body.data), rule)
    tube, place = tl.tube_mask(S, line, dist, rule)
    return line, np.nonzero(tube)[0], place


def tail_rows(body, rig):
    """Exact rows of the tail tube along its middle line: {hips 1 - a, tail a (1 - b), tail_tip a b},
    with a = smoothstep(root ramp, place) and b = smoothstep(bend - w, bend + w, place), the bend
    the place of the head of tail_tip on the line. Each other vertex gives its tail weights to the
    hips, so that the haunch follows the pelvis."""
    rule = P['tailLay']
    line, ids, place = tail_line(body)
    head = np.array(rig.data.bones['tail_tip'].head_local) @ sa.TO_BODY.T
    bend = float(tl.line_place(head[None], line)[0][0])
    a = tl.smoothstep(*rule['rowRoot'], place[ids])
    b = tl.smoothstep(bend - rule['rowBend'], bend + rule['rowBend'], place[ids])
    for i, ai, bi in zip(ids, a, b):
        sa.set_weight_row(
            body,
            int(i),
            {
                n: w
                for n, w in (('hips', 1 - ai), ('tail', ai * (1 - bi)), ('tail_tip', ai * bi))
                if w > 1e-6
            },
        )
    tube = set(ids.tolist())
    moved = 0
    for v in body.data.vertices:
        if v.index in tube:
            continue
        row = {body.vertex_groups[g.group].name: g.weight for g in v.groups if g.weight > 0}
        tw = row.pop('tail', 0.0) + row.pop('tail_tip', 0.0)
        if tw > 0:
            row['hips'] = row.get('hips', 0.0) + tw
            sa.set_weight_row(body, v.index, row)
            moved += 1
    log(
        f'tail rows: {len(ids)} tube vertices, line {len(line)} points from {np.round(line[0], 3).tolist()} '
        f'to {np.round(line[-1], 3).tolist()}, bend at place {bend:.3f}; {moved} other vertices give '
        f'their tail weights to the hips'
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
    turn_paws(body)
    point_edits(body)
    counts = sa.add_surface(body, 'badger', CONFIG['texture'], eye_fans=False, config=CONFIG)
    log('surface', counts)
    eyes = own_eyes(body)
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
        tail_rows(body, rig)
    if 'tailRule' in P:
        tail_rows_body(body, rig)
    thicken_trunk(body)
    if 'tailLay' in P:
        tail_rows(body, rig)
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

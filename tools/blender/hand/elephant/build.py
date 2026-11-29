"""Builds the hand rig of the Tripo elephant in headless Blender, from the FBX of the source, with the
point edits, the rings, the surface, the rig, and the exact weight rows of params.json.

    blender -b --factory-startup --python tools/blender/hand/elephant/build.py -- --out <file.blend>

Each step is a scripted point edit on chosen vertices. assets/models/wolf/README.md gives each
call and value.
"""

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
    face_rows,
    facts,
    leg_rows,
    lid_frames,
    lids,
    log,
    loose_vertices,
    lower_lids,
    nose_trim,
    own_eyes,
    path_tail_rows,
    point_edits,
    region_colors,
    relax,
    remove_balls,
    round_lids,
    subdivide,
    thicken_trunk,
    trim_balls,
    turn_hooves,
)

P = mc.P

#: The box of the limb rings of the elephant (limb_loops() of build_lib.py): the arm rings past x
#: 0.10, from y 0.48 to 0.70, and in front of z -0.10.
limb_loops = partial(build_lib.limb_loops, arm_x=0.10, arm_y=(0.48, 0.70), arm_z=(-0.10, None))


def turn_paws(body):
    """Turns each paw rigidly about the rest forearm axis by whole ring steps (pawTurn of the
    params, 45 degrees for the rings of 8 edges): each vertex past the wrist ring at x `turnRing`
    turns, the 8 quads of the band from the ring before it go, and new quads join the two rings
    with the same step offset, with the UVs of the old quads."""
    if P.get('hoofTurn'):
        return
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


def edge_nbrs(me):
    nbr = [[] for _ in range(len(me.vertices))]
    for e in me.edges:
        a, b = e.vertices
        nbr[a].append(b)
        nbr[b].append(a)
    return nbr


def flood(nbr, seeds, ok):
    seen, stack = set(seeds), list(seeds)
    while stack:
        v = stack.pop()
        for w in nbr[v]:
            if ok[w] and w not in seen:
                seen.add(w)
                stack.append(w)
    return sorted(seen)


def trunk_rows(body):
    """Trunk rows (trunkRows of the params): the trunk, the tusks, and the lips in front of the
    chin are the vertices that a flood from the lowest trunk point with z above 0.2 and from the
    lowest point of each tusk reaches over edges, through vertices with y below trunkRows.y and z
    above trunkRows.z. Each takes {head h, neck 1 - h}, with h from trunkRows.tip at the lowest
    trunk point to 1 at trunkRows.full and above, linear in y. Bone heat gave the trunk shares of
    the chest and the spine, because it hangs in front of the chest."""
    rule = P.get('trunkRows')
    if not rule:
        return
    me = body.data
    S = body_points(me)
    ok = (S[:, 1] < rule['y']) & (S[:, 2] > rule['z'])
    tip = int(np.argmin(np.where((S[:, 2] > 0.2) & (np.abs(S[:, 0]) < 0.06), S[:, 1], 9)))
    tusks = [
        int(
            np.argmin(
                np.where((s * S[:, 0] > 0.04) & (S[:, 2] > 0.14) & (S[:, 1] > 0.55), S[:, 1], 9)
            )
        )
        for s in (1, -1)
    ]
    ids = flood(edge_nbrs(me), [tip] + tusks, ok)
    y0, y1 = S[tip, 1], rule['full']
    for i in ids:
        u = min(max((S[i, 1] - y0) / (y1 - y0), 0.0), 1.0)
        h = rule['tip'] + (1 - rule['tip']) * u
        sa.set_weight_row(body, i, {n: w for n, w in (('head', h), ('neck', 1 - h)) if w > 1e-6})
    q = S[ids]
    log(
        f'trunk rows: {len(ids)} vertices, box {np.round(q.min(0), 3).tolist()} to '
        f'{np.round(q.max(0), 3).tolist()}, tip y {y0:.3f}'
    )


def ear_flood_rows(body):
    """Ear rows (earFlood of the params): the ear of a side is the flood from its outermost point
    above y 0.7 over edges through the vertices with |x| above earFlood.x and y above earFlood.y.
    Each takes {ear e, head 1 - e}, with e = smoothstep(earFlood.x, earFlood.full) of |x|. Bone
    heat gave the low ear lobes shares of the clavicle and the chest, which hang over the
    shoulders, so the lobes moved with the arms."""
    rule = P.get('earFlood')
    if not rule:
        return
    me = body.data
    S = body_points(me)
    nbr = edge_nbrs(me)
    for side, sign in (('L', 1.0), ('R', -1.0)):
        x = sign * S[:, 0]
        ok = (x > rule['x']) & (S[:, 1] > rule['y'])
        start = int(np.argmax(np.where(S[:, 1] > 0.7, x, -9)))
        ids = flood(nbr, [start], ok)
        for i in ids:
            e = float(ce.smoothstep(rule['x'], rule['full'], x[i]))
            sa.set_weight_row(
                body, i, {n: w for n, w in ((f'ear_{side}', e), ('head', 1 - e)) if w > 1e-6}
            )
        q = S[ids]
        log(
            f'ear rows {side}: {len(ids)} vertices, box {np.round(q.min(0), 3).tolist()} to '
            f'{np.round(q.max(0), 3).tolist()}'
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
    if not P.get('palmOnly'):
        turn_paws(body)
        turn_hooves(body, limb_loops)
    point_edits(body)
    trim_balls(body)
    counts = sa.add_surface(body, 'elephant', CONFIG['texture'], eye_fans=False, config=CONFIG)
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
    exact_rows(body, rig, set(head_ids), arm_row)
    leg_rows(body, rig)
    if P.get('tailRows'):
        path_tail_rows(body, rig)
    thicken_trunk(body)
    ear_rows(body)
    face_rows(body)
    ear_flood_rows(body)
    trunk_rows(body)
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
    body.name, rig.name = 'elephant', 'elephant_rig'
    body.data.name, rig.data.name = 'elephant', 'elephant_rig'
    bpy.data.orphans_purge(do_recursive=True)
    bpy.context.preferences.filepaths.save_version = 0
    bpy.ops.wm.save_as_mainfile(filepath=out)
    with open(os.path.join(OUT, 'build.log'), 'w') as f:
        f.write('\n'.join(LOG) + '\n')
    log('wrote', out)


if __name__ == '__main__':
    main()

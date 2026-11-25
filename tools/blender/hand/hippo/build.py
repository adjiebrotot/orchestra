"""Builds the hand rig of the Tripo hippo in headless Blender, from the FBX of the source, with the
point edits, the rings, the surface, the rig, and the exact weight rows of params.json.

    blender -b --factory-startup --python tools/blender/hand/hippo/build.py -- --out <file.blend>

Each step is a scripted point edit on chosen vertices. assets/models/wolf/README.md gives each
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
import body_armature as sa  # noqa: E402

import make_config as mc  # noqa: E402
from build_lib import (  # noqa: E402
    CONFIG,
    LOG,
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
    lid_frames,
    lid_inside,
    log,
    loose_vertices,
    lower_lids,
    nose_trim,
    part_roots,
    point_edits,
    raise_key,
    region_colors,
    relax,
    remove_balls,
    rot,
    round_lids,
    segments,
    tail_vertices,
    thicken_trunk,
    trim_balls,
    turn_paws,
    weights_of,
)

P = mc.P


def limb_loops(bm, kind, sign):
    P_ = np.array([rings.body(v.co) for v in bm.verts])
    if kind == 'arm':
        inside = (sign * P_[:, 0] > 0.10) & (P_[:, 1] > 0.48) & (P_[:, 1] < 0.76)
        axis = (sign, 0, 0)
    else:
        me = bpy.data.meshes.new('tmp')
        bm.to_mesh(me)
        tail = np.zeros(len(P_), bool)
        tail[tail_vertices(me)] = True
        bpy.data.meshes.remove(me)
        inside = (sign * P_[:, 0] > 0.0) & (P_[:, 1] < 0.45) & (P_[:, 2] > -0.06) & ~tail
        axis = (0, 1, 0)
    out, _ = rings.loops_around(bm, inside, axis)
    return [(abs(a), v) for a, v, closed, _ in out if closed]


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


def tri_angles(P_):
    """Gives the three corner angles of a triangle in degrees (0 for a triangle with no area)."""
    out = []
    for k in range(3):
        u, v = P_[(k + 1) % 3] - P_[k], P_[(k + 2) % 3] - P_[k]
        nu, nv = np.linalg.norm(u), np.linalg.norm(v)
        if nu < 1e-12 or nv < 1e-12:
            return [0.0, 0.0, 0.0]
        out.append(float(np.degrees(np.arccos(np.clip(u @ v / (nu * nv), -1, 1)))))
    return out


def split_of(vs):
    """Gives the triangles of a face as the export divides it (`calc_loop_triangles()`): a quad on
    the diagonal from its first corner to its third."""
    return [(vs[0], vs[k], vs[k + 1]) for k in range(1, len(vs) - 1)]


def unit_normal(P_):
    n = np.cross(P_[1] - P_[0], P_[2] - P_[0])
    return n / max(np.linalg.norm(n), 1e-12)


def mesh_edits(body):
    """The topology edits of params meshEdits, after the weights and before the shape keys. Each
    vertex that stays keeps its weights, so its bind place does not move. With the step before
    the weights, the bone heat of the new faces moved the bind of the hippo armpit by up to 1.3 cm
    at vertices that stay. The keys fit on the new faces. Each entry names one edge by the
    places of its two vertices in the axes of Blender (`at`, each within `tol` units, 1e-4 when
    not given), or by the ids of the vertices at this step (`ids`). The places of the source stay
    stable when a step before this one changes the vertex ids.

    - flip: the edge between two triangles becomes the other diagonal of their quad. The edge
      can also be the diagonal on which the export divides a quad (its first and third corner):
      then the quad becomes two triangles on its other diagonal.
    - collapse: the second vertex goes into the first vertex, which keeps its place. Each face of
      the two vertices keeps its corners, and the two faces of the edge lose one corner.

    No vertex moves. The step refuses an edge on a seam of the UV map or on an open loop, a new
    triangle that turns more than maxTurn degrees (30) from the face that it replaces, and an
    edit whose smallest new corner is below minCorner degrees (15) and below the smallest corner
    of the faces that it replaces. The log gives the smallest corner angle of the faces of each
    edit before and after."""
    rule = P.get('meshEdits')
    if not rule:
        return
    min_corner = rule.get('minCorner', 15.0)
    max_turn = rule.get('maxTurn', 30.0)
    me = body.data
    if me.shape_keys:
        raise SystemExit('meshEdits: the mesh has shape keys. Run the step before the keys.')
    bm = bmesh.new()
    bm.from_mesh(me)
    bm.verts.ensure_lookup_table()
    uvl = bm.loops.layers.uv.active
    C = np.array([v.co[:] for v in bm.verts])

    def vert(spec, ids, k, tol):
        if ids is not None:
            return bm.verts[ids[k]]
        d = np.linalg.norm(C - np.array(spec[k]), axis=1)
        hits = np.nonzero(d <= tol)[0]
        if len(hits) != 1:
            raise SystemExit(f'meshEdits: {len(hits)} vertices at {spec[k]} (tol {tol}).')
        return bm.verts[int(hits[0])]

    # Each entry finds its vertices before the first edit, because an edit changes the ids.
    todo = []
    for e in rule['edits']:
        tol = e.get('tol', 1e-4)
        a = vert(e.get('at'), e.get('ids'), 0, tol)
        b = vert(e.get('at'), e.get('ids'), 1, tol)
        todo.append((e['kind'], a, b))

    def co(v):
        return np.array(v.co[:])

    def uv_at(face, v):
        return next(lp[uvl].uv.copy() for lp in face.loops if lp.vert is v)

    def one_uv(v):
        uvs = [lp[uvl].uv for lp in v.link_loops]
        return all((u - uvs[0]).length < 1e-6 for u in uvs)

    def check(name, groups):
        """groups: pairs of the old faces and the new faces that replace them, each face a list of
        corners. Refuses a bad new triangle, and gives the smallest corners of the old and the new
        triangles."""
        lo_old, lo_new = 180.0, 180.0
        for old, new in groups:
            old_t = [t for f in old for t in split_of(f)]
            new_t = [t for f in new for t in split_of(f)]
            ref = sum(np.cross(co(t[1]) - co(t[0]), co(t[2]) - co(t[0])) for t in old_t)
            ref = ref / np.linalg.norm(ref)
            for t in old_t:
                lo_old = min(lo_old, min(tri_angles(np.array([co(v) for v in t]))))
            for t in new_t:
                p = np.array([co(v) for v in t])
                lo_new = min(lo_new, min(tri_angles(p)))
                turn = np.degrees(np.arccos(np.clip(unit_normal(p) @ ref, -1, 1)))
                if turn > max_turn:
                    raise SystemExit(f'meshEdits: {name} turns a face by {turn:.1f} degrees.')
        # Faces with a smaller corner before the edit can keep a corner below the limit: the edit
        # then makes the smallest corner of its faces larger.
        if lo_new < min(min_corner, lo_old):
            raise SystemExit(f'meshEdits: {name} gives a corner of {lo_new:.1f} degrees.')
        return round(lo_old, 1), round(lo_new, 1)

    for kind, a, b in todo:
        name = f'{kind} {np.round(co(a), 4).tolist()} {np.round(co(b), 4).tolist()}'
        edge = bm.edges.get((a, b))
        if kind == 'flip':
            if edge is not None:
                faces = list(edge.link_faces)
                if len(faces) != 2 or any(len(f.verts) != 3 for f in faces):
                    raise SystemExit(f'meshEdits: {name} is no edge between two triangles.')
                if any((uv_at(faces[0], v) - uv_at(faces[1], v)).length > 1e-6 for v in (a, b)):
                    raise SystemExit(f'meshEdits: {name} lies on a seam of the UV map.')
                c = next(v for v in faces[0].verts if v not in (a, b))
                d = next(v for v in faces[1].verts if v not in (a, b))
                old = [list(f.verts) for f in faces]
                new = [[c, d, v] for v in (a, b)]
                angles = check(name, [(old, new)])
                bmesh.ops.rotate_edges(bm, edges=[edge], use_ccw=False)
            else:
                face = next(
                    (
                        f
                        for f in a.link_faces
                        if len(f.verts) == 4 and {f.verts[0], f.verts[2]} == {a, b}
                    ),
                    None,
                )
                if face is None:
                    raise SystemExit(f'meshEdits: {name} is no edge and no split of a quad.')
                q = list(face.verts)
                new = [[q[1], q[2], q[3]], [q[1], q[3], q[0]]]
                angles = check(name, [([q], new)])
                bmesh.ops.connect_verts(bm, verts=[q[1], q[3]])
        elif kind == 'collapse':
            if edge is None or len(edge.link_faces) != 2:
                raise SystemExit(f'meshEdits: {name} is no edge between two faces.')
            if edge.is_boundary or any(e.is_boundary for e in b.link_edges):
                raise SystemExit(f'meshEdits: {name} touches an open loop.')
            if not one_uv(b) or any(
                (uv_at(edge.link_faces[0], v) - uv_at(edge.link_faces[1], v)).length > 1e-6
                for v in (a, b)
            ):
                raise SystemExit(f'meshEdits: {name} lies on a seam of the UV map.')
            keep_uv = uv_at(edge.link_faces[0], a)
            groups = []
            for f in b.link_faces:
                vs = list(f.verts)
                if a in vs:
                    nv = [v for v in vs if v is not b]
                else:
                    nv = [a if v is b else v for v in vs]
                if len(nv) >= 3:
                    groups.append(([vs], [nv]))
            angles = check(name, groups)
            moved = [f for f in b.link_faces if a not in f.verts]
            bmesh.ops.weld_verts(bm, targetmap={b: a})
            for f in moved:
                for lp in f.loops:
                    if lp.vert is a:
                        lp[uvl].uv = keep_uv
        else:
            raise SystemExit(f'meshEdits: no kind {kind}.')
        log(f'mesh edit {name}: smallest corner {angles[0]} -> {angles[1]} degrees')
    bm.to_mesh(me)
    bm.free()
    me.update()
    log('mesh edits:', len(me.vertices), 'vertices', len(me.polygons), 'faces')


def own_eyes(body):
    """Gives the faces of the two eyeballs (the loose parts of 30 to 99 vertices in the eye box)
    the face attribute `eye`. The color map paints a full eye on each eyeball, so the faces keep
    their colors."""
    me = body.data
    S = body_points(me)
    roots = part_roots(me)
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


def arm_row(x, R):
    ctl = np.array(R['control'])
    # The control rows hold x of the source: an arm of the edit armStretch maps back.
    xs = float(ce.arm_source_x(x, P))
    clav, elbow, wrist = (float(np.interp(xs, ctl[:, 0], ctl[:, k])) for k in (1, 2, 3))
    rest = 1 - clav - elbow - wrist
    row = {
        n: w * rest for n, w in segments(x, 'upper_arm' if x < R['elbow'] else 'forearm', R).items()
    }
    for name, w in (('clavicle', clav), ('elbow', elbow), ('wrist', wrist)):
        if w > 0:
            row[name] = w
    return row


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
      An entry of rows.wristBySide (L or R) gives that side its own start, band, and count.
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
    # The jowls of the hippo hang over the top of each arm root, and the round belly bulges out
    # under it: a vertex that the automatic weights give mostly to the head, the ears, the neck, or
    # the trunk takes no arm row.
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
            Ws = R.get('wristBySide', {}).get(side, W)
            b = blend_share(d, Ws['start'], Ws['band'], Ws['count'])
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


def lids(body):
    """Opens the back of each eyeball and adds a blink lid to each eye (assets/models/wolf/README.md,
    "Lids" and "Eye light"). The 8 or so ball faces whose corners all lie more than `back` degrees
    from g go, so that the vector area of the ball gives the eye axis. Each closed lid spans psi
    (from g toward u) and lam (toward h) over the ranges of the rule, at `radius` times the ball
    radius, with an extra row at the lowest psi and `strip` times the radius that turns in toward
    the ball. The file holds the open lid, each point turned up by `angle` degrees about h through
    c. The lid faces take the slot fur, the face attribute lid, the fur face colors, the UVs of the
    planar projection of the closed lid on the plane of h and u at `density` UV for each unit about
    the clean patch `uv`, and the row head 1. The armature takes the property lids."""
    rule = P.get('lids')
    if not rule:
        return
    me = body.data
    frames, bvh = lid_frames(body)
    # The head of the hippo has a hole under each eyeball dome, so the ray casts of the lid test
    # take the eyeballs as a part of the head: a ray through the hole under the other dome
    # otherwise reads as a ray that leaves the head.
    from mathutils.bvhtree import BVHTree

    loose_all = set(loose_vertices(me))
    eye_flags = np.zeros(len(me.polygons), bool)
    me.attributes['eye'].data.foreach_get('value', eye_flags)
    bvh = BVHTree.FromPolygons(
        [tuple(v.co) for v in me.vertices],
        [
            p.vertices[:]
            for p in me.polygons
            if eye_flags[p.index] or p.vertices[0] not in loose_all
        ],
    )
    bm = bmesh.new()
    bm.from_mesh(me)
    bm.verts.ensure_lookup_table()
    bm.faces.ensure_lookup_table()
    gone = []
    for side, f in frames.items():
        for fi in f['faces']:
            face = bm.faces[fi]
            d = np.array([v.co[:] for v in face.verts]) - f['c']
            d /= np.linalg.norm(d, axis=1)[:, None]
            if np.all(np.degrees(np.arccos(np.clip(d @ f['g'], -1, 1))) > rule['back']):
                gone.append(face)
    bmesh.ops.delete(bm, geom=gone, context='FACES_ONLY')
    loose_v = [v for v in bm.verts if not v.link_faces]
    bmesh.ops.delete(bm, geom=loose_v, context='VERTS')
    # The export fits the middle of each ball again to the ball faces that stay, with the
    # vertices split by the sign of x (ball_middle() of export_rig.py), and each lid point must lie
    # farther from that middle than each ball point. The ball is no true sphere, so the lowest row
    # of the lid (the strip) comes out to the farthest ball point plus 3 % of the radius.
    eye_l = bm.faces.layers.bool.get('eye')
    corners = {v.index for fc in bm.faces if fc[eye_l] for v in fc.verts}
    allco = np.array([v.co[:] for v in bm.verts])
    for side, sign in (('L', 1.0), ('R', -1.0)):
        q = allco[sorted(v for v in corners if allco[v, 0] * sign > 0)]
        fit = np.linalg.lstsq(np.c_[2 * q, np.ones(len(q))], (q**2).sum(1), rcond=None)[0]
        frames[side]['cx'] = fit[:3]
        frames[side]['farx'] = float(np.linalg.norm(q - fit[:3], axis=1).max())
    uv = bm.loops.layers.uv.active
    lid_layer = bm.faces.layers.bool.get('lid') or bm.faces.layers.bool.new('lid')
    col = bm.faces.layers.float_color.get('color')
    base = bm.faces.layers.float_color.get('color_base')
    fur = np.array(rule['srgb'], float) / 255
    fur = np.where(fur <= 0.04045, fur / 12.92, ((fur + 0.055) / 1.055) ** 2.4)
    ang = np.radians(rule['angle'])
    new_verts = []
    report = {}
    for side, f in frames.items():
        c, r, g, u, h = f['c'], f['r'], f['g'], f['u'], f['h']
        psis = np.radians(np.linspace(*rule['psi'], rule['steps'][0] + 1))
        # lam grows toward +x on both sides (h = u x g), so the inner end of the left lid is its
        # low end and the inner end of the right lid its high end: the right side mirrors the range.
        lam_range = rule['lam'] if side == 'L' else [-rule['lam'][1], -rule['lam'][0]]
        lams = np.radians(np.linspace(*lam_range, rule['steps'][1] + 1))
        # The painted eye of the wolf is no true sphere: each lid row lies at least 3 % of the
        # radius past the farthest eye point of the fit of the export.
        k_side = max(rule['radius'], 1.03 * f['farx'] / r)
        rows = [(psis[0], max(rule['strip'], k_side))] + [(p, k_side) for p in psis]
        for _ in range(40):
            closed = np.array(
                [
                    [
                        c + k * r * (np.cos(l) * (np.cos(p) * g + np.sin(p) * u) + np.sin(l) * h)
                        for l in lams
                    ]
                    for p, k in rows
                ]
            )
            gap = (
                np.linalg.norm(((closed - c) @ rot(h, -ang).T + c) - f['cx'], axis=2).min()
                / f['farx']
                if True
                else 0
            )
            if gap > 1.005:
                break
            rows[0] = (rows[0][0], rows[0][1] + 0.01)
        strip_k = rows[0][1]
        closed = np.array(
            [
                [
                    c + k * r * (np.cos(l) * (np.cos(p) * g + np.sin(p) * u) + np.sin(l) * h)
                    for l in lams
                ]
                for p, k in rows
            ]
        )
        R_open = rot(h, -ang)
        opened = (closed - c) @ R_open.T + c
        grid = [
            [bm.verts.new(opened[i, j].tolist()) for j in range(len(lams))]
            for i in range(len(rows))
        ]
        for i in range(len(rows) - 1):
            for j in range(len(lams) - 1):
                quad = [grid[i][j], grid[i][j + 1], grid[i + 1][j + 1], grid[i + 1][j]]
                face = bm.faces.new(quad)
                mid = closed[i : i + 2, j : j + 2].reshape(-1, 3).mean(0)
                face.normal_update()
                fn = np.array(face.normal[:])
                if fn @ (rot(h, -ang) @ (mid - c)) < 0:
                    face.normal_flip()
                face.material_index = 0
                face.smooth = False
                face[lid_layer] = True
                for layer in (col, base):
                    if layer is not None:
                        face[layer] = (*fur, 1.0)
                for loop in face.loops:
                    ii, jj = next(
                        (a, b)
                        for a in range(len(rows))
                        for b in range(len(lams))
                        if grid[a][b] is loop.vert
                    )
                    d = closed[ii, jj] - c
                    loop[uv].uv = (
                        np.array(rule['uv']) + rule['density'] * np.array([d @ h, d @ u])
                    ).tolist()
        new_verts += [v for row in grid for v in row]
        # Ray casts in each step of the blink: the open lid, the side edges, and the back edge
        # must stay under the head; the lower strip of the closed lid too.
        counts = []
        for t in np.linspace(0, 1, 21):
            P_t = (closed - c) @ rot(h, -ang * (1 - t)).T + c
            if t == 0:
                pts = P_t.reshape(-1, 3)
                bad = np.nonzero(~lid_inside(bvh, c, pts))[0]
                open_bad = [(int(b // len(lams)), int(b % len(lams))) for b in bad]
            else:
                pts = np.vstack([P_t[:, 0], P_t[:, -1], P_t[-1]])
            counts.append(int((~lid_inside(bvh, c, pts)).sum()))
        strip = int((~lid_inside(bvh, c, closed[0])).sum())
        depth = []
        for p in opened.reshape(-1, 3):
            d = (p - c) / np.linalg.norm(p - c)
            hit = bvh.ray_cast(Vector(p.tolist()), Vector(d.tolist()), 0.3)
            depth.append(hit[3] if hit[0] is not None else -1)
        report[side] = dict(
            k=round(k_side, 3),
            r=round(r, 5),
            strip=round(strip_k, 3),
            gap=round(float(gap), 3),
            cx=np.round(f['cx'], 4).tolist(),
            farx=round(f['farx'], 4),
            seen=f['seen'],
            psi=np.round(f['psi'], 1).tolist(),
            lam=np.round(f['lam'], 1).tolist(),
            out=counts,
            strip_out=strip,
            open_depth=round(float(min(depth)), 4),
            open_bad=open_bad,
            h=np.round(h, 6).tolist(),
        )
    bm.to_mesh(me)
    bm.free()
    me.update()
    # The new lid vertices can take the slots of deleted ball vertices, so they come from the
    # faces with the attribute lid, not from the end of the list.
    lid_flags = np.zeros(len(me.polygons), bool)
    me.attributes['lid'].data.foreach_get('value', lid_flags)
    ids = sorted({v for p in me.polygons if lid_flags[p.index] for v in p.vertices})
    assert len(ids) == len(new_verts), (len(ids), len(new_verts))
    for i in ids:
        sa.set_weight_row(body, i, {'head': 1.0})
    rig = body.parent
    rig['lids'] = {
        'angle': round(float(ang), 6),
        'L': [round(float(x), 6) for x in frames['L']['h']],
        'R': [round(float(x), 6) for x in frames['R']['h']],
    }
    log(f'lids: {len(gone)} back ball faces go, {len(new_verts)} lid vertices; {report}')


def main():
    rest = sys.argv[sys.argv.index('--') + 1 :]
    out = os.path.abspath(rest[rest.index('--out') + 1])
    bpy.ops.wm.read_factory_settings(use_empty=True)
    body = sa.import_source(os.path.join(ROOT, CONFIG['source']), CONFIG['weld'])
    body.data.polygons.foreach_set('use_smooth', [False] * len(body.data.polygons))
    log('import', len(body.data.vertices), 'vertices', len(body.data.polygons), 'faces')
    drop_small(body)
    subdivide(body)
    turn_paws(body, limb_loops)
    point_edits(body)
    trim_balls(body)
    counts = sa.add_surface(body, 'hippo', CONFIG['texture'], eye_fans=False, config=CONFIG)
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
    if P.get('tailRows'):
        tail_rows(body, rig)
    thicken_trunk(body)
    ear_rows(body)
    mesh_edits(body)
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
    raise_key(body, rig)
    if domes:
        bead_eyes(body, rig, domes)
    facts(rig)
    body.name, rig.name = 'hippo', 'hippo_rig'
    body.data.name, rig.data.name = 'hippo', 'hippo_rig'
    bpy.data.orphans_purge(do_recursive=True)
    bpy.context.preferences.filepaths.save_version = 0
    bpy.ops.wm.save_as_mainfile(filepath=out)
    with open(os.path.join(OUT, 'build.log'), 'w') as f:
        f.write('\n'.join(LOG) + '\n')
    log('wrote', out)


if __name__ == '__main__':
    main()

"""The build steps with one body in two or more hand chains (tools/rig/blender/hand/README.md).

A build.py puts its chain folder first on sys.path, then this folder and tools/rig/blender/, and imports
this module after its make_config.py. This module imports make_config and redits by name, so P,
CONFIG, and ce are the params, the rig config, and the point edits of the chain that runs.

A step with other bodies in other chains has here the body of its largest group, and each chain
imports only the steps of its own groups. A function here calls only functions here that each
chain of its group imports. When a step differs in the group, the function takes it as an
argument, for example lower_lids(body, lid_frames).
"""

import json
import os
import sys

import bmesh
import bpy
import numpy as np
from mathutils import Vector

import band_faces as bf
import body_armature as sa
import make_config as mc
import redits as ce
import rings
import tail as tl
from body_armature import part_roots
from redits_lib import arm_source_x, smoothstep
from redits_lib import rotation as rot

P = mc.P
ROOT = mc.ROOT
SPECIES = os.path.basename(mc.HERE)
OUT = os.path.join(ROOT, 'scratch', 'hand', SPECIES)
with open(os.path.join(ROOT, 'tools/rig/mesh-rigs/simple', SPECIES + '-tripo.json')) as handle:
    CONFIG = json.load(handle)
LOG = []
#: The length of the ray casts of the lid checks, in units (lids.rayReach of the params, else
#: 0.3). On a long head, a ray from the back of an eye can go more than 0.3 units to the back of
#: the head.
RAY_REACH = P.get('lids', {}).get('rayReach', 0.3)


def log(*a):
    text = ' '.join(str(x) for x in a)
    LOG.append(text)
    print('build:', text, flush=True)


def body_points(me):
    co = np.empty(len(me.vertices) * 3)
    me.vertices.foreach_get('co', co)
    return co.reshape(-1, 3) @ sa.TO_BODY.T


def set_body_points(me, S):
    me.vertices.foreach_set('co', (S @ sa.TO_BODY).ravel())
    me.update()


def segments(x, part, R):
    a, b = (R['shoulder'], R['elbow']) if part == 'upper_arm' else (R['elbow'], R['wrist'])
    u = min(max((x - a) / (b - a) * 4 - 0.5, 0.0), 3.0)
    k = min(int(np.floor(u)), 2)
    f = u - k
    return {n: w for n, w in ((f'{part}_seg{k}', 1 - f), (f'{part}_seg{k + 1}', f)) if w > 1e-9}


def blend_share(d, start, band, count):
    """The share of a place d in a blend of `count` equal steps, one in each band of `band` from
    `start`: (k + 0.5) / count in step k, 0 before the first step, and 1 after the last."""
    k = int(np.floor((d - start) / band))
    if k < 0:
        return 0.0
    if k >= count:
        return 1.0
    return (k + 0.5) / count


def weights_of(body, names):
    """The summed weight of the bones `names` for each vertex."""
    idx = {g.index for g in body.vertex_groups if g.name in names}
    out = np.zeros(len(body.data.vertices))
    for v in body.data.vertices:
        out[v.index] = sum(g.weight for g in v.groups if g.group in idx)
    return out


def face_srgb(me):
    rgba = np.empty(len(me.polygons) * 4, np.float32)
    me.attributes['color'].data.foreach_get('color', rgba)
    lin = rgba.reshape(-1, 4)[:, :3]
    return np.where(lin <= 0.0031308, lin * 12.92, 1.055 * np.clip(lin, 0, 1) ** (1 / 2.4) - 0.055)


def set_face_srgb(me, faces, srgb):
    srgb = np.asarray(srgb, float) / 255
    lin = np.where(srgb <= 0.04045, srgb / 12.92, ((srgb + 0.055) / 1.055) ** 2.4)
    for name in ('color', 'color_base'):
        data = me.attributes[name].data
        for f in faces:
            data[f].color = (*lin, 1.0)


def nose_trim(body):
    """The gloss nose of add_surface() holds the faces of the nose box: the pink nose and the light
    bridge above it, which showed as a flat light square. Each gloss face that is not pink by its
    old color (the test of region_colors(): h below 16 or above 340 degrees, S at least 0.38, and L
    above 0.35) goes back to the slot fur, so that it takes the color map."""
    import colorsys

    me = body.data
    srgb = face_srgb(me)
    back = []
    for p in me.polygons:
        if p.material_index != 1:
            continue
        h, L, S = colorsys.rgb_to_hls(*srgb[p.index])
        if not ((h * 360 < 16 or h * 360 > 340) and S >= 0.38 and L > 0.35):
            p.material_index = 0
            back.append(p.index)
    log(f'nose: {len(back)} light gloss faces go back to fur')


def facts(rig):
    for name, value in CONFIG['body'].items():
        rig[name] = value
    shoulder = CONFIG['joints']['upper_arm_L']['head'][1]
    rig['height'] = round(shoulder * CONFIG['metersPerUnit'], 6)
    for name, value in P.get('rigFacts', {}).items():
        rig[name] = value
    log(
        'facts',
        {k: rig[k] for k in list(CONFIG['body']) + ['height'] + list(P.get('rigFacts', {}))},
    )


def loose_vertices(me):
    """The vertices of each small loose part (the eyeballs and the inner mouth): a part of fewer
    vertices than P['smallPart'] (default 100). The tail is a large loose part of the source, and
    it is not in this list."""
    roots = part_roots(me)
    count = np.bincount(roots)
    return np.nonzero(count[roots] < P.get('smallPart', 100))[0].tolist()


def color_map(body, eyes):
    """Gives the mesh object the property `texture` (the web copy of the color map, design 4.5)
    and the faces of the loose parts other than the eyeballs (the whisker strips and the small
    strips over the eyes) the face attribute `plain`, so that they keep their face colors."""
    rule = P.get('texture')
    if not rule:
        return
    me = body.data
    loose = (set(loose_vertices(me)) - set(eyes)) if rule.get('plainLoose') else set()
    if rule.get('plainSmall'):
        roots = part_roots(me)
        count = np.bincount(roots)
        loose = set(np.nonzero(count[roots] < rule['plainSmall'])[0].tolist())
    flags = np.array([bool(loose) and all(v in loose for v in p.vertices) for p in me.polygons])
    attr = me.attributes.get('plain') or me.attributes.new('plain', 'BOOLEAN', 'FACE')
    attr.data.foreach_set('value', flags)
    body['texture'] = rule['path']
    log(f'color map {rule["path"]}: {int(flags.sum())} plain faces')


def relax(body, rounds=10, lam=0.5, mu=-0.53, clip=0.01):
    """Taubin relax of the body: each round moves each free vertex by lam, then by mu, times the
    mean of its edge neighbors less its place, with each total move clipped to `clip` units. The
    eyeballs, the loose parts, the gloss nose, the open edges (the eye sockets), and the vertices of
    the edges of more than two faces (the lip and lid lines) stay."""
    me = body.data
    S = body_points(me)
    bm = bmesh.new()
    bm.from_mesh(me)
    bm.verts.ensure_lookup_table()
    held = set(loose_vertices(me))
    held |= {v for p in me.polygons if p.material_index == 1 for v in p.vertices}
    for e in bm.edges:
        if len(e.link_faces) != 2:
            held |= {v.index for v in e.verts}
    nbr = [[e.other_vert(v).index for e in v.link_edges] for v in bm.verts]
    bm.free()
    free = np.array([i not in held and len(nbr[i]) > 0 for i in range(len(S))])
    X = S.copy()
    for _ in range(rounds):
        for f in (lam, mu):
            mean = np.array([X[n].mean(0) if n else X[i] for i, n in enumerate(nbr)])
            X[free] += f * (mean[free] - X[free])
        d = X - S
        n = np.linalg.norm(d, axis=1)
        over = n > clip
        X[over] = S[over] + d[over] * (clip / n[over])[:, None]
    set_body_points(me, X)
    n = np.linalg.norm(X - S, axis=1)
    log(
        f'relax: {rounds} Taubin rounds ({lam}, {mu}), {int(free.sum())} free vertices, largest move '
        f'{n.max():.4f}, mean {n[free].mean():.4f}, {int((n >= clip - 1e-9).sum())} clipped'
    )


def ear_rows(body):
    """Splits the head at the base of each ear by a plane (assets/models/fox/README.md, "Ear
    weights"): the automatic weights give the ear bones shares down to the eyes. With n the unit
    normal of the plane of the left ear base (x mirrored on the right), d = n . p - offset the
    height of a rest point p over it, and x its distance from the middle plane, each vertex of a
    side above y 0.7 with an ear share takes an exact row: {ear 1} for d at least `band` and x
    above `xmin` (the ear), {ear 0.5, head 0.5} for d from 0 to `band` (the ear base), and else its
    row with the ear share added to head."""
    rule = P.get('earPlane')
    if not rule:
        return
    me = body.data
    S = body_points(me)
    names = {g.index: g.name for g in body.vertex_groups}
    # The plane goes through the points of the ear base of the source, mapped by the point edits.
    Q = ce.map_points(np.array(rule['points'], float), P)
    mid = Q.mean(0)
    n = np.linalg.svd(Q - mid)[2][2]
    n = n if n[1] > 0 else -n
    rule = dict(rule, offset=float(n @ mid))
    keep = set(loose_vertices(me)) | {
        i for p in me.polygons if p.material_index == 1 for i in p.vertices
    }
    floor = float(ce.map_points(np.array([[0, 0.7, 0.05]]), P)[0, 1])
    count = {'ear': 0, 'base': 0, 'head': 0}
    for v in me.vertices:
        p = S[v.index]
        if p[1] < floor or v.index in keep:
            continue
        side, sign = ('L', 1.0) if p[0] > 0 else ('R', -1.0)
        row = {names[g.group]: g.weight for g in v.groups if g.weight > 0}
        ear = row.pop('ear_L', 0.0) + row.pop('ear_R', 0.0)
        d = n @ (p * [sign, 1, 1]) - rule['offset']
        x = sign * p[0]
        if d >= rule['band'] and x > rule['xmin'] and set(row) <= {'head', 'neck'}:
            new, kind = {f'ear_{side}': 1.0}, 'ear'
        elif 0 <= d < rule['band'] and x > rule['xmin'] and set(row) <= {'head', 'neck'}:
            new, kind = {f'ear_{side}': 0.5, 'head': 0.5}, 'base'
        elif ear > 0:
            new = dict(row)
            new['head'] = new.get('head', 0.0) + ear
            kind = 'head'
        else:
            continue
        sa.set_weight_row(body, v.index, new)
        count[kind] += 1
    log('ear rows:', count, 'normal', np.round(n, 3).tolist(), 'offset', round(rule['offset'], 4))


def tail_vertices(me):
    """The vertices of the tail: the loose part of P['smallPart'] (default 100) or more vertices
    that is not the largest, or with tailFlood of the params (a tail joined to the body), the
    vertices that a flood from the lowest point behind the body (body z below -0.1) reaches over
    edges, through vertices with body z below tailFlood.z and y below tailFlood.yMax. With
    tailFlood.startBack, the flood starts at the point of the lowest body z."""
    rule = P.get('tailFlood')
    if rule:
        S = body_points(me)
        ok = (S[:, 2] < rule['z']) & (S[:, 1] < rule['yMax'])
        if 'curl' in rule:
            # The end of the curl turns in toward the back, above the root of the tail.
            y0, z0 = rule['curl']
            ok |= (S[:, 1] > y0) & (S[:, 2] < z0) & (S[:, 1] < rule['yMax'])
        start = (
            int(np.argmin(S[:, 2]))
            if rule.get('startBack')
            else int(np.argmin(np.where(S[:, 2] < -0.1, S[:, 1], np.inf)))
        )
        nbr = [[] for _ in range(len(S))]
        edges = np.empty(len(me.edges) * 2, int)
        me.edges.foreach_get('vertices', edges)
        for a, b in edges.reshape(-1, 2):
            nbr[a].append(b)
            nbr[b].append(a)
        seen, stack = {start}, [start]
        while stack:
            v = stack.pop()
            for w in nbr[v]:
                if ok[w] and w not in seen:
                    seen.add(w)
                    stack.append(w)
        return sorted(seen)
    roots = part_roots(me)
    count = np.bincount(roots)
    largest = count.argmax()
    return np.nonzero((count[roots] >= P.get('smallPart', 100)) & (roots != largest))[0].tolist()


def auto_weights(body, rig, head_ids):
    """Automatic Weights (bone heat) on a copy of the body with no loose part and no face on an
    edge of more than two faces (the 47 lip and lid edges of the source), because bone heat finds
    no solution on the full mesh. Then Limit Total 4 and Normalize All, and the rows of the copy go
    back to the body by vertex index. A vertex of the body with no row takes {head 1}: each such
    vertex lies in the face."""
    me = body.data
    copy = body.copy()
    copy.data = me.copy()
    bpy.context.scene.collection.objects.link(copy)
    idx = copy.data.attributes.new('orig', 'INT', 'POINT')
    idx.data.foreach_set('value', np.arange(len(me.vertices)))
    bm = bmesh.new()
    bm.from_mesh(copy.data)
    bm.verts.ensure_lookup_table()
    loose = set(loose_vertices(me)) | set(tail_vertices(me))
    shared = {f for e in bm.edges if len(e.link_faces) > 2 for f in e.link_faces}
    bmesh.ops.delete(bm, geom=list(shared), context='FACES_ONLY')
    bmesh.ops.delete(
        bm, geom=[v for v in bm.verts if v.index in loose or not v.link_faces], context='VERTS'
    )
    bm.to_mesh(copy.data)
    bm.free()
    for g in list(copy.vertex_groups):
        copy.vertex_groups.remove(g)
    empty = sa.skin_mesh(copy, rig, auto=True)
    orig = np.empty(len(copy.data.vertices), int)
    copy.data.attributes['orig'].data.foreach_get('value', orig)
    names = {g.index: g.name for g in copy.vertex_groups}
    rows = {}
    for v in copy.data.vertices:
        row = {names[g.group]: g.weight for g in v.groups if g.weight > 0}
        if row:
            rows[int(orig[v.index])] = row
    body.parent = rig
    body.modifiers.new('armature', 'ARMATURE').object = rig
    for name in [b.name for b in rig.data.bones if b.use_deform]:
        body.vertex_groups.get(name) or body.vertex_groups.new(name=name)
    # A body vertex with no row (the faces of the shared edges at the front of each armpit) takes
    # the mean row of its edge neighbors with a row, in rounds, so that it follows the skin
    # around it. The tail vertices take their rows later (tail_rows()).
    tail = set(tail_vertices(me))
    nbr = {i: [] for i in range(len(me.vertices))}
    for e in me.edges:
        a, b = e.vertices
        nbr[a].append(b)
        nbr[b].append(a)
    todo = [
        i for i in range(len(me.vertices)) if i not in rows and i not in head_ids and i not in tail
    ]
    filled = 0
    while todo:
        left = []
        for i in todo:
            got = [rows[j] for j in nbr[i] if j in rows]
            if not got:
                left.append(i)
                continue
            mean = {}
            for r in got:
                for n, w in r.items():
                    mean[n] = mean.get(n, 0.0) + w / len(got)
            rows[i] = mean
            filled += 1
        if len(left) == len(todo):
            break
        todo = left
    none = 0
    for i in range(len(me.vertices)):
        if i in head_ids:
            continue
        if i in rows:
            sa.set_weight_row(body, i, rows[i])
        else:
            sa.set_weight_row(body, i, {'head': 1.0})
            none += 1
    bpy.data.objects.remove(copy)
    log(
        'automatic weights on a copy:',
        len(shared),
        'faces of shared edges and',
        len(loose),
        'loose and tail vertices out,',
        empty,
        'copy vertices with no weight,',
        filled,
        'body vertices take the mean row of their neighbors,',
        none,
        'take head 1',
    )


def lid_inside(bvh, c, points):
    """True for each point under the head surface: a ray from it away from the middle c hits the
    head within RAY_REACH."""
    out = []
    for p in points:
        d = (p - c) / np.linalg.norm(p - c)
        out.append(
            bvh.ray_cast(Vector((p + 1e-5 * d).tolist()), Vector(d.tolist()), RAY_REACH)[0]
            is not None
        )
    return np.array(out)


def lower_lids(body, lid_frames):
    """Turns the skin of the upper lid of each eye down about the hinge h through the middle c of
    the ball (the frames of lid_frames()), so that the upper lid line covers the top of the iris,
    as on the reference sheet: a full ring of white above the iris reads startled. For each head
    vertex of the side with d = P - c (no eyeball, no loose part), psi = atan2(d . u, d . g) (up
    from the eye axis), lam = atan2(d . h, d . g), and |d| in ball radii r, the turn is
    angle * ss(psi0, psi1, psi) * (1 - ss(psi2, psi3, psi)) * (1 - ss(r0, r1, |d| / r)) *
    (1 - ss(l0, l1, |lam|)). A turn about c keeps the distance from c, so no vertex goes into the
    ball. A negative angle turns the skin up: it opens the eye (the rabbit)."""
    rule = P.get('lidLower')
    if not rule or not rule.get('angle'):
        return
    me = body.data
    frames, _ = lid_frames(body)
    co = np.array([v.co[:] for v in me.vertices])
    keep = set(loose_vertices(me))
    ang = np.radians(rule['angle'])
    report = {}
    out = co.copy()
    for side, sign in (('L', 1.0), ('R', -1.0)):
        f = frames[side]
        c, r, g, u, h = f['c'], f['r'], f['g'], f['u'], f['h']
        d = co - c
        n = np.linalg.norm(d, axis=1)
        psi = np.degrees(np.arctan2(d @ u, d @ g))
        lam = np.degrees(np.arctan2(d @ h, d @ g))
        p0, p1, p2, p3 = rule['psi']
        r0, r1 = rule['reach']
        l0, l1 = rule['lam']
        w = (
            ce.smoothstep(p0, p1, psi)
            * (1 - ce.smoothstep(p2, p3, psi))
            * (1 - ce.smoothstep(r0, r1, n / r))
            * (1 - ce.smoothstep(l0, l1, np.abs(lam)))
        )
        w[[i for i in range(len(co)) if i in keep or sign * co[i, 0] <= 0]] = 0
        w[d @ g < 0] = 0
        moved = 0
        for i in np.nonzero(w > 1e-4)[0]:
            # A turn about h by +angle takes the lid down (lids(): +angle closes a lid).
            out[i] = c + rot(h, ang * w[i]) @ (co[i] - c)
            moved += 1
        report[side] = {
            'moved': moved,
            'largest': round(float(np.linalg.norm(out - co, axis=1).max()), 4),
        }
    for v, p_ in zip(me.vertices, out):
        v.co = p_.tolist()
    me.update()
    log(f'lower lids: {rule["angle"]} deg, {report}')


def remove_balls(body):
    """Bead eyes (beadEyes of the params): the map paints a dark bead on each small dome eyeball of
    the source and on the face under it, and the dome stands out of the face with no socket, so a
    lid cannot hide in the head. The domes (the loose parts in the eye box) go, and the app bead
    eyes take their place (bead_eyes()). Gives, for each side, the middle and the axis of the dome
    in the body axes of the rest mesh: the middle of the sphere fit, and the mean direction of
    its vertices from that middle."""
    me = body.data
    S = body_points(me)
    roots = part_roots(me)
    lo, hi = np.array(CONFIG['colors']['eyeBox'][0]), np.array(CONFIG['colors']['eyeBox'][1])
    out, gone = {}, []
    for r in np.unique(roots):
        ids = np.nonzero(roots == r)[0]
        q = S[ids]
        sign = np.sign(q[:, 0].mean()) or 1
        m = q * [sign, 1, 1]
        if not (
            30 < len(ids) < P.get('smallPart', 100)
            and np.all(m.min(0) > lo - 0.005)
            and np.all(m.max(0) < hi + 0.005)
        ):
            continue
        fit = np.linalg.lstsq(np.c_[2 * q, np.ones(len(q))], (q**2).sum(1), rcond=None)[0]
        c = fit[:3]
        a = ((q - c) / np.linalg.norm(q - c, axis=1)[:, None]).mean(0)
        out['L' if sign > 0 else 'R'] = (c, a / np.linalg.norm(a))
        gone += ids.tolist()
    bm = bmesh.new()
    bm.from_mesh(me)
    bm.verts.ensure_lookup_table()
    bmesh.ops.delete(bm, geom=[bm.verts[i] for i in gone], context='VERTS')
    bm.to_mesh(me)
    bm.free()
    me.update()
    log(
        'bead eyes: the dome eyeballs go,',
        len(gone),
        'vertices;',
        {k: (np.round(c, 4).tolist(), np.round(a, 3).tolist()) for k, (c, a) in out.items()},
    )
    return out


def trim_balls(body):
    """Larger eyes (the edit `eyes` with a scale above 1) take the inner side of each eyeball over
    the middle plane, deep in the head, so the two balls cross. Each face of an eyeball (a loose
    part of fewer than smallPart vertices in the eye box) with a corner less than ballTrim units from the
    middle plane on its own side goes, so that the sign of x gives the side of each ball face
    (lid_frames() and the export). The opening of the eye is far from the middle plane, so no face
    that shows goes."""
    margin = P.get('ballTrim')
    if not margin:
        return
    me = body.data
    S = body_points(me)
    roots = part_roots(me)
    count = np.bincount(roots)
    lo, hi = np.array(CONFIG['colors']['eyeBox'][0]), np.array(CONFIG['colors']['eyeBox'][1])
    bm = bmesh.new()
    bm.from_mesh(me)
    bm.faces.ensure_lookup_table()
    gone = []
    for r in np.unique(roots[count[roots] < P.get('smallPart', 100)]):
        ids = np.nonzero(roots == r)[0]
        sign = np.sign(S[ids, 0].mean()) or 1
        m = S[ids] * [sign, 1, 1]
        if not (np.all(m.min(0)[1:] > lo[1:] - 0.005) and np.all(m.max(0) < hi + 0.005)):
            continue
        part = set(ids.tolist())
        for f in bm.faces:
            vs = [v.index for v in f.verts]
            if vs[0] in part and any(sign * S[i, 0] < margin for i in vs):
                gone.append(f)
    bmesh.ops.delete(bm, geom=gone, context='FACES_ONLY')
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context='VERTS')
    bm.to_mesh(me)
    bm.free()
    me.update()
    log('trim balls:', len(gone), 'inner ball faces go, margin', margin)


def region_colors(body):
    """Gives each face one color of its region (assets/models/fox/README.md, "Smooth surface"): the
    face colors of add_surface() take the shade that the Tripo texture bakes. By the lightness L
    and the saturation S of the old color (HLS, sRGB): dark (L below 0.25: the socks, the paws,
    the ear tips, and the brows), cream (L at least 0.62: the bib, the cheeks, the muzzle, and the
    tail tip), and the orange fur. Each region takes the color of its face at 0.6 of its luma
    range. The gloss nose and the faces of the loose parts keep their colors."""
    import colorsys

    me = body.data
    rgba = np.empty(len(me.polygons) * 4, np.float32)
    me.attributes['color'].data.foreach_get('color', rgba)
    lin = rgba.reshape(-1, 4)[:, :3]
    srgb = np.where(lin <= 0.0031308, lin * 12.92, 1.055 * np.clip(lin, 0, 1) ** (1 / 2.4) - 0.055)
    hls = np.array([colorsys.rgb_to_hls(*c) for c in srgb])
    eye = np.zeros(len(me.polygons), bool)
    me.attributes['eye'].data.foreach_get('value', eye)
    loose = set(loose_vertices(me))
    keep = eye | np.array([p.material_index == 1 or p.vertices[0] in loose for p in me.polygons])
    L = hls[:, 1]
    rule = P.get('regions', {'dark': 0.25, 'cream': 0.62})
    if 'white' in rule:
        hue = hls[:, 0] * 360
        pink = (
            ((hue < rule['pinkHue']) | (hue > rule['pinkHueHigh']))
            & (hls[:, 2] >= rule['pinkSat'])
            & (L > rule['pinkLight'])
            & ~keep
        )
        white = (L >= rule['white']) & ~pink & ~keep
        fur = ~pink & ~white & ~keep
        groups = (('pink', pink), ('white', white), ('fur', fur))
    elif 'pinkHue' in rule:
        hue = hls[:, 0] * 360
        pink = (hue < rule['pinkHue']) & (hls[:, 2] >= rule['pinkSat']) & ~keep
        fur = ~pink & ~keep
        groups = (('pink', pink), ('fur', fur))
    else:
        dark = (L < rule['dark']) & ~keep
        cream = (L >= rule['cream']) & ~keep
        fur = ~dark & ~cream & ~keep
        groups = (('dark', dark), ('cream', cream), ('fur', fur))
    luma = srgb @ [0.2126, 0.7152, 0.0722]
    out = srgb.copy()
    counts = {}
    for name, m in groups:
        if not m.any():
            continue
        lo, hi = np.percentile(luma[m], 2), np.percentile(luma[m], 98)
        target = lo + 0.6 * (hi - lo)
        pick = np.nonzero(m)[0][np.argmin(np.abs(luma[m] - target))]
        out[m] = srgb[pick]
        counts[name] = (int(m.sum()), [round(x * 255) for x in srgb[pick]])
    new_lin = np.where(out <= 0.04045, out / 12.92, ((out + 0.055) / 1.055) ** 2.4)
    rgba = np.c_[new_lin, np.ones(len(new_lin))].astype(np.float32).ravel()
    for name in ('color', 'color_base'):
        me.attributes[name].data.foreach_set('color', rgba)
    log('region colors (faces, sRGB):', counts, 'kept', int(keep.sum()))


def band_uvs(body):
    """Gives the new quads of the turned paw bands (face attribute `band`: 1 left, 2 right) the
    planar projection of their corners on their own plane (u along the rest forearm axis, v along
    the normal x the axis), at the median UV density of the faces next to the bands, about the
    clean patch `bandPatch.uv` of the color map, as the wrist bands of the fox (assets/models/fox/
    README.md, "Wrist bands"). The paw turn kept the UVs of the old band, so the UVs of the far
    ring met the UVs of the turned paw with a gap. Then the attribute goes."""
    rule = P.get('bandPatch')
    me = body.data
    attr = me.attributes.get('band')
    if attr is None:
        return
    flags = np.zeros(len(me.polygons), int)
    attr.data.foreach_get('value', flags)
    if rule:
        S = body_points(me)
        uv = me.uv_layers.active.data
        band = np.nonzero(flags)[0]
        verts = {v for f in band for v in me.polygons[f].vertices}
        dens = []
        near_uv = []
        for p in me.polygons:
            if flags[p.index] or not any(v in verts for v in p.vertices):
                continue
            q = S[list(p.vertices)]
            u = np.array([uv[l].uv[:] for l in p.loop_indices])
            a3 = 0.5 * np.linalg.norm(
                sum(np.cross(q[i] - q[0], q[i + 1] - q[0]) for i in range(1, len(q) - 1))
            )
            u2 = 0.5 * abs(
                sum(np.cross(u[i] - u[0], u[i + 1] - u[0]) for i in range(1, len(u) - 1))
            )
            if a3 > 1e-9:
                dens.append(np.sqrt(u2 / a3))
            near_uv.append(u.mean(axis=0).tolist())
        density = float(np.median(dens))
        with open(os.path.join(OUT, 'band-near.json'), 'w') as handle:
            json.dump(near_uv, handle)
        center = np.array(rule['uv'], float)
        for f in band:
            p = me.polygons[f]
            side = 'L' if flags[f] == 1 else 'R'
            _, axis = ce.paw_axis(CONFIG['joints'], side)
            q = S[list(p.vertices)]
            n = np.array(p.normal[:]) @ sa.TO_BODY.T
            a = axis - (axis @ n) * n
            a /= np.linalg.norm(a)
            b = np.cross(n, a)
            mid = q.mean(axis=0)
            for l, v in zip(p.loop_indices, p.vertices):
                d = S[v] - mid
                uv[l].uv = (center + density * np.array([d @ a, d @ b])).tolist()
        log(f'band UVs: {len(band)} faces about UV {rule["uv"]} at {density:.3f} UV for each unit')
    fade = P.get('bandFade')
    if fade:
        # The band faces keep the UVs of the old band, and tools/rig/bear-maps.py paints them as a
        # fade from the forearm fur to the turned paw fur (tools/rig/band_fade.py).
        count = bf.write_bands(
            me,
            flags,
            body_points(me),
            lambda side: ce.paw_axis(CONFIG['joints'], side),
            os.path.join(ROOT, fade['path']),
        )
        log(f'band fade: {count} faces to {fade["path"]}')
    me.attributes.remove(me.attributes['band'])


def thicken_trunk(body):
    """Scales each horizontal section of the trunk about its middle in x (width) and z (depth) by the
    factors of trunk.table of the params, by the place u from the hips joint (0) to the neck joint
    (1), linear between the rows. The middle of each section lies on a quadratic fit in y of the
    middles of the trunk sections. Each vertex moves by its weight on the trunk bones (hips, spine,
    spine1, chest, neck) times the move, so the joins to the arms, the head, the tail, and the legs
    fade with the weights (assets/models/fox/README.md, "Body thickness")."""
    rule = P.get('trunk')
    if not rule:
        return
    me = body.data
    S = body_points(me)
    t = np.minimum(weights_of(body, {'hips', 'spine', 'spine1', 'chest', 'neck'}), 1.0)
    y0 = CONFIG['joints']['hips']['head'][1]
    y1 = CONFIG['joints']['neck']['head'][1]
    core = (t > rule.get('core', 0.95)) & (np.abs(S[:, 0]) < 0.15)
    bins = np.arange(y0 - 0.06, y1 + 0.02, 0.02)
    mids = [(b + 0.01, S[core & (S[:, 1] >= b) & (S[:, 1] < b + 0.02)][:, [0, 2]]) for b in bins]
    mids = [(y, (q.max(0) + q.min(0)) / 2) for y, q in mids if len(q) >= 6]
    ys = np.array([m[0] for m in mids])
    cz = np.polyfit(ys, [m[1][1] for m in mids], 2)
    tab = np.array(rule['table'], float)
    u = (S[:, 1] - y0) / (y1 - y0)
    fw = np.interp(u, tab[:, 0], tab[:, 1])
    fd = np.interp(u, tab[:, 0], tab[:, 2])
    # The fit holds only over the sections of the trunk, so each point takes the middle at its
    # height clipped to that range.
    c_z = np.polyval(cz, np.clip(S[:, 1], ys.min(), ys.max()))
    if tab.shape[1] > 3:
        # A fourth column gives the depth factor of the front half (the belly): the lap of the
        # seated cat lies under the belly, so a deeper belly would cover the place of the rest
        # viola and bow on the thighs (lapPoint() of packages/core/src/pose/lap.ts).
        fd = np.where(S[:, 2] > c_z, np.interp(u, tab[:, 0], tab[:, 3]), fd)
    if 'frontWide' in rule:
        # The width grows less toward the front of the belly: at the front edge of a section only
        # frontWide of the growth stays, so the belly does not cover the lap of the seated cat
        # from above (legTop() of packages/core/src/pose/lap.ts).
        front = np.zeros(len(S))
        for b0 in bins:
            m = (S[:, 1] >= b0) & (S[:, 1] < b0 + 0.02)
            if not m.any():
                continue
            reach = max(float((S[m, 2] - c_z[m]).max()), 1e-6)
            front[m] = np.clip((S[m, 2] - c_z[m]) / reach, 0, 1)
        fw = 1 + (fw - 1) * (1 - (1 - rule['frontWide']) * front)
    move = np.zeros_like(S)
    move[:, 0] = (fw - 1) * S[:, 0]
    move[:, 2] = (fd - 1) * (S[:, 2] - c_z)
    T = S + t[:, None] * move
    set_body_points(me, T)
    log(
        'trunk: largest move',
        round(float(np.linalg.norm(T - S, axis=1).max()), 4),
        'units,',
        int((t * np.linalg.norm(move, axis=1) > 1e-4).sum()),
        'vertices; middle z fit',
        np.round(cz, 4).tolist(),
    )


def drop_small(body):
    """Deletes each loose part of fewer than dropSmall vertices: the open tube of 24 vertices
    inside the belly of the source, which no view shows."""
    n = P.get('dropSmall')
    if not n:
        return
    me = body.data
    roots = part_roots(me)
    count = np.bincount(roots)
    gone = np.nonzero(count[roots] < n)[0]
    bm = bmesh.new()
    bm.from_mesh(me)
    bm.verts.ensure_lookup_table()
    bmesh.ops.delete(bm, geom=[bm.verts[i] for i in gone], context='VERTS')
    bm.to_mesh(me)
    bm.free()
    me.update()
    log('drop small parts:', len(gone), 'vertices')


def smile(body):
    """Lifts the corners of the mouth into a slight smile with the map `smile` of redits.py (the
    values in params.json `smile`). The step comes after the weights, so the automatic weights of
    the body stay those of the mesh with no smile, and no arm moves."""
    rule = P.get('smile')
    if not rule:
        return
    me = body.data
    S = body_points(me)
    roots = part_roots(me)
    count = np.bincount(roots)
    part = np.where(count[roots] < 100, roots, -1)
    T = ce.smile(S, rule, dict(P, _part=part))
    set_body_points(me, T)
    move = np.linalg.norm(T - S, axis=1)
    log(
        f'smile: {int((move > 1e-6).sum())} vertices move, {int(((move > 1e-6) & (part >= 0)).sum())} of loose parts, '
        f'largest {move.max():.4f}, lowest moved y {S[move > 1e-6, 1].min():.4f}'
    )


def mesh_edges(me):
    return [tuple(e.vertices) for e in me.edges]


def mouth_rim(body):
    """Gives the faces of the mouth slit the face attribute `rim`: the app gives each corner of a
    rim face the mean normal of the fur faces at its vertex with no crease angle, so the slit
    shades as the lips around it. The slit faces are the fur faces of the body in the box mouthRim.box (x
    half width, y range, z range, in the source) with a corner more than mouthRim.depth behind the front
    skin (the largest z of the points within mouthRim.near in x and y). The deep slit of the
    source shaded as a thick, wide, dark line."""
    rule = P.get('mouthRim')
    if not rule:
        return
    me = body.data
    S = body_points(me)
    hx, y0, y1, z0, z1 = rule['box']
    # The box is in the places of the source: its heights take the point edits (the longer shins
    # lift the head).
    y0, y1 = (
        float(y) for y in ce.map_points(np.array([[0, y0, 0.2], [0, y1, 0.2]], float), P)[:, 1]
    )
    loose = set(loose_vertices(me))
    inside = (
        (np.abs(S[:, 0]) < hx)
        & (S[:, 1] > y0)
        & (S[:, 1] < y1)
        & (S[:, 2] > z0)
        & (S[:, 2] < z1)
        & ~np.isin(np.arange(len(S)), list(loose))
    )
    ids = np.nonzero(inside)[0]
    Q = S[ids]
    front = np.array(
        [
            Q[
                (np.abs(Q[:, 0] - q[0]) < rule['near']) & (np.abs(Q[:, 1] - q[1]) < rule['near']), 2
            ].max()
            for q in Q
        ]
    )
    deep = np.zeros(len(S), bool)
    deep[ids[front - Q[:, 2] > rule['depth']]] = True
    flags = np.array(
        [
            p.material_index == 0
            and all(inside[v] for v in p.vertices)
            and any(deep[v] for v in p.vertices)
            for p in me.polygons
        ]
    )
    attr = me.attributes.get('rim') or me.attributes.new('rim', 'BOOLEAN', 'FACE')
    old = np.zeros(len(me.polygons), bool)
    attr.data.foreach_get('value', old)
    attr.data.foreach_set('value', old | flags)
    log(f'mouth rim: {int(flags.sum())} faces')


def round_balls(body, eyes):
    """Pulls the hidden back of each eyeball onto the sphere of the ball: each ball vertex more
    than ballRound degrees from the eye axis (the body direction (0.35, 0, 0.94), x mirrored on
    the right) and farther from the middle than the radius r of the fitted sphere moves in to r.
    The Tripo balls are not round (the back reaches 1.09 r), and the lid must lie farther from the
    middle than each ball vertex. The front of the ball, which shows, stays."""
    angle = P.get('ballRound')
    if angle is None:
        return
    me = body.data
    S = body_points(me)
    moved = 0
    for sign in (1.0, -1.0):
        roots = part_roots(me)
        ids = np.array([i for i in eyes if np.sign(S[roots == roots[i]][:, 0].mean()) == sign], int)
        q = S[ids]
        fit = np.linalg.lstsq(np.c_[2 * q, np.ones(len(q))], (q**2).sum(1), rcond=None)[0]
        c = fit[:3]
        r = float(np.sqrt(fit[3] + c @ c))
        g = np.array([0.35 * sign, 0.0, 0.94])
        g /= np.linalg.norm(g)
        v = q - c
        dist = np.linalg.norm(v, axis=1)
        far = (np.degrees(np.arccos(np.clip((v / dist[:, None]) @ g, -1, 1))) > angle) & (dist > r)
        S[ids[far]] = c + v[far] * (r / dist[far])[:, None]
        moved += int(far.sum())
        k = P.get('ballSphere')
        if k:
            # The front of the Tripo ball is not round: the pole stands out to 1.01 r and the ring
            # from 15 to 30 degrees about it lies at 0.95 r, so the reflection of the hall on it
            # showed as a wide glossy band. Each ball vertex then moves onto the sphere of k r
            # about c, so the ball shows one compact light.
            v = S[ids] - c
            S[ids] = c + v * (k * r / np.linalg.norm(v, axis=1))[:, None]
            log(
                f'round balls: the {len(ids)} ball vertices of side {sign:+.0f} move onto the sphere of '
                f'{k} r ({k * r:.5f}) about {np.round(c, 5).tolist()}'
            )
    set_body_points(me, S)
    log(f'round balls: {moved} hidden ball vertices move in to the sphere of their ball')


def leg_rows(body, rig):
    """Knee rows: each leg vertex within kneeRows.reach of the knee joint along the rest leg (and
    within kneeRows.radius of the line from the hip joint to the ankle joint) keeps the sum t of
    its thigh and shin shares from the automatic weights, and splits it as thigh t (1 - k) and
    shin t k, with k = smoothstep(-band, band) of the place along the leg past the knee joint
    (down the leg). The automatic weights gave a short blend that folded the back of the bent
    knee."""
    rule = P.get('kneeRows')
    if not rule:
        return
    me = body.data
    S = body_points(me)
    names = {g.index: g.name for g in body.vertex_groups}
    count = 0
    for side, sign in (('L', 1.0), ('R', -1.0)):
        bone = lambda n, side=side: (
            np.array(rig.data.bones[f'{n}_{side}'].head_local) @ sa.TO_BODY.T
        )
        hip, knee, ankle = bone('thigh'), bone('shin'), bone('foot')
        down = (ankle - hip) / np.linalg.norm(ankle - hip)
        for v in me.vertices:
            p = S[v.index]
            if sign * p[0] <= 0.01:
                continue
            d = float((p - knee) @ down)
            r = p - hip
            if abs(d) > rule['reach'] or np.linalg.norm(r - (r @ down) * down) > rule['radius']:
                continue
            row = {names[g.group]: g.weight for g in v.groups if g.weight > 0}
            t = row.pop(f'thigh_{side}', 0.0) + row.pop(f'shin_{side}', 0.0)
            if t <= 0:
                continue
            k = float(ce.smoothstep(-rule['band'], rule['band'], d))
            row[f'thigh_{side}'] = t * (1 - k)
            row[f'shin_{side}'] = t * k
            sa.set_weight_row(body, v.index, {n: w for n, w in row.items() if w > 1e-6})
            count += 1
    log(f'knee rows: {count} vertices, band {rule["band"]}')


def fused_ball(body, balls):
    """The eyeball of the side with no loose ball (fusedBall of the params): the source joins this
    ball to the rim of its socket, so it is a part of the head. The sphere of the loose ball of the
    other side, mirrored in x, is the first guess. Each round fits a sphere to the head vertices
    within `band` units of the sphere of the last round. The ball faces are the faces that a flood
    from the pole of the ball (the vertex of the most edges within the sphere) reaches through
    faces with each corner within `reach` radii of the middle. Gives the vertex set and the face
    set of the ball."""
    rule = P.get('fusedBall')
    if not rule or not balls:
        return set(), set()
    me = body.data
    S = body_points(me)
    c, r = sphere_fit(S[balls])
    c = c * [-1.0, 1.0, 1.0]
    head = np.setdiff1d(np.arange(len(S)), loose_vertices(me))
    for _ in range(rule.get('rounds', 4)):
        d = np.abs(np.linalg.norm(S[head] - c, axis=1) - r)
        c, r = sphere_fit(S[head[d < rule['band']]])
    edges = np.empty(len(me.edges) * 2, int)
    me.edges.foreach_get('vertices', edges)
    valence = np.bincount(edges, minlength=len(S))
    inside = head[np.linalg.norm(S[head] - c, axis=1) < rule['reach'] * r]
    pole = int(inside[valence[inside].argmax()])
    ok = np.linalg.norm(S - c, axis=1) < rule['reach'] * r
    vert_faces = {}
    for p in me.polygons:
        for v in p.vertices:
            vert_faces.setdefault(v, []).append(p.index)
    faces, stack = set(), [pole]
    seen = {pole}
    while stack:
        v = stack.pop()
        for f in vert_faces.get(v, []):
            vs = me.polygons[f].vertices
            if f in faces or not all(ok[u] for u in vs):
                continue
            faces.add(f)
            for u in vs:
                if u not in seen:
                    seen.add(u)
                    stack.append(u)
    verts = {v for f in faces for v in me.polygons[f].vertices}
    log(
        f'fused ball: middle {np.round(c, 4).tolist()}, radius {r:.4f}, pole {pole} with '
        f'{int(valence[pole])} edges, {len(faces)} faces, {len(verts)} vertices'
    )
    return verts, faces


def sphere_fit(q):
    """The middle and the radius of the least-squares sphere through the points q."""
    fit = np.linalg.lstsq(np.c_[2 * q, np.ones(len(q))], (q**2).sum(1), rcond=None)[0]
    return fit[:3], float(np.sqrt(fit[3] + fit[:3] @ fit[:3]))


def ring_walk(e0, face):
    """Walks an edge ring from the edge e0 into `face`, across each quad to its opposite edge.
    Gives the edges after e0 and the end: the triangle where the walk stops, or 'closed' when the
    walk comes back to e0."""
    edges, e = [], e0
    while True:
        if len(face.verts) != 4:
            return edges, face
        loop = next(lp for lp in face.loops if lp.edge is e)
        opposite = loop.link_loop_next.link_loop_next.edge
        if opposite is e0:
            return edges, 'closed'
        edges.append(opposite)
        others = [f for f in opposite.link_faces if f is not face]
        if len(others) != 1:
            raise SystemExit(f'The edge ring from edge {e0.index} meets a border.')
        e, face = opposite, others[0]


def seed_rings(body):
    """Edge ring Subdivide of the arm bands of params ringSeeds. Each band of the badger elbow is a
    ring of quads around the arm that goes through one triangle, so the loop finder of subdivide()
    finds no closed loop there. The ring starts at the edge along the arm (|dx| at least 0.7 of
    its length) whose middle is nearest to the seed (mirrored in x for the right arm), and the walk
    must end at the same triangle in both directions. The cut goes through the two ring edges of
    that triangle, so the triangle becomes a smaller triangle and a quad, and the new loop closes."""
    me = body.data
    for spec in P.get('ringSeeds', []):
        for sign, side in ((1.0, 'L'), (-1.0, 'R')):
            bm = bmesh.new()
            bm.from_mesh(me)
            bm.edges.ensure_lookup_table()
            S = np.array([rings.body(v.co) for v in bm.verts])
            seed = np.array(spec['seed']) * (sign, 1, 1)
            best, e0 = None, None
            for e in bm.edges:
                a, b = S[e.verts[0].index], S[e.verts[1].index]
                d = b - a
                if abs(d[0]) < 0.7 * np.linalg.norm(d):
                    continue
                gap = np.linalg.norm((a + b) / 2 - seed)
                if best is None or gap < best:
                    best, e0 = gap, e
            if best > spec.get('reach', 0.004):
                raise SystemExit(f'No arm edge within reach of the ring seed {seed.tolist()}.')
            faces = list(e0.link_faces)
            one, end_one = ring_walk(e0, faces[0])
            if end_one == 'closed':
                ring = [e0] + one
            else:
                two, end_two = ring_walk(e0, faces[1])
                if end_two is not end_one:
                    raise SystemExit(f'The ring of the seed {seed.tolist()} ends at two triangles.')
                ring = two[::-1] + [e0] + one
            tris = sum(len(f.verts) == 3 for f in bm.faces)
            bmesh.ops.subdivide_edges(bm, edges=ring, cuts=spec['cuts'], use_grid_fill=True)
            after = sum(len(f.verts) == 3 for f in bm.faces)
            bm.to_mesh(me)
            bm.free()
            log(
                f'seed ring {side} at {np.round(seed, 4).tolist()}: {len(ring)} edges, '
                f'{spec["cuts"]} cuts, end {end_one if end_one == "closed" else "triangle"}, '
                f'triangles {tris} -> {after}'
            )
    me.update()


def bead_eyes(body, rig, domes):
    """Places the eye objects of the app bead eyes (se.place_eyes()): the middle of each eye is the
    point of the face under its dome (a ray from the front of the dome back along its axis to the
    head surface), moved `out` units along the axis and `down` units down, so that the whole oval
    shows. The direction is the axis of the dome. Both go from the rest to the bind with the head
    bone. The size is the head height H of the body in units times beadEyes.size."""
    import body_eyes as se
    from mathutils.bvhtree import BVHTree

    rule = P['beadEyes']
    me = body.data
    co = np.array([v.co[:] for v in me.vertices])
    loose = set(loose_vertices(me))
    bvh = BVHTree.FromPolygons(
        [tuple(v) for v in co], [p.vertices[:] for p in me.polygons if p.vertices[0] not in loose]
    )
    rest = np.array(rig.data.bones['head'].matrix_local)
    bind = se.bind_worlds(rig)['head']
    move = bind @ np.linalg.inv(rest)
    eyes = {}
    for side, (c, a) in domes.items():
        cb = sa.TO_BODY.T @ c
        ab = sa.TO_BODY.T @ a
        hit = bvh.ray_cast(Vector((cb + 0.04 * ab).tolist()), Vector((-ab).tolist()), 0.1)
        face = np.array(hit[0][:]) if hit[0] is not None else cb
        mid = face + rule['out'] * ab - np.array([0, 0, rule['down']])
        eyes[side] = (
            (move @ np.r_[mid, 1])[:3].tolist(),
            (move[:3, :3] @ ab).tolist(),
            rule['size'] * P['eyeSize'],
        )
    se.place_eyes(rig, body, eyes)
    log(
        'bead eyes: middles and directions in the bind',
        {
            k: (np.round(v[0], 4).tolist(), np.round(v[1], 3).tolist(), round(v[2], 4))
            for k, v in eyes.items()
        },
    )


def round_lids(body, lid_frames):
    """Makes each eye opening rounder: the skin of the upper lid turns up and the skin of the lower
    lid turns down, about the hinge h through the middle c of the ball (the frames of
    lid_frames()), most in the middle of the opening and not at its corners. For each head vertex
    of the side with d = P - c (no eyeball, no loose part), psi = atan2(d . u, d . g), lam =
    atan2(d . h, d . g), and |d| in ball radii r, the share is ss(psi0, psi1, |psi|) * (1 -
    ss(psi2, psi3, |psi|)) * (1 - ss(r0, r1, |d| / r)) * (1 - ss(l0, l1, |lam - lamMid|)), with
    lamMid mirrored on the right side. A vertex above the eye axis turns up by angle * share, and a
    vertex below it turns down. A turn about c keeps the distance from c, so no vertex goes into the
    ball."""
    rule = P.get('lidRound')
    if not rule or not rule.get('angle'):
        return
    me = body.data
    frames, _ = lid_frames(body)
    co = np.array([v.co[:] for v in me.vertices])
    keep = set(loose_vertices(me))
    ang = np.radians(rule['angle'])
    out = co.copy()
    report = {}
    for side, sign in (('L', 1.0), ('R', -1.0)):
        f = frames[side]
        c, r, g, u, h = f['c'], f['r'], f['g'], f['u'], f['h']
        d = co - c
        n = np.linalg.norm(d, axis=1)
        psi = np.degrees(np.arctan2(d @ u, d @ g))
        lam = np.degrees(np.arctan2(d @ h, d @ g))
        p0, p1, p2, p3 = rule['psi']
        r0, r1 = rule['reach']
        l0, l1 = rule['lam']
        mid = rule.get('lamMid', 0.0) * sign
        w = (
            ce.smoothstep(p0, p1, np.abs(psi))
            * (1 - ce.smoothstep(p2, p3, np.abs(psi)))
            * (1 - ce.smoothstep(r0, r1, n / r))
            * (1 - ce.smoothstep(l0, l1, np.abs(lam - mid)))
        )
        w[[i for i in range(len(co)) if i in keep or sign * co[i, 0] <= 0]] = 0
        w[d @ g < 0] = 0
        moved = 0
        for i in np.nonzero(w > 1e-4)[0]:
            # A turn about h by +angle takes a point down (lower_lids()).
            out[i] = c + rot(h, -np.sign(psi[i]) * ang * w[i]) @ (co[i] - c)
            moved += 1
        report[side] = {
            'moved': moved,
            'largest': round(float(np.linalg.norm(out - co, axis=1).max()), 4),
        }
    for v, p_ in zip(me.vertices, out):
        v.co = p_.tolist()
    me.update()
    log(f'round lids: {rule["angle"]} deg, {report}')


def belly_key(body, rig):
    """The key `bind_belly`: relaxes the posed bind of the lower belly along the normals, as the
    fox and the fox (assets/models/wolf/README.md, "Belly"), then moves the lower belly
    forward (the fox "Lap"). S: each vertex with rest z (Blender) from lo to hi, rest y below 0,
    theta = atan2(|x|, -y) at most 60 degrees, and a distance from the z axis below 0.2. Each
    round: P[i] += 0.5 ((mid - P[i]) . n[i]) n[i] for each i of S at the same time, with mid the
    middle of the mean of the edge neighbors above and the mean of those below (rest z more than
    0.01 apart), and n the vertex normal of the bind before the key. Then each vertex of S moves
    along -y (forward) by lap * ss(a, b, zb) * (1 - ss(c, d, zb)) * (1 + cos(pi theta / 60)) / 2,
    with zb its bind z."""
    rule = P.get('belly')
    if not rule:
        return
    sys.path.insert(0, os.path.join(ROOT, 'tools', 'rig', 'blender'))
    import bind_edit as be

    me = body.data
    rest = np.array([v.co[:] for v in me.vertices])
    lo, hi = rule['z']
    theta = np.degrees(np.arctan2(np.abs(rest[:, 0]), -rest[:, 1]))
    S = np.nonzero(
        (rest[:, 2] >= lo)
        & (rest[:, 2] <= hi)
        & (rest[:, 1] < 0)
        & (theta <= 60)
        & (np.hypot(rest[:, 0], rest[:, 1]) < 0.2)
    )[0]
    restore = be.pose_bind(body, rig)
    Pb = be.bind_points(body)
    ev = body.evaluated_get(bpy.context.evaluated_depsgraph_get())
    em = ev.to_mesh()
    normals = np.array([v.normal[:] for v in em.vertices])
    ev.to_mesh_clear()
    nbr = {i: [] for i in S}
    for e in me.edges:
        a, b = e.vertices
        if a in nbr:
            nbr[a].append(b)
        if b in nbr:
            nbr[b].append(a)
    crotch = rule.get('crotch')

    def smooth_crotch(X, zr, rounds):
        """The raised thighs fold the faces of the crotch in the bind. A Laplacian smooth of the
        bind of the chosen vertices C unfolds them: each round moves each vertex of C by lam
        times the mean of its edge neighbors less its place, all at the same time."""
        C = np.nonzero(
            (rest[:, 2] >= zr[0])
            & (rest[:, 2] <= zr[1])
            & (np.abs(rest[:, 0]) < crotch['x'])
            & (rest[:, 1] < crotch['y'])
        )[0]
        around = {i: [] for i in C}
        for e in me.edges:
            a, b = e.vertices
            if a in around:
                around[a].append(b)
            if b in around:
                around[b].append(a)
        for _ in range(rounds):
            new = X.copy()
            for i in C:
                new[i] = X[i] + crotch['lam'] * (X[around[i]].mean(0) - X[i])
            X = new
        log(f'crotch: {len(C)} vertices, {rounds} rounds of {crotch["lam"]}')
        return X, C

    X = Pb.copy()
    moved = S
    if crotch:
        X, C = smooth_crotch(X, crotch['z'], crotch['rounds'])
        moved = np.union1d(S, C)
        if crotch.get('rim'):
            # The faces of the crotch take the face attribute rim: the app gives each corner the
            # mean of the normals of the fur faces at its vertex with no crease angle, so the fold
            # of the seated crotch shades smooth.
            inside = np.zeros(len(me.vertices), bool)
            inside[C] = True
            flags = np.array([inside[list(p.vertices)].all() for p in me.polygons])
            attr = me.attributes.get('rim') or me.attributes.new('rim', 'BOOLEAN', 'FACE')
            attr.data.foreach_set('value', flags)
            log(f'crotch rim: {int(flags.sum())} faces')
    for _ in range(rule.get('rounds', 4)):
        new = X.copy()
        for i in S:
            up = [j for j in nbr[i] if rest[j, 2] > rest[i, 2] + 0.01]
            down = [j for j in nbr[i] if rest[j, 2] < rest[i, 2] - 0.01]
            if not up or not down:
                continue
            mid = (X[up].mean(0) + X[down].mean(0)) / 2
            n = normals[i]
            new[i] = X[i] + 0.5 * ((mid - X[i]) @ n) * n
        X = new
    if 'lap' in rule:
        a, b, c, d = rule['lapBand']
        zb = Pb[moved, 2]
        th = np.degrees(np.arctan2(np.abs(rest[moved, 0]), -rest[moved, 1]))
        w = (
            ce.smoothstep(a, b, zb)
            * (1 - ce.smoothstep(c, d, zb))
            * (1 + np.cos(np.pi * np.minimum(th, 60) / 60))
            / 2
        )
        X[moved, 1] -= rule['lap'] * w
    if crotch and 'after' in crotch:
        X, C2 = smooth_crotch(X, crotch['after'], crotch['afterRounds'])
        moved = np.union1d(moved, C2)
    move = X - Pb
    count = be.add_bind_move(body, rig, move, 'bind_belly')
    restore()
    n = np.linalg.norm(move, axis=1)
    log(
        f'belly key: {count} vertices move, largest {n.max():.4f}, mean {n[S].mean():.4f}, bind z {Pb[S, 2].min():.3f} to {Pb[S, 2].max():.3f}'
    )


def build_rig(rm):
    """build_armature() of body_armature.py with a palm for each side: the palm of the config
    turned by the paw turn of the side about its rest forearm axis. With hingeTurn of the params,
    the elbow axis of a side turns about its bind upper arm by that angle in degrees."""
    config = CONFIG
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
        _f, axis = ce.paw_axis(config['joints'], side)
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


def lid_frames(body, edge_samples=True):
    """The frame of each eye in the Blender axes: the middle c and radius r of the sphere of the
    ball, the open eye g (the mean direction of the ball points that a ray from outside the head
    reaches), u (+Z made square to g), and the hinge h = u x g. Also the BVH of the head surface
    (no eye, no loose part) and the ball faces of each side. With edge_samples False, the ball
    points are only the corners of the ball faces (corner_lid_frames())."""
    from mathutils.bvhtree import BVHTree

    me = body.data
    eye = np.zeros(len(me.polygons), bool)
    me.attributes['eye'].data.foreach_get('value', eye)
    loose = set(loose_vertices(me))
    co = np.array([v.co[:] for v in me.vertices])
    head = [p.vertices[:] for p in me.polygons if not eye[p.index] and p.vertices[0] not in loose]
    bvh = BVHTree.FromPolygons([tuple(v) for v in co], head)
    out = {}
    for side, sign in (('L', 1.0), ('R', -1.0)):
        faces = [p.index for p in me.polygons if eye[p.index] and sign * co[p.vertices[0], 0] > 0]
        ids = sorted({v for f in faces for v in me.polygons[f].vertices})
        q = co[ids]
        fit = np.linalg.lstsq(np.c_[2 * q, np.ones(len(q))], (q**2).sum(1), rcond=None)[0]
        c = fit[:3]
        r = float(np.sqrt(fit[3] + c @ c))
        seen = []
        # A ball can have few vertices in its small opening, so the samples are the corners, the
        # face middles, and the edge middles of the ball faces. corner_lid_frames() uses only the
        # corners.
        samples = [q]
        for f_ in faces if edge_samples else []:
            pts = co[list(me.polygons[f_].vertices)]
            samples.append(pts.mean(0)[None])
            samples.append((pts + np.roll(pts, 1, axis=0)) / 2)
        for v in np.vstack(samples):
            d = (v - c) / np.linalg.norm(v - c)
            hit = bvh.ray_cast(Vector((v + 1e-4 * d).tolist()), Vector(d.tolist()), 1.0)
            if hit[0] is None:
                seen.append(d)
        g = np.mean(seen, axis=0)
        g /= np.linalg.norm(g)
        u = np.array([0.0, 0.0, 1.0]) - g[2] * g
        u /= np.linalg.norm(u)
        h = np.cross(u, g)
        seen = np.array(seen)
        psi = np.degrees(np.arctan2(seen @ u, seen @ g))
        lam = np.degrees(np.arcsin(np.clip(seen @ h, -1, 1)))
        out[side] = {
            'c': c,
            'r': r,
            'g': g,
            'u': u,
            'h': h,
            'faces': faces,
            'psi': (psi.min(), psi.max()),
            'lam': (lam.min(), lam.max()),
            'seen': len(seen),
            'balls': len(q),
        }
    return out, bvh


def corner_lid_frames(body):
    """The frames of lid_frames() with the corners of the ball faces as the only ball points."""
    return lid_frames(body, edge_samples=False)


def arm_row(x, R):
    ctl = np.array(R['control'])
    # The control rows hold x of the source: an arm of the edit armStretch maps back.
    xs = float(arm_source_x(x, P))
    clav, elbow, wrist = (float(np.interp(xs, ctl[:, 0], ctl[:, k])) for k in (1, 2, 3))
    rest = 1 - clav - elbow - wrist
    row = {
        n: w * rest for n, w in segments(x, 'upper_arm' if x < R['elbow'] else 'forearm', R).items()
    }
    for name, w in (('clavicle', clav), ('elbow', elbow), ('wrist', wrist)):
        if w > 0:
            row[name] = w
    return row


def paw_size(body):
    """Scales the front paws with the edit `paw` of redits.py (the edits of params.json with
    `after`). The step comes after the automatic weights and before the exact rows, so the
    automatic weights stay those of the mesh with the paws of the source, and the wrist and
    knuckle rows take the edited paw and the knuckle joint of the config (moved by the same edit)."""
    edits = [e for e in P.get('edits', []) if 'after' in e]
    if not edits:
        return
    me = body.data
    S = body_points(me)
    T = ce.map_points(S, dict(P, edits=edits))
    set_body_points(me, T)
    move = np.linalg.norm(T - S, axis=1)
    for sign, side in ((1, 'L'), (-1, 'R')):
        moved = (move > 1e-6) & (sign * S[:, 0] > 0)
        log(
            f'paw size {side}: {int(moved.sum())} vertices move, largest {move[moved].max():.4f}, '
            f'lowest moved |x| {np.abs(S[moved, 0]).min():.4f}, tip |x| {np.abs(S[:, 0]).max():.4f} -> {np.abs(T[:, 0]).max():.4f}'
        )


def face_rows(body):
    """Face rows (faceRows of the params): each vertex above faceRows.y with a head share keeps
    its ear shares and gives each other share to head. Bone heat gave the chin and the snout disc
    shares of the clavicles and the neck (the head hangs over the shoulders), so the face moved
    with the shoulders, and body-module found no snout vertex with the row head 1."""
    rule = P.get('faceRows')
    if not rule:
        return
    me = body.data
    S = body_points(me)
    names = {g.index: g.name for g in body.vertex_groups}
    count = 0
    for v in me.vertices:
        if S[v.index, 1] <= rule['y']:
            continue
        row = {names[g.group]: g.weight for g in v.groups if g.weight > 0}
        if row.get('head', 0.0) <= 0 or set(row) <= {'head', 'ear_L', 'ear_R'}:
            continue
        new = {k: w for k, w in row.items() if k in ('ear_L', 'ear_R')}
        new['head'] = sum(w for k, w in row.items() if k not in new)
        sa.set_weight_row(body, v.index, new)
        count += 1
    log(f'face rows: {count} vertices above y {rule["y"]}')


def sit_key(body, rig):
    """The key `bind_sit`: puts the underside of the haunch behind the hip joints onto the plane of
    the thigh underside, so that the haunch rests on the seat (`sit_move()` of
    tools/rig/blender/bind_edit.py with the rule `sit` of the params). The log gives each moved vertex
    with its move on z, in units."""
    import bind_edit as be

    restore = be.pose_bind(body, rig)
    move, facts = be.sit_move(body, rig, P['sit'])
    count = be.add_bind_move(body, rig, move, 'bind_sit')
    restore()
    moved = np.nonzero(move[:, 2])[0]
    log(
        f'sit key: {count} vertices move, down at most {-move[:, 2].min():.4f}; hip y '
        f'{facts["hipY"]:.4f}, thigh plane z {facts["plane"]:.4f}, back y {facts["back"]:.4f}, '
        f'lowest point over the seat z {facts["lowBefore"]:.4f} to {facts["lowAfter"]:.4f}'
    )
    log('sit moves:', ' '.join(f'{i}:{move[i, 2]:.4f}' for i in moved))


def skin_weights(body, rig):
    """The deform bones of the rig, and the weight of each vertex on each bone (vertices x bones),
    normalized to a sum of 1, as the export reads them."""
    bones = [b.name for b in rig.data.bones if b.use_deform]
    col = {name: k for k, name in enumerate(bones)}
    names = {g.index: g.name for g in body.vertex_groups}
    w = np.zeros((len(body.data.vertices), len(bones)))
    for v in body.data.vertices:
        for g in v.groups:
            if names[g.group] in col:
                w[v.index, col[names[g.group]]] += g.weight
    return bones, w / np.maximum(w.sum(axis=1, keepdims=True), 1e-12)


def fold_triangles(bind, posed, linear, corners):
    """The triangles that the skin turns over: the posed normal is more than 90 degrees from the
    bind normal moved by the mean skin turn of the three corners, as `pnpm fold-probe` tests it."""
    a = np.cross(
        bind[corners[:, 1]] - bind[corners[:, 0]], bind[corners[:, 2]] - bind[corners[:, 0]]
    )
    b = np.cross(
        posed[corners[:, 1]] - posed[corners[:, 0]], posed[corners[:, 2]] - posed[corners[:, 0]]
    )
    moved = np.einsum('tij,tj->ti', linear[corners].mean(axis=1), a)
    return np.nonzero((moved * b).sum(axis=1) < 0)[0]


def untangle(bind, posed, linear, corners, free, rule):
    """Moves the free vertices of a posed skin so that each triangle keeps its side. The side of a
    triangle is r = (m . n) / (m . m), with m the bind normal moved by the mean skin turn of its
    corners (`fold_triangles()`) and n the posed normal, both with the length of twice the area. A
    triangle with r below `eps` pulls each of its free corners along the gradient of r, times
    `eps` - r. Each round sums the pulls of each vertex, and moves the vertices by `step` units
    times the pull of each one over the largest pull, so the vertex with the largest pull moves by
    `step`. The total move of each vertex is clipped to `clip` units (one number, or one number for
    each vertex). The rounds stop when no triangle is below `eps`, or after `rounds` rounds. A fixed
    number of plain rounds, so the move is the same in each run."""
    a = np.cross(
        bind[corners[:, 1]] - bind[corners[:, 0]], bind[corners[:, 2]] - bind[corners[:, 0]]
    )
    m = np.einsum('tij,tj->ti', linear[corners].mean(axis=1), a)
    scale = (m * m).sum(axis=1)
    keep = free[corners].any(axis=1) & (scale > 1e-14)
    tris, m, scale = corners[keep], m[keep], scale[keep]
    X = posed.copy()
    eps, step, clip = rule['eps'], rule['step'], rule['clip']
    # `clip` is one number, or one number for each vertex.
    clip = np.broadcast_to(np.asarray(clip, float), (len(X),))
    for _ in range(rule['rounds']):
        u, v = X[tris[:, 1]] - X[tris[:, 0]], X[tris[:, 2]] - X[tris[:, 0]]
        r = (m * np.cross(u, v)).sum(axis=1) / scale
        low = r < eps
        if not low.any():
            break
        k = ((eps - r[low]) / scale[low])[:, None]
        pull1, pull2 = np.cross(v[low], m[low]) * k, np.cross(m[low], u[low]) * k
        pull = np.zeros_like(X)
        np.add.at(pull, tris[low, 1], pull1)
        np.add.at(pull, tris[low, 2], pull2)
        np.add.at(pull, tris[low, 0], -pull1 - pull2)
        pull[~free] = 0
        top = np.linalg.norm(pull, axis=1).max()
        if top <= 0:
            break
        X += pull * (step / top)
        d = X - posed
        n = np.linalg.norm(d, axis=1)
        over = n > clip
        X[over] = posed[over] + d[over] * (clip[over] / n[over])[:, None]
    return X


def keep_volume(bind_points, posed, bind, posed_worlds, rig, side, share, corners, keep):
    """Moves the posed vertices of a bent elbow back out, so that each one keeps at least the share
    keep['share'] of its bind distance from the arm line (the upper arm and the forearm of the
    side, the nearest point of the two bone lines). A vertex that is nearer moves out from its
    nearest point. The moves take keep['passes'] = [grow, plain] passes of a mean with the neighbors
    of the triangles, so that the crease does not show a step: a grow pass lifts only a vertex whose
    mean move is longer, so the peak stays, and a plain pass sets each mean. Then the share of the
    vertex in the region
    (`share`, 0 to 1), and each move is clipped to keep['clip'] units. The skin of the inner elbow of
    the Tripo rabbit lost up to 40 % of its bind distance at the rest bend of 106°, with no
    triangle turned over (assets/models/rabbit/README.md, "Elbow")."""

    def lines(worlds):
        out = []
        for part in ('upper_arm', 'forearm'):
            name = f'{part}_{side}'
            m = worlds[name]
            head = m[:3, 3]
            out.append(
                (head, head + m[:3, 1] / np.linalg.norm(m[:3, 1]) * rig.data.bones[name].length)
            )
        return out

    def nearest(X, segments):
        best = np.full(len(X), np.inf)
        foot = np.zeros_like(X)
        for a, b in segments:
            u = b - a
            t = np.clip(((X - a) @ u) / (u @ u), 0, 1)
            p = a + t[:, None] * u
            d = np.linalg.norm(X - p, axis=1)
            closer = d < best
            best[closer], foot[closer] = d[closer], p[closer]
        return best, foot

    bind_d, _ = nearest(bind_points, lines(bind))
    posed_d, foot = nearest(posed, lines(posed_worlds))
    need = np.clip(keep['share'] * bind_d - posed_d, 0, None) * (share > 0)
    out = (posed - foot) / np.maximum(posed_d, 1e-9)[:, None]
    move = need[:, None] * out
    edges = np.concatenate([corners[:, [0, 1]], corners[:, [1, 2]], corners[:, [2, 0]]])
    edges = np.unique(np.sort(edges, axis=1), axis=0)
    count = np.bincount(edges.ravel(), minlength=len(posed)).astype(float)
    grow, plain = keep['passes']
    for k in range(grow + plain):
        total = np.zeros_like(move)
        np.add.at(total, edges[:, 0], move[edges[:, 1]])
        np.add.at(total, edges[:, 1], move[edges[:, 0]])
        mean = 0.5 * move + 0.5 * total / np.maximum(count, 1)[:, None]
        if k < grow:
            # A grow pass lifts only the vertices whose mean is longer, so the peak stays.
            longer = np.linalg.norm(mean, axis=1) > np.linalg.norm(move, axis=1)
            move[longer] = mean[longer]
        else:
            move = mean
    move *= share[:, None]
    n = np.linalg.norm(move, axis=1)
    over = n > keep['clip']
    move[over] *= (keep['clip'] / n[over])[:, None]
    return posed + move


#: The roots of the names of the clavicle and the arm bones of a side, for `raise_key()`.
ARM_ROOTS = ('clavicle', 'upper_arm', 'forearm', 'elbow', 'wrist', 'hand', 'fingers', 'digit')


def raise_key(body, rig):
    """The corrective shapes `arm_raise_<side>` of a raised arm (design 4.4, "Rig file"), one for
    each entry of `raise` of the params, in its order: `arm_raise_<side>`, then
    `arm_raise_<side>2`. An entry gives the side, the turn of the upper arm in the axes of the chest
    (`turn`, w x y z in Blender axes: the pose of the shape and its turn in the export), the turns
    of other bones in the same axes (`pose`, such as the clavicles, the hips, and the head of the
    play), the fade in degrees, and the values of `untangle()`: `rounds`, `eps`, `step`, and the
    largest move of a vertex in the pose `clip` (units).

    The step poses the bind: each bone of `pose` and the upper arm take their world turns from the
    bind, each other bone keeps its turn in its parent, and the arm segments follow the rule of the
    app (`drive_segments()`). Each bone moves the bind by its turn from the bind, as the app skins
    the body. `untangle()` then moves the vertices with a weight on the clavicle or the arm of the
    side, until no triangle is turned over (`fold_triangles()`). The inverse of the posed skin
    blend of each vertex turns the move back into the bind, and the inverse of the bind skin blend
    into the rest, so that the export bakes the move of the key in the bind (`export_rig.py`). The
    key has the value 0, and the mesh property of its name gives the side, the turn, and the fade.
    An entry with `bone` (`forearm` or `hand`, `BodyRaise.bone`) takes its weight from the turn of
    that bone: `turn` is then the turn of the forearm from the upper arm, or of the paw from the
    forearm, and `pose` gives the turns of all posed bones, with the upper arm. The property then
    also gives the bone. `region` (the roots of `ARM_ROOTS` when not given) names the bones of the
    side whose weight lets a vertex move, such as `hand` and `fingers` for a shape of the paw alone.
    An entry with `stack` true starts from the skin with the keys before it of the same side at
    their weights at its turn (`raise_share()`), because the app adds the shapes, so that a key
    between two others does not move the skin twice. With no `stack`, the fit starts from the bind.
    With `clipShare`, the move limit of a vertex goes from `clipLow` (0 when not given) at no share
    of the side to `clip` at the share `clipShare` and more, so that the move fades out toward the
    other side. `minMove` (0 when not given) drops the moves of the pose up to that length, so that
    the key holds fewer vertices. The step uses no random number."""
    rules = P.get('raise')
    if not rules:
        return
    import bind_edit as be

    me = body.data
    cm = P['metersPerUnit'] * 100
    restore = be.pose_bind(body, rig)
    bind_points = be.bind_points(body)
    to_bind = be.skin_turns(body, rig)
    bind, sheet = sa.pose_worlds(rig), sa.sheet_worlds(rig)
    bones, w = skin_weights(body, rig)
    corners, _ = be.triangles(me)
    if me.shape_keys is None:
        body.shape_key_add(name='Basis', from_mix=False)
    basis = np.array([v.co[:] for v in me.shape_keys.reference_key.data])
    seen = {'L': 0, 'R': 0}
    fitted = []
    for rule in rules:
        side = rule['side']
        seen[side] += 1
        name = f'arm_raise_{side}' + (str(seen[side]) if seen[side] > 1 else '')
        turns = {}
        own = {} if rule.get('bone') else {f'upper_arm_{side}': rule['turn']}
        for bone, q in {**rule.get('pose', {}), **own}.items():
            world = sa.quat_matrix(q) @ bind[bone][:3, :3]
            turns[bone] = sa.TO_BODY @ world @ sheet[bone][:3, :3].T @ sa.TO_BODY.T
        be.pose_bind(body, rig)
        sa.set_world_turns(rig, turns, sheet)
        sa.drive_segments(rig)
        posed_worlds = sa.pose_worlds(rig)
        skin = np.array([posed_worlds[b] @ np.linalg.inv(bind[b]) for b in bones])
        linear = np.einsum('nb,bij->nij', w, skin[:, :3, :3])
        # With `stack`, the keys before this one of the side take their weights at the turn of this
        # entry, as the app adds them in the bind before the skin, and the fit starts from there.
        shapes = np.zeros_like(bind_points)
        stacked = []
        for before in fitted if rule.get('stack') else []:
            if before['side'] == side:
                # A key of the upper arm reads the upper arm, and a key of a bone that bone. The pose
                # of a key of the upper arm keeps the bind turns of the forearm and the paw, so a key
                # of a bone before it takes no weight there.
                share = 0.0
                if before['bone'] is None:
                    own = rule['pose'][f'upper_arm_{side}'] if rule.get('bone') else rule['turn']
                    share = raise_share(own, before['turn'], before['fade'])
                elif rule.get('bone') == before['bone']:
                    share = raise_share(rule['turn'], before['turn'], before['fade'])
                shapes += share * before['move']
                stacked.append(f'{before["name"]} {share:.2f}')
        posed = np.einsum('nij,nj->ni', linear, bind_points + shapes) + w @ skin[:, :3, 3]
        arm = [
            k
            for k, b in enumerate(bones)
            if b.endswith(f'_{side}') and b.startswith(tuple(rule.get('region', ARM_ROOTS)))
        ]
        free = w[:, arm].sum(axis=1) > 0
        limit = rule['clip']
        if 'clipShare' in rule:
            # The move limit of a vertex falls with its share of the side below `clipShare`.
            low = rule.get('clipLow', 0.0)
            share = np.clip(w[:, arm].sum(axis=1) / rule['clipShare'], 0, 1)
            limit = low + (rule['clip'] - low) * share
        start = posed
        if 'keep' in rule:
            region_share = np.clip(w[:, arm].sum(axis=1), 0, 1)
            start = keep_volume(
                bind_points,
                posed,
                bind,
                posed_worlds,
                rig,
                side,
                region_share,
                corners,
                rule['keep'],
            )
            limit = np.maximum(limit, rule['keep']['clip'])
        X = untangle(bind_points, start, linear, corners, free, dict(rule, clip=limit))
        first, after = (
            f[free[corners[f]].any(axis=1)]
            for f in (fold_triangles(bind_points, p, linear, corners) for p in (posed, X))
        )
        # `minMove` drops each move of the pose below that length (units), so the key holds fewer
        # vertices.
        ids = np.nonzero(np.linalg.norm(X - posed, axis=1) > rule.get('minMove', 0))[0]
        in_bind = np.linalg.solve(linear[ids], (X - posed)[ids][:, :, None])[:, :, 0]
        in_rest = np.linalg.solve(to_bind[ids], in_bind[:, :, None])[:, :, 0]
        move = np.zeros_like(bind_points)
        move[ids] = in_bind
        fitted.append(
            {
                'name': name,
                'side': side,
                'bone': rule.get('bone'),
                'turn': rule['turn'],
                'fade': rule['fade'],
                'move': move,
            }
        )
        block = body.shape_key_add(name=name, from_mix=False)
        block.value = 0.0
        co = basis.copy()
        co[ids] += in_rest
        block.data.foreach_set('co', co.ravel())
        me[name] = {
            'side': side,
            'turn': [float(x) for x in rule['turn']],
            'fade': [float(x) for x in rule['fade']],
            **({'bone': rule['bone']} if rule.get('bone') else {}),
        }
        posed_move = np.linalg.norm((X - posed)[ids], axis=1) if len(ids) else np.zeros(1)
        bind_move = np.linalg.norm(in_bind, axis=1) if len(ids) else np.zeros(1)
        log(
            f'{name}: {len(first)} triangles of the side turn over in the pose, {len(after)} after '
            f'the untangle; {len(ids)} vertices move, in the pose at most {posed_move.max() * cm:.2f} '
            f'cm (mean {posed_move.mean() * cm:.2f} cm), in the bind at most '
            f'{bind_move.max() * cm:.2f} cm; left at '
            f'{np.round(bind_points[corners[after]].mean(axis=1), 3).tolist()}'
            + (f'; on top of {", ".join(stacked)}' if stacked else '')
        )
    restore()
    me.update()


def raise_share(turn, at, fade):
    """The weight of a key `arm_raise_*` with the turn `at` and the fade `fade` (degrees) at the
    turn `turn` of the bone of the key, both w x y z: `raiseWeight()` of packages/core/src/models/body-rig.ts."""
    dot = min(1.0, abs(float(np.dot(np.asarray(turn, float), np.asarray(at, float)))))
    angle = 2 * np.degrees(np.arccos(dot))
    full, none = fade
    t = min(1.0, max(0.0, (none - angle) / (none - full)))
    return t * t * (3 - 2 * t)


def point_edits(body):
    me = body.data
    S = body_points(me)
    tail = np.zeros(len(S), bool)
    tail[tail_vertices(me)] = True
    roots = part_roots(me)
    count = np.bincount(roots)
    eye_side = np.zeros(len(S))
    for r in np.unique(roots[count[roots] < 100]):
        ids = roots == r
        eye_side[ids] = np.sign(S[ids, 0].mean())
    part = np.where(count[roots] < 100, roots, -1)
    T = ce.map_points(S, P, tail, eye_side=eye_side, part=part)
    set_body_points(me, T)
    log(
        'point edits',
        [e['kind'] for e in P.get('edits', [])],
        'largest move',
        round(float(np.linalg.norm(T - S, axis=1).max()), 4),
    )


def limb_loops(
    bm, kind, sign, arm_x=0.07, arm_y=(0.55, 0.72), arm_z=(None, None), leg_y=0.45, leg_z=-0.06
):
    """The closed edge loops around the arm or the leg (`kind`) of the side `sign`, with the
    absolute place of each loop along the limb axis. The vertices of the box of the limb (body
    axes) give the loops: for the arm, x past arm_x, y between arm_y, and z between arm_z (None
    for no limit). For the leg, x on the side, y below leg_y, z past leg_z (None for no limit), and
    no tail vertex. A chain gives its own box with functools.partial()."""
    P_ = np.array([rings.body(v.co) for v in bm.verts])
    if kind == 'arm':
        inside = (sign * P_[:, 0] > arm_x) & (P_[:, 1] > arm_y[0]) & (P_[:, 1] < arm_y[1])
        if arm_z[0] is not None:
            inside = inside & (P_[:, 2] > arm_z[0])
        if arm_z[1] is not None:
            inside = inside & (P_[:, 2] < arm_z[1])
        axis = (sign, 0, 0)
    else:
        me = bpy.data.meshes.new('tmp')
        bm.to_mesh(me)
        tail = np.zeros(len(P_), bool)
        tail[tail_vertices(me)] = True
        bpy.data.meshes.remove(me)
        inside = (sign * P_[:, 0] > 0.0) & (P_[:, 1] < leg_y)
        if leg_z is not None:
            inside = inside & (P_[:, 2] > leg_z)
        inside = inside & ~tail
        axis = (0, 1, 0)
    out, _ = rings.loops_around(bm, inside, axis)
    return [(abs(a), v) for a, v, closed, _ in out if closed]


def lids(body, far_rows=True, eyes_in_head=False):
    """Opens the back of each eyeball and adds a blink lid to each eye (assets/models/wolf/README.md,
    "Lids" and "Eye light"). The 8 or so ball faces whose corners all lie more than `back` degrees
    from g go, so that the vector area of the ball gives the eye axis. Each closed lid spans psi
    (from g toward u) and lam (toward h) over the ranges of the rule, at `radius` times the ball
    radius, with an extra row at the lowest psi and `strip` times the radius that turns in toward
    the ball. The file holds the open lid, each point turned up by `angle` degrees about h through
    c. The lid faces take the slot fur, the face attribute lid, the fur face colors, the UVs of the
    planar projection of the closed lid on the plane of h and u at `density` UV for each unit about
    the clean patch `uv`, and the row head 1. The armature takes the property lids.

    With far_rows, each lid row lies at least 3 % of the radius past the farthest eye point of the
    fit of the export. With eyes_in_head, the ray casts of the lid test take the eyeballs as a part
    of the head."""
    rule = P.get('lids')
    if not rule:
        return
    me = body.data
    frames, bvh = lid_frames(body)
    if eyes_in_head:
        # The head of the hippo has a hole under each eyeball dome, so the ray casts of the lid
        # test take the eyeballs as a part of the head. Else a ray through the hole under the
        # other dome reads as a ray that leaves the head.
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
        if far_rows:
            # The painted eye of the wolf is no true sphere: each lid row lies at least 3 % of the
            # radius past the farthest eye point of the fit of the export.
            k_side = max(rule['radius'], 1.03 * f['farx'] / r)
            rows = [(psis[0], max(rule['strip'], k_side))] + [(p, k_side) for p in psis]
        else:
            rows = [(psis[0], rule['strip'])] + [(p, rule['radius']) for p in psis]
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
        # must stay under the head. The lower strip of the closed lid must also stay under it.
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
            **({'k': round(k_side, 3)} if far_rows else {}),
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
            **({'open_bad': open_bad} if eyes_in_head else {}),
            h=np.round(h, 6).tolist(),
        )
    bm.to_mesh(me)
    bm.free()
    me.update()
    # BMesh can give a new lid vertex the slot of a deleted ball vertex, so the lid vertices are
    # the vertices of the faces with the attribute lid.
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


def sphere_lids(body):
    """Opens the back of each eyeball and adds a blink lid to each eye (assets/models/fox/README.md,
    "Lids" and "Eye light"). The 8 or so ball faces whose corners all lie more than `back` degrees
    from g go, so that the vector area of the ball gives the eye axis. Each closed lid spans psi
    (from g toward u) and lam (toward h) over the ranges of the rule, at `radius` times the ball
    radius, with an extra row at the lowest psi and `strip` times the radius that turns in toward
    the ball. The file holds the open lid, each point turned up by `angle` degrees about h through
    c. The lid faces take the slot fur, the face attribute lid, the fur face colors, the UVs of the
    planar projection of the closed lid on the plane of h and u at `density` UV for each unit about
    the clean patch `uv`, and the row head 1. The armature takes the property lids.

    The lid rows lie on spheres about the middle of the ball, at `radius` and `strip` times its
    radius. The frames come from corner_lid_frames(). The rule can also give `midClear`, `refit`,
    and `lidClear`."""
    rule = P.get('lids')
    if not rule:
        return
    me = body.data
    frames, bvh = corner_lid_frames(body)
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
            sign = 1.0 if side == 'L' else -1.0
            # The balls of the cat reach over the middle plane into the head: a ball face with a
            # corner on the other side goes too, so that each ball lies on its own side.
            cross = any(sign * v.co.x < rule.get('midClear', -1.0) for v in face.verts)
            if cross or np.all(np.degrees(np.arccos(np.clip(d @ f['g'], -1, 1))) > rule['back']):
                gone.append(face)
    bmesh.ops.delete(bm, geom=gone, context='FACES_ONLY')
    loose_v = [v for v in bm.verts if not v.link_faces]
    bmesh.ops.delete(bm, geom=loose_v, context='VERTS')
    if rule.get('refit'):
        # The middle and the radius of each ball come again from the ball vertices that stay, as
        # the export finds the middle of each eye (ball_middle() of tools/rig/blender/export_rig.py).
        eye_layer = bm.faces.layers.bool.get('eye')
        for side, sign in (('L', 1.0), ('R', -1.0)):
            q = np.array(
                sorted(
                    {
                        tuple(v.co)
                        for f in bm.faces
                        if f[eye_layer]
                        for v in f.verts
                        if sign * v.co.x > 0
                    }
                )
            )
            fit = np.linalg.lstsq(np.c_[2 * q, np.ones(len(q))], (q**2).sum(1), rcond=None)[0]
            frames[side]['c'] = fit[:3]
            frames[side]['r'] = float(np.sqrt(fit[3] + fit[:3] @ fit[:3]))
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
        rows = [(psis[0], rule['strip'])] + [(p, rule['radius']) for p in psis]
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
        if 'lidClear' in rule:
            # The eyes of the cat lie close to the middle plane, so the inner side of an open lid
            # can reach over it. Each such point of the open lid moves onto the plane x = lidClear
            # on its own side, at the same distance from the middle c (its y and z offsets from c
            # scale), so that the lid stays as far from c as before. The closed lid follows by the
            # same turn.
            sign = 1.0 if side == 'L' else -1.0
            flat = opened.reshape(-1, 3)
            over = sign * flat[:, 0] < rule['lidClear']
            v = flat[over] - c
            dist = np.linalg.norm(v, axis=1)
            dx = sign * rule['lidClear'] - c[0]
            k = np.sqrt(np.maximum(dist**2 - dx**2, 0)) / np.linalg.norm(v[:, 1:], axis=1)
            flat[over] = np.c_[np.full(len(v), c[0] + dx), c[1] + k * v[:, 1], c[2] + k * v[:, 2]]
            opened = flat.reshape(opened.shape)
            closed = (opened - c) @ R_open + c
            log(
                f'lid {side}: {int(over.sum())} open lid points move onto the plane x = {sign * rule["lidClear"]}'
            )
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
        # must stay under the head. The lower strip of the closed lid must also stay under it.
        counts = []
        for t in np.linspace(0, 1, 21):
            P_t = (closed - c) @ rot(h, -ang * (1 - t)).T + c
            if t == 0:
                pts = P_t.reshape(-1, 3)
            else:
                pts = np.vstack([P_t[:, 0], P_t[:, -1], P_t[-1]])
            counts.append(int((~lid_inside(bvh, c, pts)).sum()))
        strip = int((~lid_inside(bvh, c, closed[0])).sum())
        depth = []
        for p in opened.reshape(-1, 3):
            d = (p - c) / np.linalg.norm(p - c)
            hit = bvh.ray_cast(Vector(p.tolist()), Vector(d.tolist()), RAY_REACH)
            depth.append(hit[3] if hit[0] is not None else -1)
        report[side] = {
            'r': round(r, 5),
            'seen': f['seen'],
            'psi': np.round(f['psi'], 1).tolist(),
            'lam': np.round(f['lam'], 1).tolist(),
            'out': counts,
            'strip_out': strip,
            'open_depth': round(float(min(depth)), 4),
            'h': np.round(h, 6).tolist(),
        }
    bm.to_mesh(me)
    bm.free()
    me.update()
    # BMesh can give a new lid vertex the slot of a deleted ball vertex, so the lid vertices are
    # the vertices of the lid faces.
    flags = np.zeros(len(me.polygons), bool)
    me.attributes['lid'].data.foreach_get('value', flags)
    ids = sorted({v for p in me.polygons if flags[p.index] for v in p.vertices})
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


def own_eyes(body):
    """Gives the faces of the painted eyes the face attribute `eye`. The source has no eyeball: the
    map paints each eye on faces of the head. The eye faces are the faces of the source with at
    least half of their pixels in the eye paint of the front view (eyesel.py), found here by their
    middles (the head takes no point edit)."""
    me = body.data
    S = body_points(me)
    with open(os.path.join(ROOT, P['eyeFaces'])) as handle:
        want = np.array(json.load(handle), float)
    mids = np.array([S[list(p.vertices)].mean(0) for p in me.polygons])
    faces = []
    for w in want:
        d = np.linalg.norm(mids - w, axis=1)
        k = int(d.argmin())
        assert d[k] < 1e-5, ('no eye face at', w, d[k])
        faces.append(k)
    attr = me.attributes.get('eye') or me.attributes.new('eye', 'BOOLEAN', 'FACE')
    flags = np.zeros(len(me.polygons), bool)
    flags[faces] = True
    attr.data.foreach_set('value', flags)
    for p in me.polygons:
        if flags[p.index]:
            p.material_index = 0
    eyes = sorted({v for f in faces for v in me.polygons[f].vertices})
    log('own eyes:', len(faces), 'faces,', len(eyes), 'vertices')
    return eyes


def ball_eyes(body, verts=(30, 100), fuse=False):
    """Gives the faces of the two eyeballs (the loose parts in the eye box) the face attribute
    `eye` and the eye color of the app. An eyeball has more than verts[0] and fewer than verts[1]
    vertices. With fuse, the step also adds the eyeball that fused_ball() finds in the head."""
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
        n_lo, n_hi = verts
        if (
            n_lo < len(ids) < n_hi
            and np.all(q.min(0) > lo - 0.005)
            and np.all(q.max(0) < hi + 0.005)
        ):
            eyes |= set(ids)
    faces = [p.index for p in me.polygons if all(v in eyes for v in p.vertices)]
    if fuse:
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


def map_ball_eyes(body, verts=(30, 100)):
    """Gives the faces of the two eyeballs (the loose parts in the eye box with more than verts[0]
    and fewer than verts[1] vertices) the face attribute `eye`. The color map paints a full eye on each eyeball, so the faces keep
    their colors."""
    me = body.data
    S = body_points(me)
    roots = part_roots(me)
    lo, hi = np.array(CONFIG['colors']['eyeBox'][0]), np.array(CONFIG['colors']['eyeBox'][1])
    eyes = set()
    for r in np.unique(roots):
        ids = np.nonzero(roots == r)[0]
        q = S[ids] * [np.sign(S[ids, 0].mean()) or 1, 1, 1]
        n_lo, n_hi = verts
        if (
            n_lo < len(ids) < n_hi
            and np.all(q.min(0) > lo - 0.005)
            and np.all(q.max(0) < hi + 0.005)
        ):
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


def tail_line(body):
    """The middle line of the rest tail (tail.py), the tube vertices, and their places."""
    rule = P['tailLay']
    S = body_points(body.data)
    line, dist = tl.middle_line(S, mesh_edges(body.data), rule)
    tube, place = tl.tube_mask(S, line, dist, rule)
    return line, np.nonzero(tube)[0], place


def line_tail_rows(body, rig, tail_line):
    """Exact rows of the tail tube along its middle line: {hips 1 - a, tail a (1 - b), tail_tip a b},
    with a = smoothstep(root ramp, place) and b = smoothstep(bend - w, bend + w, place), the bend
    the place of the head of tail_tip on the line. Each other vertex gives its tail weights to the
    hips, so that the haunch follows the pelvis. tail_line(body) gives the middle line of the tail,
    the tube vertices, and their places (tail_line() of this module, or of the chain)."""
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


def path_tail_rows(body, rig):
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


def bone_tail_rows(body, rig):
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


def tail_key(body, rig, tail_line):
    """The key `bind_tail`: lays the tail tube of the bind along the path of tailLay (relative to
    the bind of the root of the middle line, which follows the hips), with the offsets of each
    vertex from the line in the moving frames (tail.lay()). Each vertex moves by the smoothstep of
    its place over the root ramp, then `smooth` Taubin rounds by the same share."""
    import bind_edit as be

    rule = P['tailLay']
    line, ids, place = tail_line(body)
    restore = be.pose_bind(body, rig)
    Pb = be.bind_points(body) @ sa.TO_BODY.T
    pb = rig.pose.bones['hips']
    mat = np.array(pb.matrix @ rig.data.bones['hips'].matrix_local.inverted())
    turn = sa.TO_BODY @ mat[:3, :3] @ sa.TO_BODY.T
    root = (mat @ np.r_[line[0] @ sa.TO_BODY, 1.0])[:3] @ sa.TO_BODY.T
    new, ls, lc = tl.lay(
        body_points(body.data)[ids],
        place[ids],
        line,
        turn,
        root,
        np.array(rule['path'], float),
        np.radians(rule.get('roll', 0.0)),
    )
    share = tl.smoothstep(*rule['ramp'], place[ids])
    out = Pb.copy()
    out[ids] = Pb[ids] + share[:, None] * (new - Pb[ids])
    if rule.get('smooth'):
        rm = sa.body_lib()
        body.data.calc_loop_triangles()
        tris = np.array([t.vertices[:] for t in body.data.loop_triangles])
        out = rm['taubin'](out, tris, ids, share, rule['smooth'])
    move = (out - Pb) @ sa.TO_BODY
    count = be.add_bind_move(body, rig, move, 'bind_tail')
    restore()
    n = np.linalg.norm(out - Pb, axis=1)
    T = out[ids]
    log(
        f'tail key: {count} vertices move, largest {n.max():.4f}; line {ls:.3f} long, path {lc:.3f}; '
        f'root {np.round(root, 4).tolist()}; tube x {T[:, 0].min():.3f} to {T[:, 0].max():.3f}, '
        f'y {T[:, 1].min():.4f} to {T[:, 1].max():.4f}, z {T[:, 2].min():.4f} to {T[:, 2].max():.4f}'
    )


def turn_hooves(body, limb_loops):
    """Turns each hoof rigidly about the rest forearm axis by whole steps of the closed arm ring at
    x hoofRing (hoofTurn of the params, in steps of 360 / ring vertices degrees). The arm of the
    source has no clean quad band at the wrist, so no ring pair of turn_paws() exists. The hoof
    side is the part of the arm past the ring, found by a flood from the hoof tip that does not
    cross the ring. The faces between the ring and the hoof side go, the hoof side turns, and
    Bridge Edge Loops joins the ring to the turned edge again. The new faces take the UVs of their
    vertices in the faces that went. The hoof, the ring, and the arm keep their form."""
    rule = P.get('hoofTurn')
    if not rule:
        return
    me = body.data
    for side, sign in (('L', 1.0), ('R', -1.0)):
        k = rule['steps'].get(side, 0)
        if not k:
            continue
        bm = bmesh.new()
        bm.from_mesh(me)
        bm.verts.ensure_lookup_table()
        uv = bm.loops.layers.uv.active
        band_l = bm.faces.layers.int.get('band') or bm.faces.layers.int.new('band')
        loops = limb_loops(bm, 'arm', sign)
        ring = min(loops, key=lambda r: abs(r[0] - rule['ring']))
        assert abs(ring[0] - rule['ring']) < 0.003, ring[0]
        A = ring[1]
        aset = set(A)
        S = np.array([rings.body(v.co) for v in bm.verts])
        tip = int(np.argmax(sign * S[:, 0]))
        hoof, stack = {tip}, [tip]
        while stack:
            v = bm.verts[stack.pop()]
            for e in v.link_edges:
                w = e.other_vert(v).index
                if w not in hoof and w not in aset:
                    hoof.add(w)
                    stack.append(w)
        assert len(hoof) < 2000, len(hoof)
        band = [
            fc
            for fc in bm.faces
            if any(v.index in aset for v in fc.verts) and any(v.index in hoof for v in fc.verts)
        ]
        vuv = {}
        for fc in band:
            for l in fc.loops:
                vuv.setdefault(l.vert.index, []).append(tuple(l[uv].uv))
        seam = sum(1 for u in vuv.values() if np.ptp(np.array(u), axis=0).max() > 1e-4)
        B = {v.index for fc in band for v in fc.verts if v.index in hoof}
        bmesh.ops.delete(bm, geom=band, context='FACES_ONLY')
        bm.verts.ensure_lookup_table()
        angle = np.radians(k * 360.0 / len(A))
        f, axis = ce.paw_axis(P['sourceJoints'], side)
        R = ce.rotation(axis, angle)
        for i in hoof:
            p = (S[i] - f) @ R.T + f
            bm.verts[i].co = Vector((p @ sa.TO_BODY).tolist())
        edges = [
            e
            for e in bm.edges
            if e.is_boundary
            and (
                (e.verts[0].index in aset and e.verts[1].index in aset)
                or (e.verts[0].index in B and e.verts[1].index in B)
            )
        ]
        res = bmesh.ops.bridge_loops(bm, edges=edges)
        new = res['faces']
        import itertools

        for fc in new:
            fc[band_l] = 1 if side == 'L' else 2
            fc.smooth = False
            # Each new face takes the UVs of the old band at its place, as the new quads of
            # turn_paws() do: a corner on the ring keeps its UV, and a turned corner takes the UV
            # of the old edge vertex that lay where it now lies. A vertex on a UV seam has two UVs,
            # and the face takes the set with the shortest UV outline, so that it lies in one island.
            opts = []
            for l in fc.loops:
                i_ = l.vert.index
                if i_ in aset:
                    opts.append(sorted(set(vuv[i_])))
                else:
                    p = rings.body(l.vert.co)
                    b = min(B, key=lambda b_: np.linalg.norm(S[b_] - p))
                    opts.append(sorted(set(vuv[b])))
            best = min(
                itertools.product(*opts),
                key=lambda c: sum(
                    np.hypot(c[m][0] - c[m - 1][0], c[m][1] - c[m - 1][1]) for m in range(len(c))
                ),
            )
            for l, u in zip(fc.loops, best):
                l[uv].uv = u
        bm.normal_update()
        bm.to_mesh(me)
        bm.free()
        log(
            f'hoof {side}: turn {np.degrees(angle):.1f} deg ({k} steps of a ring of {len(A)}), '
            f'{len(hoof)} vertices, {len(band)} faces go, {len(new)} new faces, '
            f'{len(B)} edge vertices, {seam} band vertices on a UV seam'
        )
    me.update()


def fold_relax(body, fold_faces):
    """The folds of the source surface: the FBX viewer shades them with the custom normals of the
    file, but the app makes its normals from the form, so the faces of a small fold shade dark. Each
    round moves each vertex of the fold triangles (fold_faces()) by `lam` times the mean of its edge
    neighbors less its place, until no fold triangle is left or after `rounds` rounds, with the
    total move of each vertex clipped to `clip` units. The loose parts stay."""
    rule = P.get('foldRelax')
    if not rule:
        return
    me = body.data
    me.calc_loop_triangles()
    loose = set(loose_vertices(me))
    tris = np.array([t.vertices[:] for t in me.loop_triangles if t.vertices[0] not in loose])
    S0 = body_points(me)
    S = S0.copy()
    nbr = [[] for _ in range(len(S))]
    for e in me.edges:
        a, b = e.vertices
        nbr[a].append(b)
        nbr[b].append(a)
    first = len(fold_faces(S, tris, rule))
    moved = set()
    for k in range(rule['rounds']):
        bad = fold_faces(S, tris, rule)
        if not len(bad):
            break
        ids = sorted(set(tris[bad].ravel().tolist()) - loose)
        moved |= set(ids)
        mean = np.array([S[nbr[i]].mean(0) for i in ids])
        S[ids] += rule['lam'] * (mean - S[ids])
        d = S - S0
        n = np.linalg.norm(d, axis=1)
        over = n > rule['clip']
        S[over] = S0[over] + d[over] * (rule['clip'] / n[over])[:, None]
    left = fold_faces(S, tris, rule)
    set_body_points(me, S)
    n = np.linalg.norm(S - S0, axis=1)
    log(
        f'fold relax: {first} fold triangles before, {len(left)} after {k + 1} rounds; {len(moved)} vertices move, '
        f'largest {n.max():.4f}, mean {n[list(moved)].mean() if moved else 0:.4f}; left at '
        f'{np.round(S[tris[left]].mean(1), 3).tolist()}'
    )


def turn_paws(body, limb_loops, keep_ring_a=True, reach='turnRadius', flood=False):
    """Turns each paw rigidly about the rest forearm axis by whole ring steps (pawTurn of the
    params, 45 degrees for the rings of 8 edges): each vertex past the wrist ring at x `turnRing`
    turns, the 8 quads of the band from the ring before it go, and new quads join the two rings
    with the same step offset, with the UVs of the old quads. A body with hoofTurn turns its hooves
    with turn_hooves(), and this step does nothing.

    The turned paw is each arm vertex past ring A along the axis, nearer to the axis than the key
    `reach` of the params (default 0.08), on the side of the paw. keep_ring_a keeps ring A out of
    the turn. With flood, the turned paw is each vertex that the edges join to ring B with no step
    through ring A. turnBandCuts of the params gives the cuts of an edge ring Subdivide of the new
    band."""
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
        S = np.array([rings.body(v.co) for v in bm.verts])
        Borig = S[B].copy()
        if flood:
            # The paw: each vertex that the edges join to ring B with no step through ring A. The
            # band quads are gone, so this is the part past the band. A cut by the place along the
            # axis also turned 4 of the 14 vertices of the slanted ring A of the fox (up to 0.006
            # units past its mean place), and these vertices made fins and slits at the wrist.
            move = np.zeros(len(S), bool)
            stop = set(A)
            todo = list(B)
            move[B] = True
            while todo:
                v = bm.verts[todo.pop()]
                for e in v.link_edges:
                    o = e.other_vert(v).index
                    if not move[o] and o not in stop:
                        move[o] = True
                        todo.append(o)
            assert not move[A].any() and move.sum() < 1000, int(move.sum())
        else:
            # The paw: each arm vertex past ring A along the axis, on the side of the paw. The key
            # `reach` (turnRadius, default 0.08) holds each paw vertex: the large paws of the bear
            # reach 0.081 units from the axis.
            t_a = float(np.mean((S[A] - f) @ axis))
            r = np.linalg.norm((S - f) - np.outer((S - f) @ axis, axis), axis=1)
            move = (
                (((S - f) @ axis) > t_a + 0.002)
                & (r < P.get(reach, 0.08))
                & (sign * S[:, 0] > 0.15)
            )
            if keep_ring_a:
                # Ring A stays: it is slanted, so 6 of the 14 vertices of the ring of the bear lay
                # past the mean, turned with the paw, and sheared the quads before the ring into a
                # pinched wrist with a stretched texture.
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

            def angle_of(p, f=f, axis=axis):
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
        cuts = P.get('turnBandCuts', 0)
        if cuts:
            # An edge ring Subdivide of the new band puts a ring halfway between the two rings, so
            # that the wrist bends over two bands. The new faces keep the face attribute band.
            ring = [bm.edges.get((bm.verts[A[i]], bm.verts[B[(i + shift) % n]])) for i in range(n)]
            bmesh.ops.subdivide_edges(bm, edges=ring, cuts=cuts, use_grid_fill=True)
        bm.normal_update()
        bm.to_mesh(me)
        bm.free()
        log(
            f'paw {side}: turn {np.degrees(angle):.1f} deg ({k} steps), {int(move.sum())} vertices, '
            f'ring offset {shift}, largest gap of a turned ring vertex from its old place {gap:.4f}'
            + (f', {cuts} band cuts' if 'turnBandCuts' in P else '')
        )
    me.update()


def subdivide(body, limb_loops, poles=False):
    """Edge ring Subdivide of the clean quad bands of params rings: arms by x, legs by y. A band
    is the band between two closed loops, at the given places (each within 0.004). With poles, a
    band can also have one end with no closed loop: the band next to the closed loop at the other
    end."""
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
                elif poles:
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
                else:
                    raise SystemExit(
                        f'No loops at {a}, {b} of the {kind} ({sign}): {la[0]}, {lb[0]}'
                    )
                if ring is None:
                    raise SystemExit(f'The band {a} to {b} of the {kind} is no clean quad ring.')
                bmesh.ops.subdivide_edges(bm, edges=ring, cuts=cuts, use_grid_fill=True)
                bm.to_mesh(me)
                bm.free()
                log(
                    f'{kind} {"L" if sign > 0 else "R"}: band {a} to {b}, {len(ring)} edges, {cuts} cuts'
                )
    me.update()


def exact_rows(body, rig, head_ids, arm_row, skip_parts=None, source_start=False, place=None):
    """The exact rows of the arms and the paws, and {head 1} for the loose parts and the gloss
    nose. An arm vertex is a vertex of a side with |x| from rows.start, y below the shoulder joint
    plus rows.above (0.07), and a distance below rows.reach from the line of the rest arm (from the
    head of upper_arm to the head of hand). Its place is its x on the upper arm and the forearm,
    and the wrist place plus its distance d along the rest forearm axis past the head of hand on
    the paw.

    - Arm: {clavicle c, elbow e, the roll segments of the part the rest}, with c and e linear
      between the control rows (rows.control: x, clavicle, elbow helper).
    - Wrist: the bend share b of the paw (half the wrist helper, plus the paw bones) grows in
      rows.wrist.count equal steps, one in each band of rows.wrist.band from d = rows.wrist.start
      (the cat and the bear of round 12: one short step takes the whole bend and folds the palm).
      A row with b of 0.5 or less is {wrist 2b, the forearm row the rest}; above 0.5 it is
      {wrist 2 (1 - b), hand 2b - 1}. rows.wristBySide gives the wrist bands of each side.
    - Knuckles: from d = rows.knuckle.start past the head of fingers, the hand share of each row
      splits into hand and fingers by the fingers share f, which grows in rows.knuckle.count steps
      of rows.knuckle.band. With rows.thumb, f falls by a smoothstep from 1 at the distance
      thumb.fade[0] to 0 at thumb.fade[1] along thumb.dir (the thumb side of the left paw after
      its turn, turned to each side) from the forearm axis, so the thumb follows the hand bone
      and does not curl with the digits.

    The paw past the wrist can take its own reach (rows.handReach), and rows.reachByX gives the
    reach by the x of the source (arm_source_x()). A vertex that the automatic weights give more
    than 0.5 to the bones of `skip_parts` takes no arm row, such as the ears or the jowls that hang
    near a shoulder. With `source_start`, the test of rows.start reads the x of the source. With
    rows.axial ([a, b]), the place of a vertex fades from its |x| to `place(p, ua, fh, hh)` by a
    smoothstep from a to b of |x|."""
    R = P['rows']
    me = body.data
    S = body_points(me)
    count = {'arm': 0, 'wrist': 0, 'paw': 0}
    W, K = R['wrist'], R['knuckle']
    skipped = None
    if skip_parts:
        skipped = weights_of(body, skip_parts) > 0.5
        count['ear'] = 0
    for side, sign in (('L', 1.0), ('R', -1.0)):
        bone = lambda n, side=side: (
            np.array(rig.data.bones[f'{n}_{side}'].head_local) @ sa.TO_BODY.T
        )
        ua, fh, hh, gh = bone('upper_arm'), bone('forearm'), bone('hand'), bone('fingers')
        axis = (hh - fh) / np.linalg.norm(hh - fh)
        line = (hh - ua) / np.linalg.norm(hh - ua)
        elbow_x, wrist_x = sign * fh[0], sign * hh[0]
        knuckle_d = (gh - hh) @ axis
        Rx = {
            **R,
            'shoulder': sign * ua[0],
            'elbow': elbow_x,
            'wrist': wrist_x,
            'control': [[x, c, e, 0.0] for x, c, e in R['control']],
        }
        Ws = R.get('wristBySide', {}).get(side, W)
        thumb = R.get('thumb')
        if thumb is not None:
            # The thumb direction of the left paw after its turn, back to the source, then to the
            # paw of this side.
            m = np.array([sign, 1, 1])
            _f, axis_l = ce.paw_axis(P['sourceJoints'], 'L')
            source_dir = rot(axis_l, -ce.paw_turn_angle(P, 'L')) @ np.array(thumb['dir'], float)
            _f, axis_s = ce.paw_axis(P['sourceJoints'], side)
            thumb_dir = rot(axis_s, ce.paw_turn_angle(P, side)) @ (source_dir * m)
            thumb_dir /= np.linalg.norm(thumb_dir)
        for i, p in enumerate(S):
            start_x = arm_source_x(sign * p[0], P) if source_start else sign * p[0]
            if i in head_ids or start_x < R['start'] or p[1] > ua[1] + R.get('above', 0.07):
                continue
            if skipped is not None and skipped[i]:
                count['ear'] += 1
                continue
            v = p - ua
            reach = R['reach'] if sign * p[0] < wrist_x else R.get('handReach', R['reach'])
            if 'reachByX' in R:
                tab = np.array(R['reachByX'])
                reach = float(np.interp(float(arm_source_x(sign * p[0], P)), tab[:, 0], tab[:, 1]))
            if np.linalg.norm(v - (v @ line) * line) > reach:
                continue
            d = (p - hh) @ axis
            x = sign * p[0]
            if R.get('axial'):
                # The place fades in from |x| (the shoulder, where the clavicle shares hold the arm
                # root in the trunk) to the arm place (the elbow).
                k = float(smoothstep(R['axial'][0], R['axial'][1], x))
                x = (1 - k) * x + k * place(p, ua, fh, hh)
            base = arm_row(min(x, wrist_x - 1e-4), Rx)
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
            if thumb is not None and f > 0:
                off = (p - hh) - d * axis
                f *= 1 - float(smoothstep(thumb['fade'][0], thumb['fade'][1], off @ thumb_dir))
            if f > 0 and 'hand' in row:
                h = row.pop('hand')
                row['hand'] = h * (1 - f)
                row['fingers'] = h * f
            row = {n: w for n, w in row.items() if w > 1e-6}
            sa.set_weight_row(body, i, {f'{n}_{side}': w for n, w in row.items()})
            count[kind] += 1
    for i in head_ids:
        sa.set_weight_row(body, i, {'head': 1.0})
    log('exact rows:', count, 'head rows', len(head_ids), *(['axial'] if R.get('axial') else []))

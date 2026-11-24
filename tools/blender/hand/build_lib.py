"""The functions that the build.py of each hand chain shares (tools/blender/hand/README.md).

A build.py puts its chain folder first on sys.path, then this folder and tools/blender/, and imports
this module after its make_config.py. This module imports make_config and redits by name, so P,
CONFIG, and ce are the params, the rig config, and the point edits of the chain that runs.
"""

import json
import os

import bmesh
import bpy
import numpy as np

import body_armature as sa
import make_config as mc
import redits as ce

P = mc.P
CONFIG = json.load(
    open(os.path.join(mc.ROOT, 'tools/mesh-rigs/simple', os.path.basename(mc.HERE) + '-tripo.json'))
)
LOG = []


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


def part_roots(me):
    """The root of the connected part of each vertex."""
    n = len(me.vertices)
    edges = np.empty(len(me.edges) * 2, int)
    me.edges.foreach_get('vertices', edges)
    par = np.arange(n)

    def find(i):
        while par[i] != i:
            par[i] = par[par[i]]
            i = par[i]
        return i

    for a, b in edges.reshape(-1, 2):
        ra, rb = find(a), find(b)
        if ra != rb:
            par[max(ra, rb)] = min(ra, rb)
    return np.array([find(i) for i in range(n)])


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


def rot(axis, angle):
    a = np.asarray(axis, float) / np.linalg.norm(axis)
    K = np.array([[0, -a[2], a[1]], [a[2], 0, -a[0]], [-a[1], a[0], 0]])
    return np.eye(3) + np.sin(angle) * K + (1 - np.cos(angle)) * K @ K


def lid_line(me, c, r, sign, eye_v):
    """The vertices of the upper lid line of one eye: the ends of the edges of three faces of the
    head within 2.5 ball radii of the middle c, on the side of the sign of x."""
    bm = bmesh.new()
    bm.from_mesh(me)
    out = set()
    for e in bm.edges:
        a, b = e.verts
        if len(e.link_faces) != 3 or a.index in eye_v or b.index in eye_v:
            continue
        for v in (a, b):
            p = np.array(v.co[:])
            if np.linalg.norm(p - c) < 2.5 * r and sign * p[0] > 0:
                out.add(v.index)
    bm.free()
    return sorted(out)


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


def brow_strips(body):
    """The brow whisker strips and the small strips over the eyes (the loose parts above the
    eyeballs) take the fur gray of the color map, so that they do not read as raised brows."""
    rule = P.get('browStrips')
    if not rule:
        return
    me = body.data
    S = body_points(me)
    loose = set(loose_vertices(me))
    faces = [
        p.index
        for p in me.polygons
        if all(v in loose for v in p.vertices) and S[list(p.vertices), 1].min() > rule['above']
    ]
    set_face_srgb(me, faces, rule['srgb'])
    log(f'brow strips: {len(faces)} faces take sRGB {rule["srgb"]}')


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


def mouth_corners(body):
    """Lifts the corners of the mouth (a smile): each vertex of the head near the lip line (the
    edges of four faces below the eyes, |x| below the corner x) moves up (+Z) by
    lift * smoothstep(x0, x1, |x|) * (1 - smoothstep(x2, x3, |x|)) * (1 - smoothstep(g0, g1, e)),
    with e the distance in y and z from the lip line at min(|x|, corner x). The loose parts stay."""
    rule = P.get('mouth')
    if not rule or not rule.get('lift'):
        return
    me = body.data
    co = np.array([v.co[:] for v in me.vertices])
    bm = bmesh.new()
    bm.from_mesh(me)
    lip = set()
    for e in bm.edges:
        a, b = e.verts
        if len(e.link_faces) == 4 and a.co.z < 0.85 and abs(a.co.x) < rule['corner'] + 0.01:
            lip |= {a.index, b.index}
    bm.free()
    lip = sorted(lip)
    ax = np.abs(co[lip, 0])
    order = np.argsort(ax)
    lx, ly, lz = ax[order], co[lip, 1][order], co[lip, 2][order]
    loose = set(loose_vertices(me))
    x0, x1, x2, x3 = rule['x']
    g0, g1 = rule['reach']
    moved = 0
    for v in me.vertices:
        if v.index in loose:
            continue
        p = co[v.index]
        a = abs(p[0])
        if a > x3:
            continue
        q = min(a, rule['corner'])
        e = np.hypot(p[1] - np.interp(q, lx, ly), p[2] - np.interp(q, lx, lz))
        w = (
            ce.smoothstep(x0, x1, a)
            * (1 - ce.smoothstep(x2, x3, a))
            * (1 - ce.smoothstep(g0, g1, e))
        )
        if w > 0:
            v.co.z += rule['lift'] * w
            moved += 1
    me.update()
    log(f'mouth corners: lift {rule["lift"]}, lip line {len(lip)} vertices, {moved} vertices move')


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

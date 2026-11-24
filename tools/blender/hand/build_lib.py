"""The functions that the build.py of each hand chain shares (tools/blender/hand/README.md).

A build.py puts its chain folder first on sys.path, then this folder and tools/blender/, and imports
this module after its make_config.py. This module imports make_config and redits by name, so P,
CONFIG, and ce are the params, the rig config, and the point edits of the chain that runs.
"""

import json
import os

import bmesh
import numpy as np

import body_armature as sa
import make_config as mc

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

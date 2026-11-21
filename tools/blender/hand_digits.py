"""The digits of a hand rig (design 4.4, "Hand rig"): one closed tube for each digit of a paw, with
one bone from its knuckle to its tip.

A Tripo source has a stump or a mitten for a paw, with no digits. A chain of
`tools/blender/hand/<species>/` gives the rule `digits` in its `params.json`, and its `build.py`
calls this module in three steps:

1. `layout()` gives the bones of the digits from the joints of the paw, before the armature.
2. `add_bones()` adds the bones in the edit session of the armature.
3. `add_mesh()` adds the tubes to the mesh after the weights, with their UVs, their face colors,
   and one weight row for each vertex: the bone of its digit.

Each digit is a loose part: its round root lies in the palm around the head of its bone, so the
digit turns in the palm as a ball in a socket, and no face of the palm folds at the knuckle. A
digit curves toward the palm in the bind, as a relaxed finger does, so one bone closes it on a
shaft or holds its tip on a key.

The places of the rule are in the frame of the left paw, from the knuckle joint (the head of the
bone `fingers`), in body units: along the fingers (a), toward the thumb (t), and toward the palm
(n). The right paw is the mirror of the left paw.
"""

import json

import bmesh
import numpy as np
from mathutils import Vector

import body_armature as sa


def unit(v):
    v = np.asarray(v, float)
    return v / np.linalg.norm(v)


def rotation(axis, angle):
    """The matrix of a turn by `angle` radians about the unit `axis` (right hand)."""
    a = unit(axis)
    K = np.array([[0, -a[2], a[1]], [a[2], 0, -a[0]], [-a[1], a[0], 0]])
    return np.eye(3) + np.sin(angle) * K + (1 - np.cos(angle)) * K @ K


def paw_frame(hand, knuckle, palm, side):
    """The frame of the paw of a side in the axes of its inputs: the columns a (from the wrist
    joint `hand` to the knuckle joint), t (toward the thumb), and n (the palm normal, at a right
    angle to a). The frame of the right paw is the mirror of the frame of the left paw, so it is
    left-handed."""
    a = unit(np.asarray(knuckle, float) - np.asarray(hand, float))
    n = np.asarray(palm, float)
    n = unit(n - (n @ a) * a)
    t = np.cross(n, a) * (1.0 if side == 'L' else -1.0)
    return np.column_stack([a, t, n])


def center_line(rule, steps=48):
    """The middle line of a digit in the frame of the paw: `steps` + 1 points from the root, with
    the unit direction at each point. The digit starts along `dir` and turns by `curve` degrees
    toward `toward` (the palm by default), at an even rate along its length. Gives the points, the
    directions, and the unit axis of the turn."""
    d0 = unit(rule['dir'])
    toward = np.asarray(rule.get('toward', [0, 0, 1]), float)
    axis = unit(np.cross(d0, toward))
    curve = np.radians(rule.get('curve', 0))
    step = rule['length'] / steps
    points, dirs = [np.asarray(rule['root'], float)], [d0]
    for k in range(1, steps + 1):
        d = rotation(axis, curve * (k - 0.5) / steps) @ d0
        points.append(points[-1] + step * d)
        dirs.append(rotation(axis, curve * k / steps) @ d0)
    return np.array(points), np.array(dirs), axis


def digits_of(rule):
    """The digits of the rule, each with its root and its directions turned by `yaw` degrees
    about the palm normal through `center` (the knuckle joint by default). A positive yaw turns
    the digits toward the thumb. A round stump has no front edge, so its digits can stand in a row
    that is not square to the paw: the row then lies along a shaft that crosses the paw at a
    slant, and the wrist of the hold stays nearer to straight."""
    yaw = np.radians(rule.get('yaw', 0))
    if yaw == 0:
        return rule['list']
    turn = rotation([0, 0, 1], yaw)
    center = np.asarray(rule.get('center', [0, 0, 0]), float)
    out = []
    for digit in rule['list']:
        turned = dict(digit)
        turned['root'] = (center + turn @ (np.asarray(digit['root'], float) - center)).tolist()
        turned['dir'] = (turn @ np.asarray(digit['dir'], float)).tolist()
        if 'toward' in digit:
            turned['toward'] = (turn @ np.asarray(digit['toward'], float)).tolist()
        out.append(turned)
    return out


def layout(rule, frames, origins):
    """The bones of the digits of both paws, in the axes of the frames: {name: {head, tail,
    parent}}. The head is the root of the digit, and the tail the end of its middle line. `frames`
    and `origins` give the frame (`paw_frame()`) and the knuckle joint of each side."""
    bones = {}
    for side in 'LR':
        E, o = frames[side], np.asarray(origins[side], float)
        for digit in digits_of(rule):
            points, _, _ = center_line(digit)
            bones[f'{digit["name"]}_{side}'] = {
                'head': o + E @ points[0],
                'tail': o + E @ points[-1],
                'parent': f'{digit.get("parent", "fingers")}_{side}',
            }
    return bones


def claw_seat(digit, E, o):
    """The place of a claw on the tip of a digit, in the axes of the frame E with the knuckle joint
    o: the middle of the base of the claw and its unit direction. The base lies in the tip, toward
    the back of the digit by `claw.back` of its half thickness, and the claw points along the end
    of the digit, turned `claw.down` degrees toward the pad."""
    points, dirs, axis = center_line(digit)
    claw = digit['claw']
    d = dirs[-1]
    pad = np.cross(axis, d)
    half_t = digit['thick'] / 2
    cap = digit.get('cap', 1.0) * min(digit['width'], digit['thick']) / 2
    base = points[-1] - claw.get('in', 1.0) * cap * d - claw.get('back', 0.3) * half_t * pad
    down = np.radians(claw.get('down', 15))
    return o + E @ base, E @ (np.cos(down) * d + np.sin(down) * pad)


def move_part(points, base, along, new_base, new_along):
    """Moves the points of a rigid part, such as a claw, from the base `base` with the unit
    direction `along` to `new_base` and `new_along`, by the smallest turn."""
    axis = np.cross(along, new_along)
    sin, cos = np.linalg.norm(axis), float(along @ new_along)
    turn = np.eye(3) if sin < 1e-9 else rotation(axis, np.arctan2(sin, cos))
    return (np.asarray(points, float) - base) @ turn.T + new_base


def add_bones(rig, bones, to_blender=lambda p: p):
    """Adds the bones of `layout()` to the armature, which is in Edit Mode. Each bone takes the
    roll of the palm (`sa.hint()`)."""
    for name, bone in sorted(bones.items()):
        eb = rig.data.edit_bones.new(name)
        eb.head = Vector(np.asarray(to_blender(bone['head'])).tolist())
        eb.tail = Vector(np.asarray(to_blender(bone['tail'])).tolist())
        eb.parent = rig.data.edit_bones[bone['parent']]
        eb.use_connect = False
        eb.align_roll(Vector(sa.hint(rig, name).tolist()))


def tube(digit, segments):
    """The points and the faces of one digit in the frame of the paw. The tube has a half ball at
    its root, around the head of the bone, rings along its middle line, and a round tip. Each ring
    is an ellipse: `width` across the digit and `thick` from the back of the digit to its pad. Its
    first vertex is at the middle of the pad, so the UV seam lies there.

    Gives the points, the faces (lists of point indices), the arc length and the angle of each
    point (for the UVs), and a nail flag for each face: the faces of the back of the digit from
    `nail.from` of its length to its tip, `nail.arc` degrees around."""
    points, dirs, axis = center_line(digit)
    steps = len(points) - 1
    length = digit['length']
    half_w, half_t = digit['width'] / 2, digit['thick'] / 2
    cap = digit.get('cap', 1.0) * min(half_w, half_t)
    taper = digit.get('taper', 0.1)
    # Each ring: the middle, the direction, the scale of the ellipse, and the arc length.
    rings = []
    d0 = dirs[0]
    for phi in (30, 60):
        c = np.cos(np.radians(phi))
        rings.append((points[0] - cap * c * d0, d0, np.sin(np.radians(phi)), -cap * c))
    body_end = 1 - cap / length
    for u in np.linspace(0, body_end, digit.get('rings', 4)):
        k = u * steps
        i = min(int(k), steps - 1)
        p = points[i] + (k - i) * (points[i + 1] - points[i])
        rings.append((p, unit(dirs[i] + (k - i) * (dirs[i + 1] - dirs[i])), 1 - taper * u, u * length))
    p_end, d_end, s_end, l_end = rings[-1]
    for phi in (60, 30):
        c = np.cos(np.radians(phi))
        rings.append((p_end + cap * c * d_end, d_end, s_end * np.sin(np.radians(phi)), l_end + cap * c))
    verts = [points[0] - cap * d0]
    along = [-cap]
    angle = [0.0]
    for p, d, scale, s in rings:
        pad = np.cross(axis, d)
        for i in range(segments):
            alpha = 2 * np.pi * i / segments
            # alpha 0 is the middle of the pad, and alpha pi the middle of the back.
            off = half_t * np.cos(alpha) * pad + half_w * np.sin(alpha) * axis
            verts.append(p + scale * off)
            along.append(s)
            angle.append(alpha)
    verts.append(p_end + cap * d_end)
    along.append(l_end + cap)
    angle.append(0.0)
    tip = len(verts) - 1
    ring_at = lambda r, i: 1 + r * segments + (i % segments)
    faces, nails = [], []
    nail = digit.get('nail')
    half_arc = np.radians(nail['arc']) / 2 if nail else 0

    def is_nail(r, i):
        """A face of the band after ring r, or of the tip fan (r is the last ring)."""
        if not nail or rings[r][3] < nail['from'] * length - 1e-9:
            return False
        mid = 2 * np.pi * (i + 0.5) / segments
        return abs(mid - np.pi) < half_arc

    for i in range(segments):
        faces.append([0, ring_at(0, i + 1), ring_at(0, i)])
        nails.append(False)
    for r in range(len(rings) - 1):
        for i in range(segments):
            faces.append([ring_at(r, i), ring_at(r, i + 1), ring_at(r + 1, i + 1), ring_at(r + 1, i)])
            nails.append(is_nail(r, i))
    last = len(rings) - 1
    for i in range(segments):
        faces.append([ring_at(last, i), ring_at(last, i + 1), tip])
        nails.append(is_nail(last, i))
    return np.array(verts), faces, np.array(along), np.array(angle), nails


def add_mesh(body, rule, frames, origins, to_blender=lambda p: p):
    """Adds the tube of each digit of both paws to the mesh, as loose parts. Each skin face takes
    UVs of the clean skin patch of the color map at `uv.skin`, at `uv.density` UV for each unit,
    and the face color `srgb.skin`. Each nail face takes the point `uv.nail` of the map and the
    color `srgb.nail`. Each vertex takes the weight row of the bone of its digit. Gives {bone
    name: vertex ids}. The mesh needs its armature, with the bones of `add_bones()`."""
    me = body.data
    segments = rule.get('segments', 8)
    bm = bmesh.new()
    bm.from_mesh(me)
    uv = bm.loops.layers.uv.verify()
    shapes = list(bm.verts.layers.shape.values())
    colors = [bm.faces.layers.float_color.get(n) for n in ('color', 'color_base')]
    first = len(bm.verts)
    to_linear = lambda c: [
        x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in (v / 255 for v in c)
    ]
    skin_rgb, nail_rgb = to_linear(rule['srgb']['skin']), to_linear(rule['srgb'].get('nail', [0, 0, 0]))
    density = rule['uv']['density']
    owners = {}
    for side in 'LR':
        E, o = frames[side], np.asarray(origins[side], float)
        for digit in digits_of(rule):
            verts, faces, along, angle, nails = tube(digit, segments)
            girth = np.pi * (digit['width'] + digit['thick']) / 2
            new = []
            for p in verts:
                v = bm.verts.new(np.asarray(to_blender(o + E @ p)).tolist())
                for layer in shapes:
                    v[layer] = v.co
                new.append(v)
            owners[f'{digit["name"]}_{side}'] = list(range(len(bm.verts) - len(new), len(bm.verts)))
            for f, nail in zip(faces, nails):
                # The frame of the right paw is a mirror, so its faces turn the other way.
                order = f if side == 'L' else f[::-1]
                face = bm.faces.new([new[i] for i in order])
                face.material_index = 0
                face.smooth = False
                for layer in colors:
                    if layer is not None:
                        face[layer] = (*(nail_rgb if nail else skin_rgb), 1.0)
                # A pole has no angle of its own: it takes the mean angle of the face. The seam
                # lies on the pad, so the last face of a ring ends at one whole turn.
                ring_angles = [angle[i] for i in f if 0 < i < len(verts) - 1]
                wrap = max(ring_angles) - min(ring_angles) > np.pi
                turn = lambda x: x + 2 * np.pi if wrap and x < np.pi else x
                mean = float(np.mean([turn(x) for x in ring_angles]))
                for loop, i in zip(face.loops, order):
                    if nail:
                        k = order.index(i)
                        spot = np.array(rule['uv']['nail']) + 0.0015 * np.array(
                            [np.cos(2.1 * k), np.sin(2.1 * k)]
                        )
                    else:
                        pole = i == 0 or i == len(verts) - 1
                        around = mean if pole else turn(angle[i])
                        spot = np.array(rule['uv']['skin']) + density * np.array(
                            [along[i], (around / (2 * np.pi) - 0.5) * girth]
                        )
                    loop[uv].uv = spot.tolist()
    bm.to_mesh(me)
    bm.free()
    me.update()
    assert all(i >= first for ids in owners.values() for i in ids)
    for name, ids in owners.items():
        for i in ids:
            sa.set_weight_row(body, i, {name: 1.0})
    return owners


def smoothstep(a, b, x):
    t = np.clip((np.asarray(x, float) - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def palm_entries(body, rule, frames, wrists, to_body, skip=()):
    """The triangles of each paw for the paint of the maps (tools/palm_paint.py), before the
    digits come: each face with a vertex past `palm.from` units along the paw from the wrist joint
    and within `palm.reach` units of the axis of the paw. Each corner has the share of the plain
    skin: smoothstep(palm.from, palm.to) of its place along the paw. `skin` is the box of the
    clean skin patch of the digits in the map. `to_body` maps a mesh point to the axes of the
    frames, and `skip` holds the vertices of the parts that keep their paint, such as the claws.
    Gives the content of the file."""
    me = body.data
    palm = rule['palm']
    uv = me.uv_layers.active.data
    S = np.array([to_body(v.co) for v in me.vertices])
    skip = set(int(i) for i in skip)
    share = np.zeros(len(S))
    for side in 'LR':
        a = frames[side][:, 0]
        v = S - np.asarray(wrists[side], float)
        along = v @ a
        near = np.linalg.norm(v - np.outer(along, a), axis=1) < palm['reach']
        share = np.maximum(share, np.where(near, smoothstep(palm['from'], palm['to'], along), 0))
    faces = []
    for p in me.polygons:
        vs = list(p.vertices)
        if share[vs].max() <= 0 or skip.intersection(vs):
            continue
        corners = [(list(uv[l].uv), float(share[v])) for l, v in zip(p.loop_indices, vs)]
        for k in range(1, len(corners) - 1):
            tri = [corners[0], corners[k], corners[k + 1]]
            faces.append(
                {
                    'uv': [[round(x, 6) for x in c[0]] for c in tri],
                    'share': [round(c[1], 4) for c in tri],
                }
            )
    # The box of the skin patch: the UVs that add_mesh() gives the longest and the widest digit.
    density = rule['uv']['density']
    length = max(d['length'] + min(d['width'], d['thick']) for d in rule['list'])
    girth = max(np.pi * (d['width'] + d['thick']) / 2 for d in rule['list'])
    u, v = rule['uv']['skin']
    skin = [u - density * 0.02, v - density * girth / 2, u + density * length, v + density * girth / 2]
    return {'skin': [round(float(x), 6) for x in skin], 'faces': faces}


def write_palms(body, rule, frames, wrists, to_body, path, skip=()):
    """Writes the paw triangles (`palm_entries()`) to a JSON file. Gives the count of the
    triangles."""
    entries = palm_entries(body, rule, frames, wrists, to_body, skip)
    with open(path, 'w') as fh:
        json.dump(entries, fh, indent=1)
        fh.write('\n')
    return len(entries['faces'])

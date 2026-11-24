"""The point edits that the redits.py of each hand chain shares (tools/blender/hand/README.md).
Each redits.py imports these functions, so that its map_points() and the callers of the chain
find them in the module of the chain."""

import numpy as np


def smoothstep(a, b, x):
    t = np.clip((x - a) / (b - a), 0.0, 1.0)
    return t * t * (3 - 2 * t)


def tail_share(X, params=None):
    """1 for a point of the tail, 0 for each other point. The tail of the fox is a loose part of
    the source, so the caller gives its mask as params['_tail'] (a bool or float array for X)."""
    t = (params or {}).get('_tail')
    if t is None:
        return np.zeros(len(X))
    return np.asarray(t, float)


def rigid_parts(X, D, params):
    """Gives each loose part (params['_part'], the part id of each point, -1 for the body) the
    move of its middle, so that a whisker or a brow strip moves as one piece."""
    part = (params or {}).get('_part')
    if part is None:
        return D
    part = np.asarray(part)
    for p in np.unique(part[part >= 0]):
        ids = part == p
        D[ids] = D[ids].mean(axis=0)
    return D


def eye_clear(X, e, params):
    """1 away from both eyes, 0 near them: a smoothstep from 0 at the distance eyeClear[0] to 1 at
    eyeClear[1] from the middle of the nearer eyeball (`centers` of the edit `eyes`)."""
    ce_ = next(x for x in params['edits'] if x['kind'] == 'eyes')['centers']
    d = np.min([np.linalg.norm(X - np.array(ce_[s], float), axis=1) for s in ('L', 'R')], axis=0)
    return smoothstep(e['eyeClear'][0], e['eyeClear'][1], d)


def head(X, e, params):
    """Scales the head about the point `center` by s, with a share w that goes from 0 at the
    height a to 1 at the height b (a smoothstep), so that the neck fades."""
    c, s = np.array(e['center'], float), e['scale']
    w = smoothstep(e['fade'][0], e['fade'][1], X[:, 1])[:, None]
    return X + w * (s - 1) * (X - c)


def legs(X, e, params):
    """Makes the legs longer along y (the height), as the fox legs (assets/models/fox/README.md,
    "Longer legs"): g(y) = y + (k - 1) G(y), G the integral of the band b from 0 to y. b is 0 below
    a, a smoothstep to 1 at b, 1 to c, a smoothstep to 0 at d. A tail point moves up by the full
    rise. x and z stay."""
    k, (a, b, c, d) = e['k'], e['band']
    ys = np.linspace(0, 1.2, 12001)
    band = smoothstep(a, b, ys) * (1 - smoothstep(c, d, ys))
    G = np.concatenate([[0], np.cumsum((band[1:] + band[:-1]) / 2 * np.diff(ys))])
    rise = (k - 1) * G[-1]
    g = X[:, 1] + (k - 1) * np.interp(X[:, 1], ys, G)
    t = tail_share(X, params)
    Y = X.copy()
    Y[:, 1] = X[:, 1] + (1 - t) * (g - X[:, 1]) + t * rise
    return Y


def shin(X, e, params):
    """Makes each shin thicker: each point of the leg moves away from the line from the ankle
    joint to the knee joint of its side, in the plane of its height (x and z), by the factor
    1 + (k - 1) b(y), with b a smoothstep from 0 at y a to 1 at y b, 1 to y c, and a smoothstep
    to 0 at y d. The joints lie on the line, so they stay. A tail point and each point farther
    than `reach` from the line stay."""
    Y = X.copy()
    a, b, c, d = e['band']
    bump = smoothstep(a, b, X[:, 1]) * (1 - smoothstep(c, d, X[:, 1]))
    t = tail_share(X, params)
    for sign in (1.0, -1.0):
        m = np.array([sign, 1, 1])
        lo = np.array(params['sourceJoints']['foot_L']['head'], float) * m
        hi = np.array(params['sourceJoints']['shin_L']['head'], float) * m
        u = np.clip((X[:, 1] - lo[1]) / (hi[1] - lo[1]), -1, 2)
        axis = lo + u[:, None] * (hi - lo)
        off = X - axis
        off[:, 1] = 0
        near = (np.linalg.norm(off, axis=1) < e['reach']) & (sign * X[:, 0] > 0.0)
        f = (1 + (e['k'] - 1) * bump) * (1 - t) + t
        Y[near] = axis[near] + off[near] * f[near, None] + (X[near] - axis[near] - off[near])
    return Y


def arm_girth(X, e, params):
    """Makes each arm thicker: each point of the arm moves away from the line of the rest arm (from
    the shoulder joint to the wrist joint of its side) in the plane square to the line, by the
    factor k(x) of `table` ([x, k] rows, linear between them, x of the left side). The share fades
    from 1 at the distance `reach`[0] from the line to 0 at `reach`[1], so that the trunk, the head,
    and the whiskers stay. The joints lie on the line, so they stay."""
    Y = X.copy()
    tab = np.array(e['table'], float)
    r0, r1 = e['reach']
    for sign in (1.0, -1.0):
        m = np.array([sign, 1, 1])
        a = np.array(params['sourceJoints']['upper_arm_L']['head'], float) * m
        b = np.array(params['sourceJoints']['hand_L']['head'], float) * m
        u = (b - a) / np.linalg.norm(b - a)
        v = X - a
        t = v @ u
        off = v - np.outer(t, u)
        dist = np.linalg.norm(off, axis=1)
        x = sign * X[:, 0]
        k = np.interp(x, tab[:, 0], tab[:, 1])
        w = (
            (1 - smoothstep(r0, r1, dist))
            * (sign * X[:, 0] > 0)
            * (X[:, 1] > e['y'][0])
            * (X[:, 1] < e['y'][1])
        )
        Y += (w * (k - 1))[:, None] * off
    return Y


def cheeks(X, e, params):
    """Makes the cheeks rounder: each point near the cheek point of its side (`center`, the left
    side, mirrored on the right) moves by `push` units along `dir` (the left side, mirrored), with a
    share of 1 to the distance reach[0] and a smoothstep to 0 at reach[1]. The share is 0 near the
    eyes (eye_clear()), so the sockets keep their form. The eyeballs stay, and each loose part
    moves as one piece."""
    D = np.zeros_like(X)
    clear = eye_clear(X, e, params)
    eye = np.asarray(
        (params or {}).get('_eyeSide')
        if (params or {}).get('_eyeSide') is not None
        else np.zeros(len(X))
    )
    for sign in (1.0, -1.0):
        m = np.array([sign, 1, 1])
        c = np.array(e['center'], float) * m
        u = np.array(e['dir'], float) * m
        u /= np.linalg.norm(u)
        dist = np.linalg.norm(X - c, axis=1)
        w = (1 - smoothstep(e['reach'][0], e['reach'][1], dist)) * clear * (sign * X[:, 0] > 0)
        D += (e['push'] * w)[:, None] * u
    D[eye != 0] = 0
    return X + rigid_parts(X, D, params)


def muzzle(X, e, params):
    """Makes the muzzle shorter: each point moves back (-z) by (1 - k) G(z), G the integral of the
    band b from the back to z. b is 0 below z a, a smoothstep to 1 at b, 1 to c, and a smoothstep to
    0 at d, so the part in front of d (the nose) moves back as one piece, and the band from a to d
    gets shorter. The share fades by y: 1 from y[1] to y[2], a smoothstep to 0 below y[0] and above
    y[3], so the forehead and the chest stay. The share is 0 near the eyes (eye_clear()). The
    eyeballs and the tail stay, and each loose part moves as one piece."""
    a, b, c, d = e['band']
    zs = np.linspace(-0.3, 0.4, 7001)
    band = smoothstep(a, b, zs) * (1 - smoothstep(c, d, zs))
    G = np.concatenate([[0], np.cumsum((band[1:] + band[:-1]) / 2 * np.diff(zs))])
    y0, y1, y2, y3 = e['y']
    wy = smoothstep(y0, y1, X[:, 1]) * (1 - smoothstep(y2, y3, X[:, 1]))
    w = wy * eye_clear(X, e, params) * (1 - tail_share(X, params))
    D = np.zeros_like(X)
    D[:, 2] = -(1 - e['k']) * np.interp(X[:, 2], zs, G) * w
    eye = (params or {}).get('_eyeSide')
    if eye is not None:
        D[np.asarray(eye) != 0] = 0
    return X + rigid_parts(X, D, params)


def rotation(axis, angle):
    """The matrix of a turn by `angle` radians about the unit `axis` (right hand)."""
    a = np.asarray(axis, float) / np.linalg.norm(axis)
    K = np.array([[0, -a[2], a[1]], [a[2], 0, -a[0]], [-a[1], a[0], 0]])
    return np.eye(3) + np.sin(angle) * K + (1 - np.cos(angle)) * K @ K


def paw_axis(joints, side):
    """The rest forearm axis of a side (from the forearm joint to the wrist joint), outward, and the
    forearm joint, in the body axes. The right side mirrors the left joints."""
    m = np.array([1.0 if side == 'L' else -1.0, 1, 1])
    f = np.array(joints['forearm_L']['head'], float) * m
    h = np.array(joints['hand_L']['head'], float) * m
    return f, (h - f) / np.linalg.norm(h - f)


def paw_turn_angle(params, side, ring_edges=None):
    """The turn of the paw of a side in radians: whole ring steps of 360 / ring_edges degrees."""
    ring_edges = ring_edges or params.get('ringEdges', 8)
    return np.radians(params.get('pawTurn', {}).get(side, 0) * 360.0 / ring_edges)


def eye_balls(X, params):
    """The side of the eyeball of each point (1 left, -1 right, 0 none): the loose parts with a
    point count inside `ballVerts` of the params (default 80 to 100, params['_part']), by the
    sign of their middle x. None with no parts."""
    part = (params or {}).get('_part')
    if part is None:
        return None
    part = np.asarray(part)
    lo, hi = params.get('ballVerts', (80, 100))
    out = np.zeros(len(X))
    for p in np.unique(part[part >= 0]):
        ids = part == p
        if lo < ids.sum() < hi:
            out[ids] = np.sign(X[ids, 0].mean())
    return out


def arm_source_x(x, params):
    """The x of the source for an x of the left arm after the edit `armStretch`, on the line of
    the rest arm (the inverse of arm_stretch_g()). With no edit, x stays."""
    e = next((e for e in params.get('edits', []) if e['kind'] == 'armStretch'), None)
    if e is None:
        return x
    a, u, t_w = arm_stretch_parts(params, 'L')
    ts = np.linspace(-0.1, 0.6, 7001)
    t = (np.asarray(x, float) - a[0]) / u[0]
    return a[0] + np.interp(t, arm_stretch_g(ts, e, t_w), ts) * u[0]


def arm_stretch(X, e, params):
    """Makes the upper arm and the forearm of each side longer by the factor k (the edit
    `armStretch`): each point of the side with |x| over the shoulder joint moves along the line of
    the rest arm u (from the shoulder joint to the wrist joint) from its place t on the line to
    g(t) (arm_stretch_g()). The share fades from 1 at the distance reach[0] from the line to 0 at
    reach[1], so that the jowls and the belly stay. The paw keeps its size and its form."""
    Y = X.copy()
    r0, r1 = e['reach']
    for side, sign in (('L', 1.0), ('R', -1.0)):
        a, u, t_w = arm_stretch_parts(params, side)
        v = X - a
        t = v @ u
        dist = np.linalg.norm(v - np.outer(t, u), axis=1)
        w = (1 - smoothstep(r0, r1, dist)) * (sign * X[:, 0] > a[0] * sign)
        Y += (w * (arm_stretch_g(t, e, t_w) - t))[:, None] * u
    return Y


def arm_stretch_g(t, e, t_w):
    """The place along the arm line after the edit `armStretch`: g(t) = t + (k - 1) G(t), G the
    integral of the band b from 0 to t. b is a smoothstep from 0 at -ramp to 1 at ramp, 1 to the
    wrist, and a smoothstep to 0 from t_w - ramp to t_w + ramp. Thus the upper arm and the forearm
    grow by k, and the paw past the wrist moves as one piece by (k - 1) t_w."""
    r = e['ramp']
    ts = np.linspace(-0.1, 0.6, 7001)
    band = smoothstep(-r, r, ts) * (1 - smoothstep(t_w - r, t_w + r, ts))
    G = np.concatenate([[0], np.cumsum((band[1:] + band[:-1]) / 2 * np.diff(ts))])
    G -= np.interp(0.0, ts, G)
    return t + (e['k'] - 1) * np.interp(t, ts, G)


def arm_stretch_parts(params, side):
    """The line of the rest arm of a side for the edit `armStretch`: the shoulder joint a, the unit
    direction u from it to the wrist joint, and the length t_w to the wrist joint."""
    m = np.array([1.0 if side == 'L' else -1.0, 1, 1])
    a = np.array(params['sourceJoints']['upper_arm_L']['head'], float) * m
    w = np.array(params['sourceJoints']['hand_L']['head'], float) * m
    t_w = float(np.linalg.norm(w - a))
    return a, (w - a) / t_w, t_w


def box_distance(X, box):
    """The distance of each point from the box `box` ([lo, hi] corners), 0 inside."""
    lo, hi = np.array(box[0], float), np.array(box[1], float)
    return np.linalg.norm(np.maximum(np.maximum(lo - X, X - hi), 0), axis=1)


def head_wide(X, e, params):
    """Makes the head wider: each point moves away from the middle plane by (s - 1) w x, with w a
    smoothstep from 0 at the height fade[0] to 1 at fade[1], so that the neck fades. Each loose
    part (an eyeball, a whisker strip) moves as one piece, so the balls keep their form."""
    w = smoothstep(e['fade'][0], e['fade'][1], X[:, 1])
    D = np.zeros_like(X)
    D[:, 0] = (e['scale'] - 1) * w * X[:, 0]
    return X + rigid_parts(X, D, params)


def mouth_fill(X, e, params):
    """Makes the mouth slit shallow, so the thick dark line of its shade gets thin and short: each
    point in the box `box` (x half width, y range, z range) more than the depth `keep` behind the
    front skin (the largest z of the points within `near` of it in x and y) moves forward to that
    depth. keep is keep[0] at the middle plane and keep[1] from |x| wide[1] on (a smoothstep from
    wide[0]), so the line fades to the corners. The loose parts stay."""
    Y = X.copy()
    (hx, y0, y1, z0, z1) = e['box']
    inside = (
        (np.abs(X[:, 0]) < hx) & (X[:, 1] > y0) & (X[:, 1] < y1) & (X[:, 2] > z0) & (X[:, 2] < z1)
    )
    part = (params or {}).get('_part')
    if part is not None:
        # The loose parts stay: the eyeballs, and the inside of the mouth, which would show
        # through the lips as a tongue.
        inside &= np.asarray(part) < 0
    ids = np.nonzero(inside)[0]
    if not len(ids):
        return Y
    Q = X[ids]
    front = np.array(
        [
            Q[(np.abs(Q[:, 0] - q[0]) < e['near']) & (np.abs(Q[:, 1] - q[1]) < e['near']), 2].max()
            for q in Q
        ]
    )
    keep = e['keep'][0] + (e['keep'][1] - e['keep'][0]) * smoothstep(
        e['wide'][0], e['wide'][1], np.abs(Q[:, 0])
    )
    D = np.zeros_like(X)
    D[ids, 2] = np.maximum(front - keep - Q[:, 2], 0)
    return X + D

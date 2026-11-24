"""Point edits of the rest mesh of the new Tripo fox, as pure maps of points in the body axes (y up,
+z forward, +x the left side). The build (build.py) moves the mesh with them, and
make_config.py moves the joints with the same maps, so that the bones fit the edited mesh."""

import numpy as np

from redits_lib import (
    arm_girth,
    cheeks,
    head,
    legs,
    muzzle,
    paw_axis,
    paw_turn_angle,
    rotation,
    shin,
    smoothstep,
)


def paw(X, e, params):
    """Scales each paw past the wrist in the frame of the paw (assets/models/wolf/README.md, "Paw
    size"): origin the wrist joint c, a the rest forearm axis, w the width axis (the left width
    axis of the source, turned with the paw of the side), n = a x w. With d the distance along a
    and s = smoothstep(0, ramp, d), the point c + (1 - (1 - L) s) d a + (1 - (1 - W) s) (v . w) w +
    (1 - (1 - T) s) (v . n) n takes its place. The points up to the wrist joint stay."""
    Y = X.copy()
    for side, sign in (('L', 1.0), ('R', -1.0)):
        m = np.array([sign, 1, 1])
        f, a = paw_axis(params['sourceJoints'], side)
        c = np.array(params['sourceJoints']['hand_L']['head'], float) * m
        w = rotation(a, paw_turn_angle(params, side)) @ (np.array(e['width'], float) * m)
        w -= (w @ a) * a
        w /= np.linalg.norm(w)
        n = np.cross(a, w)
        v = X - c
        d = v @ a
        on = (sign * X[:, 0] > 0.15) & (d > 0)
        s = smoothstep(0, e['ramp'], d)
        L = 1 - (1 - e['length']) * s
        W = 1 - (1 - e['wide']) * s
        T = 1 - (1 - e.get('thick', 1.0)) * s
        new = c + (L * d)[:, None] * a + (W * (v @ w))[:, None] * w + (T * (v @ n))[:, None] * n
        Y[on] = new[on]
    return Y


def eyes(X, e, params):
    """Scales each eyeball and its socket about the middle of the sphere of the eyeball of its side
    (`centers`, L and R) by s: each point of the side within r_in of the middle moves toward it by
    s, and the share falls by a smoothstep to 0 at r_out, so the socket and its lining shrink with
    the ball (assets/models/wolf/README.md, "Eye size"). Past the ball (r_ball to r_in), the share
    also falls by a smoothstep toward the middle plane (x from `mid` to 0), so that the skin between
    the eyes does not part, and the ball keeps its form. The
    whiskers and the nose (points in front of z_keep) stay."""
    Y = X.copy()
    # The side of each point: the sign of its x, or for an eyeball point the side of its ball
    # (params['_eyeSide']), because the balls of the fox cross the middle plane a little.
    side_of = np.sign(X[:, 0])
    given = (params or {}).get('_eyeSide')
    if given is not None:
        side_of = np.where(np.asarray(given) != 0, given, side_of)
    for side, sign in (('L', 1.0), ('R', -1.0)):
        c = np.array(e['centers'][side], float)
        dist = np.linalg.norm(X - c, axis=1)
        near_mid = (1 - smoothstep(0.0, e['mid'], sign * X[:, 0])) * smoothstep(
            e['rBall'], e['rIn'], dist
        )
        w = (1 - smoothstep(e['rIn'], e['rOut'], dist)) * (1 - near_mid)
        w[(side_of != sign) | (X[:, 2] > e['zKeep'])] = 0
        Y += w[:, None] * (e['scale'] - 1) * (X - c)
    return Y


def arm_stretch_parts(params, side):
    """The line of the rest arm of a side for the edit `armStretch`: the shoulder joint a, the unit
    direction u from it to the wrist joint, and the length t_w to the wrist joint."""
    m = np.array([1.0 if side == 'L' else -1.0, 1, 1])
    a = np.array(params['sourceJoints']['upper_arm_L']['head'], float) * m
    w = np.array(params['sourceJoints']['hand_L']['head'], float) * m
    t_w = float(np.linalg.norm(w - a))
    return a, (w - a) / t_w, t_w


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


EDITS = {
    'legs': legs,
    'shin': shin,
    'head': head,
    'paw': paw,
    'eyes': eyes,
    'armGirth': arm_girth,
    'cheeks': cheeks,
    'muzzle': muzzle,
    'armStretch': arm_stretch,
}


def map_points(X, params, tail=None, eye_side=None, part=None):
    """Moves the points X (n x 3, body axes) by each point edit of the params, in order.
    params['sourceJoints'] holds the joints of the source (make_config.SOURCE). eye_side gives
    +1 or -1 for each point of the left or the right eyeball, and 0 for each other point."""
    X = np.asarray(X, float)
    params = dict(params, _tail=tail, _eyeSide=eye_side, _part=part)
    for e in params.get('edits', []):
        X = EDITS[e['kind']](X, e, params)
    return X

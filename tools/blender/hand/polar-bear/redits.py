"""Point edits of the rest mesh of the new Tripo polar bear, as pure maps of points in the body axes (y up,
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
    """Scales each paw past the wrist in the frame of the paw (assets/models/fox/README.md, "Paw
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
    the ball (assets/models/fox/README.md, "Eye size"). Past the ball (r_ball to r_in), the share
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


def leg_girth(X, e, params):
    """Makes each leg thinner or thicker: each point of the leg moves toward or away from the line
    from the ankle joint through the knee joint to the hip joint of its side (two straight parts),
    in the plane of its height (x and z), by the factor k(y) of `table` ([y, k] rows, linear
    between them). The share fades from 1 at the distance reach[0] from the line to 0 at
    reach[1]. The joints lie on the line, so they stay."""
    Y = X.copy()
    tab = np.array(e['table'], float)
    r0, r1 = e['reach']
    J = params['sourceJoints']
    for sign in (1.0, -1.0):
        m = np.array([sign, 1, 1])
        foot = np.array(J['foot_L']['head'], float) * m
        knee = np.array(J['shin_L']['head'], float) * m
        hip = np.array(J['thigh_L']['head'], float) * m
        ys = np.array([foot[1], knee[1], hip[1]])
        cx = np.interp(X[:, 1], ys, [foot[0], knee[0], hip[0]])
        cz = np.interp(X[:, 1], ys, [foot[2], knee[2], hip[2]])
        off = np.c_[X[:, 0] - cx, np.zeros(len(X)), X[:, 2] - cz]
        dist = np.linalg.norm(off, axis=1)
        k = np.interp(X[:, 1], tab[:, 0], tab[:, 1])
        w = (1 - smoothstep(r0, r1, dist)) * (sign * X[:, 0] > 0)
        Y += (w * (k - 1))[:, None] * off
    return Y


def claws(X, params, X0):
    """Gives each claw (a loose part of `claws.paw` points of the params on a paw) the move of its
    middle by the edits, and scales it about that middle by claws.scale, so that the claws keep
    their form and fit the smaller paws. X0 holds the points before the edits."""
    rule = params.get('claws')
    part = (params or {}).get('_part')
    if not rule or part is None or not rule.get('scale'):
        return X
    part = np.asarray(part)
    Y = X.copy()
    for p in np.unique(part[part >= 0]):
        ids = np.flatnonzero(part == p)
        if len(ids) != rule['paw'] or X0[ids, 1].mean() < 0.5:
            continue
        mid0 = X0[ids].mean(axis=0)
        mid = X[ids].mean(axis=0)
        Y[ids] = mid + rule['scale'] * (X0[ids] - mid0)
    return Y


EDITS = {
    'legs': legs,
    'legGirth': leg_girth,
    'shin': shin,
    'head': head,
    'paw': paw,
    'eyes': eyes,
    'armGirth': arm_girth,
    'cheeks': cheeks,
    'muzzle': muzzle,
}


def map_points(X, params, tail=None, eye_side=None, part=None):
    """Moves the points X (n x 3, body axes) by each point edit of the params, in order.
    params['sourceJoints'] holds the joints of the source (make_config.SOURCE). eye_side gives
    +1 or -1 for each point of the left or the right eyeball, and 0 for each other point."""
    X = np.asarray(X, float)
    X0 = X.copy()
    params = dict(params, _tail=tail, _eyeSide=eye_side, _part=part)
    for e in params.get('edits', []):
        X = EDITS[e['kind']](X, e, params)
    return claws(X, params, X0)

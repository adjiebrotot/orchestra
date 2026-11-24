"""Point edits of the rest mesh of the new Tripo fox, as pure maps of points in the body axes (y up,
+z forward, +x the left side). The build (build.py) moves the mesh with them, and
make_config.py moves the joints with the same maps, so that the bones fit the edited mesh."""

import numpy as np

from redits_lib import (
    arm_girth,
    arm_source_x,  # noqa: F401 (build.py reads ce.arm_source_x)
    arm_stretch,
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

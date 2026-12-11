"""The point edits of the rest mesh of the Tripo polar bear: the table EDITS of the edit kinds of
params.json, and map_points(). Each edit is a pure map of points in the body axes (y up, +z
forward, +x the left side). The shared edits come from redits_lib.py. The build (build.py) moves
the mesh with map_points(), and make_config.py moves the joints with the same maps, so that the
bones fit the edited mesh."""

import numpy as np

from redits_lib import (
    arm_girth,
    cheeks,
    eyes_by_side,
    head,
    legs,
    muzzle,
    paw,
    paw_axis,  # noqa: F401 (a caller reads ce.paw_axis)
    paw_turn_angle,  # noqa: F401 (a caller reads ce.paw_turn_angle)
    point_map,
    rotation,  # noqa: F401 (a caller reads ce.rotation)
    shin,
    smoothstep,
)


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
    'eyes': eyes_by_side,
    'armGirth': arm_girth,
    'cheeks': cheeks,
    'muzzle': muzzle,
}


map_points = point_map(EDITS, last=claws)

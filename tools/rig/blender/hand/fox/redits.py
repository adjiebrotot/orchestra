"""The point edits of the rest mesh of the Tripo fox: the table EDITS of the edit kinds of
params.json, and map_points(). Each edit is a pure map of points in the body axes (y up, +z
forward, +x the left side). The shared edits come from redits_lib.py. The build (build.py) moves
the mesh with map_points(), and make_config.py moves the joints with the same maps, so that the
bones fit the edited mesh."""

from functools import partial

import numpy as np

from redits_lib import (
    arm_girth,
    arm_source_x,  # noqa: F401 (a caller reads ce.arm_source_x)
    arm_stretch,
    cheeks,
    eyes_by_part,
    head,
    head_wide,
    legs,
    mouth_fill,
    muzzle,
    paw,
    paw_axis,  # noqa: F401 (a caller reads ce.paw_axis)
    paw_turn_angle,  # noqa: F401 (a caller reads ce.paw_turn_angle)
    point_map,
    rotation,  # noqa: F401 (a caller reads ce.rotation)
    shin,
    smile,
    smoothstep,  # noqa: F401 (a caller reads ce.smoothstep)
)


def arm_even(X, e, params):
    """Moves the left paw of the source in along -x, so that the left arm takes the length of the
    mirror of the right arm (the edit `armEven`, assets/models/fox/README.md, "Even arms"). The
    left forearm of the Tripo mesh is longer by one long quad band before the paw. Each point of the
    left arm (x over `table[0][0]`, y from `y[0]` to `y[1]`) moves by -s(x) along x, with s linear
    between the rows of `table` ([x, s]) and constant past its last row, so the paw moves as one
    piece. The joints of the config (params['_joints']) are places on the mirror of the right arm,
    so they stay."""
    if params.get('_joints'):
        return X
    tab = np.array(e['table'], float)
    on = (X[:, 0] > tab[0, 0]) & (X[:, 1] > e['y'][0]) & (X[:, 1] < e['y'][1])
    Y = X.copy()
    Y[on, 0] -= np.interp(X[on, 0], tab[:, 0], tab[:, 1])
    return Y


EDITS = {
    'armEven': arm_even,
    'armStretch': arm_stretch,
    'mouthFill': mouth_fill,
    'headWide': head_wide,
    'legs': legs,
    'shin': shin,
    'head': head,
    'paw': partial(paw, stretch='edits'),
    'eyes': eyes_by_part,
    'armGirth': arm_girth,
    'cheeks': cheeks,
    'muzzle': muzzle,
    'smile': smile,
}


map_points = point_map(EDITS)

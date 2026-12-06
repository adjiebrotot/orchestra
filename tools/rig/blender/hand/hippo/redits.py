"""The point edits of the rest mesh of the Tripo hippo: the table EDITS of the edit kinds of
params.json, and map_points(). Each edit is a pure map of points in the body axes (y up, +z
forward, +x the left side). The shared edits come from redits_lib.py. The build (build.py) moves
the mesh with map_points(), and make_config.py moves the joints with the same maps, so that the
bones fit the edited mesh."""

from redits_lib import (
    arm_girth,
    arm_source_x,  # noqa: F401 (a caller reads ce.arm_source_x)
    arm_stretch,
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
    smoothstep,  # noqa: F401 (a caller reads ce.smoothstep)
)


EDITS = {
    'legs': legs,
    'shin': shin,
    'head': head,
    'paw': paw,
    'eyes': eyes_by_side,
    'armGirth': arm_girth,
    'cheeks': cheeks,
    'muzzle': muzzle,
    'armStretch': arm_stretch,
}


map_points = point_map(EDITS)

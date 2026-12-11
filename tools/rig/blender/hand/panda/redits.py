"""The point edits of the rest mesh of the Tripo panda: the table EDITS of the edit kinds of
params.json, and map_points(). Each edit is a pure map of points in the body axes (y up, +z
forward, +x the left side). The shared edits come from redits_lib.py. The build (build.py) moves
the mesh with map_points(), and make_config.py moves the joints with the same maps, so that the
bones fit the edited mesh."""

from functools import partial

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


EDITS = {
    'mouthFill': mouth_fill,
    'headWide': head_wide,
    'legs': legs,
    'shin': shin,
    'head': head,
    'paw': partial(paw, stretch='pre'),
    'eyes': eyes_by_part,
    'armGirth': arm_girth,
    'cheeks': cheeks,
    'muzzle': muzzle,
    'smile': smile,
    'armStretch': arm_stretch,
}


map_points = point_map(EDITS, pre=True)

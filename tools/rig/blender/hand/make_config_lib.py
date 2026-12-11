"""The steps that the make_config.py of each hand chain shares (tools/rig/blender/hand/README.md). Each
make_config.py keeps its joints SOURCE, its rolls ROLLS, and the keys of its own config, and calls
these functions with its params P. The module imports the redits.py of the chain that runs."""

import json
import os
import subprocess
import sys

import numpy as np

import redits as ce


def read_json(*parts):
    """Gives the JSON value of the file at the joined path `parts`."""
    with open(os.path.join(*parts)) as f:
        return json.load(f)


def source_joints(source):
    """The joints of the source for params['sourceJoints']: a head and a tail for each joint."""
    out = {}
    for name, (head, tail) in source.items():
        out[name] = {'head': list(head), 'tail': tail}
    return out


def turned(P, head, side):
    """A point of the left fingers bone turned with the paw of a side (the paw turn of build.py)."""
    m = np.array([1.0 if side == 'L' else -1.0, 1, 1])
    f, axis = ce.paw_axis(P['sourceJoints'], side)
    return ce.rotation(axis, ce.paw_turn_angle(P, side)) @ (np.array(head, float) * m - f) + f


def mapped_joints(P, source, rolls, tail_joints, map_params=None):
    """The joints of the config: each joint of `source` and fingers_R, moved through the paw turns
    and the point edits of the params. `tail_joints` names the joints of the tail. map_points()
    gets `map_params` in place of P when the chain gives it."""
    out = {}
    for name in list(source) + ['fingers_R']:
        if name in ('fingers_L', 'fingers_R'):
            side = name[-1]
            head, tail = source['fingers_L']
            head, tail = turned(P, head, side), turned(P, tail, side)
        else:
            head, tail = source[name]
        pts = [np.array(head, float)] + (
            [np.array(tail, float)] if not isinstance(tail, str) else []
        )
        pts = np.array(pts)
        tail_mask = np.full(len(pts), name in tail_joints)
        pts = ce.map_points(pts, P if map_params is None else map_params, tail_mask)
        joint = {'head': [round(float(x), 6) for x in pts[0]]}
        joint['tail'] = [round(float(x), 6) for x in pts[1]] if len(pts) > 1 else tail
        if name in rolls or name == 'fingers_R':
            joint['roll'] = rolls.get(name, 'palm')
        out[name] = joint
    return out


def mapped_box(P, lo, hi):
    """The corners lo and hi of a box of the source, moved through the point edits of the params."""
    return [[round(float(x), 6) for x in p] for p in ce.map_points(np.array([lo, hi], float), P)]


def tail_bind(P):
    """The bind direction of each tail bone: tailBind of the params, else the directions of the
    tail bones of the source."""
    unit = lambda v: [round(float(x), 4) for x in np.asarray(v, float) / np.linalg.norm(v)]
    tj = P['sourceJoints']
    return P['tailBind'] or {
        'tail': unit(np.subtract(tj['tail_tip']['head'], tj['tail']['head'])),
        'tail_tip': unit(np.subtract(tj['tail_tip']['tail'], tj['tail_tip']['head'])),
    }


def write_config(cfg, path):
    """Writes the config as JSON with an indent of 2 and a last new line."""
    with open(path, 'w') as f:
        json.dump(cfg, f, indent=2)
        f.write('\n')


def leg_turns(root, path, values):
    """Runs tools/rig/leg_turns.py on the config at `path` with the turns `values` (legTurns of the
    params). Prints the first line of its output, and returns the turns of its last line."""
    turns = (
        subprocess.run(
            [
                sys.executable,
                '-I',
                os.path.join(root, 'tools/rig/leg_turns.py'),
                path,
                *map(str, values),
            ],
            capture_output=True,
            text=True,
            check=True,
        )
        .stdout.strip()
        .splitlines()
    )
    print(turns[0])
    return json.loads(turns[-1])


def seat_leg_note(lt, more=''):
    """The note of legTurns for a body whose thighs lie on the seat. A fourth value of `lt` is the
    heel turn of the foot. `more` follows the note."""
    heel = (
        (
            f', and the foot turns {lt[3]} degrees with the heel up, the toes flat on the floor, so that '
            'the seat is higher'
        )
        if len(lt) > 3
        else ''
    )
    return (
        'legTurns gives the world turn of each left leg bone from the seated bind to the source: '
        'the thigh slopes {} degrees down and {} degrees out, and the shin leans {} degrees forward '
        'of vertical, so that most of the thigh lies on the seat{} (uv run --no-project --with numpy '
        'python -I tools/rig/leg_turns.py <config> {}).'.format(
            *lt[:3], heel, ' '.join(map(str, lt))
        )
    ) + more

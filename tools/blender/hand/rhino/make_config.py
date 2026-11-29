"""Writes tools/mesh-rigs/simple/rhino-tripo.json from the measured joints of the Tripo rhino
and the parameters of tools/blender/hand/rhino/params.json. The joints are measured on the source mesh, then
mapped through the paw turns and the point edits of the params (redits.py), so that the config
holds the joints of the edited mesh.

    uv run --no-project --with numpy python -I tools/blender/hand/rhino/make_config.py
"""

import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, '..', '..', '..', '..'))
sys.path.insert(0, os.path.dirname(HERE))
sys.path.insert(0, HERE)
import make_config_lib as mcl  # noqa: E402

P = json.load(open(os.path.join(HERE, 'params.json')))

#: The joints of the source (body units and axes: 1 unit from the soles to the ear tips, the
#: soles at y 0, +z forward, +x the left side), measured on sections of the mesh and its loops.
SOURCE = {
    'root': ([0, 0, 0], [0, 0, 0.1]),
    'hips': ([0, 0.23, -0.11], 'spine'),
    'spine': ([0, 0.32, -0.115], 'spine1'),
    'spine1': ([0, 0.42, -0.115], 'chest'),
    'chest': ([0, 0.51, -0.12], 'neck'),
    'neck': ([0, 0.60, -0.125], 'head'),
    'head': ([0, 0.665, -0.10], [0, 0.97, -0.06]),
    'ear_L': ([0.085, 0.885, -0.015], [0.11, 1.0, 0.008]),
    'clavicle_L': ([0.02, 0.588, -0.11], 'upper_arm_L'),
    'upper_arm_L': ([0.14, 0.588, -0.092], 'forearm_L'),
    'forearm_L': ([0.25, 0.567, -0.072], 'forearm_twist_L'),
    'forearm_twist_L': ([0.3025, 0.562, -0.06], 'hand_L'),
    'hand_L': ([0.355, 0.558, -0.048], 'fingers_L'),
    'fingers_L': ([0.405, 0.556, -0.03], [0.451, 0.552, -0.025]),
    'thigh_L': P.get('hipJoint', ([0.115, 0.23, -0.045], 'shin_L')),
    'shin_L': ([0.105, 0.13, -0.072], 'foot_L'),
    'foot_L': ([0.105, 0.05, -0.075], 'toes_L'),
    'toes_L': ([0.105, 0.02, 0.0], [0.105, 0.01, 0.045]),
    'tail': ([0, 0.325, -0.25], 'tail_tip'),
    'tail_tip': ([0, 0.23, -0.283], [0, 0.135, -0.262]),
}
ROLLS = {
    'root': [0, 1, 0],
    'upper_arm_L': 'palm',
    'forearm_L': 'palm',
    'forearm_twist_L': 'palm',
    'hand_L': 'palm',
    'fingers_L': 'palm',
    'foot_L': [0, 1, 0],
    'toes_L': [0, 1, 0],
    'tail': [0, 1, 0],
    'tail_tip': [0, 1, 0],
}
TAIL_JOINTS = {'tail', 'tail_tip'}


P['sourceJoints'] = mcl.source_joints(SOURCE)


def main():
    cfg = json.load(open(os.path.join(HERE, 'base-config.json')))
    joints = mcl.mapped_joints(P, SOURCE, ROLLS, TAIL_JOINTS)
    if not P.get('pawTurn', {}).get('R'):
        joints.pop('fingers_R')
    cfg['joints'] = joints
    cfg['sourceNote'] = (
        'The Tripo P2 rhino mesh with its quads (assets/models/rhino/README.md). The hand rig '
        'assets/models/rhino/tripo-hand/rhino.blend starts from it in headless Blender with the calls '
        'of tools/blender/body_armature.py (design 4.4, "Hand rig").'
    )
    cfg['palm'] = P['palm']
    cfg['texture'] = P['sourceTexture']
    cfg['sourceNote'] = cfg['sourceNote']
    st = cfg['bind']
    st.pop('legTurns', None)
    st['tailBind'] = mcl.tail_bind(P)
    st['tailBindNote'] = P['tailBindNote']
    cfg['chair'] = P['chair']
    cfg['chairNote'] = (
        'The seat of the rig in units of this body, as the property seat of the '
        'armature of tripo-hand/rhino.blend holds it.'
    )
    c = cfg['colors']
    c['eyeBox'] = mcl.mapped_box(P, *P['eyeBox'])
    c['noseBox'] = mcl.mapped_box(P, *P['noseBox'])
    c['eyeBoxNote'] = P['eyeBoxNote']
    cfg['body'] = P['body']
    cfg['bodyNote'] = P['bodyNote']
    cfg['metersPerUnit'] = P['metersPerUnit']
    cfg['metersPerUnitNote'] = P['metersPerUnitNote']
    cfg['eyeSize'] = P['eyeSize']
    cfg['eyeSizeNote'] = (
        'The head height H of the body in units, as body-module measures it on the export, before '
        'the head size. The hand rig keeps the eyes of the mesh, so it places no pea eye.'
    )
    cfg['jointsNote'] = P['jointsNote']
    path = os.path.join(ROOT, 'tools/mesh-rigs/simple/rhino-tripo.json')
    mcl.write_config(cfg, path)
    st['legTurns'] = mcl.leg_turns(ROOT, path, P['legTurns'])
    st['note'] = (
        'legTurns gives the world turn of each left leg bone from the bind to the source. The '
        'rhino stands in the app, so the bind keeps the legs of the source: the thigh slopes {} '
        'degrees down (back of vertical) and {} degrees out, and the shin leans {} degrees forward '
        'of vertical (uv run --no-project --with numpy python -I tools/rig/leg_turns.py <config> '
        '{} {} {}).'.format(*P['legTurns'], *P['legTurns'])
    )
    mcl.write_config(cfg, path)
    print('wrote', path)


if __name__ == '__main__':
    main()

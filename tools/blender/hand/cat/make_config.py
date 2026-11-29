"""Writes tools/mesh-rigs/simple/cat-tripo.json from the measured joints of the new Tripo cat
and the parameters of tools/blender/hand/cat/params.json. The joints are measured on the source mesh, then
mapped through the paw turns and the point edits of the params (redits.py), so that the config
holds the joints of the edited mesh.

    uv run --no-project --with numpy python -I tools/blender/hand/cat/make_config.py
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
    'hips': ([0, 0.30, 0.0], 'spine'),
    'spine': ([0, 0.38, 0.03], 'spine1'),
    'spine1': ([0, 0.46, 0.06], 'chest'),
    'chest': ([0, 0.55, 0.07], 'neck'),
    'neck': ([0, 0.66, 0.055], 'head'),
    'head': ([0, 0.70, 0.06], [0, 0.92, 0.07]),
    'ear_L': ([0.09, 0.89, 0.06], [0.125, 1.0, 0.07]),
    'clavicle_L': ([0.02, 0.635, 0.06], 'upper_arm_L'),
    'upper_arm_L': ([0.095, 0.635, 0.077], 'forearm_L'),
    'forearm_L': ([0.20, 0.6346, 0.0793], 'forearm_twist_L'),
    'forearm_twist_L': ([0.255, 0.6355, 0.091], 'hand_L'),
    'hand_L': ([0.31, 0.6324, 0.112], 'fingers_L'),
    'fingers_L': ([0.36, 0.625, 0.125], [0.41, 0.62, 0.12]),
    'thigh_L': P.get('hipJoint', ([0.075, 0.29, 0.045], 'shin_L')),
    'shin_L': ([0.0715, 0.165, 0.045], 'foot_L'),
    'foot_L': ([0.077, 0.06, 0.045], 'toes_L'),
    'toes_L': ([0.09, 0.02, 0.11], [0.092, 0.01, 0.155]),
    'tail': ([0, 0.36, -0.065], 'tail_tip'),
    'tail_tip': ([0, 0.22, -0.12], [0, 0.10, -0.20]),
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
        'The fourth Tripo P2 cat mesh with its quads (assets/models/cat/README.md). The hand rig '
        'assets/models/cat/tripo-hand/cat.blend starts from it in headless Blender with the calls '
        'of tools/blender/body_armature.py (design 4.4, "Hand rig").'
    )
    cfg['palm'] = P['palm']
    cfg['texture'] = P['sourceTexture']
    cfg['sourceNote'] = cfg['sourceNote']
    st = cfg['bind']
    st.pop('legTurns', None)
    if 'bindUpper' in P:
        st['bindArms']['upper_arm'] = P['bindUpper']
    cfg['chair'] = P['chair']
    cfg['chairNote'] = (
        'The seat of the rig in units of this body, as the property seat of the '
        'armature of tripo-hand/cat.blend holds it.'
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
    path = os.path.join(ROOT, 'tools/mesh-rigs/simple/cat-tripo.json')
    mcl.write_config(cfg, path)
    st['legTurns'] = mcl.leg_turns(ROOT, path, P['legTurns'])
    st['note'] = mcl.seat_leg_note(P['legTurns'])
    mcl.write_config(cfg, path)
    print('wrote', path)


if __name__ == '__main__':
    main()

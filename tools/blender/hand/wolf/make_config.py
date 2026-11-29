"""Writes tools/mesh-rigs/simple/wolf-tripo.json from the measured joints of the Tripo wolf
and the parameters of tools/blender/hand/wolf/params.json. The joints are measured on the source mesh, then
mapped through the paw turns and the point edits of the params (redits.py), so that the config
holds the joints of the edited mesh.

    uv run --no-project --with numpy python -I tools/blender/hand/wolf/make_config.py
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
    'hips': ([0, 0.31, 0.03], 'spine'),
    'spine': ([0, 0.40, 0.025], 'spine1'),
    'spine1': ([0, 0.49, 0.035], 'chest'),
    'chest': ([0, 0.57, 0.035], 'neck'),
    'neck': ([0, 0.68, 0.035], 'head'),
    'head': ([0, 0.73, 0.04], [0, 0.95, 0.045]),
    'ear_L': ([0.065, 0.90, 0.05], [0.077, 1.0, 0.088]),
    'clavicle_L': ([0.015, 0.632, 0.04], 'upper_arm_L'),
    'upper_arm_L': ([0.10, 0.632, 0.045], 'forearm_L'),
    'forearm_L': ([0.20, 0.628, 0.045], 'forearm_twist_L'),
    'forearm_twist_L': ([0.25, 0.628, 0.053], 'hand_L'),
    'hand_L': ([0.30, 0.626, 0.062], 'fingers_L'),
    'fingers_L': ([0.355, 0.618, 0.073], [0.409, 0.613, 0.074]),
    'thigh_L': P.get('hipJoint', ([0.067, 0.29, 0.055], 'shin_L')),
    'shin_L': ([0.067, 0.165, 0.022], 'foot_L'),
    'foot_L': ([0.072, 0.06, 0.025], 'toes_L'),
    'toes_L': ([0.075, 0.02, 0.09], [0.078, 0.01, 0.142]),
    'tail': ([0, 0.42, -0.04], 'tail_tip'),
    'tail_tip': ([0, 0.27, -0.12], [0, 0.11, -0.19]),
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
        'The Tripo P2 wolf mesh with its quads (assets/models/wolf/README.md). The hand rig '
        'assets/models/wolf/tripo-hand/wolf.blend starts from it in headless Blender with the calls '
        'of tools/blender/body_armature.py (design 4.4, "Hand rig").'
    )
    cfg['palm'] = P['palm']
    cfg['texture'] = P['sourceTexture']
    cfg['sourceNote'] = cfg['sourceNote']
    st = cfg['bind']
    st.pop('legTurns', None)
    st['tailBind'] = P['tailBind']
    st['tailBindNote'] = P['tailBindNote']
    cfg['chair'] = P['chair']
    cfg['chairNote'] = (
        'The seat of the rig in units of this body, as the property seat of the '
        'armature of tripo-hand/wolf.blend holds it.'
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
    path = os.path.join(ROOT, 'tools/mesh-rigs/simple/wolf-tripo.json')
    mcl.write_config(cfg, path)
    st['legTurns'] = mcl.leg_turns(ROOT, path, P['legTurns'])
    st['note'] = mcl.seat_leg_note(P['legTurns'])
    mcl.write_config(cfg, path)
    print('wrote', path)


if __name__ == '__main__':
    main()

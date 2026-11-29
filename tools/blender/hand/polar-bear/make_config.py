"""Writes tools/mesh-rigs/simple/polar-bear-tripo.json from the measured joints of the new Tripo polar bear
and the parameters of tools/blender/hand/polar-bear/params.json. The joints are measured on the source mesh, then
mapped through the paw turns and the point edits of the params (redits.py), so that the config
holds the joints of the edited mesh.

    uv run --no-project --with numpy python -I tools/blender/hand/polar-bear/make_config.py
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
    'hips': ([0, 0.29, -0.02], 'spine'),
    'spine': ([0, 0.39, 0.0], 'spine1'),
    'spine1': ([0, 0.50, 0.015], 'chest'),
    'chest': ([0, 0.60, 0.0], 'neck'),
    'neck': ([0, 0.70, -0.015], 'head'),
    'head': ([0, 0.79, -0.02], [0, 1.0, 0.03]),
    'ear_L': ([0.085, 0.94, 0.01], [0.105, 0.99, 0.01]),
    'clavicle_L': ([0.03, 0.665, -0.01], 'upper_arm_L'),
    'upper_arm_L': ([0.125, 0.672, -0.008], 'forearm_L'),
    'forearm_L': ([0.245, 0.669, 0.0], 'forearm_twist_L'),
    'forearm_twist_L': ([0.30, 0.6685, 0.01], 'hand_L'),
    'hand_L': ([0.355, 0.670, 0.02], 'fingers_L'),
    'fingers_L': ([0.425, 0.665, 0.04], [0.463, 0.655, 0.05]),
    'thigh_L': P.get('hipJoint', ([0.092, 0.29, 0.0], 'shin_L')),
    'shin_L': ([0.104, 0.164, -0.012], 'foot_L'),
    'foot_L': ([0.11, 0.062, -0.03], 'toes_L'),
    'toes_L': ([0.12, 0.022, 0.075], [0.122, 0.01, 0.14]),
    'tail': ([0, 0.355, -0.17], [0, 0.35, -0.215]),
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
}
TAIL_JOINTS = set()


P['sourceJoints'] = mcl.source_joints(SOURCE)


def main():
    cfg = json.load(open(os.path.join(HERE, 'base-config.json')))
    joints = mcl.mapped_joints(P, SOURCE, ROLLS, TAIL_JOINTS)
    if not P.get('pawTurn', {}).get('R'):
        joints.pop('fingers_R')
    cfg['joints'] = joints
    cfg['sourceNote'] = (
        'The Tripo P2 polar bear mesh with its quads (assets/models/polar-bear/README.md). The hand '
        'rig assets/models/polar-bear/tripo-hand/polar-bear.blend starts from it in headless Blender with the calls '
        'of tools/blender/body_armature.py (design 4.4, "Hand rig").'
    )
    cfg['palm'] = P['palm']
    cfg['texture'] = P['sourceTexture']
    cfg['sourceNote'] = cfg['sourceNote']
    st = cfg['bind']
    st.pop('legTurns', None)
    cfg['chair'] = P['chair']
    cfg['chairNote'] = (
        'The seat of the rig in units of this body, as the property seat of the '
        'armature of tripo-hand/polar-bear.blend holds it.'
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
    path = os.path.join(ROOT, 'tools/mesh-rigs/simple/polar-bear-tripo.json')
    mcl.write_config(cfg, path)
    st['legTurns'] = mcl.leg_turns(ROOT, path, P['legTurns'])
    st['note'] = mcl.seat_leg_note(
        P['legTurns'],
        ' The bind arms are those of the main polar bear. The bind paw of each arm turns about its '
        'bind forearm toward supination by bindSupination degrees (paw_supination() of '
        'tools/blender/rig_mesh.py).',
    )
    mcl.write_config(cfg, path)
    print('wrote', path)


if __name__ == '__main__':
    main()

"""Writes tools/mesh-rigs/simple/pig-tripo.json from the measured joints of the Tripo pig
and the parameters of tools/blender/hand/pig/params.json. The joints are measured on the source mesh, then
mapped through the paw turns and the point edits of the params (redits.py), so that the config
holds the joints of the edited mesh.

    uv run --no-project --with numpy python -I tools/blender/hand/pig/make_config.py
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
    'hips': ([0, 0.25, -0.03], 'spine'),
    'spine': ([0, 0.36, -0.05], 'spine1'),
    'spine1': ([0, 0.45, -0.045], 'chest'),
    'chest': ([0, 0.54, -0.04], 'neck'),
    'neck': ([0, 0.63, -0.04], 'head'),
    'head': ([0, 0.67, -0.03], [0, 0.98, -0.02]),
    'ear_L': ([0.13, 0.93, 0.0], [0.24, 0.90, 0.02]),
    'clavicle_L': ([0.02, 0.61, -0.02], 'upper_arm_L'),
    'upper_arm_L': ([0.13, 0.607, -0.004], 'forearm_L'),
    'forearm_L': ([0.24, 0.607, -0.005], 'forearm_twist_L'),
    'forearm_twist_L': ([0.2925, 0.608, -0.004], 'hand_L'),
    'hand_L': ([0.345, 0.607, -0.003], 'fingers_L'),
    'fingers_L': ([0.39, 0.599, 0.0], [0.427, 0.605, 0.0]),
    'thigh_L': P.get('hipJoint', ([0.095, 0.24, -0.01], 'shin_L')),
    'shin_L': ([0.098, 0.13, -0.03], 'foot_L'),
    'foot_L': ([0.103, 0.045, -0.013], 'toes_L'),
    'toes_L': ([0.107, 0.015, 0.025], [0.11, 0.008, 0.056]),
    'tail': ([0, 0.355, -0.18], 'tail_tip'),
    'tail_tip': ([0, 0.35, -0.23], [0, 0.35, -0.265]),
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
        'The Tripo P2 pig mesh with its quads (assets/models/pig/README.md). The hand rig '
        'assets/models/pig/tripo-hand/pig.blend starts from it in headless Blender with the calls '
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
        'armature of tripo-hand/pig.blend holds it.'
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
    path = os.path.join(ROOT, 'tools/mesh-rigs/simple/pig-tripo.json')
    mcl.write_config(cfg, path)
    st['legTurns'] = mcl.leg_turns(ROOT, path, P['legTurns'])
    st['note'] = (
        'legTurns gives the world turn of each left leg bone from the seated bind to the source: '
        'the thigh slopes {} degrees down and {} degrees out, and the shin leans {} degrees forward '
        'of vertical, so that the horn has room at the right knee, and the foot turns {} degrees '
        'with the heel up. The hoof is one part with no toe bend, so a heel turn tilts the whole '
        'sole: with 0 degrees, each sole lies flat on the floor '
        '(uv run --no-project --with numpy python -I tools/rig/leg_turns.py <config> {} {} {} {}).'.format(
            *P['legTurns'], *P['legTurns']
        )
    )
    mcl.write_config(cfg, path)
    print('wrote', path)


if __name__ == '__main__':
    main()

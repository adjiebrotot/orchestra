"""Writes tools/mesh-rigs/simple/hippo-tripo.json from the measured joints of the Tripo hippo
and the parameters of tools/blender/hand/hippo/params.json. The joints are measured on the source mesh, then
mapped through the paw turns and the point edits of the params (redits.py), so that the config
holds the joints of the edited mesh.

    uv run --no-project --with numpy python -I tools/blender/hand/hippo/make_config.py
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
    'hips': ([0, 0.22, -0.07], 'spine'),
    'spine': ([0, 0.32, -0.075], 'spine1'),
    'spine1': ([0, 0.42, -0.08], 'chest'),
    'chest': ([0, 0.51, -0.08], 'neck'),
    'neck': ([0, 0.60, -0.075], 'head'),
    'head': ([0, 0.665, -0.06], [0, 0.98, -0.03]),
    'ear_L': ([0.105, 0.94, -0.005], [0.135, 1.0, -0.005]),
    'clavicle_L': ([0.02, 0.60, -0.04], 'upper_arm_L'),
    'upper_arm_L': ([0.145, 0.600, -0.012], 'forearm_L'),
    'forearm_L': ([0.25, 0.594, -0.002], 'forearm_twist_L'),
    'forearm_twist_L': ([0.3025, 0.590, 0.011], 'hand_L'),
    'hand_L': ([0.355, 0.587, 0.024], 'fingers_L'),
    'fingers_L': ([0.405, 0.584, 0.034], [0.451, 0.584, 0.03]),
    'thigh_L': P.get('hipJoint', ([0.115, 0.21, 0.01], 'shin_L')),
    'shin_L': ([0.12, 0.11, -0.018], 'foot_L'),
    'foot_L': ([0.125, 0.045, -0.025], 'toes_L'),
    'toes_L': ([0.13, 0.02, 0.04], [0.13, 0.012, 0.09]),
    'tail': ([0, 0.29, -0.245], 'tail_tip'),
    'tail_tip': ([0, 0.262, -0.282], [0, 0.232, -0.30]),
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
        'The Tripo P2 hippo mesh with its quads (assets/models/hippo/README.md). The hand rig '
        'assets/models/hippo/tripo-hand/hippo.blend starts from it in headless Blender with the calls '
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
        'armature of tripo-hand/hippo.blend holds it.'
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
    path = os.path.join(ROOT, 'tools/mesh-rigs/simple/hippo-tripo.json')
    mcl.write_config(cfg, path)
    st['legTurns'] = mcl.leg_turns(ROOT, path, P['legTurns'])
    st['note'] = (
        'legTurns gives the world turn of each left leg bone from the bind to the source. The '
        'hippo stands in the app, so the bind keeps the legs of the source: the thigh slopes {} '
        'degrees down (back of vertical) and {} degrees out, and the shin leans {} degrees forward '
        'of vertical. With the seated thighs of the hippo of main (25 degrees down), the short '
        'thighs pushed into the round belly in the bind, and the normals of the export showed the '
        'dents and a fold in the standing pose (uv run --no-project --with numpy '
        'python -I tools/rig/leg_turns.py <config> {} {} {}).'.format(
            *P['legTurns'], *P['legTurns']
        )
    )
    mcl.write_config(cfg, path)
    print('wrote', path)


if __name__ == '__main__':
    main()

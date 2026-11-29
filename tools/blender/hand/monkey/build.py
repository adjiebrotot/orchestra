"""Builds the hand rig of the Tripo monkey in headless Blender, from the FBX of the source, with the
point edits, the rings, the surface, the rig, and the exact weight rows of params.json.

    blender -b --factory-startup --python tools/blender/hand/monkey/build.py -- --out <file.blend>

Each step is a scripted point edit on chosen vertices. assets/models/wolf/README.md gives each
call and value.
"""

import os
import sys

import bpy
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, '..', '..', '..', '..'))
OUT = os.path.join(ROOT, 'scratch', 'hand', os.path.basename(HERE))
os.makedirs(OUT, exist_ok=True)
sys.path.insert(0, os.path.join(ROOT, 'tools', 'blender'))
sys.path.insert(0, os.path.dirname(HERE))
sys.path.insert(0, HERE)
import body_armature as sa  # noqa: E402

import make_config as mc  # noqa: E402
from build_lib import (  # noqa: E402
    CONFIG,
    LOG,
    arm_row,
    auto_weights,
    band_uvs,
    bead_eyes,
    belly_key,
    build_rig,
    color_map,
    drop_small,
    ear_rows,
    exact_rows,
    facts,
    fold_relax,
    leg_rows,
    lid_frames,
    lids,
    limb_loops,
    log,
    loose_vertices,
    lower_lids,
    map_ball_eyes,
    nose_trim,
    path_tail_rows,
    point_edits,
    raise_key,
    region_colors,
    relax,
    remove_balls,
    round_lids,
    subdivide,
    thicken_trunk,
    trim_balls,
    turn_paws,
)

P = mc.P


def fold_faces(S, tris, rule):
    """The triangles of the body with a corner whose app normal (crease 180: the angle-weighted
    mean of the normals of all triangles at its vertex) turns more than rule.angle degrees from
    the normal of the triangle, in the region of the rule: no paw (|x| below rule.pawX), no foot
    (y above rule.footY), and no head or neck (y below rule.headY, when the rule gives it)."""
    Pt = S[tris]
    n = np.cross(Pt[:, 1] - Pt[:, 0], Pt[:, 2] - Pt[:, 0])
    n /= np.maximum(np.linalg.norm(n, axis=1), 1e-12)[:, None]
    acc = np.zeros_like(S)
    for k in range(3):
        u = Pt[:, (k + 1) % 3] - Pt[:, k]
        v = Pt[:, (k + 2) % 3] - Pt[:, k]
        c = (u * v).sum(1) / np.maximum(
            np.linalg.norm(u, axis=1) * np.linalg.norm(v, axis=1), 1e-12
        )
        np.add.at(acc, tris[:, k], n * np.arccos(np.clip(c, -1, 1))[:, None])
    acc /= np.maximum(np.linalg.norm(acc, axis=1), 1e-12)[:, None]
    dots = np.stack([(acc[tris[:, k]] * n).sum(1) for k in range(3)], 1)
    mid = Pt.mean(1)
    inside = (np.abs(mid[:, 0]) < rule['pawX']) & (mid[:, 1] > rule['footY'])
    inside &= mid[:, 1] < rule.get('headY', np.inf)
    return np.nonzero((dots.min(1) < np.cos(np.radians(rule['angle']))) & inside)[0]


def main():
    rest = sys.argv[sys.argv.index('--') + 1 :]
    out = os.path.abspath(rest[rest.index('--out') + 1])
    bpy.ops.wm.read_factory_settings(use_empty=True)
    body = sa.import_source(os.path.join(ROOT, CONFIG['source']), CONFIG['weld'])
    body.data.polygons.foreach_set('use_smooth', [False] * len(body.data.polygons))
    log('import', len(body.data.vertices), 'vertices', len(body.data.polygons), 'faces')
    drop_small(body)
    subdivide(body, limb_loops)
    fold_relax(body, fold_faces)
    turn_paws(body, limb_loops)
    point_edits(body)
    trim_balls(body)
    counts = sa.add_surface(body, 'monkey', CONFIG['texture'], eye_fans=False, config=CONFIG)
    log('surface', counts)
    if P.get('noGloss'):
        back = [p.index for p in body.data.polygons if p.material_index == 1]
        for i in back:
            body.data.polygons[i].material_index = 0
        body.data.materials.pop(index=1)
        log(
            'no gloss nose:',
            len(back),
            'nose faces keep the slot fur and the color map; the slot gloss goes',
        )
    domes = remove_balls(body) if P.get('beadEyes') else None
    eyes = map_ball_eyes(body)
    color_map(body, eyes)
    rm = sa.rig_mesh_lib()
    rm['BONES'] = sa.config_bones(rm, CONFIG)
    rig = build_rig(rm)
    gloss = {v for p in body.data.polygons if p.material_index == 1 for v in p.vertices}
    head_ids = sorted(gloss | set(loose_vertices(body.data)) | set(eyes))
    auto_weights(body, rig, set(head_ids))
    exact_rows(body, rig, set(head_ids), arm_row)
    leg_rows(body, rig)
    if P.get('tailRows'):
        path_tail_rows(body, rig)
    thicken_trunk(body)
    ear_rows(body)
    if P.get('smooth'):
        region_colors(body)
        relax(body)
    if P.get('noseTrim'):
        nose_trim(body)
    band_uvs(body)
    lower_lids(body, lid_frames)
    round_lids(body, lid_frames)
    lids(body)
    belly_key(body, rig)
    raise_key(body, rig)
    if domes:
        bead_eyes(body, rig, domes)
    if P.get('noseFur'):
        # The nose takes the color map of the source, with its painted nostrils, and the smooth
        # normals of the fur. The flat gloss faces in one dark color showed flat facets and no
        # nostrils. The step comes last, so that the weights and the other steps do not change.
        fur = [p for p in body.data.polygons if p.material_index == 1]
        for p in fur:
            p.material_index = 0
        log(f'nose: {len(fur)} gloss faces go to fur')
    facts(rig)
    body.name, rig.name = 'monkey', 'monkey_rig'
    body.data.name, rig.data.name = 'monkey', 'monkey_rig'
    bpy.data.orphans_purge(do_recursive=True)
    bpy.context.preferences.filepaths.save_version = 0
    bpy.ops.wm.save_as_mainfile(filepath=out)
    with open(os.path.join(OUT, 'build.log'), 'w') as f:
        f.write('\n'.join(LOG) + '\n')
    log('wrote', out)


if __name__ == '__main__':
    main()

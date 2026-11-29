"""Builds the hand rig of the Tripo deer in headless Blender, from the FBX of the source, with the
point edits, the rings, the surface, the rig, and the exact weight rows of params.json.

    blender -b --factory-startup --python tools/blender/hand/deer/build.py -- --out <file.blend>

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
import redits as ce  # noqa: E402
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
    body_points,
    build_rig,
    color_map,
    drop_small,
    ear_rows,
    exact_rows,
    face_rows,
    facts,
    leg_rows,
    lid_frames,
    lids,
    limb_loops,
    log,
    loose_vertices,
    lower_lids,
    map_ball_eyes,
    nose_trim,
    part_roots,
    path_tail_rows,
    region_colors,
    relax,
    remove_balls,
    round_lids,
    set_body_points,
    subdivide,
    tail_vertices,
    thicken_trunk,
    trim_balls,
    turn_hooves,
    turn_paws,
)

P = mc.P


def point_edits(body):
    me = body.data
    S = body_points(me)
    tail = np.zeros(len(S), bool)
    tail[tail_vertices(me)] = True
    roots = part_roots(me)
    count = np.bincount(roots)
    eye_side = np.zeros(len(S))
    for r in np.unique(roots[count[roots] < 200]):
        ids = roots == r
        eye_side[ids] = np.sign(S[ids, 0].mean())
    part = np.where(count[roots] < 200, roots, -1)
    T = ce.map_points(S, P, tail, eye_side=eye_side, part=part)
    set_body_points(me, T)
    log(
        'point edits',
        [e['kind'] for e in P.get('edits', [])],
        'largest move',
        round(float(np.linalg.norm(T - S, axis=1).max()), 4),
    )


def main():
    rest = sys.argv[sys.argv.index('--') + 1 :]
    out = os.path.abspath(rest[rest.index('--out') + 1])
    bpy.ops.wm.read_factory_settings(use_empty=True)
    body = sa.import_source(os.path.join(ROOT, CONFIG['source']), CONFIG['weld'])
    body.data.polygons.foreach_set('use_smooth', [False] * len(body.data.polygons))
    log('import', len(body.data.vertices), 'vertices', len(body.data.polygons), 'faces')
    drop_small(body)
    subdivide(body, limb_loops)
    if not P.get('palmOnly'):
        turn_paws(body, limb_loops, keep_ring_a=False)
        turn_hooves(body, limb_loops)
    point_edits(body)
    trim_balls(body)
    counts = sa.add_surface(body, 'deer', CONFIG['texture'], eye_fans=False, config=CONFIG)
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
    eyes = map_ball_eyes(body, verts=(30, 200))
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
    face_rows(body)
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
    body.name, rig.name = 'deer', 'deer_rig'
    body.data.name, rig.data.name = 'deer', 'deer_rig'
    bpy.data.orphans_purge(do_recursive=True)
    bpy.context.preferences.filepaths.save_version = 0
    bpy.ops.wm.save_as_mainfile(filepath=out)
    with open(os.path.join(OUT, 'build.log'), 'w') as f:
        f.write('\n'.join(LOG) + '\n')
    log('wrote', out)


if __name__ == '__main__':
    main()

"""Builds the hand rig of the Tripo wolf in headless Blender, from the FBX of the source, with the
point edits, the rings, the surface, the rig, and the exact weight rows of params.json.

    blender -b --factory-startup --python tools/blender/hand/wolf/build.py -- --out <file.blend>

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
    facts,
    lid_frames,
    lids,
    limb_loops,
    log,
    loose_vertices,
    lower_lids,
    nose_trim,
    own_eyes,
    point_edits,
    raise_key,
    region_colors,
    relax,
    remove_balls,
    round_lids,
    subdivide,
    tail_vertices,
    thicken_trunk,
    trim_balls,
    turn_paws,
)

P = mc.P


def tail_rows(body, rig):
    """Exact rows of the tail (a loose part of the source) along the line of its bones: with u the
    place of the vertex along the bone tail (0 at its head, 1 at its tail) and on to tail_tip,
    {hips 1 - a, tail a (1 - c), tail_tip a c}, with a = smoothstep(rowRoot) of the distance along
    the tail bone and c = smoothstep(-bend, bend) of the distance along tail_tip from its head."""
    rule = P['tailRows']
    me = body.data
    S = body_points(me)
    ids = tail_vertices(me)
    bone = lambda n: (
        np.array(rig.data.bones[n].head_local) @ sa.TO_BODY.T,
        np.array(rig.data.bones[n].tail_local) @ sa.TO_BODY.T,
    )
    th, tt = bone('tail')
    kh, kt = bone('tail_tip')
    a1 = (tt - th) / np.linalg.norm(tt - th)
    a2 = (kt - kh) / np.linalg.norm(kt - kh)
    for i in ids:
        p = S[i]
        a = float(ce.smoothstep(rule['rowRoot'][0], rule['rowRoot'][1], (p - th) @ a1))
        c = float(ce.smoothstep(-rule['bend'], rule['bend'], (p - kh) @ a2))
        row = {'hips': 1 - a, 'tail': a * (1 - c), 'tail_tip': a * c}
        sa.set_weight_row(body, i, {n: w for n, w in row.items() if w > 1e-6})
    log(f'tail rows: {len(ids)} vertices')


def main():
    rest = sys.argv[sys.argv.index('--') + 1 :]
    out = os.path.abspath(rest[rest.index('--out') + 1])
    bpy.ops.wm.read_factory_settings(use_empty=True)
    body = sa.import_source(os.path.join(ROOT, CONFIG['source']), CONFIG['weld'])
    body.data.polygons.foreach_set('use_smooth', [False] * len(body.data.polygons))
    log('import', len(body.data.vertices), 'vertices', len(body.data.polygons), 'faces')
    drop_small(body)
    subdivide(body, limb_loops)
    turn_paws(body, limb_loops)
    point_edits(body)
    trim_balls(body)
    counts = sa.add_surface(body, 'wolf', CONFIG['texture'], eye_fans=False, config=CONFIG)
    log('surface', counts)
    if P.get('noGloss'):
        back = [p.index for p in body.data.polygons if p.material_index == 1]
        for i in back:
            body.data.polygons[i].material_index = 0
        log('no gloss nose:', len(back), 'nose faces keep the slot fur and the color map')
    domes = remove_balls(body) if P.get('beadEyes') else None
    eyes = own_eyes(body)
    color_map(body, eyes)
    rm = sa.rig_mesh_lib()
    rm['BONES'] = sa.config_bones(rm, CONFIG)
    rig = build_rig(rm)
    gloss = {v for p in body.data.polygons if p.material_index == 1 for v in p.vertices}
    head_ids = sorted(gloss | set(loose_vertices(body.data)) | set(eyes))
    auto_weights(body, rig, set(head_ids))
    exact_rows(body, rig, set(head_ids), arm_row)
    if P.get('tailRows'):
        tail_rows(body, rig)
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
        if 'headShift' in P:
            # The nose now counts in the head box of `pnpm body-module`, which moves the head
            # center of the holds forward. The shift keeps the head center of the gloss nose, so
            # that no hold moves.
            rig['headShift'] = P['headShift']
            log('head shift', P['headShift'])
    facts(rig)
    body.name, rig.name = 'wolf', 'wolf_rig'
    body.data.name, rig.data.name = 'wolf', 'wolf_rig'
    bpy.data.orphans_purge(do_recursive=True)
    bpy.context.preferences.filepaths.save_version = 0
    bpy.ops.wm.save_as_mainfile(filepath=out)
    with open(os.path.join(OUT, 'build.log'), 'w') as f:
        f.write('\n'.join(LOG) + '\n')
    log('wrote', out)


if __name__ == '__main__':
    main()

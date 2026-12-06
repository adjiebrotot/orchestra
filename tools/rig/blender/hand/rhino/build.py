"""Builds the hand rig of the Tripo rhino in headless Blender, from the FBX of the source, with the
point edits, the rings, the surface, the rig, and the exact weight rows of params.json.

    blender -b --factory-startup --python tools/rig/blender/hand/rhino/build.py -- --out <file.blend>

Each step is a scripted point edit on chosen vertices. assets/models/rhino/README.md gives each
call and value of the rhino, and assets/models/wolf/README.md the origin of each step.
"""

import os
import sys
from functools import partial

import bpy

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, '..', '..', '..', '..', '..'))
OUT = os.path.join(ROOT, 'scratch', 'hand', os.path.basename(HERE))
os.makedirs(OUT, exist_ok=True)
sys.path.insert(0, os.path.join(ROOT, 'tools', 'rig', 'blender'))
sys.path.insert(0, os.path.dirname(HERE))
sys.path.insert(0, HERE)
import body_armature as sa

import make_config as mc
import build_lib
from build_lib import (
    CONFIG,
    LOG,
    arm_row,
    auto_weights,
    band_uvs,
    bead_eyes,
    belly_key,
    body_points,
    bone_tail_rows,
    build_rig,
    color_map,
    drop_small,
    ear_rows,
    exact_rows,
    facts,
    lid_frames,
    lids,
    log,
    loose_vertices,
    lower_lids,
    map_ball_eyes,
    nose_trim,
    point_edits,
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

#: The box of the limb rings of the rhino (limb_loops() of build_lib.py): the arm rings past x
#: 0.10 and from y 0.48 to 0.76.
limb_loops = partial(build_lib.limb_loops, arm_x=0.10, arm_y=(0.48, 0.76))


def face_rows(body):
    """Face rows (faceRows of the params), after the ear rows: each vertex in a box of
    faceRows.boxes (y above y0 and z above z0, in the units of the source) with a head and ear share
    of at least faceRows.share keeps its ear shares above y faceRows.earFloor and gives each other
    share to head. Bone heat gave the muzzle, the horns, and the cheeks shares of the ears and the
    neck, because the long muzzle lies as far from the head bone as from the ear bones, so the
    muzzle moved with the ears, and body-module found no muzzle vertex with the row head 1 (the tip
    of the nose and the mouth)."""
    rule = P.get('faceRows')
    if not rule:
        return
    me = body.data
    S = body_points(me)
    names = {g.index: g.name for g in body.vertex_groups}
    keep = set(loose_vertices(me))
    count = 0
    for v in me.vertices:
        p = S[v.index]
        if v.index in keep or not any(p[1] > y0 and p[2] > z0 for y0, z0 in rule['boxes']):
            continue
        row = {names[g.group]: g.weight for g in v.groups if g.weight > 0}
        ears = ('ear_L', 'ear_R') if p[1] >= rule['earFloor'] else ()
        share = sum(w for k, w in row.items() if k in ('head', 'ear_L', 'ear_R'))
        if share < rule['share'] or set(row) <= {'head', *ears}:
            continue
        new = {k: w for k, w in row.items() if k in ears}
        new['head'] = sum(w for k, w in row.items() if k not in new)
        sa.set_weight_row(body, v.index, new)
        count += 1
    log(f'face rows: {count} vertices in the boxes {rule["boxes"]}')


def main():
    rest = sys.argv[sys.argv.index('--') + 1 :]
    out = os.path.abspath(rest[rest.index('--out') + 1])
    bpy.ops.wm.read_factory_settings(use_empty=True)
    body = sa.import_source(os.path.join(ROOT, CONFIG['source']), CONFIG['weld'])
    body.data.polygons.foreach_set('use_smooth', [False] * len(body.data.polygons))
    log('import', len(body.data.vertices), 'vertices', len(body.data.polygons), 'faces')
    drop_small(body)
    subdivide(body, limb_loops, poles=True)
    turn_paws(body, limb_loops)
    point_edits(body)
    trim_balls(body)
    counts = sa.add_surface(body, 'rhino', CONFIG['texture'], eye_fans=False, config=CONFIG)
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
    rm = sa.body_lib()
    rm['BONES'] = sa.config_bones(rm, CONFIG)
    rig = build_rig(rm)
    gloss = {v for p in body.data.polygons if p.material_index == 1 for v in p.vertices}
    head_ids = sorted(gloss | set(loose_vertices(body.data)) | set(eyes))
    auto_weights(body, rig, set(head_ids))
    # The round belly bulges out under each arm root, so it takes no arm row.
    exact_rows(
        body,
        rig,
        set(head_ids),
        arm_row,
        skip_parts={'head', 'ear_L', 'ear_R', 'neck', 'chest', 'spine1', 'spine', 'hips'},
    )
    if P.get('tailRows'):
        bone_tail_rows(body, rig)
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
    lids(body, eyes_in_head=True)
    belly_key(body, rig)
    if domes:
        bead_eyes(body, rig, domes)
    facts(rig)
    body.name, rig.name = 'rhino', 'rhino_rig'
    body.data.name, rig.data.name = 'rhino', 'rhino_rig'
    bpy.data.orphans_purge(do_recursive=True)
    bpy.context.preferences.filepaths.save_version = 0
    bpy.ops.wm.save_as_mainfile(filepath=out)
    with open(os.path.join(OUT, 'build.log'), 'w') as f:
        f.write('\n'.join(LOG) + '\n')
    log('wrote', out)


if __name__ == '__main__':
    main()

"""Builds the hand rig of the Tripo pig in headless Blender, from the FBX of the source, with the
point edits, the rings, the surface, the rig, and the exact weight rows of params.json.

    blender -b --factory-startup --python tools/blender/hand/pig/build.py -- --out <file.blend>

Each step is a scripted point edit on chosen vertices. assets/models/wolf/README.md gives each
call and value.
"""

import os
import sys

import bpy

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
    face_rows,
    facts,
    leg_rows,
    lid_frames,
    lids,
    limb_loops,
    log,
    loose_vertices,
    lower_lids,
    nose_trim,
    own_eyes,
    path_tail_rows,
    point_edits,
    region_colors,
    relax,
    remove_balls,
    round_lids,
    sit_key,
    subdivide,
    thicken_trunk,
    trim_balls,
    turn_hooves,
    turn_paws,
)

P = mc.P


def belly_rows(body):
    """Belly rows (bellyRows of the params): the thigh shares that bone heat gives the trunk. Each
    trunk vertex (a thigh share below 0.5) with rest z (Blender) above bellyRows.z[0] keeps its
    thigh shares times f, with f linear from 1 at bellyRows.z[0] to 0 at bellyRows.z[1]. The rest
    of its thigh share goes to `spine`. Bone heat gave the belly up to z 0.48 thigh shares of 0.13
    to 0.19, and Limit Total 4 dropped them under the arms. The seated bind turns the thighs, so
    it pulled the belly 0.05 units back up to z 0.48 and 0.006 units from z 0.505. The chest then
    stood over the belly as a ledge: a pale flat panel with a hard corner in front of each upper
    arm in the seated play and rest. With the rows, the pull falls evenly from 0.10 units at z
    0.32 to 0.008 units at z 0.47."""
    rule = P.get('bellyRows')
    if not rule:
        return
    z0, z1 = rule['z']
    me = body.data
    names = {g.index: g.name for g in body.vertex_groups}
    count = 0
    for v in me.vertices:
        z = v.co.z
        if z <= z0:
            continue
        row = {names[g.group]: g.weight for g in v.groups if g.weight > 0}
        thigh = [k for k in row if k.startswith('thigh_')]
        t = sum(row[k] for k in thigh)
        if not thigh or t >= 0.5:
            continue
        f = max(0.0, 1 - (z - z0) / (z1 - z0))
        new = {k: w for k, w in row.items() if k not in thigh}
        for k in thigh:
            if row[k] * f > 0:
                new[k] = row[k] * f
        new['spine'] = new.get('spine', 0.0) + t * (1 - f)
        sa.set_weight_row(body, v.index, new)
        count += 1
    log(f'belly rows: {count} trunk vertices from z {z0} to {z1}')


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
    counts = sa.add_surface(body, 'pig', CONFIG['texture'], eye_fans=False, config=CONFIG)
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
    eyes = own_eyes(body)
    color_map(body, eyes)
    rm = sa.rig_mesh_lib()
    rm['BONES'] = sa.config_bones(rm, CONFIG)
    rig = build_rig(rm)
    gloss = {v for p in body.data.polygons if p.material_index == 1 for v in p.vertices}
    head_ids = sorted(gloss | set(loose_vertices(body.data)) | set(eyes))
    auto_weights(body, rig, set(head_ids))
    exact_rows(body, rig, set(head_ids), arm_row)
    leg_rows(body, rig)
    belly_rows(body)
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
    if 'sit' in P:
        sit_key(body, rig)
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
    body.name, rig.name = 'pig', 'pig_rig'
    body.data.name, rig.data.name = 'pig', 'pig_rig'
    bpy.data.orphans_purge(do_recursive=True)
    bpy.context.preferences.filepaths.save_version = 0
    bpy.ops.wm.save_as_mainfile(filepath=out)
    with open(os.path.join(OUT, 'build.log'), 'w') as f:
        f.write('\n'.join(LOG) + '\n')
    log('wrote', out)


if __name__ == '__main__':
    main()

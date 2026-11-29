"""Builds the hand rig of the new Tripo rabbit in headless Blender, from the FBX of the source, with the
point edits, the rings, the surface, the rig, and the exact weight rows of params.json.

    blender -b --factory-startup --python tools/blender/hand/cat/build.py -- --out <file.blend>

Each step is a scripted point edit on chosen vertices. assets/models/rabbit/README.md gives each
call and value.
"""

import os
import sys

import bmesh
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
import rings  # noqa: E402
import tail as tl  # noqa: E402
import body_armature as sa  # noqa: E402

import make_config as mc  # noqa: E402
from build_lib import (  # noqa: E402
    CONFIG,
    LOG,
    arm_row,
    auto_weights,
    band_uvs,
    belly_key,
    body_points,
    build_rig,
    color_map,
    corner_lid_frames,
    ear_rows,
    exact_rows,
    facts,
    log,
    loose_vertices,
    lower_lids,
    mesh_edges,
    mouth_rim,
    nose_trim,
    part_roots,
    paw_size,
    region_colors,
    relax,
    round_balls,
    set_body_points,
    sit_key,
    smile,
    sphere_lids,
    subdivide,
    tail_key,
    tail_vertices,
    thicken_trunk,
    turn_paws,
)

P = mc.P


def point_edits(body):
    me = body.data
    S = body_points(me)
    # The tail of the cat is a part of the body: its points lie behind the legs (rest z below
    # -0.01) and below the trunk (y below 0.42).
    tail = (S[:, 2] < -0.01) & (S[:, 1] < 0.42)
    roots = part_roots(me)
    count = np.bincount(roots)
    part = np.where(count[roots] < 100, roots, -1)
    # The edits marked `after` run later in the build (paw_size()), after the automatic weights.
    T = ce.map_points(
        S, dict(P, edits=[e for e in P.get('edits', []) if 'after' not in e]), tail, part=part
    )
    set_body_points(me, T)
    log(
        'point edits',
        [e['kind'] for e in P.get('edits', [])],
        'largest move',
        round(float(np.linalg.norm(T - S, axis=1).max()), 4),
    )
    move = np.linalg.norm(T - S, axis=1)
    eyeball = (part >= 0) & (count[roots] > 80)
    log(
        'point edits: moved',
        int((move > 1e-6).sum()),
        'points;',
        int(((move > 1e-6) & (part >= 0) & ~eyeball).sum()),
        'loose non-ball points; largest skin move',
        round(float(move[part < 0].max()), 4) if len(move) else 0,
        '; largest move below y 0.75',
        round(float(move[(S[:, 1] < 0.75) & ~eyeball].max()), 4),
    )


def limb_loops(bm, kind, sign):
    P_ = np.array([rings.body(v.co) for v in bm.verts])
    if kind == 'arm':
        inside = (sign * P_[:, 0] > 0.07) & (P_[:, 1] > 0.50) & (P_[:, 1] < 0.70)
        axis = (sign, 0, 0)
    else:
        me = bpy.data.meshes.new('tmp')
        bm.to_mesh(me)
        tail = np.zeros(len(P_), bool)
        tail[tail_vertices(me)] = True
        bpy.data.meshes.remove(me)
        inside = (sign * P_[:, 0] > 0.0) & (P_[:, 1] < 0.45) & (P_[:, 2] > 0.0) & ~tail
        axis = (0, 1, 0)
    out, _ = rings.loops_around(bm, inside, axis)
    return [(abs(a), v) for a, v, closed, _ in out if closed]


def own_eyes(body):
    """Gives the faces of the two eyeballs (the loose parts in the eye box) the face attribute
    `eye` and the eye color of the app."""
    me = body.data
    bm = bmesh.new()
    bm.from_mesh(me)
    bm.verts.ensure_lookup_table()
    part = {}
    for v in bm.verts:
        if v.index in part:
            continue
        stack, comp = [v], []
        part[v.index] = len(comp)
        while stack:
            u = stack.pop()
            comp.append(u.index)
            for e in u.link_edges:
                w = e.other_vert(u)
                if w.index not in part:
                    part[w.index] = 0
                    stack.append(w)
        for i in comp:
            part[i] = comp[0]
    bm.free()
    S = body_points(me)
    lo, hi = np.array(CONFIG['colors']['eyeBox'][0]), np.array(CONFIG['colors']['eyeBox'][1])
    roots = {}
    for i, r in part.items():
        roots.setdefault(r, []).append(i)
    eyes = set()
    for r, ids in roots.items():
        q = S[ids]
        q = q * [np.sign(q[:, 0].mean()) or 1, 1, 1]
        if 80 < len(ids) < 100 and np.all(q.min(0) > lo - 0.005) and np.all(q.max(0) < hi + 0.005):
            eyes |= set(ids)
    faces = [p.index for p in me.polygons if all(v in eyes for v in p.vertices)]
    attr = me.attributes.get('eye') or me.attributes.new('eye', 'BOOLEAN', 'FACE')
    flags = np.zeros(len(me.polygons), bool)
    flags[faces] = True
    attr.data.foreach_set('value', flags)
    rgb = np.array([0x15, 0x11, 0x0E]) / 255
    lin = np.where(rgb <= 0.04045, rgb / 12.92, ((rgb + 0.055) / 1.055) ** 2.4)
    for name in ('color', 'color_base'):
        data = me.attributes[name].data
        for f in faces:
            data[f].color = (*lin, 1.0)
    log('own eyes:', len(faces), 'faces,', len(eyes), 'vertices')
    return sorted(eyes)


def tail_line(body):
    """The middle line of the rest tail (tail.py), the tube vertices, and their places."""
    rule = P['tailLay']
    S = body_points(body.data)
    line, dist = tl.middle_line(S, mesh_edges(body.data), rule)
    tube, place = tl.tube_mask(S, line, dist, rule)
    return line, np.nonzero(tube)[0], place


def tail_rows(body, rig):
    """Exact rows of the tail tube along its middle line: {hips 1 - a, tail a (1 - b), tail_tip a b},
    with a = smoothstep(root ramp, place) and b = smoothstep(bend - w, bend + w, place), the bend
    the place of the head of tail_tip on the line. Each other vertex gives its tail weights to the
    hips, so that the haunch follows the pelvis."""
    rule = P['tailLay']
    line, ids, place = tail_line(body)
    head = np.array(rig.data.bones['tail_tip'].head_local) @ sa.TO_BODY.T
    bend = float(tl.line_place(head[None], line)[0][0])
    a = tl.smoothstep(*rule['rowRoot'], place[ids])
    b = tl.smoothstep(bend - rule['rowBend'], bend + rule['rowBend'], place[ids])
    for i, ai, bi in zip(ids, a, b):
        sa.set_weight_row(
            body,
            int(i),
            {
                n: w
                for n, w in (('hips', 1 - ai), ('tail', ai * (1 - bi)), ('tail_tip', ai * bi))
                if w > 1e-6
            },
        )
    tube = set(ids.tolist())
    moved = 0
    for v in body.data.vertices:
        if v.index in tube:
            continue
        row = {body.vertex_groups[g.group].name: g.weight for g in v.groups if g.weight > 0}
        tw = row.pop('tail', 0.0) + row.pop('tail_tip', 0.0)
        if tw > 0:
            row['hips'] = row.get('hips', 0.0) + tw
            sa.set_weight_row(body, v.index, row)
            moved += 1
    log(
        f'tail rows: {len(ids)} tube vertices, line {len(line)} points from {np.round(line[0], 3).tolist()} '
        f'to {np.round(line[-1], 3).tolist()}, bend at place {bend:.3f}; {moved} other vertices give '
        f'their tail weights to the hips'
    )


def bind_rows(body, rig, head_ids):
    """The key `bind_pit`: keeps the bind of the arm rows of `rows.bindControl` while the poses
    take the rows of `rows.control`. A change of the clavicle share of an arm row also moves the
    bind point of its vertex, because the clavicle does not turn with the arm from the source to
    the bind. The key moves each such vertex back to its bind point of the bind rows, by the
    inverse skin of its new row (`add_bind_move()`). Thus the bind mesh stays, and only the poses
    away from the bind change. With no `bindControl`, the step does nothing."""
    R = P['rows']
    keep = R.get('bindControl')
    if not keep:
        return
    import bind_edit as be

    restore = be.pose_bind(body, rig)
    after = be.bind_points(body)
    restore()
    control = R['control']
    R['control'] = keep
    exact_rows(body, rig, head_ids, arm_row)
    restore = be.pose_bind(body, rig)
    before = be.bind_points(body)
    restore()
    R['control'] = control
    exact_rows(body, rig, head_ids, arm_row)
    move = before - after
    move[np.linalg.norm(move, axis=1) < 1e-9] = 0.0
    restore = be.pose_bind(body, rig)
    count = be.add_bind_move(body, rig, move, 'bind_pit')
    restore()
    log(
        f'bind rows: {count} vertices keep the bind, largest move {np.linalg.norm(move, axis=1).max():.4f}'
    )


def main():
    rest = sys.argv[sys.argv.index('--') + 1 :]
    out = os.path.abspath(rest[rest.index('--out') + 1])
    bpy.ops.wm.read_factory_settings(use_empty=True)
    body = sa.import_source(os.path.join(ROOT, CONFIG['source']), CONFIG['weld'])
    body.data.polygons.foreach_set('use_smooth', [False] * len(body.data.polygons))
    log('import', len(body.data.vertices), 'vertices', len(body.data.polygons), 'faces')
    subdivide(body, limb_loops)
    turn_paws(body, limb_loops)
    point_edits(body)
    counts = sa.add_surface(body, 'cat', CONFIG['texture'], eye_fans=False, config=CONFIG)
    log('surface', counts)
    eyes = own_eyes(body)
    round_balls(body, eyes)
    color_map(body, eyes)
    rm = sa.rig_mesh_lib()
    rm['BONES'] = sa.config_bones(rm, CONFIG)
    rig = build_rig(rm)
    gloss = {v for p in body.data.polygons if p.material_index == 1 for v in p.vertices}
    head_ids = sorted(gloss | set(loose_vertices(body.data)) | set(eyes))
    auto_weights(body, rig, set(head_ids))
    paw_size(body)
    exact_rows(body, rig, set(head_ids), arm_row)
    bind_rows(body, rig, set(head_ids))
    if P.get('tailRows'):
        tail_rows(body, rig)
    thicken_trunk(body)
    if 'tailLay' in P:
        tail_rows(body, rig)
    ear_rows(body)
    smile(body)
    if P.get('smooth'):
        region_colors(body)
        relax(body)
    nose_trim(body)
    band_uvs(body)
    lower_lids(body, corner_lid_frames)
    sphere_lids(body)
    mouth_rim(body)
    belly_key(body, rig)
    if 'tailLay' in P:
        tail_key(body, rig, tail_line)
    if 'sit' in P:
        sit_key(body, rig)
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
    body.name, rig.name = 'cat', 'cat_rig'
    body.data.name, rig.data.name = 'cat', 'cat_rig'
    bpy.data.orphans_purge(do_recursive=True)
    bpy.context.preferences.filepaths.save_version = 0
    bpy.ops.wm.save_as_mainfile(filepath=out)
    with open(os.path.join(OUT, 'build.log'), 'w') as f:
        f.write('\n'.join(LOG) + '\n')
    log('wrote', out)


if __name__ == '__main__':
    main()

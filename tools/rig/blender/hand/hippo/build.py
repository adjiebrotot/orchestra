"""Builds the hand rig of the Tripo hippo in headless Blender, from the FBX of the source, with the
point edits, the rings, the surface, the rig, and the exact weight rows of params.json.

    blender -b --factory-startup --python tools/rig/blender/hand/hippo/build.py -- --out <file.blend>

Each step is a scripted point edit on chosen vertices. assets/models/wolf/README.md gives each
call and value.
"""

import os
import sys
from functools import partial

import bmesh
import bpy
import numpy as np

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

#: The box of the limb rings of the hippo (limb_loops() of build_lib.py): the arm rings past x
#: 0.10 and from y 0.48 to 0.76.
limb_loops = partial(build_lib.limb_loops, arm_x=0.10, arm_y=(0.48, 0.76))


def tri_angles(P_):
    """Gives the three corner angles of a triangle in degrees (0 for a triangle with no area)."""
    out = []
    for k in range(3):
        u, v = P_[(k + 1) % 3] - P_[k], P_[(k + 2) % 3] - P_[k]
        nu, nv = np.linalg.norm(u), np.linalg.norm(v)
        if nu < 1e-12 or nv < 1e-12:
            return [0.0, 0.0, 0.0]
        out.append(float(np.degrees(np.arccos(np.clip(u @ v / (nu * nv), -1, 1)))))
    return out


def split_of(vs):
    """Gives the triangles of a face as the export divides it (`calc_loop_triangles()`): a quad on
    the diagonal from its first corner to its third."""
    return [(vs[0], vs[k], vs[k + 1]) for k in range(1, len(vs) - 1)]


def unit_normal(P_):
    n = np.cross(P_[1] - P_[0], P_[2] - P_[0])
    return n / max(np.linalg.norm(n), 1e-12)


def mesh_edits(body):
    """The topology edits of params meshEdits, after the weights and before the shape keys. Each
    vertex that stays keeps its weights, so its bind place does not move. With the step before
    the weights, the bone heat of the new faces moved the bind of the hippo armpit by up to 1.3 cm
    at vertices that stay. The keys fit on the new faces. Each entry names one edge by the
    places of its two vertices in the axes of Blender (`at`, each within `tol` units, 1e-4 when
    not given), or by the ids of the vertices at this step (`ids`). The places of the source stay
    stable when a step before this one changes the vertex ids.

    - flip: the edge between two triangles becomes the other diagonal of their quad. The edge
      can also be the diagonal on which the export divides a quad (its first and third corner):
      then the quad becomes two triangles on its other diagonal.
    - collapse: the second vertex goes into the first vertex, which keeps its place. Each face of
      the two vertices keeps its corners, and the two faces of the edge lose one corner.

    No vertex moves. The step refuses an edge on a seam of the UV map or on an open loop, a new
    triangle that turns more than maxTurn degrees (30) from the face that it replaces, and an
    edit whose smallest new corner is below minCorner degrees (15) and below the smallest corner
    of the faces that it replaces. The log gives the smallest corner angle of the faces of each
    edit before and after."""
    rule = P.get('meshEdits')
    if not rule:
        return
    min_corner = rule.get('minCorner', 15.0)
    max_turn = rule.get('maxTurn', 30.0)
    me = body.data
    if me.shape_keys:
        raise SystemExit('meshEdits: the mesh has shape keys. Run the step before the keys.')
    bm = bmesh.new()
    bm.from_mesh(me)
    bm.verts.ensure_lookup_table()
    uvl = bm.loops.layers.uv.active
    C = np.array([v.co[:] for v in bm.verts])

    def vert(spec, ids, k, tol):
        if ids is not None:
            return bm.verts[ids[k]]
        d = np.linalg.norm(C - np.array(spec[k]), axis=1)
        hits = np.nonzero(d <= tol)[0]
        if len(hits) != 1:
            raise SystemExit(f'meshEdits: {len(hits)} vertices at {spec[k]} (tol {tol}).')
        return bm.verts[int(hits[0])]

    # Each entry finds its vertices before the first edit, because an edit changes the ids.
    todo = []
    for e in rule['edits']:
        tol = e.get('tol', 1e-4)
        a = vert(e.get('at'), e.get('ids'), 0, tol)
        b = vert(e.get('at'), e.get('ids'), 1, tol)
        todo.append((e['kind'], a, b))

    def co(v):
        return np.array(v.co[:])

    def uv_at(face, v):
        return next(lp[uvl].uv.copy() for lp in face.loops if lp.vert is v)

    def one_uv(v):
        uvs = [lp[uvl].uv for lp in v.link_loops]
        return all((u - uvs[0]).length < 1e-6 for u in uvs)

    def check(name, groups):
        """groups: pairs of the old faces and the new faces that replace them, each face a list of
        corners. Refuses a bad new triangle, and gives the smallest corners of the old and the new
        triangles."""
        lo_old, lo_new = 180.0, 180.0
        for old, new in groups:
            old_t = [t for f in old for t in split_of(f)]
            new_t = [t for f in new for t in split_of(f)]
            ref = sum(np.cross(co(t[1]) - co(t[0]), co(t[2]) - co(t[0])) for t in old_t)
            ref = ref / np.linalg.norm(ref)
            for t in old_t:
                lo_old = min(lo_old, min(tri_angles(np.array([co(v) for v in t]))))
            for t in new_t:
                p = np.array([co(v) for v in t])
                lo_new = min(lo_new, min(tri_angles(p)))
                turn = np.degrees(np.arccos(np.clip(unit_normal(p) @ ref, -1, 1)))
                if turn > max_turn:
                    raise SystemExit(f'meshEdits: {name} turns a face by {turn:.1f} degrees.')
        # Faces with a smaller corner before the edit can keep a corner below the limit: the edit
        # then makes the smallest corner of its faces larger.
        if lo_new < min(min_corner, lo_old):
            raise SystemExit(f'meshEdits: {name} gives a corner of {lo_new:.1f} degrees.')
        return round(lo_old, 1), round(lo_new, 1)

    for kind, a, b in todo:
        name = f'{kind} {np.round(co(a), 4).tolist()} {np.round(co(b), 4).tolist()}'
        edge = bm.edges.get((a, b))
        if kind == 'flip':
            if edge is not None:
                faces = list(edge.link_faces)
                if len(faces) != 2 or any(len(f.verts) != 3 for f in faces):
                    raise SystemExit(f'meshEdits: {name} is no edge between two triangles.')
                if any((uv_at(faces[0], v) - uv_at(faces[1], v)).length > 1e-6 for v in (a, b)):
                    raise SystemExit(f'meshEdits: {name} lies on a seam of the UV map.')
                c = next(v for v in faces[0].verts if v not in (a, b))
                d = next(v for v in faces[1].verts if v not in (a, b))
                old = [list(f.verts) for f in faces]
                new = [[c, d, v] for v in (a, b)]
                angles = check(name, [(old, new)])
                bmesh.ops.rotate_edges(bm, edges=[edge], use_ccw=False)
            else:
                face = next(
                    (
                        f
                        for f in a.link_faces
                        if len(f.verts) == 4 and {f.verts[0], f.verts[2]} == {a, b}
                    ),
                    None,
                )
                if face is None:
                    raise SystemExit(f'meshEdits: {name} is no edge and no split of a quad.')
                q = list(face.verts)
                new = [[q[1], q[2], q[3]], [q[1], q[3], q[0]]]
                angles = check(name, [([q], new)])
                bmesh.ops.connect_verts(bm, verts=[q[1], q[3]])
        elif kind == 'collapse':
            if edge is None or len(edge.link_faces) != 2:
                raise SystemExit(f'meshEdits: {name} is no edge between two faces.')
            if edge.is_boundary or any(e.is_boundary for e in b.link_edges):
                raise SystemExit(f'meshEdits: {name} touches an open loop.')
            if not one_uv(b) or any(
                (uv_at(edge.link_faces[0], v) - uv_at(edge.link_faces[1], v)).length > 1e-6
                for v in (a, b)
            ):
                raise SystemExit(f'meshEdits: {name} lies on a seam of the UV map.')
            keep_uv = uv_at(edge.link_faces[0], a)
            groups = []
            for f in b.link_faces:
                vs = list(f.verts)
                if a in vs:
                    nv = [v for v in vs if v is not b]
                else:
                    nv = [a if v is b else v for v in vs]
                if len(nv) >= 3:
                    groups.append(([vs], [nv]))
            angles = check(name, groups)
            moved = [f for f in b.link_faces if a not in f.verts]
            bmesh.ops.weld_verts(bm, targetmap={b: a})
            for f in moved:
                for lp in f.loops:
                    if lp.vert is a:
                        lp[uvl].uv = keep_uv
        else:
            raise SystemExit(f'meshEdits: no kind {kind}.')
        log(f'mesh edit {name}: smallest corner {angles[0]} -> {angles[1]} degrees')
    bm.to_mesh(me)
    bm.free()
    me.update()
    log('mesh edits:', len(me.vertices), 'vertices', len(me.polygons), 'faces')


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
    counts = sa.add_surface(body, 'hippo', CONFIG['texture'], eye_fans=False, config=CONFIG)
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
    # The jowls hang over the top of each arm root, and the round belly bulges out under it, so
    # they take no arm row.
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
    mesh_edits(body)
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
    raise_key(body, rig)
    if domes:
        bead_eyes(body, rig, domes)
    facts(rig)
    body.name, rig.name = 'hippo', 'hippo_rig'
    body.data.name, rig.data.name = 'hippo', 'hippo_rig'
    bpy.data.orphans_purge(do_recursive=True)
    bpy.context.preferences.filepaths.save_version = 0
    bpy.ops.wm.save_as_mainfile(filepath=out)
    with open(os.path.join(OUT, 'build.log'), 'w') as f:
        f.write('\n'.join(LOG) + '\n')
    log('wrote', out)


if __name__ == '__main__':
    main()

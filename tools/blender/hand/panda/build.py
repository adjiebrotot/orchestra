"""Builds the hand rig of the new Tripo rabbit in headless Blender, from the FBX of the source, with the
point edits, the rings, the surface, the rig, and the exact weight rows of params.json.

    blender -b --factory-startup --python tools/blender/hand/panda/build.py -- --out <file.blend>

Each step is a scripted point edit on chosen vertices. assets/models/rabbit/README.md gives each
call and value.
"""

import os
import sys
from functools import partial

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
import build_lib  # noqa: E402
from build_lib import (  # noqa: E402
    CONFIG,
    LOG,
    arm_row,
    auto_weights,
    ball_eyes,
    band_uvs,
    body_points,
    build_rig,
    color_map,
    corner_lid_frames,
    ear_rows,
    exact_rows,
    facts,
    line_tail_rows,
    log,
    loose_vertices,
    lower_lids,
    mouth_rim,
    nose_trim,
    part_roots,
    region_colors,
    relax,
    round_balls,
    set_body_points,
    smile,
    sphere_lids,
    subdivide,
    tail_key,
    tail_line,
    thicken_trunk,
    turn_paws,
)

P = mc.P

#: The box of the limb rings of the panda (limb_loops() of build_lib.py): the arm rings from y
#: 0.50 to 0.70, the leg rings below y 0.22 with no limit in z.
limb_loops = partial(build_lib.limb_loops, arm_y=(0.50, 0.70), leg_y=0.22, leg_z=None)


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
    eyeball = (part >= 0) & (count[roots] > 30)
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


def paw_size(body):
    """Scales the front paws with the edit `paw` of redits.py (the edits of params.json with
    `after`). The step comes after the automatic weights and before the exact rows, so the
    automatic weights stay those of the mesh with the paws of the source, and the wrist and
    knuckle rows take the edited paw and the knuckle joint of the config (moved by the same edit)."""
    edits = [e for e in P.get('edits', []) if 'after' in e]
    if not edits:
        return
    me = body.data
    S = body_points(me)
    pre = [e for e in P.get('edits', []) if 'after' not in e]
    T = ce.map_points(S, dict(P, edits=edits, _pre=pre))
    set_body_points(me, T)
    move = np.linalg.norm(T - S, axis=1)
    for sign, side in ((1, 'L'), (-1, 'R')):
        moved = (move > 1e-6) & (sign * S[:, 0] > 0)
        log(
            f'paw size {side}: {int(moved.sum())} vertices move, largest {move[moved].max():.4f}, '
            f'lowest moved |x| {np.abs(S[moved, 0]).min():.4f}, tip |x| {np.abs(S[:, 0]).max():.4f} -> {np.abs(T[:, 0]).max():.4f}'
        )


def tail_to_hips(body):
    """The tail of the panda is a round bump of the haunch (no loose part). The automatic weights
    give the tail bones shares over the lower back, so the bump and the back swayed with the idle
    tail. Each vertex gives its tail and tail_tip shares to hips (exact rows), so the bump keeps
    its place on the haunch."""
    if not P.get('tailToHips'):
        return
    names = {g.index: g.name for g in body.vertex_groups}
    count = 0
    for v in body.data.vertices:
        row = {names[g.group]: g.weight for g in v.groups if g.weight > 0}
        t = row.pop('tail', 0.0) + row.pop('tail_tip', 0.0)
        if t <= 0:
            continue
        row['hips'] = row.get('hips', 0.0) + t
        sa.set_weight_row(body, v.index, row)
        count += 1
    log(f'tail to hips: {count} vertices give their tail shares to hips')


def trunk_belly(body, rig, rest, X, rule):
    """Gives the belly back a part of the form of the trunk in the posed bind. Bone heat gives the
    thighs shares far up the belly and the flanks (0.1 at the chest line, 0.7 on the flank at the
    hips). The seated thighs turn forward, so those shares pull the belly back up to 0.1 units,
    and a hard diagonal ridge goes from each armpit down to the knee. For each vertex with rest y
    below y[1]: X += s (M_hips - M_leg) r, summed over its leg bones with their weights, with r
    its rest place and M the bind matrix of a bone. s = share * ss(z) * (1 - ss(y)), with ss(z) a
    smoothstep of the rest z from z[0] to z[1] and ss(y) a smoothstep of the rest y from y[0] to
    y[1]. With top, s also fades to 0 from top[0] to top[1] in rest z, so that the chest under the
    arms keeps the bind and the upper arms keep their room. Thus the lap, the chest, and the back
    keep the bind, and the weights do not change. Gives the new points and the moved vertices."""
    names = {g.index: g.name for g in body.vertex_groups}
    M = {
        pb.name: np.array(pb.matrix @ pb.bone.matrix_local.inverted())
        for pb in rig.pose.bones
        if pb.bone.use_deform
    }
    legs = {n for n in M if n.startswith(('thigh', 'shin', 'foot', 'toe'))}
    z0, z1 = rule['z']
    y0, y1 = rule['y']
    s = rule['share'] * ce.smoothstep(z0, z1, rest[:, 2]) * (1 - ce.smoothstep(y0, y1, rest[:, 1]))
    if 'top' in rule:
        s = s * (1 - ce.smoothstep(rule['top'][0], rule['top'][1], rest[:, 2]))
    X = X.copy()
    moved = []
    for v in body.data.vertices:
        i = v.index
        if s[i] <= 0:
            continue
        r = np.r_[rest[i], 1.0]
        d = np.zeros(3)
        for g in v.groups:
            name = names[g.group]
            if name in legs and g.weight > 0:
                d += g.weight * ((M['hips'] - M[name]) @ r)[:3]
        if d.any():
            X[i] += s[i] * d
            moved.append(i)
    log(f'trunk belly: {len(moved)} vertices move toward the trunk form')
    return X, np.array(moved, int)


def belly_key(body, rig):
    """The key `bind_belly`: relaxes the posed bind of the lower belly along the normals, as the
    rabbit and the fox (assets/models/rabbit/README.md, "Belly"), then moves the lower belly
    forward (the fox "Lap"). S: each vertex with rest z (Blender) from lo to hi, rest y below 0,
    theta = atan2(|x|, -y) at most 60 degrees, and a distance from the z axis below radius
    (default 0.2). With the rule trunk, trunk_belly() first moves the belly toward the trunk form.
    Each round: P[i] += 0.5 ((mid - P[i]) . n[i]) n[i] for each i of S at the same time, with mid the
    middle of the mean of the edge neighbors above and the mean of those below (rest z more than
    0.01 apart), and n the vertex normal of the bind before the key. Then each vertex of S moves
    along -y (forward) by lap * ss(a, b, zb) * (1 - ss(c, d, zb)) * (1 + cos(pi theta / 60)) / 2,
    with zb its bind z."""
    rule = P.get('belly')
    if not rule:
        return
    sys.path.insert(0, os.path.join(ROOT, 'tools', 'blender'))
    import bind_edit as be

    me = body.data
    rest = np.array([v.co[:] for v in me.vertices])
    lo, hi = rule['z']
    theta = np.degrees(np.arctan2(np.abs(rest[:, 0]), -rest[:, 1]))
    S = np.nonzero(
        (rest[:, 2] >= lo)
        & (rest[:, 2] <= hi)
        & (rest[:, 1] < 0)
        & (theta <= 60)
        & (np.hypot(rest[:, 0], rest[:, 1]) < rule.get('radius', 0.2))
    )[0]
    restore = be.pose_bind(body, rig)
    Pb = be.bind_points(body)
    ev = body.evaluated_get(bpy.context.evaluated_depsgraph_get())
    em = ev.to_mesh()
    normals = np.array([v.normal[:] for v in em.vertices])
    ev.to_mesh_clear()
    nbr = {i: [] for i in S}
    for e in me.edges:
        a, b = e.vertices
        if a in nbr:
            nbr[a].append(b)
        if b in nbr:
            nbr[b].append(a)
    crotch = rule.get('crotch')

    def smooth_crotch(X, zr, rounds):
        """The raised thighs fold the faces of the crotch in the bind. A Laplacian smooth of the
        bind of the chosen vertices C unfolds them: each round moves each vertex of C by lam
        times the mean of its edge neighbors less its place, all at the same time."""
        C = np.nonzero(
            (rest[:, 2] >= zr[0])
            & (rest[:, 2] <= zr[1])
            & (np.abs(rest[:, 0]) < crotch['x'])
            & (rest[:, 1] < crotch['y'])
        )[0]
        around = {i: [] for i in C}
        for e in me.edges:
            a, b = e.vertices
            if a in around:
                around[a].append(b)
            if b in around:
                around[b].append(a)
        for _ in range(rounds):
            new = X.copy()
            for i in C:
                new[i] = X[i] + crotch['lam'] * (X[around[i]].mean(0) - X[i])
            X = new
        log(f'crotch: {len(C)} vertices, {rounds} rounds of {crotch["lam"]}')
        return X, C

    X = Pb.copy()
    moved = S
    if 'trunk' in rule:
        X, T = trunk_belly(body, rig, rest, X, rule['trunk'])
        moved = np.union1d(moved, T)
    if crotch:
        X, C = smooth_crotch(X, crotch['z'], crotch['rounds'])
        moved = np.union1d(moved, C)
        if crotch.get('rim'):
            # The faces of the crotch take the face attribute rim: the app gives each corner the
            # mean of the normals of the fur faces at its vertex with no crease angle, so the fold
            # of the seated crotch shades smooth.
            inside = np.zeros(len(me.vertices), bool)
            inside[C] = True
            flags = np.array([inside[list(p.vertices)].all() for p in me.polygons])
            attr = me.attributes.get('rim') or me.attributes.new('rim', 'BOOLEAN', 'FACE')
            attr.data.foreach_set('value', flags)
            log(f'crotch rim: {int(flags.sum())} faces')
    for _ in range(rule.get('rounds', 4)):
        new = X.copy()
        for i in S:
            up = [j for j in nbr[i] if rest[j, 2] > rest[i, 2] + 0.01]
            down = [j for j in nbr[i] if rest[j, 2] < rest[i, 2] - 0.01]
            if not up or not down:
                continue
            mid = (X[up].mean(0) + X[down].mean(0)) / 2
            n = normals[i]
            new[i] = X[i] + 0.5 * ((mid - X[i]) @ n) * n
        X = new
    if 'lap' in rule:
        a, b, c, d = rule['lapBand']
        zb = Pb[moved, 2]
        th = np.degrees(np.arctan2(np.abs(rest[moved, 0]), -rest[moved, 1]))
        w = (
            ce.smoothstep(a, b, zb)
            * (1 - ce.smoothstep(c, d, zb))
            * (1 + np.cos(np.pi * np.minimum(th, 60) / 60))
            / 2
        )
        X[moved, 1] -= rule['lap'] * w
    if crotch and 'after' in crotch:
        X, C2 = smooth_crotch(X, crotch['after'], crotch['afterRounds'])
        moved = np.union1d(moved, C2)
    move = X - Pb
    count = be.add_bind_move(body, rig, move, 'bind_belly')
    restore()
    n = np.linalg.norm(move, axis=1)
    log(
        f'belly key: {count} vertices move, largest {n.max():.4f}, mean {n[S].mean():.4f}, bind z {Pb[S, 2].min():.3f} to {Pb[S, 2].max():.3f}'
    )


def main():
    rest = sys.argv[sys.argv.index('--') + 1 :]
    out = os.path.abspath(rest[rest.index('--out') + 1])
    bpy.ops.wm.read_factory_settings(use_empty=True)
    body = sa.import_source(os.path.join(ROOT, CONFIG['source']), CONFIG['weld'])
    body.data.polygons.foreach_set('use_smooth', [False] * len(body.data.polygons))
    log('import', len(body.data.vertices), 'vertices', len(body.data.polygons), 'faces')
    subdivide(body, limb_loops)
    turn_paws(body, limb_loops, reach='turnReach')
    point_edits(body)
    counts = sa.add_surface(body, 'panda', CONFIG['texture'], eye_fans=False, config=CONFIG)
    log('surface', counts)
    eyes = ball_eyes(body)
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
    if P.get('tailRows'):
        line_tail_rows(body, rig, tail_line)
    thicken_trunk(body)
    if 'tailLay' in P:
        line_tail_rows(body, rig, tail_line)
    ear_rows(body)
    tail_to_hips(body)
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
    body.name, rig.name = 'panda', 'panda_rig'
    body.data.name, rig.data.name = 'panda', 'panda_rig'
    bpy.data.orphans_purge(do_recursive=True)
    bpy.context.preferences.filepaths.save_version = 0
    bpy.ops.wm.save_as_mainfile(filepath=out)
    with open(os.path.join(OUT, 'build.log'), 'w') as f:
        f.write('\n'.join(LOG) + '\n')
    log('wrote', out)


if __name__ == '__main__':
    main()

# Paints the end of each paw of a hand rig with digits in a map as plain skin (design 4.4, "Hand
# rig"). The source paints a nail or a claw on the end of its stump or its mitten. The build of
# the chain puts the digits there (tools/blender/hand_digits.py), so the old paint must go. The
# build writes the triangles of the paw with the share of the plain skin at each corner
# (`palm_entries()` of hand_digits.py): 0 at the wrist, where the skin of the source stays, to 1
# at the end of the paw. Each texel of a triangle takes the mix of its own value and the plain
# value by that share. A texel within MARGIN texels of a triangle takes the paint too, so that the
# filter of the map does not read old paint at the edge of a UV island.
import json

import numpy as np

#: The reach of the paint past the edge of a triangle, in texels.
MARGIN = 1.5


def read_palms(path):
    """Reads the paw triangles of a hand rig with digits (`palm_entries()` of hand_digits.py)."""
    with open(path) as fh:
        return json.load(fh)


def patch_mean(image, palms):
    """Gives the mean value of the clean skin patch of the digits in a map: the box `skin` of the
    file, in UVs (u0, v0, u1, v1), with v up."""
    h, w = image.shape[:2]
    u0, v0, u1, v1 = palms['skin']
    box = image[int((1 - v1) * h) : int((1 - v0) * h) + 1, int(u0 * w) : int(u1 * w) + 1]
    return box.reshape(-1, image.shape[2]).mean(axis=0)


def paint_palms(image, palms, plain):
    """Gives a copy of a map (height x width x channels, floats) with each paw triangle mixed
    toward the value `plain` by the share of its corners. Each texel takes the largest share of
    the triangles that reach it.

    @returns The painted map and the count of the painted texels.
    """
    h, w = image.shape[:2]
    share = np.zeros((h, w))
    for face in palms['faces']:
        uv = np.asarray(face['uv'], float)
        p = np.stack([uv[:, 0] * w - 0.5, (1 - uv[:, 1]) * h - 0.5], -1)
        x0, y0 = np.floor(p.min(0) - MARGIN).astype(int)
        x1, y1 = np.ceil(p.max(0) + MARGIN).astype(int)
        yy, xx = np.mgrid[max(y0, 0) : min(y1, h - 1) + 1, max(x0, 0) : min(x1, w - 1) + 1]
        if yy.size == 0:
            continue
        e0, e1 = p[1] - p[0], p[2] - p[0]
        det = e0[0] * e1[1] - e0[1] * e1[0]
        if abs(det) < 1e-9:
            continue
        dx, dy = xx - p[0, 0], yy - p[0, 1]
        b1 = (dx * e1[1] - dy * e1[0]) / det
        b2 = (dy * e0[0] - dx * e0[1]) / det
        b0 = 1 - b1 - b2
        # The distance of a texel past an edge is its negative barycentric value times the height
        # of the triangle over that edge.
        area = abs(det)
        heights = [
            area / max(np.linalg.norm(p[2] - p[1]), 1e-9),
            area / max(np.linalg.norm(e1), 1e-9),
            area / max(np.linalg.norm(e0), 1e-9),
        ]
        inside = np.ones(xx.shape, bool)
        for b, height in zip((b0, b1, b2), heights):
            inside &= b * height >= -MARGIN
        c = np.clip(np.stack([b0, b1, b2], -1), 0, None)
        c /= np.maximum(c.sum(-1, keepdims=True), 1e-9)
        value = c @ np.asarray(face['share'], float)
        view = share[yy.min() : yy.max() + 1, xx.min() : xx.max() + 1]
        np.maximum(view, np.where(inside, value, 0), out=view)
    out = image * (1 - share[..., None]) + np.asarray(plain, float) * share[..., None]
    return out, int((share > 0).sum())

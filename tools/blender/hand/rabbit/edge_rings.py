"""The closed rings of quads around a limb of the rabbit, from the edges of a ring."""

import numpy as np

from rings import body


def _opposite(face, e):
    a, b = e.verts
    for x in face.edges:
        if a not in x.verts and b not in x.verts:
            return x


def _ring_from(e, inside):
    """The closed ring of quads through the edge e (a strip of quads around the limb), or None."""
    edges, cur, prev = [e], e, None
    for _ in range(64):
        if len(cur.link_faces) != 2:
            return None
        f = next(x for x in cur.link_faces if x is not prev)
        if len(f.verts) != 4:
            return None
        nxt = _opposite(f, cur)
        if nxt is e:
            return edges
        if not all(inside[v.index] for v in nxt.verts):
            return None
        edges.append(nxt)
        prev, cur = f, nxt
    return None


def edge_rings(bm, inside, axis):
    """The closed quad edge rings around a limb: a list of (mean low end, mean high end along
    `axis`, edges). The ends of a ring can be loops with poles: only the strip must be quads."""
    bm.verts.ensure_lookup_table()
    bm.edges.ensure_lookup_table()
    P = np.array([body(v.co) for v in bm.verts])
    ax = np.asarray(axis, float)
    seen, out = set(), []
    for e in bm.edges:
        a, b = e.verts
        if e.index in seen or not (inside[a.index] and inside[b.index]):
            continue
        d = P[b.index] - P[a.index]
        if abs(d @ ax) < 0.7 * np.linalg.norm(d):
            continue
        r = _ring_from(e, inside)
        if r is None:
            continue
        seen |= {x.index for x in r}
        lo = [min(P[x.verts[0].index] @ ax, P[x.verts[1].index] @ ax) for x in r]
        hi = [max(P[x.verts[0].index] @ ax, P[x.verts[1].index] @ ax) for x in r]
        out.append((float(np.mean(lo)), float(np.mean(hi)), r))
    return out

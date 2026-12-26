# Writes the flow map of the fur of a body (design 4.5, "Fine strands"): the direction of the
# strands and the amount of the fur at each place of the color map. The shader draws the fine
# strands of a close shot along it (packages/render/src/fur-strands.ts). The output depends only on
# the source maps of the FBX.
#
# Usage: uv run --no-project --with numpy==2.5.4 --with pillow==13.0.0 python -I tools/rig/fur-flow.py
#     <species> [<species> ...]
import glob
import os
import sys

import numpy as np
from PIL import Image

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from fur_maps import blur, linear, oklab, smoothstep

#: The size in texels of the maps that give the direction, and the size of the flow map.
SIZE = 2048
FLOW_SIZE = 256
#: The blur radius in texels at SIZE of the direction. A strand bends over a longer way than this.
DIRECTION_SIGMA = 14.0
#: The band of the strand detail: a high pass of this radius in texels at SIZE.
DETAIL_SIGMA = 6.0
#: The detail of the fur as a share of the median detail of the body: no fur below the first
#: value, and full fur above the second.
FUR_RANGE = (0.18, 0.6)
#: The bare skin of an inner ear, a face, or a tail is pink: the ranges in Oklab of its lightness
#: and of its red part, and the largest yellow part for each red part. Its fur amount is 0. Orange
#: and cream fur has more yellow or less red than this.
SKIN_LIGHT = (0.62, 0.7)
SKIN_RED = (0.035, 0.055)
SKIN_YELLOW = (0.95, 1.15)
QUALITY = 90


def source(species, kind):
    """Gives the path to a map of the FBX of the species."""
    found = sorted(glob.glob(f'assets/models/{species}/tripo-p2/*.fbm/*_{kind}.*'))
    if not found:
        raise SystemExit(f'The species {species} has no source map "{kind}".')
    return found[0]


def boxed(image):
    """Gives the channels of a source image from 0 to 1 at SIZE."""
    a = np.asarray(image.convert('RGB')).astype(np.float64)
    k = a.shape[0] // SIZE
    return a.reshape(SIZE, k, SIZE, k, 3).mean(axis=(1, 3))


def flow_map(species):
    """Writes the flow map: the cosine and the sine of twice the angle of the strands in red and
    green, and the amount of the fur in blue."""
    color = linear(boxed(Image.open(source(species, 'basecolor'))))
    luma = np.sqrt(color @ [0.2126, 0.7152, 0.0722])
    light, red, yellow = np.moveaxis(oklab(color), -1, 0)
    skin = smoothstep(*SKIN_LIGHT, light) * smoothstep(*SKIN_RED, red)
    skin *= 1 - smoothstep(*SKIN_YELLOW, yellow / np.maximum(red, 1e-6))
    tilt = boxed(Image.open(source(species, 'normal'))) / 255 * 2 - 1
    jxx, jxy, jyy = (np.zeros((SIZE, SIZE)) for _ in range(3))
    detail = np.zeros((SIZE, SIZE))
    for channel in (luma, tilt[..., 0], tilt[..., 1]):
        fine = channel - blur(channel, DETAIL_SIGMA)
        # A hard edge of a mark or of a part of the map is no strand.
        limit = 3 * np.median(np.abs(fine)) + 1e-9
        fine = np.clip(fine, -limit, limit) / limit
        gy, gx = np.gradient(fine)
        jxx += gx * gx
        jxy += gx * gy
        jyy += gy * gy
        detail += fine * fine
    jxx, jxy, jyy = (blur(j, DIRECTION_SIGMA) for j in (jxx, jxy, jyy))
    # The strands run square to the gradient, so the sign of both parts changes.
    c, s = jyy - jxx, -2 * jxy
    length = np.hypot(c, s) + 1e-12
    amount = np.sqrt(np.maximum(blur(detail, DIRECTION_SIGMA), 0))
    amount = smoothstep(*FUR_RANGE, amount / np.median(amount)) * (1 - skin)
    k = SIZE // FLOW_SIZE
    out = np.stack([c / length * 0.5 + 0.5, s / length * 0.5 + 0.5, amount], -1)
    out = out.reshape(FLOW_SIZE, k, FLOW_SIZE, k, 3).mean(axis=(1, 3))
    path = f'assets/models/{species}/tripo-hand/{species}-flow.webp'
    image = Image.fromarray(np.round(np.clip(out, 0, 1) * 255).astype(np.uint8))
    image.save(path, 'WEBP', quality=QUALITY, method=6)
    print(f'{path}: {FLOW_SIZE} x {FLOW_SIZE}, {os.path.getsize(path)} bytes')


def main():
    if len(sys.argv) < 2:
        raise SystemExit('Usage: tools/rig/fur-flow.py <species> [<species> ...]')
    for species in sys.argv[1:]:
        flow_map(species)


if __name__ == '__main__':
    main()

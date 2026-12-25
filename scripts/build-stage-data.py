"""Packs the two data files the first screen draws from.

Usage: python3 scripts/build-stage-data.py MODEL_DATA_H GERBER_DIR

network.bin  int8, every weight of the bird-call network, in layer order
board.bin    int16 x 7 per shape: x1 y1 x2 y2 width (0.01 mm), height above the board (0.1 mm), kind
             kind 0 pour outline, 1 bottom copper, 2 top copper, 3 pad or via, 4 silkscreen, 5 module edge, 6 board edge, 7 module face, 8 round pad (x, y, radius, unused, ring width)
"""
import math, re, struct, sys
from pathlib import Path

model, gerber = Path(sys.argv[1]).read_text(), Path(sys.argv[2])
out = Path(__file__).resolve().parent.parent / 'public/data'
out.mkdir(exist_ok=True)

weights = []
for name in ['C1'] + [kind + str(i) for i in range(5) for kind in ('DW', 'PW')] + ['FC']:
    count, body = re.search(r'int8_t BM_%s_W\[(\d+)\] = \{([^}]*)\}' % name, model).groups()
    values = [int(v) for v in body.split(',')]
    assert len(values) == int(count)
    weights += values
assert len(weights) == 43624
(out / 'network.bin').write_bytes(struct.pack(f'{len(weights)}b', *weights))


def parse(path):
    """Straight draws, pad flashes and region outlines of one Gerber layer, in millimetres."""
    text = path.read_text(errors='ignore')
    assert '%MOMM*%' in text and '%FSLAX45Y45*%' in text
    unit = 1e5
    apertures, draws, flashes, regions = {}, [], [], []
    current, x, y, region, poly, mode = None, 0.0, 0.0, False, [], 1
    for token in re.findall(r'%[^%]*%|[^*%]+\*', text):
        token = token.strip()
        if found := re.match(r'%ADD(\d+)([A-Za-z_][\w.]*),?([^*]*)\*%', token):
            apertures[int(found[1])] = (found[2], [float(v) for v in re.findall(r'[-\d.]+', found[3])] or [0.1])
            continue
        if token.startswith('%') or token.startswith('G04'):
            continue
        token = token.rstrip('*')
        if token in ('G36', 'G37'):
            if len(poly) > 2:
                regions.append(poly)
            region, poly = token == 'G36', []
            continue
        if (found := re.match(r'G0?([123])(?=[XYIJD]|$)', token)):
            mode = int(found[1])
        if (found := re.match(r'(?:G54)?D(\d+)$', token)) and int(found[1]) >= 10:
            current = int(found[1])
            continue
        values = dict(re.findall(r'([XYIJ])([-+]?\d+)', token))
        if not values:
            continue
        action = re.search(r'D0?([123])$', token)
        action = int(action[1]) if action else 1
        nx, ny = int(values.get('X', x * unit)) / unit, int(values.get('Y', y * unit)) / unit
        if action == 1:
            points = [(nx, ny)]
            if mode in (2, 3):
                cx, cy = x + int(values.get('I', 0)) / unit, y + int(values.get('J', 0)) / unit
                r, start, end = math.hypot(x - cx, y - cy), math.atan2(y - cy, x - cx), math.atan2(ny - cy, nx - cx)
                if mode == 3 and end <= start + 1e-6: end += 2 * math.pi
                if mode == 2 and end >= start - 1e-6: end -= 2 * math.pi
                n = max(2, int(abs(end - start) / 0.3))
                points = [(cx + r * math.cos(start + (end - start) * i / n), cy + r * math.sin(start + (end - start) * i / n)) for i in range(1, n)] + points
            for point in points:
                if region: poly.append(point)
                else: draws.append((x, y, *point, apertures[current][1][0]))
                x, y = point
        elif action == 2 and region:
            if len(poly) > 2: regions.append(poly)
            poly = [(nx, ny)]
        elif action == 3:
            flashes.append((nx, ny, *apertures[current]))
        x, y = nx, ny
    return draws, flashes, regions


W, H, TOP, BOTTOM = 63.5, 78.74, 0, -16
shapes = []
add = lambda x1, y1, x2, y2, width, z, kind: shapes.append([round(v * 100) for v in (x1, y1, x2, y2, width)] + [z, kind])
def thin(points, tolerance=0.035):
    """Drops points that sit on the line between their neighbours."""
    if len(points) < 3: return points
    (ax, ay), (bx, by) = points[0], points[-1]
    length = math.hypot(bx - ax, by - ay)
    gap = lambda p: abs((bx - ax) * (ay - p[1]) - (ax - p[0]) * (by - ay)) / length if length > 1e-6 else math.dist(p, points[0])
    far = max(range(1, len(points) - 1), key=lambda i: gap(points[i]))
    return thin(points[:far + 1], tolerance)[:-1] + thin(points[far:], tolerance) if gap(points[far]) > tolerance else [points[0], points[-1]]


for file, z, kind in (('Gerber_BottomLayer.GBL', BOTTOM, 1), ('Gerber_TopLayer.GTL', TOP, 2)):
    draws, flashes, regions = parse(gerber / file)
    for draw in draws:
        add(*draw, z, kind)
    for poly in regions:
        poly = thin(poly + poly[:1])
        for a, b in zip(poly, poly[1:]):
            if math.dist(a, b) > 0.01: add(*a, *b, 0.08, z, 0)
    for x, y, shape, size in flashes:
        if shape == 'R': add(x - size[0] / 2, y, x + size[0] / 2, y, size[1], z, 3)
        else: add(x, y, size[0] * 0.36, 0, size[0] * 0.26, z, 8)
for draw in parse(gerber / 'Gerber_TopSilkscreenLayer.GTO')[0]:
    add(*draw[:4], max(draw[4], 0.12), 3, 4)
for z in (TOP, BOTTOM):
    for a, b in (((0, 0), (W, 0)), ((W, 0), (W, H)), ((W, H), (0, H)), ((0, H), (0, 0))): add(*a, *b, 0.12, z, 6)

# Modules that plug into the board: outline in mil from the assembly drawing, underside and top in 0.1 mm.
mil = 0.0254
for x, y, w, h, low, high in ((135, 118, 650, 500, 60, 76), (1735, 118, 650, 500, 60, 76), (40, 1118, 2000, 900, 85, 101), (1270, 1240, 754, 620, 101, 133), (640, 2308, 700, 750, 60, 76), (800, 2690, 360, 338, 76, 160), (-16, 1370, 257, 360, 101, 133), (1408, 878, 404, 105, 0, 85)):
    x0, x1, y0, y1 = x * mil, (x + w) * mil, H - (y + h) * mil, H - y * mil
    for z in (low, high):
        for a, b in (((x0, y0), (x1, y0)), ((x1, y0), (x1, y1)), ((x1, y1), (x0, y1)), ((x0, y1), (x0, y0))): add(*a, *b, 0.14, z, 5)
    for cx, cy in ((x0, y0), (x1, y0), (x1, y1), (x0, y1)):  # upright edges: width holds the height, negative
        add(cx, cy, cx, cy, -(high - low) / 10, low, 5)
    add(x0, (y0 + y1) / 2, x1, (y0 + y1) / 2, y1 - y0, high, 7)

(out / 'board.bin').write_bytes(b''.join(struct.pack('<7h', *shape) for shape in shapes))
print(len(weights), 'weights', len(shapes), 'board shapes', (out / 'board.bin').stat().st_size, 'bytes')

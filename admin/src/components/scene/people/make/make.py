"""Makes the people of the live restaurant (docs/RESTAURANT_SCENE.md 10) from MakeHuman's
free shapes: see README.md beside this file. Never run by the app or its build.

    python3 -I make.py <ara3d-data's assets folder> <folder holding node_modules/meshoptimizer> [names...]

Writes ../people.bin (shapes) and ../skins.webp, ../cloth.webp, ../veil.webp (pictures).
MakeHuman counts in decimetres; everything here is in metres, the front is +z and
their left is +x, as in person.js."""
import gzip, json, os, struct, subprocess, sys, tempfile, zlib
import numpy as np
from PIL import Image, ImageDraw, ImageFilter

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT, NODE = sys.argv[1].rstrip('/') + '/', sys.argv[2]
ONLY = sys.argv[3:]
KIND = {'Uint32Array': '<u4', 'Float32Array': '<f4', 'Uint8Array': 'u1', 'Uint16Array': '<u2', 'Int16Array': '<i2'}
unit = lambda v: v / np.maximum(1e-9, np.linalg.norm(v, axis=-1, keepdims=True))


def pack(name):
    b = gzip.decompress(open(ROOT + name, 'rb').read())
    n = struct.unpack('<I', b[4:8])[0]
    h = json.loads(b[8:8 + n])
    at = 8 + n + (-(8 + n)) % 4
    return h['meta'], {a['name']: np.frombuffer(b, KIND[a['type']], a['length'], at + a['offset']) for a in h['arrays']}


BASE, B = pack('base.pack')
FLESH = B['positions'].reshape(-1, 3).astype(float)
SHAPES, S = pack('targets.pack')
NAMES = [b['name'] for b in BASE['bones']]
UP = {b['name']: b['parent'] for b in BASE['bones']}
SHARE = np.zeros((len(FLESH), len(NAMES)))
np.add.at(SHARE, (np.repeat(np.arange(len(FLESH)), np.diff(B['wOff'])), B['wBone']), B['wVal'])

# ---------- the bones: ours, and which of MakeHuman's each stands for
BONES = ['root', 'pelvis', 'spine', 'chest', 'head', 'lids', 'jaw'] + [b + s for s in 'LR' for b in ['thigh', 'shin', 'foot', 'yoke', 'upper', 'fore', 'hand', 'grip', 'curl']]


def stands(name):
    base, side = name.split('.')[0], name.split('.')[-1] if '.' in name else ''
    line = [name]
    while UP.get(line[-1]): line.append(UP[line[-1]])
    if base.startswith('orbicularis03'): return {'lids': 1}
    if 'jaw' in line: return {'jaw': 1}
    if 'head' in line: return {'head': 1}
    if base in ('neck01', 'neck02', 'neck03'):
        t = {'neck01': 0.2, 'neck02': 0.5, 'neck03': 0.8}[base]
        return {'chest': 1 - t, 'head': t}
    for start, bone in [('upperleg', 'thigh'), ('lowerleg', 'shin'), ('foot', 'foot'), ('toe', 'foot'), ('upperarm', 'upper'), ('lowerarm', 'fore'), ('wrist', 'hand'), ('metacarpal', 'hand'), ('finger1', 'hand')]:
        if base.startswith(start): return {bone + side: 1}
    if base.startswith('finger'): return {('grip' if base.endswith('-1') else 'curl') + side: 1}
    if base == 'clavicle': return {'chest': 0.35, 'yoke' + side: 0.65}
    if base == 'shoulder01': return {'yoke' + side: 0.6, 'upper' + side: 0.4}
    return {'spine04': {'spine': 1}, 'spine03': {'spine': 0.5, 'chest': 0.5}, 'spine05': {'pelvis': 1}, 'root': {'pelvis': 1}, 'pelvis': {'pelvis': 1}}.get(base, {'chest': 1})


TO = np.zeros((len(NAMES), len(BONES)))
for i, name in enumerate(NAMES):
    for bone, share in stands(name).items(): TO[i, BONES.index(bone)] = share
HELD = SHARE @ TO


# ---------- a body's shape
def shape(name):
    at, n, scale = SHAPES['targets'][name]
    v = [np.cumsum((S[k + 'lo'][at:at + n].astype(np.uint16) | (S[k + 'hi'][at:at + n].astype(np.uint16) << 8)).astype(np.int16)) for k in 'xyz']
    return np.cumsum(S['idx'][at:at + n].astype(int)), np.stack(v, 1) * scale


def body(man, age, race, muscle=0.5, weight=0.5, height=0.5, ideal=0.7, face={}, bust=0.4):
    out = FLESH.copy()
    def add(name, by):
        if by > 0.004 and name in SHAPES['targets']:
            idx, v = shape(name)
            out[idx] += v * by
    three = lambda v, low, high: {low: max(0, 1 - 2 * v), high: max(0, 2 * v - 1), 'average': 1 - abs(2 * v - 1)}
    old = max(0, age * 2 - 1)
    for g, a in [('male', man), ('female', 1 - man)]:
        for y, b in [('young', 1 - old), ('old', old)]:
            for r, c in race.items(): add(f'macrodetails/{r}-{g}-{y}', a * b * c)
            for m, d in three(muscle, 'min', 'max').items():
                for w, e in three(weight, 'min', 'max').items():
                    k = f'{g}-{y}-{m}muscle-{w}weight'
                    by = a * b * d * e
                    add('macrodetails/universal-' + k, by)
                    add(f'macrodetails/height/{k}-{"max" if height > 0.5 else "min"}height', by * abs(height * 2 - 1))
                    add(f'macrodetails/proportions/{k}-{"ideal" if ideal > 0.5 else "uncommon"}proportions', by * abs(ideal * 2 - 1))
                    if g == 'female': add(f'breast/{k}-{"max" if bust > 0.5 else "min"}cup-averagefirmness', by * abs(bust * 2 - 1))
    for name, by in face.items(): add(name, by)
    return out


# ---------- things worn: fitted to the body they are on
def worn(name, flesh):
    m, a = pack(f'proxies/{name}.pack')
    scale = np.array([abs(flesh[p, i] - flesh[q, i]) / d for i, (p, q, d) in enumerate(m['scale'])]) if m.get('scale') else np.ones(3)
    refs, w = a['refs'].reshape(-1, 3), a['weights'].reshape(-1, 3)
    at = (flesh[refs] * w[..., None]).sum(1) + a['offsets'].reshape(-1, 3) * scale
    held = np.maximum(0, (HELD[refs] * w[..., None]).sum(1))
    sizes = a['faceSizes'].astype(int)
    start = np.concatenate([[0], np.cumsum(sizes)])
    tri = []
    for f, n in enumerate(sizes):
        for k in range(1, n - 1): tri.append([start[f], start[f] + k, start[f] + k + 1])
    tri = np.array(tri)
    return at, held / held.sum(1, keepdims=True), a['faceVerts'][tri], a['faceUVs'][tri], a['uvs'].reshape(-1, 2), a['deleteVerts']


def normals(at, tri):
    n = np.zeros_like(at)
    c = np.cross(at[tri[:, 1]] - at[tri[:, 0]], at[tri[:, 2]] - at[tri[:, 0]])
    for k in range(3): np.add.at(n, tri[:, k], c)
    return unit(n)


def pieces_of(tri, n):
    """Which piece of a mesh each point is on."""
    up = np.arange(n)
    def top(i):
        while up[i] != i:
            up[i] = up[up[i]]
            i = up[i]
        return i
    for a, b, c in tri:
        for q in (b, c):
            i, j = top(a), top(q)
            if i != j: up[i] = j
    return np.array([top(i) for i in range(n)])


# ---------- the apron and the cap, wrapped round what the body wears
def cloud(parts, n=160000, seed=4, only=None):
    """Points all over some shapes; `only`: which points of the (one) shape count."""
    R = np.random.default_rng(seed)
    pts = []
    for at, tri in parts:
        a, b, c = (at[tri[:, k]] for k in range(3))
        area = np.linalg.norm(np.cross(b - a, c - a), axis=1)
        if only is not None: area = area * only[tri].all(1)
        pick = R.choice(len(tri), n // len(parts), p=area / area.sum())
        u, v = R.random((2, len(pick)))
        flip = u + v > 1
        u[flip], v[flip] = 1 - u[flip], 1 - v[flip]
        pts.append(a[pick] + (b - a)[pick] * u[:, None] + (c - a)[pick] * v[:, None])
    return np.concatenate(pts)


def grid(rows):
    """Points in rows as a mesh, with where each is across and down."""
    r, c = len(rows), len(rows[0])
    at = np.array(rows, float).reshape(-1, 3)
    i = np.arange((r - 1) * c).reshape(r - 1, c)[:, :-1].ravel()
    tri = np.concatenate([np.stack([i, i + c, i + 1], 1), np.stack([i + 1, i + c, i + c + 1], 1)])
    uv = np.stack(np.meshgrid(np.linspace(0, 1, c), np.linspace(0, 1, r)), -1).reshape(-1, 2)
    return at, tri, uv


def smooth(a, times, wrap=False):
    for _ in range(times):
        p = np.pad(a, 1, mode='edge')
        a = (p[1:-1, 1:-1] * 2 + p[:-2, 1:-1] + p[2:, 1:-1] + p[1:-1, :-2] + p[1:-1, 2:]) / 6
    return a


def apron(pts, arms, tall):
    """A front from the breastbone to the knee, hanging straight from what sticks out, its string round the back and its strap round the neck."""
    k = tall / 1.73
    pts = pts[(np.abs(pts[:, 0]) < 0.24 * k)]
    mid = lambda y: np.array([0, y, np.median(pts[np.abs(pts[:, 1] - y) < 0.03][:, 2])])
    ys = np.linspace(1.33 * k, 0.6 * k, 34)
    ang = np.linspace(-np.pi, np.pi, 73)
    far = np.zeros((len(ys), len(ang)))
    c = np.array([mid(y) for y in ys])
    c[ys < 0.95 * k, 2] = c[np.argmin(np.abs(ys - 0.95 * k)), 2]
    c[:, 2] = np.convolve(np.pad(c[:, 2], 4, mode='edge'), np.ones(9) / 9, 'valid')
    for i, y in enumerate(ys):
        near = pts[np.abs(pts[:, 1] - y) < 0.016 * k]
        a, r = np.arctan2(near[:, 0], near[:, 2] - c[i, 2]), np.hypot(near[:, 0], near[:, 2] - c[i, 2])
        for j, t in enumerate(ang):
            hit = r[np.abs(np.arctan2(np.sin(a - t), np.cos(a - t))) < 0.07]
            far[i, j] = hit.max() if len(hit) else 0
        gap = far[i] == 0
        if gap.any() and not gap.all(): far[i, gap] = np.interp(ang[gap], ang[~gap], far[i, ~gap])
    tight = far.copy()
    waist = int(np.argmin(np.abs(ys - 1.06 * k)))
    for i in range(1, len(ys)):
        # From the chest down to the string that ties it, and from there down over the hips.
        far[i] = np.maximum(far[i], far[i - 1] - (0.005 if i > waist + 1 else 0.016) * k) if abs(i - waist) > 1 else far[i]
    far = np.maximum(smooth(far, 3), tight)
    far = smooth(far, 1)
    out = []
    # The front: narrow at the top, round to the sides below the waist.
    rows = []
    for i, y in enumerate(ys):
        wide = 0.62 + 0.62 * np.clip((1.24 * k - y) / (0.16 * k), 0, 1) ** 1.3
        row = []
        for t in np.linspace(-wide, wide, 25):
            r = np.interp(t, ang, far[i]) + 0.007 + 0.009 * np.clip((1.0 * k - y) / 0.2, 0, 1) + 0.005 * np.clip((1.0 * k - y) / 0.3, 0, 1) * (1 + np.sin(t * 9 + i * 0.05))
            row.append(c[i] + [np.sin(t) * r, 0, np.cos(t) * r])
        rows.append(row)
    rows[-1] = [np.array(p) + [0, 0.004 * np.sin(j * 1.3), 0] for j, p in enumerate(rows[-1])]
    out.append((*grid(rows), 1.0))
    # Pocket across the front.
    rows = []
    for i in range(int(np.argmin(np.abs(ys - 0.93 * k))), int(np.argmin(np.abs(ys - 0.76 * k))) + 1):
        rows.append([c[i] + [np.sin(t) * r, 0, np.cos(t) * r] for t in np.linspace(-0.62, 0.62, 13) for r in [np.interp(t, ang, far[i]) + 0.0105 + 0.009 * np.clip((1.0 * k - ys[i]) / 0.2, 0, 1) + 0.005 * np.clip((1.0 * k - ys[i]) / 0.3, 0, 1) * (1 + np.sin(t * 9 + i * 0.05))]])
    out.append((*grid(rows), 0.86))
    # The string.
    rows = [[c[waist] + [np.sin(t) * r, d * k, np.cos(t) * r] for t in np.linspace(-np.pi, np.pi, 49) for r in [np.interp(t, ang, tight[waist]) + 0.009]] for d in (0.014, -0.012)]
    out.append((*grid(rows), 0.7))
    # The strap, from corner to corner behind the neck.
    r0 = np.interp(0.55, ang, far[0]) + 0.007
    corner = c[0] + [np.sin(0.55) * r0, 0, np.cos(0.55) * r0]
    top = arms['neck']
    line = [corner]
    for t in np.linspace(0.75, np.pi, 12):
        y = top[1] + 0.03 * k - 0.052 * k * np.sin(min(t, np.pi / 2)) ** 1 + 0.03 * k * max(0, -np.cos(t))
        way = np.array([np.sin(t), 0, np.cos(t)])
        near = pts[(np.abs(pts[:, 1] - y) < 0.014) & (np.abs(np.arctan2(pts[:, 0], pts[:, 2] - top[2]) - t) < 0.2)]
        r = np.percentile(np.hypot(near[:, 0], near[:, 2] - top[2]), 60) if len(near) else 0.075
        line.append(np.array([0, y, top[2]]) + way * (min(r, 0.105 * k) + 0.006))
    line = np.array(line + [p * [-1, 1, 1] for p in line[-2::-1]])
    for _ in range(3): line[1:-1] = (line[1:-1] * 2 + line[:-2] + line[2:]) / 4
    along = unit(np.gradient(line, axis=0))
    outward = unit(line - np.array([0, top[1] - 0.05, top[2]]))
    across = unit(np.cross(along, outward)) * 0.0085
    out.append((*grid([line - across, line + across]), 0.7))
    return out


def cap(skull, k):
    """A crown over the head, its peak in front, and where hair has to end under it: (pieces, inside(points))."""
    c = np.array([0, np.percentile(skull[:, 1], 99.9) - 0.105 * k, (skull[:, 2].max() + skull[:, 2].min()) / 2 - 0.008])
    v = skull - c
    r = np.linalg.norm(v, axis=1)
    turn, rise = np.arctan2(v[:, 0], v[:, 2]), np.arcsin(v[:, 1] / r)
    A, H = np.linspace(-np.pi, np.pi, 41), np.linspace(np.pi / 2, -0.12, 13)
    far = np.zeros((len(H), len(A)))
    for i, h in enumerate(H):
        for j, a in enumerate(A):
            near = np.cos(rise) * np.cos(h) * np.cos(turn - a) + np.sin(rise) * np.sin(h) > 0.985
            far[i, j] = r[near].max() if near.any() else 0.1
    far = smooth(smooth(far, 6), 2)
    far[:, 0] = far[:, -1] = (far[:, 0] + far[:, -1]) / 2
    # The rim sits a little lower behind than over the brow.
    low = lambda a: 0.12 + 0.24 * np.maximum(0, np.cos(a)) - 0.2 * np.maximum(0, -np.cos(a))
    way = lambda a, h: np.stack([np.sin(a) * np.cos(h), np.sin(h), np.cos(a) * np.cos(h)], -1)
    def at(a, t):
        h = np.pi / 2 + (low(a) - np.pi / 2) * t
        j = np.interp(a, A, np.arange(len(A)))
        i = np.interp(-h, -H, np.arange(len(H)))
        i0, j0 = int(min(i, len(H) - 2)), int(min(j, len(A) - 2))
        fi, fj = i - i0, j - j0
        g = far[i0, j0] * (1 - fi) * (1 - fj) + far[i0 + 1, j0] * fi * (1 - fj) + far[i0, j0 + 1] * (1 - fi) * fj + far[i0 + 1, j0 + 1] * fi * fj
        front = max(0, np.cos(a)) ** 3 * np.sin(np.pi * min(1, t)) * 0.012
        return c + way(a, h) * (g + 0.0095 + front)
    rows = [[at(a, t) for a in A] for t in np.linspace(0.001, 1, 11)]
    rows.append([p - np.array([0, 0.004, 0]) - unit(p - c) * 0.006 for p in rows[-1]])
    out = [(*grid(rows), 1.0)]
    # The peak: out from the front of the rim, bent down at its sides.
    A2 = np.linspace(-1.0, 1.0, 17)
    peak, under = [], []
    for t in np.linspace(0, 1, 6):
        row = []
        for a in A2:
            p = at(a, 1)
            long = 0.07 * k * np.cos(a / 1.0 * np.pi / 2) ** 0.5
            row.append(p + [np.sin(a) * long * t * 0.25, -0.016 * (a / 1.0) ** 2 * t - 0.02 * t, long * t + 0.002])
        peak.append(row)
        under.append([p - [0, 0.0045 * np.cos(a * np.pi / 2) ** 0.5 + 0.0002, 0] for p, a in zip(row, A2)])
    g = grid(peak)
    out.append((*g, 0.8))
    out.append((grid(under)[0], g[1][:, ::-1], g[2], 0.6))
    knob = at(0, 0.001)
    out.append((*grid([[knob + [np.sin(a) * w, y, np.cos(a) * w] for a in np.linspace(0, 2 * np.pi, 9)] for w, y in [(0.0005, 0.006), (0.006, 0.005), (0.009, -0.001)]]), 0.7))
    def tuck(p, held):
        """Hair under the cap: pressed in below it, or gone."""
        q = p - c
        r = np.linalg.norm(q, axis=1)
        a, h = np.arctan2(q[:, 0], q[:, 2]), np.arcsin(np.clip(q[:, 1] / np.maximum(r, 1e-6), -1, 1))
        lim = low(a)
        inside = h > lim
        g = np.array([np.linalg.norm(at(x, min(1, (np.pi / 2 - y) / (np.pi / 2 - l))) - c) for x, y, l in zip(a, np.maximum(h, lim - 0.35), lim)])
        ease = np.clip((h - lim + 0.35) / 0.35, 0, 1)
        most = (g - 0.006) * ease + 9 * (1 - ease)
        by = np.minimum(1, np.maximum(most, 0) / np.maximum(r, 1e-6))
        near = h > lim - 0.12
        by = np.where(near, np.minimum(1, (g - 0.005) / np.maximum(r, 1e-6)), by)
        # Nor does a fringe come out over the brow.
        return c + q * by[:, None], inside & (h > lim + 0.22) | (np.abs(a) < 0.95) & (h > lim - 0.8)
    return out, tuck


# ---------- glasses, a beard, a coat and a backpack: each person's own, worn only by some
def tube(line, r, ref, sides=6, closed=False):
    """A rod along a line; `ref` is a way that is never along it."""
    line = np.array(line, float)
    if closed: line = np.concatenate([line, line[:1]])
    along = np.gradient(line, axis=0)
    if closed: along[0] = along[-1] = line[1] - line[-2]
    along = unit(along)
    ref = np.broadcast_to(np.array(ref, float), line.shape) if np.ndim(ref) == 1 else np.concatenate([ref, ref[:1]]) if closed else np.array(ref)
    a = unit(np.cross(along, ref))
    b = np.cross(a, along)
    turn = np.linspace(0, 2 * np.pi, sides + 1)
    return grid(line[:, None] + (a[:, None] * np.cos(turn)[None, :, None] + b[:, None] * np.sin(turn)[None, :, None]) * r)


def pillow(mid, size, tilt=0, square=0.42, across=22, up=12):
    """A soft box: its middle, half its size each way, leaning forward by `tilt`."""
    p = lambda v: np.sign(v) * np.abs(v) ** square
    rows = [[[p(np.cos(b)) * p(np.sin(a)) * size[0], p(np.sin(b)) * size[1], p(np.cos(b)) * p(np.cos(a)) * size[2]] for a in np.linspace(-np.pi, np.pi, across + 1)] for b in np.linspace(np.pi / 2, -np.pi / 2, up + 1)]
    at, tri, uv = grid(rows)
    c, n = np.cos(tilt), np.sin(tilt)
    return at @ np.array([[1, 0, 0], [0, c, n], [0, -n, c]]) + mid, tri, uv


def seen_from(at, way, cloud):
    """How far each point of a cloud is from each of some points: along its way, and beside it (squared)."""
    a, w, c = at.astype('f8'), way.astype('f8'), cloud.astype('f8')
    high = w @ c.T - (a * w).sum(1)[:, None]
    return high, (a ** 2).sum(1)[:, None] + (c ** 2).sum(1)[None] - 2 * a @ c.T - high ** 2


def clear(at, cloud, skin, out, gap, most):
    """Cloth moved away from the body until it lies over what is under it. What lies close together moves as one, so a lapel stays on its front."""
    near = lambda a, b: np.sqrt(np.maximum(0, ((a[:, None].astype('f4') - b[None].astype('f4')) ** 2).sum(2)))
    way = np.zeros_like(at)
    for i in range(0, len(at), 400):
        pick = np.argpartition(near(at[i:i + 400], skin), 14, 1)[:, :14]
        way[i:i + 400] = out[pick].sum(1)
    apart = near(at, at)
    soft = np.exp(-(apart / 0.03) ** 2)
    way = unit(soft @ unit(way))
    by = np.zeros(len(at))
    for i in range(0, len(at), 400):
        high, side = seen_from(at[i:i + 400], way[i:i + 400], cloud)
        by[i:i + 400] = np.where((side < 0.014 ** 2) & (np.abs(high) < most[i:i + 400, None]), high, -1).max(1)
    need = np.maximum(0, by + gap)
    need = (np.exp(-(apart / 0.03) ** 2) * need[None]).max(1)
    wide = np.exp(-(apart / 0.025) ** 2)
    return at + way * (wide @ need / wide.sum(1))[:, None]


def glasses(face, eyes, ear, k):
    """Round the eyes, over the nose and back to the ears; `face` is points all over the head."""
    y0, cx = eyes[1] - 0.003 * k, max(0.032 * k, eyes[0] + 0.002)
    a, b, bend = 0.0245 * k, 0.019 * k, 4.2
    t = np.linspace(0, 2 * np.pi, 33)[:-1]
    p = lambda v: np.sign(v) * np.abs(v) ** 0.72
    x, y = cx + a * p(np.cos(t)), y0 + b * p(np.sin(t)) - 0.0015 * np.cos(t)
    front = face[face[:, 2] > eyes[2] - 0.03]
    deep = lambda px, py: front[np.hypot(np.abs(front[:, 0]) - px, front[:, 1] - py) < 0.005][:, 2].max(initial=0)
    z0 = max(deep(px, py) + 0.0028 + bend * px * px for px, py in zip(x, y) if px > 0.014 * k)
    out = []
    for s in (1, -1):
        rim = np.stack([s * x, y, z0 - bend * x * x], 1)
        out.append((*tube(rim, 0.0019 * k, unit(rim - [s * cx, y0, z0 - bend * cx * cx]), closed=True), 1.0))
        # Back past the temple, over the ear and down behind it.
        start = np.array([s * (cx + a), y0 + 0.007 * k, z0 - bend * (cx + a) ** 2])
        end = np.array([s * (ear[0] - 0.008), ear[1] + 0.017 * k, ear[2] + 0.004])
        line = []
        for q in np.linspace(0, 1, 9):
            at = start + (end - start) * q
            near = face[(np.abs(face[:, 1] - at[1]) < 0.009) & (np.abs(face[:, 2] - at[2]) < 0.007) & (face[:, 0] * s > 0) & (face[:, 2] > ear[2] + 0.016)]
            line.append([s * max(abs(at[0]), np.abs(near[:, 0]).max(initial=0) + 0.0022), at[1], at[2]])
        line += [[s * (ear[0] - 0.009), ear[1] + 0.012 * k, ear[2] - 0.008], [s * (ear[0] - 0.012), ear[1] - 0.008 * k, ear[2] - 0.016]]
        out.append((*tube(line, 0.0017 * k, [0.0, 1.0, 0.1]), 0.9))
    q = np.linspace(-1, 1, 7)
    inner = cx - a
    out.append((*tube(np.stack([q * inner, y0 + 0.005 * k + 0.003 * k * (1 - q * q), z0 - bend * inner ** 2 + 0.0015 * (1 - q * q)], 1), 0.0019 * k, [0.0, 1.0, 0.1]), 1.0))
    return out


ramp = lambda v, a, b: np.clip((v - a) / (b - a), 0, 1) ** 2 * (3 - 2 * np.clip((v - a) / (b - a), 0, 1))


def beard(skin, J, ear, k, kind):
    """0 to 1: how full a beard is at each point of the skin."""
    x, y, z = np.abs(skin[:, 0]), skin[:, 1], skin[:, 2]
    lip, low, chin = J['oris06'][1], J['oris02'][1], J['special04'][1]
    mouth = (lip + low) / 2 - 0.004 * k
    nose = J['levator06.L'][1] - 0.004 * k
    # Its upper edge: from before the ear down the cheek to beside the mouth.
    edge = np.interp(x, [0, 0.018 * k, 0.03 * k, 0.05 * k, 0.066 * k, 0.09 * k], [nose, nose - 0.002 * k, mouth + 0.012 * k, mouth + 0.012 * k, mouth + 0.03 * k, ear[1] + 0.004])
    out = ramp(edge - y, -0.002, 0.009 * k)
    # Under the chin it ends at the throat, and at the ear.
    out *= ramp(y, chin - 0.028 * k, chin + 0.004 * k) * ramp(z, ear[2] + 0.02, ear[2] + 0.036)
    # Not the lips, and only a little right under them.
    far = np.hypot(x / (0.0285 * k), (y - mouth) / (0.0125 * k))
    out *= ramp(far, 1.0, 1.35)
    if kind == 'chin': out *= 1 - ramp(x, 0.022 * k, 0.036 * k) * 0.93
    return out


def coat(name, flesh, M, under, skin, k):
    """A jacket made longer: to the middle of the thigh, clear of the clothes under it. [(at, held, tri, uvi, uvs)]"""
    at, held, tri, uvi, uvs, _ = worn('outfit_' + name, flesh)
    of = pieces_of(tri, len(at))
    at = M(at)
    out = []
    for p in np.unique(of):
        t = of[tri[:, 0]] == p
        u, a = uvs[uvi[t].ravel()], at[of == p]
        cloth = u[:, 0].min() < 0.05 and u[:, 1].max() > 0.9
        button = u[:, 0].min() > 0.8 and np.abs(a[:, 0]).max() < 0.1
        if not (cloth or button): continue
        used, back = np.unique(tri[t], return_inverse=True)
        out.append([at[used], held[used], back.reshape(-1, 3), uvi[t], uvs, cloth])
    body = next(o for o in out if o[5])
    waist, hem = 1.04 * k, 0.66 * k
    low = body[0][:, 1].min()
    was = body[0].copy()
    torso = body[1][:, [BONES.index(b + s) for b in ('upper', 'fore', 'hand') for s in 'LR']].sum(1) < 0.5
    t = np.clip((waist - body[0][:, 1]) / (waist - low), 0, 1) * torso
    mid = np.median(was[torso][:, 2])
    body[0][:, 1] -= t * ((waist - hem) - (waist - low))
    wide = 1 + 0.1 * t
    body[0][:, 0] *= wide
    body[0][:, 2] = mid + (body[0][:, 2] - mid) * wide
    body[0] = clear(body[0], under, *skin, 0.009 + 0.011 * t, 0.03 + 0.03 * t)
    body[1][torso] = hung(body[0][torso], body[1][torso], k)
    # The slits at the back are sewn shut: with the clothes under it left out, an open one shows right through.
    sides = body[2][:, [0, 1, 1, 2, 2, 0]].reshape(-1, 2)
    _, first, many = np.unique(np.sort(sides, 1), axis=0, return_index=True, return_counts=True)
    slit = np.array([i for i in np.unique(sides[first[many == 1]]) if torso[i] and was[i, 1] < waist + 0.1 * k and was[i, 2] < mid and np.abs(was[i, 0]) > 0.04 * k])
    for i in slit:
        j = slit[np.linalg.norm(was[slit] - was[i], axis=1) < 0.012 * k]
        body[0][j], body[1][j] = body[0][j].mean(0), body[1][j].mean(0)
    # Its buttons go where the cloth went, one more row of them lower down.
    for o in out:
        if o[5]: continue
        c = o[0].mean(0)
        near = np.argsort(np.linalg.norm(was - c, axis=1))[:4]
        o[0] = o[0] - c + body[0][near].mean(0) + (body[0][near] - body[0][near].mean(0)).max(0) * [0, 0, 1] + [0, 0, 0.002]
        o[1] = np.repeat(body[1][near[:1]], len(o[0]), 0)
    return [o[:5] for o in out]


def backpack(pts, k):
    """On the back, its straps over the shoulders and under the arms: [(at, tri, uv, shade, rigid)]."""
    back = pts[np.abs(pts[:, 0]) < 0.11 * k]
    at = lambda y: np.percentile(back[np.abs(back[:, 1] - y) < 0.02][:, 2], 2)
    top, low = 1.36 * k, 0.98 * k
    lean = np.arctan2(at(1.3 * k) - at(1.1 * k), 0.2 * k) * 0.7
    deep = min(at(y) for y in np.linspace(1.1 * k, 1.34 * k, 7))
    mid = np.array([0, (top + low) / 2, deep - 0.072 * k])
    turn = lambda dy, dz: mid + [0, dy * np.cos(lean) - dz * np.sin(lean), dy * np.sin(lean) + dz * np.cos(lean)]
    out = [(*pillow(mid, (0.145 * k, (top - low) / 2, 0.075 * k), -lean), 1.0, True)]
    out.append((*pillow(turn(-0.075 * k, -0.07 * k), (0.112 * k, 0.095 * k, 0.034 * k), -lean, across=18, up=10), 0.9, True))
    # The flap's edge and the pocket's zip.
    out.append((*pillow(turn(0.082 * k, -0.002), (0.1495 * k, 0.004 * k, 0.0795 * k), -lean, across=18, up=4), 0.5, True))
    out.append((*pillow(turn(-0.022 * k, -0.071 * k), (0.113 * k, 0.003 * k, 0.036 * k), -lean, across=14, up=4), 0.4, True))
    q = np.linspace(0, np.pi, 9)
    out.append((*tube([turn((top - low) / 2 - 0.006 + np.sin(a) * 0.035 * k, 0.03 * k) + [np.cos(a) * 0.035 * k, 0, 0] for a in q], 0.006 * k, [0.0, 0.0, 1.0]), 0.7, True))
    for s in (1, -1):
        x0 = 0.098 * k
        cut = pts[(np.abs(pts[:, 0] * s - x0) < 0.014) & (pts[:, 1] > 1.0 * k)]
        c = np.array([1.24 * k, np.median(cut[:, 2])])
        turnof, r = np.arctan2(cut[:, 0] * 0 + cut[:, 2] - c[1], cut[:, 1] - c[0]), np.hypot(cut[:, 1] - c[0], cut[:, 2] - c[1])
        line = []
        for a in np.linspace(-0.75, 1.72, 15):
            hit = r[np.abs(turnof - a) < 0.09]
            far = (np.percentile(hit, 96) if len(hit) else 0.12 * k) + 0.005
            line.append([s * x0, c[0] + np.cos(a) * far, c[1] + np.sin(a) * far])
        # From the front round the side, under the arm, to the bag's foot.
        y1, z1 = line[-1][1], line[-1][2]
        for t in np.linspace(0.14, 1, 9):
            y = y1 + (1.03 * k - y1) * t
            ring = pts[np.abs(pts[:, 1] - y) < 0.013]
            zc = np.median(ring[:, 2])
            a0 = np.arctan2(x0, z1 - zc)
            a = a0 + (np.pi - 0.62 - a0) * t
            hit = np.hypot(ring[:, 0], ring[:, 2] - zc)[np.abs(np.arctan2(ring[:, 0] * s, ring[:, 2] - zc) - a) < 0.1]
            far = (np.percentile(hit, 96) if len(hit) else 0.13 * k) + 0.005
            line.append([s * np.sin(a) * far, y, zc + np.cos(a) * far])
        line = np.array(line)
        for _ in range(3): line[1:-1] = (line[1:-1] * 2 + line[:-2] + line[2:]) / 4
        along = unit(np.gradient(line, axis=0))
        outward = unit(line - np.stack([s * np.interp(np.arange(len(line)), [14, 20], [x0, 0.02]), np.interp(np.arange(len(line)), [14, 15], [1.24 * k, 0]) + (np.arange(len(line)) > 14) * line[:, 1], np.full(len(line), c[1])], 1))
        across = unit(np.cross(along, outward))
        outward = np.cross(across, along)
        half = np.interp(np.arange(len(line)), [0, 14, 17, 23], [0.024, 0.024, 0.012, 0.011])[:, None] * k
        thick = np.interp(np.arange(len(line)), [0, 14, 17, 23], [0.009, 0.009, 0.003, 0.003])[:, None] * k
        rows = np.stack([line - across * half, line - across * half * 0.8 + outward * thick, line + across * half * 0.8 + outward * thick, line + across * half], 1)
        out.append((*grid(rows), 0.78, False))
    return out


# ---------- how a bone lies in the shape as it was made
def turned(axis, down):
    y = -down
    return np.stack([axis, y, np.cross(axis, y)], 1)


def swing(a, b):
    v, c = np.cross(a, b), float(a @ b)
    K = np.array([[0, -v[2], v[1]], [v[2], 0, -v[0]], [-v[1], v[0], 0]])
    return np.eye(3) + K + K @ K / (1 + c)


def bones_of(J):
    at, way = {}, {}
    put = lambda b, p, r=np.eye(3): (at.__setitem__(b, np.array(p, float)), way.__setitem__(b, r))
    put('root', [0, 0, 0])
    hip = (J['upperleg01.L'] + J['upperleg01.R']) / 2
    put('pelvis', [0, hip[1] + 0.035, J['spine05'][2]])
    put('spine', [0, J['spine04'][1], J['spine04'][2]])
    put('chest', [0, (J['spine03'][1] + J['spine02'][1]) / 2, J['spine03'][2]])
    put('head', J['head'])
    eyes = (J['eye.L'] + J['eye.R']) / 2
    put('lids', [0, eyes[1], eyes[2]])
    put('jaw', J['jaw'])
    for s in 'LR':
        a, b, c = J['upperleg01.' + s], J['lowerleg01.' + s], J['foot.' + s]
        d = unit(c - a)
        bend = unit(np.array([0, 0, 1.0]) - d * d[2])
        axis = unit(-np.cross(d, bend))
        for bone, p, q in [('thigh', a, b), ('shin', b, c)]:
            down = unit(q - p)
            put(bone + s, p, turned(unit(axis - down * (axis @ down)), down))
        put('foot' + s, c)
        put('yoke' + s, J['clavicle.' + s])
        a, b, c, d2 = J['upperarm01.' + s], J['lowerarm01.' + s], J['wrist.' + s], J['finger3-1.' + s]
        d = unit(c - a)
        bend = b - a - d * ((b - a) @ d)
        axis = unit(np.cross(d, unit(bend)))
        for bone, p, q in [('upper', a, b), ('fore', b, c)]:
            down = unit(q - p)
            put(bone + s, p, turned(unit(axis - down * (axis @ down)), down))
        fore, hand = unit(c - b), unit(d2 - c)
        put('hand' + s, c, swing(fore, hand) @ way['fore' + s])
        k1 = np.mean([J[f'finger{f}-1.{s}'] for f in '2345'], 0)
        k2 = np.mean([J[f'finger{f}-2.{s}'] for f in '2345'], 0)
        # The knuckles' own line, from the first finger to the last.
        side = unit(J['finger5-1.' + s] - J['finger2-1.' + s])
        for bone, p, q in [('grip', k1, k2), ('curl', k2, np.mean([J[f'finger{f}-3.{s}'] for f in '2345'], 0))]:
            down = unit(q - p)
            put(bone + s, p, turned(unit(side - down * (side @ down)), down))
    return at, way


# ---------- the pictures: layers of 512
LAYERS, LAYER = [], {}
def layer(name, make):
    if name not in LAYER:
        LAYER[name] = len(LAYERS)
        LAYERS.append((name, make()))
    return LAYER[name]


picture = lambda f, mode='RGB': Image.open(ROOT + 'textures/' + f).convert(mode)
# The face takes most of its picture: how far across and down MakeHuman's own a place goes to in ours.
FACE_X, FACE_Y = ([0.62, 0.76, 0.995], [0, 0.17, 1]), ([0.17, 0.36, 0.67, 0.87], [0, 0.13, 0.87, 1])
warp = lambda v, k: np.interp(v, k[0], k[1])


def take(img, xs, ys):
    a = np.asarray(img, float)
    h, w = a.shape[:2]
    x, y = np.clip(xs * w - 0.5, 0, w - 1.001), np.clip(ys * h - 0.5, 0, h - 1.001)
    i, j = y.astype(int), x.astype(int)
    fy, fx = (y - i)[:, None, None], (x - j)[None, :, None]
    g = lambda q, r: a[np.ix_(q, r)]
    return g(i, j) * (1 - fy) * (1 - fx) + g(i + 1, j) * fy * (1 - fx) + g(i, j + 1) * (1 - fy) * fx + g(i + 1, j + 1) * fy * fx


def face_picture(skin):
    img = picture(f'skin_{skin}.jpg').filter(ImageFilter.GaussianBlur(1.0))
    t = (np.arange(512) + 0.5) / 512
    a = take(img, np.interp(t, FACE_X[1], FACE_X[0]), np.interp(t, FACE_Y[1], FACE_Y[0]))
    # A shaved head is painted on it, lower on the brow than most hair starts: skin all over instead (scalp() darkens what hair covers).
    x, y = np.meshgrid(t, t)
    brow = np.median(a[(x > 0.27) & (x < 0.34) & (y > 0.42) & (y < 0.58)], 0)
    here = (x < 0.34) | (x < 0.5) & ((y > 0.17) & (y < 0.31) | (y > 0.69) & (y < 0.83))
    dark = np.clip((0.95 - a.mean(2) / brow.mean()) / 0.08, 0, 1) * here
    mask = np.asarray(Image.fromarray((dark * 255).astype('u1')).filter(ImageFilter.MaxFilter(9)).filter(ImageFilter.GaussianBlur(7)), float)[..., None] / 255
    fine = a - np.asarray(Image.fromarray(a.clip(0, 255).astype('u1')).filter(ImageFilter.GaussianBlur(6)), float)
    return a * (1 - mask) + (brow + fine * 0.35) * mask


def limb_picture(skin):
    img = picture(f'skin_{skin}.jpg').filter(ImageFilter.GaussianBlur(1.6))
    a = np.asarray(img, float).copy()
    plain = np.median(a[int(0.13 * 2048):int(0.2 * 2048), int(0.02 * 2048):int(0.15 * 2048)].reshape(-1, 3), 0)
    soft = np.asarray(img.filter(ImageFilter.GaussianBlur(70)), float)
    # Only the neck, arms, hands and legs are ever seen: the trunk is plain.
    mask = Image.new('L', (2048, 2048), 255)
    d = ImageDraw.Draw(mask)
    for box in [(0.2, 0, 0.56, 0.1), (0, 0.1, 0.2, 0.26), (0.55, 0.1, 0.765, 0.26), (0.1, 0.56, 0.3, 0.88), (0.47, 0.56, 0.66, 0.88), (0.35, 0.79, 0.77, 1), (0, 0.82, 0.37, 1)]:
        d.rectangle([box[0] * 2048, box[1] * 2048, box[2] * 2048, box[3] * 2048], fill=0)
    m = np.asarray(mask.filter(ImageFilter.GaussianBlur(26)), float)[..., None] / 255
    a = a * (1 - m) + (soft * 0.3 + plain * 0.7) * m
    return np.asarray(Image.fromarray(a.clip(0, 255).astype('u1')).crop((0, 0, int(2048 * 0.77), 2048)).resize((512, 512), Image.LANCZOS), float)


# Where MakeHuman's own mark is on a shirt: the cloth beside it goes over it.
MARKS = {'male_casualsuit04': [(0.47, 0.09, 0.64, 0.25, 0.19)], 'male_casualsuit02': [(0.47, 0.09, 0.64, 0.25, 0.19)], 'female_casualsuit01': [(0.69, 0.13, 0.9, 0.32, -0.21)], 'female_casualsuit02': [(0.69, 0.13, 0.9, 0.32, -0.21)], 'male_casualsuit06': [(0.18, 0.07, 0.34, 0.16, 0), (0.4, 0.07, 0.8, 0.22, 0)]}


def cloth_picture(name):
    img = picture(f'outfit_{name}_dye.jpg', 'L')
    n = img.size[0]
    a = np.asarray(img, float).copy()
    for x0, y0, x1, y1, over in MARKS.get(name, []):
        box = [int(v * n) for v in (x0, y0, x1, y1)]
        spot = a[box[1]:box[3], box[0]:box[2]]
        level = np.median(spot)
        ok = np.abs(spot - level) < 14
        R = np.random.default_rng(3)
        grainy = level + R.normal(0, 3.5, spot.shape)
        fill = np.asarray(Image.fromarray(np.where(ok, spot, grainy).clip(0, 255).astype('u1')).filter(ImageFilter.GaussianBlur(1.2)), float)
        soft = np.asarray(Image.fromarray((~ok * 255).astype('u1')).filter(ImageFilter.MaxFilter(9)).filter(ImageFilter.GaussianBlur(3)), float) / 255
        a[box[1]:box[3], box[0]:box[2]] = spot * (1 - soft) + fill * soft
    try:
        bump = np.asarray(picture(f'outfit_{name}_normal.jpg').resize((n, n)), float) / 127.5 - 1
        a *= (1 + 0.55 * bump[..., 1] + 0.12 * bump[..., 0]).clip(0.45, 1.25)
    except FileNotFoundError: pass
    a = np.asarray(Image.fromarray(a.clip(0, 255).astype('u1')).resize((512, 512), Image.LANCZOS), float)
    return a


def hair_picture(name):
    img = Image.open(ROOT + f'textures/hair_{name}_dye.png').convert('RGBA')
    a = np.asarray(img, float)
    shade, veil = a[..., 0].copy(), a[..., 3]
    # Under what can't be seen the colour goes on, or edges turn white when they are drawn small.
    w = (veil > 40).astype(float)
    def b(v, r):
        for axis in (0, 1):
            c = np.cumsum(np.concatenate([np.zeros_like(v.take([0], axis)), v], axis), axis)
            n = v.shape[axis]
            i = np.arange(n)
            v = (c.take(np.minimum(n, i + r + 1), axis) - c.take(np.maximum(0, i - r), axis)) / (2 * r + 1)
        return v
    for r in (3, 9, 31):
        far = b(shade * w, r) / np.maximum(1e-3, b(w, r))
        some = (w < 0.5) & (b(w, r) > 0.002)
        shade[some], w[some] = far[some], 1
    small = lambda v: np.asarray(Image.fromarray(v.clip(0, 255).astype('u1')).resize((512, 512), Image.LANCZOS), float)
    return small(shade), small(veil)


# Small things share a layer: [left, top, size] of each.
BITS = {}
def bits_picture():
    shade, veil = np.full((512, 512, 3), 200.0), np.full((512, 512), 255.0)
    put = [(f'eye:{c}', picture(f'eyes_{c}.png'), None, 192) for c in ('brown', 'darkbrown', 'blue', 'green')]
    x = y = 0
    for key, img, _, size in put:
        BITS[key] = (x, y, size)
        shade[y:y + size, x:x + size] = np.asarray(img.resize((size, size), Image.LANCZOS), float)
        x += size
        if x + size > 400: x, y = 0, y + size
    spots = [(400, 0), (400, 112), (400, 224), (400, 336)]
    for (x, y), key in zip(spots, ['eyebrows_eyebrow001', 'eyebrows_eyebrow006', 'eyebrows_eyebrow011', 'eyelashes_eyelashes02']):
        a = np.asarray(Image.open(ROOT + f'textures/{key}.png').convert('RGBA').resize((112, 112), Image.LANCZOS), float)
        BITS[key] = (x, y, 112)
        shade[y:y + 112, x:x + 112] = 200
        veil[y:y + 112, x:x + 112] = a[..., 3]
    BITS['plain'] = (8, 400, 96)
    return shade, veil


def beard_picture():
    """Four tiles of strands hanging down, each thinner than the one under it: a beard is four skins one over the other."""
    shade, veil = np.zeros((512, 512)), np.zeros((512, 512))
    R = np.random.default_rng(11)
    for j, full in enumerate((0.8, 0.62, 0.45, 0.28)):
        a = R.random((256, 256))
        for _ in range(2): a = (a + np.roll(a, 1, 1)) / 2
        b = np.zeros_like(a)
        for q in range(-9, 10): b += np.roll(np.roll(a, q, 0), int(round(q * 0.22 * np.sin(j * 2.1 + 1))), 1)
        rank = b.ravel().argsort().argsort().reshape(b.shape) / b.size
        box = np.s_[j // 2 * 256:j // 2 * 256 + 256, j % 2 * 256:j % 2 * 256 + 256]
        veil[box] = np.clip((rank - (1 - full)) / 0.16 + 0.5, 0, 1) * 255
        shade[box] = 176 + 62 * rank + 6 * j
    return shade, veil


# ---------- the people
PALE, EAST, DARK = {'caucasian': 1}, {'asian': 1}, {'african': 1}
MIX = lambda **k: k
CAST = {
    # name: (body, skin, hair, eyes, brow, clothes, shoes)
    'ana': (dict(man=0, age=0.52, race=PALE, weight=0.42, muscle=0.55, height=0.5, bust=0.45), 'young_caucasian_female', 'ponytail01', 'green', 1, 'female_casualsuit01', 'shoes02'),
    'mei': (dict(man=0, age=0.5, race=EAST, weight=0.38, muscle=0.5, height=0.42, bust=0.35), 'young_asian_female', 'toigo_blunt_bob', 'darkbrown', 1, 'female_casualsuit02', 'shoes02'),
    'ada': (dict(man=0, age=0.53, race=DARK, weight=0.5, muscle=0.55, height=0.52, bust=0.5), 'young_african_female', 'afro01', 'darkbrown', 1, 'female_casualsuit01', 'shoes05'),
    'jo': (dict(man=0, age=0.68, race=PALE, weight=0.66, muscle=0.45, height=0.46, bust=0.6), 'middleage_caucasian_female', 'braid01', 'blue', 6, 'male_casualsuit03', 'shoes05'),
    'rosa': (dict(man=0, age=0.56, race=MIX(caucasian=0.6, african=0.4), weight=0.55, muscle=0.5, height=0.48, bust=0.55), 'young_caucasian_female2', 'long01', 'brown', 1, 'male_casualsuit02', 'shoes02'),
    'lin': (dict(man=0, age=0.7, race=MIX(asian=0.8, caucasian=0.2), weight=0.5, muscle=0.4, height=0.36, bust=0.4), 'middleage_asian_female', 'short04', 'brown', 6, 'female_elegantsuit01', 'shoes03'),
    'tom': (dict(man=1, age=0.53, race=PALE, weight=0.48, muscle=0.62, height=0.55), 'young_caucasian_male', 'short02', 'blue', 6, 'male_casualsuit04', 'shoes05'),
    'ken': (dict(man=1, age=0.52, race=EAST, weight=0.42, muscle=0.55, height=0.48), 'young_asian_male', 'short01', 'darkbrown', 11, 'male_casualsuit05', 'shoes02'),
    'kofi': (dict(man=1, age=0.54, race=DARK, weight=0.5, muscle=0.72, height=0.6), 'young_african_male', 'short04', 'darkbrown', 11, 'male_casualsuit04', 'shoes05'),
    'bill': (dict(man=1, age=0.74, race=PALE, weight=0.74, muscle=0.5, height=0.5), 'middleage_caucasian_male', 'short04', 'blue', 6, 'male_casualsuit03', 'shoes01'),
    'omar': (dict(man=1, age=0.6, race=MIX(caucasian=0.7, african=0.3), weight=0.56, muscle=0.6, height=0.52), 'young_caucasian_male2', 'short01', 'brown', 11, 'male_casualsuit02', 'shoes01'),
    'eli': (dict(man=1, age=0.66, race=DARK, weight=0.62, muscle=0.55, height=0.5), 'middleage_african_male', 'afro01', 'darkbrown', 11, 'male_casualsuit03', 'shoes05'),
    'staff1': (dict(man=0, age=0.52, race=MIX(asian=0.5, caucasian=0.5), weight=0.46, muscle=0.55, height=0.48, bust=0.4), 'young_asian_female', 'ponytail01', 'brown', 1, 'female_casualsuit01', 'shoes02', 'staff'),
    'staff2': (dict(man=1, age=0.53, race=MIX(caucasian=0.75, asian=0.25), weight=0.48, muscle=0.6, height=0.54), 'young_caucasian_male', 'short02', 'brown', 6, 'male_casualsuit04', 'shoes05', 'staff'),
    'staff3': (dict(man=1, age=0.58, race=DARK, weight=0.55, muscle=0.6, height=0.52), 'young_african_male', 'short04', 'darkbrown', 11, 'male_casualsuit04', 'shoes05', 'staff'),
    'staff4': (dict(man=0, age=0.6, race=PALE, weight=0.55, muscle=0.5, height=0.46, bust=0.5), 'young_caucasian_female2', 'short04', 'blue', 1, 'female_casualsuit01', 'shoes02', 'staff'),
}
TALL = dict(ana=1.68, mei=1.62, ada=1.69, jo=1.65, rosa=1.66, lin=1.59, tom=1.8, ken=1.74, kofi=1.83, bill=1.76, omar=1.77, eli=1.78, staff1=1.65, staff2=1.78, staff3=1.8, staff4=1.67)
# The colours each one's hair may be.
BLOND, BROWN, BLACK, RED, GREY = ['#b08a52', '#8a6236'], ['#4a2f1e', '#5e3c24', '#33211a'], ['#17120f', '#221a16'], ['#8a4322'], ['#8d8a86', '#5d5750']
HUES = dict(ana=BLOND + BROWN, mei=BLACK + BROWN[:1], ada=BLACK, jo=BROWN + GREY[1:] + RED, rosa=BROWN + BLACK, lin=BLACK + GREY, tom=BROWN + BLOND + RED, ken=BLACK, kofi=BLACK, bill=GREY + BROWN[:1], omar=BLACK + BROWN[2:], eli=BLACK + GREY[1:], staff1=BLACK + BROWN[:1], staff2=BROWN + BLOND, staff3=BLACK, staff4=BLOND + RED + BROWN[:1])
SKIRTS = {'female_elegantsuit01'}
JACKETS = {'male_casualsuit05'}  # a coat of its own: none goes over it
# Each man's beard, for when he has one: all of it or round the chin, and how long its hairs are.
BEARDS = dict(tom=('full', 0.004), ken=('chin', 0.004), kofi=('full', 0.003), bill=('full', 0.008), omar=('full', 0.006), eli=('full', 0.004), staff2=('full', 0.003), staff3=('chin', 0.004))
# What a person's shape comes in: what is always drawn, what a coat hides, and what only some wear.
GROUPS = ['base', 'under', 'coat', 'pack', 'glasses', 'beard']
# What can be told apart in a face, and by how much at most.
FEATURES = [('nose/nose-scale-horiz-', 'incr', 'decr', 0.5), ('nose/nose-hump-', 'incr', 'decr', 0.5), ('nose/nose-point-', 'up', 'down', 0.45), ('nose/nose-volume-', 'incr', 'decr', 0.4), ('mouth/mouth-scale-horiz-', 'incr', 'decr', 0.4), ('mouth/mouth-lowerlip-volume-', 'incr', 'decr', 0.4), ('mouth/mouth-upperlip-volume-', 'incr', 'decr', 0.3), ('chin/chin-width-', 'incr', 'decr', 0.5), ('chin/chin-height-', 'incr', 'decr', 0.35), ('chin/chin-prominent-', 'incr', 'decr', 0.4), ('head/head-scale-horiz-', 'incr', 'decr', 0.3), ('head/head-scale-vert-', 'incr', 'decr', 0.25), ('head/head-fat-', 'incr', 'decr', 0.4), ('forehead/forehead-scale-vert-', 'incr', 'decr', 0.3)]
DYES = dict(none=0, top=1, legs=2, hair=3, shoes=4, apron=5, cap=6, skin=7, dark=8, brow=9, coat=10, pack=11, frame=12)
STUFF = dict(skin=0, cloth=1, hair=2, shoes=3, eyes=4, cap=5)


def face_of(name, man):
    R = np.random.default_rng(zlib.crc32(name.encode()))
    out = {}
    for start, more, less, most in FEATURES:
        v = R.uniform(-1, 1) * most
        out[start + (more if v > 0 else less)] = abs(v)
    race = 'caucasian'
    for side in ('left', 'right'): out[f'expression/units/{race}/mouth-{side}-corner-puller'] = 0.5
    for side in ('left', 'right'): out[f'expression/units/{race}/eye-{side}-opened-up'] = 0.35
    out[f'expression/units/{race}/mouth-corner-puller'] = 0.55
    return {k: v for k, v in out.items() if k in SHAPES['targets']}


def simplify(parts):
    """Fewer points where the shape is plain: [(at, normal, uv, tri, keep)] through meshoptimizer."""
    with tempfile.TemporaryDirectory() as t:
        head, blob = [], b''
        for at, n, uv, tri, keep, slack in parts:
            head.append([len(at), len(tri), int(keep), slack])
            blob += np.hstack([at, n, uv]).astype('<f4').tobytes() + tri.astype('<u4').tobytes()
        open(t + '/in', 'wb').write(blob)
        json.dump(head, open(t + '/head', 'w'))
        subprocess.run(['node', HERE + '/simplify.mjs', NODE, t], check=True)
        b, at, out = np.frombuffer(open(t + '/out', 'rb').read(), '<u4'), 0, []
        for p in parts:
            n = int(b[at])
            out.append(b[at + 1:at + 1 + n].reshape(-1, 3).astype(int))
            at += 1 + n
        return out


def build(name):
    look, skin, hair, eyes, brow, suit, shoes, *role = CAST[name]
    staff = bool(role)
    flesh = body(**look, face=face_of(name, look['man']))
    J = {b['name']: flesh[BASE['joints'][b['head']]].mean(0) for b in BASE['bones']}
    real = np.unique(B['faceVerts'].reshape(-1, 4)[B['faceVerts'].reshape(-1, 4).max(1) < 13380])
    parts, gone = [], np.zeros(len(flesh), bool)
    bits = layer('bits', bits_picture)

    def add(at, held, tri, uvi, uvs, lay, dye, stuff, keep, slack=0.02, box=None, shade=None, twist=None, group='base', rough=None):
        """Points told apart by where they are and where in the picture they are."""
        n = normals(at, tri) if twist is None else twist
        flat = tri.ravel() * 100000 + uvi.ravel()
        one, first, back = np.unique(flat, return_index=True, return_inverse=True)
        v, u = tri.ravel()[first], uvi.ravel()[first]
        uv = np.stack([uvs[u, 0], 1 - uvs[u, 1]], 1)
        if box: uv = (np.array(box[:2]) + 0.5 + uv.clip(0, 1) * (box[2] - 1)) / 512
        d = dye[v] if isinstance(dye, np.ndarray) else np.full(len(v), DYES[dye])
        parts.append(dict(at=at[v], n=n[v], uv=uv, held=held[v], tri=back.reshape(-1, 3), layer=np.full(len(v), lay) if np.isscalar(lay) else lay[v], dye=d, stuff=np.full(len(v), STUFF[stuff]), shade=np.ones(len(v)) if shade is None else shade[v], keep=keep, slack=slack, group=group, rough=np.zeros(len(v)) if rough is None else rough[v]))

    foot = worn('shoes_' + shoes, flesh)[0][:, 1].min()
    M = lambda p: (p - [0, foot, 0]) * size
    size = TALL[name] / (flesh[real, 1].max() - foot)
    tall = TALL[name]

    # Clothes and shoes, and the body hidden under them.
    dressed = []
    for kind, item in [('outfit', suit), ('shoes', shoes)]:
        at, held, tri, uvi, uvs, hides = worn(f'{kind}_{item}', flesh)
        gone[hides] = True
        if kind == 'outfit':
            of = pieces_of(tri, len(at))
            mean = {p: at[of == p, 1].mean() for p in np.unique(of)}
            waist = J['spine05'][1]
            dye = np.array([DYES['legs'] if mean[p] < waist else DYES['top'] for p in of])
            if item in SKIRTS:
                legs = dye == DYES['legs']
                held[legs] = hung(M(at[legs]), held[legs], tall / 1.73)
                # Nor do legs show through it.
                hem = M(at[legs])[:, 1].min() + 0.045
                y = M(flesh)[:, 1]
                gone |= (y > hem) & (HELD[:, [BONES.index(b) for b in ('thighL', 'thighR', 'pelvis')]].sum(1) > 0.5)
            add(at, held, tri, uvi, uvs, layer('cloth:' + item, lambda: cloth_picture(item)), dye, 'cloth', 1500)
        else:
            # A boot stops just inside the trouser leg, or it comes through it.
            legs, p = M(dressed[0][0][dye == DYES['legs']]), M(at)
            hem = np.array([legs[np.hypot(legs[:, 0] - q[0], legs[:, 2] - q[2]) < 0.035][:, 1].min(initial=9) for q in p])
            keep = ~(p[:, 1] > hem + 0.02)[tri].all(1)
            tri, uvi = tri[keep], uvi[keep]
            add(at, held, tri, uvi, uvs, layer('shoes:' + item, lambda: np.asarray(picture(f'outfit_{item}.jpg', 'L').resize((512, 512), Image.LANCZOS), float) * 1.0), 'shoes', 'shoes', 420)
        dressed.append((at, tri))

    # The body itself: the face from one picture, arms, hands and legs from another.
    quads, quv = B['faceVerts'].reshape(-1, 4), B['faceUVs'].reshape(-1, 4)
    ok = (quads.max(1) < 13380) & ~gone[quads].all(1)
    uvs = B['uvs'].reshape(-1, 2)
    mid = uvs[quv].mean(1)
    face = (mid[:, 0] > 0.632) & (1 - mid[:, 1] > 0.17) & (1 - mid[:, 1] < 0.86)
    # Not the inside of the mouth, nor what the eyes hide.
    inner = (mid[:, 0] < 0.16) & (1 - mid[:, 1] > 0.35) & (1 - mid[:, 1] < 0.47) | (mid[:, 0] > 0.75) & (1 - mid[:, 1] > 0.855) | (mid[:, 0] > 0.25) & (mid[:, 0] < 0.44) & (1 - mid[:, 1] > 0.63) & (1 - mid[:, 1] < 0.8)
    halves = lambda q: np.concatenate([q[:, [0, 1, 2]], q[:, [0, 2, 3]]])
    whole = normals(flesh, halves(quads[quads.max(1) < 13380]))
    # Skin that lies right under cloth or hair goes in a little, or it comes through when they move.
    show = np.unique(quads[ok])
    locks = worn('hair_' + hair, flesh)
    strands = M(cloud([(locks[0], locks[2])], 14000))
    roots, under = scalp(M(flesh), strands, tall)
    high = show[M(flesh[show])[:, 1] > tall - 0.1]
    under[high] = np.maximum(under[high], 0.75 * covered(M(flesh[high]), whole[high], strands, 0.008))
    under[show] = np.maximum(under[show], 0.6 * covered(M(flesh[show]), whole[show], M(dressed[0][0])))
    skin_at = flesh - whole * (under * 0.012 / size)[:, None]
    rough = np.zeros(len(flesh))
    face_at = {k: M(v) for k, v in J.items()}
    head = M(flesh[:13380])
    side = head[(head[:, 1] > tall - 0.2) & (head[:, 0] > 0)]
    ear, k = side[np.argmax(side[:, 0])], tall / 1.73
    if name in BEARDS: rough[:13380] = beard(head, face_at, ear, k, BEARDS[name][0])
    for here, key, make, fit, keep in [(face & ok & ~inner, 'face', face_picture, lambda u: np.stack([warp(u[:, 0], FACE_X), 1 - warp(1 - u[:, 1], FACE_Y)], 1), 2300), (~face & ok & ~inner, 'limbs', limb_picture, lambda u: np.stack([u[:, 0] / 0.77, u[:, 1]], 1), 1300)]:
        add(skin_at, HELD, halves(quads[here]), halves(quv[here]), fit(uvs), layer(f'{key}:{skin}', lambda: make(skin)), 'skin', 'skin', keep, 0.01, twist=whole, shade=roots, rough=rough)

    at, held, tri, uvi, uvs, _ = worn('eyes_low-poly', flesh)
    add(at, np.eye(len(BONES))[np.full(len(at), BONES.index('head'))], tri, uvi, uvs, bits, 'none', 'eyes', 0, box=BITS['eye:' + eyes])
    at, held, tri, uvi, uvs, _ = worn(f'eyebrows_eyebrow{brow:03d}', flesh)
    add(at, held, tri, uvi, uvs, bits, 'brow', 'hair', 0, box=BITS[f'eyebrows_eyebrow{brow:03d}'], twist=np.tile([0, 0.35, 0.94], (len(at), 1)))
    at, held, tri, uvi, uvs, _ = worn('eyelashes_eyelashes02', flesh)
    add(at, held, tri, uvi, uvs, bits, 'dark', 'hair', 0, box=BITS['eyelashes_eyelashes02'], twist=np.tile([0, 0.35, 0.94], (len(at), 1)))

    # What only some wear.
    rest = lambda p: p / size + [0, foot, 0]
    if name in BEARDS:
        tri = halves(quads[ok & ~inner])
        tri = tri[rough[tri].max(1) > 0.04]
        turn = np.arctan2(head[:, 0], head[:, 2] - ear[2])
        spots = np.stack([turn / 4.4 + 0.5, 1 - (ear[1] + 0.02 - head[:, 1]) / 0.19], 1).clip(0.002, 0.998)
        for j in range(4):
            out = np.zeros((len(flesh), 1))
            out[:13380, 0] = -0.0007 + rough[:13380] * (0.0016 + BEARDS[name][1] * (j + 1) / 4)
            drop = np.zeros((len(flesh), 3))
            drop[:, 1] = -out[:, 0] * 0.35 * (j / 3)
            used, back = np.unique(tri, return_inverse=True)
            add(rest(M(skin_at) + whole * out + drop)[used], HELD[used], back.reshape(-1, 3), back.reshape(-1, 3), spots[used], layer('beard', beard_picture), 'hair', 'hair', 420, 0.03, box=(j % 2 * 256, j // 2 * 256, 256), twist=whole[used], group='beard')
    skins = M(cloud([(flesh, halves(quads[ok & ~inner]))], 90000, 6))
    one_hot = lambda bone, n: np.eye(len(BONES))[np.full(n, BONES.index(bone))]
    for at, tri, uv, shade in glasses(skins[skins[:, 1] > tall - 0.22], face_at['eye.L'], ear, k):
        add(rest(at), one_hot('head', len(at)), tri, tri, uv, bits, 'frame', 'shoes', 0, box=BITS['plain'], shade=np.full(len(at), shade), group='glasses')
    if not staff:
        beneath = M(cloud([dressed[0], (flesh, halves(quads[ok]))], 36000, 7))
        jacket = 'toigo_' + ('male' if look['man'] > 0.5 else 'female') + '_double-breasted_suit'
        made = coat(jacket, flesh, M, beneath, (head, whole[:13380]), k)
        for at, held, tri, uvi, uvs in made if suit not in JACKETS else []:
            add(rest(at), held, tri, uvi, uvs, layer('cloth:coat', lambda: cloth_picture('toigo_male_double-breasted_suit')), 'coat', 'cloth', 1700 if len(tri) > 1000 else 48, 0.03, group='coat')
        src, src_held = M(dressed[0][0]), worn('outfit_' + suit, flesh)[1]
        arms = [BONES.index(b + s) for b in ('upper', 'fore', 'hand') for s in 'LR']
        pts = M(cloud([dressed[0]], 90000, 8, src_held[:, arms].sum(1) < 0.45))
        for at, tri, uv, shade, rigid in backpack(pts, k):
            held = one_hot('chest', len(at))
            if not rigid:
                d = np.linalg.norm(at[:, None] - src[None], axis=2)
                pick = np.argsort(d, 1)[:, :6]
                w = 1 / (np.take_along_axis(d, pick, 1) + 0.01)
                held = (src_held[pick] * w[..., None]).sum(1) / w.sum(1)[:, None]
                for s in 'LR':
                    for b in ('upper', 'fore'): held[:, BONES.index('yoke' + s)] += held[:, BONES.index(b + s)]; held[:, BONES.index(b + s)] = 0
            add(rest(at), held, tri, tri, uv, bits, 'pack', 'cloth', 0, box=BITS['plain'], shade=np.full(len(at), shade), group='pack')
        # What the coat hides isn't drawn with it, but for a hand's breadth inside its edges.
        shell = max(made, key=lambda o: len(o[2]))
        lines = np.sort(np.concatenate([shell[2][:, [0, 1]], shell[2][:, [1, 2]], shell[2][:, [2, 0]]]), 1)
        _, first, many = np.unique(lines[:, 0] * 100000 + lines[:, 1], return_index=True, return_counts=True)
        rim = shell[0][np.unique(lines[first[many == 1]])]
        over = cloud([(shell[0], shell[2])], 15000, 9)

    # Staff: a cap over the skull and an apron over the clothes.
    tuck = None
    if staff:
        k = tall / 1.73
        skull = M(flesh[real])
        skull = skull[(skull[:, 1] > tall - 0.17 * k)]
        made, tuck = cap(skull, k)
        for at, tri, uv, shade in made:
            add(at / size + [0, foot, 0], np.eye(len(BONES))[np.full(len(at), BONES.index('head'))], tri, tri, uv * 4, bits, 'cap', 'cap', 0, box=BITS['plain'], shade=np.full(len(at), shade))
        pts = M(cloud([dressed[0], (flesh, halves(quads[ok]))]))
        near = cloud([dressed[0]], 40000, 5)
        for at, tri, uv, shade in apron(pts, {'neck': M(J['neck01'])}, tall):
            # It moves as the cloth nearest to it does, and hangs over both legs below the waist.
            src, _ = dressed[0]
            sh = worn('outfit_' + suit, flesh)[1]
            d = np.linalg.norm(at[:, None] - M(src)[None], axis=2)
            pick = np.argsort(d, 1)[:, :6]
            w = 1 / (np.take_along_axis(d, pick, 1) + 0.01)
            held = (sh[pick] * w[..., None]).sum(1) / w.sum(1)[:, None]
            for b in ('yokeL', 'yokeR', 'upperL', 'upperR', 'foreL', 'foreR'): held[:, BONES.index('chest')] += held[:, BONES.index(b)]; held[:, BONES.index(b)] = 0
            add(at / size + [0, foot, 0], hung(at, held, k), tri, tri, uv * 4, bits, 'apron', 'cloth', 0, box=BITS['plain'], shade=np.full(len(at), shade))

    at, held, tri, uvi, uvs, _ = worn('hair_' + hair, flesh)
    if tuck:
        p, off = tuck(M(at), held)
        at = p / size + [0, foot, 0]
        keep = ~off[tri].all(1)
        tri, uvi = tri[keep], uvi[keep]
    # Hair shades as the head does, not card by card.
    mid = np.array([0, J['head'][1] + 0.7, J['head'][2] + 0.1])
    n = unit(unit(at - mid) * 0.75 + normals(at, tri) * np.sign((normals(at, tri) * (at - mid)).sum(1, keepdims=True)) * 0.45)
    add(at, held, tri, uvi, uvs, layer('hair:' + hair, lambda: hair_picture(hair)), 'hair', 'hair', 1500 if len(tri) > 3400 else 0, 0.02, twist=n)

    for p in parts:
        p['at'] = M(p['at'])
        p['hid'] = np.zeros(len(p['at']), bool)
        if not staff and suit not in JACKETS and p['group'] == 'base' and p['stuff'][0] in (STUFF['cloth'], STUFF['skin']):
            far = np.concatenate([np.linalg.norm(p['at'][i:i + 500, None].astype('f4') - rim[None].astype('f4'), axis=2).min(1) for i in range(0, len(p['at']), 500)])
            arms = p['held'][:, [BONES.index(b + s) for b in ('upper', 'fore', 'hand') for s in 'LR']].sum(1)
            skirt = (p['at'][:, 1] < 1.12 * k) & (p['at'][:, 1] > 0.73 * k) & (arms < 0.3)
            p['hid'] = skirt | (covered(p['at'], p['n'], over, 0.02, 0.07) == 1) & (far > np.where(p['at'][:, 1] < 1.12 * k, 0.012, 0.075))
    done = simplify([(p['at'], p['n'], p['uv'], p['tri'], p['keep'], p['slack']) for p in parts])
    out = {k: [] for k in ('at', 'n', 'uv', 'held', 'layer', 'dye', 'stuff', 'shade', 'rough', 'tri')}
    count, kinds = 0, []
    for p, tri in zip(parts, done):
        used, back = np.unique(tri, return_inverse=True)
        for k in ('at', 'n', 'uv', 'held', 'layer', 'dye', 'stuff', 'shade', 'rough'): out[k].append(p[k][used])
        kinds.append(np.where(p['hid'][tri].all(1), GROUPS.index('under'), GROUPS.index(p['group'])))
        out['tri'].append(back.reshape(-1, 3) + count)
        count += len(used)
    out = {k: np.concatenate(v) for k, v in out.items()}
    # Each kind's faces together, so a person is drawn with just those they wear.
    kinds = np.concatenate(kinds)
    out['tri'] = out['tri'][np.argsort(kinds, kind='stable')]
    many = np.bincount(kinds, minlength=len(GROUPS))
    groups = {g: [int(many[:i].sum()), int(many[i])] for i, g in enumerate(GROUPS) if many[i]}
    at, way = bones_of({k: M(v) for k, v in J.items()})
    print(name, 'tall', round(tall, 3), 'points', count, 'faces', len(out['tri']), {k: round(float(np.linalg.norm(at[a] - at[b])), 3) for k, a, b in [('thigh', 'thighL', 'shinL'), ('shin', 'shinL', 'footL'), ('upper', 'upperL', 'foreL'), ('fore', 'foreL', 'handL')]}, groups)
    return dict(name=name, woman=look['man'] < 0.5, staff=staff, tall=round(tall, 4), groups=groups, at={b: at[b].round(5).tolist() for b in BONES}, way={b: way[b].round(6).ravel().tolist() for b in BONES}), out


def hung(at, held, k):
    """Cloth that hangs over both legs: from the hips down it goes with the knees."""
    low = np.clip((0.96 * k - at[:, 1]) / (0.3 * k), 0, 1) * 0.85
    left = np.clip(0.5 + at[:, 0] / 0.16, 0, 1)
    hang = np.zeros_like(held)
    hang[:, BONES.index('pelvis')], hang[:, BONES.index('thighL')], hang[:, BONES.index('thighR')] = 1 - low, low * left, low * (1 - left)
    t = np.clip((1.02 * k - at[:, 1]) / (0.06 * k), 0, 1)[:, None]
    return held * (1 - t) + hang * t


def scalp(skin, hair, tall):
    """How dark the skin is: under hair as dark as its roots, so a parting isn't a bald spot."""
    out = np.ones(len(skin))
    here = np.flatnonzero(skin[:13380, 1] > tall - 0.16)  # what comes after isn't body
    p = skin[here]
    near = np.concatenate([(np.linalg.norm(p[i:i + 400, None].astype('f4') - hair[None].astype('f4'), axis=2) < 0.022).sum(1) for i in range(0, len(p), 400)])
    # Not the brow or the cheeks, where only a fringe or a lock hangs before them.
    front = np.clip((p[:, 2] - (p[:, 2].min() + p[:, 2].max()) / 2) / 0.05, 0, 1)
    up = np.clip((p[:, 1] - (tall - 0.12 + 0.1 * front)) / 0.018, 0, 1)
    dark = np.clip(near / 25, 0, 1) * up
    out[here] = 1 - 0.62 * dark
    deep = np.zeros(len(skin))
    deep[here] = dark
    return out, deep


def covered(skin, out, cloth, wide=0.025, most=0.03):
    """0 to 1: how surely a point of skin has cloth right over it."""
    found = np.zeros(len(skin))
    for i in range(0, len(skin), 500):
        high, side = seen_from(skin[i:i + 500], out[i:i + 500], cloth)
        found[i:i + 500] = ((high > -0.012) & (high < most) & (side < wide * wide)).sum(1)
    return np.clip(found / 4, 0, 1)


def octa(n):
    n = n / np.abs(n).sum(1, keepdims=True)
    low = n[:, 2] < 0
    xy = n[:, :2].copy()
    xy[low] = (1 - np.abs(n[low][:, 1::-1])) * np.where(n[low][:, :2] >= 0, 1, -1)
    return xy


def main():
    head, blob = [], b''
    for name in ONLY or CAST:
        info, o = build(name)
        n = len(o['at'])
        low, high = o['at'].min(0), o['at'].max(0)
        top = np.argsort(-o['held'], 1)[:, :4]
        w = np.take_along_axis(o['held'], top, 1)
        w = np.round(w / w.sum(1, keepdims=True) * 255)
        w[:, 0] += 255 - w.sum(1)
        cols = [((o['at'] - low) / (high - low) * 65535).round().astype('<u2'), (octa(o['n']) * 127).round().astype('i1'), (o['uv'].clip(0, 1) * 65535).round().astype('<u2'), top.astype('u1'), w.astype('u1'), np.stack([o['layer'], o['dye'], o['stuff'], (o['shade'] * 255).round()], 1).astype('u1'), (o['rough'] * 255).round().astype('u1'), o['tri'].astype('<u2')]
        assert n < 65536
        info.update(hues=HUES[name], points=n, faces=len(o['tri']), low=low.round(5).tolist(), size=(high - low).round(5).tolist(), start=len(blob))
        # Each kind of figure together, and even in length: it packs smaller.
        for c in cols:
            c = c.reshape(len(c), -1)
            for k in range(c.shape[1]):
                blob += c[:, k].tobytes()
            blob += b'\0' * (-len(blob) % 4)
        head.append(info)
    j = json.dumps(dict(bones=BONES, layers=[k for k, _ in LAYERS], people=head), separators=(',', ':')).encode()
    j += b' ' * (-(len(j) + 4) % 4)
    squeeze = zlib.compressobj(9, zlib.DEFLATED, -15)
    raw = struct.pack('<I', len(j)) + j + blob
    done = squeeze.compress(raw) + squeeze.flush()
    open(HERE + '/../people.bin', 'wb').write(done)
    # The pictures in rows of eight: colour in one, grey in another, and how much of each point there is in a third.
    colour, grey, veil = [], [], []
    where = []
    for key, pic in LAYERS:
        v = None
        if isinstance(pic, tuple): pic, v = pic
        kind = colour if pic.ndim == 3 else grey
        where.append([0 if pic.ndim == 3 else 1, len(kind), -1 if v is None else len(veil)])
        kind.append(pic)
        if v is not None: veil.append(v)
    def sheet(tiles, file, quality):
        rows = (len(tiles) + 7) // 8
        W = np.zeros((rows * 512, min(8, len(tiles)) * 512) + tiles[0].shape[2:])
        for i, t in enumerate(tiles): W[i // 8 * 512:i // 8 * 512 + 512, i % 8 * 512:i % 8 * 512 + 512] = t
        Image.fromarray(W.clip(0, 255).round().astype('u1')).convert('RGB').save(f'{HERE}/../{file}', quality=quality, method=6)
        return os.path.getsize(f'{HERE}/../{file}')
    print('shapes', len(raw), '->', len(done), 'pictures', sheet(colour, 'skins.webp', 84), sheet(grey, 'cloth.webp', 74), sheet(veil, 'veil.webp', 80), 'layers', len(LAYERS))
    json.dump(where, open(HERE + '/../layers.json', 'w'))


main()

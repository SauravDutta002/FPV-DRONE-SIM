"""Builds public/maps/<town>.{bin,json} from open geodata.

  python -m venv env && env/Scripts/pip install numpy scipy pillow rasterio
  env/Scripts/python tools/bake-town.py [cache folder] [mussoorie] [shimla]

Elevation: Terrain Tiles on AWS. Roads, rail, buildings: OpenStreetMap contributors (ODbL).
Mussoorie buildings: Microsoft Global ML Building Footprints (ODbL). Land cover: ESA WorldCover 2021 (CC BY 4.0).
"""
import csv, gzip, io, json, math, os, sys, urllib.parse, urllib.request
from concurrent.futures import ThreadPoolExecutor
import numpy as np, rasterio
from PIL import Image
from rasterio.windows import from_bounds
from scipy.ndimage import gaussian_filter, gaussian_filter1d, map_coordinates

CELLS, HALF = 700, 2600.0
N, STEP = CELLS + 1, 2 * HALF / CELLS
RINGS, SIDE, FAR = 80, 160, 130000.0
# buildings: where footprints come from. flat: levelled places [x, z, radius, fade]
TOWNS = {
    'mussoorie': dict(lat=30.4560, lon=78.0780, buildings='ms', flat=[[-345, -418, 20, 22], [1707, -834, 16, 22], [-1305, -400, 9, 12]]),
    'shimla': dict(lat=31.1035, lon=77.1605, buildings='osm', flat=[[1392, -128, 26, 24], [1440, -112, 24, 24], [1476, -92, 20, 18], [-1814, -29, 48, 30], [2200, 292, 24, 24]]),
}
ROADS = {'trunk': 8, 'primary': 7.5, 'secondary': 7, 'tertiary': 6, 'unclassified': 5, 'residential': 4.5, 'living_street': 5.5, 'service': 4, 'pedestrian': 6, 'track': 3, 'footway': 2, 'path': 1.6, 'steps': 2}
CACHE = sys.argv[1] if len(sys.argv) > 1 else 'geo-cache'
os.makedirs(CACHE, exist_ok=True)

def fetch(url, data=None, timeout=90):
    return urllib.request.urlopen(urllib.request.Request(url, data=data, headers={'User-Agent': 'terrain-bake/1.0'}), timeout=timeout)
def cached(name, make):
    p = os.path.join(CACHE, name)
    if not os.path.exists(p):
        b = make()
        with open(p, 'wb') as f: f.write(b)
    return p

def scale(t): return 111320 * math.cos(math.radians(t['lat'])), 110860.0      # metres per degree, lon and lat
def to_xz(t, lat, lon): kx, kz = scale(t); return (np.asarray(lon) - t['lon']) * kx, -(np.asarray(lat) - t['lat']) * kz
def to_ll(t, x, z): kx, kz = scale(t); return t['lat'] - z / kz, t['lon'] + x / kx

def elevation(t, x, z, zoom, order=1):
    lat, lon = to_ll(t, x, z); n = 2 ** zoom * 256
    px = (lon + 180) / 360 * n - .5; py = (1 - np.arcsinh(np.tan(np.radians(lat))) / math.pi) / 2 * n - .5
    x0, x1, y0, y1 = int(px.min() // 256), int(px.max() // 256) + 1, int(py.min() // 256), int(py.max() // 256) + 1
    M = np.zeros(((y1 - y0 + 1) * 256, (x1 - x0 + 1) * 256), np.float32)
    def one(a):
        X, Y = a; f = cached(f'dem_{zoom}_{X}_{Y}.png', lambda: fetch(f'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{zoom}/{X}/{Y}.png').read())
        d = np.asarray(Image.open(f).convert('RGB')).astype(np.float32); M[(Y - y0) * 256:(Y - y0 + 1) * 256, (X - x0) * 256:(X - x0 + 1) * 256] = d[..., 0] * 256 + d[..., 1] + d[..., 2] / 256 - 32768
    with ThreadPoolExecutor(8) as ex: list(ex.map(one, [(X, Y) for X in range(x0, x1 + 1) for Y in range(y0, y1 + 1)]))
    return map_coordinates(M, [py - y0 * 256, px - x0 * 256], order=order, mode='nearest')

def landcover(t, half, res, name):
    """Class codes on a res x res grid, rows running south."""
    f = os.path.join(CACHE, name + '.npy')
    if os.path.exists(f): return np.load(f)
    la1, lo0 = to_ll(t, -half, -half); la0, lo1 = to_ll(t, half, half); out = np.zeros((res, res), np.uint8)
    for a in range(int(la0 // 3 * 3), int(la1) + 1, 3):
        for o in range(int(lo0 // 3 * 3), int(lo1) + 1, 3):
            s, n, w, e = max(la0, a), min(la1, a + 3), max(lo0, o), min(lo1, o + 3)
            if s >= n or w >= e: continue
            j0, j1, i0, i1 = [round(v * res) for v in ((la1 - n) / (la1 - la0), (la1 - s) / (la1 - la0), (w - lo0) / (lo1 - lo0), (e - lo0) / (lo1 - lo0))]
            with rasterio.open(f'/vsicurl/https://esa-worldcover.s3.eu-central-1.amazonaws.com/v200/2021/map/ESA_WorldCover_10m_2021_v200_N{a:02d}E{o:03d}_Map.tif') as r:
                out[j0:j1, i0:i1] = r.read(1, window=from_bounds(w, s, e, n, r.transform), out_shape=(j1 - j0, i1 - i0))
    np.save(f, out); return out

def overpass(t, name):
    la1, lo0 = to_ll(t, -HALF, -HALF); la0, lo1 = to_ll(t, HALF, HALF); b = f'{la0},{lo0},{la1},{lo1}'
    q = f'[out:json][timeout:70];(way["building"]({b});relation["building"]({b});way["highway"]({b});way["railway"]({b});way["aerialway"]({b});node["name"]({b});way["name"]({b}););out geom tags;'
    return json.load(open(cached(f'osm_{name}.json', lambda: fetch('https://overpass-api.de/api/interpreter', urllib.parse.urlencode({'data': q}).encode()).read()), encoding='utf8'))['elements']

def footprints(t, name):
    def make():
        def key(la, lo, z=9):
            n = 2 ** z; x = int((lo + 180) / 360 * n); y = int((1 - math.asinh(math.tan(math.radians(la))) / math.pi) / 2 * n)
            return ''.join(str(((x >> i) & 1) + 2 * ((y >> i) & 1)) for i in range(z - 1, -1, -1))
        la1, lo0 = to_ll(t, -HALF, -HALF); la0, lo1 = to_ll(t, HALF, HALF); want = {key(a, o) for a in (la0, la1) for o in (lo0, lo1)}; out = []
        for r in csv.DictReader(io.StringIO(fetch('https://minedbuildings.z5.web.core.windows.net/global-buildings/dataset-links.csv').read().decode())):
            if r['Location'] != 'India' or r['QuadKey'].zfill(9) not in want: continue
            for l in gzip.open(fetch(r['Url']), 'rt'):
                c = json.loads(l)['geometry']['coordinates'][0]
                if la0 < c[0][1] < la1 and lo0 < c[0][0] < lo1: out.append(c)
        return json.dumps(out).encode()
    return json.load(open(cached(f'ms_{name}.json', make)))

def box(P):
    """Smallest rectangle around a footprint, shrunk to the footprint's own area: x, z, w, d, yaw, area."""
    P = np.asarray(P, float); P = P[:-1] if np.allclose(P[0], P[-1]) else P; best = None
    if len(P) < 3: return None
    x, z = P.T; area = abs(np.dot(x, np.roll(z, 1)) - np.dot(z, np.roll(x, 1))) / 2
    for a in np.arctan2(*(np.roll(P, -1, 0) - P).T[::-1]):
        c, s = math.cos(a), math.sin(a); u, v = x * c + z * s, -x * s + z * c; w, d = np.ptp(u), np.ptp(v)
        if best is None or w * d < best[0]: mu, mv = (u.max() + u.min()) / 2, (v.max() + v.min()) / 2; best = (w * d, mu * c - mv * s, mu * s + mv * c, w, d, a)
    A, cx, cz, w, d, a = best
    if A < 1: return None
    k = math.sqrt(max(.45, area / A)); w *= k; d *= k
    if d > w: w, d, a = d, w, a + math.pi / 2
    return cx, cz, w, d, -a % math.pi, area      # three.js yaw turns the other way

def simplify(P, tol=.8):
    if len(P) < 3: return P
    a, b = P[0], P[-1]; L = np.hypot(*(b - a)); q = P[1:-1] - a
    d = np.abs(q[:, 0] * (b - a)[1] - q[:, 1] * (b - a)[0]) / L if L > 1e-6 else np.hypot(*q.T); i = int(d.argmax()) + 1
    return np.vstack([simplify(P[:i + 1], tol)[:-1], simplify(P[i:], tol)]) if d[i - 1] > tol else np.array([a, b])

def bake(name):
    t = TOWNS[name]; g = np.arange(N) * STEP - HALF; X, Z = np.meshgrid(g, g)
    H = gaussian_filter(elevation(t, X, Z, 14, 3), .6); base = float(np.floor(H.min() - 25)); H -= base
    E = overpass(t, name); line = lambda e: np.column_stack(to_xz(t, [p['lat'] for p in e['geometry']], [p['lon'] for p in e['geometry']])); at = lambda x, z: map_coordinates(H, [(np.asarray(z) + HALF) / STEP, (np.asarray(x) + HALF) / STEP], order=1, mode='nearest')
    ways = [e for e in E if e['type'] == 'way' and 'geometry' in e]
    roads = [[ROADS[e['tags']['highway']], line(e), e['tags'].get('tunnel') == 'yes'] for e in ways if e.get('tags', {}).get('highway') in ROADS]
    rail = [[3.2, line(e), e['tags'].get('tunnel') == 'yes'] for e in ways if e.get('tags', {}).get('railway') == 'narrow_gauge']
    # Bench each road and track into the hillside, at a height smoothed along its length
    W, T = np.zeros((N, N)), np.zeros((N, N))
    for w, P, tunnel in roads + rail:
        if w < 3 or tunnel or len(P) < 2: continue
        s = np.r_[0, np.cumsum(np.hypot(*np.diff(P, axis=0).T))]; q = np.arange(0, s[-1], 3.0); x, z = np.interp(q, s, P[:, 0]), np.interp(q, s, P[:, 1])
        for a, b, y in zip(x, z, gaussian_filter1d(at(x, z), 9, mode='nearest')):
            i, j = (a + HALF) / STEP, (b + HALF) / STEP
            for jj in range(max(0, int(j) - 1), min(N, int(j) + 3)):
                for ii in range(max(0, int(i) - 1), min(N, int(i) + 3)):
                    k = max(0, 1 - max(0, math.hypot(ii - i, jj - j) * STEP - w * .6) / 9) ** 2; W[jj, ii] += k; T[jj, ii] += k * y
    H = np.where(W > 0, H + (T / np.maximum(W, 1e-9) - H) * np.minimum(1, W), H)
    for x, z, r, f in t['flat']:
        D = np.hypot(X - x, Z - z); k = np.clip((D - r) / f, 0, 1); k = k * k * (3 - 2 * k); H = at([x], [z])[0] * (1 - k) + H * k
    span = float(H.max()) + 1; hs = span / 65535
    cover = landcover(t, HALF, N, 'cover_' + name)
    with open(f'public/maps/{name}.bin', 'wb') as f: f.write((H / hs).round().astype('<u2').tobytes()); f.write(cover.tobytes())

    src = [line(e) for e in ways if 'building' in e.get('tags', {})] if t['buildings'] == 'osm' else [np.column_stack(to_xz(t, [p[1] for p in c], [p[0] for p in c])) for c in footprints(t, name)]
    if t['buildings'] == 'osm':      # fill streets nobody has mapped yet from the satellite footprints
        have = np.array([P.mean(0) for P in src]); extra = [np.column_stack(to_xz(t, [p[1] for p in c], [p[0] for p in c])) for c in footprints(t, name)]
        src += [P for P in extra if np.hypot(*(have - P.mean(0)).T).min() > 16]
    B = [b for b in map(box, src) if b and b[5] > 22 and b[3] > 3 and max(abs(b[0]), abs(b[1])) < HALF - 40]
    clip = lambda P: bool((np.abs(P) < HALF).all(1).any()); flat = lambda P: [round(float(v), 1) for v in simplify(P).ravel()]
    # Horizon: square rings from the map edge out to 130 km, dropped by the curve of the Earth
    s = 2590 * (FAR / 2590) ** (np.arange(RINGS) / (RINGS - 1)); u = np.arange(SIDE) / SIDE * 2 - 1
    ring = np.vstack([np.column_stack([u, -np.ones(SIDE)]), np.column_stack([np.ones(SIDE), u]), np.column_stack([-u, np.ones(SIDE)]), np.column_stack([-np.ones(SIDE), -u])])
    x, z = np.outer(s, ring[:, 0]), np.outer(s, ring[:, 1]); y = np.zeros_like(x)
    for zoom, a, b in ((14, 0, 4000), (11, 4000, 30000), (9, 30000, 1e9)):
        k = (s >= a) & (s < b); y[k] = elevation(t, x[k], z[k], zoom)
    y[0] = at(x[0], z[0]) + base - 4
    C = landcover(t, FAR, 5200, 'far_' + name); px = lambda v: np.clip((v / FAR + 1) / 2 * 5200, 0, 5199); soft = lambda c: map_coordinates(gaussian_filter((C == c).astype(np.float32), 1.2), [px(z), px(x)], order=1)
    with open(f'public/maps/{name}-far.bin', 'wb') as f:
        f.write(s.astype('<f4').tobytes()); f.write(ring.astype('<f4').tobytes()); f.write(y.clip(0).round().astype('<u2').tobytes())
        for c in (10, 50, 70): f.write((soft(c) * 255).clip(0, 255).astype(np.uint8).tobytes())
    names = {}
    for e in E:
        n = e.get('tags', {}).get('name')
        if n: p = line(e).mean(0) if 'geometry' in e else to_xz(t, e['lat'], e['lon']) if 'lat' in e else None; names[n] = None if p is None else [round(float(v)) for v in p]
    json.dump(names, open(os.path.join(CACHE, name + '_names.json'), 'w'), indent=0)
    ropes = [flat(line(e)) for e in ways if 'aerialway' in e.get('tags', {})]
    json.dump(dict(base=base, hs=hs, lat=t['lat'], lon=t['lon'], buildings=[[round(v, 1) for v in b[:4]] + [round(b[4], 3)] for b in B],
        roads=[[w] + flat(P) for w, P, tn in roads if clip(P) and not tn], rail=[[int(tn)] + flat(P) for _, P, tn in rail if clip(P)], ropes=ropes), open(f'public/maps/{name}.json', 'w'), separators=(',', ':'))
    print(name, 'base', base, 'relief', round(span), 'buildings', len(B), 'roads', len(roads), 'rail', len(rail), 'ropes', ropes, 'far max', round(y.max()), 'tree', round(float((cover == 10).mean()), 2))

for n in ([a for a in sys.argv[2:]] or TOWNS): bake(n)

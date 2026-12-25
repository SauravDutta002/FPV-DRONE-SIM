"""Builds public/maps/<town>.{bin,json} from open geodata.

  python -m venv env && env/Scripts/pip install numpy scipy pillow rasterio pyogrio
  env/Scripts/python tools/bake-town.py [cache folder] [mussoorie] [shimla] [rishikesh] [raiwala]

Elevation: Terrain Tiles on AWS. Roads, rail, buildings: OpenStreetMap contributors (ODbL).
Mussoorie buildings: Microsoft Global ML Building Footprints (ODbL). Land cover: ESA WorldCover 2021 (CC BY 4.0).
Raiwala buildings: Google Open Buildings v3 merged with Microsoft and OSM by VIDA (ODbL). Its river, ground colour and
roofs: Copernicus Sentinel-2, 21 December 2026.
"""
import csv, gzip, io, json, math, os, sys, urllib.parse, urllib.request
from concurrent.futures import ThreadPoolExecutor
import numpy as np, rasterio
from PIL import Image
from rasterio.windows import from_bounds
from scipy.ndimage import binary_closing, binary_dilation, binary_erosion, distance_transform_edt, gaussian_filter, gaussian_filter1d, label, map_coordinates
from scipy.spatial import cKDTree

CELLS, HALF = 700, 2600.0
N, STEP = CELLS + 1, 2 * HALF / CELLS
RINGS, SIDE, FAR = 80, 160, 130000.0
# buildings: where footprints come from. flat: levelled places [x, z, radius, fade]
TOWNS = {
    'mussoorie': dict(lat=30.4560, lon=78.0780, buildings='ms', flat=[[-345, -418, 20, 22], [1707, -834, 16, 22], [-1305, -400, 9, 12]]),
    # river: the waterway that runs through. Heights are measured from its surface, with its gentle fall taken out
    'rishikesh': dict(lat=30.11479, lon=78.31404, buildings='osm', flat=[[1240, -1115, 14, 14]], river='Ganges'),
    # photo: Sentinel-2 scenes that show the place as it is now. half: half the width of the map in metres
    'raiwala': dict(lat=30.02841, lon=78.22811, half=3200.0, buildings='open', flat=[[1645, 539, 13, 14]], photo=['44/R/KU/2026/12/S2A_44RKU_20261221_2_L2A', '43/R/GP/2026/12/S2A_43RGP_20261221_0_L2A']),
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
    q = f'[out:json][timeout:70];(way["building"]({b});relation["building"]({b});way["highway"]({b});way["railway"]({b});way["aerialway"]({b});way["waterway"="river"]({b});node["name"]({b});way["name"]({b}););out geom tags;'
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

def outlines(t, name):
    """Building outlines from Google, Microsoft and OSM, in map metres."""
    def make():
        import pyogrio, struct
        la1, lo0 = to_ll(t, -HALF - 100, -HALF - 100); la0, lo1 = to_ll(t, HALF + 100, HALF + 100); out = []
        meta, _, geo, f = pyogrio.raw.read('/vsicurl/https://data.source.coop/vida/google-microsoft-osm-open-buildings/flatgeobuf/by_country/country_iso=IND/IND.fgb', bbox=(lo0, la0, lo1, la1)); F = dict(zip(meta['fields'], f))
        for g in geo:
            o = 5 + (9 if struct.unpack('<I', g[1:5])[0] == 6 else 0) + 4; c = struct.unpack('<I', g[o:o + 4])[0]; out.append(np.frombuffer(g, '<f8', c * 2, o + 4).reshape(-1, 2).round(7).tolist())
        return json.dumps([out, [str(v) for v in F['bf_source']], [None if v is None or v != v else float(v) for v in F['confidence']]]).encode()
    P, src, conf = json.load(open(cached(f'open_{name}.json', make))); return [(np.column_stack(to_xz(t, [q[1] for q in p], [q[0] for q in p])), 1 if c is None else c) for p, c in zip(P, conf)]

def photo(t, name, res=1280):
    """Sentinel-2 bands over the map, res x res, rows running south. Reflectance 0..1."""
    f = os.path.join(CACHE, f's2_{name}.npz')
    if not os.path.exists(f):
        from rasterio.transform import from_bounds as fit
        from rasterio.warp import Resampling, reproject
        la1, lo0 = to_ll(t, -HALF, -HALF); la0, lo1 = to_ll(t, HALF, HALF); D = {}
        for b in ('B02', 'B03', 'B04', 'B08', 'B11'):
            o = np.zeros((res, res), np.float32)
            for scene in t['photo']:
                p = np.zeros_like(o)
                with rasterio.open(f'/vsicurl/https://sentinel-cogs.s3.us-west-2.amazonaws.com/sentinel-s2-l2a-cogs/{scene}/{b}.tif') as r: reproject(rasterio.band(r, 1), p, dst_transform=fit(lo0, la0, lo1, la1, res, res), dst_crs='EPSG:4326', resampling=Resampling.cubic)
                o = np.where(o > 1, o, p)
            D[b] = o
        np.savez_compressed(f, **D)
    return {k: v.clip(1) / 10000 for k, v in np.load(f).items()}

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

def box_full(P):
    """Like box(), at its true size."""
    best = None
    for a in np.arctan2(*(np.roll(P, -1, 0) - P).T[::-1]):
        c, s = math.cos(a), math.sin(a); u, v = P[:, 0] * c + P[:, 1] * s, -P[:, 0] * s + P[:, 1] * c; w, d = np.ptp(u), np.ptp(v)
        if best is None or w * d < best[0]: mu, mv = (u.max() + u.min()) / 2, (v.max() + v.min()) / 2; best = (w * d, mu * c - mv * s, mu * s + mv * c, w, d, a)
    _, x, z, w, d, a = best; w, d, a = (d, w, a + math.pi / 2) if d > w else (w, d, a); return x, z, w, d, -a % math.pi

def simplify(P, tol=.8):
    if len(P) < 3: return P
    a, b = P[0], P[-1]; L = np.hypot(*(b - a)); q = P[1:-1] - a
    d = np.abs(q[:, 0] * (b - a)[1] - q[:, 1] * (b - a)[0]) / L if L > 1e-6 else np.hypot(*q.T); i = int(d.argmax()) + 1
    return np.vstack([simplify(P[:i + 1], tol)[:-1], simplify(P[i:], tol)]) if d[i - 1] > tol else np.array([a, b])

def river(t, H, E, line, cover):
    """Cuts the river into the terrain. Returns heights above its surface, the level at each point, and which way it flows."""
    run = [line(e) for e in E if e['type'] == 'way' and e.get('tags', {}).get('waterway') == 'river' and t['river'] in (e['tags'].get('name:en', '') + e['tags'].get('name', '') + 'Ganges' * ('Gang' in e['tags'].get('name:en', '')))]
    pts = np.vstack([np.column_stack([np.interp(np.arange(0, s[-1], 6.0), s, P[:, k]) for k in (0, 1)]) for P in run for s in [np.r_[0, np.cumsum(np.hypot(*np.diff(P, axis=0).T))]]]); pts = pts[(np.abs(pts) < HALF + 400).all(1)]
    ij = lambda v: np.clip(np.round((v + HALF) / STEP).astype(int), 0, N - 1); core = np.zeros((N, N), bool); q = pts[(np.abs(pts) < HALF).all(1)]; core[ij(q[:, 1]), ij(q[:, 0])] = True
    wet = binary_closing(cover == 80, iterations=1) | binary_dilation(core, iterations=3); lab, _ = label(wet, np.ones((3, 3))); keep = np.unique(lab[core]); wet = np.isin(lab, keep[keep > 0])
    g = np.arange(N) * STEP - HALF; X, Z = np.meshgrid(g, g); A = np.column_stack([X[wet], Z[wet], np.ones(wet.sum())]); k = np.linalg.lstsq(A, H[wet], rcond=None)[0]
    for _ in range(4): d = A @ k - H[wet]; ok = np.abs(d) < 2.5 * d.std(); k = np.linalg.lstsq(A[ok], H[wet][ok], rcond=None)[0]
    plane = X * k[0] + Z * k[1] + k[2]; res = np.where(wet, H - plane, 0); W = wet.astype(float); out = distance_transform_edt(~wet) * STEP; deep = distance_transform_edt(wet) * STEP
    # What is left of the river's own ups and downs, spread outward and faded away from the banks
    R = gaussian_filter(res, 14) / np.maximum(gaussian_filter(W, 14), 1e-3); R2 = gaussian_filter(res, 45) / np.maximum(gaussian_filter(W, 45), 1e-4); R = np.where(gaussian_filter(W, 14) > .02, R, R2); h = H - plane - gaussian_filter(R, 4) * np.clip(1 - out / 900, 0, 1)
    h = np.where(wet, -np.minimum(5.5, .3 + deep * .085), np.maximum(h, .3 + np.minimum(out * .045, 3.5))); near = np.clip(1 - out / 26, 0, 1); h = np.where(wet, h, h * (1 - near * .6) + np.minimum(h, .5 + out * .22) * near * .6)
    tan = np.gradient(gaussian_filter1d(pts, 12, axis=0), axis=0); c = 176; u = (np.arange(c) + .5) / c * 2 * HALF - HALF; FX, FZ = np.meshgrid(u, u); _, i = cKDTree(pts).query(np.column_stack([FX.ravel(), FZ.ravel()]), k=6); d = tan[i].mean(1); d /= np.maximum(np.hypot(*d.T)[:, None], 1e-6)
    width = map_coordinates(gaussian_filter(np.where(wet, deep, 0), 5), [(FZ.ravel() + HALF) / STEP, (FX.ravel() + HALF) / STEP], order=1, mode='nearest'); fast = np.clip(1.25 - width / 45, .15, 1); flow = np.column_stack([d[:, 0] * .5 + .5, d[:, 1] * .5 + .5, fast]); flow = (flow * 255).round().astype(np.uint8)
    print('  river', int(wet.sum() * STEP * STEP / 1e4), 'ha, falls', round(float(np.ptp(plane[wet])), 1), 'm across the map, leftover', round(float(res[wet].std()), 1), 'm')
    return h, wet, out, k, flow

def today(t, name, H, homes, cover):
    """Water, gravel and ground colour as the satellite saw them. Every channel gets its own surface level."""
    D = photo(t, name); res = D['B03'].shape[0]; m = 2 * HALF / res; b, g, r, n, sw = (D[k] for k in ('B02', 'B03', 'B04', 'B08', 'B11')); ndvi = (n - r) / (n + r); ndwi = (g - n) / (g + n); lum = (b + g + r) / 3
    from PIL import ImageDraw
    im = Image.new('L', (res, res)); d = ImageDraw.Draw(im)
    for P, _ in homes: d.polygon([((x + HALF) / m, (z + HALF) / m) for x, z in P], fill=1, outline=1)
    built = np.asarray(im).astype(bool); town = binary_dilation(built, iterations=3)
    # Gravel joins up into one great bed; water lies inside it, or runs straight and blue in the canal
    bare = (ndvi < .24) & (lum > .07) & ~town; lab, k = label(bare); size = np.bincount(lab.ravel()); size[0] = 0; bed = np.isin(lab, np.flatnonzero(size * m * m > 60000)); wide = binary_dilation(bed, iterations=5)
    wet = ~town & (((ndwi > .0) & (sw < .13) & (wide | (ndwi > .12))) | (wide & (ndwi > -.11) & (sw < .115) & (n < .125))); lab, k = label(wet, np.ones((3, 3))); size = np.bincount(lab.ravel()); size[0] = 0; wet = np.isin(lab, np.flatnonzero(size * m * m > 5000)); wet = binary_closing(wet, np.ones((3, 3)), iterations=2)
    px = (np.arange(N) + .0) / CELLS * (res - 1); jj, ii = np.meshgrid(px, px, indexing='ij'); at = lambda a, o=1: map_coordinates(a.astype(np.float32), [jj, ii], order=o)
    W = at(gaussian_filter(wet.astype(np.float32), .8)) > .36; G = (at(gaussian_filter(bed.astype(np.float32), 1)) > .4) & ~W
    out, idx = distance_transform_edt(~W, return_indices=True); out *= STEP; deep = distance_transform_edt(W) * STEP; H = np.where(gaussian_filter((W | G).astype(float), 3) > .45, gaussian_filter(H, 4), H)
    w = W.astype(float); L = gaussian_filter(np.where(W, H, 0), 16) / np.maximum(gaussian_filter(w, 16), 1e-3); L = np.where(W, L, L[idx[0], idx[1]]); L = gaussian_filter(L, 3) - .8
    level = np.where(out < 45, L, np.minimum(L, H - 6)); h = np.where(W, L - np.minimum(3.4, .5 + deep * .075), np.maximum(H, L + np.minimum(.25 + out * .03, 1.6) * (out < 400) - 99 * (out >= 400))); bank = np.clip(1 - out / 30, 0, 1); h = np.where(W, h, h * (1 - bank * .75) + np.minimum(h, L + .25 + out * .07) * bank * .75)
    # Which way it runs: along the channel, toward lower water
    c = 176; u = (np.arange(c) + .5) / c * CELLS; flow = np.zeros((c, c, 3), np.uint8); P = np.argwhere(W); T = cKDTree(P); slow = gaussian_filter(L, 6)
    for a in range(c):
        for e in range(c):
            q = [u[a], u[e]]; dist, i0 = T.query(q); near = T.query_ball_point(P[i0], 9) if dist < 30 else []; v = np.array([.94, -.34])
            if len(near) > 4: Q = P[near] - P[near].mean(0); _, V = np.linalg.eigh(Q.T @ Q); v = V[:, 1]; p0, p1 = np.clip(np.round(P[i0] + v * 14).astype(int), 0, N - 1), np.clip(np.round(P[i0] - v * 14).astype(int), 0, N - 1); v = v if slow[tuple(p0)] < slow[tuple(p1)] else -v
            flow[a, e] = [round((v[1] * .5 + .5) * 255), round((v[0] * .5 + .5) * 255), round(np.clip(1.15 - deep[tuple(P[i0])] / 42, .2, .95) * 255)]
    cov = cover.copy(); green = at(ndvi); cov[(cov == 80) | (cov == 60)] = 30; cov[(cov == 10) & (green < .33)] = 30; cov[(cov == 40) | (cov == 30) & (green > .42)] = 40; cov[G] = 61; cov[W] = 80; cov[(out < STEP * 1.6) & ~W & (cov != 50)] = 61
    # Ground colour, with roofs replaced by the ground around them, so houses do not leave a smear on the floor
    keep = (~binary_dilation(built, iterations=2)).astype(np.float32); col = np.stack([r, g, b], -1); s1 = np.maximum(gaussian_filter(keep, 6), 1e-3); col = np.stack([np.where(keep > 0, col[..., i], gaussian_filter(col[..., i] * keep, 6) / s1) for i in range(3)], -1)
    Image.fromarray((np.sqrt((col / .5).clip(0, 1)) * 255).round().astype(np.uint8)).save(f'public/maps/{name}-photo.webp', quality=88, method=6)
    roof = [];
    for P2, _ in homes: x, z = P2[:-1].mean(0); i, j = int(np.clip((x + HALF) / m, 0, res - 1)), int(np.clip((z + HALF) / m, 0, res - 1)); R, Gr, Bl = r[j, i], g[j, i], b[j, i]; roof.append(1 if Bl > R * 1.22 and Bl > .13 else 2 if R > Bl * 1.45 and R > Gr * 1.22 and R > .10 else 0)
    print('  water', round(W.sum() * STEP * STEP / 1e4), 'ha, gravel', round(G.sum() * STEP * STEP / 1e4), 'ha, blue roofs', roof.count(1), 'red', roof.count(2)); return h, W, out, level, flow, cov, roof

def bake(name):
    global HALF, STEP
    t = TOWNS[name]; HALF = t.get('half', 2600.0); STEP = 2 * HALF / CELLS; homes = [(P, c) for P, c in outlines(t, name) if np.abs(P).max() < HALF - 30] if t['buildings'] == 'open' else None; level = None
    t = TOWNS[name]; g = np.arange(N) * STEP - HALF; X, Z = np.meshgrid(g, g)
    H = gaussian_filter(elevation(t, X, Z, 14, 3), .6); E = overpass(t, name); cover = landcover(t, HALF, N, 'cover_' + name).copy(); k = None; wet = np.zeros((N, N), bool)
    line = lambda e: np.column_stack(to_xz(t, [p['lat'] for p in e['geometry']], [p['lon'] for p in e['geometry']])); at = lambda x, z: map_coordinates(H, [(np.asarray(z) + HALF) / STEP, (np.asarray(x) + HALF) / STEP], order=1, mode='nearest')
    if t.get('photo'):
        H, wet, bank, level, flow, cover, roofs = today(t, name, H, homes, cover); base = float(np.floor(min(H.min(), level.min()))); H -= base; level -= base; k = np.zeros(3); k[2] = base
    elif t.get('river'):
        H, wet, bank, k, flow = river(t, H, E, line, cover); base = float(k[2])
        # The other rivers here are broad beds of stones, nearly dry outside the monsoon
        dry = [line(e) for e in E if e['type'] == 'way' and e.get('tags', {}).get('waterway') == 'river' and 'Gang' not in e['tags'].get('name:en', e['tags'].get('name', ''))]
        if dry:
            P = np.vstack([np.column_stack([np.interp(np.arange(0, s[-1], 5.0), s, p[:, j]) for j in (0, 1)]) for p in dry for s in [np.r_[0, np.cumsum(np.hypot(*np.diff(p, axis=0).T))]]]); d, _ = cKDTree(P).query(np.column_stack([X.ravel(), Z.ravel()])); d = d.reshape(N, N) + gaussian_filter(np.random.default_rng(4).normal(size=(N, N)), 5) * 130
            H = np.where(wet, H, np.maximum(H - 3.4 * np.clip((62 - d) / 34, 0, 1), .3)); cover[(d < 46) & ~wet & (cover != 50)] = 61
    else: base = float(np.floor(H.min() - 25)); H -= base
    bed = H.copy(); ways = [e for e in E if e['type'] == 'way' and 'geometry' in e]
    roads = [[ROADS[e['tags']['highway']], line(e), e['tags'].get('tunnel') == 'yes'] for e in ways if e.get('tags', {}).get('highway') in ROADS and 'bridge' not in e['tags']]
    rail = [[3.2, line(e), e['tags'].get('tunnel') == 'yes', 'bridge' in e['tags']] for e in ways if e.get('tags', {}).get('railway') in ('narrow_gauge', 'rail')]
    spans = [[e['tags'].get('name:en') or e['tags'].get('name', ''), 'rail' if 'railway' in e['tags'] else 'road', ROADS.get(e['tags'].get('highway'), 2), line(e)] for e in ways if 'bridge' in e.get('tags', {}) and e['tags'].get('railway') != 'construction']
    # Bench each road and track into the hillside, at a height smoothed along its length
    W, T = np.zeros((N, N)), np.zeros((N, N))
    for w, P, tunnel, *over in roads + rail:
        if w < 3 or tunnel or any(over) or len(P) < 2: continue
        s = np.r_[0, np.cumsum(np.hypot(*np.diff(P, axis=0).T))]; q = np.arange(0, s[-1], 3.0); x, z = np.interp(q, s, P[:, 0]), np.interp(q, s, P[:, 1])
        for a, b, y in zip(x, z, gaussian_filter1d(at(x, z), 9, mode='nearest')):
            i, j = (a + HALF) / STEP, (b + HALF) / STEP
            for jj in range(max(0, int(j) - 1), min(N, int(j) + 3)):
                for ii in range(max(0, int(i) - 1), min(N, int(i) + 3)):
                    m = max(0, 1 - max(0, math.hypot(ii - i, jj - j) * STEP - w * .6) / 9) ** 2; W[jj, ii] += m; T[jj, ii] += m * y
    H = np.where(W > 0, H + (T / np.maximum(W, 1e-9) - H) * np.minimum(1, W), H)
    for x, z, r, f in t['flat']:
        D = np.hypot(X - x, Z - z); m = np.clip((D - r) / f, 0, 1); m = m * m * (3 - 2 * m); H = at([x], [z])[0] * (1 - m) + H * m
    if k is not None:
        if level is None: H = np.where(wet, bed, np.maximum(H, .3)); cover[(cover == 80) & ~wet] = 60
        else: H = np.where(wet, bed, np.maximum(H, np.where(bank < 45, level + .25, -1e3)))
        cover[wet] = 80
        if level is None: cover[~wet & (((cover == 60) & (bank < 420)) | (bank < 13) & (cover != 50))] = 61        # sand and boulders beside the river
        open(f'public/maps/{name}-flow.bin', 'wb').write(flow.tobytes())
        if level is not None: open(f'public/maps/{name}-level.bin', 'wb').write(((level + 20) / .02).clip(0, 65535).round().astype('<u2').tobytes())
    h0 = float(min(0, H.min())); span = float(H.max()) - h0 + 1; hs = span / 65535
    with open(f'public/maps/{name}.bin', 'wb') as f: f.write(((H - h0) / hs).round().astype('<u2').tobytes()); f.write(cover.tobytes())

    src = [P for P, _ in homes] if homes else [line(e) for e in ways if 'building' in e.get('tags', {})] if t['buildings'] == 'osm' else [np.column_stack(to_xz(t, [p[1] for p in c], [p[0] for p in c])) for c in footprints(t, name)]
    if t['buildings'] == 'osm':      # fill streets nobody has mapped yet from the satellite footprints
        have = np.array([P.mean(0) for P in src]); extra = [np.column_stack(to_xz(t, [p[1] for p in c], [p[0] for p in c])) for c in footprints(t, name)]
        src += [P for P in extra if np.hypot(*(have - P.mean(0)).T).min() > 16]
    exact = []
    if homes:
        for (P, c), rf in zip(homes, roofs):
            b = box(P); q = P[:-1] if np.allclose(P[0], P[-1]) else P; x, z = q.T; area = abs(np.dot(x, np.roll(z, 1)) - np.dot(z, np.roll(x, 1))) / 2
            if b is None or area < 13 or (c < .68 and area < 30) or wet[int(round((b[1] + HALF) / STEP)), int(round((b[0] + HALF) / STEP))]: continue
            full = box_full(q); shape = area / (full[2] * full[3]); exact.append([round(full[0], 1), round(full[1], 1), round(full[2], 1), round(full[3], 1), round(full[4], 3), rf] + ([] if len(q) == 4 or shape > .94 else [round(float(v), 1) for v in q.ravel()]))
    B = [b for b in map(box, src) if b and b[5] > 22 and b[3] > 3 and max(abs(b[0]), abs(b[1])) < HALF - 40 and not wet[int(round((b[1] + HALF) / STEP)), int(round((b[0] + HALF) / STEP))]]
    clip = lambda P: bool((np.abs(P) < HALF).all(1).any()); flat = lambda P: [round(float(v), 1) for v in simplify(P).ravel()]
    # Horizon: square rings from the map edge out to 130 km, dropped by the curve of the Earth
    s0 = HALF - 10; s = s0 * (FAR / s0) ** (np.arange(RINGS) / (RINGS - 1)); u = np.arange(SIDE) / SIDE * 2 - 1
    ring = np.vstack([np.column_stack([u, -np.ones(SIDE)]), np.column_stack([np.ones(SIDE), u]), np.column_stack([-u, np.ones(SIDE)]), np.column_stack([-np.ones(SIDE), -u])])
    x, z = np.outer(s, ring[:, 0]), np.outer(s, ring[:, 1]); y = np.zeros_like(x)
    for zoom, a, b in ((14, 0, 4000), (11, 4000, 30000), (9, 30000, 1e9)):
        m = (s >= a) & (s < b); y[m] = elevation(t, x[m], z[m], zoom)
    if k is not None: y -= np.clip(x, -HALF, HALF) * k[0] + np.clip(z, -HALF, HALF) * k[1]
    y[0] = at(x[0], z[0]) + base - 4
    C = landcover(t, FAR, 5200, 'far_' + name); px = lambda v: np.clip((v / FAR + 1) / 2 * 5200, 0, 5199); soft = lambda c: map_coordinates(gaussian_filter((C == c).astype(np.float32), 1.2), [px(z), px(x)], order=1)
    if t.get('photo'):  # the land cover counts the whole gravel bed as water: keep the middle
        W = C == 80; C = np.where(W & ~binary_erosion(W), 30, C)
    with open(f'public/maps/{name}-far.bin', 'wb') as f:
        f.write(s.astype('<f4').tobytes()); f.write(ring.astype('<f4').tobytes()); f.write(y.clip(0).round().astype('<u2').tobytes())
        for v in (soft(10), soft(50), np.where(y > 1300, soft(70), soft(80) if k is not None else 0)): f.write((v * 255).clip(0, 255).astype(np.uint8).tobytes())
    names = {}
    for e in E:
        n = e.get('tags', {}).get('name')
        if n: p = line(e).mean(0) if 'geometry' in e else to_xz(t, e['lat'], e['lon']) if 'lat' in e else None; names[n] = None if p is None else [round(float(v)) for v in p]
    json.dump(names, open(os.path.join(CACHE, name + '_names.json'), 'w'), indent=0)
    ropes = [flat(line(e)) for e in ways if 'aerialway' in e.get('tags', {})]
    json.dump(dict(base=base, hs=hs, **(dict(h0=h0, bridges=[[n, kind, w] + flat(P) for n, kind, w, P in spans if clip(P)]) if k is not None else {}), lat=t['lat'], lon=t['lon'], buildings=[[round(v, 1) for v in b[:4]] + [round(b[4], 3)] for b in (B if not exact else B[::6])], **(dict(homes=exact) if exact else {}),
        roads=[[w] + flat(P) for w, P, tn in roads if clip(P) and not tn], rail=[[1 if tn else 2 if ov else 0] + flat(P) for _, P, tn, ov in rail if clip(P)], ropes=ropes), open(f'public/maps/{name}.json', 'w'), separators=(',', ':'))
    print(name, 'base', base, 'relief', round(span), 'buildings', len(exact) or len(B), 'odd shapes', sum(len(e) > 6 for e in exact), 'roads', len(roads), 'rail', len(rail), 'ropes', ropes, 'far max', round(y.max()), 'tree', round(float((cover == 10).mean()), 2))

for n in ([a for a in sys.argv[2:]] or TOWNS): bake(n)

import * as THREE from 'three';
import { squeezer } from './squeeze.js';

/* Photo-scanned surfaces (Poly Haven, CC0) packed into two texture arrays. See tools/make_textures.py. */
export const LAYER = { lush: 0, dry: 1, cliff: 2, rock: 3, scree: 4, snow: 5, slab: 6, floor: 7, wall: 8, rust: 9, worn: 10, plaster: 11, tin: 12, masonry: 13, slates: 14 };
const COUNT = 15;

async function pixels(url, w, h = w) {
  const r = await fetch(url); if (!r.ok) throw new Error(`Missing ${url}`);
  const b = await createImageBitmap(await r.blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none', resizeWidth: w, resizeHeight: h });
  const c = new OffscreenCanvas(w, h), g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(b, 0, 0); b.close();
  return g.getImageData(0, 0, w, h).data;
}
async function stack(prefix, size, srgb, aniso) {
  const d = new Uint8Array(size * size * 4 * COUNT);
  await Promise.all(Array.from({ length: COUNT }, async (_, i) => d.set(await pixels(`${import.meta.env.BASE_URL}tex/${prefix}${i}.webp`, size), i * size * size * 4)));
  const t = new THREE.DataArrayTexture(d, size, size, COUNT);
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = aniso; t.needsUpdate = true; t.onUpdate = () => { t.image.data = null; };   // the graphics card has its copy
  return t;
}
export async function loadScans(low, renderer) {
  const sq = low ? null : squeezer(renderer), T = `${import.meta.env.BASE_URL}tex/`, packed = async () => { const t = await sq.pack(Array.from({ length: COUNT }, (_, i) => [`${T}d${i}.webp`]), 1024, 1024); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 6; return t; };
  const img = async (n) => { const t = await new THREE.TextureLoader().loadAsync(`${import.meta.env.BASE_URL}tex/${n}.webp`); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t; };
  const [diff, nor, tuft, bark, trees] = await Promise.all([sq ? packed() : stack('d', low ? 512 : 1024, true, low ? 2 : 6), stack('n', low ? 256 : 512, false, low ? 1 : 4), img('tuft'), img('bark'), loadTrees(low, sq)]); sq?.dispose();
  bark.wrapS = bark.wrapT = THREE.RepeatWrapping;
  return { diff, nor, tuft, bark, trees };
}

/** Scanned trees: pictures for the distance, boughs for close up. Colour and coverage are stored as separate images. */
async function loadTrees(low, sq) {
  const B = `${import.meta.env.BASE_URL}trees/`, k = low ? 2 : 1, N = 4;
  const flip = (d, w, h) => { const o = new Uint8Array(d.length); for (let y = 0; y < h; y++) o.set(d.subarray(y * w * 4, (y + 1) * w * 4), (h - 1 - y) * w * 4); return o; };
  const layers = async (names, w, h, srgb) => {
    if (sq && srgb) { const t = await sq.pack(Array.from({ length: N }, (_, i) => names.map((n) => `${B}${i}${n}.webp`)), w, h, true); t.anisotropy = 4; return t; }
    const d = new Uint8Array(w * h * 4 * N);
    await Promise.all(Array.from({ length: N }, async (_, i) => { const [c, a] = await Promise.all(names.map((n) => pixels(`${B}${i}${n}.webp`, w, h))), o = flip(c, w, h); if (a) { const q = flip(a, w, h); for (let j = 0; j < w * h; j++) o[j * 4 + 3] = q[j * 4]; } d.set(o, i * w * h * 4); }));
    const t = new THREE.DataArrayTexture(d, w, h, N); t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = srgb && !low ? 4 : 1; t.needsUpdate = true; t.onUpdate = () => { t.image.data = null; }; return t;
  };
  const [far, normals, cards, meshes] = await Promise.all([layers(['c', 'a'], 2048 / k, 1152 / k, true), layers(['n'], 1024 / k, 576 / k, false), layers(['k', 'ka'], 1536 / k, 1536 / k, true), Promise.all(Array.from({ length: N }, async (_, i) => (await fetch(`${B}${i}.json`)).json()))]);
  return { far, normals, cards, meshes };
}

/** Scans average 1.0 after scaling, so a layer reads as tint x photographic detail. */
export const SCAN = `
uniform mediump sampler2DArray dA, nA;
vec3 scan(int l, vec2 uv, vec4 g){ return textureGrad(dA, vec3(uv,float(l)), g.xy, g.zw).rgb*3.125; }
vec2 relief(int l, vec2 uv, vec4 g){ vec2 n = textureGrad(nA, vec3(uv,float(l)), g.xy, g.zw).xy*2.-1.; return vec2(n.x,-n.y); }
vec4 grad(vec2 p){ return vec4(dFdx(p),dFdy(p)); }`;

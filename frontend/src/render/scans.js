import * as THREE from 'three';

/* Photo-scanned surfaces (Poly Haven, CC0) packed into two texture arrays. See tools/make_textures.py. */
export const LAYER = { lush: 0, dry: 1, cliff: 2, rock: 3, scree: 4, snow: 5, slab: 6, floor: 7, wall: 8, rust: 9 };
const COUNT = 10;

async function pixels(url, size) {
  const r = await fetch(url); if (!r.ok) throw new Error(`Missing ${url}`);
  const b = await createImageBitmap(await r.blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none', resizeWidth: size, resizeHeight: size });
  const c = new OffscreenCanvas(size, size), g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(b, 0, 0); b.close();
  return g.getImageData(0, 0, size, size).data;
}
async function stack(prefix, size, srgb, aniso) {
  const d = new Uint8Array(size * size * 4 * COUNT);
  await Promise.all(Array.from({ length: COUNT }, async (_, i) => d.set(await pixels(`${import.meta.env.BASE_URL}tex/${prefix}${i}.webp`, size), i * size * size * 4)));
  const t = new THREE.DataArrayTexture(d, size, size, COUNT);
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = aniso; t.needsUpdate = true;
  return t;
}
export async function loadScans(low) {
  const img = async (n) => { const t = await new THREE.TextureLoader().loadAsync(`${import.meta.env.BASE_URL}tex/${n}.webp`); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t; };
  const [diff, nor, bough, tuft, bark] = await Promise.all([stack('d', low ? 512 : 1024, true, low ? 2 : 6), stack('n', low ? 256 : 512, false, low ? 1 : 4), img('bough'), img('tuft'), img('bark')]);
  bark.wrapS = bark.wrapT = THREE.RepeatWrapping;
  return { diff, nor, bough, tuft, bark };
}

/** Scans average 1.0 after scaling, so a layer reads as tint x photographic detail. */
export const SCAN = `
uniform mediump sampler2DArray dA, nA;
vec3 scan(int l, vec2 uv, vec4 g){ return textureGrad(dA, vec3(uv,float(l)), g.xy, g.zw).rgb*3.125; }
vec2 relief(int l, vec2 uv, vec4 g){ vec2 n = textureGrad(nA, vec3(uv,float(l)), g.xy, g.zw).xy*2.-1.; return vec2(n.x,-n.y); }
vec4 grad(vec2 p){ return vec4(dFdx(p),dFdy(p)); }`;

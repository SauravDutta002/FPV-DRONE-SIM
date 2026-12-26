import * as THREE from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';

/*
 * Packs pictures into the block formats desktop graphics chips read directly (BC1, BC3), on the chip itself while the
 * game loads. They take an eighth or a quarter of the memory and are quicker to read, so weak laptops cope better.
 * Every 4 x 4 block keeps two colours along its main direction and picks one of four steps between them per pixel.
 */
const FRAG = `precision highp float; precision highp int; precision highp usampler2D;
  uniform sampler2D t, ta; uniform int lod, flip, hasA; uniform ivec2 at, dim; out uvec4 o;
  vec3 enc(vec3 c){ return mix(c*12.92, 1.055*pow(max(c,vec3(0.)),vec3(1./2.4))-.055, step(vec3(.0031308),c)); }
  uint p565(vec3 c){ uvec3 q = uvec3(clamp(c,0.,1.)*vec3(31.,63.,31.)+.5); return (q.r<<11)|(q.g<<5)|q.b; }
  vec3 u565(uint v){ return vec3(float((v>>11)&31u)/31., float((v>>5)&63u)/63., float(v&31u)/31.); }
  void main(){
    ivec2 B = (ivec2(gl_FragCoord.xy)-at)*4; vec3 c[16]; float a[16]; vec3 mid = vec3(0.), lo = vec3(1.), hi = vec3(0.); float a0 = 0., a1 = 1.;
    for (int i=0;i<16;i++) { ivec2 q = min(B+ivec2(i&3,i>>2), dim-1); if (flip == 1) q.y = dim.y-1-q.y; c[i] = enc(texelFetch(t,q,lod).rgb); mid += c[i]/16.; lo = min(lo,c[i]); hi = max(hi,c[i]); a[i] = hasA == 1 ? texelFetch(ta,q,lod).r : 1.; a0 = max(a0,a[i]); a1 = min(a1,a[i]); }
    vec3 rr = vec3(0.), rg = vec3(0.); for (int i=0;i<16;i++) { vec3 d = c[i]-mid; rr += d*d; rg += d.rrg*d.gbb; }
    vec3 ax = hi-lo+1e-4; for (int i=0;i<4;i++) { ax = vec3(dot(ax,vec3(rr.x,rg.x,rg.y)), dot(ax,vec3(rg.x,rr.y,rg.z)), dot(ax,vec3(rg.y,rg.z,rr.z))); float m = max(abs(ax.x),max(abs(ax.y),abs(ax.z))); if (m < 1e-9) { ax = vec3(.577); break; } ax /= m; } ax = normalize(ax);
    float s0 = 1e3, s1 = -1e3; for (int i=0;i<16;i++) { float k = dot(c[i]-mid,ax); s0 = min(s0,k); s1 = max(s1,k); } float in16 = (s1-s0)/16.;
    uint e0 = p565(mid+ax*(s1-in16)), e1 = p565(mid+ax*(s0+in16)), idx = 0u; if (e0 < e1) { uint x = e0; e0 = e1; e1 = x; }
    vec3 u = u565(e0), v = u565(e1), w = v-u; float L = dot(w,w);
    if (e0 != e1) for (int i=0;i<16;i++) { float k = clamp(dot(c[i]-u,w)/L,0.,1.)*3.; uint n = uint(k+.5); idx |= (n == 0u ? 0u : n == 3u ? 1u : n+1u)<<uint(2*i); }
    uvec2 col = uvec2(e0|(e1<<16), idx); if (hasA == 0) { o = uvec4(col,0u,0u); return; }
    // Coverage: eight steps between the least and most in the block, three bits each across 48 bits
    uint A0 = uint(a0*255.+.5), A1 = uint(a1*255.+.5); uvec2 al = uvec2(A0|(A1<<8), 0u);
    if (A0 != A1) for (int i=0;i<16;i++) { float k = clamp((float(A0)-a[i]*255.)/float(A0-A1),0.,1.)*7.; uint n = uint(k+.5); n = n == 0u ? 0u : n == 7u ? 1u : n+1u; int b = 16+3*i; if (b < 32) { al.x |= n<<uint(b); if (b > 29) al.y |= n>>uint(32-b); } else al.y |= n<<uint(b-32); }
    o = uvec4(al, col);
  }`;

/** null where the chip lacks the formats: phones, mostly. They use smaller plain pictures. */
export function squeezer(renderer) {
  const x = renderer.extensions; if (!x.has('WEBGL_compressed_texture_s3tc') || !x.has('WEBGL_compressed_texture_s3tc_srgb')) return null;
  const mat = new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, uniforms: { t: { value: null }, ta: { value: null }, lod: { value: 0 }, flip: { value: 0 }, hasA: { value: 0 }, at: { value: new THREE.Vector2() }, dim: { value: new THREE.Vector2() } }, vertexShader: 'void main(){ gl_Position = vec4(position.xy,0.,1.); }', fragmentShader: FRAG, depthTest: false, depthWrite: false, blending: THREE.NoBlending }), quad = new FullScreenQuad(mat), u = mat.uniforms;
  const file = async (url) => { const r = await fetch(url); if (!r.ok) throw new Error(`Missing ${url}`); return r.blob(); }, bitmap = (blob, w, h) => createImageBitmap(blob, { colorSpaceConversion: 'none', premultiplyAlpha: 'none', resizeWidth: w, resizeHeight: h });
  const texture = (b, srgb) => { const t = new THREE.Texture(b); t.flipY = false; t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.minFilter = THREE.NearestMipmapNearestFilter; t.magFilter = THREE.NearestFilter; t.generateMipmaps = true; t.needsUpdate = true; return t; };
  return {
    /** files: one [colour, coverage?] pair of addresses per layer. */
    async pack(files, w, h, flip = false) {
      const alpha = !!files[0][1], size = alpha ? 16 : 8, levels = []; for (let a = w, b = h, y = 0; ; a = Math.max(1, a >> 1), b = Math.max(1, b >> 1)) { const bw = Math.ceil(a / 4), bh = Math.ceil(b / 4); levels.push({ width: a, height: b, bw, bh, y, data: new Uint8Array(bw * bh * size * files.length) }); y += bh; if (a === 1 && b === 1) break; }
      const W = levels[0].bw, H = levels.at(-1).y + 1, out = new Uint32Array(W * H * 4), rt = new THREE.WebGLRenderTarget(W, H, { format: THREE.RGBAIntegerFormat, type: THREE.UnsignedIntType, internalFormat: 'RGBA32UI', minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: false, generateMipmaps: false });
      try {
        await files.reduce(async (before, [c, a], layer) => {
          const get = Promise.all([file(c), a ? file(a) : null]); get.catch(() => {}); await before;      // download together, unpack one by one
          const [B, A] = await Promise.all((await get).map((f) => f && bitmap(f, w, h))), t = texture(B, true), ta = A && texture(A, false);
          u.t.value = t; u.ta.value = ta; u.hasA.value = alpha ? 1 : 0; u.flip.value = flip ? 1 : 0; const auto = renderer.autoClear; renderer.autoClear = false;
          levels.forEach((l, i) => { u.lod.value = i; u.at.value.set(0, l.y); u.dim.value.set(l.width, l.height); rt.viewport.set(0, l.y, l.bw, l.bh); renderer.setRenderTarget(rt); quad.render(renderer); });
          renderer.readRenderTargetPixels(rt, 0, 0, W, H, out); renderer.setRenderTarget(null); renderer.autoClear = auto; t.dispose(); ta?.dispose(); B.close(); A?.close(); const n = size / 4;
          for (const l of levels) { const d = new Uint32Array(l.data.buffer, layer * l.bw * l.bh * size, l.bw * l.bh * n); for (let y = 0; y < l.bh; y++) for (let x = 0; x < l.bw; x++) for (let k = 0; k < n; k++) d[(y * l.bw + x) * n + k] = out[((l.y + y) * W + x) * 4 + k]; }
        }, Promise.resolve());
      } finally { rt.dispose(); }
      const t = new THREE.CompressedArrayTexture(levels.map(({ data, width, height }) => ({ data, width, height })), w, h, files.length, alpha ? THREE.RGBA_S3TC_DXT5_Format : THREE.RGB_S3TC_DXT1_Format, THREE.UnsignedByteType);
      t.colorSpace = THREE.SRGBColorSpace; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.needsUpdate = true; t.onUpdate = () => { for (const m of t.mipmaps) m.data = null; }; return t;
    },
    dispose() { mat.dispose(); quad.dispose(); },
  };
}

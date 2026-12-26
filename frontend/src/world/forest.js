import * as THREE from 'three';
import { SCAN } from '../render/scans.js';
import { fbm } from '../core/math.js';
import { ATM, TIME } from '../render/atmosphere.js';
import { HALF, SIZE } from './terrain.js';

/*
 * Trees are scans of real ones (tools/bake-trees.html). Within range each is 256 pictures of its own boughs set where
 * they grew, on its real trunk. Further out it is one picture out of 24, chosen by where the camera is, with surface
 * normals so the sun still shapes it. Species: 0 and 1 fir, 2 oak, 3 slender broadleaf. Add 4 for autumn larch gold.
 */
const TINT = [[2.5, 3.0, 2.6], [2.65, 3.05, 2.5], [1.75, 1.95, 1.45], [2.1, 2.0, 1.5]], GOLD = [2.3, 1.25, 0.5], RUST = [2.35, 0.74, 0.34], OLIVE = [1.0, 0.64, 0.44], TURN = [1.1, 0.84, 0.72], FADE = 12;
const BAYER = 'float dither(vec2 p){ p = floor(p); return fract(52.9829189*fract(dot(p,vec2(.06711056,.00583715)))); }';
const vec = (a) => `vec3(${a.map((v) => v.toFixed(3)).join(',')})`;
const TINTS = `vec3 turnOf(float sp, float c){ float s = mod(sp,4.), q = fract(c*13.7), a = aTone.x; return sp > 3.5 ? ${vec(GOLD)}*mix(vec3(1.), ${vec(TURN)}, a) : mix(vec3(1.), s > 1.5 ? (q < .42 ? ${vec(RUST)} : ${vec(GOLD)}) : q < .30 ? ${vec(GOLD)} : q < .42 ? ${vec(RUST)} : ${vec(OLIVE)}, a); }
vec3 tint(float sp, float c){ float s = mod(sp,4.); vec3 t = s < .5 ? ${vec(TINT[0])} : s < 1.5 ? ${vec(TINT[1])} : s < 2.5 ? ${vec(TINT[2])} : ${vec(TINT[3])}; 
  // In autumn broadleaves turn gold or rust, some of the conifers with them (larch), and the rest dull a little. fill() does the same for near trees
  return t*(.78+.44*c)*mix(vec3(1.06,.98,.86), vec3(.92,1.02,1.1), fract(c*7.3)); }`;
// Leaves pass some light: brightest looking toward the sun, never quite black in shade
const GLOW = '{ vec3 wp = worldAt(); float k = pow(max(dot(normalize(wp-cameraPosition),aSunDir),0.),3.); outgoingLight += diffuseColor.rgb*(aSunCol*(.035+.09*k)*sunAt(wp)+aFog*(.46+.22*(vec4(normal,0.)*viewMatrix).y)); }\n#include <opaque_fragment>';

/** Below this coverage a distant tree pixel is dropped. Without multisampling there is no soft edge to keep. */
export const CUT = { value: 0.02 };

export class Forest {
  constructor(flora, renderer, noise, scans, town = false) {
    this.group = new THREE.Group(); this.R = { value: 60 }; this.T = scans.trees; this.store(flora.trees, town); this.nearTrees(scans); this.farTrees();
    if (flora.rocks.length) this.boulders(flora, scans);
  }

  /** Pack every tree into 20 bytes, sorted by grid cell. */
  store(trees, town) {
    const n = (this.n = Math.round(SIZE / 52)), N = trees.length, S = SIZE / n, cell = new Uint32Array(N), start = (this.start = new Uint32Array(n * n + 1)), P = (this.P = new Float32Array(N * 4)), B = (this.B = new Uint8Array(N * 4));
    trees.forEach((t, i) => { cell[i] = Math.floor((t.z + HALF) / S) * n + Math.floor((t.x + HALF) / S); start[cell[i] + 1]++; }); for (let i = 0; i < n * n; i++) start[i + 1] += start[i]; const at = start.slice();
    trees.forEach((t, i) => { const k = at[cell[i]]++, f = t.c * 9.7 % 1; P.set([t.x, t.y, t.z, t.h * (t.larch && town ? 1.12 : 1)], k * 4); B.set([town ? (t.larch ? (f < 0.68 ? 2 : 3) : f < 0.5 ? 0 : 1) : (f < 0.5 ? 0 : 1) + (t.larch ? 4 : 0), t.yaw / 6.2832 * 255, t.c * 255, (0.88 + (t.c * 5.3 % 1) * 0.34) * 128], k * 4); });
  }

  nearTrees(scans) {
    const { cards, meshes } = this.T, u = { cards: { value: cards }, uT: TIME, uR: this.R }; this.near = [];
    const move = (s, leaf) => s.replace('#include <common>', `#include <common>\nuniform float uT, uR; varying vec2 vTree; ${leaf ? 'attribute vec3 cuv; varying vec3 vCuv;' : ''}`).replace('#include <begin_vertex>', `#include <begin_vertex>
      vec3 ip = instanceMatrix[3].xyz; float ph = ip.x*.21+ip.z*.17; transformed.x += position.y*position.y*.009*sin(uT*1.1+ph)+${leaf ? 'length(position.xz)*.022*sin(uT*2.7+ph+position.y*9.+position.x*7.)' : '0.'}; vTree = vec2(distance(ip.xz, cameraPosition.xz), 0.); ${leaf ? 'vCuv = cuv;' : ''}`);
    const fade = `if (dither(gl_FragCoord.xy) < smoothstep(uR-${FADE}., uR, vTree.x)) discard;`;
    const leafMat = new THREE.MeshLambertMaterial({ side: THREE.DoubleSide, vertexColors: true });
    leafMat.onBeforeCompile = (s) => { Object.assign(s.uniforms, u); s.vertexShader = move(s.vertexShader, true); s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nuniform mediump sampler2DArray cards; uniform float uR; varying vec2 vTree; varying vec3 vCuv; ${BAYER}`)
      .replace('#include <map_fragment>', `${fade} vec4 tx = texture(cards, vCuv, -.7); if (tx.a < .36) discard; diffuseColor.rgb *= tx.rgb;`).replace('#include <normal_fragment_begin>', 'vec3 normal = normalize(vNormal); vec3 nonPerturbedNormal = normal; float faceDirection = 1.;').replace('#include <opaque_fragment>', GLOW); };
    const woodMat = new THREE.MeshLambertMaterial({ map: scans.bark, vertexColors: true, side: THREE.DoubleSide }); woodMat.onBeforeCompile = (s) => { Object.assign(s.uniforms, u); s.vertexShader = move(s.vertexShader, false); s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nuniform float uR; varying vec2 vTree; ${BAYER}`).replace('#include <map_fragment>', `${fade}\n#include <map_fragment>`).replace('#include <opaque_fragment>', '{ vec3 wn = (vec4(normal,0.)*viewMatrix).xyz; outgoingLight += diffuseColor.rgb*aFog*(.42+.20*wn.y); }\n#include <opaque_fragment>'); };
    const depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, side: THREE.DoubleSide }); depth.onBeforeCompile = (s) => { Object.assign(s.uniforms, u); s.vertexShader = move(s.vertexShader, true); s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform mediump sampler2DArray cards; varying vec2 vTree; varying vec3 vCuv;').replace('#include <map_fragment>', 'if (texture(cards, vCuv).a < .4) discard;'); };
    this.mats = [leafMat, woodMat, depth];
    this.geo = meshes.map((m, k) => {
      const P = [], N = [], U = [], C = [], I = [], G = 16, e = 0.02 / G, q = m.cards;
      q.forEach((c, i) => {
        if (!c) return; const o = P.length / 3, ao = c[9], x0 = (i % G) / G, y0 = 1 - (Math.floor(G - 1 - Math.floor(i / G)) + 1) / G;
        for (const [a, b] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
          const x = c[0] + c[3] * a + c[6] * b, y = c[1] + c[4] * a + c[7] * b, z = c[2] + c[5] * a + c[8] * b, n = new THREE.Vector3(x / m.C[0], (y - m.C[1]) / m.C[2] * 0.8 + 0.35, z / m.C[0]).normalize();
          P.push(x, y, z); N.push(n.x, n.y, n.z); U.push(x0 + e + (a + 1) / 2 * (1 / G - 2 * e), y0 + e + (b + 1) / 2 * (1 / G - 2 * e), k); C.push(ao, ao, ao);
        }
        I.push(o, o + 1, o + 2, o + 1, o + 3, o + 2);
      });
      const leaf = new THREE.BufferGeometry(), wood = new THREE.BufferGeometry(), set = (g, n, a, s) => g.setAttribute(n, new THREE.Float32BufferAttribute(a, s)); set(leaf, 'position', P, 3); set(leaf, 'normal', N, 3); set(leaf, 'cuv', U, 3); set(leaf, 'color', C, 3); leaf.setIndex(I);
      const w = m.wood, wu = [], wc = [], col = k < 2 ? [0.62, 0.52, 0.44] : [0.92, 0.84, 0.74]; for (let i = 0; i < w.p.length; i += 3) { wu.push(Math.atan2(w.n[i + 2], w.n[i]) * 0.5, w.p[i + 1] * 11); const s = 0.55 + 0.45 * Math.min(1, w.p[i + 1] * 4); wc.push(col[0] * s, col[1] * s, col[2] * s); } set(wood, 'position', w.p, 3); set(wood, 'normal', w.n, 3); set(wood, 'uv', wu, 2); set(wood, 'color', wc, 3); wood.setIndex(w.i);
      return [leaf, wood];
    });
  }
  /** Meshes sized for the current view range. */
  allocate(range) {
    for (const m of this.near) { this.group.remove(m.leaf, m.wood); m.leaf.dispose(); m.wood.dispose(); }
    const cap = Math.min(2600, Math.ceil(Math.PI * (range + 10) ** 2 / 85));
    this.near = this.geo.map(([a, b]) => {
      const im = (g, mat) => { const m = new THREE.InstancedMesh(g, mat, cap); m.count = 0; m.frustumCulled = false; m.castShadow = m.receiveShadow = true; m.matrixAutoUpdate = false; m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); this.group.add(m); return m; };
      const leaf = im(a, this.mats[0]), wood = im(b, this.mats[1]), e = { leaf, wood, cap, n: 0, shade: 0 }; leaf.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3), 3); leaf.instanceColor.setUsage(THREE.DynamicDrawUsage); wood.instanceMatrix = leaf.instanceMatrix; leaf.customDepthMaterial = this.mats[2];
      // Only trees inside the shadow map are drawn into it; they come first in the buffer
      for (const m of [leaf, wood]) { m.onBeforeShadow = () => { m.count = e.shade; }; m.onAfterShadow = () => { m.count = e.n; }; } return e;
    });
    this.range = range; this.at = null;
  }
  fill(cam) {
    const { n, start, P, B } = this, S = SIZE / n, r = this.range + 7, i0 = (v) => Math.max(0, Math.min(n - 1, Math.floor((v + HALF) / S))); this.at = cam.clone(); for (const e of this.near) e.n = e.shade = 0;
    for (const pass of [0, 1]) {
      for (let j = i0(cam.z - r); j <= i0(cam.z + r); j++) for (let i = i0(cam.x - r); i <= i0(cam.x + r); i++) for (let k = start[j * n + i]; k < start[j * n + i + 1]; k++) {
        const o = k * 4, dx = P[o] - cam.x, dz = P[o + 2] - cam.z, d = dx * dx + dz * dz; if (d > r * r || (d < 2500 ? 0 : 1) !== pass) continue;
        const sp = B[o], e = this.near[sp % 4]; if (e.n >= e.cap) continue; const h = P[o + 3], w = h * B[o + 3] / 128, a = B[o + 1] / 255 * 6.2832, c = Math.cos(a) * w, s = Math.sin(a) * w, q = B[o + 2] / 255, T = TINT[sp % 4], g = 0.78 + 0.44 * q, f = q * 7.3 % 1, v = q * 13.7 % 1, A = ATM.aTone.value[0], G = sp > 3 ? GOLD.map((k, i) => k * (1 + (TURN[i] - 1) * A)) : (sp > 1 ? (v < 0.42 ? RUST : GOLD) : v < 0.3 ? GOLD : v < 0.42 ? RUST : OLIVE).map((k) => 1 + (k - 1) * A);
        e.leaf.instanceMatrix.array.set([c, 0, -s, 0, 0, h, 0, 0, s, 0, c, 0, P[o], P[o + 1], P[o + 2], 1], e.n * 16); e.leaf.instanceColor.array.set([T[0] * G[0] * g * (1.06 - 0.14 * f), T[1] * G[1] * g * (0.98 + 0.04 * f), T[2] * G[2] * g * (0.86 + 0.24 * f)], e.n * 3); e.n++;
      }
      if (!pass) for (const e of this.near) e.shade = e.n;
    }
    // Nearest blocks first, so trees hidden behind them cost little
    for (const m of this.far) m.renderOrder = 1 + Math.min(3, Math.max(0, m.geometry.boundingSphere.center.distanceTo(cam) - m.geometry.boundingSphere.radius) / 1500);
    for (const e of this.near) { e.leaf.count = e.wood.count = e.n; e.leaf.instanceMatrix.needsUpdate = e.leaf.instanceColor.needsUpdate = true; }
  }

  farTrees() {
    const { far, normals, meshes } = this.T, { n, start, P, B } = this, F = (a) => a.map((v) => v.toFixed(4)).join(',');
    const m = new THREE.MeshLambertMaterial({ side: THREE.DoubleSide, alphaToCoverage: true });
    m.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, { far: { value: far }, nrm: { value: normals }, uR: this.R, uCut: CUT });
      s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>
        attribute vec4 pA, pB; uniform float uR; uniform vec2 aTone; varying vec3 vF; varying vec2 vRot; varying vec3 vTint, vTurn; varying float vDs; ${TINTS}
        const float WD[4] = float[4](${F(meshes.map((q) => q.W))}); const vec3 HH[4] = vec3[4](${meshes.map((q) => `vec3(${F(q.half)})`).join(',')});`)
        .replace('#include <begin_vertex>', `
          float sp = floor(pB.x*255.+.5), H = pA.w, yaw = pB.y*6.2832; int id = int(mod(sp,4.)); vec3 mid = pA.xyz+vec3(0.,.5*H,0.), V = cameraPosition-mid; vDs = length(V.xz); V = normalize(V);
          float el = asin(clamp(V.y,-1.,1.))*57.3+(pB.z-.5)*14., row = el < 21. ? 0. : el < 53. ? 1. : 2., col = mod(floor((atan(V.x,V.z)-yaw)/.785398+.5),8.); vec3 rt = normalize(vec3(V.z,0.,-V.x)), up = cross(V,rt);
          vec2 q = uv*2.-1.; float hh = row < .5 ? HH[id].x : row < 1.5 ? HH[id].y : HH[id].z;
          vec3 transformed = (mid+rt*q.x*WD[id]*H*pB.w*1.992+up*q.y*hh*H)*step(uR-${FADE}., vDs);
          vF = vec3((col+uv.x)/8., (row+uv.y)/3., float(id)); vRot = vec2(cos(yaw),sin(yaw)); vTint = tint(sp, pB.z); vTurn = turnOf(sp, pB.z);`);
      s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nuniform mediump sampler2DArray far, nrm; uniform float uR, uCut; varying vec3 vF, vTint, vTurn; varying vec2 vRot; varying float vDs; ${BAYER}`)
        .replace('#include <map_fragment>', `if (dither(gl_FragCoord.xy) >= smoothstep(uR-${FADE}., uR, vDs)) discard; vec4 tx = texture(far, vF, -.5); float al = clamp((tx.a-.30)/max(fwidth(tx.a),.10)+.5, 0., 1.); if (al < uCut) discard; diffuseColor = vec4(tx.rgb*vTint*mix(vec3(.62,.60,.58), vTurn, smoothstep(-.10,.08,(tx.g-tx.r)/max(tx.g,.01))), al);`)
        .replace('#include <normal_fragment_begin>', 'vec3 nl = texture(nrm, vF).xyz*2.-1.; nl.xz = vec2(nl.x*vRot.x+nl.z*vRot.y, -nl.x*vRot.y+nl.z*vRot.x); vec3 normal = normalize((viewMatrix*vec4(nl,0.)).xyz); vec3 nonPerturbedNormal = normal; float faceDirection = 1.;')
        .replace('#include <opaque_fragment>', GLOW);
    };
    // One draw per block of cells, so what is behind the camera is skipped
    const quad = new THREE.PlaneGeometry(1, 1), b = 7; quad.translate(0.5, 0.5, 0); this.far = [];
    for (let J = 0; J < n; J += b) for (let I = 0; I < n; I += b) {
      let N = 0; const row = []; for (let j = J; j < Math.min(n, J + b); j++) { const a = start[j * n + I], z = start[j * n + Math.min(n, I + b)]; if (z > a) { row.push([a, z]); N += z - a; } } if (!N) continue;
      const A = new Float32Array(N * 4), C = new Uint8Array(N * 4), g = new THREE.InstancedBufferGeometry(), box = new THREE.Box3(), v = new THREE.Vector3(); let k = 0; for (const [a, z] of row) { A.set(P.subarray(a * 4, z * 4), k * 4); C.set(B.subarray(a * 4, z * 4), k * 4); k += z - a; } for (let i = 0; i < N; i++) box.expandByPoint(v.fromArray(A, i * 4));
      g.index = quad.index; g.setAttribute('position', quad.attributes.position); g.setAttribute('normal', quad.attributes.normal); g.setAttribute('uv', quad.attributes.uv); g.setAttribute('pA', new THREE.InstancedBufferAttribute(A, 4)); g.setAttribute('pB', new THREE.InstancedBufferAttribute(C, 4, true)); g.instanceCount = N; g.boundingSphere = box.expandByScalar(24).getBoundingSphere(new THREE.Sphere());
      const q = new THREE.Mesh(g, m); q.matrixAutoUpdate = false; this.group.add(q); this.far.push(q);
    }
  }

  boulders(flora, scans) {
    const M = new THREE.Matrix4(), col = new THREE.Color();
    const rockMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9 });
    rockMat.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, { dA: { value: scans.diff }, nA: { value: scans.nor } });
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vP, vPN;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvP = (instanceMatrix*vec4(position,1.)).xyz; vPN = normalize(mat3(instanceMatrix)*normal);');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vP, vPN; ${SCAN}`).replace('#include <color_fragment>', `#include <color_fragment>
        vec3 w = pow(abs(normalize(vPN)),vec3(5.)); w /= w.x+w.y+w.z; vec3 r = scan(3,vP.zy*.3,grad(vP.zy)*.3)*w.x+scan(3,vP.xz*.3,grad(vP.xz)*.3)*w.y+scan(3,vP.xy*.3,grad(vP.xy)*.3)*w.z; diffuseColor.rgb *= r*vec3(.22,.21,.195); ${flora.rocks[0].pale ? '' : 'diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.07,.085,.03)*r, smoothstep(.72,.95,vPN.y)*.55);'}`)
        .replace('#include <normal_fragment_maps>', `{ vec2 a = relief(3,vP.zy*.3,grad(vP.zy)*.3), b = relief(3,vP.xz*.3,grad(vP.xz)*.3), c = relief(3,vP.xy*.3,grad(vP.xy)*.3); vec3 g = w.x*vec3(0.,a.y,a.x)+w.y*vec3(b.x,0.,b.y)+w.z*vec3(c.x,c.y,0.); normal = normalize((viewMatrix*vec4(normalize(vPN+g*1.1),0.)).xyz); }`);
    };
    for (let v = 0; v < 3; v++) {
      const g = new THREE.IcosahedronGeometry(1, 2), p = g.attributes.position;
      for (let i = 0; i < p.count; i++) {
        const x = p.getX(i), y = p.getY(i), z = p.getZ(i), n = 0.82 + 0.5 * fbm(x * 1.3 + v * 9, z * 1.3 + y * 1.7, 3, v) + 0.1 * Math.abs(fbm(x * 4 + y * 3, z * 4, 2, 4));
        p.setXYZ(i, x * n, y * n * 0.72, z * n);
      }
      g.computeVertexNormals();
      const list = flora.rocks.filter((r) => r.v === v), im = new THREE.InstancedMesh(g, rockMat, list.length);
      list.forEach((r, i) => { M.makeRotationY(r.yaw).scale(new THREE.Vector3(r.r * 1.15, r.r, r.r)).setPosition(r.x, r.y, r.z); im.setMatrixAt(i, M); im.setColorAt(i, col.setScalar((0.65 + (r.yaw % 1) * 0.5) * (r.pale ? 1.7 : 1))); });
      im.castShadow = im.receiveShadow = true; this.group.add(im);
    }
  }

  update(cam, range) {
    this.R.value = range; if (this.tone !== ATM.aTone.value[0]) { this.tone = ATM.aTone.value[0]; this.at = null; } if (this.range !== range) this.allocate(range);
    if (!this.at || (this.at.x - cam.x) ** 2 + (this.at.z - cam.z) ** 2 > 36) this.fill(cam);
  }
  dispose() { for (const m of this.mats) m.dispose(); for (const [a, b] of this.geo) { a.dispose(); b.dispose(); } }
}

import * as THREE from 'three';
import { LIT } from '../render/atmosphere.js';

const RINGS = 80, SIDE = 640;
/** Real relief from the edge of the map out to 130 km: the plains on one side, the snow peaks on the other. */
export class Horizon {
  constructor(buffer, base) {
    const s = new Float32Array(buffer, 0, RINGS), ring = new Float32Array(buffer, RINGS * 4, SIDE * 2), N = RINGS * SIDE; let o = RINGS * 4 + SIDE * 8;
    const e = new Uint16Array(buffer, o, N); o += N * 2; const cls = [0, 1, 2].map((i) => new Uint8Array(buffer, o + i * N, N)), P = new Float32Array(N * 3), C = new Uint8Array(N * 4), I = new Uint32Array((RINGS - 1) * SIDE * 6); let ni = 0;
    for (let r = 0; r < RINGS; r++) for (let i = 0; i < SIDE; i++) {
      const k = r * SIDE + i, x = s[r] * ring[i * 2], z = s[r] * ring[i * 2 + 1]; P.set([x, e[k] - base - (x * x + z * z) / 14.8e6, z], k * 3);   // Earth's curve, eased by refraction
      C.set([cls[0][k], cls[1][k], Math.max(cls[2][k], 255 * Math.min(1, Math.max(0, (e[k] - 3300) / 900))), Math.min(255, e[k] / 26)], k * 4);
      if (r < RINGS - 1) { const j = (i + 1) % SIDE, a = k, b = r * SIDE + j, c = a + SIDE, d = b + SIDE; I.set([a, b, c, b, d, c], ni); ni += 6; }
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(P, 3)); g.setAttribute('cls', new THREE.BufferAttribute(C, 4, true)); g.setIndex(new THREE.BufferAttribute(I, 1)); g.computeVertexNormals();
    // Rings are far apart at distance: check the winding once, so normals face up
    if (g.attributes.normal.getY(5 * SIDE + 3) < 0) { for (let i = 0; i < I.length; i += 3) [I[i], I[i + 1]] = [I[i + 1], I[i]]; g.index.needsUpdate = true; g.computeVertexNormals(); }
    const m = new THREE.MeshLambertMaterial({ color: 0xffffff });
    m.onBeforeCompile = (sh) => {
      sh.uniforms.uLit = LIT;
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 cls; varying vec4 vC; varying vec3 vW, vN;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvC = cls; vW = position; vN = normal;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec4 vC; varying vec3 vW, vN; uniform float uLit; float h2(vec2 p){ vec3 q = fract(vec3(p.xyx)*.1031); q += dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }')
        .replace('#include <color_fragment>', `
          float n1 = texture2D(aNoise, vW.xz*.00031).r, n2 = texture2D(aNoise, vW.xz*.0043).g, n3 = texture2D(aNoise, vW.xz*.000047).r;
          vec3 c = mix(vec3(.135,.128,.066), vec3(.085,.105,.042), n1); c = mix(c, vec3(.034,.052,.022)*(.7+.6*n2), smoothstep(.25,.7,vC.r+(n2-.5)*.5)); c = mix(c, vec3(.19,.18,.165)*(.7+.6*n2), smoothstep(.2,.7,vC.g+(n2-.5)*.4)*.8);
          float steep = 1.-normalize(vN).y; c = mix(c, vec3(.15,.14,.13)*(.7+.6*n2), smoothstep(.22,.42,steep+(n2-.5)*.2)*(.35+.65*smoothstep(.4,.6,vC.a)));
          c = mix(c, vec3(.80,.84,.90), smoothstep(.45,.7,vC.b+(n1-.5)*.5-steep*.35)*step(.2,vC.a)); c = mix(c, vec3(.075,.21,.195), smoothstep(.3,.6,vC.b)*step(vC.a,.2)); diffuseColor.rgb = c;`)
        .replace('#include <opaque_fragment>', `
          if (uLit > .02 && vC.g+vC.r*.05 > .03) {
            // Town lights: one lamp per cell, cells growing with distance so they stay about a pixel or two wide
            float D = length(vViewPosition), cell = exp2(floor(log2(max(D*.0042,14.)))); vec2 q = vW.xz/cell, id = floor(q); float r = h2(id), on = step(r, vC.g*.85+.012), d = length(fract(q)-.5-(vec2(h2(id+7.),h2(id+13.))-.5)*.6);
            outgoingLight += uLit*on*smoothstep(.34,.0,d)*mix(vec3(1.,.55,.20), vec3(1.,.86,.62), step(.6,fract(r*91.)))*(1.4+3.*fract(r*37.)) + uLit*vC.g*vec3(.10,.052,.02);
          }\n#include <opaque_fragment>`);
    };
    this.mesh = new THREE.Mesh(g, m); this.mesh.frustumCulled = false; this.mesh.matrixAutoUpdate = false; this.mesh.renderOrder = 6;
  }
}

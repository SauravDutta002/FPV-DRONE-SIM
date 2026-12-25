import * as THREE from 'three';
import { SCAN } from '../render/scans.js';
import { fbm, rng } from '../core/math.js';
import { TIME } from '../render/atmosphere.js';
import { HALF, SIZE } from './terrain.js';

/** Unit-height conifer. Normals point away from the trunk so the crown shades as one volume. */
function conifer(seed, sparse) {
  const R = rng(seed), P = [], N = [], U = [], C = [], I = [], whorls = sparse ? 19 : 26;
  for (let w = 0; w < whorls; w++) {
    const t = w / (whorls - 1), y = 0.13 + 0.84 * t ** 0.92, len = (0.235 * (1 - t) ** 0.82 + 0.022) * (0.86 + R() * 0.28), n = t > 0.9 ? 4 : sparse ? 5 : 6, a0 = R() * 6.28;
    for (let k = 0; k < n; k++) {
      const a = a0 + k / n * 6.283 + (R() - 0.5) * 0.5, l = len * (0.78 + R() * 0.44), dx = Math.cos(a), dz = Math.sin(a), wd = l * 0.4;
      const droop = -(0.34 - t * 0.72) * l, o = P.length / 3, sh = 0.6 + 0.4 * t;
      for (const [u, e, d] of [[0, 0, 0.05], [0.55, 1, 0.35], [1, 0.75, 1]]) for (const s of [-1, 1]) {
        P.push(dx * l * u - dz * wd * s, y + droop * d - Math.abs(s) * wd * 0.22 * e, dz * l * u + dx * wd * s);
        N.push(dx * 0.75 - dz * s * 0.35, 0.72, dz * 0.75 + dx * s * 0.35); U.push(u, s * 0.5 + 0.5);
        const c = sh * (0.5 + 0.62 * u); C.push(c, c, c);
      }
      I.push(o, o + 1, o + 2, o + 1, o + 3, o + 2, o + 2, o + 3, o + 4, o + 3, o + 5, o + 4);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2)); g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3)); g.setIndex(I);
  return g;
}

export class Forest {
  constructor(flora, renderer, noise, scans) {
    this.group = new THREE.Group(); this.cells = []; this.R = { value: 90 };
    const map = scans.bough;
    const sway = (m) => { m.onBeforeCompile = (s) => {
      s.uniforms.uT = TIME; s.uniforms.uR = this.R;
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform float uT, uR;').replace('#include <begin_vertex>', `#include <begin_vertex>
        #ifdef USE_INSTANCING
        float ph = instanceMatrix[3].x*.21+instanceMatrix[3].z*.17; transformed.x += position.y*position.y*.011*sin(uT*1.1+ph)+length(position.xz)*.03*sin(uT*2.7+ph+position.y*9.);
        transformed *= step(distance(instanceMatrix[3].xz, cameraPosition.xz), uR);
        #endif`);
      s.fragmentShader = s.fragmentShader.replace('#include <normal_fragment_begin>', 'vec3 normal = normalize(vNormal); vec3 nonPerturbedNormal = normal; float faceDirection = 1.;')
        // Needles pass some sun: keeps the shaded side from going black
        .replace('#include <opaque_fragment>', '{ vec3 wp = worldAt(); float k = pow(max(dot(normalize(wp-cameraPosition),aSunDir),0.),3.); outgoingLight += diffuseColor.rgb*aSunCol*(.05+.10*k)*sunAt(wp); }\n#include <opaque_fragment>');
    }; return m; };
    const leaf = sway(new THREE.MeshLambertMaterial({ map, alphaTest: 0.42, side: THREE.DoubleSide, vertexColors: true }));
    const bark = new THREE.MeshLambertMaterial({ map: scans.bark, color: 0xb0a598 });
    const trunk = new THREE.CylinderGeometry(0.0035, 0.02, 1, 7, 1, true); trunk.translate(0, 0.5, 0); { const u = trunk.attributes.uv; for (let i = 0; i < u.count; i++) u.setXY(i, u.getX(i) * 2, u.getY(i) * 14); }
    const kinds = [conifer(3, false), conifer(8, true)];
    const far = kinds.map((k) => this.card(this.impostor(k, trunk, map, renderer)));
    // One upright card per distant tree, turned to the camera in the vertex shader
    const quad = new THREE.PlaneGeometry(1, 1.04); quad.translate(0, 0.5, 0);
    const M = new THREE.Matrix4(), E = new THREE.Euler(), V = new THREE.Vector3(), col = new THREE.Color();
    const tint = (t) => (t.larch ? col.setRGB(1.75 + t.c * 0.5, 1.12 + t.c * 0.3, 0.46) : col.setRGB(0.62 + t.c * 0.36, 0.8 + t.c * 0.22, 0.72 + t.c * 0.2));
    const group = (n) => { const S = SIZE / n, m = new Map(); for (const t of flora.trees) { const k = Math.floor((t.x + HALF) / S) * n + Math.floor((t.z + HALF) / S); if (!m.has(k)) m.set(k, []); m.get(k).push(t); } return [...m.values()]; };
    const make = (geo, mat, list, colour, near) => {
      const im = new THREE.InstancedMesh(geo, mat, list.length);
      list.forEach((t, i) => {
        const w = t.h * (0.88 + t.c * 0.3);
        if (near) { E.set((t.c - 0.5) * 0.05, t.yaw, (t.c * 7 % 1 - 0.5) * 0.05); M.makeRotationFromEuler(E); } else M.identity();
        im.setMatrixAt(i, M.scale(V.set(w, t.h, w)).setPosition(t.x, t.y, t.z)); if (colour) im.setColorAt(i, tint(t));
      });
      im.computeBoundingSphere(); im.castShadow = im.receiveShadow = near; im.matrixAutoUpdate = false; return im;
    };
    for (const list of group(28)) {
      const g = new THREE.Group(); g.visible = false; g.add(make(trunk, bark, list, false, true));
      for (const l of [false, true]) { const s = list.filter((t) => t.larch === l); if (s.length) g.add(make(kinds[+l], leaf, s, true, true)); }
      this.cells.push({ x: list.reduce((a, t) => a + t.x, 0) / list.length, z: list.reduce((a, t) => a + t.z, 0) / list.length, g }); this.group.add(g);
    }
    for (const list of group(8)) for (const l of [false, true]) { const s = list.filter((t) => t.larch === l); if (s.length) this.group.add(make(quad, far[+l], s, true, false)); }

    // Boulders
    const rockMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9 });
    rockMat.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, { dA: { value: scans.diff }, nA: { value: scans.nor } });
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vP, vPN;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvP = (instanceMatrix*vec4(position,1.)).xyz; vPN = normalize(mat3(instanceMatrix)*normal);');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vP, vPN; ${SCAN}`).replace('#include <color_fragment>', `#include <color_fragment>
        vec3 w = pow(abs(normalize(vPN)),vec3(5.)); w /= w.x+w.y+w.z; vec3 r = scan(3,vP.zy*.3,grad(vP.zy)*.3)*w.x+scan(3,vP.xz*.3,grad(vP.xz)*.3)*w.y+scan(3,vP.xy*.3,grad(vP.xy)*.3)*w.z; diffuseColor.rgb *= r*vec3(.22,.21,.195); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.07,.085,.03)*r, smoothstep(.72,.95,vPN.y)*.55);`)
        .replace('#include <normal_fragment_maps>', `{ vec2 a = relief(3,vP.zy*.3,grad(vP.zy)*.3), b = relief(3,vP.xz*.3,grad(vP.xz)*.3), c = relief(3,vP.xy*.3,grad(vP.xy)*.3); vec3 g = w.x*vec3(0.,a.y,a.x)+w.y*vec3(b.x,0.,b.y)+w.z*vec3(c.x,c.y,0.); normal = normalize((viewMatrix*vec4(normalize(vPN+g*1.1),0.)).xyz); }`);
    };
    for (let v = 0; v < 3; v++) {
      const g = new THREE.IcosahedronGeometry(1, 3), p = g.attributes.position;
      for (let i = 0; i < p.count; i++) {
        const x = p.getX(i), y = p.getY(i), z = p.getZ(i), n = 0.82 + 0.5 * fbm(x * 1.3 + v * 9, z * 1.3 + y * 1.7, 3, v) + 0.1 * Math.abs(fbm(x * 4 + y * 3, z * 4, 2, 4));
        p.setXYZ(i, x * n, y * n * 0.72, z * n);
      }
      g.computeVertexNormals();
      const list = flora.rocks.filter((r) => r.v === v), im = new THREE.InstancedMesh(g, rockMat, list.length);
      list.forEach((r, i) => { M.makeRotationY(r.yaw).scale(new THREE.Vector3(r.r * 1.15, r.r, r.r)).setPosition(r.x, r.y, r.z); im.setMatrixAt(i, M); im.setColorAt(i, col.setScalar(0.65 + (r.yaw % 1) * 0.5)); });
      im.castShadow = im.receiveShadow = true; this.group.add(im);
    }
  }

  /** Bakes the full tree into a small texture for distant cards. */
  impostor(geo, trunk, map, renderer) {
    const rt = new THREE.WebGLRenderTarget(320, 512, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, samples: 4 });
    const s = new THREE.Scene(), cam = new THREE.OrthographicCamera(-0.3, 0.3, 1.02, -0.02, 0.1, 5);
    cam.position.z = 2;
    s.add(new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map, alphaTest: 0.2, side: THREE.DoubleSide, vertexColors: true })), new THREE.Mesh(trunk, new THREE.MeshBasicMaterial({ color: 0x3a3d26 })));
    const old = renderer.getClearColor(new THREE.Color()), a = renderer.getClearAlpha();
    renderer.setClearColor(new THREE.Color(0.1, 0.14, 0.09), 0); renderer.setRenderTarget(rt); renderer.clear(); renderer.render(s, cam);
    renderer.setRenderTarget(null); renderer.setClearColor(old, a);
    rt.texture.anisotropy = 4; return rt.texture;
  }

  /** Distant tree: shaded as a rounded crown, so it has a sunlit and a shaded side. */
  card(map) {
    const m = new THREE.MeshLambertMaterial({ map, alphaTest: 0.01, alphaToCoverage: true, side: THREE.DoubleSide });
    m.onBeforeCompile = (s) => {
      s.uniforms.uR = this.R;
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform float uR; varying vec3 vRt, vTo; varying float vX;').replace('#include <begin_vertex>', `
        vec3 toC = cameraPosition-instanceMatrix[3].xyz; float dH = length(toC.xz); vec3 fw = vec3(toC.x/dH,0.,toC.z/dH), rt = vec3(fw.z,0.,-fw.x);
        float up = clamp(toC.y/length(toC),0.,1.); vX = position.x*2.; vRt = rt; vTo = fw;
        vec3 transformed = (rt*position.x*.6 + vec3(0.,position.y,0.) - fw*position.y*up*.42)*step(uR,dH);`);
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vRt, vTo; varying float vX;')
        .replace('#include <map_fragment>', 'vec4 tx = texture2D(map, vMapUv, -.6); tx.a = clamp((tx.a-.24)/max(fwidth(tx.a),.08)+.5, 0., 1.); diffuseColor *= tx; diffuseColor.rgb *= mix(.8,1.5,smoothstep(0.,.8,vMapUv.y));')
        .replace('#include <normal_fragment_begin>', 'float sx = clamp(vX*1.7,-.95,.95); vec3 normal = normalize((viewMatrix*vec4(vRt*sx + vTo*sqrt(1.-sx*sx)*.75 + vec3(0.,.55,0.),0.)).xyz); vec3 nonPerturbedNormal = normal; float faceDirection = 1.;')
        .replace('#include <opaque_fragment>', 'outgoingLight += diffuseColor.rgb*aSunCol*.045*sunAt(worldAt());\n#include <opaque_fragment>');
    };
    return m;
  }

  update(cam, range) {
    this.R.value = range;
    for (const c of this.cells) c.g.visible = Math.hypot(c.x - cam.x, c.z - cam.z) < range + 72;
  }
}

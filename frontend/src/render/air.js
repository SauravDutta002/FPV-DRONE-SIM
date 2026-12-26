import * as THREE from 'three';
import { ATM, TIME } from './atmosphere.js';

const BOX = 26, V = (x) => x.toFixed(1);

/**
 * What hangs in the air around the camera: leaves coming down in autumn and dust that catches the low sun.
 * Every speck wraps around the camera, so a few hundred are enough anywhere. The downwash of a low drone throws leaves outward.
 */
export class Air {
  constructor(leaves, motes) {
    this.group = new THREE.Group(); this.u = { uT: TIME, uCam: { value: new THREE.Vector3() }, uDrone: { value: new THREE.Vector4() }, uH: { value: 800 }, uFloor: { value: 0 }, ...ATM };
    const seeds = (n) => { const a = new Float32Array(n * 4); for (let i = 0; i < a.length; i++) a[i] = Math.random(); return a; };
    const wrap = `uniform float uT, uFloor; uniform vec3 uCam; uniform vec4 uDrone; vec3 around(vec3 p){ return uCam+mod(p-uCam+${V(BOX / 2)}, ${V(BOX)})-${V(BOX / 2)}; }`;
    const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, -0.6, 1, 0, -0.6, -1, 0, 0.6, 1, 0, 0.6], 3)); g.setIndex([0, 1, 2, 1, 3, 2]); g.setAttribute('s', new THREE.InstancedBufferAttribute(seeds(leaves), 4)); g.instanceCount = leaves;
    const leaf = new THREE.ShaderMaterial({ side: THREE.DoubleSide, uniforms: this.u, vertexShader: `attribute vec4 s; ${wrap} varying vec2 vQ; varying vec4 vS; varying vec3 vN, vP; uniform vec2 aTone;
      void main(){
        float t = uT*(.55+.5*s.w); vec3 p = around(s.xyz*${V(BOX)}+vec3(uT*.9+sin(t*1.3+s.x*40.)*.7, -t*1.1, uT*.35+cos(t*1.1+s.z*40.)*.7));
        vec3 d = p-uDrone.xyz; float w = uDrone.w*exp(-dot(d.xz,d.xz)*.35)*smoothstep(1.2,-.6,d.y); p.xz += normalize(d.xz+1e-3)*w*1.6; p.y += w*.35;
        float a = t*2.3+s.y*20., b = t*3.1+s.x*20.; mat3 R = mat3(cos(a),0.,-sin(a),0.,1.,0.,sin(a),0.,cos(a))*mat3(1.,0.,0.,0.,cos(b),sin(b),0.,-sin(b),cos(b));
        float far = distance(p,uCam), size = (.026+.028*s.w)*step(s.x,aTone.x)*step(uFloor,p.y)*smoothstep(${V(BOX / 2)},${V(BOX / 2 - 3)},far)*smoothstep(.35,.9,far);
        vQ = position.xz*vec2(1.,1.667); vS = s; vN = R*vec3(0.,1.,0.); vP = p+R*position*size; gl_Position = projectionMatrix*viewMatrix*vec4(vP,1.); }`,
    fragmentShader: `varying vec2 vQ; varying vec4 vS; varying vec3 vN, vP; uniform vec3 aSunDir, aSunCol, aFog;
      void main(){ float w = (1.-vQ.x*vQ.x)*(.75+.25*vQ.x); if (abs(vQ.y) > w) discard; vec3 c = mix(vec3(.52,.24,.045), vec3(.42,.10,.03), step(.55,vS.z)); c = mix(c, vec3(.55,.38,.06), step(.8,vS.y)); c *= .75+.35*smoothstep(.0,.12,abs(vQ.y));
        float n = dot(normalize(vN),aSunDir), back = pow(max(dot(normalize(vP-cameraPosition),aSunDir),0.),4.); gl_FragColor = vec4(c*(aSunCol*(.05+.14*abs(n)+.28*back)+aFog*.5),1.); }` });
    this.leaves = new THREE.Mesh(g, leaf); this.thin = (k) => { g.instanceCount = Math.round(leaves * k); this.motes.geometry.setDrawRange(0, Math.round(motes * k)); };
    const q = new THREE.BufferGeometry(); q.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(motes * 3), 3)); q.setAttribute('s', new THREE.BufferAttribute(seeds(motes), 4));
    const dust = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: this.u, vertexShader: `attribute vec4 s; ${wrap} uniform float uH; uniform vec3 aSunDir, aSunCol; varying vec3 vC;
      void main(){ float t = uT*.25; vec3 p = around(s.xyz*${V(BOX)}+vec3(uT*.5+sin(t+s.w*30.), .4*sin(t*1.7+s.x*30.), cos(t*.9+s.y*30.))); float far = distance(p,uCam), k = pow(max(dot(normalize(p-uCam),aSunDir),0.),3.);
        gl_Position = projectionMatrix*viewMatrix*vec4(p,1.); gl_PointSize = clamp(uH*(.004+.006*s.w)/max(far,.5),1.,7.); vC = aSunCol*(.004+.075*k)*smoothstep(${V(BOX / 2)},4.,far)*smoothstep(.5,1.5,far); }`,
    fragmentShader: 'varying vec3 vC; void main(){ float r = length(gl_PointCoord-.5)*2.; if (r > 1.) discard; gl_FragColor = vec4(vC*(1.-r*r),1.); }' });
    this.motes = new THREE.Points(q, dust); for (const m of [this.leaves, this.motes]) { m.frustumCulled = false; m.renderOrder = 11; this.group.add(m); }
    // Soft shade straight below a low drone: the shadow map is too coarse for something this small
    this.blob = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({ transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4, uniforms: { k: { value: 0 } }, vertexShader: 'varying vec2 vQ; void main(){ vQ = uv*2.-1.; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }', fragmentShader: 'varying vec2 vQ; uniform float k; void main(){ float r = dot(vQ,vQ); gl_FragColor = vec4(0.,0.,0., k*exp(-r*3.4)*(1.-smoothstep(.7,1.,r))); }' })); this.blob.renderOrder = 7; this.group.add(this.blob);
  }
  /** wash: motor speed 0..1. floor: ground height under the drone, or null when there is no drone in the scene. */
  update(cam, lens, drone, wash, terrain) {
    const u = this.u; u.uCam.value.copy(cam); u.uH.value = lens; u.uFloor.value = terrain.surface(cam.x, cam.z) - 3; this.leaves.visible = ATM.aTone.value[0] > 0 && !terrain.bare?.(cam.x, cam.z); this.motes.visible = ATM.aSunCol.value[0] > 1;
    if (!drone) { u.uDrone.value.w = 0; this.blob.visible = false; return; }
    const y = terrain.surface(drone.x, drone.z), h = Math.max(0, drone.y - y), b = this.blob; u.uDrone.value.set(drone.x, drone.y, drone.z, wash * Math.max(0, 1 - h / 5));
    b.visible = h < 5 && terrain.depth(drone.x, drone.z) < 0; if (b.visible) { const n = terrain.normal(drone.x, drone.z); b.position.set(drone.x + n[0] * 0.02, y + 0.02, drone.z + n[2] * 0.02); b.quaternion.setFromUnitVectors(b.up, (this._n ||= new THREE.Vector3()).fromArray(n)); b.scale.setScalar(0.42 + h * 0.3); b.material.uniforms.k.value = 0.62 * (1 - h / 5) ** 1.5; }
  }
  dispose() { this.group.traverse((o) => { o.geometry?.dispose(); o.material?.dispose(); }); }
}

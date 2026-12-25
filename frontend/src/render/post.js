import * as THREE from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';

/*
 * Everything after the scene is drawn. The scene goes into one multisampled target; glow and sunbeams are worked out
 * at a quarter size and below; then a single full-size pass applies lens, motion blur, tone, colour and grain.
 */
const VERT = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy,1.,1.); }';
const pass = (uniforms, fragmentShader, extra = {}) => new THREE.ShaderMaterial({ uniforms, vertexShader: VERT, fragmentShader, depthTest: false, depthWrite: false, toneMapped: false, ...extra });
const V = (x = null) => ({ value: x }), V2 = () => ({ value: new THREE.Vector2(0.001, 0.001) });

// Broken or runaway pixels stop here: blurring would smear a single one across the whole screen
const PICK = `varying vec2 vUv; uniform sampler2D t; uniform vec2 px; uniform float th; vec3 ok(vec3 c){ return c.r+c.g+c.b < 1e5 ? clamp(c, 0., 60.) : vec3(0.); }
  void main(){ vec3 s = vec3(0.); float w = 0.; for (int i=0;i<4;i++) { vec3 c = ok(texture2D(t, vUv+px*(vec2(i&1,i>>1)*2.-1.)).rgb); float l = max(c.r,max(c.g,c.b)), k = 1./(1.+l); s += c*k*smoothstep(th*.82, th*1.35, l); w += k; } gl_FragColor = vec4(s/w,1.); }`;
const DOWN = 'varying vec2 vUv; uniform sampler2D t; uniform vec2 px; void main(){ vec3 c = texture2D(t,vUv).rgb*4.; for (int i=0;i<4;i++) c += texture2D(t, vUv+px*(vec2(i&1,i>>1)*2.-1.)).rgb; gl_FragColor = vec4(c*.125,1.); }';
const UP = 'varying vec2 vUv; uniform sampler2D t; uniform vec2 px; uniform float k; void main(){ vec3 c = vec3(0.); for (int i=0;i<4;i++) c += texture2D(t, vUv+px*(vec2(i&1,i>>1)*2.-1.)).rgb*2.; c += texture2D(t,vUv+vec2(px.x*2.,0.)).rgb+texture2D(t,vUv-vec2(px.x*2.,0.)).rgb+texture2D(t,vUv+vec2(0.,px.y*2.)).rgb+texture2D(t,vUv-vec2(0.,px.y*2.)).rgb; gl_FragColor = vec4(c*k/12.,1.); }';
// Sunbeams: drag the bright sky outward from the sun. Trees and ridges in front leave dark gaps
const RAYS = `varying vec2 vUv; uniform sampler2D t; uniform vec2 sun; uniform float asp, amt; void main(){ vec2 d = (sun-vUv)/28.; float w = 1.; vec2 u = vUv; vec3 s = vec3(0.);
  for (int i=0;i<28;i++) { vec3 c = texture2D(t,u).rgb; vec2 q = (u-sun)*vec2(asp,1.); s += min(c,vec3(6.))*w*exp(-dot(q,q)*9.); w *= .964; u += d; } gl_FragColor = vec4(s*amt/28.,1.); }`;
const FINAL = `
  varying vec2 vUv; uniform sampler2D t, glow, rays; uniform float uAspect, uTan, uK, uTime, uAnalog, uBlur, uNoise, uFade, uGlow; uniform mat3 uDelta; uniform vec2 uPx;
  float h(vec2 p){ vec3 q = fract(vec3(p.xyx)*.1031); q += dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
  vec2 lens(vec2 u, float k){ vec2 c = (u-.5)*vec2(uAspect,1.); float r2 = dot(c,c), m = .25*(uAspect*uAspect+1.); c *= (1.+k*r2)/(1.+k*m); return c/vec2(uAspect,1.)+.5; }
  vec3 S(vec2 u){ vec3 c = textureLod(t, u, 0.).rgb; return c.r+c.g+c.b < 1e5 ? c : vec3(0.); }
  vec3 soft(vec3 c){ return c/(1.+dot(c,vec3(.21,.72,.07))); }
  void main(){
    vec2 u = vUv; float tm = uTime;
    if (uAnalog > 0.) { float l = floor(u.y*480.); u.x += uAnalog*((h(vec2(l,floor(tm*30.)))-.5)*(.0012+.03*uNoise*uNoise) + .05*uNoise*step(.985,h(vec2(floor(u.y*24.),floor(tm*12.))))); }
    vec2 a = lens(u,uK), d = (u-.5)*dot(u-.5,u-.5), vel = vec2(0.);
    if (uBlur > 0.) { vec2 n = (a*2.-1.)*vec2(uAspect,1.)*uTan; vec3 q = uDelta*vec3(n,-1.); vel = clamp(((q.xy/-q.z)/(vec2(uAspect,1.)*uTan)*.5+.5-a)*uBlur, -.07, .07); }
    vec3 c = S(a); vec2 vp = vel/uPx;
    if (dot(vp,vp) > 2.) { float j = h(gl_FragCoord.xy+tm)-.5; c = vec3(0.); for (int i=0;i<8;i++) c += S(a+vel*((float(i)+j)/7.-.5)); c *= .125; }
    else {
      // Restore the crispness lost to resolve and scaling, without halos
      vec3 e0 = S(a+vec2(uPx.x,0.)), e1 = S(a-vec2(uPx.x,0.)), e2 = S(a+vec2(0.,uPx.y)), e3 = S(a-vec2(0.,uPx.y)), m = soft(c); e0 = soft(e0); e1 = soft(e1); e2 = soft(e2); e3 = soft(e3);
      vec3 lo = min(min(e0,e1),min(e2,e3)), hi = max(max(e0,e1),max(e2,e3)), s = clamp(m+(m-(e0+e1+e2+e3)*.25)*.6, min(lo,m), max(hi,m)); c *= max(s,vec3(1e-4))/max(m,vec3(1e-4));
    }
    float ca = uK*.012+uAnalog*.012; if (ca > 0.) { c.r = mix(c.r, S(a+d*ca).r, .8); c.b = mix(c.b, S(a-d*ca).b, .8); }
    if (uGlow > 0.) c += texture2D(glow,a).rgb*uGlow + texture2D(rays,a).rgb;
    c = linearToOutputTexel(vec4(toneMapping(c),1.)).rgb;
    float Y = dot(c,vec3(.21,.72,.07)); c = mix(vec3(Y),c,1.08); c = mix(c, c*c*(3.-2.*c), .24);
    if (uAnalog > 0.) {
      vec3 s = linearToOutputTexel(vec4(toneMapping(S(a-vec2(.0022,0.))),1.)).rgb; float y = dot(c,vec3(.3,.59,.11)), y2 = dot(s,vec3(.3,.59,.11)); vec3 ch = mix(c-y,s-y2,.7);
      vec3 v = vec3(y+(y-y2)*.7)+ch*.82; v *= .93+.07*sin(vUv.y*480.*6.2832); v += (h(gl_FragCoord.xy*.7+tm*61.)-.5)*(.10+.75*uNoise);
      v = mix(v, vec3(h(floor(gl_FragCoord.xy/vec2(5.,2.))+tm*37.)), smoothstep(.72,1.,uNoise)*.85); c = mix(c, v, uAnalog);
    }
    float r = length((vUv-.5)*vec2(1.1,1.)); c *= 1.-.55*(.25+uK)*smoothstep(.42,.95,r)*1.3;
    c += (h(gl_FragCoord.xy+fract(tm)*91.)-.5)*.014;
    gl_FragColor = vec4(c*(1.-uFade),1.);
  }`;

export class Post {
  constructor(renderer, scene, camera) {
    this.r = renderer; this.scene = scene; this.camera = camera; const T = (o = {}) => new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, depthBuffer: false, ...o });
    this.main = { target: T({ depthBuffer: true, samples: 4 }) }; this.bloom = { enabled: true, strength: 0.24, threshold: 1.15 }; this.mips = [2, 4, 8, 16, 32, 64].map((k) => ({ k, rt: T() })); this.rays = T();
    this.pick = pass({ t: V(), px: V2(), th: V(1) }, PICK); this.down = pass({ t: V(), px: V2() }, DOWN); this.up = pass({ t: V(), px: V2(), k: V(1) }, UP, { blending: THREE.AdditiveBlending, transparent: true }); this.ray = pass({ t: V(), sun: { value: new THREE.Vector2() }, asp: V(1), amt: V(0) }, RAYS);
    this.final = pass({ t: V(), glow: V(), rays: V(), uAspect: V(1), uTan: V(1), uK: V(0), uTime: V(0), uAnalog: V(0), uBlur: V(0), uDelta: { value: new THREE.Matrix3() }, uNoise: V(0), uFade: V(0), uGlow: V(0), uPx: V2() }, FINAL, { toneMapped: true });
    this.quad = new FullScreenQuad(this.final); this.u = this.final.uniforms; this.last = new THREE.Matrix4(); this.m = new THREE.Matrix4(); this.v = new THREE.Vector3();
  }
  configure({ samples, bloom }) { this.bloom.enabled = bloom; const t = this.main.target; if (t.samples !== samples) { t.samples = samples; t.dispose(); } }
  size(w, h, dpr) {
    const W = Math.max(8, Math.floor(w * dpr)), H = Math.max(8, Math.floor(h * dpr)); this.main.target.setSize(W, H); for (const { k, rt } of this.mips) rt.setSize(Math.max(2, W / k | 0), Math.max(2, H / k | 0)); this.rays.setSize(Math.max(2, W / 6 | 0), Math.max(2, H / 6 | 0));
    this.u.uAspect.value = this.ray.uniforms.asp.value = w / h; this.u.uPx.value.set(1 / W, 1 / H);
  }
  draw(mat, to, from) { if (from) { mat.uniforms.t.value = from.texture; mat.uniforms.px?.value.set(1 / from.width, 1 / from.height); } this.quad.material = mat; this.r.setRenderTarget(to); this.quad.render(this.r); }
  render(dt, o) {
    const { r, u, camera: cam, mips } = this, src = this.main.target; cam.updateMatrixWorld(); const auto = r.autoClear; r.autoClear = false;
    r.setRenderTarget(src); r.clear(); r.render(this.scene, cam);
    const on = this.bloom.enabled; let beams = 0;
    if (on) {
      this.pick.uniforms.th.value = this.bloom.threshold; this.draw(this.pick, mips[0].rt, src); for (let i = 1; i < mips.length; i++) this.draw(this.down, mips[i].rt, mips[i - 1].rt);
      // Where the sun is on screen. Beams fade as it leaves the picture
      const s = this.v.copy(o.sun).multiplyScalar(1000).add(cam.position).project(cam), out = Math.max(Math.abs(s.x), Math.abs(s.y)); if (s.z < 1 && out < 1.5) beams = o.beams * (1 - Math.max(0, out - 0.9) / 0.6);
      if (beams > 0.01) { this.ray.uniforms.sun.value.set(s.x * 0.5 + 0.5, s.y * 0.5 + 0.5); this.ray.uniforms.amt.value = beams; this.draw(this.ray, this.rays, mips[2].rt); } else if (this.lit) { r.setRenderTarget(this.rays); r.clear(); } this.lit = beams > 0.01;
      for (let i = mips.length - 1; i > 0; i--) { this.up.uniforms.k.value = 0.9; this.draw(this.up, mips[i - 1].rt, mips[i].rt); }
    }
    // Rotation since the last frame, in view space: drives per-pixel motion blur
    this.m.copy(this.last).transpose().multiply(cam.matrixWorld); u.uDelta.value.setFromMatrix4(this.m); this.last.extractRotation(cam.matrixWorld);
    u.t.value = src.texture; u.glow.value = mips[0].rt.texture; u.rays.value = this.rays.texture; u.uGlow.value = on ? this.bloom.strength * 0.42 : 0; u.uTan.value = Math.tan(cam.fov * Math.PI / 360); u.uTime.value = (u.uTime.value + dt) % 100;
    u.uBlur.value = o.cut ? 0 : o.blur * Math.min(1.5, (1 / 90) / Math.max(dt, 0.004)); u.uK.value = o.lens; u.uAnalog.value = o.analog; u.uNoise.value = o.noise; u.uFade.value = o.fade;
    this.draw(this.final, null); r.autoClear = auto;
  }
}

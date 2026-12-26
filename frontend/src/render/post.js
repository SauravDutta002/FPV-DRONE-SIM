import * as THREE from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';

/*
 * Everything after the scene is drawn. The scene goes into one multisampled target; glow and sunbeams are worked out
 * at a quarter size and below; then a single full-size pass applies lens, motion blur, focus, tone, colour and grain.
 * With a depth image the blur follows how each point really moved past the camera, and the subject stays sharp.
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
  varying vec2 vUv; uniform sampler2D t, glow, rays; uniform float uAspect, uTan, uK, uTime, uAnalog, uBlur, uNoise, uFade, uGlow; uniform mat3 uDelta; uniform vec2 uPx; uniform sampler2D depth, shade; uniform vec2 uPs; uniform mat4 uInv, uPrev; uniform vec4 uKeep; uniform vec3 uFocus; uniform float uDeep, uFilm, uMax;
  float h(vec2 p){ vec3 q = fract(vec3(p.xyx)*.1031); q += dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
  vec2 lens(vec2 u, float k){ vec2 c = (u-.5)*vec2(uAspect,1.); float r2 = dot(c,c), m = .25*(uAspect*uAspect+1.); c *= (1.+k*r2)/(1.+k*m); return c/vec2(uAspect,1.)+.5; }
  vec3 S(vec2 u){ vec3 c = textureLod(t, u, 0.).rgb; return c.r+c.g+c.b < 1e5 ? c : vec3(0.); }
  vec3 soft(vec3 c){ return c/(1.+dot(c,vec3(.21,.72,.07))); }
  vec4 eye(vec2 u){ return uInv*vec4(u*2.-1., textureLod(depth,u,0.).r*2.-1., 1.); }
  bool subject(vec4 h){ return uKeep.w > 0. && distance(h.xyz, uKeep.xyz*h.w) < uKeep.w*h.w; }
  void main(){
    vec2 u = vUv; float tm = uTime;
    if (uAnalog > 0.) { float l = floor(u.y*480.); u.x += uAnalog*((h(vec2(l,floor(tm*30.)))-.5)*(.0012+.03*uNoise*uNoise) + .05*uNoise*step(.985,h(vec2(floor(u.y*24.),floor(tm*12.))))); }
    vec2 a = lens(u,uK), d = (u-.5)*dot(u-.5,u-.5), vel = vec2(0.); float coc = 0.; bool by = false, me = false;
    if (uDeep > 0.) {
      vec4 e = eye(a), p = uPrev*e; me = subject(e); by = me; if (!me) { vel = (p.xy/p.w*.5+.5-a)*uBlur; float l = length(vel); vel *= min(1., uMax/max(l,1e-6));
      by = uKeep.w > 0. && distance((a*2.-1.)*vec2(uAspect,1.)*uTan, uKeep.xy/-uKeep.z)*-uKeep.z < uKeep.w*1.25+(length(vel)+.01)*2.*uTan*uAspect*-uKeep.z; float z = -e.z/max(e.w,1e-7); coc = uFocus.y*smoothstep(uFocus.x*2., uFocus.x*40., z) + uFocus.z*smoothstep(uFocus.x*.8, uFocus.x*.2, z); }
    } else if (uBlur > 0.) { vec2 n = (a*2.-1.)*vec2(uAspect,1.)*uTan; vec3 q = uDelta*vec3(n,-1.); vel = clamp(((q.xy/-q.z)/(vec2(uAspect,1.)*uTan)*.5+.5-a)*uBlur, -.07, .07); }
    vec3 c = S(a); vec2 vp = vel/uPx;
    if (uDeep > 0. && (dot(vp,vp) > 2. || coc > uPx.y*.6)) {
      // Along the movement and across the lens in one go. The sharp subject never bleeds into the blur around it
      float j = h(gl_FragCoord.xy+tm), w = 1.; c = S(a);
      for (int i=0;i<12;i++) { float k = (float(i)+j)/12., t2 = (float(i)+j)*2.39996; vec2 q = a+vel*(k-.5)+vec2(cos(t2)/uAspect,sin(t2))*sqrt(k)*coc; if (by && subject(eye(q))) continue; c += S(q); w += 1.; } c /= w;
    } else if (dot(vp,vp) > 2.) { float j = h(gl_FragCoord.xy+tm)-.5; c = vec3(0.); for (int i=0;i<8;i++) c += S(a+vel*((float(i)+j)/7.-.5)); c *= .125; }
    else {
      // Restore the crispness lost to resolve and scaling, without halos
      vec3 e0 = S(a+vec2(uPx.x,0.)), e1 = S(a-vec2(uPx.x,0.)), e2 = S(a+vec2(0.,uPx.y)), e3 = S(a-vec2(0.,uPx.y)), m = soft(c); e0 = soft(e0); e1 = soft(e1); e2 = soft(e2); e3 = soft(e3);
      vec3 lo = min(min(e0,e1),min(e2,e3)), hi = max(max(e0,e1),max(e2,e3)), s = clamp(m+(m-(e0+e1+e2+e3)*.25)*.5, min(lo,m), max(hi,m)); c *= max(s,vec3(1e-4))/max(m,vec3(1e-4));
      // Where a hard edge runs through the pixel, blend a little way along it
      vec3 W = vec3(.3,.59,.11); vec2 g = vec2(dot(e0-e1,W),dot(e2-e3,W)); float ct = length(g); if (ct > .10) { vec2 dir = vec2(-g.y,g.x)/ct*uPx; vec3 f = (soft(S(a+dir*.75))+soft(S(a-dir*.75))+soft(S(a+dir*1.7))+soft(S(a-dir*1.7)))*.25; f /= max(1.-dot(f,vec3(.21,.72,.07)),1e-3); c = mix(c, f, .8*smoothstep(.10,.28,ct)); }
    }
    if (uDeep > 0.) { float o = 0.; for (int i=0;i<4;i++) o += texture2D(shade, a+uPs*(vec2(i&1,i>>1)*2.-1.)).r; o = mix(o*.25, 1., clamp(length(vp)/40.,0.,.8)); if (!me) c *= pow(vec3(o), vec3(.92,1.,1.1)); }
    if (by && uKeep.w > 0.) {
      // A smooth outline where the subject meets the blurred background
      vec2 X = vec2(uPx.x,0.), Z = vec2(0.,uPx.y); if (subject(eye(a+X)) != me || subject(eye(a-X)) != me || subject(eye(a+Z)) != me || subject(eye(a-Z)) != me) c = (soft(S(a))*2.+soft(S(a+X))+soft(S(a-X))+soft(S(a+Z))+soft(S(a-Z)))/6.; else c = soft(c); c /= max(1.-dot(c,vec3(.21,.72,.07)),1e-3);
    }
    float ca = uK*.012+uAnalog*.012; if (ca > 0.) { c.r = mix(c.r, S(a+d*ca).r, .8); c.b = mix(c.b, S(a-d*ca).b, .8); }
    if (uGlow > 0.) c += texture2D(glow,a).rgb*uGlow + texture2D(rays,a).rgb;
    c = linearToOutputTexel(vec4(toneMapping(c),1.)).rgb;
    float Y = dot(c,vec3(.21,.72,.07)); c = mix(vec3(Y),c,1.08); c = mix(c, c*c*(3.-2.*c), .24);
    // Film: blacks lifted a touch and cool, highlights rolled off into warm cream
    if (uFilm > 0.) { vec3 f = c+vec3(.014,.020,.028)*(1.-Y)*(1.-Y); f *= mix(vec3(.97,1.,1.03), vec3(1.05,1.,.90), smoothstep(.08,.75,Y)); f = mix(f, 1.-(1.-f)*(1.-f*.16), smoothstep(.5,1.,Y)); c = mix(c, f, uFilm); }
    if (uAnalog > 0.) {
      vec3 s = linearToOutputTexel(vec4(toneMapping(S(a-vec2(.0022,0.))),1.)).rgb; float y = dot(c,vec3(.3,.59,.11)), y2 = dot(s,vec3(.3,.59,.11)); vec3 ch = mix(c-y,s-y2,.7);
      vec3 v = vec3(y+(y-y2)*.7)+ch*.82; v *= .93+.07*sin(vUv.y*480.*6.2832); v += (h(gl_FragCoord.xy*.7+tm*61.)-.5)*(.10+.75*uNoise);
      v = mix(v, vec3(h(floor(gl_FragCoord.xy/vec2(5.,2.))+tm*37.)), smoothstep(.72,1.,uNoise)*.85); c = mix(c, v, uAnalog);
    }
    float r = length((vUv-.5)*vec2(1.1,1.)); c *= 1.-.55*(.25+uK)*smoothstep(.42,.95,r)*1.3;
    c += (h(gl_FragCoord.xy+fract(tm)*91.)-.5)*.014;
    gl_FragColor = vec4(c*(1.-uFade),1.);
  }`;

// Soft contact shade from the depth image, at half size: corners, eaves, roots, the ground under grass
const SHADE = `varying vec2 vUv; uniform sampler2D depth; uniform mat4 uInv; uniform vec2 px; uniform float scale;
  vec3 at(vec2 u){ vec4 h = uInv*vec4(u*2.-1., textureLod(depth,u,0.).r*2.-1., 1.); return h.xyz/h.w; }
  void main(){
    float d0 = textureLod(depth,vUv,0.).r; if (d0 > .9999999) { gl_FragColor = vec4(1.); return; }
    vec3 p = at(vUv); float z = -p.z; if (z > 420.) { gl_FragColor = vec4(1.); return; }
    vec3 l = p-at(vUv-vec2(px.x,0.)), r = at(vUv+vec2(px.x,0.))-p, b = p-at(vUv-vec2(0.,px.y)), t = at(vUv+vec2(0.,px.y))-p;
    vec3 n = normalize(cross(abs(l.z) < abs(r.z) ? l : r, abs(b.z) < abs(t.z) ? b : t));
    float R = clamp(z*.075,.35,7.), rad = min(R*scale/z,.16), s = 0.; vec2 c = floor(gl_FragCoord.xy); float j = fract(52.9829189*fract(dot(c,vec2(.06711056,.00583715))));
    for (int i=0;i<9;i++) { float k = (float(i)+j)/9., a = (float(i)+j)*2.39996+j*6.2832; vec3 q = at(vUv+vec2(cos(a)*px.x/px.y,sin(a))*rad*(.06+.94*k))-p; float L = dot(q,q); s += max(0., dot(q,n)/sqrt(L+1e-6)-.12)*smoothstep(R*R*2.2, R*R*.3, L); }
    float ao = 1.-s/9.*1.9; gl_FragColor = vec4(vec3(mix(clamp(ao,0.,1.), 1., smoothstep(160.,420.,z))),1.);
  }`;

export class Post {
  constructor(renderer, scene, camera) {
    this.r = renderer; this.scene = scene; this.camera = camera; const T = (o = {}) => new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, depthBuffer: false, ...o });
    this.main = { target: T({ depthBuffer: true, samples: 4 }) }; this.bloom = { enabled: true, strength: 0.24, threshold: 1.15 }; this.mips = [2, 4, 8, 16, 32, 64].map((k) => ({ k, rt: T() })); this.rays = T(); this.ao = new THREE.WebGLRenderTarget(4, 4, { depthBuffer: false }); this.aoPass = pass({ depth: V(), uInv: { value: new THREE.Matrix4() }, px: V2(), scale: V(1) }, SHADE);
    this.pick = pass({ t: V(), px: V2(), th: V(1) }, PICK); this.down = pass({ t: V(), px: V2() }, DOWN); this.up = pass({ t: V(), px: V2(), k: V(1) }, UP, { blending: THREE.AdditiveBlending, transparent: true }); this.ray = pass({ t: V(), sun: { value: new THREE.Vector2() }, asp: V(1), amt: V(0) }, RAYS);
    this.final = pass({ t: V(), glow: V(), rays: V(), uAspect: V(1), uTan: V(1), uK: V(0), uTime: V(0), uAnalog: V(0), uBlur: V(0), uDelta: { value: new THREE.Matrix3() }, uNoise: V(0), uFade: V(0), uGlow: V(0), uPx: V2(), depth: V(), shade: V(), uPs: V2(), uInv: { value: new THREE.Matrix4() }, uPrev: { value: new THREE.Matrix4() }, uKeep: { value: new THREE.Vector4() }, uFocus: { value: new THREE.Vector3() }, uDeep: V(0), uFilm: V(0), uMax: V(0.07) }, FINAL, { toneMapped: true });
    this.quad = new FullScreenQuad(this.final); this.u = this.final.uniforms; this.last = new THREE.Matrix4(); this.m = new THREE.Matrix4(); this.v = new THREE.Vector3(); this.was = new THREE.Matrix4();
  }
  configure({ samples, bloom, deep }) {
    this.bloom.enabled = bloom; const t = this.main.target; if (t.samples === samples && !!t.depthTexture === !!deep) return;
    t.dispose(); t.depthTexture?.dispose(); t.samples = samples; t.depthTexture = deep ? new THREE.DepthTexture(t.width, t.height, THREE.UnsignedIntType) : null;
  }
  size(w, h, dpr) {
    const W = Math.max(8, Math.floor(w * dpr)), H = Math.max(8, Math.floor(h * dpr)); this.main.target.setSize(W, H); for (const { k, rt } of this.mips) rt.setSize(Math.max(2, W / k | 0), Math.max(2, H / k | 0)); this.ao.setSize(Math.max(2, W / 2 | 0), Math.max(2, H / 2 | 0)); this.rays.setSize(Math.max(2, W / 6 | 0), Math.max(2, H / 6 | 0));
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
    // Where every point was one frame ago, worked out from this camera so large maps lose no precision
    const deep = !!src.depthTexture; u.uDeep.value = deep ? 1 : 0; u.depth.value = src.depthTexture; u.uFilm.value = o.film || 0;
    if (deep) { u.uInv.value.copy(cam.projectionMatrixInverse); u.uPrev.value.copy(this.was).multiply(cam.matrixWorld); this.was.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse); const k = o.keep; if (k) { this.v.copy(k.p).applyMatrix4(cam.matrixWorldInverse); u.uKeep.value.set(this.v.x, this.v.y, this.v.z, k.r); } else u.uKeep.value.w = 0; const f = o.focus; if (f) u.uFocus.value.set(f[0], f[1], f[2]); else u.uFocus.value.set(1, 0, 0); u.uMax.value = o.max || 0.07; }
    if (deep) { const q = this.aoPass.uniforms, a = this.ao; q.depth.value = src.depthTexture; q.uInv.value.copy(cam.projectionMatrixInverse); q.px.value.set(1 / a.width, 1 / a.height); q.scale.value = 0.5 / Math.tan(cam.fov * Math.PI / 360); this.draw(this.aoPass, a); u.shade.value = a.texture; u.uPs.value.set(1 / a.width, 1 / a.height); }
    u.t.value = src.texture; u.glow.value = mips[0].rt.texture; u.rays.value = this.rays.texture; u.uGlow.value = on ? this.bloom.strength * 0.42 : 0; u.uTan.value = Math.tan(cam.fov * Math.PI / 360); u.uTime.value = (u.uTime.value + dt) % 100;
    u.uBlur.value = o.cut ? 0 : o.blur * Math.min(o.long ? 2 : 1.5, (o.long ? 1 / 40 : 1 / 90) / Math.max(dt, 0.004)); u.uK.value = o.lens; u.uAnalog.value = o.analog; u.uNoise.value = o.noise; u.uFade.value = o.fade;
    this.draw(this.final, null); r.autoClear = auto;
  }
}

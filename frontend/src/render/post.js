import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { FullScreenQuad, Pass } from 'three/addons/postprocessing/Pass.js';
import { CopyShader } from 'three/addons/shaders/CopyShader.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';

const LENS = {
  uniforms: { tDiffuse: { value: null }, uAspect: { value: 1 }, uTan: { value: 1 }, uK: { value: 0 }, uTime: { value: 0 }, uAnalog: { value: 0 }, uBlur: { value: 0 }, uDelta: { value: new THREE.Matrix3() }, uNoise: { value: 0 }, uFade: { value: 0 }, uPx: { value: new THREE.Vector2(0.001, 0.001) } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }',
  fragmentShader: `
    varying vec2 vUv; uniform sampler2D tDiffuse; uniform float uAspect, uTan, uK, uTime, uAnalog, uBlur, uNoise, uFade; uniform mat3 uDelta; uniform vec2 uPx;
    float h(vec2 p){ vec3 q = fract(vec3(p.xyx)*.1031); q += dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
    vec2 lens(vec2 u, float k){ vec2 c = (u-.5)*vec2(uAspect,1.); float r2 = dot(c,c), m = .25*(uAspect*uAspect+1.); c *= (1.+k*r2)/(1.+k*m); return c/vec2(uAspect,1.)+.5; }
    vec3 shoot(vec2 u){
      vec3 s = vec3(0.); vec2 vel = vec2(0.);
      if (uBlur > 0.) { vec2 n = (u*2.-1.)*vec2(uAspect,1.)*uTan; vec3 q = uDelta*vec3(n,-1.); vec2 pu = (q.xy/-q.z)/(vec2(uAspect,1.)*uTan)*.5+.5; vel = clamp((pu-u)*uBlur, -.07, .07); }
      float j = h(gl_FragCoord.xy+uTime)-.5;
      for (int i=0;i<8;i++) s += textureLod(tDiffuse, u+vel*((float(i)+j)/7.-.5), 0.).rgb;
      return s*.125;
    }
    void main(){
      vec2 u = vUv; float t = uTime;
      if (uAnalog > 0.) { float l = floor(u.y*480.); u.x += uAnalog*((h(vec2(l,floor(t*30.)))-.5)*(.0012+.03*uNoise*uNoise) + .05*uNoise*step(.985,h(vec2(floor(u.y*24.),floor(t*12.))))); }
      vec2 a = lens(u,uK), d = (u-.5)*dot(u-.5,u-.5);
      vec3 c = shoot(a);
      // Restore the crispness lost to resolve and scaling, without halos
      vec3 e0 = texture2D(tDiffuse,a+vec2(uPx.x,0.)).rgb, e1 = texture2D(tDiffuse,a-vec2(uPx.x,0.)).rgb, e2 = texture2D(tDiffuse,a+vec2(0.,uPx.y)).rgb, e3 = texture2D(tDiffuse,a-vec2(0.,uPx.y)).rgb;
      vec3 lo = min(min(e0,e1),min(e2,e3)), hi = max(max(e0,e1),max(e2,e3)); c = clamp(c+(c-(e0+e1+e2+e3)*.25)*.55, min(lo,c), max(hi,c));
      float Y = dot(c,vec3(.21,.72,.07)); c = mix(vec3(Y),c,1.05); c = mix(c, c*c*(3.-2.*c), .22);
      float ca = uK*.012+uAnalog*.012;
      if (ca > 0.) { c.r = mix(c.r, texture2D(tDiffuse, a+d*ca).r, .8); c.b = mix(c.b, texture2D(tDiffuse, a-d*ca).b, .8); }
      if (uAnalog > 0.) {
        vec3 s = texture2D(tDiffuse, a-vec2(.0022,0.)).rgb; float y = dot(c,vec3(.3,.59,.11)), y2 = dot(s,vec3(.3,.59,.11)); vec3 ch = mix(c-y,s-y2,.7);
        vec3 v = vec3(y+(y-y2)*.7)+ch*.82; v *= .93+.07*sin(vUv.y*480.*6.2832); v += (h(gl_FragCoord.xy*.7+t*61.)-.5)*(.10+.75*uNoise);
        v = mix(v, vec3(h(floor(gl_FragCoord.xy/vec2(5.,2.))+t*37.)), smoothstep(.72,1.,uNoise)*.85); c = mix(c, v, uAnalog);
      }
      float r = length((vUv-.5)*vec2(1.1,1.)); c *= 1.-.55*(.25+uK)*smoothstep(.42,.95,r)*1.3;
      c += (h(gl_FragCoord.xy+fract(t)*91.)-.5)*.016;
      gl_FragColor = vec4(c*(1.-uFade),1.);
    }`,
};

/** Draws the scene into its own multisampled target, so the full-screen passes that follow stay single-sampled. */
class ScenePass extends Pass {
  constructor(scene, camera) {
    super(); this.needsSwap = false; this.scene = scene; this.camera = camera;
    this.target = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 4 });
    // Broken or runaway pixels stop here: bloom would smear a single one across the whole screen as black
    this.mat = new THREE.ShaderMaterial({ uniforms: THREE.UniformsUtils.clone(CopyShader.uniforms), vertexShader: CopyShader.vertexShader, fragmentShader: 'uniform sampler2D tDiffuse; varying vec2 vUv; void main(){ vec3 c = texture2D(tDiffuse, vUv).rgb; if (any(isnan(c)) || any(isinf(c))) c = vec3(0.); gl_FragColor = vec4(clamp(c, 0., 200.), 1.); }', depthTest: false, depthWrite: false });
    this.quad = new FullScreenQuad(this.mat);
  }
  setSize(w, h) { this.target.setSize(w, h); }
  render(r, write, read) {
    r.setRenderTarget(this.target); r.clear(); r.render(this.scene, this.camera);
    this.mat.uniforms.tDiffuse.value = this.target.texture; r.setRenderTarget(read); this.quad.render(r);
  }
}

export class Post {
  constructor(renderer, scene, camera) {
    this.r = renderer; this.camera = camera;
    const rt = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, depthBuffer: false });
    this.c = new EffectComposer(renderer, rt);
    this.main = new ScenePass(scene, camera); this.c.addPass(this.main);
    this.bloom = new UnrealBloomPass(new THREE.Vector2(4, 4), 0.24, 0.55, 1.15);
    const size = this.bloom.setSize.bind(this.bloom); this.bloom.setSize = (w, h) => size(w / 2, h / 2); this.c.addPass(this.bloom);
    this.c.addPass(new OutputPass());
    this.lens = new ShaderPass(LENS); this.c.addPass(this.lens); this.u = this.lens.uniforms;
    this.last = new THREE.Matrix4(); this.m = new THREE.Matrix4();
  }
  configure({ samples, bloom }) {
    this.bloom.enabled = bloom;
    const t = this.main.target; if (t.samples !== samples) { t.samples = samples; t.dispose(); }
  }
  size(w, h, dpr) { this.c.setPixelRatio(dpr); this.c.setSize(w, h); this.u.uAspect.value = w / h; this.u.uPx.value.set(1 / (w * dpr), 1 / (h * dpr)); }
  render(dt, o) {
    const u = this.u, cam = this.camera; cam.updateMatrixWorld();
    // Rotation since the last frame, in view space: drives per-pixel motion blur
    this.m.copy(this.last).transpose().multiply(cam.matrixWorld);
    u.uDelta.value.setFromMatrix4(this.m); this.last.extractRotation(cam.matrixWorld);
    u.uTan.value = Math.tan(cam.fov * Math.PI / 360); u.uTime.value = (u.uTime.value + dt) % 100;
    u.uBlur.value = o.cut ? 0 : o.blur * Math.min(1.5, (1 / 90) / Math.max(dt, 0.004)); u.uK.value = o.lens; u.uAnalog.value = o.analog; u.uNoise.value = o.noise; u.uFade.value = o.fade;
    this.c.render(dt);
  }
}

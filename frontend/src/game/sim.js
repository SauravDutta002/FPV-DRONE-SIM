import * as THREE from 'three';
import { ATM, LIT, PRESETS, Shade, Sky, TIME, makeNoise, setAirMap, shareTextures } from '../render/atmosphere.js';
import { loadScans } from '../render/scans.js';
import { Air } from '../render/air.js';
import { DroneModel } from '../render/drone.js';
import { Post } from '../render/post.js';
import { Terrain, HALF, MAP, MAPS, useMap } from '../world/terrain.js';
import { GRID, LOCATIONS, addColliders, buildFlora, buildGates, buildStructures, gateSolids } from '../world/layout.js';
import { Ground, Grass, HEIGHTS } from '../world/ground.js';
import { CUT, Forest } from '../world/forest.js';
import { Gates, Structures, buildMaterials } from '../world/structures.js';
import { buildTown, townColliders } from '../world/town.js';
import { TownView } from '../world/townview.js';
import { Horizon } from '../world/horizon.js';
import { CollisionWorld } from '../physics/colliders.js';
import { Quad } from '../physics/quad.js';
import { FlightController } from '../physics/fc.js';
import { Input } from '../input/input.js';
import { Race } from './race.js';
import { Net, PILOT_COLORS } from '../net/net.js';
import { Audio } from '../audio.js';
import { settings, save } from '../settings.js';
import { clamp, smoothstep } from '../core/math.js';
import { Follow } from './follow.js';
import { PATTERNS } from '../render/lights.js';
import { Pacer } from '../core/pacer.js';
import { account } from '../net/account.js';
import { startPresence } from '../net/presence.js';
import { countLoss, losses, saveResume, takeResume } from '../core/resume.js';
import { ui } from '../ui/store.js';
import { TOUCH, fullscreen, stayAwake } from '../input/touch.js';
import { OSD } from '../ui/osd.js';

const REST = { roll: 0, pitch: 0, yaw: 0 }, DT = 0.001, PAGES = new Set(['settings', 'radio', 'tune', 'help', 'join', 'account', 'admin']);
const QUALITY = {
  low: { dpr: 0.8, samples: 0, shadow: 0, grass: 0, radius: 20, bloom: false, trees: 40, detail: 0.5 },
  mobile: { dpr: 1.3, samples: 2, shadow: 0, grass: 0, radius: 20, bloom: false, trees: 34, detail: 0.5 },
  medium: { dpr: 1, samples: 2, shadow: 1024, grass: 15000, leaves: 700, motes: 420, radius: 27, bloom: true, deep: true, trees: 58, detail: 0.8 },
  high: { dpr: 1.5, samples: 4, shadow: 2048, grass: 36000, leaves: 1100, motes: 700, radius: 42, bloom: true, deep: true, trees: 90, detail: 1.2 },
  ultra: { dpr: 2, samples: 4, shadow: 4096, grass: 80000, leaves: 1600, motes: 1000, radius: 62, bloom: true, deep: true, trees: 140, detail: 1.8 },
};

const T0 = performance.now(), marks = [];
const step = async (msg, k) => { marks.push(`${msg} ${Math.round(performance.now() - T0)}`); ui.progress(msg, k); await new Promise((r) => { const t = setTimeout(r, 60); requestAnimationFrame(() => { clearTimeout(t); setTimeout(r, 0); }); }); };

/** The simulator: world, physics, cameras and frame loop. React only draws the interface around it. */
export class Sim {
  async init(canvas, osd) {
    let r;
    try { r = this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', stencil: false }); } catch {
      ui.progress('This browser could not start WebGL 2. Turn on hardware acceleration in the browser settings, then reload.'); return;
    }
    canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); this.recover(true); });
    HEIGHTS.float = r.extensions.has('OES_texture_float_linear'); r.toneMapping = THREE.ACESFilmicToneMapping; r.shadowMap.type = THREE.PCFSoftShadowMap; r.shadowMap.enabled = true; r.info.autoReset = false; r.debug.checkShaderErrors = import.meta.env.DEV;
    this.scene = new THREE.Scene(); this.scene.fog = new THREE.FogExp2(0xffffff, 0.0005);
    this.camera = new THREE.PerspectiveCamera(60, 1, 0.08, 170000);
    await step('Loading the map', 0.1);
    this.loc = LOCATIONS.find((l) => l.id === settings.location) || LOCATIONS[0]; this.want = this.loc; const first = this.fetchMap(this.loc.map);
    this.noise = makeNoise(); this.shade = new Shade(); shareTextures(this.noise, this.shade.tex); this.scans = await loadScans(['low', 'mobile'].includes(this.quality), r);
    await this.buildWorld(this.loc.map, await first, 0.3);
    this.gatesView = new Gates(); this.scene.add(this.gatesView.group);
    this.sun = new THREE.DirectionalLight(0xffffff, 3); this.sun.castShadow = true; this.scene.add(this.sun, this.sun.target);
    this.head = new THREE.SpotLight(0xfff2dd, 0, 95, 0.62, 0.75, 1.25); this.head.visible = false; this.scene.add(this.head, this.head.target);
    this.sky = new Sky(this.noise, this.shade); this.scene.add(this.sky.mesh);
    await step('Building your quad', 0.82);
    await document.fonts.load('800 40px "Archivo Variable"').catch(() => {});
    this.drone = new DroneModel(PILOT_COLORS[0]); this.scene.add(this.drone.group, this.drone.lights.trail);
    this.ghostModel = new DroneModel('#dfe9e6'); this.ghostModel.lights.pattern = 'off'; this.ghostModel.lights.group.visible = false; this.ghostModel.group.traverse((o) => { if (o.material) { o.material = o.material.clone(); o.material.transparent = true; o.material.opacity *= 0.3; o.material.depthWrite = false; o.castShadow = false; } }); this.ghostModel.group.visible = false; this.scene.add(this.ghostModel.group);
    this.post = new Post(r, this.scene, this.camera);

    this.quad = new Quad(); this.fc = new FlightController(); this.input = new Input(); this.net = new Net(); this.audio = new Audio(); this.audio.vol = settings.volume;
    this.remotes = new Map(); this.trails = new Map(); this.following = null; this.env = { wind: [0, 0, 0], gust: 0, infiniteBattery: false };
    this.state = 'menu'; this.armed = false; this.crashed = false; this.acc = 0; this.camPos = new THREE.Vector3(); this.menuT = 0; this.pacer = new Pacer(); this.lock = 0; this.fade = 0; this.board = new Map();
    this.osd = new OSD(osd, this); this.ui = ui; ui.app = this;
    if (import.meta.env.DEV || new URLSearchParams(location.search).has('debug')) { window.app = this; this.marks = marks; }
    this.applyTune(); this.applyQuality(); this.light(settings.time, await this.sky.load(settings.time)); this.place(this.loc);
    this.bind();
    await step('Compiling shaders', 0.92);
    this.placeMenuCamera(0); await this.precompile();
    this.last = performance.now(); r.setAnimationLoop((t) => this.tick(t));
    await step('Ready', 1); ui.loaded();
    const code = new URLSearchParams(location.search).get('room'), back = takeResume(); this.ready = true; startPresence(this, ui.server); account.start(ui);
    if (back) this.resumeFrom(back); else if (code) ui.invite(code); else ui.show('home');
  }

  // ---------- maps ----------
  async fetchMap(id) {
    const get = async (f, as = 'arrayBuffer') => { const r = await fetch(`${import.meta.env.BASE_URL}${f}?v=${__VERSIONS__[id]}`); if (!r.ok) throw new Error(f + ' is missing'); return r[as](); };
    if (id === 'valley') return { heights: await get('terrain.bin') };
    const [heights, data, far, flow] = await Promise.all([get(`maps/${id}.bin`), get(`maps/${id}.json`, 'json'), get(`maps/${id}-far.bin`), MAPS[id].river ? get(`maps/${id}-flow.bin`) : null]); if (flow) data.flow = new Uint8Array(flow); if (MAPS[id].levels) data.levels = await get(`maps/${id}-level.bin`); if (MAPS[id].photo) { data.photo = await new THREE.TextureLoader().loadAsync(`${import.meta.env.BASE_URL}maps/${id}-photo.webp?v=${__VERSIONS__[id]}`); data.photo.flipY = false; data.photo.anisotropy = 4; } return { heights, data, far };
  }
  /** Build everything that stands on one map, replacing the last one. */
  async buildWorld(id, src, k0) {
    const at = (k) => k0 + (0.8 - k0) * k;
    if (this.worldGroup) { this.scene.remove(this.worldGroup); this.worldGroup.traverse((o) => { o.geometry?.dispose(); if (o.isInstancedMesh) o.dispose(); for (const m of [o.material || []].flat()) m.dispose(); }); this.forest.dispose(); this.ground.mask.dispose(); this.ground.heightTex.dispose(); this.ground.sand?.dispose(); this.ground.flow?.dispose(); this.ground.level?.dispose(); this.ground.photo?.dispose(); if (this.grass) { this.scene.remove(this.grass.mesh); this.grass.mesh.geometry.dispose(); this.grass.mesh.material.dispose(); this.grass = null; }
      this.structs.dispose(); this.town = this.world = this.forest = this.ground = this.structs = this.townView = this.horizon = null; await step('Packing up', k0); }
    useMap(id); setAirMap(); const G = (this.worldGroup = new THREE.Group()), { heights, data, far } = src; this.scene.add(G);
    this.terrain = data ? new Terrain(heights, data.h0 || 0, data.hs) : new Terrain(heights); if (data?.levels) this.terrain.setLevels(data.levels); this.shade.load(this.terrain.H);
    // Mist settles in the lowest third of the land
    { const H = this.terrain.H, a = []; for (let i = 0; i < H.length; i += 97) a.push(H[i]); a.sort((x, y) => x - y); const lo = a[a.length * 0.06 | 0], mid = a[a.length * 0.45 | 0]; this.low_ = { base: Math.max(lo, MAP.water ? 0 : -1e9), height: clamp((mid - lo) * 0.8, 14, 130) }; }
    await step(data ? 'Building the town' : 'Raising structures', at(0.1));
    const t = this.terrain, town = (this.town = data ? buildTown(id, data, t.cover, t, LOCATIONS.filter((l) => l.map === id).map((l) => l.spawn)) : null), list = town ? town.list : buildStructures(t), flora = town ? { trees: town.trees, rocks: town.rocks } : buildFlora(t);
    if (town) { town.flow = data.flow; town.photo = data.photo; }
    this.world = new CollisionWorld(t); addColliders(this.world, list, flora); if (town) townColliders(this.world, town);
    await step('Laying ground', at(0.3)); this.ground = new Ground(t, flora, this.noise, this.scans, town); G.add(this.ground.group);
    await step('Planting forest', at(0.55)); this.forest = new Forest(flora, this.renderer, this.noise, this.scans, !!town); G.add(this.forest.group); flora.trees = null; if (town) town.trees = null;
    await step(town ? 'Opening the shutters' : 'Raising structures', at(0.8)); const mats = buildMaterials(this.noise, this.scans); this.structs = new Structures(list, mats); G.add(this.structs.group);
    this.townView = town ? new TownView(town, mats) : null; if (town) G.add(this.townView.group);
    if (far) { this.horizon = new Horizon(far, data.base); G.add(this.horizon.mesh); }
    // The graphics card keeps its own copy of the geometry: let go of ours once it is uploaded
    const free = function () { this.array = null; };
    G.traverse((o) => { if (!o.geometry) return; if (!o.geometry.boundingSphere) o.geometry.computeBoundingSphere(); for (const a of Object.values(o.geometry.attributes)) a.onUpload(free); if (o.isInstancedMesh && !this.forest.near.some((e) => e.leaf === o || e.wood === o)) { if (!o.boundingSphere) o.computeBoundingSphere(); o.instanceMatrix.onUpload(free); o.instanceColor?.onUpload(free); } });
    for (const g of [this.forest.group, this.ground.group]) { g.updateMatrixWorld(true); g.updateMatrixWorld = () => {}; }   // never moves
  }
  /** Swap to another map behind the loading view, already lit for the wanted time of day. */
  async changeMap(id) {
    this.busy = true; this.ui.loading('Travelling there', this.want); this.osd.show(false); this.audio.update(this.quad, 0, 0, false);
    try {
      const time = settings.time, [src, clouds] = await Promise.all([this.fetchMap(id), time === this.shown ? this.sky.u.clouds.value : this.sky.load(time)]); await this.buildWorld(id, src, 0.1);
      const q = this.q; if (q.grass) { this.grass = new Grass(this.ground, this.noise, this.scans, q.grass, q.radius); this.scene.add(this.grass.mesh); this.ease(); }
      this.light(time, clouds); await step('Compiling shaders', 0.92); await this.precompile();
    } finally { this.busy = false; this.last = performance.now(); if (this.world) { this.ui.loaded(); if (this.state === 'fly') this.osd.show(true); } }
  }
  /** Change the time of day on the current map. */
  async changeTime(id) {
    const night = id === 'night', t = await this.sky.load(id);
    if (night !== this.night) {
      // Floodlights change every lit shader: compile that variant first, then switch without a stall
      this.dusk(night); const p = this.precompile(); this.dusk(this.night); this.ui.toast('Changing the light'); await p;
    }
    if (settings.time === id) this.light(id, t); else t.dispose();
  }
  /**
   * Bring the world to the wanted place and time, one change at a time. Requests that arrive meanwhile are picked up
   * by the running loop, so a map swap and a change of light can never overlap. The last request wins.
   */
  sync() {
    return (this.syncing ||= (async () => {
      let tries = 0;
      for (;;) {
        try {
          if (this.want.map !== MAP.id) await this.changeMap(this.want.map); else if (this.shown !== settings.time) await this.changeTime(settings.time); else break;
          tries = 0;
        } catch (e) {
          console.error(e); if (!this.world) { this.recover(); return; }      // half-built: start clean, back in the same room
          if (++tries >= 3) { this.want = this.loc; settings.time = this.shown; this.ui.toast('Could not load that. Check your connection.'); break; }
          await new Promise((r) => setTimeout(r, 1500 * tries));
        }
      }
    })().finally(() => { this.syncing = null; }));
  }

  // ---------- recovery ----------
  /** Reload and carry on: same place, same room, back in the air. Used when the graphics chip drops the page. */
  recover(lost = false) {
    if (this.gone) return; this.gone = true; this.renderer.setAnimationLoop(null); this.osd?.show(false); ui.loading('Bringing the picture back'); if (lost) countLoss();
    saveResume({ room: this.net?.room?.code || ui.lastRoom, flying: this.state === 'fly' }); save(); setTimeout(() => location.reload(), 700);
  }
  /** After a recovery reload: rejoin the room and take off again. */
  resumeFrom(s) {
    this.resuming = s.flying; if (s.room) { ui.show('join'); ui.setCode(s.room); ui.join(); } else { ui.show('home'); if (s.flying) this.fly(); }
    if (losses()) ui.toast('The graphics chip ran out of room, so detail is lower now');
  }

  // ---------- configuration ----------
  get quality() {
    if (settings.quality !== 'auto') return settings.quality;
    if (!this.guess) {
      const gl = this.renderer.getContext(), x = gl.getExtension('WEBGL_debug_renderer_info'), n = String(x ? gl.getParameter(x.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER));
      const auto = TOUCH ? 'mobile' : /swiftshader|llvmpipe|basic render/i.test(n) ? 'low' : /RTX|RX [5-9]\d{3}|Apple M|Arc/i.test(n) ? 'high' : 'medium';
      const steps = ['low', 'medium', 'high'], n2 = losses(); this.guess = !n2 ? auto : TOUCH ? 'low' : steps[Math.max(0, steps.indexOf(auto) - n2)];
    }
    return this.guess;
  }
  applyQuality() {
    const q = (this.q = QUALITY[this.quality]); this.pacer.reset();
    this.sun.castShadow = q.shadow > 0; this.sun.shadow.mapSize.set(q.shadow || 512, q.shadow || 512); this.sun.shadow.map?.dispose(); this.sun.shadow.map = null;
    const c = this.sun.shadow.camera, e = (this.shadowR = q.shadow >= 4096 ? 95 : q.shadow >= 2048 ? 65 : 42); c.left = c.bottom = -e; c.right = c.top = e; c.near = 1; c.far = 700; c.updateProjectionMatrix(); this.sun.shadow.bias = -0.0004; this.sun.shadow.normalBias = 0.06;
    if (this.grass) { this.scene.remove(this.grass.mesh); this.grass.mesh.geometry.dispose(); this.grass.mesh.material.dispose(); this.grass = null; }
    if (q.grass) { this.grass = new Grass(this.ground, this.noise, this.scans, q.grass, q.radius); this.scene.add(this.grass.mesh); }
    if (this.air) { this.scene.remove(this.air.group); this.air.dispose(); this.air = null; } if (q.leaves) { this.air = new Air(q.leaves, q.motes); this.scene.add(this.air.group); }
    CUT.value = q.samples ? 0.02 : 0.5; this.post.configure(q);
    // Start at the sharpness this device managed last time
    if (settings.scaleAuto && !this.learned) { let s = 1; try { s = parseFloat(localStorage.getItem('kestrel.pace')) || 1; } catch { /* first visit */ } this.pacer.scale = clamp(s, 0.6, 1); } this.learned = true; this.resize(); this.ease();
  }
  get ledIndex() { return Math.max(0, PATTERNS.findIndex((p) => p[0] === settings.led)); }
  /** Pixels covered by one metre at one metre, for point lights. */
  get lens() { return this.renderer.domElement.height / (2 * Math.tan(this.camera.fov * Math.PI / 360)); }
  /** 0 in daylight, 1 at night. */
  get dark() { return Math.max(LIT.value, this.shown === 'overcast' ? 0.25 : 0); }
  resize() { const w = innerWidth, h = innerHeight, d = Math.min(devicePixelRatio || 1, this.q.dpr) * (this.q.dpr < 1 ? this.q.dpr : 1) * this.pacer.scale; this.renderer.setPixelRatio(d); this.renderer.setSize(w, h, false); this.post.size(w, h, d); this.camera.aspect = w / h; this.camera.updateProjectionMatrix(); }
  applyTune() { this.fc.pids = settings.pids; this.fc.rates = settings.rates; }
  /** Build shader programs off the main thread, for the same target the composer renders to. */
  precompile() { const r = this.renderer; r.setRenderTarget(this.post.main.target); const p = r.compileAsync(this.scene, this.camera).catch(() => {}); r.setRenderTarget(null); return Promise.race([p, new Promise((k) => setTimeout(k, 20000))]); }
  setTime(id) { settings.time = id; return this.sync(); }
  /** Lights that only exist at night: floodlights and the drone's own headlight. */
  dusk(on) { this.structs.setNight(on); this.head.visible = on; }
  light(id, clouds) { const p = PRESETS[id]; this.shown = id; this.sky.apply(p, clouds, this.scene, this.renderer, this.sun); this.night = id === 'night'; this.dusk(this.night); if (this.town) this.structs.mats.glass.emissiveIntensity = LIT.value * 1.5; this.film = p.film ?? 0.45; this.mist = { ...this.low_, thick: (p.mist || 0) * 0.0021 * (MAP.town ? 0.6 : 0.8) }; this.post.bloom.strength = this.night ? 0.42 : p.band || p.film ? 0.34 : 0.2; this.post.bloom.threshold = this.night ? 0.95 : 1.25; }
  /** Same map: instant. Another map: loads it first. */
  async setLocation(id) {
    const l = (this.want = LOCATIONS.find((x) => x.id === id) || LOCATIONS[0]);
    if (this.busy || l.map !== MAP.id) await this.sync();
    if (!this.gone && this.loc !== this.want && this.want.map === MAP.id) this.place(this.want); this.ui.touch();
  }
  place(l) {
    this.loc = l; settings.location = l.id; this.near = null;
    this.world.clear('gate'); const g = buildGates(l, this.terrain); for (const x of g) for (const s of gateSolids(x)) this.world.add(s, 'gate');
    this.gatesView.build(g); this.race = new Race(g, l.laps || 1); this.board.clear(); this.ghost = null;
    try { this.ghost = JSON.parse(localStorage.getItem('kestrel.ghost.' + l.id)); } catch { /* none saved */ }
    this.respawn(true);
  }

  // ---------- flight state ----------
  respawn(fresh = false) {
    const s = this.loc.spawn, o = ((this.net.id ?? 1) - 1.5) * GRID, x = s.x + o * Math.cos(s.yaw), z = s.z - o * Math.sin(s.yaw);
    this.quad.reset([x, this.terrain.surface(x, z) + 0.105, z], s.yaw); this.fc.reset(); this.race.reset(); this.armed = false; this.crashed = false; this.low = 0; this.flip = 0; this.flown = 0; this.rec = []; this.cut = 2; this.fade = fresh ? 0 : 0.35; this.chase = null; this.noArm = 0.25;
  }
  get radio() { return this.input.source === 'radio'; }
  get mode() { return this.radio ? settings.modeRadio : settings.modeKeys; }
  set mode(m) { settings[this.radio ? 'modeRadio' : 'modeKeys'] = m; save(); }
  get spring() { return !this.radio || this.input.cfg?.springThrottle; }
  get assist() { return this.spring && this.mode !== 'acro'; }

  arm(on) {
    if (on === this.armed) return;
    if (on) {
      if (this.crashed || this.lock > 0 || this.noArm > 0) return;
      if (!this.spring && this.input.sticks.throttle > 0.06) { this.ui.toast('Lower the throttle to arm'); return; }
      this.fc.reset(); this.audio.beep(1500, 0.06); this.audio.beep(1900, 0.09, 0.12, 0.09);
    } else this.audio.beep(900, 0.12);
    this.armed = on;
  }
  crash(v) { if (this.crashed) return; this.crashed = true; this.armed = false; this.crashT = 0; this.audio.hit(v); }

  fly() { if (this.busy) return; fullscreen(); stayAwake(true); this.audio.start(); this.audio.setVolume(settings.volume); this.state = 'fly'; this.input.capture = true; this.ui.show(null); this.osd.show(true); this.respawn(); save(); }
  pause() { if (this.state !== 'fly') return; stayAwake(false); this.state = 'pause'; this.input.capture = false; this.audio.update(this.quad, 0, 0, false); this.ui.show('pause'); }
  resume() { fullscreen(); stayAwake(true); this.state = 'fly'; this.input.capture = true; this.ui.show(null); this.last = performance.now(); }
  toMenu() { this.following = null; stayAwake(false); this.state = 'menu'; this.input.capture = false; this.osd.show(false); this.audio.update(this.quad, 0, 0, false); this.respawn(true); this.lock = 0; this.ui.show(this.net.online ? 'room' : 'home'); this.ui.landed(this.airtime || 0); }

  bind() {
    addEventListener('resize', () => { this.resized = true; });
    addEventListener('pointerdown', () => this.ctxResume()); document.addEventListener('visibilitychange', () => { if (document.hidden && !this.net.online) this.pause(); });
    addEventListener('blur', () => { if (!TOUCH && this.state === 'fly' && !this.net.online && !this.radio) this.pause(); });
    this.input.addEventListener('device', ({ detail }) => { this.ui.device(); if (detail) this.ui.toast(`${this.input.name} connected`); else if (this.ready) { this.ui.toast('Controller disconnected'); if (this.state === 'fly') { this.arm(false); this.pause(); } } });
    this.input.addEventListener('key', ({ detail: k }) => {
      if (k === 'Escape') { if (this.state === 'fly') this.pause(); else if (this.state === 'pause' && this.ui.name === 'pause') this.resume(); else this.ui.back(); return; }
      if (this.state !== 'fly') return;
      if (k === 'KeyR') this.reset(); if (k === 'KeyC') this.nextCamera(); if (k === 'KeyM') this.nextMode(); if (k === 'Space') { this.manual = this.armed; this.arm(!this.armed); } if (k === 'KeyH') this.osd.toggle(); if (k === 'KeyF') this.cycleFollow(); if (k === 'KeyL') this.nextLed();
    });
    this.input.addEventListener('switch', ({ detail: d }) => {
      if (this.state !== 'fly') return;
      if (d.f === 'arm') { if (!d.toggle) { this.arm(d.value === 1); } else if (d.value === 1 && d.was !== null) { this.manual = this.armed; this.arm(!this.armed); } }
      if (d.f === 'mode') { if (d.toggle) { if (d.value && d.was !== null) this.nextMode(); } else settings.modeRadio = ['angle', 'horizon', 'acro'][d.value]; }
      if (d.f === 'reset' && d.value === 1 && d.was !== null) this.reset();
    });
    const n = this.net;
    n.addEventListener('joined', () => { const again = this.ui.joined(); if (!again) this.respawn(true); this.drone.setColor(PILOT_COLORS[n.id]); });
    n.addEventListener('room', ({ detail: m }) => {
      const moved = m.location !== this.want.id; if (m.time !== settings.time) { if (moved) settings.time = m.time; else this.setTime(m.time); }
      if (moved) this.setLocation(m.location).then(() => this.sync());
      for (const id of [...this.remotes.keys()]) if (!m.pilots.some((p) => p.id === id)) this.dropRemote(id);
      this.ui.room(m); if (this.resuming) { this.resuming = false; const go = () => { if (this.state === 'menu') this.fly(); }; if (this.busy || this.syncing) this.sync().then(go); else go(); }
    });
    n.addEventListener('error', ({ detail: m }) => this.ui.netError(m.reason));
    n.addEventListener('closed', ({ detail }) => { for (const id of [...this.remotes.keys()]) this.dropRemote(id); this.ui.netClosed(detail.was); });
    n.addEventListener('race', async ({ detail: m }) => { if (this.syncing) await this.syncing; if (this.state !== 'fly') this.fly(); this.board.clear(); this.ui.touch(); this.respawn(); this.lock = m.delay / 1000; this.lit = 9; });
    n.addEventListener('lap', ({ detail: m }) => { const e = this.board.get(m.id) || { laps: 0, best: Infinity, total: null }; e.laps = m.lap; e.best = Math.min(e.best, m.time); e.total = m.total; this.board.set(m.id, e); this.ui.touch(); });
  }
  ctxResume() { if (this.audio.ctx?.state === 'suspended') this.audio.ctx.resume(); }
  dropRemote(id) { this.trails.delete(id); if (this.following === id) this.stopFollow('They left. You have control'); const r = this.remotes.get(id); if (!r) return; this.scene.remove(r.group); r.dispose(); this.remotes.delete(id); this.audio.drop(id); this.osd.dropTag(id); }
  // ---------- following a friend ----------
  startFollow(id) {
    if (!this.remotes.has(id) || this.lock > 0) return; const sw = this.input.cfg?.arm && this.radio && !this.input.cfg.arm.toggle;
    if (!this.armed) { if (this.crashed || (sw && this.input.prev.arm !== 1)) { this.ui.toast(this.crashed ? 'Wait until you are back on the pad' : 'Flip your arm switch on first'); return; } this.fc.reset(); this.armed = true; this.manual = false; }
    this.following = id; this.trails.get(id).joined = false; this.hands = { ...this.input.sticks }; this.grace = 0.6; this.ui.toast(`Following ${this.net.room.pilots.find((p) => p.id === id)?.name || 'pilot'}. Move a stick to take over`); this.ui.touch();
  }
  stopFollow(why = 'You have control') { if (this.following === null) return; this.following = null; this.gimbal = null; this.ui.toast(why); this.ui.touch(); }
  /** F: follow the nearest pilot, then the next, then nobody. */
  cycleFollow() { const ids = [...this.remotes].sort((a, b) => (a[1].dist ?? 1e9) - (b[1].dist ?? 1e9)).map((e) => e[0]).sort((a, b) => (this.following === null ? 0 : a - b)); if (!ids.length) { this.ui.toast('Follow works when a friend is flying in your room'); return; } const k = this.following === null ? 0 : ids.indexOf(this.following) + 1; if (k >= ids.length) this.stopFollow(); else this.startFollow(ids[k]); }
  nextLed() { const i = PATTERNS.findIndex((p) => p[0] === settings.led), n = PATTERNS[(i + 1) % PATTERNS.length]; settings.led = n[0]; save(); this.ui.toast('Lights: ' + n[1]); }

  reset() { if (this.lock > 0) return; this.manual = false; this.respawn(); }
  nextCamera() { const l = ['fpv', 'chase', 'ground']; settings.camera = l[(l.indexOf(settings.camera) + 1) % 3]; this.cut = 2; this.chase = null; save(); this.ui.toast({ fpv: 'FPV camera', chase: 'Cinematic camera', ground: 'Line of sight' }[settings.camera]); }
  nextMode() { const l = ['angle', 'horizon', 'acro']; this.mode = l[(l.indexOf(this.mode) + 1) % 3]; }

  simulate(dt) {
    const { quad: q, fc, input, env, race } = this, s = { ...input.sticks }, W = settings.calm ? 0 : settings.wind;
    env.wind[0] = W * 0.8; env.wind[2] = W * 0.55; env.gust = W * 0.35; env.infiniteBattery = settings.infinite;
    this.noArm -= dt;
    if (this.lock > 0) { this.lock -= dt; const n = Math.ceil(this.lock); if (n < this.lit && n <= 3) { this.lit = n; this.audio.beep(n > 0 ? 880 : 1760, n > 0 ? 0.12 : 0.45, 0.2); } if (this.lock <= 0) this.goT = 1; }
    // Following: any clear stick movement hands control back
    let auto = false; if (this.following !== null) {
      const h = this.spring ? REST : this.hands, m = Math.max(Math.abs(s.roll - h.roll), Math.abs(s.pitch - h.pitch), Math.abs(s.yaw - h.yaw), this.spring ? Math.abs(s.throttle - 0.5) * 1.6 : 0), lead = this.remotes.get(this.following);
      this.grace -= dt; if ((m > 0.3 && this.grace < 0) || this.lock > 0) this.stopFollow(this.lock > 0 ? 'Race starting. You have control' : undefined); else if (lead && this.armed && !this.crashed) { auto = true; Object.assign(s, this.trails.get(this.following).steer(q, lead.state)); }
    }
    // Without an arm switch the quad arms itself once the throttle has been low for a moment
    const sw = input.cfg?.arm && this.radio, ready = this.spring || s.throttle < 0.04;
    this.low = ready ? this.low + dt : 0;
    if (!this.armed && !this.crashed && this.lock <= 0) {
      if (sw && !input.cfg.arm.toggle) { if (input.prev.arm === 1 && ready) this.arm(true); } else if (!this.manual && this.low > 0.4) this.arm(true);
    }
    if (!auto && this.spring && !this.assist) s.throttle = s.throttle < 0.5 ? s.throttle * 0.4 : 0.2 + (s.throttle - 0.5) * 1.6;
    this.acc = Math.min(this.acc + dt, 0.06);
    q.impact = 0; const mode = auto ? 'angle' : this.mode, alt = auto || this.assist, dead = q.soc <= 0;
    while (this.acc >= DT) {
      this.acc -= DT;
      q.step(DT, this.armed && !dead ? fc.update(DT, s, q, mode, alt) : null, this.world, env);
      const e = this.crashed ? null : race.update(DT, q.p); if (e) this.raceEvent(e);
      if (MAP.water && q.p[1] < this.terrain.waterAt(q.p[0], q.p[2]) + 0.02 && this.terrain.depth(q.p[0], q.p[2]) > 0) { this.crash(4); q.v[0] *= 0.99; q.v[2] *= 0.99; q.v[1] = q.v[1] * 0.97 + 0.004; }
    }
    if (q.impact > 0.8 && !this.crashed) { if (settings.damage && !settings.calm && q.impact > 7.5) this.crash(q.impact); else { const now = performance.now(); if (now - (this.hitAt || 0) > 120) { this.hitAt = now; this.audio.hit(q.impact * 0.5); } } }
    this.flip = q.touching && q.r[4] < 0.35 ? this.flip + dt : 0; if (this.flip > 1.2) this.crash(1);
    if (this.armed) this.flown += dt;
    if (this.crashed) { this.crashT += dt; if (settings.respawn && this.crashT > 2) this.reset(); }
    this.edge = Math.max(Math.abs(q.p[0]), Math.abs(q.p[2])) - (HALF - 160); if (this.edge > 130) this.reset();
    if (race.running) { this.recT = (this.recT || 0) + dt; if (this.recT > 0.05) { this.recT = 0; this.rec.push([+race.lapTime.toFixed(3), ...q.p.map((v) => +v.toFixed(2)), ...q.q.map((v) => +v.toFixed(3))]); } }
  }

  raceEvent(e) {
    if (e.type === 'start') { this.audio.gate(); this.rec = []; this.osd.flash('Go'); return; }
    if (e.type === 'gate') { this.audio.gate(); this.osd.split(e); return; }
    this.audio.lap(); const id = this.loc.id, old = settings.bests[id], best = !old || e.time < old; this.osd.lap(e, old);
    if (best) { settings.bests[id] = +e.time.toFixed(3); save(); this.ghost = this.rec; try { localStorage.setItem('kestrel.ghost.' + id, JSON.stringify(this.rec)); } catch { /* storage full */ } }
    this.rec = []; this.net.send({ type: 'lap', time: e.time, lap: e.lap, total: e.total });
  }

  // ---------- view ----------
  /** Behind the menu: a slow drift over the chosen place. */
  placeMenuCamera(dt) {
    this.menuT += dt; const [p, l] = this.loc.view, c = this.camera, t = this.menuT * 0.06, d = Math.hypot(l[0] - p[0], l[2] - p[2]), s = Math.sin(t) * Math.min(26, d * 0.09), nx = -(l[2] - p[2]) / d, nz = (l[0] - p[0]) / d;
    c.position.set(p[0] + nx * s, p[1] + Math.sin(t * 1.7) * d * 0.006, p[2] + nz * s); c.fov = c.aspect < 1 ? 78 : 58; c.near = 0.3; c.updateProjectionMatrix(); c.lookAt(...l);
    c.rotateX(c.aspect < 1 ? -0.3 : -0.16);   // the menu covers the lower part, so lift the scene above it
  }
  /** The drone hangs in front of the view behind the menu, turning slowly. */
  pose(dt) {
    const c = this.camera, g = this.drone.group, t = this.menuT, tall = c.aspect < 1, e = (this._pe ||= new THREE.Euler()), far = PAGES.has(this.ui.name) ? 60 : 1;
    c.updateMatrixWorld(); g.position.set(tall ? 0.02 : 0.2 + 0.24 * Math.min(c.aspect, 2.2), (tall ? 0.46 : 0.2) + 0.012 * Math.sin(t * 0.9), -1.25 * far).applyMatrix4(c.matrixWorld);
    // The interceptor climbs away; the quads turn their camera and top side to the viewer
    if (this.drone.kind !== 'interceptor') e.set(0.5 + 0.05 * Math.sin(t * 0.7), 2.5 + 0.22 * Math.sin(t * 0.33), 0.08 * Math.sin(t * 0.51), 'XYZ'); else e.set(-1.02 + 0.05 * Math.sin(t * 0.7), 0.95 + 0.16 * Math.sin(t * 0.33), 0.1 + 0.1 * Math.sin(t * 0.51), 'YXZ'); g.quaternion.setFromEuler(e).premultiply(c.quaternion); this.drone.update(dt, 1500);
  }
  /** Calm cruise: the camera glides after the quad, and most of the sway and roll is taken out. */
  steady(q, dt) {
    if (!settings.calm) { this.glide = null; return q; }
    const g = (this.glide ||= q.clone()), e = (this._e ||= new THREE.Euler()), t = (this._t ||= new THREE.Quaternion()); if (this.cut > 0) g.copy(q);
    e.setFromQuaternion(q, 'YXZ'); if (this.mode !== 'acro') { e.x *= 0.45; e.z *= 0.55; } t.setFromEuler(e); return g.slerp(t, 1 - Math.exp(-dt * 5.5));
  }
  placeCamera(dt) {
    const c = this.camera, q = this.quad, v = settings.camera, d = this.drone.group; c.near = v === 'ground' ? 0.3 : 0.08;
    const R = this._q ||= new THREE.Quaternion(), V = this._v ||= new THREE.Vector3();
    if (v === 'fpv') {
      const lead = this.following !== null && !this.crashed && this.remotes.get(this.following); c.fov = lead ? (this.zoom = (this.zoom ?? 74) + (clamp(78 - (lead.dist ?? 8) * 1.7, 38, 74) - (this.zoom ?? 74)) * Math.min(1, dt * 2)) : settings.fov;
      if (lead) {
        // While following, the camera turns to keep the leader in the picture, like a gimbal
        const M = (this._m ||= new THREE.Matrix4()); V.set(...lead.state.p); V.y += 0.1; if (V.distanceTo(d.position) > 0.6) { M.lookAt(d.position, V, c.up); R.setFromRotationMatrix(M); } else R.copy(c.quaternion);
        this.gimbal = this.gimbal && this.cut <= 0 ? this.gimbal.slerp(R, 1 - Math.exp(-dt * 6)) : R.clone(); c.quaternion.copy(this.gimbal);
      } else c.quaternion.copy(this.steady(d.quaternion, dt)).multiply(R.setFromAxisAngle(V.set(1, 0, 0), settings.tilt * Math.PI / 180));
      const k = this.armed && !settings.calm ? 0.0005 + q.propwash * 0.004 : 0; c.quaternion.multiply(R.set((Math.random() - 0.5) * k, (Math.random() - 0.5) * k, (Math.random() - 0.5) * k, 1).normalize());
      c.position.copy(d.position).add(V.set(0, 0.03, -0.085).applyQuaternion(d.quaternion));
    } else if (v === 'chase') {
      // Flown like a camera drone on the tail of ours: it swings wide in turns, leans with the bank, drifts to one side and opens the lens with speed
      const yaw = Math.atan2(q.r[2], q.r[8]), sp = Math.hypot(...q.v), rush = smoothstep(4, 32, sp);
      this.chase ||= { yaw, back: 1.5, lean: 0, fov: 58, t: 0 }; this.chase.t += dt; let e = yaw - this.chase.yaw; e = Math.atan2(Math.sin(e), Math.cos(e)); this.chase.yaw += e * (1 - Math.exp(-dt * 3.6)); this.chase.back += (1.3 + sp * 0.02 - this.chase.back) * (1 - Math.exp(-dt * 3)); this.chase.fov += (58 + 20 * rush - this.chase.fov) * (1 - Math.exp(-dt * 2.5)); c.fov = this.chase.fov;
      const b = this.chase.back, T = this.chase.t, S = Math.sin(this.chase.yaw), C = Math.cos(this.chase.yaw), side = (0.34 * Math.sin(T * 0.31 + 0.6) + 0.1 * Math.sin(T * 0.83)) * (1 - 0.35 * rush), bob = 0.012 * Math.sin(T * 1.7) + 0.02 * rush * Math.sin(T * 7.3) * Math.sin(T * 5.1); c.position.set(q.p[0] + S * b + C * side, q.p[1] + 0.3 + b * 0.05 + bob, q.p[2] + C * b - S * side);
      c.position.y = Math.max(c.position.y, this.terrain.surface(c.position.x, c.position.z) + 0.25); c.lookAt(q.p[0] - Math.sin(this.chase.yaw) * 1.2, q.p[1] + 0.2, q.p[2] - Math.cos(this.chase.yaw) * 1.2);
      const lean = clamp(Math.atan2(-q.r[3], Math.hypot(q.r[4], q.r[5])), -1, 1); this.chase.lean += (lean * 0.3 - this.chase.lean) * (1 - Math.exp(-dt * 3)); c.rotateZ(-this.chase.lean);
    } else {
      const s = this.loc.spawn, x = s.x + Math.sin(s.yaw) * 5, z = s.z + Math.cos(s.yaw) * 5; c.position.set(x, this.terrain.surface(x, z) + 1.75, z); c.lookAt(d.position); c.fov = clamp(1500 / (c.position.distanceTo(d.position) + 18), 7, 60);
    }
    c.updateProjectionMatrix();
  }

  /** One bad frame must not stop the game. A long run of them means something is broken: start clean. */
  tick(now) {
    try { this.frame(now); this.bad = 0; } catch (e) { if (!this.bad) console.error(e); if ((this.bad = (this.bad || 0) + 1) > 90) this.recover(); }
  }
  frame(now) {
    if (this.busy) { this.last = now; return; }
    // A settings page hides the scenery: draw it now and then, so the sticks and calibration stay quick
    if (this.state !== 'fly' && PAGES.has(this.ui.name) && (this.skipped = (this.skipped || 0) + 1) % 8) {
      const dt = Math.min(Math.max(0, (now - this.last) / 1000), 0.1); this.last = now; this.input.poll(dt); this.net.update(dt, { p: this.quad.p, q: this.quad.q, v: [0, 0, 0] }, 0, 0); this.ui.tick(dt); return;
    }
    if (this.resized) { this.resized = false; this.resize(); }
    const raw = Math.max(0, (now - this.last) / 1000), dt = Math.min(raw, 0.1); this.last = now; TIME.value += dt; ATM.aSky.value[1] = TIME.value;
    this.input.poll(dt); if (this.state === 'fly') { this.simulate(dt); if (this.armed) this.airtime = (this.airtime || 0) + dt; }
    const q = this.quad, d = this.drone; d.group.position.set(...q.p); d.group.quaternion.set(...q.q);
    d.update(dt, (q.m[0] + q.m[1] + q.m[2] + q.m[3]) / 4);
    const flying = this.state !== 'menu', fpv = flying && settings.camera === 'fpv'; d.group.visible = !fpv; d.setKind(settings.airframe);
    if (flying) this.placeCamera(dt); else { this.placeMenuCamera(dt); this.pose(dt); }

    // Everyone else
    const cam = this.camera, t = performance.now() / 1000;
    if (this.net.online) for (const [id, tr] of this.net.tracks) {
      const s = tr.sample(t); if (!s || id === this.net.id) continue; let m = this.remotes.get(id);
      if (!m) { m = new DroneModel(PILOT_COLORS[id % 4]); this.remotes.set(id, m); this.trails.set(id, new Follow((x, z) => this.terrain.surface(x, z), (x, y, z, r) => { this.world.near(x, y, z); return this.world.contact(x, y, z, r, (this._hit ||= {})); })); m.state = { p: [0, 0, 0], v: [0, 0, 0] }; this.scene.add(m.group, m.lights.trail); this.ui.touch(); }
      const st = m.state; for (let i = 0; i < 3; i++) { if (dt > 0) st.v[i] += (clamp((s.p[i] - st.p[i]) / dt, -70, 70) - st.v[i]) * Math.min(1, dt * 9); st.p[i] = s.p[i]; } if (!(s.flags & 2)) this.trails.get(id).record(s.p, Math.hypot(...st.v));
      m.behind = ((s.flags >> 2) & 7) - 1; m.lights.pattern = PATTERNS[(s.flags >> 5) & 7]?.[0] || 'steady';
      m.group.position.set(...s.p); m.group.quaternion.set(...s.q); m.update(dt, s.flags & 1 ? 900 + s.thr * 2200 : 0);
      m.setKind(settings.airframe); const dist = m.group.position.distanceTo(cam.position); this.audio.remote(id, dist, ((m.dist ?? dist) - dist) / Math.max(dt, 0.001), s.thr, (s.flags & 1) && this.state === 'fly'); m.dist = dist; m.crashed = !!(s.flags & 2);
      m.group.scale.setScalar(clamp(dist / 28, 1, 6)); m.lights.update(dt, m.group.position, cam.position, this.lens, this.dark, m.group.scale.x);   // stay visible at range
    }
    if (this.state !== 'pause') this.net.update(dt, q, this.fc.throttle, (this.armed ? 1 : 0) | (this.crashed ? 2 : 0) | ((this.following ?? -1) + 1) << 2 | this.ledIndex << 5); else this.net.update(dt, { p: q.p, q: q.q, v: [0, 0, 0] }, 0, this.ledIndex << 5);
    const G = this.ghost, gm = this.ghostModel.group; gm.visible = !!(flying && settings.ghost && G?.length && this.race.running && !this.net.online);
    if (gm.visible) { const lt = this.race.lapTime; if (!this.gi || G[this.gi]?.[0] > lt) this.gi = 0; while (this.gi < G.length - 2 && G[this.gi + 1][0] < lt) this.gi++; const a = G[this.gi], b = G[this.gi + 1] || a, k = clamp((lt - a[0]) / ((b[0] - a[0]) || 1)); gm.position.set(a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k, a[3] + (b[3] - a[3]) * k); (this._a ||= new THREE.Quaternion()).set(...a.slice(4)).normalize(); gm.quaternion.set(...b.slice(4)).normalize().slerp(this._a, 1 - k); this.ghostModel.update(dt, 1800); if (gm.position.distanceTo(cam.position) < 0.8) gm.visible = false; }

    this.drone.lights.pattern = settings.led; this.drone.lights.update(dt, d.group.position, cam.position, this.lens, this.dark, 1, flying && !fpv); this.ghostModel.setKind(settings.airframe);
    if (this.night) { const on = flying && settings.headlight && settings.led !== 'off'; this.head.intensity = on ? 150 : 0; if (on) { this.head.position.set(0, 0.03, -0.16).applyQuaternion(d.group.quaternion).add(d.group.position); this.head.target.position.set(0, 0.12, -1).applyQuaternion(d.group.quaternion).add(d.group.position); } }
    // World follows the camera
    this.air?.update(cam.position, this.lens, flying ? d.group.position : null, this.armed ? clamp((q.m[0] + q.m[1] + q.m[2] + q.m[3]) / 9000) : 0, this.terrain);
    const cp = cam.position; this.sky.mesh.position.copy(cp); this.ground.update(cp, this.q.detail); this.forest.update(cp, this.q.trees); this.grass?.update(cp, cp.y - this.terrain.height(cp.x, cp.z)); this.structs.update(dt); this.townView?.update(dt, this.renderer.domElement.height / (2 * Math.tan(cam.fov * Math.PI / 360)) / 4, cp); this.gatesView.update(this.race.done ? -1 : this.race.next, TIME.value, this.night);
    const menu = !flying; const f = (this._f ||= new THREE.Vector3()); cam.getWorldDirection(f); const e = this.shadowR, S = this.sun.shadow.camera; if (S.right !== e) { S.left = S.bottom = -e; S.right = S.top = e; S.updateProjectionMatrix(); }
    f.y = 0; f.normalize().multiplyScalar(e * 0.6).add(cp); const tx = 2 * e / this.sun.shadow.mapSize.x * 8; f.set(Math.round(f.x / tx) * tx, Math.round(f.y / tx) * tx, Math.round(f.z / tx) * tx);
    this.sun.target.position.copy(f); this.sun.position.copy(f).addScaledVector(this.sky.sunDir, 350);

    if (this.state === 'fly') { const a = Math.hypot(...q.v); this.audio.update(q, settings.camera === 'ground' ? 0 : a, this.fc.throttle, true, settings.calm); this.osd.update(dt); }
    this.audio.ambience(this.state === 'fly' && settings.calm, dt, this.night || LIT.value > 0.5);
    this.ui.tick(dt);
    this.fade = Math.max(0, this.fade - dt * 3.5);
    const home = this.loc.spawn, range = Math.hypot(q.p[0] - home.x, q.p[2] - home.z), an = fpv ? settings.analog : 0;
    this.renderer.info.reset();
    // Modest graphics chips redraw shadows every other frame
    const sm = this.renderer.shadowMap; sm.autoUpdate = this.q.shadow > 1024 || menu; if (!sm.autoUpdate && ((this.odd = ((this.odd || 0) + 1) % (this.lite ? 3 : 2)) === 0 || this.cut > 0)) sm.needsUpdate = true;
    const near = !fpv && settings.camera !== 'ground' || menu, chase = flying && settings.camera === 'chase', D = d.group.position;
    this.post.render(dt, { film: this.film, mist: this.mist, cast: this.sun.intensity > 1.4 && !this.night, lite: this.lite > 1, long: chase, max: chase ? 0.1 : 0.07, keep: near && !(menu && PAGES.has(this.ui.name)) ? { p: D, r: 0.34 } : null, focus: near ? [Math.max(0.6, D.distanceTo(cp)), menu ? 0.0016 : 0.0026, 0.006] : null, sun: this.sky.sunDir, beams: this.night ? 0.12 : { golden: 0.5, midday: 0.16, overcast: 0.05, winterline: 0.55, autumn: 0.62 }[this.shown] ?? 0.2, cut: this.cut-- > 0 || menu, blur: chase ? settings.blur * 1.9 : fpv ? settings.blur : settings.blur * 0.4, lens: fpv ? 0.16 : 0, analog: an, noise: an ? clamp(smoothstep(350, 1700, range) * 0.75 + (this.crashed ? 0.35 : 0) + smoothstep(40, 130, this.edge ?? -1) + 0.03) : 0, fade: this.fade });
    this.cut = Math.max(this.cut, 0); this.pace(raw);
  }

  get fps() { return this.pacer.fps; }
  /** Resizing wipes the canvas, so it waits until just before the next frame is drawn. Doing it here would flash black. */
  pace(dt) { if (this.pacer.step(dt, settings.scaleAuto)) { this.resized = true; this.ease(); try { localStorage.setItem('kestrel.pace', this.pacer.scale.toFixed(1)); } catch { /* learned again next time */ } } }
  /** As the picture gets coarser to keep the pace, effects go too: first grass, specks and shadow rate, then what is read from depth. */
  ease() { const s = this.pacer.scale, l = (this.lite = s < 0.65 ? 2 : s < 0.85 ? 1 : 0), k = [1, 0.6, 0.35][l]; if (this.grass) this.grass.mesh.geometry.instanceCount = Math.round(this.q.grass * k); this.air?.thin(k); }
}

import.meta.hot?.accept(() => location.reload());

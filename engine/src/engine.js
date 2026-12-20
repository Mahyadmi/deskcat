// DeskCat 3D engine: renders the cat, runs its brain, talks to the macOS app.
// Coordinates: "global" = macOS screen points, origin bottom-left, y up (same as NSEvent.mouseLocation).
// The macOS window is a small transparent panel that follows the cat; the cat stands at world origin.

import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import defaultModel from '../assets/cat.glb';

// ---------------------------------------------------------------------------------------------
// Constants
const PPM = 260;              // screen points per metre at size 1.0
export const BASE_W = 360;    // window size (points) at size 1.0
export const BASE_H = 330;
export const BASE_ANCHOR = 62; // feet height inside the window (points from bottom)
const PITCH = 0.26;           // camera looks slightly down
const CAT_HEIGHT = 0.56;      // metres, models get normalised to this

const clamp = (v, a, b) => Math.min(Math.max(v, a), b);
const lerp = (a, b, t) => a + (b - a) * t;
const rand = (a, b) => a + Math.random() * (b - a);
const angDiff = (a, b) => { let d = b - a; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; return d; };
const damp = (dt, k) => 1 - Math.exp(-dt * k);

// ---------------------------------------------------------------------------------------------
// Bridge to the macOS app
// macOS: WKWebView message handler.  Windows: Electron preload bridge.
const native = window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.deskcat;
const electron = window.deskcatNative;
const posts = [];
function post(msg) {
  if (native) native.postMessage(msg);
  else if (electron) electron.post(msg);
  else { posts.push(msg); if (posts.length > 400) posts.shift(); }
}

// Mouse buttons: macOS polls them globally; on Windows they come from DOM events on the cat
// (the window only receives clicks while the cursor is on the cat). A press is latched so a
// very quick click between two frames is never missed.
let domButtons = 0, domLatch = 0;
const btnBit = (e) => (e.button === 0 ? 1 : e.button === 2 ? 2 : 0);
window.addEventListener('mousedown', (e) => { domButtons |= btnBit(e); domLatch |= btnBit(e); });
window.addEventListener('mouseup', (e) => { domButtons &= ~btnBit(e); });
window.addEventListener('blur', () => { domButtons = 0; });

export const settings = {
  scale: 1, follow: true, activity: 0.5, coat: 'ginger', name: 'Mochi',
  hearts: true,
};
let screens = null;                                  // [{x,y,w,h}] visible frames
const input = { mx: 0, my: 0, buttons: 0, has: false };

// ---------------------------------------------------------------------------------------------
// Renderer & scene
const canvas = document.getElementById('gl');
const fx = document.getElementById('fx');
const fctx = fx.getContext('2d');

const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, premultipliedAlpha: true, powerPreference: 'low-power' });
renderer.setClearColor(0x000000, 0);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;

const scene = new THREE.Scene();
scene.add(new THREE.HemisphereLight(0xfff8f0, 0x8a7560, 1.45));
const keyLight = new THREE.DirectionalLight(0xfff0dc, 2.4);
keyLight.position.set(1.4, 3.2, 2.4);
keyLight.castShadow = true;
keyLight.shadow.mapSize.set(1024, 1024);
Object.assign(keyLight.shadow.camera, { left: -0.7, right: 0.7, top: 0.7, bottom: -0.7, near: 0.5, far: 8 });
keyLight.shadow.bias = -0.0004;
keyLight.shadow.normalBias = 0.012;
keyLight.shadow.radius = 4;
scene.add(keyLight, keyLight.target);
const rimLight = new THREE.DirectionalLight(0xcfe0ff, 1.3);
rimLight.position.set(-2, 2.2, -2.5);
scene.add(rimLight);
const fillLight = new THREE.DirectionalLight(0xffffff, 0.35);
fillLight.position.set(-1.2, 0.8, 3);
scene.add(fillLight);

// Soft shadow catcher + contact shadow blob
const shadowPlane = new THREE.Mesh(new THREE.PlaneGeometry(3, 3), new THREE.ShadowMaterial({ opacity: 0.2 }));
shadowPlane.rotation.x = -Math.PI / 2;
shadowPlane.receiveShadow = true;
scene.add(shadowPlane);

function blobTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d');
  const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  gr.addColorStop(0, 'rgba(0,0,0,0.55)'); gr.addColorStop(0.55, 'rgba(0,0,0,0.22)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
const blob = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 0.5),
  new THREE.MeshBasicMaterial({ map: blobTexture(), transparent: true, depthWrite: false, toneMapped: false }));
blob.rotation.x = -Math.PI / 2;
blob.position.y = 0.002;
blob.renderOrder = -1;
scene.add(blob);

const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.05, 30);
let W = 0, H = 0, A = BASE_ANCHOR, DPR = 1;

function layout() {
  W = window.innerWidth; H = window.innerHeight;
  DPR = Math.min(window.devicePixelRatio || 1, 2);
  renderer.setPixelRatio(DPR);
  renderer.setSize(W, H, false);
  fx.width = Math.round(W * DPR); fx.height = Math.round(H * DPR);
  const s = settings.scale, ppm = PPM * s;
  A = BASE_ANCHOR * s;
  camera.left = -W / 2 / ppm; camera.right = W / 2 / ppm;
  camera.top = (H - A) / ppm; camera.bottom = -A / ppm;
  camera.position.set(0, Math.sin(PITCH) * 6, Math.cos(PITCH) * 6);
  camera.lookAt(0, 0, 0);
  camera.updateProjectionMatrix();
}
window.addEventListener('resize', layout);
window.addEventListener('contextmenu', (e) => e.preventDefault());

// ---------------------------------------------------------------------------------------------
// The cat model
let cat = null;
const CLIP_NAMES = {
  idle: ['idle', 'idle_01', 'idle01', 'stand'],
  look: ['idle_alt', 'idle_02', 'look', 'lookaround', 'idle2'],
  walk: ['walk', 'walk_01'],
  run: ['run', 'gallop', 'trot', 'run_01'],
  jump: ['jump', 'pounce', 'jump_01'],
  sit: ['sit', 'sitting', 'sit_idle', 'sitting_idle_01', 'idle_sit'],
  sleep: ['sleep', 'lie', 'lay', 'sleeping'],
  eat: ['eat', 'eating', 'eating_01'],
  meow: ['call', 'meow', 'shout', 'shout_01'],
  swipe: ['attack', 'swipe', 'attack_01'],
  flinch: ['hit', 'flinch', 'shaken', 'shaken_01'],
};
const LOOPING = new Set(['idle', 'walk', 'run', 'sit', 'sleep']);

function findClip(clips, names) {
  const lower = clips.map((c) => [c.name.toLowerCase(), c]);
  for (const n of names) { const hit = lower.find(([l]) => l === n); if (hit) return hit[1]; }
  for (const n of names) { const hit = lower.find(([l]) => l.includes(n)); if (hit) return hit[1]; }
  return null;
}

function findBone(root, re, not) {
  let found = null;
  root.traverse((o) => { if (!found && (o.isBone || o.type === 'Bone' || o.type === 'Object3D') && re.test(o.name) && !(not && not.test(o.name))) found = o; });
  return found;
}

async function loadModel(bytes) {
  const loader = new GLTFLoader();
  const buf = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
  const gltf = await loader.parseAsync(buf, '');
  const holder = new THREE.Group();     // yaw / squash / carry swing
  const model = gltf.scene;

  // Normalise size and put the feet on the ground
  model.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(model);
  const size = box.getSize(new THREE.Vector3());
  const k = CAT_HEIGHT / Math.max(size.y, 1e-4);
  model.scale.multiplyScalar(k);
  model.updateMatrixWorld(true);
  const box2 = new THREE.Box3().setFromObject(model);
  const c2 = box2.getCenter(new THREE.Vector3());
  model.position.x -= c2.x; model.position.z -= c2.z; model.position.y -= box2.min.y;
  holder.add(model);

  const meshes = [];
  let rayMesh = null;
  model.traverse((o) => {
    if (o.isMesh) {
      const lod = /lod[1-9]/i.test(o.name);
      if (lod) { o.visible = false; if (!rayMesh) rayMesh = o; return; }
      o.castShadow = true; o.receiveShadow = false; o.frustumCulled = false;
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      mats.forEach((m) => { m.side = THREE.DoubleSide; if (m.map) m.userData.origMap = m.map; });
      meshes.push(o);
    }
  });
  if (!rayMesh) rayMesh = meshes[0];

  // Bones we drive on top of the animation
  const bones = {
    head: findBone(model, /head/i, /top|end/i),
    neck: findBone(model, /neck/i),
    lids: findBone(model, /lid/i),
    jaw: findBone(model, /jaw/i),
    earL: findBone(model, /ear.*(_l|left|\.l)$/i) || findBone(model, /ear_?l/i),
    earR: findBone(model, /ear.*(_r|right|\.r)$/i) || findBone(model, /ear_?r/i),
    tail1: findBone(model, /tail_?1|tail\.001|tail$/i),
    tail2: findBone(model, /tail_?2|tail\.002/i),
  };

  // "Forward" direction of head and neck in their own space, measured in the rest pose (cat faces +Z)
  holder.updateMatrixWorld(true);
  const fwd = {};
  for (const n of ['head', 'neck']) {
    if (bones[n]) {
      const q = bones[n].getWorldQuaternion(new THREE.Quaternion());
      fwd[n] = new THREE.Vector3(0, 0, 1).applyQuaternion(q.invert()).normalize();
    }
  }
  const rest = {};
  for (const n of ['lids', 'earL', 'earR', 'tail1', 'tail2', 'jaw']) {
    if (bones[n]) rest[n] = { p: bones[n].position.clone(), q: bones[n].quaternion.clone() };
  }

  const mixer = new THREE.AnimationMixer(model);
  const actions = {};
  for (const [key, names] of Object.entries(CLIP_NAMES)) {
    const clip = findClip(gltf.animations, names);
    if (clip) actions[key] = mixer.clipAction(clip);
  }
  if (!actions.idle && gltf.animations.length) actions.idle = mixer.clipAction(gltf.animations[0]);
  for (const k2 of Object.keys(CLIP_NAMES)) if (!actions[k2]) actions[k2] = actions[k2 === 'run' ? 'walk' : 'idle'] || actions.idle;

  // How far the eyelids move to close, read from the sleep clip (if the model has animated lids)
  let lidClosed = null;
  if (bones.lids && actions.sleep) {
    const tr = actions.sleep.getClip().tracks.find((t) => t.name === `${bones.lids.name}.position`);
    if (tr) lidClosed = new THREE.Vector3(tr.values[0], tr.values[1], tr.values[2]).sub(rest.lids.p);
  }

  if (cat) { scene.remove(cat.holder); cat.mixer.stopAllAction(); }
  scene.add(holder);
  cat = { holder, model, meshes, rayMesh, bones, fwd, rest, mixer, actions, lidClosed, current: null, currentKey: '' };
  mixer.addEventListener('finished', (e) => brain.onClipFinished(e.action));
  applyCoat(settings.coat);
  play(brain.clipFor(brain.state), { fade: 0 });
  post({ t: 'ready' });
  post({ t: 'status', text: `${settings.name || 'Your cat'} ${STATUS[brain.state] || ''}` });
}

function play(key, { fade = 0.25, timeScale = 1, at = null } = {}) {
  if (!cat) return;
  const a = cat.actions[key] || cat.actions.idle;
  if (!a) return;
  const once = !LOOPING.has(key);
  if (a === cat.current && !once) { a.timeScale = timeScale; cat.currentKey = key; return; }
  a.reset();
  a.setLoop(once ? THREE.LoopOnce : THREE.LoopRepeat, Infinity);
  a.clampWhenFinished = once;
  a.timeScale = timeScale;
  if (at !== null) a.time = at * a.getClip().duration;
  a.setEffectiveWeight(1);
  a.play();
  if (cat.current && cat.current !== a && fade > 0) a.crossFadeFrom(cat.current, fade, false);
  else if (cat.current && cat.current !== a) cat.current.stop();
  cat.current = a; cat.currentKey = key;
}

// ---------------------------------------------------------------------------------------------
// Fur colours: recolour the orange parts of the albedo texture, keep eyes, nose, ears, white fur
const COATS = {
  ginger: null,
  grey:   { h: 215, s: 0.09, v: 0.70, stripe: 0.68 },
  black:  { h: 260, s: 0.10, v: 0.30, stripe: 0.80 },
  cream:  { h: 36,  s: 0.28, v: 1.04, stripe: 0.88 },
  choc:   { h: 22,  s: 0.55, v: 0.55, stripe: 0.75 },
  silver: { h: 205, s: 0.05, v: 1.08, stripe: 0.55 },
};
const coatCache = {};

function rgb2hsv(r, g, b) {
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
  let h = 0;
  if (d > 1e-6) {
    if (mx === r) h = ((g - b) / d) % 6; else if (mx === g) h = (b - r) / d + 2; else h = (r - g) / d + 4;
    h *= 60; if (h < 0) h += 360;
  }
  return [h, mx === 0 ? 0 : d / mx, mx];
}
function hsv2rgb(h, s, v) {
  const c = v * s, x = c * (1 - Math.abs(((h / 60) % 2) - 1)), m = v - c;
  let r = 0, g = 0, b = 0;
  if (h < 60) [r, g, b] = [c, x, 0]; else if (h < 120) [r, g, b] = [x, c, 0]; else if (h < 180) [r, g, b] = [0, c, x];
  else if (h < 240) [r, g, b] = [0, x, c]; else if (h < 300) [r, g, b] = [x, 0, c]; else [r, g, b] = [c, 0, x];
  return [r + m, g + m, b + m];
}

function recolor(tex, coat) {
  const img = tex.image;
  const w = img.width, h = img.height;
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(img, 0, 0);
  const d = g.getImageData(0, 0, w, h);
  const px = d.data;
  for (let i = 0; i < px.length; i += 4) {
    const r = px[i] / 255, gg = px[i + 1] / 255, b = px[i + 2] / 255;
    const [hh, ss, vv] = rgb2hsv(r, gg, b);
    if (hh < 14 || hh > 52 || ss < 0.28) continue;            // not orange fur
    const amt = clamp((ss - 0.28) / 0.15, 0, 1) * clamp((hh - 14) / 5, 0, 1) * clamp((52 - hh) / 5, 0, 1);
    // darker orange = stripes; keep that contrast
    const shade = Math.pow(vv, 1.0) * (ss > 0.75 ? coat.stripe : 1);
    const [nr, ng, nb] = hsv2rgb(coat.h, coat.s, clamp(shade * coat.v, 0, 1));
    px[i] = lerp(px[i], nr * 255, amt); px[i + 1] = lerp(px[i + 1], ng * 255, amt); px[i + 2] = lerp(px[i + 2], nb * 255, amt);
  }
  g.putImageData(d, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.flipY = tex.flipY; t.colorSpace = tex.colorSpace; t.wrapS = tex.wrapS; t.wrapT = tex.wrapT;
  t.anisotropy = 4; t.needsUpdate = true;
  return t;
}

function applyCoat(name) {
  if (!cat) return;
  const coat = COATS[name] || null;
  for (const mesh of [...cat.meshes, cat.rayMesh]) {
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const m of mats) {
      const orig = m.userData.origMap;
      if (!orig) continue;
      if (!coat) { m.map = orig; m.needsUpdate = true; continue; }
      const key = `${orig.uuid}:${name}`;
      if (!coatCache[key]) { try { coatCache[key] = recolor(orig, coat); } catch (e) { coatCache[key] = orig; } }
      m.map = coatCache[key]; m.needsUpdate = true;
    }
  }
}

// ---------------------------------------------------------------------------------------------
// Particles (hearts, Zzz, !) drawn on a 2D canvas over the 3D view
const particles = [];
function spawn(kind, x, y, extra = {}) {
  if (particles.length > 40) particles.shift();
  particles.push({ kind, x, y, vx: extra.vx ?? rand(-14, 14), vy: extra.vy ?? rand(36, 50), age: 0, life: extra.life ?? 1.4, size: extra.size ?? rand(13, 18), spin: rand(0, 6) });
}
function heart(g, s) {
  g.beginPath();
  g.moveTo(0, s * 0.45);
  g.bezierCurveTo(-s * 0.2, s * 0.2, -s * 0.5, s * 0.1, -s * 0.5, -s * 0.1);
  g.arc(-s * 0.25, -s * 0.12, s * 0.26, Math.PI, 0, false);
  g.arc(s * 0.25, -s * 0.12, s * 0.26, Math.PI, 0, false);
  g.bezierCurveTo(s * 0.5, s * 0.1, s * 0.2, s * 0.2, 0, s * 0.45);
  g.closePath();
}
function drawParticles(dt) {
  fctx.setTransform(1, 0, 0, 1, 0, 0);
  fctx.clearRect(0, 0, fx.width, fx.height);
  if (!particles.length) return;
  const s = settings.scale;
  fctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  for (let i = particles.length - 1; i >= 0; i--) {
    const p = particles[i];
    p.age += dt; p.x += p.vx * dt * s; p.y -= p.vy * dt * s; p.vx *= 0.985;
    if (p.age >= p.life) { particles.splice(i, 1); continue; }
    const u = p.age / p.life;
    const a = u < 0.15 ? u / 0.15 : 1 - (u - 0.15) / 0.85;
    fctx.save();
    fctx.globalAlpha = clamp(a, 0, 1);
    fctx.translate(p.x, p.y);
    if (p.kind === 'heart') {
      const pop = Math.min(1, 0.4 + u * 4) * s;
      fctx.scale(pop, pop);
      fctx.rotate(Math.sin(p.age * 4 + p.spin) * 0.25);
      heart(fctx, p.size);
      const gr = fctx.createLinearGradient(0, -p.size * 0.4, 0, p.size * 0.45);
      gr.addColorStop(0, '#ff8aa0'); gr.addColorStop(1, '#f0466a');
      fctx.fillStyle = gr; fctx.fill();
      fctx.lineWidth = 1.3; fctx.strokeStyle = 'rgba(160,30,70,0.85)'; fctx.stroke();
      fctx.fillStyle = 'rgba(255,255,255,0.75)';
      fctx.beginPath(); fctx.ellipse(-p.size * 0.26, -p.size * 0.12, p.size * 0.09, p.size * 0.065, -0.5, 0, Math.PI * 2); fctx.fill();
    } else {
      const txt = p.kind === 'z' ? 'z' : '!';
      const size = (p.kind === 'z' ? p.size * (0.7 + u * 0.6) : p.size) * s;
      fctx.font = `900 ${size}px ui-rounded, "SF Pro Rounded", system-ui, sans-serif`;
      fctx.textAlign = 'center'; fctx.textBaseline = 'middle';
      fctx.lineWidth = 3.5 * s; fctx.strokeStyle = 'rgba(255,255,255,0.9)'; fctx.strokeText(txt, 0, 0);
      fctx.fillStyle = p.kind === 'z' ? '#6f82c8' : '#e8553e'; fctx.fillText(txt, 0, 0);
    }
    fctx.restore();
  }
}

// ---------------------------------------------------------------------------------------------
// Brain
const ST = {
  IDLE: 'idle', LOOK: 'look', WALK: 'walk', RUN: 'run', SIT: 'sit', SLEEP: 'sleep', POUNCE: 'pounce',
  SWIPE: 'swipe', MEOW: 'meow', FLINCH: 'flinch', PETTED: 'petted', CARRIED: 'carried', LAND: 'land', EAT: 'eat',
};
const STATUS = {
  idle: 'is watching you', look: 'is looking around', walk: 'is following you', run: 'is running',
  sit: 'is sitting', sleep: 'is napping', pounce: 'is pouncing!', swipe: 'is playing', meow: 'says meow',
  flinch: 'is startled', petted: 'is purring', carried: 'is being carried', land: 'landed', eat: 'is eating a treat',
};

const brain = {
  state: ST.SIT, t: 0, time: 0,
  gx: 0, gy: 0, vx: 0, vy: 0,
  yaw: -0.5, air: 0, squash: 0, swing: 0, swingV: 0,
  mouseSpeed: 0, mouseIdle: 0, mouseActive: 0, lastMx: null, lastMy: null,
  stroke: 0, petQuiet: 0, cooldown: 3, nextLook: 10, wander: null, nextWander: 8,
  pressed: false, pressX: 0, pressY: 0, dragging: false, grabDX: 0, grabDY: 0, lastButtons: 0,
  over: false, prevAfterOnce: ST.IDLE, treat: null, pFrom: null, pTo: null,
  lids: 0, blinkLeft: 0, nextBlink: 2, earL: 0, earR: 0, nextEar: 4, earSide: 0,
  look: new THREE.Vector3(0, 0.4, 1), lookW: 0, purring: false, lastStatus: '',

  clipFor(state) {
    switch (state) {
      case ST.LOOK: return 'look';
      case ST.WALK: return 'walk';
      case ST.RUN: return 'run';
      case ST.SIT: case ST.PETTED: return 'sit';
      case ST.SLEEP: return 'sleep';
      case ST.POUNCE: case ST.CARRIED: return 'jump';
      case ST.SWIPE: return 'swipe';
      case ST.MEOW: return 'meow';
      case ST.FLINCH: return 'flinch';
      case ST.EAT: return 'eat';
      default: return 'idle';
    }
  },

  enter(s, opts = {}) {
    const prev = this.state;
    this.state = s; this.t = 0;
    if (s === ST.CARRIED) play('jump', { fade: 0.15, timeScale: 0, at: 0.45 });
    else if (s === ST.WALK || s === ST.RUN) play(this.clipFor(s), { fade: 0.22 });
    else if (s === ST.POUNCE) play('jump', { fade: 0.12 });
    else play(this.clipFor(s), { fade: opts.fade ?? 0.3 });
    if ([ST.MEOW, ST.SWIPE, ST.FLINCH, ST.LOOK].includes(s)) this.prevAfterOnce = (prev === ST.SIT || prev === ST.PETTED) ? ST.SIT : ST.IDLE;
    const name = settings.name || 'Your cat';
    const text = `${name} ${STATUS[s] || ''}`;
    if (text !== this.lastStatus) { this.lastStatus = text; post({ t: 'status', text }); }
  },

  onClipFinished(action) {
    if (!cat || action !== cat.current) return;
    switch (this.state) {
      case ST.MEOW: case ST.SWIPE: case ST.FLINCH: case ST.LOOK:
        this.enter(this.prevAfterOnce); break;
      case ST.POUNCE:
        this.cooldown = lerp(8, 2.5, settings.activity); this.squash = 0.5; this.enter(ST.IDLE); break;
      case ST.EAT:
        this.treat = null; post({ t: 'ate' });
        for (let i = 0; i < 4; i++) setTimeout(() => this.heartAtHead(), i * 180);
        this.enter(ST.SIT); break;
    }
  },

  area() {
    const p = { x: settings.follow ? input.mx : this.gx, y: settings.follow ? input.my : this.gy };
    if (!screens || !screens.length) return { x: -1e5, y: -1e5, w: 2e5, h: 2e5 };
    return screens.find((s) => p.x >= s.x && p.x < s.x + s.w && p.y >= s.y && p.y < s.y + s.h) || screens[0];
  },
  clampPt(x, y, a) {
    const s = settings.scale, mx = 70 * s;
    return [clamp(x, a.x + mx, Math.max(a.x + mx, a.x + a.w - mx)), clamp(y, a.y + 4, Math.max(a.y + 4, a.y + a.h - 150 * s))];
  },

  headCanvas() {
    if (!cat || !cat.bones.head) return { x: W / 2, y: H - A - 100 * settings.scale };
    const v = cat.bones.head.getWorldPosition(new THREE.Vector3()).project(camera);
    return { x: (v.x + 1) / 2 * W, y: (1 - v.y) / 2 * H };
  },
  heartAtHead() {
    if (!settings.hearts) return;
    const h = this.headCanvas();
    spawn('heart', h.x + rand(-14, 14), h.y - 26 * settings.scale);
  },

  update(dt) {
    const s = settings.scale;
    this.time += dt; this.t += dt;
    if (this.frozen) { this.lidsNow = 0; return; }
    const mx = input.mx, my = input.my;
    if (this.lastMx === null) { this.lastMx = mx; this.lastMy = my; }
    const mdx = mx - this.lastMx, mdy = my - this.lastMy;
    this.lastMx = mx; this.lastMy = my;
    const md = Math.hypot(mdx, mdy);
    this.mouseSpeed = lerp(this.mouseSpeed, md / Math.max(dt, 1e-3), damp(dt, 12));
    if (md > 0.3) this.mouseIdle = 0; else this.mouseIdle += dt;
    if (this.mouseIdle < 0.3) this.mouseActive += dt; else this.mouseActive = 0;

    // Buttons (polled from macOS): press on the cat, drag to carry, release, right-click menu
    const b = input.useDom ? (domButtons | domLatch) : input.buttons;
    domLatch = 0;
    const leftDown = (b & 1) && !(this.lastButtons & 1);
    const leftUp = !(b & 1) && (this.lastButtons & 1);
    const rightDown = (b & 2) && !(this.lastButtons & 2);
    this.lastButtons = b;
    if (leftDown && this.over) { this.pressed = true; this.dragging = false; this.pressX = mx; this.pressY = my; }
    if (rightDown && this.over) post({ t: 'menu' });
    if (this.pressed && !this.dragging && Math.hypot(mx - this.pressX, my - this.pressY) > 5) {
      this.dragging = true; this.grabDX = mx - this.gx; this.grabDY = my - this.gy; this.enter(ST.CARRIED);
    }
    if (leftUp && this.pressed) {
      if (this.dragging) { this.squash = 1; this.enter(ST.FLINCH, { fade: 0.15 }); this.prevAfterOnce = ST.IDLE; }
      else this.clicked();
      this.pressed = false; this.dragging = false;
    }

    // Petting = stroking back and forth over the cat
    if (this.over && !this.pressed) this.stroke += md / s;
    this.stroke *= Math.exp(-dt * 1.5);
    this.cooldown -= dt;

    const cx = this.gx, cy = this.gy + 60 * s;
    const dMouse = Math.hypot(mx - cx, my - cy) / s;
    const pettable = [ST.IDLE, ST.LOOK, ST.WALK, ST.RUN, ST.SIT, ST.SLEEP];
    if (this.stroke > 240 && pettable.includes(this.state) && !this.treat) { this.petQuiet = 0; this.enter(ST.PETTED); }

    const act = settings.activity;
    let wantVX = 0, wantVY = 0;
    const st = this.state;

    if ([ST.IDLE, ST.LOOK, ST.SIT, ST.WALK, ST.RUN].includes(st)) {
      const a = this.area();
      let tgt = null, treatGo = false;
      if (this.treat) { tgt = [this.treat.x - Math.sign(this.treat.x - this.gx || 1) * 34 * s, this.treat.y]; treatGo = true; }
      else if (settings.follow) {
        if (dMouse > 125) { const side = mx >= this.gx ? 1 : -1; tgt = this.clampPt(mx - side * 115 * s, my - 78 * s, a); }
      } else if (this.wander) tgt = this.wander;
      const moving = st === ST.WALK || st === ST.RUN;
      if (tgt) {
        const dx = tgt[0] - this.gx, dy = tgt[1] - this.gy, dist = Math.hypot(dx, dy) / s;
        const startAt = treatGo ? 4 : (st === ST.SIT ? 150 : 80);
        if (moving ? dist > 8 : dist > startAt) {
          const run = dist > 320 || (st === ST.RUN && dist > 140) || (treatGo && dist > 160);
          if (run && st !== ST.RUN) this.enter(ST.RUN);
          if (!run && st !== ST.WALK) this.enter(ST.WALK);
          const speed = (run ? 300 : 120) * s * Math.min(1, dist / 45);
          wantVX = dx / (dist * s) * speed; wantVY = dy / (dist * s) * speed;
        } else if (moving) {
          if (treatGo) { this.enter(ST.EAT); }
          else { this.enter(ST.IDLE); if (!settings.follow) { this.wander = null; this.nextWander = this.time + rand(6, 16); } }
        } else if (treatGo) this.enter(ST.EAT);
      } else if (moving) this.enter(ST.IDLE);

      const sitAfter = lerp(3, 7, act), sleepAfter = lerp(15, 45, act);
      if (this.state === ST.IDLE) {
        if (!settings.follow && this.time > this.nextWander) {
          const r = this.area();
          this.wander = this.clampPt(rand(r.x, r.x + r.w), rand(r.y, r.y + r.h * 0.5), r);
        }
        if (this.mouseIdle > sitAfter && this.t > 2.5) this.enter(ST.SIT);
        else if (this.mouseIdle > 1.5 && this.time > this.nextLook) { this.nextLook = this.time + rand(9, 18); this.enter(ST.LOOK); }
      } else if (this.state === ST.SIT) {
        if (this.mouseIdle > sleepAfter && this.t > 5) this.enter(ST.SLEEP);
        else if (!settings.follow && this.time > this.nextWander && this.t > 6) {
          const r = this.area(); this.nextWander = this.time + rand(10, 24);
          this.wander = this.clampPt(rand(r.x, r.x + r.w), rand(r.y, r.y + r.h * 0.5), r);
          this.enter(ST.IDLE);
        }
      }
      // play: pounce at a wiggling cursor, or swipe at it when it's right in front of the face
      if ((this.state === ST.IDLE || this.state === ST.SIT) && this.cooldown <= 0 && !this.over && !this.treat) {
        const thr = lerp(1500, 850, act) * s;
        if (dMouse < 95 && this.mouseSpeed > thr * 0.6) { this.cooldown = lerp(5, 1.5, act); this.enter(ST.SWIPE); }
        else if (dMouse > 95 && dMouse < 270 && this.mouseSpeed > thr) {
          this.pFrom = [this.gx, this.gy];
          let tx = mx, ty = my - 70 * s;
          const L = Math.hypot(tx - this.gx, ty - this.gy), maxL = 240 * s;
          if (L > maxL) { tx = this.gx + (tx - this.gx) * maxL / L; ty = this.gy + (ty - this.gy) * maxL / L; }
          this.pTo = this.clampPt(tx, ty, this.area());
          this.enter(ST.POUNCE);
        }
      }
    } else if (st === ST.SLEEP) {
      if (this.t > 0.8 && Math.floor((this.t - dt) / 1.5) !== Math.floor(this.t / 1.5)) {
        const h = this.headCanvas(); spawn('z', h.x + 20 * s, h.y - 18 * s, { vx: 10, vy: 18, life: 2.4, size: 15 });
      }
      if ((settings.follow && this.mouseActive > 2.5) || (this.mouseSpeed > 1700 * s && dMouse < 260)) this.wake();
    } else if (st === ST.POUNCE) {
      // the jump clip is airborne between ~30% and ~65% of its length
      const clip = cat ? cat.actions.jump.getClip().duration : 1.33;
      const u = clamp((this.t / clip - 0.28) / 0.38, 0, 1);
      const e = u * u * (3 - 2 * u);
      this.gx = lerp(this.pFrom[0], this.pTo[0], e); this.gy = lerp(this.pFrom[1], this.pTo[1], e);
    } else if (st === ST.PETTED) {
      if (this.stroke > 60) this.petQuiet = 0; else this.petQuiet += dt;
      if (this.stroke > 60 && Math.floor((this.t - dt) / 0.3) !== Math.floor(this.t / 0.3)) this.heartAtHead();
      if (this.petQuiet > 1.6) this.enter(ST.SIT);
    } else if (st === ST.CARRIED) {
      const nx = mx - this.grabDX, ny = my - this.grabDY;
      const vx = (nx - this.gx) / Math.max(dt, 1e-3);
      this.swingV += (-vx * 0.00035 - this.swing * 40 - this.swingV * 4.5) * dt * 10;
      this.swing = clamp(this.swing + this.swingV * dt, -0.6, 0.6);
      this.gx = nx; this.gy = ny;
    }

    if (st !== ST.CARRIED) { this.swing *= Math.exp(-dt * 6); this.swingV = 0; }
    if (st === ST.POUNCE || st === ST.CARRIED || st === ST.EAT) { this.vx = 0; this.vy = 0; }
    else {
      const k = damp(dt, 7);
      this.vx = lerp(this.vx, wantVX, k); this.vy = lerp(this.vy, wantVY, k);
      this.gx += this.vx * dt; this.gy += this.vy * dt;
    }

    // Body direction
    const sp = Math.hypot(this.vx, this.vy);
    let yawT = this.yaw, turnRate = 2.2;
    if (this.state === ST.WALK || this.state === ST.RUN) {
      yawT = Math.atan2(this.vx, -this.vy + sp * 0.35); turnRate = 7;
      if (cat) cat.current.timeScale = clamp(sp / s / (this.state === ST.RUN ? 230 : 90), 0.6, 1.7);
    } else if (this.state === ST.POUNCE) {
      yawT = Math.atan2(this.pTo[0] - this.pFrom[0], -(this.pTo[1] - this.pFrom[1]) + 60 * s); turnRate = 10;
    } else if (this.state === ST.EAT && this.treat) {
      yawT = Math.atan2(this.treat.x - this.gx, 40 * s); turnRate = 5;
    } else if (this.state === ST.SLEEP) {
      yawT = this.yaw >= 0 ? -0.75 : -0.75; turnRate = 1.2;
    } else if (this.state === ST.CARRIED || this.state === ST.PETTED) {
      yawT = 0.35 * Math.sign(this.yaw || 1); turnRate = 3;
    } else if ([ST.IDLE, ST.SIT, ST.MEOW, ST.SWIPE, ST.LOOK].includes(this.state)) {
      const dx = mx - cx;
      const want = Math.atan2(dx, Math.abs(dx) * 0.2 + 170 * s);
      yawT = Math.abs(angDiff(this.yaw, want)) > 0.45 || this.state === ST.SWIPE ? want : this.yaw;
      turnRate = this.state === ST.SIT ? 1.6 : 2.6;
    }
    const dy = angDiff(this.yaw, yawT);
    this.yaw += clamp(dy, -turnRate * dt, turnRate * dt);

    this.squash *= Math.exp(-dt * 7);

    // Blink & eyelids
    let lidTarget = 0;
    if (this.state === ST.SLEEP || this.state === ST.PETTED || this.state === ST.FLINCH) lidTarget = 1;
    if (this.state === ST.EAT) lidTarget = 0.55;
    if (this.time > this.nextBlink) { this.blinkLeft = 0.15; this.nextBlink = this.time + (Math.random() < 0.2 ? 0.3 : rand(2.4, 6.5)); }
    let blink = 0;
    if (this.blinkLeft > 0) { this.blinkLeft -= dt; blink = Math.sin(Math.PI * clamp(this.blinkLeft / 0.15, 0, 1)); }
    this.lids = lerp(this.lids, lidTarget, damp(dt, 10));
    this.lidsNow = Math.max(this.lids, blink);

    // Ear twitches
    if (this.time > this.nextEar) { this.earSide = Math.random() < 0.5 ? -1 : 1; this.earLeft = 0.25; this.nextEar = this.time + rand(2.5, 8); }
    if (this.earLeft > 0) this.earLeft -= dt;
    const tw = this.earLeft > 0 ? Math.sin(Math.PI * clamp(this.earLeft / 0.25, 0, 1)) : 0;
    this.earL = this.earSide < 0 ? tw : 0; this.earR = this.earSide > 0 ? tw : 0;

    // Purring
    const purr = this.state === ST.PETTED;
    if (purr !== this.purring) { this.purring = purr; post({ t: 'purr', on: purr }); }
  },

  clicked() {
    if (this.state === ST.SLEEP) { this.wake(); return; }
    if ([ST.POUNCE, ST.CARRIED, ST.EAT].includes(this.state)) return;
    this.heartAtHead();
    post({ t: 'sound', id: 'meow' });
    this.enter(ST.MEOW, { fade: 0.15 });
  },

  wake() {
    const h = this.headCanvas();
    spawn('bang', h.x, h.y - 34 * settings.scale, { vx: 0, vy: 26, life: 0.8, size: 26 });
    this.mouseIdle = 0;
    this.prevAfterOnce = ST.IDLE;
    this.enter(ST.FLINCH, { fade: 0.2 });
    this.prevAfterOnce = ST.IDLE;
  },
};

// ---------------------------------------------------------------------------------------------
// Bone tweaks applied after the animation each frame
const _v1 = new THREE.Vector3(), _v2 = new THREE.Vector3(), _v3 = new THREE.Vector3(), _p = new THREE.Vector3();
const _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _pq = new THREE.Quaternion(), _dq = new THREE.Quaternion();
const _ray = new THREE.Raycaster();
const _ndc = new THREE.Vector2();

function aimBone(bone, fwdLocal, target, weight, maxAngle) {
  if (!bone || !fwdLocal || weight <= 0.001) return;
  bone.updateWorldMatrix(true, false);
  bone.getWorldPosition(_p); bone.getWorldQuaternion(_q);
  const cur = _v1.copy(fwdLocal).applyQuaternion(_q).normalize();
  const want = _v2.subVectors(target, _p).normalize();
  const ang = cur.angleTo(want);
  if (ang < 1e-4) return;
  const axis = _v3.crossVectors(cur, want);
  if (axis.lengthSq() < 1e-10) return;
  axis.normalize();
  _dq.setFromAxisAngle(axis, Math.min(ang, maxAngle) * weight);
  _q2.copy(_dq).multiply(_q);
  bone.parent.getWorldQuaternion(_pq);
  bone.quaternion.copy(_pq.invert().multiply(_q2));
}

function rotLocal(bone, axis, angle) {
  if (!bone || Math.abs(angle) < 1e-5) return;
  _dq.setFromAxisAngle(axis, angle);
  bone.quaternion.multiply(_dq);
}
const AX = new THREE.Vector3(1, 0, 0), AY = new THREE.Vector3(0, 1, 0), AZ = new THREE.Vector3(0, 0, 1);

function canvasToWorldNear(px, py, depthFrom) {
  _ndc.set(px / W * 2 - 1, 1 - py / H * 2);
  _ray.setFromCamera(_ndc, camera);
  // point on the plane through depthFrom facing the camera, then pulled toward the viewer
  const n = _v3.copy(camera.position).normalize();
  const t = n.dot(_v1.subVectors(depthFrom, _ray.ray.origin)) / n.dot(_ray.ray.direction);
  return _ray.ray.at(t, new THREE.Vector3()).addScaledVector(n, 0.45);
}

function poseBones(dt) {
  const b = cat.bones, st = brain.state;
  // Head follows the cursor
  let lw = 0;
  if ([ST.IDLE, ST.SIT, ST.MEOW, ST.SWIPE, ST.CARRIED].includes(st)) lw = 1;
  else if (st === ST.WALK) lw = 0.55; else if (st === ST.RUN) lw = 0.2; else if (st === ST.PETTED) lw = 0.35;
  brain.lookW = lerp(brain.lookW, lw, damp(dt, 5));
  if (b.head && brain.lookW > 0.01) {
    const s = settings.scale;
    const px = input.mx - (brain.gx - W / 2);
    const py = H - (input.my - (brain.gy - A));
    const headPos = b.head.getWorldPosition(new THREE.Vector3());
    const target = canvasToWorldNear(px, py, headPos);
    brain.look.lerp(target, damp(dt, 9));
    aimBone(b.neck, cat.fwd.neck, brain.look, 0.4 * brain.lookW, 0.6);
    aimBone(b.head, cat.fwd.head, brain.look, 0.7 * brain.lookW, 0.95);
    void s;
  }
  if (st === ST.PETTED && b.head) rotLocal(b.head, AZ, Math.sin(brain.time * 1.8) * 0.16);

  // Eyelids
  if (b.lids && cat.lidClosed) {
    b.lids.position.copy(cat.rest.lids.p).addScaledVector(cat.lidClosed, brain.lidsNow || 0);
  }
  // Ears
  rotLocal(b.earL, AX, -brain.earL * 0.5);
  rotLocal(b.earR, AX, -brain.earR * 0.5);
  // Tail: gentle extra sway when resting, happy slow wave when petted
  const sway = st === ST.PETTED ? Math.sin(brain.time * 1.6) * 0.35
    : (st === ST.SIT || st === ST.IDLE) ? Math.sin(brain.time * 1.2) * 0.12 : 0;
  rotLocal(b.tail1, AZ, sway);
  rotLocal(b.tail2, AZ, sway * 1.3);
}

// ---------------------------------------------------------------------------------------------
// Frame loop
let last = performance.now();
let lastSentX = null, lastSentY = null, lastWants = null;
let frameCount = 0;

function frame(now) {
  const dt = clamp((now - last) / 1000, 0.001, 0.05);
  last = now;
  if (W === 0) layout();
  if (cat && input.has) {
    brain.update(dt);
    cat.mixer.update(dt);
    // place the cat
    const h = cat.holder;
    h.rotation.order = 'ZYX';
    h.rotation.set(0, brain.yaw, brain.swing);
    const sq = brain.squash;
    h.scale.set(1 + sq * 0.12, 1 - sq * 0.16, 1 + sq * 0.12);
    h.position.y = lerp(h.position.y, brain.state === ST.CARRIED ? -0.24 : 0, damp(dt, 14));
    h.updateMatrixWorld(true);
    poseBones(dt);
    // shadows fade when lifted
    const lifted = brain.state === ST.CARRIED ? 1 : 0;
    blob.material.opacity = lerp(blob.material.opacity, 1 - lifted, damp(dt, 8));
    shadowPlane.material.opacity = 0.2 * (1 - lifted);
    renderer.render(scene, camera);
    drawParticles(dt);

    // hit test: is the cursor on the cat?
    const px = input.mx - (brain.gx - W / 2), py = H - (input.my - (brain.gy - A));
    let over = false;
    if (px >= 0 && py >= 0 && px <= W && py <= H) {
      _ndc.set(px / W * 2 - 1, 1 - py / H * 2);
      _ray.setFromCamera(_ndc, camera);
      cat.rayMesh.boundingSphere = null;
      over = _ray.intersectObject(cat.rayMesh, false).length > 0;
    }
    brain.over = over;
    const wants = over || brain.pressed;
    canvas.style.cursor = brain.dragging ? 'grabbing' : over ? 'grab' : 'default';

    const gx = Math.round(brain.gx * 2) / 2, gy = Math.round(brain.gy * 2) / 2;
    if (gx !== lastSentX || gy !== lastSentY || wants !== lastWants || (frameCount++ % 30) === 0) {
      lastSentX = gx; lastSentY = gy; lastWants = wants;
      post({ t: 'frame', x: gx, y: gy, mouse: wants });
    }
  }
  requestAnimationFrame(frame);
}

// ---------------------------------------------------------------------------------------------
// API used by the macOS app (window.DC)
window.DC = {
  input(mx, my, buttons) { input.mx = mx; input.my = my; input.useDom = buttons < 0; input.buttons = buttons | 0; input.has = true; },
  screens(list) { screens = list; },
  start(x, y) { brain.gx = x; brain.gy = y; lastSentX = null; },
  settings(obj) {
    const prevScale = settings.scale, prevCoat = settings.coat;
    Object.assign(settings, obj);
    if (settings.scale !== prevScale) layout();
    if (settings.coat !== prevCoat) applyCoat(settings.coat);
    brain.lastStatus = '';
    post({ t: 'status', text: `${settings.name || 'Your cat'} ${STATUS[brain.state] || ''}` });
  },
  treat(x, y) {
    brain.treat = { x, y };
    if ([ST.SLEEP, ST.PETTED, ST.SIT, ST.LOOK].includes(brain.state)) brain.enter(ST.IDLE);
  },
  cancelTreat() { brain.treat = null; if (brain.state === ST.EAT) brain.enter(ST.SIT); },
  callOver() { if (brain.state === ST.SLEEP) brain.wake(); brain.mouseIdle = 0; brain.mouseActive = 3; brain.stroke = 0; },
  async loadModelBase64(b64) {
    const bin = atob(b64); const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    try { await loadModel(bytes); return 'ok'; } catch (e) { post({ t: 'error', text: String(e) }); await loadModel(defaultModel); return 'error'; }
  },
  async resetModel() { await loadModel(defaultModel); },
  // testing helpers
  _brain: brain, _posts: posts, _force(state) { brain.enter(state); },
  _cat: () => cat && { lidName: cat.bones.lids && cat.bones.lids.name, lidClosed: cat.lidClosed, tracks: cat.actions.sleep.getClip().tracks.map((t) => t.name).filter((n) => /lid/i.test(n)), pos: cat.bones.lids && cat.bones.lids.position.toArray() },
};

if (electron && electron.onCall) {
  electron.onCall((fn, args) => { const f = window.DC[fn]; if (typeof f === 'function') f.apply(window.DC, args || []); });
}

layout();
loadModel(defaultModel).catch((e) => post({ t: 'error', text: String(e && e.stack || e) }));
requestAnimationFrame(frame);

// Bridge between the 3D engine page and the main process, plus purr / meow synthesis (Web Audio).
const { contextBridge, ipcRenderer } = require('electron');

// ---------------- Sound ----------------
const cfg = { purr: true, meow: true, volume: 0.6 };
let ctx = null, master = null, purrBuf = null, purrSrc = null, purrGain = null;

function audio() {
  if (!ctx) {
    ctx = new AudioContext();
    master = ctx.createGain();
    master.gain.value = cfg.volume;
    master.connect(ctx.destination);
  }
  if (ctx.state === 'suspended') ctx.resume();
  return ctx;
}

function makePurrBuffer() {
  const sr = ctx.sampleRate, len = Math.floor(sr * 4.76);   // 2 breaths, loops seamlessly
  const buf = ctx.createBuffer(1, len, sr);
  const d = buf.getChannelData(0);
  let lp1 = 0, lp2 = 0, seed = 12345;
  for (let i = 0; i < len; i++) {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    const white = (seed >>> 9) / (1 << 23) * 2 - 1;
    lp1 += (white - lp1) * 0.03;
    lp2 += (lp1 - lp2) * 0.06;
    const t = i / sr;
    const pulse = Math.pow(0.5 + 0.5 * Math.sin(2 * Math.PI * 26 * t), 3);
    const breath = 0.6 + 0.4 * Math.sin(2 * Math.PI * t / 2.38);
    d[i] = lp2 * pulse * breath * 7 * 0.55;
  }
  return buf;
}

function setPurr(on) {
  if (on) {
    audio();
    if (!purrBuf) purrBuf = makePurrBuffer();
    if (!purrSrc) {
      purrGain = ctx.createGain();
      purrGain.gain.value = 0;
      purrGain.connect(master);
      purrSrc = ctx.createBufferSource();
      purrSrc.buffer = purrBuf;
      purrSrc.loop = true;
      purrSrc.connect(purrGain);
      purrSrc.start();
    }
    purrGain.gain.cancelScheduledValues(ctx.currentTime);
    purrGain.gain.setTargetAtTime(1, ctx.currentTime, 0.25);
  } else if (purrSrc) {
    const src = purrSrc, g = purrGain;
    purrSrc = null; purrGain = null;
    g.gain.cancelScheduledValues(ctx.currentTime);
    g.gain.setTargetAtTime(0, ctx.currentTime, 0.3);
    setTimeout(() => { try { src.stop(); src.disconnect(); g.disconnect(); } catch (_) {} }, 2000);
  }
}

// "mee-ow": a harmonic voice with a rising/falling pitch and two sliding formants
function meow() {
  audio();
  const sr = ctx.sampleRate;
  const pitch = 0.9 + Math.random() * 0.28;
  const dur = 0.5 + Math.random() * 0.22;
  const len = Math.floor(sr * dur);
  const buf = ctx.createBuffer(1, len, sr);
  const d = buf.getChannelData(0);
  const formant = (f, c, w) => { const x = (f - c) / w; return Math.exp(-x * x); };
  let phase = 0, vib = 0, seed = 999;
  for (let i = 0; i < len; i++) {
    const u = i / len;
    vib += 5.5 / sr;
    const contour = Math.sin(Math.PI * Math.pow(u, 0.75));
    const f0 = (430 + 330 * contour - 70 * u) * pitch * (1 + 0.012 * Math.sin(2 * Math.PI * vib));
    phase += f0 / sr; if (phase >= 1) phase -= 1;
    const f1 = 650 + 450 * contour - 150 * u, f2 = 2100 - 900 * u;
    let v = 0;
    for (let k = 1; k <= 14; k++) {
      const fk = f0 * k;
      if (fk > sr * 0.45) break;
      const g = formant(fk, f1, 260) + 0.55 * formant(fk, f2, 380) + 0.08 / k;
      v += g * Math.sin(2 * Math.PI * phase * k);
    }
    const env = Math.min(1, u / 0.08) * Math.pow(Math.min(1, (1 - u) / 0.3), 2);
    seed = (seed * 1664525 + 1013904223) >>> 0;
    d[i] = v * env * 0.16 + ((seed >>> 9) / (1 << 23) * 2 - 1) * env * 0.006;
  }
  const src = ctx.createBufferSource();
  src.buffer = buf;
  src.connect(master);
  src.start();
}

ipcRenderer.on('sound', (_e, cmd, arg) => {
  if (cmd === 'config') {
    Object.assign(cfg, arg || {});
    if (master) master.gain.value = cfg.volume;
    if (!cfg.purr) setPurr(false);
  } else if (cmd === 'meow') meow();
  else if (cmd === 'purr') setPurr(!!arg);
});

// ---------------- Engine bridge ----------------
let handler = null;
const queue = [];
ipcRenderer.on('dc', (_e, fn, args) => {
  if (handler) handler(fn, args);
  else queue.push([fn, args]);
});

contextBridge.exposeInMainWorld('deskcatNative', {
  post(msg) {
    if (!msg || typeof msg !== 'object') return;
    if (msg.t === 'sound' && msg.id === 'meow') { if (cfg.meow) meow(); return; }
    if (msg.t === 'purr') { setPurr(!!msg.on && cfg.purr); return; }
    if (msg.t === 'frame' || msg.t === 'status' || msg.t === 'menu' || msg.t === 'ate' || msg.t === 'ready' || msg.t === 'error') {
      ipcRenderer.send('engine', msg);
    }
  },
  onCall(cb) {
    handler = cb;
    for (const [fn, args] of queue.splice(0)) cb(fn, args);
  },
});

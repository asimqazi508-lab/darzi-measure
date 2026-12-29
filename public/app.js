import { PoseLandmarker, FilesetResolver } from '/node_modules/@mediapipe/tasks-vision/vision_bundle.mjs';
import { extract, combine, liveCheck } from './measure-core.mjs';
import { bodyNodes, liveMeasures, NodeTracker, measureLinks, RollingStats, MEASURE_NAMES } from './body-nodes.mjs';

// live check uses the fast model, the photos use the accurate one.
// Served from this PC (public/models, saved by npm start) when there, else from Google.
const MODEL_URL = 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/';
const MODELS = {
  live: { file: 'pose_landmarker_lite.task', remote: MODEL_URL + 'pose_landmarker_lite/float16/1/pose_landmarker_lite.task' },
  photo: { file: 'pose_landmarker_heavy.task', remote: MODEL_URL + 'pose_landmarker_heavy/float16/1/pose_landmarker_heavy.task' }
};
const TIMER_MS = 5000, SHOTS = 3, SHOT_GAP_MS = 350;
const HOLD_OK = 6;      // checks in a row that must pass before the timer starts
const BREAK_BAD = 6;    // checks in a row that may fail before the timer is cancelled
const CHECK_EVERY_MS = 60;
const LIVE_H = 480;     // live frames are shrunk to this height (fast on phones, body stays big enough)
const PANEL_EVERY_MS = 250;

const $ = s => document.querySelector(s);
const video = $('#video'), live = $('#live'), stage = $('#stage'), hintEl = $('#hint'), countEl = $('#count');
const msg = $('#msg'), out = $('#out'), shotsEl = $('#shots'), startBtn = $('#start');
const small = document.createElement('canvas'); // shrunk live frame

let liveLm = null, photoLm = null, stream = null, audio = null;
let state = 'idle', view = 'front', okStreak = 0, badStreak = 0, cdEnd = 0, lastSec = 0, lastCheck = 0, lastPanel = 0;
let lastSpoken = '', lastSpokenAt = 0;
const views = { front: [], side: [] };

// body nodes: tracker keeps them on the body, stats keep the numbers steady
const tracker = new NodeTracker();
const liveStats = new RollingStats(15);
const holdStats = { front: new RollingStats(400), side: new RollingStats(400) }; // readings while holding still

// ---------- model loading ----------
async function makeLandmarker(fileset, model, mode, masks) {
  for (const delegate of ['GPU', 'CPU']) {
    try {
      return await PoseLandmarker.createFromOptions(fileset, {
        baseOptions: { modelAssetPath: model, delegate }, runningMode: mode, numPoses: 1, outputSegmentationMasks: masks
      });
    } catch (e) { if (delegate === 'CPU') throw e; }
  }
}
let localModels = null;
async function modelPath(m) {
  if (!localModels) {
    try { localModels = await (await fetch('/api/models')).json(); } catch { localModels = {}; }
  }
  return localModels[m.file] ? '/models/' + m.file : m.remote;
}
let photoReady = null; // resolves when the accurate photo model is loaded
async function init() {
  const status = $('#status');
  try {
    const fileset = await FilesetResolver.forVisionTasks('/node_modules/@mediapipe/tasks-vision/wasm');
    const [livePath, photoPath] = await Promise.all([modelPath(MODELS.live), modelPath(MODELS.photo)]);
    // start the big photo model download now, but do not wait for it to enable Start
    photoReady = makeLandmarker(fileset, photoPath, 'IMAGE', true).then(lm => {
      photoLm = lm;
      status.textContent = 'Body model ready';
      return lm;
    });
    photoReady.catch(e => { console.error(e); status.textContent = 'Photo model could not load. Check your internet connection and reload.'; });
    liveLm = await makeLandmarker(fileset, livePath, 'VIDEO', true); // mask on: body outline nodes
    if (!photoLm) status.textContent = 'Live model ready. Photo model still loading in the background...';
    startBtn.disabled = false;
  } catch (e) {
    console.error(e);
    status.textContent = 'Body model could not load. Check your internet connection and reload.';
  }
}
// the photo model may still be loading when the first photo is taken
async function needPhotoModel() {
  if (photoLm) return photoLm;
  if (!photoReady) throw new Error('not started');
  return await photoReady;
}

// ---------- voice + beep ----------
function speak(text, force = false) {
  if (!$('#voice').checked || !('speechSynthesis' in window)) return;
  const now = Date.now();
  if (!force && (text === lastSpoken && now - lastSpokenAt < 6000 || now - lastSpokenAt < 2500)) return;
  lastSpoken = text; lastSpokenAt = now;
  speechSynthesis.cancel();
  speechSynthesis.speak(new SpeechSynthesisUtterance(text));
}
function beep(freq = 880, ms = 120) {
  if (!audio) return;
  const o = audio.createOscillator(), g = audio.createGain();
  o.frequency.value = freq; g.gain.value = 0.15;
  o.connect(g); g.connect(audio.destination);
  o.start(); o.stop(audio.currentTime + ms / 1000);
}

// ---------- drawing ----------
function sizeLive() {
  const W = video.videoWidth, H = video.videoHeight;
  if (live.width !== W || live.height !== H) { live.width = W; live.height = H; }
  return live.getContext('2d');
}
function clearLive() {
  const c = live.getContext('2d');
  c.clearRect(0, 0, live.width, live.height);
}
// text is drawn flipped back, because the whole canvas is mirrored like a selfie
function label(c, text, x, y, size) {
  c.save();
  c.translate(x, y); c.scale(-1, 1);
  c.font = `700 ${size}px system-ui, sans-serif`;
  const w = c.measureText(text).width, h = size * 1.35;
  c.fillStyle = 'rgba(11,42,48,.85)';
  c.beginPath(); c.roundRect(-w / 2 - size * 0.4, -h / 2, w + size * 0.8, h, h / 2); c.fill();
  c.fillStyle = '#fff'; c.textAlign = 'center'; c.textBaseline = 'middle';
  c.fillText(text, 0, 1);
  c.restore();
}
function drawNodes(nodes, links, color, srcW) {
  const c = sizeLive();
  const W = live.width, H = live.height;
  c.clearRect(0, 0, W, H);
  if (!nodes.length) return;
  const k = W / (srcW || small.width); // live frame -> full video pixels
  const lw = Math.max(2, W / 420), font = Math.max(13, Math.round(W / 60));
  const showCm = $('#showcm').checked;
  c.lineCap = 'round';
  const line = (l, style, width, dash) => {
    c.strokeStyle = style; c.lineWidth = width; c.setLineDash(dash || []);
    c.beginPath(); c.moveTo(l.ax * k, l.ay * k); c.lineTo(l.bx * k, l.by * k); c.stroke();
  };
  for (const l of links) {
    if (l.kind === 'outline') line(l, 'rgba(255,255,255,.7)', lw);
    else if (l.kind === 'width') line(l, l.name ? '#ffd34d' : 'rgba(126,215,224,.45)', l.name ? lw * 1.3 : lw * 0.7);
    else if (l.kind === 'bone') line(l, color, lw * 1.5);
  }
  c.setLineDash([]);
  for (const n of nodes) {
    const joint = n.kind === 'joint';
    c.fillStyle = joint ? color : '#7ed7e0';
    c.strokeStyle = '#0b2a30'; c.lineWidth = lw * 0.6;
    c.beginPath(); c.arc(n.x * k, n.y * k, joint ? lw * 2.4 : lw * 1.3, 0, 7); c.fill(); if (joint) c.stroke();
  }
  if (!showCm) return;
  for (const l of links) {
    if (!l.name || !(l.cm > 0)) continue;
    if (l.kind === 'width') {
      if (l.a.includes(':R:')) continue; // one label per leg row (legs are close together)
      label(c, `${l.name} ${l.cm.toFixed(1)}`, (l.ax + l.bx) / 2 * k, l.ay * k, font);
    }
    else if (l.kind === 'bone' && l.name !== 'Shoulder pts') label(c, l.cm.toFixed(1), (l.ax + l.bx) / 2 * k, (l.ay + l.by) / 2 * k, font * 0.85);
  }
}
function setLight(kind, text) {
  stage.classList.remove('red', 'wait', 'green');
  if (kind) stage.classList.add(kind);
  hintEl.textContent = text || '';
}
function setSteps() {
  const order = ['front', 'side', 'res'];
  const cur = state === 'done' ? 'res' : view;
  order.forEach((k, i) => {
    const el = $('#st-' + k);
    el.className = i < order.indexOf(cur) ? 'done' : k === cur ? 'now' : '';
  });
}
function overlayPhoto(src, mask, W, H, res) {
  const cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const c = cv.getContext('2d');
  c.drawImage(src, 0, 0, W, H);
  const img = c.getImageData(0, 0, W, H);
  for (let i = 0; i < W * H; i++) if (mask[i] > 0.5) { img.data[i * 4] *= 0.6; img.data[i * 4 + 1] = img.data[i * 4 + 1] * 0.6 + 70; img.data[i * 4 + 2] = img.data[i * 4 + 2] * 0.6 + 80; }
  c.putImageData(img, 0, 0);
  if (res.guide) {
    c.lineWidth = Math.max(2, W / 300); c.strokeStyle = '#ffd34d';
    for (const y of Object.values(res.guide.rows)) { c.beginPath(); c.moveTo(0, y); c.lineTo(W, y); c.stroke(); }
  }
  return cv;
}

// ---------- live panel (numbers from the body nodes) ----------
function updatePanel(force = false) {
  const now = performance.now();
  if (!force && now - lastPanel < PANEL_EVERY_MS) return;
  lastPanel = now;
  const m = liveStats.get(), keys = Object.keys(m);
  $('#livepanel').hidden = !stream;
  $('#lpgrid').innerHTML = keys.length
    ? keys.map(k => `<div class="lp"><span>${MEASURE_NAMES[k] || k}</span><b>${m[k].toFixed(1)} cm</b></div>`).join('')
    : '<div class="lp"><span>Waiting for your full body...</span></div>';
}

// ---------- photo analysis (accurate model + body outline) ----------
function analyse(src, v) {
  const r = photoLm.detect(src);
  const lm = r.landmarks && r.landmarks[0];
  const m = r.segmentationMasks && r.segmentationMasks[0];
  if (!lm || !m) { if (m) m.close(); return { ok: false, error: 'No person found. Only one person should be in the photo.' }; }
  const W = m.width, H = m.height, mask = m.getAsFloat32Array();
  const res = extract(mask, W, H, lm, v);
  res.preview = overlayPhoto(src, mask, W, H, res);
  m.close();
  return res;
}
function grab() {
  const c = document.createElement('canvas');
  c.width = video.videoWidth; c.height = video.videoHeight;
  c.getContext('2d').drawImage(video, 0, 0);
  return c;
}
const sleep = ms => new Promise(r => setTimeout(r, ms));
function showShots(list) {
  for (const r of list) {
    if (!r.preview) continue;
    r.preview.title = r.ok ? 'used' : r.error;
    r.preview.style.opacity = r.ok ? 1 : 0.35;
    shotsEl.appendChild(r.preview);
  }
}

async function capture() {
  state = 'capturing';
  countEl.textContent = '';
  setLight('green', 'Taking photos...');
  const frames = [];
  for (let i = 0; i < SHOTS; i++) {
    $('#flash').style.opacity = 0.8; beep(1320, 80);
    frames.push(grab());
    setTimeout(() => { $('#flash').style.opacity = 0; }, 120);
    await sleep(SHOT_GAP_MS);
  }
  if (!photoLm) {
    setLight('green', 'Photos taken. Waiting for the photo model to finish loading...');
    try { await needPhotoModel(); } catch {
      msg.textContent = 'Photo model could not load. Check your internet connection and reload.'; msg.className = 'msg bad';
      state = 'idle'; stopCamera(); return;
    }
  }
  setLight('green', 'Measuring...');
  await sleep(30);
  const res = frames.map(f => analyse(f, view));
  showShots(res);
  const good = res.filter(r => r.ok);
  if (!good.length) {
    const err = res[0].error || 'Photo not usable. Try again.';
    msg.textContent = err; msg.className = 'msg bad';
    setLight('red', err); speak(err, true);
    await sleep(2500);
    okStreak = badStreak = 0; state = 'checking';
    return;
  }
  views[view] = good;
  msg.textContent = `${view === 'front' ? 'Front' : 'Side'} photo done (${good.length} of ${SHOTS} shots used).`; msg.className = 'msg ok';
  if (view === 'front') {
    view = 'side'; setSteps();
    tracker.reset(); liveStats.reset();
    setLight('wait', 'Now turn 90 degrees to your left, arms down');
    speak('Front done. Now turn to your left side, arms straight down.', true);
    await sleep(2500);
    okStreak = badStreak = 0; state = 'checking';
  } else {
    state = 'done'; setSteps();
    setLight('green', 'Done');
    speak('Done. Calculating your measurements.', true);
    stopCamera();
    submit();
  }
}

// ---------- live loop: pose + body outline -> nodes -> distances ----------
function liveFrame(now) {
  const vw = video.videoWidth, vh = video.videoHeight;
  const sh = Math.min(LIVE_H, vh), sw = Math.round(sh * vw / vh);
  if (small.width !== sw || small.height !== sh) { small.width = sw; small.height = sh; }
  small.getContext('2d').drawImage(video, 0, 0, sw, sh);
  let r;
  try { r = liveLm.detectForVideo(small, now); } catch { return null; }
  const lm = r.landmarks?.[0] || null;
  const m = r.segmentationMasks?.[0];
  let nodes = [], links = [], meas = null;
  if (lm) {
    const mask = m ? m.getAsFloat32Array() : null;
    const mw = m ? m.width : sw, mh = m ? m.height : sh;
    const heightCm = Number($('#h').value);
    const nb = bodyNodes(mask, mw, mh, lm, view);
    nodes = tracker.update(nb.nodes, mh);
    links = measureLinks(nb.links, nodes, nb.frame && heightCm > 0 ? heightCm / nb.frame.full : null);
    if (mask) meas = liveMeasures(mask, mw, mh, lm, view, nb.frame, heightCm);
  } else tracker.reset();
  const srcW = m ? m.width : sw;
  if (m) m.close();
  return { lm, nodes, links, meas, sw, sh, srcW };
}

function tick() {
  if (!stream) return;
  requestAnimationFrame(tick);
  const now = performance.now();
  if (now - lastCheck < CHECK_EVERY_MS || video.readyState < 2) return;
  lastCheck = now;
  if (state !== 'checking' && state !== 'countdown') return;
  const f = liveFrame(now);
  if (!f) return;
  const { lm } = f;
  const chk = liveCheck(lm, view, f.sw, f.sh);
  if (chk.ok && f.meas) liveStats.push(f.meas);
  updatePanel();

  if (state === 'checking') {
    okStreak = chk.ok ? okStreak + 1 : 0;
    drawNodes(f.nodes, f.links, chk.ok ? '#1db954' : lm ? '#f2a900' : '#d93025', f.srcW);
    setLight(chk.ok ? 'green' : lm ? 'wait' : 'red', chk.hint);
    if (!chk.ok) speak(chk.hint);
    if (okStreak >= HOLD_OK) {
      state = 'countdown'; badStreak = 0; cdEnd = now + TIMER_MS; lastSec = 0;
      speak('Hold still', true);
    }
    return;
  }
  // countdown: every good frame while holding still is kept for the node results
  badStreak = chk.ok ? 0 : badStreak + 1;
  if (chk.ok && f.meas) holdStats[view].push(f.meas);
  drawNodes(f.nodes, f.links, chk.ok ? '#1db954' : '#f2a900', f.srcW);
  if (badStreak >= BREAK_BAD) {
    state = 'checking'; okStreak = 0; countEl.textContent = '';
    setLight('wait', chk.hint); speak(chk.hint, true);
    return;
  }
  const left = Math.ceil((cdEnd - now) / 1000);
  if (left !== lastSec && left > 0) { lastSec = left; countEl.textContent = left; beep(); }
  setLight('green', chk.ok ? 'Hold still' : chk.hint);
  if (now >= cdEnd) capture();
}

// ---------- camera ----------
async function startCamera() {
  stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false });
  video.srcObject = stream;
  await video.play();
  $('#idle').hidden = true; $('#stop').hidden = false;
  updatePanel(true);
  requestAnimationFrame(tick);
}
function stopCamera() {
  if (stream) stream.getTracks().forEach(t => t.stop());
  stream = null; video.srcObject = null;
  clearLive();
  countEl.textContent = '';
  $('#stop').hidden = true;
  $('#livepanel').hidden = true;
  tracker.reset();
}

function readForm() {
  const h = Number($('#h').value), w = Number($('#w').value);
  if (!(h >= 100 && h <= 230)) return 'Enter your real height in cm (100 to 230).';
  if (!(w >= 25 && w <= 250)) return 'Enter your weight in kg (25 to 250).';
  return '';
}

startBtn.onclick = async () => {
  const err = readForm();
  const fm = $('#formmsg');
  fm.textContent = err; fm.className = err ? 'msg bad' : 'msg';
  if (err) return;
  try { audio = audio || new AudioContext(); await audio.resume(); } catch { audio = null; }
  views.front = []; views.side = []; shotsEl.innerHTML = ''; out.innerHTML = ''; msg.textContent = '';
  tracker.reset(); liveStats.reset(); holdStats.front.reset(); holdStats.side.reset();
  view = 'front'; state = 'checking'; okStreak = badStreak = 0; setSteps();
  startBtn.disabled = true; $('#restart').hidden = false;
  try {
    await startCamera();
    setLight('red', 'Stand in front of the camera');
    speak('Stand about two and a half metres from the camera, facing it, with your arms a little away from your body.', true);
  } catch {
    state = 'idle'; startBtn.disabled = false;
    fm.textContent = 'Camera could not start. Allow camera access, or upload photos below.'; fm.className = 'msg bad';
  }
};
$('#restart').onclick = () => { stopCamera(); state = 'idle'; setLight('', ''); $('#idle').hidden = false; startBtn.disabled = !liveLm; startBtn.click(); };
$('#stop').onclick = () => { stopCamera(); state = 'idle'; setLight('', ''); $('#idle').hidden = false; startBtn.disabled = !liveLm; };
$('#showcm').onchange = () => { if (!stream) clearLive(); };

// ---------- upload fallback ----------
document.addEventListener('retake', e => { views[e.detail] = []; out.innerHTML = ''; });
function fileCanvas(file) {
  return new Promise((ok, bad) => {
    const img = new Image();
    img.onload = () => { const c = document.createElement('canvas'); c.width = img.naturalWidth; c.height = img.naturalHeight; c.getContext('2d').drawImage(img, 0, 0); URL.revokeObjectURL(img.src); ok(c); };
    img.onerror = bad; img.src = URL.createObjectURL(file);
  });
}
for (const [id, v] of [['#upFront', 'front'], ['#upSide', 'side']]) {
  $(id).onchange = async e => {
    if (!photoLm) {
      msg.textContent = 'Photo model still loading, please wait...'; msg.className = 'msg';
      try { await needPhotoModel(); } catch { msg.textContent = 'Photo model could not load. Check your internet connection and reload.'; msg.className = 'msg bad'; return; }
    }
    const res = [];
    for (const f of [...e.target.files].slice(0, SHOTS)) {
      try { res.push(analyse(await fileCanvas(f), v)); } catch { res.push({ ok: false, error: 'Could not open that image.' }); }
    }
    e.target.value = '';
    showShots(res);
    const good = res.filter(r => r.ok);
    views[v] = good;
    msg.textContent = good.length ? `${v} photos: ${good.length} usable.` : (res[0]?.error || 'No usable photo.');
    msg.className = good.length ? 'msg ok' : 'msg bad';
    if (views.front.length && views.side.length) {
      const err = readForm();
      if (err) { $('#formmsg').textContent = err; $('#formmsg').className = 'msg bad'; return; }
      state = 'done'; setSteps(); submit();
    }
  };
}

// ---------- results ----------
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
function nodeTable() {
  const rows = [];
  for (const v of ['front', 'side']) {
    const m = holdStats[v].get();
    for (const [k, cm] of Object.entries(m)) rows.push(`<tr><td>${esc(MEASURE_NAMES[k] || k)}</td><td class="n">${cm.toFixed(1)}</td><td class="n">${(cm / 2.54).toFixed(1)}</td><td class="n">${holdStats[v].count()}</td></tr>`);
  }
  if (!rows.length) return '';
  return `<h2 class="h2">Body node readings</h2><p class="sub">Straight distances between the nodes on your body outline (width seen by the camera, not round the body), average of the frames while you held still.</p>` +
    `<table><thead><tr><th>Node distance</th><th class="n">cm</th><th class="n">inches</th><th class="n">frames</th></tr></thead><tbody>${rows.join('')}</tbody></table>`;
}
async function submit() {
  const body = {
    heightCm: Number($('#h').value), weightKg: Number($('#w').value), gender: $('#g').value,
    front: combine(views.front), side: combine(views.side),
    shots: { front: views.front.length, side: views.side.length }
  };
  msg.textContent = 'Calculating...'; msg.className = 'msg';
  try {
    const r = await fetch('/api/measurements', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const d = await r.json();
    if (!r.ok) { msg.textContent = d.error; msg.className = 'msg bad'; return; }
    msg.textContent = '';
    out.innerHTML = `<table><thead><tr><th>Measurement</th><th class="n">cm</th><th class="n">inches</th><th class="n">typical error</th></tr></thead><tbody>` +
      d.results.map(x => `<tr><td>${esc(x.name)}</td><td class="n">${esc(x.cm)}</td><td class="n">${esc(x.inches)}</td><td class="n">&plusmn; ${esc(x.typicalErrorCm)} cm</td></tr>`).join('') +
      `</tbody></table><p class="note">${esc(d.notice)}${d.sessionId ? ' Saved as ' + esc(d.sessionId) + ' in train/sessions.csv.' : ''}</p>` + nodeTable();
    out.scrollIntoView({ behavior: 'smooth', block: 'start' });
  } catch {
    msg.textContent = 'Server not reachable. Is npm start running?'; msg.className = 'msg bad';
  }
}

setSteps();
init();

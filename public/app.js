import { PoseLandmarker, FilesetResolver } from '/node_modules/@mediapipe/tasks-vision/vision_bundle.mjs';
import { extract, combine, liveCheck } from './measure-core.mjs';

// live check uses the fast model, the photos use the accurate one
const LIVE_MODEL = 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task';
const PHOTO_MODEL = 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_heavy/float16/1/pose_landmarker_heavy.task';
const TIMER_MS = 5000, SHOTS = 3, SHOT_GAP_MS = 350;
const HOLD_OK = 6;      // checks in a row that must pass before the timer starts
const BREAK_BAD = 6;    // checks in a row that may fail before the timer is cancelled
const CHECK_EVERY_MS = 80;

const $ = s => document.querySelector(s);
const video = $('#video'), live = $('#live'), stage = $('#stage'), hintEl = $('#hint'), countEl = $('#count');
const msg = $('#msg'), out = $('#out'), shotsEl = $('#shots'), startBtn = $('#start');

let liveLm = null, photoLm = null, stream = null, audio = null;
let state = 'idle', view = 'front', okStreak = 0, badStreak = 0, cdEnd = 0, lastSec = 0, lastCheck = 0;
let lastSpoken = '', lastSpokenAt = 0;
const views = { front: [], side: [] };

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
async function init() {
  try {
    const fileset = await FilesetResolver.forVisionTasks('/node_modules/@mediapipe/tasks-vision/wasm');
    [liveLm, photoLm] = await Promise.all([
      makeLandmarker(fileset, LIVE_MODEL, 'VIDEO', false),
      makeLandmarker(fileset, PHOTO_MODEL, 'IMAGE', true)
    ]);
    $('#status').textContent = 'Body model ready';
    startBtn.disabled = false;
  } catch (e) {
    console.error(e);
    $('#status').textContent = 'Body model could not load. Check your internet connection and reload.';
  }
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
const BONES = [[11, 12], [11, 13], [13, 15], [12, 14], [14, 16], [11, 23], [12, 24], [23, 24], [23, 25], [25, 27], [27, 31], [24, 26], [26, 28], [28, 32]];
function drawLive(lm, color) {
  const W = video.videoWidth, H = video.videoHeight;
  if (live.width !== W) { live.width = W; live.height = H; }
  const c = live.getContext('2d');
  c.clearRect(0, 0, W, H);
  if (!lm) return;
  c.strokeStyle = color; c.fillStyle = color; c.lineWidth = Math.max(3, W / 250);
  for (const [a, b] of BONES) { c.beginPath(); c.moveTo(lm[a].x * W, lm[a].y * H); c.lineTo(lm[b].x * W, lm[b].y * H); c.stroke(); }
  for (const p of lm) { c.beginPath(); c.arc(p.x * W, p.y * H, c.lineWidth * 1.2, 0, 7); c.fill(); }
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

// ---------- live loop ----------
function tick() {
  if (!stream) return;
  requestAnimationFrame(tick);
  const now = performance.now();
  if (now - lastCheck < CHECK_EVERY_MS || video.readyState < 2) return;
  lastCheck = now;
  if (state !== 'checking' && state !== 'countdown') return;
  let lm = null;
  try { lm = liveLm.detectForVideo(video, now).landmarks?.[0] || null; } catch { return; }
  const chk = liveCheck(lm, view, video.videoWidth, video.videoHeight);

  if (state === 'checking') {
    okStreak = chk.ok ? okStreak + 1 : 0;
    drawLive(lm, chk.ok ? '#1db954' : lm ? '#f2a900' : '#d93025');
    setLight(chk.ok ? 'green' : lm ? 'wait' : 'red', chk.hint);
    if (!chk.ok) speak(chk.hint);
    if (okStreak >= HOLD_OK) {
      state = 'countdown'; badStreak = 0; cdEnd = now + TIMER_MS; lastSec = 0;
      speak('Hold still', true);
    }
    return;
  }
  // countdown
  badStreak = chk.ok ? 0 : badStreak + 1;
  drawLive(lm, chk.ok ? '#1db954' : '#f2a900');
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
  requestAnimationFrame(tick);
}
function stopCamera() {
  if (stream) stream.getTracks().forEach(t => t.stop());
  stream = null; video.srcObject = null;
  live.getContext('2d').clearRect(0, 0, live.width, live.height);
  countEl.textContent = '';
  $('#stop').hidden = true;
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
$('#restart').onclick = () => { stopCamera(); state = 'idle'; setLight('', ''); $('#idle').hidden = false; startBtn.disabled = !photoLm; startBtn.click(); };
$('#stop').onclick = () => { stopCamera(); state = 'idle'; setLight('', ''); $('#idle').hidden = false; startBtn.disabled = !photoLm; };

// ---------- upload fallback ----------
function fileCanvas(file) {
  return new Promise((ok, bad) => {
    const img = new Image();
    img.onload = () => { const c = document.createElement('canvas'); c.width = img.naturalWidth; c.height = img.naturalHeight; c.getContext('2d').drawImage(img, 0, 0); URL.revokeObjectURL(img.src); ok(c); };
    img.onerror = bad; img.src = URL.createObjectURL(file);
  });
}
for (const [id, v] of [['#upFront', 'front'], ['#upSide', 'side']]) {
  $(id).onchange = async e => {
    if (!photoLm) { msg.textContent = 'Body model not ready yet.'; msg.className = 'msg bad'; return; }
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
    const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    out.innerHTML = `<table><thead><tr><th>Measurement</th><th class="n">cm</th><th class="n">inches</th><th class="n">typical error</th></tr></thead><tbody>` +
      d.results.map(x => `<tr><td>${esc(x.name)}</td><td class="n">${esc(x.cm)}</td><td class="n">${esc(x.inches)}</td><td class="n">&plusmn; ${esc(x.typicalErrorCm)} cm</td></tr>`).join('') +
      `</tbody></table><p class="note">${esc(d.notice)}${d.sessionId ? ' Saved as ' + esc(d.sessionId) + ' in train/sessions.csv.' : ''}</p>`;
    out.scrollIntoView({ behavior: 'smooth', block: 'start' });
  } catch {
    msg.textContent = 'Server not reachable. Is npm start running?'; msg.className = 'msg bad';
  }
}

setSteps();
init();
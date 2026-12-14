// Darzi measurement engine - server.
// Serves the camera app and turns the photo numbers into tailor measurements
// using the model trained on ANSUR II (train/train.py -> public/model.json).
// Photos never reach the server: the browser sends only body-shape ratios.
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

const publicRoot = path.resolve(__dirname, 'public');
const modulesRoot = path.resolve(__dirname, 'node_modules');
const sessionsFile = path.resolve(__dirname, 'train', 'sessions.csv');
const calibrationFile = path.resolve(__dirname, 'calibration.json');
const MIN_CAL_PEOPLE = 15;

const mime = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.wasm': 'application/wasm',
  '.task': 'application/octet-stream', '.svg': 'image/svg+xml'
};

// photo ratio (fraction of full body height) -> ANSUR feature name
const FRONT = {
  chestWidthPx: 'chestbreadth', waistWidthPx: 'waistbreadth', hipWidthPx: 'hipbreadth',
  shoulderSilhouettePx: 'bideltoidbreadth', crotchHeightPx: 'crotchheight',
  shoulderLandmarkPx: 'biacromialbreadth', upperArmPx: 'acromionradialelength',
  forearmPx: 'radialestylionlength', shoulderHeightPx: 'acromialheight',
  hipHeightPx: 'trochanterionheight', kneeHeightPx: 'kneeheightmidpatella', wristHeightPx: 'wristheight'
};
const SIDE = { chestDepthPx: 'chestdepth', waistDepthPx: 'waistdepth', hipDepthPx: 'buttockdepth' };

function loadModel() {
  return JSON.parse(fs.readFileSync(path.join(publicRoot, 'model.json'), 'utf8'));
}
function loadCalibration() {
  try {
    const c = JSON.parse(fs.readFileSync(calibrationFile, 'utf8'));
    return c.people >= MIN_CAL_PEOPLE ? c : null;
  } catch { return null; }
}

function ellipse(w, d) {
  const a = w / 2, b = d / 2;
  return Math.PI * (3 * (a + b) - Math.sqrt((3 * a + b) * (a + 3 * b)));
}

// Must match features() in train/train.py
function features(c) {
  const f = {};
  for (const k of Object.values(FRONT).concat(Object.values(SIDE))) f[k] = c[k];
  f.stature = c.stature;
  f.weight = c.weight;
  f.male = c.male;
  f.bmi = c.weight / (c.stature / 1000) ** 2;
  f.ell_chest = ellipse(c.chestbreadth, c.chestdepth);
  f.ell_waist = ellipse(c.waistbreadth, c.waistdepth);
  f.ell_hip = ellipse(c.hipbreadth, c.buttockdepth);
  f.male_x_weight = c.male * c.weight;
  return f;
}

function predict(model, cam) {
  const f = features(cam);
  const x = model.features.map(n => {
    if (!Number.isFinite(f[n])) throw new Error('missing feature ' + n);
    return f[n];
  });
  const out = {};
  for (const t of model.targets) {
    out[t.key] = t.intercept + t.coef.reduce((s, c, i) => s + c * x[i], 0); // mm
  }
  return out;
}

// heightCm, weightKg, gender + photo ratios -> ANSUR-style camera numbers in mm
function cameraFromRequest(b) {
  const heightCm = Number(b.heightCm), weightKg = Number(b.weightKg);
  if (!(heightCm >= 100 && heightCm <= 230)) throw new RangeError('Enter your real height between 100 and 230 cm.');
  if (!(weightKg >= 25 && weightKg <= 250)) throw new RangeError('Enter your weight between 25 and 250 kg.');
  if (b.gender !== 'male' && b.gender !== 'female') throw new RangeError('Choose male or female.');
  const mm = heightCm * 10;
  const c = { stature: mm, weight: weightKg, male: b.gender === 'male' ? 1 : 0 };
  for (const [view, map] of [['front', FRONT], ['side', SIDE]]) {
    const r = b[view] || {};
    for (const [k, name] of Object.entries(map)) {
      const v = Number(r[k]);
      if (!(v > 0 && v < 1.2)) throw new RangeError('Could not read the ' + view + ' photo. Retake it with head and feet visible.');
      c[name] = v * mm;
    }
  }
  return c;
}

function csvHeader(model) {
  return ['id', 'date', 'gender', 'heightCm', 'weightKg', 'frontShots', 'sideShots']
    .concat(model.targets.flatMap(t => [t.key + '_pred', t.key + '_tape'])).join(',');
}
function saveSession(model, b, raw) {
  try {
    if (!fs.existsSync(sessionsFile)) fs.writeFileSync(sessionsFile, csvHeader(model) + '\n');
    const id = 'S' + Date.now().toString(36);
    const row = [id, new Date().toISOString(), b.gender, b.heightCm, b.weightKg, b.shots?.front ?? '', b.shots?.side ?? '']
      .concat(model.targets.flatMap(t => [(raw[t.key] / 10).toFixed(1), '']));
    fs.appendFileSync(sessionsFile, row.join(',') + '\n');
    return id;
  } catch { return null; }
}

function sendJson(res, status, payload) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(payload));
}

function handleMeasure(req, res) {
  let body = '';
  req.on('data', ch => { body += ch; if (body.length > 50_000) req.destroy(); });
  req.on('end', () => {
    let b;
    try { b = JSON.parse(body); } catch { return sendJson(res, 400, { error: 'Bad request.' }); }
    try {
      const model = loadModel();
      const cal = loadCalibration();
      const cam = cameraFromRequest(b);
      const raw = predict(model, cam);
      const id = b.save === false ? null : saveSession(model, b, raw);
      const results = model.targets.map(t => {
        let mm = raw[t.key];
        let err = t.mae_cm;
        const k = cal && cal.targets[t.key];
        if (k) { mm = (k.a * mm / 10 + k.b) * 10; err = k.mae_after_cm; }
        const cm = Math.round(mm) / 10;
        return { key: t.key, name: t.label, cm, inches: Math.round(cm / 2.54 * 10) / 10, typicalErrorCm: err, within2cmPct: t.within2 };
      });
      sendJson(res, 200, {
        sessionId: id,
        calibrated: !!cal,
        notice: cal
          ? `Calibrated on ${cal.people} people measured with a tape.`
          : 'Model trained on 6,068 people (ANSUR II). Not yet calibrated on your own camera setup: measure 15+ people with a tape and run train/calibrate.py for better accuracy.',
        results
      });
    } catch (e) {
      sendJson(res, 400, { error: e instanceof RangeError ? e.message : 'Could not compute measurements.' });
    }
  });
}

const server = http.createServer((req, res) => {
  if (req.method === 'POST' && req.url === '/api/measurements') return handleMeasure(req, res);

  let requested;
  try { requested = decodeURIComponent(new URL(req.url, 'http://localhost').pathname); }
  catch { return sendJson(res, 400, { error: 'Invalid path.' }); }
  const isModule = requested.startsWith('/node_modules/');
  const root = isModule ? modulesRoot : publicRoot;
  const rel = isModule ? requested.slice('/node_modules/'.length) : requested.slice(1);
  const target = path.resolve(root, rel || 'index.html');
  if (target !== root && !target.startsWith(root + path.sep)) return sendJson(res, 403, { error: 'Forbidden.' });
  fs.readFile(target, (err, data) => {
    if (err) return sendJson(res, 404, { error: 'Not found.' });
    res.writeHead(200, { 'Content-Type': mime[path.extname(target)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
    res.end(data);
  });
});

if (require.main === module) {
  const port = Number(process.env.PORT || 3000);
  server.listen(port, '127.0.0.1', () => console.log(`Darzi measurement engine at http://127.0.0.1:${port}`));
}
module.exports = { predict, features, cameraFromRequest, loadModel, FRONT, SIDE };

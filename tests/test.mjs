// node tests/test.mjs   (run from the project folder, after python train/train.py)
import { createRequire } from 'node:module';
import fs from 'node:fs';
import { extract, combine, runAt, liveCheck } from '../public/measure-core.mjs';
const require = createRequire(import.meta.url);
const S = require('../server.js');
let fail = 0;
const check = (name, cond, info = '') => { console.log((cond ? 'PASS ' : 'FAIL ') + name + (info ? '  ' + info : '')); if (!cond) fail++; };

// 1. server math == python math
const fx = JSON.parse(fs.readFileSync(new URL('./fixture.json', import.meta.url)));
const model = S.loadModel();
let maxDiff = 0;
fx.cam.forEach((c, i) => {
  const p = S.predict(model, c);
  for (const t of model.targets) maxDiff = Math.max(maxDiff, Math.abs(p[t.key] - fx.preds[t.key][i]));
});
check('server predictions match python', maxDiff < 0.01, `max diff ${maxDiff.toExponential(2)} mm`);

// 2. request -> camera numbers round trip (ratios of height)
const c0 = fx.cam[0];
const req = { heightCm: c0.stature / 10, weightKg: c0.weight, gender: c0.male ? 'male' : 'female', front: {}, side: {} };
for (const [k, n] of Object.entries(S.FRONT)) req.front[k] = c0[n] / c0.stature;
for (const [k, n] of Object.entries(S.SIDE)) req.side[k] = c0[n] / c0.stature;
const back = S.cameraFromRequest(req);
check('request ratios rebuild the same body', Object.values(S.FRONT).every(n => Math.abs(back[n] - c0[n]) < 1e-6));
let threw = false; try { S.cameraFromRequest({ ...req, heightCm: 20 }); } catch (e) { threw = e instanceof RangeError; }
check('bad height is rejected', threw);

// 3. geometry on a drawn body with known sizes (pixels)
function body(view) {
  const W = 600, H = 1000, m = new Float32Array(W * H);
  const fill = (y, x0, x1) => { for (let x = Math.max(0, Math.round(x0)); x <= Math.min(W - 1, Math.round(x1)); x++) m[y * W + x] = 1; };
  const cx = 300, top = 60, bottom = 940;
  const shoulderY = 230, hipY = 520, crotchY = 580;
  const torsoW = y => view === 'front'
    ? (y < shoulderY + 60 ? 150 : y < 400 ? 120 : y < hipY - 20 ? 104 : 124)   // half-widths
    : (y < 400 ? 70 : y < hipY - 20 ? 64 : 80);
  for (let y = top; y <= bottom; y++) {
    if (y < 140) { const r = 45 * Math.sqrt(Math.max(0, 1 - ((y - 100) / 40) ** 2)); fill(y, cx - r, cx + r); continue; } // head
    if (y < shoulderY) { fill(y, cx - 22, cx + 22); continue; }                // neck
    if (y < crotchY) { const hw = torsoW(y); fill(y, cx - hw, cx + hw); }     // torso
    else { const g = view === 'front' ? 14 : -1; if (g > 0) { fill(y, cx - 115, cx - g); fill(y, cx + g, cx + 115); } else fill(y, cx - 70, cx + 70); } // legs
    if (view === 'front' && y > shoulderY + 60 && y < 640) { const off = 150 + (y - shoulderY) * 0.25; fill(y, cx - off - 25, cx - off); fill(y, cx + off, cx + off + 25); } // arms out
  }
  const n = (x, y) => ({ x: x / W, y: y / H, visibility: 0.99 });
  const lm = Array.from({ length: 33 }, () => n(cx, 500));
  lm[0] = n(cx, 100);
  const sx = view === 'front' ? 120 : 4, hx = view === 'front' ? 80 : 4;
  lm[11] = n(cx - sx, shoulderY); lm[12] = n(cx + sx, shoulderY);
  lm[13] = n(cx - 205, 400); lm[14] = n(cx + 205, 400);
  lm[15] = n(cx - 250, 560); lm[16] = n(cx + 250, 560);
  lm[23] = n(cx - hx, hipY); lm[24] = n(cx + hx, hipY);
  lm[25] = n(cx - 60, 730); lm[26] = n(cx + 60, 730);
  lm[27] = n(cx - 60, 920); lm[28] = n(cx + 60, 920); lm[31] = n(cx - 70, 935); lm[32] = n(cx + 70, 935);
  return { m, W, H, lm };
}
const F = body('front');
const rf = extract(F.m, F.W, F.H, F.lm, 'front');
check('front photo accepted', rf.ok, rf.error || '');
if (rf.ok) {
  // torso: chest row y=230+0.33*290=326 -> half 120 -> 241 px; waist y=433 -> 104 -> 209; hip max -> 124 -> 249
  check('chest width', Math.abs(rf.px.chestWidthPx - 241) <= 1, rf.px.chestWidthPx);
  check('waist width', Math.abs(rf.px.waistWidthPx - 209) <= 1, rf.px.waistWidthPx);
  check('hip width', Math.abs(rf.px.hipWidthPx - 249) <= 1, rf.px.hipWidthPx);
  check('full height', rf.px.fullHeightPx === 881, rf.px.fullHeightPx);
  check('crotch height', rf.px.crotchHeightPx === 940 - 580, rf.px.crotchHeightPx);
  check('shoulder landmark distance', Math.abs(rf.px.shoulderLandmarkPx - 240) < 0.01);
}
const Sd = body('side');
const rs = extract(Sd.m, Sd.W, Sd.H, Sd.lm, 'side');
check('side photo accepted', rs.ok, rs.error || '');
if (rs.ok) {
  check('chest depth', Math.abs(rs.px.chestDepthPx - 141) <= 1, rs.px.chestDepthPx);
  check('waist depth', Math.abs(rs.px.waistDepthPx - 129) <= 1, rs.px.waistDepthPx);
  check('hip depth', Math.abs(rs.px.hipDepthPx - 161) <= 1, rs.px.hipDepthPx);
}
const noFeet = body('front'); noFeet.lm[27].visibility = noFeet.lm[28].visibility = 0.1;
check('missing feet rejected', !extract(noFeet.m, noFeet.W, noFeet.H, noFeet.lm, 'front').ok);
const notTurned = body('side'); notTurned.lm[11] = { x: 0.3, y: 0.23, visibility: 1 }; notTurned.lm[12] = { x: 0.7, y: 0.23, visibility: 1 };
check('side photo not turned is rejected', !extract(notTurned.m, notTurned.W, notTurned.H, notTurned.lm, 'side').ok);
const c = combine([rf, rf, { ...rf, px: { ...rf.px, chestWidthPx: 999 } }]);
check('3-shot median ignores one bad shot', Math.abs(c.chestWidthPx - rf.px.chestWidthPx / rf.px.fullHeightPx) < 1e-9);

// 3b. live green-light check
check('live: good front pose turns green', liveCheck(F.lm, 'front', F.W, F.H).ok, liveCheck(F.lm, 'front', F.W, F.H).hint);
check('live: good side pose turns green', liveCheck(Sd.lm, 'side', Sd.W, Sd.H).ok, liveCheck(Sd.lm, 'side', Sd.W, Sd.H).hint);
check('live: no person -> red', !liveCheck(null, 'front', 600, 1000).ok);
const armsIn = body('front'); armsIn.lm[15] = { x: 0.40, y: 0.56, visibility: 1 }; armsIn.lm[16] = { x: 0.60, y: 0.56, visibility: 1 };
check('live: arms on body -> asks to move arms', /arms/.test(liveCheck(armsIn.lm, 'front', 600, 1000).hint));
const far = body('front'); far.lm.forEach(p => { p.y = 0.5 + (p.y - 0.5) * 0.5; });
check('live: too far -> asks to come closer', /closer/.test(liveCheck(far.lm, 'front', 600, 1000).hint));
const cut = body('front'); cut.lm[31].y = cut.lm[32].y = 0.99;
check('live: feet cut off -> asks to step back', /back/i.test(liveCheck(cut.lm, 'front', 600, 1000).hint));
check('live: front pose in side step -> asks to turn', /sideways/.test(liveCheck(F.lm, 'side', 600, 1000).hint));

// 4. full API through HTTP, on fixture bodies
const { spawn } = await import('node:child_process');
const srv = spawn(process.execPath, ['server.js'], { env: { ...process.env, PORT: '3917', NO_MODEL_DOWNLOAD: '1' }, stdio: 'ignore' });
await new Promise(r => setTimeout(r, 700));
let errs = [];
for (let i = 0; i < 50; i++) {
  const c = fx.cam[i];
  const b = { heightCm: c.stature / 10, weightKg: c.weight, gender: c.male ? 'male' : 'female', front: {}, side: {}, save: false };
  for (const [k, n] of Object.entries(S.FRONT)) b.front[k] = c[n] / c.stature;
  for (const [k, n] of Object.entries(S.SIDE)) b.side[k] = c[n] / c.stature;
  const r = await fetch('http://127.0.0.1:3917/api/measurements', { method: 'POST', body: JSON.stringify(b) });
  const d = await r.json();
  const chest = d.results.find(x => x.key === 'chest').cm;
  errs.push(Math.abs(chest - fx.truth.chest[i] / 10));
}
srv.kill();
check('API answers and chest error is sane (perfect inputs)', errs.length === 50 && errs.reduce((a, b) => a + b) / 50 < 2.5, 'avg chest error ' + (errs.reduce((a, b) => a + b) / 50).toFixed(2) + ' cm');

console.log(fail ? `\n${fail} test(s) failed` : '\nAll tests passed');
process.exit(fail ? 1 : 0);
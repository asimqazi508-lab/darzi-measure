// Darzi measurement engine - geometry core.
// Turns one MediaPipe result (person mask + 33 pose landmarks) into pixel numbers.
// Pure functions: runs in the browser and in Node (for tests).

const T = 0.5; // mask threshold

function on(mask, W, x, y) {
  return mask[y * W + x] > T;
}

// Width of the solid run of person pixels on row y that contains (or is nearest to) x = cx.
export function runAt(mask, W, H, y, cx) {
  y = Math.round(y);
  if (y < 0 || y >= H) return 0;
  let x = Math.round(cx);
  if (x < 0 || x >= W) return 0;
  if (!on(mask, W, x, y)) {
    const reach = Math.round(W * 0.05);
    let found = -1;
    for (let d = 1; d <= reach && found < 0; d++) {
      if (x - d >= 0 && on(mask, W, x - d, y)) found = x - d;
      else if (x + d < W && on(mask, W, x + d, y)) found = x + d;
    }
    if (found < 0) return 0;
    x = found;
  }
  let l = x, r = x;
  while (l > 0 && on(mask, W, l - 1, y)) l--;
  while (r < W - 1 && on(mask, W, r + 1, y)) r++;
  return r - l + 1;
}

export function median(a) {
  const v = a.filter(Number.isFinite).sort((p, q) => p - q);
  if (!v.length) return NaN;
  const m = v.length >> 1;
  return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2;
}

// median width over a few rows around y (smooths jagged mask edges)
function widthNear(mask, W, H, y, cx, band = 2) {
  const w = [];
  for (let d = -band; d <= band; d++) w.push(runAt(mask, W, H, y + d, cx));
  return median(w.filter(v => v > 0));
}

function maxWidth(mask, W, H, y0, y1, cx) {
  let best = 0;
  for (let y = Math.round(y0); y <= Math.round(y1); y++) best = Math.max(best, widthNear(mask, W, H, y, cx, 1) || 0);
  return best;
}

export function verticalExtent(mask, W, H, x0, x1) {
  x0 = Math.max(0, Math.round(x0)); x1 = Math.min(W - 1, Math.round(x1));
  // a row counts as body if it has a pixel AND the next 3 rows toward the body do too
  // (keeps the very top of the head / tip of the toes, ignores single noise specks)
  const has = y => { for (let x = x0; x <= x1; x++) if (on(mask, W, x, y)) return true; return false; };
  let top = -1, bottom = -1;
  for (let y = 0; y < H - 3 && top < 0; y++) if (has(y) && has(y + 1) && has(y + 2) && has(y + 3)) top = y;
  for (let y = H - 1; y >= 3 && bottom < 0; y--) if (has(y) && has(y - 1) && has(y - 2) && has(y - 3)) bottom = y;
  return { top, bottom };
}

const dist = (a, b, W, H) => Math.hypot((a.x - b.x) * W, (a.y - b.y) * H);
const mean = (...v) => v.reduce((s, x) => s + x, 0) / v.length;

// Relative body levels between shoulder line (0) and hip landmark line (1).
export const LEVELS = { chest: 0.33, waist: 0.70, hipFrom: -0.05, hipTo: 0.18, deltoidTo: 0.22 };

/**
 * mask: Float32Array W*H (0..1), lm: 33 normalized landmarks {x,y,visibility}
 * view: 'front' | 'side'
 * returns { ok, error?, px:{...}, guide:{rows used, for drawing} }
 */
export function extract(mask, W, H, lm, view) {
  if (!lm || lm.length < 33) return { ok: false, error: 'No person found.' };
  const vis = i => (lm[i].visibility ?? 1);
  if (vis(0) < 0.5) return { ok: false, error: 'Head is not visible.' };
  if (Math.max(vis(27), vis(28)) < 0.5 || Math.max(vis(31), vis(32)) < 0.3) return { ok: false, error: 'Feet are not visible. Step back so head to feet are in the photo.' };

  const P = i => ({ x: lm[i].x * W, y: lm[i].y * H });
  const shoulderY = mean(P(11).y, P(12).y);
  const hipY = mean(P(23).y, P(24).y);
  const torso = hipY - shoulderY;
  if (!(torso > H * 0.08)) return { ok: false, error: 'Body is too small in the photo. Come a little closer.' };
  const cx = view === 'front' ? mean(P(11).x, P(12).x, P(23).x, P(24).x) : mean(P(23).x, P(24).x);

  const xs = lm.map(p => p.x * W);
  const span = Math.max(...xs) - Math.min(...xs);
  const { top, bottom } = verticalExtent(mask, W, H, Math.min(...xs) - span * 0.3, Math.max(...xs) + span * 0.3);
  if (top < 0 || bottom <= top) return { ok: false, error: 'Could not find the body outline.' };
  const full = bottom - top + 1;
  if (top <= 1 || bottom >= H - 2) return { ok: false, error: 'Body touches the photo edge. Keep head and feet fully inside.' };
  if (full < H * 0.45) return { ok: false, error: 'Body is too small in the photo. Come a little closer.' };

  const at = f => shoulderY + f * torso;
  const guide = { top, bottom, rows: {} };
  const px = { fullHeightPx: full };

  if (view === 'front') {
    guide.rows = { chest: at(LEVELS.chest), waist: at(LEVELS.waist), hip: hipY };
    px.chestWidthPx = widthNear(mask, W, H, at(LEVELS.chest), cx);
    px.waistWidthPx = widthNear(mask, W, H, at(LEVELS.waist), cx);
    px.hipWidthPx = maxWidth(mask, W, H, hipY + LEVELS.hipFrom * torso, hipY + LEVELS.hipTo * torso, cx);
    px.shoulderSilhouettePx = maxWidth(mask, W, H, shoulderY, at(LEVELS.deltoidTo), cx);
    // crotch = first row below the hips where the centre column leaves the body (gap between legs)
    let cy = -1;
    for (let y = Math.round(hipY); y < bottom; y++) {
      const c = Math.round(cx);
      if (!on(mask, W, c, y) && !on(mask, W, Math.max(0, c - 1), y) && !on(mask, W, Math.min(W - 1, c + 1), y)) { cy = y; break; }
    }
    if (cy < 0) return { ok: false, error: 'Keep your feet a little apart so the gap between the legs is visible.' };
    guide.rows.crotch = cy;
    px.crotchHeightPx = bottom - cy;
    px.shoulderLandmarkPx = dist(lm[11], lm[12], W, H);
    px.upperArmPx = mean(dist(lm[11], lm[13], W, H), dist(lm[12], lm[14], W, H));
    px.forearmPx = mean(dist(lm[13], lm[15], W, H), dist(lm[14], lm[16], W, H));
    px.shoulderHeightPx = bottom - shoulderY;
    px.hipHeightPx = bottom - hipY;
    px.kneeHeightPx = bottom - mean(P(25).y, P(26).y);
    px.wristHeightPx = bottom - mean(P(15).y, P(16).y);
    // arms must be away from the torso, else chest/waist widths include the arms
    const armGap = Math.abs(P(15).x - P(16).x);
    if (armGap < px.hipWidthPx * 1.15) return { ok: false, error: 'Move your arms a little away from your body.' };
  } else {
    guide.rows = { chest: at(LEVELS.chest), waist: at(LEVELS.waist), hip: hipY };
    px.chestDepthPx = widthNear(mask, W, H, at(LEVELS.chest), cx);
    px.waistDepthPx = widthNear(mask, W, H, at(LEVELS.waist), cx);
    px.hipDepthPx = maxWidth(mask, W, H, hipY + LEVELS.hipFrom * torso, hipY + LEVELS.hipTo * torso, cx);
    // side view: shoulders should overlap; if far apart the person is not turned 90 degrees
    if (Math.abs(P(11).x - P(12).x) > torso * 0.35) return { ok: false, error: 'Turn fully sideways (90 degrees) for the side photo.' };
  }
  for (const [k, v] of Object.entries(px)) if (!(v > 0)) return { ok: false, error: 'Could not measure ' + k + '. Retake the photo.' };
  return { ok: true, px, guide };
}

/**
 * Fast live check on landmarks only (no mask), for the green light.
 * lm: 33 normalized landmarks, W/H: video size in pixels.
 * returns { ok, hint }
 */
export function liveCheck(lm, view, W, H) {
  if (!lm || lm.length < 33) return { ok: false, hint: 'Stand in front of the camera' };
  const vis = i => (lm[i].visibility ?? 1);
  const P = i => ({ x: lm[i].x * W, y: lm[i].y * H });
  if (vis(0) < 0.6) return { ok: false, hint: 'Your head is not visible' };
  if (Math.max(vis(27), vis(28)) < 0.6 || Math.max(vis(31), vis(32)) < 0.5) return { ok: false, hint: 'Step back, feet must be visible' };
  for (const i of [0, 11, 12, 15, 16, 23, 24, 27, 28, 31, 32]) {
    if (lm[i].x < 0.03 || lm[i].x > 0.97) return { ok: false, hint: 'Move to the centre' };
    if (lm[i].y < 0.04 || lm[i].y > 0.97) return { ok: false, hint: 'Step back, keep head and feet inside' };
  }
  const feetY = Math.max(lm[31].y, lm[32].y, lm[27].y, lm[28].y);
  const tall = feetY - lm[0].y;               // nose to feet, fraction of frame
  if (tall < 0.55) return { ok: false, hint: 'Come a little closer' };
  if (tall > 0.9) return { ok: false, hint: 'Step back a little' };
  const shoulderY = (P(11).y + P(12).y) / 2, hipY = (P(23).y + P(24).y) / 2;
  const torso = hipY - shoulderY;
  if (!(torso > 0)) return { ok: false, hint: 'Stand straight' };
  const shoulderGap = Math.abs(P(11).x - P(12).x);
  const hipGap = Math.abs(P(23).x - P(24).x);
  if (view === 'front') {
    if (shoulderGap < torso * 0.45) return { ok: false, hint: 'Face the camera' };
    if (P(15).y < shoulderY || P(16).y < shoulderY) return { ok: false, hint: 'Lower your arms' };
    if (Math.abs(P(15).x - P(16).x) < hipGap * 2.0) return { ok: false, hint: 'Move your arms a little away from your body' };
    if (Math.abs(P(27).x - P(28).x) < hipGap * 0.6) return { ok: false, hint: 'Keep your feet a little apart' };
  } else {
    if (shoulderGap > torso * 0.25) return { ok: false, hint: 'Turn fully sideways' };
  }
  return { ok: true, hint: 'Perfect, hold still' };
}

// median of several shots, per field
export function combine(shots) {
  const out = {};
  const keys = Object.keys(shots[0].px);
  for (const k of keys) out[k] = median(shots.map(s => s.px[k] / s.px.fullHeightPx)); // ratio to height = scale-free
  return out; // values are fractions of full height
}
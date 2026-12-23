// Synthetic person (mask + 33 landmarks) with known sizes, for tests.
// Same body as tests/test.mjs, but it can be moved (dx, dy), scaled (s) and made noisy.
export const TRUTH = { // source pixels (s = 1)
  fullHeightPx: 881, chestPx: 241, waistPx: 209, hipPx: 249, inseamPx: 361,
  chestDepthPx: 141, waistDepthPx: 129, hipDepthPx: 161, thighPx: 102
};

export function rng(seed = 1) {
  let a = (seed * 2654435761) >>> 0; // mulberry32: frames with nearby seeds get unrelated noise
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const gauss = r => Math.sqrt(-2 * Math.log(r() + 1e-12)) * Math.cos(2 * Math.PI * r());

export function makeBody({ view = 'front', dx = 0, dy = 0, s = 1, W = 600, H = 1000, noise = 0, seed = 1 } = {}) {
  const r = rng(seed);
  const m = new Float32Array(W * H);
  const X = x => (x - 300) * s + 300 + dx, Y = y => y * s + dy;
  const fill = (y, x0, x1) => {
    if (y < 0 || y >= H) return;
    for (let x = Math.max(0, Math.round(x0)); x <= Math.min(W - 1, Math.round(x1)); x++) m[y * W + x] = 1;
  };
  const cx = 300, shoulderY = 230, hipY = 520, crotchY = 580;
  const torsoW = y => view === 'front'
    ? (y < shoulderY + 60 ? 150 : y < 400 ? 120 : y < hipY - 20 ? 104 : 124)
    : (y < 400 ? 70 : y < hipY - 20 ? 64 : 80);
  for (let Yd = Math.floor(Y(60)); Yd <= Math.ceil(Y(940)); Yd++) {
    const y = Math.round((Yd - dy) / s);
    if (y < 60 || y > 940) continue;
    const e = () => (noise ? Math.round(gauss(r) * noise) : 0); // edge jitter (pixels)
    if (y < 140) { const rr = 45 * Math.sqrt(Math.max(0, 1 - ((y - 100) / 40) ** 2)); fill(Yd, X(cx - rr), X(cx + rr)); continue; }
    if (y < shoulderY) { fill(Yd, X(cx - 22), X(cx + 22)); continue; }
    if (y < crotchY) { const hw = torsoW(y); fill(Yd, X(cx - hw) + e(), X(cx + hw) + e()); }
    else if (view === 'front') { fill(Yd, X(cx - 115) + e(), X(cx - 14)); fill(Yd, X(cx + 14), X(cx + 115) + e()); }
    else fill(Yd, X(cx - 70) + e(), X(cx + 70) + e());
    if (view === 'front' && y > shoulderY + 60 && y < 640) { const off = 150 + (y - shoulderY) * 0.25; fill(Yd, X(cx - off - 25), X(cx - off)); fill(Yd, X(cx + off), X(cx + off + 25)); }
  }
  const n = (x, y) => ({ x: (X(x) + (noise ? gauss(r) * noise * 2 : 0)) / W, y: (Y(y) + (noise ? gauss(r) * noise * 2 : 0)) / H, visibility: 0.99 });
  const lm = Array.from({ length: 33 }, () => n(cx, 500));
  lm[0] = n(cx, 100);
  const sx = view === 'front' ? 120 : 4, hx = view === 'front' ? 80 : 4;
  lm[11] = n(cx - sx, shoulderY); lm[12] = n(cx + sx, shoulderY);
  lm[13] = n(cx - 205, 400); lm[14] = n(cx + 205, 400);
  lm[15] = n(cx - 250, 560); lm[16] = n(cx + 250, 560);
  lm[23] = n(cx - hx, hipY); lm[24] = n(cx + hx, hipY);
  lm[25] = n(cx - 60, 730); lm[26] = n(cx + 60, 730);
  lm[27] = n(cx - 60, 920); lm[28] = n(cx + 60, 920);
  lm[29] = n(cx - 62, 932); lm[30] = n(cx + 62, 932);
  lm[31] = n(cx - 70, 935); lm[32] = n(cx + 70, 935);
  return { m, W, H, lm };
}

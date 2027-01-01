// DEEP SCAN in its own window: where it opens and how it comes back. Pure functions (no Electron), so the "monitor was
// unplugged" case can be tested with made-up screens. A display is { id, bounds:{x,y,width,height}, workArea:{x,y,width,height} }.
const MIN_W = 480, MIN_H = 360;
const inter = (a, b) => Math.max(0, Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y));
// the window's title strip (top 40 px) and at least 120 x 40 px of it must be on some screen, so it can always be grabbed
function grabbable(r, displays) {
  const strip = { x: r.x, y: r.y, width: r.width, height: 40 };
  return displays.some((d) => {
    const w = d.workArea, ox = Math.min(strip.x + strip.width, w.x + w.width) - Math.max(strip.x, w.x), oy = Math.min(strip.y + strip.height, w.y + w.height) - Math.max(strip.y, w.y);
    return ox >= 120 && oy >= 30;
  });
}
const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : null);
// saved = { x, y, width, height, displayId } or nothing. mainDisplayId = the screen HYPERSPACE's main window is on.
// -> { x, y, width, height, why } where why = 'restored' | 'first time' | 'screen gone' | 'off screen'
function place(saved, displays, mainDisplayId) {
  const list = displays && displays.length ? displays : [{ id: 0, bounds: { x: 0, y: 0, width: 1280, height: 720 }, workArea: { x: 0, y: 0, width: 1280, height: 720 } }];
  const other = list.find((d) => d.id !== mainDisplayId) || list.find((d) => d.id === mainDisplayId) || list[0];
  const fitOn = (d, w, h) => {
    const wa = d.workArea, ww = Math.max(MIN_W, Math.min(w, wa.width)), hh = Math.max(MIN_H, Math.min(h, wa.height));
    return { x: Math.round(wa.x + (wa.width - ww) / 2), y: Math.round(wa.y + (wa.height - hh) / 2), width: Math.round(ww), height: Math.round(hh) };
  };
  const s = saved || {};
  const w = num(s.width), h = num(s.height), x = num(s.x), y = num(s.y);
  if (w == null || h == null || x == null || y == null) {
    // first time: on the other monitor if there is one (a roomy window, not maximised), else the screen HYPERSPACE is on
    return { ...fitOn(other, Math.min(1400, Math.round(other.workArea.width * 0.9)), Math.min(900, Math.round(other.workArea.height * 0.9))), why: 'first time' };
  }
  const r = { x, y, width: Math.max(MIN_W, w), height: Math.max(MIN_H, h) };
  if (grabbable(r, list)) return { ...r, why: 'restored' };
  // its screen is gone or it ended up off every screen: same size on the screen it used to be on if that still exists, else the other / main one
  const was = s.displayId != null ? list.find((d) => d.id === s.displayId) : null;
  return { ...fitOn(was || other, r.width, r.height), why: was ? 'off screen' : 'screen gone' };
}
module.exports = { place, grabbable, MIN_W, MIN_H, inter };

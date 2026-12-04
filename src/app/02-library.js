// src/app/02-library.js: The driver library (window.DRIVER_LIB plus user imports): specOf() looks a driver up by key;
// driver dimensions, the cabinet-width limits drivers set, and the horn a compression driver is paired with
// (hornFor).
// One of the app's parts: build.js joins src/app/*.js in order inside one function, so they share one scope.

// ---------------------------------------------------------------- driver library
const LIB = (window.DRIVER_LIB || []).slice();
const LIBMAP = new Map(LIB.map((d) => [d.k, d]));
function specOf(key) {
  return (design && design.custom && design.custom[key]) || LIBMAP.get(key) || null; // (no design yet at start-up)
}
const hrCache = new Map();
function hrOf(key) {
  const s = specOf(key);
  if (!s) return null;
  const sig = JSON.stringify(s);
  if (hrCache.has(sig)) return hrCache.get(sig);
  let hr = null;
  try {
    hr = HC.tsToDriver(s);
    if (!isFinite(hr.Bl) || !isFinite(hr.Cms) || hr.Mmd <= 0) hr = null;
  } catch (e) {
    hr = null;
  }
  if (hr) {
    hr.Pe = s.Pe || 0;
    hr.Xmax = s.Xmax || 0;
  }
  hrCache.set(sig, hr);
  return hr;
}
/** Cabinet width (the extrusion, into the screen) allowed by the biggest driver: at least its frame + 2", at most 2 x its
 *  frame, and a new design starts one driver size up. (Minimum: frame + 1".) */
const IN = 25.4;
function widthRange(d) {
  d = d || design;
  const keys = (d.drivers || []).map((q) => q.key).concat(d.driverKey ? [d.driverKey] : []);
  const hs = (d.drivers || []).map((q) => {
    const keep = design;
    try {
      design = d;
      const h = hornFor(q);
      return h ? (q.hrot ? h.flangeH : h.flangeW) : 0;
    } finally {
      design = keep;
    }
  }); // a horn's flange across the width
  const dia = Math.max(0, ...keys.map((k) => driverDims(k).outer).filter(isFinite), ...hs) || 460;
  const min = Math.round(dia + 1 * IN),
    max = Math.round(2 * dia);
  // the default: one driver size up from the biggest driver (a 12" gets 15", 15" gets 18"); a compression driver on
  // its horn, or no driver yet: the horn or frame + 3"
  const specs = keys.map((k) => specOf(k)).filter((s) => s && !isCD(s));
  let def = Math.round(dia + 3 * IN);
  if (specs.length) {
    const n = Math.max(...specs.map(nominal)),
      up = [3, 4, 5, 5.25, 6.5, 8, 10, 12, 15, 18, 21, 24, 27, 30].find((v) => v > n + 0.01) || n + 3;
    def = Math.min(max, Math.max(min, Math.round(up * IN)));
  }
  return { dia, min, def, max };
}
function clampWidth(note) {
  const r = widthRange(),
    w0 = design.W;
  design.W = Math.min(r.max, Math.max(r.min, design.W));
  if (note && design.W !== w0)
    flash(
      `Cabinet width set to ${toU(design.W)} ${snapMode().unit}: it has to stay between the driver + 1" and 2 x the driver.`,
    );
}
function driverDims(key) {
  const s = specOf(key) || {};
  const d = s.dims || {};
  const Dc = 2 * Math.sqrt((s.Sd || 855) / Math.PI) * 10; // effective cone dia mm
  const outer = d.outer_dia || Dc * 1.2;
  return {
    outer,
    cutout: d.cutout_dia || outer * 0.9,
    depth: d.depth_total || outer * 0.47,
    mag: d.magnet_dia || outer * 0.55,
    magDepth: d.magnet_depth || outer * 0.15,
    flange: d.flange_thickness || 10,
    cone: Dc,
    measured: !!(s.dims && s.dims.outer_dia),
  };
}
const label = (s) => (s ? `${s.b} ${s.m}` : '—');
// ---------------------------------------------------------------- horns (data/horns.json), for compression drivers
// A compression driver (spec.type 'cd') screws onto a horn: d.horn is its key ('none': the bare exit), d.hrot turns it
// 90 degrees (wide side up and down). The mouth sits on the board's front face; the horn and driver are behind it.
const HORNS = (window.HORN_LIB || []).slice(),
  HORNMAP = new Map(HORNS.map((h) => [h.k, h]));
const isCD = (s) => !!(s && s.type === 'cd');
/** the horn a placed driver fires through (null: not a compression driver, or no horn) */
function hornFor(d) {
  if (!d) return null;
  const s = specOf(d.key);
  if (!isCD(s) || d.horn === 'none') return null;
  return (
    HORNMAP.get(s.horn) || HORNMAP.get(d.horn) || HORNS.find((h) => h.throat === (s.Exit || 25)) || HORNS[0] || null
  ); // a pairing's own horn; a bare driver (older designs): the one picked for it, else one that fits
}
/** the library's pairings of a compression driver with a horn: every one with the same driver */
const combosOf = (s) => LIB.filter((q) => isCD(q) && q.horn && q.base && q.base === (s.base || s.k));

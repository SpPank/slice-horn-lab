/* Slice Horn Lab — editor + charts. Depends on HornCore, HornGeom, DRIVER_LIB. */
(function () {
  'use strict';
  const HC = window.HornCore, HG = window.HornGeom;
  const $ = (id) => document.getElementById(id);
  const cv = $('cv'), ctx = cv.getContext('2d');
  const chartCv = $('chart'), cctx = chartCv.getContext('2d');
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const hyp = Math.hypot;
  // ---- copies: a cabinet repeated side by side across its width (3-D X), centred on its own middle plane
  function copiesOf(d) { return Math.max(1, Math.min(16, Math.round((d && d.copies) || 1))); }
  /** centre-to-centre spacing: the cabinet's outside width plus the gap between neighbours */
  function copyPitch(d) { return ((d && d.W) || 500) + 2 * ((d && d.t) || 18) + Math.max(0, (d && d.copyGap) || 0); }
  /** the width a cabinet's row of copies takes up */
  function groupW(d) { return (copiesOf(d) - 1) * copyPitch(d) + ((d && d.W) || 500) + 2 * ((d && d.t) || 18); }
  /** a cabinet's sideways position from the room's centre (+ toward the right-hand wall facing the speakers from the mic),
   *  kept clear of the side walls when they're on */
  function cabZ(d) {
    const o = (d && d.off) || 0;
    if (typeof room === 'undefined' || !room || !room.sides) return o;
    const [lo, hi] = cabZRange(d, room.Wr); return Math.max(lo, Math.min(hi, o));
  }
  /** the original stays where it is; the other copies follow it toward + (the right-hand wall as you face the speakers from the mic) */
  /** a cabinet's rotation: pivot = its box centre in the side view; tilt + raises the front (the side facing the mic),
   *  turn + swings the front toward the right-hand wall (as you face the speakers from the mic). th: in-plane angle
   *  (CCW in the side view), ph: angle in the plan (x, z) plane. */
  /** a copy's pan (degrees): its own entry, else the old single turn */
  function panOf(d, k) { const p = d && d.pans && d.pans[k]; return p != null && isFinite(p) ? +p : +((d && d.turn) || 0); }
  function cabRot(d, k = 0) {
    const tilt = +((d && d.tilt) || 0), turn = panOf(d, k); if (!tilt && !turn) return null;
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const p of (d && d.panels) || []) { x0 = Math.min(x0, p.x1, p.x2); x1 = Math.max(x1, p.x1, p.x2); y0 = Math.min(y0, p.y1, p.y2); y1 = Math.max(y1, p.y1, p.y2); }
    if (!isFinite(x0)) return null;
    const px = (x0 + x1) / 2, py = (y0 + y1) / 2, mc = typeof proj !== 'undefined' && proj.mic, fdir = mc && isFinite(mc.x) ? (mc.x < px ? -1 : 1) : -1;
    const th = tilt * Math.PI / 180 * (fdir > 0 ? 1 : -1), ph = fdir * turn * Math.PI / 180;
    return { px, py, ct: Math.cos(th), st: Math.sin(th), cp: Math.cos(ph), sp: Math.sin(ph) };
  }
  /** undo rotPt: a room point (z: sideways from the copy's centre) back into the cabinet's own upright frame */
  function unrotPt(R, X, Y, Z = 0) {
    const dX = X - R.px, x1 = dX * R.cp + Z * R.sp, z = -dX * R.sp + Z * R.cp, y1 = Y - R.py;
    return { x: R.px + x1 * R.ct + y1 * R.st, y: R.py - x1 * R.st + y1 * R.ct, z };
  }
  /** rotate a side-view point (and its sideways offset z) of a cabinet: {x, y, z} */
  function rotPt(R, x, y, z = 0) {
    const dx = x - R.px, dy = y - R.py, x1 = dx * R.ct - dy * R.st, y1 = dx * R.st + dy * R.ct;
    return { x: R.px + x1 * R.cp - z * R.sp, y: R.py + y1, z: x1 * R.sp + z * R.cp };
  }
  function copyOffsets(d) { const n = copiesOf(d), p = copyPitch(d); return Array.from({ length: n }, (_, k) => k * p); }
  /** copy offsets in 3-D across-width terms (the room's + side maps to +X or -X depending on which side the mic is) */
  function copyOffsets3(d) { const sd = (typeof room !== 'undefined' && room && room.side) || 1; return copyOffsets(d).map((o) => o * sd); }
  /** the range a cabinet's own spot can take so its whole row of copies stays between the side walls */
  function cabZRange(d, Wr) { const half = ((d && d.W) || 500) / 2 + ((d && d.t) || 18), tail = (copiesOf(d) - 1) * copyPitch(d), lo = -Wr / 2 + half, hi = Wr / 2 - half - tail; return hi >= lo ? [lo, hi] : [lo, lo]; }
  const LS = { get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }, set(k, v) { try { localStorage.setItem(k, v); } catch (e) { } } };

  // ---------------------------------------------------------------- controls (Rhino-style or Classic) + viewport layout
  // Kept per browser, not in the design file: how the mouse and keys behave, which viewports show, the modelling aids.
  // The Rhino-style command line is offered only when the app runs on this computer (opened from disk, or served on
  // localhost); the public page keeps the classic controls. localStorage shl.rhino = 'off' hides it locally too, to
  // see exactly what the public page shows.
  const RH_OK = (location.protocol === 'file:' || /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname)) && LS.get('shl.rhino') !== 'off';
  const UI = Object.assign({ controls: 'classic', layout: null, prev: null, max3d: 'persp', ortho: false, gsnap: true, osnap: true, mode3d: 'shaded', sides: 'ghost' },
    (!LS.get('shl.ui') && window.DEFAULT_PROJECT && window.DEFAULT_PROJECT.ui && window.DEFAULT_PROJECT.ui.view) || {},   // a first visit: the shipped project's views
    (() => { try { return JSON.parse(LS.get('shl.ui') || '{}'); } catch (e) { return {}; } })());
  if (!RH_OK) UI.controls = 'classic';
  const RH = () => RH_OK && UI.controls === 'rhino';
  const saveUI = () => LS.set('shl.ui', JSON.stringify(UI));
  const mods = { shift: false, ctrl: false, alt: false };   // modifier keys right now (Shift flips Ortho in Rhino mode)
  for (const ev of ['keydown', 'keyup', 'pointerdown', 'pointermove']) window.addEventListener(ev, (e) => { mods.shift = !!e.shiftKey; mods.ctrl = !!(e.ctrlKey || e.metaKey); mods.alt = !!e.altKey; }, true);
  const rh = { dist: null, ang: null };                     // typed constraints for the next point: a distance, an angle
  let cmd = null, lastCmd = null;                           // the running command, and the one Enter repeats
  const orthoKey = (e) => (RH() ? UI.ortho !== !!e.shiftKey : !!e.shiftKey);   // constrain a drag to one axis?
  const looseKey = (e) => (RH() ? !!e.altKey : !!e.shiftKey);                 // drag one board end without the ends joined to it?

  // ---------------------------------------------------------------- driver library
  const LIB = (window.DRIVER_LIB || []).slice();
  const LIBMAP = new Map(LIB.map((d) => [d.k, d]));
  function specOf(key) { return (design.custom && design.custom[key]) || LIBMAP.get(key) || null; }
  const hrCache = new Map();
  function hrOf(key) {
    const s = specOf(key); if (!s) return null;
    const sig = JSON.stringify(s);
    if (hrCache.has(sig)) return hrCache.get(sig);
    let hr = null;
    try { hr = HC.tsToDriver(s); if (!isFinite(hr.Bl) || !isFinite(hr.Cms) || hr.Mmd <= 0) hr = null; } catch (e) { hr = null; }
    if (hr) { hr.Pe = s.Pe || 0; hr.Xmax = s.Xmax || 0; }
    hrCache.set(sig, hr); return hr;
  }
  /** Cabinet width (the extrusion, into the screen) allowed by the biggest driver: at least its frame + 2", at most 2 x its
   *  frame, and a new design starts at frame + 3". (Minimum: frame + 1".) */
  const IN = 25.4;
  function widthRange(d) {
    d = d || design;
    const keys = (d.drivers || []).map((q) => q.key).concat(d.driverKey ? [d.driverKey] : []);
    const hs = (d.drivers || []).map((q) => { const keep = design; try { design = d; const h = hornFor(q); return h ? (q.hrot ? h.flangeH : h.flangeW) : 0; } finally { design = keep; } });   // a horn's flange across the width
    const dia = Math.max(0, ...keys.map((k) => driverDims(k).outer).filter(isFinite), ...hs) || 460;
    return { dia, min: Math.round(dia + 1 * IN), def: Math.round(dia + 3 * IN), max: Math.round(2 * dia) };
  }
  function clampWidth(note) {
    const r = widthRange(), w0 = design.W;
    design.W = Math.min(r.max, Math.max(r.min, design.W));
    if (note && design.W !== w0) flash(`Cabinet width set to ${toU(design.W)} ${snapMode().unit}: it has to stay between the driver + 1" and 2 x the driver.`);
  }
  function driverDims(key) {
    const s = specOf(key) || {}; const d = s.dims || {};
    const Dc = 2 * Math.sqrt((s.Sd || 855) / Math.PI) * 10; // effective cone dia mm
    const outer = d.outer_dia || Dc * 1.2;
    return {
      outer, cutout: d.cutout_dia || outer * 0.9, depth: d.depth_total || outer * 0.47,
      mag: d.magnet_dia || outer * 0.55, magDepth: d.magnet_depth || outer * 0.15, flange: d.flange_thickness || 10, cone: Dc,
      measured: !!(s.dims && s.dims.outer_dia),
    };
  }
  const label = (s) => s ? `${s.b} ${s.m}` : '—';
  // ---------------------------------------------------------------- horns (data/horns.json), for compression drivers
  // A compression driver (spec.type 'cd') screws onto a horn: d.horn is its key ('none': the bare exit), d.hrot turns it
  // 90 degrees (wide side up and down). The mouth sits on the board's front face; the horn and driver are behind it.
  const HORNS = (window.HORN_LIB || []).slice(), HORNMAP = new Map(HORNS.map((h) => [h.k, h]));
  const isCD = (s) => !!(s && s.type === 'cd');
  /** the horn a placed driver fires through (null: not a compression driver, or no horn) */
  function hornFor(d) {
    if (!d) return null; const s = specOf(d.key); if (!isCD(s) || d.horn === 'none') return null;
    return HORNMAP.get(s.horn) || HORNMAP.get(d.horn) || HORNS.find((h) => h.throat === (s.Exit || 25)) || HORNS[0] || null;   // a pairing's own horn; a bare driver (older designs): the one picked for it, else one that fits
  }
  /** the library's pairings of a compression driver with a horn: every one with the same driver */
  const combosOf = (s) => LIB.filter((q) => isCD(q) && q.horn && q.base && q.base === (s.base || s.k));

  // ---------------------------------------------------------------- design + history
  const DEFAULT_DRIVER = LIBMAP.has('WinISD:B&C 15BG100') ? 'WinISD:B&C 15BG100' : (LIB[0] && LIB[0].k);
  let design;
  const undo = [], redo = [];
  function snapshot() { return JSON.stringify(design); }
  // ---- a project holds several cabinets (a sub and a top, say), each a full design with its own width, drivers and DSP.
  // `design` is always the one on screen; the others wait in proj.cabs. Each keeps its own undo history.
  const proj = { cabs: [], active: 0, hist: [], stack: true, mic: { auto: true, on: true, floor: true, wall: true, gap: 0, ceil: true, ceilH: 3657.6, sides: true, roomW: 4876.8, z: 0, mat: { floor: 'hardwood', ceil: 'sheetrock', wall: 'sheetrock', sides: 'sheetrock' }, panels: [] } };
  let scrub = null;   // a number being dragged (TouchDesigner style); commit() keeps a whole drag as one undo step
  function commit() { if (scrub) { if (scrub.committed) return; scrub.committed = true; } undo.push(snapshot()); if (undo.length > 120) undo.shift(); redo.length = 0; }
  function doUndo() { if (!undo.length) return; if (cmd) endCmd(); redo.push(snapshot()); design = JSON.parse(undo.pop()); sel = []; changed(); renderSnap(); }
  function doRedo() { if (!redo.length) return; if (cmd) endCmd(); undo.push(snapshot()); design = JSON.parse(redo.pop()); sel = []; changed(); renderSnap(); }
  const nid = () => (design.seq = (design.seq || 0) + 1);
  // ---------------------------------------------------------------- curved boards (bent-ply arcs)
  // design.arcs = [{ id, a, m, b }]: a and b are the ends of the board's centre-line, m a point it passes through.
  // Each arc is turned into short straight segments (design.panels with p.arc = arc id), about one every 7.5 degrees,
  // so the air paths, chambers, collisions and the simulation treat it like any other board.
  function circle3(a, m, b) {
    const d = 2 * (a.x * (m.y - b.y) + m.x * (b.y - a.y) + b.x * (a.y - m.y));
    if (Math.abs(d) < 1e-6) return null;
    const a2 = a.x * a.x + a.y * a.y, m2 = m.x * m.x + m.y * m.y, b2 = b.x * b.x + b.y * b.y;
    const x = (a2 * (m.y - b.y) + m2 * (b.y - a.y) + b2 * (a.y - m.y)) / d, y = (a2 * (b.x - m.x) + m2 * (a.x - b.x) + b2 * (m.x - a.x)) / d;
    const r = Math.hypot(a.x - x, a.y - y);
    return r > 1e5 ? null : { x, y, r };
  }
  function arcGeom(arc) {
    const c = circle3(arc.a, arc.m, arc.b);
    if (!c) return { c: null, t0: 0, sweep: 0, len: Math.hypot(arc.b.x - arc.a.x, arc.b.y - arc.a.y) };
    const norm = (v) => { while (v <= -Math.PI) v += 2 * Math.PI; while (v > Math.PI) v -= 2 * Math.PI; return v; };
    const t0 = Math.atan2(arc.a.y - c.y, arc.a.x - c.x);
    let sw = norm(Math.atan2(arc.b.y - c.y, arc.b.x - c.x) - t0); const sm = norm(Math.atan2(arc.m.y - c.y, arc.m.x - c.x) - t0);
    if (!(Math.sign(sm) === Math.sign(sw) && Math.abs(sm) < Math.abs(sw))) sw = sw > 0 ? sw - 2 * Math.PI : sw + 2 * Math.PI;   // the way round that passes m
    return { c, t0, sweep: sw, len: Math.abs(sw) * c.r };
  }
  function arcPts(arc) {
    const g = arcGeom(arc);
    if (!g.c) return [{ ...arc.a }, { ...arc.b }];
    const n = Math.max(2, Math.min(48, Math.ceil(Math.abs(g.sweep) / (7.5 * Math.PI / 180))));
    const out = [];
    for (let i = 0; i <= n; i++) { const t = g.t0 + g.sweep * i / n; out.push({ x: g.c.x + g.c.r * Math.cos(t), y: g.c.y + g.c.r * Math.sin(t) }); }
    out[0] = { ...arc.a }; out[n] = { ...arc.b };
    return out;
  }
  /** the point halfway round an arc (where its bend handle sits) */
  function arcMid(arc) { const g = arcGeom(arc); if (!g.c) return { x: (arc.a.x + arc.b.x) / 2, y: (arc.a.y + arc.b.y) / 2 }; const t = g.t0 + g.sweep / 2; return { x: g.c.x + g.c.r * Math.cos(t), y: g.c.y + g.c.r * Math.sin(t) }; }
  const rr2 = (v) => Math.round(v * 100) / 100;
  function syncArcsIn(d) {
    const arcs = d.arcs || [], live = new Set(arcs.map((a) => a.id));
    if (d.panels.some((q) => q.arc && !live.has(q.arc))) d.panels = d.panels.filter((q) => !q.arc || live.has(q.arc));
    for (const arc of arcs) {
      const pts = arcPts(arc);
      let segs = d.panels.filter((q) => q.arc === arc.id).sort((u, v) => u.seg - v.seg);
      if (segs.length !== pts.length - 1) {
        d.panels = d.panels.filter((q) => q.arc !== arc.id); segs = [];
        for (let i = 0; i < pts.length - 1; i++) { const q = { id: (d.seq = (d.seq || 0) + 1), arc: arc.id, seg: i }; segs.push(q); d.panels.push(q); }
      }
      segs.forEach((q, i) => { q.x1 = rr2(pts[i].x); q.y1 = rr2(pts[i].y); q.x2 = rr2(pts[i + 1].x); q.y2 = rr2(pts[i + 1].y); q.t = arc.t || undefined; q.role = arc.role || undefined; });
    }
  }
  const ARC = (d, ax, ay, mx, my, bx, by) => { (d.arcs = d.arcs || []).push({ id: ++d.seq, a: { x: ax, y: ay }, m: { x: mx, y: my }, b: { x: bx, y: by } }); };
  function nextPathName() { const used = new Set(design.paths.map((p) => p.name)); for (let i = 0; i < 26; i++) { const n = String.fromCharCode(65 + i); if (!used.has(n)) return n; } return 'P' + nid(); }

  // ---------------------------------------------------------------- presets
  function baseDesign(name) {
    return { name, W: 500, t: 18, snap: 'in01', showLabels: true, material: 'birch', space: 1, eg: 2.83, ref1W: true, losses: false, QL: 7,
      xover: { on: true, lp: 100, hp: 0 }, panels: [], arcs: [], boundaries: [], paths: [], drivers: [], custom: {}, seq: 0, driverKey: DEFAULT_DRIVER, autoCenter: true, autoPaths: true, autoMute: [] };
  }
  function P(d, x1, y1, x2, y2) { d.panels.push({ id: ++d.seq, x1, y1, x2, y2 }); }
  function shell(d, x0, y0, x1, y1, opts = {}) { // inner rectangle, panels outside it
    const t = d.t, h = t / 2;
    if (!opts.noBottom) P(d, x0 - t, y0 - h, x1 + t, y0 - h);
    if (!opts.noTop) P(d, x0 - t, y1 + h, x1 + t, y1 + h);
    if (!opts.noLeft) P(d, x0 - h, y0, x0 - h, y1);
    if (!opts.noRight) P(d, x1 + h, y0, x1 + h, y1);
  }
  const DEF = window.DEFAULT_PROJECT || null;   // the shipped starting project (data/default_design.json)
  /** Turn a design so its horn mouth / port faces left (x = min): mirror it if the mouth is on the right, rotate it a
   *  quarter turn if the mouth is on the top or bottom. Boards, drivers (position, facing, mount side) and hand-drawn paths
   *  all move together; automatic paths are re-found afterwards. */
  function faceLeft(d) {
    if (!d.panels.length) return;
    let ends;
    try { ends = HG.autoPaths(d).map((a) => a.pts[a.pts.length - 1]).filter(Boolean); } catch (e) { return; }
    if (!ends.length) return;
    const xs = d.panels.flatMap((p) => [p.x1, p.x2]), ys = d.panels.flatMap((p) => [p.y1, p.y2]);
    const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
    const vote = { left: 0, right: 0, bottom: 0, top: 0 };
    for (const e of ends) { const dist = { left: e.x - x0, right: x1 - e.x, bottom: e.y - y0, top: y1 - e.y }; vote[Object.keys(dist).sort((a, b) => dist[a] - dist[b])[0]]++; }
    const side = Object.keys(vote).sort((a, b) => vote[b] - vote[a])[0];
    if (side === 'left') return;
    let T, N, flip = false;
    if (side === 'right') { T = (x, y) => [x0 + x1 - x, y]; N = (nx, ny) => [-nx, ny]; flip = true; }
    else if (side === 'top') { T = (x, y) => [x0 + (y1 - y), y0 + (x - x0)]; N = (nx, ny) => [-ny, nx]; }      // quarter turn anticlockwise
    else { T = (x, y) => [x0 + (y - y0), y0 + (x1 - x)]; N = (nx, ny) => [ny, -nx]; }                         // quarter turn clockwise
    for (const p of d.panels) { [p.x1, p.y1] = T(p.x1, p.y1); [p.x2, p.y2] = T(p.x2, p.y2); }
    for (const q of d.drivers) { [q.x, q.y] = T(q.x, q.y); [q.nx, q.ny] = N(q.nx, q.ny); if (q.mount && flip) q.mount.side = -q.mount.side; }
    for (const q of d.paths || []) { q.pts = q.pts.map((v) => { const [x, y] = T(v.x, v.y); return { x, y }; }); if (q.opening) { const [x, y] = T(q.opening.x, q.opening.y); q.opening = { x, y }; } }
    (d.boundaries || []).forEach((b) => { [b.x1, b.y1] = T(b.x1, b.y1); [b.x2, b.y2] = T(b.x2, b.y2); });
    (d.arcs || []).forEach((g) => { for (const k of ['a', 'm', 'b']) { const [x, y] = T(g[k].x, g[k].y); g[k] = { x, y }; } });
  }
  /** Mogale Super Scooper (18" and 21"): every board is worked out from the drawing's own dimensions (g, in mm, y up from the
   *  outside bottom), as centre-lines that end where the joints are, and each joint is set the way Mogale cuts it. */
  function buildScooper(d, g, key) {
    const t = 18, h = 9, D = g.D, H = g.H, rad = Math.PI / 180;
    const U = (ax, ay, bx, by) => { const L = Math.hypot(bx - ax, by - ay); return { x: ax, y: ay, ux: (bx - ax) / L, uy: (by - ay) / L }; };   // line from a toward b
    const off = (l, k) => ({ ...l, x: l.x - l.uy * k, y: l.y + l.ux * k });                                                                    // moved k to the left of its direction
    const X = (a, b) => { const den = a.ux * b.uy - a.uy * b.ux, k = ((b.x - a.x) * b.uy - (b.y - a.y) * b.ux) / den; return [a.x + a.ux * k, a.y + a.uy * k]; };
    const vert = (x) => ({ x, y: 0, ux: 0, uy: 1 }), horiz = (y) => ({ x: 0, y, ux: 1, uy: 0 }), r1 = (v) => Math.round(v * 10) / 10;
    const B = (a, b) => { d.panels.push({ id: ++d.seq, x1: r1(a[0]), y1: r1(a[1]), x2: r1(b[0]), y2: r1(b[1]) }); return d.seq; };
    d.W = g.W; d.panels = []; d.arcs = []; d.seq = 0; d.joints = {};
    B([0, H - h], [D, H - h]); B([0, h], [D, h]); B([D - h, H - t], [D - h, t]);                 // top, bottom, back
    // the V under the chamber: its lower faces meet at the vertex (g.vx, g.vy)
    const vlLow = U(g.rec, g.baffleBot, g.vx, g.vy), vrLow = U(g.vx, g.vy, g.cx, g.cy), vlC = off(vlLow, h), vrC = off(vrLow, h), vrUp = off(vrLow, t);
    const Jb = X(vlC, vert(g.rec + h)), Jv = X(vlC, vrC);
    // the wedge: outer faces from its top corners; the right board's outer face runs on down the end of the V
    const wrOut = U(g.wrx, g.wry, g.cx, g.cy), wrC = off(wrOut, -h), wrIn = off(wrOut, -t);
    const a = g.wlLean * rad, wlOut = { x: g.wlx, y: g.wly, ux: -Math.sin(a), uy: -Math.cos(a) }, wlC = off(wlOut, h), wlIn = off(wlOut, t);
    const Jw = X(vrC, wrC), topPl = U(g.wlx, g.wly, g.wrx, g.wry), capC = off(topPl, -h);
    const baffle = B([g.rec + h, H - t], Jb), vl = B(Jb, Jv), vr = B(Jv, Jw);                    // baffle (set back g.rec), V left, V right
    // chamber wall and the two-piece hook at its foot
    const wall = B([g.wall + h, H - t], [g.wall + h, g.wallBot]);
    const tip = g.tip || X(U(g.wall, g.hookTop, g.wall - 1, g.hookTop - Math.tan(g.hook1 * rad)), U(g.wall, g.wallBot, g.wall - 1, g.wallBot + Math.tan(g.hook2 * rad)));
    const h1C = off(U(g.wall, g.hookTop, tip[0], tip[1]), h), h2C = off(U(g.wall, g.wallBot, tip[0], tip[1]), -h), Jh = X(h1C, h2C);
    const hook1 = B(X(h1C, vert(g.wall)), Jh), hook2 = B(Jh, X(h2C, vert(g.wall)));
    // 45 deg corner deflectors: the long face looks into the horn
    const cl = off(U(g.wall + t, g.clY, g.clX, H - t), h), cr = off(U(g.crX, H - t, D - t, g.crY), h);
    B(X(cl, vert(g.wall + t)), X(cl, horiz(H - t))); B(X(cr, horiz(H - t)), X(cr, vert(D - t)));
    // wedge boards (the right one first, so its foot pairs with the end of the V), then the cap that fits between their tops
    const wr = B(X(wrC, topPl), Jw), wl = B([g.wlx + h * Math.cos(a), g.wly - h * Math.sin(a)], X(wlC, vrUp)), cap = B(X(capC, wlIn), X(capC, wrIn));
    // the scoop: inner radius g.rIn about (g.acx, g.acy), from the back panel round to the floor
    const R = g.rIn + h, ax = D - t, ay = g.acy - Math.sqrt(R * R - (ax - g.acx) ** 2), bx = g.acx + Math.sqrt(R * R - (g.acy - t) ** 2);
    const tm = (Math.atan2(ay - g.acy, ax - g.acx) + Math.atan2(t - g.acy, bx - g.acx)) / 2;
    ARC(d, r1(ax), r1(ay), r1(g.acx + R * Math.cos(tm)), r1(g.acy + R * Math.sin(tm)), r1(bx), t);
    // joints, as on the mitre-angle sheet
    const J = (ia, ib, type) => { const j = HG.computeJoints(d).find((q) => !q.tee && ((q.a.id === ia && q.b.id === ib) || (q.a.id === ib && q.b.id === ia))); if (j) d.joints[j.key] = type; };
    J(baffle, vl, 'miter');                 // baffle foot on the V (41 / 19 deg)
    J(vl, vr, 'through:' + vl);             // left V board runs through, right one butts under it (38 / 38 deg)
    J(vr, wr, 'through:' + vr);             // wedge sits on the V (36 deg); the V's end follows the wedge's outer face (36 deg)
    J(hook1, hook2, 'miter');               // hook tip
    J(hook2, wall, 'butt:' + wall);         // hook closes onto the wall's foot; the wall stays square
    J(cap, wl, 'butt:' + wl); J(cap, wr, 'butt:' + wr);   // cap fits between the wedge boards
    d.driverKey = key;
    d.drivers.push({ id: ++d.seq, x: g.rec + h, y: g.drvY, nx: -1, ny: 0, key, n: 1, wiring: 'parallel' });
  }
  function makePreset(kind) {
    if (kind === 'default' && DEF) return Object.assign(baseDesign(DEF.design.name), JSON.parse(JSON.stringify(DEF.design)));
    const key = design ? design.driverKey : DEFAULT_DRIVER;
    const d = baseDesign({ th18sbm: '18in Tapped Horn (Speaker Box Maker)', h1850: '1850 Folded Horn (Rog Mogale)', skram: 'SKRAM 21in (Josh Ricci)', skhorn: 'Skhorn 2x21in (Josh Ricci)', bc118: 'BC118 (All_1)', scooper: 'Super Scooper 18in (Rog Mogale)', scooper21: 'Super Scooper 21in (Rog Mogale)', gsub: 'G Sub 2x18in (Rog Mogale)', h186: '186 Horn (Rog Mogale)', hd15: 'HD 15 Horn (Rog Mogale)', s12bp: 'S12BP (B&C Speakers)', s21hl: 'S21HL (B&C Speakers)', s218bp: 'S218BP (B&C Speakers)', x1: 'X1 (Rog Mogale)', th: 'Tapped horn', flh: 'Front-loaded horn', vented: 'Vented box', sealed: 'Sealed box', cdhorn: 'Horn + compression driver', blank: 'Untitled' }[kind]);
    d.driverKey = key; if (design) { d.snap = design.snap; d.labelsAlways = design.labelsAlways; d.mirror = design.mirror; }
    if (design && design.custom && design.custom[key]) d.custom[key] = JSON.parse(JSON.stringify(design.custom[key]));   // a design-local driver travels with it
    else if (!specOf(key) && key !== DEFAULT_DRIVER) d.driverKey = DEFAULT_DRIVER;
    const t = d.t, h = t / 2;
    const drv = (x, y, nx, ny) => d.drivers.push({ id: ++d.seq, x, y, nx, ny, key: d.driverKey, n: 1, wiring: 'parallel' });
    if (kind === 'sealed') {
      d.W = 420; shell(d, 0, 0, 420, 520); drv(420 + h, 260, 1, 0);
    } else if (kind === 'cdhorn') {   // a 1" compression driver on its horn, in a small box (its back is sealed, so the box is just a mount)
      const k = LIBMAP.has('CD:Selenium D220Ti + Selenium HC23-25') ? 'CD:Selenium D220Ti + Selenium HC23-25' : (LIB.find((q) => isCD(q) && q.horn) || {}).k;   // a driver + horn pairing
      if (k) d.driverKey = k;
      d.W = 330; shell(d, 0, 0, 240, 170); drv(240 + h, 85, 1, 0);
      d.xover = { on: true, hp: 1500, lp: 0 };   // its DSP starts as a 1.5 kHz high-pass (the driver's lowest crossover), no low-pass
    } else if (kind === 'vented') {
      d.W = 460; d.panels = [];
      P(d, -t, -h, 520 + t, -h); P(d, -t, 640 + h, 520 + t, 640 + h); P(d, -h, 0, -h, 640); P(d, 520 + h, 60, 520 + h, 640);
      P(d, 170, 60 + h, 520, 60 + h); // slot-port shelf
      d.paths.push({ id: ++d.seq, name: 'A', pts: [{ x: 170, y: 30 }, { x: 520 + t, y: 30 }], loss: 1 });
      drv(520 + h, 380, 1, 0);
    } else if (kind === 'sealed' || kind === 'blank') {
      // nothing
    } else if (kind === 'th') {
      // 3-leg tapped horn, internal 1150 high x 640 deep, W 500
      d.W = 500; const H = 1150, D = 640;
      P(d, -t, -h, D + t, -h);                 // floor
      P(d, -t, H + h, 400, H + h);             // top (legs 1-2 only, leg 3 opens up)
      P(d, -h, 0, -h, H);                      // back wall
      P(d, D + h, 0, D + h, H + t);            // front wall
      P(d, 95, 0, 165, H - 190);               // divider 1 (tapered)
      P(d, 400 - h, H + t, 360, 230);          // divider 2 from top down
      d.paths.push({ id: ++d.seq, name: 'A', pts: [{ x: 45, y: 25 }, { x: 70, y: H - 95 }, { x: 250, y: H - 95 }, { x: 250, y: 115 }, { x: 510, y: 115 }, { x: 520, y: H + t + 4 }], loss: 1 });
      // driver on divider 1, front into leg 1 near the throat, rear into leg 2
      const ux = (165 - 95), uy = H - 190, L = hyp(ux, uy), u = 330 / L;
      drv(95 + ux * u, uy * u, -uy / L, ux / L);
    } else if (kind === 'flh') {
      d.W = 520; const t2 = t;
      // rear chamber (left), baffle at x=300, throat chamber, horn flaring to the right
      P(d, -t2, -h, 300, -h); P(d, -t2, 600 + h, 300, 600 + h); P(d, -h, 0, -h, 600);
      P(d, 300 + h, -t2, 300 + h, 600 + t2);   // baffle
      P(d, 300 + t2, 0, 440, 255 - h);         // compression chamber lower wall (from the box corner: clears any 18" frame)
      P(d, 300 + t2, 600, 440, 345 + h);       // compression chamber upper wall
      P(d, 440, 255 - h, 1400, 40);            // horn lower wall
      P(d, 440, 345 + h, 1400, 560);           // horn upper wall
      d.paths.push({ id: ++d.seq, name: 'A', pts: [{ x: 440, y: 300 }, { x: 1405, y: 300 }], loss: 1 });
      drv(300 + h, 300, 1, 0);
    } else if (kind === 'h1850' || kind === 'h186') {
      // 1850 folded horn — design by Rog Mogale (speakerplans.com, 2002; plans allow building up to 4 cabs for personal use).
      // Traced from the published side view: 750 deep x 956 high, 18 mm boards, 600 internal width. Open braces omitted.
      d.W = 600; d.panels = []; d.seq = 0;
      P(d, 0, 947, 750, 947); P(d, 0, 9, 750, 9); P(d, 741, 938, 741, 18); P(d, 9, 938, 9, 496);   // top, bottom, back, front (to 460 from top)
      P(d, 20, 938, 40, 806); P(d, 40, 806, 190, 496);                                             // front diagonal horn wall
      P(d, 190, 846, 732, 906);                                                                   // baffle
      P(d, 190, 846, 340, 616); P(d, 340, 616, 732, 654);                                         // inner diagonal, rear-chamber floor
      P(d, 340, 616, 567, 536); P(d, 567, 536, 732, 378);                                         // second fold wall
      P(d, 190, 496, 470, 295); P(d, 732, 150, 660, 18);                                          // lower fold wall, corner deflector
      const bl = Math.hypot(542, 60);
      const k1850 = kind === 'h186' ? (['WinISD:Precision Devices PD.186'].find((k) => LIBMAP.has(k)) || key) : (LIBMAP.has('WinISD:PrecisionDevices PD.1850') ? 'WinISD:PrecisionDevices PD.1850' : key);   // the 186 Horn is the same cabinet for a PD 186
      d.driverKey = k1850;
      d.drivers.push({ id: ++d.seq, x: 455, y: 875.3, nx: -60 / bl, ny: 542 / bl, key: k1850, n: 1, wiring: 'parallel' });
    }
    if (kind === 'th18sbm') {
      // 18" tapped horn — design by Speaker Box Maker (YouTube), traced from the published SketchUp views.
      // 724 deep x 1016 high, 18 mm boards, 535 internal width. Braces parallel to the sides are omitted.
      d.W = 535; d.panels = []; d.seq = 0;
      P(d, 0, 1007, 724, 1007); P(d, 0, 9, 560, 9); P(d, 715, 998, 715, 164); P(d, 560, 9, 715, 164);   // top, bottom, back, 159 chamfer
      P(d, 9, 998, 9, 520);                                                                            // front, down to the driver baffle
      P(d, 131.6, 629, 148, 869); P(d, 304, 998, 304, 702); P(d, 480, 330, 500, 811);                  // fold boards
      P(d, 131.6, 629, 482, 392);                                                                      // throat roof (406 mm board)
      P(d, 18, 517, 480, 330);                                                                         // driver baffle
      P(d, 598, 998, 706, 890);                                                                        // top-back corner board
      const k18 = ['PE:B&C 18DS115 [sheet]', 'PE:B&C 18DS115', 'WinISD:B&C 18SW115-4'].find((k) => LIBMAP.has(k)) || key;
      d.driverKey = k18;
      d.drivers.push({ id: ++d.seq, x: 234, y: 429.6, nx: 0.375, ny: 0.927, key: k18, n: 1, wiring: 'parallel' });
    }
    if (kind === 'skram') {
      // SKRAM 21" sub — design by Josh Ricci (ZOD Audio), plans shared via TinkerandParty. From the published
      // "Basic panel layout" sheet and the 3-D STEP model, sliced at mid-width. 812.8 deep x 914.4 high x 609.6 wide,
      // 18 mm panels, 573.6 internal width. Front (mouth + vents) on the left. Windowed braces, hatch braces and the
      // 3 vent dividers (they only split the vent width) are omitted.
      d.W = 573.6; d.panels = []; d.seq = 0;
      P(d, 0, 905.4, 812.8, 905.4); P(d, 0, 9, 812.8, 9);            // top, bottom
      P(d, 803.8, 896.4, 803.8, 18);                                   // back (hatch side)
      P(d, 9, 896.4, 9, 354.4);                                        // front panel above the mouth
      P(d, 0, 162, 659.8, 162);                                        // vent panel H: 135 mm vents underneath, open at both ends
      P(d, 285.8, 171, 285.8, 791);                                    // driver baffle G
      P(d, 18, 782, 276.8, 782);                                       // turn cap K (closes the front chamber's top)
      P(d, 204.5, 171, 152.9, 652);                                    // 6° turn panel F
      const k21 = ['PE:B&C 21DS115 [sheet]', 'PE:B&C 21DS115 8Ω', 'PE:B&C 21DS115 4Ω', 'PE:B&C 21SW152'].find((k) => LIBMAP.has(k)) || key;
      d.driverKey = k21;
      d.drivers.push({ id: ++d.seq, x: 285.8, y: 450, nx: -1, ny: 0, key: k21, n: 1, wiring: 'parallel', mountStyle: 'rear' });
    }
    if (kind === 'skhorn') {
      // Skhorn 2x21" sub — design by Josh Ricci (ZOD Audio), plans hosted by JW Sound with his permission. Sliced from the
      // published 3-D STEP model. 812.8 deep x 1371.6 high x 609.6 wide, 18 mm panels (12 mm port boards), 573.6 internal
      // width. Two mirrored halves: the opposed drivers fire into a shared wedge throat that turns out to a horn mouth at
      // each end of the front; each rear chamber is vented by a 3" slot along the end panel (three vents per side in the
      // real cab: the vent braces only split the width). Windowed braces and hatch braces are omitted.
      d.W = 573.6; d.panels = []; d.seq = 0;
      P(d, 0, 9, 794.8, 9); P(d, 0, 1364.6, 794.8, 1364.6);          // bottom, top (end panels)
      P(d, 804.8, 0, 804.8, 1373.6);                                     // back (hatch side)
      P(d, 9, 282.1, 9, 1105.8);                                         // front panel between the two horn mouths
      P(d, 0, 101.3, 557, 101.3); P(d, 0, 1272.4, 557, 1272.4);          // port boards (12 mm): 3" vents along the end panels
      d.panels[d.panels.length - 1].t = 12; d.panels[d.panels.length - 2].t = 12;
      P(d, 199.8, 101.3, 150.3, 567.9); P(d, 199.8, 1272.4, 150.8, 810.2);   // rear-chamber walls / horn path inner walls
      P(d, 150.3, 567.9, 795.8, 631.8); P(d, 150.8, 810.2, 795.8, 737.8);    // driver baffles G (the wedge throat between them)
      const k21 = ['PE:B&C 21DS115 [sheet]', 'PE:B&C 21DS115 8Ω', 'PE:B&C 21DS115 4Ω', 'PE:B&C 21SW152'].find((k) => LIBMAP.has(k)) || key;
      d.driverKey = k21;
      d.drivers.push({ id: ++d.seq, x: 473, y: 599.9, nx: -0.0985, ny: 0.9951, key: k21, n: 1, wiring: 'parallel' });
      d.drivers.push({ id: ++d.seq, x: 473.3, y: 774, nx: -0.1116, ny: -0.9938, key: k21, n: 1, wiring: 'parallel' });
    }
    if (kind === 'bc118') {
      // BC118: a one-driver half of Tom Danley's BC218, designed by All_1 on diyaudio.com ("Boundary control BC subwoofer
      // BC218/2 Design" thread), traced from his dimensioned side view. 1500 x 750 outside, 750 wide (714 inside), 18 mm.
      // The 18SW115 hangs under the lower baffle and fires up into a 28 mm compression slot, which runs down to the floor,
      // turns 180 deg up round the end of the board above, runs back up-left under the top fold, wraps over its left end
      // and expands to the mouth on the right face. The real cab's "half-moon" exit can't be drawn in 2-D (nor modelled in
      // Hornresp), so the mouth here is the plain right face.
      d.W = 714; d.panels = []; d.seq = 0;
      P(d, 0, 741, 1500, 741); P(d, 0, 9, 1500, 9); P(d, 9, 732, 9, 18);        // top, bottom, closed left end
      P(d, 190.8, 538.3, 1021.2, 333.7); P(d, 1021.2, 333.7, 1469.3, 18);     // top fold board (two pieces)
      P(d, 18, 381.8, 976.4, 206.5); P(d, 976.4, 206.5, 1164.8, 72.7);        // slot roof (stops short of the floor)
      P(d, 18, 336.3, 944.3, 127.3); P(d, 944.3, 127.3, 1065.4, 18);          // driver baffle (two pieces)
      P(d, 1223.5, 18, 1223.5, 180); P(d, 1163, 18, 1214.5, 103);             // closing board + 100 mm brace (dead pocket)
      const k18 = ['PE:B&C 18SW115', 'PE:B&C 18SW115-4 [sheet]', 'WinISD:B&C 18SW115-4'].find((k) => LIBMAP.has(k)) || key;
      d.driverKey = k18;
      d.drivers.push({ id: ++d.seq, x: 254.2, y: 283, nx: 0.22, ny: 0.9755, key: k18, n: 1, wiring: 'parallel', mountStyle: 'rear' });
    }
    if (kind === 'scooper') {
      // Super Scooper 18": Rog Mogale's rear-loaded scoop horn (speakerplans.com), every board from his side view, panel
      // lengths, flare angles and mitre angles. 760 deep x 1220 high x 636 wide (600 inside), 18 mm birch ply.
      // Baffle set back 36 mm; lined chamber behind it; the horn leaves under the chamber wall (past its two-piece hook),
      // climbs between the wall and the wedge (3 deg), turns over the wedge under the two 45 deg deflectors, drops down the
      // back (14 deg) and sweeps round the 550 mm-radius scoop to the 639 mm mouth. Horn length 2.22 m, cutoff 38 Hz;
      // Mogale says to high-pass at about 30 Hz. The blue braces on his drawing are left out (they don't close the air).
      buildScooper(d, { D: 760, H: 1220, W: 600, rec: 36, baffleBot: 657, vx: 250, vy: 534, cx: 460, cy: 620, wall: 256, wallBot: 717, hookTop: 817, hook1: 45, hook2: 18,
        clY: 1094, clX: 382, crX: 631, crY: 1091, wlx: 443, wly: 1028, wlLean: 3, wrx: 554, wry: 1023, acx: 191, acy: 566, rIn: 550, drvY: 949 },
        ['WinISD:PrecisionDevices PD.1850'].find((k) => LIBMAP.has(k)) || key);
    }
    if (kind === 'scooper21') {
      // Super Scooper 21": the 21" version (speakerplans.com), same construction from its own drawing: 798 deep x 1320 high
      // x 636 wide (600 inside). Flares 2 deg and 12 deg, 574 mm-radius scoop, 700 mm mouth. Horn length 2.44 m, cutoff 35 Hz.
      buildScooper(d, { D: 798, H: 1320, W: 600, rec: 36, baffleBot: 700, vx: 287, vy: 567, cx: 496, cy: 653, wall: 294, wallBot: 747, hookTop: 853, tip: [188, 797],
        clY: 1192, clX: 421, crX: 667, crY: 1189, wlx: 483, wly: 1120, wlLean: 2.5, wrx: 591, wry: 1116, acx: 209, acy: 586, rIn: 574, drvY: 1010 },
        ['WinISD:Precision Devices PD.2150'].find((k) => LIBMAP.has(k)) || key);
    }
    if (kind === 'gsub') {
      // G Sub: Rog Mogale (speakerplans.com, 2001). Dual 18" vented box, 536 x 1100 x 670 (500 inside), baffle recessed 34 mm,
      // 464 x 120 slot port between the drivers, 193 mm deep. 2 x PD 186: -3 dB at 36.9 Hz.
      d.W = 500; d.panels = []; d.seq = 0;
      P(d, 0, 1091, 670, 1091); P(d, 0, 9, 670, 9); P(d, 661, 1082, 661, 18);  // top, bottom, back
      P(d, 43, 1082, 43, 628); P(d, 43, 472, 43, 18);                          // baffle above and below the port
      P(d, 34, 619, 227, 619); P(d, 34, 481, 227, 481);                        // slot port boards (120 high, 193 deep)
      const kg = ['WinISD:Precision Devices PD.186'].find((k) => LIBMAP.has(k)) || key;
      d.driverKey = kg;
      d.drivers.push({ id: ++d.seq, x: 43, y: 838, nx: -1, ny: 0, key: kg, n: 1, wiring: 'parallel' });
      d.drivers.push({ id: ++d.seq, x: 43, y: 262, nx: -1, ny: 0, key: kg, n: 1, wiring: 'parallel' });
    }
    if (kind === 'hd15') {
      // HD 15 Horn: Rog Mogale (speakerplans.com, 2001), as reworked here: 618 deep x 578 high, front fully open as the mouth.
      // The 15" on a slanted 414 mm baffle fires up the throat beside the back wall, over a flat 45 deg former (one board in
      // place of the 395 mm-radius curve) and out the front; its rear sits in the sealed triangle under the former.
      d.W = 436; d.panels = []; d.seq = 0;
      P(d, 0, 569, 618, 569); P(d, 15, 9, 618, 9); P(d, 609, 560, 609, 18);    // top, bottom, back
      P(d, 506, 560, 600, 459);                                                 // corner deflector
      P(d, 20, 18, 474, 468);                                                   // the former, one flat board
      P(d, 399.8, 397.8, 566, 18);                                              // driver baffle
      const kh = ['PE:Eminence Kappa Pro-15LF2', 'WinISD:Eminence Kappa PRO 15LF'].find((k) => LIBMAP.has(k)) || key;
      d.driverKey = kh;
      d.drivers.push({ id: ++d.seq, x: 484.6, y: 204.1, nx: 0.9159, ny: 0.4013, key: kh, n: 1, wiring: 'parallel', mountStyle: 'rear' });
    }
    if (kind === 's12bp') {
      // S12BP: B&C Speakers suggested design, 6th-order bandpass for one 12". Drawn from B&C's dimensioned TOP view (the
      // layout is in the horizontal plane, so the cabinet height is the extrusion): 450 wide x 650 deep x 400 high, 15 mm
      // birch ply. The driver sits on a cross baffle 230 mm back; the front chamber vents through a 60 mm centre port 130
      // deep, the rear chamber through two 30 mm side ports running 450 mm back along the sides. Plan: 12BG76 8 ohm (our
      // closest is the 12BG100). DSP from B&C: HPF 40 Hz BW24, LPF 80 Hz LR24, PEQ +6/44, -4/113, -15/327.
      d.W = 370; d.t = 15; d.panels = []; d.seq = 0;
      P(d, 0, 7.5, 650, 7.5); P(d, 0, 442.5, 650, 442.5); P(d, 642.5, 15, 642.5, 435);   // sides, back
      P(d, 0, 53.5, 450, 53.5); P(d, 0, 396.5, 450, 396.5);                             // side-port boards (30 mm ports, 450 long)
      P(d, 237.5, 61, 237.5, 389);                                                       // baffle
      P(d, 22.5, 61, 22.5, 180); P(d, 22.5, 270, 22.5, 389);                             // front panels, recessed 15
      P(d, 15, 187.5, 130, 187.5); P(d, 15, 262.5, 130, 262.5);                          // centre port (60 wide, 130 deep)
      const k12 = ['PE:B&C 12BG76', 'PE:B&C 12BG100'].find((k) => LIBMAP.has(k)) || key;
      d.driverKey = k12;
      d.drivers.push({ id: ++d.seq, x: 237.5, y: 225, nx: -1, ny: 0, key: k12, n: 1, wiring: 'parallel', mountStyle: 'rear' });
      d.dsp = { hp: { on: true, type: 'BW', order: 4, f: 40 }, lp: { on: true, type: 'LR', order: 4, f: 80 }, gain: 0,
        peq: [{ on: true, type: 'pk', f: 44, g: 6, q: 3 }, { on: true, type: 'pk', f: 113, g: -4, q: 3 }, { on: true, type: 'pk', f: 327, g: -15, q: 6 },
          { on: false, type: 'pk', f: 50, g: 0, q: 2 }, { on: false, type: 'pk', f: 63, g: 0, q: 2 }, { on: false, type: 'pk', f: 80, g: 0, q: 2 }] };
    }
    if (kind === 'x1') {
      // X1: Rog Mogale (speakerplans.com, 2004), 6th-order bandpass for one 18". 800 deep x 770 high x 606 wide (570 inside).
      // The driver is fitted from the back access panel under a slanted baffle and fires up into the upper chamber, which
      // vents through the 120 mm slot along the top (open at the front; the shelf is taken to stop 120 mm short of the back
      // so the slot reaches the chamber); the lower chamber vents through the 120 mm bottom slot, 417 long. Mogale: 31-119 Hz
      // with a P.Audio SD-18; our closest 18" is the B&C 18SW115.
      d.W = 570; d.panels = []; d.seq = 0;
      P(d, 0, 761, 800, 761); P(d, 0, 9, 800, 9); P(d, 791, 752, 791, 18);     // top, bottom, back (closed)
      P(d, 0, 623, 662, 623);                                                   // shelf under the top slot
      P(d, 9, 614, 9, 156);                                                     // front panel between the two slots
      P(d, 0, 147, 417, 147);                                                   // bottom slot roof (417 long)
      P(d, 270, 614, 782, 405);                                                 // slanted driver baffle (540)
      const kx = ['PE:B&C 18SW115', 'PE:B&C 18SW115-4 [sheet]'].find((k) => LIBMAP.has(k)) || key;
      d.driverKey = kx;
      d.drivers.push({ id: ++d.seq, x: 526, y: 509.5, nx: 0.378, ny: 0.926, key: kx, n: 1, wiring: 'parallel', mountStyle: 'rear' });
    }
    if (kind === 's21hl') {
      // S21HL: B&C Speakers suggested design, front-loaded folded horn for one 21". Drawn from B&C's dimensioned TOP view
      // (DXF sheet 01; the layout is in the horizontal plane, so the cabinet height is the extrusion): 1000 x 1000 x 800 high,
      // 18 mm birch ply, 764 inside. The 21DS115 is front-mounted on the slanted baffle P (fitted through the 600 x 600
      // window in the double access side D+E) and fires into the tapering wedge throat between P and that side. The horn
      // runs out of the wedge, round the 149 corner board L, up beside the back B, round the 230 corner board M, along the
      // side C over the pentagonal rear chamber (P, F, G, H, I, ~200 L) and out of the whole open face (946 x 764 mouth).
      // Mirrored so the mouth is on the left. The two O shelves in the horn (they cut its height by 36 mm) and the N chamber
      // braces are omitted; P is 21 mm in B&C's model, drawn 18 here with its throat face where B&C put it.
      d.W = 764; d.panels = []; d.seq = 0;
      P(d, 991, 0, 991, 1000);                                     // B back (1000, full depth)
      P(d, 982, 991, 0, 991);                                      // C horn side panel (982), butts into B
      P(d, 982, 18, 0, 18); d.panels[d.panels.length - 1].t = 36;  // D external + E internal access panels (36), butt into B
      P(d, 982, 128.6, 889.4, 36);                                 // L corner board (149 face) at back / access side
      P(d, 982, 832.1, 832.1, 982);                                // M corner board (230 face) at back / C
      P(d, 794.4, 209.1, 707.5, 701.5);                            // F chamber wall (500), foot flush with P's throat face
      P(d, 700.4, 690.3, 413.7, 613.5);                            // G chamber wall (300), butts into F
      P(d, 413.7, 613.5, 169.3, 369.1);                            // H chamber wall (350), mitred to G and I
      P(d, 169.3, 369.1, 48.1, 36);                                // I chamber wall (369), down to the access side at the mouth
      P(d, 784.1, 215.7, 113.5, 36);                               // P driver baffle (740/660, 15 deg to the access side)
      const k21 = ['PE:B&C 21DS115 4Ω', 'PE:B&C 21DS115 [sheet]', 'PE:B&C 21DS115 8Ω'].find((k) => LIBMAP.has(k)) || key;
      d.driverKey = k21;
      d.drivers.push({ id: ++d.seq, x: 459, y: 128.6, nx: 0.2588, ny: -0.9659, key: k21, n: 1, wiring: 'parallel' });
      d.dsp = { hp: { on: true, type: 'BW', order: 4, f: 28 }, lp: { on: true, type: 'BW', order: 4, f: 100 }, gain: 4,
        peq: [{ on: true, type: 'pk', f: 35, g: 6, q: 1 }, { on: true, type: 'pk', f: 60, g: 3, q: 3 }, { on: true, type: 'pk', f: 105, g: 3, q: 6 }, { on: true, type: 'pk', f: 130, g: -6, q: 3 }, { on: false, type: 'pk', f: 80, g: 0, q: 2 }, { on: false, type: 'pk', f: 100, g: 0, q: 2 }] };
    }
    if (kind === 's218bp') {
      // S218BP: B&C Speakers suggested design, 6th-order bandpass, 2 x 18DS115 8 ohm, 15 mm birch ply, 1200 W x 800 D x 520 H outside.
      // Drawn as the TOP view (x = depth from the open front, y = across the width); extrusion = 520 - 2 x 15 = 490. No front panel.
      // Each driver is rear-mounted on a baffle running front-to-back 140 mm in from its side panel. The cone fires outward into a
      // 140 x 470 side chamber (~32 L each) that runs forward into a 92 mm side port (~300 mm long) exiting at the front corners.
      // Both motors share one rear chamber (~270 L gross): both front "U" boxes behind the recessed front boards plus the back-centre
      // region. It vents through the centre hourglass mid port (~280 mouth, 163 throat, ~495 long) that exits mid-front.
      // Board positions come from the routed base grooves (DXF 03). Omitted because they barely change the airspace: the 2+2 side-port
      // and 2 mid-port horizontal shelves, the front-chamber shelves, the 125 mm vertical stub on each mid-port wall (VerticalChamber-Reinf),
      // the 40 mm back-centre strips, and the access-panel support/reinforcement frame.
      // Not modelled (1-D limit): B&C's mandatory 160 H x 35 mm slot in each mid-port wall at the MidReflex-1/-2 joint (x ~347).
      // This slot leaks the port's middle into the rear chamber.
      d.W = 490; d.t = 15; d.panels = []; d.seq = 0;
      P(d, 0, 7.5, 800, 7.5);            // left side panel, full depth
      P(d, 0, 1192.5, 800, 1192.5);      // right side panel, full depth
      P(d, 792.5, 15, 792.5, 1185);      // back panel (access panel sits flush in it), between the side-panel faces
      // ---- left half ----
      P(d, 73.1, 114.5, 315, 114.5);     // side-port inner wall (SideReflex): 92 mm side port y 15..107, runs back to Chamber-2's rear face
      P(d, 307.5, 122, 307.5, 155);      // Chamber-2 jog: steps the channel from 92 (port) to 140 (front chamber)
      P(d, 300, 162.5, 785, 162.5);      // driver baffle (490 long), ends on the back-panel face
      P(d, 73.1, 114.5, 27.5, 160.1);    // 45 deg side-port bend (SideReflexBend), corner of the front U box
      P(d, 27.5, 160.1, 27.5, 451.9);    // front board of the U box, recessed 20 mm behind the front face
      P(d, 27.5, 451.9, 180, 510.9);     // mid-port wall 1, flares from the mouth (MidReflex-3)
      P(d, 180, 510.9, 347.1, 510.9);    // mid-port wall 2, straight throat (163.2 clear), MidReflex-2
      P(d, 347.1, 510.9, 495, 453.6);    // mid-port wall 3, flares out to the rear-chamber mouth (MidReflex-1)
      // ---- right half (mirror, y -> 1200 - y) ----
      P(d, 73.1, 1085.5, 315, 1085.5);   // side-port inner wall
      P(d, 307.5, 1078, 307.5, 1045);    // Chamber-2 jog
      P(d, 300, 1037.5, 785, 1037.5);    // driver baffle
      P(d, 73.1, 1085.5, 27.5, 1039.9);  // 45 deg side-port bend
      P(d, 27.5, 1039.9, 27.5, 748.1);   // front board of the U box
      P(d, 27.5, 748.1, 180, 689.1);     // mid-port wall 1 (mouth flare)
      P(d, 180, 689.1, 347.1, 689.1);    // mid-port wall 2 (throat)
      P(d, 347.1, 689.1, 495, 746.4);    // mid-port wall 3 (rear flare)
      // hand-drawn air paths (the automatic finder misses the two side ports in this layout): the mid port out of the shared
      // rear chamber, and each front chamber running into its side port
      d.autoPaths = false;
      d.paths = [
        { id: ++d.seq, name: 'A', pts: [{ x: 490, y: 600 }, { x: 347, y: 600 }, { x: 180, y: 600 }, { x: -4, y: 600 }], loss: 1 },
        { id: ++d.seq, name: 'B', pts: [{ x: 775, y: 85 }, { x: 320, y: 85 }, { x: 300, y: 61 }, { x: -4, y: 61 }], loss: 1 },
        { id: ++d.seq, name: 'C', pts: [{ x: 775, y: 1115 }, { x: 320, y: 1115 }, { x: 300, y: 1139 }, { x: -4, y: 1139 }], loss: 1 },
      ];
      const k18 = ['PE:B&C 18DS115 8Ω', 'PE:B&C 18DS115 [sheet]', 'PE:B&C 18DS115'].find((k) => LIBMAP.has(k)) || key;
      d.driverKey = k18;
      // Hole centre is 250 from the baffle's front (rabbeted) end, so x = 550. The driver spans x 320..780 and the motor reaches
      // about y 405 (left) / 795 (right), clear of the mid-port walls (which end at x 495). Cones face the side walls.
      d.drivers.push({ id: ++d.seq, x: 550, y: 162.5, nx: 0, ny: -1, key: k18, n: 1, wiring: 'parallel', mountStyle: 'rear' });
      d.drivers.push({ id: ++d.seq, x: 550, y: 1037.5, nx: 0, ny: 1, key: k18, n: 1, wiring: 'parallel', mountStyle: 'rear' });
      d.dsp = { hp: { on: true, type: 'BW', order: 4, f: 29 }, lp: { on: true, type: 'LR', order: 4, f: 80 }, gain: 0,
        peq: [{ on: true, type: 'pk', f: 33, g: 3, q: 3 }, { on: false, type: 'pk', f: 40, g: 0, q: 2 }, { on: false, type: 'pk', f: 50, g: 0, q: 2 }, { on: false, type: 'pk', f: 63, g: 0, q: 2 }, { on: false, type: 'pk', f: 80, g: 0, q: 2 }, { on: false, type: 'pk', f: 100, g: 0, q: 2 }] };
    }
    if (['th', 'flh', 'vented', 'sealed', 'blank'].includes(kind)) d.W = widthRange(d).def;   // starting templates: driver + 3"
    syncArcsIn(d);
    if (kind !== 'default') faceLeft(d);   // every preset's mouth faces the drawing's left; the View switch turns them all together
    if (kind === 'blank') d.drivers = [];
    d.paths.forEach((q) => { q.auto = true; });
    return d;
  }

  // ---------------------------------------------------------------- view
  const view = { k: 0.5, tx: 0, ty: 0, w: 1, h: 1, dpr: 1 };
  // MX = -1 shows the cabinet from the other side (mirror left/right); the design itself is unchanged
  const MX = () => (design && design.mirror ? -1 : 1);
  function w2s(x, y) { return [MX() * x * view.k + view.tx, -y * view.k + view.ty]; }
  function s2w(sx, sy) { return [MX() * (sx - view.tx) / view.k, -(sy - view.ty) / view.k]; }
  function fit() {
    const xs = [], ys = [];
    for (const p of design.panels) { xs.push(p.x1, p.x2); ys.push(p.y1, p.y2); }
    for (const p of design.paths) for (const q of p.pts) { xs.push(q.x); ys.push(q.y); }
    for (const o of (typeof proj !== 'undefined' ? otherCabs() : [])) for (const q of o.quads) for (const v of q) { xs.push(v.x); ys.push(v.y); }
    if (xs.length && typeof proj !== 'undefined' && proj.mic && proj.mic.on !== false && isFinite(proj.mic.x)) { xs.push(proj.mic.x - 80, proj.mic.x + 80); ys.push(proj.mic.y - 60, proj.mic.y + 60); }   // keep the mic in view
    if (!xs.length) { xs.push(-200, 1000); ys.push(-200, 800); }
    fitBox(Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys));
    view.auto = true;   // still framed as fitted: a resize re-fits until the user pans or zooms
  }
  function fitBox(x0, x1, y0, y1) {
    // leave room for the overall dimension lines (left and above, 10 % out) and the hint bar along the top
    // (less of it in a small viewport, where fixed margins would leave no room for the drawing)
    const bw = Math.max(100, x1 - x0), bh = Math.max(100, y1 - y0), padX = Math.min(160, 0.3 * view.w), padY = Math.min(150, 0.3 * view.h);
    view.auto = false;
    view.k = Math.max(0.03, Math.min((view.w - padX) / (1.14 * bw), (view.h - padY) / (1.14 * bh)));
    view.tx = view.w / 2 + 0.06 * bw * view.k - MX() * (x0 + x1) / 2 * view.k;
    view.ty = view.h / 2 + 0.06 * bh * view.k + 12 + (y0 + y1) / 2 * view.k;
  }
  let fitted = false;   // the first fit waits until the drawing viewport has a real size (it can start hidden or collapsed)
  const fitOk = () => view.w > 60 && view.h > 180;
  function resize() {
    const r = cv.getBoundingClientRect(); view.dpr = window.devicePixelRatio || 1;
    view.w = r.width; view.h = r.height;
    cv.width = Math.round(r.width * view.dpr); cv.height = Math.round(r.height * view.dpr);
    if (fitOk() && (!fitted || view.auto)) { fit(); fitted = true; }
    const cr = chartCv.getBoundingClientRect();
    chartCv.width = Math.round(cr.width * view.dpr); chartCv.height = Math.round(cr.height * view.dpr);
    draw(); drawChart();
  }

  // ---------------------------------------------------------------- theme colours
  let C = {};
  function readColors() {
    const cs = getComputedStyle(document.documentElement);
    for (const k of ['bg', 'panel', 'raised', 'ink', 'muted', 'line', 'grid', 'grid2', 'accent', 'driver', 'air', 'chamber', 'warn', 'bad', 'ok', 'birch', 'birch-edge', 'birch-ply', 'mdf', 'mdf-edge'])
      C[k] = cs.getPropertyValue('--' + k).trim();
    C.font = cs.getPropertyValue('--font-ui'); C.mono = cs.getPropertyValue('--font-data');
    regionImg = null;
  }
  const MICC = '#9b5de5';   // the microphone (and its volume, aim and pickup), in the drawing and in 3-D
  function rgba(hex, a) {
    let h = hex.replace('#', ''); if (h.length === 3) h = h.split('').map((c) => c + c).join('');
    const n = parseInt(h, 16); return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
  }
  function rgbArr(hex) { let h = hex.replace('#', ''); if (h.length === 3) h = h.split('').map((c) => c + c).join(''); const n = parseInt(h, 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; }

  // ---------------------------------------------------------------- units
  // Grid / units: 1" or 0.1" (inches), cm or mm. The grid step is also the rounding increment for lengths.
  const SNAPS = { in1: { step: 25.4, unit: 'in', label: '1"' }, in01: { step: 2.54, unit: 'in', label: '0.1"' }, cm: { step: 10, unit: 'cm', label: 'cm' }, mm: { step: 1, unit: 'mm', label: 'mm' } };
  const snapMode = () => SNAPS[design.snap] || SNAPS.in01;
  const unit = () => snapMode().unit;
  const gridStep = () => snapMode().step;
  const isIn = () => unit() === 'in';
  /** a volume in litres, shown in ft³ while the grid is in inches (1 ft³ = 28.3168 L); d = decimals in litres */
  const fmtV = (litres, d = 1) => (isIn() ? `${(litres / 28.3168).toFixed(d + 1)} ft³` : `${litres.toFixed(d)} L`);
  const UDIV = { in: 25.4, cm: 10, mm: 1 }, UDP = { in: 2, cm: 1, mm: 0 }, USUF = { in: '"', cm: ' cm', mm: ' mm' };
  function fmtL(mm, dp) {
    if (!isFinite(mm)) return '—';
    const u = unit(); let v = (mm / UDIV[u]).toFixed(dp != null ? dp : UDP[u]);
    if (u === 'in' && dp == null) v = String(+v);
    return v + USUF[u];
  }
  function toU(mm) { const u = unit(); return +(mm / UDIV[u]).toFixed(u === 'mm' ? 1 : 2); }
  const roundStep = (mm) => Math.round(mm / gridStep()) * gridStep();
  function parseL(str) {
    str = String(str).trim().toLowerCase();
    const frac = (s) => s.split(/\s+/).reduce((a, part) => { if (part.includes('/')) { const [n, d] = part.split('/'); return a + (+n) / (+d); } return a + (+part); }, 0);
    if (/(in|")$/.test(str)) return frac(str.replace(/(in|")$/, '').trim()) * 25.4;
    if (/mm$/.test(str)) return +str.replace(/mm$/, '');
    if (/cm$/.test(str)) return +str.replace(/cm$/, '') * 10;
    const v = frac(str); return v * UDIV[unit()];
  }

  // ---------------------------------------------------------------- analysis + simulation
  let A = null, R = null, T = null, gen = 0, pins = [];
  // The response before the current run of cabinet-width changes, drawn dashed behind the live curve: width moves the
  // curve by a dB or two, which is easy to miss without something to compare against. Any other edit drops it.
  let ghost = null;
  const sigNoW = () => JSON.stringify({ ...design, W: 0, ui: 0, seq: 0, target: 0, fRange: 0, paths: design.autoPaths ? 0 : design.paths });   // everything that shapes the response, except the width
  function ghostSnap() {
    if (ghost || !R) return;
    ghost = { W: design.W, sig: sigNoW(), name: `Before: ${fmtL(design.W)} wide`, f: R.f, spl: R.spl.slice(), ze: R.ze.slice(), x: R.x.slice(), gd: R.gd.slice(), max: R.maxSpl.slice() };
  }
  const ghostOn = () => (ghost && R && ghost.W !== design.W ? ghost : null);
  /** pinned curves plus the width "before" curve, each with its colour */
  const overlays = () => { const g = ghostOn(), o = pins.map((q, i) => ({ ...q, col: pinCol(i) })); if (g) o.push({ ...g, col: C.muted, dash: [6, 4] }); return o; };
  /** biggest SPL difference from the "before" curve, 20-200 Hz */
  function ghostDelta() {
    const g = ghostOn(); if (!g) return null;
    let best = null;
    R.f.forEach((f, i) => { if (f < 20 || f > 200) return; const d = R.spl[i] - g.spl[i]; if (!best || Math.abs(d) > Math.abs(best.d)) best = { f, d }; });
    return best && { ...best, W: g.W };
  }
  const libFn = (key) => hrOf(key);
  libFn.horn = hornFor;   // the geometry asks which horn a compression driver is on
  function analyse() {
    try { A = HG.analyse(design, libFn); } catch (e) { console.error(e); A = { warnings: ['Geometry error: ' + e.message], quads: design.panels.map((p) => HG.panelQuad(p, design.t)), paths: [], regions: [] }; }
    regionImg = null;
    if (ghost && ghost.sig !== sigNoW()) ghost = null;   // something other than the width changed
    simulate();
  }
  const FREQS = HC.logFreqs(10, 20000, 600);   // 10 Hz - 20 kHz, about 55 points an octave
  const PEQ_F = [25, 32, 40, 50, 63, 80];
  function dspOf(d) {
    if (!d.dsp) {
      const xo = d.xover || {};
      d.dsp = { hp: { on: !!(xo.on && xo.hp > 0), type: 'LR', order: 4, f: xo.hp || 25 }, lp: { on: !!(xo.on && xo.lp > 0), type: 'LR', order: 4, f: xo.lp || 100 },
        peq: [], gain: 0, v: 2 };
      delete d.xover;
    }
    if (!d.dsp.v) { d.dsp.peq = (d.dsp.peq || []).filter((b) => b.g); d.dsp.v = 2; }   // PEQs are added as needed: drop the empty slots
    return d.dsp;
  }
  const dspActive = () => { const d = dspOf(design); return d.hp.on || d.lp.on || d.peq.some((b) => b.on && b.g) || !!d.gain || !!d.inv || d.delay > 0; };
  function xoverH(f) { return HC.dspH(dspOf(design), f); }
  /** re-apply the DSP chain to the stored raw response (no acoustic re-solve) */
  function applyDsp() {
    if (!R || !R.Hraw) return;
    ghost = null;
    const F = R.f.map((f) => xoverH(f));
    R.H = R.Hraw.map((h, i) => HC.mul(h, F[i]));
    if (R.HptsRaw) R.Hpts = R.HptsRaw.map((a, i) => mulF(a, F[i]));   // the volume's points through the new filters too (the stack averages them)
    if (R.HmicRaw) R.Hmic = R.HmicRaw.map((h, i) => HC.mul(h, F[i]));   // and what the mic hears
    R.spl = R.H.map((h) => 20 * Math.log10(HC.abs(h) / 2e-5 + 1e-20));
    R.x = R.xRaw.map((v, i) => v * HC.abs(F[i]));
    R.vel = R.velRaw.map((a, i) => a.map((v) => v * HC.abs(F[i])));
    R.gd = groupDelay(R.f, R.H);
    gen++; T = null; if (['step', 'decay'].includes(tab)) scheduleTransient();   // cancel any time-response job using the old filters
  }
  /** nominal impedance the amp sees for a cabinet's first driver group: the datasheet's, else the standard value that fits Re
   *  (Re ≈ 0.6–0.95 × nominal), times the wiring */
  function nominalZ(d, drv0) {
    const dd = (drv0 && d.drivers.find((q) => q.id === drv0.id)) || d.drivers[0]; if (!dd) return 0;
    const s0 = specOf(dd.key); if (!s0 || !(s0.Re > 0)) return 0;
    const z1 = s0.Z > 0 ? s0.Z : [2, 4, 8, 16].reduce((b, N) => (Math.abs(Math.log(s0.Re / N / 0.75)) < Math.abs(Math.log(s0.Re / b / 0.75)) ? N : b), 4);
    const nn = Math.max(1, (drv0 ? drv0.n : dd.n) | 0), ser = (drv0 ? drv0.wiring : dd.wiring) === 'series';
    return +(ser ? z1 * nn : z1 / nn).toPrecision(3);
  }
  function simulate() {
    gen++; T = null;
    if (!A || !A.net || !A.net.drivers.length) { R = null; if (proj.cabs.length > 1) micUpdate(); refreshSide(); return; }   // no driver here: the room (and an absorber in it) still counts for the others
    const net = A.net;
    if (!net.radiators.length && !net.drivers.some((d) => d.front === 'air' || d.rear === 'air')) { R = null; refreshSide(); return; }
    let Pp;
    try { Pp = HC.prepare(net); } catch (e) { R = null; A.warnings.push('Network error: ' + e.message); refreshSide(); return; }
    const out = { f: FREQS, Hpts: null, spl: [], splRaw: [], H: [], Hraw: [], velRaw: [], ze: [], zePh: [], x: [], xRaw: [], vel: [], ra: [], xa: [], W: [] };
    const drv0 = net.drivers[0];
    const hr0 = HC.compositeDriver(drv0.d, drv0.n || 1, drv0.wiring);
    micUpdate();
    curGeo = micOn() ? radGeo(design, A, Pp) : null;
    if (curGeo && room) { if (gpuStarting()) return; const myGen = gen; if (gpuRoom(curGeo, FREQS, () => { if (myGen === gen) simulate(); }) === 'pending') return; }
    const nCop = copiesOf(design), vpts = curGeo && room ? micPts() : null;
    curP = Pp;   // (its passive crossover's parts show in the DSP bar)
    for (const f of FREQS) {
      const s = solveCab(Pp, f, design);
      // only the mics hear the room: the cabinet's own curve is the one with the mic off (1 m, its copies in phase);
      // what the mic hears (or the volume's / the ears' points) is kept beside it for the mic curves
      let ps = null, pm = null;
      if (curGeo && vpts) { ps = micPAll(s, curGeo, f, vpts); pm = rmsF(ps); }   // averaged over the mic volume
      else if (curGeo) pm = micP(s, curGeo, f);   // what the mic hears
      if (nCop > 1) s.pff = HC.scl(s.pff, nCop);   // the copies add in phase at one point
      const F = xoverH(f), aF = HC.abs(F);
      const p = HC.mul(s.pff, F);
      out.H.push(p); out.Hraw.push(s.pff);
      if (pm) { (out.HmicRaw || (out.HmicRaw = [])).push(pm); (out.Hmic || (out.Hmic = [])).push(HC.mul(pm, F)); }
      if (ps) { (out.HptsRaw || (out.HptsRaw = [])).push(ps); (out.Hpts || (out.Hpts = [])).push(mulF(ps, F)); }   // the volume's points, before and after the DSP
      out.splRaw.push(20 * Math.log10(HC.abs(s.pff) / 2e-5 + 1e-20));
      out.spl.push(20 * Math.log10(HC.abs(p) / 2e-5 + 1e-20));
      out.ze.push(HC.abs(s.Zin)); out.zePh.push(HC.arg(s.Zin) * 180 / Math.PI);
      const xr = Math.max(...s.drv.map((d) => HC.abs(d.x))) * 1000 * Math.SQRT2;
      out.xRaw.push(xr); out.x.push(xr * aF);
      const vr = s.rad.map((r) => HC.abs(r.U) / r.S * Math.SQRT2); out.velRaw.push(vr); out.vel.push(vr.map((v) => v * aF));
      const d0 = s.drv[0];
      const Zf = HC.div(d0.pf, HC.scl(d0.u, hr0.Sd));
      const zn = HC.scl(Zf, hr0.Sd / (HC.AIR.rho * HC.AIR.c));
      out.ra.push(zn.r); out.xa.push(zn.i);
    }
    out.radLabels = Pp.radiators.map((r) => r.label);
    out.ports = portInfo(Pp.radiators);
    out.ports.forEach((p, k) => { if (p && p.k !== 1) { out.velRaw.forEach((a) => { a[k] *= p.k; }); out.vel.forEach((a) => { a[k] *= p.k; }); } });
    // group delay
    out.gd = groupDelay(out.f, out.H);
    // max SPL
    const spec = specOf(design.drivers[0] && design.drivers[0].key) || {};
    const n = design.drivers.reduce((a, d) => a + (d.n || 1), 0);
    const Pe = (spec.Pe || 0) * n, Xmax = spec.Xmax || 0, eg = net.eg || design.eg || 2.83;   // the voltage this solve ran at
    const Rec = hr0.Re;
    out.maxTh = []; out.maxX = []; out.maxPort = []; out.maxSpl = [];
    const hasPort = out.ports.some(Boolean);
    const zTh = pwrRef === 're' ? Rec : (nominalZ(design, drv0) || Rec);
    for (let i = 0; i < FREQS.length; i++) {
      const vTh = Pe > 0 ? Math.sqrt(Pe * zTh) : Infinity;   // the rating in the same watts as the Power slider
      const vX = Xmax > 0 ? eg * Xmax / Math.max(1e-9, out.xRaw[i]) : Infinity;
      let vP = Infinity;   // drive voltage at which the first port reaches its noise limit
      out.ports.forEach((p, k) => { if (p) vP = Math.min(vP, eg * portLimit(p, FREQS[i]) / Math.max(1e-9, out.velRaw[i][k])); });
      const base = out.splRaw[i] - 20 * Math.log10(eg);
      out.maxTh.push(isFinite(vTh) ? base + 20 * Math.log10(vTh) : NaN);
      out.maxX.push(isFinite(vX) ? base + 20 * Math.log10(vX) : NaN);
      out.maxPort.push(hasPort && isFinite(vP) ? base + 20 * Math.log10(vP) : NaN);
      out.maxSpl.push(base + 20 * Math.log10(Math.min(vTh, vX, vP)));
    }
    out.Pe = Pe; out.Xmax = Xmax; out.n = n; out.Re = Rec; out.eg = eg;
    out.Xlim = spec.Xlim > Xmax ? spec.Xlim : 0; out.XlimK = spec.XlimK || 'Xlim';
    // nominal impedance of what the amp sees: the datasheet's, else the standard value that fits Re (Re ≈ 0.6–0.95 × nominal)
    out.Znom = nominalZ(design, drv0) || Rec;
    R = out;
    const e1 = +Math.sqrt(Rec).toFixed(4);   // reference drive: 1 W into Re
    if (!design.ref1W) { shiftTarget(20 * Math.log10(e1 / eg)); design.ref1W = true; }   // older designs kept the target at their own voltage
    if (e1 !== eg) { scaleR(e1 / eg); design.eg = e1; }
    refreshSide();
    if (['step', 'decay'].includes(tab)) scheduleTransient();
  }
  // ---- drive level: the model is linear, so a new power just rescales every response (no re-solve)
  const fmtW = (w) => w >= 1000 ? (+(w / 1000).toPrecision(w >= 10000 ? 3 : 2)) + ' kW' : w >= 10 ? Math.round(w) + ' W' : (+w.toPrecision(2)) + ' W';
  // Power is per cabinet (design.power, W): each cabinet in a project has its own amp. Every stored result is at 1 W into Re.
  const pw = () => (design && design.power > 0 ? design.power : 1);
  /** the on-screen cabinet's name, for labelling its own controls; '' when the project has only one cabinet */
  const cabName = () => (proj.cabs.length > 1 ? design.name || 'Cabinet ' + (proj.active + 1) : '');
  // Watts on the Power slider mean V² / Z. Amplifiers are rated into the nominal load (4 or 8 Ω), so that is the
  // default; 'Re' is Hornresp's convention (more watts for the same volts, since Re is below nominal).
  let pwrRef = LS.get('shl.pwrRef') === 're' ? 're' : 'nom';
  const zPwr = () => (R && R.Re ? (pwrRef === 're' ? R.Re : R.Znom || R.Re) : 8);
  const zLabel = () => (R && R.Re ? (pwrRef === 're' ? `${R.Re.toFixed(2)} Ω (Re)` : `${R.Znom} Ω nominal`) : '');
  const egAt = (W) => Math.sqrt(W * zPwr());
  /** voltage factor from the stored results (1 W into Re) to the slider's power */
  const kAmp = () => (R && R.Re ? Math.sqrt(pw() * zPwr() / R.Re) : Math.sqrt(pw()));
  const driveLabel = (W) => (R && R.Re ? `${fmtW(W)} (${egAt(W).toFixed(2)} V)` : `${design.eg} V`);
  const pdB = () => (tab === 'spl' ? 20 * Math.log10(kAmp()) : 0);
  function shiftTarget(dB) { if (design.target && dB) design.target.pts = design.target.pts.map((q) => [q[0], +(q[1] + dB).toFixed(2)]); }
  /** the model is linear: a new drive voltage just rescales every response */
  function scaleR(k) {
    const dB = 20 * Math.log10(k);
    R.spl = R.spl.map((v) => v + dB); R.splRaw = R.splRaw.map((v) => v + dB); R.H = R.H.map((h) => HC.scl(h, k)); if (R.Hraw) R.Hraw = R.Hraw.map((h) => HC.scl(h, k)); if (R.velRaw) R.velRaw = R.velRaw.map((a) => a.map((v) => v * k));
    R.x = R.x.map((v) => v * k); R.xRaw = R.xRaw.map((v) => v * k); R.vel = R.vel.map((a) => a.map((v) => v * k)); R.eg *= k;
    if (R.Hpts) R.Hpts = R.Hpts.map((a) => a.map((v) => v * k)); if (R.HptsRaw) R.HptsRaw = R.HptsRaw.map((a) => a.map((v) => v * k));   // and the volume's points
    if (R.Hmic) R.Hmic = R.Hmic.map((h) => HC.scl(h, k)); if (R.HmicRaw) R.HmicRaw = R.HmicRaw.map((h) => HC.scl(h, k));   // and the mic's
  }
  // ---- port noise ("chuffing") limit, one per port.
  // Air peels off a port's edges once its stroke per cycle (v / ω) gets long compared with the port's size
  // (a Strouhal criterion, St = ωL / v; Peters, Roozen et al.). So the speed a port can take before it chuffs
  // rises with the frequency it works at and with its narrow dimension h:  v_lim = ω · c · h, capped.
  // c is calibrated so a 50 mm square-cut slot at 40 Hz gives Young's 10 m/s for straight ports; rounded ends
  // give the usual 17 m/s guide there, and a proper flare about 10 dB more than straight (Bezzola et al. 2019
  // found 10–16 dB). A rule of thumb for where noise starts, not a flow simulation.
  const EDGES = {
    square: { c: 0.8, cap: 30, name: 'Square-cut', tip: 'plain board edges at both ends' },
    round: { c: 1.35, cap: 40, name: 'Rounded', tip: 'about a ¾" (19 mm) roundover on both ends' },
    flare: { c: 2.5, cap: 60, name: 'Flared', tip: 'a smooth flare at both ends, radius about the slot height or more' },
  };
  const edgeOf = (pid) => { const p = design.paths.find((q) => q.id === pid); return (p && EDGES[p.edge]) ? p.edge : 'square'; };
  const portLimit = (p, f) => { const E = EDGES[edgeOf(p.pid)]; return Math.min(E.cap, 2 * Math.PI * f * E.c * p.h); };
  /** per radiator: the path it belongs to, where its speed is measured and the size that sets its limit (null for cones) */
  function portInfo(rads) {
    const W = design.W;
    return rads.map((r) => {
      const m = /path (\d+) (start|end)/.exec(r.label || ''); if (!m) return null;
      const P = (A.paths || []).find((q) => q.src.id === +m[1]); if (!P) return null;
      const len = (P.sB - P.sA) || P.m.L;
      // a short path or a vent into a chamber carries the same air all along, so it is fastest at its narrowest
      // point; a long horn path is judged at its mouth
      const port = len <= 500 || (P.ends || []).some((e) => e.endCorr);
      const inside = P.m.samples.filter((q) => q.s >= P.sA - 1 && q.s <= P.sB + 1 && q.h > 0);
      const hMin = inside.length ? Math.min(...inside.map((q) => q.h)) : r.S * 1e6 / W;
      const hAt = port ? hMin : r.S * 1e6 / W;
      return { pid: P.src.id, port, k: port ? clamp(r.S / (hAt * W / 1e6), 1, 50) : 1, h: Math.min(hAt, W) / 1000, hMm: hAt };
    });
  }
  /** speed / limit per radiator at each frequency, at the current power */
  const portRatio = (k, kv) => R.f.map((f, i) => R.vel[i][k] * kv / portLimit(R.ports[k], f));
  /** peak excursion as a fraction of Xmax (null without Xmax) */
  const overRatio = (k) => (R && R.Xmax ? R.x.map((v) => v * k / R.Xmax) : null);
  /** frequency runs where the cone passes Xmax, edges interpolated on the log axis */
  function overBands(f, r) {
    const out = []; let start = null;
    const cross = (i) => { const t = (1 - r[i - 1]) / ((r[i] - r[i - 1]) || 1e-9); return f[i - 1] * Math.pow(f[i] / f[i - 1], clamp(t, 0, 1)); };
    for (let i = 0; i < f.length; i++) {
      const o = r[i] > 1;
      if (o && start == null) start = i ? cross(i) : f[0];
      if (!o && start != null) { out.push([start, cross(i)]); start = null; }
    }
    if (start != null) out.push([start, f[f.length - 1]]);
    return out;
  }
  function powerStatus() {
    if (!R) return '';
    const W = pw(), bits = [`${egAt(W).toFixed(1)} V into ${zLabel()}`];
    const r = overRatio(kAmp());
    if (!r) bits.push(`<span style="color:${C.warn}">set the driver's Xmax to see over-excursion</span>`);
    else {
      const [f0, f1] = fRange(), runs = overBands(R.f, r).filter(([a, b]) => b >= f0 && a <= f1);
      const pk = Math.max(...r.filter((_, i) => R.f[i] >= f0 && R.f[i] <= f1));
      const hz = (v) => (v < 100 ? v.toFixed(0) : (+v.toPrecision(2)).toFixed(0));
      bits.push(runs.length ? `<span style="color:${C.bad}">over Xmax ${runs.map(([a, b]) => `${hz(Math.max(a, f0))}–${hz(Math.min(b, f1))}`).join(', ')} Hz · peak ${(pk * R.Xmax).toFixed(1)} mm (${pk.toFixed(1)}× Xmax)</span>`
        : `<span style="color:${C.ok || C.accent}">within Xmax · peak ${(pk * R.Xmax).toFixed(1)} of ${R.Xmax} mm</span>`);
      if (R.Xlim && pk * R.Xmax > R.Xlim) bits.push(`<b style="color:${C.bad}">past ${R.XlimK} ${R.Xlim} mm: ${R.XlimK === 'Xdamage' ? 'damage' : 'mechanical'} risk</b>`);
      else if (R.Xlim && runs.length) bits.push(`<span>${R.XlimK} ${R.Xlim} mm not reached</span>`);
    }
    if (R.Pe && W > R.Pe * 1.0001) bits.push(`<span style="color:${C.warn}">above the ${fmtW(R.Pe)} rating</span>`);
    return bits.join(' · ');
  }
  /** Air velocity tab: each port's peak speed against its own limit at the current power */
  function portStatus() {
    if (!R || !R.ports || !R.ports.some(Boolean)) return `${egAt(pw()).toFixed(1)} V into ${zLabel()} · no ports or mouths to check`;
    const kv = kAmp(), [f0, f1] = fRange(), hz = (v) => (v < 100 ? v.toFixed(0) : (+v.toPrecision(2)).toFixed(0));
    const bits = [`${egAt(pw()).toFixed(1)} V into ${zLabel()}`];
    R.ports.forEach((p, k) => {
      if (!p) return;
      const ov = portRatio(k, kv), name = `Path ${esc(nameOf(p.pid))} ${p.port ? 'port' : 'mouth'}`;
      let bi = -1; R.f.forEach((f, i) => { if (f >= f0 && f <= f1 && (bi < 0 || R.vel[i][k] > R.vel[bi][k])) bi = i; });
      if (bi < 0) return;
      const pk = R.vel[bi][k] * kv, lim = portLimit(p, R.f[bi]);
      const runs = overBands(R.f, ov).filter(([a, b]) => b >= f0 && a <= f1);
      bits.push(runs.length
        ? `<span style="color:${C.bad}">${name} chuffs ${runs.map(([a, b]) => `${hz(Math.max(a, f0))}–${hz(Math.min(b, f1))}`).join(', ')} Hz · peak ${pk.toFixed(1)} m/s at ${hz(R.f[bi])} Hz, limit there ${lim.toFixed(0)}</span>`
        : `<span style="color:${C.ok || C.accent}">${name} OK · peak ${pk.toFixed(1)} m/s at ${hz(R.f[bi])} Hz, limit there ${lim.toFixed(0)}</span>`);
    });
    return bits.join(' · ');
  }
  /** The low response hump: first local maximum above 20 Hz that is within 6 dB of the top of the curve (< 150 Hz). */
  function humpOf(f, spl) {
    const top = Math.max(...spl.filter((_, i) => f[i] > 20 && f[i] < 100));   // bass region only (upper horn peaks ignored)
    for (let i = 2; i < f.length - 2; i++) if (f[i] > 20 && f[i] < 150 && spl[i] > spl[i - 1] && spl[i] >= spl[i + 1] && spl[i] > top - 8) return { f: f[i], db: spl[i] };
    return null;
  }
  const TUNE_F = HC.logFreqs(15, 160, 160);
  /** The response peak nearest (on a log scale) to a predicted frequency, so tuning follows the same hump. */
  function peakNear(f, spl, fn) {
    let best = null;
    for (let i = 1; i < f.length - 1; i++) {
      if (f[i] < 16 || !(spl[i] > spl[i - 1] && spl[i] >= spl[i + 1])) continue;
      const d = Math.abs(Math.log(f[i] / fn));
      if (d < Math.log(1.7) && (!best || d < best.d)) best = { f: f[i], db: spl[i], d };
    }
    return best;
  }
  function humpFor(d, near) {
    try {
      const AA = HG.analyse(d, libFn); if (!AA.net || !AA.net.drivers.length) return null;
      const Pp = HC.prepare(AA.net), spl = TUNE_F.map((f) => 20 * Math.log10(HC.abs(HC.solveAt(Pp, f).pff) / 2e-5 + 1e-20));
      return near ? peakNear(TUNE_F, spl, near) : humpOf(TUNE_F, spl);
    } catch (e) { return null; }
  }
  /** Quantize a design in place: every board angle to a multiple of `deg`, every end to the `mm` grid,
   *  keeping joints joined. One weighted least-squares solve (angles, corner joints and T-joints are stiff
   *  constraints, original positions are soft), then rounding. Returns { moved, angErr, boards }. */
  function quantizeIn(d, mm = 1, deg = 5) {
    (d.arcs || []).forEach((g) => { for (const k of ['a', 'm', 'b']) g[k] = { x: Math.round(g[k].x / mm) * mm, y: Math.round(g[k].y / mm) * mm }; });   // curved boards: ends and bend on the grid
    const segs = [...d.panels.filter((q) => !q.arc), ...(d.boundaries || [])];
    const N = segs.length * 2, n = 2 * N; if (!segs.length) return { moved: 0, angErr: 0, boards: 0 };
    const P0 = []; segs.forEach((q) => P0.push([q.x1, q.y1], [q.x2, q.y2]));
    const M = Array.from({ length: n }, () => new Float64Array(n)), r = new Float64Array(n);
    const eq = (terms, b, w) => { for (const [i, a] of terms) { r[i] += w * a * b; for (const [j, c] of terms) M[i][j] += w * a * c; } };
    const STIFF = 1e4, tol = 0.75 * (d.t || 18) + 2;
    const th = segs.map((q) => { const a = Math.atan2(q.y2 - q.y1, q.x2 - q.x1) * 180 / Math.PI; return Math.round(a / deg) * deg * Math.PI / 180; });
    const nrm = (k) => [-Math.sin(th[k]), Math.cos(th[k])];
    P0.forEach(([x, y], k) => { eq([[2 * k, 1]], x, 1); eq([[2 * k + 1, 1]], y, 1); });          // stay close to where it was
    segs.forEach((q, k) => {                                                                        // board direction = snapped angle
      if (hyp(q.x2 - q.x1, q.y2 - q.y1) < 5) return;
      const [nx, ny] = nrm(k), a = 4 * k, b = 4 * k + 2;
      eq([[b, nx], [b + 1, ny], [a, -nx], [a + 1, -ny]], 0, STIFF);
    });
    for (let i = 0; i < N; i++) for (let j = i + 1; j < N; j++) {                                     // corner joints stay joined
      if ((i >> 1) === (j >> 1)) continue;
      const dx = P0[i][0] - P0[j][0], dy = P0[i][1] - P0[j][1];
      if (hyp(dx, dy) > tol) continue;
      const tiny = hyp(dx, dy) < 0.6;
      eq([[2 * i, 1], [2 * j, -1]], tiny ? 0 : dx, STIFF); eq([[2 * i + 1, 1], [2 * j + 1, -1]], tiny ? 0 : dy, STIFF);
    }
    for (let i = 0; i < N; i++) segs.forEach((q, k) => {                                              // T-joints stay on their board
      if ((i >> 1) === k) return;
      const [px, py] = P0[i], vx = q.x2 - q.x1, vy = q.y2 - q.y1, L2 = vx * vx + vy * vy; if (L2 < 25) return;
      const u = ((px - q.x1) * vx + (py - q.y1) * vy) / L2; if (u < 0.02 || u > 0.98) return;
      if (hyp(px - q.x1, py - q.y1) <= tol || hyp(px - q.x2, py - q.y2) <= tol) return;
      const [nx, ny] = nrm(k), off = nx * (px - q.x1) + ny * (py - q.y1);
      if (Math.abs(off) > tol) return;
      eq([[2 * i, nx], [2 * i + 1, ny], [4 * k, -nx], [4 * k + 1, -ny]], off, STIFF);
    });
    // Gaussian elimination with partial pivoting
    for (let c = 0; c < n; c++) {
      let pv = c; for (let i = c + 1; i < n; i++) if (Math.abs(M[i][c]) > Math.abs(M[pv][c])) pv = i;
      if (pv !== c) { [M[c], M[pv]] = [M[pv], M[c]]; [r[c], r[pv]] = [r[pv], r[c]]; }
      const piv = M[c][c] || 1e-12;
      for (let i = c + 1; i < n; i++) { const f = M[i][c] / piv; if (!f) continue; for (let j = c; j < n; j++) M[i][j] -= f * M[c][j]; r[i] -= f * r[c]; }
    }
    const X = new Float64Array(n);
    for (let i = n - 1; i >= 0; i--) { let v = r[i]; for (let j = i + 1; j < n; j++) v -= M[i][j] * X[j]; X[i] = v / (M[i][i] || 1e-12); }
    const q = (v) => +(Math.round(v / mm) * mm).toFixed(3);
    let moved = 0, angErr = 0;
    segs.forEach((g, k) => {
      const x1 = q(X[4 * k]), y1 = q(X[4 * k + 1]), x2 = q(X[4 * k + 2]), y2 = q(X[4 * k + 3]);
      moved = Math.max(moved, hyp(x1 - g.x1, y1 - g.y1), hyp(x2 - g.x2, y2 - g.y2));
      Object.assign(g, { x1, y1, x2, y2 });
      if (hyp(x2 - x1, y2 - y1) >= 5) { let e = Math.abs(Math.atan2(y2 - y1, x2 - x1) - th[k]) * 180 / Math.PI; e = Math.min(e, Math.abs(360 - e)); angErr = Math.max(angErr, e); }
    });
    // polish: nudge each joint corner (all ends sitting on it move together) by at most one step to land angles closer
    const errOf = (k) => { const g = segs[k]; if (hyp(g.x2 - g.x1, g.y2 - g.y1) < 5) return 0; let e = Math.abs(Math.atan2(g.y2 - g.y1, g.x2 - g.x1) - th[k]) * 180 / Math.PI; return Math.min(e, Math.abs(360 - e)); };
    const groups = new Map(); segs.forEach((g, k) => { for (const e of [1, 2]) { const key = g['x' + e] + ',' + g['y' + e]; if (!groups.has(key)) groups.set(key, []); groups.get(key).push([g, e, k]); } });
    for (const list of groups.values()) list.base = [list[0][0]['x' + list[0][1]], list[0][0]['y' + list[0][1]]];
    for (let pass = 0; pass < 4; pass++) for (const list of groups.values()) {
      const ks = [...new Set(list.map((z) => z[2]))], cost = () => ks.reduce((a, k) => a + errOf(k) ** 2, 0);
      const set = (x, y) => list.forEach(([g, e]) => { g['x' + e] = x; g['y' + e] = y; });
      const [bx, by] = list.base, cx0 = list[0][0]['x' + list[0][1]], cy0 = list[0][0]['y' + list[0][1]];
      let best = [cx0, cy0], bc = cost() - 1e-9;
      for (const dx of [-mm, 0, mm]) for (const dy of [-mm, 0, mm]) {
        const x = q(bx + dx), y = q(by + dy); set(x, y); const c = cost(); if (c < bc) { bc = c; best = [x, y]; }
      }
      set(best[0], best[1]);
    }
    angErr = 0; segs.forEach((g, k) => { angErr = Math.max(angErr, errOf(k)); });
    for (const pth of d.paths || []) if (!pth.auto) pth.pts = pth.pts.map((v) => ({ x: q(v.x), y: q(v.y) }));
    return { moved, angErr, boards: segs.length };
  }
  function quantizeBuild(mm, deg) {
    commit();
    const res = quantizeIn(design, mm, deg);
    changed();
    flash(`Quantized ${res.boards} boards to ${mm} mm / ${deg}°: biggest move ${res.moved.toFixed(1)} mm, angles within ${res.angErr.toFixed(2)}° of the ${deg}° steps (mm rounding). Ctrl+Z undoes it.`);
    return res;
  }
  function scaledCopy(k) {
    const d = JSON.parse(JSON.stringify(design));
    let x0 = Infinity, y0 = Infinity; for (const p of d.panels) { x0 = Math.min(x0, p.x1, p.x2); y0 = Math.min(y0, p.y1, p.y2); }
    const S = (x, y) => [x0 + (x - x0) * k, y0 + (y - y0) * k];
    for (const p of d.panels) { [p.x1, p.y1] = S(p.x1, p.y1); [p.x2, p.y2] = S(p.x2, p.y2); }
    for (const b of d.boundaries) { [b.x1, b.y1] = S(b.x1, b.y1); [b.x2, b.y2] = S(b.x2, b.y2); }
    for (const g of d.arcs || []) for (const k of ['a', 'm', 'b']) { const [x, y] = S(g[k].x, g[k].y); g[k] = { x, y }; }
    for (const q of d.drivers) { [q.x, q.y] = S(q.x, q.y); }
    for (const pa of d.paths) pa.pts = pa.pts.map((v) => { const [x, y] = S(v.x, v.y); return { x, y }; });
    if (d.autoPaths) { const found = HG.autoPaths(d); const manual = d.paths.filter((q) => !q.auto); d.paths = [...manual, ...found.map((a, i) => ({ id: 9000 + i, name: String.fromCharCode(65 + i), pts: a.pts, loss: 1, auto: true }))]; }
    return d;
  }
  /** Resize the whole side view (boards, drivers, paths; board thickness and width unchanged) until the hump
   *  lands on the target. Longer folds = lower hump. */
  function tuneHump(target) {
    const h0 = R && humpOf(R.f, R.splRaw);
    if (!h0) { flash('No response hump found to tune.'); return; }
    // the hump frequency goes roughly as 1 / size: aim directly, then correct, always tracking the SAME peak
    let best = null, k = clamp(h0.f / target, 0.6, 1.6);
    for (let it = 0; it < 6; it++) {
      const h = humpFor(scaledCopy(k), h0.f / k);
      if (!h) break;
      if (!best || Math.abs(h.f - target) < Math.abs(best.h.f - target)) best = { k, h };
      if (Math.abs(h.f - target) < 0.3) break;
      k = clamp(k * h.f / target, 0.6, 1.6);
    }
    HG.computeJoints(design);   // the trial copies used the same board ids
    if (!best) { flash('Could not tune this design by resizing.'); draw(); return; }
    commit();
    const d = scaledCopy(best.k);
    design.panels = d.panels; design.arcs = d.arcs || []; design.boundaries = d.boundaries; design.paths = d.paths; design.drivers = d.drivers;
    design.drivers.forEach((q) => { if (q.mount === null) delete q.mount; });
    fit(); changed();
    const sz = HG.summary(design, A);
    flash(`Resized ×${best.k.toFixed(3)}: hump ${h0.f.toFixed(1)} → ${best.h.f.toFixed(1)} Hz. Outside now ${fmtL(sz.D)} deep × ${fmtL(sz.H)} high (width unchanged).`);
  }
  // ======================= virtual tuning: target curve + auto-tune re-design =======================
  // design.target = { pts: [[f, dB], ...], keepSize: bool, level: bool }  (dB values are absolute SPL @ 2.83 V)
  function targetAt(f) {
    const P = design.target && design.target.pts; if (!P || P.length < 2) return NaN;
    const q = P.slice().sort((a, b) => a[0] - b[0]);
    if (f <= q[0][0]) return q[0][1];
    if (f >= q[q.length - 1][0]) return q[q.length - 1][1];
    for (let i = 1; i < q.length; i++) if (f <= q[i][0]) { const t = Math.log(f / q[i - 1][0]) / Math.log(q[i][0] / q[i - 1][0]); return q[i - 1][1] + t * (q[i][1] - q[i - 1][1]); }
    return NaN;
  }
  /** Shape-only mode: the target is drawn shifted onto the response (best-fit level), so shapes compare directly. */
  function targetOffset() {
    if (!design.target || design.target.level || !R) return 0;
    const [lo, hi] = targetBand(); let s2 = 0, n = 0;
    R.f.forEach((x, i) => { if (x >= lo && x <= hi) { s2 += R.splRaw[i] - targetAt(x); n++; } });
    return n ? s2 / n : 0;
  }
  function targetBand() { const q = design.target.pts.map((p) => p[0]); return [Math.min(...q), Math.max(...q)]; }
  function targetFromCurrent() {
    if (!R) return;
    const lv = (f) => { const i = R.f.findIndex((x) => x >= f); const a = Math.max(0, i - 3), b = Math.min(R.f.length - 1, i + 3); let s2 = 0; for (let j = a; j <= b; j++) s2 += R.splRaw[j]; return s2 / (b - a + 1); };
    design.target = Object.assign({ keepSize: true, level: false }, design.target || {}, { pts: [25, 32, 40, 50, 63, 80, 100, 125].map((f) => [f, +lv(f).toFixed(1)]) });
  }
  function targetFlat() {
    if (!R) return;
    const band = R.f.map((v, i) => [v, R.splRaw[i]]).filter(([v]) => v >= 40 && v <= 120).map((b) => b[1]).sort((a, b) => a - b);
    const ref = +band[Math.floor(band.length / 2)].toFixed(1);
    design.target = Object.assign({ keepSize: true, level: false }, design.target || {}, { pts: [[30, ref], [40, ref], [60, ref], [80, ref], [100, ref]] });
  }
  /** RMS dB miss between a response and the target over the target's band (shape only: the level offset is free). */
  function targetError(f, spl) {
    const [lo, hi] = targetBand(); const e = [];
    f.forEach((x, i) => { if (x >= lo && x <= hi) e.push(spl[i] - targetAt(x)); });
    if (!e.length) return NaN;
    const off = design.target.level ? 0 : e.reduce((a, b) => a + b, 0) / e.length;
    return Math.sqrt(e.reduce((a, b) => a + (b - off) * (b - off), 0) / e.length);
  }
  // --- pure edits on a design copy (same rules as the editor: joints stay joined, drivers ride on their baffle)
  function slideBoardIn(d, pid, dist) {
    if (!dist) return;
    const P = d.panels.find((q) => q.id === pid); if (!P) return;
    const L = hyp(P.x2 - P.x1, P.y2 - P.y1) || 1, ux = (P.x2 - P.x1) / L, uy = (P.y2 - P.y1) / L, nx = -uy, ny = ux, tP = P.t || d.t, tol = 3;
    const moves = [];
    for (const Q of d.panels) {
      if (Q === P) continue;
      for (const end of [1, 2]) {
        const ex = end === 1 ? Q.x1 : Q.x2, ey = end === 1 ? Q.y1 : Q.y2, ox = end === 1 ? Q.x2 : Q.x1, oy = end === 1 ? Q.y2 : Q.y1;
        const along = (ex - P.x1) * ux + (ey - P.y1) * uy, across = (ex - P.x1) * nx + (ey - P.y1) * ny, tQ = Q.t || d.t;
        if (along < -tQ / 2 - tol || along > L + tQ / 2 + tol || Math.abs(across) > tP / 2 + tol) continue;
        const ql = hyp(ex - ox, ey - oy) || 1, qx = (ex - ox) / ql, qy = (ey - oy) / ql, dot = qx * nx + qy * ny;
        moves.push([Q, end, Math.abs(dot) < 0.15 ? nx * dist : qx * dist / dot, Math.abs(dot) < 0.15 ? ny * dist : qy * dist / dot]);
      }
    }
    // own ends that butt into other boards slide along them
    const endFix = [];
    for (const end of [1, 2]) {
      const ex = end === 1 ? P.x1 : P.x2, ey = end === 1 ? P.y1 : P.y2;
      for (const B of d.panels) {
        if (B === P) continue;
        const Bl = hyp(B.x2 - B.x1, B.y2 - B.y1) || 1, bux = (B.x2 - B.x1) / Bl, buy = (B.y2 - B.y1) / Bl, bnx = -buy, bny = bux;
        const al = (ex - B.x1) * bux + (ey - B.y1) * buy, ac = (ex - B.x1) * bnx + (ey - B.y1) * bny;
        if (al < -tol || al > Bl + tol || Math.abs(ac) > (B.t || d.t) / 2 + tol) continue;
        if (Math.abs(ux * bnx + uy * bny) < 0.15) continue;
        endFix.push({ end, bx: B.x1, by: B.y1, bnx, bny, off: ac }); break;
      }
    }
    const bx0 = P.x1 + nx * dist, by0 = P.y1 + ny * dist;
    const endPt = (end) => {
      const e = endFix.find((q) => q.end === end);
      if (!e) return end === 1 ? [P.x1 + nx * dist, P.y1 + ny * dist] : [P.x2 + nx * dist, P.y2 + ny * dist];
      const t = (e.off - ((bx0 - e.bx) * e.bnx + (by0 - e.by) * e.bny)) / (ux * e.bnx + uy * e.bny);
      return [bx0 + ux * t, by0 + uy * t];
    };
    const [a1, b1] = endPt(1), [a2, b2] = endPt(2);
    for (const [Q, end, mx, my] of moves) { if (end === 1) { Q.x1 += mx; Q.y1 += my; } else { Q.x2 += mx; Q.y2 += my; } }
    P.x1 = a1; P.y1 = b1; P.x2 = a2; P.y2 = b2;
  }
  function syncDriversIn(d) {
    for (const q of d.drivers) {
      if (!q.mount) continue; const p = d.panels.find((r) => r.id === q.mount.pid); if (!p) continue;
      const L = hyp(p.x2 - p.x1, p.y2 - p.y1) || 1, nx = -(p.y2 - p.y1) / L, ny = (p.x2 - p.x1) / L;
      q.x = p.x1 + (p.x2 - p.x1) * q.mount.f; q.y = p.y1 + (p.y2 - p.y1) * q.mount.f; q.nx = nx * q.mount.side; q.ny = ny * q.mount.side;
    }
  }
  function regenPathsIn(d) {
    if (!d.autoPaths) return;
    const manual = d.paths.filter((q) => !q.auto);
    d.paths = [...manual, ...HG.autoPaths(d).map((a, i) => ({ id: 9000 + i, name: String.fromCharCode(65 + manual.length + i), pts: a.pts, loss: 1, auto: true }))];
  }
  let tuneJob = null;
  var tdrag = null;
  function autoTune() {
    if (tuneJob) return;
    if (!design.target || design.target.pts.length < 2) { flash('Set a target curve first (From current or Flat), then drag its handles.'); return; }
    if (!design.drivers.length) { flash('Mount a driver first.'); return; }
    design.drivers.forEach((q) => { if (q.mount === undefined) mountDriver(q); });
    const keepSize = design.target.keepSize !== false;
    const shell = new Set(['top', 'bottom', 'back', 'front']);
    const base = JSON.parse(JSON.stringify(design));
    const params = [];
    for (const p of design.panels) if (!p.arc && !(keepSize && shell.has(roleOf(p)))) params.push({ kind: 'slide', id: p.id, v: 0, step: 24, lo: -260, hi: 260 });
    for (const q of design.drivers) if (q.mount) params.push({ kind: 'drv', id: q.id, v: q.mount.f, step: 0.08, lo: 0.08, hi: 0.92 });
    if (!keepSize) params.push({ kind: 'scale', v: 0, step: 0.05, lo: -0.35, hi: 0.45 });
    const [lo, hi] = targetBand();
    const fr = HC.logFreqs(lo, hi, 34);
    const build = (x) => {
      const d = JSON.parse(JSON.stringify(base));
      const sc = x.find((q) => q.kind === 'scale');
      if (sc && sc.v) {
        const k = Math.exp(sc.v); let x0 = Infinity, y0 = Infinity; d.panels.forEach((p) => { x0 = Math.min(x0, p.x1, p.x2); y0 = Math.min(y0, p.y1, p.y2); });
        d.panels.forEach((p) => { p.x1 = x0 + (p.x1 - x0) * k; p.x2 = x0 + (p.x2 - x0) * k; p.y1 = y0 + (p.y1 - y0) * k; p.y2 = y0 + (p.y2 - y0) * k; });
        (d.arcs || []).forEach((g) => { for (const kk of ['a', 'm', 'b']) g[kk] = { x: x0 + (g[kk].x - x0) * k, y: y0 + (g[kk].y - y0) * k }; });
        d.boundaries.forEach((p) => { p.x1 = x0 + (p.x1 - x0) * k; p.x2 = x0 + (p.x2 - x0) * k; p.y1 = y0 + (p.y1 - y0) * k; p.y2 = y0 + (p.y2 - y0) * k; });
        d.paths.forEach((pa) => { pa.pts = pa.pts.map((v) => ({ x: x0 + (v.x - x0) * k, y: y0 + (v.y - y0) * k })); });
      }
      for (const q of x) if (q.kind === 'slide') slideBoardIn(d, q.id, q.v);
      for (const q of x) if (q.kind === 'drv') { const dr = d.drivers.find((r) => r.id === q.id); if (dr && dr.mount) dr.mount.f = q.v; }
      syncDriversIn(d); regenPathsIn(d);
      return d;
    };
    const cost = (d) => {
      let pen = 0;
      for (const p of d.panels) if (hyp(p.x2 - p.x1, p.y2 - p.y1) < 2 * (p.t || d.t)) pen += 20;
      let AA;
      try { AA = HG.analyse(d, libFn); } catch (e) { return { c: 1e9 }; }
      if (!AA.net || !AA.net.drivers.length) return { c: 1e9 };
      pen += 4 * AA.warnings.length;
      if (d.autoPaths && base.paths.length && !AA.paths.length) pen += 60;
      for (const q of d.drivers) if (driverHits(q, d.panels, d.drivers)) pen += 15;
      const Pp = HC.prepare(AA.net);
      const spl = fr.map((f) => 20 * Math.log10(HC.abs(HC.solveAt(Pp, f).pff) / 2e-5 + 1e-20));
      const err = targetError(fr, spl);
      return { c: err + pen, err, pen };
    };
    commit();
    const x = params.map((q) => ({ ...q }));
    let cur = cost(build(x)); const start = cur;
    tuneJob = { stop: false, evals: 1, best: cur, start, x };
    let order = [], oi = 0, improved = false, shown = 0;
    const MAX = 420, t0 = performance.now();
    const status = () => { const el = $('tuneStatus'); if (el) el.textContent = `Trying designs… ${tuneJob.evals} tried · target miss ${isFinite(start.err) ? start.err.toFixed(2) : '–'} → ${isFinite(cur.err) ? cur.err.toFixed(2) : '–'} dB${cur.pen ? ' (+penalties)' : ''}`; };
    const show = () => { const d = build(x); design.panels = d.panels; design.arcs = d.arcs || []; design.boundaries = d.boundaries; design.paths = d.paths; design.drivers = d.drivers; changed(); shown = tuneJob.evals; };
    const finish = (why) => {
      HG.computeJoints(design);
      show();
      const msg = `Auto-tune ${why}: target miss ${start.err.toFixed(2)} → ${cur.err.toFixed(2)} dB RMS after ${tuneJob.evals} designs (${((performance.now() - t0) / 1000).toFixed(0)} s). Undo reverts it.`;
      tuneJob = null; refreshLegend(); flash(msg); const el = $('tuneStatus'); if (el) el.textContent = msg;
    };
    const step = () => {
      if (!tuneJob) return;
      if (tuneJob.stop) return finish('stopped');
      const tEnd = performance.now() + 60;
      while (performance.now() < tEnd) {
        if (oi >= order.length) {                       // new pass: random order; shrink steps after a pass with no gain
          if (order.length && !improved) { let any = false; x.forEach((q) => { q.step /= 2; if ((q.kind === 'slide' && q.step >= 2) || (q.kind !== 'slide' && q.step >= 0.006)) any = true; }); if (!any) return finish('converged'); }
          order = x.map((_, i) => i).sort(() => Math.random() - 0.5); oi = 0; improved = false;
        }
        const q = x[order[oi++]];
        for (const sg of [1, -1]) {
          const old = q.v, nv = clamp(old + sg * q.step, q.lo, q.hi);
          if (nv === old) continue;
          q.v = nv; const c2 = cost(build(x)); tuneJob.evals++;
          if (c2.c < cur.c - 1e-3) { cur = c2; improved = true; break; }
          q.v = old;
        }
        if (tuneJob.evals >= MAX) return finish('finished');
      }
      status();
      if (tuneJob.evals - shown > 30) show();
      setTimeout(step, 0);
    };
    refreshLegend(); status(); setTimeout(step, 30);
  }
  function groupDelay(f, H) {
    // take the DSP delay out before unwrapping (a long delay wraps the phase faster than the frequency grid) and add it back
    const tau = (dspOf(design).delay || 0) / 1000;
    const ph = H.map((h, i) => Math.atan2(h.i, h.r) + 2 * Math.PI * f[i] * tau);
    for (let i = 1; i < ph.length; i++) { let d = ph[i] - ph[i - 1]; while (d > Math.PI) { ph[i] -= 2 * Math.PI; d -= 2 * Math.PI; } while (d < -Math.PI) { ph[i] += 2 * Math.PI; d += 2 * Math.PI; } }
    return f.map((_, i) => { const a = Math.max(0, i - 1), b = Math.min(f.length - 1, i + 1); return -(ph[b] - ph[a]) / (2 * Math.PI * (f[b] - f[a])) * 1000 + tau * 1000; });
  }

  // transient (linear grid + IFFT), computed in slices so the UI stays live
  function fft(re, im, invFlag) {
    const n = re.length;
    for (let i = 1, j = 0; i < n; i++) { let bit = n >> 1; for (; j & bit; bit >>= 1) j ^= bit; j ^= bit; if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; } }
    for (let len = 2; len <= n; len <<= 1) {
      const ang = 2 * Math.PI / len * (invFlag ? 1 : -1), wr = Math.cos(ang), wi = Math.sin(ang);
      for (let i = 0; i < n; i += len) {
        let cr = 1, ci = 0;
        for (let k = 0; k < len / 2; k++) {
          const a = i + k, b = a + len / 2;
          const tr = re[b] * cr - im[b] * ci, ti = re[b] * ci + im[b] * cr;
          re[b] = re[a] - tr; im[b] = im[a] - ti; re[a] += tr; im[a] += ti;
          const ncr = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = ncr;
        }
      }
    }
    if (invFlag) for (let i = 0; i < n; i++) { re[i] /= n; im[i] /= n; }
  }
  let tTimer = null;
  function scheduleTransient() {
    clearTimeout(tTimer);
    if (!A || !A.net || !A.net.drivers.length) return;
    const myGen = gen;
    tTimer = setTimeout(() => {
      // as far up as the SPL graph's range (and a quarter past it, faded out): 0.5 Hz steps up to 1 kHz, 1 Hz beyond
      const fEnd = Math.min(20000, fRange()[1]), fTop = Math.min(24000, fEnd * 1.25);
      let fs = 4096; while (fs < 2.2 * fTop) fs *= 2;
      const N = fEnd <= 1000 ? 2 * fs : fs, df = fs / N, half = N / 2, fFade = fEnd <= 1000 ? Math.min(800, fEnd) : fEnd;
      const Pp = HC.prepare(A.net);
      const Hre = new Float64Array(N), Him = new Float64Array(N);
      // the Decay tab: every cabinet together at the mic (each with its own DSP and amp, in the room with its panels)
      const others = micOn() && proj.cabs.length > 1 ? proj.cabs.filter((d, i) => i !== proj.active && d && !d.hidden).map((d) => ({ d, c: cabSetup(d) })).filter((o) => o.c) : [];
      const all = others.length > 0, ka = all ? kAmp() : 1, mainOn = !design.hidden;
      const Sre = all ? new Float64Array(N) : null, Sim = all ? new Float64Array(N) : null;
      const irOf = (Re, Im) => { for (let i = 1; i < half; i++) { Re[N - i] = Re[i]; Im[N - i] = -Im[i]; } const re = Float64Array.from(Re), im = Float64Array.from(Im); fft(re, im, true); return Array.from(re); };
      let k = 1;
      const step = () => {
        if (myGen !== gen) return;
        const end = Math.min(half, k + 300);
        for (; k < end; k++) {
          const f = k * df;
          if (f > fTop) break;
          const s = solveCab(Pp, f, design);
          let p = HC.mul(curGeo ? micP(s, curGeo, f) : HC.scl(s.pff, copiesOf(design)), xoverH(f));
          const taper = f > fFade ? 0.5 * (1 + Math.cos(Math.PI * (f - fFade) / (fTop - fFade))) : 1;
          Hre[k] = p.r * taper; Him[k] = p.i * taper;
          if (all) {
            let sr = mainOn ? p.r * ka : 0, si = mainOn ? p.i * ka : 0;
            for (const { d, c } of others) {
              const s2 = solveCab(c.P2, f, d), q = HC.scl(HC.mul(c.geo ? micP(s2, c.geo, f) : HC.scl(s2.pff, copiesOf(d)), HC.dspH(c.dsp, f)), c.k);
              sr += q.r; si += q.i;
            }
            Sre[k] = sr * taper; Sim[k] = si * taper;
          }
        }
        if (k < half && k * df <= fTop) { setTimeout(step, 0); return; }
        const ir = irOf(Hre, Him);
        const stp = []; let acc = 0; for (const v of ir) { acc += v; stp.push(acc); }
        T = { fs, N, ir, step: stp, all: all ? others.length + (mainOn ? 1 : 0) : 0 };
        T.decayIr = all ? irOf(Sre, Sim) : ir;
        T.csd = computeCSD(T.decayIr, fs, decayMs());
        drawChart(); refreshLegend();
      };
      if (room && (curGeo || others.some((o) => o.c.geo))) {
        if (gpuStarting()) return;
        const fl = []; for (let kk = 1; kk < half && kk * df <= fTop; kk++) fl.push(kk * df);
        let wait = 0; const again = () => { if (myGen === gen && --wait === 0) step(); };
        for (const g of [curGeo, ...others.map((o) => o.c.geo)]) if (g && gpuRoom(g, fl, again, [null]) === 'pending') wait++;
        if (wait) return;
      }
      step();
    }, 120);
  }
  const decayMs = () => Math.max(20, Math.min(1000, +UI.decayMs || 120));   // the Decay tab's time range
  function computeCSD(ir, fs, rangeMs = decayMs()) {
    const win = Math.round(0.4 * fs); let NF = 8192; while (NF < win) NF *= 2;   // a 0.4 s window, whatever the sample rate
    const slices = [], nSl = 60, tStep = rangeMs / 1000 / (nSl - 1);   // 60 slices over the range
    let ref = 0;
    for (let s = 0; s < nSl; s++) {
      const t0 = Math.round(s * tStep * fs);
      const re = new Float64Array(NF), im = new Float64Array(NF);
      for (let i = 0; i < win && t0 + i < ir.length; i++) {
        const w = i > win * 0.7 ? 0.5 * (1 + Math.cos(Math.PI * (i - win * 0.7) / (win * 0.3))) : 1;
        re[i] = ir[t0 + i] * w;
      }
      fft(re, im, false);
      const mag = new Float64Array(NF / 2);
      for (let i = 0; i < NF / 2; i++) mag[i] = Math.hypot(re[i], im[i]);
      if (s === 0) ref = Math.max(...mag.slice(1, Math.round(400 / (fs / NF))));
      slices.push(mag);
    }
    return { slices, ref, df: fs / NF, tStep, fMax: fs / 2.2 };
  }

  // ---------------------------------------------------------------- tools / interaction state
  const TOOLS = [
    { id: 'select', key: 'V', name: 'Select & move', icon: '<path d="M5 3l12 8-5 1 3 6-2 1-3-6-4 4z" fill="currentColor"/>' },
    { id: 'panel', key: 'P', name: 'Panel (3/4" board)', icon: '<rect x="3" y="9" width="18" height="6" rx="1" fill="none" stroke="currentColor" stroke-width="2"/>' },
    { id: 'fabric', key: 'T', name: 'Acoustically transparent wall: a speaker grille or fabric face that sound passes through (line it with the Fiberglass tool)', icon: '<rect x="3" y="9" width="18" height="6" rx="1" fill="none" stroke="currentColor" stroke-width="1.6" stroke-dasharray="2.5 2"/><path d="M6 12h2M11 12h2M16 12h2" stroke="currentColor" stroke-width="1.4"/>' },
    { id: 'arc', key: 'C', name: 'Curved board (bent ply)', icon: '<path d="M4 19 C5 9, 11 5, 20 5" fill="none" stroke="currentColor" stroke-width="3"/>' },
    { id: 'box', key: 'R', name: 'Box shell', icon: '<rect x="4" y="4" width="16" height="16" fill="none" stroke="currentColor" stroke-width="3"/>' },
    { id: 'path', key: 'A', name: 'Air path', icon: '<path d="M4 18 C4 6, 12 6, 12 12 S 20 18, 20 6" fill="none" stroke="currentColor" stroke-width="2" stroke-dasharray="3 2"/><path d="M17 7l3-2 1 4" fill="none" stroke="currentColor" stroke-width="2"/>' },
    { id: 'driver', key: 'D', name: 'Driver', icon: '<path d="M4 6h3l6 4v4l-6 4H4z M13 10h4v4h-4z" fill="none" stroke="currentColor" stroke-width="2"/>' },
    { id: 'fiber', key: 'G', name: 'Fiberglass: click inside a chamber to fill it, or on a board face to line it', icon: '<path d="M3 8c2-3 4 3 6 0s4 3 6 0 4 3 6 0M3 14c2-3 4 3 6 0s4 3 6 0 4 3 6 0" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>' },
  ];
  let tool = 'select', sel = [], hover = null, drag = null, draft = null, mouse = { x: 0, y: 0, wx: 0, wy: 0 }, snapInfo = null, align = 'center', spaceDown = false;
  const HINTS = {
    select: 'Drag a board end and the ends joined to it follow (Shift: that end only) · middle = move · between = slide sideways · right-click a corner (joint) or a driver (mounting) · Shift-drag box-selects · Del deletes',
    panel: 'Click-drag (or click, click) to draw a board · snaps to corners, faces and grid · X switches which face you draw · Shift frees the angle',
    arc: 'Click the start of the curved board, click its end, then move to bend it and click · drag its ends or the round middle handle later · Esc cancels',
    box: 'Drag the outside corners of the cabinet · four boards are placed inside that outline',
    path: 'Click through the middle of the air channel from the throat/closed end to the mouth · Enter or double-click to finish · Esc cancels',
    driver: 'Click on a board to mount a driver there · it faces the side you clicked · F flips it',
    boundary: 'Draw a line that seals off a chamber without adding wood (e.g. to split one volume into two)',
  };
  // Rhino mode: prompts are on the command line, so the chip over the drawing stays empty (hidden) while selecting
  const HINTS_RH = { select: '' };
  const hintOf = (t) => (RH() && HINTS_RH[t] != null ? HINTS_RH[t] : HINTS[t]);
  // Rhino mode: the toolbar starts the matching command (Line and Rectangle ask for points; the others use the tool)
  const TOOLCMD = { panel: 'Line', arc: 'Arc', box: 'Rectangle', path: 'AirPath', driver: 'Driver', boundary: 'Divider' };
  const CMDTOOL = { Line: 'panel', Polyline: 'panel', Rectangle: 'box' };
  function pickTool(id) {
    if (!RH()) { setTool(id); return; }
    if (id === 'select') { cmdCancel(true); setTool('select'); } else runCmd(TOOLCMD[id]);
  }
  function markTool() { const on = (cmd && CMDTOOL[cmd.name]) || tool; document.querySelectorAll('#tools [data-tool]').forEach((b) => b.classList.toggle('on', b.dataset.tool === on)); }
  function setTool(t) { tool = t; draft = null; renderTools(); $('hint').textContent = hintOf(t); draw(); }
  function renderTools() {
    const el = $('tools');
    el.innerHTML = TOOLS.map((t) => `<button class="${tool === t.id ? 'on' : ''}" data-tool="${t.id}" title="${t.name} (${RH() ? (TOOLCMD[t.id] || 'Esc') : t.key})" aria-label="${t.name}"><svg viewBox="0 0 24 24">${t.icon}</svg></button>`).join('') +
      '<hr><button data-act="fit" title="Zoom to fit (0)" aria-label="Zoom to fit"><svg viewBox="0 0 24 24"><path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5" fill="none" stroke="currentColor" stroke-width="2"/></svg></button>' +
      `<button data-act="autopath" class="${design && design.autoPaths ? 'on' : ''}" title="Find air paths automatically (${design && design.autoPaths ? 'on' : 'off'})" aria-label="Automatic air paths"><svg viewBox="0 0 24 24"><path d="M4 19c3-9 6-12 16-14" fill="none" stroke="currentColor" stroke-width="2" stroke-dasharray="3 2"/><path d="M15 15l2 2 4-5" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="4" cy="19" r="2" fill="currentColor"/></svg></button>` +
      '<button data-act="center" title="Centre all paths in their channels" aria-label="Centre paths"><svg viewBox="0 0 24 24"><path d="M3 5h18M3 19h18M6 12h12" stroke="currentColor" stroke-width="2"/></svg></button>' +
      `<button data-act="v3d" class="${layoutNow() !== '2d' ? 'on' : ''}" title="3-D view beside the drawing" aria-label="3-D view" aria-pressed="${layoutNow() !== '2d'}"><svg viewBox="0 0 24 24"><path d="M12 3l8 4.5v9L12 21l-8-4.5v-9z M4 7.5l8 4.5 8-4.5 M12 12v9" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></svg></button>` +
      `<button data-act="help" class="helpbtn ${helpOpen ? 'on' : ''}" title="How to use it (?)" aria-label="Help" aria-expanded="${helpOpen}"><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9.5" fill="none" stroke="currentColor" stroke-width="2"/><path d="M9.2 9.3a2.9 2.9 0 1 1 4.3 2.5c-.9.5-1.5 1.1-1.5 2.2" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><circle cx="12" cy="17.3" r="1.3" fill="currentColor"/></svg></button>`;
    el.querySelectorAll('[data-tool]').forEach((b) => b.onclick = () => pickTool(b.dataset.tool));
    el.querySelector('[data-act=v3d]').onclick = () => setLayout(layoutNow() === '2d' ? 'split' : '2d');
    markTool();
    el.querySelector('[data-act=fit]').onclick = () => { fit(); draw(); };
    el.querySelector('[data-act=autopath]').onclick = () => { commit(); design.autoPaths = !design.autoPaths; design.autoMute = []; renderTools(); changed(); flash(design.autoPaths ? 'Air paths are found automatically from the boards.' : 'Automatic air paths off — draw paths with the path tool (A).'); };
    el.querySelector('[data-act=center]').onclick = () => { commit(); design.paths.forEach(centerPath); changed(); };
    el.querySelector('[data-act=help]').onclick = () => setHelp(!helpOpen);
  }
  // ---- help panel (slides out over the left of the drawing)
  let helpOpen = false;
  function setHelp(on) {
    helpOpen = !!on; $('helpPanel').hidden = !helpOpen; LS.set('shl.helpSeen', '1');
    const b = document.querySelector('#tools [data-act=help]'); if (b) { b.classList.toggle('on', helpOpen); b.setAttribute('aria-expanded', String(helpOpen)); }
    if (helpOpen) $('helpPanel').querySelector('.helpbody').scrollTop = 0;
  }

  // ---------------------------------------------------------------- snapping
  function quadsOf(exclude) {
    return design.panels.filter((p) => !exclude || !exclude.has(p.id)).map((p) => ({ p, q: HG.panelQuad(p, design.t) }));
  }
  function nearestOnSeg(px, py, a, b) {
    const ex = b.x - a.x, ey = b.y - a.y, L2 = ex * ex + ey * ey;
    let u = L2 ? ((px - a.x) * ex + (py - a.y) * ey) / L2 : 0; u = clamp(u, 0, 1);
    return { x: a.x + ex * u, y: a.y + ey * u, u };
  }
  function lineIntersect(p, d, a, b) { // line p + t d with segment a-b
    const ex = b.x - a.x, ey = b.y - a.y, den = d.x * ey - d.y * ex;
    if (Math.abs(den) < 1e-9) return null;
    const wx = a.x - p.x, wy = a.y - p.y, u = (wx * d.y - wy * d.x) / den;
    if (u < -1e-6 || u > 1 + 1e-6) return null;
    return { x: a.x + ex * u, y: a.y + ey * u };
  }
  /** Where the pointer lands. Classic: the 0/45/90° "magnet" unless opt.free. Rhino mode: Osnap, Grid Snap and Ortho come
   *  from the status bar (Shift flips Ortho), and a typed distance or angle constrains the point relative to opt.from. */
  function snap(wx, wy, opt = {}) {
    if (!RH()) return snap0(wx, wy, opt, gridStep(), null);
    const o = { ...opt, free: true, noObjects: opt.noObjects || !UI.osnap };
    let axis = null;
    if (o.from) {
      const dx = wx - o.from.x, dy = wy - o.from.y;
      if (rh.ang != null) { const ux = Math.cos(rh.ang) * MX(), uy = Math.sin(rh.ang), sg = Math.sign(dx * ux + dy * uy) || 1; axis = { x: ux * sg, y: uy * sg }; }
      else if (UI.ortho !== mods.shift) axis = Math.abs(dx) >= Math.abs(dy) ? { x: Math.sign(dx) || 1, y: 0 } : { x: 0, y: Math.sign(dy) || 1 };
      else if (!mods.alt) axis = squareLock(dx, dy);   // Ortho off: still lock when within 2 degrees of square (Alt frees it)
    }
    if (axis) { const L = (wx - o.from.x) * axis.x + (wy - o.from.y) * axis.y; wx = o.from.x + axis.x * L; wy = o.from.y + axis.y * L; }   // object snaps are looked for along the locked line
    let s = snap0(wx, wy, o, UI.gsnap ? gridStep() : 0.01, axis);
    if (o.from && rh.ang != null) { const L = (s.x - o.from.x) * axis.x + (s.y - o.from.y) * axis.y; s = { x: o.from.x + axis.x * L, y: o.from.y + axis.y * L, kind: s.kind }; }
    if (o.from && rh.dist != null) {
      let dx = s.x - o.from.x, dy = s.y - o.from.y, L = hyp(dx, dy);
      if (L < 1e-6) { dx = wx - o.from.x; dy = wy - o.from.y; L = hyp(dx, dy) || 1; }
      s = { x: o.from.x + dx / L * rh.dist, y: o.from.y + dy / L * rh.dist, kind: 'dist' };
    }
    return s;
  }
  /** A direction within 2 degrees of horizontal or vertical (so 88 to 92 degrees, or -2 to 2) snaps to exactly square:
   *  returns that unit direction, or null. Holding the key that frees the angle (Shift while drawing, Alt on an end) skips it. */
  function squareLock(dx, dy) {
    if (!dx && !dy) return null;
    const ang = Math.atan2(dy, dx), q = Math.round(ang / (Math.PI / 2)) * (Math.PI / 2);
    return Math.abs(ang - q) <= 2 * Math.PI / 180 ? { x: Math.round(Math.cos(q)), y: Math.round(Math.sin(q)) } : null;
  }
  function snap0(wx, wy, opt, g, axis) {
    const tol = 11 / view.k;
    const quads = quadsOf(opt.exclude);
    let best = null;
    const consider = (x, y, kind, pri) => { const d = hyp(x - wx, y - wy); if (d < tol && (!best || pri < best.pri || (pri === best.pri && d < best.d))) best = { x, y, kind, pri, d }; };
    if (!opt.noObjects) {
      for (const { p, q } of quads) { for (const c of q) consider(c.x, c.y, 'corner', 0); consider(p.x1, p.y1, 'end', 0); consider(p.x2, p.y2, 'end', 0); consider((p.x1 + p.x2) / 2, (p.y1 + p.y2) / 2, 'mid', 1); }
      for (const b of design.boundaries) { consider(b.x1, b.y1, 'end', 0); consider(b.x2, b.y2, 'end', 0); }
    }
    if (best) return best;
    // orthogonal lock from an anchor
    let ortho = axis;
    if (!ortho && opt.from && !opt.free) {
      // a narrow magnetic band, not a wide cone: the cursor has to sit within ~5 screen px of the straight (0/45/90 deg)
      // line AND within 2.5 deg of it, so a long board leaves the lock with a small sideways nudge (Alt turns it off)
      const dx = wx - opt.from.x, dy = wy - opt.from.y, ang = Math.atan2(dy, dx), st = Math.PI / 4;
      const a2 = Math.round(ang / st) * st, ux = Math.cos(a2), uy = Math.sin(a2);
      const off = Math.abs(dx * uy - dy * ux) * view.k;
      const sq = squareLock(dx, dy);   // within 2 degrees of square (88 to 92 degrees): always lock to it
      if (sq) ortho = sq;
      else if (off < 5 && Math.abs(ang - a2) < 2.5 * Math.PI / 180) ortho = { x: ux, y: uy };
    }
    if (!opt.noObjects) {
      for (const { q } of quads) for (const [a, b] of HG.quadEdges(q)) {
        if (ortho) { const ip = lineIntersect(opt.from, ortho, a, b); if (ip) consider(ip.x, ip.y, 'face', 2); }
        if (!axis) { const n = nearestOnSeg(wx, wy, a, b); consider(n.x, n.y, 'face', 3); }   // a hard lock only takes faces where they cross the locked line
      }
    }
    if (best) return best;
    if (ortho) {
      const dx = wx - opt.from.x, dy = wy - opt.from.y; let L = dx * ortho.x + dy * ortho.y;
      L = Math.round(L / g) * g;
      return { x: opt.from.x + ortho.x * L, y: opt.from.y + ortho.y * L, kind: 'ortho' };
    }
    if (opt.from && !opt.noRound) {
      const dx = wx - opt.from.x, dy = wy - opt.from.y, L0 = hyp(dx, dy) || 1, L = Math.max(g, Math.round(L0 / g) * g);
      return { x: opt.from.x + dx / L0 * L, y: opt.from.y + dy / L0 * L, kind: 'length' };
    }
    return { x: Math.round(wx / g) * g, y: Math.round(wy / g) * g, kind: 'grid' };
  }

  // ---------------------------------------------------------------- hit testing
  function hit(wx, wy) {
    const tol = 8 / view.k;
    // handles of selected things first
    for (const s of sel) {
      if (s.t === 'arc') { const g = (design.arcs || []).find((q) => q.id === s.id); if (g) { const mm = arcMid(g); for (const [k, v] of [['a', g.a], ['b', g.b], ['m', mm]]) if (hyp(v.x - wx, v.y - wy) < tol * 1.3) return { t: 'arcpt', id: g.id, k }; } }
      if (s.t === 'panel') { const p = design.panels.find((q) => q.id === s.id); if (!p) continue; if (hyp(p.x1 - wx, p.y1 - wy) < tol) return { t: 'pend', id: p.id, end: 1 }; if (hyp(p.x2 - wx, p.y2 - wy) < tol) return { t: 'pend', id: p.id, end: 2 }; }
      if (s.t === 'boundary') { const p = design.boundaries.find((q) => q.id === s.id); if (!p) continue; if (hyp(p.x1 - wx, p.y1 - wy) < tol) return { t: 'bend', id: p.id, end: 1 }; if (hyp(p.x2 - wx, p.y2 - wy) < tol) return { t: 'bend', id: p.id, end: 2 }; }
    }
    for (const p of design.paths) for (let i = 0; i < p.pts.length; i++) if (hyp(p.pts[i].x - wx, p.pts[i].y - wy) < tol) return { t: 'vert', id: p.id, i };
    { // board / divider ends anywhere near the pointer (nearest wins, so the right end of a corner gets picked)
      let best = null;
      for (const g of design.arcs || []) for (const k of ['a', 'b']) { const d = hyp(g[k].x - wx, g[k].y - wy); if (d < tol && (!best || d < best.d)) best = { t: 'arcpt', id: g.id, k, d }; }
      for (const [t, list] of [['pend', design.panels.filter((q) => !q.arc)], ['bend', design.boundaries]]) for (const p of list) for (const end of [1, 2]) {
        const d = hyp((end === 1 ? p.x1 : p.x2) - wx, (end === 1 ? p.y1 : p.y2) - wy);
        if (d < tol && (!best || d < best.d)) best = { t, id: p.id, end, zone: 'end', d };
      }
      if (best) { delete best.d; return best; }
    }
    // the wood itself always grabs the board (so a baffle can be moved even where its woofer is drawn);
    // a driver is grabbed by its cone, basket or magnet, off the board
    const onWood = design.panels.some((p) => HG.pointInQuad(HG.panelQuad({ ...p, t: (p.t || design.t) + 2 / view.k }, design.t), wx, wy));
    if (!onWood) for (const d of design.drivers) {
      if (hyp(d.x - wx, d.y - wy) < Math.max(tol * 2, 30)) return { t: 'driver', id: d.id };
      // anywhere on the drawn driver body (cone, basket, magnet) grabs it too
      const loc = driverLocal(d);
      if (loc.outline ? inPoly(driverWorld(d, loc.outline), wx, wy) : [loc.flange, loc.basket, loc.magnet, loc.cone].some((a) => HG.pointInQuad(driverWorld(d, a), wx, wy))) return { t: 'driver', id: d.id };
    }
    for (const p of design.paths) for (let i = 1; i < p.pts.length; i++) { const n = nearestOnSeg(wx, wy, p.pts[i - 1], p.pts[i]); if (hyp(n.x - wx, n.y - wy) < tol * 0.8) return { t: 'path', id: p.id, seg: i }; }
    for (const b of design.boundaries) { const n = nearestOnSeg(wx, wy, { x: b.x1, y: b.y1 }, { x: b.x2, y: b.y2 }); if (hyp(n.x - wx, n.y - wy) < tol) return { t: 'boundary', id: b.id }; }
    for (let i = design.panels.length - 1; i >= 0; i--) {
      const p = design.panels[i]; const q = HG.panelQuad({ ...p, t: (p.t || design.t) + 6 / view.k }, design.t);
      if (!HG.pointInQuad(q, wx, wy)) continue;
      if (p.arc) return { t: 'arc', id: p.arc };
      // zones along the board: ends (free end move), centre 35–65 % (free move), the rest (slide perpendicular)
      const L = hyp(p.x2 - p.x1, p.y2 - p.y1) || 1, u = ((wx - p.x1) * (p.x2 - p.x1) + (wy - p.y1) * (p.y2 - p.y1)) / (L * L);
      const Lpx = L * view.k, endPx = Math.min(Lpx * 0.15, 40);
      if (u * Lpx <= Math.max(endPx, 8)) return { t: 'pend', id: p.id, end: 1, zone: 'end' };
      if ((1 - u) * Lpx <= Math.max(endPx, 8)) return { t: 'pend', id: p.id, end: 2, zone: 'end' };
      if (Lpx < 60 || (u >= 0.35 && u <= 0.65)) return { t: 'panel', id: p.id, zone: 'center' };
      return { t: 'panel', id: p.id, zone: 'perp', u };
    }
    return null;
  }
  const isSel = (t, id) => sel.some((s) => s.t === t && s.id === id);

  // ---------------------------------------------------------------- path centring
  function centerPath(p) {
    const quads = design.panels.map((q) => HG.panelQuad(q, design.t));
    const walls = []; quads.forEach((q) => walls.push(...HG.quadEdges(q)));
    for (let it = 0; it < 3; it++) {
      for (let i = 0; i < p.pts.length; i++) {
        const a = p.pts[Math.max(0, i - 1)], b = p.pts[i], c = p.pts[Math.min(p.pts.length - 1, i + 1)];
        let tx, ty;
        if (i === 0) { tx = c.x - b.x; ty = c.y - b.y; } else if (i === p.pts.length - 1) { tx = b.x - a.x; ty = b.y - a.y; }
        else { const l1 = hyp(b.x - a.x, b.y - a.y) || 1, l2 = hyp(c.x - b.x, c.y - b.y) || 1; tx = (b.x - a.x) / l1 + (c.x - b.x) / l2; ty = (b.y - a.y) / l1 + (c.y - b.y) / l2; }
        const tl = hyp(tx, ty) || 1; tx /= tl; ty /= tl;
        const nx = -ty, ny = tx;
        if (quads.some((q) => HG.pointInQuad(q, b.x, b.y))) continue;
        const dl = HG.castRay(walls, b.x, b.y, nx, ny), dr = HG.castRay(walls, b.x, b.y, -nx, -ny);
        if (isFinite(dl) && isFinite(dr) && dl < 4000 && dr < 4000) { const sh = (dl - dr) / 2; b.x += nx * sh; b.y += ny * sh; b.x = Math.round(b.x * 10) / 10; b.y = Math.round(b.y * 10) / 10; }
      }
    }
  }

  // ---------------------------------------------------------------- pointer handling
  function pt(e) { const r = cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; }
  cv.addEventListener('contextmenu', (e) => e.preventDefault());
  cv.addEventListener('pointerdown', (e) => {
    try { cv.setPointerCapture(e.pointerId); } catch (err) { }
    const [sx, sy] = pt(e), [wx, wy] = s2w(sx, sy);
    mouse = { x: sx, y: sy, wx, wy };
    closeCtx(); setActiveVp('2d');
    if (e.button === 1 || e.button === 2 || spaceDown) { drag = { kind: 'pan', sx, sy, tx: view.tx, ty: view.ty, click: true, button: e.button }; return; }
    if (RH() && cmdWantsPoint()) { cmdGotPoint(cmdPoint(wx, wy)); return; }   // a running command is asking for a point
    if (micOn() && !danceOn() && e.button === 0) { const [mx, my] = w2s(proj.mic.x, proj.mic.y); if (Math.hypot(sx - mx, sy - (my + 6)) < 15) { drag = { kind: 'mic', moved: false }; draw(); return; } }
    if (micOn() && e.button === 0 && room && room.ceil) { const [, cys] = w2s(0, room.yc); if (Math.abs(sy - cys) < 7) { drag = { kind: 'ceil' }; cv.style.cursor = 'ns-resize'; draw(); return; } }
    if (micOn() && e.button === 0 && room && room.wall) { const [wxs, wys] = w2s(room.xw, room.yf); if (Math.abs(sx - wxs) < 7 && (!room.floor || sy <= wys + 4)) { drag = { kind: 'wall' }; cv.style.cursor = 'ew-resize'; draw(); return; } }
    if (tool === 'select') {
      const h = hit(wx, wy), picking = RH() && !!(cmd && cmd.step && cmd.step.select);
      if (!h) {
        if (RH()) drag = { kind: 'marquee', wx, wy, x2: wx, y2: wy, rhino: true, add: e.shiftKey || picking, sub: e.ctrlKey || e.metaKey };   // window / crossing box
        else if (e.shiftKey) drag = { kind: 'marquee', wx, wy, x2: wx, y2: wy };
        else { sel = []; drag = { kind: 'pan', sx, sy, tx: view.tx, ty: view.ty, click: true }; refreshSide(); }
        draw(); return;
      }
      if (RH()) {   // Ctrl-click removes, Shift-click adds, and dragging one of several selected things moves them all
        const st = selOf(h);
        if (e.ctrlKey || e.metaKey) { sel = sel.filter((q) => !(q.t === st.t && q.id === st.id)); refreshSide(); draw(); return; }
        if (e.shiftKey || picking) {
          if (!isSel(st.t, st.id)) sel = [...sel, st];
          refreshSide();
          if (picking) { draw(); return; }
          // Shift-click adds to the selection, and a drag that follows still works: several things move together
          // (Shift keeps the move square); a single board falls through to its normal grab, with Ortho flipped.
          if (sel.length > 1) { commit(); drag = moveDrag(wx, wy); draw(); return; }
        }
        if (sel.length > 1 && isSel(st.t, st.id)) { commit(); drag = moveDrag(wx, wy); refreshSide(); draw(); return; }
      }
      commit();
      if (h.t === 'arcpt') { sel = [{ t: 'arc', id: h.id }]; drag = { kind: 'arcpt', id: h.id, k: h.k }; refreshSide(); draw(); return; }
      if (h.t === 'arc') { sel = [{ t: 'arc', id: h.id }]; const g = design.arcs.find((q) => q.id === h.id); drag = { kind: 'arcmove', id: h.id, wx, wy, orig: JSON.parse(JSON.stringify(g)), moved: false }; refreshSide(); draw(); return; }
      if (h.t === 'pend' || h.t === 'bend') {
        const st = h.t === 'pend' ? 'panel' : 'boundary';
        if (!isSel(st, h.id)) { sel = [{ t: st, id: h.id }]; refreshSide(); }
        const arr0 = h.t === 'pend' ? design.panels : design.boundaries, p0 = arr0.find((q) => q.id === h.id);
        const ex = h.end === 1 ? p0.x1 : p0.x2, ey = h.end === 1 ? p0.y1 : p0.y2;
        drag = { kind: h.t, id: h.id, end: h.end, ex, ey, joints: jointEnds(h.t, h.id, h.end) }; return;
      }
      if (h.t === 'panel' && h.zone === 'perp') { sel = [{ t: 'panel', id: h.id }]; drag = startPerp(h.id, wx, wy); refreshSide(); draw(); return; }
      if (h.t === 'vert') { sel = [{ t: 'path', id: h.id }]; drag = { kind: 'vert', id: h.id, i: h.i }; refreshSide(); return; }
      if (h.t === 'driver') { if (!isSel('driver', h.id)) sel = e.shiftKey ? [...sel, { t: 'driver', id: h.id }] : [{ t: 'driver', id: h.id }]; const dd = design.drivers.find((q) => q.id === h.id), gl = hyp(dd.nx, dd.ny) || 1;
        const along = ((wx - dd.x) * dd.nx + (wy - dd.y) * dd.ny) / gl;           // + = in front of the cone
        const snap0 = { x: dd.x, y: dd.y, nx: dd.nx, ny: dd.ny, mount: dd.mount ? { ...dd.mount } : dd.mount };
        drag = { kind: 'driver', id: h.id, rel: along > 0 ? -1 : 1, flipped: false, good: snap0, bad: null }; refreshSide(); return; }
      const t = h.t;
      if (!isSel(t, h.id)) sel = e.shiftKey ? [...sel, { t, id: h.id }] : [{ t, id: h.id }];
      drag = moveDrag(wx, wy);
      refreshSide(); draw(); return;
    }
    if (tool === 'panel' || tool === 'boundary' || tool === 'fabric') {
      const s = snap(wx, wy);
      if (!draft) draft = { kind: tool === 'fabric' ? 'panel' : tool, fabric: tool === 'fabric', x1: s.x, y1: s.y, x2: s.x, y2: s.y, down: true };
      else { finishLine(); }
      draw(); return;
    }
    if (tool === 'arc') {
      if (!draft) { const s = snap(wx, wy); draft = { kind: 'arc', stage: 1, a: { x: s.x, y: s.y }, b: { x: s.x, y: s.y } }; }
      else if (draft.stage === 1) { if (hyp(draft.b.x - draft.a.x, draft.b.y - draft.a.y) * view.k > 10) { draft.stage = 2; draft.m = { x: (draft.a.x + draft.b.x) / 2, y: (draft.a.y + draft.b.y) / 2 }; } }
      else {
        commit(); const g = { id: nid(), a: draft.a, m: draft.m, b: draft.b }; (design.arcs = design.arcs || []).push(g);
        draft = null; sel = [{ t: 'arc', id: g.id }]; changed();
        const G = arcGeom(g); flash(G.c ? `Curved board: radius ${fmtL(G.c.r)}, ${(Math.abs(G.sweep) * 180 / Math.PI).toFixed(0)}° — drag its ends or the round middle handle to reshape it.` : 'That came out straight — drag the round middle handle sideways to bend it.');
      }
      draw(); return;
    }
    if (tool === 'box') { const s = snap(wx, wy, { noObjects: true }); draft = { kind: 'box', x1: s.x, y1: s.y, x2: s.x, y2: s.y }; return; }
    if (tool === 'path') {
      const s = snap(wx, wy, { noObjects: true, from: draft && draft.pts[draft.pts.length - 1], free: e.shiftKey });
      if (!draft) draft = { kind: 'path', pts: [{ x: s.x, y: s.y }] };
      else {
        const last = draft.pts[draft.pts.length - 1];
        if (hyp(last.x - s.x, last.y - s.y) < 3 / view.k) { finishPath(); return; }
        draft.pts.push({ x: s.x, y: s.y });
      }
      draw(); return;
    }
    if (tool === 'driver') { placeDriver(wx, wy); return; }
    if (tool === 'fiber') { placeFiber(wx, wy); return; }
  });
  const moveDrag = (wx, wy) => ({ kind: 'move', wx, wy, orig: JSON.parse(JSON.stringify({ panels: design.panels, paths: design.paths, drivers: design.drivers, boundaries: design.boundaries, arcs: design.arcs || [] })), moved: false });
  /** the selectable thing a hit belongs to (a grabbed end or vertex selects its board, divider, curved board or path) */
  function selOf(h) {
    if (h.t === 'pend') return { t: 'panel', id: h.id };
    if (h.t === 'bend') return { t: 'boundary', id: h.id };
    if (h.t === 'arcpt') return { t: 'arc', id: h.id };
    if (h.t === 'vert') return { t: 'path', id: h.id };
    return { t: h.t, id: h.id };
  }
  cv.addEventListener('pointermove', (e) => {
    const [sx, sy] = pt(e), [wx, wy] = s2w(sx, sy);
    mouse = { x: sx, y: sy, wx, wy };
    if (RH()) showCoords(wx, wy);
    if (drag) {
      if (drag.kind === 'pan') { view.tx = drag.tx + sx - drag.sx; view.ty = drag.ty + sy - drag.sy; if (hyp(sx - drag.sx, sy - drag.sy) > 3) { drag.click = false; view.auto = false; } draw(); return; }
      if (drag.kind === 'marquee') { drag.x2 = wx; drag.y2 = wy; draw(); return; }
      if (drag.kind === 'mic') {
        if (volOn()) {   // the whole volume moves with it
          const v = proj.mic.vol, into = -(room.side || 1);
          let dc = into * (wx - room.xw) - (v.d[0] + v.d[1]) / 2, hc = (wy - room.yf) - (v.h[0] + v.h[1]) / 2;
          dc = Math.max(dc, -v.d[0]); hc = Math.max(hc, -v.h[0]); if (room.ceil) hc = Math.min(hc, room.H - v.h[1]);
          v.d = [v.d[0] + dc, v.d[1] + dc]; v.h = [v.h[0] + hc, v.h[1] + hc]; volCentre();
        } else { proj.mic.x = wx; proj.mic.y = wy; proj.mic.auto = false; }
        drag.moved = true; micLive(); return;
      }
      if (drag.kind === 'ceil' && room) { let H = wy - room.yf; if (snapMode().step) H = Math.round(H / snapMode().step) * snapMode().step; proj.mic.ceilH = Math.max(300, H); roomUpdate(); micLive(); return; }
      if (drag.kind === 'wall' && room) { let g = room.side * (wx - room.back); if (snapMode && snapMode().step) g = Math.round(g / snapMode().step) * snapMode().step; proj.mic.gap = Math.max(0, g); roomUpdate(); micLive(); return; }
      if (drag.kind === 'pend' || drag.kind === 'bend') {
        const arr = drag.kind === 'pend' ? design.panels : design.boundaries;
        const p = arr.find((q) => q.id === drag.id);
        const other = drag.end === 1 ? { x: p.x2, y: p.y2 } : { x: p.x1, y: p.y1 };
        // ends joined at this corner move together; holding Shift pulls this end loose on its own
        const together = !looseKey(e) && drag.joints.length;
        const excl = new Set([p.id, ...(together ? drag.joints.filter((j) => j.kind === 'pend').map((j) => j.id) : [])]);
        const s = snap(wx, wy, { from: other, exclude: excl, free: e.altKey });
        if (drag.end === 1) { p.x1 = r2(s.x); p.y1 = r2(s.y); } else { p.x2 = r2(s.x); p.y2 = r2(s.y); }
        const dx = together ? s.x - drag.ex : 0, dy = together ? s.y - drag.ey : 0;
        for (const j of drag.joints) {
          const q = (j.kind === 'pend' ? design.panels : design.boundaries).find((r) => r.id === j.id); if (!q) continue;
          if (j.end === 1) { q.x1 = r2(j.x + dx); q.y1 = r2(j.y + dy); } else { q.x2 = r2(j.x + dx); q.y2 = r2(j.y + dy); }
        }
        drag.loose = !!(looseKey(e) && drag.joints.length);
        snapInfo = s; liveChanged(); return;
      }
      if (drag.kind === 'arcpt') {
        const g = design.arcs.find((q) => q.id === drag.id); if (!g) return;
        if (drag.k === 'm') {   // bend handle: the arc passes through the cursor
          const s = snap(wx, wy, { noObjects: true }); g.m = { x: rr2(s.x), y: rr2(s.y) };
        } else {
          const excl = new Set(design.panels.filter((q) => q.arc === g.id).map((q) => q.id));
          const mid0 = arcMid(g), s = snap(wx, wy, { exclude: excl, from: drag.k === 'a' ? g.b : g.a, free: e.altKey });
          g[drag.k] = { x: rr2(s.x), y: rr2(s.y) }; g.m = mid0; snapInfo = s;   // ends move, the bend stays put
        }
        liveChanged(); return;
      }
      if (drag.kind === 'arcmove') {
        const g = design.arcs.find((q) => q.id === drag.id); if (!g) return;
        const gs = gridStep(); let dx = Math.round((wx - drag.wx) / gs) * gs, dy = Math.round((wy - drag.wy) / gs) * gs;
        if (orthoKey(e)) { if (Math.abs(dx) > Math.abs(dy)) dy = 0; else dx = 0; }
        for (const k of ['a', 'm', 'b']) g[k] = { x: drag.orig[k].x + dx, y: drag.orig[k].y + dy };
        drag.moved = drag.moved || dx || dy; liveChanged(); return;
      }
      if (drag.kind === 'vert') {
        const p = design.paths.find((q) => q.id === drag.id);
        const prev = p.pts[drag.i - 1] || p.pts[drag.i + 1];
        const s = snap(wx, wy, { noObjects: true, from: prev, free: e.shiftKey });
        p.pts[drag.i] = { x: s.x, y: s.y }; p.auto = false; liveChanged(); return;
      }
      if (drag.kind === 'driver') {
        const d = design.drivers.find((q) => q.id === drag.id), before = Math.sign(d.nx * 1e3 + d.ny);
        moveDriverTo(d, wx, wy, true, drag.rel);
        drag.bad = driverHits(d);
        if (!drag.bad) drag.good = { x: d.x, y: d.y, nx: d.nx, ny: d.ny, mount: d.mount ? { ...d.mount } : d.mount };
        if (drag.bad) flash(`The driver would cut into ${partNames().get(drag.bad.id) || 'a board'} — let go and it returns to the last spot where it fits.`);
        else if (Math.sign(d.nx * 1e3 + d.ny) !== before) flash('Basket moved to the other side of the board — the cone now fires the other way.');
        liveChanged(); return;
      }
      if (drag.kind === 'perp') { applyPerp(drag, wx, wy); liveChanged(); return; }
      if (drag.kind === 'move') {
        const g = gridStep();
        let dx = Math.round((wx - drag.wx) / g) * g, dy = Math.round((wy - drag.wy) / g) * g;
        if (orthoKey(e)) { if (Math.abs(dx) > Math.abs(dy)) dy = 0; else dx = 0; }
        const o = drag.orig;
        for (const s of sel) {
          if (s.t === 'arc') { const p = (design.arcs || []).find((q) => q.id === s.id), q = (o.arcs || []).find((q) => q.id === s.id); if (p && q) for (const k of ['a', 'm', 'b']) p[k] = { x: q[k].x + dx, y: q[k].y + dy }; }
          if (s.t === 'panel') { const p = design.panels.find((q) => q.id === s.id), q = o.panels.find((q) => q.id === s.id); if (p && q) { p.x1 = q.x1 + dx; p.x2 = q.x2 + dx; p.y1 = q.y1 + dy; p.y2 = q.y2 + dy; } }
          if (s.t === 'boundary') { const p = design.boundaries.find((q) => q.id === s.id), q = o.boundaries.find((q) => q.id === s.id); if (p && q) { p.x1 = q.x1 + dx; p.x2 = q.x2 + dx; p.y1 = q.y1 + dy; p.y2 = q.y2 + dy; } }
          if (s.t === 'path') { const p = design.paths.find((q) => q.id === s.id), q = o.paths.find((q) => q.id === s.id); if (p && q) { p.pts = q.pts.map((v) => ({ x: v.x + dx, y: v.y + dy })); if (dx || dy) p.auto = false; } }
          if (s.t === 'driver') { const p = design.drivers.find((q) => q.id === s.id), q = o.drivers.find((q) => q.id === s.id); if (p && q) { p.x = q.x + dx; p.y = q.y + dy; if (!sel.some((t) => t.t === 'panel' && p.mount && t.id === p.mount.pid)) mountDriver(p); } }
        }
        drag.moved = drag.moved || dx || dy;
        liveChanged(); return;
      }
    }
    if (RH() && cmdWantsPoint()) { const p = cmdPoint(wx, wy); cmd.cur = p; snapInfo = p; if (cmd.step.live) cmd.step.live(p); cv.style.cursor = 'crosshair'; draw(); return; }
    if (draft) {
      if (draft.kind === 'panel' || draft.kind === 'boundary') { const s = snap(wx, wy, { from: { x: draft.x1, y: draft.y1 }, free: e.shiftKey }); draft.x2 = s.x; draft.y2 = s.y; snapInfo = s; draw(); return; }
      if (draft.kind === 'box') { const s = snap(wx, wy, { noObjects: true }); draft.x2 = s.x; draft.y2 = s.y; draw(); return; }
      if (draft.kind === 'arc') { if (draft.stage === 1) { const s = snap(wx, wy, { from: draft.a, free: e.shiftKey }); draft.b = { x: s.x, y: s.y }; snapInfo = s; } else { const s = snap(wx, wy, { noObjects: true }); draft.m = { x: s.x, y: s.y }; } draw(); return; }
      if (draft.kind === 'path') { const s = snap(wx, wy, { noObjects: true, from: draft.pts[draft.pts.length - 1], free: e.shiftKey }); draft.cur = s; draw(); return; }
    }
    if (tool === 'panel' || tool === 'boundary' || tool === 'fabric') snapInfo = snap(wx, wy); else snapInfo = null;
    const h = tool === 'select' ? hit(wx, wy) : null;
    hover = h; cv.style.cursor = cursorFor(h);
    draw();
  });
  cv.addEventListener('pointerleave', () => { if (drag) return; mouse.out = true; hover = null; draw(); });
  cv.addEventListener('pointerup', (e) => {
    if (e.button === 0 && !(cmd && cmd.step)) rh.dist = rh.ang = null;   // a typed distance / angle lasts for one point
    if (drag && drag.kind === 'ceil') { drag = null; cv.style.cursor = ''; simulate(); saveProject(); draw(); return; }
    if (drag && drag.kind === 'wall') { drag = null; cv.style.cursor = ''; simulate(); saveProject(); draw(); return; }
    if (drag && drag.kind === 'mic') { drag = null; if (micMoved) { cancelAnimationFrame(micMoved); micMoved = 0; } simulate(); saveProject(); draw(); return; }
    if (drag) {
      if (drag.kind === 'marquee' && drag.rhino) rhMarquee(drag);
      else if (drag.kind === 'marquee') {
        const x0 = Math.min(drag.wx, drag.x2), x1 = Math.max(drag.wx, drag.x2), y0 = Math.min(drag.wy, drag.y2), y1 = Math.max(drag.wy, drag.y2);
        const inside = (x, y) => x >= x0 && x <= x1 && y >= y0 && y <= y1;
        sel = [];
        design.panels.forEach((p) => { if (inside(p.x1, p.y1) && inside(p.x2, p.y2)) sel.push({ t: 'panel', id: p.id }); });
        design.boundaries.forEach((p) => { if (inside(p.x1, p.y1) && inside(p.x2, p.y2)) sel.push({ t: 'boundary', id: p.id }); });
        design.paths.forEach((p) => { if (p.pts.every((q) => inside(q.x, q.y))) sel.push({ t: 'path', id: p.id }); });
        design.drivers.forEach((p) => { if (inside(p.x, p.y)) sel.push({ t: 'driver', id: p.id }); });
        refreshSide();
      } else if (drag.kind === 'move' && !drag.moved) { undo.pop(); }
      else if (drag.kind === 'arcmove' && !drag.moved) { undo.pop(); }
      else if (drag.kind === 'arcpt' || drag.kind === 'arcmove') { changed(); }
      else if (drag.kind === 'perp' && !drag.moved) { undo.pop(); }
      else if (drag.kind === 'driver' && drag.bad) {
        const d = design.drivers.find((q) => q.id === drag.id);
        if (d && drag.good) Object.assign(d, drag.good);
        drag = null; changed(); flash('Moved back to the last position where the driver fits.'); return;
      }
      else if (drag.kind === 'pan' && drag.button === 2 && drag.click) { const [sx, sy] = pt(e); drag = null; if (RH()) rhRightClick(sx, sy); else openJointMenu(sx, sy); return; }
      else if (drag.kind === 'driver' || drag.kind === 'move' || drag.kind === 'pend' || drag.kind === 'vert' || drag.kind === 'bend' || drag.kind === 'perp') { if (drag.kind === 'vert' && design.autoCenter) { /* keep manual position */ } changed(); }
      drag = null; snapInfo = null; draw(); return;
    }
    if (draft && (draft.kind === 'panel' || draft.kind === 'boundary') && draft.down) {
      draft.down = false;
      if (hyp(draft.x2 - draft.x1, draft.y2 - draft.y1) > 4 / view.k) finishLine();
      draw(); return;
    }
    if (draft && draft.kind === 'box') {
      const x0 = Math.min(draft.x1, draft.x2), x1 = Math.max(draft.x1, draft.x2), y0 = Math.min(draft.y1, draft.y2), y1 = Math.max(draft.y1, draft.y2);
      draft = null;
      addBoxShell(x0, y0, x1, y1);
      draw();
    }
  });
  /** four boards inside the outline x0..x1, y0..y1 (the box tool and the Rectangle command); false if it is too small */
  function addBoxShell(x0, y0, x1, y1) {
    if (!(x1 - x0 > 3 * design.t && y1 - y0 > 3 * design.t)) return false;
    commit(); const t = design.t, h = t / 2;
    const add = (a, b, c, d) => design.panels.push({ id: nid(), x1: a, y1: b, x2: c, y2: d });
    add(x0, y0 + h, x1, y0 + h); add(x0, y1 - h, x1, y1 - h); add(x0 + h, y0 + t, x0 + h, y1 - t); add(x1 - h, y0 + t, x1 - h, y1 - t);
    changed(); return true;
  }
  cv.addEventListener('dblclick', (e) => {
    const [sx, sy] = pt(e), [wx, wy] = s2w(sx, sy);
    if (tool === 'path' && draft) { finishPath(); return; }
    if (tool === 'select') {
      const h = hit(wx, wy);
      if (h && h.t === 'path') { commit(); const p = design.paths.find((q) => q.id === h.id); const n = nearestOnSeg(wx, wy, p.pts[h.seg - 1], p.pts[h.seg]); p.pts.splice(h.seg, 0, { x: Math.round(n.x), y: Math.round(n.y) }); changed(); }
    }
  });
  cv.addEventListener('wheel', (e) => {
    e.preventDefault();
    const [sx, sy] = pt(e), [wx, wy] = s2w(sx, sy);
    const f = Math.exp(-e.deltaY * 0.0015);
    view.k = clamp(view.k * f, 0.03, 20); view.auto = false;
    view.tx = sx - MX() * wx * view.k; view.ty = sy + wy * view.k;
    draw();
  }, { passive: false });

  function finishLine() {
    const d = draft; draft = null;
    if (hyp(d.x2 - d.x1, d.y2 - d.y1) < 5) return;
    commit();
    if (d.kind === 'boundary') { design.boundaries.push({ id: nid(), x1: d.x1, y1: d.y1, x2: d.x2, y2: d.y2 }); changed(); return; }
    let { x1, y1, x2, y2 } = d;
    if (align !== 'center') { // drawn line is a face: shift centre-line by t/2 to the chosen side
      const L = hyp(x2 - x1, y2 - y1), nx = -(y2 - y1) / L, ny = (x2 - x1) / L, s = (align === 'left' ? 1 : -1) * design.t / 2;
      x1 += nx * s; x2 += nx * s; y1 += ny * s; y2 += ny * s;
    }
    const p = { id: nid(), x1: r1(x1), y1: r1(y1), x2: r1(x2), y2: r1(y2), ...(d.fabric ? { fabric: true } : {}) };
    design.panels.push(p); sel = [{ t: 'panel', id: p.id }]; changed();
  }
  const r1 = (v) => Math.round(v * 10) / 10;
  function finishPath() {
    const d = draft; draft = null;
    if (!d || d.pts.length < 2) { draw(); return; }
    commit();
    const p = { id: nid(), name: nextPathName(), pts: d.pts, loss: 1 };
    if (design.autoCenter) centerPath(p);
    design.paths.push(p); sel = [{ t: 'path', id: p.id }]; changed();
  }
  function nearestPanel(wx, wy) {
    let best = null;
    for (const p of design.panels) { const n = nearestOnSeg(wx, wy, { x: p.x1, y: p.y1 }, { x: p.x2, y: p.y2 }); const d = hyp(n.x - wx, n.y - wy); if (!best || d < best.d) best = { p, n, d }; }
    return best;
  }
  // rel: when dragging, +1 if the pointer holds the basket side, -1 if it holds the cone side. Pulling the pointer
  // clearly across the board puts the basket (and magnet) on that side, flipping which way the cone fires.
  function moveDriverTo(d, wx, wy, keepFacing, rel) {
    let b = nearestPanel(wx, wy); if (!b) { d.x = wx; d.y = wy; return; }
    // while dragging, stay on the current board unless the pointer is clearly nearer another one
    const own = rel && d.mount && design.panels.find((q) => q.id === d.mount.pid);
    if (own && b.p.id !== own.id) {
      const n = nearestOnSeg(wx, wy, { x: own.x1, y: own.y1 }, { x: own.x2, y: own.y2 }), dOwn = hyp(n.x - wx, n.y - wy);
      if (dOwn < 2.5 * b.d + (own.t || design.t) * 3) b = { p: own, n, d: dOwn };
    }
    const p = b.p, L = hyp(p.x2 - p.x1, p.y2 - p.y1) || 1, nx = -(p.y2 - p.y1) / L, ny = (p.x2 - p.x1) / L;
    d.x = r1(b.n.x); d.y = r1(b.n.y);
    if (keepFacing) {
      const s = Math.sign(nx * d.nx + ny * d.ny) || 1; d.nx = nx * s; d.ny = ny * s;
      if (rel) {
        const sd = (wx - b.n.x) * nx + (wy - b.n.y) * ny;                     // pointer's side of the board
        if (Math.abs(sd) > (p.t || design.t) / 2 + 10 / view.k) { const basket = Math.sign(sd) * rel; d.nx = -nx * basket; d.ny = -ny * basket; }
      }
    }
    else { const s = Math.sign((wx - b.n.x) * nx + (wy - b.n.y) * ny) || 1; d.nx = nx * s; d.ny = ny * s; }
    mountDriver(d);
  }
  // A driver is attached to the board it sits on: {pid, f = fraction along the board, side = which face it fires from}.
  // Its position is re-derived from that board after every edit, so moving or re-sizing the baffle carries the driver.
  function mountDriver(d) {
    let best = null;
    for (const p of design.panels) { const n = nearestOnSeg(d.x, d.y, { x: p.x1, y: p.y1 }, { x: p.x2, y: p.y2 }); const dd = hyp(n.x - d.x, n.y - d.y); if (!best || dd < best.d) best = { p, n, d: dd }; }
    if (!best || best.d > (best.p.t || design.t) * 0.75 + 2) { d.mount = null; return; }
    const p = best.p, L = hyp(p.x2 - p.x1, p.y2 - p.y1) || 1, nx = -(p.y2 - p.y1) / L, ny = (p.x2 - p.x1) / L;
    d.mount = { pid: p.id, f: clamp(hyp(best.n.x - p.x1, best.n.y - p.y1) / L, 0, 1), side: Math.sign(nx * d.nx + ny * d.ny) || 1 };
  }
  function syncDrivers() {
    for (const d of design.drivers) {
      if (d.mount === undefined) mountDriver(d);           // older designs and presets: attach once
      if (!d.mount) continue;
      const p = design.panels.find((q) => q.id === d.mount.pid);
      if (!p) { d.mount = null; continue; }
      const L = hyp(p.x2 - p.x1, p.y2 - p.y1) || 1, nx = -(p.y2 - p.y1) / L, ny = (p.x2 - p.x1) / L;
      d.x = Math.round((p.x1 + (p.x2 - p.x1) * d.mount.f) * 100) / 100; d.y = Math.round((p.y1 + (p.y2 - p.y1) * d.mount.f) * 100) / 100;
      d.nx = nx * d.mount.side; d.ny = ny * d.mount.side;
    }
  }
  function placeDriver(wx, wy) {
    const b = nearestPanel(wx, wy);
    if (!b || b.d > 120 / view.k + design.t) { flash('Click on (or next to) a board to mount the driver.'); return; }
    commit();
    const d = { id: nid(), x: 0, y: 0, nx: 1, ny: 0, key: design.driverKey, n: 1, wiring: 'parallel' };
    moveDriverTo(d, wx, wy, false);
    design.drivers.push(d); sel = [{ t: 'driver', id: d.id }]; changed();
  }

  // ---------------------------------------------------------------- joint menu (right-click a corner)
  let ctxEl = null;
  function closeCtx() { if (ctxEl) { ctxEl.remove(); ctxEl = null; } }
  function setMount(d, style) {
    commit(); const prev = d.mountStyle; d.mountStyle = style === 'rear' ? 'rear' : undefined;
    const hb = driverHits(d);
    if (hb) { d.mountStyle = prev; undo.pop(); flash(`That way it would cut into ${hitName(hb)}, so it was left as it was.`); refreshSide(); draw(); return; }
    changed();
  }
  function openDriverMenu(d, sx, sy) {
    closeCtx();
    const spec = specOf(d.key) || {}, rear = d.mountStyle === 'rear';
    const opts = [['front', 'Front mount · flange on the face the cone fires from', !rear], ['rear', 'Rear mount · fitted from inside, fires through the cutout', rear], ['flip', 'Basket to the other side of the board (F)', false]];
    ctxEl = document.createElement('div'); ctxEl.className = 'ctxmenu'; ctxEl.setAttribute('role', 'menu');
    ctxEl.innerHTML = `<div class="ctxhead">Driver · ${esc(spec.m || 'driver')}</div>` + opts.map(([v, t, on]) => `<button role="menuitemradio" aria-checked="${on}" data-v="${v}">${v === 'flip' ? '⇅ ' : on ? '● ' : '○ '}${esc(t)}</button>`).join('');
    $('vp2d').appendChild(ctxEl);
    const bw = $('vp2d').clientWidth, bh = $('vp2d').clientHeight;
    ctxEl.style.left = Math.min(sx + 6, bw - ctxEl.offsetWidth - 8) + 'px'; ctxEl.style.top = Math.min(sy + 6, bh - ctxEl.offsetHeight - 8) + 'px';
    ctxEl.querySelectorAll('button').forEach((b) => b.onclick = () => {
      closeCtx();
      if (b.dataset.v === 'flip') {
        commit(); d.nx = -d.nx; d.ny = -d.ny; if (d.mount) d.mount.side = -d.mount.side;
        const hb = driverHits(d); if (hb) { undo.pop(); d.nx = -d.nx; d.ny = -d.ny; if (d.mount) d.mount.side = -d.mount.side; flash(`Flipped, it would cut into ${hitName(hb)}, so it was left as it was.`); draw(); return; }
        changed(); return;
      }
      setMount(d, b.dataset.v);
    });
  }
  /** Right-click menu for the corner (or driver) at the pointer. Returns false when there is neither; quiet = say nothing then. */
  function openJointMenu(sx, sy, quiet) {
    closeCtx();
    { const [wx, wy] = s2w(sx, sy), h = hit(wx, wy); if (h && h.t === 'driver') { const d = design.drivers.find((q) => q.id === h.id); if (d) { sel = [{ t: 'driver', id: d.id }]; refreshSide(); openDriverMenu(d, sx, sy); return true; } } }
    const joints = (A && A.joints) || [];
    let best = null;
    const [wx0, wy0] = s2w(sx, sy);
    for (const j of joints) {
      const [x, y] = w2s(j.x, j.y), d = hyp(x - sx, y - sy), dw = hyp(j.x - wx0, j.y - wy0);
      if ((d < 22 || dw < 1.5 * design.t) && (!best || d < best.d)) best = { j, d };
    }
    if (!best) { if (!quiet) flash('Right-click on a corner where two boards meet to choose how they join.'); return false; }
    const j = best.j, names = partNames();
    const na = names.get(j.a.id) || 'Board', nb = names.get(j.b.id) || 'Board';
    const autoWho = j.tee ? nb : j.type === 'auto' ? names.get(+j.resolved.split(':')[1]) : null;
    let autoTxt = autoWho;
    if (!autoTxt) { // what auto would pick, for the label
      const tmp = { ...design, joints: { ...(design.joints || {}) } }; delete tmp.joints[j.key];
      const r = HG.computeJoints(tmp).find((q) => q.key === j.key); HG.computeJoints(design);
      autoTxt = r ? names.get(+r.resolved.split(':')[1]) : '?';
    }
    const opts = j.tee ? [
      ['auto', `Auto · end cut flush to ${nb}`],
      ['square', 'Square end'],
    ] : [
      ['auto', `Auto · ${autoTxt} runs through`],
      ['through:' + j.a.id, `${na} runs through, ${nb} butts`],
      ['through:' + j.b.id, `${nb} runs through, ${na} butts`],
      ['butt:' + j.a.id, `${nb} butts onto ${na} (${na} keeps a square end)`],
      ['butt:' + j.b.id, `${na} butts onto ${nb} (${nb} keeps a square end)`],
      ['miter', 'Miter (both cut on the bisector)'],
      ['square', 'Square ends (boards overlap)'],
    ];
    ctxEl = document.createElement('div'); ctxEl.className = 'ctxmenu'; ctxEl.setAttribute('role', 'menu');
    ctxEl.innerHTML = `<div class="ctxhead">Joint · ${esc(na)} + ${esc(nb)}</div>` + opts.map(([v, t]) => `<button role="menuitemradio" aria-checked="${j.type === v}" data-v="${esc(v)}">${j.type === v ? '● ' : '○ '}${esc(t)}</button>`).join('');
    $('vp2d').appendChild(ctxEl);
    const bw = $('vp2d').clientWidth, bh = $('vp2d').clientHeight;
    ctxEl.style.left = Math.min(sx + 6, bw - ctxEl.offsetWidth - 8) + 'px'; ctxEl.style.top = Math.min(sy + 6, bh - ctxEl.offsetHeight - 8) + 'px';
    ctxEl.querySelectorAll('button').forEach((b) => b.onclick = () => {
      commit(); design.joints = design.joints || {};
      if (b.dataset.v === 'auto') delete design.joints[j.key]; else design.joints[j.key] = b.dataset.v;
      closeCtx(); changed();
    });
    jointHi = j; draw();
    return true;
  }
  let jointHi = null;
  window.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeCtx(); });
  document.addEventListener('pointerdown', (e) => { if (ctxEl && !ctxEl.contains(e.target) && e.target !== cv) { closeCtx(); draw(); } });

  // ---------------------------------------------------------------- corner joints
  /** Other board / divider ends that meet this end at a corner (centre-line ends within about half a board
   *  thickness: covers ends snapped to the same point, to a board's corner, or the box tool's lapped corners). */
  function jointEnds(kind, id, end) {
    const arr = kind === 'pend' ? design.panels : design.boundaries, p = arr.find((q) => q.id === id);
    if (!p) return [];
    const ex = end === 1 ? p.x1 : p.x2, ey = end === 1 ? p.y1 : p.y2;
    const tol = 0.75 * design.t + 4 / view.k;
    const out = [];
    for (const [k, list] of [['pend', design.panels], ['bend', design.boundaries]]) {
      for (const q of list) {
        if (k === kind && q.id === id) continue;
        for (const e2 of [1, 2]) {
          const x = e2 === 1 ? q.x1 : q.x2, y = e2 === 1 ? q.y1 : q.y2;
          if (hyp(x - ex, y - ey) <= tol) out.push({ kind: k, id: q.id, end: e2, x, y });
        }
      }
    }
    return out;
  }

  // ---------------------------------------------------------------- perpendicular slide (keeps joints connected)
  function startPerp(id, wx, wy) {
    const P = design.panels.find((q) => q.id === id);
    const L = hyp(P.x2 - P.x1, P.y2 - P.y1) || 1, ux = (P.x2 - P.x1) / L, uy = (P.y2 - P.y1) / L, nx = -uy, ny = ux;
    const tP = P.t || design.t, tol = 2 + 4 / view.k;
    const orig = JSON.parse(JSON.stringify({ panels: design.panels, drivers: design.drivers }));
    // other boards whose ends touch this one: they stretch along their own direction to stay joined
    const joined = [];
    for (const Q of design.panels) {
      if (Q.id === id) continue;
      for (const end of [1, 2]) {
        const ex = end === 1 ? Q.x1 : Q.x2, ey = end === 1 ? Q.y1 : Q.y2, ox = end === 1 ? Q.x2 : Q.x1, oy = end === 1 ? Q.y2 : Q.y1;
        const along = (ex - P.x1) * ux + (ey - P.y1) * uy, across = (ex - P.x1) * nx + (ey - P.y1) * ny;
        const tQ = Q.t || design.t;
        if (along < -tQ / 2 - tol || along > L + tQ / 2 + tol || Math.abs(across) > tP / 2 + tol) continue;
        const ql = hyp(ex - ox, ey - oy) || 1;
        joined.push({ id: Q.id, end, qx: (ex - ox) / ql, qy: (ey - oy) / ql });
      }
    }
    // this board's own ends that butt into other boards: they slide along those boards
    const ends = [];
    for (const end of [1, 2]) {
      const ex = end === 1 ? P.x1 : P.x2, ey = end === 1 ? P.y1 : P.y2;
      for (const B of design.panels) {
        if (B.id === id) continue;
        const q = HG.panelQuad({ ...B, t: (B.t || design.t) + 2 * tol }, design.t);
        const Bl = hyp(B.x2 - B.x1, B.y2 - B.y1) || 1, bux = (B.x2 - B.x1) / Bl, buy = (B.y2 - B.y1) / Bl;
        const ext = { x1: B.x1 - bux * tol, y1: B.y1 - buy * tol, x2: B.x2 + bux * tol, y2: B.y2 + buy * tol, t: (B.t || design.t) + 2 * tol };
        if (!HG.pointInQuad(HG.panelQuad(ext, design.t), ex, ey) && !HG.pointInQuad(q, ex, ey)) continue;
        const bnx = -buy, bny = bux;
        if (Math.abs(ux * bnx + uy * bny) < 0.15) continue; // running parallel: nothing to slide along
        ends.push({ end, bx: B.x1, by: B.y1, bnx, bny, off: (ex - B.x1) * bnx + (ey - B.y1) * bny });
        break;
      }
    }
    const drivers = design.drivers.filter((d) => HG.project([{ x: P.x1, y: P.y1 }, { x: P.x2, y: P.y2 }], d.x, d.y).d < tP * 0.75).map((d) => d.id);
    return { kind: 'perp', id, wx, wy, nx, ny, ux, uy, orig, joined, ends, drivers, moved: false, d: 0 };
  }
  function applyPerp(dr, wx, wy) {
    const g = gridStep();
    const d = Math.round(((wx - dr.wx) * dr.nx + (wy - dr.wy) * dr.ny) / g) * g;
    dr.d = d; dr.moved = dr.moved || d !== 0;
    const O = dr.orig, P = design.panels.find((q) => q.id === dr.id), P0 = O.panels.find((q) => q.id === dr.id);
    const sx = dr.nx * d, sy = dr.ny * d;
    // shift the whole board, then keep any end that butts into another board on that board's face
    const bx0 = P0.x1 + sx, by0 = P0.y1 + sy;
    const endPt = (end) => {
      const e = dr.ends.find((q) => q.end === end);
      if (!e) return end === 1 ? [P0.x1 + sx, P0.y1 + sy] : [P0.x2 + sx, P0.y2 + sy];
      const t = (e.off - ((bx0 - e.bx) * e.bnx + (by0 - e.by) * e.bny)) / (dr.ux * e.bnx + dr.uy * e.bny);
      return [bx0 + dr.ux * t, by0 + dr.uy * t];
    };
    const [ax, ay] = endPt(1), [cx2, cy2] = endPt(2);
    P.x1 = r2(ax); P.y1 = r2(ay); P.x2 = r2(cx2); P.y2 = r2(cy2);
    for (const j of dr.joined) { // boards joined to this one stretch along their own direction
      const Q = design.panels.find((q) => q.id === j.id), Q0 = O.panels.find((q) => q.id === j.id);
      const dot = j.qx * dr.nx + j.qy * dr.ny;
      let mx, my;
      if (Math.abs(dot) < 0.15) { mx = sx; my = sy; } else { const lam = d / dot; mx = j.qx * lam; my = j.qy * lam; }
      if (j.end === 1) { Q.x1 = r2(Q0.x1 + mx); Q.y1 = r2(Q0.y1 + my); } else { Q.x2 = r2(Q0.x2 + mx); Q.y2 = r2(Q0.y2 + my); }
    }
    for (const id of dr.drivers) { const D = design.drivers.find((q) => q.id === id), D0 = O.drivers.find((q) => q.id === id); D.x = r2(D0.x + sx); D.y = r2(D0.y + sy); }
  }
  function cursorFor(h) {
    if (!h) return tool === 'select' ? 'default' : 'crosshair';
    if (h.t === 'panel' && h.zone === 'perp') {
      const p = design.panels.find((q) => q.id === h.id); const L = hyp(p.x2 - p.x1, p.y2 - p.y1) || 1;
      // board normal on screen (y flipped), folded to 0..180°
      let a = Math.atan2((p.x2 - p.x1) / L * -1, MX() * -(p.y2 - p.y1) / L) * 180 / Math.PI; // screen angle of (nx, -ny)
      a = ((a % 180) + 180) % 180;
      return a < 22.5 || a >= 157.5 ? 'ew-resize' : a < 67.5 ? 'nwse-resize' : a < 112.5 ? 'ns-resize' : 'nesw-resize';
    }
    if (h.t === 'pend' || h.t === 'bend' || h.t === 'vert') return 'crosshair';
    if (h.t === 'driver') return 'grab';
    return 'move';
  }

  // ---------------------------------------------------------------- keyboard
  window.addEventListener('keydown', (e) => {
    if (/input|select|textarea/i.test(document.activeElement.tagName)) return;
    if (RH() && rhKey(e)) return;   // Rhino mode: letters and numbers go to the command line, Enter / Space repeat, F8 / F9 toggle
    const k = e.key;
    if ((e.ctrlKey || e.metaKey) && k.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? doRedo() : doUndo(); return; }
    if ((e.ctrlKey || e.metaKey) && k.toLowerCase() === 'y') { e.preventDefault(); doRedo(); return; }
    if ((e.ctrlKey || e.metaKey) && k.toLowerCase() === 'd') { e.preventDefault(); duplicate(); return; }
    if (k === ' ') { spaceDown = true; return; }
    if (k === '?') { setHelp(!helpOpen); return; }
    if (k === '/') { e.preventDefault(); $('drvSearch').focus(); return; }
    if (k === 'Escape' && helpOpen) { setHelp(false); return; }
    if (k === 'Escape') { draft = null; drag = null; if (tool !== 'select') setTool('select'); else { sel = []; refreshSide(); } draw(); return; }
    if (k === 'Enter' && draft && draft.kind === 'path') { finishPath(); return; }
    if (k === 'Delete' || k === 'Backspace') { deleteSel(); return; }
    if (k === '0') { fit(); draw(); return; }
    if (k.toLowerCase() === 'x' && (tool === 'panel' || tool === 'fabric')) { align = align === 'center' ? 'left' : align === 'left' ? 'right' : 'center'; flash('Drawing ' + (align === 'center' ? 'the board centre-line' : `the ${align} face of the board`)); draw(); return; }
    if (k.toLowerCase() === 'f') { const ds = sel.filter((s) => s.t === 'driver'); if (ds.length) { commit(); ds.forEach((s) => { const d = design.drivers.find((q) => q.id === s.id); d.nx = -d.nx; d.ny = -d.ny; if (d.mount) d.mount.side = -d.mount.side; }); changed(); } return; }
    if (k.startsWith('Arrow') && sel.length) {
      e.preventDefault(); commit(); const st = e.shiftKey ? 10 : 1; const dx = k === 'ArrowLeft' ? -st : k === 'ArrowRight' ? st : 0, dy = k === 'ArrowDown' ? -st : k === 'ArrowUp' ? st : 0;
      for (const s of sel) {
        if (s.t === 'panel' || s.t === 'boundary') { const p = (s.t === 'panel' ? design.panels : design.boundaries).find((q) => q.id === s.id); p.x1 += dx; p.x2 += dx; p.y1 += dy; p.y2 += dy; }
        if (s.t === 'path') design.paths.find((q) => q.id === s.id).pts.forEach((v) => { v.x += dx; v.y += dy; });
        if (s.t === 'driver') { const d = design.drivers.find((q) => q.id === s.id); d.x += dx; d.y += dy; if (!sel.some((t) => t.t === 'panel' && d.mount && t.id === d.mount.pid)) mountDriver(d); }
      }
      changed(); return;
    }
    const t = TOOLS.find((t) => t.key === k.toUpperCase());
    if (t && !e.ctrlKey && !e.metaKey) setTool(t.id);
  });
  window.addEventListener('keyup', (e) => { if (e.key === ' ') spaceDown = false; });
  // ---------------------------------------------------------------- fiberglass
  // design.fills: [{id, x, y, amt (0..1), dens (kg/m3)}]: a seed point inside the chamber it fills.
  // design.linings: [{id, pid, side (+1/-1), d (mm), dens (kg/m3)}]: a layer on one face of a board.
  /** the region (chamber or air path) at a point, -1 if none */
  function regionAtPt(x, y) { const g = A && A.g; if (!g) return -1; const i = Math.floor((x - g.x0) / g.c), j = Math.floor((y - g.y0) / g.c); return i < 0 || j < 0 || i >= g.nx || j >= g.ny ? -1 : g.lab[j * g.nx + i]; }
  /** the board face under a point: {p, side} when within the board or a few px outside it */
  function faceAt(x, y) {
    let best = null, bd = Infinity;
    for (const p of design.panels) {
      const t = p.t || design.t, L = hyp(p.x2 - p.x1, p.y2 - p.y1) || 1, ux = (p.x2 - p.x1) / L, uy = (p.y2 - p.y1) / L;
      const u = (x - p.x1) * ux + (y - p.y1) * uy; if (u < 0 || u > L) continue;
      const v = (x - p.x1) * -uy + (y - p.y1) * ux;   // across the board, + on the left of p1 -> p2
      const dd = Math.abs(v); if (dd < t / 2 + 14 / view.k && dd < bd) { bd = dd; best = { p, side: v >= 0 ? 1 : -1 }; }
    }
    return best;
  }
  function placeFiber(x, y) {
    design.fills = design.fills || []; design.linings = design.linings || [];
    const f = faceAt(x, y);
    if (f) {   // a board face: line it (or pick the lining already there). The face with air behind it wins; the click side only when both have air
      const p = f.p, t = p.t || design.t, L = hyp(p.x2 - p.x1, p.y2 - p.y1) || 1, ux = (p.x2 - p.x1) / L, uy = (p.y2 - p.y1) / L;
      const u = clamp((x - p.x1) * ux + (y - p.y1) * uy, 0, L), air = (sd) => { const o = sd * (t / 2 + 6), r = A && A.regions && A.regions[regionAtPt(p.x1 + ux * u - uy * o, p.y1 + uy * u + ux * o)]; return !!(r && (r.kind === 'chamber' || r.kind === 'path')); };
      const a1 = air(1), a2 = air(-1); if (a1 !== a2) f.side = a1 ? 1 : -1;
      if (p.fabric) { const b = boxOf(design); if (b) { const cx = (b.x0 + b.x1) / 2 - (p.x1 + p.x2) / 2, cy = (b.y0 + b.y1) / 2 - (p.y1 + p.y2) / 2; f.side = (cx * -uy + cy * ux) >= 0 ? 1 : -1; } }   // fabric: line its inside
      const ex = design.linings.find((q) => q.pid === f.p.id && q.side === f.side);
      if (ex) { sel = [{ t: 'lining', id: ex.id }]; refreshSide(); draw(); return; }
      const onFab = !!f.p.fabric, ln = { id: nid(), pid: f.p.id, side: f.side, d: onFab ? 50.8 : 25.4, dens: onFab ? 48 : 16 };
      commit(); design.linings.push(ln); sel = [{ t: 'lining', id: ln.id }];
      changed(); flash(onFab ? 'Lined the fabric with 2" of 48 kg/m³ fiberglass. In a cabinet with no driver against a wall, the rest of its depth is an air gap behind it.' : 'Lined that face with 1" of 16 kg/m³ fiberglass: set its thickness and density on the right.'); return;
    }
    const l = regionAtPt(x, y), r = A && A.regions && A.regions[l];
    if (!design.drivers.length) {   // no driver: an absorber (e.g. an acoustic panel): fill its outline
      const b = boxOf(design); if (!b || x < b.x0 || x > b.x1 || y < b.y0 || y > b.y1) { flash('Click inside the cabinet to fill it.'); return; }
      const ex = (design.fills || [])[0]; if (ex) { sel = [{ t: 'fill', id: ex.id }]; refreshSide(); draw(); return; }
      commit(); const fl = { id: nid(), x: +x.toFixed(1), y: +y.toFixed(1), amt: 1, dens: 48 }; design.fills.push(fl); sel = [{ t: 'fill', id: fl.id }];
      changed(); flash('Filled with 48 kg/m³ fiberglass (rigid board). Against a wall, the floor or the ceiling it now absorbs in the room: see the Mic bar.'); return;
    }
    if (!r) { flash('Click inside a chamber to fill it, or on a board face to line it.'); return; }
    if (r.kind !== 'chamber') { flash('That is an air path: line its walls instead (click on a board face).'); return; }
    const ex = design.fills.find((q) => regionAtPt(q.x, q.y) === l);
    if (ex) { sel = [{ t: 'fill', id: ex.id }]; refreshSide(); draw(); return; }
    commit(); const fl = { id: nid(), x: +x.toFixed(1), y: +y.toFixed(1), amt: 1, dens: 16 }; design.fills.push(fl); sel = [{ t: 'fill', id: fl.id }];
    changed(); flash('Filled that chamber with 16 kg/m³ fiberglass: set the amount and density on the right.');
  }
  const fiberKg = (v) => (typeof v === 'number' && v > 0 ? v : ({ light: 8, std: 16, dense: 32 })[v] || 16);
  /** draw fills (dotted over the chamber) and linings (a band on the board face) */
  function drawFiber() {
    const col = '#e0a85a', g = A && A.g;
    if (g && (design.fills || []).length) {
      for (const fl of design.fills) {
        if (!design.drivers.length) {   // an absorber cabinet: dots over its whole outline
          const b = boxOf(design); if (!b) continue; const sp = 14 / view.k; ctx.fillStyle = rgba(col, isSel('fill', fl.id) ? 0.9 : 0.55);
          for (let yy = b.y0 + sp / 2; yy < b.y1; yy += sp) for (let xx = b.x0 + sp / 2; xx < b.x1; xx += sp) { const [px, py] = w2s(xx, yy); ctx.fillRect(px - 1, py - 1, 2, 2); }
          continue;
        }
        const l = regionAtPt(fl.x, fl.y); if (l < 1) continue;
        const s = isSel('fill', fl.id), step = Math.max(1, Math.round(10 / (g.c * view.k))) * 2, a = Math.min(1, fl.amt != null ? fl.amt : 1);
        ctx.fillStyle = rgba(col, s ? 0.9 : 0.55);
        for (let j = 0; j < g.ny; j += step) for (let i = (j / step) % 2 ? step / 2 : 0; i < g.nx; i += step) {
          if (g.lab[j * g.nx + i] !== l) continue;
          if (a < 1 && ((i * 7 + j * 13) % 100) / 100 > a) continue;   // a part fill shows fewer dots
          const [px, py] = w2s(g.x0 + (i + 0.5) * g.c, g.y0 + (j + 0.5) * g.c); ctx.fillRect(px - 1, py - 1, 2, 2);
        }
        const [sx, sy] = w2s(fl.x, fl.y); ctx.strokeStyle = col; ctx.lineWidth = s ? 2.5 : 1.5; ctx.beginPath(); ctx.arc(sx, sy, 5, 0, 7); ctx.stroke();
      }
    }
    for (const ln of design.linings || []) {
      const p = design.panels.find((q) => q.id === ln.pid); if (!p) continue;
      const t = p.t || design.t, L = hyp(p.x2 - p.x1, p.y2 - p.y1) || 1, ux = (p.x2 - p.x1) / L, uy = (p.y2 - p.y1) / L, nx = -uy, ny = ux;
      const o0 = ln.side * t / 2, o1 = ln.side * (t / 2 + ln.d), s = isSel('lining', ln.id);
      const q = [[p.x1 + nx * o0, p.y1 + ny * o0], [p.x2 + nx * o0, p.y2 + ny * o0], [p.x2 + nx * o1, p.y2 + ny * o1], [p.x1 + nx * o1, p.y1 + ny * o1]].map(([x, y]) => w2s(x, y));
      ctx.beginPath(); q.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); ctx.closePath();
      ctx.fillStyle = rgba(col, s ? 0.6 : 0.4); ctx.fill(); ctx.strokeStyle = col; ctx.lineWidth = s ? 2 : 1; ctx.setLineDash([3, 2]); ctx.stroke(); ctx.setLineDash([]);
    }
  }
  function deleteSel() {
    if (!sel.length) return; commit();
    for (const s of sel) {
      if (s.t === 'panel') design.panels = design.panels.filter((p) => p.id !== s.id);
      if (s.t === 'arc') { design.arcs = (design.arcs || []).filter((g) => g.id !== s.id); design.panels = design.panels.filter((p) => p.arc !== s.id); }
      if (s.t === 'boundary') design.boundaries = design.boundaries.filter((p) => p.id !== s.id);
      if (s.t === 'path') { const gone = design.paths.find((p) => p.id === s.id); if (gone && gone.auto && gone.opening) (design.autoMute = design.autoMute || []).push(gone.opening); design.paths = design.paths.filter((p) => p.id !== s.id); }
      if (s.t === 'driver') design.drivers = design.drivers.filter((p) => p.id !== s.id);
      if (s.t === 'fill') design.fills = (design.fills || []).filter((q) => q.id !== s.id);
      if (s.t === 'lining') design.linings = (design.linings || []).filter((q) => q.id !== s.id);
    }
    sel = []; changed();
  }
  function duplicate() {
    if (!sel.length) return; commit(); const off = 50, ns = [];
    for (const s of sel) {
      if (s.t === 'panel') { const p = { ...design.panels.find((q) => q.id === s.id), id: nid() }; p.x1 += off; p.x2 += off; design.panels.push(p); ns.push({ t: 'panel', id: p.id }); }
      if (s.t === 'path') { const o = design.paths.find((q) => q.id === s.id); const p = { ...o, id: nid(), name: nextPathName(), pts: o.pts.map((v) => ({ x: v.x + off, y: v.y })) }; design.paths.push(p); ns.push({ t: 'path', id: p.id }); }
      if (s.t === 'driver') { const p = { ...design.drivers.find((q) => q.id === s.id), id: nid() }; p.x += off; design.drivers.push(p); ns.push({ t: 'driver', id: p.id }); }
    }
    sel = ns; changed();
  }

  // ---------------------------------------------------------------- change plumbing
  let saveTimer = null, liveRaf = 0;
  // Air paths found from the boards (HornGeom.autoPaths). Hand-drawn or hand-edited paths are never replaced.
  let lastAuto = 0;
  function regenAutoPaths() {
    try { HG.computeJoints(design); } catch (e) { }
    if (!design.autoPaths) return;
    lastAuto = performance.now();
    let found = [];
    try { found = HG.autoPaths(design); } catch (e) { console.error(e); return; }
    const manual = design.paths.filter((p) => !p.auto), old = design.paths.filter((p) => p.auto);
    const mute = design.autoMute || [];
    const endOf = (pts) => pts[pts.length - 1];
    const fresh = [];
    for (const a of found) {
      const e = endOf(a.pts);
      if (manual.some((m) => [m.pts[0], endOf(m.pts)].some((q) => hyp(q.x - e.x, q.y - e.y) < 120))) continue;
      if (mute.some((q) => hyp(q.x - a.opening.x, q.y - a.opening.y) < 120)) continue;
      let prev = null, bd = 250;
      for (const o of old) { const oe = endOf(o.pts), d = hyp(oe.x - e.x, oe.y - e.y); if (d < bd && !fresh.some((f) => f.id === o.id)) { bd = d; prev = o; } }
      const q = prev ? { ...prev, pts: a.pts, opening: a.opening } : { id: nid(), name: null, pts: a.pts, loss: 1, auto: true, opening: a.opening };
      fresh.push(q);
    }
    design.paths = [...manual, ...fresh];
    fresh.forEach((q) => { if (!q.name) q.name = nextPathName(); });
  }
  function saveProject() { proj.cabs[proj.active] = design; LS.set('shl.design', JSON.stringify(design)); LS.set('shl.project', JSON.stringify({ cabs: proj.cabs.map((d, i) => (i === proj.active ? null : d)), active: proj.active, stack: proj.stack, mic: proj.mic, meas: proj.meas || [], npcs: proj.npcs || [], names: proj.cabs.map((d) => d.name) })); }
  function changed() { sliding = false; syncArcsIn(design); syncDrivers(); regenAutoPaths(); analyse(); draw(); refreshSide(); clearTimeout(saveTimer); saveTimer = setTimeout(() => { LS.set('shl.design', JSON.stringify(design)); saveProject(); }, 400); renderCabTabs(); }
  function liveChanged() { if (liveRaf) return; liveRaf = requestAnimationFrame(() => { liveRaf = 0; syncArcsIn(design); syncDrivers(); if (design.autoPaths && performance.now() - lastAuto > 180 && !(drag && drag.kind === 'vert')) regenAutoPaths(); analyse(); draw(); }); }
  let flashTimer = null;
  /** a short message in the top-left of the drawing, gone after a moment (the standing tool hint isn't shown) */
  function flash(msg) { const h = $('hint'); h.textContent = msg; h.style.color = 'var(--accent)'; h.classList.add('flash'); clearTimeout(flashTimer); flashTimer = setTimeout(() => { h.style.color = ''; h.classList.remove('flash'); h.textContent = hintOf(tool); }, 2600); }

  // ---------------------------------------------------------------- drawing the board
  let regionImg = null;
  function pathColor(i) { const hues = [C.air, '#8a5cc7', '#c27c0e', '#2b8a3e', '#c2255c']; return hues[i % hues.length]; }
  function buildRegionImg() {
    if (!A || !A.g) return null;
    const g = A.g, off = document.createElement('canvas'); off.width = g.nx; off.height = g.ny;
    const octx = off.getContext('2d'), img = octx.createImageData(g.nx, g.ny);
    const colOf = new Map();
    A.regions.forEach((r, l) => {
      if (!r) return;
      if (r.kind === 'chamber') colOf.set(l, r.unused ? [...rgbArr(C.muted), 34] : [...rgbArr(C.chamber), 46]);
      else { const pi = A.paths.findIndex((p) => p.label === l); colOf.set(l, [...rgbArr(pathColor(Math.max(0, pi))), 46]); }
    });
    for (let j = 0; j < g.ny; j++) for (let i = 0; i < g.nx; i++) {
      const l = g.lab[j * g.nx + i]; const c = colOf.get(l); if (!c) continue;
      const o = ((g.ny - 1 - j) * g.nx + i) * 4; img.data[o] = c[0]; img.data[o + 1] = c[1]; img.data[o + 2] = c[2]; img.data[o + 3] = c[3];
    }
    octx.putImageData(img, 0, 0);
    return off;
  }
  function draw() {
    const W = view.w, H = view.h;
    ctx.setTransform(view.dpr, 0, 0, view.dpr, 0, 0);
    ctx.fillStyle = C.bg; ctx.fillRect(0, 0, W, H);
    drawGrid();
    // air regions
    if (A && A.g) {
      if (!regionImg) regionImg = buildRegionImg();
      const g = A.g; const [sxa, sy] = w2s(g.x0, g.y0 + g.ny * g.c), [sxb] = w2s(g.x0 + g.nx * g.c, 0), sx = Math.min(sxa, sxb);
      ctx.imageSmoothingEnabled = view.k * g.c < 3;
      if (MX() < 0) { ctx.save(); ctx.translate(sx + g.nx * g.c * view.k, sy); ctx.scale(-1, 1); ctx.drawImage(regionImg, 0, 0, g.nx * g.c * view.k, g.ny * g.c * view.k); ctx.restore(); }
      else ctx.drawImage(regionImg, sx, sy, g.nx * g.c * view.k, g.ny * g.c * view.k);
    }
    // the project's other cabinets: same space, faded, not editable here (click their tab to edit them)
    for (const o of otherCabs()) {
      ctx.save(); ctx.globalAlpha = 0.32; let lx = Infinity, ly = -Infinity, rx = -Infinity;
      for (const q of o.quads) {
        ctx.beginPath(); q.forEach((v, i) => { const [x, y] = w2s(v.x, v.y); i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); lx = Math.min(lx, x); rx = Math.max(rx, x); ly = Math.max(ly, y); }); ctx.closePath();
        ctx.fillStyle = o.d.material === 'mdf' ? C.mdf : C.birch; ctx.fill(); ctx.strokeStyle = C.ink; ctx.lineWidth = 1; ctx.stroke();
      }
      ctx.globalAlpha = 0.5;   // its drivers, from its own design (sizes, custom drivers, board thickness)
      const keep = design; design = o.d;
      try { for (const d of o.d.drivers || []) drawDriver(d, true); } catch (e) { console.warn('other cabinet drivers', e); } finally { design = keep; }
      ctx.restore();
      if (isFinite(lx)) { ctx.fillStyle = C.muted; ctx.font = `11.5px ${C.font}`; ctx.textAlign = 'center'; ctx.textBaseline = 'top'; ctx.fillText(`${o.d.name || 'Cabinet'} (its tab to edit)`, (lx + rx) / 2, ly + 6); }
    }
    // the room: floor and back wall used by the mic
    if (micOn() && room) {
      const [vl, vt] = s2w(0, 0), [vr, vb] = s2w(cv.clientWidth || 2000, cv.clientHeight || 2000);
      const X0 = Math.min(vl, vr), X1 = Math.max(vl, vr), Y0 = Math.min(vt, vb), Y1 = Math.max(vt, vb);
      // standing ear height: a very faint band 4.5 to 7 ft above the floor, behind everything
      {
        const lo = room.yf + 1371.6, hi = room.yf + 2133.6;
        const xa = room.side > 0 ? (isFinite(room.xf) ? room.xf : X0) : room.wall ? room.xw : X0, xb = room.side > 0 ? (room.wall ? room.xw : X1) : isFinite(room.xf) ? room.xf : X1;
        const [ax, ay] = w2s(xa, hi), [bx, by] = w2s(xb, lo);
        ctx.save(); ctx.fillStyle = rgba(C.accent, 0.045); ctx.fillRect(Math.min(ax, bx), Math.min(ay, by), Math.abs(bx - ax), Math.abs(by - ay));
        ctx.fillStyle = rgba(C.muted, 0.6); ctx.font = `10.5px ${C.font}`; ctx.textAlign = 'left'; ctx.textBaseline = 'top';
        ctx.fillText(`Standing height (ears) · ${unit() === 'in' ? '4.5–7 ft' : '1.37–2.13 m'}`, Math.min(ax, bx) + 6, Math.min(ay, by) + 4);
        ctx.restore();
      }
      ctx.save(); ctx.strokeStyle = rgba(C.muted, 0.9); ctx.lineWidth = 1.5; ctx.fillStyle = C.muted; ctx.font = `11px ${C.font}`;
      const hatch = (ax, ay, bx, by, dx, dy) => { const n = Math.ceil(Math.hypot(bx - ax, by - ay) / 14); ctx.beginPath(); for (let i = 0; i <= n; i++) { const x = ax + (bx - ax) * i / n, y = ay + (by - ay) * i / n; ctx.moveTo(x, y); ctx.lineTo(x + dx, y + dy); } ctx.globalAlpha = 0.45; ctx.lineWidth = 1; ctx.stroke(); ctx.globalAlpha = 1; ctx.lineWidth = 1.5; };
      if (room.floor) {
        const xa = room.side > 0 ? (isFinite(room.xf) ? room.xf : X0) : room.wall ? room.xw : X0, xb = room.side > 0 ? (room.wall ? room.xw : X1) : isFinite(room.xf) ? room.xf : X1;
        const [ax, ay] = w2s(xa, room.yf), [bx, by] = w2s(xb, room.yf);
        ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(bx, by); ctx.stroke(); hatch(Math.min(ax, bx), ay, Math.max(ax, bx), by, -8, 8);
        ctx.textAlign = 'left'; ctx.textBaseline = 'top'; ctx.fillText('Floor', Math.min(ax, bx) + 6, ay + 10);
      }
      if (room.ceil) {
        const xa = room.side > 0 ? (isFinite(room.xf) ? room.xf : X0) : room.wall ? room.xw : X0, xb = room.side > 0 ? (room.wall ? room.xw : X1) : isFinite(room.xf) ? room.xf : X1;
        const [ax, ay] = w2s(xa, room.yc), [bx, by] = w2s(xb, room.yc);
        ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(bx, by); ctx.stroke(); hatch(Math.min(ax, bx), ay, Math.max(ax, bx), by, -8, -8);
        ctx.textAlign = 'left'; ctx.textBaseline = 'bottom'; ctx.fillText(`Ceiling · ${fmtL(room.H)} up`, Math.min(ax, bx) + 6, ay - 10);
      }
      if (isFinite(room.xf)) {   // where the room ends: the furthest object (bounds only, not a wall yet)
        const [ax, ay] = w2s(room.xf, room.yf), [bx, by] = w2s(room.xf, room.yc);
        ctx.save(); ctx.setLineDash([5, 5]); ctx.lineWidth = 1; ctx.strokeStyle = rgba(C.muted, 0.5); ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(bx, by); ctx.stroke();
        const out = (w2s(room.xf - room.side * 10, 0)[0] - ax) > 0 ? 8 : -8;
        ctx.translate(ax + out * 1.4, (ay + by) / 2); ctx.rotate(-Math.PI / 2); ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillStyle = rgba(C.muted, 0.8);
        ctx.fillText(`Room depth ${fmtL(room.L)} (to the furthest object)`, 0, 0); ctx.restore();
      }
      if (room.wall) {
        const [ax, ay] = w2s(room.xw, room.floor ? room.yf : Y0), [bx, by] = w2s(room.xw, room.ceil ? room.yc : Y1);
        const out = (w2s(room.xw + room.side * 10, 0)[0] - ax) > 0 ? 8 : -8;   // hatch on the far side
        ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(bx, by); ctx.stroke(); hatch(ax, Math.min(ay, by), bx, Math.max(ay, by), out, 8);
        ctx.save(); ctx.translate(ax + out * 1.6, (ay + by) / 2); ctx.rotate(-Math.PI / 2); ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('Back wall', 0, 0); ctx.restore();
      }
      const ext2 = (q) => {   // a treatment's side-view extent [x0, x1, y0, y1] (after any tilt / turn)
        const b = q._box; if (!b) return null; if (!q._rot) return [b.x0, b.x1, b.y0, b.y1];
        const M = b.M, c = b.c, xs = [], ys = [];
        for (const x of [b.x0, b.x1]) for (const y of [b.y0, b.y1]) for (const z of [b.z0, b.z1]) { const d = [x - c[0], y - c[1], z - c[2]]; xs.push(c[0] + M[0][0] * d[0] + M[0][1] * d[1] + M[0][2] * d[2]); ys.push(c[1] + M[1][0] * d[0] + M[1][1] * d[1] + M[1][2] * d[2]); }
        return [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
      };
      for (const q of room.panels || []) {   // acoustic panels
        if (q.derived || q.part === 'seat') continue;   // an absorber cabinet: drawn as the cabinet; a couch's seat: drawn with its back
        if (q.part === 'back') {
          const st = (room.panels || []).find((p) => p.grp === q.grp && p.part === 'seat'), pc2 = KIND(q).col, side3 = q.wall === 'left' || q.wall === 'right';
          ctx.beginPath();
          if (q.wall === 'back' && !q._rot && st) { couchL(q._box, st._box, 'back', room.side || 1).poly.forEach(([x, y], i) => { const [px, py] = w2s(x, y); i ? ctx.lineTo(px, py) : ctx.moveTo(px, py); }); ctx.closePath(); }
          else { const e1 = ext2(q), e2 = st ? ext2(st) : e1, r = [Math.min(e1[0], e2[0]), Math.max(e1[1], e2[1]), Math.min(e1[2], e2[2]), Math.max(e1[3], e2[3])], [a1, b1] = w2s(r[0], r[2]), [a2, b2] = w2s(r[1], r[3]); ctx.rect(Math.min(a1, a2), Math.min(b1, b2), Math.abs(a2 - a1), Math.abs(b2 - b1)); }
          ctx.fillStyle = rgba(pc2, side3 ? 0.12 : 0.45); ctx.fill(); ctx.strokeStyle = pc2; ctx.setLineDash(side3 ? [4, 3] : []); ctx.stroke(); ctx.setLineDash([]);
          continue;
        }
        const sd = room.side || 1, ox = (o) => room.xw - sd * o;
        const r = q.surf === 'back' ? [room.xw, room.xw - sd * q.d, room.yf + q.v - q.h / 2, room.yf + q.v + q.h / 2]
          : q.surf === 'ceil' ? [ox(q.v - q.h / 2), ox(q.v + q.h / 2), room.yc - q.d, room.yc]
          : q.surf === 'floor' ? [ox(q.v - q.h / 2), ox(q.v + q.h / 2), room.yf, room.yf + q.d]
          : [ox(q.u - q.w / 2), ox(q.u + q.w / 2), room.yf + q.v - q.h / 2, room.yf + q.v + q.h / 2];
        if (q._box) { const b = q._box; r[0] = b.x0; r[1] = b.x1; r[2] = b.y0; r[3] = b.y1; }
        if (q._rot) { const b = q._box, M = b.M, c = b.c, xs = [], ys = [];
          for (const x of [b.x0, b.x1]) for (const y of [b.y0, b.y1]) for (const z of [b.z0, b.z1]) { const d = [x - c[0], y - c[1], z - c[2]]; xs.push(c[0] + M[0][0] * d[0] + M[0][1] * d[1] + M[0][2] * d[2]); ys.push(c[1] + M[1][0] * d[0] + M[1][1] * d[1] + M[1][2] * d[2]); }
          r[0] = Math.min(...xs); r[1] = Math.max(...xs); r[2] = Math.min(...ys); r[3] = Math.max(...ys); }
        const [a1, b1] = w2s(r[0], r[2]), [a2, b2] = w2s(r[1], r[3]);
        const pc2 = KIND(q).col;
        ctx.fillStyle = rgba(pc2, q.surf === 'left' || q.surf === 'right' ? 0.12 : 0.45); ctx.fillRect(Math.min(a1, a2), Math.min(b1, b2), Math.abs(a2 - a1), Math.abs(b2 - b1));
        ctx.strokeStyle = pc2; ctx.setLineDash(q.surf === 'left' || q.surf === 'right' ? [4, 3] : []); ctx.strokeRect(Math.min(a1, a2), Math.min(b1, b2), Math.abs(a2 - a1), Math.abs(b2 - b1)); ctx.setLineDash([]);
      }
      ctx.restore(); ctx.textBaseline = 'alphabetic';
    }
    // the dancers (NPC mics): stick figures at their current frame, side on
    if (room && npcShown()) for (const n of proj.npcs || []) {
      if (n.hidden) continue; const P = npcPose(n); if (!P) continue;
      const on = n === npcSel(), col = npcCol(n);   // selected: drawn thicker
      ctx.save(); ctx.strokeStyle = col; ctx.lineWidth = on ? 2.4 : 1.8; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      const seg = (L) => { ctx.beginPath(); for (const [a, b] of L) { if (!P[a] || !P[b]) continue; const [x1, y1] = w2s(P[a][0], P[a][1]), [x2, y2] = w2s(P[b][0], P[b][1]); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); } ctx.stroke(); };
      seg(npcEdges(npcClip(n)));
      if (P.lTh0) { ctx.lineWidth = on ? 1.2 : 0.9; seg(NPC_FINGERS); ctx.lineWidth = on ? 2.4 : 1.8; }   // the fingers
      const [hx, hy] = w2s((P.head[0] + P.crown[0]) / 2, (P.head[1] + P.crown[1]) / 2), hr = Math.max(3, 95 * view.k); ctx.beginPath(); ctx.arc(hx, hy, hr, 0, 7); ctx.fillStyle = rgba(col, 0.25); ctx.fill(); ctx.stroke();
      for (const e of npcEars(P)) {   // the ear mics: arrows out of each side of the head (seen side on)
        const [ex2, ey2] = w2s(e.x, e.y), [tx, ty] = w2s(e.x + 160 * Math.cos(e.el || 0) * Math.cos(e.an), e.y + 160 * Math.sin(e.el || 0)), L = Math.hypot(tx - ex2, ty - ey2);
        ctx.fillStyle = col; ctx.beginPath(); ctx.arc(ex2, ey2, 2.5, 0, 7); ctx.fill();
        if (L > 5) { const ux = (tx - ex2) / L, uy = (ty - ey2) / L; ctx.lineWidth = 1.6; ctx.beginPath(); ctx.moveTo(ex2, ey2); ctx.lineTo(tx - ux * 5, ty - uy * 5); ctx.stroke();
          ctx.beginPath(); ctx.moveTo(tx, ty); ctx.lineTo(tx - ux * 7 - uy * 3.5, ty - uy * 7 + ux * 3.5); ctx.lineTo(tx - ux * 7 + uy * 3.5, ty - uy * 7 - ux * 3.5); ctx.closePath(); ctx.fill(); }
      }
      ctx.font = `600 11px ${C.font}`; ctx.textAlign = 'center'; ctx.textBaseline = 'bottom'; ctx.fillStyle = col; ctx.fillText(n.name || 'NPC Mic', hx, hy - hr - 4);
      ctx.restore();
    }
    // the microphone (shared by every cabinet, drawn purple): drag it anywhere; a dashed line to where its distance is measured from.
    // Not in Dancing sim: the NPCs' ears are the mics then
    if (micOn() && !danceOn()) {
      const mc = proj.mic, [mx, my] = w2s(mc.x, mc.y), [ax, ay] = w2s(mc.ax, mc.ay), hot = drag && drag.kind === 'mic';
      ctx.save();
      ctx.setLineDash([4, 4]); ctx.strokeStyle = rgba(MICC, 0.7); ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(mx, my); ctx.stroke(); ctx.setLineDash([]);
      ctx.fillStyle = MICC; ctx.beginPath(); ctx.arc(ax, ay, 3, 0, 7); ctx.fill();
      ctx.lineWidth = hot ? 2.5 : 1.8; ctx.strokeStyle = MICC; ctx.fillStyle = rgba(MICC, 0.25);
      ctx.beginPath(); ctx.arc(mx, my, 8, 0, 7); ctx.fill(); ctx.stroke();                      // capsule
      const aim = micAim();
      if (aim) {   // the cardioid: its pickup in the upright plane through the aim, and an arrow where it points (both seen side on)
        const sh = cardioidShape(aim, 450), at = (o) => w2s(mc.x + o[0], mc.y + o[1]);
        ctx.save(); ctx.strokeStyle = rgba(MICC, 0.8); ctx.fillStyle = rgba(MICC, 0.08); ctx.lineWidth = 1.2; ctx.setLineDash([4, 3]);
        ctx.beginPath(); sh.vert.forEach((o, i) => { const [x, y] = at(o); i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); }); ctx.closePath(); ctx.fill(); ctx.stroke(); ctx.setLineDash([]);
        const [tx, ty] = at(sh.tip), L = Math.hypot(tx - mx, ty - my);
        if (L > 6) {
          const ux = (tx - mx) / L, uy = (ty - my) / L; ctx.lineWidth = 2; ctx.strokeStyle = MICC; ctx.fillStyle = MICC;
          ctx.beginPath(); ctx.moveTo(mx, my); ctx.lineTo(tx - ux * 8, ty - uy * 8); ctx.stroke();
          ctx.beginPath(); ctx.moveTo(tx, ty); ctx.lineTo(tx - ux * 10 - uy * 5, ty - uy * 10 + ux * 5); ctx.lineTo(tx - ux * 10 + uy * 5, ty - uy * 10 - ux * 5); ctx.closePath(); ctx.fill();
        } else { ctx.fillStyle = MICC; ctx.beginPath(); ctx.arc(mx, my, 3, 0, 7); ctx.fill(); }   // pointing straight into or out of the screen
        ctx.restore();
      }
      const dist = Math.hypot(mc.x - mc.ax, mc.y - mc.ay, mc.z || 0) / 1000, vp = volOn() ? micPts() : null;
      if (vp) {   // the volume it averages over: its side-view extent, and the points
        const v = mc.vol, into = -(room.side || 1), [p0x, p0y] = w2s(room.xw + into * v.d[0], room.yf + v.h[0]), [p1x, p1y] = w2s(room.xw + into * v.d[1], room.yf + v.h[1]);
        ctx.fillStyle = rgba(MICC, 0.09); ctx.fillRect(Math.min(p0x, p1x), Math.min(p0y, p1y), Math.abs(p1x - p0x), Math.abs(p1y - p0y));
        ctx.setLineDash([5, 4]); ctx.strokeStyle = rgba(MICC, 0.85); ctx.lineWidth = 1.2; ctx.strokeRect(Math.min(p0x, p1x), Math.min(p0y, p1y), Math.abs(p1x - p0x), Math.abs(p1y - p0y)); ctx.setLineDash([]);
        ctx.fillStyle = MICC; for (let i = 0; i < vp.length; i += vp.nO) { const [qx, qy] = w2s(vp[i].x, vp[i].y); ctx.fillRect(qx - 1.5, qy - 1.5, 3, 3); }
      }
      ctx.font = `600 11.5px ${C.font}`; ctx.textAlign = 'left'; ctx.textBaseline = 'middle'; ctx.fillStyle = MICC;
      ctx.fillText(`Mic · ${dist.toFixed(2)} m from ${mc.auto ? `${mc.cab}'s ${mc.what}` : 'the reference'}${vp ? ` · average over ${vp.nP} points` : ''}${micAim() ? ` · cardioid, pan ${(+mc.pan || 0) > 0 ? '+' : ''}${Math.round(+mc.pan || 0)}°` : ''}`, mx + 13, my);
      ctx.restore(); ctx.textBaseline = 'alphabetic';
    }
    // panels
    const mat = design.material === 'mdf' ? { f: C.mdf, e: C['mdf-edge'] } : { f: C.birch, e: C['birch-edge'] };
    for (const p of design.panels) {
      const q = HG.panelQuad(p, design.t);
      ctx.beginPath(); q.forEach((v, i) => { const [x, y] = w2s(v.x, v.y); i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); }); ctx.closePath();
      if (p.fabric) {   // acoustic fabric: a light dashed strip
        ctx.fillStyle = rgba(C.muted, 0.18); ctx.fill(); ctx.setLineDash([4, 3]); ctx.strokeStyle = isSel('panel', p.id) ? C.accent : C.muted; ctx.lineWidth = 1.2; ctx.stroke(); ctx.setLineDash([]);
        continue;
      }
      ctx.fillStyle = mat.f; ctx.fill();
      if (design.material !== 'mdf' && view.k * design.t > 14) { // ply layers
        ctx.save(); ctx.clip(); ctx.strokeStyle = C['birch-ply']; ctx.lineWidth = 0.6;
        const L = hyp(p.x2 - p.x1, p.y2 - p.y1) || 1, nx = -(p.y2 - p.y1) / L, ny = (p.x2 - p.x1) / L, plies = 13;
        for (let k = 1; k < plies; k++) { const o = -design.t / 2 + design.t * k / plies; const [a, b] = w2s(p.x1 + nx * o, p.y1 + ny * o), [c, d] = w2s(p.x2 + nx * o, p.y2 + ny * o); ctx.beginPath(); ctx.moveTo(a, b); ctx.lineTo(c, d); ctx.stroke(); }
        ctx.restore();
      }
      ctx.beginPath(); q.forEach((v, i) => { const [x, y] = w2s(v.x, v.y); i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); }); ctx.closePath();
      const s = isSel('panel', p.id), hv = hover && hover.t === 'panel' && hover.id === p.id;
      ctx.strokeStyle = s ? C.accent : hv ? C.ink : mat.e; ctx.lineWidth = s ? 2 : 1; ctx.stroke();
      if (s) { for (const [x, y] of [w2s(p.x1, p.y1), w2s(p.x2, p.y2)]) { ctx.fillStyle = C.raised; ctx.strokeStyle = C.accent; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(x, y, 5, 0, 7); ctx.fill(); ctx.stroke(); } }
    }
    // board labels: name when hovering a board's middle, length when hovering elsewhere on it, and live lengths of
    // every board being changed (dragged end + all boards joined there, a sideways slide, a slider)
    {
      const show = new Map(); // panel id -> 'name' | 'len'
      if (design.labelsAlways) design.panels.forEach((p) => show.set(p.id, 'name'));
      if (drag && (drag.kind === 'pend')) { show.set(drag.id, 'len'); (drag.joints || []).forEach((j) => { if (j.kind === 'pend' && !(drag.loose)) show.set(j.id, 'len'); }); }
      else if (drag && drag.kind === 'perp') { show.set(drag.id, 'len'); drag.joined.forEach((j) => show.set(j.id, 'len')); }
      else if (drag && drag.kind === 'move') sel.forEach((q) => { if (q.t === 'panel') show.set(q.id, 'len'); });
      else if (sliding) sel.forEach((q) => { if (q.t === 'panel') show.set(q.id, 'len'); });
      else if (!drag && tool === 'select' && hover) {
        if (hover.t === 'panel') show.set(hover.id, hover.zone === 'center' ? 'name' : 'len');
        if (hover.t === 'pend') { show.set(hover.id, 'len'); jointEnds('pend', hover.id, hover.end).forEach((j) => { if (j.kind === 'pend') show.set(j.id, 'len'); }); }
      }
      if (show.size) {
        const names = partNames();
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        for (const p of design.panels) {
          const what = show.get(p.id); if (!what) continue;
          const [a, b] = w2s(p.x1, p.y1), [c, d] = w2s(p.x2, p.y2);
          const isLen = what === 'len';
          const txt = isLen ? fmtL(hyp(p.x2 - p.x1, p.y2 - p.y1), isIn() ? 2 : undefined) : names.get(p.id);
          ctx.font = `600 ${isLen ? 11.5 : 10.5}px ${isLen ? C.mono : C.font}`;
          const tw = ctx.measureText(txt).width;
          let ang = Math.atan2(d - b, c - a); if (ang > Math.PI / 2) ang -= Math.PI; if (ang < -Math.PI / 2) ang += Math.PI;
          const off = ((p.t || design.t) / 2) * view.k + 9, nx = Math.sin(ang), ny = -Math.cos(ang);
          ctx.save(); ctx.translate((a + c) / 2 + nx * off, (b + d) / 2 + ny * off); ctx.rotate(ang);
          ctx.fillStyle = rgba(C.raised, 0.92); ctx.strokeStyle = isLen ? C.accent : C.line; ctx.lineWidth = 1;
          ctx.beginPath(); ctx.roundRect ? ctx.roundRect(-tw / 2 - 5, -8, tw + 10, 16, 4) : ctx.rect(-tw / 2 - 5, -8, tw + 10, 16); ctx.fill(); ctx.stroke();
          ctx.fillStyle = isLen ? C.accent : C.ink; ctx.fillText(txt, 0, 0.5); ctx.restore();
        }
        ctx.textBaseline = 'alphabetic';
      }
    }
    // boundaries
    for (const b of design.boundaries) {
      const [a, c] = w2s(b.x1, b.y1), [d, e] = w2s(b.x2, b.y2);
      ctx.setLineDash([6, 4]); ctx.strokeStyle = isSel('boundary', b.id) ? C.accent : C.chamber; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(a, c); ctx.lineTo(d, e); ctx.stroke(); ctx.setLineDash([]);
    }
    // region labels
    // a chamber's volume and tuning show only while the pointer is inside it
    const under = (() => { const g = A && A.g; if (!g || mouse.out) return -9; const i = Math.floor((mouse.wx - g.x0) / g.c), j = Math.floor((mouse.wy - g.y0) / g.c); return i < 0 || j < 0 || i >= g.nx || j >= g.ny ? -9 : g.lab[j * g.nx + i]; })();
    if (A && A.regions) A.regions.forEach((r, l) => {
      if (!r || r.kind !== 'chamber' || r.unused || l !== under) return;
      const [x, y] = w2s(r.cx, r.cy);
      tag(`${fmtV(r.Vnet || r.V)}${r.fb ? ` · fb ${r.fb.toFixed(0)} Hz` : ''}`, x, y, C.chamber, true);
    });
    drawFiber();
    // paths
    if (A && A.paths) A.paths.forEach((P, pi) => drawPath(P, pi));
    design.paths.forEach((p) => { if (!A || !A.paths || !A.paths.some((q) => q.src.id === p.id)) drawPolyline(p.pts, C.air, true); });
    // drivers
    for (const d of design.drivers) drawDriver(d);
    // selected curved boards: centre-line, end handles and the round bend handle
    for (const s0 of sel) if (s0.t === 'arc') { const g = (design.arcs || []).find((q) => q.id === s0.id); if (g) drawArcSel(g); }
    // draft
    if (draft) drawDraft();
    if (cmd && cmd.step) drawCmdPreview();
    if (snapInfo && (tool === 'panel' || tool === 'boundary' || tool === 'fabric' || drag || (cmd && cmd.step))) {
      const [x, y] = w2s(snapInfo.x, snapInfo.y); ctx.strokeStyle = C.accent; ctx.lineWidth = 1.5;
      if (snapInfo.kind === 'corner' || snapInfo.kind === 'end') ctx.strokeRect(x - 5, y - 5, 10, 10);
      else if (snapInfo.kind === 'face' || snapInfo.kind === 'mid') { ctx.beginPath(); ctx.moveTo(x - 6, y + 5); ctx.lineTo(x, y - 6); ctx.lineTo(x + 6, y + 5); ctx.closePath(); ctx.stroke(); }
      else { ctx.beginPath(); ctx.moveTo(x - 5, y); ctx.lineTo(x + 5, y); ctx.moveTo(x, y - 5); ctx.lineTo(x, y + 5); ctx.stroke(); }
    }
    // hover hints for the three grab zones on a board
    const hz = drag && drag.kind === 'perp' ? { t: 'panel', id: drag.id, zone: 'perp' } : (tool === 'select' && !drag ? hover : null);
    if (hz && hz.t === 'panel' && hz.zone === 'perp') {
      const p = design.panels.find((q) => q.id === hz.id);
      if (p) {
        const L = hyp(p.x2 - p.x1, p.y2 - p.y1) || 1, nx = -(p.y2 - p.y1) / L, ny = (p.x2 - p.x1) / L;
        const pr = HG.project([{ x: p.x1, y: p.y1 }, { x: p.x2, y: p.y2 }], drag ? mouse.wx : mouse.wx, drag ? mouse.wy : mouse.wy);
        const [cx0, cy0] = w2s(pr.x, pr.y), vx = MX() * nx, vy = -ny, a = 22;
        ctx.strokeStyle = C.accent; ctx.fillStyle = C.accent; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(cx0 - vx * a, cy0 - vy * a); ctx.lineTo(cx0 + vx * a, cy0 + vy * a); ctx.stroke();
        for (const sg of [1, -1]) { const tx = cx0 + vx * a * sg, ty = cy0 + vy * a * sg; ctx.beginPath(); ctx.moveTo(tx + vx * 6 * sg, ty + vy * 6 * sg); ctx.lineTo(tx - vy * 5, ty + vx * 5); ctx.lineTo(tx + vy * 5, ty - vx * 5); ctx.closePath(); ctx.fill(); }
        if (drag && drag.kind === 'perp') tag(`${drag.d >= 0 ? '+' : '−'}${fmtL(Math.abs(drag.d))}${drag.joined.length ? ` · ${drag.joined.length} joined board${drag.joined.length > 1 ? 's' : ''} follow` : ''}`, cx0 + 26, cy0 - 26, C.accent);
      }
    }
    // end handles: the grabbed end, plus rings on every end joined to it (they move together unless Shift is held)
    const endHint = drag && (drag.kind === 'pend' || drag.kind === 'bend') ? { t: drag.kind, id: drag.id, end: drag.end, joints: drag.joints, loose: drag.loose } : (hz && (hz.t === 'pend' || hz.t === 'bend') ? { ...hz, joints: jointEnds(hz.t, hz.id, hz.end), loose: RH() ? mods.alt : !!(window.event && window.event.shiftKey) } : null);
    if (endHint) {
      const p = (endHint.t === 'pend' ? design.panels : design.boundaries).find((q) => q.id === endHint.id);
      if (p) {
        const [x, y] = w2s(endHint.end === 1 ? p.x1 : p.x2, endHint.end === 1 ? p.y1 : p.y2);
        ctx.strokeStyle = C.accent; ctx.fillStyle = C.raised; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(x, y, 6, 0, 7); ctx.fill(); ctx.stroke();
        for (const j of endHint.joints || []) {
          const q = (j.kind === 'pend' ? design.panels : design.boundaries).find((r) => r.id === j.id); if (!q) continue;
          const [jx, jy] = w2s(j.end === 1 ? q.x1 : q.x2, j.end === 1 ? q.y1 : q.y2);
          ctx.strokeStyle = endHint.loose ? C.muted : C.accent; ctx.lineWidth = 1.5; ctx.setLineDash(endHint.loose ? [2, 2] : []);
          ctx.beginPath(); ctx.arc(jx, jy, 9, 0, 7); ctx.stroke(); ctx.setLineDash([]);
        }
        if (drag && endHint.joints && endHint.joints.length) tag(endHint.loose ? `${RH() ? 'Alt' : 'Shift'}: this end only` : `moving ${endHint.joints.length + 1} joined ends`, x + 12, y - 16, endHint.loose ? C.muted : C.accent);
      }
    }
    if (ctxEl && jointHi) { const [x, y] = w2s(jointHi.x, jointHi.y); ctx.strokeStyle = C.accent; ctx.lineWidth = 2; ctx.setLineDash([3, 2]); ctx.beginPath(); ctx.arc(x, y, 12, 0, 7); ctx.stroke(); ctx.setLineDash([]); }
    if (drag && drag.kind === 'marquee') {
      const [a, b] = w2s(drag.wx, drag.wy), [c, d] = w2s(drag.x2, drag.y2), crossing = !drag.rhino || c < a;   // Rhino: a window box is drawn solid, a crossing box dashed
      if (drag.rhino) { ctx.fillStyle = rgba(C.accent, crossing ? 0.1 : 0.05); ctx.fillRect(Math.min(a, c), Math.min(b, d), Math.abs(c - a), Math.abs(d - b)); }
      ctx.setLineDash(crossing ? [4, 3] : []); ctx.strokeStyle = C.accent; ctx.lineWidth = 1; ctx.strokeRect(Math.min(a, c), Math.min(b, d), Math.abs(c - a), Math.abs(d - b)); ctx.setLineDash([]);
    }
    drawOverallDims();
    drawScale();
    renderStatus();
    sync3d(); rhStatus();
  }
  function drawGrid() {
    const W = view.w, H = view.h;
    const u = unit();
    const steps = (u === 'in' ? [0.1, 0.5, 1, 6, 12, 48] : u === 'cm' ? [1, 5, 10, 50, 100] : [1, 5, 10, 50, 100, 500]).map((v) => v * UDIV[u]).filter((v) => v >= gridStep() - 1e-9);
    let minor = steps.find((s) => s * view.k >= 8) || steps[steps.length - 1];
    const major = steps.find((s) => s > minor * 1.01 && s * view.k >= 40) || minor * 10;
    const [xa, y1] = s2w(0, 0), [xb, y0] = s2w(W, H), x0 = Math.min(xa, xb), x1 = Math.max(xa, xb);
    for (const [step, col] of [[minor, C.grid], [major, C.grid2]]) {
      ctx.strokeStyle = col; ctx.lineWidth = 1; ctx.beginPath();
      for (let x = Math.ceil(x0 / step) * step; x <= x1; x += step) { const [sx] = w2s(x, 0); ctx.moveTo(Math.round(sx) + 0.5, 0); ctx.lineTo(Math.round(sx) + 0.5, H); }
      for (let y = Math.ceil(y0 / step) * step; y <= y1; y += step) { const [, sy] = w2s(0, y); ctx.moveTo(0, Math.round(sy) + 0.5); ctx.lineTo(W, Math.round(sy) + 0.5); }
      ctx.stroke();
    }
  }
  /** Overall outside height (left of the cabinet, set out by 10 % of its width) and width (above it, set out by
   *  10 % of its height), in inches, plus the working unit when that is not inches. */
  function drawOverallDims() {
    if (!design.panels.length || design.hideDims) return;
    let wx0 = Infinity, wx1 = -Infinity, wy0 = Infinity, wy1 = -Infinity;
    for (const p of design.panels) for (const v of HG.panelQuad(p, design.t)) { wx0 = Math.min(wx0, v.x); wx1 = Math.max(wx1, v.x); wy0 = Math.min(wy0, v.y); wy1 = Math.max(wy1, v.y); }
    const H = wy1 - wy0, Wd = wx1 - wx0;
    const [sa] = w2s(wx0, 0), [sb] = w2s(wx1, 0), [, top] = w2s(0, wy1), [, bot] = w2s(0, wy0);
    const left = Math.min(sa, sb), right = Math.max(sa, sb);
    const txt = (mm) => `${(mm / 25.4).toFixed(2)}"` + (isIn() ? '' : `  (${fmtL(mm)})`);
    ctx.save();
    ctx.strokeStyle = C.muted; ctx.fillStyle = C.muted; ctx.lineWidth = 1;
    const arrow = (x, y, dx, dy) => { ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x - dx * 7 - dy * 3, y - dy * 7 + dx * 3); ctx.lineTo(x - dx * 7 + dy * 3, y - dy * 7 - dx * 3); ctx.closePath(); ctx.fill(); };
    const label = (t, x, y, rot) => {
      ctx.save(); ctx.translate(x, y); if (rot) ctx.rotate(-Math.PI / 2);
      ctx.font = `600 12px ${C.mono}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      const w = ctx.measureText(t).width; ctx.fillStyle = C.bg; ctx.fillRect(-w / 2 - 5, -9, w + 10, 18);
      ctx.fillStyle = C.ink; ctx.fillText(t, 0, 0.5); ctx.restore();
    };
    // height, to the left
    const xd = left - Math.max(18, 0.10 * (right - left));
    ctx.beginPath(); ctx.moveTo(left - 4, top); ctx.lineTo(xd - 6, top); ctx.moveTo(left - 4, bot); ctx.lineTo(xd - 6, bot); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(xd, top); ctx.lineTo(xd, bot); ctx.stroke(); arrow(xd, top, 0, -1); arrow(xd, bot, 0, 1);
    label(txt(H), xd, (top + bot) / 2, true);
    // width, above
    const yd = top - Math.max(18, 0.10 * (bot - top));
    ctx.strokeStyle = C.muted; ctx.fillStyle = C.muted;
    ctx.beginPath(); ctx.moveTo(left, top - 4); ctx.lineTo(left, yd - 6); ctx.moveTo(right, top - 4); ctx.lineTo(right, yd - 6); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(left, yd); ctx.lineTo(right, yd); ctx.stroke(); arrow(left, yd, -1, 0); arrow(right, yd, 1, 0);
    label(txt(Wd), (left + right) / 2, yd, false);
    ctx.restore();
  }
  function drawScale() {
    const target = 120 / view.k; const nice = isIn() ? [1, 2, 6, 12, 24, 48].map((v) => v * 25.4) : [10, 20, 50, 100, 200, 500, 1000, 2000];
    const scaleTxt = (L) => isIn() ? `${(L / 25.4).toFixed(0)}"` : unit() === 'cm' ? `${L / 10} cm` : `${L} mm`;
    const L = nice.find((v) => v >= target) || nice[nice.length - 1];
    const x = view.w - 20 - L * view.k, y = view.h - 18;
    ctx.strokeStyle = C.muted; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + L * view.k, y); ctx.moveTo(x, y - 4); ctx.lineTo(x, y + 4); ctx.moveTo(x + L * view.k, y - 4); ctx.lineTo(x + L * view.k, y + 4); ctx.stroke();
    ctx.fillStyle = C.muted; ctx.font = `11px ${C.mono}`; ctx.textAlign = 'center'; ctx.fillText(scaleTxt(L), x + L * view.k / 2, y - 6);
  }
  function tag(text, x, y, col, center) {
    ctx.font = `600 11px ${C.font}`; const w = ctx.measureText(text).width + 10;
    const bx = center ? x - w / 2 : x, by = y - 9;
    ctx.fillStyle = rgba(C.raised, 0.9); ctx.strokeStyle = col; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.roundRect ? ctx.roundRect(bx, by, w, 18, 4) : ctx.rect(bx, by, w, 18); ctx.fill(); ctx.stroke();
    ctx.fillStyle = col; ctx.textAlign = 'left'; ctx.textBaseline = 'middle'; ctx.fillText(text, bx + 5, y + 0.5); ctx.textBaseline = 'alphabetic';
  }
  function drawPolyline(pts, col, dashed) {
    ctx.strokeStyle = col; ctx.lineWidth = 2; if (dashed) ctx.setLineDash([7, 5]);
    ctx.beginPath(); pts.forEach((v, i) => { const [x, y] = w2s(v.x, v.y); i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); }); ctx.stroke(); ctx.setLineDash([]);
  }
  /** the chosen port edges at each open end of a path (a mouth, or a port into a chamber). Rounded: both board corners
   *  cut to a 3/4" roundover. Flared: a curved lip on each wall carrying it out past the opening, radius about the slot
   *  height (1 to 6"), the way a flared port end is built (too big to cut into one board). Square-cut ends stay plain. */
  function drawEdges(P, pi) {
    const p = P.src, ek = EDGES[p.edge] ? p.edge : 'square', S = P.m && P.m.samples;
    if (ek === 'square' || !P.ends || !S || !S.length) return;
    const col = pathColor(pi), mat = design.material === 'mdf' ? { f: C.mdf, e: C['mdf-edge'] } : { f: C.birch, e: C['birch-edge'] };
    P.ends.forEach((e, k) => {
      if (e.kind !== 'open' && e.kind !== 'chamber') return;
      const sm = k ? S[S.length - 1] : S[0], tl = Math.hypot(sm.tx || 0, sm.ty || 0) || 1;
      const ox = (k ? 1 : -1) * (sm.tx || 0) / tl, oy = (k ? 1 : -1) * (sm.ty || 0) / tl;   // out of the airway, through the opening
      const h = (sm.dL || 0) + (sm.dR || 0); if (!(h > 0)) return;
      for (const [sg, dist] of [[1, sm.dL || 0], [-1, sm.dR || 0]]) {
        const wx = sm.x + sg * sm.nx * dist, wy = sm.y + sg * sm.ny * dist, ux = sg * sm.nx, uy = sg * sm.ny;   // the wall at the opening; away from the airway
        const arc = [];
        if (ek === 'round') {   // cut into the corner: from r back along the wall, round to r along the board's end
          const r = 19.05, cx = wx - ox * r + ux * r, cy = wy - oy * r + uy * r;
          for (let i = 0; i <= 18; i++) { const a = i / 18 * Math.PI / 2; arc.push(w2s(cx + (-ux * Math.cos(a) + ox * Math.sin(a)) * r, cy + (-uy * Math.cos(a) + oy * Math.sin(a)) * r)); }
          const [Wx, Wy] = w2s(wx, wy);
          ctx.beginPath(); ctx.moveTo(Wx, Wy); arc.forEach(([x, y]) => ctx.lineTo(x, y)); ctx.closePath(); ctx.fillStyle = C.bg; ctx.fill();   // the wood taken off
        } else {   // a lip: the wall carries on through the opening and curves away from the airway
          const r = Math.max(25.4, Math.min(152.4, h)), cx = wx + ux * r, cy = wy + uy * r, t = Math.min(design.t || 18, r * 0.5);
          for (let i = 0; i <= 24; i++) { const a = i / 24 * Math.PI / 2; arc.push(w2s(cx + (-ux * Math.cos(a) + ox * Math.sin(a)) * r, cy + (-uy * Math.cos(a) + oy * Math.sin(a)) * r)); }
          const back = []; for (let i = 24; i >= 0; i--) { const a = i / 24 * Math.PI / 2, rr = r - t; back.push(w2s(cx + (-ux * Math.cos(a) + ox * Math.sin(a)) * rr - ux * 0, cy + (-uy * Math.cos(a) + oy * Math.sin(a)) * rr)); }
          ctx.beginPath(); [...arc, ...back].forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); ctx.closePath();
          ctx.fillStyle = mat.f; ctx.fill(); ctx.strokeStyle = mat.e; ctx.lineWidth = 1; ctx.stroke();   // the lip's wood, a board thick
        }
        ctx.beginPath(); arc.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); ctx.strokeStyle = col; ctx.lineWidth = 2.2; ctx.stroke();   // the surface the air follows
      }
    });
  }
  function drawPath(P, pi) {
    drawEdges(P, pi);
    const p = P.src, col = pathColor(pi), S = P.m.samples, selected = isSel('path', p.id);
    // cross-section ticks
    ctx.strokeStyle = rgba(col, selected ? 0.55 : 0.32); ctx.lineWidth = 1;
    const every = Math.max(1, Math.round(30 / (view.k * 8)));
    ctx.beginPath();
    S.forEach((s, i) => { if (i % every) return; const [a, b] = w2s(s.x + s.nx * s.dL, s.y + s.ny * s.dL), [c, d] = w2s(s.x - s.nx * s.dR, s.y - s.ny * s.dR); ctx.moveTo(a, b); ctx.lineTo(c, d); });
    ctx.stroke();
    drawPolyline(p.pts, col, true);
    // arrows along the path
    ctx.fillStyle = col;
    for (let s = 120; s < P.m.L - 40; s += 260) {
      const q = HG.pointAt(p.pts, s); const [x, y] = w2s(q.x, q.y); const a = Math.atan2(-q.ty, MX() * q.tx);
      ctx.save(); ctx.translate(x, y); ctx.rotate(a); ctx.beginPath(); ctx.moveTo(6, 0); ctx.lineTo(-4, -5); ctx.lineTo(-4, 5); ctx.closePath(); ctx.fill(); ctx.restore();
    }
    // vertices
    p.pts.forEach((v, i) => { const [x, y] = w2s(v.x, v.y); ctx.fillStyle = selected ? col : C.raised; ctx.strokeStyle = col; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(x, y, selected ? 5 : 3.5, 0, 7); ctx.fill(); ctx.stroke(); });
    // end markers + labels
    if (P.ends) P.ends.forEach((e, k) => {
      const [x, y] = w2s(e.x, e.y);
      const word = e.kind === 'open' ? 'mouth' : e.kind === 'closed' ? 'closed' : e.kind === 'chamber' ? (e.endCorr ? 'port → chamber' : '→ chamber') : '→ joins ' + nameOf(e.path);
      const ek = EDGES[p.edge] ? p.edge : 'square', edgeTxt = (e.kind === 'open' || e.kind === 'chamber') && ek !== 'square' ? ` · ${EDGES[ek].name.toLowerCase()} edges` : '';
      const txt = `${p.name}${k ? ' end' : ' start'} · ${word} · ${(e.S * 1e4).toFixed(0)} cm²${edgeTxt}`;
      const near = !mouse.out && Math.hypot(mouse.x - x, mouse.y - y) < 40;   // shown only while the pointer is at that end
      if (near || hotVert(p, k === 0 ? 0 : p.pts.length - 1)) tag(txt, x + 8, y + (k ? -14 : 14), col);
    });
    p.pts.forEach((v, i) => { if (i === 0 || i === p.pts.length - 1 || !hotVert(p, i)) return; const smp = S.reduce((a, s) => (Math.abs(s.x - v.x) + Math.abs(s.y - v.y) < Math.abs(a.x - v.x) + Math.abs(a.y - v.y) ? s : a), S[0]); const [x, y] = w2s(v.x, v.y); tag(`${(smp.h * design.W / 100).toFixed(0)} cm²`, x + 8, y, col); });
  }
  // a path point is "hot" while the pointer is over it or it is being dragged: only then show its readout
  const hotVert = (p, i) => (drag && drag.kind === 'vert' && drag.id === p.id && drag.i === i) || (!drag && hover && hover.t === 'vert' && hover.id === p.id && hover.i === i);
  const nameOf = (pid) => (design.paths.find((p) => p.id === pid) || {}).name || '?';
  /** Driver body in local coordinates. Front mount: flange on the baffle face the cone fires from, basket through
   *  the cutout. Rear mount: driver fitted from the inside, flange against the opposite face, firing out through
   *  the cutout (the whole driver sits one board thickness further back). */
  /** 'neo' or 'ferrite': the listing says so when it can (build.js), otherwise the makers' model naming decides. */
  function magType(s) {
    if (!s) return 'ferrite';
    if (s.mag) return s.mag;
    const b = String(s.b || '').toLowerCase(), m = String(s.m || '').replace(/\s*\(.*?\)\s*/g, ' ').trim();
    if (/neodym|\bneo\b/i.test(m)) return 'neo';
    if (/beyma/.test(b)) return /nd\b/i.test(m) ? 'neo' : 'ferrite';
    if (/lavoce/.test(b)) return /^[a-z]{2}n/i.test(m) ? 'neo' : 'ferrite';
    if (/eminence/.test(b)) return /lite|neo/i.test(m) ? 'neo' : 'ferrite';
    if (/b&c/.test(b)) return /^\d+\s*(n|ds|bg|ipal)/i.test(m) ? 'neo' : 'ferrite';
    if (/faital/.test(b)) return /^\d+\s*(xl|rs|rw|nrb|hx)/i.test(m) ? 'neo' : 'ferrite';
    return 'ferrite';
  }
  /** a neodymium driver's side profile from its sizes: basket tapering in to a compact motor (z from the flange face, radius) */
  function neoProfile(dm) {
    const R = dm.outer / 2, rc = Math.max(dm.cutout / 2, R * 0.8), D = dm.depth, fl = Math.max(6, dm.flange);
    const rm = Math.max(0.2 * R, Math.min(dm.mag / 2, 0.3 * R));
    return [[0, R], [fl, R], [fl, rc], [D * 0.5, rm * 1.55], [D * 0.6, rm * 1.15], [D * 0.66, rm], [D * 0.95, rm], [D, rm * 0.82]];
  }
  /** a compression driver on its horn, in the side view: [u across the board, v out of its front face] outlines.
   *  The flange sits on the board's front face (front mount), the body goes back through the cutout to the collar the
   *  driver screws into; without a horn, the driver's nose goes through the board. In the side view the horn shows its
   *  narrow side (mouth height) unless it is turned 90 degrees. */
  function cdLocal(d, dm) {
    const t = design.t, hn = hornFor(d), s = specOf(d.key) || {}, dd = s.dims || {};
    const Rd = (dd.outer_dia || 115) / 2, body = dd.body || Math.max(30, (dd.depth_total || 71) - (dd.nose || 19)), nose = dd.nose || 19, ex = (s.Exit || 25) / 2;
    let vm, vThroat, prof, inner = null;
    if (hn) {
      const fT = hn.flangeT || 6, fh = (d.hrot ? hn.flangeW : hn.flangeH) / 2, ch = (d.hrot ? hn.cutW : hn.cutH) / 2, mh = (d.hrot ? hn.mouthW : hn.mouthH) / 2;
      const rc = (hn.collar || 50) / 2, cl = hn.collarL || 40;
      vm = t / 2 + fT; vThroat = vm - hn.depth;
      const vB = vThroat + cl;   // where the body meets the collar
      prof = [[fh, vm], [fh, t / 2], [ch, t / 2]];
      for (let i = 1; i <= 8; i++) { const a = i / 8; prof.push([rc + (ch - rc) * Math.pow(1 - a, 1.8), t / 2 + (vB - t / 2) * a]); }   // the body narrowing to the collar
      prof.push([rc, vThroat]);
      // inside: the flare from the throat to the mouth (its profile: exponential, or a waveguide), in the side view's plane
      const vF = vm - hn.L;
      inner = []; for (let i = 0; i <= 12; i++) { const x = hn.L * i / 12, p = HG.hornProfile(hn, x); inner.push([d.hrot ? p.w : p.h, vF + x]); }
      inner[inner.length - 1][0] = mh;
      inner.unshift([hn.throat / 2, vThroat]);
      const outAt = (v) => { for (let i = 3; i < prof.length; i++) if (prof[i][1] <= v) { const a = prof[i - 1], b = prof[i]; return a[0] + (b[0] - a[0]) * (v - a[1]) / ((b[1] - a[1]) || 1); } return rc; };
      for (const q of inner) if (q[1] < t / 2) q[0] = Math.min(q[0], outAt(q[1]) - 2);   // behind the board the flare stays inside the body (the lip in the flange opens it to the mouth)
    } else { vm = t / 2; vThroat = t / 2 - nose; prof = [[ex + 6, t / 2], [ex + 6, vThroat]]; }   // bare: its threaded nose through the board
    const vb = vThroat - body, ch2 = Math.min(10, body * 0.2);
    prof.push([Rd, vThroat], [Rd, vb + ch2], [Rd - ch2, vb], [0, vb]);   // the driver: its body behind the collar
    const outline = prof.map(([u, v]) => [u, v]).concat(prof.slice().reverse().map(([u, v]) => [-u, v]));
    return {
      dm, rear: false, mp: t / 2, outline, horn: hn, inner, prof, vm, vThroat, Rd, body,
      pf: { R: Math.max(...prof.map((q) => q[0])), depth: vm - vb, flz: 0, front: vm, back: vb },
      front: vm, back: vb, R: Math.max(...prof.map((q) => q[0])), rc: ex, rm: Rd,
      lbl: { v: vThroat - body / 2, w: Rd * 1.7, h: body * 0.55 },
      flange: [[0, 0]], cone: [[0, vm], [0, vm], [0, vm], [0, vm]], basket: [[0, 0]], magnet: [[0, 0]],
    };
  }
  function driverLocal(d) {
    const dm = driverDims(d.key), t = design.t, rear = d.mountStyle === 'rear';
    if (isCD(specOf(d.key))) return cdLocal(d, dm);
    const fl = Math.max(4, dm.flange * 0.6);
    const mp = rear ? -t / 2 : t / 2;                    // mounting face the flange is screwed to
    const front = rear ? mp - fl : mp;                    // where the cone opens
    const back = mp - dm.depth;                           // back of the magnet (depth from the mounting face)
    const R = dm.outer / 2, rc = dm.cone / 2, rm = dm.mag / 2;
    const basketTop = rear ? mp - fl : -t / 2;            // where the basket leaves the board
    // traced side profile from the technical drawing: [[z from flange face, radius], ...]
    const spec = specOf(d.key) || {}, mt = magType(spec);
    let outline = null, pf = null;
    // neo: the traced outline from its drawing, else one built from its sizes; ferrite: the block-magnet drawing (below)
    const prof = mt === 'neo' ? (spec.prof && spec.prof.length > 3 ? spec.prof : neoProfile(dm)) : null;
    if (prof) {
      const pr = prof, Rp = Math.max(...pr.map((q) => q[1]));
      const flz = (pr.find((q) => q[1] < 0.95 * Rp) || [0])[0];
      const v = (z) => rear ? -t / 2 - z : t / 2 + flz - z;   // flange's back face on the board (front mount) / its front face (rear mount)
      const right = pr.map(([z, r]) => [r, v(z)]), left = pr.slice().reverse().map(([z, r]) => [-r, v(z)]);
      outline = right.concat(left);
      pf = { R: Rp, depth: pr[pr.length - 1][0], flz, front: v(flz), back: v(pr[pr.length - 1][0]) };
    }
    return {
      dm, rear, mp, outline, pf,
      front: pf ? pf.front : front, back: pf ? pf.back : back, R: pf ? pf.R : R, rc, rm,
      flange: rear ? [[-R, mp - fl], [R, mp - fl], [R, mp], [-R, mp]] : [[-R, mp], [R, mp], [R, mp + fl], [-R, mp + fl]],
      cone: [[-rc, front - 4], [rc, front - 4], [rc * 0.28, back + dm.magDepth + dm.depth * 0.12], [-rc * 0.28, back + dm.magDepth + dm.depth * 0.12]],
      basket: [[-dm.cutout / 2, basketTop], [dm.cutout / 2, basketTop], [rm * 0.85, back + dm.magDepth], [-rm * 0.85, back + dm.magDepth]],
      magnet: [[-rm, back], [rm, back], [rm, back + dm.magDepth], [-rm, back + dm.magDepth]],
    };
  }
  function driverWorld(d, arr) {
    const L = hyp(d.nx, d.ny) || 1, nx = d.nx / L, ny = d.ny / L, ux = ny, uy = -nx;
    return arr.map(([u, v]) => ({ x: d.x + ux * u + nx * v, y: d.y + uy * u + ny * v }));
  }
  function convexOverlap(A, B, eps) { // separating-axis test for two convex polygons
    for (const P of [A, B]) for (let i = 0; i < P.length; i++) {
      const a = P[i], b = P[(i + 1) % P.length], nx = -(b.y - a.y), ny = b.x - a.x, l = hyp(nx, ny) || 1;
      let a0 = Infinity, a1 = -Infinity, b0 = Infinity, b1 = -Infinity;
      for (const q of A) { const v = (q.x * nx + q.y * ny) / l; a0 = Math.min(a0, v); a1 = Math.max(a1, v); }
      for (const q of B) { const v = (q.x * nx + q.y * ny) / l; b0 = Math.min(b0, v); b1 = Math.max(b1, v); }
      if (a1 <= b0 + eps || b1 <= a0 + eps) return false;
    }
    return true;
  }
  function inPoly(P, x, y) {
    let c = false;
    for (let i = 0, j = P.length - 1; i < P.length; j = i++) {
      const a = P[i], b = P[j];
      if ((a.y > y) !== (b.y > y) && x < (b.x - a.x) * (y - a.y) / (b.y - a.y) + a.x) c = !c;
    }
    return c;
  }
  function segCross(a, b, c, d) {
    const d1 = (d.x - c.x) * (a.y - c.y) - (d.y - c.y) * (a.x - c.x), d2 = (d.x - c.x) * (b.y - c.y) - (d.y - c.y) * (b.x - c.x);
    const d3 = (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x), d4 = (b.x - a.x) * (d.y - a.y) - (b.y - a.y) * (d.x - a.x);
    return d1 * d2 < -1e-6 && d3 * d4 < -1e-6;
  }
  function polyOverlap(A, B) { // any polygons (outline may be concave); touching does not count
    for (let i = 0; i < A.length; i++) for (let j = 0; j < B.length; j++) if (segCross(A[i], A[(i + 1) % A.length], B[j], B[(j + 1) % B.length])) return true;
    const ca = A.reduce((o, q) => ({ x: o.x + q.x / A.length, y: o.y + q.y / A.length }), { x: 0, y: 0 });
    const cb = B.reduce((o, q) => ({ x: o.x + q.x / B.length, y: o.y + q.y / B.length }), { x: 0, y: 0 });
    return inPoly(B, ca.x, ca.y) || inPoly(A, cb.x, cb.y);
  }
  function driverShapesWorld(d) {
    const loc = driverLocal(d);
    return loc.outline ? [driverWorld(d, loc.outline)] : [loc.flange, loc.basket, loc.magnet].map((a) => driverWorld(d, a));
  }
  /** The board (other than its own baffle) or the other driver that a driver's body cuts into, or null.
   *  A driver hit is returned as { driver, label } so messages can name it. */
  function driverHits(d, panels, drivers) {
    panels = panels || design.panels;
    const shapes = driverShapesWorld(d);
    const own = d.mount ? d.mount.pid : (nearestPanel(d.x, d.y) || {}).p?.id;
    for (const p of panels) {
      if (p.id === own) continue;
      const q = HG.panelQuad(p, design.t);
      if (shapes.some((sh) => polyOverlap(sh, q))) return p;
    }
    for (const o of drivers || design.drivers) {
      if (o === d || o.id === d.id) continue;
      const os = driverShapesWorld(o);
      if (shapes.some((sh) => os.some((q) => polyOverlap(sh, q)))) return { driver: o, label: 'the ' + ((specOf(o.key) || {}).m || 'other driver') };
    }
    return null;
  }
  const hitName = (hb) => (hb && hb.label) || partNames().get(hb && hb.id) || 'a board';
  /** ghost: a driver of another cabinet in the project (drawn faded, no selection, collision or air-path markers) */
  function drawDriver(d, ghost) {
    const dm = driverDims(d.key), t = design.t;
    const L = hyp(d.nx, d.ny) || 1, nx = d.nx / L, ny = d.ny / L, ux = ny, uy = -nx; // u along panel, n = front
    const P = (u, v) => w2s(d.x + ux * u + nx * v, d.y + uy * u + ny * v);
    const poly = (arr, fill, stroke, lw = 1.2) => { ctx.beginPath(); arr.forEach(([u, v], i) => { const [x, y] = P(u, v); i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); }); ctx.closePath(); if (fill) { ctx.fillStyle = fill; ctx.fill(); } if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = lw; ctx.stroke(); } };
    const s = !ghost && isSel('driver', d.id);
    const hitBoard = ghost ? false : (drag && drag.kind === 'driver' && drag.id === d.id) ? drag.bad : driverHits(d);
    const col = hitBoard ? C.bad : s ? C.accent : C.driver;
    const loc = driverLocal(d), front = loc.front, R = loc.R, rc = loc.rc;
    if (loc.prof) {   // a compression driver on its horn: the body's outline, the flare walls inside it, the diaphragm
      poly(loc.outline, hitBoard ? rgba(C.bad, 0.35) : rgba(C.ink, 0.22), hitBoard ? C.bad : rgba(C.ink, 0.75), 1.2);
      if (loc.inner) {
        const L2 = loc.inner.map(([u, v]) => [-u, v]);
        poly(loc.inner.concat(L2.slice().reverse()), rgba(col, hitBoard ? 0.3 : 0.16), null);
        for (const L of [loc.inner, L2]) { ctx.beginPath(); L.forEach(([u, v], i) => { const [x, y] = P(u, v); i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); }); ctx.strokeStyle = col; ctx.lineWidth = 1.4; ctx.stroke(); }
      }
      const dr = Math.min(loc.Rd * 0.45, 24), dv = loc.vThroat - 7;
      poly([[-dr, dv], [dr, dv], [dr * 0.8, dv - 4], [-dr * 0.8, dv - 4]], rgba(col, 0.7), null);   // the dome
    } else if (loc.outline) {   // exact side silhouette traced from the technical drawing
      poly(loc.outline, hitBoard ? rgba(C.bad, 0.35) : rgba(C.ink, 0.22), hitBoard ? C.bad : rgba(C.ink, 0.75), 1.2);
      const pf = loc.pf, cb = pf.front - Math.min(pf.depth * 0.55, pf.depth - 20);
      poly([[-rc, pf.front - 2], [rc, pf.front - 2], [rc * 0.3, cb], [-rc * 0.3, cb]], rgba(col, hitBoard ? 0.4 : 0.26), col, 1.4);   // cone
    } else {
      poly(loc.flange, hitBoard ? rgba(C.bad, 0.85) : rgba(C.ink, 0.75), null);                       // flange
      poly(loc.cone, rgba(col, hitBoard ? 0.45 : 0.28), col, 1.6);                                       // cone
      poly(loc.basket, null, hitBoard ? C.bad : rgba(C.ink, 0.55), 1);                                   // basket
      poly(loc.magnet, hitBoard ? rgba(C.bad, 0.85) : rgba(C.ink, 0.8), null);                           // magnet
    }
    // facing arrow, from the board face the cone fires out of
    const [ax, ay] = P(0, t / 2 + 14), [bx, by] = P(0, t / 2 + 50);
    ctx.strokeStyle = col; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(bx, by); ctx.stroke();
    const ang = Math.atan2(by - ay, bx - ax); ctx.fillStyle = col; ctx.beginPath(); ctx.moveTo(bx + 7 * Math.cos(ang), by + 7 * Math.sin(ang)); ctx.lineTo(bx + 6 * Math.cos(ang + 2.4), by + 6 * Math.sin(ang + 2.4)); ctx.lineTo(bx + 6 * Math.cos(ang - 2.4), by + 6 * Math.sin(ang - 2.4)); ctx.fill();
    // anchors
    const di = !ghost && A && A.driverInfo && A.driverInfo.find((q) => q.d.id === d.id);
    if (di) {
      for (const [sd, dash] of [[di.front, []], [di.rear, [4, 3]]]) {
        if (sd.kind !== 'path') continue;
        const [x0, y0] = w2s(d.x, d.y), [x1, y1] = w2s(sd.x, sd.y);
        ctx.setLineDash(dash); ctx.strokeStyle = col; ctx.lineWidth = 1.2; ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke(); ctx.setLineDash([]);
        ctx.fillStyle = col; ctx.beginPath(); ctx.arc(x1, y1, 4, 0, 7); ctx.fill();
      }
    }
    const spec = specOf(d.key);
    // name label kept inside the woofer: centred in the cone, running along the baffle, shrunk to fit its width
    {
      const name = `${spec ? spec.m : 'no driver'}${d.n > 1 ? ' ×' + d.n : ''}`;
      const [cx0, cy0] = loc.lbl ? P(0, loc.lbl.v) : P(0, front - dm.depth * 0.3);   // a compression driver: on its body
      const [ax, ay] = P(-1, 0), [bx, by] = P(1, 0);
      let ang = Math.atan2(by - ay, bx - ax); if (ang > Math.PI / 2) ang -= Math.PI; if (ang < -Math.PI / 2) ang += Math.PI;
      const availW = (loc.lbl ? loc.lbl.w : rc * 1.25) * view.k, availH = (loc.lbl ? loc.lbl.h : dm.depth * 0.28) * view.k;
      let fs = Math.min(13, availH * 0.7);
      ctx.font = `600 ${fs}px ${C.font}`;
      const tw = ctx.measureText(name).width;
      if (tw > availW) fs = fs * availW / tw;
      if (fs >= 7) {
        ctx.save(); ctx.translate(cx0, cy0); ctx.rotate(ang);
        ctx.font = `600 ${fs}px ${C.font}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.lineWidth = 3; ctx.strokeStyle = rgba(C.raised, 0.85); ctx.strokeText(name, 0, 0);
        ctx.fillStyle = s ? C.accent : C.ink; ctx.fillText(name, 0, 0);
        ctx.restore(); ctx.textBaseline = 'alphabetic';
      }
    }
  }
  function drawArcBand(pts, fill, stroke) {
    const w = design.t * view.k;
    ctx.save(); ctx.lineCap = 'butt'; ctx.lineJoin = 'round';
    ctx.beginPath(); pts.forEach((v, i) => { const [x, y] = w2s(v.x, v.y); i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); });
    if (fill) { ctx.strokeStyle = fill; ctx.lineWidth = w; ctx.stroke(); }
    if (stroke) { ctx.setLineDash([4, 3]); ctx.strokeStyle = stroke; ctx.lineWidth = 1.5; ctx.stroke(); ctx.setLineDash([]); }
    ctx.restore();
  }
  function drawArcSel(g) {
    const pts = arcPts(g), G = arcGeom(g), mm = arcMid(g);
    drawArcBand(pts, null, C.accent);
    ctx.fillStyle = C.accent; ctx.strokeStyle = C.raised; ctx.lineWidth = 1.5;
    for (const v of [g.a, g.b]) { const [x, y] = w2s(v.x, v.y); ctx.fillRect(x - 4.5, y - 4.5, 9, 9); ctx.strokeRect(x - 4.5, y - 4.5, 9, 9); }
    { const [x, y] = w2s(mm.x, mm.y); ctx.beginPath(); ctx.arc(x, y, 6, 0, 7); ctx.fill(); ctx.stroke(); }
    if (G.c) { const [x, y] = w2s(mm.x, mm.y); tag(`R ${fmtL(G.c.r)} · ${(Math.abs(G.sweep) * 180 / Math.PI).toFixed(0)}°`, x + 12, y - 12, C.accent); }
  }
  function drawDraft() {
    const d = draft;
    if (d.kind === 'arc') {
      const pts = d.stage === 1 ? [d.a, d.b] : arcPts({ a: d.a, m: d.m, b: d.b });
      drawArcBand(pts, rgba(C.birch, 0.7), C.accent);
      const end = pts[pts.length - 1], [x, y] = w2s(end.x, end.y);
      if (d.stage === 1) tag(`${fmtL(hyp(d.b.x - d.a.x, d.b.y - d.a.y))} · now click the other end`, x + 12, y - 12, C.accent);
      else { const G = arcGeom({ a: d.a, m: d.m, b: d.b }); tag(G.c ? `R ${fmtL(G.c.r)} · ${(Math.abs(G.sweep) * 180 / Math.PI).toFixed(0)}° · click to place` : 'move sideways to bend', x + 12, y - 12, C.accent); }
      return;
    }
    if (d.kind === 'panel') {
      let { x1, y1, x2, y2 } = d;
      if (align !== 'center') { const L = hyp(x2 - x1, y2 - y1) || 1, nx = -(y2 - y1) / L, ny = (x2 - x1) / L, s = (align === 'left' ? 1 : -1) * design.t / 2; x1 += nx * s; x2 += nx * s; y1 += ny * s; y2 += ny * s; }
      const q = HG.panelQuad({ x1, y1, x2, y2 }, design.t);
      ctx.beginPath(); q.forEach((v, i) => { const [x, y] = w2s(v.x, v.y); i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); }); ctx.closePath();
      ctx.fillStyle = rgba(C.birch, 0.7); ctx.fill(); ctx.strokeStyle = C.accent; ctx.lineWidth = 1.5; ctx.stroke();
      const [a, b] = w2s(d.x1, d.y1), [c, e] = w2s(d.x2, d.y2); ctx.setLineDash([3, 3]); ctx.beginPath(); ctx.moveTo(a, b); ctx.lineTo(c, e); ctx.stroke(); ctx.setLineDash([]);
      const ang = Math.atan2(d.y2 - d.y1, d.x2 - d.x1) * 180 / Math.PI;
      tag(`${fmtL(hyp(d.x2 - d.x1, d.y2 - d.y1))} · ${ang.toFixed(1)}°`, c + 12, e - 12, C.accent);
    } else if (d.kind === 'boundary') {
      const [a, b] = w2s(d.x1, d.y1), [c, e] = w2s(d.x2, d.y2); ctx.setLineDash([6, 4]); ctx.strokeStyle = C.chamber; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(a, b); ctx.lineTo(c, e); ctx.stroke(); ctx.setLineDash([]);
    } else if (d.kind === 'box') {
      const [a, b] = w2s(d.x1, d.y1), [c, e] = w2s(d.x2, d.y2);
      ctx.strokeStyle = C.accent; ctx.lineWidth = 1.5; ctx.strokeRect(Math.min(a, c), Math.min(b, e), Math.abs(c - a), Math.abs(e - b));
      tag(`${fmtL(Math.abs(d.x2 - d.x1))} × ${fmtL(Math.abs(d.y2 - d.y1))} outside`, Math.max(a, c) + 8, Math.min(b, e), C.accent);
    } else if (d.kind === 'path') {
      const pts = d.cur ? [...d.pts, d.cur] : d.pts; drawPolyline(pts, C.air, true);
      pts.forEach((v) => { const [x, y] = w2s(v.x, v.y); ctx.fillStyle = C.air; ctx.beginPath(); ctx.arc(x, y, 3.5, 0, 7); ctx.fill(); });
    }
  }
  function renderStatus() {
    const el = $('status'); if (!el) return;
    const chips = [];
    if (A && A.quads && A.quads.length) {
      const s = HG.summary(design, A);
      chips.push(`<span class="chip dims">Outside ${fmtL(s.D)} deep × ${fmtL(s.H)} high × ${fmtL(s.Wout)} wide · ${fmtV(s.Vext, 0)}</span>`);
    }
    if (tool === 'panel' || tool === 'fabric') chips.push(`<span class="chip">Drawing: ${align === 'center' ? 'centre-line' : align + ' face'} (X)</span>`);
    for (const w of (A && A.warnings) || []) chips.push(`<span class="chip warn">${esc(w)}</span>`);
    if (!drag) for (const d of design.drivers) { const hb = driverHits(d); if (hb) chips.push(`<span class="chip warn">${esc((specOf(d.key) || {}).m || 'Driver')} cuts into ${esc(hitName(hb))} — move it, rear-mount it, or flip the basket.</span>`); }
    el.innerHTML = chips.join('');
  }
  // ---- part roles & names (auto-deduced in HornGeom.inferParts; a human choice in panel.role / panel.name wins)
  const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
  function partInfo(id) { return (A && A.parts && A.parts.find((q) => q.id === id)) || null; }
  function roleOf(p) { if (p.role) return p.role; const pi = partInfo(p.id); return pi ? pi.auto : 'other'; }
  function partNames() {
    const map = new Map(), counts = {}, seen = {};
    design.panels.forEach((p) => { const r = roleOf(p); counts[r] = (counts[r] || 0) + 1; });
    design.panels.forEach((p) => {
      const r = roleOf(p); seen[r] = (seen[r] || 0) + 1;
      map.set(p.id, p.name || (cap(r) + (counts[r] > 1 ? ' ' + seen[r] : '')));
    });
    return map;
  }
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  // ---------------------------------------------------------------- charts
  const TABS = [
    { id: 'spl', name: 'SPL' }, { id: 'imp', name: 'Impedance' }, { id: 'exc', name: 'Excursion' }, { id: 'load', name: 'Cone load' },
    { id: 'gd', name: 'Group delay' }, { id: 'step', name: 'Step / impulse' }, { id: 'decay', name: 'Decay' }, { id: 'vel', name: 'Air velocity' },
    { id: 'max', name: 'Max SPL' }, { id: 'area', name: 'Flare' },
  ];
  let tab = LS.get('shl.tab') || (window.DEFAULT_PROJECT && window.DEFAULT_PROJECT.ui && window.DEFAULT_PROJECT.ui.tab) || 'spl', chartCfg = null, chartHover = null;
  // the old 20 Hz - 2 kHz view is now 20 Hz - 20 kHz; a horn top (a compression driver in it) starts on the whole range
  const fRange = () => { const r = design.fRange || ((design.drivers || []).some((q) => isCD(specOf(q.key))) ? [20, 20000] : [20, 1000]); return [Math.max(20, r[0]), r[1] === 2000 ? 20000 : r[1]]; };
  /** the SPL graph's span from top to bottom (dB): fixed, so the graph holds still while curves move */
  /** the SPL graph's bottom and top (dB SPL), each 60-150: fixed, so the graph holds still while curves move */
  const dbLimits = () => { let lo = isFinite(+UI.dbLo) ? +UI.dbLo : 70, hi = isFinite(+UI.dbHi) ? +UI.dbHi : 130; lo = Math.max(60, Math.min(145, lo)); hi = Math.max(lo + 5, Math.min(150, hi)); return [lo, hi]; };
  function renderTabs() {
    $('tabs').innerHTML = TABS.map((t) => `<button class="${t.id === tab ? 'on' : ''}" data-tab="${t.id}">${t.name}</button>`).join('');
    $('tabs').querySelectorAll('button').forEach((b) => b.onclick = () => { tab = b.dataset.tab; LS.set('shl.tab', tab); renderTabs(); if (['step', 'decay'].includes(tab) && !T) scheduleTransient(); drawChart(); refreshLegend(); });
  }
  // ---------------------------------------------------------------- measurements (REW exports) and smoothing
  // proj.meas: [{name, f[], db[], on, off (dB added)}]
  const MEAS_COL = () => ['#e86fae', '#4fc3b8', '#c9a227', '#b48cff'];   // not the stack's colour
  /** fractional-octave smoothing: the power average over 1/N octave around each point (as REW does) */
  function smoothDb(x, y, N) {
    if (!N) return y;
    const half = Math.pow(2, 1 / (2 * N)), out = new Array(y.length), ok = y.map((v) => isFinite(v)), p = y.map((v) => (isFinite(v) ? Math.pow(10, v / 10) : 0));
    let lo = 0, hi = 0, acc = 0, cnt = 0;
    for (let i = 0; i < x.length; i++) {
      const a = x[i] / half, b = x[i] * half;
      while (hi < x.length && x[hi] <= b) { if (ok[hi]) { acc += p[hi]; cnt++; } hi++; }
      while (lo < hi && x[lo] < a) { if (ok[lo]) { acc -= p[lo]; cnt--; } lo++; }
      out[i] = ok[i] && cnt ? 10 * Math.log10(Math.max(acc / cnt, 1e-30)) : y[i];
    }
    return out;
  }
  /** a REW text / .frd / CSV export: frequency and dB from the first two numbers on each line ('*' and text lines skipped) */
  function parseMeas(text) {
    let pts = [];
    for (const line of String(text).split(/\r?\n/)) {
      if (!line.trim() || /^\s*[*#;"A-Za-z]/.test(line)) continue;
      const v = line.trim().split(/[\s,;]+/).map(Number); if (v.length < 2 || !(v[0] > 0) || !isFinite(v[1])) continue;
      pts.push([v[0], v[1]]);
    }
    pts.sort((a, b) => a[0] - b[0]);
    if (pts.length > 1500) {   // keep it light: 1/96-octave bins, power averaged
      const bins = new Map();
      for (const [f, d] of pts) { const k = Math.round(Math.log2(f) * 96), q = bins.get(k) || [0, 0, 0]; q[0] += Math.log(f); q[1] += Math.pow(10, d / 10); q[2]++; bins.set(k, q); }
      pts = [...bins.values()].map((q) => [Math.exp(q[0] / q[2]), 10 * Math.log10(q[1] / q[2])]).sort((a, b) => a[0] - b[0]);
    }
    return { f: pts.map((p) => +p[0].toPrecision(6)), db: pts.map((p) => +p[1].toFixed(2)) };
  }
  /** the sim curve a measurement is compared with: the mic's (a measurement is taken in the room), else the stack's sum
   *  when it's shown, else this cabinet */
  function simCurve() {
    const mc = micSeries().find((q) => !q.band && /^Mic/.test(q.label || '')); if (mc) return mc;
    const st = proj.cabs.length > 1 ? stackSeries() : [], sum = st.find((q) => /^Stack/.test(q.label || ''));
    if (sum) return sum;
    if (R) { const dB = pdB(); return { x: R.f, y: R.spl.map((v) => v + dB) }; }
    return st[0] || null;
  }
  /** the level offset that lines a measurement up with the sim: the median difference over the shown band, both 1/6 octave smoothed */
  function measAlign(m) {
    const sc = simCurve(); if (!sc) return 0;
    const [f0, f1] = fRange(), ys = smoothDb(sc.x, sc.y, 6), md = smoothDb(m.f, m.db, 6), diffs = [];
    const at = (x) => { if (x < m.f[0] || x > m.f[m.f.length - 1]) return NaN; let i = 1; while (i < m.f.length - 1 && m.f[i] < x) i++; const t = Math.log(x / m.f[i - 1]) / Math.log(m.f[i] / m.f[i - 1]); return md[i - 1] + (md[i] - md[i - 1]) * Math.min(1, Math.max(0, t)); };
    sc.x.forEach((x, i) => { if (x < f0 || x > f1 || !isFinite(ys[i])) return; const v = at(x); if (isFinite(v)) diffs.push(ys[i] - v); });
    if (!diffs.length) return 0; diffs.sort((a, b) => a - b); return +diffs[diffs.length >> 1].toFixed(1);
  }
  function measSeries() {
    const col = MEAS_COL();
    return (proj.meas || []).map((m, i) => (m.on === false ? null : { x: m.f, y: m.db.map((v) => v + (m.off || 0)), color: col[i % col.length], width: 1.6, label: `Measured: ${m.name}${m.off ? ` (${m.off > 0 ? '+' : ''}${m.off} dB)` : ''}` })).filter(Boolean);
  }
  function measDialog() {
    proj.meas = proj.meas || [];
    const rows = () => proj.meas.map((m, i) => `<div class="row measrow">
        <input type="checkbox" data-mon="${i}" ${m.on !== false ? 'checked' : ''} title="Show it on the graph"><span class="sw" style="display:inline-block;width:14px;height:3px;background:${MEAS_COL()[i % 4]}"></span>
        <input type="text" data-mname="${i}" value="${esc(m.name)}" style="width:12em" aria-label="Name">
        <span class="note">${m.f.length} points, ${Math.round(m.f[0])}–${Math.round(m.f[m.f.length - 1])} Hz</span>
        <span>level</span><input class="num" type="text" inputmode="decimal" data-moff="${i}" value="${+(m.off || 0).toFixed(1)}" style="width:4em"><span class="u">dB</span>
        <button data-malign="${i}" title="Shift it so its level matches the sim (median difference over the shown range)">Align to the sim</button>
        <button class="x" data-mdel="${i}" title="Remove it" aria-label="Remove ${esc(m.name)}">×</button></div>`).join('') || '<div class="note">No measurements yet.</div>';
    modal(`<h3 style="margin:0">Measurements</h3>
      <div class="note">Import a measurement taken where the sim's mic is, to compare. From REW: File → Export → Export measurement as text (or as .frd). Any text or CSV with frequency and dB columns works. It is lined up with the sim's level when imported; the smoothing on the graph's toolbar applies to the sim and the measurements alike.</div>
      <div id="measList">${rows()}</div>
      <div class="row"><button id="measImp" class="primary">Import a measurement…</button><input type="file" id="measFile" accept=".txt,.frd,.csv,.tsv,text/plain" multiple hidden></div>`, (md) => {
      const after = () => { saveProject(); drawChart(); refreshLegend(); md.querySelector('#measList').innerHTML = rows(); wire(); };
      const wire = () => {
        md.querySelectorAll('[data-mon]').forEach((el) => { el.onchange = () => { proj.meas[+el.dataset.mon].on = el.checked; after(); }; });
        md.querySelectorAll('[data-mname]').forEach((el) => { el.onchange = () => { proj.meas[+el.dataset.mname].name = el.value.trim() || 'Measurement'; after(); }; });
        md.querySelectorAll('[data-moff]').forEach((el) => { el.onchange = () => { const v = parseFloat(el.value); if (isFinite(v)) proj.meas[+el.dataset.moff].off = +v.toFixed(1); after(); }; });
        md.querySelectorAll('[data-malign]').forEach((el) => { el.onclick = () => { const m = proj.meas[+el.dataset.malign]; m.off = measAlign(m); after(); }; });
        md.querySelectorAll('[data-mdel]').forEach((el) => { el.onclick = () => { proj.meas.splice(+el.dataset.mdel, 1); after(); }; });
      };
      wire();
      md.querySelector('#measImp').onclick = () => md.querySelector('#measFile').click();
      md.querySelector('#measFile').onchange = async (e) => {
        for (const file of e.target.files) {
          const p = parseMeas(await file.text());
          if (p.f.length < 5) { flash(`${file.name}: no frequency / dB columns found.`); continue; }
          const m = { name: file.name.replace(/\.[^.]+$/, ''), f: p.f, db: p.db, on: true, off: 0 }; m.off = measAlign(m); proj.meas.push(m);
        }
        e.target.value = ''; after();
      };
    });
  }
  /** a curve's lasting name for the legend's tick boxes: its label without the changing part in brackets (the power) */
  const lgKey = (q) => q.key || String(q.label || '').replace(/\s*\([^)]*\)\s*$/, '');
  const lgHid = (k) => !!(UI.hideLg && UI.hideLg[tab + ':' + k]);
  function seriesFor() {
    if (!R) {   // this cabinet has no driver (an absorber, say): show the others as the mic hears them
      if (tab !== 'spl' || proj.cabs.length < 2) return null;
      const st = [...stackSeries(), ...micSeries()], [f0, f1] = fRange(); if (!st.length) return null;
      const all = [...st, ...measSeries()]; if (UI.smooth) all.forEach((q) => smoothSeries(q, UI.smooth));
      return { xlog: true, xmin: f0, xmax: f1, series: all, yLabel: `dB SPL at the mic: the other cabinets (this one has no driver)${UI.smooth ? `, 1/${UI.smooth} octave smoothed` : ''}` };
    }
    const f = R.f, [f0, f1] = fRange();
    const base = { xlog: true, xmin: f0, xmax: f1, series: [] };
    if (tab === 'spl') {
      const dB = pdB(), ov = overRatio(kAmp()), up = (a) => a.map((v) => v + dB);
      base.yLabel = `dB SPL @ 1 m${micOn() ? `; ${volOn() ? `mic averaged over its volume (${(micPts() || []).nP} points)` : danceOn() ? `the NPCs' ears (sphere head, ${(micPts() || []).nP} spots through their clips)` : 'the mic'} in the room` + (micOrders().length > 1 ? ` (${micOrders().length} bounce counts averaged)` : '') : ''}, ${driveLabel(pw())}`; base.series.push({ x: f, y: up(R.spl), color: C.accent, width: 2.2, label: 'This design', over: ov });
      if (ov) base.bands = overBands(f, ov);
      if (dspActive()) base.series.push({ x: f, y: up(R.splRaw), color: C.accent, width: 1, dash: [4, 3], label: 'Unfiltered' });
      const stk = stackSeries(); if (stk.length) { base.series[0].label = `${design.name || 'This cabinet'} (${fmtW(pw())})`; base.series.push(...stk); }
      overlays().forEach((p) => base.series.unshift({ x: p.f, y: up(p.spl), color: p.col, dash: p.dash, width: 1.4, label: p.name }));
      base.series.push(...measSeries());
      base.series.push(...micSeries());   // the mics: the only curves that hear the room
      base.series.push(...liveSeries());   // live audio playing through a curve: its spectrum in and out
      if (UI.smooth) { base.series.forEach((q) => smoothSeries(q, UI.smooth)); base.yLabel += `, 1/${UI.smooth} octave smoothed`; }
      if (design.target && design.target.pts.length >= 2) {
        const [tl, th] = targetBand(), tf = HC.logFreqs(tl, th, 60);
        const toff = tdrag ? tdrag.off : targetOffset() + dB;
        base.series.push({ x: tf, y: tf.map((x) => targetAt(x) + toff), color: C.warn, width: 2, dash: [7, 4], label: design.target.level ? 'Target' : 'Target (shape)' });
        base.handles = design.target.pts.map((p) => ({ f: p[0], db: p[1] + toff }));
      }
      const m = Math.max(...R.spl.filter((_, i) => f[i] >= f0 && f[i] <= f1).map((v) => v + dB), ...stk.filter((sr) => !/\(now\)$/.test(sr.label || '')).map((sr) => Math.max(...sr.y.filter((v, i) => f[i] >= f0 && f[i] <= f1 && isFinite(v)))), ...(design.target ? design.target.pts.map((p) => p[1] + dB) : [])); [base.ymin, base.ymax] = dbLimits(); void m;   // the Range slider's bottom and top
      if (dspActive() && showDspCurve) {
        const xs = HC.logFreqs(Math.max(5, f0), f1, 240);
        base.series2 = { x: xs, y: xs.map((x) => 20 * Math.log10(HC.abs(xoverH(x)) + 1e-12)), color: C.ok, label: 'DSP filter', unit: ' dB',
          min: -40, max: 10, ticks: [-40, -30, -20, -10, 0, 10], width: 1.6, dash: [], zero: true, legend: 'DSP filter (right axis)' };
      }
    } else if (tab === 'imp') {
      base.yLabel = 'Ω'; base.series.push({ x: f, y: R.ze, color: C.accent, width: 2, label: '|Ze|' });
      base.series2 = { x: f, y: R.zePh, color: C.muted, label: 'phase (°)', min: -90, max: 90 };
      overlays().forEach((p) => base.series.unshift({ x: p.f, y: p.ze, color: p.col, dash: p.dash, width: 1.2, label: p.name }));
      base.ymin = 0;
    } else if (tab === 'exc') {
      const kx = kAmp(), ov = overRatio(kx);
      base.yLabel = `mm peak @ ${driveLabel(pw())}`; base.series.push({ x: f, y: R.x.map((v) => v * kx), color: C.accent, width: 2, label: 'Cone excursion', over: ov });
      if (ov) base.bands = overBands(f, ov);
      if (R.Xmax) base.hlines = [{ y: R.Xmax, color: C.bad, label: `Xmax ${R.Xmax} mm (end of the linear range)` }];
      if (R.Xlim) base.hlines.push({ y: R.Xlim, color: C.ink, label: `${R.XlimK} ${R.Xlim} mm (${R.XlimK === 'Xdamage' ? 'damage' : 'mechanical limit'})` });
      overlays().forEach((p) => base.series.unshift({ x: p.f, y: p.x.map((v) => v * kx), color: p.col, dash: p.dash, width: 1.2, label: p.name }));
      base.ymin = 0;
    } else if (tab === 'load') {
      base.yLabel = 'normalised to ρc/Sd'; base.series.push({ x: f, y: R.ra, color: C.accent, width: 2, label: 'Resistance Ra' }, { x: f, y: R.xa, color: C.driver, width: 1.5, label: 'Reactance Xa' });
    } else if (tab === 'gd') {
      base.yLabel = 'ms'; base.series.push({ x: f, y: R.gd, color: C.accent, width: 2, label: 'Group delay' });
      overlays().forEach((p) => p.gd && base.series.unshift({ x: p.f, y: p.gd, color: p.col, dash: p.dash, width: 1.2, label: p.name }));
      const vals = R.gd.filter((_, i) => f[i] >= Math.max(f0, 15) && f[i] <= f1); base.ymin = Math.min(0, Math.floor(Math.min(...vals) / 5) * 5); base.ymax = Math.max(10, Math.ceil(Math.max(...vals) / 5) * 5);
    } else if (tab === 'vel') {
      base.yLabel = `m/s peak @ ${driveLabel(pw())}`;
      const kv = kAmp(); let anyOver = [];
      R.radLabels.forEach((lb, k) => {
        const p = R.ports[k], pi = p ? (A.paths || []).findIndex((q) => q.src.id === p.pid) : -1;
        const col = pi >= 0 ? pathColor(pi) : k ? C.driver : C.accent;
        const nm = p && p.port ? `${prettyRad(lb).replace(/ (mouth|start)$/, '')} port` : prettyRad(lb);
        if (p) base.series.push({ x: f, y: f.map((fq) => portLimit(p, fq)), color: col, width: 1, dash: [5, 4], label: `${nm} limit (${EDGES[edgeOf(p.pid)].name.toLowerCase()})` });
        const ov = p ? portRatio(k, kv) : null;
        if (ov) anyOver = anyOver.length ? anyOver.map((v, i) => Math.max(v, ov[i])) : ov;
        base.series.push({ x: f, y: R.vel.map((v) => v[k] * kv), color: col, width: 2, label: p && p.port ? `${nm} (narrowest)` : nm, over: ov });
      });
      if (anyOver.some((v) => v > 1)) base.bands = overBands(f, anyOver);
      base.ymin = 0;
      const top = Math.max(...R.vel.flatMap((v, i) => (f[i] >= fRange()[0] && f[i] <= fRange()[1] ? v.map((x) => x * kv) : [0])));
      base.ymax = Math.max(20, Math.ceil(top * 1.25 / 5) * 5);
    } else if (tab === 'max') {
      base.yLabel = 'dB SPL @ 1 m';
      base.series.push({ x: f, y: R.maxSpl, color: C.accent, width: 2.4, label: 'Max SPL' });
      if (R.Pe) base.series.push({ x: f, y: R.maxTh, color: C.warn, width: 1, dash: [4, 3], label: `Thermal (${R.Pe} W)` });
      if (R.Xmax) base.series.push({ x: f, y: R.maxX, color: C.bad, width: 1, dash: [4, 3], label: `Xmax (${R.Xmax} mm)` });
      if (R.maxPort.some(isFinite)) base.series.push({ x: f, y: R.maxPort, color: C.driver, width: 1, dash: [2, 3], label: 'Port noise' });
      overlays().forEach((p) => p.max && base.series.unshift({ x: p.f, y: p.max, color: p.col, dash: p.dash, width: 1.2, label: p.name }));
      const m = Math.max(...R.maxSpl.filter((v, i) => isFinite(v) && f[i] >= f0 && f[i] <= f1)); base.ymax = Math.ceil((m + 4) / 5) * 5; base.ymin = base.ymax - 40;
      if (!R.Pe && !R.Xmax) base.note = 'Set Pe and Xmax for the driver to see limits.';
    } else if (tab === 'area') {
      base.xlog = false; base.xLabel = 'distance along path (cm)'; base.yLabel = 'cross-section (cm²)'; base.xmin = 0; base.ymin = 0;
      let xmax = 10;
      (A.paths || []).forEach((P, i) => { const xs = P.m.samples.map((s) => s.s / 10), ys = P.m.samples.map((s) => s.h * design.W / 100); xmax = Math.max(xmax, ...xs); base.series.push({ x: xs, y: ys, color: pathColor(i), width: 2, label: `Path ${P.src.name}` }); });
      base.xmax = xmax;
      base.vlines = [];
      (A.driverInfo || []).forEach((di) => { for (const [sd, w] of [[di.front, 'front'], [di.rear, 'rear']]) if (sd.kind === 'path') base.vlines.push({ x: sd.s / 10, color: C.driver, label: `${w}` }); });
    } else if (tab === 'step') {
      if (!T) return { pending: true };
      base.xlog = false; base.xLabel = 'ms'; base.xmin = 0; base.xmax = design.tMax || 100; base.yLabel = 'normalised';
      const n = Math.round(base.xmax / 1000 * T.fs), t = [], st = [], ir = [];
      const ms = Math.max(...T.step.slice(0, n).map(Math.abs)) || 1, mi = Math.max(...T.ir.slice(0, n).map(Math.abs)) || 1;
      for (let i = 0; i < n; i++) { t.push(i / T.fs * 1000); st.push(T.step[i] / ms); ir.push(T.ir[i] / mi); }
      base.series.push({ x: t, y: ir, color: C.muted, width: 1, label: 'Impulse' }, { x: t, y: st, color: C.accent, width: 2.2, label: 'Step' });
      base.ymin = -1.1; base.ymax = 1.1;
    } else if (tab === 'decay') {
      if (!T) return { pending: true };
      return { heat: true };
    }
    return base;
  }
  const prettyRad = (lb) => { const m = /path (\d+) (start|end)/.exec(lb || ''); if (m) { const p = design.paths.find((q) => q.id === +m[1]); return `Path ${p ? p.name : '?'} ${m[2] === 'end' ? 'mouth' : 'start'}`; } return lb === 'driver front' ? 'Cone (front)' : lb === 'driver rear' ? 'Cone (rear)' : lb === 'horn mouth' ? 'Horn mouth' : lb === 'driver exit' ? 'Driver exit' : lb; };
  const pinCol = (i) => ['#8a96a0', '#b08a5a', '#8a72b5', '#5f9e8a', '#b56f80'][i % 5];

  function niceTicks(a, b, n) { const span = b - a, step0 = span / n, mag = Math.pow(10, Math.floor(Math.log10(step0))); const st = [1, 2, 5, 10].map((m) => m * mag).find((s) => span / s <= n) || mag * 10; const out = []; for (let v = Math.ceil(a / st) * st; v <= b + 1e-9; v += st) out.push(+v.toFixed(10)); return out; }

  /** Log-frequency axis labels: decade lines show their full value (10, 100, 1k), every other gridline just its
   *  leading digit 2–9. Placed by priority (decades, 5, 2, 3, then the rest); a label that would touch one already
   *  placed is dropped, so narrow charts show fewer digits and wide ones show them all. */
  function drawLogLabels(c, f0, f1, X, y) {
    const items = [];
    for (let d = Math.pow(10, Math.floor(Math.log10(f0))); d <= f1; d *= 10) for (let m = 1; m <= 9; m++) {
      const v = d * m; if (v < f0 * 0.999 || v > f1 * 1.001) continue;
      const decade = m === 1;
      const txt = decade ? (v >= 1000 ? v / 1000 + 'k' : String(v)) : String(m);
      items.push({ v, txt, decade, pri: decade ? 0 : m === 5 ? 1 : m === 2 ? 2 : m === 3 ? 3 : 4 + m });
    }
    items.sort((a, b) => a.pri - b.pri || a.v - b.v);
    const placed = [], pad = 4;
    c.textAlign = 'center'; c.textBaseline = 'alphabetic';
    for (const it of items) {
      c.font = `${it.decade ? '600 ' : ''}10.5px ${C.mono}`;
      const w = c.measureText(it.txt).width, x = X(it.v), a = x - w / 2 - pad, b = x + w / 2 + pad;
      if (placed.some((q) => a < q.b && b > q.a)) continue;
      placed.push({ a, b });
      c.fillStyle = it.decade ? C.ink : C.muted; c.fillText(it.txt, x, y);
    }
    c.font = `10.5px ${C.mono}`; c.fillStyle = C.muted;
  }
  function drawChart() {
    const W = chartCv.width / view.dpr, H = chartCv.height / view.dpr; if (!W) return;
    const c = cctx; c.setTransform(view.dpr, 0, 0, view.dpr, 0, 0);
    c.fillStyle = C.raised; c.fillRect(0, 0, W, H);
    const cfg = seriesFor(); chartCfg = cfg;
    if (cfg && cfg.series) {   // curves unticked in the legend: kept for the legend, not drawn, not in the scale or the hover
      cfg.all = cfg.series; cfg.series = cfg.series.filter((q) => !lgHid(lgKey(q)));
      cfg.series2All = cfg.series2; if (cfg.series2 && lgHid('dsp:' + (cfg.series2.legend || cfg.series2.label))) cfg.series2 = null;
      cfg.bandsAll = cfg.bands; if (cfg.bands && lgHid('bands')) { cfg.bands = null; cfg.series = cfg.series.map((q) => (q.over ? { ...q, over: null } : q)); }
    }
    if (NZ && (NZ.on || $('noiseSel'))) queueMicrotask(noiseSync);   // the pink noise follows its curve
    c.font = `12px ${C.font}`; c.fillStyle = C.muted; c.textAlign = 'center';
    if (!cfg) {
      const msg = !design.drivers.length ? 'Mount a driver on a board (D) to see the response.' : (A && A.warnings && A.warnings.find((w) => /Nothing radiates|blocked/.test(w))) || 'Draw boards, an air path and a driver to see the response.';
      c.fillText(msg, W / 2, H / 2); return;
    }
    if (cfg.pending) { c.fillText('Computing time response…', W / 2, H / 2); return; }
    if (cfg.heat) { drawDecay(c, W, H); return; }
    const L = 46, Rr = cfg.series2 ? 40 : 14, Tp = 12, B = 30, pw = W - L - Rr, ph = H - Tp - B;
    let ymin = cfg.ymin, ymax = cfg.ymax;
    if (ymin == null || ymax == null) {
      let lo = Infinity, hi = -Infinity;
      for (const s of cfg.series) s.x.forEach((x, i) => { if (x >= cfg.xmin && x <= cfg.xmax && isFinite(s.y[i])) { lo = Math.min(lo, s.band ? s.lo[i] : s.y[i]); hi = Math.max(hi, s.band ? s.hi[i] : s.y[i]); } });
      (cfg.hlines || []).forEach((h) => { hi = Math.max(hi, h.y * 1.1); });
      if (!isFinite(lo)) { lo = 0; hi = 1; }
      if (ymin == null) ymin = lo - (hi - lo) * 0.05; if (ymax == null) ymax = hi + (hi - lo) * 0.08 + 1e-9;
    }
    const X = (x) => L + (cfg.xlog ? Math.log(x / cfg.xmin) / Math.log(cfg.xmax / cfg.xmin) : (x - cfg.xmin) / (cfg.xmax - cfg.xmin)) * pw;
    const Y = (y) => Tp + (1 - (y - ymin) / (ymax - ymin)) * ph;
    cfg.X = X; cfg.Y = Y; cfg.L = L; cfg.pw = pw; cfg.Tp = Tp; cfg.ph = ph; cfg.ymin = ymin; cfg.ymax = ymax;
    // grid
    c.strokeStyle = C.line; c.lineWidth = 1; c.fillStyle = C.muted; c.font = `10.5px ${C.mono}`;
    const xt = cfg.xlog ? [10, 100, 1000, 10000].filter((v) => v >= cfg.xmin && v <= cfg.xmax) : niceTicks(cfg.xmin, cfg.xmax, 8);
    if (cfg.xlog) { c.beginPath(); for (let d = 10; d <= cfg.xmax; d *= 10) for (let m = 1; m < 10; m++) { const v = d * m; if (v < cfg.xmin || v > cfg.xmax) continue; c.moveTo(X(v) + 0.5, Tp); c.lineTo(X(v) + 0.5, Tp + ph); } c.globalAlpha = 0.45; c.stroke(); c.globalAlpha = 1; }
    c.beginPath(); xt.forEach((v) => { c.moveTo(Math.round(X(v)) + 0.5, Tp); c.lineTo(Math.round(X(v)) + 0.5, Tp + ph); }); c.stroke();
    if (cfg.xlog) drawLogLabels(c, cfg.xmin, cfg.xmax, X, H - B + 14);
    else { c.textAlign = 'center'; xt.forEach((v) => c.fillText(String(v), X(v), H - B + 14)); }
    const yt = niceTicks(ymin, ymax, 6);
    c.beginPath(); yt.forEach((v) => { c.moveTo(L, Math.round(Y(v)) + 0.5); c.lineTo(L + pw, Math.round(Y(v)) + 0.5); }); c.stroke();
    c.textAlign = 'right'; yt.forEach((v) => c.fillText(Math.abs(v) >= 100 ? v.toFixed(0) : +v.toFixed(2), L - 5, Y(v) + 3.5));
    c.textAlign = 'left'; c.font = `11px ${C.font}`; c.fillText(cfg.yLabel || '', L + 4, Tp + 12);
    c.textAlign = 'right'; c.fillText(cfg.xLabel || 'Hz', L + pw - 4, H - B + 26 > H ? H - 2 : H - B + 26);
    c.save(); c.beginPath(); c.rect(L, Tp, pw, ph); c.clip();
    (cfg.hlines || []).forEach((h) => { c.strokeStyle = h.color; c.setLineDash([5, 4]); c.lineWidth = 1.2; c.beginPath(); c.moveTo(L, Y(h.y)); c.lineTo(L + pw, Y(h.y)); c.stroke(); c.setLineDash([]); c.fillStyle = h.color; c.textAlign = 'right'; c.fillText(h.label, L + pw - 4, Y(h.y) - 4); });
    (cfg.vlines || []).forEach((h) => { c.strokeStyle = h.color; c.setLineDash([3, 3]); c.beginPath(); c.moveTo(X(h.x), Tp); c.lineTo(X(h.x), Tp + ph); c.stroke(); c.setLineDash([]); c.fillStyle = h.color; c.textAlign = 'left'; c.fillText(h.label, X(h.x) + 3, Tp + 24); });
    (cfg.bands || []).forEach(([a, b]) => { const x0 = X(Math.max(a, cfg.xmin)), x1 = X(Math.min(b, cfg.xmax)); if (x1 <= x0) return; c.fillStyle = C.bad; c.globalAlpha = 0.1; c.fillRect(x0, Tp, x1 - x0, ph); c.globalAlpha = 1; });
    if (cfg.series2) {
      const s2 = cfg.series2, Y2 = (y) => Tp + (1 - (y - s2.min) / (s2.max - s2.min)) * ph;
      if (s2.zero) { c.strokeStyle = s2.color; c.globalAlpha = 0.35; c.setLineDash([2, 4]); c.lineWidth = 1; c.beginPath(); c.moveTo(L, Y2(0)); c.lineTo(L + pw, Y2(0)); c.stroke(); c.globalAlpha = 1; }
      c.strokeStyle = s2.color; c.lineWidth = s2.width || 1; c.setLineDash(s2.dash || [2, 3]); c.beginPath(); let st = false; s2.x.forEach((x, i) => { if (x < cfg.xmin || x > cfg.xmax) return; const px = X(x), py = Y2(s2.y[i]); st ? c.lineTo(px, py) : c.moveTo(px, py); st = true; }); c.stroke(); c.setLineDash([]);
    }
    for (const s of cfg.series) if (s.band) {   // a spread: shaded between its low and high edges
      const idx = s.x.map((x, i) => i).filter((i) => s.x[i] >= cfg.xmin * 0.98 && s.x[i] <= cfg.xmax * 1.02 && isFinite(s.lo[i]) && isFinite(s.hi[i]));
      if (idx.length < 2) continue;
      c.beginPath(); idx.forEach((i, k) => (k ? c.lineTo(X(s.x[i]), Y(s.hi[i])) : c.moveTo(X(s.x[i]), Y(s.hi[i])))); idx.slice().reverse().forEach((i) => c.lineTo(X(s.x[i]), Y(s.lo[i]))); c.closePath();
      c.fillStyle = rgba(s.color, 0.16); c.fill();
    }
    for (const s of cfg.series) {
      if (s.band) continue;
      c.strokeStyle = s.color; c.lineWidth = s.width || 1.5; c.setLineDash(s.dash || []); c.beginPath(); let st = false;
      s.x.forEach((x, i) => { const y = s.y[i]; if (x < cfg.xmin * 0.98 || x > cfg.xmax * 1.02 || !isFinite(y)) { st = false; return; } const px = X(x), py = Y(y); st ? c.lineTo(px, py) : c.moveTo(px, py); st = true; });
      c.stroke(); c.setLineDash([]);
      if (s.over) {   // red wherever the cone is past Xmax (crossings interpolated)
        c.strokeStyle = C.bad; c.lineWidth = (s.width || 1.5) + 0.8; c.beginPath();
        for (let i = 1; i < s.x.length; i++) {
          const r0 = s.over[i - 1], r1 = s.over[i];
          if ((r0 <= 1 && r1 <= 1) || !isFinite(s.y[i]) || !isFinite(s.y[i - 1])) continue;
          const tc = (1 - r0) / ((r1 - r0) || 1e-9), t0 = r0 > 1 ? 0 : tc, t1 = r1 > 1 ? 1 : tc;
          const ax = X(s.x[i - 1]), bx = X(s.x[i]), ay = Y(s.y[i - 1]), by = Y(s.y[i]);
          c.moveTo(ax + (bx - ax) * t0, ay + (by - ay) * t0); c.lineTo(ax + (bx - ax) * t1, ay + (by - ay) * t1);
        }
        c.stroke();
      }
    }
    if (cfg.handles) for (const h of cfg.handles) {   // EQ-style target handles
      const px = X(h.f), py = Y(h.db); c.fillStyle = C.raised; c.strokeStyle = C.warn; c.lineWidth = 2; c.beginPath(); c.arc(px, py, 6, 0, 7); c.fill(); c.stroke();
    }
    c.restore();
    if (cfg.series2) { const s2 = cfg.series2; c.fillStyle = s2.unit ? s2.color : C.muted; c.textAlign = 'left'; c.font = `10.5px ${C.mono}`; (s2.ticks || [-90, -45, 0, 45, 90]).forEach((v) => c.fillText(v + (s2.unit ? '' : '°'), L + pw + 4, Tp + (1 - (v - s2.min) / (s2.max - s2.min)) * ph + 3.5)); if (s2.unit) c.fillText('dB', L + pw + 4, Tp + ph + 16); }
    if (cfg.note) { c.fillStyle = C.muted; c.textAlign = 'center'; c.font = `12px ${C.font}`; c.fillText(cfg.note, L + pw / 2, Tp + ph / 2); }
    if (chartHover && chartHover.x >= L && chartHover.x <= L + pw) {
      const px = chartHover.x; c.strokeStyle = C.muted; c.lineWidth = 1; c.beginPath(); c.moveTo(px + 0.5, Tp); c.lineTo(px + 0.5, Tp + ph); c.stroke();
      const xv = cfg.xlog ? cfg.xmin * Math.pow(cfg.xmax / cfg.xmin, (px - L) / pw) : cfg.xmin + (px - L) / pw * (cfg.xmax - cfg.xmin);
      const lines = [`${cfg.xlog ? xv.toFixed(xv < 100 ? 1 : 0) + ' Hz' : xv.toFixed(1) + ' ' + (cfg.xLabel || '')}`];
      for (const s of cfg.series.slice().reverse()) { let bi = 0, bd = Infinity; s.x.forEach((x, i) => { const d = Math.abs(x - xv); if (d < bd) { bd = d; bi = i; } }); const v = s.y[bi]; if (s.band) { if (isFinite(s.sd[bi])) lines.push(`Spread over the volume: ±${s.sd[bi].toFixed(1)} dB`); continue; } if (isFinite(v)) { lines.push(`${s.label}: ${Math.abs(v) >= 100 ? v.toFixed(1) : v.toFixed(2)}${s.over && tab === 'spl' ? ` · ${(s.over[bi] * R.Xmax).toFixed(1)} mm${s.over[bi] > 1 ? ' OVER' : ''}` : ''}`); const py = Y(v); if (py >= Tp && py <= Tp + ph) { c.fillStyle = s.color; c.beginPath(); c.arc(px, py, 3, 0, 7); c.fill(); } } }
      if (cfg.series2 && cfg.series2.unit) { const s2 = cfg.series2; let bi = 0, bd = Infinity; s2.x.forEach((x, i) => { const d = Math.abs(Math.log(x / xv)); if (d < bd) { bd = d; bi = i; } }); const v = s2.y[bi]; lines.push(`${s2.label}: ${v >= 0 ? '+' : ''}${v.toFixed(1)}${s2.unit}`); const py = Tp + (1 - (v - s2.min) / (s2.max - s2.min)) * ph; if (py >= Tp && py <= Tp + ph) { c.fillStyle = s2.color; c.beginPath(); c.arc(px, py, 3, 0, 7); c.fill(); } }
      c.font = `11px ${C.mono}`; const w = Math.max(...lines.map((l) => c.measureText(l).width)) + 12, h = lines.length * 15 + 6;
      const bx = px + 10 + w > L + pw ? px - 10 - w : px + 10;
      c.fillStyle = rgba(C.panel, 0.95); c.strokeStyle = C.line; c.fillRect(bx, Tp + 4, w, h); c.strokeRect(bx + 0.5, Tp + 4.5, w, h);
      c.fillStyle = C.ink; c.textAlign = 'left'; lines.forEach((l, i) => c.fillText(l, bx + 6, Tp + 18 + i * 15));
    }
  }
  function drawDecay(c, W, H) {
    const csd = T.csd, L = 46, Rr = 14, Tp = 12, B = 30, pw = W - L - Rr, ph = H - Tp - B;
    const f0 = Math.max(10, fRange()[0]), f1 = Math.min(fRange()[1], csd.fMax || 1e9);   // the SPL graph's range (as far as the time response reaches)
    const nT = csd.slices.length, img = c.createImageData(Math.max(1, Math.floor(pw * view.dpr)), Math.max(1, Math.floor(ph * view.dpr)));
    const ramp = (v) => { // v 0..1 -> perceptual-ish blue-teal-yellow
      const stops = [[16, 24, 48], [33, 84, 160], [31, 143, 134], [214, 196, 72], [252, 245, 210]];
      const x = clamp(v, 0, 1) * (stops.length - 1), i = Math.min(stops.length - 2, Math.floor(x)), t = x - i;
      return stops[i].map((a, k) => a + (stops[i + 1][k] - a) * t);
    };
    const floor = 40;
    for (let py = 0; py < img.height; py++) {
      const ts = (py / img.height) * (nT - 1), si = Math.floor(ts);
      const sl = csd.slices[si];
      for (let px = 0; px < img.width; px++) {
        const f = f0 * Math.pow(f1 / f0, px / img.width), bi = Math.round(f / csd.df);
        const db = 20 * Math.log10((sl[bi] || 1e-12) / csd.ref);
        const col = ramp((db + floor) / floor), o = (py * img.width + px) * 4;
        img.data[o] = col[0]; img.data[o + 1] = col[1]; img.data[o + 2] = col[2]; img.data[o + 3] = 255;
      }
    }
    c.putImageData(img, Math.round(L * view.dpr), Math.round(Tp * view.dpr));
    c.setTransform(view.dpr, 0, 0, view.dpr, 0, 0);
    c.fillStyle = C.muted; c.font = `10.5px ${C.mono}`; c.textAlign = 'center';
    drawLogLabels(c, f0, f1, (v) => L + Math.log(v / f0) / Math.log(f1 / f0) * pw, H - B + 14);
    c.textAlign = 'right'; const tMax = (nT - 1) * csd.tStep * 1000;
    const tSt = [1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500].find((v) => tMax / v <= 7) || 500;   // about 6 labels
    for (let t = 0; t <= tMax + 1e-6; t += tSt) c.fillText(+t.toFixed(1) + ' ms', L - 4, Tp + t / tMax * ph + 3.5);
    c.textAlign = 'right'; c.font = `11px ${C.font}`; c.fillText('Hz · colour = level re. first slice (0 to −40 dB)', L + pw, H - 4);
  }
  const chartInv = (px, py) => { const c = chartCfg; return [c.xmin * Math.pow(c.xmax / c.xmin, (px - c.L) / c.pw), c.ymin + (1 - (py - c.Tp) / c.ph) * (c.ymax - c.ymin)]; };
  const nearHandle = (px, py) => { const c = chartCfg; if (!c || !c.handles) return -1; let bi = -1, bd = 12; c.handles.forEach((h, i) => { const d = hyp(c.X(h.f) - px, c.Y(h.db) - py); if (d < bd) { bd = d; bi = i; } }); return bi; };
  chartCv.addEventListener('pointerdown', (e) => {
    if (tab !== 'spl' || !design.target || tuneJob) return;
    const r = chartCv.getBoundingClientRect(), i = nearHandle(e.clientX - r.left, e.clientY - r.top);
    if (i < 0) return;
    try { chartCv.setPointerCapture(e.pointerId); } catch (err) { }
    commit(); tdrag = { i, off: targetOffset() + pdB() }; e.preventDefault();
  });
  chartCv.addEventListener('pointerup', () => { if (tdrag) { tdrag = null; LS.set('shl.design', JSON.stringify(design)); refreshLegend(); stats(); } });
  chartCv.addEventListener('dblclick', (e) => {
    if (tab !== 'spl' || !design.target || !chartCfg || tuneJob) return;
    const r = chartCv.getBoundingClientRect(), px = e.clientX - r.left, py = e.clientY - r.top, i = nearHandle(px, py);
    commit();
    if (i >= 0) { if (design.target.pts.length > 2) design.target.pts.splice(i, 1); }
    else if (px > chartCfg.L && px < chartCfg.L + chartCfg.pw) { const [f, db] = chartInv(px, py); design.target.pts.push([+f.toFixed(1), +(db - targetOffset() - pdB()).toFixed(1)]); design.target.pts.sort((a, b) => a[0] - b[0]); }
    drawChart(); stats();
  });
  chartCv.addEventListener('pointermove', (e) => {
    const r = chartCv.getBoundingClientRect(), px = e.clientX - r.left, py = e.clientY - r.top;
    if (tdrag && chartCfg) {
      const P = design.target.pts, [f, db] = chartInv(px, py), i = tdrag.i;
      const fl = i > 0 ? P[i - 1][0] * 1.04 : chartCfg.xmin, fh = i < P.length - 1 ? P[i + 1][0] / 1.04 : chartCfg.xmax;
      P[i] = [+clamp(f, fl, fh).toFixed(1), +(db - tdrag.off).toFixed(1)];
      chartHover = { x: chartCfg.X(P[i][0]), y: py }; drawChart(); return;   // keep the readout on the dragged handle
    }
    chartCv.style.cursor = tab === 'spl' && nearHandle(px, py) >= 0 ? 'grab' : 'default';
    chartHover = { x: px, y: py }; drawChart();
  });
  chartCv.addEventListener('pointerleave', () => { chartHover = null; drawChart(); });

  // ---------------------------------------------------------------- passive crossover (a cabinet with two different drivers)
  // design.pxo = { on, f, type: 'LR'|'BW', order, hfDb, hfInv }: one amp input feeding real coils and capacitors. Each way
  // gets a ladder of `order` parts (series part first) whose values are fitted so its response into that way's actual
  // impedance (from the solve) matches the chosen filter; the HF level is an L-pad in front of the HF driver. Each way is
  // solved on its own (the other one's coil shorted) and the two are added through their networks (the model is linear).
  // Ported from the 3-D Modeler's crossover.
  const PXO_DEF = () => ({ on: false, f: 1600, type: 'LR', order: 4, hfDb: 0, hfInv: false, zobel: false, trap: false });
  /** the two ways of a list of net drivers: indices of the low (woofer) way and the high way, and their names; null unless
   *  there are exactly two different drivers (the high one: a compression driver, else the one with the higher Fs) */
  function pxoWays(raws, des) {
    const g = new Map(), keyOf = (o) => { const dd = ((des && des.drivers) || []).find((q) => q.id === o.id); return dd ? dd.key : null; };
    (raws || []).forEach((o, k) => { const key = o && keyOf(o); if (!key) return; if (!g.has(key)) g.set(key, { key, s: specOf(key) || {}, cd: !!(o.d && o.d.cd), idx: [] }); g.get(key).idx.push(k); });
    if (g.size !== 2) return null;
    let [a, b] = [...g.values()]; const hi = (q) => (q.cd || isCD(q.s) ? 1e9 : +q.s.Fs || 0);
    if (hi(a) > hi(b)) [a, b] = [b, a];
    const nm = (q) => String(q.key).replace(/^[^:]*:/, '');
    return { lf: a.idx, hf: b.idx, lfName: nm(a), hfName: nm(b) };
  }
  /** one way alone at f: the other way's drivers not driven (their coils shorted by the amp) */
  function pxoSolveWay(P, f, idx) {
    const keep = P.drivers.map((o) => o.raw.drive);
    P.drivers.forEach((o, k) => { o.raw.drive = idx.includes(k) ? 1 : 0; });
    try { return HC.solveAt(P, f); } finally { P.drivers.forEach((o, k) => { o.raw.drive = keep[k]; }); }
  }
  const pxoZ = (s, idx, eg) => { let I = HC.cx(0); for (const k of idx) I = HC.add(I, s.drv[k].i); return HC.div(HC.cx(eg), I); };   // that way's impedance
  const pxoPar = (a, b) => HC.div(HC.mul(a, b), HC.add(a, b));
  /** a ladder of parts into the load ZL: { H: Vload / Vin, Z: its input impedance } */
  function pxoLadder(kind, vals, w, ZL) {
    const n = vals.length, series = (k) => k % 2 === 0, Zof = (k) => { const v = vals[k], isL = (kind === 'lp') === series(k); return isL ? HC.cx(0, w * v) : HC.cx(0, -1 / (w * v)); };
    const Zn = new Array(n + 1); Zn[n] = ZL;
    for (let k = n - 1; k >= 0; k--) { const z = Zof(k); Zn[k] = series(k) ? HC.add(Zn[k + 1], z) : pxoPar(Zn[k + 1], z); }
    let H = HC.cx(1); for (let k = 0; k < n; k++) if (series(k)) H = HC.mul(H, HC.div(Zn[k + 1], Zn[k]));
    return { H, Z: Zn[0] };
  }
  function pxoNelder(fn, x0, iters) {
    const n = x0.length, pts = [x0.slice()].concat(x0.map((_, i) => x0.map((v, j) => v + (i === j ? 0.25 : 0)))), val = pts.map(fn);
    for (let it = 0; it < iters; it++) {
      const ord = val.map((v, i) => i).sort((a, b) => val[a] - val[b]), b = ord[0], wI = ord[n], sw = ord[n - 1];
      const c = x0.map((_, j) => ord.slice(0, n).reduce((s, i) => s + pts[i][j], 0) / n), at = (t) => c.map((v, j) => v + t * (pts[wI][j] - v));
      const r = at(-1), fr = fn(r);
      if (fr < val[b]) { const e = at(-2), fe = fn(e); if (fe < fr) { pts[wI] = e; val[wI] = fe; } else { pts[wI] = r; val[wI] = fr; } }
      else if (fr < val[sw]) { pts[wI] = r; val[wI] = fr; }
      else { const k = at(0.5), fk = fn(k); if (fk < val[wI]) { pts[wI] = k; val[wI] = fk; } else for (const i of ord.slice(1)) { pts[i] = pts[i].map((v, j) => pts[b][j] + 0.5 * (v - pts[b][j])); val[i] = fn(pts[i]); } }
    }
    let bi = 0; val.forEach((v, i) => { if (v < val[bi]) bi = i; }); return { x: pts[bi], v: val[bi] };
  }
  /** a Zobel across the woofer: series R + C that cancels its coil's rising impedance, fitted to the way's impedance Z[i]
   *  at FIT[i] (from Rz = Re, Cz = Le / Re^2) so the pair looks like a plain resistor of Re from fc/2 up */
  function pxoZobel(FIT, Z, fc) {
    const Re = Math.min(...FIT.map((f, i) => (f >= fc / 8 ? HC.abs(Z[i]) : Infinity))), iT = FIT.length - 1, Le = Math.max(1e-6, Z[iT].i / (2 * Math.PI * FIT[iT]));
    const l0 = [Math.log(Re), Math.log(Le / (Re * Re))];
    const cost = (lx) => { const R = Math.exp(lx[0]), C = Math.exp(lx[1]); let e = 0; FIT.forEach((f, i) => { if (f < fc / 2) return; const d = HC.sub(HC.scl(pxoComp({ R, C }, Z[i], 2 * Math.PI * f), 1 / Re), HC.cx(1)); e += d.r * d.r + d.i * d.i; }); lx.forEach((v, j) => { const o = Math.abs(v - l0[j]) - 3; if (o > 0) e += 10 * o * o; }); return e; };
    let b = pxoNelder(cost, l0, 300); b = pxoNelder(cost, b.x, 300);
    return { R: Math.exp(b.x[0]), C: Math.exp(b.x[1]) };
  }
  /** a resonance trap across the HF driver: series R + L + C tuned to its impedance peak (a compression driver's resonance,
   *  below about 2 fc), fitted so the peak flattens to the driver's Re over 1.5 octaves either side; null with no peak */
  function pxoTrap(FIT, Z, fc) {
    const m = FIT.map((f, i) => HC.abs(Z[i])), Re = Math.min(...m); let ip = -1;
    FIT.forEach((f, i) => { if (f <= 2 * fc && (ip < 0 || m[i] > m[ip])) ip = i; });
    if (ip < 0 || m[ip] < 1.5 * Re) return null;
    const w0 = 2 * Math.PI * FIT[ip], l0 = [Math.log(Re), Math.log(Re / w0), Math.log(1 / (Re * w0))];   // R = Re, Q 1
    const cost = (lx) => { const [R, L, C] = lx.map(Math.exp); let e = 0; FIT.forEach((f, i) => { if (f < FIT[ip] / 2.83 || f > FIT[ip] * 2.83) return; const v = Math.log(HC.abs(pxoComp({ R, L, C }, Z[i], 2 * Math.PI * f)) / Re); e += v * v; }); lx.forEach((v, j) => { const o = Math.abs(v - l0[j]) - 3; if (o > 0) e += 10 * o * o; }); return e; };
    let b = pxoNelder(cost, l0, 400); b = pxoNelder(cost, b.x, 400);
    const [R, L, C] = b.x.map(Math.exp); return { R, L, C, f0: FIT[ip] };
  }
  /** a driver's impedance Z with a Zobel or trap q ({ R, C } or { R, L, C }) across it, at w */
  function pxoComp(q, Z, w) { if (!q) return Z; const Zq = HC.cx(q.R, (q.L ? w * q.L : 0) - 1 / (w * q.C)); return pxoPar(Z, Zq); }
  const PXO_CACHE = new WeakMap();
  /** the fitted networks for cabinet d's crossover on its prepared net P (cached per net): null when it's off or the
   *  cabinet hasn't two different drivers */
  /** a ladder of n parts for a low- ('lp') or high-pass ('hp') of this type at fc into the load Zload(i) at FIT[i]:
   *  its values (H, F, series part first), fitted from a Butterworth ladder for an assumed load of R0 */
  function pxoFitLadder(kind, type, n, fc, FIT, Zload, R0) {
    const w0 = 2 * Math.PI * fc, tgt = (f) => HC.dspH(kind === 'lp' ? { lp: { on: true, type, order: n, f: fc } } : { hp: { on: true, type, order: n, f: fc } }, f);
    const g0 = Array.from({ length: n }, (_, k) => 2 * Math.sin((2 * k + 1) * Math.PI / (2 * n)));   // a Butterworth ladder to start from
    const v0 = g0.map((gk, k) => { const isL = (kind === 'lp') === (k % 2 === 0); return kind === 'lp' ? (isL ? gk * R0 / w0 : gk / (R0 * w0)) : (isL ? R0 / (gk * w0) : 1 / (gk * R0 * w0)); });
    const l0 = v0.map(Math.log);   // each part kept within a factor of about 20 of its Butterworth start (no part running off to nothing)
    const cost = (lx) => { const vals = lx.map(Math.exp); let e = 0; FIT.forEach((f, i) => { const h = pxoLadder(kind, vals, 2 * Math.PI * f, Zload(i)).H, t = tgt(f), dd = HC.sub(h, t), wt = HC.abs(t) > 0.05 ? 1 : 0.3; e += wt * (dd.r * dd.r + dd.i * dd.i); }); lx.forEach((v, j) => { const o = Math.abs(v - l0[j]) - 3; if (o > 0) e += 10 * o * o; }); return e; };
    let best = pxoNelder(cost, l0, 400); best = pxoNelder(cost, best.x, 400);
    return best.x.map(Math.exp);
  }
  function pxoNet(P, d) {
    const x = d && d.pxo; if (!x || !x.on || !P || !P.drivers) return null;
    const W = pxoWays(P.drivers.map((o) => o.raw), d); if (!W) return null;
    const sig = JSON.stringify(x), hit = PXO_CACHE.get(P); if (hit && hit.sig === sig) return hit.net;
    const fc = Math.max(50, +x.f || 1600), n = Math.max(1, Math.min(8, Math.round(+x.order || 4))), w0 = 2 * Math.PI * fc, eg = P.net.eg != null ? P.net.eg : 2.83;
    const FIT = Array.from({ length: 48 }, (_, k) => fc * Math.pow(2, -3 + 6 * k / 47));
    const Zl0 = FIT.map((f) => pxoZ(pxoSolveWay(P, f, W.lf), W.lf, eg)), Zh0 = FIT.map((f) => pxoZ(pxoSolveWay(P, f, W.hf), W.hf, eg));
    const zob = x.zobel ? pxoZobel(FIT, Zl0, fc) : null, trap = x.trap ? pxoTrap(FIT, Zh0, fc) : null;   // what the networks see: each driver with its Zobel / trap across it
    const Zl = FIT.map((f, i) => pxoComp(zob, Zl0[i], 2 * Math.PI * f)), Zh = FIT.map((f, i) => pxoComp(trap, Zh0[i], 2 * Math.PI * f));
    const med = (Z, a, b) => { const v = FIT.map((f, i) => (f >= a && f <= b ? HC.abs(Z[i]) : null)).filter((q) => q != null).sort((p, q) => p - q); return v.length ? v[v.length >> 1] : 8; };
    const att = Math.max(0, -(+x.hfDb || 0)), Rh = med(Zh, fc * 1.5, fc * 6), gg = Math.pow(10, -att / 20), Rs = att > 0.01 ? Rh * (1 - gg) : 0, Rp = att > 0.01 ? Rh * gg / (1 - gg) : Infinity;
    const net = { W, Rs, Rp, eg, inv: !!x.hfInv, hfLimited: (+x.hfDb || 0) > 0.01, zob, trap, trapNone: !!x.trap && !trap };
    net.lf = pxoFitLadder('lp', x.type, n, fc, FIT, (i) => Zl[i], med(Zl, fc / 4, fc));
    net.hf = pxoFitLadder('hp', x.type, n, fc, FIT, (i) => pxoHfLoad(net, Zh[i]), Rh);
    PXO_CACHE.set(P, { sig, net });
    return net;
  }
  /** what the HF ladder drives: the L-pad and the HF driver; and the L-pad's own transfer */
  function pxoHfLoad(N, Zd) { return isFinite(N.Rp) ? HC.add(HC.cx(N.Rs), pxoPar(Zd, HC.cx(N.Rp))) : Zd; }
  function pxoLpad(N, Zd) { if (!isFinite(N.Rp)) return HC.cx(1); const Zp = pxoPar(Zd, HC.cx(N.Rp)); return HC.div(Zp, HC.add(HC.cx(N.Rs), Zp)); }
  /** cabinet d at f, through its passive crossover when it has one on (else the plain solve) */
  function solveCab(P, f, d) {
    const N = pxoNet(P, d); if (!N) return HC.solveAt(P, f);
    const w = 2 * Math.PI * f, a = pxoSolveWay(P, f, N.W.lf), b = pxoSolveWay(P, f, N.W.hf);
    const Zl = pxoComp(N.zob, pxoZ(a, N.W.lf, N.eg), w), Zh = pxoComp(N.trap, pxoZ(b, N.W.hf, N.eg), w), la = pxoLadder('lp', N.lf, w, Zl), lb = pxoLadder('hp', N.hf, w, pxoHfLoad(N, Zh));
    const Ha = la.H, Hb = HC.scl(HC.mul(lb.H, pxoLpad(N, Zh)), N.inv ? -1 : 1), mix = (p, q) => HC.add(HC.mul(p, Ha), HC.mul(q, Hb));
    const Zin = pxoPar(la.Z, lb.Z);
    return {
      f, p: a.p.map((v, i) => mix(v, b.p[i])), Utot: mix(a.Utot, b.Utot), pff: mix(a.pff, b.pff), Zin, Itot: HC.div(HC.cx(N.eg), Zin),
      drv: a.drv.map((q, k) => { const r = b.drv[k]; return { u: mix(q.u, r.u), i: mix(q.i, r.i), x: mix(q.x, r.x), pf: mix(q.pf, r.pf), pr: mix(q.pr, r.pr) }; }),
      rad: a.rad.map((q, i) => { const r = b.rad[i], U = mix(q.U, r.U), ra = HC.abs(q.U) > 0 ? q.W / (HC.abs(q.U) ** 2) : (HC.abs(r.U) > 0 ? r.W / (HC.abs(r.U) ** 2) : 0); return Object.assign({}, q, { U, p1: mix(q.p1, r.p1), W: HC.abs(U) ** 2 * ra }); }),
      pxo: { Ha, Hb },
    };
  }
  /** the parts list of the fitted networks: [{ what: L|C, where: series|shunt, value, unit }] for each way */
  function pxoParts(N) {
    const one = (kind, vals) => vals.map((v, k) => { const series = k % 2 === 0, isL = (kind === 'lp') === series; return { what: isL ? 'L' : 'C', where: series ? 'series' : 'shunt', value: isL ? v * 1000 : v * 1e6, unit: isL ? 'mH' : 'µF' }; });
    return { lf: one('lp', N.lf), hf: one('hp', N.hf) };
  }
  let showDspCurve = LS.get('shl.dspCurve') !== '0';
  const DSP_TYPES = [['BW', 'Butterworth'], ['LR', 'Linkwitz-Riley'], ['BS', 'Bessel']];
  const DSP_PEQ = [['pk', 'Peak'], ['ls', 'Low shelf'], ['hs', 'High shelf']];
  function dspBarHtml() {
    const d = dspOf(design);
    const opt = (list, v) => list.map(([k, l]) => `<option value="${k}" ${k === v ? 'selected' : ''}>${l}</option>`).join('');
    const pass = (id, lab, fl) => `<div class="dspc ${fl.on ? 'on' : ''}" data-k="${id}">
        <label class="row"><input type="checkbox" data-f="on" ${fl.on ? 'checked' : ''}><b>${lab}</b></label><select data-f="type">${opt(DSP_TYPES, fl.type)}</select>
        <select data-f="order">${[1, 2, 3, 4, 6, 8].filter((n) => fl.type !== 'LR' || n % 2 === 0).map((n) => `<option value="${n}" ${n === fl.order ? 'selected' : ''}>${6 * n} dB/oct</option>`).join('')}</select>
        <span class="dspf"><input type="text" data-f="f" value="${fl.f}">Hz</span></div>`;
    const band = (b, i) => `<div class="dspc ${b.on && b.g ? 'on' : ''}" data-k="peq" data-i="${i}">
        <label class="row"><input type="checkbox" data-f="on" ${b.on ? 'checked' : ''}><b>PEQ ${i + 1}</b></label><select data-f="type">${opt(DSP_PEQ, b.type)}</select><button class="peqdel" data-del="${i}" title="Remove this PEQ" aria-label="Remove PEQ ${i + 1}">×</button>
        <span class="dspf"><input type="text" data-f="f" value="${b.f}">Hz</span><span class="dspf"><input type="text" data-f="g" value="${b.g}">dB</span><span class="dspf">Q<input type="text" data-f="q" value="${b.q}"></span></div>`;
    const dl = d.delay > 0 ? d.delay : 0, cm = dl * HC.AIR.c / 10;   // ms → cm of path
    const align = `<div class="dspc ${dl || d.inv ? 'on' : ''}" data-k="align" title="Time and polarity for this cabinet, for lining it up with the others in the stack (and with tops at a crossover). Delay this cabinet when its sound arrives earlier than the others'.">
        <b>Delay</b><span class="dspf"><input type="text" data-f="delay" value="${+dl.toFixed(2)}">ms</span><span class="note">${dl ? `= ${cm >= 100 ? (cm / 100).toFixed(2) + ' m' : cm.toFixed(1) + ' cm'} of path` : ''}</span>
        <label class="row"><input type="checkbox" data-f="inv" ${d.inv ? 'checked' : ''}><b>Invert polarity</b></label></div>`;
    return `<div class="dspbar" data-bar="dsp"><div class="dsphead"><span class="tunettl bartitle" title="Drag onto the Mic panel to put the DSP panel above, below or beside it">DSP</span><button id="dspFlat" title="Set every PEQ band to 0 dB (the bands stay)">Flat EQ</button><button id="dspOff" title="Bypass every filter">Bypass all</button><label class="row note"><input type="checkbox" id="dspCurve" ${showDspCurve ? 'checked' : ''}> curve</label></div>
      <div class="dspgrid">${pxoCardHtml()}${pass('hp', 'HPF', d.hp)}${pass('lp', 'LPF', d.lp)}${align}${d.peq.map(band).join('')}${d.peq.length < 12 ? '<button class="peqadd" id="peqAdd" title="Add a parametric EQ band">+ Add PEQ</button>' : ''}</div></div>`;
  }
  /** the passive crossover card: only for a cabinet with two different drivers */
  function pxoCardHtml() {
    const W = A && A.net ? pxoWays(A.net.drivers, design) : null; if (!W) return '';
    const x = Object.assign(PXO_DEF(), design.pxo || {}), N = x.on && curP ? pxoNet(curP, design) : null, P = N ? pxoParts(N) : null;
    const pv = (q) => `${q.what} ${q.value < 10 ? q.value.toFixed(2) : q.value.toFixed(1)} ${q.unit} ${q.where}`;
    const opt = (list, v) => list.map(([k, l]) => `<option value="${k}" ${String(k) === String(v) ? 'selected' : ''}>${l}</option>`).join('');
    return `<div class="dspc pxo ${x.on ? 'on' : ''}" data-k="pxo" title="A passive crossover built from real coils and capacitors: one amp input feeding both drivers, each through a network fitted to its own impedance. Off: both drivers get the whole signal.">
      <label class="row"><input type="checkbox" data-x="on" ${x.on ? 'checked' : ''}><b>Passive crossover</b></label>
      <select data-x="type">${opt([['LR', 'Linkwitz-Riley'], ['BW', 'Butterworth']], x.type)}</select>
      <select data-x="order">${opt([[2, '12 dB/oct'], [4, '24 dB/oct'], [6, '36 dB/oct'], [8, '48 dB/oct']], x.order)}</select>
      <span class="dspf"><input type="text" data-x="f" value="${x.f}">Hz</span>
      <span class="dspf" title="The HF driver's level: an L-pad (0 dB or less; a passive network can't add level)">HF<input type="text" data-x="hfDb" value="${+(+x.hfDb).toFixed(2)}">dB</span>
      <label class="row" title="Swap the HF driver's wires"><input type="checkbox" data-x="hfInv" ${x.hfInv ? 'checked' : ''}>HF inverted</label>
      <label class="row" title="A Zobel (series resistor and capacitor) across the woofer, cancelling its voice coil's rising impedance so its low-pass sees a near-plain resistor"><input type="checkbox" data-x="zobel" ${x.zobel ? 'checked' : ''}>Zobel</label>
      <label class="row" title="A resonance trap (series resistor, coil and capacitor) across the HF driver, flattening its impedance peak at resonance (a compression driver's, below about twice the crossover) so its high-pass sees a near-plain resistor"><input type="checkbox" data-x="trap" ${x.trap ? 'checked' : ''}>Resonance trap</label>
      <button data-x="best" title="Search the crossover frequency, HF level and polarity for the flattest sum on axis (keeps the type and slope)">Find best</button>
      <div class="note pxoparts">${P ? `<b>${esc(W.lfName)}</b> ${P.lf.map(pv).join(' → ')} &nbsp;·&nbsp; <b>${esc(W.hfName)}</b> ${P.hf.map(pv).join(' → ')}${N.Rs ? ` → L-pad ${N.Rs.toFixed(2)} Ω series, ${N.Rp.toFixed(2)} Ω shunt` : ''}${N.inv ? ' · HF wired inverted' : ''}${N.zob ? ` · Zobel across ${esc(W.lfName)}: ${N.zob.R.toFixed(2)} Ω + ${(N.zob.C * 1e6).toFixed(2)} µF` : ''}${N.trap ? ` · trap across ${esc(W.hfName)} (${N.trap.f0.toFixed(0)} Hz): ${N.trap.R.toFixed(2)} Ω + ${(N.trap.L * 1000).toFixed(2)} mH + ${(N.trap.C * 1e6).toFixed(1)} µF` : ''}${N.trapNone ? ` · no impedance peak below ${(2 * x.f).toFixed(0)} Hz for a trap` : ''}` : `${esc(W.lfName)} + ${esc(W.hfName)} in this cabinet: ${x.on ? 'fitting…' : 'off, both get the whole signal.'}`}</div></div>`;
  }
  /** Find best: the flattest on-axis sum (1/6-octave smoothed, 2.5 octaves around the crossover), searching the crossover
   *  frequency (1/6 then 1/24 octave), the HF level (0 to -24 dB) and polarity, keeping the type and slope */
  function pxoFindBest() {
    if (!curP) return; const W = pxoWays(curP.drivers.map((o) => o.raw), design); if (!W) return;
    const x0 = Object.assign(PXO_DEF(), design.pxo || {}), F = FREQS.filter((f) => f >= 100 && f <= 20000);
    const La = F.map((f) => pxoSolveWay(curP, f, W.lf).pff), Hb = F.map((f) => pxoSolveWay(curP, f, W.hf).pff);
    let fx = 1600, bd = Infinity;
    F.forEach((f, i) => { if (f < 300 || f > 8000) return; const dd = Math.abs(20 * Math.log10(HC.abs(La[i]) / (HC.abs(Hb[i]) + 1e-20))); if (dd < bd) { bd = dd; fx = f; } });
    const cost = (x) => {
      const n = x.order, a0 = x.f / 5.66, a1 = Math.min(20000, x.f * 5.66), sg = x.hfInv ? -1 : 1, gl = Math.pow(10, x.hfDb / 20), ii = [], p2 = [];
      F.forEach((f, i) => { if (f < a0 / 1.06 || f > a1 * 1.06) return; const a = HC.mul(La[i], HC.dspH({ lp: { on: true, type: x.type, order: n, f: x.f } }, f)), b = HC.scl(HC.mul(Hb[i], HC.dspH({ hp: { on: true, type: x.type, order: n, f: x.f } }, f)), sg * gl), m = HC.abs(HC.add(a, b)); ii.push(f); p2.push(m * m); });
      const v = []; ii.forEach((f) => { if (f < a0 || f > a1) return; let s = 0, c = 0; ii.forEach((g, j) => { const r = g / f; if (r > 0.944 && r < 1.059) { s += p2[j]; c++; } }); v.push(10 * Math.log10(s / c / 4e-10 + 1e-20)); });
      if (v.length < 8) return Infinity; const m = v.reduce((p, q) => p + q, 0) / v.length; return Math.sqrt(v.reduce((p, q) => p + (q - m) * (q - m), 0) / v.length);
    };
    let out = null;
    for (let k = -12; k <= 12; k++) { const f = Math.round(fx * Math.pow(2, k / 6)); if (f < 200 || f > 10000) continue; for (const inv of [false, true]) for (let g = -24; g <= 0; g += 1) { const x = Object.assign({}, x0, { f, hfDb: g, hfInv: inv }), c = cost(x); if (!out || c < out.c) out = { c, x }; } }
    if (!out) { flash('No crossover found.'); return; }
    const x1 = out.x; for (let k = -4; k <= 4; k++) for (let g = -1; g <= 1; g += 0.25) { const y = Object.assign({}, x1, { f: Math.round(x1.f * Math.pow(2, k / 24)), hfDb: Math.min(0, x1.hfDb + g) }), c = cost(y); if (c < out.c) out = { c, x: y }; }
    commit(); design.pxo = Object.assign(out.x, { on: true, hfDb: Math.round(out.x.hfDb * 4) / 4 }); changed();
    flash(`Crossover: ${out.x.type === 'LR' ? 'Linkwitz-Riley' : 'Butterworth'} ${out.x.order * 6} dB/oct at ${out.x.f} Hz, HF ${out.x.hfDb} dB${out.x.hfInv ? ', HF inverted' : ''} (flattest on axis: ${out.c.toFixed(2)} dB rms spread).`);
  }
  function bindPxo() {
    document.querySelectorAll('.dspc.pxo [data-x]').forEach((el) => {
      const k = el.dataset.x;
      if (k === 'best') { el.onclick = () => pxoFindBest(); return; }
      el.onchange = () => {
        commit(); const x = design.pxo || (design.pxo = PXO_DEF());
        if (k === 'on') x.on = el.checked;
        else if (k === 'hfInv' || k === 'zobel' || k === 'trap') { x[k] = el.checked; x.on = true; }
        else if (k === 'type') { x.type = el.value; if (x.type === 'LR' && x.order % 2) x.order += 1; x.on = true; }
        else if (k === 'order') { x.order = +el.value; x.on = true; }
        else { const v = parseFloat(el.value); if (!isFinite(v)) { refreshLegend(); return; } if (k === 'f') x.f = Math.round(clamp(v, 100, 15000)); else x.hfDb = +clamp(v, -30, 0).toFixed(2); x.on = true; }
        changed();
      };
    });
  }
  function dspChanged() { applyDsp(); refreshSide(); clearTimeout(saveTimer); saveTimer = setTimeout(() => { LS.set('shl.design', JSON.stringify(design)); saveProject(); }, 400); renderCabTabs(); }
  function bindDspBar() {
    document.querySelectorAll('.dspc').forEach((card) => card.querySelectorAll('[data-f]').forEach((el) => {
      el.onchange = () => {
        const d = dspOf(design), k = card.dataset.k, o = k === 'peq' ? d.peq[+card.dataset.i] : d[k], f = el.dataset.f;
        commit();
        if (k === 'align') {
          if (f === 'inv') d.inv = el.checked;
          else { const v = parseFloat(el.value); if (!isFinite(v)) { el.value = d.delay || 0; return; } d.delay = +clamp(v, 0, 1000).toFixed(3); }
          dspChanged(); return;
        }
        if (f === 'on') o.on = el.checked;
        else if (f === 'type') { o.type = el.value; if (o.type === 'LR' && o.order % 2) o.order += 1; }
        else if (f === 'order') o.order = +el.value;
        else {
          const v = parseFloat(el.value); if (!isFinite(v)) { el.value = o[f]; return; }
          o[f] = f === 'f' ? clamp(v, 5, 20000) : f === 'q' ? clamp(v, 0.1, 30) : clamp(v, -30, 30);
          if (!o.on && (k !== 'peq' || (f === 'g' && o.g))) o.on = true;     // editing a value switches the filter on
        }
        dspChanged();
      };
      if (el.type === 'text') el.onkeydown = (e) => {   // arrow keys nudge: Hz by 1/12 octave, dB by 0.5, Q by 0.1
        if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return; e.preventDefault();
        const up = e.key === 'ArrowUp', v = parseFloat(el.value) || 0, f = el.dataset.f;
        el.value = f === 'delay' ? +Math.max(0, v + (up ? 0.1 : -0.1)).toFixed(2) : f === 'f' ? +(v * Math.pow(2, (up ? 1 : -1) / 12)).toFixed(1) : f === 'g' ? +(v + (up ? 0.5 : -0.5)).toFixed(1) : +Math.max(0.1, v + (up ? 0.1 : -0.1)).toFixed(2);
        el.onchange(); const again = document.querySelector(`.dspc[data-k="${card.dataset.k}"]${card.dataset.i != null ? `[data-i="${card.dataset.i}"]` : ''} [data-f="${f}"]`); if (again) again.focus();
      };
    }));
    bindPxo();
    if ($('dspCurve')) $('dspCurve').onchange = (e) => { showDspCurve = e.target.checked; LS.set('shl.dspCurve', showDspCurve ? '1' : '0'); drawChart(); refreshLegend(); };
    if ($('peqAdd')) $('peqAdd').onclick = () => {   // a new band, at a frequency no other band uses yet
      commit(); const d = dspOf(design), used = new Set(d.peq.map((b) => b.f)), f = [50, 40, 63, 32, 80, 25, 100, 125].find((q) => !used.has(q)) || 50;
      d.peq.push({ on: true, type: 'pk', f, g: 0, q: 2 }); dspChanged();
    };
    document.querySelectorAll('.dspc .peqdel').forEach((b) => { b.onclick = () => { commit(); dspOf(design).peq.splice(+b.dataset.del, 1); dspChanged(); }; });
    if ($('dspFlat')) $('dspFlat').onclick = () => { commit(); dspOf(design).peq.forEach((b) => { b.g = 0; }); dspChanged(); };
    if ($('dspOff')) $('dspOff').onclick = () => { commit(); const d = dspOf(design); d.hp.on = d.lp.on = false; d.peq.forEach((b) => { b.on = false; }); dspChanged(); };
  }
  /** a legend item: a tick box that shows or hides its curve (remembered per tab) */
  const lgItem = (key, color, label) => `<label class="lgk${lgHid(key) ? ' off' : ''}" title="Show or hide this curve"><input type="checkbox" data-lg="${esc(key)}" ${lgHid(key) ? '' : 'checked'}><i style="background:${color}"></i>${label}</label>`;
  function refreshLegend() {
    const cfg = chartCfg, el = $('legend');
    const parts = [];
    if (cfg && (cfg.all || cfg.series)) (cfg.all || cfg.series).slice().reverse().forEach((s) => parts.push(lgItem(lgKey(s), s.color, esc(s.label))));
    const s2 = cfg && (cfg.series2All || cfg.series2); if (s2 && s2.legend) parts.push(lgItem('dsp:' + s2.legend, s2.color, s2.legend));
    if (cfg && (cfg.bandsAll || cfg.bands)) parts.push(lgItem('bands', C.bad, tab === 'vel' ? 'Over the chuff limit' : 'Over Xmax'));
    if (tab === 'decay') parts.push(`<span>${T && T.all > 1 ? `All ${T.all} cabinets together at the mic, in the room with its panels. ` : ''}Long bright streaks = ringing (pipe or chamber resonance).</span><label class="row decayrng" title="How much time the plot covers, from the first sound: 60 slices spread over it. Longer shows the room's and the pipes' slow decay; shorter shows the first moments in detail.">Range <input type="range" id="decayMs" min="20" max="1000" step="10" value="${decayMs()}"><input class="num" id="decayMs_t" type="text" inputmode="decimal" value="${decayMs()}" style="width:4em"><span class="u">ms</span></label>`);
    if (tab === 'step') parts.push(`<span>${dspActive() ? 'Through the DSP filters' : 'Unfiltered (DSP off)'} · time from amplifier.</span>`);
    const pc = $('pwrCol'), showP = !!(R && R.Re), pwrTab = ['spl', 'exc', 'vel'].includes(tab);   // always on the left; it changes SPL, excursion and air velocity
    pc.hidden = !showP;
    if (showP) {
      if (!$('pwrRange')) pc.innerHTML = `<span class="pttl">Power</span><span class="pcab" id="pwrCab"></span>
        <span class="pnum"><input type="text" id="pwrNum" title="Type a wattage (2.5k works)">W</span>
        <div class="ptrack"><input type="range" id="pwrRange" min="0" max="4" step="0.005" title="Amplifier power into Re, 1 W to 10 kW (log scale). Applies to SPL, Excursion and Air velocity.">
          <div class="pticks"><span>10k</span><span>1k</span><span>100</span><span>10</span><span>1</span></div></div>
        <select id="pwrRef" class="pref" aria-label="What the watts are measured into" title="Watts into the driver's nominal impedance, as amplifiers are rated (so the slider matches your amp's spec), or into Re, the voice coil's DC resistance (Hornresp's convention: the same watts mean fewer volts)."><option value="nom"></option><option value="re">into Re</option></select>`;
      $('pwrCab').textContent = cabName(); $('pwrCab').title = cabName() ? `Power for ${cabName()} (each cabinet has its own)` : ''; $('pwrCab').hidden = !cabName();
      const zo = $('pwrRef').options[0]; zo.textContent = `into ${R.Znom} Ω`; $('pwrRef').value = pwrRef;
      $('pwrRange').value = Math.log10(pw()).toFixed(3); $('pwrNum').value = +pw().toPrecision(3);
      pc.classList.toggle('idle', !pwrTab); pc.title = pwrTab ? '' : 'Power has no effect on this tab (the model is linear); it applies to SPL, Excursion and Air velocity.';
      if (pwrTab) parts.push(`<div class="pwrstat"><b>${cabName() ? esc(cabName()) + ' · ' : ''}Power ${fmtW(pw())}</b> · <span id="pwrStat">${tab === 'vel' ? portStatus() : powerStatus()}</span></div>`);
    }
    if (tab === 'spl') parts.push(`<span style="flex:1"></span><select id="smoothSel" aria-label="Smoothing" title="Fractional-octave smoothing of the SPL curves, as in REW: the sim and any measurement alike">${[[0, 'No smoothing'], [48, '1/48 oct'], [24, '1/24 oct'], [12, '1/12 oct'], [6, '1/6 oct'], [3, '1/3 oct']].map(([v, t]) => `<option value="${v}" ${+(UI.smooth || 0) === v ? 'selected' : ''}>${t}</option>`).join('')}</select><button id="measBtn" title="Import a REW measurement to compare with the sim">Measurements${(proj.meas || []).length ? ` (${proj.meas.length})` : ''}…</button>`);
    parts.push(`<span style="flex:1"></span><button id="pinBtn" title="Keep this curve as a grey overlay to compare against">Pin curve</button>${pins.length || ghostOn() ? `<button id="clrPins">${pins.length ? 'Clear pins' : 'Clear before'}</button>` : ''}`);
    if (tab === 'spl') parts.push(`<span class="row noise" title="Play through one of the curves, on your sound card. Pink noise: a flat response sounds like plain pink noise. Tab audio: share a browser tab with its sound (Chrome or Edge mute the tab itself). In: an audio input, such as a virtual cable carrying everything this computer plays. An NPC's &quot;both ears (stereo)&quot; plays its left ear in your left channel and its right ear in your right (use headphones). Only the curve's shape is applied; Volume sets the level. It follows the curve as it changes."><button id="noiseBtn" class="${NZ && NZ.on ? 'on' : ''}" aria-pressed="${!!(NZ && NZ.on)}">${NZ && NZ.on ? '■ Stop' : '▶ Play'}</button><select id="noiseSrc" aria-label="What to play">${NZ ? noiseSrcHtml() : ''}</select><label class="row" title="Room reverb: play through the room's own impulse response (every reflection at its own time, each ear's own arrival times, the left speakers playing the left channel, and the reverberant tail), not just the curve's tone. A curve with no room (a cabinet, the stack) plays through the system's full response, its timing included. It takes a moment to work out (the GPU does the room); the curve's plain filter plays until then."><input type="checkbox" id="noiseAcc" ${NZ && NZ.acc ? 'checked' : ''}>Room</label><span class="note" id="noiseStat">${NZ && NZ.stat ? NZ.stat : ''}</span><select id="noiseSel" aria-label="Curve it plays through"></select><span class="sl noisesl"><span class="rw"><input type="range" id="noiseVol" min="-48" max="${NZ && NZ.mode !== 'noise' ? 12 : 0}" step="1" value="${NZ ? (NZ.mode !== 'noise' ? NZ.lvol : NZ.vol) : -18}" aria-label="Volume (dB)"></span></span>${NZ ? noiseOutHtml() : ''}</span>`);
    const dspTabs = ['spl', 'exc', 'gd', 'step', 'decay', 'vel'];
    if (tab === 'spl') { const [lo, hi] = dbLimits(); parts.push(`<span class="row dbrng" title="The SPL graph's bottom and top, anywhere from 60 to 150 dB. They stay put, so the graph doesn't jump while the ears' live curves move."><span>Range</span><span class="sl dbsl"><span class="rw dual"><span class="fill"></span><input type="range" id="dbLo" min="60" max="150" step="1" value="${lo}" aria-label="Graph bottom (dB)"><input type="range" id="dbHi" min="60" max="150" step="1" value="${hi}" aria-label="Graph top (dB)"></span></span><span id="dbV">${lo}–${hi} dB</span></span>`); }
    parts.push(`<select id="fRangeSel" aria-label="Frequency range"><option value="20,500">20–500 Hz</option><option value="20,1000">20–1k Hz</option><option value="20,20000">20–20k Hz</option></select>`);
    const lower = [];   // DSP bar and target live at the top of the scrolling part of the panel
    {   // the Mic and DSP panels: stacked or side by side, either first (dragged into place by their names)
      const mic = (R || proj.cabs.length > 1) && tab === 'spl' ? micBarHtml() : '', dsp = R && dspTabs.includes(tab) ? dspBarHtml() : '';
      if (mic && dsp) { const bp = UI.bars || {}; lower.push(`<div class="barpair ${bp.dir === 'row' ? 'beside' : ''}">${(bp.first === 'dsp' ? [dsp, mic] : [mic, dsp]).join('')}</div>`); }
      else { if (mic) lower.push(mic); if (dsp) lower.push(dsp); }
    }
    lower.push(posBarHtml());
    if (R && tab === 'vel' && R.ports.some(Boolean)) {
      const seen = new Set(), rows = [];
      R.ports.forEach((p) => {
        if (!p || seen.has(p.pid)) return; seen.add(p.pid);
        const e = edgeOf(p.pid), nm = nameOf(p.pid);
        rows.push(`<label class="row" title="How the ends of path ${esc(nm)} are finished. Rounded or flared ends let the air turn without tearing off the edge, so the port takes more speed before it chuffs.">Path ${esc(nm)} ${p.port ? 'port' : 'mouth'} ends
          <select data-edge="${p.pid}">${Object.entries(EDGES).map(([k, E]) => `<option value="${k}" ${k === e ? 'selected' : ''} title="${E.tip}">${E.name}</option>`).join('')}</select>
          <span class="note">${p.port ? 'narrowest' : 'mouth'} ${fmtL(p.hMm)} × ${fmtL(design.W)}</span></label>`);
      });
      lower.push(`<div class="tunebar"><span class="tunettl">Port edges</span>${rows.join('')}
        <span class="note" title="A port can take more air speed the higher the frequency it works at and the bigger its narrow dimension, because the air travels less far per cycle compared with the port's size (Strouhal number). Calibrated to Young's 10 m/s for a straight square-cut port (a 50 mm slot at 40 Hz); rounded ends give the common 17 m/s there, a proper flare about 10 dB more than straight (Bezzola et al. found 10–16 dB). It marks where noise starts, roughly; it is not a flow simulation.">Each dashed line is that port's own noise limit: it rises with frequency and slot size. Hover for how it's worked out.</span></div>`);
    }
    if (tab === 'spl') {
      const T = design.target, run = !!tuneJob;
      lower.push(`<div class="tunebar"><span class="tunettl">Target</span>
        <button id="tgCur" ${run ? 'disabled' : ''} title="Put handles on the current response, then drag them">From current</button>
        <button id="tgFlat" ${run ? 'disabled' : ''}>Flat</button>
        ${T ? `<button id="tgClear" ${run ? 'disabled' : ''}>Clear</button>
        <label class="row"><input type="checkbox" id="tgKeep" ${T.keepSize !== false ? 'checked' : ''} ${run ? 'disabled' : ''}> keep outside size</label>
        <label class="row"><input type="checkbox" id="tgLevel" ${T.level ? 'checked' : ''} ${run ? 'disabled' : ''}> match level too</label>
        ${run ? '<button id="tgStop">Stop</button>' : '<button id="tgRun" class="primary" title="Redesign the cabinet to follow the target">Auto-tune re-design</button>'}` : '<span class="note">Drag the orange handles like EQ points; double-click to add or remove one.</span>'}
        <span id="tuneStatus" class="note">${T && R ? `Target miss now ${targetError(R.f, R.splRaw).toFixed(2)} dB RMS` : ''}</span></div>`);
    }
    el.innerHTML = parts.join('');
    el.querySelectorAll('[data-lg]').forEach((cb) => { cb.onchange = () => {
      const k = tab + ':' + cb.dataset.lg; UI.hideLg = UI.hideLg || {};
      if (cb.checked) delete UI.hideLg[k]; else UI.hideLg[k] = true;
      saveUI(); cb.closest('.lgk').classList.toggle('off', !cb.checked); drawChart();
    }; });
    const shown = npcSel() ? [npcBarHtml()] : panSel() ? [panelPropsHtml(), posBarHtml()] : lower;
    if (!roomHold) { $('legend2').innerHTML = shown.join(''); $('legend2').hidden = !shown.length; }   // a room slider in the hand: leave the bar as it is
    if ($('tgCur')) $('tgCur').onclick = () => { commit(); targetFromCurrent(); drawChart(); refreshLegend(); };
    if ($('tgFlat')) $('tgFlat').onclick = () => { commit(); targetFlat(); drawChart(); refreshLegend(); };
    if ($('tgClear')) $('tgClear').onclick = () => { commit(); design.target = null; drawChart(); refreshLegend(); };
    if ($('tgKeep')) $('tgKeep').onchange = (e) => { design.target.keepSize = e.target.checked; };
    if ($('tgLevel')) $('tgLevel').onchange = (e) => { design.target.level = e.target.checked; refreshLegend(); };
    if ($('tgRun')) $('tgRun').onclick = () => autoTune();
    if ($('tgStop')) $('tgStop').onclick = () => { if (tuneJob) tuneJob.stop = true; };
    bindMicBar();
    bindPosBar();
    bindPanelProps();
    bindNpcBar(npcSel() || (danceOn() ? micNpc() : null));
    document.querySelectorAll('#legend2 select[data-edge]').forEach((s) => { s.onchange = () => {
      const p = design.paths.find((q) => q.id === +s.dataset.edge); if (!p) return;
      commit(); p.edge = s.value; changed();
    }; });
    const pr = $('pwrRange');
    if (pr) {
      const setW = (W, fromSlider) => {
        design.power = +clamp(W, 1, 10000).toPrecision(3); clearTimeout(saveTimer); saveTimer = setTimeout(() => { LS.set('shl.design', JSON.stringify(design)); saveProject(); }, 400);
        $('pwrNum').value = +pw().toPrecision(3); if (!fromSlider) pr.value = Math.log10(pw()).toFixed(3);
        if ($('pwrStat')) $('pwrStat').innerHTML = tab === 'vel' ? portStatus() : powerStatus(); const b = document.querySelector('.pwrstat b'); if (b) b.textContent = (cabName() ? cabName() + ' · ' : '') + 'Power ' + fmtW(pw()); drawChart();
        if (!fromSlider && proj.cabs.length > 1 && proj.stack) refreshLegend();   // the stack's legend names each cabinet's power
      };
      pr.onchange = () => { if (proj.cabs.length > 1 && proj.stack) refreshLegend(); };
      pr.oninput = () => setW(+Math.pow(10, +pr.value).toPrecision(2), true);
      $('pwrRef').onchange = (e) => { pwrRef = e.target.value === 're' ? 're' : 'nom'; LS.set('shl.pwrRef', pwrRef); simulate(); };   // re-solve: the thermal limit uses the same watts
      $('pwrNum').onchange = (e) => { const v = parseFloat(String(e.target.value).replace(/k/i, 'e3')); if (v > 0) setW(v, false); };
    }
    bindDspBar();
    if ($('decayMs')) {   // the decay plot's range: re-slice the impulse response already worked out
      let raf = 0; const r = $('decayMs'), t = $('decayMs_t');
      const apply = (v, save) => {
        UI.decayMs = Math.max(20, Math.min(1000, Math.round(+v) || 120)); r.value = UI.decayMs; t.value = UI.decayMs; if (save) saveUI();
        if (raf) return; raf = requestAnimationFrame(() => { raf = 0; if (T && T.ir) { T.csd = computeCSD(T.decayIr || T.ir, T.fs, decayMs()); drawChart(); } });
      };
      r.oninput = () => apply(r.value, false); r.onchange = () => apply(r.value, true); t.onchange = () => apply(parseFloat(t.value), true);
    }
    if ($('smoothSel')) $('smoothSel').onchange = (e) => { UI.smooth = +e.target.value || 0; saveUI(); drawChart(); refreshLegend(); };
    if ($('measBtn')) $('measBtn').onclick = measDialog;
    if ($('dbLo') && $('dbHi')) {   // the graph's bottom and top: two handles, at least 5 dB apart
      const A = $('dbLo'), B = $('dbHi'), fill = A.parentElement.querySelector('.fill');
      const paint = () => { const pc = (v) => (v - 60) / 90 * 100; fill.style.left = pc(+A.value) + '%'; fill.style.width = Math.max(0, pc(+B.value) - pc(+A.value)) + '%'; $('dbV').textContent = `${A.value}–${B.value} dB`; };
      A.oninput = () => { if (+A.value > +B.value - 5) A.value = +B.value - 5; UI.dbLo = +A.value; paint(); drawChart(); };
      B.oninput = () => { if (+B.value < +A.value + 5) B.value = +A.value + 5; UI.dbHi = +B.value; paint(); drawChart(); };
      A.onchange = B.onchange = () => saveUI();
      paint();
    }
    const fr = $('fRangeSel'); fr.value = fRange().join(','); fr.onchange = () => { design.fRange = fr.value.split(',').map(Number); drawChart(); scheduleTransient(); };   // the Step and Decay tabs reach as far up as this
    $('pinBtn').onclick = () => { if (!R) return; pins.push({ name: `${design.name} #${pins.length + 1}`, f: R.f, spl: R.spl.slice(), ze: R.ze.slice(), x: R.x.slice(), gd: R.gd.slice(), max: R.maxSpl.slice() }); if (pins.length > 5) pins.shift(); drawChart(); refreshLegend(); };
    if ($('clrPins')) $('clrPins').onclick = () => { pins = []; ghost = null; drawChart(); refreshLegend(); widthNote(); };
    bindNoise();
  }

  // ---------------------------------------------------------------- pink noise through the SPL graph
  // Pink noise (equal energy per octave) shaped by one of the SPL graph's curves, played through the sound card: a
  // flat response sounds like plain pink noise. Each loop is one period of noise built in the frequency domain (random
  // phases, magnitude = pink x the curve), so it repeats with no seam. Only the curve's shape is heard: the level is
  // set by the Volume slider, not the curve's dB SPL. It follows the curve as it changes (crossfading).
  var NZ = { ctx: null, src: null, g: null, on: false, sig: '', label: LS.get('shl.noiseCurve') || '', vol: +(LS.get('shl.noiseVol') || -18), lvol: +(LS.get('shl.liveVol') || 0), mode: LS.get('shl.noiseSrc') || 'noise', acc: LS.get('shl.noiseAcc') !== '0', out: LS.get('shl.noiseOut') || '', t: 0, busy: false };   // mode: 'noise', 'tab' or 'dev:<input id>'
  function fftIn(re, im) {   // in-place radix-2 complex FFT (inverse when called on the conjugate)
    const n = re.length;
    for (let i = 1, j = 0; i < n; i++) { let b = n >> 1; for (; j & b; b >>= 1) j ^= b; j ^= b; if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; } }
    for (let len = 2; len <= n; len <<= 1) {
      const a = -2 * Math.PI / len, wr = Math.cos(a), wi = Math.sin(a), h = len >> 1;
      for (let i = 0; i < n; i += len) { let cr = 1, ci = 0; for (let k = 0; k < h; k++) { const p = i + k, q = p + h, tr = re[q] * cr - im[q] * ci, ti = re[q] * ci + im[q] * cr; re[q] = re[p] - tr; im[q] = im[p] - ti; re[p] += tr; im[p] += ti; const t = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = t; } }
    }
  }
  /** what the noise can play: every SPL curve on its own (both channels alike), and each NPC's two ears as a stereo
   *  pair (left ear in the left channel, right ear in the right): [{ label, L, R }] */
  function noiseChoices() {
    const all = (chartCfg && tab === 'spl' && (chartCfg.all || chartCfg.series)) || [];
    const ok = all.filter((q) => q.x && q.y && q.y.length > 4 && q.label && !/^Target|^Unfiltered|^Live (in|out)/.test(q.label));
    const out = [];
    ok.forEach((q) => {
      const m = /^(.*) · left ear(.*)$/.exec(q.label), r = m && ok.find((p) => p.label === `${m[1]} · right ear${m[2]}`);
      if (r) out.push({ label: `${m[1]} · both ears${m[2].replace(/\)$/, ', stereo)') || ' (stereo)'}`, L: q, R: r });
    });
    return ok.map((q) => ({ label: q.label, L: q, R: q })).concat(out);
  }
  /** the one to play: the chosen one, else the stack sum, else the mic, else the first */
  function noiseCurve() {
    const ok = noiseChoices();
    return ok.find((q) => q.label === NZ.label) || ok.find((q) => /^Stack/.test(q.label)) || ok.find((q) => /^Mic|ear/.test(q.label)) || ok[0] || null;
  }
  /** one loop of pink noise through choice q (its L and R curves, x: Hz, y: dB) at sample rate fs: about 2.7 s, the
   *  louder channel's rms at -18 dBFS. Both channels share the noise (the same random phases), so a pair differs only
   *  by its two curves, as the same sound reaching two ears. */
  function noiseBuffer(q, fs) {
    const N = 1 << 17, top = Math.max(...[q.L, q.R].flatMap((c) => c.y.filter(isFinite)));
    const interp = (c) => { const X = c.x, Y = c.y, lx = X.map(Math.log); return (f) => { const l = Math.log(f); if (l <= lx[0]) return Y[0]; if (l >= lx[lx.length - 1]) return Y[Y.length - 1]; let a = 0, b = lx.length - 1; while (b - a > 1) { const m = (a + b) >> 1; if (lx[m] > l) b = m; else a = m; } const t = (l - lx[a]) / (lx[b] - lx[a]); return Y[a] + t * (Y[b] - Y[a]); }; };
    const aL = interp(q.L), aR = q.R === q.L ? aL : interp(q.R), mag = (at, f, w) => { const v0 = at(f), v = isFinite(v0) ? v0 : -200; return w * Math.pow(10, (Math.max(v, top - 80) - top) / 20) / Math.sqrt(f); };
    // both channels in one complex FFT: Z = L + i R (each Hermitian, sharing the random phases), conjugated so the
    // forward transform gives the inverse; then the real part is L and minus the imaginary part is R
    const re = new Float64Array(N), im = new Float64Array(N);
    for (let k = 1; k < N / 2; k++) {
      const f = k * fs / N; if (f < 10 || f > 20000) continue;
      const w = (f < 15 ? (f - 10) / 5 : 1) * (f > 18000 ? (20000 - f) / 2000 : 1);   // fade out below 15 Hz and above 18 kHz
      const ph = 2 * Math.PI * Math.random(), c = Math.cos(ph), s = Math.sin(ph), mL = mag(aL, f, w), mR = aR === aL ? mL : mag(aR, f, w);
      // L[k] = mL e^{i ph}, R[k] = mR e^{i ph}; Z[k] = L[k] + i R[k], Z[N-k] = conj(L[k]) + i conj(R[k]); store conj(Z)
      re[k] = mL * c - mR * s; im[k] = -(mL * s + mR * c);
      re[N - k] = mL * c + mR * s; im[N - k] = -(-mL * s + mR * c);
    }
    fftIn(re, im);
    const xs = aR === aL ? [re] : [re, im.map((v) => -v)];
    const rms = Math.max(...xs.map((x) => { let s = 0; for (let k = 0; k < N; k++) s += x[k] * x[k]; return Math.sqrt(s / N); }));
    let g = Math.pow(10, -18 / 20) / (rms || 1), pk = 0; xs.forEach((x) => { for (let k = 0; k < N; k++) pk = Math.max(pk, Math.abs(x[k] * g)); });
    if (pk > 0.98) g *= 0.98 / pk;   // never clip
    const buf = NZ.ctx.createBuffer(2, N, fs);
    [0, 1].forEach((ch) => { const x = xs[Math.min(ch, xs.length - 1)], D = buf.getChannelData(ch); for (let k = 0; k < N; k++) D[k] = x[k] * g; });
    return buf;
  }
  /** equal-power fades (sin / cos): two unrelated noises crossfaded this way keep a steady level, no dip midway */
  const NZ_UP = Float32Array.from({ length: 64 }, (_, i) => Math.sin(i / 63 * Math.PI / 2)), NZ_DN = Float32Array.from({ length: 64 }, (_, i) => Math.cos(i / 63 * Math.PI / 2));
  const NZ_X = 0.26;   // each crossfade lasts as long as the gap between rebuilds, so a moving curve morphs continuously
  function noisePlay(q) {
    const c = NZ.ctx, src = c.createBufferSource(), g = c.createGain(), t = c.currentTime + 0.01;
    src.buffer = noiseBuffer(q, c.sampleRate); src.loop = true; src.connect(g); g.connect(NZ.g);
    g.gain.setValueAtTime(0, c.currentTime); g.gain.setValueCurveAtTime(NZ_UP, t, NZ_X); src.start(c.currentTime);
    if (NZ.src) { const o = NZ.src; o.g.gain.cancelScheduledValues(c.currentTime); o.g.gain.setValueAtTime(1, c.currentTime); o.g.gain.setValueCurveAtTime(NZ_DN, t, NZ_X); o.s.stop(t + NZ_X + 0.02); }   // crossfade from the last loop
    NZ.src = { s: src, g };
  }
  const curveSig = (c) => c.y.length + ':' + c.y.reduce((a, v, i) => a + (isFinite(v) ? v * ((i % 7) + 1) : 0), 0).toFixed(2);
  const noiseSig = (q) => q.label + ':' + curveSig(q.L) + (q.R !== q.L ? '|' + curveSig(q.R) : '');
  // ---- live audio through the same curves: a browser tab's sound (screen-share a tab with its audio), or any audio
  // input (a virtual cable such as VB-Audio's, carrying everything the computer plays). Each curve becomes a
  // minimum-phase filter (no added delay), 8192 taps, levelled so pink-ish music keeps its loudness; two convolvers take
  // turns, crossfading at equal power as the curve changes (as the noise does).
  const LIVE_M = 1 << 15, LIVE_T = 8192;
  /** the minimum-phase impulse response of one curve c at sample rate fs, its gain set by norm (or worked out: the
   *  pink-weighted mean power over 20 Hz to 20 kHz at 1); returns { h, norm } */
  function liveIR(c, fs, top, norm) {
    const M = LIVE_M, X = c.x, Y = c.y, lx = X.map(Math.log);
    const at = (f) => { const l = Math.log(f); if (l <= lx[0]) return Y[0]; if (l >= lx[lx.length - 1]) return Y[Y.length - 1]; let a = 0, b = lx.length - 1; while (b - a > 1) { const m = (a + b) >> 1; if (lx[m] > l) b = m; else a = m; } const t = (l - lx[a]) / (lx[b] - lx[a]); return Y[a] + t * (Y[b] - Y[a]); };
    const H = new Float64Array(M / 2 + 1);
    for (let k = 0; k <= M / 2; k++) { const f = Math.max(1, k * fs / M), v0 = at(f), v = isFinite(v0) ? v0 : -200, w = f < 10 ? 1e-4 : f < 15 ? Math.max(1e-4, (f - 10) / 5) : 1; H[k] = Math.max(1e-4, w * Math.pow(10, (Math.max(v, top - 80) - top) / 20)); }
    if (!norm) { let s = 0, n = 0; for (let k = 1; k <= M / 2; k++) { const f = k * fs / M; if (f < 20 || f > 20000) continue; s += H[k] * H[k] / f; n += 1 / f; } norm = Math.sqrt(s / n) || 1; }
    const re = new Float64Array(M), im = new Float64Array(M);
    for (let k = 0; k <= M / 2; k++) { re[k] = Math.log(H[k] / norm); if (k > 0 && k < M / 2) re[M - k] = re[k]; }
    fftIn(re, im);   // the real cepstrum (x M: the log spectrum is real and even, so forward = M x inverse)
    for (let n = 0; n < M; n++) { re[n] = (n === 0 || n === M / 2 ? re[n] : n < M / 2 ? 2 * re[n] : 0) / M; im[n] = 0; }   // folded: the minimum-phase cepstrum
    fftIn(re, im);   // its spectrum's log: exp of it is the minimum-phase response
    for (let k = 0; k < M; k++) { const e = Math.exp(re[k]), p = im[k]; re[k] = e * Math.cos(p); im[k] = -e * Math.sin(p); }   // conjugated, so the forward FFT gives the inverse
    fftIn(re, im);
    const h = new Float32Array(LIVE_T), F = 1024; for (let n = 0; n < LIVE_T; n++) h[n] = re[n] / M * (n < LIVE_T - F ? 1 : 0.5 + 0.5 * Math.cos(Math.PI * (n - LIVE_T + F) / F));   // the tail faded out
    return { h, norm };
  }
  /** the convolver buffer for choice q (an NPC pair: left and right ears, levelled together) */
  function liveBuffer(q, fs) {
    const top = Math.max(...[q.L, q.R].flatMap((c) => c.y.filter(isFinite)));
    const a = liveIR(q.L, fs, top), b = q.R === q.L ? a : liveIR(q.R, fs, top, a.norm);
    NZ.ref = top + 20 * Math.log10(a.norm);   // the curve's pink-weighted mean level (where pink noise at -18 dBFS lands, for the live spectra)
    const buf = NZ.ctx.createBuffer(2, LIVE_T, fs); buf.getChannelData(0).set(a.h); buf.getChannelData(1).set(b.h); return buf;
  }
  /** start a live source: 'tab' (the browser asks which tab, with its audio) or an input device id */
  async function liveStart(q) {
    const md = navigator.mediaDevices; if (!md) throw new Error('This page has no access to audio devices (open the app from GitHub Pages or locally, in Chrome or Edge).');
    let st;
    if (NZ.mode === 'tab') {
      st = await md.getDisplayMedia({ video: true, audio: { suppressLocalAudioPlayback: true, echoCancellation: false, noiseSuppression: false, autoGainControl: false }, preferCurrentTab: false, selfBrowserSurface: 'exclude', systemAudio: 'exclude', surfaceSwitching: 'include' });
      st.getVideoTracks().forEach((t) => t.stop());
      if (!st.getAudioTracks().length) throw new Error('No sound came with that share: pick a tab and tick "Share tab audio".');
    } else st = await md.getUserMedia({ audio: { deviceId: { exact: NZ.mode.slice(4) }, echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 2 } });
    convStart(q, NZ.ctx.createMediaStreamSource(st), st);
  }
  /** source -> two convolvers taking turns -> Volume; analysers on the way in and out. It starts on the curve's own
   *  filter (instant) and, with Room reverb on, crossfades to the room's impulse response once that is worked out. */
  function convStart(q, src, st) {
    const c = NZ.ctx; NZ.stream = st || null; NZ.in = src;
    NZ.cv = [0, 1].map(() => { const v = c.createConvolver(), g = c.createGain(); v.normalize = false; v.channelCount = 2; v.channelCountMode = 'explicit';   /* a mono input feeds both sides */ NZ.in.connect(v); v.connect(g); g.connect(NZ.g); g.gain.value = 0; return { v, g }; });
    const mkAn = () => { const a = c.createAnalyser(); a.fftSize = 16384; a.smoothingTimeConstant = 0.8; a.minDecibels = -160; a.maxDecibels = 0; return a; };
    NZ.anIn = mkAn(); NZ.in.connect(NZ.anIn); NZ.anOut = mkAn(); NZ.cv.forEach((o) => o.g.connect(NZ.anOut));   // what comes in, and what comes out of the filters (before Volume)
    clearInterval(NZ.rta); NZ.lg = false; NZ.rta = setInterval(() => { if (NZ.on && NZ.anIn && tab === 'spl') { drawChart(); if (!NZ.lg) { NZ.lg = true; refreshLegend(); } } }, 100);   // the legend once, when the live curves first appear
    NZ.ci = 0; NZ.cv[0].v.buffer = liveBuffer(q, c.sampleRate); NZ.cv[0].g.gain.setValueCurveAtTime(NZ_UP, c.currentTime + 0.01, 0.1);
    if (st) st.getAudioTracks().forEach((t) => { t.onended = () => { if (NZ.stream === st) { noiseStop(); drawChart(); refreshLegend(); flash('Live input ended.'); } }; });
    NZ.sig = noiseSig(q); NZ.t = performance.now(); NZ.token = (NZ.token || 0) + 1; auralKick(q);
  }
  /** swap in a new filter (a curve's, or the room's impulse response): the idle convolver takes it, then an equal-power crossfade */
  function convSet(buf) {
    const c = NZ.ctx, k = 1 - NZ.ci, a = NZ.cv[NZ.ci], b = NZ.cv[k], t = c.currentTime + 0.01;
    b.v.buffer = buf;
    b.g.gain.cancelScheduledValues(c.currentTime); b.g.gain.setValueAtTime(0, c.currentTime); b.g.gain.setValueCurveAtTime(NZ_UP, t, NZ_X);
    a.g.gain.cancelScheduledValues(c.currentTime); a.g.gain.setValueAtTime(1, c.currentTime); a.g.gain.setValueCurveAtTime(NZ_DN, t, NZ_X);
    NZ.ci = k;
  }
  /** the curve's pink-weighted mean level (dB): where the live spectra are placed */
  function curveRef(q) {
    const c = q.L, X = c.x, Y = c.y; let s = 0, n = 0;
    for (let i = 1; i < X.length; i++) { const f = X[i]; if (f < 20 || f > 20000 || !isFinite(Y[i])) continue; const w = Math.log(X[i] / X[i - 1]); s += Math.pow(10, Y[i] / 10) * w; n += w; }
    return n ? 10 * Math.log10(s / n) : 0;
  }
  const nzStat = (t) => { NZ.stat = t; const e = $('noiseStat'); if (e) e.textContent = t; };
  /** with Room reverb on and a curve that has a room or a system behind it: work out its impulse response (in the
   *  background, one job at a time; a newer curve waits its turn) and crossfade to it */
  function auralKick(q) {
    if (!NZ.acc || !NZ.cv || !auralTarget(q)) { nzStat(''); return false; }
    if (NZ.aJob) { NZ.aMore = true; return true; }
    NZ.aJob = true; NZ.aMore = false; const tok = NZ.token, live = () => NZ.on && NZ.cv && NZ.token === tok, t0 = performance.now();
    if (!NZ.aDone) nzStat('room…');
    auralBuffer(q, NZ.ctx, live).then((r) => {
      NZ.aJob = false;
      if (r && live()) { convSet(r.buf); NZ.ref = curveRef(q); NZ.aDone = true; NZ.aMs = performance.now() - t0; nzStat(r.t.kind === 'room' ? 'room' : 'system'); }
      else if (live() && !r) nzStat(gpuWanted() ? '' : 'room needs GPU');
      if (NZ.aMore && live()) { NZ.aMore = false; const q2 = noiseCurve(); if (q2) auralKick(q2); }
    }).catch((e) => { NZ.aJob = false; console.warn('room playback', e); nzStat('room failed'); });
    return true;
  }
  function liveUpdate(q) {
    const c = NZ.ctx, k = 1 - NZ.ci, a = NZ.cv[NZ.ci], b = NZ.cv[k], t = c.currentTime + 0.01;
    b.v.buffer = liveBuffer(q, c.sampleRate);
    b.g.gain.cancelScheduledValues(c.currentTime); b.g.gain.setValueAtTime(0, c.currentTime); b.g.gain.setValueCurveAtTime(NZ_UP, t, NZ_X);
    a.g.gain.cancelScheduledValues(c.currentTime); a.g.gain.setValueAtTime(1, c.currentTime); a.g.gain.setValueCurveAtTime(NZ_DN, t, NZ_X);
    NZ.ci = k;
  }
  const liveMode = () => NZ.mode !== 'noise';
  const nzVol = () => (liveMode() ? NZ.lvol : NZ.vol);
  // ---- the room's own impulse response, for playback that sounds like being there: every path at its own time (the
  // direct sound, each reflection up to the Bounces setting, at each ear for an NPC), each copy of a cabinet fed its own
  // side of the music (true stereo: the left speakers play the left channel), then a diffuse tail: the scattered energy
  // and the decay carried on past the last bounce, octave by octave, at the rate the paths themselves decay.
  const AUR = { solves: new Map(), ty: 0 };
  /** let the page breathe between chunks of work: a message-channel tick (a background tab doesn't hold it back the way it holds timers) */
  const AUR_MC = new MessageChannel(), AUR_Q = []; AUR_MC.port1.onmessage = () => { const r = AUR_Q.shift(); if (r) r(); };
  const aurYield = () => new Promise((r) => { AUR_Q.push(() => { AUR.ty = performance.now(); r(); }); AUR_MC.port2.postMessage(0); });
  const AUR_N = 1 << 16;
  /** what a curve stands for: { kind: 'free' | 'room', cabs: [cabinet designs], pts: [mic points] } or null */
  function auralTarget(q) {
    if (!q || q.L !== q.R && !/both ears/.test(q.label)) return null;
    const lab = q.label, vis = proj.cabs.map((d, i) => (i === proj.active ? design : d)).filter((d) => d && !d.hidden);
    const ears = (who, side) => { const pts = micPts(); if (!pts || !pts.ears) return null; const g = pts.ears.find((e) => e.who === who && e.side === side); if (!g) return null; const n = proj.npcs[who] || {}, c = npcClip(n), k = c ? Math.floor(npcFrameOf(c) / npcStep(c)) % g.idx.length : 0; return pts[g.idx[k]]; };
    const npcOf = (name) => (proj.npcs || []).findIndex((n) => (n.name || 'NPC Mic') === name);
    let m;
    if (/^Stack/.test(lab)) return { kind: 'free', cabs: vis };
    if ((m = /^(.*) · (left|right) ear \(now\)$/.exec(lab))) { const w = npcOf(m[1]), p = w >= 0 && ears(w, m[2] === 'left' ? 'L' : 'R'); return p ? { kind: 'room', cabs: vis, pts: [p] } : null; }
    if ((m = /^(.*) · both ears/.exec(lab))) { const w = npcOf(m[1]), a = w >= 0 && ears(w, 'L'), b = w >= 0 && ears(w, 'R'); return a && b ? { kind: 'room', cabs: vis, pts: [a, b] } : null; }
    if (/^Mic \(/.test(lab)) return micOn() ? { kind: 'room', cabs: vis, pts: [null] } : null;
    const one = vis.find((d) => lab.startsWith((d.name || '') + ' (')) || (lab === 'This design' ? design : null);
    return one ? { kind: 'free', cabs: [one] } : null;
  }
  /** a cabinet solved on the playback grid (cached per cabinet state): its amp and DSP applied, each radiator's 1 m
   *  pressure (p1, for the room) and the free-field 1 m pressure, as Float64Array re/im pairs */
  async function auralSolve(d, fl, live) {
    const key = JSON.stringify(d) + pwrRef + ':' + fl.length + ':' + fl[0];
    const hit = AUR.solves.get(key); if (hit) { hit.t = performance.now(); return hit; }
    const c = cabSetup(d); if (!c) return null;
    const nF = fl.length, nR = c.P2.radiators.length, p1 = Array.from({ length: nR }, () => new Float64Array(2 * nF)), ff = new Float64Array(2 * nF), cp = copiesOf(d);
    const gd = Float64Array.from(fl, (f) => HC.abs(HC.dspH(c.dsp, f))), gmax = Math.max(...gd);   // where its own DSP has it 100 dB down or more, it adds nothing: not solved
    for (let j = 0; j < nF; j++) {
      if (j % 400 === 0 && performance.now() - AUR.ty > 25) { await aurYield(); if (!live()) return null; }
      if (gd[j] < gmax * 1e-5) continue;
      const f = fl[j], s = solveCab(c.P2, f, d), g = HC.scl(HC.dspH(c.dsp, f), c.k);
      s.rad.forEach((r, i) => { if (r.p1) { const v = HC.mul(r.p1, g); p1[i][2 * j] = v.r; p1[i][2 * j + 1] = v.i; } });
      const v = HC.mul(HC.scl(s.pff, cp), g); ff[2 * j] = v.r; ff[2 * j + 1] = v.i;
    }
    const hg = c.geo ? c.geo.map((g) => (g && g.hz ? Float64Array.from(fl, (f) => hornGain(g.hz, f, true)) : null)) : [];   // a horn's forward gain (its pattern is in the GPU's sum)
    const out = { c, p1, ff, hg, t: performance.now() };
    AUR.solves.set(key, out); if (AUR.solves.size > 6) { const old = [...AUR.solves.entries()].sort((a, b) => a[1].t - b[1].t)[0][0]; AUR.solves.delete(old); }
    return out;
  }
  /** one copy of a cabinet's radiators on its own (for true stereo) */
  function geoCopy(geo, k) {
    const o = geo.map((g) => (g ? Object.assign({}, g, g.cp ? { cp: [g.cp[k]], cn: [g.cn[k]], cva: g.cva ? [g.cva[k]] : undefined } : {}) : null));
    o.free = geo.free; o.copies = [geo.copies[k]]; o.zc = geo.zc; return o;
  }
  /** the four true-stereo responses (inL->outL, inL->outR, inR->outL, inR->outR) of target t on grid fl, as complex
   *  spectra, and the scattered energy of each: null if this can't be worked out (no GPU for a room) */
  async function auralSpectra(t, fl, live) {
    const nF = fl.length, H = [0, 1, 2, 3].map(() => new Float64Array(2 * nF)), E = [0, 1, 2, 3].map(() => new Float64Array(nF)), H0 = t.kind === 'room' ? [0, 1, 2, 3].map(() => new Float64Array(2 * nF)) : null;
    let pass0 = false; const add = (ch, j, r, i, e, w) => { if (pass0) { H0[ch][2 * j] += r * w; H0[ch][2 * j + 1] += i * w; return; } H[ch][2 * j] += r * w; H[ch][2 * j + 1] += i * w; E[ch][j] += (e || 0) * w * w; };
    for (const d of t.cabs) {
      const S = await auralSolve(d, fl, live); if (!S || !live()) return null;
      if (t.kind === 'free') { for (let j = 0; j < nF; j++) { add(0, j, S.ff[2 * j], S.ff[2 * j + 1], 0, 1); add(3, j, S.ff[2 * j], S.ff[2 * j + 1], 0, 1); } continue; }
      const geo = S.c.geo; if (!geo || !room || !gpuWanted()) return null;
      const zs = geo.copies.map((z) => z + (geo.zc || 0)), zm = zs.reduce((a, b) => a + b, 0) / zs.length;
      for (let k = 0; k < zs.length; k++) {
        const side = zs.length < 2 || Math.abs(zs[k] - zm) < 1 ? 'C' : zs[k] < zm ? 'L' : 'R';   // the left side wall is at -z: copies toward it play the left channel
        for (const ns of [false, true]) {   // as it is, then every path kept specular (for the tail)
        const g1 = geoCopy(geo, k), pts = t.pts; if (ns) g1.noScat = true; pass0 = ns;
        const st = await new Promise((res) => { const r = gpuRoom(g1, fl, () => res('done'), pts); if (r !== 'pending') res(r); });
        if (st === 'cpu' || !live()) return null;
        const Lc = TCACHE.get(tKey(g1)) || [];
        pts.forEach((pt, oi) => {
          const pk = ptKey(pt), e = Lc.find((q) => q.pIndex.has(pk) && q.fIndex.get(fl[0]) === 0 && q.nF === nF); if (!e) return;
          const D = e.data, base = e.pIndex.get(pk) * e.nR * nF * 4, outs = pts.length === 1 ? [0, 1] : [oi];   // a single point (the mic, or one ear) feeds both outputs
          for (let j = 0; j < nF; j++) {
            let pr = 0, pi = 0, Ed = 0;
            for (let i = 0; i < S.p1.length; i++) {
              const a = S.p1[i], r = a[2 * j], im = a[2 * j + 1]; if (!r && !im) continue;
              if (!g1[i]) { pr += r; pi += im; continue; }
              const h = S.hg[i] ? S.hg[i][j] : 1, o = base + (i * nF + j) * 4, tr = D[o] * h, ti = D[o + 1] * h;
              pr += r * tr - im * ti; pi += r * ti + im * tr; Ed += (r * r + im * im) * D[o + 2] * h * h;
            }
            for (const o of outs) {
              if (side === 'L' || side === 'C') add(o, j, pr, pi, Ed, side === 'C' ? 0.5 : 1);           // inL -> out o: channels 0 (outL) and 1 (outR)
              if (side === 'R' || side === 'C') add(2 + o, j, pr, pi, Ed, side === 'C' ? 0.5 : 1);       // inR -> out o: channels 2 (outL) and 3 (outR)
            }
          }
        });
        TCACHE.delete(tKey(g1));   // one-off: don't let it push the simulation's own room out of the cache
        }
        pass0 = false;
      }
    }
    return { H, E, H0 };
  }
  /** octave bands for the tail (centre frequencies), and a power-complementary split of the grid between them */
  const AUR_BANDS = [31.5, 63, 125, 250, 500, 1000, 2000, 4000, 8000, 16000];
  function bandWeights(f) {   // the weight (power) of each band at f: raised-cosine in log2 f, summing to 1
    const x = Math.log2(Math.max(1, f) / 31.5), w = new Float64Array(AUR_BANDS.length);
    if (x <= 0) { w[0] = 1; return w; } if (x >= AUR_BANDS.length - 1) { w[AUR_BANDS.length - 1] = 1; return w; }
    const i = Math.floor(x), a = x - i; w[i] = Math.cos(a * Math.PI / 2) ** 2; w[i + 1] = Math.sin(a * Math.PI / 2) ** 2; return w;
  }
  let AUR_RNG = 12345; const aurRand = () => { AUR_RNG = (AUR_RNG * 1664525 + 1013904223) >>> 0; return AUR_RNG / 4294967296; };
  const gauss = () => { let u = 0; while (!u) u = aurRand(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * aurRand()); };
  /** the impulse responses at sample rate fs: each spectrum to time (the coherent paths), then a diffuse tail in each
   *  octave, from a second pass with every path kept specular (no scattering): the scattered sound is the energy the
   *  paths lost to scattering, at the times they lost it (so it decays only as the surfaces absorb it), scaled to the
   *  scattered energy the model gives; and past the last bounce, the all-specular decay carries on (its Schroeder fit,
   *  -5 to -20 dB) where the paths run out. The tail is noise, its two ears partly alike (a diffuse field's coherence). */
  function auralIRs(S, fl, fs, stereoEars, roomTail) {
    const N = AUR_N, nF = fl.length, df = fs / N, out = [], PRE = 0.1;   // PRE: a lead-in (s) so paths shorter than the time-zero distance don't wrap round; trimmed off afterwards
    const NB = AUR_BANDS.length, BW = AUR_BANDS.map(() => new Float64Array(N / 2 + 1)); for (let k = 0; k <= N / 2; k++) { const w = bandWeights(k * df); for (let b = 0; b < NB; b++) BW[b][k] = w[b]; }   // each band's weight on every bin
    const fade = (f) => (f < 10 ? 0 : f < 15 ? (f - 10) / 5 : 1) * (f > 18000 ? 0.5 * (1 + Math.cos(Math.PI * (f - 18000) / 2000)) : 1);
    const toTime = (spec) => { const re = new Float64Array(N), im = new Float64Array(N); for (let k = 0; k < N / 2; k++) { re[k] = spec.re[k]; im[k] = -spec.im[k]; if (k > 0) { re[N - k] = spec.re[k]; im[N - k] = spec.im[k]; } } fftIn(re, im); for (let n = 0; n < N; n++) re[n] /= N; return re; };
    const gridSpec = (Hc) => { const re = new Float64Array(N / 2), im = new Float64Array(N / 2); for (let j = 0; j < nF; j++) { const k = Math.round(fl[j] / df); if (k > 0 && k < N / 2) { const f = fl[j], w = fade(f), ph = -2 * Math.PI * f * PRE, c = Math.cos(ph), sn = Math.sin(ph), a = Hc[2 * j] * w, b = Hc[2 * j + 1] * w; re[k] = a * c - b * sn; im[k] = a * sn + b * c; } } return { re, im }; };
    const bandOf = (spec, b) => { const o = { re: new Float64Array(N / 2), im: new Float64Array(N / 2) }; for (let k = 1; k < N / 2; k++) { const w = BW[b][k]; if (!w) continue; const a = Math.sqrt(w); o.re[k] = spec.re[k] * a; o.im[k] = spec.im[k] * a; } return toTime(o); };
    const smooth = (h, sec) => { const W = Math.max(8, Math.round(sec * fs)), e = new Float64Array(N); let acc = 0; for (let n = 0; n < N; n++) { acc += h[n] * h[n]; if (n >= W) acc -= h[n - W] * h[n - W]; e[Math.max(0, n - (W >> 1))] = acc / W; } return e; };   // centred running mean of the energy
    const frac = AUR_BANDS.map((_, b) => { let s = 0; for (let k = 1; k < N / 2; k++) s += BW[b][k] * fade(k * df) ** 2; return s / (N / 2); });   // the share of white noise's energy each band keeps
    const noiseBase = [];   // per input side and band: one noise, partly shared between the two ears (a diffuse field's coherence there)
    for (let ch = 0; ch < 4; ch++) {
      const spec = gridSpec(S.H[ch]); let any = false; for (let k = 0; k < N / 2; k++) if (spec.re[k] || spec.im[k]) { any = true; break; }
      if (!any) { out.push(new Float64Array(N)); continue; }
      const h = toTime(spec);
      if (!roomTail || !S.H0) { out.push(h); continue; }
      const spec0 = gridSpec(S.H0[ch]), tail = new Float64Array(N);
      for (let b = 0; b < NB; b++) {
        // this band: the paths as they are (some energy scattered off them), and the same paths all kept specular
        const hb = bandOf(spec, b), h0 = bandOf(spec0, b), es = smooth(hb, 0.03), e0 = smooth(h0, 0.03);
        let eD = 0; for (let j = 0; j < nF; j++) eD += 2 / N * S.E[ch][j] * (BW[b][Math.round(fl[j] / df)] || 0) * fade(fl[j]) ** 2;   // the scattered energy the model gives (Parseval: one-sided bins, x 2 / N)
        // the total's decay, fitted on the all-specular paths' Schroeder curve, -5 to -20 dB: it carries on past the last bounce
        const sch = new Float64Array(N); let s2 = 0; for (let n = N - 1; n >= 0; n--) { s2 += h0[n] * h0[n]; sch[n] = s2; }
        const tot = sch[0]; if (!(tot > 0)) continue;
        let a5 = -1, a20 = -1; for (let n = 0; n < N; n++) { const L = 10 * Math.log10(sch[n] / tot); if (a5 < 0 && L <= -5) a5 = n; if (a20 < 0 && L <= -20) { a20 = n; break; } }
        let line = null;
        if (a5 >= 0 && a20 > a5 + 4) {
          let sx = 0, sy = 0, sxx = 0, sxy = 0, c = 0; for (let n = a5; n <= a20; n++) { const y = 10 * Math.log10(sch[n] / tot); sx += n; sy += y; sxx += n * n; sxy += n * y; c++; }
          const slope = (c * sxy - sx * sy) / (c * sxx - sx * sx), kDec = slope / 10 * Math.LN10;   // energy ~ exp(kDec n)
          if (kDec < 0) { const e5 = sch[a5] * -kDec; line = (n) => e5 * Math.exp(kDec * (n - a5)); }   // Schroeder's level at a5 says how much remains: S = e / -k
        }
        // the tail's energy over time: what scattering moved off the paths (all-specular minus as-is), scaled to the
        // scattered energy the model gives, plus whatever the decay line has that the paths no longer do (past the last bounce)
        const dEnv = new Float64Array(N); let dSum = 0; for (let n = 0; n < N; n++) { dEnv[n] = Math.max(0, e0[n] - es[n]); dSum += dEnv[n]; }
        const dk = dSum > 0 && eD > 0 ? eD / dSum : 0;
        const side = ch < 2 ? 0 : 1, outI = ch % 2, key = side * 16 + b;
        if (!noiseBase[key]) { const fc = AUR_BANDS[b], kd = 2 * Math.PI * fc / HC.AIR.c * 0.175, rho = stereoEars ? Math.abs(Math.sin(kd) / kd) : 1; const A = new Float64Array(N), B = new Float64Array(N); for (let n = 0; n < N; n++) { A[n] = gauss(); B[n] = gauss(); } noiseBase[key] = { A, B, rho }; }
        const nb = noiseBase[key], nz = new Float64Array(N); let anyN = false;
        for (let n = 0; n < N; n++) {
          const fill = line && n > a5 ? Math.max(0, line(n) - e0[n]) : 0, env = fill + dk * dEnv[n]; if (!(env > 0)) continue;
          const g = outI === 0 ? nb.A[n] : nb.rho * nb.A[n] + Math.sqrt(1 - nb.rho * nb.rho) * nb.B[n];
          nz[n] = g * Math.sqrt(env); anyN = true;
        }
        if (!anyN) continue;
        // keep the noise in its band, at the envelope's energy
        const re = Float64Array.from(nz), im = new Float64Array(N); fftIn(re, im);
        for (let k = 0; k <= N / 2; k++) { const w = Math.sqrt(BW[b][k] / (frac[b] || 1)) * fade(k * df); re[k] *= w; im[k] *= w; if (k > 0 && k < N / 2) { re[N - k] *= w; im[N - k] *= w; } }
        for (let k = 0; k < N; k++) im[k] = -im[k]; fftIn(re, im); for (let n = 0; n < N; n++) tail[n] += re[n] / N;
      }
      const o = new Float64Array(N); for (let n = 0; n < N; n++) o[n] = h[n] + tail[n]; out.push(o);
    }
    return out;
  }
  /** the whole job for choice q: spectra on the grid, then the four impulse responses as a true-stereo buffer, levelled
   *  like the curve filter (pink-weighted 0 dB) and trimmed to start 2 ms before the first sound */
  async function auralBuffer(q, ctx, live) {
    const t = auralTarget(q); if (!t) return null;
    const fs = ctx.sampleRate, df = fs / AUR_N, fl = []; for (let k = Math.ceil(10 / df); k * df <= 20000; k++) fl.push(k * df);
    const S = await auralSpectra(t, fl, live); if (!S || !live()) return null;
    await aurYield();
    const ir = auralIRs(S, fl, fs, !!(t.pts && t.pts.length === 2), t.kind === 'room');
    // level: the pink-weighted mean power of what each ear (output) hears from both sides together, coherent plus scattered
    let pw = 0, pn = 0; for (let j = 0; j < fl.length; j++) { const f = fl[j]; if (f < 20) continue; for (const [a, b] of [[0, 2], [1, 3]]) { const r = S.H[a][2 * j] + S.H[b][2 * j], i = S.H[a][2 * j + 1] + S.H[b][2 * j + 1]; pw += (r * r + i * i + S.E[a][j] + S.E[b][j]) / f; } pn += 2 / f; }
    const g = 1 / Math.sqrt(pw / pn || 1);   // the filters' own response is the spectrum: level it to 0 dB, pink-weighted
    let pk = 0; ir.forEach((x) => { for (let n = 0; n < x.length; n++) pk = Math.max(pk, Math.abs(x[n])); });
    let st = 0; for (; st < AUR_N; st++) if (ir.some((x) => Math.abs(x[st]) > 1e-3 * pk)) break;
    st = Math.max(0, st - Math.round(0.002 * fs));
    let end = AUR_N - 1; while (end > st && ir.every((x) => Math.abs(x[end]) < 1e-6 * pk)) end--;
    const len = Math.max(128, end - st + 1), buf = ctx.createBuffer(4, len, fs);
    ir.forEach((x, ch) => { const D = buf.getChannelData(ch); for (let n = 0; n < len; n++) D[n] = (x[st + n] || 0) * g; });
    return { buf, t, st: st / fs, ms: 0 };
  }
  /** the live audio's spectrum in and out (1/6-octave bands, 20 Hz to 20 kHz, from the analysers' running average),
   *  placed so pink noise at -18 dBFS would put Live in flat at the curve's mean level and Live out on the curve itself */
  let RTA_W2 = 0;
  function liveSeries() {
    if (!NZ || !NZ.on || !NZ.anIn || !NZ.anOut || NZ.ref == null) return [];
    const an = [NZ.anIn, NZ.anOut], n = an[0].frequencyBinCount, N = 2 * n, fs = NZ.ctx.sampleRate, df = fs / N;
    if (!RTA_W2) { for (let i = 0; i < N; i++) { const w = 0.42 - 0.5 * Math.cos(2 * Math.PI * i / N) + 0.08 * Math.cos(4 * Math.PI * i / N); RTA_W2 += w * w; } }   // the analyser's Blackman window
    const S = 2 * N * N / RTA_W2, K = NZ.ref + 18 + 10 * Math.log10(60) + 20 * Math.log10(2 / Math.sqrt(Math.PI));   // bin power to band power (dBFS), then onto the graph; the analyser averages amplitude, which reads noise 1.05 dB low
    const fc = Array.from({ length: 60 }, (_, i) => 20 * Math.pow(2, (i + 0.5) / 6));
    const one = (a) => {
      const d = new Float32Array(n); a.getFloatFrequencyData(d);
      return fc.map((f) => {
        const lo = f * Math.pow(2, -1 / 12), hi = f * Math.pow(2, 1 / 12); let s = 0, c = 0;
        for (let k = Math.ceil(lo / df); k <= Math.floor(hi / df) && k < n; k++) { s += Math.pow(10, d[k] / 10); c++; }
        if (!c) { const k = Math.min(n - 1, Math.round(f / df)); s = Math.pow(10, d[k] / 10); c = 1; }
        const v = 10 * Math.log10(S * s / c * (hi - lo) / df / N) + K; return isFinite(v) && v > K - 100 ? v : NaN;
      });
    };
    const src = NZ.mode === 'tab' ? 'tab audio' : NZ.mode === 'noise' ? 'pink noise' : 'audio input', cur = noiseCurve();
    return [{ x: fc, y: one(an[0]), color: C.muted, width: 1.4, dash: [5, 3], label: 'Live in (' + src + ')', key: 'live:in' },
      { x: fc, y: one(an[1]), color: C.ok || C.accent, width: 2, label: 'Live out (through ' + (cur ? cur.label : 'the curve') + ')', key: 'live:out' }];
  }
  /** after each chart draw: rebuild the noise or the live filter when its curve changed (at most about 4 times a second), refresh the menu */
  function noiseSync() {
    const sel = $('noiseSel');
    if (sel && document.activeElement !== sel) { const labs = noiseChoices().map((q) => q.label), cur = noiseCurve(); const want = labs.join('\n'); if (sel.dataset.l !== want) { sel.innerHTML = labs.map((l) => `<option>${esc(l)}</option>`).join(''); sel.dataset.l = want; } if (cur) sel.value = cur.label; }
    if (!NZ.on || NZ.starting) return;
    const q = noiseCurve(); if (!q) return; const sg = noiseSig(q); if (sg === NZ.sig) return;
    const now = performance.now(); if (now - NZ.t < NZ_X * 1000) { clearTimeout(NZ.tm); NZ.tm = setTimeout(noiseSync, NZ_X * 1000 + 10); return; }
    NZ.t = now; NZ.sig = sg; if (NZ.cv) { if (!auralKick(q)) liveUpdate(q); } else noisePlay(q);
  }
  function noiseStop() {
    NZ.on = false; NZ.sig = ''; const c = NZ.ctx; if (!c) return; const t = c.currentTime;
    const fade = (gp) => { const v = gp.value; gp.cancelScheduledValues(t); gp.setValueAtTime(v, t); gp.linearRampToValueAtTime(0, t + 0.1); };
    if (NZ.src) { fade(NZ.src.g.gain); NZ.src.s.stop(t + 0.12); NZ.src = null; }
    if (NZ.cv) { const cv = NZ.cv, inp = NZ.in, st = NZ.stream; cv.forEach((o) => fade(o.g.gain)); setTimeout(() => { try { inp.disconnect(); cv.forEach((o) => { o.v.disconnect(); o.g.disconnect(); }); } catch (e) { /* gone */ } if (st) st.getTracks().forEach((tr) => tr.stop()); if (inp && inp.stop) try { inp.stop(); } catch (e) { /* stopped */ } }, 150); NZ.cv = NZ.in = NZ.stream = null; }
    NZ.token = (NZ.token || 0) + 1; NZ.aDone = false; nzStat('');
    clearInterval(NZ.rta); NZ.rta = null; NZ.anIn = NZ.anOut = null;
  }
  /** the audio inputs and outputs, by name once the browser has been allowed to name them */
  async function audioDevs() {
    try { const L = await navigator.mediaDevices.enumerateDevices(); NZ.inDevs = L.filter((d) => d.kind === 'audioinput' && d.deviceId && d.deviceId !== 'default' && d.deviceId !== 'communications'); NZ.outDevs = L.filter((d) => d.kind === 'audiooutput' && d.deviceId && d.deviceId !== 'default' && d.deviceId !== 'communications'); } catch (e) { NZ.inDevs = []; NZ.outDevs = []; }
  }
  function noiseSrcHtml() {
    const o = (v, l) => `<option value="${esc(v)}" ${NZ.mode === v ? 'selected' : ''}>${esc(l)}</option>`;
    const ins = (NZ.inDevs || []).filter((d) => d.label);
    return o('noise', 'Pink noise') + o('tab', 'Tab audio…') + ins.map((d) => o('dev:' + d.deviceId, 'In: ' + d.label)).join('') + (ins.length ? '' : '<option value="ask">Audio input…</option>');
  }
  function noiseOutHtml() {
    if (!window.AudioContext || !AudioContext.prototype.setSinkId) return '';
    const outs = (NZ.outDevs || []).filter((d) => d.label);
    return `<select id="noiseOut" aria-label="Output device" title="Where it plays (pick your real speakers or headphones, not the virtual cable)"><option value="">Default output</option>${outs.map((d) => `<option value="${esc(d.deviceId)}" ${NZ.out === d.deviceId ? 'selected' : ''}>${esc('Out: ' + d.label)}</option>`).join('')}${outs.length ? '' : '<option value="ask">Pick output…</option>'}</select>`;
  }
  function bindNoise() {
    const b = $('noiseBtn'); if (!b) return;
    b.onclick = async () => {
      if (NZ.on) { const live = !!NZ.anIn; noiseStop(); if (live) drawChart(); refreshLegend(); return; }
      const q = noiseCurve(); if (!q) { flash('No SPL curve to play.'); return; }
      if (!NZ.ctx) { const c = NZ.ctx = new (window.AudioContext || window.webkitAudioContext)(), lim = c.createDynamicsCompressor(); NZ.g = c.createGain(); lim.threshold.value = -2; lim.knee.value = 0; lim.ratio.value = 20; lim.attack.value = 0.002; lim.release.value = 0.15; NZ.g.connect(lim); lim.connect(c.destination); }   // a safety limiter: acts only near full scale (music through a bass boost)
      if (NZ.ctx.state === 'suspended') await NZ.ctx.resume();
      if (NZ.out && NZ.ctx.setSinkId) { try { await NZ.ctx.setSinkId(NZ.out); } catch (e) { flash('Could not switch the output device: ' + e.message); } }
      NZ.g.gain.value = Math.pow(10, nzVol() / 20); NZ.sig = noiseSig(q); NZ.t = performance.now();
      if (liveMode()) {
        NZ.on = true; NZ.starting = true;
        try { await liveStart(q); } catch (e) { NZ.on = false; NZ.starting = false; flash(e && e.name === 'NotAllowedError' ? 'Not allowed: the browser (or this page) refused audio capture.' : 'Live input: ' + ((e && e.message) || e)); refreshLegend(); return; }
        NZ.starting = false;
      } else if (NZ.acc && auralTarget(q)) {   // pink noise through the room: a flat pink loop into the convolvers
        NZ.on = true; const c = NZ.ctx, flat = { x: [5, 40000], y: [0, 0], label: 'flat' }, b = c.createBufferSource(); b.buffer = noiseBuffer({ label: 'flat', L: flat, R: flat }, c.sampleRate); b.loop = true; b.start(); convStart(q, b, null);
      } else { NZ.on = true; noisePlay(q); }
      refreshLegend();
    };
    const src = $('noiseSrc'); if (src) src.onchange = async () => {
      let v = src.value;
      if (v === 'ask') { try { const st = await navigator.mediaDevices.getUserMedia({ audio: true }); st.getTracks().forEach((t) => t.stop()); await audioDevs(); const cable = (NZ.inDevs || []).find((d) => /cable output|virtual/i.test(d.label)) || (NZ.inDevs || [])[0]; v = cable ? 'dev:' + cable.deviceId : 'noise'; } catch (e) { flash('No access to audio inputs.'); v = NZ.mode; } }
      const was = NZ.on; if (was) noiseStop();
      NZ.mode = v; LS.set('shl.noiseSrc', v); refreshLegend();
      if (was && v !== 'tab' && $('noiseBtn')) $('noiseBtn').onclick();   // carry on playing from the new source (a tab needs its own click to pick)
    };
    const out = $('noiseOut'); if (out) out.onchange = async () => {
      const v = out.value;
      if (v === 'ask') { try { const st = await navigator.mediaDevices.getUserMedia({ audio: true }); st.getTracks().forEach((t) => t.stop()); await audioDevs(); } catch (e) { flash('No access to audio devices.'); } refreshLegend(); return; }
      NZ.out = v; LS.set('shl.noiseOut', v);
      if (NZ.ctx && NZ.ctx.setSinkId) { try { await NZ.ctx.setSinkId(v); } catch (e) { flash('Could not switch the output device: ' + e.message); } }
    };
    const s = $('noiseSel'); if (s) s.onchange = () => { NZ.label = s.value; LS.set('shl.noiseCurve', s.value); noiseSync(); };
    const ac = $('noiseAcc'); if (ac) ac.onchange = () => { NZ.acc = ac.checked; LS.set('shl.noiseAcc', NZ.acc ? '1' : '0'); if (NZ.on) { const was = NZ.mode; noiseStop(); NZ.mode = was; $('noiseBtn') && $('noiseBtn').onclick(); } };
    const vv = $('noiseVol'); if (vv) vv.oninput = () => { if (liveMode()) { NZ.lvol = +vv.value; LS.set('shl.liveVol', String(NZ.lvol)); } else { NZ.vol = +vv.value; LS.set('shl.noiseVol', String(NZ.vol)); } if (NZ.g) NZ.g.gain.setTargetAtTime(Math.pow(10, nzVol() / 20), NZ.ctx.currentTime, 0.03); };
    if (!NZ.devAsked && navigator.mediaDevices) { NZ.devAsked = true; audioDevs().then(() => { if ((NZ.inDevs || []).some((d) => d.label)) refreshLegend(); }); }   // named already if the browser was allowed before
    noiseSync();
  }

  function stats() {
    const el = $('stats'); const items = [];
    if (R && (design.drivers || []).some((q) => isCD(specOf(q.key)))) {   // a horn top: its passband, both -6 dB points, and its limit in the 2-8 kHz band
      const f = R.f, band = f.map((v, i) => [v, R.spl[i]]).filter(([v]) => v >= 300 && v <= 20000);
      const mx = Math.max(...band.map((b) => b[1])), pass = band.filter((b) => b[1] > mx - 10).map((b) => b[1]).sort((a, b) => a - b), ref = pass[Math.floor(pass.length / 2)];
      const lo = band.find((b) => b[1] >= ref - 6), hi = band.slice().reverse().find((b) => b[1] >= ref - 6), hz = (v) => (v >= 1000 ? (v / 1000).toFixed(1) + ' kHz' : v.toFixed(0) + ' Hz');
      items.push(['Passband level', `${ref.toFixed(1)} dB`], ['−6 dB', `${lo ? hz(lo[0]) : '—'} to ${hi ? hz(hi[0]) : '—'}`]);
      items.push(['Min impedance', `${Math.min(...R.ze).toFixed(2)} Ω`]);
      const ms = R.maxSpl.filter((v, i) => isFinite(v) && f[i] >= 2000 && f[i] <= 8000); if (ms.length && R.Pe) items.push(['Max SPL 2–8 kHz', `${Math.min(...ms).toFixed(1)} dB`]);
    } else if (R) {
      const f = R.f, band = f.map((v, i) => [v, R.spl[i]]).filter(([v]) => v >= 10 && v <= 300);
      const mx = Math.max(...band.map((b) => b[1]));
      const pass = band.filter((b) => b[1] > mx - 10).map((b) => b[1]).sort((a, b) => a - b);
      const ref = pass[Math.floor(pass.length / 2)];
      const lowX = (db) => { for (let i = 0; i < band.length; i++) if (band[i][1] >= ref - db) return band[i][0]; return NaN; };
      items.push(['Passband level', `${ref.toFixed(1)} dB`], ['−3 dB / −6 dB', `${lowX(3).toFixed(0)} / ${lowX(6).toFixed(0)} Hz`]);
      const hu = humpOf(R.f, R.splRaw); if (hu) items.push(['Low hump', `${hu.f.toFixed(1)} Hz · ${hu.db.toFixed(1)} dB`]);
      const xm = Math.max(...R.x.filter((_, i) => f[i] >= 15 && f[i] <= 300)); items.push([`Peak excursion`, `${xm.toFixed(2)} mm`]);
      const zmin = Math.min(...R.ze.filter((_, i) => f[i] <= 500)); items.push(['Min impedance', `${zmin.toFixed(2)} Ω`]);
      const ms = R.maxSpl.filter((v, i) => isFinite(v) && f[i] >= 40 && f[i] <= 100); if (ms.length && (R.Pe || R.Xmax)) items.push(['Max SPL 40–100 Hz', `${Math.min(...ms).toFixed(1)} dB`]);
    }
    if (A && A.paths && A.paths.length) { const P = A.paths[0]; items.push([`Path ${P.src.name} length`, fmtL(P.m.L)]); const e = P.ends; if (e) items.push([`Path ${P.src.name} start → end`, `${(e[0].S * 1e4).toFixed(0)} → ${(e[1].S * 1e4).toFixed(0)} cm²`]); }
    if (A && A.regions) A.regions.forEach((r) => { if (r && r.kind === 'chamber' && !r.unused) items.push(['Chamber', `${fmtV(r.Vnet)}${r.fb ? ' · ' + r.fb.toFixed(0) + ' Hz' : ''}`]); });
    el.innerHTML = items.slice(0, 9).map(([a, b]) => `<div><span>${esc(a)}</span><b title="${esc(b)}">${esc(b)}</b></div>`).join('');
    el.hidden = !items.length;
  }

  // ---------------------------------------------------------------- inspector
  function numIn(id, val, attrs = '') { return `<input class="num" id="${id}" type="text" inputmode="decimal" value="${val}" ${attrs}>`; }

  // ---- sliders: live while dragging (no inspector rebuild), one undo step per drag
  let sliding = false, slideRedo = null;
  function slideStart() { if (sliding) return; slideRedo = redo.slice(); commit(); sliding = true; }
  /** A slider press ends on release, key-up or loss of focus, whether or not the value moved. (A press that moves nothing
   *  fires no `change` event; waiting for one left `sliding` set, and the width slider and Design panel frozen on whatever
   *  they showed at that moment, old limits included.) */
  function slideEnd() {
    if (!sliding) return;
    sliding = false;
    if (undo.length && undo[undo.length - 1] === snapshot()) { undo.pop(); redo.push(...(slideRedo || [])); refreshSide(); }   // nothing moved: no undo step
    else changed();
    slideRedo = null;
  }
  addEventListener('pointerup', slideEnd, true); addEventListener('pointercancel', slideEnd, true);
  const r2 = (v) => Math.round(v * 100) / 100;
  /** tick marks along a length slider: every foot when the grid is in inches, every metre in cm / mm; small labels
   *  on each when they fit, else on every 5th. Positions follow the thumb's travel (8 px in from each end). */
  function sliderTicks(min, max) {
    min = +min; max = +max; if (!(max > min)) return '';
    const ft = unit() === 'in', u = ft ? 304.8 : 1000, k0 = Math.ceil(min / u - 1e-9), k1 = Math.floor(max / u + 1e-9), n = k1 - k0 + 1;
    if (n < 1 || n > 60) return '';
    const every = n <= 8 ? 1 : n <= 30 ? 5 : 10;
    let h = '';
    for (let k = k0; k <= k1; k++) {
      const f = (k * u - min) / (max - min), x = `calc(8px + (100% - 16px) * ${f.toFixed(4)})`;
      h += `<i style="left:${x}"></i>`;
      if (k % every === 0) h += `<b style="left:${x}">${k}${ft ? '′' : ' m'}</b>`;
    }
    return `<div class="ticks" aria-hidden="true">${h}</div>`;
  }
  /** a from-to slider: two thumbs on one track, a number box for each end */
  function rangeRow(id, labelTxt, lo, hi, min, max, step) {
    const pc = (v) => (100 * (v - min) / ((max - min) || 1)).toFixed(2);
    return `<div class="sl sl2"><label>${labelTxt}</label><div class="rw dual"><span class="fill" style="left:${pc(lo)}%;width:${(pc(hi) - pc(lo)).toFixed(2)}%"></span><input type="range" id="${id}A" min="${min}" max="${max}" step="${step}" value="${lo}" aria-label="${labelTxt} from"><input type="range" id="${id}B" min="${min}" max="${max}" step="${step}" value="${hi}" aria-label="${labelTxt} to">${sliderTicks(min, max)}</div><input class="num" id="${id}A_t" type="text" inputmode="decimal" data-len="1" value="${toU(lo)}" aria-label="${labelTxt} from"><input class="num" id="${id}B_t" type="text" inputmode="decimal" data-len="1" value="${toU(hi)}" aria-label="${labelTxt} to"><span class="u">${USUF[unit()].trim()}</span></div>`;
  }
  /** the selected dancer: where it stands, which way it faces, and the dance playing or held */
  function npcBarHtml() {
    const n = npcSel(); if (!n) return '';
    const c = npcClip(n), sz = room ? cabZ(subCab()) : 0, zlo = room && room.sides ? -sz - room.Wr / 2 + 200 : -5000, zhi = room && room.sides ? -sz + room.Wr / 2 - 200 : 5000;
    const dhi = Math.max(6096, Math.ceil(room && room.L ? room.L + 1524 : 0), Math.ceil(+n.d || 0)), fc = Math.round(+n.face || 0);
    return `<div class="tunebar" data-bar="npc"><span class="tunettl bartitle">${esc(n.name || 'NPC Mic')}</span>
      <span class="note">${c ? `${esc(c.name)} · ${(c.frames.length / c.fps).toFixed(1)} s loop` : 'No clip loaded'}. ${micMode() === 'dance' ? 'Dancing sim is listening at its ears.' : 'Hidden until Pickup → Dancing sim is picked in the Mic bar: then it shows and is heard through its ears.'}</span>
      ${npcControlsHtml(n)}</div>`;
  }
  /** an NPC's place: out from the back wall, off centre, which way it faces, and the clip playing or held */
  function npcControlsHtml(n) {
    return `<span class="surf"><span>Pose</span><span class="micseg">${['dance', 'sit'].map((k) => `<button class="${(n.kind || 'dance') === k ? 'on' : ''}" data-nkind="${k}" ${k === 'sit' && !couchSeat() ? 'disabled title="Add a couch (+ Panel) first"' : ''}>${NPC_KINDS[k].label}</button>`).join('')}</span></span>` + npcControlsBody(n);
  }
  function npcControlsBody(n) {
    const sz = room ? cabZ(subCab()) : 0, zlo = room && room.sides ? -sz - room.Wr / 2 + 200 : -5000, zhi = room && room.sides ? -sz + room.Wr / 2 - 200 : 5000;
    const dhi = Math.max(6096, Math.ceil(room && room.L ? room.L + 1524 : 0), Math.ceil(+n.d || 0)), fc = Math.round(+n.face || 0);
    if (n.kind === 'sit') { const seat = couchSeat(); return `<button id="npcPlay" title="Play or hold the clip">${npcPlay ? 'Pause' : 'Play'}</button>
      ${seat ? `<span class="surf" title="Where along the couch it sits (from one end to the other, as the couch runs along its wall). Picking a place someone else is in swaps you."><span>Seat</span><span class="micseg">${Array.from({ length: couchSeats(seat) }, (_, i) => { const who = (proj.npcs || []).find((q) => q !== n && q.kind === 'sit' && seatOf(q, seat) === i); return `<button class="${seatOf(n, seat) === i ? 'on' : ''}" data-nseat="${i}" ${who ? `title="${esc(who.name || 'NPC Mic')} is here: swap"` : ''}>${i + 1}${who ? '·' : ''}</button>`; }).join('')}</span></span>` : ''}
      <span class="note">${seat ? `Seated on <b>${esc(seat.name)}</b>: it sits where the couch is and moves with it.` : 'No couch in the room: it stays where it was last seated.'}</span>`; }
    return `<button id="npcPlay" title="Play or hold the clip">${npcPlay ? 'Pause' : 'Play'}</button>
      ${room ? `<div class="roomsl" title="Out from the back wall to the dancer's spot">${sliderRow('npcD', 'From back wall', +n.d || 0, 0, dhi, snapMode().step)}</div>
      <div class="roomsl" title="Sideways from ${esc(subCab().name || 'the sub')}'s middle: + toward the right-hand wall as you face the speakers">${sliderRow('npcZ', 'Off centre', Math.max(zlo, Math.min(zhi, +n.z || 0)), Math.ceil(zlo), Math.floor(zhi), snapMode().step)}</div>
      <div class="roomsl" title="Which way the dancer faces: 0 toward the speakers, + turned toward the right-hand wall, ±180 facing away"><div class="sl volmult"><label for="npcFace">Facing</label><div class="rw"><input type="range" id="npcFace" min="-180" max="180" step="1" value="${fc}"></div><span class="note" id="npcFaceV">${fc > 0 ? '+' : ''}${fc}°</span></div></div>` : '<span class="note warn">Turn on the mic and its room (floor and back wall) to place the dancer.</span>'}`;
  }
  /** Dancing sim in the Mic bar: the NPCs' controls in place of the mic's position (a chooser when there are several) */
  let micNpcI = 0;
  const micNpc = () => { const L = proj.npcs || []; if (!L.length) return null; micNpcI = Math.max(0, Math.min(L.length - 1, activeNpc != null ? activeNpc : micNpcI)); return L[micNpcI]; };
  function micNpcHtml() {
    const L = proj.npcs || [], n = micNpc(); if (!n) return '';
    return `${L.length > 1 ? `<span class="surf"><span>NPC</span><span class="micseg">${L.map((q, i) => `<button class="${i === micNpcI ? 'on' : ''}" style="${i === micNpcI ? `background:${npcCol(q)};color:#fff` : `color:${npcCol(q)}`}" data-mnpc="${i}" title="${q.kind === 'sit' ? 'Sitting' : 'Dancing'}${q.hidden ? ' (hidden)' : ''}">${esc(q.name || 'NPC Mic')}</button>`).join('')}</span></span>` : `<span class="note"><b>${esc(n.name || 'NPC Mic')}</b> · ${n.kind === 'sit' ? 'sitting' : 'dancing'}</span>`}
      ${npcControlsHtml(n)}`;
  }
  function bindNpcBar(n) {
    n = n || npcSel(); if (!n) return;
    document.querySelectorAll('#legend2 [data-mnpc]').forEach((b) => { b.onclick = () => { micNpcI = +b.dataset.mnpc; refreshLegend(); }; });
    document.querySelectorAll('#legend2 [data-nkind]').forEach((b) => { b.onclick = () => setNpcKind(n, b.dataset.nkind); });
    document.querySelectorAll('#legend2 [data-nseat]').forEach((b) => { b.onclick = () => {   // move along the couch (swapping with whoever is there)
      const seat = couchSeat(); if (!seat) return; const i = +b.dataset.nseat, mine = seatOf(n, seat);
      const other = (proj.npcs || []).find((q) => q !== n && q.kind === 'sit' && seatOf(q, seat) === i);
      (proj.npcs || []).forEach((q) => { if (q.kind === 'sit' && q.seat == null) q.seat = seatOf(q, seat); });   // fix everyone's place first
      if (other) other.seat = mine; n.seat = i;
      sig3 = ''; saveProject(); refreshLegend(); draw(); npcMoved();
    }; });
    if ($('npcPlay')) $('npcPlay').onclick = () => { if (npcPlay) { npcHeld = npcTime(); npcPlay = false; } else { npcT0 = performance.now() - npcHeld * 1000; npcPlay = true; npcKick(); } refreshLegend(); };
    for (const [id, key] of [['npcD', 'd'], ['npcZ', 'z']]) {
      const r = $(id), t = $(id + '_t'); if (!r) continue;
      r.oninput = () => { n[key] = +r.value; if (t) t.value = toU(+r.value); draw(); };
      r.onchange = () => { n[key] = +r.value; saveProject(); draw(); npcMoved(); };
      if (t) t.onchange = () => { const v = parseL(t.value); if (isFinite(v)) { n[key] = v; r.value = v; saveProject(); draw(); npcMoved(); } };
    }
    if ($('npcFace')) { const r = $('npcFace'); r.oninput = () => { n.face = +r.value; $('npcFaceV').textContent = `${n.face > 0 ? '+' : ''}${n.face}°`; draw(); }; r.onchange = () => { n.face = +r.value; saveProject(); draw(); npcMoved(); }; }
  }
  function sliderRow(id, labelTxt, val, min, max, step, isAngle) {
    const shown = isAngle ? val.toFixed(1) : toU(val);
    return `<div class="sl"><label for="${id}">${labelTxt}</label><div class="rw"><input type="range" id="${id}" min="${min}" max="${max}" step="${step}" value="${val}">${isAngle ? '' : sliderTicks(min, max)}</div><input class="num" id="${id}_t" type="text" inputmode="decimal" ${isAngle ? 'data-deg="1"' : 'data-len="1"'} value="${shown}" aria-label="${String(labelTxt || "value").replace(/<[^>]+>/g, "")}"><span class="u">${isAngle ? '°' : USUF[unit()].trim()}</span></div>`;
  }
  function bindSlider(id, apply, isAngle, root) {
    const r = (root || document).querySelector('#' + CSS.escape(id)), tbox = (root || document).querySelector('#' + CSS.escape(id + '_t'));
    if (!r) return;
    const start = slideStart;
    r.addEventListener('pointerdown', start); r.addEventListener('keydown', start);
    r.addEventListener('input', () => { start(); const v = +r.value; apply(isAngle ? v : roundStep(v)); if (tbox) tbox.value = isAngle ? v.toFixed(1) : toU(roundStep(v)); liveChanged(); });
    ['change', 'keyup', 'blur'].forEach((ev) => r.addEventListener(ev, slideEnd));
    if (tbox) tbox.addEventListener('change', () => { commit(); apply(isAngle ? +tbox.value : parseL(tbox.value)); changed(); });
  }
  function pivotOf(p) { const g = design.growFrom || 'start'; return g === 'end' ? { x: p.x2, y: p.y2, f: 1 } : g === 'center' ? { x: (p.x1 + p.x2) / 2, y: (p.y1 + p.y2) / 2, f: 0.5 } : { x: p.x1, y: p.y1, f: 0 }; }
  function setPanelLength(p, Lnew) {
    Lnew = Math.max(gridStep(), Lnew);
    const L = hyp(p.x2 - p.x1, p.y2 - p.y1) || 1, ux = (p.x2 - p.x1) / L, uy = (p.y2 - p.y1) / L, pv = pivotOf(p);
    p.x1 = r2(pv.x - ux * Lnew * pv.f); p.y1 = r2(pv.y - uy * Lnew * pv.f); p.x2 = r2(p.x1 + ux * Lnew); p.y2 = r2(p.y1 + uy * Lnew);
  }
  function setPanelAngle(p, deg) {
    const L = hyp(p.x2 - p.x1, p.y2 - p.y1), a = deg * Math.PI / 180, ux = Math.cos(a), uy = Math.sin(a), pv = pivotOf(p);
    p.x1 = r2(pv.x - ux * L * pv.f); p.y1 = r2(pv.y - uy * L * pv.f); p.x2 = r2(p.x1 + ux * L); p.y2 = r2(p.y1 + uy * L);
  }
  // driver position along the board it sits on
  function driverBoard(d) {
    const mp = d.mount && design.panels.find((q) => q.id === d.mount.pid);
    if (mp) { const L = hyp(mp.x2 - mp.x1, mp.y2 - mp.y1) || 1; return { p: mp, L, u: d.mount.f * L }; }
    const b = nearestPanel(d.x, d.y); if (!b) return null; const p = b.p, L = hyp(p.x2 - p.x1, p.y2 - p.y1) || 1; return { p, L, u: hyp(b.n.x - p.x1, b.n.y - p.y1) };
  }
  function setDriverPos(d, u) {
    const b = driverBoard(d); if (!b) return; const p = b.p; u = clamp(u, 0, b.L);
    d.x = r2(p.x1 + (p.x2 - p.x1) / b.L * u); d.y = r2(p.y1 + (p.y2 - p.y1) / b.L * u);
    if (d.mount) d.mount.f = u / b.L; else mountDriver(d);
  }
  function partsList() {
    const names = partNames();
    const arcRows = (design.arcs || []).map((g, i) => { const G = arcGeom(g); return `<div class="prow"><button class="pname" data-aid="${g.id}" title="Select curved board ${i + 1}">Curved board ${i + 1}</button><span class="note">${G.c ? 'R ' + fmtL(G.c.r) + ' · ' + (Math.abs(G.sweep) * 180 / Math.PI).toFixed(0) + '° · ' : ''}${fmtL(G.len)} long</span></div>`; });
    const rows = design.panels.filter((p) => !p.arc).map((p) => {
      const L = hyp(p.x2 - p.x1, p.y2 - p.y1);
      return `<div class="prow"><button class="pname" data-pid="${p.id}" title="Select ${esc(names.get(p.id))}">${esc(names.get(p.id))}${p.role ? '' : ' <span class="auto">auto</span>'}</button>${sliderRow('pl' + p.id, '', L, gridStep(), Math.max(L * 2, L + 600), gridStep())}</div>`;
    });
    const drows = design.drivers.map((d) => {
      const b = driverBoard(d); if (!b) return '';
      return `<div class="prow"><button class="pname" data-did="${d.id}">Driver on ${esc(names.get(b.p.id))}</button>${sliderRow('dp' + d.id, '', b.u, 0, b.L, gridStep())}</div>`;
    });
    return { html: rows.join('') + arcRows.join('') + drows.join(''), wire: (root) => {
      design.panels.filter((p) => !p.arc).forEach((p) => bindSlider('pl' + p.id, (v) => setPanelLength(p, v), false, root));
      root.querySelectorAll('[data-aid]').forEach((b) => b.onclick = () => { sel = [{ t: 'arc', id: +b.dataset.aid }]; refreshSide(); draw(); });
      design.drivers.forEach((d) => bindSlider('dp' + d.id, (v) => setDriverPos(d, v), false, root));
      root.querySelectorAll('[data-pid]').forEach((b) => b.onclick = () => { sel = [{ t: 'panel', id: +b.dataset.pid }]; refreshSide(); draw(); });
      root.querySelectorAll('[data-did]').forEach((b) => b.onclick = () => { sel = [{ t: 'driver', id: +b.dataset.did }]; refreshSide(); draw(); });
    } };
  }
  /** Copies of this cabinet side by side (3-D X), and the gap between neighbours */
  function copyRowHtml() {
    const n = copiesOf(design), rowW = (n - 1) * copyPitch(design) + design.W + 2 * design.t;
    return `<div class="copyrow" title="Identical copies of this cabinet side by side across its width (the 3-D view's X axis): this one stays where it is and the others are added toward the right-hand wall (as you face the speakers from the mic). Each copy is driven like this one and is heard by the mic from its own position; with the mic off they add up in phase.">
      <span>Copies</span><input class="num" id="cabCopies" type="text" inputmode="numeric" value="${n}" style="width:3.2em">
      <span>side by side, gap</span><input class="num" id="cabGap" data-len="1" type="text" inputmode="decimal" value="${toU(design.copyGap || 0)}" style="width:4.5em" ${n > 1 ? '' : 'disabled'}><span class="u">${USUF[unit()].trim()}</span>
      ${n > 1 ? `<span class="note">row ${fmtL(rowW)} wide, ${fmtL(copyPitch(design))} centre to centre</span>` : ''}
      <span title="Tilt about the across-width axis, through the cabinet's centre: + raises the front (the side facing the mic). Applied first.">Tilt</span><input class="num" id="cabTilt" data-deg="1" type="text" inputmode="decimal" value="${+(design.tilt || 0)}" style="width:3.6em"><span class="u">°</span>
      ${Array.from({ length: n }, (_, k) => `<span title="Pan${n > 1 ? ' of copy ' + (k + 1) : ''}: turn about the vertical axis, through its own centre, after the tilt: + swings its front toward the right-hand wall as you face the speakers from the mic">${k ? '' : 'Pan'}${n > 1 ? ' ' + (k + 1) : ''}</span><input class="num" data-pan="${k}" data-deg="1" type="text" inputmode="decimal" value="${panOf(design, k)}" style="width:3.6em"><span class="u">°</span>`).join('')}
      ${design.tilt || [...Array(n).keys()].some((k) => panOf(design, k)) ? '<span class="note">shown in 3-D and in the sound; the side view stays upright for editing</span>' : ''}</div>`;
  }
  function bindCopyRow() {
    if ($('cabCopies')) $('cabCopies').onchange = (e) => { const v = Math.round(parseFloat(e.target.value)); if (!(v >= 1)) { e.target.value = copiesOf(design); return; } commit(); design.copies = Math.min(16, v); changed(); };
    document.querySelectorAll('#legend2 [data-pan]').forEach((el) => { el.onchange = () => {   // each copy's own pan
      const v = parseFloat(el.value), k = +el.dataset.pan; if (!isFinite(v) || Math.abs(v) > 180) { el.value = panOf(design, k); return; }
      commit(); const n = copiesOf(design); design.pans = Array.from({ length: n }, (_, j) => panOf(design, j)); design.pans[k] = +v.toFixed(2); delete design.turn; changed();
    }; });
    for (const [id, k] of [['cabTilt', 'tilt']]) if ($(id)) $(id).onchange = (e) => { const v = parseFloat(e.target.value); if (!isFinite(v) || Math.abs(v) > 180) { e.target.value = +(design[k] || 0); return; } commit(); design[k] = +v.toFixed(2); changed(); };
    if ($('cabGap')) $('cabGap').onchange = (e) => { const v = parseL(e.target.value); if (!(v >= 0)) { e.target.value = toU(design.copyGap || 0); return; } commit(); design.copyGap = v; changed(); };
  }
  /** Cabinet width (the dimension into the screen) lives in the pinned top of the side panel, so it is always in reach. */
  function widthBar() {
    const el = $('widthBar'); if (!el) return;
    const wr = widthRange();
    el.title = 'Inside width of the cabinet: how far the side view extends into the screen. Every air-path area (throat, mouth, ports) and every chamber volume is the side-view size × this width. The driver sets the limits: its frame + 1" up to 2 × its frame. A new design starts at frame + 3".';
    el.hidden = true; el.innerHTML = ''; return;   // the width lives in the Position tab now
    el.innerHTML = sliderRow('dsWs', cabName() ? `<span class="cabtag">${esc(cabName())}</span> width` : 'Cabinet width', design.W, wr.min, wr.max, snapMode().step) + '<div class="wnote" id="wNote"></div>';
    bindSlider('dsWs', (v) => { ghostSnap(); const r = widthRange(); design.W = Math.min(r.max, Math.max(r.min, v)); }, false, el);
    widthNote();
  }
  /** the Position tab: for the cabinet on screen, its copies, tilt, pan, off centre and width; for a selected panel,
   *  its surface, spot, width and copies */
  function posBarHtml() {
    const U = USUF[unit()].trim(), q = panSel(), cap = (t) => t[0].toUpperCase() + t.slice(1);
    if (q) {
      const S = SURF[q.surf] || SURF.back, K = KIND(q), fl = !!K.floor, n = Math.max(1, Math.round(q.copies || 1));
      const f = (k, v, w = 4.6, len = true) => `<input class="num" type="text" inputmode="decimal" ${len ? 'data-len="1"' : ''} data-pp="${k}" value="${v}" style="width:${w}em">`;
      const what = K.label.toLowerCase(), off = q.surf === 'floor' ? 'floor' : q.surf === 'ceil' ? 'ceiling' : 'wall';
      return `<div class="tunebar posbar" data-bar="pos"><span class="tunettl">Position</span>
        <div class="possec"><div class="poshead">${esc(q.name || K.label)}</div>
        <div class="posrow"><span>Goes on</span><select data-pp="surf" aria-label="Surface">${Object.entries(SURF).filter(([k]) => !fl || /^(back|left|right)$/.test(k)).map(([k, v]) => `<option value="${k}" ${k === q.surf ? 'selected' : ''}>${v[0]}</option>`).join('')}</select>
          <span>${cap(S[1])}</span>${f('u', toU(q.u))}<span class="u">${U}</span>
          ${fl ? '<span class="note">standing on the floor</span>' : `<span>${S[2]}</span>${f('v', toU(q.v))}<span class="u">${U}</span>`}</div>
        <div class="posrow" title="How far it stands off the ${off}${kindOf(q) === 'fiber' ? ': an air space behind the fiberglass, which makes it absorb lower' : ''}${fl ? '. More than 3" and it stands free: it only blocks what passes through it' : ''}"><span>Air gap (off the ${off})</span>${f('gap', toU(q.gap || 0))}<span class="u">${U}</span></div>
        <div class="posrow"><span>Width</span>${f('w', toU(q.w))}<span class="u">${U}</span>
          <span>Copies</span>${f('copies', n, 3.2, false)}<span>side by side, gap</span>${f('copyGap', toU(q.copyGap || 0))}<span class="u">${U}</span>
          ${n > 1 ? `<span class="note">copies go ${q.surf === 'left' || q.surf === 'right' ? 'out from the back wall' : 'toward the right-hand wall'}</span>` : ''}</div>
        ${kindOf(q) === 'fiber' ? `<div class="posrow" title="Tilt about the panel's width, through its centre, for every copy (applied before each copy's pan): + leans the top out from the wall; on the floor it raises the edge farther from the back wall, on the ceiling it lowers it. A tilted panel stands at an angle: it soaks what passes through it instead of lying flat as a layer."><span>Tilt</span><input class="num" type="text" inputmode="decimal" data-deg="1" data-pp="tilt" value="${+(q.tilt || 0)}" style="width:3.6em"><span class="u">°</span></div>` : ''}
        ${kindOf(q) === 'couch' ? `<div class="posrow" title="Turn the whole couch about the vertical through its own centre: + swings it toward the right-hand wall as you face the speakers from the mic. It is nudged back into the room if it would go through the wall. A turned couch stands free: it soaks and blocks what passes through it, not as a layer on the wall or floor."><span>Rotation</span><input class="num" type="text" inputmode="decimal" data-deg="1" data-pp="crot" value="${+(q.crot || 0)}" style="width:4em"><span class="u">°</span>${q.crot ? '<span class="note">stands free: absorbs and blocks what passes through it</span>' : ''}</div>` : ''}
        ${kindOf(q) === 'couch' ? '' : `<div class="posrow" title="Turn about the vertical axis through each copy's own centre: + swings its face toward the right-hand wall as you face the speakers from the mic. A turned copy stands off the surface at an angle: it soaks what passes through it (on the way to the wall and back) instead of lying flat as a layer.">
          ${Array.from({ length: n }, (_, k) => `<span>${k ? '' : 'Pan'}${n > 1 ? ' ' + (k + 1) : ''}</span><input class="num" type="text" inputmode="decimal" data-deg="1" data-ppan="${k}" value="${+(((q.pans || [])[k]) || 0)}" style="width:3.6em"><span class="u">°</span>`).join('')}
          ${(q.pans || []).some((p) => p) || q.tilt ? `<span class="note">a turned or tilted copy counts as an absorber in the way, not a layer on the ${off}</span>` : ''}</div>`}</div></div>`;
    }
    const Wr = room ? room.Wr : (proj.mic && proj.mic.roomW) || 4876.8, [lo, hi] = cabZRange(design, Wr), wr = widthRange();
    return `<div class="tunebar posbar" data-bar="pos"><span class="tunettl">Position</span>
      <div class="possec"><div class="poshead">${cabName() ? `<span class="cabtag">${esc(cabName())}</span>` : 'This cabinet'}</div>${copyRowHtml()}
      <div class="roomsl">${sliderRow('posOff', 'Off centre', cabZ(design), Math.ceil(lo), Math.floor(hi), snapMode().step)}</div><div class="note" id="posNote"></div>
      <div class="roomsl" title="Inside width of the cabinet: how far the side view extends into the screen. Every air-path area and chamber volume is the side-view size × this width.">${sliderRow('dsWs', 'Width', design.W, wr.min, wr.max, snapMode().step)}</div><div class="note wnote" id="wNote"></div></div></div>`;
  }
  function bindPosBar() {
    const q = panSel();
    if (q) {
      document.querySelectorAll('#legend2 [data-ppan]').forEach((el) => { el.onchange = () => {   // each copy's own pan
        const v = parseFloat(el.value), k = +el.dataset.ppan; if (!isFinite(v) || Math.abs(v) > 180) { el.value = +(((q.pans || [])[k]) || 0); return; }
        const n = Math.max(1, Math.round(q.copies || 1)); q.pans = Array.from({ length: n }, (_, j) => +(((q.pans || [])[j]) || 0)); q.pans[k] = +v.toFixed(2);
        panelsChanged(); refreshLegend();
      }; });
      document.querySelectorAll('#legend2 [data-pp]').forEach((el) => { el.onchange = () => {
        const k = el.dataset.pp;
        if (k === 'surf') { q.surf = el.value; Object.assign(q, panelSpot(q.surf, q.w, q.h, !!KIND(q).floor)); if (KIND(q).floor) q.v = q.h / 2; }
        else if (k === 'crot') { const v = parseFloat(el.value); if (!isFinite(v) || v < -180 || v > 180) { flash('Rotation: −180° to +180°.'); el.value = +(q.crot || 0); return; } q.crot = +v.toFixed(2) || undefined; }
        else if (k === 'tilt') { const v = parseFloat(el.value); if (!isFinite(v) || Math.abs(v) > 90) { el.value = +(q.tilt || 0); return; } q.tilt = +v.toFixed(2) || undefined; }
        else if (k === 'copies') { const v = Math.round(parseFloat(el.value)); if (!(v >= 1 && v <= 24)) { el.value = q.copies || 1; return; } q.copies = v; }
        else {
          const v = parseL(el.value); if (!isFinite(v)) { el.value = toU(q[k] || 0); return; }
          if (k === 'w') { const err = kindErr({ ...q, w: v }); if (err) { flash(err); el.value = toU(q.w); return; } }
          if ((k === 'copyGap' || k === 'gap') && v < 0) { el.value = toU(q[k] || 0); return; }
          q[k] = v;
        }
        panelsChanged(); refreshLegend();
      }; });
      return;
    }
    bindCopyRow(); bindPosOff();
    const ws = $('dsWs'); if (ws) ws.addEventListener('pointerdown', () => { roomHold = true; });   // keep the slider in the hand while the graph re-solves
    bindSlider('dsWs', (v) => { ghostSnap(); const r = widthRange(); design.W = Math.min(r.max, Math.max(r.min, v)); }, false, $('legend2'));
    widthNote();
  }
  /** a selected treatment's own properties (no DSP: it has no driver) */
  function panelPropsHtml() {
    const q = panSel(), k = kindOf(q), K = KINDS[k], U = USUF[unit()].trim(), dU = imperial() ? 'lb/ft³' : 'kg/m³', dv = (kg) => +(imperial() ? kg / LBFT3 : kg).toFixed(imperial() ? 2 : 1);
    const f = (key, v, len = true) => `<input class="num" type="text" inputmode="decimal" ${len ? 'data-len="1"' : ''} data-pq="${key}" value="${v}" style="width:5em">`;
    return `<div class="tunebar posbar panprops" data-bar="panel"><span class="tunettl">${K.label}</span>
      <div class="possec"><div class="posrow">
        <span>Name</span><input type="text" data-pq="name" value="${esc(q.name || '')}" style="width:9em">
        <span>Type</span><select data-pq="kind">${kindOpts(k)}</select>
        <button data-pq="del">Remove</button></div>
      <div class="posrow"><span>${K.hLabel || 'Height'}</span>${f('h', toU(q.h))}<span class="u">${U}</span>
        <span>${K.dLabel || 'Thickness'}</span>${f('d', toU(q.d))}<span class="u">${U}</span>
        ${k === 'couch' ? `<span>Seat height</span>${f('seat', toU(q.seat || COUCH_SEAT))}<span class="u">${U}</span>` : ''}
        ${k === 'shelf' ? `<span>Fullness</span>${f('full', Math.round((q.full != null ? q.full : 0.9) * 100), false)}<span class="u">%</span>` : k === 'fiber' ? `<span>Density</span>${f('dens', dv(q.dens || 48), false)}<span class="u">${dU}</span>` : ''}</div>
      <div class="note">${KIND_TXT[k]}${K.floor ? ` ${K.hLabel || 'Height'} ${K.lim.h[0]}–${K.lim.h[1]}", depth ${K.lim.d[0]}–${K.lim.d[1]}".` : ''}${room ? '' : ' Turn on the room surfaces in the Mic bar for it to count.'}</div></div></div>`;
  }
  function bindPanelProps() {
    const q = panSel(); if (!q) return;
    document.querySelectorAll('#legend2 [data-pq]').forEach((el) => {
      const key = el.dataset.pq;
      if (key === 'del') { el.onclick = () => { const i = activePan; if (!confirm(`Remove “${q.name || 'this one'}”?`)) return; proj.mic.panels.splice(i, 1); activePan = null; panelsChanged(); refreshLegend(); }; return; }
      el.onchange = () => {
        if (key === 'name') q.name = el.value.trim() || undefined;
        else if (key === 'kind') applyKind(q, el.value);
        else {
          const n = { ...q };
          if (key === 'full') n.full = parseFloat(el.value) / 100;
          else if (key === 'dens') { let v = parseFloat(el.value); if (imperial()) v *= LBFT3; n.dens = +v.toFixed(2); }
          else { n[key] = parseL(el.value); if (KIND(q).floor && key === 'h') n.v = n[key] / 2; }
          const err = kindErr(n); if (err) { flash(err); return refreshLegend(); }
          Object.assign(q, n);
        }
        panelsChanged(); refreshLegend();
      };
    });
  }
  /** off centre: this cabinet's own spot across the room. Re-solves the mic only (no undo step), like the room sliders */
  function bindPosOff() {
    const r = $('posOff'), t = $('posOff_t'); if (!r) return;
    const setv = (v) => { design.off = v; roomUpdate(); posNote(); };
    const keep = () => { LS.set('shl.design', JSON.stringify(design)); saveProject(); };
    r.onpointerdown = () => { roomHold = true; };
    r.oninput = () => { setv(+r.value); if (t) t.value = toU(+r.value); micLive(); };
    r.onchange = () => { roomHold = false; simulate(); keep(); };
    if (t) t.onchange = () => { const v = parseL(t.value); if (isFinite(v)) { setv(v); r.value = v; } simulate(); keep(); draw(); };
    posNote();
  }
  function posNote() {
    const el = $('posNote'); if (!el) return;
    const z = cabZ(design), sides = room && room.sides;
    el.innerHTML = `Across the room, from its centre line (each cabinet has its own): + toward the right-hand wall as you face the speakers from the mic. ${Math.abs(z) < 1 ? 'Centred' : sides ? `${fmtL(room.Wr / 2 - z)} to the right wall, ${fmtL(room.Wr / 2 + z)} to the left` : `${fmtL(Math.abs(z))} ${z > 0 ? 'right' : 'left'} of centre`}.`;
  }
  /** the line under the width slider: what the width is doing to the air path, and how far the response has moved */
  function widthNote() {
    const el = $('wNote'); if (!el) return;
    const wr = widthRange(), u = snapMode().unit, bits = [];
    if (design.W < wr.min) bits.push(`<span class="warn">Narrower than the driver + 1" (${toU(wr.min)} ${u}); moving the slider brings it into range.</span>`);
    else if (design.W > wr.max) bits.push(`<span class="warn">Wider than 2 × the driver (${toU(wr.max)} ${u}); moving the slider brings it into range.</span>`);
    const P = A && A.paths && A.paths[0], e = P && P.ends, cm2 = (v) => (v * 1e4).toFixed(0);
    if (e) bits.push(`${e[0].kind === 'open' ? 'Mouth' : e[0].kind === 'chamber' && e[0].endCorr ? 'Port' : 'Throat'} <b>${cm2(e[0].S)}</b> → ${e[1].kind === 'open' ? 'mouth' : 'end'} <b>${cm2(e[1].S)} cm²</b>`);
    const ch = ((A && A.regions) || []).filter((r) => r && r.kind === 'chamber' && !r.unused);
    if (ch.length) bits.push(`chamber${ch.length > 1 ? 's' : ''} <b>${ch.map((r) => fmtV(r.Vnet)).join(' + ')}</b>`);
    bits.push(`outside ${toU(design.W + 2 * design.t)} ${u}`);
    const gd = ghostDelta();
    if (gd) bits.push(`<span class="wdelta">vs ${fmtL(gd.W)}: ${Math.abs(gd.d) < 0.05 ? 'no change' : `up to ${gd.d > 0 ? '+' : '−'}${Math.abs(gd.d).toFixed(1)} dB (at ${gd.f.toFixed(0)} Hz)`}</span>`);
    else bits.push(`range ${toU(wr.min)}–${toU(wr.max)} ${u}`);
    el.innerHTML = bits.join(' · ');
  }
  function refreshSide() {
    drawChart(); refreshLegend(); stats();
    if (sliding) { widthNote(); return; }
    const a = document.activeElement, fid = a && a.type === 'range' ? a.id : '';
    widthBar(); inspector();
    if (fid) { const e = $(fid); if (e && e !== document.activeElement) e.focus({ preventScroll: true }); }   // the rebuild replaces the sliders: keep the keyboard on the one in use
  }
  function inspector() {
    const el = $('insp'); let h = '';
    const one = sel.length === 1 ? sel[0] : null;
    if (one && one.t === 'panel') {
      const p = design.panels.find((q) => q.id === one.id); if (!p) { sel = []; return inspector(); }
      const names = partNames(), pi = partInfo(p.id);
      const L = hyp(p.x2 - p.x1, p.y2 - p.y1), ang = Math.atan2(p.y2 - p.y1, p.x2 - p.x1) * 180 / Math.PI;
      const mx = (p.x1 + p.x2) / 2, my = (p.y1 + p.y2) / 2, span = Math.max(600, L);
      h += `<h3>${esc(names.get(p.id))} <span class="pill">${fmtL(L)} × ${fmtL(design.W)} × ${fmtL(p.t || design.t, isIn() ? 3 : 1)}</span></h3>
        <div class="grid2">
          <label>Name <input type="text" id="pName" value="${esc(p.name || '')}" placeholder="${esc(names.get(p.id))}"></label>
          <label title="An acoustically transparent wall closes the outline but sound passes straight through it: a speaker grille, or the fabric face of an acoustic panel">Material <select id="pFab"><option value="wood" ${p.fabric ? '' : 'selected'}>Board (solid)</option><option value="fabric" ${p.fabric ? 'selected' : ''}>Acoustically transparent (grille / fabric)</option></select></label>
          <label>Role <select id="pRole"><option value="">Auto (${esc(pi ? pi.auto : '—')})</option>${HG.ROLES.map((r) => `<option value="${r}">${cap(r)}</option>`).join('')}</select></label>
        </div>
        <div class="note">${pi ? `Deduced: <b>${esc(cap(pi.auto))}</b>, because ${esc(pi.why || 'nothing else matched')}.` : ''} ${p.role ? 'Your label overrides that.' : 'Pick a role to override it.'}</div>
        ${sliderRow('slLen', 'Length', L, gridStep(), Math.max(L * 2, L + 600), gridStep())}
        <div class="row note">Length and angle change from <select id="growFrom"><option value="start">the start end</option><option value="center">the middle</option><option value="end">the far end</option></select></div>
        ${sliderRow('slAng', 'Angle', ang, -180, 180, 0.5, true)}
        ${sliderRow('slMx', 'Move left / right', mx, mx - span, mx + span, gridStep())}
        ${sliderRow('slMy', 'Move down / up', my, my - span, my + span, gridStep())}
        <div class="grid2"><label>Thickness (blank = ${fmtL(design.t, isIn() ? 3 : 1)}) ${numIn('pT', p.t ? toU(p.t) : '')}</label></div>
        <div class="note">You can type 3/4in, 19mm, 2.5cm or 1 1/2" in any box. Sliders step by the grid (${snapMode().label}).</div>
        <div class="row"><button id="pDel">Delete board</button></div>`;
      el.innerHTML = h;
      $('pRole').value = p.role || ''; $('growFrom').value = design.growFrom || 'start';
      $('pRole').onchange = (e) => { commit(); p.role = e.target.value || undefined; changed(); };
      if ($('pFab')) $('pFab').onchange = (e) => { commit(); p.fabric = e.target.value === 'fabric' || undefined; changed(); };
      $('pName').onchange = (e) => { commit(); p.name = e.target.value.trim() || undefined; changed(); };
      $('growFrom').onchange = (e) => { design.growFrom = e.target.value; };
      bindSlider('slLen', (v) => setPanelLength(p, v));
      bindSlider('slAng', (v) => setPanelAngle(p, v), true);
      bindSlider('slMx', (v) => { const d = v - (p.x1 + p.x2) / 2; p.x1 = r2(p.x1 + d); p.x2 = r2(p.x2 + d); });
      bindSlider('slMy', (v) => { const d = v - (p.y1 + p.y2) / 2; p.y1 = r2(p.y1 + d); p.y2 = r2(p.y2 + d); });
      $('pT').onchange = (e) => { commit(); const v = e.target.value.trim(); p.t = v ? parseL(v) : undefined; changed(); };
      $('pDel').onclick = deleteSel; return;
    }
    if (one && one.t === 'arc') {
      const g = (design.arcs || []).find((q) => q.id === one.id); if (!g) { sel = []; return inspector(); }
      const G = arcGeom(g), deg = Math.abs(G.sweep) * 180 / Math.PI, chord = hyp(g.b.x - g.a.x, g.b.y - g.a.y), tt = g.t || design.t;
      const n = (design.arcs || []).indexOf(g) + 1, plies = Math.ceil(tt / 3);
      h += `<h3>Curved board ${n} <span class="pill">${G.c ? 'R ' + fmtL(G.c.r) + ' · ' + deg.toFixed(0) + '°' : 'straight'}</span></h3>
        <div class="note">Centre-line length <b>${fmtL(G.len)}</b> (the ply's bent length), chord ${fmtL(chord)}, ${fmtL(tt, isIn() ? 3 : 1)} thick × ${fmtL(design.W)} wide.
          Make it from ${plies} × 3 mm bending ply glued over formers, or ${Math.max(2, Math.round(G.len / 150))} or more 18 mm formers cut to the curve across the width.</div>
        ${G.c ? sliderRow('slArcR', 'Radius', G.c.r, Math.max(chord / 2 + 1, 10), Math.max(chord * 3, G.c.r * 2), gridStep()) : ''}
        <div class="grid2"><label>Thickness (blank = ${fmtL(design.t, isIn() ? 3 : 1)}) ${numIn('arcT', g.t ? toU(g.t) : '')}</label>
          <label>Role <select id="arcRole"><option value="">Auto</option>${HG.ROLES.map((r) => `<option value="${r}">${cap(r)}</option>`).join('')}</select></label></div>
        <div class="row"><button id="arcFlip">Bend the other way</button><button id="arcStraight">Make it straight</button><button id="arcDel">Delete curved board</button></div>
        <div class="note">Drag the square end handles to move its ends, the round handle to bend it, or the board itself to move it. It's simulated as ${Math.max(1, arcPts(g).length - 1)} short straight pieces.</div>`;
      el.innerHTML = h;
      $('arcRole').value = g.role || '';
      $('arcRole').onchange = (e) => { commit(); g.role = e.target.value || undefined; changed(); };
      $('arcT').onchange = (e) => { commit(); const v = e.target.value.trim(); g.t = v ? parseL(v) : undefined; changed(); };
      const setR = (r) => {   // keep the ends, put the bend point on the same side at the new radius
        const cx = (g.a.x + g.b.x) / 2, cy = (g.a.y + g.b.y) / 2, half = hyp(g.b.x - g.a.x, g.b.y - g.a.y) / 2; r = Math.max(r, half + 0.5);
        const mm = arcMid(g), ux = -(g.b.y - g.a.y) / (2 * half), uy = (g.b.x - g.a.x) / (2 * half), side = Math.sign((mm.x - cx) * ux + (mm.y - cy) * uy) || 1;
        const big = Math.abs(arcGeom(g).sweep) > Math.PI, sag = big ? r + Math.sqrt(r * r - half * half) : r - Math.sqrt(r * r - half * half);
        g.m = { x: rr2(cx + ux * side * sag), y: rr2(cy + uy * side * sag) };
      };
      if (G.c) bindSlider('slArcR', setR);
      $('arcFlip').onclick = () => { commit(); const cx = (g.a.x + g.b.x) / 2, cy = (g.a.y + g.b.y) / 2, mm = arcMid(g); g.m = { x: rr2(2 * cx - mm.x), y: rr2(2 * cy - mm.y) }; changed(); };
      $('arcStraight').onclick = () => { commit(); design.panels.push({ id: nid(), x1: g.a.x, y1: g.a.y, x2: g.b.x, y2: g.b.y, t: g.t }); design.arcs = design.arcs.filter((q) => q.id !== g.id); sel = []; changed(); };
      $('arcDel').onclick = deleteSel; return;
    }
    if (one && one.t === 'path') {
      const p = design.paths.find((q) => q.id === one.id); if (!p) { sel = []; return inspector(); }
      const P = A && A.paths && A.paths.find((q) => q.src.id === p.id);
      const ends = P && P.ends ? P.ends : [];
      const endTxt = (e) => !e ? '—' : e.kind === 'open' ? '<span class="pill air">radiates (mouth)</span>' : e.kind === 'closed' ? '<span class="pill">closed</span>' : e.kind === 'chamber' ? `<span class="pill ch">into chamber${e.endCorr ? ' + end correction' : ''}</span>` : `<span class="pill path">joins path ${nameOf(e.path)}</span>`;
      h += `<h3>Air path ${esc(p.name)} <span class="pill path">${P ? fmtL(P.m.L) : ''}</span></h3>
        <div class="note">Start: ${endTxt(ends[0])} ${ends[0] ? (ends[0].S * 1e4).toFixed(0) + ' cm²' : ''}<br>End: ${endTxt(ends[1])} ${ends[1] ? (ends[1].S * 1e4).toFixed(0) + ' cm²' : ''}</div>
        <div class="grid2">
          <label>Name <input type="text" id="pathName" value="${esc(p.name)}"></label>
          <label>Wall-loss multiplier ${numIn('pathLoss', p.loss != null ? p.loss : 1)}</label>
          <label>Start end correction <select id="ecS"><option value="auto">auto</option><option value="on">on</option><option value="off">off</option></select></label>
          <label>End end correction <select id="ecE"><option value="auto">auto</option><option value="on">on</option><option value="off">off</option></select></label>
        </div>
        <div class="note">${p.auto ? '<b>Found automatically</b> from the boards; it re-routes whenever you move a board. Dragging one of its points makes it yours.' : '<b>Drawn by hand</b>; the program will not change it.'}</div>
        <div class="row">${p.auto ? '<button id="pathKeep">Keep this shape</button>' : (design.autoPaths ? '<button id="pathAuto">Let the program route it</button>' : '')}</div>
        <div class="row"><button id="pathCenter">Centre in channel</button><button id="pathRev">Reverse direction</button><button id="pathDel">Delete path</button></div>
        <div class="note">The cross-section is measured every 8 mm by casting rays from the centre-line to the nearest boards on each side, × the internal width (${fmtL(design.W)}). An end that sits in a narrow duct opening into a larger chamber gets Hornresp's inner end correction (auto). Loss multiplier only applies when wall losses are on.</div>`;
      el.innerHTML = h;
      $('ecS').value = p.ecStart || 'auto'; $('ecE').value = p.ecEnd || 'auto';
      $('ecS').onchange = (e) => { commit(); p.ecStart = e.target.value; changed(); };
      $('ecE').onchange = (e) => { commit(); p.ecEnd = e.target.value; changed(); };
      $('pathName').onchange = (e) => { commit(); p.name = e.target.value || p.name; changed(); };
      $('pathLoss').onchange = (e) => { commit(); p.loss = +e.target.value || 0; changed(); };
      $('pathCenter').onclick = () => { commit(); centerPath(p); changed(); };
      $('pathRev').onclick = () => { commit(); p.pts.reverse(); changed(); };
      if ($('pathKeep')) $('pathKeep').onclick = () => { commit(); p.auto = false; changed(); };
      if ($('pathAuto')) $('pathAuto').onclick = () => { commit(); p.auto = true; changed(); };
      $('pathDel').onclick = deleteSel; return;
    }
    if (one && one.t === 'driver') {
      const d = design.drivers.find((q) => q.id === one.id); if (!d) { sel = []; return inspector(); }
      const s = specOf(d.key) || {}, di = A && A.driverInfo && A.driverInfo.find((q) => q.d.id === d.id);
      const side = (sd) => !sd ? '—' : sd.kind === 'air' ? '<span class="pill air">open air</span>' : sd.kind === 'chamber' ? `<span class="pill ch">chamber ${A.regions[sd.label] ? fmtV(A.regions[sd.label].Vnet) : ''}</span>` : sd.kind === 'path' ? `<span class="pill path">path ${nameOf(sd.path)} at ${fmtL(sd.s)}</span>` : '<span class="pill bad">blocked by a board</span>';
      const ts = HC.driverToTS(hrOf(d.key) || { Sd: 855, Mmd: 200, Cms: 1e-4, Rms: 5, Re: 5, Bl: 20 });
      const cd = isCD(s), hn = hornFor(d);
      const fields = cd ? [['Re', 'Ω'], ['Le', 'mH'], ['Bl', 'T·m'], ['Sd', 'cm²'], ['Mmd', 'g'], ['Cms', 'm/N'], ['Rms', 'N·s/m'], ['Vtc', 'cm³ front chamber'], ['Exit', 'mm'], ['ExitL', 'mm exit length'], ['Pe', 'W'], ['Z', 'Ω nominal']]
        : [['Fs', 'Hz'], ['Qes', ''], ['Qms', ''], ['Vas', 'L'], ['Re', 'Ω'], ['Le', 'mH'], ['Sd', 'cm²'], ['Mms', 'g'], ['Bl', 'T·m'], ['Xmax', 'mm'], ['Xlim', 'mm'], ['Pe', 'W'], ['Z', 'Ω nominal']];
      const hornInfo = hn ? `${hn.mouthW} × ${hn.mouthH} mm mouth, ${hn.L} mm ${hn.flare === 'con' ? 'conical' : 'exponential'} flare from a ${hn.throat} mm throat (cutoff ${Math.round(Math.log(hn.mouthW * hn.mouthH / (Math.PI * hn.throat * hn.throat / 4)) / (hn.L / 1000) * HC.AIR.c / (4 * Math.PI))} Hz), ${hn.covH}° × ${hn.covV}°${d.hrot ? ' turned on its side' : ''}. Cutout ${d.hrot ? hn.cutH + ' × ' + hn.cutW : hn.cutW + ' × ' + hn.cutH} mm.` : 'No horn: the driver\'s exit opens straight onto the board\'s front face.';
      h += `<h3>${cd ? 'Compression driver' : 'Driver'} <span class="pill">${esc(label(s))}</span></h3>
        <div class="note">${cd ? `Horn mouth → ${side(di && di.front)} &nbsp; Back: sealed in its own cover` : `Front → ${side(di && di.front)} &nbsp; Rear → ${side(di && di.rear)}`}</div>
        ${cd ? `<div class="grid2">
          <label>Horn <select id="dHorn">${(() => { const cs = combosOf(s); return (cs.length ? cs.map((q) => { const h = HORNMAP.get(q.horn) || {}; return `<option value="${esc(q.k)}" ${hn && hn.k === q.horn ? 'selected' : ''}>${esc((h.b || '') + ' ' + (h.m || q.horn))} (${h.covH}° × ${h.covV}°)</option>`; }) : HORNS.map((q) => `<option value="h:${esc(q.k)}" ${hn && hn.k === q.k ? 'selected' : ''}>${esc(q.b + ' ' + q.m)} (${q.covH}° × ${q.covV}°)</option>`)).join(''); })()}<option value="none" ${!hn ? 'selected' : ''}>None (bare exit)</option></select></label>
          <label class="row" style="align-self:end"><input type="checkbox" id="dHrot" ${d.hrot ? 'checked' : ''} ${hn ? '' : 'disabled'}> Turned 90° (wide side up and down)</label>
        </div><div class="note">${esc(hornInfo)}${hn && hn.src ? ` <a href="${esc(hn.url || '#')}" target="_blank" rel="noopener">${esc(hn.src)}</a>` : ''}</div>` : ''}
        <div class="grid2">
          <label>Count at this spot ${numIn('dN', d.n || 1)}</label>
          <label>Wiring <select id="dWire"><option value="parallel">parallel</option><option value="series">series</option></select></label>
          <label>Displacement subtracted (L) ${numIn('dDisp', d.disp != null ? d.disp : '')}</label>
          <label ${cd ? 'style="display:none"' : ''}>Mounting <select id="dMount"><option value="front">Front mount (flange on the firing face)</option><option value="rear">Rear mount (fitted from inside)</option></select></label>
          <label>Source <input type="text" value="${esc(s.src || 'custom')}" disabled></label>
        </div>
        ${(() => { const b = driverBoard(d); return b ? sliderRow('dPos', 'Position on ' + esc(partNames().get(b.p.id)), b.u, 0, b.L, gridStep()) : ''; })()}
        <div class="row"><button id="dFlip" title="Or drag the woofer's basket across the board">${cd ? 'Fire the other way (F)' : 'Basket to other side (F)'}</button><button id="dUse">Use this driver for new drivers</button><button id="dDel">Delete</button>${s.user ? '<button id="dForget" title="Remove it from your User drivers (designs that use it keep their copy)">Forget imported driver</button>' : ''}</div>
        <table class="ts"><tbody>${fields.map(([k, u]) => `<tr><td>${k}${u ? ' (' + u + ')' : ''}</td><td><input id="ts_${k}" type="text" value="${s[k] != null ? s[k] : ''}"></td></tr>`).join('')}</tbody></table>
        ${(() => { const a = s.adv || {}; const f = (id, lab, v) => `<tr><td>${lab}</td><td><input id="${id}" type="text" value="${v != null ? v : ''}"></td></tr>`;
          return `<details class="adv" ${a.semi || a.fdd ? 'open' : ''}><summary>Advanced driver model (Hornresp)</summary>
          <label class="row note"><input type="checkbox" id="advSemi" ${a.semi ? 'checked' : ''}> Semi-inductance voice coil (Thorborg &amp; Futtrup)</label>
          <table class="ts"><tbody>${f('adv_Rep', "Re' (Ω)", a.Rep)}${f('adv_Leb', 'Leb free (mH)', a.Leb)}${f('adv_Le2', 'Le bound (mH)', a.Le2)}${f('adv_Ke', 'Ke (sH)', a.Ke)}${f('adv_Rss', 'Rss (Ω)', a.Rss)}</tbody></table>
          <label class="row note"><input type="checkbox" id="advFdd" ${a.fdd ? 'checked' : ''}> Frequency-dependent damping (FDD)</label>
          <table class="ts"><tbody>${f('adv_Rms2', 'Rms FDD (N·s/m)', a.Rms2)}${f('adv_Ams', 'Ams (m/N)', a.Ams)}</tbody></table>
          <div class="note">Voice coil: Ze = Re' + jωLeb + [ jωLe ∥ Ke√(jω) ∥ Rss ]. FDD adds 1/(ω·Ams) to the cone's damping. A zero value leaves that element out. These come from a Hornresp file or an impedance-curve fit; with the boxes unticked the plain Re + Le model is used.</div></details>`; })()}
        ${cd ? `<div class="note">Diaphragm resonance ${hrOf(d.key) ? Math.round(1 / (2 * Math.PI * Math.sqrt(hrOf(d.key).Mmd / 1000 * hrOf(d.key).Cms))) : '—'} Hz (with its own back chamber) · Qes ${ts.Qes.toFixed(2)} · Qms ${ts.Qms.toFixed(2)}. The diaphragm drives its front chamber, then its exit, then the horn; the mouth radiates from the board's front face. At the mic, the horn's coverage sets its pattern and its forward gain (directivity factor Q). ${s.fit ? esc(s.fit) : ''}</div>` : ''}
        <div class="note">Simulated with Mmd ${hrOf(d.key) ? hrOf(d.key).Mmd.toFixed(cd ? 3 : 1) : '—'} g · Cms ${hrOf(d.key) ? hrOf(d.key).Cms.toExponential(3) : '—'} m/N · Rms ${hrOf(d.key) ? hrOf(d.key).Rms.toFixed(2) : '—'} kg/s · Qts ${ts.Qts.toFixed(3)}. Editing a value makes a design-local copy of this driver. ${s.prof ? 'Body outline traced from the manufacturer\'s technical drawing.' : driverDims(d.key).measured ? 'Body size from the drawing / spec sheet dimensions (no traceable side view).' : 'Body shape estimated from Sd (no drawing data).'}</div>`;
      el.innerHTML = h;
      $('dWire').value = d.wiring || 'parallel';
      $('dMount').value = d.mountStyle === 'rear' ? 'rear' : 'front';
      $('dMount').onchange = (e) => { setMount(d, e.target.value); };
      if ($('dHorn')) $('dHorn').onchange = (e) => {   // another pairing of the same driver (or its bare exit)
        commit(); const v = e.target.value;
        if (v === 'none') d.horn = 'none'; else if (v.startsWith('h:')) d.horn = v.slice(2); else { d.key = v; delete d.horn; design.driverKey = v; setPickerText(); }
        clampWidth(true); changed();
      };
      if ($('dHrot')) $('dHrot').onchange = (e) => { commit(); d.hrot = e.target.checked; clampWidth(true); changed(); };
      bindSlider('dPos', (v) => setDriverPos(d, v));
      $('dN').onchange = (e) => { commit(); d.n = Math.max(1, parseInt(e.target.value) || 1); changed(); };
      $('dWire').onchange = (e) => { commit(); d.wiring = e.target.value; changed(); };
      $('dDisp').onchange = (e) => { commit(); const v = e.target.value.trim(); d.disp = v === '' ? undefined : +v; changed(); };
      $('dFlip').onclick = () => { commit(); d.nx = -d.nx; d.ny = -d.ny; if (d.mount) d.mount.side = -d.mount.side; changed(); };
      $('dUse').onclick = () => { design.driverKey = d.key; setPickerText(); flash('New drivers will use ' + label(s)); };
      $('dDel').onclick = deleteSel;
      if ($('dForget')) $('dForget').onclick = () => { LS.set(USER_KEY, JSON.stringify(loadUserDrivers().filter((x) => x.k !== d.key))); const i = LIB.findIndex((x) => x.k === d.key); if (i >= 0) LIB.splice(i, 1); LIBMAP.delete(d.key); flash('Removed from your User drivers; this design keeps its copy.'); inspector(); };
      const editable = () => {   // copy-on-write: edits make a design-local copy of the driver
        let key = d.key;
        if (!design.custom[key]) { const copy = JSON.parse(JSON.stringify({ ...s, src: 'edited', k: 'custom:' + (s.b || '') + ' ' + (s.m || 'driver') + ' (edited)' })); key = copy.k; design.custom[key] = copy; for (const q of design.drivers) if (q.key === d.key) q.key = key; }
        return design.custom[key];
      };
      const advSet = (k, v) => { commit(); const e = editable(); e.adv = { ...(e.adv || {}) }; e.adv[k] = v; changed(); };
      $('advSemi').onchange = (e) => { const ed = editable(); if (e.target.checked && !(ed.adv && ed.adv.Rep)) { advSet('Rep', ed.Re); advSet('Leb', ed.Le || 0); } advSet('semi', e.target.checked); };
      $('advFdd').onchange = (e) => advSet('fdd', e.target.checked);
      for (const k of ['Rep', 'Leb', 'Le2', 'Ke', 'Rss', 'Rms2', 'Ams']) $('adv_' + k).onchange = (e) => advSet(k, e.target.value === '' ? undefined : +e.target.value);
      for (const [k] of fields) $('ts_' + k).onchange = (e) => {
        commit();
        let key = d.key;
        if (!design.custom[key]) { const copy = { ...s, src: 'edited', k: 'custom:' + (s.b || '') + ' ' + (s.m || 'driver') + ' (edited)' }; key = copy.k; design.custom[key] = copy; for (const q of design.drivers) if (q.key === d.key) q.key = key; }
        design.custom[key][k] = e.target.value === '' ? undefined : +e.target.value;
        if (k === 'Vas' || k === 'Fs') { /* keep Mms consistent with Vas when user edits compliance */ if (k === 'Vas') design.custom[key].Mms = undefined; }
        changed();
      };
      return;
    }
    if (one && (one.t === 'fill' || one.t === 'lining')) {
      const isFill = one.t === 'fill', arr = isFill ? design.fills || [] : design.linings || [], it = arr.find((q) => q.id === one.id);
      if (!it) { sel = []; return inspector(); }
      const kg = fiberKg(it.dens), fp = HG.fiberProps(kg), r = isFill ? A && A.regions && A.regions[regionAtPt(it.x, it.y)] : null;
      h += `<h3>Fiberglass ${isFill ? 'fill' : 'lining'}</h3>
        <div class="grid2">
          ${isFill ? `<label>Amount (% of the chamber) ${numIn('fbAmt', Math.round((it.amt != null ? it.amt : 1) * 100))}</label>` : `<label>Thickness (${USUF[unit()].trim()}) ${numIn('fbD', toU(it.d), 'data-len="1"')}</label>`}
          <label>Density (kg/m³) ${numIn('fbKg', kg)}</label>
        </div>
        <div class="note">${isFill ? `Filling makes the chamber act bigger at low frequencies (the fibres take up the heat of compression; up to +40% when full) and damps it around the changeover. ${r ? `Chamber ${fmtV(r.Vnet || r.V)}.` : ''}` : 'A lining soaks up sound travelling past it (more at higher frequencies), and takes its thickness out of the airway.'}
          At ${kg} kg/m³: heat-exchange changeover ${(fp.wt / 2 / Math.PI).toFixed(0)} Hz, flow resistivity ${Math.round(fp.sigma / 100) * 100} Pa·s/m². Loose batts are about 10–16 kg/m³, rigid board (OC 703) about 48.</div>
        <div class="row"><button id="fbDel">Remove</button></div>`;
      el.innerHTML = h;
      const upd = (fn) => (e) => { const v = fn(e.target.value); if (v == null) { inspector(); return; } commit(); Object.assign(it, v); changed(); };
      if ($('fbAmt')) $('fbAmt').onchange = upd((v) => { const n = parseFloat(v); return n > 0 ? { amt: Math.min(100, n) / 100 } : null; });
      if ($('fbD')) $('fbD').onchange = upd((v) => { const n = parseL(v); return n > 0 ? { d: Math.min(300, n) } : null; });
      $('fbKg').onchange = upd((v) => { const n = parseFloat(v); return n >= 2 && n <= 200 ? { dens: n } : null; });
      $('fbDel').onclick = () => { deleteSel(); };
      return;
    }
    if (sel.length > 1) { el.innerHTML = `<h3>${sel.length} items selected</h3><div class="note">Drag to move them together, arrow keys nudge 1 mm (Shift: 10 mm), Ctrl+D duplicates, Del deletes.</div>`; return; }
    // parts list (every board as a slider), then design settings
    const pl = partsList();
    h += `<h3>Parts <label class="row" style="text-transform:none;letter-spacing:0;font-weight:500"><input type="checkbox" id="showLbl"> always show names</label></h3>
      <div class="parts">${pl.html || '<div class="note">No boards yet. Pick the board tool (P) and drag a line on the grid.</div>'}</div>
      <div class="note">Slide to change a board's length (it grows from its start end; select a board for angle, position and which end it grows from). Hover a board's middle for its name, anywhere else on it for its length. Names marked <span class="auto">auto</span> were worked out from the drawing; click one and choose a role to override.</div>`;
    h += `<h3>Design <span class="pill">${esc(design.name)}</span></h3>
      <div class="grid2">
        <label>Name <input type="text" id="dsName" value="${esc(design.name)}"></label>
        <label>Board thickness ${numIn('dsT', toU(design.t))}</label>
        <label>Material <select id="dsMat"><option value="birch">Baltic birch</option><option value="mdf">MDF</option></select></label>
        <label>Radiation space <select id="dsSpace"><option value="0.5">4π free space</option><option value="1">2π on the floor</option><option value="2">1π floor + wall</option><option value="4">½π corner</option></select></label>
        <label>Vent leakage QL ${numIn('dsQL', design.QL)}</label>
        <label>Quantize the build (mm · degrees) <span class="row" style="flex-wrap:nowrap">${numIn('dsQmm', design.qMm || 1)}${numIn('dsQdeg', design.qDeg || 5)}<button id="dsQuant" title="Round every board end to the mm grid and every board angle to the degree step, keeping joints joined">Quantize</button></span></label>
        <label>Move the low hump to (Hz) <span class="row" style="flex-wrap:nowrap">${numIn('dsHump', design.humpTarget || 35)}<button id="dsTune" title="Resize the side view (boards, path, driver) until the hump lands here">Tune</button></span></label>
        <label>Wall friction losses <select id="dsLoss"><option value="0">off (Hornresp)</option><option value="1">on (Kirchhoff)</option></select></label>
      </div>
      <label class="row note"><input type="checkbox" id="dsAutoPath"> Find air paths automatically from the boards (mouths and vents)</label>
      <label class="row note"><input type="checkbox" id="dsAuto"> Centre hand-drawn paths in their channel</label>
      <div class="note">Responses are at 1 W into Re (${(+design.eg).toFixed(2)} V); use the Power slider on the SPL tab for louder drive. Model: plane-wave horn segments, lumped chambers, piston radiation, power-response SPL — the same model as Hornresp (validated against your 15BG100 horn exports to 0.00 dB).</div>
      ${RH() ? `<div class="note"><b>Commands</b> (type, then Enter or Space) <span class="kbd">M</span> move <span class="kbd">Co</span> copy <span class="kbd">Ro</span> rotate <span class="kbd">Mi</span> mirror <span class="kbd">L</span> board <span class="kbd">PL</span> boards end to end <span class="kbd">Rec</span> box <span class="kbd">ZS</span> zoom selected <span class="kbd">ZE</span> zoom extents <span class="kbd">U</span> undo <span class="kbd">Di</span> distance · <span class="kbd">F8</span> ortho <span class="kbd">F9</span> grid snap · right-drag pans the drawing and rotates the 3-D view · Enter repeats the last command</div>`
    : `<div class="note"><b>Keys</b> <span class="kbd">V</span> select <span class="kbd">P</span> board <span class="kbd">R</span> box <span class="kbd">A</span> air path <span class="kbd">D</span> driver <span class="kbd">X</span> board face <span class="kbd">F</span> flip driver <span class="kbd">0</span> fit <span class="kbd">Ctrl Z</span> undo · right-drag or Space-drag pans · wheel zooms</div>`}`;
    el.innerHTML = h;
    pl.wire(el);
    $('showLbl').checked = !!design.labelsAlways; $('showLbl').onchange = (e) => { design.labelsAlways = e.target.checked; draw(); };
    $('dsMat').value = design.material; $('dsSpace').value = String(design.space); $('dsLoss').value = design.losses ? '1' : '0'; $('dsAuto').checked = !!design.autoCenter;
    const on = (id, fn) => $(id).onchange = (e) => { commit(); fn(e.target); changed(); };
    on('dsName', (t) => design.name = t.value || 'Untitled');
    on('dsT', (t) => design.t = Math.max(3, parseL(t.value)));
    on('dsMat', (t) => design.material = t.value);
    on('dsSpace', (t) => design.space = +t.value);
    on('dsQL', (t) => design.QL = +t.value || 0);
    on('dsLoss', (t) => design.losses = t.value === '1');
    $('dsQuant').onclick = () => { const mm = Math.max(0.1, +$('dsQmm').value || 1), dg = Math.max(0.5, +$('dsQdeg').value || 5); design.qMm = mm; design.qDeg = dg; quantizeBuild(mm, dg); };
    $('dsTune').onclick = () => { const v = +$('dsHump').value; if (v > 10 && v < 200) { design.humpTarget = v; tuneHump(v); } };
    on('dsAuto', (t) => design.autoCenter = t.checked);
    $('dsAutoPath').checked = !!design.autoPaths;
    on('dsAutoPath', (t) => { design.autoPaths = t.checked; design.autoMute = []; renderTools(); });
  }

  // ---------------------------------------------------------------- driver picker
  function setPickerText() { const s = specOf(design.driverKey); $('drvSearch').value = s ? label(s) : ''; }
  const BRANDS = { bc: /^B&C/i, eminence: /^Eminence/i, faital: /^Faital/i, lavoce: /^Lavoce/i, celestion: /^Celestion/i, beyma: /^Beyma/i,
    dayton: /^Dayton/i, grs: /^GRS/i, hivi: /^HiVi/i, visaton: /^Visaton/i, tangband: /^Tang ?Band/i, morel: /^Morel/i, aurum: /^Aurum/i, selenium: /^Selenium/i };
  const nominal = (d) => {
    if (d.size) return +d.size;
    const dc = 2 * Math.sqrt((d.Sd || 0) / Math.PI) / 2.54;   // effective cone dia, inches
    return [6.5, 8, 10, 12, 15, 18, 21].reduce((a, b) => Math.abs(b * 0.82 - dc) < Math.abs(a * 0.82 - dc) ? b : a, 8);
  };
  const squash = (v) => String(v || '').toLowerCase().replace(/[^a-z0-9]+/g, '');   // "B&C 18SW115-4" -> "bc18sw1154"
  const TS_GET = { fs: (d) => d.Fs, qts: (d) => (d.Qes && d.Qms ? d.Qes * d.Qms / (d.Qes + d.Qms) : d.Qts), qes: (d) => d.Qes, qms: (d) => d.Qms, vas: (d) => d.Vas,
    xmax: (d) => d.Xmax, pe: (d) => d.Pe, re: (d) => d.Re, sd: (d) => d.Sd, bl: (d) => d.Bl, mms: (d) => d.Mms, le: (d) => d.Le };
  /** One search word -> a test on a driver. A word can be text (brand or model; case, spaces and punctuation don't
   *  matter), a size (18" or 18in), an impedance (8ohm), neo / ferrite, or a T/S limit (fs<35, xmax>=10, qts<0.4, pe>1000). */
  function searchTest(tok) {
    let m;
    if ((m = /^(fs|qts|qes|qms|vas|xmax|pe|re|sd|bl|mms|le)(<=|>=|<|>|=)(\d*\.?\d+)$/.exec(tok))) {
      const get = TS_GET[m[1]], op = m[2], v = +m[3];
      return { kind: 'ts', test: (d) => { const x = get(d); return x != null && isFinite(x) && (op === '<' ? x < v : op === '<=' ? x <= v : op === '>' ? x > v : op === '>=' ? x >= v : Math.abs(x - v) <= Math.max(0.5, v * 0.02)); } };
    }
    if ((m = /^(\d+(?:\.\d+)?)(?:"|”|''|in|inch)$/.exec(tok))) { const n = +m[1]; return { kind: 'size', test: (d) => Math.abs(nominal(d) - n) < 0.6 }; }
    if ((m = /^(\d+)(?:ohms?|ω|r)$/.exec(tok))) {
      const n = +m[1], re = new RegExp('(^|[^0-9])' + n + '\\s*Ω');
      return { kind: 'ohm', test: (d) => re.test(d.m || '') || (!/Ω/.test(d.m || '') && d.Re >= n * 0.58 && d.Re <= n * 0.98) };
    }
    if (/^(neo|neodymium)$/.test(tok)) return { kind: 'mag', test: (d) => magType(d) === 'neo' };
    if (/^(ferrite|ceramic)$/.test(tok)) return { kind: 'mag', test: (d) => magType(d) === 'ferrite' };
    const sq = squash(tok);
    if (!sq) return { kind: 'none', test: () => true };
    const asSize = /^(8|10|12|15|18|21|24)$/.test(tok) ? +tok : 0;
    return { kind: 'text', sq, test: (d) => squash(`${d.b} ${d.m} ${d.src || ''}`).includes(sq) || (asSize && Math.round(nominal(d)) === asSize) };
  }
  function pickerList(q) {
    const seenK = new Set(), all = [...Object.values(design.custom || {}), ...LIB].filter((d) => d && !d.hide && !seenK.has(d.k) && seenK.add(d.k));   // (a bare compression driver is listed as its pairings with horns)
    const tests = q.toLowerCase().replace(/\s*(<=|>=|<|>|=)\s*/g, '$1').split(/\s+/).filter(Boolean).map(searchTest);
    const brand = $('drvBrand').value, size = $('drvSize').value;
    let res = all.filter((d) => tests.every((t) => t.test(d)));
    if (brand === 'user') res = res.filter((d) => d.user || /^User import/.test(d.src || ''));
    else if (brand) res = res.filter((d) => BRANDS[brand].test(d.b || '') && /^PE|datasheet/.test(d.src || ''));   // Parts Express + manufacturer sheets
    if (size === 'all8') res = res.filter((d) => nominal(d) >= 8 && nominal(d) <= 24);
    else if (size === 'cd') res = res.filter(isCD);   // compression drivers
    else if (size) res = res.filter((d) => !isCD(d) && Math.round(nominal(d)) === +size);
    const rank = (d) => (/^PE|datasheet/.test(d.src || '') ? 0 : /WinISD/.test(d.src || '') ? 1 : 2);
    const rank2 = (d) => (d.user ? -1 : rank(d));
    const words = tests.filter((t) => t.kind === 'text').map((t) => t.sq);
    const rel = (d) => { if (!words.length) return 0; const mdl = squash(d.m); return words.some((w) => mdl.startsWith(w)) ? 0 : words.some((w) => mdl.includes(w)) ? 1 : 2; };   // model matches before brand / source matches
    const byName = (a, b) => (a.b + a.m).localeCompare(b.b + b.m);
    res.sort(brand || size || tests.some((t) => t.kind !== 'text') ? (a, b) => rel(a) - rel(b) || nominal(a) - nominal(b) || rank2(a) - rank2(b) || byName(a, b) : (a, b) => rel(a) - rel(b) || rank2(a) - rank2(b) || byName(a, b));
    pickTotal = res.length;
    return res.slice(0, brand || tests.length ? 400 : 80);
  }
  let pickTotal = 0;
  let pickHi = 0, pickRes = [];
  function showPicker() {
    const q = $('drvSearch').value;
    pickRes = pickerList(q === label(specOf(design.driverKey)) ? '' : q);
    const el = $('drvList'), cur = specOf(design.driverKey);
    const srcTag = (d) => (d.user || /^User import/.test(d.src || '') ? 'yours' : /spec sheet/.test(d.src || '') ? 'spec sheet' : /product page/.test(d.src || '') ? 'Parts Express' : /datasheet/.test(d.src || '') ? 'maker' : /WinISD/.test(d.src || '') ? 'WinISD' : (d.src || ''));
    const num = (v, dp) => (v == null || !isFinite(v) ? '' : (+v).toFixed(dp));
    const row = (d, i) => `<div class="${i === pickHi ? 'hi' : ''}${d.k === design.driverKey ? ' cur' : ''}" data-i="${i}" title="${esc(d.src || '')}"><span>${esc(d.b)} ${esc(d.m)}${d.prof ? ' <span class="auto" title="Outline traced from the technical drawing">drawing</span>' : ''}</span>` +
      `<small>${isCD(d) ? `${+((d.Exit || 25) / 25.4).toFixed(1)}" compression driver` : nominal(d) + '"'}${d.Fs ? ' · Fs ' + num(d.Fs, 0) : ''}${d.Xmax ? ' · Xmax ' + num(d.Xmax, d.Xmax < 10 ? 1 : 0) : ''}${d.Pe ? ' · ' + num(d.Pe, 0) + ' W' : ''} · ${esc(srcTag(d))}</small></div>`;
    const more = pickTotal > pickRes.length ? ` (showing ${pickRes.length})` : '';
    el.innerHTML = `<div class="pickhead"><span>${pickTotal} driver${pickTotal === 1 ? '' : 's'}${more}${$('drvBrand').value === 'user' ? ' · imported by you' : ''}</span><span>${cur ? 'now: ' + esc(label(cur)) : ''}</span></div>` +
      `<div class="pickhead tips">Type a model, brand or size · also <b>18" neo</b> · <b>8ohm</b> · <b>fs&lt;35</b> · <b>xmax&gt;10</b> · <b>qts&lt;0.4</b> · <b>pe&gt;1000</b></div>` +
      (pickRes.map(row).join('') || `<div class="pickhead">No driver matches that. Try fewer words${$('drvBrand').value || $('drvSize').value ? ', set Brand and Size back to All,' : ''} or use Import driver… to add your own.</div>`);
    el.hidden = false;
    // drop the list straight down from the search box, kept inside the window
    const pr = el.parentElement.getBoundingClientRect(), sr = $('drvSearch').parentElement.getBoundingClientRect(), lw = Math.min(600, innerWidth - 16);
    el.style.left = Math.max(8 - pr.left, Math.min(sr.left - pr.left, innerWidth - 8 - lw - pr.left)) + 'px';
    el.style.top = (sr.bottom - pr.top + 3) + 'px';
    const hi = el.querySelector('.hi'); if (hi && hi.scrollIntoView) hi.scrollIntoView({ block: 'nearest' });
    el.querySelectorAll('[data-i]').forEach((n) => n.onmousedown = (e) => { e.preventDefault(); choose(pickRes[+n.dataset.i]); });
  }
  function choose(d) {
    if (!d) return;
    design.driverKey = d.k;
    const targets = sel.filter((s) => s.t === 'driver');
    commit();
    const apply = targets.length ? targets.map((s) => design.drivers.find((q) => q.id === s.id)) : design.drivers;
    apply.forEach((q) => { if (q) { q.key = d.k; if (d.horn) delete q.horn; } });   // a driver + horn pairing brings its own horn
    clampWidth(true);
    $('drvList').hidden = true; setPickerText(); $('drvSearch').blur(); changed();
  }
  $('drvSearch').addEventListener('focus', () => { $('drvSearch').value = ''; pickHi = 0; showPicker(); });   // empty box = the placeholder says what you can type
  for (const id of ['drvBrand', 'drvSize']) $(id).addEventListener('change', () => { pickHi = 0; $('drvSearch').value = ''; $('drvSearch').focus(); showPicker(); });
  $('drvSearch').addEventListener('input', () => { pickHi = 0; showPicker(); });
  $('drvSearch').addEventListener('blur', () => setTimeout(() => { $('drvList').hidden = true; setPickerText(); }, 120));
  $('drvSearch').addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') { pickHi = Math.min(pickRes.length - 1, pickHi + 1); showPicker(); e.preventDefault(); }
    if (e.key === 'ArrowUp') { pickHi = Math.max(0, pickHi - 1); showPicker(); e.preventDefault(); }
    if (e.key === 'Enter') choose(pickRes[pickHi]);
    if (e.key === 'Escape') $('drvSearch').blur();
  });

  // ---------------------------------------------------------------- file menu / modals
  function modal(html, wire) {
    const m = document.createElement('div'); m.className = 'modal'; m.innerHTML = `<div class="box" role="dialog" aria-modal="true">${html}<div class="row" style="justify-content:flex-end"><button data-close>Close</button></div></div>`;
    document.body.appendChild(m);
    const close = () => m.remove();
    m.addEventListener('mousedown', (e) => { if (e.target === m) close(); });
    m.querySelectorAll('[data-close]').forEach((b) => b.onclick = close);
    if (wire) wire(m, close);
    return m;
  }
  // Inside the claude.ai viewer files go through the downloads capability; opened locally, a normal download link.
  let dlNs = null;
  if (window.claude && window.claude.use) window.claude.use('downloads').then((ns) => { dlNs = ns; }).catch(() => { });
  async function download(name, text, type) {
    if (window.claude && window.claude.use) {
      if (!dlNs) { flash('Saving files is not available in this view. Use "Copy" instead.'); return; }
      const allowed = /\.(json|csv|txt|md|svg|html)$/i.test(name);
      const fname = allowed ? name : name + '.txt';
      try { await dlNs.save({ filename: fname, data: text }); if (!allowed) flash(`Saved as ${fname} — rename it to ${name}.`); }
      catch (e) { if (e && e.code !== 'declined') flash('Could not save the file here (' + (e && e.code) + ').'); }
      return;
    }
    try { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type: type || 'text/plain' })); a.download = name; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500); } catch (e) { }
  }
  function copyText(text, btn) {
    const done = () => { if (btn) { const o = btn.textContent; btn.textContent = 'Copied'; setTimeout(() => btn.textContent = o, 1400); } };
    try { navigator.clipboard.writeText(text).then(done, () => { }); } catch (e) { }
  }
  const fileSafe = (s) => (s || 'design').replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '_');
  $('btnFile').onclick = () => modal(`
    <h3 style="margin:0">File</h3>
    <div class="row"><button id="mSave" class="primary">${proj.cabs.length > 1 ? `Download project, ${proj.cabs.length} cabinets (.json)` : 'Download design (.json)'}</button>${proj.cabs.length > 1 ? '<button id="mSaveOne">Download this cabinet only</button>' : ''}<button id="mCopy">Copy design JSON</button><button id="mOpen">Open .json / import .wdr…</button></div>
    <div class="row"><button id="mDxf">Download side profile (.dxf)</button><button id="mCut">Cut list</button><button id="mReport">Hornresp cross-check numbers</button><button id="mCsv">Download response (.csv)</button></div>
    <label class="note">Paste a design JSON here to load it:</label><textarea id="mPaste" placeholder='{"name": ...}'></textarea>
    <div class="row"><button id="mLoadPaste">Load pasted design</button></div>
    <div class="note">Your work also autosaves in this browser. Driver files: WinISD .wdr files can be imported and are added to this design.</div>`, (m, close) => {
    m.querySelector('#mSave').onclick = () => { proj.cabs[proj.active] = design; if (proj.cabs.length > 1) download(fileSafe(proj.cabs.map((d) => d.name).join(' + ')) + '.json', JSON.stringify({ app: 'slice-horn-lab-project', active: proj.active, stack: proj.stack, mic: proj.mic, meas: proj.meas || [], npcs: proj.npcs || [], cabs: proj.cabs }, null, 1), 'application/json'); else download(fileSafe(design.name) + '.json', JSON.stringify(design, null, 1), 'application/json'); };
    if (m.querySelector('#mSaveOne')) m.querySelector('#mSaveOne').onclick = () => download(fileSafe(design.name) + '.json', JSON.stringify(design, null, 1), 'application/json');
    m.querySelector('#mCopy').onclick = (e) => copyText(JSON.stringify(design), e.target);
    m.querySelector('#mOpen').onclick = () => { $('fileIn').click(); close(); };
    m.querySelector('#mDxf').onclick = () => download(fileSafe(design.name) + '_profile.dxf', toDXF(), 'application/dxf');
    m.querySelector('#mCut').onclick = () => { close(); cutList(); };
    m.querySelector('#mReport').onclick = () => { close(); report(); };
    m.querySelector('#mCsv').onclick = () => download(fileSafe(design.name) + '_response.csv', toCSV(), 'text/csv');
    m.querySelector('#mLoadPaste').onclick = () => { try { const d = JSON.parse(m.querySelector('#mPaste').value); loadDesign(d); close(); } catch (e) { m.querySelector('#mPaste').style.borderColor = 'var(--bad)'; } };
  });
  $('fileIn').onchange = async (e) => {
    for (const f of e.target.files) {
      const text = await f.text();
      if (/\.wdr$/i.test(f.name) || /^\s*\[Driver\]/.test(text)) { const d = parseWdr(text); if (d) { commit(); design.custom[d.k] = d; design.driverKey = d.k; setPickerText(); changed(); flash('Imported ' + label(d)); } }
      else { try { loadDesign(JSON.parse(text)); } catch (err) { flash('That file is not a Slice Horn Lab design.'); } }
    }
    e.target.value = '';
  };
  function parseWdr(text) {
    const kv = {}; text.split(/\r?\n/).forEach((l) => { const m = /^([^=]+)=(.*)$/.exec(l); if (m) kv[m[1].trim()] = m[2].trim(); });
    if (!kv.Fs) return null;
    const n = (k, s = 1) => kv[k] != null && kv[k] !== '' ? +kv[k] * s : undefined;
    return { k: `custom:${kv.Brand} ${kv.Model}`, b: kv.Brand || '', m: kv.Model || 'driver', src: 'imported .wdr', Fs: n('Fs'), Qes: n('Qes'), Qms: n('Qms'), Vas: n('Vas', 1000), Re: n('Re'), Le: n('Le', 1000), Sd: n('Sd', 1e4), Mms: n('Mms', 1000), Bl: n('BL'), Xmax: n('Xmax', 1000), Pe: n('Pe') };
  }

  // ======================= driver import (WinISD / Hornresp / spec-sheet PDF or text) =======================
  const USER_KEY = 'shl.userDrivers';
  function loadUserDrivers() { try { return JSON.parse(LS.get(USER_KEY) || '[]'); } catch (e) { return []; } }
  function registerUser(d) {
    d.user = true;
    const i = LIB.findIndex((x) => x.k === d.k); if (i >= 0) LIB[i] = d; else LIB.push(d);
    LIBMAP.set(d.k, d);
  }
  const num = (v) => { if (v == null) return undefined; const x = parseFloat(String(v).replace(',', '.')); return isFinite(x) ? x : undefined; };
  function draftFromWdr(text) {
    const w = parseWdr(text); if (!w) return null;
    return { brand: w.b, model: w.m, Fs: w.Fs, Re: w.Re, Le: w.Le, Qms: w.Qms, Qes: w.Qes, Vas: w.Vas, Sd: w.Sd, Mms: w.Mms, Bl: w.Bl, Xmax: w.Xmax, Pe: w.Pe, from: 'WinISD .wdr' };
  }
  function draftFromHornresp(text, fname) {
    const kv = {};
    text.split(/\r?\n/).forEach((l) => { const m = /^\s*([A-Za-z][A-Za-z0-9' ]*?)\s*=\s*([-+0-9.Ee]+)\s*$/.exec(l); if (m && !(m[1].trim() in kv)) kv[m[1].trim()] = +m[2]; });
    if (!(kv.Sd > 0 && kv.Bl > 0 && kv.Cms > 0 && kv.Mmd > 0 && kv.Re > 0)) return null;
    const ts = HC.driverToTS({ Sd: kv.Sd, Bl: kv.Bl, Cms: kv.Cms, Rms: kv.Rms || 1, Mmd: kv.Mmd, Re: kv.Re, Le: kv.Le || 0 });
    // advanced sections: in both Hornresp record and driver files the order is Re', Leb, Le, Ke, Rss, then Rms, Ams
    const seq = []; text.split(/\r?\n/).forEach((l) => { const mm = /^\s*([A-Za-z][A-Za-z0-9' -]*?)\s*=\s*([-+0-9.Ee]+)\s*$/.exec(l); if (mm) seq.push([mm[1].trim(), +mm[2]]); });
    const ia = seq.findIndex((q) => q[0] === "Re'");
    const after = (name, from) => { for (let i = from; i < seq.length; i++) if (seq[i][0] === name) return [seq[i][1], i]; return [undefined, from]; };
    let adv;
    if (ia >= 0) {
      const [Rep, i1] = [seq[ia][1], ia], [Leb, i2] = after('Leb', i1), [Le2, i3] = after('Le', i2), [Ke, i4] = after('Ke', i3), [Rss, i5] = after('Rss', i4), [Rms2, i6] = after('Rms', i5), [Ams] = after('Ams', i6);
      const flag = (re) => { const mm = re.exec(text); return mm ? +mm[1] === 1 : null; };
      const semiFlag = flag(/Semi-?Inductance(?: Model Flag)?\s*=\s*([01])/i), fddFlag = flag(/(?:Damping Model Flag|^\s*Damping)\s*=\s*([01])/im);
      adv = { Rep, Leb, Le2, Ke, Rss, Rms2, Ams, semi: semiFlag != null ? semiFlag : Rep > 0 && (Ke > 0 || Le2 > 0 || Leb > 0), fdd: fddFlag != null ? fddFlag : Ams > 0 };
      if (!(adv.semi || adv.fdd) && !(Rep > 0 || Ams > 0)) adv = undefined;
    }
    const cm = /^\s*Comment\s*=\s*(.+)$/m.exec(text), first = text.split(/\r?\n/).find((l) => l.trim() && !/=/.test(l));
    const name = (cm && cm[1].trim()) || (first && first.trim()) || fname.replace(/\.[^.]+$/, '');
    return { brand: '', model: name, Fs: +ts.Fs.toFixed(2), Re: kv.Re, Le: kv.Le, Qms: +ts.Qms.toFixed(3), Qes: +ts.Qes.toFixed(3), Vas: +ts.Vas.toFixed(1), Sd: kv.Sd, Mms: +ts.Mms.toFixed(2), Bl: kv.Bl,
      Xmax: kv.Xmax, Pe: kv.Pmax, from: 'Hornresp', ...(adv ? { Rep: adv.Rep, Leb: adv.Leb, Le2: adv.Le2, Ke: adv.Ke, Rss: adv.Rss, Rms2: adv.Rms2, Ams: adv.Ams, semi: adv.semi, fdd: adv.fdd } : {}),
      notes: ['Fs, Qms, Qes, Vas and Mms worked out from Hornresp’s Sd, Bl, Cms, Rms, Mmd.'].concat(adv && (adv.semi || adv.fdd) ? [`Advanced model imported: ${[adv.semi && 'semi-inductance', adv.fdd && 'frequency-dependent damping'].filter(Boolean).join(' + ')}.`] : []) };
  }
  /** Pick a T/S table out of spec-sheet text (PDF text layer or pasted). Units are converted; every value goes to review. */
  function draftFromSpecText(text, fname) {
    const T = text.replace(/\u00a0/g, ' ').replace(/[ \t]+/g, ' ');
    const N = '([0-9]+(?:[.,][0-9]+)?)';
    const find = (re) => { const m = re.exec(T); return m ? m : null; };
    const d = { from: 'spec sheet', notes: [] };
    let m;
    if ((m = find(new RegExp('\\b(?:Fs|F\\s?s|Resonan(?:ce|t) frequency|Free air resonance)\\b[^0-9\\n]{0,40}?' + N + '\\s*Hz', 'i')))) d.Fs = num(m[1]);
    if ((m = find(new RegExp('\\b(?:Re|R\\s?e|DC resistance|D\\.?C\\.? resistance)\\b[^0-9\\n]{0,30}?' + N + '\\s*(?:Ω|ohms?|Ohm)', 'i')))) d.Re = num(m[1]);
    if ((m = find(new RegExp('\\bQ\\s?ms\\b[^0-9\\n]{0,20}?' + N, 'i')))) d.Qms = num(m[1]);
    if ((m = find(new RegExp('\\bQ\\s?es\\b[^0-9\\n]{0,20}?' + N, 'i')))) d.Qes = num(m[1]);
    if ((m = find(new RegExp('\\bQ\\s?ts\\b[^0-9\\n]{0,20}?' + N, 'i')))) d.Qts = num(m[1]);
    if ((m = find(new RegExp('\\bV\\s?as\\b[^0-9\\n]{0,40}?' + N + '\\s*(l\\b|lt|lit(?:er|re)s?|dm3|dm³|dm\\b|ft3|ft³|ft\\b|cu\\.?\\s*ft|cubic\\s*f|m3|m³)', 'i')))) {   // bare dm/ft: superscript 3 split off by the PDF
      const v = num(m[1]), u = m[2].toLowerCase(); d.Vas = /ft|cubic/.test(u) ? v * 28.3168 : /m3|m³/.test(u) && !/dm/.test(u) ? v * 1000 : v;
    }
    if ((m = find(new RegExp('\\b(?:Sd|S\\s?d|Effective (?:piston|radiating|cone) area|Piston area)\\b[^0-9\\n]{0,40}?' + N + '\\s*(cm2|cm²|cm\\^2|cm\\b|sq\\.?\\s*cm|m2|m²|in2|in²|sq\\.?\\s*in)', 'i')))) {   // bare cm: superscript 2 split off
      const v = num(m[1]), u = m[2].toLowerCase(); d.Sd = /in/.test(u) ? v * 6.4516 : /cm/.test(u) ? v : v * 1e4;
    }
    // subscripted labels (B&C: big "V"/"S", small "as"/"d" on another baseline): fall back to the unit
    if (d.Vas == null && (m = find(new RegExp('\\bV(?:\\s*as)?\\b[^0-9\\n]{0,12}?' + N + '\\s*(dm3|dm³|lit(?:er|re)s?|ft3|ft³)', 'i')))) { const v = num(m[1]); d.Vas = /ft/i.test(m[2]) ? v * 28.3168 : v; }
    if (d.Sd == null && (m = find(new RegExp('\\bS(?:\\s*d)?\\b[^0-9\\n]{0,12}?' + N + '\\s*(cm2|cm²|m2|m²|in2|in²)', 'i')))) { const v = num(m[1]), u = m[2].toLowerCase(); d.Sd = /in/.test(u) ? v * 6.4516 : /cm/.test(u) ? v : v * 1e4; }
    if ((m = find(new RegExp('\\b(?:Mms|M\\s?ms|Moving mass)\\b[^0-9\\n]{0,40}?' + N + '\\s*(kg|g\\b|gr|grams?)', 'i')))) { const v = num(m[1]); d.Mms = /kg/i.test(m[2]) ? v * 1000 : v; }
    if ((m = find(new RegExp('\\b(?:BL|B\\s?L|Bl|B\\s?x\\s?L|Force factor)\\b[^0-9\\n]{0,40}?' + N + '\\s*(?:T\\s?[·.x*]?\\s?m|Tm|N/A|Wb/m)', 'i')))) d.Bl = num(m[1]);
    if ((m = find(new RegExp('\\b(?:Le|L\\s?e|Voice coil inductance|Inductance)\\b[^0-9\\n]{0,40}?' + N + '\\s*mH', 'i')))) d.Le = num(m[1]);
    if ((m = find(new RegExp('\\b(?:X\\s?max|Maximum linear excursion|Linear excursion)\\b[^0-9\\n]{0,50}?' + N + '\\s*mm', 'i')))) d.Xmax = num(m[1]);
    if ((m = find(new RegExp('(?:AES|continuous|nominal|rated|RMS)\\s*power(?:\\s*handling)?(?:\\s*\\([^)]*\\))?[^0-9\\n]{0,40}?' + N + '\\s*W', 'i')))) d.Pe = num(m[1]);
    if ((m = find(new RegExp('(?:overall|outside|outer|total)\\s*diameter[^0-9\\n]{0,30}?' + N + '\\s*mm', 'i')))) d.outer = num(m[1]);
    if ((m = find(new RegExp('(?:baffle\\s*)?cut-?\\s?out(?:\\s*diameter)?(?:\\s*\\(front\\))?[^0-9\\n]{0,30}?' + N + '\\s*mm', 'i')))) d.cutout = num(m[1]);
    // "Depth" at the start of a row (mounting info), not "winding depth" / "gap depth"
    if ((m = find(new RegExp('(?:^|\\n)[ \\t]*(?:overall\\s*|total\\s*|mounting\\s*)?depth\\b[^0-9\\n]{0,30}?' + N + '\\s*mm', 'i')) || find(new RegExp('(?:overall|total)\\s*depth[^0-9\\n]{0,30}?' + N + '\\s*mm', 'i')))) d.depth = num(m[1]);
    const sz = /\b(6\.5|8|10|12|15|18|21)\s*(?:"|”|''|-?\s*inch|in\b)/i.exec(T) || /\b(8|10|12|15|18|21)(?=[A-Z])/.exec(fname || '');
    if (sz) d.size = num(sz[1]);
    const brands = ['B&C', 'Eminence', 'Faital', 'Beyma', 'RCF', '18 Sound', 'Precision Devices', 'Celestion', 'JBL', 'Lavoce', 'Dayton', 'Ciare', 'BMS', 'PHL', 'Acoustic Elegance', 'Peavey', 'Sica'];
    d.brand = brands.find((b) => T.toLowerCase().includes(b.toLowerCase())) || '';
    d.model = (fname || 'Imported driver').replace(/\.[^.]+$/, '').replace(/^[0-9-]+--?/, '').replace(/[-_]+/g, ' ').replace(/\b(spec|sheet|datasheet|technical|drawing|mfr)\b/gi, '').replace(/\s+/g, ' ').trim();
    const got = ['Fs', 'Re', 'Qms', 'Qes', 'Qts', 'Vas', 'Sd', 'Mms', 'Bl', 'Le', 'Xmax'].filter((k) => d[k] != null);
    d.notes.push(`Read ${got.length} of 11 T/S values from the text${got.length < 6 ? ' — check the fields below' : ''}.`);
    return d;
  }
  let pdfjsReady = null;
  function loadPdfJs() {
    if (pdfjsReady) return pdfjsReady;
    const add = (src) => new Promise((res, rej) => { const el = document.createElement('script'); el.src = src; el.onload = res; el.onerror = () => rej(new Error('could not load ' + src)); document.head.appendChild(el); });
    const B = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/';
    pdfjsReady = add(B + 'pdf.worker.min.js').then(() => add(B + 'pdf.min.js')).then(() => {
      const lib = window['pdfjs-dist/build/pdf']; lib.GlobalWorkerOptions.workerSrc = B + 'pdf.worker.min.js'; return lib;
    });
    return pdfjsReady;
  }
  async function pdfText(file) {
    const lib = await loadPdfJs();
    const doc = await lib.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
    // spec tables are laid out in columns (all labels, then all values), so rebuild rows from positions:
    // items at the same height are one row, read left to right ("Re ... 4.6 Ω")
    let out = '';
    for (let i = 1; i <= Math.min(doc.numPages, 6); i++) {
      const tc = await (await doc.getPage(i)).getTextContent();
      const items = tc.items.filter((it) => it.str && it.str.trim()).map((it) => ({ s: it.str.trim(), x: it.transform[4], y: it.transform[5], h: Math.abs(it.transform[3]) || 8 }));
      items.sort((a, b) => b.y - a.y || a.x - b.x);
      const rows = [];
      for (const it of items) {
        const r = rows.find((q) => Math.abs(q.y - it.y) < Math.max(3, 0.6 * it.h));
        if (r) r.items.push(it); else rows.push({ y: it.y, items: [it] });
      }
      rows.sort((a, b) => b.y - a.y);
      for (const r of rows) out += r.items.sort((a, b) => a.x - b.x).map((q) => q.s).join(' ') + '\n';
      out += '\n';
    }
    return out;
  }
  async function draftFromFile(f) {
    if (/\.pdf$/i.test(f.name)) return draftFromSpecText(await pdfText(f), f.name);
    const text = await f.text();
    if (/\.wdr$/i.test(f.name) || /^\s*\[Driver\]/.test(text)) return draftFromWdr(text);
    const hr = draftFromHornresp(text, f.name); if (hr) return hr;
    return draftFromSpecText(text, f.name);
  }
  const IMPORT_FIELDS = [['brand', 'Brand', ''], ['model', 'Model', ''], ['size', 'Nominal size', 'in'], ['Fs', 'Fs', 'Hz'], ['Re', 'Re', 'Ω'], ['Le', 'Le', 'mH'], ['Qms', 'Qms', ''], ['Qes', 'Qes', ''], ['Qts', 'Qts', ''],
    ['Vas', 'Vas', 'L'], ['Sd', 'Sd', 'cm²'], ['Mms', 'Mms', 'g'], ['Bl', 'BL', 'T·m'], ['Xmax', 'Xmax', 'mm'], ['Pe', 'Power (AES)', 'W'], ['outer', 'Frame diameter', 'mm'], ['cutout', 'Cutout', 'mm'], ['depth', 'Depth', 'mm'],
    ['Rep', "Re' semi-ind.", 'Ω'], ['Leb', 'Leb free', 'mH'], ['Le2', 'Le bound', 'mH'], ['Ke', 'Ke', 'sH'], ['Rss', 'Rss', 'Ω'], ['Rms2', 'Rms FDD', 'N·s/m'], ['Ams', 'Ams', 'm/N']];
  function openImport() {
    modal(`<h3 style="margin:0">Import a driver</h3>
      <div class="note">WinISD <b>.wdr</b>, Hornresp driver or record <b>.txt</b>, a manufacturer <b>spec sheet PDF</b>, or the spec text pasted below. You can check and fix every value before it is saved to your <b>User</b> drivers.</div>
      <div class="row"><button id="impPick" class="primary">Choose file…</button><input type="file" id="impFile" accept=".wdr,.txt,.pdf,.csv,.dat" hidden><span id="impMsg" class="note"></span></div>
      <textarea id="impPaste" placeholder="…or paste the spec table text here (e.g. Fs 36 Hz, Re 5.1 Ω, Qms 5, Qes 0.49, Vas 83 L, Sd 855 cm², BL 23.9 Tm)" style="min-height:90px"></textarea>
      <div class="row"><button id="impRead">Read pasted text</button></div>
      <div id="impForm"></div>`, (m, close) => {
      const show = (d) => {
        if (!d) { m.querySelector('#impMsg').textContent = 'No driver data found in that file.'; return; }
        if (d.Qts && d.Qms && !d.Qes) d.Qes = +(1 / (1 / d.Qts - 1 / d.Qms)).toFixed(3);
        const f = m.querySelector('#impForm');
        f.innerHTML = `<h3 style="margin:6px 0 0">Check the values <span class="pill">${esc(d.from)}</span></h3>
          ${(d.notes || []).map((n) => `<div class="note">${esc(n)}</div>`).join('')}
          <div class="grid2">${IMPORT_FIELDS.map(([k, lab, u]) => `<label>${lab}${u ? ' (' + u + ')' : ''}<input type="text" data-k="${k}" value="${d[k] != null ? esc(String(typeof d[k] === 'number' ? +d[k].toFixed(4) : d[k])) : ''}"></label>`).join('')}</div>
          <div id="impCheck" class="note"></div>
          <div class="row"><button id="impSave" class="primary">Save to my drivers</button></div>`;
        const read = () => { const o = { from: d.from, semi: d.semi, fdd: d.fdd }; f.querySelectorAll('[data-k]').forEach((i) => { const k = i.dataset.k, v = i.value.trim(); o[k] = ['brand', 'model'].includes(k) ? v : num(v); }); if (o.Qts && o.Qms && !o.Qes) o.Qes = 1 / (1 / o.Qts - 1 / o.Qms); return o; };
        const check = () => {
          const o = read(), miss = ['Fs', 'Re', 'Sd'].filter((k) => !(o[k] > 0));
          if (!(o.Qes > 0)) miss.push('Qes (or Qts + Qms)');
          if (!(o.Qms > 0)) miss.push('Qms');
          if (!(o.Vas > 0) && !(o.Mms > 0)) miss.push('Vas or Mms');
          const el = f.querySelector('#impCheck');
          if (miss.length) { el.innerHTML = `<b>Still needed:</b> ${miss.join(', ')}`; return null; }
          let note = '';
          if (o.Qts && o.Qes && o.Qms) { const q = 1 / (1 / o.Qes + 1 / o.Qms); if (Math.abs(q - o.Qts) / o.Qts > 0.05) note += ` Qts ${o.Qts} does not match Qes/Qms (${q.toFixed(3)}).`; }
          el.innerHTML = 'All the values needed for the simulation are present.' + (note ? ' <b>Check:</b>' + esc(note) : '');
          return o;
        };
        f.querySelectorAll('[data-k]').forEach((i) => i.addEventListener('input', check)); check();
        f.querySelector('#impSave').onclick = () => {
          const o = check(); if (!o) return;
          const model = o.model || 'Imported driver', brand = o.brand || 'User';
          const e = { k: 'user:' + brand + ' ' + model, b: brand, m: model, src: 'User import (' + o.from + ')', Fs: o.Fs, Qes: o.Qes, Qms: o.Qms, Vas: o.Vas, Re: o.Re, Le: o.Le, Sd: o.Sd, Mms: o.Mms, Bl: o.Bl, Xmax: o.Xmax, Pe: o.Pe, size: o.size,
            dims: o.outer ? { outer_dia: o.outer, cutout_dia: o.cutout, depth_total: o.depth } : undefined,
            adv: (o.Rep > 0 || o.Ams > 0) ? { Rep: o.Rep, Leb: o.Leb, Le2: o.Le2, Ke: o.Ke, Rss: o.Rss, Rms2: o.Rms2, Ams: o.Ams, semi: o.semi != null ? !!o.semi : o.Rep > 0, fdd: o.fdd != null ? !!o.fdd : o.Ams > 0 } : undefined };
          Object.keys(e).forEach((k) => e[k] === undefined && delete e[k]);
          try { const hr = HC.tsToDriver(e); if (!(hr.Mmd > 0) || !isFinite(hr.Bl)) throw 0; } catch (err) { f.querySelector('#impCheck').innerHTML = '<b>These values do not make a working driver</b> (check Sd, Mms/Vas and Qes).'; return; }
          const list = loadUserDrivers().filter((x) => x.k !== e.k); list.push(e); LS.set(USER_KEY, JSON.stringify(list));
          registerUser(e);
          commit(); design.custom = design.custom || {}; design.custom[e.k] = { ...e }; design.driverKey = e.k;
          sel.filter((q) => q.t === 'driver').forEach((q) => { const dr = design.drivers.find((r) => r.id === q.id); if (dr) dr.key = e.k; });
          $('drvBrand').value = 'user'; setPickerText(); changed(); close();
          flash(`Saved ${brand} ${model} to your User drivers.`);
        };
      };
      m.querySelector('#impPick').onclick = () => m.querySelector('#impFile').click();
      m.querySelector('#impFile').onchange = async (ev) => {
        const file = ev.target.files[0]; if (!file) return;
        m.querySelector('#impMsg').textContent = /\.pdf$/i.test(file.name) ? 'Reading the PDF…' : 'Reading…';
        try { show(await draftFromFile(file)); m.querySelector('#impMsg').textContent = file.name; }
        catch (err) { m.querySelector('#impMsg').textContent = 'Could not read that file: ' + err.message; }
      };
      m.querySelector('#impRead').onclick = () => { const t = m.querySelector('#impPaste').value; if (t.trim()) show(draftFromHornresp(t, 'pasted') || draftFromSpecText(t, 'Pasted driver')); };
    });
  }

  function loadDesign(d) {
    if (d && Array.isArray(d.cabs) && d.cabs.length && d.cabs.every((c) => c && Array.isArray(c.panels))) {   // a whole project
      commit(); proj.cabs = d.cabs.map((c) => Object.assign(baseDesign('Cabinet'), c)); proj.hist = []; proj.stack = d.stack !== false; proj.meas = Array.isArray(d.meas) ? d.meas : []; proj.npcs = Array.isArray(d.npcs) ? d.npcs : []; activeNpc = null; if (d.mic && typeof d.mic === 'object') proj.mic = Object.assign({ auto: true, on: true, floor: true, wall: true, gap: 0, ceil: true, ceilH: 3657.6, sides: true, roomW: 4876.8, z: 0, mat: { floor: 'hardwood', ceil: 'sheetrock', wall: 'sheetrock', sides: 'sheetrock' }, panels: [] }, d.mic);
      proj.active = Math.max(0, Math.min(proj.cabs.length - 1, d.active || 0)); design = proj.cabs[proj.active]; undo.length = 0; redo.length = 0; showCab(); return;
    }
    if (!d || !Array.isArray(d.panels)) throw new Error('bad');
    commit(); design = Object.assign(baseDesign('Untitled'), d); if (!SNAPS[design.snap]) design.snap = design.units === 'in' ? 'in01' : 'mm'; sel = []; refit3d(); fit(); changed(); setPickerText(); renderSnap(); renderViewSide();
  }
  function toDXF() {
    const out = ['0', 'SECTION', '2', 'ENTITIES'];
    const line = (a, b, layer) => out.push('0', 'LINE', '8', layer, '10', a.x.toFixed(3), '20', a.y.toFixed(3), '30', '0', '11', b.x.toFixed(3), '21', b.y.toFixed(3), '31', '0');
    HG.computeJoints(design);
    for (const p of design.panels) { const q = HG.panelQuad(p, design.t); for (let i = 0; i < 4; i++) line(q[i], q[(i + 1) % 4], 'PANELS'); }
    for (const p of design.paths) for (let i = 1; i < p.pts.length; i++) line(p.pts[i - 1], p.pts[i], 'AIRPATH');
    out.push('0', 'ENDSEC', '0', 'EOF');
    return out.join('\n');
  }
  function cutList() {
    const names = partNames();
    HG.computeJoints(design);
    const rows = design.panels.filter((p) => !p.arc).map((p) => {
      const q = HG.panelQuad(p, design.t), L0 = hyp(p.x2 - p.x1, p.y2 - p.y1) || 1, nx = -(p.y2 - p.y1) / L0, ny = (p.x2 - p.x1) / L0;
      const e1 = hyp(q[1].x - q[0].x, q[1].y - q[0].y), e2 = hyp(q[2].x - q[3].x, q[2].y - q[3].y);
      const bev = (a, b) => { const dx = b.x - a.x, dy = b.y - a.y, l = hyp(dx, dy) || 1; return Math.round(Math.acos(Math.min(1, Math.abs(dx * nx + dy * ny) / l)) * 180 / Math.PI * 2) / 2; };
      return { L: Math.max(e1, e2), t: p.t || design.t, name: names.get(p.id), role: roleOf(p), b1: bev(q[0], q[3]), b2: bev(q[1], q[2]) };
    });
    const groups = new Map(); rows.forEach((r) => { const k = r.role + '|' + r.L.toFixed(1) + '|' + r.t + '|' + [r.b1, r.b2].sort().join('/'); const g = groups.get(k); if (g) { g.n++; g.names.push(r.name); } else groups.set(k, { ...r, n: 1, names: [r.name] }); });
    const s = A ? HG.summary(design, A) : null;
    const order = HG.ROLES;
    const lines = [...groups.values()].sort((a, b) => order.indexOf(a.role) - order.indexOf(b.role) || b.L - a.L).map((g) => `${g.names.join(', ').padEnd(26)} ${String(g.n).padStart(2)} ×  ${fmtL(g.L, isIn() ? 3 : 1).padStart(10)}  ×  ${fmtL(design.W, isIn() ? 3 : 1)}   (${fmtL(g.t, isIn() ? 3 : 1)} board)${g.b1 || g.b2 ? `   ends cut ${g.b1}° / ${g.b2}°` : ''}`);
    (design.arcs || []).forEach((g, i) => { const G = arcGeom(g), tt = g.t || design.t; lines.push(`${('Curved board ' + (i + 1)).padEnd(26)}  1 ×  ${fmtL(G.len, isIn() ? 3 : 1)} bent length × ${fmtL(design.W, 1)}, ${G.c ? 'radius ' + fmtL(G.c.r, 1) + ' (centre-line), ' + (Math.abs(G.sweep) * 180 / Math.PI).toFixed(0) + '°' : 'straight'} — ${Math.ceil(tt / 3)} × 3 mm bending ply over formers`); });
    if (s) lines.push('', ` 2 ×  side panels, outline ${fmtL(s.D, 1)} × ${fmtL(s.H, 1)} (trace the profile from the DXF)`);
    const area = (rows.reduce((a, r) => a + r.L * design.W, 0) + (design.arcs || []).reduce((a, g) => a + arcGeom(g).len * design.W, 0)) / 1e6 + (s ? 2 * s.D * s.H / 1e6 : 0);
    modal(`<h3 style="margin:0">Cut list · ${esc(design.name)}</h3><pre>${esc(lines.join('\n'))}</pre><div class="note">Lengths are long-point lengths after the corner joints are cut. "Ends cut" gives each end's bevel from square (0° = square cut); change a joint by right-clicking the corner. Total sheet area ≈ ${area.toFixed(2)} m² (${(area / 2.977).toFixed(2)} of a 4×8 sheet, before kerf and waste).</div>`);
  }
  function report() {
    if (!A || !A.net) return;
    const n = A.net, L = [];
    L.push(`Design: ${design.name}   Ang = ${({ 0.5: '4.0', 1: '2.0', 2: '1.0', 4: '0.5' })[design.space]} x Pi   Eg = ${design.eg} V`, '');
    n.drivers.forEach((d) => { const h = d.d; L.push(`Driver ${label(specOf(design.drivers.find((q) => q.id === d.id).key))} x${d.n} (${d.wiring})`, `  Sd = ${h.Sd.toFixed(2)} cm²  Bl = ${h.Bl.toFixed(2)}  Cms = ${h.Cms.toExponential(2)}  Rms = ${h.Rms.toFixed(2)}  Mmd = ${h.Mmd.toFixed(2)} g  Le = ${h.Le.toFixed(2)} mH  Re = ${h.Re.toFixed(2)}`, `  front → ${d.front}   rear → ${d.rear}`);
      if (h.cd) {   // a compression driver: its front chamber, exit and horn, as Hornresp takes them
        const di = A.driverInfo.find((q) => q.d.id === d.id), hn = di && di.horn, Se = Math.PI * h.cd.exit * h.cd.exit / 400;
        L.push(`  Vtc = ${h.cd.Vtc} cm³   Atc = ${h.Sd.toFixed(2)} cm²   Vrc = 0 (its back chamber is in Cms)`);
        if (h.cd.exitL > 0) L.push(`  exit: S1 = ${Se.toFixed(2)} cm²  S2 = ${Se.toFixed(2)} cm²  L12 = ${(h.cd.exitL / 10).toFixed(2)} cm`);
        if (hn) L.push(`  horn ${hn.b} ${hn.m}: S2 = ${(Math.PI * hn.throat * hn.throat / 400).toFixed(2)} cm²  S3 = ${(hn.mouthW * hn.mouthH / 100).toFixed(1)} cm²  L23 = ${(hn.L / 10).toFixed(2)} cm (${hn.flare === 'con' ? 'Con' : 'Exp'})   ${hn.covH}° × ${hn.covV}°`);
      }
    });
    L.push('');
    for (const P of A.paths) {
      L.push(`Path ${P.src.name}: length ${(P.m.L / 10).toFixed(1)} cm, ends: ${P.ends.map((e) => e.kind).join(' → ')}`);
      // Hornresp-style breakdown at the drawn vertices (Par = linear-area segments)
      const vs = []; let acc = 0; P.src.pts.forEach((v, i) => { if (i) acc += hyp(v.x - P.src.pts[i - 1].x, v.y - P.src.pts[i - 1].y); const smp = P.m.samples.reduce((a, s) => Math.abs(s.s - acc) < Math.abs(a.s - acc) ? s : a, P.m.samples[0]); vs.push({ s: acc, S: smp.h * design.W / 100 }); });
      vs.forEach((v, i) => L.push(`  S${i + 1} = ${v.S.toFixed(1)} cm²${i ? `   L${i}${i + 1} = ${((v.s - vs[i - 1].s) / 10).toFixed(2)} cm (Par)` : ''}`));
    }
    L.push('');
    A.regions.forEach((r) => { if (r && r.kind === 'chamber' && !r.unused) L.push(`Chamber ${r.label}: ${r.Vnet.toFixed(2)} L${r.fb ? `, Helmholtz ${r.fb.toFixed(1)} Hz` : ''}`); });
    L.push('', 'Areas at bends are measured, so they will not match a hand-entered Hornresp model exactly; use these numbers as the starting point for a Hornresp record.');
    modal(`<h3 style="margin:0">Hornresp cross-check</h3><pre>${esc(L.join('\n'))}</pre><div class="row"><button id="rCopy">Copy</button></div>`, (m) => m.querySelector('#rCopy').onclick = (e) => copyText(L.join('\n'), e.target));
  }
  function toCSV() {
    if (!R) return '';
    const rows = ['freq_Hz,spl_dB,spl_unfiltered_dB,ze_ohm,ze_phase_deg,excursion_mm,group_delay_ms,max_spl_dB'];
    R.f.forEach((f, i) => rows.push([f.toFixed(3), R.spl[i].toFixed(3), R.splRaw[i].toFixed(3), R.ze[i].toFixed(4), R.zePh[i].toFixed(2), R.x[i].toFixed(4), R.gd[i].toFixed(3), isFinite(R.maxSpl[i]) ? R.maxSpl[i].toFixed(2) : ''].join(',')));
    return rows.join('\n');
  }

  // ---------------------------------------------------------------- side panel width (drag the splitter)
  const mainEl = document.querySelector('.main'), splitter = $('splitter');
  const SIDE_DEFAULT = 440;
  function setSideWidth(px, save) {
    const total = mainEl.getBoundingClientRect().width;
    const w = Math.round(clamp(px, 300, Math.max(320, total - 46 - 8 - 420)));   // the drawing + 3-D view keep at least 420 px
    mainEl.style.setProperty('--side-w', w + 'px');
    if (splitter) splitter.setAttribute('aria-valuenow', String(w));
    if (save) LS.set('shl.sideW', String(w));
    return w;
  }
  if (splitter) {
    const saved = +LS.get('shl.sideW') || (DEF && DEF.ui && DEF.ui.sideW);
    if (saved) setSideWidth(saved, false);
    let sd = null;
    splitter.addEventListener('pointerdown', (e) => {
      try { splitter.setPointerCapture(e.pointerId); } catch (err) { }
      sd = { x: e.clientX, w: $('insp').closest('.side').getBoundingClientRect().width };
      splitter.classList.add('drag'); e.preventDefault();
    });
    splitter.addEventListener('pointermove', (e) => { if (sd) setSideWidth(sd.w - (e.clientX - sd.x), false); });
    const end = () => { if (!sd) return; sd = null; splitter.classList.remove('drag'); setSideWidth(parseFloat(getComputedStyle(mainEl).getPropertyValue('--side-w')), true); };
    splitter.addEventListener('pointerup', end); splitter.addEventListener('pointercancel', end);
    splitter.addEventListener('dblclick', () => setSideWidth(SIDE_DEFAULT, true));
    splitter.addEventListener('keydown', (e) => {
      const cur = parseFloat(getComputedStyle(mainEl).getPropertyValue('--side-w')) || SIDE_DEFAULT, st = e.shiftKey ? 80 : 20;
      if (e.key === 'ArrowLeft') { setSideWidth(cur + st, true); e.preventDefault(); }
      if (e.key === 'ArrowRight') { setSideWidth(cur - st, true); e.preventDefault(); }
    });
    window.addEventListener('resize', () => setSideWidth(parseFloat(getComputedStyle(mainEl).getPropertyValue('--side-w')) || SIDE_DEFAULT, false));
  }

  function setMirror(want) {
    if (!!design.mirror === !!want) return;
    const cx = view.w / 2, [wx] = s2w(cx, 0);      // keep the same spot in the middle of the screen
    design.mirror = !!want; view.tx = cx - MX() * wx * view.k;
    regionImg = null; renderViewSide(); draw(); LS.set('shl.design', JSON.stringify(design));
  }
  function renderViewSide() {
    const el = $('viewSeg'); if (!el) return;
    // Classic names the cabinet's own side; Rhino names the view by where the viewer stands, so the same drawing
    // (mouth on the left) is the cabinet's left side and Rhino's Right view.
    const opts = RH() ? [['left', 'Right', "Rhino's Right view (the cabinet's mouth is on the left)"], ['right', 'Left', "Rhino's Left view"]]
      : [['left', 'Left', 'Look at the cabinet from its left side'], ['right', 'Right', 'Look at the cabinet from its right side']];
    el.innerHTML = opts.map(([k, v, tip]) => `<button class="${(design.mirror ? 'right' : 'left') === k ? 'on' : ''}" data-side="${k}" title="${tip}">${v}</button>`).join('');
    el.querySelectorAll('button').forEach((b) => b.onclick = () => setMirror(b.dataset.side === 'right'));
    markVps();
  }
  function renderSnap() {
    const el = $('snapSeg');
    el.innerHTML = Object.entries(SNAPS).map(([k, v]) => `<button class="${design.snap === k ? 'on' : ''}" data-snap="${k}" title="Snap and round to ${v.label}">${v.label}</button>`).join('');
    el.querySelectorAll('button').forEach((b) => b.onclick = () => { design.snap = b.dataset.snap; renderSnap(); draw(); refreshSide(); LS.set('shl.design', JSON.stringify(design)); });
  }

  // ================================================================ viewports and the 3-D view
  // The side-view drawing is one viewport; Top, Perspective and Front are WebGL views of the same boards extruded across
  // the cabinet width (window.Horn3D). Layouts: '2d' drawing only, '3d' one 3-D view, 'split' drawing + Perspective,
  // 'four' Rhino's 4View (Top | Perspective over Front | drawing).
  const VPS = [{ id: 'top', el: $('vpTop'), view: 'Top' }, { id: 'persp', el: $('vpPersp'), view: 'Perspective' }, { id: 'front', el: $('vpFront'), view: 'Front' }];
  VPS.forEach((v) => { v.canvas = v.el.querySelector('canvas'); v.title = v.el.querySelector('.vptitle'); v.v3 = null; v.fresh = true; v.stale = true; v.failed = false; });
  let activeVp = '2d', defLayout = '2d';   // defLayout: drawing + Perspective when there is room for both (set at start-up)
  function layoutNow() { return UI.layout || defLayout; }
  function shownVps() { const l = layoutNow(); return l === '2d' ? ['2d'] : l === '3d' ? [UI.max3d || 'persp'] : l === 'split' ? ['2d', 'persp'] : ['top', 'persp', 'front', '2d']; }
  function setLayout(l) { UI.layout = l; saveUI(); applyLayout(); }
  function applyLayout() {
    const l = layoutNow(), shown = shownVps(), vps = $('vps');
    vps.dataset.layout = l;
    vpGrid();
    $('vp2d').classList.toggle('show', shown.includes('2d'));
    for (const v of VPS) v.el.classList.toggle('show', shown.includes(v.id));
    if (!shown.includes(activeVp)) activeVp = shown[0];
    refit3d();   // the viewports change shape, so each 3-D view re-frames the model (keeping its direction)
    markVps(); renderTools();
    requestAnimationFrame(() => { resize(); if (shown.includes('2d') && fitOk()) { fit(); fitted = true; draw(); } sync3d(true); placeVpSplit(); });
  }
  /** the split layout's grid: side by side or stacked (as dragged into place, else stacked when the drawing area is
   *  narrow), which view first, and the sizes. Called by applyLayout and whenever the drawing area changes size. */
  function vpGrid() {
    const l = layoutNow(), vps = $('vps'), sp = UI.split || {};
    const col = l === 'split' && (sp.dir ? sp.dir === 'col' : $('board').clientWidth < 640), pFirst = l === 'split' && sp.first === 'persp';
    if (col) vps.dataset.stack = '1'; else delete vps.dataset.stack;
    $('vp2d').style.order = l === 'split' ? (pFirst ? 2 : 1) : ''; $('vpPersp').style.order = l === 'split' ? (pFirst ? 1 : 2) : '';
    const sizes = vpSizes();   // the drawing's share: dragged with the handle between the views (default 60 %)
    vps.style.gridTemplateColumns = l === 'split' && !col ? sizes : ''; vps.style.gridTemplateRows = l === 'split' && col ? sizes : '';
  }
  /** grid sizes for the split layout from the drawing's share of the space */
  function vpSizes() {
    const f = Math.min(0.85, Math.max(0.15, UI.split2d || 0.6)), pFirst = (UI.split || {}).first === 'persp';
    const a = pFirst ? 1 - f : f;   // share of the first pane
    return `minmax(0, ${a.toFixed(4)}fr) minmax(0, ${(1 - a).toFixed(4)}fr)`;
  }
  /** the handle between the drawing and the 3-D view: drag it to give one more room */
  let vpSplitEl = null;
  function placeVpSplit() {
    const vps = $('vps'); if (!vps) return;
    if (!vpSplitEl) {
      vpSplitEl = document.createElement('div'); vpSplitEl.id = 'vpSplit'; vpSplitEl.title = 'Drag to resize the drawing and the 3-D view (double-click: back to 60 / 40)'; vps.appendChild(vpSplitEl);
      vpSplitEl.addEventListener('pointerdown', (e) => {
        if (e.button !== 0) return; e.preventDefault(); try { vpSplitEl.setPointerCapture(e.pointerId); } catch (err) { }
        vpSplitEl.classList.add('drag'); let raf = 0;
        const move = (ev) => {
          const r = vps.getBoundingClientRect(), col = !!vps.dataset.stack, pFirst = (UI.split || {}).first === 'persp';
          const a = col ? (ev.clientY - r.top) / r.height : (ev.clientX - r.left) / r.width;   // first pane's share
          UI.split2d = Math.min(0.85, Math.max(0.15, pFirst ? 1 - a : a));
          if (col) vps.style.gridTemplateRows = vpSizes(); else vps.style.gridTemplateColumns = vpSizes();
          placeVpSplit();
          if (!raf) raf = requestAnimationFrame(() => { raf = 0; resize(); draw(); sync3d(true); });
        };
        const up = () => { vpSplitEl.removeEventListener('pointermove', move); vpSplitEl.removeEventListener('pointerup', up); vpSplitEl.classList.remove('drag'); saveUI(); resize(); draw(); sync3d(true); };
        vpSplitEl.addEventListener('pointermove', move); vpSplitEl.addEventListener('pointerup', up);
      });
      vpSplitEl.addEventListener('dblclick', () => { UI.split2d = 0.6; saveUI(); applyLayout(); });
      if (window.ResizeObserver) new ResizeObserver(() => placeVpSplit()).observe(vps);
    }
    const on = layoutNow() === 'split';
    vpSplitEl.style.display = on ? '' : 'none'; if (!on) return;
    const first = (UI.split || {}).first === 'persp' ? $('vpPersp') : $('vp2d'), r = vps.getBoundingClientRect(), f = first.getBoundingClientRect(), col = !!vps.dataset.stack;
    vpSplitEl.classList.toggle('col', col);
    if (col) Object.assign(vpSplitEl.style, { left: '0', right: '0', width: '', top: (f.bottom - r.top - 4) + 'px', height: '10px', bottom: '' });
    else Object.assign(vpSplitEl.style, { top: '0', bottom: '0', height: '', left: (f.right - r.left - 4) + 'px', width: '10px', right: '' });
  }
  /** Side view and Perspective (split layout): drag one by its name tab onto the other and drop it on that view's
   *  left / right / top / bottom half to put it on that side. A click without a drag still opens the view menu. */
  let vpDock = null, vpDockClickBlock = false;
  function vpDockStart(e, id) {
    if (e.button !== 0 || layoutNow() !== 'split') return;
    vpDock = { id, x: e.clientX, y: e.clientY, on: false, zone: null };
    const move = (ev) => {
      const d = vpDock; if (!d) return;
      if (!d.on && Math.hypot(ev.clientX - d.x, ev.clientY - d.y) < 6) return;
      d.on = true; ev.preventDefault();
      const other = d.id === '2d' ? $('vpPersp') : $('vp2d'), r = other.getBoundingClientRect();
      const inside = ev.clientX >= r.left && ev.clientX <= r.right && ev.clientY >= r.top && ev.clientY <= r.bottom;
      let ov = other.querySelector('.vpdrop'); if (!ov) { ov = document.createElement('div'); ov.className = 'vpdrop'; other.appendChild(ov); }
      if (!inside) { d.zone = null; ov.dataset.zone = ''; return; }
      const fx = (ev.clientX - r.left) / r.width, fy = (ev.clientY - r.top) / r.height;
      const dist = { left: fx, right: 1 - fx, top: fy, bottom: 1 - fy };   // the nearest edge decides
      d.zone = Object.keys(dist).reduce((a, k) => (dist[k] < dist[a] ? k : a), 'left');
      ov.dataset.zone = d.zone; ov.textContent = { left: 'Put it on the left', right: 'Put it on the right', top: 'Put it on top', bottom: 'Put it underneath' }[d.zone];
      document.body.style.cursor = 'grabbing';
    };
    const up = () => {
      document.removeEventListener('pointermove', move, true); document.removeEventListener('pointerup', up, true);
      document.querySelectorAll('.vpdrop').forEach((n) => n.remove()); document.body.style.cursor = '';
      const d = vpDock; vpDock = null; if (!d || !d.on) return;
      vpDockClickBlock = true; setTimeout(() => { vpDockClickBlock = false; }, 0);   // the drag's click doesn't open the menu
      if (!d.zone) return;
      const first = d.zone === 'left' || d.zone === 'top' ? d.id : d.id === '2d' ? 'persp' : '2d';
      UI.split = { dir: d.zone === 'left' || d.zone === 'right' ? 'row' : 'col', first };
      saveUI(); applyLayout();
    };
    document.addEventListener('pointermove', move, true); document.addEventListener('pointerup', up, true);
  }
  /** Mic and DSP panels: drag one by its name onto the other and drop it on that panel's top / bottom / left / right half */
  document.addEventListener('pointerdown', (e) => {
    const t = e.target.closest && e.target.closest('#legend2 .bartitle'); if (!t || e.button !== 0) return;
    const me = t.closest('[data-bar]'), id = me && me.dataset.bar, other = document.querySelector(`#legend2 [data-bar="${id === 'mic' ? 'dsp' : 'mic'}"]`);
    if (!id || !other) return;
    e.preventDefault();
    const d = { id, x: e.clientX, y: e.clientY, on: false, zone: null };
    const move = (ev) => {
      if (!d.on && Math.hypot(ev.clientX - d.x, ev.clientY - d.y) < 6) return;
      d.on = true; ev.preventDefault(); document.body.style.cursor = 'grabbing';
      const r = other.getBoundingClientRect(), inside = ev.clientX >= r.left && ev.clientX <= r.right && ev.clientY >= r.top && ev.clientY <= r.bottom;
      let ov = other.querySelector(':scope > .vpdrop'); if (!ov) { ov = document.createElement('div'); ov.className = 'vpdrop'; other.appendChild(ov); }
      if (!inside) { d.zone = null; ov.dataset.zone = ''; return; }
      // nearest edge, measured in pixels (the panels are wide and short, so fractions would always say top / bottom)
      const dist = { left: ev.clientX - r.left, right: r.right - ev.clientX, top: ev.clientY - r.top, bottom: r.bottom - ev.clientY };
      dist.left *= r.height / r.width * 2; dist.right *= r.height / r.width * 2;   // left / right only near the ends
      d.zone = Object.keys(dist).reduce((a, k) => (dist[k] < dist[a] ? k : a), 'top');
      ov.dataset.zone = d.zone; ov.textContent = { left: 'Put it on the left', right: 'Put it on the right', top: 'Put it above', bottom: 'Put it below' }[d.zone];
    };
    const up = () => {
      document.removeEventListener('pointermove', move, true); document.removeEventListener('pointerup', up, true);
      document.querySelectorAll('#legend2 .vpdrop').forEach((n) => n.remove()); document.body.style.cursor = '';
      if (!d.on || !d.zone) return;
      const first = d.zone === 'left' || d.zone === 'top' ? d.id : d.id === 'mic' ? 'dsp' : 'mic';
      UI.bars = { dir: d.zone === 'left' || d.zone === 'right' ? 'row' : 'col', first }; saveUI(); refreshLegend();
    };
    document.addEventListener('pointermove', move, true); document.addEventListener('pointerup', up, true);
  });
  /** Rhino: double-click a viewport title to maximise it, again to go back */
  function toggleMax(id) {
    const l = layoutNow();
    if (l === '2d' || l === '3d') { setLayout(UI.prev && UI.prev !== l ? UI.prev : 'split'); return; }
    UI.prev = l; if (id !== '2d') UI.max3d = id;
    setLayout(id === '2d' ? '2d' : '3d');
  }
  function markVps() {
    if (!design) return;
    const many = shownVps().length > 1;
    $('vp2d').classList.toggle('on', many && activeVp === '2d');
    $('vpTitle2d').textContent = (RH() ? (design.mirror ? 'Left' : 'Right') : 'Side view') + ' ▾';
    for (const v of VPS) { v.el.classList.toggle('on', many && activeVp === v.id); v.title.textContent = (v.v3 ? v.v3.cam.name : v.view) + ' ▾'; }
  }
  function setActiveVp(id) { if (activeVp === id) return; activeVp = id; markVps(); }
  function ensure3d(v) {
    if (v.v3 || v.failed) return v.v3;
    try { v.v3 = window.Horn3D ? window.Horn3D.create(v.canvas) : null; } catch (e) { console.error(e); v.v3 = null; }
    if (!v.v3) { v.failed = true; const m = document.createElement('div'); m.className = 'vpmsg'; m.textContent = 'The 3-D view needs WebGL, which is switched off or unavailable in this browser.'; v.el.appendChild(m); return null; }
    v.v3.setView(v.view); attach3d(v);
    return v.v3;
  }
  const col01 = (hex) => rgbArr(hex).map((q) => q / 255);
  /** every board, the two side panels and the drivers as meshes for the 3-D views */
  function scene3d() {
    const H3 = window.Horn3D, W = design.W, t = design.t, objs = [];
    const wood = col01(design.material === 'mdf' ? C.mdf : C.birch), edge = col01(design.material === 'mdf' ? C['mdf-edge'] : C['birch-edge']);
    const dark = rgbArr(C.bg).reduce((a, q) => a + q, 0) < 380;
    const drvBody = dark ? [0.46, 0.47, 0.5] : [0.3, 0.31, 0.33], drvCone = dark ? [0.2, 0.2, 0.22] : [0.13, 0.13, 0.14], drvEdge = dark ? [0.8, 0.82, 0.85] : [0.08, 0.08, 0.09];
    try { HG.computeJoints(design); } catch (e) { }
    // d.n drivers sit side by side across the width when they fit, otherwise one is drawn in the middle
    const across = (d) => { const n = Math.max(1, Math.round(d.n || 1)), m = n * driverDims(d.key).outer <= W + 0.5 ? n : 1; return Array.from({ length: m }, (_, i) => W * (i + 0.5) / m); };
    const holes = new Map();
    /** a driver's cutout: round, or a horn's rectangle (rs along the board, rx across) */
    const holeOf = (d, cx) => { const hn = hornFor(d); if (isCD(specOf(d.key))) return hn ? { x: d.x, y: d.y, cx, r: Math.max(hn.cutW, hn.cutH) / 2, rect: true, rs: (d.hrot ? hn.cutW : hn.cutH) / 2, rx: (d.hrot ? hn.cutH : hn.cutW) / 2 } : { x: d.x, y: d.y, cx, r: ((specOf(d.key) || {}).Exit || 25) / 2 + 6 }; return { x: d.x, y: d.y, cx, r: driverDims(d.key).cutout / 2 }; };
    for (const d of design.drivers) {
      if (!d.mount) continue;
      for (const cx of across(d)) { if (!holes.has(d.mount.pid)) holes.set(d.mount.pid, []); holes.get(d.mount.pid).push(holeOf(d, cx)); }
    }
    const pts = [];
    for (const p of design.panels) {
      const q = HG.panelQuad(p, t).map((v) => [v.x, v.y]); pts.push(...q);
      const hs = holes.get(p.id);
      for (const o of copyOffsets3(design)) objs.push({ key: p.arc ? 'arc:' + p.arc : 'panel:' + p.id, mesh: H3.board(q, o, W + o, hs && hs.map((h) => ({ ...h, cx: h.cx + o }))), color: p.fabric ? col01(C.muted) : wood, edge, ...(p.fabric ? { alpha: 0.25 } : {}), sel: p.arc ? isSel('arc', p.arc) : isSel('panel', p.id) });
    }
    if (pts.length >= 3 && UI.sides !== 'hide') {   // side panels: the outline around all the boards
      const hl = H3.hull(pts);
      if (hl.length >= 3) for (const o of copyOffsets3(design)) for (const [k, x0, x1] of [['side:a', -t, 0], ['side:b', W, W + t]]) objs.push({ key: k, mesh: H3.prism(hl, x0 + o, x1 + o), color: wood, edge, alpha: UI.sides === 'ghost' ? 0.13 : 1, nopick: true });
    }
    /** a compression driver on its horn in 3-D: the flange, the body lofted from the cutout to the collar, the flare inside
     *  lofted from the round throat to the mouth, the collar and the driver behind (sections: superellipses, round to square) */
    const cdMesh = (d, loc, cx, body, cone) => {
      const hn = loc.horn, L = Math.hypot(d.nx, d.ny) || 1, nx = d.nx / L, ny = d.ny / L, ux = ny, uy = -nx, t = design.t;
      const P = (a, u, v) => [cx + a, d.x + ux * u + nx * v, d.y + uy * u + ny * v];   // a across the width, u up the board, v out of its face
      const drvProf = [[0, loc.vThroat]].concat(loc.prof.slice(loc.prof.findIndex((q) => q[1] <= loc.vThroat && q[0] >= loc.Rd - 1e-6)));
      body.add(H3.revolve(drvProf, [d.x, d.y], [d.nx, d.ny], cx));   // the driver
      if (!hn) { body.add(H3.revolve([[loc.rc + 6, t / 2], [loc.rc + 6, loc.vThroat]], [d.x, d.y], [d.nx, d.ny], cx)); return; }
      const sw = (q) => (d.hrot ? [q[1], q[0]] : q);   // [across, up] half-sizes
      const [fa, fu] = sw([hn.flangeW / 2, hn.flangeH / 2]), [ma, mu] = sw([hn.mouthW / 2, hn.mouthH / 2]), [ca, cu] = sw([hn.cutW / 2, hn.cutH / 2]);
      const N = 32, ring = (a, u, p, v) => Array.from({ length: N }, (_, i) => { const th = i / N * 2 * Math.PI, c0 = Math.cos(th), s0 = Math.sin(th); return P(a * Math.sign(c0) * Math.pow(Math.abs(c0), 2 / p), u * Math.sign(s0) * Math.pow(Math.abs(s0), 2 / p), v); });
      const loft = (m, rings, rims) => { for (let k = 0; k < rings.length - 1; k++) for (let i = 0; i < N; i++) { const j = (i + 1) % N; m.quad(rings[k][i], rings[k][j], rings[k + 1][j], rings[k + 1][i]); } for (const k of rims) for (let i = 0; i < N; i++) m.line(rings[k][i], rings[k][(i + 1) % N]); };
      // flange: a frame from the board face to the mouth plane
      const fr = [P(-fa, -fu, 0), P(fa, -fu, 0), P(fa, fu, 0), P(-fa, fu, 0)], fo = (q, v) => [q[0], q[1] + nx * v, q[2] + ny * v];
      const ff = fr.map((q) => fo(q, loc.vm)), fb = fr.map((q) => fo(q, t / 2)), mi = [P(-ma, -mu, loc.vm), P(ma, -mu, loc.vm), P(ma, mu, loc.vm), P(-ma, mu, loc.vm)];
      for (let i = 0; i < 4; i++) { const j = (i + 1) % 4; body.quad(ff[i], ff[j], mi[j], mi[i]); body.quad(fb[i], fb[j], ff[j], ff[i]); body.line(ff[i], ff[j]); body.line(fb[i], fb[j]); body.line(ff[i], fb[i]); body.line(mi[i], mi[j]); }
      // the body behind the board, from the cutout to the collar
      const rc = (hn.collar || 50) / 2, vB = loc.vThroat + (hn.collarL || 40), outer = [];
      for (let k = 0; k <= 8; k++) { const a = k / 8, s = Math.pow(1 - a, 1.8); outer.push(ring(rc + (ca - rc) * s, rc + (cu - rc) * s, 2 + 8 * s, t / 2 + (vB - t / 2) * a)); }
      loft(body, outer, [0, 8]);
      body.add(H3.revolve([[rc, vB], [rc, loc.vThroat], [loc.rc, loc.vThroat]], [d.x, d.y], [d.nx, d.ny], cx));   // collar
      // the flare inside: area exponential, round at the throat, the mouth's shape at the mouth
      const vF = loc.vm - hn.L, inner = [];
      for (let k = 0; k <= 12; k++) { const a = k / 12, p = HG.hornProfile(hn, hn.L * a), [aa, u] = sw([p.w, p.h]); inner.push(ring(aa, u, 2 + 8 * Math.pow(a, 0.7), vF + hn.L * a)); }
      loft(cone, inner, [0]);
    };
    /** one driver's 3-D body and cone at the given positions across the width (reads `design` for board thickness and custom drivers) */
    const drvMesh = (d, xs) => {
      const loc = driverLocal(d), body = new H3.Mesh(), cone = new H3.Mesh(), c = [d.x, d.y], n = [d.nx, d.ny];
      if (loc.prof) { for (const cx of xs) cdMesh(d, loc, cx, body, cone); return { body, cone }; }
      const cz0 = loc.cone[0][1], cz1 = loc.cone[2][1], r0 = loc.cone[1][0], r1 = loc.cone[2][0], rin = loc.dm.cutout / 2;
      for (const cx of xs) {
        if (loc.outline) { const pr = loc.outline.slice(0, loc.outline.length / 2); body.add(H3.revolve(pr.concat([[0, pr[pr.length - 1][1]]]), c, n, cx)); }
        else {
          const f0 = loc.flange[0][1], f1 = loc.flange[2][1];
          body.add(H3.revolve([[rin, f0], [loc.R, f0], [loc.R, f1], [rin, f1]], c, n, cx));
          body.add(H3.revolve([[rin, loc.basket[0][1]], [loc.basket[2][0], loc.basket[2][1]]], c, n, cx));
          body.add(H3.revolve([[0, loc.magnet[0][1]], [loc.rm, loc.magnet[0][1]], [loc.rm, loc.magnet[2][1]], [0, loc.magnet[2][1]]], c, n, cx));
        }
        if (rin > r0) body.add(H3.revolve([[rin, cz0], [r0, cz0]], c, n, cx));                              // surround
        cone.add(H3.revolve([[r0, cz0], [r1, cz1], [0, cz1 + (cz0 - cz1) * 0.25]], c, n, cx));             // cone + dust cap
      }
      return { body, cone };
    };
    for (const o of otherCabs()) {   // the project's other cabinets, see-through, centred on the same middle plane, with their drivers
      const off = (W - (o.d.W || W)) / 2 + ((room && room.side) || 1) * (cabZ(o.d) - cabZ(design)), w2 = o.d.W || W, t2 = o.d.t || t, all = [], keep = design, holes2 = new Map(), meshes = [];
      design = o.d;   // driver sizes and board thickness are that cabinet's
      try {
        for (const d of o.d.drivers || []) {
          const dm = driverDims(d.key), n = Math.max(1, Math.round(d.n || 1)), m = n * dm.outer <= w2 + 0.5 ? n : 1;
          const xs = copyOffsets3(o.d).flatMap((oc) => Array.from({ length: m }, (_, i) => off + oc + w2 * (i + 0.5) / m));
          if (d.mount) for (const cx of xs) { if (!holes2.has(d.mount.pid)) holes2.set(d.mount.pid, []); holes2.get(d.mount.pid).push(holeOf(d, cx)); }
          meshes.push(drvMesh(d, xs));
        }
      } catch (e) { console.warn('other cabinet drivers', e); } finally { design = keep; }
      const ocs = copyOffsets3(o.d);
      o.quads.forEach((q0, k) => { const q = q0.map((v) => [v.x, v.y]); all.push(...q); const pid = o.d.panels[k] && o.d.panels[k].id, hs = holes2.get(pid);
        for (const oc of ocs) objs.push({ key: 'other:' + o.i, mesh: H3.board(q, off + oc, off + w2 + oc, hs && hs.filter((h) => h.cx > off + oc && h.cx < off + oc + w2)), color: wood, edge, alpha: 0.35, nopick: true }); });
      if (all.length >= 3 && UI.sides !== 'hide') { const hl = H3.hull(all); if (hl.length >= 3) for (const oc of ocs) for (const [x0, x1] of [[off - t2, off], [off + w2, off + w2 + t2]]) objs.push({ key: 'other:' + o.i, mesh: H3.prism(hl, x0 + oc, x1 + oc), color: wood, edge, alpha: 0.18, nopick: true }); }
      for (const g of meshes) { objs.push({ key: 'other:' + o.i, mesh: g.body, color: drvBody, edge: drvEdge, alpha: 0.5, nopick: true }); objs.push({ key: 'other:' + o.i, mesh: g.cone, color: drvCone, edge: drvEdge, alpha: 0.5, nopick: true }); }
    }
    for (const d of design.drivers) {
      const { body, cone } = drvMesh(d, copyOffsets3(design).flatMap((o) => across(d).map((x) => x + o)));
      const s = isSel('driver', d.id);
      objs.push({ key: 'driver:' + d.id, mesh: body, color: drvBody, edge: drvEdge, sel: s });
      objs.push({ key: 'driver:' + d.id, mesh: cone, color: drvCone, edge: drvEdge, sel: s });
    }
    // rotation (tilt, then turn) of each cabinet's meshes, every copy about its own centre
    {
      const sd3 = (room && room.side) || 1;
      const rot3 = (mesh, Rs, centres) => {   // Rs[k]: copy k's rotation (null: leave it)
        const f = (arr, stride, withN) => {
          for (let i = 0; i < arr.length; i += stride) {
            const X = arr[i], k = centres.reduce((b, c, j) => (Math.abs(X - c) < Math.abs(X - centres[b]) ? j : b), 0), Xc = centres[k], R = Rs[k];
            if (!R) continue;
            const p = rotPt(R, arr[i + 1], arr[i + 2], (X - Xc) / sd3);
            arr[i] = Xc + sd3 * p.z; arr[i + 1] = p.x; arr[i + 2] = p.y;
            if (withN) { const n = rotPt({ px: 0, py: 0, ct: R.ct, st: R.st, cp: R.cp, sp: R.sp }, arr[i + 4], arr[i + 5], arr[i + 3] / sd3); arr[i + 3] = sd3 * n.z; arr[i + 4] = n.x; arr[i + 5] = n.y; }
          }
        };
        f(mesh.t, 6, true); f(mesh.l, 3, false);
      };
      const Ra = copyOffsets(design).map((_, k) => cabRot(design, k)), ca = copyOffsets3(design).map((o) => o + W / 2);
      if (Ra.some(Boolean)) for (const ob of objs) if (/^(panel|arc|side|driver):/.test(ob.key)) rot3(ob.mesh, Ra, ca);
      if (design.hidden) for (const ob of objs) if (/^(panel|arc|side|driver):/.test(ob.key)) ob.alpha = Math.min(ob.alpha == null ? 1 : ob.alpha, 0.15);
      proj.cabs.forEach((d, i) => {
        if (i === proj.active || !d) return;
        const Rs = copyOffsets(d).map((_, k) => cabRot(d, k)); if (!Rs.some(Boolean)) return;
        const w2 = d.W || W, off = (W - w2) / 2 + sd3 * (cabZ(d) - cabZ(design)), cs = copyOffsets3(d).map((oc) => off + oc + w2 / 2);
        for (const ob of objs) if (ob.key === 'other:' + i) rot3(ob.mesh, Rs, cs);
      });
    }
    // the room the mic hears: floor, ceiling, back wall and side walls as faint slabs (open at the front, 1.5 m past
    // the mic), and the mic itself. Across the width, the cabinets' middle plane is W / 2; + is toward the right-hand
    // wall as you face the speakers from the mic. Left out of the camera's framing so the cabinets stay in view.
    if (micOn() && room) {
      const rm = room, mc = proj.mic, sd = rm.side || 1, T = 20, mid = W / 2;
      const zx = (z) => mid + sd * (z - cabZ(design));                  // room sideways position -> 3-D across-width
      npcZX = zx; objs.push(...npcObjs(zx));
      const zL = zx(-rm.Wr / 2), zR = zx(rm.Wr / 2), za = Math.min(zL, zR), zb = Math.max(zL, zR);
      const across = rm.sides ? [za, zb] : [mid - Math.max(rm.Wr / 2, 2000), mid + Math.max(rm.Wr / 2, 2000)];
      const xb = rm.xw, xf = isFinite(rm.xf) ? rm.xf : sd > 0 ? Math.min(mc.x, rm.x0) - 1500 : Math.max(mc.x, rm.x1) + 1500;   // to the furthest object
      const yTop = rm.ceil ? rm.yc : rm.yf + 3000;
      const rect = (x0, x1, y0, y1) => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
      const room3 = col01(C.muted), roomEdge = col01(C.muted);
      const slab = (poly, a0, a1, alpha) => objs.push({ key: 'room', mesh: H3.prism(poly, a0, a1), color: room3, edge: roomEdge, alpha, nopick: true, nofit: true });
      if (rm.floor) slab(rect(xf, xb, rm.yf - T, rm.yf), across[0], across[1], 0.16);
      if (rm.ceil) slab(rect(xf, xb, rm.yc, rm.yc + T), across[0], across[1], 0.06);
      if (rm.wall) slab(rect(xb, xb + sd * T, rm.yf, yTop), across[0], across[1], 0.08);
      if (rm.sides) { slab(rect(xf, xb, rm.yf, yTop), za - T, za, 0.06); slab(rect(xf, xb, rm.yf, yTop), zb, zb + T, 0.06); }
      for (const q of rm.panels || []) {   // acoustic panels
        if (q.derived) continue;
        const ox = (o) => xb - sd * o, pc = col01(KIND(q).col), slab3 = (poly, a0, a1) => {
          const mesh = H3.prism(poly, a0, a1);
          if (q._rot) {   // tilted / turned copy: rotate about its centre (3-D across = room z)
            const M = q._box.M, c = q._box.c, A0 = zx(0), kz = zx(1) - zx(0), mv = (v) => [0, 1, 2].map((k) => M[k][0] * v[0] + M[k][1] * v[1] + M[k][2] * v[2]);
            const f = (arr, stride, withN) => { for (let i = 0; i < arr.length; i += stride) {
              const p = mv([arr[i + 1] - c[0], arr[i + 2] - c[1], (arr[i] - A0) / kz - c[2]]);
              arr[i + 1] = c[0] + p[0]; arr[i + 2] = c[1] + p[1]; arr[i] = A0 + kz * (c[2] + p[2]);
              if (withN) { const n = mv([arr[i + 4], arr[i + 5], arr[i + 3] / kz]); arr[i + 4] = n[0]; arr[i + 5] = n[1]; arr[i + 3] = kz * n[2]; }
            } };
            f(mesh.t, 6, true); f(mesh.l, 3, false);
          }
          objs.push({ key: 'room', mesh, color: pc, edge: pc, alpha: 0.55, nopick: true, nofit: true });
        };
        if (q.part === 'seat') continue;   // drawn with its back, as one L
        if (q.part === 'back') {
          const st = rm.panels.find((p) => p.grp === q.grp && p.part === 'seat'), b = q._box; if (!st) continue;
          const L = couchL(b, st._box, q.wall, sd), A0 = zx(0), kz = zx(1) - zx(0);
          let mesh;
          if (L.ax === 0) { const a = zx(b.z0), c = zx(b.z1); mesh = H3.prism(L.poly, Math.min(a, c), Math.max(a, c)); }
          else {   // a side wall: the L is across the room (z); extrude along x, then put z into the 3-D across slot
            mesh = H3.prism(L.poly, Math.min(b.x0, st._box.x0), Math.max(b.x1, st._box.x1));
            const sw = (arr, stride, withN) => { for (let i = 0; i < arr.length; i += stride) {
              const x = arr[i], z = arr[i + 1]; arr[i] = A0 + kz * z; arr[i + 1] = x;
              if (withN) { const nx = arr[i + 3], nz = arr[i + 4]; arr[i + 3] = kz * nz; arr[i + 4] = nx; }
            } };
            sw(mesh.t, 6, true); sw(mesh.l, 3, false);
          }
          if (q._rot) {   // a turned couch: about its centre
            const M = b.M, c = b.c, mv = (v) => [0, 1, 2].map((k) => M[k][0] * v[0] + M[k][1] * v[1] + M[k][2] * v[2]);
            const f = (arr, stride, withN) => { for (let i = 0; i < arr.length; i += stride) {
              const p = mv([arr[i + 1] - c[0], arr[i + 2] - c[1], (arr[i] - A0) / kz - c[2]]);
              arr[i + 1] = c[0] + p[0]; arr[i + 2] = c[1] + p[1]; arr[i] = A0 + kz * (c[2] + p[2]);
              if (withN) { const n = mv([arr[i + 4], arr[i + 5], arr[i + 3] / kz]); arr[i + 4] = n[0]; arr[i + 5] = n[1]; arr[i + 3] = kz * n[2]; }
            } };
            f(mesh.t, 6, true); f(mesh.l, 3, false);
          }
          objs.push({ key: 'room', mesh, color: pc, edge: pc, alpha: 0.55, nopick: true, nofit: true });
          continue;
        }
        if (q._box) { const b = q._box, a = zx(b.z0), c = zx(b.z1); slab3(rect(b.x0, b.x1, b.y0, b.y1), Math.min(a, c), Math.max(a, c)); continue; }
        const ac = (u) => [Math.min(zx(u - q.w / 2), zx(u + q.w / 2)), Math.max(zx(u - q.w / 2), zx(u + q.w / 2))];
        if (q.surf === 'back') { const [a, b] = ac(q.u); slab3(rect(Math.min(xb, xb - sd * q.d), Math.max(xb, xb - sd * q.d), rm.yf + q.v - q.h / 2, rm.yf + q.v + q.h / 2), a, b); }
        else if (q.surf === 'ceil' || q.surf === 'floor') { const [a, b] = ac(q.u), y0 = q.surf === 'ceil' ? rm.yc - q.d : rm.yf; slab3(rect(Math.min(ox(q.v - q.h / 2), ox(q.v + q.h / 2)), Math.max(ox(q.v - q.h / 2), ox(q.v + q.h / 2)), y0, y0 + q.d), a, b); }
        else { const zw = q.surf === 'left' ? -rm.Wr / 2 : rm.Wr / 2, zi = q.surf === 'left' ? zw + q.d : zw - q.d, a = Math.min(zx(zw), zx(zi)), b = Math.max(zx(zw), zx(zi));
          slab3(rect(Math.min(ox(q.u - q.w / 2), ox(q.u + q.w / 2)), Math.max(ox(q.u - q.w / 2), ox(q.u + q.w / 2)), rm.yf + q.v - q.h / 2, rm.yf + q.v + q.h / 2), a, b); }
      }
      // the mic: a small orange block on a thin stand down to the floor (and the volume it averages over)
      const mz = zx(micZAbs()), micCol = col01(MICC);
      if (volOn()) {
        const v = mc.vol, into = -(rm.side || 1), sz = cabZ(subCab()), xa = rm.xw + into * v.d[0], xb2 = rm.xw + into * v.d[1], za = zx(sz + v.z[0]), zb2 = zx(sz + v.z[1]);
        objs.push({ key: 'mic', mesh: H3.prism(rect(Math.min(xa, xb2), Math.max(xa, xb2), rm.yf + v.h[0], rm.yf + v.h[1]), Math.min(za, zb2), Math.max(za, zb2) + 0.01), color: micCol, edge: micCol, alpha: 0.14, nopick: true, nofit: true });
      }
      const aim = micAim(), z0 = micZAbs(), WM = (o) => [zx(z0 + o[0 + 2]), mc.x + o[0], mc.y + o[1]];   // room offsets (x, y, z) from the mic -> 3-D
      const nv = (a) => { const l = Math.hypot(...a) || 1; return a.map((q) => q / l); }, cr = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
      if (danceOn()) { /* Dancing sim: no fixed mic, the NPCs' ears are the mics */ } else if (!aim) {   // omni (and the averages): a sphere
        const m = new H3.Mesh(), c = WM([0, 0, 0]), R = 55, NA = 20, NB = 10, P = (i, k) => { const th = i / NA * 2 * Math.PI, ph = k / NB * Math.PI; return [c[0] + R * Math.sin(ph) * Math.cos(th), c[1] + R * Math.sin(ph) * Math.sin(th), c[2] + R * Math.cos(ph)]; };
        for (let k = 0; k < NB; k++) for (let i = 0; i < NA; i++) { const a = P(i, k), b = P(i + 1, k), d = P(i, k + 1), e = P(i + 1, k + 1); if (k) m.tri(a, d, b); if (k < NB - 1) m.tri(b, d, e); }
        for (let i = 0; i < NA; i++) m.line(P(i, NB / 2), P(i + 1, NB / 2));   // its equator
        objs.push({ key: 'mic', mesh: m, color: micCol, edge: micCol, nopick: true, nofit: true });
      } else {   // cardioid: an arrow along the aim
        const m = new H3.Mesh();
        const p0 = WM(aim.map((q) => -30 * q)), p1 = WM(aim.map((q) => 120 * q)), p2 = WM(aim.map((q) => 300 * q)), dv = nv([p2[0] - p0[0], p2[1] - p0[1], p2[2] - p0[2]]);
        const e1 = nv(cr(dv, Math.abs(dv[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0])), e2 = nv(cr(dv, e1)), N = 18;
        const ring = (c, r) => Array.from({ length: N }, (_, i) => { const t = i / N * 2 * Math.PI; return [0, 1, 2].map((k) => c[k] + r * (Math.cos(t) * e1[k] + Math.sin(t) * e2[k])); });
        const s0 = ring(p0, 20), s1 = ring(p1, 20), h1 = ring(p1, 55);
        for (let i = 0; i < N; i++) {
          const j = (i + 1) % N;
          m.quad(s0[i], s0[j], s1[j], s1[i]); m.tri(p0, s0[j], s0[i]);   // the shaft and its back end
          m.tri(p2, h1[i], h1[j]); m.tri(p1, h1[j], h1[i]);             // the head and its base
          m.line(h1[i], h1[j]); m.line(s0[i], s0[j]);
        }
        objs.push({ key: 'mic', mesh: m, color: micCol, edge: micCol, nopick: true, nofit: true });
      }
    }
    return objs;
  }
  let sig3 = '', raf3 = 0;
  /** redraw the visible 3-D views when the boards, drivers, selection or display settings changed (force = always) */
  function sync3d(force) {
    if (!design || layoutNow() === '2d') return;
    if (force) sig3 = '';
    if (raf3) return;
    raf3 = requestAnimationFrame(() => { raf3 = 0; sync3dNow(); });
  }
  function sync3dNow() {
    const shown = shownVps().filter((id) => id !== '2d'); if (!design || !shown.length) return;
    const sig = JSON.stringify([proj.npcs || 0, micOn() ? [proj.mic, room] : 0, proj.cabs.map((d, i) => (i === proj.active ? 0 : [d.panels, d.W, d.t, d.drivers, d.copies, d.copyGap, d.off, d.tilt, d.turn, d.pans, d.hidden])), design.hidden, design.panels, design.drivers, design.copies, design.copyGap, design.off, design.tilt, design.turn, design.pans, design.drivers.map((d) => { const m = driverDims(d.key); return [m.outer, m.depth, m.cutout]; }), design.W, design.t, design.material, sel, UI.mode3d, UI.sides, C.bg, C.accent, unit()]);
    const dirty = sig !== sig3; sig3 = sig;
    if (dirty) VPS.forEach((v) => { v.stale = true; });
    let objs = null;
    for (const v of VPS) {
      if (!shown.includes(v.id)) continue;
      const g = ensure3d(v); if (!g) continue;
      if (v.stale) { objs = objs || scene3d(); g.mode = UI.mode3d; g.setScene(objs, { bg: col01(C.bg), grid: col01(C.grid2), sel: col01(C.accent), gridStep: isIn() ? 152.4 : 100 }); v.stale = false; }
      if (v.fresh) { g.fit(); v.fresh = false; }
      if ((proj.npcs || []).length && g.setLive) g.setLive('npc', npcObjs(npcZX));   // the dancers at this frame
      g.render();
    }
  }
  const refit3d = () => VPS.forEach((v) => { v.fresh = true; });
  function pick3d(key, q) {
    const picking = RH() && !!(cmd && cmd.step && cmd.step.select);
    if (!key) { if (!q.add && !q.sub && !picking && sel.length) { sel = []; refreshSide(); draw(); } return; }
    const [t, id] = key.split(':'), it = { t, id: +id };
    if (q.sub) sel = sel.filter((s) => !(s.t === it.t && s.id === it.id));
    else if (q.add || picking) { if (!isSel(it.t, it.id)) sel = [...sel, it]; }
    else sel = [it];
    refreshSide(); draw();
  }
  /** Mouse in a 3-D view. Rhino: right-drag rotates a perspective view and pans a parallel one, Shift + right-drag pans,
   *  Ctrl + right-drag zooms, Ctrl + Shift + right-drag rotates, the wheel zooms, a click selects (Shift adds, Ctrl
   *  removes). Classic also rotates with a left-drag. */
  function attach3d(v) {
    const c = v.canvas, g = v.v3; let d = null;
    const at = (e) => { const r = c.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
    c.addEventListener('contextmenu', (e) => e.preventDefault());
    c.addEventListener('pointerdown', (e) => {
      try { c.setPointerCapture(e.pointerId); } catch (err) { }
      closeCtx(); setActiveVp(v.id);
      const [x, y] = at(e), ctrl = e.ctrlKey || e.metaKey;
      let mode = 'pick';
      if (e.button === 1) mode = 'pan';
      else if (e.button === 2 || !RH()) mode = e.shiftKey && ctrl ? 'orbit' : e.shiftKey ? 'pan' : ctrl ? 'zoom' : (g.cam.ortho && e.button === 2) ? 'pan' : 'orbit';
      d = { x, y, x0: x, y0: y, mode, button: e.button, moved: false, add: e.shiftKey, sub: ctrl };
    });
    c.addEventListener('pointermove', (e) => {
      if (!d) return;
      const [x, y] = at(e);
      if (!d.moved && hyp(x - d.x0, y - d.y0) < 4) return;
      const dx = x - d.x, dy = y - d.y; d.x = x; d.y = y; d.moved = true;
      if (d.mode === 'orbit') g.orbit(dx, dy); else if (d.mode === 'pan') g.pan(dx, dy); else if (d.mode === 'zoom') g.zoom(Math.exp(dy * 0.006), d.x0, d.y0); else return;
      g.render();
    });
    c.addEventListener('pointerup', () => {
      if (!d) return;
      const q = d; d = null;
      if (q.moved) return;
      if (q.button === 0) pick3d(g.pick(q.x0, q.y0), q);
      else if (q.button === 2 && RH()) rhRightClick();
    });
    c.addEventListener('pointercancel', () => { d = null; });
    c.addEventListener('wheel', (e) => { e.preventDefault(); const [x, y] = at(e); g.zoom(Math.exp(e.deltaY * 0.0015), x, y); g.render(); }, { passive: false });
  }
  function setMode3d(m) { UI.mode3d = m; saveUI(); sync3d(true); }
  function setSides(s) { UI.sides = s; saveUI(); sync3d(true); }
  /** set the active viewport's view the way Rhino's Top / Front / Right / Perspective commands do */
  function setViewCmd(name) {
    if (activeVp === '2d') {
      if (name === 'Right' || name === 'Left') setMirror(name === 'Left');
      else echo(`The drawing is always a side view (Right or Left). Click a 3-D viewport first, then ${name}.`);
      return;
    }
    const v = VPS.find((q) => q.id === activeVp);
    if (v && v.v3) { v.v3.setView(name); v.v3.render(); markVps(); }
  }
  function popMenu(host, items) {
    closeCtx();
    ctxEl = document.createElement('div'); ctxEl.className = 'ctxmenu'; ctxEl.setAttribute('role', 'menu');
    ctxEl.innerHTML = items.map((it, i) => (it.head ? `<div class="ctxhead">${esc(it.head)}</div>` : `<button role="menuitem" data-i="${i}">${it.on == null ? '' : it.on ? '● ' : '○ '}${esc(it.label)}</button>`)).join('');
    ctxEl.style.left = '6px'; ctxEl.style.top = '30px'; ctxEl.style.maxHeight = Math.max(120, host.clientHeight - 40) + 'px'; ctxEl.style.overflowY = 'auto';
    host.appendChild(ctxEl);
    ctxEl.querySelectorAll('button').forEach((b) => b.onclick = () => { const it = items[+b.dataset.i]; closeCtx(); it.run(); });
  }
  function vpMenu(id) {
    setActiveVp(id);
    const l = layoutNow(), single = l === '2d' || l === '3d';
    const lay = [{ head: 'Layout' }, { label: single ? 'Restore the other viewports' : 'Maximise this viewport', run: () => toggleMax(id) },
      { label: 'Drawing + Perspective', on: l === 'split', run: () => setLayout('split') }, { label: '4 viewports (4View)', on: l === 'four', run: () => setLayout('four') },
      { label: 'Drawing only', on: l === '2d', run: () => setLayout('2d') }, { label: 'Zoom extents (ZE)', run: () => zoomExtents(false) }];
    if (id === '2d') {
      popMenu($('vp2d'), [{ head: 'View' }, { label: RH() ? 'Right' : "Cabinet's left side", on: !design.mirror, run: () => setMirror(false) }, { label: RH() ? 'Left' : "Cabinet's right side", on: !!design.mirror, run: () => setMirror(true) }, ...lay]);
      return;
    }
    const v = VPS.find((q) => q.id === id), name = v.v3 ? v.v3.cam.name : v.view;
    popMenu(v.el, [{ head: 'Display' }, ...[['wireframe', 'Wireframe'], ['shaded', 'Shaded'], ['ghosted', 'Ghosted']].map(([k, lb]) => ({ label: lb, on: UI.mode3d === k, run: () => setMode3d(k) })),
      { head: 'Side panels' }, ...[['show', 'Solid'], ['ghost', 'See-through'], ['hide', 'Hidden']].map(([k, lb]) => ({ label: lb, on: UI.sides === k, run: () => setSides(k) })),
      { head: 'View' }, ...['Perspective', 'Top', 'Front', 'Right', 'Left', 'Back'].map((n) => ({ label: n, on: name === n, run: () => { setActiveVp(id); setViewCmd(n); } })), ...lay]);
  }
  function initVps() {
    for (const [id, tEl] of [['2d', $('vpTitle2d')], ['persp', VPS.find((v) => v.id === 'persp').title]]) tEl.addEventListener('pointerdown', (e) => vpDockStart(e, id));
    $('vpTitle2d').onclick = () => { if (vpDockClickBlock) { vpDockClickBlock = false; return; } vpMenu('2d'); }; $('vpTitle2d').ondblclick = () => { closeCtx(); toggleMax('2d'); };
    for (const v of VPS) {
      v.title.onclick = () => { if (vpDockClickBlock) { vpDockClickBlock = false; return; } vpMenu(v.id); }; v.title.ondblclick = () => { closeCtx(); toggleMax(v.id); };
      new ResizeObserver(() => { if (!v.v3 || !v.el.classList.contains('show')) return; if (v.v3.cam.auto) v.v3.fit(); v.v3.render(); }).observe(v.el);   // still framed as fitted: keep it framed
    }
    new ResizeObserver(() => {   // the drawing area changed size (side panel dragged, window resized): re-lay the views
      const vps = $('vps'), was = !!vps.dataset.stack; vpGrid();
      if (was !== !!vps.dataset.stack) { resize(); draw(); sync3d(true); }
      placeVpSplit();
    }).observe($('board'));
  }

  // ================================================================ Rhino-style command line
  // Type a command name or alias (M, Co, Ro, Mi, L, ZS, ZE ...) and press Enter or Space. While a command asks for a
  // point: click, or type x,y (absolute), r x,y or @x,y (relative), d<a (polar), a distance, or <angle. Enter, Space
  // and a right-click repeat the last command; Esc cancels. Grid Snap / Ortho / Osnap are on the status bar.
  const cmdIn = $('cmdIn'), hist = [], CMD = {}, ALIAS = {};
  let lastPt = null, acItems = [], acHi = 0;
  function def(name, aliases, help, run, o) { CMD[name] = Object.assign({ name, aliases, help, run }, o || {}); for (const a of aliases) ALIAS[a] = name; }
  function echo(t) { hist.push(t); if (hist.length > 60) hist.shift(); const el = $('cmdHist'); if (el) el.innerHTML = hist.slice(-2).map((l) => `<div>${esc(l)}</div>`).join(''); }
  function showPrompt() {
    const st = cmd && cmd.step, el = $('cmdPrompt');
    if (el) el.textContent = st ? (typeof st.prompt === 'function' ? st.prompt() : st.prompt) + ':' : 'Command:';
    markTool();
  }
  const cmdWantsPoint = () => !!(cmd && cmd.step && cmd.step.onPoint && !cmd.step.select);
  /** next prompt of the running command. o.from = anchor for Ortho and typed distances, o.rel = base for relative
   *  coordinates, o.live(cur) / o.preview(cur) = feedback while the pointer moves, o.onNumber, o.opts = { Name: fn }. */
  function ask(prompt, onPoint, o = {}) {
    cmd.step = { prompt, onPoint, from: o.from || null, rel: o.rel || o.from || null, live: o.live || null, preview: o.preview || null, onNumber: o.onNumber || null, opts: o.opts || null, onEnter: o.onEnter || null, select: !!o.select, snapOpt: o.snapOpt || null };
    cmd.cur = null; rh.dist = rh.ang = null; showPrompt(); draw();
  }
  function endCmd(msg) { cmd = null; rh.dist = rh.ang = null; draft = null; snapInfo = null; showPrompt(); if (msg) echo(msg); draw(); }
  function cmdCancel(quiet) { if (!cmd) return false; endCmd(quiet ? null : 'Cancelled.'); return true; }
  function runCmd(name) {
    const c = CMD[name]; if (!c) return;
    echo('Command: ' + name);
    if (c.transparent) { c.run({ flags: {} }); return; }   // zooms, views and toggles run inside another command, as in Rhino
    if (cmd) endCmd();
    if (tool !== 'select') { tool = 'select'; draft = null; renderTools(); $('hint').textContent = hintOf('select'); }
    if (!c.norepeat) lastCmd = name;
    cmd = { name, flags: {}, cur: null, step: null };
    c.run(cmd);
    if (cmd && !cmd.step) cmd = null;
    showPrompt(); draw();
  }
  function cmdPoint(wx, wy) { const st = cmd.step; return snap(wx, wy, { ...(st.snapOpt || {}), from: st.from || undefined }); }
  function cmdGotPoint(p) { const st = cmd.step; rh.dist = rh.ang = null; snapInfo = null; lastPt = { x: r2(p.x), y: r2(p.y) }; st.onPoint(lastPt); }
  /** Enter, Space or a right-click: finish the step, or repeat the last command */
  function cmdEnter() {
    if (cmd && cmd.step) { if (cmd.step.onEnter) cmd.step.onEnter(); else endCmd(); return; }
    if (tool === 'path' && draft) { finishPath(); return; }
    if (tool !== 'select') { setTool('select'); return; }
    if (lastCmd) runCmd(lastCmd);
  }
  function rhRightClick(sx, sy) {
    if (cmd || tool !== 'select') { cmdEnter(); return; }
    if (sx != null && openJointMenu(sx, sy, true)) return;   // a corner or a driver under the pointer keeps its menu
    cmdEnter();
  }
  const NUM = '[-+]?(?:\\d+\\.?\\d*|\\.\\d+)';
  /** text typed while a command or drawing tool is running; true when it was an option, a point, a distance or an angle */
  function cmdTyped(txt) {
    const st = cmd && cmd.step, t = txt.toLowerCase(), compact = txt.replace(/\s+/g, ''), U = UDIV[unit()];
    if (st && st.opts) {
      const keys = Object.keys(st.opts), k = keys.find((q) => q.toLowerCase() === t) || keys.find((q) => q.toLowerCase().startsWith(t));
      if (k) { st.opts[k](); if (cmd) showPrompt(); draw(); return true; }
    }
    let m = new RegExp(`^([r@])?(${NUM}),(${NUM})$`, 'i').exec(compact);
    if (m) {
      if (!cmdWantsPoint()) { echo(cmd ? 'This step does not take a point.' : 'Start a command first (L line, M move ...), then type the point.'); return true; }
      const base = m[1] ? (st.rel || lastPt || { x: 0, y: 0 }) : { x: 0, y: 0 };
      cmdGotPoint({ x: base.x + MX() * (+m[2]) * U, y: base.y + (+m[3]) * U }); return true;
    }
    m = new RegExp(`^(${NUM})?<(${NUM})$`).exec(compact);
    if (m) {
      const a = +m[2] * Math.PI / 180;
      if (m[1] != null && cmdWantsPoint() && st.from) { const d = +m[1] * U; cmdGotPoint({ x: st.from.x + MX() * Math.cos(a) * d, y: st.from.y + Math.sin(a) * d }); return true; }
      rh.ang = a; if (m[1] != null) rh.dist = Math.abs(+m[1]) * U;
      echo(`Angle locked at ${+m[2]}°.`); draw(); return true;
    }
    const v = /^[-+.\d]/.test(compact) ? parseL(txt) : NaN;
    if (isFinite(v)) {
      if (st && st.onNumber) { st.onNumber(v, parseFloat(compact)); return true; }
      if ((st && st.from) || (!cmd && tool !== 'select')) { rh.dist = Math.abs(v); echo(`Distance locked at ${fmtL(rh.dist, isIn() ? 3 : 1)}. Pick the direction.`); draw(); return true; }
      if (st) { echo('Pick a point first.'); return true; }
    }
    return false;
  }
  function resolveCmd(raw) {
    const t = raw.toLowerCase().replace(/^[_'!\-]+/, '').replace(/\s+/g, '');
    if (acHi > 0 && acItems[acHi]) return acItems[acHi].name;
    if (ALIAS[t]) return ALIAS[t];
    const names = Object.keys(CMD);
    return names.find((n) => n.toLowerCase() === t) || (acItems[0] && acItems[0].name) || names.find((n) => n.toLowerCase().startsWith(t)) || null;
  }
  function hideAc() { acItems = []; acHi = 0; const el = $('cmdAc'); if (el) el.hidden = true; }
  function renderAc() {
    const el = $('cmdAc');
    el.hidden = !acItems.length;
    el.innerHTML = acItems.map((c, i) => `<div class="${i === acHi ? 'hi' : ''}" data-n="${c.name}"><span><b>${c.name}</b>${c.aliases.length ? ' &nbsp;' + c.aliases.map((a) => a.toUpperCase()).join(', ') : ''}</span><small>${esc(c.help)}</small></div>`).join('');
    el.querySelectorAll('div').forEach((d) => d.onmousedown = (e) => { e.preventDefault(); const n = d.dataset.n; cmdIn.value = ''; hideAc(); cmdIn.blur(); runCmd(n); });
  }
  function updateAc() {
    const t = cmdIn.value.trim().toLowerCase().replace(/^[_'!\-]+/, '');
    acItems = []; acHi = 0;
    if (t && /[a-z]/.test(t) && !/^[r@]?[-+.\d]/.test(t.replace(/^4v/, 'v'))) {
      const score = (c) => { const ns = [c.name, ...c.aliases].map((s) => s.toLowerCase()); return ns.includes(t) ? 0 : ns.some((s) => s.startsWith(t)) ? 1 : c.name.toLowerCase().includes(t) ? 2 : 9; };
      acItems = Object.values(CMD).map((c) => ({ c, s: score(c) })).filter((q) => q.s < 9).sort((a, b) => a.s - b.s).slice(0, 9).map((q) => q.c);
    }
    renderAc();
  }
  function cmdSubmit() {
    const raw = cmdIn.value.trim();
    if (!raw) { hideAc(); cmdIn.blur(); cmdEnter(); return; }
    const used = cmdTyped(raw), name = used ? null : resolveCmd(raw);
    cmdIn.value = ''; hideAc(); cmdIn.blur();
    if (used) return;
    if (name) runCmd(name); else echo(`Unknown command: ${raw}`);
  }
  cmdIn.addEventListener('input', updateAc);
  cmdIn.addEventListener('blur', () => setTimeout(() => { if (document.activeElement !== cmdIn) hideAc(); }, 150));
  cmdIn.addEventListener('keydown', (e) => {
    e.stopPropagation();   // keys typed here never reach the window handler (Enter would otherwise run twice)
    const k = e.key, empty = !cmdIn.value;
    if (k === 'Enter' || k === ' ') { e.preventDefault(); cmdSubmit(); }
    else if (k === 'Escape') { e.preventDefault(); cmdIn.value = ''; hideAc(); cmdIn.blur(); if (!cmdCancel()) { draft = null; if (tool !== 'select') setTool('select'); else { sel = []; refreshSide(); } draw(); } }
    else if (k === 'Tab') { e.preventDefault(); if (acItems[acHi]) { cmdIn.value = acItems[acHi].name; updateAc(); } }
    else if ((k === 'ArrowDown' || k === 'ArrowUp') && acItems.length) { e.preventDefault(); acHi = (acHi + (k === 'ArrowDown' ? 1 : acItems.length - 1)) % acItems.length; renderAc(); }
    else if (k === 'F8') { e.preventDefault(); toggleAid('ortho'); }
    else if (k === 'F9') { e.preventDefault(); toggleAid('gsnap'); }
    else if (k === 'Backspace' && empty) cmdIn.blur();
    else if (k === 'Delete' && empty) { e.preventDefault(); cmdIn.blur(); deleteSel(); }
    else if ((e.ctrlKey || e.metaKey) && empty && /^[zy]$/i.test(k)) { e.preventDefault(); if (k.toLowerCase() === 'z' && !e.shiftKey) doUndo(); else doRedo(); }
  });
  /** keys while nothing is being typed (Rhino mode). true = handled here; false = the classic handler takes it */
  function rhKey(e) {
    const k = e.key, a = document.activeElement;
    if (e.ctrlKey || e.metaKey) { if (k.toLowerCase() === 'a') { e.preventDefault(); runCmd('SelAll'); return true; } return false; }
    if (k === 'F8') { e.preventDefault(); toggleAid('ortho'); return true; }
    if (k === 'F9') { e.preventDefault(); toggleAid('gsnap'); return true; }
    if (k === 'Enter' || k === ' ') {
      if (a && a.tagName === 'BUTTON' && !a.closest('#board, #tools')) return true;   // a focused button elsewhere keeps Enter / Space
      e.preventDefault(); if (a && a.tagName === 'BUTTON') a.blur();
      cmdEnter(); return true;
    }
    if (k === 'Escape') return cmdCancel();
    if (k.length === 1 && !e.altKey && /[a-z0-9.,<@_'\-]/i.test(k)) { e.preventDefault(); cmdIn.focus(); cmdIn.value += k; updateAc(); return true; }
    return false;
  }

  // ---- status bar: cursor position, Grid Snap / Ortho / Osnap
  const AIDS = { gsnap: 'Grid Snap', ortho: 'Ortho', osnap: 'Osnap' };
  function renderOsbar() {
    const el = $('osBar'); el.hidden = !RH(); $('cmdBar').hidden = !RH();
    if (!RH()) return;
    el.innerHTML = '<span class="coords" id="osCoords">x —   y —</span>' + [['gsnap', 'F9'], ['ortho', 'F8, or hold Shift'], ['osnap', 'snap to corners, ends, middles and faces']].map(([k, tip]) => `<button data-k="${k}" class="${UI[k] ? 'on' : ''}" aria-pressed="${!!UI[k]}" title="${AIDS[k]} (${tip})">${AIDS[k]}</button>`).join('') + '<span class="grow"></span><span class="note" id="osSel"></span>';
    el.querySelectorAll('button').forEach((b) => b.onclick = () => toggleAid(b.dataset.k));
  }
  function toggleAid(k) { UI[k] = !UI[k]; saveUI(); renderOsbar(); echo(`${AIDS[k]} ${UI[k] ? 'on' : 'off'}.`); draw(); }
  function showCoords(wx, wy) { const el = $('osCoords'), u = unit(), dp = u === 'mm' ? 1 : 2; if (el) el.textContent = `x ${(MX() * wx / UDIV[u]).toFixed(dp)}   y ${(wy / UDIV[u]).toFixed(dp)} ${u}`; }
  function rhStatus() { if (!RH()) return; const el = $('osSel'); if (el) el.textContent = sel.length ? `${sel.length} selected` : ''; }
  function renderCtl() {
    const el = $('ctlSeg'); if (!el) return;
    if (!RH_OK) { el.closest('.field').style.display = 'none'; return; }
    el.innerHTML = [['rhino', 'Rhino', 'Command line, Rhino mouse buttons and aliases (M, ZS, ZE ...)'], ['classic', 'Classic', 'Single-key tools (V, P, D ...) and left-drag panning']].map(([k, v, tip]) => `<button class="${UI.controls === k ? 'on' : ''}" data-c="${k}" title="${tip}">${v}</button>`).join('');
    el.querySelectorAll('button').forEach((b) => b.onclick = () => setControls(b.dataset.c));
  }
  function setControls(c) {
    if (UI.controls === c || (c === 'rhino' && !RH_OK)) return;
    cmdCancel(true); UI.controls = c; saveUI();
    renderCtl(); renderOsbar(); renderViewSide(); setTool('select'); refreshSide(); applyLayout(); showPrompt();
  }

  // ---- selection boxes, and moving / copying / turning what is selected
  /** Rhino selection box: dragged left to right = window (wholly inside), right to left = crossing (anything it touches) */
  function rhMarquee(d) {
    const [ax, ay] = w2s(d.wx, d.wy), [bx, by] = w2s(d.x2, d.y2);
    if (hyp(bx - ax, by - ay) < 4) { if (!d.add && !d.sub) sel = []; refreshSide(); return; }   // a click on nothing deselects
    const crossing = bx < ax, x0 = Math.min(d.wx, d.x2), x1 = Math.max(d.wx, d.x2), y0 = Math.min(d.wy, d.y2), y1 = Math.max(d.wy, d.y2);
    const inside = (p) => p.x >= x0 && p.x <= x1 && p.y >= y0 && p.y <= y1;
    const rect = [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }];
    const segHit = (a, b) => inside(a) || inside(b) || rect.some((c, i) => segCross(a, b, c, rect[(i + 1) % 4]));
    const polyHit = (q) => (crossing ? q.some(inside) || polyOverlap(q, rect) : q.every(inside));
    const found = [];
    for (const p of design.panels) if (!p.arc && polyHit(HG.panelQuad(p, design.t))) found.push({ t: 'panel', id: p.id });
    for (const g of design.arcs || []) { const qs = design.panels.filter((p) => p.arc === g.id).map((p) => HG.panelQuad(p, design.t)); if (qs.length && (crossing ? qs.some(polyHit) : qs.every(polyHit))) found.push({ t: 'arc', id: g.id }); }
    for (const b of design.boundaries) { const a = { x: b.x1, y: b.y1 }, c = { x: b.x2, y: b.y2 }; if (crossing ? segHit(a, c) : inside(a) && inside(c)) found.push({ t: 'boundary', id: b.id }); }
    for (const p of design.paths) { if (p.auto) continue; if (crossing ? p.pts.some((q, i) => i && segHit(p.pts[i - 1], q)) : p.pts.every(inside)) found.push({ t: 'path', id: p.id }); }   // found paths follow the boards on their own
    for (const dr of design.drivers) { const sh = driverShapesWorld(dr); if (crossing ? sh.some(polyHit) : sh.every(polyHit)) found.push({ t: 'driver', id: dr.id }); }
    const has = (list, s) => list.some((q) => q.t === s.t && q.id === s.id);
    sel = d.sub ? sel.filter((s) => !has(found, s)) : d.add ? [...sel, ...found.filter((s) => !has(sel, s))] : found;
    refreshSide();
  }
  function selItems() {
    const it = { panels: [], arcs: [], bounds: [], paths: [], drivers: [] }, arcIds = new Set();
    for (const s of sel) {
      if (s.t === 'panel') { const p = design.panels.find((q) => q.id === s.id); if (p && p.arc) arcIds.add(p.arc); else if (p) it.panels.push(p); }
      else if (s.t === 'arc') arcIds.add(s.id);
      else if (s.t === 'boundary') { const p = design.boundaries.find((q) => q.id === s.id); if (p) it.bounds.push(p); }
      else if (s.t === 'path') { const p = design.paths.find((q) => q.id === s.id); if (p) it.paths.push(p); }
      else if (s.t === 'driver') { const p = design.drivers.find((q) => q.id === s.id); if (p) it.drivers.push(p); }
    }
    it.arcs = (design.arcs || []).filter((g) => arcIds.has(g.id));
    return it;
  }
  /** pt(x, y) -> [x, y] moves points; vec(x, y) turns directions (a driver's facing). copy = leave the originals. Returns the new selection. */
  function applyXform(it, pt, vec, copy) {
    const ns = [], P = (x, y) => { const q = pt(x, y); return [r2(q[0]), r2(q[1])]; };
    const seg = (list, t, p0) => { const p = copy ? { ...p0, id: nid() } : p0, a = P(p0.x1, p0.y1), b = P(p0.x2, p0.y2); p.x1 = a[0]; p.y1 = a[1]; p.x2 = b[0]; p.y2 = b[1]; if (copy) list.push(p); ns.push({ t, id: p.id }); };
    for (const p0 of it.panels) seg(design.panels, 'panel', p0);
    for (const g0 of it.arcs) {
      const g = copy ? { ...g0, id: nid() } : g0, pts = ['a', 'm', 'b'].map((k) => P(g0[k].x, g0[k].y));
      ['a', 'm', 'b'].forEach((k, i) => { g[k] = { x: pts[i][0], y: pts[i][1] }; });
      if (copy) design.arcs.push(g);
      ns.push({ t: 'arc', id: g.id });
    }
    for (const b0 of it.bounds) seg(design.boundaries, 'boundary', b0);
    for (const p0 of it.paths) {
      const pts = p0.pts.map((v) => { const q = P(v.x, v.y); return { x: q[0], y: q[1] }; }), p = copy ? { ...p0, id: nid(), name: nextPathName() } : p0;
      p.pts = pts; p.auto = false; if (copy) design.paths.push(p);
      ns.push({ t: 'path', id: p.id });
    }
    for (const d0 of it.drivers) {   // after the boards, so each driver re-attaches to the board it now sits on
      const d = copy ? { ...d0, id: nid() } : d0, q = P(d0.x, d0.y), n = vec ? vec(d0.nx, d0.ny) : [d0.nx, d0.ny];
      d.x = q[0]; d.y = q[1]; d.nx = n[0]; d.ny = n[1]; if (copy) design.drivers.push(d);
      mountDriver(d); ns.push({ t: 'driver', id: d.id });
    }
    return ns;
  }
  function rubber(a, b) { const [x0, y0] = w2s(a.x, a.y), [x1, y1] = w2s(b.x, b.y); ctx.save(); ctx.setLineDash([3, 3]); ctx.strokeStyle = C.muted; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke(); ctx.restore(); }
  /** dashed outline of the selection as it would land */
  function drawGhost(it, pt) {
    ctx.save(); ctx.strokeStyle = C.accent; ctx.lineWidth = 1.3; ctx.setLineDash([5, 3]);
    const poly = (ps, closed) => { ctx.beginPath(); ps.forEach((v, i) => { const q = pt(v.x, v.y), [x, y] = w2s(q[0], q[1]); if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y); }); if (closed) ctx.closePath(); ctx.stroke(); };
    for (const p of it.panels) poly(HG.panelQuad(p, design.t), true);
    for (const g of it.arcs) for (const p of design.panels) if (p.arc === g.id) poly(HG.panelQuad(p, design.t), true);
    for (const b of it.bounds) poly([{ x: b.x1, y: b.y1 }, { x: b.x2, y: b.y2 }]);
    for (const p of it.paths) poly(p.pts);
    for (const d of it.drivers) for (const sh of driverShapesWorld(d)) poly(sh, true);
    ctx.restore();
  }
  function drawCmdPreview() {
    const st = cmd.step, cur = cmd.cur; if (!cur || !st) return;
    if (st.from) rubber(st.from, cur);
    if (st.preview) st.preview(cur);
    if (st.from && !draft) { const [x, y] = w2s(cur.x, cur.y), dx = MX() * (cur.x - st.from.x), dy = cur.y - st.from.y; tag(`${fmtL(hyp(dx, dy), isIn() ? 2 : undefined)} · ${(Math.atan2(dy, dx) * 180 / Math.PI).toFixed(1)}°`, x + 14, y - 14, C.accent); }
  }
  function selBounds() {
    const it = selItems(), xs = [], ys = [], add = (v) => { xs.push(v.x); ys.push(v.y); };
    for (const p of it.panels) HG.panelQuad(p, design.t).forEach(add);
    for (const g of it.arcs) for (const p of design.panels) if (p.arc === g.id) HG.panelQuad(p, design.t).forEach(add);
    for (const b of it.bounds) { add({ x: b.x1, y: b.y1 }); add({ x: b.x2, y: b.y2 }); }
    for (const p of it.paths) p.pts.forEach(add);
    for (const d of it.drivers) driverShapesWorld(d).forEach((sh) => sh.forEach(add));
    return xs.length ? [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)] : null;
  }
  const vpList = (all) => (all ? shownVps() : [activeVp]);
  function zoomExtents(all) {
    sync3dNow();   // frame the model as it is now, not as it was last drawn
    for (const id of vpList(all)) {
      if (id === '2d') { fit(); draw(); continue; }
      const v = VPS.find((q) => q.id === id); if (v && v.v3) { v.v3.fit(); v.v3.render(); }
    }
  }
  function zoomSelected(all) {
    const b = selBounds();
    if (!b) { echo('Nothing is selected. Select something first, then ZS.'); return; }
    const keys = new Set(sel.map((s) => s.t + ':' + s.id));
    sync3dNow();
    for (const id of vpList(all)) {
      if (id === '2d') { fitBox(b[0], b[1], b[2], b[3]); draw(); continue; }
      const v = VPS.find((q) => q.id === id); if (v && v.v3) { v.v3.fit(keys); v.v3.render(); }
    }
  }
  /** commands that work on a selection ask for one first when nothing is selected, as Rhino does */
  function needSel(what, then) {
    if (sel.length) { then(); return; }
    cmd.step = { prompt: `Select objects to ${what}. Press Enter when done`, select: true, onEnter: () => { if (!sel.length) { endCmd('Nothing selected.'); return; } then(); } };
    showPrompt();
  }
  function lineCmd(chain) {
    const face = () => `Face=${align === 'center' ? 'Centre' : align === 'left' ? 'Left' : 'Right'}`;
    const opts = { Face: () => { align = align === 'center' ? 'left' : align === 'left' ? 'right' : 'center'; } };
    const second = (p) => ask(() => `${chain ? 'Next point of the boards' : 'End of the board'} ( ${face()} )`, (q) => {
      if (hyp(q.x - p.x, q.y - p.y) < 5) { draft = null; echo('Too short for a board.'); return; }
      draft = { kind: 'panel', x1: p.x, y1: p.y, x2: q.x, y2: q.y }; finishLine();
      if (chain) second(q); else endCmd();
    }, { from: p, opts, live: (cur) => { draft = { kind: 'panel', x1: p.x, y1: p.y, x2: cur.x, y2: cur.y }; } });
    ask(() => `Start of the board ( ${face()} )`, second, { opts });
  }
  const copyTxt = () => `Copy=${cmd && cmd.flags.copy ? 'Yes' : 'No'}`;
  const copyOpt = () => ({ Copy: () => { cmd.flags.copy = !cmd.flags.copy; } });

  def('Move', ['m'], 'Move the selection', () => needSel('move', () => {
    const it = selItems();
    ask('Point to move from', (p0) => ask('Point to move to', (p1) => { commit(); applyXform(it, (x, y) => [x + p1.x - p0.x, y + p1.y - p0.y], null, false); changed(); endCmd(); },
      { from: p0, preview: (cur) => drawGhost(it, (x, y) => [x + cur.x - p0.x, y + cur.y - p0.y]) }));
  }));
  def('Copy', ['co', 'cp'], 'Copy the selection', () => needSel('copy', () => {
    const it = selItems(); let made = false;
    ask('Point to copy from', (p0) => {
      const next = () => ask('Point to copy to. Press Enter when done', (p1) => { if (!made) { commit(); made = true; } sel = applyXform(it, (x, y) => [x + p1.x - p0.x, y + p1.y - p0.y], null, true); changed(); next(); },
        { from: p0, preview: (cur) => drawGhost(it, (x, y) => [x + cur.x - p0.x, y + cur.y - p0.y]) });
      next();
    });
  }));
  def('Rotate', ['ro'], 'Turn the selection about a point', () => needSel('rotate', () => {
    const it = selItems();
    const rot = (c, a) => { const cs = Math.cos(a), sn = Math.sin(a); return [(x, y) => [c.x + (x - c.x) * cs - (y - c.y) * sn, c.y + (x - c.x) * sn + (y - c.y) * cs], (x, y) => [x * cs - y * sn, x * sn + y * cs]]; };
    const done = (c, a) => { const copy = !!cmd.flags.copy, f = rot(c, a); commit(); const ns = applyXform(it, f[0], f[1], copy); if (copy) sel = ns; changed(); endCmd(`Rotated ${(a * MX() * 180 / Math.PI).toFixed(1)}°.`); };
    ask('Centre of rotation', (c) => ask(() => `Angle or first reference point ( ${copyTxt()} )`, (p1) => {
      const a0 = Math.atan2(p1.y - c.y, p1.x - c.x);
      ask(() => `Second reference point ( ${copyTxt()} )`, (p2) => done(c, Math.atan2(p2.y - c.y, p2.x - c.x) - a0), { from: c, opts: copyOpt(), preview: (cur) => drawGhost(it, rot(c, Math.atan2(cur.y - c.y, cur.x - c.x) - a0)[0]) });
    }, { from: c, opts: copyOpt(), onNumber: (mm, deg) => done(c, deg * MX() * Math.PI / 180) }));
  }));
  def('Mirror', ['mi'], 'Mirror the selection across a line', () => needSel('mirror', () => {
    const it = selItems(); cmd.flags.copy = true;
    const refl = (a, b) => { const dx = b.x - a.x, dy = b.y - a.y, L2 = dx * dx + dy * dy || 1, vec = (x, y) => { const k = 2 * (x * dx + y * dy) / L2; return [k * dx - x, k * dy - y]; }; return [(x, y) => { const q = vec(x - a.x, y - a.y); return [a.x + q[0], a.y + q[1]]; }, vec]; };
    ask(() => `Start of the mirror line ( ${copyTxt()} )`, (a) => ask(() => `End of the mirror line ( ${copyTxt()} )`, (b) => {
      if (hyp(b.x - a.x, b.y - a.y) < 0.5) { echo('The mirror line needs two different points.'); return; }
      const copy = !!cmd.flags.copy, f = refl(a, b); commit(); const ns = applyXform(it, f[0], f[1], copy); if (copy) sel = ns; changed(); endCmd();
    }, { from: a, opts: copyOpt(), preview: (cur) => { if (hyp(cur.x - a.x, cur.y - a.y) > 0.5) drawGhost(it, refl(a, cur)[0]); } }), { opts: copyOpt() });
  }));
  def('Line', ['l', 'board', 'panel'], 'Draw one board', () => lineCmd(false));
  def('Polyline', ['pl'], 'Draw boards end to end', () => lineCmd(true));
  def('Rectangle', ['rec', 'box'], 'Box shell: four boards inside an outline', () => ask('First corner of the box (outside)', (p) => ask('Other corner', (q) => {
    draft = null; const ok = addBoxShell(Math.min(p.x, q.x), Math.min(p.y, q.y), Math.max(p.x, q.x), Math.max(p.y, q.y)); endCmd(ok ? null : 'Too small for a box.');
  }, { rel: p, snapOpt: { noObjects: true }, live: (cur) => { draft = { kind: 'box', x1: p.x, y1: p.y, x2: cur.x, y2: cur.y }; } }), { snapOpt: { noObjects: true } }));
  def('Arc', ['a'], 'Curved board (bent ply)', () => setTool('arc'));
  def('AirPath', ['path'], 'Draw an air path by hand', () => setTool('path'));
  def('Driver', ['dr', 'speaker'], 'Mount a driver on a board', () => setTool('driver'));
  def('Delete', ['del', 'erase'], 'Delete the selection', () => deleteSel(), { norepeat: true });
  def('Distance', ['di', 'dist'], 'Measure between two points', () => ask('First point', (a) => ask('Second point', (b) => {
    const dx = MX() * (b.x - a.x), dy = b.y - a.y, dp = isIn() ? 3 : 1;
    endCmd(`Distance = ${fmtL(hyp(dx, dy), dp)}   dx = ${fmtL(dx, dp)}   dy = ${fmtL(dy, dp)}   angle = ${(Math.atan2(dy, dx) * 180 / Math.PI).toFixed(1)}°`);
  }, { from: a })));
  def('Width', ['w'], 'Set the cabinet width', () => ask(() => `Cabinet width <${fmtL(design.W)}>`, null, { onNumber: (mm) => { commit(); design.W = Math.abs(mm); clampWidth(true); changed(); endCmd(`Cabinet width ${fmtL(design.W)}.`); } }));
  def('Flip', [], 'Flip the selected driver to the other side of its board', () => { const ds = sel.filter((s) => s.t === 'driver'); if (!ds.length) { echo('Select a driver first.'); return; } commit(); ds.forEach((s) => { const d = design.drivers.find((q) => q.id === s.id); d.nx = -d.nx; d.ny = -d.ny; if (d.mount) d.mount.side = -d.mount.side; }); changed(); });
  def('SelAll', [], 'Select everything', () => {
    sel = [...design.panels.filter((p) => !p.arc).map((p) => ({ t: 'panel', id: p.id })), ...(design.arcs || []).map((g) => ({ t: 'arc', id: g.id })), ...design.boundaries.map((b) => ({ t: 'boundary', id: b.id })),
      ...design.drivers.map((d) => ({ t: 'driver', id: d.id })), ...design.paths.filter((p) => !p.auto).map((p) => ({ t: 'path', id: p.id }))];
    refreshSide(); draw();
  }, { transparent: true });
  def('SelNone', [], 'Deselect everything', () => { sel = []; refreshSide(); draw(); }, { transparent: true });
  def('Undo', ['u'], 'Undo', () => doUndo(), { norepeat: true });
  def('Redo', [], 'Redo', () => doRedo(), { norepeat: true });
  def('Zoom', ['z'], 'Zoom: Extents, Selected or All', () => ask('Zoom ( Extents  Selected  All )', null, { opts: { Extents: () => { zoomExtents(false); endCmd(); }, Selected: () => { zoomSelected(false); endCmd(); }, All: () => { zoomExtents(true); endCmd(); } } }));
  def('ZE', [], 'Zoom Extents', () => zoomExtents(false), { transparent: true });
  def('ZEA', [], 'Zoom Extents, all viewports', () => zoomExtents(true), { transparent: true });
  def('ZS', [], 'Zoom Selected', () => zoomSelected(false), { transparent: true });
  def('ZSA', [], 'Zoom Selected, all viewports', () => zoomSelected(true), { transparent: true });
  def('Ortho', ['o'], 'Ortho on / off (F8)', () => toggleAid('ortho'), { transparent: true });
  def('Snap', ['s'], 'Grid Snap on / off (F9)', () => toggleAid('gsnap'), { transparent: true });
  def('Osnap', [], 'Object snaps on / off', () => toggleAid('osnap'), { transparent: true });
  def('4View', [], 'Four viewports: Top, Perspective, Front, drawing', () => setLayout('four'), { transparent: true });
  def('MaxViewport', ['max'], 'Maximise / restore the active viewport', () => toggleMax(activeVp), { transparent: true });
  for (const n of ['Perspective', 'Top', 'Front', 'Right', 'Left', 'Back']) def(n, [], `Set the active viewport to ${n}`, () => setViewCmd(n), { transparent: true });
  def('Shaded', ['shadedviewport'], '3-D display: shaded', () => setMode3d('shaded'), { transparent: true });
  def('Wireframe', ['wireframeviewport'], '3-D display: wireframe', () => setMode3d('wireframe'), { transparent: true });
  def('Ghosted', ['ghostedviewport'], '3-D display: ghosted (see-through)', () => setMode3d('ghosted'), { transparent: true });
  def('SidePanels', [], 'Side panels in 3-D: see-through, solid or hidden', () => setSides(UI.sides === 'ghost' ? 'show' : UI.sides === 'show' ? 'hide' : 'ghost'), { transparent: true });
  def('CutList', [], 'Show the cut list', () => cutList(), { norepeat: true });
  def('Help', [], 'How to use it', () => setHelp(true), { transparent: true });
  def('Classic', [], 'Switch back to the classic controls', () => setControls('classic'), { norepeat: true });

  // ---------------------------------------------------------------- cabinets (tabs) and how they stack up
  function renderCabTabs() {
    const el = $('cabTabs'); if (!el) return;
    proj.cabs[proj.active] = design;
    el.innerHTML = proj.cabs.map((d, i) => `<button class="cab ${i === proj.active && !panSel() && !npcSel() ? 'on' : ''}" role="tab" aria-selected="${i === proj.active}" data-i="${i}" title="${i === proj.active ? 'Double-click to rename' : 'Switch to this cabinet'}">${esc(d.name || 'Cabinet ' + (i + 1))}</button><button class="eye ${d.hidden ? 'off' : ''}" data-eye="${i}" title="${d.hidden ? 'Hidden: not heard and not drawn. Click to show it again' : 'Hide this cabinet: leave it out of the sound and the picture'}" aria-label="${d.hidden ? 'Show' : 'Hide'} ${esc(d.name || 'cabinet')}" aria-pressed="${!!d.hidden}"><svg viewBox="0 0 24 24" width="14" height="14"><path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="12" cy="12" r="3" fill="currentColor"/>${d.hidden ? '<path d="M3 3l18 18" stroke="currentColor" stroke-width="2.4"/>' : ''}</svg></button>${proj.cabs.length > 1 ? `<button class="x" data-x="${i}" title="Remove this cabinet from the project" aria-label="Remove ${esc(d.name || 'cabinet')}">×</button>` : ''}`).join('') +
      `<button id="cabAdd" title="Add a cabinet to this project">+ Cabinet</button>` +
      ((proj.mic && proj.mic.panels) || []).map((q, i) => `<button class="pan ${kindOf(q)} ${i === activePan ? 'on' : ''}" data-pe="${i}" title="Select this ${KIND(q).label.toLowerCase()}: its properties and position show under the graph">${esc(q.name || KIND(q).label + ' ' + (i + 1))}</button><button class="eye ${q.hidden ? 'off' : ''}" data-peye="${i}" title="${q.hidden ? 'Hidden: not heard and not drawn. Click to show it again' : 'Hide this panel'}" aria-label="${q.hidden ? 'Show' : 'Hide'} ${esc(q.name || 'panel')}" aria-pressed="${!!q.hidden}"><svg viewBox="0 0 24 24" width="14" height="14"><path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="12" cy="12" r="3" fill="currentColor"/>${q.hidden ? '<path d="M3 3l18 18" stroke="currentColor" stroke-width="2.4"/>' : ''}</svg></button><button class="x" data-px="${i}" title="Remove this panel" aria-label="Remove ${esc(q.name || 'panel')}">×</button>`).join('') +
      `<button id="panAdd" title="Add an acoustic panel on a wall, the floor or the ceiling">+ Panel</button>` +
      (proj.npcs || []).map((n, i) => `<button class="npc ${i === activeNpc ? 'on' : ''}" style="--npc:${npcCol(n)}" data-ne="${i}" title="Select this dancer: its position and facing show under the graph">${esc(n.name || 'NPC Mic')}</button><button class="eye ${n.hidden ? 'off' : ''}" data-neye="${i}" title="${n.hidden ? 'Hidden. Click to show it again' : 'Hide this dancer'}" aria-label="${n.hidden ? 'Show' : 'Hide'} ${esc(n.name || 'NPC Mic')}" aria-pressed="${!!n.hidden}"><svg viewBox="0 0 24 24" width="14" height="14"><path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="12" cy="12" r="3" fill="currentColor"/>${n.hidden ? '<path d="M3 3l18 18" stroke="currentColor" stroke-width="2.4"/>' : ''}</svg></button><button class="x" data-nx="${i}" title="Remove this dancer" aria-label="Remove ${esc(n.name || 'NPC Mic')}">×</button>`).join('') +
      `<button id="npcAdd" ${(proj.npcs || []).length >= NPC_MAX ? 'disabled title="Two NPC Mics at most for now"' : 'title="Add a person with a mic at each ear: dancing, or sitting on the couch"'}>+ NPC Mic</button><span class="grow"></span>` +
      (proj.cabs.length > 1 ? `<label title="Draw every cabinet and their sum on the SPL graph"><input type="checkbox" id="cabStack" ${proj.stack ? 'checked' : ''}> Show the stack on SPL</label>` : '');
    el.querySelectorAll('[data-i]').forEach((b) => { b.onclick = () => { if (panSel() || npcSel()) { activePan = null; activeNpc = null; renderCabTabs(); refreshLegend(); draw(); } switchCab(+b.dataset.i); }; b.ondblclick = () => { if (+b.dataset.i !== proj.active) return; const n = prompt('Cabinet name', design.name || ''); if (n != null && n.trim()) { commit(); design.name = n.trim(); changed(); } }; });
    el.querySelectorAll('[data-x]').forEach((b) => b.onclick = () => delCab(+b.dataset.x));
    el.querySelectorAll('[data-eye]').forEach((b) => b.onclick = () => { const i = +b.dataset.eye, d = i === proj.active ? design : proj.cabs[i]; if (!d) return; d.hidden = !d.hidden || undefined; if (i !== proj.active) proj.cabs[i] = d; changed(); });
    $('cabAdd').onclick = addCab;
    $('panAdd').onclick = () => panelDialog(-1);
    $('npcAdd').onclick = addNpc;
    el.querySelectorAll('[data-ne]').forEach((b) => { b.onclick = () => selectNpc(+b.dataset.ne); b.ondblclick = () => { const n = proj.npcs[+b.dataset.ne], v = n && prompt('Name', n.name || ''); if (v != null && v.trim()) { n.name = v.trim(); saveProject(); renderCabTabs(); draw(); } }; });
    el.querySelectorAll('[data-neye]').forEach((b) => b.onclick = () => { const n = proj.npcs[+b.dataset.neye]; if (!n) return; n.hidden = !n.hidden || undefined; saveProject(); renderCabTabs(); draw(); npcKick(); npcMoved(); });
    el.querySelectorAll('[data-nx]').forEach((b) => b.onclick = () => { const i = +b.dataset.nx, n = proj.npcs[i]; if (!n || !confirm(`Remove “${n.name || 'NPC Mic'}”?`)) return; proj.npcs.splice(i, 1); if (activeNpc === i) activeNpc = null; else if (activeNpc > i) activeNpc--; saveProject(); renderCabTabs(); refreshLegend(); draw(); npcMoved(); });
    el.querySelectorAll('[data-pe]').forEach((b) => b.onclick = () => selectPanel(+b.dataset.pe));
    el.querySelectorAll('[data-peye]').forEach((b) => b.onclick = () => { const q = proj.mic.panels[+b.dataset.peye]; if (!q) return; q.hidden = !q.hidden || undefined; panelsChanged(); });
    el.querySelectorAll('[data-px]').forEach((b) => b.onclick = () => { const i = +b.dataset.px, q = proj.mic.panels[i]; if (!q || !confirm(`Remove “${q.name || 'Panel ' + (i + 1)}”?`)) return; proj.mic.panels.splice(i, 1); if (activePan === i) activePan = null; else if (activePan > i) activePan--; panelsChanged(); refreshLegend(); });
    if ($('cabStack')) $('cabStack').onchange = (e) => { proj.stack = e.target.checked; saveProject(); drawChart(); refreshLegend(); };
  }
  function showCab() { sel = []; if (cmd) endCmd(); refit3d(); fit(); changed(); setPickerText(); renderSnap(); renderViewSide(); }
  function parkHist() { proj.hist[proj.active] = { u: undo.splice(0), r: redo.splice(0) }; }
  function takeHist() { const h = proj.hist[proj.active]; if (h) { undo.push(...h.u); redo.push(...h.r); } }
  function switchCab(i) {
    if (i === proj.active || !proj.cabs[i]) return;
    proj.cabs[proj.active] = design; parkHist();
    proj.active = i; design = proj.cabs[i]; takeHist();
    showCab();
  }
  function addCab() {
    modal(`<h3 style="margin:0">Add a cabinet</h3><div class="note">Each cabinet has its own boards, width, drivers and DSP. They share one space: the new one is placed on top of the others, and the others show faded while you edit it. Select all (Ctrl+A) and move to place it somewhere else.</div>
      <div class="row"><button id="aCopy" class="primary">Copy of “${esc(design.name)}”</button><button id="aBlank">Blank</button></div>
      <label class="note">Or start from a preset:</label><div class="row"><select id="aPre">${$('preset').innerHTML}</select></div>`, (m, close) => {
      const add = (d) => {
        const top = proj.cabs.reduce((m, c, i) => { const b = boxOf(i === proj.active ? design : c); return b && b.y1 > m.y1 ? b : m; }, { y1: -Infinity }), me = boxOf(design), b = boxOf(d);
        if (top && me && b && isFinite(top.y1)) shiftDesign(d, (me.x0 + me.x1) / 2 - (b.x0 + b.x1) / 2, top.y1 - b.y0);   // stacked on top, centred
        proj.cabs[proj.active] = design; parkHist(); proj.cabs.push(d); proj.active = proj.cabs.length - 1; design = d; close(); showCab(); flash(`Added “${d.name}”. Double-click its tab to rename it.`); };
      m.querySelector('#aCopy').onclick = () => { const d = JSON.parse(JSON.stringify(design)); d.name = (design.name || 'Cabinet') + ' copy'; add(d); };
      m.querySelector('#aBlank').onclick = () => add(Object.assign(baseDesign('Cabinet ' + (proj.cabs.length + 1)), { W: design.W, t: design.t, snap: design.snap }));   // (a blank one has no boards, so nothing to move)
      m.querySelector('#aPre').onchange = (e) => { if (e.target.value) add(makePreset(e.target.value)); };
    });
  }
  // ---------------------------------------------------------------- acoustic panels (not cabinets)
  // proj.mic.panels: [{name, surf, u, v, w, h, d, dens (kg/m3), gap, hidden}] -- see SURF for what u and v measure
  const LBFT3 = 16.0185;   // kg/m3 per lb/ft3
  const imperial = () => unit() === 'in';
  // ---------------------------------------------------------------- NPC mics: dancers in the room (proj.npcs)
  // Each is { name, clip, d: out from the back wall, z: sideways from the sub's middle (mm), face: degrees (0 = facing the
  // speakers, + turned toward the right-hand wall), hidden }. The clip is joint paths exported from Blender (30 fps, mm,
  // x the dancer's right, y forward, z up, from the dancer's root); it plays in a loop in the drawing and in 3-D.
  const NPC_CLIPS = window.NPC_CLIPS || {};
  const NPC_EDGES = [['hips', 'chest'], ['chest', 'neck'], ['neck', 'head'], ['head', 'crown'], ['neck', 'clav'], ['clav', 'lSho'], ['clav', 'rSho'],
    ['lSho', 'lElb'], ['lElb', 'lWri'], ['rSho', 'rElb'], ['rElb', 'rWri'],
    ['hips', 'lHip'], ['hips', 'rHip'], ['lHip', 'lKnee'], ['lKnee', 'lAnk'], ['lAnk', 'lToe'], ['rHip', 'rKnee'], ['rKnee', 'rAnk'], ['rAnk', 'rToe']];
  const NPC_MAX = 2;   // NPC Mics in a project, for now
  const NPC_COLS = ['#b48cf0', '#3fbf9f', '#f0a04b', '#e0607e'];   // each NPC's own colour: its figure, ear arrows, tab and ear curves
  const npcCol = (n) => NPC_COLS[Math.max(0, (proj.npcs || []).indexOf(n)) % NPC_COLS.length];
  const NPC_LEGS = new Set(['lHip', 'lKnee', 'lAnk', 'lToe', 'rHip', 'rKnee', 'rAnk', 'rToe']);
  const NPC_KINDS = { dance: { clips: ['dance01f03', 'dance01f01'], label: 'Dancing', what: 'Astral Lounge Dance 01' }, sit: { clips: ['couchM01', 'couchM02'], label: 'Sitting', what: 'Couch (M)' } };
  /** a clip of this kind that no other NPC is using (each NPC moves its own way) */
  function npcFreeClip(kind, n) {
    const used = new Set((proj.npcs || []).filter((q) => q !== n).map((q) => q.clip)), L = NPC_KINDS[kind].clips;
    return L.find((c) => !used.has(c) && NPC_CLIPS[c]) || L[0];
  }
  /** switch an NPC between dancing (free to place) and sitting (on the couch, beside any other sitter) */
  function setNpcKind(n, kind) {
    if (!n || (n.kind || 'dance') === kind) return;
    if (kind === 'sit' && !couchSeat()) { flash('Add a couch (+ Panel) for it to sit on.'); return; }
    if (kind === 'sit') n.danceAt = { d: n.d, z: n.z, face: n.face };   // remember where it was dancing
    else if (n.danceAt) { Object.assign(n, n.danceAt); delete n.danceAt; }   // back to that spot
    else if (n.kind === 'sit' && room) { const seat = couchSeat(); if (seat) { const sp = seatSpot(n, seat); n.d = sp.d; n.z = sp.z; n.face = Math.round(sp.face); } }   // never danced: stands up where it sat
    n.kind = kind; n.clip = npcFreeClip(kind, n); n.lift = 0;
    npcT0 = performance.now(); sig3 = '';
    saveProject(); renderCabTabs(); refreshLegend(); draw(); npcKick(); npcMoved();
  }
  /** the fingers: from the wrist to each knuckle, then its three bones to the tip (thinner than the limbs) */
  const NPC_FINGERS = ['l', 'r'].flatMap((sd) => ['Th', 'In', 'Mi', 'Ri', 'Pi'].flatMap((f) => [[sd + 'Wri', sd + f + '0'], [sd + f + '0', sd + f + '1'], [sd + f + '1', sd + f + '2'], [sd + f + '2', sd + f + '3']]));
  /** the bones a clip has: the body, plus the fingers when the clip carries them (older ones end at a hand point) */
  const npcEdges = (c) => (c && c.ix && c.ix.lTh0 != null ? NPC_EDGES : NPC_EDGES.concat([['lWri', 'lHand'], ['rWri', 'rHand']]));
  let activeNpc = null, npcPlay = true, npcT0 = performance.now(), npcHeld = 0, npcRaf = 0, npcLastF = -1;
  const npcSel = () => (activeNpc != null && proj.npcs && proj.npcs[activeNpc]) || null;
  const npcShown = () => micMode() === 'dance';   // the NPCs are drawn (and heard) only with Pickup → Dancing sim
  /** the clip, with its joint lookup and its average spot (so the dancer stays centred on where it's placed) */
  function npcClip(n) {
    const c = NPC_CLIPS[n.clip]; if (!c) return null;
    if (!c.ix) {
      c.ix = {}; c.joints.forEach((j, i) => { c.ix[j] = i; });
      const h = c.ix.hips; let sx = 0, sy = 0, sz = 0; c.frames.forEach((f) => { sx += f[3 * h]; sy += f[3 * h + 1]; sz += f[3 * h + 2]; });
      c.cx = sx / c.frames.length; c.cy = sy / c.frames.length; c.hz = sz / c.frames.length;   // where it is on average, and its hips' height
    }
    return c;
  }
  const npcTime = () => (npcPlay ? (performance.now() - npcT0) / 1000 : npcHeld);
  /** frames in one loop: the clip's last frame repeats its first, so it's left out */
  const npcLoopLen = (c) => { if (c.loopN == null) { const a = c.frames[0], b = c.frames[c.frames.length - 1]; c.loopN = c.frames.length - (a.every((v, i) => Math.abs(v - b[i]) <= 2) ? 1 : 0); } return c.loopN; };
  const npcFrameOf = (c) => Math.floor(npcTime() * c.fps) % npcLoopLen(c);
  /** where the dancer's joints are at frame fi (now, by default), in the room: { joint: [x, y up, z across] } */
  function npcPose(n, fi) {
    const c = npcClip(n); if (!c || !room) return null;
    if (n.kind === 'sit') { const seat = couchSeat(); if (seat) n = Object.assign({}, n, seatSpot(n, seat)); }   // a sitter stays on the couch
    const f = c.frames[fi == null ? npcFrameOf(c) : fi], sd = room.side || 1, ph = (+n.face || 0) * Math.PI / 180, cs = Math.cos(ph), sn = Math.sin(ph);
    const F = [sd * cs, sn], Rt = [-sd * sn, cs];   // forward and the dancer's right, as (x, z): facing the speakers at 0
    const ox = room.xw - sd * (+n.d || 0), oy = room.yf, oz = cabZ(subCab()) + (+n.z || 0), P = {};
    const lift = +n.lift || 0, hz = c.hz, legK = hz > 0 ? (hz + lift) / hz : 1;   // sitting: hips raised (or lowered) onto the seat, legs scaled to reach the floor
    c.joints.forEach((j, i) => {
      const lx = f[3 * i] - c.cx, ly = f[3 * i + 1] - c.cy, z = f[3 * i + 2], up = lift ? (NPC_LEGS.has(j) ? z * legK : z + lift) : z;
      P[j] = [ox + lx * Rt[0] + ly * F[0], oy + up, oz + lx * Rt[1] + ly * F[1]];
    });
    return P;
  }
  /** the first couch in the room: where a sitter's hips go (its seat, a third of the way out from the back, along its
   *  middle) and which way it faces (out from the back), in the room; null when there's no couch */
  function couchSeat() {
    if (!room || !room.panels) return null;
    const st = room.panels.find((q) => q.part === 'seat' && q.kind === 'couch' && q._box); if (!st) return null;
    const bk = room.panels.find((q) => q.grp === st.grp && q.part === 'back' && q._box), b = st._box, bb = bk ? bk._box : null;
    const sc = [(b.x0 + b.x1) / 2, b.y1, (b.z0 + b.z1) / 2], bc = bb ? [(bb.x0 + bb.x1) / 2, b.y1, (bb.z0 + bb.z1) / 2] : sc;
    const bs = Math.hypot(sc[0] - bc[0], sc[2] - bc[2]) || 1, into = bb ? (COUCH_BACK / 2 + 130) / bs : 0;   // the hips: 130 mm in front of the back cushion
    let hip = [0, 1, 2].map((k) => bc[k] + (sc[k] - bc[k]) * into), fw = [sc[0] - bc[0], 0, sc[2] - bc[2]];
    if (st._rot && b.M) { const M = b.M, c = b.c, mv = (v) => [0, 1, 2].map((k) => M[k][0] * v[0] + M[k][1] * v[1] + M[k][2] * v[2]); const d = mv([hip[0] - c[0], hip[1] - c[1], hip[2] - c[2]]); hip = [c[0] + d[0], c[1] + d[1], c[2] + d[2]]; fw = mv(fw); }
    const L = Math.hypot(fw[0], fw[2]) || 1, len = (st.wall === 'back' ? st.w : st.h) || 1500;   // its length along the wall
    return { name: st.name || 'the couch', hip, fw: [fw[0] / L, fw[2] / L], al: [-fw[2] / L, fw[0] / L], len, top: b.y1 - room.yf };
  }
  function addNpc() {
    if ((proj.npcs || []).length >= NPC_MAX) { flash('Two NPC Mics at most for now.'); return; }
    const seat = couchSeat();
    modal(`<h3 style="margin:0">Add an NPC Mic</h3><div class="note">A person in the room, listening with both ears (a sphere head: no difference between the ears in the bass, the far ear shadowed higher up). Pick <b>Dancing sim</b> under Pickup in the Mic bar to listen through them.</div>
      <div class="row"><button id="nDance" class="primary">Dancing</button><button id="nSit" ${seat ? '' : 'disabled'}>Sitting${seat ? ` on “${esc(seat.name)}”` : ''}</button></div>
      <div class="note">Dancing: ${NPC_KINDS.dance.what}, where the mic is. Sitting: ${NPC_KINDS.sit.what}, on the couch${seat ? '' : ' (add one with + Panel first)'}. Each NPC gets its own clip, and you can switch it later.</div>`, (m, close) => {
      m.querySelector('#nDance').onclick = () => { close(); placeNpc('dance'); };
      m.querySelector('#nSit').onclick = () => { if (seat) { close(); placeNpc('sit', seat); } };
    });
  }
  /** a sitter's spot on the couch: out from the back wall, off centre, facing, and how far its hips are raised */
  /** how many places a couch has: one per 700 mm of its length */
  const couchSeats = (seat) => Math.max(1, Math.floor(seat.len / 700));
  /** which place an NPC sits in: its chosen one, or (none chosen) spread out with the other sitters, nearest place */
  function seatOf(n, seat) {
    const N = couchSeats(seat); if (n.seat != null) return Math.max(0, Math.min(N - 1, Math.round(n.seat)));
    const sit = (proj.npcs || []).filter((q) => q.kind === 'sit'), k = Math.max(0, sit.indexOf(n)), m = sit.length;
    return Math.max(0, Math.min(N - 1, Math.round((k + 0.5) / m * N - 0.5)));
  }
  function seatSpot(n, seat) {
    const c = npcClip(n), sd = room.side || 1, N = couchSeats(seat);
    const off = (seatOf(n, seat) - (N - 1) / 2) * seat.len / N, hx = seat.hip[0] + seat.al[0] * off, hz = seat.hip[2] + seat.al[1] * off;   // the middle of its place along the couch
    return { d: (room.xw - hx) / sd, z: hz - cabZ(subCab()), face: Math.atan2(seat.fw[1], sd * seat.fw[0]) * 180 / Math.PI, lift: 0 };   // the NPC as the clip has it (feet on the floor); the couch's seat is set to fit it
  }
  function placeNpc(kind, seat) {
    const mc = proj.mic || {}, sd = room ? room.side || 1 : 1, k = (proj.npcs || []).length, K = NPC_KINDS[kind];
    const n = { name: k ? `NPC Mic ${k + 1}` : 'NPC Mic', kind, clip: npcFreeClip(kind, null), d: room && isFinite(mc.x) ? Math.max(300, -sd * (mc.x - room.xw)) : 2500, z: +mc.z || 0, face: 0 };
    if (kind === 'sit' && seat && room) Object.assign(n, seatSpot(n, seat));   // on the seat, facing out of the couch (and it follows the couch)
    (proj.npcs || (proj.npcs = [])).push(n);
    activeNpc = proj.npcs.length - 1; activePan = null; npcT0 = performance.now();
    saveProject(); renderCabTabs(); refreshLegend(); sig3 = ''; draw(); npcKick(); npcMoved();
    flash(`Added “${n.name}”: ${(NPC_CLIPS[n.clip] || {}).name || K.what}${kind === 'sit' && seat ? ` on “${seat.name}”` : ''}. Its position and facing are under the graph.`);
  }
  /** a dancer moved, turned, came or went: Dancing sim listens again */
  function npcMoved() { if (micMode() === 'dance') { simulate(); refreshLegend(); } }
  function selectNpc(i) { activeNpc = i; activePan = null; renderCabTabs(); refreshLegend(); draw(); }
  /** the dance plays: redraw when the frame changes (30 a second), only while a dancer is shown */
  function npcKick() { if (!npcRaf) npcRaf = requestAnimationFrame(npcTick); }
  function npcTick() {
    npcRaf = 0;
    const live = (proj.npcs || []).filter((n) => !n.hidden && npcClip(n));
    if (!live.length || !npcPlay || !room || !npcShown()) return;
    const f = npcFrameOf(npcClip(live[0]));
    if (f !== npcLastF) { npcLastF = f; draw(); if (tab === 'spl' && danceOn()) drawChart(); }   // the ears' curves follow the frame
    npcKick();
  }
  /** the dancers in 3-D at their current frame: a stick figure of thin tubes with a round head (zx: room across -> 3-D) */
  function npcObjs(zx) {
    const H3 = window.Horn3D, out = []; if (!zx || !H3 || !npcShown()) return out;
    for (const n of proj.npcs || []) {
      if (n.hidden) continue; const P = npcPose(n); if (!P) continue;
      const m = new H3.Mesh(), WM = (p) => [zx(p[2]), p[0], p[1]], col = col01(npcCol(n));
      const nv = (a) => { const l = Math.hypot(...a) || 1; return a.map((q) => q / l); }, cr = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
      const bones = npcEdges(npcClip(n)).map((e) => [e, 9, 6]).concat(P.lTh0 ? NPC_FINGERS.map((e) => [e, 3.5, 4]) : []);
      for (const [[a, b], r, N] of bones) {   // each bone a tube: limbs 18 mm across (6 sides), fingers 7 mm (4 sides)
        if (!P[a] || !P[b]) continue;
        const A = WM(P[a]), B = WM(P[b]), dv = nv([B[0] - A[0], B[1] - A[1], B[2] - A[2]]), e1 = nv(cr(dv, Math.abs(dv[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0])), e2 = cr(dv, e1);
        const ring = (c) => Array.from({ length: N }, (_, i) => { const t = i / N * 2 * Math.PI; return [0, 1, 2].map((k2) => c[k2] + r * (Math.cos(t) * e1[k2] + Math.sin(t) * e2[k2])); });
        const ra = ring(A), rb = ring(B); for (let i = 0; i < N; i++) m.quad(ra[i], ra[(i + 1) % N], rb[(i + 1) % N], rb[i]);
      }
      const hc = WM(P.head.map((v, i) => (v + P.crown[i]) / 2)), R = 95, NA = 14, NB = 8, S = (i, k2) => { const th = i / NA * 2 * Math.PI, ph = k2 / NB * Math.PI; return [hc[0] + R * Math.sin(ph) * Math.cos(th), hc[1] + R * Math.sin(ph) * Math.sin(th), hc[2] + R * Math.cos(ph)]; };
      for (let k2 = 0; k2 < NB; k2++) for (let i = 0; i < NA; i++) { const a = S(i, k2), b = S(i + 1, k2), d = S(i, k2 + 1), e = S(i + 1, k2 + 1); if (k2) m.tri(a, d, b); if (k2 < NB - 1) m.tri(b, d, e); }
      for (const e of npcEars(P)) {   // the ear mics: an arrow out of each side of the head (shaft, then head)
        const a = earDir(e.an, e.el || 0), at = (t) => WM([e.x + t * a[0], e.y + t * a[1], e.z + t * a[2]]);
        const p0 = at(0), p1 = at(90), p2 = at(170), dv = nv([p2[0] - p0[0], p2[1] - p0[1], p2[2] - p0[2]]), e1 = nv(cr(dv, Math.abs(dv[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0])), e2 = cr(dv, e1), N = 12;
        const ring = (c, r) => Array.from({ length: N }, (_, i) => { const t = i / N * 2 * Math.PI; return [0, 1, 2].map((k2) => c[k2] + r * (Math.cos(t) * e1[k2] + Math.sin(t) * e2[k2])); });
        const s0 = ring(p0, 9), s1 = ring(p1, 9), h1 = ring(p1, 30);
        for (let i = 0; i < N; i++) { const j = (i + 1) % N; m.quad(s0[i], s0[j], s1[j], s1[i]); m.tri(p2, h1[i], h1[j]); m.tri(p1, h1[j], h1[i]); }
      }
      out.push({ key: 'npc', mesh: m, color: col, edge: col, nopick: true, nofit: true });
    }
    return out;
  }
  let npcZX = null;   // the 3-D view's room-across -> 3-D mapping, kept from its last build
  let activePan = null;   // the acoustic panel selected (its chip), else null: the cabinet on screen
  const panSel = () => (activePan != null && proj.mic && proj.mic.panels && proj.mic.panels[activePan]) || null;
  function selectPanel(i) { activePan = i; activeNpc = null; renderCabTabs(); refreshLegend(); }
  function panelsChanged() { roomUpdate(); simulate(); saveProject(); draw(); renderCabTabs(); }
  /** a sensible spot on a surface for a w x h panel: where the mic's first reflections land, roughly */
  function panelSpot(sf, w, h, shelf) {
    const rm = room, mc = proj.mic || {}, z = micZAbs(), out = rm && isFinite(mc.x) ? Math.abs(rm.xw - mc.x) / 2 : 1000, my = rm && isFinite(mc.y) ? mc.y - rm.yf : 600;
    if (sf === 'back' && shelf) { const sub = subCab(), sw = (sub.W || 500) + 2 * (sub.t || 18), row = (copiesOf(sub) - 1) * copyPitch(sub); return { u: Math.round(cabZ(sub) + row + sw / 2 + 152.4 + w / 2), v: Math.round(h / 2) }; }   // beside the sub, 6" off it
    if (sf === 'back') return { u: Math.round(z), v: Math.round(h / 2) };
    if (sf === 'left' || sf === 'right') return { u: Math.round(Math.max(w / 2, out)), v: Math.round(Math.max(h / 2, my)) };
    return { u: Math.round(z), v: Math.round(Math.max(h / 2, out)) };
  }
  // room treatments: fiberglass panels, bookshelves / record shelves, couches. Floor-bound kinds stand on the floor
  // against a wall (limits in inches: [min, max, default]).
  const SHELF = { w: [9, 96, 24], h: [36, 144, 96], d: [9, 18, 12] };
  const COUCH = { w: [48, 120, 84], h: [24, 48, 34], d: [20, 48, 38], seat: [10, 30, 18] };   // inches: [least, most, to start]; depth includes the 10" back
  const COUCH_BACK = 254, COUCH_SEAT = 457.2;   // a couch is two thick slabs in an L: a 10" back against the wall, an 18" seat on the floor
  const KINDS = {
    fiber: { name: 'Fiberglass panel (absorber)', label: 'Panel', col: '#e0a85a', dims: { w: 609.6, h: 1219.2, d: 101.6 } },
    shelf: { name: 'Bookshelf / record shelf (diffuser + absorber)', label: 'Shelf', col: '#9a6a3c', floor: true, lim: SHELF, dLabel: 'Depth' },
    couch: { name: 'Couch (absorber)', label: 'Couch', col: '#7d90a8', floor: true, lim: COUCH, dLabel: 'Depth', hLabel: 'Back height' },
  };
  const kindOf = (q) => (q && KINDS[q.kind] ? q.kind : 'fiber');
  const KIND = (q) => KINDS[kindOf(q)];
  const KIND_TXT = {
    fiber: 'A slab of fiberglass flat on a wall, the floor or the ceiling. It soaks the first reflection that lands on it, and the sound that passes through it.',
    shelf: 'A shelf of books or records standing on the floor against a wall: the uneven spines scatter (diffuse) what reaches them and soak up a modest part (about 30–40 % full, from 125 Hz up; RoomTreat). Fuller shelves do more.',
    couch: 'A couch on the floor against a wall, one L-shaped upholstered solid: a 10" thick back up to its back height, and a seat (18" high to start; 10–30") out to its depth. Each soaks what lands on it (upholstered seating: about 20 % at 125 Hz to 65 % at 1 kHz) and blocks what passes through. Pull it off the wall with the air gap.',
  };
  /** set a treatment to a kind: its default size, a surface it can go on, a spot, and the fields it uses */
  function applyKind(q, k) {
    const K = KINDS[k], fl = !!K.floor;
    const [w, h, d] = fl ? [K.lim.w[2], K.lim.h[2], K.lim.d[2]].map((v) => v * 25.4) : [K.dims.w, K.dims.h, K.dims.d];
    Object.assign(q, { w, h, d });
    if (k === 'fiber') { delete q.kind; q.dens = q.dens || 48; } else { q.kind = k; delete q.dens; }
    if (k === 'shelf') q.full = q.full != null ? q.full : 0.9; else delete q.full;
    if (k === 'couch') delete q.pans;
    if (k !== 'fiber') delete q.tilt;
    if (k !== 'couch') { delete q.crot; delete q.seat; } else q.seat = q.seat || COUCH.seat[2] * 25.4;
    if (fl && !/^(back|left|right)$/.test(q.surf)) q.surf = 'back';
    Object.assign(q, panelSpot(q.surf, q.w, q.h, fl)); if (fl) q.v = q.h / 2;
    if (/^(Panel|Shelf|Couch) \d+$/.test(q.name || '')) q.name = K.label + ' ' + q.name.split(' ')[1];
    return q;
  }
  /** what's wrong with a treatment's sizes, or null */
  function kindErr(q) {
    const K = KIND(q), inR = (x, [a, b]) => x >= a * 25.4 - 0.5 && x <= b * 25.4 + 0.5;
    if (K.floor) {
      const L = K.lim; if (!inR(q.w, L.w) || !inR(q.h, L.h) || !inR(q.d, L.d)) return `${K.label}: width ${L.w[0]}–${L.w[1]}", ${(K.hLabel || 'height').toLowerCase()} ${L.h[0]}–${L.h[1]}", depth ${L.d[0]}–${L.d[1]}".`;
      if (q.full != null && !(q.full >= 0 && q.full <= 1)) return 'Fullness: 0 to 100 %.';
      if (q.kind === 'couch' && q.seat != null && (!inR(q.seat, COUCH.seat) || q.seat > q.h - 50.8)) return `Seat height: ${COUCH.seat[0]}–${COUCH.seat[1]}", and at least 2" below the back.`;
    } else {
      if (!(q.w > 0 && q.h > 0 && q.d > 0)) return 'Width, height and thickness need sizes above zero.';
      if (!(q.dens >= 2 && q.dens <= 300)) return imperial() ? 'Density: between 0.12 and 18.7 lb/ft³.' : 'Density: between 2 and 300 kg/m³.';
    }
    if (!isFinite(q.u) || !isFinite(q.v)) return 'Set where it goes.';
    return null;
  }
  const kindOpts = (k) => Object.entries(KINDS).map(([key, K]) => `<option value="${key}" ${key === k ? 'selected' : ''}>${K.name}</option>`).join('');
  function panelDialog(i) {
    const ps = proj.mic.panels = proj.mic.panels || [], old = ps[i], isNew = !old;
    let q = old ? { ...old } : applyKind({ surf: 'back', name: 'Panel ' + (ps.length + 1) }, 'fiber');
    const U = USUF[unit()].trim(), dU = imperial() ? 'lb/ft³' : 'kg/m³', dv = (kg) => +(imperial() ? kg / LBFT3 : kg).toFixed(imperial() ? 2 : 1);
    const cap = (t) => t[0].toUpperCase() + t.slice(1);
    const f = (id, v, len = true) => `<input class="num" id="${id}" type="text" inputmode="decimal" ${len ? 'data-len="1"' : ''} value="${v}" style="width:6em">`;
    modal(`<h3 style="margin:0" id="pnTitle"></h3>
      <div class="note" id="pnWhat"></div>
      <div class="grid2">
        <label>Name <input type="text" id="pnName" value="${esc(q.name || '')}"></label>
        <label>Type <select id="pnKind">${kindOpts(kindOf(q))}</select></label>
        <label>Goes on <select id="pnSurf">${Object.entries(SURF).map(([k, v]) => `<option value="${k}" ${k === q.surf ? 'selected' : ''}>${v[0]}</option>`).join('')}</select></label>
        <label>Width (${U}) ${f('pnW', toU(q.w))}</label>
        <label><span id="pnHl">Height</span> (${U}) ${f('pnH', toU(q.h))}</label>
        <label><span id="pnDl">Thickness</span> (${U}) ${f('pnD', toU(q.d))}</label>
        <label id="pnKrow">Density (${dU}) ${f('pnK', dv(q.dens || 48), false)}</label>
        <label id="pnFrow">Fullness (%) ${f('pnF', Math.round((q.full != null ? q.full : 0.9) * 100), false)}</label>
        <label><span id="pnUl"></span> (${U}) ${f('pnU', toU(q.u))}</label>
        <label id="pnVrow"><span id="pnVl"></span> (${U}) ${f('pnV', toU(q.v))}</label>
      </div>
      <div class="note" id="pnNote"></div>
      <div class="row">${isNew ? '' : '<button id="pnDel">Remove</button><span class="grow" style="flex:1"></span>'}<button id="pnOk" class="primary">${isNew ? 'Add' : 'Save'}</button></div>`, (m, close) => {
      const g = (id) => m.querySelector('#' + id);
      const show = () => {   // the fields this kind uses
        const k = g('pnKind').value, K = KINDS[k], fl = !!K.floor;
        [...g('pnSurf').options].forEach((o) => { o.disabled = fl && !/^(back|left|right)$/.test(o.value); });
        const T = SURF[g('pnSurf').value]; g('pnUl').textContent = cap(T[1]); g('pnVl').textContent = cap(T[2]);
        g('pnKrow').style.display = k === 'fiber' ? '' : 'none'; g('pnFrow').style.display = k === 'shelf' ? '' : 'none'; g('pnVrow').style.display = fl ? 'none' : '';
        g('pnDl').textContent = K.dLabel || 'Thickness'; g('pnHl').textContent = K.hLabel || 'Height';
        g('pnTitle').textContent = (isNew ? 'Add ' : '') + (k === 'fiber' ? (isNew ? 'an acoustic panel' : 'Acoustic panel') : (isNew ? 'a ' + K.label.toLowerCase() : K.label));
        g('pnWhat').textContent = KIND_TXT[k];
        const sf = g('pnSurf').value;
        g('pnNote').textContent = (fl ? (sf === 'back' ? `Across: from the room’s centre line to its middle (+ toward the right-hand wall as you face the speakers from the mic).` : 'From back wall: to its middle.') + ` Width ${K.lim.w[0]}–${K.lim.w[1]}", ${(K.hLabel || 'height').toLowerCase()} ${K.lim.h[0]}–${K.lim.h[1]}", depth ${K.lim.d[0]}–${K.lim.d[1]}".`
          : sf === 'back' ? 'Across: from the room’s centre line (+ toward the right-hand wall as you face the speakers from the mic). Up: to the panel’s middle, from the floor.'
          : sf === 'left' || sf === 'right' ? 'From back wall: to the panel’s middle. Up: to its middle, from the floor.'
          : 'Across: from the room’s centre line. From back wall: to the panel’s middle.') + (room ? '' : ' Turn on the room surfaces in the Mic bar for it to count.');
      };
      const fill = () => { g('pnName').value = q.name || ''; g('pnSurf').value = q.surf; g('pnW').value = toU(q.w); g('pnH').value = toU(q.h); g('pnD').value = toU(q.d); g('pnU').value = toU(q.u); g('pnV').value = toU(q.v); };
      show();
      g('pnKind').onchange = () => { q.name = g('pnName').value.trim(); q.surf = g('pnSurf').value; applyKind(q, g('pnKind').value); fill(); show(); };
      g('pnSurf').onchange = () => { const w = parseL(g('pnW').value) || q.w, h = parseL(g('pnH').value) || q.h, p = panelSpot(g('pnSurf').value, w, h, !!KINDS[g('pnKind').value].floor); g('pnU').value = toU(p.u); g('pnV').value = toU(p.v); show(); };
      g('pnOk').onclick = () => {
        const k = g('pnKind').value, K = KINDS[k], n = { ...q, name: g('pnName').value.trim() || undefined, surf: g('pnSurf').value, w: parseL(g('pnW').value), h: parseL(g('pnH').value), d: parseL(g('pnD').value), u: parseL(g('pnU').value), v: parseL(g('pnV').value) };
        if (k === 'fiber') { delete n.kind; delete n.full; let dk = parseFloat(g('pnK').value); if (imperial()) dk *= LBFT3; n.dens = +dk.toFixed(2); }
        else { n.kind = k; delete n.dens; if (k === 'shelf') n.full = parseFloat(g('pnF').value) / 100; else delete n.full; }
        if (K.floor) n.v = n.h / 2;   // stands on the floor
        const err = kindErr(n); if (err) { flash(err); return; }
        if (isNew) ps.push(n); else ps[i] = n;
        close(); panelsChanged();
      };
      if (g('pnDel')) g('pnDel').onclick = () => { ps.splice(i, 1); if (activePan === i) activePan = null; close(); panelsChanged(); refreshLegend(); };
    });
  }
  /** a shelf of books / records: octave absorption (125 Hz - 2 kHz) full (RoomTreat ~0.30-0.40) vs an empty wooden shelf,
   *  and how much of what it doesn't absorb is scattered off the mirror direction (assumed: rises as the wavelength
   *  nears the spines' unevenness). The mirror (specular) reflection keeps (1 - a)(1 - s) of the energy. */
  const SHELF_A = { full: [0.30, 0.40, 0.40, 0.30, 0.30], empty: [0.15, 0.11, 0.10, 0.07, 0.06], scat: [0.10, 0.25, 0.45, 0.60, 0.70] };
  /** a couch: upholstered seating (unoccupied, typical published values 125 Hz - 2 kHz) and a little scattering */
  const COUCH_A = { a: [0.19, 0.37, 0.56, 0.67, 0.61], scat: [0.05, 0.10, 0.15, 0.20, 0.25] };
  function bandAt(a, f) {
    if (f <= BANDS[0]) return a[0]; if (f >= BANDS[4]) return a[4];
    let i = 0; while (f > BANDS[i + 1]) i++; const t = Math.log(f / BANDS[i]) / Math.log(BANDS[i + 1] / BANDS[i]); return a[i] + (a[i + 1] - a[i]) * t;
  }
  function shelfR(q, f) {
    const fu = Math.max(0, Math.min(1, q.full != null ? q.full : 0.9));
    const al = bandAt(SHELF_A.empty, f) + (bandAt(SHELF_A.full, f) - bandAt(SHELF_A.empty, f)) * fu, sc = bandAt(SHELF_A.scat, f) * (0.3 + 0.7 * fu);
    return { r: Math.sqrt(Math.max(0, (1 - al) * (1 - sc))), i: 0 };
  }
  function couchR(q, f) { const al = bandAt(COUCH_A.a, f), sc = bandAt(COUCH_A.scat, f); return { r: Math.sqrt(Math.max(0, (1 - al) * (1 - sc))), i: 0 }; }
  /** a couch's L outline (profile across its wall, and y) from its back and seat slabs, inner corner first.
   *  Returns { ax: 0 (x) or 2 (z), poly: [[p, y], ...] } */
  function couchL(b, s, wall, side) {
    const ax = wall === 'back' ? 0 : 2, lo = ['x0', 'y0', 'z0'][ax], hi = ['x1', 'y1', 'z1'][ax];
    const out = wall === 'back' ? -side : wall === 'left' ? 1 : -1;   // the direction into the room
    const bw = out > 0 ? b[lo] : b[hi], bf = out > 0 ? b[hi] : b[lo], sf = out > 0 ? s[hi] : s[lo];
    let poly = [[bf, s.y1], [sf, s.y1], [sf, b.y0], [bw, b.y0], [bw, b.y1], [bf, b.y1]];
    let A = 0; for (let i = 0; i < poly.length; i++) { const [x1, y1] = poly[i], [x2, y2] = poly[(i + 1) % poly.length]; A += x1 * y2 - x2 * y1; }
    if (A < 0) poly = [poly[0], ...poly.slice(1).reverse()];   // counter-clockwise, still from the inner corner
    return { ax, poly };
  }
  /** a couch is two slabs: its back on the wall it stands against, its seat on the floor in front of that */
  function couchParts(q, Wr) {
    const gp = q.gap || 0, sd = Math.max(50, q.d - COUCH_BACK), grp = {}, crot = +q.crot || 0;
    q = { ...q, grp, crot, wall: q.surf };
    const back = { ...q, v: q.h / 2, d: COUCH_BACK, part: 'back', pan: 0, nolayer: gp > 76.2 };
    const seat = q.surf === 'back' ? { ...q, surf: 'floor', u: q.u, v: gp + COUCH_BACK + sd / 2, w: q.w, h: sd, d: q.seat || COUCH_SEAT, gap: 0, part: 'seat', pan: 0 }
      : { ...q, surf: 'floor', u: q.surf === 'left' ? -Wr / 2 + gp + COUCH_BACK + sd / 2 : Wr / 2 - gp - COUCH_BACK - sd / 2, v: q.u, w: sd, h: q.w, d: q.seat || COUCH_SEAT, gap: 0, part: 'seat', pan: 0 };
    return [back, seat];
  }
  /** a panel's box in the room (x as in the side view, y up, z across from the room's centre) */
  function panelBox(q, R) {
    const sd = R.side || 1, ox = (o) => R.xw - sd * o, gp = q.gap || 0, lo = (a, b) => Math.min(a, b), hi = (a, b) => Math.max(a, b);
    let b;
    if (q.surf === 'back') { const a = R.xw - sd * gp, c = R.xw - sd * (gp + q.d); b = { x0: lo(a, c), x1: hi(a, c), y0: R.yf + q.v - q.h / 2, y1: R.yf + q.v + q.h / 2, z0: q.u - q.w / 2, z1: q.u + q.w / 2 }; }
    else if (q.surf === 'floor' || q.surf === 'ceil') { const a = ox(q.v - q.h / 2), c = ox(q.v + q.h / 2), y0 = q.surf === 'floor' ? R.yf + gp : R.yc - gp - q.d; b = { x0: lo(a, c), x1: hi(a, c), y0, y1: y0 + q.d, z0: q.u - q.w / 2, z1: q.u + q.w / 2 }; }
    else { const a = ox(q.u - q.w / 2), c = ox(q.u + q.w / 2), z0 = q.surf === 'left' ? -R.Wr / 2 + gp : R.Wr / 2 - gp - q.d; b = { x0: lo(a, c), x1: hi(a, c), y0: R.yf + q.v - q.h / 2, y1: R.yf + q.v + q.h / 2, z0, z1: z0 + q.d }; }
    return Object.assign(b, { dens: q.dens || 48, frac: 1, face: Math.min(q.w, q.h), zc: 0, rot: null, kind: q.kind, full: q.full });
  }
  function delCab(i) {
    if (proj.cabs.length < 2) return;
    if (!confirm(`Remove “${proj.cabs[i].name}” from this project? Download the project first if you want to keep it.`)) return;
    proj.cabs[proj.active] = design;
    if (i === proj.active) { proj.cabs.splice(i, 1); proj.hist.splice(i, 1); proj.active = Math.min(i, proj.cabs.length - 1); design = proj.cabs[proj.active]; undo.length = 0; redo.length = 0; takeHist(); showCab(); return; }
    proj.cabs.splice(i, 1); proj.hist.splice(i, 1); if (i < proj.active) proj.active--;
    saveProject(); renderCabTabs(); drawChart(); refreshLegend();
  }
  /** the other cabinets' boards as outlines, for drawing them around the one being edited. They share its space. */
  const otherQ = new Map();
  function otherCabs() {
    const out = [];
    proj.cabs.forEach((d, i) => {
      if (i === proj.active || !d || !d.panels || d.hidden) return;
      const key = JSON.stringify([d.panels, d.t, d.arcs]); let q = otherQ.get(i);
      if (!q || q.key !== key) {
        let quads = []; try { HG.computeJoints(d); quads = d.panels.map((p) => HG.panelQuad(p, d.t)); } catch (e) { quads = []; }
        q = { key, quads }; otherQ.set(i, q);
      }
      out.push({ d, i, quads: q.quads });
    });
    if (out.length) try { HG.computeJoints(design); } catch (e) { }   // the joints are kept per call: put this cabinet's back
    return out;
  }
  /** move a whole cabinet in the side view (boards, curved boards, dividers, air paths, drivers) */
  function shiftDesign(d, dx, dy) {
    const r = (v) => Math.round(v * 100) / 100;
    for (const p of d.panels || []) { p.x1 = r(p.x1 + dx); p.y1 = r(p.y1 + dy); p.x2 = r(p.x2 + dx); p.y2 = r(p.y2 + dy); }
    for (const p of d.boundaries || []) { p.x1 = r(p.x1 + dx); p.y1 = r(p.y1 + dy); p.x2 = r(p.x2 + dx); p.y2 = r(p.y2 + dy); }
    for (const g of d.arcs || []) for (const k of ['a', 'm', 'b']) if (g[k]) g[k] = { x: r(g[k].x + dx), y: r(g[k].y + dy) };
    for (const p of d.paths || []) p.pts = (p.pts || []).map((q) => ({ ...q, x: r(q.x + dx), y: r(q.y + dy) }));
    for (const v of d.drivers || []) { v.x = r(v.x + dx); v.y = r(v.y + dy); }
    for (const f of d.fills || []) { f.x = r(f.x + dx); f.y = r(f.y + dy); }   // fiberglass fills follow their chamber
    if (d.target && d.target.pts) { /* frequencies, not positions */ }
  }
  const boxOf = (d) => { let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity; for (const p of d.panels || []) { const h = (p.t || d.t || 18) / 2; x0 = Math.min(x0, p.x1 - h, p.x2 - h); x1 = Math.max(x1, p.x1 + h, p.x2 + h); y0 = Math.min(y0, p.y1 - h, p.y2 - h); y1 = Math.max(y1, p.y1 + h, p.y2 + h); } return isFinite(x0) ? { x0, x1, y0, y1 } : null; };

  // ---------------------------------------------------------------- microphone
  // One mic for the whole project, in the shared side-view space (on the cabinets' middle plane). Every mouth, port and
  // open cone is a source at its real position: its 1 m pressure (same weighting as Hornresp's power response) is scaled
  // by 1/r and delayed by r/c. Time zero is sound leaving the anchor (by default the sub's front port), so a mic 1 m out
  // from it reads like the usual 1 m response. Directivity and the floor are not modelled beyond the radiation space.
  const micOn = () => !!(proj.mic && proj.mic.on !== false && isFinite(proj.mic.x));
  /** the radius (m) of the sphere that stands in for a cabinet when working out how sound bends round it: the sphere of
   *  the box's outside volume, 5% bigger (fitted to a boundary-element solve of a 330 x 330 x 270 mm box, see README) */
  const boxR = (d) => { const b = boxOf(d); if (!b) return 0; const V = (b.x1 - b.x0) * (b.y1 - b.y0) * ((d.W || 500) + 2 * (d.t || 18)) / 1e9; return 1.05 * Math.cbrt(3 * V / (4 * Math.PI)); };
  /** where each radiator of a cabinet sits: {x, y, nx, ny} (mm, outward normal), in the solver's radiator order */
  function radGeo(d, A2, Pp, raw) {   // raw: without the cabinet's rotation (where the mic's default spot is measured from)
    const out = Pp.radiators.map((r) => {
      const m = /path (\d+) (start|end)/.exec(r.label || '');
      if (m) {
        const P = (A2.paths || []).find((q) => q.src.id === +m[1]); if (!P || !P.m.samples.length) return null;
        const end = m[2] === 'end', s0 = end ? P.sB : P.sA;
        let q = P.m.samples[0]; for (const v of P.m.samples) if (Math.abs(v.s - s0) < Math.abs(q.s - s0)) q = v;
        const L = Math.hypot(q.tx, q.ty) || 1;
        return { x: q.x, y: q.y, nx: (end ? 1 : -1) * q.tx / L, ny: (end ? 1 : -1) * q.ty / L, S: r.S, kind: 'opening', port: (P.ends || []).some((e) => e.endCorr) || (P.sB - P.sA) <= 500 };
      }
      if (r.did != null) {   // an open cone face: the driver's own position
        const dd = (d.drivers || []).find((q) => q.id === r.did); if (!dd) return null;
        const L = Math.hypot(dd.nx, dd.ny) || 1, nx = dd.nx / L, ny = dd.ny / L, sg = r.label === 'driver rear' ? -1 : 1;
        if (r.horn) {   // a horn's mouth on the board's front face; va: the axis its narrow coverage is along (up and down unless turned)
          const o = (d.t || 18) / 2 + 6, va = r.horn.rot ? { x: 0, y: 0, z: 1 } : { x: -ny, y: nx, z: 0 };
          return { x: dd.x + nx * o, y: dd.y + ny * o, nx, ny, S: r.S, kind: 'horn', va, hz: { dn: r.horn.h / 1000, dw: r.horn.w / 1000,   /* the mouth across its narrow and wide coverage (turning it only turns va) */ tn: r.horn.cV * Math.PI / 360, tw: r.horn.cH * Math.PI / 360, S: r.S, m: d.space || 1, pr: d.splMode === 'pressure' } };
        }
        const off = sg > 0 ? (d.t || 18) / 2 : -(driverDims(dd.key).depth || 100);
        return { x: dd.x + nx * off, y: dd.y + ny * off, nx: nx * sg, ny: ny * sg, S: r.S, kind: 'cone' };
      }
      return null;
    });
    if (!raw) {   // each copy tilted and panned about its own centre: its own source position (g.cp[k])
      const Rs = copyOffsets(d).map((_, k) => cabRot(d, k));
      if (Rs.some(Boolean)) out.forEach((g) => { if (!g) return; g.cp = Rs.map((R) => (R ? rotPt(R, g.x, g.y) : { x: g.x, y: g.y, z: 0 })); g.cn = Rs.map((R) => (R ? rotPt({ ...R, px: 0, py: 0 }, g.nx, g.ny) : { x: g.nx, y: g.ny, z: 0 }));
        if (g.va) g.cva = Rs.map((R) => (R ? rotPt({ ...R, px: 0, py: 0 }, g.va.x, g.va.y, g.va.z) : g.va)); });   // and a horn's narrow axis
    }
    const bR = boxR(d); out.forEach((g) => { if (g && !g.hz) g.br = bR; });   // the box a cone or port sits in, for how sound gets round it
    out.free = 1 / (2 * (d.space || 1));
    out.copies = copyOffsets(d);   // sideways offsets of the copies (mm)
    out.zc = cabZ(d);              // the cabinet's own sideways spot in the room   // its pressure in free space (4pi): the floor and wall come back as image sources
    return out;
  }
  let designLive = null;   // set while another cabinet's design is swapped in to be solved
  const geoCache = new Map();
  /** a cabinet's analysis, solver network and radiator positions (the one on screen uses the live analysis) */
  function cabGeo(d) {
    if (d === design) { if (!A || !A.net || !A.net.drivers.length) return null; try { const Pp = HC.prepare(A.net); return { A, Pp, geo: radGeo(d, A, Pp, true) }; } catch (e) { return null; } }
    const key = JSON.stringify([d.panels, d.paths, d.drivers, d.W, d.t, d.boundaries, d.arcs]);
    const c = geoCache.get(d); if (c && c.key === key) return c.v;
    const keep = design; let v = null;
    try { designLive = keep; design = d; const A2 = HG.analyse(d, libFn); if (A2.net && A2.net.drivers.length) { const Pp = HC.prepare(A2.net); v = { A: A2, Pp, geo: radGeo(d, A2, Pp, true) }; } }
    catch (e) { v = null; } finally { design = keep; designLive = null; try { HG.computeJoints(design); } catch (e) { } }
    geoCache.set(d, { key, v }); return v;
  }
  /** the sub: the cabinet with the most cone area (one cabinet: that one) */
  function subCab() {
    let best = design, bs = -1;
    const cur = designLive || design;   // while another cabinet is swapped in to be solved, the real one on screen
    let list = proj.cabs.length ? proj.cabs.map((d, i) => (i === proj.active ? cur : d)) : [cur];   // the one on screen may be newer than proj.cabs
    list = list.filter((d) => d && !d.hidden); if (!list.length) list = [cur];   // hidden cabinets aren't heard
    for (const d of list) {
      const keep = design; let sd = 0;
      try { design = d; for (const dd of d.drivers || []) { const sp = specOf(dd.key); if (sp && sp.Sd) sd += sp.Sd * (dd.n || 1); } } finally { design = keep; }
      if (sd > bs) { bs = sd; best = d; }
    }
    return best;
  }
  /** default mic: 1 m out from the sub's front opening (its biggest mouth or port facing sideways), else its cone */
  function micDefault() {
    const d = subCab(), g = cabGeo(d); if (!g) return null;
    const ops = g.geo.filter((q) => q && q.kind === 'opening'), side = ops.filter((q) => Math.abs(q.nx) >= Math.abs(q.ny));
    const pick = (arr) => arr.reduce((a, q) => (!a || q.S > a.S ? q : a), null);
    const o = pick(side) || pick(ops) || pick(g.geo.filter((q) => q && (q.kind === 'cone' || q.kind === 'horn')));
    if (!o) return null;
    return { x: o.x + o.nx * 1000, y: o.y + o.ny * 1000, ax: o.x, ay: o.y, cab: d.name || 'the sub', what: o.kind === 'cone' ? 'cone' : o.kind === 'horn' ? 'horn mouth' : o.port ? 'port' : 'mouth' };
  }
  /** follow the default while the mic hasn't been moved by hand */
  function micUpdate() {
    if (proj.mic && proj.mic.off != null) {   // older projects: one "speakers off centre" for all becomes each cabinet's own
      for (const d of proj.cabs.length ? proj.cabs.map((c, i) => (i === proj.active ? design : c)) : [design]) if (d && d.off == null) d.off = proj.mic.off;
      delete proj.mic.off;
    }
    if (proj.mic && proj.mic.auto) { const m = micDefault(); if (m) { Object.assign(proj.mic, m); proj.mic.side = m.x < m.ax ? 1 : -1; } }
    roomUpdate();
  }
  /** the floor (the bottom of the lowest cabinet) and the back wall (behind the cabinets, on the side away from the mic) */
  let room = null;
  function roomUpdate() {
    const mc = proj.mic; room = null; if (!mc || !(mc.floor || mc.wall || mc.ceil || mc.sides)) return;
    let list = proj.cabs.length ? proj.cabs.map((d, i) => (i === proj.active ? design : d)) : [design];
    list = list.filter((d) => d && !d.hidden); if (!list.length) list = [design];   // hidden cabinets don't shape the room
    let y0 = Infinity, x0 = Infinity, x1 = -Infinity, bot = null, botB = null;
    for (const d of list) { const b = boxOf(d); if (b) { if (b.y0 < y0) { y0 = b.y0; bot = d; botB = b; } x0 = Math.min(x0, b.x0); x1 = Math.max(x1, b.x1); } }
    if (!isFinite(y0)) return;
    const side = mc.side || (isFinite(mc.x) && mc.x > (x0 + x1) / 2 ? -1 : 1), gap = Math.max(0, mc.gap || 0);
    // the gap is from the back of the bottom cabinet (the one on the floor); a cabinet sticking out further back holds the wall off
    const back = side > 0 ? botB.x1 : botB.x0, far = side > 0 ? x1 : x0;
    let xw = back + side * gap; const held = side * (far - xw) > 0; if (held) xw = far;
    const H = Math.max(300, mc.ceilH || 3657.6);   // ceiling height above the floor
    // side walls: the room's width runs across the cabinets (into the screen); the cabinets' middle plane sits `off` from the room's centre
    const cabW = Math.max(...list.map((d) => (copiesOf(d) - 1) * copyPitch(d) + (d.W || 500) + 2 * (d.t || 18))), Wr = Math.max(cabW + 50, mc.roomW || 4876.8);
    const mat = Object.assign({ floor: 'hardwood', ceil: 'sheetrock', wall: 'sheetrock', sides: 'sheetrock' }, mc.mat || {});
    const absorb = absorberPanels(list, { xw, side, yf: y0, yc: y0 + H, Wr: Math.max(cabW + 50, mc.roomW || 4876.8) });
    const own = (mc.panels || []).filter((q) => !q.hidden).flatMap((q) => Array.from({ length: Math.max(1, Math.round(q.copies || 1)) }, (_, k) => ({ ...q, u: q.u + k * (q.w + (q.copyGap || 0)), pan: q.kind === 'couch' ? 0 : +(((q.pans || [])[k]) || 0) }))).flatMap((q) => (q.kind === 'couch' ? couchParts(q, Wr) : [q])), PR = { xw, side, yf: y0, yc: y0 + H, Wr };
    const boxes = own.map((q) => panelBox(q, PR)), groups = new Map();
    own.forEach((q, i) => { if (q.grp && q.crot) { if (!groups.has(q.grp)) groups.set(q.grp, []); groups.get(q.grp).push(i); } });
    for (const idx of groups.values()) {   // a turned couch: both slabs about the couch's own centre, then back out of its wall
      const q0 = own[idx[0]], bs = idx.map((i) => boxes[i]), mn = (k) => Math.min(...bs.map((b) => b[k])), mxx = (k) => Math.max(...bs.map((b) => b[k]));
      const c = [(mn('x0') + mxx('x1')) / 2, (mn('y0') + mxx('y1')) / 2, (mn('z0') + mxx('z1')) / 2], fdir = isFinite(mc.x) ? (mc.x < c[0] ? -1 : 1) : -1, ph = fdir * q0.crot * Math.PI / 180;
      const M = [[Math.cos(ph), 0, -Math.sin(ph)], [0, 1, 0], [Math.sin(ph), 0, Math.cos(ph)]], gp = q0.gap || 0;
      const plane = q0.wall === 'back' ? [0, xw - side * gp, -side] : q0.wall === 'left' ? [2, -Wr / 2 + gp, 1] : [2, Wr / 2 - gp, -1], [ax, pl, into] = plane;
      let pen = 0;
      for (const b of bs) for (const x of [b.x0, b.x1]) for (const y of [b.y0, b.y1]) for (const z of [b.z0, b.z1]) { const d = [x - c[0], y - c[1], z - c[2]], P = [0, 1, 2].map((k) => c[k] + M[k][0] * d[0] + M[k][1] * d[1] + M[k][2] * d[2]); pen = Math.max(pen, into * (pl - P[ax])); }
      const shv = into * pen, lo = ['x0', 'y0', 'z0'][ax], hi = ['x1', 'y1', 'z1'][ax];
      idx.forEach((i) => { const b = boxes[i]; b[lo] += shv; b[hi] += shv; b.c = c.slice(); b.c[ax] += shv; b.M = M; own[i]._rot = true; own[i].nolayer = true; });
    }
    own.forEach((q, i) => {
      const b = boxes[i];
      if (q.pan || q.tilt) {   // tilted (about its width, + top / far edge out into the room), then turned about the vertical through its centre
        const c = [(b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2, (b.z0 + b.z1) / 2], fdir = isFinite(mc.x) ? (mc.x < c[0] ? -1 : 1) : -1, ph = fdir * (q.pan || 0) * Math.PI / 180, t = (q.tilt || 0) * Math.PI / 180;
        const mm = (A, B) => A.map((r) => [0, 1, 2].map((j) => r[0] * B[0][j] + r[1] * B[1][j] + r[2] * B[2][j]));
        const rxy = (a) => [[Math.cos(a), -Math.sin(a), 0], [Math.sin(a), Math.cos(a), 0], [0, 0, 1]], ryz = (a) => [[1, 0, 0], [0, Math.cos(a), -Math.sin(a)], [0, Math.sin(a), Math.cos(a)]];
        const T = q.surf === 'back' ? rxy(side * t) : q.surf === 'floor' ? rxy(-side * t) : q.surf === 'ceil' ? rxy(side * t) : ryz(q.surf === 'left' ? t : -t);
        const Pn = [[Math.cos(ph), 0, -Math.sin(ph)], [0, 1, 0], [Math.sin(ph), 0, Math.cos(ph)]];
        b.M = mm(Pn, T); b.c = c; q._rot = true;
        // keep it out of its surface: after the turn, push it back into the room until no corner goes through (it pivots on the edge against the wall)
        const gp = q.gap || 0, cn = [];
        for (const x of [b.x0, b.x1]) for (const y of [b.y0, b.y1]) for (const z of [b.z0, b.z1]) { const d = [x - c[0], y - c[1], z - c[2]]; cn.push([0, 1, 2].map((k) => c[k] + b.M[k][0] * d[0] + b.M[k][1] * d[1] + b.M[k][2] * d[2])); }
        const plane = q.surf === 'back' ? [0, xw - side * gp, -side] : q.surf === 'floor' ? [1, y0 + gp, 1] : q.surf === 'ceil' ? [1, y0 + H - gp, -1] : q.surf === 'left' ? [2, -Wr / 2 + gp, 1] : [2, Wr / 2 - gp, -1];
        const [ax, pl, into] = plane, pen = Math.max(0, ...cn.map((P) => into * (pl - P[ax])));   // into: the room side of the plane
        if (pen > 0) { const sh = into * pen, lo = ['x0', 'y0', 'z0'][ax], hi = ['x1', 'y1', 'z1'][ax]; b[lo] += sh; b[hi] += sh; c[ax] += sh; }
      }
      q._box = b;
      absorb.blocks.push(b); q.blk = absorb.blocks.length - 1;
    });
    const into = -side, cornersOf = (b) => { const out = []; for (const x of [b.x0, b.x1]) for (const y of [b.y0, b.y1]) for (const z of [b.z0, b.z1]) {
      if (!b.M) { out.push(x); continue; } const d = [x - b.c[0], y - b.c[1], z - b.c[2]]; out.push(b.c[0] + b.M[0][0] * d[0] + b.M[0][1] * d[1] + b.M[0][2] * d[2]); } return out; };
    let deep = Math.max(0, into * (x0 - xw), into * (x1 - xw), isFinite(mc.x) ? into * (mc.x - xw) : 0);
    for (const b of absorb.blocks) for (const x of cornersOf(b)) deep = Math.max(deep, into * (x - xw));
    if (mc.vol && mc.vol.on) deep = Math.max(deep, mc.vol.d[1] || 0);
    const ppl = npcShown() ? (proj.npcs || []).filter((n) => !n.hidden && npcClip(n)) : [];
    for (const n of ppl) if (n.kind !== 'sit') deep = Math.max(deep, (+n.d || 0) + 600);   // a dancer stands inside the room
    room = { xf: xw + into * deep, L: deep, absorbers: absorb.info, blocks: absorb.blocks, panels: own.concat(absorb.panels), mat, sides: !!mc.sides, Wr, cabW, floor: !!mc.floor, wall: !!mc.wall, ceil: !!mc.ceil, H, yc: y0 + H, yf: y0, xw, side, x0, x1, back, held, bottom: bot && (bot.name || 'the bottom cabinet'), gap: side * (xw - back) };
    if (ppl.length) peopleIn(room, ppl, mc);
  }
  /** each person's equivalent absorption (m² sabins), by octave band (125 Hz - 4 kHz); below 125 Hz it keeps falling at
   *  the same rate per octave (a body is small next to the wavelength), to 0.02 at the least */
  const PERSON_A = { f: [125, 250, 500, 1000, 2000, 4000], a: [0.29, 0.43, 0.51, 0.68, 0.71, 0.73] };
  function personA(f) {
    const F = PERSON_A.f, A = PERSON_A.a, o = Math.log2(f / F[0]);
    if (o <= 0) return Math.max(0.02, A[0] + (A[1] - A[0]) * o);
    if (f >= F[5]) return A[5];
    const i = Math.min(4, Math.floor(o)); return A[i] + (A[i + 1] - A[i]) * (o - i);
  }
  /** the NPCs in the room: their absorption spread over the room's surfaces (so the room decays faster, as an audience
   *  does), and each body (torso and legs, or a sitter's torso) as a box that shadows the paths crossing it */
  function peopleIn(rm, ppl, mc) {
    const W = rm.Wr / 1000, L = Math.max(0.5, rm.L / 1000), Hm = rm.H / 1000;
    rm.ppl = ppl.length;
    rm.S = Math.max(1, (mc.floor ? W * L : 0) + (mc.ceil ? W * L : 0) + (mc.wall ? W * Hm : 0) + (mc.sides ? 2 * L * Hm : 0));   // m², the surfaces that are there
    for (const n of ppl) {
      const c = npcClip(n), step = Math.max(1, Math.round(c.fps / 2)); let hx = 0, hz = 0, hy = 0, ny = 0, k = 0;
      for (let fi = 0; fi < npcLoopLen(c); fi += step) { const P = npcPose(n, fi); if (!P) continue; hx += P.hips[0]; hz += P.hips[2]; hy += P.hips[1]; ny += P.neck[1]; k++; }
      if (!k) continue; hx /= k; hz /= k; hy /= k; ny /= k;
      const y0 = n.kind === 'sit' ? hy - 120 : rm.yf, half = 175;   // a person: about 350 mm across, from the floor (or the seat) to the neck
      rm.blocks.push({ x0: hx - half, x1: hx + half, y0, y1: ny, z0: hz - half, z1: hz + half, dens: 48, frac: 1, face: 400, zc: 0, rot: null, kind: 'person', name: n.name });
    }
  }
  /** a room surface's absorption at f, with the people in the room added (their sabins over the surfaces' area) */
  function surfAlpha(rm, sf, f) { const a = alphaOf(rm.mat[sf], f); return rm.ppl ? Math.min(0.95, a + rm.ppl * personA(f) / rm.S) : a; }
  /** absorber cabinets (no driver, filled with fiberglass) standing against a room surface (within 3"): each copy becomes
   *  a panel on that surface, as thick as the cabinet is deep off it, with the fill's density */
  function absorberPanels(list, R) {
    const panels = [], info = [], blocks = [];
    for (const d of list) {
      if (!d || (d.drivers || []).length || !((d.fills || []).length || (d.linings || []).length)) continue;
      const b = boxOf(d); if (!b) continue;
      // filled: the whole depth is fiberglass. Lined only (fabric face with fiberglass behind it): the thickest lining,
      // with the rest of the depth as an air gap between it and the surface
      const fill = (d.fills || [])[0], lin = (d.linings || []).reduce((a, q) => (!a || q.d > a.d ? q : a), null);
      const dens = fill ? fill.dens || 48 : lin.dens || 48, half = (d.W || 500) / 2 + (d.t || 18), cx = (b.x0 + b.x1) / 2, cy = (b.y0 + b.y1) / 2;
      const back = R.side > 0 ? R.xw - b.x1 : b.x0 - R.xw;
      let best = null;
      copyOffsets(d).forEach((o, k) => {
        const z = cabZ(d) + o;
        const gaps = { back, floor: b.y0 - R.yf, ceil: R.yc - b.y1, left: (z - half) + R.Wr / 2, right: R.Wr / 2 - (z + half) };
        // the surfaces it's within 3" of; of those, the one it lies flat against (shallowest off it); else the nearest, for the message
        const depth = { back: b.x1 - b.x0, floor: b.y1 - b.y0, ceil: b.y1 - b.y0, left: 2 * half, right: 2 * half };
        const near = Object.keys(gaps).filter((k) => gaps[k] <= 76.2);
        const sf = near.length ? near.reduce((a, k) => (depth[k] < depth[a] ? k : a), near[0]) : Object.keys(gaps).reduce((a, k) => (gaps[k] < gaps[a] ? k : a), 'back');
        best = { sf, gap: gaps[sf] };
        // the box itself: what passes through it is soaked (fill: all of the path inside; lined only: the lining's share)
        const thin = Math.min(b.x1 - b.x0, b.y1 - b.y0, 2 * half);
        const dims = [b.x1 - b.x0, b.y1 - b.y0, 2 * half].sort((p, q) => p - q);
        blocks.push({ x0: b.x0, x1: b.x1, y0: b.y0, y1: b.y1, z0: z - half, z1: z + half, dens, face: dims[1], zc: z, rot: cabRot(d, k), frac: fill ? Math.min(1, fill.amt != null ? fill.amt : 1) : Math.min(1, lin.d / thin) });
        const bi = blocks.length - 1;
        if (gaps[sf] > 76.2) return;
        const out = Math.abs(cx - R.xw);
        const full = depth[sf] + Math.max(0, gaps[sf]), th = fill ? depth[sf] : Math.min(lin.d, depth[sf]), gap = fill ? 0 : Math.max(0, full - th);
        panels.push(sf === 'back' ? { surf: 'back', u: z, v: cy - R.yf, w: 2 * half, h: b.y1 - b.y0, d: th, gap, dens, derived: d.name, blk: bi }
          : sf === 'floor' || sf === 'ceil' ? { surf: sf, u: z, v: out, w: 2 * half, h: b.x1 - b.x0, d: th, gap, dens, derived: d.name, blk: bi }
          : { surf: sf, u: out, v: cy - R.yf, w: b.x1 - b.x0, h: b.y1 - b.y0, d: th, gap, dens, derived: d.name, blk: bi });
      });
      const pl = panels.filter((q) => q.derived === d.name).slice(-1)[0];
      info.push({ name: d.name || 'Cabinet', sf: best && best.sf, ok: !!best && best.gap <= 76.2, gap: best && best.gap, d: pl && pl.d, ag: pl && pl.gap, dens, thick: Math.min(b.x1 - b.x0, b.y1 - b.y0, 2 * half) });
    }
    return { panels, info, blocks };
  }
  // ---- the mic volume (Average over a volume). proj.mic.vol: { on, z: [lo, hi] sideways from the sub's middle,
  //      d: [lo, hi] out from the back wall, h: [lo, hi] above the floor } (mm). The response is averaged over a grid of
  //      mic points in that box: the energy mean at each frequency, after the cabinets are added point by point.
  const volOn = () => !!(proj.mic && proj.mic.vol && proj.mic.vol.on && room && room.wall && room.floor);
  // ---- how the mic listens (Mic bar switch). proj.mic.mode: 'omni' | 'cardioid' | 'volume' (Spatial average: the mic
  //      volume above) | 'dance' (Dancing sim: to come; listens like omni for now). Older projects: from the volume tick.
  const MIC_MODES = [
    ['omni', 'Omni', 'Hears every path at full strength from every direction, like a measurement mic'],
    ['cardioid', 'Cardioid', 'Aimed at the speakers (the reference point of the mic): a path arriving at angle θ off the aim is weighted (1 + cos θ) / 2, so sound from behind is nulled; the scattered (diffuse) energy counts a third, as it does for a real cardioid'],
    ['volume', 'Spatial average', 'Averages over a box of mic positions (a seat, a listening area): the energy mean over 9 across x 9 deep x 3 high points x the density (2 x 2 x 2 on the CPU), with the cabinets added at each point first. The three sliders become from-to ranges; drag the mic to move the whole box. Needs the floor and back wall.'],
    ['dance', 'Dancing sim', 'Listens at the ears of the NPCs (+ NPC Mic: dancing or sitting): each ear hears as a point on a rigid sphere head (8.75 cm, ears 10 degrees behind square): as an open mic in the bass, the far ear shadowed by the head higher up. Every frame of the clip; the response is the energy mean over all of them, and each ear has its own curve. Without a dancer it listens like omni.'],
  ];
  const micMode = () => { const mc = proj.mic || {}; return MIC_MODES.some(([k]) => k === mc.mode) ? mc.mode : mc.vol && mc.vol.on ? 'volume' : 'omni'; };
  /** the cardioid's aim (unit vector, level, toward the mic's reference point on the speakers, then panned), or null when it isn't cardioid */
  function micAim() {
    if (micMode() !== 'cardioid' || !room) return null;
    const mc = proj.mic, v0 = [mc.ax - mc.x, 0, cabZ(subCab()) - micZAbs()], L = Math.hypot(...v0);   // level: no tilt up or down
    const v = L > 1 ? v0.map((q) => q / L) : [room.side || 1, 0, 0];   // at the reference point itself: toward the back wall
    const pan = (+mc.pan || 0) * Math.PI / 180, hl = Math.hypot(v[0], v[2]);
    if (pan && hl > 1e-6) {   // Mic pan: turned about the vertical, + toward the right-hand wall as you face the speakers
      const hx = v[0] / hl, hz = v[2] / hl, sd = room.side || 1, rx = -sd * hz, rz = sd * hx, c = Math.cos(pan), sn = Math.sin(pan);
      v[0] = hl * (c * hx + sn * rx); v[2] = hl * (c * hz + sn * rz);
    }
    return v;
  }
  /** the cardioid drawn around the mic (offsets in mm, room axes x y z): its pickup, (1 + cos) / 2 x R, in the upright plane
   *  through the aim (vert) and in the level plane (flat), and the aim arrow's tip */
  function cardioidShape(aim, R) {
    const N = 72, up = [0, 1, 0], d = aim[1], e2 = [up[0] - aim[0] * d, up[1] - aim[1] * d, up[2] - aim[2] * d], l2 = Math.hypot(...e2) || 1;
    const ev = e2.map((q) => q / l2), hl = Math.hypot(aim[0], aim[2]) || 1, ah = [aim[0] / hl, 0, aim[2] / hl], eh = [-ah[2], 0, ah[0]];
    const loop = (a, b) => Array.from({ length: N + 1 }, (_, i) => { const t = i / N * 2 * Math.PI, r = R * (1 + Math.cos(t)) / 2; return [0, 1, 2].map((k) => r * (Math.cos(t) * a[k] + Math.sin(t) * b[k])); });
    return { vert: loop(aim, ev), flat: loop(ah, eh), tip: aim.map((q) => q * R * 1.25) };
  }
  function setMicMode(m) {
    const mc = proj.mic; mc.mode = m;
    if (m === 'volume' && room && room.wall && room.floor) {   // a box around where the mic is now: 4 ft across, 4 ft deep, 2 ft high
      if (!mc.vol) {
        const into = -(room.side || 1), dv = Math.max(0, into * (mc.x - room.xw)), hv = Math.max(0, mc.y - room.yf), zv = mc.z || 0, Hh = room.ceil ? room.H : 1e9;
        mc.vol = { z: [zv - 609.6, zv + 609.6], d: [Math.max(0, dv - 609.6), dv + 609.6], h: [Math.max(0, hv - 304.8), Math.min(Hh, hv + 304.8)] };
      }
      mc.vol.on = true; volCentre();
    } else if (mc.vol) mc.vol.on = false;
    roomUpdate(); simulate(); saveProject(); draw(); npcKick();   // the NPCs show (and dance) only with Dancing sim
  }
  /** the bounce counts the response is averaged over (proj.mic.orders; all of them when unset): the room is summed with
   *  every path of up to that many reflections, once per count, and those responses are averaged (the energy mean, each
   *  counting the same). Where the sum is cut off moves with the count, so the average smooths that out. */
  /** Bounces (Mic bar slider, 0 to 10; 0: the direct sound only): an older project's 1-16 setting carries over, up to 10 */
  const BNC_MAX = 20;   // the Bounces slider's top (the per-surface hit tables, RNP, hold up to 23)
  const micBounces = () => { const mc = proj.mic || {}, b = mc.bounces != null ? +mc.bounces : mc.order != null ? +mc.order : 10; return Math.max(0, Math.min(BNC_MAX, Math.round(isFinite(b) ? b : 10))); };
  const micOrders = () => [micBounces()];   // the bounce counts summed (the code can average several; the Mic bar sets one)
  const maxOrder = () => { const o = micOrders(); return o[o.length - 1]; };
  let micPtsMemo = null;
  /** the mic samples to average: each point (the volume's, evenly spread end to end: on the GPU 9 across the room x 9
   *  out from the back wall x 3 up the room's height x the density, on the CPU 2 x 2 x 2; 1 where a range is a single
   *  value; or the mic itself) at each ticked bounce count, point by point with the counts inside. pts.nP: points,
   *  pts.nO: bounce counts. null for one point at one bounce count. */
  function micPts() {
    if (!room) return null;
    const ords = micOrders(), vol = volOn();
    const dance = danceOn();
    if (!vol && !dance && ords.length < 2) return null;
    const mc = proj.mic, v = mc.vol, g = gpuWanted(), into = -(room.side || 1), sz = cabZ(subCab());
    const mk = JSON.stringify([vol && [v.z, v.d, v.h, v.mult], dance && proj.npcs, dance && (proj.npcs || []).some((q) => q.kind === 'sit') && couchSeat(), g, ords, mc.x, mc.y, micZAbs(), room.xw, room.side, room.yf, sz]);
    if (micPtsMemo && micPtsMemo.mk === mk) return micPtsMemo.pts;
    let base = [{ x: mc.x, y: mc.y, z: micZAbs() }];
    if (vol) {
      const ax = (r, n) => (Math.abs(r[1] - r[0]) < 1 ? [(r[0] + r[1]) / 2] : Array.from({ length: n }, (_, i) => r[0] + (r[1] - r[0]) * i / (n - 1)));
      const [nz, nd, nh] = g ? volGrid(v.mult) : [2, 2, 2]; base = [];
      for (const zz of ax(v.z, nz)) for (const dd of ax(v.d, nd)) for (const hh of ax(v.h, nh)) base.push({ x: room.xw + into * dd, y: room.yf + hh, z: sz + zz });
    }
    const pts = [];
    if (dance) base = danceEars();   // Dancing sim: a cardioid at each ear of each dancer, through the dance
    for (const p of base) { const pk = sKey(p); for (const o of ords) pts.push({ x: p.x, y: p.y, z: p.z, an: p.an, el: p.el, fw: p.fw, sg: p.sg, who: p.who, side: p.side, o, k: pk + '|' + o }); }
    pts.nP = base.length; pts.nO = ords.length;
    if (dance) {   // Dancing sim: which samples are each NPC's left and right ear (each one a mic that moves with the dance)
      const g = new Map(); pts.forEach((q, i) => { const key = q.who + q.side; if (!g.has(key)) g.set(key, { who: q.who, side: q.side, idx: [] }); g.get(key).idx.push(i); });   // idx: that ear's samples in clip order
      pts.ears = [...g.values()].sort((a, b) => a.who - b.who || (a.side === 'L' ? -1 : 1));
    }
    micPtsMemo = { mk, pts };
    return pts;
  }
  /** the current samples, when packed per-sample pressures of n samples belong to them */
  const volOf = (n) => (micPtsMemo && micPtsMemo.pts.length === n ? micPtsMemo.pts : null);
  /** the GPU grid for a density multiplier on the number of points (x1 = 9 x 9 x 3 = 243): the same shape, scaled */
  const VOL_MULTS = [0.125, 0.25, 0.5, 1, 2, 4, 8];
  function volGrid(mult) { const k = Math.cbrt(+mult || 1); return [Math.max(2, Math.round(9 * k)), Math.max(2, Math.round(9 * k)), Math.max(1, Math.round(3 * k))]; }
  /** the mic itself (its distance and time reference) sits at the middle of its volume */
  function volCentre() {
    const v = proj.mic.vol, mc = proj.mic; if (!v || !room) return;
    mc.x = room.xw - (room.side || 1) * (v.d[0] + v.d[1]) / 2; mc.y = room.yf + (v.h[0] + v.h[1]) / 2; mc.z = (v.z[0] + v.z[1]) / 2; mc.auto = false;
  }
  const posKey = (p) => `${p.x.toFixed(1)},${p.y.toFixed(1)},${p.z.toFixed(1)}`;
  const sKey = (p) => posKey(p) + (p.an != null ? '@' + p.an.toFixed(4) + ',' + (p.el || 0).toFixed(4) + (p.fw ? '>' + p.fw.join(',') + ',' + p.sg : '') : '');   // a mic point, with its own cardioid's aim (an ear)
  /** Dancing sim: there's a dancer to listen with */
  const danceOn = () => micMode() === 'dance' && !!room && (proj.npcs || []).some((n) => !n.hidden && npcClip(n));
  /** an NPC's two ears at pose P: on its head, a sphere of radius HEAD_A at the middle of the head, 100 degrees round from
   *  the nose to each side (10 behind square, where ears are), turning, nodding and tilting with the head (its frame from
   *  the eyes and the crown). an, el: the ear's outward direction as an angle round the level plane (x toward z) and up
   *  from it, rounded to the steps the GPU carries (earCode); each hears as a point on a rigid sphere (headMag). */
  function npcEars(P) {
    const hc = [0, 1, 2].map((k) => (P.head[k] + P.crown[k]) / 2), sub = (a, b) => a.map((v, k) => v - b[k]), nrm = (a) => { const l = Math.hypot(...a) || 1; return a.map((v) => v / l); }, dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    const r = nrm(sub(P.rEye, P.lEye));   // the head's right
    let f = sub(P.lEye.map((v, k) => (v + P.rEye[k]) / 2), hc); f = nrm(f.map((v, k) => v - dot(f, r) * r[k]));   // where the nose points, square to the right
    const c = Math.cos(100 * Math.PI / 180), s = Math.sin(100 * Math.PI / 180), R = HEAD_A * 1000;
    return [1, -1].map((sg) => {
      const e = nrm([0, 1, 2].map((k) => c * f[k] + sg * s * r[k])), q = earQuant(Math.atan2(e[2], e[0]), Math.asin(Math.max(-1, Math.min(1, e[1]))));
      return { x: hc[0] + R * e[0], y: hc[1] + R * e[1], z: hc[2] + R * e[2], an: q.an, el: q.el, side: sg > 0 ? 'R' : 'L', fw: f.map((v) => Math.round(v * 1e4) / 1e4), sg };   // fw: where the nose points (the outer ear's frame)
    });
  }
  /** an ear's direction, rounded to what the GPU carries in one number: 4096 steps round, 2048 up (about 0.09 degrees) */
  function earQuant(an, el) { const qa = ((Math.round(an / (2 * Math.PI) * 4096) % 4096) + 4096) % 4096, qe = Math.round((el + Math.PI / 2) / Math.PI * 2048); return { an: qa / 4096 * 2 * Math.PI, el: qe / 2048 * Math.PI - Math.PI / 2, code: 10 + qa * 2049 + qe }; }
  const earDir = (an, el) => [Math.cos(el) * Math.cos(an), Math.sin(el), Math.cos(el) * Math.sin(an)];
  /** how many frames apart the ears are sampled: every frame on the GPU, every half second on the CPU */
  const npcStep = (c) => (gpuWanted() ? 1 : Math.max(1, Math.round(c.fps / 2)));
  /** every NPC's ears through its clip (the mic points Dancing sim averages over, and the live curves step through) */
  function danceEars() {
    const out = [];
    for (const n of proj.npcs || []) {
      if (n.hidden) continue; const c = npcClip(n); if (!c) continue;
      const step = npcStep(c);
      const who = proj.npcs.indexOf(n);
      for (let fi = 0; fi < npcLoopLen(c); fi += step) { const P = npcPose(n, fi); if (P) out.push(...npcEars(P).map((e) => Object.assign(e, { who }))); }
    }
    return out;
  }
  /** a sample's key in the GPU's results: its spot and bounce count (the mic itself at the highest count: 'c') */
  const ptKey = (pt) => (pt ? pt.k || posKey(pt) + '|' + (pt.o || maxOrder()) : 'c' + maxOrder());
  // Per-sample pressures are kept packed, one Float64Array per frequency: [re0, im0, re1, im1, ...]
  /** the energy mean over the samples, carrying the phase of the middle point at the highest bounce count */
  function rmsF(a) {
    const n = a.length >> 1, P = volOf(n); let e = 0; for (let i = 0; i < a.length; i++) e += a[i] * a[i];
    const m = Math.sqrt(e / n), c = P ? (P.nP >> 1) * P.nO + P.nO - 1 : n >> 1, cr = a[2 * c], ci = a[2 * c + 1], cm = Math.hypot(cr, ci);
    return cm > 0 ? { r: cr / cm * m, i: ci / cm * m } : { r: m, i: 0 };
  }
  /** Dancing sim: each NPC's ears as moving mics, from packed per-sample pressures P (per frequency): one curve per ear,
   *  the response where that ear is at the clip's current frame (dB SPL), plus dB added to every value */
  function earSeries(P, x, dB) {
    const pts = micPts(); if (!pts || !pts.ears || !P || !P.length || P[0].length !== 2 * pts.length) return [];
    return pts.ears.map((g) => {
      const n = proj.npcs[g.who] || {}, col = NPC_COLS[g.who % NPC_COLS.length], c = npcClip(n);
      const k = c ? Math.floor(npcFrameOf(c) / npcStep(c)) % g.idx.length : 0, i = g.idx[k];
      const y = P.map((a) => 10 * Math.log10((a[2 * i] * a[2 * i] + a[2 * i + 1] * a[2 * i + 1]) / 4e-10 + 1e-20) + (dB || 0));
      return { x, y, color: col, width: 1.3, dash: g.side === 'L' ? [5, 3] : [], label: `${n.name || 'NPC Mic'} · ${g.side === 'L' ? 'left' : 'right'} ear (now)` };
    });
  }
  /** every point times the complex number z */
  function mulF(a, z) { const o = new Float64Array(a.length); for (let i = 0; i < a.length; i += 2) { o[i] = a[i] * z.r - a[i + 1] * z.i; o[i + 1] = a[i] * z.i + a[i + 1] * z.r; } return o; }
  /** the standard deviation (dB) of the points' levels (each point's level: its energy mean over the bounce counts) */
  function sdF(a) {
    const n = a.length >> 1, P = volOf(n), nO = P ? P.nO : 1, nP = n / nO; let m = 0, m2 = 0;
    for (let p = 0; p < nP; p++) {
      let e = 0; for (let k = 0; k < nO; k++) { const i = 2 * (p * nO + k); e += a[i] * a[i] + a[i + 1] * a[i + 1]; }
      const L = 10 * Math.log10(e / nO + 1e-30); m += L; m2 += L * L;
    }
    m /= nP; return Math.sqrt(Math.max(0, m2 / nP - m * m));
  }
  /** how much the level varies over the volume's points: per frequency, the standard deviation of their levels (dB),
   *  drawn as a band of +-1 sigma around the averaged curve y. sd: worked out already, or from the packed points P */
  function volSpread(P, x, y, color, sdIn) {
    const sd = sdIn || P.map(sdF);
    return { x, y: y.slice(), sd: sd.slice(), lo: y.map((v, i) => v - sd[i]), hi: y.map((v, i) => v + sd[i]), band: true, color, label: 'Spread over the volume (±1 std dev)', key: 'volspread' };
  }
  /** the GPU's results for this geo at f that hold all these samples: where each one is (looked up once per sample list) */
  function roomEntry(geo, f, pts) {
    const L = TCACHE.get(tKey(geo)); if (!L) return null;
    for (const e of L) {
      const fi = e.fIndex.get(f); if (fi == null) continue;
      if (!e.ix || e.ix.pts !== pts) {
        let ix = new Int32Array(pts.length);
        for (let q = 0; q < pts.length; q++) { const m = e.pIndex.get(ptKey(pts[q])); if (m == null) { ix = null; break; } ix[q] = m; }
        e.ix = { pts, ix };
      }
      if (!e.ix.ix) continue;
      return { d: e.data, fi, nF: e.nF, nR: e.nR, ix: e.ix.ix };
    }
    return null;
  }
  /** every volume point's pressure at f in one pass (from the GPU's results when they're there), packed */
  function micPAll(s, geo, f, pts) {
    const n = pts.length, out = new Float64Array(2 * n), e = room && gpuWanted() ? roomEntry(geo, f, pts) : null;
    if (!e) {   // on the CPU: each point once, every bounce count of it in the same pass over its paths
      for (let q = 0; q < n;) {
        let q2 = q + 1; const pk = sKey(pts[q]); while (q2 < n && sKey(pts[q2]) === pk) q2++;
        const ords = pts.slice(q, q2).map((p) => p.o || maxOrder()), top = Math.max(...ords);
        const ps = micP(s, geo, f, { x: pts[q].x, y: pts[q].y, z: pts[q].z, an: pts[q].an, el: pts[q].el, o: top, k: pk + '|' + top }, ords);
        ps.forEach((p, j) => { out[2 * (q + j)] = p.r; out[2 * (q + j) + 1] = p.i; });
        q = q2;
      }
      return out;
    }
    const d = e.d, nR = e.nR, nF = e.nF, fi = e.fi, rad = s.rad;
    for (let q = 0; q < n; q++) {
      let pr = 0, pi = 0, Ed = 0; const base = e.ix[q] * nR * nF * 4;
      for (let i = 0; i < rad.length; i++) {
        const r = rad[i]; if (!r.p1) continue;
        if (!geo[i]) { pr += r.p1.r; pi += r.p1.i; continue; }
        const hg = geo[i].hz ? hornGain(geo[i].hz, f, true) : 1;   // a horn's forward gain
        const o = base + (i * nF + fi) * 4, tr = d[o] * hg, ti = d[o + 1] * hg;
        pr += r.p1.r * tr - r.p1.i * ti; pi += r.p1.r * ti + r.p1.i * tr; Ed += (r.p1.r * r.p1.r + r.p1.i * r.p1.i) * d[o + 2] * hg * hg;
      }
      if (Ed > 0) { const m2 = pr * pr + pi * pi, k2 = m2 > 0 ? Math.sqrt((m2 + Ed) / m2) : 0; if (m2 > 0) { pr *= k2; pi *= k2; } else pr = Math.sqrt(Ed); }
      out[2 * q] = pr; out[2 * q + 1] = pi;
    }
    return out;
  }
  /** a plain moving average over 1/N octave (for a spread that's smoothed along with its curve) */
  function smoothLin(x, v, N) {
    if (!N) return v; const half = Math.pow(2, 1 / (2 * N)), out = new Array(v.length); let lo = 0, hi = 0, acc = 0, cnt = 0;
    for (let i = 0; i < x.length; i++) { const a = x[i] / half, b = x[i] * half; while (hi < x.length && x[hi] <= b) { acc += v[hi]; cnt++; hi++; } while (lo < hi && x[lo] < a) { acc -= v[lo]; cnt--; lo++; } out[i] = cnt ? acc / cnt : v[i]; }
    return out;
  }
  const smoothSeries = (q, N) => { q.y = smoothDb(q.x, q.y, N); if (q.band) { q.sd = smoothLin(q.x, q.sd, N); q.lo = q.y.map((v, i) => v - q.sd[i]); q.hi = q.y.map((v, i) => v + q.sd[i]); } };
  function rmsC(ps) {
    let e = 0; for (const p of ps) e += p.r * p.r + p.i * p.i;
    const m = Math.sqrt(e / ps.length), c = ps[ps.length >> 1], cm = HC.abs(c);
    return cm > 0 ? { r: c.r / cm * m, i: c.i / cm * m } : { r: m, i: 0 };
  }
  /** the mic's sideways position in the room: Mic off centre is measured from the sub's middle */
  function micZAbs() { return cabZ(subCab()) + ((proj.mic && proj.mic.z) || 0); }
  /** pressure at the mic from one solve of a cabinet, given its radiator positions */
  // Surface materials. Gypsum board on studs follows Bradley's measurements (NRC; J. Audio Eng. Soc. 45(4), 1997): a wall
  // absorbs most (0.44) at its mass-air-mass resonance f0, falling as (f0/f)^2 above it, plus a small residual from the
  // surface (0.045 one layer, 0.06 two layers or an insulated cavity), less 0.0036 per octave above 100 Hz when painted.
  // Below f0 (not measured) it's taken to fall the same way. Other surfaces: Everest's octave values (125 Hz - 2 kHz); a
  // wood floor on joists also gets an estimated panel resonance that carries it below 125 Hz.
  const MATERIALS = {
    sheetrock: { name: 'Sheetrock', tip: '1 layer of 1/2" gypsum board each side of 3.5" studs, empty cavity, painted: resonance about 90 Hz (Bradley, NRC 1997)', f0: 90, hf: 0.045, painted: true },
    sheetrockIns: { name: 'Sheetrock, insulated', tip: '1 layer of 1/2" gypsum each side of 3.5" studs, glass fiber in the cavity, painted: resonance about 64 Hz (Bradley, NRC 1997)', f0: 64, hf: 0.06, painted: true },
    sheetrock2: { name: 'Sheetrock, 2 layers', tip: '2 layers of 1/2" gypsum each side of 3.5" studs, empty cavity, painted: resonance about 63 Hz (Bradley, NRC 1997)', f0: 63, hf: 0.06, painted: true },
    hardwood: { name: 'Hardwood', tip: 'wood floor on joists (Everest), with an estimated panel resonance about 55 Hz below 125 Hz', a: [0.15, 0.11, 0.10, 0.07, 0.06], f0: 55 },
    concrete: { name: 'Concrete', tip: 'poured concrete, sealed or painted', a: [0.01, 0.01, 0.015, 0.02, 0.02] },
  };
  const BANDS = [125, 250, 500, 1000, 2000], MAM_PEAK = 0.44;
  const mamPart = (M, f) => (M.f0 ? MAM_PEAK * (f >= M.f0 ? (M.f0 / f) ** 2 : (f / M.f0) ** 2) : 0);
  /** a room surface's random-incidence absorption at f */
  function alphaOf(m, f) {
    const M = MATERIALS[m] || MATERIALS.sheetrock;
    let hf;
    if (M.a) {
      if (!M.res) M.res = BANDS.map((b, i) => Math.max(0, M.a[i] - mamPart(M, b)));   // the published values with the resonance taken out
      const a = M.res;
      if (f <= BANDS[0]) hf = a[0]; else if (f >= BANDS[4]) hf = a[4];
      else { let i = 0; while (f > BANDS[i + 1]) i++; const t = Math.log(f / BANDS[i]) / Math.log(BANDS[i + 1] / BANDS[i]); hf = a[i] + (a[i + 1] - a[i]) * t; }
    } else hf = Math.max(0.005, M.hf - (M.painted && f > 100 ? 0.0036 * Math.log2(f / 100) : 0));
    return Math.min(0.95, Math.max(0, mamPart(M, f) + hf));
  }
  /** the real, locally reacting impedance z (in rho c) whose random-incidence absorption is alpha (Paris' integral; the
   *  hard branch, z above 1.6). A reflection arriving at cos(theta) to the surface's normal then keeps (z cos - 1)/(z cos + 1):
   *  near-normal bounces lose the most, grazing ones the least. */
  const Z_TAB = (() => {
    const zs = [], as = [], n = 200;
    for (let i = 0; i <= 400; i++) {
      const z = 1.6 * Math.pow(2000 / 1.6, i / 400); let a = 0;
      for (let k = 0; k < n; k++) { const th = (k + 0.5) / n * Math.PI / 2, c = Math.cos(th), R = (z * c - 1) / (z * c + 1); a += (1 - R * R) * Math.sin(2 * th); }
      zs.push(z); as.push(a * Math.PI / 2 / n);
    }
    return { zs, as };
  })();
  function zOf(alpha) {
    const { zs, as } = Z_TAB; if (alpha >= as[0]) return zs[0]; if (alpha <= as[as.length - 1]) return zs[zs.length - 1];
    let lo = 0, hi = as.length - 1; while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (as[mid] > alpha) lo = mid; else hi = mid; }
    return zs[lo] + (zs[hi] - zs[lo]) * (alpha - as[lo]) / (as[hi] - as[lo]);
  }
  const RNB = 192, RNP = 24;   // reflection-angle bins (0.03 dB from the exact angle), and hit counts per surface tabulated
  /** a flat piston's far-field pattern 2 J1(x) / x, x = ka sin(theta), tabulated */
  const PIST = (() => { const t = new Float64Array(4001); for (let i = 0; i <= 4000; i++) { const x = i / 100; t[i] = x < 1e-6 ? 1 : 2 * HC.besselJ1(x) / x; } return t; })();
  // ---- the NPCs' ears: a rigid sphere head (Duda & Martens, J. Acoust. Soc. Am. 104(5), 1998; plane wave). |H| is the
  //      pressure at a point on the sphere against free field, for sound arriving at angle theta from that point's
  //      outward direction: 1 in the bass, up to 2 facing it and shadowed behind at high frequency. Tabulated over
  //      mu = k a (0 to 32 in 1/8 steps) and cos theta (-1 to 1 in 1/32 steps), plus its diffuse-field power by mu.
  const HEAD_A = 0.0875, HEAD_NM = 257, HEAD_NC = 65, HEAD_DMU = 0.125;
  const HEAD = (() => {
    const mag = new Float64Array(HEAD_NM * HEAD_NC), dif = new Float64Array(HEAD_NM);
    const IP = [{ r: 1, i: 0 }, { r: 0, i: -1 }, { r: -1, i: 0 }, { r: 0, i: 1 }];   // (-i)^n
    for (let im = 0; im < HEAD_NM; im++) {
      const mu = Math.max(1e-3, im * HEAD_DMU), M = Math.ceil(mu + 25);
      const h = [{ r: Math.sin(mu) / mu, i: -Math.cos(mu) / mu }, { r: Math.sin(mu) / (mu * mu) - Math.cos(mu) / mu, i: -Math.cos(mu) / (mu * mu) - Math.sin(mu) / mu }];   // spherical Hankel, first kind
      for (let m = 1; m < M + 1; m++) h.push(HC.sub(HC.scl(h[m], (2 * m + 1) / mu), h[m - 1]));
      const dh = []; for (let m = 0; m <= M; m++) dh.push(m === 0 ? HC.scl(h[1], -1) : HC.sub(h[m - 1], HC.scl(h[m], (m + 1) / mu)));
      let e = 0;
      for (let ic = 0; ic < HEAD_NC; ic++) {
        const u = -1 + 2 * ic / (HEAD_NC - 1); let P0 = 1, P1 = u, s = HC.cx(0);
        for (let m = 0; m <= M; m++) {
          const Pm = m === 0 ? 1 : m === 1 ? u : ((2 * m - 1) * u * P1 - (m - 1) * P0) / m; if (m >= 2) { P0 = P1; P1 = Pm; }
          s = HC.add(s, HC.div(HC.scl(IP[((m - 1) % 4 + 4) % 4], (2 * m + 1) * Pm), dh[m]));
        }
        const v = im === 0 ? 1 : HC.abs(s) / (mu * mu); mag[im * HEAD_NC + ic] = v;
        e += v * v * ((ic === 0 || ic === HEAD_NC - 1) ? 0.5 : 1);   // over cos theta: the diffuse field (every direction alike)
      }
      dif[im] = e / (HEAD_NC - 1);
    }
    return { mag, dif };
  })();
  /** the head at frequency f: an ear's level for a path arriving at cos theta to its outward direction, and its diffuse power */
  function headMag(f, cs) {
    const x = Math.min(HEAD_NM - 1.001, 2 * Math.PI * f * HEAD_A / HC.AIR.c / HEAD_DMU), y = (Math.max(-1, Math.min(1, cs)) + 1) / 2 * (HEAD_NC - 1);
    const i = Math.floor(x), j = Math.min(HEAD_NC - 2, Math.floor(y)), a = x - i, b = y - j, M = HEAD.mag, at = (p, q) => M[p * HEAD_NC + q];
    return (1 - a) * ((1 - b) * at(i, j) + b * at(i, j + 1)) + a * ((1 - b) * at(i + 1, j) + b * at(i + 1, j + 1));
  }
  function headDif(f) { const x = Math.min(HEAD_NM - 1.001, 2 * Math.PI * f * HEAD_A / HC.AIR.c / HEAD_DMU), i = Math.floor(x), a = x - i; return (1 - a) * HEAD.dif[i] + a * HEAD.dif[i + 1]; }
  // The outer ear on top of the sphere: what the sphere head misses next to the MIT KEMAR measurements (Gardner & Martin,
  // MIT Media Lab report 280, 1994: 710 directions, left ear and its mirror), third-octave smoothed and with the part
  // common to every direction taken out (diffuse-field level 0 dB). Fitted per 344.5 Hz from 344.5 Hz to 16.5 kHz, in dB:
  // c0 + c1 fw + c2 cs + c3 up + c4 fw^2 + c5 cs fw + c6 up^2, where cs, fw and up are the cosines of the arrival
  // direction to the ear, the nose and the crown. Faded in from 1 to 2 kHz (below that the ear flap does little).
  const PINNA = { df: 344.5313, n: 48, co: [0.28,0.68,1.1,1.23,-0.52,0.44,-1.22,0.2,1.08,2.15,-0.02,0.42,0.07,-3.61,-1.3,1.06,2.58,-1.18,1.16,0.05,1.92,-1.71,1.39,2.36,-0.36,1.64,0.14,2.74,-1.37,1.52,2.07,0.06,1.71,0.01,0.88,-1.83,1.98,2.13,0.51,1.98,-0.52,1.65,-2.05,2.18,1.67,-1.16,2.43,-0.15,2.4,-2.46,2.33,1.34,-1.73,2.44,0.41,4.14,-2.33,2.85,1.26,-0.45,3.08,0.77,1.81,-2.33,3.03,1.25,-0.1,3.22,1.09,1.54,-2.49,3.36,1.23,0.44,3.48,1.5,1.17,-2.93,3.64,1.3,0.21,3.6,2.04,2.72,-3.17,3.81,1.42,-0.2,3.39,2.47,4.04,-3.27,3.79,1.61,-0.28,3.12,3,4.75,-3.11,3.67,1.9,0.32,2.72,3.42,4.31,-2.85,3.45,2.41,1.24,2.03,3.68,3.4,-2.56,2.89,3.14,2.71,0.19,3.55,2.58,-2.26,2.5,3.67,4.22,-1.1,3.17,1.41,-2.16,2.48,3.59,4.09,-1.68,2.68,2.15,-2.29,2.33,3.64,4.11,-2.66,2.14,3.56,-2.41,2.3,3.52,3.7,-3.35,1.75,5.28,-2.33,2.47,3.21,3.01,-3.84,1.78,6.58,-2.35,2.62,2.97,1.82,-4.57,1.87,8.34,-2.32,2.69,2.79,0.94,-5,2.25,9.29,-1.77,2.46,2.68,-0.27,-5.17,3.23,8.81,-1.48,2.44,2.71,-0.76,-5.05,3.69,7.72,-1.26,2.34,2.84,-0.99,-4.74,3.86,6.1,-0.95,2.33,2.97,-0.92,-4.35,3.61,4.5,-0.73,2.09,3.22,-0.72,-3.88,3.5,2.15,-0.54,1.83,3.53,-0.35,-3.37,3.34,-0.6,-0.35,1.71,3.89,0.14,-2.81,2.83,-3.63,-0.23,1.9,4.11,0.41,-2.04,1.81,-6.32,-0.21,2.52,4.14,0.33,-1.03,0.02,-8.68,-0.35,2.95,4.22,0.49,-0.46,-0.84,-10.24,-0.58,3.33,4.29,0.56,0,-1.51,-11.16,-0.85,3.62,4.3,0.49,0.32,-1.98,-11.28,-0.9,3.77,4.27,0.24,0.33,-1.97,-10.79,-1.15,4.05,4.26,-0.1,0.41,-2.24,-9.91,-1.38,4.33,4.17,-0.58,0.33,-2.45,-8.64,-1.51,4.65,4.02,-0.97,0.11,-2.52,-7.37,-1.33,5.23,3.87,-1.1,-0.16,-2.38,-6.32,-1.31,5.56,3.81,-1.31,-0.27,-2.31,-5.79,-1.33,5.84,3.77,-1.64,-0.41,-2.25,-5.3,-1.41,6.09,3.72,-2.02,-0.56,-2.17,-4.74,-1.54,6.38,3.66,-2.44,-0.73,-2.09,-4.07,-1.59,6.49,3.57,-2.65,-0.78,-2.13,-3.84,-1.78,6.83,3.47,-3.04,-0.95,-2.03,-3.04,-1.99,7.11,3.37,-3.28,-1.03,-1.93,-2.37] };
  const PIN_N = [1022, 126, 126];   // the steps the GPU carries cs, fw and up in (all three packed into one number)
  const pinQ = (v, n) => Math.round((Math.max(-1, Math.min(1, v)) + 1) / 2 * n), pinDeq = (q, n) => q / n * 2 - 1;
  function pinnaDb(f, cs, fw, up) {
    if (!(f > 1000)) return 0;
    const x = Math.min(PINNA.n - 1, Math.max(0, f / PINNA.df - 1)), i = Math.min(PINNA.n - 2, Math.floor(x)), a = x - i, C = PINNA.co, b = [1, fw, cs, up, fw * fw, cs * fw, up * up];
    let s0 = 0, s1 = 0; for (let k = 0; k < 7; k++) { s0 += C[i * 7 + k] * b[k]; s1 += C[(i + 1) * 7 + k] * b[k]; }
    return (f >= 2000 ? 1 : Math.log2(f / 1000)) * ((1 - a) * s0 + a * s1);
  }
  const pinna = (f, cs, fw, up) => Math.pow(10, pinnaDb(f, cs, fw, up) / 20);
  /** an ear's head frame: its outward direction e (100 degrees round from the nose f, toward side sg: 1 right, -1 left)
   *  gives the head's right r = sg (e - cos100 f) / sin100, and the crown f x r (same sums on the GPU) */
  const EAR_C = Math.cos(100 * Math.PI / 180), EAR_S = Math.sin(100 * Math.PI / 180);
  function earUp(e, f, sg) { const r = [0, 1, 2].map((k) => sg * (e[k] - EAR_C * f[k]) / EAR_S); return [f[1] * r[2] - f[2] * r[1], f[2] * r[0] - f[0] * r[2], f[0] * r[1] - f[1] * r[0]]; }
  /** the sphere table at mu = k R (any sphere radius R), level toward cos theta from the point on it */
  function sphMu(mu, cs) {
    const x = Math.min(HEAD_NM - 1.001, mu / HEAD_DMU), y = (Math.max(-1, Math.min(1, cs)) + 1) / 2 * (HEAD_NC - 1);
    const i = Math.floor(x), j = Math.min(HEAD_NC - 2, Math.floor(y)), a = x - i, b = y - j, M = HEAD.mag, at = (p, q) => M[p * HEAD_NC + q];
    return (1 - a) * ((1 - b) * at(i, j) + b * at(i, j + 1)) + a * ((1 - b) * at(i + 1, j) + b * at(i + 1, j + 1));
  }
  /** how a radiator of radius a (m) sends sound off at angle theta (cos ct) to where it faces, at ka: a piston in front
   *  (its pattern frozen past 90 degrees), times how the cabinet bends sound round it: a point on a rigid sphere of
   *  radius R (kR), against its own on-axis level. kR 0 (no box known): the old rule, the 90-degree level fading
   *  toward the back as the wavelength gets small next to the radiator. */
  function dirOf(ka, ct, kR) {
    if (ct == null) return 1;
    const sn = Math.sqrt(Math.max(0, 1 - ct * ct));
    if (kR > 0) { const d = ka > 0.05 ? PIST[Math.round(Math.min(40, ka * (ct >= 0 ? sn : 1)) * 100)] : 1; return d * sphMu(kR, ct) / sphMu(kR, 1); }
    if (!(ka > 0.05)) return 1;
    const x = Math.min(40, ka * (ct >= 0 ? sn : 1)), d = PIST[Math.round(x * 100)];
    if (ct >= 0) return d;
    const w = ka * ka / (1 + ka * ka); return d * (1 + ct * w);
  }
  /** a horn's -6 dB half-angle in one plane at wavenumber k: the larger of its rated half-coverage th and what its mouth
   *  (D across in that plane) can hold on its own, a line source's sin(a) = 3.79 / kD (Keele's pattern-control rule);
   *  below kD = 3.79 the angle keeps widening, so a small mouth ends up radiating every way */
  const hornHalf = (k, D, th) => { const x = k * D; return Math.max(th, x >= 3.79 ? Math.asin(3.79 / x) : Math.PI / 2 * 3.79 / Math.max(x, 1e-6)); };
  /** a horn's far-field pattern (amplitude, 1 on axis) toward cf = cos of the angle off its axis, cv = the direction's
   *  share along its narrow-coverage axis: each plane's angle against its half-angle, 0.5^((a/h)^2) (-6 dB at the edge of
   *  coverage, -24 dB at twice it), kept above -30 dB (sound getting round the cabinet) */
  function hornDir(hz, k, cf, cv) {
    const sn = Math.min(1, Math.abs(cv)), sw = Math.sqrt(Math.max(0, 1 - cf * cf - sn * sn));
    const an = Math.atan2(sn, cf), aw = Math.atan2(sw, cf), hn = hornHalf(k, hz.dn, hz.tn), hw = hornHalf(k, hz.dw, hz.tw);
    return Math.max(0.0316, Math.pow(0.5, (an / hn) * (an / hn) + (aw / hw) * (aw / hw)));
  }
  /** a horn's directivity factor Q at wavenumber k: 4 pi over the pattern's power summed over the sphere */
  function hornQ(hz, k) {
    let s = 0; const NT = 72, NP = 48;
    for (let i = 0; i < NT; i++) {
      const th = (i + 0.5) * Math.PI / NT, cf = Math.cos(th), st = Math.sin(th);
      for (let j = 0; j < NP; j++) { const D = hornDir(hz, k, cf, st * Math.cos((j + 0.5) * 2 * Math.PI / NP)); s += D * D * st; }
    }
    return 4 * Math.PI / (s * (Math.PI / NT) * (2 * Math.PI / NP));
  }
  /** what a horn mouth's pressure at the mic is multiplied by so its ON-AXIS level is right. The solver's pressure (p1)
   *  is the power response into its space (as Hornresp shows it): no forward gain. On axis a radiator of power W and
   *  directivity Q gives p^2 = rho c W Q / (4 pi r^2) -- at low frequency (Q 1, the mouth small) that is the monopole
   *  rho w U / (4 pi r), which is what the room's images start from. Without a room the horn is in the box's own
   *  space (2 pi by default), with Q counted over that space. Cached per horn and frequency. */
  const hgCache = new Map();
  function hornGain(hz, f, room4pi) {
    const key = JSON.stringify(hz) + '|' + f + '|' + (room4pi ? 1 : 0); let g = hgCache.get(key); if (g != null) return g;
    const w = 2 * Math.PI * f, c = HC.AIR.c, rho = HC.AIR.rho, k = w / c, Q = hornQ(hz, k), m = hz.m || 1;
    const rr = (mm) => HC.zRad(hz.S, w, mm).r / (rho * w * w / (2 * Math.PI / mm * c));   // radiation resistance over its low-frequency value
    const p1 = hz.pr ? 1 : Math.sqrt(rr(m));   // what p1 already carries over the monopole (power response)
    g = room4pi ? Math.sqrt(Q * rr(0.5)) / p1 : Math.sqrt(Math.max(1, Q / (2 * m)) * rr(m)) / p1;   // its space is 2 pi / m steradians: Q / 2m of the sphere's
    if (hgCache.size > 20000) hgCache.clear(); hgCache.set(key, g); return g;
  }
  /** room surfaces' scattering: the share of each bounce's energy sent off in all directions instead of the mirror one,
   *  rising with frequency (s_max (f/500)^2 / (1 + (f/500)^2)); bare walls 0.1, a furnished room 0.3, cluttered 0.5 */
  const SCATTER = { bare: { name: 'Bare walls', s: 0.1 }, furnished: { name: 'Furnished room', s: 0.3 }, cluttered: { name: 'Cluttered room', s: 0.5 } };
  const TEST = { scat0: false };   // test switches (test/room_checks.js): scat0 = no scattering, for exact image-source checks
  const scatOf = (f) => { if (TEST.scat0) return 0; const S = SCATTER[(proj.mic && proj.mic.scat) || 'furnished'] || SCATTER.furnished, x = f / 500; return S.s * x * x / (1 + x * x); };   // reflection tables: cos(theta) bins, powers (bounces)
  /** images between two parallel surfaces at 0 and L (has0 / has1: is that surface there) of a source at u:
   *  [position, bounces off the 0 surface, bounces off the L surface], up to N round trips */
  function chain(u, L, has0, has1, N) {
    const out = [[u, 0, 0]];
    if (has0 && has1) {
      for (let n = -N; n <= N; n++) {
        const m = Math.abs(n);
        if (n) out.push([2 * n * L + u, m, m]);
        out.push(n >= 1 ? [2 * n * L - u, n - 1, n] : [2 * n * L - u, m + 1, m]);
      }
    } else if (has0) out.push([-u, 1, 0]);
    else if (has1) out.push([2 * L - u, 0, 1]);
    return out;
  }
  /** per radiator: every path to the mic as its distance (m) and how many times it bounces off each surface
   *  (floor, ceiling, back wall, left wall, right wall), worked out once per mic / room / geometry change */
  const imgCache = new WeakMap();
  function micImgs(geo, pt) {
    const mc0 = proj.mic, mc = pt ? { x: pt.x, y: pt.y } : mc0, rm = room, mz = pt ? pt.z : micZAbs(), order = (pt && pt.o) || maxOrder(), ear = !!(pt && pt.an != null), aim = ear ? earDir(pt.an, pt.el || 0) : micAim(), key = JSON.stringify([mc.x, mc.y, mz, rm, geo.zc, order, aim, ear && pt.fw, ear && pt.sg]);
    const efw = ear && pt.fw, eup = efw ? earUp(aim, efw, pt.sg) : null;   // an ear with its head's frame: the outer ear too
    let cm = imgCache.get(geo); if (!cm) imgCache.set(geo, (cm = new Map())); if (cm.has(key)) return cm.get(key);
    // drop paths that lose 98 % even off the most reflective surface each could be
    const list = geo.map((g) => {
      if (!g) return null;
      const cps = (geo.copies || [0]).map((c) => c + (geo.zc || 0));   // every copy, at its spot in the room
      const at = (k) => (g.cp ? g.cp[k] : { x: g.x, y: g.y, z: 0 });   // this copy's (rotated) position of the radiator
      const nrm = (k) => (g.cn ? g.cn[k] : { x: g.nx || 0, y: g.ny || 0, z: 0 });   // where this copy's radiator faces
      const vax = (k) => (g.cva ? g.cva[k] : g.va);   // a horn's narrow-coverage axis, this copy
      if (!rm) return cps.map((zc, k) => { const q = at(k), nn = nrm(k), va = vax(k), ex = mc.x - q.x, ey = mc.y - q.y, ez = mz - (zc + q.z), D = Math.hypot(ex, ey, ez) || 1; return { d: Math.max(0.05, D / 1000), n: [0, 0, 0, 0, 0], ct: (nn.x * ex + nn.y * ey + nn.z * ez) / D, cv: va ? (va.x * ex + va.y * ey + va.z * ez) / D : 0 }; });
      const out = [];
      const a0 = -rm.Wr / 2;   // left side wall (the room's centre is z = 0)
      for (let k = 0; k < cps.length; k++) {   // every copy of the cabinet, at its own sideways position and pan
      const zc = cps[k], q = at(k);
      const xs = [[q.x, 0]]; if (rm.wall) xs.push([2 * rm.xw - q.x, 1]);
      const NC = Math.ceil(order / 2);   // enough round trips for the chosen number of bounces
      const ys = chain(q.y - rm.yf, rm.H, rm.floor, rm.ceil, NC);
      const zs = rm.sides ? chain(zc + q.z - a0, rm.Wr, true, true, NC) : [[zc + q.z - a0, 0, 0]];
      for (const [x, nw] of xs) for (const [y, nf, nc] of ys) for (const [z, nl, nr] of zs) {
        if (nw + nf + nc + nl + nr > order) continue;   // more bounces than asked for
        const ex = mc.x - x, ey = mc.y - rm.yf - y, ez = a0 + z - mz, D = Math.sqrt(ex * ex + ey * ey + ez * ez) || 1, bin = (v) => Math.min(RNB - 1, Math.floor(Math.abs(v) / D * RNB));
        const nn = nrm(k), mx = nw % 2 ? -1 : 1, my = (nf + nc) % 2 ? -1 : 1, mzz = (nl + nr) % 2 ? -1 : 1;   // the image faces the mirrored way
        const path = { d: Math.max(0.05, D / 1000), n: [nf, nc, nw, nl, nr], cb: [bin(ey), bin(ex), bin(ez)], ct: (mx * nn.x * ex + my * nn.y * ey - mzz * nn.z * ez) / D };   // cos of the angle to the floor/ceiling, back wall, side walls
        const va = vax(k); if (va) path.cv = (mx * va.x * ex + my * va.y * ey - mzz * va.z * ez) / D;   // a horn: the share along its narrow axis
        if (aim) { const cs = (-ex * aim[0] - ey * aim[1] + ez * aim[2]) / D; if (ear) path.hc = cs; else path.mg = 0.5 * (1 + cs); }
        if (efw) { const N = PIN_N; path.hc = pinDeq(pinQ(path.hc, N[0]), N[0]); path.hf = pinDeq(pinQ((-ex * efw[0] - ey * efw[1] + ez * efw[2]) / D, N[1]), N[1]); path.hu = pinDeq(pinQ((-ex * eup[0] - ey * eup[1] + ez * eup[2]) / D, N[2]), N[2]); }   // and to the nose and crown, in the GPU's steps   // an ear: the angle it arrives at, for the head's level at each frequency; a cardioid: (1 + cos) / 2
        if (rm.panels.length && nf + nc + nw + nl + nr) {   // every bounce that lands on a panel takes the panel's reflection
          const bh = bounceHits(rm, [x, rm.yf + y, a0 + z], [mc.x, mc.y, mz], path.n);
          if (bh.ph.length) { path.ph = bh.ph; path.n = bh.n; }
        }
        if ((rm.blocks || []).length) {   // free-standing (or any) absorbers in the way
          const skip = (path.ph || []).map((pi) => rm.panels[pi].blk).filter((b) => b != null), bl = pathBlocks(rm, [q.x, q.y, zc + q.z], [mc.x, mc.y, mz], [x, rm.yf + y, a0 + z], [nf, nc, nw, nl, nr], skip);
          if (bl) path.blk = bl;
        }
        out.push(path);
      }
      }
      return out;
    });
    if (cm.size > 40) cm.clear(); cm.set(key, list); return list;
  }
  /** length (mm) of the segment A -> B inside box bx (axis-aligned, x/y/z bounds) */
  function segInBox(A, B, bx) {
    let t0 = 0, t1 = 1; const lo = [bx.x0, bx.y0, bx.z0], hi = [bx.x1, bx.y1, bx.z1];
    for (let k = 0; k < 3; k++) {
      const D = B[k] - A[k];
      if (Math.abs(D) < 1e-9) { if (A[k] < lo[k] || A[k] > hi[k]) return 0; continue; }
      let ta = (lo[k] - A[k]) / D, tb = (hi[k] - A[k]) / D; if (ta > tb) [ta, tb] = [tb, ta];
      t0 = Math.max(t0, ta); t1 = Math.min(t1, tb); if (t0 >= t1) return 0;
    }
    return (t1 - t0) * Math.hypot(B[0] - A[0], B[1] - A[1], B[2] - A[2]);
  }
  /** where the line from A toward B first leaves the room (through a surface that's on): the point */
  function roomExit(rm, A, B) {
    let t = 1; const D = [B[0] - A[0], B[1] - A[1], B[2] - A[2]];
    const hit = (k, plane) => { if (Math.abs(D[k]) < 1e-9) return; const u = (plane - A[k]) / D[k]; if (u > 1e-9 && u < t) t = u; };
    if (rm.wall) hit(0, rm.xw);
    if (rm.floor) hit(1, rm.yf);
    if (rm.ceil) hit(1, rm.yc);
    if (rm.sides) { hit(2, -rm.Wr / 2); hit(2, rm.Wr / 2); }
    return [A[0] + t * D[0], A[1] + t * D[1], A[2] + t * D[2]];
  }
  /** the absorber boxes a path crosses on its way from the source S to the mic M (image I; bounces n): [{j, L (mm)}].
   *  The first leg (from the source) and the last leg (to the mic) are followed; legs between two walls aren't. */
  function pathBlocks(rm, S, M, I, n, skip) {
    const segs = [];
    if (!n.some(Boolean)) segs.push([S, M]);
    else {
      segs.push([M, roomExit(rm, M, I)]);
      const par = [n[2], n[0] + n[1], n[3] + n[4]].map((v) => v % 2);   // per axis: an odd number of bounces mirrors it
      const Mi = [0, 1, 2].map((k) => (par[k] ? I[k] + S[k] - M[k] : M[k] - I[k] + S[k]));   // the mic seen from the source's side
      segs.push([S, roomExit(rm, S, Mi)]);
    }
    const out = [];
    rm.blocks.forEach((bx, j) => {
      if (skip.includes(j)) return;
      const loc = (P) => { if (bx.M) { const d = [P[0] - bx.c[0], P[1] - bx.c[1], P[2] - bx.c[2]], M = bx.M; return [0, 1, 2].map((k) => bx.c[k] + M[0][k] * d[0] + M[1][k] * d[1] + M[2][k] * d[2]); }
        if (!bx.rot) return P; const q = unrotPt(bx.rot, P[0], P[1], P[2] - bx.zc); return [q.x, q.y, q.z + bx.zc]; };   // into the box's own (unrotated) frame
      let L = 0; for (const [a, b] of segs) L += segInBox(loc(a), loc(b), bx);
      if (L > 1) out.push({ j, L: L * bx.frac });
    });
    return out.length ? out : null;
  }
  /** the panel (index) covering point P on surface sf, if any (flat layers only: not turned, tilted or standing off) */
  function panelOn(rm, sf, P) {
    const out = Math.abs(P[0] - rm.xw), up = P[1] - rm.yf;
    const u = sf === 'back' || sf === 'floor' || sf === 'ceil' ? P[2] : out, v = sf === 'floor' || sf === 'ceil' ? out : up;
    const i = rm.panels.findIndex((q) => !q.pan && !q.tilt && !q.nolayer && q.surf === sf && Math.abs(u - q.u) <= q.w / 2 && Math.abs(v - q.v) <= q.h / 2);
    return i >= 0 ? i : null;
  }
  /** every bounce on the way from image I to the mic M: the straight line through the mirrored rooms crosses a wall plane
   *  at each bounce; folded back into the real room, that crossing is where the bounce lands. Returns the panels hit
   *  (indices) and how many bounces each bare surface keeps [floor, ceiling, back, left, right]. */
  function bounceHits(rm, I, M, n) {
    const d = [M[0] - I[0], M[1] - I[1], M[2] - I[2]], a0 = -rm.Wr / 2, ev = [], md = (a, m) => ((a % m) + m) % m;
    if (rm.wall && (I[0] - rm.xw) * (M[0] - rm.xw) < 0) ev.push([(rm.xw - I[0]) / d[0], 'back']);
    const planes = (i, base, L, s0, s1) => {
      if (Math.abs(d[i]) < 1e-9) return;
      const a = (I[i] - base) / L, b = (M[i] - base) / L;
      for (let m = Math.ceil(Math.min(a, b) - 1e-9); m <= Math.floor(Math.max(a, b) + 1e-9); m++) {
        if (Math.abs(m - a) < 1e-9 || Math.abs(m - b) < 1e-9) continue;
        ev.push([(base + m * L - I[i]) / d[i], md(m, 2) === 0 ? s0 : s1]);
      }
    };
    planes(1, rm.yf, rm.H, 'floor', 'ceil');
    if (rm.sides) planes(2, a0, rm.Wr, 'left', 'right');
    const fold = (v, base, L) => { const r = md(v - base, 2 * L); return base + (r > L ? 2 * L - r : r); };
    const nn = n.slice(), ph = [], IX = { floor: 0, ceil: 1, back: 2, left: 3, right: 4 };
    for (const [t, sf] of ev) {
      if (!(t > 0 && t < 1)) continue;
      const P = [I[0] + t * d[0], I[1] + t * d[1], I[2] + t * d[2]];
      if (rm.wall && (P[0] - rm.xw) * (M[0] - rm.xw) < 0) P[0] = 2 * rm.xw - P[0];
      P[1] = fold(P[1], rm.yf, rm.H); if (rm.sides) P[2] = fold(P[2], a0, rm.Wr);
      const pi = panelOn(rm, sf, P);
      if (pi != null && nn[IX[sf]] > 0) { ph.push(pi); nn[IX[sf]]--; }
    }
    return { ph, n: nn };
  }
  /** a first reflection off surface sf, from the mic M to image I: the panel (index) it lands on, if any.
   *  Panel coordinates: back wall u = across (room z), v = up; side walls u = out from the back wall, v = up;
   *  ceiling / floor u = across, v = out from the back wall. */
  function panelHit(rm, M, I, sf) {
    const ax = sf === 'back' ? 0 : sf === 'floor' || sf === 'ceil' ? 1 : 2;
    const plane = sf === 'back' ? rm.xw : sf === 'floor' ? rm.yf : sf === 'ceil' ? rm.yc : sf === 'left' ? -rm.Wr / 2 : rm.Wr / 2;
    const den = I[ax] - M[ax]; if (Math.abs(den) < 1e-9) return null;
    const t = (plane - M[ax]) / den, P = [0, 1, 2].map((k) => M[k] + t * (I[k] - M[k]));
    const out = Math.abs(P[0] - rm.xw), up = P[1] - rm.yf;
    const u = sf === 'back' || sf === 'floor' || sf === 'ceil' ? P[2] : out, v = sf === 'floor' || sf === 'ceil' ? out : up;
    const i = rm.panels.findIndex((q) => !q.pan && !q.tilt && !q.nolayer && q.surf === sf && Math.abs(u - q.u) <= q.w / 2 && Math.abs(v - q.v) <= q.h / 2);
    return i >= 0 ? i : null;
  }
  /** a panel's pressure reflection at normal incidence: a fibrous layer d thick on the hard surface, (1 - beta) / (1 + beta) */
  function panelR(q, w) {   // (Zs - rho c) / (Zs + rho c), the layer over its air gap (if any) on the hard surface
    const Zs = HC.layerZs(w, q.d / 1000, HG.fiberProps(q.dens || 48).sigma, (q.gap || 0) / 1000), rc = HC.AIR.rho * HC.AIR.c;
    return HC.div(HC.sub(Zs, { r: rc, i: 0 }), HC.add(Zs, { r: rc, i: 0 }));
  }
  /** pressure at the mic from one solve of a cabinet: every radiator over every path, 1/r, r/c delay and the
   *  reflection of each surface it bounced off, at this frequency. ords (CPU only): the bounce counts to sum up to, all
   *  in one pass over the paths (pt.o, the highest of them, sets which paths there are): returns one pressure for each. */
  let MICP_PARTS = false;   // micP: return the coherent sum and the scattered energy apart ({ r, i, Ed }), for the room's impulse response
  function micP(s, geo, f, pt, ords) {
    const mc = proj.mic, w = 2 * Math.PI * f, c = HC.AIR.c, rm = room;
    const r0 = Math.hypot(mc.x - mc.ax, mc.y - mc.ay, mc.z || 0) / 1000;   // time zero: sound leaving the anchor
    const k = rm ? geo.free : 1;
    const TC = rm && !ords && gpuWanted() ? roomCached(geo, f, pt) : null;
    if (TC) {   // the GPU already summed the room for each radiator
      let pr = 0, pi = 0, Ed = 0;
      s.rad.forEach((r, i) => {
        if (!r.p1) return; if (!geo[i]) { pr += r.p1.r; pi += r.p1.i; return; }
        const hg = geo[i].hz ? hornGain(geo[i].hz, f, true) : 1;   // a horn's forward gain (its pattern is in the GPU's sum)
        const o = TC.base + (i * TC.nF + TC.fi) * 4, tr = TC.d[o] * hg, ti = TC.d[o + 1] * hg;
        pr += r.p1.r * tr - r.p1.i * ti; pi += r.p1.r * ti + r.p1.i * tr; Ed += (r.p1.r * r.p1.r + r.p1.i * r.p1.i) * TC.d[o + 2] * hg * hg;
      });
      if (MICP_PARTS) return { r: pr, i: pi, Ed };   // the room's impulse response wants them apart: the coherent paths, and the scattered energy
      if (Ed > 0) { const m2 = pr * pr + pi * pi, s2 = m2 > 0 ? Math.sqrt((m2 + Ed) / m2) : 0; if (m2 > 0) { pr *= s2; pi *= s2; } else pr = Math.sqrt(Ed); }
      return { r: pr, i: pi };
    }
    const imgs = micImgs(geo, pt);
    const rt = rm ? surfTabs(rm, f) : null;   // per surface: its reflection at each angle, to each power
    const gainOf = (im) => { const n = im.n, b = im.cb; if (!rt || !b) return 1; return rt[0][b[0] * RNP + n[0]] * rt[1][b[0] * RNP + n[1]] * rt[2][b[1] * RNP + n[2]] * rt[3][b[2] * RNP + n[3] + n[4]]; };
    const pR = rm && rm.panels.length ? panelRs(rm, f) : null;   // each panel's reflection at this frequency
    const tC = new Map(), tOf = (b) => { const Lb = Math.round(b.L / 5), key = b.j + ':' + Lb; let T = tC.get(key); if (!T) { T = blockT(rm, b.j, Lb, f); tC.set(key, T); } return T; };
    const sc = rm ? scatOf(f) : 0, keepS = []; for (let n = 0; n <= 3 * RNP; n++) keepS.push(Math.pow(1 - sc, n));   // specular energy kept after n bounces
    const ear = !!(pt && pt.an != null), dfac = ear ? headDif(f) : micAim() ? 1 / 3 : 1;   // diffuse (scattered) energy: an ear on a head takes the head's diffuse-field share, a cardioid a third
    const OR = ords || [Infinity], nO = OR.length, pr = new Float64Array(nO), pi = new Float64Array(nO), Ed = new Float64Array(nO);
    const tr = new Float64Array(nO), ti = new Float64Array(nO), e = new Float64Array(nO);
    s.rad.forEach((r, i) => {
      if (!r.p1) return;
      const L = imgs[i]; if (!L) { for (let q = 0; q < nO; q++) { pr[q] += r.p1.r; pi[q] += r.p1.i; } return; }
      const g = geo[i], ka = g && g.S ? w / c * Math.sqrt(g.S / Math.PI) : 0;   // the radiator's size next to the wavelength
      const hz = g && g.hz, hg = hz ? hornGain(hz, f, !!rm) : 1;   // a horn: its own pattern, and its forward gain
      tr.fill(0); ti.fill(0); e.fill(0);   // the room's transfer for this radiator (coherent), and its diffuse (scattered) energy
      for (let j = 0; j < L.length; j++) {
        const im = L[j], n = im.n, ph = -w * (im.d - r0) / c, cs = Math.cos(ph), sn = Math.sin(ph), D = hz ? hg * hornDir(hz, w / c, im.ct, im.cv || 0) : dirOf(ka, im.ct, g && g.br ? w / c * g.br : 0);
        let G = { r: gainOf(im), i: 0 };   // the bare surfaces it bounced off
        if (im.ph && pR) for (const p of im.ph) G = HC.mul(G, pR[p]);   // and the panels it landed on
        if (im.blk) for (const b of im.blk) G = HC.mul(G, tOf(b));   // through an absorber
        const nb = n[0] + n[1] + n[2] + n[3] + n[4] + (im.ph ? im.ph.length : 0), ks = keepS[Math.min(nb, keepS.length - 1)], a = D * Math.sqrt(ks) / im.d * (im.hc != null ? headMag(f, im.hc) * (im.hf != null ? pinna(f, im.hc, im.hf, im.hu) : 1) : im.mg != null ? im.mg : 1);
        const cr = (G.r * cs - G.i * sn) * a, ci = (G.r * sn + G.i * cs) * a, ce = nb && sc ? (G.r * G.r + G.i * G.i) * D * D * (1 - ks) / (im.d * im.d) * dfac : 0;   // and what scattered off this path still arrives, as energy
        for (let q = 0; q < nO; q++) if (nb <= OR[q]) { tr[q] += cr; ti[q] += ci; e[q] += ce; }   // into every bounce count it's within
      }
      const p1 = r.p1, m1 = p1.r * p1.r + p1.i * p1.i;
      for (let q = 0; q < nO; q++) { const a = tr[q] * k, b = ti[q] * k; pr[q] += p1.r * a - p1.i * b; pi[q] += p1.r * b + p1.i * a; Ed[q] += m1 * e[q] * k * k; }
    });
    const out = [];
    for (let q = 0; q < nO; q++) {
      let a = pr[q], b = pi[q];
      if (Ed[q] > 0) {   // the scattered energy adds to the level without a phase of its own: it fills the dips
        const m2 = a * a + b * b, sc2 = m2 > 0 ? Math.sqrt((m2 + Ed[q]) / m2) : 0;
        if (m2 > 0) { a *= sc2; b *= sc2; } else a = Math.sqrt(Ed[q]);
      }
      out.push({ r: a, i: b });
    }
    return ords ? out : out[0];
  }
  // ---------------------------------------------------------------- the room on the GPU
  // The room's transfer for each radiator (every path to the mic: delay, 1/r, bounces, panels, absorbers in the way,
  // directivity, scattering) doesn't depend on the drive or the DSP. It's worked out once per room / mic / geometry, for a
  // whole frequency list at once, on the GPU (WebGPU) when there is one, in two passes:
  //   trace: one thread per image source (each radiator copy x each mirror image): where the path goes, how many times it
  //          bounces off each surface and at what angle, which panels its bounces land on, which absorbers it crosses;
  //   sum:   64 threads per radiator and frequency share that radiator's paths: surface reflections, panel reflections,
  //          absorber transmission (Miki, limp frame), directivity, scattering, delay and 1/r, then add up.
  // The CPU only describes the room, the panels, the absorber boxes and the sources, plus a few numbers per frequency
  // (each surface's impedance, the scattering, the panels' reflections). Without WebGPU (or with it switched off) the same
  // sums run on the CPU (micImgs / micP), per frequency.
  const GPU = { ok: null, dev: null, trace: null, sum: null, bgl: null, last: '' };
  const GPU_RS = 56, GPU_MAXPH = 16, GPU_MAXB = 12;   // words per traced path; panels and absorbers kept per path
  const WGSL = `
struct Params {
  nRad: u32, nF: u32, nSrc: u32, nPanel: u32, nBlock: u32, panOff: u32, blkOff: u32, radOff: u32,
  nRec: u32, N: u32, order: u32, flags: u32, nMic: u32, q1: u32, q2: u32, q3: u32,
  xw: f32, side: f32, yf: f32, yc: f32, H: f32, Wr: f32, mx: f32, my: f32, mz: f32, r0: f32, c: f32, kfree: f32,
  ax: f32, ay: f32, az: f32, card: f32,   // a cardioid's aim; card 1: cardioid, 0: omni
};
@group(0) @binding(0) var<uniform> P: Params;
@group(0) @binding(1) var<storage, read> fq: array<f32>;          // per frequency: f, scatter, z floor/ceiling/back/sides, -, -
@group(0) @binding(2) var<storage, read> srcs: array<f32>;        // per source (radiator copy): 16 words
@group(0) @binding(3) var<storage, read> scene: array<f32>;       // radiators, panels, absorber boxes
@group(0) @binding(4) var<storage, read> cplx: array<vec2<f32>>;  // per frequency: each panel's reflection
@group(0) @binding(5) var<storage, read> pist: array<f32>;        // 2 J1(x) / x
@group(0) @binding(6) var<storage, read_write> recs: array<u32>;  // traced paths
@group(0) @binding(7) var<storage, read_write> outv: array<vec4<f32>>;
@group(0) @binding(8) var<storage, read> mics: array<vec4<f32>>;   // the mic points (x, y, z)
const RNB: u32 = ${RNB}u; const RS: u32 = ${56}u; const MAXPH: u32 = ${16}u; const MAXB: u32 = ${12}u;
const TAU: f32 = 6.28318530718; const RHO: f32 = 1.205;

fn cmul(a: vec2<f32>, b: vec2<f32>) -> vec2<f32> { return vec2<f32>(a.x * b.x - a.y * b.y, a.x * b.y + a.y * b.x); }
fn cinv(a: vec2<f32>) -> vec2<f32> { let m = dot(a, a); return vec2<f32>(a.x / m, -a.y / m); }
fn cdiv(a: vec2<f32>, b: vec2<f32>) -> vec2<f32> { return cmul(a, cinv(b)); }
fn csqrt(a: vec2<f32>) -> vec2<f32> {
  let m = length(a); if (m == 0.0) { return vec2<f32>(0.0, 0.0); }
  var s = 1.0; if (a.y < 0.0) { s = -1.0; }
  return vec2<f32>(sqrt((m + a.x) * 0.5), s * sqrt(max(0.0, (m - a.x) * 0.5)));
}
fn ccos(a: vec2<f32>) -> vec2<f32> { let b = clamp(a.y, -80.0, 80.0); return vec2<f32>(cos(a.x) * cosh(b), -sin(a.x) * sinh(b)); }
fn csin(a: vec2<f32>) -> vec2<f32> { let b = clamp(a.y, -80.0, 80.0); return vec2<f32>(sin(a.x) * cosh(b), cos(a.x) * sinh(b)); }

// ---- trace
fn chainItem(i: u32, u: f32, L: f32, has0: bool, has1: bool, N: u32) -> vec3<f32> {   // (position, hits on wall 0, on wall 1)
  if (i == 0u) { return vec3<f32>(u, 0.0, 0.0); }
  if (has0 && has1) {
    let Ni = i32(N); let ii = i32(i);
    if (ii <= 2 * Ni) { let j = ii - 1; var n = j - Ni; if (j >= Ni) { n = j - Ni + 1; } let m = f32(abs(n)); return vec3<f32>(2.0 * f32(n) * L + u, m, m); }
    if (ii <= 3 * Ni) { let n = ii - 2 * Ni; return vec3<f32>(2.0 * f32(n) * L - u, f32(n - 1), f32(n)); }
    let n = (ii - 3 * Ni - 1) - Ni; let m = f32(abs(n)); return vec3<f32>(2.0 * f32(n) * L - u, m + 1.0, m);
  }
  if (has0) { return vec3<f32>(-u, 1.0, 0.0); }
  return vec3<f32>(2.0 * L - u, 0.0, 1.0);
}
fn fold(v: f32, base: f32, L: f32) -> f32 { let r = (v - base) - floor((v - base) / (2.0 * L)) * 2.0 * L; if (r > L) { return base + 2.0 * L - r; } return base + r; }
fn panelOn(sf: u32, p: vec3<f32>) -> i32 {   // the first flat panel on surface sf covering p (floor 0, ceiling 1, back 2, left 3, right 4)
  let outd = abs(p.x - P.xw); let up = p.y - P.yf;
  var u = outd; if (sf <= 2u) { u = p.z; }
  var v = up; if (sf <= 1u) { v = outd; }
  for (var q = 0u; q < P.nPanel; q = q + 1u) {
    let o = P.panOff + q * 8u;
    if (scene[o + 5u] < 0.5 || u32(scene[o] + 0.5) != sf) { continue; }
    if (abs(u - scene[o + 1u]) <= scene[o + 3u] * 0.5 && abs(v - scene[o + 2u]) <= scene[o + 4u] * 0.5) { return i32(q); }
  }
  return -1;
}
fn roomExit(A: vec3<f32>, B: vec3<f32>) -> vec3<f32> {
  var t = 1.0; let D = B - A;
  if ((P.flags & 1u) != 0u && abs(D.x) > 1e-6) { let u = (P.xw - A.x) / D.x; if (u > 1e-6 && u < t) { t = u; } }
  if ((P.flags & 2u) != 0u && abs(D.y) > 1e-6) { let u = (P.yf - A.y) / D.y; if (u > 1e-6 && u < t) { t = u; } }
  if ((P.flags & 4u) != 0u && abs(D.y) > 1e-6) { let u = (P.yc - A.y) / D.y; if (u > 1e-6 && u < t) { t = u; } }
  if ((P.flags & 8u) != 0u && abs(D.z) > 1e-6) {
    let u1 = (-0.5 * P.Wr - A.z) / D.z; if (u1 > 1e-6 && u1 < t) { t = u1; }
    let u2 = (0.5 * P.Wr - A.z) / D.z; if (u2 > 1e-6 && u2 < t) { t = u2; }
  }
  return A + t * D;
}
fn segInBox(A: vec3<f32>, B: vec3<f32>, lo: vec3<f32>, hi: vec3<f32>) -> f32 {
  var t0 = 0.0; var t1 = 1.0; let D = B - A;
  for (var k = 0; k < 3; k = k + 1) {
    if (abs(D[k]) < 1e-6) { if (A[k] < lo[k] || A[k] > hi[k]) { return 0.0; } continue; }
    var ta = (lo[k] - A[k]) / D[k]; var tb = (hi[k] - A[k]) / D[k]; if (ta > tb) { let s = ta; ta = tb; tb = s; }
    t0 = max(t0, ta); t1 = min(t1, tb); if (t0 >= t1) { return 0.0; }
  }
  return (t1 - t0) * length(D);
}
fn boxLoc(bo: u32, p: vec3<f32>) -> vec3<f32> {   // into the box's own (unrotated) frame
  let c = vec3<f32>(scene[bo + 6u], scene[bo + 7u], scene[bo + 8u]); let d = p - c;
  return c + vec3<f32>(scene[bo + 9u] * d.x + scene[bo + 10u] * d.y + scene[bo + 11u] * d.z,
                       scene[bo + 12u] * d.x + scene[bo + 13u] * d.y + scene[bo + 14u] * d.z,
                       scene[bo + 15u] * d.x + scene[bo + 16u] * d.y + scene[bo + 17u] * d.z);
}
@compute @workgroup_size(64) fn trace(@builtin(global_invocation_id) gid: vec3<u32>) {
  let s = gid.y; if (s >= P.nSrc) { return; }
  let mi = gid.z; if (mi >= P.nMic) { return; }
  let Mv = mics[2u * mi]; let Mf = mics[2u * mi + 1u];   // the point (an ear: its packed direction in w), then an ear's nose direction and side
  let so = s * 16u;
  let nxI = bitcast<u32>(srcs[so + 8u]); let nyI = bitcast<u32>(srcs[so + 9u]); let nzI = bitcast<u32>(srcs[so + 10u]);
  let idx = gid.x; if (idx >= nxI * nyI * nzI) { return; }
  let o = (mi * P.nRec + bitcast<u32>(srcs[so + 7u]) + idx) * RS;
  let S = vec3<f32>(srcs[so], srcs[so + 1u], srcs[so + 2u]); let nrm = vec3<f32>(srcs[so + 3u], srcs[so + 4u], srcs[so + 5u]);
  let ix = idx / (nyI * nzI); let rem = idx % (nyI * nzI); let iy = rem / nzI; let iz = rem % nzI;
  let a0 = -0.5 * P.Wr;
  var x = S.x; var nw = 0u; if (ix == 1u) { x = 2.0 * P.xw - S.x; nw = 1u; }
  let cy = chainItem(iy, S.y - P.yf, P.H, (P.flags & 2u) != 0u, (P.flags & 4u) != 0u, P.N);
  var cz = vec3<f32>(S.z - a0, 0.0, 0.0); if ((P.flags & 8u) != 0u) { cz = chainItem(iz, S.z - a0, P.Wr, true, true, P.N); }
  let nf = u32(cy.y + 0.5); let nc = u32(cy.z + 0.5); let nl = u32(cz.y + 0.5); let nr = u32(cz.z + 0.5);
  let tot = nw + nf + nc + nl + nr;
  if (tot > P.order) { recs[o + 13u] = 0u; return; }   // more bounces than asked for
  let ex = Mv.x - x; let ey = Mv.y - P.yf - cy.x; let ez = a0 + cz.x - Mv.z;
  var D = sqrt(ex * ex + ey * ey + ez * ez); if (D == 0.0) { D = 1.0; }
  var cax = P.ax; var cay = P.ay; var caz = P.az; var cc = P.card;
  if (Mv.w > 5.0) { let v = Mv.w - 10.0; let qa = floor(v / 2049.0); let an = qa / 4096.0 * TAU; let el = (v - qa * 2049.0) / 2048.0 * 3.14159265359 - 1.57079632679; cax = cos(el) * cos(an); cay = sin(el); caz = cos(el) * sin(an); cc = 1.0; }   // an ear's outward direction (packed: 4096 steps round x 2049 up)   // this mic point's own cardioid (an ear)
  var mg = 1.0; if (cc > 0.5) { mg = 0.5 * (1.0 + (-ex * cax - ey * cay + ez * caz) / D); }   // cardioid: (1 + cos) / 2
  if (Mv.w > 5.0) {   // an ear on a head: the cos of the angle it arrives at to the ear, the nose and the crown, packed in steps of 1/511, 1/63 and 1/63 as 3 + qc + 1023 qf + 1023 * 127 qu (clear of a cardioid's 0 to 1); the head's and outer ear's levels are looked up per frequency
    let av = vec3<f32>(-ex, -ey, ez) / D; let e = vec3<f32>(cax, cay, caz); let fw = Mf.xyz;
    let rr = Mf.w * (e - ${EAR_C} * fw) / ${EAR_S}; let up = cross(fw, rr);
    let qc = round((clamp(dot(av, e), -1.0, 1.0) + 1.0) * 511.0); let qf = round((clamp(dot(av, fw), -1.0, 1.0) + 1.0) * 63.0); let qu = round((clamp(dot(av, up), -1.0, 1.0) + 1.0) * 63.0);
    mg = 3.0 + qc + 1023.0 * qf + 129921.0 * qu;
    if (Mf.w == 0.0) { mg = -11.0 - clamp(dot(av, e), -1.0, 1.0); }   // an ear with no head frame: the sphere alone, -12 to -10
  }
  recs[o + 54u] = bitcast<u32>(mg);
  var sx = 1.0; if ((nw % 2u) == 1u) { sx = -1.0; }
  var sy = 1.0; if (((nf + nc) % 2u) == 1u) { sy = -1.0; }
  var sz = 1.0; if (((nl + nr) % 2u) == 1u) { sz = -1.0; }
  recs[o] = bitcast<u32>(max(0.05, D / 1000.0));
  recs[o + 1u] = bitcast<u32>((sx * nrm.x * ex + sy * nrm.y * ey - sz * nrm.z * ez) / D);
  recs[o + 55u] = bitcast<u32>((sx * srcs[so + 11u] * ex + sy * srcs[so + 12u] * ey - sz * srcs[so + 13u] * ez) / D);   // a horn: the share along its narrow axis
  recs[o + 2u] = min(RNB - 1u, u32(floor(abs(ey) / D * f32(RNB))));
  recs[o + 3u] = min(RNB - 1u, u32(floor(abs(ex) / D * f32(RNB))));
  recs[o + 4u] = min(RNB - 1u, u32(floor(abs(ez) / D * f32(RNB))));
  var nn = array<u32, 5>(nf, nc, nw, nl, nr);
  var ph: array<u32, ${16}>; var nph = 0u;
  let I = vec3<f32>(x, P.yf + cy.x, a0 + cz.x); let M = vec3<f32>(Mv.x, Mv.y, Mv.z); let dd = M - I;
  if (P.nPanel > 0u && tot > 0u) {   // every bounce: where it lands (the line through the mirrored rooms, folded back), and the panel there
    for (var ev = 0u; ev < 3u; ev = ev + 1u) {
      var lo = 0; var hi = -1; var base = 0.0; var L = 1.0; var k = 0;
      if (ev == 0u) {
        if ((P.flags & 1u) == 0u || (I.x - P.xw) * (M.x - P.xw) >= 0.0) { continue; }
        lo = 0; hi = 0;
      } else if (ev == 1u) {
        k = 1; base = P.yf; L = P.H; if (abs(dd.y) < 1e-6) { continue; }
        let a = (I.y - base) / L; let b = (M.y - base) / L;
        lo = i32(ceil(min(a, b) - 1e-5)); hi = i32(floor(max(a, b) + 1e-5));
      } else {
        if ((P.flags & 8u) == 0u) { continue; }
        k = 2; base = a0; L = P.Wr; if (abs(dd.z) < 1e-6) { continue; }
        let a = (I.z - base) / L; let b = (M.z - base) / L;
        lo = i32(ceil(min(a, b) - 1e-5)); hi = i32(floor(max(a, b) + 1e-5));
      }
      for (var m = lo; m <= hi; m = m + 1) {
        var t = 0.0; var sf = 2u;
        if (ev == 0u) { t = (P.xw - I.x) / dd.x; }
        else {
          let a = (I[k] - base) / L; let b = (M[k] - base) / L;
          if (abs(f32(m) - a) < 1e-5 || abs(f32(m) - b) < 1e-5) { continue; }
          t = (base + f32(m) * L - I[k]) / dd[k];
          let even = ((m % 2) + 2) % 2 == 0;
          if (ev == 1u) { sf = select(1u, 0u, even); } else { sf = select(4u, 3u, even); }
        }
        if (!(t > 0.0 && t < 1.0)) { continue; }
        var p = I + t * dd;
        if ((P.flags & 1u) != 0u && (p.x - P.xw) * (M.x - P.xw) < 0.0) { p.x = 2.0 * P.xw - p.x; }
        p.y = fold(p.y, P.yf, P.H); if ((P.flags & 8u) != 0u) { p.z = fold(p.z, a0, P.Wr); }
        let pi = panelOn(sf, p);
        if (pi >= 0 && nn[sf] > 0u && nph < MAXPH) { ph[nph] = u32(pi); nph = nph + 1u; nn[sf] = nn[sf] - 1u; }
      }
    }
  }
  for (var q = 0u; q < 5u; q = q + 1u) { recs[o + 5u + q] = nn[q]; }
  recs[o + 10u] = tot; recs[o + 11u] = nph;
  for (var q = 0u; q < nph; q = q + 1u) { recs[o + 14u + q] = ph[q]; }
  var nb = 0u;
  if (P.nBlock > 0u) {   // absorbers in the way: the first leg (from the source) and the last (to the mic)
    var A1 = S; var B1 = M; var A2 = S; var B2 = S; var two = false;
    if (tot > 0u) {
      A1 = M; B1 = roomExit(M, I);
      var Mi = vec3<f32>(0.0);
      Mi.x = select(M.x - I.x + S.x, I.x + S.x - M.x, (nw % 2u) == 1u);
      Mi.y = select(M.y - I.y + S.y, I.y + S.y - M.y, ((nf + nc) % 2u) == 1u);
      Mi.z = select(M.z - I.z + S.z, I.z + S.z - M.z, ((nl + nr) % 2u) == 1u);
      A2 = S; B2 = roomExit(S, Mi); two = true;
    }
    for (var j = 0u; j < P.nBlock; j = j + 1u) {
      var skip = false;
      for (var q = 0u; q < nph; q = q + 1u) { if (i32(scene[P.panOff + ph[q] * 8u + 6u]) == i32(j)) { skip = true; } }
      if (skip) { continue; }
      let bo = P.blkOff + j * 24u;
      let lo3 = vec3<f32>(scene[bo], scene[bo + 2u], scene[bo + 4u]); let hi3 = vec3<f32>(scene[bo + 1u], scene[bo + 3u], scene[bo + 5u]);
      var Lt = segInBox(boxLoc(bo, A1), boxLoc(bo, B1), lo3, hi3);
      if (two) { Lt = Lt + segInBox(boxLoc(bo, A2), boxLoc(bo, B2), lo3, hi3); }
      if (Lt > 1.0 && nb < MAXB) { recs[o + 14u + MAXPH + nb] = j; recs[o + 14u + MAXPH + MAXB + nb] = bitcast<u32>(Lt * scene[bo + 18u]); nb = nb + 1u; }
    }
  }
  recs[o + 12u] = nb; recs[o + 13u] = 1u;
}

// ---- sum
fn hornHalf(k: f32, D: f32, th: f32) -> f32 {   // a horn's -6 dB half-angle in one plane (see hornHalf in the app)
  let x = k * D; var a = 1.5707963 * 3.79 / max(x, 1e-6); if (x >= 3.79) { a = asin(3.79 / x); }
  return max(th, a);
}
fn hornDir(cf: f32, cv: f32, hN: f32, hW: f32) -> f32 {   // its pattern: each plane's angle against its half-angle
  let sn = min(1.0, abs(cv)); let sw = sqrt(max(0.0, 1.0 - cf * cf - sn * sn));
  let an = atan2(sn, cf) / hN; let aw = atan2(sw, cf) / hW;
  return max(0.0316, pow(0.5, an * an + aw * aw));
}
// the NPCs' ears: the rigid-sphere head's level (table after the piston's in pist), by frequency and the arrival angle's cos
const HOFF: u32 = ${PIST.length}u; const HNM: u32 = ${HEAD_NM}u; const HNC: u32 = ${HEAD_NC}u;
fn headX(f: f32) -> f32 { return min(f32(HNM) - 1.001, TAU * f * ${HEAD_A} / P.c / ${HEAD_DMU}); }
fn headMag(f: f32, cs: f32) -> f32 {
  let x = headX(f); let y = (clamp(cs, -1.0, 1.0) + 1.0) * 0.5 * f32(HNC - 1u);
  let i = u32(floor(x)); let j = min(HNC - 2u, u32(floor(y))); let a = x - f32(i); let b = y - f32(j);
  let p = HOFF + i * HNC + j; let q = p + HNC;
  return (1.0 - a) * ((1.0 - b) * pist[p] + b * pist[p + 1u]) + a * ((1.0 - b) * pist[q] + b * pist[q + 1u]);
}
const POFF: u32 = ${PIST.length + HEAD_NM * HEAD_NC + HEAD_NM}u; const PNN: u32 = ${PINNA.n}u;   // the outer ear's table, after the head's
fn pinna(f: f32, cs: f32, fw: f32, up: f32) -> f32 {   // see pinnaDb in the app
  if (f <= 1000.0) { return 1.0; }
  let x = clamp(f / ${PINNA.df} - 1.0, 0.0, f32(PNN - 1u)); let i = min(PNN - 2u, u32(floor(x))); let a = x - f32(i);
  var b = array<f32, 7>(1.0, fw, cs, up, fw * fw, cs * fw, up * up); var s0 = 0.0; var s1 = 0.0;
  for (var k = 0u; k < 7u; k = k + 1u) { s0 = s0 + pist[POFF + i * 7u + k] * b[k]; s1 = s1 + pist[POFF + (i + 1u) * 7u + k] * b[k]; }
  var w = 1.0; if (f < 2000.0) { w = log2(f / 1000.0); }
  return pow(10.0, w * ((1.0 - a) * s0 + a * s1) / 20.0);
}
fn headDif(f: f32) -> f32 { let x = headX(f); let i = u32(floor(x)); let a = x - f32(i); let p = HOFF + HNM * HNC + i; return (1.0 - a) * pist[p] + a * pist[p + 1u]; }
fn sphMu(mu: f32, cs: f32) -> f32 {   // the sphere table at mu = k R (see sphMu in the app)
  let x = min(f32(HNM) - 1.001, mu / ${HEAD_DMU}); let y = (clamp(cs, -1.0, 1.0) + 1.0) * 0.5 * f32(HNC - 1u);
  let i = u32(floor(x)); let j = min(HNC - 2u, u32(floor(y))); let a = x - f32(i); let b = y - f32(j);
  let p = HOFF + i * HNC + j; let q = p + HNC;
  return (1.0 - a) * ((1.0 - b) * pist[p] + b * pist[p + 1u]) + a * ((1.0 - b) * pist[q] + b * pist[q + 1u]);
}
fn dirOf(ka: f32, ct: f32, kR: f32) -> f32 {   // a piston times the box (a sphere of radius R) it sits in; see dirOf in the app
  if (ct > 1.5) { return 1.0; }
  let sn = sqrt(max(0.0, 1.0 - ct * ct));
  if (kR > 0.0) { var d = 1.0; if (ka > 0.05) { var x = ka; if (ct >= 0.0) { x = ka * sn; } d = pist[u32(floor(min(40.0, x) * 100.0 + 0.5))]; } return d * sphMu(kR, ct) / sphMu(kR, 1.0); }
  if (ka <= 0.05) { return 1.0; }
  var x = ka; if (ct >= 0.0) { x = ka * sn; }
  x = min(40.0, x);
  let d = pist[u32(floor(x * 100.0 + 0.5))];
  if (ct >= 0.0) { return d; }
  let w = ka * ka / (1.0 + ka * ka); return d * (1.0 + ct * w);
}
fn surfR(z: f32, b: u32) -> f32 { let cs = (f32(b) + 0.5) / f32(RNB); return (z * cs - 1.0) / (z * cs + 1.0); }
fn powi(R: f32, n: u32) -> f32 { if (n == 0u) { return 1.0; } let m = pow(abs(R), f32(n)); if (R < 0.0 && (n & 1u) == 1u) { return -m; } return m; }
fn layerT(w: f32, d: f32, sigma: f32, bulk: f32) -> vec2<f32> {   // a free-standing fibrous slab (Miki, limp frame), relative to plain air
  if (!(d > 0.0)) { return vec2<f32>(1.0, 0.0); }
  let c = P.c; let rc = RHO * c;
  let f = w / TAU; let X = max(1e-5, f / sigma); let a = pow(X, -0.632); let b = pow(X, -0.618);
  let Z0 = vec2<f32>(rc * (1.0 + 0.070 * a), -rc * 0.107 * a);
  let k0m = vec2<f32>(w / c * (1.0 + 0.109 * b), -w / c * 0.160 * b);
  let re = cmul(Z0, k0m) / w; let K = cdiv(Z0, k0m) * w; let rb = bulk + RHO;
  let rl = cdiv(re * rb - vec2<f32>(RHO * RHO, 0.0), re + vec2<f32>(rb - 2.0 * RHO, 0.0));
  let Zm = csqrt(cmul(rl, K)); let km = csqrt(cdiv(rl, K)) * w;
  let kd = km * d; let z = Zm / rc;
  let den = ccos(kd) + cmul(vec2<f32>(0.0, 0.5), cmul(z + cinv(z), csin(kd)));
  return cmul(cinv(den), vec2<f32>(cos(w / c * d), sin(w / c * d)));
}
fn blockT(j: u32, L: f32, f: f32) -> vec2<f32> {
  let bo = P.blkOff + j * 24u; let kind = u32(scene[bo + 19u] + 0.5);
  var T = vec2<f32>(0.2, 0.0);
  if (kind == 1u) { T = vec2<f32>(1.0 - 0.9 * clamp(scene[bo + 20u], 0.0, 1.0), 0.0); }
  else if (kind == 0u) { T = layerT(TAU * f, floor(L / 5.0 + 0.5) * 0.005, scene[bo + 22u], scene[bo + 23u]); }
  let x = scene[bo + 21u] / 1000.0 * f / P.c; let sh = x * x / (1.0 + x * x);
  return vec2<f32>(1.0 + (T.x - 1.0) * sh, T.y * sh);
}
fn ordK(k: u32) -> u32 { let w = select(P.q2, P.q1, k < 4u); return (w >> ((k % 4u) * 8u)) & 255u; }   // the k-th bounce count (q1, q2: 4 per word, ascending)
var<workgroup> red: array<vec4<f32>, 512>;
@compute @workgroup_size(64) fn sumMain(@builtin(workgroup_id) wg: vec3<u32>, @builtin(local_invocation_index) li: u32) {
  let idx = wg.x + wg.y * 65535u; let valid = idx < P.nMic * P.nRad * P.nF;
  let nO = clamp(P.q3, 1u, 8u);
  var acc: array<vec4<f32>, 8>;
  for (var k = 0u; k < 8u; k = k + 1u) { acc[k] = vec4<f32>(0.0); }
  let per = P.nRad * P.nF; let mi = idx / per; let rest = idx % per;
  let ri = rest / P.nF; let fi = rest % P.nF;
  if (valid) {
    let ro = P.radOff + ri * 8u; let start = bitcast<u32>(scene[ro]); let count = bitcast<u32>(scene[ro + 1u]);
    let isHorn = scene[ro + 3u] > 0.5; let k0 = TAU * fq[fi * 8u] / P.c;
    let hN = hornHalf(k0, scene[ro + 4u], scene[ro + 6u]); let hW = hornHalf(k0, scene[ro + 5u], scene[ro + 7u]);
    let fo = fi * 8u; let f = fq[fo]; let sc = fq[fo + 1u];
    let ka = TAU * f / P.c * scene[ro + 2u];
    let kR = select(TAU * f / P.c * scene[ro + 4u], 0.0, isHorn);   // a cone or port: its box's sphere radius in word 4
    for (var j = li; j < count; j = j + 64u) {
      let o = (mi * P.nRec + start + j) * RS;
      if (recs[o + 13u] == 0u) { continue; }
      let d = bitcast<f32>(recs[o]); let ct = bitcast<f32>(recs[o + 1u]);
      let b0 = recs[o + 2u]; let b1 = recs[o + 3u]; let b2 = recs[o + 4u];
      var G = vec2<f32>(powi(surfR(fq[fo + 2u], b0), recs[o + 5u]) * powi(surfR(fq[fo + 3u], b0), recs[o + 6u])
        * powi(surfR(fq[fo + 4u], b1), recs[o + 7u]) * powi(surfR(fq[fo + 5u], b2), recs[o + 8u] + recs[o + 9u]), 0.0);
      let nph = recs[o + 11u]; let nbk = recs[o + 12u];
      for (var q = 0u; q < nph; q = q + 1u) { G = cmul(G, cplx[fi * P.nPanel + recs[o + 14u + q]]); }
      for (var q = 0u; q < nbk; q = q + 1u) { G = cmul(G, blockT(recs[o + 14u + MAXPH + q], bitcast<f32>(recs[o + 14u + MAXPH + MAXB + q]), f)); }
      let nb = recs[o + 10u];
      var Dr = dirOf(ka, ct, kR); if (isHorn) { Dr = hornDir(ct, bitcast<f32>(recs[o + 55u]), hN, hW); }
      let g54 = bitcast<f32>(recs[o + 54u]); var gm = g54;
      if (g54 > 2.5) {   // an ear: the sphere head's level, times the outer ear's
        let v = u32(g54 - 3.0 + 0.5); let ecs = f32(v % 1023u) / 511.0 - 1.0; let efw = f32((v / 1023u) % 127u) / 63.0 - 1.0; let eup = f32(v / 129921u) / 63.0 - 1.0;
        gm = headMag(f, ecs) * pinna(f, ecs, efw, eup);
      } else if (g54 < -5.0) { gm = headMag(f, -g54 - 11.0); }   // an ear with no head frame
      let ks = pow(max(1.0 - sc, 1e-6), f32(nb)); let a = Dr * sqrt(ks) / d * gm;
      let ph = -TAU * fract(f * (d - P.r0) / P.c); let cs = cos(ph); let sn = sin(ph);
      var cv = vec4<f32>((G.x * cs - G.y * sn) * a, (G.x * sn + G.y * cs) * a, 0.0, 0.0);
      if (nb > 0u && sc > 0.0) { cv.z = dot(G, G) * Dr * Dr * (1.0 - ks) / (d * d) * select(select(1.0, 1.0 / 3.0, P.card > 0.5), headDif(f), mics[2u * mi].w > 5.0); }   // diffuse share: an ear the head's, a cardioid a third
      for (var k = 0u; k < nO; k = k + 1u) { if (nb <= ordK(k)) { acc[k] = acc[k] + cv; } }   // into every bounce count it's within
    }
  }
  for (var k = 0u; k < nO; k = k + 1u) { red[k * 64u + li] = acc[k]; }
  workgroupBarrier();
  for (var s = 32u; s > 0u; s = s >> 1u) {
    if (li < s) { for (var k = 0u; k < nO; k = k + 1u) { red[k * 64u + li] = red[k * 64u + li] + red[k * 64u + li + s]; } }
    workgroupBarrier();
  }
  if (li == 0u && valid) {   // laid out per (mic point, bounce count), then radiator, then frequency
    let kf = P.kfree;
    for (var k = 0u; k < nO; k = k + 1u) { let r = red[k * 64u]; outv[((mi * nO + k) * P.nRad + ri) * P.nF + fi] = vec4<f32>(r.x * kf, r.y * kf, r.z * kf * kf, 0.0); }
  }
}`;
  async function gpuInit() {
    if (GPU.ok !== null) return GPU.ok;
    GPU.ok = false; GPU.busy = true;   // starting: the room waits for it rather than summing on the CPU meanwhile
    try {
      if (!navigator.gpu) throw new Error('no WebGPU');
      const ad = await navigator.gpu.requestAdapter(); if (!ad) throw new Error('no adapter');
      const dev = GPU.dev = await ad.requestDevice();
      dev.lost.then(() => { GPU.ok = false; });
      const mod = dev.createShaderModule({ code: WGSL });
      const info = mod.getCompilationInfo ? await mod.getCompilationInfo() : null;
      const errs = info ? info.messages.filter((m) => m.type === 'error') : [];
      if (errs.length) throw new Error('WGSL: ' + errs.map((m) => `${m.lineNum}:${m.linePos} ${m.message}`).join('; '));
      const st = (type) => ({ visibility: GPUShaderStage.COMPUTE, buffer: { type } });
      GPU.bgl = dev.createBindGroupLayout({ entries: [st('uniform'), st('read-only-storage'), st('read-only-storage'), st('read-only-storage'), st('read-only-storage'), st('read-only-storage'), st('storage'), st('storage'), st('read-only-storage')].map((e, i) => ({ binding: i, ...e })) });
      const layout = dev.createPipelineLayout({ bindGroupLayouts: [GPU.bgl] });
      [GPU.trace, GPU.sum] = await Promise.all([
        dev.createComputePipelineAsync({ layout, compute: { module: mod, entryPoint: 'trace' } }),
        dev.createComputePipelineAsync({ layout, compute: { module: mod, entryPoint: 'sumMain' } })]);
      GPU.ok = true;
    } catch (e) { GPU.ok = false; GPU.err = String(e && e.message || e); console.warn('GPU room off:', GPU.err); }
    GPU.busy = false; simulate(); refreshLegend();
    return GPU.ok;
  }
  const gpuWanted = () => GPU.ok === true && UI.gpu !== false;
  const gpuStarting = () => !!GPU.busy && UI.gpu !== false;   // the GPU is still starting up (the room waits for it)
  /** a content key for a cabinet's sources in the current room and mic setup (cached on the geo object) */
  function tKey(geo) {
    if (geo._tk) return geo._tk;
    const mc = proj.mic;
    return (geo._tk = JSON.stringify([geo.map((g) => g && [g.x, g.y, g.nx, g.ny, g.S, g.cp, g.cn, g.hz, g.va, g.cva, g.br]), geo.copies, geo.zc, geo.free, geo.noScat ? 1 : 0, mc.x, mc.y, mc.ax, mc.ay, mc.z, micZAbs(), room, mc.scat, mc.vol && mc.vol.on ? mc.vol : 0, micAim(), TEST.scat0]));   // not the bounce counts: they're in each sample's key
  }
  const TCACHE = new Map(), TPEND = new Map();
  /** the GPU's answer for this geo at f, if it has one: { d: Float32Array, i: offset of radiator 0, nF } */
  function roomCached(geo, f, pt) {
    const L = TCACHE.get(tKey(geo)); if (!L) return null;
    const pk = ptKey(pt);
    for (const e of L) { const fi = e.fIndex.get(f), mi = e.pIndex.get(pk); if (fi != null && mi != null) return { d: e.data, fi, nF: e.nF, base: mi * e.nR * e.nF * 4 }; }
    return null;
  }
  /** per surface at f: its reflection at each angle bin (cos), to each power (bounces) */
  function surfTabs(rm, f) {
    return ['floor', 'ceil', 'wall', 'sides'].map((sf) => {
      const z = zOf(surfAlpha(rm, sf, f)), t = new Float64Array(RNB * RNP);
      for (let b = 0; b < RNB; b++) { const cs = (b + 0.5) / RNB, R = (z * cs - 1) / (z * cs + 1); let p = 1; for (let n = 0; n < RNP; n++) { t[b * RNP + n] = p; p *= R; } }
      return t;
    });
  }
  const panelRs = (rm, f) => rm.panels.map((q) => (q.kind === 'shelf' ? shelfR(q, f) : q.kind === 'couch' ? couchR(q, f) : panelR(q, 2 * Math.PI * f)));
  /** an absorber box's transmission for a path crossing Lb x 5 mm of it, at f: a fibrous slab (shelves and couches: mostly
   *  stopped), blended toward 1 as the box gets small next to the wavelength (sound bends around it) */
  function blockT(rm, j, Lb, f) {
    const bx = rm.blocks[j], w = 2 * Math.PI * f;
    let T = bx.kind === 'shelf' ? { r: 1 - 0.9 * Math.max(0, Math.min(1, bx.full != null ? bx.full : 0.9)), i: 0 } : bx.kind === 'couch' || bx.kind === 'person' ? { r: 0.2, i: 0 } : HC.layerT(w, Lb * 0.005, HG.fiberProps(bx.dens || 48).sigma, HC.AIR, bx.dens || 48);
    const x = (bx.face || 600) / 1000 * f / HC.AIR.c, sh = x * x / (1 + x * x); return { r: 1 + (T.r - 1) * sh, i: T.i * sh };
  }
  /** start (or join) the GPU job for this geo over freqs; 'ready' when it's cached, 'pending' while it runs (cb runs after),
   *  'cpu' when there's no GPU to use */
  function gpuRoom(geo, freqs, cb, ptsIn) {
    if (!gpuWanted() || !room) return 'cpu';
    const pts = ptsIn || micPts() || [null], pks = pts.map(ptKey), key = tKey(geo), L = TCACHE.get(key);
    if (L && L.some((e) => freqs.every((f) => e.fIndex.has(f)) && pks.every((k) => e.pIndex.has(k)))) return 'ready';
    const ordsAll = [...new Set(pts.map((p) => (p && p.o) || maxOrder()))].sort((a, b) => a - b);
    if (ordsAll.length > 8) {   // one GPU job sums up to 8 bounce counts: more go as several jobs
      const parts = []; for (let q = 0; q < ordsAll.length; q += 8) { const S = new Set(ordsAll.slice(q, q + 8)); parts.push(pts.filter((p) => S.has((p && p.o) || maxOrder()))); }
      let left = parts.length; const done = () => { if (--left === 0) cb(); };
      parts.forEach((ps) => { if (gpuRoom(geo, freqs, done, ps) !== 'pending') done(); });
      return 'pending';
    }
    const jk = key + '|' + freqs.length + ':' + freqs[0] + ':' + freqs[freqs.length - 1] + '|' + pks.length + ':' + pks[0];
    if (TPEND.has(jk)) { TPEND.get(jk).push(cb); return 'pending'; }
    TPEND.set(jk, [cb]);
    const t0 = performance.now();
    gpuRun(geo, freqs, pts).then((res) => {
      const data = res && res.data;
      if (data) {
        if (TCACHE.size > 12) TCACHE.delete(TCACHE.keys().next().value);
        const bytes = () => [...TCACHE.values()].reduce((a, L) => a + L.reduce((u, e) => u + e.data.byteLength, 0), 0);
        while (TCACHE.size && bytes() + data.byteLength > 3e8) TCACHE.delete(TCACHE.keys().next().value);   // keep under ~300 MB
        const arr = TCACHE.get(key) || []; arr.push({ data, nF: freqs.length, nR: geo.length, fIndex: new Map(freqs.map((f, i) => [f, i])), pIndex: new Map(res.keys.map((k, i) => [k, i])) }); TCACHE.set(key, arr);
        GPU.last = `${freqs.length} frequencies${res.nP > 1 ? ` × ${res.nP} mic points` : ''}${res.nO > 1 ? ` × ${res.nO} bounce counts` : ''} in ${(performance.now() - t0).toFixed(0)} ms`;
      } else GPU.ok = false;
      const cbs = TPEND.get(jk) || []; TPEND.delete(jk); cbs.forEach((f) => { try { f(); } catch (e) { console.warn(e); } });
    });
    return 'pending';
  }
  /** the room for each radiator at each sample in ptsIn (null: the mic itself at the highest bounce count), on the GPU:
   *  { data, keys }. Each mic point is traced once up to the highest bounce count, and summed for every count at once.
   *  data: per (point, count), then radiator, then frequency: [re, im, scattered energy, -]; keys: each one's sample key */
  async function gpuRun(geo, freqs, ptsIn) {
    try {
      const smp = ptsIn || [null], ords = [...new Set(smp.map((p) => (p && p.o) || maxOrder()))].sort((a, b) => a - b), nO = ords.length;
      const seen = new Set(), upts = []; smp.forEach((p) => { const k = p ? sKey(p) : 'c'; if (!seen.has(k)) { seen.add(k); upts.push(p); } });
      const keys = upts.flatMap((p) => ords.map((o) => (p ? sKey(p) + '|' + o : 'c' + o)));
      const mcp = proj.mic, mics = upts.map((p) => p || { x: mcp.x, y: mcp.y, z: micZAbs() });
      const rm = room, mc = proj.mic, c = HC.AIR.c, nF = freqs.length, nR = geo.length, mz = micZAbs();
      const order = ords[nO - 1], N = Math.ceil(order / 2), a0 = -rm.Wr / 2, aim = micAim();
      const oq = [0, 0]; ords.forEach((o, k) => { oq[k >> 2] |= o << ((k & 3) * 8); });   // the counts, 4 to a word
      const r0 = Math.hypot(mc.x - mc.ax, mc.y - mc.ay, mc.z || 0) / 1000;
      // sources: every copy of every radiator; each traces nx x ny x nz mirror images (the same set micImgs walks)
      const nyI = rm.floor && rm.ceil ? 4 * N + 2 : rm.floor || rm.ceil ? 2 : 1, nzI = rm.sides ? 4 * N + 2 : 1, nxI = rm.wall ? 2 : 1, per = nxI * nyI * nzI;
      const cps = (geo.copies || [0]).map((v) => v + (geo.zc || 0)), srcL = [], radL = [];
      let nRec = 0;
      for (let i = 0; i < nR; i++) {
        const g = geo[i], start = nRec;
        if (g) cps.forEach((zc, k) => {
          const q = g.cp ? g.cp[k] : { x: g.x, y: g.y, z: 0 }, nn = g.cn ? g.cn[k] : { x: g.nx || 0, y: g.ny || 0, z: 0 }, va = (g.cva ? g.cva[k] : g.va) || { x: 0, y: 0, z: 0 };
          srcL.push([q.x, q.y, zc + (q.z || 0), nn.x || 0, nn.y || 0, nn.z || 0, i, nRec, va.x || 0, va.y || 0, va.z || 0]); nRec += per;
        });
        radL.push([start, nRec - start, g && g.S ? Math.sqrt(g.S / Math.PI) : 0, g && g.hz, g && g.br]);
      }
      if (!nRec) return null;
      const nSrc = srcL.length, sb = new ArrayBuffer(nSrc * 64), sF = new Float32Array(sb), sU = new Uint32Array(sb);
      srcL.forEach((v, s) => { const o = s * 16; for (let k = 0; k < 6; k++) sF[o + k] = v[k]; sU[o + 6] = v[6]; sU[o + 7] = v[7]; sU[o + 8] = nxI; sU[o + 9] = nyI; sU[o + 10] = nzI; sF[o + 11] = v[8]; sF[o + 12] = v[9]; sF[o + 13] = v[10]; });   // 11-13: a horn's narrow axis
      // the scene: radiators, flat panels, absorber boxes (each with its own frame)
      const panels = rm.panels || [], blocks = rm.blocks || [], SC = { floor: 0, ceil: 1, back: 2, left: 3, right: 4 };
      const radOff = 0, panOff = nR * 8, blkOff = panOff + panels.length * 8, scene = new ArrayBuffer(Math.max(16, (blkOff + blocks.length * 24) * 4)), eF = new Float32Array(scene), eU = new Uint32Array(scene);
      radL.forEach(([st, cn, a, hz, br], i) => {   // 8 words each: start, count, radius, then a horn's mouth across its narrow / wide axis (m) and half-coverages (rad); anything else: its box's sphere radius (m) in word 4
        const o = radOff + i * 8; eU[o] = st; eU[o + 1] = cn; eF[o + 2] = a;
        if (!hz && br) eF[o + 4] = br;
        if (hz) { eF[o + 3] = 1; eF[o + 4] = hz.dn; eF[o + 5] = hz.dw; eF[o + 6] = hz.tn; eF[o + 7] = hz.tw; }
      });
      panels.forEach((q, i) => { const o = panOff + i * 8; eF[o] = SC[q.surf] != null ? SC[q.surf] : 9; eF[o + 1] = q.u; eF[o + 2] = q.v; eF[o + 3] = q.w; eF[o + 4] = q.h; eF[o + 5] = !q.pan && !q.tilt && !q.nolayer ? 1 : 0; eF[o + 6] = q.blk != null ? q.blk : -1; });
      blocks.forEach((bx, j) => {
        const o = blkOff + j * 24;
        [bx.x0, bx.x1, bx.y0, bx.y1, bx.z0, bx.z1].forEach((v, k) => { eF[o + k] = v; });
        let cc = [0, 0, 0], L = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
        if (bx.M) { cc = bx.c; L = [0, 1, 2].map((r) => [0, 1, 2].map((k) => bx.M[k][r])); }   // the inverse turn: M transposed
        else if (bx.rot) { const R = bx.rot; cc = [R.px, R.py, bx.zc]; L = [[R.ct * R.cp, R.st, R.ct * R.sp], [-R.st * R.cp, R.ct, -R.st * R.sp], [-R.sp, 0, R.cp]]; }   // unrotPt as a matrix
        eF[o + 6] = cc[0]; eF[o + 7] = cc[1]; eF[o + 8] = cc[2]; L.forEach((row, r) => row.forEach((v, k) => { eF[o + 9 + r * 3 + k] = v; }));
        eF[o + 18] = bx.frac != null ? bx.frac : 1; eF[o + 19] = bx.kind === 'shelf' ? 1 : bx.kind === 'couch' || bx.kind === 'person' ? 2 : 0;
        eF[o + 20] = bx.full != null ? bx.full : 0.9; eF[o + 21] = bx.face || 600; eF[o + 22] = HG.fiberProps(bx.dens || 48).sigma; eF[o + 23] = bx.dens || 48;
      });
      // per frequency: the scattering, each surface's impedance, each panel's reflection
      const nPanel = panels.length, fq = new Float32Array(nF * 8), cplx = new Float32Array(Math.max(2, nF * nPanel * 2));
      freqs.forEach((f, fi) => {
        const o = fi * 8; fq[o] = f; fq[o + 1] = geo.noScat ? 0 : scatOf(f);   // noScat: a room playback's second pass, every path kept specular
        ['floor', 'ceil', 'wall', 'sides'].forEach((sf, s) => { fq[o + 2 + s] = zOf(surfAlpha(rm, sf, f)); });
        if (nPanel) panelRs(rm, f).forEach((z, q) => { cplx[(fi * nPanel + q) * 2] = z.r; cplx[(fi * nPanel + q) * 2 + 1] = z.i; });
      });
      const dev = GPU.dev, U = GPUBufferUsage;
      const buf = (arr, usage = U.STORAGE) => { const b = dev.createBuffer({ size: Math.max(16, Math.ceil(arr.byteLength / 16) * 16), usage: usage | U.COPY_DST }); dev.queue.writeBuffer(b, 0, arr); return b; };
      const common = [buf(fq), buf(sb), buf(scene), buf(cplx), buf(PIST32 || (PIST32 = Float32Array.from([...PIST, ...HEAD.mag, ...HEAD.dif, ...PINNA.co])))];   // the piston's pattern, then the head's and outer ear's tables
      // as many mic points per pass as the traced paths fit in (about 100 MB of them)
      const perMic = nRec * GPU_RS * 4, perOut = nO * nR * nF * 16, step = Math.max(1, Math.min(mics.length, Math.floor(1e8 / perMic), Math.floor(1e8 / perOut))), data = new Float32Array(mics.length * nO * nR * nF * 4);
      for (let m0 = 0; m0 < mics.length; m0 += step) {
        const ms = mics.slice(m0, m0 + step), nM = ms.length;
        const par = new ArrayBuffer(128), pU = new Uint32Array(par), pF = new Float32Array(par);
        [nR, nF, nSrc, nPanel, blocks.length, panOff, blkOff, radOff, nRec, N, order, (rm.wall ? 1 : 0) | (rm.floor ? 2 : 0) | (rm.ceil ? 4 : 0) | (rm.sides ? 8 : 0), nM, oq[0], oq[1], nO].forEach((v, k) => { pU[k] = v; });
        [rm.xw, rm.side || 1, rm.yf, rm.yc, rm.H, rm.Wr, ms[0].x, ms[0].y, ms[0].z, r0, c, geo.free, ...(aim || [0, 0, 0]), aim ? 1 : 0].forEach((v, k) => { pF[16 + k] = v; });
        const mA = new Float32Array(nM * 8); ms.forEach((p, i) => { const o = i * 8; mA[o] = p.x; mA[o + 1] = p.y; mA[o + 2] = p.z; mA[o + 3] = p.an != null ? earQuant(p.an, p.el || 0).code : 0; if (p.an != null && p.fw) { mA[o + 4] = p.fw[0]; mA[o + 5] = p.fw[1]; mA[o + 6] = p.fw[2]; mA[o + 7] = p.sg; } });   // 2 x 4 each: the point and its packed ear direction, then the nose and side
        const outSize = nM * nO * nR * nF * 16;
        const recs = dev.createBuffer({ size: nM * perMic, usage: U.STORAGE });
        const out = dev.createBuffer({ size: outSize, usage: U.STORAGE | U.COPY_SRC }), read = dev.createBuffer({ size: outSize, usage: U.MAP_READ | U.COPY_DST });
        const own = [buf(par, U.UNIFORM), recs, out, buf(mA)];
        const bufs = [own[0], ...common, recs, out, own[3]];
        const bg = dev.createBindGroup({ layout: GPU.bgl, entries: bufs.map((b, i) => ({ binding: i, resource: { buffer: b } })) });
        const enc = dev.createCommandEncoder();
        let pass = enc.beginComputePass(); pass.setPipeline(GPU.trace); pass.setBindGroup(0, bg); pass.dispatchWorkgroups(Math.ceil(per / 64), nSrc, nM); pass.end();
        const nWG = nM * nR * nF; pass = enc.beginComputePass(); pass.setPipeline(GPU.sum); pass.setBindGroup(0, bg); pass.dispatchWorkgroups(Math.min(nWG, 65535), Math.ceil(nWG / 65535)); pass.end();
        enc.copyBufferToBuffer(out, 0, read, 0, outSize); dev.queue.submit([enc.finish()]);
        await read.mapAsync(GPUMapMode.READ); data.set(new Float32Array(read.getMappedRange().slice(0)), m0 * nO * nR * nF * 4); read.unmap();
        own.forEach((b) => b.destroy()); read.destroy();
      }
      common.forEach((b) => b.destroy());
      return { data, keys, nP: upts.length, nO };
    } catch (e) { console.warn('GPU room', e); GPU.err = String(e && e.message || e); return null; }
  }
  let PIST32 = null;
  let curGeo = null;   // radiator positions of the cabinet on screen, for the transient solve
  let curP = null;     // the cabinet on screen's prepared network, from its last solve
  let micMoved = 0, roomHold = false;   // roomHold: a room slider is being dragged
  document.addEventListener('pointerup', () => { if (roomHold) { roomHold = false; refreshLegend(); } });
  function micLive() { draw(); if (micMoved) return; micMoved = requestAnimationFrame(() => { micMoved = 0; simulate(); draw(); }); }
  function micBarHtml() {
    const mc = proj.mic || {}, on = micOn(), dist = on ? Math.hypot(mc.x - mc.ax, mc.y - mc.ay, mc.z || 0) / 1000 : 0;
    return `<div class="tunebar" data-bar="mic"><span class="tunettl bartitle" title="Drag onto the DSP panel to put the Mic panel above, below or beside it">Mic</span>
      <label class="row" title="On: SPL is what one microphone hears, every mouth, port and open cone at its real distance and arrival time (shared by all cabinets). Off: Hornresp's 1 m power response, everything summed at one point."><input type="checkbox" id="micOn" ${on || mc.on !== false ? 'checked' : ''}> SPL at the mic</label>
      ${on ? `${danceOn() ? '<span class="note">Dancing sim: the ears of the NPCs are the mics (the fixed mic is put away).</span>' : `<span class="note">${mc.auto && !mc.z ? `1 m out from <b>${esc(mc.cab || 'the sub')}</b>'s ${mc.what || 'port'} (follows it)` : `<b>${dist.toFixed(2)} m</b> from ${mc.auto ? `${esc(mc.cab || 'the sub')}'s ${mc.what || 'port'}` : 'the reference point'}`}. Drag the purple mic in the drawing to move it.</span>`}
      ${(mc.auto && !mc.z) || danceOn() ? '' : '<button id="micReset" title="Put it back 1 m out from the sub\'s front port, and keep it there as you edit">Back to 1 m from the sub</button>'}
      <span class="surf"><label class="row" title="The floor under the lowest cabinet: every source gets a mirror image below it; the menu sets what it's made of"><input type="checkbox" id="micFloor" ${mc.floor ? 'checked' : ''}> Floor</label><select class="matsel" data-mat="floor" title="What this surface is made of: sets how much it absorbs at each frequency">${Object.entries(MATERIALS).map(([k, M]) => `<option value="${k}" ${((mc.mat || {}).floor || 'hardwood') === k ? 'selected' : ''} title="${M.tip}">${M.name}</option>`).join('')}</select></span>
      <span class="surf"><label class="row" title="A wall behind the cabinets (the side away from the mic; the menu sets what it's made of), at this gap from the back of the furthest-back cabinet. You can also drag the wall in the drawing."><input type="checkbox" id="micWall" ${mc.wall ? 'checked' : ''}> Back wall, <input type="text" id="micGap" data-len="1" class="num" style="width:4.5em" value="${toU(room && room.wall ? room.gap : mc.gap || 0)}" ${mc.wall ? '' : 'disabled'}> ${USUF[unit()].trim()} behind ${esc(room && room.bottom ? room.bottom : 'the bottom cabinet')}</label><select class="matsel" data-mat="wall" title="What this surface is made of: sets how much it absorbs at each frequency">${Object.entries(MATERIALS).map(([k, M]) => `<option value="${k}" ${((mc.mat || {}).wall || 'sheetrock') === k ? 'selected' : ''} title="${M.tip}">${M.name}</option>`).join('')}</select></span>
      ${room && room.wall && room.held ? '<span class="note warn">A cabinet above sticks out further back, so the wall can\'t come closer.</span>' : ''}
      <span class="surf"><label class="row" title="A ceiling this high above the floor; the menu sets what it's made of. You can also drag the ceiling in the drawing. With the floor it makes a chain of reflections; the floor-to-ceiling mode is at 172 / height in m (Hz)."><input type="checkbox" id="micCeil" ${mc.ceil ? 'checked' : ''}> Ceiling <input type="text" id="micCeilH" data-len="1" class="num" style="width:4.5em" value="${toU(mc.ceilH || 3657.6)}" ${mc.ceil ? '' : 'disabled'}> ${USUF[unit()].trim()} up</label><select class="matsel" data-mat="ceil" title="What this surface is made of: sets how much it absorbs at each frequency">${Object.entries(MATERIALS).map(([k, M]) => `<option value="${k}" ${((mc.mat || {}).ceil || 'sheetrock') === k ? 'selected' : ''} title="${M.tip}">${M.name}</option>`).join('')}</select></span>
      <span class="surf"><span>Pickup</span><span class="micseg">${(() => { const m = micMode(), volOk = room && room.wall && room.floor; return MIC_MODES.map(([k, v, tip]) => `<button class="${m === k ? 'on' : ''}" data-mode="${k}" title="${tip}${k === 'volume' && !volOk ? ' (turn on the floor and back wall first)' : ''}" ${k === 'volume' && !volOk ? 'disabled' : ''}>${v}</button>`).join(''); })()}</span>${micMode() === 'dance' ? (danceOn() ? `<span class="note">At the NPCs' ears: ${(micPts() || []).nP} ear spots through their clips, averaged.</span>` : '<span class="note">Add a dancer (+ NPC Mic) to listen at its ears; until then this listens like omni.</span>') : ''}</span>
      <div class="roomsl" title="(Every pickup.) The most reflections any one path to the mic takes (each off a wall, the floor, the ceiling or a panel); 0 is the direct sound only. More is more complete and slower (Dancing sim: about 0.7 s a cabinet at 10, 2 s at 20). In a closed-in room the bass is still settling: two more bounces change 20-100 Hz by about 1.6 dB at 10, 0.9 dB at 14 and 0.4 dB at 20; above 500 Hz it has settled by 10."><div class="sl volmult"><label for="micBnc">Bounces</label><div class="rw"><input type="range" id="micBnc" min="0" max="${BNC_MAX}" step="1" value="${micBounces()}"></div><span class="note" id="micBncV">${micBounces()}</span></div></div>
      ${micMode() === 'cardioid' ? `<div class="roomsl" title="Turns the cardioid about the vertical: 0 points it level at the speakers (the reference point), + toward the right-hand wall as you face the speakers, ±180 straight away from them.">${(() => { const pn = Math.max(-180, Math.min(180, Math.round(+proj.mic.pan || 0))); return `<div class="sl volmult"><label for="micPan">Mic pan</label><div class="rw"><input type="range" id="micPan" min="-180" max="180" step="1" value="${pn}"></div><span class="note" id="micPanV">${pn > 0 ? '+' : ''}${pn}°</span></div>`; })()}</div>` : ''}
      ${danceOn() ? micNpcHtml() : volOn() ? (() => {
        const v = mc.vol, sz = cabZ(subCab()), zlo = room.sides ? -sz - room.Wr / 2 + 50 : -5000, zhi = room.sides ? -sz + room.Wr / 2 - 50 : 5000, dhi = Math.max(6096, Math.ceil((room.L || 0) + 1524), Math.ceil(v.d[1])), hhi = room.ceil ? Math.floor(room.H) : Math.max(3048, Math.ceil(v.h[1]));
        return `<div class="roomsl" title="Sideways from ${esc(subCab().name || 'the sub')}'s middle: from, to (+ toward the right-hand wall as you face the speakers from the mic).">${rangeRow('volZ', 'Mic off centre', v.z[0], v.z[1], Math.ceil(zlo), Math.floor(zhi), snapMode().step)}</div>
          <div class="roomsl" title="Out from the back wall toward the listening side: from, to.">${rangeRow('volD', 'Mic from back wall', v.d[0], v.d[1], 0, dhi, snapMode().step)}</div>
          <div class="roomsl" title="Above the floor: from, to (seated ears are about 3.5–4 ft, standing about 5–5.5 ft).">${rangeRow('volH', 'Mic height', v.h[0], v.h[1], 0, hhi, snapMode().step)}</div>
          <div class="roomsl" title="How many mic points the average is taken over: a multiplier on 9 across x 9 deep x 3 high (243), keeping that shape. More points: a smoother, more representative average, and more work for the GPU (the time shows next to the GPU switch). The CPU always uses 2 x 2 x 2.">${(() => { const mi = Math.max(0, VOL_MULTS.indexOf(+v.mult || 1)), g = volGrid(VOL_MULTS[mi]), lbl = (m) => (m < 1 ? '×1/' + (1 / m) : '×' + m);
            return `<div class="sl volmult"><label for="volMult">Sample density</label><div class="rw"><input type="range" id="volMult" min="0" max="${VOL_MULTS.length - 1}" step="1" value="${mi}"></div><span class="note" id="volMultV">${lbl(VOL_MULTS[mi])} · ${g[0] * g[1] * g[2]} points (${g.join(' × ')})</span></div>`; })()}</div>`;
      })() : `      <div class="roomsl" title="Sideways from ${esc(subCab().name || 'the sub')}'s middle (the cabinet the mic is in front of): + toward the right-hand wall as you face the speakers from the mic.">${(() => { const sz = cabZ(subCab()), lo = room && room.sides ? -sz - room.Wr / 2 + 50 : -5000, hi = room && room.sides ? -sz + room.Wr / 2 - 50 : 5000, z = Math.max(lo, Math.min(hi, mc.z || 0)); return sliderRow('micZ', 'Mic off centre', z, Math.ceil(lo), Math.floor(hi), snapMode().step); })()}</div>
      ${room && room.wall ? (() => { const into = -(room.side || 1), dv = Math.max(0, into * (mc.x - room.xw)), hi = Math.max(6096, Math.ceil((room.L || 0) + 1524), Math.ceil(dv)); return `<div class="roomsl" title="Out from the back wall toward the listening side (the same as dragging the mic left or right in the drawing).">${sliderRow('micD', 'Mic from back wall', dv, 0, hi, snapMode().step)}</div>`; })() : ''}
      ${room && room.floor ? (() => { const hv = Math.max(0, mc.y - room.yf), hi = room.ceil ? Math.floor(room.H) : Math.max(3048, Math.ceil(hv)); return `<div class="roomsl" title="Above the floor: seated ears are about 3.5–4 ft, standing about 5–5.5 ft (the same as dragging the mic up or down).">${sliderRow('micH', 'Mic height', Math.min(hv, hi), 0, hi, snapMode().step)}</div>`; })() : ''}
`}

      <span class="surf"><label class="row" title="${GPU.ok ? 'Sum the room on the graphics card (WebGPU): every path at every frequency at once' : 'No WebGPU in this browser' + (GPU.err ? ' (' + esc(GPU.err) + ')' : '') + ': the room is summed on the CPU'}"><input type="checkbox" id="micGpu" ${UI.gpu !== false ? 'checked' : ''} ${GPU.ok ? '' : 'disabled'}> GPU</label><span class="note">${GPU.ok ? (UI.gpu !== false ? `on the GPU${GPU.last ? ': ' + GPU.last : ''}` : 'on the CPU') : GPU.ok === false ? 'CPU (no WebGPU here)' : ''}</span></span>
      <span class="surf"><label class="row" title="How much the room's surfaces scatter sound instead of mirroring it (furniture, trim, uneven walls): each bounce sends that share off in all directions, more at higher frequencies, and it comes back as a smooth background that fills the deepest dips. Bare walls 0.1, furnished 0.3, cluttered 0.5 at the top.">Scattering <select id="micScat">${Object.entries(SCATTER).map(([k2, S]) => `<option value="${k2}" ${((mc.scat || 'furnished') === k2) ? 'selected' : ''}>${S.name}</option>`).join('')}</select></label></span>
      <span class="surf"><label class="row" title="The room's two side walls, across the cabinets (into the screen); the menu sets what they're made of"><input type="checkbox" id="micSides" ${mc.sides ? 'checked' : ''}> Side walls</label><select class="matsel" data-mat="sides" title="What this surface is made of: sets how much it absorbs at each frequency">${Object.entries(MATERIALS).map(([k, M]) => `<option value="${k}" ${((mc.mat || {}).sides || 'sheetrock') === k ? 'selected' : ''} title="${M.tip}">${M.name}</option>`).join('')}</select></span>
      ${mc.sides && room ? `<div class="roomsl">${sliderRow('micRW', 'Room width', room.Wr, Math.ceil(room.cabW + 50), 15000, snapMode().step)}</div>` : ''}
      ${(() => { const want = mc.floor && mc.wall ? 2 : mc.floor || mc.wall ? 1 : 0.5, sp = design.space || 1; return sp !== want ? `<span class="note warn" title="Design → Radiation space sets how the room loads the driver (its radiation impedance); the mic adds the reflections themselves.">Radiation space is ${({ 0.5: '4π', 1: '2π', 2: '1π', 4: '½π' })[sp] || sp}: ${({ 0.5: '4π free space', 1: '2π on the floor', 2: '1π floor + wall' })[want]} matches this room's loading.</span>` : ''; })()}` : ''}</div>`;
  }
  const SURF = { back: ['Back wall', 'across', 'up'], left: ['Left wall', 'from back wall', 'up'], right: ['Right wall', 'from back wall', 'up'], ceil: ['Ceiling', 'across', 'from back wall'], floor: ['Floor', 'across', 'from back wall'] };
  function bindMicBar() {
    if ($('micOn')) $('micOn').onchange = (e) => { proj.mic.on = e.target.checked; if (proj.mic.on && !isFinite(proj.mic.x)) proj.mic.auto = true; simulate(); saveProject(); draw(); };
    if ($('micReset')) $('micReset').onclick = () => { proj.mic.auto = true; proj.mic.z = 0; simulate(); saveProject(); draw(); };
    if ($('micFloor')) $('micFloor').onchange = (e) => { proj.mic.floor = e.target.checked; simulate(); saveProject(); draw(); };
    if ($('micWall')) $('micWall').onchange = (e) => { proj.mic.wall = e.target.checked; simulate(); saveProject(); draw(); };
    document.querySelectorAll('#legend2 select.matsel').forEach((el) => { el.onchange = () => { proj.mic.mat = Object.assign({ floor: 'hardwood', ceil: 'sheetrock', wall: 'sheetrock', sides: 'sheetrock' }, proj.mic.mat || {}, { [el.dataset.mat]: el.value }); simulate(); saveProject(); draw(); }; });
    if ($('micPan')) {   // the cardioid's pan: re-solves as it's dragged
      const r = $('micPan'), show = () => { const v = +r.value; $('micPanV').textContent = `${v > 0 ? '+' : ''}${v}°`; };
      r.onpointerdown = () => { roomHold = true; };
      r.oninput = () => { proj.mic.pan = +r.value; show(); micLive(); };
      r.onchange = () => { roomHold = false; proj.mic.pan = +r.value; show(); simulate(); saveProject(); };
    }
    if ($('micBnc')) {   // the bounces: show the number while dragging, work it out on release
      const r = $('micBnc');
      r.onpointerdown = () => { roomHold = true; };
      r.oninput = () => { $('micBncV').textContent = r.value; };
      r.onchange = () => { roomHold = false; proj.mic.bounces = +r.value; simulate(); saveProject(); draw(); };
    }
    if ($('micGpu')) $('micGpu').onchange = (e) => { UI.gpu = e.target.checked; saveUI(); simulate(); refreshLegend(); };
    if ($('micScat')) $('micScat').onchange = (e) => { proj.mic.scat = e.target.value; simulate(); saveProject(); draw(); };
    if ($('micSides')) $('micSides').onchange = (e) => { proj.mic.sides = e.target.checked; simulate(); saveProject(); draw(); };
    for (const [id, key] of [['micRW', 'roomW'], ['micZ', 'z'], ['micD', 'dist'], ['micH', 'h']]) {   // room sliders: re-solve the mic only (no cabinet edit, no undo step)
      const r = $(id), t = $(id + '_t'); if (!r) continue;
      const setv = (v) => {
        if (key === 'dist' && room) { proj.mic.x = room.xw - (room.side || 1) * Math.max(0, v); proj.mic.auto = false; }   // out from the back wall
        else if (key === 'h' && room) { proj.mic.y = room.yf + Math.max(0, v); proj.mic.auto = false; }   // above the floor
        else if (key === 'off') design.off = v; else proj.mic[key] = v;   // the off-centre slider belongs to the cabinet on screen
        roomUpdate();
        if (key === 'roomW' && $('posOff')) { const [lo, hi] = cabZRange(design, room.Wr); $('posOff').min = Math.ceil(lo); $('posOff').max = Math.floor(hi); posNote(); }
      };
      r.onpointerdown = () => { roomHold = true; };
      r.oninput = () => { setv(+r.value); if (t) t.value = toU(+r.value); micLive(); };
      r.onchange = () => { roomHold = false; simulate(); if (key === 'off') LS.set('shl.design', JSON.stringify(design)); saveProject(); };
      if (t) t.onchange = () => { const v = parseL(t.value); if (isFinite(v)) setv(v); simulate(); if (key === 'off') LS.set('shl.design', JSON.stringify(design)); saveProject(); draw(); };
    }
    document.querySelectorAll('#legend2 .micseg button').forEach((b) => { b.onclick = () => { if (b.dataset.mode !== micMode()) setMicMode(b.dataset.mode); }; });
    if ($('volMult')) {   // the number of points: show the count while dragging, work it out on release
      const r = $('volMult'), lbl = (m) => (m < 1 ? '×1/' + (1 / m) : '×' + m);
      const show = () => { const m = VOL_MULTS[+r.value], g = volGrid(m); $('volMultV').textContent = `${lbl(m)} · ${g[0] * g[1] * g[2]} points (${g.join(' × ')})`; };
      r.onpointerdown = () => { roomHold = true; };
      r.oninput = show;
      r.onchange = () => { roomHold = false; proj.mic.vol.mult = VOL_MULTS[+r.value]; show(); simulate(); saveProject(); draw(); };
    }
    for (const [id, key] of [['volZ', 'z'], ['volD', 'd'], ['volH', 'h']]) {   // from-to: the volume's ranges
      const A = $(id + 'A'), B = $(id + 'B'), At = $(id + 'A_t'), Bt = $(id + 'B_t'); if (!A || !B) continue;
      const min = +A.min, max = +A.max, fill = A.parentElement.querySelector('.fill');
      const paint = () => { const pc = (v) => 100 * (v - min) / ((max - min) || 1); fill.style.left = pc(+A.value) + '%'; fill.style.width = Math.max(0, pc(+B.value) - pc(+A.value)) + '%'; };
      const set = (lo, hi) => {
        lo = Math.max(min, Math.min(max, lo)); hi = Math.max(min, Math.min(max, hi)); if (lo > hi) [lo, hi] = [hi, lo];
        proj.mic.vol[key] = [lo, hi]; volCentre(); roomUpdate();
        A.value = lo; B.value = hi; if (At) At.value = toU(lo); if (Bt) Bt.value = toU(hi); paint();
      };
      for (const r of [A, B]) r.onpointerdown = () => { roomHold = true; };
      A.oninput = () => { set(Math.min(+A.value, +B.value), +B.value); micLive(); };
      B.oninput = () => { set(+A.value, Math.max(+A.value, +B.value)); micLive(); };
      A.onchange = B.onchange = () => { roomHold = false; simulate(); saveProject(); };
      if (At) At.onchange = () => { const v = parseL(At.value); if (isFinite(v)) set(v, +B.value); simulate(); saveProject(); draw(); };
      if (Bt) Bt.onchange = () => { const v = parseL(Bt.value); if (isFinite(v)) set(+A.value, v); simulate(); saveProject(); draw(); };
    }
    if ($('micCeil')) $('micCeil').onchange = (e) => { proj.mic.ceil = e.target.checked; simulate(); saveProject(); draw(); };
    if ($('micCeilH')) $('micCeilH').onchange = (e) => { const v = parseL(e.target.value); if (isFinite(v) && v >= 300) proj.mic.ceilH = v; simulate(); saveProject(); draw(); };
    if ($('micGap')) $('micGap').onchange = (e) => { const v = parseL(e.target.value); if (isFinite(v) && v >= 0) proj.mic.gap = v; simulate(); saveProject(); draw(); };
  }
  /** another cabinet's pressure response (with its own DSP and drive), on the same frequencies as R. Cached. */
  const cabResp = new Map(), lastResp = new WeakMap();
  /** another cabinet, ready to solve at the mic: its network, DSP, amp scale and radiator positions (null: nothing to hear) */
  function cabSetup(d) {
    const keep = design;
    try {
      designLive = keep; design = d;   // driver lookups (custom drivers) read the design on screen
      const A2 = HG.analyse(d, libFn); if (!A2.net || !A2.net.drivers.length) return null;
      const P2 = HC.prepare(A2.net), dsp = dspOf(d), d0 = A2.net.drivers[0];
      const Re2 = HC.compositeDriver(d0.d, d0.n || 1, d0.wiring).Re, Z2 = pwrRef === 're' ? Re2 : (nominalZ(d, d0) || Re2);
      const P = d.power > 0 ? d.power : 1, k = Math.sqrt(P * Z2) / (A2.net.eg || 2.83);   // its own amp: P watts into Z2
      return { P2, dsp, k, P, geo: micOn() ? radGeo(d, A2, P2) : null };
    } catch (e) { console.warn('cabinet', d.name, e); return null; } finally { design = keep; designLive = null; }
  }
  function respOf(d) {
    const key = JSON.stringify(d) + pwrRef + (micOn() ? JSON.stringify([proj.mic, room, micZAbs(), (micPts() || []).length, danceOn() ? proj.npcs : 0]) : '')   /* every mic and room setting: a change to any of them re-solves the other cabinets */; if (cabResp.has(key)) return cabResp.get(key);
    const keep = design; let out = null;
    try {
      designLive = keep; design = d;   // driver lookups (custom drivers) read the design on screen
      const A2 = HG.analyse(d, libFn);
      if (A2.net && A2.net.drivers.length) {
        const P2 = HC.prepare(A2.net), dsp = dspOf(d), d0 = A2.net.drivers[0];
        const Re2 = HC.compositeDriver(d0.d, d0.n || 1, d0.wiring).Re, Z2 = pwrRef === 're' ? Re2 : (nominalZ(d, d0) || Re2);
        const P = d.power > 0 ? d.power : 1, k = Math.sqrt(P * Z2) / (A2.net.eg || 2.83);   // its own amp: P watts into Z2
        const geo = micOn() ? radGeo(d, A2, P2) : null;
        if (geo && room && gpuStarting()) return lastResp.get(d) || null;   // the GPU is starting: it'll re-solve
        if (geo && room && gpuRoom(geo, FREQS, () => { cabResp.delete(key); simulate(); }) === 'pending') return lastResp.get(d) || null;   // not cached: the GPU calls back
        // H: the cabinet on its own, as with the mic off; Hmic: what the mic hears (the volume's average); Hpts: each mic point
        const vpts = geo && room ? micPts() : null, nc = copiesOf(d), H = [], Hmic = geo ? [] : null, Hpts = vpts ? [] : null;
        for (const f of FREQS) {
          const s2 = solveCab(P2, f, d), Dk = HC.scl(HC.dspH(dsp, f), k);
          H.push(HC.mul(HC.scl(s2.pff, nc), Dk));
          if (vpts) { const a = mulF(micPAll(s2, geo, f, vpts), Dk); Hpts.push(a); Hmic.push(rmsF(a)); }
          else if (geo) Hmic.push(HC.mul(micP(s2, geo, f), Dk));
        }
        out = { H, Hmic, Hpts, P };
      }
    } catch (e) { console.warn('cabinet', d.name, e); out = null; } finally { design = keep; designLive = null; }
    if (cabResp.size > 20) cabResp.clear();
    if (out) lastResp.set(d, out);
    cabResp.set(key, out); return out;
  }
  const STACK_COL = ['#c2620a', '#1f8a4c', '#8a72b5', '#b56f80', '#5f9e8a'];
  /** series for the SPL graph: every other cabinet, and the sum of all of them (pressures added: same spot, no delay).
   *  Like everything on the graph but the mic curves, these are the cabinets on their own: as with the mic off, no room. */
  function stackSeries() {
    if (proj.cabs.length < 2 || (R && !proj.stack)) return [];
    const ka = kAmp(), out = [], fx = R ? R.f : FREQS, sum = R && R.H && !design.hidden ? R.H.map((h) => HC.scl(h, ka)) : FREQS.map(() => ({ r: 0, i: 0 })); let k = 0;   // every cabinet at its own power
    proj.cabs.forEach((d, i) => {
      if (i === proj.active || !d || d.hidden) return;
      const r = respOf(d); if (!r) return;
      r.H.forEach((h, j) => { sum[j] = HC.add(sum[j], h); });
      out.push({ x: fx, y: r.H.map((h) => 20 * Math.log10(HC.abs(h) / 2e-5 + 1e-20)), color: STACK_COL[k++ % STACK_COL.length], width: 1.6, label: `${d.name || 'Cabinet ' + (i + 1)} (${fmtW(r.P)})` });
    });
    if (out.length > (R ? 0 : 1)) out.push({ x: fx, y: sum.map((h) => 20 * Math.log10(HC.abs(h) / 2e-5 + 1e-20)), color: C.ink || C.text || '#888', width: 2.6, label: 'Stack: all cabinets together' });
    return out;
  }
  /** the mics' curves, the only ones that hear the room: the fixed mic (omni or cardioid), the mic volume's average and
   *  spread, or each NPC's ears. Every cabinet that isn't hidden plays into them, each at its own power. */
  let stackMemo = null;   // the volume's point-by-point sum (its average and spread), kept until an input changes
  function micSeries() {
    if (!micOn()) return [];
    const ka = kAmp(), out = [], fx = R ? R.f : FREQS, resps = [], dbOf = (h) => 20 * Math.log10(HC.abs(h) / 2e-5 + 1e-20);
    proj.cabs.forEach((d, i) => { if (i === proj.active || !d || d.hidden) return; const r = respOf(d); if (r) resps.push(r); });
    if (!micPts()) {   // the fixed mic
      const sum = fx.map(() => ({ r: 0, i: 0 })); let any = false;
      if (R && R.Hmic && !design.hidden) { R.Hmic.forEach((h, j) => { sum[j] = HC.add(sum[j], HC.scl(h, ka)); }); any = true; }
      resps.forEach((r) => { if (r.Hmic) { r.Hmic.forEach((h, j) => { sum[j] = HC.add(sum[j], h); }); any = true; } });
      if (any) out.push({ x: fx, y: sum.map(dbOf), color: MICC, width: 2.4, label: `Mic (${micMode() === 'cardioid' ? 'cardioid' : 'omni'})` });
      return out;
    }
    // a mic volume or the ears: add the cabinets at each point, then average over the points (and their spread)
    let vol = null;
    if (R ? R.Hpts : true) {
      const main = R && R.Hpts && !design.hidden ? R.Hpts : null;
      const same = stackMemo && stackMemo.main === main && stackMemo.ka === ka && stackMemo.rs.length === resps.length && stackMemo.rs.every((r, i) => r === resps[i]);
      if (same) vol = stackMemo.vol;
      else {
        let PT = null, bad = false;
        const add = (Hp, sc) => {
          if (!Hp) { bad = true; return; }
          if (!PT) PT = Hp.map((a) => new Float64Array(a.length));
          if (PT[0].length !== Hp[0].length) { bad = true; return; }
          for (let j = 0; j < Hp.length; j++) { const a = Hp[j], t = PT[j]; for (let q = 0; q < a.length; q++) t[q] += a[q] * sc; }
        };
        if (main) add(main, ka);
        resps.forEach((r) => add(r.Hpts, 1));
        vol = PT && !bad ? { avg: PT.map(rmsF), sd: PT.map(sdF), PT } : null;
        stackMemo = { main, ka, rs: resps.slice(), vol };
      }
    }
    if (!vol) return out;
    if (volOn()) { const y = vol.avg.map(dbOf); out.push({ x: fx, y, color: MICC, width: 2.4, label: `Mic: volume average (${(micPts() || []).nP} points)` }, volSpread(null, fx, y, MICC, vol.sd)); }   // and how much it varies over the volume
    if (vol.PT && danceOn()) out.push(...earSeries(vol.PT, fx, 0));   // each ear of each NPC: every cabinet where it is this frame
    return out;
  }



  // ---------------------------------------------------------------- TouchDesigner-style number dragging
  // Every number box: drag left/right on it to slide the value (Shift = 10x finer, Ctrl = 10x coarser); a plain click
  // still types. Middle-button (or Alt + left) drag opens the value ladder: move up/down to pick the step
  // (1000 … 0.001), then left/right to change the value by that step. Values apply live, like typing them.
  const LADDER = [1000, 100, 10, 1, 0.1, 0.01, 0.001];
  /** the ladder's steps: lengths in the grid's unit get only the sensible ones (inches: a foot down to 1/100; mm: a metre down to 1) */
  const ladderFor = (el) => (el.dataset.deg ? [15, 10, 5, 1] : el.dataset.len ? (unit() === 'in' ? [12, 1, 0.1, 0.01] : unit() === 'mm' ? [1000, 100, 10, 1] : [100, 10, 1, 0.1]) : LADDER);
  const isNumField = (el) => !!(el && el.tagName === 'INPUT' && el.type === 'text' && !el.disabled && !el.readOnly && el.id !== 'drvSearch' && /^\s*[-+]?(\d+\.?\d*|\.\d+)\s*$/.test(el.value));
  const decOf = (st) => Math.max(0, Math.ceil(-Math.log10(st) - 1e-9));
  let ladderEl = null;
  /** the panel may rebuild while a value is dragged: keep following the box that now shows this parameter */
  function scrubEl() {
    const sc = scrub; if (sc.el.isConnected) return sc.el;
    const n = sc.id ? document.getElementById(sc.id) : document.querySelectorAll('input[type=text]')[sc.idx];
    if (n && n.tagName === 'INPUT') { sc.el = n; n.classList.add('scrubbable'); }
    return sc.el;
  }
  function scrubApply(v) {
    const sc = scrub; if (!sc) return;
    scrubEl();
    const d = Math.min(6, Math.max(sc.dec, decOf(sc.step)));
    sc.v = v; sc.el.value = String(+v.toFixed(d));
    if (ladderEl) ladderEl.querySelector('.lval').textContent = sc.el.value;
    if (sc.raf) return;   // one change per frame: the panel re-solves once per frame at most
    sc.raf = requestAnimationFrame(() => { if (!scrub) return; scrub.raf = 0; scrubFire(); });
  }
  function scrubFire() { const el = scrubEl(); el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); scrub.fired = el.value; }
  function ladderShow(sc, x, y) {
    ladderEl = document.createElement('div'); ladderEl.className = 'ladder';
    ladderEl.innerHTML = sc.lad.map((st, i) => `<div class="lrow ${i === sc.row ? 'on' : ''}">${st >= 1 ? st : st.toFixed(decOf(st))}${sc.el.dataset.len && unit() === 'in' && st === 12 ? ' (1 ft)' : ''}</div>`).join('') + `<div class="lval">${sc.el.value}</div>`;
    document.body.appendChild(ladderEl);
    const rowH = 22; ladderEl.style.left = (x - 34) + 'px'; ladderEl.style.top = (y - rowH * sc.row - rowH / 2) + 'px';
  }
  function ladderRow(i) { if (!ladderEl) return; ladderEl.querySelectorAll('.lrow').forEach((r, k) => r.classList.toggle('on', k === i)); }
  document.addEventListener('pointerover', (e) => { if (isNumField(e.target)) e.target.classList.add('scrubbable'); }, true);
  /** open the ladder for a drag in progress (middle button, Alt + left, or a still left-button hold of a second) */
  function ladderOpen(sc, x, y) {
    const lad = sc.lad, step = sc.step;
    sc.row = Math.max(0, lad.indexOf(lad.reduce((a, q) => (Math.abs(Math.log10(q / step)) < Math.abs(Math.log10(a / step)) ? q : a), lad[0])));
    sc.ladder = true; sc.step = lad[sc.row]; sc.row0 = sc.row; sc.y0 = y; sc.xp = x; sc.locked = false; ladderShow(sc, x, y);
  }
  document.addEventListener('pointerdown', (e) => {
    const el = e.target; if (!isNumField(el)) return;
    const ladder = e.button === 1 || (e.button === 0 && e.altKey);
    if (!ladder && (e.button !== 0 || document.activeElement === el)) return;   // a focused box: click to place the caret, as usual
    e.preventDefault(); e.stopPropagation();
    const v0 = parseFloat(el.value), dec = ((el.value.split('.')[1] || '').match(/\d*/) || [''])[0].length;
    const whole = el.id === 'dN' || el.id === 'cabCopies';   // counts stay whole numbers
    const step = dec > 0 ? Math.pow(10, -dec) : !whole && Math.abs(v0) < 10 && !el.dataset.deg ? 0.1 : 1;   // small whole numbers (Q 3, 0 dB) still slide finely
    scrub = { lad: ladderFor(el), el, id: el.id, idx: [...document.querySelectorAll('input[type=text]')].indexOf(el), x0: e.clientX, y0: e.clientY, v0, v: v0, dec, step, ladder: false, row: 0, vb: v0, acc: 0, moved: false, committed: false, raf: 0 };
    try { el.setPointerCapture(e.pointerId); } catch (err) { }
    if (ladder) ladderOpen(scrub, e.clientX, e.clientY);
    else { const sc = scrub; sc.hold = setTimeout(() => { if (scrub === sc && !sc.moved) ladderOpen(sc, sc.x0, sc.y0); }, 1000); }   // no middle button: hold still for a second
  }, true);
  document.addEventListener('pointermove', (e) => {
    const sc = scrub; if (!sc) return;
    if (sc.ladder) {
      e.preventDefault();
      if (!sc.locked) {   // picking the step: up / down chooses the row
        const cur = Math.max(0, Math.min(sc.lad.length - 1, sc.row0 + Math.round((e.clientY - sc.y0) / 22)));
        if (cur !== sc.row) { sc.row = cur; sc.step = sc.lad[cur]; ladderRow(cur); }
        if (Math.abs(e.clientX - sc.xp) < 6) return;
        // sideways: the step holds, the ladder goes, and the pointer stays put until the button is released
        sc.locked = true; sc.vb = sc.v; sc.acc = e.clientX - sc.xp;
        if (ladderEl) { ladderEl.remove(); ladderEl = null; }
        try { const r = document.documentElement.requestPointerLock && document.documentElement.requestPointerLock(); if (r && r.catch) r.catch(() => {}); } catch (err) { }
      } else sc.acc += e.movementX || 0;
      const n = Math.round(sc.acc / 8);
      if (n || sc.moved) { sc.moved = true; scrubApply(sc.vb + n * sc.step); }
      return;
    }
    const dx = e.clientX - sc.x0;
    if (!sc.moved && Math.abs(dx) < 4) return;
    if (sc.hold) { clearTimeout(sc.hold); sc.hold = 0; }   // moved before the hold: an ordinary drag
    sc.moved = true; e.preventDefault();
    const k = e.shiftKey ? 0.1 : (e.ctrlKey || e.metaKey) ? 10 : 1;
    const st = sc.step * k; if (k !== (sc.k || 1)) { sc.vb = sc.v; sc.x0 = e.clientX; sc.k = k; }   // changing Shift/Ctrl mid-drag carries on from here
    scrubApply((sc.k ? sc.vb : sc.v0) + Math.round((e.clientX - sc.x0) / 4) * st);
  }, true);
  const scrubEnd = (e) => {
    const sc = scrub; if (!sc) return;
    if (sc.hold) { clearTimeout(sc.hold); sc.hold = 0; }
    if (document.pointerLockElement) try { document.exitPointerLock(); } catch (err) { }
    if (sc.raf) { cancelAnimationFrame(sc.raf); sc.raf = 0; }
    if (sc.moved) {   // the last value always lands
      const str = String(+sc.v.toFixed(Math.min(6, Math.max(sc.dec, decOf(sc.step)))));
      if (sc.fired !== str) { const el = scrubEl(); el.value = str; scrubFire(); }
    }
    if (ladderEl) { ladderEl.remove(); ladderEl = null; }
    scrub = null;
    if (!sc.moved && !sc.ladder && e && e.type === 'pointerup' && document.contains(sc.el)) { sc.el.focus(); sc.el.select(); }   // a click: type
  };
  document.addEventListener('pointerup', scrubEnd, true);
  document.addEventListener('pointercancel', scrubEnd, true);
  document.addEventListener('auxclick', (e) => { if (e.button === 1 && isNumField(e.target)) e.preventDefault(); }, true);   // no middle-click paste / autoscroll

  // ---------------------------------------------------------------- boot
  $('preset').onchange = (e) => {
    if (e.target.value === 'roomsim') { e.target.value = ''; if (DEF && DEF.project) loadDesign(JSON.parse(JSON.stringify(DEF.project))); return; }   // a whole project: cabinets, mic, room, treatments
    if (!e.target.value) return; commit(); design = makePreset(e.target.value); e.target.value = ''; sel = []; refit3d(); fit(); changed(); setPickerText(); renderSnap(); renderViewSide(); renderViewSide(); };
  $('btnUndo').onclick = doUndo; $('btnRedo').onclick = doRedo;
  const saved = LS.get('shl.design');
  try { design = saved ? Object.assign(baseDesign('Untitled'), JSON.parse(saved)) : null; } catch (e) { design = null; }
  if (!design) design = makePreset(DEF ? 'default' : 'th');
  try {   // the other cabinets of the project (the one on screen is shl.design)
    const pj = JSON.parse(LS.get('shl.project') || 'null');
    if (pj && pj.mic && typeof pj.mic === 'object') proj.mic = Object.assign({ auto: true, on: true, floor: true, wall: true, gap: 0, ceil: true, ceilH: 3657.6, sides: true, roomW: 4876.8, z: 0, mat: { floor: 'hardwood', ceil: 'sheetrock', wall: 'sheetrock', sides: 'sheetrock' }, panels: [] }, pj.mic);
    if (pj && Array.isArray(pj.meas)) proj.meas = pj.meas;
    if (pj && Array.isArray(pj.npcs)) proj.npcs = pj.npcs;
    // the project was saved but not the cabinet on screen (a first visit where only the mic or room changed): that cabinet
    // is the shipped project's, so take it from there rather than the single-cabinet default
    if (!saved && pj && Array.isArray(pj.cabs) && pj.cabs[pj.active] === null && DEF && DEF.project && DEF.project.cabs && DEF.project.cabs[pj.active] && (pj.names || [])[pj.active] === DEF.project.cabs[pj.active].name)
      design = Object.assign(baseDesign('Untitled'), JSON.parse(JSON.stringify(DEF.project.cabs[pj.active])));
    if (!saved && !pj && DEF && DEF.project && Array.isArray(DEF.project.cabs) && DEF.project.cabs.length) {   // a first visit: the shipped project (Room sim 6th order)
      const dp = JSON.parse(JSON.stringify(DEF.project));
      proj.cabs = dp.cabs.map((c) => Object.assign(baseDesign('Cabinet'), c)); proj.active = Math.max(0, Math.min(proj.cabs.length - 1, dp.active || 0)); proj.stack = dp.stack !== false;
      if (dp.mic) proj.mic = Object.assign({ auto: true, on: true, floor: true, wall: true, gap: 0, ceil: true, ceilH: 3657.6, sides: true, roomW: 4876.8, z: 0, mat: { floor: 'hardwood', ceil: 'sheetrock', wall: 'sheetrock', sides: 'sheetrock' }, panels: [] }, dp.mic);
      proj.meas = Array.isArray(dp.meas) ? dp.meas : []; proj.npcs = Array.isArray(dp.npcs) ? dp.npcs : []; design = proj.cabs[proj.active];
    }
    if (pj && Array.isArray(pj.cabs) && pj.cabs.length > 1 && pj.cabs[pj.active] === null) { proj.cabs = pj.cabs.map((d, i) => (i === pj.active ? design : Object.assign(baseDesign('Cabinet'), d))); proj.active = pj.active; proj.stack = pj.stack !== false; }
  } catch (e) { /* one cabinet */ }
  if (!proj.cabs.length) proj.cabs = [design];
  if (!SNAPS[design.snap]) design.snap = design.units === 'in' ? 'in01' : 'mm';
  if (design.showLabels == null) design.showLabels = true;
  if (design.autoPaths == null) design.autoPaths = true;
  readColors();
  const mq = window.matchMedia('(prefers-color-scheme: dark)');
  const reTheme = () => { readColors(); draw(); drawChart(); sync3d(true); };
  mq.addEventListener ? mq.addEventListener('change', reTheme) : mq.addListener(reTheme);
  new MutationObserver(reTheme).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  loadUserDrivers().forEach(registerUser);
  $('helpClose').onclick = () => setHelp(false);
  if (!LS.get('shl.helpSeen')) setTimeout(() => setHelp(true), 300);   // first visit: show how it works
  Object.values(design.custom || {}).forEach((d) => { if (d && /^user:/.test(d.k || '') && !LIBMAP.has(d.k)) registerUser({ ...d }); });
  $('drvImport').onclick = openImport;
  renderTools(); renderTabs(); setTool('select'); setPickerText(); renderSnap(); renderViewSide();
  defLayout = $('board').clientWidth >= 700 ? 'split' : '2d';
  { const hr = $('helpRhino'); if (hr && !RH_OK) hr.style.display = 'none'; }
  renderCtl(); renderOsbar(); initVps(); applyLayout(); showPrompt();
  if (RH()) echo('Rhino-style controls are on. Type a command (M, Co, Ro, Mi, L, ZS, ZE ...) and press Enter.');
  new ResizeObserver(resize).observe($('vp2d'));
  new ResizeObserver(() => { const cr = chartCv.getBoundingClientRect(); chartCv.width = Math.round(cr.width * view.dpr); chartCv.height = Math.round(cr.height * view.dpr); drawChart(); }).observe(chartCv);
  gpuInit();
  regenAutoPaths();   // a design saved or shipped without its paths (the default project) gets them before the first solve
  analyse(); resize(); renderCabTabs(); npcKick();
  window.SHL = { stack: () => stackSeries(), get T() { return T; }, headMag, headDif,
    /** test internals (test/room_checks.js) */
    _t: { micP, micImgs, gpuRoom, ptKey, posKey, sKey, alphaOf, zOf, surfTabs, RNB, RNP, Z_TAB, scatOf, TEST, NZ, noiseBuffer, noiseCurve, noiseChoices, liveIR, liveSeries, auralTarget, auralBuffer, auralSpectra, auralIRs, cabSetup, fftIn, earQuant, earDir, earUp, pinna, pinnaDb, PINNA, dirOf, boxR, sphMu, pxoLadder, pxoFitLadder, pxoZobel, pxoTrap, pxoComp, get curP() { return curP; }, solveCab, personA, surfAlpha, micAim, maxOrder, HC, FREQS, get room() { return room; } },quantizeBuild, quantizeIn, get design() { return design; }, get A() { return A; }, get R() { return R; }, get proj() { return proj; }, get room() { return room; }, roomUpdate, switchCab, addCab, cabGeo, micZAbs, subCab, bounceHits, chain, micPts, volOn, respOf, changed,
    /** test: one frequency at some of the volume's points, from the GPU's cache and from the CPU */
    micTest: (f, idxs) => { const Pp = HC.prepare(A.net), s = HC.solveAt(Pp, f), pts = micPts(); return idxs.map((i) => { const pt = pts[i], g = micP(s, curGeo, f, pt), keep = UI.gpu; UI.gpu = false; const c = micP(s, curGeo, f, pt); UI.gpu = keep; return { i, gpu: g, cpu: c }; }); }, w2s, s2w, hit: (x, y) => hit(...s2w(x, y)), moveDriverTo, driverHits, get drag() { return drag; },
    makePreset,   // the built-in designs, for other local tools (the 3D Modeler lists and opens them)
    UI, runCmd, setControls, setLayout, get sel() { return sel; }, set sel(v) { sel = v; refreshSide(); draw(); }, get cmd() { return cmd; }, get view3d() { return VPS.map((v) => ({ id: v.id, v3: v.v3 })); } };
})();

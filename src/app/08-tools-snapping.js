// src/app/08-tools-snapping.js: Tool and interaction state (tool, sel, hover, drag, draft), the help panel, snapping,
// hit testing, path centring.
// One of the app's parts: build.js joins src/app/*.js in order inside one function, so they share one scope.

// ---------------------------------------------------------------- tools / interaction state
const TOOLS = [
  {
    id: 'select',
    key: 'V',
    name: 'Select & move',
    icon: '<path d="M5 3l12 8-5 1 3 6-2 1-3-6-4 4z" fill="currentColor"/>',
  },
  {
    id: 'panel',
    key: 'P',
    name: 'Panel (3/4" board)',
    icon: '<rect x="3" y="9" width="18" height="6" rx="1" fill="none" stroke="currentColor" stroke-width="2"/>',
  },
  {
    id: 'fabric',
    key: 'T',
    name: 'Acoustically transparent wall: a speaker grille or fabric face that sound passes through (line it with the Fiberglass tool)',
    icon: '<rect x="3" y="9" width="18" height="6" rx="1" fill="none" stroke="currentColor" stroke-width="1.6" stroke-dasharray="2.5 2"/><path d="M6 12h2M11 12h2M16 12h2" stroke="currentColor" stroke-width="1.4"/>',
  },
  {
    id: 'arc',
    key: 'C',
    name: 'Curved board (bent ply)',
    icon: '<path d="M4 19 C5 9, 11 5, 20 5" fill="none" stroke="currentColor" stroke-width="3"/>',
  },
  {
    id: 'box',
    key: 'R',
    name: 'Box shell',
    icon: '<rect x="4" y="4" width="16" height="16" fill="none" stroke="currentColor" stroke-width="3"/>',
  },
  {
    id: 'path',
    key: 'A',
    name: 'Air path',
    icon: '<path d="M4 18 C4 6, 12 6, 12 12 S 20 18, 20 6" fill="none" stroke="currentColor" stroke-width="2" stroke-dasharray="3 2"/><path d="M17 7l3-2 1 4" fill="none" stroke="currentColor" stroke-width="2"/>',
  },
  {
    id: 'driver',
    key: 'D',
    name: 'Driver',
    icon: '<path d="M4 6h3l6 4v4l-6 4H4z M13 10h4v4h-4z" fill="none" stroke="currentColor" stroke-width="2"/>',
  },
  {
    id: 'fiber',
    key: 'G',
    name: 'Fiberglass: click inside a chamber to fill it, or on a board face to line it',
    icon: '<path d="M3 8c2-3 4 3 6 0s4 3 6 0 4 3 6 0M3 14c2-3 4 3 6 0s4 3 6 0 4 3 6 0" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>',
  },
];
let tool = 'select',
  sel = [],
  hover = null,
  drag = null,
  draft = null,
  mouse = { x: 0, y: 0, wx: 0, wy: 0 },
  snapInfo = null,
  align = 'center',
  spaceDown = false;
const HINTS = {
  select:
    'Drag a board end and the ends joined to it follow (Shift: that end only) · middle = move · between = slide sideways · right-click a corner (joint) or a driver (mounting) · Shift-drag box-selects · Del deletes',
  panel:
    'Click-drag (or click, click) to draw a board · snaps to corners, faces and grid · X switches which face you draw · Shift frees the angle',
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
const TOOLCMD = {
  panel: 'Line',
  arc: 'Arc',
  box: 'Rectangle',
  path: 'AirPath',
  driver: 'Driver',
  boundary: 'Divider',
};
const CMDTOOL = { Line: 'panel', Polyline: 'panel', Rectangle: 'box' };
function pickTool(id) {
  if (!RH()) {
    setTool(id);
    return;
  }
  if (id === 'select') {
    cmdCancel(true);
    setTool('select');
  } else runCmd(TOOLCMD[id]);
}
function markTool() {
  const on = (cmd && CMDTOOL[cmd.name]) || tool;
  document.querySelectorAll('#tools [data-tool]').forEach((b) => b.classList.toggle('on', b.dataset.tool === on));
}
function setTool(t) {
  tool = t;
  draft = null;
  renderTools();
  $('hint').textContent = hintOf(t);
  draw();
}
function renderTools() {
  const el = $('tools');
  el.innerHTML =
    TOOLS.map(
      (t) =>
        `<button class="${tool === t.id ? 'on' : ''}" data-tool="${t.id}" title="${t.name} (${RH() ? TOOLCMD[t.id] || 'Esc' : t.key})" aria-label="${t.name}"><svg viewBox="0 0 24 24">${t.icon}</svg></button>`,
    ).join('') +
    '<hr><button data-act="fit" title="Zoom to fit (0)" aria-label="Zoom to fit"><svg viewBox="0 0 24 24"><path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5" fill="none" stroke="currentColor" stroke-width="2"/></svg></button>' +
    `<button data-act="autopath" class="${design && design.autoPaths ? 'on' : ''}" title="Find air paths automatically (${design && design.autoPaths ? 'on' : 'off'})" aria-label="Automatic air paths"><svg viewBox="0 0 24 24"><path d="M4 19c3-9 6-12 16-14" fill="none" stroke="currentColor" stroke-width="2" stroke-dasharray="3 2"/><path d="M15 15l2 2 4-5" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="4" cy="19" r="2" fill="currentColor"/></svg></button>` +
    '<button data-act="center" title="Centre all paths in their channels" aria-label="Centre paths"><svg viewBox="0 0 24 24"><path d="M3 5h18M3 19h18M6 12h12" stroke="currentColor" stroke-width="2"/></svg></button>' +
    `<button data-act="v3d" class="${layoutNow() !== '2d' ? 'on' : ''}" title="3-D view beside the drawing" aria-label="3-D view" aria-pressed="${layoutNow() !== '2d'}"><svg viewBox="0 0 24 24"><path d="M12 3l8 4.5v9L12 21l-8-4.5v-9z M4 7.5l8 4.5 8-4.5 M12 12v9" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></svg></button>` +
    `<button data-act="help" class="helpbtn ${helpOpen ? 'on' : ''}" title="How to use it (?)" aria-label="Help" aria-expanded="${helpOpen}"><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9.5" fill="none" stroke="currentColor" stroke-width="2"/><path d="M9.2 9.3a2.9 2.9 0 1 1 4.3 2.5c-.9.5-1.5 1.1-1.5 2.2" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><circle cx="12" cy="17.3" r="1.3" fill="currentColor"/></svg></button>`;
  el.querySelectorAll('[data-tool]').forEach((b) => (b.onclick = () => pickTool(b.dataset.tool)));
  el.querySelector('[data-act=v3d]').onclick = () => setLayout(layoutNow() === '2d' ? 'split' : '2d');
  markTool();
  el.querySelector('[data-act=fit]').onclick = () => {
    fit();
    draw();
  };
  el.querySelector('[data-act=autopath]').onclick = () => {
    commit();
    design.autoPaths = !design.autoPaths;
    design.autoMute = [];
    renderTools();
    changed();
    flash(
      design.autoPaths
        ? 'Air paths are found automatically from the boards.'
        : 'Automatic air paths off — draw paths with the path tool (A).',
    );
  };
  el.querySelector('[data-act=center]').onclick = () => {
    commit();
    design.paths.forEach(centerPath);
    changed();
  };
  el.querySelector('[data-act=help]').onclick = () => setHelp(!helpOpen);
}
// ---- help panel (slides out over the left of the drawing)
let helpOpen = false;
function setHelp(on) {
  helpOpen = !!on;
  $('helpPanel').hidden = !helpOpen;
  LS.set('shl.helpSeen', '1');
  const b = document.querySelector('#tools [data-act=help]');
  if (b) {
    b.classList.toggle('on', helpOpen);
    b.setAttribute('aria-expanded', String(helpOpen));
  }
  if (helpOpen) $('helpPanel').querySelector('.helpbody').scrollTop = 0;
}

// ---------------------------------------------------------------- snapping
function quadsOf(exclude) {
  return design.panels.filter((p) => !exclude || !exclude.has(p.id)).map((p) => ({ p, q: HG.panelQuad(p, design.t) }));
}
function nearestOnSeg(px, py, a, b) {
  const ex = b.x - a.x,
    ey = b.y - a.y,
    L2 = ex * ex + ey * ey;
  let u = L2 ? ((px - a.x) * ex + (py - a.y) * ey) / L2 : 0;
  u = clamp(u, 0, 1);
  return { x: a.x + ex * u, y: a.y + ey * u, u };
}
function lineIntersect(p, d, a, b) {
  // line p + t d with segment a-b
  const ex = b.x - a.x,
    ey = b.y - a.y,
    den = d.x * ey - d.y * ex;
  if (Math.abs(den) < 1e-9) return null;
  const wx = a.x - p.x,
    wy = a.y - p.y,
    u = (wx * d.y - wy * d.x) / den;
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
    const dx = wx - o.from.x,
      dy = wy - o.from.y;
    if (rh.ang != null) {
      const ux = Math.cos(rh.ang) * MX(),
        uy = Math.sin(rh.ang),
        sg = Math.sign(dx * ux + dy * uy) || 1;
      axis = { x: ux * sg, y: uy * sg };
    } else if (UI.ortho !== mods.shift)
      axis = Math.abs(dx) >= Math.abs(dy) ? { x: Math.sign(dx) || 1, y: 0 } : { x: 0, y: Math.sign(dy) || 1 };
    else if (!mods.alt) axis = squareLock(dx, dy); // Ortho off: still lock when within 2 degrees of square (Alt frees it)
  }
  if (axis) {
    const L = (wx - o.from.x) * axis.x + (wy - o.from.y) * axis.y;
    wx = o.from.x + axis.x * L;
    wy = o.from.y + axis.y * L;
  } // object snaps are looked for along the locked line
  let s = snap0(wx, wy, o, UI.gsnap ? gridStep() : 0.01, axis);
  if (o.from && rh.ang != null) {
    const L = (s.x - o.from.x) * axis.x + (s.y - o.from.y) * axis.y;
    s = { x: o.from.x + axis.x * L, y: o.from.y + axis.y * L, kind: s.kind };
  }
  if (o.from && rh.dist != null) {
    let dx = s.x - o.from.x,
      dy = s.y - o.from.y,
      L = hyp(dx, dy);
    if (L < 1e-6) {
      dx = wx - o.from.x;
      dy = wy - o.from.y;
      L = hyp(dx, dy) || 1;
    }
    s = { x: o.from.x + (dx / L) * rh.dist, y: o.from.y + (dy / L) * rh.dist, kind: 'dist' };
  }
  return s;
}
/** A direction within 2 degrees of horizontal or vertical (so 88 to 92 degrees, or -2 to 2) snaps to exactly square:
 *  returns that unit direction, or null. Holding the key that frees the angle (Shift while drawing, Alt on an end) skips it. */
function squareLock(dx, dy) {
  if (!dx && !dy) return null;
  const ang = Math.atan2(dy, dx),
    q = Math.round(ang / (Math.PI / 2)) * (Math.PI / 2);
  return Math.abs(ang - q) <= (2 * Math.PI) / 180 ? { x: Math.round(Math.cos(q)), y: Math.round(Math.sin(q)) } : null;
}
function snap0(wx, wy, opt, g, axis) {
  const tol = 11 / view.k;
  const quads = quadsOf(opt.exclude);
  let best = null;
  const consider = (x, y, kind, pri) => {
    const d = hyp(x - wx, y - wy);
    if (d < tol && (!best || pri < best.pri || (pri === best.pri && d < best.d))) best = { x, y, kind, pri, d };
  };
  if (!opt.noObjects) {
    for (const { p, q } of quads) {
      for (const c of q) consider(c.x, c.y, 'corner', 0);
      consider(p.x1, p.y1, 'end', 0);
      consider(p.x2, p.y2, 'end', 0);
      consider((p.x1 + p.x2) / 2, (p.y1 + p.y2) / 2, 'mid', 1);
    }
    for (const b of design.boundaries) {
      consider(b.x1, b.y1, 'end', 0);
      consider(b.x2, b.y2, 'end', 0);
    }
  }
  if (best) return best;
  // orthogonal lock from an anchor
  let ortho = axis;
  if (!ortho && opt.from && !opt.free) {
    // a narrow magnetic band, not a wide cone: the cursor has to sit within ~5 screen px of the straight (0/45/90 deg)
    // line AND within 2.5 deg of it, so a long board leaves the lock with a small sideways nudge (Alt turns it off)
    const dx = wx - opt.from.x,
      dy = wy - opt.from.y,
      ang = Math.atan2(dy, dx),
      st = Math.PI / 4;
    const a2 = Math.round(ang / st) * st,
      ux = Math.cos(a2),
      uy = Math.sin(a2);
    const off = Math.abs(dx * uy - dy * ux) * view.k;
    const sq = squareLock(dx, dy); // within 2 degrees of square (88 to 92 degrees): always lock to it
    if (sq) ortho = sq;
    else if (off < 5 && Math.abs(ang - a2) < (2.5 * Math.PI) / 180) ortho = { x: ux, y: uy };
  }
  if (!opt.noObjects) {
    for (const { q } of quads)
      for (const [a, b] of HG.quadEdges(q)) {
        if (ortho) {
          const ip = lineIntersect(opt.from, ortho, a, b);
          if (ip) consider(ip.x, ip.y, 'face', 2);
        }
        if (!axis) {
          const n = nearestOnSeg(wx, wy, a, b);
          consider(n.x, n.y, 'face', 3);
        } // a hard lock only takes faces where they cross the locked line
      }
  }
  if (best) return best;
  if (ortho) {
    const dx = wx - opt.from.x,
      dy = wy - opt.from.y;
    let L = dx * ortho.x + dy * ortho.y;
    L = Math.round(L / g) * g;
    return { x: opt.from.x + ortho.x * L, y: opt.from.y + ortho.y * L, kind: 'ortho' };
  }
  if (opt.from && !opt.noRound) {
    const dx = wx - opt.from.x,
      dy = wy - opt.from.y,
      L0 = hyp(dx, dy) || 1,
      L = Math.max(g, Math.round(L0 / g) * g);
    return { x: opt.from.x + (dx / L0) * L, y: opt.from.y + (dy / L0) * L, kind: 'length' };
  }
  return { x: Math.round(wx / g) * g, y: Math.round(wy / g) * g, kind: 'grid' };
}

// ---------------------------------------------------------------- hit testing
function hit(wx, wy) {
  const tol = 8 / view.k;
  // handles of selected things first
  for (const s of sel) {
    if (s.t === 'arc') {
      const g = (design.arcs || []).find((q) => q.id === s.id);
      if (g) {
        const mm = arcMid(g);
        for (const [k, v] of [
          ['a', g.a],
          ['b', g.b],
          ['m', mm],
        ])
          if (hyp(v.x - wx, v.y - wy) < tol * 1.3) return { t: 'arcpt', id: g.id, k };
      }
    }
    if (s.t === 'panel') {
      const p = design.panels.find((q) => q.id === s.id);
      if (!p) continue;
      if (hyp(p.x1 - wx, p.y1 - wy) < tol) return { t: 'pend', id: p.id, end: 1 };
      if (hyp(p.x2 - wx, p.y2 - wy) < tol) return { t: 'pend', id: p.id, end: 2 };
    }
    if (s.t === 'boundary') {
      const p = design.boundaries.find((q) => q.id === s.id);
      if (!p) continue;
      if (hyp(p.x1 - wx, p.y1 - wy) < tol) return { t: 'bend', id: p.id, end: 1 };
      if (hyp(p.x2 - wx, p.y2 - wy) < tol) return { t: 'bend', id: p.id, end: 2 };
    }
  }
  for (const p of design.paths)
    for (let i = 0; i < p.pts.length; i++)
      if (hyp(p.pts[i].x - wx, p.pts[i].y - wy) < tol) return { t: 'vert', id: p.id, i };
  {
    // board / divider ends anywhere near the pointer (nearest wins, so the right end of a corner gets picked)
    let best = null;
    for (const g of design.arcs || [])
      for (const k of ['a', 'b']) {
        const d = hyp(g[k].x - wx, g[k].y - wy);
        if (d < tol && (!best || d < best.d)) best = { t: 'arcpt', id: g.id, k, d };
      }
    for (const [t, list] of [
      ['pend', design.panels.filter((q) => !q.arc)],
      ['bend', design.boundaries],
    ])
      for (const p of list)
        for (const end of [1, 2]) {
          const d = hyp((end === 1 ? p.x1 : p.x2) - wx, (end === 1 ? p.y1 : p.y2) - wy);
          if (d < tol && (!best || d < best.d)) best = { t, id: p.id, end, zone: 'end', d };
        }
    if (best) {
      delete best.d;
      return best;
    }
  }
  // the wood itself always grabs the board (so a baffle can be moved even where its woofer is drawn);
  // a driver is grabbed by its cone, basket or magnet, off the board
  const onWood = design.panels.some((p) =>
    HG.pointInQuad(HG.panelQuad({ ...p, t: (p.t || design.t) + 2 / view.k }, design.t), wx, wy),
  );
  if (!onWood)
    for (const d of design.drivers) {
      if (hyp(d.x - wx, d.y - wy) < Math.max(tol * 2, 30)) return { t: 'driver', id: d.id };
      // anywhere on the drawn driver body (cone, basket, magnet) grabs it too
      const loc = driverLocal(d);
      if (
        loc.outline
          ? inPoly(driverWorld(d, loc.outline), wx, wy)
          : [loc.flange, loc.basket, loc.magnet, loc.cone].some((a) => HG.pointInQuad(driverWorld(d, a), wx, wy))
      )
        return { t: 'driver', id: d.id };
    }
  for (const p of design.paths)
    for (let i = 1; i < p.pts.length; i++) {
      const n = nearestOnSeg(wx, wy, p.pts[i - 1], p.pts[i]);
      if (hyp(n.x - wx, n.y - wy) < tol * 0.8) return { t: 'path', id: p.id, seg: i };
    }
  for (const b of design.boundaries) {
    const n = nearestOnSeg(wx, wy, { x: b.x1, y: b.y1 }, { x: b.x2, y: b.y2 });
    if (hyp(n.x - wx, n.y - wy) < tol) return { t: 'boundary', id: b.id };
  }
  for (let i = design.panels.length - 1; i >= 0; i--) {
    const p = design.panels[i];
    const q = HG.panelQuad({ ...p, t: (p.t || design.t) + 6 / view.k }, design.t);
    if (!HG.pointInQuad(q, wx, wy)) continue;
    if (p.arc) return { t: 'arc', id: p.arc };
    // zones along the board: ends (free end move), centre 35–65 % (free move), the rest (slide perpendicular)
    const L = hyp(p.x2 - p.x1, p.y2 - p.y1) || 1,
      u = ((wx - p.x1) * (p.x2 - p.x1) + (wy - p.y1) * (p.y2 - p.y1)) / (L * L);
    const Lpx = L * view.k,
      endPx = Math.min(Lpx * 0.15, 40);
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
  const walls = [];
  quads.forEach((q) => walls.push(...HG.quadEdges(q)));
  for (let it = 0; it < 3; it++) {
    for (let i = 0; i < p.pts.length; i++) {
      const a = p.pts[Math.max(0, i - 1)],
        b = p.pts[i],
        c = p.pts[Math.min(p.pts.length - 1, i + 1)];
      let tx, ty;
      if (i === 0) {
        tx = c.x - b.x;
        ty = c.y - b.y;
      } else if (i === p.pts.length - 1) {
        tx = b.x - a.x;
        ty = b.y - a.y;
      } else {
        const l1 = hyp(b.x - a.x, b.y - a.y) || 1,
          l2 = hyp(c.x - b.x, c.y - b.y) || 1;
        tx = (b.x - a.x) / l1 + (c.x - b.x) / l2;
        ty = (b.y - a.y) / l1 + (c.y - b.y) / l2;
      }
      const tl = hyp(tx, ty) || 1;
      tx /= tl;
      ty /= tl;
      const nx = -ty,
        ny = tx;
      if (quads.some((q) => HG.pointInQuad(q, b.x, b.y))) continue;
      const dl = HG.castRay(walls, b.x, b.y, nx, ny),
        dr = HG.castRay(walls, b.x, b.y, -nx, -ny);
      if (isFinite(dl) && isFinite(dr) && dl < 4000 && dr < 4000) {
        const sh = (dl - dr) / 2;
        b.x += nx * sh;
        b.y += ny * sh;
        b.x = Math.round(b.x * 10) / 10;
        b.y = Math.round(b.y * 10) / 10;
      }
    }
  }
}

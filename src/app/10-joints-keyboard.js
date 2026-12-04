// src/app/10-joints-keyboard.js: Right-click menus (driver, corner joint), corner joints, the perpendicular slide
// that keeps joints connected, keyboard shortcuts, cursors.
// One of the app's parts: build.js joins src/app/*.js in order inside one function, so they share one scope.

// ---------------------------------------------------------------- joint menu (right-click a corner)
let ctxEl = null;
function closeCtx() {
  if (ctxEl) {
    ctxEl.remove();
    ctxEl = null;
  }
}
function setMount(d, style) {
  commit();
  const prev = d.mountStyle;
  d.mountStyle = style === 'rear' || style === 'flush' ? style : undefined;
  const hb = driverHits(d);
  if (hb) {
    d.mountStyle = prev;
    undo.pop();
    flash(`That way it would cut into ${hitName(hb)}, so it was left as it was.`);
    refreshSide();
    draw();
    return;
  }
  changed();
}
/** Right-click an air path: show its throat (the end it starts from) and mouth sizes, drawn across each opening */
function openPathMenu(p, sx, sy) {
  closeCtx();
  const se = p.showEnds || {},
    opts = [
      ['throat', 'Throat size', !!se.throat],
      ['mouth', 'Mouth size', !!se.mouth],
    ];
  ctxEl = document.createElement('div');
  ctxEl.className = 'ctxmenu';
  ctxEl.setAttribute('role', 'menu');
  ctxEl.innerHTML =
    `<div class="ctxhead">Path ${esc(p.name || '')}</div>` +
    opts
      .map(
        ([v, t, on]) =>
          `<button role="menuitemcheckbox" aria-checked="${on}" data-v="${v}">${on ? '☑' : '☐'} ${esc(t)}</button>`,
      )
      .join('');
  $('vp2d').appendChild(ctxEl);
  const bw = $('vp2d').clientWidth,
    bh = $('vp2d').clientHeight;
  ctxEl.style.left = Math.min(sx + 6, bw - ctxEl.offsetWidth - 8) + 'px';
  ctxEl.style.top = Math.min(sy + 6, bh - ctxEl.offsetHeight - 8) + 'px';
  ctxEl.querySelectorAll('button').forEach(
    (b) =>
      (b.onclick = () => {
        closeCtx();
        p.showEnds = { ...(p.showEnds || {}), [b.dataset.v]: !(p.showEnds || {})[b.dataset.v] };
        LS.set('shl.design', JSON.stringify(design));
        saveProject();
        draw();
      }),
  );
}
function openDriverMenu(d, sx, sy) {
  closeCtx();
  const spec = specOf(d.key) || {},
    m = d.mountStyle || 'front';
  const opts = [
    ['front', 'Front mount · flange on the face the cone fires from', m === 'front'],
    ['flush', 'Flush mount · flange set into the baffle, level with its face', m === 'flush'],
    ['rear', 'Rear mount · fitted from inside, fires through the cutout', m === 'rear'],
    ['flip', 'Basket to the other side of the board (F)', false],
  ];
  ctxEl = document.createElement('div');
  ctxEl.className = 'ctxmenu';
  ctxEl.setAttribute('role', 'menu');
  ctxEl.innerHTML =
    `<div class="ctxhead">Driver · ${esc(spec.m || 'driver')}</div>` +
    opts
      .map(
        ([v, t, on]) =>
          `<button role="menuitemradio" aria-checked="${on}" data-v="${v}">${v === 'flip' ? '⇅ ' : on ? '● ' : '○ '}${esc(t)}</button>`,
      )
      .join('');
  $('vp2d').appendChild(ctxEl);
  const bw = $('vp2d').clientWidth,
    bh = $('vp2d').clientHeight;
  ctxEl.style.left = Math.min(sx + 6, bw - ctxEl.offsetWidth - 8) + 'px';
  ctxEl.style.top = Math.min(sy + 6, bh - ctxEl.offsetHeight - 8) + 'px';
  ctxEl.querySelectorAll('button').forEach(
    (b) =>
      (b.onclick = () => {
        closeCtx();
        if (b.dataset.v === 'flip') {
          commit();
          d.nx = -d.nx;
          d.ny = -d.ny;
          if (d.mount) d.mount.side = -d.mount.side;
          const hb = driverHits(d);
          if (hb) {
            undo.pop();
            d.nx = -d.nx;
            d.ny = -d.ny;
            if (d.mount) d.mount.side = -d.mount.side;
            flash(`Flipped, it would cut into ${hitName(hb)}, so it was left as it was.`);
            draw();
            return;
          }
          changed();
          return;
        }
        setMount(d, b.dataset.v);
      }),
  );
}
/** the corner of a board that faces the air (no other board covers or touches it) under screen point (sx, sy), for bevelling it: {p, end, side,
 *  x, y, cut, i, handle: 'size' | 'angle', F: its frame} or null */
function boardCornerAt(sx, sy) {
  let best = null;
  for (const p of design.panels) {
    if (p.arc) continue;
    const q = HG.panelQuad(p, design.t);
    for (const [i, end, side] of [
      [0, 1, 1],
      [3, 1, -1],
      [1, 2, 1],
      [2, 2, -1],
    ]) {
      // within the blue ring round the board's end point (where its centre-line ends) the end is for dragging the board's
      // length, over the bevel's cut and dots, even when bevels have cut that end to a point
      {
        const [ex, ey] = w2s(end === 1 ? p.x1 : p.x2, end === 1 ? p.y1 : p.y2);
        if (hyp(ex - sx, ey - sy) < END_R) continue;
      }
      // a bevelled corner is found along its cut, a square one at its point (within a quarter of the board's thickness)
      const cut = HG.cornerCut(p, design.t, i, q);
      let d;
      if (cut) {
        d = Infinity;
        const sp = cut.map((v) => w2s(v.x, v.y));
        for (let k = 0; k < sp.length - 1; k++) {
          const n = nearestOnSeg(sx, sy, { x: sp[k][0], y: sp[k][1] }, { x: sp[k + 1][0], y: sp[k + 1][1] });
          d = Math.min(d, hyp(n.x - sx, n.y - sy));
        }
      } else {
        const [x, y] = w2s(q[i].x, q[i].y);
        d = hyp(x - sx, y - sy);
      }
      if (d > Math.max(6, 0.25 * (p.t || design.t) * view.k) || (best && d >= best.d)) continue;
      // an end cut to fit a joint can't be bevelled (it would notch the joint), but for a mitre's outer corner, which
      // is bevelled as one corner across both boards
      const F = HG.cornerFrame(p, design.t, i, q);
      if (F.blocked) continue;
      // a corner another board covers or touches (where a joint closes it) can't be bevelled; one facing the air can,
      // even at a joined end (the shelf's lower corner under a baffle standing on it, at a port's mouth)
      const c0 = q[i];
      if (
        !F.mitre &&
        design.panels.some((o) => {
          if (o === p || o.arc) return false;
          const oq = HG.panelOutline(o, design.t);
          return (
            HG.pointInQuad(oq, c0.x, c0.y) ||
            HG.quadEdges(oq).some(([a, b]) => {
              const n = nearestOnSeg(c0.x, c0.y, a, b);
              return hyp(n.x - c0.x, n.y - c0.y) < 1;
            })
          );
        })
      )
        continue;
      // which handle: the cut's end on the long face sets the angle; the corner, the cut or its end on the board's end
      // set the size (a mitre's corner has only its size)
      let handle = 'size';
      if (cut && !F.mitre) {
        const [bx, by] = w2s(F.c.x + F.ex[0] * F.b, F.c.y + F.ex[1] * F.b);
        if (hyp(bx - sx, by - sy) <= Math.max(6, 0.25 * (p.t || design.t) * view.k)) handle = 'angle';
      }
      best = { p, end, side, d, x: q[i].x, y: q[i].y, cut, i, handle, F };
    }
  }
  return best;
}
/** The other board at a mitre's outer corner (corner i of board p): {p, i, key} or null */
function mitrePartner(p, i) {
  const c = HG.panelQuad(p, design.t)[i];
  for (const o of design.panels) {
    if (o === p || o.arc) continue;
    const oq = HG.panelQuad(o, design.t);
    for (let j = 0; j < 4; j++)
      if (hyp(oq[j].x - c.x, oq[j].y - c.y) < 0.6) {
        const F = HG.cornerFrame(o, design.t, j, oq);
        if (F.mitre) return { p: o, i: j, key: F.key };
      }
  }
  return null;
}
/** set a mitre's outer-corner bevel on both its boards (b null: none) */
function setMitreBev(p, key, i, b) {
  for (const [bp, k] of [[p, key], ...((m) => (m ? [[m.p, m.key]] : []))(mitrePartner(p, i))]) {
    bp.bev = { ...(bp.bev || {}) };
    if (b) bp.bev[k] = { ...b };
    else delete bp.bev[k];
    if (!Object.keys(bp.bev).length) delete bp.bev;
  }
}
/** Right-click menu for the corner (or driver) at the pointer. Returns false when there is neither; quiet = say nothing then. */
function openJointMenu(sx, sy, quiet) {
  closeCtx();
  {
    const [wx, wy] = s2w(sx, sy),
      h = hit(wx, wy);
    if (h && h.t === 'driver') {
      const d = design.drivers.find((q) => q.id === h.id);
      if (d) {
        sel = [{ t: 'driver', id: d.id }];
        refreshSide();
        openDriverMenu(d, sx, sy);
        return true;
      }
    }
    if (h && h.t === 'path') {
      const p = design.paths.find((q) => q.id === h.id);
      if (p) {
        openPathMenu(p, sx, sy);
        return true;
      }
    }
  }
  const joints = (A && A.joints) || [];
  let best = null;
  const [wx0, wy0] = s2w(sx, sy);
  for (const j of joints) {
    const [x, y] = w2s(j.x, j.y),
      d = hyp(x - sx, y - sy),
      dw = hyp(j.x - wx0, j.y - wy0);
    if ((d < 22 || dw < 1.5 * design.t) && (!best || d < best.d)) best = { j, d };
  }
  if (!best) {
    if (!quiet) flash('Right-click on a corner where two boards meet to choose how they join.');
    return false;
  }
  const j = best.j,
    names = partNames();
  const na = names.get(j.a.id) || 'Board',
    nb = names.get(j.b.id) || 'Board';
  const autoWho = j.tee ? nb : j.type === 'auto' ? names.get(+j.resolved.split(':')[1]) : null;
  let autoTxt = autoWho;
  if (!autoTxt) {
    // what auto would pick, for the label
    const tmp = { ...design, joints: { ...(design.joints || {}) } };
    delete tmp.joints[j.key];
    const r = HG.computeJoints(tmp).find((q) => q.key === j.key);
    HG.computeJoints(design);
    autoTxt = r ? names.get(+r.resolved.split(':')[1]) : '?';
  }
  const opts = j.tee
    ? [
        ['auto', `Auto · end cut flush to ${nb}`],
        ['square', 'Square end'],
      ]
    : [
        ['auto', `Auto · ${autoTxt} runs through`],
        ['through:' + j.a.id, `${na} runs through, ${nb} butts`],
        ['through:' + j.b.id, `${nb} runs through, ${na} butts`],
        ['butt:' + j.a.id, `${nb} butts onto ${na} (${na} keeps a square end)`],
        ['butt:' + j.b.id, `${na} butts onto ${nb} (${nb} keeps a square end)`],
        ['miter', 'Miter (both cut on the bisector)'],
        ['square', 'Square ends (boards overlap)'],
      ];
  ctxEl = document.createElement('div');
  ctxEl.className = 'ctxmenu';
  ctxEl.setAttribute('role', 'menu');
  ctxEl.innerHTML =
    `<div class="ctxhead">Joint · ${esc(na)} + ${esc(nb)}</div>` +
    opts
      .map(
        ([v, t]) =>
          `<button role="menuitemradio" aria-checked="${j.type === v}" data-v="${esc(v)}">${j.type === v ? '● ' : '○ '}${esc(t)}</button>`,
      )
      .join('');
  $('vp2d').appendChild(ctxEl);
  const bw = $('vp2d').clientWidth,
    bh = $('vp2d').clientHeight;
  ctxEl.style.left = Math.min(sx + 6, bw - ctxEl.offsetWidth - 8) + 'px';
  ctxEl.style.top = Math.min(sy + 6, bh - ctxEl.offsetHeight - 8) + 'px';
  ctxEl.querySelectorAll('button').forEach(
    (b) =>
      (b.onclick = () => {
        commit();
        design.joints = design.joints || {};
        if (b.dataset.v === 'auto') delete design.joints[j.key];
        else design.joints[j.key] = b.dataset.v;
        closeCtx();
        changed();
      }),
  );
  jointHi = j;
  draw();
  return true;
}
let jointHi = null;
window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') closeCtx();
});
document.addEventListener('pointerdown', (e) => {
  if (ctxEl && !ctxEl.contains(e.target) && e.target !== cv) {
    closeCtx();
    draw();
  }
});

// ---------------------------------------------------------------- corner joints
/** Other board / divider ends that meet this end at a corner (centre-line ends within about half a board
 *  thickness: covers ends snapped to the same point, to a board's corner, or the box tool's lapped corners). */
function jointEnds(kind, id, end) {
  const arr = kind === 'pend' ? design.panels : design.boundaries,
    p = arr.find((q) => q.id === id);
  if (!p) return [];
  const ex = end === 1 ? p.x1 : p.x2,
    ey = end === 1 ? p.y1 : p.y2;
  const tol = 0.75 * design.t + 4 / view.k;
  const out = [];
  for (const [k, list] of [
    ['pend', design.panels],
    ['bend', design.boundaries],
  ]) {
    for (const q of list) {
      if (k === kind && q.id === id) continue;
      for (const e2 of [1, 2]) {
        const x = e2 === 1 ? q.x1 : q.x2,
          y = e2 === 1 ? q.y1 : q.y2;
        if (hyp(x - ex, y - ey) <= tol) out.push({ kind: k, id: q.id, end: e2, x, y });
      }
    }
  }
  return out;
}

// ---------------------------------------------------------------- perpendicular slide (keeps joints connected)
function startPerp(id, wx, wy) {
  const P = design.panels.find((q) => q.id === id);
  const L = hyp(P.x2 - P.x1, P.y2 - P.y1) || 1,
    ux = (P.x2 - P.x1) / L,
    uy = (P.y2 - P.y1) / L,
    nx = -uy,
    ny = ux;
  const tP = P.t || design.t,
    tol = 2 + 4 / view.k;
  const orig = JSON.parse(JSON.stringify({ panels: design.panels, drivers: design.drivers }));
  // other boards whose ends touch this one: they stretch along their own direction to stay joined
  const joined = [];
  for (const Q of design.panels) {
    if (Q.id === id) continue;
    for (const end of [1, 2]) {
      const ex = end === 1 ? Q.x1 : Q.x2,
        ey = end === 1 ? Q.y1 : Q.y2,
        ox = end === 1 ? Q.x2 : Q.x1,
        oy = end === 1 ? Q.y2 : Q.y1;
      const along = (ex - P.x1) * ux + (ey - P.y1) * uy,
        across = (ex - P.x1) * nx + (ey - P.y1) * ny;
      const tQ = Q.t || design.t;
      if (along < -tQ / 2 - tol || along > L + tQ / 2 + tol || Math.abs(across) > tP / 2 + tol) continue;
      const ql = hyp(ex - ox, ey - oy) || 1;
      joined.push({ id: Q.id, end, qx: (ex - ox) / ql, qy: (ey - oy) / ql });
    }
  }
  // this board's own ends that butt into other boards: they slide along those boards
  const ends = [];
  for (const end of [1, 2]) {
    const ex = end === 1 ? P.x1 : P.x2,
      ey = end === 1 ? P.y1 : P.y2;
    for (const B of design.panels) {
      if (B.id === id) continue;
      const q = HG.panelQuad({ ...B, t: (B.t || design.t) + 2 * tol }, design.t);
      const Bl = hyp(B.x2 - B.x1, B.y2 - B.y1) || 1,
        bux = (B.x2 - B.x1) / Bl,
        buy = (B.y2 - B.y1) / Bl;
      const ext = {
        x1: B.x1 - bux * tol,
        y1: B.y1 - buy * tol,
        x2: B.x2 + bux * tol,
        y2: B.y2 + buy * tol,
        t: (B.t || design.t) + 2 * tol,
      };
      if (!HG.pointInQuad(HG.panelQuad(ext, design.t), ex, ey) && !HG.pointInQuad(q, ex, ey)) continue;
      const bnx = -buy,
        bny = bux;
      if (Math.abs(ux * bnx + uy * bny) < 0.15) continue; // running parallel: nothing to slide along
      ends.push({ end, bx: B.x1, by: B.y1, bnx, bny, off: (ex - B.x1) * bnx + (ey - B.y1) * bny });
      break;
    }
  }
  const drivers = design.drivers
    .filter(
      (d) =>
        HG.project(
          [
            { x: P.x1, y: P.y1 },
            { x: P.x2, y: P.y2 },
          ],
          d.x,
          d.y,
        ).d <
        tP * 0.75,
    )
    .map((d) => d.id);
  return { kind: 'perp', id, wx, wy, nx, ny, ux, uy, orig, joined, ends, drivers, moved: false, d: 0 };
}
function applyPerp(dr, wx, wy) {
  const g = gridStep(),
    raw = (wx - dr.wx) * dr.nx + (wy - dr.wy) * dr.ny;
  let d = Math.round(raw / g) * g;
  {
    // faces snap onto faces: the board's two faces line up with the other boards' corners and faces, measured across
    // it, when within 10 px (its bottom lands on a shelf's top, say)
    const P0 = dr.orig.panels.find((q) => q.id === dr.id),
      joined = new Set((dr.joined || []).map((j) => j.id)),
      mine = HG.panelOutline(P0, design.t).map((v) => v.x * dr.nx + v.y * dr.ny),
      tol = 10 / view.k;
    let best = null;
    for (const o of design.panels) {
      if (o.id === dr.id || joined.has(o.id) || o.arc) continue;
      for (const v of HG.panelOutline(o, design.t)) {
        const t = v.x * dr.nx + v.y * dr.ny;
        for (const m of mine) {
          const dd = t - (m + raw);
          if (Math.abs(dd) < tol && (best == null || Math.abs(dd) < Math.abs(best))) best = dd;
        }
      }
    }
    if (best != null) d = raw + best;
  }
  dr.d = d;
  dr.moved = dr.moved || d !== 0;
  const O = dr.orig,
    P = design.panels.find((q) => q.id === dr.id),
    P0 = O.panels.find((q) => q.id === dr.id);
  const sx = dr.nx * d,
    sy = dr.ny * d;
  // shift the whole board, then keep any end that butts into another board on that board's face
  const bx0 = P0.x1 + sx,
    by0 = P0.y1 + sy;
  const endPt = (end) => {
    const e = dr.ends.find((q) => q.end === end);
    if (!e) return end === 1 ? [P0.x1 + sx, P0.y1 + sy] : [P0.x2 + sx, P0.y2 + sy];
    const t = (e.off - ((bx0 - e.bx) * e.bnx + (by0 - e.by) * e.bny)) / (dr.ux * e.bnx + dr.uy * e.bny);
    return [bx0 + dr.ux * t, by0 + dr.uy * t];
  };
  const [ax, ay] = endPt(1),
    [cx2, cy2] = endPt(2);
  P.x1 = r2(ax);
  P.y1 = r2(ay);
  P.x2 = r2(cx2);
  P.y2 = r2(cy2);
  for (const j of dr.joined) {
    // boards joined to this one stretch along their own direction
    const Q = design.panels.find((q) => q.id === j.id),
      Q0 = O.panels.find((q) => q.id === j.id);
    const dot = j.qx * dr.nx + j.qy * dr.ny;
    let mx, my;
    if (Math.abs(dot) < 0.15) {
      mx = sx;
      my = sy;
    } else {
      const lam = d / dot;
      mx = j.qx * lam;
      my = j.qy * lam;
    }
    if (j.end === 1) {
      Q.x1 = r2(Q0.x1 + mx);
      Q.y1 = r2(Q0.y1 + my);
    } else {
      Q.x2 = r2(Q0.x2 + mx);
      Q.y2 = r2(Q0.y2 + my);
    }
  }
  for (const id of dr.drivers) {
    const D = design.drivers.find((q) => q.id === id),
      D0 = O.drivers.find((q) => q.id === id);
    D.x = r2(D0.x + sx);
    D.y = r2(D0.y + sy);
  }
}
function cursorFor(h) {
  if (!h) return tool === 'select' ? 'default' : 'crosshair';
  if (h.t === 'panel' && h.zone === 'perp') {
    const p = design.panels.find((q) => q.id === h.id);
    const L = hyp(p.x2 - p.x1, p.y2 - p.y1) || 1;
    // board normal on screen (y flipped), folded to 0..180°
    let a = (Math.atan2(((p.x2 - p.x1) / L) * -1, (MX() * -(p.y2 - p.y1)) / L) * 180) / Math.PI; // screen angle of (nx, -ny)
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
  if (RH() && rhKey(e)) return; // Rhino mode: letters and numbers go to the command line, Enter / Space repeat, F8 / F9 toggle
  const k = e.key;
  if ((e.ctrlKey || e.metaKey) && k.toLowerCase() === 'z') {
    e.preventDefault();
    e.shiftKey ? doRedo() : doUndo();
    return;
  }
  if ((e.ctrlKey || e.metaKey) && k.toLowerCase() === 'y') {
    e.preventDefault();
    doRedo();
    return;
  }
  if ((e.ctrlKey || e.metaKey) && k.toLowerCase() === 'd') {
    e.preventDefault();
    duplicate();
    return;
  }
  if (k === ' ') {
    spaceDown = true;
    return;
  }
  if (k === '?') {
    setHelp(!helpOpen);
    return;
  }
  if (k === '/') {
    e.preventDefault();
    $('drvSearch').focus();
    return;
  }
  if (k === 'Escape' && helpOpen) {
    setHelp(false);
    return;
  }
  if (k === 'Escape') {
    draft = null;
    drag = null;
    if (tool !== 'select') setTool('select');
    else {
      sel = [];
      refreshSide();
    }
    draw();
    return;
  }
  if (k === 'Enter' && draft && draft.kind === 'path') {
    finishPath();
    return;
  }
  if (k === 'Delete' || k === 'Backspace') {
    deleteSel();
    return;
  }
  // the toolbar's buttons under the tools: 8 fit, 9 automatic air paths, 0 centre paths, - 3-D view, = align (keys as
  // set). (Ctrl with - or = stays the browser's zoom.)
  const act = ['fit', 'autopath', 'center', 'v3d', 'align'].find((a) => keyOf(a) === k.toUpperCase());
  if (act && !e.ctrlKey && !e.metaKey && !e.altKey) {
    const b = document.querySelector(`#tools [data-act=${act}]`);
    if (b) b.click();
    return;
  }
  if (k.toLowerCase() === 'x' && (tool === 'panel' || tool === 'fabric')) {
    align = align === 'center' ? 'left' : align === 'left' ? 'right' : 'center';
    flash('Drawing ' + (align === 'center' ? 'the board centre-line' : `the ${align} face of the board`));
    draw();
    return;
  }
  if (k.toLowerCase() === 'f') {
    const ds = sel.filter((s) => s.t === 'driver');
    if (ds.length) {
      commit();
      ds.forEach((s) => {
        const d = design.drivers.find((q) => q.id === s.id);
        d.nx = -d.nx;
        d.ny = -d.ny;
        if (d.mount) d.mount.side = -d.mount.side;
      });
      changed();
    }
    return;
  }
  if (k.startsWith('Arrow') && sel.length) {
    e.preventDefault();
    commit();
    const st = e.shiftKey ? 10 : 1;
    const dx = k === 'ArrowLeft' ? -st : k === 'ArrowRight' ? st : 0,
      dy = k === 'ArrowDown' ? -st : k === 'ArrowUp' ? st : 0;
    for (const s of sel) {
      if (s.t === 'panel' || s.t === 'boundary') {
        const p = (s.t === 'panel' ? design.panels : design.boundaries).find((q) => q.id === s.id);
        p.x1 += dx;
        p.x2 += dx;
        p.y1 += dy;
        p.y2 += dy;
      }
      if (s.t === 'path')
        design.paths
          .find((q) => q.id === s.id)
          .pts.forEach((v) => {
            v.x += dx;
            v.y += dy;
          });
      if (s.t === 'driver') {
        const d = design.drivers.find((q) => q.id === s.id);
        d.x += dx;
        d.y += dy;
        if (!sel.some((t) => t.t === 'panel' && d.mount && t.id === d.mount.pid)) mountDriver(d);
      }
    }
    changed();
    return;
  }
  const t = TOOLS.find((t) => t.key === k.toUpperCase());
  if (t && !e.ctrlKey && !e.metaKey) setTool(t.id);
});
window.addEventListener('keyup', (e) => {
  if (e.key === ' ') spaceDown = false;
});

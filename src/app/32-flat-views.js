// src/app/32-flat-views.js: The drawing pane's flat views: Top, Bottom, Front and Back. The side view is the model;
// these look at it from another side, drawn flat (every board runs the cabinet's full width, z = 0..W, with a side
// panel at each edge). Editable here: the cabinet width (drag a side panel) and where the boards sit (drag an upright
// board front or back in Top / Bottom, a level board up or down in Front / Back). Boards are drawn in Left / Right.
// One of the app's parts: build.js joins src/app/*.js in order inside one function, so they share one scope.

// (function declarations and var only: the drawing can be painted at start-up, before this part has run)
/** the flat view the drawing pane shows, or null for the side view (Left / Right) */
function flatView() {
  return ['Top', 'Bottom', 'Front', 'Back'].includes(UI.view2d) ? UI.view2d : null;
}
/** Show a flat view ('' for the side view) in the drawing pane, framed. */
function setView2d(name) {
  UI.view2d = ['Top', 'Bottom', 'Front', 'Back'].includes(name) ? name : '';
  saveUI();
  flatDrag = null;
  fit();
  draw();
  markVps();
}
// ---- the plane each view draws on: (u across the screen, v up it) from the model's (x, y) and width position z
function plane(fv) {
  // uv: the model's (x along the depth, y up, z across the width) to the screen's (u across, v up); inv: a move on
  // screen back to the model. From above the baffle (the front, -x) faces down the screen, from below it faces up.
  return {
    Top: { uv: (x, y, z) => [z, x], inv: (du, dv) => ({ x: dv, y: 0, z: du }), cross: 'x' },
    Bottom: { uv: (x, y, z) => [-z, -x], inv: (du, dv) => ({ x: -dv, y: 0, z: -du }), cross: 'x' },
    Front: { uv: (x, y, z) => [z, y], inv: (du, dv) => ({ x: 0, y: dv, z: du }), cross: 'y' }, // width across, height up
    Back: { uv: (x, y, z) => [-z, y], inv: (du, dv) => ({ x: 0, y: dv, z: -du }), cross: 'y' },
  }[fv];
}
/** the cabinet's outline in the side view (x0..x1, y0..y1), or null */
function cabBounds() {
  let x0 = Infinity,
    x1 = -Infinity,
    y0 = Infinity,
    y1 = -Infinity;
  for (const p of design.panels)
    for (const v of HG.panelQuad(p, design.t)) {
      x0 = Math.min(x0, v.x);
      x1 = Math.max(x1, v.x);
      y0 = Math.min(y0, v.y);
      y1 = Math.max(y1, v.y);
    }
  return isFinite(x0) ? { x0, x1, y0, y1 } : null;
}
/** the flat rectangle (u0..u1, v0..v1) of a box in the model: x0..x1, y0..y1 across z0..z1 */
function flatRect(fv, x0, x1, y0, y1, z0, z1) {
  const P = plane(fv).uv,
    a = P(x0, y0, z0),
    b = P(x1, y1, z1);
  return { u0: Math.min(a[0], b[0]), u1: Math.max(a[0], b[0]), v0: Math.min(a[1], b[1]), v1: Math.max(a[1], b[1]) };
}
/** every board's flat rectangle, back to front (the nearest one drawn last), and the two side panels */
function flatParts(fv) {
  const W = design.W,
    t = design.t,
    out = [];
  for (const p of design.panels) {
    if (p.arc) continue;
    const q = HG.panelQuad(p, t),
      xs = q.map((v) => v.x),
      ys = q.map((v) => v.y),
      x0 = Math.min(...xs),
      x1 = Math.max(...xs),
      y0 = Math.min(...ys),
      y1 = Math.max(...ys);
    // how near the viewer each board is: the highest seen from the top, the lowest from below, the front-most from
    // the front (the front is -x), the back-most from the back
    const near = fv === 'Top' ? y1 : fv === 'Bottom' ? -y0 : fv === 'Front' ? -x0 : x1;
    out.push({ p, near, ...flatRect(fv, x0, x1, y0, y1, 0, W) });
  }
  out.sort((a, b) => a.near - b.near);
  const cb = cabBounds(),
    sides = cb
      ? [
          { side: 0, ...flatRect(fv, cb.x0, cb.x1, cb.y0, cb.y1, -t, 0) },
          { side: 1, ...flatRect(fv, cb.x0, cb.x1, cb.y0, cb.y1, W, W + t) },
        ]
      : [];
  return { boards: out, sides };
}
/** frame the flat view's drawing */
function flatFit() {
  const { boards, sides } = flatParts(flatView()),
    all = boards.concat(sides);
  if (!all.length) return fitBox(-300, 300, -300, 300);
  fitBox(
    Math.min(...all.map((r) => r.u0)),
    Math.max(...all.map((r) => r.u1)),
    Math.min(...all.map((r) => r.v0)),
    Math.max(...all.map((r) => r.v1)),
  );
}
/** can this board be dragged in this view (upright boards front / back from above or below, level ones up / down from
 *  the front or back) */
function flatMovable(fv, p) {
  return plane(fv).cross === 'x'
    ? Math.abs(p.x1 - p.x2) < 0.5 && Math.abs(p.y1 - p.y2) > 1
    : Math.abs(p.y1 - p.y2) < 0.5 && Math.abs(p.x1 - p.x2) > 1;
}
// ---- drawing
function drawFlat() {
  const fv = flatView(),
    { boards, sides } = flatParts(fv),
    hover = !flatDrag && !mouse.out ? flatHit(mouse.x, mouse.y) : null,
    hot = flatDrag ? flatDrag.hit : hover;
  gapTags = [];
  const rect = (r, fill, stroke, lw = 1) => {
    const [a, b] = w2s(r.u0, r.v1),
      [c, d] = w2s(r.u1, r.v0),
      x = Math.min(a, c),
      y = Math.min(b, d),
      w = Math.abs(c - a),
      h = Math.abs(d - b);
    if (fill) {
      ctx.fillStyle = fill;
      ctx.fillRect(x, y, w, h);
    }
    if (stroke) {
      ctx.strokeStyle = stroke;
      ctx.lineWidth = lw;
      ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
    }
  };
  // the side panels under the boards (from above they show only at the edges); then the boards, back to front
  for (const s of sides) rect(s, rgba(C.birch, 0.55), rgba(C.ink, 0.35));
  // from above or below: the cabinet's top and bottom boards are left out (you look straight through them), the other
  // boards that aren't upright are ghosted, and the upright ones solid
  const cb = cabBounds(),
    fromAbove = plane(fv).cross === 'x';
  for (const b of boards) {
    const on = isSel('panel', b.p.id);
    let alpha = 0.92;
    if (fromAbove && cb) {
      const p = b.p,
        L = hyp(p.x2 - p.x1, p.y2 - p.y1) || 1,
        upright = Math.abs(p.x2 - p.x1) / L < 0.05, // within about 3 degrees of upright
        ys = HG.panelOutline(p, design.t).map((v) => v.y),
        tt = (p.t || design.t) + 1,
        outer = !upright && (Math.max(...ys) >= cb.y1 - tt || Math.min(...ys) <= cb.y0 + tt);
      if (outer && !on) continue;
      if (!upright) alpha = 0.25;
    }
    rect(b, rgba(C.birch, alpha), rgba(C.ink, alpha > 0.5 ? 0.45 : 0.25));
    if (on) rect(b, null, C.accent, 2);
  }
  // the drivers: their cones seen face-on from the front or back, their bodies as dashed outlines from above or below
  for (const d of design.drivers) {
    const spec = specOf(d.key);
    if (!spec || isCD(spec)) continue;
    const loc = driverLocal(d),
      R = loc.R,
      zs = copyOffsets(d);
    for (const z of zs) {
      if (plane(fv).cross === 'y') {
        const facing = fv === 'Front' ? d.nx < 0 : d.nx > 0;
        const [cx, cy] = w2s(...plane(fv).uv(d.x, d.y, z));
        ctx.setLineDash(facing ? [] : [5, 4]);
        ctx.strokeStyle = facing ? rgba(C.ink, 0.8) : rgba(C.ink, 0.4);
        ctx.lineWidth = 1.2;
        for (const r of facing ? [R, loc.rc, loc.rc * 0.28] : [R]) {
          ctx.beginPath();
          ctx.arc(cx, cy, r * view.k, 0, 7);
          ctx.stroke();
        }
        if (facing) {
          ctx.fillStyle = rgba(C.driver, 0.25);
          ctx.beginPath();
          ctx.arc(cx, cy, loc.rc * view.k, 0, 7);
          ctx.fill();
        }
        ctx.setLineDash([]);
      } else {
        // from above / below: a woofer is round, so it shows the same side silhouette as in the side view, its axis
        // along x (the part of its facing that runs front to back) and across the width round its spot
        const nl = hyp(d.nx, d.ny) || 1,
          ax = d.nx / nl,
          P = plane(fv).uv,
          shapes = loc.outline ? [loc.outline] : [loc.flange, loc.basket, loc.magnet],
          poly = (pts, fill, stroke) => {
            ctx.beginPath();
            pts.forEach(([u, v], k) => {
              const [x, y] = w2s(...P(d.x + ax * v, 0, z + u));
              k ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
            });
            ctx.closePath();
            if (fill) {
              ctx.fillStyle = fill;
              ctx.fill();
            }
            ctx.strokeStyle = stroke;
            ctx.lineWidth = 1.2;
            ctx.stroke();
          };
        for (const sh of shapes) poly(sh, rgba(C.ink, 0.18), rgba(C.ink, 0.7));
        if (loc.cone) poly(loc.cone, rgba(C.driver, 0.3), C.driver);
      }
    }
  }
  // a selected driver: outlined, with the distances from its cutout to the side panels (and, from the front or back,
  // to its board's ends), to type into as in the side view
  for (const d of design.drivers) if (isSel('driver', d.id)) drawFlatDriverDims(fv, d);
  if (hot && !hot.side && hot.p) {
    const b = boards.find((q) => q.p === hot.p);
    if (b) rect(b, null, C.accent, 2);
  } else if (hot && hot.side != null) rect(sides[hot.side], null, C.accent, 2);
  // overall size, 25 px off the outline: across and up
  const all = boards.concat(sides);
  if (all.length && !UI.hideDims) {
    const u0 = Math.min(...all.map((r) => r.u0)),
      u1 = Math.max(...all.map((r) => r.u1)),
      v0 = Math.min(...all.map((r) => r.v0)),
      v1 = Math.max(...all.map((r) => r.v1));
    const [a, top] = w2s(u0, v1),
      [b, bot] = w2s(u1, v0),
      left = Math.min(a, b),
      right = Math.max(a, b);
    ctx.save();
    ctx.strokeStyle = C.muted;
    ctx.lineWidth = 1;
    const yd = top - 25,
      xd = left - 25;
    ctx.beginPath();
    ctx.moveTo(left, top - 3);
    ctx.lineTo(left, yd - 4);
    ctx.moveTo(right, top - 3);
    ctx.lineTo(right, yd - 4);
    ctx.moveTo(left, yd);
    ctx.lineTo(right, yd);
    ctx.moveTo(left - 3, top);
    ctx.lineTo(xd - 4, top);
    ctx.moveTo(left - 3, bot);
    ctx.lineTo(xd - 4, bot);
    ctx.moveTo(xd, top);
    ctx.lineTo(xd, bot);
    ctx.stroke();
    const label = (t, x, y, rot) => {
      ctx.save();
      ctx.translate(x, y);
      if (rot) ctx.rotate(-Math.PI / 2);
      ctx.font = `600 12px ${C.mono}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const w = ctx.measureText(t).width;
      ctx.fillStyle = C.bg;
      ctx.fillRect(-w / 2 - 5, -9, w + 10, 18);
      ctx.fillStyle = C.ink;
      ctx.fillText(t, 0, 0.5);
      ctx.restore();
    };
    label(fmtL(u1 - u0), (left + right) / 2, yd, false);
    label(fmtL(v1 - v0), xd, (top + bot) / 2, true);
    ctx.restore();
  }
  // what this view is
  ctx.font = `600 11px ${C.font}`;
  ctx.fillStyle = C.muted;
  ctx.textAlign = 'left';
  ctx.fillText(
    `${fv} view · drag a side panel to change the width, ${plane(fv).cross === 'x' ? 'an upright board' : 'a level board'} to move it, a driver to move it on its board`,
    12,
    52, // under the view's name tab (the status bar covers the bottom)
  );
}
function drawFlatDriverDims(fv, d) {
  const spec = specOf(d.key);
  if (!spec || isCD(spec) || !d.mount) return;
  const P = plane(fv).uv,
    loc = driverLocal(d),
    R = loc.R,
    r = driverDims(d.key).cutout / 2,
    zs = copyOffsets(d),
    W = design.W,
    nl = hyp(d.nx, d.ny) || 1,
    // the line the dimensions run on: in front of the baffle from above/below, above the driver from the front/back
    off = 40 / view.k,
    vline = plane(fv).cross === 'y' ? d.y + R + off : d.x + (d.nx / nl) * (loc.front + off);
  ctx.save();
  // its outline, in the selection colour
  ctx.strokeStyle = C.accent;
  ctx.lineWidth = 2;
  for (const z of zs) {
    if (plane(fv).cross === 'y') {
      const [cx, cy] = w2s(...P(d.x, d.y, z));
      ctx.beginPath();
      ctx.arc(cx, cy, R * view.k, 0, 7);
      ctx.stroke();
    } else {
      const xs = [loc.front, loc.back].map((w) => d.x + (d.nx / nl) * w),
        [ax, ay] = w2s(...P(Math.min(...xs), 0, z - R)),
        [bx, by] = w2s(...P(Math.max(...xs), 0, z + R));
      ctx.strokeRect(Math.min(ax, bx), Math.min(ay, by), Math.abs(bx - ax), Math.abs(by - ay));
    }
  }
  ctx.lineWidth = 1;
  const at = (z, w) => w2s(...(plane(fv).cross === 'y' ? P(0, w, z) : P(w, 0, z))),
    dim = (z0, z1, kind, end) => {
      const [a, b] = at(z0, vline),
        [c, e] = at(z1, vline);
      ctx.beginPath();
      ctx.moveTo(a, b);
      ctx.lineTo(c, e);
      for (const [x, y] of [
        [a, b],
        [c, e],
      ]) {
        ctx.moveTo(x, y - 5);
        ctx.lineTo(x, y + 5);
      }
      ctx.stroke();
      const text = fmtL(Math.abs(z1 - z0));
      ctx.font = `600 11px ${C.font}`;
      const box = tag(text, (a + c) / 2, (b + e) / 2, C.accent, true);
      gapTags.push({ ...box, kind, id: d.id, end, text });
    };
  // across the width: from each side panel's inside face to the nearer cutout's edge
  dim(0, Math.min(...zs) - r, 'zgap', 0);
  dim(Math.max(...zs) + r, W, 'zgap', 1);
  // from the front or back: up and down its board, as in the side view
  const p = design.panels.find((q) => q.id === d.mount.pid);
  if (plane(fv).cross === 'y' && p) {
    const L = hyp(p.x2 - p.x1, p.y2 - p.y1) || 1,
      uy = (p.y2 - p.y1) / L,
      s = (d.x - p.x1) * ((p.x2 - p.x1) / L) + (d.y - p.y1) * uy,
      ys = [p.y1, p.y1 + uy * (s - r), p.y1 + uy * (s + r), p.y2],
      zl = Math.max(...zs) + R + off;
    for (const [k, y0, y1] of [
      [0, ys[0], ys[1]],
      [1, ys[2], ys[3]],
    ]) {
      const [a, b] = w2s(...P(0, y0, zl)),
        [c, e] = w2s(...P(0, y1, zl));
      ctx.beginPath();
      ctx.moveTo(a, b);
      ctx.lineTo(c, e);
      ctx.moveTo(a - 5, b);
      ctx.lineTo(a + 5, b);
      ctx.moveTo(c - 5, e);
      ctx.lineTo(c + 5, e);
      ctx.stroke();
      const text = fmtL(Math.abs(y1 - y0));
      ctx.font = `600 11px ${C.font}`;
      const box = tag(text, (a + c) / 2, (b + e) / 2, C.accent, true);
      gapTags.push({ ...box, id: d.id, end: k, text }); // (typed as in the side view)
    }
  }
  ctx.restore();
}
/** type a driver's distance from a side panel (g.end 0: the z = 0 side, 1: the far side) to its cutout's edge */
function setZGap(g, v) {
  const d = design.drivers.find((q) => q.id === g.id);
  if (!d) return;
  const r = driverDims(d.key).cutout / 2,
    zs = copyOffsets(d),
    shift = g.end === 0 ? v + r - Math.min(...zs) : design.W - r - v - Math.max(...zs),
    R = driverDims(d.key).outer / 2,
    n = copyOffsets({ ...d, zo: 0 }),
    half = Math.max(0, design.W / 2 - R - (Math.max(...n) - Math.min(...n)) / 2);
  commit();
  d.zo = Math.max(-half, Math.min(half, (d.zo || 0) + shift));
  changed();
}
/** the drivers' positions across the width (several side by side when they fit, else one in the middle) */
function copyOffsets(d) {
  const W = design.W,
    n = d.n || 1,
    m = n * driverDims(d.key).outer <= W + 0.5 ? n : 1;
  return Array.from({ length: m }, (_, i) => (W * (i + 0.5)) / m + (d.zo || 0)); // (zo: moved across the width)
}
// ---- picking and dragging
var flatDrag = null;
/** what is under screen point (sx, sy): a side panel {side}, a movable board {p}, or null */
function flatHit(sx, sy) {
  const fv = flatView();
  if (!fv) return null;
  const [u, v] = s2w(sx, sy),
    tol = 4 / view.k,
    inside = (r) => u >= r.u0 - tol && u <= r.u1 + tol && v >= r.v0 - tol && v <= r.v1 + tol;
  const { boards, sides } = flatParts(fv);
  // a driver: dragged along its board and across the width, as in the side view
  const P = plane(fv).uv;
  for (const d of design.drivers) {
    const spec = specOf(d.key);
    if (!spec || isCD(spec) || !d.mount) continue;
    const loc = driverLocal(d),
      R = loc.R,
      nl = hyp(d.nx, d.ny) || 1;
    for (const z of copyOffsets(d)) {
      if (plane(fv).cross === 'y') {
        const [cu, cv2] = P(d.x, d.y, z);
        if (hyp(u - cu, v - cv2) <= R) return { drv: d };
      } else {
        const xs = [loc.front, loc.back].map((w) => d.x + (d.nx / nl) * w),
          a = P(Math.min(...xs), 0, z - R),
          b = P(Math.max(...xs), 0, z + R);
        if (
          u >= Math.min(a[0], b[0]) - tol &&
          u <= Math.max(a[0], b[0]) + tol &&
          v >= Math.min(a[1], b[1]) - tol &&
          v <= Math.max(a[1], b[1]) + tol
        )
          return { drv: d };
      }
    }
  }
  // the thin boards that can move come first (from above, a top board would otherwise hide the baffle under it);
  // they are thin up the screen in every view
  for (const b of boards.slice().reverse())
    if (flatMovable(fv, b.p)) {
      const thin = v >= b.v0 - tol && v <= b.v1 + tol;
      if (thin && inside(b)) return { p: b.p };
    }
  for (const s of sides) if (inside(s)) return { side: s.side };
  return null;
}
function flatDown(e, sx, sy) {
  const h = flatHit(sx, sy);
  if (!h) {
    if (tool !== 'select') flash('Boards are drawn in the Left or Right view. Here you can drag a side or a board.');
    sel = [];
    refreshSide();
    draw();
    return;
  }
  const [u, v] = s2w(sx, sy);
  flatDrag = { hit: h, u, v, W: design.W, moved: false };
  if (h.drv) {
    flatDrag.zo = h.drv.zo || 0;
    flatDrag.x0 = h.drv.x;
    flatDrag.y0 = h.drv.y;
    sel = [{ t: 'driver', id: h.drv.id }];
    refreshSide();
    draw();
    return;
  }
  if (h.p) {
    // the board and the ends of the boards that meet it (they follow, so joints stay closed)
    const fv = flatView(),
      ax = plane(fv).cross, // the axis the board moves along
      p = h.p,
      pos = ax === 'x' ? p.x1 : p.y1,
      span = ax === 'x' ? [Math.min(p.y1, p.y2), Math.max(p.y1, p.y2)] : [Math.min(p.x1, p.x2), Math.max(p.x1, p.x2)],
      other = ax === 'x' ? 'y' : 'x',
      reach = (p.t || design.t) / 2 + design.t + 1;
    flatDrag.ends = [];
    for (const o of design.panels) {
      if (o === p || o.arc) continue;
      for (const e2 of [1, 2])
        if (
          Math.abs(o[ax + e2] - pos) <= reach &&
          o[other + e2] >= span[0] - design.t - 1 &&
          o[other + e2] <= span[1] + design.t + 1
        )
          flatDrag.ends.push([o, ax + e2, o[ax + e2]]);
    }
    flatDrag.ax = ax;
    flatDrag.from = [p[ax + 1], p[ax + 2]];
    sel = [{ t: 'panel', id: p.id }];
    refreshSide();
  }
  draw();
}
function flatMove(sx, sy) {
  if (!flatDrag) {
    const h = flatHit(sx, sy),
      fv = flatView();
    cv.style.cursor = !h ? '' : h.drv ? 'move' : h.side != null ? 'ew-resize' : 'ns-resize'; // (the width runs across)
    draw();
    return;
  }
  const fv = flatView(),
    [u, v] = s2w(sx, sy),
    du = u - flatDrag.u,
    dv = v - flatDrag.v;
  if (!flatDrag.moved) {
    if (hyp(du, dv) * view.k < 3) return;
    flatDrag.moved = true;
    commit();
  }
  const h = flatDrag.hit,
    M = plane(fv).inv(du, dv); // the move in the model
  if (h.drv) {
    // across the width (its offset from the middle, kept on the board), and from the front or back up and down its
    // board as in the side view
    const d = h.drv,
      R = driverDims(d.key).outer / 2,
      n = copyOffsets({ ...d, zo: 0 }),
      half = Math.max(0, design.W / 2 - R - (Math.max(...n) - Math.min(...n)) / 2);
    d.zo = Math.max(-half, Math.min(half, roundStep(flatDrag.zo + M.z)));
    if (M.y) moveDriverTo(d, flatDrag.x0, flatDrag.y0 + M.y, true);
    liveChanged();
    return;
  }
  if (h.side != null) {
    // the width: the pointer's move across it (z), the far side growing for side 1, the near one for side 0
    const dz = M.z,
      r = widthRange();
    design.W = Math.min(r.max, Math.max(r.min, roundStep(flatDrag.W + (h.side ? dz : -dz))));
  } else {
    // a board: along x (Top / Bottom) or y (Front / Back), by whole grid steps
    const d = roundStep(M[flatDrag.ax]),
      p = h.p;
    p[flatDrag.ax + 1] = flatDrag.from[0] + d;
    p[flatDrag.ax + 2] = flatDrag.from[1] + d;
    for (const [o, k, v0] of flatDrag.ends) o[k] = v0 + d;
  }
  liveChanged();
}
function flatUp() {
  const was = flatDrag;
  flatDrag = null;
  if (was && was.moved) changed();
  else draw();
}

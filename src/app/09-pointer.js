// src/app/09-pointer.js: Pointer input on the drawing: drawing boards, boxes and paths, dragging, mounting and
// placing drivers.
// One of the app's parts: build.js joins src/app/*.js in order inside one function, so they share one scope.

// ---------------------------------------------------------------- pointer handling
function pt(e) {
  const r = cv.getBoundingClientRect();
  return [e.clientX - r.left, e.clientY - r.top];
}
cv.addEventListener('contextmenu', (e) => e.preventDefault());
cv.addEventListener('pointerdown', (e) => {
  try {
    cv.setPointerCapture(e.pointerId);
  } catch (err) {}
  const [sx, sy] = pt(e),
    [wx, wy] = s2w(sx, sy);
  mouse = { x: sx, y: sy, wx, wy };
  closeCtx();
  setActiveVp('2d');
  if (e.button === 1 || e.button === 2 || spaceDown) {
    drag = { kind: 'pan', sx, sy, tx: view.tx, ty: view.ty, click: true, button: e.button };
    return;
  }
  if (RH() && cmdWantsPoint()) {
    cmdGotPoint(cmdPoint(wx, wy));
    return;
  } // a running command is asking for a point
  const gt = e.button === 0 && gapTags.find((g) => sx >= g.x && sx <= g.x + g.w && sy >= g.y && sy <= g.y + g.h);
  if (gt) {
    e.preventDefault();
    editGap(gt);
    return;
  } // a distance label (a driver's gaps, a board's lengths): type the distance
  if (flatView()) {
    if (e.button === 0) flatDown(e, sx, sy);
    return;
  } // Top, Bottom, Front, Back: a side, a board or a driver to drag
  if (micOn() && !danceOn() && e.button === 0) {
    const [mx, my] = w2s(proj.mic.x, proj.mic.y);
    if (Math.hypot(sx - mx, sy - (my + 6)) < 15) {
      drag = { kind: 'mic', moved: false };
      draw();
      return;
    }
  }
  // a free board corner with the Select tool: drag it inward to bevel it (the size), or drag the bevel's end on the
  // long face along it (the angle)
  if (e.button === 0 && tool === 'select') {
    const bc = boardCornerAt(sx, sy);
    if (bc) {
      drag = { kind: 'bevel', bc, moved: false };
      return;
    }
  }
  // the room's ceiling and back wall move with a drag, but not while a drawing tool is out: the back wall sits flush
  // with the cabinet's back, so a board started on the back face would grab the wall instead
  const drawingTool = ['panel', 'fabric', 'boundary', 'arc', 'box', 'path'].includes(tool);
  if (micOn() && e.button === 0 && !drawingTool && room && room.ceil) {
    const [, cys] = w2s(0, room.yc);
    if (Math.abs(sy - cys) < 7) {
      drag = { kind: 'ceil' };
      cv.style.cursor = 'ns-resize';
      draw();
      return;
    }
  }
  if (micOn() && e.button === 0 && !drawingTool && room && room.wall) {
    const [wxs, wys] = w2s(room.xw, room.yf);
    if (Math.abs(sx - wxs) < 7 && (!room.floor || sy <= wys + 4)) {
      drag = { kind: 'wall' };
      cv.style.cursor = 'ew-resize';
      draw();
      return;
    }
  }
  if (tool === 'select') {
    const h = hit(wx, wy),
      picking = RH() && !!(cmd && cmd.step && cmd.step.select);
    if (!h) {
      if (RH())
        drag = {
          kind: 'marquee',
          wx,
          wy,
          x2: wx,
          y2: wy,
          rhino: true,
          add: e.shiftKey || picking,
          sub: e.ctrlKey || e.metaKey,
        }; // window / crossing box
      else if (e.shiftKey) drag = { kind: 'marquee', wx, wy, x2: wx, y2: wy };
      else {
        sel = [];
        drag = { kind: 'pan', sx, sy, tx: view.tx, ty: view.ty, click: true };
        refreshSide();
      }
      draw();
      return;
    }
    if (RH()) {
      // Ctrl-click removes, Shift-click adds, and dragging one of several selected things moves them all
      const st = selOf(h);
      if (e.ctrlKey || e.metaKey) {
        sel = sel.filter((q) => !(q.t === st.t && q.id === st.id));
        refreshSide();
        draw();
        return;
      }
      if (e.shiftKey || picking) {
        if (!isSel(st.t, st.id)) sel = [...sel, st];
        refreshSide();
        if (picking) {
          draw();
          return;
        }
        // Shift-click adds to the selection, and a drag that follows still works: several things move together
        // (Shift keeps the move square); a single board falls through to its normal grab, with Ortho flipped.
        if (sel.length > 1) {
          commit();
          drag = moveDrag(wx, wy);
          draw();
          return;
        }
      }
      if (sel.length > 1 && isSel(st.t, st.id)) {
        commit();
        drag = moveDrag(wx, wy);
        refreshSide();
        draw();
        return;
      }
    }
    commit();
    if (h.t === 'arcpt') {
      sel = [{ t: 'arc', id: h.id }];
      drag = { kind: 'arcpt', id: h.id, k: h.k };
      refreshSide();
      draw();
      return;
    }
    if (h.t === 'arc') {
      sel = [{ t: 'arc', id: h.id }];
      const g = design.arcs.find((q) => q.id === h.id);
      drag = { kind: 'arcmove', id: h.id, wx, wy, orig: JSON.parse(JSON.stringify(g)), moved: false };
      refreshSide();
      draw();
      return;
    }
    if (h.t === 'pend' || h.t === 'bend') {
      const st = h.t === 'pend' ? 'panel' : 'boundary';
      if (!isSel(st, h.id)) {
        sel = [{ t: st, id: h.id }];
        refreshSide();
      }
      const arr0 = h.t === 'pend' ? design.panels : design.boundaries,
        p0 = arr0.find((q) => q.id === h.id);
      const ex = h.end === 1 ? p0.x1 : p0.x2,
        ey = h.end === 1 ? p0.y1 : p0.y2;
      drag = { kind: h.t, id: h.id, end: h.end, ex, ey, joints: jointEnds(h.t, h.id, h.end) };
      return;
    }
    if (h.t === 'panel' && h.zone === 'perp') {
      sel = [{ t: 'panel', id: h.id }];
      drag = startPerp(h.id, wx, wy);
      refreshSide();
      draw();
      return;
    }
    if (h.t === 'vert') {
      sel = [{ t: 'path', id: h.id }];
      drag = { kind: 'vert', id: h.id, i: h.i };
      refreshSide();
      return;
    }
    if (h.t === 'driver') {
      if (!isSel('driver', h.id)) sel = e.shiftKey ? [...sel, { t: 'driver', id: h.id }] : [{ t: 'driver', id: h.id }];
      const dd = design.drivers.find((q) => q.id === h.id),
        gl = hyp(dd.nx, dd.ny) || 1;
      const along = ((wx - dd.x) * dd.nx + (wy - dd.y) * dd.ny) / gl; // + = in front of the cone
      const snap0 = { x: dd.x, y: dd.y, nx: dd.nx, ny: dd.ny, mount: dd.mount ? { ...dd.mount } : dd.mount };
      drag = { kind: 'driver', id: h.id, rel: along > 0 ? -1 : 1, flipped: false, good: snap0, bad: null };
      refreshSide();
      return;
    }
    const t = h.t;
    if (!isSel(t, h.id)) sel = e.shiftKey ? [...sel, { t, id: h.id }] : [{ t, id: h.id }];
    drag = moveDrag(wx, wy);
    refreshSide();
    draw();
    return;
  }
  if (tool === 'panel' || tool === 'boundary' || tool === 'fabric') {
    const s = draft ? snap(wx, wy) : alignStart(snap(wx, wy), { x: wx, y: wy }); // (a new board's start: flush with faces)
    // a click on a driver (not on a board's end or corner, where a new board may start) selects it with Select
    const drv = !draft && s.kind !== 'end' && s.kind !== 'corner' && driverAt(wx, wy);
    if (drv) {
      setTool('select');
      sel = [{ t: 'driver', id: drv.id }];
      refreshSide();
      draw();
      return;
    }
    if (!draft)
      draft = {
        kind: tool === 'fabric' ? 'panel' : tool,
        fabric: tool === 'fabric',
        x1: s.x,
        y1: s.y,
        x2: s.x,
        y2: s.y,
        down: true,
      };
    else {
      finishLine();
    }
    draw();
    return;
  }
  if (tool === 'arc') {
    if (!draft) {
      const s = snap(wx, wy);
      draft = { kind: 'arc', stage: 1, a: { x: s.x, y: s.y }, b: { x: s.x, y: s.y } };
    } else if (draft.stage === 1) {
      if (hyp(draft.b.x - draft.a.x, draft.b.y - draft.a.y) * view.k > 10) {
        draft.stage = 2;
        draft.m = { x: (draft.a.x + draft.b.x) / 2, y: (draft.a.y + draft.b.y) / 2 };
      }
    } else {
      commit();
      const g = { id: nid(), a: draft.a, m: draft.m, b: draft.b };
      (design.arcs = design.arcs || []).push(g);
      draft = null;
      sel = [{ t: 'arc', id: g.id }];
      changed();
      const G = arcGeom(g);
      flash(
        G.c
          ? `Curved board: radius ${fmtL(G.c.r)}, ${((Math.abs(G.sweep) * 180) / Math.PI).toFixed(0)}° — drag its ends or the round middle handle to reshape it.`
          : 'That came out straight — drag the round middle handle sideways to bend it.',
      );
    }
    draw();
    return;
  }
  if (tool === 'box') {
    const base = boxBase(wx, wy);
    if (base) {
      // pressed on a board: drag out from it, square to it, and the other three sides of a box are added
      draft = { kind: 'boxon', id: base.id, side: 1, d: 0 };
      draw();
      return;
    }
    const s = snap(wx, wy, { noObjects: true });
    draft = { kind: 'box', x1: s.x, y1: s.y, x2: s.x, y2: s.y };
    return;
  }
  if (tool === 'path') {
    const s = snap(wx, wy, { noObjects: true, from: draft && draft.pts[draft.pts.length - 1], free: e.shiftKey });
    if (!draft) draft = { kind: 'path', pts: [{ x: s.x, y: s.y }] };
    else {
      const last = draft.pts[draft.pts.length - 1];
      if (hyp(last.x - s.x, last.y - s.y) < 3 / view.k) {
        finishPath();
        return;
      }
      draft.pts.push({ x: s.x, y: s.y });
    }
    draw();
    return;
  }
  if (tool === 'driver') {
    // on a driver that is already there (any of its drawing, the part over the baffle too): select it with the Select
    // tool instead of mounting another on top
    const there = driverAt(wx, wy);
    if (there) {
      setTool('select');
      sel = [{ t: 'driver', id: there.id }];
      refreshSide();
      draw();
      return;
    }
    placeDriver(wx, wy);
    return;
  }
  if (tool === 'fiber') {
    placeFiber(wx, wy);
    return;
  }
});
const moveDrag = (wx, wy) => ({
  kind: 'move',
  wx,
  wy,
  orig: JSON.parse(
    JSON.stringify({
      panels: design.panels,
      paths: design.paths,
      drivers: design.drivers,
      boundaries: design.boundaries,
      arcs: design.arcs || [],
    }),
  ),
  moved: false,
});
/** the selectable thing a hit belongs to (a grabbed end or vertex selects its board, divider, curved board or path) */
function selOf(h) {
  if (h.t === 'pend') return { t: 'panel', id: h.id };
  if (h.t === 'bend') return { t: 'boundary', id: h.id };
  if (h.t === 'arcpt') return { t: 'arc', id: h.id };
  if (h.t === 'vert') return { t: 'path', id: h.id };
  return { t: h.t, id: h.id };
}
cv.addEventListener('pointermove', (e) => {
  const [sx, sy] = pt(e),
    [wx, wy] = s2w(sx, sy);
  mouse = { x: sx, y: sy, wx, wy };
  if (RH()) showCoords(wx, wy);
  if (flatView() && !(drag && drag.kind === 'pan')) {
    flatMove(sx, sy);
    return;
  }
  if (drag) {
    if (drag.kind === 'pan') {
      view.tx = drag.tx + sx - drag.sx;
      view.ty = drag.ty + sy - drag.sy;
      if (hyp(sx - drag.sx, sy - drag.sy) > 3) {
        drag.click = false;
        view.auto = false;
      }
      draw();
      return;
    }
    if (flatView()) return;
    if (drag.kind === 'marquee') {
      drag.x2 = wx;
      drag.y2 = wy;
      draw();
      return;
    }
    if (drag.kind === 'mic') {
      if (volOn()) {
        // the whole volume moves with it
        const v = proj.mic.vol,
          into = -(room.side || 1);
        let dc = into * (wx - room.xw) - (v.d[0] + v.d[1]) / 2,
          hc = wy - room.yf - (v.h[0] + v.h[1]) / 2;
        dc = Math.max(dc, -v.d[0]);
        hc = Math.max(hc, -v.h[0]);
        if (room.ceil) hc = Math.min(hc, room.H - v.h[1]);
        v.d = [v.d[0] + dc, v.d[1] + dc];
        v.h = [v.h[0] + hc, v.h[1] + hc];
        volCentre();
      } else {
        proj.mic.x = wx;
        proj.mic.y = wy;
        proj.mic.auto = false;
      }
      drag.moved = true;
      micLive();
      return;
    }
    if (drag.kind === 'ceil' && room) {
      let H = wy - room.yf;
      if (snapMode().step) H = Math.round(H / snapMode().step) * snapMode().step;
      proj.mic.ceilH = Math.max(300, H);
      roomUpdate();
      micLive();
      return;
    }
    if (drag.kind === 'wall' && room) {
      let g = room.side * (wx - room.back);
      if (snapMode && snapMode().step) g = Math.round(g / snapMode().step) * snapMode().step;
      proj.mic.gap = Math.max(0, g);
      roomUpdate();
      micLive();
      return;
    }
    if (drag.kind === 'bevel') {
      cv.style.cursor = bevelCursor(drag.bc);
      const { p, F, handle } = drag.bc,
        mx = wx - F.c.x,
        my = wy - F.c.y;
      if (!drag.moved) {
        commit();
        drag.moved = true;
      }
      const cur = { mm: 0, shape: 0, ang: 45, ...(F.bev || {}) }; // a new bevel starts rounded
      if (handle === 'angle' && cur.mm > 0) {
        // along the long face, 1 mm steps: the angle follows from the two lengths
        const b = Math.max(1, Math.min(0.45 * F.L, Math.round(mx * F.ex[0] + my * F.ex[1])));
        cur.ang = Math.max(15, Math.min(75, (Math.atan(cur.mm / b) * 180) / Math.PI));
      } else if (F.mitre) {
        // a mitre's outer corner: inward along the joint's bisector; the size is each face's length, 1 mm steps
        const most = Math.floor(F.mitre.most);
        cur.mm = Math.max(0, Math.min(most, Math.round((mx * F.ey[0] + my * F.ey[1]) * F.mitre.k)));
        setMitreBev(p, F.key, drag.bc.i, cur.mm > 0 ? { mm: cur.mm, shape: cur.shape, ang: 45 } : null);
        drag.bc = { ...drag.bc, F: HG.cornerFrame(p, design.t, drag.bc.i) };
        liveChanged();
        return;
      } else {
        // inward along the board's end, 1 mm steps
        cur.mm = Math.max(0, Math.min(Math.floor(F.T), Math.round(mx * F.ey[0] + my * F.ey[1])));
      }
      p.bev = { ...(p.bev || {}) };
      if (cur.mm > 0) p.bev[F.key] = { mm: cur.mm, shape: cur.shape, ang: cur.ang };
      else delete p.bev[F.key];
      // the two bevels at one end share the board's end: past the meeting point, this one pushes the other back
      const other = F.key[0] + (F.key[1] === '+' ? '-' : '+'),
        ob = p.bev[other];
      if (ob && cur.mm + ob.mm > F.T) {
        const left = Math.floor(F.T - cur.mm);
        if (left > 0) p.bev[other] = { ...ob, mm: left };
        else delete p.bev[other];
      }
      if (!Object.keys(p.bev).length) delete p.bev;
      drag.bc = { ...drag.bc, F: HG.cornerFrame(p, design.t, drag.bc.i) };
      drag.bc.F.c = F.c; // (the square corner stays the reference)
      liveChanged();
      return;
    }
    if (drag.kind === 'pend' || drag.kind === 'bend') {
      const arr = drag.kind === 'pend' ? design.panels : design.boundaries;
      const p = arr.find((q) => q.id === drag.id);
      const other = drag.end === 1 ? { x: p.x2, y: p.y2 } : { x: p.x1, y: p.y1 };
      // ends joined at this corner move together; holding Shift pulls this end loose on its own
      const together = !looseKey(e) && drag.joints.length;
      const excl = new Set([p.id, ...(together ? drag.joints.filter((j) => j.kind === 'pend').map((j) => j.id) : [])]);
      let s = snap(wx, wy, { from: other, exclude: excl, free: e.altKey });
      if (s.kind !== 'corner') s = alignEnd(s, other, excl, { x: wx, y: wy }); // Align: line up with other faces
      if (drag.end === 1) {
        p.x1 = r2(s.x);
        p.y1 = r2(s.y);
      } else {
        p.x2 = r2(s.x);
        p.y2 = r2(s.y);
      }
      const dx = together ? s.x - drag.ex : 0,
        dy = together ? s.y - drag.ey : 0;
      for (const j of drag.joints) {
        const q = (j.kind === 'pend' ? design.panels : design.boundaries).find((r) => r.id === j.id);
        if (!q) continue;
        if (j.end === 1) {
          q.x1 = r2(j.x + dx);
          q.y1 = r2(j.y + dy);
        } else {
          q.x2 = r2(j.x + dx);
          q.y2 = r2(j.y + dy);
        }
      }
      drag.loose = !!(looseKey(e) && drag.joints.length);
      snapInfo = s;
      liveChanged();
      return;
    }
    if (drag.kind === 'arcpt') {
      const g = design.arcs.find((q) => q.id === drag.id);
      if (!g) return;
      if (drag.k === 'm') {
        // bend handle: the arc passes through the cursor
        const s = snap(wx, wy, { noObjects: true });
        g.m = { x: rr2(s.x), y: rr2(s.y) };
      } else {
        const excl = new Set(design.panels.filter((q) => q.arc === g.id).map((q) => q.id));
        const mid0 = arcMid(g),
          s = snap(wx, wy, { exclude: excl, from: drag.k === 'a' ? g.b : g.a, free: e.altKey });
        g[drag.k] = { x: rr2(s.x), y: rr2(s.y) };
        g.m = mid0;
        snapInfo = s; // ends move, the bend stays put
      }
      liveChanged();
      return;
    }
    if (drag.kind === 'arcmove') {
      const g = design.arcs.find((q) => q.id === drag.id);
      if (!g) return;
      const gs = gridStep();
      let dx = Math.round((wx - drag.wx) / gs) * gs,
        dy = Math.round((wy - drag.wy) / gs) * gs;
      if (orthoKey(e)) {
        if (Math.abs(dx) > Math.abs(dy)) dy = 0;
        else dx = 0;
      }
      for (const k of ['a', 'm', 'b']) g[k] = { x: drag.orig[k].x + dx, y: drag.orig[k].y + dy };
      drag.moved = drag.moved || dx || dy;
      liveChanged();
      return;
    }
    if (drag.kind === 'vert') {
      const p = design.paths.find((q) => q.id === drag.id);
      const prev = p.pts[drag.i - 1] || p.pts[drag.i + 1];
      const s = snap(wx, wy, { noObjects: true, from: prev, free: e.shiftKey });
      p.pts[drag.i] = { x: s.x, y: s.y };
      p.auto = false;
      liveChanged();
      return;
    }
    if (drag.kind === 'driver') {
      const d = design.drivers.find((q) => q.id === drag.id),
        before = Math.sign(d.nx * 1e3 + d.ny);
      moveDriverTo(d, wx, wy, true, drag.rel);
      drag.bad = driverHits(d);
      if (!drag.bad) drag.good = { x: d.x, y: d.y, nx: d.nx, ny: d.ny, mount: d.mount ? { ...d.mount } : d.mount };
      if (drag.bad)
        flash(
          `The driver would cut into ${partNames().get(drag.bad.id) || 'a board'} — let go and it returns to the last spot where it fits.`,
        );
      else if (Math.sign(d.nx * 1e3 + d.ny) !== before)
        flash('Basket moved to the other side of the board — the cone now fires the other way.');
      liveChanged();
      return;
    }
    if (drag.kind === 'perp') {
      applyPerp(drag, wx, wy);
      liveChanged();
      return;
    }
    if (drag.kind === 'move') {
      const g = gridStep();
      let dx = Math.round((wx - drag.wx) / g) * g,
        dy = Math.round((wy - drag.wy) / g) * g;
      if (orthoKey(e)) {
        if (Math.abs(dx) > Math.abs(dy)) dy = 0;
        else dx = 0;
      }
      const o = drag.orig;
      // faces snap onto faces: a moved board's outline lines up, across and up, with the other boards' outlines
      // (its bottom face lands on a shelf's top face, its side flush with a wall) when within 10 px
      {
        const ids = new Set(sel.filter((q) => q.t === 'panel').map((q) => q.id));
        if (ids.size) {
          const mine = o.panels.filter((q) => ids.has(q.id)).flatMap((q) => HG.panelOutline(q, design.t)),
            theirs = design.panels.filter((q) => !ids.has(q.id) && !q.arc).flatMap((q) => HG.panelOutline(q, design.t)),
            rx = wx - drag.wx,
            ry = wy - drag.wy,
            tol = 10 / view.k;
          const near = (k, raw) => {
            let best = null;
            for (const m of mine)
              for (const t of theirs) {
                const d = t[k] - (m[k] + raw);
                if (Math.abs(d) < tol && (!best || Math.abs(d) < Math.abs(best))) best = d;
              }
            return best == null ? null : raw + best;
          };
          const sx2 = near('x', rx),
            sy2 = near('y', ry);
          if (sx2 != null && !(orthoKey(e) && dx === 0)) dx = sx2;
          if (sy2 != null && !(orthoKey(e) && dy === 0)) dy = sy2;
        }
      }
      for (const s of sel) {
        if (s.t === 'arc') {
          const p = (design.arcs || []).find((q) => q.id === s.id),
            q = (o.arcs || []).find((q) => q.id === s.id);
          if (p && q) for (const k of ['a', 'm', 'b']) p[k] = { x: q[k].x + dx, y: q[k].y + dy };
        }
        if (s.t === 'panel') {
          const p = design.panels.find((q) => q.id === s.id),
            q = o.panels.find((q) => q.id === s.id);
          if (p && q) {
            p.x1 = q.x1 + dx;
            p.x2 = q.x2 + dx;
            p.y1 = q.y1 + dy;
            p.y2 = q.y2 + dy;
          }
        }
        if (s.t === 'boundary') {
          const p = design.boundaries.find((q) => q.id === s.id),
            q = o.boundaries.find((q) => q.id === s.id);
          if (p && q) {
            p.x1 = q.x1 + dx;
            p.x2 = q.x2 + dx;
            p.y1 = q.y1 + dy;
            p.y2 = q.y2 + dy;
          }
        }
        if (s.t === 'path') {
          const p = design.paths.find((q) => q.id === s.id),
            q = o.paths.find((q) => q.id === s.id);
          if (p && q) {
            p.pts = q.pts.map((v) => ({ x: v.x + dx, y: v.y + dy }));
            if (dx || dy) p.auto = false;
          }
        }
        if (s.t === 'driver') {
          const p = design.drivers.find((q) => q.id === s.id),
            q = o.drivers.find((q) => q.id === s.id);
          if (p && q) {
            p.x = q.x + dx;
            p.y = q.y + dy;
            if (!sel.some((t) => t.t === 'panel' && p.mount && t.id === p.mount.pid)) mountDriver(p);
          }
        }
      }
      drag.moved = drag.moved || dx || dy;
      liveChanged();
      return;
    }
  }
  if (RH() && cmdWantsPoint()) {
    const p = cmdPoint(wx, wy);
    cmd.cur = p;
    snapInfo = p;
    if (cmd.step.live) cmd.step.live(p);
    cv.style.cursor = 'crosshair';
    draw();
    return;
  }
  if (draft) {
    if (draft.kind === 'panel' || draft.kind === 'boundary') {
      let s = snap(wx, wy, { from: { x: draft.x1, y: draft.y1 }, free: e.shiftKey });
      if (s.kind !== 'corner') s = alignEnd(s, { x: draft.x1, y: draft.y1 }, null, { x: wx, y: wy }); // Align
      draft.x2 = s.x;
      draft.y2 = s.y;
      snapInfo = s;
      draw();
      return;
    }
    if (draft.kind === 'box') {
      const s = snap(wx, wy, { noObjects: true });
      draft.x2 = s.x;
      draft.y2 = s.y;
      draw();
      return;
    }
    if (draft.kind === 'boxon') {
      const p = design.panels.find((q) => q.id === draft.id);
      if (p) {
        const L = hyp(p.x2 - p.x1, p.y2 - p.y1) || 1,
          d = ((wx - p.x1) * -(p.y2 - p.y1) + (wy - p.y1) * (p.x2 - p.x1)) / L, // how far square off the board
          face = (p.t || design.t) / 2,
          step = gridStep(),
          inside = Math.max(step, Math.round((Math.abs(d) - face - design.t) / step) * step); // the inside, on the grid
        draft.side = d < 0 ? -1 : 1;
        draft.d = inside + face + design.t;
      }
      draw();
      return;
    }
    if (draft.kind === 'arc') {
      if (draft.stage === 1) {
        const s = snap(wx, wy, { from: draft.a, free: e.shiftKey });
        draft.b = { x: s.x, y: s.y };
        snapInfo = s;
      } else {
        const s = snap(wx, wy, { noObjects: true });
        draft.m = { x: s.x, y: s.y };
      }
      draw();
      return;
    }
    if (draft.kind === 'path') {
      const s = snap(wx, wy, { noObjects: true, from: draft.pts[draft.pts.length - 1], free: e.shiftKey });
      draft.cur = s;
      draw();
      return;
    }
  }
  if (tool === 'panel' || tool === 'boundary' || tool === 'fabric')
    snapInfo = draft ? snap(wx, wy) : alignStart(snap(wx, wy), { x: wx, y: wy });
  else snapInfo = null;
  const h = tool === 'select' ? hit(wx, wy) : null;
  hover = h;
  const bc = tool === 'select' ? boardCornerAt(sx, sy) : null;
  cv.style.cursor = bc ? bevelCursor(bc) : cursorFor(h);
  draw();
});
/** a bevel handle's cursor: on the corner and the size's dot, a two-way arrow at 45° to the board, pointing at the
 *  corner (on a level board, a diagonal); on the angle's dot, the ordinary pointer */
function bevelCursor(bc) {
  if (bc.handle === 'angle') return 'default';
  const d = bc.F.mitre ? bc.F.ey : [bc.F.ex[0] + bc.F.ey[0], bc.F.ex[1] + bc.F.ey[1]], // (a mitre's: its bisector)
    [x0, y0] = w2s(0, 0),
    [x1, y1] = w2s(d[0], d[1]),
    a = ((Math.atan2(y1 - y0, x1 - x0) * 180) / Math.PI + 180) % 180, // 0..180 on screen
    k = Math.round(a / 45) % 4;
  return ['ew-resize', 'nwse-resize', 'ns-resize', 'nesw-resize'][k];
}
cv.addEventListener('pointerleave', () => {
  if (drag) return;
  mouse.out = true;
  hover = null;
  draw();
});
cv.addEventListener('pointerup', (e) => {
  if (flatDrag) return flatUp();
  if (e.button === 0 && !(cmd && cmd.step)) rh.dist = rh.ang = null; // a typed distance / angle lasts for one point
  if (drag && drag.kind === 'ceil') {
    drag = null;
    cv.style.cursor = '';
    simulate();
    saveProject();
    draw();
    return;
  }
  if (drag && drag.kind === 'wall') {
    drag = null;
    cv.style.cursor = '';
    simulate();
    saveProject();
    draw();
    return;
  }
  if (drag && drag.kind === 'mic') {
    drag = null;
    if (micMoved) {
      cancelAnimationFrame(micMoved);
      micMoved = 0;
    }
    simulate();
    saveProject();
    draw();
    return;
  }
  if (drag) {
    if (drag.kind === 'marquee' && drag.rhino) rhMarquee(drag);
    else if (drag.kind === 'marquee') {
      const x0 = Math.min(drag.wx, drag.x2),
        x1 = Math.max(drag.wx, drag.x2),
        y0 = Math.min(drag.wy, drag.y2),
        y1 = Math.max(drag.wy, drag.y2);
      const inside = (x, y) => x >= x0 && x <= x1 && y >= y0 && y <= y1;
      sel = [];
      design.panels.forEach((p) => {
        if (inside(p.x1, p.y1) && inside(p.x2, p.y2)) sel.push({ t: 'panel', id: p.id });
      });
      design.boundaries.forEach((p) => {
        if (inside(p.x1, p.y1) && inside(p.x2, p.y2)) sel.push({ t: 'boundary', id: p.id });
      });
      design.paths.forEach((p) => {
        if (p.pts.every((q) => inside(q.x, q.y))) sel.push({ t: 'path', id: p.id });
      });
      design.drivers.forEach((p) => {
        if (inside(p.x, p.y)) sel.push({ t: 'driver', id: p.id });
      });
      refreshSide();
    } else if (drag.kind === 'move' && !drag.moved) {
      undo.pop();
    } else if (drag.kind === 'arcmove' && !drag.moved) {
      undo.pop();
    } else if (drag.kind === 'arcpt' || drag.kind === 'arcmove') {
      changed();
    } else if (drag.kind === 'perp' && !drag.moved) {
      undo.pop();
    } else if (drag.kind === 'driver' && drag.bad) {
      const d = design.drivers.find((q) => q.id === drag.id);
      if (d && drag.good) Object.assign(d, drag.good);
      drag = null;
      changed();
      flash('Moved back to the last position where the driver fits.');
      return;
    } else if (drag.kind === 'pan' && drag.button === 2 && drag.click) {
      const [sx, sy] = pt(e);
      drag = null;
      if (RH()) rhRightClick(sx, sy);
      else openJointMenu(sx, sy);
      return;
    } else if (
      drag.kind === 'driver' ||
      drag.kind === 'move' ||
      (drag.kind === 'bevel' && drag.moved) ||
      drag.kind === 'pend' ||
      drag.kind === 'vert' ||
      drag.kind === 'bend' ||
      drag.kind === 'perp'
    ) {
      if (drag.kind === 'vert' && design.autoCenter) {
        /* keep manual position */
      }
      changed();
    }
    drag = null;
    snapInfo = null;
    draw();
    return;
  }
  if (draft && (draft.kind === 'panel' || draft.kind === 'boundary') && draft.down) {
    draft.down = false;
    if (hyp(draft.x2 - draft.x1, draft.y2 - draft.y1) > 4 / view.k) finishLine();
    draw();
    return;
  }
  if (draft && draft.kind === 'boxon') {
    const boards = boxOnBoards(draft);
    draft = null;
    if (boards) {
      commit();
      const ids = boards.map((b) => {
        const id = nid();
        design.panels.push({ id, x1: r1(b.x1), y1: r1(b.y1), x2: r1(b.x2), y2: r1(b.y2) });
        return id;
      });
      sel = [{ t: 'panel', id: ids[2] }]; // the far board: the box's inside sizes show, to type into
      changed();
    }
    draw();
    return;
  }
  if (draft && draft.kind === 'box') {
    const x0 = Math.min(draft.x1, draft.x2),
      x1 = Math.max(draft.x1, draft.x2),
      y0 = Math.min(draft.y1, draft.y2),
      y1 = Math.max(draft.y1, draft.y2);
    draft = null;
    addBoxShell(x0, y0, x1, y1);
    draw();
  }
});
/** the straight board under a point, for the Box tool to build on */
function boxBase(wx, wy) {
  return (
    design.panels.find(
      (p) =>
        !p.arc &&
        !p.fabric &&
        HG.pointInQuad(HG.panelQuad({ ...p, t: (p.t || design.t) + 4 / view.k }, design.t), wx, wy),
    ) || null
  );
}
/** the three boards that make a box on board draft.id, reaching draft.d from its centre-line to the box's outside on
 *  side draft.side: two square to it that cap its ends (an upright baffle gets a top and bottom over its ends, a
 *  level board gets uprights over its ends), and the far one fitted between those. null: too small */
function boxOnBoards(d) {
  const p = design.panels.find((q) => q.id === d.id);
  if (!p) return null;
  const L = hyp(p.x2 - p.x1, p.y2 - p.y1) || 1,
    t = design.t,
    h = t / 2,
    face = (p.t || t) / 2,
    D = d.d;
  if (!(D - face - t >= t && L > 3 * t)) return null;
  const ux = (p.x2 - p.x1) / L,
    uy = (p.y2 - p.y1) / L,
    nx = -uy * d.side,
    ny = ux * d.side,
    at = (a, b) => [p.x1 + ux * a + nx * b, p.y1 + uy * a + ny * b],
    board = (from, to) => {
      const [x1, y1] = at(...from),
        [x2, y2] = at(...to);
      return { x1, y1, x2, y2 };
    };
  return [board([-h, -face], [-h, D]), board([L + h, -face], [L + h, D]), board([0, D - h], [L, D - h])];
}
/** four boards inside the outline x0..x1, y0..y1 (the box tool and the Rectangle command); false if it is too small */
function addBoxShell(x0, y0, x1, y1) {
  if (!(x1 - x0 > 3 * design.t && y1 - y0 > 3 * design.t)) return false;
  commit();
  const t = design.t,
    h = t / 2;
  const add = (a, b, c, d) => design.panels.push({ id: nid(), x1: a, y1: b, x2: c, y2: d });
  add(x0, y0 + h, x1, y0 + h);
  add(x0, y1 - h, x1, y1 - h);
  add(x0 + h, y0 + t, x0 + h, y1 - t);
  add(x1 - h, y0 + t, x1 - h, y1 - t);
  changed();
  return true;
}
cv.addEventListener('dblclick', (e) => {
  const [sx, sy] = pt(e),
    [wx, wy] = s2w(sx, sy);
  if (tool === 'select') {
    // a bevel: double-click switches it between straight and round
    const bc = boardCornerAt(sx, sy);
    if (bc && bc.cut) {
      const b = bc.p.bev[bc.F.key],
        nb = { ...b, shape: (b.shape == null ? 1 : b.shape) >= 0.5 ? 0 : 1 };
      commit();
      if (bc.F.mitre) setMitreBev(bc.p, bc.F.key, bc.i, nb);
      else bc.p.bev = { ...bc.p.bev, [bc.F.key]: nb };
      changed();
      return;
    }
  }
  if (tool === 'path' && draft) {
    finishPath();
    return;
  }
  if (tool === 'select') {
    const h = hit(wx, wy);
    if (h && h.t === 'path') {
      commit();
      const p = design.paths.find((q) => q.id === h.id);
      const n = nearestOnSeg(wx, wy, p.pts[h.seg - 1], p.pts[h.seg]);
      p.pts.splice(h.seg, 0, { x: Math.round(n.x), y: Math.round(n.y) });
      changed();
    }
  }
});
cv.addEventListener(
  'wheel',
  (e) => {
    e.preventDefault();
    const [sx, sy] = pt(e),
      [wx, wy] = s2w(sx, sy);
    const f = Math.exp(-e.deltaY * 0.0015);
    view.k = clamp(view.k * f, 0.03, 20);
    view.auto = false;
    view.tx = sx - MX() * wx * view.k;
    view.ty = sy + wy * view.k;
    draw();
  },
  { passive: false },
);

function finishLine() {
  const d = draft;
  draft = null;
  if (hyp(d.x2 - d.x1, d.y2 - d.y1) < 5) return;
  commit();
  if (d.kind === 'boundary') {
    design.boundaries.push({ id: nid(), x1: d.x1, y1: d.y1, x2: d.x2, y2: d.y2 });
    changed();
    return;
  }
  let { x1, y1, x2, y2 } = d;
  if (align !== 'center') {
    // drawn line is a face: shift centre-line by t/2 to the chosen side
    const L = hyp(x2 - x1, y2 - y1),
      nx = -(y2 - y1) / L,
      ny = (x2 - x1) / L,
      s = ((align === 'left' ? 1 : -1) * design.t) / 2;
    x1 += nx * s;
    x2 += nx * s;
    y1 += ny * s;
    y2 += ny * s;
  }
  const p = { id: nid(), x1: r1(x1), y1: r1(y1), x2: r1(x2), y2: r1(y2), ...(d.fabric ? { fabric: true } : {}) };
  design.panels.push(p);
  sel = [{ t: 'panel', id: p.id }];
  changed();
}
const r1 = (v) => Math.round(v * 10) / 10;
function finishPath() {
  const d = draft;
  draft = null;
  if (!d || d.pts.length < 2) {
    draw();
    return;
  }
  commit();
  const p = { id: nid(), name: nextPathName(), pts: d.pts, loss: 1 };
  if (design.autoCenter) centerPath(p);
  design.paths.push(p);
  sel = [{ t: 'path', id: p.id }];
  changed();
}
function nearestPanel(wx, wy) {
  let best = null;
  for (const p of design.panels) {
    const n = nearestOnSeg(wx, wy, { x: p.x1, y: p.y1 }, { x: p.x2, y: p.y2 });
    const d = hyp(n.x - wx, n.y - wy);
    if (!best || d < best.d) best = { p, n, d };
  }
  return best;
}
// rel: when dragging, +1 if the pointer holds the basket side, -1 if it holds the cone side. Pulling the pointer
// clearly across the board puts the basket (and magnet) on that side, flipping which way the cone fires.
function moveDriverTo(d, wx, wy, keepFacing, rel) {
  let b = nearestPanel(wx, wy);
  if (!b) {
    d.x = wx;
    d.y = wy;
    return;
  }
  // while dragging, stay on the current board unless the pointer is clearly nearer another one
  const own = rel && d.mount && design.panels.find((q) => q.id === d.mount.pid);
  if (own && b.p.id !== own.id) {
    const n = nearestOnSeg(wx, wy, { x: own.x1, y: own.y1 }, { x: own.x2, y: own.y2 }),
      dOwn = hyp(n.x - wx, n.y - wy);
    if (dOwn < 2.5 * b.d + (own.t || design.t) * 3) b = { p: own, n, d: dOwn };
  }
  const p = b.p,
    L = hyp(p.x2 - p.x1, p.y2 - p.y1) || 1,
    nx = -(p.y2 - p.y1) / L,
    ny = (p.x2 - p.x1) / L;
  // along the board it steps by the grid (the selected units), counted from the board's end; near the middle of the
  // board it locks to the middle (within 1.5", or 18 px when zoomed far out)
  const mid = { x: (p.x1 + p.x2) / 2, y: (p.y1 + p.y2) / 2 };
  if (hyp(b.n.x - mid.x, b.n.y - mid.y) < Math.max(38.1, 18 / view.k)) b = { ...b, n: mid };
  else {
    const L = hyp(p.x2 - p.x1, p.y2 - p.y1) || 1,
      s0 = (b.n.x - p.x1) * ((p.x2 - p.x1) / L) + (b.n.y - p.y1) * ((p.y2 - p.y1) / L),
      st = Math.max(0, Math.min(L, Math.round(s0 / gridStep()) * gridStep()));
    b = { ...b, n: { x: p.x1 + ((p.x2 - p.x1) / L) * st, y: p.y1 + ((p.y2 - p.y1) / L) * st } };
  }
  d.x = r1(b.n.x);
  d.y = r1(b.n.y);
  if (keepFacing) {
    const s = Math.sign(nx * d.nx + ny * d.ny) || 1;
    d.nx = nx * s;
    d.ny = ny * s;
    if (rel) {
      const sd = (wx - b.n.x) * nx + (wy - b.n.y) * ny; // pointer's side of the board
      if (Math.abs(sd) > (p.t || design.t) / 2 + 10 / view.k) {
        const basket = Math.sign(sd) * rel;
        d.nx = -nx * basket;
        d.ny = -ny * basket;
      }
    }
  } else {
    const s = Math.sign((wx - b.n.x) * nx + (wy - b.n.y) * ny) || 1;
    d.nx = nx * s;
    d.ny = ny * s;
  }
  mountDriver(d);
}
// A driver is attached to the board it sits on: {pid, f = fraction along the board, side = which face it fires from}.
// Its position is re-derived from that board after every edit, so moving or re-sizing the baffle carries the driver.
function mountDriver(d) {
  let best = null;
  for (const p of design.panels) {
    const n = nearestOnSeg(d.x, d.y, { x: p.x1, y: p.y1 }, { x: p.x2, y: p.y2 });
    const dd = hyp(n.x - d.x, n.y - d.y);
    if (!best || dd < best.d) best = { p, n, d: dd };
  }
  if (!best || best.d > (best.p.t || design.t) * 0.75 + 2) {
    d.mount = null;
    return;
  }
  const p = best.p,
    L = hyp(p.x2 - p.x1, p.y2 - p.y1) || 1,
    nx = -(p.y2 - p.y1) / L,
    ny = (p.x2 - p.x1) / L;
  d.mount = {
    pid: p.id,
    f: clamp(hyp(best.n.x - p.x1, best.n.y - p.y1) / L, 0, 1),
    side: Math.sign(nx * d.nx + ny * d.ny) || 1,
  };
}
function syncDrivers() {
  for (const d of design.drivers) {
    if (d.mount === undefined) mountDriver(d); // older designs and presets: attach once
    if (!d.mount) continue;
    const p = design.panels.find((q) => q.id === d.mount.pid);
    if (!p) {
      d.mount = null;
      continue;
    }
    const L = hyp(p.x2 - p.x1, p.y2 - p.y1) || 1,
      nx = -(p.y2 - p.y1) / L,
      ny = (p.x2 - p.x1) / L,
      w = d.mount.was; // the board's ends when the driver was last placed on it
    if (w) {
      // one end of the board moved (a board stretched or shrunk by its neighbour, or its end dragged): the driver keeps
      // its distance from the end that stayed put, so it stays where it is. A board moved whole carries it along.
      const m1 = hyp(p.x1 - w[0], p.y1 - w[1]) > 0.01,
        m2 = hyp(p.x2 - w[2], p.y2 - w[3]) > 0.01,
        L0 = hyp(w[2] - w[0], w[3] - w[1]) || 1;
      if (m1 !== m2) d.mount.f = clamp(m2 ? (d.mount.f * L0) / L : 1 - ((1 - d.mount.f) * L0) / L, 0, 1);
    }
    d.mount.was = [p.x1, p.y1, p.x2, p.y2];
    d.x = Math.round((p.x1 + (p.x2 - p.x1) * d.mount.f) * 100) / 100;
    d.y = Math.round((p.y1 + (p.y2 - p.y1) * d.mount.f) * 100) / 100;
    d.nx = nx * d.mount.side;
    d.ny = ny * d.mount.side;
  }
}
/** the driver whose drawing covers a point, or null */
function driverAt(wx, wy) {
  return (
    design.drivers.find((d) => {
      const loc = driverLocal(d);
      return (
        hyp(d.x - wx, d.y - wy) < 16 / view.k ||
        (loc.outline
          ? inPoly(driverWorld(d, loc.outline), wx, wy)
          : [loc.flange, loc.basket, loc.magnet, loc.cone].some((a) => HG.pointInQuad(driverWorld(d, a), wx, wy)))
      );
    }) || null
  );
}
/** a new driver on the board nearest a point, facing as the View switch says (not yet in the design), or null */
function newDriverAt(wx, wy) {
  const b = nearestPanel(wx, wy);
  if (!b || b.d > 120 / view.k + design.t) return null;
  const d = { id: -1, x: 0, y: 0, nx: 1, ny: 0, key: design.driverKey, n: 1, wiring: 'parallel' };
  moveDriverTo(d, wx, wy, false);
  // on an upright board it fires out the cabinet's front, which the View switch puts on screen: left in the Left view,
  // right in the Right view (design -x either way), whichever side was pointed at. F flips it.
  if (Math.abs(d.nx) > Math.abs(d.ny) && d.nx > 0) {
    d.nx = -d.nx;
    d.ny = -d.ny;
    mountDriver(d);
  }
  return d;
}
function placeDriver(wx, wy) {
  const d = newDriverAt(wx, wy);
  if (!d) {
    flash('Drop it on (or next to) a board to mount the driver.');
    return;
  }
  commit();
  d.id = nid();
  design.drivers.push(d);
  sel = [{ t: 'driver', id: d.id }];
  changed();
}
// ---- the driver button beside the search box: drag it onto a board to mount the picked driver. While it is over a
// board the driver shows there faded (dropGhost, painted by draw()); dropped on a driver already there, that one is
// selected instead. The tool in hand stays as it is.
let dropGhost = null;
/** the point of the drawing under a pointer at page (x, y), or null when it is not over the drawing */
function dropPoint(x, y) {
  const r = cv.getBoundingClientRect();
  return x >= r.left && x <= r.right && y >= r.top && y <= r.bottom ? s2w(x - r.left, y - r.top) : null;
}
/** show the dragged driver at page (x, y): the tag under the pointer, and faded on the board it would go on */
function dragDriverTo(tag, x, y) {
  tag.style.left = x + 12 + 'px';
  tag.style.top = y + 12 + 'px';
  const w = dropPoint(x, y);
  dropGhost = w && !driverAt(...w) ? newDriverAt(...w) : null;
  draw();
}
function driverTag() {
  const tag = document.createElement('div'),
    s = specOf(design.driverKey);
  tag.className = 'drvtag';
  tag.textContent = s ? label(s) : 'Driver';
  document.body.appendChild(tag);
  return tag;
}
function dropDriver(tag, x, y) {
  tag.remove();
  dropGhost = null;
  const w = dropPoint(x, y);
  if (!w) return draw();
  const there = driverAt(...w);
  if (there) {
    sel = [{ t: 'driver', id: there.id }];
    refreshSide();
    return draw();
  }
  placeDriver(...w);
  draw();
}
$('drvDrag').addEventListener('pointerdown', (e) => {
  if (e.button !== 0) return;
  e.preventDefault();
  if (!specOf(design.driverKey)) {
    flash('Pick a driver first, then drag it onto a board.');
    return;
  }
  const tag = driverTag();
  dragDriverTo(tag, e.clientX, e.clientY);
  const move = (ev) => dragDriverTo(tag, ev.clientX, ev.clientY);
  const up = (ev) => {
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', up);
    window.removeEventListener('pointercancel', up);
    if (ev.type === 'pointercancel') {
      tag.remove();
      dropGhost = null;
      draw();
    } else dropDriver(tag, ev.clientX, ev.clientY);
  };
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', up);
  window.addEventListener('pointercancel', up);
});

// ---- typing into a hole-gap label: the distance from that end of the board to the edge of the driver's cutout
function editGap(g) {
  const d = g.kind === 'in' || g.kind === 'len' ? null : design.drivers.find((q) => q.id === g.id),
    p = d && d.mount && design.panels.find((q) => q.id === d.mount.pid);
  if (!p && !d && g.kind !== 'in' && g.kind !== 'len') return;
  const inp = document.createElement('input'),
    host = $('vp2d'),
    hr = host.getBoundingClientRect(),
    cr = cv.getBoundingClientRect(),
    bare = unit() === 'in' ? 'inches' : 'mm';
  // sits exactly over the label, with its text selected; it only grows (to the right) once the text outgrows it
  inp.className = 'gapedit';
  inp.value = g.text || '';
  inp.title = `Type a distance: 2, 2.5", 1 1/2 in, 60 mm, 6 cm… (no unit: ${bare})`;
  Object.assign(inp.style, {
    left: cr.left - hr.left + g.x + 'px',
    top: cr.top - hr.top + g.y + 'px',
    width: g.w + 'px',
  });
  host.appendChild(inp);
  const fit = () => {
    ctx.font = `600 11px ${C.font}`;
    inp.style.width = Math.max(g.w, ctx.measureText(inp.value).width + 12) + 'px';
  };
  inp.addEventListener('input', fit);
  setTimeout(() => {
    inp.focus();
    inp.select();
  }, 0);
  let done = false;
  const finish = (ok) => {
    if (done) return;
    done = true;
    const txt = inp.value.trim(),
      v = parseLen(txt);
    inp.remove();
    if (!ok || !txt) return;
    if (!isFinite(v)) {
      flash(`Couldn't read "${txt}". Try 2, 2.5", 1 1/2 in, 60 mm or 6 cm.`);
      return;
    }
    if (g.kind === 'in') return setInside(g, v);
    if (g.kind === 'zgap') return setZGap(g, v);
    if (g.kind === 'len') return setPanelLen(g, v);
    const L = hyp(p.x2 - p.x1, p.y2 - p.y1) || 1,
      r = driverDims(d.key).cutout / 2,
      s = g.end === 0 ? v + r : L - r - v; // where the driver's middle goes along the board
    commit();
    d.mount.f = clamp(s / L, 0, 1);
    d.x = r1(p.x1 + (p.x2 - p.x1) * d.mount.f);
    d.y = r1(p.y1 + (p.y2 - p.y1) * d.mount.f);
    changed();
  };
  inp.addEventListener('keydown', (e) => {
    e.stopPropagation(); // the app's own keys (F, numbers…) stay out of the box
    if (e.key === 'Enter') finish(true);
    else if (e.key === 'Escape') finish(false);
  });
  inp.addEventListener('blur', () => finish(true));
}

// ---- square boxes: four straight boards, two level and two upright, closing a rectangle. Their inside width and
// height show (and can be typed) while one of the four is selected.
/** every such box: {L, R, B, T: the boards, x0, x1, y0, y1: the inside} */
function squareBoxes() {
  const ps = design.panels.filter((p) => !p.arc && !p.fabric),
    up = ps.filter((p) => Math.abs(p.x1 - p.x2) < 0.5 && Math.abs(p.y1 - p.y2) > 1),
    lev = ps.filter((p) => Math.abs(p.y1 - p.y2) < 0.5 && Math.abs(p.x1 - p.x2) > 1),
    th = (p) => (p.t || design.t) / 2,
    span = (p, a, b, k) => Math.min(p[k + 1], p[k + 2]) <= a + 1 && Math.max(p[k + 1], p[k + 2]) >= b - 1,
    out = [];
  if (up.length > 30 || lev.length > 30) return out;
  for (const L of up)
    for (const R of up) {
      if (R.x1 <= L.x1) continue;
      const x0 = L.x1 + th(L),
        x1 = R.x1 - th(R);
      if (x1 - x0 < 1) continue;
      for (const B of lev)
        for (const T of lev) {
          if (T.y1 <= B.y1) continue;
          const y0 = B.y1 + th(B),
            y1 = T.y1 - th(T);
          if (y1 - y0 < 1) continue;
          if (!span(B, x0, x1, 'x') || !span(T, x0, x1, 'x') || !span(L, y0, y1, 'y') || !span(R, y0, y1, 'y'))
            continue;
          // the smallest box only: no other board of the four kinds sits between these
          out.push({ L, R, B, T, x0, x1, y0, y1 });
        }
    }
  // keep the tightest box for each board set (nested combinations are larger)
  return out.filter(
    (b) =>
      !out.some(
        (o) =>
          o !== b &&
          o.x0 >= b.x0 - 0.5 &&
          o.x1 <= b.x1 + 0.5 &&
          o.y0 >= b.y0 - 0.5 &&
          o.y1 <= b.y1 + 0.5 &&
          (o.x1 - o.x0) * (o.y1 - o.y0) < (b.x1 - b.x0) * (b.y1 - b.y0) - 1,
      ),
  );
}
const holdsDriver = (p) => design.drivers.some((d) => d.mount && d.mount.pid === p.id);
/** type a new inside width ('w') or height ('h') for the square box of boards g.ids: the board that moves is the far
 *  one (not the one carrying a driver), and the boards running into it stretch or shrink with it */
function setInside(g, v) {
  const b = squareBoxes().find(
    (q) => q.L.id === g.ids.L && q.R.id === g.ids.R && q.B.id === g.ids.B && q.T.id === g.ids.T,
  );
  if (!b || !(v > design.t)) {
    if (b) flash('Too small for a box.');
    return;
  }
  const W = g.axis === 'w',
    delta = v - (W ? b.x1 - b.x0 : b.y1 - b.y0),
    [lo, hi] = W ? [b.L, b.R] : [b.B, b.T],
    moveHi = !holdsDriver(hi) || holdsDriver(lo),
    mover = moveHi ? hi : lo,
    sign = moveHi ? 1 : -1,
    k = W ? 'x' : 'y',
    old = mover[k + 1],
    cross = W ? [b.B, b.T] : [b.L, b.R];
  commit();
  mover[k + 1] += sign * delta;
  mover[k + 2] += sign * delta;
  for (const p of cross) {
    // the end of each crossing board nearer the moved board goes with it
    const e = Math.abs(p[k + 1] - old) < Math.abs(p[k + 2] - old) ? 1 : 2;
    p[k + e] += sign * delta;
  }
  changed();
}

/** type a board's outside (g.end 'out') or inside ('in') length. A side of a square box moves the way the box's inside
 *  sizes do (the far board, the others stretching to it); any other board grows or shrinks at its end point. */
function setPanelLen(g, v) {
  const p = design.panels.find((q) => q.id === g.id);
  if (!p) return;
  const L = hyp(p.x2 - p.x1, p.y2 - p.y1) || 1,
    inn = panelInside(p),
    now = g.end === 'in' && inn ? inn.s1 - inn.s0 : L,
    delta = v - now;
  if (!(L + delta > design.t)) {
    flash('Too short for a board.');
    return;
  }
  const level = Math.abs(p.y1 - p.y2) < 0.5,
    b = squareBoxes().find((q) => (level ? [q.B, q.T] : [q.L, q.R]).includes(p));
  if (b) {
    const axis = level ? 'w' : 'h',
      cur = level ? b.x1 - b.x0 : b.y1 - b.y0;
    return setInside({ axis, ids: { L: b.L.id, R: b.R.id, B: b.B.id, T: b.T.id } }, cur + delta);
  }
  commit(); // (a driver on it keeps its place: syncDrivers)
  p.x2 = r1(p.x2 + ((p.x2 - p.x1) / L) * delta);
  p.y2 = r1(p.y2 + ((p.y2 - p.y1) / L) * delta);
  changed();
}

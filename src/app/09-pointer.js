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
  if (micOn() && !danceOn() && e.button === 0) {
    const [mx, my] = w2s(proj.mic.x, proj.mic.y);
    if (Math.hypot(sx - mx, sy - (my + 6)) < 15) {
      drag = { kind: 'mic', moved: false };
      draw();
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
    const s = snap(wx, wy);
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
    if (drag.kind === 'pend' || drag.kind === 'bend') {
      const arr = drag.kind === 'pend' ? design.panels : design.boundaries;
      const p = arr.find((q) => q.id === drag.id);
      const other = drag.end === 1 ? { x: p.x2, y: p.y2 } : { x: p.x1, y: p.y1 };
      // ends joined at this corner move together; holding Shift pulls this end loose on its own
      const together = !looseKey(e) && drag.joints.length;
      const excl = new Set([p.id, ...(together ? drag.joints.filter((j) => j.kind === 'pend').map((j) => j.id) : [])]);
      const s = snap(wx, wy, { from: other, exclude: excl, free: e.altKey });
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
      const s = snap(wx, wy, { from: { x: draft.x1, y: draft.y1 }, free: e.shiftKey });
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
  if (tool === 'panel' || tool === 'boundary' || tool === 'fabric') snapInfo = snap(wx, wy);
  else snapInfo = null;
  const h = tool === 'select' ? hit(wx, wy) : null;
  hover = h;
  cv.style.cursor = cursorFor(h);
  draw();
});
cv.addEventListener('pointerleave', () => {
  if (drag) return;
  mouse.out = true;
  hover = null;
  draw();
});
cv.addEventListener('pointerup', (e) => {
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
      ny = (p.x2 - p.x1) / L;
    d.x = Math.round((p.x1 + (p.x2 - p.x1) * d.mount.f) * 100) / 100;
    d.y = Math.round((p.y1 + (p.y2 - p.y1) * d.mount.f) * 100) / 100;
    d.nx = nx * d.mount.side;
    d.ny = ny * d.mount.side;
  }
}
function placeDriver(wx, wy) {
  const b = nearestPanel(wx, wy);
  if (!b || b.d > 120 / view.k + design.t) {
    flash('Click on (or next to) a board to mount the driver.');
    return;
  }
  commit();
  const d = { id: nid(), x: 0, y: 0, nx: 1, ny: 0, key: design.driverKey, n: 1, wiring: 'parallel' };
  moveDriverTo(d, wx, wy, false);
  design.drivers.push(d);
  sel = [{ t: 'driver', id: d.id }];
  changed();
}

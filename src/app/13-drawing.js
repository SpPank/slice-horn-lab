// src/app/13-drawing.js: Painting the side view: boards, grid, dimensions, paths, drivers (cone outlines, compression
// drivers and horns), arcs, the draft line, the status line; part roles and names.
// One of the app's parts: build.js joins src/app/*.js in order inside one function, so they share one scope.

// ---------------------------------------------------------------- drawing the board
let regionImg = null;
function pathColor(i) {
  const hues = [C.air, '#8a5cc7', '#c27c0e', '#2b8a3e', '#c2255c'];
  return hues[i % hues.length];
}
function buildRegionImg() {
  if (!A || !A.g) return null;
  const g = A.g,
    off = document.createElement('canvas');
  off.width = g.nx;
  off.height = g.ny;
  const octx = off.getContext('2d'),
    img = octx.createImageData(g.nx, g.ny);
  const colOf = new Map();
  A.regions.forEach((r, l) => {
    if (!r) return;
    if (r.kind === 'chamber') colOf.set(l, r.unused ? [...rgbArr(C.muted), 34] : [...rgbArr(C.chamber), 46]);
    else {
      const pi = A.paths.findIndex((p) => p.label === l);
      colOf.set(l, [...rgbArr(pathColor(Math.max(0, pi))), 46]);
    }
  });
  for (let j = 0; j < g.ny; j++)
    for (let i = 0; i < g.nx; i++) {
      const l = g.lab[j * g.nx + i];
      const c = colOf.get(l);
      if (!c) continue;
      const o = ((g.ny - 1 - j) * g.nx + i) * 4;
      img.data[o] = c[0];
      img.data[o + 1] = c[1];
      img.data[o + 2] = c[2];
      img.data[o + 3] = c[3];
    }
  octx.putImageData(img, 0, 0);
  return off;
}
function draw() {
  const W = view.w,
    H = view.h;
  ctx.setTransform(view.dpr, 0, 0, view.dpr, 0, 0);
  ctx.fillStyle = C.bg;
  ctx.fillRect(0, 0, W, H);
  drawGrid();
  if (flatView()) {
    // Top, Bottom, Front or Back (32-flat-views.js) instead of the side view
    drawFlat();
    drawScale();
    renderStatus();
    sync3d();
    return;
  }
  // air regions
  if (A && A.g) {
    if (!regionImg) regionImg = buildRegionImg();
    const g = A.g;
    const [sxa, sy] = w2s(g.x0, g.y0 + g.ny * g.c),
      [sxb] = w2s(g.x0 + g.nx * g.c, 0),
      sx = Math.min(sxa, sxb);
    ctx.imageSmoothingEnabled = view.k * g.c < 3;
    if (MX() < 0) {
      ctx.save();
      ctx.translate(sx + g.nx * g.c * view.k, sy);
      ctx.scale(-1, 1);
      ctx.drawImage(regionImg, 0, 0, g.nx * g.c * view.k, g.ny * g.c * view.k);
      ctx.restore();
    } else ctx.drawImage(regionImg, sx, sy, g.nx * g.c * view.k, g.ny * g.c * view.k);
  }
  // the project's other cabinets: same space, faded, not editable here (click their tab to edit them)
  for (const o of otherCabs()) {
    ctx.save();
    ctx.globalAlpha = 0.32;
    let lx = Infinity,
      ly = -Infinity,
      rx = -Infinity;
    for (const q of o.quads) {
      ctx.beginPath();
      q.forEach((v, i) => {
        const [x, y] = w2s(v.x, v.y);
        i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
        lx = Math.min(lx, x);
        rx = Math.max(rx, x);
        ly = Math.max(ly, y);
      });
      ctx.closePath();
      ctx.fillStyle = o.d.material === 'mdf' ? C.mdf : C.birch;
      ctx.fill();
      ctx.strokeStyle = C.ink;
      ctx.lineWidth = 1;
      ctx.stroke();
    }
    ctx.globalAlpha = 0.5; // its drivers, from its own design (sizes, custom drivers, board thickness)
    const keep = design;
    design = o.d;
    try {
      for (const d of o.d.drivers || []) drawDriver(d, true);
    } catch (e) {
      console.warn('other cabinet drivers', e);
    } finally {
      design = keep;
    }
    ctx.restore();
    if (isFinite(lx)) {
      ctx.fillStyle = C.muted;
      ctx.font = `11.5px ${C.font}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.fillText(`${o.d.name || 'Cabinet'} (its tab to edit)`, (lx + rx) / 2, ly + 6);
    }
  }
  // the room: floor and back wall used by the mic
  if (micOn() && room) {
    const [vl, vt] = s2w(0, 0),
      [vr, vb] = s2w(cv.clientWidth || 2000, cv.clientHeight || 2000);
    const X0 = Math.min(vl, vr),
      X1 = Math.max(vl, vr),
      Y0 = Math.min(vt, vb),
      Y1 = Math.max(vt, vb);
    // standing ear height: a very faint band 4.5 to 7 ft above the floor, behind everything
    {
      const lo = room.yf + 1371.6,
        hi = room.yf + 2133.6;
      const xa = room.side > 0 ? (isFinite(room.xf) ? room.xf : X0) : room.wall ? room.xw : X0,
        xb = room.side > 0 ? (room.wall ? room.xw : X1) : isFinite(room.xf) ? room.xf : X1;
      const [ax, ay] = w2s(xa, hi),
        [bx, by] = w2s(xb, lo);
      ctx.save();
      ctx.fillStyle = rgba(C.accent, 0.045);
      ctx.fillRect(Math.min(ax, bx), Math.min(ay, by), Math.abs(bx - ax), Math.abs(by - ay));
      ctx.fillStyle = rgba(C.muted, 0.6);
      ctx.font = `10.5px ${C.font}`;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.fillText(
        `Standing height (ears) · ${unit() === 'in' ? '4.5–7 ft' : '1.37–2.13 m'}`,
        Math.min(ax, bx) + 6,
        Math.min(ay, by) + 4,
      );
      ctx.restore();
    }
    ctx.save();
    ctx.strokeStyle = rgba(C.muted, 0.9);
    ctx.lineWidth = 1.5;
    ctx.fillStyle = C.muted;
    ctx.font = `11px ${C.font}`;
    const hatch = (ax, ay, bx, by, dx, dy) => {
      const n = Math.ceil(Math.hypot(bx - ax, by - ay) / 14);
      ctx.beginPath();
      for (let i = 0; i <= n; i++) {
        const x = ax + ((bx - ax) * i) / n,
          y = ay + ((by - ay) * i) / n;
        ctx.moveTo(x, y);
        ctx.lineTo(x + dx, y + dy);
      }
      ctx.globalAlpha = 0.45;
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.globalAlpha = 1;
      ctx.lineWidth = 1.5;
    };
    if (room.floor) {
      const xa = room.side > 0 ? (isFinite(room.xf) ? room.xf : X0) : room.wall ? room.xw : X0,
        xb = room.side > 0 ? (room.wall ? room.xw : X1) : isFinite(room.xf) ? room.xf : X1;
      const [ax, ay] = w2s(xa, room.yf),
        [bx, by] = w2s(xb, room.yf);
      ctx.beginPath();
      ctx.moveTo(ax, ay);
      ctx.lineTo(bx, by);
      ctx.stroke();
      hatch(Math.min(ax, bx), ay, Math.max(ax, bx), by, -8, 8);
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.fillText('Floor', Math.min(ax, bx) + 6, ay + 10);
    }
    if (room.ceil) {
      const xa = room.side > 0 ? (isFinite(room.xf) ? room.xf : X0) : room.wall ? room.xw : X0,
        xb = room.side > 0 ? (room.wall ? room.xw : X1) : isFinite(room.xf) ? room.xf : X1;
      const [ax, ay] = w2s(xa, room.yc),
        [bx, by] = w2s(xb, room.yc);
      ctx.beginPath();
      ctx.moveTo(ax, ay);
      ctx.lineTo(bx, by);
      ctx.stroke();
      hatch(Math.min(ax, bx), ay, Math.max(ax, bx), by, -8, -8);
      ctx.textAlign = 'left';
      ctx.textBaseline = 'bottom';
      ctx.fillText(`Ceiling · ${fmtL(room.H)} up`, Math.min(ax, bx) + 6, ay - 10);
    }
    if (isFinite(room.xf)) {
      // where the room ends: the furthest object (bounds only, not a wall yet)
      const [ax, ay] = w2s(room.xf, room.yf),
        [bx, by] = w2s(room.xf, room.yc);
      ctx.save();
      ctx.setLineDash([5, 5]);
      ctx.lineWidth = 1;
      ctx.strokeStyle = rgba(C.muted, 0.5);
      ctx.beginPath();
      ctx.moveTo(ax, ay);
      ctx.lineTo(bx, by);
      ctx.stroke();
      const out = w2s(room.xf - room.side * 10, 0)[0] - ax > 0 ? 8 : -8;
      ctx.translate(ax + out * 1.4, (ay + by) / 2);
      ctx.rotate(-Math.PI / 2);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = rgba(C.muted, 0.8);
      ctx.fillText(`Room depth ${fmtL(room.L)} (to the furthest object)`, 0, 0);
      ctx.restore();
    }
    if (room.wall) {
      const [ax, ay] = w2s(room.xw, room.floor ? room.yf : Y0),
        [bx, by] = w2s(room.xw, room.ceil ? room.yc : Y1);
      const out = w2s(room.xw + room.side * 10, 0)[0] - ax > 0 ? 8 : -8; // hatch on the far side
      ctx.beginPath();
      ctx.moveTo(ax, ay);
      ctx.lineTo(bx, by);
      ctx.stroke();
      hatch(ax, Math.min(ay, by), bx, Math.max(ay, by), out, 8);
      ctx.save();
      ctx.translate(ax + out * 1.6, (ay + by) / 2);
      ctx.rotate(-Math.PI / 2);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('Back wall', 0, 0);
      ctx.restore();
    }
    const ext2 = (q) => {
      // a treatment's side-view extent [x0, x1, y0, y1] (after any tilt / turn)
      const b = q._box;
      if (!b) return null;
      if (!q._rot) return [b.x0, b.x1, b.y0, b.y1];
      const M = b.M,
        c = b.c,
        xs = [],
        ys = [];
      for (const x of [b.x0, b.x1])
        for (const y of [b.y0, b.y1])
          for (const z of [b.z0, b.z1]) {
            const d = [x - c[0], y - c[1], z - c[2]];
            xs.push(c[0] + M[0][0] * d[0] + M[0][1] * d[1] + M[0][2] * d[2]);
            ys.push(c[1] + M[1][0] * d[0] + M[1][1] * d[1] + M[1][2] * d[2]);
          }
      return [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    };
    for (const q of room.panels || []) {
      // acoustic panels
      if (q.derived || q.part === 'seat') continue; // an absorber cabinet: drawn as the cabinet; a couch's seat: drawn with its back
      if (q.part === 'back') {
        const st = (room.panels || []).find((p) => p.grp === q.grp && p.part === 'seat'),
          pc2 = KIND(q).col,
          side3 = q.wall === 'left' || q.wall === 'right';
        ctx.beginPath();
        if (q.wall === 'back' && !q._rot && st) {
          couchL(q._box, st._box, 'back', room.side || 1).poly.forEach(([x, y], i) => {
            const [px, py] = w2s(x, y);
            i ? ctx.lineTo(px, py) : ctx.moveTo(px, py);
          });
          ctx.closePath();
        } else {
          const e1 = ext2(q),
            e2 = st ? ext2(st) : e1,
            r = [Math.min(e1[0], e2[0]), Math.max(e1[1], e2[1]), Math.min(e1[2], e2[2]), Math.max(e1[3], e2[3])],
            [a1, b1] = w2s(r[0], r[2]),
            [a2, b2] = w2s(r[1], r[3]);
          ctx.rect(Math.min(a1, a2), Math.min(b1, b2), Math.abs(a2 - a1), Math.abs(b2 - b1));
        }
        ctx.fillStyle = rgba(pc2, side3 ? 0.12 : 0.45);
        ctx.fill();
        ctx.strokeStyle = pc2;
        ctx.setLineDash(side3 ? [4, 3] : []);
        ctx.stroke();
        ctx.setLineDash([]);
        continue;
      }
      const sd = room.side || 1,
        ox = (o) => room.xw - sd * o;
      const r =
        q.surf === 'back'
          ? [room.xw, room.xw - sd * q.d, room.yf + q.v - q.h / 2, room.yf + q.v + q.h / 2]
          : q.surf === 'ceil'
            ? [ox(q.v - q.h / 2), ox(q.v + q.h / 2), room.yc - q.d, room.yc]
            : q.surf === 'floor'
              ? [ox(q.v - q.h / 2), ox(q.v + q.h / 2), room.yf, room.yf + q.d]
              : [ox(q.u - q.w / 2), ox(q.u + q.w / 2), room.yf + q.v - q.h / 2, room.yf + q.v + q.h / 2];
      if (q._box) {
        const b = q._box;
        r[0] = b.x0;
        r[1] = b.x1;
        r[2] = b.y0;
        r[3] = b.y1;
      }
      if (q._rot) {
        const b = q._box,
          M = b.M,
          c = b.c,
          xs = [],
          ys = [];
        for (const x of [b.x0, b.x1])
          for (const y of [b.y0, b.y1])
            for (const z of [b.z0, b.z1]) {
              const d = [x - c[0], y - c[1], z - c[2]];
              xs.push(c[0] + M[0][0] * d[0] + M[0][1] * d[1] + M[0][2] * d[2]);
              ys.push(c[1] + M[1][0] * d[0] + M[1][1] * d[1] + M[1][2] * d[2]);
            }
        r[0] = Math.min(...xs);
        r[1] = Math.max(...xs);
        r[2] = Math.min(...ys);
        r[3] = Math.max(...ys);
      }
      const [a1, b1] = w2s(r[0], r[2]),
        [a2, b2] = w2s(r[1], r[3]);
      const pc2 = KIND(q).col;
      ctx.fillStyle = rgba(pc2, q.surf === 'left' || q.surf === 'right' ? 0.12 : 0.45);
      ctx.fillRect(Math.min(a1, a2), Math.min(b1, b2), Math.abs(a2 - a1), Math.abs(b2 - b1));
      ctx.strokeStyle = pc2;
      ctx.setLineDash(q.surf === 'left' || q.surf === 'right' ? [4, 3] : []);
      ctx.strokeRect(Math.min(a1, a2), Math.min(b1, b2), Math.abs(a2 - a1), Math.abs(b2 - b1));
      ctx.setLineDash([]);
    }
    ctx.restore();
    ctx.textBaseline = 'alphabetic';
  }
  // the dancers (NPC mics): stick figures at their current frame, side on
  if (room && npcShown())
    for (const n of proj.npcs || []) {
      if (n.hidden) continue;
      const P = npcPose(n);
      if (!P) continue;
      const on = n === npcSel(),
        col = npcCol(n); // selected: drawn thicker
      ctx.save();
      ctx.strokeStyle = col;
      ctx.lineWidth = on ? 2.4 : 1.8;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      const seg = (L) => {
        ctx.beginPath();
        for (const [a, b] of L) {
          if (!P[a] || !P[b]) continue;
          const [x1, y1] = w2s(P[a][0], P[a][1]),
            [x2, y2] = w2s(P[b][0], P[b][1]);
          ctx.moveTo(x1, y1);
          ctx.lineTo(x2, y2);
        }
        ctx.stroke();
      };
      seg(npcEdges(npcClip(n)));
      if (P.lTh0) {
        ctx.lineWidth = on ? 1.2 : 0.9;
        seg(NPC_FINGERS);
        ctx.lineWidth = on ? 2.4 : 1.8;
      } // the fingers
      const [hx, hy] = w2s((P.head[0] + P.crown[0]) / 2, (P.head[1] + P.crown[1]) / 2),
        hr = Math.max(3, 95 * view.k);
      ctx.beginPath();
      ctx.arc(hx, hy, hr, 0, 7);
      ctx.fillStyle = rgba(col, 0.25);
      ctx.fill();
      ctx.stroke();
      for (const e of npcEars(P)) {
        // the ear mics: arrows out of each side of the head (seen side on)
        const [ex2, ey2] = w2s(e.x, e.y),
          [tx, ty] = w2s(e.x + 160 * Math.cos(e.el || 0) * Math.cos(e.an), e.y + 160 * Math.sin(e.el || 0)),
          L = Math.hypot(tx - ex2, ty - ey2);
        ctx.fillStyle = col;
        ctx.beginPath();
        ctx.arc(ex2, ey2, 2.5, 0, 7);
        ctx.fill();
        if (L > 5) {
          const ux = (tx - ex2) / L,
            uy = (ty - ey2) / L;
          ctx.lineWidth = 1.6;
          ctx.beginPath();
          ctx.moveTo(ex2, ey2);
          ctx.lineTo(tx - ux * 5, ty - uy * 5);
          ctx.stroke();
          ctx.beginPath();
          ctx.moveTo(tx, ty);
          ctx.lineTo(tx - ux * 7 - uy * 3.5, ty - uy * 7 + ux * 3.5);
          ctx.lineTo(tx - ux * 7 + uy * 3.5, ty - uy * 7 - ux * 3.5);
          ctx.closePath();
          ctx.fill();
        }
      }
      ctx.font = `600 11px ${C.font}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';
      ctx.fillStyle = col;
      ctx.fillText(n.name || 'NPC Mic', hx, hy - hr - 4);
      ctx.restore();
    }
  // the microphone (shared by every cabinet, drawn purple): drag it anywhere; a dashed line to where its distance is measured from.
  // Not in Dancing sim: the NPCs' ears are the mics then
  if (micOn() && !danceOn()) {
    const mc = proj.mic,
      [mx, my] = w2s(mc.x, mc.y),
      [ax, ay] = w2s(mc.ax, mc.ay),
      hot = drag && drag.kind === 'mic';
    ctx.save();
    ctx.setLineDash([4, 4]);
    ctx.strokeStyle = rgba(MICC, 0.7);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(ax, ay);
    ctx.lineTo(mx, my);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = MICC;
    ctx.beginPath();
    ctx.arc(ax, ay, 3, 0, 7);
    ctx.fill();
    ctx.lineWidth = hot ? 2.5 : 1.8;
    ctx.strokeStyle = MICC;
    ctx.fillStyle = rgba(MICC, 0.25);
    ctx.beginPath();
    ctx.arc(mx, my, 8, 0, 7);
    ctx.fill();
    ctx.stroke(); // capsule
    const aim = micAim();
    if (aim) {
      // the cardioid: its pickup in the upright plane through the aim, and an arrow where it points (both seen side on)
      const sh = cardioidShape(aim, 450),
        at = (o) => w2s(mc.x + o[0], mc.y + o[1]);
      ctx.save();
      ctx.strokeStyle = rgba(MICC, 0.8);
      ctx.fillStyle = rgba(MICC, 0.08);
      ctx.lineWidth = 1.2;
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      sh.vert.forEach((o, i) => {
        const [x, y] = at(o);
        i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
      });
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.setLineDash([]);
      const [tx, ty] = at(sh.tip),
        L = Math.hypot(tx - mx, ty - my);
      if (L > 6) {
        const ux = (tx - mx) / L,
          uy = (ty - my) / L;
        ctx.lineWidth = 2;
        ctx.strokeStyle = MICC;
        ctx.fillStyle = MICC;
        ctx.beginPath();
        ctx.moveTo(mx, my);
        ctx.lineTo(tx - ux * 8, ty - uy * 8);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(tx, ty);
        ctx.lineTo(tx - ux * 10 - uy * 5, ty - uy * 10 + ux * 5);
        ctx.lineTo(tx - ux * 10 + uy * 5, ty - uy * 10 - ux * 5);
        ctx.closePath();
        ctx.fill();
      } else {
        ctx.fillStyle = MICC;
        ctx.beginPath();
        ctx.arc(mx, my, 3, 0, 7);
        ctx.fill();
      } // pointing straight into or out of the screen
      ctx.restore();
    }
    const dist = Math.hypot(mc.x - mc.ax, mc.y - mc.ay, mc.z || 0) / 1000,
      vp = volOn() ? micPts() : null;
    if (vp) {
      // the volume it averages over: its side-view extent, and the points
      const v = mc.vol,
        into = -(room.side || 1),
        [p0x, p0y] = w2s(room.xw + into * v.d[0], room.yf + v.h[0]),
        [p1x, p1y] = w2s(room.xw + into * v.d[1], room.yf + v.h[1]);
      ctx.fillStyle = rgba(MICC, 0.09);
      ctx.fillRect(Math.min(p0x, p1x), Math.min(p0y, p1y), Math.abs(p1x - p0x), Math.abs(p1y - p0y));
      ctx.setLineDash([5, 4]);
      ctx.strokeStyle = rgba(MICC, 0.85);
      ctx.lineWidth = 1.2;
      ctx.strokeRect(Math.min(p0x, p1x), Math.min(p0y, p1y), Math.abs(p1x - p0x), Math.abs(p1y - p0y));
      ctx.setLineDash([]);
      ctx.fillStyle = MICC;
      for (let i = 0; i < vp.length; i += vp.nO) {
        const [qx, qy] = w2s(vp[i].x, vp[i].y);
        ctx.fillRect(qx - 1.5, qy - 1.5, 3, 3);
      }
    }
    ctx.font = `600 11.5px ${C.font}`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = MICC;
    ctx.fillText(
      `Mic · ${dist.toFixed(2)} m from ${mc.auto ? `${mc.cab}'s ${mc.what}` : 'the reference'}${vp ? ` · average over ${vp.nP} points` : ''}${micAim() ? ` · cardioid, pan ${(+mc.pan || 0) > 0 ? '+' : ''}${Math.round(+mc.pan || 0)}°` : ''}`,
      mx + 13,
      my,
    );
    ctx.restore();
    ctx.textBaseline = 'alphabetic';
  }
  // panels
  const mat = design.material === 'mdf' ? { f: C.mdf, e: C['mdf-edge'] } : { f: C.birch, e: C['birch-edge'] };
  for (const p of design.panels) {
    const q = HG.panelOutline(p, design.t);
    // the drivers' cutouts through this board (and a flush mount's rebate), cut out of it as the drawing is a slice
    // through their middles
    const cuts = boardCuts(p);
    if (cuts.length) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, view.w, view.h);
      for (const poly of cuts)
        poly.forEach((v, i) => {
          const [x, y] = w2s(v.x, v.y);
          i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
        });
      ctx.clip('evenodd');
    }
    ctx.beginPath();
    q.forEach((v, i) => {
      const [x, y] = w2s(v.x, v.y);
      i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
    });
    ctx.closePath();
    if (p.fabric) {
      // acoustic fabric: a light dashed strip
      ctx.fillStyle = rgba(C.muted, 0.18);
      ctx.fill();
      ctx.setLineDash([4, 3]);
      ctx.strokeStyle = isSel('panel', p.id) ? C.accent : C.muted;
      ctx.lineWidth = 1.2;
      ctx.stroke();
      ctx.setLineDash([]);
      if (cuts.length) ctx.restore();
      continue;
    }
    ctx.fillStyle = mat.f;
    ctx.fill();
    if (design.material !== 'mdf' && view.k * design.t > 14) {
      // ply layers
      ctx.save();
      ctx.clip();
      ctx.strokeStyle = C['birch-ply'];
      ctx.lineWidth = 0.6;
      const L = hyp(p.x2 - p.x1, p.y2 - p.y1) || 1,
        nx = -(p.y2 - p.y1) / L,
        ny = (p.x2 - p.x1) / L,
        plies = 13;
      for (let k = 1; k < plies; k++) {
        const o = -design.t / 2 + (design.t * k) / plies;
        const [a, b] = w2s(p.x1 + nx * o, p.y1 + ny * o),
          [c, d] = w2s(p.x2 + nx * o, p.y2 + ny * o);
        ctx.beginPath();
        ctx.moveTo(a, b);
        ctx.lineTo(c, d);
        ctx.stroke();
      }
      ctx.restore();
    }
    ctx.beginPath();
    q.forEach((v, i) => {
      const [x, y] = w2s(v.x, v.y);
      i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
    });
    ctx.closePath();
    const s = isSel('panel', p.id),
      hv = hover && hover.t === 'panel' && hover.id === p.id;
    ctx.strokeStyle = s ? C.accent : hv ? C.ink : mat.e;
    ctx.lineWidth = s ? 2 : 1;
    ctx.stroke();
    if (s) {
      for (const [x, y] of [w2s(p.x1, p.y1), w2s(p.x2, p.y2)]) {
        ctx.fillStyle = C.raised;
        ctx.strokeStyle = C.accent;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(x, y, 5, 0, 7);
        ctx.fill();
        ctx.stroke();
      }
    }
    if (cuts.length) {
      ctx.restore();
      // the cut faces: the hole's walls (and the rebate's floor), in the board's edge colour, inside the board only
      ctx.save();
      ctx.beginPath();
      q.forEach((v, i) => {
        const [x, y] = w2s(v.x, v.y);
        i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
      });
      ctx.closePath();
      ctx.clip();
      ctx.strokeStyle = mat.e;
      ctx.lineWidth = 1;
      for (const poly of cuts) {
        ctx.beginPath();
        poly.forEach((v, i) => {
          const [x, y] = w2s(v.x, v.y);
          i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
        });
        ctx.stroke();
      }
      ctx.restore();
    }
  }
  // board labels: name when hovering a board's middle, length when hovering elsewhere on it, and live lengths of
  // every board being changed (dragged end + all boards joined there, a sideways slide, a slider)
  {
    const show = new Map(); // panel id -> 'name' | 'len'
    if (design.labelsAlways) design.panels.forEach((p) => show.set(p.id, 'name'));
    if (drag && drag.kind === 'pend') {
      show.set(drag.id, 'len');
      (drag.joints || []).forEach((j) => {
        if (j.kind === 'pend' && !drag.loose) show.set(j.id, 'len');
      });
    } else if (drag && drag.kind === 'perp') {
      show.set(drag.id, 'len');
      drag.joined.forEach((j) => show.set(j.id, 'len'));
    } else if (drag && drag.kind === 'move')
      sel.forEach((q) => {
        if (q.t === 'panel') show.set(q.id, 'len');
      });
    else if (sliding)
      sel.forEach((q) => {
        if (q.t === 'panel') show.set(q.id, 'len');
      });
    else if (!drag && tool === 'select' && hover) {
      if (hover.t === 'panel') show.set(hover.id, hover.zone === 'center' ? 'name' : 'len');
      if (hover.t === 'pend') {
        show.set(hover.id, 'len');
        jointEnds('pend', hover.id, hover.end).forEach((j) => {
          if (j.kind === 'pend') show.set(j.id, 'len');
        });
      }
    }
    if (show.size) {
      const names = partNames();
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      for (const p of design.panels) {
        const what = show.get(p.id);
        if (!what) continue;
        const [a, b] = w2s(p.x1, p.y1),
          [c, d] = w2s(p.x2, p.y2);
        const isLen = what === 'len';
        const txt = isLen ? fmtL(hyp(p.x2 - p.x1, p.y2 - p.y1), isIn() ? 2 : undefined) : names.get(p.id);
        ctx.font = `600 ${isLen ? 11.5 : 10.5}px ${isLen ? C.mono : C.font}`;
        const tw = ctx.measureText(txt).width;
        let ang = Math.atan2(d - b, c - a);
        if (ang > Math.PI / 2) ang -= Math.PI;
        if (ang < -Math.PI / 2) ang += Math.PI;
        const off = ((p.t || design.t) / 2) * view.k + 9,
          nx = Math.sin(ang),
          ny = -Math.cos(ang);
        ctx.save();
        ctx.translate((a + c) / 2 + nx * off, (b + d) / 2 + ny * off);
        ctx.rotate(ang);
        ctx.fillStyle = rgba(C.raised, 0.92);
        ctx.strokeStyle = isLen ? C.accent : C.line;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.roundRect ? ctx.roundRect(-tw / 2 - 5, -8, tw + 10, 16, 4) : ctx.rect(-tw / 2 - 5, -8, tw + 10, 16);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = isLen ? C.accent : C.ink;
        ctx.fillText(txt, 0, 0.5);
        ctx.restore();
      }
      ctx.textBaseline = 'alphabetic';
    }
  }
  // boundaries
  for (const b of design.boundaries) {
    const [a, c] = w2s(b.x1, b.y1),
      [d, e] = w2s(b.x2, b.y2);
    ctx.setLineDash([6, 4]);
    ctx.strokeStyle = isSel('boundary', b.id) ? C.accent : C.chamber;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(a, c);
    ctx.lineTo(d, e);
    ctx.stroke();
    ctx.setLineDash([]);
  }
  // region labels
  // a chamber's volume and tuning show only while the pointer is inside it
  const under = (() => {
    const g = A && A.g;
    if (!g || mouse.out) return -9;
    const i = Math.floor((mouse.wx - g.x0) / g.c),
      j = Math.floor((mouse.wy - g.y0) / g.c);
    return i < 0 || j < 0 || i >= g.nx || j >= g.ny ? -9 : g.lab[j * g.nx + i];
  })();
  if (A && A.regions)
    A.regions.forEach((r, l) => {
      if (!r || r.kind !== 'chamber' || r.unused || l !== under) return;
      const [x, y] = w2s(r.cx, r.cy);
      tag(`${fmtV(r.Vnet || r.V)}${r.fb ? ` · fb ${r.fb.toFixed(0)} Hz` : ''}`, x, y, C.chamber, true);
    });
  drawFiber();
  // paths
  if (A && A.paths) A.paths.forEach((P, pi) => drawPath(P, pi));
  design.paths.forEach((p) => {
    if (!A || !A.paths || !A.paths.some((q) => q.src.id === p.id)) drawPolyline(p.pts, C.air, true);
  });
  drawPathEnds();
  // drivers
  for (const d of design.drivers) drawDriver(d);
  // selected curved boards: centre-line, end handles and the round bend handle
  for (const s0 of sel)
    if (s0.t === 'arc') {
      const g = (design.arcs || []).find((q) => q.id === s0.id);
      if (g) drawArcSel(g);
    }
  // draft
  if (draft) drawDraft();
  else if (tool === 'box' && !mouse.out) {
    // over a board with the Box tool: outline it, as the one a box would be built on
    const base = boxBase(mouse.wx, mouse.wy);
    if (base) {
      ctx.beginPath();
      HG.panelQuad(base, design.t).forEach((v, i) => {
        const [x, y] = w2s(v.x, v.y);
        i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
      });
      ctx.closePath();
      ctx.strokeStyle = C.accent;
      ctx.lineWidth = 2;
      ctx.stroke();
    }
  }
  if (dropGhost) drawDriver(dropGhost, true); // a driver being dragged onto a board
  // where the driver's hole sits on its board: while it is being dragged on, and for a selected driver
  gapTags = [];
  if (dropGhost) drawHoleGaps(dropGhost);
  for (const s of sel)
    if (s.t === 'driver')
      drawHoleGaps(
        design.drivers.find((d) => d.id === s.id),
        true,
      );
  // a square box with one of its boards selected: its inside width and height
  // a selected straight board: its outside and inside lengths, to type into
  for (const s of sel)
    if (s.t === 'panel') {
      const p = design.panels.find((q) => q.id === s.id);
      if (p && !p.arc) drawPanelLengths(p);
    }
  if (cmd && cmd.step) drawCmdPreview();
  if (snapInfo && (tool === 'panel' || tool === 'boundary' || tool === 'fabric' || drag || (cmd && cmd.step))) {
    const [x, y] = w2s(snapInfo.x, snapInfo.y);
    if (snapInfo.guide) {
      // Align: a dotted red line from the face it lines up with to the end
      const [gx, gy] = w2s(snapInfo.guide.x, snapInfo.guide.y);
      ctx.save();
      ctx.strokeStyle = C.bad;
      ctx.lineWidth = 1.5;
      ctx.lineCap = 'round';
      ctx.setLineDash([1, 4]);
      ctx.beginPath();
      ctx.moveTo(gx, gy);
      ctx.lineTo(x, y);
      ctx.stroke();
      ctx.restore();
    }
    ctx.strokeStyle = C.accent;
    ctx.lineWidth = 1.5;
    // which object snap it is, beside the marker (as Rhino shows it)
    const osName = {
      corner: 'End',
      end: 'End',
      mid: 'Mid',
      face: 'Near',
      cen: 'Cen',
      int: 'Int',
      perp: 'Perp',
      align: 'Align',
    }[snapInfo.kind];
    if (osName) {
      ctx.font = `600 11px ${C.font}`;
      ctx.fillStyle = C.accent;
      ctx.textAlign = 'left';
      ctx.fillText(osName, x + 9, y - 8);
    }
    if (snapInfo.kind === 'corner' || snapInfo.kind === 'end' || snapInfo.kind === 'int')
      ctx.strokeRect(x - 5, y - 5, 10, 10);
    else if (snapInfo.kind === 'cen' || snapInfo.kind === 'perp') {
      ctx.beginPath();
      ctx.arc(x, y, 5.5, 0, 7);
      ctx.stroke();
    } else if (snapInfo.kind === 'face' || snapInfo.kind === 'mid') {
      ctx.beginPath();
      ctx.moveTo(x - 6, y + 5);
      ctx.lineTo(x, y - 6);
      ctx.lineTo(x + 6, y + 5);
      ctx.closePath();
      ctx.stroke();
    } else {
      ctx.beginPath();
      ctx.moveTo(x - 5, y);
      ctx.lineTo(x + 5, y);
      ctx.moveTo(x, y - 5);
      ctx.lineTo(x, y + 5);
      ctx.stroke();
    }
  }
  // a free board corner under the pointer can be bevelled: a ring on it and the hint
  if ((!drag || drag.kind === 'bevel') && !draft && !mouse.out && !(cmd && cmd.step) && tool === 'select') {
    const bc =
      drag && drag.kind === 'bevel'
        ? {
            ...drag.bc,
            cut: HG.cornerCut(drag.bc.p, design.t, drag.bc.i),
            F: HG.cornerFrame(drag.bc.p, design.t, drag.bc.i),
          } // the corner being dragged, as it is now
        : boardCornerAt(mouse.x, mouse.y);
    if (bc && bc.cut) {
      // a bevelled corner: its cut, highlighted
      ctx.save();
      ctx.strokeStyle = C.bad;
      ctx.lineWidth = 3;
      ctx.lineCap = 'round';
      ctx.beginPath();
      bc.cut.forEach((v, i) => {
        const [x, y] = w2s(v.x, v.y);
        i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
      });
      ctx.stroke();
      ctx.restore();
      // its two ends: on the board's end (size) and on the long face (angle, highlighted when that is the one)
      const F = bc.F;
      if (F.mitre) {
        // a mitre's corner: the other board's half of the cut too
        const m = mitrePartner(bc.p, bc.i),
          other = m && HG.cornerCut(m.p, design.t, m.i);
        if (other) {
          ctx.save();
          ctx.strokeStyle = C.bad;
          ctx.lineWidth = 3;
          ctx.lineCap = 'round';
          ctx.beginPath();
          other.forEach((v, i) => {
            const [x, y] = w2s(v.x, v.y);
            i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
          });
          ctx.stroke();
          ctx.restore();
        }
      }
      for (const [k, d] of F.mitre
        ? [
            ['size', [F.mitre.exB, F.a]],
            ['size2', [F.ex, F.a]],
          ]
        : [
            ['size', [F.ey, F.a]],
            ['angle', [F.ex, F.b]],
          ]) {
        const [x, y] = w2s(F.c.x + d[0][0] * d[1], F.c.y + d[0][1] * d[1]);
        ctx.beginPath();
        ctx.arc(x, y, bc.handle === k ? 4.5 : 3, 0, 7);
        ctx.fillStyle = bc.handle === k ? C.bad : C.bg;
        ctx.strokeStyle = C.bad;
        ctx.lineWidth = 1.5;
        ctx.fill();
        ctx.stroke();
      }
      // the angle, just off the middle of the cut, out toward the corner it took off (a mitre's is set by the joint)
      if (!F.mitre) {
        const ang = (Math.atan2(F.a, F.b) * 180) / Math.PI,
          [mx, my] = w2s(F.c.x + (F.ex[0] * F.b + F.ey[0] * F.a) / 2, F.c.y + (F.ex[1] * F.b + F.ey[1] * F.a) / 2),
          [cx, cy] = w2s(F.c.x, F.c.y),
          ol = hyp(cx - mx, cy - my) || 1;
        ctx.font = `600 11px ${C.font}`;
        ctx.fillStyle = C.bad;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(`${Math.round(ang * 10) / 10}°`, mx + ((cx - mx) / ol) * 16, my + ((cy - my) / ol) * 16);
        ctx.textAlign = 'left';
        ctx.textBaseline = 'alphabetic';
      }
    } else if (bc) {
      const [x, y] = w2s(bc.x, bc.y);
      ctx.save();
      ctx.strokeStyle = C.bad;
      ctx.fillStyle = rgba(C.bad, 0.18);
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.arc(x, y, 3.5, 0, 7);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }
  }
  // hover hints for the three grab zones on a board
  const hz =
    drag && drag.kind === 'perp'
      ? { t: 'panel', id: drag.id, zone: 'perp' }
      : tool === 'select' && !drag
        ? hover
        : null;
  if (hz && hz.t === 'panel' && hz.zone === 'perp') {
    const p = design.panels.find((q) => q.id === hz.id);
    if (p) {
      const L = hyp(p.x2 - p.x1, p.y2 - p.y1) || 1,
        nx = -(p.y2 - p.y1) / L,
        ny = (p.x2 - p.x1) / L;
      const pr = HG.project(
        [
          { x: p.x1, y: p.y1 },
          { x: p.x2, y: p.y2 },
        ],
        drag ? mouse.wx : mouse.wx,
        drag ? mouse.wy : mouse.wy,
      );
      const [cx0, cy0] = w2s(pr.x, pr.y),
        vx = MX() * nx,
        vy = -ny,
        a = 22;
      ctx.strokeStyle = C.accent;
      ctx.fillStyle = C.accent;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(cx0 - vx * a, cy0 - vy * a);
      ctx.lineTo(cx0 + vx * a, cy0 + vy * a);
      ctx.stroke();
      for (const sg of [1, -1]) {
        const tx = cx0 + vx * a * sg,
          ty = cy0 + vy * a * sg;
        ctx.beginPath();
        ctx.moveTo(tx + vx * 6 * sg, ty + vy * 6 * sg);
        ctx.lineTo(tx - vy * 5, ty + vx * 5);
        ctx.lineTo(tx + vy * 5, ty - vx * 5);
        ctx.closePath();
        ctx.fill();
      }
      if (drag && drag.kind === 'perp')
        tag(
          `${drag.d >= 0 ? '+' : '−'}${fmtL(Math.abs(drag.d))}${drag.joined.length ? ` · ${drag.joined.length} joined board${drag.joined.length > 1 ? 's' : ''} follow` : ''}`,
          cx0 + 26,
          cy0 - 26,
          C.accent,
        );
    }
  }
  // end handles: the grabbed end, plus rings on every end joined to it (they move together unless Shift is held)
  const endHint =
    drag && (drag.kind === 'pend' || drag.kind === 'bend')
      ? { t: drag.kind, id: drag.id, end: drag.end, joints: drag.joints, loose: drag.loose }
      : hz && (hz.t === 'pend' || hz.t === 'bend')
        ? {
            ...hz,
            joints: jointEnds(hz.t, hz.id, hz.end),
            loose: RH() ? mods.alt : !!(window.event && window.event.shiftKey),
          }
        : null;
  if (endHint) {
    const p = (endHint.t === 'pend' ? design.panels : design.boundaries).find((q) => q.id === endHint.id);
    if (p) {
      const [x, y] = w2s(endHint.end === 1 ? p.x1 : p.x2, endHint.end === 1 ? p.y1 : p.y2);
      ctx.strokeStyle = C.accent;
      ctx.fillStyle = C.raised;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(x, y, END_R, 0, 7); // (its grab zone is the same circle: see hit())
      ctx.fill();
      ctx.stroke();
      for (const j of endHint.joints || []) {
        const q = (j.kind === 'pend' ? design.panels : design.boundaries).find((r) => r.id === j.id);
        if (!q) continue;
        const [jx, jy] = w2s(j.end === 1 ? q.x1 : q.x2, j.end === 1 ? q.y1 : q.y2);
        ctx.strokeStyle = endHint.loose ? C.muted : C.accent;
        ctx.lineWidth = 1.5;
        ctx.setLineDash(endHint.loose ? [2, 2] : []);
        ctx.beginPath();
        ctx.arc(jx, jy, END_R + 4, 0, 7);
        ctx.stroke();
        ctx.setLineDash([]);
      }
      if (drag && endHint.joints && endHint.joints.length)
        tag(
          endHint.loose
            ? `${RH() ? 'Alt' : 'Shift'}: this end only`
            : `moving ${endHint.joints.length + 1} joined ends`,
          x + END_R + 6,
          y - END_R - 10,
          endHint.loose ? C.muted : C.accent,
        );
    }
  }
  if (ctxEl && jointHi) {
    const [x, y] = w2s(jointHi.x, jointHi.y);
    ctx.strokeStyle = C.accent;
    ctx.lineWidth = 2;
    ctx.setLineDash([3, 2]);
    ctx.beginPath();
    ctx.arc(x, y, 12, 0, 7);
    ctx.stroke();
    ctx.setLineDash([]);
  }
  if (drag && drag.kind === 'marquee') {
    const [a, b] = w2s(drag.wx, drag.wy),
      [c, d] = w2s(drag.x2, drag.y2),
      crossing = !drag.rhino || c < a; // Rhino: a window box is drawn solid, a crossing box dashed
    if (drag.rhino) {
      ctx.fillStyle = rgba(C.accent, crossing ? 0.1 : 0.05);
      ctx.fillRect(Math.min(a, c), Math.min(b, d), Math.abs(c - a), Math.abs(d - b));
    }
    ctx.setLineDash(crossing ? [4, 3] : []);
    ctx.strokeStyle = C.accent;
    ctx.lineWidth = 1;
    ctx.strokeRect(Math.min(a, c), Math.min(b, d), Math.abs(c - a), Math.abs(d - b));
    ctx.setLineDash([]);
  }
  drawOverallDims();
  drawScale();
  renderStatus();
  sync3d();
  rhStatus();
}
function drawGrid() {
  const W = view.w,
    H = view.h;
  const u = unit();
  const steps = (u === 'in' ? [0.1, 0.5, 1, 6, 12, 48] : u === 'cm' ? [1, 5, 10, 50, 100] : [1, 5, 10, 50, 100, 500])
    .map((v) => v * UDIV[u])
    .filter((v) => v >= gridStep() - 1e-9);
  let minor = steps.find((s) => s * view.k >= 8) || steps[steps.length - 1];
  const major = steps.find((s) => s > minor * 1.01 && s * view.k >= 40) || minor * 10;
  const [xa, y1] = s2w(0, 0),
    [xb, y0] = s2w(W, H),
    x0 = Math.min(xa, xb),
    x1 = Math.max(xa, xb);
  for (const [step, col] of [
    [minor, C.grid],
    [major, C.grid2],
  ]) {
    ctx.strokeStyle = col;
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = Math.ceil(x0 / step) * step; x <= x1; x += step) {
      const [sx] = w2s(x, 0);
      ctx.moveTo(Math.round(sx) + 0.5, 0);
      ctx.lineTo(Math.round(sx) + 0.5, H);
    }
    for (let y = Math.ceil(y0 / step) * step; y <= y1; y += step) {
      const [, sy] = w2s(0, y);
      ctx.moveTo(0, Math.round(sy) + 0.5);
      ctx.lineTo(W, Math.round(sy) + 0.5);
    }
    ctx.stroke();
  }
}
/** Overall outside height (left of the cabinet, set out by 10 % of its width) and width (above it, set out by
 *  10 % of its height), in inches, plus the working unit when that is not inches. */
/** where the overall dimensions were last drawn (canvas px), or null */
let overallAt = null;
function drawOverallDims() {
  overallAt = null;
  if (!design.panels.length || design.hideDims || UI.hideDims) return; // (View → Overall dimensions)
  let wx0 = Infinity,
    wx1 = -Infinity,
    wy0 = Infinity,
    wy1 = -Infinity;
  const take = (v) => {
    wx0 = Math.min(wx0, v.x);
    wx1 = Math.max(wx1, v.x);
    wy0 = Math.min(wy0, v.y);
    wy1 = Math.max(wy1, v.y);
  };
  for (const p of design.panels) HG.panelQuad(p, design.t).forEach(take);
  // the drivers count in the overall size: a front-mounted flange stands proud of the baffle, and a magnet sticks out
  // behind a baffle that has no box yet
  for (const d of design.drivers) {
    if (!specOf(d.key) || isCD(specOf(d.key))) continue;
    const loc = driverLocal(d),
      L = hyp(d.nx, d.ny) || 1,
      nx = d.nx / L,
      ny = d.ny / L,
      pts = loc.outline || [...loc.flange, [-loc.rm, loc.back], [loc.rm, loc.back]];
    for (const [u, v] of pts) {
      take({ x: d.x + ny * u + nx * v, y: d.y - nx * u + ny * v });
      take({ x: d.x - ny * u + nx * v, y: d.y + nx * u + ny * v });
    }
  }
  const H = wy1 - wy0,
    Wd = wx1 - wx0;
  const [sa] = w2s(wx0, 0),
    [sb] = w2s(wx1, 0),
    [, top] = w2s(0, wy1),
    [, bot] = w2s(0, wy0);
  const left = Math.min(sa, sb),
    right = Math.max(sa, sb);
  const txt = (mm) => `${(mm / 25.4).toFixed(2)}"` + (isIn() ? '' : `  (${fmtL(mm)})`);
  ctx.save();
  ctx.strokeStyle = C.muted;
  ctx.fillStyle = C.muted;
  ctx.lineWidth = 1;
  const arrow = (x, y, dx, dy) => {
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x - dx * 7 - dy * 3, y - dy * 7 + dx * 3);
    ctx.lineTo(x - dx * 7 + dy * 3, y - dy * 7 - dx * 3);
    ctx.closePath();
    ctx.fill();
  };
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
  // height, to the left
  const xd = left - 25; // always 25 px off the cabinet, whatever the zoom
  ctx.beginPath();
  ctx.moveTo(left - 3, top);
  ctx.lineTo(xd - 4, top);
  ctx.moveTo(left - 3, bot);
  ctx.lineTo(xd - 4, bot);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(xd, top);
  ctx.lineTo(xd, bot);
  ctx.stroke();
  arrow(xd, top, 0, -1);
  arrow(xd, bot, 0, 1);
  label(txt(H), xd, (top + bot) / 2, true);
  // width, above
  const yd = top - 25;
  ctx.strokeStyle = C.muted;
  ctx.fillStyle = C.muted;
  ctx.beginPath();
  ctx.moveTo(left, top - 3);
  ctx.lineTo(left, yd - 4);
  ctx.moveTo(right, top - 3);
  ctx.lineTo(right, yd - 4);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(left, yd);
  ctx.lineTo(right, yd);
  ctx.stroke();
  arrow(left, yd, -1, 0);
  arrow(right, yd, 1, 0);
  label(txt(Wd), (left + right) / 2, yd, false);
  ctx.restore();
  overallAt = { left, right, top, bot, xd, yd }; // (the tour puts a pop-up over it)
}
function drawScale() {
  const target = 120 / view.k;
  const nice = isIn() ? [1, 2, 6, 12, 24, 48].map((v) => v * 25.4) : [10, 20, 50, 100, 200, 500, 1000, 2000];
  const scaleTxt = (L) => (isIn() ? `${(L / 25.4).toFixed(0)}"` : unit() === 'cm' ? `${L / 10} cm` : `${L} mm`);
  const L = nice.find((v) => v >= target) || nice[nice.length - 1];
  const x = view.w - 20 - L * view.k,
    y = view.h - 18;
  ctx.strokeStyle = C.muted;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(x + L * view.k, y);
  ctx.moveTo(x, y - 4);
  ctx.lineTo(x, y + 4);
  ctx.moveTo(x + L * view.k, y - 4);
  ctx.lineTo(x + L * view.k, y + 4);
  ctx.stroke();
  ctx.fillStyle = C.muted;
  ctx.font = `11px ${C.mono}`;
  ctx.textAlign = 'center';
  ctx.fillText(scaleTxt(L), x + (L * view.k) / 2, y - 6);
}
function tag(text, x, y, col, center) {
  ctx.font = `600 11px ${C.font}`;
  const w = ctx.measureText(text).width + 10;
  const bx = center ? x - w / 2 : x,
    by = y - 9;
  ctx.fillStyle = rgba(C.raised, 0.9);
  ctx.strokeStyle = col;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.roundRect ? ctx.roundRect(bx, by, w, 18, 4) : ctx.rect(bx, by, w, 18);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = col;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, bx + 5, y + 0.5);
  ctx.textBaseline = 'alphabetic';
  return { x: bx, y: by, w, h: 18 };
}
function drawPolyline(pts, col, dashed) {
  ctx.strokeStyle = col;
  ctx.lineWidth = 2;
  if (dashed) ctx.setLineDash([7, 5]);
  ctx.beginPath();
  pts.forEach((v, i) => {
    const [x, y] = w2s(v.x, v.y);
    i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
  });
  ctx.stroke();
  ctx.setLineDash([]);
}
/** the chosen port edges at each open end of a path (a mouth, or a port into a chamber). Rounded: both board corners
 *  cut to a 3/4" roundover. Flared: a curved lip on each wall carrying it out past the opening, radius about the slot
 *  height (1 to 6"), the way a flared port end is built (too big to cut into one board). Square-cut ends stay plain. */
function drawEdges(P, pi) {
  const p = P.src,
    ek = 'square' /* edges are drawn by the boards' own bevels now */,
    S = P.m && P.m.samples;
  if (ek === 'square' || !P.ends || !S || !S.length) return;
  const col = pathColor(pi),
    mat = design.material === 'mdf' ? { f: C.mdf, e: C['mdf-edge'] } : { f: C.birch, e: C['birch-edge'] };
  P.ends.forEach((e, k) => {
    if (e.kind !== 'open' && e.kind !== 'chamber') return;
    const sm = k ? S[S.length - 1] : S[0],
      tl = Math.hypot(sm.tx || 0, sm.ty || 0) || 1;
    const ox = ((k ? 1 : -1) * (sm.tx || 0)) / tl,
      oy = ((k ? 1 : -1) * (sm.ty || 0)) / tl; // out of the airway, through the opening
    const h = (sm.dL || 0) + (sm.dR || 0);
    if (!(h > 0)) return;
    for (const [sg, dist] of [
      [1, sm.dL || 0],
      [-1, sm.dR || 0],
    ]) {
      const wx = sm.x + sg * sm.nx * dist,
        wy = sm.y + sg * sm.ny * dist,
        ux = sg * sm.nx,
        uy = sg * sm.ny; // the wall at the opening; away from the airway
      const arc = [];
      if (ek === 'round') {
        // cut into the corner: from r back along the wall, round to r along the board's end
        const r = 19.05,
          cx = wx - ox * r + ux * r,
          cy = wy - oy * r + uy * r;
        for (let i = 0; i <= 18; i++) {
          const a = ((i / 18) * Math.PI) / 2;
          arc.push(
            w2s(cx + (-ux * Math.cos(a) + ox * Math.sin(a)) * r, cy + (-uy * Math.cos(a) + oy * Math.sin(a)) * r),
          );
        }
        const [Wx, Wy] = w2s(wx, wy);
        ctx.beginPath();
        ctx.moveTo(Wx, Wy);
        arc.forEach(([x, y]) => ctx.lineTo(x, y));
        ctx.closePath();
        ctx.fillStyle = C.bg;
        ctx.fill(); // the wood taken off
      } else {
        // a lip: the wall carries on through the opening and curves away from the airway
        const r = Math.max(25.4, Math.min(152.4, h)),
          cx = wx + ux * r,
          cy = wy + uy * r,
          t = Math.min(design.t || 18, r * 0.5);
        for (let i = 0; i <= 24; i++) {
          const a = ((i / 24) * Math.PI) / 2;
          arc.push(
            w2s(cx + (-ux * Math.cos(a) + ox * Math.sin(a)) * r, cy + (-uy * Math.cos(a) + oy * Math.sin(a)) * r),
          );
        }
        const back = [];
        for (let i = 24; i >= 0; i--) {
          const a = ((i / 24) * Math.PI) / 2,
            rr = r - t;
          back.push(
            w2s(
              cx + (-ux * Math.cos(a) + ox * Math.sin(a)) * rr - ux * 0,
              cy + (-uy * Math.cos(a) + oy * Math.sin(a)) * rr,
            ),
          );
        }
        ctx.beginPath();
        [...arc, ...back].forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
        ctx.closePath();
        ctx.fillStyle = mat.f;
        ctx.fill();
        ctx.strokeStyle = mat.e;
        ctx.lineWidth = 1;
        ctx.stroke(); // the lip's wood, a board thick
      }
      ctx.beginPath();
      arc.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
      ctx.strokeStyle = col;
      ctx.lineWidth = 2.2;
      ctx.stroke(); // the surface the air follows
    }
  });
}
function drawPath(P, pi) {
  drawEdges(P, pi);
  const p = P.src,
    col = pathColor(pi),
    S = P.m.samples,
    selected = isSel('path', p.id);
  // cross-section ticks
  ctx.strokeStyle = rgba(col, selected ? 0.55 : 0.32);
  ctx.lineWidth = 1;
  const every = Math.max(1, Math.round(30 / (view.k * 8)));
  ctx.beginPath();
  S.forEach((s, i) => {
    if (i % every) return;
    const [a, b] = w2s(s.x + s.nx * s.dL, s.y + s.ny * s.dL),
      [c, d] = w2s(s.x - s.nx * s.dR, s.y - s.ny * s.dR);
    ctx.moveTo(a, b);
    ctx.lineTo(c, d);
  });
  ctx.stroke();
  drawPolyline(p.pts, col, true);
  // arrows along the path
  ctx.fillStyle = col;
  for (let s = 120; s < P.m.L - 40; s += 260) {
    const q = HG.pointAt(p.pts, s);
    const [x, y] = w2s(q.x, q.y);
    const a = Math.atan2(-q.ty, MX() * q.tx);
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(a);
    ctx.beginPath();
    ctx.moveTo(6, 0);
    ctx.lineTo(-4, -5);
    ctx.lineTo(-4, 5);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }
  // vertices
  p.pts.forEach((v, i) => {
    const [x, y] = w2s(v.x, v.y);
    ctx.fillStyle = selected ? col : C.raised;
    ctx.strokeStyle = col;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(x, y, selected ? 5 : 3.5, 0, 7);
    ctx.fill();
    ctx.stroke();
  });
  // end markers + labels
  if (P.ends)
    P.ends.forEach((e, k) => {
      const [x, y] = w2s(e.x, e.y);
      const word =
        e.kind === 'open'
          ? 'mouth'
          : e.kind === 'closed'
            ? 'closed'
            : e.kind === 'chamber'
              ? e.endCorr
                ? 'port → chamber'
                : '→ chamber'
              : '→ joins ' + nameOf(e.path);
      const ek = 'square' /* edges are drawn by the boards' own bevels now */,
        edgeTxt =
          (e.kind === 'open' || e.kind === 'chamber') && ek !== 'square'
            ? ` · ${EDGES[ek].name.toLowerCase()} edges`
            : '';
      const txt = `${p.name}${k ? ' end' : ' start'} · ${word} · ${(e.S * 1e4).toFixed(0)} cm²${edgeTxt}`;
      const near = !mouse.out && Math.hypot(mouse.x - x, mouse.y - y) < 40; // shown only while the pointer is at that end
      if (near || hotVert(p, k === 0 ? 0 : p.pts.length - 1)) tag(txt, x + 8, y + (k ? -14 : 14), col);
    });
  p.pts.forEach((v, i) => {
    if (i === 0 || i === p.pts.length - 1 || !hotVert(p, i)) return;
    const smp = S.reduce(
      (a, s) => (Math.abs(s.x - v.x) + Math.abs(s.y - v.y) < Math.abs(a.x - v.x) + Math.abs(a.y - v.y) ? s : a),
      S[0],
    );
    const [x, y] = w2s(v.x, v.y);
    tag(`${((smp.h * design.W) / 100).toFixed(0)} cm²`, x + 8, y, col);
  });
}
// a path point is "hot" while the pointer is over it or it is being dragged: only then show its readout
const hotVert = (p, i) =>
  (drag && drag.kind === 'vert' && drag.id === p.id && drag.i === i) ||
  (!drag && hover && hover.t === 'vert' && hover.id === p.id && hover.i === i);
const nameOf = (pid) => (design.paths.find((p) => p.id === pid) || {}).name || '?';
/** Driver body in local coordinates. Front mount: flange on the baffle face the cone fires from, basket through
 *  the cutout. Rear mount: driver fitted from the inside, flange against the opposite face, firing out through
 *  the cutout (the whole driver sits one board thickness further back). */
/** 'neo' or 'ferrite': the listing says so when it can (build.js), otherwise the makers' model naming decides. */
function magType(s) {
  if (!s) return 'ferrite';
  if (s.mag) return s.mag;
  const b = String(s.b || '').toLowerCase(),
    m = String(s.m || '')
      .replace(/\s*\(.*?\)\s*/g, ' ')
      .trim();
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
  const R = dm.outer / 2,
    rc = Math.max(dm.cutout / 2, R * 0.8),
    D = dm.depth,
    fl = Math.max(6, dm.flange);
  const rm = Math.max(0.2 * R, Math.min(dm.mag / 2, 0.3 * R));
  return [
    [0, R],
    [fl, R],
    [fl, rc],
    [D * 0.5, rm * 1.55],
    [D * 0.6, rm * 1.15],
    [D * 0.66, rm],
    [D * 0.95, rm],
    [D, rm * 0.82],
  ];
}
/** a compression driver on its horn, in the side view: [u across the board, v out of its front face] outlines.
 *  The flange sits on the board's front face (front mount), the body goes back through the cutout to the collar the
 *  driver screws into; without a horn, the driver's nose goes through the board. In the side view the horn shows its
 *  narrow side (mouth height) unless it is turned 90 degrees. */
function cdLocal(d, dm) {
  const t = design.t,
    hn = hornFor(d),
    s = specOf(d.key) || {},
    dd = s.dims || {};
  const Rd = (dd.outer_dia || 115) / 2,
    body = dd.body || Math.max(30, (dd.depth_total || 71) - (dd.nose || 19)),
    nose = dd.nose || 19,
    ex = (s.Exit || 25) / 2;
  let vm,
    vThroat,
    prof,
    inner = null;
  if (hn) {
    const fT = hn.flangeT || 6,
      fh = (d.hrot ? hn.flangeW : hn.flangeH) / 2,
      ch = (d.hrot ? hn.cutW : hn.cutH) / 2,
      mh = (d.hrot ? hn.mouthW : hn.mouthH) / 2;
    const rc = (hn.collar || 50) / 2,
      cl = hn.collarL || 40;
    vm = t / 2 + fT;
    vThroat = vm - hn.depth;
    const vB = vThroat + cl; // where the body meets the collar
    prof = [
      [fh, vm],
      [fh, t / 2],
      [ch, t / 2],
    ];
    for (let i = 1; i <= 8; i++) {
      const a = i / 8;
      prof.push([rc + (ch - rc) * Math.pow(1 - a, 1.8), t / 2 + (vB - t / 2) * a]);
    } // the body narrowing to the collar
    prof.push([rc, vThroat]);
    // inside: the flare from the throat to the mouth (its profile: exponential, or a waveguide), in the side view's plane
    const vF = vm - hn.L;
    inner = [];
    for (let i = 0; i <= 12; i++) {
      const x = (hn.L * i) / 12,
        p = HG.hornProfile(hn, x);
      inner.push([d.hrot ? p.w : p.h, vF + x]);
    }
    inner[inner.length - 1][0] = mh;
    inner.unshift([hn.throat / 2, vThroat]);
    const outAt = (v) => {
      for (let i = 3; i < prof.length; i++)
        if (prof[i][1] <= v) {
          const a = prof[i - 1],
            b = prof[i];
          return a[0] + ((b[0] - a[0]) * (v - a[1])) / (b[1] - a[1] || 1);
        }
      return rc;
    };
    for (const q of inner) if (q[1] < t / 2) q[0] = Math.min(q[0], outAt(q[1]) - 2); // behind the board the flare stays inside the body (the lip in the flange opens it to the mouth)
  } else {
    vm = t / 2;
    vThroat = t / 2 - nose;
    prof = [
      [ex + 6, t / 2],
      [ex + 6, vThroat],
    ];
  } // bare: its threaded nose through the board
  const vb = vThroat - body,
    ch2 = Math.min(10, body * 0.2);
  prof.push([Rd, vThroat], [Rd, vb + ch2], [Rd - ch2, vb], [0, vb]); // the driver: its body behind the collar
  const outline = prof
    .map(([u, v]) => [u, v])
    .concat(
      prof
        .slice()
        .reverse()
        .map(([u, v]) => [-u, v]),
    );
  return {
    dm,
    rear: false,
    mp: t / 2,
    outline,
    horn: hn,
    inner,
    prof,
    vm,
    vThroat,
    Rd,
    body,
    pf: { R: Math.max(...prof.map((q) => q[0])), depth: vm - vb, flz: 0, front: vm, back: vb },
    front: vm,
    back: vb,
    R: Math.max(...prof.map((q) => q[0])),
    rc: ex,
    rm: Rd,
    lbl: { v: vThroat - body / 2, w: Rd * 1.7, h: body * 0.55 },
    flange: [[0, 0]],
    cone: [
      [0, vm],
      [0, vm],
      [0, vm],
      [0, vm],
    ],
    basket: [[0, 0]],
    magnet: [[0, 0]],
  };
}
function driverLocal(d) {
  const dm = driverDims(d.key),
    t = design.t,
    rear = d.mountStyle === 'rear',
    flush = d.mountStyle === 'flush'; // flange set into a rebate, its front level with the board's face
  if (isCD(specOf(d.key))) return cdLocal(d, dm);
  const fl = Math.max(4, dm.flange * 0.6);
  const mp = rear ? -t / 2 : flush ? t / 2 - fl : t / 2; // mounting face the flange is screwed to (the rebate's floor)
  const front = rear ? mp - fl : mp; // where the cone opens
  const back = mp - dm.depth; // back of the magnet (depth from the mounting face)
  const R = dm.outer / 2,
    rc = dm.cone / 2,
    rm = dm.mag / 2;
  // the basket runs straight from the cutout's edge at the flange (the mounting face) back to the magnet's front corners
  // (drawn so in the side view and lathed so in 3-D)
  const basketTop = rear ? mp - fl : mp;
  // traced side profile from the technical drawing: [[z from flange face, radius], ...]
  const spec = specOf(d.key) || {},
    mt = magType(spec);
  let outline = null,
    pf = null;
  // neo: the traced outline from its drawing, else one built from its sizes; ferrite: the block-magnet drawing (below)
  const prof = mt === 'neo' ? (spec.prof && spec.prof.length > 3 ? spec.prof : neoProfile(dm)) : null;
  if (prof) {
    const pr = prof,
      Rp = Math.max(...pr.map((q) => q[1]));
    const flz = (pr.find((q) => q[1] < 0.95 * Rp) || [0])[0];
    const v = (z) => (rear ? -t / 2 - z : flush ? t / 2 - z : t / 2 + flz - z); // flange's back face on the board (front mount) / its front face (rear mount, flush: level with the face)
    const right = pr.map(([z, r]) => [r, v(z)]),
      left = pr
        .slice()
        .reverse()
        .map(([z, r]) => [-r, v(z)]);
    outline = right.concat(left);
    pf = { R: Rp, depth: pr[pr.length - 1][0], flz, front: v(flz), back: v(pr[pr.length - 1][0]) };
  }
  return {
    dm,
    rear,
    mp,
    outline,
    pf,
    front: pf ? pf.front : front,
    back: pf ? pf.back : back,
    R: pf ? pf.R : R,
    rc,
    rm,
    flange: rear
      ? [
          [-R, mp - fl],
          [R, mp - fl],
          [R, mp],
          [-R, mp],
        ]
      : [
          [-R, mp],
          [R, mp],
          [R, mp + fl],
          [-R, mp + fl],
        ],
    cone: [
      [-rc, front - 4],
      [rc, front - 4],
      [rc * 0.28, back + dm.magDepth + dm.depth * 0.12],
      [-rc * 0.28, back + dm.magDepth + dm.depth * 0.12],
    ],
    basket: [
      [-dm.cutout / 2, basketTop],
      [dm.cutout / 2, basketTop],
      [rm * 0.85, back + dm.magDepth],
      [-rm * 0.85, back + dm.magDepth],
    ],
    magnet: [
      [-rm, back],
      [rm, back],
      [rm, back + dm.magDepth],
      [-rm, back + dm.magDepth],
    ],
  };
}
function driverWorld(d, arr) {
  const L = hyp(d.nx, d.ny) || 1,
    nx = d.nx / L,
    ny = d.ny / L,
    ux = ny,
    uy = -nx;
  return arr.map(([u, v]) => ({ x: d.x + ux * u + nx * v, y: d.y + uy * u + ny * v }));
}
function convexOverlap(A, B, eps) {
  // separating-axis test for two convex polygons
  for (const P of [A, B])
    for (let i = 0; i < P.length; i++) {
      const a = P[i],
        b = P[(i + 1) % P.length],
        nx = -(b.y - a.y),
        ny = b.x - a.x,
        l = hyp(nx, ny) || 1;
      let a0 = Infinity,
        a1 = -Infinity,
        b0 = Infinity,
        b1 = -Infinity;
      for (const q of A) {
        const v = (q.x * nx + q.y * ny) / l;
        a0 = Math.min(a0, v);
        a1 = Math.max(a1, v);
      }
      for (const q of B) {
        const v = (q.x * nx + q.y * ny) / l;
        b0 = Math.min(b0, v);
        b1 = Math.max(b1, v);
      }
      if (a1 <= b0 + eps || b1 <= a0 + eps) return false;
    }
  return true;
}
function inPoly(P, x, y) {
  let c = false;
  for (let i = 0, j = P.length - 1; i < P.length; j = i++) {
    const a = P[i],
      b = P[j];
    if (a.y > y !== b.y > y && x < ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x) c = !c;
  }
  return c;
}
function segCross(a, b, c, d) {
  const d1 = (d.x - c.x) * (a.y - c.y) - (d.y - c.y) * (a.x - c.x),
    d2 = (d.x - c.x) * (b.y - c.y) - (d.y - c.y) * (b.x - c.x);
  const d3 = (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x),
    d4 = (b.x - a.x) * (d.y - a.y) - (b.y - a.y) * (d.x - a.x);
  return d1 * d2 < -1e-6 && d3 * d4 < -1e-6;
}
function polyOverlap(A, B) {
  // any polygons (outline may be concave); touching does not count
  for (let i = 0; i < A.length; i++)
    for (let j = 0; j < B.length; j++)
      if (segCross(A[i], A[(i + 1) % A.length], B[j], B[(j + 1) % B.length])) return true;
  const ca = A.reduce((o, q) => ({ x: o.x + q.x / A.length, y: o.y + q.y / A.length }), { x: 0, y: 0 });
  const cb = B.reduce((o, q) => ({ x: o.x + q.x / B.length, y: o.y + q.y / B.length }), { x: 0, y: 0 });
  return inPoly(B, ca.x, ca.y) || inPoly(A, cb.x, cb.y);
}
function driverShapesWorld(d) {
  const loc = driverLocal(d);
  return loc.outline
    ? [driverWorld(d, loc.outline)]
    : [loc.flange, loc.basket, loc.magnet].map((a) => driverWorld(d, a));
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
    if (shapes.some((sh) => os.some((q) => polyOverlap(sh, q))))
      return { driver: o, label: 'the ' + ((specOf(o.key) || {}).m || 'other driver') };
  }
  return null;
}
const hitName = (hb) => (hb && hb.label) || partNames().get(hb && hb.id) || 'a board';
/** ghost: a driver of another cabinet in the project (drawn faded, no selection, collision or air-path markers) */
/** A board's inside length: the part between the faces of the boards that meet its ends (a board capping an end, or
 *  one butting onto it). {s0, s1: along the board from its start, side: +1/-1 the side those boards are on} or null. */
function panelInside(p) {
  const L = hyp(p.x2 - p.x1, p.y2 - p.y1) || 1,
    ux = (p.x2 - p.x1) / L,
    uy = (p.y2 - p.y1) / L,
    nx = -uy,
    ny = ux,
    tp = p.t || design.t,
    grown = HG.panelQuad(
      { ...p, id: null, x1: p.x1 - ux, y1: p.y1 - uy, x2: p.x2 + ux, y2: p.y2 + uy, t: tp + 2 },
      design.t,
    );
  let s0 = 0,
    s1 = L,
    side = 0,
    any = false;
  for (const o of design.panels) {
    if (o === p || o.arc) continue;
    const q = HG.panelQuad(o, design.t);
    if (!polyOverlap(q, grown)) continue;
    const a = q.map((v) => (v.x - p.x1) * ux + (v.y - p.y1) * uy),
      b = q.map((v) => (v.x - p.x1) * nx + (v.y - p.y1) * ny),
      amin = Math.min(...a),
      amax = Math.max(...a),
      to = (o.t || design.t) + 1;
    if (amin < to && amax < L / 2) s0 = Math.max(s0, amax);
    else if (amax > L - to && amin > L / 2) s1 = Math.min(s1, amin);
    else continue;
    any = true;
    side += b.reduce((m, v) => m + v, 0) / b.length;
  }
  return any && s1 > s0 ? { s0, s1, side: side < 0 ? -1 : 1, L } : null;
}
/** a selected board's outside length (on its outer side) and inside length (on the side the boards it meets are on) */
function drawPanelLengths(p) {
  const L = hyp(p.x2 - p.x1, p.y2 - p.y1) || 1,
    ux = (p.x2 - p.x1) / L,
    uy = (p.y2 - p.y1) / L,
    tp = p.t || design.t,
    inn = panelInside(p),
    side = inn ? inn.side : 1,
    off = tp / 2 + 14 / view.k,
    at = (a, b) => w2s(p.x1 + ux * a - uy * b, p.y1 + uy * a + ux * b);
  ctx.save();
  ctx.strokeStyle = C.accent;
  ctx.lineWidth = 1;
  const dim = (a0, a1, b, end, text) => {
    const [x0, y0] = at(a0, b),
      [x1, y1] = at(a1, b),
      [t0x, t0y] = at(a0, b - Math.sign(b) * (6 / view.k)),
      [t1x, t1y] = at(a1, b - Math.sign(b) * (6 / view.k));
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
    ctx.moveTo(t0x, t0y);
    ctx.lineTo(x0, y0);
    ctx.moveTo(t1x, t1y);
    ctx.lineTo(x1, y1);
    ctx.stroke();
    ctx.font = `600 11px ${C.font}`;
    const box = tag(text, (x0 + x1) / 2, (y0 + y1) / 2, C.accent, true);
    gapTags.push({ ...box, kind: 'len', end, id: p.id, text });
  };
  dim(0, L, -side * off, 'out', fmtL(L));
  if (inn) dim(inn.s0, inn.s1, side * off, 'in', fmtL(inn.s1 - inn.s0));
  ctx.restore();
}
/** The holes the drivers mounted on board p cut through it, as polygons in the drawing (the side view is a slice
 *  through each driver's middle): the cutout straight through, and for a flush mount the flange's rebate sunk into the
 *  face it fires from, the two as one stepped outline. Compression drivers on horns are left out. */
function boardCuts(p) {
  const out = [],
    T = p.t || design.t,
    L = hyp(p.x2 - p.x1, p.y2 - p.y1) || 1,
    ux = (p.x2 - p.x1) / L,
    uy = (p.y2 - p.y1) / L;
  for (const d of design.drivers) {
    if (!d.mount || d.mount.pid !== p.id) continue;
    const spec = specOf(d.key);
    if (!spec || isCD(spec)) continue;
    const dm = driverDims(d.key),
      r = dm.cutout / 2,
      nl = hyp(d.nx, d.ny) || 1,
      nx = d.nx / nl,
      ny = d.ny / nl,
      e = 0.6, // a hair past each face, so the face lines go too
      at = (s, v) => ({ x: d.x + ux * s + nx * v, y: d.y + uy * s + ny * v });
    if (d.mountStyle === 'flush') {
      const R = dm.outer / 2 + 0.5,
        fl = Math.min(T * 0.95, Math.max(4, dm.flange * 0.6)),
        f = T / 2 - fl; // the rebate's floor, from the centre-line toward the front
      out.push([
        at(-r, -T / 2 - e),
        at(r, -T / 2 - e),
        at(r, f),
        at(R, f),
        at(R, T / 2 + e),
        at(-R, T / 2 + e),
        at(-R, f),
        at(-r, f),
      ]);
    } else out.push([at(-r, -T / 2 - e), at(r, -T / 2 - e), at(r, T / 2 + e), at(-r, T / 2 + e)]);
  }
  return out;
}
/** the hole-gap labels drawn this frame, for a click to type into: [{x, y, w, h, id, end}] */
let gapTags = [];
function drawHoleGaps(d, editable) {
  const p = d && d.mount && design.panels.find((q) => q.id === d.mount.pid),
    spec = d && specOf(d.key);
  if (!p || !spec || isCD(spec)) return;
  const L = hyp(p.x2 - p.x1, p.y2 - p.y1) || 1,
    ux = (p.x2 - p.x1) / L,
    uy = (p.y2 - p.y1) / L,
    s = (d.x - p.x1) * ux + (d.y - p.y1) * uy, // the driver's middle, along the board
    r = driverDims(d.key).cutout / 2,
    off = (p.t || design.t) / 2 + 52 / view.k, // in front of the board, beyond its length dimension
    at = (a, o) => w2s(p.x1 + ux * a + d.nx * o, p.y1 + uy * a + d.ny * o);
  for (const [end, [a, b]] of [
    [0, s - r],
    [s + r, L],
  ].entries()) {
    const gap = b - a,
      col = gap < 0 ? C.bad : C.accent;
    ctx.strokeStyle = col;
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (const v of [a, b]) {
      ctx.moveTo(...at(v, (p.t || design.t) / 2));
      ctx.lineTo(...at(v, off + 6 / view.k));
    }
    ctx.moveTo(...at(a, off));
    ctx.lineTo(...at(b, off));
    ctx.stroke();
    const [x, y] = at((a + b) / 2, off);
    const text = fmtL(gap);
    ctx.font = `600 11px ${C.font}`;
    const box = tag(text, d.nx * MX() < 0 ? x - ctx.measureText(text).width - 18 : x + 8, y, col);
    if (editable) gapTags.push({ ...box, id: d.id, end, text });
  }
}
/** A path's throat and mouth, when asked for from its right-click menu: a dimension across each opening, in the drawing
 *  plane, with its height and the cabinet width (the opening is that height by the width). */
function drawPathEnds() {
  if (!A || !A.paths) return;
  for (const P of A.paths) {
    const se = (P.src && P.src.showEnds) || {};
    [
      ['throat', 0, 'Throat'],
      ['mouth', 1, 'Mouth'],
    ].forEach(([key, k, name]) => {
      const e = P.endInfo && P.endInfo[k],
        end = P.ends && P.ends[k];
      if (!se[key] || !e || !end) return;
      const q = e.at || e.smp;
      if (!q || !isFinite(q.dL0) || !isFinite(q.dR0)) return;
      const h = end.h || q.dL0 + q.dR0,
        // the opening's two sides, straight across the channel at the end plane
        a = { x: q.x + q.nx * q.dL0, y: q.y + q.ny * q.dL0 },
        b = { x: q.x - q.nx * q.dR0, y: q.y - q.ny * q.dR0 },
        // drawn a little outside the opening, along the path's direction out of it
        out = k === 0 ? -1 : 1,
        off = 16 / view.k,
        ox = q.tx * out * off,
        oy = q.ty * out * off;
      const [ax, ay] = w2s(a.x + ox, a.y + oy),
        [bx, by] = w2s(b.x + ox, b.y + oy),
        [a0x, a0y] = w2s(a.x, a.y),
        [b0x, b0y] = w2s(b.x, b.y);
      ctx.save();
      ctx.strokeStyle = C.air;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(a0x, a0y);
      ctx.lineTo(ax, ay);
      ctx.moveTo(b0x, b0y);
      ctx.lineTo(bx, by);
      ctx.moveTo(ax, ay);
      ctx.lineTo(bx, by);
      ctx.stroke();
      ctx.restore();
      ctx.font = `600 11px ${C.font}`;
      tag(fmtL(h), (ax + bx) / 2 + (q.tx * out * MX() >= 0 ? 10 : -10), (ay + by) / 2, C.air, true);
    });
  }
}
function drawDriver(d, ghost) {
  const dm = driverDims(d.key),
    t = design.t;
  const L = hyp(d.nx, d.ny) || 1,
    nx = d.nx / L,
    ny = d.ny / L,
    ux = ny,
    uy = -nx; // u along panel, n = front
  const P = (u, v) => w2s(d.x + ux * u + nx * v, d.y + uy * u + ny * v);
  const poly = (arr, fill, stroke, lw = 1.2) => {
    ctx.beginPath();
    arr.forEach(([u, v], i) => {
      const [x, y] = P(u, v);
      i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
    });
    ctx.closePath();
    if (fill) {
      ctx.fillStyle = fill;
      ctx.fill();
    }
    if (stroke) {
      ctx.strokeStyle = stroke;
      ctx.lineWidth = lw;
      ctx.stroke();
    }
  };
  const s = !ghost && isSel('driver', d.id);
  const hitBoard = ghost ? false : drag && drag.kind === 'driver' && drag.id === d.id ? drag.bad : driverHits(d);
  const col = hitBoard ? C.bad : s ? C.accent : C.driver;
  const loc = driverLocal(d),
    front = loc.front,
    R = loc.R,
    rc = loc.rc;
  if (loc.prof) {
    // a compression driver on its horn: the body's outline, the flare walls inside it, the diaphragm
    poly(loc.outline, hitBoard ? rgba(C.bad, 0.35) : rgba(C.ink, 0.22), hitBoard ? C.bad : rgba(C.ink, 0.75), 1.2);
    if (loc.inner) {
      const L2 = loc.inner.map(([u, v]) => [-u, v]);
      poly(loc.inner.concat(L2.slice().reverse()), rgba(col, hitBoard ? 0.3 : 0.16), null);
      for (const L of [loc.inner, L2]) {
        ctx.beginPath();
        L.forEach(([u, v], i) => {
          const [x, y] = P(u, v);
          i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
        });
        ctx.strokeStyle = col;
        ctx.lineWidth = 1.4;
        ctx.stroke();
      }
    }
    const dr = Math.min(loc.Rd * 0.45, 24),
      dv = loc.vThroat - 7;
    poly(
      [
        [-dr, dv],
        [dr, dv],
        [dr * 0.8, dv - 4],
        [-dr * 0.8, dv - 4],
      ],
      rgba(col, 0.7),
      null,
    ); // the dome
  } else if (loc.outline) {
    // exact side silhouette traced from the technical drawing
    poly(loc.outline, hitBoard ? rgba(C.bad, 0.35) : rgba(C.ink, 0.22), hitBoard ? C.bad : rgba(C.ink, 0.75), 1.2);
    const pf = loc.pf,
      cb = pf.front - Math.min(pf.depth * 0.55, pf.depth - 20);
    poly(
      [
        [-rc, pf.front - 2],
        [rc, pf.front - 2],
        [rc * 0.3, cb],
        [-rc * 0.3, cb],
      ],
      rgba(col, hitBoard ? 0.4 : 0.26),
      col,
      1.4,
    ); // cone
  } else {
    poly(loc.flange, hitBoard ? rgba(C.bad, 0.85) : rgba(C.ink, 0.75), null); // flange
    poly(loc.cone, rgba(col, hitBoard ? 0.45 : 0.28), col, 1.6); // cone
    poly(loc.basket, null, hitBoard ? C.bad : rgba(C.ink, 0.55), 1); // basket
    poly(loc.magnet, hitBoard ? rgba(C.bad, 0.85) : rgba(C.ink, 0.8), null); // magnet
  }
  // facing arrow, from the board face the cone fires out of
  const [ax, ay] = P(0, t / 2 + 14),
    [bx, by] = P(0, t / 2 + 50);
  ctx.strokeStyle = col;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(ax, ay);
  ctx.lineTo(bx, by);
  ctx.stroke();
  const ang = Math.atan2(by - ay, bx - ax);
  ctx.fillStyle = col;
  ctx.beginPath();
  ctx.moveTo(bx + 7 * Math.cos(ang), by + 7 * Math.sin(ang));
  ctx.lineTo(bx + 6 * Math.cos(ang + 2.4), by + 6 * Math.sin(ang + 2.4));
  ctx.lineTo(bx + 6 * Math.cos(ang - 2.4), by + 6 * Math.sin(ang - 2.4));
  ctx.fill();
  // anchors
  const di = !ghost && A && A.driverInfo && A.driverInfo.find((q) => q.d.id === d.id);
  if (di) {
    for (const [sd, dash] of [
      [di.front, []],
      [di.rear, [4, 3]],
    ]) {
      if (sd.kind !== 'path') continue;
      const [x0, y0] = w2s(d.x, d.y),
        [x1, y1] = w2s(sd.x, sd.y);
      ctx.setLineDash(dash);
      ctx.strokeStyle = col;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.lineTo(x1, y1);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.arc(x1, y1, 4, 0, 7);
      ctx.fill();
    }
  }
  const spec = specOf(d.key);
  // name label kept inside the woofer: centred in the cone, running along the baffle, shrunk to fit its width
  {
    const name = `${spec ? spec.m : 'no driver'}${d.n > 1 ? ' ×' + d.n : ''}`;
    const [cx0, cy0] = loc.lbl ? P(0, loc.lbl.v) : P(0, front - dm.depth * 0.3); // a compression driver: on its body
    const [ax, ay] = P(-1, 0),
      [bx, by] = P(1, 0);
    let ang = Math.atan2(by - ay, bx - ax);
    if (ang > Math.PI / 2) ang -= Math.PI;
    if (ang < -Math.PI / 2) ang += Math.PI;
    const availW = (loc.lbl ? loc.lbl.w : rc * 1.25) * view.k,
      availH = (loc.lbl ? loc.lbl.h : dm.depth * 0.28) * view.k;
    let fs = Math.min(13, availH * 0.7);
    ctx.font = `600 ${fs}px ${C.font}`;
    const tw = ctx.measureText(name).width;
    if (tw > availW) fs = (fs * availW) / tw;
    if (fs >= 7) {
      ctx.save();
      ctx.translate(cx0, cy0);
      ctx.rotate(ang);
      ctx.font = `600 ${fs}px ${C.font}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineWidth = 3;
      ctx.strokeStyle = rgba(C.raised, 0.85);
      ctx.strokeText(name, 0, 0);
      ctx.fillStyle = s ? C.accent : C.ink;
      ctx.fillText(name, 0, 0);
      ctx.restore();
      ctx.textBaseline = 'alphabetic';
    }
  }
}
function drawArcBand(pts, fill, stroke) {
  const w = design.t * view.k;
  ctx.save();
  ctx.lineCap = 'butt';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  pts.forEach((v, i) => {
    const [x, y] = w2s(v.x, v.y);
    i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
  });
  if (fill) {
    ctx.strokeStyle = fill;
    ctx.lineWidth = w;
    ctx.stroke();
  }
  if (stroke) {
    ctx.setLineDash([4, 3]);
    ctx.strokeStyle = stroke;
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.setLineDash([]);
  }
  ctx.restore();
}
function drawArcSel(g) {
  const pts = arcPts(g),
    G = arcGeom(g),
    mm = arcMid(g);
  drawArcBand(pts, null, C.accent);
  ctx.fillStyle = C.accent;
  ctx.strokeStyle = C.raised;
  ctx.lineWidth = 1.5;
  for (const v of [g.a, g.b]) {
    const [x, y] = w2s(v.x, v.y);
    ctx.fillRect(x - 4.5, y - 4.5, 9, 9);
    ctx.strokeRect(x - 4.5, y - 4.5, 9, 9);
  }
  {
    const [x, y] = w2s(mm.x, mm.y);
    ctx.beginPath();
    ctx.arc(x, y, 6, 0, 7);
    ctx.fill();
    ctx.stroke();
  }
  if (G.c) {
    const [x, y] = w2s(mm.x, mm.y);
    tag(`R ${fmtL(G.c.r)} · ${((Math.abs(G.sweep) * 180) / Math.PI).toFixed(0)}°`, x + 12, y - 12, C.accent);
  }
}
function drawDraft() {
  const d = draft;
  if (d.kind === 'arc') {
    const pts = d.stage === 1 ? [d.a, d.b] : arcPts({ a: d.a, m: d.m, b: d.b });
    drawArcBand(pts, rgba(C.birch, 0.7), C.accent);
    const end = pts[pts.length - 1],
      [x, y] = w2s(end.x, end.y);
    if (d.stage === 1)
      tag(`${fmtL(hyp(d.b.x - d.a.x, d.b.y - d.a.y))} · now click the other end`, x + 12, y - 12, C.accent);
    else {
      const G = arcGeom({ a: d.a, m: d.m, b: d.b });
      tag(
        G.c
          ? `R ${fmtL(G.c.r)} · ${((Math.abs(G.sweep) * 180) / Math.PI).toFixed(0)}° · click to place`
          : 'move sideways to bend',
        x + 12,
        y - 12,
        C.accent,
      );
    }
    return;
  }
  if (d.kind === 'panel') {
    let { x1, y1, x2, y2 } = d;
    if (align !== 'center') {
      const L = hyp(x2 - x1, y2 - y1) || 1,
        nx = -(y2 - y1) / L,
        ny = (x2 - x1) / L,
        s = ((align === 'left' ? 1 : -1) * design.t) / 2;
      x1 += nx * s;
      x2 += nx * s;
      y1 += ny * s;
      y2 += ny * s;
    }
    const q = HG.panelQuad({ x1, y1, x2, y2 }, design.t);
    ctx.beginPath();
    q.forEach((v, i) => {
      const [x, y] = w2s(v.x, v.y);
      i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
    });
    ctx.closePath();
    // the tour's baffle step tints it by length: red short of the driver, wood from one driver size up (30-tour.js)
    ctx.fillStyle = tourDraftTint(hyp(d.x2 - d.x1, d.y2 - d.y1)) || rgba(C.birch, 0.7);
    ctx.fill();
    ctx.strokeStyle = C.accent;
    ctx.lineWidth = 1.5;
    ctx.stroke();
    const [a, b] = w2s(d.x1, d.y1),
      [c, e] = w2s(d.x2, d.y2);
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    ctx.moveTo(a, b);
    ctx.lineTo(c, e);
    ctx.stroke();
    ctx.setLineDash([]);
    const ang = (Math.atan2(d.y2 - d.y1, d.x2 - d.x1) * 180) / Math.PI;
    tag(`${fmtL(hyp(d.x2 - d.x1, d.y2 - d.y1))} · ${ang.toFixed(1)}°`, c + 12, e - 12, C.accent);
  } else if (d.kind === 'boundary') {
    const [a, b] = w2s(d.x1, d.y1),
      [c, e] = w2s(d.x2, d.y2);
    ctx.setLineDash([6, 4]);
    ctx.strokeStyle = C.chamber;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(a, b);
    ctx.lineTo(c, e);
    ctx.stroke();
    ctx.setLineDash([]);
  } else if (d.kind === 'boxon') {
    const boards = boxOnBoards(d);
    if (!boards) return;
    for (const b of boards) {
      ctx.beginPath();
      HG.panelQuad(b, design.t).forEach((v, i) => {
        const [x, y] = w2s(v.x, v.y);
        i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
      });
      ctx.closePath();
      ctx.fillStyle = rgba(C.birch, 0.7);
      ctx.fill();
      ctx.strokeStyle = C.accent;
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }
    const p = design.panels.find((q) => q.id === d.id),
      [x, y] = w2s(boards[2].x2, boards[2].y2),
      inside = d.d - (p.t || design.t) / 2 - design.t;
    tag(`${fmtL(inside)} deep inside`, x + 12, y - 12, C.accent);
  } else if (d.kind === 'box') {
    const [a, b] = w2s(d.x1, d.y1),
      [c, e] = w2s(d.x2, d.y2);
    ctx.strokeStyle = C.accent;
    ctx.lineWidth = 1.5;
    ctx.strokeRect(Math.min(a, c), Math.min(b, e), Math.abs(c - a), Math.abs(e - b));
    tag(
      `${fmtL(Math.abs(d.x2 - d.x1))} × ${fmtL(Math.abs(d.y2 - d.y1))} outside`,
      Math.max(a, c) + 8,
      Math.min(b, e),
      C.accent,
    );
  } else if (d.kind === 'path') {
    const pts = d.cur ? [...d.pts, d.cur] : d.pts;
    drawPolyline(pts, C.air, true);
    pts.forEach((v) => {
      const [x, y] = w2s(v.x, v.y);
      ctx.fillStyle = C.air;
      ctx.beginPath();
      ctx.arc(x, y, 3.5, 0, 7);
      ctx.fill();
    });
  }
}
function renderStatus() {
  const el = $('status');
  if (!el) return;
  if (document.activeElement && document.activeElement.id === 'statW') return; // (not while its width is being typed)
  const chips = [];
  if (A && A.quads && A.quads.length) {
    const s = HG.summary(design, A);
    // the width is typed here: the cabinet's outside width (its inside width plus the two side panels)
    chips.push(
      `<span class="chip dims">Outside ${fmtL(s.D)} deep × ${fmtL(s.H)} high × <input id="statW" class="statw" type="text" inputmode="decimal" value="${toU(s.Wout)}" title="The cabinet's outside width (into the screen). Type a new one: 17, 17.5\", 44 cm… (no unit: the grid's)" aria-label="Outside width"> wide · ${fmtV(s.Vext, 0)}</span>`,
    );
  }
  if (tool === 'panel' || tool === 'fabric')
    chips.push(`<span class="chip">Drawing: ${align === 'center' ? 'centre-line' : align + ' face'} (X)</span>`);
  for (const w of (A && A.warnings) || []) chips.push(`<span class="chip warn">${esc(w)}</span>`);
  if (!drag)
    for (const d of design.drivers) {
      const hb = driverHits(d);
      if (hb)
        chips.push(
          `<span class="chip warn">${esc((specOf(d.key) || {}).m || 'Driver')} cuts into ${esc(hitName(hb))} — move it, rear-mount it, or flip the basket.</span>`,
        );
    }
  el.innerHTML = chips.join('');
  const w = $('statW');
  if (w) {
    w.style.width = Math.max(3, w.value.length + 1) + 'ch';
    w.onkeydown = (e) => {
      e.stopPropagation(); // the app's own keys stay out of it
      if (e.key === 'Enter') w.blur();
      if (e.key === 'Escape') {
        w.value = '';
        w.blur();
      }
    };
    w.onblur = () => {
      const txt = w.value.trim(),
        v = parseLen(txt);
      if (txt && isFinite(v)) {
        const r = widthRange(),
          W = Math.min(r.max, Math.max(r.min, v - 2 * design.t));
        if (Math.abs(W - design.W) > 0.05) {
          commit();
          design.W = W;
          if (W !== v - 2 * design.t)
            flash(
              `Width kept between ${fmtL(r.min + 2 * design.t)} and ${fmtL(r.max + 2 * design.t)} outside for this driver.`,
            );
          changed();
          return;
        }
      }
      renderStatus();
    };
  }
}
// ---- part roles & names (auto-deduced in HornGeom.inferParts; a human choice in panel.role / panel.name wins)
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
function partInfo(id) {
  return (A && A.parts && A.parts.find((q) => q.id === id)) || null;
}
function roleOf(p) {
  if (p.role) return p.role;
  const pi = partInfo(p.id);
  return pi ? pi.auto : 'other';
}
function partNames() {
  const map = new Map(),
    counts = {},
    seen = {};
  design.panels.forEach((p) => {
    const r = roleOf(p);
    counts[r] = (counts[r] || 0) + 1;
  });
  design.panels.forEach((p) => {
    const r = roleOf(p);
    seen[r] = (seen[r] || 0) + 1;
    map.set(p.id, p.name || cap(r) + (counts[r] > 1 ? ' ' + seen[r] : ''));
  });
  return map;
}
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

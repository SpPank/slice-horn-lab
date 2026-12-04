// src/app/21-viewports-3d.js: Viewports (Right, Top, Perspective, Front): layout, docking, maximizing; building and
// syncing the 3-D scene (Horn3D) and picking in it.
// One of the app's parts: build.js joins src/app/*.js in order inside one function, so they share one scope.

// ================================================================ viewports and the 3-D view
// The side-view drawing is one viewport; Top, Perspective and Front are WebGL views of the same boards extruded across
// the cabinet width (window.Horn3D). Layouts: '2d' drawing only, '3d' one 3-D view, 'split' drawing + Perspective,
// 'four' Rhino's 4View (Top | Perspective over Front | drawing).
const VPS = [
  { id: 'top', el: $('vpTop'), view: 'Top' },
  { id: 'persp', el: $('vpPersp'), view: 'Perspective' },
  { id: 'front', el: $('vpFront'), view: 'Front' },
];
VPS.forEach((v) => {
  v.canvas = v.el.querySelector('canvas');
  v.title = v.el.querySelector('.vptitle');
  v.v3 = null;
  v.fresh = true;
  v.stale = true;
  v.failed = false;
});
let activeVp = '2d',
  defLayout = '2d'; // defLayout: drawing + Perspective when there is room for both (set at start-up)
function layoutNow() {
  return UI.layout || defLayout;
}
function shownVps() {
  const l = layoutNow();
  return l === '2d'
    ? ['2d']
    : l === '3d'
      ? [UI.max3d || 'persp']
      : l === 'split'
        ? ['2d', 'persp']
        : ['top', 'persp', 'front', '2d'];
}
function setLayout(l) {
  UI.layout = l;
  saveUI();
  applyLayout();
}
function applyLayout() {
  const l = layoutNow(),
    shown = shownVps(),
    vps = $('vps');
  vps.dataset.layout = l;
  vpGrid();
  $('vp2d').classList.toggle('show', shown.includes('2d'));
  for (const v of VPS) v.el.classList.toggle('show', shown.includes(v.id));
  if (!shown.includes(activeVp)) activeVp = shown[0];
  refit3d(); // the viewports change shape, so each 3-D view re-frames the model (keeping its direction)
  markVps();
  renderTools();
  requestAnimationFrame(() => {
    resize();
    if (shown.includes('2d') && fitOk()) {
      fit();
      fitted = true;
      draw();
    }
    sync3d(true);
    placeVpSplit();
  });
}
/** the split layout's grid: side by side or stacked (as dragged into place, else stacked when the drawing area is
 *  narrow), which view first, and the sizes. Called by applyLayout and whenever the drawing area changes size. */
function vpGrid() {
  const l = layoutNow(),
    vps = $('vps'),
    sp = UI.split || {};
  const col = l === 'split' && (sp.dir ? sp.dir === 'col' : $('board').clientWidth < 640),
    pFirst = l === 'split' && sp.first === 'persp';
  if (col) vps.dataset.stack = '1';
  else delete vps.dataset.stack;
  $('vp2d').style.order = l === 'split' ? (pFirst ? 2 : 1) : '';
  $('vpPersp').style.order = l === 'split' ? (pFirst ? 1 : 2) : '';
  const sizes = vpSizes(); // the drawing's share: dragged with the handle between the views (default 60 %)
  vps.style.gridTemplateColumns = l === 'split' && !col ? sizes : '';
  vps.style.gridTemplateRows = l === 'split' && col ? sizes : '';
}
/** grid sizes for the split layout from the drawing's share of the space */
function vpSizes() {
  const f = Math.min(0.85, Math.max(0.15, UI.split2d || 0.6)),
    pFirst = (UI.split || {}).first === 'persp';
  const a = pFirst ? 1 - f : f; // share of the first pane
  return `minmax(0, ${a.toFixed(4)}fr) minmax(0, ${(1 - a).toFixed(4)}fr)`;
}
/** the handle between the drawing and the 3-D view: drag it to give one more room */
let vpSplitEl = null;
function placeVpSplit() {
  const vps = $('vps');
  if (!vps) return;
  if (!vpSplitEl) {
    vpSplitEl = document.createElement('div');
    vpSplitEl.id = 'vpSplit';
    vpSplitEl.title = 'Drag to resize the drawing and the 3-D view (double-click: back to 60 / 40)';
    vps.appendChild(vpSplitEl);
    vpSplitEl.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      try {
        vpSplitEl.setPointerCapture(e.pointerId);
      } catch (err) {}
      vpSplitEl.classList.add('drag');
      let raf = 0;
      const move = (ev) => {
        const r = vps.getBoundingClientRect(),
          col = !!vps.dataset.stack,
          pFirst = (UI.split || {}).first === 'persp';
        const a = col ? (ev.clientY - r.top) / r.height : (ev.clientX - r.left) / r.width; // first pane's share
        UI.split2d = Math.min(0.85, Math.max(0.15, pFirst ? 1 - a : a));
        if (col) vps.style.gridTemplateRows = vpSizes();
        else vps.style.gridTemplateColumns = vpSizes();
        placeVpSplit();
        if (!raf)
          raf = requestAnimationFrame(() => {
            raf = 0;
            resize();
            draw();
            sync3d(true);
          });
      };
      const up = () => {
        vpSplitEl.removeEventListener('pointermove', move);
        vpSplitEl.removeEventListener('pointerup', up);
        vpSplitEl.classList.remove('drag');
        saveUI();
        resize();
        draw();
        sync3d(true);
      };
      vpSplitEl.addEventListener('pointermove', move);
      vpSplitEl.addEventListener('pointerup', up);
    });
    vpSplitEl.addEventListener('dblclick', () => {
      UI.split2d = 0.6;
      saveUI();
      applyLayout();
    });
    if (window.ResizeObserver) new ResizeObserver(() => placeVpSplit()).observe(vps);
  }
  const on = layoutNow() === 'split';
  vpSplitEl.style.display = on ? '' : 'none';
  if (!on) return;
  const first = (UI.split || {}).first === 'persp' ? $('vpPersp') : $('vp2d'),
    r = vps.getBoundingClientRect(),
    f = first.getBoundingClientRect(),
    col = !!vps.dataset.stack;
  vpSplitEl.classList.toggle('col', col);
  if (col)
    Object.assign(vpSplitEl.style, {
      left: '0',
      right: '0',
      width: '',
      top: f.bottom - r.top - 4 + 'px',
      height: '10px',
      bottom: '',
    });
  else
    Object.assign(vpSplitEl.style, {
      top: '0',
      bottom: '0',
      height: '',
      left: f.right - r.left - 4 + 'px',
      width: '10px',
      right: '',
    });
}
/** Side view and Perspective (split layout): drag one by its name tab onto the other and drop it on that view's
 *  left / right / top / bottom half to put it on that side. A click without a drag still opens the view menu. */
let vpDock = null,
  vpDockClickBlock = false;
function vpDockStart(e, id) {
  if (e.button !== 0 || layoutNow() !== 'split') return;
  vpDock = { id, x: e.clientX, y: e.clientY, on: false, zone: null };
  const move = (ev) => {
    const d = vpDock;
    if (!d) return;
    if (!d.on && Math.hypot(ev.clientX - d.x, ev.clientY - d.y) < 6) return;
    d.on = true;
    ev.preventDefault();
    const other = d.id === '2d' ? $('vpPersp') : $('vp2d'),
      r = other.getBoundingClientRect();
    const inside = ev.clientX >= r.left && ev.clientX <= r.right && ev.clientY >= r.top && ev.clientY <= r.bottom;
    let ov = other.querySelector('.vpdrop');
    if (!ov) {
      ov = document.createElement('div');
      ov.className = 'vpdrop';
      other.appendChild(ov);
    }
    if (!inside) {
      d.zone = null;
      ov.dataset.zone = '';
      return;
    }
    const fx = (ev.clientX - r.left) / r.width,
      fy = (ev.clientY - r.top) / r.height;
    const dist = { left: fx, right: 1 - fx, top: fy, bottom: 1 - fy }; // the nearest edge decides
    d.zone = Object.keys(dist).reduce((a, k) => (dist[k] < dist[a] ? k : a), 'left');
    ov.dataset.zone = d.zone;
    ov.textContent = {
      left: 'Put it on the left',
      right: 'Put it on the right',
      top: 'Put it on top',
      bottom: 'Put it underneath',
    }[d.zone];
    document.body.style.cursor = 'grabbing';
  };
  const up = () => {
    document.removeEventListener('pointermove', move, true);
    document.removeEventListener('pointerup', up, true);
    document.querySelectorAll('.vpdrop').forEach((n) => n.remove());
    document.body.style.cursor = '';
    const d = vpDock;
    vpDock = null;
    if (!d || !d.on) return;
    vpDockClickBlock = true;
    setTimeout(() => {
      vpDockClickBlock = false;
    }, 0); // the drag's click doesn't open the menu
    if (!d.zone) return;
    const first = d.zone === 'left' || d.zone === 'top' ? d.id : d.id === '2d' ? 'persp' : '2d';
    UI.split = { dir: d.zone === 'left' || d.zone === 'right' ? 'row' : 'col', first };
    saveUI();
    applyLayout();
  };
  document.addEventListener('pointermove', move, true);
  document.addEventListener('pointerup', up, true);
}
/** Mic and DSP panels: drag one by its name onto the other and drop it on that panel's top / bottom / left / right half */
document.addEventListener('pointerdown', (e) => {
  const t = e.target.closest && e.target.closest('#sideScroll .bartitle');
  if (!t || e.button !== 0) return;
  const me = t.closest('[data-bar]'),
    id = me && me.dataset.bar,
    other = document.querySelector(`#sideScroll [data-bar="${id === 'mic' ? 'dsp' : 'mic'}"]`);
  if (!id || !other) return;
  e.preventDefault();
  const d = { id, x: e.clientX, y: e.clientY, on: false, zone: null };
  const move = (ev) => {
    if (!d.on && Math.hypot(ev.clientX - d.x, ev.clientY - d.y) < 6) return;
    d.on = true;
    ev.preventDefault();
    document.body.style.cursor = 'grabbing';
    const r = other.getBoundingClientRect(),
      inside = ev.clientX >= r.left && ev.clientX <= r.right && ev.clientY >= r.top && ev.clientY <= r.bottom;
    let ov = other.querySelector(':scope > .vpdrop');
    if (!ov) {
      ov = document.createElement('div');
      ov.className = 'vpdrop';
      other.appendChild(ov);
    }
    if (!inside) {
      d.zone = null;
      ov.dataset.zone = '';
      return;
    }
    // nearest edge, measured in pixels (the panels are wide and short, so fractions would always say top / bottom)
    const dist = {
      left: ev.clientX - r.left,
      right: r.right - ev.clientX,
      top: ev.clientY - r.top,
      bottom: r.bottom - ev.clientY,
    };
    dist.left *= (r.height / r.width) * 2;
    dist.right *= (r.height / r.width) * 2; // left / right only near the ends
    d.zone = Object.keys(dist).reduce((a, k) => (dist[k] < dist[a] ? k : a), 'top');
    ov.dataset.zone = d.zone;
    ov.textContent = {
      left: 'Put it on the left',
      right: 'Put it on the right',
      top: 'Put it above',
      bottom: 'Put it below',
    }[d.zone];
  };
  const up = () => {
    document.removeEventListener('pointermove', move, true);
    document.removeEventListener('pointerup', up, true);
    document.querySelectorAll('#sideScroll .vpdrop').forEach((n) => n.remove());
    document.body.style.cursor = '';
    if (!d.on || !d.zone) return;
    const first = d.zone === 'left' || d.zone === 'top' ? d.id : d.id === 'mic' ? 'dsp' : 'mic';
    UI.bars = { dir: d.zone === 'left' || d.zone === 'right' ? 'row' : 'col', first };
    saveUI();
    refreshLegend();
  };
  document.addEventListener('pointermove', move, true);
  document.addEventListener('pointerup', up, true);
});
/** Rhino: double-click a viewport title to maximise it, again to go back */
function toggleMax(id) {
  const l = layoutNow();
  if (l === '2d' || l === '3d') {
    setLayout(UI.prev && UI.prev !== l ? UI.prev : 'split');
    return;
  }
  UI.prev = l;
  if (id !== '2d') UI.max3d = id;
  setLayout(id === '2d' ? '2d' : '3d');
}
function markVps() {
  if (!design) return;
  const many = shownVps().length > 1;
  $('vp2d').classList.toggle('on', many && activeVp === '2d');
  $('vpTitle2d').textContent = (RH() ? (design.mirror ? 'Left' : 'Right') : viewOf('2d')) + ' ▾';
  for (const v of VPS) {
    v.el.classList.toggle('on', many && activeVp === v.id);
    v.title.textContent = (v.v3 ? v.v3.cam.name : v.view) + ' ▾';
  }
}
function setActiveVp(id) {
  if (activeVp === id) return;
  activeVp = id;
  markVps();
}
function ensure3d(v) {
  if (v.v3 || v.failed) return v.v3;
  try {
    v.v3 = window.Horn3D ? window.Horn3D.create(v.canvas) : null;
  } catch (e) {
    console.error(e);
    v.v3 = null;
  }
  if (!v.v3) {
    v.failed = true;
    const m = document.createElement('div');
    m.className = 'vpmsg';
    m.textContent = 'The 3-D view needs WebGL, which is switched off or unavailable in this browser.';
    v.el.appendChild(m);
    return null;
  }
  v.v3.setView(v.view);
  attach3d(v);
  return v.v3;
}
const col01 = (hex) => rgbArr(hex).map((q) => q / 255);
/** every board, the two side panels and the drivers as meshes for the 3-D views */
function scene3d() {
  const H3 = window.Horn3D,
    W = design.W,
    t = design.t,
    objs = [];
  const wood = col01(design.material === 'mdf' ? C.mdf : C.birch),
    edge = col01(design.material === 'mdf' ? C['mdf-edge'] : C['birch-edge']);
  const dark = rgbArr(C.bg).reduce((a, q) => a + q, 0) < 380;
  const drvBody = dark ? [0.46, 0.47, 0.5] : [0.3, 0.31, 0.33],
    drvCone = dark ? [0.2, 0.2, 0.22] : [0.13, 0.13, 0.14],
    drvEdge = dark ? [0.8, 0.82, 0.85] : [0.08, 0.08, 0.09];
  try {
    HG.computeJoints(design);
  } catch (e) {}
  // d.n drivers sit side by side across the width when they fit, otherwise one is drawn in the middle
  const across = (d) => {
    const n = Math.max(1, Math.round(d.n || 1)),
      m = n * driverDims(d.key).outer <= W + 0.5 ? n : 1;
    return Array.from({ length: m }, (_, i) => (W * (i + 0.5)) / m + (d.zo || 0)); // (zo: moved across the width)
  };
  const holes = new Map();
  /** a driver's cutout: round, or a horn's rectangle (rs along the board, rx across) */
  const holeOf = (d, cx) => {
    const hn = hornFor(d);
    if (isCD(specOf(d.key)))
      return hn
        ? {
            x: d.x,
            y: d.y,
            cx,
            r: Math.max(hn.cutW, hn.cutH) / 2,
            rect: true,
            rs: (d.hrot ? hn.cutW : hn.cutH) / 2,
            rx: (d.hrot ? hn.cutH : hn.cutW) / 2,
          }
        : { x: d.x, y: d.y, cx, r: ((specOf(d.key) || {}).Exit || 25) / 2 + 6 };
    const dm = driverDims(d.key),
      hole = { x: d.x, y: d.y, cx, r: dm.cutout / 2 };
    // flush mount: a rebate the flange's size (and a hair over), as deep as the flange, in the face it fires from
    if (d.mountStyle === 'flush')
      hole.reb = { R: dm.outer / 2 + 0.5, depth: Math.max(4, dm.flange * 0.6), n: [d.nx, d.ny] };
    return hole;
  };
  for (const d of design.drivers) {
    if (!d.mount) continue;
    for (const cx of across(d)) {
      if (!holes.has(d.mount.pid)) holes.set(d.mount.pid, []);
      holes.get(d.mount.pid).push(holeOf(d, cx));
    }
  }
  const pts = [];
  for (const p of design.panels) {
    const hs = holes.get(p.id),
      // bevelled corners in 3-D (a board with driver holes keeps its four corners: the holes are cut from those)
      q = (hs && hs.length ? HG.panelQuad(p, t) : HG.panelOutline(p, t)).map((v) => [v.x, v.y]);
    pts.push(...q);
    for (const o of copyOffsets3(design))
      objs.push({
        key: p.arc ? 'arc:' + p.arc : 'panel:' + p.id,
        mesh: H3.board(q, o, W + o, hs && hs.map((h) => ({ ...h, cx: h.cx + o }))),
        color: p.fabric ? col01(C.muted) : wood,
        edge,
        ...(p.fabric ? { alpha: 0.25 } : {}),
        sel: p.arc ? isSel('arc', p.arc) : isSel('panel', p.id),
      });
  }
  if (pts.length >= 3 && UI.sides !== 'hide') {
    // side panels: the outline around all the boards
    const hl = H3.hull(pts);
    if (hl.length >= 3)
      for (const o of copyOffsets3(design))
        for (const [k, x0, x1] of [
          ['side:a', -t, 0],
          ['side:b', W, W + t],
        ])
          objs.push({
            key: k,
            mesh: H3.prism(hl, x0 + o, x1 + o),
            color: wood,
            edge,
            alpha: UI.sides === 'ghost' ? 0.13 : 1,
            nopick: true,
          });
  }
  /** a compression driver on its horn in 3-D: the flange, the body lofted from the cutout to the collar, the flare inside
   *  lofted from the round throat to the mouth, the collar and the driver behind (sections: superellipses, round to square) */
  const cdMesh = (d, loc, cx, body, cone) => {
    const hn = loc.horn,
      L = Math.hypot(d.nx, d.ny) || 1,
      nx = d.nx / L,
      ny = d.ny / L,
      ux = ny,
      uy = -nx,
      t = design.t;
    const P = (a, u, v) => [cx + a, d.x + ux * u + nx * v, d.y + uy * u + ny * v]; // a across the width, u up the board, v out of its face
    const drvProf = [[0, loc.vThroat]].concat(
      loc.prof.slice(loc.prof.findIndex((q) => q[1] <= loc.vThroat && q[0] >= loc.Rd - 1e-6)),
    );
    body.add(H3.revolve(drvProf, [d.x, d.y], [d.nx, d.ny], cx)); // the driver
    if (!hn) {
      body.add(
        H3.revolve(
          [
            [loc.rc + 6, t / 2],
            [loc.rc + 6, loc.vThroat],
          ],
          [d.x, d.y],
          [d.nx, d.ny],
          cx,
        ),
      );
      return;
    }
    const sw = (q) => (d.hrot ? [q[1], q[0]] : q); // [across, up] half-sizes
    const [fa, fu] = sw([hn.flangeW / 2, hn.flangeH / 2]),
      [ma, mu] = sw([hn.mouthW / 2, hn.mouthH / 2]),
      [ca, cu] = sw([hn.cutW / 2, hn.cutH / 2]);
    const N = 32,
      ring = (a, u, p, v) =>
        Array.from({ length: N }, (_, i) => {
          const th = (i / N) * 2 * Math.PI,
            c0 = Math.cos(th),
            s0 = Math.sin(th);
          return P(
            a * Math.sign(c0) * Math.pow(Math.abs(c0), 2 / p),
            u * Math.sign(s0) * Math.pow(Math.abs(s0), 2 / p),
            v,
          );
        });
    const loft = (m, rings, rims) => {
      for (let k = 0; k < rings.length - 1; k++)
        for (let i = 0; i < N; i++) {
          const j = (i + 1) % N;
          m.quad(rings[k][i], rings[k][j], rings[k + 1][j], rings[k + 1][i]);
        }
      for (const k of rims) for (let i = 0; i < N; i++) m.line(rings[k][i], rings[k][(i + 1) % N]);
    };
    // flange: a frame from the board face to the mouth plane
    const fr = [P(-fa, -fu, 0), P(fa, -fu, 0), P(fa, fu, 0), P(-fa, fu, 0)],
      fo = (q, v) => [q[0], q[1] + nx * v, q[2] + ny * v];
    const ff = fr.map((q) => fo(q, loc.vm)),
      fb = fr.map((q) => fo(q, t / 2)),
      mi = [P(-ma, -mu, loc.vm), P(ma, -mu, loc.vm), P(ma, mu, loc.vm), P(-ma, mu, loc.vm)];
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4;
      body.quad(ff[i], ff[j], mi[j], mi[i]);
      body.quad(fb[i], fb[j], ff[j], ff[i]);
      body.line(ff[i], ff[j]);
      body.line(fb[i], fb[j]);
      body.line(ff[i], fb[i]);
      body.line(mi[i], mi[j]);
    }
    // the body behind the board, from the cutout to the collar
    const rc = (hn.collar || 50) / 2,
      vB = loc.vThroat + (hn.collarL || 40),
      outer = [];
    for (let k = 0; k <= 8; k++) {
      const a = k / 8,
        s = Math.pow(1 - a, 1.8);
      outer.push(ring(rc + (ca - rc) * s, rc + (cu - rc) * s, 2 + 8 * s, t / 2 + (vB - t / 2) * a));
    }
    loft(body, outer, [0, 8]);
    body.add(
      H3.revolve(
        [
          [rc, vB],
          [rc, loc.vThroat],
          [loc.rc, loc.vThroat],
        ],
        [d.x, d.y],
        [d.nx, d.ny],
        cx,
      ),
    ); // collar
    // the flare inside: area exponential, round at the throat, the mouth's shape at the mouth
    const vF = loc.vm - hn.L,
      inner = [];
    for (let k = 0; k <= 12; k++) {
      const a = k / 12,
        p = HG.hornProfile(hn, hn.L * a),
        [aa, u] = sw([p.w, p.h]);
      inner.push(ring(aa, u, 2 + 8 * Math.pow(a, 0.7), vF + hn.L * a));
    }
    loft(cone, inner, [0]);
  };
  /** one driver's 3-D body and cone at the given positions across the width (reads `design` for board thickness and custom drivers) */
  const drvMesh = (d, xs) => {
    const loc = driverLocal(d),
      body = new H3.Mesh(),
      cone = new H3.Mesh(),
      c = [d.x, d.y],
      n = [d.nx, d.ny];
    if (loc.prof) {
      for (const cx of xs) cdMesh(d, loc, cx, body, cone);
      return { body, cone };
    }
    const cz0 = loc.cone[0][1],
      cz1 = loc.cone[2][1],
      r0 = loc.cone[1][0],
      r1 = loc.cone[2][0],
      rin = loc.dm.cutout / 2;
    for (const cx of xs) {
      if (loc.outline) {
        const pr = loc.outline.slice(0, loc.outline.length / 2);
        body.add(H3.revolve(pr.concat([[0, pr[pr.length - 1][1]]]), c, n, cx));
      } else {
        const f0 = loc.flange[0][1],
          f1 = loc.flange[2][1];
        body.add(
          H3.revolve(
            [
              [rin, f0],
              [loc.R, f0],
              [loc.R, f1],
              [rin, f1],
            ],
            c,
            n,
            cx,
          ),
        );
        body.add(
          H3.revolve(
            [
              [rin, loc.basket[0][1]],
              [loc.basket[2][0], loc.basket[2][1]],
            ],
            c,
            n,
            cx,
          ),
        );
        body.add(
          H3.revolve(
            [
              [0, loc.magnet[0][1]],
              [loc.rm, loc.magnet[0][1]],
              [loc.rm, loc.magnet[2][1]],
              [0, loc.magnet[2][1]],
            ],
            c,
            n,
            cx,
          ),
        );
      }
      if (rin > r0)
        body.add(
          H3.revolve(
            [
              [rin, cz0],
              [r0, cz0],
            ],
            c,
            n,
            cx,
          ),
        ); // surround
      cone.add(
        H3.revolve(
          [
            [r0, cz0],
            [r1, cz1],
            [0, cz1 + (cz0 - cz1) * 0.25],
          ],
          c,
          n,
          cx,
        ),
      ); // cone + dust cap
    }
    return { body, cone };
  };
  for (const o of otherCabs()) {
    // the project's other cabinets, see-through, centred on the same middle plane, with their drivers
    const off = (W - (o.d.W || W)) / 2 + ((room && room.side) || 1) * (cabZ(o.d) - cabZ(design)),
      w2 = o.d.W || W,
      t2 = o.d.t || t,
      all = [],
      keep = design,
      holes2 = new Map(),
      meshes = [];
    design = o.d; // driver sizes and board thickness are that cabinet's
    try {
      for (const d of o.d.drivers || []) {
        const dm = driverDims(d.key),
          n = Math.max(1, Math.round(d.n || 1)),
          m = n * dm.outer <= w2 + 0.5 ? n : 1;
        const xs = copyOffsets3(o.d).flatMap((oc) =>
          Array.from({ length: m }, (_, i) => off + oc + (w2 * (i + 0.5)) / m),
        );
        if (d.mount)
          for (const cx of xs) {
            if (!holes2.has(d.mount.pid)) holes2.set(d.mount.pid, []);
            holes2.get(d.mount.pid).push(holeOf(d, cx));
          }
        meshes.push(drvMesh(d, xs));
      }
    } catch (e) {
      console.warn('other cabinet drivers', e);
    } finally {
      design = keep;
    }
    const ocs = copyOffsets3(o.d);
    o.quads.forEach((q0, k) => {
      const q = q0.map((v) => [v.x, v.y]);
      all.push(...q);
      const pid = o.d.panels[k] && o.d.panels[k].id,
        hs = holes2.get(pid);
      for (const oc of ocs)
        objs.push({
          key: 'other:' + o.i,
          mesh: H3.board(q, off + oc, off + w2 + oc, hs && hs.filter((h) => h.cx > off + oc && h.cx < off + oc + w2)),
          color: wood,
          edge,
          alpha: 0.35,
          nopick: true,
        });
    });
    if (all.length >= 3 && UI.sides !== 'hide') {
      const hl = H3.hull(all);
      if (hl.length >= 3)
        for (const oc of ocs)
          for (const [x0, x1] of [
            [off - t2, off],
            [off + w2, off + w2 + t2],
          ])
            objs.push({
              key: 'other:' + o.i,
              mesh: H3.prism(hl, x0 + oc, x1 + oc),
              color: wood,
              edge,
              alpha: 0.18,
              nopick: true,
            });
    }
    for (const g of meshes) {
      objs.push({ key: 'other:' + o.i, mesh: g.body, color: drvBody, edge: drvEdge, alpha: 0.5, nopick: true });
      objs.push({ key: 'other:' + o.i, mesh: g.cone, color: drvCone, edge: drvEdge, alpha: 0.5, nopick: true });
    }
  }
  for (const d of design.drivers) {
    const { body, cone } = drvMesh(
      d,
      copyOffsets3(design).flatMap((o) => across(d).map((x) => x + o)),
    );
    const s = isSel('driver', d.id);
    objs.push({ key: 'driver:' + d.id, mesh: body, color: drvBody, edge: drvEdge, sel: s });
    objs.push({ key: 'driver:' + d.id, mesh: cone, color: drvCone, edge: drvEdge, sel: s });
  }
  // rotation (tilt, then turn) of each cabinet's meshes, every copy about its own centre
  {
    const sd3 = (room && room.side) || 1;
    const rot3 = (mesh, Rs, centres) => {
      // Rs[k]: copy k's rotation (null: leave it)
      const f = (arr, stride, withN) => {
        for (let i = 0; i < arr.length; i += stride) {
          const X = arr[i],
            k = centres.reduce((b, c, j) => (Math.abs(X - c) < Math.abs(X - centres[b]) ? j : b), 0),
            Xc = centres[k],
            R = Rs[k];
          if (!R) continue;
          const p = rotPt(R, arr[i + 1], arr[i + 2], (X - Xc) / sd3);
          arr[i] = Xc + sd3 * p.z;
          arr[i + 1] = p.x;
          arr[i + 2] = p.y;
          if (withN) {
            const n = rotPt(
              { px: 0, py: 0, ct: R.ct, st: R.st, cp: R.cp, sp: R.sp },
              arr[i + 4],
              arr[i + 5],
              arr[i + 3] / sd3,
            );
            arr[i + 3] = sd3 * n.z;
            arr[i + 4] = n.x;
            arr[i + 5] = n.y;
          }
        }
      };
      f(mesh.t, 6, true);
      f(mesh.l, 3, false);
    };
    const Ra = copyOffsets(design).map((_, k) => cabRot(design, k)),
      ca = copyOffsets3(design).map((o) => o + W / 2);
    if (Ra.some(Boolean)) for (const ob of objs) if (/^(panel|arc|side|driver):/.test(ob.key)) rot3(ob.mesh, Ra, ca);
    if (design.hidden)
      for (const ob of objs)
        if (/^(panel|arc|side|driver):/.test(ob.key)) ob.alpha = Math.min(ob.alpha == null ? 1 : ob.alpha, 0.15);
    proj.cabs.forEach((d, i) => {
      if (i === proj.active || !d) return;
      const Rs = copyOffsets(d).map((_, k) => cabRot(d, k));
      if (!Rs.some(Boolean)) return;
      const w2 = d.W || W,
        off = (W - w2) / 2 + sd3 * (cabZ(d) - cabZ(design)),
        cs = copyOffsets3(d).map((oc) => off + oc + w2 / 2);
      for (const ob of objs) if (ob.key === 'other:' + i) rot3(ob.mesh, Rs, cs);
    });
  }
  // the room the mic hears: floor, ceiling, back wall and side walls as faint slabs (open at the front, 1.5 m past
  // the mic), and the mic itself. Across the width, the cabinets' middle plane is W / 2; + is toward the right-hand
  // wall as you face the speakers from the mic. Left out of the camera's framing so the cabinets stay in view.
  if (micOn() && room) {
    const rm = room,
      mc = proj.mic,
      sd = rm.side || 1,
      T = 20,
      mid = W / 2;
    const zx = (z) => mid + sd * (z - cabZ(design)); // room sideways position -> 3-D across-width
    npcZX = zx;
    objs.push(...npcObjs(zx));
    const zL = zx(-rm.Wr / 2),
      zR = zx(rm.Wr / 2),
      za = Math.min(zL, zR),
      zb = Math.max(zL, zR);
    const across = rm.sides ? [za, zb] : [mid - Math.max(rm.Wr / 2, 2000), mid + Math.max(rm.Wr / 2, 2000)];
    const xb = rm.xw,
      xf = isFinite(rm.xf) ? rm.xf : sd > 0 ? Math.min(mc.x, rm.x0) - 1500 : Math.max(mc.x, rm.x1) + 1500; // to the furthest object
    const yTop = rm.ceil ? rm.yc : rm.yf + 3000;
    const rect = (x0, x1, y0, y1) => [
      [x0, y0],
      [x1, y0],
      [x1, y1],
      [x0, y1],
    ];
    const room3 = col01(C.muted),
      roomEdge = col01(C.muted);
    const slab = (poly, a0, a1, alpha) =>
      objs.push({
        key: 'room',
        mesh: H3.prism(poly, a0, a1),
        color: room3,
        edge: roomEdge,
        alpha,
        nopick: true,
        nofit: true,
      });
    if (rm.floor) slab(rect(xf, xb, rm.yf - T, rm.yf), across[0], across[1], 0.16);
    if (rm.ceil) slab(rect(xf, xb, rm.yc, rm.yc + T), across[0], across[1], 0.06);
    if (rm.wall) slab(rect(xb, xb + sd * T, rm.yf, yTop), across[0], across[1], 0.08);
    if (rm.sides) {
      slab(rect(xf, xb, rm.yf, yTop), za - T, za, 0.06);
      slab(rect(xf, xb, rm.yf, yTop), zb, zb + T, 0.06);
    }
    for (const q of rm.panels || []) {
      // acoustic panels
      if (q.derived) continue;
      const ox = (o) => xb - sd * o,
        pc = col01(KIND(q).col),
        slab3 = (poly, a0, a1) => {
          const mesh = H3.prism(poly, a0, a1);
          if (q._rot) {
            // tilted / turned copy: rotate about its centre (3-D across = room z)
            const M = q._box.M,
              c = q._box.c,
              A0 = zx(0),
              kz = zx(1) - zx(0),
              mv = (v) => [0, 1, 2].map((k) => M[k][0] * v[0] + M[k][1] * v[1] + M[k][2] * v[2]);
            const f = (arr, stride, withN) => {
              for (let i = 0; i < arr.length; i += stride) {
                const p = mv([arr[i + 1] - c[0], arr[i + 2] - c[1], (arr[i] - A0) / kz - c[2]]);
                arr[i + 1] = c[0] + p[0];
                arr[i + 2] = c[1] + p[1];
                arr[i] = A0 + kz * (c[2] + p[2]);
                if (withN) {
                  const n = mv([arr[i + 4], arr[i + 5], arr[i + 3] / kz]);
                  arr[i + 4] = n[0];
                  arr[i + 5] = n[1];
                  arr[i + 3] = kz * n[2];
                }
              }
            };
            f(mesh.t, 6, true);
            f(mesh.l, 3, false);
          }
          objs.push({ key: 'room', mesh, color: pc, edge: pc, alpha: 0.55, nopick: true, nofit: true });
        };
      if (q.part === 'seat') continue; // drawn with its back, as one L
      if (q.part === 'back') {
        const st = rm.panels.find((p) => p.grp === q.grp && p.part === 'seat'),
          b = q._box;
        if (!st) continue;
        const L = couchL(b, st._box, q.wall, sd),
          A0 = zx(0),
          kz = zx(1) - zx(0);
        let mesh;
        if (L.ax === 0) {
          const a = zx(b.z0),
            c = zx(b.z1);
          mesh = H3.prism(L.poly, Math.min(a, c), Math.max(a, c));
        } else {
          // a side wall: the L is across the room (z); extrude along x, then put z into the 3-D across slot
          mesh = H3.prism(L.poly, Math.min(b.x0, st._box.x0), Math.max(b.x1, st._box.x1));
          const sw = (arr, stride, withN) => {
            for (let i = 0; i < arr.length; i += stride) {
              const x = arr[i],
                z = arr[i + 1];
              arr[i] = A0 + kz * z;
              arr[i + 1] = x;
              if (withN) {
                const nx = arr[i + 3],
                  nz = arr[i + 4];
                arr[i + 3] = kz * nz;
                arr[i + 4] = nx;
              }
            }
          };
          sw(mesh.t, 6, true);
          sw(mesh.l, 3, false);
        }
        if (q._rot) {
          // a turned couch: about its centre
          const M = b.M,
            c = b.c,
            mv = (v) => [0, 1, 2].map((k) => M[k][0] * v[0] + M[k][1] * v[1] + M[k][2] * v[2]);
          const f = (arr, stride, withN) => {
            for (let i = 0; i < arr.length; i += stride) {
              const p = mv([arr[i + 1] - c[0], arr[i + 2] - c[1], (arr[i] - A0) / kz - c[2]]);
              arr[i + 1] = c[0] + p[0];
              arr[i + 2] = c[1] + p[1];
              arr[i] = A0 + kz * (c[2] + p[2]);
              if (withN) {
                const n = mv([arr[i + 4], arr[i + 5], arr[i + 3] / kz]);
                arr[i + 4] = n[0];
                arr[i + 5] = n[1];
                arr[i + 3] = kz * n[2];
              }
            }
          };
          f(mesh.t, 6, true);
          f(mesh.l, 3, false);
        }
        objs.push({ key: 'room', mesh, color: pc, edge: pc, alpha: 0.55, nopick: true, nofit: true });
        continue;
      }
      if (q._box) {
        const b = q._box,
          a = zx(b.z0),
          c = zx(b.z1);
        slab3(rect(b.x0, b.x1, b.y0, b.y1), Math.min(a, c), Math.max(a, c));
        continue;
      }
      const ac = (u) => [Math.min(zx(u - q.w / 2), zx(u + q.w / 2)), Math.max(zx(u - q.w / 2), zx(u + q.w / 2))];
      if (q.surf === 'back') {
        const [a, b] = ac(q.u);
        slab3(
          rect(Math.min(xb, xb - sd * q.d), Math.max(xb, xb - sd * q.d), rm.yf + q.v - q.h / 2, rm.yf + q.v + q.h / 2),
          a,
          b,
        );
      } else if (q.surf === 'ceil' || q.surf === 'floor') {
        const [a, b] = ac(q.u),
          y0 = q.surf === 'ceil' ? rm.yc - q.d : rm.yf;
        slab3(
          rect(
            Math.min(ox(q.v - q.h / 2), ox(q.v + q.h / 2)),
            Math.max(ox(q.v - q.h / 2), ox(q.v + q.h / 2)),
            y0,
            y0 + q.d,
          ),
          a,
          b,
        );
      } else {
        const zw = q.surf === 'left' ? -rm.Wr / 2 : rm.Wr / 2,
          zi = q.surf === 'left' ? zw + q.d : zw - q.d,
          a = Math.min(zx(zw), zx(zi)),
          b = Math.max(zx(zw), zx(zi));
        slab3(
          rect(
            Math.min(ox(q.u - q.w / 2), ox(q.u + q.w / 2)),
            Math.max(ox(q.u - q.w / 2), ox(q.u + q.w / 2)),
            rm.yf + q.v - q.h / 2,
            rm.yf + q.v + q.h / 2,
          ),
          a,
          b,
        );
      }
    }
    // the mic: a small orange block on a thin stand down to the floor (and the volume it averages over)
    const mz = zx(micZAbs()),
      micCol = col01(MICC);
    if (volOn()) {
      const v = mc.vol,
        into = -(rm.side || 1),
        sz = cabZ(subCab()),
        xa = rm.xw + into * v.d[0],
        xb2 = rm.xw + into * v.d[1],
        za = zx(sz + v.z[0]),
        zb2 = zx(sz + v.z[1]);
      objs.push({
        key: 'mic',
        mesh: H3.prism(
          rect(Math.min(xa, xb2), Math.max(xa, xb2), rm.yf + v.h[0], rm.yf + v.h[1]),
          Math.min(za, zb2),
          Math.max(za, zb2) + 0.01,
        ),
        color: micCol,
        edge: micCol,
        alpha: 0.14,
        nopick: true,
        nofit: true,
      });
    }
    const aim = micAim(),
      z0 = micZAbs(),
      WM = (o) => [zx(z0 + o[0 + 2]), mc.x + o[0], mc.y + o[1]]; // room offsets (x, y, z) from the mic -> 3-D
    const nv = (a) => {
        const l = Math.hypot(...a) || 1;
        return a.map((q) => q / l);
      },
      cr = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
    if (danceOn()) {
      /* Dancing sim: no fixed mic, the NPCs' ears are the mics */
    } else if (!aim) {
      // omni (and the averages): a sphere
      const m = new H3.Mesh(),
        c = WM([0, 0, 0]),
        R = 55,
        NA = 20,
        NB = 10,
        P = (i, k) => {
          const th = (i / NA) * 2 * Math.PI,
            ph = (k / NB) * Math.PI;
          return [
            c[0] + R * Math.sin(ph) * Math.cos(th),
            c[1] + R * Math.sin(ph) * Math.sin(th),
            c[2] + R * Math.cos(ph),
          ];
        };
      for (let k = 0; k < NB; k++)
        for (let i = 0; i < NA; i++) {
          const a = P(i, k),
            b = P(i + 1, k),
            d = P(i, k + 1),
            e = P(i + 1, k + 1);
          if (k) m.tri(a, d, b);
          if (k < NB - 1) m.tri(b, d, e);
        }
      for (let i = 0; i < NA; i++) m.line(P(i, NB / 2), P(i + 1, NB / 2)); // its equator
      objs.push({ key: 'mic', mesh: m, color: micCol, edge: micCol, nopick: true, nofit: true });
    } else {
      // cardioid: an arrow along the aim
      const m = new H3.Mesh();
      const p0 = WM(aim.map((q) => -30 * q)),
        p1 = WM(aim.map((q) => 120 * q)),
        p2 = WM(aim.map((q) => 300 * q)),
        dv = nv([p2[0] - p0[0], p2[1] - p0[1], p2[2] - p0[2]]);
      const e1 = nv(cr(dv, Math.abs(dv[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0])),
        e2 = nv(cr(dv, e1)),
        N = 18;
      const ring = (c, r) =>
        Array.from({ length: N }, (_, i) => {
          const t = (i / N) * 2 * Math.PI;
          return [0, 1, 2].map((k) => c[k] + r * (Math.cos(t) * e1[k] + Math.sin(t) * e2[k]));
        });
      const s0 = ring(p0, 20),
        s1 = ring(p1, 20),
        h1 = ring(p1, 55);
      for (let i = 0; i < N; i++) {
        const j = (i + 1) % N;
        m.quad(s0[i], s0[j], s1[j], s1[i]);
        m.tri(p0, s0[j], s0[i]); // the shaft and its back end
        m.tri(p2, h1[i], h1[j]);
        m.tri(p1, h1[j], h1[i]); // the head and its base
        m.line(h1[i], h1[j]);
        m.line(s0[i], s0[j]);
      }
      objs.push({ key: 'mic', mesh: m, color: micCol, edge: micCol, nopick: true, nofit: true });
    }
  }
  return objs;
}
let sig3 = '',
  raf3 = 0;
/** redraw the visible 3-D views when the boards, drivers, selection or display settings changed (force = always) */
function sync3d(force) {
  if (!design || layoutNow() === '2d') return;
  if (force) sig3 = '';
  if (raf3) return;
  raf3 = requestAnimationFrame(() => {
    raf3 = 0;
    sync3dNow();
  });
}
function sync3dNow() {
  const shown = shownVps().filter((id) => id !== '2d');
  if (!design || !shown.length) return;
  const sig = JSON.stringify([
    proj.npcs || 0,
    micOn() ? [proj.mic, room] : 0,
    proj.cabs.map((d, i) =>
      i === proj.active
        ? 0
        : [d.panels, d.W, d.t, d.drivers, d.copies, d.copyGap, d.off, d.tilt, d.turn, d.pans, d.hidden],
    ),
    design.hidden,
    design.panels,
    design.drivers,
    design.copies,
    design.copyGap,
    design.off,
    design.tilt,
    design.turn,
    design.pans,
    design.drivers.map((d) => {
      const m = driverDims(d.key);
      return [m.outer, m.depth, m.cutout];
    }),
    design.W,
    design.t,
    design.material,
    sel,
    UI.mode3d,
    UI.sides,
    C.bg,
    C.accent,
    unit(),
  ]);
  const dirty = sig !== sig3;
  sig3 = sig;
  if (dirty)
    VPS.forEach((v) => {
      v.stale = true;
    });
  let objs = null;
  for (const v of VPS) {
    if (!shown.includes(v.id)) continue;
    const g = ensure3d(v);
    if (!g) continue;
    if (v.stale) {
      objs = objs || scene3d();
      g.mode = UI.mode3d;
      g.setScene(objs, {
        bg: col01(C.bg),
        grid: col01(C.grid2),
        sel: col01(C.accent),
        gridStep: isIn() ? 152.4 : 100,
      });
      v.stale = false;
    }
    if (v.fresh) {
      g.fit();
      v.fresh = false;
    }
    if ((proj.npcs || []).length && g.setLive) g.setLive('npc', npcObjs(npcZX)); // the dancers at this frame
    g.render();
  }
}
const refit3d = () =>
  VPS.forEach((v) => {
    v.fresh = true;
  });
function pick3d(key, q) {
  const picking = RH() && !!(cmd && cmd.step && cmd.step.select);
  if (!key) {
    if (!q.add && !q.sub && !picking && sel.length) {
      sel = [];
      refreshSide();
      draw();
    }
    return;
  }
  const [t, id] = key.split(':'),
    it = { t, id: +id };
  if (q.sub) sel = sel.filter((s) => !(s.t === it.t && s.id === it.id));
  else if (q.add || picking) {
    if (!isSel(it.t, it.id)) sel = [...sel, it];
  } else sel = [it];
  refreshSide();
  draw();
}
/** Mouse in a 3-D view. Rhino: right-drag rotates a perspective view and pans a parallel one, Shift + right-drag pans,
 *  Ctrl + right-drag zooms, Ctrl + Shift + right-drag rotates, the wheel zooms, a click selects (Shift adds, Ctrl
 *  removes). Classic also rotates with a left-drag. */
function attach3d(v) {
  const c = v.canvas,
    g = v.v3;
  let d = null;
  const at = (e) => {
    const r = c.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  };
  c.addEventListener('contextmenu', (e) => e.preventDefault());
  c.addEventListener('pointerdown', (e) => {
    try {
      c.setPointerCapture(e.pointerId);
    } catch (err) {}
    closeCtx();
    setActiveVp(v.id);
    const [x, y] = at(e),
      ctrl = e.ctrlKey || e.metaKey;
    let mode = 'pick';
    if (e.button === 1) mode = 'pan';
    else if (e.button === 2 || !RH())
      mode =
        e.shiftKey && ctrl
          ? 'orbit'
          : e.shiftKey
            ? 'pan'
            : ctrl
              ? 'zoom'
              : g.cam.ortho && e.button === 2
                ? 'pan'
                : 'orbit';
    d = { x, y, x0: x, y0: y, mode, button: e.button, moved: false, add: e.shiftKey, sub: ctrl };
  });
  c.addEventListener('pointermove', (e) => {
    if (!d) return;
    const [x, y] = at(e);
    if (!d.moved && hyp(x - d.x0, y - d.y0) < 4) return;
    const dx = x - d.x,
      dy = y - d.y;
    d.x = x;
    d.y = y;
    d.moved = true;
    if (d.mode === 'orbit') g.orbit(dx, dy);
    else if (d.mode === 'pan') g.pan(dx, dy);
    else if (d.mode === 'zoom') g.zoom(Math.exp(dy * 0.006), d.x0, d.y0);
    else return;
    g.render();
  });
  c.addEventListener('pointerup', () => {
    if (!d) return;
    const q = d;
    d = null;
    if (q.moved) return;
    if (q.button === 0) pick3d(g.pick(q.x0, q.y0), q);
    else if (q.button === 2 && RH()) rhRightClick();
  });
  c.addEventListener('pointercancel', () => {
    d = null;
  });
  c.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      const [x, y] = at(e);
      g.zoom(Math.exp(e.deltaY * 0.0015), x, y);
      g.render();
    },
    { passive: false },
  );
}
function setMode3d(m) {
  UI.mode3d = m;
  saveUI();
  sync3d(true);
}
function setSides(s) {
  UI.sides = s;
  saveUI();
  sync3d(true);
}
/** set the active viewport's view the way Rhino's Top / Front / Right / Perspective commands do */
function setViewCmd(name) {
  if (activeVp === '2d') {
    if (name === 'Right' || name === 'Left') setMirror(name === 'Left');
    else echo(`The drawing is always a side view (Right or Left). Click a 3-D viewport first, then ${name}.`);
    return;
  }
  const v = VPS.find((q) => q.id === activeVp);
  if (v && v.v3) {
    v.v3.setView(name);
    v.v3.render();
    markVps();
  }
}
// The views offered by every view menu. 2D: Left and Right are the drawing itself, seen from that side; the other
// straight-on views are the 3-D scene flat. 3D: free views of the 3-D scene, with or without perspective.
const VIEW_LIST = [
  ['2D', ['Left', 'Right', 'Top', 'Bottom', 'Front', 'Back']],
  ['3D', ['Perspective', 'Orthographic']],
];
/** the view a viewport shows now */
function viewOf(id) {
  if (id === '2d') return flatView() || (design.mirror ? 'Right' : 'Left');
  const v = VPS.find((q) => q.id === id);
  return v.v3 ? v.v3.cam.name : v.view;
}
/** show a view, asked from viewport `from`: Left / Right on the drawing; the rest in that 3-D viewport, or from the
 *  drawing in the Perspective one (taking the whole window if no 3-D view is open) */
function showView(name, from) {
  const flat = ['Top', 'Bottom', 'Front', 'Back'].includes(name);
  if (name === 'Left' || name === 'Right' || (flat && (!from || from === '2d'))) {
    // the drawing: its side view seen from that side, or one of its flat views (32-flat-views.js)
    if (!flat) setMirror(name === 'Right');
    if (!shownVps().includes('2d')) setLayout('2d');
    setActiveVp('2d');
    setView2d(flat ? name : '');
    return;
  }
  const id = from && from !== '2d' ? from : 'persp';
  if (!shownVps().includes(id)) {
    UI.max3d = id;
    setLayout('3d');
  }
  const v = VPS.find((q) => q.id === id);
  if (!ensure3d(v)) return;
  setActiveVp(id);
  v.v3.setView(name);
  sync3d(true);
  markVps();
}
function popMenu(host, items) {
  closeCtx();
  ctxEl = document.createElement('div');
  ctxEl.className = 'ctxmenu';
  ctxEl.setAttribute('role', 'menu');
  ctxEl.innerHTML = items
    .map((it, i) =>
      it.head
        ? `<div class="ctxhead">${esc(it.head)}</div>`
        : `<button role="menuitem" data-i="${i}">${it.on == null ? '' : it.on ? '● ' : '○ '}${esc(it.label)}</button>`,
    )
    .join('');
  ctxEl.style.left = '6px';
  ctxEl.style.top = '30px';
  ctxEl.style.maxHeight = Math.max(120, host.clientHeight - 40) + 'px';
  ctxEl.style.overflowY = 'auto';
  host.appendChild(ctxEl);
  ctxEl.querySelectorAll('button').forEach(
    (b) =>
      (b.onclick = () => {
        const it = items[+b.dataset.i];
        closeCtx();
        it.run();
      }),
  );
}
function vpMenu(id) {
  setActiveVp(id);
  const l = layoutNow(),
    single = l === '2d' || l === '3d';
  const lay = [
    { head: 'Layout' },
    { label: single ? 'Restore the other viewports' : 'Maximise this viewport', run: () => toggleMax(id) },
    { label: 'Drawing + Perspective', on: l === 'split', run: () => setLayout('split') },
    { label: '4 viewports (4View)', on: l === 'four', run: () => setLayout('four') },
    { label: 'Drawing only', on: l === '2d', run: () => setLayout('2d') },
    { label: 'Zoom extents (ZE)', run: () => zoomExtents(false) },
  ];
  const views = VIEW_LIST.flatMap(([head, names]) => [
    { head },
    ...names.map((n) => ({ label: n, on: viewOf(id) === n, run: () => showView(n, id) })),
  ]);
  if (id === '2d') {
    popMenu($('vp2d'), [...views, ...lay]);
    return;
  }
  const v = VPS.find((q) => q.id === id);
  popMenu(v.el, [
    ...views,
    { head: 'Display' },
    ...[
      ['wireframe', 'Wireframe'],
      ['shaded', 'Shaded'],
      ['ghosted', 'Ghosted'],
    ].map(([k, lb]) => ({ label: lb, on: UI.mode3d === k, run: () => setMode3d(k) })),
    { head: 'Side panels' },
    ...[
      ['show', 'Solid'],
      ['ghost', 'See-through'],
      ['hide', 'Hidden'],
    ].map(([k, lb]) => ({ label: lb, on: UI.sides === k, run: () => setSides(k) })),
    ...lay,
  ]);
}
function initVps() {
  for (const [id, tEl] of [
    ['2d', $('vpTitle2d')],
    ['persp', VPS.find((v) => v.id === 'persp').title],
  ])
    tEl.addEventListener('pointerdown', (e) => vpDockStart(e, id));
  $('vpTitle2d').onclick = () => {
    if (vpDockClickBlock) {
      vpDockClickBlock = false;
      return;
    }
    vpMenu('2d');
  };
  $('vpTitle2d').ondblclick = () => {
    closeCtx();
    toggleMax('2d');
  };
  for (const v of VPS) {
    v.title.onclick = () => {
      if (vpDockClickBlock) {
        vpDockClickBlock = false;
        return;
      }
      vpMenu(v.id);
    };
    v.title.ondblclick = () => {
      closeCtx();
      toggleMax(v.id);
    };
    new ResizeObserver(() => {
      if (!v.v3 || !v.el.classList.contains('show')) return;
      if (v.v3.cam.auto) v.v3.fit();
      v.v3.render();
    }).observe(v.el); // still framed as fitted: keep it framed
  }
  new ResizeObserver(() => {
    // the drawing area changed size (side panel dragged, window resized): re-lay the views
    const vps = $('vps'),
      was = !!vps.dataset.stack;
    vpGrid();
    if (was !== !!vps.dataset.stack) {
      resize();
      draw();
      sync3d(true);
    }
    placeVpSplit();
  }).observe($('board'));
}

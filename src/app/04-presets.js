// src/app/04-presets.js: The built-in designs of the Start from menu: makePreset() builds each one from boards in
// code.
// One of the app's parts: build.js joins src/app/*.js in order inside one function, so they share one scope.

// ---------------------------------------------------------------- presets
function baseDesign(name) {
  return {
    name,
    W: 500,
    t: 18,
    snap: 'in01',
    showLabels: true,
    material: 'birch',
    space: 1,
    eg: 2.83,
    ref1W: true,
    losses: false,
    QL: 7,
    chamberModes: true, // box standing waves: each chamber an air line along its length (geom.js)
    xover: { on: false, lp: 100, hp: 0 }, // DSP starts off (the 100 Hz low-pass is there to switch on)
    panels: [],
    arcs: [],
    boundaries: [],
    paths: [],
    drivers: [],
    custom: {},
    seq: 0,
    driverKey: DEFAULT_DRIVER,
    autoCenter: true,
    autoPaths: true,
    autoMute: [],
  };
}
function P(d, x1, y1, x2, y2) {
  d.panels.push({ id: ++d.seq, x1, y1, x2, y2 });
}
function shell(d, x0, y0, x1, y1, opts = {}) {
  // inner rectangle, panels outside it
  const t = d.t,
    h = t / 2;
  if (!opts.noBottom) P(d, x0 - t, y0 - h, x1 + t, y0 - h);
  if (!opts.noTop) P(d, x0 - t, y1 + h, x1 + t, y1 + h);
  if (!opts.noLeft) P(d, x0 - h, y0, x0 - h, y1);
  if (!opts.noRight) P(d, x1 + h, y0, x1 + h, y1);
}
const DEF = window.DEFAULT_PROJECT || null; // the shipped starting project (data/default_design.json)
/** Turn a design so its horn mouth / port faces left (x = min): mirror it if the mouth is on the right, rotate it a
 *  quarter turn if the mouth is on the top or bottom. Boards, drivers (position, facing, mount side) and hand-drawn paths
 *  all move together; automatic paths are re-found afterwards. */
function faceLeft(d) {
  if (!d.panels.length) return;
  let ends;
  try {
    ends = HG.autoPaths(d)
      .map((a) => a.pts[a.pts.length - 1])
      .filter(Boolean);
  } catch (e) {
    return;
  }
  if (!ends.length) return;
  const xs = d.panels.flatMap((p) => [p.x1, p.x2]),
    ys = d.panels.flatMap((p) => [p.y1, p.y2]);
  const x0 = Math.min(...xs),
    x1 = Math.max(...xs),
    y0 = Math.min(...ys),
    y1 = Math.max(...ys);
  const vote = { left: 0, right: 0, bottom: 0, top: 0 };
  for (const e of ends) {
    const dist = { left: e.x - x0, right: x1 - e.x, bottom: e.y - y0, top: y1 - e.y };
    vote[Object.keys(dist).sort((a, b) => dist[a] - dist[b])[0]]++;
  }
  const side = Object.keys(vote).sort((a, b) => vote[b] - vote[a])[0];
  if (side === 'left') return;
  let T,
    N,
    flip = false;
  if (side === 'right') {
    T = (x, y) => [x0 + x1 - x, y];
    N = (nx, ny) => [-nx, ny];
    flip = true;
  } else if (side === 'top') {
    T = (x, y) => [x0 + (y1 - y), y0 + (x - x0)];
    N = (nx, ny) => [-ny, nx];
  } // quarter turn anticlockwise
  else {
    T = (x, y) => [x0 + (y - y0), y0 + (x1 - x)];
    N = (nx, ny) => [ny, -nx];
  } // quarter turn clockwise
  for (const p of d.panels) {
    [p.x1, p.y1] = T(p.x1, p.y1);
    [p.x2, p.y2] = T(p.x2, p.y2);
  }
  for (const q of d.drivers) {
    [q.x, q.y] = T(q.x, q.y);
    [q.nx, q.ny] = N(q.nx, q.ny);
    if (q.mount && flip) q.mount.side = -q.mount.side;
  }
  for (const q of d.paths || []) {
    q.pts = q.pts.map((v) => {
      const [x, y] = T(v.x, v.y);
      return { x, y };
    });
    if (q.opening) {
      const [x, y] = T(q.opening.x, q.opening.y);
      q.opening = { x, y };
    }
  }
  (d.boundaries || []).forEach((b) => {
    [b.x1, b.y1] = T(b.x1, b.y1);
    [b.x2, b.y2] = T(b.x2, b.y2);
  });
  (d.arcs || []).forEach((g) => {
    for (const k of ['a', 'm', 'b']) {
      const [x, y] = T(g[k].x, g[k].y);
      g[k] = { x, y };
    }
  });
}
/** Mogale Super Scooper (18" and 21"): every board is worked out from the drawing's own dimensions (g, in mm, y up from the
 *  outside bottom), as centre-lines that end where the joints are, and each joint is set the way Mogale cuts it. */
function buildScooper(d, g, key) {
  const t = 18,
    h = 9,
    D = g.D,
    H = g.H,
    rad = Math.PI / 180;
  const U = (ax, ay, bx, by) => {
    const L = Math.hypot(bx - ax, by - ay);
    return { x: ax, y: ay, ux: (bx - ax) / L, uy: (by - ay) / L };
  }; // line from a toward b
  const off = (l, k) => ({ ...l, x: l.x - l.uy * k, y: l.y + l.ux * k }); // moved k to the left of its direction
  const X = (a, b) => {
    const den = a.ux * b.uy - a.uy * b.ux,
      k = ((b.x - a.x) * b.uy - (b.y - a.y) * b.ux) / den;
    return [a.x + a.ux * k, a.y + a.uy * k];
  };
  const vert = (x) => ({ x, y: 0, ux: 0, uy: 1 }),
    horiz = (y) => ({ x: 0, y, ux: 1, uy: 0 }),
    r1 = (v) => Math.round(v * 10) / 10;
  const B = (a, b) => {
    d.panels.push({ id: ++d.seq, x1: r1(a[0]), y1: r1(a[1]), x2: r1(b[0]), y2: r1(b[1]) });
    return d.seq;
  };
  d.W = g.W;
  d.panels = [];
  d.arcs = [];
  d.seq = 0;
  d.joints = {};
  B([0, H - h], [D, H - h]);
  B([0, h], [D, h]);
  B([D - h, H - t], [D - h, t]); // top, bottom, back
  // the V under the chamber: its lower faces meet at the vertex (g.vx, g.vy)
  const vlLow = U(g.rec, g.baffleBot, g.vx, g.vy),
    vrLow = U(g.vx, g.vy, g.cx, g.cy),
    vlC = off(vlLow, h),
    vrC = off(vrLow, h),
    vrUp = off(vrLow, t);
  const Jb = X(vlC, vert(g.rec + h)),
    Jv = X(vlC, vrC);
  // the wedge: outer faces from its top corners; the right board's outer face runs on down the end of the V
  const wrOut = U(g.wrx, g.wry, g.cx, g.cy),
    wrC = off(wrOut, -h),
    wrIn = off(wrOut, -t);
  const a = g.wlLean * rad,
    wlOut = { x: g.wlx, y: g.wly, ux: -Math.sin(a), uy: -Math.cos(a) },
    wlC = off(wlOut, h),
    wlIn = off(wlOut, t);
  const Jw = X(vrC, wrC),
    topPl = U(g.wlx, g.wly, g.wrx, g.wry),
    capC = off(topPl, -h);
  const baffle = B([g.rec + h, H - t], Jb),
    vl = B(Jb, Jv),
    vr = B(Jv, Jw); // baffle (set back g.rec), V left, V right
  // chamber wall and the two-piece hook at its foot
  const wall = B([g.wall + h, H - t], [g.wall + h, g.wallBot]);
  const tip =
    g.tip ||
    X(
      U(g.wall, g.hookTop, g.wall - 1, g.hookTop - Math.tan(g.hook1 * rad)),
      U(g.wall, g.wallBot, g.wall - 1, g.wallBot + Math.tan(g.hook2 * rad)),
    );
  const h1C = off(U(g.wall, g.hookTop, tip[0], tip[1]), h),
    h2C = off(U(g.wall, g.wallBot, tip[0], tip[1]), -h),
    Jh = X(h1C, h2C);
  const hook1 = B(X(h1C, vert(g.wall)), Jh),
    hook2 = B(Jh, X(h2C, vert(g.wall)));
  // 45 deg corner deflectors: the long face looks into the horn
  const cl = off(U(g.wall + t, g.clY, g.clX, H - t), h),
    cr = off(U(g.crX, H - t, D - t, g.crY), h);
  B(X(cl, vert(g.wall + t)), X(cl, horiz(H - t)));
  B(X(cr, horiz(H - t)), X(cr, vert(D - t)));
  // wedge boards (the right one first, so its foot pairs with the end of the V), then the cap that fits between their tops
  const wr = B(X(wrC, topPl), Jw),
    wl = B([g.wlx + h * Math.cos(a), g.wly - h * Math.sin(a)], X(wlC, vrUp)),
    cap = B(X(capC, wlIn), X(capC, wrIn));
  // the scoop: inner radius g.rIn about (g.acx, g.acy), from the back panel round to the floor
  const R = g.rIn + h,
    ax = D - t,
    ay = g.acy - Math.sqrt(R * R - (ax - g.acx) ** 2),
    bx = g.acx + Math.sqrt(R * R - (g.acy - t) ** 2);
  const tm = (Math.atan2(ay - g.acy, ax - g.acx) + Math.atan2(t - g.acy, bx - g.acx)) / 2;
  ARC(d, r1(ax), r1(ay), r1(g.acx + R * Math.cos(tm)), r1(g.acy + R * Math.sin(tm)), r1(bx), t);
  // joints, as on the mitre-angle sheet
  const J = (ia, ib, type) => {
    const j = HG.computeJoints(d).find(
      (q) => !q.tee && ((q.a.id === ia && q.b.id === ib) || (q.a.id === ib && q.b.id === ia)),
    );
    if (j) d.joints[j.key] = type;
  };
  J(baffle, vl, 'miter'); // baffle foot on the V (41 / 19 deg)
  J(vl, vr, 'through:' + vl); // left V board runs through, right one butts under it (38 / 38 deg)
  J(vr, wr, 'through:' + vr); // wedge sits on the V (36 deg); the V's end follows the wedge's outer face (36 deg)
  J(hook1, hook2, 'miter'); // hook tip
  J(hook2, wall, 'butt:' + wall); // hook closes onto the wall's foot; the wall stays square
  J(cap, wl, 'butt:' + wl);
  J(cap, wr, 'butt:' + wr); // cap fits between the wedge boards
  d.driverKey = key;
  d.drivers.push({ id: ++d.seq, x: g.rec + h, y: g.drvY, nx: -1, ny: 0, key, n: 1, wiring: 'parallel' });
}
function makePreset(kind) {
  if (kind === 'default' && DEF)
    return Object.assign(baseDesign(DEF.design.name), JSON.parse(JSON.stringify(DEF.design)));
  // a whole design kept as a preset (data/presets/<kind>.json)
  const kept = window.PRESET_DESIGNS && window.PRESET_DESIGNS[kind];
  if (kept) return Object.assign(baseDesign(kept.name), JSON.parse(JSON.stringify(kept)));
  const key = design ? design.driverKey : DEFAULT_DRIVER;
  const d = baseDesign(
    {
      th18sbm: '18in Tapped Horn (Speaker Box Maker)',
      h1850: '1850 Folded Horn (Rog Mogale)',
      skram: 'SKRAM 21in (Josh Ricci)',
      skhorn: 'Skhorn 2x21in (Josh Ricci)',
      bc118: 'BC118 (All_1)',
      scooper: 'Super Scooper 18in (Rog Mogale)',
      scooper21: 'Super Scooper 21in (Rog Mogale)',
      gsub: 'G Sub 2x18in (Rog Mogale)',
      h186: '186 Horn (Rog Mogale)',
      hd15: 'HD 15 Horn (Rog Mogale)',
      s12bp: 'S12BP (B&C Speakers)',
      s21hl: 'S21HL (B&C Speakers)',
      s218bp: 'S218BP (B&C Speakers)',
      x1: 'X1 (Rog Mogale)',
      th: 'Tapped horn',
      flh: 'Front-loaded horn',
      vented: 'Vented box',
      sealed: 'Sealed box',
      cdhorn: 'Horn + compression driver',
      blank: 'Untitled',
      tutorial: 'Tutorial',
    }[kind],
  );
  d.driverKey = key;
  if (design) {
    d.snap = design.snap;
    d.labelsAlways = design.labelsAlways;
    d.mirror = design.mirror;
  }
  if (design && design.custom && design.custom[key])
    d.custom[key] = JSON.parse(JSON.stringify(design.custom[key])); // a design-local driver travels with it
  else if (key !== DEFAULT_DRIVER && !specOf(key)) d.driverKey = DEFAULT_DRIVER;
  const t = d.t,
    h = t / 2;
  const drv = (x, y, nx, ny) =>
    d.drivers.push({ id: ++d.seq, x, y, nx, ny, key: d.driverKey, n: 1, wiring: 'parallel' });
  if (kind === 'sealed') {
    d.W = 420;
    shell(d, 0, 0, 420, 520);
    drv(420 + h, 260, 1, 0);
  } else if (kind === 'cdhorn') {
    // a 1" compression driver on its horn, in a small box (its back is sealed, so the box is just a mount)
    const k = LIBMAP.has('CD:Selenium D220Ti + Selenium HC23-25')
      ? 'CD:Selenium D220Ti + Selenium HC23-25'
      : (LIB.find((q) => isCD(q) && q.horn) || {}).k; // a driver + horn pairing
    if (k) d.driverKey = k;
    d.W = 330;
    shell(d, 0, 0, 240, 170);
    drv(240 + h, 85, 1, 0);
    d.xover = { on: true, hp: 1500, lp: 0 }; // its DSP starts as a 1.5 kHz high-pass (the driver's lowest crossover), no low-pass
  } else if (kind === 'vented') {
    d.W = 460;
    d.panels = [];
    P(d, -t, -h, 520 + t, -h);
    P(d, -t, 640 + h, 520 + t, 640 + h);
    P(d, -h, 0, -h, 640);
    P(d, 520 + h, 60, 520 + h, 640);
    P(d, 170, 60 + h, 520, 60 + h); // slot-port shelf
    d.paths.push({
      id: ++d.seq,
      name: 'A',
      pts: [
        { x: 170, y: 30 },
        { x: 520 + t, y: 30 },
      ],
      loss: 1,
    });
    drv(520 + h, 380, 1, 0);
  } else if (kind === 'sealed' || kind === 'blank' || kind === 'tutorial') {
    // nothing
  } else if (kind === 'th') {
    // 3-leg tapped horn, internal 1150 high x 640 deep, W 500
    d.W = 500;
    const H = 1150,
      D = 640;
    P(d, -t, -h, D + t, -h); // floor
    P(d, -t, H + h, 400, H + h); // top (legs 1-2 only, leg 3 opens up)
    P(d, -h, 0, -h, H); // back wall
    P(d, D + h, 0, D + h, H + t); // front wall
    P(d, 95, 0, 165, H - 190); // divider 1 (tapered)
    P(d, 400 - h, H + t, 360, 230); // divider 2 from top down
    d.paths.push({
      id: ++d.seq,
      name: 'A',
      pts: [
        { x: 45, y: 25 },
        { x: 70, y: H - 95 },
        { x: 250, y: H - 95 },
        { x: 250, y: 115 },
        { x: 510, y: 115 },
        { x: 520, y: H + t + 4 },
      ],
      loss: 1,
    });
    // driver on divider 1, front into leg 1 near the throat, rear into leg 2
    const ux = 165 - 95,
      uy = H - 190,
      L = hyp(ux, uy),
      u = 330 / L;
    drv(95 + ux * u, uy * u, -uy / L, ux / L);
  } else if (kind === 'flh') {
    d.W = 520;
    const t2 = t;
    // rear chamber (left), baffle at x=300, throat chamber, horn flaring to the right
    P(d, -t2, -h, 300, -h);
    P(d, -t2, 600 + h, 300, 600 + h);
    P(d, -h, 0, -h, 600);
    P(d, 300 + h, -t2, 300 + h, 600 + t2); // baffle
    P(d, 300 + t2, 0, 440, 255 - h); // compression chamber lower wall (from the box corner: clears any 18" frame)
    P(d, 300 + t2, 600, 440, 345 + h); // compression chamber upper wall
    P(d, 440, 255 - h, 1400, 40); // horn lower wall
    P(d, 440, 345 + h, 1400, 560); // horn upper wall
    d.paths.push({
      id: ++d.seq,
      name: 'A',
      pts: [
        { x: 440, y: 300 },
        { x: 1405, y: 300 },
      ],
      loss: 1,
    });
    drv(300 + h, 300, 1, 0);
  } else if (kind === 'h1850' || kind === 'h186') {
    // 1850 folded horn — design by Rog Mogale (speakerplans.com, 2002; plans allow building up to 4 cabs for personal use).
    // Traced from the published side view: 750 deep x 956 high, 18 mm boards, 600 internal width. Open braces omitted.
    d.W = 600;
    d.panels = [];
    d.seq = 0;
    P(d, 0, 947, 750, 947);
    P(d, 0, 9, 750, 9);
    P(d, 741, 938, 741, 18);
    P(d, 9, 938, 9, 496); // top, bottom, back, front (to 460 from top)
    P(d, 20, 938, 40, 806);
    P(d, 40, 806, 190, 496); // front diagonal horn wall
    P(d, 190, 846, 732, 906); // baffle
    P(d, 190, 846, 340, 616);
    P(d, 340, 616, 732, 654); // inner diagonal, rear-chamber floor
    P(d, 340, 616, 567, 536);
    P(d, 567, 536, 732, 378); // second fold wall
    P(d, 190, 496, 470, 295);
    P(d, 732, 150, 660, 18); // lower fold wall, corner deflector
    const bl = Math.hypot(542, 60);
    const k1850 =
      kind === 'h186'
        ? ['WinISD:Precision Devices PD.186'].find((k) => LIBMAP.has(k)) || key
        : LIBMAP.has('WinISD:PrecisionDevices PD.1850')
          ? 'WinISD:PrecisionDevices PD.1850'
          : key; // the 186 Horn is the same cabinet for a PD 186
    d.driverKey = k1850;
    d.drivers.push({
      id: ++d.seq,
      x: 455,
      y: 875.3,
      nx: -60 / bl,
      ny: 542 / bl,
      key: k1850,
      n: 1,
      wiring: 'parallel',
    });
  }
  if (kind === 'th18sbm') {
    // 18" tapped horn — design by Speaker Box Maker (YouTube), traced from the published SketchUp views.
    // 724 deep x 1016 high, 18 mm boards, 535 internal width. Braces parallel to the sides are omitted.
    d.W = 535;
    d.panels = [];
    d.seq = 0;
    P(d, 0, 1007, 724, 1007);
    P(d, 0, 9, 560, 9);
    P(d, 715, 998, 715, 164);
    P(d, 560, 9, 715, 164); // top, bottom, back, 159 chamfer
    P(d, 9, 998, 9, 520); // front, down to the driver baffle
    P(d, 131.6, 629, 148, 869);
    P(d, 304, 998, 304, 702);
    P(d, 480, 330, 500, 811); // fold boards
    P(d, 131.6, 629, 482, 392); // throat roof (406 mm board)
    P(d, 18, 517, 480, 330); // driver baffle
    P(d, 598, 998, 706, 890); // top-back corner board
    const k18 = ['PE:B&C 18DS115 [sheet]', 'PE:B&C 18DS115', 'WinISD:B&C 18SW115-4'].find((k) => LIBMAP.has(k)) || key;
    d.driverKey = k18;
    d.drivers.push({ id: ++d.seq, x: 234, y: 429.6, nx: 0.375, ny: 0.927, key: k18, n: 1, wiring: 'parallel' });
  }
  if (kind === 'skram') {
    // SKRAM 21" sub — design by Josh Ricci (ZOD Audio), plans shared via TinkerandParty. From the published
    // "Basic panel layout" sheet and the 3-D STEP model, sliced at mid-width. 812.8 deep x 914.4 high x 609.6 wide,
    // 18 mm panels, 573.6 internal width. Front (mouth + vents) on the left. Windowed braces, hatch braces and the
    // 3 vent dividers (they only split the vent width) are omitted.
    d.W = 573.6;
    d.panels = [];
    d.seq = 0;
    P(d, 0, 905.4, 812.8, 905.4);
    P(d, 0, 9, 812.8, 9); // top, bottom
    P(d, 803.8, 896.4, 803.8, 18); // back (hatch side)
    P(d, 9, 896.4, 9, 354.4); // front panel above the mouth
    P(d, 0, 162, 659.8, 162); // vent panel H: 135 mm vents underneath, open at both ends
    P(d, 285.8, 171, 285.8, 791); // driver baffle G
    P(d, 18, 782, 276.8, 782); // turn cap K (closes the front chamber's top)
    P(d, 204.5, 171, 152.9, 652); // 6° turn panel F
    const k21 =
      ['PE:B&C 21DS115 [sheet]', 'PE:B&C 21DS115 8Ω', 'PE:B&C 21DS115 4Ω', 'PE:B&C 21SW152'].find((k) =>
        LIBMAP.has(k),
      ) || key;
    d.driverKey = k21;
    d.drivers.push({
      id: ++d.seq,
      x: 285.8,
      y: 450,
      nx: -1,
      ny: 0,
      key: k21,
      n: 1,
      wiring: 'parallel',
      mountStyle: 'rear',
    });
  }
  if (kind === 'skhorn') {
    // Skhorn 2x21" sub — design by Josh Ricci (ZOD Audio), plans hosted by JW Sound with his permission. Sliced from the
    // published 3-D STEP model. 812.8 deep x 1371.6 high x 609.6 wide, 18 mm panels (12 mm port boards), 573.6 internal
    // width. Two mirrored halves: the opposed drivers fire into a shared wedge throat that turns out to a horn mouth at
    // each end of the front; each rear chamber is vented by a 3" slot along the end panel (three vents per side in the
    // real cab: the vent braces only split the width). Windowed braces and hatch braces are omitted.
    d.W = 573.6;
    d.panels = [];
    d.seq = 0;
    P(d, 0, 9, 794.8, 9);
    P(d, 0, 1364.6, 794.8, 1364.6); // bottom, top (end panels)
    P(d, 804.8, 0, 804.8, 1373.6); // back (hatch side)
    P(d, 9, 282.1, 9, 1105.8); // front panel between the two horn mouths
    P(d, 0, 101.3, 557, 101.3);
    P(d, 0, 1272.4, 557, 1272.4); // port boards (12 mm): 3" vents along the end panels
    d.panels[d.panels.length - 1].t = 12;
    d.panels[d.panels.length - 2].t = 12;
    P(d, 199.8, 101.3, 150.3, 567.9);
    P(d, 199.8, 1272.4, 150.8, 810.2); // rear-chamber walls / horn path inner walls
    P(d, 150.3, 567.9, 795.8, 631.8);
    P(d, 150.8, 810.2, 795.8, 737.8); // driver baffles G (the wedge throat between them)
    const k21 =
      ['PE:B&C 21DS115 [sheet]', 'PE:B&C 21DS115 8Ω', 'PE:B&C 21DS115 4Ω', 'PE:B&C 21SW152'].find((k) =>
        LIBMAP.has(k),
      ) || key;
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
    d.W = 714;
    d.panels = [];
    d.seq = 0;
    P(d, 0, 741, 1500, 741);
    P(d, 0, 9, 1500, 9);
    P(d, 9, 732, 9, 18); // top, bottom, closed left end
    P(d, 190.8, 538.3, 1021.2, 333.7);
    P(d, 1021.2, 333.7, 1469.3, 18); // top fold board (two pieces)
    P(d, 18, 381.8, 976.4, 206.5);
    P(d, 976.4, 206.5, 1164.8, 72.7); // slot roof (stops short of the floor)
    P(d, 18, 336.3, 944.3, 127.3);
    P(d, 944.3, 127.3, 1065.4, 18); // driver baffle (two pieces)
    P(d, 1223.5, 18, 1223.5, 180);
    P(d, 1163, 18, 1214.5, 103); // closing board + 100 mm brace (dead pocket)
    const k18 =
      ['PE:B&C 18SW115', 'PE:B&C 18SW115-4 [sheet]', 'WinISD:B&C 18SW115-4'].find((k) => LIBMAP.has(k)) || key;
    d.driverKey = k18;
    d.drivers.push({
      id: ++d.seq,
      x: 254.2,
      y: 283,
      nx: 0.22,
      ny: 0.9755,
      key: k18,
      n: 1,
      wiring: 'parallel',
      mountStyle: 'rear',
    });
  }
  if (kind === 'scooper') {
    // Super Scooper 18": Rog Mogale's rear-loaded scoop horn (speakerplans.com), every board from his side view, panel
    // lengths, flare angles and mitre angles. 760 deep x 1220 high x 636 wide (600 inside), 18 mm birch ply.
    // Baffle set back 36 mm; lined chamber behind it; the horn leaves under the chamber wall (past its two-piece hook),
    // climbs between the wall and the wedge (3 deg), turns over the wedge under the two 45 deg deflectors, drops down the
    // back (14 deg) and sweeps round the 550 mm-radius scoop to the 639 mm mouth. Horn length 2.22 m, cutoff 38 Hz;
    // Mogale says to high-pass at about 30 Hz. The blue braces on his drawing are left out (they don't close the air).
    buildScooper(
      d,
      {
        D: 760,
        H: 1220,
        W: 600,
        rec: 36,
        baffleBot: 657,
        vx: 250,
        vy: 534,
        cx: 460,
        cy: 620,
        wall: 256,
        wallBot: 717,
        hookTop: 817,
        hook1: 45,
        hook2: 18,
        clY: 1094,
        clX: 382,
        crX: 631,
        crY: 1091,
        wlx: 443,
        wly: 1028,
        wlLean: 3,
        wrx: 554,
        wry: 1023,
        acx: 191,
        acy: 566,
        rIn: 550,
        drvY: 949,
      },
      ['WinISD:PrecisionDevices PD.1850'].find((k) => LIBMAP.has(k)) || key,
    );
  }
  if (kind === 'scooper21') {
    // Super Scooper 21": the 21" version (speakerplans.com), same construction from its own drawing: 798 deep x 1320 high
    // x 636 wide (600 inside). Flares 2 deg and 12 deg, 574 mm-radius scoop, 700 mm mouth. Horn length 2.44 m, cutoff 35 Hz.
    buildScooper(
      d,
      {
        D: 798,
        H: 1320,
        W: 600,
        rec: 36,
        baffleBot: 700,
        vx: 287,
        vy: 567,
        cx: 496,
        cy: 653,
        wall: 294,
        wallBot: 747,
        hookTop: 853,
        tip: [188, 797],
        clY: 1192,
        clX: 421,
        crX: 667,
        crY: 1189,
        wlx: 483,
        wly: 1120,
        wlLean: 2.5,
        wrx: 591,
        wry: 1116,
        acx: 209,
        acy: 586,
        rIn: 574,
        drvY: 1010,
      },
      ['WinISD:Precision Devices PD.2150'].find((k) => LIBMAP.has(k)) || key,
    );
  }
  if (kind === 'gsub') {
    // G Sub: Rog Mogale (speakerplans.com, 2001). Dual 18" vented box, 536 x 1100 x 670 (500 inside), baffle recessed 34 mm,
    // 464 x 120 slot port between the drivers, 193 mm deep. 2 x PD 186: -3 dB at 36.9 Hz.
    d.W = 500;
    d.panels = [];
    d.seq = 0;
    P(d, 0, 1091, 670, 1091);
    P(d, 0, 9, 670, 9);
    P(d, 661, 1082, 661, 18); // top, bottom, back
    P(d, 43, 1082, 43, 628);
    P(d, 43, 472, 43, 18); // baffle above and below the port
    P(d, 34, 619, 227, 619);
    P(d, 34, 481, 227, 481); // slot port boards (120 high, 193 deep)
    const kg = ['WinISD:Precision Devices PD.186'].find((k) => LIBMAP.has(k)) || key;
    d.driverKey = kg;
    d.drivers.push({ id: ++d.seq, x: 43, y: 838, nx: -1, ny: 0, key: kg, n: 1, wiring: 'parallel' });
    d.drivers.push({ id: ++d.seq, x: 43, y: 262, nx: -1, ny: 0, key: kg, n: 1, wiring: 'parallel' });
  }
  if (kind === 'hd15') {
    // HD 15 Horn: Rog Mogale (speakerplans.com, 2001), as reworked here: 618 deep x 578 high, front fully open as the mouth.
    // The 15" on a slanted 414 mm baffle fires up the throat beside the back wall, over a flat 45 deg former (one board in
    // place of the 395 mm-radius curve) and out the front; its rear sits in the sealed triangle under the former.
    d.W = 436;
    d.panels = [];
    d.seq = 0;
    P(d, 0, 569, 618, 569);
    P(d, 15, 9, 618, 9);
    P(d, 609, 560, 609, 18); // top, bottom, back
    P(d, 506, 560, 600, 459); // corner deflector
    P(d, 20, 18, 474, 468); // the former, one flat board
    P(d, 399.8, 397.8, 566, 18); // driver baffle
    const kh = ['PE:Eminence Kappa Pro-15LF2', 'WinISD:Eminence Kappa PRO 15LF'].find((k) => LIBMAP.has(k)) || key;
    d.driverKey = kh;
    d.drivers.push({
      id: ++d.seq,
      x: 484.6,
      y: 204.1,
      nx: 0.9159,
      ny: 0.4013,
      key: kh,
      n: 1,
      wiring: 'parallel',
      mountStyle: 'rear',
    });
  }
  if (kind === 's12bp') {
    // S12BP: B&C Speakers suggested design, 6th-order bandpass for one 12". Drawn from B&C's dimensioned TOP view (the
    // layout is in the horizontal plane, so the cabinet height is the extrusion): 450 wide x 650 deep x 400 high, 15 mm
    // birch ply. The driver sits on a cross baffle 230 mm back; the front chamber vents through a 60 mm centre port 130
    // deep, the rear chamber through two 30 mm side ports running 450 mm back along the sides. Plan: 12BG76 8 ohm (our
    // closest is the 12BG100). DSP from B&C: HPF 40 Hz BW24, LPF 80 Hz LR24, PEQ +6/44, -4/113, -15/327.
    d.W = 370;
    d.t = 15;
    d.panels = [];
    d.seq = 0;
    P(d, 0, 7.5, 650, 7.5);
    P(d, 0, 442.5, 650, 442.5);
    P(d, 642.5, 15, 642.5, 435); // sides, back
    P(d, 0, 53.5, 450, 53.5);
    P(d, 0, 396.5, 450, 396.5); // side-port boards (30 mm ports, 450 long)
    P(d, 237.5, 61, 237.5, 389); // baffle
    P(d, 22.5, 61, 22.5, 180);
    P(d, 22.5, 270, 22.5, 389); // front panels, recessed 15
    P(d, 15, 187.5, 130, 187.5);
    P(d, 15, 262.5, 130, 262.5); // centre port (60 wide, 130 deep)
    const k12 = ['PE:B&C 12BG76', 'PE:B&C 12BG100'].find((k) => LIBMAP.has(k)) || key;
    d.driverKey = k12;
    d.drivers.push({
      id: ++d.seq,
      x: 237.5,
      y: 225,
      nx: -1,
      ny: 0,
      key: k12,
      n: 1,
      wiring: 'parallel',
      mountStyle: 'rear',
    });
    d.dsp = {
      hp: { on: true, type: 'BW', order: 4, f: 40 },
      lp: { on: true, type: 'LR', order: 4, f: 80 },
      gain: 0,
      peq: [
        { on: true, type: 'pk', f: 44, g: 6, q: 3 },
        { on: true, type: 'pk', f: 113, g: -4, q: 3 },
        { on: true, type: 'pk', f: 327, g: -15, q: 6 },
        { on: false, type: 'pk', f: 50, g: 0, q: 2 },
        { on: false, type: 'pk', f: 63, g: 0, q: 2 },
        { on: false, type: 'pk', f: 80, g: 0, q: 2 },
      ],
    };
  }
  if (kind === 'x1') {
    // X1: Rog Mogale (speakerplans.com, 2004), 6th-order bandpass for one 18". 800 deep x 770 high x 606 wide (570 inside).
    // The driver is fitted from the back access panel under a slanted baffle and fires up into the upper chamber, which
    // vents through the 120 mm slot along the top (open at the front; the shelf is taken to stop 120 mm short of the back
    // so the slot reaches the chamber); the lower chamber vents through the 120 mm bottom slot, 417 long. Mogale: 31-119 Hz
    // with a P.Audio SD-18; our closest 18" is the B&C 18SW115.
    d.W = 570;
    d.panels = [];
    d.seq = 0;
    P(d, 0, 761, 800, 761);
    P(d, 0, 9, 800, 9);
    P(d, 791, 752, 791, 18); // top, bottom, back (closed)
    P(d, 0, 623, 662, 623); // shelf under the top slot
    P(d, 9, 614, 9, 156); // front panel between the two slots
    P(d, 0, 147, 417, 147); // bottom slot roof (417 long)
    P(d, 270, 614, 782, 405); // slanted driver baffle (540)
    const kx = ['PE:B&C 18SW115', 'PE:B&C 18SW115-4 [sheet]'].find((k) => LIBMAP.has(k)) || key;
    d.driverKey = kx;
    d.drivers.push({
      id: ++d.seq,
      x: 526,
      y: 509.5,
      nx: 0.378,
      ny: 0.926,
      key: kx,
      n: 1,
      wiring: 'parallel',
      mountStyle: 'rear',
    });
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
    d.W = 764;
    d.panels = [];
    d.seq = 0;
    P(d, 991, 0, 991, 1000); // B back (1000, full depth)
    P(d, 982, 991, 0, 991); // C horn side panel (982), butts into B
    P(d, 982, 18, 0, 18);
    d.panels[d.panels.length - 1].t = 36; // D external + E internal access panels (36), butt into B
    P(d, 982, 128.6, 889.4, 36); // L corner board (149 face) at back / access side
    P(d, 982, 832.1, 832.1, 982); // M corner board (230 face) at back / C
    P(d, 794.4, 209.1, 707.5, 701.5); // F chamber wall (500), foot flush with P's throat face
    P(d, 700.4, 690.3, 413.7, 613.5); // G chamber wall (300), butts into F
    P(d, 413.7, 613.5, 169.3, 369.1); // H chamber wall (350), mitred to G and I
    P(d, 169.3, 369.1, 48.1, 36); // I chamber wall (369), down to the access side at the mouth
    P(d, 784.1, 215.7, 113.5, 36); // P driver baffle (740/660, 15 deg to the access side)
    const k21 = ['PE:B&C 21DS115 4Ω', 'PE:B&C 21DS115 [sheet]', 'PE:B&C 21DS115 8Ω'].find((k) => LIBMAP.has(k)) || key;
    d.driverKey = k21;
    d.drivers.push({ id: ++d.seq, x: 459, y: 128.6, nx: 0.2588, ny: -0.9659, key: k21, n: 1, wiring: 'parallel' });
    d.dsp = {
      hp: { on: true, type: 'BW', order: 4, f: 28 },
      lp: { on: true, type: 'BW', order: 4, f: 100 },
      gain: 4,
      peq: [
        { on: true, type: 'pk', f: 35, g: 6, q: 1 },
        { on: true, type: 'pk', f: 60, g: 3, q: 3 },
        { on: true, type: 'pk', f: 105, g: 3, q: 6 },
        { on: true, type: 'pk', f: 130, g: -6, q: 3 },
        { on: false, type: 'pk', f: 80, g: 0, q: 2 },
        { on: false, type: 'pk', f: 100, g: 0, q: 2 },
      ],
    };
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
    d.W = 490;
    d.t = 15;
    d.panels = [];
    d.seq = 0;
    P(d, 0, 7.5, 800, 7.5); // left side panel, full depth
    P(d, 0, 1192.5, 800, 1192.5); // right side panel, full depth
    P(d, 792.5, 15, 792.5, 1185); // back panel (access panel sits flush in it), between the side-panel faces
    // ---- left half ----
    P(d, 73.1, 114.5, 315, 114.5); // side-port inner wall (SideReflex): 92 mm side port y 15..107, runs back to Chamber-2's rear face
    P(d, 307.5, 122, 307.5, 155); // Chamber-2 jog: steps the channel from 92 (port) to 140 (front chamber)
    P(d, 300, 162.5, 785, 162.5); // driver baffle (490 long), ends on the back-panel face
    P(d, 73.1, 114.5, 27.5, 160.1); // 45 deg side-port bend (SideReflexBend), corner of the front U box
    P(d, 27.5, 160.1, 27.5, 451.9); // front board of the U box, recessed 20 mm behind the front face
    P(d, 27.5, 451.9, 180, 510.9); // mid-port wall 1, flares from the mouth (MidReflex-3)
    P(d, 180, 510.9, 347.1, 510.9); // mid-port wall 2, straight throat (163.2 clear), MidReflex-2
    P(d, 347.1, 510.9, 495, 453.6); // mid-port wall 3, flares out to the rear-chamber mouth (MidReflex-1)
    // ---- right half (mirror, y -> 1200 - y) ----
    P(d, 73.1, 1085.5, 315, 1085.5); // side-port inner wall
    P(d, 307.5, 1078, 307.5, 1045); // Chamber-2 jog
    P(d, 300, 1037.5, 785, 1037.5); // driver baffle
    P(d, 73.1, 1085.5, 27.5, 1039.9); // 45 deg side-port bend
    P(d, 27.5, 1039.9, 27.5, 748.1); // front board of the U box
    P(d, 27.5, 748.1, 180, 689.1); // mid-port wall 1 (mouth flare)
    P(d, 180, 689.1, 347.1, 689.1); // mid-port wall 2 (throat)
    P(d, 347.1, 689.1, 495, 746.4); // mid-port wall 3 (rear flare)
    // hand-drawn air paths (the automatic finder misses the two side ports in this layout): the mid port out of the shared
    // rear chamber, and each front chamber running into its side port
    d.autoPaths = false;
    d.paths = [
      {
        id: ++d.seq,
        name: 'A',
        pts: [
          { x: 490, y: 600 },
          { x: 347, y: 600 },
          { x: 180, y: 600 },
          { x: -4, y: 600 },
        ],
        loss: 1,
      },
      {
        id: ++d.seq,
        name: 'B',
        pts: [
          { x: 775, y: 85 },
          { x: 320, y: 85 },
          { x: 300, y: 61 },
          { x: -4, y: 61 },
        ],
        loss: 1,
      },
      {
        id: ++d.seq,
        name: 'C',
        pts: [
          { x: 775, y: 1115 },
          { x: 320, y: 1115 },
          { x: 300, y: 1139 },
          { x: -4, y: 1139 },
        ],
        loss: 1,
      },
    ];
    const k18 = ['PE:B&C 18DS115 8Ω', 'PE:B&C 18DS115 [sheet]', 'PE:B&C 18DS115'].find((k) => LIBMAP.has(k)) || key;
    d.driverKey = k18;
    // Hole centre is 250 from the baffle's front (rabbeted) end, so x = 550. The driver spans x 320..780 and the motor reaches
    // about y 405 (left) / 795 (right), clear of the mid-port walls (which end at x 495). Cones face the side walls.
    d.drivers.push({
      id: ++d.seq,
      x: 550,
      y: 162.5,
      nx: 0,
      ny: -1,
      key: k18,
      n: 1,
      wiring: 'parallel',
      mountStyle: 'rear',
    });
    d.drivers.push({
      id: ++d.seq,
      x: 550,
      y: 1037.5,
      nx: 0,
      ny: 1,
      key: k18,
      n: 1,
      wiring: 'parallel',
      mountStyle: 'rear',
    });
    d.dsp = {
      hp: { on: true, type: 'BW', order: 4, f: 29 },
      lp: { on: true, type: 'LR', order: 4, f: 80 },
      gain: 0,
      peq: [
        { on: true, type: 'pk', f: 33, g: 3, q: 3 },
        { on: false, type: 'pk', f: 40, g: 0, q: 2 },
        { on: false, type: 'pk', f: 50, g: 0, q: 2 },
        { on: false, type: 'pk', f: 63, g: 0, q: 2 },
        { on: false, type: 'pk', f: 80, g: 0, q: 2 },
        { on: false, type: 'pk', f: 100, g: 0, q: 2 },
      ],
    };
  }
  if (['th', 'flh', 'vented', 'sealed', 'blank', 'tutorial'].includes(kind)) d.W = widthRange(d).def; // starting templates: one driver size up
  syncArcsIn(d);
  if (kind !== 'default') faceLeft(d); // every preset's mouth faces the drawing's left; the View switch turns them all together
  if (kind === 'blank' || kind === 'tutorial') d.drivers = [];
  d.paths.forEach((q) => {
    q.auto = true;
  });
  return d;
}

// src/app/29-boot.js: Start-up: the preset menu and global events, the first solve and draw, and window.SHL (hooks
// for tests and other local tools).
// One of the app's parts: build.js joins src/app/*.js in order inside one function, so they share one scope.

// ---------------------------------------------------------------- boot
$('preset').onchange = (e) => {
  if (e.target.value === 'roomsim') {
    e.target.value = '';
    if (DEF && DEF.project) loadDesign(JSON.parse(JSON.stringify(DEF.project)));
    return;
  } // a whole project: cabinets, mic, room, treatments
  if (!e.target.value) return;
  commit();
  design = makePreset(e.target.value);
  e.target.value = '';
  sel = [];
  refit3d();
  fit();
  changed();
  setPickerText();
  renderSnap();
  renderViewSide();
  renderViewSide();
};
$('btnUndo').onclick = doUndo;
$('btnRedo').onclick = doRedo;
const saved = LS.get('shl.design');
try {
  design = saved ? Object.assign(baseDesign('Untitled'), JSON.parse(saved)) : null;
} catch (e) {
  design = null;
}
if (!design) design = makePreset(DEF ? 'default' : 'th');
try {
  // the other cabinets of the project (the one on screen is shl.design)
  const pj = JSON.parse(LS.get('shl.project') || 'null');
  if (pj && pj.mic && typeof pj.mic === 'object')
    proj.mic = Object.assign(
      {
        auto: true,
        on: true,
        floor: true,
        wall: true,
        gap: 0,
        ceil: true,
        ceilH: 3657.6,
        sides: true,
        roomW: 4876.8,
        z: 0,
        mat: { floor: 'hardwood', ceil: 'sheetrock', wall: 'sheetrock', sides: 'sheetrock' },
        panels: [],
      },
      pj.mic,
    );
  if (pj && Array.isArray(pj.meas)) proj.meas = pj.meas;
  if (pj && Array.isArray(pj.npcs)) proj.npcs = pj.npcs;
  // the project was saved but not the cabinet on screen (a first visit where only the mic or room changed): that cabinet
  // is the shipped project's, so take it from there rather than the single-cabinet default
  if (
    !saved &&
    pj &&
    Array.isArray(pj.cabs) &&
    pj.cabs[pj.active] === null &&
    DEF &&
    DEF.project &&
    DEF.project.cabs &&
    DEF.project.cabs[pj.active] &&
    (pj.names || [])[pj.active] === DEF.project.cabs[pj.active].name
  )
    design = Object.assign(baseDesign('Untitled'), JSON.parse(JSON.stringify(DEF.project.cabs[pj.active])));
  if (!saved && !pj && DEF && DEF.project && Array.isArray(DEF.project.cabs) && DEF.project.cabs.length) {
    // a first visit: the shipped project (Room sim 6th order)
    const dp = JSON.parse(JSON.stringify(DEF.project));
    proj.cabs = dp.cabs.map((c) => Object.assign(baseDesign('Cabinet'), c));
    proj.active = Math.max(0, Math.min(proj.cabs.length - 1, dp.active || 0));
    proj.stack = dp.stack !== false;
    if (dp.mic)
      proj.mic = Object.assign(
        {
          auto: true,
          on: true,
          floor: true,
          wall: true,
          gap: 0,
          ceil: true,
          ceilH: 3657.6,
          sides: true,
          roomW: 4876.8,
          z: 0,
          mat: { floor: 'hardwood', ceil: 'sheetrock', wall: 'sheetrock', sides: 'sheetrock' },
          panels: [],
        },
        dp.mic,
      );
    proj.meas = Array.isArray(dp.meas) ? dp.meas : [];
    proj.npcs = Array.isArray(dp.npcs) ? dp.npcs : [];
    design = proj.cabs[proj.active];
  }
  if (pj && Array.isArray(pj.cabs) && pj.cabs.length > 1 && pj.cabs[pj.active] === null) {
    proj.cabs = pj.cabs.map((d, i) => (i === pj.active ? design : Object.assign(baseDesign('Cabinet'), d)));
    proj.active = pj.active;
    proj.stack = pj.stack !== false;
  }
} catch (e) {
  /* one cabinet */
}
if (!proj.cabs.length) proj.cabs = [design];
if (!SNAPS[design.snap]) design.snap = design.units === 'in' ? 'in01' : 'mm';
if (design.showLabels == null) design.showLabels = true;
if (design.autoPaths == null) design.autoPaths = true;
readColors();
const mq = window.matchMedia('(prefers-color-scheme: dark)');
const reTheme = () => {
  readColors();
  draw();
  drawChart();
  sync3d(true);
};
mq.addEventListener ? mq.addEventListener('change', reTheme) : mq.addListener(reTheme);
new MutationObserver(reTheme).observe(document.documentElement, {
  attributes: true,
  attributeFilter: ['data-theme'],
});
loadUserDrivers().forEach(registerUser);
$('helpClose').onclick = () => setHelp(false);
if (!LS.get('shl.helpSeen')) setTimeout(() => setHelp(true), 300); // first visit: show how it works
Object.values(design.custom || {}).forEach((d) => {
  if (d && /^user:/.test(d.k || '') && !LIBMAP.has(d.k)) registerUser({ ...d });
});
$('drvImport').onclick = openImport;
renderTools();
renderTabs();
setTool('select');
setPickerText();
renderSnap();
renderViewSide();
defLayout = $('board').clientWidth >= 700 ? 'split' : '2d';
{
  const hr = $('helpRhino');
  if (hr && !RH_OK) hr.style.display = 'none';
}
renderCtl();
renderOsbar();
initVps();
applyLayout();
showPrompt();
if (RH()) echo('Rhino-style controls are on. Type a command (M, Co, Ro, Mi, L, ZS, ZE ...) and press Enter.');
new ResizeObserver(resize).observe($('vp2d'));
new ResizeObserver(() => {
  const cr = chartCv.getBoundingClientRect();
  chartCv.width = Math.round(cr.width * view.dpr);
  chartCv.height = Math.round(cr.height * view.dpr);
  drawChart();
}).observe(chartCv);
gpuInit();
regenAutoPaths(); // a design saved or shipped without its paths (the default project) gets them before the first solve
analyse();
resize();
renderCabTabs();
npcKick();
window.SHL = {
  stack: () => stackSeries(),
  get T() {
    return T;
  },
  headMag,
  headDif,
  /** test internals (test/room_checks.js) */
  _t: {
    micP,
    micImgs,
    gpuRoom,
    ptKey,
    posKey,
    sKey,
    alphaOf,
    zOf,
    surfTabs,
    RNB,
    RNP,
    Z_TAB,
    scatOf,
    TEST,
    NZ,
    noiseBuffer,
    noiseCurve,
    noiseChoices,
    liveIR,
    liveSeries,
    auralTarget,
    auralBuffer,
    auralSpectra,
    auralIRs,
    cabSetup,
    fftIn,
    earQuant,
    earDir,
    earUp,
    pinna,
    pinnaDb,
    PINNA,
    dirOf,
    boxR,
    sphMu,
    pxoLadder,
    pxoFitLadder,
    pxoZobel,
    pxoTrap,
    pxoComp,
    get curP() {
      return curP;
    },
    solveCab,
    personA,
    surfAlpha,
    micAim,
    maxOrder,
    HC,
    FREQS,
    get room() {
      return room;
    },
  },
  quantizeBuild,
  quantizeIn,
  get design() {
    return design;
  },
  get A() {
    return A;
  },
  get R() {
    return R;
  },
  get proj() {
    return proj;
  },
  get room() {
    return room;
  },
  roomUpdate,
  switchCab,
  addCab,
  cabGeo,
  micZAbs,
  subCab,
  bounceHits,
  chain,
  micPts,
  volOn,
  respOf,
  changed,
  /** test: one frequency at some of the volume's points, from the GPU's cache and from the CPU */
  micTest: (f, idxs) => {
    const Pp = HC.prepare(A.net),
      s = HC.solveAt(Pp, f),
      pts = micPts();
    return idxs.map((i) => {
      const pt = pts[i],
        g = micP(s, curGeo, f, pt),
        keep = UI.gpu;
      UI.gpu = false;
      const c = micP(s, curGeo, f, pt);
      UI.gpu = keep;
      return { i, gpu: g, cpu: c };
    });
  },
  w2s,
  s2w,
  hit: (x, y) => hit(...s2w(x, y)),
  moveDriverTo,
  driverHits,
  get drag() {
    return drag;
  },
  makePreset, // the built-in designs, for other local tools (the 3D Modeler lists and opens them)
  UI,
  runCmd,
  setControls,
  setLayout,
  get sel() {
    return sel;
  },
  set sel(v) {
    sel = v;
    refreshSide();
    draw();
  },
  get cmd() {
    return cmd;
  },
  get view3d() {
    return VPS.map((v) => ({ id: v.id, v3: v.v3 }));
  },
};

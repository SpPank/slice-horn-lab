// src/app/12-change.js: Change plumbing: changed() / liveChanged() re-solve, redraw and autosave after an edit;
// status flashes; auto path regeneration.
// One of the app's parts: build.js joins src/app/*.js in order inside one function, so they share one scope.

// ---------------------------------------------------------------- change plumbing
let saveTimer = null,
  liveRaf = 0;
// Air paths found from the boards (HornGeom.autoPaths). Hand-drawn or hand-edited paths are never replaced.
let lastAuto = 0;
function regenAutoPaths() {
  try {
    HG.computeJoints(design);
  } catch (e) {}
  if (!design.autoPaths) return;
  lastAuto = performance.now();
  let found = [];
  try {
    found = HG.autoPaths(design);
  } catch (e) {
    console.error(e);
    return;
  }
  const manual = design.paths.filter((p) => !p.auto),
    old = design.paths.filter((p) => p.auto);
  const mute = design.autoMute || [];
  const endOf = (pts) => pts[pts.length - 1];
  const fresh = [];
  for (const a of found) {
    const e = endOf(a.pts);
    if (manual.some((m) => [m.pts[0], endOf(m.pts)].some((q) => hyp(q.x - e.x, q.y - e.y) < 120))) continue;
    if (mute.some((q) => hyp(q.x - a.opening.x, q.y - a.opening.y) < 120)) continue;
    let prev = null,
      bd = 250;
    for (const o of old) {
      const oe = endOf(o.pts),
        d = hyp(oe.x - e.x, oe.y - e.y);
      if (d < bd && !fresh.some((f) => f.id === o.id)) {
        bd = d;
        prev = o;
      }
    }
    const q = prev
      ? { ...prev, pts: a.pts, opening: a.opening }
      : { id: nid(), name: null, pts: a.pts, loss: 1, auto: true, opening: a.opening };
    fresh.push(q);
  }
  design.paths = [...manual, ...fresh];
  fresh.forEach((q) => {
    if (!q.name) q.name = nextPathName();
  });
}
function saveProject() {
  proj.cabs[proj.active] = design;
  LS.set('shl.design', JSON.stringify(design));
  LS.set(
    'shl.project',
    JSON.stringify({
      cabs: proj.cabs.map((d, i) => (i === proj.active ? null : d)),
      active: proj.active,
      stack: proj.stack,
      mic: proj.mic,
      meas: proj.meas || [],
      npcs: proj.npcs || [],
      names: proj.cabs.map((d) => d.name),
    }),
  );
}
function changed() {
  sliding = false;
  syncArcsIn(design);
  syncDrivers();
  regenAutoPaths();
  analyse();
  draw();
  refreshSide();
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    LS.set('shl.design', JSON.stringify(design));
    saveProject();
  }, 400);
  renderCabTabs();
}
function liveChanged() {
  if (liveRaf) return;
  liveRaf = requestAnimationFrame(() => {
    liveRaf = 0;
    syncArcsIn(design);
    syncDrivers();
    if (design.autoPaths && performance.now() - lastAuto > 180 && !(drag && drag.kind === 'vert')) regenAutoPaths();
    analyse();
    draw();
  });
}
let flashTimer = null;
/** a short message in the top-left of the drawing, gone after a moment (the standing tool hint isn't shown) */
function flash(msg) {
  const h = $('hint');
  h.textContent = msg;
  h.style.color = 'var(--accent)';
  h.classList.add('flash');
  clearTimeout(flashTimer);
  flashTimer = setTimeout(() => {
    h.style.color = '';
    h.classList.remove('flash');
    h.textContent = hintOf(tool);
  }, 2600);
}

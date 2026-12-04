// src/app/31-menus.js: The menu bar's Edit menu (Undo, Redo, Add a tool, Preferences), the View menu (fit, side, grid,
// layout) and the Preferences window,
// where the toolbar's shortcut keys can be changed. Preferences is not modal: the page stays as it is behind it,
// and a click outside it closes it. Ctrl+, (Cmd+, on a Mac) opens it.
// One of the app's parts: build.js joins src/app/*.js in order inside one function, so they share one scope.

// ---------------------------------------------------------------- menus
const MAC = /Mac|iPhone|iPad/.test(navigator.platform || '');
const MOD = MAC ? '⌘' : 'Ctrl+';
const KEY_NAMES = {
  select: 'Select & move',
  panel: 'Panel (board)',
  fabric: 'See-through wall',
  arc: 'Curved board',
  box: 'Box shell',
  path: 'Air path',
  fiber: 'Fiberglass',
  fit: 'Zoom to fit',
  autopath: 'Automatic air paths',
  center: 'Centre paths',
  v3d: '3-D view',
  align: 'Align ends',
};
function renderEditMenu() {
  const kb = (k) => `<span class="mkey">${esc(k)}</span>`;
  $('editMenu').innerHTML =
    `<button role="menuitem" data-m="undo">Undo ${kb(MOD + 'Z')}</button>` +
    `<button role="menuitem" data-m="redo">Redo ${kb(MOD + 'Y')}</button>` +
    '<hr>' +
    '<div class="msub"><button role="menuitem" aria-haspopup="true">Add <span class="mkey">▸</span></button>' +
    '<div class="menupop msubpop" role="menu">' +
    ORDER.filter((id) => TOOLS.some((t) => t.id === id))
      .map((id) => `<button role="menuitem" data-tool="${id}">${esc(KEY_NAMES[id])} ${kb(keyOf(id))}</button>`)
      .join('') +
    '</div></div>' +
    '<hr>' +
    `<button role="menuitem" data-m="prefs">Preferences… ${kb(MOD + ',')}</button>`;
}
function renderViewMenu() {
  const kb = (k) => `<span class="mkey">${esc(k)}</span>`,
    item = (attr, text, on, extra) =>
      `<button role="menuitemradio" aria-checked="${!!on}" ${attr}><span>${on ? '●' : '<i></i>'} ${esc(text)}</span>${extra || ''}</button>`,
    l = layoutNow();
  $('viewMenu').innerHTML =
    '<div class="menusect">Drawing window</div>' +
    `<button role="menuitem" data-v="fit">Zoom to fit ${kb(keyOf('fit'))}</button>` +
    '<hr>' +
    VIEW_LIST.map(
      ([head, names]) =>
        `<div class="menuhead">${head}</div>` +
        names
          .map((n) =>
            item(`data-view="${n}"`, n, viewOf(activeVp === '2d' || activeVp == null ? '2d' : activeVp) === n),
          )
          .join(''),
    ).join('') +
    '<hr>' +
    '<div class="msub"><button role="menuitem" aria-haspopup="true">Grid <span class="mkey">▸</span></button>' +
    '<div class="menupop msubpop" role="menu">' +
    Object.entries(SNAPS)
      .map(([k, v]) => item(`data-snap="${k}"`, v.label, design.snap === k))
      .join('') +
    '</div></div>' +
    item('data-dims="1"', 'Overall dimensions', !UI.hideDims) +
    '<hr>' +
    item('data-layout="2d"', 'Drawing only', l === '2d') +
    item('data-layout="split"', 'Drawing and 3-D view', l === 'split', kb(keyOf('v3d'))) +
    item('data-layout="four"', '4 viewports', l === 'four') +
    '<hr><div class="menusect">Mode</div>' +
    item('data-mode="cabinet"', 'Cabinet: one cabinet', appMode() === 'cabinet') +
    item('data-mode="system"', 'System: cabinets in a stack', appMode() === 'system') +
    item('data-mode="room"', 'Room: acoustics and the room', appMode() === 'room') +
    '<hr><div class="menusect">Side panel</div>' +
    item('data-panel="showMic"', 'Mic', UI.showMic) +
    item('data-panel="showDsp"', 'DSP', UI.showDsp) +
    item('data-panel="showList"', 'Outliner', UI.showList !== false) +
    item('data-panel="showObj"', 'Object properties', UI.showObj !== false) +
    item('data-panel="showCab"', 'Cabinet properties', UI.showCab !== false) +
    (appMode() === 'cabinet' ? '' : item('data-panel="showSys"', 'System properties', UI.showSys !== false));
}
const MENUS = [
  ['btnEdit', 'editMenu', renderEditMenu],
  ['btnView', 'viewMenu', renderViewMenu],
];
/** open one of the menu bar's menus (its pop-up's id), closing the others; null closes them all */
function openMenu(id) {
  for (const [btn, pop, render] of MENUS) {
    const on = pop === id;
    if (on) render();
    $(pop).hidden = !on;
    $(btn).setAttribute('aria-expanded', String(on));
  }
}
for (const [btn, pop] of MENUS)
  $(btn).onclick = (e) => {
    e.stopPropagation();
    openMenu($(pop).hidden ? pop : null);
  };
$('viewMenu').onclick = (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  const { v, view: name, snap, layout, panel, dims, mode } = b.dataset;
  if (v === 'fit') (fit(), draw());
  else if (name) showView(name, activeVp);
  else if (mode) {
    if (mode !== 'room' && typeof NZ !== 'undefined' && NZ && NZ.on) noiseStop(); // (listening is Room mode's)
    UI.mode = mode;
    saveUI();
    renderCabTabs();
    refreshSide();
    refreshLegend();
    draw();
  } else if (dims) {
    UI.hideDims = !UI.hideDims;
    saveUI();
    draw();
  } else if (panel) {
    UI[panel] = /^show(Obj|Cab|Sys|List)$/.test(panel) ? UI[panel] === false : !UI[panel]; // (the properties start on)
    saveUI();
    refreshSide();
    drawChart();
  } else if (snap) $('snapSeg').querySelector(`[data-snap=${snap}]`).click();
  else if (layout) setLayout(layout);
  else return; // "Grid" itself: its list opens beside it
  openMenu(null);
};
$('editMenu').onclick = (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  if (b.dataset.m === 'undo') doUndo();
  else if (b.dataset.m === 'redo') doRedo();
  else if (b.dataset.m === 'prefs') setTimeout(openPrefs, 0);
  else if (b.dataset.tool) pickTool(b.dataset.tool);
  else return; // "Add" itself: its list opens beside it
  openMenu(null);
};
document.addEventListener('pointerdown', (e) => {
  if (MENUS.some(([, pop]) => !$(pop).hidden) && !e.target.closest('.menubar')) openMenu(null);
});

// ---- Preferences
let prefsEl = null,
  keyWait = null; // the shortcut waiting for its new key
function openPrefs() {
  openMenu(null);
  if (prefsEl) return;
  prefsEl = document.createElement('div');
  prefsEl.className = 'prefs';
  prefsEl.setAttribute('role', 'dialog');
  prefsEl.setAttribute('aria-label', 'Preferences');
  document.body.appendChild(prefsEl);
  renderPrefs();
}
function closePrefs() {
  if (!prefsEl) return;
  prefsEl.remove();
  prefsEl = null;
  keyWait = null;
}
function renderPrefs() {
  if (!prefsEl) return;
  prefsEl.innerHTML =
    '<h3>Preferences</h3><h4>Toolbar and shortcut keys</h4>' +
    '<p class="note">Drag a tool to move it on the toolbar. Each key stays with its place: a tool takes the key of the place you drop it in. Click a key, then press the new one.</p>' +
    '<div class="prefcols"><div class="prefkeys">' +
    ORDER.map(
      (id) =>
        `<div class="prefrow" data-id="${id}"><i aria-hidden="true">⠿</i><span>${esc(KEY_NAMES[id])}</span></div>`,
    ).join('') +
    '</div><div class="prefslots">' +
    KEYS.map(
      (k, i) =>
        `<button class="kbd prefkey ${keyWait === i ? 'wait' : ''}" data-k="${i}">${keyWait === i ? 'press a key…' : esc(k.toUpperCase())}</button>`,
    ).join('') +
    '</div></div><div class="row"><button data-reset>Reset to defaults</button></div>' +
    '<h4>Drawing</h4>' +
    `<label class="row"><input type="checkbox" id="showLbl" ${design.labelsAlways ? 'checked' : ''}> Always show the boards' names</label>` +
    `<label class="row"><input type="checkbox" id="dsAutoPath" ${design.autoPaths ? 'checked' : ''}> Find air paths automatically from the boards (mouths and vents)</label>` +
    `<label class="row"><input type="checkbox" id="dsAuto" ${design.autoCenter ? 'checked' : ''}> Centre hand-drawn paths in their channel</label>` +
    '<div class="row"><button class="primary" data-close>Done</button></div>';
  // the drawing's settings (kept with the design, so each cabinet has its own)
  $('showLbl').onchange = (e) => {
    design.labelsAlways = e.target.checked;
    draw();
  };
  $('dsAutoPath').onchange = (e) => {
    commit();
    design.autoPaths = e.target.checked;
    design.autoMute = [];
    renderTools();
    changed();
  };
  $('dsAuto').onchange = (e) => {
    commit();
    design.autoCenter = e.target.checked;
    changed();
  };
  prefsEl.querySelectorAll('.prefrow').forEach(dragRow);
  prefsEl.querySelectorAll('.prefkey').forEach((b) => (b.onclick = () => ((keyWait = +b.dataset.k), renderPrefs())));
  prefsEl.querySelector('[data-reset]').onclick = () => {
    LS.set('shl.order', '');
    loadOrder('');
    KEYS = [...SLOT_DEFAULTS];
    saveKeys();
  };
  prefsEl.querySelector('[data-close]').onclick = closePrefs;
}
/** drag a row up or down: the list reorders under the pointer, and the toolbar follows when it is let go */
function dragRow(row) {
  row.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || e.target.closest('button')) return;
    e.preventDefault();
    const list = row.parentElement;
    row.classList.add('drag');
    const move = (ev) => {
      const next = [...list.children].find((r) => {
        const b = r.getBoundingClientRect();
        return r !== row && ev.clientY < b.top + b.height / 2;
      });
      if (next !== row.nextElementSibling) list.insertBefore(row, next || null);
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      row.classList.remove('drag');
      LS.set('shl.order', JSON.stringify([...list.children].map((r) => r.dataset.id)));
      loadOrder(LS.get('shl.order'));
      renderTools();
      renderPrefs();
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
  });
}
function saveKeys() {
  LS.set('shl.keys', KEYS.some((k, i) => k !== SLOT_DEFAULTS[i]) ? JSON.stringify(KEYS) : '');
  applyKeys();
  renderTools();
  renderPrefs();
}
// a click outside the window closes it (the page behind is not dimmed or blocked)
document.addEventListener('pointerdown', (e) => {
  if (prefsEl && !prefsEl.contains(e.target) && !e.target.closest('.menubar')) closePrefs();
});
// Ctrl / Cmd + , opens Preferences; while a shortcut waits for its key, the next key is it (Esc cancels)
window.addEventListener(
  'keydown',
  (e) => {
    if (keyWait != null) {
      e.preventDefault();
      e.stopPropagation();
      if (e.key === 'Escape') keyWait = null;
      else if (e.key.length === 1 && e.key !== ' ' && !e.ctrlKey && !e.metaKey && !e.altKey) {
        const k = e.key.toLowerCase(),
          had = KEYS.findIndex((v, n) => n !== keyWait && v.toLowerCase() === k);
        if (had >= 0) KEYS[had] = KEYS[keyWait]; // the two swap
        KEYS[keyWait] = k;
        keyWait = null;
        saveKeys();
        return;
      } else return;
      renderPrefs();
      return;
    }
    if ((e.ctrlKey || e.metaKey) && e.key === ',') {
      e.preventDefault();
      e.stopPropagation();
      prefsEl ? closePrefs() : openPrefs();
    }
  },
  true,
);

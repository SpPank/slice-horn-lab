// src/app/30-tour.js: The tour: pop-ups that walk a first visit through building a sealed box: pick a driver, draw
// the baffle, mount the driver, draw the top, bottom and back, see it in 3-D, change its width. Each step dims the page
// but the part it is about, rings that part and puts its pop-up beside it; the page stays usable throughout. Next and
// Skip sit at the pop-up's bottom right, and Skip ends the whole tour. A step that asks for something moves on by
// itself once it is done (Next always works too). It runs on a first visit (29-boot.js) and from the help panel's Take
// the tour button.
// One of the app's parts: build.js joins src/app/*.js in order inside one function, so they share one scope.

// ---------------------------------------------------------------- tour
const toolNow = () => (cmd && CMDTOOL[cmd.name]) || tool;
const toolBtn = (id) => document.querySelector(`#tools [data-tool=${id}]`);
const sealed = () =>
  design.panels.length >= 4 && !!A && !!A.regions && A.regions.some((r) => r && r.kind === 'chamber' && !r.unused);
// Each step: its title and text (HTML); at, the element it points at (looked up each time, so it can change as the
// step goes on; none: a pop-up in the middle); side, where the pop-up goes beside it ('inside': in its top right
// corner, for the drawing); done, true once the step's task is done; auto, move on by itself when it is.
const TOUR = [
  {
    title: 'Welcome to Slice Horn Lab',
    body:
      '<p>Draw a speaker cabinet’s <b>side view</b> as boards, drop in a driver, and see how it performs: SPL, ' +
      'impedance, excursion and more, from the same 1-D model Hornresp uses.</p>' +
      '<p>In a few steps you’ll build a sealed box. Press <b>Next</b> to start, or <b>Skip</b> to go straight to a ' +
      'blank design.</p>',
  },
  {
    at: () => $('pickerWrap'),
    side: 'below',
    title: 'Pick a speaker driver',
    body:
      '<p>Search the library by model, brand or size, or narrow it with <b>Brand</b> and <b>Size</b>. Limits work ' +
      'too: <b>fs&lt;35</b>, <b>xmax&gt;10</b>. <b>Import driver…</b> reads a WinISD .wdr, a Hornresp file or a ' +
      'spec-sheet PDF.</p><p>The driver picked here is the one you’ll mount on the box.</p>',
  },
  {
    at: () => (toolNow() === 'panel' ? $('vp2d') : toolBtn('panel')),
    side: () => (toolNow() === 'panel' ? 'inside' : 'right'),
    title: 'Draw the first board: the baffle',
    body:
      '<p>Pick the <b>Panel</b> tool <span class="kbd">P</span> in the toolbar, then click in the drawing and drag ' +
      'straight up about 16" (40 cm). The length shows as you drag.</p>' +
      '<p>This board is the <b>baffle</b>: the front of the box, where the driver goes.</p>',
    done: () => design.panels.length >= 1,
    auto: true,
  },
  {
    at: () => (toolNow() === 'driver' ? $('vp2d') : toolBtn('driver')),
    side: () => (toolNow() === 'driver' ? 'inside' : 'right'),
    title: 'Mount the driver',
    body:
      '<p>Pick the <b>Driver</b> tool <span class="kbd">D</span>, then click the baffle to mount the driver on it.</p>' +
      '<p><span class="kbd">F</span> flips which way it faces.</p>',
    done: () => (design.drivers || []).length >= 1,
    auto: true,
  },
  {
    at: () => toolBtn('panel'),
    side: 'right',
    title: 'Back to the Panel tool',
    body: '<p>Pick the <b>Panel</b> tool <span class="kbd">P</span> again to draw the rest of the box.</p>',
    done: () => toolNow() === 'panel',
    auto: true,
  },
  {
    at: () => $('vp2d'),
    side: 'inside',
    title: 'Draw the top, bottom and back',
    body:
      '<p>On the driver’s magnet side, draw the <b>top</b> from the baffle’s top end back about 14" (35 cm), the ' +
      '<b>back</b> down from there, and the <b>bottom</b> back to the foot of the baffle. Ends snap to each other.</p>' +
      '<p>A gap? Pick <b>Select</b> <span class="kbd">V</span> and drag a board’s end onto its neighbour.</p>',
    done: sealed,
    auto: true,
  },
  {
    at: () => document.querySelector('#tools [data-act=v3d]'),
    side: 'right',
    title: 'A sealed box: see it in 3-D',
    body:
      '<p>That’s a sealed enclosure. The curves on the right are its response: SPL here, and impedance, excursion ' +
      'and more on the tabs above the graph.</p>' +
      '<p>Click the <b>cube</b> button to see the box in 3-D beside the drawing. Drag to turn it; the wheel zooms.</p>',
    done: () => layoutNow() !== '2d',
  },
  {
    at: () => {
      const w = $('dsWs');
      return w && w.closest('.roomsl');
    },
    side: 'left',
    title: 'Change the box width',
    body:
      '<p>Drag the <b>Width</b> slider (side panel, under <b>Position</b>): how far the side view extends into the ' +
      'screen. The box’s volume and ' +
      'every area scale with it, and a dashed <b>Before</b> curve shows how far the response moved.</p>' +
      '<p>That’s the tour. The <b>help</b> button <span class="kbd">?</span> has every tool and shortcut (and runs ' +
      'this tour again), and <b>Start from</b> at the top has ready-made horns and boxes.</p>',
    done: (s0) => design.W !== s0.W,
  },
];
let tourEl = null,
  tourStep = 0,
  tourTimer = 0,
  tourAt = null; // the step's start: {W, was: its task already done when it was shown, next: the auto move's timer}
/** Start the tour. On a design with boards already (the help panel's button), it builds its box in a new cabinet. */
function startTour() {
  if (helpOpen) setHelp(false);
  endTour(false);
  if (design.panels.length || (design.drivers || []).length) {
    pushCab(
      Object.assign(baseDesign('Tour box'), {
        W: design.W,
        t: design.t,
        snap: design.snap,
        driverKey: design.driverKey,
      }),
    );
    flash('The tour builds its box in a new cabinet, “Tour box”. Your design is on its own tab.');
  }
  tourEl = document.createElement('div');
  tourEl.className = 'tour';
  tourEl.innerHTML =
    '<div class="tourshade"></div><div class="tourshade"></div><div class="tourshade"></div><div class="tourshade"></div>' +
    '<div class="tourring"></div>' +
    '<div class="tourpop" role="dialog" aria-labelledby="tourTitle">' +
    '<h3 id="tourTitle"></h3><div class="tourbody"></div><p class="tourok" hidden>✓ Done</p>' +
    '<div class="tourfoot"><span class="tourcount"></span>' +
    '<button class="tourskip">Skip</button><button class="primary tournext">Next</button></div></div>';
  document.body.appendChild(tourEl);
  tourEl.querySelector('.tourskip').onclick = () => endTour(true);
  tourEl.querySelector('.tournext').onclick = tourNext;
  window.addEventListener('resize', tourTick);
  tourTimer = setInterval(tourTick, 250); // follow the page (panels open, tools change) and watch for each step's task
  showTourStep(0);
}
function tourNext() {
  if (tourStep >= TOUR.length - 1) endTour(true);
  else showTourStep(tourStep + 1);
}
/** close the tour; done: remember it was finished or skipped, so a reload doesn't start it again */
function endTour(done) {
  if (done) LS.set('shl.tourDone', '1');
  if (!tourEl) return;
  clearInterval(tourTimer);
  if (tourAt) clearTimeout(tourAt.next);
  window.removeEventListener('resize', tourTick);
  tourEl.remove();
  tourEl = null;
}
function showTourStep(i) {
  if (tourAt) clearTimeout(tourAt.next);
  tourStep = i;
  const s = TOUR[i],
    last = i === TOUR.length - 1;
  tourAt = { W: design.W };
  tourAt.was = !!(s.done && s.done(tourAt));
  tourEl.querySelector('#tourTitle').textContent = s.title;
  tourEl.querySelector('.tourbody').innerHTML = s.body;
  tourEl.querySelector('.tourok').hidden = true;
  tourEl.querySelector('.tourcount').textContent = `${i + 1} of ${TOUR.length}`;
  tourEl.querySelector('.tournext').textContent = last ? 'Finish' : 'Next';
  tourEl.querySelector('.tourskip').hidden = last;
  tourTick();
}
/** each tick: has the step's task just been done (then tick it off, and move on if the step does), and where is its part */
function tourTick() {
  if (!tourEl) return;
  const s = TOUR[tourStep];
  if (s.done && !tourAt.was && !tourAt.ok && s.done(tourAt)) {
    tourAt.ok = true;
    tourEl.querySelector('.tourok').hidden = false;
    if (s.auto) tourAt.next = setTimeout(tourNext, 900);
  }
  placeTour();
}
/** Dim everything but the step's part (four shades round it), ring it, and put the pop-up on the step's side of it,
 *  moved or flipped to stay on screen. */
function placeTour() {
  const s = TOUR[tourStep],
    el = s.at && s.at(),
    want = typeof s.side === 'function' ? s.side() : s.side,
    vw = window.innerWidth,
    vh = window.innerHeight,
    pad = 6,
    gap = 12,
    m = 12;
  let r = el && el.getClientRects().length ? el.getBoundingClientRect() : null;
  if (r && (r.width < 1 || r.height < 1)) r = null;
  if (r && !tourAt.scrolled && (r.top < 0 || r.bottom > vh)) {
    // scrolled out of sight in the side panel: bring it in, once per step (the next tick rings it there)
    tourAt.scrolled = true;
    el.scrollIntoView({ block: 'center' });
    r = el.getBoundingClientRect();
  }
  const box = r
    ? {
        l: Math.max(0, r.left - pad),
        t: Math.max(0, r.top - pad),
        r: Math.min(vw, r.right + pad),
        b: Math.min(vh, r.bottom + pad),
      }
    : { l: vw / 2, t: vh / 2, r: vw / 2, b: vh / 2 };
  const [top, bottom, left, right] = tourEl.querySelectorAll('.tourshade');
  const put = (d, x, y, w, h) =>
    Object.assign(d.style, {
      left: x + 'px',
      top: y + 'px',
      width: Math.max(0, w) + 'px',
      height: Math.max(0, h) + 'px',
    });
  put(top, 0, 0, vw, box.t);
  put(bottom, 0, box.b, vw, vh - box.b);
  put(left, 0, box.t, box.l, box.b - box.t);
  put(right, box.r, box.t, vw - box.r, box.b - box.t);
  const ring = tourEl.querySelector('.tourring');
  ring.hidden = !r;
  if (r) put(ring, box.l, box.t, box.r - box.l, box.b - box.t);
  const pop = tourEl.querySelector('.tourpop'),
    pw = pop.offsetWidth,
    ph = pop.offsetHeight;
  let x, y;
  if (!r) {
    x = (vw - pw) / 2;
    y = (vh - ph) / 2;
  } else if (want === 'inside') {
    x = box.r - pw - m;
    y = box.t + m;
  } else {
    // the step's side first, then the opposite one, then whichever has the most room
    const room = { below: vh - box.b, above: box.t, right: vw - box.r, left: box.l },
      need = { below: ph + gap, above: ph + gap, right: pw + gap, left: pw + gap },
      opp = { below: 'above', above: 'below', right: 'left', left: 'right' };
    let side = [want, opp[want]].find((k) => room[k] >= need[k] + m);
    if (!side) side = Object.keys(room).sort((a, b) => room[b] - need[b] - (room[a] - need[a]))[0];
    const cx = (box.l + box.r) / 2,
      cy = (box.t + box.b) / 2;
    if (side === 'below' || side === 'above') {
      x = cx - pw / 2;
      y = side === 'below' ? box.b + gap : box.t - gap - ph;
    } else {
      x = side === 'right' ? box.r + gap : box.l - gap - pw;
      y = cy - ph / 2;
    }
  }
  x = Math.max(m, Math.min(vw - pw - m, x));
  y = Math.max(m, Math.min(vh - ph - m, y));
  pop.style.left = x + 'px';
  pop.style.top = y + 'px';
}
$('helpTour').onclick = startTour;
if (FIRST_VISIT && !LS.get('shl.tourDone')) setTimeout(startTour, 400);

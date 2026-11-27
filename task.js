// Circle search task. Parameters are in config.js.
// Angles are in radians, counterclockwise from the right.
const TAU = 2 * Math.PI, RAD = Math.PI / 180;
const C = CONFIG, delta = C.deltaDeg * RAD;
const urlSubject = new URLSearchParams(location.search).get('subject');  // index.html?subject=NAME overrides config.js
if (urlSubject) C.subject = urlSubject.replace(/[^\w-]/g, '_');
const mod = a => ((a % TAU) + TAU) % TAU;
const off = (r, mu) => mod(r - mu + Math.PI) - Math.PI;  // signed offset of r from mu, in [-pi, pi)
const dist = (a, b) => Math.abs(off(a, b));

// ---------- random numbers (mulberry32, seeded) ----------
const seed = (C.seed ?? Date.now()) >>> 0;
function mulberry(state) {
  return () => {
    state = (state + 0x6D2B79F5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), state | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rand = mulberry(seed);                   // q and rewards
const randColor = mulberry(seed ^ 0x9E3779B9); // background colors only, so they do not change q or rewards

function draw(spec) {
  if (typeof spec === 'number') return spec;
  if (Array.isArray(spec)) return spec[Math.floor(rand() * spec.length)];
  if (spec.int) return spec.min + Math.floor(rand() * (spec.max - spec.min + 1));
  if (spec.log) return spec.min * (spec.max / spec.min) ** rand();
  return spec.min + (spec.max - spec.min) * rand();
}

function shuffle(a) {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// ---------- reward laws q ----------
function makeQ(type) {
  const c = C.types[type];
  const q = { type, mu: TAU * rand(), L: draw(c.LDeg) * RAD };
  if (c.sigmaDeg) q.sigma = draw(c.sigmaDeg) * RAD;
  if (c.m) { q.m = draw(c.m); q.w = 2 * q.L / q.m; }
  return q;
}

// Unnormalized density of q at r.
function f(q, r) {
  const u = off(r, q.mu);
  if (Math.abs(u) > q.L) return 0;
  if (q.type === 'uniform') return 1;
  if (q.type === 'gauss') return Math.exp(-u * u / (2 * q.sigma ** 2));
  // peaks: normal law wrapped with period w; peaks at mu - L + (i - 1/2) w, i = 1..m
  let y = u + q.L - q.w / 2;
  y -= q.w * Math.round(y / q.w);
  const n = Math.ceil(6 * q.sigma / q.w) + 1;
  let s = 0;
  for (let j = -n; j <= n; j++) s += Math.exp(-((y - j * q.w) ** 2) / (2 * q.sigma ** 2));
  return s;
}

// Exact sample by rejection from the uniform law on the support.
function sample(q) {
  const top = f(q, q.type === 'peaks' ? q.mu - q.L + q.w / 2 : q.mu);
  for (;;) {
    const r = mod(q.mu + q.L * (2 * rand() - 1));
    if (rand() * top <= f(q, r)) return r;
  }
}

// ---------- session plan and log ----------
// A null reward is a probe: a trial with no reward.
// nBlocks > 0: a fixed run, balanced and shuffled. nBlocks = 0: endless, made in shuffled rounds
// of all types, one round at a time. Both follow from the seed.
const names = Object.keys(C.types);
const endless = !(C.nBlocks > 0);
const makeBlock = type => {
  const q = makeQ(type);
  const rewards = Array.from({ length: draw(C.trials) }, () => sample(q));
  if (C.probeClicks > 0) rewards.push(null);
  return { q, rewards };
};
const plan = endless ? [] : shuffle(Array.from({ length: C.nBlocks }, (_, i) => names[i % names.length])).map(makeBlock);
function planHas(i) {
  while (endless && plan.length <= i) plan.push(...shuffle(names.slice()).map(makeBlock));
  return i < plan.length;
}

const log = {
  session: null, subject: C.subject, seed, started: null, config: C,
  angles: 'radians, counterclockwise from the right',
  device: { agent: navigator.userAgent, width: innerWidth, height: innerHeight, dpr: devicePixelRatio || 1 },
  blocks: [],
};
// Called when the run starts, so the session name has the subject typed on the start screen.
function beginLog(subject) {
  const started = new Date();
  log.subject = C.subject = subject;
  log.started = started.toISOString();
  log.session = `${subject}_${log.started.slice(0, 19).replace(/[-:]/g, '')}`;
}

// ---------- storage ----------
// Every run is kept in this browser under KEY + session, written after each trial. With the server,
// it is also written to experiment/data/. Without it (offline on a phone), share the runs to the Mac.
const KEY = 'circle-search:';
const store = {
  get: k => { try { return localStorage.getItem(k); } catch (e) { return null; } },
  set: (k, v) => { try { localStorage.setItem(k, v); return true; } catch (e) { return false; } },
  del: k => { try { localStorage.removeItem(k); } catch (e) {} },
};
function savedRuns() {
  const runs = [];
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k.startsWith(KEY + 'run:')) try { runs.push(JSON.parse(localStorage.getItem(k))); } catch (e) {}
    }
  } catch (e) {}
  return runs.sort((a, b) => (a.started < b.started ? -1 : 1));
}

function save() {
  const text = JSON.stringify(log);
  store.set(KEY + 'run:' + log.session, text);
  return fetch('save', { method: 'POST', body: text }).then(r => r.ok, () => false);
}

// Share sheet (AirDrop to the Mac, Save to Files, Mail) where the browser has it; else download.
async function shareRuns(runs) {
  const files = runs.map(r => new File([JSON.stringify(r, null, 1)], r.session + '.json', { type: 'application/json' }));
  if (navigator.canShare && navigator.canShare({ files })) {
    try { await navigator.share({ files }); return; } catch (e) { if (e.name === 'AbortError') return; }
  }
  for (const f of files) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(f);
    a.download = f.name;
    a.click();
  }
}

// ---------- drawing ----------
const cv = document.getElementById('c'), ctx = cv.getContext('2d');
const statusLine = document.getElementById('status');
let cx, cy, R, band;
let b = -1, t = 0, trial = null, trialStart = 0, hover = null, mode = 'panel';
const t0 = performance.now();

function resize() {
  const d = devicePixelRatio || 1;
  cv.width = innerWidth * d;
  cv.height = innerHeight * d;
  cv.style.width = innerWidth + 'px';    // CSS size = visible area, also on iPhone where 100vh is taller
  cv.style.height = innerHeight + 'px';
  ctx.setTransform(d, 0, 0, d, 0, 0);
  cx = innerWidth / 2; cy = innerHeight / 2;
  R = 0.38 * Math.min(innerWidth, innerHeight);
  band = 0.1 * R;
  render();
}

function arc(x, color, half = delta) {
  ctx.beginPath();
  ctx.strokeStyle = color;
  ctx.lineWidth = band;
  ctx.arc(cx, cy, R, -x - half, -x + half);
  if (half === Math.PI) ctx.closePath();
  ctx.stroke();
}

// Search arc as drawn: solid out to core, then a smooth fade out to delta (the tested arc).
// rgb is 'r, g, b'; a is the opacity of the solid part.
const core = Math.min(C.coreDeg ?? C.deltaDeg, C.deltaDeg) * RAD;
function softArc(x, rgb, a = 1) {
  if (!ctx.createConicGradient || core >= delta) return arc(x, `rgba(${rgb}, ${a})`);
  const g = ctx.createConicGradient(-x - delta, cx, cy), span = 2 * delta / TAU, fade = (delta - core) / TAU;
  const N = 12;
  for (let i = 0; i <= N; i++) {
    const s = i / N, alpha = a * s * s * (3 - 2 * s);  // smoothstep 0 -> a
    g.addColorStop(fade * s, `rgba(${rgb}, ${alpha})`);
    g.addColorStop(span - fade * s, `rgba(${rgb}, ${alpha})`);
  }
  g.addColorStop(Math.min(1, span + 1e-6), `rgba(${rgb}, 0)`);
  arc(x, g);
}

function dot(x, color, size) {
  ctx.beginPath();
  ctx.fillStyle = color;
  ctx.arc(cx + R * Math.cos(x), cy - R * Math.sin(x), size, 0, TAU);
  ctx.fill();
}

// Opacity of a missed click: 1 if misses stay shown; otherwise it fades from 1 to 0 over missFadeMs.
function missAlpha(c, now) {
  if (C.showMisses) return 1;
  const s = (now - trialStart - c.t) / (C.missFadeMs || 0);
  return s >= 0 && s < 1 ? (1 - s) ** 2 : 0;
}

let frame = 0;
function render() {
  ctx.clearRect(0, 0, innerWidth, innerHeight);
  arc(0, 'rgba(255, 255, 255, 0.85)', Math.PI);
  if (!trial) return;
  const now = performance.now();
  let fading = false;
  for (const c of trial.clicks) {
    if (c.hit) { softArc(c.x, '58, 154, 91'); continue; }
    const a = missAlpha(c, now);
    if (a > 0) softArc(c.x, '140, 140, 140', a);
    fading ||= a > 0 && !C.showMisses;
  }
  cancelAnimationFrame(frame);
  if (fading) frame = requestAnimationFrame(render);  // keep drawing until the fade is over
  if (C.showPastRewards)
    for (const tr of log.blocks[b].trials) if (tr !== trial && tr.reward !== null) dot(tr.reward, '#555', 3);
  if (mode === 'feedback') dot(trial.reward, '#e0662a', 0.4 * band);
  if (C.centerClick && mode !== 'panel') {
    // Dark disk: click it now. Light disk: done; click the ring.
    ctx.beginPath();
    ctx.fillStyle = mode === 'search' && !armed ? 'rgba(40, 40, 40, 0.6)' : 'rgba(255, 255, 255, 0.85)';
    ctx.arc(cx, cy, centerR(), 0, TAU);
    ctx.fill();
  }
  if (mode === 'search' && hover !== null && ready()) softArc(hover, '0, 0, 0', 0.15);
  showClicks();
}

// Center click: with centerClick on, a ring click counts only after a click on the center disk.
let armed = false, centerT = null;
const centerR = () => (C.centerScale ?? 1) * delta * R;
const ready = () => !C.centerClick || armed;
const TOUCH_MIN = 22;  // px: a finger needs a tap area of radius >= 22 px even when the drawn disk is smaller
const inCenter = e => Math.hypot(e.clientX - cx, e.clientY - cy) <= Math.max(centerR(), e.pointerType === 'touch' ? TOUCH_MIN : 0);

const clickLine = document.getElementById('clicks'), controls = document.getElementById('controls');
function showClicks() {
  if (!trial || mode === 'panel') { clickLine.textContent = ''; return; }
  clickLine.textContent = `Clicks: ${trial.clicks.length}`;  // same in the probe, so the probe is not announced
}

// Background of block b: a pastel hue at least 90 deg from the previous block's hue.
let hue = 360 * randColor();
function blockColor() {
  if (b > 0) hue = (hue + 90 + 180 * randColor()) % 360;
  const bg = `hsl(${hue.toFixed(0)}, 45%, 86%)`;
  document.body.style.background = bg;
  overlay.style.background = `hsla(${hue.toFixed(0)}, 45%, 86%, 0.95)`;
  return bg;
}

// ---------- flow ----------
const INTRO = `<h2>Circle search</h2>
<p>A reward is hidden on the ring. Click on the ring to search.
A click searches the arc around the click point.</p>
${C.centerClick ? '<p>Before each click on the ring, click the dark disk in the center. It turns light when the ring is ready.</p>' : ''}
<p>The trial ends when the arc contains the reward. Then you see where the reward was.
<b>Finish trial</b> (Enter) ends a trial early.</p>
<p>In one block, all rewards come from the same hidden distribution.
Each block has a new distribution. Find the reward with as few clicks as possible.</p>
<p>At the end of each block, answer two questions: was there a peak, and how many peaks.
Then the next block starts by itself. ${endless ? 'Blocks continue until you press <b>Stop run</b> (Esc).' : ''}</p>`;

// Start screen extras: subject name, and the runs kept on this device.
const defaultSubject = urlSubject ? C.subject : store.get(KEY + 'subject') || C.subject;
function startExtras() {
  const n = savedRuns().length;
  return `<p><label>Subject <input id="subj" value="${defaultSubject}" autocomplete="off" autocapitalize="off"
    style="font: inherit; width: 9em; padding: 0.2em 0.4em"></label></p>
<p id="saved" style="color: #555">${n ? `Saved on this device: ${n} run${n > 1 ? 's' : ''}.
  <button id="shareAll" type="button">Share data</button> <button id="clearAll" type="button">Delete</button>` : ''}</p>`;
}
function wireStartExtras() {
  const s = document.getElementById('shareAll'), c = document.getElementById('clearAll');
  if (s) s.onclick = () => shareRuns(savedRuns());
  if (c) c.onclick = () => {
    if (!confirm('Delete all runs saved on this device? Share them first.')) return;
    for (const r of savedRuns()) store.del(KEY + 'run:' + r.session);
    document.getElementById('saved').textContent = '';
  };
}
function readSubject() {
  const v = (document.getElementById('subj')?.value || '').trim().replace(/[^\w-]/g, '_') || C.subject;
  store.set(KEY + 'subject', v);
  return v;
}

const overlay = document.getElementById('overlay'), box = document.getElementById('panel');

// choices: [label, key code, action]
function panel(html, choices = []) {
  mode = 'panel';
  controls.hidden = true;
  render();
  box.innerHTML = html + `<p>${choices.map(c => `<button class="choice">${c[0]}</button>`).join(' ')}</p>`;
  overlay.hidden = false;
  if (!choices.length) return;
  let used = false;
  const pick = act => () => {
    if (used) return;
    used = true;
    overlay.hidden = true;
    removeEventListener('keydown', key);
    act();
  };
  const key = e => {
    if (e.target && e.target.tagName === 'INPUT') return;  // typing the subject name
    const c = choices.find(c => c[1] === e.code);
    if (c) { e.preventDefault(); pick(c[2])(); }
  };
  box.querySelectorAll('button.choice').forEach((el, i) => { el.onclick = pick(choices[i][2]); });
  addEventListener('keydown', key);
}

// Keep the screen on during a run where the browser allows it (Screen Wake Lock API).
let wakeLock = null;
function keepAwake() {
  if (!navigator.wakeLock) return;
  navigator.wakeLock.request('screen').then(l => { wakeLock = l; }, () => {});
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && wakeLock && !stopped) keepAwake();
});

let stopped = false;
const blockName = () => endless ? `Block ${b + 1}` : `Block ${b + 1} of ${plan.length}`;

function startBlock() {
  if (stopped) return;
  b++; t = 0; trial = null;
  if (!planHas(b)) return finish();
  log.blocks.push({ q: plan[b].q, bg: C.colorBlocks === false ? null : blockColor(), trials: [] });
  statusLine.textContent = blockName();
  const msg = `<p>${blockName()}: a new hidden distribution.</p>`;
  if (b === 0) {
    panel(INTRO + startExtras() + msg, [['Start (Space)', 'Space', () => { beginLog(readSubject()); keepAwake(); nextTrial(); }]]);
    return wireStartExtras();
  }
  panel(msg);
  setTimeout(() => { if (stopped) return; overlay.hidden = true; nextTrial(); }, C.pauseMs);
}

function nextTrial() {
  if (stopped) return;
  const rewards = plan[b].rewards;
  if (t === rewards.length) return ask();
  trial = { probe: rewards[t] === null, reward: rewards[t], t0: Math.round(performance.now() - t0), clicks: [] };
  log.blocks[b].trials.push(trial);
  trialStart = performance.now();
  armed = false; centerT = null;
  t++;
  statusLine.textContent = `${blockName()} · Trial ${t} of ${rewards.length}`;
  mode = 'search';
  controls.hidden = false;
  render();
}

// ended: 'hit' (reward found), 'limit' (probe reached probeClicks), 'button' (Finish trial).
// After 'button' in a rewarded trial the reward is shown, as after a hit.
function endTrial(ended) {
  trial.ended = ended;
  mode = trial.probe || ended === 'limit' ? 'wait' : 'feedback';
  save();
  render();
  setTimeout(nextTrial, C.feedbackMs);
}

// Stop works from the search screen. The unfinished block has no answer, so the analysis skips it.
function stopRun() {
  if (stopped || mode !== 'search') return;
  panel('<p>Stop the run? The current block has no answer, so it is not counted.</p>', [
    ['Stop (Y)', 'KeyY', () => { stopped = true; finish(); }],
    ['Continue (N)', 'KeyN', () => { mode = 'search'; controls.hidden = false; render(); }],
  ]);
}

// End of block: "Was there a peak?", then "How many peaks?". peaks = 0 means "no peak".
function ask() {
  const shown = performance.now();
  const answer = peaks => {
    log.blocks[b].answer = { peaks, rt: Math.round(performance.now() - shown) };
    save();
    startBlock();
  };
  const counts = Array.from({ length: C.maxPeaks }, (_, i) => [`${i + 1}`, `Digit${i + 1}`, () => answer(i + 1)]);
  panel('<p>Was there a peak?</p>', [
    ['Yes (Y)', 'KeyY', () => panel('<p>How many peaks? (number key)</p>', counts)],
    ['No (N)', 'KeyN', () => answer(0)],
  ]);
}

function finish() {
  log.finished = new Date().toISOString();
  log.nBlocksAnswered = log.blocks.filter(bl => bl.answer).length;
  if (wakeLock) wakeLock.release().catch(() => {});
  wakeLock = null;
  statusLine.textContent = '';
  trial = null;
  panel(`<p>Run done.</p><p id="saveinfo">Saving...</p>
<p><button id="dl" type="button">Share data</button> <button id="again" type="button">New run</button></p>`);
  document.getElementById('dl').onclick = () => shareRuns([log]);
  document.getElementById('again').onclick = () => location.reload();
  save().then(ok => {
    document.getElementById('saveinfo').textContent = ok
      ? `Saved to experiment/data/${log.session}.json`
      : 'Saved on this device. Share it (AirDrop to the Mac or Save to Files) and put the file in experiment/data/.';
  });
}

function angleAt(e) {
  const dx = e.clientX - cx, dy = cy - e.clientY, r = Math.hypot(dx, dy);
  return r > 0.6 * R && r < 1.4 * R ? mod(Math.atan2(dy, dx)) : null;
}

// Pointer events serve mouse, touch and pen. Touch has no hover, so no arc preview before a tap.
cv.addEventListener('pointermove', e => { hover = e.pointerType === 'mouse' ? angleAt(e) : null; render(); });
cv.addEventListener('pointerleave', () => { hover = null; render(); });
cv.addEventListener('pointerdown', e => {
  e.preventDefault();
  if (mode !== 'search') return;
  if (C.centerClick && !armed && inCenter(e)) {
    armed = true;
    centerT = Math.round(performance.now() - trialStart);
    return render();
  }
  const x = angleAt(e);
  if (x === null || !ready()) return;
  const hit = !trial.probe && dist(x, trial.reward) <= delta;
  const click = { x, t: Math.round(performance.now() - trialStart), hit };
  log.input ??= e.pointerType;  // 'mouse', 'touch' or 'pen', from the first ring click
  if (C.centerClick) click.c = centerT;  // time of the center click before this click
  trial.clicks.push(click);
  armed = false;
  if (hit) return endTrial('hit');
  if (trial.probe && trial.clicks.length === C.probeClicks) return endTrial('limit');
  render();
});
document.getElementById('endTrial').onclick = e => { e.currentTarget.blur(); if (mode === 'search') endTrial('button'); };
document.getElementById('stopRun').onclick = e => { e.currentTarget.blur(); stopRun(); };
addEventListener('keydown', e => {
  if (!overlay.hidden) return;
  if (e.code === 'Enter' && mode === 'search') { e.preventDefault(); endTrial('button'); }
  if (e.code === 'Escape') { e.preventDefault(); stopRun(); }
});
addEventListener('resize', resize);

resize();
startBlock();

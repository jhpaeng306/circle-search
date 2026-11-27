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
  if (c.sigmaOverL) q.sigma = draw(c.sigmaOverL) * q.L;          // Gaussian width relative to the arc
  else if (c.sigmaDeg && !c.c) q.sigma = draw(c.sigmaDeg) * RAD;
  if (c.m) { q.m = draw(c.m); q.w = 2 * q.L / q.m; }
  if (c.c && q.w) { q.c = draw(c.c); q.sigma = q.c * q.w / TAU; }  // peaks blur c = 2 pi sigma / spacing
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

// ---------- forced-choice pairs ----------
// Share of the mass of q in the arc [c - half, c + half] (numerical integration).
function qMass(q, c, half) {
  const n = 200, N = 2000;
  let s = 0, tot = 0;
  for (let i = 0; i < n; i++) s += f(q, c - half + (i + 0.5) * 2 * half / n);
  for (let i = 0; i < N; i++) tot += f(q, q.mu - q.L + (i + 0.5) * 2 * q.L / N);
  return (s * 2 * half / n) / (tot * 2 * q.L / N);
}

// Two arcs inside the support, at offsets u from the center mu. gauss and uniform blocks: center vs a flank
// at 0.4 L, 0.6 L and 0.8 L on each side, and the two flanks at 0.6 L (control: equal mass).
// peaks blocks: distinct pairs of a peak and an adjacent valley, at most 2(m - 1).
// The pairs, their order and which arc is labeled A are random; massA and massB are the true q masses.
function makePairs(q) {
  let base, half = delta;
  if (q.type === 'peaks') {
    half = Math.min(delta, q.w / 4);   // peak and valley arcs must not overlap
    base = [];
    for (let i = 1; i < q.m; i++) {    // valley i lies between peak i and peak i + 1
      const v = -q.L + i * q.w;
      base.push(['peak-valley', v - q.w / 2, 'peak', v, 'valley'], ['peak-valley', v + q.w / 2, 'peak', v, 'valley']);
    }
  } else {
    base = [];
    for (const k of [0.4, 0.8, 0.6]) base.push(['center-flank', 0, 'center', k * q.L, 'flank'], ['center-flank', 0, 'center', -k * q.L, 'flank']);
    base.push(['flank-flank', -0.6 * q.L, 'flank', 0.6 * q.L, 'flank']);
  }
  // Each distinct pair at most once; gauss/uniform with choicePairs < 7 keep the first ones (0.4 L, 0.8 L, ...).
  const out = q.type === 'peaks' ? shuffle(base.slice()).slice(0, C.choicePairs)
    : shuffle(base.slice(0, Math.min(C.choicePairs, base.length - 1)).concat(C.choicePairs >= base.length ? [base[base.length - 1]] : []));
  return out.map(([kind, u1, r1, u2, r2]) => {
    const [uA, roleA, uB, roleB] = rand() < 0.5 ? [u1, r1, u2, r2] : [u2, r2, u1, r1];
    const xA = mod(q.mu + uA), xB = mod(q.mu + uB);
    return { kind, xA, xB, uA, uB, roleA, roleB, half, massA: qMass(q, xA, half), massB: qMass(q, xB, half) };
  });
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
  const scoreRewards = C.tokens > 0 ? Array.from({ length: C.tokenScoreRewards || 5 }, () => sample(q)) : [];
  const choices = C.choicePairs > 0 ? makePairs(q) : [];
  return { q, rewards, scoreRewards, choices };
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
  if (mode === 'tokens' || mode === 'tokenScore') return renderTokens();
  if (mode === 'choice' || mode === 'confidence') return renderChoice();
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

// ---------- tokens: the learned distribution at the end of a block ----------
// The learner places C.tokens tokens on the ring (stacking allowed). Then the next rewards (drawn from q in
// the plan) are shown and score the tokens with the log score: score = sum over rewards of
// log2(fhat(R) * 2 pi), fhat = tokens smoothed by a normal kernel of width tokenKernelDeg, mixed with 5%
// uniform. 0 = as good as random; the best strategy is tokens in proportion to the belief (a proper score).
let tok = null, flashes = [];
const tokenControls = document.getElementById('tokenControls');
const tkDone = document.getElementById('tkDone');
const TOKEN_EPS = 0.05;

function tokenDensity(x, r) {
  const s = (C.tokenKernelDeg || 5) * RAD;
  const k = x.reduce((a, xi) => a + Math.exp(-(off(r, xi) ** 2) / (2 * s * s)), 0) / (s * Math.sqrt(TAU));
  return (1 - TOKEN_EPS) * k / Math.max(1, x.length) + TOKEN_EPS / TAU;
}

function tokenTask() {
  trial = null; hover = null; flashes = [];
  tok = { start: performance.now(), x: [], t: [], actions: [] };
  mode = 'tokens';
  controls.hidden = true;
  tokenControls.hidden = false;
  document.getElementById('tkUndo').hidden = document.getElementById('tkClear').hidden = false;
  statusLine.textContent = `${blockName()} · Place tokens where the next rewards will be`;
  render();
}

function tokenAction(a, x) {
  const now = performance.now(), t = Math.round(now - tok.start);
  if (a === 'add') {
    if (tok.x.length >= C.tokens) return;
    tok.x.push(x); tok.t.push(t);
    flashes.push({ x, t: now, add: true });
  } else if (a === 'undo') {
    if (!tok.x.length) return;
    flashes.push({ x: tok.x.pop(), t: now, add: false });
    tok.t.pop();
  } else if (a === 'clear') { tok.x = []; tok.t = []; }
  tok.actions.push(a === 'add' ? { a, x, t } : { a, t });
  render();
}

// Done: the tokens are scored now but the score, the tokens and the scoring rewards are shown only
// after the questions (reveal), so that they do not cue the answers.
function tokenDone() {
  if (mode === 'tokenScore') {
    tokenControls.hidden = true;
    clickLine.textContent = '';
    return startBlock();
  }
  if (mode !== 'tokens' || tok.x.length < C.tokens) return;
  const R = plan[b].scoreRewards;
  tok.rt = Math.round(performance.now() - tok.start);
  tok.score = R.reduce((a, r) => a + Math.log2(tokenDensity(tok.x, r) * TAU), 0);
  log.blocks[b].tokens = { x: tok.x, t: tok.t, actions: tok.actions, rt: tok.rt, score: tok.score, shown: !!C.tokenShow,
                           scoreRewards: R, kernelDeg: C.tokenKernelDeg || 5, eps: TOKEN_EPS };
  save();
  tokenControls.hidden = true;
  clickLine.textContent = '';
  C.choicePairs > 0 ? choiceTask() : ask();
}

function reveal() {
  mode = 'tokenScore';
  tokenControls.hidden = false;
  document.getElementById('tkUndo').hidden = document.getElementById('tkClear').hidden = true;
  statusLine.textContent = `${blockName()} · Your tokens, and the next ${plan[b].scoreRewards.length} rewards (orange)`;
  render();
}

function renderTokens() {
  // Tokens stack outward from the ring: a token within 2.5 deg of an earlier one sits one step further out.
  const rd = Math.max(3, 0.22 * band), step = 2.3 * rd, r0 = R + band / 2 + rd;
  const at = (x, r, color) => {
    ctx.beginPath();
    ctx.fillStyle = color;
    ctx.arc(cx + r * Math.cos(x), cy - r * Math.sin(x), rd, 0, TAU);
    ctx.fill();
  };
  if (C.tokenShow || mode === 'tokenScore')
    tok.x.forEach((x, i) => at(x, r0 + tok.x.slice(0, i).filter(y => dist(x, y) < 2.5 * RAD).length * step, 'rgba(55, 60, 80, 0.85)'));
  else {   // hidden tokens: each tap only flashes
    const now = performance.now(), ms = C.tokenFlashMs || 500;
    flashes = flashes.filter(fl => now - fl.t < ms);
    for (const fl of flashes) at(fl.x, r0, `rgba(${fl.add ? '55, 60, 80' : '200, 70, 50'}, ${0.85 * (1 - (now - fl.t) / ms)})`);
    cancelAnimationFrame(frame);
    if (flashes.length) frame = requestAnimationFrame(render);
  }
  if (mode === 'tokens' && hover !== null) at(hover, r0, 'rgba(55, 60, 80, 0.3)');
  if (mode === 'tokenScore') for (const r of plan[b].scoreRewards) dot(r, '#e0662a', 0.4 * band);
  const left = C.tokens - tok.x.length;
  clickLine.textContent = mode === 'tokens' ? `Tokens left: ${left}` : `Score: ${tok.score >= 0 ? '+' : ''}${tok.score.toFixed(1)}`;
  tkDone.disabled = mode === 'tokens' && left > 0;
  tkDone.textContent = mode === 'tokens' ? 'Done (Enter)' : 'Continue (Enter)';
}

// ---------- forced choices: "which arc is more likely to hold the next reward?", then confidence ----------
let ch = null;
const promptLine = document.getElementById('prompt'), confControls = document.getElementById('confControls');

function choiceTask() {
  trial = null; hover = null;
  ch = { i: 0, out: [], taps: [] };
  statusLine.textContent = `${blockName()} · Questions`;
  nextChoice();
}

function nextChoice() {
  const pairs = plan[b].choices;
  if (ch.i === pairs.length) {
    log.blocks[b].choices = ch.out;
    log.blocks[b].choiceTaps = ch.taps;
    save();
    promptLine.textContent = clickLine.textContent = '';
    return ask();
  }
  ch.cur = { ...pairs[ch.i], shown: performance.now() };
  ch.picked = null;
  mode = 'choice';
  promptLine.textContent = 'Which arc is more likely to hold the next reward?';
  clickLine.textContent = `${ch.i + 1} of ${pairs.length}`;
  confControls.hidden = true;
  render();
}

function choose(which) {
  if (mode !== 'choice') return;
  ch.picked = which;
  ch.tPick = performance.now();
  mode = 'confidence';
  promptLine.textContent = 'How sure are you?';
  confControls.hidden = false;
  render();
}

function confide(level) {
  if (mode !== 'confidence') return;
  const { shown, ...p } = ch.cur, now = performance.now();
  ch.out.push({ ...p, pick: ch.picked, conf: level, rt: Math.round(ch.tPick - shown), rtConf: Math.round(now - ch.tPick) });
  confControls.hidden = true;
  ch.i++;
  nextChoice();
}

function renderChoice() {
  const p = ch.cur;
  ctx.font = `${Math.round(Math.max(16, 1.3 * band))}px system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (const [x, name] of [[p.xA, 'A'], [p.xB, 'B']]) {
    arc(x, ch.picked === name ? 'rgba(35, 40, 65, 0.95)' : 'rgba(70, 80, 110, 0.55)', p.half);
    ctx.fillStyle = ch.picked && ch.picked !== name ? '#888' : '#222';
    const r = R + 2.2 * band;
    ctx.fillText(name, cx + r * Math.cos(x), cy - r * Math.sin(x));
  }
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
${C.tokens > 0 ? `<p>At the end of each block, place ${C.tokens} tokens on the ring where you expect the next rewards.
Put more tokens where rewards are more likely: you score well when the next ${C.tokenScoreRewards || 5} rewards land on
many tokens, and lose many points when they land where you put none. The best score comes from placing tokens in
proportion to how likely each spot is.${C.tokenShow ? '' : ' Placed tokens are hidden; the counter shows how many are left.'}</p>` : ''}
${C.choicePairs > 0 ? `<p>Then two arcs are marked, up to ${C.choicePairs} times: tap the one more likely to hold the next reward
(or press A or B), and say how sure you are. If you do not know, guess.</p>` : ''}
<p>Last, say whether the rewards were bunched up anywhere inside the region where they appeared, and how many bunches.
${C.tokens > 0 ? 'Then you see your tokens, the next rewards, and your score. ' : ''}Then the next block starts by itself. ${endless ? 'Blocks continue until you press <b>Stop run</b> (Esc).' : ''}</p>`;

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
  tokenControls.hidden = true;
  confControls.hidden = true;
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
  if (t === rewards.length) return C.tokens > 0 ? tokenTask() : ask();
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
  if (stopped || (mode !== 'search' && mode !== 'tokens')) return;
  const back = mode;
  panel('<p>Stop the run? The current block has no answer, so it is not counted.</p>', [
    ['Stop (Y)', 'KeyY', () => { stopped = true; finish(); }],
    ['Continue (N)', 'KeyN', () => { mode = back; (back === 'tokens' ? tokenControls : controls).hidden = false; render(); }],
  ]);
}

// End of block: "Inside the region where the rewards appeared, were they bunched up anywhere?"
// rating: 1 = no, 2 = maybe, 3 = yes; then "How many?" after maybe or yes. peaks = 0 means "no".
function ask() {
  const shown = performance.now();
  const answer = (rating, peaks) => {
    log.blocks[b].answer = { peaks, rating, rt: Math.round(performance.now() - shown) };
    save();
    log.blocks[b].tokens ? reveal() : startBlock();
  };
  const count = rating => panel('<p>How many bunches? (number key)</p>',
    Array.from({ length: C.maxPeaks }, (_, i) => [`${i + 1}`, `Digit${i + 1}`, () => answer(rating, i + 1)]));
  panel('<p>Inside the region where the rewards appeared, were they bunched up anywhere?</p>', [
    ['No (N)', 'KeyN', () => answer(1, 0)],
    ['Maybe (M)', 'KeyM', () => count(2)],
    ['Yes (Y)', 'KeyY', () => count(3)],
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
// Every tap in a trial is logged. Accepted ring taps go to trial.clicks (as before, plus rr).
// All other taps go to trial.taps with the reason they did not count:
// 'center' (accepted center tap), 'early' (ring tap before the center tap), 'off' (neither ring nor center),
// 'center-again' (center tap when the ring was already ready).
// rr = distance from the screen center / ring radius (1 = on the ring), so touch accuracy can be checked.
cv.addEventListener('pointerdown', e => {
  e.preventDefault();
  if (mode === 'tokens') {   // a tap on or just outside the ring (where the stacks grow) adds a token
    const r = Math.hypot(e.clientX - cx, e.clientY - cy);
    if (r > 0.6 * R && r < 1.9 * R) tokenAction('add', mod(Math.atan2(cy - e.clientY, e.clientX - cx)));
    return;
  }
  if (mode === 'choice') {   // tap on (or near) arc A or arc B
    const r = Math.hypot(e.clientX - cx, e.clientY - cy), x = mod(Math.atan2(cy - e.clientY, e.clientX - cx));
    const p = ch.cur, tol = p.half + 4 * RAD;
    ch.taps.push({ x, rr: Math.round(1000 * r / R) / 1000, t: Math.round(performance.now() - p.shown), i: ch.i });
    if (r > 0.6 * R && r < 2.2 * R) {
      if (dist(x, p.xA) <= tol) choose('A');
      else if (dist(x, p.xB) <= tol) choose('B');
    }
    return;
  }
  if (mode !== 'search') return;
  const now = Math.round(performance.now() - trialStart);
  const rr = Math.round(1000 * Math.hypot(e.clientX - cx, e.clientY - cy) / R) / 1000;
  const x = angleAt(e);
  const other = why => (trial.taps ??= []).push({ x: mod(Math.atan2(cy - e.clientY, e.clientX - cx)), rr, t: now, why });
  if (C.centerClick && inCenter(e)) {
    other(armed ? 'center-again' : 'center');
    if (!armed) { armed = true; centerT = now; }
    return render();
  }
  if (x === null) return other('off');
  if (!ready()) return other('early');
  const hit = !trial.probe && dist(x, trial.reward) <= delta;
  const click = { x, t: now, hit, rr };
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
document.getElementById('tkUndo').onclick = e => { e.currentTarget.blur(); if (mode === 'tokens') tokenAction('undo'); };
document.getElementById('tkClear').onclick = e => { e.currentTarget.blur(); if (mode === 'tokens') tokenAction('clear'); };
tkDone.onclick = e => { e.currentTarget.blur(); tokenDone(); };
for (const n of [1, 2, 3]) document.getElementById('conf' + n).onclick = e => { e.currentTarget.blur(); confide(n); };
addEventListener('keydown', e => {
  if (!overlay.hidden) return;
  if (e.code === 'Enter' && mode === 'search') { e.preventDefault(); endTrial('button'); }
  if (e.code === 'Enter' && (mode === 'tokens' || mode === 'tokenScore')) { e.preventDefault(); tokenDone(); }
  if (e.code === 'Backspace' && mode === 'tokens') { e.preventDefault(); tokenAction('undo'); }
  if (mode === 'choice' && (e.code === 'KeyA' || e.code === 'KeyB')) { e.preventDefault(); choose(e.code.slice(3)); }
  if (mode === 'confidence' && ['Digit1', 'Digit2', 'Digit3'].includes(e.code)) { e.preventDefault(); confide(+e.code.slice(5)); }
  if (e.code === 'Escape') { e.preventDefault(); stopRun(); }
});
addEventListener('resize', resize);

resize();
startBlock();

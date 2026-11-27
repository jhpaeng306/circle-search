// All experiment parameters. Angles in degrees.
// A parameter is a number (fixed), an array (one value drawn at random),
// or a range {min, max} drawn uniformly; add log: true for log-uniform, int: true for integers.
const CONFIG = {
  subject: 'jhpaeng',
  seed: null,            // null: seed from the clock. The seed is logged and reproduces all q and rewards.
  nBlocks: 0,            // 0 = endless (stop with the Stop button or Esc); one hidden q per block; types are balanced in shuffled rounds
  trials: 20,            // rewarded trials per block (k)
  probeClicks: 20,       // unannounced no-reward trial at the end of each block, stopped after this many clicks; 0 = off
  showMisses: false,     // true: missed clicks stay shaded on the ring until the trial ends
  missFadeMs: 1000,      // with showMisses false: a missed click is shaded, then fades out over this time; 0 = no shading
  colorBlocks: true,     // a new random pastel background for each block (consecutive hues differ by at least 90 deg)
  deltaDeg: 20 / 3,      // a click at x tests the arc d(r, x) <= delta
  coreDeg: 5,            // drawn arc: solid out to coreDeg, then a smooth fade out to deltaDeg
  centerClick: true,     // a click on the center disk is needed before each ring click (also the first of a trial)
  centerScale: 1,        // center disk radius = centerScale * delta * ring radius, so its diameter = the search arc length
  feedbackMs: 700,       // time the found reward stays visible
  pauseMs: 1500,         // "new hidden distribution" message before the next block starts by itself
  maxPeaks: 8,           // largest answer to "How many peaks?" (at most 9: number keys)
  showPastRewards: false,

  // Type names are fixed. Delete a type to leave it out. L is the half-width of the support arc.
  types: {
    gauss:   { LDeg: { min: 60, max: 180 }, sigmaDeg: { min: 5, max: 300, log: true } },
    peaks:   { LDeg: { min: 60, max: 180 }, sigmaDeg: { min: 3, max: 20, log: true }, m: { min: 2, max: 5, int: true } },
    uniform: { LDeg: { min: 60, max: 180 } },
  },
};

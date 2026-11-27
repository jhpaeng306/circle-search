// All experiment parameters. Angles in degrees.
// A parameter is a number (fixed), an array (one value drawn at random),
// or a range {min, max} drawn uniformly; add log: true for log-uniform, int: true for integers.
const CONFIG = {
  subject: 'jhpaeng',
  seed: null,            // null: seed from the clock. The seed is logged and reproduces all q and rewards.
  nBlocks: 12,           // blocks per sitting (4 of each type, shuffled); 0 = endless (stop with Stop run or Esc)
  trials: 20,            // rewarded trials per block (k)
  probeClicks: 0,        // unannounced no-reward search trial at the end of each block, stopped after this many clicks; 0 = off
  tokens: 36,            // end of block: place this many tokens where the next rewards will be (learned distribution); 0 = off
  tokenScoreRewards: 5,  // that many next rewards, drawn from q, are shown after Done and score the tokens
  tokenKernelDeg: 5,     // score = log2(token density at each reward / random), density = tokens smoothed with this width
  tokenShow: false,      // false: a placed token only flashes (tokenFlashMs), so the tokens do not cue the questions
  tokenFlashMs: 500,
  choicePairs: 7,        // forced choices per block: "which arc is more likely to hold the next reward?" + confidence; 0 = off
                         // gauss/uniform: center vs a flank at +-0.4L, +-0.6L, +-0.8L (6) and -0.6L vs +0.6L (control);
                         // peaks: distinct peak vs adjacent-valley pairs, at most 2(m - 1) (m = 2: 2, m = 3: 4, m = 4: 6)
  showMisses: true,      // true: missed clicks stay shaded on the ring until the trial ends
  missFadeMs: 1000,      // with showMisses false: a missed click is shaded, then fades out over this time; 0 = no shading
  colorBlocks: true,     // a new random pastel background for each block (consecutive hues differ by at least 90 deg)
  deltaDeg: 10,          // a click at x tests the arc d(r, x) <= delta
  coreDeg: 7.5,          // drawn arc: solid out to coreDeg, then a smooth fade out to deltaDeg
  centerClick: true,     // a click on the center disk is needed before each ring click (also the first of a trial)
  centerScale: 1,        // center disk radius = centerScale * delta * ring radius, so its diameter = the search arc length
  feedbackMs: 700,       // time the found reward stays visible
  pauseMs: 1500,         // "new hidden distribution" message before the next block starts by itself
  maxPeaks: 8,           // largest answer to "How many peaks?" (at most 9: number keys)
  showPastRewards: false,

  // Type names are fixed. Delete a type to leave it out. L is the half-width of the support arc.
  // Gaussian width: sigmaOverL (sigma relative to L; or sigmaDeg in degrees). Peaks blur: c = 2 pi sigma / spacing,
  // spacing w = 2L/m (or sigmaDeg in degrees). Ideal observer with 20 rewards: 50% detection at sigma/L 0.60,
  // 50% resolution at c 1.64.
  types: {
    gauss:   { LDeg: { min: 60, max: 180 }, sigmaOverL: { min: 0.2, max: 1.2, log: true } },
    peaks:   { LDeg: { min: 60, max: 180 }, c: { min: 0.5, max: 3 }, m: { min: 2, max: 5, int: true } },
    uniform: { LDeg: { min: 60, max: 180 } },
  },
};

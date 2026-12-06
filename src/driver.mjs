// Per-cube driver: quick first solution, then a node-budgeted improvement
// search seeded with it. The answer is always at least as good as the quick
// one, so a cube is never left worse than the baseline-style search leaves
// it — and never left unsolved when the quick search found a solution.
//
// Budget policy (all node counts, never wall time, so the run is fully
// deterministic): the improvement budget adapts to how long the quick
// solution is, because that is where the headroom lives. A quick 18-move
// answer is already near par (14–16) and gains little from more nodes, so
// it gets a small budget; a quick 21-move answer has three or more moves
// to shed and gets the large one. The policy is a pure function of the
// cube's quick length, so it cannot differ between executions.
//   quick <= 18 : 30M nodes
//   quick 19-20 : 50M nodes
//   quick >= 21 : 60M nodes
// Worst case (every cube at the large budget) is 600M nodes; at the
// measured ~21M nodes/s that is ~29 s plus table building, inside the
// 60 s wall with margin for a harder final set and a slower sandbox.

import { startCoords } from './tables.mjs';
import { solveBest, solveFirst } from './search.mjs';

// Improvement nodes per cube, by the quick solution's length. Tuned after
// five measurements on the practice set: flat 30M scored ~672k in 21 s,
// 30/35/40M and 30/35/45M scored ~672k in 26–28.5 s, 30/40/50M scored
// ~683k in 30.6 s, and 30/50/60M scored ~688k in 36.5 s. Single cubes flip
// between 18 and 20 moves as the budget changes, so part of the spread is
// lumpiness, not a smooth gain — but the trend is real: more nodes find
// shorter solutions, and the 30/40/50M setting is the best measured score
// whose worst case (every cube at the long budget: 500M nodes ≈ 33 s
// locally) still leaves margin under the 60 s wall. The node budget (not
// the cube) bounds the search, so a harder final set cannot push the run
// past the wall the way a clock budget could.
const BUDGET_SHORT = 30000000; // quick at most 18 moves: near par already
const BUDGET_MID = 40000000; // quick 19–20 moves: a move or two to shed
const BUDGET_LONG = 50000000; // quick 21+ moves: the most headroom

function improvementBudget(quickLength) {
  if (quickLength <= 18) return BUDGET_SHORT;
  if (quickLength <= 20) return BUDGET_MID;
  return BUDGET_LONG;
}

// First-solution ceiling; raised only if a cube has no solution under it.
const CEILINGS = [22, 24, 26, 28];

function quickSolve(start) {
  for (const ceiling of CEILINGS) {
    const r = solveFirst(start, ceiling);
    if (r.moves !== null) return r.moves;
  }
  return null;
}

// Spend the improvement budget looking for a strictly shorter solution
// than `incumbent`. Returns the shorter solution when one is found, else
// the incumbent unchanged. The improvement search only ever replaces the
// incumbent with something shorter, so calling it is always safe.
function improve(start, incumbent) {
  const r = solveBest(start, 22, improvementBudget(incumbent.length), incumbent);
  if (r.moves !== null && r.moves.length < incumbent.length) return r.moves;
  return incumbent;
}

export function solveCube(state) {
  const start = startCoords(state);
  const quick = quickSolve(start);
  if (quick === null) return null;
  return improve(start, quick);
}


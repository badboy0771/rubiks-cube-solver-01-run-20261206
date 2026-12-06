// Two-phase IDA* search, written from scratch for this entry.
//
// Phase 1 walks (flip, twist, slice) to the subgroup H = <U, D, R2, F2, L2,
// B2> (all twists/flips fixed, slice edges home). Phase 2 walks (edge6,
// corner6, slicePerm, parity) from there to solved, using only H's moves.
// Both phases are depth-first with the pruning-table distance as the
// admissible heuristic, so a branch is cut as soon as it cannot fit the
// moves left.
//
// Phase 1's heuristic is the max of three bounds: (slice, flip),
// (slice, twist) and (flip, twist). The third bound is what this run adds
// over the earlier one: it sees orientation distance even when the slice is
// already home, which is exactly where the two slice tables answer near
// zero and the search used to wander. Every bound is admissible, so the
// max stays admissible and the search stays exact — it only explores less.
//
// The search counts nodes, never the clock: the same node budget always
// produces the same answer, so two runs write byte-identical outputs.
// `solveFirst` stops at the first solution up to maxLength (the quick,
// baseline-style answer). `solveBest` keeps going for shorter solutions
// until the node budget is spent, seeded with an incumbent solution so it
// only looks for strictly shorter ones.

import { T, MERGE_N, NEXT_PHASE1, NEXT_PHASE2, isPhase2Move, parityAfter } from './tables.mjs';
import { N_SLICE, N_FLIP } from './coords.mjs';

const ALL_FACES = 6; // "last face" value meaning "no previous move"

// Table references, hoisted into locals once per search so the hot loops
// never chase properties through the tables object. Bound in resetSearch,
// after initTables() has filled T. Move tables and pruning tables are
// different objects with similar names — keep them strictly apart:
//   *M  = move tables (indexed coordinate * 18 + move)
//   P*  = pruning tables (indexed by the combined coordinate)
let FLIPM;
let TWISTM;
let SLICE;
let EDGE6;
let CORNER6;
let SLICEBOX;
let PFLIP;
let PTWIST;
let PFLIPTWIST;
let PEDGE;
let PCORNER;

// Phase-1 bound: the max of the three orientation/slice bounds — the two
// slice tables plus the (flip, twist) table this run adds. Phase-2 bound:
// the same idea from the edge and corner sides.
function h1(flip, twist, slice) {
  const a = PFLIP[N_SLICE * flip + slice];
  const b = PTWIST[N_SLICE * twist + slice];
  const c = PFLIPTWIST[N_FLIP * twist + flip];
  let d = a > b ? a : b;
  return c > d ? c : d;
}
function h2(edge6, corner6, slicePerm, parity) {
  const a = PEDGE[(24 * edge6 + slicePerm) * 2 + parity];
  const b = PCORNER[(24 * corner6 + slicePerm) * 2 + parity];
  return a > b ? a : b;
}

// Shared per-search state, kept in module scope so the recursive functions
// stay monomorphic and fast.
let path;
let best;
let bestLen;
let spent;
let budget;
let stopSearch;
let firstMode;

function resetSearch(maxLength, nodeBudget, incumbent, first) {
  FLIPM = T.flip;
  TWISTM = T.twist;
  SLICE = T.slice;
  EDGE6 = T.edge6;
  CORNER6 = T.corner6;
  SLICEBOX = T.sliceBox;
  PFLIP = T.sliceFlip;
  PTWIST = T.sliceTwist;
  PFLIPTWIST = T.flipTwist;
  PEDGE = T.sliceEdgeParity;
  PCORNER = T.sliceCornerParity;
  path = new Int8Array(64);
  best = incumbent ? incumbent.slice() : null;
  bestLen = incumbent ? incumbent.length : maxLength + 1;
  spent = 0;
  budget = nodeBudget;
  stopSearch = false;
  firstMode = first;
}

// Phase 2: exact-depth DFS from `depth`, `togo` moves left.
function phase2(depth, togo, edge6, corner6, slicePerm, parity, lastFace) {
  if (++spent > budget) {
    stopSearch = true;
    return false;
  }
  if (togo === 0) return h2(edge6, corner6, slicePerm, parity) === 0;
  if (h2(edge6, corner6, slicePerm, parity) > togo) return false;
  const next = NEXT_PHASE2[lastFace];
  for (let k = 0; k < next.length; k++) {
    const m = next[k];
    path[depth] = m;
    if (
      phase2(
        depth + 1,
        togo - 1,
        EDGE6[edge6 * 18 + m],
        CORNER6[corner6 * 18 + m],
        SLICEBOX[slicePerm * 18 + m],
        parityAfter(parity, m),
        (m / 3) | 0,
      )
    ) {
      return true;
    }
    if (stopSearch) return false;
  }
  return false;
}

// Replay the phase-1 prefix in `path[0..d1)` through the phase-2 move
// tables, giving the coordinates phase 2 starts from. The two edge halves
// (edge3a, edge3b) are tracked separately through phase 1 because the full
// edge6 coordinate is only defined inside the subgroup; they merge into one
// edge6 here, or -1 when the halves claim the same position (which cannot
// happen for a genuine subgroup state, but the merge says so explicitly).
function replayPrefix(d1, start) {
  let corner6 = start.corner6;
  let sliceBox = start.sliceBox;
  let parity = start.parity;
  let edge3a = start.edge3a;
  let edge3b = start.edge3b;
  for (let i = 0; i < d1; i++) {
    const m = path[i];
    corner6 = CORNER6[corner6 * 18 + m];
    sliceBox = SLICEBOX[sliceBox * 18 + m];
    parity = parityAfter(parity, m);
    edge3a = T.edge3a[edge3a * 18 + m];
    edge3b = T.edge3b[edge3b * 18 + m];
  }
  const edge6 = T.merge[edge3a * MERGE_N + edge3b];
  return { edge6, corner6, sliceBox, parity };
}

// Try phase 2 after a phase-1 prefix of length d1. The phase-2 depths are
// tried from the heuristic minimum upward, and only while the total stays
// under the incumbent's length — a phase-2 solution at a depth that cannot
// beat the incumbent is never even attempted.
function startPhase2(d1, start) {
  const { edge6, corner6, sliceBox, parity } = replayPrefix(d1, start);
  if (edge6 < 0) return;
  const lastFace = d1 === 0 ? ALL_FACES : (path[d1 - 1] / 3) | 0;
  const slicePerm = sliceBox % 24;
  const d2min = h2(edge6, corner6, slicePerm, parity);
  for (let d2 = d2min; d1 + d2 < bestLen; d2++) {
    if (phase2(d1, d2, edge6, corner6, slicePerm, parity, lastFace)) {
      best = Array.from(path.subarray(0, d1 + d2));
      bestLen = d1 + d2;
      return;
    }
    if (stopSearch) return;
  }
}

// Phase 1: exact-depth DFS from `depth`, `togo` moves left.
function phase1(depth, togo, flip, twist, slice, lastFace, start) {
  if (++spent > budget) {
    stopSearch = true;
    return;
  }
  if (togo === 0) {
    // At a subgroup state: try phase 2, unless the last phase-1 move is
    // itself a phase-2 move — then the same combined solution is already
    // reachable from the shorter prefix, so skip the duplicate.
    if (
      h1(flip, twist, slice) === 0 &&
      (depth === 0 || !isPhase2Move(path[depth - 1]))
    ) {
      startPhase2(depth, start);
      // In first-solution mode the search ends the moment one is found.
      if (firstMode && best !== null) {
        stopSearch = true;
        return;
      }
    }
    return;
  }
  if (h1(flip, twist, slice) > togo) return;
  const next = NEXT_PHASE1[lastFace];
  for (let k = 0; k < next.length; k++) {
    const m = next[k];
    path[depth] = m;
    phase1(
      depth + 1,
      togo - 1,
      FLIPM[flip * 18 + m],
      TWISTM[twist * 18 + m],
      SLICE[slice * 18 + m],
      (m / 3) | 0,
      start,
    );
    if (stopSearch) return;
  }
}

// First solution up to maxLength moves (stops as soon as one is found).
export function solveFirst(start, maxLength) {
  resetSearch(maxLength, Infinity, null, true);
  for (let d1 = 0; d1 < bestLen && !stopSearch; d1++) {
    phase1(0, d1, start.flip, start.twist, start.slice, ALL_FACES, start);
    if (best !== null) break;
  }
  return { moves: best, nodes: spent };
}

// Shortest solution found within `nodeBudget` nodes, seeded with an
// incumbent (only strictly shorter solutions replace it).
export function solveBest(start, maxLength, nodeBudget, incumbent) {
  resetSearch(maxLength, nodeBudget, incumbent, false);
  for (let d1 = 0; d1 < bestLen && !stopSearch; d1++) {
    phase1(0, d1, start.flip, start.twist, start.slice, ALL_FACES, start);
  }
  return { moves: best, nodes: Math.min(spent, nodeBudget) };
}


// Move tables and pruning tables, built once at run start (deterministic).
//
// Every move table is built the same way: for each coordinate value, decode it
// into a cubie state, apply each of the 18 moves, encode the result. The
// tables are small enough to build from scratch each run (no stored tables,
// so the repository stays far under the 1 MiB cap).
//
// Pruning tables are breadth-first distances from the solved coordinate,
// built with an explicit queue (each state is expanded once). Two phase-1
// tables bound the distance to the phase-2 subgroup from the twist/flip
// side; two phase-2 tables bound the distance to solved from the
// corner/edge side. The search takes the max of the two bounds on each side.

import { MOVES, applyMove, cornerParity, solvedState } from './cubeState.mjs';
import {
  N_TWIST, N_FLIP, N_SLICE_BOX, N_SLICE, N_CORNER6, N_EDGE6, N_EDGE3,
  twistOf, twistToState, flipOf, flipToState,
  sliceBoxOf, sliceBoxToState, corner6Of, corner6ToState,
  edge6Of, edge6ToState, edge3aOf, edge3aToState, edge3bOf, edge3bToState,
} from './coords.mjs';

// Phase-2 moves: U, U2, U', R2, F2, D, D2, D', L2, B2 (move numbers).
export const PHASE2_MOVES = [0, 1, 2, 4, 7, 9, 10, 11, 13, 16];
const IN_PHASE2 = new Uint8Array(18);
for (const m of PHASE2_MOVES) IN_PHASE2[m] = 1;
export function isPhase2Move(m) { return IN_PHASE2[m] === 1; }

// Moves allowed after a move of face `last` (6 = start): no face twice in a
// row, and opposite faces only in the order U D, R L, F B (so U D and D U are
// not both tried). `moves` is the candidate list (all 18, or phase-2's 10).
function allowedAfter(moves, last) {
  const out = [];
  for (const m of moves) {
    const face = (m / 3) | 0;
    if (last === 6 || (face !== last && face !== last - 3)) out.push(m);
  }
  return Int8Array.from(out);
}
const ALL_MOVES = Array.from({ length: 18 }, (_, m) => m);
export const NEXT_PHASE1 = Array.from({ length: 7 }, (_, last) => allowedAfter(ALL_MOVES, last));
export const NEXT_PHASE2 = Array.from({ length: 7 }, (_, last) => allowedAfter(PHASE2_MOVES, last));

// A quarter turn flips corner parity, a half turn keeps it, a counter-quarter
// turn flips it again. So parity after move m is parity ^ (m % 3 === 1 ? 0 : 1).
export function parityAfter(parity, m) {
  return parity ^ (m % 3 === 1 ? 0 : 1);
}

// Build one move table: table[v * 18 + m] = encode(apply(move m, decode(v))).
// `toState` decodes a coordinate into a state, `of` encodes a state back.
// `applyCorners`/`applyEdges` pick which half of the move to apply: twist and
// corner6 only need corners, flip and the edge coordinates only edges —
// applying the other half would be wasted work, and the untouched half stays
// solved so the encode reads the same value either way.
function buildMoveTable(size, toState, of, useCorners) {
  const table = new Int32Array(size * 18);
  const st = solvedState();
  for (let v = 0; v < size; v++) {
    toState(v, st);
    // Reset the half this coordinate does not use to solved, so the encode
    // only sees this coordinate's data.
    if (useCorners) { st.ep = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]; st.eo = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]; }
    else { st.cp = [0, 1, 2, 3, 4, 5, 6, 7]; st.co = [0, 0, 0, 0, 0, 0, 0, 0]; }
    for (let f = 0; f < 6; f++) {
      for (let p = 0; p < 3; p++) {
        applyMove(st, f * 3); // one more quarter turn of this face
        table[v * 18 + f * 3 + p] = of(st);
      }
      applyMove(st, f * 3); // the fourth quarter turn brings the face home
    }
  }
  return table;
}

// Breadth-first distances from 0: `next(state, m)` gives the neighbour.
// Queue BFS: each state is expanded once, so this is linear in the table.
function buildPruningTable(size, moves, next) {
  const dist = new Uint8Array(size).fill(255);
  const queue = new Int32Array(size);
  dist[0] = 0;
  queue[0] = 0;
  let head = 0;
  let tail = 1;
  while (head < tail) {
    const s = queue[head++];
    const d = dist[s] + 1;
    for (let k = 0; k < moves.length; k++) {
      const t = next(s, moves[k]);
      if (dist[t] === 255) {
        dist[t] = d;
        queue[tail++] = t;
      }
    }
  }
  return dist;
}

export const T = {};

// Edge-3 halves inside the subgroup are < 336 (C(8,3) * 6): the merge
// table's row width.
export const MERGE_N = 336;

export function initTables() {
  if (T.ready) return T;

  // Move tables.
  T.twist = buildMoveTable(N_TWIST, twistToState, twistOf, true);
  T.flip = buildMoveTable(N_FLIP, flipToState, flipOf, false);
  T.sliceBox = buildMoveTable(N_SLICE_BOX, sliceBoxToState, sliceBoxOf, false);
  T.corner6 = buildMoveTable(N_CORNER6, corner6ToState, corner6Of, true);
  T.edge6 = buildMoveTable(N_EDGE6, edge6ToState, edge6Of, false);
  T.edge3a = buildMoveTable(N_EDGE3, edge3aToState, edge3aOf, false);
  T.edge3b = buildMoveTable(N_EDGE3, edge3bToState, edge3bOf, false);

  // The slice-only move table (495 x 18): the new slice combination after a
  // move, from a representative slice box with permutation 0.
  T.slice = new Int32Array(N_SLICE * 18);
  for (let s = 0; s < N_SLICE; s++) {
    for (let m = 0; m < 18; m++) T.slice[s * 18 + m] = (T.sliceBox[(s * 24) * 18 + m] / 24) | 0;
  }

  // Merge edge3a x edge3b into edge6. Inside the subgroup both halves live
  // in positions 0..7, so each half is < 336 (C(8,3) * 6) and the merged
  // value is always < 20160. The table is built only over that range. The
  // merged edge array is assembled from scratch (tracked edges placed,
  // the rest filled in order): the decodes' filler values must never leak
  // into it. The halves collide when both claim one position: -1.
  T.merge = new Int32Array(336 * 336);
  const a = solvedState();
  const b = solvedState();
  const mergedEp = new Array(12);
  for (let x = 0; x < 336; x++) {
    for (let y = 0; y < 336; y++) {
      edge3aToState(x, a);
      edge3bToState(y, b);
      for (let i = 0; i < 12; i++) mergedEp[i] = -1;
      for (let i = 0; i < 12; i++) if (a.ep[i] <= 2) mergedEp[i] = a.ep[i];
      let bad = false;
      for (let i = 0; i < 12; i++) {
        if (b.ep[i] >= 3 && b.ep[i] <= 5) {
          if (mergedEp[i] !== -1) { bad = true; break; }
          mergedEp[i] = b.ep[i];
        }
      }
      if (bad) {
        T.merge[x * 336 + y] = -1;
        continue;
      }
      let next = 6;
      for (let i = 0; i < 12; i++) if (mergedEp[i] === -1) mergedEp[i] = next++;
      b.ep = mergedEp.slice();
      T.merge[x * 336 + y] = edge6Of(b);
    }
  }

  // Phase-1 pruning: three tables, all 18 moves. Two of them pair the slice
  // coordinate with one orientation coordinate each; the third pairs the two
  // orientation coordinates with each other and ignores the slice entirely.
  // Every table on its own is an admissible bound on the phase-1 distance
  // (it drops one coordinate), so the max of the three is admissible too —
  // and strictly stronger than the two slice tables alone. The gain shows
  // exactly where the slice tables go blind: a state whose slice edges are
  // already nearly home scores near zero from (slice, twist) and
  // (slice, flip), while the (flip, twist) table still sees how far the
  // orientations are from solved together and prunes the branch.
  //
  // The (flip, twist) table is the big one: 2048 * 2187 = 4,478,976 states.
  // Its breadth-first build costs one pass per run, shared by all ten cubes,
  // and pays for itself in pruned phase-1 nodes on every cube. Index layout
  // is twist-major: i = twist * N_FLIP + flip, so the neighbour of a state
  // is twist' * N_FLIP + flip' with twist' and flip' read from the move
  // tables. The slice tables keep the opposite layout (slice-minor) from
  // the earlier build; both are spelled out at their call sites.
  const nextSliceTwist = (i, m) => {
    const slice = i % N_SLICE;
    const twist = (i / N_SLICE) | 0;
    return T.twist[twist * 18 + m] * N_SLICE + T.slice[slice * 18 + m];
  };
  const nextSliceFlip = (i, m) => {
    const slice = i % N_SLICE;
    const flip = (i / N_SLICE) | 0;
    return T.flip[flip * 18 + m] * N_SLICE + T.slice[slice * 18 + m];
  };
  const nextFlipTwist = (i, m) => {
    const flip = i % N_FLIP;
    const twist = (i / N_FLIP) | 0;
    return T.twist[twist * 18 + m] * N_FLIP + T.flip[flip * 18 + m];
  };
  T.sliceTwist = buildPruningTable(N_SLICE * N_TWIST, ALL_MOVES, nextSliceTwist);
  T.sliceFlip = buildPruningTable(N_SLICE * N_FLIP, ALL_MOVES, nextSliceFlip);
  T.flipTwist = buildPruningTable(N_FLIP * N_TWIST, ALL_MOVES, nextFlipTwist);

  // Phase-2 pruning: (slicePerm, corner6, parity) and (slicePerm, edge6,
  // parity), phase-2 moves only. The slice part is the slice-edge permutation
  // (0..23): inside the subgroup the slice combination is 0, so the slice box
  // coordinate equals its permutation, and phase-2 moves keep it that way.
  const N2 = 24 * N_CORNER6 * 2;
  T.sliceCornerParity = buildPruningTable(N2, PHASE2_MOVES, (i, m) => {
    const parity = i % 2;
    const perm = ((i / 2) | 0) % 24;
    const c = ((i / 2 / 24) | 0);
    return (T.corner6[c * 18 + m] * 24 + T.sliceBox[perm * 18 + m]) * 2 + parityAfter(parity, m);
  });
  T.sliceEdgeParity = buildPruningTable(N2, PHASE2_MOVES, (i, m) => {
    const parity = i % 2;
    const perm = ((i / 2) | 0) % 24;
    const c = ((i / 2 / 24) | 0);
    return (T.edge6[c * 18 + m] * 24 + T.sliceBox[perm * 18 + m]) * 2 + parityAfter(parity, m);
  });

  T.ready = true;
  return T;
}

// The two-sided distance bounds the search uses. Phase 1 takes the max of
// three admissible bounds: the two slice tables and the (flip, twist)
// table. Each bound alone ignores one coordinate; together they see the
// state from three sides, and the max is still a lower bound on the true
// phase-1 distance, so the search stays exact. Phase 2 takes the max of
// its two bounds the same way (corner side and edge side).
export function distPhase1(flip, twist, slice) {
  const a = T.sliceFlip[N_SLICE * flip + slice];
  const b = T.sliceTwist[N_SLICE * twist + slice];
  const c = T.flipTwist[N_FLIP * twist + flip];
  let d = a > b ? a : b;
  return c > d ? c : d;
}
export function distPhase2(edge6, corner6, slicePerm, parity) {
  const a = T.sliceEdgeParity[(24 * edge6 + slicePerm) * 2 + parity];
  const b = T.sliceCornerParity[(24 * corner6 + slicePerm) * 2 + parity];
  return a > b ? a : b;
}

// Starting coordinates of a cubie state.
export function startCoords(st) {
  const sliceBox = sliceBoxOf(st);
  return {
    flip: flipOf(st),
    twist: twistOf(st),
    slice: (sliceBox / 24) | 0,
    sliceBox,
    corner6: corner6Of(st),
    edge3a: edge3aOf(st),
    edge3b: edge3bOf(st),
    parity: cornerParity(st),
  };
}


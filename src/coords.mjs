// Two-phase coordinates, written from scratch for this entry.
//
// The search never touches cubies: it walks seven small integer coordinates
// through move tables. The coordinates (Herbert Kociemba's two-phase set):
//   twist    0..2186  corner twists, co[0..6] read base 3
//   flip     0..2047  edge flips, eo[0..10] read base 2
//   sliceBox 0..11879 where the four middle-slice edges (FR, FL, BL, BR)
//            sit and in what order: (combination of their 4 positions) * 24
//            + their order. `slice` = sliceBox / 24 (0..494),
//            `slicePerm` = sliceBox % 24 (0..23).
//   corner6  0..20159  where corners URF..DLF sit and in what order:
//            (combination of their 6 positions among 8) * 720 + their order.
//   edge6    0..20159  (inside the phase-2 subgroup) where edges UR..DF sit
//            and in what order: (combination of their 6 positions among 8)
//            * 720 + their order. Outside the subgroup the same formula over
//            all 12 positions is used, so the value can reach 665279; the
//            search only ever reads it inside the subgroup.
//   edge3a   0..1319   where edges UR, UF, UL sit and in what order.
//   edge3b   0..1319   where edges UB, DR, DF sit and in what order.
//   parity   0..1      corner permutation parity.
//
// Every encode/decode pair below is a bijection on its own range, so a move
// table built as decode -> apply move -> encode is exact.

// Small combinatorics helpers (factorial number system + colex combinations).
//
// Two indexings recur through every coordinate, so they live here once:
//   - a permutation of 0..k-1 is a Lehmer code, 0..k!-1;
//   - a k-subset of 0..n-1 is a colex combination code, 0..C(n,k)-1.
// Both directions are exact bijections on their ranges, which is what
// makes a move table built as decode -> apply move -> encode exact.

export function factorial(n) {
  let r = 1;
  for (let i = 2; i <= n; i++) r *= i;
  return r;
}

// C(n, k), 0 when k is out of range.
export function choose(n, k) {
  if (k < 0 || k > n) return 0;
  if (k > n - k) k = n - k;
  let s = 1;
  for (let i = n, j = 1; i > n - k; i--, j++) s = (s * i) / j;
  return s;
}

// Lehmer code of `vals` (a permutation of 0..k-1): 0..k!-1. At each
// position, count how many later values are smaller, then shift left.
export function permCode(vals) {
  const k = vals.length;
  let code = 0;
  for (let i = 0; i < k; i++) {
    let smaller = 0;
    for (let j = i + 1; j < k; j++) if (vals[j] < vals[i]) smaller++;
    code = code * (k - i) + smaller;
  }
  return code;
}

// Inverse Lehmer code: the permutation of 0..k-1 with the given code.
// Repeatedly take the d-th remaining value, where d is the next digit.
export function permFromCode(code, k) {
  const pool = [];
  for (let i = 0; i < k; i++) pool.push(i);
  const out = new Array(k);
  for (let i = 0; i < k; i++) {
    const f = factorial(k - 1 - i);
    const d = (code / f) | 0;
    code %= f;
    out[i] = pool.splice(d, 1)[0];
  }
  return out;
}

// Colex combination index of sorted positions p[0] < ... < p[k-1] among n:
// sum of C(p[i], i+1). Range 0..C(n,k)-1. With `reversed`, the index counts
// from the other end (C(n,k)-1 minus the colex code): the home set — the
// highest positions — then has index 0. The slice coordinate uses the
// reversed form, so slice 0 means "slice edges home", exactly the subgroup
// phase 1 aims for; every other coordinate uses the plain form, where the
// lowest positions have index 0.
export function combCode(positions, n, k, reversed = false) {
  let code = 0;
  for (let i = 0; i < positions.length; i++) code += choose(positions[i], i + 1);
  return reversed ? choose(n, k) - 1 - code : code;
}

// Inverse: the sorted positions of the k-subset with the given colex code.
// Walk down from the top: a position is taken when the remaining code
// reaches C(p, x+1) for x positions still to place.
export function combFromCode(code, n, k, reversed = false) {
  if (reversed) code = choose(n, k) - 1 - code;
  const out = new Array(k);
  let x = k - 1;
  for (let p = n - 1; p >= 0 && x >= 0; p--) {
    const c = choose(p, x + 1);
    if (code >= c) {
      out[x] = p;
      code -= c;
      x--;
    }
  }
  return out;
}

// Positions of the values `lo..hi` inside array `perm` (ascending).
function positionsOf(perm, lo, hi) {
  const out = [];
  for (let i = 0; i < perm.length; i++) if (perm[i] >= lo && perm[i] <= hi) out.push(i);
  return out;
}

// The values `lo..hi` in position order, shifted down by `lo`.
function valuesInOrder(perm, lo, hi) {
  const out = [];
  for (let i = 0; i < perm.length; i++) if (perm[i] >= lo && perm[i] <= hi) out.push(perm[i] - lo);
  return out;
}

// Build a permutation of 0..n-1 with `vals[k]` at `pos[k]` and the values
// not in `vals`, in ascending order, at the remaining positions.
function scatterInto(arr, pos, vals) {
  const n = arr.length;
  const used = new Set(vals);
  const rest = [];
  for (let v = 0; v < n; v++) if (!used.has(v)) rest.push(v);
  const taken = new Set(pos);
  let r = 0;
  for (let i = 0; i < n; i++) if (!taken.has(i)) arr[i] = rest[r++];
  for (let k = 0; k < pos.length; k++) arr[pos[k]] = vals[k];
  return arr;
}

// ------------------------------------------------------------------ twist

export const N_TWIST = 2187;
export function twistOf(st) {
  let v = 0;
  for (let i = 0; i <= 6; i++) v = 3 * v + st.co[i];
  return v;
}
export function twistToState(v, st) {
  let parity = 0;
  for (let i = 6; i >= 0; i--) {
    st.co[i] = v % 3;
    parity += st.co[i];
    v = (v / 3) | 0;
  }
  st.co[7] = (3 - (parity % 3)) % 3;
  return st;
}

// ------------------------------------------------------------------- flip

export const N_FLIP = 2048;
export function flipOf(st) {
  let v = 0;
  for (let i = 0; i <= 10; i++) v = 2 * v + st.eo[i];
  return v;
}
export function flipToState(v, st) {
  let parity = 0;
  for (let i = 10; i >= 0; i--) {
    st.eo[i] = v % 2;
    parity += st.eo[i];
    v = (v / 2) | 0;
  }
  st.eo[11] = (2 - (parity % 2)) % 2;
  return st;
}

// ------------------------------------------------------- slice box (FRtoBR)

export const N_SLICE_BOX = 11880; // 495 * 24
export const N_SLICE = 495;
export function sliceBoxOf(st) {
  const pos = positionsOf(st.ep, 8, 11);
  const order = valuesInOrder(st.ep, 8, 11);
  return combCode(pos, 12, 4, true) * 24 + permCode(order);
}
export function sliceBoxToState(v, st) {
  const perm = v % 24;
  const comb = (v / 24) | 0;
  const pos = combFromCode(comb, 12, 4, true);
  const order = permFromCode(perm, 4);
  scatterInto(st.ep, pos, order.map((o) => o + 8));
  return st;
}

// ------------------------------------------------------------ corner6 (URFtoDLF)

export const N_CORNER6 = 20160; // 28 * 720
export function corner6Of(st) {
  const pos = positionsOf(st.cp, 0, 5);
  const order = valuesInOrder(st.cp, 0, 5);
  return combCode(pos, 8, 6) * 720 + permCode(order);
}
export function corner6ToState(v, st) {
  const perm = v % 720;
  const comb = (v / 720) | 0;
  const pos = combFromCode(comb, 8, 6);
  const order = permFromCode(perm, 6);
  scatterInto(st.cp, pos, order);
  return st;
}

// -------------------------------------------------------------- edge6 (URtoDF)

export const N_EDGE6 = 20160; // 28 * 720 inside the subgroup
export function edge6Of(st) {
  const pos = positionsOf(st.ep, 0, 5);
  const order = valuesInOrder(st.ep, 0, 5);
  return combCode(pos, 12, 6) * 720 + permCode(order);
}
export function edge6ToState(v, st) {
  const perm = v % 720;
  const comb = (v / 720) | 0;
  // v < 20160, so comb < 28 and the edges land in positions 0..7: the
  // combination is read among 8 positions, not 12, because inside the
  // subgroup the tracked edges never leave the U/D layers.
  const pos = combFromCode(comb, 8, 6);
  const order = permFromCode(perm, 6);
  scatterInto(st.ep, pos, order);
  return st;
}

// ------------------------------------------------- edge3a / edge3b (URtoUL, UBtoDF)
//
// The two halves of edge6: three edges each, tracked separately through
// phase 1 and merged into edge6 when phase 2 starts. Both halves have the
// same shape — a 3-subset of 12 positions (220 combinations) times an
// order of 3 (6 permutations) — and differ only in which edges they track
// and in the value shift applied on decode.

export const N_EDGE3 = 1320; // 220 * 6

function edge3Of(st, lo, hi) {
  const pos = positionsOf(st.ep, lo, hi);
  const order = valuesInOrder(st.ep, lo, hi);
  return combCode(pos, 12, 3) * 6 + permCode(order);
}

function edge3ToState(v, st, shift) {
  const perm = v % 6;
  const comb = (v / 6) | 0;
  const pos = combFromCode(comb, 12, 3);
  const order = permFromCode(perm, 3);
  scatterInto(st.ep, pos, order.map((o) => o + shift));
  return st;
}

export function edge3aOf(st) {
  return edge3Of(st, 0, 2);
}
export function edge3aToState(v, st) {
  return edge3ToState(v, st, 0);
}

export function edge3bOf(st) {
  return edge3Of(st, 3, 5);
}
export function edge3bToState(v, st) {
  return edge3ToState(v, st, 3);
}


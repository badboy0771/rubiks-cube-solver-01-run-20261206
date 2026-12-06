// Cube state in Kociemba's cubie model, written from scratch for this entry.
//
// A cube is four arrays:
//   cp[8]  corner permutation, co[8]  corner orientation (0..2)
//   ep[12] edge permutation,   eo[12] edge orientation (0..1)
// Corners are numbered URF=0, UFL=1, ULB=2, UBR=3, DFR=4, DLF=5, DBL=6, DRB=7.
// Edges are numbered UR=0, UF=1, UL=2, UB=3, DR=4, DF=5, DL=6, DB=7,
// FR=8, FL=9, BL=10, BR=11. Faces are ordered U, R, F, D, L, B (0..5).
//
// A move is stored as the permutation it applies: for a destination position
// `to`, `cp[to]` names the source position whose cubie moves there, and
// `co[to]` the twist that cubie picks up on arrival (same for edges).
// A move number is face*3 + power (power 0 = quarter turn, 1 = half turn,
// 2 = counter-quarter turn), the half-turn metric.
//
// The six quarter turns below are the standard definitions of the face turns
// (a quarter turn cycles four corners and four edges); the other twelve moves
// are built from them by composition, never hand-listed.

export const FACE_NAMES = 'URFDLB';

// The six face quarter-turns: [corner sources, corner twists, edge sources, edge flips].
const QUARTER_TURNS = [
  // U: URF<-UBR, UFL<-URF, ULB<-UFL, UBR<-ULB; UR<-UB, UF<-UR, UL<-UF, UB<-UL.
  { cp: [3, 0, 1, 2, 4, 5, 6, 7], co: [0, 0, 0, 0, 0, 0, 0, 0],
    ep: [3, 0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  // R: URF<-DFR, UBR<-URF, DFR<-DRB, DRB<-UBR; UR<-FR, DR<-BR, FR<-DR, BR<-UR.
  { cp: [4, 1, 2, 0, 7, 5, 6, 3], co: [2, 0, 0, 1, 1, 0, 0, 2],
    ep: [8, 1, 2, 3, 11, 5, 6, 7, 4, 9, 10, 0], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  // F: URF<-UFL, UFL<-DLF, DFR<-URF, DLF<-DFR; UF<-FL, DF<-FR, FR<-UF, FL<-DF.
  { cp: [1, 5, 2, 3, 0, 4, 6, 7], co: [1, 2, 0, 0, 2, 1, 0, 0],
    ep: [0, 9, 2, 3, 4, 8, 6, 7, 1, 5, 10, 11], eo: [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0] },
  // D: DFR<-DLF, DLF<-DBL, DBL<-DRB, DRB<-DFR; DR<-DF, DF<-DL, DL<-DB, DB<-DR.
  { cp: [0, 1, 2, 3, 5, 6, 7, 4], co: [0, 0, 0, 0, 0, 0, 0, 0],
    ep: [0, 1, 2, 3, 5, 6, 7, 4, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  // L: UFL<-ULB, ULB<-DBL, DLF<-UFL, DBL<-DLF; UL<-BL, DL<-FL, FL<-UL, BL<-DL.
  { cp: [0, 2, 6, 3, 4, 1, 5, 7], co: [0, 1, 2, 0, 0, 2, 1, 0],
    ep: [0, 1, 10, 3, 4, 5, 9, 7, 8, 2, 6, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  // B: ULB<-UBR, UBR<-DRB, DBL<-ULB, DRB<-DBL; UB<-BR, DB<-BL, BL<-UB, BR<-DB.
  { cp: [0, 1, 3, 7, 4, 5, 2, 6], co: [0, 0, 1, 2, 0, 0, 2, 1],
    ep: [0, 1, 2, 11, 4, 5, 6, 10, 8, 9, 3, 7], eo: [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1] },
];

// Compose two moves: apply `a` first, then `b` (both in the same convention).
// Composing is how the twelve non-quarter moves are built — never hand-listed.
function composeMove(a, b) {
  const cp = new Array(8);
  const co = new Array(8);
  const ep = new Array(12);
  const eo = new Array(12);
  for (let to = 0; to < 8; to++) {
    const mid = b.cp[to];
    cp[to] = a.cp[mid];
    co[to] = (a.co[mid] + b.co[to]) % 3;
  }
  for (let to = 0; to < 12; to++) {
    const mid = b.ep[to];
    ep[to] = a.ep[mid];
    eo[to] = (a.eo[mid] + b.eo[to]) % 2;
  }
  return { cp, co, ep, eo };
}

const IDENTITY = {
  cp: [0, 1, 2, 3, 4, 5, 6, 7], co: [0, 0, 0, 0, 0, 0, 0, 0],
  ep: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
};

// All 18 moves: for each face, the quarter turn, then the half turn
// (quarter composed with itself), then the counter-quarter turn (half
// composed with quarter once more). A move number is face*3 + power
// (power 0 = quarter turn, 1 = half turn, 2 = counter-quarter turn), the
// half-turn metric: each of the three counts as one move.
export const MOVES = [];
for (let face = 0; face < 6; face++) {
  let acc = IDENTITY;
  for (let power = 0; power < 3; power++) {
    acc = composeMove(acc, QUARTER_TURNS[face]);
    MOVES.push(acc);
  }
}

// The name of move number m: U, U2, U', R, ...
export const moveName = (m) => FACE_NAMES[(m / 3) | 0] + ['', '2', "'"][m % 3];

// A fresh solved state.
export function solvedState() {
  return {
    cp: [0, 1, 2, 3, 4, 5, 6, 7], co: [0, 0, 0, 0, 0, 0, 0, 0],
    ep: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  };
}

// Apply move number m to a state, in place.
export function applyMove(s, m) {
  const mv = MOVES[m];
  const cp = new Array(8);
  const co = new Array(8);
  const ep = new Array(12);
  const eo = new Array(12);
  for (let to = 0; to < 8; to++) {
    const from = mv.cp[to];
    cp[to] = s.cp[from];
    co[to] = (s.co[from] + mv.co[to]) % 3;
  }
  for (let to = 0; to < 12; to++) {
    const from = mv.ep[to];
    ep[to] = s.ep[from];
    eo[to] = (s.eo[from] + mv.eo[to]) % 2;
  }
  s.cp = cp; s.co = co; s.ep = ep; s.eo = eo;
  return s;
}

export function isSolved(s) {
  for (let i = 0; i < 8; i++) if (s.cp[i] !== i || s.co[i] !== 0) return false;
  for (let i = 0; i < 12; i++) if (s.ep[i] !== i || s.eo[i] !== 0) return false;
  return true;
}

// ---------------------------------------------------------------- facelets
//
// The 54-letter facelet string: faces U, R, F, D, L, B in that order, nine
// facelets each, read row by row as the face is seen from outside (U up for
// the side faces, F at the bottom of U's picture and at the top of D's).
// Each letter names the face whose centre colour the facelet has.
//
// The net, facelet numbers 1..9 per face:
//
//              U1 U2 U3
//              U4 U5 U6
//              U7 U8 U9
//    L1 L2 L3  F1 F2 F3  R1 R2 R3  B1 B2 B3
//    L4 L5 L6  F4 F5 F6  R4 R5 R6  B4 B5 B6
//    L7 L8 L9  F7 F8 F9  R7 R8 R9  B7 B8 B9
//              D1 D2 D3
//              D4 D5 D6
//              D7 D8 D9

const at = (face, n) => 9 * FACE_NAMES.indexOf(face) + n - 1;

// The three facelets of each corner position, in the order the corner's
// colours are listed (U/D facelet first).
const CORNER_SPOTS = [
  [at('U', 9), at('R', 1), at('F', 3)], [at('U', 7), at('F', 1), at('L', 3)],
  [at('U', 1), at('L', 1), at('B', 3)], [at('U', 3), at('B', 1), at('R', 3)],
  [at('D', 3), at('F', 9), at('R', 7)], [at('D', 1), at('L', 9), at('F', 7)],
  [at('D', 7), at('B', 9), at('L', 7)], [at('D', 9), at('R', 9), at('B', 7)],
];
// The two facelets of each edge position.
const EDGE_SPOTS = [
  [at('U', 6), at('R', 2)], [at('U', 8), at('F', 2)], [at('U', 4), at('L', 2)], [at('U', 2), at('B', 2)],
  [at('D', 6), at('R', 8)], [at('D', 2), at('F', 8)], [at('D', 4), at('L', 8)], [at('D', 8), at('B', 8)],
  [at('F', 6), at('R', 4)], [at('F', 4), at('L', 6)], [at('B', 6), at('L', 4)], [at('B', 4), at('R', 6)],
];
const CORNER_NAMES = ['URF', 'UFL', 'ULB', 'UBR', 'DFR', 'DLF', 'DBL', 'DRB'];
const EDGE_NAMES = ['UR', 'UF', 'UL', 'UB', 'DR', 'DF', 'DL', 'DB', 'FR', 'FL', 'BL', 'BR'];

// Read one corner out of a facelet string: which cubie sits at position
// `i`, and its twist. The twist is where the U/D colour sits among the
// three facelets; the cubie is named by the other two colours in order.
// Returns [cubie, twist], or null when the three facelets name no corner.
function readCorner(s, i) {
  let ori = 0;
  while (ori < 3 && s[CORNER_SPOTS[i][ori]] !== 'U' && s[CORNER_SPOTS[i][ori]] !== 'D') ori++;
  if (ori === 3) return null;
  const a = s[CORNER_SPOTS[i][(ori + 1) % 3]];
  const b = s[CORNER_SPOTS[i][(ori + 2) % 3]];
  const j = CORNER_NAMES.findIndex(
    (cc) => cc[0] === s[CORNER_SPOTS[i][ori]] && cc[1] === a && cc[2] === b,
  );
  return j < 0 ? null : [j, ori];
}

// Read one edge out of a facelet string: which cubie sits at position `i`,
// and its flip. Returns [cubie, flip], or null when the two facelets name
// no edge.
function readEdge(s, i) {
  const a = s[EDGE_SPOTS[i][0]];
  const b = s[EDGE_SPOTS[i][1]];
  let j = EDGE_NAMES.findIndex((ec) => ec[0] === a && ec[1] === b);
  let o = 0;
  if (j < 0) {
    j = EDGE_NAMES.findIndex((ec) => ec[0] === b && ec[1] === a);
    o = 1;
  }
  return j < 0 ? null : [j, o];
}

// The cubie state a facelet string names, or null when it names no cube.
export function stateFromFacelets(s) {
  if (typeof s !== 'string' || !/^[URFDLB]{54}$/.test(s)) return null;
  for (let i = 0; i < 6; i++) if (s[9 * i + 4] !== FACE_NAMES[i]) return null;
  const st = solvedState();
  const seenC = new Set();
  for (let i = 0; i < 8; i++) {
    const c = readCorner(s, i);
    if (c === null || seenC.has(c[0])) return null;
    seenC.add(c[0]);
    st.cp[i] = c[0];
    st.co[i] = c[1];
  }
  const seenE = new Set();
  for (let i = 0; i < 12; i++) {
    const e = readEdge(s, i);
    if (e === null || seenE.has(e[0])) return null;
    seenE.add(e[0]);
    st.ep[i] = e[0];
    st.eo[i] = e[1];
  }
  if (stateToFacelets(st) !== s) return null;
  return st;
}

// The facelet string of a state (inverse of stateFromFacelets).
export function stateToFacelets(st) {
  const out = new Array(54);
  for (let i = 0; i < 6; i++) out[9 * i + 4] = FACE_NAMES[i];
  for (let i = 0; i < 8; i++) {
    for (let n = 0; n < 3; n++) {
      out[CORNER_SPOTS[i][(n + st.co[i]) % 3]] = CORNER_NAMES[st.cp[i]][n];
    }
  }
  for (let i = 0; i < 12; i++) {
    for (let n = 0; n < 2; n++) {
      out[EDGE_SPOTS[i][(n + st.eo[i]) % 2]] = EDGE_NAMES[st.ep[i]][n];
    }
  }
  return out.join('');
}

// Corner parity: 0 when the corner permutation is even, 1 when odd.
export function cornerParity(st) {
  let s = 0;
  for (let i = 7; i >= 1; i--) {
    for (let j = i - 1; j >= 0; j--) if (st.cp[j] > st.cp[i]) s++;
  }
  return s % 2;
}


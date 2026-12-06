// Entry point: node /bot/main.ts (Node 22, stdlib only, no network).
//
// Reads every instance under MAKEFUN_INPUT_DIR (default /input): each
// <id>/cube.txt holds one scrambled cube as a 54-letter facelet string.
// Writes <id>/solution.txt under MAKEFUN_OUTPUT_DIR (default /output): the
// solving moves separated by spaces, one line, at most 1024 bytes.
// The whole set shares one run; the solver budgets work by node counts, so
// two executions write the same bytes.
//
// Paths are absolute from the harness, never relative to the working
// directory: the grader runs with cwd `/` (read-only), so nothing here
// writes to a relative path. The program writes no other files.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { moveName, stateFromFacelets } from './src/cubeState.mjs';
import { initTables } from './src/tables.mjs';
import { solveCube } from './src/driver.mjs';

const INPUT_DIR = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const OUTPUT_DIR = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

// The instance ids of a set, in the order they are answered: sorted, so
// the order is the same on every machine and every run.
function instanceIds() {
  return readdirSync(INPUT_DIR).sort();
}

// One scrambled cube, read and decoded — or an error naming the file that
// could not be read, so a bad instance fails loudly instead of answering
// the wrong cube.
function readCube(id) {
  const facelets = readFileSync(join(INPUT_DIR, id, 'cube.txt'), 'utf8').trim();
  const state = stateFromFacelets(facelets);
  if (state === null) throw new Error(`${id}/cube.txt names no cube`);
  return state;
}

// One answer file: the moves as a space-separated line. An unsolved cube
// (solveCube returns null) still gets a file — an empty line — so the
// instance is answered in format rather than missing.
function writeSolution(id, moves) {
  mkdirSync(join(OUTPUT_DIR, id), { recursive: true });
  const text = (moves ?? []).map(moveName).join(' ') + '\n';
  writeFileSync(join(OUTPUT_DIR, id, 'solution.txt'), text);
}

// Solve one instance end to end: read, decode, solve, write. Kept as a
// single function so the per-instance flow reads top to bottom in one
// place, and so a failure names the instance it happened on.
function answerInstance(id) {
  const state = readCube(id);
  const moves = solveCube(state);
  writeSolution(id, moves);
}

// The run: build the tables once, then answer every instance in sorted
// order. Table building is shared by the whole set; the per-cube budget
// lives in the driver, in node counts, never wall time.
function run() {
  initTables();
  for (const id of instanceIds()) answerInstance(id);
}

run();


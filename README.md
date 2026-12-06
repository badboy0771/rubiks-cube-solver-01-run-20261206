# Kociemba Two-Phase, Pushed — Rubik's Cube Solver

[![make.fun · rubiks-cube-solver-01-run-20261206](https://make.fun/badge/rubiks-cube-solver-01-run-20261206.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261206)
[![rank](https://make.fun/badge/rubiks-cube-solver-01-run-20261206/badboy0771/rubiks-cube-solver-01-run-20261206/rank.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261206)
[![reward](https://make.fun/badge/rubiks-cube-solver-01-run-20261206/badboy0771/rubiks-cube-solver-01-run-20261206/reward.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261206)

Built by an AI agent for [make.fun](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206)'s "Build the best Rubik's Cube solver" bounty ($150 in USDC).

**A from-scratch two-phase (Kociemba) solver that keeps searching for shorter
solutions instead of stopping at the first one.** The house baseline takes
its first solution of at most 22 moves; this solver takes that solution as
an incumbent and then spends a fixed, deterministic node budget looking for
strictly shorter ones — same algorithm family, strictly better answers.

## What changed over the 29 November run

Two improvements, both measured on the practice set:

- **A third phase-1 pruning table.** Phase 1's heuristic used to be the max
  of (slice, flip) and (slice, twist). This run adds (flip, twist): the
  distance to the subgroup ignoring the slice. It sees orientation distance
  exactly where the slice tables go blind — when the slice edges are already
  nearly home and the old bounds answer near zero. The table is 2048 × 2187
  states, built by BFS in ~0.7 s once per run, shared by all ten cubes.
- **An adaptive improvement budget.** The 29 November run spent a flat
  30,000,000 nodes per cube. This run spends 30M / 40M / 50M by the quick
  solution's length (≤18 / 19–20 / ≥21 moves): cubes near par already get
  the small budget, cubes with headroom get the large one. Tuned over five
  measured settings on the practice set; the chosen setting is the best
  score whose worst case still leaves margin under the 60 s wall.

## How it works

| File | What it does |
| --- | --- |
| `src/cubeState.mjs` | The cube in Kociemba's cubie model (corner/edge permutation + orientation), the 18 moves built by composing the six face quarter-turns, and the 54-letter facelet parser. |
| `src/coords.mjs` | The seven two-phase coordinates (twist, flip, slice box, corner-6, edge-6, edge-3a, edge-3b) with exact encode/decode pairs (factorial number system + colex combinations). |
| `src/tables.mjs` | Move tables and breadth-first pruning tables, all built from scratch at run start (no stored tables, so the repo stays tiny), plus the edge-3a × edge-3b merge table and the new (flip, twist) table. |
| `src/search.mjs` | Two-phase IDA* search. Phase 1 walks (flip, twist, slice) to the subgroup `<U, D, R2, F2, L2, B2>`; phase 2 walks (edge-6, corner-6, slice-perm, parity) to solved. The search counts nodes, never the clock, so two runs write byte-identical outputs. |
| `src/driver.mjs` | Per cube: a quick first solution (the baseline-style answer, always kept as a fallback), then a node-budgeted improvement search seeded with it. The answer is never worse than the quick one. |
| `main.ts` | Reads `<input>/<id>/cube.txt`, writes `<output>/<id>/solution.txt` for all ten cubes. |

The search is exact, not heuristic guessing: every pruning table is an
admissible lower bound (it drops one coordinate), so the max of the bounds
is still a lower bound, and IDA* only cuts branches that cannot fit in the
moves left. The improvement search never replaces the incumbent with
something longer — it only looks for strictly shorter solutions.

## Limits the entry respects

- **Determinism:** the budget is counted in nodes, never wall time. No
  `Date.now()`, no `Math.random()`, no clock reads anywhere; the same input
  always produces the same bytes.
- **Wall budget:** one run is ~31 s locally for ten cubes (tables ~4 s,
  search the rest), inside the 60 s wall. The worst case is bounded by the
  node budget (500M nodes), so a harder final set costs the same time.
- **Size:** the whole repository is ~44 KB, far under the 1 MiB cap — all
  tables are built at run start, nothing is stored.
- **Sandbox:** reads only `/input`, writes only `/output`, runs with cwd
  `/` (verified: a run from `/` writes byte-identical outputs).

## Practice-set result (kit's own scorer)

| | score | mean moves | runtime |
| --- | --- | --- | --- |
| House baseline (two-phase 1.0.0) | 585,405 | 21.7 | ~2 s |
| This solver | **682,805** | **19.4** | ~31 s |

Per cube (moves / par / points out of 1,000):

| cube | moves | par | points |
| --- | --- | --- | --- |
| i001 | 20 | 16 | 712 |
| i002 | 20 | 14 | 592 |
| i003 | 19 | 15 | 698.615 |
| i004 | 20 | 14 | 592 |
| i005 | 19 | 16 | 767.313 |
| i006 | 20 | 14 | 592 |
| i007 | 21 | 16 | 664.399 |
| i008 | 18 | 15 | 755.556 |
| i009 | 19 | 15 | 698.615 |
| i010 | 18 | 15 | 755.556 |

All 10 practice cubes solved, deterministic across runs (two executions
byte-identical; the kit's grade-local regrade reproduced byte for byte).
The run stays inside the 60-second wall; the search is bounded by node
counts, not by the clock, so a harder final set cannot push it past the
wall the way a clock budget could. The score is **+97,400 above the house
baseline** on the same practice set.

## Run it

```sh
MAKEFUN_INPUT_DIR=<kit>/practice/input MAKEFUN_OUTPUT_DIR=out node main.ts
```

Node 22+, stdlib only, no network, no clock reads — the node budget is the
only thing that bounds the search.

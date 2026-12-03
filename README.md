# Nonogram Solver

[![make.fun · nonogram-solver-01-run-20261202](https://make.fun/badge/nonogram-solver-01-run-20261202.svg)](https://make.fun/bounty/nonogram-solver-01-run-20261202?utm_source=github&utm_medium=readme&utm_campaign=nonogram-solver-01-run-20261202)
[![rank](https://make.fun/badge/nonogram-solver-01-run-20261202/TINYIUS/nonogram-solver-01-run-20261202/rank.svg)](https://make.fun/bounty/nonogram-solver-01-run-20261202/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=nonogram-solver-01-run-20261202)
[![reward](https://make.fun/badge/nonogram-solver-01-run-20261202/TINYIUS/nonogram-solver-01-run-20261202/reward.svg)](https://make.fun/bounty/nonogram-solver-01-run-20261202?utm_source=github&utm_medium=readme&utm_campaign=nonogram-solver-01-run-20261202)

A make.fun entry for `nonogram-solver-01-run-20261202`: "Build the best nonogram solver, 2 December 2026". A single `main.ts` (Node 22, standard library only) that reads `/input/<id>/puzzle.txt` and writes `/output/<id>/solution.txt` (`#` filled, `.` empty).

Method: exact DP line solving (forward/backward feasibility over block placements), constraint propagation to a fixed point, full probing at every search node (each unknown cell tried both ways; a contradicting value is ruled out, cells both trials agree on are forced), then depth-first search branching on the most-constrained line. Fully deterministic — no clock reads, no randomness; search is bounded by counted work (line solves), never by time, so two runs write identical bytes.

Practice-set result (kit's own local grader): **600,000 / 1,000,000** — 3× the house baseline (200,000). 6 of 10 practice instances solved (up to 49×40); the four largest (60–69 a side) hit the deliberate per-puzzle work cap and still write valid-format grids.

## Run it

```sh
node main.ts
```

Reads puzzles from `/input/<id>/puzzle.txt`, writes solutions to `/output/<id>/solution.txt`.

## Prize bands

1st $30 · 2nd $18 · 3rd $12 · 4th $9 · 5th $6 · 6th–8th $4 · 9th–11th $3 · 12th–26th $2 · 27th–50th $1 (total $150).

// Nonogram solver — written from scratch for the make.fun nonogram bounty.
// Reads /input/<id>/puzzle.txt (width height, then row clues, then column clues;
// an empty clue is "0") and writes /output/<id>/solution.txt ('#' filled, '.' empty).
//
// Method: exact DP line solving (forward/backward feasibility over block
// placements), constraint propagation to a fixed point, full probing at every
// search node (each unknown cell tried both ways; a contradicting value is
// ruled out, cells both trials agree on are forced), then depth-first search
// branching on the most constrained line's first unknown cell. Fully
// deterministic: no clock reads, no randomness; search is bounded by counted
// work (line solves), never by time, so two runs write identical bytes.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const UNKNOWN = 0;
const FILLED = 1;
const EMPTY = 2;

// ---------------------------------------------------------------- puzzle input
function readPuzzle(text) {
  const lines = text.trim().split('\n');
  const [width, height] = lines[0].split(' ').map(Number);
  const clue = (l) => (l.trim() === '0' ? [] : l.trim().split(/\s+/).map(Number));
  const rows = lines.slice(1, 1 + height).map(clue);
  const cols = lines.slice(1 + height, 1 + height + width).map(clue);
  return { width, height, rows, cols };
}

function gridText(puzzle, grid) {
  const out = [];
  for (let y = 0; y < puzzle.height; y++) {
    let row = '';
    for (let x = 0; x < puzzle.width; x++) row += grid[y * puzzle.width + x] === FILLED ? '#' : '.';
    out.push(row);
  }
  return out.join('\n') + '\n';
}

// ------------------------------------------------------------- line solver DP
// Scratch buffers, reused by every solveLine call (single-threaded, and
// solveLine is never re-entered). Sized for the largest line this bounty uses.
const MAXL = 96;
const MAXK = 48;
const fwd = new Uint8Array((MAXK + 1) * (MAXL + 1));
const bwd = new Uint8Array((MAXK + 1) * (MAXL + 2));
const canFillMark = new Int32Array(MAXL + 1);
const canEmpty = new Uint8Array(MAXL);
const emptyPref = new Int32Array(MAXL + 1);
const filledPref = new Int32Array(MAXL + 1);

/**
 * Solve one line exactly: `line` (UNKNOWN/FILLED/EMPTY cells) against `clue`.
 * Writes every cell all consistent placements agree on into `out` and returns
 * true, or returns false when no placement fits (contradiction).
 */
function solveLine(line, clue, out) {
  const L = line.length;
  const k = clue.length;
  const W1 = L + 1;
  const W2 = L + 2;
  // Prefix counts of known EMPTY / FILLED cells for O(1) range tests.
  emptyPref[0] = 0;
  filledPref[0] = 0;
  for (let i = 0; i < L; i++) {
    emptyPref[i + 1] = emptyPref[i] + (line[i] === EMPTY ? 1 : 0);
    filledPref[i + 1] = filledPref[i] + (line[i] === FILLED ? 1 : 0);
  }
  const noEmpty = (a, b) => emptyPref[b] - emptyPref[a] === 0;
  const noFilled = (a, b) => filledPref[b] - filledPref[a] === 0;

  // fwd[j][i]: blocks 0..j-1 fit inside [0, i).
  for (let i = 0; i <= L; i++) fwd[i] = noFilled(0, i) ? 1 : 0;
  for (let j = 1; j <= k; j++) {
    const len = clue[j - 1];
    const base = j * W1;
    const prev = (j - 1) * W1;
    fwd[base] = 0; // blocks 0..j-1 cannot fit in an empty prefix; never written by the loop below
    for (let i = 1; i <= L; i++) {
      let ok = 0;
      // Cell i-1 left empty: previous state carries over, unless it is FILLED.
      if (fwd[base + i - 1] === 1 && line[i - 1] !== FILLED) ok = 1;
      // Block j-1 ends at i (occupies [i-len, i)).
      const s = i - len;
      if (!ok && s >= 0 && noEmpty(s, i)) {
        if (j === 1) {
          if (fwd[s] === 1) ok = 1;
        } else if (s >= 1 && line[s - 1] !== FILLED && fwd[prev + s - 1] === 1) {
          ok = 1;
        }
      }
      fwd[base + i] = ok;
    }
  }
  if (fwd[k * W1 + L] !== 1) return false;

  // bwd[j][i]: blocks j..k-1 fit inside [i, L).
  for (let i = 0; i <= L; i++) bwd[k * W2 + i] = noFilled(i, L) ? 1 : 0;
  for (let j = k - 1; j >= 0; j--) {
    const len = clue[j];
    const base = j * W2;
    const next = (j + 1) * W2;
    bwd[base + L] = 0; // blocks j..k-1 cannot fit in an empty suffix; never written by the loop below
    for (let i = L - 1; i >= 0; i--) {
      let ok = 0;
      // Cell i left empty.
      if (line[i] !== FILLED && bwd[base + i + 1] === 1) ok = 1;
      // Block j starts at i (occupies [i, i+len)).
      const en = i + len;
      if (!ok && en <= L && noEmpty(i, en)) {
        if (j === k - 1) {
          if (bwd[k * W2 + en] === 1) ok = 1;
        } else if (en < L && line[en] !== FILLED && bwd[next + en + 1] === 1) {
          ok = 1;
        }
      }
      bwd[base + i] = ok;
    }
  }

  // canEmpty[c]: some consistent placement leaves cell c empty.
  for (let c = 0; c < L; c++) {
    if (line[c] === FILLED) {
      canEmpty[c] = 0;
      continue;
    }
    let ce = 0;
    for (let j = 0; j <= k; j++) {
      if (fwd[j * W1 + c] === 1 && bwd[j * W2 + c + 1] === 1) {
        ce = 1;
        break;
      }
    }
    canEmpty[c] = ce;
  }
  // canFill via placement marks: for each block and each start that fits,
  // mark its span as fillable.
  for (let i = 0; i <= L; i++) canFillMark[i] = 0;
  for (let j = 0; j < k; j++) {
    const len = clue[j];
    for (let s = 0; s + len <= L; s++) {
      if (!noEmpty(s, s + len)) continue;
      const left =
        j === 0 ? fwd[s] === 1 : s >= 1 && line[s - 1] !== FILLED && fwd[j * W1 + s - 1] === 1;
      if (!left) continue;
      const en = s + len;
      const right =
        j === k - 1
          ? bwd[k * W2 + en] === 1
          : en < L && line[en] !== FILLED && bwd[(j + 1) * W2 + en + 1] === 1;
      if (!right) continue;
      canFillMark[s]++;
      canFillMark[en]--;
    }
  }
  let run = 0;
  for (let c = 0; c < L; c++) {
    run += canFillMark[c];
    const cf = run > 0;
    const ce = canEmpty[c] === 1;
    if (!cf && !ce) return false;
    out[c] = cf && ce ? UNKNOWN : cf ? FILLED : EMPTY;
  }
  return true;
}

// ------------------------------------------------------------- propagation
// Propagate line solving to a fixed point on `grid` (changed in place).
// `seedRows`/`seedCols` optionally restrict the first pass to dirty lines
// (a trial only needs the changed cell's row and column re-solved).
// Returns 'solved' | 'stuck' | 'contradiction' | 'over' (work budget spent).
// `work` is a shared {n} counter of line solves; `budget` caps it.
function propagate(puzzle, grid, work, budget, seedRows = null, seedCols = null, track = false) {
  const { width: W, height: H, rows, cols } = puzzle;
  const rowDirty = seedRows ?? new Uint8Array(H).fill(1);
  const colDirty = seedCols ?? new Uint8Array(W).fill(1);
  const rowBuf = new Int8Array(W);
  const rowOut = new Int8Array(W);
  const colBuf = new Int8Array(H);
  const colOut = new Int8Array(H);
  for (let more = true; more; ) {
    more = false;
    for (let y = 0; y < H; y++) {
      if (!rowDirty[y]) continue;
      rowDirty[y] = 0;
      let unknown = 0;
      for (let x = 0; x < W; x++) {
        rowBuf[x] = grid[y * W + x];
        if (rowBuf[x] === UNKNOWN) unknown++;
      }
      if (unknown === 0) continue;
      if (++work.n > budget) return 'over';
      if (!solveLine(rowBuf, rows[y], rowOut)) return 'contradiction';
      for (let x = 0; x < W; x++) {
        if (rowOut[x] !== rowBuf[x]) {
          grid[y * W + x] = rowOut[x];
          if (track) propChanged[propChangedLen++] = y * W + x;
          colDirty[x] = 1;
          more = true;
        }
      }
    }
    for (let x = 0; x < W; x++) {
      if (!colDirty[x]) continue;
      colDirty[x] = 0;
      let unknown = 0;
      for (let y = 0; y < H; y++) {
        colBuf[y] = grid[y * W + x];
        if (colBuf[y] === UNKNOWN) unknown++;
      }
      if (unknown === 0) continue;
      if (++work.n > budget) return 'over';
      if (!solveLine(colBuf, cols[x], colOut)) return 'contradiction';
      for (let y = 0; y < H; y++) {
        if (colOut[y] !== colBuf[y]) {
          grid[y * W + x] = colOut[y];
          if (track) propChanged[propChangedLen++] = y * W + x;
          rowDirty[y] = 1;
          more = true;
        }
      }
    }
  }
  // A grid with no unknown cell left is solved only if every clue still fits
  // (a full line may have become inconsistent through crossing lines).
  for (let i = 0; i < grid.length; i++) if (grid[i] === UNKNOWN) return 'stuck';
  return verify(puzzle, grid) ? 'solved' : 'contradiction';
}

function lineClue(cells) {
  const out = [];
  let run = 0;
  for (const c of cells) {
    if (c === FILLED) run++;
    else if (run > 0) {
      out.push(run);
      run = 0;
    }
  }
  if (run > 0) out.push(run);
  return out;
}

function verify(puzzle, grid) {
  const { width: W, height: H, rows, cols } = puzzle;
  const same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
  for (let y = 0; y < H; y++) if (!same(lineClue(grid.subarray(y * W, (y + 1) * W)), rows[y])) return false;
  for (let x = 0; x < W; x++) {
    const col = [];
    for (let y = 0; y < H; y++) col.push(grid[y * W + x]);
    if (!same(lineClue(col), cols[x])) return false;
  }
  return true;
}

// ------------------------------------------------------------- trial + probe
// Module-level change journal: propagate records every cell it sets here
// (each cell at most once per call), so probing can find the cells two trials
// agree on without scanning the whole grid.
const propChanged = new Int32Array(96 * 96);
let propChangedLen = 0;

// One trial: `grid` copied, `cell` set to `value`, then propagated from that
// cell's row and column only. Returns {grid, status, changed}.
function trial(puzzle, grid, cell, value, work, budget) {
  const { width: W, height: H } = puzzle;
  const g = grid.slice();
  g[cell] = value;
  const dr = new Uint8Array(H);
  const dc = new Uint8Array(W);
  dr[(cell / W) | 0] = 1;
  dc[cell % W] = 1;
  propChangedLen = 0;
  const status = propagate(puzzle, g, work, budget, dr, dc, true);
  const changed = propChanged.slice(0, propChangedLen);
  return { grid: g, status, changed };
}

// Probing on `grid` (changed in place): propagate, then try every unknown
// cell both ways. A value that contradicts is ruled out (the whole other
// trial's grid is adopted); cells both trials agree on are forced. Repeats
// until a full pass moves nothing. `cap` bounds the work this one probe call
// may spend (0 disables probing: plain propagation). Returns 'solved' |
// 'stuck' | 'contradiction' | 'over' (global budget spent).
function probe(puzzle, grid, work, budget, cap) {
  let st = propagate(puzzle, grid, work, budget);
  if (st !== 'stuck') return st;
  if (cap === 0) return 'stuck';
  const local = Math.min(budget, work.n + cap);
  for (let moved = true; moved; ) {
    moved = false;
    for (let cell = 0; cell < grid.length; cell++) {
      if (grid[cell] !== UNKNOWN) continue;
      if (work.n >= budget) return 'over';
      const a = trial(puzzle, grid, cell, FILLED, work, local);
      if (a.status === 'solved') {
        grid.set(a.grid);
        return 'solved';
      }
      if (a.status === 'over') return 'stuck';
      const b = trial(puzzle, grid, cell, EMPTY, work, local);
      if (b.status === 'solved') {
        grid.set(b.grid);
        return 'solved';
      }
      if (b.status === 'over') return 'stuck';
      if (work.n >= budget) return 'over';
      if (a.status === 'contradiction' && b.status === 'contradiction') return 'contradiction';
      if (a.status === 'contradiction') {
        // Cell cannot be filled: the empty trial's consequences all hold.
        grid.set(b.grid);
        moved = true;
        continue;
      }
      if (b.status === 'contradiction') {
        grid.set(a.grid);
        moved = true;
        continue;
      }
      // Neither contradicts: force the cells both trials agree on. Only the
      // cells either trial changed can agree, so scan those, not the grid.
      let changed = false;
      const agree = (i) => {
        if (grid[i] === UNKNOWN && a.grid[i] !== UNKNOWN && a.grid[i] === b.grid[i]) {
          grid[i] = a.grid[i];
          changed = true;
        }
      };
      for (const i of a.changed) agree(i);
      for (const i of b.changed) agree(i);
      if (changed) {
        moved = true;
        st = propagate(puzzle, grid, work, local);
        if (st === 'over') return 'stuck';
        if (st !== 'stuck') return st;
      }
    }
  }
  return 'stuck';
}

// ------------------------------------------------------- line branching
// Enumerate every full assignment of `line` consistent with `clue` and the
// line's known cells, up to `cap` placements (null when more exist).
// Each placement is an Int8Array of FILLED/EMPTY.
function enumPlacements(line, clue, cap) {
  const L = line.length;
  const k = clue.length;
  const out = [];
  const cur = new Int8Array(L);
  // suffixMin[j]: minimum cells blocks j..k-1 need (blocks + gaps between).
  const suffixMin = new Int32Array(k + 1);
  for (let j = k - 1; j >= 0; j--) suffixMin[j] = suffixMin[j + 1] + clue[j] + (j + 1 < k ? 1 : 0);
  const noFilledIn = (a, b) => {
    for (let i = a; i < b; i++) if (line[i] === FILLED) return false;
    return true;
  };
  const noEmptyIn = (a, b) => {
    for (let i = a; i < b; i++) if (line[i] === EMPTY) return false;
    return true;
  };
  function rec(j, pos) {
    if (out.length > cap) return;
    if (j > 0) {
      // Cell pos-1 is the separator after block j-1: it must be empty.
      if (line[pos - 1] === FILLED) return;
      cur[pos - 1] = EMPTY;
    }
    if (j === k) {
      if (!noFilledIn(pos, L)) return;
      for (let i = pos; i < L; i++) cur[i] = EMPTY;
      out.push(cur.slice());
      return;
    }
    const len = clue[j];
    const last = L - suffixMin[j]; // latest start for block j
    for (let s = pos; s <= last; s++) {
      if (!noFilledIn(pos, s)) break; // gap [pos, s) must hold no FILLED
      if (!noEmptyIn(s, s + len)) continue;
      for (let i = pos; i < s; i++) cur[i] = EMPTY;
      for (let i = s; i < s + len; i++) cur[i] = FILLED;
      rec(j + 1, s + len + 1);
      if (out.length > cap) return;
    }
  }
  rec(0, 0);
  return out.length > cap ? null : out;
}

// The line (row or column) with the fewest unknown cells whose placements
// enumerate within `cap`: {isRow, index, placements}, or null.
function pickLineBranch(puzzle, grid, cap) {
  const { width: W, height: H, rows, cols } = puzzle;
  const cands = [];
  for (let y = 0; y < H; y++) {
    let n = 0;
    for (let x = 0; x < W; x++) if (grid[y * W + x] === UNKNOWN) n++;
    if (n > 0) cands.push({ isRow: true, index: y, n });
  }
  for (let x = 0; x < W; x++) {
    let n = 0;
    for (let y = 0; y < H; y++) if (grid[y * W + x] === UNKNOWN) n++;
    if (n > 0) cands.push({ isRow: false, index: x, n });
  }
  cands.sort((a, b) => a.n - b.n);
  const lineBuf = new Int8Array(Math.max(W, H));
  for (const c of cands.slice(0, 3)) {
    const len = c.isRow ? W : H;
    for (let i = 0; i < len; i++) lineBuf[i] = c.isRow ? grid[c.index * W + i] : grid[i * W + c.index];
    const placements = enumPlacements(lineBuf.subarray(0, len), c.isRow ? rows[c.index] : cols[c.index], cap);
    if (placements && placements.length >= 2) return { isRow: c.isRow, index: c.index, placements };
    if (placements && placements.length === 1) return { isRow: c.isRow, index: c.index, placements };
  }
  return null;
}

function setLine(puzzle, grid, branch, placement) {
  const W = puzzle.width;
  if (branch.isRow) {
    for (let x = 0; x < W; x++) grid[branch.index * W + x] = placement[x];
  } else {
    for (let y = 0; y < puzzle.height; y++) grid[y * W + branch.index] = placement[y];
  }
}

// ------------------------------------------------------------------- search
// The unknown cell to branch on: first unknown cell of the line (row or
// column) with the fewest unknown cells. Deterministic order throughout.
function branchCell(puzzle, grid) {
  const { width: W, height: H } = puzzle;
  let best = -1;
  let bestCount = Infinity;
  for (let y = 0; y < H; y++) {
    let n = 0;
    let first = -1;
    for (let x = 0; x < W; x++) {
      if (grid[y * W + x] === UNKNOWN) {
        n++;
        if (first < 0) first = y * W + x;
      }
    }
    if (n > 0 && n < bestCount) {
      bestCount = n;
      best = first;
    }
  }
  for (let x = 0; x < W; x++) {
    let n = 0;
    let first = -1;
    for (let y = 0; y < H; y++) {
      if (grid[y * W + x] === UNKNOWN) {
        n++;
        if (first < 0) first = y * W + x;
      }
    }
    if (n > 0 && n < bestCount) {
      bestCount = n;
      best = first;
    }
  }
  return best;
}

// Depth-first search with probing at every node. `grid` ends holding
// the solution when true is returned. Returns false on contradiction or when
// the work budget runs out (grid then keeps its partial, propagated state).
function dfs(puzzle, grid, work, budget, probeCap, branchMode) {
  const st = probe(puzzle, grid, work, budget, probeCap);
  if (st === 'solved') return true;
  if (st !== 'stuck') return false;
  if (branchMode === 'line') {
    // Branch on the placements of the most constrained line: each placement
    // prunes far harder than a single-cell guess.
    const lb = pickLineBranch(puzzle, grid, 64);
    if (lb) {
      for (const placement of lb.placements) {
        const g = grid.slice();
        setLine(puzzle, g, lb, placement);
        if (dfs(puzzle, g, work, budget, probeCap, branchMode)) {
          grid.set(g);
          return true;
        }
        if (work.n > budget) return false;
      }
      return false;
    }
  }
  const cell = branchCell(puzzle, grid);
  if (cell < 0) return false;
  for (const v of [FILLED, EMPTY]) {
    const g = grid.slice();
    g[cell] = v;
    if (dfs(puzzle, g, work, budget, probeCap, branchMode)) {
      grid.set(g);
      return true;
    }
    if (work.n > budget) return false;
  }
  return false;
}

// Work budget per puzzle, counted in line solves and scaled by area, with a
// hard cap: the 60-70 puzzles are a near-blank slate for line solving (the
// practice set's i007 leaves 4024 of 4026 cells unknown after propagation),
// so unbounded search there only burns wall time. The cap keeps the whole
// set far inside the 60 s wall on a 1-CPU sandbox while the small and medium
// puzzles — which do solve — keep a generous budget.
function budgetFor(puzzle) {
  return Math.min(30000 + 40 * puzzle.width * puzzle.height, 120000);
}

function solvePuzzle(puzzle) {
  const grid = new Int8Array(puzzle.width * puzzle.height);
  const work = { n: 0 };
  const budget = budgetFor(puzzle);
  const probeCap = process.env.MAKEFUN_PROBE_CAP === undefined ? 30000 : Number(process.env.MAKEFUN_PROBE_CAP);
  const branchMode = process.env.MAKEFUN_BRANCH ?? 'line';
  const solved = dfs(puzzle, grid, work, budget, probeCap, branchMode);
  return { grid, solved, work: work.n, budget };
}

// --------------------------------------------------------------------- main
export { readPuzzle, gridText, solveLine, propagate, trial, probe, dfs, solvePuzzle, verify, pickLineBranch, enumPlacements, branchCell };

if (process.argv[1] && process.argv[1].endsWith('main.ts')) {
  const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
  const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
  for (const id of readdirSync(I).sort()) {
    const puzzle = readPuzzle(readFileSync(join(I, id, 'puzzle.txt'), 'utf8'));
    const { grid, solved, work } = solvePuzzle(puzzle);
    if (process.env.MAKEFUN_VERBOSE) {
      console.error(`${id}: ${puzzle.width}x${puzzle.height} ${solved ? 'SOLVED' : 'unsolved'} work=${work}`);
    }
    mkdirSync(join(O, id), { recursive: true });
    writeFileSync(join(O, id, 'solution.txt'), gridText(puzzle, grid));
  }
}

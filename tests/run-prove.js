// Tests of "Prove the promises" (EMIT-TODO.txt, parts 3 and 4) in the real page.
//
//   node tests/run-prove.js [path/to/emit-ide.html] [filter]
//
// answers: what it says about a function; faults: mistakes planted in functions that are right, each of which must
// be found; operators: the formula maker, with plain numbers in it, gives the same as the real wasm for every
// operator and many ways through a function; known: random programs whose inputs are so few that all of them are
// run first, so the right answer is known: a wrong "proved" is the one thing that may not happen.
const path = require('path');
const { chromium } = require('playwright');
const args = process.argv.slice(2);
const FILE = path.resolve(args[0] && /\.html$/.test(args[0]) ? args.shift() : path.join(__dirname, '..', 'emit-ide-1_32.html'));
const FILTER = args[0] || '';

const CLIP = 'fn clip(x: int, lo: int, hi: int) int\n requires lo <= hi\n ensures result >= lo && result <= hi\n{ if (x < lo) { return lo }\n if (x > hi) { return hi }\n return x }';
const MIN = 'fn g(a: int, b: int) int ensures result <= a && result <= b ensures result == a || result == b { if (a < b) { return a }\n return b }';
const MAX3 = 'fn g(a: int, b: int, c: int) int ensures result >= a && result >= b && result >= c ensures result == a || result == b || result == c { let m = a\n if (b > m) { m = b }\n if (c > m) { m = c }\n return m }';
const SIGN = 'fn g(x: int) int ensures (x > 0) == (result == 1) && (x < 0) == (result == -1) && (x == 0) == (result == 0) { if (x > 0) { return 1 }\n if (x < 0) { return -1 }\n return 0 }';
const ABS = 'fn g(x: int) int requires x > -9223372036854775807 - 1 ensures result >= 0 && (result == x || result == -x) { if (x < 0) { return 0 - x }\n return x }';
const HURT = 'fn g(hp: int, hit: int) int requires hp >= 0 && hit >= 0 ensures result >= 0 && result <= hp { let left = hp - hit\n if (left < 0) { left = 0 }\n return left }';
const WRAP = 'fn g(x: int, w: int) int requires w > 0 && w < 10000 && x > -10000 && x < 10000 ensures result >= 0 && result < w { let r = x % w\n if (r < 0) { r = r + w }\n return r }';

const ANSWERS = [
  ['clamp', CLIP, /^✓ clip — proved: it keeps its promises for every input that meets what it requires\.$/],
  ['clamp without requires', CLIP.replace(' requires lo <= hi\n', ''), /^✗ clip\(.*\) — clip broke its promise/],
  ['min', MIN, /^✓ g — proved: it keeps its promises for every input\.$/],
  ['max of three', MAX3, /^✓/], ['sign', SIGN, /^✓/], ['hit points', HURT, /^✓/], ['wrap around', WRAP, /^✓/],
  ['abs, the smallest int', 'fn g(x: int) int ensures result >= 0 { if (x < 0) { return 0 - x }\n return x }', /^✗ g\(-9223372036854775808\) — g broke its promise: result >= 0/],
  ['the abs of emit too', 'fn g(x: int) int ensures result >= 0 { return abs(x) }', /^✗ g\(-9223372036854775808\) — /],
  ['abs with requires', ABS, /^✓/],
  ['x + 1 > x is not true', 'fn g(x: int) int ensures result > x { return x + 1 }', /^✗ g\(9223372036854775807\) — /],
  ['the middle overflows', 'fn g(lo: int, hi: int) int requires 0 <= lo && lo <= hi ensures result >= lo { let r: int = (lo + hi) / 2\n return r }', /^✗ g\(/],
  ['the middle, right', 'fn g(lo: int, hi: int) int requires 0 <= lo && lo <= hi ensures result >= lo && result <= hi { let h: int = (hi - lo) / 2\n return lo + h }', /^✓/],
  ['one number out of all', 'fn g(x: int) int ensures result != 7 { if (x * 3 == 370368369) { return 7 }\n return 1 }', /^✗ g\(123456123\) — /],
  ['bool', 'fn g(a: bool, b: bool) bool ensures result == (a && b) { if (a) { return b }\n return false }', /^✓/],
  ['names in any case', 'fn G(Xx: int) int requires XX > 0 ensures Result == xX { return xx }', /^✓/],
  ['a changed parameter', 'fn g(x: int) int requires x < 100 ensures result == x + 1 { x = x + 1\n return x }', /^✓/],
  ['returns nothing', 'fn g(x: int) requires x > 2 ensures x > 1 { if (x == 5) { return }\n print(x) }', /^✓/],
  ['a loop that counts to a number', 'fn g(a: int) int ensures result == a * 10 { let s = 0\n for (let i = 0; i < 10; i++) { s = s + a }\n return s }', /^✓/],
  ['any loop', 'fn g(n: int) int ensures result >= 0 { let i = 0\n while (i < n) { i++ }\n return i }', /^✓ g — proved: it keeps its promises for every input\.$/],
  ['a call', 'fn g(x: int) int ensures result < 2000 { if (x < 1000) { return h(x) }\n return 0 }\nfn h(x: int) int requires x < 1000 { return x }', /^✓ g — .*\n✓ h/],
  ['a wrong call', 'fn g(x: int) int ensures true { return h(x) }\nfn h(x: int) int requires x < 1000 { return x }', /^✗ g\(1000\) — h was called wrongly on line 1: it requires x < 1000/],
  ['it calls itself', 'fn g(n: int) int ensures result >= 0 { if (n <= 0) { return 0 }\n return g(n - 1) }', /^✓ g — proved: it keeps its promises for every input\.$/],
  ['it calls itself wrongly', 'fn g(n: int) int requires n >= 0 ensures result >= 0 { return g(n - 1) }', /^✗ g\(0\) — g was called wrongly on line 1: it requires n >= 0/],
  ['it calls itself, and the promise is false', 'fn g(n: int) int ensures result > 0 { if (n <= 0) { return 0 }\n return g(n - 1) }', /^✗ g\(0\) — /],
  ['it calls itself, and the step is wrong', 'fn g(n: int) int requires n >= 0 && n < 50 ensures result == n { if (n == 0) { return 0 }\n return g(n - 1) + 2 }', /^✗ g\(1\) — /],
  ['it calls itself without a promise', 'fn h(n: int) int { if (n <= 0) { return 0 }\n return h(n - 1) }\nfn g(n: int) int ensures result >= 0 { return h(n) }', /^\? g — unproven: it depends on what h\(\) gives back, and that has no ensures \(line 3\)/],
  ['two that call each other', 'fn a(n: int) int ensures result >= 0 { if (n < 1) { return 0 }\n return b(n - 1) }\nfn b(n: int) int ensures result >= 0 { return a(n) }', /^✓ a — .*\n✓ b — /],
  ['it relies on a promise', 'fn h(n: int) int requires n >= 0 ensures result >= 0 { let i = 0\n while (i < n) { i++ }\n return i }\nfn g(n: int) int ensures result >= 0 { if (n < 0) { return 0 }\n return h(n) }', /\n✓ g — proved: it keeps its promises for every input, if h keeps its own\.$/],
  ['the promise it relies on is too weak', 'fn h(n: int) int ensures result >= 0 { let i = 0\n while (i < n) { i++ }\n return i }\nfn g(n: int) int requires n >= 0 ensures result == n { return h(n) }', /\n\? g — unproven: it depends on what h\(\) gives back, and its promise doesn't say enough/],
  ['what a loop needs is proved at the call', 'fn h(n: int) int requires n >= 0 ensures result >= 0 { let i = 0\n while (i < n) { i++ }\n return i }\nfn g(n: int) int ensures result >= 0 { return h(n) }', /\n✗ g\(-1\) — h was called wrongly on line 4/],
  ['a loop without a promise, cut off after it', 'fn h(n: int) int { let i = 0\n while (i < n) { i++ }\n return i }\nfn g(n: int) int ensures result >= 0 && result <= 9 { return min(max(h(n), 0), 9) }', /^✓/],
  ['a variable that such a call may change', 'mut m = 0\nfn h(n: int) int { let i = 0\n while (i < n) { i++\n m = 5 }\n return i }\nfn g(n: int) int ensures result == 0 { m = 0\n h(n)\n return m }', /^(✗ g\(1\)|\? g — unproven)/],
  ['js, with the rest proved around it', 'import fn roll() int from "js"\nfn g() int ensures result >= 0 && result <= 9 { return min(max(roll(), 0), 9) }', /^✓/],
  ['js with a promise', 'import fn roll(n: int) int from "js" requires n > 0 ensures result >= 1 && result <= n\nfn g() int ensures result >= 2 && result <= 12 { return roll(6) + roll(6) }', /^✓ g — proved: it keeps its promises for every input, if roll keeps its own\.\n\? roll — unprovable: it is js\./],
  ['js with a promise, asked wrongly', 'import fn roll(n: int) int from "js" requires n > 0 ensures result >= 1\nfn g(n: int) int ensures true { return roll(n) }', /^✗ g\(0\) — roll was called wrongly on line 2/],
  ['js with a promise that says too little', 'import fn roll(n: int) int from "js" requires n > 0 ensures result >= 1\nfn g() int ensures result <= 6 { return roll(6) }', /^\? g — un\w+: it depends on what roll\(\) gives back/],
  ["loop: counts up", "fn count(n: int) int requires n >= 0 ensures result == n { let i = 0\n while (i < n) invariant i >= 0 && i <= n { i++ }\n return i }", /^✓ count — proved: it keeps its promises for every input/],
  ["loop: adds up, two invariants", "fn sum(n: int) int requires n >= 0 && n < 1000 ensures result >= 0 { let s = 0\n for (let i = 0; i < n; i++) invariant 0 <= i && i <= n invariant s >= 0 && s <= i * 1000 { s = s + i }\n return s }", /^✓ sum — proved: it keeps its promises for every input/],
  ["loop: break and continue", "fn brk(n: int) int requires n >= 0 ensures result >= 0 && result <= n { let i = 0\n while (i < n) invariant i >= 0 && i <= n { if (i == 7) { break }\n  if (i == 5) { i = 6\n   continue }\n  i++ }\n return i }", /^✓ brk — proved: it keeps its promises for every input/],
  ["loop: both change", "fn gcd(a: int, b: int) int requires a > 0 && b >= 0 ensures result > 0 { while (b != 0) invariant a > 0 && b >= 0 { let t: int = a % b\n a = b\n b = t }\n return a }", /^✓ gcd — proved: it keeps its promises for every input/],
  ["loop: a loop in a loop", "fn nest(n: int) int requires n >= 0 && n < 100 ensures result >= 0 { let c = 0\n for (let i = 0; i < n; i++) invariant i >= 0 && i <= n && c >= 0 && c <= i * 100 { for (let j = 0; j < n; j++) invariant j >= 0 && j <= n && c >= 0 && c <= i * 100 + j { c++ } }\n return c }", /^✓ nest — proved: it keeps its promises for every input/],
  ["loop: called", "fn count(n: int) int requires n >= 0 ensures result == n { let i = 0\n while (i < n) invariant i >= 0 && i <= n { i++ }\n return i }\nfn two(n: int) int requires n >= 0 ensures result == n + n { return count(n) + count(n) }", /\n✓ two — proved: it keeps its promises/],
  ["loop: only an invariant", "fn only(n: int) { let i = 0\n while (i < n) invariant i <= max(n, 0) { i++ } }", /^✓ only — proved: it keeps its invariants for every input\./],
  ["loop: no invariant", "fn noinv(n: int) int ensures result >= 0 { let i = 0\n while (i < n) { i++ }\n return i }", /^✓ noinv — proved/],
  ["loop: not true at the start", "fn badstart(n: int) int ensures true { let i = 0\n while (i < n) invariant i > 0 { i++ }\n return i }", /^✗ badstart\(0\) — badstart broke an invariant: i > 0 \(line 2\), with i = 0/],
  ["loop: a turn breaks it", "fn badkeep(n: int) int ensures true { let i = 0\n while (i < 20) invariant i < 15 { i++ }\n return i }", /^✗ badkeep\(0\) — badkeep broke an invariant: i < 15 \(line 2\), with i = 15/],
  ["loop: says a little too little", "fn weak(n: int) int requires n >= 0 ensures result == n { let i = 0\n while (i < n) invariant i >= 0 { i++ }\n return i }", /^✓ weak — proved/],
  ["loop: true, but one turn may break it", "fn h(n: int) int ensures result == 0 || n > 0 { let i = 0\n let k = 0\n while (i < n) invariant k == 0 || n > 0 invariant k < 5 { i++\n if (k == 3) { k = 9 } else { if (k < 4) { k = k + 2 } else { k = 0 } }\n }\n return k }", /^\? h — unproven: one turn of the loop may end with this invariant broken \(line 3\), for k < 5/],
  ["loop: a function called in it changes a global", "mut g = 0\nfn bump() { g = g + 1 }\nfn h(n: int) int ensures result == 0 { g = 0\n for (let i = 0; i < n; i++) invariant i >= 0 { bump() }\n return g }", /^✗ h\(1\) — h broke its promise/],
  ["loop: js called in it", "mut g = 0\nfn h(n: int) int ensures result == 0 || n > 0 { g = 0\n for (let i = 0; i < n; i++) invariant g == 0 { poke(i) }\n return g }", /^\? h — un\w+: it depends on/],
  ["loop: caught outside", "fn h(n: int) int ensures result <= 1 { let i = 0\n try { while (i < n) invariant i <= 3 { i++\n if (i == 3) { throw \"x\" } } } catch (e) { return i }\n return 0 }", /^✗ h\(3\) — h broke its promise/],
  ["loop: for of", "fn h(n: int) int ensures result >= 0 { let s = 0\n for (let v of [1, 2, 3]) invariant s >= 0 { s = 5 }\n return s }", /^✓ h — proved: it keeps its promises for every input/],
  ['multiplying unknowns', 'fn h(a: int, b: int, c: int) int ensures result == a * c + b * c { return (a + b) * c }', /^✓ h/],
  ['too hard', 'fn h(a: int, b: int) int requires a > 1 && a < 2000000000 && b > 1 && b < 2000000000 ensures result != 2305843009213693951 { return a * b }', /^\? h — unproven: ran out of time.*Tested with \d+ inputs: kept/],
  ['useless: true', 'fn h(x: int) int ensures true { return x }', /^✓ h — proved: .*input\. ensures true \(line 1\) adds nothing: it always holds\.$/],
  ['useless: two', 'fn h(x: int) int ensures result == result ensures result * 0 == 0 { return x }', /input\. ensures result == result \(line 1\) adds nothing: it always holds\. ensures result \* 0 == 0 \(line 1\) adds nothing/],
  ['useless: requires says it already', 'fn h(x: int) int requires x > 3 ensures x > 2 ensures result >= x { return x }', /requires\. ensures x > 2 \(line 1\) adds nothing: it always holds\.$/],
  ['useless: the one before says it already', 'fn h(x: int) int ensures result > 5 ensures result > 3 { return max(x, 6) }', /input\. ensures result > 3 \(line 1\) adds nothing: it always holds, if the ones before it do\.$/],
  ['useless: only looks at what comes in', 'fn h(x: int) int ensures x < 90 || x > 3 || k(x) > 0 { return x }\nfn k(x: int) int { return x }\nfn j(x: num) num ensures 2 > 1 { return x }', /^✓ h .*adds nothing.*\n✓ j .*adds nothing/],
  ['not useless', 'mut g = 0\nfn h(x: int) int ensures result == x ensures g == 1 { g = 1\n return x }', /^✓ h — proved: it keeps its promises for every input\.$/],
  ['breaks, but js would really happen', 'fn h(x: int) int ensures x < 90 { return roll() }', /^\? h — unproven: h\(\d+\) — this should break it, but that was not run: it uses roll\(\), which would really happen\./],
  ['js plain import: the line of the call', 'import fn roll(n: int) int from "js"\nfn g() int ensures result > 0 {\n return roll(2) }', /^\? g — unprovable: it depends on what roll\(\) gives back \(line 3\)/],
  ["loop: says too little", "fn h(n: int) int requires n >= 0 && n < 1000 ensures result >= 0 { let s = 0\n for (let i = 0; i < n; i++) invariant i >= 0 { s = s + i }\n return s }", /^\? h — unproven: the invariant of the loop doesn't say enough \(line 2\), for result >= 0\. .*Tested with \d+ inputs: kept/],
  ["loop: needs one", "fn h(n: int) int requires n >= 0 && n < 1000 ensures result >= 0 { let s = 0\n for (let i = 0; i < n; i++) { s = s + i }\n return s }", /^\? h — unproven: this loop needs an invariant \(line 2\), for result >= 0\. It is checked while it runs\. Tested with \d+ inputs: kept\.$/],
  ["loop: guessed: one grows twice as fast", "fn dbl(n: int) int requires n >= 0 ensures result == n * 2 { let s = 0\n for (let i = 0; i < n; i++) { s = s + 2 }\n return s }", /^✓ dbl — proved: it keeps its promises for every input/],
  ["loop: guessed: from 1 to n", "fn le(n: int) int requires n >= 1 && n < 1000000 ensures result == n { let s = 0\n for (let i = 1; i <= n; i++) { s++ }\n return s }", /^✓ le — proved: it keeps its promises for every input/],
  ["loop: guessed: down to 0", "fn down(n: int) int requires n >= 0 ensures result == 0 { while (n > 0) { n-- }\n return n }", /^✓ down — proved: it keeps its promises for every input/],
  ["loop: guessed: with break", "fn brk(n: int) int ensures result <= 7 && result >= 0 { let i = 0\n while (i < n) { if (i == 7) { break }\n i++ }\n return i }", /^✓ brk — proved: it keeps its promises for every input/],
  ["loop: guessed: gcd", "fn gcd(a: int, b: int) int requires a > 0 && b >= 0 ensures result > 0 { while (b != 0) { let t: int = a % b\n a = b\n b = t }\n return a }", /^✓ gcd — proved: it keeps its promises for every input/],
  ["loop: guessed: two loops", "fn nest(n: int) int ensures result >= 0 { let c = 0\n for (let i = 0; i < n; i++) { for (let j = 0; j < n; j++) { c = j } }\n return c }", /^✓ nest — proved: it keeps its promises for every input/],
  ["loop: guessed: half of it written", "fn sum(n: int) int requires n >= 0 && n < 1000 ensures result >= 0 { let s = 0\n for (let i = 0; i < n; i++) invariant s >= 0 && s <= i * 1000 { s = s + i }\n return s }", /^✓ sum — proved: it keeps its promises for every input/],
  ["loop: guessed: in a function without promises", "fn up(n: int) int { let i = 0\n while (i < n) { i++ }\n return i }\nfn u(n: int) int ensures result >= 0 { return up(n) }", /^✓ u — proved: it keeps its promises for every input\.$/],
  ["loop: guessed: a global", "mut g = 0\nfn h(n: int) int ensures g >= 0 && g <= 1000 { g = 0\n while (g < 1000 && n > g) { g++ }\n return 1 }", /^✓ h — proved/],
  ["loop: guessed, but broken", "fn bad(n: int) int ensures result < 50 { let i = 0\n while (i < n) { i++ }\n return i }", /^✗ bad\(\d+\) — bad broke its promise: result < 50/],
  ["region: inside", "region a: int[10]\nfn g(i: int) ensures a.length == 10 requires i >= 0 && i < 10 { a[i] = 1 }", /^✓ g — proved: [^.]*\. Every index is inside its region\./],
  ["region: can be outside", "region a: int[10]\nfn g(i: int) int requires i >= 0 && i <= 10 ensures true { return a[i] }", /^✓ g — proved: [^.]*\. It can stop: outside the region \(line 2\), like g\(10\)\. ensures/],
  ["region: a parameter", "fn g(r: region int, i: int) int requires i >= 0 && i < r.length ensures true { return r[i] }", /^✓ g — proved: [^.]*\. Every index is inside its region\./],
  ["region: a parameter, can be outside", "fn g(r: region int, i: int) int requires i >= 0 ensures true { return r[i] }", /^✓ g — proved: [^.]*\. It may stop: outside the region \(line 1\)\. ensures/],
  ["region: a loop over it", "fn g(r: region int) ensures true { for (let i = 0; i < r.length; i++) { r[i] = i } }", /Every index is inside its region\./],
  ["region: a loop, one too far", "fn g(r: region int) ensures true { for (let i = 0; i <= r.length; i++) { r[i] = i } }", /It may stop: outside the region \(line 1\)\. ensures/],
  ["region: two lengths", "fn g(r: region int, s: region int) ensures true { for (let i = 0; i < r.length; i++) { s[i] = r[i] } }", /It may stop: outside the region/],
  ["region: passed on", "region a: int[10]\nfn g(i: int) int requires i >= 0 && i < a.length ensures true { return h(a, i) }\nfn h(r: region int, i: int) int { return r[i] }", /Every index is inside its region\./],
  ["region: passed on, wrong call", "region a: int[10]\nfn g() int ensures true { return h(a, 10) }\nfn h(r: region int, i: int) int requires i >= 0 && i < r.length { return r[i] }", /^✗ g\(\) — h was called wrongly on line 2/],
  ["region: it may be frozen", "region a: int[10]\nfn g(i: int) requires i >= 0 && i < 10 ensures true { a[i] = 1 }\nfn k() { freeze(a) }", /It may stop: the region is frozen \(line 2\)\. Every index is inside its region\./],
  ["region: a list in a struct", "struct P { v: int[4] }\nregion ps: P[3]\nfn g(i: int, j: int) int requires i >= 0 && i < 3 && j >= 0 && j <= 4 ensures true { return ps[i].v[j] }", /It can stop: outside the region \(line 3\), like g\(\d, 4\)/],
  ["region: not followed, so not said", "region a: int[10]\nfn g(i: int) int requires i >= 0 && i < 10 ensures true { return a[i] + h(3) }\nfn h(n: int) int ensures true { if (n < 1) { return a[n + 12] }\n return h(n - 1) }", /^✓ g — proved: [^.]*\. ensures true/],
  ["stored: written and read", "region a: int[10]\nfn rw(i: int) int requires i >= 0 && i < 10 ensures result == 5 { a[i] = 5\n return a[i] }", /^✓ rw — proved: it keeps its promises for every input/],
  ["stored: another place between", "region a: int[10]\nfn rw2(i: int, j: int) int requires i >= 0 && i < 10 && j >= 0 && j < 10 && i != j ensures result == 5 { a[i] = 5\n a[j] = 6\n return a[i] }", /^✓ rw2 — proved: it keeps its promises for every input/],
  ["stored: maybe the same place", "region a: int[10]\nfn rw3(i: int, j: int) int requires i >= 0 && i < 10 && j >= 0 && j < 10 ensures result == 5 { a[i] = 5\n a[j] = 6\n return a[i] }", /^✗ rw3\((\d), \1\) — rw3 broke its promise/],
  ["stored: two names for one region", "region a: int[10]\nfn alias(r: region int) requires r.length == 10 ensures a[0] == 1 { a[0] = 1\n r[0] = 2 }", /^\? alias — unproven: it depends on what is in a text, a list or a region/],
  ["stored: fields of a struct", "struct P { x: int\n y: num\n on: bool\n k: u8\n w: int }\nregion ps: P[20]\nfn fld(i: int) requires i >= 0 && i < 20 ensures ps[i].x == 3 && ps[i].on && ps[i].k == 44 && ps[i].w == 9 { ps[i].w = 9\n ps[i].x = 3\n ps[i].on = true\n ps[i].k = 300 }", /^✓ fld — proved: it keeps its promises for every input.*Every index is inside/],
  ["stored: a byte", "region by: u8[16]\nfn byt(i: int) int requires i >= 0 && i < 16 ensures result == 255 { by[i] = -1\n return by[i] }", /^✓ byt — proved: it keeps its promises for every input/],
  ["stored: a short", "region sb: i16[16]\nfn sh(i: int) int requires i >= 0 && i < 16 ensures result == -1 { sb[i] = 65535\n return sb[i] }", /^✓ sh — proved: it keeps its promises for every input/],
  ["stored: in one way only", "region a: int[10]\nfn br(c: bool) int ensures result == 1 || !c { a[1] = 7\n if (c) { a[1] = 1 }\n return a[1] }", /^✓ br — proved: it keeps its promises for every input/],
  ["stored: js in between", "region a: int[10]\nfn js(c: bool) int ensures result == 7 { a[1] = 7\n poke()\n return a[1] }", /^\? js — unprovable: it depends on a region that poke\(\) may change \(line 3\)/],
  ["stored: one more", "region a: int[10]\nfn inc(i: int) requires i >= 0 && i < 10 && a[i] == 4 ensures a[i] == 5 { a[i] = a[i] + 1 }", /^✓ inc — proved: it keeps its promises for every input.*Every index is inside/],
  ["stored: by a function", "region a: int[10]\nfn setp(r: region int, i: int, v: int) requires i >= 0 && i < r.length ensures r[i] == v { r[i] = v }\nfn uses() int ensures result == 8 { setp(a, 3, 8)\n setp(a, 4, 9)\n return a[3] }", /✓ uses — proved: it keeps its promises for every input\./],
  ["stored: kept by a loop", "region a: int[10]\nfn inv(n: int) int ensures result == 2 { a[0] = 2\n for (let i = 1; i < 10; i++) invariant i >= 1 && a[0] == 2 { a[i] = 0 }\n return a[0] }", /^✓ inv — proved: it keeps its promises for every input/],
  ["stored: changed by a loop", "region a: int[10]\nfn clr2(n: int) ensures a[3] == 0 { for (let i = 0; i < n; i++) { a[3] = 0 } }", /^\? clr2 — unproven: this loop needs an invariant \(line 2\)/],
  ["stored: by a function that calls itself", "region a: int[10]\nfn rc(n: int) int ensures a[3] == 0 { a[3] = 0\n if (n > 0) { return rc(n - 1) }\n return 1 }", /^✓ rc — proved: it keeps its promises for every input/],
  ["stored: not by its promise", "region a: int[10]\nfn g() int ensures a[3] == 0 { a[3] = 0\n rc(2)\n return 1 }\nfn rc(n: int) int ensures result == 1 { if (n > 0) { a[3] = n\n return rc(n - 1) }\n return 1 }", /^\? g — unproven: it depends on what rc\(\) gives back, and its promise doesn't say enough|^✗ g/],
  ["stored: a half of it is another one", "region sb: i16[16]\nregion a: int[10]\nfn g(r: region i16, i: int) int requires r.length == 16 && i >= 0 && i < 16 ensures result == 9 { sb[3] = 9\n r[i] = 4\n return sb[3] }", /^\? g — unproven/],
  ["stored: only if c", "region a: int[10]\nfn g(c: bool) int ensures result == 1 { a[1] = 7\n if (c) { a[1] = 1 }\n return a[1] }", /^✗ g\(false\) — g broke its promise/],
  ["stored: only if not c", "region a: int[10]\nfn g(c: bool) int ensures result == 1 { a[1] = 7\n if (c) { } else { a[1] = 1 }\n return a[1] }", /^✗ g\(true\) — g broke its promise/],
  ["stored: lost in a loop", "region a: int[10]\nfn g(n: int) int ensures result == 2 { a[0] = 2\n for (let i = 0; i < n; i++) { a[0] = i + i }\n return a[0] }", /^✗ g\(\d+\) — g broke its promise/],
  ["stored: regions of other sizes", "region sb: i16[16]\nregion a: int[10]\nfn g(i: int) int requires i >= 0 && i < 16 ensures result == 5 { a[2] = 5\n sb[i] = 1\n return a[2] }", /^✓ g — proved/],
  ["num: half of it", "fn half(a: num) num requires a >= 0.0 ensures result <= a && result >= 0.0 { return a / 2.0 }", /^✓ half — proved: it keeps its promises for every input/],
  ["num: clamp", "fn cl(x: num) num requires x == x ensures result >= 0.0 && result <= 1.0 { return clamp(x, 0.0, 1.0) }", /^✓ cl — proved: it keeps its promises for every input/],
  ["num: clamp by hand", "fn byhand(x: num) num ensures result >= 0.0 && result <= 1.0 { if (x > 1.0) { return 1.0 }\n if (x > 0.0) { return x }\n return 0.0 }", /^✓ byhand — proved: it keeps its promises for every input/],
  ["num: plus 5", "fn ten(x: num) num requires x >= 0.0 && x <= 10.0 ensures result <= 15.0 && result >= 5.0 { return x + 5.0 }", /^✓ ten — proved: it keeps its promises for every input/],
  ["num: a square", "fn sq(x: num) num requires x == x ensures result >= 0.0 { return x * x }", /^✓ sq — proved: it keeps its promises for every input/],
  ["num: two sides", "fn area(w: num, h: num) num requires w >= 0.0 && w <= 100.0 && h >= 0.0 && h <= 50.0 ensures result <= 5000.0 && result >= 0.0 { return w * h }", /^✓ area — proved: it keeps its promises for every input/],
  ["num: floor of less than 10", "fn fl2(x: num) int requires x >= 0.0 && x < 10.0 ensures result <= 9 { return floor(x) }", /^✓ fl2 — proved: it keeps its promises for every input/],
  ["num: a part of the whole", "fn pct(a: int, b: int) num requires a >= 0 && b > 0 && a <= b ensures result >= 0.0 && result <= 1.0 { return a / b }", /^✓ pct — proved: it keeps its promises for every input/],
  ["num: sqrt", "fn root(x: num) num requires x >= 0.0 && x <= 100.0 ensures result <= 10.0 { return sqrt(x) }", /^✓ root — proved: it keeps its promises for every input/],
  ["num: random", "fn rnd() num ensures result >= 0.0 && result < 1.0 { return random() }", /^✓ rnd — proved: it keeps its promises for every input/],
  ["num: a dice", "fn dice() int ensures result >= 1 && result <= 7 { return floor(random() * 6.0) + 1 }", /^✓ dice — proved: it keeps its promises for every input/],
  ["num: minus", "fn neg(x: num) num requires x > 0.0 ensures result < 0.0 { return -x }", /^✓ neg — proved: it keeps its promises for every input/],
  ["num: the other way round", "fn tri(a: num) num ensures result == a * 3.0 || a != a { return 3.0 * a }", /^✓ tri — proved: it keeps its promises for every input/],
  ["num: 0.1 + 0.2 is not 0.3", "fn point() num ensures result != 0.3 { return 0.1 + 0.2 }", /^✓ point — proved: it keeps its promises for every input/],
  ["num: stays on the screen", "fn bounce(x: num, v: num) num requires x >= 0.0 && x <= 300.0 && v >= -5.0 && v <= 5.0 ensures result >= 0.0 && result <= 300.0 { let n = x + v\n if (n < 0.0) { return 0.0 }\n if (n > 300.0) { return 300.0 }\n return n }", /^✓ bounce — proved: it keeps its promises for every input/],
  ["num: lerp", "fn lo(x: num) num requires x >= 0.0 && x <= 1.0 ensures result >= 2.0 && result <= 4.0 { return lerp(2.0, 4.0, x) }", /^✓ lo — proved: it keeps its promises for every input/],
  ["num: the middle of two", "fn avg(a: num, b: num) num requires a >= 0.0 && b >= 0.0 && a <= 10.0 && b <= 10.0 ensures result <= 10.0 && result >= 0.0 { return (a + b) / 2.0 }", /^✓ avg — proved: it keeps its promises for every input/],
  ["num: clamp of nan", "fn cln(x: num) num ensures result >= 0.0 && result <= 1.0 { return clamp(x, 0.0, 1.0) }", /^✗ cln\(NaN\) — cln broke its promise/],
  ["num: just not less", "fn ten2(x: num) num requires x >= 0.0 && x <= 10.0 ensures result < 15.0 { return x + 5.0 }", /^✗ ten2\(10\) — ten2 broke its promise/],
  ["num: a square of nan", "fn sqn(x: num) num ensures result >= 0.0 { return x * x }", /^✗ sqn\(NaN\) — /],
  ["num: too large to add 1", "fn inc(x: num) num requires x >= 0.0 ensures result > x { return x + 1.0 }", /^✗ inc\(\d.*e\+\d+\) — inc broke its promise/],
  ["num: infinity", "fn sub(a: num, b: num) num requires a >= b ensures result >= 0.0 { return a - b }", /^✗ sub\(-?Infinity, -?Infinity\) — /],
  ["num: floor can stop", "fn g(x: num) int ensures result == floor(x) { return floor(x) }", /^✓ g — proved: .* It can stop: this num does not fit an int \(line 1\), like g\(.*\)\./],
  ["num: needs the exact digits", "fn g(x: num) num requires x >= 0.0 && x <= 10.0 ensures result >= 0.0 { return x * x - x * x }", /^\? g — unproven: a calculation with nums here can't be followed exactly \(line 1\), for result >= 0\.0\. It is checked while it runs\. Tested with \d+ inputs: kept/],
  ["text: slice", "fn short(s: str, n: int) str requires n >= 0 ensures result.length <= n { return s.slice(0, n) }", /^✓ short — proved: it keeps its promises for every input/],
  ["text: cut off with dots", "fn short2(s: str) str ensures result.length <= 10 { if (s.length <= 10) { return s }\n return s.slice(0, 7) + \"...\" }", /^✓ short2 — proved: it keeps its promises for every input/],
  ["text: equal", "fn same(s: str) bool ensures result == (s == \"ab\") { return s == \"ab\" }", /^✓ same — proved: it keeps its promises for every input/],
  ["text: equal to a known one", "fn two(s: str) int requires s == \"ab\" ensures result == 2 { return s.length }", /^✓ two — proved: it keeps its promises for every input/],
  ["text: +", "fn cat(a: str, b: str) str ensures result.length >= a.length { return a + b }", /^✓ cat — proved: it keeps its promises for every input/],
  ["text: empty", "fn empty(s: str) bool ensures result == (s.length == 0) { return s == \"\" }", /^✓ empty — proved: it keeps its promises for every input/],
  ["text: a name for nobody", "fn name(s: str) str ensures result != \"\" { if (s == \"\") { return \"nobody\" }\n return s }", /^✓ name — proved: it keeps its promises for every input/],
  ["text: trim", "fn tr(s: str) str ensures result.length <= s.length { return s.trim() }", /^✓ tr — proved: it keeps its promises for every input/],
  ["text: charAt", "fn first(s: str) str requires s != \"\" ensures result.length == 1 { return s.charAt(0) }", /^✓ first — proved: it keeps its promises for every input/],
  ["text: an index", "fn firsti(s: str) str requires s != \"\" ensures result.length == 1 { return s[0] }", /^✓ firsti — proved: it keeps its promises for every input/],
  ["text: includes", "fn inc(s: str, t: str) bool ensures !result || t.length <= s.length { return s.includes(t) }", /^✓ inc — proved: it keeps its promises for every input/],
  ["text: one of two", "fn level(x: int) str ensures result == \"low\" || result == \"high\" { if (x > 5) { return \"high\" }\n return \"low\" }", /^✓ level — proved: it keeps its promises for every input/],
  ["text: a password", "fn pw(s: str) bool ensures !result || s.length >= 8 { return s.length >= 8 && s != \"password\" }", /^✓ pw — proved: it keeps its promises for every input/],
  ["text: equal is equally long", "fn eqlen(a: str, b: str) bool requires a == b ensures result { return a.length == b.length }", /^✓ eqlen — proved: it keeps its promises for every input/],
  ["text: the last letter", "fn last(s: str) str requires s.length > 0 ensures result.length == 1 { return s[s.length - 1] }", /^✓ last — proved: it keeps its promises for every input/],
  ["text: without the last letter", "fn init(s: str) str requires s != \"\" ensures result.length == s.length - 1 { return s.slice(0, -1) }", /^✓ init — proved: it keeps its promises for every input/],
  ["text: the same or three", "fn cutn(s: str) str ensures result == s || result.length == 3 { if (s.length < 3) { return s }\n return s.substring(0, 3) }", /^✓ cutn — proved: it keeps its promises for every input/],
  ["text: a loop over it", "fn loop(s: str) int ensures result <= s.length { let i = 0\n while (i < s.length) { i++ }\n return i }", /^✓ loop — proved: it keeps its promises for every input/],
  ["text: indexOf", "fn find(s: str, t: str) int ensures result < s.length || t == \"\" { let i: int = s.indexOf(t)\n return i }", /^✓ find — proved: it keeps its promises for every input/],
  ["text: counting a letter", "fn count(s: str) int ensures result >= 0 && result <= s.length { let n = 0\n for (let i = 0; i < s.length; i++) { if (s[i] == \"a\") { n++ } }\n return n }", /^✓ count — proved: it keeps its promises for every input/],
  ["text: into a region", "region buf: int[100]\nfn copy(s: str) requires s.length <= 100 { let i = 0\n while (i < s.length) { buf[i] = i\n i++ }\n }", /^✓ copy — proved: .* Every index is inside its region/],
  ["text: .length leaves a region alone", "region buf: int[100]\nfn keep(s: str) ensures buf[3] == 7 { buf[3] = 7\n let i = 0\n while (i < s.length) { i++ }\n }", /^✓ keep — proved/],
  ["text: one too long", "fn short3(s: str) str ensures result.length <= 9 { if (s.length <= 10) { return s }\n return s.slice(0, 7) + \"...\" }", /^✗ short3\("a{10}"\) — short3 broke its promise/],
  ["text: trim is not the same", "fn bad(s: str) str ensures result == s { return s.trim() }", /^✗ bad\("\s*"\) — bad broke/],
  ["text: a known one that breaks it", "fn notx(s: str) int ensures result != 3 { if (s == \"xyzzy\") { return 3 }\n return 0 }", /^✗ notx\("xyzzy"\) — /],
  ["text: how long an int is", "fn g(n: int) str requires n >= 0 && n < 100 ensures result.length <= 2 { return \"\" + n }", /^✓ g — proved/],
  ["text: worked out", "fn g() str ensures result == \"AB\" { return \"ab\".toUpperCase() }", /^✓ g — proved/],
  ["text: upper case can be longer", "fn up(s: str) str ensures result.length == s.length { return s.toUpperCase() }", /^\? up — unproven: it depends on what is in a text/],
  ["text: a method not known here", "fn g(s: str) str ensures result.length <= s.length { return s.normalize() }", /^\? g — unprovable: it depends on what s\.normalize\(\) gives back/],
  ["text: half an emoji", "fn g(s: str) bool requires s.length > 1 ensures result { let h: str = s.slice(0, 1)\n return s.startsWith(h) }", /^[?✗] g/],
  ["list: its length", "fn three() int ensures result == 3 { let b = [1, 2, 3]\n return b.length }", /^✓ three — proved: it keeps its promises for every input/],
  ["list: push and pop", "fn pushpop(n: int) int ensures result == n { let b = [1, 2]\n b.push(n)\n return b.pop() }", /^✓ pushpop — proved: it keeps its promises for every input/],
  ["list: what was written", "fn setget(l: arr, i: int, v: int) ensures l[i] == v requires i >= 0 { l[i] = v }", /^✓ setget — proved: it keeps its promises for every input/],
  ["list: push makes it longer", "fn grow(l: arr, v: int) ensures l[l.length - 1] == v && l.length > 0 { l.push(v) }", /^✓ grow — proved: it keeps its promises for every input/],
  ["list: outside is 0", "fn out(l: arr) int ensures result == 0 { return l[l.length] }", /^✓ out — proved: it keeps its promises for every input/],
  ["list: a new one is another one", "fn own(a: arr) ensures a[0] == 1 { a[0] = 1\n let b = [5]\n b[0] = 2 }", /^✓ own — proved: it keeps its promises for every input/],
  ["list: counting", "fn cnt(l: arr) int ensures result >= 0 && result <= l.length { let n = 0\n for (let x of l) { if (x > 3) { n++ } }\n return n }", /^✓ cnt — proved: it keeps its promises for every input/],
  ["list: building one", "fn mk(n: int) arr requires n >= 0 ensures result.length == n { let b: arr = []\n let i = 0\n while (i < n) { b.push(i)\n i++ }\n return b }", /^✓ mk — proved: it keeps its promises for every input/],
  ["list: of nums", "fn nums(x: num) num ensures result >= 0.0 { let b = [0.5, 1.5]\n b.push(absNum(x))\n return b[2] }", /^✓ nums — proved: it keeps its promises for every input/],
  ["list: of texts", "fn strs(s: str) int ensures result == s.length { let b = [\"a\", s]\n return b[1].length }", /^✓ strs — proved: it keeps its promises for every input/],
  ["list: the largest", "fn maxi(l: arr) int ensures result >= 0 { let m = 0\n for (let x of l) { if (x > m) { m = x } }\n return m }", /^✓ maxi — proved: it keeps its promises for every input/],
  ["list: emptying it", "fn clr(l: arr) ensures l.length == 0 { while (l.length > 0) { l.pop() } }", /^✓ clr — proved: it keeps its promises for every input/],
  ["list: +=", "fn upd(l: numarr) ensures l.length >= 1 { l[0] += 1.0 }", /^✓ upd — proved: it keeps its promises for every input/],
  ["list: the last place", "fn lastpos(l: arr) int requires l.length > 2 ensures result < l.length && result > 0 { return l.length - 1 }", /^✓ lastpos — proved: it keeps its promises for every input/],
  ["list: a copy", "fn d(l: arr) arr ensures result.length == l.length { let b: arr = []\n for (let x of l) { b.push(x * 2) }\n return b }", /^✓ d — proved: it keeps its promises for every input/],
  ["list: a filter", "fn e(l: arr) arr ensures result.length <= l.length { let b: arr = []\n for (let x of l) { if (x > 0) { b.push(x) } }\n return b }", /^✓ e — proved: it keeps its promises for every input/],
  ["list: an invariant about an item", "fn h(l: arr) ensures l.length == 0 || l[0] == 0 { for (let i = 0; i < l.length; i++) invariant i == 0 || l[0] == 0 { l[i] = 0 } }", /^✓ h — proved: it keeps its promises for every input/],
  ["list: one that breaks it", "fn firstb(l: arr) int ensures result == 0 { return l[0] }", /^✗ firstb\(\[1\]\) — /],
  ["list: two names for one list", "fn two(a: arr, b: arr) ensures a[0] == 1 { a[0] = 1\n b[0] = 2 }", /^\? two — unproven: it may break when a and b are the same list/],
  ["list: js may change it", "fn g(l: arr) ensures l.length == 1 || l.length != 1 && l[0] == 1 { l[0] = 1\n l.reverse() }", /^[?✗] g/],
  ["list: after pop there is 0", "fn g(l: arr) requires l.length == 2 ensures l[1] == 0 && l.length == 1 { l.pop() }", /^✓ g — proved: it keeps its promises for every input/],
  ["list: pop of an empty one", "fn g() int ensures result == 0 { let b: arr = []\n b[-1] = 5\n return b.pop() }", /^✓ g — proved: it keeps its promises for every input/],
  ["list: before its start", "fn g() ensures true { let b = [1]\n b[-1] = 5\n ok(b) }\nfn ok(b: arr) requires b[-1] == 5 && b.length == 1 { }", /✓ g — proved: it keeps its promises for every input/],
  ["list: a hole", "fn g(l: arr) requires l.length == 0 ensures l[5] == 1 && l[3] == 0 && l.length == 6 { l[5] = 1 }", /^✓ g — proved: it keeps its promises for every input/],
  ["list: nan in a list", "fn g() num ensures result == 0.0 { let b = [0.5]\n b[0] = 0.0 / 0.0\n return b[0] }", /^✓ g — proved: it keeps its promises for every input/],
  ["list: a nan that comes in", "fn g(x: num) num ensures result == x { let b = [x]\n return b[0] }", /^✗ g\(NaN\) — /],
  ["list: in another function", "fn put(l: arr) { l.push(1) }\nfn g(l: arr) ensures l.length > 0 { put(l) }", /✓ g — proved: it keeps its promises for every input/],
  ["list: endless", "fn g(a: arr) ensures a.length >= 0 { let d: arr = [1, 2]\n while (d.length > 0) { a.pop() } }", /^✓ g/],
  ["list: huge, in the message", "fn g(l: arr) ensures l.length < 9 { l[4000000000] = 1 }", /^✗ g\(\[\]\) — g broke its promise: l\.length < 9 \(line 1\), with l = \[null/],
  ["list: an index js rounds", "fn g() int ensures result == 2 { let b = [0]\n let i = 9007199254740993\n b[i] = 2\n b[i - 1] = 1\n return b[i] }", /^✗ g\(\) — /],
  ["list: an index that is too large", "fn g() int ensures result == 1 { let b = [0]\n b[5000000000] = 1\n return b.length }", /^✓ g — proved/],
  ["list: a loop changes the length", "fn g(a: arr, b: arr, n: int) requires b.length == 3 ensures b.length == 3 { for (let i = 0; i < n; i++) { a.push(1) } }", /^\? g — unproven/],
  ["list: a loop changes an item", "fn g(a: arr, n: int) requires a[0] == 5 ensures a[0] == 5 { for (let i = 0; i < n; i++) { a[0] = i } }", /^✗ g\(\[5\], /],
  ["list: a list from outside may be the same", "mut g0: arr = []\nfn keep(l: arr) { g0 = l }\nfn g(a: arr) ensures a[0] == 1 { a[0] = 1\n g0[0] = 2 }", /^\? g — unproven/],
  ['region: a struct copied in a loop', 'struct S { x: int }\nregion c: S[4]\nfn h() { c[0] = c[1] }\nfn g(v: int, n: int) int ensures result == 3 { c[1].x = v\n c[0].x = 3\n let i = 0\n while (i < n) { h()\n i++ }\n return c[0].x }', /^[✗?] g/],
  ['js named like a helper', 'region a: int[4]\nimport fn setItem(x: int) from "js"\nfn g(n: int) int ensures result == 3 { a[0] = 3\n let i = 0\n while (i < n) { setItem(i)\n i++ }\n return a[0] }', /^\? g/],
  ['js named like an error', 'import fn __throwaway(x: int) from "js"\nfn g(k: int) int ensures result > 0 { if (k < 1) { __throwaway(1) }\n return k }', /^[✗?] g/],
  ['js named like something quiet', 'mut g = 0\nexport fn w(v: int) { g = v }\nimport fn log(x: int) from "js"\nfn f() int ensures result == 3 { g = 3\n log(1)\n return g }', /^\? f — unprovable: it depends on a variable outside that log/],
  ['js named like something quiet, in a loop', 'mut g = 0\nexport fn w(v: int) { g = v }\nimport fn print(x: int) from "js"\nfn f(n: int) int ensures result == 3 { g = 3\n let i = 0\n while (i < n) { print(i)\n i++ }\n return g }', /^\? f/],
  ['an object of js becomes a text', 'mut g = 0\nexport fn w(v: int) { g = v }\nimport fn mk() js from "js"\nfn f() int ensures result == 3 { let i: int = mk()\n g = 3\n let s = "" + i\n return g }', /^\? f — unprovable: it depends on a variable outside/],
  ['a list with an object of js becomes a text', 'mut g = 0\nexport fn w(v: int) { g = v }\nimport fn mk() js from "js"\nfn f() int ensures result == 3 { let l = [mk()]\n g = 3\n let s = "" + l\n return g }', /^\? f/],
  ['a list with an object of js is printed', 'mut g = 0\nexport fn w(v: int) { g = v }\nimport fn mk() js from "js"\nfn f() int ensures result == 3 { let l = [mk()]\n g = 3\n print(l)\n return g }', /^\? f/],
  ['an object of js becomes a text, in a loop', 'region a: int[4]\nimport fn mk() js from "js"\nfn f(n: int) int ensures result == 3 { let o: int = mk()\n a[0] = 3\n let i = 0\n while (i < n) { let s = "" + o\n i++ }\n return a[0] }', /^\? f/],
  ['an int becomes a text where there is no js', 'mut g = 0\nfn f(i: int) int ensures result == 3 { g = 3\n let s = "" + i\n print(s)\n return g }', /^✓ f/],
  ['a text that is longer than the room for texts', 'fn t() str { return "' + 'x'.repeat(44400) + '" }\nfn f() int ensures result == 4400 { let s = "' + 'y'.repeat(4400) + '"\n return s.length }', /^✓ f/],
  ['a region after a long text', 'region a: int[2000]\nfn f(x: int) int ensures result == 3 { let t = "' + 'x'.repeat(66000) + '"\n let s = "abd"\n a[5] = x\n return s.length }', /^✓ f/],
  ['a promise that is not used is not named', 'import fn j(x: int) int from "js" ensures result >= 0\nfn g(n: int) int ensures result == n { return n }', /(^|\n)✓ g — proved: it keeps its promises for every input\./],
  ['one that is used in a loop is named', 'import fn j(x: int) int from "js" ensures result >= 0\nfn g(n: int) int ensures result >= 0 { let s = 0\n let i = 0\n while (i < n) { s = j(i)\n i++ }\n return s }', /✓ g — proved: .*, if j keeps its own/],
  ['one that is used further in is named', 'import fn j(x: int) int from "js" ensures result >= 0\nfn h(n: int) int { return j(n) }\nfn g(n: int) int ensures result >= 0 { return h(n) }', /✓ g — proved: .*, if j keeps its own/],
  ['js decides', 'import fn roll() int from "js"\nfn g() int ensures result >= 0 { return roll() }', /^\? g — unprovable: it depends on what roll\(\) gives back \(line 2\)\. It is checked while it runs\.$/],
  ['js that changes nothing', 'fn g(x: int) int ensures result >= 0 { let r: int = Math.max(x % 100, 0)\n return r }', /^\? g — unprovable: it depends on what Math\.max\(\) gives back \(line 1\)/],
  ['js breaks it', 'fn g(x: int) int ensures result >= 0 { let r: int = Math.min(x, 5)\n return r }', /^✗ g\(-1\) — /],
  ['random', 'fn g() int ensures result >= 1 && result <= 6 { return randInt(1, 6) }', /^\? g — unprovable: .*randInt\(\)/],
  ['nums', 'fn g(a: num) num requires a >= 0.0 ensures result <= a { return a / 2.0 }', /^✓ g — proved/],
  ['a num that breaks it', 'fn g(a: num) num ensures result >= 0.0 { return a }', /^✗ g\(-\S+\) — /],
  ['known nums', 'fn g(a: int) int ensures result == 3 { return floor(7.0 / 2.0) }', /^[✓?] g/],
  ['a variable outside', 'mut total = 0\nfn g(n: int) requires n > 0 ensures total > 0 { total = total + n }', /^[?✗] g/],
  ['a fixed value outside', 'let most = 10\nfn g(n: int) int ensures result <= most { if (n > most) { return most }\n return n }', /^✓/],
  ['a list', 'fn g(l: arr) int ensures result >= 0 { return l.length }', /^✓ g — proved/],
  // changes that are wrong for what was meant, but keep the promise as it is written
  ['clamp, always at an end', CLIP.replace('x < lo', 'x < hi'), /^✓/], ['clamp, the other end', CLIP.replace('x > hi', 'x > lo'), /^✓/],
  ['it stops before it returns', WRAP.replace('w > 0', 'w >= 0'), /^✓ g — proved.* It can stop: divide by zero/],
  ['it can stop', 'fn g(a: int, b: int) int ensures result == 1 && b != 0 { let q: int = a / b\n return 1 }', /^✓ g — proved.* It can stop: divide by zero \(line 1\), like g\(-?\d+, 0\)\. It can stop: the answer is too large for an int \(line 1\), like g\(-9223372036854775808, -1\)\.$/],
  ['it can\'t stop', 'fn g(a: int, b: int) int requires b > 0 ensures result == 1 { let q: int = a / b\n return 1 }', /^✓ g — proved: .*requires\.$/],
  ['nothing meets requires', 'fn g(x: int) int requires x > 5 && x < 5 ensures result == 1 { return 2 }', /^– g — nothing to prove: no input meets what it requires$/],
  ['throw', 'fn g(x: int) int ensures result > 0 { if (x <= 0) { throw "no" }\n return x }', /^✓/],
  ['try', 'fn g(x: int) int ensures result > 0 { try { return 1 } catch (e) { return 2 } }', /^(✓|\? g — unproven: it uses try)/],
  ['await', 'fn g(x: int) int ensures result == x { await sleep(1)\n return x }', /^✓ g — proved/],
  ['a variable after await', 'mut m = 0\nfn g(x: int) int ensures result == x { m = x\n await sleep(1)\n return m }', /^\? g — unprovable: it depends on a variable outside that other code, while it waits, may change\. It is checked/],
  ['js may change a variable', 'import fn poke(a: int) from "js"\nmut m = 0\nfn g(x: int) int ensures result == x { m = x\n poke(1)\n return m }', /^\? g — unprovable: it depends on a variable outside that poke\(\) may change \(line 4\)/],
  ['other files', '//// file: main.emit\nimport lib\nexport fn run() { lib.g(1) }\n//// file: lib.emit\npublic fn g(x: int) int ensures result > 0 {\n let i = 0\n let s = 1\n while (i < x) { i++\n s = s * i % 7 + 1 }\n return s }', /^\? (lib\.)?g — unproven: this loop needs an invariant \(lib\.emit, line 4\)/],
];
// [a right function, [from, to] …]: with any of these changes its promise is false
const FAULTS = [
  [CLIP, ['return lo', 'return hi + 1'], ['{ return lo }', '{ }'], ['{ return hi }', '{ }'], ['return x }', 'return x + 1 }'], ['return hi', 'return lo - 1'], ['lo <= hi', 'lo <= hi + 1'], ['x > hi', 'x > hi + 1']],
  [MIN, ['a < b', 'a > b'], ['a < b', 'b < 3'], ['return a', 'return b'], ['return b', 'return a'], ['a < b', 'a - b < 0']],
  [MAX3, ['b > m', 'b < m'], ['c > m', 'c > a'], ['m = c', 'm = b'], ['{ m = b }', '{ }'], ['let m = a', 'let m = 0']],
  [SIGN, ['x > 0) { r', 'x >= 0) { r'], ['return -1', 'return 1'], ['x < 0) { r', 'x < 1) { r'], ['return 0', 'return 1']],
  [ABS, ['x > -9223372036854775807 - 1', 'x > 0 || x < 5'], ['x < 0', 'x < -1'], ['0 - x', '1 - x'], ['x < 0', 'x > 0']],
  [HURT, ['left < 0', 'left < -1'], ['hp - hit', 'hp + hit'], ['left = 0', 'left = 1'], ['hit >= 0', 'hit >= -1'], ['hp >= 0 &&', '']],
  [WRAP, ['r < 0', 'r <= 0'], ['r + w', 'r - w'], ['x % w', 'x'], ['w > 0', 'w != 0'], ['{ r = r + w }', '{ }']],
];
// every operator, and ways through a function
const PROGRAMS = [
'+ - * / % & | ^ << >>'.split(' ').map((o,i)=>`fn a${i}(a: int, b: int) int { return a ${o} b }`).join('\n'),
'== != < > <= >='.split(' ').map((o,i)=>`fn c${i}(a: int, b: int) bool { return a ${o} b }`).join('\n'),
`fn n0(a: int, b: int) int { return -a + ~b }
fn n1(a: int, b: int) bool { return !(a < b) || a == 0 && b != 3 }
fn n2(a: int, b: int) int { if (a < b) { return a } else if (a == 7) { return 8 }
 let c = a - b
 c = c * 3
 return c }
fn n3(a: int, b: int) int { let s = 0
 for (let i = 0; i < 5; i++) { if (i == 3) { continue }
  s = s + a * i - b }
 return s }
fn n4(a: int, b: int) int { let i = 0
 while (true) { i++
  if (i > 8) { break } }
 return i + a }
fn n5(a: int, b: int) int { return n2(a, b) + n3(b, a) }
fn n6(a: int, b: int) int { return min(a, b) * abs(a) }
fn n7(a: int, b: int) int { let r: int = (a + b) / 2
 return r }
fn n8(a: int, b: int) num { let x: num = a
 return x * 1.5 + b }
fn n9(a: int, b: int) bool { let x: num = a
 return x / 2.0 > b }
fn m0(a: int, b: int) int { return floor(a * 0.5) }
fn m1(a: int, b: int) int { let c = a
 { let c = b
 c = c + 1 }
 return c }
fn m2(a: int, b: int) int { for (let i = 0; i < 3; i++) { for (let j = 0; j < 3; j++) { if (j * 2 == a) { return i + j } if (i == b) { break } } }
 return a }
fn m3(a: int, b: int) int { a += b
 a -= 3
 a *= 2
 return a }
fn m4(a: int, b: int) int { let t: bool = a > b
 if (t) { return 1 }
 return 2 }`].join('\n');

(async () => {
  const browser = await chromium.launch();
  let passed = 0, failed = 0;
  const report = (name, ok, more) => { if (ok) { passed++; console.log('PASS  ' + name); } else { failed++; console.log('FAIL  ' + name + '\n      ' + more); } };
  const open = async () => {
    const page = await browser.newPage();
    await page.route(/^https?:/, r => r.abort());
    await page.goto('file://' + FILE);
    await page.waitForFunction(() => typeof _promiseProve === 'function');
    return page;
  };
  const on = n => !FILTER || n.includes(FILTER);
  const page = await open();
  const prove = src => page.evaluate(async s => { const t = _promiseProve(s), o = []; try { for (const f of t.fns) { const x = await t.one(f); o.push(x.mark + ' ' + x.text); } return o.join('\n'); } catch (e) { return String(e.stack); } finally { t.done(); } }, src);
  const answers = async () => { for (const [n, src, want] of ANSWERS) if (on('answers: ' + n)) { const out = await prove(src); report('answers: ' + n, want.test(out), out); } };
  const faults = async () => {
    for (const [src, ...list] of FAULTS) for (const [a, b] of list) {
      const n = 'faults: ' + a + ' → ' + (b || 'nothing'); if (!on(n)) continue;
      if (src.split(a).length < 2) { report(n, false, 'not in the function'); continue; }
      const out = await prove(src.replace(a, b)); report(n, /^✗/.test(out), out);
    }
  };
  const operators = async () => {
    const page = await open();
    const r = await page.evaluate(src => {
 const fns=new Parser(new Lexer(src).tokenize()).parse().body.filter(f=>f.type==='FunctionDecl').map(f=>f.name);
 const ex=src.replace(/^fn /gm,'export fn ');
 const real=compile(ex);if(real.errors.length)return{bad:real.errors};
 const inst=new WebAssembly.Instance(new WebAssembly.Module(real.wasm),buildImportObject(real.imports,[]));_wasmMem=inst.exports.memory;
 _clauseProve=[];let pr;try{pr=compile(ex)}finally{_clauseProve=null}
 new WebAssembly.Module(pr.wasm);
 const m=_pvRead(pr.wasm),N=(w,v)=>BigInt.asIntN(w,v),U=(w,v)=>BigInt.asUintN(w,v);
 const V=(w,v)=>({w,v:N(w,v)});
 const bin={add:(a,b)=>a+b,sub:(a,b)=>a-b,mul:(a,b)=>a*b,div_s:(a,b)=>a/b,rem_s:(a,b)=>b===0n?0n:a%b,and:(a,b)=>a&b,or:(a,b)=>a|b,xor:(a,b)=>a^b,shl:(a,b,w)=>a<<U(w===64?6:5,b),shr_s:(a,b,w)=>a>>U(w===64?6:5,b),shr_u:(a,b,w)=>U(w,a)>>U(w===64?6:5,b)};
 const T={tt:true,ff:false,c:V,val:x=>x.v,isFalse:x=>x===false,and:(a,b)=>a&&b,or:(a,b)=>a||b,not:a=>!a,ite:(c,a,b)=>c?a:b,b2i:x=>V(32,x?1n:0n),i2b:x=>x.v!==0n,
  bin:(o,a,b)=>V(a.w,bin[o](a.v,b.v,a.w)),cmp:(o,a,b)=>{const u=/_u$/.test(o),x=u?U(a.w,a.v):a.v,y=u?U(a.w,b.v):b.v;switch(o.slice(0,2)){case'eq':return x===y;case'ne':return x!==y;case'lt':return x<y;case'gt':return x>y;case'le':return x<=y;case'ge':return x>=y}},
  conv:(k,x)=>k==='wrap'?V(32,x.v):k==='ext_s'?V(64,x.v):k==='ext_u'?V(64,U(32,x.v)):V(x.w,N(+/\d+/.exec(k)[0],x.v))};
 const E=[0n,1n,-1n,2n,-2n,3n,7n,10n,63n,64n,100n,-(2n**63n),2n**63n-1n,2n**53n+1n,-(2n**31n)];
 const res=[];let n=0;
 for(const name of fns){
  let bad=0,k=pr.functions.findIndex(f=>f.name===name),why='';
  for(const a of E)for(const b of E){
   n++;let want,got,stop=null;
   try{want=inst.exports[name](a,b)}catch(e){want='stop'}
   const imp={call:(f,as)=>{const o=buildImportObject(pr.imports,[])[f.mod][f.name];const conv=(x,t)=>t===0x7E?x.v:t===0x7F?Number(x.v):_pvNum(64,x.v);
     const r=o(...as.map((x,i)=>conv(x,f.type.params[i])));const t=f.type.results[0];return t===undefined?undefined:t===0x7E?V(64,BigInt.asIntN(64,r)):t===0x7F?V(32,BigInt(r|0)):V(64,_pvBits(64,r))},
    stop:(w,c)=>{if(c)stop=w},loc:()=>null,unknown:()=>V(64,0n),claim:()=>{}};
   try{const r=_pvExec(m,T,imp,k,[V(64,a),V(64,b)]);const t=m.funcs[k].results[0];
    got=stop?'stop':t===0x7E?r.r.v:t===0x7F?Number(r.r.v):_pvNum(64,r.r.v)}catch(e){got='ERR '+e.message+(e.pvWhy?'':e.stack.slice(0,200))}
   if(!Object.is(want,got)){bad++;if(bad===1)why=`(${a},${b}) real ${want} here ${got}`}
  }
  if(bad)res.push(name+': '+bad+' wrong, '+why);
 }
 return{bad:res,n,fns:fns.length};
    }, PROGRAMS);
    report('operators: ' + r.fns + ' functions, ' + r.n + ' calls', !r.bad.length, r.bad.join('\n      '));
  };
  const known = async (seed, count) => {
    const page = await open();
    const r = await page.evaluate(async ([seed, count]) => {
      let s=seed;const R=n=>{s=s+0x6D2B79F5|0;let x=Math.imul(s^s>>>15,1|s);x=x+Math.imul(x^x>>>7,61|x)^x;return((x^x>>>14)>>>0)%n},P=l=>l[R(l.length)];
 const K=['0','1','-1','2','3','7','10','63','100','-9223372036854775807','9223372036854775807'];
 const I=(d,v)=>{const k=d<=0?R(2):R(9);if(k===0)return P(v);if(k===1)return P(K);if(k===2)return P(['abs','-'])==='abs'?`abs(${I(d-1,v)})`:`(0 - ${I(d-1,v)})`;if(k===3)return`${P(['min','max'])}(${I(d-1,v)}, ${I(d-1,v)})`;
  return`(${I(d-1,v)} ${P(['+','-','*','%','&','|','^','<<','>>','+','-'])} ${I(d-1,v)})`};
 const C=(d,v)=>{const k=d<=0?0:R(5);if(k===1)return`(${C(d-1,v)} ${P(['&&','||'])} ${C(d-1,v)})`;if(k===2)return`!(${C(d-1,v)})`;return`${I(d-1,v)} ${P(['==','!=','<','>','<=','>='])} ${I(d-1,v)}`};
 const block=(d,v)=>{let o='',n=1+R(3);for(let i=0;i<n;i++){const k=R(d>0?6:3);if(k===0)o+=`c = ${I(2,v)}\n`;else if(k===1)o+=`d = d + ${I(1,v)}\n`;else if(k===2)o+=`let e: int = ${I(1,v)} / ${I(1,v)}\n c = c ^ e\n`;
   else if(k===3)o+=`if (${C(2,v)}) {\n${block(d-1,v)}}\n`;else if(k===4)o+=`if (${C(1,v)}) {\n${block(d-1,v)}} else {\n${block(d-1,v)}}\n`;else o+=P([`if (${C(1,v)}) { return ${I(1,v)} }\n`,`for (let i = 0; i < ${1+R(4)}; i++) {\n${block(d-1,v.concat('i'))}}\n`])}return o};
 const cnt={};let bad=[],n=0,conf=0;
 while(n<count&&bad.length<3){
  const v=['a','b','c','d'],body=`let c = a\nlet d = 0\n${block(2,v)}${R(3)?'':'c = h(c)\n'}return ${I(1,v)} }`,h=`fn h(a: int) int { if (a > 5) { return a - 1 }\n return a }\n`;
  n++;let t,outs=new Set();
  const ins=[];for(let a=-4n;a<4n;a++)for(let b=-4n;b<4n;b++)ins.push([a,b]);
  try{const r=compile(h+'export fn g(a: int, b: int) int {\n'+body);if(r.errors.length)throw new Error(r.errors[0]);
   const m=new WebAssembly.Module(r.wasm),x=new WebAssembly.Instance(m,buildImportObject(r.imports,[]));_wasmMem=x.exports.memory;
   for(const q of ins)try{outs.add(x.exports.g(...q))}catch(e){}
  }catch(x){cnt['no: '+x.message.slice(0,60)]=(cnt['no: '+x.message.slice(0,60)]||0)+1;continue}
  const l=[...outs].sort((a,b)=>a<b?-1:1);if(!l.length){cnt.stops=(cnt.stops||0)+1;continue}
  const lo=l[0],hi=l[l.length-1],mid=P(l),L=x=>x===-(2n**63n)?'(-9223372036854775807 - 1)':''+x;
  let miss=mid;while(outs.has(miss))miss=BigInt.asIntN(64,miss+1n);
  const [ens,good]=P([[`result >= ${L(lo)}`,1],[`result <= ${L(hi)}`,1],[`result > ${L(lo)}`,0],[`result < ${L(hi)}`,0],[`result != ${L(mid)}`,0],[`result != ${L(miss)}`,1],[`result >= ${L(lo)} && result <= ${L(hi)}`,1],[l.length<9?l.map(x=>'result == '+L(x)).join(' || '):'true',1]]);
  const src=h+`fn g(a: int, b: int) int requires a >= -4 && a < 4 && b >= -4 && b < 4 ensures ${ens} {\n`+body;
  try{t=_promiseProve(src,{ms:1500})}catch(x){bad.push(src+x.message);continue}
  try{const f=t.fns.find(x=>x.name==='g'),x=await t.one(f);
   const why=(good?'true ':'false ')+x.state+(x.state==='unproven'?': '+x.why:'');cnt[why]=(cnt[why]||0)+1;
   if(good?x.state==='broken'||x.state==='none':x.state==='proved'||x.state==='none'||/do not agree/.test(x.text))bad.push(src+'\n'+x.text);
  }catch(x){bad.push(src+'\n'+x.stack.slice(0,600))}finally{t.done()}
 }

      return { cnt, bad };
    }, [seed, count]);
    console.log('      ' + JSON.stringify(r.cnt));
    report('known: ' + count + ' random programs from ' + seed, !r.bad.length && r.cnt['true proved'] > count / 4 && r.cnt['false broken'] > count / 6, r.bad.join('\n=====\n'));
  };
  const ui = async () => {
    const page = await open();
    const out = await page.evaluate(async () => {
      const text = () => document.getElementById('tab-output').innerText, link = w => [...document.querySelectorAll('#tab-output .run-fn')].find(x => x.textContent === w);
      _projLoad('fn a(x: int) int requires x > 0 ensures result > 0 { return x }\nfn b(x: int) int ensures result > 0 { return x }\nexport fn run() { print(a(4)) }');
      await compileAndRun();
      link('Prove the promises').click();
      for (let i = 0; i < 100 && !/Proved means/.test(text()); i++) await new Promise(r => setTimeout(r, 50));
      const o = { first: text(), status: document.getElementById('sTxt').textContent };
      const marks = () => [...document.querySelectorAll('#gutter .ln')].map(l => l.dataset.pv || '.').join('');
      o.marks = marks(); o.title = document.querySelectorAll('#gutter .ln')[1].title;
      ed.value += '\n'; ed.dispatchEvent(new Event('input')); o.gone = marks();
      _projLoad('//// file: main.emit\nimport lib\nexport fn run() { }\n//// file: lib.emit\n\npublic fn g(x: int) int ensures result == x { return x }');
      await compileAndRun(); await _testRun(true); o.main = marks(); _projSetActive(1); o.lib = marks();
      // a hard question, stopped
      _projLoad('fn g(a: int, b: int) int requires a > 1 && a < b && b < 4000000000 ensures a * b != 4611685975477714963 { return 1 }');
      await compileAndRun();
      const p = _testRun(true), t0 = performance.now();
      await new Promise(r => setTimeout(r, 300));
      stopProgram(); await p;
      o.ms = performance.now() - t0; o.stopped = text(); o.now = _tpNow; o.n = document.querySelectorAll('#tab-output').length;
      return o;
    });
    report('page: prove', /✓ a — proved: /.test(out.first) && /✗ b\(0\) — b broke its promise/.test(out.first) && out.status === '1 broken promise', JSON.stringify(out));
    report('page: marks', /^✓✗\.+$/.test(out.marks) && /broke its promise/.test(out.title) && /^\.+$/.test(out.gone) && /^\.+$/.test(out.main) && /^\.✓\.*$/.test(out.lib), JSON.stringify([out.marks, out.title, out.gone, out.main, out.lib]));
    report('page: stop', out.ms < 2000 && /Ended before all were proved/.test(out.stopped) && out.now === null && out.n === 1, JSON.stringify(out));
  };
  // Every fact about nums that the solver may use, tried with real numbers. One that is ever false makes false proofs.
  const nums = async () => {
    const page = await open();
    const r = await page.evaluate(() => {
      let s = 12345; const R = n => { s = (Math.imul(s, 1103515245) + 12345) & 0x7fffffff; return (s >> 8) % n; }, pick = a => a[R(a.length)];
      const F = [0, -0, 1, -1, 0.5, -0.5, 2, 3, -3, 0.1, 0.2, 10, 100, -100, 1e-9, 1e9, 1e300, -1e300, 5e-324, -5e-324, 1.7976931348623157e308, -1.7976931348623157e308, Infinity, -Infinity, NaN, 2 ** 53, 2 ** 53 + 2, 2 ** 63, -(2 ** 63), 2 ** 62, 0.9999999999999999, 1.0000000000000002, 9.999999999999998, 4.5, 2.5, -2.5];
      const any = () => { const k = R(10); return k < 6 ? pick(F) : k < 8 ? (R(2001) - 1000) / pick([1, 2, 3, 7, 10]) : _pvNum(64, (BigInt(R(1 << 22)) << 42n) ^ (BigInt(R(1 << 22)) << 21n) ^ BigInt(R(1 << 22))); };
      const int = () => { const k = R(4); return k === 0 ? pick([0n, 1n, -1n, 2n ** 63n - 1n, -(2n ** 63n), -(2n ** 63n) + 5n, -(2n ** 63n) + 9n, 2n ** 53n + 1n, -(2n ** 53n) - 1n, 2n ** 62n, 2n ** 62n + 1n]) : k === 1 ? BigInt(R(200) - 100) : BigInt.asIntN(64, (BigInt(R(1 << 22)) << 42n) ^ (BigInt(R(1 << 22)) << 21n) ^ BigInt(R(1 << 22))); };
      const bits = v => BigInt.asIntN(64, _pvBits(64, v)), toInt = f => x => { const v = f(x); if (v !== v || v < -(2 ** 63) || v >= 2 ** 63) throw 0; return BigInt(v); };
      const sat = x => _pvConv('sat6', _pvBits(64, x));
      const two = { add: (a, b) => a + b, sub: (a, b) => a - b, mul: (a, b) => a * b, div: (a, b) => a / b, min: Math.min, max: Math.max };
      const one = { abs: Math.abs, neg: a => -a, sqrt: Math.sqrt, floor: Math.floor, ceil: Math.ceil, trunc: Math.trunc, nearest: v => _pvNum(64, _pvFloat('nearest', 64, [_pvBits(64, v)])) };
      const to = { floor: toInt(Math.floor), ceil: toInt(Math.ceil), round: toInt(Math.round), sign: toInt(Math.sign), sat };
      const cmp = { eq: (a, b) => a === b, ne: (a, b) => a !== b, lt: (a, b) => a < b, gt: (a, b) => a > b, le: (a, b) => a <= b, ge: (a, b) => a >= b };
      const out = { programs: 0, facts: 0, bad: [], used: {} }, T0 = performance.now();
      while (performance.now() - T0 < 20000 && out.bad.length < 4) {
        const T = _pvTerms(), same = new Map(), unknown = (() => { let n = 0; return () => T.v('u' + n++, 64); })();
        const once = (k, f) => { if (!same.has(k)) same.set(k, f()); return same.get(k); };
        const N = _pvNums(T, unknown, once), nums = [], ints = [], steps = [], asked = [];
        // a program: a few inputs, constants and steps on them. calc(env) works it out with real numbers
        for (let i = 0; i < 3; i++) nums.push({ t: T.v('p' + i, 64), f: e => e.p[i] });
        for (let i = 0; i < 2; i++) ints.push({ t: T.v('i' + i, 64), f: e => e.i[i] });
        for (let i = 0; i < 3; i++) { const v = pick(F); nums.push({ t: T.c(64, bits(v)), f: () => v, k: 1 }); }
        for (let i = 0; i < 6; i++) {
          const k = R(12), a = pick(nums), b = pick(nums);
          let x;
          if (k < 6) { const op = pick(Object.keys(two)); if (a.k && b.k) continue; x = { op, t: N.float(op, [a.t, b.t]), f: e => two[op](a.f(e), b.f(e)) }; }
          else if (k < 8) { const op = pick(Object.keys(one)); if (a.k) continue; x = { op, t: N.float(op, [a.t]), f: e => one[op](a.f(e)) }; }
          else if (k < 10) { const op = pick(Object.keys(to)); if (a.k) continue; x = { op: 'to ' + op, int: 1, t: N.to(op, a.t), f: e => to[op](a.f(e)) }; }
          else { const n = pick(ints); x = { op: 'from', t: N.from(n.t), f: e => Number(n.f(e)) }; }
          out.used[x.op] = (out.used[x.op] || 0) + 1; (x.int ? ints : nums).push(x); steps.push(x);
          const c = pick(Object.keys(cmp)), d = pick(nums); asked.push({ c, t: N.cmp(c, x.int ? a.t : x.t, d.t), f: e => cmp[c](x.int ? a.f(e) : x.f(e), d.f(e)) });
        }
        const facts = N.facts(steps.map(x => x.int ? T.cmp('eq', x.t, T.c(64, 77n)) : T.cmp('eq', x.t, T.c(64, 77n)))); out.programs++;
        for (let n = 0; n < 40; n++) {
          const e = { p: [any(), any(), any()], i: [int(), int()] }, model = new Map(); e.p[1] = R(4) ? e.p[1] : e.p[0]; if (!R(5)) e.p[1] = e.p[0] + (R(2) ? Number.EPSILON : 1); if (!R(4)) e.i[1] = e.i[0] + BigInt(R(5));
          e.i[1] = BigInt.asIntN(64, e.i[1]);
          let stops = false;
          const put = (t, v) => { if (t.op === 'var') model.set(t.k, v); };
          e.p.forEach((v, i) => model.set('p' + i, bits(v))); e.i.forEach((v, i) => model.set('i' + i, v));
          try { for (const x of steps) { const v = x.f(e); put(x.t, x.int ? v : bits(v)); } } catch (q) { if (q !== 0) throw q; stops = true; }
          for (const m of N.made) if (!model.has(m.z.k) && /^from/.test(m.name)) model.set(m.z.k, bits(Number(T.valueOf(m.as[0], model)))); else if (!model.has(m.z.k) && N.ONE[m.name]) model.set(m.z.k, bits(N.ONE[m.name](_pvNum(64, BigInt.asUintN(64, T.valueOf(m.as[0], model))))));
          if (stops) continue; /* floor(nan) and the like stop the program: nothing comes after it */
          const show = () => JSON.stringify({ p: e.p.map(v => Object.is(v, -0) ? '-0' : String(v)), i: e.i.map(String), steps: steps.map(x => x.op + ' ' + x.f(e)) });
          // values that are not an unknown but worked out from others have to be right too
          for (const x of steps) if (x.t.op !== 'var') { const got = T.valueOf(x.t, model), w = x.f(e), g = _pvNum(64, BigInt.asUintN(64, got)); if (x.int ? got !== w : !(Object.is(g, w) || g !== g && w !== w)) out.bad.push('value of ' + x.op + ': ' + g + ' ' + show()); }
          for (const q of asked) if (T.holds(q.t, model) !== q.f(e)) out.bad.push('cmp ' + q.c + ' ' + show());
          // an unknown zero may be 0 or -0
          facts.forEach((f, k) => { out.facts++; if (!T.holds(f, model)) out.bad.push('fact ' + k + ' of ' + facts.length + ' ' + show()); });
          if (out.bad.length > 3) break;
        }
      }
      return out;
    });
    report('nums: every fact holds', !r.bad.length && r.facts > 100000 && Object.keys(r.used).length === 19, JSON.stringify(r).replace(/\\n/g, '\n').slice(0, 3000));
    if (!r.bad.length) console.log('      ' + r.facts + ' facts tried in ' + r.programs + ' programs');
  };
  // The same for texts: what the prover believes about slice, trim, + and so on against what js does.
  const texts = async () => {
    const page = await open();
    const r = await page.evaluate(() => {
      let s = 4321; const R = n => { s = (Math.imul(s, 1103515245) + 12345) & 0x7fffffff; return (s >> 8) % n; }, pick = a => a[R(a.length)];
      const F = ['', 'a', 'ab', 'abc', ' a ', ' ', '\t \n', 'ß', '😀', 'a😀', '😀😀b', '\uFEFF', '\uFEFFa', 'İ', 'ŉ', 'aa', 'aba', 'hello world', 'true', '12', '-3', 'A', 'x'.repeat(40)];
      const I = [0n, 1n, 2n, 3n, 4n, -1n, -2n, -3n, 9n, 10n, 99n, 100n, 39n, 40n, 41n, 12345n, 999999n, 1000000n, 2n ** 31n, -(2n ** 31n), 2n ** 47n, 2n ** 48n - 1n, -(2n ** 47n), -(2n ** 63n), 2n ** 53n];
      const enc = new TextEncoder(), dec = new TextDecoder('utf-8', { ignoreBOM: true }), asStr = v => dec.decode(enc.encode(v)); /* a js text that becomes a str */
      const no = { mod: '__js__' }, out = { programs: 0, facts: 0, used: {}, bad: [] }, T0 = performance.now();
      while (performance.now() - T0 < 12000 && out.bad.length < 4) {
        const T = _pvTerms(), same = new Map(); let n = 0;
        const unknown = t => T.v('u' + n++, t === 0x7F ? 32 : 64), once = (k, f) => { if (!same.has(k)) same.set(k, f()); return same.get(k); };
        // the texts written in the program, as they are in its memory: 4 bytes length, then utf-8
        const lits = ['length', 'slice', 'substring', 'charAt', 'trim', 'trimStart', 'trimEnd', 'toUpperCase', 'toLowerCase', 'includes', 'startsWith', 'endsWith', 'indexOf', 'lastIndexOf', '', pick(F), pick(F)], where = {}, bytes = [];
        for (const l of lits) { const e = enc.encode(l); where[l] = 1000 + bytes.length; bytes.push(e.length, 0, 0, 0, ...e); }
        const N = _pvNums(T, unknown, once), X = _pvTexts(T, N, { data: [{ at: 1000, from: 0, size: bytes.length }], bytes: new Uint8Array(bytes) }, new Map(), unknown, once);
        const lit = l => ({ t: T.c(32, BigInt(where[l])), f: () => l }), strs = [lit(lits[15]), lit(lits[16]), lit('')], js = [], ints = [], steps = [], bools = [{ t: T.b2i(T.bv('b')), f: e => e.b }];
        for (let i = 0; i < 3; i++) strs.push({ t: X.param(i), f: e => e.s[i] });
        for (let i = 0; i < 2; i++) ints.push({ t: T.v('i' + i, 64), f: e => e.i[i], tag: 0n });
        ints.push((v => ({ t: T.c(64, v), f: () => v, tag: 5n }))(pick(I)));
        const call = (name, as, args) => X.call(Object.assign({ name }, no), as, (k, op) => op === 0x2D ? T.c(32, args[k].tag) : args[k].wide || args[k].t);
        const add = (kind, name, t, f) => { if (t === undefined) return; const x = { kind, name, t, f }; steps.push(x); out.used[name] = (out.used[name] || 0) + 1; if (kind === 'js') js.push(x); if (kind === 'str') strs.push(x); return x; };
        const own = f => e => { const v = f(e); return v === undefined ? null : v; };
        for (let q = 0; q < 9; q++) {
          const a = pick(strs), b = pick(strs), x = pick(ints), y = pick(ints), k = R(12);
          const big = z => e => z.f(e) >= 2n ** 48n ? null : 1; /* may be the number of a js value */
          if (k === 0) add('str', '+', call('__strCat', [a.t, b.t]), e => a.f(e) + b.f(e));
          else if (k === 1) { const w = add('str', 'int', call('__strOfInt', [x.t]), e => String(x.f(e))); }
          else if (k === 2) add('str', 'bool', call('__strOfBool', [bools[0].t]), e => String(e.b));
          else if (k === 3) { const z = { t: T.v('n', 64), f: e => e.n }; add('str', 'num', call('__strOfNum', [z.t]), e => String(z.f(e))); }
          else if (k === 4 && js.length) { const j = pick(js); add('str', 'js to str', call('__jsStr', [j.t]), e => { const v = j.f(e); return v === null ? '' : asStr(String(v)); }); }
          else {
            const h = js.length && R(3) === 0 ? pick(js) : add('js', 'str to js', call('__jsFromStr', [a.t]), e => a.f(e)), two = R(2);
            const num = z => Number(z.f({ i: [0n, 0n] }));
            const m = pick(['length', '[]', 'slice', 'slice', 'substring', 'charAt', 'trim', 'trimStart', 'trimEnd', 'toUpperCase', 'toLowerCase', 'includes', 'startsWith', 'endsWith', 'indexOf', 'lastIndexOf']);
            const on = f => own(e => { const v = h.f(e); return typeof v === 'string' ? f(v, e) : null; }), nr = z => e => Number(z.f(e));
            if (m === 'length') add('js', m, call('__jsGet', [h.t, lit(m).t]), on(v => v.length));
            else if (m === '[]') add('js', m, call('__jsIdx', [h.t], [x]), on((v, e) => v[nr(x)(e)]));
            else if (/^(slice|substring|charAt)$/.test(m)) { const c = two && m !== 'charAt' ? [x, y] : [x]; add('js', m, call('__jsCall', [h.t, lit(m).t, T.c(64, BigInt(c.length))], c), on((v, e) => v[m](...c.map(z => nr(z)(e))))); }
            else if (/^(tr|to)/.test(m)) add('js', m, call('__jsCall', [h.t, lit(m).t, T.c(64, 0n)], []), on(v => v[m]()));
            else { const arg = { tag: 2n, wide: T.conv('ext_u', b.t), t: b.t }; add('js', m, call('__jsCall', [h.t, lit(m).t, T.c(64, 1n)], [arg]), on((v, e) => v[m](b.f(e)))); }
          }
        }
        const asked = [];
        for (let q = 0; q < 6; q++) { const a = pick(strs), b = pick(strs); asked.push({ name: '==', t: T.i2b(call('__jsStrEq', [a.t, b.t])), f: e => a.f(e) === b.f(e) }); if (js.length) { const j = pick(js), i = pick(js);
          for (const [name, as, f] of [['__jsEqStr', [j.t, a.t], e => j.f(e) === a.f(e)], ['__jsSame', [j.t, i.t], e => j.f(e) === i.f(e)], ['__jsBool', [j.t], e => !!j.f(e)]]) { const t = call(name, as); if (t !== undefined) asked.push({ name, t: T.i2b(t), f }); } } }
        out.programs++;
        const facts = N.facts(steps.map(x => T.cmp('eq', x.t, T.c(x.kind === 'str' ? 32 : 64, 5n))).concat(steps.map(x => { const v = x.kind === 'str' ? { text: X.at(x.t) } : X.val(x.t); return v.text ? T.cmp('eq', T.bin('add', v.text.id, v.text.len), T.c(64, 5n)) : v.int ? T.cmp('eq', v.int, T.c(64, 5n)) : v.bool; }), asked.map(q => q.t)));
        for (let n = 0; n < 25; n++) {
          const e = { s: [pick(F), pick(F), pick(F)], i: [pick(I), BigInt(R(8) - 3)], b: !!R(2), n: pick([0, -1.5, 1e300, NaN, -Infinity, -1.2345678901234567e-300, 1e21, 0.1]) }, model = new Map([['b', e.b ? 1 : 0], ['i0', e.i[0]], ['i1', e.i[1]], ['n', 0n]]), ids = new Map();
          if (R(3) === 0) e.s[1] = e.s[0]; if (R(3) === 0) e.s[2] = e.s[0].slice(0, 1 + R(2)); e.s = e.s.map(asStr);
          const id = v => { const k = X.lit ? lits.indexOf(v) : -1; if (!ids.has(v)) ids.set(v, v === '' ? 0n : 1000n + BigInt(ids.size)); return ids.get(v); };
          const known = l => { const t = X.at(T.c(32, BigInt(where[l]))); ids.set(l, T.val(t.id)); };
          lits.forEach(known); for (const l of X.words()) ids.set(l.s, T.val(l.id));
          const set = (t, v) => { for (const x of T.vars(t)) if (!model.has(x.k)) model.set(x.k, v); };
          const learn = (t, v) => { /* the values behind a text */ set(t.id, id(v === null ? '' : v)); set(t.len, BigInt(v === null ? 0 : v.length)); if (t.none) set(t.none, v === null ? 1n : 0n); };
          e.s.forEach((v, i) => { model.set('q' + i, 1n); learn(X.at(strs[3 + i].t), v); });
          for (const x of steps) {
            const v = x.f(e);
            if (x.kind === 'str') { learn(X.at(x.t), v); set(x.t, 7n); continue; }
            const k = X.val(x.t); set(x.t, v === null ? 0n : 7n);
            if (k.text) learn(k.text, v); else if (k.int) set(k.int, BigInt(v)); else if (k.bool) set(k.bool, v ? 1n : 0n);
          }
          const show = () => JSON.stringify({ e: [e.s, e.i.map(String), e.b, String(e.n)], lits: lits.slice(15), steps: steps.map(x => x.name + ' ' + JSON.stringify(x.f(e))) });
          for (const x of steps) {
            const v = x.f(e), k = x.kind === 'str' ? { text: X.at(x.t) } : X.val(x.t);
            const ok = k.text ? v === null ? T.holds(k.text.none, model) : T.valueOf(k.text.len, model) === BigInt(v.length) && T.valueOf(k.text.id, model) === id(v) && !T.holds(k.text.none, model) : k.int ? T.valueOf(k.int, model) === BigInt(v) : T.holds(k.bool, model) === v;
            if (!ok) out.bad.push('value of ' + x.name + ' ' + show());
          }
          for (const q of asked) if (T.holds(q.t, model) !== q.f(e)) out.bad.push(q.name + ' ' + show());
          facts.forEach((f, k) => { out.facts++; if (!T.holds(f, model)) out.bad.push('fact ' + k + ' of ' + facts.length + ' ' + show()); });
          if (out.bad.length > 3) break;
        }
      }
      return out;
    });
    report('texts: every fact holds', !r.bad.length && r.facts > 100000 && Object.keys(r.used).length === 21, JSON.stringify(r).replace(/\\n/g, '\n').slice(0, 3000));
    if (!r.bad.length) console.log('      ' + r.facts + ' facts tried in ' + r.programs + ' programs');
  };
  // The solver gives up: at its first question, at its second, … Then nothing that is false may be called proved.
  const givesUp = async () => {
    const page = await open();
    const r = await page.evaluate(async src => {
      const real = BVSolve.checkAsync, out = [];
      for (const all of [false, true]) for (let k = 1; k < 26; k++) {
        let n = 0;
        BVSolve.checkAsync = (...a) => { n++; return (all ? n >= k : n === k) ? Promise.resolve({ answer: 'unknown' }) : real.apply(BVSolve, a); };
        const t = _promiseProve(src);
        try { for (const f of t.fns) { const x = await t.one(f); if (x.mark === '✓') out.push(k + ' ' + all + ' ' + x.text); } } finally { t.done(); BVSolve.checkAsync = real; }
      }
      return out;
    }, 'fn a(n: int) int ensures result < 5000 { let i = 0\n while (i < n) { i++ }\n return i }\nfn b(n: int) int ensures result != 1234 { let i = 0\n while (i < n) invariant i >= 0 { i = i + 2 }\n return i }');
    report('gives up', !r.length, r.join('\n'));
  };
  await Promise.all([answers().then(faults), on('gives up') && givesUp(), on('nums: every') && nums(), on('texts: every') && texts(), (async () => { if (on('operators')) await operators(); if (on('page')) await ui(); })(), on('known') && known(1, 900), on('known') && known(4242, 900)]);
  await browser.close();
  console.log('\n' + passed + '/' + (passed + failed) + ' prove tests passed');
  process.exit(failed ? 1 : 0);
})();

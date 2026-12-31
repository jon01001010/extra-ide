#!/usr/bin/env node
// requires / ensures and what they need (EMIT-TODO.txt). Headless Chromium, offline.
//   1. paths without a return: a clear error, and no broken module for a function that returns on every path
//
//   node tests/run-ensures.js [path/to/emit-ide.html] [filter]
//
// Exit code 0 when every check passes.
const { chromium } = require('playwright');
const path = require('path');

const args = process.argv.slice(2);
const FILE = path.resolve(args[0] && /\.html$/.test(args[0]) ? args.shift() : path.join(__dirname, '..', 'emit-ide-1_32.html'));
const FILTER = args[0] || '';
let passed = 0, failed = 0;

// [label, source, expected]: a string / RegExp is the compile error; an array holds [argument, result] pairs of f
const TESTS = [
  ['ret: if and else both return', 'export fn f(x: int) int { if (x > 0) { return 1 } else { return 2 } }', [[5, 1], [-5, 2]]],
  ['ret: else if chain', 'export fn f(x: int) int { if (x > 0) { return 1 } else if (x < 0) { return 2 } else { return 3 } }', [[5, 1], [-5, 2], [0, 3]]],
  ['ret: nested ifs', 'export fn f(x: int) int { if (x > 0) { if (x > 9) { return 1 } else { return 2 } } else { return 3 } }', [[10, 1], [5, 2], [0, 3]]],
  ['ret: while (true)', 'export fn f(x: int) int { mut n = x\n while (true) { if (n > 5) { return n }\n n = n + 1 } }', [[1, 6], [9, 9]]],
  ['ret: for (;;)', 'export fn f(x: int) int { for (let i = 0; ; i++) { if (i * i > x) { return i } } }', [[10, 4], [0, 1]]],
  ['ret: a break of an inner loop does not count', 'export fn f(x: int) int { while (true) { while (x > 0) { break }\n return 7 } }', [[1, 7]]],
  ['ret: one side returns, the other throws', 'export fn f(x: int) int { if (x > 0) { return 1 } else { throw "no" } }', [[5, 1]]],
  ['ret: num, bool and str results', 'fn a(x: int) num { if (x > 0) { return 1.5 } else { return 2.5 } }\nfn b(x: int) bool { if (x > 0) { return true } else { return false } }\nfn c(x: int) str { if (x > 0) { return "ab" } else { return "c" } }\nexport fn f(x: int) int { if (b(x) && a(x) == 1.5) { return c(x).length }\n return 0 }', [[1, 2], [0, 0]]],
  ['ret: a return in a block', 'export fn f(x: int) int { { return x } }', [[3, 3]]],
  ['ret: code after a return', 'export fn f(x: int) int { return x\n print(2) }', [[3, 3]]],
  ['ret: try as the last statement works as before', 'export fn f(x: int) int { try { return x } catch (e) { print(1) } }', [[3, 3]]],
  ['ret: with', 'struct P { x: int }\nregion ps: P[4]\nexport fn f(x: int) int { with ps[0] as q { q.x = x\n return q.x } }', [[4, 4]]],
  ['ret: no result type needs no return', 'export fn f(x: int) { if (x > 0) { return; } }', [[1, undefined]]],
  ['ret err: if without else', '\nexport fn f(x: int) int {\n  if (x > 0) { return 1 }\n}', /^2:\d+: 'f' must return int, but nothing is returned when the if on line 3 is false/],
  ['ret err: else if without else', 'export fn f(x: int) int {\n if (x > 0) { return 1 }\n else if (x < 0) { return 2 }\n}', /if on line 3 is false/],
  ['ret err: one branch falls through', 'export fn f(x: int) int { if (x > 0) { print(1) } else { return 2 } }', /'f' must return int, but it can reach its end/],
  ['ret err: empty body', 'export fn f() num { }', /'f' must return num, but it can reach its end/],
  ['ret err: the last expression is not a result', 'export fn f(x: int) int { x + 1 }', /can reach its end without a return/],
  ['ret err: a loop with a condition', 'export fn f(x: int) int {\n while (x > 0) { return 1 }\n}', /after the loop on line 2/],
  ['ret err: while (true) with a break', 'export fn f(x: int) int {\n while (true) { if (x > 0) { break } }\n}', /after the loop on line 2/],
  ['ret err: js result', 'export fn f(x: int) js { if (x > 0) { return null } }', /'f' must return js/],
  ['ret err: a function that is not exported', 'fn h(x: int) int { if (x > 0) { return 1 } }\nexport fn f() { print(h(1)) }', /'h' must return int/],
  ['ret err: exactly one error', 'export fn f(x: int) int { if (x > 0) { return 1 } }', 1],
];

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage();
  await page.route(/^https?:/, r => r.abort());
  await page.goto('file://' + FILE);
  await page.waitForFunction(() => typeof compileAndRun === 'function' && typeof _projLoad === 'function');
  for (const [label, src, want] of TESTS) {
    if (FILTER && label.indexOf(FILTER) < 0) continue;
    const got = await page.evaluate(async ({ src, calls }) => {
      let r;
      try { r = compile(src, 'wasm32'); } catch (e) { return { errors: [e.message] }; }
      if (r.errors.length) return { errors: r.errors };
      try {
        const i = await WebAssembly.instantiate(await WebAssembly.compile(r.wasm), buildImportObject(r.imports, []));
        _wasmMem = i.exports.memory; window._wi = i;
        return { errors: [], out: calls.map(c => { const v = i.exports.f(BigInt(c)); return v === undefined ? 'none' : String(v); }) };
      } catch (e) { return { errors: [], broken: e.message }; }
    }, { src, calls: Array.isArray(want) ? want.map(w => w[0]) : [] });
    let ok;
    if (Array.isArray(want)) ok = !got.errors.length && !got.broken && want.every((w, i) => got.out[i] === (w[1] === undefined ? 'none' : String(w[1])));
    else if (typeof want === 'number') ok = got.errors.length === want;
    else ok = got.errors.length > 0 && want.test(got.errors[0]);
    if (ok) { passed++; console.log('PASS  ' + label); }
    else { failed++; console.log('FAIL  ' + label + '\n      ' + JSON.stringify(got).slice(0, 600)); }
  }
  await browser.close();
  console.log('\n' + passed + '/' + (passed + failed) + ' ensures tests passed');
  process.exit(failed ? 1 : 0);
})();

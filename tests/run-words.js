// The newer words of the language: const, a ? b : c. What they do, and the one clear line a mistake gives.
//   node tests/run-words.js [file.html] [part of a test's name]
const { chromium } = require('playwright'), path = require('path');
const FILE = path.resolve(process.argv[2] || path.join(__dirname, '../emit-ide-1_32.html')), ONLY = process.argv[3] || '';
const f = (body, type = 'int') => `export fn f() ${type} { ${body} }`;
// [name, program, what f() gives, or a pattern for the error]
const V = [[1], [0], [-3]]; // calls of f(x)
const g = (body, type = 'int', top = '') => top + `\nexport fn f(x: int) ${type} { ${body} }`;
const CASES = [
  ['a ? b : c: int', g('return x > 0 ? 7 : 8'), '7 8 8', V],
  ['a ? b : c: int with num', g('let r = x > 0 ? 1 : 2.5\n return r', 'num'), '1 2.5 2.5', V],
  ['a ? b : c: an int variable with num', g('let y = x * 2\n return x > 0 ? y : x == 0 ? 0.5 : y + 1', 'num'), '2 0.5 -5', V],
  ['a ? b : c: int where a num is asked', g('let r: num = x > 0 ? x : x - 1\n return r / 2', 'num'), '0.5 -0.5 -2', V],
  ['a ? b : c: cut to int', g('let r: int = x > 0 ? 7 / 2 : x == 0 ? 9 : -7 / 2\n return r'), '3 9 -3', V],
  ['a ? b : c: cut in a longer sum', g('let r: int = (x > 0 ? 7 / 2 : 1) * 2\n return r'), '7 2 2', V],
  ['a ? b : c: not cut', g('return x > 0 ? 7 / 2 : 1', 'num'), '3.5 1 1', V],
  ['a ? b : c: bool', g('let b = x > 0 ? x == 1 : x == 0\n return b ? 1 : 0'), '1 1 0', V],
  ['a ? b : c: text', g('return "it is " + (x > 0 ? "up" : x < 0 ? "down" : "flat")', 'str'), 'it is up it is flat it is down', V],
  ['a ? b : c: nested in the middle', g('return x > -1 ? x > 0 ? 1 : 2 : 3'), '1 2 3', V],
  ['a ? b : c: on several lines', g('return x > 0\n  ? 1\n  : 2'), '1 2 2', V],
  ['a ? b : c: no blanks', g('return x>0?x:-x'), '1 0 3', V],
  ['a ? b : c: only the chosen side runs', g('n = 0\n let r = x > 0 ? a() : b()\n return n * 100 + r', 'int', 'mut n = 0\nfn a() int { n += 1\n return 5 }\nfn b() int { n += 2\n return 6 }'), '105 206 206', V],
  ['a ? b : c: no division by zero', g('let r: int = x == 0 ? -1 : 6 / x\n return r'), '6 -1 -2', V],
  ['a ? b : c: as a statement', g('n = 0\n x > 0 ? a() : x == 0 ? n++ : b()\n return n', 'int', 'mut n = 0\nfn a() { n = 5 }\nfn b() int { n = 6\n return 1 }'), '5 1 6', V],
  ['a ? b : c: assigns', g('mut a = 1\n mut b = 1\n x > 0 ? a = 5 : b = 6\n a += x > 0 ? 1 : 2\n return a * 10 + b'), '61 36 36', V],
  ['a ? b : c: in an index and an argument', g('return a[x > 0 ? 1 : 2] + h(x < 0 ? 10 : 20)', 'int', 'let a = [1, 2, 3]\nfn h(k: int) int { return k }'), '22 23 13', V],
  ['a ? b : c: into a region', g('r[0] = x > 0 ? 1 : 2\n b[0] = x > 0 ? 7 / 2 : 1\n return r[0] + b[0]', 'num', 'region r: f32[1]\nregion b: u8[1]'), '4 3 3', V],
  ['a ? b : c: lists', g('let l = x > 0 ? [1, 2] : [3]\n return l[0] * 10 + l.length'), '12 31 31', V],
  ['a ? b : c: an empty list', g('let l = x > 0 ? ["ab"] : []\n return l.length'), '1 0 0', V],
  ['a ? b : c: a list is null', g('let l = x > 0 ? [4] : null\n return l == null ? 0 : l[0]'), '4 0 0', V],
  ['a ? b : c: text or null', g('let s = x > 0 ? "a" : null\n return s == null ? 1 : 2'), '2 1 1', V],
  ['a ? b : c: js with an int', g('let o = {n: 4}\n let r = x > 0 ? o.n : 0\n return r == 0 ? 50 : r + 1'), '5 50 50', V],
  ['a ? b : c: js with text', g('let o = {s: "hey"}\n return x > 0 ? o.s : "none"', 'str'), 'hey none none', V],
  ['a ? b : c: 0 handed to js is 0, not null', g('let o = {}\n o.n = x > 0 ? 3 : 0\n return o.n == null ? 1 : o.n + 10'), '13 10 10', V],
  ['a ? b : c: null with an int', g('let o = x > 0 ? 3 : null\n return o ?? 9'), '3 9 9', V],
  ['a ? b : c: a js value asks', g('let o = {n: x}\n return o.n ? 1 : 2'), '1 2 1', V],
  ['a ? b : c: with ??', g('let o = {n: 0}\n o.n = x > 0 ? null : 5\n return o.n ?? 1 > 0 ? 3 : 4'), '3 3 3', V],
  ['a ? b : c: in an object and a list', g('let o = {a: x > 0 ? 1 : 2, b: [x > 0 ? 3 : 4]}\n return o.a * 10 + o.b[0]'), '13 24 24', V],
  ['a ? b : c: at the top', 'mut ok = true\nlet T = ok ? 3 : 4\n' + f('return T'), '3'],
  ['a ? b : c: inside try', g('try { return x > 0 ? h(x) : h(x - 1) } catch (e) { return 40 }', 'int', 'fn h(k: int) int { if (k < 0) { throw "no" }\n return k }'), '1 40 40', V],
  ['a ? b : c: in promises', g('return h(x)', 'int', 'fn h(k: int) int requires k > 0 ? k < 9 : true ensures result == (k > 0 ? k : -k) { return k > 0 ? k : 0 - k }'), '1 0 3', V],
  ['a ? b : c: without the :', g('return x > 0 ? 1'), /^2:\d+: a \? b : c needs its : and the other value/],
  ['a ? b : c: text with an int', g('let r = x > 0 ? "a" : 5\n return 1'), /^2:\d+: The two sides of \? : have to be the same type, but these are str and int/],
  ['a ? b : c: bool with an int', g('return x > 0 ? true : 5'), /these are bool and int/],
  ['a ? b : c: an int asks', g('return x ? 1 : 2'), /A condition must be a bool, but this is an int — write x != 0/],
  ['a ? b : c: a side that returns nothing', g('return x > 0 ? h() : 1', 'int', 'fn h() { }'), /One side of \? : is a call that returns nothing/],
  ['a ? b : c: both return nothing', g('let r = x > 0 ? h() : h()\n return 1', 'int', 'fn h() { }'), /returns nothing/],
  ['a ? b : c: a real num for an int', g('let r: int = x > 0 ? 1.5 : 2\n return r'), /num/],
  ['a ? b : c: whole numbers beside a list of nums', g('let l = x > 0 ? [1, 2] : [3.5]\n return l[0] / 2', 'num'), '0.5 1.75 1.75', V],
  ['a ? b : c: two kinds of list', g('let l = x > 0 ? [1, 2] : ["a"]\n return 1'), /these are arr and strarr/],
  ['a ? b : c: stored into', g('(x > 0 ? 1 : 2) = 3\n return 1'), /a \? b : c is a value, so nothing can be stored in it/],
  ['a ? b : c: a const in it', g('const a = 1\n x > 0 ? a = 2 : a\n return a'), /'a' is declared with const/],
  ['const: in a function', f('const x = 2\n return x + 1'), '3'],
  ['const: with a type', f('const x: num = 2\n return x / 4', 'num'), '0.5'],
  ['const: at the top', 'const X = 5\n' + f('return X'), '5'],
  ['const: at the top, worked out', 'fn g() int { return 7 }\nconst X = g() * 2\n' + f('return X'), '14'],
  ['const: text', f('const s = "ab"\n return s.length'), '2'],
  ['const: a list can still change', f('const l = [1, 2]\n l[0] = 5\n l.push(4)\n return l[0] + l.length'), '8'],
  ['const: a list at the top can still change', 'const L = [1, 2]\n' + f('L[0] = 5\n L.push(4)\n return L[0] + L.length'), '8'],
  ['const: for of', f('mut s = 0\n for (const x of [1, 2, 3]) { s += x }\n return s'), '6'],
  ['const: in a loop, new each round', f('mut s = 0\n for (let i = 0; i < 4; i++) { const d = i * 2\n s += d }\n return s'), '12'],
  ['const: a let inside hides it', f('const x = 1\n if (true) { let x = 2\n x = 3 }\n return x'), '1'],
  ['const: a parameter with its name elsewhere', 'fn g(x: int) int { x = x + 1\n return x }\n' + f('const x = 1\n return g(x)'), '2'],
  ['const: any case', f('CONST x = 2\n return X'), '2'],
  ['const: a js member', 'import fn j() js from "js"\n' + f('let o = {const: 4}\n return o.const'), '4'],
  ['const: in a promise', 'const TOP = 9\nfn g(x: int) int requires x <= TOP ensures result <= TOP { const y = x\n return y }\n' + f('return g(3)'), '3'],
  ['const: set again', f('const x = 1\n x = 2\n return x'), /^2:2: 'x' is declared with const on line 1, so it cannot be changed/],
  ['const: +=', f('const x = 1\n x += 2\n return x'), /^2:2: 'x' is declared with const on line 1/],
  ['const: ++', f('const x = 1\n x++\n return x'), /^2:2: 'x' is declared with const on line 1/],
  ['const: set in a block', f('const x = 1\n while (x < 3) { x = x + 1 }\n return x'), /^2:18: 'x' is declared with const on line 1/],
  ['const: set in for of', f('for (const x of [1]) { x = 2 }\n return 1'), /'x' is declared with const on line 1/],
  ['const: at the top, set again', 'const X = 1\n' + f('X = 2\n return X'), /^2:\d+: 'X' is declared with const, so it cannot be changed/],
  ['const: text set again', f('const s = "a"\n s += "b"\n return 1'), /'s' is declared with const/],
  ['const: without a value', f('const x\n return 1'), /^1:\d+: const x needs its value here/],
  ['const: without a value, with a type', 'const X: int\n' + f('return 1'), /^1:1: const X needs its value here/],
  ['const: without a name', f('const = 3\n return 1'), /^1:\d+: Expected IDENTIFIER/i],
];
// several files: [name, {file: text}, what main's f() gives, or a pattern]
const FILES = [
  ['const: public, from another file', { 'main.emit': 'import a\n' + f('return a.X + 1'), 'a.emit': 'public const X = 4' }, '5'],
  ['const: public, set from another file', { 'main.emit': 'import a\n' + f('a.X = 1\n return a.X'), 'a.emit': 'public const X = 4' }, /declared with const/],
];
(async () => {
  const browser = await chromium.launch(), page = await browser.newPage(); let passed = 0, failed = 0;
  await page.route(/^https?:/, r => r.abort());
  await page.goto('file://' + FILE); await page.waitForFunction(() => typeof _rgFast === 'function');
  const report = (n, got, want) => { const ok = want instanceof RegExp ? got.startsWith('! ') && want.test(got.slice(2)) : got === want; ok ? passed++ : failed++; console.log((ok ? 'PASS  ' : 'FAIL  ') + n + (ok ? '' : '\n      ' + got + '\n      expected ' + want)) };
  await page.evaluate(() => { window.j = () => null });
  const run = (src, calls) => page.evaluate(async ([src, calls]) => {
    let r;
    try { r = compile(src) } catch (e) { return '! ' + e.message }
    if (r.errors.length) return '! ' + r.errors.join('\n');
    try {
      const i = await WebAssembly.instantiate(await WebAssembly.compile(r.wasm), buildImportObject(r.imports, []));
      _wasmMem = i.exports.memory; window._wi = i; _emitInitRun(i);
      const text = r.functions.find(n => n.name === 'f').node.returnType === 'str';
      return calls.map(c => { const v = i.exports.f(...c.map(BigInt)); return text ? _readStr(v) : String(v) }).join(' ');
    } catch (e) { return 'stopped: ' + e.message }
  }, [src, calls]);
  for (const [n, src, want, calls] of CASES) if (n.includes(ONLY)) report(n, await run(src, Array.isArray(calls) ? calls : [[]]), want);
  for (const [n, files, want] of FILES) if (n.includes(ONLY)) report(n, await run(Object.keys(files).map((k, i) => (i ? '//// file: ' + k + '\n' : '') + files[k]).join('\n'), [[]]), want);
  // the bytes of a const are those of a let
  for (const src of ['LET X = 5\nexport fn f(n: int) int { LET y = n * 2\n return X + y }', 'fn g() int { return 2 }\nLET X = g()\nexport fn f() int { mut s = 0\n for (LET x of [1, 2]) { s += x }\n return s + X }'])
    if ('const: bytes'.includes(ONLY)) report('const: bytes', await page.evaluate(s => String(String(compile(s.replace(/LET/g, 'const')).wasm) === String(compile(s.replace(/LET/g, 'let')).wasm)), src), 'true');
  // prove the promises
  const PROVE = [
    ['const: proved about', 'const TOP = 9\nfn g(x: int) int ensures result <= TOP { const y = x\n if (y > TOP) { return TOP }\n return y }\nexport fn f() int { return g(3) }', /✓ g — proved/],
    ['a ? b : c: proved about', 'fn g(x: int) int requires x > -9 ensures result >= 0 { return x > 0 ? x : 0 - x }\nfn b(x: int) int ensures result > 0 { return x > 0 ? x : 0 }\nexport fn f() int { return g(3) + b(1) }', /✓ g — proved[^]*✗ b\(/],
  ];
  for (const [n, src, want] of PROVE) if (n.includes(ONLY)) report(n, '! ' + await page.evaluate(async s => { const t = _promiseProve(s), o = []; try { for (const f of t.fns) { const x = await t.one(f); o.push(x.mark + ' ' + x.text) } return o.join('\n') } finally { t.done() } }, src), want);
  await browser.close();
  console.log(`\n${passed}/${passed + failed} word tests passed`); process.exit(failed ? 1 : 0);
})();

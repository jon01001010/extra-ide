// The newer words of the language: const. What they do, and the one clear line a mistake gives.
//   node tests/run-words.js [file.html] [part of a test's name]
const { chromium } = require('playwright'), path = require('path');
const FILE = path.resolve(process.argv[2] || path.join(__dirname, '../emit-ide-1_32.html')), ONLY = process.argv[3] || '';
const f = (body, type = 'int') => `export fn f() ${type} { ${body} }`;
// [name, program, what f() gives, or a pattern for the error]
const CASES = [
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
  ];
  for (const [n, src, want] of PROVE) if (n.includes(ONLY)) report(n, '! ' + await page.evaluate(async s => { const t = _promiseProve(s), o = []; try { for (const f of t.fns) { const x = await t.one(f); o.push(x.mark + ' ' + x.text) } return o.join('\n') } finally { t.done() } }, src), want);
  await browser.close();
  console.log(`\n${passed}/${passed + failed} word tests passed`); process.exit(failed ? 1 : 0);
})();

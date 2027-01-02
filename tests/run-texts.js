// Texts that are longer than the room for texts (1024 up to 48640): they go above the regions, so that they never
// touch the argument buffer of js calls or a region. Shorter programs keep their bytes.
//   node tests/run-texts.js [file.html]
const { chromium } = require('playwright'), path = require('path');
const FILE = path.resolve(process.argv[2] || path.join(__dirname, '../emit-ide-1_32.html'));
const X = (c, n) => c.repeat(n), LIST = n => Array.from({ length: n }, (_, k) => 'if ("text number ' + k + ' ok".length > 3) { n += "other ' + k + '".length }').join('\n');
const other = n => { let r = 0; for (let k = 0; k < n; k++) r += ('other ' + k).length; return r; };
// name, program, arguments, answer, heapBase (undefined: as before)
const CASES = [
  ['js call', 'fn t() str { return "' + X('x', 44400) + '" }\nimport fn mk() js from "js"\nexport fn f() int { mk().foo(1, 2, 3, 4, 5, 6, 7, 8)\n if ("' + X('y', 4000) + '".slice(0, 4000) == "" + "' + X('y', 4000) + '") { return t().length }\n return 0 }', [], 44400, 131072],
  ['region', 'region a: int[2000]\nexport fn f(x: int) int { let z = a[5]\n let t = "' + X('x', 66000) + '"\n let s = "abd"\n for (let i = 0; i < 2000; i++) { a[i] = x }\n return z * 1000000 + s.length + t.length }', [-1], 66003, 262144],
  ['bytes, not letters', 'region a: int[2000]\nexport fn f() int { let n = 0\n let t = "' + X('é', 30000) + '"\n for (let i = 0; i < 2000; i++) { a[i] = -1 }\n if (t == "' + X('é', 29999) + '" + "é") { n = 1 }\n return n * 100000 + t.length }', [], 130000, 262144],
  ['very long, with texts made while it runs', 'region a: int[2000]\nexport fn f() int { let n = 0\n let t = "' + X('é', 300000) + '"\n let u = ""\n for (let i = 0; i < 300; i++) { u = u + "ab" + i\n a[i] = -1 }\n if (t.slice(299990, 300000) == "' + X('é', 10) + '") { n = 1 }\n return n * 1000000 + t.length + u.length }', [], 1301390, 786432],
  ['thousands of texts', 'export fn f() int { let n = 0\n' + LIST(3000) + '\nreturn n }', [], other(3000), 196608],
  // the word length is a text too: 11 bytes
  ['just fits', 'export fn f() int { return "' + X('x', 48640 - 1024 - 5 - 11) + '".length }', [], 47600, undefined],
  ['one too many', 'export fn f() int { return "' + X('x', 48640 - 1024 - 5 - 10) + '".length }', [], 47601, 131072],
];
(async () => {
  const browser = await chromium.launch(), page = await browser.newPage(); let passed = 0, failed = 0;
  const report = (n, ok, d) => { if (ok) { passed++; console.log('PASS  ' + n) } else { failed++; console.log('FAIL  ' + n + '\n      ' + d) } };
  await page.route(/^https?:/, r => r.abort());
  await page.goto('file://' + FILE); await page.waitForFunction(() => typeof _rgFast === 'function');
  for (const [n, src, args, want, heap] of CASES) {
    const o = await page.evaluate(([src, args]) => {
      window.mk = () => ({ foo() {} });
      const c = compile(src); if (c.errors.length) return { v: c.errors[0] };
      const ends = [], m = _pvRead(c.wasm), regions = c.regions.map(r => [r.base, r.base + r.length * r.elemSize]);
      for (const d of m.data) for (const [a, b] of [...regions, [48640, 65536]]) if (d.at < b && d.at + d.size > a) ends.push([d.at, d.size, a, b]);
      const i = new WebAssembly.Instance(new WebAssembly.Module(c.wasm), buildImportObject(c.imports, []));
      _wasmMem = i.exports.memory; window._wi = i; _emitInitRun(i);
      const end = Math.max(...m.data.map(d => d.at + d.size)), first = [1, 2].map(() => Number(i.exports.f(...args.map(BigInt))));
      return { v: first[0], heap: c.imports.heapBase, over: ends, ok: end <= (c.imports.heapBase || 65536) };
    }, [src, args]).catch(e => ({ v: e.message.split('\n')[0] }));
    report('texts: ' + n, o.v === want && o.heap === heap && !o.over.length && o.ok, JSON.stringify(o) + ', expected ' + want + ', ' + heap);
  }
  // the exported page has to lay out its memory the same way
  const html = await page.evaluate(src => _exportHtml(_exportProgram(src, _exportCompile(src))), CASES[1][1] + '\nexport fn run() { print("is " + f(-1)) }').catch(e => 'crash ' + e.message);
  const out = await browser.newPage(), said = []; out.on('console', m => said.push(m.text())); out.on('pageerror', e => said.push('ERR ' + e.message));
  await out.setContent(html); await out.waitForTimeout(700);
  const seen = said.join('\n') + await out.evaluate(() => document.body.innerText);
  report('texts: exported page', /is 66003/.test(seen) && !/ERR/.test(seen), seen.slice(0, 500) + html.slice(0, 200));
  await browser.close();
  console.log('\n' + passed + '/' + (passed + failed) + ' text tests passed');
  process.exit(failed ? 1 : 0);
})();

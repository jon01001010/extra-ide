#!/usr/bin/env node
// What Emit does today, as small programs with their results (tests/emit-facts.txt). EMIT.md is written from
// these. A label that starts with "bug" is something that is wrong today: when it gets fixed this test fails,
// which is the reminder to update the expected line and EMIT.md. Headless Chromium, offline.
//
//   node tests/run-facts.js [path/to/emit-ide.html] [filter] [--write]     --write: record the results as expected
//
// A case:   @@ label | arguments ; arguments        one call of f per ";" group, arguments as JavaScript
//           program text
//           => result ; result                       TRAP / THROWN / ERRORS / BROKEN (invalid WebAssembly) + message
// Exit code 0 when every result is as written.
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');

const args = process.argv.slice(2), write = args.includes('--write');
const rest = args.filter(a => a !== '--write');
const FILE = path.resolve(rest[0] && /\.html$/.test(rest[0]) ? rest.shift() : path.join(__dirname, '..', 'emit-ide-1_32.html'));
const FILTER = rest[0] || '';
const LIST = path.join(__dirname, 'emit-facts.txt');
const text = fs.readFileSync(LIST, 'utf8');
const parts = text.split(/^@@ /m), head = parts.shift();
const cases = parts.map(b => {
  const nl = b.indexOf('\n'), h = b.slice(0, nl), bar = h.indexOf('|'), body = b.slice(nl + 1).replace(/\n+$/, ''), at = body.lastIndexOf('\n=> ');
  return { h, label: (bar < 0 ? h : h.slice(0, bar)).trim(), calls: bar < 0 ? [''] : h.slice(bar + 1).split(';').map(s => s.trim()), src: at < 0 ? body : body.slice(0, at), want: at < 0 ? null : body.slice(at + 4) };
});

(async () => {
  const browser = await chromium.launch();
  let page;
  async function open() {
    page = await browser.newPage();
    await page.route(/^https?:/, r => r.abort());
    await page.goto('file://' + FILE);
    await page.waitForFunction(() => typeof compileAndRun === 'function' && typeof _projLoad === 'function');
  }
  await open();
  let passed = 0, failed = 0;
  for (const c of cases) {
    if (FILTER && c.label.indexOf(FILTER) < 0) continue;
    let timer;
    const got = await Promise.race([page.evaluate(async ({ src, calls }) => {
      let r, inst;
      try { r = compile(src, 'wasm32'); } catch (e) { return 'THROWN ' + e.message; }
      if (r.errors.length) return 'ERRORS ' + r.errors.join(' // ');
      const log = [];
      try { inst = await WebAssembly.instantiate(await WebAssembly.compile(r.wasm), buildImportObject(r.imports, log)); } catch (e) { return 'BROKEN'; }
      _wasmMem = inst.exports.memory; window._wi = inst;
      const err = _emitInitRun(inst);
      if (err) return 'INIT ' + err;
      const ret = r.functions.find(f => f.name === 'f').node.returnType, out = [];
      for (const a of calls) {
        try {
          let v = inst.exports.f(...eval('[' + a + ']'));
          if (ret === 'str') v = JSON.stringify(_readStr(v));
          else if (ret === 'js') v = 'js ' + JSON.stringify(_handleVal(v));
          else if (typeof v === 'bigint') v = v + 'n';
          else if (Object.is(v, -0)) v = '-0';
          out.push(String(v));
        } catch (e) { out.push('TRAP ' + e.message); }
      }
      const said = log.filter(l => /^print/.test(l.fn)).map(l => l.args.join(','));
      return out.join(' ; ') + (said.length ? '   printed ' + said.join(' | ') : '');
    }, { src: c.src, calls: c.calls }).catch(e => 'PAGE ' + e.message.split('\n')[0]), new Promise(r => { timer = setTimeout(() => r('HANGS'), 8000); })]);
    clearTimeout(timer);
    if (got === 'HANGS') await open();
    if (write) { c.want = got; passed++; continue; }
    if (got === c.want) passed++;
    else { failed++; console.log('FAIL ' + c.label + '\n     expected ' + c.want + '\n     got      ' + got); }
  }
  await browser.close();
  if (write) fs.writeFileSync(LIST, head + cases.map(c => '@@ ' + c.h + '\n' + c.src + '\n=> ' + c.want + '\n').join('\n'));
  console.log(passed + '/' + (passed + failed) + (write ? ' facts recorded' : ' facts hold'));
  process.exit(failed ? 1 : 0);
})();

#!/usr/bin/env node
// Byte identity: programs without sound / music (or other drawer) blocks must compile exactly as before.
// Compiles every bundled example (EX of the base build) and every program of tests/run-interop.js with a base
// build and with this build, and compares the WASM bytes, the import list, the extra import properties and the
// errors. The base build is taken from git (default commit 8d7f2b4, the commit the drawer work started from).
//
//   node tests/run-bytes.js [path/to/emit-ide.html] [base-commit]
//
// Exit code 0 when every program is identical.
const { chromium } = require('playwright');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

(async () => {
  const file = path.resolve(process.argv[2] || path.join(__dirname, '..', 'emit-ide-1_32.html'));
  const ref = process.argv[3] || '8d7f2b4';
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'emit-bytes-'));
  const baseFile = path.join(tmp, 'base.html');
  fs.writeFileSync(baseFile, execFileSync('git', ['show', ref + ':emit-ide-1_32.html'], { cwd: path.join(__dirname, '..'), maxBuffer: 64 << 20 }));
  const src = fs.readFileSync(path.join(__dirname, 'run-interop.js'), 'utf8').split('\n');
  const a = src.findIndex(l => /^const TESTS = \[/.test(l)), b = src.findIndex((l, i) => i > a && /^\];/.test(l));
  const TESTS = eval('(' + src.slice(a, b + 1).join('\n').replace(/^const TESTS = /, '').replace(/;\s*$/, '') + ')');
  const browser = await chromium.launch();
  async function load(f) { const p = await browser.newPage(); await p.route(/^https?:/, r => r.abort()); await p.goto('file://' + f); await p.waitForFunction(() => typeof compileAndRun === 'function'); return p; }
  const base = await load(baseFile), cur = await load(file);
  const progs = [];
  // Each build compiles its own copy of an example: EX.art and EX.memory were renamed for case-insensitive names
  // (they declared r / R and spark / Spark), which must keep the bytes of the base build's version.
  for (const n of await base.evaluate(() => Object.keys(EX))) progs.push(['EX.' + n, await base.evaluate(n => EX[n], n), await cur.evaluate(n => typeof EX[n] === 'string' ? EX[n] : undefined, n)]);
  TESTS.forEach(t => progs.push(['interop.' + t.name, t.src]));
  const comp = (p, list) => p.evaluate(list => list.map(([n, s]) => { try { const r = compile(s, 'wasm32'); const props = {}; Object.keys(r.imports).forEach(k => { if (!/^\d+$/.test(k) && k !== 'strAt') props[k] = r.imports[k]; }); return { n, w: Array.from(r.wasm).join(','), i: JSON.stringify(r.imports.map(x => x.module + '.' + x.name)), p: JSON.stringify(props), e: JSON.stringify(r.errors) }; } catch (e) { return { n, t: e.message }; } }), list);
  const A = await comp(base, progs.map(p => [p[0], p[1]])), B = await comp(cur, progs.map(p => [p[0], p[2] === undefined ? p[1] : p[2]]));
  // Programs that use `await` get the await shadow stack (see _emitAwaitRoots in the IDE), and a program that
  // did not compile with the base build (it threw, e.g. a non-literal top-level initialiser before rough-edges)
  // cannot be byte-identical: both are listed, not counted as differences.
  // 7 / 2 is 3.5 since the exact division (EMIT.md, part 3): these two programs divide outside an int place.
  // A list of strings is a strarr and goes to js through its own import: the third program hands one over.
  // The last two give an int to typeOf / toStr: an int 0 is the number 0 there, no longer null.
  // The note imports.strAt (where the strings of a program are, EX.words and EX.confetti have it) is not code: not compared.
  const KNOWN = { 'EX.memory': 'exact division', 'interop.js-arithmetic-and-comparison-use-the-number': 'exact division', 'interop.arr-converts-to-a-js-array-when-handed-to-js': 'strarr', 'interop.callback-object-arg-as-handle': 'int 0 in a js place', 'interop.promise-resolve-handle-toStr': 'int 0 in a js place' };
  let same = 0, awaitDiff = 0, fresh = 0, divided = 0;
  A.forEach((x, i) => { if (JSON.stringify(x) === JSON.stringify(B[i])) same++; else if (x.t !== undefined && B[i].t === undefined) { fresh++; console.log('NEW   ' + x.n + ' (the base build did not compile it)'); } else if (KNOWN[x.n]) { divided++; console.log('KNOWN ' + x.n + ' (' + KNOWN[x.n] + ')'); } else if (/\bawait\b/.test(progs[i][1])) { awaitDiff++; console.log('AWAIT ' + x.n + ' (shadow stack)'); } else console.log('DIFF  ' + x.n); });
  await browser.close();
  try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (e) {}
  console.log('\n' + same + '/' + (A.length - awaitDiff - fresh - divided) + ' programs compile byte-identically to ' + ref + ' (wasm, imports, import props, errors)' + (awaitDiff ? '; ' + awaitDiff + ' with await differ by the shadow stack' : '') + (fresh ? '; ' + fresh + ' did not compile with ' + ref : ''));
  process.exit(same + awaitDiff + fresh + divided === A.length ? 0 : 1);
})();

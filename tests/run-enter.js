// app.exports of an exported .js: each call starts outside any try, whatever the call before it did.
//   node tests/run-enter.js [file.html]
const { chromium } = require('playwright'), path = require('path');
const FILE = path.resolve(process.argv[2] || path.join(__dirname, '../emit-ide-1_32.html'));
const SRC = `region a: int[10]
mut n = 0
import fn j(x: int) from "js"
fn ck(k: int) { if (k < 0 || k > 9) { throw "too far" } }
export fn g(k: int) int { ck(k)
 n = n + 1
 return a[k] }
export fn count() int { return n }
export fn t(k: int) int { try { return 1 % k } catch (e) { return -1 } }
export fn r(k: int) int { try { j(k)
 ck(k)
 return 1 } catch (e) { return -2 } }
export fn own(k: int) int { try { ck(k)
 return 1 } catch (e) { return -3 } }`;
(async () => {
  const browser = await chromium.launch(), ide = await browser.newPage(); let passed = 0, failed = 0;
  const report = (n, ok, d) => { if (ok) { passed++; console.log('PASS  ' + n) } else { failed++; console.log('FAIL  ' + n + '\n      ' + d) } };
  await ide.route(/^https?:/, r => r.abort());
  await ide.goto('file://' + FILE); await ide.waitForFunction(() => typeof _rgFast === 'function');
  const js = await ide.evaluate(src => _exportJs(_exportProgram(src, _exportCompile(src))), SRC), page = await browser.newPage();
  await page.route('http://export.test/**', r => r.request().url().endsWith('.js') ? r.fulfill({ contentType: 'text/javascript', body: js }) : r.fulfill({ contentType: 'text/html', body: '<!DOCTYPE html><body></body>' }));
  await page.goto('http://export.test/');
  const o = await page.evaluate(async () => {
    window.j = () => {};
    const app = await (await import('/program.js')).init({ run: false }), e = app.exports, go = (f, ...a) => { try { return String(e[f](...a)) } catch (x) { return '! ' + x.message } }, o = {};
    o.plain = [go('g', 3n), go('g', 50n), go('own', 50n), go('own', 5n)];
    o.trap = go('t', 0n); o.after = [go('g', 50n), go('count')];
    let inner; window.j = () => { inner = [go('g', 50n), go('count')]; };
    o.inside = [go('r', 50n), inner]; o.again = [go('r', 5n), go('g', 50n)];
    o.shape = [e.g.length, e.memory === app.memory, Object.keys(e).join() === Object.keys(app.instance.exports).join()];
    return o;
  });
  const is = (n, a, b) => report(n, JSON.stringify(a) === JSON.stringify(b), JSON.stringify(a) + ', expected ' + JSON.stringify(b));
  is('direct calls', o.plain, ['0', '! too far', '-3', '1']);
  report('an error that ends a call inside try', /^! /.test(o.trap), o.trap);
  is('the call after it', o.after, ['! too far', '1']);
  is('a call from js that a try called, and the try goes on', o.inside, ['-2', ['! too far', '1']]);
  is('and after that', o.again, ['1', '! too far']);
  is('the same names, lengths and memory', o.shape, [1, true, true]);
  await browser.close();
  console.log('\n' + passed + '/' + (passed + failed) + ' enter tests passed');
  process.exit(failed ? 1 : 0);
})();

#!/usr/bin/env node
// requires / ensures and what they need (EMIT-TODO.txt). Headless Chromium, offline.
//   1. paths without a return: a clear error, and no broken module for a function that returns on every path
//   2. block scopes: an inner variable does not touch the outer one of the same name
//   3. a ?? b
//   4. the number of arguments of a call
//   6. read: what requires and ensures may look like 
//   7. check: they are checked on entry and at every return; blame: a broken requires
//      names the line of the call; export: they stay in unless turned off; tested: the
//      tester with its edge cases and random inputs; run: what the RUN button says about them
//   5. conditions, comparing a str?, ~x, big ints, values of nothing, q = a as a value, names out of reach, for of and for in, strarr, mistakes that passed, null and 0,
//      rounding nan and infinity, the warning for a row that is not cut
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

// a program whose f gives the message of a broken promise in `call`, or "fine"
const says = (src, call) => src + '\nexport fn f(x: int) str { try { ' + call + ' } catch (e) { return e.message }\n return "fine" }';

// [label, source, expected]: a string / RegExp is the compile error; an array holds [argument, result] pairs of f;
// { warn } is a warning (null: none) of a program without errors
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
  ['scope: a block', 'export fn f(x: int) int { let y = 1\n { let y = 2\n y = 9 }\n return y }', [[0, 1]]],
  ['scope: a parameter, in an if', 'export fn f(x: int) int { if (x > 0) { let x = 2 } else { let x = 3 }\n return x }', [[5, 5], [-5, -5]]],
  ['scope: another type inside', 'export fn f(x: int) int { let y = 1\n { let y = 2.5\n y += 1 }\n { let y = "a" }\n return y }', [[0, 1]]],
  ['scope: the initial value sees the outer one', 'export fn f(x: int) int { let y = 1\n { let y = y + 10\n { let y = y * 2\n x += y }\n x += y }\n return x * 100 + y }', [[0, 3301]]],
  ['scope: nested loops with one name', 'export fn f(x: int) int { let n = 0\n for (let i = 0; i < 3; i++) { for (let i = 0; i < 2; i++) { n++ }\n n += i * 10 }\n return n }', [[0, 36]]],
  ['scope: a loop, then the outer one', 'export fn f(x: int) int { let i = 100\n for (let i = i - 98; i < 5; i++) { x += i }\n return i + x }', [[0, 109]]],
  ['scope: while, break and continue', 'export fn f(x: int) int { let n = 0\n while (n < 5) { n++\n let x = n\n if (x == 2) { continue }\n if (x == 4) { break } }\n return x * 10 + n }', [[7, 74]]],
  ['scope: catch (e)', 'export fn f(e: int) int { try { throw "x" } catch (e) { }\n return e }', [[7, 7]]],
  ['scope: a global', 'mut g = 1\nfn h() int { return g }\nexport fn f(x: int) int { { let g = g + 4\n x = g }\n g = 9\n return h() * 10 + x }', [[0, 95]]],
  ['scope: finally on return', 'mut s = 0\nfn g(y: int) int { try { let y = 50\n if (y > 9) { let y = 60\n return y }\n return y } finally { s = y } }\nexport fn f(x: int) int { return g(x) * 100 + s }', [[3, 6003]]],
  ['scope: finally on break and continue', 'export fn f(x: int) int { let s = 0\n for (let i = 0; i < 4; i++) { let y = i\n try { let y = 50\n if (i == 1) { continue }\n if (i == 3) { break }\n s += y } finally { s += y } }\n return s }', [[0, 106]]],
  ['scope: finally with its own variable, in a nested try', 'export fn f(x: int) int { let y = 1\n try { let y = 2\n try { let y = 3\n return y } finally { let z = y\n x += z } } finally { x += y * 10\n return x } }', [[0, 12]]],
  ['scope: a region parameter', 'region r: int[2]\nfn g(a: region int) int { { let a = 5 }\n a[1] = 8\n return a[1] + a.length }\nexport fn f(x: int) int { return g(r) }', [[0, 10]]],
  ['scope: with a js value', 'export fn f(x: int) int { let o = {a: 5}\n { let o = [1, 2]\n x += o.length }\n return x + o.a }', [[0, 7]]],
  ['scope: a declared variable without a value starts again on each turn', 'export fn f(x: int) int { let s = 0\n for (let i = 0; i < 3; i++) { let t: int\n let u: num\n t++\n u += 0.5\n s += t\n if (u > 0.6) { s += 100 } }\n return s }', [[0, 3]]],
  ['??: an int is never null', 'export fn f(x: int) int { return x ?? 3 }', [[5, 5], [0, 0]]],
  ['??: in an expression, and chained', 'export fn f(x: int) int { let y = 1 + (x ?? 3)\n return y * 10 + (x ?? 1 ?? 2) }', [[5, 65]]],
  ['??: the right side only runs when needed', 'mut s = 0\nfn g() int { s++\n return 9 }\nexport fn f(x: int) int { let o = {a: 5}\n let p: int = o.a ?? g()\n let q: int = o.zz ?? g()\n let r = x ?? g()\n return p * 100 + q * 10 + s }', [[1, 591]]],
  ['??: js values that count as false are kept', 'export fn f(x: int) int { let o = {z: 0, b: false, s: "", n: 2.5}\n let r: str = "" + (o.z ?? 7) + "," + (o.b ?? 7) + "," + (o.s ?? 7) + "," + (o.n ?? 7)\n if (r == "0,false,,2.5") { return 1 }\n return 0 }', [[1, 1]]],
  ['??: the right side as a js value, 0 and false included', 'export fn f(x: int) int { let o = {a: 1}\n let r: str = JSON.stringify([o.z ?? 0, o.z ?? 2.5, o.z ?? "t", o.z ?? false, o.z ?? null, o.z ?? [1, 2], o.z ?? x, o.y ?? o.z ?? o.a])\n if (r == "[0,2.5,\\"t\\",false,null,[1,2],7,1]") { return 1 }\n return 0 }', [[7, 1]]],
  ['??: null on the left', 'export fn f(x: int) int { return null ?? x }', [[4, 4]]],
  ['??: into int, num, str and bool', 'export fn f(x: int) int { let o = {a: 1}\n let i: int = o.z ?? 3\n let n: num = o.z ?? 1.5\n let s: str = o.z ?? "s"\n let b: bool = o.z ?? true\n if (o.z ?? true) { i++ }\n let r: str = s + i + n + b\n if (r == "s41.5true") { return 1 }\n return 0 }', [[1, 1]]],
  ['??: a division on the left', 'export fn f(x: int) num { let i: int = x / 2 ?? 9\n return (x / 2 ?? 9) + i }', [[7, 6.5]]],
  ['??: str?', 'fn g(s: str?) str { return s ?? "none" }\nexport fn f(x: int) int { let e = substr("abc", 1, 0)\n return strLen(g(null)) * 100 + strLen(g("a")) * 10 + strLen(g(e)) }', [[1, 410]]],
  ['??: after x +=, and in a loop condition', 'export fn f(x: int) int { let o = {a: 3}\n x += o.a ?? 10\n for (let i = 0; i < (o.z ?? 2); i++) { x += 100 }\n return x }', [[1, 204]]],
  ['??: a throw on the right', 'fn g() int { throw "no"\n return 1 }\nexport fn f(x: int) int { let o = {a: 3}\n try { let q: int = o.a ?? g()\n let r: int = o.z ?? g()\n return q } catch (e) { return -1 } }', [[1, -1]]],
  ['?? err: a call that returns nothing', 'fn g() { print(1) }\nexport fn f(x: int) int { return x ?? g() }', /returns nothing, so it can't be used with \?\?/],
  ['?? err: int?', 'export fn f(x: int?) int { return x ?? 1 }', /Parameter 'x' of f\(\) has the type int\?, but an int can't be null — use js, which holds a number or null/],
  ['args: js functions take any number', 'export fn f(x: int) int { let o = {a: 1}\n let a: int = Math.max(1, 2, x)\n let b: int = Math.max(x)\n let c: int = parseInt("12")\n let d: int = parseInt("12", 8)\n return a + b + c + d }', [[5, 32]]],
  ['args: an own function named like a builtin', 'fn max(a: int, b: int, c: int) int { return a * 100 + b * 10 + c }\nexport fn f(x: int) int { return max(x, 2, 3) }', [[1, 123]]],
  ['args err: too few', 'fn g(a: int, b: num) int { return a }\nexport fn f(x: int) int {\n return g(1)\n}', /^3:9: g\(\) takes 2 arguments \(a, b\), but this call has 1$/],
  ['args err: too many', 'fn g(a: int) int { return a }\nexport fn f(x: int) int {\n return 100 + g(1, 2)\n}', /^3:20: g\(\) takes 1 argument \(a\), but this call has 2$/],
  ['args err: none wanted', 'fn g() { }\nexport fn f(x: int) { g(x) }', /^2:\d+: g\(\) takes no arguments, but this call has 1$/],
  ['args err: a statement', 'fn g(a: int) { }\nexport fn f(x: int) { g() }', /g\(\) takes 1 argument \(a\), but this call has none/],
  ['args err: a call of itself, inside a call', 'export fn f(n: int) int { if (n > 0) { return abs(f()) }\n return 1 }', /f\(\) takes 1 argument \(n\), but this call has none/],
  ['args err: a builtin', 'export fn f(x: num) num { return pow(x) }', /pow\(\) takes 2 arguments \(b, e\), but this call has 1/],
  ['args err: print of two values', 'export fn f(x: int) { print(x, 2) }', /print\(\) takes 1 argument .* to print several values on one line, join them/],
  ['args err: with a region', 'region r: int[2]\nfn g(a: region int, k: int) int { return a[0] + k }\nexport fn f(x: int) int { return g(r) }', /g\(\) takes 2 arguments \(a, k\), but this call has 1/],
  ['args err: a declared import', 'import fn foo(a: int) int from "js"\nexport fn f(x: int) int { return foo() }', /foo\(\) takes 1 argument \(a\), but this call has none/],
  ['cond: bool and js', 'export fn f(x: int) int { let o = {a: 0, b: "x"}\n let n = 0\n if (o.a || o.b && x > 1) { n += 1 }\n if (o.a) { n += 10 }\n while (o.b) { n += 100\n break }\n return n }', [[5, 101]]],
  ['cond: while (1)', 'export fn f(x: int) int { while (1) { x++\n if (x > 9) { return x } } }', [[1, 10]]],
  ['cond: a str? is compared with null', 'fn g(s: str?) int { if (s == null) { return 1 }\n if (null != s && s != null) { return 2 }\n return 3 }\nexport fn f(x: int) int { return g(null) * 10 + g("") }', [[1, 12]]],
  ['str?: compared with str? and str, null is not ""', 'fn g(a: str?, b: str?) int { if (a == b) { return 1 }\n if (a != b) { return 0 }\n return 9 }\nfn h(a: str?, b: str) int { if (a == b && b == a) { return 1 }\n return 0 }\nexport fn f(x: int) int { return g("a", "a") * 100000 + g("a", "b") * 10000 + g(null, "") * 1000 + g(null, null) * 100 + h("a", "a") * 10 + h(null, "") }', [[1, 100110]]],
  ['str?: compared with js', 'export fn f(x: int) int { let o = {a: "a", e: "", n: 5}\n let s: str? = "a"\n let z: str? = null\n let r = 0\n if (s == o.a) { r += 1 }\n if (z == o.zz) { r += 10 }\n if (z == o.e || o.n == s) { r += 100 }\n if (o.zz != s) { r += 1000 }\n return r }', [[1, 1011]]],
  ['~: the bits of an int', 'export fn f(x: int) int { return ~~x * 1000 + (~x & 7) * 100 + ~(x / 2) }', [[5, 5197]]],
  ['~: in a num, a string and an argument', 'let g = ~4\nfn h(s: str) int { return strLen(s) }\nexport fn f(x: int) num { let o = {a: x}\n let j: int = ~o.a\n return ~x + 0.5 + h("" + ~x) * 100 + abs(~x) * 1000 + j }', [[9, 10280.5]]],
  ['~ err: a num', 'export fn f(x: num) num { return ~x }', /^1:34: ~ works on whole numbers \(int\), but this is a num — round it first, e\.g\. ~floor\(x\)$/],
  ['~ err: a bool', 'export fn f(x: int) bool { return ~(x > 1) }', /but this is a bool — write ! for a bool/],
  ['! and - err: the place is the sign, not what follows it', 'export fn f(x: int) bool {\n return !x\n}', /^2:9: ! needs a bool/],
  ['big ints: the smallest and the largest', 'export fn f(x: int) int { let a = -9223372036854775808\n let b = 9223372036854775807\n if (a == -9223372036854775807 - 1 && b + 1 == a && -0x8000000000000000 == a && -9223372036854775808 < b) { return 1 }\n return 0 }', [[1, 1]]],
  ['big ints: at top level, all 64 bits', 'let a = 9007199254740993\nlet b: int = 9007199254740992 + 1\nlet c = -9223372036854775808\nlet d = 9223372036854775807 + 1\nlet e: int = 9223372036854775807 / 3\nlet g = 7 - 10 % 4 * 2\nexport fn f(x: int) int { if (a == b && a - 9007199254740992 == 1 && c == d && e * 3 + 1 == 9223372036854775807) { return g }\n return 0 }', [[1, 3]]],
  ['big ints: too big for an int is fine as a num', 'let g: num = 9223372036854775808\nexport fn f(x: int) int { let y: num = 10000000000000000000000\n if (y / 10000000000000000000000.0 == 1.0 && g > 9000000000000000000.0) { return x }\n return 0 }', [[2, 2]]],
  ['big ints err: too big', 'export fn f(x: int) int {\n return x + 9223372036854775808\n}', /^2:13: This number is too big for an int \(the largest is 9223372036854775807\) — for a num write 9223372036854775808\.0$/],
  ['big ints err: too big at top level', 'let g = 0xFFFFFFFFFFFFFFFF\nexport fn f(x: int) int { return g }', /^1:9: This number is too big for an int \(the largest is 9223372036854775807\)$/],
  ['big ints err: / 0 at top level', 'let g: int = 1 / 0\nexport fn f(x: int) int { return g }', /^1:14: Divide by zero$/],
  ['big ints err: % 0 at top level', 'let g = 5 % 0\nexport fn f(x: int) int { return g }', /^1:9: % by zero$/],
  ['big ints: in an array, every way in and out', 'export fn f(x: int) int { let m = 9223372036854775807\n let a = [9007199254740993, -9223372036854775808, 0]\n a.push(m)\n push(a, m - 1)\n a[2] = m\n setItem(a, 0, a[0] + 2)\n a[1] += 1\n if (a.pop() == m - 1 && pop(a) == m && a[2] == m && getItem(a, 0) == 9007199254740995 && a[1] == -m && a.length == 3) { return 1 }\n return 0 }', [[1, 1]]],
  ['big ints: an array of them given to js, as a num, and next to other values', 'export fn f(x: int) int { let o = {t: "hi"}\n let b = [x, 9007199254740993]\n let a = [o, b]\n let j: js = a[0]\n let s = "" + JSON.stringify(b)\n if (j.t == "hi" && getItem(a[1], 1) == 9007199254740993 && getNumItem(b, 1) == 9007199254740992.0 && s == "[5,9007199254740992]") { return 1 }\n return 0 }', [[5, 1]]],
  ['assign: an int inside num maths, conditions and arguments', 'mut g = 0\nexport fn f(x: int) int { let q = 0\n let a = 0.5 + (q = x)\n let b: num = (q = x + 1)\n let c = 0.5 + x++\n let d = 0.5 + (g = q)\n let e = sqrt(q = 9)\n if (a == 7.5 && b == 8.0 && c == 8.5 && d == 8.5 && e == 3.0 && 8.5 < (q = 9)) { return q * 10 + x }\n return 0 }', [[7, 98]]],
  ['assign: its value has the type of the variable', 'export fn f(x: int) int { let q = 0.0\n let r = (q = x)\n let i: int = 0\n let n = 0.5 + (i = x / 2)\n let o: js = null\n let s: str = "" + (o = 5) + (o = "a")\n if (r / 2 == 3.5 && n == 3.5 && s == "5a") { return 1 }\n return 0 }', [[7, 1]]],
  ['void err: let', 'fn v() { }\nexport fn f(x: int) {\n let a = v()\n}', /^3:10: This returns nothing — there is no value to use here$/],
  ['void err: in a list', 'fn v() { }\nexport fn f(x: int) { let a = [1, v()] }', /This returns nothing/],
  ['void err: to js', 'fn v() { }\nexport fn f(x: int) { Math.max(1, v()) }', /^2:35: max\(\): argument 2 is a call that returns nothing — there is no value to pass$/],
  ['void err: to a js global', 'fn v() { }\nexport fn f(x: int) { parseInt(v()) }', /parseInt\(\): argument 1 is a call that returns nothing/],
  ['void err: in an object', 'fn v() { }\nexport fn f(x: int) { let o = {a: v()} }', /This returns nothing/],
  ['void err: a property of it', 'fn v() { }\nexport fn f(x: int) { let a = v().x }', /This returns nothing/],
  ['void err: compared', 'fn v() { }\nexport fn f(x: int) bool { return v() == v() }', /This returns nothing/],
  ['void err: a builtin', 'export fn f(x: int) { let a = printStr("x") }', /This returns nothing/],
  ['assign err: a name that does not exist', 'export fn f(x: int) {\n zz = 3\n}', /^2:2: 'zz' is not defined — declare it with let or mut first \(for a JS global write window\.zz\)$/],
  ['reach: the same name in two loops, a global above a local, a js global of a name used in another function', 'let g = 4\nfn other() { let name = 1 }\nexport fn f(x: int) int { let o = {a: x}\n let n: int = o.a\n for (let i = 0; i < 3; i++) { n += i }\n for (let i = 0; i < 3; i++) { n += i }\n let r = g\n let g = 5\n let w = name\n return n * 100 + r * 10 + g }', [[1, 745]]],
  ['reach err: a loop variable after its loop, with js', 'export fn f(x: int) int { let o = {a: 1}\n let n = o.a\n for (let i = 0; i < 3; i++) { }\n return i\n}', /^4:9: 'i' only exists inside its block \(line 3\) — declare it before the block to use it here \(for the JS global write window\.i\)$/],
  ['reach err: the same without js', 'export fn f(x: int) int { for (let i = 0; i < 3; i++) { }\n return i\n}', /^2:9: 'i' only exists inside its block \(line 1\) — declare it before the block to use it here$/],
  ['reach err: assigned after its block', 'export fn f(x: int) { let o = {a: 1}\n { let q = 5 }\n q = 3\n}', /'q' only exists inside its block \(line 2\)/],
  ['reach err: a property, and a call', 'export fn f(x: int) js { let o = {a: 1}\n { let p = o }\n return p.a\n}', /'p' only exists inside its block/],
  ['reach err: called after its block', 'export fn f(x: int) js { let o = {a: 1}\n { let p = o }\n return p(1)\n}', /'p' only exists inside its block/],
  ['reach err: the variable of a catch', 'export fn f(x: int) js { try { throw "x" } catch (err) { }\n return err\n}', /'err' only exists inside its block/],
  ['reach err: above its let', 'export fn f(x: int) int { let r = q\n let q = 5\n return r\n}', /^1:35: 'q' is used above its let \(line 2\) — move the let up$/],
  ['reach err: above its let, with js', 'export fn f(x: int) int { let o = {a: 1}\n let r = q\n let q = 5\n return r\n}', /^2:10: 'q' is used above its let \(line 3\)/],
  ['reach err: in its own first value', 'export fn f(x: int) int { let q = q + 1\n return q\n}', /^1:35: 'q' is used in its own first value$/],
  ['for of: ints, nums, a string, no let, a typed value', 'export fn f(x: int) int { let t = 0\n for (let v of [1, 2, x]) { t = t * 10 + v }\n let n = 0.0\n for (let v of [1.5, 2.25]) { n += v }\n let s = ""\n for (let c of "abc") { s = c + s }\n let last = 0\n for (last of [7, 8]) { }\n let h = 0.0\n for (let v: num of [4, 5]) { h += v / 2 }\n if (n == 3.75 && s == "cba" && last == 8 && h == 4.5) { return t }\n return 0 }', [[4, 124]]],
  ['for of: js lists, a Set, objects', 'export fn f(x: int) int { let o = {a: [1, x], l: [{n: 10}, {n: 20}]}\n let t = 0\n for (let v of o.a) { t += v }\n for (let v of new Set([100, 100, 200])) { t += v }\n for (let v of o.l) { t += v.n }\n return t }', [[2, 333]]],
  ['for in: the keys of an object and of an array', 'export fn f(x: int) int { let o = {a: 1, b: 2}\n let t = ""\n for (let k in o) { t = t + k + o[k] }\n for (let k in [7, 8]) { t = t + k }\n if (t == "a1b201") { return 1 }\n return 0 }', [[1, 1]]],
  ['for of: a list in a list, break, continue, return, growing', 'fn first(l: arr) int { for (let v of l) { if (v > 2) { return v } }\n return 0 }\nexport fn f(x: int) int { let t = 0\n for (let r: arr of [[1, 2], [3]]) { for (let v of r) { t = t * 10 + v } }\n for (let v of [1, 2, 3, 4]) { if (v == 2) { continue }\n if (v == 4) { break }\n t = t * 10 + v }\n let g = [1, 2, 3]\n let n = 0\n for (let v of g) { if (v < 3) { push(g, v + 10) }\n n += 1 }\n return t * 100 + n * 10 + first([1, 5]) }', [[1, 1231355]]],
  ['for of: a region, a region parameter, a variable named of, the list and the value with one name', 'region r: int[4]\nfn sum(q: region int) int { let t = 0\n for (let v of q) { t += v }\n return t }\nexport fn f(x: int) int { for (let i = 0; i < 4; i++) { r[i] = i * x }\n let t = 0\n for (let v of r) { t += v }\n for (let of = 0; of < 3; of++) { t += of }\n let y = [1, 2]\n for (let y of y) { t += y }\n return t * 100 + sum(r) }', [[2, 1812]]],
  ['for of err: a list in a list without its type', 'export fn f(x: int) { for (let r of [[1], [2]]) { for (let v of r) { } } }', /for \(let row: arr of grid\)/],
  ['for of err: a num', 'export fn f(x: int) { for (let v of 2.5) { } }', /^1:37: for \(… of …\) needs a list or a string, but this is num$/],
  ['for of err: nothing', 'fn v() { }\nexport fn f(x: int) { for (let a of v()) { } }', /needs a list or a string, but this call returns nothing/],
  ['for in err: a string', 'export fn f(x: int) { for (let a in "ab") { } }', /goes over the keys of a js object, but this is str/],
  ['for of err: the value after the loop', 'export fn f(x: int) int { for (let v of [1]) { }\n return v }', /'v' only exists inside its block/],
  ['strarr: read, store, +=, push, pop, compare, past the end', 'export fn f(x: int) int { let b = ["", "k" + x]\n b[0] = "long " + x\n b[1] += "!"\n b.push("z")\n let p = b.pop()\n let e: strarr = []\n e.push("q")\n if (b[0] == "long 5" && b[1] == "k5!" && p == "z" && b.length == 2 && b[0].length == 6 && b[9] == "" && e[0] == "q") { return 1 }\n return 0 }', [[5, 1]]],
  ['strarr: for of, a parameter, a result, a list of lists, a js string stored', 'fn mk(n: int) strarr { let b: strarr = []\n for (let i = 0; i < n; i++) { b.push("n" + i) }\n return b }\nfn all(a: strarr) str { let t = ""\n for (let w of a) { t = t + w }\n return t }\nexport fn f(x: int) int { let t = ""\n for (let r: strarr of [["a", "b"], ["c"]]) { for (let w of r) { t = t + w } }\n let o = {s: "js"}\n let l = ["-"]\n l[0] = o.s\n if (t == "abc" && all(mk(x)) == "n0n1n2" && l[0] == "js") { return 1 }\n return 0 }', [[3, 1]]],
  ['strarr: strings built while running reach js as strings', 'export fn f(x: int) int { let b = ["a" + x, "", "c"]\n let j: js = b\n let s = "" + JSON.stringify(b)\n let t = "" + b\n let u = "" + j[0]\n if (s == "[\\"a5\\",\\"\\",\\"c\\"]" && t == "a5,,c" && u == "a5") { return 1 }\n return 0 }', [[5, 1]]],
  ['strarr: a list of strings and ints is still an arr', 'export fn f(x: int) int { let b = [x, "s"]\n b[0] += 1\n return b[0] }', [[5, 6]]],
  ['strarr err: an int stored', 'export fn f(x: int) { let b = ["a"]\n b[0] = 5 }', /This array holds strings \(strarr\) — an int can't be stored in it/],
  ['strarr err: a num pushed', 'export fn f(x: int) { let b = ["a"]\n b.push(2.5) }', /This array holds strings \(strarr\) — a num/],
  ['strarr err: given as a numarr', 'fn g(a: numarr) num { return a[0] }\nexport fn f(x: int) num { return g(["a"]) }', /parameter a is numarr, but this is strarr/],
  ['lists to js: plain ints stay ints, whatever text the program has', 'export fn f(x: int) int { let s = "hello"\n let l = [1024, 1030, 2000, 48000]\n let a = "" + JSON.stringify(l)\n let b = "" + l\n let c = "" + JSON.stringify(toJsArray(l))\n let d = "" + l.join("-")\n if (a == "[1024,1030,2000,48000]" && b == "1024,1030,2000,48000" && c == a && d == "1024-1030-2000-48000") { return 1 }\n return 0 }', [[1, 1]]],
  ['lists to js: ints and strings in one list, and strings through arr and int', 'fn g(a: arr) str { return "" + a }\nfn h() arr { return ["r" + 1] }\nexport fn f(x: int) int { let l = [x, "s"]\n l.push("t" + x)\n l[0] = "q"\n let e = []\n e.push("u" + x)\n let i: int = ["v", "w" + x]\n let a = "" + JSON.stringify(l) + JSON.stringify(e) + JSON.stringify(toJsArray(i)) + g(["y" + x]) + h()\n if (a == "[\\"q\\",\\"s\\",\\"t5\\"][\\"u5\\"][\\"v\\",\\"w5\\"]y5r1") { return 1 }\n return 0 }', [[5, 1]]],
  ['strarr err: a mixed list', 'export fn f(x: int) { let w: strarr = ["a", 5] }', /^1:39: A strarr holds strings, but this list also has other values/],
  ['mistakes: what still passes', '/* a */ fn two(a: i64, b: f64, c: str?) int { return 2 } /**/\n// /* a line\nexport fn f(x: int) int { let n = 0\n while (n < 9) { n++\n if (n == 3) { continue }\n if (n == 5) { break } }\n for (let v of [1, 2]) { if (v == 1) { continue }\n n += v }\n let s = "/* no"\n let a = 3\n let a = n\n return a * 10 + two(1, 2.0, s) }', [[1, 72]]],
  ['mistake err: two functions with one name', 'fn a() int { return 1 }\nfn a() int { return 2 }\nexport fn f(x: int) int { return a() }', /^2:1: "a" is already declared at line 1 of this file/],
  ['mistake err: a function and a variable with one name', 'let a = 3\nfn a() int { return 2 }\nexport fn f(x: int) int { return a }', /^2:1: "a" is already declared at line 1/],
  ['mistake err: two top-level variables with one name', 'let a = 3\nlet a = 4\nexport fn f(x: int) int { return a }', /^2:1: "a" is already declared at line 1/],
  ['mistake err: two parameters with one name', 'export fn f(x: int, x: int) int { return x }', /^1:21: Two parameters are called "x"/],
  ['mistake err: a parameter of a type that does not exist', 'export fn f(a: number) int { return 1 }', /^1:16: Parameter 'a' of f\(\) has the type number, which does not exist — did you mean num\?$/],
  ['mistake err: a variable of a type that does not exist', 'export fn f(x: int) int {\n let a: foo? = null\n return 1 }', /^2:2: 'a' has the type foo, which does not exist — the types are/],
  ['mistake err: a result of a type that does not exist', 'export fn f(x: int) foo { return 1 }', /The result of f\(\) has the type foo, which does not exist/],
  ['mistake err: the same with an arrow', 'export fn f(x: int) -> string { return "a" }', /which does not exist — did you mean str\?$/],
  ['mistake err: a struct as a type', 'struct P { x: int }\nexport fn f(a: P) int { return 1 }', /^2:16: Parameter 'a' of f\(\) has the type P, a struct — a struct only lives in a region/],
  ['mistake err: break outside a loop', 'export fn f(x: int) int {\n if (x > 1) { break }\n return 1 }', /^2:15: break only works inside a loop — to leave the function write return$/],
  ['mistake err: continue outside a loop', 'export fn f(x: int) int { for (let i = 0; i < 3; i++) { }\n continue\n return 1 }', /^2:2: continue only works inside a loop$/],
  ['mistake err: a comment that never ends', 'export fn f(x: int) int { return 1 }\n/* never', /^This comment never ends — close it with \*\/ at 2:1$/],
  ['mistake err: a string that never ends', 'export fn f(x: int) str { return "abc }', /^This string never ends — close it with " at 1:34$/],
  ['null: a js variable holds a number or null, 0 too', 'fn j(a: js) bool { return a == null }\nfn z() js { return 0 }\nexport fn f(x: int) int { let q: js? = null\n let n = 0\n if (q == null) { n += 1 }\n q = x - x\n if (q != null) { n += 10 }\n if (q == 0 && q + 1 == 1) { n += 100 }\n let k: js = 0\n let s = "" + JSON.stringify([q, k, x - x]) + toStr(x - x) + typeOf(0)\n if (s == "[0,0,0]0number") { n += 1000 }\n if (!j(0) && !j(x - x) && j(null) && z() != null) { n += 10000 }\n return n }', [[5, 11111]]],
  ['null: in a list of js values it stays null', 'export fn f(x: int) int { let o = {a: 5}\n let e: js = null\n let l = [o, e]\n let a: js = l[1]\n let b: js = l[9]\n let c: js = l[0]\n let m = newArray(0)\n push(m, o)\n let d: js = m[4]\n if (a == null && b == null && d == null && c.a == 5) { return 1 }\n return 0 }', [[1, 1]]],
  ['null: in a list of ints 0 is 0', 'export fn f(x: int) int { let l = [0, 5]\n let a: js = l[0]\n if (a != null && toStr(l[0]) == "0") { return 1 }\n return 0 }', [[1, 1]]],
  ['null: str? as a result and a parameter', 'fn g(a: int) str? { if (a == 1) { return null }\n return "" }\nfn h(s: str?) bool { return s == null }\nexport fn f(x: int) int { if (g(1) == null && g(2) != null && h(null) && !h("")) { return 1 }\n return 0 }', [[1, 1]]],
  ['null err: num?', 'export fn f(x: int) int { let q: num? = null\n return 1 }', /^1:27: 'q' has the type num\?, but a num can't be null — use js, which holds a number or null$/],
  ['null err: arr?', 'export fn f(x: arr?) int { return 1 }', /but an arr can't be null — use arr and an empty list \[\]$/],
  ['null err: a result bool?', 'fn g() bool? { return null }\nexport fn f(x: int) int { return 1 }', /The result of g\(\) has the type bool\?, but a bool can't be null — use js, which holds a bool or null/],
  ['null err: given to a num', 'fn h(a: num) num { return a }\nexport fn f(x: int) num { return h(null) }', /^2:36: h\(\): parameter a is num, which is never null$/],
  ['null err: given to a builtin num', 'export fn f(x: int) num { return sqrt(null) }', /which is never null/],
  ['round: try catches nan, infinity and too big', 'export fn f(k: int) int { let z = 0.0\n let n = 0\n try { let a = floor(z / z) } catch (e) { n = n + 1 }\n try { let a = ceil(-1.0 / z) } catch (e) { n = n + 10 }\n try { let a = round(1e300) } catch (e) { n = n + 100 }\n try { let a = sign(z / z) } catch (e) { n = n + 1000 }\n return n }', [[0, 1111]]],
  ['round: caught through a function', 'fn g(x: num) int { let a = floor(x)\n return a + 1 }\nexport fn f(k: int) int { let z = 0.0\n try { return g(z / z) } catch (e) { return 7 } }', [[0, 7]]],
  ['round: plain numbers are as before', 'export fn f(k: int) int { try { return floor(-2.5) * 1000 + ceil(2.1) * 100 + round(2.5) * 10 + sign(-3.0) } catch (e) { return 7 } }', [[0, -2671]]],
  ['row warn: (y / 4) * w + x', 'export fn f(y: int) int { let g = newArray(99)\n return g[(y / 4) * 8 + 1] }', { warn: /^2:\d+: This index multiplies a division that is not whole.*Write floor\(a \/ b\) \* w/ }],
  ['row warn: x + w * (y / 4 + 1), in a region', 'region r: int[99]\nexport fn f(y: int) { r[1 + 8 * (y / 4 + 1)] = 1 }', { warn: /^2:\d+: This index multiplies/ }],
  ['row warn: none for floor, x / 4 alone, (y / 4) * w alone', 'region r: int[99]\nexport fn f(y: int) int { return r[floor(y / 4) * 8 + 1] + r[y * 8 + y / 4] + r[(y / 4) * 8] + r[(y + 1) / 2] }', { warn: null }],
  ['read: clauses in any order, on lines', 'export fn f(x: int) int\n  ensures result > 0\n  requires x > 0 && x < 99\n  ensures result >= x || x == 3\n{\n  return x + 1\n}', [[5, 6]]],
  ['read: after ->, without a result type, with ; and comments', 'fn g(x: int) requires (x > 0); { }\nexport fn f(x: int) -> int // a promise {\n /* requires nothing { */ requires x > 0; ensures result == x // {\n{ g(x)\n return x }', [[5, 5]]],
  ['read: the words are ordinary names elsewhere', 'let Ensures = 3\nfn requires(ensures: int) int { let result = ensures\n return result + Ensures }\nexport fn f(requires: int) int requires requires > 0 { return requires(requires) }', [[5, 10]]],
  ['read: parameters and result come before globals of any case', 'let X = "a"\nlet Result = true\nexport fn f(x: int) int REQUIRES x > 0 Ensures RESULT > 0 && x < 9 { return x }', [[5, 5]]],
  ['read: a let of the body stays out of the clause', 'let limit = 9\nexport fn f(x: int) int requires x < limit ensures result < limit { let limit = 2\n let result = x + limit\n return result }', [[5, 7]]],
  ['read: js, strings, objects and lists', 'export fn f(x: int) int requires Number.isInteger(x) && Object.keys({x: x, Y: "a{b"}).length == 2 requires [1, 2].length == 2 ensures Math.abs(result) > 0 { return x }', [[5, 5]]],
  ['read: results of other types', 'fn a(o: js) js ensures result != null { return o }\nfn b() str? ensures result == null || result != "" { return null }\nfn c() numarr ensures result.length > 1 { return [1.5, 2.5] }\nexport fn f(x: int) int { return x }', [[5, 5]]],
  ['read: regions', 'struct Ball { x: int, y: int }\nregion balls: Ball[9]\nregion q: int[9]\nexport fn f(x: int) int requires balls[x].x == 0 && q.length > x ensures q[result] == 0 { return x }', [[5, 5]]],
  ['read: names of other files', '//// file: main.emit\nimport game.rules\nexport fn f(x: int) int\n  requires rules.OK(x) && x < rules.limit\n  ensures Rules.ok(Result)\n{ return x }\n//// file: game/rules.emit\npackage game\npublic let Limit = 9\npublic fn ok(x: int) bool requires x < LIMIT { return x > 0 }', [[5, 5]]],
  ['read err: a private name of another file', '//// file: main.emit\nimport lib\nexport fn f(x: int) int requires lib.hid > x { return x }\n//// file: lib.emit\nlet hid = 9', /main\.emit:2:\d+: "hid" is private/],
  ['read err: a clause that is not a bool', 'export fn f(x: int) int\n requires x\n{ return x }', /^2:11: What requires says must be a bool, but this is an int — write x != 0/],
  ['read err: an assignment', 'export fn f(x: int) int requires x = 3 { return x }', /A clause only looks: requires can't change a variable \(to compare, write ==\)/],
  ['read err: an assignment inside', 'export fn f(x: int) int ensures result > x++ { return x }', /A clause only looks: ensures can't change a variable$/],
  ['read err: result of nothing', 'export fn f(x: int) ensures result > 1 { }', /^1:29: This function returns nothing, so there is no result/],
  ['read err: a parameter called result', 'export fn f(result: int) int ensures result > 1 { return 1 }', /rename the parameter/],
  ['read err: result in requires', 'export fn f(x: int) int requires result > 1 { return 1 }', /only ensures can use it/],
  ['read err: result in the body', 'export fn f(x: int) int ensures result > 1 { return result }', /'result' is the returned value in ensures, not in the body/],
  ['read err: no condition', 'export fn f(x: int) requires { }', /requires needs a condition before the \{/],
  ['read err: half a condition', 'export fn f(x: int) int\n requires x >\n{ return 1 }', /^3:1: The requires clause stops too early/],
  ['read err: a word like it', 'export fn f(x: int) int require x > 1 { return 1 }', /"require" means nothing here — a promise is written requires/],
  ['check: promises that hold', 'fn g(x: int, lo: int, hi: int) int\n  requires lo <= hi\n  ensures result >= lo && result <= hi\n{ if (x < lo) { return lo }\n if (x > hi) { return hi }\n return x }\nexport fn f(x: int) int { return g(x, 1, 3) }', [[5, 3], [0, 1], [2, 2]]],
  ['check: a broken requires', says('fn g(x: int, hi: int) int\n requires x <= hi // "fine"\n{ return x }', 'g(x, 2)'), [[5, 'g was called wrongly on line 4: it requires x <= hi (line 2), with x = 5, hi = 2']]],
  ['blame: a call in a call, on its own line', says('fn g(x: int) int requires x < 3 { return x + 1 }', 'g(\n g(\n x))'), [[1, 'fine'], [2, 'g was called wrongly on line 2: it requires x < 3 (line 1), with x = 3'], [5, 'g was called wrongly on line 3: it requires x < 3 (line 1), with x = 5']]],
  ['blame: a clause that calls, and the call after it', says('fn ok(x: int) bool requires x < 9 { return x < 4 }\nfn g(x: int) requires ok(x) requires ok(x + 5) { }', 'g(x)'), [[5, 'g was called wrongly on line 3: it requires ok(x) (line 2), with x = 5'], [3, 'g was called wrongly on line 3: it requires ok(x + 5) (line 2), with x = 3']]],
  ['blame: another file', '//// file: main.emit\nimport lib\nexport fn f(x: int) str { try {\n lib.g(x) } catch (e) { return e.message }\n return "fine" }\n//// file: lib.emit\npublic fn g(x: int) int\n requires x < 2 { return x }', [[5, 'g was called wrongly in main.emit, line 3: it requires x < 2 (lib.emit, line 2), with x = 5'], [1, 'fine']]],
  ['blame: js after a good call has no line', says('fn g(x: int) int requires x < 2 { return x }', 'g(1)\n [1, 2].map(fnRef(g))'), [[5, 'g was called wrongly: it requires x < 2 (line 1), with x = 2']]],
  ['check: a broken ensures, with the values on entry', says('fn g(x: int, lo: int) int\n ensures result >= lo &&\n   result < 6\n{ x = x + 1\n lo = 77\n return x }', 'g(x, 1)'), [[5, 'g broke its promise: result >= lo && result < 6 (line 2), with result = 6, x = 5, lo = 1'], [4, 'fine']]],
  ['check: early returns', says('fn g(x: int) int ensures result > 0 { if (x > 3) { return 0 - x }\n return 1 }', 'g(x)'), [[5, 'g broke its promise: result > 0 (line 1), with result = -5, x = 5'], [1, 'fine']]],
  ['check: a function without a result, at its end and at return', says('mut m = 0\nfn g(x: int) ensures m > x { m = x\n if (x == 5) { return }\n m = m + x }', 'g(x)'), [[5, 'g broke its promise: m > x (line 2), with x = 5'], [0, 'g broke its promise: m > x (line 2), with x = 0'], [7, 'fine']]],
  ['check: its own try does not catch its promise, finally runs first', says('mut m = 0\nfn g(x: int) int ensures m == 8 ensures result < 3 { try { return x } catch (e) { return 1 } finally { m = 8 } }', 'g(x)'), [[5, 'g broke its promise: result < 3 (line 2), with result = 5, x = 5'], [1, 'fine']]],
  ['check: names of the body stay out of it', 'let limit = 9\nexport fn f(x: int) int ensures result == x && x < limit { let limit = 2\n let result = x\n if (x > 1) { let x = 1\n return result }\n return x }', [[5, 5]]],
  ['check: the value is worked out once', 'mut m = 0\nfn tick() int { m = m + 1\n return m }\nexport fn f(x: int) int ensures result > 0 ensures result < 9 { return tick() }', [[5, 1], [5, 2]]],
  ['check: str, num, bool', says('fn g(s: str, n: num) bool ensures result { return s == "a" }', 'g("b", 1.5)'), [[5, 'g broke its promise: result (line 1), with result = false, s = "b", n = 1.5']]],
  ['check: js and lists', says('fn a(o: js) js ensures result == o { return o }\nfn g(l: numarr) numarr ensures result.length == 2 { return l }', 'g([1.5])'), [[5, 'g broke its promise: result.length == 2 (line 2), with result = [1.5], l = [1.5]']]],
  ['check: a region parameter', says('region q: int[9]\nfn g(r: region int, i: int) int ensures r[i] == result { r[i] = 4\n i = i + 1\n return 3 }', 'g(q, x)'), [[5, 'g broke its promise: r[i] == result (line 2), with result = 3, i = 5']]],
  ['check: a callback from js, a throw of its own', 'fn g(x: int) int requires x < 2 { return x }\nfn h(x: int) int ensures result > 9 { throw "mine" }\nexport fn f(x: int) str { try { if (x == 1) { h(1) }\n [1, 2].map(fnRef(g)) } catch (e) { return e.message }\n return "fine" }', [[1, 'mine'], [5, 'g was called wrongly: it requires x < 2 (line 1), with x = 2']]],
  ['check err: ?? in a clause', 'export fn f(x: int) requires x ?? 0 == 5 { }', /What requires says must be a bool, but this is an int/],
  ['check: another file is named', '//// file: main.emit\nimport lib\nexport fn f(x: int) str { try { lib.g(x) } catch (e) { return e.message }\n return "fine" }\n//// file: lib.emit\npublic fn g(x: int) int\n ensures result > x { return x }', [[5, 'g broke its promise: result > x (lib.emit, line 2), with result = 5, x = 5']]],
  ['check: a function that calls itself', 'export fn f(n: int) int requires n >= 0 ensures result >= n { if (n < 2) { return 1 }\n return n * f(n - 1) }', [[5, 120]]],
  ['check err: a try at the end that falls through', 'export fn f(x: int) int ensures result > 0 { try { print(1) } catch (e) { return 2 } }', /can reach its end without a return/],
  // promises on imported js (the functions are defined below, before the tests)
  ['js: kept', 'import fn jsR(n: int) int from "js" requires n > 0 ensures result >= 1 && result <= N\nfn k() int { return 3 }\nexport fn f(x: int) int { return jsR(x) + k() }', [[5n, 8n]]],
  ['js: on lines of their own', says('import fn jsR(n: int) int from "js"\n requires n > 6\n ensures result >= 1', 'JSR(x)'), [[7, 'fine'], [5, 'jsR was called wrongly on line 4: it requires n > 6 (line 2), with n = 5']]],
  ['js: broken by js', says('import fn jsNeg(n: int) int from "js" ensures result >= 1 || n == 2', 'jsNeg(x)'), [[2, 'fine'], [5, 'jsNeg broke its promise: result >= 1 || n == 2 (line 1), with result = -5, n = 5']]],
  ['js: returns nothing', says('import fn jsV(s: str) from "js" requires s != ""', 'jsV("a")\n jsV("")'), [[1, 'jsV was called wrongly on line 3: it requires s != "" (line 1), with s = ""']]],
  ['js: str, num, bool', 'import fn jsS(s: str) str from "js" ensures result.length > 0\nimport fn jsBig() num from "js" ensures result > 2.0\nimport fn jsYes() bool from "js" ensures result\nexport fn f(x: int) str { return jsS("a") + jsBig() + jsYes() }', [[1n, 'aa2.5true']]],
  ['js: in another file', '//// file: main.emit\nimport lib\nexport fn f(x: int) str { try { return "" + lib.two(x) } catch (e) { return e.message } }\n//// file: lib.emit\nimport fn jsR(n: int) int from "js" requires n > 0\n  ensures result == n\npublic fn two(x: int) int { return jsR(x) * 2 }', [[5, '10'], [0, 'jsR was called wrongly in lib.emit, line 3: it requires n > 0 (lib.emit, line 1), with n = 0']]],
  ['inv: kept, and broken', says('fn g(x: int) int { let s = 0\n for (let i = 0; i < x; i++)\n  invariant i <= 5\n  INVARIANT s >= 0\n { s = s + i }\n return s }', 'g(x)'), [[5, 'fine'], [9, 'g broke an invariant: i <= 5 (line 3), with i = 6']]],
  ['inv: break and continue', 'export fn f(x: int) int { let i = 0\n let s = 0\n while (i < x) invariant i <= 7 { i++\n if (i == 2) { continue }\n if (i == 5) { break }\n s = s + i }\n return s * 10 + i }', [[1n, 11n], [3n, 43n], [99n, 85n]]],
  ['inv: for of', says('fn g(x: int) { let s = 0\n for (let v of [1, 2, x]) invariant s < 9 { s = s + v } }', 'g(x)'), [[5, 'fine'], [6, 'g broke an invariant: s < 9 (line 2), with s = 9']]],
  ['inv: an ordinary name', 'export fn f(x: int) int { let invariant = 2\n f2()\n invariant = 4\n f2()\n invariant++\n return invariant }\nfn f2() { }', [[1n, 5n]]],
  ['inv err: not a loop', 'export fn f(x: int) int { if (x > 1) invariant x > 0 { }\n return 1 }', /^1:38: invariant belongs to a loop/],
  ['inv err: it changes something', 'export fn f(x: int) int { while (x > 0) invariant x = 3 { x = x - 1 }\n return 1 }', /A clause only looks: invariant can't change a variable/],
  ['inv err: an int', 'export fn f(x: int) int { while (x > 0) invariant x { x = x - 1 }\n return 1 }', /^1:51: What invariant says must be a bool, but this is an int/],
  ['js plain: int', 'import fn jsR(n: int) int from "js"\nexport fn f(x: int) str { let r = jsR(x)\n let q: int = jsR(x)\n return "" + r + (r <= 5) + (q + 1) + jsR(x) }', [[5, '5true65']]],
  ['js plain: an int that is an object', 'import fn jsO() int from "js"\nimport fn jsW(o: int) int from "js"\nexport fn f(x: int) str { let p: int = jsO()\n p.w = x\n return "" + p.w + jsW(p) + (jsW(jsO()) + 1) }', [[5, '554']]],
  ['js plain: num, bool, str', 'import fn jsBig() num from "js"\nimport fn jsYes() bool from "js"\nimport fn jsS(s: str) str from "js"\nexport fn f(x: int) str { if (!jsYes()) { return "no" }\n return "" + (jsBig() + 1) + jsS("a").length }', [[5, '3.52']]],
  ['js plain: a str that can be null', 'import fn jsS(s: str) str? from "js"\nimport fn jsN() str? from "js"\nexport fn f(x: int) str { return (jsS("a") ?? "none") + (jsN() ?? "none") }', [[5, 'aanone']]],
  ['js err: a promise on a builtin', 'import fn sqrt(x: num) num from "std" ensures result >= 0.0\nexport fn f(x: int) num { return sqrt(9.0) }', /A promise on an import works for from "js"/],
  ['cond err: an int', 'export fn f(n: int) int {\n if (n) { return 1 }\n return 0 }', /^2:6: A condition must be a bool, but this is an int — write n != 0$/],
  ['cond err: a num, in while', 'export fn f(n: int) { let a = 0.5\n while (a) { a = 0.0 } }', /^2:9: A condition must be a bool, but this is a num — write a != 0\.0$/],
  ['cond err: a str', 'export fn f(n: int) { let s = "x"\n if (s) { print(1) } }', /this is a str — write s != ""/],
  ['cond err: a str?', 'export fn f(n: int) { let s: str? = "x"\n if (s) { print(1) } }', /this is a str\? — write s != null/],
  ['cond err: an array', 'export fn f(n: int) { let s = [1]\n if (s) { print(1) } }', /this is an arr — write s\.length > 0/],
  ['cond err: a call, in for', 'export fn f(n: int) { for (; strLen("ab"); n++) { } }', /this is an int — write strLen\(…\) != 0/],
  ['cond err: && and ||', 'export fn f(n: int) bool { return n > 1 && (true || n) }', /\|\| needs a bool on both sides, but this is an int — write n != 0/],
  ['cond err: a call that returns nothing', 'fn g() { }\nexport fn f(n: int) { if (g()) { } }', /A condition must be a bool, but this call returns nothing/],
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
  await page.evaluate(() => { Object.assign(window, { jsR: n => n, jsNeg: n => -n, jsV: s => {}, jsS: s => s + s, jsBig: () => 2.5, jsO: () => ({ w: 3 }), jsW: o => o.w, jsN: () => null, jsYes: () => true }); });
  for (const [label, src, want] of TESTS) {
    if (FILTER && label.indexOf(FILTER) < 0) continue;
    const got = await page.evaluate(async ({ src, calls }) => {
      let r;
      try { r = compile(src, 'wasm32'); } catch (e) { return { errors: [e.message] }; }
      if (r.errors.length) return { errors: r.errors };
      if (!calls) return { errors: [], warnings: r.warnings || [] };
      try {
        const i = await WebAssembly.instantiate(await WebAssembly.compile(r.wasm), buildImportObject(r.imports, []));
        _wasmMem = i.exports.memory; window._wi = i;
        return { errors: [], out: calls.map(c => { const v = i.exports.f(BigInt(c)); return v === undefined ? 'none' : typeof v === 'number' && r.functions.find(n => n.name === 'f').node.returnType === 'str' ? _readStr(v) : String(v); }) };
      } catch (e) { return { errors: [], broken: e.message }; }
    }, { src, calls: Array.isArray(want) ? want.map(w => w[0]) : want.warn !== undefined ? null : [] });
    let ok;
    if (Array.isArray(want)) ok = !got.errors.length && !got.broken && want.every((w, i) => got.out[i] === (w[1] === undefined ? 'none' : String(w[1])));
    else if (want.warn !== undefined) ok = !got.errors.length && (want.warn ? got.warnings.length === 1 && want.warn.test(got.warnings[0]) : !got.warnings.length);
    else if (typeof want === 'number') ok = got.errors.length === want;
    else ok = got.errors.length > 0 && want.test(got.errors[0]);
    if (ok) { passed++; console.log('PASS  ' + label); }
    else { failed++; console.log('FAIL  ' + label + '\n      ' + JSON.stringify(got).slice(0, 600)); }
  }
  // RUN: made-up arguments that requires turns down are skipped; a wrong call further in is a mistake
  const RUN = [
    ['run: made-up arguments are skipped', 'export fn f(x: int) int requires x > 4 { return x }', [/– f\(1\) skipped: it requires x > 4$/m, /✓ f\(5\) = 5/]],
    ['run: a broken promise is an error', 'export fn f(x: int, y: num) int ensures result < 9 { return x }', [/✓ f\(2,1\) = 2/, /✗ f → f broke its promise: result < 9 \(line 1\), with result = 10, x = 10, y = 5/]],
    ['run: a wrong call further in is an error', 'export fn f(n: int) int requires n >= 0 { if (n == 5) { return f(0 - n) }\n return n }', [/✓ f\(1\) = 1/, /✗ f → f was called wrongly on line 1: it requires n >= 0 \(line 1\), with n = -5/]],
  ];
  for (const [label, src, want] of RUN) {
    if (FILTER && label.indexOf(FILTER) < 0) continue;
    const out = await page.evaluate(async s => { _projLoad(s); await compileAndRun(); return document.getElementById('tab-output').innerText; }, src);
    if (want.every(w => w.test(out))) { passed++; console.log('PASS  ' + label); }
    else { failed++; console.log('FAIL  ' + label + '\n      ' + out.slice(0, 600)); }
  }
  // exports: the checks stay in, until the menu turns them off; then the bytes are those of a program without the words
  const bytes = async (src, fmt, flip) => page.evaluate(async ({ src, fmt, flip }) => {
    const d0 = _download; let got;
    _download = (n, data) => { got = data; };
    try {
      _projLoad(src);
      if (flip) { const s = document.getElementById('exportSel'); s.value = 'checks'; s.dispatchEvent(new Event('change')); }
      await doExport(fmt);
      return { data: typeof got === 'string' ? got : Array.from(got).join(), status: document.getElementById('sTxt').textContent, menu: document.querySelector('#exportSel option[value=checks]').textContent, sel: document.getElementById('exportSel').value };
    } finally { _download = d0; }
  }, { src, fmt, flip });
  const P = 'fn g(x: int) int requires x < 3 ensures result < 2 { return x }\nexport fn run() { print(g(1))\n print(g(7)) }';
  const bare = P.replace(/requires.*?\{/, '{');
  const opened = async (html, label) => {
    const fs = require('fs'), os = require('os'), file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ens-')), label + '.html');
    fs.writeFileSync(file, html);
    const p = await browser.newPage();
    await p.goto('file://' + file); await p.waitForTimeout(400);
    const t = await p.evaluate(() => document.body.innerText);
    await p.close(); fs.rmSync(path.dirname(file), { recursive: true });
    return t;
  };
  if (!FILTER || 'export'.includes(FILTER)) {
    const on = await bytes(P, 'html'), onWasm = await bytes(P, 'wasm'), off = await bytes(P, 'wasm', true), offHtml = await bytes(P, 'html'), plain = await bytes(bare, 'wasm'), back = await bytes(P, 'wasm', true);
    const pageOn = await opened(on.data, 'on'), pageOff = await opened(offHtml.data, 'off');
    const both = [
      ['export: the checks stay in, and the page says so', /with its 2 promise checks$/.test(on.status) && /g was called wrongly on line 3: it requires x < 3/.test(pageOn), on.status + ' | ' + pageOn.slice(0, 300)],
      ['export: turned off in the menu', /: off$/.test(off.menu) && off.sel === '' && /without its 2 promise checks$/.test(offHtml.status) && /7/.test(pageOff) && !/wrongly/.test(pageOff), offHtml.status + ' | ' + pageOff.slice(0, 300)],
      ['export: without them the bytes are those of the plain program', off.data === plain.data && off.data !== onWasm.data, off.data.length + ' ' + plain.data.length],
      ['export: a program without promises says nothing about them', plain.status === 'Exported program.wasm', plain.status],
      ['export: turned on again', /: on$/.test(back.menu) && back.data === onWasm.data, back.menu],
    ];
    for (const [label, ok, info] of both) {
      if (ok) { passed++; console.log('PASS  ' + label); }
      else { failed++; console.log('FAIL  ' + label + '\n      ' + info); }
    }
  }
  // the tester: what it finds, what it says it did not do; never the word proved
  const TESTED = [
    ['abs', 'fn g(x: int) int ensures result >= 0 { if (x < 0) { return 0 - x }\n return x }', /^✗ g\(-9223372036854775808\) — g broke its promise: result >= 0/],
    ['a failure is made small', 'fn g(x: int, y: int) int ensures result < 1000 { return x }', /^✗ g\(1000, 0\) — /],
    ['numbers of the program', 'fn g(x: int) int ensures result != 7 { if (x == 123456) { return 7 }\n return 1 }', /^✗ g\(123456\) — /],
    ['texts of the program', 'fn g(s: str, b: bool) str ensures result != "hi bob" { if (s == "bob" && b) { return "hi " + s }\n return "" }', /^✗ g\("bob", true\) — /],
    ['a num, finite first', 'fn g(a: num) num ensures result < 50.0 { return a }', /^✗ g\(5\d(\.\d+)?\) — /],
    ['nan last', 'fn g(a: num) num ensures result >= 0.0 { return a * a }', /^✗ g\(NaN\) — /],
    ['promises that hold', 'fn g(x: int, lo: int, hi: int) int requires lo <= hi ensures result >= lo && result <= hi { if (x < lo) { return lo }\n if (x > hi) { return hi }\n return x }', /^✓ g — kept its promises with 1000 inputs$/],
    ['stops', 'fn g(a: int) int ensures result <= 10 { let q: int = 10 / a\n return q }', /^✓ g — kept its promises with \d+ inputs; 1 stopped, like g\(0\): divide by zero$/],
    ['a loop that never ends', 'fn g(x: int) int ensures result > 0 { while (x > 50) { }\n return 1 }', /stopped, like g\(100\): it runs on and on$/],
    ['a wrong call further in', 'fn h(x: int) int requires x != 9 { return x }\nfn g(x: int) requires x > 2 { h(x) }', /^✗ g\(9\) — h was called wrongly on line 2/],
    ['nothing meets requires', 'fn g(x: int) requires x > 5 && x < 5 { }', /^– g — not tested: none of \d+ inputs met what it requires$/],
    ['confirm is not done', 'fn g(x: int) ensures true { let c = confirm("x") }', /^– g — not tested: it uses confirm\(\), which would really happen$/],
    ['setTimeout is not done', 'fn k() { }\nfn g(x: int) ensures true { setTimeout(fnRef(k), 1) }', /^– g — not tested: it uses setTimeout\(\), which would really happen$/],
    ['drawing is not done', 'fn g(x: int) requires x > 5 { circle(x, 1, 1) }', /^– g — not tested: it uses circle\(\), which would really happen$/],
    ['the page is not touched', 'fn g(x: int) int ensures result == x { if (x > 50) { document.title = "x" }\n print(x)\n return x }', /^✓ g — kept its promises with \d+ inputs; \d+ got as far as document and ended there$/],
    ['js that changes nothing runs', 'fn g(x: int) int ensures result >= 0 { return Math.abs(x % 100) }', /^✓ g — kept/],
    ['each call starts afresh', 'mut m = 0\nfn g(x: int) int ensures result == 1 { m = m + 1\n return m }', /^✓ g — kept/],
    ['a list', 'fn g(l: arr) int ensures result >= 0 { let t = 0\n for (let x of l) { t = t + x }\n return t }', /^✗ g\(\[-1\]\) — g broke its promise: result >= 0 \(line 1\), with result = -1, l = \[-1\]$/],
    ['a list of strings is made short', 'fn g(l: strarr) str ensures result != "b" { if (l.length > 2) { return l[2] }\n return "" }', /^✗ g\(\["", "", "b"\]\) — .*l = \["","","b"\]$/],
    ['a list of nums', 'fn g(l: numarr) num requires l.length > 0 ensures result < 50.0 { return l[0] }', /^✗ g\(\[5\d(\.\d+)?\]\) — /],
    ['a js value', 'fn g(o: js) bool ensures result { return o.x != 1 }', /^✗ g\({"x":1}\) — .*o = {"x":1}$/],
    ['a list changed by the function is fresh each time', 'fn g(l: arr) arr requires l.length < 3 ensures result.length < 4 { l.push(1)\n return l }', /^✓ g — kept/],
    ['null for a str?', 'fn g(s: str?) str ensures result != "none" { return s ?? "none" }', /^✗ g\(null\) — .*s = null$/],
    ['await', 'fn g(x: int) int ensures result > 0 { await sleep(5000)\n return x }', /^✗ g\(0\) — /],
    ['await, promises that hold', 'fn g(x: int) int ensures result == x { await sleep(5000)\n return x }', /^✓ g — kept its promises with 1000 inputs$/],
    ['a region', 'fn g(r: region int) ensures r[0] == 0 { }', /^✗ g\(\[1\]\) — g broke its promise: r\[0\] == 0/],
    ['a region of u8 keeps to its values', 'fn g(r: region u8) int ensures result < 200 { return r[0] }', /^✗ g\(\[200\]\) — /],
    ['a region of i8', 'fn g(r: region i8) int ensures result > -100 { return r[0] }', /^✗ g\(\[-1\d\d\]\) — /],
    ['a region of num', 'fn g(r: region num) num ensures result < 50.0 { return r[r.length - 1] }', /^✗ g\(\[5\d(\.\d+)?\]\) — /],
    ['a region of structs', 'struct Foe { x: int, hp: u8, on: bool }\nfn g(r: region Foe) int ensures result != 7 { for (let i = 0; i < r.length; i++) { if (r[i].on && r[i].hp == 200) { return 7 } }\n return 0 }', /^✗ g\(\[\{x: 0, hp: 200, on: true\}\]\) — /],
    ['the length of a region', 'fn g(r: region int) int ensures result < 5 { return r.length }', /^✗ g\(\[0, 0, 0, 0, 0\]\) — /],
    ['outside a region', 'fn g(r: region int, i: int) int requires i >= 0 && i <= r.length ensures true { return r[i] }', /^✓ g — kept its promises with \d+ inputs; \d+ stopped, like g\(\[.*\], \d\): /],
    ['two regions', 'region keep: int[4]\nfn g(a: region int, b: region int) requires a.length == b.length ensures a[0] == b[0] { for (let i = 0; i < a.length; i++) { a[i] = b[i] } }', /^✓ g — kept/],
    ['a region of another file', '//// file: main.emit\nimport lib\nregion fs: lib.P[3]\nexport fn run() { lib.g(fs) }\n//// file: lib.emit\npublic struct P { x: f32, y: f32 }\npublic fn g(r: region P) ensures r[0].x == 0.0 { }', /^✗ (lib\.)?g\(\[\{x: 1, y: 0\}\]\) — /],
    ['other files', '//// file: main.emit\nimport lib\nexport fn run() { lib.g(1) }\n//// file: lib.emit\npublic fn g(x: int) int ensures result > 0 { return x }', /^✗ (lib\.)?g\(0\) — g broke its promise: result > 0 \(lib\.emit, line 1\)/],
  ];
  for (const [label, src, want] of TESTED) {
    if (FILTER && ('tested: ' + label).indexOf(FILTER) < 0) continue;
    const go = () => page.evaluate(async s => { const t = _promiseTest(s), o = []; try { for (const f of t.fns) { const x = await t.one(f); o.push(x.mark + ' ' + x.text); } return o.join('\n'); } finally { t.done(); } }, src);
    const out = await go(), again = await go();
    if (want.test(out.split(label === 'a wrong call further in' ? /^.*\n(?=✗)/ : '\0').pop()) && out === again && !/prove/i.test(out)) { passed++; console.log('PASS  tested: ' + label); }
    else { failed++; console.log('FAIL  tested: ' + label + '\n      ' + out + (out === again ? '' : '\n      then ' + again)); }
  }
  if (!FILTER || 'tested: Run in the middle of it'.includes(FILTER)) {
    const out = await page.evaluate(async () => {
      _projLoad('fn g(x: int) int ensures result == x { for (let i = 0; i < 2000; i++) { x = x + 0 }\n await sleep(1)\n return x }\nexport fn run() { print(4) }');
      await compileAndRun();
      const test = _testRun();
      await new Promise(r => setTimeout(r, 30));
      const was = !!_tpNow;
      await compileAndRun(); await test;
      const a = document.getElementById('tab-output').innerText, n = document.querySelectorAll('#tab-output').length;
      const t2 = _testRun(); await new Promise(r => setTimeout(r, 30)); stopProgram(); await t2;
      return { was, a, n, n2: document.querySelectorAll('#tab-output').length, now: _tpNow, b: document.getElementById('tab-output').innerText };
    });
    const ok = out.was && /✓ run\(\) = /.test(out.a) && !/Promises, tested/.test(out.a) && out.n === 1 && out.n2 === 1 && out.now === null && /Ended before all were tested/.test(out.b);
    if (ok) { passed++; console.log('PASS  tested: Run in the middle of it'); } else { failed++; console.log('FAIL  tested: Run in the middle of it\n      ' + JSON.stringify(out)); }
  }
  if (!FILTER || 'tested: in the page'.includes(FILTER)) {
    const out = await page.evaluate(async () => {
      const title = document.title;
      _projLoad('fn g(x: int) int ensures result > 0 { return x }\nexport fn run() { print(g(4)) }');
      await compileAndRun();
      const link = [...document.querySelectorAll('#tab-output .run-fn')].find(x => x.textContent === 'Test the promises');
      link.click(); await new Promise(r => setTimeout(r, 800));
      const t = document.getElementById('tab-output').innerText, n = document.querySelectorAll('#tab-output').length;
      _projLoad('export fn run() { print(4) }'); await compileAndRun();
      return { t, n, same: title === document.title, plain: document.getElementById('tab-output').innerText };
    });
    const ok = /✗ g\(0\) — g broke its promise/.test(out.t) && /Tested, not proved/.test(out.t) && out.n === 1 && out.same && !/promise/i.test(out.plain);
    if (ok) { passed++; console.log('PASS  tested: in the page'); } else { failed++; console.log('FAIL  tested: in the page\n      ' + JSON.stringify(out)); }
  }
  await browser.close();
  console.log('\n' + passed + '/' + (passed + failed) + ' ensures tests passed');
  process.exit(failed ? 1 : 0);
})();

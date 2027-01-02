// The newer words of the language: const, a ? b : c, enum, switch, `text ${x}`. What they do, and the one clear line a mistake gives.
//   node tests/run-words.js [file.html] [part of a test's name]
const { chromium } = require('playwright'), path = require('path');
const FILE = path.resolve(process.argv[2] || path.join(__dirname, '../emit-ide-1_32.html')), ONLY = process.argv[3] || '';
const f = (body, type = 'int') => `export fn f() ${type} { ${body} }`;
// [name, program, what f() gives, or a pattern for the error]
const V = [[1], [0], [-3]]; // calls of f(x)
const g = (body, type = 'int', top = '') => top + `\nexport fn f(x: int) ${type} { ${body} }`;
const E = 'enum Color { Red, Green, Blue }\n';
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
  ['enum: from 0', E + f('return Color.Red * 100 + Color.Green * 10 + Color.Blue'), '12'],
  ['enum: its own numbers', 'enum K { A = 5, B, C = -2, D, E = 1 << 4 }\n' + f('return K.A * 10000 + K.B * 1000 + K.C * 100 + K.D * 10 + K.E'), '55806'],
  ['enum: on lines, a comma at the end', 'enum K {\n  A\n  B = 3 // three\n  C,\n  D,\n}\n' + f('return K.C * 10 + K.D'), '45'],
  ['enum: as a type', E + 'fn g(c: Color) Color { let d: Color = c\n return d == Color.Blue ? Color.Red : Color.Blue }\n' + f('return g(Color.Blue) * 10 + g(Color.Red)'), '2'],
  ['enum: a variable with its name in small letters', E + 'mut color = Color.Green\n' + f('color = Color.Blue\n return color == Color.Blue ? color + Color.Green : 0'), '3'],
  ['enum: a local and a parameter with its name', E + 'fn g(color: Color) int { let x: Color = color\n return x == Color.Green ? 1 : 0 }\n' + f('let color = Color.Green\n let c2: Color = color\n return g(color) + g(Color.Blue) + Color.Blue'), '3'],
  ['enum: any case', 'ENUM Color { Red, Green }\n' + f('return COLOR.GREEN * 10 + color.green'), '11'],
  ['enum: a field with the name of a value', E + 'struct P { red: int, color: Color }\nregion r: P[2]\nregion cs: Color[3]\n' + f('r[1].color = Color.Blue\n cs[2] = Color.Green\n return r[1].color * 10 + cs[2] + Color.Red'), '21'],
  ['enum: a region of it, passed on', E + 'region cs: Color[3]\nfn g(r: region Color) int { return r[1] }\n' + f('cs[1] = Color.Blue\n return g(cs)'), '2'],
  ['enum: at the top and in an index', E + 'let first = Color.Green\nregion a: int[3]\n' + f('a[Color.Blue] = 7\n return a[2] * 10 + first'), '71'],
  ['enum: handed to js, 0 is not null', E + f('let o = {c: Color.Red}\n return o.c == null ? 1 : 2'), '2'],
  ['enum: words of the language as names', 'enum K { If, Int, New, Enum }\n' + f('return K.New * 10 + K.Enum + K.Int'), '24'],
  ['enum: a local hides it', E + 'fn g() int { let Color = {Red: 7}\n return Color.Red }\n' + f('return g()'), '7'],
  ['enum: the size of a region', E + 'struct P { k: int[Color.Green + 1] }\nregion r: int[Color.Blue * 2]\nregion q: P[2]\n' + f('q[1].k[1] = 3\n return r.length * 10 + q[1].k[1]'), '43'],
  ['enum: in an import fn', E + 'import fn j(c: Color) Color from "js"\nimport fn k() -> Color from "js"\n' + f('j(Color.Red)\n return Color.Blue'), '2'],
  ['enum: in promises', E + 'fn g(c: Color) int requires c >= Color.Red && c <= Color.Blue ensures result != Color.Red { return c + 1 }\n' + f('return g(Color.Blue)'), '3'],
  ['enum: enum is still a name', 'fn enum(enum: int) int { return enum }\n' + f('let o = {enum: 4}\n mut enum = 1\n enum = enum + o.enum\n return enum'), '5'],
  ['enum: js that it was before', 'mut Color = {Red: 3}\n' + f('return Color.Red'), '3'],
  ['enum: an unknown name', E + f('return Color.Gren'), /^2:\d+: Color has no "Gren" — did you mean "Green"\?/],
  ['enum: a name far off', E + f('return Color.Zzzzzzz'), /Color has no "Zzzzzzz" — it has Red, Green, Blue/],
  ['enum: alone', E + f('let c = Color\n return 1'), /^2:\d+: "Color" is an enum — use one of its names: Color\.Red/],
  ['enum: called', E + f('return Color(1)'), /"Color" is an enum/],
  ['enum: a value called', E + f('return Color.Red()'), /Color\.Red is a number, not a function/],
  ['enum: set', E + f('Color.Red = 5\n return 1'), /Color\.Red is a fixed number/],
  ['enum: ++', E + f('Color.Red++\n return 1'), /Color\.Red is a fixed number/],
  ['enum: a name twice', 'enum C { Red, Blue, red }\n' + f('return 1'), /^1:21: enum C has the name Red twice \(Red and red: case does not count\)/],
  ['enum: declared twice', E + E + f('return 1'), /"Color" is already declared at line 1/],
  ['enum: and a function with its name', E + 'fn Color() { }\n' + f('return 1'), /already declared/],
  ['enum: empty', 'enum C { }\n' + f('return 1'), /enum C is empty/],
  ['enum: not a whole number', 'enum C { A = 1.5 }\n' + f('return 1'), /^1:10: C\.A needs a whole number that is written out/],
  ['enum: a number from a variable', 'let n = 4\nenum C { A = n }\n' + f('return 1'), /C\.A needs a whole number/],
  ['enum: no comma', 'enum C { A B }\n' + f('return 1'), /^1:12: Expected a comma before B/],
  ['enum: not closed', 'enum C { A,\n B\n', /is not closed/],
  ['enum: in a function', f('enum C { A }\n return 1'), /top level of a file/],
  ['enum: text for it', E + 'fn g(c: Color) int { return c }\n' + f('return g("red")'), /parameter c is int, but this is str/],
  ['switch: ints', g('switch (x) { case 1: return 10 case 0: return 20 default: return 30 }'), '10 20 30', V],
  ['switch: on lines, as in js', g('mut r = 0\n switch (x) {\n  case 1:\n    r = 10;\n    break;\n  case 0: {\n    r = 20;\n    break;\n  }\n  default:\n    r = 30;\n }\n return r'), '10 20 30', V],
  ['switch: does not run on', g('mut r = 0\n switch (x) { case 1: r += 1\n case 0: r += 10\n case -3: r += 100 }\n return r'), '1 10 100', V],
  ['switch: several in one case', g('switch (x) { case 1, -3: return 1\n default: return 2 }'), '1 2 1', V],
  ['switch: cases that share', g('switch (x) { case 1: case -3: return 1\n case 0: return 2 }\n return 3'), '1 2 1', V],
  ['switch: none fits', g('switch (x) { case 7: return 1 }\n return 2'), '2 2 2', V],
  ['switch: default first and in the middle', g('mut r = 0\n switch (x) { default: r = 3\n case 1: r = 1 }\n switch (x) { case 0: r += 10\n default: r += 20\n case 1: r += 30 }\n return r'), '31 13 23', V],
  ['switch: a case beside default', g('switch (x) { case 1: return 1\n case 0: default: return 2 }'), '1 2 2', V],
  ['switch: text', g('let s = x > 0 ? "up" : x < 0 ? "down" : ""\n switch (s) { case "up": return 1\n case "": return 2\n case "down": return 3 }\n return 4'), '1 2 3', V],
  ['switch: bool', g('switch (x > 0) { case true: return 1\n case false: return 2\n default: return 3 }'), '1 2 2', V],
  ['switch: num', g('switch (x / 2) { case 0.5: return 1\n case 0: return 2\n default: return 3 }'), '1 2 3', V],
  ['switch: a js value', g('let o = {n: x, s: "a"}\n mut r = 0\n switch (o.n) { case 1: r = 1\n case 0: r = 2 }\n switch (o.s) { case "b": r += 10\n case "a": r += 20 }\n return r'), '21 22 20', V],
  ['switch: an enum', g('let color = x > 0 ? Color.Red : Color.Blue\n switch (color) { case Color.Red: return 1\n case Color.Green: return 2\n case Color.Blue: return 3 }\n return 0', 'int', E), '1 3 3', V],
  ['switch: cases worked out', g('let one = 1\n switch (x) { case one - 1: return 5\n case one: return 6\n default: return 7 }'), '6 5 7', V],
  ['switch: looks at it once', g('n = 0\n switch (a()) { case 7: case 8: case 9, 10: return 50 }\n return n', 'int', 'mut n = 0\nfn a() int { n += 1\n return 1 }'), '1 1 1', V],
  ['switch: break in the middle', g('mut r = 1\n switch (x) { case 1: if (r == 1) { break }\n r = 50\n case 0: r = 2 }\n return r'), '1 2 1', V],
  ['switch: in a loop: break and continue', g('mut r = 0\n for (let i = 0; i < 5; i++) { switch (i) { case 1: continue\n case 3: if (x > 0) { break }\n r += 100 }\n r += 1 }\n return r'), '4 104 104', V],
  ['switch: a loop in it', g('mut r = 0\n switch (x) { case 1: while (true) { r++\n if (r > 4) { break } }\n r += 10 }\n return r'), '15 0 0', V],
  ['switch: in a switch', g('switch (x) { case 1: switch (x + 1) { case 2: return 5 }\n return 6\n default: switch (x) { case 0: return 7 } }\n return 8'), '5 7 8', V],
  ['switch: continue out of two', g('mut r = 0\n for (const i of [1, 2, 3]) { switch (i) { case 2: switch (x) { case 1: continue } }\n r += i }\n return r'), '4 6 6', V],
  ['switch: with try', g('mut r = 0\n for (let i = 0; i < 3; i++) { try { switch (i) { case 1: try { if (x > 0) { break }\n throw "a" } catch (e) { r += 10\n continue } finally { r += 100 }\n case 2: throw "b" }\n r += 1 } catch (e) { r += 1000 } }\n return r'), '1102 1111 1111', V],
  ['switch: a name in each case', g('switch (x) { case 1: let a = 5\n return a\n case 0: let a = 6\n return a }\n return 0'), '5 6 0', V],
  ['switch: return with nothing', g('h(x)\n return n', 'int', 'mut n = 0\nfn h(x: int) { switch (x) { case 1: n = 1\n return\n case 0: return\n default: n = 3 }\n n = 4 }'), '1 1 4', V],
  ['switch: a region and its elements', g('r[1] = x\n switch (r[1]) { case 1: r[0] = 5\n case r[2]: r[0] = 6\n default: r[0] = 7 }\n return r[0]', 'int', 'region r: int[3]'), '5 6 7', V],
  ['switch: a ? b : c in a case', g('switch (x) { case x > 0 ? 1 : 5: return 1\n default: return 2 }'), '1 2 2', V],
  ['switch: any case', g('SWITCH (X) { CASE 1: return 1\n Default: return 2 }'), '1 2 2', V],
  ['switch: empty', g('switch (x) { }\n switch (x) { case 1: }\n return 1'), '1 1 1', V],
  ['switch: in promises', g('return h(x)', 'int', 'fn h(k: int) int ensures result > 0 { switch (k) { case 1: return 4\n default: return 5 } }'), '4 5 5', V],
  ['switch: the words are still names', 'fn switch(case: int) int { return case }\nmut default = 2\n' + f('let o = {case: 1, default: 2, switch: 3}\n default = o.default + 1\n mut case = switch(default)\n case = case + o.case\n return case * 10 + o.switch'), '43'],
  ['switch: names called case beside a switch', g('mut Case = 1\n switch (x) { case 1: Case = 5\n case 0: Case = 6 }\n return Case'), '5 6 1', V],
  ['switch: the same case twice', g('switch (x) { case 1: return 1\n case 2, 1: return 2 }\n return 3'), /^3:10: This switch has two cases for 1 — the other is on line 2/],
  ['switch: the same text twice', g('switch ("a") { case "a": return 1\n case "a": return 2 }\n return 3'), /two cases for "a"/],
  ['switch: two names of one number', g('switch (x) { case K.A: return 1\n case K.B: return 2 }\n return 3', 'int', 'enum K { A, B = 0 }'), /two cases for K\.B \(K\.A and K\.B are the same number\)/],
  ['switch: two defaults', g('switch (x) { default: return 1\n default: return 2 }'), /two defaults — the other is on line 2/],
  ['switch: a case of another type', g('switch (x) { case "a": return 1 }\n return 2'), /^2:\d+: Can't compare an int with a str/],
  ['switch: a case of another type beside default', g('switch (x) { case "a": default: return 1 }'), /^2:\d+: Can't compare an int with a str/],
  ['switch: no return without default', g('switch (x) { case 1: return 1 }'), /nothing is returned when no case of the switch on line 2 fits — add default:/],
  ['switch: no return after a break', g('switch (x) { case 1: if (x > 0) { break }\n return 1\n default: return 2 }'), /nothing is returned after a break out of the switch on line 2/],
  ['switch: continue without a loop', g('switch (x) { case 1: continue }\n return 1'), /continue only works inside a loop/],
  ['switch: no :', g('switch (x) { case 1 return 1 }\n return 2'), /Expected : after the case on line 2/],
  ['switch: something before the first case', g('switch (x) { case: return 1 }\n return 2'), /^2:/],
  ['switch: not closed', g('switch (x) { case 1: return 1\n').slice(0, -2), /not closed|Unexpected/],
  ['text: values in it', g('return `x is ${x}!`', 'str'), 'x is 1! x is 0! x is -3!', V],
  ['text: no values', f('return `a "b" \'c\'`', 'str'), `a "b" 'c'`],
  ['text: empty', f('return `` == "" && `${""}` == `` ? 1 : 2'), '1'],
  ['text: only values', g('return `${x}${x + 1}`', 'str'), '12 01 -3-2', V],
  ['text: every kind of value', f('let o = {a: 1.5, b: null}\n return `${7 / 2} ${true} ${"s"} ${o.a} ${o.b} ${[1, 2]} ${4.0}`', 'str'), '3.5 true s 1.5  1,2 4'],
  ['text: a text that may be null', g('let s = x > 0 ? "a" : null\n return `<${s}>`', 'str'), '<a> <> <>', V],
  ['text: in a text', g('return `a${x > 0 ? `b${x}c` : "`"}d`', 'str'), 'ab1cd a`d a`d', V],
  ['text: braces and quotes in a value', f('return `${{a: {b: 5}}.a.b} ${"}"} ${[1, 2][1]}`', 'str'), '5 } 2'],
  ['text: several lines', f('return `a\n  b${1}\nc`', 'str'), 'a\n  b1\nc'],
  ['text: marks that mean something', f('return `\\`\\${x} $5 $ {} \\n\\t\\\\ //no /*no*/`', 'str'), '`${x} $5 $ {} \n\t\\ //no /*no*/'],
  ['text: a comment in a value', f('return `${1 /* } */ + 2}`', 'str'), '3'],
  ['text: joined, compared, measured', f('let s = `a${1}` + `b`\n return s == "a1b" ? `${s}`.length : 0'), '3'],
  ['text: as an argument', f('return h(`k${2}`)', 'str').replace('export', 'fn h(s: str) str { return s + s }\nexport'), 'k2k2'],
  ['text: in a list, an object and a switch', f('let l = [`a${1}`, "b"]\n let o = {k: `v${2}`}\n switch (`${l[0]}`) { case `a1`: return o.k }\n return ""', 'str'), 'v2'],
  ['text: names in any case', f('let Score = 4\n return `SCORE ${SCORE} ${score > 3 ? `${sCORE}` : ""}`', 'str'), 'SCORE 4 4'],
  ['text: a name after it', f('let A = `{${1}`\n let b = a.LENGTH\n return a', 'str'), '{1'],
  ['text: at the top', 'let T = `a${1 + 1}`\n' + f('return T', 'str'), 'a2'],
  ['text: a line that looks like a block', f('return `\nsprite Hero:\n  x\nthing a: box\n`.length'), '31'],
  ['text: the same, in a text in a text', f('return `${`\n\nmap b:\n`}`.length'), '9'],
  ['text: an enum in it', E + f('return `${Color.Blue}`', 'str'), '2'],
  ['text: on a line of its own after a name', f('let a = 1\n `x`\n return a'), '1'],
  ['text: in a promise', 'fn h(k: int) str ensures result != `x${9}` { return `x${k}` }\n' + f('return h(4)', 'str'), 'x4'],
  ['text: awkward letters', f('return `é${1}😀`', 'str'), 'é1😀'],
  ['text: never ends', f('return `abc', 'str'), /^This text never ends — close it with ` at 1:28$/],
  ['text: a value never ends', f('return `abc${1`', 'str'), /never ends/],
  ['text: an empty value', f('return `abc${}`', 'str'), /^1:\d+: \$\{ \} is empty/],
  ['text: two values in one', f('return `abc${1 2}`', 'str'), /^1:\d+: Expected \} after the value in the text, got "2"/],
  ['text: a call that returns nothing', 'fn h() { }\n' + f('return `${h()}`', 'str'), /^2:\d+: This call returns nothing, so it can't be put in a text/],
  ['text: for an int', f('let n: int = `5`\n return n'), /str/],
];
// several files: [name, {file: text}, what main's f() gives, or a pattern]
const FILES = [
  ['const: public, from another file', { 'main.emit': 'import a\n' + f('return a.X + 1'), 'a.emit': 'public const X = 4' }, '5'],
  ['enum: public, from another file', { 'main.emit': 'import a\nfn g(c: a.Color) int { return c }\n' + f('return g(a.Color.Blue) * 10 + a.next(a.Color.Red)'), 'a.emit': 'public enum Color { Red, Green, Blue }\npublic fn next(c: Color) Color { return c + 1 }' }, '21'],
  ['enum: imported by name', { 'main.emit': 'import a.Color\n' + f('let color: Color = Color.Blue\n return color'), 'a.emit': 'public enum Color { Red, Green, Blue }' }, '2'],
  ['enum: imported under another name', { 'main.emit': 'import a.Color as Hue\n' + f('let h: Hue = Hue.Green\n return hue.green + h'), 'a.emit': 'public enum Color { Red, Green, Blue }' }, '2'],
  ['enum: imported with *', { 'main.emit': 'import a.*\n' + f('mut color: Color = Color.Green\n return color + Color.Blue'), 'a.emit': 'public enum Color { Red, Green, Blue }' }, '3'],
  ['enum: one in each file', { 'main.emit': 'import a\nenum Color { X = 7 }\n' + f('return Color.X * 10 + a.Color.Green'), 'a.emit': 'public enum Color { Red, Green, Blue }' }, '71'],
  ['enum: private to its file', { 'main.emit': 'import a\n' + f('return a.Color.Red'), 'a.emit': 'enum Color { Red, Green, Blue }' }, /"Color" is private to module a — declare it with public \(public enum Color/],
  ['enum: an unknown name in another file', { 'main.emit': 'import a\n' + f('return a.Color.Pink'), 'a.emit': 'public enum Color { Red, Green, Blue }' }, /Color has no "Pink"/],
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
  // warnings
  const WARN = [
    ['switch: forgets one of an enum', g('switch (x) { case Color.Red: return 1\n case Color.Blue: return 2 }\n return 3', 'int', E), /^3:\d+: This switch has no case for Color\.Green — add it, or default:$/],
    ['switch: with default, nothing is forgotten', g('switch (x) { case Color.Red: return 1\n default: return 2 }', 'int', E), /^$/],
    ['switch: plain numbers, nothing is forgotten', g('switch (x) { case 1: return 1 }\n return 2'), /^$/],
  ];
  for (const [n, src, want] of WARN) if (n.includes(ONLY)) report(n, '! ' + await page.evaluate(s => (compile(s).warnings || []).join(), src), want);
  // the bytes of a const are those of a let
  for (const src of ['LET X = 5\nexport fn f(n: int) int { LET y = n * 2\n return X + y }', 'fn g() int { return 2 }\nLET X = g()\nexport fn f() int { mut s = 0\n for (LET x of [1, 2]) { s += x }\n return s + X }'])
    if ('const: bytes'.includes(ONLY)) report('const: bytes', await page.evaluate(s => String(String(compile(s.replace(/LET/g, 'const')).wasm) === String(compile(s.replace(/LET/g, 'let')).wasm)), src), 'true');
  // prove the promises
  const PROVE = [
    ['const: proved about', 'const TOP = 9\nfn g(x: int) int ensures result <= TOP { const y = x\n if (y > TOP) { return TOP }\n return y }\nexport fn f() int { return g(3) }', /✓ g — proved/],
    ['a ? b : c: proved about', 'fn g(x: int) int requires x > -9 ensures result >= 0 { return x > 0 ? x : 0 - x }\nfn b(x: int) int ensures result > 0 { return x > 0 ? x : 0 }\nexport fn f() int { return g(3) + b(1) }', /✓ g — proved[^]*✗ b\(/],
    ['switch: proved about', 'fn g(x: int) int ensures result >= 1 && result <= 3 { mut r = 1\n switch (x) { case 1, 2: r = 2\n if (x == 2) { break }\n r = 3\n default: r = 1 }\n return r }\nfn b(x: int) int ensures result > 0 { switch (x) { case 77: return 0\n default: return 1 } }\nexport fn f() int { return g(3) + b(1) }', /✓ g — proved[^]*✗ b\(77\)/],
  ];
  for (const [n, src, want] of PROVE) if (n.includes(ONLY)) report(n, '! ' + await page.evaluate(async s => { const t = _promiseProve(s), o = []; try { for (const f of t.fns) { const x = await t.one(f); o.push(x.mark + ' ' + x.text) } return o.join('\n') } finally { t.done() } }, src), want);
  // the editor: what it suggests after a word
  const AC = [
    ['enum: suggests its names', E + 'export fn run() { let c = Color.', /^Red,Green,Blue$/],
    ['enum: suggests the rest of a name', E + 'export fn run() { let c = Color.g', /^Green$/],
    ['enum: suggests the enum', E + 'export fn run() {\n let c = Colo', /(^|,)Color(,|$)/],
    ['text: suggests in a value', E + 'export fn run() {\n let c = `a ${Color.', /^Red,Green,Blue$/],
    ['text: suggests nothing in text', E + 'export fn run() {\n let c = `a Color.', /^$/],
    ['enum: suggests the block', 'enu', /(^|,)enum(,|$)/],
  ];
  for (const [n, src, want] of AC) if (n.includes(ONLY)) {
    const got = await page.evaluate(s => { _projLoad(s); ed.value = s; ed.selectionStart = ed.selectionEnd = s.length; checkAC(); return acActive ? acItems.map(x => x.name).join() : '' }, src);
    report(n, '! ' + got, want);
  }
  if ('enum: coloured'.includes(ONLY)) report('enum: coloured', await page.evaluate(() => { const d = document.createElement('div'); ed.value = 'enum C { A }'; ed.dispatchEvent(new Event('input')); return String(/<span class="kw">enum<\/span>/.test(document.body.innerHTML)) }), 'true');
  // colours: each piece of text, and code between
  if ('text: coloured'.includes(ONLY)) report('text: coloured', await page.evaluate(() => { ed.value = 'let a = `x ${f({a: 1}, "}")} y` + 1'; ed.dispatchEvent(new Event('input')); return [...document.querySelectorAll('.str')].map(x => x.textContent).filter(x => /[`}]/.test(x)).join('|') }), '`x ${|"}"|} y`');
  await browser.close();
  console.log(`\n${passed}/${passed + failed} word tests passed`); process.exit(failed ? 1 : 0);
})();

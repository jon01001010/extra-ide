# Emit: how it really works

Written on dec 31 for the work on `requires` / `ensures` (EMIT-TODO.txt), from reading the compiler in
`emit-ide-1_32.html` and running small programs.

- Behaviour marked with a fact name in *italics* was run. The programs and their results are in
  `tests/emit-facts.txt`; `node tests/run-facts.js` runs them all again. If this page and that test disagree, the test is right.
- Things marked **read** were only read in the source, not run.
- The user's guide is the HELP inside the IDE. This page is about what HELP doesn't say.

**Read this before writing any Emit:** sections 1 and 2. **Before changing the compiler:** 6 and 7.
**Before writing the prover:** 2, 3 and 8.

---

## 1. Writing it without mistakes

```
mut count = 0                                  // top level: let, mut, const, enum, fn, import, use, struct, region, blocks
enum Color { Red, Green, Blue = 9 }            // ints: 0, 1, 9. Color.Red, and c: Color
let sizes = [1, 2, 3]

fn clamp(x: int, lo: int, hi: int) int {       // the type comes after ")". "-> int" also works. none = void
  if (x < lo) { return lo }                    // ( ) and { } are always needed
  if (x > hi) { return hi }
  return x
}

export fn f(n: int) int {
  let s = 0                                    // a local let CAN be changed. a top level let can't, and a const never
  for (let i = 0; i < n; i++) { s += clamp(i, 2, 5) }
  while (s > 100) { s -= 10 }
  switch (n) { case 1, 2: s += 1 case 3: s += 2 default: s = 0 }   // a case never runs on into the next
  return s
}
```

| You might write | In Emit |
|---|---|
| `fn f(x) {` | every parameter needs a type: `x: int` |
| `if (a) return 1` | `if (a) { return 1 }` |
| `return` before `}` | `return;` since a bare `return` tries to read an expression |
| `===`, `a %= b`, `fn(x) {…}` as a value | not there. `==`, `a = a % b`, `fnRef(name)` |
| `.5`, `1.` | `0.5`, `1.0` |
| `a < b < c` | `a < b && b < c` |
| `len(s)` | `s.length`, for strings and arrays |
| `for (let row of grid)` for a list of lists | `for (let row: arr of grid)`: a list inside a list reads back as an int until it gets its type |
| `min(1.5, 2.5)`, `abs(-2.7)` | these are for ints and cut the decimals off, giving 1 and 2. use `minNum`, `maxNum`, `absNum` |
| `let r: num = null` | null only fits js, and by assignment int, str and arrays |
| an empty list you push strings to | `let names: strarr = []`. A plain `[]` is an `arr`, and its strings read back as ints |

- `;` is optional and two statements may share a line (*two statements a line*).
- **A line that starts with `(` or `-` continues the line before it.** `let a = 1` then `(a = 5)` reads as the call `1(a = 5)`. End the first line with `;` (*newline call hazard*, *newline minus hazard*). `[` is safe: it only indexes on the same line.
- `{` where a value goes is a js object. At the start of a statement it is a block.
- Names ignore case: `Hero` and `hero` are one name. Names are `a-z A-Z 0-9 _` only.
- `requires`, `ensures`, `result` and `old` are ordinary names (*ident as ensures var*). Only between the result type and the body of a function are `requires` and `ensures` words, and `result` is one inside `ensures`.
- **A typo compiles.** An unknown name becomes the js global `window.name`, and null if there is none (*unknown name without any js*). Assigning to one is an error; write `window.name = 1`. You get an error for a name that the same function declares, but out of reach: after its block, above its `let`, or in its own first value (*name of another scope*). For the js global of that name write `window.name`.
- Precedence, loosest first: `= += -= *= /=`, `??`, `||`, `&&`, `|`, `^`, `&`, `== !=`, `< > <= >=`, `<< >>`, `+ -`, `* / %`, `- ! ~ await`, then calls, `.`, `[ ]`, `++ --`. As in C, `a & 2 == 2` means `a & (2 == 2)`; here it is an error.

## 2. Wrong today

All of these were run, and have `bug` in their fact name. They are listed as work in EMIT-TODO.txt, part 0.

**A module that the browser refuses** ("Compiling function #0 failed…", with no line) is always a bug in the compiler. None is known at the moment. If you find one, add it to `tests/emit-facts.txt`.

**Fixed on this branch:** `floor`, `ceil`, `round` and `sign` of something that has no int is an error that `try` catches. Also, an index that multiplies an uncut row gives a warning. Also, 0 in a js variable is the number 0 (an int 0 stored in one was null, and `toStr(0)` was empty). Only `str?` and js can be null: `js?` is just js, and `int?`, `num?`, `bool?` and `arr?` are errors that say what to use. In a program that keeps js values in an `arr`, an element that is 0 still reaches js as null. Also, these are errors now: two top-level things or two parameters with one name, a type that doesn't exist, `break` or `continue` outside a loop, a comment or string that never ends. Two `let` with one name in one block are still allowed: the second one counts from there on. Also, plain ints given to js in a list stay ints (`[1024]` could arrive as a text of the program), and `print(list)` prints the list, not its id. In a program that also keeps strings in an `arr`, an int equal to the address of one of its strings still arrives as that string: use a `strarr` for strings. Also, a list of strings is a `strarr`: `words[0]` is a str, and strings built while running reach js as strings (they arrived as numbers). `getItem` and `pop(words)` still give an int: use `words[i]` and `words.pop()`. Also, `for (let x of list)` and `for (let k in obj)` work (the body never ran). A js list is copied when the loop starts. Also, a variable can't be used after its block or above its `let`, with or without js. Also, a call that returns nothing can't be used as a value, and `0.5 + (q = a)` works: an assignment has the type of its variable. Also, arrays keep all 64 bits of an int (js still gets a js number, so it sees the rounded one). Also, `-9223372036854775808` can be written, a number too big for an int is an error with its line (as a num it is fine), and constant ints at top level keep all 64 bits; `/ 0` and `% 0` in them are errors. Also, a `str?` can be compared with a str, a `str?` or a js value (null is not ""), and `~x` works on ints. Errors about `!`, `-` and `~` name the right place. Also, a condition, and each side of `&&` and `||`, has to be a bool or js; for the rest the error says what to write (`while (1)` is fine). Also, the number of arguments has to be right, for Emit functions, builtins and declared imports (js functions take any number). Also, `a ?? b` works (section `a ?? b` in the compiler). Also, an inner variable no longer touches the outer one of the same name (`BLOCK SCOPES` in the compiler), and `let t: int` starts at 0 on every turn of a loop. Also, a function where some path has no return is now an error with its line, and functions that return on both sides of an `if`, or inside `while (true)`, now work.

## 3. Numbers

**int** is a signed 64-bit whole number that wraps.

- largest + 1 = smallest. `smallest * -1`, `-smallest` and `abs(smallest)` are all still smallest. `(a + b) / 2` can overflow in the middle (*sum mid overflow*).
- `/` is exact, `-7 / 2 = -3.5`, and in an int place it is cut toward zero, to -3. `%` has the sign of the left side: `-7 % 3 = -1`, `7 % -3 = 1`.
- These stop the call: `x / 0` in an int place "divide by zero", `x % 0` "remainder by zero", `smallest / -1` in an int place "divide result unrepresentable". `try` does **not** catch them (*try trap not caught*).
- Shifts use the low 6 bits of the amount: `1 << 64 = 1`, `1 << -1 = smallest`. `>>` keeps the sign.

**num** is a js number. `1 / 0` is Infinity, `0 / 0` is NaN, NaN is not equal to itself, and `!(n < 1)` is true for NaN. `-0` exists. `-x` is made as `x * -1`.

**Division is exact** (since dec 31, the owner's decision). `a / b` of two ints is a num, wherever it stands. It is cut toward zero only where the code says int: a variable, parameter or result declared int, assigning to an int variable, an index, an element of an int array or region, an operand of `% & | ^ << >>`.

| Written | with a = 7, b = 2 | |
|---|---|---|
| `let q = a / b`, `print(a / b)`, `"" + a / b`, `-(a / b)` | 3.5, and -3.5 | q is a num |
| `let i: int = a / b`, `n /= 2` with an int n, `xs[a / b]` | 3 | a real 64-bit division, so no digits are lost |
| `let i: int = a / b * 2` | 7 | worked out exactly, cut at the end. as nums, so above 2^53 digits are lost |
| `grid[(y / 4) * w + x]` | | **the trap:** the row isn't cut first. write `floor(y / 4) * w`. a warning says so |
| `let q = a / b` then `xs[q]` | error | q is a num. declare it int |
| `a / b * 1.5` in an int place | error | a real num, as always. round it |

`x / 0` is Infinity or NaN, and stops the call in an int place: "divide by zero", or "float unrepresentable in integer range" when there is more around it. With js values in it, an int place gets the largest / smallest int or 0 in place of stopping (*exact: js*).

In the compiler this is `EXACT DIVISION`: `whole(e)` is called for each int place and marks the node `e.whole` (an int division) or `e.cut` (nums, then cut).

**`+ - *` still depend on where they stand.** `genExpr(e, wanted)` passes the wanted type down, and `genBinary` computes in the wider of its own type and the wanted one. So with ints, `let r: num = a * b` doesn't wrap (*num ctx: overflow mul*), but `let p = a * b` does. `% & | ^ << >>` are always done on ints.

**Comparing** an int with a num turns the int into a num, so above 2^53 different numbers can be equal (*int eq num big*).

**Turning num into int:** `floor`, `ceil`, `round` (halves go up, so `round(-2.5) = -2`). NaN, Infinity and numbers beyond 64 bits are an error that says why, and `try` catches it (*floor nan caught*, *floor nan, inf, huge*). A num passed to an int parameter of a **builtin** is cut toward zero, with NaN as 0. For your own functions it is an error.

**bool** is separate. It becomes 0 / 1 only for a num variable or parameter, or an int parameter of a builtin.

## 4. Everything else about values

- **Order:** left to right, arguments too. `&&` and `||` skip the right side when they can. An assignment is a value: `(a = 5) + 1`. `a++` gives the NEW value, unlike js (*postfix ++ value*).
- `xs[t()] += 1` calls `t` twice for arrays and js values, but once for regions.
- **Parameters can be changed** in the body. A contract that talks about the entry value has to save it.
- **str** is a pointer to text in memory. `==` compares the text, `<` is an error. `length` counts as js does, so an emoji is 2. `s[9]` past the end is "". A str is never null; unset it is "".
- **arr / numarr** are an id, so two variables can be one array, and a function changes the caller's array. Reading outside gives 0. Writing past the end makes it longer. `a[-1] = 5` works and is kept outside the length (*arr write neg*). `==` compares ids. js gets a copy.
- **js** is an int that names a js value (2^48 and up), 0 for null. js with an int is computed as int and drops the decimals: `o.a * 2` with 2.5 is 4. Only `/` is exact there too. js with js is always num, so two js strings with `+` give 0 (*js plus js strings*). A missing property, a property of null, or a js call that fails outside `try` is null and the program carries on.
- **`` `score ${x}` ``** is `"score " + x`: a value becomes text as `+` does it, so null is empty (js writes "null"). It may run over several lines.
- **`a ?? b`** is `a`, or `b` when `a` is null. Only a js value and a `str?` can be null. With a js value the answer is js, and the right side becomes a real JS value, so `o.count ?? 0` is the number 0. For an int, num, bool, str or array it is always `a`, and `b` is left out of the program. The left of `int?`, `num?` and `bool?` is an error, because null is stored as 0 there. An int 0 stored in a js variable reads as null (*?? js with int 0 stored in it is null*).
- **regions** are checked memory. A bad index stops the call and `try` does catch it. Narrow types wrap when stored. The place is checked before the new value is computed. Two region parameters can be the same region (*region alias two params*).
- **try** catches throws, failing js and region errors, but no wasm traps. `finally` runs on return, break and continue as well, and its own return wins. If a `try` is the last statement and it falls through, the function returns 0 (*try falls through as last*).
- **top level values** that aren't plain literals are set in order before anything runs. A function called too early sees 0.
- **await** only works when the call came in through the runtime (`_emitCallExport`), not by calling the export directly.

**Who can change a variable behind your back**

- a local: nobody. There are no closures and no pointers to locals.
- a global: any function called, and any js called, since js can call back in through `fnRef` or an export (*fnRef changes global*).
- an array or region: the same, and any other name for the same array or region.
- during an `await`: every button, timer and frame can run.

## 5. Who calls a function

A `requires` has to hold for all of these, not only for calls in the source:

1. other Emit functions
2. js, through `fnRef(f)`: a table, so f need not be exported
3. the page: `frame`, `onclick_N`, `ontimer_N`, `onhttp_N`
4. **RUN itself. It calls every exported function by itself with made up arguments:** 1, 5 and 10 for one int, (2, 1.0) and (10, 5.0) style pairs for two, one round of 2 / 1.0 / 3 for more. A function with `requires x > 100` would look broken on every Run. Those calls should be skipped with a note, not blamed on anyone.
5. "Tap to call", with what the person types
6. exported pages (**read**)

## 6. The compiler

One file holds it all. `compile(source)` does, in this order:

| Step | What | Note |
|---|---|---|
| 1 | `_ncCanon(text)` | rewrites names to the case of their declaration, working on the TEXT, before the lexer |
| 2 | `_emitModFront` | splits the files, then lexer and parser for each |
| 3 | `_emitModLink` | finds what every name means, renames things of other files to `module.name`, makes one tree |
| 4 | `injectBuiltins`, after `_rgLower`, `_sprLower`, `_stLower` | regions, sprites and maps become plain nodes. used builtins become imports |
| 5 | `TypeAnnotator.annotate` | sets `exprType` and the conversions on every node. **throws** its first error |
| 6 | `TypeChecker.check` | **collects** its errors into `r.errors` |
| 7 | `WasmCodegen.generate` | `genFunc`, `genStmt`, `genExpr(e, wanted)`, `encodeBinary` |

It returns `{wasm, ast, tokens, errors, warnings, imports, functions, …}`. So errors come in two ways, thrown or in the list. Look at both. When there are errors in the list the wasm is still made, but RUN doesn't start it.

**Adding to it.** Every later feature keeps the old method and wraps it:

```js
(function(){var P=TypeChecker.prototype,cn0=P.cn;
P.cn=function(n){ /* new part */ return cn0.apply(this,arguments); }})();
```

The last wrapper in the file runs first. Find the parts by their headings, since line numbers move: `BUILTINS`, `await · try`, `MODULES`, `MEMORY REGIONS & STRUCTS`, `THINGS & RULES`, `TOP-LEVEL VALUES`, `PATHS WITHOUT A RETURN`, `CALL ARGUMENTS`, `DECLARED TYPES AND OPERATORS`, `CASE-INSENSITIVE NAMES`.

**The tree**

- FunctionDecl `{name, params[{name,type}], returnType, body, exported}`, also `modName` (the name as written, in other files), `isAsync`, `tryAware`.
- Statements: VarDecl `{name, varType, init, mutable, declType}`, ReturnStmt `.value`, IfStmt `{condition, consequent, alternate}`, WhileStmt, ForStmt `{init, condition, update, body}`, ExprStmt `.expression`, BlockStmt `.statements`, BreakStmt, ContinueStmt, TryStmt `{body, handler, finalizer}`, ThrowStmt `.value`, WithStmt.
- Expressions: BinaryExpr `{op, left, right}`, UnaryExpr `{op, operand}`, CallExpr `{callee, args}`, AssignExpr `{target, value}`, IdentifierExpr, MemberExpr, IndexExpr, NewExpr, AwaitExpr, ArrayLiteral, ObjectLiteral, the literals, Region nodes.
- `x += 1` becomes `x = x + 1` and **shares the node** `x`. Annotating must work twice on one node.
- `loc` is `{line, col}`, plus `file` when there is more than one file. For a unary `!a` or `-a` it points at what comes AFTER it (*unary loc*), so use the operand's loc.

**The generated code**

- a parameter is a wasm local, and every `let` adds one. `addLocal(name, type)` and `getLocal(name)` look up by name; `BLOCK SCOPES` puts a name's old meaning back when its block ends. For a temporary use a name with `$` in it.
- types: int, js and arrays are i64. num is f64. bool, str and region parameters are i32.
- `return` inside a `try` first unwinds it and runs the `finally`. A check of the result has to sit where the value is known, before that unwinding, or after it when `finally` may change what the clause reads.
- every `emit()` call must pass exactly one instruction with its opcode first, because blocks are counted there.

**An import for the runtime** needs three things: a line in `_JS_CONV_IMPORTS`, `this.need('__name')` in the annotator, and the function in `_emitExtraImport`. The runtime half must sit between `//#emit-runtime-begin` and `//#emit-runtime-end`, or exported pages won't have it.

**The pattern to copy for failed checks** is `__regionFail`: the code passes a small number, the module carries a table of positions and texts (`imports.regionMeta`), and the runtime makes the message. In a `try` the error is recorded and the code jumps to the catch (`genAfterThrow`); elsewhere it throws and Run shows the red line.

## 7. What `requires` / `ensures` will run into

**Jan 1: this is built and checked while the program runs** (section `requires / ensures` in the compiler, `_ncHeader` in the case pass), and 1 to 7 are solved. `requires` is an `if` that throws, in front of the body. `ensures` is a function of its own, `name$ensures(result, …parameters…)`, called at every return after the try blocks are left, with the values that the parameters had on entry. A call to a function with `requires` first puts its line in the hidden global `$at`, so the error can name it. Both are ordinary code, so everything that walks a program finds them. The list is kept because it says why it is built this way.

Found by running step 1 on headers with clauses in them:

1. **Case rewriting doesn't know that a header can hold expressions.** With a global `X` and `fn f(x: int) int requires x > 0`, the clause is rewritten to `X > 0`: **the wrong variable**. Parameters must be declared for the header too.
2. A string in a clause (`requires name != ""`) makes it stop looking for the body, so the parameters aren't known in the body either.
3. A clause that ends in an operator before `{` makes the body look like an object.
4. A global called `Result` takes over `result`. `Requires` and `ENSURES` aren't put in lower case.
5. `_emitModLink` and the scan for js names only walk `body`. Clauses must be walked too, or names from other files and builtins used only in a clause won't be found.
6. The clause ends where the next clause or the `{` begins, and `{` may also start an object. Read `{` in a clause as the body, always.
7. `async` and `try` marks are worked out from the calls in the body. A clause with a call has to count as well.
8. The editor's list of coloured words is separate (`_emitKw`), and so is HELP.
9. A program without clauses must give the same bytes (`tests/run-bytes.js`).

**The tester** (section `TEST THE PROMISES`) compiles the program again with `_clauseTest` set: functions with clauses are exported, and every function and loop takes a step from the hidden global `$fuel`. Use it on whatever the prover says: an input that breaks a promise here can't be in a proof.

## 8. What the prover must get right

- ints are 64-bit wrapping numbers, in the solver too.
- the type an operation is done in comes from the **wanted type** (part 3), not only from the node: `exprType` alone is wrong for `let r: num = a * b`. `/` is marked with `div`, `whole` and `cut`.
- scopes are the usual ones now: an inner name hides the outer one until its block ends, and its first value still sees the outer one.
- `/` and `%` can stop the call. Those paths return nothing, so no promise is broken on them.
- the entry value of a parameter is not its value at the return.
- anything from js, from arrays or from a call without a promise: any value of its type.
- builtins with a fixed meaning that can be described: `abs min max` on ints, `floor ceil round sign` on nums, `absNum minNum maxNum lerp clamp`, `sqrt`. `clamp` is for nums. `sin`, `pow` and the like: any num. `random`, `now`, `randInt`, input, load and mouse: any value, each time.

**How it is built.** The formula comes from the wasm that the compiler gives, not from the tree: scopes, wanted types and conversions are exactly what runs. `_promiseProve(source)` compiles once more with `_clauseProve` set: a failing check is then `i32.const _PV_CLAIM-n, drop, unreachable`, and `fn.places` says which code belongs to which line. `_pvRead` reads the module, `_pvExec` follows a function with unknown inputs, `_pvOne` asks the solver (`BVSolve`) and words the answer. `_pvExec` takes the way values are built as an argument, so the tests run it with plain numbers against the real wasm.

**Loops.** `while (c) invariant I { … }` is written out by the parser as `while (true) { if (!I) throw  if (!c) break  … }`, so it is checked while it runs. `_pvExec` goes through such a loop three times: with the values from before it (I must hold), with everything the loop can change unknown (I is taken as true, then comes one turn), and with the values after that turn (I must hold again). `_pvSets` finds what a loop can change, also through the functions it calls.

**Guessed invariants.** A loop that can't be written out gets a list from `_pvGuesses`. `_pvTry` asks the solver if any of them fails at the start or after a turn. Those that do are thrown out (so is every one it can't answer) and `_pvOne` starts again, until none fails. The guesses that are left hold together, so they are proved and not assumed.

**Memory.** `st.mem` is the list of writes (`{of, at, op, v}`), `read` goes back through it and asks for each write if it is the same place. Two names can be one region, so the answer is often "if the addresses are equal, then this value". An import that isn't in `_pvStill`, a loop that writes and a call taken by its promise start a new, unknown memory. The record of a region is known: its length never changes.

**Nums.** `_pvNums`: a num is its 64 bits. Comparing, `abs`, `min`, `max` and minus are exact on those. The result of `+ - * /`, `sqrt` and rounding is an unknown about which facts hold (when it is nan, its sign, bounds, order). A question only gets the facts about what it depends on. A wrong fact is a wrong proof, so `run-prove.js` tries every fact with real numbers; add a kind of fact only with that test. Ints and nums have a different order: compare an int with `T.cmp`, never with `le`.

**Texts.** `_pvTexts`: a text is an id (equal texts have equal ids) and a length. `length`, `==`, `+`, `s[i]` and a few methods are known, by the length of the result and when it is the same text. Half an emoji changes when a js text becomes a `str`, its length doesn't (`from`). Not counted: js that changes `String.prototype`, and running out of string memory. `run-prove.js` tries every fact against js; a new method needs to be in that test.

**Lists.** `_pvLists`: each change is a node in `st.mem`, next to what is written to regions; `length` and `item` walk back through them. `same` says when two names can be one list: a new list is never an older one, two that came in may be the same. Outside is 0, writing there makes it longer, js rounds an index from 2^53 on. A list is taken to be shorter than 2^32 - 1. What isn't followed (js, a list from a variable outside) forgets all lists. A loop that only changes lists forgets lists and keeps regions, and the other way round (`forget`).

**Run without proved checks.** `_pvIndexes(source)` follows every function that has index checks (`_pvOne` with `index:true`, also without promises) and asks of each check if it can fail. `_rgWithout` compiles once more and `_rgCheck` leaves out the names in `_rgProof.skip`. A check is named by function, code and place, and it is left out only when it was met in the code as often as it was written and none of those can fail. Not met means kept, and so does no answer, an async function, or anything that depends on a text, a list or what js gives back. `requires`, `ensures` and invariants stay in the code, because the proofs rely on them. Only the button does this, for one run. A program with `try` keeps every check: inside try an error is only written down.

**What a proof takes as given about js:** it passes a bool as true or false, and a list that exists. It may do anything else: change variables, regions and lists whenever it runs. It also runs when an object of js becomes a text (`_pvLoud`). Imports are judged by module and name (`_pvOurs`), since a js function may be called like a helper of the page.

**Calls.** A call is followed. Where that fails (it calls itself, or has an open loop) `trust` has it taken by its promise. An import with a promise always is: `import fn f(n: int) int from "js" ensures result > 0` becomes a function `f` that calls the import `f$js`. A plain import with a result type is made the same way since Jan 1, to turn the value into that type; `void` and `js` ones are left as they are. An `int` keeps a js object as a handle.

- an import gives back any value of its type. `abs min max` on ints are described exactly. Imports in `_PV_PURE` give the same unknown for the same arguments. Imports that aren't in `_PV_QUIET` may change every variable outside the function.
- what is read from memory, and a result of num arithmetic, is any value. So a proof stays right; an input found that way is only called broken when a real run agrees.
- a new import or wasm instruction: an unknown one stops the proof with a reason, it is never skipped.

## 9. Tests

```
node tests/run-facts.js              every fact on this page          (--write records new results)
node tests/run-ensures.js            the work of EMIT-TODO.txt
node tests/run-prove.js              the proofs, planted mistakes, random programs
node tests/run-index.js              leaving out proved index checks, planted mistakes
node tests/run-texts.js              texts longer than the room for texts
node tests/run-enter.js              calls of app.exports start outside any try
node tests/run-solver.js             the solver alone: random questions, every input tried
node tests/run-bytes.js emit-ide-1_32.html 1bb7dcb     old programs give the same bytes
```

- they need playwright. `run-examples.js`, `run-registry.js`, `run-memory.js` and the offline part of `run-export.js` also need the packages in `tests/package.json`. `run-live.js` needs the real CDNs.
- `run-export.js` takes about 10 minutes in one go. Give it the html path and a few program names, and run four parts side by side: under 3 minutes.
- to run a function by hand in the page: `compile(src)`, look at both kinds of errors, `buildImportObject(r.imports, [])`, instantiate, set `_wasmMem` and `window._wi`, call `_emitInitRun(inst)`, then `inst.exports.f(5n)`. ints are BigInt.

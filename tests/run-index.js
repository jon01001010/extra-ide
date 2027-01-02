// Tests of "Run without proved checks" (EMIT-TODO.txt, part 5) in the real page. A check that is wrongly left out
// touches wrong memory, so there are also planted mistakes: with each of them in the page, a test here has to fail.
//   node tests/run-index.js [file.html] [only tests with this in the name] [seconds of random programs]
const { chromium } = require('playwright'), fs = require('fs'), path = require('path');
const FILE = path.resolve(process.argv[2] || path.join(__dirname, '../emit-ide-1_32.html')), FILTER = process.argv[3] || '', SECONDS = +process.argv[4] || 20;
const CASES = require('./index-cases.js');
// what is in the page → the mistake
const MISTAKES = [
  ["T.cmp('ge_u',stack[stack.length-2],stack[stack.length-1])", "T.cmp('ge_s',stack[stack.length-2],stack[stack.length-1])"],
  ["T.cmp('ge_u',stack[stack.length-2],stack[stack.length-1])", "T.cmp('gt_u',stack[stack.length-2],stack[stack.length-1])"],
  ["T.cmp('ge_u',stack[stack.length-2],stack[stack.length-1])", 'T.ff'],
  ['if(q){q.at.add(at);q.pc=T.or(q.pc,pc)}', 'if(q){q.at.add(at)}'],
  ["(await some(l,1500)).answer!=='unsat'", "(await some(l,1500)).answer==='unknown'"],
  ["if((await some([k],500)).answer==='unsat')continue;", "if((await some([k],500)).answer!=='unknown')continue;"],
  ["if(proof.pos[k]&&proof.seen.get(key)===n)skip.add(key);", 'skip.add(key);for(const q of proof.seen.keys())skip.add(q);'],
  ["key=(this.rgFn||'')+'|'+key;", "key='|'+key;"],
  ['strict:true,', ''],
  ['calm:sure,', ''],
  ["||op===0xFC&&b[p+1]>7)writesR=true;", ')writesR=true;'],
  ["if(p.m.imports.some(i=>i.name==='__trySet'))return", 'if(false)return'],
  ["name:_pvOurs(mod,name)?name:'js '+name", 'name'],
  ['texts:null,', ''],
  ['lists:null,', ''],
  ["if(q.type==='bool'&&o.index)return T.v('p'+i,32);", ''],
  ["if(!sure(i))st.globals=", 'if(false)st.globals='],
  ["if(/^__await/.test(name))throw _pvWhy('it waits',loc);", '', "f.isAsync||", ''],
];
let passed = 0, failed = 0;
const report = (n, ok, d) => { if (ok) { passed++; console.log('PASS  ' + n) } else { failed++; console.log('FAIL  ' + n + '\n      ' + String(d).replace(/\n/g, '\n      ')) } };
const on = n => !FILTER || n.includes(FILTER);
(async () => {
  const browser = await chromium.launch();
  const html = fs.readFileSync(FILE, 'utf8');
  const open = async text => {
    const page = await browser.newPage();
    await page.route(/^https?:/, r => r.abort());
    if (text) await page.route(/^file:/, r => r.fulfill({ contentType: 'text/html; charset=utf-8', body: text }));
    await page.goto('file://' + FILE);
    await page.waitForFunction(() => typeof _rgFast === 'function');
    return page;
  };
  // → '' or what is wrong
  const check = (page, marked) => page.evaluate(async marked => {
    const want = [], src = marked.split('\n').map((l, n) => { for (let i; (i = l.indexOf('§')) >= 0;) { l = l.slice(0, i) + l.slice(i + 1); want.push((n + 1) + ':' + (i + 1)); } return l; }).join('\n');
    const plain = compile(src); if (plain.errors.length) return 'does not compile: ' + plain.errors[0];
    const x = await _pvIndexes(src), w = _rgWithout(src, x), at = k => /:(\d+:\d+)"/.exec(k)[1];
    new WebAssembly.Module(w.r.wasm);
    const kept = [...x.seen.keys()].filter(k => !w.skip.has(k)).map(at).sort().join(' ');
    const again = compile(src); if (again.wasm.length !== plain.wasm.length || again.wasm.some((b, i) => b !== plain.wasm[i])) return 'the next compile is different';
    return kept === want.sort().join(' ') ? '' : 'kept ' + (kept || 'none') + ', expected ' + (want.join(' ') || 'none');
  }, marked).catch(e => 'crash: ' + e.message.split('\n')[0]);
  const page = await open();
  for (const [n, src] of CASES) { const name = 'index: ' + n; if (on(name)) { const d = await check(page, src); report(name, !d, d + '\n' + src); } }
  const mistakes = async list => {
    for (const m of list) {
      const name = 'mistake: ' + m[0] + ' → ' + (m[1] || 'nothing'); if (!on(name)) continue;
      let text = html, lost = '';
      for (let i = 0; i < m.length; i += 2) { if (text.split(m[i]).length !== 2) lost = m[i]; text = text.split(m[i]).join(m[i + 1]); }
      if (lost) { report(name, false, 'not once in the page: ' + lost); continue; }
      const p = await open(text); let by = '';
      for (const [n, src] of CASES) if (await check(p, src)) { by = n; break; }
      await p.close(); report(name, by, 'no test noticed it');
    }
  };
  const ui = async () => {
    const page = await open();
    const o = await page.evaluate(async () => {
      const text = () => document.getElementById('tab-output').innerText, link = () => [...document.querySelectorAll('#tab-output .run-fn')].find(x => x.textContent === 'Run without proved checks'), o = {};
      const wait = async f => { for (let i = 0; i < 100 && !f(); i++) await new Promise(r => setTimeout(r, 50)); };
      _projLoad('export fn run() { print(1) }'); await compileAndRun(); o.none = !link();
      _projLoad('struct S { x: int }\nregion c: S[4]\nexport fn run() { let k = 2\n with c[k] as s { s.x = 4 }\n print(c[2].x) }'); await compileAndRun(); o.with = !!link() && !/Cannot read/.test(text());
      _projLoad('region a: int[10]\nexport fn f(k: int) int { a[k & 7] = 3\n a[k] = 4\n return a[k & 7] }\nexport fn run() { print(f(2)) }');
      await compileAndRun(); o.before = /left out/.test(text());
      link().click(); await wait(() => /left out/.test(text())); o.fast = text();
      try { window._wi.exports.f(10n); } catch (e) { o.stop = e.message; }
      await compileAndRun(); o.after = /left out/.test(text());
      // a long proof: stopped, out of time, and a plain run meanwhile
      _projLoad('region o: int[16384]\nexport fn run() { for (let y = 1; y < 99; y++) { for (let x = 1; x < 99; x++) { let n = 0\n for (let d = 0; d < 9; d++) { n += o[(y + d / 3 - 1) * 128 + x + d % 3 - 1] }\n o[y * 128 + x] = n } } }');
      await compileAndRun(); let p = _rgFast(); await new Promise(r => setTimeout(r, 100)); stopProgram(); await p;
      o.stopped = [/left out/.test(text()), _tpNow, _rgNext, _rgUse];
      await _rgFast(1); o.late = text();
      p = _rgFast(); await new Promise(r => setTimeout(r, 50)); await compileAndRun(); await p; o.mean = /left out/.test(text());
      return o;
    });
    report('page: run without proved checks', o.none && o.with && !o.before && /2 of 3 index checks left out/.test(o.fast) && /a\[10\]: index out of range/.test(o.stop) && !o.after, JSON.stringify(o));
    report('page: stopped, late, interrupted', !o.stopped[0] && !o.stopped[1] && !o.stopped[2] && !o.stopped[3] && /0 of 2 index checks left out.*Time ran out/.test(o.late) && !o.mean, JSON.stringify(o));
  };
  // An index check that is left out must never fail in a real run, and the program must do the same without it.
  const random = async () => {
    const page = await open();
    const out = await page.evaluate(async ([seed0, ms]) => {
 let s=seed0*7919;const R=n=>{s=(Math.imul(s,1103515245)+12345)&0x7fffffff;return (s>>8)%n},pick=a=>a[R(a.length)];
 const out={n:0,all:0,left:0,tight:0,other:0,runs:0,fails:0,WRONG:[]},T0=performance.now();
 let ids=0;
 const gen=()=>{
  const at=d=>{const k=R(d?16:8);return k<3?pick(['i','n','m','k']):k<5?String(R(13)-1):k===5?'i':k===6?'n':k===7?'k':k===8?at(d-1)+' + '+pick(['1','2',at(0)]):k===9?at(d-1)+' - '+pick(['1','2',at(0)]):k===10?'('+at(d-1)+') % '+pick(['10','8','12','9']):k===11?'('+at(d-1)+') * '+pick(['2','3','4']):k===12?'min('+at(0)+', '+pick(['9','7','11','10'])+')':k===13?'max('+at(0)+', 0)':k===14?'('+at(d-1)+') & '+pick(['7','3','15']):'('+at(d-1)+') / 2'};
  const el=()=>{const k=R(9);return k<3?'a['+at(1)+']':k<5?'b['+at(1)+']':k===5?'c['+at(1)+'].x':k===6?'c['+at(0)+'].v['+at(0)+']':k===7?'a[max(min('+at(0)+', 9), 0)]':'b[('+at(0)+') & 7]'};
  const cond=()=>pick([()=>at(0)+pick([' < ',' <= ',' >= ',' > ',' == ',' != '])+at(0),()=>{const x=pick(['i','n','m','k']);return x+' >= 0 && '+x+' < '+pick(['10','8','7','12','9'])},()=>{const x=pick(['n','m','k']);return x+' > 0 && '+x+' <= '+pick(['10','8','9'])},()=>'q',()=>'!q',()=>'z >= 0.0 && z < 8.0',()=>el()+' > 0'])();
  const st=d=>{const k=R(d?14:7);return k<3?el()+' = '+pick([at(1),el()]):k===3?'k = '+pick([at(2),el()]):k===4?'k = '+pick(['floor(z)','k + 1',el(),'g0']):k===5?pick(['g0 = '+at(1),'s += '+el(),'k = pk('+at(0)+')','sv(a, '+at(0)+')','j0(k)','k = len2("ab") + k']):k===6?'s += '+el():k<10?'if ('+cond()+') { '+st(d-1)+' }'+(R(3)?'':' else { '+st(d-1)+' }'):k===10?'if ('+cond()+') { return s }':
   (()=>{const top=pick(['10','8','9','11','n','7','12']),from=pick(['0','0','0','1']),inner=(st(d-1)+(R(2)?'\n '+st(d-1):''));const v='i'+(++ids),inn=inner.replace(/\bi\b/g,v),v2='j'+ids;return pick([()=>'for (let '+v+' = '+from+'; '+v+' < '+top+'; '+v+'++) { '+inn+' }',()=>'for (let '+v+' = '+top+' - 1; '+v+' >= 0; '+v+'--) { '+inn+' }',()=>'for (let '+v+' = 0; '+v+' < 3; '+v+'++) { for (let '+v2+' = 0; '+v2+' < '+pick(['3','4'])+'; '+v2+'++) { a['+v+' * 3 + '+v2+'] = '+at(0)+' } }',()=>'let '+v+' = '+from+'\n while ('+v+' < '+top+') { '+inn+'\n '+v+'++ }'])()})()};
  const req=pick(['','','requires n >= 0 && n < 10 ','requires n > 0 && n <= 8 && m >= 0 ','requires m < 8 ','requires n >= 0 && m >= 0 && n + m < 10 ','requires a[0] >= 0 && a[0] < 8 ']);
  return 'struct S { x: int\n v: int[4] }\nregion a: int[10]\nregion b: int[8]\nregion c: S[12]\nmut g0 = 3\nimport fn j0(x: int) from "js"\nfn pk(x: int) int ensures result >= 0 && result < 8 { if (x < 0 || x > 7) { return 0 }\n return x }\nfn sv(r: region int, x: int) { if (x >= 0 && x < r.length) { r[x] = x } }\nfn len2(t: str) int { return t.length }\n'+
   'export fn f(n: int, m: int, q: bool, z: num) int '+req+'{ let k = 0\n let s = 0\n let i = 0\n '+Array.from({length:1+R(4)},()=>st(2)).join('\n ')+'\n return s + k }';
 };
 window.j0=()=>{};
 while(performance.now()-T0<ms&&out.WRONG.length<3){
  const src=gen();let c,pos;
  const q=_rgProof={seen:new Map(),pos:{}};try{c=compile(src)}catch(e){out.other++;out.err=e.message+'\n'+src;continue}finally{_rgProof=null}
  if(c.errors.length){out.other++;out.err=c.errors[0]+'\n'+src;continue}
  let x;try{x=await _pvIndexes(src,{ms:1000})}catch(e){out.WRONG.push('CRASH '+e.stack+src);break}
  const w=_rgWithout(src,x);out.n++;out.all+=w.all;out.left+=w.left;
  if(!w.left)continue;
  const gone=new Set([...x.skip].map(k=>k.slice(k.indexOf('|')+1)));
  const mk=(c,watch)=>{const m=new WebAssembly.Module(c.wasm);return()=>{const im=buildImportObject(c.imports,[]);for(const k in im)if(im[k].__regionFail){const f=im[k].__regionFail;im[k].__regionFail=(code,d,i,pos)=>{if(watch&&code!==2){out.fails++;const key=q.pos[code+'|'+pos];if(gone.has(key))watch(key,i)}return f(code,d,i,pos)}}
    const i=new WebAssembly.Instance(m,im);_wasmMem=i.exports.memory;window._wi=i;_emitInitRun(i);return i}};
  let bad='';const A=mk(c,(k,i)=>{bad=k+' index '+i}),B=mk(w.r);
  const go=(n,m,qq,z,a0)=>{const r=[];for(const M of [A,B]){const i=M();let v;const dv=new DataView(i.exports.memory.buffer);
     const reg=JSON.parse(c.imports.regionMeta).regions.find(x=>x.name==='a');for(let k=0;k<10;k++)dv.setBigInt64(reg.base+k*8,a0[k%a0.length],true);
     try{v=String(i.exports.f(n,m,qq,z))}catch(e){v='! '+String(e.message).slice(0,60)}r.push(v)}
    out.runs++;const say=()=>'\nf('+[n,m,qq,z,a0].join(', ')+')\n'+src;
    if(bad){out.WRONG.push(bad+say());return true}
    if(r[0]!==r[1]){out.WRONG.push('with '+r[0]+', without '+r[1]+say());return true}};
  const big=!/i\d+ < n\b|= n - 1;/.test(src);
  const N=[0n,1n,2n,7n,8n,9n,10n,11n,-1n,-2n,5n].concat(big?[12n,2n**31n,2n**32n,2n**32n+3n,2n**62n,-(2n**63n),2n**63n-1n,-(2n**32n)]:[30n]),M=[0n,1n,3n,7n,8n,9n,10n,-1n,2n**32n+1n,-(2n**63n),2n**63n-1n,2n**61n];
  L:for(const n of N)for(let k=0;k<6;k++)if(go(n,pick(M),pick([0,1,1,0,2]),pick([0,1.5,7.99,8,-0.5,NaN,1e300]),pick([[0n],[1n,7n,8n,9n,10n],[5n,-1n,3n],[7n,2n**32n+2n,1n],[3n,11n]])))break L;
 }
 return out;
    }, [1 + Date.now() % 100000, SECONDS * 1000]);
    report('random programs', !out.WRONG.length && out.left > 20 && out.fails > 100, JSON.stringify(out).replace(/\n/g, '\n'));
    console.log('      ' + out.n + ' programs, ' + out.left + ' of ' + out.all + ' checks left out, ' + out.runs + ' runs');
  };
  const jobs = [];
  for (let i = 0; i < 3; i++) jobs.push(mistakes(MISTAKES.filter((m, k) => k % 3 === i)));
  await Promise.all([...jobs, on('page') && ui()]);
  if (on('random')) await random();
  await browser.close();
  console.log('\n' + passed + '/' + (passed + failed) + ' index tests passed');
  process.exit(failed ? 1 : 0);
})();

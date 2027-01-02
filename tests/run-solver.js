// Tests of the solver behind "Prove the promises": random questions, each with an answer worked out another way.
//
//   node tests/run-solver.js [path/to/emit-ide.html] [seconds per part] [seed] [part]
//
// small: 2, 4 and 8 bit terms over at most 3 inputs, compared with trying every input; prod: the same, mostly
// products and quotients; div: every a / b and a % b at 2 to 5 bits; wide: 32 and 64 bit terms with known inputs,
// compared with BigInt; cnf: random clauses against all assignments, each proof checked; neg: wrong proofs, which
// the checker must refuse. It reads THE SOLVER out of the page.
const fs = require('fs'), path = require('path'), cp = require('child_process');
const args = process.argv.slice(2);
const FILE = path.resolve(args[0] && /\.html$/.test(args[0]) ? args.shift() : path.join(__dirname, '..', 'emit-ide-1_32.html'));
const secs = +args[0] || 12, seed = +args[1] || 1, part = args[2];
if (!part) {
  const parts = ['small', 'prod', 'div', 'wide', 'cnf', 'neg'];
  let failed = 0, left = parts.length;
  const next = () => {
    const p = parts.shift(); if (!p) return;
    const c = cp.spawn(process.execPath, [__filename, FILE, secs, seed, p]); let out = '';
    c.stdout.on('data', d => { out += d; }); c.stderr.on('data', d => { out += d; });
    c.on('close', code => {
      if (code) failed++;
      console.log((code ? 'FAIL  ' : 'PASS  ') + out.trim().slice(0, 1500));
      if (--left) next(); else { console.log('\n' + (6 - failed) + '/6 solver tests passed'); process.exit(failed ? 1 : 0); }
    });
  };
  next(); next();
  return;
}
const html = fs.readFileSync(FILE, 'utf8'), code = html.split('// ═══ THE SOLVER ═══')[1].split('// ═══ END OF THE SOLVER ═══')[0];
const box = { exports: {} }; new Function('module', code)(box);
const BV=box.exports;const {Sat,rupCheck}=BV._;
let s=seed>>>0;
const rnd=n=>{s=(s+0x6D2B79F5)>>>0;let t=Math.imul(s^s>>>15,1|s);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)%n};
const pick=a=>a[rnd(a.length)],end=performance.now()+secs*1000;
const A=BigInt.asIntN,Un=BigInt.asUintN;
const stat={cases:0,sat:0,unsat:0,unknown:0,certified:0,by:{},bugs:0};
const bug=(m)=>{stat.bugs++;console.log('BUG',m);if(stat.bugs>5){console.log(stat);process.exit(1)}};
const note=r=>{stat[r.answer]++;stat.by[r.answer+':'+r.stats.by]=(stat.by[r.answer+':'+r.stats.by]||0)+1;if(r.stats.certified)stat.certified++;};
const show=t=>t.op==='const'?String(t.k):t.op==='var'?t.k+':'+t.w:'('+t.op+t.w+(t.k!==undefined?'#'+t.k:'')+(t.cs?'['+t.cs+']':'')+' '+t.a.map(show).join(' ')+')';
const OPT=()=>pick([{},{},{probe:false},{probe:false},{probe:false,ranges:false},{probe:false,lemmas:false}]);

/* part small: reference = tables of plain JS numbers over every input; the builder never sees them */
const prod=part==='prod'; // prod: small, but mostly products and quotients
if(part==='small'||prod)while(performance.now()<end){
  const raw=rnd(3)===0,b=new BV.Builder({raw}),nv=1+rnd(3),N=1<<4*nv;
  const sg=(x,w)=>{x&=(1<<w)-1;return x>>(w-1)?x-(1<<w):x},us=(x,w)=>x&((1<<w)-1);
  const P={2:[],4:[],8:[],0:[]};
  const mk=(w,t,f)=>{const T=new Int16Array(N);for(let i=0;i<N;i++)T[i]=w?sg(f(i),w):(f(i)?1:0);const n={t,w,T};P[w].push(n);if(t.w!==w)bug('width');return n};
  const names=['x','y','z'];for(let i=0;i<nv;i++)mk(4,b.var(names[i],4),k=>k>>4*i);
  const con=w=>{const c=pick([0,1,-1,2,rnd(1<<w),1<<(w-1),(1<<(w-1))-1]);return mk(w,b.const(c,w),()=>c)};
  const val=w=>{if(rnd(5)===0||!P[w].length)return w===0?mk(0,b.bool(rnd(2)),(v=>()=>v)(0)).t&&P[0].pop()&&boolNode():con(w);return rnd(2)?P[w][P[w].length-1-rnd(Math.min(4,P[w].length))]:pick(P[w])};
  function boolNode(){const w=pick([4,4,4,8,2]),x=val(w),y=val(w),X=x.T,Y=y.T;
    switch(rnd(10)){case 0:return mk(0,b.eq(x.t,y.t),i=>X[i]===Y[i]);case 1:return mk(0,b.ne(x.t,y.t),i=>X[i]!==Y[i]);
    case 2:return mk(0,b.slt(x.t,y.t),i=>X[i]<Y[i]);case 3:return mk(0,b.sle(x.t,y.t),i=>X[i]<=Y[i]);case 4:return mk(0,b.sgt(x.t,y.t),i=>X[i]>Y[i]);case 5:return mk(0,b.sge(x.t,y.t),i=>X[i]>=Y[i]);
    case 6:return mk(0,b.ult(x.t,y.t),i=>us(X[i],w)<us(Y[i],w));case 7:return mk(0,b.uge(x.t,y.t),i=>us(X[i],w)>=us(Y[i],w));case 8:return mk(0,b.ule(x.t,y.t),i=>us(X[i],w)<=us(Y[i],w));
    default:return mk(0,b.toBool(x.t),i=>X[i]!==0)}}
  const steps=prod?1+rnd(3):3+rnd(12),shape=[],div=(p,q)=>q===0?(p<0?1:-1):Math.trunc(p/q);
  for(let k=0;k<steps;k++){const w=pick([4,4,4,8,8,2]),x=val(w),y=val(w),X=x.T,Y=y.T,m=w-1;
    const rem=(p,q)=>q===0?p:p%q;
    if(rnd(prod?2:6)===0){ // shapes the product and quotient lemmas look for: 8-bit terms whose factors are 2 or 4 bits
      const ex=()=>{const s=val(pick([2,4])),u=rnd(3);return u?mk(8,b.zext(s.t,8),i=>us(s.T[i],s.w)):mk(8,b.sext(s.t,8),i=>s.T[i])};
      const p=ex(),q=ex(),r=rnd(3)?ex():con(8),h=rnd(2)?r:ex(),f=rnd(3),k1=f?mk(8,b.mul(p.t,r.t),i=>p.T[i]*r.T[i]):mk(8,b.div(p.t,r.t),i=>div(p.T[i],r.T[i])),k2=f===1?mk(8,b.mul(q.t,h.t),i=>q.T[i]*h.T[i]):f?mk(8,b.div(k1.t,r.t),i=>div(k1.T[i],r.T[i])):rnd(2)?mk(8,b.div(q.t,r.t),i=>div(q.T[i],r.T[i])):mk(8,b.div(p.t,q.t),i=>div(p.T[i],q.T[i]));
      if(f===1&&rnd(2)){const s=mk(8,b.add(k1.t,r.t),i=>k1.T[i]+r.T[i]);shape.push(rnd(2)?mk(0,b.slt(p.t,q.t),i=>p.T[i]<q.T[i]):mk(0,b.slt(k2.t,s.t),i=>k2.T[i]<s.T[i]))}
      if(!f&&rnd(2))shape.push(mk(0,b.sgt(q.t,b.const(0,8)),i=>q.T[i]>0),mk(0,b.slt(k1.t,k2.t),i=>k1.T[i]<k2.T[i]));
      mk(0,b.slt(k1.t,k2.t),i=>k1.T[i]<k2.T[i]);mk(0,b.slt(k2.t,p.t),i=>k2.T[i]<p.T[i]);if(rnd(2))shape.push(mk(0,b.sgt(r.t,b.const(0,8)),i=>r.T[i]>0));if(rnd(2))shape.push(mk(0,b.sle(p.t,q.t),i=>p.T[i]<=q.T[i]));
      if(rnd(2))shape.push(rnd(2)?mk(0,b.eq(k1.t,k2.t),i=>k1.T[i]===k2.T[i]):mk(0,b.sle(k2.t,k1.t),i=>k2.T[i]<=k1.T[i]));continue}
    if(rnd(6)===0){ // patterns that particular rewrites look for
      const z=rnd(3)?val(rnd(2)?2:4):val(4),Z=z.T;
      switch(rnd(5)){
      case 4:{const c=con(w),p=rnd(2)?mk(w,b.add(x.t,c.t),i=>X[i]+c.T[i]):mk(w,b.sub(x.t,c.t),i=>X[i]-c.T[i]);rnd(2)?mk(0,b.slt(p.t,x.t),i=>p.T[i]<X[i]):mk(0,b.ugt(p.t,x.t),i=>us(p.T[i],w)>us(X[i],w));break}
      case 0:{const d=mk(w,b.div(x.t,y.t),i=>div(X[i],Y[i]));mk(w,rnd(2)?b.mul(d.t,y.t):b.mul(y.t,d.t),i=>d.T[i]*Y[i]);break}
      case 1:{const p=mk(w,b.mul(x.t,y.t),i=>X[i]*Y[i]),d=mk(w,b.div(p.t,y.t),i=>div(p.T[i],Y[i]));if(rnd(2))shape.push(mk(0,b.sgt(y.t,b.const(0,w)),i=>Y[i]>0));if(rnd(2))shape.push(mk(0,b.ne(d.t,x.t),i=>d.T[i]!==X[i]));break}
      case 2:{const c=val(0),p=pick([0,1,-1]),q=pick([0,1,-1]),r=mk(w,b.ite(c.t,b.const(p,w),b.const(q,w)),i=>c.T[i]?p:q);P[w].push(r);if(rnd(2)){const c2=val(0),o=mk(w,b.fromBool(c2.t,w),i=>c2.T[i]),k=rnd(3);mk(w,k===0?b.band(r.t,o.t):k===1?b.bor(r.t,o.t):b.bxor(r.t,o.t),i=>k===0?r.T[i]&o.T[i]:k===1?r.T[i]|o.T[i]:r.T[i]^o.T[i])}break}
      default:{const ext=(n,v)=>rnd(2)?mk(v,b.sext(n.t,v),i=>n.T[i]):mk(v,b.zext(n.t,v),i=>us(n.T[i],n.w));const n=ext(z.w===2?z:val(2),4),e=ext(n,8);if(rnd(2)){const v=pick([2,4]);mk(v,b.wrap(e.t,v),i=>e.T[i])}}}
      continue}
    switch(rnd(28)){
    case 0:mk(w,b.add(x.t,y.t),i=>X[i]+Y[i]);break;case 1:mk(w,b.sub(x.t,y.t),i=>X[i]-Y[i]);break;case 2:mk(w,b.neg(x.t),i=>-X[i]);break;
    case 3:case 4:mk(w,b.mul(x.t,y.t),i=>X[i]*Y[i]);break;case 5:mk(w,b.div(x.t,y.t),i=>div(X[i],Y[i]));break;case 6:mk(w,b.rem(x.t,y.t),i=>rem(X[i],Y[i]));break;
    case 7:mk(w,b.band(x.t,y.t),i=>X[i]&Y[i]);break;case 8:mk(w,b.bor(x.t,y.t),i=>X[i]|Y[i]);break;case 9:mk(w,b.bxor(x.t,y.t),i=>X[i]^Y[i]);break;case 10:mk(w,b.bnot(x.t),i=>~X[i]);break;
    case 11:mk(w,b.shl(x.t,y.t),i=>X[i]<<(Y[i]&m));break;case 12:mk(w,b.shr_s(x.t,y.t),i=>X[i]>>(Y[i]&m));break;case 13:mk(w,b.shr_u(x.t,y.t),i=>us(X[i],w)>>(Y[i]&m));break;
    case 14:mk(w,b.rotl(x.t,y.t),i=>{const u=us(X[i],w),c=Y[i]&m;return u<<c|u>>(w-c)});break;case 15:mk(w,b.rotr(x.t,y.t),i=>{const u=us(X[i],w),c=Y[i]&m;return u>>c|u<<(w-c)});break;
    case 16:{const v=pick([8,8,4].filter(v=>v>=w));mk(v,b.zext(x.t,v),i=>us(X[i],w));break}case 17:{const v=pick([8,8,4].filter(v=>v>=w));mk(v,b.sext(x.t,v),i=>X[i]);break}
    case 18:{const v=pick([2,4,4].filter(v=>v<=w));mk(v,b.wrap(x.t,v),i=>X[i]);break}case 19:{const v=pick([2,4,1].filter(v=>v<=w));mk(w,b.sextFrom(x.t,v),i=>sg(X[i],v));break}
    case 20:case 21:{const c=val(0);mk(w,b.fromBool(c.t,w),i=>c.T[i]);break}
    case 22:{const c=val(0);mk(w,b.ite(c.t,x.t,y.t),i=>c.T[i]?X[i]:Y[i]);break}
    case 23:{const c=val(0),d=val(0);mk(0,b.and(c.t,d.t),i=>c.T[i]&d.T[i]);break}case 24:{const c=val(0),d=val(0);mk(0,b.or(c.t,d.t),i=>c.T[i]|d.T[i]);break}
    case 25:{const c=val(0),d=val(0);mk(0,rnd(2)?b.xor(c.t,d.t):b.not(b.eq(c.t,d.t)),i=>c.T[i]^d.T[i]);break}
    case 26:{const c=val(0),d=val(0),e=val(0);mk(0,b.ite(c.t,d.t,e.t),i=>c.T[i]?d.T[i]:e.T[i]);break}
    default:boolNode()}}
  let as=[],n=1+rnd(5);
  if(rnd(prod?3:4)){ // look for a comparison that is always true under some premises: its negation must come out unsat
    const pre=[];for(let i=rnd(4);i>0;i--)pre.push(boolNode());const live=[];for(let i=0;i<N;i++)if(pre.every(c=>c.T[i]))live.push(i);
    if(live.length)for(let i=0;i<60;i++){const c=boolNode();if(c.t.op!=='const'&&live.every(j=>c.T[j])){as=[...pre,mk(0,b.not(c.t),j=>!c.T[j])];n=0;stat.theorems=(stat.theorems||0)+1;break}}}
  for(let i=0;i<n;i++){const c=rnd(3)?boolNode():val(0);as.push(rnd(3)?c:mk(0,b.not(c.t),j=>!c.T[j]))}
  if(n)as.push(...shape);
  // the evaluator and the term must agree with the table too
  const all=[...P[0],...P[2],...P[4],...P[8]];
  for(const c of all){for(let j=0;j<3;j++){const i=rnd(N),env={x:BigInt(i&15),y:BigInt(i>>4&15),z:BigInt(i>>8&15)},v=BV.eval(c.t,env);stat.evals=(stat.evals||0)+1;
    if(c.t.w?v!==BigInt(c.T[i]):v!==!!c.T[i]){bug('eval '+show(c.t)+' gives '+v+', table '+c.T[i]);break}}}
  let any=false;for(let i=0;i<N&&!any;i++)any=as.every(c=>c.T[i]);
  const o=OPT(),r=BV.check(as.map(c=>c.t),Object.assign({ms:5000},o));stat.cases++;note(r);
  if(r.why&&r.why.includes('internal'))bug(r.why+' '+as.map(c=>show(c.t)));
  if(r.answer==='unsat'&&any||r.answer==='sat'&&!any)bug(JSON.stringify(o)+' raw='+raw+' said '+r.answer+': '+as.map(c=>show(c.t)).join(' & '));
  if(r.answer==='sat'){const g=k=>Number(Un(4,r.model[k]??0n)),i=(g('x')|g('y')<<4|g('z')<<8)&(N-1);if(!as.every(c=>c.T[i]))bug('model '+as.map(c=>show(c.t)))}
}

/* part div: every a, b at widths 2..5 (so b = 0, b = -1 and the smallest int): the right value must be possible, any other impossible */
if(part==='div'){for(const w of[2,3,4,5])for(let x=-(1<<w-1);x<1<<w-1;x++)for(let y=-(1<<w-1);y<1<<w-1;y++)for(const op of['div','rem']){
  const v=op==='div'?(y===0?(x<0?1:-1):x===-(1<<w-1)&&y===-1?x:Math.trunc(x/y)):(y===0?x:x%y)|0;
  for(const o of[{probe:false},{probe:false,ranges:false},{probe:false,sym:true}]){const b=new BV.Builder(),X=b.var('x',w),Y=b.var('y',w),q=b[op](X,Y),c=k=>b.const(k,w);
    const fx=o.sym?[b.not(b.or(b.slt(X,c(x)),b.slt(c(x),X))),b.not(b.or(b.ult(Y,c(y)),b.ult(c(y),Y))),b.or(b.slt(c(0),Y),b.slt(Y,c(1)))]:[b.eq(X,c(x)),b.eq(Y,c(y))];
    for(const[g,want]of[[b.eq(q,c(v)),'sat'],[b.ne(q,c(v)),'unsat']]){const r=BV.check([...fx,g],o);stat.cases++;note(r);if(r.answer!==want)bug(op+' w'+w+' '+x+','+y+' '+JSON.stringify(o)+' '+r.answer)}}}}

/* part wide: 32/64-bit terms, inputs fixed by assertions; the circuit must equal the BigInt value (and nothing else) */
if(part==='wide')while(performance.now()<end){
  const raw=rnd(2)===0,b=new BV.Builder({raw}),P={0:[],32:[],64:[]};
  const rv=w=>{const k=rnd(6);if(k===0)return A(w,BigInt(pick([0,1,-1,2,10,-7])));if(k===1)return A(w,(1n<<BigInt(w-1))-BigInt(rnd(2)));let x=0n;for(let i=0;i<4;i++)x=x<<16n|BigInt(rnd(65536));return A(w,x)>>BigInt(rnd(w))};
  const put=(w,t,v)=>{const n={t,w,v:w?A(w,v):v};if(t.w!==w)bug('width');P[w].push(n);return n};
  const fix=[],env={};for(const[n,w]of[['a',64],['b',64],['c',32],['d',32]]){const v=rv(w);env[n]=v;const t=b.var(n,w);put(w,t,v);fix.push(b.eq(t,b.const(v,w)))}
  const val=w=>w===0?(P[0].length&&rnd(3)?pick(P[0]):cmp()):rnd(6)?pick(P[w]):(v=>put(w,b.const(v,w),v))(rv(w));
  function cmp(){const w=pick([32,64]),x=val(w),y=val(w),X=x.v,Y=y.v;switch(rnd(6)){case 0:return put(0,b.eq(x.t,y.t),X===Y);case 1:return put(0,b.slt(x.t,y.t),X<Y);case 2:return put(0,b.sge(x.t,y.t),X>=Y);case 3:return put(0,b.ult(x.t,y.t),Un(w,X)<Un(w,Y));case 4:return put(0,b.ugt(x.t,y.t),Un(w,X)>Un(w,Y));default:return put(0,b.toBool(x.t),X!==0n)}}
  let muls=0;const steps=1+rnd(8);let last;
  for(let k=0;k<steps;k++){const w=pick([32,64]),x=val(w),y=val(w),X=x.v,Y=y.v,W=BigInt(w),c=Un(w,Y)%W,u=Un(w,X);
    switch(rnd(20)){
    case 0:last=put(w,b.add(x.t,y.t),X+Y);break;case 1:last=put(w,b.sub(x.t,y.t),X-Y);break;case 2:last=put(w,b.neg(x.t),-X);break;
    case 3:if(muls++<2)last=put(w,b.mul(x.t,y.t),X*Y);break;case 4:if(muls++<2)last=put(w,b.div(x.t,y.t),Y===0n?(X<0n?1n:-1n):X/Y);break;case 5:if(muls++<2)last=put(w,b.rem(x.t,y.t),Y===0n?X:X%Y);break;
    case 6:last=put(w,b.band(x.t,y.t),X&Y);break;case 7:last=put(w,b.bor(x.t,y.t),X|Y);break;case 8:last=put(w,b.bxor(x.t,y.t),X^Y);break;case 9:last=put(w,b.bnot(x.t),~X);break;
    case 10:last=put(w,b.shl(x.t,y.t),u<<c);break;case 11:last=put(w,b.shr_s(x.t,y.t),X>>c);break;case 12:last=put(w,b.shr_u(x.t,y.t),u>>c);break;
    case 13:last=put(w,b.rotl(x.t,y.t),u<<c|u>>(W-c));break;case 14:last=put(w,b.rotr(x.t,y.t),u>>c|u<<(W-c));break;
    case 15:{const z=val(32);last=put(64,b.zext(z.t,64),Un(32,z.v));const q=val(32);last=put(64,b.sext(q.t,64),q.v);break}case 16:{const z=val(64);last=put(32,b.wrap(z.t,32),z.v);break}
    case 17:{const n=pick([8,16,32]);last=put(w,b.sextFrom(x.t,n),A(n,X));break}case 18:{const q=val(0);last=put(w,b.fromBool(q.t,w),q.v?1n:0n);break}
    default:{const q=val(0);last=put(w,b.ite(q.t,x.t,y.t),q.v?X:Y)}}}
  const t=last||val(64),e=b.const(t.v,t.w);
  if(BV.eval(t.t,env)!==t.v)bug('eval '+show(t.t));
  const o=pick([{probe:false},{probe:false,ranges:false}]);o.ms=3000;
  for(const[goal,want]of[[b.not(b.eq(t.t,e)),'unsat'],[b.eq(t.t,e),'sat']]){const r=BV.check([...fix,goal],o);stat.cases++;note(r);
    if(r.answer!=='unknown'&&r.answer!==want||r.why&&r.why.includes('internal'))bug(JSON.stringify(o)+' raw='+raw+' '+r.answer+' '+(r.why||'')+' '+show(t.t)+JSON.stringify(env,(k,v)=>typeof v==='bigint'?String(v):v));}
}

/* part cnf: random clauses against trying all assignments; the proof of each unsat answer is checked */
function cnf(nv,nc){const cs=[];for(let i=0;i<nc;i++){const k=1+rnd(8)?2+rnd(3):1,c=[];for(let j=0;j<k;j++)c.push(2*(1+rnd(nv))+rnd(2));cs.push(c)}return cs}
const flat=cs=>{const o=[];for(const c of cs)o.push(c.length,...c);return Int32Array.from(o)};
const rup=(nv,buf,log)=>{const g=rupCheck(nv,buf,buf.length,log);let r;while(!(r=g.next()).done);return r.value};
if(part==='cnf')while(performance.now()<end){const nv=3+rnd(10),cs=cnf(nv,Math.floor(nv*(2+rnd(5)))),buf=flat(cs);
  let any=false;for(let m=0;m<1<<nv&&!any;m++)any=cs.every(c=>c.some(l=>((m>>(l>>1)-1)&1)!==(l&1)));
  const S=new Sat(nv+1,buf,buf.length,true);S.nextReduce=5+rnd(20);let r;do r=S.run(rnd(2)?Infinity:0,Infinity);while(r===-1);
  stat.cases++;stat[r?'sat':'unsat']++;if(!!r!==any)bug('cnf '+JSON.stringify(cs));
  if(r===1&&!cs.every(c=>c.some(l=>S.val[l]===1)))bug('cnf model');
  if(r===0){if(rup(nv+1,buf,S.log))stat.certified++;else bug('proof rejected '+JSON.stringify(cs))}}

/* part neg: the checker must refuse: a proof for a satisfiable set, and logs with a literal dropped are never accepted on a satisfiable set */
if(part==='neg'){stat.refused=0;while(performance.now()<end){const nv=6+rnd(8),cs=cnf(nv,Math.floor(nv*5)),buf=flat(cs),S=new Sat(nv+1,buf,buf.length,true);
  if(S.run(Infinity,Infinity)!==0)continue;let sub=cs.slice();
  // drop clauses until satisfiable, keep the now wrong proof
  for(;;){sub.splice(rnd(sub.length),1);const B=flat(sub),Z=new Sat(nv+1,B,B.length,false);if(Z.run(Infinity,Infinity)===1){stat.cases++;if(rup(nv+1,B,S.log.concat([[2],[3]])))bug('checker accepted a wrong proof');else stat.refused++;break}}}}
console.log(part,'seed',seed,JSON.stringify(stat));
process.exit(stat.bugs?1:0);

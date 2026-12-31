// Neural inference. Weights, motion variants and optional layout settings are external.
import {typography} from './typography.mjs';
const {pairs}=typography;
"use strict";
// Float32 reference weights and the same stochastic stream as the Python writer.
const seq=(n,f)=>Array.from({length:n},(_,i)=>f(i)), clamp=(x,a,b)=>Math.max(a,Math.min(b,x)), f32=Math.fround;
function join(...xs){
 const out=new Float32Array(xs.reduce((a,x)=>a+x.length,0));let i=0;
 for(const x of xs){out.set(x,i);i+=x.length}
 return out
}
function mv(A,x,b=null,limit=null,start=0){
 const n=x.length, m=limit==null?(b?b.length:A.length/n):limit;
 const y=new Float32Array(m);let k=start*n;
 for(let i=0;i<m;i++){
  let t=b?b[i+start]:0;
  for(let j=0;j<n;j++)t+=A[k++]*x[j];
  y[i]=t
 }
 return y
}
function norm(z,g,b){
 let mu=0,sd=0;for(let y of z)mu+=y;mu/=z.length;
 for(let y of z)sd+=(y-mu)*(y-mu);sd=Math.sqrt(sd/z.length+1.e-5);
 return z.map((y,i)=>(y-mu)/sd*g[i]+b[i])
}
const argmax=x=>{let best=0;for(let j=1;j<x.length;j++)if(x[j]>x[best])best=j;return best};
const sig=x=>1/(1+Math.exp(-x)),act=x=>x*sig(x);
function repeatNoise(r,n,d,decay){
 let y=seq(n,i=>Float32Array.from(seq(d,j=>r.gauss())));let c=f32(Math.sqrt(1.-decay*decay));
 for(let i=1;i<n;i++)for(let j=0;j<d;j++)y[i][j]=c*y[i][j]+decay*y[i-1][j];
 return y
}
class Variation{
 constructor(seed){this.x=seed>>>0;this.spare=null}
 uniform(){
  this.x=(this.x+0x6D2B79F5)>>>0;let q=this.x;
  q=Math.imul(q^(q>>>15),1|q);q^=q+Math.imul(q^(q>>>7),61|q);
  return (((q^(q>>>14))>>>0)+.5)/4294967296
 }
 gauss(){
  if(this.spare!==null){const q=this.spare;this.spare=null;return q}
  const a=Math.sqrt(-2*Math.log(this.uniform())),b=2*Math.PI*this.uniform();
  this.spare=a*Math.sin(b);return a*Math.cos(b)
 }
 gumbel(){return -Math.log(-Math.log(this.uniform()))}
}
function splitWeights(info,all){
 const w=Object.create(null);
 for(let [key,[i,n]] of Object.entries(info))w[key]=all.subarray(i,i+n);
 return w
}
function gru(xs,w,key){
 const n=xs.length,y=[];
 for(const tail of ["","_reverse"]){
  const at=p=>w[key+"."+p+"_l0"+tail];
  const ih=at("weight_ih"),hh=at("weight_hh"),b0=at("bias_ih"),b1=at("bias_hh"),d=b0.length/3;
  let state=new Float32Array(d);
  for(let i=0;i<n;i++){
   const j=tail?n-i-1:i;
   const inp=mv(ih,xs[j],b0),rec=mv(hh,state,b1),s=new Float32Array(d);
   for(let k=0;k<d;k++){
    const reset=sig(inp[k]+rec[k]),gate=sig(inp[k+d]+rec[k+d]);
    const u=Math.tanh(inp[k+d*2]+reset*rec[k+d*2]);
    s[k]=u+gate*(state[k]-u)
   }
   state=s;y[j]=tail?join(y[j],s):s
  }
 }
 return y
}
function simplify(a,tol=.0055){
 if(tol<=0)return a.slice();const n=a.length/3, sel=new Uint8Array(n);sel[0]=sel[n-1]=1;
 const stack=[0,n-1];
 while(stack.length){
  const b=stack.pop(),i=stack.pop();if(b<=i+1)continue;
  const x=a[3*i],y=a[3*i+1],z=a[3*i+2], u=a[b*3]-x,v=a[b*3+1]-y,w=(a[b*3+2]-z)*.5,dd=Math.max(1e-10,u*u+v*v+w*w);
  let best=-1,max=tol*tol;
  for(let h=i+1;h<b;h++){
   let dx=a[h*3]-x,dy=a[h*3+1]-y,dz=(a[h*3+2]-z)*.5;
   const r=clamp((dx*u+dy*v+dz*w)/dd,0,1);
   dx-=r*u;dy-=r*v;dz-=r*w;
   const error=dx*dx+dy*dy+dz*dz;
   if(error>max){max=error;best=h}
  }
  if(best>=0){sel[best]=1;stack.push(i,best,best,b)}
 }
 const out=[];
 for(let j=0;j<n;j++)if(sel[j])out.push(a[3*j],a[3*j+1],a[3*j+2]);
 return new Float32Array(out)
}
function bounds(ops,pen=true){
 let l=Infinity,r=-Infinity,t=Infinity,b=-Infinity;
 for(const a of ops)for(let k=0;k<a.length;k+=3){
  const rad=pen?a[k+2]/2:0;
  l=Math.min(l,a[k]-rad);r=Math.max(r,a[k]+rad);t=Math.min(t,a[k+1]-rad);b=Math.max(b,a[k+1]+rad)
 }
 return {l,r,t,b,w:r-l,h:b-t}
}
function features(q,j,n){
 let L=0,mu=0,mx=0,my=0,v=0;
 for(let i=0;i<q.length;i+=3){
  mx+=q[i];my+=q[i+1];mu+=q[i+2];
  if(i)L+=Math.hypot(q[i]-q[i-3],q[i+1]-q[i-2])
 }
 mu/=65;for(let i=2;i<q.length;i+=3)v+=(q[i]-mu)**2;
 const vals=[];
 for(let t=0;t<=64;t+=16)vals.push(2.2*q[t*3],2.2*q[t*3+1]);
 const box=bounds([q],false);
 vals.push(2*mx/65,2*my/65,(q[192]-q[0])*1.4,(q[193]-q[1])*1.4,box.w*1.6,box.h*1.6,L*.75,
  (q[15]-q[0])*3,(q[16]-q[1])*3,(q[192]-q[177])*3,(q[193]-q[178])*3,Math.sqrt(v/65)*20,
  j/Math.max(1,n-1),1/n,+!j,+(j===n-1));
 return Float32Array.from(vals,x=>clamp(x,-3,3))
}
const coef=seq(65,t=>Float32Array.from(seq(6,j=>Math.cos(Math.PI*(t+.5)*j/65))));
const scales=[.052,.05,.036,.029,.022,.018];
class InkNetwork{
 constructor(w,words){
  this.w=w;this.words=words;this.idx=new Map(words.map((c,i)=>[c,i]));this.cache=new Map;
 }
 fc(x,k,limit=null){return mv(this.w[k+".weight"],x,this.w[k+".bias"],limit)}
 ff(x,k){return this.fc(this.fc(x,k+".0").map(act),k+".2")}
 get(key,index,stride){return this.w[key].subarray(index*stride,(index+1)*stride)}
 priorIndex(id,k){return (id*8+k)}
 predict(id,k){
  const code=id*8+k, W=this.w;
  if(this.cache.has(code))return this.cache.get(code);
  if(!W.active[code])throw Error("该字没有此写法");
  let x=join(this.get("token.weight",id,192),this.get("variant.weight",k,64));
  for(const j of [0,3]){
   const t="mix."+(j+1);
   x=norm(this.fc(x,"mix."+j),W[t+".weight"],W[t+".bias"]).map(act)
  }
  const n=argmax(this.fc(x,"termination"))+1;
  if(n!==W.plan[code*2+1])throw Error("运动组数校验失败");
  const base=this.fc(x,"plans",n*64),scale=W.scale,A=W.basis;
  const strokes=seq(n,j=>{
   const raw=this.ff(base.subarray(j*64,j*64+64),"dynamics");
   for(let i=0;i<195;i++)raw[i]*=scale[i];
   let at=0;const p=new Float32Array(195);
   for(let t=0;t<65;t++){
    let x=0,y=0,r=0;
    for(let i=0;i<195;i+=3){const a=A[at++];x+=a*raw[i];y+=a*raw[i+1];r+=a*raw[i+2]}
    p[t*3]=x;p[t*3+1]=y;p[t*3+2]=clamp(r*.5+.091,.026,.2)
   }
   return p
  });
  const geo=strokes.map((q,i)=>features(q,i,n)),result={geo,strokes,n};
  this.cache.set(code,result);return result
 }
 line(text,seed=17,style="natural",options={}){
  const W=this.w,ids=[],letters=[],spaces=[],offsets=[];let blank=0,idx=0;
  for(const c of text){
   if(/\s/u.test(c))blank+=(c==="　"?.9:c==="\t"?1.4:.35);
   else{
    if(!this.idx.has(c))throw Error("字库暂未覆盖 "+c);
    ids.push(this.idx.get(c));letters.push(c);spaces.push(blank);offsets.push(idx);blank=0;
   }
   idx+=c.length
  }
  const n=ids.length;if(!n)throw Error("这一行没有文字");
  const r=new Variation(seed),er=new Variation(seed^0x91C53BE1);
  const strength=options.strength??1;
  const level=({natural:.72,neat:.27,lively:1.05}[style]||0)*strength,temp=({natural:.76,neat:.32,lively:1.02}[style]||0)*strength;
  const stylevec=mv(W.stylechol,seq(5,j=>r.gauss())).map((x,j)=>W.styleavg[j]+x*level*.56);
  if(style==="neat"){stylevec[0]+=.6;stylevec[3]+=.42}
  if(style==="lively")stylevec[3]-=.49;
  const X=ids.map((id,i)=>join(this.get("static",id,22),[Math.exp(-i),Math.exp(i-n+1),n===1?0:2*i/(n-1)-1,Math.min(1,n/16)],stylevec));
  const lang=gru(X,W,"lang"),picked=[],motion=[],features=[],details=[],probs=[],ord=[];
  for(let i=0;i<n;i++){
   const id=ids[i],scores=seq(8,k=>{
    const p=W.prior[id*8+k];
    if(!p)return -10000;
    const z=this.ff(join(lang[i],this.get("variant",id*8+k,18)),"choice")[0];
    return Math.log(Math.max(1.e-8,p))+(style==="core"?0:1.024*Math.tanh(z))
   });
   let choice=argmax(temp>0?scores.map(s=>s+temp*r.gumbel()):scores);
   const override=options.overrides?.[offsets[i]];
   if(Number.isInteger(override?.mode)&&W.active[id*8+override.mode])choice=override.mode;
   probs.push(scores);picked.push(choice);details.push(this.get("variant",id*8+choice,18));
   const obj=this.predict(id,choice);motion.push(obj);
   for(const g of obj.geo){ord.push(i);features.push(g)}
  }
  const lout=gru(X.map((f,i)=>join(f,lang[i],details[i])),W,"layout");
  const controls=[],local=[];
  for(let i=0;i<n;i++){
   const s=join(lout[i],details[i]);
   controls.push(this.ff(s,"controls"));local.push(this.ff(s,"local"))
  }
  const z=repeatNoise(r,n,8,.29),eps=repeatNoise(er,n,3,.12),par=repeatNoise(r,n,5,.32);
  for(let i=0;i<n;i++){
   const ov=options.overrides?.[offsets[i]];
   if(ov?.variation){
    const rv=new Variation(ov.variation);
    for(const arr of [z[i],eps[i],par[i]])for(let k=0;k<arr.length;k++)arr[k]=rv.gauss()
   }
   z[i]=z[i].map(y=>y*.78*level)
  }
  const mctx=gru(features.map((q,j)=>join(q,z[ord[j]],local[ord[j]])),W,"stroke");
  const fields=features.map((q,j)=>this.ff(join(mctx[j],q,z[ord[j]]),"emit"));
  let objects=0,penPrev=0,running=0,prevWidth=0,gap=0;
  const glyphs=[];
  for(let i=0;i<n;i++){
   const a=motion[i],id=ids[i],code=id*8+picked[i],start=W.start[W.plan[code*2]];
   const p=a.strokes.map((base,j)=>{
    const s=base.slice(),u=fields[objects++],c=new Float32Array(12);
    for(let z=0;z<3;z++){
     const f=clamp(eps[i][z],-1.85,1.85),off=(start+j)*36+z*12;
     for(let h=0;h<12;h++)c[h]+=W.field[off+h]*f
    }
    for(let t=0;t<65;t++){
     const d=coef[t];
     for(let h=0;h<2;h++){
      let affine=0,resid=0;
      for(let l=0;l<6;l++){affine+=d[l]*u[l*2+h]*scales[l];resid+=d[l]*c[l*2+h]}
      const bend=(style==="core"||style==="layout"||style==="mode")?0:.093*Math.tanh(affine/.093)*.78;
      s[3*t+h]+=bend+.102*Math.tanh(resid/.102)*(level*.85)
     }
    }
    return s
   });
   const pc=controls[i];
   let pars=seq(5,h=>(Math.tanh(pc[h]/2.6)*2.6+par[i][h]*clamp(.093+1.5*sig(pc[h+5]),.10,1.25)*[.59,.58,.65,.32,.59][h]*level)*W.scales[h]+W.means[h]);
   if(style==="core"||style==="mode")pars=[0,0,0,.097,.205];
   const shift=W.cy[id]+clamp(pars[2],-.28,.28),pen=clamp(pars[3],.052,.155);
   const b=bounds(p,false),mx=(b.l+b.r)/2,my=(b.t+b.b)/2;
   const grow=(v,ctl)=>clamp(((v+.12)*Math.exp(clamp(ctl,-.21,.23))-.12)/Math.max(v,.001),.80,1.23);
   const sx=grow(b.w,pars[0]),sy=grow(b.h,pars[1]),width=b.w*sx;
   const dx=(i===0?width*.5:Math.max(.16,.5*(width+prevWidth)+Math.max(gap,.25*(penPrev+pen))+(options.spacing??0)))+spaces[i];
   running+=dx;prevWidth=width;penPrev=pen;
   gap=clamp(pars[4],-.07,.62)+(style==="neat"?.032:0);
   for(const s of p)for(let j=0;j<s.length;j+=3){
    s[j]=(s[j]-mx)*sx+running;s[j+1]=(s[j+1]-my)*sy+shift;
    s[j+2]=clamp(s[j+2]*pen/.091,.024,.184)*(options.thickness??1)
   }
   const pp=p.map(s=>simplify(s,options.tol??.0055));
   glyphs.push({id,char:letters[i],k:picked[i],index:offsets[i],n:a.n,x:running,y:shift,ops:pp,box:bounds(pp)})
  }
  return {glyphs,right:running+prevWidth*.5+blank,leading:spaces[0],trailing:blank,text,style,seed}
 }
}


// Split profiles preserve the original vocabulary indices and use a second decoder for additions.
class InheritedNetwork extends InkNetwork {
 constructor(w,words){
  super(w,words);
  this.prefix=w.originalSize[0];
  const more=Object.create(null);
  for(const [k,v] of Object.entries(w)){
   if(k.startsWith('extra.'))more[k.slice(6)]=v;
  }
  this.attachment=new InkNetwork(more,words.slice(this.prefix));
 }
 predict(id,k){
  return id<this.prefix?super.predict(id,k):this.attachment.predict(id-this.prefix,k);
 }
}
"use strict";
// The original model and optional structural data use disjoint indices.
function bytesFrom64(s){
 const b=atob(s),p=new Uint8Array(b.length);
 for(let i=0;i<b.length;i++)p[i]=b.charCodeAt(i);
 return p.buffer
}
class ExtendedNetwork extends InheritedNetwork{
 constructor(w,words,data){
  super(w,words);
  this.base=words.length;
  const keys=Array.from(data.codes),b=this.base;
  const xy=new Int16Array(bytesFrom64(data.xy)),counts=new Uint8Array(bytesFrom64(data.count)),stats=new Float32Array(bytesFrom64(data.stat));
  const rows=keys.length;
  this.styles={xy,counts,offsets:new Int32Array(rows+1)};
  if(counts.length!==rows||stats.length!==rows*13)throw Error("结构包不完整");
  for(const [name,stride]of Object.entries({static:22,variant:8*18,prior:8,plan:16,cy:1,active:8})){
   const old=w[name];const all=new Float32Array((b+rows)*stride);all.set(old);w[name]=all
  }
  const pad=w.start.length-1;
  const field=new Float32Array(w.field.length+40*36);field.set(w.field);w.field=field;
  let tot=0;
  for(let i=0;i<rows;i++){
   const id=i+b;
   if(this.idx.has(keys[i]))throw Error("增补字表有重复");
   this.idx.set(keys[i],id);this.styles.offsets[i]=tot;tot+=counts[i];
   const d=stats.subarray(i*13,i*13+13);
   w.static[id*22]=1;w.static.set(d,id*22+6);w.static[id*22+21]=.125;
   w.variant.set(d,id*8*18);w.variant[id*8*18+17]=.8;
   w.plan[id*16]=pad;w.plan[id*16+1]=counts[i];
   w.active[id*8]=1;w.prior[id*8]=1
  }
  this.styles.offsets[rows]=tot;
  if(xy.length!==tot*34)throw Error("结构轨迹长度不符")
 }
 predict(id,k){
  if(id<this.base)return super.predict(id,k);
  if(this.cache.has(id*8))return this.cache.get(id*8);
  const i=id-this.base,src=this.styles,off=src.offsets[i],n=src.counts[i];
  const width=.104*.091/.102*Math.pow(8/Math.max(8,n),.43);
  const strokes=seq(n,j=>{
   const base=(off+j)*34,p=new Float32Array(195);
   for(let t=0;t<=64;t++){
    const s=t/4,l=Math.floor(s),f=s-l;
    for(let a=0;a<2;a++)p[t*3+a]=((1-f)*src.xy[base+l*2+a]+f*src.xy[base+Math.min(l+1,16)*2+a])/24576;
    p[t*3+2]=width*(.92+.08*Math.sin(Math.PI*t/64)+.03*t/64)
   }
   return p
  });
  const v={n,strokes,geo:strokes.map((p,i)=>features(p,i,n))};
  this.cache.set(id*8,v);return v
 }
}

// Optional movement priors are supplied by the selected local profile.
function revise14(net,run,opts,seed){
 const variants=net.personalVariants;
 const list=run.glyphs, index=net.idx;
 if(!list.some(g=>!g.hand && variants[g.char]))return run;
 const before=net.predict,mode=[],reset=new Variation(seed^0xa76c19ef);
 const settings={spacing:opts.spacing,thickness:opts.thickness};
 let j=0;const names=[];
 for(const g of list){
  const q=variants[g.char];const val=g.hand||!q?null:q[opts.style==='neat'?0:Math.floor(reset.uniform()*q.length)];
  mode.push(val);names.push(g.hand?'本':g.char)
 }
 net.predict=function(id,k){
  const source=mode[j++];
  if(!source)return before.call(net,id,k);
  const strokes=source.map(a=>Float32Array.from(a)),n=strokes.length;
  return {strokes,n,geo:strokes.map((s,z)=>features(s,z,n))}
 };
 let alt;
 try{alt=net.line(names.join(""),seed,opts.style,settings)}finally{delete net.predict}
 const med=a=>{a.sort((a,b)=>a-b);return a.length?a[Math.floor(a.length/2)]:.098*(opts.thickness??1)};
 const ws=g=>med(g.ops.flatMap(a=>Array.from(a).filter((x,i)=>i%3===2)));
 const known=list.filter(t=>t.id<net.base&&!t.hand&&/[㐀-鿿]/u.test(t.char));
 const nominal=med(known.map(ws));
 for(let i=0;i<list.length;i++){
  let x=list[i];if(!mode[i]||!x||x.hand)continue;
  const y=alt.glyphs[i],a=x.box,b=y.box;
  const center=(a.l+a.r)*.5,mid=(a.t+a.b)*.5;
  let t=clamp(.46*ws(y)+.54*nominal,.070*(opts.thickness??1),.135*(opts.thickness??1));
  t*=Math.pow(8/Math.max(y.n,8),.33);
  const alpha=clamp(t/Math.max(.015,ws(y)),.7,1.55);
  const budget=Math.min(a.w+.096,1.22*a.w);
  const sx=clamp((.27*a.w+.73*b.w)/b.w,.65,1.18);
  const sy=clamp((.43*a.h+.57*b.h)/b.h,.78,1.25);
  const around=(b.l+b.r)/2,off=(b.t+b.b)/2;
  const p=y.ops.map(op=>op.slice());
  for(const op of p)for(let k=0;k<op.length;k+=3){
   op[k]=(op[k]-around)*sx;op[k+1]=(op[k+1]-off)*sy;op[k+2]*=alpha
  }
  const bb=bounds(p);
  for(const op of p)for(let k=0;k<op.length;k+=3){
   op[k]=center+op[k]*Math.min(1,budget/bb.w);op[k+1]=mid+op[k+1]*Math.min(1,(a.h+.10)/bb.h)
  }
  const bb2=bounds(p),shift=i===0?Math.max(0,a.l-bb2.l):i===list.length-1?Math.min(0,a.r-bb2.r):0;for(const op of p)for(let h=0;h<op.length;h+=3)op[h]+=shift;x.ops=p;x.n=p.length;x.box=bounds(p)
 }
 run.ink=bounds(list.flatMap(t=>t.ops));
 return run
}

// Keep a fixed origin while sampling,
// then place glyphs horizontally. This prevents floating-point differences
// in point simplification when only the spacing slider changes.
const TRACE_ORIGIN_SPACING=typography.origin;
// Horizontal placement in units of nominal writing height. The existing network
// chooses each variant and the shape of every stroke before this step.
function glyphRole(c){
 if(/[㐀-鿿]/u.test(c))return "han";
 if(/[a-zA-ZĀΑ-ω]/u.test(c))return "letter";
 if(/[0-9]/.test(c))return "number";
 if("([{（【⌈".includes(c))return "open";
 if(")]}）】⌉".includes(c))return "close";
 if("=≈≠≡≤≥<>∈∉∝∼⇒⇔→↔⊂⊆".includes(c))return "relation";
 if("+-−±×÷*/∪∩∘∧∨⊕·".includes(c))return "operator";
 if("′'″".includes(c))return "prime";
 if("ˣʰʸᵀᵃᵏᵐᵛᵢᵧⱼ⁰¹²³⁴⁵⁶⁷⁸⁹ⁱ⁺⁻⁽⁾ⁿ₀₁₂₃₄₅₆₇₈₉₊₋₌₍₎ₓₘₚₛₖₙ°".includes(c))return "script";
 if(",.，。！、？：；:;?!".includes(c))return "point";
 return "misc";
}
function pairSpace(a,b,prev,next,chars,pred,opts){
 const u=glyphRole(a),v=glyphRole(b),letter=u==='letter',isL=v==='letter';
 const sp=opts.spacing??0, adj=opts.latinSpacing??0;
 const ascii=chars[0]===' ',blank=ascii?.35:0;
 const extra=Array.from(chars).reduce((g,ch)=>g+(ch==="　"?.9:ch==="\t"?1.4:.35),0)-blank;
 const bare=pred-blank-extra-sp;
 const relation=u==='relation'||v==='relation',arith=u==='operator'||v==='operator';
 const leftAtom=letter||u==='number'||u==='script',rightAtom=isL||v==='number';
 const latin=(base,mid,weight,min,max,add=1)=>{
  // Keep some of the writer's local fluctuation. Respect intentional multiple spaces.
  let local=clamp(base+weight*(bare-mid),min,max);
  return extra+Math.max(.012,local+sp*.34+adj*add)
 };
 const bridge=(base,mid)=>extra+Math.max(.06,base+clamp((bare-mid)*.52,-.115,.15)+.68*sp+.48*adj);
 if(u==='han'||v==='han'){
  const other=u==='han'?v:u;
  if(other==='han')return sp<0?pred:Math.max(.027,pred);
  if(other==='point'||other==='misc')return pred;
  const before=u==='han';
  let h=before?pairs.hanEdge[0]:pairs.hanEdge[1];
  if(ascii)h+=.044;
  if(other==='open'||other==='close')h-=.035;
  return bridge(h,before?pairs.hanEdge[2]:pairs.hanEdge[3]);
 }
 if(u==='point'||v==='point'){
  if(u==='point'&&v==='point')return pred;
  if(u==='point'&&a===','&&rightAtom&&(!ascii||v==='number'||!/[a-zA-Z]/.test(next||'')))
   return latin(pairs.comma[ascii?0:1],...pairs.comma.slice(2));
  if((a==='.'||b==='.') && (u==='number'||v==='number') && !ascii)return latin(...pairs.decimal);
  if(u==='point'&&ascii)return bridge(...pairs.pause);
  if(v==='point'&&(leftAtom||u==='close'))return latin(pairs.punctuation[b===','?0:1],...pairs.punctuation.slice(2));
  return pred;
 }
 if(relation){
  let base=pairs.relation[u==='relation'?0:1];
  if(u==='close')base=pairs.relation[2];
  if(u==='relation'&&v==='number')base=pairs.relation[3];
  if(a==='∈'||b==='∈'||a==='∉'||b==='∉')base=pairs.relation[4];
  return latin(base+(ascii?pairs.relation[5]:0),pairs.relation[u==='relation'?6:7],...pairs.relation.slice(8));
 }
 if(arith){
  const minus=a==='−'||b==='−';
  const divide=a==='/'||b==='/';
  let z=pairs.arithmetic[divide?0:u==='operator'?1:2];
  if(minus)z+=pairs.arithmetic[3];
  return latin(z+(ascii?pairs.arithmetic[4]:0),...pairs.arithmetic.slice(5));
 }
 if((leftAtom||u==='close')&&v==='prime'||v==='script'&&(leftAtom||u==='close')){
  if(ascii)return bridge(...pairs.superscriptSpace);
  return latin(pairs.superscript[v==='prime'?0:1],...pairs.superscript.slice(2))
 }
 if(u==='prime'&&v==='open')return latin(...pairs.primeBracket);
 if(u==='prime'&&isL&&!ascii)return latin(...pairs.primeLetter);
 if(u==='prime'&&v==='prime')return latin(...pairs.doublePrime);
 if(letter&&v==='open'&&!ascii)return latin(typography.functionGaps[a]??pairs.functionCall[0],...pairs.functionCall.slice(1));
 if(u==='open'||v==='close'){
  let base=pairs.bracket[u==='open'?0:1];
  if(u==='number'||v==='number')base+=pairs.bracket[2];
  base+=typography.bracketOffsets[a]??typography.bracketOffsets[b]??0;
  return latin(base,...pairs.bracket.slice(3));
 }
 if(u==='close'&&v==='open')return latin(pairs.bracketPair[ascii?0:1],...pairs.bracketPair.slice(2));
 if(ascii&&leftAtom&&rightAtom)return bridge(...pairs.word);
 if(leftAtom&&rightAtom){
  if(u==='number'&&v==='number')return latin(...pairs.numbers);
  if(u==='script')return latin(...pairs.afterScript);
  if(!letter||!isL)return latin(...pairs.mixed);
  const lower=/[a-z]/.test(a)&&/[a-z]/.test(b);
  const upper=/[A-Z]/.test(a)&&/[A-Z]/.test(b);
  return latin(pairs.alpha[lower?0:upper?1:2],...pairs.alpha.slice(3))
 }
 if(letter&&v==='open'&&ascii&&(!prev||!/[a-zA-Z]/.test(prev)))return latin(...pairs.spacedBracket);
 if(u==='close'&&rightAtom&&!ascii)return latin(...pairs.afterBracket);
 return pred;
}
function adjustPairs(glyphs,source,offset,opts){
 if(!opts.smartSpacing||glyphs.length<2)return 0;
 let shift=0;
 const moves=[0],profiles=new Map();
 for(let i=1;i<glyphs.length;i++){
  const a=glyphs[i-1],b=glyphs[i],raw=b.box.l-a.box.r;
  const spaces=source.slice(a.index-offset+a.char.length,b.index-offset);
  const predicted=raw+(opts.spacing??0)-TRACE_ORIGIN_SPACING;
  let q=pairSpace(a.char,b.char,glyphs[i-2]?.char,glyphs[i+1]?.char,spaces,predicted,opts);
  if(!spaces&&!a.hand&&!b.hand)q=opticalGap(a,b,q,profiles);
  shift+=q-raw;moves.push(shift);
 }
 for(let i=1;i<glyphs.length;i++){
  const g=glyphs[i],dx=moves[i];if(Math.abs(dx)<1.e-8)continue;
  g.x+=dx;
  for(const op of g.ops)for(let j=0;j<op.length;j+=3)op[j]+=dx;
  g.box=bounds(g.ops)
 }
 return shift
}

// Conservative ink profiles. A segment is enclosed by sweeping a square as wide
// as its thicker endpoint along its centre line. Each band spans 1/64 of a unit.
function penBands(g){
 const step=64,lo=Math.floor(g.box.t*step)-2,hi=Math.ceil(g.box.b*step)+2;
 const l=new Float64Array(hi-lo+1).fill(Infinity),r=new Float64Array(hi-lo+1).fill(-Infinity);
 for(const op of g.ops)for(let k=0;k<op.length;k+=3){
  const old=k===0?0:k-3;
  const x=op[old],y=op[old+1],u=op[k],v=op[k+1];
  const rad=Math.max(op[old+2],op[k+2])*.5;
  const first=Math.floor(step*(Math.min(y,v)-rad)),last=Math.floor(step*(Math.max(y,v)+rad));
  const dy=v-y,dx=u-x;
  for(let j=Math.max(lo,first);j<=Math.min(hi,last);j++){
   let a=x,b=u;
   if(Math.abs(dy)>1e-7){
    a=x+clamp((j/step-rad-y)/dy,0,1)*dx;
    b=x+clamp(((j+1)/step+rad-y)/dy,0,1)*dx
   }
   const z=j-lo;l[z]=Math.min(l[z],a-rad,b-rad);r[z]=Math.max(r[z],a+rad,b+rad)
  }
 }
 return {l,r,lo,hi}
}
function opticalGap(a,b,desired,stack){
 const u=a.char,v=b.char,word=/^[A-Za-z]{2}$/.test(u+v);
 const coef=/^[0-9][a-z]$/.test(u+v);
 const inside=/^(?:[a-zA-Z][(]|[(][a-zA-Z]|[a-zA-Z][)])$/.test(u+v);
 if(!word&&!coef&&!inside)return desired;
 const profile=g=>{if(!stack.has(g))stack.set(g,penBands(g));return stack.get(g)};
 const x=profile(a),y=profile(b);
 let slack=.14;
 for(let i=Math.max(x.lo,y.lo);i<=Math.min(x.hi,y.hi);i++){
  const w=a.box.r-x.r[i-x.lo]+y.l[i-y.lo]-b.box.l;
  if(w<slack)slack=w
 }
 if(slack<=.008)return desired;
 const lower=word&&/[a-z]/.test(u+v);
 let take=lower?Math.min(.080,slack*.8):word?Math.min(.040,slack*.44):
   coef?Math.min(.032,slack*.42):Math.min(.023,slack*.22);
 return Math.max(.012-slack, desired-take);
}

// Breaks are positions in the original Unicode sequence, never in a copy
// with collapsed spaces. Keep short function calls and interval notation intact.
function renderRun(net,string,off,seed,opts){
 const remap={},custom=opts.custom??{},ov=opts.edits??{};
 let proxy="",original=0;const lookup=[];
 for(const c of string){
  const hand=Object.hasOwn(custom,c);
  if(!/\s/u.test(c)){
   const pos=off+original;
   lookup.push({index:pos,c,hand});
   if(!hand&&ov[pos])remap[proxy.length]=ov[pos]
  }
  proxy+=hand?"本":c;original+=c.length
 }
 if(!lookup.length)return {glyphs:[],span:0,ink:{l:0,t:0,b:0,r:0}};
 const r=net.line(proxy,seed,opts.style,{spacing:opts.smartSpacing?TRACE_ORIGIN_SPACING:opts.spacing,thickness:opts.thickness,overrides:remap,strength:opts.variation});
 let carry=0;
 for(let j=0;j<r.glyphs.length;j++){
  const g=r.glyphs[j],ref=lookup[j];g.index=ref.index;g.char=ref.c;g.hand=ref.hand;
  if(ref.hand){
   const part=custom[ref.c].map(p=>Float32Array.from(p));const b=bounds(part);
   const widthChange=b.w-g.box.w;
   g.ops=part;for(const a of part)for(let t=0;t<a.length;t+=3){a[t]+=g.x+widthChange/2;a[t+1]+=g.y;a[t+2]*=opts.thickness}
   g.n=g.ops.length;g.k=-1;g.x+=widthChange/2;
   for(const a of g.ops)for(let t=0;t<a.length;t+=3)a[t]+=carry;
   g.x+=carry;carry+=widthChange
  }else if(carry!==0){
   for(const a of g.ops)for(let t=0;t<a.length;t+=3)a[t]+=carry;
   g.x+=carry
  }
  if(carry!==0||ref.hand)g.box=bounds(g.ops)
 }
 carry+=adjustPairs(r.glyphs,string,off,opts);
 const box=bounds(r.glyphs.flatMap(g=>g.ops));
 return {glyphs:r.glyphs,span:Math.max(box.r+r.trailing,r.right+carry)-Math.min(box.l,0),ink:box}
}

export { ExtendedNetwork, splitWeights, bounds, glyphRole, renderRun, revise14 };

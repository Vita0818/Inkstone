import {typography} from './typography.mjs';
import {bounds} from './kernel14.mjs';
import {clamp,han} from './base.mjs';

export const midpoint = b => (b.t+b.b)/2;
export function transform(p,x,y,sx=1,sy=sx,sp=sx){
  return {...p,x:p.x*sx+x,y:p.y*sy+y,sx:p.sx*sx,sy:p.sy*sy,sp:p.sp*sp,
    bb:[p.bb[0]*sx+x,p.bb[1]*sy+y,p.bb[2]*sx+x,p.bb[3]*sy+y]};
}
export function shifted(b,x,y,sx=1,sy=sx,sp=sx){
 return b.draw.map(p=>transform(p,x,y,sx,sy,sp));
}
export function box(draw,first,last=first,w0=0){
 if(!draw.length)return {w:w0,t:0,b:0,h:0,first,last,draw};
 let l=Infinity,t=Infinity,b=-Infinity,r=-Infinity;
 for(const {bb:u} of draw){l=Math.min(l,u[0]);t=Math.min(t,u[1]);r=Math.max(r,u[2]);b=Math.max(b,u[3]);}
 return {w:r-l,t,b,h:b-t,first,last,draw:l===0?draw:draw.map(v=>transform(v,-l,0))};
}
export function resize(b,s,sy=s,sp=s){
 return {w:b.w*s,h:b.h*sy,t:b.t*sy,b:b.b*sy,first:b.first,last:b.last,draw:shifted(b,0,0,s,sy,sp)};
}
export function stroke(ops,color,meta={}){
 const b=bounds(ops);
 return {ops,color,x:0,y:0,sx:1,sy:1,sp:1,bb:[b.l,b.t,b.r,b.b],...meta};
}
export function rule(points,color,width=.056,role='rule'){
 return stroke([points.flatMap(([x,y])=>[x,y,width])],color,{role});
}
const special=new Map(Object.entries({'≃':'≈','；':'，','–':'−','—':'−','《':'<','》':'>','÷':'−','…':'…',
 '「':'[','」':']','【':'[','】':']','‘':"'",'’':"'",'‐':'−','−':'−','～':'∼','。':'。','√':'√','_':'−',
 '‖':'|','‵':"'",'∥':'|','⟨':'<','⟩':'>','ℓ':'l','ϕ':'φ','ϵ':'ε','ϑ':'θ','∓':'±','\\':'/','∏':'Π',
 '⊥':'⊥','⋮':'⋮','∝':'∝','∧':'∧','#':'#','^':'^','$':'S','%':'%'}));
const marks={'√':[[[0,.09],[.14,.046],[.255,.39],[.508,-.43],[.77,-.43]]],
 '⊥':[[[0,.31],[.725,.31]],[[.35,.31],[.352,-.4]]],
 '⋮':[[[0,-.26],[.002,-.255]],[[0,0],[.002,.005]],[[0,.26],[.002,.265]]],
 '#':[[[.225,-.4],[.081,.36]],[[.532,-.388],[.39,.36]],[[.036,-.16],[.69,-.186]],[[0,.149],[.668,.126]]],
 '^':[[[0,.04],[.165,-.132],[.35,.047]]]};
export function classify(c,model,samples){
 if(samples.has(c))return {src:'sample',proxy:model.net.idx.has(c)?c:(han(c)?'本':'x')};
 const cls=model.classify(c);
 if(cls!=='missing')return {src:cls,proxy:c};
 if(special.has(c)&& (model.net.idx.has(special.get(c))||marks[c]))return {src:'symbol',proxy:marks[c]?'−':special.get(c)};
 return {src:'missing',proxy:null};
}
function normalized(g,c,i,opts){
 const {w,h,l,r,t,b}=g.box,cx=(r+l)/2,cy=(t+b)/2;
 let W=w,H=h,Y=cy,pen=1;
 let ops=g.ops.map(op=>Array.from(op));
 if(marks[c])return marks[c].map(ps=>ps.flatMap(([x,y])=>[x,y,.082*opts.thickness]));
 if(/[0-9]/.test(c)){
  // By default the selected model supplies the aspect ratio of each digit.
  const [dw,dh,dy,pressure]=typography.digits?.[+c]??[w,h,0,1];
  W=dw*.55+.45*clamp(w,dw*.71,dw*1.32);
  H=dh*.70+.30*clamp(h,dh*.8,dh*1.22);
  Y=.017+.38*clamp(cy,-.125,.125)+dy;
  pen*=pressure;
 }else if(c==='.'){
   W=clamp(w,.10,.14);H=clamp(h,.10,.14);Y=.30+.22*(cy-.30);pen=1.15;
 }else if('，,、'.includes(c)){Y=clamp(.35+.38*(cy-.34),.295,.421);}
 else if(c==='。'){Y=clamp(cy,.285,.422);pen=1.12;}
 else if('−–—_÷'.includes(c)){W=({'–':.65,'—':1.0,'_':.59,'÷':.58})[c]??.482;Y=c==='_'?.37:-.012+.1*(cy+.15);}
 else if('=±∓×+≃·'.includes(c)){
   const [width,height]=typography.symbols[c];
   W=width+(c==='·'?0:.29*(w-.4));
   H=height+(c==='·'?0:.12*(h-.4));
   Y=-.015+.19*clamp(cy,-.155,.155);
   if(c==='≃'){
    const mean=a=>a.reduce((s,x,i)=>i%3===1?s+x:s,0)/(a.length/3);
    const bottom=ops.reduce((a,b)=>mean(b)>mean(a)?b:a),m=mean(bottom);
    for(let j=1;j<bottom.length;j+=3)bottom[j]=m+.06*(bottom[j]-m);
   }
 }else if('()（）'.includes(c)){H=('（）'.includes(c)?1.035:.947)+.3*(h-.95);Y=.32*clamp(cy,-.20,.20);}
 else if('/\\'.includes(c)){H=.86+.18*(h-.89);Y=.2*cy;}
 else if(c==='°'){Y=-.35;W=.238;H=.24;}
 else if(c==='℃'){Y=-.051;H=.865+.14*(h-.87);}
 else if(c==='%'){H=.816+.21*(h-.85);Y=.02+.20*cy;}
 else if(c==='π'){const [y,ht,wd,ref]=typography.pi;Y=y+.17*cy;H=ht+.28*(h-.74);W=wd+.27*(w-ref);}
 else if('δθ'.includes(c)){const [min,max,delta,theta]=typography.greek;Y=-.025+.27*cy;W=clamp(w,min,max);H=(c==='δ'?delta:theta)+.29*(h-.9);}
 else if(/[A-ZΔ]/.test(c)){Y=-.01+.32*clamp(cy,-.15,.16);H=.89+.32*(h-.9);}
 else if(/[a-z]/.test(c)){
   const target='bdfhklt'.includes(c)?-.092:'gjpqy'.includes(c)?.242:c==='i'?-.018:.115;
   Y=target+.52*clamp(cy-target,-.16,.17);if('amsucnoer'.includes(c))H=clamp(h,.47,.656);
 }else if(han(c)){Y=clamp(cy,-.138,.138);H=Math.min(h,1.295);}
 for(const op of ops)for(let j=0;j<op.length;j+=3){
  op[j]=(op[j]-cx)*W/w*(c==='\\'?-1:1);
  op[j+1]=(op[j+1]-cy)*H/h*(c==='∓'?-1:1)+Y;
  op[j+2]*=pen;
 }
 const dot=y=>[.01,y,.107*opts.thickness,.014,y+.004,.104*opts.thickness];
 if(c==='；')ops.push(dot(-.157));
 if(c==='÷')ops.push(dot(-.238),dot(.234));
 if(c==='$')ops.push([.02,-.538,.065*opts.thickness,-.018,.538,.065*opts.thickness]);
 if('《》‖∥'.includes(c))ops=[-1,1].flatMap(sign=>ops.map(op=>op.map((x,j)=>j%3===0?.79*x+.116*sign:x)));
 return ops;
}
function nativeShape(sample,H,cy,opts,color,meta) {
 const target=opts.thickness*.097*(sample.paths.length>=9?.89:1);
 const s0=H/sample.h;
 let s=s0,extra;
 for(let i=0;i<5;i++){
   extra=clamp(target-sample.width*s,0,target*.71);
   s=Math.min((H-extra)/sample.h,(1.38-extra)/sample.w);
 }
 const w=sample.w*s+extra,h=sample.h*s+extra;
 return {...meta,sample,extra,color,sx:s,sy:s,sp:1,x:-sample.l*s+extra/2,y:cy-s*(sample.t+sample.b)/2,bb:[0,cy-h/2,w,cy+h/2]};
}
export function glyph(g,node,opts,style){
 const {c,ix,src,sample}=node,color=style.color??opts.color;
 const meta={c,ix,role:'letter',src,mode:g.k};
 let draw;
 if(sample) {
  let h=g.box.h,cy=clamp(g.y,-.1,.1);
  if(han(c)){
   h=clamp(h*.49+.54,.90,1.19);
   if(sample.w/sample.h>1.1)h=Math.min(h,.99);
  }else if(c==='π'){h=clamp(h,.61,.74);cy=.032;}
  else if(/[A-Zδ]/.test(c))h=clamp(h,.86,.978);
  else if(!g.char||g.char!==c)h=.88;
  draw=nativeShape(sample,h,cy,opts,color,meta);
 } else {
  draw=stroke(normalized(g,c,ix,opts),color,meta);
 }
 const letter={c,ix,original:g.box};
 let result=box([draw],letter);
 if(style.size)result=resize(result,style.size/opts.size);
 if(style.pen_width){
  // Applied to each run at the same nominal size before any superscript scaling.
  const k=style.pen_width/(opts.pen_width||opts.size*.075);
  if(!sample){
   const op=result.draw[0];
   const paths=op.ops.map(row=>row.map((v,j)=>j%3===2?v*k:v));
   const item=transform(stroke(paths,color,meta),op.x,op.y,op.sx,op.sy,op.sp);
   result=box([item],letter);
  }
 }
 return result;
}
export function gap(prev,next,normalSpace=false){
 const a=prev.last,b=next.first;
 if(!a||!b)return 0;
 const c=a.c,d=b.c;
 const old=b.original.l-a.original.r;
 if(normalSpace&&old>.36&&c!=='='&&d!=='='&&/[0-9a-zA-Z)]/.test(c)&&/[a-zA-Z]/.test(d))return clamp(old,.275,.72);
 if(c==='；'||d==='；')return c==='；'?.27:.16;
 if(c==='《'||d==='》')return .082;
 if(c==='》'||d==='《')return .165;
 if(c==='°'||d==='°')return d==='°'?.044:.172;
 if(c==='℃'||d==='℃')return han(d)||d==='℃'?.201:.113;
 if(c==='%'||d==='%')return d==='%'?.098:han(d)?.31:.14;
 if('=≃≈≤≥<>≠'.includes(c)||'=≃≈≤≥<>≠'.includes(d))return .227+clamp((old-.21)*.52,-.067,.11);
 if('×+±−·÷'.includes(c)||'×+±−·÷'.includes(d))return .169+clamp((old-.168)*.55,-.053,.095);
 if(c==='/'||d==='/')return clamp(old*.75,.08,.17);
 if((c==='.'&&/\d/.test(d))||(d==='.'&&/\d/.test(c)))return clamp(old,.088,.148);
 if(/\d/.test(c)&&/\d/.test(d))return clamp(.097+(old-.08)*.82,.061,.23);
 if(han(c)&&han(d))return normalSpace?Math.max(.30,old):clamp(old,.032,.65);
 if('(（[{'.includes(c)||')）]}'.includes(d))return clamp(old,.036,.208);
 if(')）]}'.includes(c)||'(（[{'.includes(d))return clamp(old,.063,.33);
 if(han(c)||han(d))return clamp(old,.114,.66);
 if(c==='.'||d==='.')return clamp(old,.09,.36);
 if(/\\/.test(c+d))return .126;
 return clamp(old,.014,.70);
}

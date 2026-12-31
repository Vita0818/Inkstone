import {parseWriting,flatten} from './content.mjs';
import {classify,transform} from './geometry.mjs';
import {layoutRow} from './typeset.mjs';
import {need,seedOf,round,clamp,han} from './base.mjs';

const leftPunc=new Set(Array.from('（“「《‘【([{'));
const rightPunc=new Set(Array.from('。！？，）》：；”、」’】)]}.,;:!?％%°℃'));
function canSplit(a,b) {
 if(!a||!b||a.kind==='break'||b.kind==='break')return true;
 if(b.kind==='space')return false;
 if(a.kind==='space')return true;
 if(rightPunc.has(b.c)||leftPunc.has(a.c))return false;
 if(a.kind==='math'||b.kind==='math')return true;
 const word=/^[0-9a-zA-Zα-ω]$/;
 if(word.test(a.c)&&word.test(b.c))return false;
 if((a.c==='.'||a.c==='−'||a.c==='-')&&/\d/.test(b.c))return false;
 if(/[₀-₉⁰¹²³⁴-⁹′]/.test(b.c)||a.c==='′')return false;
 if(word.test(a.c)&&b.c==='(')return false;
 return true;
}
export function prepare(entry,model,samples,prefs,counts=new Map()){
 const {items,all,notices}=parseWriting(entry);
 const evidence={model:0,sample:0,estimate:0,symbol:0,missing:0};
 const missing=new Set(),estimated=new Set(),synthetic=new Set();
 const written=[];
 for(const n of all){
  if(n.kind!=='char')continue;
  const {src,proxy}=classify(n.c,model,samples);
  n.src=src;n.proxy=proxy;
  if(src==='sample'){
    const bucket=samples.get(n.c),idx=counts.get(n.c)||0;
    n.sample=bucket[idx%bucket.length];counts.set(n.c,idx+1);
  }
  if(src==='missing')missing.add(n.c);
  if(src==='estimate')estimated.add(n.c);
  if(src==='symbol')synthetic.add(n.c);
  evidence[src]++;written.push(n.c);
 }
 return {items,ordered:written.join(''),report:{characters:written.length,missing:[...missing],estimated:[...estimated],symbols:[...synthetic],counts:evidence,notices}};
}
function widthHint(node,net,size){
 if(node.kind==='space')return node.width??.35;
 if(node.kind==='char'){
  const w=net.w.static[net.idx.get(node.proxy)*22+6]||.4;
  return Math.max(.23,w+(han(node.c)?.20:.16))*(node.style?.size||size)/size;
 }
 const v=node.children.map(t=>widthHint(t,net,size));
 if(node.kind==='fraction')return .84*Math.max(...v)+.34;
 if(node.kind==='script')return v[0]+.63*Math.max(...v.slice(1));
 return v.reduce((a,b)=>a+b,0);
}
export function compose(prepared,model,o){
 const {items,report,ordered}=prepared;
 need(!report.missing.length,'MISSING_GLYPHS','缺少字形，无法完整书写。',report);
 need(!report.estimated.length||o.allow_estimates,'ESTIMATES_DISABLED','有字符需要结构补字。',report);
 const size=o.size,opts={...o,thickness:o.pen_width?o.pen_width/(size*.10):.76};
 const width=o.max_width?o.max_width/size:Infinity;
 const lines=[],rows=[[]];
 for(const t of items) t.kind==='break'?rows.push([]):rows.at(-1).push(t);
 need(rows.length<=500,'TOO_MANY_LINES','请把长稿分成多条书写指令。');
 const failure=(actual,kind='WIDTH_OVERFLOW')=>need(false,kind,'该行或完整公式超出给定宽度。',{id:o.id,available_width:o.max_width,required_width:round(actual*size),line:lines.length+1});
 for(const nodes of rows){
  if(nodes.length===0){lines.push({draw:[],w:0,t:-.54,b:.46});continue;}
  let start=0;
  while(start<nodes.length){
   const seed=lines.length?seedOf(o.seed,lines.length):o.seed;
   const cache=new Map();
   const attempt=end=>{
    if(!cache.has(end)){
     const seg=nodes.slice(start,end);
     const count=seg.reduce((n,x)=>n+flatten(x).length,0);
     need(count<=1800,'LINE_LIMIT','一行过长，请指定 max_width 或增加换行。',{count});
     cache.set(end,layoutRow(seg,model,opts,seed));
    }
    return cache.get(end);
   };
   let end=nodes.length;
   if(o.wrap&&Number.isFinite(width)){
    const possible=[];
    let est=0;
    for(let i=start;i<nodes.length;i++){
     est+=widthHint(nodes[i],model.net,size);
     if(canSplit(nodes[i],nodes[i+1])){
      possible.push(i+1);if(est>width*1.58+2)break;
     }
    }
    let idx=possible.length-1;
    // Estimate once, then fit with the actual neural output at the same seed.
    let hint=0;
    for(let i=start;i<possible.at(-1);i++){
     hint+=widthHint(nodes[i],model.net,size);
     if(hint>=width) {idx=possible.findIndex(n=>n>i);break;}
    }
    while(idx>0&&attempt(possible[idx]).w>width+1e-6)idx--;
    if(attempt(possible[idx]).w>width+1e-6)failure(attempt(possible[idx]).w);
    while(idx+1<possible.length&&attempt(possible[idx+1]).w<=width+1e-6)idx++;
    end=possible[idx];
   }
   const result=attempt(end);
   if(result.w>width+1e-6)failure(result.w);
   need(end>start,'NO_PROGRESS','未能决定换行位置。');
   lines.push(result);start=end;
   need(lines.length<=500,'TOO_MANY_LINES','此书写块超过 500 行。');
  }
 }
 let y=0,bottom=-Infinity,maxW=0,ops=[],linesInfo=[];
 for(let i=0;i<lines.length;i++){
  const r=lines[i],t=r.draw.length?r.t:-.54,b=r.draw.length?r.b:.46;
  y=i?Math.max(y+size*o.line_height,bottom+size*(.16-t)):-size*t;
  bottom=y+b*size;
  const draw=r.draw.map(p=>transform(p,0,y,size));
  const chars=draw.filter(g=>g.role==='letter');
  const w=r.w*size;maxW=Math.max(maxW,w);
  linesInfo.push({width:w,height:(b-t)*size,baseline:y+.342*size,axis:y,top:y+t*size,bottom,ascent:(.342-t)*size,descent:(b-.342)*size,from:ops.length,count:draw.length,characters:chars.length});
  ops.push(...draw);
 }
 const actual=ops.filter(g=>g.role==='letter').sort((a,b)=>a.ix-b.ix).map(x=>x.c).join('');
 need(actual===ordered,'DATA_LOSS','排布结果未通过字符一致性检查。');
 need(ops.every(p=>p.bb.every(Number.isFinite)),'INVALID_GEOMETRY','出现非有限坐标。');
 if(o.max_height!=null&&bottom>o.max_height+1e-5)need(false,'HEIGHT_OVERFLOW','实际笔迹超过指定高度。',{id:o.id,required_height:round(bottom),available_height:o.max_height,lines:lines.length});
 return {ops,metrics:{width:maxW,height:bottom,baseline:linesInfo[0].baseline,lines:linesInfo},report};
}
export function place(ink,entry,page) {
 const {width,height,baseline,lines}=ink.metrics;
 const align={left:0,center:.5,right:1}[entry.align??'left'];
 const left=entry.x-width*align;
 const top=entry.y-({top:0,center:height,baseline,bottom:height}[entry.valign??'top'])*(entry.valign==='center'?.5:1);
 const bb=[left,top,left+width,top+height];
 const ops=[],boxes=[];
 for(const r of lines){
  const x=entry.x-r.width*align;
  boxes.push([x,top+r.top,x+r.width,top+r.bottom].map(round));
  for(let i=r.from;i<r.from+r.count;i++)ops.push(transform(ink.ops[i],x,top));
 }
 need(bb[0]>=-1e-4&&bb[1]>=-1e-4&&bb[2]<=page.width+.0001&&bb[3]<=page.height+.0001,'PAGE_OVERFLOW','笔迹超出页面边界。',{id:entry.id,box:bb.map(round),page});
 return {ops,box:bb.map(round),line_boxes:boxes};
}

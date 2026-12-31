import {need,round,root} from './base.mjs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
const n=x=>{
 need(Number.isFinite(x),'BAD_PEN','笔画坐标无效。');
 return String(round(x));
};
function pen(op){
 const shapes=[];
 const move=(x,y)=>shapes.push(['M',x,y]);
 const line=(x,y)=>shapes.push(['L',x,y]);
 const cubic=(...args)=>shapes.push(['C',...args]);
 for(let i=0;i<op.length;i+=3){
   const x=op[i],y=op[i+1],r=op[i+2]/2,q=r*.55228475;
   if(i){
    const u=op[i-3],v=op[i-2],w=op[i-1]/2,d=Math.hypot(x-u,y-v);
    if(d>1e-8){
     const a=(y-v)/d,b=(u-x)/d;
     move(u+a*w,v+b*w);line(x+a*r,y+b*r);line(x-a*r,y-b*r);line(u-a*w,v-b*w);shapes.push(['Z']);
    }
   }
   move(x+r,y);
   cubic(x+r,y+q,x+q,y+r,x,y+r);cubic(x-q,y+r,x-r,y+q,x-r,y);
   cubic(x-r,y-q,x-q,y-r,x,y-r);cubic(x+q,y-r,x+r,y-q,x+r,y);shapes.push(['Z']);
 }
 return shapes;
}
const escape=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('"','&quot;').replaceAll('>','&gt;');
function paths(p){
 if(p.sample)return p.sample.paths.map(([odd,ops,width])=>[odd,ops.map(([k,...v])=>[['M','L','C'][k],...v]),width]);
 return p.ops.map(o=>[0,pen(o)]);
}
const transform=p=>[p.sx,0,0,p.sy,p.x,p.y].map(n).join(' ');
const rot=p=>p.sample?p.extra*p.sp/p.sx:0;
function color(p){return [1,3,5].map(i=>n(parseInt(p.color.slice(i,i+2),16)/255)).join(' ');}
export function svg(page){
 const data=['<svg xmlns="http://www.w3.org/2000/svg" width="'+n(page.width)+'mm" height="'+n(page.height)+'mm" viewBox="0 0 '+n(page.width)+' '+n(page.height)+'">'];
 for(const item of page.layers){
   data.push('<g id="'+escape(item.id)+'">');
   for(const p of item.ops){
    const extra=rot(p);
    data.push('<g transform="matrix('+transform(p)+')" fill="'+p.color+'" '+(p.c?'data-character="'+escape(p.c)+'" data-source="'+p.src+'" data-index="'+p.ix+'"':'data-role="'+p.role+'"')+(extra?' stroke="'+p.color+'" stroke-width="'+n(extra)+'" stroke-linejoin="round" stroke-linecap="round"':'')+'>');
    for(const [odd,commands,width]of paths(p)){
     data.push('<path '+(width?'fill="none" stroke="'+p.color+'" stroke-width="'+n(width+extra)+'" stroke-linecap="round" stroke-linejoin="round" ':'')+(odd?'fill-rule="evenodd" ':'')+'d="'+commands.map(([cmd,...v])=>cmd+v.map(n).join(' ')).join('')+'"/>');
    }
    data.push('</g>');
   }
   data.push('</g>');
 }
 data.push('</svg>');
 return Buffer.from(data.join('\n'));
}
const pdfcmd={M:'m',L:'l',C:'c',Z:'h'};
export function stream(page){
 const data=[];
 for(const item of page.layers)for(const p of item.ops){
   const c=color(p),extra=rot(p);
   data.push('q '+transform(p)+' cm '+c+' rg'+(extra?' '+c+' RG 1 j 1 J '+n(extra)+' w':''));
   for(const [odd,commands,width]of paths(p)){
    if(width)data.push('q '+c+' RG 1 j 1 J '+n(width+extra)+' w');
    data.push(commands.map(([cmd,...v])=>v.map(n).join(' ')+' '+pdfcmd[cmd]).join(' '),width?'S Q':(extra?'B':'f')+(odd?'*':''));
   }
   data.push('Q');
 }
 return data.join('\n');
}
export function pdfJob(job,raw=false) {
 const launch=process.env.INKSTONE_PYTHON||'python3';
 const p=spawnSync(launch,['-I','-B',path.join(root,'lib','pdf.py')],{
  input:JSON.stringify(job),maxBuffer:256*1024*1024,timeout:120000,
  env:{...process.env,PYTHONDONTWRITEBYTECODE:'1'}
 });
 need(!p.error,'PYTHON_ERROR',p.error?.message);
 if(p.status!==0) {
   const error=p.stderr.toString().trim().slice(-700);
   need(false,'PDF_ERROR',error||'PDF 处理进程异常退出。');
 }
 return raw?p.stdout:JSON.parse(p.stdout.toString());
}
export function renderBytes(pageList,background,options){
 const {format='pdf',dpi=400,page=1}=options;
 if(format==='svg')return svg(pageList[page-1]);
 const pages=pageList.map((p,i)=>({width:p.width,height:p.height,commands:format!=='png'||page===i+1?stream(p):''}));
 return pdfJob({action:'render',format,background,pages,dpi,page},true);
}

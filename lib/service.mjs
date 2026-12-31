import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import {validate,defaultStyle} from './schema.mjs';
import {need,parse,read,seedOf,sha,round,failure} from './base.mjs';
import {models,loadModel,decodeSamples} from './profile.mjs';
import {prepare,compose,place} from './compose.mjs';
import {store,restore,workspace,inputFile,outputFile} from './storage.mjs';
import {renderBytes,pdfJob} from './output.mjs';
import {sheetTool} from './sheets.mjs';

function source(args){
 if(args.job)return [args.job,workspace];
 const file=inputFile(args.layout_path,'json');
 return [validate('job',parse(read(file,4e6))),path.dirname(file)];
}
function setup(job) {
 const model=loadModel(job.model);
 const samples=new Map(job.use_personal===false?[]:model.samples);
 for(const sid of job.samples||[]){
  const local=decodeSamples(zlib.gzipSync(JSON.stringify(restore('sample',sid))));
  for(const [char,entries] of local)samples.set(char,entries);
 }
 const unit=job.unit==='pt'?25.4/72:1;
 return {model,samples,unit};
}
function pagesOf(job,dir,unit) {
 need(!(job.background&&job.paper),'PAPER_CONFLICT','有底版时使用底版实际尺寸，请移除 paper。');
 const background=job.background?inputFile(job.background,'pdf',dir):null;
 let pages,hash=null;
 if(background){
  hash=sha(read(background));
  pages=pdfJob({action:'inspect',background});
 }else{
  const size=job.paper?{width:job.paper.width*unit,height:job.paper.height*unit}:{width:210,height:297};
  pages=Array.from({length:Math.max(...job.pages.map(p=>p.page))},()=>({...size}));
 }
 for(const p of pages)p.layers=[];
 return {background,background_sha256:hash,pages};
}
function normalize(entry,unit){
 const result={...entry};
 for(const k of ['x','y','size','max_width','max_height','pen_width'])if(result[k]!=null)result[k]*=unit;
 if(result.content)result.content=result.content.map(s=>typeof s!=='string'&&s.size?{...s,size:s.size*unit}:s);
 return result;
}
function metric(ink){
 const {width,height,baseline,lines}=ink.metrics;
 return {...ink.report,width:round(width),height:round(height),baseline:round(baseline),line_count:lines.length,
   lines:lines.map(({from,count,...v})=>Object.fromEntries(Object.entries(v).map(([k,x])=>[k,round(x)])))};
}
function layoutEntry(entry,ctx,counters){
 const o={...defaultStyle,...entry};
 const prepared=prepare(o,ctx.model,ctx.samples,o,counters);
 need(o.size>=.45&&o.size<=160&&(!o.pen_width||o.pen_width<=o.size*.24),'BAD_SIZE','字号或笔宽不适合，笔宽上限为字号的 24%。');
 const ink=compose(prepared,ctx.model,o);
 return {...ink,model:ctx.model.info.id,profile_sha:ctx.model.info.sha256};
}
function intersects(a,b){return a[0]<b[2]&&a[2]>b[0]&&a[1]<b[3]&&a[3]>b[1];}
function findOverlaps(pages){
 const notices=[];
 for(const [i,page] of pages.entries()){
  const rows=page.layers.flatMap(g=>g.line_boxes.map(box=>({id:g.id,box}))).sort((a,b)=>a.box[1]-b.box[1]);
  for(let j=0;j<rows.length;j++)for(let k=j+1;k<rows.length&&rows[k].box[1]<rows[j].box[3];k++){
   if(rows[j].id!==rows[k].id&&intersects(rows[j].box,rows[k].box)){
    notices.push({page:i+1,ids:[rows[j].id,rows[k].id]});
    if(notices.length>=100)return notices;
   }
  }
 }
 return notices;
}
function analyze(args){
 const [job,dir]=source(args);
 const ctx=setup(job),doc=pagesOf(job,dir,ctx.unit);
 const counters=new Map(),ids=new Set(),errors=[],entries=[],counts={},missing=new Set(),est=new Set(),symbols=new Set(),notes=[];
 doc.model=ctx.model.info.id;doc.profile_sha=ctx.model.info.sha256;
 let total=0;
 for(const group of job.pages){
  const paper=doc.pages[group.page-1];
  need(paper,'BAD_PAGE','底版没有指定的页面。',{page:group.page,pages:doc.pages.length});
  for(const w of group.writes){
   const id=w.id||'p'+group.page+'w'+(ids.size+1);
   need(!ids.has(id),'DUPLICATE_ID','每条书写指令的 id 必须唯一。',{id});
   ids.add(id);
   need(ids.size<=3000&&total<=36000,'TOO_LARGE','本次请求过大，请拆分。');
   try{
    let ink;
    const item=normalize({...job.defaults,...w,id},ctx.unit);
    if(w.ink_id){
     ink=restore('ink',w.ink_id);
     need(ink.profile_sha===doc.profile_sha,'MODEL_MISMATCH','冻结的笔迹属于其他模型。',{ink_model:ink.model});
    }else {
     item.seed=w.seed??seedOf(job.seed??17,id);
     item.allow_estimates=job.allow_estimates??true;
     ink=layoutEntry(item,ctx,counters);
    }
    const m=metric(ink);total+=m.characters;
    for(const [k,n]of Object.entries(m.counts))counts[k]=(counts[k]||0)+n;
    m.estimated.forEach(c=>est.add(c));m.symbols.forEach(c=>symbols.add(c));
    for(const msg of m.notices)notes.push({id,...msg});
    const l=place(ink,item,paper);
    entries.push({id,page:group.page,box:l.box,line_count:m.line_count,...(args.details?{...m,line_boxes:l.line_boxes}:{})});
    paper.layers.push({id,ops:l.ops,line_boxes:l.line_boxes});
   }catch(err){
    if(!err.code)throw err;
    for(const c of err.details?.missing||[])missing.add(c);
    for(const c of err.details?.estimated||[])est.add(c);
    errors.push({...failure(err).error,id,page:group.page});
   }
  }
 }
 const overlaps=job.overlap==='allow'?[]:findOverlaps(doc.pages);
 if(overlaps.length&&job.overlap==='error')errors.push({code:'OVERLAP',message:'不同写入位置的行外框重叠。'});
 const report={model:doc.model,unit:'mm',page_count:doc.pages.length,write_count:ids.size,characters:total,
  counts,missing:[...missing],estimated:[...est],symbols:[...symbols],notices:notes,overlaps,errors,entries};
 return {doc,report};
}
function exportDoc(doc,args){
 const ext=path.extname(args.output_path).slice(1).toLowerCase();
 const format=args.format??ext;
 need(['pdf','svg','png','raster_pdf'].includes(format),'OUTPUT_FORMAT','请指定 PDF、SVG 或 PNG 输出路径。');
 const page=args.page??1;
 need(page<=doc.pages.length,'BAD_PAGE','页号超出文档范围。');
 need(!args.page||['png','svg'].includes(format),'BAD_PAGE','整份 PDF 不接受单页参数。');
 if(doc.background&&format!=='svg')checkBackground(doc);
 const f=outputFile(args.output_path,format==='raster_pdf'?'pdf':format,
   ()=>renderBytes(doc.pages,doc.background,{format,page,dpi:args.dpi??(format==='png'?150:400)}));
 return {...f,format,...(['svg','png'].includes(format)?{page}:{}),...(format==='svg'?{layer:'ink'}:{})};
}
function checkBackground(doc){
 const file=inputFile(doc.background,'pdf');
 need(sha(read(file))===doc.background_sha256,'BACKGROUND_CHANGED','底版已改变，请重新 render。');
}
export function execute(name,args={}){
 validate(name,args);
 switch(name){
 case 'models':return {ok:true,models:models()};
 case 'load_model':return {ok:true,...loadModel(args.model).info};
 case 'compose':{
  const ctx=setup(args);
  const item=normalize(args,ctx.unit);
  item.seed??=args.id?seedOf(17,args.id):17;item.allow_estimates??=true;
  const ink=layoutEntry(item,ctx,new Map());
  return {ok:true,ink_id:store('ink',ink),model:ink.model,unit:'mm',...metric(ink)};
 }
 case 'preflight':case 'render':{
  const {doc,report}=analyze(args);
  if(report.errors.length)return {ok:false,...report};
  if(name==='preflight')return {ok:true,...report};
  need(!args.format||args.output_path,'NO_OUTPUT','指定 format 需同时指定 output_path。');
  const document_id=store('doc',doc);
  const output=args.output_path?exportDoc(doc,args):null;
  return {ok:true,document_id,...report,...(output?{output}:{})};
 }
 case 'preview':case 'export':{
  const doc=restore('doc',args.document_id);
  if(name==='export')return {ok:true,output:exportDoc(doc,args)};
  const page=args.page??1;
  need(page<=doc.pages.length,'BAD_PAGE','页号超出文档范围。');
  if(doc.background)checkBackground(doc);
  const dpi=args.dpi??125;
  const image=renderBytes(doc.pages,doc.background,{format:'png',dpi,page});
  return {ok:true,page,dpi,width:image.readUInt32BE(16),height:image.readUInt32BE(20),image};
 }
 case 'sample_sheet':case 'import_samples':return sheetTool(name,args);
 }
}

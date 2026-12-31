import path from 'node:path';
import fs from 'node:fs';
import zlib from 'node:zlib';
import { ExtendedNetwork, splitWeights, renderRun, revise14 } from './kernel14.mjs';
import {home, read, parse, sha, need, checkId, han} from './base.mjs';
export const defaultId = process.env.INKSTONE_MODEL || 'default';
const profiles=path.join(home,'profiles');
const manifest=id=>parse(read(path.join(profiles,checkId(id),'profile.json'),32768));
export function models(){
 if(!fs.existsSync(profiles))return [];
 return fs.readdirSync(profiles,{withFileTypes:true}).filter(e=>e.isDirectory()&&!e.name.startsWith('.')).map(e=>{
  const {id,core,format,files}=manifest(e.name);
  return {id,format,core,default:id===defaultId,personal:!!files['samples.json.gz']};
 });
}
export function decodeSamples(bytes){
 const data=parse(zlib.gunzipSync(bytes,{maxOutputLength:64e6}));
 need(typeof data.format==='string' && /^[a-zA-Z0-9_]{1,32}-cells-v1$/.test(data.format)&&Array.isArray(data.samples),'SAMPLE_FORMAT','需要 cells-v1 格式的本地采样包。');
 const warned=new Set((data.warnings||[]).map(w=>w[0]));
 const map=new Map();
 for(const s of data.samples){
  if(warned.has(s.index)||!['han','digit'].includes(s.kind)||[...s.text].length!==1)continue;
  need(Array.isArray(s.outline)&&s.outline.length,'SAMPLE_OUTLINE','采样包缺少原始矢量轮廓。',{cell:s.index});
  let l=Infinity,r=-Infinity,t=Infinity,b=-Infinity;
  for(const [even,ops] of s.outline){
   need((even===0||even===1)&&ops.length,'SAMPLE_OUTLINE','无效的矢量轮廓。');
   for(const [k,...args]of ops){
    need([0,1,2].includes(k)&&args.length===(k===2?6:2)&&args.every(v=>Number.isFinite(v)&&Math.abs(v)<1000),'SAMPLE_OUTLINE','无效的笔迹坐标。');
    for(let i=0;i<args.length;i+=2){l=Math.min(l,args[i]);r=Math.max(r,args[i]);t=Math.min(t,args[i+1]);b=Math.max(b,args[i+1]);}
   }
  }
  need(Math.max(r-l,b-t)>.1,'SAMPLE_OUTLINE','笔迹太小。');
  if(!map.has(s.text))map.set(s.text,[]);
  map.get(s.text).push({paths:s.outline,l,r,t,b,w:r-l,h:b-t,index:s.index,width:s.pen_width||.275});
 }
 return map;
}
export class Profile {
 constructor(id){
  const m=manifest(id);
  need(m.version===1&&m.id===id&&['core','compat'].includes(m.format),'BAD_PROFILE','模型清单不匹配。');
  const load=f=>{
   const v=read(path.join(profiles,id,f));need(sha(v)===m.files[f],'PROFILE_INTEGRITY','模型文件校验失败',{file:f});return v;
  };
  const {chars,table}=parse(load('index.json'));
  const b=load('weights.bin');
  const v=new Float32Array(b.buffer,b.byteOffset,b.length/4);
  const extra=m.format==='compat'?parse(load('structure.json')):{codes:'',xy:'',count:'',stat:''};
  const w=splitWeights(table,v);
  if(m.format==='core')w.originalSize=new Float32Array([chars.length]);
  this.net=new ExtendedNetwork(w,chars,extra);
  this.net.personalVariants=m.format==='compat'?parse(load('variants.json')):{};
  this.samples=m.files['samples.json.gz']?decodeSamples(load('samples.json.gz')):new Map();
  this.info={id,format:m.format,sha256:sha(JSON.stringify(m)),core:chars.length,han:chars.filter(han).length,estimates:[...extra.codes].length,samples:[...this.samples.values()].flat().length,sample_chars:this.samples.size};
 }
 classify(c){
  const id=this.net.idx.get(c);
  return id==null?'missing':id<this.net.base?'model':'estimate';
 }
 line(text,seed,opts) {
  const settings={smartSpacing:true,style:opts.style,spacing:opts.spacing,latinSpacing:opts.latin_spacing,thickness:opts.thickness,variation:opts.variation};
  const r=renderRun(this.net,text,0,seed,settings);
  revise14(this.net,r,settings,seed);
  return r.glyphs;
 }
}
let active;
export function loadModel(id=active?.info.id||defaultId){
 if(active?.info.id!==id){
   need(models().some(x=>x.id===id),'NO_MODEL','未找到指定的本地模型。',{model:id,available:models().map(m=>m.id)});
   active=new Profile(id);
 }
 return active;
}

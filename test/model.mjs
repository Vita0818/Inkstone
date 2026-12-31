import test, {after} from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {client} from './client.mjs';
import {home,sha,checkId} from '../lib/base.mjs';
import {parseWriting} from '../lib/content.mjs';
import {loadModel} from '../lib/profile.mjs';
import {prepare,compose} from '../lib/compose.mjs';
import {validate,defaultStyle} from '../lib/schema.mjs';
const id=process.env.INKSTONE_MODEL;
assert.ok(id,'Set INKSTONE_MODEL to the name of a local test profile.');
const model=loadModel(checkId(id));
const conf={...defaultStyle,seed:17,allow_estimates:true,size:5.5};
const math=String.raw;
const get=e=>compose(prepare(e,model,model.samples,conf),model,{...conf,...e});
const mapped=ink=>ink.ops.filter(x=>x.c).sort((a,b)=>a.ix-b.ix).map(o=>o.c).join('');
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'inkstone-tests-'));
after(()=>fs.rmSync(tmp,{recursive:true,force:true}));
const file=name=>path.join(tmp,name);
const testHome=file('data');
// Reuse the read-only profile files and keep all session output in the temporary directory.
fs.mkdirSync(testHome);
fs.symlinkSync(path.join(home,'profiles'),path.join(testHome,'profiles'),'junction');
const python=process.env.INKSTONE_PYTHON||'python3';
function py(code,...args){
 const v=spawnSync(python,['-I','-B','-c','import pymupdf as f,sys,hashlib,math\n'+code,...args],{encoding:'utf8'});
 assert.equal(v.status,0,v.stderr);
 return v.stdout;
}
test('selected local model, exact seed and perturbations',()=>{
 const a=get({text:'计算机系统'});assert.equal(mapped(a),'计算机系统');
 assert.deepEqual(a,get({text:'计算机系统'}));
 assert.notDeepEqual(a,get({text:'计算机系统',seed:212}));
 assert.ok(model.info.core>0);
});
test('inline shorthand, content and standalone formula',()=>{
 const latex=math`f(x)=\frac{1}{x}`;
 const a=get({text:'有 $'+latex+'$。'});
 const b=get({content:['有 ',{latex},'。']});
 assert.equal(mapped(a),'有f(x)=1x。');assert.deepEqual(a,b);
 const split=a.ops.find(t=>t.role==='fraction');assert(split);
 const one=a.ops.find(q=>q.c==='1'),den=a.ops.filter(q=>q.c==='x').at(-1);
 assert(one.bb[3]<split.bb[1]&&den.bb[1]>split.bb[3]);
 const k=get({content:['结果', {latex:math`\sqrt{x_1^2+x_2^2}`,color:'#A03020',size:7}]});
 assert.equal(k.ops.find(o=>o.role==='root').color,'#A03020');
 assert.equal(k.ops[0].color,defaultStyle.color);
});
test('real symbols, matrices and accents',()=>{
 const e=get({latex:math`\pi=\frac{a}{b}`});
 assert.equal(mapped(e),'π=ab');assert.equal(e.report.missing.length,0);
 const v=get({latex:math`\begin{pmatrix}1&2\\3&4\end{pmatrix}`});
 assert.equal(mapped(v),'(1234)');
 assert(v.ops.find(o=>o.c==='3').bb[1]>v.ops.find(o=>o.c==='1').bb[3]);
 for(const latex of [math`\left(\frac{\overline x_1}{y}\right)^2`,math`\lim_{x\to0}\frac{\sin x}{x}=1`,math`\sum_{i=1}^n x_i^2`,math`\vec v=\int_0^t a\,dt`,math`\sqrt[3]{x}+\hat{n}`]){
  const x=get({latex});assert(x.ops.length>0);assert(x.metrics.height>0);
 }
});
test('literal dollars, bad delimiters and forbidden TeX commands',()=>{
 assert.equal(mapped(get({text:'A $ B',literal:true})),'A$B');
 assert.throws(()=>parseWriting({text:'x$'}),{code:'MATH_DELIMITER'});
 assert.throws(()=>parseWriting({latex:math`\frac{1}`}),{code:'LATEX_ERROR'});
 assert.throws(()=>parseWriting({latex:math`\input{hidden}`}),{code:'LATEX_ERROR'});
 assert.throws(()=>get({text:'x🛼'}),{code:'MISSING_GLYPHS'});
 assert.throws(()=>validate('compose',{text:'x',latex:'x'}),{code:'INVALID_INPUT'});
});
test('newlines, wrap and size limits',()=>{
 const a=get({text:'计算机系统\n\n当 $x>0$ 时，函数 $f(x)=x^2$ 单调递增。',max_width:50});
 assert(a.metrics.lines.length>3);
 assert(a.metrics.lines.every(v=>v.width<50.001));
 assert.throws(()=>get({latex:math`\frac{x}{y}+4=5`,max_width:4}),{code:'WIDTH_OVERFLOW'});
 assert.throws(()=>get({text:'测量',max_height:1}),{code:'HEIGHT_OVERFLOW'});
});
test('MCP stdio, frozen placement, real PDF, SVG export, validation, samples',async()=>{
 const env={INKSTONE_WORKSPACE:tmp,INKSTONE_HOME:testHome,INKSTONE_MODEL:id,INKSTONE_PYTHON:python,
   ...(process.env.INKSTONE_TYPOGRAPHY?{INKSTONE_TYPOGRAPHY:path.resolve(process.env.INKSTONE_TYPOGRAPHY)}:{})};
 const proc=await client(null,env);
 let saved;
 try{
 const {run}=proc;
 assert.equal((await proc.c.listTools()).tools.length,9);
 const res=await run('compose',{content:['测得 ',{latex:math`\frac{1}{x}`},'。'],size:6});
 const bg=file('base.pdf');
 py('d=f.open();p=d.new_page();p.insert_text((12,25),"PAPER");d.new_page();d.save(sys.argv[1])',bg);
 const orig=sha(fs.readFileSync(bg));
 const w={id:'test',x:105,y:55,align:'center',valign:'baseline',ink_id:res.ink_id};
 const job={background:bg,pages:[{page:2,writes:[w]}]};
 const preview=await run('preflight',{job,details:true});
 assert.equal(preview.entries[0].width,res.width);
 assert(Math.abs(preview.entries[0].box[1]+res.baseline-55)<.001);
 const doc=await run('render',{job,output_path:file('draft.pdf'),details:true});
 saved=doc.document_id;
 assert.deepEqual(preview.entries,doc.entries);
 const svg=file('overlay.svg');
 await run('export',{document_id:saved,format:'svg',page:2,output_path:svg});
 assert(fs.readFileSync(svg,'utf8').includes('data-character="测"'));
 assert.equal(sha(fs.readFileSync(bg)),orig);
 const fail=await run('render',{job,output_path:bg},true);
 assert.equal(fail.error.code,'FILE_EXISTS');
 const invalid=await run('render',{job:{pages:[{page:1,writes:[{x:210,y:0,text:'测量'}]}]},output_path:file('clipped.pdf')},true);
 assert(invalid.errors[0].code==='PAGE_OVERFLOW');assert(!fs.existsSync(file('clipped.pdf')));
 const both=await run('preflight',{job:{...job,overlap:'error',pages:[{page:2,writes:[w,{...w,id:'second'}]}]}},true);
 assert.equal(both.errors[0].code,'OVERLAP');
 const a=await run('sample_sheet',{chars:'测量测',output_path:file('blank.pdf')});
 py('d=f.open(sys.argv[1]);p=d[0];p.draw_line((60,165),(97,191),color=(0,0,0),width=1.5);p.draw_circle((293,180),10,color=None,fill=(0,0,0));d.save(sys.argv[2])',a.output.path,file('marked.pdf'));
 const b=await run('import_samples',{sheet_id:a.sheet_id,filled_pdf:file('marked.pdf')});
 assert.deepEqual(b.cells.map(c=>c.index),[1,3]);assert.deepEqual(b.empty,[2]);
 const patch=await run('render',{job:{samples:[b.sample_id],pages:[{page:1,writes:[{x:15,y:20,text:'测量测'}]}]},output_path:file('patched.pdf')});
 assert.equal(patch.counts.sample,2);
 py('d=f.open(sys.argv[1]);assert len(d)==2 and len(d[0].get_drawings())==0 and "PAPER" in d[0].get_text() and len(d[1].get_drawings())>0',file('draft.pdf'));
 }finally{await proc.close();}
 const reload=await client(null,env);
 try{
  const d=await reload.run('preview',{document_id:saved,page:2,dpi:90});
  assert.equal(d.image.subarray(1,4).toString(),'PNG');
  fs.appendFileSync(file('base.pdf'),' ');
  const e=await reload.run('preview',{document_id:saved},true);assert.equal(e.error.code,'BACKGROUND_CHANGED');
 }finally{await reload.close();}
});

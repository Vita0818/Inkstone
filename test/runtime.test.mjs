import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {spawnSync} from 'node:child_process';
import {root} from '../lib/base.mjs';
import {client} from './client.mjs';
import {validate,documentSchema,descriptors} from '../lib/schema.mjs';
import {parseWriting} from '../lib/content.mjs';
import {parseTypography} from '../lib/typography.mjs';
import {ExtendedNetwork,splitWeights} from '../lib/kernel14.mjs';
import {svg} from '../lib/output.mjs';
import {rule} from '../lib/geometry.mjs';

function scratch(t) {
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'inkstone-check-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  return dir;
}
function run(directory,cmd,args={},env={}) {
  const r=spawnSync(process.execPath,[path.join(root,'bin','inkstone.mjs'),'call',cmd,'-'],{
    input:JSON.stringify(args),encoding:'utf8',cwd:directory,
    env:{...process.env,INKSTONE_HOME:directory,INKSTONE_MODEL:'default',
      INKSTONE_WORKSPACE:directory,INKSTONE_TYPOGRAPHY:'',...env}
  });
  assert.ok(r.stdout,r.stderr);
  return JSON.parse(r.stdout);
}
test('the published schemas match the runtime and the example is valid',()=>{
  const read=name=>JSON.parse(fs.readFileSync(path.join(root,name),'utf8'));
  assert.deepEqual(read('schema.json'),documentSchema);
  assert.deepEqual(read('tools.json'),descriptors);
  validate('job',read('examples/math.json'));
  assert.throws(()=>validate('compose',{text:'a',latex:'b'}),{code:'INVALID_INPUT'});
});
test('inline math and literal text parse without a model',()=>{
  const s=parseWriting({text:'当 $f(x)=\\frac{1}{x}$ 时'});
  assert.ok(s.items.some(i=>i.kind==='math'));
  assert.equal(s.all.filter(i=>i.kind==='char').map(i=>i.c).join(''),'当f(x)=1x时');
  assert.throws(()=>parseWriting({text:'$x'}),{code:'MATH_DELIMITER'});
  assert.throws(()=>parseWriting({latex:'\\input{file}'}),{code:'LATEX_ERROR'});
  assert.equal(parseWriting({text:'$',literal:true}).all[0].c,'$');
});
test('layout settings are optional and have bounded numeric fields',()=>{
  const defaults=parseTypography();
  assert.equal(defaults.digits,null);
  assert.deepEqual(defaults.functionGaps,{});
  const local=parseTypography({origin:0.1,pairs:{word:[0.5,0.2]}});
  assert.deepEqual(local.pairs.word,[0.5,0.2]);
  assert.notDeepEqual(local.pairs.word,defaults.pairs.word);
  for(const bad of [null,{origin:NaN},{digits:[]},{pairs:{word:[1]}},{extra:true},{functionGaps:{abc:1}}]){
    assert.throws(()=>parseTypography(bad),{code:'BAD_TYPOGRAPHY'});
  }
});
test('shape decoder interpolates a synthetic straight line',()=>{
  const w=splitWeights({originalSize:[0,1],start:[1,1],field:[2,1]},new Float32Array(3));
  for(const key of ['static','variant','prior','plan','cy','active'])w[key]=new Float32Array(0);
  const b64=x=>Buffer.from(x.buffer).toString('base64');
  const xy=Int16Array.from({length:34},(_,i)=>i%2?0:(i/2-8)*1024);
  const net=new ExtendedNetwork(w,[],{codes:'-',xy:b64(xy),count:b64(Uint8Array.of(1)),stat:b64(new Float32Array(13))});
  const stroke=net.predict(0,0).strokes[0];
  assert.equal(stroke.length,65*3);
  assert.ok(stroke[0]<0 && stroke[192]>0);
  for(let i=0;i<stroke.length;i+=3){
    assert.equal(stroke[i+1],0);
    assert.ok(stroke[i+2]>0);
    if(i)assert.ok(stroke[i]>stroke[i-3]);
  }
});
test('vector export uses paths and preserves XML escaping',()=>{
  const line=rule([[0,0],[1,0]],'#222222');
  const text=svg({width:10,height:10,layers:[{id:'X&Y',ops:[line]}]}).toString();
  assert.match(text,/id="X&amp;Y"/);
  assert.match(text,/<path /);
  assert.doesNotMatch(text,/NaN|Infinity/);
});
test('a fresh data directory is empty and inference reports NO_MODEL',t=>{
  const dir=scratch(t);
  assert.deepEqual(run(dir,'models'),{ok:true,models:[]});
  assert.equal(run(dir,'compose',{text:'abc'}).error.code,'NO_MODEL');
  assert.deepEqual(fs.readdirSync(dir),[]);
});
test('a malformed local model fails before decoding',t=>{
  const dir=scratch(t),profile=path.join(dir,'profiles','default');
  fs.mkdirSync(profile,{recursive:true});
  fs.writeFileSync(path.join(profile,'profile.json'),JSON.stringify({version:1,id:'default',format:'core',files:{'index.json':'invalid'}}));
  fs.writeFileSync(path.join(profile,'index.json'),'{}');
  assert.equal(run(dir,'load_model',{model:'default'}).error.code,'PROFILE_INTEGRITY');
});
test('MCP lists the same tools when the data directory is empty',async t=>{
  const dir=scratch(t);
  const driver=await client(null,{INKSTONE_HOME:dir,INKSTONE_WORKSPACE:dir});
  try {
    const tools=(await driver.c.listTools()).tools;
    assert.deepEqual(tools.map(v=>v.name),descriptors.map(v=>v.name));
    assert.deepEqual((await driver.run('models')).models,[]);
  } finally { await driver.close(); }
});

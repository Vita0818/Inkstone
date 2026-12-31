#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import {failure,need,parse,read} from '../lib/base.mjs';
import {documentSchema} from '../lib/schema.mjs';
process.umask(0o077);
const [cmd='serve',...argv]=process.argv.slice(2);
function print(obj){process.stdout.write(JSON.stringify(obj,null,2)+'\n');}
async function main(){
 if(cmd==='serve'){const {serve}=await import('../lib/server.mjs');await serve();return;}
 if(cmd==='schema')return print(documentSchema);
 if(['-h','--help','help'].includes(cmd)){
  console.log('Inkstone 0.1.0\n  serve  (MCP stdio)\n  models\n  schema\n  preflight job.json [--details]\n  render job.json -o new.pdf [--format raster_pdf] [--dpi 400] [--page 1]\n  call TOOL [args.json | -]');
  return;
 }
 const {execute}=await import('../lib/service.mjs');
 let data;
 if(cmd==='models')data=execute('models');
 else if(cmd==='call'){
   need(argv[0],'MISSING_ARGS','请指定工具名。');
   const args=argv[1]?parse(argv[1]==='-'?fs.readFileSync(0):read(argv[1],4e6)):{};
   data=execute(argv[0],args);
   if(data.image)data.image=data.image.toString('base64');
 }else{
   need(['preflight','render'].includes(cmd)&&argv[0],'MISSING_ARGS','请运行 inkstone --help 查看参数。');
   const opts={layout_path:path.resolve(argv[0])};
   const dict={'-o':'output_path','--output':'output_path','--format':'format','--dpi':'dpi','--page':'page'};
   for(let i=1;i<argv.length;i++){
    if(argv[i]==='--details'){opts.details=true;continue;}
    const v=dict[argv[i]];
    need(v&&i+1<argv.length,'BAD_OPTION','参数无效 '+argv[i]);
    opts[v]=(['dpi','page'].includes(v)?Number(argv[++i]):argv[++i]);
   }
   data=execute(cmd,opts);
 }
 print(data);if(!data.ok)process.exitCode=1;
}
try{await main();}catch(e){if(cmd==='serve')console.error(e.message);else print(failure(e));process.exitCode=1;}

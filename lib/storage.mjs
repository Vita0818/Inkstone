import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import {need,sha,home,jsonData,read,parse} from './base.mjs';

export const workspace=path.resolve(process.env.INKSTONE_WORKSPACE||process.cwd());
function roots(key){
 const entries=(process.env[key]||'').split(path.delimiter).filter(Boolean);
 return [workspace,...entries].filter(x=>fs.existsSync(x)).map(p=>fs.realpathSync(p));
}
function within(file,dirs){
 return dirs.some(dir=>{const rel=path.relative(dir,file);return !path.isAbsolute(rel)&&rel!=='..'&&!rel.startsWith('..'+path.sep);});
}
export function inputFile(value,extension,base=workspace){
 const file=path.resolve(base,value);
 need(file.toLowerCase().endsWith('.'+extension),'FILE_TYPE','只接受本地 .'+extension+' 文件。');
 const resolved=fs.realpathSync(file);
 need(within(resolved,roots('INKSTONE_READ_ROOTS').concat(roots('INKSTONE_WRITE_ROOTS'))),'READ_SCOPE','输入文件不在允许的本地目录中。',{file});
 need(resolved.toLowerCase().endsWith('.'+extension),'FILE_TYPE','文件后缀不匹配。');
 return resolved;
}
export function outputFile(value,ext,fn){
 const dest=path.resolve(workspace,value);
 need(dest.toLowerCase().endsWith('.'+ext),'FILE_TYPE','输出路径须以 .'+ext+' 结尾。');
 let parent=path.dirname(dest);
 while(!fs.existsSync(parent)&&parent!==path.dirname(parent))parent=path.dirname(parent);
 const allowed=roots('INKSTONE_WRITE_ROOTS');
 need(within(fs.realpathSync(parent),allowed)&&within(path.join(fs.realpathSync(parent),path.relative(parent,dest)),allowed),'WRITE_SCOPE','输出路径不在允许的本地目录中。',{dest});
 need(!fs.existsSync(dest),'FILE_EXISTS','目标已存在，请使用新文件名。',{dest});
 const bytes=fn();
 fs.mkdirSync(path.dirname(dest),{recursive:true,mode:0o700});
 need(within(fs.realpathSync(path.dirname(dest)),allowed),'WRITE_SCOPE','输出目录已变。');
 fs.writeFileSync(dest,bytes,{flag:'wx',mode:0o600});
 return {path:dest,bytes:bytes.length,sha256:sha(bytes)};
}
export function store(kind,value){
 const bytes=Buffer.from(jsonData(value));
 need(bytes.length<192e6,'STORE_LIMIT','单份笔迹数据过大，请拆成多次书写。');
 const id=kind+'_'+sha(bytes).slice(0,32);
 const dir=path.join(home,'state',kind);
 fs.mkdirSync(dir,{recursive:true,mode:0o700});
 try{fs.writeFileSync(path.join(dir,id+'.gz'),zlib.gzipSync(bytes,{level:3}),{flag:'wx',mode:0o600});}
 catch(e){if(e.code!=='EEXIST')throw e;}
 return id;
}
export function restore(kind,id){
 need(new RegExp('^'+kind+'_[a-f0-9]{32}$').test(id),'INVALID_HANDLE','资源编号类型不匹配。');
 const p=path.join(home,'state',kind,id+'.gz');
 need(fs.existsSync(p),'UNKNOWN_HANDLE','当前档案没有该编号。');
 const bytes=zlib.gunzipSync(read(p,192e6),{maxOutputLength:192e6});
 need(kind+'_'+sha(bytes).slice(0,32)===id,'CORRUPT_HANDLE','文件摘要不匹配。');
 return parse(bytes);
}

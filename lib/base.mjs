import path from 'node:path';
import fs from 'node:fs';
import crypto from 'node:crypto';
import {fileURLToPath} from 'node:url';
export const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const home = path.resolve(process.env.INKSTONE_HOME || path.join(root, '..', 'inkstone-data'));
export const sha = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
export const seedOf = (...v) => parseInt(sha(JSON.stringify(v)).slice(0,8),16);
export const clamp=(x,a,b)=>Math.max(a,Math.min(x,b));
export const round=n=>Math.round(n*1e5)/1e5;
export const han=c=>/^\p{Script=Han}$/u.test(c);
export function need(ok,code,message,details={}) {
  if (!ok) throw Object.assign(new Error(message), {code,details});
}
export function failure(error) {
  return {ok:false,error:{code:error.code||'INKSTONE_ERROR',message:String(error.message).slice(0,1000),...error.details}};
}
export function read(file,max=100*1024*1024) {
  const s=fs.statSync(file);
  need(s.isFile() && s.size<=max,'FILE_LIMIT','文件过大或路径不是普通文件',{file});
  return fs.readFileSync(file);
}
export function parse(text) {
  try {return JSON.parse(text.toString('utf8').replace(/^\uFEFF/,''));}
  catch {need(false,'INVALID_JSON','JSON 格式错误。请用 JSON 库序列化，LaTeX 反斜杠要转义。');}
}
export function checkId(s) {
  need(typeof s==='string' && /^[a-zA-Z0-9][a-zA-Z0-9_.+-]{0,79}$/.test(s),'BAD_ID','无效的本地资源名');
  return s;
}
export const writeNew=(filename,data)=>fs.writeFileSync(filename,data,{flag:'wx',mode:0o600});
export const jsonData=o=>JSON.stringify(o,(_,v)=>ArrayBuffer.isView(v)?Array.from(v):v);

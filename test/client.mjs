import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {StdioClientTransport} from '@modelcontextprotocol/sdk/client/stdio.js';
import {root} from '../lib/base.mjs';
import path from 'node:path';
import fs from 'node:fs';
export async function client(config,env={}){
 const m=config?JSON.parse(fs.readFileSync(config,'utf8')).mcpServers.inkstone:{command:process.execPath,args:[path.join(root,'bin/inkstone.mjs'),'serve']};
 const c=new Client({name:'inkstone-live-check',version:'1.0.0'});
 const transport=new StdioClientTransport({command:m.command,args:m.args,env:{...m.env,...env},stderr:'inherit'});
 await c.connect(transport);
 return {c,async run(name,params={},expectFail=false){
  const res=await c.callTool({name,arguments:params},undefined,{timeout:120000});
  const data=res.structuredContent??JSON.parse(res.content[0].text);
  if(Boolean(res.isError)!==expectFail||!!data.ok===expectFail)throw Error(name+' '+JSON.stringify(data).slice(0,800));
  if(res.content[1]?.type==='image') data.image=Buffer.from(res.content[1].data,'base64');
  return data;
 },close:()=>c.close()};
}

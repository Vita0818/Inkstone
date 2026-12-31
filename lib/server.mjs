import {Server} from '@modelcontextprotocol/sdk/server/index.js';
import {StdioServerTransport} from '@modelcontextprotocol/sdk/server/stdio.js';
import {ListToolsRequestSchema,CallToolRequestSchema} from '@modelcontextprotocol/sdk/types.js';
import {failure} from './base.mjs';
import {execute} from './service.mjs';
import {descriptors} from './schema.mjs';

export async function serve(){
 const server=new Server({name:'inkstone',version:'0.1.0'},{capabilities:{tools:{}},
   instructions:'Inkstone 在本机把 JSON 书写指令写到给定底版。页面由调用方决定。可用 preflight 检查并在 render 后 preview，未指定输出路径时只生成本地稿。'});
 server.setRequestHandler(ListToolsRequestSchema,async()=>({tools:descriptors}));
 server.setRequestHandler(CallToolRequestSchema,async request=>{
   let response;
   try{response=execute(request.params.name,request.params.arguments??{});}
   catch(e){response=failure(e);}
   const {image,...data}=response;
   const content=[{type:'text',text:JSON.stringify(data)}];
   if(image)content.push({type:'image',mimeType:'image/png',data:image.toString('base64')});
   return {content,structuredContent:data,...(data.ok?{}:{isError:true})};
 });
 await server.connect(new StdioServerTransport());
}

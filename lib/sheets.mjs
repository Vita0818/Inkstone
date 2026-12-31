import {need,sha,read} from './base.mjs';
import {store,restore,inputFile,outputFile} from './storage.mjs';
import {pdfJob} from './output.mjs';

export function sheetTool(name,args){
 if(name==='sample_sheet'){
  const chars=[...args.chars].filter(c=>!/\s/u.test(c));
  need(chars.length>0&&chars.length<=40,'BAD_CELLS','每页需 1 到 40 个非空字符。');
  const cells=[],cols=Math.min(8,Math.max(5,chars.length)),width=535/cols;
  for(let i=0;i<chars.length;i++){
    const j=i%cols,top=149+137*Math.floor(i/cols);
    cells.push({index:i+1,text:chars[i],kind:'han',box:[30+j*width,top,30+(j+1)*width,top+69]});
  }
  const sheet={width:595,height:842,cells,tag:sha(JSON.stringify(cells)).slice(0,10)};
  const output=outputFile(args.output_path,'pdf',()=>pdfJob({action:'sheet',sheet},true));
  return {ok:true,sheet_id:store('sheet',sheet),chars:chars.join(''),cells:cells.length,output};
 }
 const sheet=restore('sheet',args.sheet_id);
 const file=inputFile(args.filled_pdf,'pdf');
 const hash=sha(read(file));
 const data=pdfJob({action:'extract',sheet,file,exclude:args.exclude||[]});
 need(data.samples.length,'NO_INK','未读取到可用矢量笔迹。请检查填写页和导出方式。',{empty:data.empty,warnings:data.warnings});
 const samples={...data,file_sha256:hash,format:'inkstone-cells-v1',sheet_id:args.sheet_id};
 return {ok:true,sample_id:store('sample',samples),cells:data.samples.map(t=>({index:t.index,text:t.text,strokes:t.outline.length})),empty:data.empty,warnings:data.warnings,excluded:args.exclude||[],notice:data.notice};
}

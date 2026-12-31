import Ajv from 'ajv';
import {need} from './base.mjs';
const num=(minimum,maximum,description)=>({type:'number',minimum,maximum,...(description&&{description})});
const int=(minimum,maximum)=>({type:'integer',minimum,maximum});
const str=(maxLength=4096,description)=>({type:'string',minLength:1,maxLength,...(description&&{description})});
const flag={type:'boolean'};
const enumOf=(...values)=>({type:'string',enum:values});
const object=(properties,required=[],more={})=>({type:'object',properties,required,additionalProperties:false,...more});
const array=(items,maxItems=1000)=>({type:'array',items,minItems:1,maxItems});
const either=(...keys)=>({oneOf:keys.map(key=>({required:[key]}))});
const id={...str(80),pattern:'^[^\\s\\u0000-\\u001f]+$'};
const color={type:'string',pattern:'^#[0-9a-fA-F]{6}$'};
const localSize={size:num(.55,160,'名义字高，默认 5 mm'),color};
const segment=object({...localSize,text:str(16000),latex:str(6000)},[],either('text','latex'));
const body={text:str(16000,'支持行内 $...$、反斜杠圆括号；literal 可禁用。'),literal:flag,
 latex:str(6000,'整条独立 LaTeX 公式，无需定界符。'),
 content:array({anyOf:[str(16000),segment]},1600)};
const styles={...localSize,style:enumOf('natural','neat','lively'),pen_width:num(.025,8,'名义笔宽，单位同 size'),variation:num(0,1.6),spacing:num(-.1,.4),latin_spacing:num(-.06,.18),line_height:num(1,5,'行内轴线间隔的最小字号倍数'),wrap:flag};
const layout={...styles,...body,seed:int(0,4294967295),max_width:num(.1,8000),max_height:num(.1,8000)};
const placement={id,x:num(-8000,8000),y:num(-8000,8000),align:enumOf('left','center','right'),valign:enumOf('top','center','baseline','bottom')};
const alone=object({...placement,...layout},['x','y'],either('text','latex','content'));
const byInk=object({...placement,ink_id:str(96)},['x','y','ink_id']);
const write={oneOf:[alone,byInk]};
const page=object({page:int(1,150),writes:array(write,2500)},['page','writes']);
const modelOpts={model:str(80,'本地模型名。默认使用已加载的模型、INKSTONE_MODEL 或 default。'),allow_estimates:flag,
 samples:array(str(96),12),use_personal:flag,unit:enumOf('mm','pt')};
const compose=object({...layout,...modelOpts,id},[],either('text','latex','content'));
const paper=object({width:num(10,3500),height:num(10,3500)},['width','height']);
export const documentSchema=object({
 version:{const:'1.0',type:'string'},...modelOpts,background:str(4096,'本地 PDF 路径，默认使用白纸'),
 paper,defaults:object(styles),seed:int(0,4294967295),
 pages:array(page,150),overlap:enumOf('warn','error','allow')
},['pages']);
export const defaultStyle={size:5,style:'natural',line_height:1.7,color:'#161b20',variation:1,spacing:0,latin_spacing:0,wrap:true};
const input={job:documentSchema,layout_path:str(4096,'本地 JSON 文件。相对底版路径从该文件所在目录解析。')};
const docId=str(96,'上次 render 返回的 document_id');
const output={output_path:str(4096,'新文件路径；已有文件不覆盖。'),format:enumOf('pdf','png','svg','raster_pdf'),page:int(1,150),dpi:int(36,600)};
export const descriptors = [
 ['models','列出本机已配置模型，不返回权重或笔迹。',object({}),true],
 ['load_model','选择并装载本地模型，返回覆盖数据。',object({model:str(80)},['model']),true],
 ['preflight','预检 JSON 的页号、缺字、结构补字、LaTeX、实际尺寸、越界与指令间重叠。不会导出或创建稿件。', object({...input,details:flag},[],either('job','layout_path')),true],
 ['compose','排出一行或一段，冻结笔迹并返回 ink_id、各行尺寸、基线、上下边界。放置时将 ink_id 写入 writes。',compose],
 ['render','在 PDF 底版或白纸上书写。给 job 或 layout_path。坐标原点为可见页左上角，页号从 1 开始。默认只存稿，提供 output_path 则同时导出。',object({...input,...output,details:flag},[],either('job','layout_path'))],
 ['preview','查看已存稿的实际页面，返回 PNG 及尺寸。',object({document_id:docId,page:int(1,150),dpi:int(36,220)},['document_id']),true],
 ['export','导出已存稿。pdf 为完整矢量 PDF，raster_pdf 默认 400 dpi。png 为整页预览，svg 为指定页的透明笔迹层。',object({document_id:docId,...output},['document_id','output_path'])],
 ['sample_sheet','按指定字符生成 Goodnotes 单页 PDF，支持重复字，返回固定格位 sheet_id。',object({chars:str(120,'每个非空字符一格，最多 40 格。'),output_path:str()},['chars','output_path'])],
 ['import_samples','导入对应格纸的黑色矢量墨迹。留空格不移位，异常格报告。样本包仅在显式传 samples 时应用。',object({sheet_id:str(96),filled_pdf:str(),exclude:{type:'array',items:int(1,40),maxItems:40,uniqueItems:true}},['sheet_id','filled_pdf'])]
].map(([name,description,inputSchema,readOnlyHint=false])=>({name,description,inputSchema,annotations:{readOnlyHint,destructiveHint:false,openWorldHint:false}}));
const ajv=new Ajv({strictRequired:false,allErrors:true,ownProperties:true,strictNumbers:true});
const testers=new Map(descriptors.map(t=>[t.name,ajv.compile(t.inputSchema)]));
testers.set('job',ajv.compile(documentSchema));
export function validate(tool,value){
 const test=testers.get(tool);
 need(test,'UNKNOWN_TOOL','没有这个工具。');
 if(!test(value)){
  const values=test.errors.filter(e=>!['oneOf','anyOf'].includes(e.keyword));
  const top=values.filter(e=>e.schemaPath?.indexOf('oneOf/1/')<0&&!['required'].includes(e.keyword));
  const errors=(top.length?top:values).slice(0,6).map(e=>({at:e.instancePath||'/',why:e.message,...e.params}));
  need(false,'INVALID_INPUT','请检查 JSON 字段。正文使用 text、latex、content 三者之一，已排好的字可用 ink_id。',{errors});
 }
 return value;
}

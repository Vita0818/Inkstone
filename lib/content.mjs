import katex from 'katex';
import {need} from './base.mjs';

// Parse only mathematical content. No TeX processes, external files or raw HTML.
const group=(kind,children,props={})=>({kind,children,...props});
const leaf=c=>({kind:'char',c});
const space=width=>({kind:'space',width});
export function flatten(node,output=[]){
  if(node.kind==='char'||node.kind==='space'||node.kind==='break') output.push(node);
  else for(const child of node.children)flatten(child,output);
  return output;
}
const aliases=new Map(Object.entries({'⋅':'·','∗':'*','′':'′','–':'–',' ':' ','−':'−','∣':'|'}));
function mathText(node){return node.text??node.children?.map(mathText).join('')??'';}
const accents={'¯':'bar','ˉ':'bar','‾':'bar','⃗':'vector','→':'vector','^':'hat','ˆ':'hat','~':'tilde','˜':'tilde','˙':'dot','¨':'ddot','_':'underline'};
function mathTree(t,depth=0,variants=new Set()) {
  need(depth<48,'FORMULA_LIMIT','公式嵌套太深。');
  const a=t.attributes||{},kids=t.children||[];
  const rec=v=>mathTree(v,depth+1,variants);
  const row=()=>group('row',kids.map(rec));
  if(!t.type&&t.constructor?.name==='DocumentFragment'&&kids.length)return row();
  if(!t.type && Number.isFinite(t.width) && Math.abs(t.width)<=12)return space(t.width);
  switch(t.type) {
    case 'mi':case 'mo':case 'mn':case 'mtext':case 'ms': {
      if(a.mathvariant&&!['normal','italic'].includes(a.mathvariant))variants.add(a.mathvariant);
      const text=mathText(t);
      const bits=[];
      for(const ch of text){
        if(/[\u2061\u2062\u2063]/u.test(ch))continue;
        if(/\s/u.test(ch)){
          bits.push(space(({' ':.17,' ':.09,' ':.22,' ':.33,' ':.25,' ':.167,' ':1})[ch]??.30));
        }else bits.push(leaf(aliases.get(ch)??ch));
      }
      return bits.length===1?bits[0]:group('row',bits);
    }
    case 'mrow':case 'mstyle':case 'mtd':case 'mtr':case 'mpadded':
      if(t.type==='mpadded')need(false,'UNSUPPORTED_LATEX','暂不支持指定内部尺寸的公式。');
      return row();
    case 'mspace': {
      const match=/^([+-]?[0-9.]+)em$/.exec(a.width);
      need(match&&Math.abs(+match[1])<=12,'UNSUPPORTED_LATEX','暂不支持这个公式间距。');
      return space(+match[1]);
    }
    case 'mfrac':
      return group('fraction',kids.map(rec),{bar:a.linethickness!=='0px'&&a.linethickness!=='0em'&&a.linethickness!=='0'});
    case 'msqrt': return group('root',[row()]);
    case 'mroot': return group('root',kids.map(rec));
    case 'msup':case 'msub':case 'msubsup':
      return group('script',kids.map(rec),{sub:t.type!=='msup',sup:t.type!=='msub'});
    case 'mover':case 'munder':case 'munderover': {
      const mark=mathText(kids[1]);
      if((a.accent==='true'||a.accentunder==='true'||mark==='‾')&&kids.length===2) {
        const style=t.type==='munder'?'underline':accents[mark];
        need(style,'UNSUPPORTED_LATEX','暂不支持该重音符号。',{mark});
        return group('accent',[rec(kids[0])],{mark:style});
      }
      return group('limits',kids.map(rec),{sub:t.type!=='mover',sup:t.type!=='munder'});
    }
    case 'mtable': {
      const widths=kids.map(n=>n.children.length);
      need(kids.length&&kids.length<=32&&Math.max(...widths)<=24,'FORMULA_LIMIT','矩阵过大。');
      return group('grid',kids.flatMap(r=>r.children.map(rec)),{widths,align:(a.columnalign||'center').split(' '),tight:a.columnspacing==='0em'});
    }
    case 'menclose':need(a.notation==='box','UNSUPPORTED_LATEX','仅支持矩形公式框。');return group('box',[row()]);
    default:need(false,'UNSUPPORTED_LATEX','公式结构暂不支持。',{tag:t.type});
  }
}
function latex(src,display,style,notices) {
  need(src.trim()&&src.length<=6000,'FORMULA_LIMIT','公式不可为空，单式最多 6000 个字符。');
  let tree;
  try{
    // Pinned KaTeX converts to MathML nodes without evaluating an HTML string.
    tree=katex.__renderToDomTree(src,{output:'mathml',displayMode:display,throwOnError:true,
      trust:false,strict:'ignore',maxExpand:800,maxSize:12,globalGroup:false,macros:{}});
  }catch(e){need(false,'LATEX_ERROR',e.message.slice(0,220),{position:e.position});}
  const math=tree.children.find(n=>n.type==='math');
  const body=math?.children[0]?.children?.[0];
  need(body,'LATEX_ERROR','无法获取公式。');
  const variants=new Set();
  const node=group('math',[mathTree(body,0,variants)],{display,style,source:src});
  if(variants.size)notices.push({code:'MATH_VARIANT',message:'公式字体使用个人笔迹，未区分字体变体。',variants:[...variants]});
  const chars=flatten(node);
  need(chars.length<=1024&&chars.some(c=>c.kind==='char'),'FORMULA_LIMIT','单式需有可见字符且不超过 1024 个字位。');
  return node;
}
function plain(text,style){
  return Array.from(text.replace(/\r\n?/g,'\n'),c=>{
    if(c==='\n')return {kind:'break'};
    if(/\s/u.test(c))return {kind:'space',c,width:null};
    return {...leaf(c),style};
  });
}
function mixed(text,style,notices) {
  const items=[];let buf='';
  const flush=()=>{items.push(...plain(buf,style));buf='';};
  for(let j=0;j<text.length;){
    if(text.startsWith('\\$',j)){buf+='$';j+=2;continue;}
    const opener=text.startsWith('\\(',j)?'\\(':text[j]==='$'?'$':null;
    if(!opener){buf+=text[j++];continue;}
    need(!text.startsWith('$$',j),'MATH_DELIMITER','整条公式请用 latex 字段，行内用单个美元符号。',{offset:j});
    const closer=opener==='$'?'$':'\\)';
    let end=j+opener.length;
    for(;end<text.length;end++){
      if(text.startsWith(closer,end))break;
      if(text[end]==='\\')end++;
    }
    need(end<text.length,'MATH_DELIMITER','行内公式未闭合。可改用 content 数组，或转义文字中的美元符号。',{offset:j});
    flush();items.push(latex(text.slice(j+opener.length,end),false,style,notices));j=end+closer.length;
  }
  flush();return items;
}
export function parseWriting(entry,defaults={}){
  const items=[],notices=[];
  if(entry.latex!==undefined)items.push(latex(entry.latex,true,{},notices));
  else if(entry.text!==undefined)items.push(...(entry.literal?plain(entry.text,{}):mixed(entry.text,{},notices)));
  else for(const item of entry.content){
    if(typeof item==='string'){items.push(...plain(item,{}));continue;}
    const {text,latex:tex,...style}=item;
    if(text!==undefined)items.push(...plain(text,style));
    else items.push(latex(tex,false,style,notices));
  }
  const all=items.flatMap(x=>flatten(x));
  need(all.length<=16000,'TEXT_LIMIT','单次书写太长，请按段落拆分。');
  need(all.some(n=>n.kind==='char'),'EMPTY_TEXT','书写内容为空。');
  for(let i=0;i<all.length;i++)all[i].ix=i;
  return {items,all,notices};
}

import {box,midpoint,resize,shifted,rule,glyph,gap} from './geometry.mjs';
import {need,clamp} from './base.mjs';
import {flatten} from './content.mjs';

function row(parts,color,inline=false) {
  let pos=0,prev=null,space=0,pad=false;
  const draw=[];
  let first,last;
  // Preserve hand-drawn bracket width around tall, stacked operands.
  const stack=[];
  for(let i=0;i<parts.length;i++){
    const z=parts[i]; if(!z.first||z.first!==z.last)continue;
    const c=z.first.c;
    if('([{（'.includes(c))stack.push(i);
    else if(')]}）'.includes(c)&&stack.length){
      const j=stack.pop(),body=parts.slice(j+1,i).filter(y=>y.draw?.length);
      if(!body.length)continue;
      const t=Math.min(...body.map(y=>y.t)),b=Math.max(...body.map(y=>y.b));
      if(b-t>1.34){
        for(const k of [i,j]){
          const raw=parts[k];const s=(b-t+.145)/raw.h;
          const f=resize(raw,Math.min(1.54,1+.095*(s-1)),s,1);
          parts[k]=box(shifted(f,0,(t+b)/2-midpoint(f)),f.first,f.last);
        }
      }
    }
  }
  for(let i=0;i<parts.length;i++){
    const z=parts[i];
    if(z.isSpace){
      if(z.width!=null)space+=z.width;
      else if(!prev||pad||z.c!==' ')space+=z.c==='\t'?1.4:z.c==='　'?.9:.35;
      if(z.width==null)pad=true;
      continue;
    }
    if(!z.draw.length)continue;
    let between=prev?gap(prev,z,pad):0;
    if(prev && (z.isMath||prev.isMath))between=clamp(between,.12,.42);
    if(prev&&prev.last&&z.first&&prev.last.c==='−'&&(prev.unary||i===1))between=.078;
    pos+=Math.max(-.04,space+(space&&!pad?0:between));
    draw.push(...shifted(z,pos,0));pos+=z.w;
    first??=z.first;last=z.last;prev=z;space=0;pad=false;
  }
  if(!draw.length)return box([],null);
  const result=box(draw,first,last);
  if(!inline)result.advance=pos+space;
  return result;
}
export function layoutRow(nodes,model,opts,seed) {
  const raw=nodes.flatMap(t=>flatten(t));
  const chars=raw.filter(x=>x.kind==='char');
  if(!chars.length)return box([],null);
  const text=raw.map(t=>t.kind==='char'?t.proxy:(t.c||' ')).join('');
  const generated=model.line(text,seed,opts);
  need(generated.length===chars.length,'MODEL_MISMATCH','行内字位数异常。');
  let next=0;
  const calc=(node,style={},inMath=false)=>{
    const color=style.color??opts.color;
    const sw=clamp(opts.thickness*.067,.022,.133);
    const mark=(q,role)=>rule(q,color,sw,role);
    if(node.kind==='space')return {...node,isSpace:true};
    if(node.kind==='char'){
      const g=generated[next++];
      need(g.char===node.proxy,'MODEL_MISMATCH','行内字符索引失配。');
      return glyph(g,node,opts,node.style||style);
    }
    if(node.kind==='math'){
      const m=calc(node.children[0],{...node.style,display:node.display},true);
      return {...m,isMath:true};
    }
    const children=node.children.map(k=>calc(k,style,inMath));
    if(node.kind==='row')return row(children,color,inMath);
    const [a,b,d]=children;
    const done=p=>box(p,a.first,children.at(-1).last);
    const scale=(x,s)=>resize(x,s,s,s);
    const center=(x,w,y)=>shifted(x,(w-x.w)/2,y);
    if(node.kind==='fraction'){
      const f=style.display?.873:.805;
      const n=scale(a,f),m=scale(b,f),w=Math.max(n.w,m.w)+.305;
      const distance=node.bar?.151:.086;
      const p=[...center(n,w,-distance-n.b),...center(m,w,distance-m.t)];
      if(node.bar)p.push(mark([[0,-.004],[w*.55,-.017],[w,-.008]],'fraction'));
      return done(p);
    }
    if(node.kind==='root'){
      const low=a.b+.035,hi=a.t-.165;
      const j=b?scale(b,.52):null;
      const x=j?Math.max(.04,j.w-.185):0;
      const p=shifted(a,x+.686,0);
      p.push(mark([[x+.01,low-.41],[x+.119,low-.477],[x+.303,low-.026],[x+.337,low],[x+.552,hi+.017],[x+.66,hi],[x+.63+.5*a.w,hi-.014],[x+.77+a.w,hi+.005]],'root'));
      if(j)p.push(...shifted(j,0,low-.56-j.b));
      return done(p);
    }
    if(node.kind==='script'||node.kind==='limits'){
      const bottom=node.sub?scale(b,.637):null,top=node.sup?scale(node.sub?d:b,.637):null;
      if(node.kind==='limits'){
        const w=Math.max(a.w,bottom?.w||0,top?.w||0);
        const p=center(a,w,0);
        if(bottom)p.push(...center(bottom,w,a.b+.085-bottom.t));
        if(top)p.push(...center(top,w,a.t-.095-top.b));
        return done(p);
      }
      const p=shifted(a,0,0);
      let dy=top?Math.min(-.393,a.t+.068)-midpoint(top):0;
      let by=bottom?Math.max(.39,a.b+.028)-midpoint(bottom):0;
      if(bottom&&top&&by+bottom.t<dy+top.b+.08)by=dy+top.b+.08-bottom.t;
      if(bottom)p.push(...shifted(bottom,a.w+.053,by));
      if(top)p.push(...shifted(top,a.w+.051,dy));
      return done(p);
    }
    if(node.kind==='accent'){
      const p=a.draw.slice(),y=node.mark==='underline'?a.b+.144:a.t-.148,w=Math.max(.21,a.w);
      if(node.mark==='bar'||node.mark==='underline')p.push(mark([[0,y],[w,y-.016]],node.mark));
      else if(node.mark==='vector'){
        p.push(mark([[0,y],[w,y-.014],[w-.152,y-.113]],'vector'),mark([[w,y-.014],[w-.136,y+.048]],'vector'));
      }else if(node.mark==='hat')p.push(mark([[0,y],[w/2,y-.148],[w,y]],'hat'));
      else if(node.mark==='tilde')p.push(mark([[0,y],[w*.32,y-.08],[w*.7,y+.025],[w,y-.05]],'tilde'));
      else for(const x of node.mark==='dot'?[w/2]:[w*.25,w*.75])p.push(mark([[x,y],[x+.021,y+.019]],node.mark));
      return done(p);
    }
    if(node.kind==='box'){
      const p=shifted(a,.204,0),t=a.t-.184,y=a.b+.186,w=a.w+.405;
      p.push(mark([[0,t],[w,t],[w,y],[0,y],[0,t]],'box'));return done(p);
    }
    if(node.kind==='grid'){
      const n=Math.max(...node.widths);
      const widths=Array(n).fill(0);let j=0,rows=[];
      for(const size of node.widths){
        const elements=children.slice(j,j+size);j+=size;
        elements.forEach((item,i)=>{widths[i]=Math.max(widths[i],item.w);});
        rows.push(elements);
      }
      let y=0;const p=[];
      for(const elements of rows){
        const t=Math.min(-.34,...elements.map(q=>q.t)),b=Math.max(.34,...elements.map(q=>q.b));
        let x=0;
        elements.forEach((item,i)=>{
          const adjust=({left:0,center:.5,right:1})[node.align[i]??node.align[0]]??.5;
          p.push(...shifted(item,x+adjust*(widths[i]-item.w),y-t));
          x+=widths[i]+(node.tight?(i%2===0?.16:1.3):.69);
        });y+=b-t+.439;
      }
      const g=done(p);return box(shifted(g,0,-midpoint(g)),g.first,g.last);
    }
    need(false,'INTERNAL_MATH','暂不支持的结构。');
  };
  const result=calc({kind:'row',children:nodes});
  need(next===chars.length,'MODEL_MISMATCH','公式与实际笔画数量不一致。');
  return result;
}

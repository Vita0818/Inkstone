"""Position-indexed PDF ink. No OCR and no shifts when cells are blank."""
import os
import math
from pathlib import Path
import pymupdf as pdf


def sheet_pdf(sheet):
    fonts = [os.environ.get("INKSTONE_CJK_FONT", ""), "/System/Library/Fonts/STHeiti Light.ttc",
             "/System/Library/Fonts/Hiragino Sans GB.ttc", "/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc"]
    path = next((f for f in fonts if f and Path(f).is_file()), None)
    font = pdf.Font(fontfile=path) if path else pdf.Font("china-s")
    doc = pdf.open()
    p = doc.new_page(width=sheet["width"], height=sheet["height"])
    teal = (.02,.39,.39)
    def put(x,y,t,n=11,color=(.10,.21,.28),align=0):
        if not all(c.isspace() or font.has_glyph(ord(c)) for c in t):
            raise ValueError("标签字体不支持该字，请设置 INKSTONE_CJK_FONT。")
        p.insert_text((x-align*font.text_length(t,fontsize=n),y), t,
                      fontname="handlabel" if path else "china-s",fontfile=path,fontsize=n,color=color)
    p.draw_rect((30,26,34,49),color=None,fill=teal)
    put(44,45,"个人笔迹补字格纸",20)
    p.insert_text((398,44),"INKSTONE  /  "+sheet['tag'],fontname="helv",fontsize=11,color=teal)
    put(30,77,"在示范字下方用黑笔写字，每格一字。可以跳格，尽量别碰线。")
    for g in sheet['cells']:
        l,t,r,b = g['box']
        put((l+r)/2,t-12,g['text'],21,align=.5)
        p.draw_rect(g['box'],color=(.66,.76,.79),width=.5)
    put(30,808,"请导出含矢量笔迹的整页 PDF，保留纸张原尺寸。",11,teal)
    doc.subset_fonts()
    return doc.tobytes(deflate=True,garbage=4)


def extract(sheet, filename, excluded):
    doc=pdf.open(filename)
    if len(doc)!=1 or doc.needs_pass:raise ValueError("请单独提供对应的一页。")
    p=doc[0]
    sx,sy=sheet['width']/p.rect.width,sheet['height']/p.rect.height
    if p.rotation or abs(sx/sy-1)>.018:raise ValueError("格纸有裁切或旋转。")
    txt=p.get_text()
    if 'INKSTONE' in txt and sheet['tag'] not in txt:raise ValueError("格纸与 sheet_id 不匹配。")
    cells=sheet['cells']
    rectangles=[pdf.Rect(t['box']) for t in cells]
    slots=[[]for t in cells]
    flags=set()
    clips=[]
    for op in p.get_cdrawings(extended=True):
        level=op.get('level',0)
        while clips and clips[-1][0]>=level:clips.pop()
        if op['type']=='clip':
            r=pdf.Rect(op['scissor'])
            if clips:r &= clips[-1][1]
            clips.append((level,r))
            continue
        if op['type'] not in ('f','fs','s') or 'rect' not in op:continue
        col=op.get('fill') or op.get('color')
        if not col or max(col)>.5:continue
        r=pdf.Rect(op['rect'])
        if clips and not clips[-1][1].contains((r.tl+r.br)*.5):continue
        b=pdf.Rect(r.x0*sx,r.y0*sy,r.x1*sx,r.y1*sy)
        if b.width*b.height>sheet['width']*sheet['height']*.35:continue
        mid=(b.tl+b.br)*.5
        i=next((i for i,rect in enumerate(rectangles) if rect.contains(mid)),None)
        if i is None:continue
        box=rectangles[i]
        if not (box+(-.6,-.6,.6,.6)).contains(b) and (b.x0<box.x0-.6 or b.y0<box.y0-.6 or b.x1>box.x1+.6 or b.y1>box.y1+.6):
            flags.add(i)
            flags.update(j for j,other in enumerate(rectangles) if other.intersects(b))
        def local(pt):
            return [round((v*scale-origin)*25.4/72.,6) for v,scale,origin in zip(pt,(sx,sy),box.tl)]
        cmds=[];last=None
        for part in op['items']:
            cmd=part[0]
            if cmd in ('l','c'):
                if part[1]!=last:cmds.append([0,*local(part[1])])
                cmds.append([1 if cmd=='l' else 2,*[n for v in part[2:]for n in local(v)]])
                last=part[-1]
            elif cmd=='re':
                r=pdf.Rect(part[1]);ps=[r.tl,r.tr,r.br,r.bl,r.tl]
                cmds.extend([[int(j>0),*local(pt)] for j,pt in enumerate(ps)]);last=None
            else:flags.add(i)
        if cmds:
            entry=[int(op.get('even_odd',False)),cmds]
            if op['type']=='s':entry.append(float(op.get('width',1))*sx*25.4/72)
            slots[i].append(entry)
    samples=[];empty=[];warnings=[]
    for i,ops in enumerate(slots):
        if i+1 in excluded:continue
        if i in flags:
            warnings.append([i+1,'crosses_border_or_unknown_shape']);continue
        if not ops:empty.append(i+1);continue
        pts=[[v[-2],v[-1]] for op in ops for v in op[1]]
        xs,ys=zip(*pts)
        if max(max(xs)-min(xs),max(ys)-min(ys))<.55:
            warnings.append([i+1,'too_small']);continue
        samples.append(dict(index=i+1,text=cells[i]['text'],kind='han',page=1,outline=ops))
    return dict(samples=samples,warnings=warnings,empty=empty,
                notice=None if sheet['tag'] in txt else '导出页未保留格纸标识，请核对格位。')

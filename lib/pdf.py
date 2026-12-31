"""PDF I/O in a separate process. The server supplies validated geometry, never program text."""
import io
import json
import math
import sys
import zlib
import pymupdf as pdf

MM = 72 / 25.4
pdf.TOOLS.mupdf_display_errors(False)
pdf.TOOLS.mupdf_display_warnings(False)


def require(test, message):
    if not test:
        raise ValueError(message)


def read_background(source):
    if not source:
        return pdf.open()
    doc = pdf.open(source)
    require(doc.is_pdf and not doc.needs_pass and 0 < len(doc) <= 150, "需使用无密码的 PDF 底版，最多 150 页。")
    return doc


def overlay(doc, p, commands):
    if not commands:
        return
    # Layout units start at the top-left of the visible crop in reading orientation.
    m = pdf.Matrix(MM, MM) * p.derotation_matrix * ~p.transformation_matrix
    buf = ('\nq ' + ' '.join(f'{x:.9f}' for x in m) + ' cm\n' + commands + '\nQ\n').encode('ascii')
    p.wrap_contents()
    r = doc.get_new_xref()
    doc.update_object(r, '<< >>')
    doc.update_stream(r, buf, compress=True)
    refs = p.get_contents() + [r]
    doc.xref_set_key(p.xref, 'Contents', '[' + ' '.join(f'{x} 0 R' for x in refs) + ']')


def page_image(p, dpi):
    require((p.rect.width / 72 * dpi) * (p.rect.height / 72 * dpi) <= 52e6, '渲染像素过多，请降低 dpi。')
    return p.get_pixmap(dpi=dpi, colorspace=pdf.csRGB, alpha=False)


def flattened(doc, dpi):
    dst = pdf.open()
    for original in doc:
        pix = page_image(original, dpi)
        dest = dst.new_page(width=original.rect.width, height=original.rect.height)
        # Use lossless RGB so colored pages and individual ink colors survive round-trips.
        r = dst.get_new_xref()
        dst.update_object(r, f'<< /Type /XObject /Subtype /Image /Width {pix.width} /Height {pix.height} /BitsPerComponent 8 /ColorSpace /DeviceRGB >>')
        dst.update_stream(r, zlib.compress(pix.samples_mv, 5), compress=False)
        dst.xref_set_key(r, 'Filter', '/FlateDecode')
        dest.insert_image(dest.rect, xref=r, keep_proportion=False)
    toc = doc.get_toc()
    if toc:
        dst.set_toc(toc)
    return dst


def main(job):
    if job['action'] in ('sheet','extract'):
        from pathlib import Path
        sys.path.insert(0,str(Path(__file__).resolve().parent))
        from sampling import sheet_pdf,extract
        if job['action']=='sheet':return sheet_pdf(job['sheet'])
        return json.dumps(extract(job['sheet'],job['file'],job['exclude']),ensure_ascii=False).encode()
    doc = read_background(job.get('background'))
    if job['action'] == 'inspect':
        return json.dumps([dict(width=p.rect.width/MM, height=p.rect.height/MM, rotation=p.rotation) for p in doc]).encode()
    if not len(doc):
        for p in job['pages']:
            doc.new_page(width=p['width']*MM, height=p['height']*MM)
    require(len(doc) == len(job['pages']), '底版页数已变。')
    for i, item in enumerate(job['pages']):
        p = doc[i]
        require(abs(p.rect.width/MM - item['width']) < .01 and abs(p.rect.height/MM - item['height']) < .01, '底版尺寸已变。')
        overlay(doc, p, item['commands'])
    fmt = job['format']
    if fmt == 'png':
        return page_image(doc[job['page']-1], job['dpi']).tobytes('png')
    if fmt == 'raster_pdf':
        doc = flattened(doc, job['dpi'])
    if job.get('background') is None or fmt == 'raster_pdf':
        doc.set_metadata({'creator': 'Inkstone', 'subject': 'Handwriting'})
    return doc.tobytes(garbage=3, deflate=True)


if __name__ == '__main__':
    try:
        sys.stdout.buffer.write(main(json.load(sys.stdin)))
    except Exception as exc:
        print(str(exc), file=sys.stderr)
        sys.exit(2)

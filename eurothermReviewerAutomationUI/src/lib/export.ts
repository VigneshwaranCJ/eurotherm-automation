// Downloads (CSV, PDF) and the clipboard. Built in the browser: no internet or add-ons needed.

export function saveFile(blob: Blob, name: string): void {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob); a.download = name
  document.body.appendChild(a); a.click(); a.remove()
  setTimeout(() => URL.revokeObjectURL(a.href), 2000)
}

/** Every CSV: quoted cells, CRLF lines and a UTF-8 BOM so Excel shows °C, → and · correctly. */
export function saveCsv(head: string[], rows: (string | number)[][], name: string): void {
  // Text starting with = + - @ (or tab / CR) would be read as a formula by Excel: an apostrophe keeps it text.
  const q = (v: string | number | null | undefined) => {
    const t = typeof v === 'string' && /^[=+\-@\t\r]/.test(v) ? `'${v}` : String(v ?? '')
    return `"${t.replace(/"/g, '""')}"`
  }
  const csv = [head, ...rows].map((r) => r.map(q).join(',')).join('\r\n')
  saveFile(new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8' }), name)
}

/** Copies text; true when it worked. The async API first, then the older copy command (file:// and http pages). */
export async function copyText(text: string): Promise<boolean> {
  try { await navigator.clipboard.writeText(text); return true } catch { /* fall back below */ }
  const ta = document.createElement('textarea')
  ta.value = text; ta.setAttribute('readonly', ''); ta.style.cssText = 'position:fixed;opacity:0'
  document.body.appendChild(ta); ta.select()
  let ok: boolean
  try { ok = document.execCommand('copy') } catch { ok = false }
  ta.remove()
  return ok
}

// A small A4-landscape PDF of tables (Helvetica, WinAnsi). Text outside Latin-1 is replaced.
const pdfText = (v: unknown): string => String(v ?? '').replace(/→/g, '->').replace(/[·•]/g, '-').replace(/[–—]/g, '-').replace(/…/g, '...')
  .replace(/[“”]/g, '"').replace(/[‘’]/g, "'").replace(/[^\x20-\x7e\xa0-\xff]/g, '?')
const pdfEsc = (v: unknown): string => pdfText(v).replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)')
function fitText(v: unknown, w: number, size: number): string { const t = pdfText(v), max = Math.max(2, Math.floor(w / (size * 0.52))); return t.length > max ? t.slice(0, max - 3) + '...' : t }

/** A table column; w is a fraction of the page width. */
export interface PdfColumn { h: string; w: number; align?: 'r' }
export interface PdfSection { heading?: string; columns: PdfColumn[]; rows: (string | number)[][]; empty?: string }
export interface PdfDoc { title: string; subtitle?: string; meta?: string[]; footer?: string; sections: PdfSection[] }

export function buildPdf(doc: PdfDoc): Blob {
  const W = 842, H = 595, M = 36, UW = W - 2 * M, pages: string[][] = []
  let ops: string[] = [], y = 0
  const newPage = () => { ops = []; pages.push(ops); y = H - M }
  const text = (x: number, yy: number, str: unknown, size = 9, bold = false, col = '0.07 0.09 0.15') => ops.push(`BT ${col} rg /${bold ? 'F2' : 'F1'} ${size} Tf ${x.toFixed(1)} ${yy.toFixed(1)} Td (${pdfEsc(str)}) Tj ET`)
  const rect = (x: number, yy: number, w: number, h: number, fill: string) => ops.push(`${fill} rg ${x.toFixed(1)} ${yy.toFixed(1)} ${w.toFixed(1)} ${h.toFixed(1)} re f`)
  const rule = (yy: number, col = '0.86 0.88 0.91', wd = 0.5) => ops.push(`${col} RG ${wd} w ${M} ${yy.toFixed(1)} m ${M + UW} ${yy.toFixed(1)} l S`)
  newPage()
  text(M, y - 14, doc.title, 16, true); y -= 24
  text(M, y - 4, doc.subtitle || '', 9.5, false, '0.35 0.39 0.45'); y -= 14
  rule(y - 2, '0.11 0.36 0.75', 1.5); y -= 16;
  (doc.meta || []).forEach((m) => { text(M, y, m, 9); y -= 13 })
  y -= 6
  for (const sec of doc.sections) {
    if (y < M + 90) newPage()
    if (sec.heading) { text(M, y - 6, sec.heading, 11.5, true); y -= 20 }
    const xs: number[] = []; let x = M; sec.columns.forEach((c) => { xs.push(x); x += c.w * UW })
    const cell = (k: number, v: unknown, size: number, bold: boolean, col?: string) => {
      const c = sec.columns[k], cw = c.w * UW - 8, t = fitText(v, cw, size)
      const tx = c.align === 'r' ? xs[k] + c.w * UW - 4 - t.length * size * 0.5 : xs[k] + 4
      text(tx, y - 11.5, t, size, bold, col)
    }
    const head = () => { rect(M, y - 17, UW, 17, '0.95 0.96 0.98'); sec.columns.forEach((c, k) => cell(k, c.h.toUpperCase(), 7, true, '0.35 0.39 0.45')); y -= 17; rule(y) }
    head()
    if (!sec.rows.length) { text(M + 4, y - 12, sec.empty || 'No rows match.', 9, false, '0.35 0.39 0.45'); y -= 18 }
    for (const r of sec.rows) {
      if (y < M + 34) { newPage(); head() }
      r.forEach((v, k) => cell(k, v, 8.5, false))
      y -= 16; rule(y)
    }
    y -= 18
  }
  const N = pages.length
  pages.forEach((p, n) => {
    const pg = `Page ${n + 1} of ${N}`
    p.push(`0.86 0.88 0.91 RG 0.5 w ${M} 30 m ${M + UW} 30 l S`)
    p.push(`BT 0.42 0.45 0.5 rg /F1 7.5 Tf ${M} 18 Td (${pdfEsc(doc.footer || '')}) Tj ET`)
    p.push(`BT 0.42 0.45 0.5 rg /F1 7.5 Tf ${(M + UW - pg.length * 3.9).toFixed(1)} 18 Td (${pg}) Tj ET`)
  })
  const objs: (string | null)[] = [null, '<< /Type /Catalog /Pages 2 0 R >>', `<< /Type /Pages /Kids [${pages.map((_, n) => `${5 + n * 2} 0 R`).join(' ')}] /Count ${N} >>`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>', '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>']
  pages.forEach((p, n) => {
    const c = p.join('\n')
    objs[5 + n * 2] = `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${6 + n * 2} 0 R >>`
    objs[6 + n * 2] = `<< /Length ${c.length} >>\nstream\n${c}\nendstream`
  })
  objs.push(`<< /Title (${pdfEsc(doc.title)}) /Producer (Report Runner) /Creator (Report Runner) >>`)
  const info = objs.length - 1
  let out = '%PDF-1.4\n%\xe2\xe3\xcf\xd3\n'; const offs: number[] = []
  for (let k = 1; k < objs.length; k++) { offs[k] = out.length; out += `${k} 0 obj\n${objs[k]}\nendobj\n` }
  const xref = out.length
  out += `xref\n0 ${objs.length}\n0000000000 65535 f \n${offs.slice(1).map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`
  out += `trailer\n<< /Size ${objs.length} /Root 1 0 R /Info ${info} 0 R >>\nstartxref\n${xref}\n%%EOF\n`
  const bytes = new Uint8Array(out.length); for (let k = 0; k < out.length; k++) bytes[k] = out.charCodeAt(k) & 255
  return new Blob([bytes], { type: 'application/pdf' })
}

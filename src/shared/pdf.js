/**
 * SnapScroll Pure-JS Offline PDF Generator (PDF 1.4)
 * Embeds JPEG slices directly with zero external libraries.
 * Supports: 'auto' (single tall page), 'a4' (multi-page), 'letter' (multi-page).
 */

const SnapPDF = (() => {
  function dataUrlToUint8(dataUrl) {
    const base64 = dataUrl.split(',')[1];
    const bin = atob(base64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) {
      bytes[i] = bin.charCodeAt(i);
    }
    return bytes;
  }

  function strToBytes(str) {
    const out = new Uint8Array(str.length);
    for (let i = 0; i < str.length; i++) {
      out[i] = str.charCodeAt(i) & 0xff;
    }
    return out;
  }

  function concatBytes(chunks) {
    let total = 0;
    for (const c of chunks) total += c.length;
    const result = new Uint8Array(total);
    let offset = 0;
    for (const c of chunks) {
      result.set(c, offset);
      offset += c.length;
    }
    return result;
  }

  /**
   * Build a PDF Blob from a source HTMLCanvasElement.
   * @param {HTMLCanvasElement} sourceCanvas
   * @param {'auto'|'a4'|'letter'} pageSize
   * @param {number} jpegQuality
   * @param {{ showFooter?: boolean, title?: string }} opts
   */
  function generateFromCanvas(sourceCanvas, pageSize = 'auto', jpegQuality = 0.92, opts = {}) {
    const showFooter = opts.showFooter !== false && pageSize !== 'auto';
    const docTitle = String(opts.title || 'SnapScroll').replace(/[()\\]/g, '').slice(0, 48);
    const w = sourceCanvas.width;
    const h = sourceCanvas.height;

    const slices = [];

    if (pageSize === 'auto') {
      // Scale to comfortable PDF width (points), capped safely for PDF viewers (max 14400pt)
      const ptW = Math.min(w * 0.75, 1440);
      const scale = ptW / w;
      let ptH = h * scale;

      if (ptH <= 14000) {
        const tmp = document.createElement('canvas');
        tmp.width = w;
        tmp.height = h;
        const tctx = tmp.getContext('2d');
        tctx.fillStyle = '#ffffff';
        tctx.fillRect(0, 0, w, h);
        tctx.drawImage(sourceCanvas, 0, 0);
        slices.push({
          jpeg: dataUrlToUint8(tmp.toDataURL('image/jpeg', jpegQuality)),
          imgW: w,
          imgH: h,
          pageW: ptW,
          pageH: ptH
        });
      } else {
        // Split very tall images across multiple auto-width pages
        const maxSliceH = Math.floor(14000 / scale);
        for (let y = 0; y < h; y += maxSliceH) {
          const sliceH = Math.min(maxSliceH, h - y);
          const tmp = document.createElement('canvas');
          tmp.width = w;
          tmp.height = sliceH;
          const tctx = tmp.getContext('2d');
          tctx.fillStyle = '#ffffff';
          tctx.fillRect(0, 0, w, sliceH);
          tctx.drawImage(sourceCanvas, 0, y, w, sliceH, 0, 0, w, sliceH);
          slices.push({
            jpeg: dataUrlToUint8(tmp.toDataURL('image/jpeg', jpegQuality)),
            imgW: w,
            imgH: sliceH,
            pageW: ptW,
            pageH: sliceH * scale
          });
        }
      }
    } else {
      // Standard page dimensions in points (72 pt/in)
      const pageW = pageSize === 'letter' ? 612 : 595.28;
      const pageH = pageSize === 'letter' ? 792 : 841.89;
      const margin = 20;
      const contentW = pageW - margin * 2;
      const contentH = pageH - margin * 2;

      const pxPerPt = w / contentW;
      const slicePxH = Math.max(1, Math.floor(contentH * pxPerPt));

      for (let y = 0; y < h; y += slicePxH) {
        const curH = Math.min(slicePxH, h - y);
        const tmp = document.createElement('canvas');
        tmp.width = w;
        tmp.height = curH;
        const tctx = tmp.getContext('2d');
        tctx.fillStyle = '#ffffff';
        tctx.fillRect(0, 0, w, curH);
        tctx.drawImage(sourceCanvas, 0, y, w, curH, 0, 0, w, curH);

        const drawW = contentW;
        const drawH = (curH / w) * contentW;
        slices.push({
          jpeg: dataUrlToUint8(tmp.toDataURL('image/jpeg', jpegQuality)),
          imgW: w,
          imgH: curH,
          pageW,
          pageH,
          drawX: margin,
          drawY: pageH - margin - drawH,
          drawW,
          drawH
        });
      }
    }

    // Construct PDF objects
    const objects = [];
    const addObj = (content) => {
      objects.push(content);
      return objects.length; // 1-indexed object number
    };

    const catalogId = addObj(null); // placeholder 1
    const pagesId = addObj(null);   // placeholder 2
    const fontId = showFooter
      ? addObj('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>')
      : null;
    const pageIds = [];

    slices.forEach((s, idx) => {
      const imgName = `/Im${idx + 1}`;
      const imgId = addObj({
        header: `<< /Type /XObject /Subtype /Image /Width ${s.imgW} /Height ${s.imgH} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${s.jpeg.length} >>\nstream\n`,
        binary: s.jpeg,
        footer: `\nendstream`
      });

      const dx = (s.drawX ?? 0).toFixed(2);
      const dy = (s.drawY ?? 0).toFixed(2);
      const dw = (s.drawW ?? s.pageW).toFixed(2);
      const dh = (s.drawH ?? s.pageH).toFixed(2);
      let stream = `q\n${dw} 0 0 ${dh} ${dx} ${dy} cm\n${imgName} Do\nQ\n`;
      if (showFooter && fontId) {
        const footerTxt = `Page ${idx + 1} of ${slices.length}  -  ${docTitle}`;
        stream += `BT\n/F1 8 Tf\n0.45 0.45 0.5 rg\n20 9 Td\n(${footerTxt}) Tj\nET\n`;
      }

      const contentId = addObj(
        `<< /Length ${stream.length} >>\nstream\n${stream}endstream`
      );

      const fontRes = showFooter && fontId ? ` /Font << /F1 ${fontId} 0 R >>` : '';
      const pageId = addObj(
        `<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 ${s.pageW.toFixed(2)} ${s.pageH.toFixed(2)}] /Resources << /XObject << ${imgName} ${imgId} 0 R >>${fontRes} >> /Contents ${contentId} 0 R >>`
      );
      pageIds.push(pageId);
    });

    objects[catalogId - 1] = `<< /Type /Catalog /Pages ${pagesId} 0 R >>`;
    objects[pagesId - 1] = `<< /Type /Pages /Kids [${pageIds.map(id => `${id} 0 R`).join(' ')}] /Count ${pageIds.length} >>`;

    const chunks = [strToBytes('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n')];
    const offsets = [0];
    let cursor = chunks[0].length;

    objects.forEach((obj, i) => {
      offsets.push(cursor);
      const head = strToBytes(`${i + 1} 0 obj\n`);
      chunks.push(head);
      cursor += head.length;

      if (typeof obj === 'string') {
        const body = strToBytes(`${obj}\nendobj\n`);
        chunks.push(body);
        cursor += body.length;
      } else {
        const hBytes = strToBytes(obj.header);
        const fBytes = strToBytes(`${obj.footer}\nendobj\n`);
        chunks.push(hBytes, obj.binary, fBytes);
        cursor += hBytes.length + obj.binary.length + fBytes.length;
      }
    });

    const xrefOffset = cursor;
    let xref = `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
    for (let i = 1; i <= objects.length; i++) {
      xref += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
    }
    xref += `trailer\n<< /Size ${objects.length + 1} /Root ${catalogId} 0 R >>\nstartxref\n${xrefOffset}\n%%EOF`;
    chunks.push(strToBytes(xref));

    return new Blob([concatBytes(chunks)], { type: 'application/pdf' });
  }

  return { generateFromCanvas };
})();

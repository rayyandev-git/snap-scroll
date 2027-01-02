/**
 * SnapScroll Developer Toolkit (v1.8.0) — On-Demand Content Script
 * Injected strictly when the user clicks a DevKit tool. Zero background overhead.
 * Tools: palette | inspector | spacing | fonts | contrast | images | links
 */

(() => {
  const ROOT_ID = 'snapscroll-devkit-root';

  function cleanup() {
    document.getElementById(ROOT_ID)?.remove();
    if (window.__SNAP_DEVKIT_CLEANUP__) {
      try { window.__SNAP_DEVKIT_CLEANUP__(); } catch {}
      window.__SNAP_DEVKIT_CLEANUP__ = null;
    }
  }

  function rgbToHex(rgb) {
    const m = String(rgb || '').match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/);
    if (!m) return null;
    const toHex = (n) => Number(n).toString(16).padStart(2, '0');
    return `#${toHex(m[1])}${toHex(m[2])}${toHex(m[3])}`.toUpperCase();
  }

  function parseRgb(rgb) {
    const m = String(rgb || '').match(/rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([0-9.]+))?/);
    if (!m) return null;
    return { r: Number(m[1]), g: Number(m[2]), b: Number(m[3]), a: m[4] === undefined ? 1 : Number(m[4]) };
  }

  function luminance({ r, g, b }) {
    const toLin = (c) => {
      const s = c / 255;
      return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
    };
    return 0.2126 * toLin(r) + 0.7152 * toLin(g) + 0.0722 * toLin(b);
  }

  function contrastRatio(c1, c2) {
    const l1 = luminance(c1);
    const l2 = luminance(c2);
    const hi = Math.max(l1, l2);
    const lo = Math.min(l1, l2);
    return (hi + 0.05) / (lo + 0.05);
  }

  function effectiveBgRgb(el) {
    let cur = el;
    while (cur && cur !== document.documentElement) {
      const bg = parseRgb(getComputedStyle(cur).backgroundColor);
      if (bg && bg.a > 0.2) return bg;
      cur = cur.parentElement;
    }
    return { r: 255, g: 255, b: 255, a: 1 };
  }

  function makeShadowPanel(title, width = 340) {
    cleanup();
    const host = document.createElement('div');
    host.id = ROOT_ID;
    host.style.cssText = `position:fixed;top:16px;right:16px;width:${width}px;max-height:78vh;z-index:2147483646;pointer-events:auto;`;
    const sh = host.attachShadow({ mode: 'open' });
    sh.innerHTML = `
      <style>
        .card{background:rgba(24,24,27,0.96);color:#f4f4f5;border:1px solid rgba(255,255,255,0.14);border-radius:14px;padding:12px;box-shadow:0 18px 46px rgba(0,0,0,0.42);font-family:system-ui,-apple-system,Segoe UI,sans-serif;font-size:12px;backdrop-filter:blur(10px);display:flex;flex-direction:column;max-height:76vh}
        .head{display:flex;align-items:center;justify-content:space-between;margin-bottom:9px;gap:8px}
        .head strong{font-size:13px;letter-spacing:-0.01em}
        .x{border:none;background:rgba(255,255,255,0.1);color:#e4e4e7;width:24px;height:24px;border-radius:50%;cursor:pointer;font-size:14px;display:grid;place-items:center;padding:0}
        .x:hover{background:rgba(255,255,255,0.2);color:#fff}
        .body{overflow-y:auto;display:flex;flex-direction:column;gap:7px;padding-right:2px}
        .sw-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:6px}
        .sw{display:flex;flex-direction:column;gap:4px;padding:5px;border-radius:8px;background:rgba(255,255,255,0.06);border:1px solid rgba(255,255,255,0.1);cursor:pointer;color:#e4e4e7;font-size:10.5px;font-family:ui-monospace,monospace}
        .sw i{display:block;height:26px;border-radius:6px;border:1px solid rgba(255,255,255,0.15)}
        .row{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:7px 9px;border-radius:8px;background:rgba(255,255,255,0.06);border:1px solid rgba(255,255,255,0.09)}
        .row small{color:#a1a1aa;font-size:10.5px;display:block}
        .btn{border:none;border-radius:8px;padding:7px 10px;background:#5e6ad2;color:#fff;font:600 11.5px system-ui,sans-serif;cursor:pointer}
        .btn.sec{background:rgba(255,255,255,0.12)}
        .badge{padding:2px 7px;border-radius:999px;font-size:10px;font-weight:700;white-space:nowrap}
        .ok{background:rgba(16,185,129,0.2);color:#34d399}
        .bad{background:rgba(239,68,68,0.2);color:#f87171}
        .warn{background:rgba(245,158,11,0.2);color:#fbbf24}
        .img-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px}
        .img-card{padding:6px;border-radius:8px;background:rgba(255,255,255,0.06);border:1px solid rgba(255,255,255,0.09);display:flex;flex-direction:column;gap:5px}
        .img-card img{width:100%;height:70px;object-fit:contain;border-radius:5px;background:rgba(0,0,0,0.3)}
        pre{margin:0;padding:8px;border-radius:8px;background:rgba(0,0,0,0.35);font:11px/1.45 ui-monospace,monospace;white-space:pre-wrap;color:#e4e4e7}
      </style>
      <div class="card">
        <div class="head">
          <strong>${title}</strong>
          <button class="x" id="dkClose" title="Close (Esc)">×</button>
        </div>
        <div class="body" id="dkBody"></div>
      </div>`;
    document.body.appendChild(host);
    const onEsc = (e) => { if (e.key === 'Escape') cleanup(); };
    document.addEventListener('keydown', onEsc, true);
    sh.getElementById('dkClose').addEventListener('click', cleanup);
    window.__SNAP_DEVKIT_CLEANUP__ = () => document.removeEventListener('keydown', onEsc, true);
    return { sh, body: sh.getElementById('dkBody') };
  }

  function runPalette() {
    const { body } = makeShadowPanel('Color Palette Extractor', 330);
    const counts = new Map();
    const els = Array.from(document.querySelectorAll('body *')).slice(0, 600);
    for (const el of els) {
      if (el.id === ROOT_ID) continue;
      const st = getComputedStyle(el);
      [st.backgroundColor, st.color, st.borderTopColor].forEach((raw) => {
        const rgb = parseRgb(raw);
        if (!rgb || rgb.a < 0.35) return;
        const hex = rgbToHex(raw);
        if (hex) counts.set(hex, (counts.get(hex) || 0) + 1);
      });
    }
    const top = Array.from(counts.entries()).sort((a, b) => b[1] - a[1]).slice(0, 12);
    const grid = document.createElement('div');
    grid.className = 'sw-grid';
    top.forEach(([hex, n]) => {
      const btn = document.createElement('button');
      btn.className = 'sw';
      btn.innerHTML = `<i style="background:${hex}"></i><span>${hex}</span>`;
      btn.title = `Used ${n}× — click to copy`;
      btn.addEventListener('click', () => {
        navigator.clipboard?.writeText(hex).catch(() => {});
        btn.querySelector('span').textContent = 'Copied ✓';
        setTimeout(() => { btn.querySelector('span').textContent = hex; }, 1000);
      });
      grid.appendChild(btn);
    });
    const copyAll = document.createElement('button');
    copyAll.className = 'btn';
    copyAll.textContent = 'Copy CSS Variables (:root)';
    copyAll.addEventListener('click', () => {
      const vars = `:root {\n${top.map(([h], i) => `  --color-${i + 1}: ${h};`).join('\n')}\n}`;
      navigator.clipboard?.writeText(vars).catch(() => {});
      copyAll.textContent = 'Copied CSS Vars ✓';
      setTimeout(() => { copyAll.textContent = 'Copy CSS Variables (:root)'; }, 1200);
    });
    body.appendChild(grid);
    body.appendChild(copyAll);
  }

  function runFonts() {
    const { body } = makeShadowPanel('Font Detector', 320);
    const found = new Map();
    const els = Array.from(document.querySelectorAll('h1,h2,h3,p,a,button,span,li')).slice(0, 400);
    for (const el of els) {
      if (!el.textContent.trim()) continue;
      const st = getComputedStyle(el);
      const fam = st.fontFamily.split(',')[0].replace(/["']/g, '').trim();
      const key = fam;
      if (!found.has(key)) found.set(key, { weights: new Set(), sampleSize: st.fontSize, count: 0 });
      const info = found.get(key);
      info.weights.add(st.fontWeight);
      info.count++;
    }
    Array.from(found.entries()).sort((a, b) => b[1].count - a[1].count).slice(0, 10).forEach(([fam, info]) => {
      const row = document.createElement('div');
      row.className = 'row';
      row.innerHTML = `<div><strong>${fam}</strong><small>Weights: ${Array.from(info.weights).sort().join(', ')} • ${info.sampleSize}</small></div><span class="badge ok">${info.count}×</span>`;
      body.appendChild(row);
    });
    if (body.children.length === 0) body.innerHTML = '<div class="row">No readable fonts detected.</div>';
  }

  function runInspector() {
    const { body } = makeShadowPanel('CSS Inspector (Hover & Click)', 320);
    const pre = document.createElement('pre');
    pre.textContent = 'Hover any element on the page.\nClick to copy its CSS snippet.\nPress Esc to close.';
    body.appendChild(pre);

    const hl = document.createElement('div');
    hl.style.cssText = 'position:fixed;pointer-events:none;border:2px solid #6366f1;background:rgba(99,102,241,0.12);z-index:2147483644;border-radius:3px;display:none';
    document.body.appendChild(hl);

    let lastCss = '';
    const onMove = (e) => {
      const el = e.target;
      if (!el || el.id === ROOT_ID || el.closest(`#${ROOT_ID}`)) return;
      const r = el.getBoundingClientRect();
      const st = getComputedStyle(el);
      Object.assign(hl.style, { display: 'block', left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px` });
      lastCss = `/* <${el.tagName.toLowerCase()}> ${Math.round(r.width)}×${Math.round(r.height)}px */\nfont-family: ${st.fontFamily};\nfont-size: ${st.fontSize};\nfont-weight: ${st.fontWeight};\ncolor: ${rgbToHex(st.color) || st.color};\nbackground: ${rgbToHex(st.backgroundColor) || st.backgroundColor};\npadding: ${st.padding};\nmargin: ${st.margin};\nborder-radius: ${st.borderRadius};`;
      pre.textContent = lastCss;
    };
    const onClick = (e) => {
      if (e.target.closest(`#${ROOT_ID}`)) return;
      e.preventDefault();
      e.stopPropagation();
      if (lastCss) navigator.clipboard?.writeText(lastCss).catch(() => {});
      pre.textContent = `Copied CSS ✓\n\n${lastCss}`;
    };
    document.addEventListener('mousemove', onMove, true);
    document.addEventListener('click', onClick, true);
    const prevClean = window.__SNAP_DEVKIT_CLEANUP__;
    window.__SNAP_DEVKIT_CLEANUP__ = () => {
      prevClean?.();
      document.removeEventListener('mousemove', onMove, true);
      document.removeEventListener('click', onClick, true);
      hl.remove();
    };
  }

  function runContrast() {
    const { body } = makeShadowPanel('WCAG Contrast Checker', 320);
    const info = document.createElement('div');
    info.className = 'row';
    info.innerHTML = '<div><strong>Click any text element</strong><small>Checks foreground vs background contrast ratio</small></div>';
    body.appendChild(info);

    const onClick = (e) => {
      if (e.target.closest(`#${ROOT_ID}`)) return;
      e.preventDefault();
      e.stopPropagation();
      const el = e.target;
      const fg = parseRgb(getComputedStyle(el).color) || { r: 0, g: 0, b: 0 };
      const bg = effectiveBgRgb(el);
      const ratio = contrastRatio(fg, bg);
      const fgHex = rgbToHex(getComputedStyle(el).color) || '#000000';
      const bgHex = `#${[bg.r, bg.g, bg.b].map((n) => n.toString(16).padStart(2, '0')).join('').toUpperCase()}`;
      const aa = ratio >= 4.5;
      const aaa = ratio >= 7.0;
      body.innerHTML = `
        <div class="row"><div><strong>${ratio.toFixed(2)} : 1</strong><small>${fgHex} on ${bgHex}</small></div><span class="badge ${aa ? 'ok' : 'bad'}">${aa ? 'AA PASS' : 'AA FAIL'}</span></div>
        <div class="row"><div><strong>Enhanced (AAA 7:1)</strong><small>Best for long reading text</small></div><span class="badge ${aaa ? 'ok' : 'warn'}">${aaa ? 'AAA PASS' : 'AAA FAIL'}</span></div>
        <div class="row"><small>Click another text element or press Esc to close.</small></div>`;
    };
    document.addEventListener('click', onClick, true);
    const prevClean = window.__SNAP_DEVKIT_CLEANUP__;
    window.__SNAP_DEVKIT_CLEANUP__ = () => {
      prevClean?.();
      document.removeEventListener('click', onClick, true);
    };
  }

  function runSpacing() {
    const { body } = makeShadowPanel('Spacing Ruler (2 Elements)', 310);
    const msg = document.createElement('div');
    msg.className = 'row';
    msg.innerHTML = '<div><strong>Step 1: Click Element A</strong><small>Then hover Element B to see pixel gaps</small></div>';
    body.appendChild(msg);

    let firstRect = null;
    const boxA = document.createElement('div');
    boxA.style.cssText = 'position:fixed;pointer-events:none;border:2px solid #10b981;background:rgba(16,185,129,0.1);z-index:2147483644;display:none';
    const boxB = document.createElement('div');
    boxB.style.cssText = 'position:fixed;pointer-events:none;border:2px dashed #6366f1;background:rgba(99,102,241,0.1);z-index:2147483644;display:none';
    document.body.appendChild(boxA);
    document.body.appendChild(boxB);

    const onClick = (e) => {
      if (e.target.closest(`#${ROOT_ID}`)) return;
      e.preventDefault();
      e.stopPropagation();
      firstRect = e.target.getBoundingClientRect();
      Object.assign(boxA.style, { display: 'block', left: `${firstRect.left}px`, top: `${firstRect.top}px`, width: `${firstRect.width}px`, height: `${firstRect.height}px` });
      msg.innerHTML = '<div><strong>Now hover Element B</strong><small>Click another element to reset A</small></div>';
    };
    const onMove = (e) => {
      if (!firstRect || e.target.closest(`#${ROOT_ID}`)) return;
      const b = e.target.getBoundingClientRect();
      Object.assign(boxB.style, { display: 'block', left: `${b.left}px`, top: `${b.top}px`, width: `${b.width}px`, height: `${b.height}px` });
      const topGap = Math.round(b.top - firstRect.bottom);
      const botGap = Math.round(firstRect.top - b.bottom);
      const leftGap = Math.round(b.left - firstRect.right);
      const rightGap = Math.round(firstRect.left - b.right);
      const vGap = topGap >= 0 ? `↓ ${topGap}px` : botGap >= 0 ? `↑ ${botGap}px` : 'overlap V';
      const hGap = leftGap >= 0 ? `→ ${leftGap}px` : rightGap >= 0 ? `← ${rightGap}px` : 'overlap H';
      msg.innerHTML = `<div><strong>Gap: ${hGap}  •  ${vGap}</strong><small>A: ${Math.round(firstRect.width)}×${Math.round(firstRect.height)} • B: ${Math.round(b.width)}×${Math.round(b.height)}</small></div>`;
    };
    document.addEventListener('click', onClick, true);
    document.addEventListener('mousemove', onMove, true);
    const prevClean = window.__SNAP_DEVKIT_CLEANUP__;
    window.__SNAP_DEVKIT_CLEANUP__ = () => {
      prevClean?.();
      document.removeEventListener('click', onClick, true);
      document.removeEventListener('mousemove', onMove, true);
      boxA.remove();
      boxB.remove();
    };
  }

  function runImages() {
    const { body } = makeShadowPanel('Image Downloader', 360);
    const seen = new Set();
    const list = [];
    document.querySelectorAll('img').forEach((img) => {
      const src = img.currentSrc || img.src;
      if (!src || src.startsWith('data:image/svg') || seen.has(src)) return;
      seen.add(src);
      list.push({ src, w: img.naturalWidth || img.width, h: img.naturalHeight || img.height });
    });
    if (list.length === 0) {
      body.innerHTML = '<div class="row">No downloadable images found on this page.</div>';
      return;
    }
    const grid = document.createElement('div');
    grid.className = 'img-grid';
    list.slice(0, 24).forEach((item, idx) => {
      const card = document.createElement('div');
      card.className = 'img-card';
      card.innerHTML = `<img src="${item.src}" alt="" /><div style="display:flex;align-items:center;justify-content:space-between;gap:4px"><small>${item.w}×${item.h}</small><button class="btn sec" style="padding:3px 7px;font-size:10px">Save</button></div>`;
      card.querySelector('button').addEventListener('click', () => {
        const a = document.createElement('a');
        a.href = item.src;
        a.download = `image-${idx + 1}`;
        a.target = '_blank';
        a.rel = 'noopener';
        document.body.appendChild(a);
        a.click();
        a.remove();
      });
      grid.appendChild(card);
    });
    body.appendChild(grid);
  }

  async function runLinks() {
    const { body } = makeShadowPanel('Link Checker', 350);
    const anchors = Array.from(document.querySelectorAll('a[href]')).slice(0, 60);
    const origin = location.origin;
    const summary = document.createElement('div');
    summary.className = 'row';
    summary.innerHTML = `<div><strong>Scanning ${anchors.length} links...</strong><small>Same-origin tested via HEAD; external marked CORS</small></div>`;
    body.appendChild(summary);
    let okCount = 0;
    let badCount = 0;
    let extCount = 0;
    for (const a of anchors) {
      let u;
      try { u = new URL(a.href, location.href); } catch { continue; }
      if (!u.protocol.startsWith('http')) continue;
      if (u.origin !== origin) {
        extCount++;
        continue;
      }
      try {
        const res = await fetch(u.href, { method: 'HEAD' });
        if (res.ok) okCount++;
        else {
          badCount++;
          const row = document.createElement('div');
          row.className = 'row';
          row.innerHTML = `<div style="min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap"><strong>${u.pathname}</strong><small>${a.textContent.trim().slice(0, 40)}</small></div><span class="badge bad">${res.status}</span>`;
          body.appendChild(row);
        }
      } catch {
        badCount++;
      }
    }
    summary.innerHTML = `<div><strong>${okCount} OK • ${badCount} Broken • ${extCount} External</strong><small>Cross-origin links skipped due to browser CORS</small></div>`;
  }

  function collectButtonHoverRules() {
    const hoverRules = [];
    for (const sheet of Array.from(document.styleSheets)) {
      let rules;
      try { rules = sheet.cssRules; } catch { continue; } // Skip cross-origin CORS sheets safely
      if (!rules) continue;
      for (const r of Array.from(rules)) {
        if (!r.selectorText || !r.selectorText.includes(':hover')) continue;
        const st = r.style;
        const bg = st.backgroundColor || st.background;
        const col = st.color;
        const brd = st.borderColor;
        const tr = st.transform;
        const sh = st.boxShadow;
        if (bg || col || brd || tr || sh) {
          const baseSel = r.selectorText.split(',')[0].trim();
          const isBtnLike = /button|btn|cta|action|pill|a:hover|\[role/i.test(baseSel);
          if (isBtnLike) {
            hoverRules.push({
              selector: baseSel.slice(0, 56),
              bg: bg ? (rgbToHex(bg) || bg) : '',
              color: col ? (rgbToHex(col) || col) : '',
              border: brd ? (rgbToHex(brd) || brd) : '',
              transform: tr || '',
              shadow: sh ? 'yes' : ''
            });
          }
        }
        if (hoverRules.length >= 24) break;
      }
      if (hoverRules.length >= 24) break;
    }
    return hoverRules;
  }

  function runDesignKit() {
    const { sh, body } = makeShadowPanel('Design System & Brand Kit', 410);
    // Inject compact extra styles for tabs & hierarchy rows
    const extra = document.createElement('style');
    extra.textContent = `
      .dk-tabs{display:flex;gap:4px;margin-bottom:8px;background:rgba(255,255,255,0.06);padding:3px;border-radius:9px}
      .dk-tab{flex:1;border:none;border-radius:7px;padding:6px 4px;background:transparent;color:#a1a1aa;font:650 11px system-ui,sans-serif;cursor:pointer}
      .dk-tab.active{background:#5e6ad2;color:#fff}
      .sec-lbl{font-size:10.5px;font-weight:700;letter-spacing:.04em;text-transform:uppercase;color:#a1a1aa;margin:6px 0 3px}
      .chip{display:inline-flex;align-items:center;gap:5px;padding:2px 6px;border-radius:6px;background:rgba(255,255,255,0.07);font:10.5px ui-monospace,monospace;color:#f4f4f5;cursor:pointer}
      .chip i{width:10px;height:10px;border-radius:3px;border:1px solid rgba(255,255,255,0.28);display:inline-block}
      .btn-preview{display:inline-block;padding:4px 9px;border-radius:6px;font-size:11px;font-weight:600;max-width:130px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
      .hier-row{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:6px 8px;border-radius:8px;background:rgba(255,255,255,0.05);border:1px solid rgba(255,255,255,0.08)}
      .hier-tag{font:700 10px ui-monospace,monospace;padding:2px 5px;border-radius:5px;background:rgba(94,106,210,0.25);color:#c7d2fe}
      .dk-export-row{display:flex;gap:6px;margin-top:8px}
    `;
    sh.appendChild(extra);

    const tabs = document.createElement('div');
    tabs.className = 'dk-tabs';
    tabs.innerHTML = `
      <button class="dk-tab active" data-t="colors">Colors</button>
      <button class="dk-tab" data-t="buttons">Buttons &amp; Hover</button>
      <button class="dk-tab" data-t="type">Fonts &amp; Hierarchy</button>
    `;
    body.appendChild(tabs);
    const content = document.createElement('div');
    content.style.cssText = 'display:flex;flex-direction:column;gap:6px;';
    body.appendChild(content);

    // 1. Collect Global Colors
    const counts = new Map();
    Array.from(document.querySelectorAll('body *')).slice(0, 700).forEach((el) => {
      if (el.id === ROOT_ID) return;
      const st = getComputedStyle(el);
      [st.backgroundColor, st.color, st.borderTopColor].forEach((raw) => {
        const rgb = parseRgb(raw);
        if (!rgb || rgb.a < 0.35) return;
        const hex = rgbToHex(raw);
        if (hex) counts.set(hex, (counts.get(hex) || 0) + 1);
      });
    });
    const topColors = Array.from(counts.entries()).sort((a, b) => b[1] - a[1]).slice(0, 12);

    // 2. Collect Headings & Hierarchy (H1-H6 + Body + Link)
    const bodySt = getComputedStyle(document.body);
    const pageBg = rgbToHex(bodySt.backgroundColor) || '#FFFFFF';
    const bodyText = rgbToHex(bodySt.color) || '#000000';
    const linkEl = document.querySelector('a[href]');
    const linkColor = linkEl ? (rgbToHex(getComputedStyle(linkEl).color) || '') : '';
    const headingLevels = ['h1', 'h2', 'h3', 'h4', 'h5', 'h6'];
    const hierarchy = [];
    headingLevels.forEach((tag) => {
      const el = document.querySelector(tag);
      if (!el) return;
      const st = getComputedStyle(el);
      hierarchy.push({
        tag: tag.toUpperCase(),
        font: st.fontFamily.split(',')[0].replace(/["']/g, '').trim(),
        size: st.fontSize,
        weight: st.fontWeight,
        lineHeight: st.lineHeight,
        spacing: st.letterSpacing,
        color: rgbToHex(st.color) || st.color,
        sample: el.textContent.trim().slice(0, 28)
      });
    });

    // 3. Collect Buttons + Hover Rules
    const btnEls = Array.from(document.querySelectorAll('button, [role="button"], .btn, a.btn')).slice(0, 40);
    const btnSeen = new Set();
    const buttons = [];
    for (const el of btnEls) {
      const r = el.getBoundingClientRect();
      if (r.width < 28 || r.height < 18) continue;
      const st = getComputedStyle(el);
      const bg = rgbToHex(st.backgroundColor) || 'transparent';
      const color = rgbToHex(st.color) || st.color;
      const key = `${bg}_${color}_${st.borderRadius}`;
      if (btnSeen.has(key)) continue;
      btnSeen.add(key);
      buttons.push({
        label: (el.textContent || 'Button').replace(/\s+/g, ' ').trim().slice(0, 18) || 'Button',
        bg,
        color,
        border: rgbToHex(st.borderTopColor) || '',
        radius: st.borderRadius,
        padding: st.padding,
        font: `${st.fontFamily.split(',')[0].replace(/["']/g, '').trim()} ${st.fontSize} / ${st.fontWeight}`
      });
      if (buttons.length >= 8) break;
    }
    const hoverRules = collectButtonHoverRules();

    // 4. Collect Fonts Summary
    const fontsMap = new Map();
    Array.from(document.querySelectorAll('h1,h2,h3,p,a,button,span')).slice(0, 350).forEach((el) => {
      if (!el.textContent.trim()) return;
      const st = getComputedStyle(el);
      const fam = st.fontFamily.split(',')[0].replace(/["']/g, '').trim();
      if (!fontsMap.has(fam)) fontsMap.set(fam, new Set());
      fontsMap.get(fam).add(st.fontWeight);
    });

    const copyText = (txt, el, orig) => {
      navigator.clipboard?.writeText(txt).catch(() => {});
      if (el) { el.textContent = 'Copied ✓'; setTimeout(() => { el.textContent = orig; }, 950); }
    };

    const renderTab = (tabName) => {
      content.innerHTML = '';
      if (tabName === 'colors') {
        const l1 = document.createElement('div'); l1.className = 'sec-lbl'; l1.textContent = 'Page Surfaces & Text';
        content.appendChild(l1);
        const surf = document.createElement('div'); surf.className = 'row';
        surf.style.flexWrap = 'wrap';
        surf.innerHTML = `
          <span class="chip" data-c="${pageBg}"><i style="background:${pageBg}"></i>BG ${pageBg}</span>
          <span class="chip" data-c="${bodyText}"><i style="background:${bodyText}"></i>Text ${bodyText}</span>
          ${linkColor ? `<span class="chip" data-c="${linkColor}"><i style="background:${linkColor}"></i>Link ${linkColor}</span>` : ''}
        `;
        surf.querySelectorAll('.chip').forEach((c) => c.addEventListener('click', () => copyText(c.dataset.c, c, c.textContent)));
        content.appendChild(surf);

        if (hierarchy.length) {
          const lh = document.createElement('div'); lh.className = 'sec-lbl'; lh.textContent = 'Heading Colors';
          content.appendChild(lh);
          const hRow = document.createElement('div'); hRow.className = 'row'; hRow.style.flexWrap = 'wrap';
          hRow.innerHTML = hierarchy.map((h) => `<span class="chip" data-c="${h.color}"><i style="background:${h.color}"></i>${h.tag} ${h.color}</span>`).join('');
          hRow.querySelectorAll('.chip').forEach((c) => c.addEventListener('click', () => copyText(c.dataset.c, c, c.textContent)));
          content.appendChild(hRow);
        }

        const l2 = document.createElement('div'); l2.className = 'sec-lbl'; l2.textContent = 'Top 12 Site Colors (Click to copy)';
        content.appendChild(l2);
        const grid = document.createElement('div'); grid.className = 'sw-grid';
        topColors.forEach(([hex, n]) => {
          const b = document.createElement('button');
          b.className = 'sw';
          b.title = `Used ${n}×`;
          b.innerHTML = `<i style="background:${hex}"></i><span>${hex}</span>`;
          b.addEventListener('click', () => copyText(hex, b.querySelector('span'), hex));
          grid.appendChild(b);
        });
        content.appendChild(grid);
      } else if (tabName === 'buttons') {
        const l1 = document.createElement('div'); l1.className = 'sec-lbl'; l1.textContent = `Button Styles (${buttons.length})`;
        content.appendChild(l1);
        buttons.forEach((b) => {
          const row = document.createElement('div'); row.className = 'row';
          row.style.flexDirection = 'column'; row.style.alignItems = 'stretch';
          row.innerHTML = `
            <div style="display:flex;align-items:center;justify-content:space-between;gap:8px">
              <span class="btn-preview" style="background:${b.bg};color:${b.color};border-radius:${b.radius};border:1px solid ${b.border || 'transparent'}">${b.label}</span>
              <small>${b.font}</small>
            </div>
            <div style="display:flex;flex-wrap:wrap;gap:5px;margin-top:4px">
              <span class="chip" data-c="${b.bg}"><i style="background:${b.bg}"></i>BG ${b.bg}</span>
              <span class="chip" data-c="${b.color}"><i style="background:${b.color}"></i>Txt ${b.color}</span>
              <span class="chip" data-c="${b.radius}">Rad ${b.radius}</span>
            </div>`;
          row.querySelectorAll('.chip').forEach((c) => c.addEventListener('click', () => copyText(c.dataset.c, c, c.textContent)));
          content.appendChild(row);
        });
        if (!buttons.length) content.innerHTML += '<div class="row"><small>No styled buttons detected.</small></div>';

        const l2 = document.createElement('div'); l2.className = 'sec-lbl'; l2.textContent = `Hover Effect Rules (${hoverRules.length})`;
        content.appendChild(l2);
        hoverRules.slice(0, 12).forEach((hr) => {
          const row = document.createElement('div'); row.className = 'row';
          row.style.flexDirection = 'column'; row.style.alignItems = 'flex-start'; row.style.gap = '4px';
          row.innerHTML = `
            <strong style="font-size:10.5px;font-family:ui-monospace,monospace">${hr.selector}</strong>
            <div style="display:flex;flex-wrap:wrap;gap:4px">
              ${hr.bg ? `<span class="chip"><i style="background:${hr.bg}"></i>BG ${hr.bg}</span>` : ''}
              ${hr.color ? `<span class="chip"><i style="background:${hr.color}"></i>Txt ${hr.color}</span>` : ''}
              ${hr.border ? `<span class="chip"><i style="background:${hr.border}"></i>Bdr ${hr.border}</span>` : ''}
              ${hr.transform ? `<span class="chip">${hr.transform.slice(0, 22)}</span>` : ''}
              ${hr.shadow ? '<span class="chip">shadow</span>' : ''}
            </div>`;
          content.appendChild(row);
        });
        if (!hoverRules.length) {
          content.innerHTML += '<div class="row"><small>No accessible same-origin :hover rules (some CSS is external/CORS).</small></div>';
        }
      } else {
        const l1 = document.createElement('div'); l1.className = 'sec-lbl'; l1.textContent = 'Fonts Used';
        content.appendChild(l1);
        Array.from(fontsMap.entries()).slice(0, 8).forEach(([fam, ws]) => {
          const row = document.createElement('div'); row.className = 'row';
          row.innerHTML = `<div><strong>${fam}</strong><small>Weights: ${Array.from(ws).sort().join(', ')}</small></div>`;
          content.appendChild(row);
        });

        const l2 = document.createElement('div'); l2.className = 'sec-lbl'; l2.textContent = 'Page Type Hierarchy (H1 → H6 / Body)';
        content.appendChild(l2);
        hierarchy.forEach((h) => {
          const row = document.createElement('div'); row.className = 'hier-row';
          row.innerHTML = `
            <div style="min-width:0">
              <span class="hier-tag">${h.tag}</span>
              <strong style="font-size:11.5px;margin-left:4px">${h.font}</strong>
              <small style="display:block;color:#a1a1aa;font-size:10px;margin-top:2px">${h.size} • w${h.weight} • lh ${h.lineHeight} • ls ${h.spacing}</small>
            </div>
            <span class="chip" data-c="${h.color}"><i style="background:${h.color}"></i>${h.color}</span>`;
          row.querySelector('.chip').addEventListener('click', (e) => copyText(h.color, e.currentTarget, h.color));
          content.appendChild(row);
        });
        const bRow = document.createElement('div'); bRow.className = 'hier-row';
        bRow.innerHTML = `
          <div><span class="hier-tag">BODY</span> <strong style="font-size:11.5px">${bodySt.fontFamily.split(',')[0].replace(/["']/g, '').trim()}</strong>
          <small style="display:block;color:#a1a1aa;font-size:10px;margin-top:2px">${bodySt.fontSize} • w${bodySt.fontWeight} • lh ${bodySt.lineHeight}</small></div>
          <span class="chip"><i style="background:${bodyText}"></i>${bodyText}</span>`;
        content.appendChild(bRow);
      }
    };

    renderTab('colors');
    tabs.querySelectorAll('.dk-tab').forEach((tb) => {
      tb.addEventListener('click', () => {
        tabs.querySelectorAll('.dk-tab').forEach((x) => x.classList.toggle('active', x === tb));
        renderTab(tb.dataset.t);
      });
    });

    // Bottom one-click CSS / JSON design tokens export
    const exportRow = document.createElement('div');
    exportRow.className = 'dk-export-row';
    const cssBtn = document.createElement('button'); cssBtn.className = 'btn'; cssBtn.style.flex = '1'; cssBtn.textContent = 'Copy CSS Tokens';
    const jsonBtn = document.createElement('button'); jsonBtn.className = 'btn sec'; jsonBtn.style.flex = '1'; jsonBtn.textContent = 'Copy JSON';
    cssBtn.addEventListener('click', () => {
      const h1 = hierarchy[0];
      const b0 = buttons[0];
      const hv0 = hoverRules[0];
      const css = `:root {\n  --bg: ${pageBg};\n  --text: ${bodyText};\n  --link: ${linkColor || bodyText};\n  --heading-color: ${h1?.color || bodyText};\n  --heading-font: "${h1?.font || 'sans-serif'}";\n  --body-font: "${bodySt.fontFamily.split(',')[0].replace(/["']/g, '').trim()}";\n  --btn-bg: ${b0?.bg || '#000'};\n  --btn-text: ${b0?.color || '#fff'};\n  --btn-radius: ${b0?.radius || '8px'};\n${hv0?.bg ? `  --btn-hover-bg: ${hv0.bg};\n` : ''}${topColors.map(([h], i) => `  --palette-${i + 1}: ${h};`).join('\n')}\n}`;
      copyText(css, cssBtn, 'Copy CSS Tokens');
    });
    jsonBtn.addEventListener('click', () => {
      const out = { url: location.origin, pageBg, bodyText, linkColor, fonts: Object.fromEntries(Array.from(fontsMap.entries()).map(([k, v]) => [k, Array.from(v)])), hierarchy, buttons, hoverRules, palette: topColors.map(([hex, count]) => ({ hex, count })) };
      copyText(JSON.stringify(out, null, 2), jsonBtn, 'Copy JSON');
    });
    exportRow.appendChild(cssBtn);
    exportRow.appendChild(jsonBtn);
    body.appendChild(exportRow);
  }

  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (msg?.type !== 'SNAP_DEVKIT_TOOL') return false;
    switch (msg.tool) {
      case 'palette':
      case 'design':
        runDesignKit();
        break;
      case 'inspector': runInspector(); break;
      case 'spacing': runSpacing(); break;
      case 'fonts': runFonts(); break;
      case 'contrast': runContrast(); break;
      case 'images': runImages(); break;
      case 'links': runLinks(); break;
      default: cleanup();
    }
    sendResponse({ ok: true });
    return false;
  });
})();

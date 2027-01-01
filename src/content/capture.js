/**
 * SnapScroll On-Demand Content Script
 * Injected ONLY when the user clicks capture. Zero background listeners, zero URL tracking.
 */

(() => {
  if (window.__SNAPSCROLL_LOADED__) return;
  window.__SNAPSCROLL_LOADED__ = true;

  let savedState = null;
  let hiddenStickyEls = [];
  let regionCleanup = null;
  let progressPill = null;

  function ensureProgressPill() {
    if (progressPill) return progressPill;
    const pill = document.createElement('div');
    pill.id = '__snapscroll_progress_pill__';
    Object.assign(pill.style, {
      position: 'fixed',
      bottom: '22px',
      right: '22px',
      zIndex: '2147483647',
      display: 'flex',
      alignItems: 'center',
      gap: '10px',
      padding: '9px 12px 9px 14px',
      borderRadius: '999px',
      background: 'rgba(11, 14, 24, 0.94)',
      color: '#f8fafc',
      fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
      fontSize: '12.5px',
      fontWeight: '600',
      border: '1px solid rgba(129, 140, 248, 0.45)',
      boxShadow: '0 12px 32px rgba(0,0,0,0.45)',
      userSelect: 'none'
    });

    const dot = document.createElement('span');
    Object.assign(dot.style, {
      width: '8px',
      height: '8px',
      borderRadius: '50%',
      background: '#22d3ee',
      boxShadow: '0 0 10px rgba(34, 211, 238, 0.9)',
      flexShrink: '0'
    });

    const text = document.createElement('span');
    text.id = '__snapscroll_pill_text__';
    text.textContent = 'Preparing capture...';

    const cancelBtn = document.createElement('button');
    cancelBtn.textContent = 'Cancel';
    Object.assign(cancelBtn.style, {
      padding: '4px 10px',
      borderRadius: '999px',
      background: 'rgba(239, 68, 68, 0.18)',
      border: '1px solid rgba(239, 68, 68, 0.45)',
      color: '#fca5a5',
      fontSize: '11px',
      fontWeight: '700',
      cursor: 'pointer'
    });
    cancelBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      text.textContent = 'Cancelling...';
      cancelBtn.disabled = true;
      chrome.runtime.sendMessage({ type: 'SNAP_CANCEL' }).catch(() => {});
    });

    pill.appendChild(dot);
    pill.appendChild(text);
    pill.appendChild(cancelBtn);
    document.documentElement.appendChild(pill);
    progressPill = pill;
    return pill;
  }

  function updateProgressPill(text) {
    const pill = ensureProgressPill();
    const el = pill.querySelector('#__snapscroll_pill_text__');
    if (el) el.textContent = text;
  }

  function setProgressPillVisible(visible) {
    if (!progressPill) return;
    progressPill.style.visibility = visible ? 'visible' : 'hidden';
  }

  function removeProgressPill() {
    if (progressPill && progressPill.parentNode) {
      progressPill.parentNode.removeChild(progressPill);
    }
    progressPill = null;
  }

  function getPageMetrics() {
    const doc = document.documentElement;
    const body = document.body;
    const totalWidth = Math.max(
      doc.scrollWidth,
      doc.offsetWidth,
      doc.clientWidth,
      body ? body.scrollWidth : 0,
      body ? body.offsetWidth : 0
    );
    const totalHeight = Math.max(
      doc.scrollHeight,
      doc.offsetHeight,
      doc.clientHeight,
      body ? body.scrollHeight : 0,
      body ? body.offsetHeight : 0
    );
    return {
      totalWidth,
      totalHeight,
      viewportWidth: window.innerWidth,
      viewportHeight: window.innerHeight,
      dpr: window.devicePixelRatio || 1
    };
  }

  function hideFixedAndSticky() {
    if (hiddenStickyEls.length > 0) return;
    const all = document.querySelectorAll('*');
    for (let i = 0; i < all.length; i++) {
      const el = all[i];
      if (!el || el.nodeType !== 1) continue;
      const tag = el.tagName;
      if (tag === 'HTML' || tag === 'BODY') continue;
      const cs = window.getComputedStyle(el);
      if (cs.position === 'fixed' || cs.position === 'sticky') {
        if (cs.visibility !== 'hidden' && cs.display !== 'none') {
          hiddenStickyEls.push({
            el,
            prevVisibility: el.style.visibility,
            prevOpacity: el.style.opacity
          });
          el.style.visibility = 'hidden';
          el.style.opacity = '0';
        }
      }
    }
  }

  function restoreFixedAndSticky() {
    for (const item of hiddenStickyEls) {
      try {
        item.el.style.visibility = item.prevVisibility;
        item.el.style.opacity = item.prevOpacity;
      } catch {}
    }
    hiddenStickyEls = [];
  }

  function preparePage(hideScrollbars = true) {
    const html = document.documentElement;
    const body = document.body;
    savedState = {
      scrollX: window.scrollX,
      scrollY: window.scrollY,
      htmlScrollBehavior: html.style.scrollBehavior,
      htmlOverflow: html.style.overflow,
      bodyOverflow: body ? body.style.overflow : '',
      styleEl: null
    };

    html.style.scrollBehavior = 'auto';

    if (hideScrollbars) {
      const style = document.createElement('style');
      style.id = '__snapscroll_hide_scroll__';
      style.textContent = `
        html::-webkit-scrollbar, body::-webkit-scrollbar, *::-webkit-scrollbar {
          display: none !important;
          width: 0 !important;
          height: 0 !important;
        }
        html, body {
          scrollbar-width: none !important;
        }
      `;
      (document.head || html).appendChild(style);
      savedState.styleEl = style;
    }

    return { ok: true, ...getPageMetrics() };
  }

  function scrollToPosition(y, shouldHideSticky) {
    if (shouldHideSticky) {
      hideFixedAndSticky();
    }
    window.scrollTo({ top: y, left: 0, behavior: 'instant' });
    return { ok: true, actualY: window.scrollY };
  }

  function cleanupPage() {
    removeProgressPill();
    restoreFixedAndSticky();
    if (savedState) {
      if (savedState.styleEl && savedState.styleEl.parentNode) {
        savedState.styleEl.parentNode.removeChild(savedState.styleEl);
      }
      document.documentElement.style.scrollBehavior = savedState.htmlScrollBehavior || '';
      window.scrollTo({ top: savedState.scrollY, left: savedState.scrollX, behavior: 'instant' });
      savedState = null;
    }
  }

  function startRegionOverlay() {
    if (regionCleanup) regionCleanup();

    const overlay = document.createElement('div');
    overlay.id = '__snapscroll_region_overlay__';
    Object.assign(overlay.style, {
      position: 'fixed',
      inset: '0',
      zIndex: '2147483647',
      cursor: 'crosshair',
      background: 'rgba(10, 12, 22, 0.38)',
      userSelect: 'none',
      fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif'
    });

    const hint = document.createElement('div');
    hint.textContent = 'Drag to select area  •  Esc to cancel';
    Object.assign(hint.style, {
      position: 'fixed',
      top: '20px',
      left: '50%',
      transform: 'translateX(-50%)',
      padding: '9px 18px',
      borderRadius: '999px',
      background: 'rgba(15, 18, 32, 0.92)',
      color: '#f8fafc',
      fontSize: '13px',
      fontWeight: '600',
      border: '1px solid rgba(129, 140, 248, 0.45)',
      boxShadow: '0 10px 30px rgba(0,0,0,0.35)',
      pointerEvents: 'none',
      letterSpacing: '0.01em'
    });

    const box = document.createElement('div');
    Object.assign(box.style, {
      position: 'fixed',
      display: 'none',
      border: '2px solid #818cf8',
      borderRadius: '6px',
      background: 'rgba(99, 102, 241, 0.10)',
      boxShadow: '0 0 0 9999px rgba(10, 12, 22, 0.48), 0 0 18px rgba(99, 102, 241, 0.45)',
      pointerEvents: 'none'
    });

    const dimBadge = document.createElement('div');
    Object.assign(dimBadge.style, {
      position: 'fixed',
      display: 'none',
      padding: '4px 9px',
      borderRadius: '6px',
      background: '#4f46e5',
      color: '#ffffff',
      fontSize: '11px',
      fontWeight: '700',
      fontVariantNumeric: 'tabular-nums',
      pointerEvents: 'none',
      boxShadow: '0 4px 12px rgba(0,0,0,0.35)'
    });

    overlay.appendChild(hint);
    overlay.appendChild(box);
    overlay.appendChild(dimBadge);
    document.documentElement.appendChild(overlay);

    let startX = 0;
    let startY = 0;
    let dragging = false;

    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        cleanup();
      }
    };

    const onMouseDown = (e) => {
      if (e.button !== 0) return;
      dragging = true;
      startX = e.clientX;
      startY = e.clientY;
      overlay.style.background = 'transparent';
      hint.style.display = 'none';
      box.style.display = 'block';
      dimBadge.style.display = 'block';
      updateBox(e.clientX, e.clientY);
    };

    const updateBox = (curX, curY) => {
      const left = Math.min(startX, curX);
      const top = Math.min(startY, curY);
      const width = Math.abs(curX - startX);
      const height = Math.abs(curY - startY);
      box.style.left = `${left}px`;
      box.style.top = `${top}px`;
      box.style.width = `${width}px`;
      box.style.height = `${height}px`;
      dimBadge.textContent = `${Math.round(width)} × ${Math.round(height)}`;
      dimBadge.style.left = `${Math.min(window.innerWidth - 95, Math.max(8, left))}px`;
      dimBadge.style.top = `${top > 30 ? top - 28 : top + height + 8}px`;
    };

    const onMouseMove = (e) => {
      if (!dragging) return;
      updateBox(e.clientX, e.clientY);
    };

    const onMouseUp = (e) => {
      if (!dragging) return;
      dragging = false;
      const left = Math.min(startX, e.clientX);
      const top = Math.min(startY, e.clientY);
      const width = Math.abs(e.clientX - startX);
      const height = Math.abs(e.clientY - startY);
      cleanup();
      if (width >= 8 && height >= 8) {
        chrome.runtime.sendMessage({
          type: 'SNAP_REGION_SELECTED',
          rect: {
            x: left,
            y: top,
            width,
            height,
            dpr: window.devicePixelRatio || 1
          }
        });
      }
    };

    const cleanup = () => {
      window.removeEventListener('keydown', onKeyDown, true);
      overlay.removeEventListener('mousedown', onMouseDown);
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
      if (overlay.parentNode) overlay.parentNode.removeChild(overlay);
      regionCleanup = null;
    };

    regionCleanup = cleanup;
    window.addEventListener('keydown', onKeyDown, true);
    overlay.addEventListener('mousedown', onMouseDown);
    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);
  }

  let activeScrollEl = null;
  let savedElState = null;

  function findScrollableTarget(startEl) {
    let el = startEl;
    while (el && el !== document.body && el !== document.documentElement) {
      if (el.id === '__snapscroll_el_picker__' || el.id === '__snapscroll_progress_pill__') {
        el = el.parentElement;
        continue;
      }
      const cs = window.getComputedStyle(el);
      const overflowY = cs.overflowY;
      const isScrollableCSS = overflowY === 'auto' || overflowY === 'scroll' || overflowY === 'overlay';
      if (isScrollableCSS && el.scrollHeight > el.clientHeight + 8 && el.clientWidth >= 60 && el.clientHeight >= 60) {
        return el;
      }
      el = el.parentElement;
    }
    return null;
  }

  function startElementPickerOverlay() {
    if (regionCleanup) regionCleanup();

    const highlight = document.createElement('div');
    highlight.id = '__snapscroll_el_picker__';
    Object.assign(highlight.style, {
      position: 'fixed',
      zIndex: '2147483646',
      display: 'none',
      border: '2.5px solid #5e6ad2',
      borderRadius: '10px',
      background: 'rgba(94, 106, 210, 0.14)',
      boxShadow: '0 0 0 9999px rgba(9, 10, 14, 0.28), 0 0 22px rgba(94, 106, 210, 0.45)',
      pointerEvents: 'none'
    });

    const hint = document.createElement('div');
    hint.textContent = 'Hover any chat / scrollable box & click  •  Esc to cancel';
    Object.assign(hint.style, {
      position: 'fixed',
      top: '18px',
      left: '50%',
      transform: 'translateX(-50%)',
      zIndex: '2147483647',
      padding: '9px 18px',
      borderRadius: '999px',
      background: 'rgba(17, 17, 19, 0.94)',
      color: '#f4f4f5',
      fontSize: '12.5px',
      fontWeight: '600',
      fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
      border: '1px solid rgba(94, 106, 210, 0.5)',
      boxShadow: '0 10px 30px rgba(0,0,0,0.35)',
      pointerEvents: 'none'
    });

    const dimTag = document.createElement('div');
    Object.assign(dimTag.style, {
      position: 'fixed',
      zIndex: '2147483647',
      display: 'none',
      padding: '5px 10px',
      borderRadius: '7px',
      background: '#4f46e5',
      color: '#ffffff',
      fontSize: '11px',
      fontWeight: '700',
      fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
      pointerEvents: 'none',
      boxShadow: '0 6px 18px rgba(0,0,0,0.32)'
    });

    document.documentElement.appendChild(highlight);
    document.documentElement.appendChild(hint);
    document.documentElement.appendChild(dimTag);

    let hoveredEl = null;

    const onMove = (e) => {
      const target = document.elementFromPoint(e.clientX, e.clientY);
      const scrollable = findScrollableTarget(target);
      hoveredEl = scrollable;
      if (!scrollable) {
        highlight.style.display = 'none';
        dimTag.style.display = 'none';
        hint.textContent = 'Move cursor over a scrollable chat / panel  •  Esc to cancel';
        return;
      }
      const r = scrollable.getBoundingClientRect();
      highlight.style.display = 'block';
      highlight.style.left = `${r.left}px`;
      highlight.style.top = `${r.top}px`;
      highlight.style.width = `${r.width}px`;
      highlight.style.height = `${r.height}px`;

      dimTag.style.display = 'block';
      dimTag.textContent = `Scroll Area • ${Math.round(r.width)} × ${Math.round(scrollable.scrollHeight)} px (click to capture)`;
      dimTag.style.left = `${Math.max(8, Math.min(window.innerWidth - 280, r.left))}px`;
      dimTag.style.top = `${r.top > 36 ? r.top - 30 : r.bottom + 8}px`;
      hint.textContent = 'Click to capture full scrollable conversation  •  Esc to cancel';
    };

    const onClick = (e) => {
      e.preventDefault();
      e.stopPropagation();
      const target = hoveredEl || findScrollableTarget(document.elementFromPoint(e.clientX, e.clientY));
      cleanup();
      if (!target) return;

      activeScrollEl = target;
      const r = target.getBoundingClientRect();
      chrome.runtime.sendMessage({
        type: 'SNAP_ELEMENT_SELECTED',
        info: {
          rect: { x: r.left, y: r.top, width: r.width, height: r.height },
          scrollHeight: target.scrollHeight,
          clientHeight: target.clientHeight,
          viewportWidth: window.innerWidth,
          viewportHeight: window.innerHeight,
          dpr: window.devicePixelRatio || 1
        }
      });
    };

    const onKey = (e) => {
      if (e.key === 'Escape') cleanup();
    };

    const cleanup = () => {
      window.removeEventListener('mousemove', onMove, true);
      window.removeEventListener('click', onClick, true);
      window.removeEventListener('keydown', onKey, true);
      if (highlight.parentNode) highlight.parentNode.removeChild(highlight);
      if (hint.parentNode) hint.parentNode.removeChild(hint);
      if (dimTag.parentNode) dimTag.parentNode.removeChild(dimTag);
      regionCleanup = null;
    };

    regionCleanup = cleanup;
    window.addEventListener('mousemove', onMove, true);
    window.addEventListener('click', onClick, true);
    window.addEventListener('keydown', onKey, true);
  }

  function prepareElement(hideScrollbars = true) {
    if (!activeScrollEl) return { ok: false, error: 'No scrollable element selected.' };
    savedElState = {
      scrollTop: activeScrollEl.scrollTop,
      scrollBehavior: activeScrollEl.style.scrollBehavior,
      scrollbarWidth: activeScrollEl.style.scrollbarWidth,
      styleEl: null
    };
    activeScrollEl.style.scrollBehavior = 'auto';
    if (hideScrollbars) {
      activeScrollEl.setAttribute('data-snapscroll-el', '1');
      const style = document.createElement('style');
      style.textContent = `[data-snapscroll-el="1"]::-webkit-scrollbar { display: none !important; width: 0 !important; } [data-snapscroll-el="1"] { scrollbar-width: none !important; }`;
      (document.head || document.documentElement).appendChild(style);
      savedElState.styleEl = style;
    }
    const r = activeScrollEl.getBoundingClientRect();
    return {
      ok: true,
      rect: { x: r.left, y: r.top, width: r.width, height: r.height },
      scrollHeight: activeScrollEl.scrollHeight,
      clientHeight: activeScrollEl.clientHeight,
      dpr: window.devicePixelRatio || 1
    };
  }

  function scrollElementTo(y) {
    if (!activeScrollEl) return { ok: false };
    activeScrollEl.scrollTop = y;
    return { ok: true, actualY: activeScrollEl.scrollTop };
  }

  function cleanupElement() {
    removeProgressPill();
    if (activeScrollEl && savedElState) {
      activeScrollEl.removeAttribute('data-snapscroll-el');
      activeScrollEl.style.scrollBehavior = savedElState.scrollBehavior || '';
      activeScrollEl.style.scrollbarWidth = savedElState.scrollbarWidth || '';
      activeScrollEl.scrollTop = savedElState.scrollTop;
      if (savedElState.styleEl && savedElState.styleEl.parentNode) {
        savedElState.styleEl.parentNode.removeChild(savedElState.styleEl);
      }
    }
    savedElState = null;
    activeScrollEl = null;
  }

  // On-demand sensitive text rect detector (runs ONLY when user enables Auto-Blur in Settings)
  function detectSensitiveRects() {
    const rects = [];
    const emailRe = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g;
    const phoneRe = /(?:\+?\d{1,3}[\s.-]?)?(?:\(?\d{3}\)?[\s.-]?\d{3}[\s.-]?\d{4})/g;
    const cardRe = /\b(?:\d{4}[\s-]?){3}\d{3,4}\b/g;

    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    let node;
    let count = 0;
    while ((node = walker.nextNode()) && count < 120) {
      const text = node.nodeValue;
      if (!text || text.length < 6) continue;
      const parent = node.parentElement;
      if (!parent) continue;
      const tag = parent.tagName;
      if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'NOSCRIPT') continue;

      const patterns = [
        { re: emailRe, kind: 'email' },
        { re: phoneRe, kind: 'phone' },
        { re: cardRe, kind: 'card' }
      ];
      for (const { re, kind } of patterns) {
        re.lastIndex = 0;
        let m;
        while ((m = re.exec(text)) !== null && count < 120) {
          try {
            const range = document.createRange();
            range.setStart(node, m.index);
            range.setEnd(node, m.index + m[0].length);
            const r = range.getBoundingClientRect();
            if (r.width >= 16 && r.height >= 8) {
              rects.push({
                x: r.left + window.scrollX,
                y: r.top + window.scrollY,
                w: r.width,
                h: r.height,
                kind
              });
              count++;
            }
          } catch {}
        }
      }
    }
    return rects;
  }

  // Pixel-Accurate Color Picker with 9x9 Magnifying Glass Loupe (zero lingering RAM!)
  function startColorPickerOverlay(dataUrl, sourceUrl) {
    if (regionCleanup) regionCleanup();

    const img = new Image();
    img.onload = () => {
      const offCanvas = document.createElement('canvas');
      offCanvas.width = img.width;
      offCanvas.height = img.height;
      const offCtx = offCanvas.getContext('2d', { willReadFrequently: true });
      offCtx.drawImage(img, 0, 0);

      const scaleX = img.width / window.innerWidth;
      const scaleY = img.height / window.innerHeight;

      const overlay = document.createElement('div');
      Object.assign(overlay.style, {
        position: 'fixed',
        inset: '0',
        zIndex: '2147483647',
        cursor: 'crosshair',
        userSelect: 'none'
      });

      const loupeSize = 128;
      const loupe = document.createElement('canvas');
      loupe.width = loupeSize;
      loupe.height = loupeSize;
      Object.assign(loupe.style, {
        position: 'fixed',
        width: `${loupeSize}px`,
        height: `${loupeSize}px`,
        borderRadius: '50%',
        border: '3px solid #ffffff',
        boxShadow: '0 10px 30px rgba(0,0,0,0.42), 0 0 0 2px #5e6ad2',
        pointerEvents: 'none',
        zIndex: '2147483647',
        display: 'none'
      });
      const lctx = loupe.getContext('2d');

      const badge = document.createElement('div');
      Object.assign(badge.style, {
        position: 'fixed',
        display: 'none',
        alignItems: 'center',
        gap: '7px',
        padding: '6px 11px',
        borderRadius: '999px',
        background: 'rgba(17, 17, 19, 0.94)',
        color: '#f4f4f5',
        fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
        fontSize: '12px',
        fontWeight: '700',
        border: '1px solid rgba(255,255,255,0.16)',
        boxShadow: '0 8px 24px rgba(0,0,0,0.4)',
        pointerEvents: 'none',
        zIndex: '2147483647'
      });

      const swatch = document.createElement('span');
      Object.assign(swatch.style, {
        width: '13px',
        height: '13px',
        borderRadius: '4px',
        border: '1px solid rgba(255,255,255,0.4)',
        display: 'inline-block'
      });
      const hexSpan = document.createElement('span');
      badge.appendChild(swatch);
      badge.appendChild(hexSpan);

      const hint = document.createElement('div');
      hint.textContent = 'Click to pick & copy exact color  •  Esc to cancel';
      Object.assign(hint.style, {
        position: 'fixed',
        top: '18px',
        left: '50%',
        transform: 'translateX(-50%)',
        padding: '8px 16px',
        borderRadius: '999px',
        background: 'rgba(17, 17, 19, 0.94)',
        color: '#f4f4f5',
        fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
        fontSize: '12.5px',
        fontWeight: '600',
        border: '1px solid rgba(94,106,210,0.5)',
        boxShadow: '0 10px 28px rgba(0,0,0,0.35)',
        pointerEvents: 'none',
        zIndex: '2147483647'
      });

      overlay.appendChild(loupe);
      overlay.appendChild(badge);
      overlay.appendChild(hint);
      document.documentElement.appendChild(overlay);

      let curHex = '#000000';
      let curRgb = 'rgb(0, 0, 0)';

      const sampleAt = (clientX, clientY) => {
        const px = Math.max(0, Math.min(img.width - 1, Math.round(clientX * scaleX)));
        const py = Math.max(0, Math.min(img.height - 1, Math.round(clientY * scaleY)));
        const data = offCtx.getImageData(px, py, 1, 1).data;
        curHex = `#${[data[0], data[1], data[2]].map((v) => v.toString(16).padStart(2, '0')).join('').toUpperCase()}`;
        curRgb = `rgb(${data[0]}, ${data[1]}, ${data[2]})`;

        // Draw crisp 9x9 pixel magnifying grid centered on exact pixel
        const grid = 9;
        const half = Math.floor(grid / 2);
        const cell = loupeSize / grid;
        lctx.clearRect(0, 0, loupeSize, loupeSize);
        lctx.imageSmoothingEnabled = false;
        lctx.drawImage(offCanvas, px - half, py - half, grid, grid, 0, 0, loupeSize, loupeSize);

        // Subtle pixel grid lines
        lctx.strokeStyle = 'rgba(255,255,255,0.22)';
        lctx.lineWidth = 1;
        for (let i = 1; i < grid; i++) {
          lctx.beginPath();
          lctx.moveTo(i * cell, 0);
          lctx.lineTo(i * cell, loupeSize);
          lctx.moveTo(0, i * cell);
          lctx.lineTo(loupeSize, i * cell);
          lctx.stroke();
        }
        // Highlight center exact pixel box
        const cx = half * cell;
        const cy = half * cell;
        lctx.strokeStyle = '#ef4444';
        lctx.lineWidth = 2;
        lctx.strokeRect(cx, cy, cell, cell);
        lctx.strokeStyle = '#ffffff';
        lctx.lineWidth = 1;
        lctx.strokeRect(cx + 1.5, cy + 1.5, cell - 3, cell - 3);

        swatch.style.background = curHex;
        hexSpan.textContent = curHex;
        loupe.style.display = 'block';
        badge.style.display = 'flex';

        const lx = clientX + 20 + loupeSize > window.innerWidth ? clientX - loupeSize - 20 : clientX + 20;
        const ly = clientY + 20 + loupeSize + 40 > window.innerHeight ? clientY - loupeSize - 20 : clientY + 20;
        loupe.style.left = `${Math.max(8, lx)}px`;
        loupe.style.top = `${Math.max(8, ly)}px`;
        badge.style.left = `${Math.max(8, lx + (loupeSize - 106) / 2)}px`;
        badge.style.top = `${Math.min(window.innerHeight - 36, ly + loupeSize + 8)}px`;
      };

      const showCopiedToast = (hex) => {
        const t = document.createElement('div');
        t.textContent = `Copied ${hex} & saved to Colors!`;
        Object.assign(t.style, {
          position: 'fixed',
          bottom: '24px',
          left: '50%',
          transform: 'translateX(-50%)',
          padding: '10px 18px',
          borderRadius: '999px',
          background: '#111113',
          color: '#10b981',
          border: '1px solid rgba(16,185,129,0.5)',
          fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
          fontSize: '12.5px',
          fontWeight: '700',
          boxShadow: '0 10px 26px rgba(0,0,0,0.4)',
          zIndex: '2147483647'
        });
        document.documentElement.appendChild(t);
        setTimeout(() => t.remove(), 2200);
      };

      const onMove = (e) => sampleAt(e.clientX, e.clientY);
      const onClick = (e) => {
        e.preventDefault();
        e.stopPropagation();
        sampleAt(e.clientX, e.clientY);
        navigator.clipboard?.writeText(curHex).catch(() => {});
        chrome.runtime.sendMessage({
          type: 'SNAP_COLOR_PICKED',
          hex: curHex,
          rgb: curRgb,
          url: sourceUrl
        }).catch(() => {});
        cleanup();
        showCopiedToast(curHex);
      };
      const onKey = (e) => {
        if (e.key === 'Escape') cleanup();
      };

      const cleanup = () => {
        window.removeEventListener('mousemove', onMove, true);
        overlay.removeEventListener('click', onClick, true);
        window.removeEventListener('keydown', onKey, true);
        if (overlay.parentNode) overlay.parentNode.removeChild(overlay);
        // Free offscreen canvas RAM immediately
        offCanvas.width = 0;
        offCanvas.height = 0;
        regionCleanup = null;
      };

      regionCleanup = cleanup;
      window.addEventListener('mousemove', onMove, true);
      overlay.addEventListener('click', onClick, true);
      window.addEventListener('keydown', onKey, true);
    };
    img.src = dataUrl;
  }

  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (!msg || !msg.type) return false;

    if (msg.type === 'SNAP_DETECT_SENSITIVE') {
      sendResponse({ ok: true, rects: detectSensitiveRects() });
      return false;
    }

    if (msg.type === 'SNAP_PING') {
      sendResponse({ ok: true });
      return false;
    }

    if (msg.type === 'SNAP_PREPARE') {
      sendResponse(preparePage(msg.hideScrollbars));
      return false;
    }

    if (msg.type === 'SNAP_SCROLL_TO') {
      sendResponse(scrollToPosition(msg.y, msg.hideSticky));
      return false;
    }

    if (msg.type === 'SNAP_CLEANUP') {
      cleanupPage();
      sendResponse({ ok: true });
      return false;
    }

    if (msg.type === 'SNAP_PILL_UPDATE') {
      updateProgressPill(msg.text || 'Capturing...');
      sendResponse({ ok: true });
      return false;
    }

    if (msg.type === 'SNAP_PILL_VISIBLE') {
      setProgressPillVisible(Boolean(msg.visible));
      sendResponse({ ok: true });
      return false;
    }

    if (msg.type === 'SNAP_START_REGION') {
      startRegionOverlay();
      sendResponse({ ok: true });
      return false;
    }

    if (msg.type === 'SNAP_START_ELEMENT_PICK') {
      startElementPickerOverlay();
      sendResponse({ ok: true });
      return false;
    }

    if (msg.type === 'SNAP_EL_PREPARE') {
      sendResponse(prepareElement(msg.hideScrollbars));
      return false;
    }

    if (msg.type === 'SNAP_EL_SCROLL_TO') {
      sendResponse(scrollElementTo(msg.y));
      return false;
    }

    if (msg.type === 'SNAP_EL_CLEANUP') {
      cleanupElement();
      sendResponse({ ok: true });
      return false;
    }

    if (msg.type === 'SNAP_START_COLOR_PICK') {
      startColorPickerOverlay(msg.dataUrl, msg.sourceUrl || '');
      sendResponse({ ok: true });
      return false;
    }

    return false;
  });
})();

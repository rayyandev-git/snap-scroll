/**
 * SnapScroll On-Demand Content Script
 * Injected ONLY when the user clicks capture. Zero background listeners, zero URL tracking.
 */

(() => {
  if (window.__SNAPSCROLL_LOADED__) return;
  window.__SNAPSCROLL_LOADED__ = true;

  let savedState = null;
  let hiddenStickyEls = [];
  let hiddenStickySet = new WeakSet();
  let unpinnedStickyEls = [];
  let revealedAnimEls = [];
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
    const vh = window.innerHeight || 800;
    const vw = window.innerWidth || 1200;
    const all = document.querySelectorAll('*');
    for (let i = 0; i < all.length; i++) {
      const el = all[i];
      if (!el || el.nodeType !== 1) continue;
      if (el.id === '__snapscroll_progress_pill__') continue;
      if (hiddenStickySet.has(el)) continue;
      const tag = el.tagName;
      if (tag === 'HTML' || tag === 'BODY' || tag === 'MAIN') continue;
      const cs = window.getComputedStyle(el);
      if (cs.position !== 'fixed' && cs.position !== 'sticky') continue;
      if (cs.visibility === 'hidden' || cs.display === 'none' || parseFloat(cs.opacity) === 0) continue;

      const r = el.getBoundingClientRect();
      // NEVER hide full-screen / large sticky or fixed content sections (e.g. AI/GSAP/Framer pinned sections!)
      const isLargeSection = r.height > Math.min(200, vh * 0.28) && r.width > vw * 0.4;
      const isFullScreenBackdrop = r.height >= vh * 0.85 && r.width >= vw * 0.85;
      if (isLargeSection || isFullScreenBackdrop) continue;

      // Only hide genuine chrome bars (navbars, headers, footers, floating chat / back-to-top buttons)
      if ((tag === 'SECTION' || tag === 'ARTICLE') && r.height > 140) continue;

      hiddenStickySet.add(el);
      hiddenStickyEls.push({
        el,
        prevVisibility: el.style.visibility,
        prevOpacity: el.style.opacity
      });
      el.style.visibility = 'hidden';
      el.style.opacity = '0';
    }
  }

  function revealScrollAnimations() {
    if (revealedAnimEls.length > 0) return;
    // Detect common scroll-reveal frameworks (AOS, Framer Motion, GSAP ScrollTrigger, Locomotive, CSS reveals)
    const candidates = document.querySelectorAll(
      '[data-aos], [data-scroll], [data-reveal], [style*="opacity: 0"], [style*="opacity:0"], main section, article'
    );
    for (let i = 0; i < candidates.length; i++) {
      const el = candidates[i];
      if (!el || el.nodeType !== 1) continue;
      if (el.id === '__snapscroll_progress_pill__') continue;
      const cs = window.getComputedStyle(el);
      if (cs.display === 'none' || cs.visibility === 'hidden') continue;
      const op = parseFloat(cs.opacity);
      if (op < 0.15) {
        revealedAnimEls.push({
          el,
          prevOpacity: el.style.opacity,
          prevTransform: el.style.transform
        });
        el.style.opacity = '1';
        if (cs.transform && cs.transform !== 'none') {
          el.style.transform = 'none';
        }
      }
    }
  }

  function restoreScrollAnimations() {
    for (const item of revealedAnimEls) {
      try {
        item.el.style.opacity = item.prevOpacity;
        item.el.style.transform = item.prevTransform;
      } catch {}
    }
    revealedAnimEls = [];
  }

  function unpinLargeStickySections() {
    if (unpinnedStickyEls.length > 0) return;
    const vh = window.innerHeight || 800;
    const vw = window.innerWidth || 1200;

    // 1. Handle GSAP ScrollTrigger .pin-spacer wrappers (used by ScrollSmoother, Framer, Webflow, AI sites)
    const pinSpacers = document.querySelectorAll('.pin-spacer, [class*="pin-spacer"]');
    for (let i = 0; i < pinSpacers.length; i++) {
      const spacer = pinSpacers[i];
      if (!spacer || spacer.nodeType !== 1) continue;
      const child = spacer.firstElementChild;
      if (!child) continue;
      const cr = child.getBoundingClientRect();
      unpinnedStickyEls.push({
        el: child,
        prevPosition: child.style.position,
        prevTop: child.style.top,
        prevLeft: child.style.left,
        prevWidth: child.style.width,
        prevMaxWidth: child.style.maxWidth,
        prevTransform: child.style.transform,
        parent: spacer,
        prevParentHeight: spacer.style.height,
        prevParentMinHeight: spacer.style.minHeight,
        prevParentPaddingBottom: spacer.style.paddingBottom,
        prevParentPaddingTop: spacer.style.paddingTop
      });
      spacer.style.height = 'auto';
      spacer.style.minHeight = '0px';
      spacer.style.paddingTop = '0px';
      spacer.style.paddingBottom = '0px';
      child.style.position = 'relative';
      child.style.top = 'auto';
      child.style.left = 'auto';
      if (cr.width > 0 && cr.width < vw) child.style.width = '100%';
    }

    // 2. Handle CSS position: sticky tall scroll-story wrappers
    const all = document.querySelectorAll('*');
    for (let i = 0; i < all.length; i++) {
      const el = all[i];
      if (!el || el.nodeType !== 1) continue;
      if (el.id === '__snapscroll_progress_pill__') continue;
      const tag = el.tagName;
      if (tag === 'HTML' || tag === 'BODY') continue;
      const cs = window.getComputedStyle(el);
      if (cs.position !== 'sticky') continue;
      const r = el.getBoundingClientRect();
      const isPinnedSection = r.height >= Math.min(260, vh * 0.42) && r.width >= vw * 0.45;
      if (!isPinnedSection) continue;
      const parent = el.parentElement;
      const parentH = parent ? parent.getBoundingClientRect().height : 0;
      const isTallWrapper = parentH >= r.height * 1.25;
      unpinnedStickyEls.push({
        el,
        prevPosition: el.style.position,
        prevTop: el.style.top,
        parent: isTallWrapper ? parent : null,
        prevParentHeight: isTallWrapper ? parent.style.height : '',
        prevParentMinHeight: isTallWrapper ? parent.style.minHeight : ''
      });
      el.style.position = 'relative';
      el.style.top = 'auto';
      if (isTallWrapper) {
        parent.style.height = 'auto';
        parent.style.minHeight = '0px';
      }
    }
  }

  function restoreUnpinnedStickySections() {
    for (const item of unpinnedStickyEls) {
      try {
        item.el.style.position = item.prevPosition;
        item.el.style.top = item.prevTop;
        if (item.prevLeft !== undefined) item.el.style.left = item.prevLeft;
        if (item.prevWidth !== undefined) item.el.style.width = item.prevWidth;
        if (item.prevMaxWidth !== undefined) item.el.style.maxWidth = item.prevMaxWidth;
        if (item.prevTransform !== undefined) item.el.style.transform = item.prevTransform;
        if (item.parent) {
          item.parent.style.height = item.prevParentHeight;
          item.parent.style.minHeight = item.prevParentMinHeight;
          if (item.prevParentPaddingBottom !== undefined) item.parent.style.paddingBottom = item.prevParentPaddingBottom;
          if (item.prevParentPaddingTop !== undefined) item.parent.style.paddingTop = item.prevParentPaddingTop;
        }
      } catch {}
    }
    unpinnedStickyEls = [];
  }

  function restoreFixedAndSticky() {
    for (const item of hiddenStickyEls) {
      try {
        item.el.style.visibility = item.prevVisibility;
        item.el.style.opacity = item.prevOpacity;
      } catch {}
    }
    hiddenStickyEls = [];
    hiddenStickySet = new WeakSet();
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

    // Always inject temporary capture stylesheet: instant scroll & pause CSS transitions
    const style = document.createElement('style');
    style.id = '__snapscroll_hide_scroll__';
    style.textContent = `
      html, body { scroll-behavior: auto !important; }
      *, *::before, *::after { transition-duration: 0s !important; transition-delay: 0s !important; }
      ${hideScrollbars ? `
        html::-webkit-scrollbar, body::-webkit-scrollbar, *::-webkit-scrollbar {
          display: none !important;
          width: 0 !important;
          height: 0 !important;
        }
        html, body {
          scrollbar-width: none !important;
        }
      ` : ''}
    `;
    (document.head || html).appendChild(style);
    savedState.styleEl = style;

    // Unpin tall sticky scroll-story sections BEFORE measuring page height so height matches exact static flow!
    unpinLargeStickySections();

    const isAnimatedSite = !!(
      unpinnedStickyEls.length > 0 ||
      document.querySelector('.pin-spacer, [class*="pin-spacer"], #smooth-wrapper, [data-aos], [data-scroll], [data-reveal]')
    );

    return { ok: true, isAnimatedSite, ...getPageMetrics() };
  }

  function scrollToPosition(y, shouldHideSticky) {
    if (shouldHideSticky) {
      hideFixedAndSticky();
    }
    window.scrollTo({ top: y, left: 0, behavior: 'instant' });
    // Notify scroll-reveal libraries (GSAP/Framer/Lenis/AOS) so elements update immediately
    try { window.dispatchEvent(new Event('scroll')); } catch {}
    revealScrollAnimations();
    return { ok: true, actualY: window.scrollY };
  }

  function cleanupPage() {
    removeProgressPill();
    restoreFixedAndSticky();
    restoreUnpinnedStickySections();
    restoreScrollAnimations();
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

  function isInsideFixed(el) {
    let cur = el && el.nodeType === 1 ? el : el?.parentElement;
    while (cur && cur !== document.body && cur !== document.documentElement) {
      const pos = window.getComputedStyle(cur).position;
      if (pos === 'fixed') return true;
      cur = cur.parentElement;
    }
    return false;
  }

  // On-demand sensitive text & INPUT detector (emails, passwords, phones, cards)
  // Runs ONLY when user enables Auto-Blur in Settings. Works for fullpage, visible, region & element!
  function detectSensitiveRects(mode = 'fullpage') {
    const rects = [];
    const emailRe = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g;
    const phoneRe = /(?:\+?\d{1,3}[\s.-]?)?(?:\(?\d{3}\)?[\s.-]?\d{3}[\s.-]?\d{4})/g;
    const cardRe = /\b(?:\d{4}[\s-]?){3}\d{3,4}\b/g;
    const addScroll = mode === 'fullpage';

    const pushRect = (el, r, kind) => {
      if (!r || r.width < 12 || r.height < 8) return;
      const fixed = isInsideFixed(el);
      const sx = addScroll && !fixed ? window.scrollX : 0;
      const sy = addScroll && !fixed ? window.scrollY : 0;
      rects.push({ x: r.left + sx, y: r.top + sy, w: r.width, h: r.height, kind });
    };

    // 1) Scan form inputs (password, email, tel, card fields — previously completely missed!)
    const inputSelector = [
      'input[type="password"]',
      'input[type="email"]',
      'input[type="tel"]',
      'input[name*="pass" i]',
      'input[id*="pass" i]',
      'input[name*="email" i]',
      'input[name*="card" i]',
      'input[name*="cvv" i]',
      'input[autocomplete*="password" i]',
      'input[autocomplete*="cc-" i]'
    ].join(',');
    const inputs = document.querySelectorAll(inputSelector);
    for (let i = 0; i < inputs.length && rects.length < 150; i++) {
      const inp = inputs[i];
      const cs = window.getComputedStyle(inp);
      if (cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) === 0) continue;
      // Blur password/sensitive input always if non-empty OR type=password (shows dots)
      const val = String(inp.value || '');
      if (inp.type === 'password' || val.length >= 3) {
        pushRect(inp, inp.getBoundingClientRect(), inp.type === 'password' ? 'password' : 'input');
      }
    }

    // 2) Scan visible text nodes for emails, phones & card numbers
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    let node;
    while ((node = walker.nextNode()) && rects.length < 150) {
      const text = node.nodeValue;
      if (!text || text.length < 6) continue;
      const parent = node.parentElement;
      if (!parent) continue;
      const tag = parent.tagName;
      if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'NOSCRIPT') continue;
      const cs = window.getComputedStyle(parent);
      if (cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) === 0) continue;

      const patterns = [
        { re: emailRe, kind: 'email' },
        { re: phoneRe, kind: 'phone' },
        { re: cardRe, kind: 'card' }
      ];
      for (const { re, kind } of patterns) {
        re.lastIndex = 0;
        let m;
        while ((m = re.exec(text)) !== null && rects.length < 150) {
          try {
            const range = document.createRange();
            range.setStart(node, m.index);
            range.setEnd(node, m.index + m[0].length);
            pushRect(parent, range.getBoundingClientRect(), kind);
          } catch {}
        }
      }
    }
    return rects;
  }

  // Option A Zero-Bloat Text Layer: lightweight bbox + text for exact Copy Text from Image
  function collectTextLayer(mode = 'fullpage') {
    const blocks = [];
    const addScroll = mode === 'fullpage';
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    let node;
    while ((node = walker.nextNode()) && blocks.length < 700) {
      const raw = (node.nodeValue || '').replace(/\s+/g, ' ').trim();
      if (!raw || raw.length < 2) continue;
      const parent = node.parentElement;
      if (!parent) continue;
      const tag = parent.tagName;
      if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'NOSCRIPT' || tag === 'SVG') continue;
      const cs = window.getComputedStyle(parent);
      if (cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) === 0) continue;
      try {
        const range = document.createRange();
        range.selectNodeContents(node);
        const r = range.getBoundingClientRect();
        if (r.width >= 6 && r.height >= 6) {
          const fixed = isInsideFixed(parent);
          const sx = addScroll && !fixed ? window.scrollX : 0;
          const sy = addScroll && !fixed ? window.scrollY : 0;
          blocks.push({
            x: Math.round(r.left + sx),
            y: Math.round(r.top + sy),
            w: Math.round(r.width),
            h: Math.round(r.height),
            t: raw.slice(0, 300)
          });
        }
      } catch {}
    }
    return blocks;
  }

  function collectChatMarkdown() {
    if (!activeScrollEl) return '';
    const text = (activeScrollEl.innerText || '').trim();
    return text.slice(0, 30000);
  }

  // Optional Live Page Pixel Ruler Overlay
  function extractTextInViewportRect(rect) {
    const pieces = [];
    const seen = new Set();
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, {
      acceptNode(node) {
        if (!node.nodeValue || !node.nodeValue.trim()) return NodeFilter.FILTER_REJECT;
        const p = node.parentElement;
        if (!p) return NodeFilter.FILTER_REJECT;
        if (p.closest('#snapscroll-copytext-overlay, #snapscroll-copytext-result, #snapscroll-focus-reel-pill')) return NodeFilter.FILTER_REJECT;
        const tag = p.tagName;
        if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'NOSCRIPT' || tag === 'TEMPLATE') return NodeFilter.FILTER_REJECT;
        const st = getComputedStyle(p);
        if (st.display === 'none' || st.visibility === 'hidden' || parseFloat(st.opacity) === 0) return NodeFilter.FILTER_REJECT;
        return NodeFilter.FILTER_ACCEPT;
      }
    });
    let node;
    while ((node = walker.nextNode())) {
      const range = document.createRange();
      range.selectNodeContents(node);
      const rects = range.getClientRects();
      let hitRect = null;
      for (const r of rects) {
        const overlapX = Math.max(0, Math.min(rect.right, r.right) - Math.max(rect.left, r.left));
        const overlapY = Math.max(0, Math.min(rect.bottom, r.bottom) - Math.max(rect.top, r.top));
        if (overlapX > 2 && overlapY > 2) { hitRect = r; break; }
      }
      if (hitRect) {
        const txt = node.nodeValue.replace(/\s+/g, ' ').trim();
        const key = `${Math.round(hitRect.top / 8)}_${Math.round(hitRect.left / 8)}_${txt}`;
        if (txt && !seen.has(key)) {
          seen.add(key);
          pieces.push({ top: hitRect.top, left: hitRect.left, text: txt });
        }
      }
    }
    // Also include visible input/textarea values inside the crop box
    document.querySelectorAll('input[type="text"], input[type="search"], input[type="email"], input[type="url"], textarea').forEach((el) => {
      if (el.closest('#snapscroll-copytext-result')) return;
      const val = (el.value || '').trim();
      if (!val) return;
      const r = el.getBoundingClientRect();
      const overlapX = Math.max(0, Math.min(rect.right, r.right) - Math.max(rect.left, r.left));
      const overlapY = Math.max(0, Math.min(rect.bottom, r.bottom) - Math.max(rect.top, r.top));
      if (overlapX > 4 && overlapY > 4) {
        pieces.push({ top: r.top, left: r.left, text: val });
      }
    });
    pieces.sort((a, b) => (Math.abs(a.top - b.top) > 10 ? a.top - b.top : a.left - b.left));
    const lines = [];
    let curLine = [];
    let lastTop = null;
    for (const item of pieces) {
      if (lastTop !== null && Math.abs(item.top - lastTop) > 10) {
        lines.push(curLine.join(' '));
        curLine = [item.text];
      } else {
        curLine.push(item.text);
      }
      lastTop = item.top;
    }
    if (curLine.length) lines.push(curLine.join(' '));
    return lines.join('\n').trim();
  }

  function showCopyTextResultPopup(text, anchorRect) {
    document.getElementById('snapscroll-copytext-result')?.remove();
    const host = document.createElement('div');
    host.id = 'snapscroll-copytext-result';
    const popW = 330;
    const left = Math.max(12, Math.min(window.innerWidth - popW - 12, anchorRect.left));
    const top = anchorRect.bottom + 10 + 185 < window.innerHeight
      ? anchorRect.bottom + 10
      : Math.max(12, anchorRect.top - 185);
    host.style.cssText = `position:fixed;left:${left}px;top:${top}px;width:${popW}px;z-index:2147483646;pointer-events:auto;`;
    const sh = host.attachShadow({ mode: 'open' });
    const hasText = !!text;
    sh.innerHTML = `
      <style>
        .card{background:rgba(24,24,27,0.96);color:#f4f4f5;border:1px solid rgba(255,255,255,0.14);border-radius:14px;padding:11px;box-shadow:0 16px 40px rgba(0,0,0,0.42);font-family:system-ui,-apple-system,Segoe UI,sans-serif;backdrop-filter:blur(10px)}
        .head{display:flex;align-items:center;justify-content:space-between;margin-bottom:8px;font-size:12px;font-weight:700}
        .badge{color:#34d399;font-weight:650;font-size:11px}
        .badge.warn{color:#fbbf24}
        .x{border:none;background:rgba(255,255,255,0.1);color:#e4e4e7;width:22px;height:22px;border-radius:50%;cursor:pointer;font-size:13px;display:grid;place-items:center}
        textarea{width:100%;box-sizing:border-box;min-height:84px;max-height:160px;resize:vertical;border-radius:9px;border:1px solid rgba(255,255,255,0.16);background:rgba(9,9,11,0.72);color:#fafafa;padding:8px;font:12px/1.45 system-ui,-apple-system,sans-serif;outline:none}
        textarea:focus{border-color:#6366f1}
        .actions{display:flex;gap:6px;margin-top:8px}
        button.btn{flex:1;border:none;border-radius:8px;padding:7px 9px;font:600 11.5px system-ui,-apple-system,sans-serif;cursor:pointer;background:rgba(255,255,255,0.12);color:#fff}
        button.btn.pri{background:#5e6ad2}
        button.btn:hover{filter:brightness(1.1)}
      </style>
      <div class="card">
        <div class="head">
          <span>${hasText ? 'Copied from crop!' : 'No selectable text here'}</span>
          <span class="badge ${hasText ? '' : 'warn'}">${hasText ? 'Auto-copied ✓' : 'Image text'}</span>
          <button class="x" id="ctClose" title="Close (Esc)">×</button>
        </div>
        <textarea id="ctArea" placeholder="Text inside cropped area appears here...">${hasText ? text.replace(/</g, '&lt;') : ''}</textarea>
        <div class="actions">
          ${hasText ? '<button class="btn pri" id="ctCopyAll">Copy All</button><button class="btn" id="ctCopySel">Copy Selected</button>' : '<button class="btn pri" id="ctOpenRecrop">Crop Again</button>'}
        </div>
      </div>`;
    document.body.appendChild(host);

    const area = sh.getElementById('ctArea');
    const close = () => {
      document.removeEventListener('keydown', onEsc, true);
      host.remove();
    };
    const onEsc = (e) => { if (e.key === 'Escape') close(); };
    document.addEventListener('keydown', onEsc, true);
    sh.getElementById('ctClose').addEventListener('click', close);

    if (hasText) {
      navigator.clipboard?.writeText(text).catch(() => {});
      sh.getElementById('ctCopyAll')?.addEventListener('click', () => {
        navigator.clipboard?.writeText(area.value).catch(() => {});
        const b = sh.getElementById('ctCopyAll');
        b.textContent = 'Copied ✓';
        setTimeout(() => { b.textContent = 'Copy All'; }, 1200);
      });
      sh.getElementById('ctCopySel')?.addEventListener('click', () => {
        const s = area.value.slice(area.selectionStart, area.selectionEnd).trim();
        const out = s || area.value;
        navigator.clipboard?.writeText(out).catch(() => {});
        const b = sh.getElementById('ctCopySel');
        b.textContent = s ? 'Part Copied ✓' : 'Copied All ✓';
        setTimeout(() => { b.textContent = 'Copy Selected'; }, 1200);
      });
      setTimeout(() => area.focus(), 40);
    } else {
      sh.getElementById('ctOpenRecrop')?.addEventListener('click', () => {
        close();
        startCopyTextCropOverlay();
      });
    }
  }

  function startCopyTextCropOverlay() {
    if (regionCleanup) regionCleanup();
    document.getElementById('snapscroll-copytext-result')?.remove();
    const overlay = document.createElement('div');
    overlay.id = 'snapscroll-copytext-overlay';
    Object.assign(overlay.style, {
      position: 'fixed',
      inset: '0',
      zIndex: '2147483645',
      background: 'rgba(15, 23, 42, 0.28)',
      cursor: 'crosshair',
      userSelect: 'none'
    });
    const hint = document.createElement('div');
    hint.textContent = 'Drag over text to auto-copy • Esc to cancel';
    Object.assign(hint.style, {
      position: 'fixed',
      top: '14px',
      left: '50%',
      transform: 'translateX(-50%)',
      padding: '7px 14px',
      borderRadius: '999px',
      background: 'rgba(24,24,27,0.92)',
      color: '#f4f4f5',
      font: '600 12px system-ui,-apple-system,sans-serif',
      boxShadow: '0 8px 24px rgba(0,0,0,0.3)',
      pointerEvents: 'none'
    });
    const selBox = document.createElement('div');
    Object.assign(selBox.style, {
      position: 'fixed',
      display: 'none',
      border: '2px solid #6366f1',
      background: 'rgba(99, 102, 241, 0.14)',
      borderRadius: '4px',
      pointerEvents: 'none'
    });
    overlay.appendChild(hint);
    overlay.appendChild(selBox);
    document.body.appendChild(overlay);

    let startX = 0;
    let startY = 0;
    let dragging = false;

    const cleanup = () => {
      document.removeEventListener('keydown', onKey, true);
      overlay.remove();
      regionCleanup = null;
    };
    const onKey = (e) => { if (e.key === 'Escape') cleanup(); };
    document.addEventListener('keydown', onKey, true);

    overlay.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      dragging = true;
      startX = e.clientX;
      startY = e.clientY;
      selBox.style.display = 'block';
      selBox.style.left = `${startX}px`;
      selBox.style.top = `${startY}px`;
      selBox.style.width = '0px';
      selBox.style.height = '0px';
      try { overlay.setPointerCapture(e.pointerId); } catch {}
    });
    overlay.addEventListener('pointermove', (e) => {
      if (!dragging) return;
      const x = Math.min(startX, e.clientX);
      const y = Math.min(startY, e.clientY);
      const w = Math.abs(e.clientX - startX);
      const h = Math.abs(e.clientY - startY);
      selBox.style.left = `${x}px`;
      selBox.style.top = `${y}px`;
      selBox.style.width = `${w}px`;
      selBox.style.height = `${h}px`;
    });
    overlay.addEventListener('pointerup', (e) => {
      if (!dragging) return;
      dragging = false;
      const left = Math.min(startX, e.clientX);
      const top = Math.min(startY, e.clientY);
      const width = Math.abs(e.clientX - startX);
      const height = Math.abs(e.clientY - startY);
      const rect = { left, top, right: left + width, bottom: top + height, width, height };
      cleanup();
      if (width < 8 || height < 8) return;
      const text = extractTextInViewportRect(rect);
      showCopyTextResultPopup(text, rect);
    });

    regionCleanup = cleanup;
  }

  function startLiveRulerOverlay() {
    if (regionCleanup) regionCleanup();
    const overlay = document.createElement('div');
    Object.assign(overlay.style, {
      position: 'fixed', inset: '0', zIndex: '2147483647',
      cursor: 'crosshair', background: 'rgba(9,10,14,0.08)', userSelect: 'none'
    });
    const line = document.createElement('div');
    Object.assign(line.style, {
      position: 'fixed', display: 'none', height: '2px',
      background: '#ec4899', transformOrigin: '0 50%', pointerEvents: 'none',
      boxShadow: '0 0 8px rgba(236,72,153,0.7)'
    });
    const badge = document.createElement('div');
    Object.assign(badge.style, {
      position: 'fixed', display: 'none', padding: '5px 10px', borderRadius: '999px',
      background: '#111113', color: '#fff', fontSize: '12px', fontWeight: '700',
      fontFamily: 'ui-monospace, Menlo, monospace', pointerEvents: 'none',
      boxShadow: '0 6px 18px rgba(0,0,0,0.4)'
    });
    const hint = document.createElement('div');
    hint.textContent = 'Drag to measure distance in px  •  Esc to exit';
    Object.assign(hint.style, {
      position: 'fixed', top: '18px', left: '50%', transform: 'translateX(-50%)',
      padding: '8px 16px', borderRadius: '999px', background: '#111113', color: '#f4f4f5',
      fontSize: '12.5px', fontWeight: '600', fontFamily: '-apple-system, Segoe UI, sans-serif',
      border: '1px solid rgba(236,72,153,0.5)', pointerEvents: 'none'
    });
    overlay.appendChild(line); overlay.appendChild(badge); overlay.appendChild(hint);
    document.documentElement.appendChild(overlay);

    let sx = 0, sy = 0, down = false;
    const onDown = (e) => { down = true; sx = e.clientX; sy = e.clientY; line.style.display = 'block'; badge.style.display = 'block'; };
    const onMove = (e) => {
      if (!down) return;
      const dx = e.clientX - sx, dy = e.clientY - sy;
      const dist = Math.hypot(dx, dy);
      const ang = Math.atan2(dy, dx) * (180 / Math.PI);
      line.style.left = `${sx}px`; line.style.top = `${sy}px`;
      line.style.width = `${dist}px`; line.style.transform = `rotate(${ang}deg)`;
      badge.textContent = `${Math.round(dist)} px  (W: ${Math.abs(Math.round(dx))}, H: ${Math.abs(Math.round(dy))})`;
      badge.style.left = `${Math.min(window.innerWidth - 190, (sx + e.clientX) / 2 - 70)}px`;
      badge.style.top = `${Math.max(10, (sy + e.clientY) / 2 - 34)}px`;
    };
    const onUp = () => { down = false; };
    const onKey = (e) => { if (e.key === 'Escape') cleanup(); };
    const cleanup = () => {
      overlay.removeEventListener('mousedown', onDown);
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      window.removeEventListener('keydown', onKey, true);
      overlay.remove();
      regionCleanup = null;
    };
    regionCleanup = cleanup;
    overlay.addEventListener('mousedown', onDown);
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    window.addEventListener('keydown', onKey, true);
  }

  // Optional Table -> CSV Picker
  function startTableCsvPicker() {
    if (regionCleanup) regionCleanup();
    const box = document.createElement('div');
    Object.assign(box.style, {
      position: 'fixed', zIndex: '2147483647', display: 'none', pointerEvents: 'none',
      border: '2.5px solid #10b981', borderRadius: '8px', background: 'rgba(16,185,129,0.12)'
    });
    const hint = document.createElement('div');
    hint.textContent = 'Hover any HTML <table> & click to export CSV  •  Esc to cancel';
    Object.assign(hint.style, {
      position: 'fixed', top: '18px', left: '50%', transform: 'translateX(-50%)',
      zIndex: '2147483647', padding: '8px 16px', borderRadius: '999px',
      background: '#111113', color: '#f4f4f5', fontSize: '12.5px', fontWeight: '600',
      fontFamily: '-apple-system, Segoe UI, sans-serif', border: '1px solid rgba(16,185,129,0.55)', pointerEvents: 'none'
    });
    document.documentElement.appendChild(box); document.documentElement.appendChild(hint);

    let hovered = null;
    const onMove = (e) => {
      const tbl = document.elementFromPoint(e.clientX, e.clientY)?.closest('table');
      hovered = tbl || null;
      if (!tbl) { box.style.display = 'none'; return; }
      const r = tbl.getBoundingClientRect();
      box.style.display = 'block';
      box.style.left = `${r.left}px`; box.style.top = `${r.top}px`;
      box.style.width = `${r.width}px`; box.style.height = `${r.height}px`;
    };
    const onClick = (e) => {
      e.preventDefault(); e.stopPropagation();
      const tbl = hovered || document.elementFromPoint(e.clientX, e.clientY)?.closest('table');
      cleanup();
      if (!tbl) return;
      const rows = Array.from(tbl.querySelectorAll('tr')).map((tr) =>
        Array.from(tr.querySelectorAll('th, td')).map((cell) => {
          const val = (cell.innerText || '').replace(/\r?\n/g, ' ').replace(/"/g, '""').trim();
          return `"${val}"`;
        }).join(',')
      );
      const csv = rows.join('\n');
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `snapscroll-table-${Date.now()}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
    };
    const onKey = (e) => { if (e.key === 'Escape') cleanup(); };
    const cleanup = () => {
      window.removeEventListener('mousemove', onMove, true);
      window.removeEventListener('click', onClick, true);
      window.removeEventListener('keydown', onKey, true);
      box.remove(); hint.remove();
      regionCleanup = null;
    };
    regionCleanup = cleanup;
    window.addEventListener('mousemove', onMove, true);
    window.addEventListener('click', onClick, true);
    window.addEventListener('keydown', onKey, true);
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
      sendResponse({ ok: true, rects: detectSensitiveRects(msg.mode || 'fullpage') });
      return false;
    }

    if (msg.type === 'SNAP_COLLECT_TEXT') {
      sendResponse({ ok: true, blocks: collectTextLayer(msg.mode || 'fullpage') });
      return false;
    }

    if (msg.type === 'SNAP_COLLECT_CHAT_TEXT') {
      sendResponse({ ok: true, text: collectChatMarkdown() });
      return false;
    }

    if (msg.type === 'SNAP_START_RULER') {
      startLiveRulerOverlay();
      sendResponse({ ok: true });
      return false;
    }

    if (msg.type === 'SNAP_START_TABLE_CSV') {
      startTableCsvPicker();
      sendResponse({ ok: true });
      return false;
    }

    if (msg.type === 'SNAP_START_COPY_TEXT') {
      startCopyTextCropOverlay();
      sendResponse({ ok: true });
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

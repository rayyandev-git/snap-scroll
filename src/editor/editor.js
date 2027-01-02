/**
 * SnapScroll Studio — Pro Object-Based Canvas Editor, Inline Text Box, Mockup Frame,
 * Step Callouts, PDF Exporter, Image Compressor w/ Before-After Slider, History & Settings.
 * 100% local processing. ALL animations powered exclusively by GSAP.
 */

(() => {
  const MAX_CANVAS_HEIGHT = 16000;
  const $ = (id) => document.getElementById(id);

  let settings = null;
  let currentCaptureId = null;
  let currentTitle = 'Untitled Capture';
  let currentView = 'editor';

  // Canvas state
  const mainCanvas = $('mainCanvas');
  const mainCtx = mainCanvas.getContext('2d');
  const overlayCanvas = $('overlayCanvas');
  const overlayCtx = overlayCanvas.getContext('2d');

  // Interactive vector annotation objects
  let annotations = [];
  let selectedId = null;
  let stepCounter = 1;

  // Browser Mockup Frame state
  const frameCfg = {
    enabled: false,
    device: 'browser', // 'browser' | 'macbook' | 'desktop' | 'tablet' | 'mobile'
    grad: 'light',
    padding: 56,
    radius: 14,
    header: true,
    shadow: true,
    aspect: 'auto',
    headline: '',
    footer: '',
    bgImg: null
  };
  let exportScale = 1;

  // Sticker & Smart Snap Guide state
  let activeSticker = '✅';
  let snapGuide = { x: null, y: null };
  let activeHistoryTag = 'all';
  let activeTextBlocks = [];
  let activeChatText = '';

  const TOOL_HINTS = {
    select: 'Click shape to move, resize, or rotate',
    pan: 'Pan canvas — drag to scroll',
    crop: 'Drag rectangle to crop image',
    arrow: 'Drag to draw arrow (styles in bar)',
    rect: 'Drag to draw rectangle',
    ellipse: 'Drag to draw ellipse',
    pen: 'Freehand draw',
    highlight: 'Drag to highlight area',
    blur: 'Drag to blur (click box to Unblur)',
    spotlight: 'Drag area to focus & dim rest',
    text: 'Click canvas for inline text box',
    step: 'Click to stamp 1, 2, 3 callouts',
    sticker: 'Click to stamp emoji (keys 1–8)',
    magnifier: 'Click to place 2× loupe lens',
    measure: 'Drag between 2 points to measure px',
    eyedropper: 'Click pixel to copy HEX color',
    copytext: 'Drag over screenshot text to copy'
  };

  const FRAME_GRADIENTS = {
    aurora: ['#4f46e5', '#9333ea', '#06b6d4'],
    sunset: ['#f97316', '#ec4899', '#8b5cf6'],
    emerald: ['#059669', '#0891b2', '#2563eb'],
    midnight: ['#0f172a', '#1e293b', '#334155'],
    candy: ['#f472b6', '#a78bfa', '#38bdf8'],
    light: ['#f8fafc', '#e2e8f0'],
    none: null
  };

  // Snapshot history for Undo/Redo
  let undoStack = [];
  let redoStack = [];
  const MAX_UNDO = 20;

  let activeTool = 'pan';
  let strokeColor = '#ef4444';
  let strokeWidth = 4;
  let zoom = 1;
  let fitMode = true;

  // Pointer interaction state
  let isDrawing = false;
  let isPanning = false;
  let isMovingShape = false;
  let isRotatingShape = false;
  let isResizingShape = false;
  let resizeStart = null;
  let moveOrigin = { x: 0, y: 0, objX: 0, objY: 0 };
  let panStart = { x: 0, y: 0, scrollLeft: 0, scrollTop: 0 };
  let startPt = { x: 0, y: 0 };
  let penPoints = [];
  let cropRect = null;
  let previewObj = null;

  // Inline Text Editor state
  let textEditState = { active: false, editingId: null, canvasX: 0, canvasY: 0, bold: true, italic: false, bgEnabled: true };

  function cloneAnnotations(list) {
    return list.map((a) => ({
      ...a,
      points: a.points ? a.points.map((p) => ({ x: p.x, y: p.y })) : undefined
    }));
  }

  // Safe download helper: sanitizes illegal Windows/Chrome filename chars & checks lastError (with <a> fallback!)
  function cleanFileBase(raw, fallback = 'snapscroll') {
    const cleaned = String(raw || fallback)
      .replace(/\.[^.]+$/, '')
      .replace(/[<>:"/\\|?*\x00-\x1F&]+/g, '-')
      .replace(/\s+/g, '-')
      .replace(/-+/g, '-')
      .replace(/^[.-]+|[.-]+$/g, '')
      .slice(0, 48);
    return cleaned || fallback;
  }

  function safeDownload(url, filename) {
    let safeName = String(filename || 'snapscroll.png')
      .replace(/[<>:"/\\|?*\x00-\x1F]+/g, '-')
      .replace(/-+/g, '-');
    if (settings && settings.downloadSubfolder && settings.downloadSubfolder.trim()) {
      const sub = settings.downloadSubfolder.trim().replace(/[<>:"/\\|?*\x00-\x1F]+/g, '').replace(/\.\./g, '');
      if (sub) safeName = `${sub}/${safeName}`;
    }

    const fallbackAnchor = () => {
      try {
        const a = document.createElement('a');
        a.href = url;
        a.download = safeName;
        document.body.appendChild(a);
        a.click();
        a.remove();
        showToast(`Saved ${safeName}`);
      } catch {
        showToast('Download failed — try right-click Save Image', 'error');
      }
    };

    try {
      chrome.downloads.download({ url, filename: safeName, saveAs: false }, (downloadId) => {
        if (chrome.runtime.lastError || !downloadId) {
          console.warn('chrome.downloads failed:', chrome.runtime.lastError?.message);
          fallbackAnchor();
        } else {
          showToast(`Saved ${safeName}`);
        }
      });
    } catch {
      fallbackAnchor();
    }
  }

  function showToast(msg, type = 'ok') {
    const t = $('toast');
    t.textContent = msg;
    t.style.display = 'block';
    t.style.borderColor = type === 'error' ? 'rgba(239,68,68,0.5)' : 'rgba(16,185,129,0.5)';
    t.style.color = type === 'error' ? '#ef4444' : '#10b981';
    gsap.killTweensOf(t);
    gsap.fromTo(t, { y: 18, opacity: 0, scale: 0.96 }, { y: 0, opacity: 1, scale: 1, duration: 0.26, ease: 'power3.out' });
    setTimeout(() => {
      gsap.to(t, {
        y: 12,
        opacity: 0,
        duration: 0.22,
        ease: 'power2.in',
        onComplete: () => (t.style.display = 'none')
      });
    }, 2600);
  }

  function setTheme(theme) {
    document.documentElement.setAttribute('data-theme', theme);
  }

  function animateSwitch(el, on, immediate = false) {
    el.setAttribute('aria-checked', String(on));
    const thumb = el.querySelector('.switch-thumb');
    const tx = on ? 18 : 0;
    if (immediate) gsap.set(thumb, { x: tx });
    else gsap.to(thumb, { x: tx, duration: 0.24, ease: 'power3.out' });
  }

  function loadImage(src) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = reject;
      img.src = src;
    });
  }

  function switchView(view) {
    currentView = view;
    commitInlineText(true);
    document.querySelectorAll('.nav-tab').forEach((tab) => {
      tab.classList.toggle('active', tab.dataset.view === (view === 'detail' ? 'history' : view));
    });
    ['editor', 'history', 'detail', 'compress', 'focus', 'storage', 'settings'].forEach((name) => {
      const el = $(`view-${name}`);
      if (!el) return;
      if (name === view) {
        el.style.display = 'block';
        gsap.fromTo(el, { opacity: 0, y: 8 }, { opacity: 1, y: 0, duration: 0.24, ease: 'power3.out' });
      } else {
        el.style.display = 'none';
      }
    });
    $('editorMeta').style.visibility = view === 'editor' ? 'visible' : 'hidden';
    $('editorExports').style.visibility = view === 'editor' ? 'visible' : 'hidden';

    if (view === 'history') renderHistory($('historySearch')?.value || '');
    if (view === 'compress') renderCompressList();
    if (view === 'focus') {
      refreshFocusDashboard(true);
      startFocusPolling();
    } else {
      stopFocusPolling();
    }
    if (view === 'storage') {
      refreshStorageDashboard();
      startStoragePolling();
    } else {
      stopStoragePolling();
    }
    if (view === 'settings') populateSettings();
  }

  function updateDimensionsLabel() {
    if (!mainCanvas.width || !mainCanvas.height) {
      $('dimPill').textContent = '— × —';
      return;
    }
    $('dimPill').textContent = `${mainCanvas.width} × ${mainCanvas.height} px`;
  }

  function getEffectiveStrokeWidth() {
    return Math.max(strokeWidth, Math.round(strokeWidth / Math.max(zoom, 0.25)));
  }

  function applyZoom(newZoom, isFit = false) {
    if (!mainCanvas.width || !mainCanvas.height) {
      showToast('Capture or open an image first', 'error');
      return;
    }
    fitMode = isFit;
    zoom = Math.max(0.1, Math.min(4, newZoom));
    const displayW = Math.round(mainCanvas.width * zoom);
    const displayH = Math.round(mainCanvas.height * zoom);
    const stage = $('canvasStage');
    gsap.killTweensOf(stage, 'width,height');
    gsap.to(stage, {
      width: displayW,
      height: displayH,
      duration: 0.18,
      ease: 'power2.out',
      onUpdate: () => renderOverlay()
    });
    $('zoomLabel').textContent = `${Math.round(zoom * 100)}%`;
    $('fitBtn').classList.toggle('active', isFit);
    $('actualBtn').classList.toggle('active', !isFit && Math.abs(zoom - 1) < 0.01);
  }

  function fitToWidth() {
    if (!mainCanvas.width) return;
    const availW = Math.max(240, $('canvasViewport').clientWidth - 180);
    const z = Math.min(1, availW / mainCanvas.width);
    applyZoom(z, true);
  }

  // Lightweight Undo/Redo: only snapshot heavy base pixels when blur/crop mutates mainCanvas
  function pushUndo(includePixels = false) {
    if (!mainCanvas.width) return;
    const entry = {
      annotations: cloneAnnotations(annotations),
      stepCounter
    };
    if (includePixels) {
      entry.width = mainCanvas.width;
      entry.height = mainCanvas.height;
      entry.data = mainCtx.getImageData(0, 0, mainCanvas.width, mainCanvas.height);
    }
    undoStack.push(entry);
    if (undoStack.length > MAX_UNDO) undoStack.shift();
    redoStack = [];
  }

  function doUndo() {
    if (undoStack.length === 0) return;
    const prev = undoStack.pop();
    const redoEntry = {
      annotations: cloneAnnotations(annotations),
      stepCounter
    };
    if (prev.data) {
      redoEntry.width = mainCanvas.width;
      redoEntry.height = mainCanvas.height;
      redoEntry.data = mainCtx.getImageData(0, 0, mainCanvas.width, mainCanvas.height);
      mainCanvas.width = prev.width;
      mainCanvas.height = prev.height;
      overlayCanvas.width = prev.width;
      overlayCanvas.height = prev.height;
      mainCtx.putImageData(prev.data, 0, 0);
      updateDimensionsLabel();
      if (fitMode) fitToWidth(); else applyZoom(zoom);
    }
    redoStack.push(redoEntry);
    annotations = cloneAnnotations(prev.annotations || []);
    stepCounter = prev.stepCounter || 1;
    selectedId = null;
    updateShapeBar();
    renderOverlay();
    showToast('Undo');
  }

  function doRedo() {
    if (redoStack.length === 0) return;
    const next = redoStack.pop();
    const undoEntry = {
      annotations: cloneAnnotations(annotations),
      stepCounter
    };
    if (next.data) {
      undoEntry.width = mainCanvas.width;
      undoEntry.height = mainCanvas.height;
      undoEntry.data = mainCtx.getImageData(0, 0, mainCanvas.width, mainCanvas.height);
      mainCanvas.width = next.width;
      mainCanvas.height = next.height;
      overlayCanvas.width = next.width;
      overlayCanvas.height = next.height;
      mainCtx.putImageData(next.data, 0, 0);
      updateDimensionsLabel();
      if (fitMode) fitToWidth(); else applyZoom(zoom);
    }
    undoStack.push(undoEntry);
    annotations = cloneAnnotations(next.annotations || []);
    stepCounter = next.stepCounter || 1;
    selectedId = null;
    updateShapeBar();
    renderOverlay();
    showToast('Redo');
  }

  function setCanvasImage(canvasSource) {
    mainCanvas.width = canvasSource.width;
    mainCanvas.height = canvasSource.height;
    overlayCanvas.width = canvasSource.width;
    overlayCanvas.height = canvasSource.height;
    mainCtx.clearRect(0, 0, mainCanvas.width, mainCanvas.height);
    mainCtx.drawImage(canvasSource, 0, 0);
    annotations = [];
    selectedId = null;
    stepCounter = 1;
    updateShapeBar();
    undoStack = [];
    redoStack = [];
    updateDimensionsLabel();
    renderOverlay();

    $('stitchLoader').style.display = 'none';
    $('emptyState').style.display = 'none';
    $('canvasStage').style.display = 'block';
    applyFramePreviewCSS();
    fitToWidth();
    gsap.fromTo($('canvasStage'), { opacity: 0, scale: 0.985 }, { opacity: 1, scale: 1, duration: 0.32, ease: 'power3.out' });
  }

  // =========================
  // Browser Mockup Frame (Live Preview + Export)
  // =========================
  function applyFramePreviewCSS() {
    const stage = $('canvasStage');
    const vp = $('canvasViewport');
    if (!frameCfg.enabled) {
      stage.style.borderRadius = '8px';
      stage.style.boxShadow = '0 20px 60px rgba(0,0,0,0.5)';
      vp.style.background = 'var(--canvas-bg)';
      return;
    }
    const stops = FRAME_GRADIENTS[frameCfg.grad];
    vp.style.background = stops
      ? `linear-gradient(135deg, ${stops.join(', ')})`
      : 'repeating-conic-gradient(#1e293b 0% 25%, #0f172a 0% 50%) 50% / 20px 20px';
    stage.style.borderRadius = `${frameCfg.radius}px`;
    stage.style.boxShadow = frameCfg.shadow ? '0 28px 80px rgba(0,0,0,0.52)' : 'none';
  }

  function roundRectPath(ctx, x, y, w, h, r) {
    const rr = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + rr, y);
    ctx.arcTo(x + w, y, x + w, y + h, rr);
    ctx.arcTo(x + w, y + h, x, y + h, rr);
    ctx.arcTo(x, y + h, x, y, rr);
    ctx.arcTo(x, y, x + w, y, rr);
    ctx.closePath();
  }

  function buildCompositeCanvas() {
    // First flatten screenshot + all vector annotations
    const inner = document.createElement('canvas');
    inner.width = mainCanvas.width;
    inner.height = mainCanvas.height;
    const ictx = inner.getContext('2d');
    ictx.drawImage(mainCanvas, 0, 0);
    for (const obj of annotations) {
      drawAnnotation(ictx, obj);
    }

    // Optional Watermark / Brand Stamp (applied cleanly on exports)
    if (settings && settings.watermarkEnabled && settings.watermarkText && settings.watermarkText.trim()) {
      const wm = settings.watermarkText.trim();
      const fontSize = Math.max(14, Math.round(inner.width * 0.016));
      ictx.save();
      ictx.globalAlpha = Number(settings.watermarkOpacity ?? 0.45);
      ictx.font = `700 ${fontSize}px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`;
      const tw = ictx.measureText(wm).width;
      const padX = Math.round(fontSize * 0.85);
      const padY = Math.round(fontSize * 0.45);
      const bw = tw + padX * 2;
      const bh = fontSize + padY * 2;
      const margin = Math.max(18, Math.round(inner.width * 0.02));
      const pos = settings.watermarkPos || 'bottom-right';
      const x = pos.includes('left') ? margin : inner.width - bw - margin;
      const y = pos.includes('top') ? margin : inner.height - bh - margin;

      ictx.fillStyle = 'rgba(15, 17, 21, 0.72)';
      roundRectPath(ictx, x, y, bw, bh, Math.round(bh * 0.4));
      ictx.fill();
      ictx.fillStyle = '#ffffff';
      ictx.textAlign = 'center';
      ictx.textBaseline = 'middle';
      ictx.fillText(wm, x + bw / 2, y + bh / 2 + 1);
      ictx.restore();
    }

    // Optional Warm Reading / Eye-Comfort Tint (default OFF)
    if (frameCfg.readingTint) {
      ictx.save();
      ictx.fillStyle = 'rgba(245, 208, 138, 0.14)';
      ictx.fillRect(0, 0, inner.width, inner.height);
      ictx.restore();
    }

    if (!frameCfg.enabled) {
      if (exportScale > 1 && exportScale <= 3) {
        const sc = document.createElement('canvas');
        sc.width = Math.round(inner.width * exportScale);
        sc.height = Math.round(inner.height * exportScale);
        const sctx = sc.getContext('2d');
        sctx.imageSmoothingEnabled = true;
        sctx.imageSmoothingQuality = 'high';
        sctx.drawImage(inner, 0, 0, sc.width, sc.height);
        return sc;
      }
      return inner;
    }

    const pad = frameCfg.padding;
    const rad = frameCfg.radius;
    const headerH = frameCfg.header ? Math.max(36, Math.round(inner.width * 0.028)) : 0;
    const hasHeadline = Boolean(frameCfg.headline && frameCfg.headline.trim());
    const hasFooter = Boolean(frameCfg.footer && frameCfg.footer.trim());
    const headlineSpace = hasHeadline ? Math.max(54, Math.round(inner.width * 0.055)) : 0;
    const footerSpace = hasFooter ? Math.max(40, Math.round(inner.width * 0.036)) : 0;

    let outW = inner.width + pad * 2;
    let outH = inner.height + headerH + headlineSpace + footerSpace + pad * 2;
    if (frameCfg.aspect && frameCfg.aspect !== 'auto') {
      const ratios = { '16:9': 16 / 9, '1:1': 1, '4:5': 4 / 5, '9:16': 9 / 16 };
      const targetRatio = ratios[frameCfg.aspect];
      if (targetRatio) {
        if (outW / outH > targetRatio) outH = Math.round(outW / targetRatio);
        else outW = Math.round(outH * targetRatio);
      }
    }
    const out = document.createElement('canvas');
    out.width = outW;
    out.height = outH;
    const ctx = out.getContext('2d');

    if (frameCfg.bgImg) {
      // Cover-fit custom wallpaper image
      const img = frameCfg.bgImg;
      const scale = Math.max(outW / img.width, outH / img.height);
      const dw = img.width * scale;
      const dh = img.height * scale;
      ctx.drawImage(img, (outW - dw) / 2, (outH - dh) / 2, dw, dh);
    } else {
      const stops = FRAME_GRADIENTS[frameCfg.grad];
      if (stops) {
        const grad = ctx.createLinearGradient(0, 0, out.width, out.height);
        stops.forEach((c, i) => grad.addColorStop(stops.length === 1 ? 0 : i / (stops.length - 1), c));
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, out.width, out.height);
      }
    }

    const ww = inner.width;
    const wh = inner.height + headerH;
    const wx = Math.round((outW - ww) / 2);
    const wy = Math.round((outH - (wh + headlineSpace + footerSpace)) / 2) + headlineSpace;

    if (hasHeadline) {
      const fs = Math.max(24, Math.round(inner.width * 0.032));
      ctx.save();
      ctx.font = `800 ${fs}px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`;
      ctx.fillStyle = frameCfg.grad === 'light' && !frameCfg.bgImg ? '#09090b' : '#ffffff';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(frameCfg.headline.trim(), outW / 2, wy - headlineSpace * 0.52);
      ctx.restore();
    }

    if (hasFooter) {
      const fs = Math.max(16, Math.round(inner.width * 0.018));
      ctx.save();
      ctx.font = `700 ${fs}px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`;
      ctx.fillStyle = frameCfg.grad === 'light' && !frameCfg.bgImg ? 'rgba(9,9,11,0.72)' : 'rgba(255,255,255,0.85)';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(frameCfg.footer.trim(), outW / 2, wy + wh + footerSpace * 0.55);
      ctx.restore();
    }

    // Shadow behind browser window
    if (frameCfg.shadow) {
      ctx.save();
      ctx.shadowColor = 'rgba(0, 0, 0, 0.42)';
      ctx.shadowBlur = Math.max(24, pad * 0.9);
      ctx.shadowOffsetY = Math.max(10, pad * 0.35);
      ctx.fillStyle = '#0f172a';
      roundRectPath(ctx, wx, wy, ww, wh, rad);
      ctx.fill();
      ctx.restore();
    }

    // Clip rounded browser window
    ctx.save();
    roundRectPath(ctx, wx, wy, ww, wh, rad);
    ctx.clip();

    if (frameCfg.header) {
      ctx.fillStyle = '#1e2436';
      ctx.fillRect(wx, wy, ww, headerH);
      const dotR = Math.max(5, Math.round(headerH * 0.16));
      const dy = wy + headerH / 2;
      const colors = ['#ef4444', '#f59e0b', '#10b981'];
      colors.forEach((c, i) => {
        ctx.fillStyle = c;
        ctx.beginPath();
        ctx.arc(wx + dotR * 2.6 + i * dotR * 3.1, dy, dotR, 0, Math.PI * 2);
        ctx.fill();
      });
      // Subtle centered title
      ctx.fillStyle = 'rgba(226, 232, 240, 0.72)';
      ctx.font = `600 ${Math.max(11, Math.round(headerH * 0.34))}px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(currentTitle.slice(0, 48), wx + ww / 2, dy);
    }

    ctx.drawImage(inner, wx, wy + headerH);
    ctx.restore();

    // Phase 4 (v1.9.0): Vector Device Mockup Bezels (MacBook / Desktop / Tablet / Mobile)
    const dev = frameCfg.device || 'browser';
    if (dev !== 'browser') {
      ctx.save();
      if (dev === 'macbook') {
        const bz = Math.max(10, Math.round(ww * 0.012));
        ctx.strokeStyle = '#18181b';
        ctx.lineWidth = bz;
        roundRectPath(ctx, wx - bz / 2, wy - bz / 2, ww + bz, wh + bz, rad + 4);
        ctx.stroke();
        // Laptop base deck
        const baseW = ww + bz * 10;
        const baseH = Math.max(14, Math.round(ww * 0.022));
        const baseX = wx + ww / 2 - baseW / 2;
        const baseY = wy + wh + bz / 2;
        ctx.fillStyle = '#d4d4d8';
        roundRectPath(ctx, baseX, baseY, baseW, baseH, Math.round(baseH / 2));
        ctx.fill();
        ctx.fillStyle = '#71717a';
        roundRectPath(ctx, wx + ww / 2 - Math.round(ww * 0.08), baseY + 2, Math.round(ww * 0.16), Math.max(4, Math.round(baseH * 0.3)), 3);
        ctx.fill();
      } else if (dev === 'desktop') {
        const bz = Math.max(14, Math.round(ww * 0.018));
        ctx.strokeStyle = '#18181b';
        ctx.lineWidth = bz;
        roundRectPath(ctx, wx - bz / 2, wy - bz / 2, ww + bz, wh + bz, rad + 4);
        ctx.stroke();
        // Monitor stand neck + foot
        const neckW = Math.round(ww * 0.14);
        const neckH = Math.round(ww * 0.065);
        ctx.fillStyle = '#a1a1aa';
        ctx.fillRect(wx + ww / 2 - neckW / 2, wy + wh + bz / 2, neckW, neckH);
        const footW = Math.round(ww * 0.28);
        const footH = Math.max(8, Math.round(ww * 0.014));
        ctx.fillStyle = '#d4d4d8';
        roundRectPath(ctx, wx + ww / 2 - footW / 2, wy + wh + bz / 2 + neckH - 2, footW, footH, 5);
        ctx.fill();
      } else if (dev === 'tablet') {
        const bz = Math.max(18, Math.round(ww * 0.026));
        ctx.strokeStyle = '#18181b';
        ctx.lineWidth = bz;
        roundRectPath(ctx, wx - bz / 2, wy - bz / 2, ww + bz, wh + bz, Math.max(22, rad + 12));
        ctx.stroke();
        ctx.fillStyle = '#3f3f46';
        ctx.beginPath();
        ctx.arc(wx + ww / 2, wy - bz / 2, Math.max(3, Math.round(bz * 0.18)), 0, Math.PI * 2);
        ctx.fill();
      } else if (dev === 'mobile') {
        const bz = Math.max(16, Math.round(ww * 0.032));
        ctx.strokeStyle = '#09090b';
        ctx.lineWidth = bz;
        roundRectPath(ctx, wx - bz / 2, wy - bz / 2, ww + bz, wh + bz, Math.max(28, rad + 18));
        ctx.stroke();
        // Dynamic Island notch
        const nw = Math.max(54, Math.round(ww * 0.24));
        const nh = Math.max(14, Math.round(bz * 0.72));
        ctx.fillStyle = '#09090b';
        roundRectPath(ctx, wx + ww / 2 - nw / 2, wy + 6, nw, nh, Math.round(nh / 2));
        ctx.fill();
      }
      ctx.restore();
    }

    if (exportScale > 1 && exportScale <= 3) {
      const sc = document.createElement('canvas');
      sc.width = Math.round(out.width * exportScale);
      sc.height = Math.round(out.height * exportScale);
      const sctx = sc.getContext('2d');
      sctx.imageSmoothingEnabled = true;
      sctx.imageSmoothingQuality = 'high';
      sctx.drawImage(out, 0, 0, sc.width, sc.height);
      return sc;
    }
    return out;
  }

  // =========================
  // Vector Annotation Rendering, Hit-Testing, Resize & Rotate
  // =========================
  function getObjBounds(obj) {
    if (obj.type === 'rect' || obj.type === 'ellipse' || obj.type === 'arrow' || obj.type === 'redact' || obj.type === 'spotlight' || obj.type === 'measure' || obj.type === 'image') {
      return { cx: obj.x, cy: obj.y, hw: Math.max(12, Math.abs(obj.w) / 2), hh: Math.max(12, Math.abs(obj.h) / 2) };
    }
    if (obj.type === 'step' || obj.type === 'sticker' || obj.type === 'magnifier') {
      const r = obj.radius || 20;
      return { cx: obj.x, cy: obj.y, hw: r, hh: r };
    }
    if (obj.type === 'pen' || obj.type === 'highlight') {
      let maxDx = 12;
      let maxDy = 12;
      for (const p of obj.points || []) {
        maxDx = Math.max(maxDx, Math.abs(p.x));
        maxDy = Math.max(maxDy, Math.abs(p.y));
      }
      const pad = obj.type === 'highlight' ? obj.width * 2.4 : obj.width;
      return { cx: obj.x, cy: obj.y, hw: maxDx + pad, hh: maxDy + pad };
    }
    if (obj.type === 'text') {
      return { cx: obj.x, cy: obj.y, hw: Math.max(24, (obj.w || 100) / 2), hh: Math.max(16, (obj.h || 32) / 2) };
    }
    return { cx: obj.x, cy: obj.y, hw: 20, hh: 20 };
  }

  function drawArrowHead(ctx, x, y, angle, lineWidth) {
    const headLen = Math.max(14, lineWidth * 3.8);
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x - headLen * Math.cos(angle - Math.PI / 6), y - headLen * Math.sin(angle - Math.PI / 6));
    ctx.lineTo(x - headLen * Math.cos(angle + Math.PI / 6), y - headLen * Math.sin(angle + Math.PI / 6));
    ctx.closePath();
    ctx.fill();
  }

  function drawArrowLocal(ctx, w, h, color, lineWidth, style = 'straight') {
    const x1 = -w / 2;
    const y1 = -h / 2;
    const x2 = w / 2;
    const y2 = h / 2;
    const angle = Math.atan2(y2 - y1, x2 - x1);
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineWidth = lineWidth;
    ctx.lineCap = 'round';
    if (style === 'dashed') ctx.setLineDash([lineWidth * 2.5, lineWidth * 1.8]);
    ctx.beginPath();
    if (style === 'curved') {
      const len = Math.hypot(w, h);
      const nx = -h / (len || 1);
      const ny = w / (len || 1);
      const cx = nx * Math.min(90, len * 0.25);
      const cy = ny * Math.min(90, len * 0.25);
      ctx.moveTo(x1, y1);
      ctx.quadraticCurveTo(cx, cy, x2, y2);
      ctx.stroke();
      ctx.setLineDash([]);
      drawArrowHead(ctx, x2, y2, Math.atan2(y2 - cy, x2 - cx), lineWidth);
      return;
    }
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
    ctx.setLineDash([]);
    drawArrowHead(ctx, x2, y2, angle, lineWidth);
    if (style === 'double') {
      drawArrowHead(ctx, x1, y1, angle + Math.PI, lineWidth);
    }
  }

  // Word-wrap helper so long text ALWAYS wraps cleanly inside its box width (no single giant line!)
  function wrapTextLines(ctx, text, maxWidth) {
    const safeMax = Math.max(40, maxWidth);
    const out = [];
    const paragraphs = String(text || '').split('\n');
    for (const para of paragraphs) {
      if (!para) {
        out.push('');
        continue;
      }
      const words = para.split(/\s+/);
      let line = '';
      for (const word of words) {
        const test = line ? `${line} ${word}` : word;
        if (ctx.measureText(test).width <= safeMax || !line) {
          line = test;
        } else {
          out.push(line);
          line = word;
        }
      }
      if (line) out.push(line);
    }
    return out.length > 0 ? out : [''];
  }

  function drawAnnotation(ctx, obj) {
    ctx.save();
    ctx.globalAlpha = obj.opacity ?? 1;
    ctx.translate(obj.x, obj.y);
    ctx.rotate(obj.rotation || 0);

    if (obj.type === 'rect') {
      const rx = -obj.w / 2;
      const ry = -obj.h / 2;
      const cr = obj.radius || 0;
      if (cr > 0) {
        roundRectPath(ctx, rx, ry, obj.w, obj.h, cr);
        if (obj.fill) { ctx.fillStyle = obj.color; ctx.fill(); }
        else { ctx.strokeStyle = obj.color; ctx.lineWidth = obj.width; ctx.stroke(); }
      } else if (obj.fill) {
        ctx.fillStyle = obj.color;
        ctx.fillRect(rx, ry, obj.w, obj.h);
      } else {
        ctx.strokeStyle = obj.color;
        ctx.lineWidth = obj.width;
        ctx.strokeRect(rx, ry, obj.w, obj.h);
      }
    } else if (obj.type === 'ellipse') {
      ctx.beginPath();
      ctx.ellipse(0, 0, Math.abs(obj.w / 2), Math.abs(obj.h / 2), 0, 0, Math.PI * 2);
      if (obj.fill) {
        ctx.fillStyle = obj.color;
        ctx.fill();
      } else {
        ctx.strokeStyle = obj.color;
        ctx.lineWidth = obj.width;
        ctx.stroke();
      }
    } else if (obj.type === 'arrow') {
      drawArrowLocal(ctx, obj.w, obj.h, obj.color, obj.width, obj.arrowStyle || 'straight');
    } else if (obj.type === 'redact') {
      // Non-destructive mosaic pixelate overlay — user can click & Delete/Unblur anytime!
      const hw = Math.abs(obj.w) / 2;
      const hh = Math.abs(obj.h) / 2;
      const sx = Math.max(0, Math.round(obj.x - hw));
      const sy = Math.max(0, Math.round(obj.y - hh));
      const sw = Math.min(mainCanvas.width - sx, Math.round(hw * 2));
      const sh = Math.min(mainCanvas.height - sy, Math.round(hh * 2));
      if (sw > 4 && sh > 4) {
        const block = Math.max(7, Math.round(Math.min(sw, sh) * 0.24));
        const tmp = document.createElement('canvas');
        tmp.width = Math.max(1, Math.round(sw / block));
        tmp.height = Math.max(1, Math.round(sh / block));
        tmp.getContext('2d').drawImage(mainCanvas, sx, sy, sw, sh, 0, 0, tmp.width, tmp.height);
        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(tmp, 0, 0, tmp.width, tmp.height, -hw, -hh, hw * 2, hh * 2);
        ctx.imageSmoothingEnabled = true;
      } else {
        ctx.fillStyle = '#27272a';
        ctx.fillRect(-hw, -hh, hw * 2, hh * 2);
      }
      ctx.strokeStyle = 'rgba(94, 106, 210, 0.35)';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(-hw, -hh, hw * 2, hh * 2);
    } else if (obj.type === 'spotlight') {
      // Dim everything EXCEPT this bright focus rectangle!
      ctx.restore();
      ctx.save();
      ctx.fillStyle = `rgba(9, 10, 14, ${(obj.opacity ?? 0.62).toFixed(2)})`;
      ctx.beginPath();
      ctx.rect(0, 0, ctx.canvas.width, ctx.canvas.height);
      const hw = Math.abs(obj.w) / 2;
      const hh = Math.abs(obj.h) / 2;
      ctx.rect(obj.x - hw, obj.y - hh, hw * 2, hh * 2);
      ctx.fill('evenodd');
      ctx.strokeStyle = obj.color || '#5e6ad2';
      ctx.lineWidth = Math.max(2, obj.width || 3);
      ctx.strokeRect(obj.x - hw, obj.y - hh, hw * 2, hh * 2);
      ctx.restore();
      return;
    } else if (obj.type === 'sticker') {
      const r = obj.radius || 32;
      ctx.font = `${Math.round(r * 1.55)}px "Segoe UI Emoji", "Apple Color Emoji", sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(obj.emoji || '✅', 0, r * 0.06);
    } else if (obj.type === 'magnifier') {
      // Live 2x zoomed circular lens sampling from mainCanvas!
      const r = obj.radius || 72;
      const srcR = r / 2;
      ctx.save();
      ctx.shadowColor = 'rgba(0,0,0,0.34)';
      ctx.shadowBlur = Math.max(10, r * 0.22);
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.fillStyle = '#ffffff';
      ctx.fill();
      ctx.restore();

      ctx.save();
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.clip();
      ctx.drawImage(
        mainCanvas,
        obj.x - srcR, obj.y - srcR, srcR * 2, srcR * 2,
        -r, -r, r * 2, r * 2
      );
      ctx.restore();

      ctx.strokeStyle = obj.color || '#5e6ad2';
      ctx.lineWidth = Math.max(3, r * 0.06);
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.stroke();
    } else if (obj.type === 'measure') {
      const x1 = -obj.w / 2;
      const y1 = -obj.h / 2;
      const x2 = obj.w / 2;
      const y2 = obj.h / 2;
      const dist = Math.round(Math.hypot(obj.w, obj.h));
      const ang = Math.atan2(y2 - y1, x2 - x1);
      const tick = 9;
      ctx.strokeStyle = obj.color || '#ec4899';
      ctx.lineWidth = Math.max(2, obj.width || 2.5);
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      // End ticks perpendicular to line
      const px = -Math.sin(ang) * tick;
      const py = Math.cos(ang) * tick;
      ctx.moveTo(x1 - px, y1 - py);
      ctx.lineTo(x1 + px, y1 + py);
      ctx.moveTo(x2 - px, y2 - py);
      ctx.lineTo(x2 + px, y2 + py);
      ctx.stroke();
      // Center distance pill
      const label = `${dist} px`;
      ctx.font = '700 13px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
      const tw = ctx.measureText(label).width;
      const bw = tw + 14;
      const bh = 22;
      ctx.fillStyle = obj.color || '#ec4899';
      roundRectPath(ctx, -bw / 2, -bh / 2, bw, bh, 999);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, 0, 0.5);
    } else if (obj.type === 'image' && obj.imgEl) {
      ctx.drawImage(obj.imgEl, -obj.w / 2, -obj.h / 2, obj.w, obj.h);
    } else if (obj.type === 'step') {
      const r = obj.radius || 22;
      ctx.save();
      ctx.shadowColor = 'rgba(0,0,0,0.35)';
      ctx.shadowBlur = Math.max(6, r * 0.45);
      ctx.shadowOffsetY = Math.max(2, r * 0.14);
      ctx.fillStyle = obj.color || '#4f46e5';
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = Math.max(2.5, r * 0.12);
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
      ctx.fillStyle = '#ffffff';
      ctx.font = `800 ${Math.round(r * 1.05)}px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(obj.num || 1), 0, r * 0.04);
    } else if (obj.type === 'pen' || obj.type === 'highlight') {
      const pts = obj.points || [];
      if (pts.length > 0) {
        ctx.strokeStyle = obj.color;
        ctx.lineWidth = obj.type === 'highlight' ? obj.width * 4.5 : obj.width;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        if (obj.type === 'highlight') ctx.globalAlpha = (obj.opacity ?? 1) * 0.36;
        ctx.beginPath();
        ctx.moveTo(pts[0].x, pts[0].y);
        if (pts.length === 1) ctx.lineTo(pts[0].x + 0.2, pts[0].y + 0.2);
        else {
          for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
        }
        ctx.stroke();
      }
    } else if (obj.type === 'text') {
      const fontSize = obj.fontSize || 28;
      const style = `${obj.italic ? 'italic ' : ''}${obj.bold !== false ? '700 ' : '400 '}`;
      const family = obj.fontFamily || "-apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif";
      ctx.font = `${style}${fontSize}px ${family}`;
      const lineH = fontSize * 1.28;
      const padX = Math.round(fontSize * 0.65);
      const padY = Math.round(fontSize * 0.45);
      const boxW = Math.max(80, obj.w || 220);
      const lines = wrapTextLines(ctx, obj.text || '', boxW - padX * 2);
      const contentH = lines.length * lineH + padY * 2;
      const boxH = Math.max(contentH, obj.h || contentH);

      if (obj.bgEnabled && obj.bgColor) {
        ctx.fillStyle = obj.bgColor;
        roundRectPath(ctx, -boxW / 2, -boxH / 2, boxW, boxH, Math.min(14, boxH * 0.2));
        ctx.fill();
      }

      ctx.fillStyle = obj.color;
      const align = obj.align || 'center';
      ctx.textAlign = align;
      ctx.textBaseline = 'middle';
      const startY = -((lines.length - 1) * lineH) / 2;
      const textX = align === 'left' ? -boxW / 2 + padX : align === 'right' ? boxW / 2 - padX : 0;
      lines.forEach((line, idx) => {
        ctx.fillText(line, textX, startY + idx * lineH);
      });
    }
    ctx.restore();
  }

  function getHandlePositions(obj) {
    const b = getObjBounds(obj);
    const inv = 1 / Math.max(zoom, 0.25);
    const pad = 10 * inv;
    const stem = 28 * inv;
    const cos = Math.cos(obj.rotation || 0);
    const sin = Math.sin(obj.rotation || 0);
    const toWorld = (lx, ly) => ({
      x: obj.x + lx * cos - ly * sin,
      y: obj.y + lx * sin + ly * cos
    });

    const rot = toWorld(0, -(b.hh + pad + stem));
    const corners = [
      { id: 'tl', ...toWorld(-(b.hw + pad), -(b.hh + pad)) },
      { id: 'tr', ...toWorld(b.hw + pad, -(b.hh + pad)) },
      { id: 'bl', ...toWorld(-(b.hw + pad), b.hh + pad) },
      { id: 'br', ...toWorld(b.hw + pad, b.hh + pad) }
    ];
    return {
      rot: { ...rot, radius: 22 * inv },
      corners,
      cornerRadius: 14 * inv
    };
  }

  function drawSelectionChrome(ctx, obj) {
    const b = getObjBounds(obj);
    const inv = 1 / Math.max(zoom, 0.25);
    const pad = 10 * inv;
    const stem = 28 * inv;
    ctx.save();
    ctx.translate(obj.x, obj.y);
    ctx.rotate(obj.rotation || 0);
    ctx.strokeStyle = '#6366f1';
    ctx.lineWidth = Math.max(1.5, 2 * inv);
    ctx.setLineDash([6 * inv, 4 * inv]);
    ctx.strokeRect(-(b.hw + pad), -(b.hh + pad), (b.hw + pad) * 2, (b.hh + pad) * 2);
    ctx.setLineDash([]);

    // Rotate stem + crisp circular rotation icon badge
    const handleY = -(b.hh + pad + stem);
    const hr = 11.5 * inv;
    ctx.beginPath();
    ctx.moveTo(0, -(b.hh + pad));
    ctx.lineTo(0, handleY + hr);
    ctx.stroke();

    ctx.save();
    ctx.shadowColor = 'rgba(0, 0, 0, 0.28)';
    ctx.shadowBlur = 8 * inv;
    ctx.shadowOffsetY = 2 * inv;
    ctx.fillStyle = '#4f46e5';
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = Math.max(1.8, 2 * inv);
    ctx.beginPath();
    ctx.arc(0, handleY, hr, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    // Circular rotate arrow icon inside badge
    const ar = 5.4 * inv;
    ctx.strokeStyle = '#ffffff';
    ctx.fillStyle = '#ffffff';
    ctx.lineWidth = Math.max(1.4, 1.8 * inv);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(0, handleY, ar, -Math.PI * 0.72, Math.PI * 0.68, false);
    ctx.stroke();
    const endAng = Math.PI * 0.68;
    const ax = Math.cos(endAng) * ar;
    const ay = handleY + Math.sin(endAng) * ar;
    const tang = endAng + Math.PI / 2;
    const head = 3.6 * inv;
    ctx.beginPath();
    ctx.moveTo(ax, ay);
    ctx.lineTo(ax - head * Math.cos(tang - 0.65), ay - head * Math.sin(tang - 0.65));
    ctx.lineTo(ax - head * Math.cos(tang + 0.65), ay - head * Math.sin(tang + 0.65));
    ctx.closePath();
    ctx.fill();

    // Draggable white/indigo corner resize squares
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = '#4f46e5';
    ctx.lineWidth = Math.max(1.6, 2 * inv);
    const cr = 5.5 * inv;
    const corners = [
      [-(b.hw + pad), -(b.hh + pad)],
      [b.hw + pad, -(b.hh + pad)],
      [-(b.hw + pad), b.hh + pad],
      [b.hw + pad, b.hh + pad]
    ];
    for (const [cx, cy] of corners) {
      ctx.beginPath();
      ctx.rect(cx - cr, cy - cr, cr * 2, cr * 2);
      ctx.fill();
      ctx.stroke();
    }
    ctx.restore();
  }

  function renderOverlay() {
    overlayCtx.clearRect(0, 0, overlayCanvas.width, overlayCanvas.height);

    for (const obj of annotations) {
      drawAnnotation(overlayCtx, obj);
    }

    if (previewObj) {
      if (previewObj.type === 'blurPreview') {
        overlayCtx.fillStyle = 'rgba(99, 102, 241, 0.22)';
        overlayCtx.strokeStyle = '#818cf8';
        overlayCtx.lineWidth = Math.max(2, 2 / Math.max(zoom, 0.25));
        overlayCtx.fillRect(previewObj.x, previewObj.y, previewObj.w, previewObj.h);
        overlayCtx.strokeRect(previewObj.x, previewObj.y, previewObj.w, previewObj.h);
      } else {
        drawAnnotation(overlayCtx, previewObj);
      }
    }

    if (cropRect) {
      const x = Math.min(cropRect.x, cropRect.x + cropRect.w);
      const y = Math.min(cropRect.y, cropRect.y + cropRect.h);
      const w = Math.abs(cropRect.w);
      const h = Math.abs(cropRect.h);
      overlayCtx.fillStyle = 'rgba(0, 0, 0, 0.5)';
      overlayCtx.fillRect(0, 0, overlayCanvas.width, overlayCanvas.height);
      overlayCtx.clearRect(x, y, w, h);
      overlayCtx.strokeStyle = '#818cf8';
      overlayCtx.lineWidth = Math.max(2, 2 / zoom);
      overlayCtx.strokeRect(x, y, w, h);
      $('cropDims').textContent = `${Math.round(w)} × ${Math.round(h)} px`;
      return;
    }

    if (selectedId) {
      const sel = annotations.find((a) => a.id === selectedId);
      if (sel) drawSelectionChrome(overlayCtx, sel);
    }

    // Smart Alignment Snap Guide lines (Figma-style center guides)
    if (snapGuide.x !== null || snapGuide.y !== null) {
      const inv = 1 / Math.max(zoom, 0.25);
      overlayCtx.save();
      overlayCtx.strokeStyle = '#ec4899';
      overlayCtx.lineWidth = Math.max(1.2, 1.5 * inv);
      overlayCtx.setLineDash([5 * inv, 4 * inv]);
      if (snapGuide.x !== null) {
        overlayCtx.beginPath();
        overlayCtx.moveTo(snapGuide.x, 0);
        overlayCtx.lineTo(snapGuide.x, overlayCanvas.height);
        overlayCtx.stroke();
      }
      if (snapGuide.y !== null) {
        overlayCtx.beginPath();
        overlayCtx.moveTo(0, snapGuide.y);
        overlayCtx.lineTo(overlayCanvas.width, snapGuide.y);
        overlayCtx.stroke();
      }
      overlayCtx.restore();
    }
  }

  function hitTestObject(pt) {
    const inv = 1 / Math.max(zoom, 0.25);
    for (let i = annotations.length - 1; i >= 0; i--) {
      const obj = annotations[i];
      const b = getObjBounds(obj);
      const pad = 14 * inv;
      const dx = pt.x - obj.x;
      const dy = pt.y - obj.y;
      const ang = -(obj.rotation || 0);
      const lx = dx * Math.cos(ang) - dy * Math.sin(ang);
      const ly = dx * Math.sin(ang) + dy * Math.cos(ang);
      if (Math.abs(lx) <= b.hw + pad && Math.abs(ly) <= b.hh + pad) return obj;
    }
    return null;
  }

  function getSelectedObject() {
    return selectedId ? annotations.find((a) => a.id === selectedId) || null : null;
  }

  function updateShapeBar() {
    const bar = $('shapeBar');
    const obj = getSelectedObject();
    if (!obj) {
      bar.style.display = 'none';
      return;
    }
    const deg = Math.round(((obj.rotation || 0) * 180) / Math.PI);
    const normDeg = ((deg % 360) + 360) % 360;
    const idx = annotations.findIndex((a) => a.id === obj.id);
    $('shapeLayer').textContent = `L${idx + 1}/${annotations.length}`;
    $('shapeDeg').textContent = `${normDeg}°`;

    const opPct = Math.round((obj.opacity ?? 1) * 100);
    $('shapeOpacity').value = opPct;
    $('shapeOpacityVal').textContent = `${opPct}%`;

    const isFillable = obj.type === 'rect' || obj.type === 'ellipse';
    $('toggleFillBtn').style.display = isFillable ? 'inline-block' : 'none';
    if (isFillable) $('toggleFillBtn').textContent = obj.fill ? 'Solid Fill' : 'Outline';

    $('arrowStyleSelect').style.display = obj.type === 'arrow' ? 'inline-block' : 'none';
    if (obj.type === 'arrow') $('arrowStyleSelect').value = obj.arrowStyle || 'straight';

    $('deleteShapeBtn').textContent = obj.type === 'redact' ? 'Unblur' : 'Delete';

    $('editTextBtn').style.display = obj.type === 'text' ? 'inline-block' : 'none';
    $('textAlignGroup').style.display = obj.type === 'text' ? 'flex' : 'none';
    if (obj.type === 'text') {
      const al = obj.align || 'center';
      document.querySelectorAll('#textAlignGroup .s-btn').forEach((b) => b.classList.toggle('active', b.dataset.align === al));
    }
    $('rectRadiusWrap').style.display = obj.type === 'rect' ? 'flex' : 'none';
    if (obj.type === 'rect') $('shapeRadius').value = obj.radius || 0;

    const wasHidden = bar.style.display === 'none';
    bar.style.display = 'flex';
    if (wasHidden) {
      gsap.fromTo(bar, { y: -12, opacity: 0, scale: 0.96 }, { y: 0, opacity: 1, scale: 1, duration: 0.22, ease: 'back.out(1.8)' });
    }
  }

  function duplicateSelected() {
    const obj = getSelectedObject();
    if (!obj) return;
    pushUndo();
    const copy = cloneAnnotations([obj])[0];
    copy.id = `ann_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    copy.x += Math.round(28 / Math.max(zoom, 0.4));
    copy.y += Math.round(28 / Math.max(zoom, 0.4));
    annotations.push(copy);
    selectedId = copy.id;
    updateShapeBar();
    renderOverlay();
    saveCurrentToHistory();
    showToast('Shape duplicated');
  }

  // =========================
  // Custom On-Canvas Inline Text Box Editor (Zero prompt()!)
  // =========================
  function syncInlineTextareaStyle() {
    const ta = $('inlineTextarea');
    const sizePx = Number($('itSize').value) || 28;
    const screenSize = Math.max(12, Math.min(68, Math.round(sizePx * Math.min(1, zoom))));
    ta.style.fontFamily = $('itFont').value;
    ta.style.fontSize = `${screenSize}px`;
    ta.style.fontWeight = textEditState.bold ? '700' : '400';
    ta.style.fontStyle = textEditState.italic ? 'italic' : 'normal';
    ta.style.color = $('itColor').value;
    ta.style.background = textEditState.bgEnabled ? $('itBgColor').value : 'transparent';
    autoGrowTextarea();
  }

  function autoGrowTextarea() {
    const ta = $('inlineTextarea');
    ta.style.height = 'auto';
    ta.style.height = `${Math.max(44, ta.scrollHeight)}px`;
  }

  function openInlineTextEditor(clientX, clientY, canvasX, canvasY, existingObj = null) {
    const wrap = $('inlineTextWrap');
    const ta = $('inlineTextarea');
    textEditState.active = true;
    textEditState.editingId = existingObj ? existingObj.id : null;
    textEditState.canvasX = existingObj ? existingObj.x : canvasX;
    textEditState.canvasY = existingObj ? existingObj.y : canvasY;
    textEditState.bold = existingObj ? existingObj.bold !== false : true;
    textEditState.italic = existingObj ? Boolean(existingObj.italic) : false;
    textEditState.bgEnabled = existingObj ? Boolean(existingObj.bgEnabled) : true;

    $('itFont').value = existingObj?.fontFamily || "-apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif";
    $('itSize').value = existingObj?.fontSize || Math.max(22, Math.round(getEffectiveStrokeWidth() * 4.5));
    $('itColor').value = existingObj?.color || strokeColor;
    $('itBgColor').value = existingObj?.bgColor || '#0f172a';
    $('itBoldBtn').classList.toggle('active', textEditState.bold);
    $('itItalicBtn').classList.toggle('active', textEditState.italic);
    $('itBgToggleBtn').classList.toggle('active', textEditState.bgEnabled);

    ta.value = existingObj ? existingObj.text : '';
    ta.style.width = existingObj ? `${Math.max(180, Math.round(existingObj.w * zoom))}px` : '220px';
    ta.style.height = existingObj ? `${Math.max(46, Math.round(existingObj.h * zoom))}px` : '56px';
    syncInlineTextareaStyle();

    // Keep box cleanly inside window bounds
    const left = Math.max(76, Math.min(window.innerWidth - 420, clientX - 40));
    const top = Math.max(76, Math.min(window.innerHeight - 190, clientY - 60));
    wrap.style.left = `${left}px`;
    wrap.style.top = `${top}px`;
    wrap.style.display = 'flex';
    gsap.fromTo(wrap, { scale: 0.94, opacity: 0, y: 6 }, { scale: 1, opacity: 1, y: 0, duration: 0.2, ease: 'back.out(1.8)' });
    setTimeout(() => ta.focus(), 20);
  }

  function closeInlineTextEditor() {
    textEditState.active = false;
    textEditState.editingId = null;
    $('inlineTextWrap').style.display = 'none';
  }

  function commitInlineText(silent = false) {
    if (!textEditState.active) return;
    const ta = $('inlineTextarea');
    const txt = ta.value.trim();
    const editingId = textEditState.editingId;
    if (!txt) {
      closeInlineTextEditor();
      return;
    }

    const fontSize = Math.max(12, Number($('itSize').value) || 28);
    const fontFamily = $('itFont').value;
    const color = $('itColor').value;
    const bgColor = $('itBgColor').value;
    const bold = textEditState.bold;
    const italic = textEditState.italic;
    const bgEnabled = textEditState.bgEnabled;

    // Wrap text strictly to the inline textarea's box width so visual layout matches what user typed!
    const style = `${italic ? 'italic ' : ''}${bold ? '700 ' : '400 '}`;
    overlayCtx.save();
    overlayCtx.font = `${style}${fontSize}px ${fontFamily}`;
    const userBoxW = Math.max(140, Math.round(ta.offsetWidth / Math.max(zoom, 0.25)));
    const padX = Math.round(fontSize * 0.65);
    const padY = Math.round(fontSize * 0.45);
    const lines = wrapTextLines(overlayCtx, txt, userBoxW - padX * 2);
    overlayCtx.restore();

    const boxW = userBoxW;
    const boxH = Math.max(Math.round(fontSize * 1.9), Math.round(lines.length * fontSize * 1.28 + padY * 2));

    pushUndo();
    let targetId;
    if (editingId) {
      const ex = annotations.find((a) => a.id === editingId);
      if (ex) {
        Object.assign(ex, { text: txt, fontSize, fontFamily, color, bgColor, bold, italic, bgEnabled, w: boxW, h: boxH });
        targetId = ex.id;
      }
    } else {
      const obj = {
        id: `ann_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        type: 'text',
        x: textEditState.canvasX,
        y: textEditState.canvasY,
        w: boxW,
        h: boxH,
        text: txt,
        fontSize,
        fontFamily,
        color,
        bgColor,
        bold,
        italic,
        bgEnabled,
        opacity: 1,
        width: getEffectiveStrokeWidth(),
        rotation: 0
      };
      annotations.push(obj);
      targetId = obj.id;
    }

    closeInlineTextEditor();
    if (targetId) {
      setTool('select');
      selectedId = targetId;
      updateShapeBar();
      renderOverlay();
      saveCurrentToHistory();
      if (!silent) showToast('Text added — drag to move or rotate');
    }
  }

  function bindInlineTextEvents() {
    $('itFont').addEventListener('change', syncInlineTextareaStyle);
    $('itSize').addEventListener('input', syncInlineTextareaStyle);
    $('itColor').addEventListener('input', syncInlineTextareaStyle);
    $('itBgColor').addEventListener('input', syncInlineTextareaStyle);
    $('itBoldBtn').addEventListener('click', () => {
      textEditState.bold = !textEditState.bold;
      $('itBoldBtn').classList.toggle('active', textEditState.bold);
      syncInlineTextareaStyle();
    });
    $('itItalicBtn').addEventListener('click', () => {
      textEditState.italic = !textEditState.italic;
      $('itItalicBtn').classList.toggle('active', textEditState.italic);
      syncInlineTextareaStyle();
    });
    $('itBgToggleBtn').addEventListener('click', () => {
      textEditState.bgEnabled = !textEditState.bgEnabled;
      $('itBgToggleBtn').classList.toggle('active', textEditState.bgEnabled);
      syncInlineTextareaStyle();
    });
    $('itDoneBtn').addEventListener('click', () => commitInlineText(false));
    $('itCancelBtn').addEventListener('click', closeInlineTextEditor);
    $('inlineTextarea').addEventListener('input', autoGrowTextarea);
    $('inlineTextarea').addEventListener('keydown', (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
        e.preventDefault();
        commitInlineText(false);
      } else if (e.key === 'Escape') {
        e.preventDefault();
        closeInlineTextEditor();
      }
    });
  }

  // =========================
  // History Saving & Stitching
  // =========================
  // Debounced & WebP-compressed History Save (prevents blocking UI on rapid edits & saves ~70% storage)
  let historySaveTimer = null;
  let lastHistoryUrl = '';

  function saveCurrentToHistory(urlIfAllowed = '', immediate = false) {
    if (urlIfAllowed) lastHistoryUrl = urlIfAllowed;
    if (!settings || !settings.saveHistory || !mainCanvas.width) return;
    clearTimeout(historySaveTimer);
    if (immediate) {
      return flushHistorySave();
    }
    historySaveTimer = setTimeout(() => {
      flushHistorySave();
    }, 650);
  }

  async function flushHistorySave() {
    if (!settings || !settings.saveHistory || !mainCanvas.width) return;
    try {
      const id = currentCaptureId || `cap_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      currentCaptureId = id;
      const comp = buildCompositeCanvas();
      // Store compact WebP (much lighter than uncompressed base64 PNG; fallback safe)
      let dataUrl = comp.toDataURL('image/webp', 0.88);
      if (!dataUrl.startsWith('data:image/webp')) {
        dataUrl = comp.toDataURL('image/jpeg', 0.88);
      }

      const thumbCanvas = document.createElement('canvas');
      const tw = 480;
      const th = 300; // Exact 16:10 aspect matching .h-thumb CSS (ZERO squishing!)
      const srcW = comp.width;
      const srcH = Math.min(comp.height, Math.round(srcW * (th / tw)));
      thumbCanvas.width = tw;
      thumbCanvas.height = Math.max(1, Math.round((srcH / srcW) * tw));
      const tctx = thumbCanvas.getContext('2d');
      tctx.fillStyle = '#ffffff';
      tctx.fillRect(0, 0, thumbCanvas.width, thumbCanvas.height);
      tctx.drawImage(comp, 0, 0, srcW, srcH, 0, 0, thumbCanvas.width, thumbCanvas.height);
      const thumbnail = thumbCanvas.toDataURL('image/jpeg', 0.78);

      await SnapStorage.saveCapture({
        id,
        title: currentTitle,
        url: settings.savePageUrl ? lastHistoryUrl : '',
        width: comp.width,
        height: comp.height,
        size: Math.round((dataUrl.length * 3) / 4),
        thumbnail,
        dataUrl,
        createdAt: Date.now()
      });
    } catch (e) {
      console.warn('History save skipped:', e);
    }
  }

  async function stitchSession(session) {
    $('stitchLoader').style.display = 'block';
    $('emptyState').style.display = 'none';
    $('canvasStage').style.display = 'none';

    currentTitle = session.title || 'Untitled Capture';
    $('captureTitleInput').value = currentTitle;

    const firstImg = await loadImage(session.tiles[0].dataUrl);
    activeTextBlocks = Array.isArray(session.textBlocks) ? session.textBlocks : [];
    activeChatText = session.chatText || '';
    if ($('copyChatMdBtn')) $('copyChatMdBtn').style.display = activeChatText ? 'flex' : 'none';

    let redactSX = 1;
    let redactSY = 1;
    let redactOffX = 0;
    let redactOffY = 0;

    if (session.mode === 'element' && session.elementRect) {
      const r = session.elementRect;
      const scaleX = session.viewportWidth ? firstImg.width / session.viewportWidth : (session.dpr || 1);
      const scaleY = session.viewportHeight ? firstImg.height / session.viewportHeight : (session.dpr || 1);
      const sx = Math.max(0, Math.round(r.x * scaleX));
      const sy = Math.max(0, Math.round(r.y * scaleY));
      const sw = Math.min(firstImg.width - sx, Math.round(r.width * scaleX));
      const sh = Math.min(firstImg.height - sy, Math.round(r.height * scaleY));

      const rawH = Math.round((session.totalHeight || r.height) * scaleY);
      const downscale = rawH > MAX_CANVAS_HEIGHT ? MAX_CANVAS_HEIGHT / rawH : 1;
      const outW = Math.max(1, Math.round(sw * downscale));
      const outH = Math.max(1, Math.round(rawH * downscale));

      const c = document.createElement('canvas');
      c.width = outW;
      c.height = outH;
      const ctx = c.getContext('2d');
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, outW, outH);

      for (let i = 0; i < session.tiles.length; i++) {
        const tile = session.tiles[i];
        const img = i === 0 ? firstImg : await loadImage(tile.dataUrl);
        const destY = Math.round(tile.y * scaleY * downscale);
        const destH = Math.round(sh * downscale);
        ctx.drawImage(img, sx, sy, sw, sh, 0, destY, outW, destH);
      }
      redactSX = scaleX * downscale;
      redactSY = scaleY * downscale;
      redactOffX = r.x;
      redactOffY = r.y;
      setCanvasImage(c);
      if (downscale < 1) showToast('Long chat auto-scaled for smooth editing');
    } else if (session.mode === 'region' && session.cropRect) {
      const r = session.cropRect;
      const dpr = r.dpr || firstImg.width / window.screen.availWidth || 1;
      const sx = Math.max(0, Math.round(r.x * dpr));
      const sy = Math.max(0, Math.round(r.y * dpr));
      const sw = Math.min(firstImg.width - sx, Math.round(r.width * dpr));
      const sh = Math.min(firstImg.height - sy, Math.round(r.height * dpr));
      const c = document.createElement('canvas');
      c.width = Math.max(1, sw);
      c.height = Math.max(1, sh);
      c.getContext('2d').drawImage(firstImg, sx, sy, sw, sh, 0, 0, sw, sh);
      redactSX = dpr;
      redactSY = dpr;
      redactOffX = r.x;
      redactOffY = r.y;
      setCanvasImage(c);
    } else if (session.mode === 'visible' || session.tiles.length === 1) {
      redactSX = session.viewportWidth ? firstImg.width / session.viewportWidth : (session.dpr || 1);
      redactSY = session.viewportHeight ? firstImg.height / session.viewportHeight : (session.dpr || 1);
      setCanvasImage(firstImg);
    } else {
      const scaleY = firstImg.height / (session.viewportHeight || firstImg.height);
      const rawW = firstImg.width;
      const baseH = Math.round((session.totalHeight || session.viewportHeight) * scaleY);
      const maxTileBottom = session.tiles.reduce(
        (m, t) => Math.max(m, Math.round(t.y * scaleY) + firstImg.height),
        baseH
      );
      const rawH = Math.max(baseH, maxTileBottom);
      const MAX_CANVAS_AREA = 26000000;
      const hScale = rawH > MAX_CANVAS_HEIGHT ? MAX_CANVAS_HEIGHT / rawH : 1;
      const areaScale = rawW * rawH > MAX_CANVAS_AREA ? Math.sqrt(MAX_CANVAS_AREA / (rawW * rawH)) : 1;
      const downscale = Math.min(1, hScale, areaScale);
      const outW = Math.max(1, Math.round(rawW * downscale));
      const outH = Math.max(1, Math.round(rawH * downscale));

      const c = document.createElement('canvas');
      c.width = outW;
      c.height = outH;
      const ctx = c.getContext('2d');
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, outW, outH);

      for (let i = 0; i < session.tiles.length; i++) {
        const tile = session.tiles[i];
        const img = i === 0 ? firstImg : await loadImage(tile.dataUrl);
        const destY = Math.round(tile.y * scaleY * downscale);
        const drawH = Math.round(img.height * downscale);
        ctx.drawImage(img, 0, 0, img.width, img.height, 0, destY, outW, drawH);
      }
      redactSX = (firstImg.width / (session.viewportWidth || firstImg.width)) * downscale;
      redactSY = scaleY * downscale;
      setCanvasImage(c);
      if (downscale < 1) showToast('Tall page auto-scaled so every section is preserved');
    }

    if (activeTextBlocks.length > 0) {
      activeTextBlocks = activeTextBlocks.map((b) => ({
        x: (b.x - redactOffX) * redactSX,
        y: (b.y - redactOffY) * redactSY,
        w: b.w * redactSX,
        h: b.h * redactSY,
        t: b.t
      }));
    }

    if (settings.autoBlur && Array.isArray(session.redactRects) && session.redactRects.length > 0) {
      let added = 0;
      session.redactRects.forEach((r) => {
        const cx = (r.x - redactOffX + r.w / 2) * redactSX;
        const cy = (r.y - redactOffY + r.h / 2) * redactSY;
        const rw = Math.max(24, r.w * redactSX + 8);
        const rh = Math.max(16, r.h * redactSY + 6);
        if (cx + rw / 2 < 0 || cy + rh / 2 < 0 || cx - rw / 2 > mainCanvas.width || cy - rh / 2 > mainCanvas.height) return;
        annotations.push({
          id: `red_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
          type: 'redact',
          x: cx,
          y: cy,
          w: rw,
          h: rh,
          opacity: 1,
          rotation: 0
        });
        added++;
      });
      if (added > 0) {
        renderOverlay();
        showToast(`Auto-blurred ${added} sensitive item${added === 1 ? '' : 's'} — click any to Unblur`);
      }
    }

    await saveCurrentToHistory(session.url || '', true);
    await SnapStorage.deleteTempSession(session.id).catch(() => {});
  }

  function getCanvasCoords(e) {
    const rect = overlayCanvas.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / rect.width) * overlayCanvas.width,
      y: ((e.clientY - rect.top) / rect.height) * overlayCanvas.height
    };
  }

  function applyPixelate(x, y, w, h) {
    const left = Math.max(0, Math.round(Math.min(x, x + w)));
    const top = Math.max(0, Math.round(Math.min(y, y + h)));
    const rw = Math.min(mainCanvas.width - left, Math.round(Math.abs(w)));
    const rh = Math.min(mainCanvas.height - top, Math.round(Math.abs(h)));
    if (rw < 4 || rh < 4) return;
    const block = Math.max(8, Math.round(strokeWidth * 2.2));
    const tmp = document.createElement('canvas');
    const sw = Math.max(1, Math.round(rw / block));
    const sh = Math.max(1, Math.round(rh / block));
    tmp.width = sw;
    tmp.height = sh;
    tmp.getContext('2d').drawImage(mainCanvas, left, top, rw, rh, 0, 0, sw, sh);
    mainCtx.save();
    mainCtx.imageSmoothingEnabled = false;
    mainCtx.drawImage(tmp, 0, 0, sw, sh, left, top, rw, rh);
    mainCtx.restore();
  }

  // Helper: sequentially renumber all remaining step callouts (1, 2, 3...) when one is deleted
  function renumberSteps() {
    const steps = annotations.filter((a) => a.type === 'step').sort((a, b) => (a.num || 0) - (b.num || 0));
    steps.forEach((s, idx) => {
      s.num = idx + 1;
    });
    stepCounter = steps.length + 1;
  }

  function setTool(tool) {
    if (tool !== 'text') commitInlineText(true);
    if (tool !== 'sticker') {
      const sp = $('stickerPicker');
      if (sp) sp.style.display = 'none';
    }
    activeTool = tool;
    document.querySelectorAll('.tool-btn[data-tool]').forEach((b) => {
      b.classList.toggle('active', b.dataset.tool === tool);
    });
    if (tool !== 'crop') {
      cropRect = null;
      $('cropBar').style.display = 'none';
    }
    if (tool !== 'select') {
      selectedId = null;
      updateShapeBar();
    }
    overlayCanvas.style.cursor =
      tool === 'pan' ? 'grab' :
      tool === 'select' ? 'default' :
      tool === 'text' ? 'text' : 'crosshair';
    const hint = $('toolHintPill');
    if (hint) hint.textContent = TOOL_HINTS[tool] || '';
    renderOverlay();
  }

  function bindDockTooltips() {
    const tip = $('dockTooltip');
    const tipText = $('dockTipText');
    const tipKey = $('dockTipKey');

    document.querySelectorAll('#toolDock .tool-btn').forEach((btn) => {
      btn.addEventListener('mouseenter', () => {
        const label = btn.dataset.tip;
        const key = btn.dataset.key || '';
        if (!label) return;
        const r = btn.getBoundingClientRect();
        tipText.textContent = label;
        tipKey.textContent = key;
        tipKey.style.display = key ? 'inline-block' : 'none';
        tip.style.display = 'flex';
        tip.style.left = `${r.right + 12}px`;
        tip.style.top = `${r.top + r.height / 2}px`;
        gsap.killTweensOf(tip);
        gsap.fromTo(tip, { xPercent: 0, x: -8, yPercent: -50, y: 0, opacity: 0, scale: 0.94 }, { xPercent: 0, x: 0, yPercent: -50, y: 0, opacity: 1, scale: 1, duration: 0.2, ease: 'back.out(1.8)' });
        gsap.to(btn, { scale: 1.08, duration: 0.16, ease: 'power2.out' });
      });
      btn.addEventListener('mouseleave', () => {
        gsap.killTweensOf(tip);
        gsap.to(tip, { x: -6, opacity: 0, duration: 0.14, ease: 'power2.in', onComplete: () => (tip.style.display = 'none') });
        gsap.to(btn, { scale: 1, duration: 0.16, ease: 'power2.out' });
      });
    });
  }

  function bindShapeBar() {
    const rotateBy = (deg) => {
      const obj = getSelectedObject();
      if (!obj) return;
      pushUndo();
      obj.rotation = (obj.rotation || 0) + (deg * Math.PI) / 180;
      updateShapeBar();
      renderOverlay();
      saveCurrentToHistory();
    };
    $('rotLeftBtn').addEventListener('click', () => rotateBy(-15));
    $('rotRightBtn').addEventListener('click', () => rotateBy(15));
    $('dupShapeBtn').addEventListener('click', duplicateSelected);

    $('toggleFillBtn').addEventListener('click', () => {
      const obj = getSelectedObject();
      if (!obj || (obj.type !== 'rect' && obj.type !== 'ellipse')) return;
      pushUndo();
      obj.fill = !obj.fill;
      updateShapeBar();
      renderOverlay();
      saveCurrentToHistory();
    });

    $('arrowStyleSelect').addEventListener('change', (e) => {
      const obj = getSelectedObject();
      if (!obj || obj.type !== 'arrow') return;
      pushUndo();
      obj.arrowStyle = e.target.value;
      renderOverlay();
      saveCurrentToHistory();
    });

    $('shapeOpacity').addEventListener('input', (e) => {
      const obj = getSelectedObject();
      if (!obj) return;
      obj.opacity = Number(e.target.value) / 100;
      $('shapeOpacityVal').textContent = `${e.target.value}%`;
      renderOverlay();
    });

    $('editTextBtn').addEventListener('click', () => {
      const obj = getSelectedObject();
      if (!obj || obj.type !== 'text') return;
      const rect = overlayCanvas.getBoundingClientRect();
      const cx = rect.left + (obj.x / overlayCanvas.width) * rect.width;
      const cy = rect.top + (obj.y / overlayCanvas.height) * rect.height;
      openInlineTextEditor(cx, cy, obj.x, obj.y, obj);
    });

    document.querySelectorAll('#textAlignGroup .s-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const obj = getSelectedObject();
        if (!obj || obj.type !== 'text') return;
        pushUndo();
        obj.align = btn.dataset.align;
        updateShapeBar();
        renderOverlay();
        saveCurrentToHistory();
      });
    });

    $('shapeRadius').addEventListener('input', (e) => {
      const obj = getSelectedObject();
      if (!obj || obj.type !== 'rect') return;
      obj.radius = Number(e.target.value) || 0;
      renderOverlay();
    });

    $('bringFwdBtn').addEventListener('click', () => {
      const idx = annotations.findIndex((a) => a.id === selectedId);
      if (idx === -1) return;
      if (idx >= annotations.length - 1) {
        showToast(annotations.length === 1 ? 'Add another shape to reorder layers' : 'Already on top layer');
        return;
      }
      pushUndo();
      const [item] = annotations.splice(idx, 1);
      annotations.splice(idx + 1, 0, item);
      updateShapeBar();
      renderOverlay();
      saveCurrentToHistory();
      showToast(`Layer ${idx + 2}/${annotations.length}`);
    });

    $('sendBackBtn').addEventListener('click', () => {
      const idx = annotations.findIndex((a) => a.id === selectedId);
      if (idx === -1) return;
      if (idx <= 0) {
        showToast(annotations.length === 1 ? 'Add another shape to reorder layers' : 'Already at bottom layer');
        return;
      }
      pushUndo();
      const [item] = annotations.splice(idx, 1);
      annotations.splice(idx - 1, 0, item);
      updateShapeBar();
      renderOverlay();
      saveCurrentToHistory();
      showToast(`Layer ${idx}/${annotations.length}`);
    });

    $('deleteShapeBtn').addEventListener('click', () => {
      if (!selectedId) return;
      pushUndo();
      const wasStep = annotations.find((a) => a.id === selectedId)?.type === 'step';
      annotations = annotations.filter((a) => a.id !== selectedId);
      if (wasStep) renumberSteps();
      selectedId = null;
      updateShapeBar();
      renderOverlay();
      saveCurrentToHistory();
      showToast(wasStep ? 'Step deleted & renumbered' : 'Shape deleted');
    });
  }

  function bindFramePanel() {
    const panel = $('framePanel');
    $('frameToggleBtn').addEventListener('click', () => {
      const show = panel.style.display === 'none';
      panel.style.display = show ? 'flex' : 'none';
      if (show) gsap.fromTo(panel, { y: -10, opacity: 0, scale: 0.96 }, { y: 0, opacity: 1, scale: 1, duration: 0.22, ease: 'back.out(1.7)' });
    });
    $('frameCloseBtn').addEventListener('click', () => (panel.style.display = 'none'));

    animateSwitch($('frameEnableSwitch'), frameCfg.enabled, true);
    animateSwitch($('frameHeaderSwitch'), frameCfg.header, true);
    animateSwitch($('frameShadowSwitch'), frameCfg.shadow, true);
    if ($('frameTintSwitch')) {
      animateSwitch($('frameTintSwitch'), Boolean(frameCfg.readingTint), true);
      $('frameTintSwitch').addEventListener('click', () => {
        frameCfg.readingTint = !frameCfg.readingTint;
        animateSwitch($('frameTintSwitch'), frameCfg.readingTint);
        showToast(frameCfg.readingTint ? 'Warm Reading Tint ON (applied on export)' : 'Warm Reading Tint OFF');
      });
    }

    $('frameEnableSwitch').addEventListener('click', () => {
      frameCfg.enabled = !frameCfg.enabled;
      animateSwitch($('frameEnableSwitch'), frameCfg.enabled);
      applyFramePreviewCSS();
      showToast(frameCfg.enabled ? 'Mockup frame enabled (included in exports)' : 'Mockup frame disabled');
    });
    $('frameHeaderSwitch').addEventListener('click', () => {
      frameCfg.header = !frameCfg.header;
      animateSwitch($('frameHeaderSwitch'), frameCfg.header);
      applyFramePreviewCSS();
    });
    $('frameShadowSwitch').addEventListener('click', () => {
      frameCfg.shadow = !frameCfg.shadow;
      animateSwitch($('frameShadowSwitch'), frameCfg.shadow);
      applyFramePreviewCSS();
    });
    $('framePadding').addEventListener('input', (e) => {
      frameCfg.padding = Number(e.target.value);
      $('framePaddingVal').textContent = `${frameCfg.padding}px`;
      applyFramePreviewCSS();
    });
    $('frameRadius').addEventListener('input', (e) => {
      frameCfg.radius = Number(e.target.value);
      $('frameRadiusVal').textContent = `${frameCfg.radius}px`;
      applyFramePreviewCSS();
    });
    // Frame Quick Presets & Social Aspect Ratios
    const PRESETS = {
      clean: { enabled: true, grad: 'light', padding: 48, radius: 12, header: false, shadow: true },
      social: { enabled: true, grad: 'aurora', padding: 72, radius: 18, header: true, shadow: true },
      client: { enabled: true, grad: 'midnight', padding: 40, radius: 10, header: true, shadow: true },
      dark: { enabled: true, grad: 'midnight', padding: 64, radius: 16, header: false, shadow: true }
    };
    document.querySelectorAll('#framePresets .fp-pill').forEach((btn) => {
      btn.addEventListener('click', () => {
        const p = PRESETS[btn.dataset.preset];
        if (!p) return;
        Object.assign(frameCfg, p);
        animateSwitch($('frameEnableSwitch'), frameCfg.enabled);
        animateSwitch($('frameHeaderSwitch'), frameCfg.header);
        animateSwitch($('frameShadowSwitch'), frameCfg.shadow);
        $('framePadding').value = frameCfg.padding;
        $('framePaddingVal').textContent = `${frameCfg.padding}px`;
        $('frameRadius').value = frameCfg.radius;
        $('frameRadiusVal').textContent = `${frameCfg.radius}px`;
        document.querySelectorAll('#frameGrads .fg-swatch').forEach((s) => {
          s.classList.toggle('active', s.dataset.grad === frameCfg.grad);
        });
        document.querySelectorAll('#framePresets .fp-pill').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        applyFramePreviewCSS();
        showToast(`Applied ${btn.textContent} preset`);
      });
    });

    document.querySelectorAll('#frameAspects .fp-pill').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('#frameAspects .fp-pill').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        frameCfg.aspect = btn.dataset.aspect;
        if (!frameCfg.enabled && frameCfg.aspect !== 'auto') {
          frameCfg.enabled = true;
          animateSwitch($('frameEnableSwitch'), true);
        }
        applyFramePreviewCSS();
        showToast(`Export aspect: ${frameCfg.aspect}`);
      });
    });

    $('frameHeadline').addEventListener('input', (e) => {
      frameCfg.headline = e.target.value;
      if (frameCfg.headline && !frameCfg.enabled) {
        frameCfg.enabled = true;
        animateSwitch($('frameEnableSwitch'), true);
        applyFramePreviewCSS();
      }
    });
    $('frameFooter').addEventListener('input', (e) => {
      frameCfg.footer = e.target.value;
      if (frameCfg.footer && !frameCfg.enabled) {
        frameCfg.enabled = true;
        animateSwitch($('frameEnableSwitch'), true);
        applyFramePreviewCSS();
      }
    });
    $('frameBgUploadBtn').addEventListener('click', () => $('frameBgInput').click());
    $('frameBgInput').addEventListener('change', async (e) => {
      const file = e.target.files?.[0];
      e.target.value = '';
      if (!file) return;
      const dataUrl = await new Promise((resolve) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.readAsDataURL(file);
      });
      frameCfg.bgImg = await loadImage(dataUrl);
      frameCfg.enabled = true;
      animateSwitch($('frameEnableSwitch'), true);
      applyFramePreviewCSS();
      showToast('Custom frame wallpaper applied!');
    });

    const gradNameEl = $('frameGradName');
    const tip = $('dockTooltip');
    const tipText = $('dockTipText');
    const tipKey = $('dockTipKey');

    document.querySelectorAll('#frameGrads .fg-swatch').forEach((sw) => {
      sw.addEventListener('mouseenter', () => {
        const name = sw.dataset.name || sw.dataset.grad;
        gradNameEl.textContent = name;
        const r = sw.getBoundingClientRect();
        tipText.textContent = name;
        tipKey.style.display = 'none';
        tip.style.display = 'flex';
        tip.style.left = `${r.left + r.width / 2}px`;
        tip.style.top = `${r.top - 10}px`;
        gsap.killTweensOf(tip);
        gsap.fromTo(
          tip,
          { xPercent: -50, yPercent: -100, y: 6, opacity: 0, scale: 0.92 },
          { xPercent: -50, yPercent: -100, y: 0, opacity: 1, scale: 1, duration: 0.18, ease: 'back.out(1.8)' }
        );
        gsap.to(sw, { scale: 1.12, duration: 0.16, ease: 'power2.out' });
      });
      sw.addEventListener('mouseleave', () => {
        const activeSw = document.querySelector('#frameGrads .fg-swatch.active');
        if (activeSw) gradNameEl.textContent = activeSw.dataset.name || activeSw.dataset.grad;
        gsap.killTweensOf(tip);
        gsap.to(tip, { opacity: 0, duration: 0.12, onComplete: () => (tip.style.display = 'none') });
        gsap.to(sw, { scale: 1, duration: 0.16, ease: 'power2.out' });
      });
      sw.addEventListener('click', () => {
        document.querySelectorAll('#frameGrads .fg-swatch').forEach((s) => s.classList.remove('active'));
        sw.classList.add('active');
        frameCfg.grad = sw.dataset.grad;
        gradNameEl.textContent = sw.dataset.name || sw.dataset.grad;
        if (!frameCfg.enabled) {
          frameCfg.enabled = true;
          animateSwitch($('frameEnableSwitch'), true);
        }
        applyFramePreviewCSS();
      });
    });
  }

  function bindCanvasEvents() {
    overlayCanvas.addEventListener('dblclick', (e) => {
      if (!mainCanvas.width) return;
      const pt = getCanvasCoords(e);
      const hit = hitTestObject(pt);
      if (hit && hit.type === 'text') {
        selectedId = hit.id;
        openInlineTextEditor(e.clientX, e.clientY, hit.x, hit.y, hit);
      }
    });

    overlayCanvas.addEventListener('mousedown', (e) => {
      if (!mainCanvas.width) return;

      if (activeTool === 'pan') {
        isPanning = true;
        overlayCanvas.style.cursor = 'grabbing';
        const vp = $('canvasViewport');
        panStart = { x: e.clientX, y: e.clientY, scrollLeft: vp.scrollLeft, scrollTop: vp.scrollTop };
        return;
      }

      const pt = getCanvasCoords(e);

      // Always allow interacting with rotate/resize handles of currently selected shape
      const curSel = getSelectedObject();
      if (curSel && activeTool !== 'crop' && activeTool !== 'blur') {
        const handles = getHandlePositions(curSel);
        if (Math.hypot(pt.x - handles.rot.x, pt.y - handles.rot.y) <= handles.rot.radius) {
          pushUndo();
          isRotatingShape = true;
          overlayCanvas.style.cursor = 'grabbing';
          return;
        }
        for (const c of handles.corners) {
          if (Math.hypot(pt.x - c.x, pt.y - c.y) <= handles.cornerRadius) {
            pushUndo();
            isResizingShape = true;
            const b = getObjBounds(curSel);
            resizeStart = {
              dist: Math.max(12, Math.hypot(pt.x - curSel.x, pt.y - curSel.y)),
              origW: curSel.w || b.hw * 2,
              origH: curSel.h || b.hh * 2,
              origRadius: curSel.radius || 22,
              origFontSize: curSel.fontSize || 28,
              origPoints: curSel.points ? curSel.points.map((p) => ({ x: p.x, y: p.y })) : null
            };
            overlayCanvas.style.cursor = 'nwse-resize';
            return;
          }
        }
        if (activeTool === 'select') {
          const hitCur = hitTestObject(pt);
          if (hitCur && hitCur.id === curSel.id) {
            pushUndo();
            isMovingShape = true;
            moveOrigin = { x: pt.x, y: pt.y, objX: hitCur.x, objY: hitCur.y };
            overlayCanvas.style.cursor = 'move';
            return;
          }
        }
      }

      if (activeTool === 'select') {
        const hit = hitTestObject(pt);
        if (hit) {
          selectedId = hit.id;
          pushUndo();
          isMovingShape = true;
          moveOrigin = { x: pt.x, y: pt.y, objX: hit.x, objY: hit.y };
          overlayCanvas.style.cursor = 'move';
          updateShapeBar();
          renderOverlay();
        } else {
          selectedId = null;
          updateShapeBar();
          renderOverlay();
        }
        return;
      }

      if (activeTool === 'text') {
        openInlineTextEditor(e.clientX, e.clientY, pt.x, pt.y, null);
        return;
      }

      if (activeTool === 'eyedropper') {
        const px = mainCtx.getImageData(Math.max(0, Math.min(mainCanvas.width - 1, Math.round(pt.x))), Math.max(0, Math.min(mainCanvas.height - 1, Math.round(pt.y))), 1, 1).data;
        const hex = `#${[px[0], px[1], px[2]].map((v) => v.toString(16).padStart(2, '0')).join('').toUpperCase()}`;
        strokeColor = hex;
        $('colorPicker').value = hex;
        navigator.clipboard?.writeText(hex).catch(() => {});
        showToast(`Picked & copied ${hex}`);
        return;
      }

      if (activeTool === 'sticker') {
        pushUndo();
        const r = Math.max(26, Math.round(getEffectiveStrokeWidth() * 5.2));
        const obj = {
          id: `stk_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          type: 'sticker',
          emoji: activeSticker,
          x: pt.x,
          y: pt.y,
          radius: r,
          opacity: 1,
          rotation: 0
        };
        annotations.push(obj);
        selectedId = obj.id;
        updateShapeBar();
        renderOverlay();
        saveCurrentToHistory();
        return;
      }

      if (activeTool === 'magnifier') {
        pushUndo();
        const r = Math.max(64, Math.round(Math.min(mainCanvas.width, mainCanvas.height) * 0.085));
        const obj = {
          id: `mag_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          type: 'magnifier',
          x: pt.x,
          y: pt.y,
          radius: r,
          color: strokeColor,
          opacity: 1,
          rotation: 0
        };
        annotations.push(obj);
        setTool('select');
        selectedId = obj.id;
        updateShapeBar();
        renderOverlay();
        saveCurrentToHistory();
        showToast('2x Magnifier placed — drag to inspect any detail');
        return;
      }

      if (activeTool === 'step') {
        pushUndo();
        // Always compute lowest unused step number (resets to 1 when all steps are deleted!)
        const usedNums = new Set(annotations.filter((a) => a.type === 'step').map((a) => a.num));
        let nextNum = 1;
        while (usedNums.has(nextNum)) nextNum++;
        stepCounter = nextNum + 1;
        const r = Math.max(18, Math.round(getEffectiveStrokeWidth() * 3.8));
        const obj = {
          id: `ann_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          type: 'step',
          num: nextNum,
          x: pt.x,
          y: pt.y,
          radius: r,
          color: strokeColor,
          opacity: 1,
          rotation: 0
        };
        annotations.push(obj);
        selectedId = obj.id;
        updateShapeBar();
        renderOverlay();
        saveCurrentToHistory();
        return;
      }

      isDrawing = true;
      startPt = pt;
      penPoints = [pt];
    });

    window.addEventListener('mousemove', (e) => {
      if (isPanning) {
        const vp = $('canvasViewport');
        vp.scrollLeft = panStart.scrollLeft - (e.clientX - panStart.x);
        vp.scrollTop = panStart.scrollTop - (e.clientY - panStart.y);
        return;
      }

      if (isRotatingShape) {
        const obj = getSelectedObject();
        if (obj) {
          const pt = getCanvasCoords(e);
          obj.rotation = Math.atan2(pt.y - obj.y, pt.x - obj.x) + Math.PI / 2;
          updateShapeBar();
          renderOverlay();
        }
        return;
      }

      if (isResizingShape && resizeStart) {
        const obj = getSelectedObject();
        if (obj) {
          const pt = getCanvasCoords(e);
          const dist = Math.max(12, Math.hypot(pt.x - obj.x, pt.y - obj.y));
          const ratio = Math.max(0.25, Math.min(6, dist / resizeStart.dist));
          if (obj.type === 'step' || obj.type === 'sticker' || obj.type === 'magnifier') {
            obj.radius = Math.max(14, Math.round(resizeStart.origRadius * ratio));
          } else if (obj.type === 'text') {
            // Reflow wrapped lines inside new box width instead of distorting font size!
            const ptDx = Math.max(60, Math.abs(pt.x - obj.x) * 2);
            const ptDy = Math.max(36, Math.abs(pt.y - obj.y) * 2);
            const fontSize = obj.fontSize || 28;
            const padX = Math.round(fontSize * 0.65);
            const padY = Math.round(fontSize * 0.45);
            const style = `${obj.italic ? 'italic ' : ''}${obj.bold !== false ? '700 ' : '400 '}`;
            overlayCtx.save();
            overlayCtx.font = `${style}${fontSize}px ${obj.fontFamily || "-apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif"}`;
            const wrapped = wrapTextLines(overlayCtx, obj.text || '', ptDx - padX * 2);
            overlayCtx.restore();
            obj.w = ptDx;
            obj.h = Math.max(ptDy, Math.round(wrapped.length * fontSize * 1.28 + padY * 2));
          } else if ((obj.type === 'pen' || obj.type === 'highlight') && resizeStart.origPoints) {
            obj.points = resizeStart.origPoints.map((p) => ({ x: p.x * ratio, y: p.y * ratio }));
          } else {
            obj.w = resizeStart.origW * ratio;
            obj.h = resizeStart.origH * ratio;
          }
          renderOverlay();
        }
        return;
      }

      if (isMovingShape) {
        const obj = getSelectedObject();
        if (obj) {
          const pt = getCanvasCoords(e);
          let nx = moveOrigin.objX + (pt.x - moveOrigin.x);
          let ny = moveOrigin.objY + (pt.y - moveOrigin.y);
          const snapThresh = 10 / Math.max(zoom, 0.25);
          const midX = mainCanvas.width / 2;
          const midY = mainCanvas.height / 2;
          snapGuide = { x: null, y: null };
          if (Math.abs(nx - midX) <= snapThresh) {
            nx = midX;
            snapGuide.x = midX;
          }
          if (Math.abs(ny - midY) <= snapThresh) {
            ny = midY;
            snapGuide.y = midY;
          }
          obj.x = nx;
          obj.y = ny;
          renderOverlay();
        }
        return;
      }

      if (!isDrawing) {
        if (activeTool === 'select' && mainCanvas.width) {
          const hp = getCanvasCoords(e);
          const curSel = getSelectedObject();
          if (curSel) {
            const handles = getHandlePositions(curSel);
            if (Math.hypot(hp.x - handles.rot.x, hp.y - handles.rot.y) <= handles.rot.radius) {
              overlayCanvas.style.cursor = 'grab';
              return;
            }
            for (const c of handles.corners) {
              if (Math.hypot(hp.x - c.x, hp.y - c.y) <= handles.cornerRadius) {
                overlayCanvas.style.cursor = 'nwse-resize';
                return;
              }
            }
          }
          overlayCanvas.style.cursor = hitTestObject(hp) ? 'move' : 'default';
        }
        return;
      }

      const pt = getCanvasCoords(e);
      const w = pt.x - startPt.x;
      const h = pt.y - startPt.y;

      if (activeTool === 'crop') {
        cropRect = { x: startPt.x, y: startPt.y, w, h };
        renderOverlay();
        return;
      }

      const effW = getEffectiveStrokeWidth();
      if (activeTool === 'blur' || activeTool === 'copytext') {
        previewObj = { type: 'blurPreview', x: startPt.x, y: startPt.y, w, h };
      } else if (activeTool === 'pen' || activeTool === 'highlight') {
        penPoints.push(pt);
        let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
        for (const p of penPoints) {
          minX = Math.min(minX, p.x); minY = Math.min(minY, p.y);
          maxX = Math.max(maxX, p.x); maxY = Math.max(maxY, p.y);
        }
        const cx = (minX + maxX) / 2;
        const cy = (minY + maxY) / 2;
        previewObj = {
          type: activeTool,
          x: cx,
          y: cy,
          points: penPoints.map((p) => ({ x: p.x - cx, y: p.y - cy })),
          color: strokeColor,
          width: effW,
          opacity: 1,
          rotation: 0
        };
      } else {
        previewObj = {
          type: activeTool,
          x: startPt.x + w / 2,
          y: startPt.y + h / 2,
          w,
          h,
          color: strokeColor,
          width: effW,
          fill: false,
          opacity: 1,
          rotation: 0
        };
      }
      renderOverlay();
    });

    window.addEventListener('mouseup', (e) => {
      if (isPanning) {
        isPanning = false;
        if (activeTool === 'pan') overlayCanvas.style.cursor = 'grab';
        return;
      }
      if (isRotatingShape || isResizingShape || isMovingShape) {
        isRotatingShape = false;
        isResizingShape = false;
        isMovingShape = false;
        resizeStart = null;
        snapGuide = { x: null, y: null };
        overlayCanvas.style.cursor = 'default';
        renderOverlay();
        saveCurrentToHistory();
        return;
      }
      if (!isDrawing) return;
      isDrawing = false;

      const pt = getCanvasCoords(e);
      const w = pt.x - startPt.x;
      const h = pt.y - startPt.y;

      if (activeTool === 'crop') {
        if (Math.abs(w) >= 10 && Math.abs(h) >= 10) {
          $('cropBar').style.display = 'flex';
          gsap.fromTo($('cropBar'), { y: -12, opacity: 0 }, { y: 0, opacity: 1, duration: 0.22, ease: 'power3.out' });
        } else {
          cropRect = null;
          renderOverlay();
        }
        return;
      }

      if (activeTool === 'copytext') {
        previewObj = null;
        const left = Math.min(startPt.x, startPt.x + w);
        const top = Math.min(startPt.y, startPt.y + h);
        const right = left + Math.abs(w);
        const bottom = top + Math.abs(h);
        const hits = activeTextBlocks.filter((b) =>
          b.x + b.w >= left && b.x <= right && b.y + b.h >= top && b.y <= bottom
        );
        if (hits.length === 0) {
          showToast(activeTextBlocks.length === 0 ? 'Capture a live page to copy text (zero-bloat layer)' : 'No text inside selected area', 'error');
        } else {
          hits.sort((a, b) => (Math.abs(a.y - b.y) > 12 ? a.y - b.y : a.x - b.x));
          const extracted = hits.map((b) => b.t).join(' ');
          navigator.clipboard?.writeText(extracted).catch(() => {});
          showToast(`Copied ${extracted.length} chars!`);
        }
        renderOverlay();
        return;
      }

      if (activeTool === 'blur') {
        previewObj = null;
        if (Math.abs(w) >= 6 && Math.abs(h) >= 6) {
          pushUndo();
          const newObj = {
            id: `red_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            type: 'redact',
            x: startPt.x + w / 2,
            y: startPt.y + h / 2,
            w: Math.abs(w),
            h: Math.abs(h),
            opacity: 1,
            rotation: 0
          };
          annotations.push(newObj);
          setTool('select');
          selectedId = newObj.id;
          updateShapeBar();
          saveCurrentToHistory();
          showToast('Blurred (non-destructive) — click Unblur anytime');
        }
        renderOverlay();
        return;
      }

      if (previewObj) {
        if (activeTool === 'pen' || activeTool === 'highlight' || Math.abs(w) >= 4 || Math.abs(h) >= 4) {
          pushUndo();
          const newObj = { ...previewObj, id: `ann_${Date.now()}_${Math.random().toString(36).slice(2, 6)}` };
          if (activeTool === 'spotlight') newObj.opacity = 0.62;
          annotations.push(newObj);
          if (activeTool === 'arrow' || activeTool === 'rect' || activeTool === 'ellipse' || activeTool === 'spotlight' || activeTool === 'measure') {
            setTool('select');
            selectedId = newObj.id;
            updateShapeBar();
          }
          saveCurrentToHistory();
        }
        previewObj = null;
      }
      renderOverlay();
    });

    $('cropApplyBtn').addEventListener('click', () => {
      if (!cropRect) return;
      const x = Math.max(0, Math.round(Math.min(cropRect.x, cropRect.x + cropRect.w)));
      const y = Math.max(0, Math.round(Math.min(cropRect.y, cropRect.y + cropRect.h)));
      const w = Math.min(mainCanvas.width - x, Math.round(Math.abs(cropRect.w)));
      const h = Math.min(mainCanvas.height - y, Math.round(Math.abs(cropRect.h)));
      if (w < 8 || h < 8) return;

      pushUndo(true);
      const prevFrame = frameCfg.enabled;
      frameCfg.enabled = false;
      const comp = buildCompositeCanvas();
      frameCfg.enabled = prevFrame;

      const tmp = document.createElement('canvas');
      tmp.width = w;
      tmp.height = h;
      tmp.getContext('2d').drawImage(comp, x, y, w, h, 0, 0, w, h);
      mainCanvas.width = w;
      mainCanvas.height = h;
      overlayCanvas.width = w;
      overlayCanvas.height = h;
      mainCtx.drawImage(tmp, 0, 0);
      annotations = [];
      selectedId = null;
      updateShapeBar();
      cropRect = null;
      $('cropBar').style.display = 'none';
      updateDimensionsLabel();
      renderOverlay();
      fitToWidth();
      saveCurrentToHistory();
      showToast('Cropped successfully');
    });

    $('cropCancelBtn').addEventListener('click', () => {
      cropRect = null;
      $('cropBar').style.display = 'none';
      renderOverlay();
    });

    $('canvasViewport').addEventListener('wheel', (e) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      applyZoom(zoom * (e.deltaY < 0 ? 1.12 : 0.89), false);
    }, { passive: false });

    // Fix browser Right-Click -> "Copy image" / "Save image as":
    // overlayCanvas normally only holds transparent annotations; paint the full composite
    // (base image + all shapes, without selection chrome) right when the context menu opens!
    overlayCanvas.addEventListener('contextmenu', () => {
      if (!mainCanvas.width || !mainCanvas.height) return;
      overlayCtx.clearRect(0, 0, overlayCanvas.width, overlayCanvas.height);
      overlayCtx.drawImage(mainCanvas, 0, 0);
      for (const obj of annotations) {
        drawAnnotation(overlayCtx, obj);
      }
      // Restore crisp transparent overlay + selection handles cleanly after menu interaction
      const restore = () => {
        window.removeEventListener('mousemove', restore);
        window.removeEventListener('mousedown', restore);
        window.removeEventListener('keydown', restore);
        renderOverlay();
      };
      setTimeout(() => {
        window.addEventListener('mousemove', restore, { once: true });
        window.addEventListener('mousedown', restore, { once: true });
        window.addEventListener('keydown', restore, { once: true });
      }, 120);
    });
  }

  // Export & Copy
  async function exportAs(type) {
    if (!mainCanvas.width) return showToast('Nothing to export yet', 'error');
    const title = $('captureTitleInput').value.trim() || currentTitle || 'snapscroll';
    const comp = buildCompositeCanvas();

    // Developer quick copy as Base64 Data URL
    if (type === 'copy-base64') {
      const dataUrl = comp.toDataURL('image/png');
      try {
        await navigator.clipboard.writeText(dataUrl);
        showToast('Copied Base64 Data URL!');
      } catch {
        showToast('Clipboard copy failed', 'error');
      }
      return;
    }

    // Copy clean Chat Text / Markdown (from Chat / Scroll Area capture)
    if (type === 'copy-chat-md') {
      if (!activeChatText) return showToast('No chat text available for this capture', 'error');
      try {
        await navigator.clipboard.writeText(activeChatText);
        showToast(`Copied ${activeChatText.length} chars of chat text!`);
      } catch {
        showToast('Clipboard copy failed', 'error');
      }
      return;
    }

    // Instagram Carousel Auto-Slicer (4:5 = 1080x1350, 1:1 = 1080x1080)
    if (type === 'carousel-4x5' || type === 'carousel-1x1') {
      const slideW = 1080;
      const slideH = type === 'carousel-4x5' ? 1350 : 1080;
      const sliceSrcH = Math.max(1, Math.round((comp.width / slideW) * slideH));
      const totalSlides = Math.max(1, Math.ceil(comp.height / sliceSrcH));
      for (let i = 0; i < totalSlides; i++) {
        const sc = document.createElement('canvas');
        sc.width = slideW;
        sc.height = slideH;
        const sctx = sc.getContext('2d');
        sctx.fillStyle = '#ffffff';
        sctx.fillRect(0, 0, slideW, slideH);
        const sy = i * sliceSrcH;
        const sh = Math.min(sliceSrcH, comp.height - sy);
        const dh = Math.round((sh / comp.width) * slideW);
        sctx.drawImage(comp, 0, sy, comp.width, sh, 0, 0, slideW, dh);
        const url = sc.toDataURL('image/png');
        const fname = SnapStorage.formatFilename(settings.filenameTemplate, `${title}-slide-${i + 1}`, 'png');
        setTimeout(() => {
          chrome.downloads.download({ url, filename: fname, saveAs: false });
        }, i * 180);
      }
      showToast(`Exporting ${totalSlides} Instagram carousel slide${totalSlides > 1 ? 's' : ''}!`);
      return;
    }

    if (type.startsWith('pdf')) {
      const pageSize = type === 'pdf-a4' ? 'a4' : type === 'pdf-letter' ? 'letter' : settings.pdfPageSize || 'auto';
      const blob = SnapPDF.generateFromCanvas(comp, pageSize, settings.quality || 0.92, {
        showFooter: settings.pdfFooter !== false,
        title
      });
      const url = URL.createObjectURL(blob);
      const filename = SnapStorage.formatFilename(settings.filenameTemplate, title, 'pdf');
      chrome.downloads.download({ url, filename, saveAs: false }, () => setTimeout(() => URL.revokeObjectURL(url), 5000));
      showToast(`Exported ${filename}`);
      return;
    }

    const mime = type === 'jpeg' ? 'image/jpeg' : type === 'webp' ? 'image/webp' : 'image/png';
    const ext = type === 'jpeg' ? 'jpg' : type;
    const dataUrl = comp.toDataURL(mime, type === 'png' ? undefined : settings.quality || 0.92);
    const filename = SnapStorage.formatFilename(settings.filenameTemplate, title, ext);
    chrome.downloads.download({ url: dataUrl, filename, saveAs: false });
    showToast(`Exported ${filename}`);
  }

  async function copyToClipboard() {
    if (!mainCanvas.width) return showToast('Nothing to copy', 'error');
    try {
      const comp = buildCompositeCanvas();
      const blob = await new Promise((resolve) => comp.toBlob(resolve, 'image/png'));
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
      showToast('Copied image to clipboard!');
    } catch {
      showToast('Clipboard copy failed — try Export PNG', 'error');
    }
  }

  // History View with Multi-Select Merge & Combined PDF
  const selectedHistoryIds = new Set();

  function updateBulkBar() {
    const bar = $('bulkBar');
    if (!bar) return;
    const count = selectedHistoryIds.size;
    bar.style.display = count > 0 ? 'flex' : 'none';
    $('bulkCount').textContent = `${count} selected`;
    if ($('bulkDiffBtn')) $('bulkDiffBtn').style.display = count === 2 ? 'inline-flex' : 'none';
  }

  async function mergeSelectedHistory(direction = 'h') {
    const ids = Array.from(selectedHistoryIds);
    if (ids.length < 2) return showToast('Select at least 2 captures to merge', 'error');
    const imgs = [];
    for (const id of ids) {
      const rec = await SnapStorage.getCapture(id);
      if (rec?.dataUrl) imgs.push(await loadImage(rec.dataUrl));
    }
    if (imgs.length < 2) return;

    const gap = 24;
    const c = document.createElement('canvas');
    if (direction === 'h') {
      const maxH = Math.max(...imgs.map((i) => i.height));
      c.width = imgs.reduce((s, i) => s + i.width, 0) + gap * (imgs.length - 1);
      c.height = maxH;
      const ctx = c.getContext('2d');
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, c.width, c.height);
      let x = 0;
      imgs.forEach((im) => {
        ctx.drawImage(im, x, 0);
        x += im.width + gap;
      });
    } else {
      const maxW = Math.max(...imgs.map((i) => i.width));
      const rawH = imgs.reduce((s, i) => s + i.height, 0) + gap * (imgs.length - 1);
      const scale = rawH > MAX_CANVAS_HEIGHT ? MAX_CANVAS_HEIGHT / rawH : 1;
      c.width = Math.round(maxW * scale);
      c.height = Math.round(rawH * scale);
      const ctx = c.getContext('2d');
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, c.width, c.height);
      let y = 0;
      imgs.forEach((im) => {
        const dw = Math.round(im.width * scale);
        const dh = Math.round(im.height * scale);
        ctx.drawImage(im, 0, y, dw, dh);
        y += dh + Math.round(gap * scale);
      });
    }
    selectedHistoryIds.clear();
    updateBulkBar();
    currentCaptureId = null;
    currentTitle = `Merged (${imgs.length} captures)`;
    $('captureTitleInput').value = currentTitle;
    switchView('editor');
    setCanvasImage(c);
    requestAnimationFrame(() => fitToWidth());
    showToast(`Merged ${imgs.length} captures!`);
  }

  async function exportCombinedPdf() {
    const ids = Array.from(selectedHistoryIds);
    if (ids.length === 0) return;
    const imgs = [];
    for (const id of ids) {
      const rec = await SnapStorage.getCapture(id);
      if (rec?.dataUrl) imgs.push(await loadImage(rec.dataUrl));
    }
    if (imgs.length === 0) return;
    const maxW = Math.max(...imgs.map((i) => i.width));
    const totalH = imgs.reduce((s, i) => s + i.height, 0);
    const scale = totalH > MAX_CANVAS_HEIGHT ? MAX_CANVAS_HEIGHT / totalH : 1;
    const c = document.createElement('canvas');
    c.width = Math.round(maxW * scale);
    c.height = Math.round(totalH * scale);
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, c.width, c.height);
    let y = 0;
    imgs.forEach((im) => {
      const dw = Math.round(im.width * scale);
      const dh = Math.round(im.height * scale);
      ctx.drawImage(im, 0, y, dw, dh);
      y += dh;
    });
    const blob = SnapPDF.generateFromCanvas(c, settings.pdfPageSize || 'a4', settings.quality || 0.92);
    const url = URL.createObjectURL(blob);
    const filename = SnapStorage.formatFilename(settings.filenameTemplate, `combined-${imgs.length}`, 'pdf');
    chrome.downloads.download({ url, filename, saveAs: false }, () => setTimeout(() => URL.revokeObjectURL(url), 5000));
    showToast(`Exported ${filename}`);
  }

  async function renderHistory(filter = '') {
    const items = await SnapStorage.listCaptures();
    // Update top History storage usage pill (exact total across ALL captures)
    const totalAllBytes = items.reduce((sum, i) => sum + (i.size || 0), 0);
    const spaceBadge = $('historySpaceBadge');
    if (spaceBadge) {
      spaceBadge.textContent = `${items.length} capture${items.length === 1 ? '' : 's'} • ${SnapStorage.formatBytes(totalAllBytes)}`;
    }
    const q = filter.trim().toLowerCase();
    const filtered = items.filter((i) => {
      const matchQ = !q || (i.title || '').toLowerCase().includes(q);
      const matchTag = activeHistoryTag === 'all' || (i.tag || 'Other') === activeHistoryTag;
      return matchQ && matchTag;
    });
    const grid = $('historyGrid');
    grid.innerHTML = '';
    updateBulkBar();

    if (filtered.length === 0) {
      $('historyEmpty').style.display = 'block';
      return;
    }
    $('historyEmpty').style.display = 'none';

    filtered.forEach((item) => {
      const card = document.createElement('div');
      card.className = 'h-card';
      card.innerHTML = `
        <input type="checkbox" class="h-select-cb" ${selectedHistoryIds.has(item.id) ? 'checked' : ''} title="Select for Merge / Combined PDF" />
        <select class="select h-tag-select" title="Assign Folder / Tag">
          ${['Work', 'Bugs', 'Design', 'Other'].map((tg) => `<option value="${tg}" ${(item.tag || 'Other') === tg ? 'selected' : ''}>${tg}</option>`).join('')}
        </select>
        <div class="h-thumb"><img src="${item.thumbnail || item.dataUrl}" loading="lazy" decoding="async" alt="" /></div>
        <div class="h-body">
          <div class="h-title" title="${item.title || ''}">${item.title || 'Untitled'}</div>
          <div class="h-meta">
            <span>${item.width} × ${item.height}</span>
            <span>${SnapStorage.formatBytes(item.size)} • ${SnapStorage.formatTimeAgo(item.createdAt)}</span>
          </div>
          <div class="h-actions">
            <button class="primary open-btn">Edit</button>
            <button class="dl-btn">PNG</button>
            <button class="del del-btn" title="Delete">✕</button>
          </div>
        </div>
      `;
      const openItem = async () => {
        const full = await SnapStorage.getCapture(item.id);
        if (!full) return;
        currentCaptureId = full.id;
        currentTitle = full.title || 'Untitled';
        $('captureTitleInput').value = currentTitle;
        const img = await loadImage(full.dataUrl);
        // Switch to editor BEFORE fitToWidth() so canvasViewport.clientWidth is real (not 0!)
        switchView('editor');
        setCanvasImage(img);
        requestAnimationFrame(() => fitToWidth());
      };
      card.querySelector('.h-tag-select').addEventListener('change', async (e) => {
        const full = await SnapStorage.getCapture(item.id);
        if (!full) return;
        full.tag = e.target.value;
        await SnapStorage.saveCapture(full);
        showToast(`Tagged as ${e.target.value}`);
      });
      card.querySelector('.h-select-cb').addEventListener('change', (e) => {
        if (e.target.checked) selectedHistoryIds.add(item.id);
        else selectedHistoryIds.delete(item.id);
        updateBulkBar();
      });
      const openDetail = () => openDetailView(item.id);
      card.querySelector('.h-thumb').addEventListener('click', openDetail);
      card.querySelector('.open-btn').addEventListener('click', openItem);
      card.querySelector('.dl-btn').addEventListener('click', () => {
        const filename = SnapStorage.formatFilename(settings.filenameTemplate, item.title, 'png');
        chrome.downloads.download({ url: item.dataUrl, filename, saveAs: false });
        showToast(`Downloaded ${filename}`);
      });
      card.querySelector('.del-btn').addEventListener('click', async () => {
        await SnapStorage.deleteCapture(item.id);
        gsap.to(card, { scale: 0.9, opacity: 0, duration: 0.2, onComplete: () => renderHistory($('historySearch').value) });
      });
      grid.appendChild(card);
    });
    gsap.from('.h-card', { y: 12, opacity: 0, duration: 0.3, stagger: 0.04, ease: 'power2.out' });
  }

  // Image Compressor + Before / After Split Slider
  const compItems = [];

  function canvasToBlob(canvas, mime, quality) {
    return new Promise((resolve) => canvas.toBlob((blob) => resolve(blob), mime, mime === 'image/png' ? undefined : quality));
  }

  async function compressOne(item) {
    const mime = $('compFormat').value;
    const quality = Number($('compQuality').value) / 100;
    const maxW = Number($('compMaxWidth').value) || 0;
    let outW = item.origW;
    let outH = item.origH;
    if (maxW > 0 && outW > maxW) {
      const ratio = maxW / outW;
      outW = maxW;
      outH = Math.round(outH * ratio);
    }
    const c = document.createElement('canvas');
    c.width = outW;
    c.height = outH;
    const ctx = c.getContext('2d');
    if (mime === 'image/jpeg') {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, outW, outH);
    }
    ctx.drawImage(item.img, 0, 0, outW, outH);
    const blob = await canvasToBlob(c, mime, quality);
    if (item.compUrl) URL.revokeObjectURL(item.compUrl);
    item.compBlob = blob;
    item.compUrl = URL.createObjectURL(blob);
    item.compW = outW;
    item.compH = outH;
  }

  async function recompressAll() {
    for (const item of compItems) await compressOne(item);
    renderCompressList(false);
  }

  function openCompareModal(item) {
    const newSize = item.compBlob ? item.compBlob.size : item.origSize;
    const pct = item.origSize > 0 ? Math.round(((item.origSize - newSize) / item.origSize) * 100) : 0;
    $('compareTitle').textContent = item.name;
    $('compareStats').textContent = `${SnapStorage.formatBytes(item.origSize)} → ${SnapStorage.formatBytes(newSize)} (${pct >= 0 ? `-${pct}% saved` : `+${Math.abs(pct)}%`})`;
    $('baBeforeImg').src = item.img.src;
    $('baAfterImg').src = item.compUrl;
    $('baBeforeClip').style.clipPath = 'inset(0 50% 0 0)';
    $('baHandle').style.left = '50%';
    $('compareModal').style.display = 'flex';
    gsap.fromTo('.compare-dialog', { scale: 0.94, opacity: 0, y: 12 }, { scale: 1, opacity: 1, y: 0, duration: 0.24, ease: 'back.out(1.6)' });
  }

  function bindCompareSlider() {
    const stage = $('baStage');
    let sliding = false;
    const updateSplit = (clientX) => {
      const r = stage.getBoundingClientRect();
      const pct = Math.max(0, Math.min(100, ((clientX - r.left) / r.width) * 100));
      $('baBeforeClip').style.clipPath = `inset(0 ${100 - pct}% 0 0)`;
      $('baHandle').style.left = `${pct}%`;
    };
    stage.addEventListener('mousedown', (e) => {
      sliding = true;
      updateSplit(e.clientX);
    });
    window.addEventListener('mousemove', (e) => {
      if (sliding) updateSplit(e.clientX);
    });
    window.addEventListener('mouseup', () => (sliding = false));
    $('compareCloseBtn').addEventListener('click', () => ($('compareModal').style.display = 'none'));
    $('compareModal').addEventListener('click', (e) => {
      if (e.target === $('compareModal')) $('compareModal').style.display = 'none';
    });
  }

  function renderCompressList(animateCards = true) {
    const list = $('compList');
    list.innerHTML = '';
    const hasItems = compItems.length > 0;
    $('compDownloadAllBtn').style.display = hasItems ? 'inline-flex' : 'none';
    $('compClearBtn').style.display = hasItems ? 'inline-flex' : 'none';
    $('compSummary').style.display = hasItems ? 'flex' : 'none';

    let totalOrig = 0;
    let totalComp = 0;
    const ext = $('compFormat').value === 'image/webp' ? 'webp' : $('compFormat').value === 'image/jpeg' ? 'jpg' : 'png';

    compItems.forEach((item) => {
      totalOrig += item.origSize;
      totalComp += item.compBlob ? item.compBlob.size : item.origSize;
      const newSize = item.compBlob ? item.compBlob.size : item.origSize;
      const pct = item.origSize > 0 ? Math.round(((item.origSize - newSize) / item.origSize) * 100) : 0;

      const card = document.createElement('div');
      card.className = 'comp-card';
      card.innerHTML = `
        <div class="comp-thumb"><img src="${item.compUrl || item.img.src}" alt="" /></div>
        <div class="comp-info">
          <div class="comp-name" title="${item.name}">${item.name}</div>
          <div class="comp-stats">
            <span>${SnapStorage.formatBytes(item.origSize)} → <strong>${SnapStorage.formatBytes(newSize)}</strong></span>
            <span class="${pct >= 0 ? 'saved' : 'larger'}">${pct >= 0 ? `-${pct}% saved` : `+${Math.abs(pct)}% larger`}</span>
          </div>
          <div class="comp-stats"><span>${item.compW} × ${item.compH} px • ${ext.toUpperCase()}</span></div>
          <div class="comp-actions">
            <button class="primary comp-dl-btn">Download</button>
            <button class="comp-cmp-btn">Compare</button>
            <button class="del comp-del-btn">✕</button>
          </div>
        </div>
      `;
      card.querySelector('.comp-dl-btn').addEventListener('click', () => {
        if (!item.compUrl) return;
        const filename = `${cleanFileBase(item.name)}-compressed.${ext}`;
        safeDownload(item.compUrl, filename);
      });
      card.querySelector('.comp-cmp-btn').addEventListener('click', () => openCompareModal(item));
      card.querySelector('.comp-del-btn').addEventListener('click', () => {
        const idx = compItems.findIndex((x) => x.id === item.id);
        if (idx !== -1) {
          if (item.compUrl) URL.revokeObjectURL(item.compUrl);
          compItems.splice(idx, 1);
          gsap.to(card, { scale: 0.92, opacity: 0, duration: 0.18, onComplete: () => renderCompressList(false) });
        }
      });
      list.appendChild(card);
    });

    if (hasItems) {
      const totalPct = totalOrig > 0 ? Math.round(((totalOrig - totalComp) / totalOrig) * 100) : 0;
      $('compTotalSaved').textContent = totalPct >= 0 ? `${totalPct}% saved` : `+${Math.abs(totalPct)}% larger`;
      $('compTotalBytes').textContent = `${SnapStorage.formatBytes(totalOrig)} → ${SnapStorage.formatBytes(totalComp)}`;
      if (animateCards) gsap.from('.comp-card', { y: 12, opacity: 0, duration: 0.28, stagger: 0.04, ease: 'power2.out' });
    }
  }

  async function addFilesToCompressor(fileList) {
    const files = Array.from(fileList || []).filter((f) => f.type.startsWith('image/'));
    if (files.length === 0) return;
    for (const file of files) {
      const dataUrl = await new Promise((resolve) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.readAsDataURL(file);
      });
      const img = await loadImage(dataUrl);
      const item = {
        id: `cmp_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        name: file.name,
        img,
        origSize: file.size,
        origW: img.width,
        origH: img.height,
        compBlob: null,
        compUrl: '',
        compW: img.width,
        compH: img.height
      };
      await compressOne(item);
      compItems.unshift(item);
    }
    renderCompressList(true);
    showToast(`Compressed ${files.length} image${files.length > 1 ? 's' : ''}`);
  }

  async function sendCurrentCaptureToCompressor() {
    if (!mainCanvas.width || !mainCanvas.height) return showToast('No capture loaded yet', 'error');
    const comp = buildCompositeCanvas();
    const blob = await canvasToBlob(comp, 'image/png', 1);
    const dataUrl = comp.toDataURL('image/png');
    const img = await loadImage(dataUrl);
    const item = {
      id: `cmp_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      name: `${$('captureTitleInput').value.trim() || currentTitle || 'capture'}.png`,
      img,
      origSize: blob.size,
      origW: img.width,
      origH: img.height,
      compBlob: null,
      compUrl: '',
      compW: img.width,
      compH: img.height
    };
    await compressOne(item);
    compItems.unshift(item);
    switchView('compress');
    showToast('Ready to compress!');
  }

  function bindCompressEvents() {
    const dz = $('compDropZone');
    const fi = $('compFileInput');
    dz.addEventListener('click', () => fi.click());
    fi.addEventListener('change', (e) => {
      addFilesToCompressor(e.target.files);
      fi.value = '';
    });
    dz.addEventListener('dragover', (e) => { e.preventDefault(); dz.classList.add('dragover'); });
    dz.addEventListener('dragleave', () => dz.classList.remove('dragover'));
    dz.addEventListener('drop', (e) => {
      e.preventDefault();
      dz.classList.remove('dragover');
      addFilesToCompressor(e.dataTransfer.files);
    });
    let qTimer = null;
    const applyQualityValue = (raw) => {
      const val = Math.max(5, Math.min(100, Number(raw) || 78));
      $('compQuality').value = val;
      $('compQualityNum').value = val;
      clearTimeout(qTimer);
      qTimer = setTimeout(() => { if (compItems.length > 0) recompressAll(); }, 110);
    };
    $('compQuality').addEventListener('input', (e) => applyQualityValue(e.target.value));
    $('compQualityNum').addEventListener('input', (e) => applyQualityValue(e.target.value));

    const applyTargetKb = async () => {
      const targetKb = Number($('compTargetKb').value);
      if (!targetKb || targetKb < 10) return showToast('Enter target size in KB (e.g. 200)', 'error');
      if (compItems.length === 0) return showToast('Add an image first', 'error');
      if ($('compFormat').value === 'image/png') {
        $('compFormat').value = 'image/webp';
        showToast('Switched to WebP to hit target size');
      }
      const targetBytes = targetKb * 1024;
      const mime = $('compFormat').value;
      const maxW = Number($('compMaxWidth').value) || 0;

      // Binary search best quality for the first item to hit <= targetBytes
      const item = compItems[0];
      let outW = item.origW;
      let outH = item.origH;
      if (maxW > 0 && outW > maxW) {
        const ratio = maxW / outW;
        outW = maxW;
        outH = Math.round(outH * ratio);
      }
      const c = document.createElement('canvas');
      c.width = outW;
      c.height = outH;
      const ctx = c.getContext('2d');
      if (mime === 'image/jpeg') {
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, outW, outH);
      }
      ctx.drawImage(item.img, 0, 0, outW, outH);

      let lo = 0.05;
      let hi = 0.98;
      let bestQ = 0.05;
      for (let i = 0; i < 8; i++) {
        const mid = (lo + hi) / 2;
        const blob = await canvasToBlob(c, mime, mid);
        if (blob.size <= targetBytes) {
          bestQ = mid;
          lo = mid;
        } else {
          hi = mid;
        }
      }
      const pctQ = Math.max(5, Math.min(100, Math.round(bestQ * 100)));
      $('compQuality').value = pctQ;
      $('compQualityNum').value = pctQ;
      await recompressAll();
      showToast(`Auto-tuned quality to ${pctQ}% (~${targetKb} KB target)`);
    };

    $('compTargetApplyBtn').addEventListener('click', applyTargetKb);
    $('compTargetKb').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') applyTargetKb();
    });
    $('compFormat').addEventListener('change', () => { if (compItems.length > 0) recompressAll(); });
    $('compMaxWidth').addEventListener('change', () => { if (compItems.length > 0) recompressAll(); });
    $('compUseCaptureBtn').addEventListener('click', sendCurrentCaptureToCompressor);
    $('sendCompressBtn').addEventListener('click', sendCurrentCaptureToCompressor);
    $('compDownloadAllBtn').addEventListener('click', () => {
      const ext = $('compFormat').value === 'image/webp' ? 'webp' : $('compFormat').value === 'image/jpeg' ? 'jpg' : 'png';
      compItems.forEach((item, idx) => {
        setTimeout(() => {
          safeDownload(item.compUrl, `${cleanFileBase(item.name)}-compressed.${ext}`);
        }, idx * 180);
      });
      showToast(`Downloading ${compItems.length} compressed files`);
    });
    $('compClearBtn').addEventListener('click', () => {
      compItems.forEach((i) => i.compUrl && URL.revokeObjectURL(i.compUrl));
      compItems.length = 0;
      renderCompressList(false);
    });
    bindCompareSlider();
  }

  // Settings View
  function populateSettings() {
    $('setFormat').value = settings.format;
    $('setQuality').value = Math.round((settings.quality || 0.92) * 100);
    $('setQualityLabel').textContent = `${$('setQuality').value}%`;
    $('setPdfSize').value = settings.pdfPageSize || 'auto';
    animateSwitch($('setPdfFooter'), settings.pdfFooter !== false, true);
    $('setTemplate').value = settings.filenameTemplate || '{title}_{date}_{time}';
    if ($('setSubfolder')) $('setSubfolder').value = settings.downloadSubfolder || '';
    $('filenamePreview').textContent = SnapStorage.formatFilename($('setTemplate').value, 'my-page', settings.format === 'jpeg' ? 'jpg' : settings.format);
    $('setScrollDelay').value = settings.scrollDelay || 480;
    document.querySelectorAll('#speedPresets .fp-pill').forEach((p) => {
      p.classList.toggle('active', Number(p.dataset.delay) === Number(settings.scrollDelay || 480));
    });
    updateStorageMeter();
    $('setTheme').value = settings.theme || 'dark';
    animateSwitch($('setHideSticky'), settings.hideSticky, true);
    animateSwitch($('setHideScrollbars'), settings.hideScrollbars, true);
    animateSwitch($('setSaveHistory'), settings.saveHistory, true);
    animateSwitch($('setSaveUrl'), settings.savePageUrl, true);
    animateSwitch($('setAutoBlur'), Boolean(settings.autoBlur), true);
    animateSwitch($('setWatermarkEnabled'), Boolean(settings.watermarkEnabled), true);
    $('setWatermarkText').value = settings.watermarkText || 'SnapScroll';
    $('setWatermarkPos').value = settings.watermarkPos || 'bottom-right';
    const wmOp = Math.round((settings.watermarkOpacity ?? 0.45) * 100);
    $('setWatermarkOpacity').value = wmOp;
    $('setWatermarkOpacityVal').textContent = `${wmOp}%`;
  }

  async function updateStorageMeter() {
    const el = $('storageMeterText');
    if (!el) return;
    try {
      const items = await SnapStorage.listCaptures();
      const totalBytes = items.reduce((sum, i) => sum + (i.size || 0), 0);
      el.textContent = `${items.length} capture${items.length === 1 ? '' : 's'} • ${SnapStorage.formatBytes(totalBytes)} local`;
    } catch {
      el.textContent = 'Unavailable';
    }
  }

  function bindSettingsEvents() {
    const sync = async (partial) => {
      settings = await SnapStorage.saveSettings(partial);
      $('downloadLabel').textContent = `Export ${settings.format.toUpperCase()}`;
      $('filenamePreview').textContent = SnapStorage.formatFilename(settings.filenameTemplate, 'my-page', settings.format === 'jpeg' ? 'jpg' : settings.format);
    };
    $('setFormat').addEventListener('change', (e) => sync({ format: e.target.value }));
    $('setQuality').addEventListener('input', (e) => {
      $('setQualityLabel').textContent = `${e.target.value}%`;
      sync({ quality: Number(e.target.value) / 100 });
    });
    $('setPdfSize').addEventListener('change', (e) => sync({ pdfPageSize: e.target.value }));
    $('setTemplate').addEventListener('input', (e) => sync({ filenameTemplate: e.target.value }));
    if ($('setSubfolder')) {
      $('setSubfolder').addEventListener('input', (e) => sync({ downloadSubfolder: e.target.value }));
    }
    $('setScrollDelay').addEventListener('change', (e) => sync({ scrollDelay: Math.max(250, Number(e.target.value) || 480) }));
    document.querySelectorAll('#speedPresets .fp-pill').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const d = Number(btn.dataset.delay);
        $('setScrollDelay').value = d;
        document.querySelectorAll('#speedPresets .fp-pill').forEach((p) => p.classList.toggle('active', p === btn));
        await sync({ scrollDelay: d });
        showToast(`Scroll speed: ${btn.textContent} (${d}ms)`);
      });
    });
    $('settingsClearStorageBtn').addEventListener('click', async () => {
      if (!confirm('Delete all locally saved captures to free space?')) return;
      await SnapStorage.clearAllCaptures();
      updateStorageMeter();
      showToast('Local storage cleared!');
    });
    const openStBtn = $('settingsOpenStorageBtn');
    if (openStBtn) openStBtn.addEventListener('click', () => switchView('storage'));

    // 2026 Dual-Sidebar Settings Navigation
    document.querySelectorAll('#settingsNav .sn-item').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('#settingsNav .sn-item').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        const targetId = btn.dataset.sec;
        document.querySelectorAll('#view-settings .settings-panel').forEach((p) => {
          if (p.id === targetId) {
            p.style.display = 'block';
            gsap.fromTo(p, { opacity: 0, y: 8 }, { opacity: 1, y: 0, duration: 0.22, ease: 'power2.out' });
          } else {
            p.style.display = 'none';
          }
        });
      });
    });
    $('setTheme').addEventListener('change', (e) => {
      setTheme(e.target.value);
      sync({ theme: e.target.value });
    });
    const toggleBind = (id, key) => {
      $(id).addEventListener('click', async () => {
        const next = !settings[key];
        animateSwitch($(id), next);
        await sync({ [key]: next });
      });
    };
    toggleBind('setHideSticky', 'hideSticky');
    toggleBind('setHideScrollbars', 'hideScrollbars');
    toggleBind('setSaveHistory', 'saveHistory');
    toggleBind('setSaveUrl', 'savePageUrl');
    toggleBind('setAutoBlur', 'autoBlur');
    toggleBind('setPdfFooter', 'pdfFooter');
    toggleBind('setWatermarkEnabled', 'watermarkEnabled');
    $('setWatermarkText').addEventListener('input', (e) => sync({ watermarkText: e.target.value }));
    $('setWatermarkPos').addEventListener('change', (e) => sync({ watermarkPos: e.target.value }));
    $('setWatermarkOpacity').addEventListener('input', (e) => {
      $('setWatermarkOpacityVal').textContent = `${e.target.value}%`;
      sync({ watermarkOpacity: Number(e.target.value) / 100 });
    });
    const scBtn = $('openShortcutsBtn');
    if (scBtn) {
      scBtn.addEventListener('click', () => chrome.tabs.create({ url: 'chrome://extensions/shortcuts' }));
    }

    // Manual GitHub Release Update Check (runs ONLY when user clicks — zero background tracking!)
    const curVer = chrome.runtime.getManifest().version || '1.0.0';
    if ($('installedVersion')) $('installedVersion').textContent = `v${curVer}`;

    const isNewerVersion = (latest, current) => {
      const a = String(latest).replace(/^v/i, '').split('.').map(Number);
      const b = String(current).replace(/^v/i, '').split('.').map(Number);
      for (let i = 0; i < 3; i++) {
        if ((a[i] || 0) > (b[i] || 0)) return true;
        if ((a[i] || 0) < (b[i] || 0)) return false;
      }
      return false;
    };

    const setUpdateModalProgress = (pct, title, sub, state = 'loading') => {
      const modal = $('updateModal');
      modal.style.display = 'flex';
      const icon = $('updIcon');
      icon.className = 'upd-icon';
      if (state === 'ok') {
        gsap.killTweensOf(icon);
        gsap.set(icon, { rotation: 0 });
        icon.classList.add('ok');
        icon.textContent = '✓';
      } else if (state === 'err') {
        gsap.killTweensOf(icon);
        gsap.set(icon, { rotation: 0 });
        icon.classList.add('err');
        icon.textContent = '↺';
      } else {
        icon.textContent = '↻';
        gsap.to(icon, { rotation: 360, duration: 1, repeat: -1, ease: 'none' });
      }
      if (title) $('updTitle').textContent = title;
      if (sub) $('updSub').textContent = sub;
      $('updPct').textContent = `${Math.round(pct)}%`;
      gsap.to($('updFill'), { width: `${Math.max(0, Math.min(100, pct))}%`, duration: 0.25, ease: 'power2.out' });
    };

    const runGuidedUpdate = async (latestTag, zipUrl) => {
      const modal = $('updateModal');
      $('updActions').style.display = 'none';
      modal.style.display = 'flex';
      gsap.fromTo('.update-dialog', { scale: 0.92, opacity: 0, y: 12 }, { scale: 1, opacity: 1, y: 0, duration: 0.24, ease: 'back.out(1.7)' });

      // Step 1: Backup current settings for safe rollback
      let backupSnapshot = null;
      try {
        setUpdateModalProgress(12, `Updating to ${latestTag}...`, 'Backing up your settings & preferences...');
        backupSnapshot = await SnapStorage.getSettings();
        await chrome.storage.local.set({ settingsBackup: { ts: Date.now(), settings: backupSnapshot } });

        // Step 2: Stream-download release ZIP with live % progress
        setUpdateModalProgress(24, `Downloading ${latestTag}...`, 'Fetching package from GitHub...');
        const dlResp = await fetch(zipUrl, { cache: 'no-store' });
        if (!dlResp.ok) throw new Error(`Download failed (HTTP ${dlResp.status})`);

        const total = Number(dlResp.headers.get('content-length')) || 0;
        const reader = dlResp.body.getReader();
        const chunks = [];
        let received = 0;

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          chunks.push(value);
          received += value.length;
          const frac = total > 0 ? received / total : Math.min(0.9, received / 350000);
          const pct = 24 + Math.round(frac * 62);
          setUpdateModalProgress(
            pct,
            `Downloading ${latestTag}...`,
            `${SnapStorage.formatBytes(received)} received${total ? ` of ${SnapStorage.formatBytes(total)}` : ''}...`
          );
        }

        // Step 3: Save ZIP safely to Downloads
        setUpdateModalProgress(92, 'Saving update package...', 'Finishing up...');
        const blob = new Blob(chunks, { type: 'application/zip' });
        const blobUrl = URL.createObjectURL(blob);
        safeDownload(blobUrl, `SnapScroll-${cleanFileBase(latestTag)}.zip`);
        setTimeout(() => URL.revokeObjectURL(blobUrl), 8000);

        setUpdateModalProgress(
          100,
          `${latestTag} Ready!`,
          'ZIP downloaded! Extract & replace your SnapScroll folder, then click Reload Extension below to refresh.',
          'ok'
        );
        $('updReloadBtn').style.display = 'inline-flex';
        $('updActions').style.display = 'flex';
      } catch (err) {
        // Automatic rollback of settings snapshot on failure
        if (backupSnapshot) {
          await SnapStorage.saveSettings(backupSnapshot).catch(() => {});
        }
        setUpdateModalProgress(
          0,
          'Update Failed — Rolled Back',
          `Safe rollback complete (your settings & data are untouched). Reason: ${err?.message || 'Network error'}`,
          'err'
        );
        $('updReloadBtn').style.display = 'none';
        $('updActions').style.display = 'flex';
      }
    };

    if ($('updCloseBtn')) {
      $('updCloseBtn').addEventListener('click', () => {
        gsap.killTweensOf($('updIcon'));
        $('updateModal').style.display = 'none';
      });
    }
    if ($('updReloadBtn')) {
      $('updReloadBtn').addEventListener('click', () => {
        chrome.runtime.reload();
      });
    }

    const updBtn = $('checkUpdateBtn');
    if (updBtn) {
      updBtn.addEventListener('click', async () => {
        const statusEl = $('updateStatusText');
        const linkEl = $('downloadUpdateLink');
        updBtn.disabled = true;
        updBtn.textContent = 'Checking...';
        statusEl.textContent = 'Checking GitHub Releases...';
        linkEl.style.display = 'none';
        try {
          let latest = null;
          let downloadUrl = 'https://github.com/rayyandev-git/snap-scroll/releases/latest';
          let zipUrl = 'https://github.com/rayyandev-git/snap-scroll/archive/refs/heads/main.zip';
          let lastErr = '';

          // 1) Try published GitHub Releases
          try {
            const resp = await fetch('https://api.github.com/repos/rayyandev-git/snap-scroll/releases/latest', {
              cache: 'no-store',
              headers: { Accept: 'application/vnd.github+json' }
            });
            if (resp.ok) {
              const data = await resp.json();
              latest = data.tag_name || data.name;
              downloadUrl = data.html_url || downloadUrl;
              zipUrl = data.zipball_url || `https://github.com/rayyandev-git/snap-scroll/archive/refs/tags/${encodeURIComponent(latest)}.zip`;
            } else if (resp.status !== 404) {
              lastErr = `GitHub API HTTP ${resp.status}`;
            }
          } catch (e) {
            lastErr = e?.message || 'Network error';
          }

          // 2) Fallback to git tags if no published Release
          if (!latest) {
            try {
              const tResp = await fetch('https://api.github.com/repos/rayyandev-git/snap-scroll/tags?per_page=10', {
                cache: 'no-store',
                headers: { Accept: 'application/vnd.github+json' }
              });
              if (tResp.ok) {
                const tags = await tResp.json();
                if (Array.isArray(tags) && tags.length > 0) {
                  latest = tags
                    .map((t) => t.name)
                    .sort((a, b) => (isNewerVersion(a, b) ? -1 : isNewerVersion(b, a) ? 1 : 0))[0];
                  downloadUrl = `https://github.com/rayyandev-git/snap-scroll/archive/refs/tags/${encodeURIComponent(latest)}.zip`;
                  zipUrl = downloadUrl;
                }
              }
            } catch {}
          }

          // 3) Rate-limit-free fallback: raw manifest.json on main branch
          if (!latest) {
            try {
              const rResp = await fetch('https://raw.githubusercontent.com/rayyandev-git/snap-scroll/main/manifest.json', {
                cache: 'no-store'
              });
              if (rResp.ok) {
                const rawManifest = await rResp.json();
                if (rawManifest?.version) {
                  latest = `v${rawManifest.version}`;
                  downloadUrl = 'https://github.com/rayyandev-git/snap-scroll/archive/refs/heads/main.zip';
                  zipUrl = downloadUrl;
                }
              }
            } catch (e) {
              if (!lastErr) lastErr = e?.message || 'Offline';
            }
          }

          if (!latest) {
            statusEl.textContent = lastErr ? `Could not check (${lastErr}).` : `You're on v${curVer} (no releases found).`;
            linkEl.href = 'https://github.com/rayyandev-git/snap-scroll';
            linkEl.textContent = 'Open GitHub Repo →';
            linkEl.style.display = 'inline-flex';
            return;
          }

          if (isNewerVersion(latest, curVer)) {
            statusEl.textContent = `Update ${latest} available!`;
            linkEl.href = '#';
            linkEl.textContent = `Update to ${latest} (with progress) →`;
            linkEl.style.display = 'inline-flex';
            linkEl.onclick = (ev) => {
              ev.preventDefault();
              runGuidedUpdate(latest, zipUrl);
            };
            showToast(`Update ${latest} available!`);
          } else {
            statusEl.textContent = `You are up to date (v${curVer}).`;
            showToast('Already on the latest version!');
          }
        } catch {
          statusEl.textContent = 'Could not check right now (offline or rate-limited).';
          showToast('Update check failed', 'error');
        } finally {
          updBtn.disabled = false;
          updBtn.textContent = 'Check for Updates';
        }
      });
    }
  }

  function bindKeyboard() {
    window.addEventListener('keydown', (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        openCommandPalette();
        return;
      }
      if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA' || e.target.tagName === 'SELECT') return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !e.shiftKey) {
        e.preventDefault();
        doUndo();
      } else if ((e.ctrlKey || e.metaKey) && (e.key.toLowerCase() === 'y' || (e.shiftKey && e.key.toLowerCase() === 'z'))) {
        e.preventDefault();
        doRedo();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'd' && selectedId && currentView === 'editor') {
        e.preventDefault();
        duplicateSelected();
      } else if ((e.key === 'Delete' || e.key === 'Backspace') && selectedId && currentView === 'editor') {
        e.preventDefault();
        pushUndo();
        const wasStep = annotations.find((a) => a.id === selectedId)?.type === 'step';
        annotations = annotations.filter((a) => a.id !== selectedId);
        if (wasStep) renumberSteps();
        selectedId = null;
        updateShapeBar();
        renderOverlay();
        saveCurrentToHistory();
        showToast(wasStep ? 'Step deleted & renumbered' : 'Shape deleted');
      } else if (e.key === 'Escape' && currentView === 'editor' && activeTool === 'sticker') {
        setTool('select');
      } else if (activeTool === 'sticker' && currentView === 'editor' && /^[1-8]$/.test(e.key)) {
        const btns = Array.from(document.querySelectorAll('#stickerPicker .st-btn'));
        const idx = Number(e.key) - 1;
        if (btns[idx]) {
          activeSticker = btns[idx].dataset.emoji;
          btns.forEach((b, i) => b.classList.toggle('active', i === idx));
          showToast(`Sticker ${activeSticker} (${e.key})`);
        }
      } else if (currentView === 'editor') {
        const map = { s: 'select', v: 'pan', c: 'crop', a: 'arrow', r: 'rect', o: 'ellipse', p: 'pen', h: 'highlight', b: 'blur', m: 'spotlight', t: 'text', n: 'step', e: 'sticker', l: 'magnifier', u: 'measure', i: 'eyedropper', x: 'copytext' };
        const t = map[e.key.toLowerCase()];
        if (t) setTool(t);
      }
    });
  }

  // =========================
  // Image Details / Inspector View + Bottom Filmstrip
  // =========================
  let activeDetailRecord = null;

  function buildMetaObject(rec) {
    return rec.meta && typeof rec.meta === 'object'
      ? rec.meta
      : {
          id: rec.id,
          title: rec.title || 'Untitled',
          tag: rec.tag || 'Other',
          dimensions: { width: rec.width || 0, height: rec.height || 0 },
          sizeBytes: rec.size || 0,
          sourceUrl: rec.url || null,
          capturedAt: new Date(rec.createdAt || Date.now()).toISOString(),
          notes: ''
        };
  }

  function updateFilmstripArrows() {
    const strip = $('detailFilmstrip');
    const prev = $('dfPrevBtn');
    const next = $('dfNextBtn');
    if (!strip || !prev || !next) return;
    const maxScroll = Math.max(0, strip.scrollWidth - strip.clientWidth);
    prev.disabled = strip.scrollLeft <= 2;
    next.disabled = strip.scrollLeft >= maxScroll - 2;
    prev.style.display = maxScroll <= 2 ? 'none' : 'grid';
    next.style.display = maxScroll <= 2 ? 'none' : 'grid';
  }

  async function renderDetailFilmstrip(activeId) {
    const strip = $('detailFilmstrip');
    const items = await SnapStorage.listCaptures();
    $('detailFilmstripCount').textContent = `${items.length} image${items.length === 1 ? '' : 's'}`;
    strip.innerHTML = '';
    items.forEach((it) => {
      const el = document.createElement('div');
      el.className = `df-item${it.id === activeId ? ' active' : ''}`;
      el.innerHTML = `<img src="${it.thumbnail || it.dataUrl}" loading="lazy" alt="" /><span>${it.title || 'Untitled'}</span>`;
      el.addEventListener('click', () => openDetailView(it.id));
      strip.appendChild(el);
    });
    requestAnimationFrame(updateFilmstripArrows);
  }

  async function openDetailView(id) {
    const rec = await SnapStorage.getCapture(id);
    if (!rec) return showToast('Capture not found', 'error');
    activeDetailRecord = rec;

    $('detailPreviewImg').src = rec.dataUrl || rec.thumbnail;
    $('detailTitleInput').value = rec.title || 'Untitled';
    $('detailTagSelect').value = rec.tag || 'Other';
    $('detailDims').textContent = `${rec.width || 0} × ${rec.height || 0} px`;
    $('detailSize').textContent = SnapStorage.formatBytes(rec.size || 0);
    $('detailDate').textContent = new Date(rec.createdAt || Date.now()).toLocaleString();

    const urlBox = $('detailUrlBox');
    if (rec.url && /^https?:\/\//i.test(rec.url)) {
      urlBox.innerHTML = `<a href="${rec.url}" target="_blank" rel="noopener">${rec.url}</a>`;
    } else if (rec.url) {
      urlBox.textContent = rec.url;
    } else {
      urlBox.innerHTML = '<span class="di-url-empty">Not saved (Privacy Mode ON)</span>';
    }

    $('detailMetaJson').value = JSON.stringify(buildMetaObject(rec), null, 2);
    $('detailJsonStatus').textContent = 'Valid JSON';
    $('detailJsonStatus').classList.remove('invalid');

    switchView('detail');
    renderDetailFilmstrip(rec.id);
  }

  function bindDetailEvents() {
    const strip = $('detailFilmstrip');
    const scrollStripBy = (dir) => {
      if (!strip) return;
      const step = Math.max(320, Math.round(strip.clientWidth * 0.72));
      const maxScroll = Math.max(0, strip.scrollWidth - strip.clientWidth);
      const target = Math.max(0, Math.min(maxScroll, strip.scrollLeft + dir * step));
      gsap.to(strip, {
        scrollLeft: target,
        duration: 0.34,
        ease: 'power2.out',
        onUpdate: updateFilmstripArrows,
        onComplete: updateFilmstripArrows
      });
    };
    $('dfPrevBtn')?.addEventListener('click', () => scrollStripBy(-1));
    $('dfNextBtn')?.addEventListener('click', () => scrollStripBy(1));
    strip?.addEventListener('scroll', updateFilmstripArrows, { passive: true });
    window.addEventListener('resize', updateFilmstripArrows);
    $('detailBackBtn').addEventListener('click', () => switchView('history'));

    $('detailMetaJson').addEventListener('input', () => {
      const st = $('detailJsonStatus');
      try {
        JSON.parse($('detailMetaJson').value);
        st.textContent = 'Valid JSON';
        st.classList.remove('invalid');
      } catch (e) {
        st.textContent = `Invalid JSON: ${e.message}`;
        st.classList.add('invalid');
      }
    });

    $('detailFormatJsonBtn').addEventListener('click', () => {
      try {
        const parsed = JSON.parse($('detailMetaJson').value);
        $('detailMetaJson').value = JSON.stringify(parsed, null, 2);
        $('detailJsonStatus').textContent = 'Formatted JSON';
        $('detailJsonStatus').classList.remove('invalid');
      } catch {
        showToast('Fix JSON syntax first', 'error');
      }
    });

    $('detailCopyJsonBtn').addEventListener('click', () => {
      navigator.clipboard?.writeText($('detailMetaJson').value).catch(() => {});
      showToast('Copied metadata JSON');
    });

    $('detailSaveBtn').addEventListener('click', async () => {
      if (!activeDetailRecord) return;
      let parsedMeta;
      try {
        parsedMeta = JSON.parse($('detailMetaJson').value);
      } catch {
        return showToast('Invalid JSON metadata — fix before saving', 'error');
      }
      activeDetailRecord.title = $('detailTitleInput').value.trim() || activeDetailRecord.title || 'Untitled';
      activeDetailRecord.tag = $('detailTagSelect').value || 'Other';
      activeDetailRecord.meta = {
        ...parsedMeta,
        title: activeDetailRecord.title,
        tag: activeDetailRecord.tag
      };
      $('detailMetaJson').value = JSON.stringify(activeDetailRecord.meta, null, 2);
      await SnapStorage.saveCapture(activeDetailRecord);
      renderDetailFilmstrip(activeDetailRecord.id);
      showToast('Details & metadata saved!');
    });

    $('detailEditBtn').addEventListener('click', async () => {
      if (!activeDetailRecord) return;
      currentCaptureId = activeDetailRecord.id;
      currentTitle = activeDetailRecord.title || 'Untitled';
      $('captureTitleInput').value = currentTitle;
      const img = await loadImage(activeDetailRecord.dataUrl);
      switchView('editor');
      setCanvasImage(img);
      requestAnimationFrame(() => fitToWidth());
    });

    $('detailCopyBtn').addEventListener('click', async () => {
      if (!activeDetailRecord?.dataUrl) return;
      try {
        const img = await loadImage(activeDetailRecord.dataUrl);
        const c = document.createElement('canvas');
        c.width = img.width;
        c.height = img.height;
        c.getContext('2d').drawImage(img, 0, 0);
        const blob = await new Promise((r) => c.toBlob(r, 'image/png'));
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
        showToast('Copied image to clipboard!');
      } catch {
        showToast('Copy failed — try Download PNG', 'error');
      }
    });

    $('detailDlPngBtn').addEventListener('click', () => {
      if (!activeDetailRecord?.dataUrl) return;
      const fname = SnapStorage.formatFilename(settings.filenameTemplate, activeDetailRecord.title, 'png');
      chrome.downloads.download({ url: activeDetailRecord.dataUrl, filename: fname, saveAs: false });
      showToast(`Saved ${fname}`);
    });

    $('detailDlPdfBtn').addEventListener('click', async () => {
      if (!activeDetailRecord?.dataUrl) return;
      const img = await loadImage(activeDetailRecord.dataUrl);
      const c = document.createElement('canvas');
      c.width = img.width;
      c.height = img.height;
      c.getContext('2d').drawImage(img, 0, 0);
      const blob = SnapPDF.generateFromCanvas(c, settings.pdfPageSize || 'a4', settings.quality || 0.92, {
        showFooter: settings.pdfFooter !== false,
        title: activeDetailRecord.title
      });
      const url = URL.createObjectURL(blob);
      const fname = SnapStorage.formatFilename(settings.filenameTemplate, activeDetailRecord.title, 'pdf');
      chrome.downloads.download({ url, filename: fname, saveAs: false }, () => setTimeout(() => URL.revokeObjectURL(url), 5000));
      showToast(`Exported ${fname}`);
    });

    $('detailDeleteBtn').addEventListener('click', async () => {
      if (!activeDetailRecord) return;
      if (!confirm('Delete this capture?')) return;
      await SnapStorage.deleteCapture(activeDetailRecord.id);
      activeDetailRecord = null;
      switchView('history');
      showToast('Capture deleted');
    });
  }

  // =========================
  // Dedicated Storage & Live Extension-Only Resource Monitor
  // =========================
  let storagePollTimer = null;

  function measureExtensionThreadLoad() {
    return new Promise((resolve) => {
      const start = performance.now();
      requestAnimationFrame(() => {
        const dt = performance.now() - start;
        // 16.6ms is ideal 60fps; lag above 16ms indicates active extension JS work
        const pct = Math.max(1, Math.min(100, Math.round(((dt - 8) / 48) * 100)));
        resolve({ ms: dt, pct });
      });
    });
  }

  async function refreshStorageDashboard() {
    const [captures, colors, tempCount, threadInfo] = await Promise.all([
      SnapStorage.listCaptures(),
      SnapStorage.getColorHistory(),
      SnapStorage.countTempSessions(),
      measureExtensionThreadLoad()
    ]);

    const capBytes = captures.reduce((s, c) => s + (c.size || 0), 0);
    const colorBytes = new Blob([JSON.stringify(colors)]).size;
    const settingsBytes = new Blob([JSON.stringify(settings || {})]).size;
    const totalBytes = capBytes + colorBytes + settingsBytes;

    let quotaBytes = 500 * 1024 * 1024; // fallback display cap
    if (navigator.storage?.estimate) {
      try {
        const est = await navigator.storage.estimate();
        if (est.quota) quotaBytes = est.quota;
      } catch {}
    }
    const quotaPct = Math.max(2, Math.min(100, Math.round((totalBytes / quotaBytes) * 100)));

    $('stTotalUsed').textContent = SnapStorage.formatBytes(totalBytes);
    $('stQuotaNote').textContent = `${captures.length} captures • ${SnapStorage.formatBytes(quotaBytes)} quota`;
    gsap.to($('stQuotaFill'), { width: `${quotaPct}%`, duration: 0.4, ease: 'power2.out' });

    // Extension JS RAM (Chromium performance.memory — ONLY this extension tab!)
    const mem = performance.memory;
    if (mem && mem.usedJSHeapSize) {
      const ramPct = Math.max(3, Math.min(100, Math.round((mem.usedJSHeapSize / mem.jsHeapSizeLimit) * 100)));
      $('stRamUsed').textContent = SnapStorage.formatBytes(mem.usedJSHeapSize);
      $('stRamNote').textContent = `of ${SnapStorage.formatBytes(mem.jsHeapSizeLimit)} JS heap`;
      gsap.to($('stRamFill'), { width: `${ramPct}%`, duration: 0.4, ease: 'power2.out' });
    } else {
      $('stRamUsed').textContent = 'N/A';
      $('stRamNote').textContent = 'Heap metric unavailable';
      gsap.to($('stRamFill'), { width: '0%', duration: 0.2 });
    }

    // Extension main-thread activity (zero OS permissions!)
    $('stCpuLoad').textContent = `${threadInfo.pct}%`;
    $('stCpuNote').textContent = `${threadInfo.ms.toFixed(1)} ms frame time (extension tab)`;
    gsap.to($('stCpuFill'), { width: `${threadInfo.pct}%`, duration: 0.35, ease: 'power2.out' });

    const totalItems = captures.length + colors.length + tempCount;
    $('stItemCount').textContent = String(totalItems);
    $('stItemBreak').textContent = `${captures.length} captures • ${colors.length} colors`;
    gsap.to($('stItemFill'), { width: `${Math.min(100, (captures.length / 30) * 100)}%`, duration: 0.35, ease: 'power2.out' });

    $('stCapCountSub').textContent = `${captures.length} capture${captures.length === 1 ? '' : 's'} (max 30)`;
    $('stCapBytes').textContent = SnapStorage.formatBytes(capBytes);
    $('stColorCountSub').textContent = `${colors.length} saved color${colors.length === 1 ? '' : 's'} (max 50)`;
    $('stColorBytes').textContent = SnapStorage.formatBytes(colorBytes);
    $('stTempSub').textContent = `${tempCount} temp session${tempCount === 1 ? '' : 's'}`;
    $('stTempCount').textContent = String(tempCount);
    $('stSettingsBytes').textContent = SnapStorage.formatBytes(settingsBytes);

    // Largest Captures list
    const topEl = $('stTopList');
    topEl.innerHTML = '';
    const sorted = [...captures].sort((a, b) => (b.size || 0) - (a.size || 0)).slice(0, 6);
    if (sorted.length === 0) {
      topEl.innerHTML = '<div style="color:var(--text-dim);font-size:12px;padding:12px 0">No captures stored yet.</div>';
    } else {
      sorted.forEach((it) => {
        const row = document.createElement('div');
        row.className = 'st-top-item';
        row.innerHTML = `
          <img src="${it.thumbnail || it.dataUrl}" loading="lazy" alt="" />
          <div class="st-top-meta">
            <strong>${it.title || 'Untitled'}</strong>
            <span>${SnapStorage.formatBytes(it.size || 0)} • ${it.width}×${it.height}</span>
          </div>
          <button class="btn ghost sm st-view-btn">Details</button>
          <button class="btn danger-ghost sm st-del-btn">✕</button>
        `;
        row.querySelector('.st-view-btn').addEventListener('click', () => openDetailView(it.id));
        row.querySelector('.st-del-btn').addEventListener('click', async () => {
          await SnapStorage.deleteCapture(it.id);
          refreshStorageDashboard();
          showToast('Deleted capture');
        });
        topEl.appendChild(row);
      });
    }
  }

  function startStoragePolling() {
    stopStoragePolling();
    storagePollTimer = setInterval(() => {
      if (currentView === 'storage') refreshStorageDashboard();
    }, 2500);
  }

  function stopStoragePolling() {
    if (storagePollTimer) {
      clearInterval(storagePollTimer);
      storagePollTimer = null;
    }
  }

  async function renderPrivacyAndRetentionControls() {
    const s = await SnapStorage.getSettings();
    if ($('retCapturesSelect')) $('retCapturesSelect').value = String(s.historyMaxCaptures || 30);
    if ($('retFocusDaysSelect')) $('retFocusDaysSelect').value = String(s.focusRetentionDays || 30);
    const listEl = $('excludeDomainsList');
    if (listEl && typeof SnapFocus !== 'undefined') {
      const cfg = await SnapFocus.getConfig();
      const domains = Array.isArray(cfg.excludedDomains) ? cfg.excludedDomains : [];
      listEl.innerHTML = '';
      if (domains.length === 0) {
        listEl.innerHTML = '<span class="st-sub-note" style="margin:0">No excluded domains — tracking applies everywhere.</span>';
      } else {
        domains.forEach((dom) => {
          const chip = document.createElement('span');
          chip.className = 'ex-chip';
          chip.innerHTML = `<span>${dom}</span><button type="button" title="Remove">×</button>`;
          chip.querySelector('button').addEventListener('click', async () => {
            const cur = await SnapFocus.getConfig();
            const next = (cur.excludedDomains || []).filter((d) => d !== dom);
            await SnapFocus.saveConfig({ excludedDomains: next });
            renderPrivacyAndRetentionControls();
            showToast(`Removed ${dom} from exclude list`);
          });
          listEl.appendChild(chip);
        });
      }
    }
  }

  function bindStorageEvents() {
    $('storageRefreshBtn').addEventListener('click', () => {
      refreshStorageDashboard();
      renderPrivacyAndRetentionControls();
      showToast('Metrics refreshed');
    });
    renderPrivacyAndRetentionControls().catch(() => {});

    // Backup Export (optional AES-GCM encryption)
    $('bkExportBtn')?.addEventListener('click', async () => {
      try {
        const includeCaptures = !!$('bkIncludeCaptures')?.checked;
        const pass = ($('bkPassphrase')?.value || '').trim();
        const raw = await SnapStorage.exportAllDataBundle({ includeCaptures });
        const payload = pass ? await SnapCrypto.encryptJson(raw, pass) : raw;
        const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        const d = new Date().toISOString().slice(0, 10);
        a.download = `snapscroll-backup-${d}${pass ? '-encrypted' : ''}.json`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1500);
        showToast(pass ? 'Encrypted backup exported!' : 'Backup exported!');
      } catch (err) {
        showToast(err?.message || 'Backup export failed', true);
      }
    });

    // Backup Import (auto-detects encrypted AES-GCM bundles)
    $('bkImportBtn')?.addEventListener('click', () => $('bkImportInput')?.click());
    $('bkImportInput')?.addEventListener('change', async (e) => {
      const file = e.target.files?.[0];
      e.target.value = '';
      if (!file) return;
      try {
        const text = await file.text();
        let parsed = JSON.parse(text);
        if (SnapCrypto.isEncryptedBundle(parsed)) {
          const pass = ($('bkPassphrase')?.value || '').trim();
          if (!pass) {
            showToast('Enter passphrase in the box above first!', true);
            $('bkPassphrase')?.focus();
            return;
          }
          parsed = await SnapCrypto.decryptJson(parsed, pass);
        }
        const res = await SnapStorage.importAllDataBundle(parsed, 'merge');
        settings = await SnapStorage.getSettings();
        setTheme(settings.theme);
        refreshStorageDashboard();
        renderPrivacyAndRetentionControls();
        showToast(`Restored ${res.focusDaysRestored} focus days & ${res.capturesRestored} captures!`);
      } catch (err) {
        showToast(err?.message || 'Invalid backup file', true);
      }
    });

    // Total wipe (2-step confirm)
    $('bkWipeAllBtn')?.addEventListener('click', async () => {
      if (!confirm('Delete ALL SnapScroll data (captures, focus logs, colors & settings)?')) return;
      if (!confirm('This cannot be undone. Proceed with complete local cleanup?')) return;
      await SnapStorage.deleteAllExtensionData();
      settings = await SnapStorage.getSettings();
      refreshStorageDashboard();
      renderPrivacyAndRetentionControls();
      showToast('All local extension data deleted');
    });

    // Retention selectors
    $('retCapturesSelect')?.addEventListener('change', async (e) => {
      settings = await SnapStorage.saveSettings({ historyMaxCaptures: Number(e.target.value) || 30 });
      showToast(`History cap set to ${settings.historyMaxCaptures} captures`);
    });
    $('retFocusDaysSelect')?.addEventListener('change', async (e) => {
      const days = Number(e.target.value) || 30;
      settings = await SnapStorage.saveSettings({ focusRetentionDays: days });
      await SnapFocus.pruneOldDays(days);
      refreshStorageDashboard();
      showToast(`Focus retention set to ${days} days`);
    });

    // Privacy Mode: Exclude domains from Focus tracking
    $('excludeDomainForm')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const raw = ($('excludeDomainInput')?.value || '').trim().toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').split('/')[0];
      if (!raw || !raw.includes('.')) {
        showToast('Enter a valid domain (e.g. bank.com)', true);
        return;
      }
      const cfg = await SnapFocus.getConfig();
      const next = Array.from(new Set([...(cfg.excludedDomains || []), raw]));
      await SnapFocus.saveConfig({ excludedDomains: next });
      $('excludeDomainInput').value = '';
      renderPrivacyAndRetentionControls();
      showToast(`Privacy Mode: excluding ${raw}`);
    });
    const cleanTemps = async () => {
      await SnapStorage.clearAllTempSessions();
      refreshStorageDashboard();
      showToast('Cleaned temp sessions');
    };
    $('storageCleanTempBtn').addEventListener('click', cleanTemps);
    $('stCleanTempRowBtn').addEventListener('click', cleanTemps);
    $('stGoHistoryBtn').addEventListener('click', () => switchView('history'));
    $('stClearColorsBtn').addEventListener('click', async () => {
      await SnapStorage.clearColorHistory();
      refreshStorageDashboard();
      showToast('Color history cleared');
    });
    $('storageClearAllBtn').addEventListener('click', async () => {
      if (!confirm('Delete ALL locally saved captures?')) return;
      await SnapStorage.clearAllCaptures();
      refreshStorageDashboard();
      showToast('All captures cleared');
    });
  }

  // =========================
  // v1.3.0: Compact More Tools Menu, Command Palette (Ctrl+K) & JSON Backup
  // =========================
  function openCommandPalette() {
    const modal = $('cmdModal');
    const input = $('cmdInput');
    modal.style.display = 'flex';
    input.value = '';
    renderCmdList('');
    gsap.fromTo('.cmd-dialog', { y: -12, opacity: 0, scale: 0.97 }, { y: 0, opacity: 1, scale: 1, duration: 0.18, ease: 'power3.out' });
    setTimeout(() => input.focus(), 10);
  }

  function closeCommandPalette() {
    $('cmdModal').style.display = 'none';
  }

  const CMD_ACTIONS = [
    { label: 'Tool: Copy Text from Image (Option A)', key: 'X', run: () => { switchView('editor'); setTool('copytext'); } },
    { label: 'Tool: Select / Move / Rotate', key: 'S', run: () => { switchView('editor'); setTool('select'); } },
    { label: 'Tool: Blur / Redact (Unblurrable)', key: 'B', run: () => { switchView('editor'); setTool('blur'); } },
    { label: 'Tool: Magnifier Lens (2×)', key: 'L', run: () => { switchView('editor'); setTool('magnifier'); } },
    { label: 'Tool: Pixel Ruler / Measure', key: 'U', run: () => { switchView('editor'); setTool('measure'); } },
    { label: 'Tool: Color Eyedropper', key: 'I', run: () => { switchView('editor'); setTool('eyedropper'); } },
    { label: 'Tool: Spotlight Focus', key: 'M', run: () => { switchView('editor'); setTool('spotlight'); } },
    { label: 'Tool: Step Callouts (1, 2, 3)', key: 'N', run: () => { switchView('editor'); setTool('step'); } },
    { label: 'Tool: Inline Text Box', key: 'T', run: () => { switchView('editor'); setTool('text'); } },
    { label: 'Action: Add Logo / Image Overlay', key: '', run: () => { switchView('editor'); $('overlayImgInput').click(); } },
    { label: 'Action: Toggle Browser Mockup Frame', key: '', run: () => { switchView('editor'); $('frameToggleBtn').click(); } },
    { label: 'Action: Pin in Floating Window', key: '', run: () => { $('pinBtn').click(); } },
    { label: 'Export: PNG', key: '', run: () => exportAs('png') },
    { label: 'Export: PDF (A4 Multi-page)', key: '', run: () => exportAs('pdf-a4') },
    { label: 'Export: Instagram Carousel (4:5)', key: '', run: () => exportAs('carousel-4x5') },
    { label: 'Export: Copy Base64 Data URL', key: '', run: () => exportAs('copy-base64') },
    { label: 'Go to: History Gallery', key: '', run: () => switchView('history') },
    { label: 'Go to: Image Compressor', key: '', run: () => switchView('compress') },
    { label: 'Go to: Storage & Live Monitor', key: '', run: () => switchView('storage') },
    { label: 'Go to: Settings', key: '', run: () => switchView('settings') }
  ];

  function renderCmdList(query) {
    const list = $('cmdList');
    const q = query.trim().toLowerCase();
    const matches = q ? CMD_ACTIONS.filter((a) => a.label.toLowerCase().includes(q)) : CMD_ACTIONS;
    list.innerHTML = '';
    if (matches.length === 0) {
      list.innerHTML = '<div style="padding:14px;color:var(--text-dim);font-size:12.5px;text-align:center">No matching commands</div>';
      return;
    }
    matches.forEach((a, idx) => {
      const btn = document.createElement('button');
      btn.className = `cmd-item${idx === 0 ? ' active' : ''}`;
      btn.innerHTML = `<span>${a.label}</span>${a.key ? `<kbd>${a.key}</kbd>` : ''}`;
      btn.addEventListener('click', () => {
        closeCommandPalette();
        a.run();
      });
      list.appendChild(btn);
    });
  }

  function bindV130Features() {
    // Compact More Tools popover inside short left dock
    const moreBtn = $('moreToolsBtn');
    const moreMenu = $('moreToolsMenu');
    if (moreBtn && moreMenu) {
      moreBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        const r = moreBtn.getBoundingClientRect();
        const show = moreMenu.style.display === 'none';
        moreMenu.style.display = show ? 'flex' : 'none';
        if (show) {
          moreMenu.style.left = `${r.right + 12}px`;
          moreMenu.style.bottom = `${Math.max(18, window.innerHeight - r.bottom)}px`;
          moreMenu.style.top = 'auto';
          gsap.fromTo(moreMenu, { x: -8, opacity: 0, scale: 0.96 }, { x: 0, opacity: 1, scale: 1, duration: 0.18, ease: 'back.out(1.7)' });
        }
      });
      document.querySelectorAll('#moreToolsMenu [data-more-tool]').forEach((b) => {
        b.addEventListener('click', (e) => {
          e.stopPropagation();
          moreMenu.style.display = 'none';
          setTool(b.dataset.moreTool);
          showToast(TOOL_HINTS[b.dataset.moreTool] || 'Tool active');
        });
      });
      document.addEventListener('click', () => {
        moreMenu.style.display = 'none';
      });
    }

    // Command Palette (Ctrl+K)
    if ($('cmdPaletteBtn')) $('cmdPaletteBtn').addEventListener('click', openCommandPalette);
    if ($('cmdInput')) {
      $('cmdInput').addEventListener('input', (e) => renderCmdList(e.target.value));
      $('cmdInput').addEventListener('keydown', (e) => {
        if (e.key === 'Escape') closeCommandPalette();
        else if (e.key === 'Enter') {
          const first = $('cmdList').querySelector('.cmd-item');
          if (first) first.click();
        }
      });
    }
    if ($('cmdModal')) {
      $('cmdModal').addEventListener('click', (e) => {
        if (e.target === $('cmdModal')) closeCommandPalette();
      });
    }

    // Export / Import Settings & Color Palette Backup (JSON)
    if ($('exportBackupBtn')) {
      $('exportBackupBtn').addEventListener('click', async () => {
        const curSettings = await SnapStorage.getSettings();
        const colorHistory = await SnapStorage.getColorHistory();
        const payload = JSON.stringify({ app: 'SnapScroll', version: chrome.runtime.getManifest().version, exportedAt: new Date().toISOString(), settings: curSettings, colorHistory }, null, 2);
        const blob = new Blob([payload], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        safeDownload(url, `snapscroll-backup-${Date.now()}.json`);
        setTimeout(() => URL.revokeObjectURL(url), 4000);
      });
    }
    if ($('importBackupBtn') && $('importBackupInput')) {
      $('importBackupBtn').addEventListener('click', () => $('importBackupInput').click());
      $('importBackupInput').addEventListener('change', async (e) => {
        const file = e.target.files?.[0];
        e.target.value = '';
        if (!file) return;
        try {
          const parsed = JSON.parse(await file.text());
          if (parsed.settings && typeof parsed.settings === 'object') {
            settings = await SnapStorage.saveSettings(parsed.settings);
            setTheme(settings.theme);
            populateSettings();
          }
          if (Array.isArray(parsed.colorHistory)) {
            await chrome.storage.local.set({ colorHistory: parsed.colorHistory.slice(0, 50) });
          }
          showToast('Backup restored successfully!');
        } catch {
          showToast('Invalid backup JSON file', 'error');
        }
      });
    }
  }

  // =========================
  // v1.4.0: Opal / RescueTime Calm Focus Dashboard Logic
  // =========================
  const FOCUS_RING_CIRC = 2 * Math.PI * 46; // 289.03
  let focusPollTimer = null;
  let focusClockTimer = null;
  let focusDotTween = null;
  let focusLiveBaseSec = 0;
  let focusLiveSyncTs = Date.now();
  let focusLiveEnabled = true;
  let focusPeriodDays = 1;
  let pomoTimer = null;
  let pomoSecLeft = 25 * 60;
  let pomoMode = 'idle'; // 'idle' | 'work' | 'break'

  function updatePomoBtn() {
    const btn = $('pomoBtn');
    if (!btn) return;
    const m = String(Math.floor(pomoSecLeft / 60)).padStart(2, '0');
    const s = String(pomoSecLeft % 60).padStart(2, '0');
    if (pomoMode === 'idle') {
      btn.textContent = '🍅 25:00';
      btn.classList.remove('running');
    } else if (pomoMode === 'work') {
      btn.textContent = `🍅 ${m}:${s}`;
      btn.classList.add('running');
    } else {
      btn.textContent = `☕ ${m}:${s}`;
      btn.classList.add('running');
    }
  }

  function togglePomodoro() {
    if (pomoMode !== 'idle') {
      clearInterval(pomoTimer);
      pomoTimer = null;
      pomoMode = 'idle';
      pomoSecLeft = 25 * 60;
      updatePomoBtn();
      showToast('Pomodoro stopped');
      return;
    }
    pomoMode = 'work';
    pomoSecLeft = 25 * 60;
    updatePomoBtn();
    showToast('Focus session started (25m)');
    pomoTimer = setInterval(() => {
      pomoSecLeft = Math.max(0, pomoSecLeft - 1);
      updatePomoBtn();
      if (pomoSecLeft === 0) {
        if (pomoMode === 'work') {
          pomoMode = 'break';
          pomoSecLeft = 5 * 60;
          showToast('25m complete! Take a 5m break.');
        } else {
          clearInterval(pomoTimer);
          pomoTimer = null;
          pomoMode = 'idle';
          pomoSecLeft = 25 * 60;
          showToast('Break finished — ready for next sprint!');
        }
        updatePomoBtn();
      }
    }, 1000);
  }

  function formatFocusClock(totalSec) {
    const s = Math.max(0, Math.floor(totalSec || 0));
    const hrs = Math.floor(s / 3600);
    const mins = Math.floor((s % 3600) / 60);
    const secs = s % 60;
    const pad = (n) => String(n).padStart(2, '0');
    return `${pad(hrs)}:${pad(mins)}:${pad(secs)}`;
  }

  function updateFocusLiveClock() {
    const timerEl = $('focusLiveTimer');
    const pillEl = $('focusLivePill');
    const stateEl = $('focusLiveState');
    const dotEl = $('focusLiveDot');
    if (!timerEl || !pillEl || !stateEl) return;
    const elapsed = focusLiveEnabled ? Math.max(0, Math.floor((Date.now() - focusLiveSyncTs) / 1000)) : 0;
    timerEl.textContent = formatFocusClock(focusLiveBaseSec + elapsed);
    pillEl.classList.toggle('paused', !focusLiveEnabled);
    stateEl.textContent = focusLiveEnabled ? 'Live' : 'Paused';
    if (focusLiveEnabled) {
      if (!focusDotTween && dotEl) {
        focusDotTween = gsap.to(dotEl, { opacity: 0.35, duration: 0.85, repeat: -1, yoyo: true, ease: 'sine.inOut' });
      }
    } else if (focusDotTween) {
      focusDotTween.kill();
      focusDotTween = null;
      if (dotEl) gsap.set(dotEl, { opacity: 1 });
    }
  }

  function pingFocusTick() {
    return new Promise((resolve) => {
      try {
        chrome.runtime.sendMessage({ type: 'FOCUS_FORCE_TICK' }, () => {
          void chrome.runtime.lastError;
          resolve();
        });
      } catch {
        resolve();
      }
    });
  }

  async function refreshFocusDashboard(forceTick = false) {
    if (typeof SnapFocus === 'undefined') return;
    if (forceTick && focusPeriodDays === 1) await pingFocusTick();
    const [cfg, day] = await Promise.all([
      SnapFocus.getConfig(),
      focusPeriodDays > 1 && typeof SnapFocus.getPeriodStats === 'function'
        ? SnapFocus.getPeriodStats(focusPeriodDays)
        : SnapFocus.getDayData()
    ]);
    const { score, grade, cls } = SnapFocus.computeScore(day);

    // Sync live HH:MM:SS timer
    focusLiveBaseSec = (day.productiveSec || 0) + (day.neutralSec || 0) + (day.distractionSec || 0);
    focusLiveSyncTs = Date.now();
    focusLiveEnabled = !!cfg.enabled;
    updateFocusLiveClock();

    // Hero Score Ring (GSAP animated)
    const ring = $('focusRingFg');
    if (ring) {
      ring.setAttribute('class', `fr-fg ${cls}`);
      const offset = FOCUS_RING_CIRC * (1 - score / 100);
      gsap.to(ring, { strokeDashoffset: offset, duration: 0.45, ease: 'power2.out' });
    }
    if ($('focusScoreVal')) $('focusScoreVal').textContent = String(score);
    if ($('focusGradeVal')) $('focusGradeVal').textContent = grade;

    // Distribution Bar (Music counts as non-productive!)
    const p = day.productiveSec || 0;
    const n = day.neutralSec || 0;
    const m = day.musicSec || 0;
    const d = day.distractionSec || 0;
    const tot = Math.max(1, p + n + m + d);
    gsap.to($('fdProd'), { width: `${(p / tot) * 100}%`, duration: 0.4, ease: 'power2.out' });
    gsap.to($('fdNeut'), { width: `${(n / tot) * 100}%`, duration: 0.4, ease: 'power2.out' });
    if ($('fdMusic')) gsap.to($('fdMusic'), { width: `${(m / tot) * 100}%`, duration: 0.4, ease: 'power2.out' });
    gsap.to($('fdDist'), { width: `${(d / tot) * 100}%`, duration: 0.4, ease: 'power2.out' });
    $('flProd').textContent = SnapFocus.formatDuration(p);
    $('flNeut').textContent = SnapFocus.formatDuration(n);
    if ($('flMusic')) $('flMusic').textContent = SnapFocus.formatDuration(m);
    $('flDist').textContent = SnapFocus.formatDuration(d);

    // Daily Screen-Time Goal & Soft Distraction Alert
    const goalMin = (cfg.dailyGoalMinutes || 180) * focusPeriodDays;
    const totMin = Math.round((p + n + m + d) / 60);
    const goalPct = Math.min(100, Math.round((totMin / Math.max(1, goalMin)) * 100));
    if ($('focusGoalLabel')) {
      const pLbl = focusPeriodDays === 1 ? 'Daily' : focusPeriodDays === 7 ? 'Weekly' : 'Monthly';
      $('focusGoalLabel').textContent = `${pLbl} Goal: ${SnapFocus.formatDuration(p + n + m + d)} / ${SnapFocus.formatDuration(goalMin * 60)} (${goalPct}%)`;
    }
    if ($('focusGoalFill')) gsap.to($('focusGoalFill'), { width: `${goalPct}%`, duration: 0.35, ease: 'power2.out' });
    const distMin = Math.round((m + d) / 60);
    const alertMin = (cfg.distractionAlertMinutes || 30) * focusPeriodDays;
    if ($('focusAlertBadge')) {
      const showAlert = distMin >= alertMin;
      $('focusAlertBadge').style.display = showAlert ? 'inline-block' : 'none';
      if (showAlert) $('focusAlertBadge').textContent = `⚠ ${distMin}m non-productive`;
    }

    // Separate YouTube Ranking Card
    if (typeof SnapFocus.computeYouTubeRanking === 'function' && $('ytRankScore')) {
      const ytR = SnapFocus.computeYouTubeRanking(day);
      $('ytRankScore').textContent = String(ytR.score);
      $('ytRankGrade').textContent = ytR.grade;
      $('ytRankPill').className = `yt-rank-score-pill ${ytR.cls}`;
      const yTot = Math.max(1, ytR.totalSec);
      gsap.to($('ytSegProd'), { width: `${(ytR.productiveSec / yTot) * 100}%`, duration: 0.4, ease: 'power2.out' });
      gsap.to($('ytSegNeut'), { width: `${(ytR.neutralSec / yTot) * 100}%`, duration: 0.4, ease: 'power2.out' });
      gsap.to($('ytSegMusic'), { width: `${(ytR.musicSec / yTot) * 100}%`, duration: 0.4, ease: 'power2.out' });
      gsap.to($('ytSegDist'), { width: `${(ytR.distractionSec / yTot) * 100}%`, duration: 0.4, ease: 'power2.out' });
      $('ytLegProd').textContent = SnapFocus.formatDuration(ytR.productiveSec);
      $('ytLegNeut').textContent = SnapFocus.formatDuration(ytR.neutralSec);
      $('ytLegMusic').textContent = SnapFocus.formatDuration(ytR.musicSec);
      $('ytLegDist').textContent = SnapFocus.formatDuration(ytR.distractionSec);
    }

    // Toggle & Scope State
    $('focusToggleBtn').textContent = cfg.enabled ? 'Tracking ON' : 'Paused';
    $('focusToggleBtn').className = cfg.enabled ? 'btn primary sm' : 'btn ghost sm';
    document.querySelectorAll('#focusScopeSeg .scope-btn').forEach((b) => {
      b.classList.toggle('active', b.dataset.scope === cfg.scope);
    });

    // KPI Cards
    const reels = day.reelsCount || 0;
    const shorts = day.shortsCount || 0;
    const reelsLimit = cfg.reelsDailyLimit || 20;
    $('fReelsTotal').textContent = `${reels + shorts} / ${reelsLimit}`;
    $('fReelsBreak').textContent = `${reels} IG/TikTok • ${shorts} YT Shorts`;
    if ($('focusReelsLimitInput') && document.activeElement !== $('focusReelsLimitInput')) {
      $('focusReelsLimitInput').value = String(reelsLimit);
    }
    $('fChatTime').textContent = SnapFocus.formatDuration(day.chatSec || 0);
    $('fTabsRatio').textContent = `${day.activeTabs || 0} / ${day.inactiveTabs || 0}`;
    $('fSwitchesNote').textContent = `${day.switches || 0} domain switches today`;
    const ytLogs = day.youtubeLogs || [];
    $('fYtCount').textContent = String(ytLogs.length);
    const ytLong = ytLogs.filter((y) => y.kind === 'long').length;
    const ytShort = ytLogs.length - ytLong;
    $('fYtBreak').textContent = `${ytLong} long • ${ytShort} short`;

    // YouTube Watch Log (1-click category override: productive -> neutral -> music -> distraction)
    const ytEl = $('focusYtList');
    ytEl.innerHTML = '';
    if (ytLogs.length === 0) {
      ytEl.innerHTML = '<div class="fl-empty">No YouTube videos tracked yet today.</div>';
    } else {
      ytLogs.slice(0, 15).forEach((y) => {
        const pct = y.durationSec > 0 ? Math.min(100, Math.round(((y.watchedSec || 0) / y.durationSec) * 100)) : 0;
        const cat = y.category || 'neutral';
        const pillLbl = cat === 'distraction' ? 'timepass' : cat;
        const row = document.createElement('div');
        row.className = 'fl-row';
        row.innerHTML = `
          <div class="fl-main">
            <strong title="${y.title || ''}">${y.title || 'YouTube Video'}</strong>
            <small>${y.kind === 'short' ? 'Short' : 'Long'}${y.channel ? ` • ${y.channel}` : ''} • ${SnapFocus.formatDuration(y.watchedSec)}${y.durationSec ? ` / ${SnapFocus.formatDuration(y.durationSec)} (${pct}%)` : ''}</small>
            ${y.durationSec > 0 ? `<div class="fl-progress"><i style="width:${pct}%"></i></div>` : ''}
          </div>
          <button class="cat-pill ${cat}" title="Click to change category">${pillLbl}</button>
        `;
        row.querySelector('.cat-pill').addEventListener('click', async () => {
          const order = ['productive', 'neutral', 'music', 'distraction'];
          const next = order[(order.indexOf(cat) + 1) % order.length];
          const curDay = await SnapFocus.getDayData();
          const target = (curDay.youtubeLogs || []).find((x) => x.id === y.id);
          if (target) {
            target.category = next;
            await SnapFocus.saveDayData(curDay);
            refreshFocusDashboard(false);
            showToast(`Marked as ${next === 'distraction' ? 'timepass' : next}`);
          }
        });
        ytEl.appendChild(row);
      });
    }

    // Reels & Loops Log — ONE grouped row per Reel with clear "Watched N×" badge!
    const reelsEl = $('focusReelsList');
    if (reelsEl) {
      const rawLogs = day.reelLogs || [];
      // Merge defensively by reel ID so a repeated reel ALWAYS shows as 1 row
      const mergedMap = new Map();
      rawLogs.forEach((r) => {
        const key = `${r.platform || 'ig'}_${r.id}`;
        if (!mergedMap.has(key)) {
          mergedMap.set(key, {
            ...r,
            watchedSec: r.watchedSec || 0,
            replays: r.replays || 0,
            views: Math.max(1, r.views || 1)
          });
        } else {
          const prev = mergedMap.get(key);
          prev.watchedSec += r.watchedSec || 0;
          prev.replays += r.replays || 0;
          prev.views += Math.max(1, r.views || 1);
          prev.lastSeenTs = Math.max(prev.lastSeenTs || 0, r.lastSeenTs || 0);
          if (!prev.caption && r.caption) prev.caption = r.caption;
          if (!prev.durationSec && r.durationSec) prev.durationSec = r.durationSec;
        }
      });
      const rLogs = Array.from(mergedMap.values()).sort((a, b) => (b.lastSeenTs || 0) - (a.lastSeenTs || 0));

      reelsEl.innerHTML = '';
      if (rLogs.length === 0) {
        reelsEl.innerHTML = '<div class="fl-empty">No Reels or Shorts tracked yet today.</div>';
      } else {
        rLogs.slice(0, 20).forEach((r) => {
          const pMap = { instagram: ['IG', 'ig'], facebook: ['FB', 'fb'], tiktok: ['TT', 'tt'], youtube: ['YT', 'yt'] };
          const [pShort, pCls] = pMap[r.platform] || ['RL', ''];
          const totalPlays = Math.max(1, (r.views || 1) + (r.replays || 0));
          const rating = typeof SnapFocus.rateReelEntry === 'function' ? SnapFocus.rateReelEntry(r) : (r.rating || { label: 'Neutral', cls: 'neutral' });
          const cleanCap = r.caption || r.id.replace(/^(ig|fb|tt|yt)_/, '');
          const row = document.createElement('div');
          row.className = 'fl-row';
          row.innerHTML = `
            <div class="fl-main">
              <strong title="${cleanCap}"><span class="plat-badge ${pCls}">${pShort}</span>${cleanCap}<span class="reel-views-badge${totalPlays >= 2 ? ' multi' : ''}">${totalPlays}× watched</span></strong>
              <small>${SnapFocus.formatDuration(r.watchedSec || 0)}${r.durationSec ? ` / ${SnapFocus.formatDuration(r.durationSec)}` : ''} • ${SnapStorage.formatTimeAgo(r.lastSeenTs || r.firstSeenTs || Date.now())}</small>
            </div>
            <span class="cat-pill ${rating.cls}">${rating.label}</span>
          `;
          reelsEl.appendChild(row);
        });
      }
    }

    // Boredom & Switch Flow
    const transEl = $('focusTransList');
    const trans = day.transitions || [];
    transEl.innerHTML = '';
    if (trans.length === 0) {
      transEl.innerHTML = '<div class="fl-empty">No distraction switches yet — nice focus!</div>';
    } else {
      trans.slice(0, 8).forEach((t) => {
        const row = document.createElement('div');
        row.className = 'fl-row';
        row.innerHTML = `
          <div class="fl-main">
            <strong>${t.fromTitle || t.fromDomain} → ${t.toDomain}</strong>
            <small>Left after ${SnapFocus.formatDuration(t.watchedSec)} • ${SnapStorage.formatTimeAgo(t.ts)}</small>
          </div>
        `;
        transEl.appendChild(row);
      });
    }

    // Top Sites Today (1-click category re-tag saves directly to Custom Rules!)
    const domEl = $('focusDomainList');
    const domEntries = Object.entries(day.domains || {}).sort((a, b) => (b[1].sec || 0) - (a[1].sec || 0)).slice(0, 8);
    domEl.innerHTML = '';
    if (domEntries.length === 0) {
      domEl.innerHTML = '<div class="fl-empty">Browse a few sites to see today\'s breakdown.</div>';
    } else {
      const maxSec = domEntries[0][1].sec || 1;
      domEntries.forEach(([host, info]) => {
        const pct = Math.max(4, Math.round(((info.sec || 0) / maxSec) * 100));
        const curCat = (cfg.customRules && cfg.customRules[host]) || info.category || 'neutral';
        const row = document.createElement('div');
        row.className = 'fl-row';
        row.innerHTML = `
          <div class="fl-main">
            <strong>${host}</strong>
            <small>${SnapFocus.formatDuration(info.sec || 0)}</small>
            <div class="fl-progress"><i style="width:${pct}%"></i></div>
          </div>
          <button class="cat-pill ${curCat}" title="Click to re-tag & save rule">${curCat}</button>
        `;
        row.querySelector('.cat-pill').addEventListener('click', async () => {
          const order = ['productive', 'neutral', 'distraction'];
          const next = order[(order.indexOf(curCat) + 1) % order.length];
          const [latestCfg, latestDay] = await Promise.all([SnapFocus.getConfig(), SnapFocus.getDayData()]);
          const customRules = { ...(latestCfg.customRules || {}), [host]: next };
          await SnapFocus.saveConfig({ customRules });
          if (latestDay.domains && latestDay.domains[host]) {
            const sec = latestDay.domains[host].sec || 0;
            const prev = latestDay.domains[host].category || 'neutral';
            if (prev === 'productive') latestDay.productiveSec = Math.max(0, (latestDay.productiveSec || 0) - sec);
            else if (prev === 'distraction') latestDay.distractionSec = Math.max(0, (latestDay.distractionSec || 0) - sec);
            else latestDay.neutralSec = Math.max(0, (latestDay.neutralSec || 0) - sec);
            if (next === 'productive') latestDay.productiveSec = (latestDay.productiveSec || 0) + sec;
            else if (next === 'distraction') latestDay.distractionSec = (latestDay.distractionSec || 0) + sec;
            else latestDay.neutralSec = (latestDay.neutralSec || 0) + sec;
            latestDay.domains[host].category = next;
            await SnapFocus.saveDayData(latestDay);
          }
          refreshFocusDashboard(false);
          showToast(`${host} → ${next}`);
        });
        domEl.appendChild(row);
      });
    }

    // 7-Day Focus Trend & Streak
    const trendEl = $('focusTrendBars');
    if (trendEl && typeof SnapFocus.getRecentDays === 'function') {
      const days = await SnapFocus.getRecentDays(7);
      const streak = SnapFocus.computeStreak(days);
      if ($('focusStreakBadge')) $('focusStreakBadge').textContent = `🔥 ${streak}d streak`;
      const dayLabels = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
      trendEl.innerHTML = '';
      days.forEach((dd, idx) => {
        const dt = new Date(`${dd.date}T12:00:00`);
        const lbl = idx === days.length - 1 ? 'Today' : dayLabels[dt.getDay()];
        const tot = (dd.productiveSec || 0) + (dd.neutralSec || 0) + (dd.distractionSec || 0);
        const info = SnapFocus.computeScore(dd);
        const hPct = tot < 10 ? 0 : Math.max(12, info.score);
        const col = document.createElement('div');
        col.className = `ft-col${idx === days.length - 1 ? ' today' : ''}`;
        col.title = `${dd.date}: ${tot < 10 ? 'No data' : `Score ${info.score} (${SnapFocus.formatDuration(tot)})`}`;
        col.innerHTML = `
          <div class="ft-track"><div class="ft-fill ${info.cls}"></div></div>
          <span class="ft-lbl">${lbl}</span>
        `;
        trendEl.appendChild(col);
        gsap.to(col.querySelector('.ft-fill'), { height: `${hPct}%`, duration: 0.42, ease: 'power2.out' });
      });
    }

    // Focus History Calendar (Current Month)
    const calEl = $('focusCalGrid');
    if (calEl && typeof SnapFocus.getCalendarMatrix === 'function') {
      const now = new Date();
      const todayStr = SnapFocus.todayKey();
      const cells = await SnapFocus.getCalendarMatrix(now.getFullYear(), now.getMonth());
      calEl.innerHTML = ['S', 'M', 'T', 'W', 'T', 'F', 'S'].map((l) => `<div class="fc-head">${l}</div>`).join('');
      cells.forEach((c) => {
        const el = document.createElement('div');
        if (c.empty) {
          el.className = 'fc-cell empty';
        } else {
          el.className = `fc-cell ${c.cls !== 'none' ? c.cls : ''}${c.date === todayStr ? ' today' : ''}`;
          el.textContent = String(c.dayNum);
          el.title = c.totalSec > 0
            ? `${c.date}: Score ${c.score} (${SnapFocus.formatDuration(c.totalSec)})`
            : `${c.date}: No activity`;
        }
        calEl.appendChild(el);
      });
    }

    // Custom Site Rules List
    const rulesEl = $('focusRulesList');
    if (rulesEl) {
      const entries = Object.entries(cfg.customRules || {});
      rulesEl.innerHTML = '';
      if (entries.length === 0) {
        rulesEl.innerHTML = '<div class="fl-empty">No custom rules yet — click any site pill above or add one.</div>';
      } else {
        entries.forEach(([rHost, rCat]) => {
          const row = document.createElement('div');
          row.className = 'fl-row';
          row.innerHTML = `
            <div class="fl-main"><strong>${rHost}</strong></div>
            <span class="cat-pill ${rCat}">${rCat}</span>
            <button class="rule-del-btn" title="Remove rule">×</button>
          `;
          row.querySelector('.rule-del-btn').addEventListener('click', async () => {
            const latestCfg = await SnapFocus.getConfig();
            const nextRules = { ...(latestCfg.customRules || {}) };
            delete nextRules[rHost];
            await SnapFocus.saveConfig({ customRules: nextRules });
            refreshFocusDashboard(false);
            showToast(`Removed rule for ${rHost}`);
          });
          rulesEl.appendChild(row);
        });
      }
    }
  }

  function startFocusPolling() {
    stopFocusPolling();
    focusClockTimer = setInterval(() => {
      if (currentView === 'focus') updateFocusLiveClock();
    }, 1000);
    focusPollTimer = setInterval(() => {
      if (currentView === 'focus') refreshFocusDashboard(true);
    }, 5000);
  }

  function stopFocusPolling() {
    if (focusClockTimer) {
      clearInterval(focusClockTimer);
      focusClockTimer = null;
    }
    if (focusPollTimer) {
      clearInterval(focusPollTimer);
      focusPollTimer = null;
    }
    if (focusDotTween) {
      focusDotTween.kill();
      focusDotTween = null;
    }
  }

  function bindFocusEvents() {
    if (!$('focusToggleBtn')) return;
    $('focusToggleBtn').addEventListener('click', async () => {
      const cfg = await SnapFocus.getConfig();
      await SnapFocus.saveConfig({ enabled: !cfg.enabled });
      refreshFocusDashboard(!cfg.enabled);
      showToast(!cfg.enabled ? 'Focus tracking resumed' : 'Focus tracking paused');
    });
    document.querySelectorAll('#focusScopeSeg .scope-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const scope = btn.dataset.scope;
        let targetWindowId = null;
        if (scope === 'window') {
          try {
            const win = await chrome.windows.getCurrent();
            targetWindowId = win.id;
          } catch {}
        }
        await SnapFocus.saveConfig({ scope, targetWindowId });
        refreshFocusDashboard();
        showToast(scope === 'window' ? 'Tracking this window only' : 'Tracking entire browser');
      });
    });
    document.querySelectorAll('#focusPeriodSeg .scope-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        focusPeriodDays = Number(btn.dataset.days) || 1;
        document.querySelectorAll('#focusPeriodSeg .scope-btn').forEach((b) => b.classList.toggle('active', b === btn));
        refreshFocusDashboard(false);
      });
    });
    document.querySelectorAll('#focusTrendTabs .scope-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const tab = btn.dataset.ttab;
        document.querySelectorAll('#focusTrendTabs .scope-btn').forEach((b) => b.classList.toggle('active', b === btn));
        if ($('focusTrendBars')) $('focusTrendBars').style.display = tab === 'bars' ? 'grid' : 'none';
        if ($('focusCalGrid')) $('focusCalGrid').style.display = tab === 'cal' ? 'grid' : 'none';
      });
    });
    $('pomoBtn')?.addEventListener('click', togglePomodoro);
    $('focusRefreshBtn').addEventListener('click', () => {
      refreshFocusDashboard(true);
      showToast('Focus stats refreshed');
    });
    document.querySelectorAll('#focusLogTabs .scope-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const tab = btn.dataset.logtab;
        document.querySelectorAll('#focusLogTabs .scope-btn').forEach((b) => b.classList.toggle('active', b === btn));
        if ($('focusYtList')) $('focusYtList').style.display = tab === 'yt' ? '' : 'none';
        if ($('focusReelsList')) $('focusReelsList').style.display = tab === 'reels' ? '' : 'none';
        if ($('focusLogHint')) $('focusLogHint').textContent = tab === 'yt' ? 'Click pill to re-tag' : 'Replays & watch time';
      });
    });
    $('focusResetBtn').addEventListener('click', async () => {
      if (!confirm("Reset today's local Focus stats?")) return;
      await SnapFocus.clearToday();
      refreshFocusDashboard(false);
      showToast("Today's focus stats reset");
    });
    const ruleForm = $('focusRuleForm');
    if (ruleForm) {
      ruleForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const raw = ($('focusRuleHost')?.value || '').trim().toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').split('/')[0];
        const cat = $('focusRuleCat')?.value || 'productive';
        if (!raw || !raw.includes('.')) {
          showToast('Enter a valid domain (e.g. notion.so)', true);
          return;
        }
        const cfg = await SnapFocus.getConfig();
        const customRules = { ...(cfg.customRules || {}), [raw]: cat };
        await SnapFocus.saveConfig({ customRules });
        if ($('focusRuleHost')) $('focusRuleHost').value = '';
        refreshFocusDashboard(false);
        showToast(`Saved rule: ${raw} → ${cat}`);
      });
    }
    const limitInput = $('focusReelsLimitInput');
    if (limitInput) {
      limitInput.addEventListener('change', async () => {
        const val = Math.max(1, Math.min(500, Math.round(Number(limitInput.value) || 20)));
        limitInput.value = String(val);
        await SnapFocus.saveConfig({ reelsDailyLimit: val });
        refreshFocusDashboard(false);
        showToast(`Daily Reels limit set to ${val}`);
      });
    }
  }

  async function init() {
    settings = await SnapStorage.getSettings();
    SnapStorage.pruneOldTempSessions().catch(() => {});
    setTheme(settings.theme);
    $('downloadLabel').textContent = `Export ${settings.format.toUpperCase()}`;

    gsap.to('.loader-ring', { rotation: 360, duration: 0.9, repeat: -1, ease: 'none' });

    document.querySelectorAll('.nav-tab').forEach((tab) => {
      tab.addEventListener('click', () => switchView(tab.dataset.view));
    });

    document.querySelectorAll('.tool-btn[data-tool]').forEach((btn) => {
      btn.addEventListener('click', () => {
        setTool(btn.dataset.tool);
        gsap.fromTo(btn, { scale: 0.88 }, { scale: 1, duration: 0.22, ease: 'back.out(2)' });
      });
    });

    $('undoBtn').addEventListener('click', doUndo);
    $('redoBtn').addEventListener('click', doRedo);

    const ensureDrawingTool = () => {
      if (activeTool === 'pan' || activeTool === 'crop') {
        setTool('pen');
        const penBtn = document.querySelector('.tool-btn[data-tool="pen"]');
        if (penBtn) gsap.fromTo(penBtn, { scale: 0.85 }, { scale: 1, duration: 0.24, ease: 'back.out(2.2)' });
        showToast('Switched to Pen tool');
      }
    };

    document.querySelectorAll('.swatch').forEach((sw) => {
      sw.addEventListener('click', () => {
        document.querySelectorAll('.swatch').forEach((s) => s.classList.remove('active'));
        sw.classList.add('active');
        strokeColor = sw.dataset.color;
        $('colorPicker').value = strokeColor;
        const sel = getSelectedObject();
        if (sel) {
          pushUndo();
          sel.color = strokeColor;
          renderOverlay();
          saveCurrentToHistory();
        } else {
          ensureDrawingTool();
        }
        gsap.fromTo(sw, { scale: 0.82 }, { scale: 1, duration: 0.22, ease: 'back.out(2.2)' });
      });
    });

    $('colorPicker').addEventListener('input', (e) => {
      document.querySelectorAll('.swatch').forEach((s) => s.classList.remove('active'));
      strokeColor = e.target.value;
      const sel = getSelectedObject();
      if (sel) {
        sel.color = strokeColor;
        renderOverlay();
      } else {
        ensureDrawingTool();
      }
    });

    $('strokeRange').addEventListener('input', (e) => {
      strokeWidth = Number(e.target.value);
      $('strokeVal').textContent = `${strokeWidth}px`;
      const sel = getSelectedObject();
      if (sel) {
        sel.width = getEffectiveStrokeWidth();
        if (sel.type === 'text') sel.fontSize = Math.max(12, sel.width * 4.5);
        renderOverlay();
      } else {
        ensureDrawingTool();
      }
    });

    const zoomClick = (id, fn) => {
      $(id).addEventListener('click', () => {
        gsap.fromTo($(id), { scale: 0.9 }, { scale: 1, duration: 0.2, ease: 'back.out(2)' });
        fn();
      });
    };
    zoomClick('zoomInBtn', () => applyZoom(zoom * 1.2, false));
    zoomClick('zoomOutBtn', () => applyZoom(zoom / 1.2, false));
    zoomClick('fitBtn', fitToWidth);
    zoomClick('actualBtn', () => applyZoom(1, false));

    $('captureTitleInput').addEventListener('change', (e) => {
      currentTitle = e.target.value.trim() || 'Untitled Capture';
    });

    $('copyBtn').addEventListener('click', copyToClipboard);
    $('pinBtn').addEventListener('click', () => {
      if (!mainCanvas.width) return showToast('Nothing to pin yet', 'error');
      const comp = buildCompositeCanvas();
      const url = comp.toDataURL('image/png');
      const w = Math.min(720, Math.max(360, Math.round(comp.width * 0.45)));
      const h = Math.min(640, Math.max(280, Math.round(comp.height * 0.45)));
      chrome.windows.create({ url, type: 'popup', width: w, height: h });
      showToast('Pinned in floating window!');
    });
    $('bulkMergeHBtn').addEventListener('click', () => mergeSelectedHistory('h'));
    $('bulkMergeVBtn').addEventListener('click', () => mergeSelectedHistory('v'));
    if ($('bulkDiffBtn')) {
      $('bulkDiffBtn').addEventListener('click', async () => {
        const ids = Array.from(selectedHistoryIds);
        if (ids.length !== 2) return showToast('Select exactly 2 captures to diff', 'error');
        const [r1, r2] = await Promise.all([SnapStorage.getCapture(ids[0]), SnapStorage.getCapture(ids[1])]);
        if (!r1?.dataUrl || !r2?.dataUrl) return;
        const [im1, im2] = await Promise.all([loadImage(r1.dataUrl), loadImage(r2.dataUrl)]);
        const dw = Math.min(1280, Math.max(im1.width, im2.width));
        const scale = dw / Math.max(im1.width, im2.width);
        const dh = Math.round(Math.max(im1.height, im2.height) * scale);
        const c1 = document.createElement('canvas'); c1.width = dw; c1.height = dh;
        const c2 = document.createElement('canvas'); c2.width = dw; c2.height = dh;
        c1.getContext('2d').drawImage(im1, 0, 0, Math.round(im1.width * scale), Math.round(im1.height * scale));
        c2.getContext('2d').drawImage(im2, 0, 0, Math.round(im2.width * scale), Math.round(im2.height * scale));
        const d1 = c1.getContext('2d').getImageData(0, 0, dw, dh);
        const d2 = c2.getContext('2d').getImageData(0, 0, dw, dh);
        const diffCanvas = $('diffCanvas');
        diffCanvas.width = dw; diffCanvas.height = dh;
        const out = diffCanvas.getContext('2d').createImageData(dw, dh);
        let changed = 0;
        for (let i = 0; i < d1.data.length; i += 4) {
          const delta = Math.abs(d1.data[i] - d2.data[i]) + Math.abs(d1.data[i + 1] - d2.data[i + 1]) + Math.abs(d1.data[i + 2] - d2.data[i + 2]);
          if (delta > 36) {
            out.data[i] = 236; out.data[i + 1] = 72; out.data[i + 2] = 153; out.data[i + 3] = 255;
            changed++;
          } else {
            const g = Math.round((d1.data[i] + d1.data[i + 1] + d1.data[i + 2]) / 3 * 0.45 + 140 * 0.55);
            out.data[i] = g; out.data[i + 1] = g; out.data[i + 2] = g; out.data[i + 3] = 255;
          }
        }
        diffCanvas.getContext('2d').putImageData(out, 0, 0);
        const pct = ((changed / (dw * dh)) * 100).toFixed(2);
        $('diffStats').textContent = `${pct}% pixels changed (magenta highlights differences)`;
        $('diffModal').style.display = 'flex';
        gsap.fromTo('#diffModal .compare-dialog', { scale: 0.94, opacity: 0 }, { scale: 1, opacity: 1, duration: 0.22, ease: 'back.out(1.6)' });
      });
    }
    if ($('diffCloseBtn')) $('diffCloseBtn').addEventListener('click', () => ($('diffModal').style.display = 'none'));
    if ($('diffModal')) $('diffModal').addEventListener('click', (e) => { if (e.target === $('diffModal')) $('diffModal').style.display = 'none'; });
    $('bulkPdfBtn').addEventListener('click', exportCombinedPdf);
    $('bulkExportPngBtn')?.addEventListener('click', async () => {
      const ids = Array.from(selectedHistoryIds);
      if (ids.length === 0) return;
      showToast(`Exporting ${ids.length} screenshots...`);
      let ok = 0;
      for (const id of ids) {
        const rec = await SnapStorage.getCapture(id);
        if (!rec || !rec.dataUrl) continue;
        const base = cleanFileBase(rec.title || 'capture');
        const filename = `${base}.png`;
        try {
          await safeDownload(rec.dataUrl, filename);
          ok++;
        } catch {}
      }
      showToast(`Batch exported ${ok} / ${ids.length} screenshots!`);
    });
    document.querySelectorAll('#frameDevices .fp-pill').forEach((btn) => {
      btn.addEventListener('click', () => {
        frameCfg.device = btn.dataset.device || 'browser';
        document.querySelectorAll('#frameDevices .fp-pill').forEach((b) => b.classList.toggle('active', b === btn));
        if (!frameCfg.enabled) {
          frameCfg.enabled = true;
          setSwitchUI($('frameEnableSwitch'), true);
        }
        renderOverlay();
      });
    });
    document.querySelectorAll('#exportScaleRow [data-scale]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        exportScale = Number(btn.dataset.scale) || 1;
        document.querySelectorAll('#exportScaleRow [data-scale]').forEach((b) => b.classList.toggle('active', b === btn));
        showToast(`Export scale set to ${exportScale}×`);
      });
    });
    $('bulkClearBtn').addEventListener('click', () => {
      selectedHistoryIds.clear();
      renderHistory($('historySearch').value);
    });
    $('downloadBtn').addEventListener('click', () => exportAs(settings.format || 'png'));
    $('exportMenuBtn').addEventListener('click', (e) => {
      e.stopPropagation();
      const menu = $('exportMenu');
      const show = menu.style.display === 'none';
      menu.style.display = show ? 'flex' : 'none';
      if (show) gsap.fromTo(menu, { y: -6, opacity: 0, scale: 0.97 }, { y: 0, opacity: 1, scale: 1, duration: 0.18, ease: 'power2.out' });
    });
    document.addEventListener('click', () => ($('exportMenu').style.display = 'none'));
    document.querySelectorAll('#exportMenu button[data-export]').forEach((b) => {
      b.addEventListener('click', () => {
        $('exportMenu').style.display = 'none';
        exportAs(b.dataset.export);
      });
    });

    $('historySearch').addEventListener('input', (e) => renderHistory(e.target.value));
    document.querySelectorAll('#historyTagBar .tag-pill').forEach((pill) => {
      pill.addEventListener('click', () => {
        document.querySelectorAll('#historyTagBar .tag-pill').forEach((p) => p.classList.remove('active'));
        pill.classList.add('active');
        activeHistoryTag = pill.dataset.tag;
        renderHistory($('historySearch').value);
      });
    });

    // Sticker picker popover
    const stickerBtn = $('stickerToolBtn');
    const stickerPicker = $('stickerPicker');
    stickerBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      const r = stickerBtn.getBoundingClientRect();
      const show = stickerPicker.style.display === 'none';
      stickerPicker.style.display = show ? 'grid' : 'none';
      if (show) {
        stickerPicker.style.left = `${r.right + 12}px`;
        stickerPicker.style.top = `${Math.max(70, Math.min(window.innerHeight - 120, r.top - 10))}px`;
        gsap.fromTo(stickerPicker, { x: -8, opacity: 0, scale: 0.94 }, { x: 0, opacity: 1, scale: 1, duration: 0.18, ease: 'back.out(1.8)' });
      }
    });
    document.querySelectorAll('#stickerPicker .st-btn').forEach((b, idx) => {
      if (idx === 0) b.classList.add('active');
      b.addEventListener('click', (e) => {
        e.stopPropagation();
        activeSticker = b.dataset.emoji;
        document.querySelectorAll('#stickerPicker .st-btn').forEach((x) => x.classList.toggle('active', x === b));
        setTool('sticker');
        // Keep picker open for rapid multi-stamp workflow!
        stickerPicker.style.display = 'grid';
        showToast(`Sticker ${activeSticker} — click canvas to stamp (1–8 keys, Esc to exit)`);
      });
    });
    document.addEventListener('click', () => {
      if (activeTool !== 'sticker') stickerPicker.style.display = 'none';
    });

    // Add Image / Logo Overlay
    $('addImageBtn').addEventListener('click', () => $('overlayImgInput').click());
    $('overlayImgInput').addEventListener('change', async (e) => {
      const file = e.target.files?.[0];
      e.target.value = '';
      if (!file || !mainCanvas.width) return;
      const dataUrl = await new Promise((resolve) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.readAsDataURL(file);
      });
      const imgEl = await loadImage(dataUrl);
      const maxW = Math.min(360, Math.round(mainCanvas.width * 0.35));
      const scale = Math.min(1, maxW / imgEl.width);
      pushUndo();
      const obj = {
        id: `img_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        type: 'image',
        imgEl,
        x: mainCanvas.width / 2,
        y: Math.min(mainCanvas.height / 2, 320),
        w: Math.round(imgEl.width * scale),
        h: Math.round(imgEl.height * scale),
        opacity: 1,
        rotation: 0
      };
      annotations.push(obj);
      setTool('select');
      selectedId = obj.id;
      updateShapeBar();
      renderOverlay();
      saveCurrentToHistory();
      showToast('Image overlay added — drag, resize, or rotate!');
    });
    $('clearHistoryBtn').addEventListener('click', async () => {
      if (!confirm('Delete all locally saved captures?')) return;
      await SnapStorage.clearAllCaptures();
      renderHistory();
      showToast('History cleared');
    });
    $('emptyGoHistoryBtn').addEventListener('click', () => switchView('history'));

    bindDockTooltips();
    bindShapeBar();
    bindFramePanel();
    bindInlineTextEvents();
    bindCanvasEvents();
    bindCompressEvents();
    bindDetailEvents();
    bindFocusEvents();
    bindStorageEvents();
    bindSettingsEvents();
    bindV130Features();
    bindKeyboard();
    bindTourEvents();

    // Auto-adjust canvas fit smoothly when switching between 16" laptop and 24" monitor
    let resizeTimer = null;
    window.addEventListener('resize', () => {
      if (currentView === 'editor' && fitMode && mainCanvas.width) {
        clearTimeout(resizeTimer);
        resizeTimer = setTimeout(() => fitToWidth(), 100);
      }
    });

    const params = new URLSearchParams(window.location.search);
    const sessionId = params.get('session');
    const viewParam = params.get('view');

    if (viewParam === 'history' || viewParam === 'compress' || viewParam === 'focus' || viewParam === 'storage' || viewParam === 'settings') {
      $('stitchLoader').style.display = 'none';
      $('emptyState').style.display = 'block';
      switchView(viewParam);
      return;
    }

    if (sessionId) {
      const session = await SnapStorage.getTempSession(sessionId);
      if (session) {
        await stitchSession(session);
        return;
      }
    }

    $('stitchLoader').style.display = 'none';
    $('emptyState').style.display = 'block';
  }

  // =========================
  // Smooth GSAP Spotlight Onboarding Tour (1-time auto + Replay anytime)
  // =========================
  const TOUR_STEPS = [
    {
      selector: '#toolDock',
      title: 'Annotation Dock',
      desc: 'Draw arrows, shapes, numbered steps ①②③, inline text & smart blur. Hover any icon to see its name and shortcut.',
      place: 'right'
    },
    {
      selector: '#moreToolsBtn',
      title: 'Hidden Power Tools (⋯)',
      desc: 'Click the 3 dots anytime for 6 extra tools: Copy Text from Image, Magnifier, Pixel Ruler, Eyedropper, Spotlight & Logo Overlay.',
      place: 'right',
      openMore: true
    },
    {
      selector: '#frameToggleBtn',
      title: 'Mockup Frames & Social Presets',
      desc: 'Wrap any screenshot in a sleek macOS frame with gradients, shadows & ready-made IG / X / Story sizes.',
      place: 'bottom'
    },
    {
      selector: '#cmdPaletteBtn',
      title: 'Quick Search (⌘K)',
      desc: 'Press Ctrl+K (or click here) to jump instantly to any tool, export option, or frame preset without hunting.',
      place: 'bottom'
    },
    {
      selector: '#navTabs',
      title: 'Your Local Workspace',
      desc: 'Switch between Editor, History, Compress, Focus (Reels & YouTube ranking), Storage monitor & Settings — 100% on-device.',
      place: 'bottom'
    }
  ];

  let tourActive = false;
  let tourIndex = 0;

  function renderTourStep(idx, animate = true) {
    const overlay = $('tourOverlay');
    const spot = $('tourSpotlight');
    const card = $('tourCard');
    if (!overlay || !spot || !card) return;

    tourIndex = Math.max(0, Math.min(TOUR_STEPS.length - 1, idx));
    const step = TOUR_STEPS[tourIndex];

    // Preview the More Tools menu RIGHT beside the 3-dots button, ABOVE the spotlight backdrop!
    const moreMenu = $('moreToolsMenu');
    const target = document.querySelector(step.selector);
    const pad = 7;
    const rect = target ? target.getBoundingClientRect() : { left: window.innerWidth / 2 - 40, top: window.innerHeight / 2 - 20, width: 80, height: 40, right: window.innerWidth / 2 + 40, bottom: window.innerHeight / 2 + 20 };

    if (moreMenu) {
      if (step.openMore) {
        moreMenu.style.display = 'flex';
        moreMenu.style.left = `${rect.right + 14}px`;
        moreMenu.style.bottom = `${Math.max(18, window.innerHeight - rect.bottom)}px`;
        moreMenu.style.top = 'auto';
        moreMenu.style.zIndex = '951';
        gsap.fromTo(moreMenu, { opacity: 0, x: -8, scale: 0.96 }, { opacity: 1, x: 0, scale: 1, duration: 0.24, ease: 'back.out(1.6)' });
      } else {
        moreMenu.style.display = 'none';
        moreMenu.style.zIndex = '';
      }
    }

    const spotLeft = Math.max(4, rect.left - pad);
    const spotTop = Math.max(4, rect.top - pad);
    const spotW = rect.width + pad * 2;
    const spotH = rect.height + pad * 2;

    if (animate) {
      gsap.to(spot, { left: spotLeft, top: spotTop, width: spotW, height: spotH, duration: 0.36, ease: 'power3.out' });
    } else {
      gsap.set(spot, { left: spotLeft, top: spotTop, width: spotW, height: spotH });
    }

    // Update content
    $('tourTitle').textContent = step.title;
    $('tourDesc').textContent = step.desc;
    $('tourStepLbl').textContent = `${tourIndex + 1} / ${TOUR_STEPS.length}`;
    $('tourPrevBtn').style.visibility = tourIndex === 0 ? 'hidden' : 'visible';
    $('tourNextBtn').textContent = tourIndex === TOUR_STEPS.length - 1 ? 'Done ✓' : 'Next →';

    const dotsEl = $('tourDots');
    dotsEl.innerHTML = '';
    TOUR_STEPS.forEach((_, i) => {
      const d = document.createElement('span');
      d.className = `tour-dot${i === tourIndex ? ' active' : ''}`;
      dotsEl.appendChild(d);
    });

    // Smart card placement (never clips off-screen on 13"–16" laptops)
    const cardW = 310;
    const cardH = card.offsetHeight || 165;
    let cLeft = rect.right + 18;
    let cTop = rect.top;

    if (step.openMore && moreMenu) {
      const mr = moreMenu.getBoundingClientRect();
      cLeft = mr.right + 14;
      cTop = Math.max(16, mr.bottom - cardH);
    } else if (step.place === 'bottom') {
      cLeft = rect.left + rect.width / 2 - cardW / 2;
      cTop = rect.bottom + 16;
    }

    cLeft = Math.max(12, Math.min(window.innerWidth - cardW - 12, cLeft));
    cTop = Math.max(12, Math.min(window.innerHeight - cardH - 12, cTop));

    if (animate) {
      gsap.to(card, { left: cLeft, top: cTop, duration: 0.36, ease: 'power3.out' });
      gsap.fromTo(card, { scale: 0.96 }, { scale: 1, duration: 0.28, ease: 'power2.out' });
    } else {
      gsap.set(card, { left: cLeft, top: cTop, opacity: 1, scale: 1 });
    }
  }

  function startTour() {
    if (currentView !== 'editor') switchView('editor');
    const overlay = $('tourOverlay');
    if (!overlay) return;
    tourActive = true;
    overlay.style.display = 'block';
    gsap.fromTo(overlay, { opacity: 0 }, { opacity: 1, duration: 0.24, ease: 'power2.out' });
    renderTourStep(0, false);
  }

  function endTour() {
    if (!tourActive) return;
    tourActive = false;
    const moreMenu = $('moreToolsMenu');
    if (moreMenu) {
      moreMenu.style.display = 'none';
      moreMenu.style.zIndex = '';
    }
    const overlay = $('tourOverlay');
    try { chrome.storage.local.set({ snapTourDone: true }); } catch {}
    if (overlay) {
      gsap.to(overlay, {
        opacity: 0,
        duration: 0.2,
        ease: 'power2.in',
        onComplete: () => { overlay.style.display = 'none'; }
      });
    }
  }

  function bindTourEvents() {
    $('tourSkipBtn')?.addEventListener('click', endTour);
    $('tourPrevBtn')?.addEventListener('click', () => renderTourStep(tourIndex - 1, true));
    $('tourNextBtn')?.addEventListener('click', () => {
      if (tourIndex >= TOUR_STEPS.length - 1) endTour();
      else renderTourStep(tourIndex + 1, true);
    });
    $('replayTourBtn')?.addEventListener('click', () => startTour());
    window.addEventListener('resize', () => {
      if (tourActive) renderTourStep(tourIndex, false);
    });
    document.addEventListener('keydown', (e) => {
      if (!tourActive) return;
      if (e.key === 'Escape') { e.preventDefault(); endTour(); }
      else if (e.key === 'ArrowRight' || e.key === 'Enter') {
        e.preventDefault();
        if (tourIndex >= TOUR_STEPS.length - 1) endTour();
        else renderTourStep(tourIndex + 1, true);
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        renderTourStep(tourIndex - 1, true);
      }
    });

    // Auto-launch once for brand-new users on Editor view
    try {
      chrome.storage.local.get('snapTourDone', (res) => {
        if (chrome.runtime.lastError) return;
        if (!res?.snapTourDone && currentView === 'editor') {
          setTimeout(() => { if (currentView === 'editor' && !tourActive) startTour(); }, 550);
        }
      });
    } catch {}
  }

  document.addEventListener('DOMContentLoaded', init);
})();

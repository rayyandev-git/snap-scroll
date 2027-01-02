/**
 * SnapScroll Popup Controller
 * ALL animations powered exclusively by GSAP (zero CSS transitions/keyframes).
 */

(() => {
  let selectedDelay = 0;
  let settings = null;
  let countdownTimer = null;
  let scanTimeline = null;

  const $ = (id) => document.getElementById(id);

  function setTheme(theme) {
    document.documentElement.setAttribute('data-theme', theme);
    $('themeIconDark').style.display = theme === 'dark' ? 'block' : 'none';
    $('themeIconLight').style.display = theme === 'light' ? 'block' : 'none';
  }

  function animateSwitch(el, on, immediate = false) {
    el.setAttribute('aria-checked', String(on));
    const thumb = el.querySelector('.switch-thumb');
    const targetX = on ? 17 : 0;
    if (immediate) {
      gsap.set(thumb, { x: targetX });
    } else {
      gsap.to(thumb, { x: targetX, duration: 0.24, ease: 'power3.out' });
      gsap.fromTo(el, { scale: 0.94 }, { scale: 1, duration: 0.22, ease: 'back.out(2)' });
    }
  }

  function showToast(message, isError = true) {
    const toast = $('toast');
    toast.textContent = message;
    toast.style.display = 'block';
    toast.style.borderColor = isError ? 'rgba(239,68,68,0.5)' : 'rgba(16,185,129,0.5)';
    toast.style.color = isError ? '#fecaca' : '#a7f3d0';
    gsap.killTweensOf(toast);
    gsap.fromTo(
      toast,
      { y: 18, opacity: 0, scale: 0.96 },
      { y: 0, opacity: 1, scale: 1, duration: 0.28, ease: 'power3.out' }
    );
    setTimeout(() => {
      gsap.to(toast, {
        y: 12,
        opacity: 0,
        duration: 0.22,
        ease: 'power2.in',
        onComplete: () => (toast.style.display = 'none')
      });
    }, 3200);
  }

  function startScannerLoop() {
    stopScannerLoop();
    const beam = $('scanBeam');
    const wash = $('scanWash');
    const doc = $('scannerDoc');
    if (!beam || !wash || !doc) return;

    scanTimeline = gsap.timeline({ repeat: -1 });
    scanTimeline
      .fromTo(
        [beam, wash],
        { y: 0 },
        { y: 124, duration: 1.35, ease: 'power1.inOut' }
      )
      .to(
        doc,
        { y: -42, duration: 0.65, ease: 'power2.inOut' },
        '-=0.55'
      )
      .to(
        [beam, wash],
        { y: 0, duration: 0.9, ease: 'power2.inOut' }
      )
      .to(
        doc,
        { y: 0, duration: 0.5, ease: 'power2.out' },
        '-=0.45'
      );

    gsap.to('.reticle', {
      opacity: 0.4,
      duration: 0.75,
      repeat: -1,
      yoyo: true,
      stagger: 0.08,
      ease: 'sine.inOut'
    });
  }

  function stopScannerLoop() {
    if (scanTimeline) {
      scanTimeline.kill();
      scanTimeline = null;
    }
    gsap.killTweensOf(['#scanBeam', '#scanWash', '#scannerDoc', '.reticle']);
  }

  function switchView(showId) {
    const views = ['mainView', 'progressView', 'privacyView', 'colorHistoryView', 'devKitView'];
    if (showId === 'progressView') {
      startScannerLoop();
    } else {
      stopScannerLoop();
    }
    views.forEach((id) => {
      const el = $(id);
      if (id === showId) {
        el.style.display = id === 'progressView' ? 'flex' : 'block';
        gsap.fromTo(
          el,
          { opacity: 0, y: 10 },
          { opacity: 1, y: 0, duration: 0.28, ease: 'power3.out' }
        );
      } else {
        el.style.display = 'none';
      }
    });
  }

  function updateProgressUI(pct, label, sub, previewDataUrl = null) {
    const clamped = Math.max(0, Math.min(100, pct));
    $('countdownPill').style.display = 'none';
    gsap.to($('progressFill'), { width: `${clamped}%`, duration: 0.35, ease: 'power2.out' });
    $('ringCenter').textContent = `${Math.round(clamped)}%`;
    gsap.fromTo($('ringCenter'), { scale: 1.08 }, { scale: 1, duration: 0.2, ease: 'power2.out' });
    if (label) $('progressTitle').textContent = label;
    if (sub) $('progressSub').textContent = sub;

    if (previewDataUrl) {
      const img = $('livePreviewImg');
      const doc = $('scannerDoc');
      doc.style.opacity = '0';
      img.src = previewDataUrl;
      img.style.display = 'block';
      gsap.fromTo(img, { opacity: 0.55, y: 8 }, { opacity: 1, y: 0, duration: 0.26, ease: 'power2.out' });
    }
  }

  function bindMicroInteractions() {
    document.querySelectorAll('.hero-card, .action-card, .icon-btn, .privacy-bar, .cancel-btn, .back-btn').forEach((btn) => {
      btn.addEventListener('mouseenter', () => {
        gsap.to(btn, { y: -1.5, scale: 1.01, duration: 0.18, ease: 'power2.out' });
      });
      btn.addEventListener('mouseleave', () => {
        gsap.to(btn, { y: 0, scale: 1, duration: 0.22, ease: 'power2.out' });
      });
      btn.addEventListener('mousedown', () => {
        gsap.to(btn, { scale: 0.97, duration: 0.08, ease: 'power2.out' });
      });
      btn.addEventListener('mouseup', () => {
        gsap.to(btn, { scale: 1.01, duration: 0.16, ease: 'back.out(2)' });
      });
    });

    gsap.to('.hero-glow', {
      x: -18,
      y: 12,
      scale: 1.15,
      opacity: 0.75,
      duration: 3.4,
      repeat: -1,
      yoyo: true,
      ease: 'sine.inOut'
    });

    gsap.to('.shield-dot', {
      scale: 1.35,
      opacity: 0.55,
      duration: 1.4,
      repeat: -1,
      yoyo: true,
      ease: 'sine.inOut'
    });
  }

  function runCountdownIfNeeded(seconds, onComplete) {
    if (seconds <= 0) {
      onComplete();
      return;
    }
    switchView('progressView');
    let remaining = seconds;
    const pill = $('countdownPill');
    pill.style.display = 'grid';
    pill.textContent = String(remaining);
    $('ringCenter').textContent = `${remaining}s`;
    $('progressTitle').textContent = `Starting in ${remaining}s...`;
    $('progressSub').textContent = 'Get the page ready';
    gsap.set($('progressFill'), { width: '100%' });
    gsap.to($('progressFill'), { width: '0%', duration: seconds, ease: 'none' });
    gsap.fromTo(pill, { scale: 1.3, opacity: 0.6 }, { scale: 1, opacity: 1, duration: 0.28, ease: 'back.out(2)' });

    countdownTimer = setInterval(() => {
      remaining--;
      if (remaining <= 0) {
        clearInterval(countdownTimer);
        countdownTimer = null;
        pill.style.display = 'none';
        onComplete();
      } else {
        pill.textContent = String(remaining);
        $('ringCenter').textContent = `${remaining}s`;
        $('progressTitle').textContent = `Starting in ${remaining}s...`;
        gsap.fromTo(pill, { scale: 1.35 }, { scale: 1, duration: 0.28, ease: 'back.out(2.2)' });
      }
    }, 1000);
  }

  function triggerFullPage() {
    runCountdownIfNeeded(selectedDelay, async () => {
      switchView('progressView');
      updateProgressUI(5, 'Scanning page...', 'Preparing viewport');
      try {
        const res = await chrome.runtime.sendMessage({
          type: 'SNAP_FULL_PAGE',
          options: {
            hideSticky: settings.hideSticky,
            hideScrollbars: settings.hideScrollbars,
            scrollDelay: settings.scrollDelay
          }
        });
        if (res && !res.ok && !res.cancelled) {
          switchView('mainView');
          showToast(res.error || 'Could not capture this page.');
        } else if (res && res.ok) {
          updateProgressUI(100, 'Captured!', 'Opening Studio...');
          setTimeout(() => window.close(), 340);
        }
      } catch (err) {
        switchView('mainView');
        showToast(err?.message || 'Capture failed.');
      }
    });
  }

  function triggerVisible() {
    runCountdownIfNeeded(selectedDelay, async () => {
      switchView('progressView');
      updateProgressUI(70, 'Capturing viewport...', 'Almost done');
      try {
        const res = await chrome.runtime.sendMessage({ type: 'SNAP_VISIBLE' });
        if (res && res.ok) {
          updateProgressUI(100, 'Done!', 'Opening Studio...');
          setTimeout(() => window.close(), 260);
        } else {
          switchView('mainView');
          showToast(res?.error || 'Could not capture viewport.');
        }
      } catch (err) {
        switchView('mainView');
        showToast(err?.message || 'Capture failed.');
      }
    });
  }

  function triggerRegion() {
    runCountdownIfNeeded(selectedDelay, async () => {
      try {
        const res = await chrome.runtime.sendMessage({ type: 'SNAP_REGION_START' });
        if (res && res.ok) {
          window.close();
        } else {
          switchView('mainView');
          showToast(res?.error || 'Cannot start region capture here.');
        }
      } catch (err) {
        switchView('mainView');
        showToast(err?.message || 'Cannot start region capture here.');
      }
    });
  }

  function triggerElementPick() {
    runCountdownIfNeeded(selectedDelay, async () => {
      try {
        const res = await chrome.runtime.sendMessage({ type: 'SNAP_ELEMENT_PICK_START' });
        if (res && res.ok) {
          window.close();
        } else {
          switchView('mainView');
          showToast(res?.error || 'Cannot start chat / scroll capture here.');
        }
      } catch (err) {
        switchView('mainView');
        showToast(err?.message || 'Cannot start chat / scroll capture here.');
      }
    });
  }

  function triggerColorPick() {
    chrome.runtime.sendMessage({ type: 'SNAP_COLOR_PICK_START' }).then((res) => {
      if (res && res.ok) window.close();
      else showToast(res?.error || 'Cannot pick colors on this page.');
    }).catch((err) => showToast(err?.message || 'Cannot pick colors here.'));
  }

  async function refreshColorCount() {
    const list = await SnapStorage.getColorHistory();
    const el = $('colorHistCount');
    if (el) el.textContent = String(list.length);
  }

  function formatHost(rawUrl) {
    if (!rawUrl) return 'Unknown page';
    try {
      return new URL(rawUrl).hostname.replace(/^www\./, '');
    } catch {
      return rawUrl.slice(0, 28);
    }
  }

  async function renderColorHistory() {
    const items = await SnapStorage.getColorHistory();
    const list = $('colorList');
    const empty = $('colorEmpty');
    list.innerHTML = '';
    refreshColorCount();

    if (items.length === 0) {
      empty.style.display = 'block';
      return;
    }
    empty.style.display = 'none';

    items.forEach((c) => {
      const row = document.createElement('div');
      row.className = 'color-item';
      const host = formatHost(c.url);
      row.innerHTML = `
        <div class="c-swatch" style="background:${c.hex}"></div>
        <div class="c-info">
          <div class="c-hex-row">
            <button class="c-copy hex-btn" title="Copy HEX">${c.hex}</button>
            <button class="c-copy rgb-btn" style="font-size:10px;font-weight:600" title="Copy RGB">RGB</button>
          </div>
          <div class="c-meta" title="${c.url || ''}">${host} • ${SnapStorage.formatTimeAgo(c.createdAt)}</div>
        </div>
        <button class="c-del" title="Remove">✕</button>
      `;
      row.querySelector('.hex-btn').addEventListener('click', () => {
        navigator.clipboard?.writeText(c.hex).catch(() => {});
        showToast(`Copied ${c.hex}`, false);
      });
      row.querySelector('.rgb-btn').addEventListener('click', () => {
        navigator.clipboard?.writeText(c.rgb).catch(() => {});
        showToast(`Copied ${c.rgb}`, false);
      });
      row.querySelector('.c-del').addEventListener('click', async () => {
        await SnapStorage.deleteColorEntry(c.id);
        gsap.to(row, { x: 16, opacity: 0, duration: 0.16, onComplete: renderColorHistory });
      });
      list.appendChild(row);
    });
    gsap.from('.color-item', { x: 10, opacity: 0, duration: 0.22, stagger: 0.03, ease: 'power2.out' });
  }

  async function init() {
    settings = await SnapStorage.getSettings();
    setTheme(settings.theme);

    animateSwitch($('toggleSticky'), settings.hideSticky, true);
    animateSwitch($('toggleScrollbars'), settings.hideScrollbars, true);

    gsap.from('.anim-item', {
      y: 14,
      opacity: 0,
      duration: 0.42,
      stagger: 0.055,
      ease: 'power3.out',
      clearProps: 'transform'
    });

    bindMicroInteractions();

    const bgState = await chrome.runtime.sendMessage({ type: 'SNAP_GET_STATE' }).catch(() => null);
    if (bgState?.capturing) {
      switchView('progressView');
      updateProgressUI(bgState.progress || 10, bgState.stepLabel || 'Scanning page...');
    }

    chrome.runtime.onMessage.addListener((msg) => {
      if (!msg?.type) return;
      if (msg.type === 'SNAP_PROGRESS') {
        updateProgressUI(
          msg.progress,
          msg.label,
          msg.total ? `Tile ${msg.current} / ${msg.total}` : 'Stitching locally...',
          msg.preview || null
        );
      } else if (msg.type === 'SNAP_DONE') {
        updateProgressUI(100, 'Captured!', 'Opening Studio...');
        setTimeout(() => window.close(), 280);
      } else if (msg.type === 'SNAP_CANCELLED') {
        switchView('mainView');
        showToast('Capture cancelled', false);
      } else if (msg.type === 'SNAP_ERROR') {
        switchView('mainView');
        showToast(msg.error || 'Capture failed');
      }
    });

    $('captureFullBtn').addEventListener('click', triggerFullPage);
    $('captureVisibleBtn').addEventListener('click', triggerVisible);
    $('captureRegionBtn').addEventListener('click', triggerRegion);
    $('captureElementBtn').addEventListener('click', triggerElementPick);
    $('colorPickBtn').addEventListener('click', triggerColorPick);
    $('copyTextCropBtn')?.addEventListener('click', () => {
      chrome.runtime.sendMessage({ type: 'SNAP_COPY_TEXT_START' }).then((r) => {
        if (r?.ok) window.close(); else showToast(r?.error || 'Cannot copy text on this page.');
      }).catch(() => showToast('Cannot copy text on this page.'));
    });
    $('liveRulerBtn').addEventListener('click', () => {
      chrome.runtime.sendMessage({ type: 'SNAP_LIVE_RULER_START' }).then((r) => {
        if (r?.ok) window.close(); else showToast(r?.error || 'Cannot run ruler here.');
      }).catch(() => showToast('Cannot run ruler here.'));
    });
    $('openDevKitBtn')?.addEventListener('click', () => switchView('devKitView'));
    $('devKitBackBtn')?.addEventListener('click', () => switchView('mainView'));
    document.querySelectorAll('[data-dk-tool]').forEach((btn) => {
      btn.addEventListener('click', () => {
        chrome.runtime.sendMessage({ type: 'SNAP_DEVKIT_RUN', tool: btn.dataset.dkTool }).then((r) => {
          if (r?.ok) window.close(); else showToast(r?.error || 'Cannot run tool here.');
        }).catch(() => showToast('Cannot run tool on this page.'));
      });
    });
    document.querySelectorAll('[data-vw]').forEach((btn) => {
      btn.addEventListener('click', () => {
        chrome.runtime.sendMessage({
          type: 'SNAP_DEVKIT_RESIZE',
          width: Number(btn.dataset.vw),
          height: Number(btn.dataset.vh)
        }).then((r) => {
          if (r?.ok) window.close(); else showToast(r?.error || 'Cannot resize window.');
        }).catch(() => showToast('Cannot resize window.'));
      });
    });
    $('tableCsvBtn')?.addEventListener('click', () => {
      chrome.runtime.sendMessage({ type: 'SNAP_TABLE_CSV_START' }).then((r) => {
        if (r?.ok) window.close(); else showToast(r?.error || 'Cannot export table here.');
      }).catch(() => showToast('Cannot export table here.'));
    });
    $('colorHistoryBtn').addEventListener('click', () => {
      switchView('colorHistoryView');
      renderColorHistory();
    });
    $('colorBackBtn').addEventListener('click', () => switchView('mainView'));
    $('clearColorsBtn').addEventListener('click', async () => {
      await SnapStorage.clearColorHistory();
      renderColorHistory();
      showToast('Color history cleared', false);
    });
    refreshColorCount();

    // Quick Focus Score readout + 1-click Pause/Resume inside footer pill (zero extra popup height!)
    try {
      const [fCfg, fDay] = await Promise.all([SnapFocus.getConfig(), SnapFocus.getDayData()]);
      const { score } = SnapFocus.computeScore(fDay);
      const quickEl = $('popFocusQuick');
      const toggleEl = $('popFocusToggleBtn');
      const renderPopFocus = (cfg, day) => {
        const sc = SnapFocus.computeScore(day).score;
        if (quickEl) quickEl.textContent = cfg.enabled ? `Focus ${sc} • ${day.reelsCount + day.shortsCount} Reels` : 'Focus Paused';
        if (toggleEl) {
          toggleEl.textContent = cfg.enabled ? '⏸' : '▶';
          toggleEl.classList.toggle('paused', !cfg.enabled);
          toggleEl.title = cfg.enabled ? 'Pause Focus tracking' : 'Resume Focus tracking';
        }
      };
      renderPopFocus(fCfg, fDay);
      if (toggleEl) {
        toggleEl.addEventListener('click', async (e) => {
          e.stopPropagation();
          const cur = await SnapFocus.getConfig();
          const next = await SnapFocus.saveConfig({ enabled: !cur.enabled });
          const curDay = await SnapFocus.getDayData();
          renderPopFocus(next, curDay);
          showToast(next.enabled ? 'Focus tracking ON' : 'Focus tracking paused', false);
        });
      }
      const openFocus = $('popOpenFocusLink');
      if (openFocus) {
        openFocus.addEventListener('click', (e) => {
          e.stopPropagation();
          chrome.tabs.create({ url: chrome.runtime.getURL('src/editor/editor.html?view=focus') });
        });
      }
    } catch {}

    $('cancelBtn').addEventListener('click', async () => {
      if (countdownTimer) {
        clearInterval(countdownTimer);
        countdownTimer = null;
        gsap.killTweensOf($('progressFill'));
        $('countdownPill').style.display = 'none';
        switchView('mainView');
        return;
      }
      await chrome.runtime.sendMessage({ type: 'SNAP_CANCEL' }).catch(() => {});
      switchView('mainView');
    });

    document.querySelectorAll('#delayGroup .pill').forEach((pill) => {
      pill.addEventListener('click', () => {
        document.querySelectorAll('#delayGroup .pill').forEach((p) => p.classList.remove('active'));
        pill.classList.add('active');
        selectedDelay = Number(pill.dataset.delay) || 0;
        gsap.fromTo(pill, { scale: 0.9 }, { scale: 1, duration: 0.24, ease: 'back.out(2.2)' });
      });
    });

    $('toggleSticky').addEventListener('click', async () => {
      settings = await SnapStorage.saveSettings({ hideSticky: !settings.hideSticky });
      animateSwitch($('toggleSticky'), settings.hideSticky);
    });

    $('toggleScrollbars').addEventListener('click', async () => {
      settings = await SnapStorage.saveSettings({ hideScrollbars: !settings.hideScrollbars });
      animateSwitch($('toggleScrollbars'), settings.hideScrollbars);
    });

    $('themeBtn').addEventListener('click', async () => {
      const next = settings.theme === 'dark' ? 'light' : 'dark';
      settings = await SnapStorage.saveSettings({ theme: next });
      setTheme(next);
      gsap.fromTo($('themeBtn'), { rotate: -35, scale: 0.85 }, { rotate: 0, scale: 1, duration: 0.3, ease: 'back.out(2)' });
    });

    $('privacyBtn').addEventListener('click', () => {
      switchView('privacyView');
      gsap.from('#privacyView .audit-item', {
        x: 12,
        opacity: 0,
        duration: 0.28,
        stagger: 0.05,
        ease: 'power2.out'
      });
    });
    $('privacyBackBtn').addEventListener('click', () => switchView('mainView'));

    $('historyBtn').addEventListener('click', () => {
      chrome.tabs.create({ url: chrome.runtime.getURL('src/editor/editor.html?view=history') });
    });
    $('settingsBtn').addEventListener('click', () => {
      chrome.tabs.create({ url: chrome.runtime.getURL('src/editor/editor.html?view=settings') });
    });
  }

  document.addEventListener('DOMContentLoaded', init);
})();

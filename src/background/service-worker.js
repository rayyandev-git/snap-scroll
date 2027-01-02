/**
 * SnapScroll Background Service Worker (Manifest V3)
 * Zero external requests, zero background URL reading.
 * Only interacts with the active tab when explicitly triggered by the user.
 */

importScripts('../shared/storage.js', '../shared/focus-store.js');

const state = {
  capturing: false,
  cancelled: false,
  progress: 0,
  stepLabel: ''
};

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function broadcast(msg) {
  chrome.runtime.sendMessage(msg).catch(() => {
    // Popup might be closed during capture — safe to ignore
  });
}

function setBadge(text, color = '#6366f1') {
  chrome.action.setBadgeText({ text });
  if (text) {
    chrome.action.setBadgeBackgroundColor({ color });
  }
}

async function captureTabSafe(windowId, retries = 4) {
  for (let i = 0; i < retries; i++) {
    try {
      return await chrome.tabs.captureVisibleTab(windowId, { format: 'png' });
    } catch (err) {
      const msg = String(err?.message || err);
      if (msg.includes('MAX_CAPTURE_VISIBLE_TAB_CALLS_PER_SECOND') || msg.includes('quota')) {
        await sleep(550 + i * 180);
        continue;
      }
      throw err;
    }
  }
  throw new Error('Capture rate limit exceeded. Please try again.');
}

async function ensureContentScript(tabId) {
  try {
    const resp = await chrome.tabs.sendMessage(tabId, { type: 'SNAP_PING' });
    if (resp?.ok) return;
  } catch {
    // Not injected yet
  }
  await chrome.scripting.executeScript({
    target: { tabId },
    files: ['src/content/capture.js']
  });
}

async function getActiveTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab || !tab.id) throw new Error('No active tab found.');
  const url = tab.url || '';
  if (
    url.startsWith('chrome://') ||
    url.startsWith('chrome-extension://') ||
    url.startsWith('edge://') ||
    url.startsWith('extension://') ||
    url.startsWith('about:') ||
    url.startsWith('https://chrome.google.com/webstore') ||
    url.startsWith('https://chromewebstore.google.com') ||
    url.startsWith('https://microsoftedge.microsoft.com/addons')
  ) {
    throw new Error('This browser protects system & Add-on Store pages from screenshot capture.');
  }
  return tab;
}

async function openEditorWithSession(sessionId, mode = 'editor') {
  const url = chrome.runtime.getURL(`src/editor/editor.html?session=${encodeURIComponent(sessionId)}&view=${mode}`);
  await chrome.tabs.create({ url });
}

// Shared helper: runs optional Auto-Blur & Option A Text Layer across ALL 4 capture modes
async function collectCaptureExtras(tabId, settings, mode) {
  let redactRects = [];
  let textBlocks = [];
  let chatText = '';
  try {
    await ensureContentScript(tabId);
    if (settings.autoBlur) {
      const det = await chrome.tabs.sendMessage(tabId, { type: 'SNAP_DETECT_SENSITIVE', mode }).catch(() => null);
      if (det?.ok && Array.isArray(det.rects)) redactRects = det.rects;
    }
    if (settings.copyTextEnabled !== false) {
      const tx = await chrome.tabs.sendMessage(tabId, { type: 'SNAP_COLLECT_TEXT', mode }).catch(() => null);
      if (tx?.ok && Array.isArray(tx.blocks)) textBlocks = tx.blocks;
    }
    if (mode === 'element') {
      const ct = await chrome.tabs.sendMessage(tabId, { type: 'SNAP_COLLECT_CHAT_TEXT' }).catch(() => null);
      if (ct?.ok && ct.text) chatText = ct.text;
    }
  } catch {}
  return { redactRects, textBlocks, chatText };
}

async function handleFullPageCapture(options = {}) {
  if (state.capturing) throw new Error('A capture is already in progress.');

  const settings = await SnapStorage.getSettings();
  const hideSticky = options.hideSticky ?? settings.hideSticky;
  const hideScrollbars = options.hideScrollbars ?? settings.hideScrollbars;
  const scrollDelay = Math.max(200, Number(options.scrollDelay ?? settings.scrollDelay) || 480);

  const tab = await getActiveTab();
  state.capturing = true;
  state.cancelled = false;
  state.progress = 2;
  state.stepLabel = 'Preparing page...';
  setBadge('...');

  let injected = false;
  try {
    await ensureContentScript(tab.id);
    injected = true;

    const info = await chrome.tabs.sendMessage(tab.id, {
      type: 'SNAP_PREPARE',
      hideScrollbars
    });

    if (!info || !info.ok) {
      throw new Error(info?.error || 'Could not measure page dimensions.');
    }

    const { totalWidth, totalHeight, viewportWidth, viewportHeight, dpr, isAnimatedSite } = info;
    // Animated GSAP/Framer/AOS sites need a gentle extra settle wait so cards & entrance physics finish loading
    const effectiveDelay = isAnimatedSite ? Math.max(scrollDelay, 1050) : Math.max(scrollDelay, 500);
    const title = tab.title || 'Untitled Page';
    const maxScrollY = Math.max(0, totalHeight - viewportHeight);

    // Build scroll stops covering the full page cleanly
    const stops = [];
    if (maxScrollY === 0) {
      stops.push(0);
    } else {
      for (let y = 0; y < maxScrollY; y += viewportHeight) {
        stops.push(y);
      }
      stops.push(maxScrollY);
    }

    let maxActualY = 0;
    const tiles = [];
    for (let i = 0; i < stops.length; i++) {
      if (state.cancelled) {
        throw new Error('CANCELLED');
      }

      const targetY = stops[i];
      const pct = Math.round((i / stops.length) * 90) + 5;
      state.progress = pct;
      state.stepLabel = `Capturing section ${i + 1} of ${stops.length}...`;
      setBadge(`${i + 1}/${stops.length}`);
      broadcast({
        type: 'SNAP_PROGRESS',
        progress: pct,
        label: state.stepLabel,
        current: i + 1,
        total: stops.length
      });

      await chrome.tabs.sendMessage(tab.id, {
        type: 'SNAP_PILL_UPDATE',
        text: `Capturing ${i + 1} / ${stops.length}`
      }).catch(() => {});

      const scrollResp = await chrome.tabs.sendMessage(tab.id, {
        type: 'SNAP_SCROLL_TO',
        y: targetY,
        hideSticky: hideSticky && i > 0
      });

      // Wait for paint, lazy images & scroll-triggered entrance animations
      await sleep(i === 0 ? (isAnimatedSite ? 550 : Math.min(scrollDelay, 320)) : effectiveDelay);

      if (state.cancelled) {
        throw new Error('CANCELLED');
      }

      // Hide floating pill strictly during screenshot frame so it never appears in output
      await chrome.tabs.sendMessage(tab.id, { type: 'SNAP_PILL_VISIBLE', visible: false }).catch(() => {});
      await sleep(60);
      const dataUrl = await captureTabSafe(tab.windowId);
      await chrome.tabs.sendMessage(tab.id, { type: 'SNAP_PILL_VISIBLE', visible: true }).catch(() => {});
      // Broadcast live preview frame straight into the Popup scanner!
      broadcast({
        type: 'SNAP_PROGRESS',
        progress: Math.min(94, pct + Math.round(90 / stops.length)),
        label: `Snapped section ${i + 1} of ${stops.length}`,
        current: i + 1,
        total: stops.length,
        preview: dataUrl
      });
      const actualY = scrollResp?.actualY ?? targetY;
      if (actualY > maxActualY) maxActualY = actualY;
      tiles.push({
        dataUrl,
        y: actualY,
        x: 0
      });
    }

    // Account for pages that expanded while scrolling (lazy content / dynamic sections)
    const finalTotalHeight = Math.max(totalHeight, maxActualY + viewportHeight);

    // Collect optional Auto-Blur rects + Option A lightweight text layer
    const { redactRects, textBlocks } = await collectCaptureExtras(tab.id, settings, 'fullpage');

    // Restore page immediately before opening editor
    await chrome.tabs.sendMessage(tab.id, { type: 'SNAP_CLEANUP' }).catch(() => {});
    injected = false;

    state.progress = 96;
    state.stepLabel = 'Stitching full page...';
    broadcast({ type: 'SNAP_PROGRESS', progress: 96, label: state.stepLabel });

    const sessionId = `sess_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    await SnapStorage.saveTempSession({
      id: sessionId,
      mode: 'fullpage',
      title,
      // Privacy first: only store page URL if user explicitly enabled it in Settings
      url: settings.savePageUrl ? (tab.url || '') : '',
      totalWidth,
      totalHeight: finalTotalHeight,
      viewportWidth,
      viewportHeight,
      dpr: dpr || 1,
      tiles,
      redactRects,
      textBlocks,
      createdAt: Date.now()
    });

    state.progress = 100;
    state.stepLabel = 'Done!';
    setBadge('');
    broadcast({ type: 'SNAP_DONE', sessionId });

    await openEditorWithSession(sessionId);
    return { ok: true, sessionId };
  } catch (err) {
    if (injected) {
      await chrome.tabs.sendMessage(tab.id, { type: 'SNAP_CLEANUP' }).catch(() => {});
    }
    setBadge('');
    if (err?.message === 'CANCELLED') {
      broadcast({ type: 'SNAP_CANCELLED' });
      return { ok: false, cancelled: true };
    }
    broadcast({ type: 'SNAP_ERROR', error: err?.message || 'Capture failed.' });
    return { ok: false, error: err?.message || 'Capture failed.' };
  } finally {
    state.capturing = false;
    state.cancelled = false;
  }
}

async function handleVisibleCapture() {
  if (state.capturing) throw new Error('A capture is already in progress.');
  const settings = await SnapStorage.getSettings();
  const tab = await getActiveTab();
  state.capturing = true;
  setBadge('...');

  try {
    const { redactRects, textBlocks } = await collectCaptureExtras(tab.id, settings, 'visible');
    const dataUrl = await captureTabSafe(tab.windowId);
    const sessionId = `sess_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    await SnapStorage.saveTempSession({
      id: sessionId,
      mode: 'visible',
      title: tab.title || 'Visible Area',
      url: settings.savePageUrl ? (tab.url || '') : '',
      tiles: [{ dataUrl, x: 0, y: 0 }],
      dpr: 1,
      viewportWidth: tab.width || 0,
      viewportHeight: tab.height || 0,
      redactRects,
      textBlocks,
      createdAt: Date.now()
    });
    setBadge('');
    broadcast({ type: 'SNAP_DONE', sessionId });
    await openEditorWithSession(sessionId);
    return { ok: true, sessionId };
  } catch (err) {
    setBadge('');
    broadcast({ type: 'SNAP_ERROR', error: err?.message || 'Capture failed.' });
    return { ok: false, error: err?.message || 'Capture failed.' };
  } finally {
    state.capturing = false;
  }
}

async function startRegionSelect() {
  const tab = await getActiveTab();
  await ensureContentScript(tab.id);
  await chrome.tabs.sendMessage(tab.id, { type: 'SNAP_START_REGION' });
  return { ok: true };
}

async function finalizeRegionCapture(rect, senderTab) {
  const settings = await SnapStorage.getSettings();
  const tab = senderTab || (await getActiveTab());
  setBadge('...');
  try {
    // Allow overlay removal frame to settle
    await sleep(120);
    const { redactRects, textBlocks } = await collectCaptureExtras(tab.id, settings, 'region');
    const dataUrl = await captureTabSafe(tab.windowId);
    const sessionId = `sess_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    await SnapStorage.saveTempSession({
      id: sessionId,
      mode: 'region',
      title: tab.title || 'Selected Area',
      url: settings.savePageUrl ? (tab.url || '') : '',
      tiles: [{ dataUrl, x: 0, y: 0 }],
      cropRect: rect,
      dpr: rect.dpr || 1,
      redactRects,
      textBlocks,
      createdAt: Date.now()
    });
    setBadge('');
    await openEditorWithSession(sessionId);
    return { ok: true, sessionId };
  } catch (err) {
    setBadge('');
    return { ok: false, error: err?.message || 'Region capture failed.' };
  }
}

async function startElementPick() {
  const tab = await getActiveTab();
  await ensureContentScript(tab.id);
  await chrome.tabs.sendMessage(tab.id, { type: 'SNAP_START_ELEMENT_PICK' });
  return { ok: true };
}

async function handleElementCapture(info, senderTab) {
  if (state.capturing) return { ok: false, error: 'A capture is already in progress.' };
  const settings = await SnapStorage.getSettings();
  const scrollDelay = Math.max(250, Number(settings.scrollDelay) || 480);
  const tab = senderTab || (await getActiveTab());

  state.capturing = true;
  state.cancelled = false;
  setBadge('...');

  try {
    const prep = await chrome.tabs.sendMessage(tab.id, {
      type: 'SNAP_EL_PREPARE',
      hideScrollbars: settings.hideScrollbars
    });
    if (!prep || !prep.ok) throw new Error(prep?.error || 'Could not prepare scrollable container.');

    const { rect, scrollHeight, clientHeight, dpr } = prep;
    const maxScroll = Math.max(0, scrollHeight - clientHeight);
    const stops = [];
    if (maxScroll === 0) {
      stops.push(0);
    } else {
      for (let y = 0; y < maxScroll; y += clientHeight) stops.push(y);
      stops.push(maxScroll);
    }

    const tiles = [];
    for (let i = 0; i < stops.length; i++) {
      if (state.cancelled) throw new Error('CANCELLED');
      const targetY = stops[i];
      const pct = Math.round((i / stops.length) * 90) + 5;
      setBadge(`${i + 1}/${stops.length}`);

      await chrome.tabs.sendMessage(tab.id, {
        type: 'SNAP_PILL_UPDATE',
        text: `Capturing chat ${i + 1} / ${stops.length}`
      }).catch(() => {});

      const resp = await chrome.tabs.sendMessage(tab.id, { type: 'SNAP_EL_SCROLL_TO', y: targetY });
      await sleep(i === 0 ? 280 : Math.max(scrollDelay, 480));
      if (state.cancelled) throw new Error('CANCELLED');

      await chrome.tabs.sendMessage(tab.id, { type: 'SNAP_PILL_VISIBLE', visible: false }).catch(() => {});
      await sleep(30);
      const dataUrl = await captureTabSafe(tab.windowId);
      await chrome.tabs.sendMessage(tab.id, { type: 'SNAP_PILL_VISIBLE', visible: true }).catch(() => {});

      tiles.push({ dataUrl, y: resp?.actualY ?? targetY });
      broadcast({
        type: 'SNAP_PROGRESS',
        progress: Math.min(95, pct + Math.round(90 / stops.length)),
        label: `Snapped chat ${i + 1} of ${stops.length}`,
        current: i + 1,
        total: stops.length,
        preview: dataUrl
      });
    }

    const { redactRects, chatText } = await collectCaptureExtras(tab.id, settings, 'element');
    await chrome.tabs.sendMessage(tab.id, { type: 'SNAP_EL_CLEANUP' }).catch(() => {});

    const sessionId = `sess_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    await SnapStorage.saveTempSession({
      id: sessionId,
      mode: 'element',
      title: `${tab.title || 'Page'} - Chat`,
      url: settings.savePageUrl ? (tab.url || '') : '',
      elementRect: rect,
      totalHeight: scrollHeight,
      clientHeight,
      viewportWidth: info?.viewportWidth || 0,
      viewportHeight: info?.viewportHeight || 0,
      dpr: dpr || 1,
      tiles,
      redactRects,
      chatText,
      createdAt: Date.now()
    });

    setBadge('');
    broadcast({ type: 'SNAP_DONE', sessionId });
    await openEditorWithSession(sessionId);
    return { ok: true, sessionId };
  } catch (err) {
    await chrome.tabs.sendMessage(tab.id, { type: 'SNAP_EL_CLEANUP' }).catch(() => {});
    setBadge('');
    if (err?.message === 'CANCELLED') {
      broadcast({ type: 'SNAP_CANCELLED' });
      return { ok: false, cancelled: true };
    }
    broadcast({ type: 'SNAP_ERROR', error: err?.message || 'Chat capture failed.' });
    return { ok: false, error: err?.message || 'Chat capture failed.' };
  } finally {
    state.capturing = false;
    state.cancelled = false;
  }
}

async function startColorPick() {
  const tab = await getActiveTab();
  const dataUrl = await captureTabSafe(tab.windowId);
  await ensureContentScript(tab.id);
  await chrome.tabs.sendMessage(tab.id, {
    type: 'SNAP_START_COLOR_PICK',
    dataUrl,
    sourceUrl: tab.url || ''
  });
  return { ok: true };
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg || !msg.type) return false;

  if (msg.type === 'SNAP_GET_STATE') {
    sendResponse({ ...state });
    return false;
  }

  if (msg.type === 'SNAP_CANCEL') {
    state.cancelled = true;
    sendResponse({ ok: true });
    return false;
  }

  if (msg.type === 'SNAP_FULL_PAGE') {
    handleFullPageCapture(msg.options || {}).then(sendResponse);
    return true;
  }

  if (msg.type === 'SNAP_VISIBLE') {
    handleVisibleCapture().then(sendResponse);
    return true;
  }

  if (msg.type === 'SNAP_REGION_START') {
    startRegionSelect().then(sendResponse).catch((e) => sendResponse({ ok: false, error: e.message }));
    return true;
  }

  if (msg.type === 'SNAP_REGION_SELECTED') {
    finalizeRegionCapture(msg.rect, sender.tab).then(sendResponse);
    return true;
  }

  if (msg.type === 'SNAP_ELEMENT_PICK_START') {
    startElementPick().then(sendResponse).catch((e) => sendResponse({ ok: false, error: e.message }));
    return true;
  }

  if (msg.type === 'SNAP_ELEMENT_SELECTED') {
    handleElementCapture(msg.info, sender.tab).then(sendResponse);
    return true;
  }

  if (msg.type === 'SNAP_COLOR_PICK_START') {
    startColorPick().then(sendResponse).catch((e) => sendResponse({ ok: false, error: e.message }));
    return true;
  }

  if (msg.type === 'SNAP_COLOR_PICKED') {
    SnapStorage.addColorEntry({
      hex: msg.hex,
      rgb: msg.rgb,
      url: msg.url || ''
    }).then((rec) => sendResponse({ ok: true, rec })).catch((e) => sendResponse({ ok: false, error: e.message }));
    return true;
  }

  if (msg.type === 'SNAP_LIVE_RULER_START') {
    getActiveTab().then(async (tab) => {
      await ensureContentScript(tab.id);
      await chrome.tabs.sendMessage(tab.id, { type: 'SNAP_START_RULER' });
      sendResponse({ ok: true });
    }).catch((e) => sendResponse({ ok: false, error: e.message }));
    return true;
  }

  if (msg.type === 'SNAP_TABLE_CSV_START') {
    getActiveTab().then(async (tab) => {
      await ensureContentScript(tab.id);
      await chrome.tabs.sendMessage(tab.id, { type: 'SNAP_START_TABLE_CSV' });
      sendResponse({ ok: true });
    }).catch((e) => sendResponse({ ok: false, error: e.message }));
    return true;
  }

  if (msg.type === 'SNAP_COPY_TEXT_START') {
    getActiveTab().then(async (tab) => {
      await ensureContentScript(tab.id);
      await chrome.tabs.sendMessage(tab.id, { type: 'SNAP_START_COPY_TEXT' });
      sendResponse({ ok: true });
    }).catch((e) => sendResponse({ ok: false, error: e.message }));
    return true;
  }

  if (msg.type === 'SNAP_DEVKIT_RUN') {
    getActiveTab().then(async (tab) => {
      await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['src/content/devkit.js'] });
      await chrome.tabs.sendMessage(tab.id, { type: 'SNAP_DEVKIT_TOOL', tool: msg.tool });
      sendResponse({ ok: true });
    }).catch((e) => sendResponse({ ok: false, error: e.message }));
    return true;
  }

  if (msg.type === 'SNAP_DEVKIT_RESIZE') {
    chrome.windows.getCurrent().then(async (win) => {
      await chrome.windows.update(win.id, {
        width: Math.max(360, Number(msg.width) || 1366),
        height: Math.max(500, Number(msg.height) || 768),
        state: 'normal'
      });
      sendResponse({ ok: true });
    }).catch((e) => sendResponse({ ok: false, error: e.message }));
    return true;
  }

  return false;
});

chrome.commands.onCommand.addListener((command) => {
  if (command === 'capture-full-page') {
    handleFullPageCapture();
  } else if (command === 'capture-visible') {
    handleVisibleCapture();
  } else if (command === 'capture-region') {
    startRegionSelect().catch(() => {});
  }
});

// =========================
// Local Focus & Productivity Tracker Engine (100% On-Device)
// =========================
const focusRuntime = {
  lastHost: '',
  lastTitle: '',
  lastCategory: 'neutral',
  lastTickTs: Date.now(),
  curSessionSec: 0,
  isIdle: false
};

chrome.idle.setDetectionInterval(60);
chrome.idle.onStateChanged.addListener((newState) => {
  focusRuntime.isIdle = newState !== 'active';
  focusRuntime.lastTickTs = Date.now();
});

async function isActiveTabPlayingVideo(tabId) {
  if (!tabId) return false;
  return new Promise((resolve) => {
    try {
      chrome.tabs.sendMessage(tabId, { type: 'FOCUS_CHECK_VIDEO_PLAYING' }, (res) => {
        if (chrome.runtime.lastError) return resolve(false);
        resolve(!!res?.playing);
      });
    } catch {
      resolve(false);
    }
  });
}

async function recordFocusTick() {
  const cfg = await SnapFocus.getConfig();
  if (!cfg.enabled) {
    focusRuntime.lastTickTs = Date.now();
    return;
  }

  const queryOpts = cfg.scope === 'window' && cfg.targetWindowId
    ? { active: true, windowId: cfg.targetWindowId }
    : { active: true, lastFocusedWindow: true };

  const [activeTab] = await chrome.tabs.query(queryOpts).catch(() => []);

  // Smart Video Idle Fix: keep tracking if user is watching a video without moving mouse
  if (focusRuntime.isIdle) {
    const playing = await isActiveTabPlayingVideo(activeTab?.id);
    if (!playing) {
      focusRuntime.lastTickTs = Date.now();
      return;
    }
  }

  const now = Date.now();
  const deltaSec = Math.min(30, Math.max(1, Math.round((now - focusRuntime.lastTickTs) / 1000)));
  focusRuntime.lastTickTs = now;

  const allTabs = await chrome.tabs.query(
    cfg.scope === 'window' && cfg.targetWindowId ? { windowId: cfg.targetWindowId } : {}
  ).catch(() => []);

  const day = await SnapFocus.getDayData();
  day.activeTabs = allTabs.filter((t) => t.active).length;
  day.inactiveTabs = Math.max(0, allTabs.length - day.activeTabs);

  if (!activeTab || !activeTab.url) {
    await SnapFocus.saveDayData(day);
    return;
  }

  const host = SnapFocus.cleanHost(activeTab.url);
  if (!host || SnapFocus.isExcludedHost(host, cfg.excludedDomains)) {
    await SnapFocus.saveDayData(day);
    return;
  }

  let path = '';
  try { path = new URL(activeTab.url).pathname; } catch {}

  let cat = SnapFocus.classifyDomain(host, path, cfg.customRules);
  if (host.includes('youtube.com') && path === '/watch' && !(cfg.customRules && cfg.customRules[host])) {
    cat = SnapFocus.classifyYouTubeTitle(activeTab.title || '', 'long');
  }

  // Detect Boredom / Distraction Switch Transition
  if (focusRuntime.lastHost && focusRuntime.lastHost !== host) {
    day.switches = (day.switches || 0) + 1;
    if (
      focusRuntime.curSessionSec >= 20 &&
      focusRuntime.lastCategory !== 'distraction' &&
      cat === 'distraction'
    ) {
      day.transitions = day.transitions || [];
      day.transitions.unshift({
        fromDomain: focusRuntime.lastHost,
        fromTitle: (focusRuntime.lastTitle || focusRuntime.lastHost).slice(0, 64),
        watchedSec: focusRuntime.curSessionSec,
        toDomain: host,
        ts: now
      });
      day.transitions = day.transitions.slice(0, 25);
    }
    focusRuntime.curSessionSec = 0;
  }

  focusRuntime.lastHost = host;
  focusRuntime.lastTitle = activeTab.title || host;
  focusRuntime.lastCategory = cat;
  focusRuntime.curSessionSec += deltaSec;

  if (cat === 'productive') day.productiveSec = (day.productiveSec || 0) + deltaSec;
  else if (cat === 'music') day.musicSec = (day.musicSec || 0) + deltaSec;
  else if (cat === 'distraction') day.distractionSec = (day.distractionSec || 0) + deltaSec;
  else day.neutralSec = (day.neutralSec || 0) + deltaSec;

  if (SnapFocus.isChatHost(host, path)) {
    day.chatSec = (day.chatSec || 0) + deltaSec;
  }

  day.domains = day.domains || {};
  const existing = day.domains[host] || { sec: 0, category: cat, title: host };
  existing.sec += deltaSec;
  existing.category = cat;
  day.domains[host] = existing;

  await SnapFocus.saveDayData(day);
}

// Run lightweight alarm every 30s (MV3 minimum for reliable background wakes)
chrome.alarms.create('snapFocusTick', { periodInMinutes: 0.5 });
SnapStorage.getSettings().then((s) => SnapFocus.pruneOldDays(Number(s.focusRetentionDays) || 30)).catch(() => {});
chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === 'snapFocusTick') {
    recordFocusTick().catch(() => {});
  }
});

// Listen for instant YouTube / Reels events from focus-monitor.js
chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (!msg?.type || !msg.type.startsWith('FOCUS_')) return false;

  if (msg.type === 'FOCUS_FORCE_TICK') {
    recordFocusTick()
      .then(() => sendResponse({ ok: true }))
      .catch(() => sendResponse({ ok: false }));
    return true;
  }

  if (msg.type === 'FOCUS_GET_REEL_STATUS') {
    Promise.all([SnapFocus.getConfig(), SnapFocus.getDayData()])
      .then(([cfg, day]) => sendResponse({
        ok: true,
        enabled: !!cfg.enabled,
        count: (day.reelsCount || 0) + (day.shortsCount || 0),
        limit: cfg.reelsDailyLimit || 20
      }))
      .catch(() => sendResponse({ ok: false }));
    return true;
  }

  (async () => {
    const cfg = await SnapFocus.getConfig();
    if (!cfg.enabled) {
      sendResponse({ ok: true, enabled: false });
      return;
    }
    const senderHost = _sender?.tab?.url ? SnapFocus.cleanHost(_sender.tab.url) : '';
    if (senderHost && SnapFocus.isExcludedHost(senderHost, cfg.excludedDomains)) {
      sendResponse({ ok: true, excluded: true });
      return;
    }
    const day = await SnapFocus.getDayData();
    day.seenReelIds = Array.isArray(day.seenReelIds) ? day.seenReelIds : [];
    day.reelLogs = Array.isArray(day.reelLogs) ? day.reelLogs : [];

    const ensureReelEntry = (id, platform, caption = '', durationSec = 0) => {
      let entry = day.reelLogs.find((r) => r.id === id);
      if (!entry) {
        const cat = SnapFocus.classifyMediaContent({ title: caption, caption, kind: 'short' });
        entry = {
          id,
          platform: platform || 'instagram',
          caption: (caption || '').slice(0, 140),
          watchedSec: 0,
          durationSec: durationSec || 0,
          replays: 0,
          views: 1,
          firstSeenTs: Date.now(),
          lastSeenTs: Date.now(),
          category: cat
        };
        entry.rating = SnapFocus.rateReelEntry(entry);
        day.reelLogs.unshift(entry);
        day.reelLogs = day.reelLogs.slice(0, 60);
      } else {
        if (caption && !entry.caption) {
          entry.caption = caption.slice(0, 140);
          entry.category = SnapFocus.classifyMediaContent({ title: caption, caption, kind: 'short' });
        }
        if (durationSec > 0) entry.durationSec = durationSec;
        entry.views = Math.max(1, entry.views || 1);
        entry.lastSeenTs = Date.now();
        entry.rating = SnapFocus.rateReelEntry(entry);
      }
      return entry;
    };

    if (msg.type === 'FOCUS_REEL_SCROLLED') {
      const id = String(msg.id || '').slice(0, 80);
      if (!id || !day.seenReelIds.includes(id)) {
        if (id) {
          day.seenReelIds.push(id);
          if (day.seenReelIds.length > 500) day.seenReelIds = day.seenReelIds.slice(-500);
        }
        day.reelsCount = (day.reelsCount || 0) + 1;
      }
      if (id) {
        const existed = day.reelLogs.find((r) => r.id === id);
        const entry = ensureReelEntry(id, msg.platform || 'instagram', msg.caption || '', msg.durationSec || 0);
        // If user came back to the same reel after 10s, count as another watch in the same row
        if (existed && Date.now() - (existed.lastSeenTs || 0) > 10000) {
          entry.views = (entry.views || 1) + 1;
          entry.rating = SnapFocus.rateReelEntry(entry);
        }
      }
      await SnapFocus.saveDayData(day);
      sendResponse({
        ok: true,
        enabled: true,
        count: (day.reelsCount || 0) + (day.shortsCount || 0),
        limit: cfg.reelsDailyLimit || 20
      });
      return;
    } else if (msg.type === 'FOCUS_SHORT_SCROLLED') {
      const id = String(msg.id || '').slice(0, 80);
      if (!id || !day.seenReelIds.includes(id)) {
        if (id) {
          day.seenReelIds.push(id);
          if (day.seenReelIds.length > 500) day.seenReelIds = day.seenReelIds.slice(-500);
        }
        day.shortsCount = (day.shortsCount || 0) + 1;
      }
      if (id) ensureReelEntry(id, 'youtube', msg.caption || '', msg.durationSec || 0);
      await SnapFocus.saveDayData(day);
      sendResponse({
        ok: true,
        enabled: true,
        count: (day.reelsCount || 0) + (day.shortsCount || 0),
        limit: cfg.reelsDailyLimit || 20
      });
      return;
    } else if (msg.type === 'FOCUS_REEL_REPLAY') {
      const id = String(msg.id || '').slice(0, 80);
      if (id) {
        const entry = ensureReelEntry(id, msg.platform || 'instagram', msg.caption || '', msg.durationSec || 0);
        entry.replays = (entry.replays || 0) + 1;
        entry.rating = SnapFocus.rateReelEntry(entry);
        await SnapFocus.saveDayData(day);
      }
      sendResponse({ ok: true });
      return;
    } else if (msg.type === 'FOCUS_REEL_WATCH_TICK') {
      const id = String(msg.id || '').slice(0, 80);
      if (id) {
        const entry = ensureReelEntry(id, msg.platform || 'instagram', msg.caption || '', msg.durationSec || 0);
        entry.watchedSec = (entry.watchedSec || 0) + Math.min(12, Math.max(1, msg.watchedDelta || 5));
        entry.rating = SnapFocus.rateReelEntry(entry);
        await SnapFocus.saveDayData(day);
      }
      sendResponse({ ok: true });
      return;
    } else if (msg.type === 'FOCUS_YT_TICK') {
      day.youtubeLogs = day.youtubeLogs || [];
      let item = day.youtubeLogs.find((y) => y.id === msg.id);
      if (!item) {
        item = {
          id: msg.id,
          title: msg.title || 'YouTube Video',
          channel: msg.channel || '',
          caption: (msg.caption || '').slice(0, 160),
          kind: msg.kind || 'long',
          watchedSec: 0,
          durationSec: msg.durationSec || 0,
          category: SnapFocus.classifyMediaContent({
            title: msg.title || '',
            channel: msg.channel || '',
            caption: msg.caption || '',
            kind: msg.kind || 'long'
          }),
          ts: Date.now()
        };
        day.youtubeLogs.unshift(item);
        day.youtubeLogs = day.youtubeLogs.slice(0, 40);
      }
      const addSec = Math.max(0, Math.round(Number(msg.watchedDelta) || 0));
      item.watchedSec = Math.min(item.durationSec || 999999, (item.watchedSec || 0) + addSec);
      if (msg.durationSec > 0) item.durationSec = msg.durationSec;
      if (msg.title && msg.title !== 'YouTube') item.title = msg.title;
      if (msg.channel) item.channel = msg.channel;
      if (msg.caption && !item.caption) item.caption = msg.caption.slice(0, 160);
      item.ts = Date.now();
      await SnapFocus.saveDayData(day);
    }
    sendResponse({ ok: true });
  })().catch(() => sendResponse({ ok: false }));

  return true;
});

// Trigger quick tick when switching tabs
chrome.tabs.onActivated.addListener(() => {
  recordFocusTick().catch(() => {});
});

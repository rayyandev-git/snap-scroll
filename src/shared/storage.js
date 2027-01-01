/**
 * SnapScroll Local Storage & IndexedDB Manager
 * 100% local, zero network calls, zero URL tracking by default.
 */

const SnapStorage = (() => {
  const DB_NAME = 'SnapScrollDB';
  const DB_VERSION = 1;
  const CAPTURES_STORE = 'captures';
  const TEMP_STORE = 'temp_sessions';

  const DEFAULT_SETTINGS = {
    format: 'png',          // 'png' | 'jpeg' | 'webp'
    quality: 0.92,          // 0.1 - 1.0
    hideSticky: true,       // hide fixed/sticky elements after first frame
    hideScrollbars: true,   // hide scrollbars during capture
    scrollDelay: 480,       // ms wait after each scroll
    autoOpenEditor: true,   // open editor tab after capture
    saveHistory: true,      // save captures to local IndexedDB
    savePageUrl: false,     // privacy default: OFF (never stores visited URLs)
    autoBlur: false,        // optional privacy default: OFF (non-destructive, unblurrable!)
    watermarkEnabled: false,
    watermarkText: 'SnapScroll',
    watermarkPos: 'bottom-right', // 'bottom-right' | 'bottom-left' | 'top-right' | 'top-left'
    watermarkOpacity: 0.45,
    filenameTemplate: '{title}_{date}_{time}',
    theme: 'light',         // 'light' | 'dark'
    pdfPageSize: 'auto',    // 'auto' | 'a4' | 'letter'
    pdfFooter: true,        // show Page X of Y footer on multi-page PDFs
    readingTint: false,     // optional warm eye-comfort export tint (default OFF)
    downloadSubfolder: '',  // optional subfolder inside Downloads/ (e.g. 'SnapScroll')
    copyTextEnabled: true   // lightweight Option A text layer for Copy Text from Image
  };

  function openDB() {
    return new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = (e) => {
        const db = e.target.result;
        if (!db.objectStoreNames.contains(CAPTURES_STORE)) {
          const store = db.createObjectStore(CAPTURES_STORE, { keyPath: 'id' });
          store.createIndex('createdAt', 'createdAt', { unique: false });
        }
        if (!db.objectStoreNames.contains(TEMP_STORE)) {
          db.createObjectStore(TEMP_STORE, { keyPath: 'id' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  async function getSettings() {
    try {
      const res = await chrome.storage.local.get('settings');
      return { ...DEFAULT_SETTINGS, ...(res.settings || {}) };
    } catch {
      return { ...DEFAULT_SETTINGS };
    }
  }

  async function saveSettings(partial) {
    const current = await getSettings();
    const updated = { ...current, ...partial };
    await chrome.storage.local.set({ settings: updated });
    return updated;
  }

  async function saveTempSession(session) {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(TEMP_STORE, 'readwrite');
      tx.objectStore(TEMP_STORE).put(session);
      tx.oncomplete = () => resolve(session.id);
      tx.onerror = () => reject(tx.error);
    });
  }

  async function getTempSession(id) {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(TEMP_STORE, 'readonly');
      const req = tx.objectStore(TEMP_STORE).get(id);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error);
    });
  }

  async function deleteTempSession(id) {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(TEMP_STORE, 'readwrite');
      tx.objectStore(TEMP_STORE).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  async function saveCapture(record, maxCaptures = 30) {
    const db = await openDB();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(CAPTURES_STORE, 'readwrite');
      tx.objectStore(CAPTURES_STORE).put(record);
      tx.oncomplete = () => resolve(record.id);
      tx.onerror = () => reject(tx.error);
    });
    // Keep local IndexedDB bounded on low-end devices without touching UI
    try {
      const all = await listCaptures();
      if (all.length > maxCaptures) {
        const toDelete = all.slice(maxCaptures);
        const tx2 = db.transaction(CAPTURES_STORE, 'readwrite');
        const store = tx2.objectStore(CAPTURES_STORE);
        toDelete.forEach((item) => store.delete(item.id));
      }
    } catch {}
    return record.id;
  }

  async function pruneOldTempSessions(maxAgeMs = 3600000) {
    try {
      const db = await openDB();
      const now = Date.now();
      return await new Promise((resolve) => {
        const tx = db.transaction(TEMP_STORE, 'readwrite');
        const store = tx.objectStore(TEMP_STORE);
        const req = store.getAll();
        req.onsuccess = () => {
          (req.result || []).forEach((s) => {
            if (!s.createdAt || now - s.createdAt > maxAgeMs) {
              store.delete(s.id);
            }
          });
          resolve();
        };
        req.onerror = () => resolve();
      });
    } catch {
      return undefined;
    }
  }

  async function countTempSessions() {
    try {
      const db = await openDB();
      return await new Promise((resolve) => {
        const tx = db.transaction(TEMP_STORE, 'readonly');
        const req = tx.objectStore(TEMP_STORE).count();
        req.onsuccess = () => resolve(req.result || 0);
        req.onerror = () => resolve(0);
      });
    } catch {
      return 0;
    }
  }

  async function clearAllTempSessions() {
    try {
      const db = await openDB();
      return await new Promise((resolve) => {
        const tx = db.transaction(TEMP_STORE, 'readwrite');
        tx.objectStore(TEMP_STORE).clear();
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      });
    } catch {
      return undefined;
    }
  }

  async function getCapture(id) {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(CAPTURES_STORE, 'readonly');
      const req = tx.objectStore(CAPTURES_STORE).get(id);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error);
    });
  }

  async function listCaptures() {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(CAPTURES_STORE, 'readonly');
      const req = tx.objectStore(CAPTURES_STORE).getAll();
      req.onsuccess = () => {
        const items = (req.result || []).sort((a, b) => b.createdAt - a.createdAt);
        resolve(items);
      };
      req.onerror = () => reject(req.error);
    });
  }

  async function deleteCapture(id) {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(CAPTURES_STORE, 'readwrite');
      tx.objectStore(CAPTURES_STORE).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  async function clearAllCaptures() {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(CAPTURES_STORE, 'readwrite');
      tx.objectStore(CAPTURES_STORE).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  // Separate lightweight Color Picker history (max 50 colors in chrome.storage.local ≈ < 5 KB)
  async function getColorHistory() {
    try {
      const res = await chrome.storage.local.get('colorHistory');
      return Array.isArray(res.colorHistory) ? res.colorHistory : [];
    } catch {
      return [];
    }
  }

  async function addColorEntry(entry, maxItems = 50) {
    const list = await getColorHistory();
    const record = {
      id: `clr_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      hex: entry.hex,
      rgb: entry.rgb,
      url: entry.url || '',
      createdAt: Date.now()
    };
    list.unshift(record);
    const trimmed = list.slice(0, maxItems);
    await chrome.storage.local.set({ colorHistory: trimmed });
    return record;
  }

  async function deleteColorEntry(id) {
    const list = await getColorHistory();
    const next = list.filter((c) => c.id !== id);
    await chrome.storage.local.set({ colorHistory: next });
    return next;
  }

  async function clearColorHistory() {
    await chrome.storage.local.set({ colorHistory: [] });
  }

  function sanitizeFilename(str) {
    return (str || 'snapscroll')
      .replace(/[<>:"/\\|?*\x00-\x1F]/g, '')
      .replace(/\s+/g, '-')
      .replace(/-+/g, '-')
      .slice(0, 60)
      .replace(/^-|-$/g, '') || 'snapscroll';
  }

  function formatFilename(template, title, ext) {
    const now = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    const date = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
    const time = `${pad(now.getHours())}-${pad(now.getMinutes())}-${pad(now.getSeconds())}`;
    const base = (template || DEFAULT_SETTINGS.filenameTemplate)
      .replace(/\{title\}/g, sanitizeFilename(title))
      .replace(/\{date\}/g, date)
      .replace(/\{time\}/g, time);
    return `${sanitizeFilename(base)}.${ext}`;
  }

  function formatBytes(bytes) {
    if (!bytes) return '0 B';
    const units = ['B', 'KB', 'MB', 'GB'];
    let i = 0;
    let val = bytes;
    while (val >= 1024 && i < units.length - 1) {
      val /= 1024;
      i++;
    }
    return `${val.toFixed(i === 0 ? 0 : 1)} ${units[i]}`;
  }

  function formatTimeAgo(ts) {
    const diff = Math.max(0, Date.now() - ts);
    const s = Math.floor(diff / 1000);
    if (s < 60) return 'Just now';
    const m = Math.floor(s / 60);
    if (m < 60) return `${m}m ago`;
    const h = Math.floor(m / 60);
    if (h < 24) return `${h}h ago`;
    const d = Math.floor(h / 24);
    if (d < 30) return `${d}d ago`;
    return new Date(ts).toLocaleDateString();
  }

  return {
    DEFAULT_SETTINGS,
    getSettings,
    saveSettings,
    saveTempSession,
    getTempSession,
    deleteTempSession,
    pruneOldTempSessions,
    countTempSessions,
    clearAllTempSessions,
    saveCapture,
    getCapture,
    listCaptures,
    deleteCapture,
    clearAllCaptures,
    getColorHistory,
    addColorEntry,
    deleteColorEntry,
    clearColorHistory,
    formatFilename,
    formatBytes,
    formatTimeAgo
  };
})();

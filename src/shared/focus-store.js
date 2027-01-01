/**
 * SnapScroll Focus Store & Smart Local Scoring Engine
 * 100% on-device in chrome.storage.local — zero cloud, zero external calls.
 */

const SnapFocus = (() => {
  const EDU_KEYWORDS = [
    'tutorial', 'course', 'lecture', 'coding', 'programming', 'javascript',
    'python', 'css', 'html', 'react', 'design', 'figma', 'ui', 'ux',
    'math', 'physics', 'science', 'history', 'documentary', 'how to',
    'explained', 'learn', 'guide', 'lesson', 'study', 'excel', 'sql',
    'business', 'finance', 'productivity', 'podcast', 'interview', 'tips'
  ];

  const DISTRACTION_KEYWORDS = [
    'prank', 'meme', 'funny', 'compilation', 'roast', 'drama', 'vlog',
    'reacts', 'reaction', 'trailer', 'song', 'music video', 'highlights',
    'shorts', 'tiktok', 'fails', 'challenge', 'gossip', 'gaming'
  ];

  const PRODUCTIVE_DOMAINS = [
    'github.com', 'stackoverflow.com', 'developer.mozilla.org', 'docs.google.com',
    'notion.so', 'figma.com', 'linear.app', 'vercel.com', 'chatgpt.com',
    'claude.ai', 'udemy.com', 'coursera.org', 'khanacademy.org', 'leetcode.com',
    'localhost', '127.0.0.1'
  ];

  const DISTRACTION_DOMAINS = [
    'instagram.com', 'tiktok.com', 'facebook.com', 'reddit.com', 'x.com',
    'twitter.com', 'netflix.com', 'twitch.tv', 'pinterest.com', '9gag.com'
  ];

  const CHAT_DOMAINS = [
    'web.whatsapp.com', 'discord.com', 'messenger.com', 'telegram.org', 'slack.com'
  ];

  function todayKey() {
    const d = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  }

  function defaultConfig() {
    return {
      enabled: true,
      scope: 'browser', // 'browser' | 'window'
      targetWindowId: null,
      reelsDailyLimit: 20,
      customRules: {} // { [host]: 'productive' | 'neutral' | 'distraction' }
    };
  }

  function emptyDay(dateStr = todayKey()) {
    return {
      date: dateStr,
      productiveSec: 0,
      neutralSec: 0,
      distractionSec: 0,
      chatSec: 0,
      reelsCount: 0,
      shortsCount: 0,
      seenReelIds: [],   // unique IG/TikTok/YT Short IDs counted today
      switches: 0,
      activeTabs: 0,
      inactiveTabs: 0,
      domains: {},       // { [host]: { sec, category, title } }
      youtubeLogs: [],   // [{ id, title, kind: 'long'|'short', watchedSec, durationSec, category, ts }]
      transitions: []    // [{ fromDomain, fromTitle, watchedSec, toDomain, ts }]
    };
  }

  function cleanHost(rawUrl) {
    if (!rawUrl) return '';
    try {
      const u = new URL(rawUrl);
      if (u.protocol === 'chrome:' || u.protocol === 'edge:' || u.protocol === 'chrome-extension:' || u.protocol === 'extension:') {
        return '';
      }
      return u.hostname.replace(/^www\./, '');
    } catch {
      return '';
    }
  }

  function classifyYouTubeTitle(title, kind = 'long') {
    if (kind === 'short') return 'distraction';
    const t = String(title || '').toLowerCase();
    for (const kw of EDU_KEYWORDS) {
      if (t.includes(kw)) return 'productive';
    }
    for (const kw of DISTRACTION_KEYWORDS) {
      if (t.includes(kw)) return 'distraction';
    }
    return 'neutral';
  }

  function classifyDomain(host, path = '', customRules = null) {
    if (!host) return 'neutral';
    if (customRules && typeof customRules === 'object') {
      const exact = customRules[host];
      if (exact) return exact;
      const matchKey = Object.keys(customRules).find((k) => host === k || host.endsWith('.' + k));
      if (matchKey) return customRules[matchKey];
    }
    if (host.includes('youtube.com')) {
      if (path.includes('/shorts')) return 'distraction';
      return 'neutral';
    }
    if (PRODUCTIVE_DOMAINS.some((d) => host === d || host.endsWith('.' + d))) return 'productive';
    if (DISTRACTION_DOMAINS.some((d) => host === d || host.endsWith('.' + d))) return 'distraction';
    if (CHAT_DOMAINS.some((d) => host === d || host.endsWith('.' + d))) return 'neutral';
    return 'neutral';
  }

  function isChatHost(host, path = '') {
    if (!host) return false;
    if (CHAT_DOMAINS.some((d) => host === d || host.endsWith('.' + d))) return true;
    if (host.includes('instagram.com') && path.includes('/direct')) return true;
    return false;
  }

  function computeScore(day) {
    const p = day.productiveSec || 0;
    const n = day.neutralSec || 0;
    const d = day.distractionSec || 0;
    const total = p + n + d;
    if (total < 10) return { score: 100, grade: 'Ready', cls: 'ok' };

    const weighted = (p * 1.0 + n * 0.62) / total;
    let raw = Math.round(weighted * 100);
    // Gentle penalties for excessive reels/shorts & rapid distraction switches
    const reelPenalty = Math.min(20, Math.floor((day.reelsCount + day.shortsCount) * 0.45));
    const switchPenalty = Math.min(10, Math.floor((day.transitions?.length || 0) * 0.5));
    const score = Math.max(0, Math.min(100, raw - reelPenalty - switchPenalty));

    let grade = 'Deep Focus';
    let cls = 'ok';
    if (score < 45) { grade = 'Distracted'; cls = 'bad'; }
    else if (score < 72) { grade = 'Balanced'; cls = 'mid'; }
    return { score, grade, cls };
  }

  function formatDuration(sec) {
    const s = Math.max(0, Math.round(sec || 0));
    if (s < 60) return `${s}s`;
    const m = Math.floor(s / 60);
    const rs = s % 60;
    if (m < 60) return rs > 0 && m < 10 ? `${m}m ${rs}s` : `${m}m`;
    const h = Math.floor(m / 60);
    const rm = m % 60;
    return `${h}h ${rm}m`;
  }

  async function getConfig() {
    try {
      const r = await chrome.storage.local.get('focusConfig');
      return { ...defaultConfig(), ...(r.focusConfig || {}) };
    } catch {
      return defaultConfig();
    }
  }

  async function saveConfig(partial) {
    const cur = await getConfig();
    const updated = { ...cur, ...partial };
    await chrome.storage.local.set({ focusConfig: updated });
    return updated;
  }

  async function getDayData(dateStr = todayKey()) {
    try {
      const key = `focusDay_${dateStr}`;
      const r = await chrome.storage.local.get(key);
      return r[key] ? { ...emptyDay(), ...r[key] } : emptyDay();
    } catch {
      return emptyDay();
    }
  }

  async function saveDayData(day) {
    const key = `focusDay_${day.date || todayKey()}`;
    await chrome.storage.local.set({ [key]: day });
    return day;
  }

  async function clearToday() {
    const day = emptyDay();
    await saveDayData(day);
    return day;
  }

  function dateKeyOffset(offsetDays = 0) {
    const d = new Date();
    d.setDate(d.getDate() - offsetDays);
    const pad = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  }

  async function getRecentDays(count = 7) {
    const dates = [];
    for (let i = count - 1; i >= 0; i--) dates.push(dateKeyOffset(i));
    const keys = dates.map((dt) => `focusDay_${dt}`);
    try {
      const res = await chrome.storage.local.get(keys);
      return dates.map((dt) => {
        const key = `focusDay_${dt}`;
        return res[key] ? { ...emptyDay(dt), ...res[key] } : emptyDay(dt);
      });
    } catch {
      return dates.map((dt) => emptyDay(dt));
    }
  }

  function computeStreak(days = []) {
    let streak = 0;
    for (let i = days.length - 1; i >= 0; i--) {
      const d = days[i];
      const tot = (d.productiveSec || 0) + (d.neutralSec || 0) + (d.distractionSec || 0);
      if (tot < 10) {
        if (i === days.length - 1) continue; // today not started yet doesn't break streak
        break;
      }
      const { score } = computeScore(d);
      if (score >= 60) streak++;
      else break;
    }
    return streak;
  }

  async function pruneOldDays(maxDays = 30) {
    try {
      const all = await chrome.storage.local.get(null);
      const cutoff = dateKeyOffset(maxDays);
      const toRemove = Object.keys(all).filter((k) => {
        if (!k.startsWith('focusDay_')) return false;
        const dt = k.slice('focusDay_'.length);
        return /^\d{4}-\d{2}-\d{2}$/.test(dt) && dt < cutoff;
      });
      if (toRemove.length > 0) await chrome.storage.local.remove(toRemove);
    } catch {}
  }

  return {
    todayKey,
    emptyDay,
    cleanHost,
    classifyDomain,
    classifyYouTubeTitle,
    isChatHost,
    computeScore,
    formatDuration,
    getConfig,
    saveConfig,
    getDayData,
    saveDayData,
    clearToday,
    getRecentDays,
    computeStreak,
    pruneOldDays
  };
})();

/**
 * SnapScroll Local Focus Monitor Content Script
 * Lightweight, zero message-content reading, 100% local to extension background worker.
 * Tracks:
 *  - YouTube: Shorts vs Long watch seconds, title, duration & completion %
 *  - Instagram / TikTok: unique Reels / videos scrolled
 *  - Chat apps: active focus time ONLY (never reads text!)
 */

(() => {
  if (window.__SNAP_FOCUS_MONITOR__) return;
  window.__SNAP_FOCUS_MONITOR__ = true;

  const host = location.hostname.replace(/^www\./, '');
  const isYouTube = host.includes('youtube.com');
  const isInstagram = host.includes('instagram.com');
  const isTikTok = host.includes('tiktok.com');

  const seenReels = new Set();
  let lastYtKey = '';
  let lastYtSent = 0;

  function send(msg) {
    try {
      chrome.runtime.sendMessage(msg).catch(() => {});
    } catch {}
  }

  // ---- YouTube Shorts & Long Video Watch Tracker ----
  function checkYouTube() {
    if (!isYouTube) return;
    if (document.hidden) return;
    const path = location.pathname;
    const video = document.querySelector('video');
    if (!video) return;

    if (path.startsWith('/shorts/')) {
      const sid = path.split('/shorts/')[1]?.split(/[?/]/)[0] || path;
      if (sid && !seenReels.has(sid)) {
        seenReels.add(sid);
        send({ type: 'FOCUS_SHORT_SCROLLED', id: sid });
      }
      if (!video.paused && video.readyState >= 2) {
        const titleEl = document.querySelector('yt-shorts-video-title-view-model, h2.ytShortsVideoTitleViewModelShortsVideoTitle');
        send({
          type: 'FOCUS_YT_TICK',
          id: sid,
          kind: 'short',
          title: (titleEl?.textContent || document.title || 'YouTube Short').replace(/ - YouTube$/i, '').trim().slice(0, 110),
          watchedDelta: 5,
          durationSec: Math.round(video.duration || 0)
        });
      }
      return;
    }

    if (path === '/watch') {
      const vid = new URLSearchParams(location.search).get('v') || '';
      if (!vid) return;
      const now = Date.now();
      if (vid !== lastYtKey) {
        lastYtKey = vid;
        lastYtSent = now;
      }
      if (!video.paused && video.readyState >= 2) {
        const titleEl = document.querySelector('h1.ytd-watch-metadata yt-formatted-string, h1.title');
        const title = (titleEl?.textContent || document.title || 'YouTube Video').replace(/ - YouTube$/i, '').trim().slice(0, 110);
        const delta = Math.min(10, Math.max(1, Math.round((now - lastYtSent) / 1000)));
        lastYtSent = now;
        send({
          type: 'FOCUS_YT_TICK',
          id: vid,
          kind: 'long',
          title,
          watchedDelta: delta,
          durationSec: Math.round(video.duration || 0)
        });
      } else {
        lastYtSent = now;
      }
    }
  }

  // ---- Instagram / TikTok Unique Reel Scroll Counter ----
  function checkReels() {
    if (!isInstagram && !isTikTok) return;
    if (document.hidden) return;
    const path = location.pathname;

    if (isInstagram && (path.startsWith('/reels/') || path.startsWith('/reel/'))) {
      const rid = path.split('/').filter(Boolean)[1] || path;
      if (rid && !seenReels.has(rid)) {
        seenReels.add(rid);
        send({ type: 'FOCUS_REEL_SCROLLED', id: rid, site: 'instagram.com' });
      }
    } else if (isInstagram && path === '/') {
      // Count visible unique video elements scrolled in feed
      document.querySelectorAll('video').forEach((v, idx) => {
        const r = v.getBoundingClientRect();
        if (r.height > 150 && r.top >= 0 && r.top < window.innerHeight * 0.65) {
          const key = v.currentSrc || v.src || `ig_${idx}_${Math.round(window.scrollY / 400)}`;
          if (!seenReels.has(key)) {
            seenReels.add(key);
            send({ type: 'FOCUS_REEL_SCROLLED', id: key.slice(0, 60), site: 'instagram.com' });
          }
        }
      });
    } else if (isTikTok) {
      const tid = path.includes('/video/') ? path : `${path}_${Math.round(window.scrollY / 500)}`;
      if (!seenReels.has(tid)) {
        seenReels.add(tid);
        send({ type: 'FOCUS_REEL_SCROLLED', id: tid.slice(0, 60), site: 'tiktok.com' });
      }
    }
  }

  // Lightweight 5-second interval (near-0% CPU)
  setInterval(() => {
    if (isYouTube) checkYouTube();
    if (isInstagram || isTikTok) checkReels();
  }, 5000);

  // Also detect SPA URL changes immediately (Reels/Shorts swipe)
  let prevHref = location.href;
  setInterval(() => {
    if (location.href !== prevHref) {
      prevHref = location.href;
      if (isYouTube) checkYouTube();
      if (isInstagram || isTikTok) checkReels();
    }
  }, 1200);
})();

/**
 * SnapScroll Local Focus Monitor Content Script (v1.4.1)
 * Lightweight, zero message-content reading, 100% local to extension background worker.
 * Tracks:
 *  - Instagram Reels accurately by URL ID: /reels/<ID>/ or /reel/<ID>/
 *  - YouTube Shorts vs Long watch seconds, title, duration & completion %
 *  - TikTok unique videos scrolled
 *  - Floating ultra-lightweight 5s animated SVG cartoon buddy + live Reels counter
 *  - Smart video playing check (so watching lectures doesn't trigger false idle)
 */

(() => {
  if (window.__SNAP_FOCUS_MONITOR__) return;
  window.__SNAP_FOCUS_MONITOR__ = true;

  const host = location.hostname.replace(/^www\./, '');
  const isYouTube = host.includes('youtube.com');
  const isInstagram = host.includes('instagram.com');
  const isFacebook = host.includes('facebook.com');
  const isTikTok = host.includes('tiktok.com');

  const seenReels = new Set();
  let lastYtKey = '';
  let lastYtSent = 0;
  let activeReelKey = '';
  let activeReelPlatform = '';
  let activeVideoEl = null;
  let activeVideoLastTime = 0;
  let activeVideoMaxTime = 0;
  let activeReelLastSent = Date.now();
  let lastReplaySentTs = 0;

  // Floating Cartoon Counter Pill state (Shadow DOM isolated, ~2 KB, zero video files!)
  let pillDismissed = false;
  let pillHost = null;
  let pillShadow = null;
  let pillPos = null; // { left, top } persisted in chrome.storage.local
  let pillState = { count: 0, limit: 20, lastId: '' };
  let activeAnims = [];

  try {
    chrome.storage.local.get('focusPillPos', (res) => {
      if (chrome.runtime.lastError) return;
      if (res && res.focusPillPos && typeof res.focusPillPos.left === 'number' && typeof res.focusPillPos.top === 'number') {
        pillPos = res.focusPillPos;
        if (pillHost && pillHost.isConnected) applyPillPos();
      }
    });
  } catch {}

  function clampPillPos(left, top) {
    const w = pillHost?.offsetWidth || 220;
    const h = pillHost?.offsetHeight || 54;
    return {
      left: Math.max(8, Math.min(window.innerWidth - w - 8, left)),
      top: Math.max(8, Math.min(window.innerHeight - h - 8, top))
    };
  }

  function applyPillPos() {
    if (!pillHost || !pillPos) return;
    const c = clampPillPos(pillPos.left, pillPos.top);
    pillPos = c;
    pillHost.style.left = `${c.left}px`;
    pillHost.style.top = `${c.top}px`;
    pillHost.style.transform = 'none';
  }

  function send(msg) {
    return new Promise((resolve) => {
      try {
        chrome.runtime.sendMessage(msg, (res) => {
          void chrome.runtime.lastError;
          resolve(res || null);
        });
      } catch {
        resolve(null);
      }
    });
  }

  function extractInstagramReelId(pathname) {
    // Matches: /reels/DhoG7txKL0D/ or /reel/DhoG7txKL0D/ or /username/reel/DhoG7txKL0D/
    const m = String(pathname || '').match(/\/reels?\/([A-Za-z0-9_-]{5,32})(?:\/|$)/);
    return m ? m[1] : '';
  }

  function extractFacebookReelId(pathname, search = '') {
    const m = String(pathname || '').match(/\/reels?\/([A-Za-z0-9_-]{5,32})(?:\/|$)/);
    if (m) return m[1];
    if (pathname.startsWith('/watch')) {
      const v = new URLSearchParams(search || location.search).get('v');
      if (v) return v;
    }
    return '';
  }

  function grabActiveCaptionSnippet() {
    try {
      if (isYouTube) {
        const cc = Array.from(document.querySelectorAll('.ytp-caption-segment')).map((e) => e.textContent.trim()).join(' ').trim();
        if (cc) return cc.slice(0, 180);
        const desc = document.querySelector('#description-inline-expander, ytd-text-inline-expander')?.textContent || '';
        return desc.replace(/\s+/g, ' ').trim().slice(0, 180);
      }
      if (isInstagram || isFacebook) {
        const h1 = document.querySelector('article h1, [role="main"] h1, span[dir="auto"]')?.textContent || '';
        return h1.replace(/\s+/g, ' ').trim().slice(0, 180);
      }
      if (isTikTok) {
        const t = document.querySelector('[data-e2e="browse-video-desc"], [data-e2e="video-desc"]')?.textContent || '';
        return t.replace(/\s+/g, ' ').trim().slice(0, 180);
      }
    } catch {}
    return '';
  }

  function grabYouTubeChannel() {
    try {
      const el = document.querySelector('ytd-channel-name #text, ytd-video-owner-renderer #channel-name a');
      return (el?.textContent || '').trim().slice(0, 80);
    } catch {
      return '';
    }
  }

  function pickVisibleActiveVideo() {
    const videos = Array.from(document.querySelectorAll('video'));
    if (videos.length === 0) return null;
    const vh = window.innerHeight || 800;
    const vw = window.innerWidth || 1200;
    let best = null;
    let bestScore = -1;
    for (const v of videos) {
      const r = v.getBoundingClientRect();
      const ix = Math.max(0, Math.min(vw, r.right) - Math.max(0, r.left));
      const iy = Math.max(0, Math.min(vh, r.bottom) - Math.max(0, r.top));
      const area = ix * iy;
      if (area < 4000) continue;
      // Strongly prefer the video that is actually playing and most visible on screen
      const score = area * (v.paused ? 0.45 : 2.0);
      if (score > bestScore) {
        bestScore = score;
        best = v;
      }
    }
    return best || videos[0];
  }

  function fireReelReplay(dur) {
    const now = Date.now();
    // 1.2s cooldown prevents double-counting when both `ended` and `timeupdate` fire together
    if (now - lastReplaySentTs < 1200) return;
    lastReplaySentTs = now;
    activeVideoMaxTime = 0;
    activeVideoLastTime = 0;
    send({
      type: 'FOCUS_REEL_REPLAY',
      id: activeReelKey,
      platform: activeReelPlatform,
      durationSec: Math.round(dur || 0),
      caption: grabActiveCaptionSnippet()
    });
  }

  function bindReplayWatcher(reelKey, platform) {
    const reelChanged = reelKey !== activeReelKey;
    activeReelKey = reelKey;
    activeReelPlatform = platform;
    if (reelChanged) {
      // Only reset watch timer when switching to a DIFFERENT reel!
      activeReelLastSent = Date.now();
      activeVideoMaxTime = 0;
      activeVideoLastTime = 0;
    }
    const vid = pickVisibleActiveVideo();
    if (!vid || vid === activeVideoEl) return;
    if (activeVideoEl) {
      activeVideoEl.removeEventListener('timeupdate', onVideoTimeUpdate);
      activeVideoEl.removeEventListener('ended', onVideoEnded);
      activeVideoEl.removeEventListener('seeked', onVideoTimeUpdate);
    }
    activeVideoEl = vid;
    activeVideoLastTime = vid.currentTime || 0;
    activeVideoMaxTime = vid.currentTime || 0;
    vid.addEventListener('timeupdate', onVideoTimeUpdate);
    vid.addEventListener('ended', onVideoEnded);
    vid.addEventListener('seeked', onVideoTimeUpdate);
  }

  function onVideoTimeUpdate() {
    if (!activeVideoEl || !activeReelKey) return;
    const cur = activeVideoEl.currentTime || 0;
    const dur = activeVideoEl.duration || 0;
    // Track peak time reached (unthrottled — just 2 float comparisons, ~0% CPU)
    if (cur > activeVideoMaxTime) activeVideoMaxTime = cur;
    const jumpedBack =
      (dur > 1.5 && activeVideoMaxTime >= Math.max(1.5, dur * 0.55) && cur < 1.8 && cur + 1.2 < activeVideoLastTime) ||
      (dur <= 1.5 && activeVideoMaxTime >= 1.5 && cur < 1.0 && activeVideoLastTime > 1.5);
    if (jumpedBack) {
      fireReelReplay(dur);
      return;
    }
    activeVideoLastTime = cur;
  }

  function onVideoEnded() {
    if (!activeReelKey || !activeVideoEl) return;
    fireReelReplay(activeVideoEl.duration || 0);
  }

  function sendReelWatchTick() {
    if (!activeReelKey || document.hidden) return;
    if (activeReelKey && activeReelPlatform) {
      bindReplayWatcher(activeReelKey, activeReelPlatform);
    }
    if (!activeVideoEl || activeVideoEl.paused || activeVideoEl.readyState < 2) {
      activeReelLastSent = Date.now();
      return;
    }
    const now = Date.now();
    const delta = Math.min(10, Math.max(1, Math.round((now - activeReelLastSent) / 1000)));
    activeReelLastSent = now;
    send({
      type: 'FOCUS_REEL_WATCH_TICK',
      id: activeReelKey,
      platform: activeReelPlatform,
      watchedDelta: delta,
      durationSec: Math.round(activeVideoEl.duration || 0),
      caption: grabActiveCaptionSnippet()
    });
  }

  function isShortFeedPage() {
    const p = location.pathname;
    if (isInstagram && (p.startsWith('/reels/') || p.startsWith('/reel/') || /\/reels?\//.test(p))) return true;
    if (isFacebook && (p.startsWith('/reel/') || p.startsWith('/reels/'))) return true;
    if (isYouTube && p.startsWith('/shorts/')) return true;
    if (isTikTok && (p.includes('/video/') || p === '/' || p.startsWith('/foryou'))) return true;
    return false;
  }

  function getMood(count, limit) {
    const lim = Math.max(1, limit || 20);
    const ratio = count / lim;
    if (ratio >= 1) {
      return {
        label: 'Take a break!',
        color: '#ef4444',
        bg: 'rgba(239, 68, 68, 0.14)',
        face: '#fee2e2',
        stroke: '#dc2626',
        mouth: 'M14 25 Q20 19 26 25', // frown
        eyes: 'x'
      };
    }
    if (ratio >= 0.5) {
      return {
        label: 'Easy there...',
        color: '#f59e0b',
        bg: 'rgba(245, 158, 11, 0.14)',
        face: '#fef3c7',
        stroke: '#d97706',
        mouth: 'M15 24 L25 23', // flat side-eye
        eyes: 'side'
      };
    }
    return {
      label: 'All good',
      color: '#10b981',
      bg: 'rgba(16, 185, 129, 0.14)',
      face: '#d1fae5',
      stroke: '#059669',
      mouth: 'M14 22 Q20 27 26 22', // happy smile
      eyes: 'happy'
    };
  }

  function renderCartoonSvg(mood) {
    let eyesSvg = '';
    if (mood.eyes === 'x') {
      eyesSvg = `
        <path d="M12 14 L16 18 M16 14 L12 18" stroke="${mood.stroke}" stroke-width="2" stroke-linecap="round"/>
        <path d="M24 14 L28 18 M28 14 L24 18" stroke="${mood.stroke}" stroke-width="2" stroke-linecap="round"/>`;
    } else if (mood.eyes === 'side') {
      eyesSvg = `
        <circle cx="15" cy="16" r="2.2" fill="${mood.stroke}"/>
        <circle cx="26" cy="16" r="2.2" fill="${mood.stroke}"/>`;
    } else {
      eyesSvg = `
        <circle cx="14" cy="16" r="2.1" fill="${mood.stroke}"/>
        <circle cx="26" cy="16" r="2.1" fill="${mood.stroke}"/>`;
    }
    return `
      <svg class="sf-buddy" width="38" height="38" viewBox="0 0 40 40" fill="none">
        <circle cx="20" cy="20" r="17" fill="${mood.face}" stroke="${mood.stroke}" stroke-width="2.2"/>
        <path d="M12 8 Q20 1 28 8" stroke="${mood.stroke}" stroke-width="2" stroke-linecap="round" fill="none"/>
        <g class="sf-eyes">${eyesSvg}</g>
        <path d="${mood.mouth}" stroke="${mood.stroke}" stroke-width="2.2" stroke-linecap="round" fill="none"/>
      </svg>`;
  }

  function ensurePill() {
    if (pillDismissed || !document.body) return null;
    if (pillHost && pillHost.isConnected) return pillShadow;

    pillHost = document.createElement('div');
    pillHost.id = 'snapscroll-focus-reel-pill';
    pillHost.style.cssText = 'position:fixed;top:14px;left:50%;transform:translateX(-50%);z-index:2147483645;pointer-events:auto;';
    pillShadow = pillHost.attachShadow({ mode: 'open' });
    pillShadow.innerHTML = `
      <style>
        .wrap{display:flex;align-items:center;gap:10px;padding:7px 12px 7px 8px;border-radius:999px;background:rgba(24,24,27,0.92);backdrop-filter:blur(10px);color:#f4f4f5;border:1px solid rgba(255,255,255,0.14);box-shadow:0 10px 28px rgba(0,0,0,0.34);font-family:system-ui,-apple-system,Segoe UI,sans-serif;font-size:12px;line-height:1.2;user-select:none;cursor:grab;touch-action:none}
        .wrap.dragging{cursor:grabbing;box-shadow:0 14px 36px rgba(0,0,0,0.45)}
        .avatar{width:38px;height:38px;flex-shrink:0;display:grid;place-items:center}
        .meta{display:flex;flex-direction:column;gap:3px;min-width:128px}
        .top{display:flex;align-items:baseline;justify-content:space-between;gap:8px}
        .top strong{font-size:13px;font-variant-numeric:tabular-nums;color:#fff}
        .mood{font-size:10.5px;font-weight:600}
        .bar{height:4px;border-radius:999px;background:rgba(255,255,255,0.14);overflow:hidden}
        .bar i{display:block;height:100%;border-radius:999px;width:0%}
        .close{border:none;background:rgba(255,255,255,0.08);color:#d4d4d8;width:22px;height:22px;border-radius:50%;cursor:pointer;font-size:13px;display:grid;place-items:center;padding:0;margin-left:2px}
        .close:hover{background:rgba(255,255,255,0.18);color:#fff}
      </style>
      <div class="wrap" id="sfWrap" title="Drag anywhere to move">
        <div class="avatar" id="sfAvatar"></div>
        <div class="meta">
          <div class="top">
            <strong id="sfCount">0 / 20</strong>
            <span class="mood" id="sfMood">All good</span>
          </div>
          <div class="bar"><i id="sfBar"></i></div>
        </div>
        <button class="close" id="sfClose" title="Hide counter on this tab">×</button>
      </div>`;
    const wrapEl = pillShadow.getElementById('sfWrap');
    const closeEl = pillShadow.getElementById('sfClose');
    closeEl.addEventListener('click', (e) => {
      e.stopPropagation();
      pillDismissed = true;
      stopCartoonAnims();
      pillHost?.remove();
      pillHost = null;
      pillShadow = null;
    });

    // Smooth pointer drag anywhere on screen (saved locally)
    let dragging = false;
    let dragOffX = 0;
    let dragOffY = 0;
    wrapEl.addEventListener('pointerdown', (e) => {
      if (e.target === closeEl || closeEl.contains(e.target)) return;
      if (e.button !== 0) return;
      const rect = pillHost.getBoundingClientRect();
      dragging = true;
      dragOffX = e.clientX - rect.left;
      dragOffY = e.clientY - rect.top;
      wrapEl.classList.add('dragging');
      try { wrapEl.setPointerCapture(e.pointerId); } catch {}
      e.preventDefault();
    });
    wrapEl.addEventListener('pointermove', (e) => {
      if (!dragging) return;
      pillPos = clampPillPos(e.clientX - dragOffX, e.clientY - dragOffY);
      applyPillPos();
    });
    const endDrag = () => {
      if (!dragging) return;
      dragging = false;
      wrapEl.classList.remove('dragging');
      if (pillPos) {
        try { chrome.storage.local.set({ focusPillPos: pillPos }); } catch {}
      }
    };
    wrapEl.addEventListener('pointerup', endDrag);
    wrapEl.addEventListener('pointercancel', endDrag);

    document.body.appendChild(pillHost);
    if (pillPos) applyPillPos();
    return pillShadow;
  }

  function stopCartoonAnims() {
    activeAnims.forEach((a) => { try { a.cancel(); } catch {} });
    activeAnims = [];
  }

  // Ultra-lightweight 5-second live cartoon animation cycle (Web Animations API, 0% idle CPU)
  function play5sCartoonCycle(avatarEl, countEl) {
    stopCartoonAnims();
    try {
      const svg = avatarEl?.querySelector('.sf-buddy');
      const eyes = avatarEl?.querySelector('.sf-eyes');
      if (svg && typeof svg.animate === 'function') {
        activeAnims.push(svg.animate([
          { transform: 'scale(1) rotate(0deg) translateY(0px)' },
          { transform: 'scale(1.12) rotate(-10deg) translateY(-3px)', offset: 0.14 },
          { transform: 'scale(1.06) rotate(9deg) translateY(-1px)', offset: 0.30 },
          { transform: 'scale(1.04) rotate(-6deg) translateY(-2px)', offset: 0.50 },
          { transform: 'scale(1.02) rotate(4deg) translateY(0px)', offset: 0.72 },
          { transform: 'scale(1) rotate(0deg) translateY(0px)' }
        ], { duration: 5000, easing: 'ease-in-out' }));
      }
      if (eyes && typeof eyes.animate === 'function') {
        activeAnims.push(eyes.animate([
          { transform: 'scaleY(1)', transformOrigin: 'center' },
          { transform: 'scaleY(0.1)', offset: 0.24 },
          { transform: 'scaleY(1)', offset: 0.28 },
          { transform: 'scaleY(1)', offset: 0.76 },
          { transform: 'scaleY(0.1)', offset: 0.80 },
          { transform: 'scaleY(1)' }
        ], { duration: 5000, easing: 'linear' }));
      }
      if (countEl && typeof countEl.animate === 'function') {
        activeAnims.push(countEl.animate([
          { transform: 'scale(1)' },
          { transform: 'scale(1.22)' },
          { transform: 'scale(1)' }
        ], { duration: 360, easing: 'ease-out' }));
      }
    } catch {}
  }

  function updatePill(animate = false) {
    if (!isShortFeedPage() || pillDismissed) {
      if (pillHost) {
        stopCartoonAnims();
        pillHost.remove();
        pillHost = null;
        pillShadow = null;
      }
      return;
    }
    const sh = ensurePill();
    if (!sh) return;
    const mood = getMood(pillState.count, pillState.limit);
    const avatar = sh.getElementById('sfAvatar');
    const countEl = sh.getElementById('sfCount');
    const moodEl = sh.getElementById('sfMood');
    const barEl = sh.getElementById('sfBar');
    avatar.innerHTML = renderCartoonSvg(mood);
    countEl.textContent = `${pillState.count} / ${pillState.limit} Reels`;
    moodEl.textContent = mood.label;
    moodEl.style.color = mood.color;
    const pct = Math.min(100, Math.round((pillState.count / Math.max(1, pillState.limit)) * 100));
    barEl.style.width = `${pct}%`;
    barEl.style.background = mood.color;
    if (animate) play5sCartoonCycle(avatar, countEl);
  }

  async function syncReelStatus(animate = false) {
    const res = await send({ type: 'FOCUS_GET_REEL_STATUS' });
    if (res && typeof res.count === 'number') {
      pillState.count = res.count;
      pillState.limit = res.limit || 20;
      if (res.enabled === false) {
        if (pillHost) { pillHost.remove(); pillHost = null; pillShadow = null; }
        return;
      }
      updatePill(animate);
    }
  }

  // ---- YouTube Shorts & Long Video Watch Tracker ----
  function grabYouTubeTitle(kind) {
    const selectors = kind === 'short'
      ? [
          'yt-shorts-video-title-view-model',
          'h2.ytShortsVideoTitleViewModelShortsVideoTitle',
          'ytd-reel-player-header-renderer h2'
        ]
      : [
          'h1.ytd-watch-metadata yt-formatted-string',
          'ytd-watch-metadata h1',
          '#title h1 yt-formatted-string',
          'h1.title'
        ];
    for (const sel of selectors) {
      const txt = (document.querySelector(sel)?.textContent || '').trim();
      if (txt) return txt.slice(0, 120);
    }
    return String(document.title || (kind === 'short' ? 'YouTube Short' : 'YouTube Video'))
      .replace(/^\(\d+\)\s*/, '')
      .replace(/\s*-\s*YouTube$/i, '')
      .trim()
      .slice(0, 120);
  }

  function checkYouTube() {
    if (!isYouTube) return;
    const path = location.pathname;
    const video = pickVisibleActiveVideo();

    if (path.startsWith('/shorts/')) {
      if (document.hidden) return;
      const sid = path.split('/shorts/')[1]?.split(/[?/]/)[0] || '';
      const rKey = `yt_${sid}`;
      const cap = grabActiveCaptionSnippet();
      const dur = video && Number.isFinite(video.duration) ? Math.round(video.duration) : 0;
      if (sid) bindReplayWatcher(rKey, 'youtube');
      if (sid && !seenReels.has(rKey)) {
        seenReels.add(rKey);
        send({ type: 'FOCUS_SHORT_SCROLLED', id: rKey, platform: 'youtube', caption: cap, durationSec: dur }).then((res) => {
          if (res && typeof res.count === 'number') {
            pillState.count = res.count;
            pillState.limit = res.limit || 20;
            updatePill(true);
          } else {
            syncReelStatus(true);
          }
        });
      } else {
        updatePill(false);
      }
      if (sid && video && !video.paused && video.readyState >= 1) {
        send({
          type: 'FOCUS_YT_TICK',
          id: sid,
          kind: 'short',
          title: grabYouTubeTitle('short'),
          channel: grabYouTubeChannel(),
          caption: cap,
          watchedDelta: 5,
          durationSec: dur
        });
      }
      return;
    }

    updatePill(false);

    if (path === '/watch') {
      const vid = new URLSearchParams(location.search).get('v') || '';
      if (!vid) return;
      const now = Date.now();
      const title = grabYouTubeTitle('long');
      const channel = grabYouTubeChannel();
      const caption = grabActiveCaptionSnippet();
      const dur = video && Number.isFinite(video.duration) ? Math.round(video.duration) : 0;
      const isNewVideo = vid !== lastYtKey;

      if (isNewVideo) {
        lastYtKey = vid;
        lastYtSent = now;
        // Register the video in YouTube Log immediately on open (even before first 5s tick)
        if (!document.hidden) {
          send({
            type: 'FOCUS_YT_TICK',
            id: vid,
            kind: 'long',
            title,
            channel,
            caption,
            watchedDelta: 0,
            durationSec: dur
          });
        }
        return;
      }

      if (video && !video.paused && video.readyState >= 1) {
        const delta = Math.min(12, Math.max(1, Math.round((now - lastYtSent) / 1000)));
        lastYtSent = now;
        send({
          type: 'FOCUS_YT_TICK',
          id: vid,
          kind: 'long',
          title,
          channel,
          caption,
          watchedDelta: delta,
          durationSec: dur
        });
      } else {
        lastYtSent = now;
      }
    }
  }

  // ---- Instagram / Facebook / TikTok Accurate URL-Based Reel Scroll Counter ----
  function checkReels() {
    if ((!isInstagram && !isFacebook && !isTikTok) || document.hidden) return;
    const path = location.pathname;

    if (isInstagram) {
      const rid = extractInstagramReelId(path);
      if (rid) {
        const key = `ig_${rid}`;
        bindReplayWatcher(key, 'instagram');
        if (!seenReels.has(key)) {
          seenReels.add(key);
          pillState.lastId = rid;
          send({ type: 'FOCUS_REEL_SCROLLED', id: key, platform: 'instagram', site: 'instagram.com', caption: grabActiveCaptionSnippet() }).then((res) => {
            if (res && typeof res.count === 'number') {
              pillState.count = res.count;
              pillState.limit = res.limit || 20;
              updatePill(true);
            } else {
              syncReelStatus(true);
            }
          });
        } else {
          updatePill(false);
        }
        return;
      }
      updatePill(false);
      return;
    }

    if (isFacebook) {
      const rid = extractFacebookReelId(path, location.search);
      if (rid) {
        const key = `fb_${rid}`;
        bindReplayWatcher(key, 'facebook');
        if (!seenReels.has(key)) {
          seenReels.add(key);
          pillState.lastId = rid;
          send({ type: 'FOCUS_REEL_SCROLLED', id: key, platform: 'facebook', site: 'facebook.com', caption: grabActiveCaptionSnippet() }).then((res) => {
            if (res && typeof res.count === 'number') {
              pillState.count = res.count;
              pillState.limit = res.limit || 20;
              updatePill(true);
            } else {
              syncReelStatus(true);
            }
          });
        } else {
          updatePill(false);
        }
        return;
      }
      updatePill(false);
      return;
    }

    if (isTikTok) {
      const m = path.match(/\/video\/(\d+)/);
      const tid = m ? `tt_${m[1]}` : (isShortFeedPage() ? `tt_${path}_${Math.round(window.scrollY / 500)}` : '');
      if (tid) bindReplayWatcher(tid.slice(0, 60), 'tiktok');
      if (tid && !seenReels.has(tid)) {
        seenReels.add(tid);
        send({ type: 'FOCUS_REEL_SCROLLED', id: tid.slice(0, 60), platform: 'tiktok', site: 'tiktok.com', caption: grabActiveCaptionSnippet() }).then((res) => {
          if (res && typeof res.count === 'number') {
            pillState.count = res.count;
            pillState.limit = res.limit || 20;
            updatePill(true);
          } else {
            syncReelStatus(true);
          }
        });
      } else {
        updatePill(false);
      }
    }
  }

  // Respond to smart idle video check from service worker
  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (msg?.type === 'FOCUS_CHECK_VIDEO_PLAYING') {
      const videos = Array.from(document.querySelectorAll('video'));
      const playing = videos.some((v) => !v.paused && !v.ended && v.readyState >= 2);
      sendResponse({ playing });
      return false;
    }
    return false;
  });

  // Initial sync if landed directly on a Reel/Short URL
  if (isShortFeedPage()) {
    syncReelStatus(false);
  }
  if (isYouTube) checkYouTube();
  if (isInstagram || isFacebook || isTikTok) checkReels();

  // Lightweight 5-second interval (near-0% CPU)
  setInterval(() => {
    if (isYouTube) checkYouTube();
    if (isInstagram || isFacebook || isTikTok) checkReels();
    sendReelWatchTick();
  }, 5000);

  // Instant SPA URL change detector for Reels/Shorts swipes (exact URL ID tracking!)
  let prevHref = location.href;
  setInterval(() => {
    if (location.href !== prevHref) {
      prevHref = location.href;
      if (isYouTube) checkYouTube();
      if (isInstagram || isFacebook || isTikTok) checkReels();
    }
  }, 800);
})();

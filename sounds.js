/* Cash-register Cha-Ching and Ahooga warning horn.
   Clips play through Web Audio so iPhone Safari and the Home Screen app
   leave the lock-screen Now Playing widget with the music app already in use.
   Playback is best-effort: a blocked, muted, or missing clip never stops a save. */
(function (root) {
  function assetBase() {
    try {
      if (typeof document === 'undefined') return '';
      const scripts = document.getElementsByTagName('script');
      for (let i = scripts.length - 1; i >= 0; i--) {
        const src = String(scripts[i].src || '');
        if (src.indexOf('sounds.js') >= 0) return src.replace(/sounds\.js(?:\?.*)?$/, '');
      }
    } catch (e) { /* fall back to a path beside the current page */ }
    return '';
  }

  const PLAY_DEADLINE_MS = 1500;
  const GESTURE_WINDOW_MS = 1500;

  let sharedCtx = null;
  let needsFreshContext = false;
  let gestureDepth = 0;
  let lastGestureAt = 0;
  let playGeneration = 0;
  let pendingPlayTimer = null;
  const players = [];

  function AudioContextCtor() {
    try { return root.AudioContext || root.webkitAudioContext || null; } catch (e) { return null; }
  }

  function hasWebAudio() {
    return !!AudioContextCtor();
  }

  function isAppleMobile() {
    try {
      const nav = root.navigator || {};
      const ua = String(nav.userAgent || '');
      const plat = String(nav.platform || '');
      const touch = Number(nav.maxTouchPoints || 0);
      if (/iP(hone|ad|od)/i.test(ua)) return true;
      if (/CriOS|FxiOS|EdgiOS|OPiOS/i.test(ua)) return true;
      if (plat === 'MacIntel' && touch > 1) return true;
      return false;
    } catch (e) { return false; }
  }

  function htmlAudioAllowed() {
    return !hasWebAudio() && !isAppleMobile();
  }

  function contextState(c) {
    try { return String((c && c.state) || ''); } catch (e) { return ''; }
  }

  function dropDecodedBuffers() {
    for (let i = 0; i < players.length; i++) {
      try { players[i].dropDecoded(); } catch (e) { /* later decode still tries */ }
    }
  }

  function discardSharedContext() {
    const old = sharedCtx;
    sharedCtx = null;
    dropDecodedBuffers();
    if (!old) return;
    try { old.onstatechange = null; } catch (e) { /* closed contexts ignore listeners */ }
    try {
      if (contextState(old) !== 'closed' && typeof old.close === 'function') {
        const closed = old.close();
        if (closed && typeof closed.catch === 'function') closed.catch(function () {});
      }
    } catch (e) { /* a wedged context can stay unused */ }
  }

  function watchContext(c) {
    if (!c) return;
    try {
      c.onstatechange = function () {
        const state = contextState(c);
        if (state === 'interrupted' || state === 'suspended') needsFreshContext = needsFreshContext || state === 'interrupted';
        if (state === 'closed') {
          needsFreshContext = true;
          if (sharedCtx === c) sharedCtx = null;
          dropDecodedBuffers();
        }
        if (state === 'running') needsFreshContext = false;
      };
    } catch (e) { /* state watching is optional */ }
  }

  function createFreshContext() {
    const AC = AudioContextCtor();
    if (!AC) return null;
    discardSharedContext();
    try {
      sharedCtx = new AC();
      watchContext(sharedCtx);
      needsFreshContext = false;
    } catch (e) { sharedCtx = null; }
    return sharedCtx;
  }

  function existingContext() {
    if (sharedCtx && contextState(sharedCtx) === 'closed') {
      discardSharedContext();
      needsFreshContext = true;
    }
    return sharedCtx;
  }

  function nowMs() {
    try { return Date.now(); } catch (e) { return 0; }
  }

  function recentlyGestured() {
    return lastGestureAt > 0 && (nowMs() - lastGestureAt) <= GESTURE_WINDOW_MS;
  }

  function pageIsHidden() {
    try {
      return typeof document !== 'undefined' && document.visibilityState === 'hidden';
    } catch (e) { return false; }
  }

  function cancelPendingPlayback() {
    playGeneration += 1;
    if (pendingPlayTimer && typeof clearTimeout === 'function') {
      try { clearTimeout(pendingPlayTimer); } catch (e) { /* timer already gone */ }
    }
    pendingPlayTimer = null;
  }

  function armPlayDeadline(generation, startedAt) {
    if (pendingPlayTimer && typeof clearTimeout === 'function') {
      try { clearTimeout(pendingPlayTimer); } catch (e) { /* replace the previous deadline */ }
    }
    pendingPlayTimer = null;
    if (typeof setTimeout !== 'function') return;
    const wait = Math.max(0, PLAY_DEADLINE_MS - (nowMs() - startedAt));
    pendingPlayTimer = setTimeout(function () {
      pendingPlayTimer = null;
      if (generation === playGeneration) cancelPendingPlayback();
    }, wait);
  }

  function playStillWanted(generation, startedAt) {
    if (generation !== playGeneration) return false;
    if (pageIsHidden()) return false;
    return (nowMs() - startedAt) <= PLAY_DEADLINE_MS;
  }

  function resumeExisting() {
    const c = existingContext();
    if (!c) return null;
    const state = contextState(c);
    if ((state === 'suspended' || state === 'interrupted') && typeof c.resume === 'function') {
      try {
        const resumed = c.resume();
        if (resumed && typeof resumed.then === 'function') {
          resumed.then(function () {
            if (contextState(c) !== 'running') needsFreshContext = true;
          }).catch(function () { needsFreshContext = true; });
        }
      } catch (e) { needsFreshContext = true; }
    }
    return c;
  }

  function recoverPlayers() {
    const c = existingContext();
    playSilentUnlock(c);
    for (let i = 0; i < players.length; i++) {
      try { players[i].decode(); } catch (e) { /* later play still tries */ }
    }
    return c;
  }

  function prepareContext(fromGesture) {
    let c = existingContext();
    const state = contextState(c);
    const wedged = !!(c && (state === 'closed' || state === 'interrupted' || needsFreshContext));
    if ((fromGesture || wedged) && (!c || wedged)) c = createFreshContext();
    if (!c && fromGesture) c = createFreshContext();
    if (!c) return null;
    const now = contextState(c);
    if ((now === 'suspended' || now === 'interrupted') && typeof c.resume === 'function') {
      try {
        const resumed = c.resume();
        if (resumed && typeof resumed.then === 'function') {
          resumed.then(function () {
            if (contextState(sharedCtx) !== 'running') needsFreshContext = true;
          }).catch(function () {
            needsFreshContext = true;
            if (fromGesture) {
              try {
                createFreshContext();
                const fresh = existingContext();
                if (fresh && typeof fresh.resume === 'function') {
                  try {
                    const kicked = fresh.resume();
                    if (kicked && typeof kicked.catch === 'function') kicked.catch(function () {});
                  } catch (e) { /* next tap still tries */ }
                }
                recoverPlayers();
              } catch (e) { /* next tap still tries */ }
            }
          });
        }
      } catch (e) {
        needsFreshContext = true;
        if (fromGesture) {
          c = createFreshContext();
          recoverPlayers();
        }
      }
    }
    return sharedCtx || c;
  }

  function playSilentUnlock(c) {
    if (!c || typeof c.createBuffer !== 'function' || typeof c.createBufferSource !== 'function') return;
    try {
      const rate = Number(c.sampleRate) > 0 ? Number(c.sampleRate) : 22050;
      const buf = c.createBuffer(1, 1, rate);
      const node = c.createBufferSource();
      node.buffer = buf;
      node.connect(c.destination);
      node.start(0);
    } catch (e) { /* silent unlock is optional */ }
  }

  function decode(c, arr) {
    return new Promise(function (resolve, reject) {
      try {
        const copy = arr && arr.slice ? arr.slice(0) : arr;
        const ret = c.decodeAudioData(copy, resolve, reject);
        if (ret && typeof ret.then === 'function') ret.then(resolve, reject);
      } catch (e) { reject(e); }
    });
  }

  function startNode(c, decoded) {
    if (!c || !decoded) return false;
    try {
      const node = c.createBufferSource();
      node.buffer = decoded;
      node.connect(c.destination);
      node.start(0);
      return true;
    } catch (e) { return false; }
  }

  function whenUsable(c, fromGesture, fn, generation, startedAt) {
    if (!c) return;
    const run = function (ctx) {
      if (!playStillWanted(generation, startedAt)) return;
      try { fn(ctx || c); } catch (e) { /* closed or muted context */ }
    };
    if (contextState(c) === 'running') { run(c); return; }
    const afterResume = function () {
      if (!playStillWanted(generation, startedAt)) return;
      const live = existingContext() || c;
      if (contextState(live) === 'running') { run(live); return; }
      if (!fromGesture) { needsFreshContext = true; return; }
      const fresh = createFreshContext();
      if (!fresh) return;
      const kick = function () {
        if (!playStillWanted(generation, startedAt)) return;
        run(existingContext() || fresh);
      };
      if (contextState(fresh) === 'running') { kick(); return; }
      if (typeof fresh.resume === 'function') {
        try {
          const resumed = fresh.resume();
          if (resumed && typeof resumed.then === 'function') {
            resumed.then(kick).catch(function () {
              if (playStillWanted(generation, startedAt)) needsFreshContext = true;
            });
            return;
          }
        } catch (e) { /* try to start anyway */ }
      }
      kick();
    };
    if (typeof c.resume === 'function') {
      try {
        const resumed = c.resume();
        if (resumed && typeof resumed.then === 'function') {
          resumed.then(afterResume).catch(afterResume);
          return;
        }
      } catch (e) { /* recreate below when this is a gesture */ }
    }
    afterResume();
  }

  function makePlayer(SRC) {
    let clip = null;
    let raw = null;
    let rawWait = null;
    let buffer = null;
    let bufferWait = null;
    let decodeCtx = null;

    function soundUrl() {
      try {
        const v = (typeof APP_VERSION === 'string' && APP_VERSION) ? APP_VERSION : '';
        const file = v ? SRC + '?v=' + encodeURIComponent(v) : SRC;
        return assetBase() + file;
      } catch (e) { return SRC; }
    }

    function ensureClip() {
      if (!htmlAudioAllowed()) return null;
      if (clip) return clip;
      if (typeof Audio === 'undefined') return null;
      try {
        clip = new Audio();
        clip.preload = 'auto';
        clip.setAttribute('playsinline', '');
        clip.setAttribute('webkit-playsinline', '');
        clip.playsInline = true;
        clip.src = soundUrl();
        try { clip.load(); } catch (e) { /* play() can still fetch later */ }
      } catch (e) { clip = null; }
      return clip;
    }

    function prefetchRaw() {
      if (raw) return Promise.resolve(raw);
      if (rawWait) return rawWait;
      if (typeof fetch !== 'function') return Promise.resolve(null);
      rawWait = fetch(soundUrl()).then(function (r) {
        if (!r || !r.ok) throw new Error('sound');
        return r.arrayBuffer();
      }).then(function (arr) {
        raw = arr;
        return raw;
      }).catch(function () {
        rawWait = null;
        return null;
      });
      return rawWait;
    }

    function dropDecoded() {
      buffer = null;
      bufferWait = null;
      decodeCtx = null;
    }

    function decodeBuffer() {
      const c = existingContext();
      if (!c) return Promise.resolve(null);
      if (buffer && decodeCtx === c) return Promise.resolve(buffer);
      if (bufferWait && decodeCtx === c) return bufferWait;
      decodeCtx = c;
      bufferWait = prefetchRaw().then(function (arr) {
        if (!arr) return null;
        const live = existingContext();
        if (!live) return null;
        decodeCtx = live;
        return decode(live, arr);
      }).then(function (decoded) {
        if (!decoded) {
          bufferWait = null;
          return null;
        }
        const live = existingContext();
        if (!live || decodeCtx !== live) {
          dropDecoded();
          return live ? decodeBuffer() : null;
        }
        buffer = decoded;
        return buffer;
      }).catch(function () {
        bufferWait = null;
        return null;
      });
      return bufferWait;
    }

    function playDecodedNow(c, decoded) {
      if (!c || !decoded) return false;
      if (contextState(c) !== 'running') return false;
      return startNode(c, decoded);
    }

    function playWhenReady(fromGesture) {
      const generation = playGeneration + 1;
      playGeneration = generation;
      const startedAt = nowMs();
      armPlayDeadline(generation, startedAt);
      const c = prepareContext(fromGesture);
      if (buffer && c && decodeCtx === c && playDecodedNow(c, buffer)) {
        if (pendingPlayTimer && typeof clearTimeout === 'function') {
          try { clearTimeout(pendingPlayTimer); } catch (e) { /* playback already started */ }
        }
        pendingPlayTimer = null;
        return;
      }
      whenUsable(c, fromGesture, function (live) {
        if (!playStillWanted(generation, startedAt)) return;
        const ctx = live || existingContext();
        if (buffer && decodeCtx === ctx && playDecodedNow(ctx, buffer)) return;
        decodeBuffer().then(function (decoded) {
          if (!decoded || !playStillWanted(generation, startedAt)) return;
          const ready = existingContext();
          if (ready && contextState(ready) === 'running') {
            startNode(ready, decoded);
            return;
          }
          whenUsable(ready, fromGesture, function (running) {
            if (!playStillWanted(generation, startedAt)) return;
            const liveCtx = running || existingContext();
            if (liveCtx && contextState(liveCtx) === 'running') startNode(liveCtx, decoded);
          }, generation, startedAt);
        }).catch(function () {});
      }, generation, startedAt);
    }

    function playHtml() {
      const a = ensureClip();
      if (!a) return;
      try { a.pause(); } catch (e) {}
      try { a.muted = false; a.volume = 1; a.currentTime = 0; } catch (e) {}
      try {
        const started = a.play();
        if (started && typeof started.then === 'function') started.catch(function () {});
      } catch (e) { /* stay silent */ }
    }

    function unlock() {
      try {
        const c = prepareContext(true);
        playSilentUnlock(c);
        decodeBuffer();
      } catch (e) { /* later taps still try to unlock */ }
    }

    function play() {
      try {
        if (pageIsHidden()) {
          cancelPendingPlayback();
          return;
        }
        if (hasWebAudio()) {
          const fromGesture = gestureDepth > 0 || recentlyGestured() || !existingContext() || typeof document === 'undefined';
          playWhenReady(fromGesture);
          return;
        }
        if (htmlAudioAllowed()) playHtml();
      } catch (e) {
        try {
          if (hasWebAudio()) {
            const fromGesture = gestureDepth > 0 || recentlyGestured() || !existingContext() || typeof document === 'undefined';
            playWhenReady(fromGesture);
          }
        } catch (e2) { /* stay silent */ }
      }
    }

    function bind() {
      try { prefetchRaw(); } catch (e) { /* prefetch is optional */ }
    }

    const player = {
      SRC: SRC,
      play: play,
      unlock: unlock,
      soundUrl: soundUrl,
      bind: bind,
      dropDecoded: dropDecoded,
      decode: decodeBuffer,
    };
    players.push(player);
    return player;
  }

  const ChaChing = makePlayer('sounds/cha-ching.mp3');
  const horn = makePlayer('sounds/warning-horn.mp3');

  function isFailedSave(msg) {
    return /could not save|problem:|storage is not ready|could not be changed|could not be deleted/i.test(String(msg || ''));
  }

  const WarningHorn = {
    SRC: horn.SRC,
    play: horn.play,
    unlock: horn.unlock,
    soundUrl: horn.soundUrl,
    isFailedSave: isFailedSave,
    playIfFailedSave: function (msg) {
      if (!isFailedSave(msg)) return false;
      try { WarningHorn.play(); } catch (e) { /* warning text still shows */ }
      return true;
    },
    confirmWithHorn: function (msg) {
      try { WarningHorn.play(); } catch (e) { /* the confirmation still shows */ }
      return confirm(msg);
    },
  };

  function onGesture() {
    gestureDepth += 1;
    lastGestureAt = nowMs();
    try {
      ChaChing.unlock();
      horn.unlock();
    } finally {
      const release = function () { gestureDepth = Math.max(0, gestureDepth - 1); };
      if (typeof setTimeout === 'function') setTimeout(release, 0);
      else release();
    }
  }

  function onHidden() {
    try { cancelPendingPlayback(); } catch (e) { /* next tap still tries */ }
  }

  function onReturn() {
    try {
      if (pageIsHidden()) {
        onHidden();
        return;
      }
      cancelPendingPlayback();
      resumeExisting();
    } catch (e) { /* next tap still unlocks */ }
  }

  function listen(target, type, fn, capture) {
    if (!target || typeof target.addEventListener !== 'function') return;
    try {
      target.addEventListener(type, fn, { capture: !!capture, passive: true });
    } catch (e) {
      try { target.addEventListener(type, fn, !!capture); } catch (e2) { /* older hosts still play on tap */ }
    }
  }

  function bind() {
    ChaChing.bind();
    horn.bind();
    if (typeof document === 'undefined') return;
    ['pointerdown', 'pointerup', 'touchstart', 'touchend', 'mousedown', 'click', 'keydown', 'change'].forEach(function (type) {
      listen(document, type, onGesture, true);
    });
    listen(document, 'visibilitychange', function () {
      if (pageIsHidden()) onHidden();
      else onReturn();
    }, false);
    listen(root, 'pageshow', onReturn, false);
    listen(root, 'focus', onReturn, false);
    listen(root, 'pagehide', onHidden, false);
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bind);
    else bind();
  }

  root.ChaChing = ChaChing;
  root.WarningHorn = WarningHorn;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = ChaChing;
    module.exports.ChaChing = ChaChing;
    module.exports.WarningHorn = WarningHorn;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);

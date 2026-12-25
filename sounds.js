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

  let sharedCtx = null;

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

  function audioContext() {
    const AC = AudioContextCtor();
    if (!AC) return null;
    if (!sharedCtx) {
      try { sharedCtx = new AC(); } catch (e) { sharedCtx = null; }
    }
    return sharedCtx;
  }

  function resumeContext() {
    const c = audioContext();
    if (!c) return null;
    const state = String(c.state || '');
    if ((state === 'suspended' || state === 'interrupted') && typeof c.resume === 'function') {
      try {
        const resumed = c.resume();
        if (resumed && typeof resumed.catch === 'function') resumed.catch(function () {});
      } catch (e) { /* gesture unlock is optional */ }
    }
    return c;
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

  function whenRunning(c, fn) {
    if (!c) return;
    const run = function () { try { fn(); } catch (e) { /* closed or muted context */ } };
    if (String(c.state || '') === 'running') { run(); return; }
    if (typeof c.resume === 'function') {
      try {
        const resumed = c.resume();
        if (resumed && typeof resumed.then === 'function') {
          resumed.then(run).catch(function () { run(); });
          return;
        }
      } catch (e) { /* try to start anyway */ }
    }
    run();
  }

  function makePlayer(SRC) {
    let clip = null;
    let buffer = null;
    let bufferWait = null;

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

    function loadBuffer() {
      const c = audioContext();
      if (!c) return Promise.resolve(null);
      if (buffer) return Promise.resolve(buffer);
      if (bufferWait) return bufferWait;
      if (typeof fetch !== 'function') return Promise.resolve(null);
      bufferWait = fetch(soundUrl()).then(function (r) {
        if (!r || !r.ok) throw new Error('sound');
        return r.arrayBuffer();
      }).then(function (arr) {
        return decode(c, arr);
      }).then(function (decoded) {
        buffer = decoded;
        return buffer;
      }).catch(function () {
        bufferWait = null;
        return null;
      });
      return bufferWait;
    }

    function startDecoded(decoded) {
      const c = resumeContext();
      if (!c || !decoded) return;
      whenRunning(c, function () {
        const node = c.createBufferSource();
        node.buffer = decoded;
        node.connect(c.destination);
        node.start(0);
      });
    }

    function playBuffer() {
      try {
        resumeContext();
        loadBuffer().then(function (decoded) {
          if (!decoded) return;
          startDecoded(decoded);
        }).catch(function () {});
      } catch (e) { /* never throw into a save */ }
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
        const c = resumeContext();
        playSilentUnlock(c);
        loadBuffer();
      } catch (e) { /* later taps still try to unlock */ }
    }

    function play() {
      try {
        if (hasWebAudio()) {
          playBuffer();
          return;
        }
        if (htmlAudioAllowed()) playHtml();
      } catch (e) {
        try { if (hasWebAudio()) playBuffer(); } catch (e2) { /* stay silent */ }
      }
    }

    function bind() {
      try { loadBuffer(); } catch (e) { /* prefetch is optional */ }
    }

    return { SRC: SRC, play: play, unlock: unlock, soundUrl: soundUrl, bind: bind };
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

  function bind() {
    ChaChing.bind();
    horn.bind();
    if (typeof document === 'undefined') return;
    const onGesture = function () {
      ChaChing.unlock();
      horn.unlock();
    };
    ['pointerdown', 'touchstart', 'mousedown', 'click', 'keydown'].forEach(function (type) {
      document.addEventListener(type, onGesture, { capture: true, passive: true });
    });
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

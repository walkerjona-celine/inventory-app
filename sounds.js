/* Cash-register cha-ching for Dispatch Paid and Account payments.
   Playback is best-effort: a blocked, muted, or missing clip never stops a save. */
(function (root) {
  const SRC = 'sounds/cha-ching.mp3';
  let clip = null;
  let ctx = null;
  let buffer = null;
  let bufferWait = null;
  let unlocked = false;
  let playGen = 0;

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

  function soundUrl() {
    try {
      const v = (typeof APP_VERSION === 'string' && APP_VERSION) ? APP_VERSION : '';
      const file = v ? SRC + '?v=' + encodeURIComponent(v) : SRC;
      return assetBase() + file;
    } catch (e) { return SRC; }
  }

  function ensureClip() {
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

  function audioContext() {
    const AC = root.AudioContext || root.webkitAudioContext;
    if (!AC) return null;
    if (!ctx) {
      try { ctx = new AC(); } catch (e) { ctx = null; }
    }
    return ctx;
  }

  function resumeContext() {
    const c = audioContext();
    if (c && c.state === 'suspended' && typeof c.resume === 'function') {
      try {
        const resumed = c.resume();
        if (resumed && typeof resumed.catch === 'function') resumed.catch(function () {});
      } catch (e) { /* gesture unlock is optional */ }
    }
    return c;
  }

  function decode(c, arr) {
    return new Promise(function (resolve, reject) {
      try {
        const ret = c.decodeAudioData(arr, resolve, reject);
        if (ret && typeof ret.then === 'function') ret.then(resolve, reject);
      } catch (e) { reject(e); }
    });
  }

  function loadBuffer() {
    const c = audioContext();
    if (!c) return Promise.resolve(null);
    if (buffer) return Promise.resolve(buffer);
    if (bufferWait) return bufferWait;
    bufferWait = fetch(soundUrl()).then(function (r) {
      if (!r || !r.ok) throw new Error('sound');
      return r.arrayBuffer();
    }).then(function (arr) {
      return decode(c, arr.slice ? arr.slice(0) : arr);
    }).then(function (decoded) {
      buffer = decoded;
      return buffer;
    }).catch(function () {
      bufferWait = null;
      return null;
    });
    return bufferWait;
  }

  function playBuffer() {
    try {
      const c = resumeContext();
      if (!c) return;
      loadBuffer().then(function (decoded) {
        if (!decoded) return;
        try {
          const node = c.createBufferSource();
          node.buffer = decoded;
          node.connect(c.destination);
          node.start(0);
        } catch (e) { /* closed or muted context */ }
      }).catch(function () {});
    } catch (e) { /* never throw into a save */ }
  }

  function unlock() {
    resumeContext();
    loadBuffer();
    const a = ensureClip();
    if (!a || unlocked) return;
    const gen = playGen;
    try {
      a.muted = true;
      const started = a.play();
      const finish = function () {
        if (playGen !== gen) return;
        try { a.pause(); a.currentTime = 0; } catch (e) {}
        try { a.muted = false; } catch (e) {}
        unlocked = true;
      };
      if (started && typeof started.then === 'function') {
        started.then(finish).catch(function () {
          try { a.muted = false; } catch (e) {}
        });
      } else finish();
    } catch (e) { /* later Paid / Save taps still try play() */ }
  }

  function play() {
    playGen += 1;
    try {
      resumeContext();
      const a = ensureClip();
      if (a) {
        try { a.pause(); } catch (e) {}
        try { a.muted = false; a.volume = 1; a.currentTime = 0; } catch (e) {}
        try {
          const started = a.play();
          unlocked = true;
          if (started && typeof started.then === 'function') {
            started.catch(function () { playBuffer(); });
          }
          return;
        } catch (e) { /* fall through to Web Audio */ }
      }
      playBuffer();
    } catch (e) {
      try { playBuffer(); } catch (e2) { /* stay silent */ }
    }
  }

  function bind() {
    ensureClip();
    loadBuffer();
    if (typeof document === 'undefined') return;
    const onGesture = function () { unlock(); };
    ['pointerdown', 'touchstart', 'mousedown', 'keydown'].forEach(function (type) {
      document.addEventListener(type, onGesture, { capture: true, passive: true });
    });
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bind);
    else bind();
  }

  const api = { SRC: SRC, play: play, unlock: unlock, soundUrl: soundUrl };
  root.ChaChing = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);

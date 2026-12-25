/* Cash-register cha-ching and Ahooga warning horn.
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

  function makePlayer(SRC) {
    let clip = null;
    let ctx = null;
    let buffer = null;
    let bufferWait = null;
    let unlocked = false;
    let playGen = 0;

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
      } catch (e) { /* later taps still try play() */ }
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
    ['pointerdown', 'touchstart', 'mousedown', 'keydown'].forEach(function (type) {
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

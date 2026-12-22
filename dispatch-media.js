/* Dispatch photo helpers. Compressed JPEGs live in app_settings under
   media:dsp:<id>, separate from dsp:% post rows. Post records keep only
   lightweight { id, w, h } refs. */
(function (root) {
  const MEDIA_PREFIX = 'media:dsp:';
  const MAX_EDGE = 1400;
  const JPEG_QUALITY = 0.82;
  const MAX_PHOTOS = 8;
  const IDB_NAME = 'depot-dsp-media';
  const IDB_STORE = 'photos';
  const memory = new Map();

  function mediaKey(id) { return MEDIA_PREFIX + String(id || ''); }
  function isMediaKey(key) { return String(key || '').indexOf(MEDIA_PREFIX) === 0; }
  function photoIdFromKey(key) {
    const k = String(key || '');
    return isMediaKey(k) ? k.slice(MEDIA_PREFIX.length) : '';
  }
  function newPhotoId() {
    return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  }
  function coercePhotoRef(item) {
    if (!item) return null;
    if (typeof item === 'string') {
      const id = String(item).trim();
      return id ? { id: id, w: 0, h: 0 } : null;
    }
    if (typeof item !== 'object') return null;
    const id = String(item.id || '').trim();
    if (!id) return null;
    const w = Math.max(0, Math.round(Number(item.w) || 0));
    const h = Math.max(0, Math.round(Number(item.h) || 0));
    return { id: id, w: w, h: h };
  }
  function coercePhotos(list) {
    const out = [];
    const seen = new Set();
    (Array.isArray(list) ? list : []).forEach(item => {
      const ref = coercePhotoRef(item);
      if (!ref || seen.has(ref.id)) return;
      seen.add(ref.id);
      out.push(ref);
    });
    return out.slice(0, MAX_PHOTOS);
  }
  function photoIds(list) {
    return coercePhotos(list).map(p => p.id);
  }
  function removedPhotoIds(prev, next) {
    const keep = new Set(photoIds(next));
    return photoIds(prev).filter(id => !keep.has(id));
  }
  function fitSize(width, height, maxEdge) {
    const w = Math.max(1, Math.round(Number(width) || 1));
    const h = Math.max(1, Math.round(Number(height) || 1));
    const cap = Math.max(1, Math.round(Number(maxEdge) || MAX_EDGE));
    const longest = Math.max(w, h);
    if (longest <= cap) return { w: w, h: h };
    const scale = cap / longest;
    return { w: Math.max(1, Math.round(w * scale)), h: Math.max(1, Math.round(h * scale)) };
  }
  function coerceMediaRecord(raw, fallbackId) {
    let rec = raw;
    if (typeof raw === 'string') {
      try { rec = JSON.parse(raw); } catch (e) {
        rec = { data: raw };
      }
    }
    if (!rec || typeof rec !== 'object') return null;
    const id = String(rec.id || fallbackId || '').trim();
    const data = String(rec.data || rec.jpeg || '');
    if (!id || !data) return null;
    if (data.indexOf('data:image/') !== 0 && data.indexOf('/9j/') !== 0 && data.indexOf('iVBOR') !== 0) {
      if (!/^[A-Za-z0-9+/=\s]+$/.test(data.slice(0, 80))) return null;
    }
    const mime = String(rec.mime || (data.indexOf('data:image/png') === 0 ? 'image/png' : 'image/jpeg'));
    const fitted = fitSize(rec.w, rec.h, MAX_EDGE);
    const dataUrl = data.indexOf('data:image/') === 0 ? data : ('data:' + mime + ';base64,' + data.replace(/\s+/g, ''));
    return { id: id, mime: mime, w: fitted.w, h: fitted.h, data: dataUrl };
  }
  function mediaValue(rec) {
    const clean = coerceMediaRecord(rec, rec && rec.id);
    if (!clean) return '';
    return JSON.stringify({ id: clean.id, mime: clean.mime, w: clean.w, h: clean.h, data: clean.data });
  }
  function rememberPhoto(rec) {
    const clean = coerceMediaRecord(rec, rec && rec.id);
    if (!clean) return null;
    memory.set(clean.id, clean);
    return clean;
  }
  function cachedPhoto(id) {
    return memory.get(String(id || '')) || null;
  }
  function forgetPhoto(id) {
    memory.delete(String(id || ''));
  }
  function clearPhotoMemory() { memory.clear(); }

  function openDb() {
    return new Promise((resolve, reject) => {
      if (!root.indexedDB) { resolve(null); return; }
      const req = root.indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) db.createObjectStore(IDB_STORE, { keyPath: 'id' });
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error || new Error('idb'));
    });
  }
  async function idbPut(rec) {
    const clean = rememberPhoto(rec);
    if (!clean) return null;
    try {
      const db = await openDb();
      if (!db) return clean;
      await new Promise((resolve, reject) => {
        const tx = db.transaction(IDB_STORE, 'readwrite');
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
        tx.objectStore(IDB_STORE).put(clean);
      });
      db.close();
    } catch (e) { /* memory cache still holds the photo */ }
    return clean;
  }
  async function idbGet(id) {
    const hit = cachedPhoto(id);
    if (hit) return hit;
    try {
      const db = await openDb();
      if (!db) return null;
      const rec = await new Promise((resolve, reject) => {
        const tx = db.transaction(IDB_STORE, 'readonly');
        const req = tx.objectStore(IDB_STORE).get(String(id || ''));
        req.onsuccess = () => resolve(req.result || null);
        req.onerror = () => reject(req.error);
      });
      db.close();
      return rec ? rememberPhoto(rec) : null;
    } catch (e) { return null; }
  }
  async function idbDel(id) {
    forgetPhoto(id);
    try {
      const db = await openDb();
      if (!db) return;
      await new Promise((resolve, reject) => {
        const tx = db.transaction(IDB_STORE, 'readwrite');
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
        tx.objectStore(IDB_STORE).delete(String(id || ''));
      });
      db.close();
    } catch (e) { /* already gone from memory */ }
  }

  function loadImageElement(file) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
      img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('image')); };
      img.src = url;
    });
  }
  async function readBitmap(file) {
    if (typeof createImageBitmap === 'function') {
      try { return await createImageBitmap(file, { imageOrientation: 'from-image' }); }
      catch (e) {
        try { return await createImageBitmap(file); } catch (err) { /* fall through to Image */ }
      }
    }
    return loadImageElement(file);
  }
  function canvasToJpeg(canvas, quality) {
    return new Promise((resolve, reject) => {
      if (canvas.toBlob) {
        canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('jpeg')), 'image/jpeg', quality);
        return;
      }
      try {
        const data = canvas.toDataURL('image/jpeg', quality);
        resolve(data);
      } catch (e) { reject(e); }
    });
  }
  function blobToDataUrl(blob) {
    if (typeof blob === 'string') return Promise.resolve(blob);
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(reader.error || new Error('read'));
      reader.readAsDataURL(blob);
    });
  }
  async function compressImage(file, opts) {
    const o = opts || {};
    const maxEdge = o.maxEdge || MAX_EDGE;
    const quality = o.quality || JPEG_QUALITY;
    if (!file) throw new Error('photo');
    const bitmap = await readBitmap(file);
    const srcW = bitmap.width || bitmap.naturalWidth || 1;
    const srcH = bitmap.height || bitmap.naturalHeight || 1;
    const size = fitSize(srcW, srcH, maxEdge);
    const canvas = document.createElement('canvas');
    canvas.width = size.w;
    canvas.height = size.h;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, size.w, size.h);
    ctx.drawImage(bitmap, 0, 0, size.w, size.h);
    if (bitmap.close) try { bitmap.close(); } catch (e) { /* Image element */ }
    let blob = await canvasToJpeg(canvas, quality);
    let dataUrl = await blobToDataUrl(blob);
    if (dataUrl.length > 900000) {
      blob = await canvasToJpeg(canvas, 0.7);
      dataUrl = await blobToDataUrl(blob);
    }
    const rec = {
      id: o.id || newPhotoId(),
      mime: 'image/jpeg',
      w: size.w,
      h: size.h,
      data: dataUrl,
    };
    await idbPut(rec);
    return rec;
  }

  const api = {
    MEDIA_PREFIX, MAX_EDGE, JPEG_QUALITY, MAX_PHOTOS,
    mediaKey, isMediaKey, photoIdFromKey, newPhotoId,
    coercePhotoRef, coercePhotos, photoIds, removedPhotoIds, fitSize,
    coerceMediaRecord, mediaValue, rememberPhoto, cachedPhoto, forgetPhoto, clearPhotoMemory,
    idbPut, idbGet, idbDel, compressImage,
  };
  root.DspMedia = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);

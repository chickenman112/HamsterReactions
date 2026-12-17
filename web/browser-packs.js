// Personal collections belong to this browser profile. Only the user-selected
// raster files go through this importer. They never become part of catalog.js.
const BrowserPacks = (() => {
  'use strict';
  const MiB = 1024 * 1024;
  const unavailable = 'Local collections need browser storage. Allow site data or try a regular browser window.';

  // One record per collection. An add commits every image together, and a
  // competing tab cannot accidentally replace an existing collection.
  async function transaction(mode, operation, database = 'reaction-gallery-packs') {
    let db;
    try {
      db = await new Promise((resolve, reject) => {
        const request = indexedDB.open(database, 1);
        request.onupgradeneeded = () => request.result.createObjectStore('packs');
        request.onerror = () => reject(request.error);
        request.onsuccess = () => resolve(request.result);
      });
      return await new Promise((resolve, reject) => {
        const tx = db.transaction('packs', mode);
        const request = operation(tx.objectStore('packs'));
        tx.oncomplete = () => resolve(request.result);
        tx.onabort = () => reject(tx.error);
      });
    } catch (error) {
      if (error?.name === 'ConstraintError') throw Error('This collection already exists. Choose a different name.');
      if (error?.name === 'QuotaExceededError') throw Error('Browser storage is full. Try a smaller collection.');
      throw Error(unavailable, { cause: error });
    } finally {
      db?.close();
    }
  }

  // Some WebKit profiles accept bytes in IndexedDB but reject Blob handles.
  // Keep the cheaper representation for browsers that support it.
  async function save(pack) {
    const insert = () => transaction('readwrite', store => store.add(pack, pack.collection));
    try { return await insert(); }
    catch (error) {
      if (!['UnknownError', 'DataCloneError'].includes(error.cause?.name)) throw error;
      for (const row of pack.rows) {
        for (const key of ['png', 'animation']) {
          const blob = row[key];
          if (blob) row[key] = { type: blob.type, data: await blob.arrayBuffer() };
        }
      }
      return insert();
    }
  }

  // Allocate URLs only for images actually displayed. The browser releases
  // these on reload, including when a collection is removed.
  function asset(source, file) {
    let url;
    return { file, get url() {
      if (!url) {
        const blob = source instanceof Blob ? source : new Blob([source.data], { type: source.type });
        url = URL.createObjectURL(blob);
        source = null;
      }
      return url;
    } };
  }

  async function list() {
    const packs = await transaction('readonly', store => store.getAll());
    return packs.flatMap(({ collection, name, rows }) => rows.map(entry => {
      const { id, title, tags, width, height, png, animation } = entry;
      const row = Object.assign(asset(png, id + '.png'), {
        id, title, tags, width, height, category: 'Imported', collection, collectionName: name,
        credit: 'Personal collection', source: '', browserPack: true, scene: true, preserve: true,
        original: { file: id + '.png', width, height },
      });
      if (animation) row.animation = asset(animation, id + (animation.type === 'image/gif' ? '.gif' : '.webp'));
      return row;
    }));
  }

  // Skip complete GIF blocks. Looking for a frame marker inside compressed
  // pixel data would mislabel some stills and miss animations without delays.
  function animatedGif(bytes) {
    const tableSize = flags => flags & 128 ? 3 << ((flags & 7) + 1) : 0;
    let pos = 13 + tableSize(bytes[10]), frames = 0;
    while (pos < bytes.length) {
      const block = bytes[pos++];
      if (block === 0x2c) {
        if (++frames === 2) return true;
        pos += 10 + tableSize(bytes[pos + 8]); // image descriptor, table and LZW code size
      } else if (block === 0x21) pos++; // extension label
      else break;
      while (bytes[pos]) pos += bytes[pos] + 1;
      pos++;
    }
    return false;
  }

  function raster(bytes) {
    // Do not trust filename extensions or the type declared by a picker.
    const header = String.fromCharCode(...bytes.subarray(0, 21));
    if (header.startsWith('\x89PNG\r\n\x1a\n')) return ['image/png', false];
    if (header.startsWith('\xff\xd8\xff')) return ['image/jpeg', false];
    if (/^GIF8[79]a/.test(header)) return ['image/gif', animatedGif(bytes)];
    if (header.startsWith('RIFF') && header.slice(8, 12) === 'WEBP') {
      return ['image/webp', header.slice(12, 16) === 'VP8X' && Boolean(bytes[20] & 2)];
    }
    throw Error('Choose PNG, JPEG, GIF or WebP images.');
  }

  async function still(blob) {
    // The bitmap decoder returns a single frame even for animated sources.
    const bitmap = await createImageBitmap(blob);
    const { width, height } = bitmap;
    const canvas = document.createElement('canvas');
    try {
      if (width > 8192 || height > 8192 || width * height > 16777216) {
        throw Error('Use an image up to 16 megapixels and 8,192 pixels per side.');
      }
      canvas.width = width;
      canvas.height = height;
      canvas.getContext('2d').drawImage(bitmap, 0, 0);
      const png = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
      if (!png) throw Error('Could not make a PNG preview.');
      return { png, width, height };
    } finally {
      bitmap.close();
      canvas.width = canvas.height = 0;
    }
  }

  async function digest(data) {
    const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', data));
    return [...bytes.subarray(0, 8)].map(n => n.toString(16).padStart(2, '0')).join('');
  }

  async function readImage(file, collection) {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const [type, moving] = raster(bytes);
    const source = new Blob([bytes], { type });
    const row = await still(source);
    if (moving) row.animation = source;
    const path = file.webkitRelativePath || file.name;
    const key = path + '\0' + await digest(bytes);
    row.id = collection + '-' + await digest(new TextEncoder().encode(key));
    row.title = file.name.replace(/\.[^.]+$/, '').replace(/__\d+$/, '').trim() || 'Untitled';
    const words = [...path.split('/').slice(0, -1), row.title].join(' ')
      .replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase().split(/[\s\p{P}]+/u).filter(Boolean);
    row.tags = [...new Set([...words, moving ? 'animated' : 'still', type.slice(6)])];
    return row;
  }

  async function add(name, files, onProgress = () => {}) {
    name = name.trim().replace(/\s+/g, ' ');
    if (!name || name.length > 60) throw Error('Choose a collection name of 1–60 characters.');
    const images = Array.from(files);
    if (!images.length || images.length > 500) throw Error('Choose 1–500 images.');
    if (images.some(file => file.size > 16 * MiB)) throw Error('Each image must be 16 MB or smaller.');
    if (images.reduce((sum, file) => sum + file.size, 0) > 128 * MiB) throw Error('Choose up to 128 MB of images.');
    if (!globalThis.crypto?.subtle || !globalThis.createImageBitmap) {
      throw Error('Import requires a modern browser on HTTPS, localhost or an offline file.');
    }
    const normalized = name.normalize('NFKD').toLowerCase().replace(/[\u0300-\u036f]/g, '');
    const slug = normalized.replace(/[^a-z0-9]+/g, '-').slice(0, 40).replace(/^-|-$/g, '');
    const collection = 'local-' + (slug || await digest(new TextEncoder().encode(normalized)));
    if (await transaction('readonly', store => store.getKey(collection))) {
      throw Error('This collection already exists. Choose a different name.');
    }
    const rows = [], seen = new Set();
    let size = 0;
    for (const file of images) {
      let row;
      try { row = await readImage(file, collection); }
      catch (error) { throw Error(file.name + ' — ' + (error.message || 'Cannot read this image.')); }
      if (seen.has(row.id)) throw Error('This file was selected twice. ' + file.name);
      seen.add(row.id);
      size += row.png.size + (row.animation?.size || 0);
      if (size > 128 * MiB) throw Error('The PNGs and animations exceed 128 MB. Try fewer images.');
      rows.push(row);
      onProgress(rows.length, images.length);
    }
    return save({ collection, name, rows });
  }

  async function remove(collection) {
    if (!/^local-[a-z0-9-]+$/.test(collection)) throw Error('Choose a personal collection.');
    return transaction('readwrite', store => store.delete(collection));
  }

  // Keep verified offline downloads apart from user-selected image files.
  const downloads = 'reaction-gallery-public-v1';
  const offline = {
    read: hash => transaction('readonly', store => store.get(hash), downloads),
    save: (hash, rows) => transaction('readwrite', store => store.put(rows, hash), downloads),
    remove: hash => transaction('readwrite', store => store.delete(hash), downloads),
  };
  return { list, add, remove, offline };
})();

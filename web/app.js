'use strict';
// Canonical search for the file gallery, portable export and ChickenNotion.
const ReactionSearch = (() => {
  'use strict';
  const collectionNames = { goobers: 'Goofy Goobers', hamsters: 'Hamsters', chickens: 'Chickens' };
  const forms = new Map();
  for (const family of [
    'cry cries cried crying', 'tear tears teary tearful', 'frown frowns frowned frowning',
    'sob sobs sobbed sobbing', 'smile smiles smiled smiling', 'grin grins grinning',
    'laugh laughs laughed laughing', 'reply replies', 'costume costumes', 'heart hearts',
    'shock shocked shocking', 'confused confusion', 'angry anger', 'surprise surprised',
    'sleep sleeps sleeping', 'love loves loving', 'hug hugs hugging', 'kiss kisses kissing',
    'goober goobers', 'hamster hamsters', 'chicken chickens', 'cat cats',
  ]) {
    const words = family.split(' ');
    for (const word of words) forms.set(word, words[0]);
  }
  const normalize = value => value.normalize('NFKD').replace(/[\u0300-\u036f\ufe0e\ufe0f]/g, '')
    .toLowerCase().replace(/['’]/g, '').replace(/[\p{P}\s]+/gu, ' ').trim();
  const canonical = word => forms.get(word) || word;
  const tagKey = tag => canonical(normalize(tag));
  const order = ['happy', 'love', 'sad', 'mad', 'shock', 'confused', 'awkward', 'tired', 'silly', 'reply', 'life', 'food', 'costume'];
  function rank(name) {
    const index = order.indexOf(tagKey(name));
    return index < 0 ? order.length : index;
  }
  const allows = (row, motion) => motion === 'all' || Boolean(row.animation) === (motion === 'animated');

  // Personal data lives outside catalog rows, thumbnails and portable exports.
  function preferences(key) {
    let saved = new Map();
    let previous = '{}';
    function refresh() {
      if (!key) return false;
      try {
        const text = localStorage.getItem(key) || '{}';
        if (text === previous) return false;
        const next = new Map(Object.entries(JSON.parse(text)));
        // Include removals, but leave reactions without either profile alone.
        const touched = new Set([...saved.keys(), ...next.keys()]);
        saved = next;
        previous = text;
        return touched;
      } catch { return false; } // Preserve the session if storage is unavailable.
    }
    refresh();
    function read(id) {
      const data = saved.get(id);
      const aliases = Array.isArray(data?.aliases) ? data.aliases.filter(x =>
        typeof x === 'string' && x.length <= 60 && normalize(x)).slice(0, 12) : [];
      const uses = Number.isSafeInteger(data?.uses) && data.uses > 0 ? data.uses : 0;
      return { aliases, uses };
    }
    function write(id, data) {
      if (data.aliases.length || data.uses) saved.set(id, data);
      else saved.delete(id);
      try {
        if (key) {
          const text = JSON.stringify(Object.fromEntries(saved));
          localStorage.setItem(key, text);
          previous = text;
        }
        return true;
      } catch { return false; }
    }
    return { read, write, refresh };
  }

  function indexText(item) {
    item.nicknames = item.prefs.aliases.map(normalize);
    item.text = item.nicknames.length ? [item.base, ...item.nicknames].join(' ') : item.base;
    item.words = new Set(item.text.split(' ').map(canonical));
  }

  // A frequently copied substring must never displace an exact name.
  function relevance(item, phrase, terms) {
    if (!phrase) return 0;
    if (item.title === phrase) return 7;
    if (item.nicknames.includes(phrase)) return 6;
    if (item.tags.has(canonical(phrase))) return 5;
    let level = 4;
    for (const {term, key, whole} of terms) {
      if (item.words.has(key)) continue;
      // Keep short searches on word boundaries. "ok" must not match "shook".
      if (whole) return -1;
      if (item.text.startsWith(term) || item.text.includes(' ' + term)) level = Math.min(level, 2);
      else if (term.length >= 3 && item.text.includes(term)) level = 1;
      else return -1;
    }
    if (level === 4 && !(' ' + item.title + ' ').includes(' ' + phrase + ' ')) return 3;
    return level;
  }

  // Ignore source, file-format and collection labels when comparing moods.
  const metadata = new Set([
    'community', 'cutout', 'transparent', 'background', 'full scene', 'scene', 'original only',
    'original', 'line art', 'doodle', 'artist post', 'almarts27', 'reaction', 'little guy',
    'goober', 'goofy goober', 'hamster', 'chicken', 'discord', 'chkn', 'emoji', 'emote',
    'animated', 'gif', 'examples', 'sheet one', 'sheet two', 'first sheet', 'second sheet',
    'reference', 'supplied', 'collage', 'second', 'first',
  ]);

  function buildIndex(rows, prefs) {
    // Labels repeat across thousands of reactions. Share their normalized text
    // during construction only, without retaining a cache of personal queries.
    const normalized = new Map();
    function labelText(label) {
      let text = normalized.get(label);
      if (text === undefined) {
        text = normalize(label);
        normalized.set(label, text);
      }
      return text;
    }
    const names = Object.assign(Object.create(null), collectionNames);
    const labels = new Map();
    for (const row of rows) {
      if (row.collection && !names[row.collection]) {
        names[row.collection] = row.collectionName || row.collection;
      }
      // Keep the first label when collections say e.g. "Replies" and "Reply".
      const key = canonical(labelText(row.category));
      if (!labels.has(key)) labels.set(key, row.category);
    }
    const categories = [...labels.values()].sort((a, b) => rank(a) - rank(b));
    if (rows.some(row => row.tags.includes('examples'))) categories.unshift('Examples');
    const keys = new Map(categories.map(name => [name, tagKey(name)]));
    const groups = Object.fromEntries(Object.keys(names).map(name => [name, []]));
    const byId = new Map(), frequency = new Map();
    for (const row of rows) {
      const collection = row.collection || 'hamsters';
      const title = normalize(row.title), category = labelText(row.category);
      const mood = canonical(category), tags = new Set([mood]);
      const parts = [title, category, labelText(names[collection])];
      for (const key of row.alsoIn || []) parts.push(labelText(names[key] || ''));
      for (const tag of row.tags) {
        const text = labelText(tag);
        tags.add(canonical(text));
        parts.push(text);
      }
      const sections = categories.filter(name => tags.has(keys.get(name)));
      const base = parts.filter(Boolean).join(' ');
      const item = { row, tags, sections, base, title, prefs: prefs.read(row.id), mood };
      indexText(item);
      for (const tag of tags) frequency.set(tag, (frequency.get(tag) || 0) + 1);
      groups[collection].push(item);
      byId.set(row.id, item);
    }
    const collections = Object.keys(groups).filter(key => groups[key].length);
    const length = Math.max(...collections.map(key => groups[key].length));
    groups.all = [];
    for (let i = 0; i < length; i++) {
      for (const key of collections) if (groups[key][i]) groups.all.push(groups[key][i]);
    }
    // A shared drawing keeps one favorite, usage history and place in All together.
    for (const item of groups.all) {
      for (const key of item.row.alsoIn || []) groups[key]?.push(item);
    }
    return { names, labels, categories, groups, byId, frequency, collections };
  }

  function createSearch(rows, { storageKey } = {}) {
    const prefs = preferences(storageKey);
    const { names, labels, categories, groups, byId, frequency, collections } = buildIndex(rows, prefs);

    function find({ collection = 'goobers', query = '', tags = [], category = '', ids, motion = 'all' } = {}) {
      const selected = [...tags].map(tagKey);
      const section = labels.get(tagKey(category)) || category;
      const typed = normalize(query), sheets = [];
      const phrase = typed.replace(/\bsheet (one|two|1|2)\b/g, (_, n) => {
        sheets.push(n === '1' || n === 'one' ? 'sheet one' : 'sheet two');
        return ' ';
      }).replace(/\s+/g, ' ').trim();
      const terms = phrase.split(' ').map(term => ({term, key:canonical(term), whole:forms.has(term)}));
      const counts = new Map(categories.map(name => [name, 0]));
      const results = [];
      let total = 0;
      for (const item of groups[collection] || []) {
        if (collection === 'all' && !ids && item.row.previewOnly) continue;
        if ((ids && !ids.has(item.row.id)) || !allows(item.row, motion) ||
            (selected.length && !selected.every(tag => item.tags.has(tag)))) continue;
        // A personal name like "sheet two" is still usable. Explicit tag
        // buttons always narrow results, even for an exact name.
        const exactSheetName = sheets.length && (typed === item.title || item.nicknames.includes(typed));
        if (sheets.length && !exactSheetName && !sheets.every(tag => item.tags.has(tag))) continue;
        const score = relevance(item, exactSheetName ? typed : phrase, terms);
        if (score < 0) continue;
        total++;
        for (const name of item.sections) counts.set(name, counts.get(name) + 1);
        if (!section || item.sections.includes(section)) results.push({ item, score });
      }
      // Stable sorting keeps the original interleaved order for equal results.
      results.sort((a, b) => b.score - a.score || b.item.prefs.uses - a.item.prefs.uses);
      return { rows: results.map(hit => hit.item.row), counts, total };
    }

    // A second gallery tab can edit the same profile between two uses.
    function refreshPreferences() {
      const touched = prefs.refresh();
      if (!touched) return false;
      for (const id of touched) {
        const item = byId.get(id);
        if (!item) continue;
        const previous = item.prefs.aliases;
        item.prefs = prefs.read(id);
        const current = item.prefs.aliases;
        if (previous.length !== current.length || previous.some((name, i) => name !== current[i])) indexText(item);
      }
      return true;
    }

    function aliasChange(id, text, adding) {
      refreshPreferences();
      const item = byId.get(id);
      if (!item) return { ok: false, message: 'Reaction unavailable.' };
      const alias = text.trim().replace(/\s+/g, ' ');
      const key = normalize(alias);
      if (!key || alias.length > 60) return { ok: false, message: 'Use 1–60 searchable characters.' };
      const pos = item.nicknames.indexOf(key);
      const list = item.prefs.aliases;
      if (adding) {
        if (pos >= 0 || key === item.title) return { ok: false, message: 'This name already finds this reaction.' };
        if (list.length >= 12) return { ok: false, message: 'Remove an alias before adding another.' };
        list.push(alias);
      } else {
        if (pos < 0) return { ok: false, message: 'Alias unavailable.' };
        list.splice(pos, 1);
      }
      indexText(item);
      const persisted = prefs.write(id, item.prefs);
      return { ok: true, message: persisted ? (adding ? 'Alias added.' : 'Alias removed.') :
        'Storage unavailable. This change lasts until you reload.' };
    }

    function use(id) {
      refreshPreferences();
      const item = byId.get(id);
      if (!item) return;
      item.prefs.uses++;
      prefs.write(id, item.prefs);
    }

    function similar(id, { motion = 'all', limit = 6 } = {}) {
      const seed = byId.get(id);
      if (!seed || limit < 1) return [];
      const visual = new Map(seed.row.visual ?? globalThis.REACTION_VISUALS?.[id] ?? []);
      const weights = new Map();
      const credits = new Set((seed.row.credit || '').split(' · ').map(tagKey));
      for (const tag of seed.tags) {
        if (metadata.has(tag) || credits.has(tag) || !tag || frequency.get(tag) < 2) continue;
        // A distinctive shared expression counts more than a common subject.
        weights.set(tag, Math.log(1 + rows.length / frequency.get(tag)) * (tag === seed.title ? 2 : 1));
      }
      // Alternate strong poster-frame matches with similar expressions. Weak
      // resemblances only help reactions that have something else in common.
      const look = [], mood = [];
      for (const item of groups.all) {
        if (item === seed || !allows(item.row, motion)) continue;
        const resemblance = visual.get(item.row.id) || 0;
        let affinity = seed.mood === item.mood ? 1 : 0;
        if (item.title === seed.title) affinity += 15;
        for (const [tag, weight] of weights) if (item.tags.has(tag)) affinity += weight;
        if (resemblance >= 0.65 || (resemblance >= 0.5 && affinity >= 5)) {
          look.push({ row: item.row, score: resemblance + Math.min(affinity, 30) / 250 });
        }
        if (affinity) mood.push({ row: item.row, score: affinity / Math.sqrt(item.tags.size + 8) });
      }
      const best = (a, b) => b.score - a.score;
      look.sort(best);
      mood.sort(best);
      const result = new Set();
      for (let i = 0; result.size < limit && (i < look.length || i < mood.length); i++) {
        if (look[i]) result.add(look[i].row);
        if (mood[i] && result.size < limit) result.add(mood[i].row);
      }
      return [...result];
    }

    return {
      categories, collections, collectionNames: names, find, similar, use, refreshPreferences,
      aliases: id => [...(byId.get(id)?.prefs.aliases ?? [])],
      addAlias: (id, text) => aliasChange(id, text, true),
      removeAlias: (id, text) => aliasChange(id, text, false),
    };
  }
  return { createSearch, collectionNames };
})();

;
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

;
// Only the small public index ships with the default page. Catalog scripts also
// work in a checkout opened via file://, where browsers can block JSON fetches.
const PublicPacks = (() => {
  'use strict';
  const key = 'hamster-reactions.public-packs.v1';
  const offline = Boolean(window.OFFLINE_PACKS);
  const info = new Map((window.OFFLINE_PACKS || window.REACTION_PACKS || []).map(pack => [pack.id, pack]));
  const $ = id => document.getElementById(id);
  const current = () => location.hash.slice(1).split('?')[0].toLowerCase();
  const packRows = window.REACTION_PACK_ROWS = Object.create(null);

  function selected() {
    try {
      const ids = JSON.parse(localStorage.getItem(key));
      if (Array.isArray(ids)) return new Set(ids.filter(id => info.has(id)));
    } catch { /* Preview works without persistent storage. */ }
    return new Set();
  }

  function load(pack) {
    return new Promise(resolve => {
      const script = document.createElement('script');
      script.src = 'packs/' + pack.id + '/catalog.js' + (pack.version ? '?v=' + pack.version : '');
      script.onerror = () => resolve(null);
      script.onload = () => {
        const rows = packRows[pack.id];
        resolve(Array.isArray(rows) && rows.length + pack.shared.length === pack.count ? rows : null);
      };
      document.head.append(script);
    });
  }

  // Read only the serialized array, never render or execute the selected HTML.
  // Verify the exact text (including image bytes) before parsing or storing it.
  async function importFile(file) {
    if (file.size > 128 * 1024 * 1024) throw Error('Choose a single public pack under 128 MB.');
    if (!globalThis.crypto?.subtle) throw Error('This browser cannot verify a public pack.');
    const html = await file.text();
    const marker = '<script>window.REACTIONS = ';
    const start = html.indexOf(marker);
    const end = html.indexOf(';<\/script>', start);
    if (start < 0 || end < 0) throw Error('Choose a standalone reaction pack HTML file.');
    const raw = html.slice(start + marker.length, end).replaceAll('\r\n', '\n');
    const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(raw));
    const hash = Array.from(new Uint8Array(bytes), b => b.toString(16).padStart(2,'0')).join('');
    const pack = [...info.values()].find(item => item.sha256 === hash);
    if (!pack) throw Error('Choose a matching pack from the same gallery release. It may already be built in.');
    const shared = new Set(pack.shared);
    const rows = JSON.parse(raw).filter(row => !shared.has(row.id));
    await BrowserPacks.offline.save(hash, rows);
    return pack.id;
  }

  async function open(core) {
    const enabled = offline ? new Set() : selected();
    if (offline && info.size) {
      $('pack-intro').textContent = 'Choose a downloaded gallery HTML file to add its reactions in this browser. Shared drawings count once. Keep the file for other devices.';
      $('offline-picker').hidden = false;
      const input = $('offline-file');
      input.onchange = async () => {
        if (!input.files.length) return;
        input.disabled = true;
        $('pack-status').textContent = 'Checking pack…';
        try {
          const slug = await importFile(input.files[0]);
          history.replaceState(null, '', '#' + slug);
          location.reload();
        } catch (error) {
          $('pack-status').textContent = error.message;
          input.value = '';
          input.disabled = false;
        }
      };
      try {
        await Promise.all([...info.values()].map(async pack => {
          const rows = await BrowserPacks.offline.read(pack.sha256);
          if (rows) {
            packRows[pack.id] = rows;
            enabled.add(pack.id);
          }
        }));
      } catch (error) { $('pack-status').textContent = error.message; }
    }
    const previewId = () => !offline && info.has(current()) && !enabled.has(current()) ? current() : '';
    const preview = previewId();
    const requested = [...info.values()].filter(p => enabled.has(p.id) || preview === p.id);
    const data = offline ? requested.map(pack => packRows[pack.id]) : await Promise.all(requested.map(load));
    const catalog = new Map(core.map(row => [row.id, row]));
    const failures = [];
    requested.forEach((pack, index) => {
      const rows = data[index];
      if (!rows || pack.shared.some(id => !catalog.has(id))) {
        failures.push(pack.name);
        return;
      }
      for (const row of rows) {
        const {file, width, height} = row;
        // Downloaded packs already carry the normalized poster, including its data URL.
        const original = row.original || {file, width, height};
        const single = original.file === file;
        catalog.set(row.id, {...row, collection:pack.id, collectionName:pack.name, publicPack:true,
          scene:single, preserve:single, original, previewOnly:pack.id === preview});
      }
      for (const id of pack.shared) {
        const row = catalog.get(id);
        catalog.set(id, {...row, alsoIn:[...(row.alsoIn || []), pack.id]});
      }
    });

    async function toggle(pack, status) {
      const adding = !enabled.has(pack.id);
      try {
        if (offline) await BrowserPacks.offline.remove(pack.sha256);
        else {
          // Preserve any changes other tabs made since this gallery opened.
          const ids = selected();
          if (adding) ids.add(pack.id);
          else ids.delete(pack.id);
          localStorage.setItem(key, JSON.stringify([...ids]));
        }
      } catch (error) {
        status.textContent = offline ? error.message : 'This browser could not save your selection. You can still preview packs.';
        return;
      }
      // Leave stars and nicknames intact when a pack is removed.
      if (adding && current() !== pack.id) history.replaceState(null, '', '#' + pack.id);
      if (!adding && current() === pack.id) history.replaceState(null, '', '#all');
      location.reload();
    }

    function showCards() {
      if (!info.size || $('pack-cards').childElementCount) return;
      for (const pack of info.values()) {
        const added = enabled.has(pack.id);
        if (offline && !added) continue;
        const card = document.createElement('div');
        card.className = 'public-card';
        const link = document.createElement('a');
        link.href = '#' + pack.id;
        link.onclick = () => $('library').close();
        const image = new Image();
        image.alt = '';
        image.src = offline ? packRows[pack.id][0].data : pack.cover;
        const title = document.createElement('strong');
        title.textContent = pack.name;
        const count = document.createElement('span');
        count.textContent = pack.count + ' reactions' +
          (pack.shared.length ? ' · ' + pack.shared.length + ' shared' : '');
        if (pack.shared.length) count.title = 'Shared drawings keep one favorite and count once in All together.';
        link.append(image, title, count);
        const action = document.createElement('button');
        action.type = 'button';
        action.textContent = added ? 'Remove' : '+ Add';
        action.dataset.added = added;
        action.setAttribute('aria-label', (added ? 'Remove ' : 'Add ') + pack.name);
        action.onclick = () => toggle(pack, $('pack-status'));
        const description = document.createElement('span');
        description.textContent = pack.description;
        const links = document.createElement('div');
        const browse = document.createElement('a');
        browse.href = link.href;
        browse.textContent = added ? 'Open' : 'Preview';
        browse.setAttribute('aria-label', browse.textContent + ' ' + pack.name);
        browse.onclick = link.onclick;
        links.append(browse);
        if (!offline && location.protocol !== 'file:') {
          const download = document.createElement('a');
          download.href = 'packs/' + pack.id + '/offline.html';
          download.download = pack.name.replaceAll(' ', '-') + '.html';
          download.textContent = 'Offline gallery ↓';
          download.setAttribute('aria-label', 'Download ' + pack.name + ' offline gallery');
          links.append(download);
        }
        card.append(link, action, description, links);
        $('pack-cards').append(card);
      }
    }

    function banner(view) {
      const box = $('pack-banner'), status = box.querySelector('span'), add = box.querySelector('button');
      const pack = preview === view && info.get(view);
      box.hidden = !pack && !failures.length;
      add.hidden = !pack;
      if (pack) {
        status.textContent = 'Previewing ' + pack.name + ' · ' + pack.count + ' reactions';
        add.onclick = () => toggle(pack, status);
      } else if (failures.length) {
        status.textContent = 'Could not load ' + failures.join(', ') + '. Reload to try again.';
      }
    }

    return {catalog:[...catalog.values()], info, showCards, banner, needsReload:() => previewId() !== preview};
  }

  return {open};
})();

;
// Device-local library controls shared by Pages, the local server and the
// single-file download. No account or network request is needed to add images.
const ReactionLibrary = (() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const recentKey = 'hamster-reactions.recent.v1';
  const favoriteKey = 'hamster-reactions.favorites.v1';
  const preferenceKey = 'hamster-reactions.preferences.v1';

  function storedIds(key, fallback = []) {
    try {
      const values = JSON.parse(localStorage.getItem(key) || '[]');
      if (Array.isArray(values)) return values.filter(value => typeof value === 'string');
    } catch { /* Continue with session data. */ }
    return fallback;
  }

  function forgetRows(ids) {
    // Filter the latest data in storage, preserving other packs and tabs.
    for (const key of [recentKey, favoriteKey]) {
      const values = storedIds(key);
      if (values.some(id => ids.has(id))) {
        localStorage.setItem(key, JSON.stringify(values.filter(id => !ids.has(id))));
      }
    }
    const prefs = JSON.parse(localStorage.getItem(preferenceKey) || '{}');
    for (const id of ids) delete prefs[id];
    localStorage.setItem(preferenceKey, JSON.stringify(prefs));
  }

  function downloadPreferences(favorites, recent, search, catalog) {
    const ids = new Set(catalog.filter(row => (row.publicPack && !row.previewOnly) ||
        ['goobers', 'hamsters'].includes(row.collection || 'hamsters'))
      .map(row => row.id));
    const aliases = {};
    for (const id of ids) {
      const names = search.aliases(id);
      if (names.length) aliases[id] = names;
    }
    const snapshot = {
      schemaVersion: 1, favorites: [...favorites].filter(id => ids.has(id)),
      aliases, recent: recent.filter(id => ids.has(id)),
    };
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([JSON.stringify(snapshot)], {type:'application/json'}));
    link.download = 'reaction-preferences.json';
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 30000);
  }

  function setupLibrary(dialog, packs) {
    const list = $('library-jumps');
    const icons = {
      'tab-public':'<use href="#i-all"/>',
      'tab-personal':'<use href="#i-scene"/>',
      'tab-iphone':'<rect x="6" y="2" width="12" height="20" rx="3"/><path d="M10 19h4"/>',
    };
    list.hidden = false;
    list.setAttribute('role', 'tablist');
    list.setAttribute('aria-label', 'Library sections');
    $('iphone-packs').insertAdjacentHTML('afterbegin', `
      <svg class="phone-art" viewBox="0 0 138 104" aria-hidden="true">
        <ellipse fill="var(--blush)" stroke="none" cx="68" cy="55" rx="61" ry="42"/>
        <g stroke-width="2.5">
          <rect x="43" y="4" width="52" height="96" rx="12" fill="white"/>
          <path d="M60 11h18M65 93h8"/>
          <g transform="rotate(-13 39 56)">
            <rect x="20" y="37" width="38" height="38" rx="9" fill="#ffe5a2"/>
            <use href="#i-happy" x="26" y="43" width="26" height="26"/>
          </g>
          <g transform="rotate(12 98 41)">
            <rect x="79" y="22" width="38" height="38" rx="9" fill="var(--blush)"/>
            <use href="#i-love" x="85" y="28" width="26" height="26"/>
          </g>
          <path d="M18 15v10m-5-5h10m97 49v12m-6-6h12"/>
        </g>
      </svg>`);
    $('tab-public').hidden = !packs.info.size;
    const tabs = [...list.children].filter(tab => !tab.hidden);
    const panel = tab => $(tab.getAttribute('aria-controls'));
    function activate(selected) {
      for (const tab of tabs) {
        const active = tab === selected;
        tab.setAttribute('aria-selected', String(active));
        tab.tabIndex = active ? 0 : -1;
        panel(tab).hidden = !active;
      }
      if (dialog.open) selected.focus({preventScroll:true});
    }
    for (const tab of tabs) {
      tab.setAttribute('role', 'tab');
      tab.insertAdjacentHTML('afterbegin', '<svg viewBox="0 0 24 24" aria-hidden="true">' + icons[tab.id] + '</svg>');
      panel(tab).setAttribute('role', 'tabpanel');
      panel(tab).setAttribute('aria-labelledby', tab.id);
      panel(tab).tabIndex = 0;
      tab.onclick = () => activate(tab);
    }
    list.addEventListener('keydown', event => {
      if (event.isComposing || event.altKey || event.ctrlKey || event.metaKey) return;
      const i = tabs.indexOf(event.target);
      if (i < 0) return;
      const next = {Home:0, End:tabs.length - 1, ArrowRight:i + 1, ArrowLeft:i - 1}[event.key];
      if (next === undefined) return;
      event.preventDefault();
      activate(tabs[(next + tabs.length) % tabs.length]);
    });
    $('library-button').onclick = () => {
      packs.showCards();
      activate(tabs[0]);
      dialog.showModal();
      panel(tabs[0]).scrollTop = 0;
      tabs[0].focus({preventScroll:true});
    };
    $('library-close').onclick = () => dialog.close();
  }

  async function open(selectCollection) {
    const dialog = $('library'), status = $('library-status'), form = $('library-form');
    let rows = [], recent = storedIds(recentKey).slice(0, 36);
    try { rows = await BrowserPacks.list(); }
    catch (error) {
      status.textContent = error.message;
      form.hidden = true;
    }
    const packs = await PublicPacks.open(window.REACTIONS || []);
    setupLibrary(dialog, packs);
    const collections = new Map(rows.map(row => [row.collection, row.collectionName]));
    // Another tab can still have live blob URLs and controls for a deleted pack.
    const updates = typeof BroadcastChannel === 'function' && collections.size
      ? new BroadcastChannel('hamster-reactions.removed.v1') : null;
    if (updates) updates.onmessage = event => {
      if (collections.has(event.data)) location.reload();
    };
    $('my-packs').hidden = !collections.size;
    for (const [slug, name] of collections) {
      const row = document.createElement('div');
      row.className = 'pack-row';
      const link = document.createElement('a');
      link.href = '#' + slug;
      link.textContent = name;
      link.onclick = event => {
        dialog.close();
        selectCollection(event, link);
      };
      const remove = document.createElement('button');
      remove.textContent = 'Remove';
      remove.setAttribute('aria-label', 'Remove ' + name);
      remove.onclick = async () => {
        if (!confirm('Remove “' + name + '” and its favorites, nicknames and history from this browser? Your original files will stay where they are.')) return;
        try {
          await BrowserPacks.remove(slug);
          const removed = new Set(rows.filter(row => row.collection === slug).map(row => row.id));
          try { forgetRows(removed); }
          catch { alert('The images were removed, but some preferences could not be cleared.'); }
          updates?.postMessage(slug);
          if (location.hash.split('?')[0] === link.hash) history.replaceState(null, '', '#all');
          location.reload();
        } catch (error) { status.textContent = error.message; }
      };
      row.append(link, remove);
      $('pack-list').append(row);
    }
    form.onsubmit = async event => {
      event.preventDefault();
      const files = Array.from($('pack-files').files);
      status.textContent = 'Checking images…';
      for (const control of form.elements) control.disabled = true;
      try {
        const slug = await BrowserPacks.add($('pack-name').value, files, (done, total) => {
          status.textContent = 'Adding ' + done + ' of ' + total + '…';
        });
        history.replaceState(null, '', '#' + slug);
        location.reload();
      } catch (error) {
        for (const control of form.elements) control.disabled = false;
        status.textContent = error.message;
      }
    };
    const favorites = new Set();
    const catalog = packs.catalog.concat(rows);
    const available = new Set(catalog.map(row => row.id));
    let sessionOnly = false;
    function loadFavorites(ids) {
      favorites.clear();
      for (const id of ids) if (available.has(id)) favorites.add(id);
    }
    loadFavorites(storedIds(favoriteKey));
    return {
      catalog, favorites, preferenceKey, packs,
      toggleFavorite(id) {
        const all = new Set(sessionOnly ? favorites : storedIds(favoriteKey, favorites));
        if (favorites.has(id)) all.delete(id);
        else all.add(id);
        loadFavorites(all);
        try { localStorage.setItem(favoriteKey, JSON.stringify([...all])); }
        catch { sessionOnly = true; }
        return !sessionOnly;
      },
      connect(search, changed) {
        window.addEventListener('storage', event => {
          if (!event.key || event.key === favoriteKey) loadFavorites(storedIds(favoriteKey));
          if (!event.key || event.key === preferenceKey) search.refreshPreferences();
          if (!event.key || [favoriteKey, preferenceKey].includes(event.key)) changed();
        });
        $('phone-save').onclick = () => {
          search.refreshPreferences();
          downloadPreferences(favorites, storedIds(recentKey, recent), search, catalog);
        };
      },
      remember(id) {
        recent = [id, ...storedIds(recentKey, recent).filter(key => key !== id)].slice(0, 36);
        try { localStorage.setItem(recentKey, JSON.stringify(recent)); } catch { /* Session only. */ }
      },
    };
  }
  return {open};
})();

;
// Shared by the standalone gallery and the signed-in picker. Let each host
// resolve its own assets, including authenticated files and offline packs.
const ReactionAnimations = (() => {
  'use strict';

  function observe(grid, {load, poster}) {
    const watched = new Map();

    function stop(img, state) {
      if (!state.controller) return;
      state.controller.abort();
      state.controller = null;
      img.onerror = null;
      img.removeAttribute('src');
      img.removeAttribute('title');
    }

    async function update(img, inView) {
      const state = watched.get(img);
      if (!state) return;
      state.inView = inView;
      if (!inView || document.hidden || !grid.contains(img)) return stop(img, state);
      if (state.controller) return;

      state.controller = new AbortController();
      const {signal} = state.controller;
      const unavailable = () => {
        if (signal.aborted) return;
        img.onerror = null;
        img.title = 'Animation unavailable. Showing the still preview.';
        img.src = poster(state.row);
      };
      try {
        const {url} = await load(state.row, signal);
        if (signal.aborted) return;
        img.onerror = unavailable;
        img.src = url;
      } catch {
        unavailable();
      }
    }

    const observer = window.IntersectionObserver && new IntersectionObserver(changes => {
      for (const change of changes) update(change.target, change.isIntersecting);
    });
    // Older web views must not fetch the whole collection at once either.
    let scheduled = false;
    function checkViewport() {
      if (scheduled) return;
      scheduled = true;
      requestAnimationFrame(() => {
        scheduled = false;
        for (const img of watched.keys()) {
          const box = img.getBoundingClientRect();
          update(img, box.bottom > 0 && box.top < innerHeight && box.right > 0 && box.left < innerWidth);
        }
      });
    }
    if (!observer) {
      window.addEventListener('scroll', checkViewport, {capture:true, passive:true});
      window.addEventListener('resize', checkViewport);
    }
    function visibilityChanged() {
      for (const [img, state] of watched) update(img, state.inView);
    }
    document.addEventListener('visibilitychange', visibilityChanged);

    let closed = false;
    function watch(img, row) {
      if (closed || !row.animation || watched.has(img)) return;
      watched.set(img, {row, inView:false, controller:null});
      if (observer) observer.observe(img);
      else checkViewport();
    }

    // Switching versions can change the bytes for an already visible animation.
    function refresh(img) {
      const state = watched.get(img);
      if (!state) return;
      stop(img, state);
      update(img, state.inView);
    }

    // After replacing the grid, release only the removed tiles. Matching
    // tiles may already have a download in flight as a search is typed.
    function reset() {
      for (const [img, state] of watched) {
        if (grid.contains(img)) continue;
        observer?.unobserve(img);
        stop(img, state);
        watched.delete(img);
      }
      if (!observer) checkViewport();
    }

    function destroy() {
      closed = true;
      observer?.disconnect();
      document.removeEventListener('visibilitychange', visibilityChanged);
      window.removeEventListener('scroll', checkViewport, true);
      window.removeEventListener('resize', checkViewport);
      for (const [img, state] of watched) stop(img, state);
      watched.clear();
    }
    return {watch, refresh, reset, destroy};
  }

  return {observe};
})();

;
// Keep the original encoded file from first display through drag, share and copy.
// The notebook passes its session signal so a sign-out also invalidates blob URLs.
const ReactionFiles = (() => {
  'use strict';

  function cache(read, lifetime) {
    const entries = new Map();
    let bytes = 0;

    function discard(row, entry) {
      if (entries.get(row) !== entry) return;
      entries.delete(row);
      entry.controller.abort();
      if (entry.value) {
        bytes -= entry.value.file.size;
        URL.revokeObjectURL(entry.value.url);
      }
    }
    function trim() {
      for (const [row, entry] of entries) {
        if (entries.size <= 48 && bytes <= 24 * 1024 * 1024) break;
        if (!entry.users) discard(row, entry);
      }
    }
    lifetime?.addEventListener('abort', () => {
      for (const [row, entry] of entries) discard(row, entry);
    });

    function get(row, signal) {
      if (lifetime?.aborted || signal.aborted) return Promise.reject(new DOMException('Closed', 'AbortError'));
      let entry = entries.get(row);
      if (entry) {
        entries.delete(row);
      } else {
        const controller = new AbortController();
        entry = {controller, users:0};
        entry.promise = read(row, controller.signal).then(file => {
          if (controller.signal.aborted) throw new DOMException('Closed', 'AbortError');
          entry.value = {file, url:URL.createObjectURL(file)};
          bytes += file.size;
          trim();
          return entry.value;
        }).catch(error => {
          discard(row, entry);
          throw error;
        });
      }
      entries.set(row, entry);
      entry.users++;
      signal.addEventListener('abort', () => {
        if (--entry.users) return;
        if (entry.value) trim();
        else discard(row, entry);
      }, {once:true});
      return entry.promise;
    }
    return {get, peek: row => entries.get(row)?.value};
  }

  const type = row => row.animation.file.endsWith('.gif') ? 'image/gif' : 'image/webp';
  const format = row => type(row) === 'image/gif' ? 'GIF' : 'WebP';
  function canShare(file) {
    try { return !!navigator.share && !!navigator.canShare?.({files:[file]}); }
    catch { return false; }
  }
  function guidance(row, native = false) {
    if (matchMedia('(pointer: coarse)').matches) {
      return 'Share the file to Messages or touch and hold to try Copy. Check that it moves before sending.';
    }
    const rich = !native && navigator.clipboard?.write && window.ClipboardItem?.supports?.(type(row)) === false &&
      ClipboardItem.supports('text/html');
    return (rich ? 'This browser copies as rich text. ' : '') +
      'For Discord, drag the animation or attach the downloaded file.';
  }

  // A rich-text paste target can accept an inline GIF without learning the
  // protected source URL. Neither HTML nor a web custom format is a file paste.
  function richImage(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(reader.error);
      reader.onload = () => resolve(new Blob(['<img src="' + reader.result + '">'], {type:'text/html'}));
      reader.readAsDataURL(file);
    });
  }
  async function copy(row, originals) {
    if (!navigator.clipboard?.write || !window.ClipboardItem) throw Error('Clipboard unavailable');
    const mime = type(row);
    const rich = ClipboardItem.supports?.(mime) === false;
    if (rich && !ClipboardItem.supports('text/html')) throw Error('Clipboard format unavailable');
    const controller = new AbortController();
    try {
      // Start the write in the tap handler. Waiting on fetch first loses Safari's gesture.
      const file = originals.get(row, controller.signal).then(item => item.file);
      const data = rich ? {'text/html':file.then(richImage)} : {[mime]:file};
      if (rich && ClipboardItem.supports('web ' + mime)) data['web ' + mime] = file;
      // A denied write can reject before the browser consumes the data promises.
      for (const pending of Object.values(data)) pending.catch(() => {});
      await navigator.clipboard.write([new ClipboardItem(data)]);
      return rich ? format(row) + ' copied as rich text. For Discord, drag the file.' :
        'Copied ' + format(row);
    } finally {
      controller.abort();
    }
  }

  function drag(event, original, inline) {
    // Never drag a fallback poster or expose a protected URL. Keep the native
    // image drag intact, including any file the browser has already attached.
    const transfer = event.dataTransfer;
    if (!transfer || !original || event.target.src !== original.url || !event.target.naturalWidth) {
      event.preventDefault();
      return false;
    }
    const {url, file} = original;
    for (const type of ['text/uri-list', 'text/plain', 'text/html']) transfer.clearData(type);
    if (inline) transfer.setData('text/html', '<img src="' + inline + '">');
    if (!transfer.files.length) {
      try { transfer.items.add(file); } catch { /* Native image drag remains available. */ }
    }
    transfer.setData('DownloadURL', file.type + ':' + file.name + ':' + url);
    return true;
  }

  // Some browser-to-browser drags drop only HTML. Prepare that representation
  // on mouse down using the cached bytes, never a URL from the source catalog.
  function draggable(image, row, originals, used) {
    let reader;
    image.onpointerdown = event => {
      const original = originals.peek(row);
      if (!original || event.button || event.pointerType !== 'mouse') return;
      reader = new FileReader();
      reader.readAsDataURL(original.file);
    };
    image.onpointerup = image.onpointercancel = () => { reader = null; };
    image.ondragstart = event => {
      drag(event, originals.peek(row), reader?.result);
      reader = null;
    };
    image.ondragend = event => {
      if (event.dataTransfer && event.dataTransfer.dropEffect !== 'none') used(row.id);
    };
  }

  function clearDrag(image) {
    image.onpointerdown = image.onpointerup = image.onpointercancel = null;
    image.ondragstart = image.ondragend = null;
  }

  return {cache, type, format, canShare, guidance, copy, draggable, clearDrag};
})();

;
// A single transparent overlay for clipboard celebrations, including copies
// from a modal. A manual popover stays above the native dialog without taking
// focus or intercepting the next click, drag or swipe.
const ReactionCelebration = (() => {
  'use strict';
  const colors = ['#f32f78', '#ff85a9', '#ffb315', '#ff6944', '#10bba4', '#8c63e4', '#3899f3'];
  const gold = ['#ffac10', '#ffd534', '#ee8111', '#fff097', '#de8405', '#ffbd17'];
  const ink = '#43203e';
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const between = (a, b) => a + Math.random() * (b - a);
  const clamp = x => Math.min(1, Math.max(0, x));
  const twinkle = new Path2D('M0 -1 Q.15 -.15 1 0 Q.15 .15 0 1 Q-.15 .15 -1 0 Q-.15 -.15 0 -1');
  const heart = new Path2D('M0 -.45 C.55 -1.5 1.83 -.25 0 1 C-1.83 -.25 -.55 -1.5 0 -.45');

  function cannon(ctx, t, angle, right, jackpot) {
    if (t < -.09 || t > .58) return;
    const enter = clamp(1 + t / .09);
    const exit = clamp((.58 - t) / .23);
    const kick = t > 0 ? Math.sin(29 * t) * Math.exp(-10 * t) : 0;
    ctx.save();
    ctx.rotate(angle);
    ctx.translate(-90 * (1 - enter * exit) ** 2 - 16 * kick, 0);
    ctx.globalAlpha = enter * exit;
    ctx.strokeStyle = ink;
    ctx.lineWidth = 2.4;
    ctx.lineJoin = 'round';
    // Tapered candy-striped barrel with a brass lip.
    ctx.fillStyle = jackpot ? '#f29a12' : right ? '#9974f8' : '#fc4e91';
    ctx.beginPath();
    ctx.moveTo(-4, -13);
    ctx.lineTo(66, -23);
    ctx.lineTo(66, 23);
    ctx.lineTo(-4, 13);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = jackpot ? '#fff5ae' : right ? '#8df6df' : '#ffe192';
    for (const x of [4, 30]) {
      const h = 12 + x / 7;
      ctx.beginPath();
      ctx.moveTo(x, -h);
      ctx.lineTo(x + 12, -h - 1.5);
      ctx.lineTo(x + 25, h + 3.5);
      ctx.lineTo(x + 13, h + 2);
      ctx.fill();
    }
    ctx.strokeStyle = '#ffffffab';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(6, -8);
    ctx.lineTo(55, -15);
    ctx.stroke();
    ctx.strokeStyle = ink;
    ctx.lineWidth = 2.4;
    for (const [x, h] of [[-1, 15], [61, 25]]) {
      ctx.fillStyle = '#ffbe36';
      ctx.beginPath();
      ctx.roundRect(x - 5, -h, 11, h * 2, 4);
      ctx.fill();
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.ellipse(67, 0, 9, 25, 0, 0, Math.PI * 2);
    ctx.fillStyle = '#ffe897';
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.ellipse(68, 0, 5, 19, 0, 0, Math.PI * 2);
    ctx.fillStyle = ink;
    ctx.fill();
    ctx.restore();
  }

  function pieces(count, palette) {
    return Array.from({length:count}, (_, i) => ({
      color: palette[i % palette.length], kind: i % 13,
      delay: between(0, .13), peak: between(.25, .57), range: between(.02, .95),
      size: between(4, 8), phase: between(0, 6.28), spin: between(-12, 12),
    }));
  }

  function scatter(ctx, bits, age, width, height, scale) {
    for (const bit of bits) {
      const t = age - bit.delay;
      if (t <= 0) continue;
      // Horizontal drag narrows the initial fan. Paper flutters down more
      // slowly after the apex as the strips unfold and catch the air.
      const dt = t - bit.peak;
      const y = height * ((dt < 0 ? 2.5 : .95) * dt * dt - 2.5 * bit.peak ** 2);
      if (y > 120 * scale) continue;
      const phase = bit.phase + t * bit.spin;
      const x = width * bit.range * (1 - Math.exp(-2.25 * t)) + 18 * t * Math.sin(phase);
      const r = scale * bit.size;
      ctx.save();
      ctx.translate(x, y);
      ctx.globalAlpha = clamp((1.42 - t) / .35);
      ctx.fillStyle = bit.color;
      if (bit.kind === 0) {
        // A curling ribbon trails the launch, turning down as it loses lift.
        ctx.rotate(Math.atan2(dt * height * 2, width * bit.range * Math.exp(-2.25 * t)));
        ctx.scale(r * clamp(t * 8), r);
        ctx.strokeStyle = bit.color;
        ctx.lineWidth = .64;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        for (let i = 1; i <= 6; i++) {
          const curl = (i % 2 ? -1 : 1) * (2 + .6 * Math.sin(phase + i));
          ctx.quadraticCurveTo(1 - i * 2, curl, -i * 2, 0);
        }
        ctx.stroke();
      } else if (bit.kind < 4) {
        ctx.rotate(phase * .3);
        ctx.scale(r * 1.45, r * 1.45);
        ctx.fill(bit.kind === 1 ? heart : twinkle);
      } else {
        ctx.rotate(phase);
        ctx.scale(r, r * Math.cos(phase * 1.6));
        ctx.fillRect(-.6, -1, 1.2, 2);
        ctx.fillStyle = '#ffffff59';
        ctx.fillRect(-.6, -1, 1.2, .75);
      }
      ctx.restore();
    }
  }

  // Draw the two little stickers once per jackpot, at double resolution.
  function hamster(crowned) {
    const sticker = document.createElement('canvas');
    sticker.width = sticker.height = 160;
    const pen = sticker.getContext('2d');
    pen.translate(80, 80);
    pen.scale(2.5, 2.5);
    pen.strokeStyle = '#462535';
    pen.lineJoin = pen.lineCap = 'round';
    pen.lineWidth = 2;
    function oval(x, y, w, h, color, outline = false) {
      pen.beginPath();
      pen.ellipse(x, y, w, h, 0, 0, Math.PI * 2);
      pen.fillStyle = color;
      pen.fill();
      if (outline) pen.stroke();
    }
    const pink = '#ff96aa';
    for (const side of [-1, 1]) {
      oval(side * 14, -13, 6, 6, '#fff', true);
      oval(side * 14, -13, 3.8, 3.8, pink);
      oval(side * 10, 17, 4, 3, pink, true);
    }
    const body = new Path2D('M-18 -5 Q-16 -17 0 -17 Q16 -17 18 -5 C29 12 15 18 0 18 C-15 18 -29 12 -18 -5Z');
    pen.fillStyle = '#fff';
    pen.fill(body);
    pen.stroke(body);
    for (const side of [-1, 1]) {
      oval(side * 13, 2, 4, 2.5, pink);
      oval(side * 7, 11, 3, 3.6, '#fff1e9', true);
      if (crowned) {
        oval(side * 9, -3, 2.5, 3.2, pen.strokeStyle);
        oval(side * 9 - .6, -4, .95, .95, '#fff');
      } else {
        pen.beginPath();
        pen.arc(side * 9, -2, 2.8, Math.PI, Math.PI * 2);
        pen.stroke();
      }
    }
    oval(0, -.8, 1.8, 1.1, pen.strokeStyle);
    pen.stroke(new Path2D('M-4 2 Q-2 5 0 1 Q2 5 4 2'));
    if (crowned) {
      const crown = new Path2D('M-8 -14 L-12 -24 -5 -20 0 -29 5 -20 12 -24 8 -14Z');
      pen.fillStyle = '#ffcf26';
      pen.fill(crown);
      pen.stroke(crown);
      oval(0, -18, 2.2, 2.2, '#ee4673');
    }
    return sticker;
  }

  function firework(ctx, age, x, y, radius) {
    if (age <= 0 || age >= 1) return;
    const reach = 1 - (1 - age) ** 3;
    ctx.save();
    ctx.translate(x, y + radius * age ** 2 * .4);
    ctx.globalAlpha = clamp((1 - age) * 2.5);
    ctx.lineCap = 'round';
    for (let i = 0; i < 24; i++) {
      const length = radius * reach * (i % 2 ? .68 : 1);
      ctx.rotate(Math.PI / 12);
      ctx.lineWidth = radius * .032;
      ctx.strokeStyle = i % 2 ? '#f8797f' : '#ee9224';
      ctx.beginPath();
      ctx.moveTo(length * (.38 + .57 * age), 0);
      ctx.lineTo(length * .95, 0);
      ctx.stroke();
      ctx.save();
      ctx.translate(length, 0);
      const r = radius * (i % 3 ? .035 : .086);
      ctx.scale(r, r);
      ctx.fillStyle = '#ffcd24';
      ctx.fill(twinkle);
      ctx.restore();
    }
    ctx.restore();
  }

  function prize(width) {
    const columns = Math.min(16, Math.max(4, Math.round(width / 85)));
    const stickers = [hamster(false), hamster(true)];
    const drops = Array.from({length:columns * 2 - 1}, (_, i) => ({
      sticker:stickers[i % 2], x:(i + 1) * width / (2 * columns),
      delay:.13 + .53 * (i % 2) + between(0,.36), size:between(.82,1.12),
      phase:between(0, 2 * Math.PI),
    }));
    return {start:performance.now(), drops};
  }

  function shower(ctx, width, height, drops, age) {
    const radius = Math.min(width * .17, height * .16, 155);
    firework(ctx, age - .23, width * .2, height * .24, radius);
    firework(ctx, age - .36, width * .8, height * .2, radius);
    firework(ctx, age - .61, width * .5, height * .24, radius * 1.2);
    for (const drop of drops) {
      const p = (age - drop.delay) / 1.35;
      if (p <= 0 || p >= 1) continue;
      const size = Math.min(width * .15, 82) * drop.size;
      const wave = p * 7 + drop.phase;
      ctx.save();
      ctx.translate(drop.x + size * .24 * Math.sin(wave), (height + size) * p * (.55 + .45 * p) - size / 2);
      ctx.rotate(Math.cos(wave) * .52);
      ctx.drawImage(drop.sticker, -size / 2, -size / 2, size, size);
      ctx.restore();
    }
  }

  let layer;
  const bursts = [];
  function stop() {
    cancelAnimationFrame(layer.frame);
    document.removeEventListener('visibilitychange', stop);
    layer.canvas.remove();
    layer = null;
    bursts.length = 0;
  }

  function draw(now) {
    while (bursts.length && now - bursts[0].start > 1700) bursts.shift();
    if (layer.jackpot && now - layer.jackpot.start > 2400) layer.jackpot = null;
    if ((!bursts.length && !layer.jackpot) || reduced.matches) return stop();
    const {ctx, width, height} = layer;
    const scale = Math.min(1.25, Math.max(.68, Math.min(width, height) / 760));
    const angle = -Math.atan2(height, width * .68);
    ctx.clearRect(0, 0, width, height);
    for (let side = 0; side < 2; side++) {
      ctx.save();
      if (side) {
        ctx.translate(width, 0);
        ctx.scale(-1, 1);
      }
      ctx.translate(24 * scale, height - 24 * scale);
      for (const burst of bursts) {
        const t = (now - burst.start) / 1000 - .07 - side * .04;
        if (burst === bursts.at(-1)) {
          ctx.save();
          ctx.scale(scale, scale);
          cannon(ctx, t, angle, side, layer.jackpot);
          ctx.restore();
        }
        ctx.save();
        ctx.translate(67 * scale * Math.cos(angle), 67 * scale * Math.sin(angle));
        scatter(ctx, burst.sides[side], t, width - 100 * scale, height, scale);
        ctx.restore();
      }
      ctx.restore();
    }
    if (layer.jackpot) shower(ctx, width, height, layer.jackpot.drops, (now - layer.jackpot.start) / 1000);
    layer.frame = requestAnimationFrame(draw);
  }

  function fire() {
    if (reduced.matches || document.hidden) return;
    if (!layer) {
      const canvas = document.createElement('canvas');
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      canvas.id = 'copy-confetti';
      canvas.setAttribute('aria-hidden', 'true');
      Object.assign(canvas.style, {
        position: 'fixed', inset: '0', width: '100%', height: '100%',
        padding: '0', margin: '0', border: 'none', background: 'transparent',
        pointerEvents: 'none', zIndex: '100',
      });
      if (canvas.showPopover) {
        canvas.popover = 'manual';
        document.body.append(canvas);
        canvas.showPopover();
      } else (document.querySelector('dialog[open]') || document.body).append(canvas);
      const {width, height} = canvas.getBoundingClientRect();
      const ratio = Math.min(devicePixelRatio, 2, Math.sqrt(2400000 / (width * height)));
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(height * ratio);
      ctx.scale(ratio, ratio);
      layer = {canvas, ctx, width, height, frame:requestAnimationFrame(draw)};
      // One chance in 50. Rapid copies share a single celebration and never
      // restart the fireworks or extend a shower.
      if (Math.random() >= .98) layer.jackpot = prize(width);
      document.addEventListener('visibilitychange', stop);
    }
    const count = layer.width < 600 ? 39 : 65;
    const palette = layer.jackpot ? gold : colors;
    if (bursts.length === 2) bursts.shift();
    bursts.push({start:performance.now(), sides:[pieces(count, palette), pieces(count, palette)]});
  }
  return {fire};
})();

;
// Keep suggestions inside the current search scope. Use the ranked results
// (including personal aliases), never a parallel index or a remote service.
const ReactionSuggestions = (() => {
  'use strict';

  // Broad provenance labels crowd out useful completions like "sad" and "smile".
  const credits = new Set(['artist post', 'almarts27', 'community', 'supplied', 'sheet one',
    'sheet two', 'first sheet', 'second sheet', 'reference', 'collage', 'little guy',
    'reaction', 'goober', 'goofy goober', 'hamster', 'doodle']);

  function termsFor(items, value, limit) {
    const query = value.trim().toLowerCase();
    const tags = new Map(), moods = new Map();
    // A short sample from the top of the results keeps this bounded on each
    // keystroke. Every offered term belongs to at least one visible result.
    for (const {row} of items.slice(0, 96)) {
      const mood = row.category.toLowerCase();
      if (mood !== query) {
        const stat = moods.get(mood) || {label:row.category, count:0};
        stat.count++;
        moods.set(mood, stat);
      }
      if (!query) continue;
      for (const tag of row.tags) {
        const key = tag.toLowerCase();
        if (key.length > 32 || key === query || !key.startsWith(query) || credits.has(key)) continue;
        tags.set(key, (tags.get(key) || 0) + 1);
      }
    }
    // Finish the word first, then suggest moods matching these reactions.
    const byMood = [...moods.keys()].sort((a,b) => moods.get(b).count - moods.get(a).count);
    const byTag = [...tags.keys()].sort((a,b) => tags.get(b) - tags.get(a));
    const terms = new Map();
    for (const key of [...byMood.filter(mood => mood.startsWith(query)), ...byTag, ...byMood]) {
      const slug = key.replace(/\s+/g, '');
      if (!terms.has(slug)) terms.set(slug, {label:moods.get(key)?.label || key, mood:moods.has(key)});
      if (terms.size === limit) break;
    }
    return [...terms.values()];
  }

  function attach({query, getResults, imageUrl, chooseTerm, chooseReaction}) {
    const panel = document.createElement('div');
    panel.id = 'search-suggestions';
    const list = document.createElement('div');
    list.id = 'suggestion-list';
    list.setAttribute('role', 'listbox');
    list.setAttribute('aria-label', 'Search suggestions');
    const dismiss = document.createElement('button');
    dismiss.type = 'button';
    dismiss.tabIndex = -1;
    dismiss.setAttribute('aria-label', 'Hide suggestions');
    dismiss.title = 'Hide suggestions (Escape)';
    dismiss.innerHTML = '<span>Esc</span><svg aria-hidden="true"><use href="#i-next"/></svg>';
    dismiss.onclick = close;
    panel.append(list, dismiss);
    panel.hidden = true;
    query.parentElement.append(panel);
    query.setAttribute('role', 'combobox');
    query.setAttribute('aria-controls', list.id);
    query.setAttribute('aria-autocomplete', 'list');
    query.setAttribute('aria-expanded', 'false');

    let active = -1, choices = [], composing = false;
    function select(index) {
      if (active >= 0) choices[active].setAttribute('aria-selected', 'false');
      active = index;
      if (index < 0) return query.removeAttribute('aria-activedescendant');
      const option = choices[index];
      option.setAttribute('aria-selected', 'true');
      query.setAttribute('aria-activedescendant', option.id);
    }

    function close() {
      if (panel.hidden) return;
      select(-1);
      choices = [];
      panel.hidden = true;
      list.replaceChildren();
      query.setAttribute('aria-expanded', 'false');
    }

    function option(group, label, apply) {
      const el = document.createElement('div');
      el.id = panel.id + '-' + choices.length;
      el.setAttribute('role', 'option');
      el.setAttribute('aria-selected', 'false');
      el.setAttribute('aria-label', label);
      el.onclick = () => {
        close();
        apply();
      };
      choices.push(el);
      group.append(el);
      return el;
    }

    function show(explicit = false) {
      const items = getResults();
      // With just one or two results the grid itself already fits on a row.
      // Clicking the search field can still reopen suggestions in that case.
      if (document.activeElement !== query || composing || !items.length ||
          (!explicit && (!query.value.trim() || items.length < 3))) return close();
      const width = query.parentElement.clientWidth;
      const terms = termsFor(items, query.value, width < 330 ? 2 : width >= 450 ? 4 : 3);
      const words = document.createElement('div'), previews = document.createElement('div');
      words.className = 'suggest-terms';
      previews.className = 'suggest-previews';
      select(-1);
      choices = [];
      for (const {label, mood} of terms) {
        const el = option(words, 'Search for ' + label, () => chooseTerm(label));
        el.title = 'Search for ' + label;
        const key = label.toLowerCase();
        const icon = mood ? 'i-' + ({replies:'reply', costumes:'costume'}[key] || key) : '';
        if (icon && document.getElementById(icon)) {
          el.innerHTML = '<svg aria-hidden="true"><use/></svg>';
          el.querySelector('use').setAttribute('href', '#' + icon);
        } else el.classList.add('suggest-tag');
        const name = document.createElement('span');
        name.textContent = label;
        el.append(name);
      }
      for (const item of items.slice(0, Math.max(3, Math.min(5, Math.floor(width / 84))))) {
        const el = option(previews, 'Preview ' + item.row.title, () => chooseReaction(item));
        const img = new Image();
        img.src = imageUrl(item.row);
        img.alt = '';
        img.draggable = false;
        const name = document.createElement('span');
        name.textContent = item.row.title;
        el.title = 'Preview ' + item.row.title;
        el.append(img, name);
      }
      if (!terms.length) words.textContent = 'Preview a reaction';
      list.replaceChildren(words, previews);
      panel.hidden = false;
      query.setAttribute('aria-expanded', 'true');
    }

    // Keep DOM focus and the text caret in the combobox while picking a term.
    panel.addEventListener('pointerdown', event => event.preventDefault());
    query.addEventListener('click', () => show(true));
    query.addEventListener('input', () => show());
    query.addEventListener('compositionstart', () => { composing = true; close(); });
    query.addEventListener('compositionend', () => { composing = false; show(); });
    query.addEventListener('blur', close);
    document.addEventListener('pointerdown', event => {
      if (!panel.hidden && !query.parentElement.contains(event.target)) close();
    });
    query.addEventListener('keydown', event => {
      if (event.isComposing || composing || event.ctrlKey || event.altKey || event.metaKey || panel.hidden) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        close();
      } else if (event.key === 'Enter') {
        if (active < 0) return close(); // Gallery Enter still copies the top hit.
        event.preventDefault();
        choices[active].click();
      } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        const next = active + (event.key === 'ArrowDown' ? 1 : -1);
        if (next === choices.length) return close(); // Continue down to the grid.
        event.preventDefault();
        select(next < -1 ? choices.length - 1 : next);
      }
    }, true);
    // Gallery searches scroll to the top automatically. Close only when the
    // user scrolls down to browse the matches instead.
    window.addEventListener('scroll', () => { if (window.scrollY > 0) close(); }, {passive:true});
    return { close };
  }

  return { attach };
})();

;
// The same native dialog, controls and preview queue serve both layouts.
const ReactionSheet = (() => {
  'use strict';

  function quickActions({grid, itemFor, copy, inspect, toggleStar}) {
    const menu = document.createElement('dialog');
    menu.id = 'quick-actions';
    menu.setAttribute('aria-labelledby', 'quick-title');
    menu.innerHTML = `
      <div class="quick-head">
        <img alt="">
        <h2 id="quick-title"></h2>
        <button class="circle" aria-label="Close quick actions" autofocus><svg aria-hidden="true"><use href="#i-x"/></svg></button>
      </div>
      <button class="quick-copy"><svg aria-hidden="true"><use href="#i-copy"/></svg><span></span></button>
      <button class="quick-still"><svg aria-hidden="true"><use href="#i-scene"/></svg>Copy Still PNG</button>
      <button class="quick-star"><svg aria-hidden="true"><use href="#i-star"/></svg><span></span></button>
      <button class="quick-preview"><svg aria-hidden="true"><use href="#i-search"/></svg>Preview &amp; download<svg aria-hidden="true"><use href="#i-next"/></svg></button>`;
    document.body.append(menu);
    const $ = selector => menu.querySelector(selector);
    const thumb = $('img');
    let pending, held, tile;
    function cancel() {
      clearTimeout(pending?.timer);
      pending = null;
    }
    function open(node) {
      cancel();
      const item = itemFor(node);
      if (!item || !grid.contains(node) || document.hidden || document.querySelector('dialog[open]')) return;
      held = true;
      tile = node;
      const {row} = item;
      const favorite = node.querySelector('.star').getAttribute('aria-pressed') === 'true';
      const source = node.querySelector('.well img');
      thumb.hidden = !source.hasAttribute('src');
      if (!thumb.hidden) thumb.src = source.src;
      thumb.style.backgroundColor = getComputedStyle(node.querySelector('.well')).backgroundColor;
      $('#quick-title').textContent = row.title;
      $('.quick-copy span').textContent = 'Copy ' + (row.animation ? ReactionFiles.format(row) : 'PNG');
      $('.quick-still').hidden = !row.animation;
      $('.quick-star span').textContent = favorite ? 'Remove from favorites' : 'Add to favorites';
      $('.quick-star').classList.toggle('saved', favorite);
      menu.showModal();
    }
    menu.addEventListener('click', event => {
      const button = event.target.closest('button');
      if (!button) {
        const box = menu.getBoundingClientRect();
        if (event.clientX >= box.left && event.clientX <= box.right &&
            event.clientY >= box.top && event.clientY <= box.bottom) return;
      }
      const item = itemFor(tile);
      menu.close();
      if (!item) return;
      // Dispatch inside this same tap to retain clipboard user activation.
      if (button === $('.quick-copy')) copy(item);
      if (button === $('.quick-still')) copy(item, true);
      if (button === $('.quick-star')) toggleStar(item);
      if (button === $('.quick-preview')) inspect(item);
    });
    menu.addEventListener('close', () => {
      thumb.removeAttribute('src');
      tile = null;
    });
    // A long press can generate a click on the underlying tile or on the newly
    // opened sheet. Only consume that release. The next press works immediately.
    document.addEventListener('click', event => {
      if (!held || !event.detail || (!menu.contains(event.target) && !grid.contains(event.target))) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      held = false;
    }, true);
    document.addEventListener('pointerdown', event => {
      held = false;
      cancel();
      if (event.pointerType !== 'touch' || !event.isPrimary || !grid.contains(event.target)) return;
      const well = event.target.closest('.well');
      if (!well) return;
      pending = {id:event.pointerId, x:event.clientX, y:event.clientY,
        timer:setTimeout(() => open(well.closest('.tile')), 440)};
    }, true);
    grid.addEventListener('pointermove', event => {
      if (pending?.id === event.pointerId &&
          Math.hypot(event.clientX - pending.x, event.clientY - pending.y) > 10) cancel();
    });
    grid.addEventListener('contextmenu', event => {
      if (pending || held) event.preventDefault();
    });
    for (const type of ['pointerup', 'pointercancel', 'visibilitychange', 'scroll']) {
      document.addEventListener(type, cancel, true);
    }
    window.addEventListener('blur', cancel);
    window.addEventListener('hashchange', () => { cancel(); menu.close(); });
  }

  function attach(options) {
    const {dialog, move} = options;
    quickActions(options);
    const $ = selector => dialog.querySelector(selector);
    function group(name, ...nodes) {
      const wrapper = document.createElement('div');
      wrapper.className = name;
      nodes[0].before(wrapper);
      wrapper.append(...nodes);
      return wrapper;
    }
    const head = group('sheet-head', $('.dialog-top'), $('#meta'));
    group('sheet-dock', $('.actions'), $('#fallback'), $('.toast'));
    const image = $('#large');
    const mobile = matchMedia('(max-width:740px), (max-width:960px) and (max-height:500px) and (pointer:coarse)');
    const reduced = matchMedia('(prefers-reduced-motion:reduce)');
    const motion = () => mobile.matches && !reduced.matches;
    const layout = () => dialog.classList.toggle('bottom-sheet', mobile.matches);
    mobile.addEventListener('change', layout);
    layout();

    let slide;
    function arrive(direction) {
      if (!motion()) return;
      slide?.cancel();
      slide = image.animate([
        {transform:'translateX(' + direction * 48 + 'px) rotate(' + direction * 4 + 'deg)', opacity:.4},
        {transform:'translateX(' + direction * -3 + 'px) rotate(-.3deg)', opacity:1, offset:.75},
        {transform:'none', opacity:1},
      ], {duration:300, easing:'cubic-bezier(.21,.75,.28,1)'});
    }
    $('#prev').addEventListener('click', () => arrive(-1));
    $('#next').addEventListener('click', () => arrive(1));

    function settle(target) {
      const from = target.style.transform;
      target.style.removeProperty('transform');
      if (from && motion() && dialog.open) {
        target.animate([{transform:from}, {transform:'none'}], {duration:190, easing:'ease-out'});
      }
    }

    let drag;
    head.addEventListener('pointerdown', event => {
      if (mobile.matches && event.pointerType !== 'mouse' && event.isPrimary && !event.target.closest('button')) drag = event;
    });
    head.addEventListener('pointermove', event => {
      if (drag?.pointerId === event.pointerId && motion()) {
        dialog.style.transform = 'translateY(' + Math.max(0, event.clientY - drag.clientY) + 'px)';
      }
    });
    function releaseHead(event) {
      if (!drag || (event.pointerId != null && event.pointerId !== drag.pointerId)) return;
      const dy = event.clientY - drag.clientY;
      if (event.type === 'pointerup' && dy > 78 && dy > Math.abs(event.clientX - drag.clientX) * 1.25) dialog.close();
      drag = null;
      settle(dialog);
    }
    head.addEventListener('pointerup', releaseHead);
    head.addEventListener('pointercancel', releaseHead);
    dialog.addEventListener('close', releaseHead);
    mobile.addEventListener('change', releaseHead);

    const surface = $('.preview .well');
    const zoom = document.createElement('button');
    zoom.className = 'zoom';
    zoom.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><use href="#i-search"/><path d="M7 10.5h7"/><path d="M10.5 7v7"/></svg><span></span>';
    surface.append(zoom);
    const readout = zoom.querySelector('span');
    const points = new Map();
    let scale = 1, x = 0, y = 0, start, bounds;
    const limit = (v, size) => Math.max(-size, Math.min(size, v));
    // Measure just once per gesture. Constrain panning to the rendered art
    // inside the image's padding and object-fit letterboxing.
    function measure() {
      const style = getComputedStyle(image);
      const top = parseFloat(style.paddingTop);
      const w = image.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
      const h = image.clientHeight - top - parseFloat(style.paddingBottom);
      const fit = Math.min(w / image.naturalWidth, h / image.naturalHeight);
      const width = image.naturalWidth * fit || w, height = image.naturalHeight * fit || h;
      const inset = style.objectPosition.endsWith('100%') ? h - height : (h - height) / 2;
      bounds = {width, height, centerY:top + inset + height / 2 - image.clientHeight / 2};
    }
    function display(factor, left, top) {
      scale = factor;
      const offset = bounds.centerY * (scale - 1);
      x = limit(left, bounds.width * (scale - 1) / 2);
      y = limit(top + offset, bounds.height * (scale - 1) / 2) - offset;
      image.style.transform = scale === 1 ? '' : 'translate(' + x + 'px,' + y + 'px) scale(' + scale + ')';
      const label = scale > 1 ? scale.toFixed(1) + '×' : '';
      if (readout.textContent !== label) {
        surface.classList.toggle('zoomed', scale > 1);
        zoom.setAttribute('aria-label', scale > 1 ? 'Reset zoom' : 'Zoom in');
        readout.textContent = label;
      }
    }
    function reset() {
      start = null;
      points.clear();
      if (bounds) display(1, 0, 0);
    }
    zoom.setAttribute('aria-label', 'Zoom in');
    zoom.onclick = () => {
      slide?.cancel();
      measure();
      display(scale === 1 ? 2 : 1, 0, -bounds.centerY);
    };
    new MutationObserver(reset).observe(image, {attributes:true, attributeFilter:['src']});
    dialog.addEventListener('close', reset);
    mobile.addEventListener('change', reset);

    function position() {
      const [a, b = a] = points.values();
      return {cx:(a.clientX + b.clientX) / 2, cy:(a.clientY + b.clientY) / 2,
        distance:Math.max(1, Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY))};
    }
    function begin(swipe) {
      const box = surface.getBoundingClientRect();
      measure();
      start = {...position(), x, y, scale, swipe,
        originX:box.x + box.width / 2, originY:box.y + box.height / 2};
    }
    surface.addEventListener('pointerdown', event => {
      if (!mobile.matches || event.pointerType === 'mouse' || event.target.closest('button') || points.size >= 2) return;
      points.set(event.pointerId, event);
      slide?.cancel();
      begin(points.size === 1 && scale === 1 && !$('#next').disabled);
    });
    // At 1× a vertical drag still scrolls the sheet. Once a pinch begins
    // keep both contacts on the artwork, including the remaining finger.
    surface.addEventListener('touchmove', event => {
      if (mobile.matches && event.cancelable && (event.touches.length > 1 || scale > 1)) event.preventDefault();
    }, {passive:false});
    surface.addEventListener('pointermove', event => {
      if (!points.has(event.pointerId)) return;
      points.set(event.pointerId, event);
      const {cx, cy, distance} = position();
      const dx = cx - start.cx, dy = cy - start.cy;
      if (start.swipe) {
        if (motion() && Math.abs(dx) > Math.abs(dy) && Math.abs(dx) > 6) {
          image.style.transform = 'translateX(' + dx * .64 + 'px) rotate(' + dx * .035 + 'deg)';
        }
      } else {
        // Preserve the artwork point under the midpoint as the fingers spread.
        const factor = Math.max(1, Math.min(5, start.scale * distance / start.distance));
        const ratio = factor / start.scale;
        display(factor, dx + start.x + (1 - ratio) * (start.cx - start.originX - start.x),
          dy + start.y + (1 - ratio) * (start.cy - start.originY - start.y));
      }
    });
    function releaseImage(event) {
      if (!points.delete(event.pointerId)) return;
      if (points.size) return begin(false);
      if (!start.swipe) return;
      const dx = event.clientX - start.cx;
      if (event.type === 'pointerup' && Math.abs(dx) > 44 && Math.abs(dx) > Math.abs(event.clientY - start.cy) * 1.25) {
        const direction = dx < 0 ? 1 : -1;
        image.style.removeProperty('transform');
        move(direction);
        arrive(direction);
      } else settle(image);
    }
    surface.addEventListener('pointerup', releaseImage);
    surface.addEventListener('pointercancel', releaseImage);
  }
  return {attach};
})();

;
// Use the gallery's existing keyboard actions. This dialog only describes them.
const ReactionShortcuts = (() => {
  'use strict';

  const shortcuts = [
    ['/', 'Focus search'],
    ['↑ ↓', 'Browse suggestions'],
    ['Enter', 'Choose a suggestion or copy the first match'],
    ['← ↑ ↓ →', 'Move between tiles'],
    ['← →', 'Change reactions in a preview'],
    ['Tab', 'Move to the next control'],
    ['Esc', 'Dismiss a panel or clear filters'],
  ];

  function attach() {
    const guide = document.getElementById('quick-guide');
    const opener = document.createElement('button');
    opener.id = 'guide-shortcuts';
    opener.type = 'button';
    opener.setAttribute('aria-haspopup', 'dialog');
    opener.setAttribute('aria-keyshortcuts', '?');
    opener.innerHTML = '<svg aria-hidden="true" viewBox="0 0 24 24"><rect x="2" y="5" width="20" height="14" rx="3"/><path d="M6 9h.1M10 9h.1M14 9h.1M18 9h.1M6 12h.1M10 12h.1M14 12h.1M18 12h.1M8 15h8"/></svg>Keyboard shortcuts<kbd aria-hidden="true">?</kbd>';
    guide.append(opener);

    const dialog = document.createElement('dialog');
    dialog.id = 'shortcuts';
    dialog.setAttribute('aria-labelledby', 'shortcut-title');
    dialog.innerHTML = `
      <div class="dialog-top">
        <svg class="keyboard-hamster" viewBox="0 0 96 72" aria-hidden="true">
          <g stroke-width="2">
            <path fill="#fff" d="M18 54Q14 40 22 25C11 14 26 2 35 14Q48 8 61 14C70 2 85 14 74 25Q82 40 78 54Z"/>
            <path stroke="#fba2b7" stroke-width="4" d="M24 19Q25 14 29 17M67 17Q71 14 72 19"/>
            <path stroke="#ffb4c8" stroke-width="5" d="M26 37h6m32 0h6"/>
            <path stroke-width="4" d="M35 29v2m26-2v2"/>
            <path d="M45 34h6l-3 2zM48 36q-4 5-7 2m7-2q4 5 7 2"/>
            <rect x="7" y="49" width="82" height="19" rx="6" fill="var(--blush)"/>
            <path stroke="var(--pink)" stroke-width="4" d="M17 58h5m7 0h5m7 0h14m7 0h5m7 0h5"/>
            <g fill="#fff">
              <path class="paw-left" d="M27 47c-2 12 18 9 13-1q-8-7-13 1Z"/>
              <path class="paw-right" d="M56 46c-5 10 15 13 13 1q-5-8-13-1Z"/>
            </g>
            <path stroke="var(--pink)" d="M7 26v9m-4-5h8M88 10v9m-4-5h8"/>
          </g>
        </svg>
        <h2 id="shortcut-title">Keyboard shortcuts</h2>
        <button type="button" class="circle" aria-label="Close shortcuts" autofocus><svg aria-hidden="true"><use href="#i-x"/></svg></button>
      </div>
      <ul></ul>`;
    const list = dialog.querySelector('ul');
    for (const [keys, description] of shortcuts) {
      const item = document.createElement('li');
      const keycaps = document.createElement('span');
      for (const key of keys.split(' ')) {
        const cap = document.createElement('kbd');
        cap.textContent = key;
        keycaps.append(cap);
      }
      item.append(description, keycaps);
      list.append(item);
    }
    document.body.append(dialog);
    dialog.querySelector('button').onclick = () => dialog.close();
    function show() {
      // Return focus to a visible trigger when the quick guide or menu closes.
      if (!guide.hidden) document.getElementById('how-to').focus({preventScroll:true});
      if (!document.getElementById('collections').hidden) document.getElementById('switch').focus({preventScroll:true});
      dialog.showModal();
    }
    opener.onclick = show;
    document.addEventListener('keydown', event => {
      if (event.key !== '?' || event.defaultPrevented || event.repeat || event.isComposing ||
          event.ctrlKey || event.metaKey || event.altKey || document.querySelector('dialog[open]') ||
          event.target.isContentEditable || event.target.matches?.('input, textarea, select')) return;
      event.preventDefault();
      show();
    });
    return dialog;
  }
  return {attach};
})();

;
// Sample the same catalog, preferences and filters as a category click. The
// strip only displays posters, so browsing the sidebar never starts a GIF.
const ReactionCategories = (() => {
  'use strict';

  // Small expression marks in the icons' 24px coordinate system.
  const marks = {
    happy:'M1 0v5M-1.5 2.5h5M22 0v3m-1.5-1.5h3',
    love:'M19 1q1-2 3 0 2-2 3 0 1 2-3 5-4-3-3-5Z',
    sad:'M8 11q-4 5 0 5t0-5Z',
    mad:'M1 9q-4-1-1-4-2-3 2-3m21 7q4-1 1-4 2-3-2-3',
    shocked:'M1 6l-3-3M5 2 4-2m15 4 1-4m3 8 3-3',
    tired:'M13 8h4l-4 4h4m2-10h5l-5 5h5',
    life:'M8 3Q5 0 8-2m5 5q-3-3 0-5',
  };

  function attach({list, getRows, imageUrl}) {
    const preview = document.createElement('div');
    preview.id = 'category-preview';
    preview.hidden = true;
    preview.setAttribute('aria-hidden', 'true');
    preview.innerHTML = '<strong></strong><small></small><div></div>';
    const strip = preview.lastElementChild;
    document.body.append(preview);
    const desktop = matchMedia('(min-width:961px)');
    let active, timer, title, waitingForFocus;

    function close() {
      if (!active) return;
      clearTimeout(timer);
      if (title) active.title = title;
      active = title = null;
      waitingForFocus = false;
      preview.hidden = true;
      strip.replaceChildren();
    }

    function show(button) {
      waitingForFocus = false;
      const bounds = button.getBoundingClientRect(), frame = list.getBoundingClientRect();
      const middle = bounds.top + bounds.height / 2;
      if (middle < frame.top || middle > frame.bottom ||
          document.querySelector('dialog[open], :is(#collections,#quick-guide,#search-suggestions):not([hidden])')) return close();
      const category = button.dataset.category;
      const rows = getRows(category);
      if (!rows.length) return close();
      title = button.title;
      button.removeAttribute('title');
      preview.firstElementChild.textContent = category || 'All';
      preview.querySelector('small').textContent = rows.length.toLocaleString();
      for (const row of rows.slice(0, 4)) {
        const poster = new Image();
        poster.alt = '';
        poster.src = imageUrl(row);
        strip.append(poster);
      }
      preview.hidden = false;
      const height = preview.offsetHeight;
      const top = Math.min(innerHeight - height - 10, Math.max(10, middle - height / 2));
      preview.style.left = bounds.right + 12 + 'px';
      preview.style.top = top + 'px';
      preview.style.setProperty('--tip', middle - top + 'px');
    }

    function schedule(button, keyboard = false) {
      if (!desktop.matches || active === button || button.classList.contains('unavailable')) return;
      close();
      active = button;
      waitingForFocus = keyboard;
      timer = setTimeout(() => show(button), 155);
    }

    for (const button of list.children) {
      const icon = button.querySelector('svg');
      const kind = icon.querySelector('use').getAttribute('href').slice(3);
      icon.dataset.mood = kind;
      if (marks[kind]) {
        const mark = document.createElementNS('http://www.w3.org/2000/svg', 'path');
        mark.setAttribute('d', marks[kind]);
        icon.setAttribute('viewBox', '0 0 24 24');
        icon.append(mark);
      }
      // Pointer movement, not entry, avoids opening on stationary cursors
      // when categories scroll past. Touch uses the ordinary tap action.
      button.addEventListener('pointermove', event => {
        if (event.pointerType === 'mouse' && !event.buttons) schedule(button);
      });
      button.addEventListener('focus', () => {
        if (button.matches(':focus-visible')) schedule(button, true);
      });
      for (const event of ['pointerleave', 'blur']) {
        button.addEventListener(event, () => { if (active === button) close(); });
      }
    }
    // Arrow navigation can first scroll the sidebar to reveal a focused row.
    // Only the pending keyboard preview should follow that movement.
    list.addEventListener('scroll', () => {
      if (!waitingForFocus) return close();
      clearTimeout(timer);
      timer = setTimeout(() => show(active), 155);
    });
    window.addEventListener('scroll', close);
    window.addEventListener('resize', close);
    window.addEventListener('blur', close);
    document.addEventListener('pointerdown', close);
    document.addEventListener('focusin', event => { if (event.target !== active) close(); });
    document.addEventListener('keydown', event => {
      if (event.key === 'Escape' && active) {
        if (!preview.hidden) event.preventDefault();
        close();
      }
    }, true);
    return {close};
  }
  return {attach};
})();

;
// Animate only visible reactions. Keep the real tile nodes, native drag data
// and the current search order in the gallery's hands.
const ReactionMotion = (() => {
  'use strict';
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const settle = 'cubic-bezier(.18,.74,.22,1)';

  // Grid rows have a fixed aspect ratio and a one-line caption. Jump straight
  // to the viewport even when browsing near the end of a large collection.
  function visible(grid) {
    const first = grid.firstElementChild;
    if (!first) return [];
    const box = grid.getBoundingClientRect();
    if (box.top >= innerHeight || box.bottom < 0) return [];
    const style = getComputedStyle(grid);
    const columns = style.gridTemplateColumns.split(' ').length;
    const pitch = first.offsetHeight + parseFloat(style.rowGap);
    const start = columns * Math.max(0, Math.floor(-box.top / pitch));
    const end = Math.min(grid.childElementCount, start + 48, columns * Math.ceil((innerHeight - box.top) / pitch));
    const tiles = [];
    for (let i = start; i < end; i++) tiles.push(grid.children[i]);
    return tiles;
  }

  // Use the source's decoded frame for the ghost, including animated images.
  // No extra file requests, generated image URLs, or duplicate interactive DOM.
  function portrait(image, width, height, tilt = 0) {
    if (!image?.naturalWidth) return null;
    const canvas = document.createElement('canvas');
    const pad = tilt ? 20 : 0;
    canvas.width = width + 2 * pad;
    canvas.height = height + 2 * pad;
    const ctx = canvas.getContext('2d');
    if (!ctx?.roundRect) return null;
    ctx.translate(canvas.width / 2, canvas.height / 2);
    ctx.rotate(tilt);
    ctx.beginPath();
    ctx.roundRect(-width / 2, -height / 2, width, height, 16);
    if (tilt) {
      ctx.shadowColor = '#22193655';
      ctx.shadowBlur = 11;
      ctx.shadowOffsetY = 6;
    }
    ctx.fillStyle = getComputedStyle(image.parentElement).backgroundColor;
    ctx.fill();
    ctx.shadowColor = 'transparent';
    ctx.clip();
    const ratio = Math.min(width / image.naturalWidth, height / image.naturalHeight);
    const w = image.naturalWidth * ratio, h = image.naturalHeight * ratio;
    ctx.drawImage(image, -w / 2, -h / 2, w, h);
    return canvas;
  }

  function attach({grid}) {
    const saved = document.querySelector('#saved svg');
    const detail = document.querySelector('#detail');
    let previous, source, flight, spread, dragged, bounce;
    const moving = new Set();
    function finishSpread() {
      for (const animation of moving) animation.cancel();
      moving.clear();
      grid.classList.remove('dealing');
      spread?.remove();
      spread = null;
    }
    function play(el, frames, duration, delay) {
      const animation = el.animate(frames, {duration, delay, easing:settle, fill:'backwards'});
      moving.add(animation);
      animation.onfinish = animation.oncancel = () => {
        if (moving.delete(animation) && !moving.size) finishSpread();
      };
    }

    function before({collection, query:text}) {
      if (!previous || reduced.matches || document.hidden) return;
      const switching = collection !== previous.collection;
      if (!switching && previous.query === text.trim().toLowerCase()) return;
      source = new Map();
      for (const tile of visible(grid)) {
        const {left, top} = tile.getBoundingClientRect();
        let ghost;
        if (switching) {
          const img = tile.querySelector('.well img');
          ghost = portrait(img, img.clientWidth, img.clientHeight);
          if (ghost) Object.assign(ghost.style, {left:left + 'px', top:top + 'px'});
        }
        source.set(tile, {left, top, ghost});
      }
    }

    function after({collection, query:text}) {
      const switching = previous && collection !== previous.collection;
      previous = {collection, query:text.trim().toLowerCase()};
      const from = source;
      source = null;
      if (!from || reduced.matches || document.hidden) return;
      const tiles = visible(grid);
      const old = [...from.keys()];
      if (!switching && old.length === tiles.length && tiles.every((el, i) => el === old[i])) return;
      finishSpread();
      if (switching) {
        spread = document.createElement('div');
        spread.className = 'departing-cards';
        spread.setAttribute('aria-hidden', 'true');
        for (const {ghost} of from.values()) {
          if (!ghost) continue;
          spread.append(ghost);
          play(ghost, [{opacity:.9}, {transform:'translate(-42%, 4%) rotate(-9deg) scale(.86)', opacity:0}],
            160, Math.min(spread.childElementCount * 4, 50));
        }
        document.body.append(spread);
        grid.classList.add('dealing');
      }
      // Measure all destinations together before applying the first transform.
      const targets = tiles.map(tile => tile.getBoundingClientRect());
      tiles.forEach((tile, i) => {
        const old = from.get(tile), goal = targets[i];
        const delay = Math.min(i * (switching ? 8 : 5), switching ? 110 : 55);
        if (switching) {
          play(tile, [
            {transform:'translate(42%, 9%) rotate(7deg) scale(.88)', opacity:0},
            {transform:'translate(-2%, 0) rotate(-.8deg) scale(1.01)', opacity:1, offset:.72},
            {transform:'none', opacity:1},
          ], 345, delay + 45);
        } else if (old) {
          const dx = old.left - goal.left, dy = old.top - goal.top;
          if (Math.abs(dx) + Math.abs(dy) < 1) return;
          play(tile, [{transform:'translate(' + dx + 'px,' + dy + 'px)'}, {transform:'none'}], 235, delay);
        } else {
          play(tile, [{transform:'translateY(14px) scale(.94)', opacity:.32}, {transform:'none', opacity:1}], 210, delay);
        }
      });
      if (!moving.size) finishSpread();
    }

    function ping() {
      bounce?.cancel();
      bounce = saved.animate([{transform:'scale(.65)'}, {transform:'scale(1.65) rotate(22deg)', color:'var(--pink)'},
        {transform:'scale(.92) rotate(-5deg)'}, {transform:'none'}], {duration:360, easing:settle});
    }

    function favorite(item) {
      if (reduced.matches || document.hidden) return;
      const image = detail.open ? detail.querySelector('#large') : item.node?.querySelector('.well img');
      const token = portrait(image, 56, 56);
      if (!token) return ping();
      flight?.remove();
      const layer = flight = document.createElement('div');
      layer.className = 'favorite-flight';
      layer.setAttribute('aria-hidden', 'true');
      const card = document.createElement('div');
      card.append(token);
      layer.append(card);
      // A native dialog covers the rest of the document's stacking contexts.
      if (layer.showPopover) {
        layer.popover = 'manual';
        document.body.append(layer);
        layer.showPopover();
      } else (detail.open ? detail : document.body).append(layer);
      const a = image.getBoundingClientRect(), b = saved.getBoundingClientRect();
      const x0 = a.left + a.width / 2, y0 = a.top + a.height / 2;
      const dx = b.left + b.width / 2 - x0, dy = b.top + b.height / 2 - y0;
      const duration = Math.min(685, 445 + Math.hypot(dx,dy) * .2);
      const frames = Array.from({length:17}, (_, i) => {
        const t = i / 16, arc = 4 * t * (1 - t);
        const x = x0 + dx * t - arc * Math.min(80, x0 * .4);
        const y = y0 + dy * t - arc * Math.min(110, y0 * .28);
        const scale = .88 + arc * .43 - t * t * .72;
        return {transform:'translate(' + x + 'px,' + y + 'px) rotate(' + (t * 26 - 13) + 'deg) scale(' + scale + ')'};
      });
      const flightAnimation = card.animate(frames, {duration, easing:'cubic-bezier(.3,.06,.58,1)'});
      flightAnimation.onfinish = () => {
        layer.remove();
        if (flight !== layer || reduced.matches) return;
        flight = null;
        ping();
      };
    }

    function drop() {
      dragged?.classList.remove('dragging-reaction');
      dragged = null;
    }
    document.addEventListener('dragstart', event => {
      if (event.defaultPrevented || reduced.matches || !event.dataTransfer ||
          !event.target.matches('#grid .well img, #large')) return;
      const canvas = portrait(event.target, 132, 118, -.14);
      if (!canvas) return;
      // Only supply the feedback image. The gallery owns the file and MIME data.
      event.dataTransfer.setDragImage(canvas, canvas.width / 2, canvas.height / 2);
      dragged = event.target.closest('.well');
      dragged.classList.add('dragging-reaction');
    });
    document.addEventListener('dragend', drop);
    document.addEventListener('pointerdown', drop);
    const clear = () => {
      finishSpread();
      bounce?.cancel();
      flight?.remove();
      flight = null;
      drop();
    };
    reduced.addEventListener('change', clear);
    document.addEventListener('visibilitychange', clear);
    return {before, after, favorite};
  }
  return {attach};
})();

;
// Small gallery-only interactions. No stored paths, image bytes or search terms.
const ReactionFlair = (() => {
  'use strict';

  function sparkles(grid) {
    const toggle = document.getElementById('guide-sparkles');
    const enabled = matchMedia('(any-hover:hover) and (any-pointer:fine) and (prefers-reduced-motion:no-preference)');
    const key = 'hamster-reactions.sparkles.v1';
    const colors = ['var(--accent)', '#f39c17', '#9b6aef', '#20ab94'];
    const live = new Set();
    let on = true, last = 0, x = 0, y = 0, index = 0;
    try { on = localStorage.getItem(key) !== 'off'; } catch { /* Session only. */ }

    function trail(event) {
      if (event.pointerType !== 'mouse' || event.buttons || live.size >= 8 ||
          event.timeStamp - last < 42 || Math.hypot(event.clientX - x, event.clientY - y) < 27) return;
      last = event.timeStamp;
      x = event.clientX;
      y = event.clientY;
      const spark = document.createElement('span');
      spark.className = 'pointer-spark';
      spark.setAttribute('aria-hidden', 'true');
      spark.style.left = x + 'px';
      spark.style.top = y + 'px';
      spark.style.background = colors[index++ % colors.length];
      document.body.append(spark);
      const wave = index % 2 ? 6 : -6;
      const animation = spark.animate([
        {transform:'scale(.45) rotate(-25deg)', opacity:.6},
        {transform:'scale(1) rotate(0)', opacity:1, offset:.24},
        {transform:'translate(' + wave + 'px, 12px) rotate(45deg) scale(.15)', opacity:0},
      ], {duration:340, easing:'ease-out'});
      live.add(animation);
      animation.oncancel = animation.onfinish = () => { live.delete(animation); spark.remove(); };
    }
    function sync() {
      toggle.hidden = !enabled.matches;
      toggle.setAttribute('aria-checked', String(on));
      if (on && enabled.matches) grid.addEventListener('pointermove', trail, {passive:true});
      else {
        grid.removeEventListener('pointermove', trail);
        for (const animation of live) animation.cancel();
      }
    }
    toggle.onclick = () => {
      on = !on;
      try { localStorage.setItem(key, on ? 'on' : 'off'); } catch { /* Session only. */ }
      sync();
    };
    enabled.addEventListener('change', sync);
    sync();
  }

  function titles(grid) {
    // Only measure the title under the pointer or keyboard focus. Expanding it
    // over the bottom of its own image leaves neighboring cards in place.
    const check = event => {
      const label = event.target.closest('.details')?.querySelector('span');
      if (!label || event.pointerType === 'touch') return;
      if (label.scrollWidth > label.clientWidth) label.parentElement.dataset.title = label.textContent;
      else delete label.parentElement.dataset.title;
    };
    grid.addEventListener('pointerover', check);
    grid.addEventListener('focusin', check);
  }

  function attach(grid) {
    sparkles(grid);
    titles(grid);
    const banner = document.getElementById('pack-banner');
    const fold = document.getElementById('fold-banner');
    const add = document.getElementById('add-preview');
    const brand = document.querySelector('.byline').parentElement;
    function expand(open) {
      // Dock the compact control in the sticky header, clear of the grid and rocket.
      (open ? banner : brand).append(fold);
      banner.classList.toggle('folded', !open);
      fold.setAttribute('aria-expanded', String(open));
      fold.title = (open ? 'Collapse' : 'Expand') + ' pack preview';
      fold.setAttribute('aria-label', fold.title);
    }
    fold.onclick = () => {
      const open = banner.classList.contains('folded');
      expand(open);
      fold.focus({preventScroll:true});
      if (open) banner.scrollIntoView({block:'nearest'});
    };
    return {syncBanner() {
      fold.hidden = add.hidden;
      expand(true);
    }};
  }
  return {attach};
})();

;
'use strict';

// Resolve each row to the same artwork for playback, preview, copy and export.
function attachGalleryMedia({grid, entries, itemFor, used, tell}) {
  const $ = selector => document.querySelector(selector);
  const large = $('#large'), download = $('#download'), share = $('#share');
  const imageUrl = asset => asset.url || asset.data || asset.file;
  const versionKey = 'hamster-reactions.version.v1';
  let version = 'transparent';
  try {
    if (localStorage.getItem(versionKey) === 'original') version = 'original';
  } catch { /* Use transparent images when storage is unavailable. */ }
  const activeAsset = row => version === 'original' && !row.scene && row.original ? row.original : row;
  function motionAsset(row) {
    const asset = activeAsset(row);
    return asset.animation ? asset : row;
  }
  const poster = row => imageUrl(activeAsset(row));
  const localFile = asset => location.protocol === 'file:' && !asset.data && !asset.url;
  const hasBadge = row => !!row.animation || (row.scene && ['goobers', 'hamsters'].includes(row.collection || 'hamsters'));

  const fileCache = ReactionFiles.cache(async (row, signal) => {
    const asset = row.animation;
    const type = ReactionFiles.type(row);
    const response = await fetch(imageUrl(asset), {signal, mode:'same-origin'});
    if (!response.ok || response.headers.get('content-type')?.split(';')[0] !== type) {
      throw Error('Animation unavailable');
    }
    return new File([await response.blob()], filename(row, asset), {type});
  });
  // Key the cache by the active version so a drag, copy or share uses the displayed GIF.
  const originals = {
    get: (row, signal) => fileCache.get(motionAsset(row), signal),
    peek: row => fileCache.peek(motionAsset(row)),
  };
  const playback = ReactionAnimations.observe(grid, {
    // Relative images work in a checkout opened directly, even when file: blocks fetch.
    load(row, signal) {
      const asset = motionAsset(row);
      return localFile(asset.animation) ? {url:asset.animation.file} : fileCache.get(asset, signal);
    },
    poster,
  });
  function prepareDrag(img, row) {
    if (!localFile(row.animation)) ReactionFiles.draggable(img, row, originals, used);
  }
  function updatePlayback(results) {
    playback.reset();
    for (const {node, row} of results) {
      if (row.animation) playback.watch(node.querySelector('img'), row);
    }
  }

  function filename(row, asset) {
    const name = asset.file.split('/').pop();
    if (row.collection === 'chickens' && /^[a-z0-9_]+(?:~\d+)?$/i.test(row.title)) return row.title + '__' + name;
    return asset === row.original && name === row.file.split('/').pop()
      ? name.replace(/\.png$/i, '-original.png') : name;
  }
  const format = asset => asset.file.split('.').pop().toUpperCase();
  const launcherCopy = row => window.REACTION_CLIPBOARD && !row.browserPack;
  let preview;
  function clearPreview() {
    preview?.controller?.abort();
    preview = null;
    ReactionFiles.clearDrag(large);
    large.onload = null;
    large.removeAttribute('src');
    download.removeAttribute('href');
    share.hidden = true;
  }
  async function showAnimation(row) {
    const controller = new AbortController();
    preview.controller = controller;
    try {
      const {file, url} = await originals.get(row, controller.signal);
      if (controller.signal.aborted) return;
      preview.file = file;
      large.src = url;
      ReactionFiles.draggable(large, row, originals, used);
      download.href = url;
      share.hidden = !ReactionFiles.canShare(file);
    } catch {
      if (!controller.signal.aborted) $('#scene-notice').textContent =
        'Animation unavailable. Check your connection or reopen the gallery.';
    }
  }
  async function prepareShare(row, asset) {
    if (!navigator.share || !navigator.canShare || localFile(asset)) return;
    const controller = new AbortController();
    preview.controller = controller;
    try {
      const response = await fetch(imageUrl(asset), {signal:controller.signal, mode:'same-origin'});
      if (!response.ok) return;
      const blob = await response.blob();
      if (controller.signal.aborted || blob.type !== 'image/png') return;
      const file = new File([blob], filename(row, asset), {type:blob.type});
      if (!ReactionFiles.canShare(file)) return;
      preview.file = file;
      share.hidden = false;
    } catch { /* The PNG still has copy and download actions. */ }
  }
  function showAsset(row) {
    clearPreview();
    preview = {row};
    const asset = activeAsset(row);
    const displayed = motionAsset(row).animation || asset;
    const kind = row.animation && ReactionFiles.format(row);
    $('#copy span').textContent = 'Copy ' + (kind || 'PNG');
    $('#copy-still').hidden = !kind;
    share.textContent = kind ? 'Share ' + kind : 'Share';
    $('#download span').textContent = kind ? 'Download ' + kind : 'Download';
    large.alt = row.title + (row.animation ? ' · Animated' :
      row.scene ? (row.preserve ? ' · Original' : ' · Full scene') : ' · ' + version);
    $('.preview').classList.toggle('scene', !!row.scene);
    $('#scene-notice').hidden = !hasBadge(row);
    $('#scene-notice').textContent = row.animation ? ReactionFiles.guidance(row, launcherCopy(row)) : row.preserve
      ? 'Both modes keep the original to preserve the drawing.'
      : 'Background kept in both modes.';
    const describe = (width, height) => {
      $('#meta').textContent = [row.category, width && height ? width + ' × ' + height : '', kind || format(displayed)].filter(Boolean).join(' · ');
    };
    // The downloadable animation can have a different crop or resolution from its PNG.
    if (kind) {
      describe();
      large.onload = event => describe(event.target.naturalWidth, event.target.naturalHeight);
    } else describe(asset.width, asset.height);
    if (kind && !localFile(displayed)) showAnimation(row);
    else {
      large.src = download.href = imageUrl(displayed);
      if (!kind) prepareShare(row, asset);
    }
    download.download = filename(row, displayed);
  }
  function syncVersion() {
    document.body.classList.toggle('original-mode', version === 'original');
    for (const button of document.querySelectorAll('[data-version]')) {
      button.setAttribute('aria-pressed', String(button.dataset.version === version));
    }
    // Keep the tiles mounted so switching images preserves focus and scroll position.
    for (const {row, node} of entries.values()) {
      if (!node || row.scene) continue;
      const image = node.querySelector('img');
      if (row.animation) {
        if (row.original?.animation) playback.refresh(image);
      } else if (image.hasAttribute('src')) image.src = poster(row);
    }
    if (preview && $('#detail').open) {
      if (!preview.row.scene) showAsset(preview.row);
      for (const img of $('#similar-list').querySelectorAll('img')) {
        img.src = poster(entries.get(img.dataset.id).row);
      }
    }
  }
  $('.preview .pager').before($('.toolbar .versions').cloneNode(true));
  for (const button of document.querySelectorAll('[data-version]')) {
    button.onclick = () => {
      if (button.dataset.version === version) return;
      version = button.dataset.version;
      syncVersion();
      try {
        localStorage.setItem(versionKey, version);
      } catch {
        tell('The image setting will last until this page closes.');
      }
    };
  }

  async function copy(row, still) {
    if (row.animation && !still) {
      if (!launcherCopy(row)) return ReactionFiles.copy(row, originals);
      const headers = {'X-Reaction-Clipboard':window.REACTION_CLIPBOARD, 'X-Reaction-ID':row.id};
      if (motionAsset(row) === row.original) headers['X-Reaction-Version'] = 'original';
      const response = await fetch('/copy-animation', {method:'POST', mode:'same-origin', headers});
      if (response.status !== 204) throw Error('File copy unavailable');
      return 'Copied ' + ReactionFiles.format(row) + ' file';
    }
    const asset = activeAsset(row);
    // Enqueue the write within the click gesture, while the PNG is loading.
    if (!navigator.clipboard?.write || !window.ClipboardItem || localFile(asset)) throw Error('Clipboard unavailable');
    const blob = fetch(imageUrl(asset)).then(response => {
      if (!response.ok || response.headers.get('content-type')?.split(';')[0] !== 'image/png') throw new Error('PNG unavailable');
      return response.blob();
    });
    blob.catch(() => {});
    await navigator.clipboard.write([new ClipboardItem({'image/png':blob})]);
    return still ? 'Copied Still PNG' : 'Copied “' + row.title + '”';
  }

  share.onclick = async () => {
    const {row, file} = preview;
    if (!file) return;
    try {
      await navigator.share({files:[file]});
      used(row.id);
    } catch (error) {
      if (error.name !== 'AbortError') tell('Couldn’t share. Download the file and attach it.');
    }
  };
  download.onclick = () => used(preview.row.id);
  let dragged = null;
  document.addEventListener('dragstart', event => {
    if (!event.target.matches('.well img') || !event.dataTransfer) return;
    const tile = event.target.closest('.tile');
    const row = tile ? itemFor(tile)?.row : preview?.row;
    if (!row || row.animation) return;
    const asset = activeAsset(row);
    event.dataTransfer.setData('DownloadURL', 'image/png:' + filename(row, asset) + ':' + event.target.src);
    dragged = row.id;
  });
  document.addEventListener('dragend', event => {
    if (dragged && event.dataTransfer && event.dataTransfer.dropEffect !== 'none') used(dragged);
    dragged = null;
  });

  syncVersion();
  return {poster, imageUrl, hasBadge, prepareDrag, updatePlayback, showAsset, clearPreview, copy};
}

;
'use strict';

// Collection links, the quick guide and the responsive header share focus and
// dismissal behavior. Only the gallery owns the search filters and results.
function attachNavigation({library, search, grid, animate, imageUrl, changeCollection}) {
  const $ = selector => document.querySelector(selector);
  const {catalog:rows, packs} = library;
  const flair = ReactionFlair.attach(grid);
  const collectionNames = {...search.collectionNames, all:'All together'};
  // Keep menu counts and artwork independent of the current search.
  const available = search.collections;
  const groups = Object.fromEntries(available.map(name => [name, []]));
  groups.all = rows.filter(row => !row.previewOnly);
  for (const row of rows) {
    groups[row.collection || 'hamsters'].push(row);
    for (const name of row.alsoIn || []) groups[name]?.push(row);
  }
  const multiple = available.length > 1;
  const choices = multiple ? [...available, 'all'] : available;
  const landing = available.includes('hamsters') ? 'hamsters' : available[0] || 'hamsters';
  const fromHash = () => {
    const key = location.hash.slice(1).split('?')[0].toLowerCase();
    return choices.includes(key) ? key : landing;
  };
  const portraits = Object.fromEntries(available.map(name => {
    const pool = groups[name];
    const cover = name === 'hamsters' ? pool.find(row => row.id === 'heart-eyes')
      : pool.find(row => row.file === packs.info.get(name)?.cover) || pool.find(row => !row.scene);
    return [name, cover || pool[0]];
  }));
  const menu = $('#collections'), switcher = $('#switch');
  function artwork(row, lazy = false) {
    const img = new Image();
    img.alt = '';
    if (lazy) img.loading = 'lazy';
    img.src = imageUrl(row);
    return img;
  }
  function drawLogo(container, key) {
    container.className = 'logo ' + key;
    container.replaceChildren();
    if (key === 'all' && available.length >= 3) container.classList.add('trio');
    for (const kind of key === 'all' ? available.slice(0, 3) : [key]) {
      if (portraits[kind]) container.append(artwork(portraits[kind]));
    }
  }
  function showBrand(key) {
    const brand = $('.brand');
    if (brand.dataset.view === key) return;
    brand.dataset.view = key;
    document.documentElement.dataset.collection = key;
    packs.banner(key);
    flair.syncBanner();
    const title = key === 'hamsters' ? 'Hamster Reactions' : collectionNames[key];
    $('#collection-title').textContent = title;
    if (multiple) switcher.setAttribute('aria-label', title + ' · Change collection');
    document.title = key === 'goobers' || key === 'all' ? 'Goofy Goobers & Hamster Reactions · Reaction Picker' : title + ' · Reaction Picker';
    const byline = $('.byline');
    if (key === 'goobers') {
      byline.textContent = 'Supplied & community art';
    } else if (key === 'chickens') {
      byline.textContent = 'Private Discord emotes';
    } else if (groups[key][0]?.publicPack || packs.info.has(key)) {
      byline.textContent = 'Community reactions';
    } else if (key !== 'hamsters' && key !== 'all') {
      byline.textContent = groups[key][0].browserPack ? 'Saved in this browser' : 'Local collection';
    } else {
      const artist = document.createElement('a');
      artist.textContent = '@almarts27';
      artist.href = 'https://www.instagram.com/almarts27/';
      artist.target = '_blank';
      artist.rel = 'noopener noreferrer';
      byline.replaceChildren(key === 'all' ? 'Hamsters by ' : 'Hamster by ', artist);
    }
    for (const link of menu.children) link.setAttribute('aria-current', String(link.hash === '#' + key));
    const mascot = $('#mascot');
    drawLogo(mascot, key);
    animate(mascot, [{transform:'rotate(-14deg) scale(.8)'}, {transform:'rotate(7deg) scale(1.1)'}, {transform:'none'}], 390);
    if (rows.length) {
      $('link[rel="icon"]').href = $('#mascot img').src;
      const pool = groups[key];
      const empty = pool.find(row => row.id === 'little-frown') ||
        pool.find(row => row.category === 'Sad') || pool[0];
      $('#empty-pic').src = imageUrl(empty);
    }
  }
  function setMenu(open) {
    menu.hidden = !open;
    switcher.setAttribute('aria-expanded', String(open));
    if (open) {
      const selected = menu.querySelector('[aria-current="true"]');
      selected.focus({preventScroll:true});
      selected.scrollIntoView({block:'nearest'});
    }
  }
  function applyCollection() {
    if (packs.needsReload()) {
      location.reload();
      return;
    }
    setMenu(false);
    changeCollection(fromHash());
  }
  function selectCollection(event, link) {
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    setMenu(false);
    switcher.focus({preventScroll:true});
    if (link.hash === location.hash) {
      event.preventDefault();
      applyCollection();
    }
  }
  window.addEventListener('hashchange', applyCollection);
  if (multiple) {
    switcher.prepend($('#collection-title'));
    switcher.hidden = false;
    for (const key of choices) {
      const link = document.createElement('a');
      link.className = 'collection';
      link.href = '#' + key;
      const samples = document.createElement('span'), count = document.createElement('span');
      samples.className = 'collection-art';
      const pool = groups[key];
      const examples = key === 'all' ? available.filter(k => !portraits[k].previewOnly).map(k => portraits[k])
        : [portraits[key], pool[Math.floor(pool.length / 2)], pool[pool.length - 1]];
      for (const row of [...new Set([...examples, ...pool.slice(0,3)])].slice(0,3)) {
        samples.append(artwork(row, true));
      }
      const name = document.createElement('span');
      name.textContent = collectionNames[key];
      const check = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      check.setAttribute('aria-hidden', 'true');
      check.innerHTML = '<use href="#i-check"/>';
      count.className = 'count';
      count.textContent = groups[key].length;
      link.append(samples, name, count, check);
      link.onclick = event => selectCollection(event, link);
      menu.append(link);
    }
    if (packs.info.size) {
      const browse = document.createElement('button');
      browse.className = 'collection browse-packs';
      browse.innerHTML = '<svg aria-hidden="true"><use href="#i-plus"/></svg>Browse public packs';
      browse.setAttribute('aria-haspopup', 'dialog');
      browse.onclick = () => {
        setMenu(false);
        switcher.focus();
        $('#library-button').click();
      };
      menu.append(browse);
    }
    switcher.onclick = () => setMenu(menu.hidden);
    switcher.onkeydown = event => {
      if (event.key === 'ArrowDown') { event.preventDefault(); setMenu(true); }
    };
    menu.onkeydown = event => {
      if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
      event.preventDefault();
      const links = [...menu.children];
      const offset = event.key === 'ArrowDown' ? 1 : -1;
      links[(links.indexOf(event.target) + offset + links.length) % links.length].focus();
    };
  }

  const howTo = $('#how-to'), guide = $('#quick-guide');
  const sidebar = $('.sidebar'), collapse = $('#collapse');
  const compactKey = 'hamster-reactions.sidebar-compact.v1';
  function setCompact(compact) {
    sidebar.classList.toggle('compact', compact);
    collapse.setAttribute('aria-expanded', String(!compact));
    collapse.title = compact ? 'Expand sidebar' : 'Collapse sidebar';
    collapse.setAttribute('aria-label', collapse.title);
  }
  try { setCompact(localStorage.getItem(compactKey) === 'true'); } catch { /* Session only. */ }
  collapse.onclick = () => {
    const compact = !sidebar.classList.contains('compact');
    setCompact(compact);
    animate(grid, [{transform:compact ? 'translateX(30px)' : 'translateX(-30px)', opacity:.8},
      {transform:'none', opacity:1}], 270);
    try { localStorage.setItem(compactKey, String(compact)); } catch { /* Session only. */ }
  };
  // Move the top row offscreen without resizing the document or disturbing the scroll anchor.
  const phone = matchMedia('(max-width:740px)'), bar = $('.bar');
  let lastScroll = 0;
  function compactHeader() {
    if (!phone.matches) return;
    const y = Math.max(0, Math.min(scrollY, document.documentElement.scrollHeight - innerHeight));
    if (y > 88 && Math.abs(y - lastScroll) < 12) return;
    bar.classList.toggle('compact', y > 88 && y > lastScroll);
    lastScroll = y;
  }
  window.addEventListener('scroll', compactHeader, {passive:true});
  phone.addEventListener('change', () => {
    lastScroll = scrollY;
    bar.classList.remove('compact');
  });
  bar.addEventListener('focusin', () => bar.classList.remove('compact'));
  $('#guide-collections').hidden = !groups.hamsters || !groups.goobers;
  function showGuide(open) {
    guide.hidden = !open;
    howTo.setAttribute('aria-expanded', String(open));
  }
  howTo.onclick = () => showGuide(guide.hidden);
  $('#guide-library').onclick = () => {
    showGuide(false);
    howTo.focus({preventScroll:true});
    $('#library-button').click();
  };
  for (const type of ['pointerdown','focusin']) {
    document.addEventListener(type, event => {
      if (!menu.hidden && !menu.contains(event.target) && !switcher.contains(event.target)) setMenu(false);
      if (!guide.hidden && !guide.contains(event.target) && !howTo.contains(event.target)) showGuide(false);
    });
  }

  function dismiss() {
    if (!guide.hidden) {
      showGuide(false);
      howTo.focus({preventScroll:true});
    } else if (!menu.hidden) {
      setMenu(false);
      switcher.focus();
    } else return false;
    return true;
  }
  return {multiple, collectionNames, fromHash, selectCollection, showBrand, dismiss};
}

;
'use strict';

function closeOnBackdrop(event) {
  const dialog = event.currentTarget;
  if (event.target !== dialog) return;
  const box = dialog.getBoundingClientRect();
  if (event.clientX < box.left || event.clientX > box.right ||
      event.clientY < box.top || event.clientY > box.bottom) dialog.close();
}

async function startGallery() {
  const $ = selector => document.querySelector(selector);
  const query = $('#query'), dialog = $('#detail'), grid = $('#grid');
  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');
  function animate(element, frames, duration = 220, delay = 0) {
    if (!reduceMotion.matches) element.animate(frames, {duration, delay, easing:'cubic-bezier(.2,.75,.28,1)'});
  }
  // README examples use the fragment so a search term stays in the browser.
  const sampleQuery = () => new URLSearchParams(location.hash.split('?')[1]).get('q');
  query.value = sampleQuery() || '';
  const library = await ReactionLibrary.open((event, link) => navigation.selectCollection(event, link));
  const {catalog:rows, favorites} = library;
  const search = ReactionSearch.createSearch(rows, {storageKey:library.preferenceKey});
  function used(id) {
    search.use(id);
    library.remember(id);
  }
  const motion = $('#motion');
  motion.hidden = !rows.some(row => row.animation);
  const entries = new Map(rows.map((row, order) => [row.id, {row, order, collection:row.collection || 'hamsters', node:null}]));
  const shuffleButton = $('#shuffle');
  let shuffledView = null;
  function shuffle(items, manual = false) {
    // Shuffle only these slots so unrelated packs and hidden tiles stay put.
    const slots = items.map(item => item.order).sort((a, b) => a - b);
    for (let i = 0; i < items.length - 1; i++) {
      // Fisher-Yates. On a button press always show a different first tile.
      const start = manual && i === 0 ? 1 : i;
      const j = start + Math.floor(Math.random() * (items.length - start));
      [items[i], items[j]] = [items[j], items[i]];
    }
    items.forEach((item, i) => { item.order = slots[i]; });
  }
  shuffle([...entries.values()]);
  const entryFor = row => entries.get(row.id);
  let category = '', savedOnly = false, results = [], current = null, toastTimer, suggestions;
  const picked = new Set();

  const media = attachGalleryMedia({grid, entries, itemFor, used, tell});
  const navigation = attachNavigation({library, search, grid, animate, imageUrl:media.imageUrl, changeCollection});
  const {collectionNames, multiple} = navigation;
  let collection = navigation.fromHash();
  function changeCollection(key) {
    if (dialog.open) dialog.close();
    collection = key;
    const term = sampleQuery();
    if (term !== null) query.value = term;
    if (category && !search.find({collection, category}).rows.length) category = '';
    savedOnly = false;
    render();
  }

  function tell(message) {
    const target = dialog.open ? $('#detail .toast') : $('#toast');
    clearTimeout(toastTimer);
    for (const toast of document.querySelectorAll('.toast')) toast.textContent = '';
    target.textContent = message;
    toastTimer = setTimeout(() => { target.textContent = ''; }, 2100);
  }

  function setStar(btn, item) {
    const on = favorites.has(item.row.id);
    btn.setAttribute('aria-pressed', String(on));
    btn.setAttribute('aria-label', 'Favorite ' + item.row.title);
    btn.title = on ? 'Remove from favorites' : 'Add to favorites';
  }

  function toggleStar(item) {
    if (!library.toggleFavorite(item.row.id)) {
      tell('Favorites will last until you close this page.');
    }
    if (item.node) setStar(item.node.querySelector('.star'), item);
    $('#saved-count').textContent = favorites.size;
    if (favorites.has(item.row.id)) motionEffects.favorite(item);
    if (savedOnly && (!dialog.open || previewItems === results)) {
      const nextIndex = results.indexOf(item);
      if (dialog.open) dialog.close();
      render(false);
      const next = results[Math.min(nextIndex, results.length - 1)];
      (next ? next.node.querySelector('.star') : $('#saved')).focus({preventScroll:true});
    } else if (dialog.open) {
      if (savedOnly) refreshOnClose = true;
      setStar($('#detail-star'), item);
    }
  }

  // Keep titles and buttons in document order for find, screen readers and keyboard
  // navigation. Only load stills and clone decorative SVGs near the viewport.
  const tileTemplate = $('#tile').content.firstElementChild;
  // Drop indentation text nodes once instead of cloning them for every match.
  for (const parent of [tileTemplate, tileTemplate.querySelector('.well')]) {
    for (const child of [...parent.childNodes]) {
      if (child.nodeType === Node.TEXT_NODE && !child.textContent.trim()) child.remove();
    }
  }
  const [hint, starIcon, moreIcon] = $('#tile-icons').content.children;
  const tileItems = new WeakMap();
  function itemFor(tile) { return grid.contains(tile) ? tileItems.get(tile) : undefined; }
  const nearby = window.IntersectionObserver && new IntersectionObserver(changes => {
    for (const {target, isIntersecting} of changes) {
      if (isIntersecting && target.isConnected) fillTile(target);
    }
  }, {rootMargin:'180px 0px'});

  function fillTile(node) {
    const {row} = tileItems.get(node);
    const well = node.querySelector('.well'), img = well.querySelector('img');
    if (img.hasAttribute('src')) return;
    nearby?.unobserve(node);
    const copyHint = hint.cloneNode(true);
    if (row.animation) copyHint.lastChild.textContent = 'Copy ' + ReactionFiles.format(row);
    else img.src = media.poster(row);
    well.append(copyHint);
    node.querySelector('.star').append(starIcon.cloneNode(true));
    node.querySelector('.details').append(moreIcon.cloneNode(true));
  }

  function makeTile(item) {
    const {row} = item;
    const node = tileTemplate.cloneNode(true);
    tileItems.set(node, item);
    const well = node.querySelector('.well');
    node.classList.toggle('scene', !!row.scene);
    if (media.hasBadge(row)) {
      const badge = document.createElement('span');
      badge.className = 'scene-badge';
      const kind = row.animation ? 'play' : row.preserve ? 'original' : 'scene';
      badge.dataset.kind = kind;
      badge.innerHTML = '<svg aria-hidden="true"><use href="#i-' + kind + '"/></svg>';
      badge.append(row.animation ? ReactionFiles.format(row) : row.preserve ? 'Original' : 'Full scene');
      well.append(badge);
      if (!row.animation) well.setAttribute('aria-description', 'Background kept in both modes.');
    }
    if (row.animation) {
      media.prepareDrag(node.querySelector('img'), row);
      well.setAttribute('aria-description', 'Copy the animation. Open details to share, download or copy a still PNG.');
    }
    well.setAttribute('aria-label', 'Copy ' + (row.animation ? ReactionFiles.format(row) + ' of ' : '') + row.title);
    node.querySelector('.details span').textContent = row.title;
    node.querySelector('.details').setAttribute('aria-label', 'Details for ' + row.title);
    setStar(node.querySelector('.star'), item);
    if (!nearby || row.animation) fillTile(node);
    else nearby.observe(node);
    return node;
  }

  grid.addEventListener('click', event => {
    const item = itemFor(event.target.closest('.tile'));
    const action = event.target.closest('button')?.dataset.act;
    if (action === 'copy') copy(item);
    if (action === 'star') toggleStar(item);
    if (action === 'details') inspect(item);
  });
  grid.addEventListener('keydown', event => {
    if (!event.target.matches('.well') || !event.key.startsWith('Arrow')) return;
    const item = itemFor(event.target.closest('.tile'));
    const columns = getComputedStyle(grid).gridTemplateColumns.split(' ').length;
    const delta = {ArrowRight:1, ArrowLeft:-1, ArrowUp:-columns, ArrowDown:columns}[event.key];
    const next = results.indexOf(item) + delta;
    event.preventDefault();
    if (next < 0 && event.key === 'ArrowUp') query.focus();
    else results[next]?.node.querySelector('.well').focus();
  });

  const categories = new Map(), list = $('#categories');
  const iconName = name => {
    const key = name.toLowerCase().split(' ')[0];
    const icons = {examples:'all',replies:'reply',costumes:'costume',cat:'cats',angry:'mad',sleepy:'tired',surprise:'shocked'};
    const icon = icons[key] || key;
    return document.getElementById('i-' + icon) ? icon : 'other';
  };
  for (const name of ['', ...search.categories]) {
    const button = document.createElement('button');
    button.className = 'category';
    button.dataset.category = name;
    button.innerHTML = '<svg aria-hidden="true"><use/></svg><span></span><span class="count"></span>';
    button.querySelector('use').setAttribute('href', '#i-' + (name ? iconName(name) : 'all'));
    button.querySelector('span').textContent = name || 'All';
    button.addEventListener('click', () => {
      category = name;
      render();
      animate(grid, [{opacity:.65, transform:'translateY(7px)'}, {opacity:1, transform:'none'}]);
    });
    categories.set(name, button);
    list.append(button);
  }

  const earlier = $('#earlier'), later = $('#later');
  const horizontal = matchMedia('(max-width:960px)');
  function updateArrows() {
    const start = horizontal.matches ? list.scrollLeft : list.scrollTop;
    const end = horizontal.matches ? list.scrollWidth - list.clientWidth : list.scrollHeight - list.clientHeight;
    earlier.hidden = start <= 1;
    later.hidden = start >= end - 1;
  }
  function pageCategories(direction) {
    const distance = direction * .75;
    if (horizontal.matches) list.scrollBy({left:distance * list.clientWidth});
    else list.scrollBy({top:distance * list.clientHeight});
  }
  // Keep the selection clear of the edge arrows without moving the whole page.
  function revealCategory(button = categories.get(category)) {
    const bounds = list.getBoundingClientRect(), item = button.getBoundingClientRect();
    const offset = (start, end) => Math.min(0, item[start] - bounds[start] - 36) +
      Math.max(0, item[end] - bounds[end] + 36);
    if (horizontal.matches) list.scrollBy({left:offset('left', 'right')});
    else list.scrollBy({top:offset('top', 'bottom')});
  }
  earlier.onclick = () => pageCategories(-1);
  later.onclick = () => pageCategories(1);
  list.addEventListener('keydown', event => {
    const keys = horizontal.matches ? ['ArrowLeft', 'ArrowRight'] : ['ArrowUp', 'ArrowDown'];
    if (!keys.includes(event.key) || event.altKey || event.ctrlKey || event.metaKey) return;
    const buttons = [...categories.values()].filter(button => !button.hidden);
    const next = buttons[buttons.indexOf(event.target) + (event.key === keys[0] ? -1 : 1)];
    event.preventDefault();
    if (next) {
      next.focus({preventScroll:true});
      revealCategory(next);
    }
  });
  list.addEventListener('scroll', updateArrows);
  new ResizeObserver(() => {
    updateArrows();
    revealCategory();
  }).observe(list);

  function tagButton(tag, removeLabel) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'tag';
    button.textContent = tag;
    if (removeLabel) {
      button.insertAdjacentHTML('beforeend','<svg aria-hidden="true"><use href="#i-x"/></svg>');
      button.setAttribute('aria-label', removeLabel + ' ' + tag);
    } else {
      button.setAttribute('aria-pressed', String(picked.has(tag)));
      button.title = picked.has(tag) ? 'Remove filter' : 'Filter by this tag';
    }
    return button;
  }

  function filterButton(tag, removable) {
    const button = tagButton(tag, removable && 'Remove filter');
    button.onclick = () => {
      if (picked.has(tag)) picked.delete(tag);
      else picked.add(tag);
      if (dialog.open) dialog.close();
      render();
      query.focus({preventScroll:true});
    };
    return button;
  }

  function reset(favoritesOnly = false) {
    category = '';
    savedOnly = favoritesOnly;
    motion.value = 'all';
    picked.clear();
    query.value = '';
    render();
  }

  // Offer only searches that work here. Keep the user's other filters whenever possible.
  function showEmpty(filters, matches) {
    const noSaved = savedOnly && !favorites.size;
    const allCount = multiple && filters.collection !== 'all'
      ? search.find({...filters, collection:'all'}).rows.length : 0;
    $('#empty h2').textContent = !rows.length ? 'Collection unavailable' : noSaved ? 'No favorites yet' : 'No matches';
    $('#empty p').textContent = !rows.length ? 'Open the gallery with its catalog and PNG folders.' :
      noSaved ? 'Tap the star on a reaction to save it here.' :
      allCount ? 'Found ' + allCount + (allCount === 1 ? ' match' : ' matches') + ' in other collections.' :
      'Try a broader mood or remove a filter.';
    $('#search-all').hidden = !allCount;
    $('#reset').hidden = !rows.length;
    const alternatives = $('#alternatives');
    alternatives.replaceChildren();
    alternatives.hidden = true;
    if (noSaved || !rows.length) return;
    const options = new Map();
    const add = (name, change) => {
      if (!name || options.has(name.toLowerCase()) || options.size >= 3) return;
      const next = {...filters, tags:[...filters.tags], ...change};
      const row = search.find(next).rows[0];
      if (!row) return;
      const button = document.createElement('button'), img = new Image();
      img.alt = '';
      img.src = media.poster(row);
      button.append(img, name);
      button.onclick = () => {
        category = next.category;
        query.value = next.query;
        motion.value = next.motion;
        picked.clear();
        for (const tag of next.tags) picked.add(tag);
        render();
        query.focus({preventScroll:true});
      };
      options.set(name.toLowerCase(), button);
    };
    if (category && matches.total) add('All moods', {category:''});
    const words = filters.query.trim().split(/\s+/);
    if (words.length > 1) {
      for (const term of [words.slice(1).join(' '), words.slice(0,-1).join(' '), words[0]]) {
        add(term, {query:term});
      }
    }
    if (options.size < 3) {
      const broad = search.find({collection:filters.collection, ids:filters.ids});
      for (const [name, count] of broad.counts) {
        if (options.size >= 3) break;
        if (count && name !== 'Examples') add(name, {query:'', category:name, tags:[], motion:'all'});
      }
    }
    alternatives.hidden = !options.size;
    alternatives.append(...options.values());
  }

  function getFilters() {
    return {collection:multiple && savedOnly ? 'all' : collection, query:query.value,
      tags:picked, category, motion:motion.value, ids:savedOnly ? favorites : undefined};
  }

  // Both the preview strip and the grid follow the same shuffle slots. Search
  // relevance and favorites order take precedence until explicitly shuffled.
  function ordered(rows) {
    const items = rows.map(entryFor);
    if ((!savedOnly && !query.value.trim()) || shuffledView) items.sort((a, b) => a.order - b.order);
    return items;
  }

  function updateGrid(previous) {
    if (results.length === previous.length && results.every((item, i) => item === previous[i])) return;
    const nodes = results.map(item => item.node ||= makeTile(item));
    // Start the first few stills before the next intersection notification.
    for (const item of results.slice(0, 4)) if (!item.row.animation) fillTile(item.node);
    grid.replaceChildren(...nodes);
    media.updatePlayback(results);
  }

  function render(scroll = true, editingQuery = false) {
    if (!editingQuery) suggestions?.close();
    categoryPreview.close();
    const filters = getFilters(), scope = filters.collection;
    motionEffects.before(filters);
    navigation.showBrand(scope);
    const matches = search.find(filters);
    const term = query.value.trim();
    const view = JSON.stringify([scope, savedOnly, term]);
    if (shuffledView !== view) shuffledView = null;
    const previous = results;
    results = ordered(matches.rows);
    shuffleButton.disabled = results.length < 2;
    shuffleButton.onclick = () => {
      // Change the slots without disturbing the order still mounted in the grid.
      shuffle([...results], true);
      shuffledView = view;
      render();
      animate(shuffleButton.querySelector('svg'), [{transform:'rotate(0)'}, {transform:'rotate(180deg)'}], 350);
      for (const [i, item] of results.slice(0,24).entries()) {
        const tilt = i % 2 ? 3 : -3;
        animate(item.node, [
          {transform:'translateY(12px) scale(.93) rotate(' + tilt + 'deg)'},
          {transform:'translateY(-2px) scale(1.012)'},
          {transform:'none'},
        ], 315, i * 9);
      }
      tell('Shuffled ' + results.length + ' reactions');
    };
    const changedCategory = categories.get(category).getAttribute('aria-pressed') !== 'true';
    for (const [name, btn] of categories) {
      btn.setAttribute('aria-pressed', String(name === category));
      btn.hidden = name === 'Examples' && scope !== 'goobers' && scope !== 'all';
      const count = name ? matches.counts.get(name) || 0 : matches.total;
      btn.querySelector('.count').textContent = count;
      btn.classList.toggle('unavailable', count === 0 && !!name);
      btn.title = (name || 'All') + ' · ' + count;
    }
    $('#saved').setAttribute('aria-pressed', String(savedOnly));
    $('#saved-count').textContent = favorites.size;
    const filtered = term || picked.size || motion.value !== 'all';
    $('#view').textContent = savedOnly ? (multiple && !filtered && !category ? 'All favorites' : 'Favorites') :
      category || (filtered ? 'Results' : 'All reactions');
    $('#total').textContent = results.length;
    $('#clear').hidden = !query.value;
    $('kbd').hidden = !!query.value;
    $('#filters').hidden = !picked.size;
    $('#filters').replaceChildren(...[...picked].map(tag => filterButton(tag, true)));
    if (picked.size) {
      const clear = document.createElement('button');
      clear.className = 'reset';
      clear.textContent = 'Clear tags';
      clear.onclick = () => { picked.clear(); render(); query.focus(); };
      $('#filters').append(clear);
    }
    updateGrid(previous);
    $('#empty').hidden = results.length > 0;
    if (!results.length) showEmpty(filters, matches);
    ReactionMascot.update({collection:scope, category});
    if (changedCategory) revealCategory();
    updateArrows();
    if (scroll) window.scrollTo(0, 0);
    motionEffects.after(filters);
  }

  let previewItems = [], originalPreview = null, refreshOnClose = false;
  const alias = $('#alias');
  function showAliases() {
    const list = search.aliases(current.row.id);
    $('#aliases').replaceChildren(...list.map(text => {
      const button = tagButton(text, 'Remove alias');
      button.title = 'Remove alias';
      button.onclick = () => editAlias(search.removeAlias(current.row.id, text));
      return button;
    }));
  }

  function editAlias({ok, message}) {
    $('#alias-status').textContent = message;
    if (ok) {
      // Keep the preview queue intact if an edited alias affects the current search.
      if (query.value.trim()) refreshOnClose = true;
      alias.value = '';
      showAliases();
    }
    alias.focus({preventScroll:true});
  }
  $('#alias-form').onsubmit = event => {
    event.preventDefault();
    editAlias(search.addAlias(current.row.id, alias.value));
  };

  function showSimilar(item) {
    const suggestions = search.similar(item.row.id, {motion:motion.value, limit:6}).map(entryFor);
    $('#similar').hidden = !suggestions.length && previewItems === results;
    $('#back-to-original').hidden = previewItems === results;
    $('#similar-list').replaceChildren(...suggestions.map(candidate => {
      const {row} = candidate;
      const button = document.createElement('button');
      button.setAttribute('aria-label', 'Preview ' + row.title);
      button.title = row.title + ' · ' + collectionNames[candidate.collection];
      const img = new Image();
      img.alt = '';
      img.draggable = false;
      img.dataset.id = row.id;
      img.src = media.poster(row);
      button.append(img);
      button.onclick = () => {
        inspect(candidate, false, suggestions);
        $('#copy').focus({preventScroll:true});
      };
      return button;
    }));
  }
  $('#back-to-original').onclick = () => {
    inspect(originalPreview);
    $('#copy').focus({preventScroll:true});
  };

  function inspect(item, fallback = false, queue = results) {
    const {row} = item;
    if (queue === results) originalPreview = item;
    previewItems = queue;
    current = item;
    media.showAsset(row);
    $('#detail-title').textContent = row.title;
    $('#position').textContent = (queue === results ? '' : 'Similar · ') + (queue.indexOf(item) + 1) + ' / ' + queue.length;
    $('#prev').disabled = $('#next').disabled = queue.length < 2;
    $('#fallback').hidden = !fallback;
    $('#series').hidden = !multiple;
    $('#series').textContent = collectionNames[item.collection];
    const linked = /^https?:\/\//i.test(row.source || '');
    $('#source').hidden = !linked;
    if (linked) $('#source').href = row.source;
    else $('#source').removeAttribute('href');
    $('#source span').textContent = item.collection === 'hamsters' && row.artist ? 'Original post by @almarts27' : 'View source';
    $('#credit').textContent = row.credit || '';
    $('#credit').hidden = !row.credit;
    setStar($('#detail-star'), item);
    alias.value = '';
    $('#alias-status').textContent = '';
    showAliases();
    showSimilar(item);
    $('#detail-tags').replaceChildren(...[...new Set(row.tags)].map(tag => filterButton(tag, false)));
    if (!dialog.open) dialog.showModal();
    dialog.scrollTop = 0;
  }

  function move(delta) {
    if (previewItems.length < 2) return;
    const index = (previewItems.indexOf(current) + delta + previewItems.length) % previewItems.length;
    inspect(previewItems[index], false, previewItems);
  }

  async function copy(item, still = false) {
    const {row} = item;
    if (dialog.open) $('#fallback').hidden = true;
    let message;
    try {
      message = await media.copy(row, still);
    } catch {
      if (!dialog.open && results.includes(item)) inspect(item, true);
      if (dialog.open && current === item) {
        $('#fallback').textContent = still ? 'Couldn’t copy the still PNG.' : row.animation ?
          'Couldn’t copy the animation. Try Share or Download, or touch and hold the image for copy options.' :
          'Clipboard unavailable. Download the PNG or use your browser’s “Copy image” on the preview.';
        $('#fallback').hidden = false;
      }
      return;
    }
    used(row.id);
    tell(message);
    ReactionCelebration.fire();
  }

  $('#saved').onclick = () => {
    if (!savedOnly) return reset(true);
    savedOnly = false;
    category = '';
    render();
  };
  $('#background').onclick = () => {
    const dark = document.body.classList.toggle('dark');
    $('#background').setAttribute('aria-pressed', String(dark));
  };
  motion.onchange = () => render();
  $('#search-all').onclick = () => {
    // Leaving an uninstalled pack reloads the gallery. Carry the filters across that one navigation.
    if (rows.some(row => row.previewOnly)) {
      history.pushState({reactionSearch:{query:query.value, tags:[...picked], category, motion:motion.value}}, '', '#all');
      location.reload();
    } else location.hash = 'all';
  };
  $('#reset').onclick = () => reset();
  $('#clear').onclick = () => { query.value = ''; render(); query.focus(); };
  query.addEventListener('input', () => render(true, true));
  query.addEventListener('keydown', event => {
    if (event.isComposing || event.defaultPrevented) return;
    if (event.key === 'Enter' && results.length) {
      event.preventDefault();
      copy(results[0]);
    }
    if (event.key === 'ArrowDown' && results.length) {
      event.preventDefault();
      results[0].node.querySelector('.well').focus();
    }
  });
  document.addEventListener('keydown', event => {
    if (event.defaultPrevented || $('dialog[open]:not(#detail)')) return;
    if (event.altKey || event.metaKey || event.ctrlKey || event.isComposing) return;
    if (event.key === 'Escape' && navigation.dismiss()) {
      event.preventDefault();
    } else if (dialog.open) {
      if (event.target === alias) return;
      if (event.key === 'ArrowLeft') move(-1);
      if (event.key === 'ArrowRight') move(1);
    } else if (event.key === '/' && event.target !== query) {
      event.preventDefault();
      query.focus();
      query.select();
    } else if (event.key === 'Escape') {
      event.preventDefault();
      if (query.value || picked.size) {
        query.value = '';
        picked.clear();
        render();
      } else if (category || savedOnly || motion.value !== 'all') reset();
      else query.blur();
    }
  });
  $('#copy').onclick = () => copy(current);
  $('#copy-still').onclick = () => copy(current, true);
  $('#detail-star').onclick = () => toggleStar(current);
  $('#prev').onclick = () => move(-1);
  $('#next').onclick = () => move(1);
  $('#close').onclick = () => dialog.close();
  dialog.addEventListener('close', () => {
    if (dialog.open) return; // A new preview already replaced the one that closed.
    media.clearPreview();
    if (refreshOnClose) {
      refreshOnClose = false;
      render(false);
    }
  });
  library.connect(search, () => {
    for (const item of entries.values()) {
      if (item.node) setStar(item.node.querySelector('.star'), item);
    }
    if (dialog.open) {
      setStar($('#detail-star'), current);
      showAliases();
      refreshOnClose = true;
    } else render(false);
  });
  suggestions = ReactionSuggestions.attach({
    query, getResults:() => results, imageUrl:media.poster,
    chooseTerm:text => { query.value = text; render(); query.focus({preventScroll:true}); },
    chooseReaction:item => inspect(item),
  });
  ReactionSheet.attach({dialog, move, grid, itemFor, copy, inspect, toggleStar});
  const categoryPreview = ReactionCategories.attach({
    list, imageUrl:media.poster,
    getRows:category => ordered(search.find({...getFilters(), category}).rows).map(item => item.row),
  });
  const motionEffects = ReactionMotion.attach({grid});
  const shortcuts = ReactionShortcuts.attach();
  for (const panel of [dialog, shortcuts]) panel.addEventListener('click', closeOnBackdrop);
  const resume = history.state?.reactionSearch;
  if (collection === 'all' && resume) {
    history.replaceState(null, '');
    query.value = resume.query;
    for (const tag of resume.tags) picked.add(tag);
    if (categories.has(resume.category)) category = resume.category;
    motion.value = resume.motion;
  }
  render(false);
}

startGallery().finally(ReactionMascot.ready);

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

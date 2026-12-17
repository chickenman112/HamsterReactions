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

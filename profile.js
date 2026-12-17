// Device-local library controls shared by Pages, the local server and the
// single-file download. No account or network request is needed to add images.
const ReactionLibrary = (() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const recentKey = 'hamster-reactions.recent.v1';

  function downloadPreferences(favorites, recent, search, catalog) {
    const ids = new Set(catalog.filter(row => ['goobers', 'hamsters'].includes(row.collection || 'hamsters'))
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

  async function open() {
    const dialog = $('library'), status = $('library-status'), form = $('library-form');
    let rows = [], recent = [];
    try {
      const stored = JSON.parse(localStorage.getItem(recentKey));
      if (Array.isArray(stored)) recent = stored.slice(0, 36);
    } catch { /* The active tab can still remember picks. */ }
    try { rows = await BrowserPacks.list(); }
    catch (error) {
      status.textContent = error.message;
      form.hidden = true;
    }
    $('library-button').onclick = () => dialog.showModal();
    $('library-close').onclick = () => dialog.close();
    const collections = new Map(rows.map(row => [row.collection, row.collectionName]));
    $('my-packs').hidden = !collections.size;
    for (const [slug, name] of collections) {
      const row = document.createElement('div');
      row.className = 'pack-row';
      const link = document.createElement('a');
      link.href = '#' + slug;
      link.textContent = name;
      link.onclick = () => dialog.close();
      const remove = document.createElement('button');
      remove.textContent = 'Remove';
      remove.setAttribute('aria-label', 'Remove ' + name);
      remove.onclick = async () => {
        if (!confirm('Remove “' + name + '” from this browser? Your original files will stay where they are.')) return;
        try {
          await BrowserPacks.remove(slug);
          if (location.hash === link.hash) history.replaceState(null, '', '#all');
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
    return {
      rows,
      connect(search, favorites, catalog) {
        $('phone-save').onclick = () => downloadPreferences(favorites, recent, search, catalog);
      },
      remember(id) {
        recent = [id, ...recent.filter(key => key !== id)].slice(0, 36);
        try { localStorage.setItem(recentKey, JSON.stringify(recent)); } catch { /* Session only. */ }
      },
    };
  }
  return {open};
})();

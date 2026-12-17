// Only the small public index ships with the default page. Catalog scripts also
// work in a checkout opened via file://, where browsers can block JSON fetches.
const PublicPacks = (() => {
  'use strict';
  const key = 'hamster-reactions.public-packs.v1';
  const info = new Map((window.REACTION_PACKS || []).map(pack => [pack.id, pack]));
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
      script.src = 'packs/' + pack.id + '/catalog.js';
      script.onerror = () => resolve(null);
      script.onload = () => {
        const rows = packRows[pack.id];
        resolve(Array.isArray(rows) && rows.length + pack.shared.length === pack.count ? rows : null);
      };
      document.head.append(script);
    });
  }

  async function open(core) {
    const enabled = selected();
    const previewId = () => info.has(current()) && !enabled.has(current()) ? current() : '';
    const preview = previewId();
    const requested = [...info.values()].filter(p => enabled.has(p.id) || preview === p.id);
    const data = await Promise.all(requested.map(load));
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
        catalog.set(row.id, {...row, collection:pack.id, collectionName:pack.name, publicPack:true,
          scene:true, preserve:true, original:{file, width, height}, previewOnly:pack.id === preview});
      }
      for (const id of pack.shared) {
        const row = catalog.get(id);
        catalog.set(id, {...row, alsoIn:[...(row.alsoIn || []), pack.id]});
      }
    });

    function toggle(pack, status) {
      const ids = selected();
      const adding = !enabled.has(pack.id);
      if (adding) ids.add(pack.id);
      else ids.delete(pack.id);
      try { localStorage.setItem(key, JSON.stringify([...ids])); }
      catch {
        status.textContent = 'This browser could not save your selection. You can still preview packs.';
        return;
      }
      // Leave stars and nicknames intact when a pack is removed.
      if (adding && current() !== pack.id) history.replaceState(null, '', '#' + pack.id);
      if (!adding && current() === pack.id) history.replaceState(null, '', '#all');
      location.reload();
    }

    function showCards() {
      if (!info.size || $('pack-cards').childElementCount) return;
      $('public-packs').hidden = false;
      for (const pack of info.values()) {
        const card = document.createElement('div');
        card.className = 'public-card';
        const link = document.createElement('a');
        link.href = '#' + pack.id;
        link.onclick = () => $('library').close();
        const image = new Image();
        image.alt = '';
        image.src = pack.cover;
        const title = document.createElement('strong');
        title.textContent = pack.name;
        const count = document.createElement('span');
        count.textContent = pack.count + ' reactions';
        link.append(image, title, count);
        const action = document.createElement('button');
        action.type = 'button';
        action.textContent = enabled.has(pack.id) ? 'Remove' : '+ Add';
        action.dataset.added = enabled.has(pack.id);
        action.setAttribute('aria-label', (enabled.has(pack.id) ? 'Remove ' : 'Add ') + pack.name);
        action.onclick = () => toggle(pack, $('pack-status'));
        const description = document.createElement('span');
        description.textContent = pack.description;
        const links = document.createElement('div');
        const browse = document.createElement('a');
        browse.href = link.href;
        browse.textContent = enabled.has(pack.id) ? 'Open' : 'Preview';
        browse.setAttribute('aria-label', browse.textContent + ' ' + pack.name);
        browse.onclick = link.onclick;
        links.append(browse);
        if (location.protocol !== 'file:') {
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

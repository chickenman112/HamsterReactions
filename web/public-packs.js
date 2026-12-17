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

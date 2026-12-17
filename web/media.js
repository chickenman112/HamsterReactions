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

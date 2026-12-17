'use strict';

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
  const library = await ReactionLibrary.open(selectCollection);
  const {catalog:rows, favorites} = library;
  const imageUrl = asset => asset.url || asset.data || asset.file;
  const versionKey = 'hamster-reactions.version.v1';
  let version = 'transparent';
  try {
    if (localStorage.getItem(versionKey) === 'original') version = 'original';
  } catch { /* Use transparent images when storage is unavailable. */ }

  const search = ReactionSearch.createSearch(rows, {storageKey:library.preferenceKey});
  const collectionNames = {...search.collectionNames, all:'All together'};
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
  const activeAsset = row => version === 'original' && !row.scene && row.original ? row.original : row;
  const motionAsset = row => activeAsset(row).animation ? activeAsset(row) : row;
  const localFile = row => location.protocol === 'file:' && !row.animation.data && !row.animation.url;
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
    load: (row, signal) => localFile(motionAsset(row))
      ? {url:motionAsset(row).animation.file} : originals.get(row, signal),
    poster: row => imageUrl(activeAsset(row)),
  });
  const entryFor = row => entries.get(row.id);
  let category = '', savedOnly = false, results = [], current = null, toastTimer, suggestions;
  const picked = new Set();

  // Keep menu counts and artwork independent of the current search.
  const available = search.collections;
  const groups = Object.fromEntries(available.map(name => [name, []]));
  groups.all = rows.filter(row => !row.previewOnly);
  for (const {row, collection} of entries.values()) {
    groups[collection].push(row);
    for (const name of row.alsoIn || []) groups[name]?.push(row);
  }
  const multiple = available.length > 1;
  const choices = multiple ? [...available, 'all'] : available;
  const landing = available.includes('hamsters') ? 'hamsters' : available[0] || 'hamsters';
  const fromHash = () => {
    const key = location.hash.slice(1).split('?')[0].toLowerCase();
    return choices.includes(key) ? key : landing;
  };
  let collection = fromHash();
  const portraits = Object.fromEntries(available.map(name => {
    const pool = groups[name];
    const cover = name === 'hamsters' ? pool.find(row => row.id === 'heart-eyes')
      : pool.find(row => row.file === library.packs.info.get(name)?.cover) || pool.find(row => !row.scene);
    return [name, cover || pool[0]];
  }));
  const menu = $('#collections'), switcher = $('#switch');
  function drawLogo(container, key) {
    container.className = 'logo ' + key;
    container.replaceChildren();
    if (key === 'all' && available.length >= 3) container.classList.add('trio');
    for (const kind of key === 'all' ? available.slice(0, 3) : [key]) {
      if (!portraits[kind]) continue;
      const img = new Image();
      img.alt = '';
      img.src = imageUrl(portraits[kind]);
      container.append(img);
    }
  }
  function showBrand(key) {
    const brand = $('.brand');
    if (brand.dataset.view === key) return;
    brand.dataset.view = key;
    document.documentElement.dataset.collection = key;
    library.packs.banner(key);
    flair.syncBanner();
    const title = key === 'hamsters' ? 'Hamster Reactions' : collectionNames[key];
    $('#collection-title').textContent = title;
    if (multiple) switcher.setAttribute('aria-label', title + ' · Change collection');
    document.title = key === 'goobers' || key === 'all' ? 'Goofy Goobers & Hamster Reactions · Reaction Picker' : title + ' · Reaction Picker';
    if (key === 'goobers') {
      $('.byline').textContent = 'Supplied & community art';
    } else if (key === 'chickens') {
      $('.byline').textContent = 'Private Discord emotes';
    } else if (groups[key][0]?.publicPack || library.packs.info.has(key)) {
      $('.byline').textContent = 'Community reactions';
    } else if (key !== 'hamsters' && key !== 'all') {
      $('.byline').textContent = groups[key][0].browserPack ? 'Saved in this browser' : 'Local collection';
    } else {
      const artist = document.createElement('a');
      artist.textContent = '@almarts27';
      artist.href = 'https://www.instagram.com/almarts27/';
      artist.target = '_blank';
      artist.rel = 'noopener noreferrer';
      $('.byline').replaceChildren(key === 'all' ? 'Hamsters by ' : 'Hamster by ', artist);
    }
    for (const link of menu.children) link.setAttribute('aria-current', String(link.hash === '#' + key));
    drawLogo($('#mascot'), key);
    animate($('#mascot'), [{transform:'rotate(-14deg) scale(.8)'}, {transform:'rotate(7deg) scale(1.1)'}, {transform:'none'}], 390);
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
    if (library.packs.needsReload()) {
      location.reload();
      return;
    }
    if (dialog.open) dialog.close();
    setMenu(false);
    collection = fromHash();
    if (sampleQuery() !== null) query.value = sampleQuery();
    if (category && !search.find({collection, category}).rows.length) category = '';
    savedOnly = false;
    render();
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
        const img = new Image();
        img.alt = '';
        img.loading = 'lazy';
        img.src = imageUrl(row);
        samples.append(img);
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
    if (library.packs.info.size) {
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
    const y = Math.max(0, Math.min(scrollY, document.documentElement.scrollHeight - innerHeight));
    if (phone.matches && y > 88 && Math.abs(y - lastScroll) < 12) return;
    bar.classList.toggle('compact', phone.matches && y > 88 && y > lastScroll);
    lastScroll = y;
  }
  window.addEventListener('scroll', compactHeader, {passive:true});
  phone.addEventListener('change', compactHeader);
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
    preview?.controller.abort();
    preview = null;
    ReactionFiles.clearDrag($('#large'));
    $('#large').onload = null;
    $('#large').removeAttribute('src');
    $('#download').removeAttribute('href');
    $('#share').hidden = true;
  }
  async function showAnimation(row) {
    const controller = new AbortController();
    preview = {controller};
    try {
      const {file, url} = await originals.get(row, controller.signal);
      if (controller.signal.aborted) return;
      preview.file = file;
      $('#large').src = url;
      ReactionFiles.draggable($('#large'), row, originals, used);
      $('#download').href = url;
      $('#share').hidden = !ReactionFiles.canShare(file);
    } catch {
      if (!controller.signal.aborted) $('#scene-notice').textContent =
        'Animation unavailable. Check your connection or reopen the gallery.';
    }
  }
  async function prepareShare(row, asset) {
    if (!navigator.share || !navigator.canShare || (location.protocol === 'file:' && !asset.data && !asset.url)) return;
    const controller = new AbortController();
    preview = {controller};
    try {
      const response = await fetch(imageUrl(asset), {signal:controller.signal, mode:'same-origin'});
      if (!response.ok) return;
      const blob = await response.blob();
      if (controller.signal.aborted || blob.type !== 'image/png') return;
      const file = new File([blob], filename(row, asset), {type:blob.type});
      if (!ReactionFiles.canShare(file)) return;
      preview.file = file;
      $('#share').hidden = false;
    } catch { /* The PNG still has copy and download actions. */ }
  }
  function showAsset(row) {
    clearPreview();
    const asset = activeAsset(row);
    const displayed = motionAsset(row).animation || asset;
    const kind = row.animation && ReactionFiles.format(row);
    $('#copy span').textContent = 'Copy ' + (kind || 'PNG');
    $('#copy-still').hidden = !kind;
    $('#share').textContent = kind ? 'Share ' + kind : 'Share';
    $('#download span').textContent = kind ? 'Download ' + kind : 'Download';
    $('#large').alt = row.title + (row.animation ? ' · Animated' :
      row.scene ? (row.preserve ? ' · Original' : ' · Full scene') : ' · ' + version);
    $('.preview').classList.toggle('scene', !!row.scene);
    $('#scene-notice').hidden = !row.animation && (!row.scene || (row.collection && row.collection !== 'goobers' && row.collection !== 'hamsters'));
    $('#scene-notice').textContent = row.animation ? ReactionFiles.guidance(row, launcherCopy(row)) : row.preserve
      ? 'Both modes keep the original to preserve the drawing.'
      : 'Background kept in both modes.';
    const describe = (width, height) => {
      $('#meta').textContent = [row.category, width && height ? width + ' × ' + height : '', kind || format(displayed)].filter(Boolean).join(' · ');
    };
    // The downloadable animation can have a different crop or resolution from its PNG.
    if (kind) {
      describe();
      $('#large').onload = event => describe(event.target.naturalWidth, event.target.naturalHeight);
    } else describe(asset.width, asset.height);
    if (row.animation && !localFile(motionAsset(row))) showAnimation(row);
    else {
      $('#large').src = $('#download').href = imageUrl(displayed);
      if (!kind) prepareShare(row, asset);
    }
    $('#download').download = filename(row, displayed);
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
      if (!row.animation) image.src = imageUrl(activeAsset(row));
      else if (row.original?.animation) playback.refresh(image);
    }
    if (dialog.open) {
      if (!current.row.scene) showAsset(current.row);
      for (const img of $('#similar-list').querySelectorAll('img')) {
        img.src = imageUrl(activeAsset(entries.get(img.dataset.id).row));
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

  function makeTile(item) {
    const {row} = item;
    const node = $('#tile').content.firstElementChild.cloneNode(true);
    if (!row.animation) node.querySelector('img').src = imageUrl(activeAsset(row));
    node.classList.toggle('scene', !!row.scene);
    const badge = node.querySelector('.scene-badge');
    badge.hidden = !row.animation && (!row.scene || !['goobers', 'hamsters'].includes(item.collection));
    if (!badge.hidden) {
      const kind = row.animation ? 'play' : row.preserve ? 'original' : 'scene';
      badge.dataset.kind = kind;
      badge.innerHTML = '<svg aria-hidden="true"><use href="#i-' + kind + '"/></svg>';
      badge.append(row.animation ? ReactionFiles.format(row) : row.preserve ? 'Original' : 'Full scene');
    }
    if (row.animation) {
      if (!localFile(row)) ReactionFiles.draggable(node.querySelector('img'), row, originals, used);
      node.querySelector('.copy-hint').lastChild.textContent = 'Copy ' + ReactionFiles.format(row);
      node.querySelector('.well').setAttribute('aria-description', 'Copy the animation. Open details to share, download or copy a still PNG.');
    } else if (row.scene && !badge.hidden) {
      node.querySelector('.well').setAttribute('aria-description', 'Background kept in both modes.');
    }
    node.querySelector('.well').setAttribute('aria-label', 'Copy ' + (row.animation ? ReactionFiles.format(row) + ' of ' : '') + row.title);
    node.querySelector('.details span').textContent = row.title;
    node.querySelector('.details').setAttribute('aria-label', 'Details for ' + row.title);
    setStar(node.querySelector('.star'), item);
    node.addEventListener('click', event => {
      const action = event.target.closest('button')?.dataset.act;
      if (action === 'copy') copy(item);
      if (action === 'star') toggleStar(item);
      if (action === 'details') inspect(item);
    });
    node.addEventListener('keydown', event => {
      if (!event.target.matches('.well') || !event.key.startsWith('Arrow')) return;
      const columns = getComputedStyle(grid).gridTemplateColumns.split(' ').length;
      const delta = {ArrowRight:1, ArrowLeft:-1, ArrowUp:-columns, ArrowDown:columns}[event.key];
      const next = results.indexOf(item) + delta;
      event.preventDefault();
      if (next < 0 && event.key === 'ArrowUp') query.focus();
      else results[next]?.node.querySelector('.well').focus();
    });
    return node;
  }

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

  function tagButton(tag, removable) {
    const button = document.createElement('button');
    button.className = 'tag';
    button.textContent = tag;
    if (removable) {
      button.insertAdjacentHTML('beforeend','<svg aria-hidden="true"><use href="#i-x"/></svg>');
      button.setAttribute('aria-label', 'Remove filter ' + tag);
    } else {
      button.setAttribute('aria-pressed', String(picked.has(tag)));
      button.title = picked.has(tag) ? 'Remove filter' : 'Filter by this tag';
    }
    button.addEventListener('click', () => {
      if (picked.has(tag)) picked.delete(tag);
      else picked.add(tag);
      if (dialog.open) dialog.close();
      render();
      query.focus({preventScroll:true});
    });
    return button;
  }

  function reset() {
    category = '';
    savedOnly = false;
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
      img.src = imageUrl(activeAsset(row));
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
    const broad = search.find({collection:filters.collection, ids:filters.ids});
    for (const [name, count] of broad.counts) {
      if (options.size >= 3) break;
      if (count && name !== 'Examples') add(name, {query:'', category:name, tags:[], motion:'all'});
    }
    alternatives.hidden = !options.size;
    alternatives.append(...options.values());
  }

  function getFilters() {
    return {collection:multiple && savedOnly ? 'all' : collection, query:query.value,
      tags:picked, category, motion:motion.value, ids:savedOnly ? favorites : undefined};
  }

  function render(scroll = true, editingQuery = false) {
    if (!editingQuery) suggestions?.close();
    categoryPreview.close();
    const filters = getFilters(), scope = filters.collection;
    motionEffects.before(filters);
    showBrand(scope);
    const matches = search.find(filters);
    results = matches.rows.map(entryFor);
    // Preserve search relevance and favorites order unless explicitly shuffled.
    const term = query.value.trim();
    const view = JSON.stringify([scope, savedOnly, term]);
    if (shuffledView !== view) shuffledView = null;
    if ((!savedOnly && !term) || shuffledView) results.sort((a, b) => a.order - b.order);
    shuffleButton.disabled = results.length < 2;
    shuffleButton.onclick = () => {
      shuffle(results, true);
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
    if (changedCategory) revealCategory();
    updateArrows();
    $('#saved').setAttribute('aria-pressed', String(savedOnly));
    $('#saved-count').textContent = favorites.size;
    const filtered = query.value.trim() || picked.size || motion.value !== 'all';
    $('#view').textContent = savedOnly ? (multiple && !filtered && !category ? 'All favorites' : 'Favorites') :
      category || (filtered ? 'Results' : 'All reactions');
    $('#total').textContent = results.length;
    $('#clear').hidden = !query.value;
    $('kbd').hidden = !!query.value;
    $('#filters').hidden = !picked.size;
    $('#filters').replaceChildren(...[...picked].map(tag => tagButton(tag, true)));
    if (picked.size) {
      const clear = document.createElement('button');
      clear.className = 'reset';
      clear.textContent = 'Clear tags';
      clear.onclick = () => { picked.clear(); render(); query.focus(); };
      $('#filters').append(clear);
    }
    grid.replaceChildren(...results.map(item => item.node ||= makeTile(item)));
    playback.reset();
    for (const {node, row} of results) {
      if (row.animation) playback.watch(node.querySelector('img'), row);
    }
    $('#empty').hidden = results.length > 0;
    if (!results.length) showEmpty(filters, matches);
    if (scroll) window.scrollTo(0, 0);
    ReactionMascot.update({collection:scope, category});
    motionEffects.after(filters);
  }

  let previewItems = [], originalPreview = null, refreshOnClose = false;
  const alias = $('#alias');
  function showAliases() {
    const list = search.aliases(current.row.id);
    $('#aliases').replaceChildren(...list.map(text => {
      const button = document.createElement('button');
      button.className = 'tag';
      button.type = 'button';
      button.textContent = text;
      button.insertAdjacentHTML('beforeend', '<svg aria-hidden="true"><use href="#i-x"/></svg>');
      button.setAttribute('aria-label', 'Remove alias ' + text);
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
      img.src = imageUrl(activeAsset(row));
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
    showAsset(row);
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
    $('#detail-tags').replaceChildren(...[...new Set(row.tags)].map(tag => tagButton(tag, false)));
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
    const asset = activeAsset(row);
    if (dialog.open) $('#fallback').hidden = true;
    let message;
    try {
      if (row.animation && !still) {
        if (launcherCopy(row)) {
          const headers = {'X-Reaction-Clipboard':window.REACTION_CLIPBOARD, 'X-Reaction-ID':row.id};
          if (motionAsset(row) === row.original) headers['X-Reaction-Version'] = 'original';
          const response = await fetch('/copy-animation', {method:'POST', mode:'same-origin', headers});
          if (response.status !== 204) throw Error('File copy unavailable');
          message = 'Copied ' + ReactionFiles.format(row) + ' file';
        } else message = await ReactionFiles.copy(row, originals);
      } else {
        // Enqueue the write within the click gesture, while the PNG is loading.
        if (!navigator.clipboard?.write || !window.ClipboardItem ||
            (location.protocol === 'file:' && !asset.data && !asset.url)) throw new Error('Clipboard unavailable');
        const blob = fetch(imageUrl(asset)).then(response => {
          if (!response.ok || response.headers.get('content-type')?.split(';')[0] !== 'image/png') throw new Error('PNG unavailable');
          return response.blob();
        });
        blob.catch(() => {});
        await navigator.clipboard.write([new ClipboardItem({'image/png':blob})]);
        message = still ? 'Copied Still PNG' : 'Copied “' + row.title + '”';
      }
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
    savedOnly = !savedOnly;
    category = '';
    if (savedOnly) {
      query.value = '';
      motion.value = 'all';
      picked.clear();
    }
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
  $('#reset').onclick = reset;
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
    if (!guide.hidden && event.key === 'Escape') {
      event.preventDefault();
      showGuide(false);
      howTo.focus({preventScroll:true});
    } else if (!menu.hidden && event.key === 'Escape') {
      event.preventDefault();
      setMenu(false);
      switcher.focus();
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
  $('#share').onclick = async () => {
    const item = current, file = preview?.file;
    if (!file) return;
    try {
      await navigator.share({files:[file]});
      used(item.row.id);
    } catch (error) {
      if (error.name !== 'AbortError') tell('Couldn’t share. Download the file and attach it.');
    }
  };
  $('#download').onclick = () => used(current.row.id);
  $('#detail-star').onclick = () => toggleStar(current);
  $('#prev').onclick = () => move(-1);
  $('#next').onclick = () => move(1);
  $('#close').onclick = () => dialog.close();
  dialog.addEventListener('close', () => {
    clearPreview();
    if (refreshOnClose) {
      refreshOnClose = false;
      render(false);
    }
  });
  let dragged = null;
  document.addEventListener('dragstart', event => {
    if (!event.target.matches('.well img') || !event.dataTransfer) return;
    const tile = event.target.closest('.tile');
    const item = tile ? results.find(entry => entry.node === tile) : current;
    if (!item || item.row.animation) return;
    const asset = activeAsset(item.row);
    event.dataTransfer.setData('DownloadURL', 'image/png:' + filename(item.row, asset) + ':' + event.target.src);
    dragged = item.row.id;
  });
  document.addEventListener('dragend', event => {
    if (dragged && event.dataTransfer && event.dataTransfer.dropEffect !== 'none') used(dragged);
    dragged = null;
  });
  dialog.addEventListener('click', event => {
    if (event.target !== dialog) return;
    const box = dialog.getBoundingClientRect();
    if (event.clientX < box.left || event.clientX > box.right ||
        event.clientY < box.top || event.clientY > box.bottom) dialog.close();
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
    query, getResults:() => results, imageUrl:row => imageUrl(activeAsset(row)),
    chooseTerm:text => { query.value = text; render(); query.focus({preventScroll:true}); },
    chooseReaction:item => inspect(item),
  });
  const itemFor = tile => results.find(item => item.node === tile);
  ReactionSheet.attach({dialog, move, grid, itemFor, copy, inspect, toggleStar});
  const categoryPreview = ReactionCategories.attach({
    list, search, getFilters, imageUrl:row => imageUrl(activeAsset(row))
  });
  const motionEffects = ReactionMotion.attach({grid});
  const flair = ReactionFlair.attach(grid);
  ReactionShortcuts.attach();
  const resume = history.state?.reactionSearch;
  if (collection === 'all' && resume) {
    history.replaceState(null, '');
    query.value = resume.query;
    for (const tag of resume.tags) picked.add(tag);
    if (categories.has(resume.category)) category = resume.category;
    motion.value = resume.motion;
  }
  syncVersion();
  render(false);
}

startGallery().finally(ReactionMascot.ready);

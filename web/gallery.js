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

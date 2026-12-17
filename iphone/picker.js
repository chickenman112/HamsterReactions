// The same picker runs inside Scriptable and as a file-only preview of the pack.
(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const rows = window.REACTIONS;
  const byId = new Map(rows.map(row => [row.id, row]));
  const search = ReactionSearch.createSearch(rows);
  const sheet = $('sheet'), input = $('query'), grid = $('results');
  let favorites = new Set(), recent = [], scope = '', animated = false;
  let results = [], shown = 0, timer, updated, pending = null, native = false;
  const animationFormat = row => row.animation && (row.animation.file.endsWith('.gif') ? 'GIF' : 'WebP');
  const hasMotion = rows.some(row => row.animation);
  $('motion').hidden = !hasMotion;
  if (rows.some(row => row.animation?.file.endsWith('.webp'))) $('motion').textContent = 'Animated';

  function image(src) {
    const img = new Image();
    img.alt = '';
    img.src = src;
    return img;
  }
  for (const name of search.collections) {
    $('collection').add(new Option(search.collectionNames[name], name));
    if ($('portraits').childElementCount >= 3) continue;
    const portrait = name === 'hamsters' ? byId.get('heart-eyes') :
      rows.find(row => row.collection === name && !row.scene);
    $('portraits').append(image((portrait || rows.find(row => row.collection === name)).file));
  }
  if (search.collections.length === 1) {
    const [name] = search.collections;
    document.querySelector('.collection').hidden = true;
    document.querySelector('h1').textContent = document.title = search.collectionNames[name];
  }

  // WebKit may preload lazy images several screens away. Only give visible
  // animations a source, and release their decoders when the grid is covered.
  const visible = new Set();
  function play(img) {
    if (document.hidden || sheet.open) img.removeAttribute('src');
    else img.src = img.dataset.animation;
  }
  const observer = window.IntersectionObserver && new IntersectionObserver(entries => {
    for (const { target, isIntersecting } of entries) {
      if (!target.isConnected) continue;
      if (isIntersecting) {
        visible.add(target);
        play(target);
      } else {
        visible.delete(target);
        target.removeAttribute('src');
      }
    }
  });
  document.addEventListener('visibilitychange', () => visible.forEach(play));

  function tell(text) {
    const toast = $('toast');
    clearTimeout(timer);
    toast.textContent = text;
    toast.hidden = false;
    timer = setTimeout(() => { toast.hidden = true; }, 3200);
  }

  function show(title, text, actions, src) {
    input.blur();
    pending = null;
    $('heading').textContent = title;
    $('description').textContent = text;
    $('preview').hidden = !src;
    $('preview').alt = src ? title : '';
    if (src) $('preview').src = src;
    else $('preview').removeAttribute('src');
    $('actions').replaceChildren();
    for (const [label, action] of actions) {
      const button = document.createElement('button');
      button.textContent = label;
      button.onclick = action;
      $('actions').append(button);
    }
    if (!sheet.open) {
      sheet.showModal();
      visible.forEach(play);
    }
  }
  $('close').onclick = () => sheet.close();
  $('preview').onerror = () => {
    if (!/\.(gif|webp)$/.test($('preview').getAttribute('src'))) return;
    $('preview').hidden = true;
    $('description').textContent = 'Animation preview unavailable. Check the original file in your offline pack.';
  };
  sheet.onclose = () => {
    if (sheet.open) return;
    pending = null;
    $('preview').removeAttribute('src');
    visible.forEach(play);
  };

  // Scriptable can present another native sheet once this web view is dismissed.
  function queue(action, label, file) {
    if (!native) {
      show('Open Reactions in Scriptable', 'Use the iPhone setup steps in Setup.txt for sharing and importing preferences.', []);
      return;
    }
    show('Tap Done in Scriptable', 'Use Done at the top of the screen to ' + label + '.', [
      ['Cancel', () => sheet.close()]
    ]);
    pending = { action, file };
  }
  $('sync').onclick = () => {
    const status = updated ? 'Last saved ' + new Date(updated).toLocaleString() + '. ' : '';
    show('Sync with your gallery', status + 'Open My library in the gallery, select the iPhone tab and choose Save for iPhone. Import reaction-preferences.json here to replace favorites and aliases and add recent picks.', [
      ['Import from Files', () => queue('import', 'choose reaction-preferences.json')],
      ['Refresh favorites from notebook', () => queue('refresh', 'open your notebook')]
    ]);
  };

  function copied(id, error) {
    if (error) {
      show('Couldn’t copy', 'Touch and hold the full image to copy it, or check the offline pack.', [], byId.get(id).file);
      return;
    }
    search.use(id);
    recent = [id, ...recent.filter(key => key !== id)].slice(0, 36);
    tell('Copied PNG · Return to chat and paste');
    ReactionCelebration.fire();
  }
  function copy(row) {
    input.blur();
    if (sheet.open) sheet.close();
    if (native) {
      // The host intercepts this navigation synchronously. Only a catalog ID crosses the bridge.
      location.href = 'reactions://copy/' + row.id;
    } else {
      show(row.title, 'Copy this full-size image from the image menu. Open Reactions in Scriptable for one-tap copying.', [], row.file);
    }
  }
  function select(row) {
    if (!row.animation) return copy(row);
    const file = row.animation.file;
    const format = animationFormat(row);
    const actions = [];
    if (native) {
      actions.push(['Share ' + format, () => queue('share', 'share the original ' + format, file)]);
      if (format === 'GIF') {
        actions.push(['Compose in Messages', () => queue('message', 'open Messages with the GIF attached', file)]);
      }
    }
    actions.push(['Copy Still PNG', () => copy(row)]);
    const hint = native ? 'Share the original file to keep it moving.' : 'Open in Scriptable to share the original file.';
    show(row.title, hint + ' Touch and hold the animation to try Copy if available. Some apps paste a still.', actions, file);
  }

  function tag(tile, className, text) {
    const span = document.createElement('span');
    span.className = className;
    span.textContent = text;
    tile.append(span);
  }
  function more() {
    const page = document.createDocumentFragment();
    const selected = $('collection').value;
    for (const row of results.slice(shown, shown + 36)) {
      const tile = document.createElement('button');
      tile.className = 'tile';
      const format = animationFormat(row);
      tile.setAttribute('aria-label', (format ? 'Preview animated ' + format + ' ' : 'Copy ') + row.title +
        ' · ' + search.collectionNames[selected === 'all' ? row.collection : selected]);
      const img = new Image();
      img.alt = '';
      img.loading = 'lazy';
      if (row.animation && observer) {
        img.dataset.animation = row.animation.file;
        observer.observe(img);
      } else img.src = row.animation?.file || row.file;
      tile.append(img);
      tag(tile, 'title', row.title);
      if (format) tag(tile, 'badge', format);
      if (favorites.has(row.id)) tag(tile, 'mark', '★');
      tile.onclick = () => select(row);
      page.append(tile);
    }
    shown += page.childElementCount;
    grid.append(page);
    $('more').hidden = shown >= results.length;
  }
  function render() {
    const collection = $('collection').value;
    const query = input.value.trim();
    const ids = scope === 'favorites' ? favorites : scope === 'recent' ? new Set(recent) : null;
    const motion = animated ? 'animated' : 'all';
    results = search.find({ collection, query, ids, motion }).rows;
    if (!query) {
      // Promote saved and recent picks once, retaining the interleaved order below them.
      const priority = new Set(scope === 'recent' ? recent : [...favorites, ...recent]);
      const available = new Set(results.map(row => row.id));
      const first = [...priority].filter(id => available.has(id)).map(id => byId.get(id));
      results = first.concat(results.filter(row => !priority.has(row.id)));
    }
    $('count').textContent = results.length.toLocaleString() + (results.length === 1 ? ' reaction' : ' reactions');
    $('hint').textContent = !native ? 'Offline preview' : animated ? 'Tap to preview' :
      hasMotion ? 'Tap to copy or share' : 'Tap to copy';
    $('empty').hidden = results.length > 0;
    $('empty').textContent = scope === 'favorites' && !favorites.size ? 'Tap Sync to import your gallery favorites.' :
      scope === 'recent' && !recent.length ? 'Your last 36 picks will appear here.' :
      'No matches. Try fewer words or clear a filter.';
    observer?.disconnect();
    visible.clear();
    grid.replaceChildren();
    shown = 0;
    more();
    window.scrollTo(0, 0);
  }
  $('more').onclick = more;
  $('collection').onchange = event => {
    const name = event.target.value;
    $('label').textContent = name === 'all' ? 'All' : name === 'goobers' ? 'Goobers' : search.collectionNames[name];
    render();
  };
  for (const id of ['favorites', 'recent', 'motion']) {
    $(id).onclick = () => {
      if (id === 'motion') animated = !animated;
      else scope = scope === id ? '' : id;
      for (const key of ['favorites', 'recent']) $(key).setAttribute('aria-pressed', String(scope === key));
      $('motion').setAttribute('aria-pressed', String(animated));
      render();
    };
  }
  input.oninput = render;
  input.onkeydown = event => { if (event.key === 'Enter') input.blur(); };

  window.picker = {
    start(state) {
      native = true;
      updated = state.updated;
      favorites = new Set(state.favorites.filter(id => byId.has(id)));
      recent = state.recent.filter(id => byId.has(id));
      for (const [id, names] of Object.entries(state.aliases)) {
        for (const name of names) search.addAlias(id, name);
      }
      render();
      if (state.saved) tell('Synced · ' + favorites.size + (favorites.size === 1 ? ' favorite' : ' favorites') + ' in this pack');
    },
    copied,
    next: () => sheet.open ? pending : null,
  };
  render();
})();

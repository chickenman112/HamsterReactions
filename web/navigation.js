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

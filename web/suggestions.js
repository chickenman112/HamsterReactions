// Keep suggestions inside the current search scope. Use the ranked results
// (including personal aliases), never a parallel index or a remote service.
const ReactionSuggestions = (() => {
  'use strict';

  // Broad provenance labels crowd out useful completions like "sad" and "smile".
  const credits = new Set(['artist post', 'almarts27', 'community', 'supplied', 'sheet one',
    'sheet two', 'first sheet', 'second sheet', 'reference', 'collage', 'little guy',
    'reaction', 'goober', 'goofy goober', 'hamster', 'doodle']);

  function termsFor(items, value, limit) {
    const query = value.trim().toLowerCase();
    const tags = new Map(), moods = new Map();
    // A short sample from the top of the results keeps this bounded on each
    // keystroke. Every offered term belongs to at least one visible result.
    for (const {row} of items.slice(0, 96)) {
      const mood = row.category.toLowerCase();
      if (mood !== query) {
        const stat = moods.get(mood) || {label:row.category, count:0};
        stat.count++;
        moods.set(mood, stat);
      }
      if (!query) continue;
      for (const tag of row.tags) {
        const key = tag.toLowerCase();
        if (key.length > 32 || key === query || !key.startsWith(query) || credits.has(key)) continue;
        tags.set(key, (tags.get(key) || 0) + 1);
      }
    }
    // Finish the word first, then suggest moods matching these reactions.
    const byMood = [...moods.keys()].sort((a,b) => moods.get(b).count - moods.get(a).count);
    const byTag = [...tags.keys()].sort((a,b) => tags.get(b) - tags.get(a));
    const terms = new Map();
    for (const key of [...byMood.filter(mood => mood.startsWith(query)), ...byTag, ...byMood]) {
      const slug = key.replace(/\s+/g, '');
      if (!terms.has(slug)) terms.set(slug, {label:moods.get(key)?.label || key, mood:moods.has(key)});
      if (terms.size === limit) break;
    }
    return [...terms.values()];
  }

  function attach({query, getResults, imageUrl, chooseTerm, chooseReaction}) {
    const panel = document.createElement('div');
    panel.id = 'search-suggestions';
    const list = document.createElement('div');
    list.id = 'suggestion-list';
    list.setAttribute('role', 'listbox');
    list.setAttribute('aria-label', 'Search suggestions');
    const dismiss = document.createElement('button');
    dismiss.type = 'button';
    dismiss.tabIndex = -1;
    dismiss.setAttribute('aria-label', 'Hide suggestions');
    dismiss.title = 'Hide suggestions (Escape)';
    dismiss.innerHTML = '<span>Esc</span><svg aria-hidden="true"><use href="#i-next"/></svg>';
    dismiss.onclick = close;
    panel.append(list, dismiss);
    panel.hidden = true;
    query.parentElement.append(panel);
    query.setAttribute('role', 'combobox');
    query.setAttribute('aria-controls', list.id);
    query.setAttribute('aria-autocomplete', 'list');
    query.setAttribute('aria-expanded', 'false');

    let active = -1, choices = [], composing = false;
    function select(index) {
      if (active >= 0) choices[active].setAttribute('aria-selected', 'false');
      active = index;
      if (index < 0) return query.removeAttribute('aria-activedescendant');
      const option = choices[index];
      option.setAttribute('aria-selected', 'true');
      query.setAttribute('aria-activedescendant', option.id);
    }

    function close() {
      if (panel.hidden) return;
      select(-1);
      choices = [];
      panel.hidden = true;
      list.replaceChildren();
      query.setAttribute('aria-expanded', 'false');
    }

    function option(group, label, apply) {
      const el = document.createElement('div');
      el.id = panel.id + '-' + choices.length;
      el.setAttribute('role', 'option');
      el.setAttribute('aria-selected', 'false');
      el.setAttribute('aria-label', label);
      el.onclick = () => {
        close();
        apply();
      };
      choices.push(el);
      group.append(el);
      return el;
    }

    function show(explicit = false) {
      const items = getResults();
      // With just one or two results the grid itself already fits on a row.
      // Clicking the search field can still reopen suggestions in that case.
      if (document.activeElement !== query || composing || !items.length ||
          (!explicit && (!query.value.trim() || items.length < 3))) return close();
      const width = query.parentElement.clientWidth;
      const terms = termsFor(items, query.value, width < 330 ? 2 : width >= 450 ? 4 : 3);
      const words = document.createElement('div'), previews = document.createElement('div');
      words.className = 'suggest-terms';
      previews.className = 'suggest-previews';
      select(-1);
      choices = [];
      for (const {label, mood} of terms) {
        const el = option(words, 'Search for ' + label, () => chooseTerm(label));
        el.title = 'Search for ' + label;
        const key = label.toLowerCase();
        const icon = mood ? 'i-' + ({replies:'reply', costumes:'costume'}[key] || key) : '';
        if (icon && document.getElementById(icon)) {
          el.innerHTML = '<svg aria-hidden="true"><use/></svg>';
          el.querySelector('use').setAttribute('href', '#' + icon);
        } else el.classList.add('suggest-tag');
        const name = document.createElement('span');
        name.textContent = label;
        el.append(name);
      }
      for (const item of items.slice(0, Math.max(3, Math.min(5, Math.floor(width / 84))))) {
        const el = option(previews, 'Preview ' + item.row.title, () => chooseReaction(item));
        const img = new Image();
        img.src = imageUrl(item.row);
        img.alt = '';
        img.draggable = false;
        const name = document.createElement('span');
        name.textContent = item.row.title;
        el.title = 'Preview ' + item.row.title;
        el.append(img, name);
      }
      if (!terms.length) words.textContent = 'Preview a reaction';
      list.replaceChildren(words, previews);
      panel.hidden = false;
      query.setAttribute('aria-expanded', 'true');
    }

    // Keep DOM focus and the text caret in the combobox while picking a term.
    panel.addEventListener('pointerdown', event => event.preventDefault());
    query.addEventListener('click', () => show(true));
    query.addEventListener('input', () => show());
    query.addEventListener('compositionstart', () => { composing = true; close(); });
    query.addEventListener('compositionend', () => { composing = false; show(); });
    query.addEventListener('blur', close);
    document.addEventListener('pointerdown', event => {
      if (!panel.hidden && !query.parentElement.contains(event.target)) close();
    });
    query.addEventListener('keydown', event => {
      if (event.isComposing || composing || event.ctrlKey || event.altKey || event.metaKey || panel.hidden) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        close();
      } else if (event.key === 'Enter') {
        if (active < 0) return close(); // Gallery Enter still copies the top hit.
        event.preventDefault();
        choices[active].click();
      } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        const next = active + (event.key === 'ArrowDown' ? 1 : -1);
        if (next === choices.length) return close(); // Continue down to the grid.
        event.preventDefault();
        select(next < -1 ? choices.length - 1 : next);
      }
    }, true);
    // Gallery searches scroll to the top automatically. Close only when the
    // user scrolls down to browse the matches instead.
    window.addEventListener('scroll', () => { if (window.scrollY > 0) close(); }, {passive:true});
    return { close };
  }

  return { attach };
})();

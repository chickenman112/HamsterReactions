// Sample the same catalog, preferences and filters as a category click. The
// strip only displays posters, so browsing the sidebar never starts a GIF.
const ReactionCategories = (() => {
  'use strict';

  // Small expression marks in the icons' 24px coordinate system.
  const marks = {
    happy:'M1 0v5M-1.5 2.5h5M22 0v3m-1.5-1.5h3',
    love:'M19 1q1-2 3 0 2-2 3 0 1 2-3 5-4-3-3-5Z',
    sad:'M8 11q-4 5 0 5t0-5Z',
    mad:'M1 9q-4-1-1-4-2-3 2-3m21 7q4-1 1-4 2-3-2-3',
    shocked:'M1 6l-3-3M5 2 4-2m15 4 1-4m3 8 3-3',
    tired:'M13 8h4l-4 4h4m2-10h5l-5 5h5',
    life:'M8 3Q5 0 8-2m5 5q-3-3 0-5',
  };

  function attach({list, search, getFilters, imageUrl}) {
    const preview = document.createElement('div');
    preview.id = 'category-preview';
    preview.hidden = true;
    preview.setAttribute('aria-hidden', 'true');
    preview.innerHTML = '<strong></strong><small></small><div></div>';
    const strip = preview.lastElementChild;
    document.body.append(preview);
    const desktop = matchMedia('(min-width:961px)');
    let active, timer, title, waitingForFocus;

    function close() {
      if (!active) return;
      clearTimeout(timer);
      if (title) active.title = title;
      active = title = null;
      waitingForFocus = false;
      preview.hidden = true;
      strip.replaceChildren();
    }

    function show(button) {
      waitingForFocus = false;
      const bounds = button.getBoundingClientRect(), frame = list.getBoundingClientRect();
      const middle = bounds.top + bounds.height / 2;
      if (middle < frame.top || middle > frame.bottom ||
          document.querySelector('dialog[open], :is(#collections,#quick-guide,#search-suggestions):not([hidden])')) return close();
      const category = button.dataset.category;
      const rows = search.find({...getFilters(), category}).rows;
      if (!rows.length) return close();
      title = button.title;
      button.removeAttribute('title');
      preview.firstElementChild.textContent = category || 'All';
      preview.querySelector('small').textContent = rows.length.toLocaleString();
      for (const row of rows.slice(0, 4)) {
        const poster = new Image();
        poster.alt = '';
        poster.src = imageUrl(row);
        strip.append(poster);
      }
      preview.hidden = false;
      const height = preview.offsetHeight;
      const top = Math.min(innerHeight - height - 10, Math.max(10, middle - height / 2));
      preview.style.left = bounds.right + 12 + 'px';
      preview.style.top = top + 'px';
      preview.style.setProperty('--tip', middle - top + 'px');
    }

    function schedule(button, keyboard = false) {
      if (!desktop.matches || active === button || button.classList.contains('unavailable')) return;
      close();
      active = button;
      waitingForFocus = keyboard;
      timer = setTimeout(() => show(button), 155);
    }

    for (const button of list.children) {
      const icon = button.querySelector('svg');
      const kind = icon.querySelector('use').getAttribute('href').slice(3);
      icon.dataset.mood = kind;
      if (marks[kind]) {
        const mark = document.createElementNS('http://www.w3.org/2000/svg', 'path');
        mark.setAttribute('d', marks[kind]);
        icon.setAttribute('viewBox', '0 0 24 24');
        icon.append(mark);
      }
      // Pointer movement, not entry, avoids opening on stationary cursors
      // when categories scroll past. Touch uses the ordinary tap action.
      button.addEventListener('pointermove', event => {
        if (event.pointerType === 'mouse' && !event.buttons) schedule(button);
      });
      button.addEventListener('focus', () => {
        if (button.matches(':focus-visible')) schedule(button, true);
      });
      for (const event of ['pointerleave', 'blur']) {
        button.addEventListener(event, () => { if (active === button) close(); });
      }
    }
    // Arrow navigation can first scroll the sidebar to reveal a focused row.
    // Only the pending keyboard preview should follow that movement.
    list.addEventListener('scroll', () => {
      if (!waitingForFocus) return close();
      clearTimeout(timer);
      timer = setTimeout(() => show(active), 155);
    });
    window.addEventListener('scroll', close);
    window.addEventListener('resize', close);
    window.addEventListener('blur', close);
    document.addEventListener('pointerdown', close);
    document.addEventListener('focusin', event => { if (event.target !== active) close(); });
    document.addEventListener('keydown', event => {
      if (event.key === 'Escape' && active) {
        if (!preview.hidden) event.preventDefault();
        close();
      }
    }, true);
    return {close};
  }
  return {attach};
})();

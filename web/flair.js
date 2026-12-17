// Small gallery-only interactions. No stored paths, image bytes or search terms.
const ReactionFlair = (() => {
  'use strict';

  function sparkles(grid) {
    const toggle = document.getElementById('guide-sparkles');
    const enabled = matchMedia('(any-hover:hover) and (any-pointer:fine) and (prefers-reduced-motion:no-preference)');
    const key = 'hamster-reactions.sparkles.v1';
    const colors = ['var(--accent)', '#f39c17', '#9b6aef', '#20ab94'];
    const live = new Set();
    let on = true, last = 0, x = 0, y = 0, index = 0;
    try { on = localStorage.getItem(key) !== 'off'; } catch { /* Session only. */ }

    function trail(event) {
      if (event.pointerType !== 'mouse' || event.buttons || live.size >= 8 ||
          event.timeStamp - last < 42 || Math.hypot(event.clientX - x, event.clientY - y) < 27) return;
      last = event.timeStamp;
      x = event.clientX;
      y = event.clientY;
      const spark = document.createElement('span');
      spark.className = 'pointer-spark';
      spark.setAttribute('aria-hidden', 'true');
      spark.style.left = x + 'px';
      spark.style.top = y + 'px';
      spark.style.background = colors[index++ % colors.length];
      document.body.append(spark);
      const wave = index % 2 ? 6 : -6;
      const animation = spark.animate([
        {transform:'scale(.45) rotate(-25deg)', opacity:.6},
        {transform:'scale(1) rotate(0)', opacity:1, offset:.24},
        {transform:'translate(' + wave + 'px, 12px) rotate(45deg) scale(.15)', opacity:0},
      ], {duration:340, easing:'ease-out'});
      live.add(animation);
      animation.oncancel = animation.onfinish = () => { live.delete(animation); spark.remove(); };
    }
    function sync() {
      toggle.hidden = !enabled.matches;
      toggle.setAttribute('aria-checked', String(on));
      if (on && enabled.matches) grid.addEventListener('pointermove', trail, {passive:true});
      else {
        grid.removeEventListener('pointermove', trail);
        for (const animation of live) animation.cancel();
      }
    }
    toggle.onclick = () => {
      on = !on;
      try { localStorage.setItem(key, on ? 'on' : 'off'); } catch { /* Session only. */ }
      sync();
    };
    enabled.addEventListener('change', sync);
    sync();
  }

  function titles(grid) {
    // Only measure the title under the pointer or keyboard focus. Expanding it
    // over the bottom of its own image leaves neighboring cards in place.
    const check = event => {
      const label = event.target.closest('.details')?.querySelector('span');
      if (!label || event.pointerType === 'touch') return;
      if (label.scrollWidth > label.clientWidth) label.parentElement.dataset.title = label.textContent;
      else delete label.parentElement.dataset.title;
    };
    grid.addEventListener('pointerover', check);
    grid.addEventListener('focusin', check);
  }

  function attach(grid) {
    sparkles(grid);
    titles(grid);
    const banner = document.getElementById('pack-banner');
    const fold = document.getElementById('fold-banner');
    const add = document.getElementById('add-preview');
    const brand = document.querySelector('.byline').parentElement;
    function expand(open) {
      // Dock the compact control in the sticky header, clear of the grid and rocket.
      (open ? banner : brand).append(fold);
      banner.classList.toggle('folded', !open);
      fold.setAttribute('aria-expanded', String(open));
      fold.title = (open ? 'Collapse' : 'Expand') + ' pack preview';
      fold.setAttribute('aria-label', fold.title);
    }
    fold.onclick = () => {
      const open = banner.classList.contains('folded');
      expand(open);
      fold.focus({preventScroll:true});
      if (open) banner.scrollIntoView({block:'nearest'});
    };
    return {syncBanner() {
      fold.hidden = add.hidden;
      expand(true);
    }};
  }
  return {attach};
})();

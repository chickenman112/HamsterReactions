// The same native dialog, controls and preview queue serve both layouts.
const ReactionSheet = (() => {
  'use strict';

  function quickActions({grid, itemFor, copy, inspect, toggleStar}) {
    const menu = document.createElement('dialog');
    menu.id = 'quick-actions';
    menu.setAttribute('aria-labelledby', 'quick-title');
    menu.innerHTML = `
      <div class="quick-head">
        <img alt="">
        <h2 id="quick-title"></h2>
        <button class="circle" aria-label="Close quick actions" autofocus><svg aria-hidden="true"><use href="#i-x"/></svg></button>
      </div>
      <button class="quick-copy"><svg aria-hidden="true"><use href="#i-copy"/></svg><span></span></button>
      <button class="quick-still"><svg aria-hidden="true"><use href="#i-scene"/></svg>Copy Still PNG</button>
      <button class="quick-star"><svg aria-hidden="true"><use href="#i-star"/></svg><span></span></button>
      <button class="quick-preview"><svg aria-hidden="true"><use href="#i-search"/></svg>Preview &amp; download<svg aria-hidden="true"><use href="#i-next"/></svg></button>`;
    document.body.append(menu);
    const $ = selector => menu.querySelector(selector);
    const thumb = $('img');
    let pending, held, tile;
    function cancel() {
      clearTimeout(pending?.timer);
      pending = null;
    }
    function open(node) {
      cancel();
      const item = itemFor(node);
      if (!item || !grid.contains(node) || document.hidden || document.querySelector('dialog[open]')) return;
      held = true;
      tile = node;
      const {row} = item;
      const favorite = node.querySelector('.star').getAttribute('aria-pressed') === 'true';
      const source = node.querySelector('.well img');
      thumb.hidden = !source.hasAttribute('src');
      if (!thumb.hidden) thumb.src = source.src;
      thumb.style.backgroundColor = getComputedStyle(node.querySelector('.well')).backgroundColor;
      $('#quick-title').textContent = row.title;
      $('.quick-copy span').textContent = 'Copy ' + (row.animation ? ReactionFiles.format(row) : 'PNG');
      $('.quick-still').hidden = !row.animation;
      $('.quick-star span').textContent = favorite ? 'Remove from favorites' : 'Add to favorites';
      $('.quick-star').classList.toggle('saved', favorite);
      menu.showModal();
    }
    menu.addEventListener('click', event => {
      const button = event.target.closest('button');
      if (!button) {
        const box = menu.getBoundingClientRect();
        if (event.clientX >= box.left && event.clientX <= box.right &&
            event.clientY >= box.top && event.clientY <= box.bottom) return;
      }
      const item = itemFor(tile);
      menu.close();
      if (!item) return;
      // Dispatch inside this same tap to retain clipboard user activation.
      if (button === $('.quick-copy')) copy(item);
      if (button === $('.quick-still')) copy(item, true);
      if (button === $('.quick-star')) toggleStar(item);
      if (button === $('.quick-preview')) inspect(item);
    });
    menu.addEventListener('close', () => {
      thumb.removeAttribute('src');
      tile = null;
    });
    // A long press can generate a click on the underlying tile or on the newly
    // opened sheet. Only consume that release. The next press works immediately.
    document.addEventListener('click', event => {
      if (!held || !event.detail || (!menu.contains(event.target) && !grid.contains(event.target))) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      held = false;
    }, true);
    document.addEventListener('pointerdown', event => {
      held = false;
      cancel();
      if (event.pointerType !== 'touch' || !event.isPrimary || !grid.contains(event.target)) return;
      const well = event.target.closest('.well');
      if (!well) return;
      pending = {id:event.pointerId, x:event.clientX, y:event.clientY,
        timer:setTimeout(() => open(well.closest('.tile')), 440)};
    }, true);
    grid.addEventListener('pointermove', event => {
      if (pending?.id === event.pointerId &&
          Math.hypot(event.clientX - pending.x, event.clientY - pending.y) > 10) cancel();
    });
    grid.addEventListener('contextmenu', event => {
      if (pending || held) event.preventDefault();
    });
    for (const type of ['pointerup', 'pointercancel', 'visibilitychange', 'scroll']) {
      document.addEventListener(type, cancel, true);
    }
    window.addEventListener('blur', cancel);
    window.addEventListener('hashchange', () => { cancel(); menu.close(); });
  }

  function attach(options) {
    const {dialog, move} = options;
    quickActions(options);
    const $ = selector => dialog.querySelector(selector);
    function group(name, ...nodes) {
      const wrapper = document.createElement('div');
      wrapper.className = name;
      nodes[0].before(wrapper);
      wrapper.append(...nodes);
      return wrapper;
    }
    const head = group('sheet-head', $('.dialog-top'), $('#meta'));
    group('sheet-dock', $('.actions'), $('#fallback'), $('.toast'));
    const image = $('#large');
    const mobile = matchMedia('(max-width:740px), (max-width:960px) and (max-height:500px) and (pointer:coarse)');
    const reduced = matchMedia('(prefers-reduced-motion:reduce)');
    const motion = () => mobile.matches && !reduced.matches;
    const layout = () => dialog.classList.toggle('bottom-sheet', mobile.matches);
    mobile.addEventListener('change', layout);
    layout();

    let slide;
    function arrive(direction) {
      if (!motion()) return;
      slide?.cancel();
      slide = image.animate([
        {transform:'translateX(' + direction * 48 + 'px) rotate(' + direction * 4 + 'deg)', opacity:.4},
        {transform:'translateX(' + direction * -3 + 'px) rotate(-.3deg)', opacity:1, offset:.75},
        {transform:'none', opacity:1},
      ], {duration:300, easing:'cubic-bezier(.21,.75,.28,1)'});
    }
    $('#prev').addEventListener('click', () => arrive(-1));
    $('#next').addEventListener('click', () => arrive(1));

    function settle(target) {
      const from = target.style.transform;
      target.style.removeProperty('transform');
      if (from && motion() && dialog.open) {
        target.animate([{transform:from}, {transform:'none'}], {duration:190, easing:'ease-out'});
      }
    }

    let drag;
    head.addEventListener('pointerdown', event => {
      if (mobile.matches && event.pointerType !== 'mouse' && event.isPrimary && !event.target.closest('button')) drag = event;
    });
    head.addEventListener('pointermove', event => {
      if (drag?.pointerId === event.pointerId && motion()) {
        dialog.style.transform = 'translateY(' + Math.max(0, event.clientY - drag.clientY) + 'px)';
      }
    });
    function releaseHead(event) {
      if (!drag || (event.pointerId != null && event.pointerId !== drag.pointerId)) return;
      const dy = event.clientY - drag.clientY;
      if (event.type === 'pointerup' && dy > 78 && dy > Math.abs(event.clientX - drag.clientX) * 1.25) dialog.close();
      drag = null;
      settle(dialog);
    }
    head.addEventListener('pointerup', releaseHead);
    head.addEventListener('pointercancel', releaseHead);
    dialog.addEventListener('close', releaseHead);
    mobile.addEventListener('change', releaseHead);

    const surface = $('.preview .well');
    const zoom = document.createElement('button');
    zoom.className = 'zoom';
    zoom.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><use href="#i-search"/><path d="M7 10.5h7"/><path d="M10.5 7v7"/></svg><span></span>';
    surface.append(zoom);
    const readout = zoom.querySelector('span');
    const points = new Map();
    let scale = 1, x = 0, y = 0, start, bounds;
    const limit = (v, size) => Math.max(-size, Math.min(size, v));
    // Measure just once per gesture. Constrain panning to the rendered art
    // inside the image's padding and object-fit letterboxing.
    function measure() {
      const style = getComputedStyle(image);
      const top = parseFloat(style.paddingTop);
      const w = image.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
      const h = image.clientHeight - top - parseFloat(style.paddingBottom);
      const fit = Math.min(w / image.naturalWidth, h / image.naturalHeight);
      const width = image.naturalWidth * fit || w, height = image.naturalHeight * fit || h;
      const inset = style.objectPosition.endsWith('100%') ? h - height : (h - height) / 2;
      bounds = {width, height, centerY:top + inset + height / 2 - image.clientHeight / 2};
    }
    function display(factor, left, top) {
      scale = factor;
      const offset = bounds.centerY * (scale - 1);
      x = limit(left, bounds.width * (scale - 1) / 2);
      y = limit(top + offset, bounds.height * (scale - 1) / 2) - offset;
      image.style.transform = scale === 1 ? '' : 'translate(' + x + 'px,' + y + 'px) scale(' + scale + ')';
      const label = scale > 1 ? scale.toFixed(1) + '×' : '';
      if (readout.textContent !== label) {
        surface.classList.toggle('zoomed', scale > 1);
        zoom.setAttribute('aria-label', scale > 1 ? 'Reset zoom' : 'Zoom in');
        readout.textContent = label;
      }
    }
    function reset() {
      start = null;
      points.clear();
      if (bounds) display(1, 0, 0);
    }
    zoom.setAttribute('aria-label', 'Zoom in');
    zoom.onclick = () => {
      slide?.cancel();
      measure();
      display(scale === 1 ? 2 : 1, 0, -bounds.centerY);
    };
    new MutationObserver(reset).observe(image, {attributes:true, attributeFilter:['src']});
    dialog.addEventListener('close', reset);
    mobile.addEventListener('change', reset);

    function position() {
      const [a, b = a] = points.values();
      return {cx:(a.clientX + b.clientX) / 2, cy:(a.clientY + b.clientY) / 2,
        distance:Math.max(1, Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY))};
    }
    function begin(swipe) {
      const box = surface.getBoundingClientRect();
      measure();
      start = {...position(), x, y, scale, swipe,
        originX:box.x + box.width / 2, originY:box.y + box.height / 2};
    }
    surface.addEventListener('pointerdown', event => {
      if (!mobile.matches || event.pointerType === 'mouse' || event.target.closest('button') || points.size >= 2) return;
      points.set(event.pointerId, event);
      slide?.cancel();
      begin(points.size === 1 && scale === 1 && !$('#next').disabled);
    });
    // At 1× a vertical drag still scrolls the sheet. Once a pinch begins
    // keep both contacts on the artwork, including the remaining finger.
    surface.addEventListener('touchmove', event => {
      if (mobile.matches && event.cancelable && (event.touches.length > 1 || scale > 1)) event.preventDefault();
    }, {passive:false});
    surface.addEventListener('pointermove', event => {
      if (!points.has(event.pointerId)) return;
      points.set(event.pointerId, event);
      const {cx, cy, distance} = position();
      const dx = cx - start.cx, dy = cy - start.cy;
      if (start.swipe) {
        if (motion() && Math.abs(dx) > Math.abs(dy) && Math.abs(dx) > 6) {
          image.style.transform = 'translateX(' + dx * .64 + 'px) rotate(' + dx * .035 + 'deg)';
        }
      } else {
        // Preserve the artwork point under the midpoint as the fingers spread.
        const factor = Math.max(1, Math.min(5, start.scale * distance / start.distance));
        const ratio = factor / start.scale;
        display(factor, dx + start.x + (1 - ratio) * (start.cx - start.originX - start.x),
          dy + start.y + (1 - ratio) * (start.cy - start.originY - start.y));
      }
    });
    function releaseImage(event) {
      if (!points.delete(event.pointerId)) return;
      if (points.size) return begin(false);
      if (!start.swipe) return;
      const dx = event.clientX - start.cx;
      if (event.type === 'pointerup' && Math.abs(dx) > 44 && Math.abs(dx) > Math.abs(event.clientY - start.cy) * 1.25) {
        const direction = dx < 0 ? 1 : -1;
        image.style.removeProperty('transform');
        move(direction);
        arrive(direction);
      } else settle(image);
    }
    surface.addEventListener('pointerup', releaseImage);
    surface.addEventListener('pointercancel', releaseImage);
  }
  return {attach};
})();

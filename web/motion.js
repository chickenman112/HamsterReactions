// Animate only visible reactions. Keep the real tile nodes, native drag data
// and the current search order in the gallery's hands.
const ReactionMotion = (() => {
  'use strict';
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const settle = 'cubic-bezier(.18,.74,.22,1)';

  // Grid rows have a fixed aspect ratio and a one-line caption. Jump straight
  // to the viewport even when browsing near the end of a large collection.
  function visible(grid) {
    const first = grid.firstElementChild;
    if (!first) return [];
    const box = grid.getBoundingClientRect();
    if (box.top >= innerHeight || box.bottom < 0) return [];
    const style = getComputedStyle(grid);
    const columns = style.gridTemplateColumns.split(' ').length;
    const pitch = first.offsetHeight + parseFloat(style.rowGap);
    const start = columns * Math.max(0, Math.floor(-box.top / pitch));
    const end = Math.min(grid.childElementCount, start + 48, columns * Math.ceil((innerHeight - box.top) / pitch));
    const tiles = [];
    for (let i = start; i < end; i++) tiles.push(grid.children[i]);
    return tiles;
  }

  // Use the source's decoded frame for the ghost, including animated images.
  // No extra file requests, generated image URLs, or duplicate interactive DOM.
  function portrait(image, width, height, tilt = 0) {
    if (!image?.naturalWidth) return null;
    const canvas = document.createElement('canvas');
    const pad = tilt ? 20 : 0;
    canvas.width = width + 2 * pad;
    canvas.height = height + 2 * pad;
    const ctx = canvas.getContext('2d');
    if (!ctx?.roundRect) return null;
    ctx.translate(canvas.width / 2, canvas.height / 2);
    ctx.rotate(tilt);
    ctx.beginPath();
    ctx.roundRect(-width / 2, -height / 2, width, height, 16);
    if (tilt) {
      ctx.shadowColor = '#22193655';
      ctx.shadowBlur = 11;
      ctx.shadowOffsetY = 6;
    }
    ctx.fillStyle = getComputedStyle(image.parentElement).backgroundColor;
    ctx.fill();
    ctx.shadowColor = 'transparent';
    ctx.clip();
    const ratio = Math.min(width / image.naturalWidth, height / image.naturalHeight);
    const w = image.naturalWidth * ratio, h = image.naturalHeight * ratio;
    ctx.drawImage(image, -w / 2, -h / 2, w, h);
    return canvas;
  }

  function attach({grid}) {
    const saved = document.querySelector('#saved svg');
    const detail = document.querySelector('#detail');
    let previous, source, flight, spread, dragged, bounce;
    const moving = new Set();
    function finishSpread() {
      for (const animation of moving) animation.cancel();
      moving.clear();
      grid.classList.remove('dealing');
      spread?.remove();
      spread = null;
    }
    function play(el, frames, duration, delay) {
      const animation = el.animate(frames, {duration, delay, easing:settle, fill:'backwards'});
      moving.add(animation);
      animation.onfinish = animation.oncancel = () => {
        if (moving.delete(animation) && !moving.size) finishSpread();
      };
    }

    function before({collection, query:text}) {
      if (!previous || reduced.matches || document.hidden) return;
      const switching = collection !== previous.collection;
      if (!switching && previous.query === text.trim().toLowerCase()) return;
      source = new Map();
      for (const tile of visible(grid)) {
        const {left, top} = tile.getBoundingClientRect();
        let ghost;
        if (switching) {
          const img = tile.querySelector('.well img');
          ghost = portrait(img, img.clientWidth, img.clientHeight);
          if (ghost) Object.assign(ghost.style, {left:left + 'px', top:top + 'px'});
        }
        source.set(tile, {left, top, ghost});
      }
    }

    function after({collection, query:text}) {
      const switching = previous && collection !== previous.collection;
      previous = {collection, query:text.trim().toLowerCase()};
      const from = source;
      source = null;
      if (!from || reduced.matches || document.hidden) return;
      const tiles = visible(grid);
      const old = [...from.keys()];
      if (!switching && old.length === tiles.length && tiles.every((el, i) => el === old[i])) return;
      finishSpread();
      if (switching) {
        spread = document.createElement('div');
        spread.className = 'departing-cards';
        spread.setAttribute('aria-hidden', 'true');
        for (const {ghost} of from.values()) {
          if (!ghost) continue;
          spread.append(ghost);
          play(ghost, [{opacity:.9}, {transform:'translate(-42%, 4%) rotate(-9deg) scale(.86)', opacity:0}],
            160, Math.min(spread.childElementCount * 4, 50));
        }
        document.body.append(spread);
        grid.classList.add('dealing');
      }
      // Measure all destinations together before applying the first transform.
      const targets = tiles.map(tile => tile.getBoundingClientRect());
      tiles.forEach((tile, i) => {
        const old = from.get(tile), goal = targets[i];
        const delay = Math.min(i * (switching ? 8 : 5), switching ? 110 : 55);
        if (switching) {
          play(tile, [
            {transform:'translate(42%, 9%) rotate(7deg) scale(.88)', opacity:0},
            {transform:'translate(-2%, 0) rotate(-.8deg) scale(1.01)', opacity:1, offset:.72},
            {transform:'none', opacity:1},
          ], 345, delay + 45);
        } else if (old) {
          const dx = old.left - goal.left, dy = old.top - goal.top;
          if (Math.abs(dx) + Math.abs(dy) < 1) return;
          play(tile, [{transform:'translate(' + dx + 'px,' + dy + 'px)'}, {transform:'none'}], 235, delay);
        } else {
          play(tile, [{transform:'translateY(14px) scale(.94)', opacity:.32}, {transform:'none', opacity:1}], 210, delay);
        }
      });
      if (!moving.size) finishSpread();
    }

    function ping() {
      bounce?.cancel();
      bounce = saved.animate([{transform:'scale(.65)'}, {transform:'scale(1.65) rotate(22deg)', color:'var(--pink)'},
        {transform:'scale(.92) rotate(-5deg)'}, {transform:'none'}], {duration:360, easing:settle});
    }

    function favorite(item) {
      if (reduced.matches || document.hidden) return;
      const image = detail.open ? detail.querySelector('#large') : item.node?.querySelector('.well img');
      const token = portrait(image, 56, 56);
      if (!token) return ping();
      flight?.remove();
      const layer = flight = document.createElement('div');
      layer.className = 'favorite-flight';
      layer.setAttribute('aria-hidden', 'true');
      const card = document.createElement('div');
      card.append(token);
      layer.append(card);
      // A native dialog covers the rest of the document's stacking contexts.
      if (layer.showPopover) {
        layer.popover = 'manual';
        document.body.append(layer);
        layer.showPopover();
      } else (detail.open ? detail : document.body).append(layer);
      const a = image.getBoundingClientRect(), b = saved.getBoundingClientRect();
      const x0 = a.left + a.width / 2, y0 = a.top + a.height / 2;
      const dx = b.left + b.width / 2 - x0, dy = b.top + b.height / 2 - y0;
      const duration = Math.min(685, 445 + Math.hypot(dx,dy) * .2);
      const frames = Array.from({length:17}, (_, i) => {
        const t = i / 16, arc = 4 * t * (1 - t);
        const x = x0 + dx * t - arc * Math.min(80, x0 * .4);
        const y = y0 + dy * t - arc * Math.min(110, y0 * .28);
        const scale = .88 + arc * .43 - t * t * .72;
        return {transform:'translate(' + x + 'px,' + y + 'px) rotate(' + (t * 26 - 13) + 'deg) scale(' + scale + ')'};
      });
      const flightAnimation = card.animate(frames, {duration, easing:'cubic-bezier(.3,.06,.58,1)'});
      flightAnimation.onfinish = () => {
        layer.remove();
        if (flight !== layer || reduced.matches) return;
        flight = null;
        ping();
      };
    }

    function drop() {
      dragged?.classList.remove('dragging-reaction');
      dragged = null;
    }
    document.addEventListener('dragstart', event => {
      if (event.defaultPrevented || reduced.matches || !event.dataTransfer ||
          !event.target.matches('#grid .well img, #large')) return;
      const canvas = portrait(event.target, 132, 118, -.14);
      if (!canvas) return;
      // Only supply the feedback image. The gallery owns the file and MIME data.
      event.dataTransfer.setDragImage(canvas, canvas.width / 2, canvas.height / 2);
      dragged = event.target.closest('.well');
      dragged.classList.add('dragging-reaction');
    });
    document.addEventListener('dragend', drop);
    document.addEventListener('pointerdown', drop);
    const clear = () => {
      finishSpread();
      bounce?.cancel();
      flight?.remove();
      flight = null;
      drop();
    };
    reduced.addEventListener('change', clear);
    document.addEventListener('visibilitychange', clear);
    return {before, after, favorite};
  }
  return {attach};
})();

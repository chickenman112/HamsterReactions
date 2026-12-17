// A single transparent overlay for clipboard celebrations, including copies
// from a modal. A manual popover stays above the native dialog without taking
// focus or intercepting the next click, drag or swipe.
const ReactionCelebration = (() => {
  'use strict';
  const colors = ['#f32f78', '#ff85a9', '#ffb315', '#ff6944', '#10bba4', '#8c63e4', '#3899f3'];
  const gold = ['#ffac10', '#ffd534', '#ee8111', '#fff097', '#de8405', '#ffbd17'];
  const ink = '#43203e';
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const between = (a, b) => a + Math.random() * (b - a);
  const clamp = x => Math.min(1, Math.max(0, x));
  const twinkle = new Path2D('M0 -1 Q.15 -.15 1 0 Q.15 .15 0 1 Q-.15 .15 -1 0 Q-.15 -.15 0 -1');
  const heart = new Path2D('M0 -.45 C.55 -1.5 1.83 -.25 0 1 C-1.83 -.25 -.55 -1.5 0 -.45');

  function cannon(ctx, t, angle, right, jackpot) {
    if (t < -.09 || t > .58) return;
    const enter = clamp(1 + t / .09);
    const exit = clamp((.58 - t) / .23);
    const kick = t > 0 ? Math.sin(29 * t) * Math.exp(-10 * t) : 0;
    ctx.save();
    ctx.rotate(angle);
    ctx.translate(-90 * (1 - enter * exit) ** 2 - 16 * kick, 0);
    ctx.globalAlpha = enter * exit;
    ctx.strokeStyle = ink;
    ctx.lineWidth = 2.4;
    ctx.lineJoin = 'round';
    // Tapered candy-striped barrel with a brass lip.
    ctx.fillStyle = jackpot ? '#f29a12' : right ? '#9974f8' : '#fc4e91';
    ctx.beginPath();
    ctx.moveTo(-4, -13);
    ctx.lineTo(66, -23);
    ctx.lineTo(66, 23);
    ctx.lineTo(-4, 13);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = jackpot ? '#fff5ae' : right ? '#8df6df' : '#ffe192';
    for (const x of [4, 30]) {
      const h = 12 + x / 7;
      ctx.beginPath();
      ctx.moveTo(x, -h);
      ctx.lineTo(x + 12, -h - 1.5);
      ctx.lineTo(x + 25, h + 3.5);
      ctx.lineTo(x + 13, h + 2);
      ctx.fill();
    }
    ctx.strokeStyle = '#ffffffab';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(6, -8);
    ctx.lineTo(55, -15);
    ctx.stroke();
    ctx.strokeStyle = ink;
    ctx.lineWidth = 2.4;
    for (const [x, h] of [[-1, 15], [61, 25]]) {
      ctx.fillStyle = '#ffbe36';
      ctx.beginPath();
      ctx.roundRect(x - 5, -h, 11, h * 2, 4);
      ctx.fill();
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.ellipse(67, 0, 9, 25, 0, 0, Math.PI * 2);
    ctx.fillStyle = '#ffe897';
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.ellipse(68, 0, 5, 19, 0, 0, Math.PI * 2);
    ctx.fillStyle = ink;
    ctx.fill();
    ctx.restore();
  }

  function pieces(count, palette) {
    return Array.from({length:count}, (_, i) => ({
      color: palette[i % palette.length], kind: i % 13,
      delay: between(0, .13), peak: between(.25, .57), range: between(.02, .95),
      size: between(4, 8), phase: between(0, 6.28), spin: between(-12, 12),
    }));
  }

  function scatter(ctx, bits, age, width, height, scale) {
    for (const bit of bits) {
      const t = age - bit.delay;
      if (t <= 0) continue;
      // Horizontal drag narrows the initial fan. Paper flutters down more
      // slowly after the apex as the strips unfold and catch the air.
      const dt = t - bit.peak;
      const y = height * ((dt < 0 ? 2.5 : .95) * dt * dt - 2.5 * bit.peak ** 2);
      if (y > 120 * scale) continue;
      const phase = bit.phase + t * bit.spin;
      const x = width * bit.range * (1 - Math.exp(-2.25 * t)) + 18 * t * Math.sin(phase);
      const r = scale * bit.size;
      ctx.save();
      ctx.translate(x, y);
      ctx.globalAlpha = clamp((1.42 - t) / .35);
      ctx.fillStyle = bit.color;
      if (bit.kind === 0) {
        // A curling ribbon trails the launch, turning down as it loses lift.
        ctx.rotate(Math.atan2(dt * height * 2, width * bit.range * Math.exp(-2.25 * t)));
        ctx.scale(r * clamp(t * 8), r);
        ctx.strokeStyle = bit.color;
        ctx.lineWidth = .64;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        for (let i = 1; i <= 6; i++) {
          const curl = (i % 2 ? -1 : 1) * (2 + .6 * Math.sin(phase + i));
          ctx.quadraticCurveTo(1 - i * 2, curl, -i * 2, 0);
        }
        ctx.stroke();
      } else if (bit.kind < 4) {
        ctx.rotate(phase * .3);
        ctx.scale(r * 1.45, r * 1.45);
        ctx.fill(bit.kind === 1 ? heart : twinkle);
      } else {
        ctx.rotate(phase);
        ctx.scale(r, r * Math.cos(phase * 1.6));
        ctx.fillRect(-.6, -1, 1.2, 2);
        ctx.fillStyle = '#ffffff59';
        ctx.fillRect(-.6, -1, 1.2, .75);
      }
      ctx.restore();
    }
  }

  // Draw the two little stickers once per jackpot, at double resolution.
  function hamster(crowned) {
    const sticker = document.createElement('canvas');
    sticker.width = sticker.height = 160;
    const pen = sticker.getContext('2d');
    pen.translate(80, 80);
    pen.scale(2.5, 2.5);
    pen.strokeStyle = '#462535';
    pen.lineJoin = pen.lineCap = 'round';
    pen.lineWidth = 2;
    function oval(x, y, w, h, color, outline = false) {
      pen.beginPath();
      pen.ellipse(x, y, w, h, 0, 0, Math.PI * 2);
      pen.fillStyle = color;
      pen.fill();
      if (outline) pen.stroke();
    }
    const pink = '#ff96aa';
    for (const side of [-1, 1]) {
      oval(side * 14, -13, 6, 6, '#fff', true);
      oval(side * 14, -13, 3.8, 3.8, pink);
      oval(side * 10, 17, 4, 3, pink, true);
    }
    const body = new Path2D('M-18 -5 Q-16 -17 0 -17 Q16 -17 18 -5 C29 12 15 18 0 18 C-15 18 -29 12 -18 -5Z');
    pen.fillStyle = '#fff';
    pen.fill(body);
    pen.stroke(body);
    for (const side of [-1, 1]) {
      oval(side * 13, 2, 4, 2.5, pink);
      oval(side * 7, 11, 3, 3.6, '#fff1e9', true);
      if (crowned) {
        oval(side * 9, -3, 2.5, 3.2, pen.strokeStyle);
        oval(side * 9 - .6, -4, .95, .95, '#fff');
      } else {
        pen.beginPath();
        pen.arc(side * 9, -2, 2.8, Math.PI, Math.PI * 2);
        pen.stroke();
      }
    }
    oval(0, -.8, 1.8, 1.1, pen.strokeStyle);
    pen.stroke(new Path2D('M-4 2 Q-2 5 0 1 Q2 5 4 2'));
    if (crowned) {
      const crown = new Path2D('M-8 -14 L-12 -24 -5 -20 0 -29 5 -20 12 -24 8 -14Z');
      pen.fillStyle = '#ffcf26';
      pen.fill(crown);
      pen.stroke(crown);
      oval(0, -18, 2.2, 2.2, '#ee4673');
    }
    return sticker;
  }

  function firework(ctx, age, x, y, radius) {
    if (age <= 0 || age >= 1) return;
    const reach = 1 - (1 - age) ** 3;
    ctx.save();
    ctx.translate(x, y + radius * age ** 2 * .4);
    ctx.globalAlpha = clamp((1 - age) * 2.5);
    ctx.lineCap = 'round';
    for (let i = 0; i < 24; i++) {
      const length = radius * reach * (i % 2 ? .68 : 1);
      ctx.rotate(Math.PI / 12);
      ctx.lineWidth = radius * .032;
      ctx.strokeStyle = i % 2 ? '#f8797f' : '#ee9224';
      ctx.beginPath();
      ctx.moveTo(length * (.38 + .57 * age), 0);
      ctx.lineTo(length * .95, 0);
      ctx.stroke();
      ctx.save();
      ctx.translate(length, 0);
      const r = radius * (i % 3 ? .035 : .086);
      ctx.scale(r, r);
      ctx.fillStyle = '#ffcd24';
      ctx.fill(twinkle);
      ctx.restore();
    }
    ctx.restore();
  }

  function prize(width) {
    const columns = Math.min(16, Math.max(4, Math.round(width / 85)));
    const stickers = [hamster(false), hamster(true)];
    const drops = Array.from({length:columns * 2 - 1}, (_, i) => ({
      sticker:stickers[i % 2], x:(i + 1) * width / (2 * columns),
      delay:.13 + .53 * (i % 2) + between(0,.36), size:between(.82,1.12),
      phase:between(0, 2 * Math.PI),
    }));
    return {start:performance.now(), drops};
  }

  function shower(ctx, width, height, drops, age) {
    const radius = Math.min(width * .17, height * .16, 155);
    firework(ctx, age - .23, width * .2, height * .24, radius);
    firework(ctx, age - .36, width * .8, height * .2, radius);
    firework(ctx, age - .61, width * .5, height * .24, radius * 1.2);
    for (const drop of drops) {
      const p = (age - drop.delay) / 1.35;
      if (p <= 0 || p >= 1) continue;
      const size = Math.min(width * .15, 82) * drop.size;
      const wave = p * 7 + drop.phase;
      ctx.save();
      ctx.translate(drop.x + size * .24 * Math.sin(wave), (height + size) * p * (.55 + .45 * p) - size / 2);
      ctx.rotate(Math.cos(wave) * .52);
      ctx.drawImage(drop.sticker, -size / 2, -size / 2, size, size);
      ctx.restore();
    }
  }

  let layer;
  const bursts = [];
  function stop() {
    cancelAnimationFrame(layer.frame);
    document.removeEventListener('visibilitychange', stop);
    layer.canvas.remove();
    layer = null;
    bursts.length = 0;
  }

  function draw(now) {
    while (bursts.length && now - bursts[0].start > 1700) bursts.shift();
    if (layer.jackpot && now - layer.jackpot.start > 2400) layer.jackpot = null;
    if ((!bursts.length && !layer.jackpot) || reduced.matches) return stop();
    const {ctx, width, height} = layer;
    const scale = Math.min(1.25, Math.max(.68, Math.min(width, height) / 760));
    const angle = -Math.atan2(height, width * .68);
    ctx.clearRect(0, 0, width, height);
    for (let side = 0; side < 2; side++) {
      ctx.save();
      if (side) {
        ctx.translate(width, 0);
        ctx.scale(-1, 1);
      }
      ctx.translate(24 * scale, height - 24 * scale);
      for (const burst of bursts) {
        const t = (now - burst.start) / 1000 - .07 - side * .04;
        if (burst === bursts.at(-1)) {
          ctx.save();
          ctx.scale(scale, scale);
          cannon(ctx, t, angle, side, layer.jackpot);
          ctx.restore();
        }
        ctx.save();
        ctx.translate(67 * scale * Math.cos(angle), 67 * scale * Math.sin(angle));
        scatter(ctx, burst.sides[side], t, width - 100 * scale, height, scale);
        ctx.restore();
      }
      ctx.restore();
    }
    if (layer.jackpot) shower(ctx, width, height, layer.jackpot.drops, (now - layer.jackpot.start) / 1000);
    layer.frame = requestAnimationFrame(draw);
  }

  function fire() {
    if (reduced.matches || document.hidden) return;
    if (!layer) {
      const canvas = document.createElement('canvas');
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      canvas.id = 'copy-confetti';
      canvas.setAttribute('aria-hidden', 'true');
      Object.assign(canvas.style, {
        position: 'fixed', inset: '0', width: '100%', height: '100%',
        padding: '0', margin: '0', border: 'none', background: 'transparent',
        pointerEvents: 'none', zIndex: '100',
      });
      if (canvas.showPopover) {
        canvas.popover = 'manual';
        document.body.append(canvas);
        canvas.showPopover();
      } else (document.querySelector('dialog[open]') || document.body).append(canvas);
      const {width, height} = canvas.getBoundingClientRect();
      const ratio = Math.min(devicePixelRatio, 2, Math.sqrt(2400000 / (width * height)));
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(height * ratio);
      ctx.scale(ratio, ratio);
      layer = {canvas, ctx, width, height, frame:requestAnimationFrame(draw)};
      // One chance in 50. Rapid copies share a single celebration and never
      // restart the fireworks or extend a shower.
      if (Math.random() >= .98) layer.jackpot = prize(width);
      document.addEventListener('visibilitychange', stop);
    }
    const count = layer.width < 600 ? 39 : 65;
    const palette = layer.jackpot ? gold : colors;
    if (bursts.length === 2) bursts.shift();
    bursts.push({start:performance.now(), sides:[pieces(count, palette), pieces(count, palette)]});
  }
  return {fire};
})();

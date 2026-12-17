// One little pilot, used in the header, loading wheel and return rocket.
const ReactionMascot = (() => {
  'use strict';
  const reduce = matchMedia('(prefers-reduced-motion: reduce)');
  const avatar = document.getElementById('mascot');
  const grid = document.getElementById('grid');
  const ink = '#462535';

  const bright = '<ellipse fill="' + ink + '" stroke="none" rx="3.7" ry="4.7"/><circle fill="white" stroke="none" cx="-1" cy="-1.7" r="1.35"/>';
  const happy = '<path d="M-4 1Q0-6 4 1" stroke-width="3.2"/>';
  const heart = '<path d="M0 6C-13-2-4-9 0-4C4-9 13-2 0 6" fill="#f0376c" stroke="#bc214f" stroke-width="1.4"/>';
  const smile = '<path d="M25 38q3 6 7 0q4 6 7 0"/>';
  const grin = '<path d="M25 38q7 2 14 0c-1 12-13 12-14 0" fill="#ff94a7"/>';
  const mood = {
    Happy: {eyes:happy, mouth:grin},
    Love: {eyes:heart},
    Sad: {
      mouth:'<path d="M27 43q5-6 10 0"/>',
      extra:'<path d="M14 24l8-4m20 0 8 4"/><path d="M19 35q-7 7-4 11t7-1q1-2-3-10m26 0q7 7 4 11t-7-1q-1-2 3-10" fill="#70cfff" stroke="#327eab"/>',
    },
    Mad: {
      eyes:'<path d="M-5-5 5 0" stroke-width="3"/><circle r="2.6" fill="' + ink + '"/>',
      mouth:'<path d="M26 43q6-7 12 0"/>',
      extra:'<path d="M28 17q4 0 4-4m1 8q0-4 4-4" stroke-width="2.7" stroke="#ea4665"/>',
    },
    Shocked: {
      eyes:'<circle r="6" fill="white"/><circle r="1.8" fill="' + ink + '"/>',
      mouth:'<ellipse cx="32" cy="43" rx="4" ry="5" fill="' + ink + '"/>',
    },
    Confused: {
      extra:'<path d="M14 21q4-4 9 0m18 2 8-1" stroke-width="2.8"/><path d="M34 9q.5-5 5-4c6 1 1 7-1 7m0 5v.2" stroke="#815eb6" stroke-width="3"/>',
      mouth:'<path d="M27 41q4 2 9-2"/>',
    },
    Awkward: {
      mouth:'<rect x="24" y="38" width="16" height="7" rx="3.5" fill="white"/><path d="M29 39v5m6-5v5" stroke-width="1.3"/>',
      extra:'<path d="M51 15q-9 10-2 12t2-12" fill="#75ceff" stroke="#4285a7"/>',
    },
    Tired: {
      eyes:'<path d="M-4 0q4 5 8 0" stroke-width="2.8"/>',
      mouth:'<circle cx="32" cy="42" r="3" fill="' + ink + '"/>',
      extra:'<path d="M28 15h6l-6 5h6m3-14h8l-8 7h8" stroke-width="2.2" stroke="#815eb6"/>',
    },
    Silly: {
      right:'<path d="M-4-3 4 0-4 3" stroke-width="3"/>',
      mouth:'<path d="M27 40q1 13 9 6l2-7" fill="#ff8099"/><path d="M32 41v3M24 38q8 5 16 0"/>',
    },
    Replies: {extra:'<path d="M24 5h16a4 4 0 0 1 4 4v5a4 4 0 0 1-4 4h-7l-5 5v-5h-4a4 4 0 0 1-4-4V9a4 4 0 0 1 4-4" fill="#fde494"/><path d="M26 12h.1m6 0h.1m6 0h.1" stroke-width="3"/>'},
    Life: {prop:'<path d="M41 48q10-1 6 6l-5 2M21 46h22l-2 12q-1 5-17 2Z" fill="#92dfce"/><path d="M29 51q4 5 7 0"/>'},
    Food: {prop:'<circle cx="32" cy="54" r="10" fill="#ffc473"/><path d="M28 50h.5m7 1h.5m-5 7h.5m6-2h.5" stroke-width="3.5"/>'},
    Costumes: {prop:'<path d="M32 51q-16-11-12 1-4 13 12 5 16 8 12-5 4-12-12-1" fill="#ef598d"/><circle cx="32" cy="54" r="4" fill="#ffd573"/>'},
  };

  // Only fixed artwork goes in the SVG, never text from an imported category.
  function hamster(face = {}) {
    return `<g stroke="${ink}" stroke-width="2.2">
      <path d="M16 27C0 21 8 4 20 10Q24 12 24 17M48 27C64 21 56 4 44 10Q40 12 40 17" fill="white"/>
      <path d="M16 22C7 18 14 8 20 16M48 22C57 18 50 8 44 16" fill="#ff98ae" stroke="none"/>
      <path d="M12 49Q0 45 8 31C11 18 22 13 28 13L26 9Q33 9 36 13C43 13 54 19 56 31Q64 45 52 49L54 61Q32 68 10 61Z" fill="white"/>
      <path d="M10 46Q32 57 54 46Q32 64 10 46" fill="#ffe7e6" stroke="none"/>
      <path d="M11 39h6m30 0h6" stroke="#ffb0bb" stroke-width="6.5"/>
      <g class="hammy-gaze">
        <g class="hammy-eyes">
          <g transform="translate(20 31)">${face.eyes || bright}</g>
          <g transform="translate(44 31) scale(-1 1)">${face.right || face.eyes || bright}</g>
        </g>
        <path d="M30 34h4l-2 2Z" fill="${ink}"/>${face.mouth || smile}
      </g>
      ${face.extra || ''}${face.prop || ''}
      <path d="M12 56c-2-8 9-13 12-5s-8 11-12 5m40 0c2-8-9-13-12-5s8 11 12 5" fill="white"/>
    </g>`;
  }

  const wheel = `<svg viewBox="0 0 130 112" aria-hidden="true">
    <ellipse cx="65" cy="104" rx="54" ry="5" fill="#66463414" stroke="none"/>
    <path d="M45 78l-11 24h62L85 78" fill="#ffb4c3" stroke-width="3"/>
    <circle cx="65" cy="49" r="45" fill="var(--blush)" stroke-width="2.5"/>
    <g class="wheel-treads">
      <circle cx="65" cy="49" r="42" stroke="white" stroke-width="3.5" stroke-dasharray="2 10"/>
      <path d="M26 49h78M65 10v78M37 21l56 56M37 77l56-56" stroke="#ffffffa8" stroke-width="4"/>
    </g>
    <g transform="translate(35 18) scale(.93)">
      <g fill="white"><ellipse class="wheel-foot" cx="21" cy="65" rx="7" ry="5"/><ellipse class="wheel-foot" cx="43" cy="65" rx="7" ry="5"/></g>
      <g class="wheel-runner">${hamster(mood.Happy)}</g>
    </g>
    <circle cx="65" cy="49" r="38"/>
    <path d="M4 37h9M1 45h12M5 53h6" stroke="var(--pink)" stroke-width="2.5"/>
  </svg>`;
  let delay, loader;
  function loading() {
    if (loader || delay) return;
    delay = setTimeout(() => {
      loader = document.createElement('div');
      loader.id = 'hamster-loader';
      loader.setAttribute('role', 'status');
      loader.innerHTML = wheel + 'Loading reactions…';
      grid.before(loader);
    }, 400);
  }
  function ready() {
    clearTimeout(delay);
    loader?.remove();
    delay = loader = null;
  }

  function update({collection, category}) {
    if (collection !== 'hamsters') return;
    const active = Object.hasOwn(mood, category) ? category : '';
    const old = avatar.querySelector('.hammy');
    if (old?.dataset.mood === active) return;
    old?.remove();
    avatar.insertAdjacentHTML('beforeend',
      '<svg class="hammy" viewBox="0 0 64 64" aria-hidden="true">' + hamster(mood[active]) + '</svg>');
    avatar.lastElementChild.dataset.mood = active;
  }

  let pending, pointer;
  function follow() {
    pending = null;
    const gaze = avatar.querySelector('.hammy-gaze');
    if (!gaze || reduce.matches) return;
    const box = avatar.getBoundingClientRect();
    if (box.bottom < 0) return;
    const x = pointer.clientX - box.left - box.width / 2;
    const y = pointer.clientY - box.top - box.height / 2;
    const scale = Math.max(70, Math.hypot(x, y));
    gaze.style.transform = 'translate(' + x * 2.4 / scale + 'px,' + y * 1.6 / scale + 'px)';
  }
  document.addEventListener('pointermove', event => {
    if (event.pointerType !== 'mouse' || reduce.matches || !avatar.classList.contains('hamsters')) return;
    pointer = event;
    if (!pending) pending = requestAnimationFrame(follow);
  }, {passive:true});
  document.addEventListener('click', event => {
    if (reduce.matches || !event.target.closest('#shuffle,.tile .star,#mascot')) return;
    avatar.querySelector('.hammy')?.animate([
      {transform:'none'}, {transform:'translateY(2px) scale(1.08,.91)'},
      {transform:'translateY(-4px) rotate(-9deg)'}, {transform:'none'},
    ], {duration:410, easing:'ease-in-out'});
  });

  const rocket = document.createElement('button');
  rocket.id = 'back-to-top';
  rocket.type = 'button';
  rocket.hidden = true;
  rocket.setAttribute('aria-label', 'Back to top');
  rocket.innerHTML = `<svg viewBox="0 0 74 98" aria-hidden="true">
    <g class="rocket-flame">
      <path d="M27 71q-3 11 10 24 13-13 10-24" fill="#ff9960"/>
      <path d="M32 74q0 7 5 13 5-6 5-13" fill="#ffef8a" stroke="none"/>
    </g>
    <path d="M16 42Q3 49 5 78l19-12m34-24q13 7 11 36L50 66" fill="#fa719a"/>
    <path d="M37 3Q4 25 21 69h32Q70 25 37 3Z" fill="white"/>
    <path d="M37 3Q25 11 21 22q16-4 32 0Q49 11 37 3Z" fill="#ff7a9b"/>
    <path d="M23 68h28v7H23Z" fill="#ffc753"/>
    <circle cx="37" cy="43" r="18.5" fill="#99e1e7"/>
    <g transform="translate(19 24) scale(.56)">${hamster()}</g>
    <path d="M32 16l5-5 5 5" stroke="white" stroke-width="3"/>
  </svg><span>Back to top</span>`;
  grid.before(rocket);
  let launch;
  function visibility() {
    const hidden = scrollY < innerHeight * 2;
    if (!launch && rocket.hidden !== hidden) rocket.hidden = hidden;
  }
  rocket.onclick = event => {
    if (launch) return;
    if (!event.detail) document.getElementById('query').focus({preventScroll:true});
    if (!reduce.matches) {
      launch = rocket.animate([
        {transform:'none'}, {transform:'translateY(6px) scale(1.04,.94)', offset:.25},
        {transform:'translateY(-30vh) scale(.7)', opacity:0},
      ], {duration:440, easing:'ease-in'});
      launch.onfinish = launch.oncancel = () => { launch = null; visibility(); };
    }
    window.scrollTo({top:0, behavior:reduce.matches ? 'instant' : 'smooth'});
  };
  window.addEventListener('scroll', visibility, {passive:true});
  window.addEventListener('resize', visibility);
  visibility();
  loading();
  return {loading, ready, update};
})();

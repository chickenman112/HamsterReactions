// One little pilot, used in the header, loading wheel and return rocket.
const ReactionMascot = (() => {
  'use strict';
  const reduce = matchMedia('(prefers-reduced-motion: reduce)');
  const avatar = document.getElementById('mascot');
  const grid = document.getElementById('grid');
  const mood = {
    Happy:'content', Love:'heart-eyes', Sad:'two-tears', Mad:'gritted-teeth',
    Shocked:'jaw-dropped', Confused:'the-eyebrow', Awkward:'big-clench', Tired:'nose-bubble',
    Silly:'bleh', Replies:'thumbs-up', Life:'morning-coffee', Food:'mini-burger', Costumes:'tiny-cowboy',
  };

  // The wheel can appear before catalog.js arrives. Single-file exports use only embedded art.
  const loadingPortrait = document.currentScript.src ? 'transparent/happy/round-eyes.png' : '';
  function portrait(id) {
    const row = window.REACTIONS?.find(item => item.id === id);
    return row?.data || row?.file;
  }
  function seatPilot(container) {
    const src = window.REACTIONS ? portrait('round-eyes') || avatar.querySelector('img')?.src : loadingPortrait;
    if (src) container.querySelector('image').setAttribute('href', src);
  }

  // In the original 278 x 239 artwork the left eye forms part of the outline.
  // Fill the space behind both eyes, then move just those two cutouts together.
  const trackingFace = `
    <clipPath id="hammy-body">
      <path d="M0 0H278V239H0V62H122V22H0Z"/>
    </clipPath>
    <path fill="white" stroke="none" d="M85 63Q86 42 100 21H124V63Z"/>
    <use href="#hammy-art" clip-path="url(#hammy-body)"/>
    <path stroke="#252025" stroke-width="2" d="M85 62Q86 42 100 22"/>
    <ellipse fill="white" stroke="none" cx="161" cy="43" rx="19" ry="19"/>
    <clipPath id="hammy-cutouts">
      <path d="M85 39Q91 21 107 24Q119 25 118 42Q118 61 100 60Q85 60 85 48Z"/>
      <ellipse cx="161" cy="43" rx="17.5" ry="17"/>
    </clipPath>
    <g class="hammy-gaze">
      <g class="hammy-eyes" clip-path="url(#hammy-cutouts)">
        <use href="#hammy-art"/>
      </g>
    </g>`;

  const wheel = `<svg viewBox="0 0 130 112" aria-hidden="true">
    <ellipse cx="65" cy="104" rx="54" ry="5" fill="#66463414" stroke="none"/>
    <path d="M45 78l-11 24h62L85 78" fill="#ffb4c3" stroke-width="3"/>
    <circle cx="65" cy="49" r="45" fill="var(--blush)" stroke-width="2.5"/>
    <g class="wheel-treads">
      <circle cx="65" cy="49" r="42" stroke="white" stroke-width="3.5" stroke-dasharray="2 10"/>
      <path d="M26 49h78M65 10v78M37 21l56 56M37 77l56-56" stroke="#ffffffa8" stroke-width="4"/>
    </g>
    <g transform="translate(35 18) scale(.93)">
      <g fill="white"><ellipse class="wheel-foot" cx="21" cy="62" rx="7" ry="5"/><ellipse class="wheel-foot" cx="43" cy="62" rx="7" ry="5"/></g>
      <g class="wheel-runner"><image width="64" height="64" preserveAspectRatio="xMidYMax meet"/></g>
    </g>
    <circle cx="65" cy="49" r="38"/>
    <path d="M4 37h9M1 45h12M5 53h6" stroke="var(--pink)" stroke-width="2.5"/>
  </svg>`;
  let loader;
  const delay = setTimeout(() => {
    loader = document.createElement('div');
    loader.id = 'hamster-loader';
    loader.setAttribute('role', 'status');
    loader.innerHTML = wheel + 'Loading reactions…';
    seatPilot(loader);
    grid.before(loader);
  }, 400);
  function ready() {
    clearTimeout(delay);
    seatPilot(rocket);
    loader?.remove();
    loader = null;
  }

  function update({collection, category}) {
    if (collection !== 'hamsters') return;
    const active = Object.hasOwn(mood, category) ? category : '';
    const old = avatar.querySelector('.hammy');
    if (old?.dataset.mood === active) return;
    old?.remove();
    const src = portrait(mood[active] || 'round-eyes');
    if (!src) return;
    avatar.insertAdjacentHTML('beforeend', `<svg class="hammy" viewBox="17 -25 230 230" aria-hidden="true">
      <g transform="rotate(-6 132 90)">
        <defs><image id="hammy-art" width="278" height="239" preserveAspectRatio="xMidYMin meet"/></defs>
        ${active ? '<use href="#hammy-art"/>' : trackingFace}
      </g>
    </svg>`);
    const face = avatar.lastElementChild;
    face.dataset.mood = active;
    const art = face.querySelector('image');
    art.addEventListener('error', () => face.remove(), {once:true});
    art.setAttribute('href', src);
  }

  let pending, pointer;
  function follow() {
    pending = null;
    const gaze = avatar.querySelector('.hammy-gaze');
    if (!gaze || reduce.matches) return;
    const box = avatar.getBoundingClientRect();
    if (box.bottom < 0) return;
    const x = pointer.clientX - box.left - box.width / 2;
    const y = pointer.clientY - box.top - box.height * .3;
    const scale = Math.max(70, Math.hypot(x, y));
    gaze.style.transform = 'translate(' + x * 8 / scale + 'px,' + y * 5 / scale + 'px)';
  }
  document.addEventListener('pointermove', event => {
    if (event.pointerType !== 'mouse' || reduce.matches || !avatar.classList.contains('hamsters')) return;
    pointer = event;
    if (!pending) pending = requestAnimationFrame(follow);
  }, {passive:true});
  function centerEyes() {
    cancelAnimationFrame(pending);
    pending = pointer = null;
    avatar.querySelector('.hammy-gaze')?.style.removeProperty('transform');
  }
  document.documentElement.addEventListener('pointerleave', centerEyes);
  window.addEventListener('blur', centerEyes);
  reduce.addEventListener('change', centerEyes);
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
    <clipPath id="pilot-window"><circle cx="37" cy="43" r="17"/></clipPath>
    <image x="16" y="29" width="42" height="36" clip-path="url(#pilot-window)"/>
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
  return {ready, update};
})();

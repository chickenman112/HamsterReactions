// Shared by the standalone gallery and the signed-in picker. Let each host
// resolve its own assets, including authenticated files and offline packs.
const ReactionAnimations = (() => {
  'use strict';

  function observe(grid, {load, poster}) {
    const watched = new Map();

    function stop(img, state) {
      if (!state.controller) return;
      state.controller.abort();
      state.controller = null;
      img.onerror = null;
      img.removeAttribute('src');
      img.removeAttribute('title');
    }

    async function update(img, inView) {
      const state = watched.get(img);
      if (!state) return;
      state.inView = inView;
      if (!inView || document.hidden || !grid.contains(img)) return stop(img, state);
      if (state.controller) return;

      state.controller = new AbortController();
      const {signal} = state.controller;
      const unavailable = () => {
        if (signal.aborted) return;
        img.onerror = null;
        img.title = 'Animation unavailable. Showing the still preview.';
        img.src = poster(state.row);
      };
      try {
        const {url} = await load(state.row, signal);
        if (signal.aborted) return;
        img.onerror = unavailable;
        img.src = url;
      } catch {
        unavailable();
      }
    }

    const observer = window.IntersectionObserver && new IntersectionObserver(changes => {
      for (const change of changes) update(change.target, change.isIntersecting);
    });
    // Older web views must not fetch the whole collection at once either.
    let scheduled = false;
    function checkViewport() {
      if (scheduled) return;
      scheduled = true;
      requestAnimationFrame(() => {
        scheduled = false;
        for (const img of watched.keys()) {
          const box = img.getBoundingClientRect();
          update(img, box.bottom > 0 && box.top < innerHeight && box.right > 0 && box.left < innerWidth);
        }
      });
    }
    if (!observer) {
      window.addEventListener('scroll', checkViewport, {capture:true, passive:true});
      window.addEventListener('resize', checkViewport);
    }
    function visibilityChanged() {
      for (const [img, state] of watched) update(img, state.inView);
    }
    document.addEventListener('visibilitychange', visibilityChanged);

    let closed = false;
    function watch(img, row) {
      if (closed || !row.animation || watched.has(img)) return;
      watched.set(img, {row, inView:false, controller:null});
      if (observer) observer.observe(img);
      else checkViewport();
    }

    // Switching versions can change the bytes for an already visible animation.
    function refresh(img) {
      const state = watched.get(img);
      if (!state) return;
      stop(img, state);
      update(img, state.inView);
    }

    // After replacing the grid, release only the removed tiles. Matching
    // tiles may already have a download in flight as a search is typed.
    function reset() {
      for (const [img, state] of watched) {
        if (grid.contains(img)) continue;
        observer?.unobserve(img);
        stop(img, state);
        watched.delete(img);
      }
      if (!observer) checkViewport();
    }

    function destroy() {
      closed = true;
      observer?.disconnect();
      document.removeEventListener('visibilitychange', visibilityChanged);
      window.removeEventListener('scroll', checkViewport, true);
      window.removeEventListener('resize', checkViewport);
      for (const [img, state] of watched) stop(img, state);
      watched.clear();
    }
    return {watch, refresh, reset, destroy};
  }

  return {observe};
})();

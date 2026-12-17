// Use the gallery's existing keyboard actions. This dialog only describes them.
const ReactionShortcuts = (() => {
  'use strict';

  const shortcuts = [
    ['/', 'Focus search'],
    ['↑ ↓', 'Browse suggestions'],
    ['Enter', 'Choose a suggestion or copy the first match'],
    ['← ↑ ↓ →', 'Move between tiles'],
    ['← →', 'Change reactions in a preview'],
    ['Tab', 'Move to the next control'],
    ['Esc', 'Dismiss a panel or clear filters'],
  ];

  function attach() {
    const guide = document.getElementById('quick-guide');
    const opener = document.createElement('button');
    opener.id = 'guide-shortcuts';
    opener.type = 'button';
    opener.setAttribute('aria-haspopup', 'dialog');
    opener.setAttribute('aria-keyshortcuts', '?');
    opener.innerHTML = '<svg aria-hidden="true" viewBox="0 0 24 24"><rect x="2" y="5" width="20" height="14" rx="3"/><path d="M6 9h.1M10 9h.1M14 9h.1M18 9h.1M6 12h.1M10 12h.1M14 12h.1M18 12h.1M8 15h8"/></svg>Keyboard shortcuts<kbd aria-hidden="true">?</kbd>';
    guide.append(opener);

    const dialog = document.createElement('dialog');
    dialog.id = 'shortcuts';
    dialog.setAttribute('aria-labelledby', 'shortcut-title');
    dialog.innerHTML = `
      <div class="dialog-top">
        <svg class="keyboard-hamster" viewBox="0 0 96 72" aria-hidden="true">
          <g stroke-width="2">
            <path fill="#fff" d="M18 54Q14 40 22 25C11 14 26 2 35 14Q48 8 61 14C70 2 85 14 74 25Q82 40 78 54Z"/>
            <path stroke="#fba2b7" stroke-width="4" d="M24 19Q25 14 29 17M67 17Q71 14 72 19"/>
            <path stroke="#ffb4c8" stroke-width="5" d="M26 37h6m32 0h6"/>
            <path stroke-width="4" d="M35 29v2m26-2v2"/>
            <path d="M45 34h6l-3 2zM48 36q-4 5-7 2m7-2q4 5 7 2"/>
            <rect x="7" y="49" width="82" height="19" rx="6" fill="var(--blush)"/>
            <path stroke="var(--pink)" stroke-width="4" d="M17 58h5m7 0h5m7 0h14m7 0h5m7 0h5"/>
            <g fill="#fff">
              <path class="paw-left" d="M27 47c-2 12 18 9 13-1q-8-7-13 1Z"/>
              <path class="paw-right" d="M56 46c-5 10 15 13 13 1q-5-8-13-1Z"/>
            </g>
            <path stroke="var(--pink)" d="M7 26v9m-4-5h8M88 10v9m-4-5h8"/>
          </g>
        </svg>
        <h2 id="shortcut-title">Keyboard shortcuts</h2>
        <button type="button" class="circle" aria-label="Close shortcuts" autofocus><svg aria-hidden="true"><use href="#i-x"/></svg></button>
      </div>
      <ul></ul>`;
    const list = dialog.querySelector('ul');
    for (const [keys, description] of shortcuts) {
      const item = document.createElement('li');
      const keycaps = document.createElement('span');
      for (const key of keys.split(' ')) {
        const cap = document.createElement('kbd');
        cap.textContent = key;
        keycaps.append(cap);
      }
      item.append(description, keycaps);
      list.append(item);
    }
    document.body.append(dialog);
    dialog.querySelector('button').onclick = () => dialog.close();
    dialog.addEventListener('click', event => {
      if (event.target !== dialog) return;
      const box = dialog.getBoundingClientRect();
      if (event.clientX < box.left || event.clientX > box.right ||
          event.clientY < box.top || event.clientY > box.bottom) dialog.close();
    });
    function show() {
      // Return focus to a visible trigger when the quick guide or menu closes.
      if (!guide.hidden) document.getElementById('how-to').focus({preventScroll:true});
      if (!document.getElementById('collections').hidden) document.getElementById('switch').focus({preventScroll:true});
      dialog.showModal();
    }
    opener.onclick = show;
    document.addEventListener('keydown', event => {
      if (event.key !== '?' || event.defaultPrevented || event.repeat || event.isComposing ||
          event.ctrlKey || event.metaKey || event.altKey || document.querySelector('dialog[open]') ||
          event.target.isContentEditable || event.target.matches?.('input, textarea, select')) return;
      event.preventDefault();
      show();
    });
  }
  return {attach};
})();

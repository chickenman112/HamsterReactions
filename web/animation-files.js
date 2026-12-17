// Keep the original encoded file from first display through drag, share and copy.
// The notebook passes its session signal so a sign-out also invalidates blob URLs.
const ReactionFiles = (() => {
  'use strict';

  function cache(read, lifetime) {
    const entries = new Map();
    let bytes = 0;

    function discard(row, entry) {
      if (entries.get(row) !== entry) return;
      entries.delete(row);
      entry.controller.abort();
      if (entry.value) {
        bytes -= entry.value.file.size;
        URL.revokeObjectURL(entry.value.url);
      }
    }
    function trim() {
      for (const [row, entry] of entries) {
        if (entries.size <= 48 && bytes <= 24 * 1024 * 1024) break;
        if (!entry.users) discard(row, entry);
      }
    }
    lifetime?.addEventListener('abort', () => {
      for (const [row, entry] of entries) discard(row, entry);
    });

    function get(row, signal) {
      if (lifetime?.aborted || signal.aborted) return Promise.reject(new DOMException('Closed', 'AbortError'));
      let entry = entries.get(row);
      if (entry) {
        entries.delete(row);
      } else {
        const controller = new AbortController();
        entry = {controller, users:0};
        entry.promise = read(row, controller.signal).then(file => {
          if (controller.signal.aborted) throw new DOMException('Closed', 'AbortError');
          entry.value = {file, url:URL.createObjectURL(file)};
          bytes += file.size;
          trim();
          return entry.value;
        }).catch(error => {
          discard(row, entry);
          throw error;
        });
      }
      entries.set(row, entry);
      entry.users++;
      signal.addEventListener('abort', () => {
        if (--entry.users) return;
        if (entry.value) trim();
        else discard(row, entry);
      }, {once:true});
      return entry.promise;
    }
    return {get, peek: row => entries.get(row)?.value};
  }

  const type = row => row.animation.file.endsWith('.gif') ? 'image/gif' : 'image/webp';
  const format = row => type(row) === 'image/gif' ? 'GIF' : 'WebP';
  function canShare(file) {
    try { return !!navigator.share && !!navigator.canShare?.({files:[file]}); }
    catch { return false; }
  }
  function guidance(row, native = false) {
    if (matchMedia('(pointer: coarse)').matches) {
      return 'Share the file to Messages or touch and hold to try Copy. Check that it moves before sending.';
    }
    const rich = !native && navigator.clipboard?.write && window.ClipboardItem?.supports?.(type(row)) === false &&
      ClipboardItem.supports('text/html');
    return (rich ? 'This browser copies as rich text. ' : '') +
      'For Discord, drag the animation or attach the downloaded file.';
  }

  // A rich-text paste target can accept an inline GIF without learning the
  // protected source URL. Neither HTML nor a web custom format is a file paste.
  function richImage(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(reader.error);
      reader.onload = () => resolve(new Blob(['<img src="' + reader.result + '">'], {type:'text/html'}));
      reader.readAsDataURL(file);
    });
  }
  async function copy(row, originals) {
    if (!navigator.clipboard?.write || !window.ClipboardItem) throw Error('Clipboard unavailable');
    const mime = type(row);
    const rich = ClipboardItem.supports?.(mime) === false;
    if (rich && !ClipboardItem.supports('text/html')) throw Error('Clipboard format unavailable');
    const controller = new AbortController();
    try {
      // Start the write in the tap handler. Waiting on fetch first loses Safari's gesture.
      const file = originals.get(row, controller.signal).then(item => item.file);
      const data = rich ? {'text/html':file.then(richImage)} : {[mime]:file};
      if (rich && ClipboardItem.supports('web ' + mime)) data['web ' + mime] = file;
      // A denied write can reject before the browser consumes the data promises.
      for (const pending of Object.values(data)) pending.catch(() => {});
      await navigator.clipboard.write([new ClipboardItem(data)]);
      return rich ? format(row) + ' copied as rich text. For Discord, drag the file.' :
        'Copied ' + format(row);
    } finally {
      controller.abort();
    }
  }

  function drag(event, original, inline) {
    // Never drag a fallback poster or expose a protected URL. Keep the native
    // image drag intact, including any file the browser has already attached.
    const transfer = event.dataTransfer;
    if (!transfer || !original || event.target.src !== original.url || !event.target.naturalWidth) {
      event.preventDefault();
      return false;
    }
    const {url, file} = original;
    for (const type of ['text/uri-list', 'text/plain', 'text/html']) transfer.clearData(type);
    if (inline) transfer.setData('text/html', '<img src="' + inline + '">');
    if (!transfer.files.length) {
      try { transfer.items.add(file); } catch { /* Native image drag remains available. */ }
    }
    transfer.setData('DownloadURL', file.type + ':' + file.name + ':' + url);
    return true;
  }

  // Some browser-to-browser drags drop only HTML. Prepare that representation
  // on mouse down using the cached bytes, never a URL from the source catalog.
  function draggable(image, row, originals, used) {
    let reader;
    image.onpointerdown = event => {
      const original = originals.peek(row);
      if (!original || event.button || event.pointerType !== 'mouse') return;
      reader = new FileReader();
      reader.readAsDataURL(original.file);
    };
    image.onpointerup = image.onpointercancel = () => { reader = null; };
    image.ondragstart = event => {
      drag(event, originals.peek(row), reader?.result);
      reader = null;
    };
    image.ondragend = event => {
      if (event.dataTransfer && event.dataTransfer.dropEffect !== 'none') used(row.id);
    };
  }

  function clearDrag(image) {
    image.onpointerdown = image.onpointerup = image.onpointercancel = null;
    image.ondragstart = image.ondragend = null;
  }

  return {cache, type, format, canShare, guidance, copy, draggable, clearDrag};
})();

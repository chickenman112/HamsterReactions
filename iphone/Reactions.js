// Runs in the Scriptable app. The offline view has no network permissions.
// Only an explicit refresh opens a separate, unprivileged notebook WebView.
const files = FileManager.local();
const statePath = files.joinPath(files.libraryDirectory(), 'reactions-v1.json');
const validId = id => typeof id === 'string' && /^[a-z0-9-]{1,100}$/.test(id);

async function notice(title, message) {
  const alert = new Alert();
  alert.title = title;
  alert.message = message;
  alert.addAction('OK');
  await alert.presentAlert();
}

function preferences(data) {
  const ids = list => Array.isArray(list) && list.every(validId);
  if (data?.schemaVersion !== 1 || !ids(data.favorites) || !ids(data.recent) ||
      !data.aliases || typeof data.aliases !== 'object' || Array.isArray(data.aliases)) {
    throw Error('Invalid preferences');
  }
  const aliases = {};
  for (const [id, names] of Object.entries(data.aliases)) {
    if (!validId(id) || !Array.isArray(names) || names.length > 12 ||
        names.some(name => typeof name !== 'string' || name.length > 60)) throw Error('Invalid aliases');
    aliases[id] = names;
  }
  return {
    schemaVersion: 1, favorites: [...new Set(data.favorites)], aliases,
    recent: [...new Set(data.recent)].slice(0, 36),
  };
}

function readState() {
  if (!files.fileExists(statePath)) return { schemaVersion: 1, favorites: [], aliases: {}, recent: [] };
  const stored = JSON.parse(files.readString(statePath));
  return { ...preferences(stored), updated: stored.updated, origin: stored.origin };
}

async function importPreferences(state) {
  const [path] = await DocumentPicker.open(['public.json', 'public.plain-text']);
  if (!path) return null;
  // Scriptable reports kilobytes.
  if (files.fileSize(path) > 5000) throw Error('Unexpected file size');
  const incoming = preferences(JSON.parse(files.readString(path)));
  const recent = [...new Set([...state.recent, ...incoming.recent])].slice(0, 36);
  return { ...incoming, recent, origin: state.origin };
}

async function refresh(state) {
  const prompt = new Alert();
  prompt.title = 'Refresh favorites';
  prompt.message = 'Enter the HTTPS address of your compatible notebook. Sign in if needed, then tap Done once Reactions opens. Only your stars will be read.';
  prompt.addTextField('Notebook address', state.origin || '');
  prompt.addAction('Open notebook');
  prompt.addCancelAction('Cancel');
  if (await prompt.presentAlert() < 0) return null;
  const address = prompt.textFieldValue(0).trim();
  const match = /^https:\/\/([a-z0-9.-]+)(?:\/[^?#]*)?$/i.exec(address);
  if (!match) throw Error('Expected an HTTPS notebook address');
  const origin = 'https://' + match[1].toLowerCase();
  const notebook = new WebView();
  await notebook.loadURL(origin + '/toolbox/reactions/');
  await notebook.present();
  // Never read a login page, cookies or a redirect target. Only accept the
  // owner API's JSON, including a confirmed empty list when stars were cleared.
  const response = await notebook.evaluateJavaScript(`
    (async () => {
      if (location.origin !== ${JSON.stringify(origin)} || location.pathname !== '/toolbox/reactions/') return null;
      const r = await fetch('/api/reactions/favorites', {
        cache: 'no-store', credentials: 'same-origin', redirect: 'error', signal: AbortSignal.timeout(12000)
      });
      if (!r.ok || !r.headers.get('content-type')?.includes('application/json')) return null;
      return (await r.json()).favorites ?? null;
    })().then(completion, () => completion(null));
  `, true);
  return { ...preferences({ ...state, favorites: response }), origin };
}

async function pick(folder, state, saved) {
  const view = new WebView();
  // Install the bridge on this local view only. Never use a URL as a filesystem path.
  view.shouldAllowRequest = request => {
    const match = /^reactions:\/\/copy\/([a-z0-9-]{1,100})$/.exec(request.url);
    if (!match) return request.url.startsWith('file:') || request.url === 'about:blank';
    const id = match[1];
    let failed = false;
    try {
      const png = files.readImage(files.joinPath(folder, 'media/' + id + '.png'));
      if (!png) throw Error('Missing image');
      Pasteboard.copyImage(png);
    } catch { failed = true; }
    if (!failed) {
      state.recent = [id, ...state.recent.filter(key => key !== id)].slice(0, 36);
      try { files.writeString(statePath, JSON.stringify(state)); } catch { /* Copy still succeeded. */ }
    }
    view.evaluateJavaScript('window.picker.copied(' + JSON.stringify(id) + ',' + failed + ')');
    return false;
  };
  await view.loadFile(files.joinPath(folder, 'index.html'));
  const { favorites, aliases, recent, updated } = state;
  await view.evaluateJavaScript('window.picker.start(' + JSON.stringify({ favorites, aliases, recent, updated, saved }) + ')');
  await view.present();
  return view.evaluateJavaScript('window.picker.next()');
}

async function main() {
  // File bookmarks are app-specific. Open URLs runs this in Scriptable, not
  // in the separate Shortcuts extension. A direct folder pick also works once.
  let folder = files.bookmarkExists('Reactions') ? files.bookmarkedPath('Reactions') : await DocumentPicker.openFolder();
  if (!folder) return;
  if (files.fileExists(files.joinPath(folder, 'picker/index.html'))) folder = files.joinPath(folder, 'picker');
  if (!files.fileExists(files.joinPath(folder, 'index.html'))) {
    return notice('Choose the picker folder', 'Unzip the pack in On My iPhone. Set the Reactions file bookmark in Scriptable to the picker folder.');
  }
  let state = readState(), saved = false;
  while (true) {
    const next = await pick(folder, state, saved);
    saved = false;
    if (!next) return;
    if (next.action === 'share' || next.action === 'message') {
      if (typeof next.file !== 'string' || !/^media\/[a-z0-9-]{1,100}\.(gif|webp)$/.test(next.file)) {
        throw Error('Invalid animation');
      }
      const path = files.joinPath(folder, next.file);
      if (!files.fileExists(path)) return notice('Animation missing', 'Restore the offline pack to share the original animation.');
      // Pass the original file, never a decoded frame. Message.send() opens
      // the iOS composer with no recipients and requires user confirmation.
      if (next.action === 'message') {
        try {
          const message = new Message();
          message.addFileAttachment(path);
          await message.send();
        } catch {
          await notice('Message unavailable', 'Try Share GIF or attach the original file from Files.');
        }
      } else {
        try { await ShareSheet.present([path]); }
        catch { await notice('Sharing unavailable', 'Attach the original animation from the picker’s media folder in Files.'); }
      }
      return;
    }
    if (next.action !== 'refresh' && next.action !== 'import') return;
    try {
      const incoming = next.action === 'refresh' ? await refresh(state) : await importPreferences(state);
      if (!incoming) continue;
      incoming.updated = Date.now();
      files.writeString(statePath, JSON.stringify(incoming));
      state = incoming;
      saved = true;
    } catch {
      await notice('Favorites unchanged', next.action === 'import'
        ? 'In the gallery, choose Save for iPhone and import the new reaction-preferences.json.'
        : 'Check your notebook address and sign-in, or use Import from Files.');
    }
  }
}

try { await main(); }
catch {
  await notice('Couldn’t open Reactions', 'Check your Reactions file bookmark and make sure the complete picker folder is saved on this iPhone.');
}
Script.complete();

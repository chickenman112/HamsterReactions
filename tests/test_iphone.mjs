// Run against an extracted iPhone pack. WebKit loads the actual file URLs
// offline. Only the Scriptable APIs and signed-in notebook are simulated.
import assert from 'node:assert/strict';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { runInNewContext } from 'node:vm';
import { webkit } from 'playwright';

// npm run test:iphone -- --synthetic exercises both motion formats without
// needing a private pack. The animations loop between solid red and blue.
function syntheticPack() {
  const root = mkdtempSync(join(tmpdir(), 'iphone-picker-'));
  const picker = join(root, 'picker');
  mkdirSync(join(picker, 'media'), {recursive:true});
  for (const file of ['index.html', 'picker.css', 'picker.js']) {
    copyFileSync(new URL('../iphone/' + file, import.meta.url), join(picker, file));
  }
  copyFileSync(new URL('../reaction-search.js', import.meta.url), join(picker, 'reaction-search.js'));
  copyFileSync(new URL('../web/celebration.js', import.meta.url), join(picker, 'celebration.js'));
  const script = readFileSync(new URL('../iphone/Reactions.js', import.meta.url), 'utf8');
  writeFileSync(join(root, 'Reactions.scriptable'), JSON.stringify({script}));
  const images = {
    png: 'iVBORw0KGgoAAAANSUhEUgAAAAkAAAAICAIAAACkr0LiAAAAEklEQVR4nGP8z4ATMOGWGjJyAOYBAQ/fmq9zAAAAAElFTkSuQmCC',
    gif: 'R0lGODlhCQAIAIEAAP8AAAAAAAAAAAAAACH/C05FVFNDQVBFMi4wAwEAAAAh+QQADgAAACwAAAAACQAIAAAIEAABCBxIsKDBgwgTKlxoMCAAIfkEAQ4AAQAsAAAAAAkACACBAAD/AAAAAAAAAAAACBAAAQgcSLCgwYMIEypcaDAgADs=',
    webp: 'UklGRoQAAABXRUJQVlA4WAoAAAACAAAACAAABwAAQU5JTQYAAAAAAAAAAABBTk1GKAAAAAAAAAAAAAgAAAcAAIwAAAJWUDhMDwAAAC8IwAEABxD9j/4HIqL/AQBBTk1GKAAAAAAAAAAAAAgAAAcAAIwAAABWUDhMDwAAAC8IwAEABxDR//4HIqL/AQA=',
  };
  const rows = Array.from({length:38}, (_, i) => {
    const id = 'sample-' + i;
    function asset(ext) {
      const file = 'media/' + id + '.' + ext;
      writeFileSync(join(picker, file), Buffer.from(images[ext], 'base64'));
      return {file};
    }
    return {id, title:'Sample ' + i, category:'Happy', tags:[], collection:'samples',
      ...asset('png'), animation:i < 2 ? undefined : asset(i % 2 ? 'webp' : 'gif')};
  });
  writeFileSync(join(picker, 'catalog.js'), 'window.REACTIONS = ' + JSON.stringify(rows) + ';');
  return root;
}

const synthetic = process.argv[2] === '--synthetic';
const root = synthetic ? syntheticPack() :
  process.argv[2] ? resolve(process.argv[2]) : fileURLToPath(new URL('../work/iphone-check', import.meta.url));
const folder = join(root, 'picker');
const script = JSON.parse(readFileSync(join(root, 'Reactions.scriptable'), 'utf8')).script;
assert.equal(script, readFileSync(new URL('../iphone/Reactions.js', import.meta.url), 'utf8'), 'Rebuild the pack after editing');
assert.equal(readFileSync(join(folder, 'picker.js'), 'utf8'),
  readFileSync(new URL('../iphone/picker.js', import.meta.url), 'utf8'), 'Rebuild the pack after editing');
const browser = await webkit.launch();
const errors = [];
const copies = [], shares = [], alerts = [], drafts = [];
let stored, incoming, stars, loginRedirect, missing;
let step = 0;

// These file operations leave the installed pack and all personal data alone.
const files = {
  libraryDirectory: () => '/virtual',
  joinPath: join,
  bookmarkExists: name => name === 'Reactions',
  bookmarkedPath: () => folder,
  fileExists: path => path.endsWith('reactions-v1.json') ? !!stored : path !== missing && existsSync(path),
  fileSize: () => incoming.length / 1024,
  readString: path => path === 'incoming.json' ? incoming : stored,
  writeString: (path, value) => { assert.ok(path.endsWith('reactions-v1.json')); stored = value; },
  readImage: path => {
    assert.equal(readFileSync(path).subarray(1, 4).toString(), 'PNG');
    return path;
  },
};

class WebView {
  async loadFile(path) {
    const page = this.page = await browser.newPage({
      viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, offline: true, locale: 'en-US',
    });
    page.setDefaultTimeout(4500);
    page.on('pageerror', error => errors.push(error.message));
    page.on('request', request => {
      const url = request.url();
      if (url.startsWith('file:')) return;
      if (!url.startsWith('reactions://copy/') || this.shouldAllowRequest({ url }) !== false) errors.push(url);
    });
    await page.goto(pathToFileURL(path).href);
    await page.waitForFunction(() => !!window.picker);
  }
  async loadURL(url) {
    assert.equal(url, 'https://notebook.example/toolbox/reactions/');
    assert.equal(this.shouldAllowRequest, undefined);
    this.location = new URL(loginRedirect ? 'https://signin.example/' : url);
  }
  async evaluateJavaScript(code, callback) {
    if (this.page) return this.page.evaluate(code);
    assert.equal(callback, true);
    return new Promise((completion, reject) => {
      runInNewContext(code, {
        location: this.location, completion, AbortSignal,
        fetch: async (url, options) => {
          if (loginRedirect || url !== '/api/reactions/favorites' || options.redirect !== 'error') {
            return reject(Error('Unexpected notebook request'));
          }
          return Response.json({ favorites: stars });
        },
      });
    });
  }
  async present() {
    if (!this.page) return;
    const action = actions[step++];
    assert.ok(action, 'Unexpected extra view');
    try { await action(this.page); }
    catch (error) { errors.push(error); throw error; }
  }
}

async function run() {
  const host = {
    WebView, FileManager: { local: () => files },
    Alert: class {
      addTextField() {}
      addAction() {}
      addCancelAction() {}
      textFieldValue() { return 'https://notebook.example/'; }
      async presentAlert() { alerts.push(this.title); return 0; }
    },
    DocumentPicker: { open: async () => ['incoming.json'] },
    Pasteboard: { copyImage: image => copies.push(image) },
    ShareSheet: { present: async ([file]) => shares.push(file) },
    Message: class {
      addFileAttachment(file) { this.file = file; }
      async send() { drafts.push({file:this.file, recipients:this.recipients}); }
    },
    Script: { complete() {} },
  };
  // Surface mock and assertion failures even if caught by the app's error handler.
  const before = alerts.length;
  await runInNewContext('(async () => {\n' + script + '\n})()', host);
  if (errors.length) throw errors[0];
  assert.ok(!alerts.slice(before).includes('Couldn’t open Reactions'), 'Picker failed in step ' + step);
}

const actions = [];
async function sync(page, button) {
  await page.tap('#sync');
  assert.equal(await page.locator('#actions button').first().innerText(), 'Import from Files');
  assert.match(await page.innerText('#description'), /Save for iPhone.*reaction-preferences\.json/);
  await page.getByRole('button', { name: button }).tap();
  assert.equal(await page.innerText('#heading'), 'Tap Done in Scriptable');
}
try {
  let firstId, firstFile, secondId, count, animation, sharedCollections;
  // Animated tiles keep their file in data-animation while the observer
  // pauses them offscreen or behind a sheet.
  const tileFile = image => image.evaluate(img => img.dataset.animation || img.getAttribute('src'));
  actions.push(async page => {
    count = await page.evaluate(() => window.REACTIONS.length);
    assert.equal(await page.innerText('#count'), count.toLocaleString('en-US') + (count === 1 ? ' reaction' : ' reactions'));
    assert.equal(await page.locator('.tile').count(), Math.min(36, count));
    if (count > 36) {
      await page.tap('#more');
      assert.equal(await page.locator('.tile').count(), Math.min(72, count));
    }
    const customNames = await page.evaluate(() => Object.fromEntries(window.REACTIONS
      .filter(row => row.collectionName).map(row => [row.collection, row.collectionName])));
    const keys = await page.evaluate(() => [...new Set(window.REACTIONS.map(row => row.collection))]);
    const single = keys.length === 1;
    assert.equal(await page.isVisible('#collection'), !single);
    if (single) {
      const title = await page.locator('#collection option').last().textContent();
      assert.equal(await page.innerText('h1'), title);
      assert.equal(await page.title(), customNames[keys[0]] || title);
    }
    assert.ok(await page.locator('#portraits img').count() <= 3);
    for (const [slug, title] of Object.entries(customNames)) {
      if (!single) {
        await page.selectOption('#collection', slug);
        assert.equal(await page.locator('#collection option:checked').textContent(), title);
        assert.equal(await page.locator('#label').textContent(), title);
      }
      const size = await page.evaluate(key => window.REACTIONS
        .filter(row => row.collection === key || row.alsoIn?.includes(key)).length, slug);
      assert.equal(await page.innerText('#count'), size.toLocaleString('en-US') + (size === 1 ? ' reaction' : ' reactions'));
      assert.ok((await page.locator('.tile').first().getAttribute('aria-label')).endsWith(' · ' + title));
    }
    for (const width of [320, 375, 390, 430]) {
      await page.setViewportSize({ width, height: 844 });
      for (const name of single ? ['all'] : ['all', ...keys]) {
        if (!single) await page.selectOption('#collection', name);
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth &&
          document.querySelector('nav').scrollWidth <= document.querySelector('nav').clientWidth));
        assert.ok(await page.locator('.tile').count());
      }
    }
    if (!single) await page.selectOption('#collection', 'all');
    if (count >= 72 && keys.includes('hamsters') && keys.includes('goobers')) {
      await page.fill('#query', 'crying thumbs up');
      assert.ok(await page.locator('.tile').count());
      await page.fill('#query', 'ok');
      assert.equal((await page.locator('.title').first().innerText()).toLowerCase(), 'ok');
    }
    await page.fill('#query', '');
    // Prefer a shared picture, including a borrowed core ID in a standalone pack.
    const target = await page.evaluate(() => window.REACTIONS.find(row =>
      row.alsoIn?.length || (row.publicPack && !row.id.startsWith(row.collection + '-'))) ||
      window.REACTIONS.find(row => row.publicPack) || window.REACTIONS[0]);
    firstId = target.id;
    firstFile = target.animation?.file || target.file;
    secondId = await page.evaluate(id => window.REACTIONS.find(row => row.id !== id)?.id || id, firstId);
    sharedCollections = target.alsoIn ? [target.collection, ...target.alsoIn] : [];
    if (!single) await page.selectOption('#collection', target.alsoIn?.[0] || target.collection);
    await page.fill('#query', target.title);
    await page.locator(`.tile:has(img[src="${firstFile}"], img[data-animation="${firstFile}"])`).tap();
    if (target.animation) await page.getByText('Copy Still PNG').tap();
    await page.getByText(/Copied PNG/).waitFor();
    await page.locator('#copy-confetti').waitFor();
    assert.equal(copies[0], join(folder, 'media', firstId + '.png'));
    incoming = JSON.stringify({schemaVersion: 1, favorites: [secondId], recent: [secondId],
      aliases: { [firstId]: ['named on desktop'] }});
    await sync(page, 'Import from Files');
  }, async page => {
    await page.getByText(/Synced · 1 favorite in this pack/).waitFor();
    assert.equal(await page.locator('.tile .mark').count(), 1);
    await page.tap('#recent');
    assert.equal(await page.locator('.tile').count(), Math.min(count, 2));
    assert.equal(await tileFile(page.locator('.tile img').first()), firstFile);
    await page.tap('#recent');
    await page.fill('#query', 'named on desktop');
    assert.equal(await tileFile(page.locator('.tile img').first()), firstFile);
    stars = [firstId];
    await sync(page, 'Refresh favorites');
  }, async page => {
    await page.tap('#favorites');
    assert.equal(await tileFile(page.locator('.tile img')), firstFile);
    for (const key of sharedCollections) {
      await page.selectOption('#collection', key);
      assert.equal(await tileFile(page.locator('.tile img')), firstFile);
    }
    loginRedirect = true;
    await sync(page, 'Refresh favorites');
  }, async page => {
    assert.equal(alerts.at(-1), 'Favorites unchanged');
    assert.deepEqual(JSON.parse(stored).favorites, [firstId]);
    incoming = '{"schemaVersion":1,"favorites":["../outside"]}';
    await sync(page, 'Import from Files');
  }, async page => {
    assert.deepEqual(JSON.parse(stored).favorites, [firstId]);
    assert.equal(alerts.filter(name => name === 'Favorites unchanged').length, 2);
    loginRedirect = false;
    stars = [];
    await sync(page, 'Refresh favorites');
  }, async page => {
    assert.equal(await page.locator('.tile .mark').count(), 0);
    assert.deepEqual(JSON.parse(stored).favorites, []);
    const files = await page.evaluate(() => window.REACTIONS
      .filter(row => row.animation).map(row => row.animation.file));
    const total = files.length;
    if (!total) return assert.equal(await page.isVisible('#motion'), false);
    await page.tap('#motion');
    assert.equal(await page.innerText('#count'), total.toLocaleString('en-US') + (total === 1 ? ' reaction' : ' reactions'));
    const tiles = page.locator('.tile'), images = tiles.locator('img');
    const count = Math.min(total, 36);
    assert.equal(await images.count(), count);
    if (synthetic) {
      await page.waitForFunction(() => document.querySelector('.tile img').naturalWidth > 0);
      assert.equal(await images.last().getAttribute('src'), null, 'Fetched an offscreen animation');
      for (const ext of ['gif', 'webp']) {
        const img = page.locator('.tile img[src$=".' + ext + '"]').first();
        const first = await img.screenshot();
        let moving = false;
        for (let i = 0; i < 10 && !moving; i++) {
          await page.waitForTimeout(60);
          moving = !first.equals(await img.screenshot());
        }
        assert.ok(moving, ext + ' did not advance frames in the grid');
      }
      await tiles.last().scrollIntoViewIfNeeded();
      await page.waitForFunction(() => document.querySelector('.tile:last-child img').naturalWidth > 0);
      assert.equal(await images.first().getAttribute('src'), null, 'Kept a scrolled-away animation active');
    }
    // Blank searches interleave collections and put recent picks first.
    for (let i = 0; i < count; i++) {
      await tiles.nth(i).scrollIntoViewIfNeeded();
      await page.waitForFunction(i => document.querySelectorAll('.tile img')[i].naturalWidth > 0, i);
      const file = await images.nth(i).getAttribute('src');
      assert.ok(files.includes(file), 'Gallery tile did not use an original animation');
      if (i === 0) animation = file;
      await tiles.nth(i).tap();
      await page.waitForFunction(() => document.querySelector('#preview').naturalWidth > 0);
      assert.equal(await page.getAttribute('#preview', 'src'), file);
      await page.tap('#close');
    }
    const share = animation.endsWith('.gif') ? 'Share GIF' : 'Share WebP';
    await page.locator('.tile').first().tap();
    assert.equal(await page.locator('#actions button').first().innerText(), share);
    assert.match(await page.innerText('#description'), /touch and hold/i);
    assert.equal(copies.length, 1, 'Opening an animation copied a still');
    await page.getByText('Copy Still PNG').tap();
    await page.getByText(/Copied PNG/).waitFor();
    assert.equal(copies.at(-1), join(folder, animation.replace(/\.[^.]+$/, '.png')));
    await page.locator('.tile').first().tap();
    await page.getByText(share).tap();
    await page.getByText('Cancel').tap();
    assert.equal(await page.evaluate(() => window.picker.next()), null);
    await page.locator('.tile').first().tap();
    await page.getByText(share).tap();
  });
  await run();
  if (synthetic) {
    actions.push(async page => {
      await page.tap('#motion');
      await page.locator('.tile:has(img[src$=".gif"])').first().tap();
      await page.getByText('Compose in Messages').tap();
      assert.match(await page.innerText('#description'), /open Messages with the GIF attached/);
    }, async page => {
      await page.tap('#motion');
      await page.locator('.tile:has(img[src$=".webp"])').first().tap();
      assert.equal(await page.getByText('Compose in Messages').count(), 0);
      missing = join(folder, await page.getAttribute('#preview', 'src'));
      await page.getByText('Share WebP').tap();
    });
    await run();
    await run();
    assert.equal(alerts.at(-1), 'Animation missing');
    assert.deepEqual(drafts, [{file:join(folder, animation), recipients:undefined}]);
    assert.equal(copies.length, 2, 'A native handoff silently copied a PNG');
  }
  assert.equal(step, actions.length);
  assert.deepEqual(shares, animation ? [join(folder, animation)] : []);
  assert.deepEqual(errors, []);
  console.log('WebKit offline pack passed for', count, 'reactions. Simulated Scriptable copy, sync, import and share boundaries.');
} finally {
  await browser.close();
  if (synthetic) rmSync(root, {recursive:true, force:true});
}

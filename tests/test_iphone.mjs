// Run against an extracted iPhone pack. WebKit loads the actual file URLs
// offline. Only the Scriptable APIs and signed-in notebook are simulated.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { runInNewContext } from 'node:vm';
import { webkit } from 'playwright';

const root = process.argv[2] ? resolve(process.argv[2]) : fileURLToPath(new URL('../work/iphone-check', import.meta.url));
const folder = join(root, 'picker');
const script = JSON.parse(readFileSync(join(root, 'Reactions.scriptable'), 'utf8')).script;
assert.equal(script, readFileSync(new URL('../iphone/Reactions.js', import.meta.url), 'utf8'), 'Rebuild the pack after editing');
const browser = await webkit.launch();
const errors = [];
const copies = [], shares = [], alerts = [];
let stored, incoming, stars, loginRedirect;
let step = 0;

// These file operations leave the installed pack and all personal data alone.
const files = {
  libraryDirectory: () => '/virtual',
  joinPath: join,
  bookmarkExists: name => name === 'Reactions',
  bookmarkedPath: () => folder,
  fileExists: path => path.endsWith('reactions-v1.json') ? !!stored : existsSync(path),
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
  let firstId, secondId, count, animation, sharedCollections;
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
    secondId = await page.evaluate(id => window.REACTIONS.find(row => row.id !== id)?.id || id, firstId);
    sharedCollections = target.alsoIn ? [target.collection, ...target.alsoIn] : [];
    if (!single) await page.selectOption('#collection', target.alsoIn?.[0] || target.collection);
    await page.fill('#query', target.title);
    await page.locator(`.tile:has(img[src="media/${firstId}.png"])`).tap();
    await page.getByText(/Copied PNG/).waitFor();
    assert.equal(copies[0], join(folder, 'media', firstId + '.png'));
    incoming = JSON.stringify({schemaVersion: 1, favorites: [secondId], recent: [secondId],
      aliases: { [firstId]: ['named on desktop'] }});
    await sync(page, 'Import from Files');
  }, async page => {
    await page.getByText(/Synced · 1 favorite in this pack/).waitFor();
    assert.equal(await page.locator('.tile .mark').count(), 1);
    await page.tap('#recent');
    assert.equal(await page.locator('.tile').count(), Math.min(count, 2));
    assert.equal(await page.locator('.tile img').first().getAttribute('src'), 'media/' + firstId + '.png');
    await page.tap('#recent');
    await page.fill('#query', 'named on desktop');
    assert.equal(await page.locator('.tile img').first().getAttribute('src'), 'media/' + firstId + '.png');
    stars = [firstId];
    await sync(page, 'Refresh favorites');
  }, async page => {
    await page.tap('#favorites');
    assert.equal(await page.locator('.tile img').getAttribute('src'), 'media/' + firstId + '.png');
    for (const key of sharedCollections) {
      await page.selectOption('#collection', key);
      assert.equal(await page.locator('.tile img').getAttribute('src'), 'media/' + firstId + '.png');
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
    const byStill = await page.evaluate(() => Object.fromEntries(window.REACTIONS
      .filter(row => row.animation).map(row => [row.file, row.animation.file])));
    const total = Object.keys(byStill).length;
    if (!total) return assert.equal(await page.isVisible('#motion'), false);
    await page.tap('#motion');
    assert.equal(await page.innerText('#count'), total.toLocaleString('en-US') + (total === 1 ? ' reaction' : ' reactions'));
    // Blank searches interleave collections and put recent picks first.
    const animations = (await page.locator('.tile img').evaluateAll(imgs => imgs.map(img => img.getAttribute('src'))))
      .map(file => byStill[file]);
    assert.equal(animations.length, Math.min(total, 36));
    for (let i = 0; i < animations.length; i++) {
      await page.locator('.tile').nth(i).tap();
      await page.waitForFunction(() => document.querySelector('#preview').naturalWidth > 0);
      assert.equal(await page.getAttribute('#preview', 'src'), animations[i]);
      await page.tap('#close');
    }
    animation = animations[0];
    const share = animation.endsWith('.gif') ? 'Share GIF' : 'Share WebP';
    await page.locator('.tile').first().tap();
    await page.getByText('Copy still PNG').tap();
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
  assert.equal(step, actions.length);
  assert.deepEqual(shares, animation ? [join(folder, animation)] : []);
  assert.deepEqual(errors, []);
  console.log('WebKit offline pack passed for', count, 'reactions. Simulated Scriptable copy, sync, import and share boundaries.');
} finally {
  await browser.close();
}

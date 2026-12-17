// Serve only the real UI and generated two-color fixtures. No private catalog is needed.
import assert from 'node:assert/strict';
import { chromium, webkit, devices } from 'playwright';
import { fileURLToPath } from 'node:url';

const media = {
  gif: 'R0lGODlhCAAIAIEAABHM/wAAAAAAAAAAACH/C05FVFNDQVBFMi4wAwEAAAAh+QQAEAAAACwAAAAACAAIAAAIDwABCBxIsKDBgwgTKkwYEAAh+QQBEAABACwAAAAACAAIAIGbGcwAAAAAAAAAAAAIDwABCBxIsKDBgwgTKkwYEAA7',
  webp: 'UklGRogAAABXRUJQVlA4WAoAAAACAAAABwAABwAAQU5JTQYAAAAAAAAAAABBTk1GKgAAAAAAAAAAAAcAAAcAAKAAAAJWUDhMEQAAAC8HwAEAB1DmRvS//4GI6H8AAEFOTUYqAAAAAAAAAAAABwAABwAAoAAAAFZQOEwRAAAALwfAAQAH0Ixulrn/gYjofwAA',
  png: 'iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAFElEQVR4nGMUPPOfARtgwio6aCUAdlEB7L6ChI0AAAAASUVORK5CYII=',
};
const rows = Array.from({length:100}, (_, i) => ({
  id:'example-' + i, title:'Example ' + i, category:'Sad', tags:[], collection:'chickens',
  file:`samples/${i}.png`, scene:true,
  ...(i && {animation:{file:`samples/${i}.${i === 2 ? 'webp' : 'gif'}`}}),
}));

// Exercise sign-out during a pending request and the old-webview fallback
// without needing a live account or timing real network delays.
async function checkLifecycle(png) {
  window.IntersectionObserver = undefined;
  const frame = () => new Promise(resolve => requestAnimationFrame(resolve));
  const grid = document.createElement('div');
  const img = new Image(10, 10);
  img.style.cssText = 'position:fixed; top:110vh; left:10px';
  grid.append(img);
  document.body.append(grid);
  const pending = [];
  const playback = ReactionAnimations.observe(grid, {
    load: (_, signal) => new Promise((resolve, reject) => pending.push({resolve, reject, signal})),
    poster: () => 'data:image/png;base64,' + png,
  });
  playback.watch(img, {animation:{}});
  await frame();
  if (pending.length) throw Error('Requested offscreen animation');
  img.style.top = '10px';
  window.dispatchEvent(new Event('resize'));
  await frame();
  pending[0].reject(Error('Unavailable'));
  await frame();
  if (!img.title.includes('still preview') || !img.src.startsWith('data:image/png')) throw Error('Missing preview warning');
  Object.defineProperty(document, 'hidden', {configurable:true, value:true});
  document.dispatchEvent(new Event('visibilitychange'));
  if (img.src || !pending[0].signal.aborted) throw Error('Hidden tab retained an image');
  delete document.hidden;
  document.dispatchEvent(new Event('visibilitychange'));
  playback.destroy();
  pending[1].resolve({url:'data:image/gif;base64,'});
  await frame();
  if (img.src || !pending[1].signal.aborted) throw Error('A stale request restored an image after sign-out');
}

for (const engine of [chromium, webkit]) {
  const browser = await engine.launch();
  try {
    const page = await browser.newPage(engine === webkit ? devices['iPhone 13'] : {viewport:{width:1280, height:800}});
    page.setDefaultTimeout(6000);
    const requests = [], errors = [], launcher = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.addInitScript(() => {
      // Hold the synthetic grid in catalog order so viewport boundaries stay reproducible.
      Math.random = () => 0;
      Object.defineProperty(navigator, 'canShare', {value: ({files}) =>
        files.length === 1 && files[0] instanceof File && files[0].type.startsWith('image/')});
      Object.defineProperty(navigator, 'share', {value: async payload => {
        const [file] = payload.files;
        window.shareResult = [Object.keys(payload), file.name, file.type,
          btoa(String.fromCharCode(...new Uint8Array(await file.arrayBuffer())))];
      }});
    });
    await page.route(/^https?:/, route => {
      const {origin, pathname} = new URL(route.request().url());
      if (origin === 'https://gallery.test') {
        if (pathname === '/copy-animation') {
          const request = route.request(), headers = request.headers();
          launcher.push([request.method(), headers['x-reaction-id'], headers['x-reaction-clipboard'], request.postData()]);
          return route.fulfill({status:launcher.length === 1 ? 204 : 503});
        }
        if (pathname === '/catalog.js') return route.fulfill({
          contentType:'text/javascript', body:`window.REACTIONS = ${JSON.stringify(rows)};
            REACTIONS[3].animation.data = 'data:image/gif;base64,${media.gif}';
            REACTIONS[4].animation.url = URL.createObjectURL(new Blob([
              Uint8Array.from(atob('${media.gif}'), c => c.charCodeAt(0))
            ], {type:'image/gif'}));`,
        });
        if (['/visual-matches.js', '/packs/index.js'].includes(pathname)) {
          return route.fulfill({contentType:'text/javascript', body:''});
        }
        if (/^\/(index\.html|reaction-search\.js|web\/[\w-]+\.(css|js))$/.test(pathname)) {
          return route.fulfill({path:fileURLToPath(new URL('..' + pathname, import.meta.url))});
        }
        const match = pathname.match(/^\/samples\/\d+\.(png|gif|webp)$/);
        if (match) {
          requests.push(pathname);
          return route.fulfill({contentType:'image/' + match[1], body:Buffer.from(media[match[1]], 'base64'),
            headers:{'Cache-Control':'no-store'}});
        }
      }
      errors.push(route.request().url());
      return route.abort();
    });
    await page.goto('https://gallery.test/index.html');
    const tiles = page.locator('#grid .well img');
    await tiles.first().waitFor();
    assert.equal(await tiles.count(), rows.length);
    const gif = tiles.nth(1);
    await page.waitForFunction(() => [...document.querySelectorAll('#grid .well img')].slice(0, 4)
      .every(img => img.naturalWidth > 0));
    const first = await tiles.evaluateAll(imgs => imgs.slice(1, 4).map(img => img.src));
    assert.ok(first.every(src => /^(blob:|data:)/.test(src)), 'Use the local animation bytes');
    assert.deepEqual(await page.evaluate(urls => Promise.all(urls.map(async url =>
      (await (await fetch(url)).blob()).type)), first), ['image/gif', 'image/webp', 'image/gif']);
    assert.equal(await tiles.last().getAttribute('src'), null);
    assert.ok(!requests.some(url => /\/([1-9]\d*\.png|99\.gif)$/.test(url)), requests.join(', '));
    const box = await gif.boundingBox();
    const clip = {x:box.x + box.width / 2, y:box.y + box.height / 2, width:8, height:8};
    const frame = await page.screenshot({clip});
    let moving = false;
    for (let i = 0; i < 15 && !moving; i++) {
      await page.waitForTimeout(50);
      moving = !frame.equals(await page.screenshot({clip}));
    }
    assert.ok(moving, 'The visible GIF should change frames');
    if (engine === chromium) {
      // Use a real pointer drag. Scripted DragEvents alone can't tell us
      // whether the browser keeps file bytes across the drop boundary.
      await page.evaluate(() => {
        const target = document.createElement('div');
        target.id = 'drop-target';
        target.style.cssText = 'position:fixed;right:20px;bottom:20px;background:white;width:120px;height:120px;z-index:20';
        document.body.append(target);
        document.addEventListener('dragstart', async event => {
          const transfer = event.dataTransfer;
          const file = transfer.files[0];
          window.dragged = {download:transfer.getData('DownloadURL'), type:file?.type,
            bytes:file && btoa(String.fromCharCode(...new Uint8Array(await file.arrayBuffer())))};
        }, {once:true});
        target.ondragover = event => event.preventDefault();
        target.ondrop = async event => {
          event.preventDefault();
          const transfer = event.dataTransfer;
          const file = transfer.files[0];
          const data = transfer.types.map(type => [type, transfer.getData(type)]);
          window.dropped = {data, type:file?.type, name:file?.name,
            bytes:file && btoa(String.fromCharCode(...new Uint8Array(await file.arrayBuffer())))};
        };
      });
      await page.mouse.move(box.x + box.width/2, box.y + box.height/2);
      await page.mouse.down();
      await page.waitForTimeout(70);
      await page.mouse.move(1200, 700, {steps:10});
      await page.mouse.move(1201, 701);
      await page.mouse.up();
      await page.waitForFunction(() => window.dropped && window.dragged);
      const dragged = await page.evaluate(() => window.dragged);
      assert.match(dragged.download, /^image\/gif:1\.gif:blob:/);
      assert.equal(dragged.type, 'image/gif');
      assert.equal(dragged.bytes, media.gif);
      const dropped = await page.evaluate(() => window.dropped);
      assert.doesNotMatch(JSON.stringify(dropped.data), /samples\/1\.gif/);
      if (dropped.type) {
        assert.equal(dropped.type, 'image/gif');
        assert.equal(dropped.bytes, media.gif);
      } else {
        assert.ok(Object.fromEntries(dropped.data)['text/html']?.includes('data:image/gif;base64,' + media.gif),
          'A browser that strips the file should still receive the inline GIF');
      }
      await page.locator('#drop-target').evaluate(el => el.remove());
    }
    await tiles.nth(4).scrollIntoViewIfNeeded();
    await page.waitForFunction(() => document.querySelector('#grid .tile:nth-child(5) img').naturalWidth > 0);
    assert.match(await tiles.nth(4).getAttribute('src'), /^blob:/);
    // Scroll one row out of view, then back within the cache budget.
    await page.evaluate(y => window.scrollTo(0, y), box.y + box.height + 10);
    await page.waitForFunction(() => !document.querySelector('#grid .tile:nth-child(2) img').hasAttribute('src'));
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForFunction(() => document.querySelector('#grid .tile:nth-child(2) img').naturalWidth > 0);
    assert.equal(requests.filter(url => url === '/samples/1.gif').length, 1, 'Scroll-back should reuse the GIF');
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    await page.waitForFunction(() => document.querySelector('#grid .tile:last-child img').naturalWidth > 0);
    assert.equal(await gif.getAttribute('src'), null);
    assert.ok(requests.includes('/samples/99.gif'));
    await page.selectOption('#motion', 'still');
    assert.equal(await tiles.count(), 1);
    await page.locator('.tile .details').click();
    await page.locator('#share').click();
    await page.waitForFunction(() => window.shareResult?.[2] === 'image/png');
    assert.deepEqual(await page.evaluate(() => window.shareResult), [['files'],'0.png','image/png',media.png]);
    assert.equal(await page.locator('#copy-confetti').count(), 0, 'Sharing is not copying');
    await page.evaluate(() => { window.shareResult = null; });
    await page.click('#close');
    await page.selectOption('#motion', 'animated');
    await page.waitForFunction(() => document.querySelector('#grid .tile:first-child img').naturalWidth > 0);
    assert.match(await tiles.first().getAttribute('src'), /^blob:/);
    await page.evaluate(() => { window.REACTION_CLIPBOARD = 'test-key'; });
    await page.locator('.tile .well').first().click();
    await page.waitForFunction(() => document.querySelector('#toast').textContent === 'Copied GIF file');
    await page.locator('#copy-confetti').waitFor();
    await page.locator('#copy-confetti').waitFor({state:'detached'});
    await page.locator('#query').press('Enter');
    await page.locator('#fallback:visible').waitFor();
    assert.equal(await page.locator('#copy-confetti').count(), 0);
    assert.deepEqual(launcher, Array(2).fill(['POST','example-1','test-key',null]));
    assert.match(await page.textContent('#fallback'), /animation/);
    await page.locator('#share').click();
    await page.waitForFunction(() => window.shareResult);
    assert.deepEqual(await page.evaluate(() => window.shareResult), [['files'],'1.gif','image/gif',media.gif]);
    assert.equal(await page.getAttribute('#large', 'src'), await tiles.first().getAttribute('src'));
    await page.click('#next');
    await page.locator('#share:visible').waitFor();
    await page.click('#share');
    await page.waitForFunction(() => window.shareResult?.[2] === 'image/webp');
    assert.deepEqual(await page.evaluate(() => window.shareResult), [['files'],'2.webp','image/webp',media.webp]);
    assert.equal(await page.locator('#fallback').isVisible(), false);
    await page.click('#close');
    await page.evaluate(checkLifecycle, media.png);
    assert.deepEqual(errors, []);
    console.log(engine.name(), 'visible animation, lazy loads, scroll-back and filtering OK');
  } finally {
    await browser.close();
  }
}

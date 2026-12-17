// Run with node test_browser_packs.mjs. All images and browser profiles are disposable.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium, webkit } = require(require.resolve('playwright', { paths: ['.', '../ChickenNotion'] }));
const source = readFileSync(new URL('./browser-packs.js', import.meta.url), 'utf8');

// Two solid colors encoded as 9×8 fixtures, in both still and moving versions.
const samples = {
  'wavingDog__123456789.gif': 'R0lGODlhCQAIAIEAAMyI/wAAAAAAAAAAACH5BAASAAAALAAAAAAJAAgAAAgQAAEIHEiwoMGDCBMqXGgwIAAh+QQBEgABACwAAAAACQAIAIERRP8AAAAAAAAAAAAIEAABCBxIsKDBgwgTKlxoMCAAOw==',
  'still.gif': 'R0lGODlhCQAIAIEAAMyI/wAAAAAAAAAAACH5BAASAAAALAAAAAAJAAgAAAgQAAEIHEiwoMGDCBMqXGgwIAA7',
  'walking.webp': 'UklGRogAAABXRUJQVlA4WAoAAAACAAAACAAABwAAQU5JTQYAAAAAAAAAAABBTk1GKgAAAAAAAAAAAAgAAAcAALQAAAJWUDhMEQAAAC8IwAEAB1DEMve//4GI6H8AAEFOTUYqAAAAAAAAAAAACAAABwAAtAAAAFZQOEwRAAAALwjAAQAHUKJG9L//gYjofwAA',
  'still.webp': 'UklGRh4AAABXRUJQVlA4TBEAAAAvCMABAAdQxDL3v/+BiOh/AAA=',
};

async function importSamples(samples) {
  const files = Object.entries(samples).map(([name, base64]) =>
    new File([Uint8Array.from(atob(base64), c => c.charCodeAt(0))], name));
  const canvas = document.createElement('canvas');
  canvas.width = 9;
  canvas.height = 8;
  for (const mime of ['image/png', 'image/jpeg']) {
    const data = await new Promise(resolve => canvas.toBlob(resolve, mime));
    files.push(new File([data], 'happy-dog.' + mime.split('/')[1]));
  }
  const progress = [];
  const collection = await BrowserPacks.add('My dogs!', files, (done, total) => progress.push([done, total]));
  return { collection, progress };
}

async function inspect() {
  return Promise.all((await BrowserPacks.list()).map(async row => {
    const png = await (await fetch(row.url)).blob();
    const bitmap = await createImageBitmap(png);
    const size = [bitmap.width, bitmap.height];
    bitmap.close();
    const animation = row.animation && await (await fetch(row.animation.url)).arrayBuffer();
    return { id: row.id, name: row.title, tags: row.tags, mime: png.type, size,
      animation: animation && btoa(String.fromCharCode(...new Uint8Array(animation))) };
  }));
}

for (const engine of [chromium, webkit]) {
  const browser = await engine.launch();
  try {
    const page = await browser.newPage();
    const requests = [];
    await page.route(/^https?:/, route => {
      if (route.request().url() === 'https://gallery.test/') {
        return route.fulfill({ contentType: 'text/html', body: '<script>' + source + '</script>' });
      }
      requests.push(route.request().url());
      return route.abort();
    });
    await page.goto('https://gallery.test/');
    const result = await page.evaluate(importSamples, samples);
    assert.equal(result.collection, 'local-my-dogs');
    assert.deepEqual(result.progress, Array.from({length: 6}, (_, i) => [i + 1, 6]));
    await page.reload();
    const rows = await page.evaluate(inspect);
    assert.equal(rows.length, 6);
    assert.equal(new Set(rows.map(row => row.id)).size, 6);
    for (const row of rows) {
      assert.match(row.id, /^local-my-dogs-[0-9a-f]{16}$/);
      assert.equal(row.mime, 'image/png');
      assert.deepEqual(row.size, [9, 8]);
    }
    assert.equal(rows[0].name, 'wavingDog');
    assert.ok(rows[0].tags.includes('dog'));
    assert.deepEqual(rows.filter(row => row.animation).map(row => row.animation),
      [samples['wavingDog__123456789.gif'], samples['walking.webp']]);
    await assert.rejects(page.evaluate(importSamples, samples), /already exists/);
    await assert.rejects(page.evaluate(async () => {
      const canvas = document.createElement('canvas');
      const image = await new Promise(resolve => canvas.toBlob(resolve));
      return BrowserPacks.add('Invalid', [
        new File([image], 'valid.png'),
        new File(['<svg><image href="https://invalid.test/"/></svg>'], 'fake.png', {type: 'image/png'}),
      ]);
    }), /fake.png/);
    assert.deepEqual(await page.evaluate(inspect), rows);
    await page.evaluate(() => BrowserPacks.remove('local-my-dogs'));
    assert.deepEqual(await page.evaluate(inspect), []);
    await page.evaluate(importSamples, samples);
    assert.deepEqual(await page.evaluate(inspect), rows);
    assert.deepEqual(requests, []);
    console.log(engine.name(), 'passed import, motion, storage, validation, removal and stable IDs');
  } finally {
    await browser.close();
  }
}

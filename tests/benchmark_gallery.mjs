// Compare two public builds in fresh browser contexts with the same artwork order.
// node tests/benchmark_gallery.mjs work/before work/after > work/comparison.json
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFileSync} from 'node:fs';
import {extname, resolve, sep} from 'node:path';
import {gzipSync} from 'node:zlib';
import {chromium} from 'playwright';

const roots = process.argv.slice(2).map(p => resolve(p));
assert.ok(roots.length, 'Supply at least one public build directory');
const rounds = Number(process.env.ROUNDS || 5);
assert.ok(Number.isInteger(rounds) && rounds > 0);
const types = {'.js':'text/javascript', '.html':'text/html', '.png':'image/png'};
const cache = new Map();
function resource(path) {
  if (!cache.has(path)) {
    const type = types[extname(path)];
    assert.ok(type, path);
    const raw = readFileSync(path);
    const body = type.startsWith('text/') ? gzipSync(raw) : raw;
    const headers = {'Content-Type':type, 'Content-Length':body.length};
    if (body !== raw) headers['Content-Encoding'] = 'gzip';
    cache.set(path, {body, headers});
  }
  return cache.get(path);
}
const server = createServer((req, res) => {
  try {
    const [, side, ...parts] = new URL(req.url, 'http://localhost').pathname.split('/');
    const root = roots[Number(side)];
    const path = resolve(root, ...parts.map(decodeURIComponent));
    assert.ok(path.startsWith(root + sep));
    const {body, headers} = resource(path);
    res.writeHead(200, headers).end(body);
  } catch {
    res.writeHead(404).end();
  }
});
await new Promise(done => server.listen(0, '127.0.0.1', done));
const browser = await chromium.launch();
const viewport = {width:1280, height:800};
const network = {offline:false, latency:40, downloadThroughput:2500000, uploadThroughput:1250000};
const profile = !!process.env.PROFILE_GALLERY;

async function sample(side, view) {
  const page = await browser.newPage({viewport});
  const client = await page.context().newCDPSession(page);
  await client.send('Network.enable');
  await client.send('Network.emulateNetworkConditions', network);
  if (profile) await client.send('Performance.enable');
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('requestfailed', r => errors.push([r.url(),r.failure().errorText]));
  page.on('response', r => { if (!r.ok()) errors.push([r.url(),r.status()]); });
  await page.addInitScript(() => {
    let seed = 73;
    Math.random = () => (seed = Math.imul(seed,1664525) + 1013904223 >>> 0) / 2**32;
  });
  await page.goto('http://127.0.0.1:' + server.address().port + '/' + side + '/index.html#' + view,
    {waitUntil:'commit'});
  await page.waitForFunction(() => document.querySelector('#grid .well img'));
  const result = await page.evaluate(async () => {
    const frame = () => new Promise(resolve => requestAnimationFrame(() => resolve()));
    await frame();
    const grid = document.querySelector('#grid'), images = [];
    for (const tile of grid.children) {
      if (tile.getBoundingClientRect().top >= innerHeight) break;
      images.push(tile.querySelector('.well img'));
    }
    const gridMs = performance.now();
    while (images.some(img => !img.hasAttribute('src'))) {
      if (performance.now() - gridMs > 10000) throw new Error('Visible tile failed to request artwork');
      await frame();
    }
    await Promise.all(images.map(img => img.decode()));
    await frame();
    return {gridMs, visibleMs:performance.now(), visible:images.length, tiles:grid.childElementCount,
      artwork:images.map(img => new URL(img.currentSrc).pathname.split('/').slice(2).join('/')),
      titles:images.map(img => img.closest('.tile').querySelector('.details span').textContent)};
  });
  assert.equal(result.tiles, view === 'all' ? 1696 : 693);
  assert.ok(result.visible > 0);
  result.visibleBytes = [...new Set(result.artwork)].reduce((total, name) =>
    total + resource(resolve(roots[side], decodeURIComponent(name))).body.length, 0);
  await page.waitForLoadState('networkidle');
  const bytes = await page.evaluate(() => {
    const entries = [...performance.getEntriesByType('navigation'), ...performance.getEntriesByType('resource')];
    const sum = items => items.reduce((n,e) => n + e.encodedBodySize, 0);
    return {requests:entries.length, bodyBytes:sum(entries), imageBytes:sum(entries.filter(e => e.initiatorType === 'img'))};
  });
  assert.deepEqual(errors, []);
  if (profile) {
    const metrics = (await client.send('Performance.getMetrics')).metrics;
    result.profile = Object.fromEntries(metrics.filter(m => /^(Nodes|LayoutCount|LayoutDuration|RecalcStyleDuration|ScriptDuration|TaskDuration|JSHeapUsedSize)$/.test(m.name)).map(m => [m.name,m.value]));
  }
  const interactions = await page.evaluate(async () => {
    const grid = document.querySelector('#grid'), query = document.querySelector('#query');
    const frame = () => new Promise(resolve => requestAnimationFrame(() => resolve()));
    const samples = [];
    query.focus();
    for (const value of ['h', 'happy', 'happy ', 'heart eyes', '']) {
      await frame();
      const start = performance.now();
      query.value = value;
      query.dispatchEvent(new Event('input', {bubbles:true}));
      const sync = performance.now() - start;
      await frame();
      await frame();
      const ms = performance.now() - start;
      samples.push({value, ms, sync, count:grid.childElementCount, first:grid.querySelector('.details span')?.textContent});
    }
    const switched = location.hash === '#all' ? 'hamsters' : 'all';
    await frame();
    const start = performance.now();
    location.hash = switched;
    while (document.querySelector('.brand').dataset.view !== switched) {
      if (performance.now() - start > 5000) throw new Error('Collection did not change');
      await frame();
    }
    await frame();
    samples.push({value:'#' + switched, ms:performance.now() - start,
      count:grid.childElementCount, first:grid.querySelector('.details span')?.textContent});
    return samples;
  });
  assert.equal(interactions.at(-2).count, result.tiles);
  assert.equal(interactions.at(-1).count, view === 'all' ? 693 : 1696);
  assert.ok(interactions.every(s => s.count && s.first), JSON.stringify(interactions));
  assert.deepEqual(errors, []);
  await page.close();
  return {side, view, ...result, ...bytes, interactions, errors};
}

try {
  const samples = [];
  for (const view of ['hamsters','all']) {
    let reference;
    // Warm the server's compressed file cache and browser process, then alternate builds.
    for (let round = 0; round <= rounds; round++) for (const side of roots.keys()) {
      const result = await sample(side, view);
      const check = [result.artwork, result.titles, result.interactions.map(s => [s.value,s.count,s.first])];
      reference ??= check;
      assert.deepEqual(check, reference);
      if (round) samples.push(result);
      if (profile) console.error(JSON.stringify(result));
    }
  }
  console.log(JSON.stringify({version:browser.version(), viewport, network, roots, rounds, samples}, null, 2));
} finally {
  await browser.close();
  server.close();
}

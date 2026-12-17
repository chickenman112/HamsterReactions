// Exercise the real public tree without accessing local imports or the Internet.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium, webkit } from 'playwright';

const site = process.argv[2];
const root = site ? pathToFileURL(resolve(site) + '/') : new URL('../', import.meta.url);
const url = new URL('index.html', root).href;
for (const engine of [chromium, webkit]) {
  const browser = await engine.launch();
  try {
    const context = await browser.newContext({offline:true, viewport:{width:390,height:844}});
    const page = await context.newPage(), failures = [], requests = [];
    page.setDefaultTimeout(12000);
    page.on('pageerror', error => failures.push(error.message));
    page.on('request', request => {
      requests.push(request.url());
      if (/^https?:/.test(request.url())) failures.push(request.url());
    });
    const view = async name => page.waitForSelector('.brand[data-view="' + name + '"]');
    const count = async total => assert.equal(await page.textContent('#total'), String(total));
    await page.goto(url + '#all');
    await view('all');
    await count(1696);
    const packs = await page.evaluate(() => window.REACTION_PACKS);
    const tbh = packs.find(p => p.id === 'tbh'), cheems = packs.find(p => p.id === 'cheems');
    assert.ok(tbh.shared.length && cheems.count);
    assert.equal(requests.filter(path => /\/packs\/(tbh|cheems)\//.test(path)).length, 0);
    await page.click('#switch');
    await page.click('.browse-packs');
    await page.setViewportSize({width:320, height:740});
    assert.ok(await page.locator('#library').evaluate(el => el.scrollWidth <= el.clientWidth));
    await page.getByRole('link',{name:'Preview TBH Creature'}).click();
    await view('tbh');
    await count(tbh.count);
    assert.equal(await page.textContent('#collections [href="#all"] .count'), '1696');
    assert.ok(await page.isVisible('#pack-banner button'));
    assert.equal(requests.some(path => path.endsWith('/cheems/catalog.js')), false);
    await page.goto(url + '#all');
    await view('all');
    await count(1696);
    assert.equal(await page.locator('#collections [href="#tbh"]').count(), 0);
    await page.goto(url + '#tbh');
    await view('tbh');
    await page.click('#pack-banner button');
    await page.waitForFunction(() => document.querySelector('.brand[data-view="tbh"]') &&
      document.querySelector('#pack-banner').hidden && document.querySelector('.tile'));
    await count(tbh.count);
    await page.locator('.tile .star').first().click();
    await page.locator('.tile .details').first().click();
    assert.ok((await page.getAttribute('#source', 'href')).startsWith('https://'));
    assert.ok((await page.textContent('#credit')).trim());
    await page.fill('#alias', 'my special yippee');
    await page.press('#alias', 'Enter');
    await page.click('#close');
    await page.click('#library-button');
    await page.getByRole('button',{name:'Add Cheems'}).click();
    await view('cheems');
    await count(cheems.count);
    await page.goto(url + '#all');
    await view('all');
    await count(1696 + tbh.count - tbh.shared.length + cheems.count - cheems.shared.length);
    await page.fill('#query', 'my special yippee');
    await count(1);
    await page.click('#library-button');
    const phone = page.waitForEvent('download');
    await page.click('#phone-save');
    const prefs = JSON.parse(readFileSync(await (await phone).path(), 'utf8'));
    assert.equal(prefs.favorites.length, 1);
    assert.deepEqual(prefs.aliases[prefs.favorites[0]], ['my special yippee']);
    await page.getByRole('button',{name:'Remove TBH Creature'}).click();
    await page.waitForFunction(() => document.querySelector('.brand[data-view="all"]') &&
      !document.querySelector('#collections [href="#tbh"]'));
    await count(1696 + cheems.count - cheems.shared.length);
    assert.equal(await page.textContent('#saved-count'), '0');
    await page.click('#library-button');
    await page.getByRole('button',{name:'Add TBH Creature'}).click();
    await view('tbh');
    assert.equal(await page.textContent('#saved-count'), '1');
    await page.fill('#query', 'my special yippee');
    await count(1);
    if (site) {
      const offline = await browser.newPage({offline:true});
      for (const pack of [tbh, cheems]) {
        await offline.goto(new URL('packs/' + pack.id + '/offline.html', root).href);
        await offline.waitForSelector('.tile');
        assert.equal(await offline.textContent('#total'), String(pack.count));
        assert.equal(await offline.textContent('#collection-title'), pack.name);
        assert.ok(await offline.locator('.tile img').first().evaluate(img => img.decode().then(() => img.naturalWidth > 0)));
      }
    }
    assert.deepEqual(failures, []);
    console.log(engine.name(), 'passed default isolation, preview, add, combined search, phone sync, remove and re-add');
  } finally {
    await browser.close();
  }
}

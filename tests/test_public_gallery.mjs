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
    await page.goto(url);
    await view('hamsters');
    await count(693);
    assert.equal(await page.textContent('#collection-title'), 'Hamster Reactions');
    await page.goto(url + '#goobers');
    await view('goobers');
    await count(1003);
    await page.goto(url + '#all');
    await view('all');
    await count(1696);
    const credit = page.locator('.site-credit');
    const portfolio = credit.getByRole('link', {name:'Site by Alex Lu'});
    assert.ok(await portfolio.locator('svg').isVisible(), 'Missing Chickenman logo');
    assert.equal(await portfolio.getAttribute('href'), 'https://six061.com/');
    const repo = 'https://github.com/chickenman112/HamsterReactions';
    assert.equal(await credit.getByRole('link', {name:'GitHub'}).getAttribute('href'), repo);
    const howTo = page.getByRole('button', {name:'How to'}), guide = page.locator('#quick-guide');
    assert.ok(await guide.isHidden());
    await page.fill('#query', 'crying thumbs up');
    await howTo.click();
    assert.equal(await howTo.getAttribute('aria-expanded'), 'true');
    assert.match(await guide.innerText(), /Hamsters.*Goofy Goobers/);
    await page.keyboard.press('Escape');
    assert.ok(await guide.isHidden());
    assert.equal(await page.inputValue('#query'), 'crying thumbs up');
    await page.fill('#query', '');
    const list = page.locator('#categories');
    await page.click('#later');
    await page.waitForFunction(() => document.querySelector('#categories').scrollLeft > 80);
    assert.ok(await page.isVisible('#earlier'));
    await page.click('#earlier');
    await page.waitForSelector('#earlier', {state:'hidden'});
    assert.ok(await list.evaluate(el => el.scrollLeft <= 1));
    await list.getByRole('button', {name:'All', exact:true}).focus();
    await page.keyboard.press('ArrowRight');
    assert.ok(await list.getByRole('button', {name:'Examples'}).evaluate(el => el === document.activeElement));
    await count(1696);
    await page.setViewportSize({width:1440, height:900});
    await page.waitForSelector('#later', {state:'hidden'});
    const creditGap = () => portfolio.evaluate(link => {
      const last = document.querySelector('#categories').lastElementChild;
      return link.getBoundingClientRect().top - last.getBoundingClientRect().bottom;
    });
    const gap = await creditGap();
    assert.ok(gap >= 0, 'Site credit overlaps the last category');
    const sidebarTop = () => page.locator('.sidebar').evaluate(el => el.getBoundingClientRect().top);
    const initial = await sidebarTop();
    await page.evaluate(() => window.scrollTo(0, 10));
    await page.waitForFunction(() => window.scrollY === 10);
    assert.equal(await sidebarTop(), initial - 10);
    assert.equal(await creditGap(), gap);
    await page.evaluate(() => window.scrollTo(0, 380));
    await page.waitForFunction(() => window.scrollY === 380);
    const pinned = await sidebarTop();
    assert.ok(pinned >= await page.locator('.bar').evaluate(el => el.getBoundingClientRect().bottom));
    await page.evaluate(() => window.scrollTo(0, 800));
    await page.waitForFunction(() => window.scrollY === 800);
    assert.equal(await sidebarTop(), pinned, 'The whole sidebar should stay pinned');
    assert.equal(await creditGap(), gap, 'Site credit moved separately from categories');
    await page.setViewportSize({width:1280, height:720});
    await page.waitForSelector('#later');
    const footerTop = () => credit.evaluate(el => el.getBoundingClientRect().top);
    const before = await footerTop();
    await page.click('#later');
    await page.waitForSelector('#later', {state:'hidden'});
    assert.ok(await list.evaluate(el => el.scrollTop > 0));
    assert.equal(await page.evaluate(() => window.scrollY), 800);
    assert.equal(await footerTop(), before);
    assert.ok(await creditGap() >= 0);
    await list.getByRole('button', {name:/Costumes/}).click();
    assert.equal(await page.textContent('#view'), 'Costumes');
    await page.keyboard.press('Escape');
    await page.waitForSelector('#earlier', {state:'hidden'});
    assert.equal(await page.textContent('#view'), 'All reactions');
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.setViewportSize({width:390, height:844});
    const packs = await page.evaluate(() => window.REACTION_PACKS);
    const tbh = packs.find(p => p.id === 'tbh'), cheems = packs.find(p => p.id === 'cheems');
    assert.ok(tbh.shared.length && cheems.count);
    assert.equal(requests.filter(path => /\/packs\/[^/]+\//.test(path)).length, 0);
    await howTo.click();
    await guide.getByRole('button', {name:'My library'}).click();
    assert.ok(await page.isVisible('#library'));
    assert.ok(await guide.isHidden());
    assert.equal(await page.locator('#library a', {hasText:'GitHub'}).getAttribute('href'), repo);
    await page.click('#library-close');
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
    // Shared Goobers remain available after removal, regardless of the shuffled order.
    const exclusive = page.locator('.tile').filter({has:page.locator('img[src^="packs/tbh/"]')}).first();
    await exclusive.locator('.star').click();
    await exclusive.locator('.details').click();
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
    for (const pack of packs.filter(p => p.id !== tbh.id && p.id !== cheems.id)) {
      await page.click('#library-button');
      await page.getByRole('button',{name:'Add ' + pack.name,exact:true}).click();
      await view(pack.id);
      await count(pack.count);
      const loaded = await page.evaluate(async id => {
        const rows = window.REACTION_PACK_ROWS[id];
        for (const row of rows) {
          const image = new Image();
          image.src = row.file;
          await image.decode();
          if (row.width !== image.naturalWidth || row.height !== image.naturalHeight) return false;
        }
        return true;
      }, pack.id);
      assert.ok(loaded, pack.name + ' artwork should load at its recorded size');
    }
    await page.goto(url + '#all?q=');
    await view('all');
    const combined = 1696 + packs.reduce((n,p) => n + p.count - p.shared.length, 0);
    await count(combined);
    for (const pack of packs) {
      assert.equal(await page.textContent('#collections [href="#' + pack.id + '"] .count'),String(pack.count));
    }
    if (packs.some(p => p.id === 'boykisser')) {
      const shared = page.getByRole('button',{name:'Favorite White kitten',exact:true});
      await page.fill('#query', 'white kitten');
      assert.equal(await shared.count(), 1);
      await shared.click();
      for (const key of ['goobers','tbh','boykisser','all']) {
        await page.goto(url + '#' + key + '?q=white+kitten');
        await view(key);
        assert.equal(await shared.getAttribute('aria-pressed'), 'true');
      }
      await shared.click();
      await page.goto(url + '#all?q=');
      await page.waitForFunction(n => document.querySelector('#total').textContent === String(n), combined);
    }
    await page.click('#library-button');
    const phone = page.waitForEvent('download');
    await page.click('#tab-iphone');
    await page.click('#phone-save');
    const prefs = JSON.parse(readFileSync(await (await phone).path(), 'utf8'));
    assert.equal(prefs.favorites.length, 1);
    assert.deepEqual(prefs.aliases[prefs.favorites[0]], ['my special yippee']);
    await page.click('#tab-public');
    await page.getByRole('button',{name:'Remove TBH Creature'}).click();
    await page.waitForFunction(() => document.querySelector('.brand[data-view="all"]') &&
      !document.querySelector('#collections [href="#tbh"]'));
    await count(combined - (tbh.count - tbh.shared.length));
    assert.equal(await page.textContent('#saved-count'), '0');
    await page.click('#library-button');
    await page.getByRole('button',{name:'Add TBH Creature'}).click();
    await view('tbh');
    assert.equal(await page.textContent('#saved-count'), '1');
    await page.fill('#query', 'my special yippee');
    await count(1);
    if (site) {
      const offline = await browser.newPage({offline:true});
      for (const pack of packs) {
        await offline.goto(new URL('packs/' + pack.id + '/offline.html', root).href);
        await offline.waitForSelector('.tile');
        assert.equal(await offline.textContent('#total'), String(pack.count));
        assert.equal(await offline.textContent('#collection-title'), pack.name);
        assert.ok(await offline.locator('.tile img[src]').first().evaluate(img => img.decode().then(() => img.naturalWidth > 0)));
      }
    }
    assert.deepEqual(failures, []);
    console.log(engine.name(), 'passed default isolation, preview, add, combined search, phone sync, remove and re-add');
  } finally {
    await browser.close();
  }
}

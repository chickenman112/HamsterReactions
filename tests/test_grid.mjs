// The entire gallery stays navigable while artwork outside the viewport waits.
import assert from 'node:assert/strict';
import { forEachBrowser } from './browsers.mjs';

const url = new URL('../index.html#hamsters', import.meta.url).href;
await forEachBrowser(async ({ engine, newPage, errors }) => {
  for (const viewport of [{width:1280,height:810}, {width:390,height:844}]) {
    const phone = viewport.width < 500;
    const page = await newPage({offline:true, reducedMotion:'reduce', viewport,
      hasTouch:phone, isMobile:phone}, 9000);
    await page.goto(url);
    const tiles = page.locator('#grid .tile');
    const query = page.locator('#query');
    const checkSize = async tile => {
      await tile.locator('img[src]').evaluate(img => img.decode());
      assert.ok(await tile.evaluate(el => {
        const box = el.getBoundingClientRect();
        const well = el.querySelector('.well').getBoundingClientRect();
        const label = el.querySelector('.details').getBoundingClientRect();
        return Math.abs(well.bottom - label.top) < 1 && Math.abs(label.bottom - box.bottom) < 1 &&
          Math.abs(well.width / 1.13 - well.height) < 1 && document.documentElement.scrollWidth <= innerWidth;
      }), 'Artwork and caption should fit the tile');
    };
    await checkSize(tiles.first());
    const gridHeight = () => page.locator('#grid').evaluate(grid => grid.offsetHeight);
    const initialHeight = await gridHeight();
    assert.equal(await tiles.count(), Number(await page.textContent('#total')));
    const deep = page.locator('#grid .tile:not(.scene)').last();
    const title = await deep.locator('.details span').textContent();
    const originals = await page.evaluate(name => window.REACTIONS.filter(row =>
      !row.scene && (row.collection || 'hamsters') === 'hamsters' && row.title === name)
      .map(row => row.original.file), title);
    assert.equal(await deep.locator('img').getAttribute('src'), null);
    await page.click('.toolbar [data-version="original"]');
    assert.equal(await deep.locator('img').getAttribute('src'), null);

    const columns = await page.locator('#grid').evaluate(grid =>
      getComputedStyle(grid).gridTemplateColumns.split(' ').length);
    await query.press('ArrowDown');
    for (let i = 0; i < 7; i++) await page.keyboard.press('ArrowDown');
    const focused = tiles.nth(columns * 7);
    assert.ok(await focused.locator('.well').evaluate(el => document.activeElement === el));
    assert.ok(await page.evaluate(() => scrollY > 0));
    await checkSize(focused);

    await deep.scrollIntoViewIfNeeded();
    await checkSize(deep);
    assert.equal(await gridHeight(), initialHeight, 'Loading more icons must not shift the grid');
    const src = await deep.locator('img').getAttribute('src');
    assert.ok(originals.includes(src), 'An unseen tile should load the selected original');
    await deep.locator('.star svg').click();
    assert.equal(await deep.locator('.star').getAttribute('aria-pressed'), 'true');
    await deep.locator('.details').click();
    assert.equal(await page.textContent('#detail-title'), title);
    assert.equal(await page.getAttribute('#large', 'src'), src);
    // The close event is queued. Reopen a different preview before it runs.
    const nextSrc = await page.evaluate(async () => {
      const detail = document.querySelector('#detail');
      const closed = new Promise(done => detail.addEventListener('close', done, {once:true}));
      detail.close();
      document.querySelector('.tile:not(.scene) .details').click();
      const expected = document.querySelector('#large').getAttribute('src');
      await closed;
      return expected;
    });
    assert.ok(nextSrc && nextSrc !== src);
    assert.equal(await page.getAttribute('#large', 'src'), nextSrc);
    await page.click('#detail [data-version="transparent"]');
    assert.match(await page.getAttribute('#large', 'src'), /^transparent\//);
    await page.click('#close');

    await query.fill('cry');
    assert.ok(await tiles.count());
    await page.evaluate(() => {
      window.changes = 0;
      new MutationObserver(() => window.changes++).observe(document.querySelector('#grid'), {childList:true});
    });
    await query.fill('CRY ');
    assert.equal(await page.evaluate(() => window.changes), 0, 'Equivalent searches should keep tiles mounted');
    await query.fill('no-such-reaction-8942');
    assert.ok(await page.evaluate(() => window.changes > 0));
    assert.equal(await tiles.count(), 0);
    assert.deepEqual(errors, []);
    await page.close();
  }
  console.log(engine, 'desktop and mobile grid, deferred originals, keyboard navigation and search passed');
});

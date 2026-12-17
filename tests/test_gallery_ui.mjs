// Exercise the public gallery without network, OS clipboard or personal packs.
import assert from 'node:assert/strict';
import { chromium, webkit } from 'playwright';

const url = new URL('../index.html', import.meta.url).href;
for (const engine of [chromium, webkit]) {
  const browser = await engine.launch();
  try {
    const errors = [];
    const open = async (viewport, hasTouch = false) => {
      const page = await browser.newPage({offline:true, viewport, hasTouch, isMobile:hasTouch});
      page.setDefaultTimeout(9000);
      page.on('pageerror', error => errors.push(error.message));
      await page.goto(url);
      await page.locator('.tile').first().waitFor();
      return page;
    };
    const page = await open({width:1120,height:750});
    const count = async n => assert.equal(await page.locator('#total').textContent(), String(n));
    const tile = page.locator('.tile').first(), star = tile.locator('.star');
    if (await page.evaluate(() => matchMedia('(hover:hover) and (pointer:fine)').matches)) {
      await page.waitForFunction(() => getComputedStyle(document.querySelector('.tile .star')).opacity === '0');
      await tile.hover();
      await page.waitForFunction(() => getComputedStyle(document.querySelector('.tile .star')).opacity === '1');
    }
    await star.click();
    await page.locator('#query').focus();
    await page.mouse.move(0,0);
    assert.equal(await star.getAttribute('aria-pressed'), 'true');
    assert.equal(await star.evaluate(el => getComputedStyle(el).opacity), '1');
    await page.locator('#collection-title').click();
    await page.waitForFunction(() => [...document.querySelectorAll('#collections a')].every(link =>
      link.querySelectorAll('img').length === 3 && [...link.querySelectorAll('img')].every(img => img.naturalWidth)));
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    await page.locator('.brand[data-view="all"]').waitFor();
    await count(1696);
    for (const kind of ['original','scene']) {
      const badge = page.locator('.scene-badge[data-kind="' + kind + '"]').first();
      assert.ok(await badge.locator('svg').isVisible());
    }
    const width = () => page.locator('#grid').evaluate(el => el.clientWidth);
    const previous = await width();
    await page.locator('#collapse').click();
    assert.ok(await width() > previous + 75);
    await page.reload();
    await page.locator('.sidebar.compact').waitFor();
    const category = page.locator('#categories .category').filter({hasText:'Happy'});
    await category.click();
    assert.equal(await page.innerText('#view'), 'Happy');
    await page.locator('#collapse').click();
    assert.equal(await width(), previous);
    await page.goto(url + '#hamsters?q=crying+thumbs+up');
    await page.locator('#search-all').waitFor();
    assert.ok(await page.locator('.category.unavailable').count());
    await page.locator('#search-all').click();
    await page.locator('#empty').waitFor({state:'hidden'});
    await count(2);
    await page.locator('#query').fill('zzzyxw');
    await page.locator('#alternatives button').first().click();
    assert.ok(await page.locator('.tile').count());
    assert.ok(await page.locator('#empty').isHidden());
    await page.goto(url + '#cats?q=heart+eyes');
    await page.locator('.brand[data-view="cats"]').waitFor();
    await page.locator('#search-all').click();
    await page.locator('.brand[data-view="all"]').waitFor();
    assert.equal(await page.locator('#query').inputValue(), 'heart eyes');
    await count(43);
    await page.close();

    const phone = await open({width:390,height:844}, true);
    assert.ok(await phone.locator('#collapse').isHidden());
    assert.ok(await phone.locator('.tile .star').first().evaluate(el => getComputedStyle(el).opacity === '1'));
    await phone.evaluate(() => window.scrollTo(0, 500));
    await phone.waitForFunction(() => document.querySelector('nav').getBoundingClientRect().top < 65);
    assert.ok((await phone.locator('#query').boundingBox()).y >= 0);
    await phone.evaluate(() => window.scrollTo(0, 400));
    await phone.waitForFunction(() => document.querySelector('.bar').getBoundingClientRect().top === 0);
    await phone.goto(url + '#cursedcats');
    await phone.locator('.scene-badge[data-kind="play"] svg').first().waitFor();
    for (const w of [320,390,520,768,961,1120,1440]) {
      await phone.setViewportSize({width:w,height:740});
      assert.ok(await phone.evaluate(() => document.documentElement.scrollWidth <= innerWidth &&
        document.querySelector('#how-to span').getBoundingClientRect().height <= 24), 'Overflow at ' + w);
    }
    assert.deepEqual(errors, []);
    console.log(engine.name(), 'tile controls, media badges, collection menu, sidebar, empty states and compact header passed');
  } finally {
    await browser.close();
  }
}

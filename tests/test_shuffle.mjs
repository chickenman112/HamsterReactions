// Exercise the real gallery in an isolated browser, including a public pack preview.
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { chromium, webkit } from 'playwright';

const url = new URL('../index.html', import.meta.url).href;
for (const engine of [chromium, webkit]) {
  const browser = await engine.launch();
  try {
    const page = await browser.newPage({offline:true, viewport:{width:390, height:844}});
    page.setDefaultTimeout(10000);
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    const shuffle = page.getByRole('button', {name:'Shuffle', exact:true});
    const titles = page.locator('#grid .details span');
    const order = () => titles.allTextContents();
    const open = async collection => {
      await page.goto(url + '#' + collection);
      await page.waitForSelector('.brand[data-view="' + collection + '"]');
      await titles.first().waitFor();
    };
    const reshuffle = async () => {
      const before = await order();
      const first = await titles.first().elementHandle();
      await shuffle.press('Enter');
      const after = await order();
      // Distinct reactions can have identical titles.
      assert.ok(await titles.first().evaluate((node, old) => node !== old, first));
      await first.dispose();
      assert.deepEqual([...after].sort(), [...before].sort());
      assert.equal(await page.textContent('#toast'), 'Shuffled ' + after.length + ' reactions');
      return after;
    };

    await open('goobers');
    const initial = await order();
    await page.reload();
    await titles.first().waitFor();
    const fresh = await order();
    assert.notDeepEqual(fresh, initial);
    assert.deepEqual([...fresh].sort(), [...initial].sort());
    const shuffled = await reshuffle();
    await titles.last().scrollIntoViewIfNeeded();
    await page.locator('#grid .details').first().click();
    await page.click('#next');
    assert.equal(await page.textContent('#detail-title'), shuffled[1]);
    await page.click('#close');
    assert.deepEqual(await order(), shuffled);

    await page.locator('.category').filter({hasText:'Happy'}).click();
    const subset = await order();
    assert.ok(subset.length > 1 && subset.length < shuffled.length);
    await page.locator('.category').first().click();
    assert.deepEqual(await order(), shuffled);
    await page.locator('.category').filter({hasText:'Happy'}).click();
    assert.deepEqual(await order(), subset);
    await reshuffle();
    await page.locator('.category').first().click();
    const mixed = await order();
    const indices = new Set(subset);
    assert.deepEqual(mixed.filter(t => !indices.has(t)), shuffled.filter(t => !indices.has(t)));
    await open('hamsters');
    await open('goobers');
    assert.deepEqual(await order(), mixed);

    await page.fill('#query', 'crying thumbs up');
    assert.equal(await titles.first().textContent(), 'Totally fine');
    await page.fill('#query', 'happy');
    const ranked = await order();
    await reshuffle();
    await page.fill('#query', 'no-such-reaction-8942');
    assert.ok(await shuffle.isDisabled());
    await page.fill('#query', 'happy');
    assert.deepEqual(await order(), ranked);
    await page.click('#clear');
    const stars = page.locator('#grid .star');
    await stars.first().click();
    await stars.nth(1).click();
    await page.click('#saved');
    assert.equal(await titles.count(), 2);
    await reshuffle();
    await stars.first().click();
    assert.ok(await shuffle.isDisabled());
    await page.click('#saved');

    await open('cheems');
    assert.ok(await page.isVisible('#pack-banner'));
    await reshuffle();
    await page.click('#library-button');
    await page.click('#tab-personal');
    await page.fill('#pack-name', 'Duo');
    await page.setInputFiles('#pack-files', ['attack', 'balloon'].map(name =>
      fileURLToPath(new URL('../transparent/goobers/love/goober-heart-' + name + '.png', import.meta.url))));
    await page.click('#add-pack');
    await page.waitForSelector('.brand[data-view="local-duo"]');
    assert.equal(await titles.count(), 2);
    await reshuffle();
    // A pack with animated items also has a motion selector in the toolbar.
    await page.locator('#motion').evaluate(el => { el.hidden = false; });
    for (const width of [320, 390, 411, 741, 961, 1280]) {
      await page.setViewportSize({width, height:740});
      assert.ok(await shuffle.isVisible());
      assert.ok(await page.locator('.toolbar').evaluate(el => {
        const rect = selector => el.querySelector(selector).getBoundingClientRect();
        return el.scrollWidth <= el.clientWidth && rect('.heading').height < 31 &&
          rect('#motion').right < rect('#shuffle').left;
      }), engine.name() + ' toolbar at ' + width);
    }
    assert.deepEqual(errors, []);
    console.log(engine.name() + ' shuffle, filtering, search, favorites, previews and responsive layout passed');
  } finally {
    await browser.close();
  }
}

// Hold the actual catalog so that the wheel is tested during a pending load.
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {chromium, webkit} from 'playwright';

const root = new URL('../', import.meta.url);
const url = 'https://mascot.test/index.html';
for (const engine of [chromium, webkit]) {
  const browser = await engine.launch();
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  try {
    const page = await browser.newPage({viewport:{width:1120,height:740}, reducedMotion:'no-preference'});
    const errors = [];
    page.setDefaultTimeout(10000);
    page.on('pageerror', error => errors.push(error.message));
    await page.route('**/*', async route => {
      const request = new URL(route.request().url());
      const file = request.pathname.slice(1);
      if (request.origin !== 'https://mascot.test' ||
          !/^(?:index\.html|catalog\.js|reaction-search\.js|visual-matches\.js|packs\/index\.js|web\/[\w-]+\.(?:js|css)|(?:transparent|scenes|originals)\/[\w/-]+\.png)$/.test(file)) {
        return route.abort();
      }
      if (file === 'catalog.js') await gate;
      return route.fulfill({path:fileURLToPath(new URL(file, root))});
    });
    await page.goto(url + '#hamsters?q=heart+eyes', {waitUntil:'commit'});
    const wheel = page.locator('#hamster-loader');
    await wheel.waitFor();
    assert.ok(await wheel.locator('.wheel-treads').evaluate(el => el.getAnimations().length));
    assert.equal(await page.locator('#grid .tile').count(), 0);
    release();
    await wheel.waitFor({state:'detached'});
    const face = page.locator('#mascot .hammy');
    await face.waitFor();
    assert.equal(await page.locator('link[rel=icon]').getAttribute('href'),
      await page.locator('#mascot img').evaluate(el => el.src));
    await page.mouse.move(990, 400);
    await page.waitForFunction(() => document.querySelector('.hammy-gaze').style.transform);
    assert.ok(await face.locator('.hammy-eyes').evaluate(el => el.getAnimations().length));
    await page.locator('#clear').click();
    const category = name => page.locator('#categories .category').filter({hasText:name});
    const expressions = new Set();
    for (const label of ['Happy','Sad','Love','Mad','Tired']) {
      await category(label).click();
      assert.equal(await face.getAttribute('data-mood'), label);
      expressions.add(await face.innerHTML());
    }
    assert.equal(expressions.size, 5);
    await category('All').click();
    await page.goto(url + '#goobers?q=happy');
    await page.locator('.brand[data-view="goobers"]').waitFor();
    assert.equal(await face.count(), 0);
    assert.ok(await page.locator('#mascot img').isVisible());
    await page.goto(url + '#hamsters?q=');
    await face.waitFor();
    const button = page.getByRole('button', {name:'Back to top'});
    assert.ok(await button.isHidden());
    await page.evaluate(() => scrollTo(0, 3 * innerHeight));
    await button.click();
    await page.waitForFunction(() => scrollY === 0);
    await button.waitFor({state:'hidden'});

    await page.emulateMedia({reducedMotion:'reduce'});
    await page.setViewportSize({width:320,height:650});
    assert.equal(await face.evaluate(el => el.getAnimations({subtree:true}).length), 0);
    await page.evaluate(() => scrollTo(0, 3 * innerHeight));
    await button.waitFor();
    const box = await button.boundingBox();
    assert.ok(box.x >= 0 && box.x + box.width <= 320 && box.y + box.height <= 650);
    assert.equal(await button.evaluate(el => el.getAnimations({subtree:true}).length), 0);
    await button.press('Enter');
    await button.waitFor({state:'hidden'});
    assert.ok(await page.evaluate(() => !scrollY && document.activeElement.id === 'query'));
    assert.deepEqual(errors, []);
    console.log(engine.name(), 'loading wheel, mascot expressions, collection avatars, rocket and reduced motion passed');
  } finally {
    release();
    await browser.close();
  }
}

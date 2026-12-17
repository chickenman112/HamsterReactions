// Exercise the standalone gallery in empty browser profiles. Use only public art.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { chromium, webkit } from 'playwright';

const url = (process.argv[2] ? pathToFileURL(process.argv[2]) : new URL('../index.html', import.meta.url)).href;
const name = 'X'.repeat(60);
const pack = 'local-' + 'x'.repeat(40);
for (const engine of [chromium, webkit]) {
  const browser = await engine.launch();
  try {
    const context = await browser.newContext({offline:true, viewport:{width:390,height:844}, acceptDownloads:true});
    const page = await context.newPage();
    page.setDefaultTimeout(10000);
    const failures = [];
    page.on('pageerror', error => failures.push(error.message));
    page.on('request', request => {
      if (/^https?:/.test(request.url())) failures.push(request.url());
    });
    await page.goto(url + '#all?q=crying+thumbs+up', {timeout:60000});
    await page.waitForSelector('.tile');
    assert.equal(await page.inputValue('#query'), 'crying thumbs up');
    assert.equal(await page.locator('.details span').first().textContent(), 'Totally fine');
    // Character and series tags find the original titles, even without any add-ons.
    for (const [query, titles] of [
      ['Twilight Sparkle', ['Lavender pony', 'Sparkle pony']],
      ['Frylock', ['French fries']],
      ['Aqua Teen Hunger Force', ['Chicken nugget', 'French fries', 'Little juice box']],
      ['Che Guevara', ['Red beret']],
      ['TBH Creature Boykisser', ['White kitten']],
    ]) {
      await page.fill('#query', query);
      assert.deepEqual((await page.locator('.details span').allTextContents()).sort(), titles, query);
    }
    await page.click('#clear');
    assert.equal(await page.textContent('#total'), '1696');
    assert.equal(await page.locator('#collections a').count(), 3);
    // A different gallery on the same origin may have additional reactions.
    await page.evaluate(() => localStorage.setItem('hamster-reactions.favorites.v1', '["unseen"]'));
    await page.locator('.tile .star').first().click();
    await page.click('#library-button');
    await page.click('#tab-personal');
    await page.fill('#pack-name', name);
    await page.setInputFiles('#pack-files', {
      name: 'kitten_wave.png', mimeType: 'image/png',
      buffer: readFileSync(new URL('../transparent/goobers/love/goober-heart-paws.png', import.meta.url)),
    });
    await page.click('#add-pack');
    await page.waitForSelector(`.brand[data-view="${pack}"]`, {timeout:60000});
    // Chromium shares file storage events across tabs. Avoid loading a second
    // copy of the full portable download just for this check.
    let other;
    if (engine === chromium && !process.argv[2]) {
      other = await context.newPage();
      other.setDefaultTimeout(10000);
      await other.goto(page.url());
      await other.waitForSelector(`.brand[data-view="${pack}"]`);
      await other.fill('#query', 'my private phrase');
      assert.equal(await other.textContent('#total'), '0');
    }
    assert.equal(await page.textContent('#total'), '1');
    assert.equal(await page.locator('.tile .details span').textContent(), 'kitten_wave');
    assert.ok(await page.locator('.tile img').evaluate(img => img.decode().then(() => img.naturalWidth > 0)));
    await page.click('.tile .star');
    await page.click('#saved');
    assert.equal(await page.textContent('#total'), '2');
    await page.click('#library-button');
    await page.click('#tab-personal');
    await page.click('.pack-row a');
    assert.equal(await page.getAttribute('#saved', 'aria-pressed'), 'false');
    assert.equal(await page.textContent('#total'), '1');
    await page.setViewportSize({width:320, height:740});
    await page.click('.tile .details');
    assert.ok(await page.locator('#detail').evaluate(el => el.scrollWidth <= el.clientWidth));
    const image = page.waitForEvent('download');
    await page.click('#download');
    await (await image).delete();
    await page.fill('#alias', 'my private phrase');
    await page.press('#alias', 'Enter');
    if (other) {
      await other.waitForSelector('.tile');
      assert.equal(await other.textContent('#saved-count'), '2');
    }
    await page.click('#close');
    await page.reload({timeout:60000});
    await page.fill('#query','my private phrase');
    await page.waitForSelector('.tile');
    assert.equal(await page.textContent('#total'), '1');
    await page.click('#library-button');
    const event = page.waitForEvent('download');
    await page.click('#tab-iphone');
    await page.click('#phone-save');
    const file = await event;
    assert.equal(file.suggestedFilename(), 'reaction-preferences.json');
    const json = readFileSync(await file.path(), 'utf8');
    assert.equal(JSON.parse(json).favorites.length, 1);
    assert.doesNotMatch(json, /local-xxx|private phrase|kitten_wave|unseen/);
    await file.delete();
    page.once('dialog', prompt => prompt.accept());
    await page.click('#tab-personal');
    await page.click('.pack-row button');
    await page.waitForSelector('.brand[data-view="all"]', {timeout:60000});
    if (other) {
      await other.waitForFunction(() => document.querySelectorAll('#collections a').length === 3);
      assert.equal(await other.textContent('#saved-count'), '1');
      await other.close();
    }
    assert.equal(await page.textContent('#total'), '1696');
    assert.equal(await page.locator('#collections a').count(), 3);
    const storage = await page.evaluate(() => ({...localStorage}));
    assert.doesNotMatch(JSON.stringify(storage), /local-xxx|private phrase|kitten_wave/);
    assert.ok(JSON.parse(storage['hamster-reactions.favorites.v1']).includes('unseen'));
    assert.equal(await page.textContent('#saved-count'), '1');
    assert.deepEqual(failures, []);
    console.log(engine.name(), 'passed public searches, browser import, aliases, iPhone snapshot privacy and removal');
  } finally {
    await browser.close();
  }
}

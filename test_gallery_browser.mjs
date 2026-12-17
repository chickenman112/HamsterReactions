// Exercise the standalone gallery in empty browser profiles. Use only public art.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const require = createRequire(import.meta.url);
const { chromium, webkit } = require(require.resolve('playwright', { paths: ['.', '../ChickenNotion'] }));
const url = pathToFileURL(process.argv[2] || 'index.html').href;
for (const engine of [chromium, webkit]) {
  const browser = await engine.launch();
  try {
    const page = await browser.newPage({offline:true, viewport:{width:390,height:844}, acceptDownloads:true});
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
    await page.click('#clear');
    assert.equal(await page.textContent('#total'), '1696');
    assert.equal(await page.locator('#collections a').count(), 3);
    await page.locator('.tile .star').first().click();
    await page.click('#library-button');
    await page.fill('#pack-name', 'Test cats');
    await page.setInputFiles('#pack-files', {
      name: 'kitten_wave.png', mimeType: 'image/png',
      buffer: readFileSync('transparent/goobers/love/goober-heart-paws.png'),
    });
    await page.click('#add-pack');
    await page.waitForSelector('.brand[data-view="local-test-cats"]', {timeout:60000});
    assert.equal(await page.textContent('#total'), '1');
    assert.equal(await page.locator('.tile .details span').textContent(), 'kitten_wave');
    assert.ok(await page.locator('.tile img').evaluate(img => img.decode().then(() => img.naturalWidth > 0)));
    await page.click('.tile .star');
    await page.click('.tile .details');
    await page.fill('#alias', 'my private phrase');
    await page.press('#alias', 'Enter');
    await page.click('#close');
    await page.reload({timeout:60000});
    await page.fill('#query','my private phrase');
    await page.waitForSelector('.tile');
    assert.equal(await page.textContent('#total'), '1');
    await page.click('#library-button');
    const event = page.waitForEvent('download');
    await page.click('#phone-save');
    const file = await event;
    assert.equal(file.suggestedFilename(), 'reaction-preferences.json');
    const json = readFileSync(await file.path(), 'utf8');
    assert.equal(JSON.parse(json).favorites.length, 1);
    assert.doesNotMatch(json, /local-test-cats|private phrase|kitten_wave/);
    await file.delete();
    page.once('dialog', prompt => prompt.accept());
    await page.click('.pack-row button');
    await page.waitForSelector('.brand[data-view="all"]', {timeout:60000});
    assert.equal(await page.textContent('#total'), '1696');
    assert.equal(await page.locator('#collections a').count(), 3);
    assert.deepEqual(failures, []);
    console.log(engine.name(), 'passed public searches, browser import, aliases, iPhone snapshot privacy and removal');
  } finally {
    await browser.close();
  }
}

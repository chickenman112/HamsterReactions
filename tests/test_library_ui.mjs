// Exercise focus, keyboard routing, offline-only controls and form state without
// touching the user's browser profile, clipboard or gallery files.
import assert from 'node:assert/strict';
import { chromium, webkit } from 'playwright';

const url = new URL('../index.html#hamsters?q=heart+eyes', import.meta.url).href;
for (const engine of [chromium, webkit]) {
  const browser = await engine.launch();
  try {
    const errors = [];
    const open = async options => {
      const page = await browser.newPage({offline:true, ...options});
      page.setDefaultTimeout(12000);
      page.on('pageerror', error => errors.push(error.message));
      return page;
    };
    const page = await open({viewport:{width:1240,height:740}});
    await page.goto(url);
    const panel = page.getByRole('tabpanel');
    const active = page.getByRole('tab', {selected:true});
    const keys = page.locator('#shortcuts');
    const library = page.locator('#library');
    const focus = () => page.evaluate(() => document.activeElement.id);
    const press = key => page.keyboard.press(key);
    await page.locator('#grid .well').first().waitFor();
    await page.locator('#library-button').focus();
    await press('?');
    await keys.waitFor();
    assert.ok(await keys.locator('kbd').count() >= 7);
    await press('Escape');
    await keys.waitFor({state:'hidden'});
    assert.equal(await focus(), 'library-button');
    await page.locator('#how-to').click();
    await page.locator('#guide-shortcuts').click();
    await keys.waitFor();
    assert.ok(await page.locator('#quick-guide').isHidden());
    await keys.getByRole('button', {name:'Close shortcuts'}).click();
    assert.equal(await focus(), 'how-to');
    for (const modifiers of [{isComposing:true}, {repeat:true}, {ctrlKey:true}, {altKey:true}, {metaKey:true}]) {
      await page.locator('#how-to').dispatchEvent('keydown', {key:'?', ...modifiers});
      assert.ok(await keys.isHidden());
    }
    await page.locator('#query').focus();
    await press('End');
    await press('?');
    assert.ok(await keys.isHidden());
    assert.equal(await page.locator('#query').inputValue(), 'heart eyes?');
    await page.locator('#query').fill('heart eyes');
    await page.locator('#library-button').click();
    await library.waitFor();
    assert.equal(await page.getByRole('tab').count(), 3);
    assert.equal(await active.getAttribute('id'), 'tab-public');
    assert.equal(await focus(), 'tab-public');
    assert.equal(await panel.getAttribute('id'), 'public-packs');
    await press('?');
    assert.ok(await keys.isHidden());
    await press('ArrowRight');
    assert.equal(await focus(), 'tab-personal');
    assert.equal(await panel.getAttribute('id'), 'personal-packs');
    await page.locator('#pack-name').fill('Test images');
    await page.locator('#tab-personal').focus();
    await press('End');
    assert.equal(await focus(), 'tab-iphone');
    assert.equal(await panel.getAttribute('id'), 'iphone-packs');
    assert.ok(await panel.locator('#phone-save').isVisible());
    await press('ArrowRight');
    assert.equal(await focus(), 'tab-public');
    await press('ArrowLeft');
    assert.equal(await focus(), 'tab-iphone');
    await press('Home');
    assert.equal(await focus(), 'tab-public');
    await page.locator('#tab-personal').click();
    assert.equal(await page.locator('#pack-name').inputValue(), 'Test images');
    await press('Escape');
    await library.waitFor({state:'hidden'});
    await page.locator('#library-button').click();
    assert.equal(await active.getAttribute('id'), 'tab-public');
    await page.setViewportSize({width:320,height:610});
    await library.evaluate(el => el.getAnimations().forEach(a => a.finish()));
    const top = () => page.locator('#library-jumps').evaluate(el => el.getBoundingClientRect().top);
    const before = await top();
    await panel.evaluate(el => { el.scrollTop = el.scrollHeight; });
    assert.ok(await panel.evaluate(el => el.scrollTop > 0));
    assert.equal(await top(), before);
    for (const tab of await page.getByRole('tab').all()) {
      await tab.click();
      assert.equal(await active.getAttribute('aria-controls'), await panel.getAttribute('id'));
      assert.ok(await panel.evaluate(el => el.scrollWidth <= el.clientWidth));
      assert.ok(await library.evaluate(el => el.scrollWidth <= el.clientWidth));
    }
    await page.close();

    // A single-pack offline export has no public pack catalog. Storage errors
    // must still appear on My images, and iPhone export remains available.
    const phone = await open({viewport:{width:390,height:844}, hasTouch:true, isMobile:true, reducedMotion:'reduce'});
    await phone.addInitScript(() => {
      window.OFFLINE_PACKS = [];
      Object.defineProperty(window, 'indexedDB', {value:null});
    });
    await phone.goto(url);
    await phone.locator('#grid .well').first().waitFor();
    await phone.locator('#library-button').tap();
    assert.equal(await phone.getByRole('tab').count(), 2);
    assert.equal(await phone.getByRole('tabpanel').getAttribute('id'), 'personal-packs');
    assert.ok(await phone.locator('#library-status').isVisible());
    assert.ok(await phone.locator('#library-form').isHidden());
    await phone.locator('#tab-iphone').tap();
    assert.ok(await phone.locator('#phone-save').isVisible());
    assert.equal(await phone.locator('#library').evaluate(el => el.getAnimations({subtree:true}).length), 0);
    await phone.locator('#library-close').tap();
    await phone.locator('#how-to').tap();
    await phone.locator('#guide-shortcuts').tap();
    assert.ok(await phone.locator('#shortcuts').isVisible());
    assert.equal(await phone.locator('#shortcuts').evaluate(el => el.getAnimations({subtree:true}).length), 0);
    assert.deepEqual(errors, []);
    console.log(engine.name(), 'library tabs, keyboard shortcuts, focus, blocked storage and narrow layouts passed');
  } finally {
    await browser.close();
  }
}

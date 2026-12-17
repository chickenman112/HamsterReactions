// Local gallery, isolated profile. Previewing a category must never select it.
import assert from 'node:assert/strict';
import { forEachBrowser } from './browsers.mjs';

const url = new URL('../index.html#hamsters', import.meta.url).href;
await forEachBrowser(async ({ engine, newPage, errors }) => {
  const page = await newPage({offline:true, viewport:{width:1280, height:825}}, 8000);
  await page.goto(url);
  const preview = page.locator('#category-preview');
  const category = name => page.locator('.category[data-category="' + name + '"]');
  const checkPreview = async name => {
    await preview.locator('strong').filter({hasText:name}).waitFor();
    await page.waitForFunction(() => [...document.querySelectorAll('#category-preview img')]
      .every(img => img.naturalWidth > 0));
    const button = category(name);
    assert.equal(await preview.locator('small').textContent(), await button.locator('.count').textContent());
    const bounds = await button.boundingBox(), panel = await preview.boundingBox();
    assert.ok(panel.x >= bounds.x + bounds.width && panel.y > 0);
    assert.ok(panel.y + panel.height <= page.viewportSize().height);
    assert.equal(await preview.evaluate(el => getComputedStyle(el).pointerEvents), 'none');
  };
  for (const [name, gesture] of [['Love','mood-pulse'],['Shocked','mood-jump'],['Tired','mood-nod']]) {
    await category(name).hover();
    await checkPreview(name);
    assert.equal(await category(name).locator('svg').evaluate(el => getComputedStyle(el).animationName), gesture);
  }
  assert.equal(await page.innerText('#view'), 'All reactions');
  await page.keyboard.press('/');
  assert.ok(await preview.isHidden(), 'Moving focus to search should dismiss a mouse preview');
  await page.mouse.move(0, 0);

  // The preview should follow both the initial shuffle and an explicit one.
  const openLove = async () => {
    await category('Love').hover();
    await checkPreview('Love');
    const expected = await preview.locator('img').evaluateAll(imgs => imgs.map(img => img.src));
    await category('Love').click();
    const first = page.locator('#grid .tile:nth-child(-n+4) img[src]');
    await first.nth(3).waitFor();
    assert.deepEqual(await first.evaluateAll(imgs => imgs.map(img => img.src)), expected);
  };
  await openLove();
  await page.locator('#shuffle').click();
  await category('').click();
  await openLove();
  await category('').click();

  await page.locator('#collapse').click();
  await page.locator('#query').fill('heart eyes');
  await page.keyboard.press('Escape'); // Dismiss the search suggestions.
  await category('Love').hover();
  await checkPreview('Love');
  assert.deepEqual(await preview.locator('img').evaluateAll(imgs => imgs.map(img => img.src)),
    await page.locator('.tile .well img').evaluateAll(imgs => imgs.slice(0,4).map(img => img.src)));
  await page.keyboard.press('Escape');
  assert.ok(await preview.isHidden());
  assert.equal(await page.inputValue('#query'), 'heart eyes');
  await category('Mad').hover();
  await page.waitForTimeout(270);
  assert.ok(await preview.isHidden(), 'No thumbnails for an empty category');

  await page.locator('#clear').click();
  await page.setViewportSize({width:980, height:550});
  await page.emulateMedia({reducedMotion:'reduce'});
  // Resizing dismisses previews. Let WebKit deliver that event before focusing.
  await page.evaluate(() => new Promise(requestAnimationFrame));
  await category('Tired').focus();
  await page.keyboard.press('ArrowDown');
  await checkPreview('Silly');
  assert.equal(await preview.evaluate(el => el.getAnimations({subtree:true}).length), 0);
  assert.equal(await category('Silly').evaluate(el => el.getAnimations({subtree:true}).length), 0);
  await page.evaluate(() => scrollBy(0, 500));
  await preview.waitFor({state:'hidden'});
  await page.close();

  const touch = await newPage({offline:true, hasTouch:true, isMobile:true, viewport:{width:1024,height:768}});
  await touch.goto(url);
  await touch.locator('.category[data-category="Sad"]').tap();
  await touch.waitForTimeout(270);
  assert.equal(await touch.innerText('#view'), 'Sad');
  assert.ok(await touch.locator('#category-preview').isHidden());
  assert.deepEqual(errors, []);
  console.log(engine, 'category gestures, scoped previews, compact rail, keyboard, scroll, reduced motion and touch passed');
});

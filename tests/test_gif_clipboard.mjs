// Opt-in diagnostic. Run in a disposable desktop / clipboard with
// node tests/test_gif_clipboard.mjs --disposable-clipboard
// Browser builds may use the OS clipboard. This test writes synthetic content.
// Every page is local and every paste goes to a separate, empty origin.
import assert from 'node:assert/strict';
import { chromium, webkit } from 'playwright';
import { fileURLToPath } from 'node:url';

if (!process.argv.includes('--disposable-clipboard')) {
  throw new Error('Use --disposable-clipboard only in an isolated session. This probe writes to the clipboard.');
}

// Two-frame, looping red/blue 4×4 GIF.
const gif = 'R0lGODlhBAAEAIEAAP8AAAAAAAAAAAAAACH/C05FVFNDQVBFMi4wAwEAAAAh+QQACgAAACwAAAAABAAEAAAICQABCBxIsCCAgAAh+QQBCgABACwAAAAABAAEAIEAAP8AAAAAAAAAAAAICQABCBxIsCCAgAA7';

const png = 'iVBORw0KGgoAAAANSUhEUgAAAAQAAAAECAIAAAAmkwkpAAAAEUlEQVR4nGP8z4AATEhsPBwAM9EBBzDn4UwAAAAASUVORK5CYII=';

async function pasteInto(target) {
  await target.bringToFront();
  await target.locator('div').focus();
  await target.evaluate(gif => {
    window.paste = null;
    document.onpaste = async event => {
      event.preventDefault();
      const data = event.clipboardData;
      const types = [...data.types];
      const htmlGif = data.getData('text/html').includes('data:image/gif;base64,' + gif);
      const files = await Promise.all(Array.from(data.files, async file => ({
        type:file.type, exact:file.size < 1024 && btoa(String.fromCharCode(...new Uint8Array(await file.arrayBuffer()))) === gif
      })));
      window.paste = {types, htmlGif, files};
    };
  }, gif);
  await target.keyboard.press(process.platform === 'darwin' ? 'Meta+v' : 'Control+v');
  await target.waitForFunction(() => window.paste, null, {timeout:700}).catch(() => {});
  const paste = await target.evaluate(() => window.paste);
  const read = await target.evaluate(async gif => {
    try {
      const [item] = await navigator.clipboard.read();
      const exact = [];
      for (const type of item.types) {
        const blob = await item.getType(type);
        if (type === 'text/html') {
          if ((await blob.text()).includes('data:image/gif;base64,' + gif)) exact.push(type);
        } else if (blob.size < 1024 && btoa(String.fromCharCode(...new Uint8Array(await blob.arrayBuffer()))) === gif) {
          exact.push(type);
        }
      }
      return {types:item.types, exact};
    } catch (error) { return error.name; }
  }, gif);
  return {paste, read};
}

// Only load the UI and generated images. No local or remote collections.
async function loadGallery(source) {
  const row = {
    id:'probe', title:'Probe', category:'Love', tags:['animated'], scene:true, collection:'chickens',
    file:'probe.png', width:4, height:4, animation:{file:'probe.gif'}
  };
  await source.route('https://source.invalid/**', route => {
    const {pathname} = new URL(route.request().url());
    if (pathname === '/catalog.js') return route.fulfill({
      contentType:'text/javascript', body:'window.REACTIONS = ' + JSON.stringify([row])
    });
    if (['/visual-matches.js', '/packs/index.js'].includes(pathname)) {
      return route.fulfill({contentType:'text/javascript', body:''});
    }
    if (/^\/(index\.html|reaction-search\.js|web\/[\w-]+\.(css|js))$/.test(pathname)) {
      return route.fulfill({path:fileURLToPath(new URL('..' + pathname, import.meta.url))});
    }
    if (pathname === '/probe.gif') return route.fulfill({contentType:'image/gif', body:Buffer.from(gif, 'base64')});
    if (pathname === '/probe.png') return route.fulfill({contentType:'image/png', body:Buffer.from(png, 'base64')});
    return route.abort();
  });
  await source.bringToFront();
  await source.goto('https://source.invalid/index.html');
  await source.locator('#grid .details').click();
}

for (const engine of [chromium, webkit]) {
  const browser = await engine.launch();
  try {
    const context = await browser.newContext({offline:true});
    if (engine === chromium) await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await context.route('**/*', route => route.fulfill({
      contentType:'text/html', body:'<button>Copy</button><div contenteditable>Paste</div>'
    }));
    const source = await context.newPage(), target = await context.newPage();
    source.setDefaultTimeout(6000);
    await source.goto('https://source.invalid/');
    await target.goto('https://paste.invalid/');
    const types = ['image/gif', 'web image/gif', 'text/html'];
    const supported = await source.evaluate(types => Object.fromEntries(
      types.map(type => [type, window.ClipboardItem?.supports?.(type)])
    ), types);
    console.log(engine.name(), browser.version(), 'ClipboardItem.supports', supported);
    let richWorks = false;
    for (const formats of [['image/gif'], ['web image/gif'], ['text/html'], ['web image/gif', 'text/html']]) {
      await source.bringToFront();
      await source.evaluate(({formats, gif}) => {
        const bytes = Uint8Array.from(atob(gif), c => c.charCodeAt(0));
        const payload = {
          'image/gif':new Blob([bytes], {type:'image/gif'}),
          'web image/gif':new Blob([bytes], {type:'image/gif'}),
          'text/html':new Blob(['<img src="data:image/gif;base64,' + gif + '">'], {type:'text/html'})
        };
        document.querySelector('button').onclick = async () => {
          try {
            const item = new ClipboardItem(Object.fromEntries(formats.map(type => [type, Promise.resolve(payload[type])])));
            await navigator.clipboard.write([item]);
            window.statusCode = 'ok';
          } catch (error) { window.statusCode = error.name; }
        };
        window.statusCode = '';
      }, {formats, gif});
      await source.getByRole('button').click();
      await source.waitForFunction(() => window.statusCode, null, {timeout:3000});
      const result = await source.evaluate(() => window.statusCode);
      if (result !== 'ok') {
        console.log(formats.join('+'), 'write rejected', result);
        continue;
      }
      const {paste, read} = await pasteInto(target);
      console.log(formats.join('+'), JSON.stringify({paste, read}));
      if (formats.length === 2 && paste?.htmlGif) richWorks = true;
      if (engine === chromium) {
        for (const type of formats) assert.ok(read.exact?.includes(type), type + ' lost the synthetic GIF');
        if (formats.includes('text/html')) assert.ok(paste?.htmlGif, 'HTML paste lost the synthetic GIF');
      }
    }

    await loadGallery(source);
    if (engine === chromium) await source.evaluate(() => navigator.clipboard.writeText('probe marker'));
    assert.match(await source.locator('#detail #copy').innerText(), /Copy GIF/i);
    await source.locator('#detail #copy').click();
    await source.waitForFunction(() => !document.querySelector('#fallback').hidden ||
      document.querySelector('#detail .toast').textContent);
    if (await source.locator('#fallback').isVisible()) {
      assert.ok(!richWorks, 'Gallery failed even though rich GIF copy worked in the same browser');
      assert.match(await source.locator('#fallback').innerText(), /download|share/i);
      if (engine === chromium) assert.equal(await source.evaluate(() => navigator.clipboard.readText()), 'probe marker');
      console.log('Gallery Copy GIF showed the fallback');
    } else {
      const notice = await source.locator('#detail .toast').innerText();
      const {paste, read} = await pasteInto(target);
      console.log('Gallery Copy GIF', JSON.stringify({notice, paste, read}));
      if (!supported['image/gif'] && richWorks) {
        assert.match(notice, /rich text/i);
        assert.ok(paste?.htmlGif, 'Gallery paste lost the embedded GIF');
        if (engine === chromium) assert.ok(read.exact?.includes('web image/gif'));
      }
      assert.ok(paste?.htmlGif || paste?.files.some(f => f.exact) || read.exact?.includes('image/gif'));
      assert.ok(!paste?.files.some(f => f.type === 'image/png'), 'Unexpected still on Copy GIF');
    }
    if (engine === chromium) {
      await source.bringToFront();
      await source.locator('#copy-still').click();
      await source.waitForFunction(async () => (await navigator.clipboard.read())[0].types.includes('image/png'));
      const {paste} = await pasteInto(target);
      assert.deepEqual(paste.files.map(file => file.type), ['image/png']);
      console.log('Gallery Copy Still PNG', JSON.stringify(paste));
    }
  } finally { await browser.close(); }
}

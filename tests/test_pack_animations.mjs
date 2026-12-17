// Use the real optional-pack loader with tiny synthetic files. Never touch the OS clipboard.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { chromium, webkit } from 'playwright';

const origin = 'https://gallery.test';
const cutout = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNgYAAAAAMAASsJTYQAAAAASUVORK5CYII=';
const full = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/iZk9HQAAAABJRU5ErkJggg==';
function gif(red) {
  // Two frames. Each version has a different palette entry but the same filename.
  const bytes = Buffer.from('R0lGODlhAQABAIEAAP8AAAAAAAAAAAAAACH/C05FVFNDQVBFMi4wAwEAAAAh+QQACgAAACwAAAAAAQABAAAIBAABBAQAIfkEAQoAAQAsAAAAAAEAAQCBAIAAAAAAAAAAAAAACAQAAQQEADs=', 'base64');
  bytes[13] = red;
  return bytes.toString('base64');
}
const files = new Map();
function asset(folder, id, png, animation) {
  const base = 'packs/cats/' + folder + '/' + id;
  files.set(base + '.png', png);
  files.set(base + '.gif', animation);
  return {file:base + '.png', width:1, height:1, animation:{file:base + '.gif'}};
}
const hop = {id:'cats-hop', title:'Hop', category:'Happy', tags:['jump'],
  ...asset('media', 'cats-hop', cutout, gif(240)),
  original:asset('originals', 'cats-hop', full, gif(120))};
const spin = {id:'cats-spin', title:'Spin', category:'Happy', tags:['spin'],
  ...asset('media', 'cats-spin', full, gif(60))};
const pack = {id:'cats', name:'Cats', description:'Cat reactions', shared:[], count:2, cover:hop.file};
const core = [{id:'heart-eyes', title:'Hearts', category:'Happy', tags:['love'], scene:true,
  file:'heart-eyes.png', data:'data:image/png;base64,' + full}];

function embedded(asset) {
  return {...asset, data:'data:image/png;base64,' + files.get(asset.file),
    animation:{...asset.animation, data:'data:image/gif;base64,' + files.get(asset.animation.file)}};
}
const serialized = JSON.stringify([
  {...embedded(hop), original:embedded(hop.original)},
  {...embedded(spin), original:{file:spin.file,width:1,height:1}},
]);
const offline = {...pack, sha256:createHash('sha256').update(serialized).digest('hex')};

async function exercise(browser, imported) {
  const page = await browser.newPage({viewport:{width:1280,height:800}});
  page.setDefaultTimeout(6000);
  const errors = [], requests = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.addInitScript(() => {
    window.asBase64 = async blob => btoa(String.fromCharCode(...new Uint8Array(await blob.arrayBuffer())));
    window.ClipboardItem = class {
      static supports() { return true; }
      constructor(values) { this.values = values; }
    };
    Object.defineProperty(navigator, 'clipboard', {value:{
      write:async ([item]) => {
        const [[type, blob]] = Object.entries(item.values);
        window.written = [type, await window.asBase64(await blob)];
      },
    }});
  });
  await page.route(/^https?:/, route => {
    const url = new URL(route.request().url()), path = url.pathname.slice(1);
    const script = body => route.fulfill({contentType:'text/javascript', body});
    if (url.origin === origin) {
      if (path === 'catalog.js') return script('window.REACTIONS = ' + JSON.stringify(core));
      if (path === 'visual-matches.js') return script('window.REACTION_VISUALS = {}');
      if (path === 'packs/index.js') return script(imported ?
        'window.OFFLINE_PACKS = ' + JSON.stringify([offline]) :
        'window.REACTION_PACKS = ' + JSON.stringify([pack]));
      if (path === 'copy-animation') return route.fulfill({status:204});
      if (/^(index\.html|reaction-search\.js|web\/[\w-]+\.(css|js))$/.test(path)) {
        return route.fulfill({path:fileURLToPath(new URL('../' + path, import.meta.url))});
      }
      if (!imported) {
        requests.push(path);
        if (path === 'packs/cats/catalog.js') {
          return script('window.REACTION_PACK_ROWS.cats = ' + JSON.stringify([hop, spin]));
        }
        if (files.has(path)) return route.fulfill({
          contentType:'image/' + path.slice(-3), body:Buffer.from(files.get(path), 'base64'),
        });
      }
    }
    errors.push(url.href);
    return route.abort();
  });

  const tile = title => '#grid .well[aria-label="Copy GIF of ' + title + '"]';
  async function playing(selector, expected) {
    // Wait for a decoded image, then check the bytes. A pending fetch promise
    // can otherwise let the test proceed before the pack has even loaded.
    await page.waitForFunction(selector => {
      const img = document.querySelector(selector);
      return img?.naturalWidth && img.src.startsWith('blob:');
    }, selector);
    assert.equal(await page.locator(selector).evaluate(async img =>
      window.asBase64(await (await fetch(img.src)).blob())), expected);
  }
  async function copy(selector, type, bytes) {
    await page.evaluate(() => { window.written = null; });
    await page.click(selector);
    await page.waitForFunction(() => window.written);
    assert.deepEqual(await page.evaluate(() => window.written), [type, bytes]);
    await page.locator('#copy-confetti').waitFor();
  }
  async function launcher(title, id, version) {
    const pending = page.waitForRequest(origin + '/copy-animation');
    await page.click(tile(title));
    const request = await pending, headers = request.headers();
    assert.equal(request.method(), 'POST');
    assert.equal(headers['x-reaction-id'], id);
    assert.equal(headers['x-reaction-clipboard'], 'test-key');
    assert.equal(headers['x-reaction-version'], version);
  }
  await page.goto(origin + '/index.html' + (imported ? '' : '#cats'));
  if (imported) {
    await page.click('#library-button');
    await page.setInputFiles('#offline-file', {
      name:'cats.html', mimeType:'text/html',
      buffer:Buffer.from('<script>window.REACTIONS = ' + serialized + ';</script>'),
    });
  }
  const gridHop = tile('Hop') + ' img', gridSpin = tile('Spin') + ' img';
  await playing(gridHop, gif(240));
  await playing(gridSpin, gif(60));
  assert.equal(await page.getAttribute('.toolbar [data-version="transparent"]', 'aria-pressed'), 'true');
  if (!imported) {
    assert.ok(requests.includes('packs/cats/catalog.js'));
    assert.ok(!requests.includes(hop.original.animation.file), 'Defer the original GIF until selected');
  }
  await copy(tile('Hop'), 'image/gif', gif(240));
  await page.getByRole('button', {name:'Details for Hop'}).click();
  await playing('#large', gif(240));
  await copy('#copy-still', 'image/png', cutout);
  await page.click('.preview [data-version="original"]');
  await playing('#large', gif(120));
  await playing(gridHop, gif(120));
  await copy('#copy', 'image/gif', gif(120));
  await copy('#copy-still', 'image/png', full);
  assert.deepEqual(await page.locator('#download').evaluate(async link => [
    link.download, await window.asBase64(await (await fetch(link.href)).blob()),
  ]), ['cats-hop.gif', gif(120)]);
  await page.click('#close');
  if (browser.browserType() === chromium) {
    // The separate lifecycle test exercises real pointer gestures. Check the file selected here.
    const drag = await page.locator(gridHop).evaluate(async img => {
      const dataTransfer = new DataTransfer();
      img.dispatchEvent(new DragEvent('dragstart', {bubbles:true, cancelable:true, dataTransfer}));
      const file = dataTransfer.files[0];
      return [file.name, file.type, await window.asBase64(file)];
    });
    assert.deepEqual(drag, ['cats-hop.gif', 'image/gif', gif(120)]);
  }
  await playing(gridSpin, gif(60));
  await copy(tile('Spin'), 'image/gif', gif(60));
  await page.evaluate(() => { window.REACTION_CLIPBOARD = 'test-key'; });
  await launcher('Hop', hop.id, 'original');
  await launcher('Spin', spin.id, undefined);
  await page.click('.toolbar [data-version="transparent"]');
  await playing(gridHop, gif(240));
  await launcher('Hop', hop.id, undefined);
  assert.deepEqual(errors, []);
  await page.close();
}

for (const engine of [chromium, webkit]) {
  const browser = await engine.launch();
  try {
    await exercise(browser, false);
    await exercise(browser, true);
    console.log(engine.name(), 'public and offline pack animation versions, copy and downloads OK');
  } finally {
    await browser.close();
  }
}

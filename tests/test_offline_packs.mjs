// Use tiny actual gallery exports. Both add-ons share the same core Goober.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtempSync, writeFileSync, unlinkSync, rmdirSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {pathToFileURL} from 'node:url';
import {chromium, webkit} from 'playwright';

const exports = JSON.parse(execFileSync(process.env.PYTHON || 'python', ['-B', '-X', 'utf8', '-c', `
from pathlib import Path
from tempfile import TemporaryDirectory
import gallery, io, json
from tests.test_gallery import make_gallery
from tests.test_public_packs import make_packs, write_index

with TemporaryDirectory() as folder:
    root = Path(folder).resolve()
    make_gallery(root)
    gallery.ROOT = root
    core, _ = gallery.read_catalog()
    shared = core[0]["id"]
    info, _ = make_packs(root, shared)
    info[1].update(shared=[shared], count=2)
    write_index(root, info)
    result = {}
    for key in ("core", "tbh", "cheems"):
        stream = io.StringIO()
        rows = core if key == "core" else gallery.public_selection(core, [key], standalone=True)
        gallery.write_html(rows, stream)
        result[key] = stream.getvalue()
    print(json.dumps(result))
`], {encoding:'utf8', maxBuffer:4*1024*1024, cwd:new URL('../', import.meta.url)}));

for (const engine of [chromium, webkit]) {
  const browser = await engine.launch();
  const folder = mkdtempSync(join(tmpdir(),'gallery-offline-'));
  const file = join(folder,'Gallery.html');
  writeFileSync(file, exports.core);
  try {
    const page = await browser.newPage({offline:true,viewport:{width:390,height:844}});
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    page.setDefaultTimeout(8000);
    page.on('request', request => {
      if (/^https?:/.test(request.url())) errors.push(request.url());
    });
    const view = async key => page.waitForSelector('.brand[data-view="' + key + '"]');
    const upload = html => page.setInputFiles('#offline-file', {
      name:'download.html', mimeType:'text/html', buffer:Buffer.from(html),
    });
    await page.goto(pathToFileURL(file).href);
    await view('hamsters');
    await page.click('#switch');
    await page.click('#collections a[href="#goobers"]');
    await view('goobers');
    await page.locator('.tile .star').click();
    await page.click('#library-button');
    await upload(exports.tbh.replace('tbh-grin','tbh-fake'));
    await page.getByText(/matching pack/).waitFor();
    await upload('<script>throw Error("must never execute")</script>' + exports.tbh);
    await view('tbh');
    assert.equal(await page.textContent('#total'),'2');
    assert.equal(await page.textContent('#saved-count'),'1');
    await page.locator('.tile .star[aria-pressed="false"]').click();
    await page.click('#library-button');
    await upload(exports.cheems);
    await view('cheems');
    assert.equal(await page.textContent('#total'),'2');
    await page.click('#switch');
    await page.click('#collections a[href="#all"]');
    await view('all');
    assert.equal(await page.textContent('#total'),'4');
    assert.equal(await page.textContent('#saved-count'),'2');
    await page.click('#library-button');
    await page.getByRole('button', {name:'Remove TBH Creature'}).click();
    await page.waitForFunction(() => document.querySelector('#total')?.textContent === '3');
    assert.equal(await page.textContent('#saved-count'),'1');
    await page.click('#library-button');
    await upload(exports.tbh);
    await view('tbh');
    assert.equal(await page.textContent('#saved-count'),'2');
    assert.equal(await page.textContent('#collections [href="#all"] .count'),'4');
    assert.deepEqual(errors,[]);
    console.log(engine.name(), 'passed verified offline imports, tamper rejection, shared favorites and removal');
  } finally {
    await browser.close();
    unlinkSync(file);
    rmdirSync(folder);
  }
}

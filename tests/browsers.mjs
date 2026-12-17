import { chromium, webkit } from 'playwright';

// Every run gets a fresh browser. Tests that share storage across tabs use
// browser.newContext() directly instead of opening isolated pages here.
export async function forEachBrowser(run) {
  for (const type of [chromium, webkit]) {
    const browser = await type.launch();
    try {
      const errors = [];
      async function newPage(options, timeout) {
        const page = await browser.newPage(options);
        if (timeout !== undefined) page.setDefaultTimeout(timeout);
        page.on('pageerror', error => errors.push(error.message));
        return page;
      }
      await run({ engine: type.name(), browser, newPage, errors });
    } finally {
      await browser.close();
    }
  }
}

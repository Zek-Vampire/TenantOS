import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { chromium } from 'playwright';

const root = new URL('../../docs/ui-screenshots/', import.meta.url);
const manifest = JSON.parse(await readFile(new URL('manifest.json', root), 'utf8'));
assert.deepEqual(manifest.failures, []);
assert.ok(manifest.pages.length >= 29);
const files = [];
for (const dir of ['desktop', 'tablet', 'mobile']) {
  const names = await readdir(new URL(dir + '/', root));
  const actual = names.filter(name => name.endsWith('.png')).map(name => dir + '/' + name);
  const expected = manifest.pages.map(view => view[dir]).filter(Boolean);
  assert.deepEqual(actual.sort(), expected.sort());
  files.push(...actual);
}
assert.ok(files.length >= 85);
const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.setDefaultTimeout(5000);
  await page.goto(new URL('index.html', root).href);
  const paths = await page.locator('.shot img').evaluateAll(async images => {
    await Promise.all(images.map(image => {
      image.loading = 'eager';
      return image.decode();
    }));
    return images.map(image => image.getAttribute('src'));
  });
  assert.deepEqual(paths.sort(), files.sort());
  for (const button of await page.locator('[data-filter-group]').all()) {
    const group = await button.getAttribute('data-filter-group');
    const value = await button.getAttribute('data-filter-value');
    if (value === 'all') continue;
    await button.click();
    const visible = page.locator('.shot:visible');
    const matching = '.shot[data-' + group + '="' + value + '"]';
    assert.ok(await visible.count());
    assert.equal(await visible.count(), await page.locator(matching).count());
    assert.equal(await visible.count(), await page.locator(matching + ':visible').count());
    await page.click('[data-filter-group="' + group + '"][data-filter-value="all"]');
  }
  await page.locator('[data-lightbox]').first().click();
  await page.locator('#lightbox').waitFor();
  const src = await page.getAttribute('#lightbox-img', 'src');
  await page.click('#lightbox-next');
  assert.notEqual(await page.getAttribute('#lightbox-img', 'src'), src);
  await page.click('#lightbox-prev');
  assert.equal(await page.getAttribute('#lightbox-img', 'src'), src);
  await page.keyboard.press('Escape');
  await page.locator('#lightbox').waitFor({state:'hidden'});
  assert.deepEqual(errors, []);
  console.log(files.length, 'offline images, manifest, filters and lightbox passed');
} finally {
  await browser.close();
}

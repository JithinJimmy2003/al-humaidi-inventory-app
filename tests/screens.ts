// Drives the preview in a real browser: takes screenshots and exercises the
// staff photo flow. Run with the preview server already started.
import { chromium, type Page } from 'playwright';

const BASE = process.env.BASE ?? 'http://localhost:4173';
const OUT = process.argv[2] ?? '/tmp/shots';
const photos = ['/home/claude/extract/img2.png', '/home/claude/extract/img3.png', '/home/claude/extract/img4.png'];

const browser = await chromium.launch();
const errors: string[] = [];
const watch = (p: Page, tag: string) => {
  p.on('console', (m) => m.type() === 'error' && !m.text().includes('fonts.g') && errors.push(`${tag}: ${m.text()}`));
  p.on('pageerror', (e) => errors.push(`${tag}: ${e.message}`));
};

async function shot(p: Page, name: string, full = false) {
  await p.waitForTimeout(350);
  await p.screenshot({ path: `${OUT}/${name}.png`, fullPage: full });
}

// Desktop
const desk = await browser.newPage({ viewport: { width: 1280, height: 860 } });
watch(desk, 'desktop');
await desk.goto(BASE);
await desk.waitForSelector('.row');
await shot(desk, '01-desktop-home');
await shot(desk, '01b-desktop-full', true);

// Staff sign-in and photo upload on desktop
await desk.getByRole('button', { name: 'Staff sign-in' }).click();
await desk.locator('dialog.modal').getByLabel('Your name').fill('Jithin');
await desk.locator('dialog.modal').getByLabel('Staff password').fill('counter-2026');
await desk.getByRole('button', { name: 'Sign in', exact: true }).click();
await desk.waitForSelector('text=Signed in as Jithin');

for (const [code, files] of [
  ['BM200ABL', [photos[0]]],
  ['BMDP03BL', [photos[1], photos[2]]],
  ['BM020ABL', [photos[2]]],
] as const) {
  await desk.getByRole('searchbox').fill(code);
  await desk.locator('.row').first().click();
  await desk.waitForSelector('dialog.sheet[open] .strip-add');
  await desk.locator('dialog.sheet input[type=file]').setInputFiles([...files]);
  await desk.waitForFunction((n) => document.querySelectorAll('dialog.sheet .strip-btn').length >= n, files.length, { timeout: 20000 });
  if (code === 'BMDP03BL') await shot(desk, '02-desktop-sheet-staff');
  await desk.keyboard.press('Escape');
  await desk.waitForTimeout(200);
}
await desk.getByRole('searchbox').fill('');
await desk.getByRole('searchbox').fill('dead handle');
await shot(desk, '03-desktop-search');

// Phone, signed out
const phone = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
watch(phone, 'phone');
await phone.goto(BASE);
await phone.waitForSelector('.row');
await shot(phone, '04-phone-home');
await phone.goto(`${BASE}/?item=BMDP03BL`);
await phone.waitForSelector('dialog.sheet[open] .stage img');
await shot(phone, '05-phone-sheet-qr');
await phone.goto(`${BASE}/?item=${encodeURIComponent('BMD03XCL')}`);
await phone.waitForSelector('dialog.sheet[open]');
await shot(phone, '06-phone-sheet-longbin');
await phone.keyboard.press('Escape');

// Arabic on phone
await phone.goto(`${BASE}/?lang=ar`);
await phone.waitForSelector('.row');
await phone.getByRole('searchbox').fill('bmdp');
await shot(phone, '07-phone-arabic');
await phone.locator('.row').first().click();
await phone.waitForSelector('dialog.sheet[open]');
await shot(phone, '08-phone-arabic-sheet');

// Malayalam, filters
await phone.goto(`${BASE}/?lang=ml`);
await phone.waitForSelector('.row');
await phone.locator('.filter').nth(3).click();
await shot(phone, '09-phone-malayalam-out');

// Empty search
await phone.goto(`${BASE}/?lang=en`);
await phone.waitForSelector('.row');
await phone.getByRole('searchbox').fill('zzzz');
await shot(phone, '10-phone-empty');

// Warehouses
await phone.goto(`${BASE}/?wh=all`);
await phone.waitForSelector('.row');
await phone.getByRole('searchbox').fill('bm020');
await shot(phone, '12-phone-all-warehouses');
await phone.getByRole('button', { name: 'Abuman warehouse 212' }).click();
await phone.getByRole('searchbox').fill('');
await shot(phone, '13-phone-212');
await phone.goto(`${BASE}/?item=BM020ABL&at=212`);
await phone.waitForSelector('dialog.sheet[open] .place');
await shot(phone, '14-phone-sheet-two-warehouses');
await desk.goto(`${BASE}/?wh=all`);
await desk.waitForSelector('.row');
await desk.getByRole('searchbox').fill('blast pot');
await shot(desk, '15-desktop-all-warehouses');

console.log(errors.length ? `ERRORS:\n${errors.join('\n')}` : 'no console errors');
await browser.close();

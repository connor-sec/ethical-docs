const { test, expect } = require('@playwright/test');
const fs = require('fs');
const os = require('os');
const path = require('path');

const PAGES = [
  {
    name: 'invoice',
    file: 'Ethical_Invoice.html',
    title: 'Ethical Invoice',
    number: '#invoiceNumber',
    dates: ['#invoiceDate', '#sigDate'],
    due: '#dueDate',
    draftKey: 'localInvoiceDraft',
    notesInclude: 'Thank you for your business',
  },
  {
    name: 'work order',
    file: 'Ethical_WorkOrder.html',
    title: 'Ethical Work Order',
    number: '#woNumber',
    dates: ['#woDate', '#scheduledDate', '#sigDate'],
    due: null,
    draftKey: 'ethicalWorkOrderDraft',
    notesInclude: null,
  },
];

const TINY_GIF = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==';

function installPrintStub(page) {
  return page.addInitScript(() => {
    window.__printCalls = 0;
    window.print = function stubPrint() {
      window.__printCalls += 1;
    };
  });
}

async function addAddresses(page, lines) {
  for (const line of lines) {
    await page.locator('#addAddressBtn').click();
    const areas = page.locator('#addressesList textarea');
    await areas.nth(await areas.count() - 1).fill(line);
  }
}

async function buildPrint(page) {
  await page.evaluate(() => downloadPDF());
}

async function frameDocNumbers(page) {
  return page.evaluate(() => {
    const frame = document.querySelector('iframe[data-print-frame]');
    if (!frame || !frame.contentDocument) return [];
    return Array.from(frame.contentDocument.querySelectorAll('.print-doc-number')).map((el) => el.textContent.trim());
  });
}

async function frameCell(page, selector) {
  return page.evaluate((sel) => {
    const frame = document.querySelector('iframe[data-print-frame]');
    const el = frame && frame.contentDocument.querySelector(sel);
    return el ? el.textContent.trim() : '';
  }, selector);
}

for (const doc of PAGES) {
  test.describe(doc.name + ' local dates', () => {
    test.use({ timezoneId: 'America/New_York' });

    test('evening Eastern uses the local calendar day, not UTC', async ({ page }) => {
      await page.clock.install({ time: new Date('2026-11-18T20:00:00-05:00') });
      await page.goto('/' + doc.file);

      const utcDay = await page.evaluate(() => new Date().toISOString().slice(0, 10));
      expect(utcDay).toBe('2026-11-19');

      for (const sel of doc.dates) {
        await expect(page.locator(sel)).toHaveValue('2026-11-18');
      }
      if (doc.due) await expect(page.locator(doc.due)).toHaveValue('2026-12-18');

      page.once('dialog', (dialog) => dialog.accept());
      await page.getByRole('button', { name: 'Reset' }).click();

      for (const sel of doc.dates) {
        await expect(page.locator(sel)).toHaveValue('2026-11-18');
      }
      if (doc.due) await expect(page.locator(doc.due)).toHaveValue('2026-12-18');
    });
  });

  test.describe(doc.name, () => {
    let dialogs;

    test.beforeEach(async ({ page }) => {
      dialogs = [];
      page.on('pageerror', (err) => {
        throw err;
      });
      page.on('dialog', async (dialog) => {
        dialogs.push(dialog.message());
        await dialog.accept();
      });
      await installPrintStub(page);
      await page.goto('/' + doc.file);
    });

    test('quoted signature fonts keep the chosen family and size in the print document', async ({ page }) => {
      await page.locator('#pocName').fill('Alex Rivera');
      await page.locator('#sigSize').fill('42');
      await buildPrint(page);

      const segoe = await page.locator('#printContainer .print-sig-name').evaluate((el) => ({
        size: el.style.fontSize,
        family: el.style.fontFamily,
        text: el.textContent,
      }));
      expect(segoe.size).toBe('42px');
      expect(segoe.family.toLowerCase()).toContain('segoe script');
      expect(segoe.text).toContain('Alex Rivera');

      await page.emulateMedia({ media: 'print' });
      const computed = await page.locator('#printContainer .print-sig-name').evaluate((el) => ({
        size: getComputedStyle(el).fontSize,
        family: getComputedStyle(el).fontFamily,
      }));
      expect(computed.size).toBe('42px');
      expect(computed.family.toLowerCase()).toContain('segoe script');

      const frameSig = await page.evaluate(() => {
        const el = document.querySelector('iframe[data-print-frame]').contentDocument.querySelector('.print-sig-name');
        return { size: el.style.fontSize, family: el.style.fontFamily };
      });
      expect(frameSig.size).toBe('42px');
      expect(frameSig.family.toLowerCase()).toContain('segoe script');

      await page.emulateMedia({ media: 'screen' });
      await page.selectOption('#sigFont', { label: 'Brush Script' });
      await page.locator('#sigSize').fill('48');
      await buildPrint(page);
      const brush = await page.locator('#printContainer .print-sig-name').evaluate((el) => ({
        size: el.style.fontSize,
        family: el.style.fontFamily,
      }));
      expect(brush.size).toBe('48px');
      expect(brush.family.toLowerCase()).toContain('brush script');

      await page.selectOption('#sigFont', { label: 'Generic Cursive' });
      await page.locator('#sigSize').fill('28');
      await buildPrint(page);
      await expect(page.locator('#printContainer .print-sig-name')).toHaveCSS('font-size', '28px');
    });

    test('document numbers keep prefixes, leading zeros, or a suffix', async ({ page }) => {
      await page.locator(doc.number).fill('INV-1042');
      await addAddresses(page, ['100 Main', '200 Main']);
      await buildPrint(page);
      expect(await frameDocNumbers(page)).toEqual(['INV-1042', 'INV-1043']);

      await page.locator(doc.number).fill('001042');
      await buildPrint(page);
      expect(await frameDocNumbers(page)).toEqual(['001042', '001043']);

      await page.locator(doc.number).fill('DRAFT');
      await buildPrint(page);
      expect(await frameDocNumbers(page)).toEqual(['DRAFT-1', 'DRAFT-2']);

      await page.locator(doc.number).fill('999');
      await buildPrint(page);
      expect(await frameDocNumbers(page)).toEqual(['999', '1000']);

      await page.locator('#addressesList .remove-addr, #addressesList .remove-btn').first().click();
      await page.locator(doc.number).fill('INV-1042');
      await buildPrint(page);
      expect(await frameDocNumbers(page)).toEqual(['INV-1042']);
    });

    test('typed amounts match the screen and the printout', async ({ page }) => {
      await page.selectOption('#currency', 'EUR');
      await page.locator('.qty-input').fill('3');
      await page.locator('.amount-input').fill('100');

      await expect(page.locator('.rate-input')).toHaveValue('33.33');
      const shownAmount = await page.locator('.amount-input').inputValue();
      expect(Number(shownAmount)).toBe(100);

      await page.getByRole('button', { name: /Add Line Item/ }).click();
      expect(Number(await page.locator('.amount-input').first().inputValue())).toBe(100);
      await expect(page.locator('.rate-input').first()).toHaveValue('33.33');

      await page.getByRole('button', { name: /Save Draft/ }).click();
      await page.getByRole('button', { name: /Load Last Draft/ }).click();
      expect(Number(await page.locator('.amount-input').first().inputValue())).toBe(100);
      await expect(page.locator('.rate-input').first()).toHaveValue('33.33');
      if (doc.name === 'invoice') {
        await expect(page.locator('#subtotal')).toHaveText('€100.00');
        await expect(page.locator('#grandTotal')).toHaveText('€100.00');
      }

      await buildPrint(page);
      const rate = await frameCell(page, '.print-rate');
      const amount = await frameCell(page, '.print-amount');
      expect(rate).toBe('€33.33');
      expect(amount).toBe('€100.00');
      const body = await page.evaluate(() => document.querySelector('iframe[data-print-frame]').contentDocument.body.textContent);
      expect(body).not.toContain('99.99');

      await page.locator('.qty-input').first().fill('0');
      await page.locator('.amount-input').first().fill('250');
      await expect(page.locator('.amount-input').first()).toHaveValue('0.00');
      await buildPrint(page);
      expect(await frameCell(page, '.print-amount')).toContain('0.00');
      expect(await frameCell(page, '.print-qty')).toBe('0');

      await page.locator('.qty-input').first().evaluate((el) => {
        el.value = '-4';
        el.dispatchEvent(new Event('input', { bubbles: true }));
      });
      await expect(page.locator('.qty-input').first()).toHaveValue('0');
      await page.locator('.rate-input').first().evaluate((el) => {
        el.value = '-12';
        el.dispatchEvent(new Event('input', { bubbles: true }));
      });
      await expect(page.locator('.rate-input').first()).toHaveValue('0');
      await buildPrint(page);
      expect(await frameCell(page, '.print-amount')).toContain('0.00');
      expect(await frameCell(page, '.print-rate')).not.toContain('-');
    });

    test('removing a logo prints nothing and saves an empty logo', async ({ page }) => {
      await page.evaluate((src) => applyLogoSrc(src), TINY_GIF);
      await page.locator('.logo-remove').click();

      const removed = await page.evaluate(() => ({
        attr: document.getElementById('logoImg').getAttribute('src'),
        stored: currentLogoForSave(),
        hidden: document.getElementById('logoImg').classList.contains('hidden'),
      }));
      expect(removed.attr).toBeNull();
      expect(removed.stored).toBe('');
      expect(removed.hidden).toBe(true);

      await buildPrint(page);
      const logos = await page.evaluate(() => document.querySelector('iframe[data-print-frame]').contentDocument.querySelectorAll('.print-logo').length);
      expect(logos).toBe(0);

      await page.getByRole('button', { name: /Save Draft/ }).click();
      const saved = await page.evaluate((key) => JSON.parse(localStorage.getItem(key)), doc.draftKey);
      expect(saved.logo).toBe('');
      expect(dialogs.some((message) => /Draft saved/i.test(message))).toBeTruthy();
    });

    test('loading a draft without a logo clears the logo on screen', async ({ page }) => {
      await page.evaluate((src) => applyLogoSrc(src), TINY_GIF);
      await page.selectOption('#currency', 'EUR');
      await page.evaluate((key) => {
        localStorage.setItem(key, JSON.stringify({
          invoiceNumber: '55',
          woNumber: '55',
          notes: 'loaded note',
          currency: 'GBP',
          logo: '',
          items: [{ id: 1, description: 'Cable', qty: 2, rate: 4, amount: 8, type: 'Material' }],
          addresses: [],
          checklist: [],
        }));
      }, doc.draftKey);

      await page.getByRole('button', { name: /Load Last Draft/ }).click();
      expect(await page.evaluate(() => currentLogoForSave())).toBe('');
      expect(await page.evaluate(() => document.getElementById('logoImg').getAttribute('src'))).toBeNull();
      await expect(page.locator('#currency')).toHaveValue('GBP');
      await expect(page.locator('#notes')).toHaveValue('loaded note');
      await expect(page.locator('.amount-input')).toHaveValue('8.00');

      await page.evaluate((src) => applyLogoSrc(src), TINY_GIF);
      await page.evaluate((key) => {
        const raw = JSON.parse(localStorage.getItem(key));
        raw.logo = window.location.href;
        localStorage.setItem(key, JSON.stringify(raw));
      }, doc.draftKey);
      await page.getByRole('button', { name: /Load Last Draft/ }).click();
      expect(await page.evaluate(() => currentLogoForSave())).toBe('');
    });

    test('reset restores currency, signature style, and default notes', async ({ page }) => {
      const defaultNotes = await page.locator('#notes').evaluate((el) => el.defaultValue);
      if (doc.notesInclude) expect(defaultNotes).toContain(doc.notesInclude);
      else expect(defaultNotes).toBe('');

      await page.selectOption('#currency', 'EUR');
      await page.selectOption('#sigFont', { label: 'Comic Sans' });
      await page.locator('#sigSize').fill('50');
      await page.locator('#notes').fill('temporary note');
      await page.locator('#companyName').fill('Acme');

      await page.getByRole('button', { name: 'Reset' }).click();

      await expect(page.locator('#currency')).toHaveValue('USD');
      await expect(page.locator('#sigSize')).toHaveValue('36');
      await expect(page.locator('#sigSizeLabel')).toHaveText('36px');
      const font = await page.locator('#sigFont').inputValue();
      expect(font).toContain('Segoe Script');
      expect(font).not.toContain('Comic Sans');
      await expect(page.locator('#notes')).toHaveValue(defaultNotes);
      await expect(page.locator('#companyName')).toHaveValue('');
      expect(await page.evaluate(() => currentLogoForSave())).toBe('');
    });

    test('a storage failure while saving shows an error instead of failing silently', async ({ page }) => {
      await page.locator('#companyName').fill('Acme');
      await page.evaluate(() => {
        localStorage.setItem = function () {
          throw new DOMException('The quota has been exceeded.', 'QuotaExceededError');
        };
      });
      await page.getByRole('button', { name: /Save Draft/ }).click();
      expect(dialogs.some((message) => /storage is full/i.test(message) && /logo/i.test(message))).toBeTruthy();
      const stored = await page.evaluate((key) => localStorage.getItem(key), doc.draftKey);
      expect(stored).toBeNull();
    });

    test('large logos are scaled down before they are stored', async ({ page }) => {
      const result = await page.evaluate(async () => {
        const canvas = document.createElement('canvas');
        canvas.width = 1400;
        canvas.height = 1400;
        const ctx = canvas.getContext('2d');
        const pixels = ctx.createImageData(canvas.width, canvas.height);
        for (let i = 0; i < pixels.data.length; i += 4) {
          pixels.data[i] = (i * 13) % 255;
          pixels.data[i + 1] = (i * 7) % 255;
          pixels.data[i + 2] = (i * 3) % 255;
          pixels.data[i + 3] = 255;
        }
        ctx.putImageData(pixels, 0, 0);
        const big = canvas.toDataURL('image/png');
        const small = await prepareLogoDataUrl(big);
        return { big: big.length, small: small.length, header: small.slice(0, 20) };
      });
      expect(result.big).toBeGreaterThan(900000);
      expect(result.small).toBeLessThanOrEqual(900000);
      expect(result.small).toBeLessThan(result.big);
      expect(result.header).toContain('data:image/');

      const tiny = await page.evaluate(async (src) => prepareLogoDataUrl(src), TINY_GIF);
      expect(tiny).toBe(TINY_GIF);
    });

    test('choosing a logo file shows it, and print is not cleared on a timer', async ({ page }) => {
      const png = Buffer.from(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
        'base64'
      );
      const file = path.join(os.tmpdir(), 'ethical-docs-tiny-' + doc.name.replace(/\s+/g, '-') + '.png');
      fs.writeFileSync(file, png);
      await page.setInputFiles('#logoInput', file);
      await expect.poll(async () => page.evaluate(() => currentLogoForSave())).toMatch(/^data:image\/png/);

      await page.locator(doc.number).fill('42');
      await buildPrint(page);
      expect(await page.evaluate(() => window.__printCalls)).toBeGreaterThan(0);
      const logos = await page.evaluate(() => document.querySelector('iframe[data-print-frame]').contentDocument.querySelectorAll('img.print-logo').length);
      expect(logos).toBe(1);

      await page.waitForTimeout(2500);
      await expect(page.locator('iframe[data-print-frame]')).toHaveCount(1);
      const stillThere = await page.evaluate(() => document.querySelector('iframe[data-print-frame]').contentDocument.body.textContent);
      expect(stillThere).toContain('42');
      expect(await page.locator('#printContainer').innerHTML()).toContain('42');

      await page.evaluate(() => {
        document.querySelector('iframe[data-print-frame]').contentWindow.dispatchEvent(new Event('afterprint'));
      });
      await expect(page.locator('iframe[data-print-frame]')).toHaveCount(0);
      await expect(page.locator('#printContainer')).toBeEmpty();
      await expect(page).toHaveTitle(doc.title);
    });

    test('half cents round up', async ({ page }) => {
      await page.locator('.qty-input').fill('8.35');
      await page.locator('.rate-input').fill('109.1');
      await expect(page.locator('.amount-input')).toHaveValue('910.99');
    });

    test('a rate with a fraction of a cent prints as typed, and large amounts are grouped', async ({ page }) => {
      await page.locator('.qty-input').fill('100000');
      await page.locator('.rate-input').fill('0.125');
      await page.getByRole('button', { name: /Add Line Item/ }).click();
      await expect(page.locator('.rate-input').first()).toHaveValue('0.125');
      await buildPrint(page);
      expect(await frameCell(page, '.print-rate')).toBe('$0.125');
      expect(await frameCell(page, '.print-amount')).toBe('$12,500.00');
    });

    test('a file that is not a readable picture is refused and the old logo stays', async ({ page }) => {
      await page.evaluate((src) => applyLogoSrc(src), TINY_GIF);
      await page.setInputFiles('#logoInput', { name: 'photo.heic', mimeType: 'image/heic', buffer: Buffer.from('not a picture') });
      await expect.poll(() => dialogs.join(' ')).toMatch(/could not open that image/i);
      expect(await page.evaluate(() => currentLogoForSave())).toBe(TINY_GIF);
    });

    test('very long document numbers count up exactly', async ({ page }) => {
      await page.locator(doc.number).fill('20261226000000000019');
      await addAddresses(page, ['100 Main', '200 Main']);
      await buildPrint(page);
      expect(await frameDocNumbers(page)).toEqual(['20261226000000000019', '20261226000000000020']);
    });

    test('blocked storage is explained instead of doing nothing', async ({ page }) => {
      await page.evaluate(() => {
        Object.defineProperty(window, 'localStorage', {
          configurable: true,
          get() { throw new DOMException('denied', 'SecurityError'); },
        });
      });
      await page.getByRole('button', { name: /Load Last Draft/ }).click();
      await page.getByRole('button', { name: /Save Draft/ }).click();
      expect(dialogs).toHaveLength(2);
      for (const message of dialogs) expect(message).toMatch(/blocking storage/i);
    });

    test('a damaged draft changes nothing on the page', async ({ page }) => {
      await page.locator('#companyName').fill('Acme');
      for (const bad of ['{"notes":', '[1]', '"text"']) {
        await page.evaluate(([key, value]) => localStorage.setItem(key, value), [doc.draftKey, bad]);
        await page.getByRole('button', { name: /Load Last Draft/ }).click();
        expect(dialogs.pop()).toMatch(/Could not load draft/);
        await expect(page.locator('#companyName')).toHaveValue('Acme');
      }
    });

    test('draft rows that share an id are still separate, and addresses stop at ten', async ({ page }) => {
      await page.evaluate((key) => localStorage.setItem(key, JSON.stringify({
        items: [{ id: 1, description: 'One', qty: 1, rate: 5 }, null, { id: 1, description: 'Two', qty: 1, rate: 6 }],
        addresses: Array.from({ length: 14 }, (_, i) => ({ id: 3, label: 'Site ' + i, address: 'x' })),
      })), doc.draftKey);
      await page.getByRole('button', { name: /Load Last Draft/ }).click();
      await expect(page.locator('#addressCount')).toHaveText('10 / 10');
      await page.locator('#itemsBody tr').first().getByRole('button', { name: 'Remove' }).click();
      await expect(page.locator('#itemsBody tr')).toHaveCount(1);
      await expect(page.locator('#itemsBody input').first()).toHaveValue('Two');
    });

    test('it asks before loading over unsaved work or replacing a different draft', async ({ page }) => {
      page.removeAllListeners('dialog');
      const seen = [];
      let accept = false;
      page.on('dialog', async (dialog) => {
        seen.push([dialog.type(), dialog.message()]);
        await (accept || dialog.type() === 'alert' ? dialog.accept() : dialog.dismiss());
      });
      const save = page.getByRole('button', { name: /Save Draft/ });
      const load = page.getByRole('button', { name: /Load Last Draft/ });

      await page.locator(doc.number).fill('A-1');
      await page.locator('#companyName').fill('First');
      await save.click();
      await load.click();
      expect(seen.map((d) => d[0])).toEqual(['alert', 'alert']);

      await page.locator('#companyName').fill('Second');
      await load.click();
      expect(seen.at(-1)[0]).toBe('confirm');
      await expect(page.locator('#companyName')).toHaveValue('Second');

      await page.locator(doc.number).fill('B-2');
      await save.click();
      expect(seen.at(-1)[1]).toContain('A-1');
      expect(await page.evaluate((key) => JSON.parse(localStorage.getItem(key)).companyName, doc.draftKey)).toBe('First');

      accept = true;
      await save.click();
      expect(await page.evaluate((key) => JSON.parse(localStorage.getItem(key)).companyName, doc.draftKey)).toBe('Second');
    });

    test('an exported draft opens on another machine with everything in it', async ({ page, browser }) => {
      await page.locator(doc.number).fill('AB/1042');
      await page.locator('#companyName').fill('Example Facilities');
      await page.locator('#engagementRef').fill('SOW-2026-014');
      await page.locator('#notes').fill('Line one\nLine <two> & "three"');
      await page.locator('#currency').selectOption('EUR');
      await page.locator('#sigSize').fill('44');
      await page.locator('.rate-input').fill('0.125');
      await page.locator('.qty-input').fill('8');
      await addAddresses(page, ['1 Example Street', '2 Example Street']);
      await page.evaluate((gif) => applyLogoSrc(gif), TINY_GIF);
      const before = await page.evaluate(() => collectDraft());

      const waiting = page.waitForEvent('download');
      await page.getByRole('button', { name: 'Export Draft' }).click();
      const download = await waiting;
      expect(download.suggestedFilename()).toBe(doc.name.replace(' ', '-') + '-AB-1042.json');
      const saved = await download.path();

      const other = await browser.newContext();
      const second = await other.newPage();
      const messages = [];
      second.on('dialog', (dialog) => { messages.push(dialog.message()); dialog.accept(); });
      await second.goto('/' + doc.file);
      await second.locator('#draftFile').setInputFiles({ name: 'draft.json', mimeType: 'application/json', buffer: fs.readFileSync(saved) });
      await expect.poll(() => messages.join()).toMatch(/Draft imported/);
      expect(messages).toHaveLength(1);
      expect(await second.evaluate(() => collectDraft())).toEqual(before);
      await expect(second.locator('#addressCount')).toHaveText('2 / 10');
      await other.close();
    });

    test('files that are not a draft for this tool change nothing', async ({ page }) => {
      page.removeAllListeners('dialog');
      const messages = [];
      page.on('dialog', (dialog) => { messages.push(dialog.message()); dialog.accept(); });
      await page.locator('#companyName').fill('Keep me');
      const before = await page.evaluate(() => collectDraft());
      const good = await page.evaluate(() => ({ format: FILE_FORMAT, version: FILE_VERSION, document: DOC.noun, draft: {} }));
      const files = [
        ['{ broken', /not a draft/],
        ['null', /not a draft/],
        ['{"companyName":"Other"}', /not a draft/],
        [JSON.stringify({ ...good, draft: [] }), /not a draft/],
        [JSON.stringify({ ...good, version: 2 }), /different version/],
        [JSON.stringify({ ...good, document: doc.name === 'invoice' ? 'work order' : 'invoice' }), /different document/],
        [' '.repeat(10 * 1024 * 1024 + 1), /too large/],
      ];
      for (const [content, reason] of files) {
        messages.length = 0;
        await page.locator('#draftFile').setInputFiles({ name: 'draft.json', mimeType: 'application/json', buffer: Buffer.from(content) });
        await expect.poll(() => messages.join()).toMatch(reason);
        expect(messages.join()).toContain('Nothing on this page was changed');
        expect(await page.evaluate(() => collectDraft())).toEqual(before);
      }
    });

    test('import asks before replacing unsaved work, and odd values cannot break the page', async ({ page }) => {
      page.removeAllListeners('dialog');
      const messages = [];
      let answer = false;
      page.on('dialog', (dialog) => { messages.push(dialog.message()); return answer ? dialog.accept() : dialog.dismiss(); });
      await page.locator('#companyName').fill('Unsaved');
      const content = await page.evaluate(() => JSON.stringify({
        format: FILE_FORMAT, version: FILE_VERSION, document: DOC.noun,
        draft: {
          companyName: '<img src=x onerror="window.__ran=1">', currency: 'XYZ', sigFont: 'nope', sigSize: 900, logo: 'https://example.com/x.png',
          items: [{ description: '"><script>window.__ran=1</script>', qty: -4, rate: 'x', type: '"><b>' }, null, 7], addresses: 'none',
        },
      }));
      const send = () => page.locator('#draftFile').setInputFiles({ name: 'draft.json', mimeType: 'application/json', buffer: Buffer.from(content) });
      await send();
      await expect.poll(() => messages.join()).toMatch(/has not been saved/);
      await expect(page.locator('#companyName')).toHaveValue('Unsaved');

      answer = true;
      await send();
      await expect.poll(() => messages.join()).toMatch(/Draft imported/);
      await expect(page.locator('#companyName')).toHaveValue('<img src=x onerror="window.__ran=1">');
      await buildPrint(page);
      const state = await page.evaluate(() => ({ ran: window.__ran, data: collectDraft() }));
      expect(state.ran).toBeUndefined();
      expect(state.data).toMatchObject({ currency: 'USD', sigSize: '36', logo: '', addresses: [] });
      expect(state.data.sigFont).toContain('Segoe Script');
      expect(state.data.items).toHaveLength(1);
      expect(state.data.items[0]).toMatchObject({ qty: 0, rate: 0, amount: 0 });
    });

    test('the engagement reference is saved but never printed, and Reset clears it', async ({ page }) => {
      page.removeAllListeners('dialog');
      page.on('dialog', (dialog) => dialog.accept());
      const field = page.getByLabel('Engagement Reference');
      await field.fill('SOW-SECRET-77');
      await addAddresses(page, ['1 Example Street', '2 Example Street']);
      await buildPrint(page);
      const printed = await page.evaluate(() => document.querySelector('iframe[data-print-frame]').contentDocument.documentElement.outerHTML);
      expect(printed).toContain('1 Example Street');
      expect(printed).not.toContain('SOW-SECRET-77');
      expect(printed).not.toMatch(/engagement/i);

      await page.getByRole('button', { name: 'Save Draft' }).click();
      expect(await page.evaluate((key) => JSON.parse(localStorage.getItem(key)).engagementRef, doc.draftKey)).toBe('SOW-SECRET-77');
      await page.getByRole('button', { name: 'Reset' }).click();
      await expect(field).toHaveValue('');
      await page.getByRole('button', { name: 'Load Last Draft' }).click();
      await expect(field).toHaveValue('SOW-SECRET-77');

      // Drafts from before this field existed still load, with the field empty.
      await page.evaluate((key) => {
        const old = JSON.parse(localStorage.getItem(key));
        delete old.engagementRef;
        localStorage.setItem(key, JSON.stringify(old));
      }, doc.draftKey);
      await page.getByRole('button', { name: 'Load Last Draft' }).click();
      await expect(field).toHaveValue('');
    });

    test('the page fits a phone and the description is usable', async ({ page }) => {
      await page.setViewportSize({ width: 360, height: 740 });
      await addAddresses(page, ['100 Main']);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
      const box = await page.locator('#itemsBody input').first().boundingBox();
      expect(box.width).toBeGreaterThan(200);
    });

    test('every field has a name for screen readers', async ({ page }) => {
      await addAddresses(page, ['100 Main']);
      if (doc.name === 'work order') await page.locator('#addCheckBtn').click();
      const unnamed = await page.evaluate(() => Array.from(document.querySelectorAll('.app-container input:not([type=file]), .app-container select, .app-container textarea, button'))
        .filter((el) => !el.getAttribute('aria-label') && !(el.labels && el.labels.length) && !/\w/.test(el.textContent))
        .map((el) => el.id || el.outerHTML.slice(0, 80)));
      expect(unnamed).toEqual([]);
    });

    test('the page cannot contact anything, and still prints with its styles', async ({ page }) => {
      const asked = [];
      await page.route('**/leak*', (route) => { asked.push(route.request().url()); return route.abort(); });
      const result = await page.evaluate(async () => {
        const img = new Image();
        img.src = '/leak.png';
        return fetch('/leak').then(() => 'sent', () => 'blocked');
      });
      expect(result).toBe('blocked');
      expect(asked).toEqual([]);
      await buildPrint(page);
      expect(await page.evaluate(() => document.querySelector('iframe[data-print-frame]').contentDocument.styleSheets[0].cssRules.length)).toBeGreaterThan(50);
    });
  });
}

test('a line item is never cut in half between two printed sheets', async ({ page }) => {
  for (const doc of PAGES) {
    await installPrintStub(page);
    await page.goto('/' + doc.file);
    await buildPrint(page);
    await page.emulateMedia({ media: 'print' });
    await expect(page.locator('#printContainer .print-table tbody tr').first()).toHaveCSS('break-inside', 'avoid');
    await expect(page.locator('#printContainer .print-sig-section')).toHaveCSS('break-inside', 'avoid');
    await page.emulateMedia({ media: 'screen' });
  }
});

test('invoice tax and discount can never make the printed lines disagree with the total', async ({ page }) => {
  await installPrintStub(page);
  await page.goto('/Ethical_Invoice.html');
  await page.locator('.rate-input').fill('100');
  for (const id of ['#taxRate', '#discount']) {
    await page.locator(id).evaluate((el) => {
      el.value = '-50';
      el.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await expect(page.locator(id)).toHaveValue('0');
  }
  await expect(page.locator('#grandTotal')).toHaveText('$100.00');

  await page.locator('#taxRate').fill('10');
  await page.locator('#discount').fill('500');
  await expect(page.locator('#grandTotal')).toHaveText('$0.00');
  await buildPrint(page);
  const lines = await page.evaluate(() => Array.from(document.querySelector('iframe[data-print-frame]').contentDocument.querySelectorAll('.print-total-row span:last-child')).map((el) => el.textContent));
  expect(lines).toEqual(['$100.00', '$10.00', '-$110.00', '$0.00']);
});

test('invoice due date follows the date and terms until one is picked', async ({ page }) => {
  await page.goto('/Ethical_Invoice.html');
  const due = page.locator('#dueDate');
  await page.locator('#invoiceDate').fill('2027-01-31');
  await expect(due).toHaveValue('2027-03-02');
  await page.locator('#paymentTerms').fill('Net 15');
  await expect(due).toHaveValue('2027-02-15');
  await page.locator('#paymentTerms').fill('Due on receipt');
  await expect(due).toHaveValue('2027-01-31');
  await due.fill('2027-04-01');
  await page.locator('#paymentTerms').fill('Net 60');
  await page.locator('#invoiceDate').fill('2027-02-10');
  await expect(due).toHaveValue('2027-04-01');
});

test('line amounts and types are not cut off on a computer screen', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  for (const doc of PAGES) {
    await page.goto('/' + doc.file);
    await page.locator('.rate-input').fill('1234.56');
    const type = page.getByLabel('Type', { exact: true });
    if (await type.count()) await type.selectOption('Material');
    const cut = await page.evaluate(() => Array.from(document.querySelectorAll('#itemsBody input[type=number], #itemsBody select')).filter((el) => {
      const style = getComputedStyle(el);
      const pen = document.createElement('canvas').getContext('2d');
      pen.font = style.font;
      const arrow = el.tagName === 'SELECT' ? 20 : 0; // a number box already leaves its buttons out of clientWidth
      return pen.measureText(el.value).width + arrow > el.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
    }).map((el) => el.className || el.tagName));
    expect(cut, doc.name).toEqual([]);
  }
});

test('work order leaves blank checklist tasks off the printout', async ({ page }) => {
  await installPrintStub(page);
  await page.goto('/Ethical_WorkOrder.html');
  await page.locator('#addCheckBtn').click();
  await page.locator('#addCheckBtn').click();
  await page.locator('.check-item input[type="text"]').first().fill('Check the panel');
  await buildPrint(page);
  expect(await page.evaluate(() => document.querySelector('iframe[data-print-frame]').contentDocument.querySelectorAll('.print-check-item').length)).toBe(1);
});

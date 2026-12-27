// Builds the two single-file pages from src/. No dependencies.
//   node build.mjs          write the pages
//   node build.mjs --check  fail if a committed page does not match src/
import { existsSync, readFileSync, writeFileSync } from 'node:fs';

const PAGES = [
  {
    file: 'Ethical_Invoice.html',
    dir: 'invoice',
    title: 'Ethical Invoice',
    icon: '📄',
    sidebarNote: 'Fully local — nothing leaves your browser. When you print, one invoice page is created for each service address (up to 10) as a single multi-page PDF.',
  },
  {
    file: 'Ethical_WorkOrder.html',
    dir: 'workorder',
    title: 'Ethical Work Order',
    icon: '🔧',
    sidebarNote: 'Fully local work order tool. Nothing leaves your browser. One page per service address when printing.',
  },
];

const at = path => new URL(path, import.meta.url);
// Windows checkouts may have CRLF. The built pages are always LF.
const read = path => readFileSync(at(path), 'utf8').replace(/\r\n/g, '\n').trimEnd();
const src = path => read('src/' + path);

// Replaces {{name}}. An unknown name stops the build. The text put in is not searched again.
const fill = (template, values) => template.replace(/\{\{(\w+)\}\}/g, (_, name) => {
  if (!(name in values)) throw new Error('Nothing to put in {{' + name + '}}');
  return values[name];
});

function build(page) {
  const css = ['shared/page.css', page.dir + '/page.css', 'shared/phone-print.css'].map(src).join('\n\n');
  const js = [page.dir + '/page.js', 'shared/values.js', 'shared/form.js', 'shared/print.js', 'shared/drafts.js'].map(src).join('\n\n');
  if (/<\/script/i.test(js) || /<\/style/i.test(css)) throw new Error('A closing tag inside the code would end it early: ' + page.dir);
  const parts = { ...page, logo: src('shared/logo.html'), addresses: src('shared/addresses.html') };
  return fill(src('shared/shell.html'), {
    ...parts,
    css,
    js,
    form: fill(src(page.dir + '/form.html'), parts),
    sidebar: fill(src('shared/sidebar.html'), parts),
  }) + '\n';
}

const check = process.argv.includes('--check');
let stale = false;
for (const page of PAGES) {
  const html = build(page);
  if (!check) {
    writeFileSync(at(page.file), html);
    console.log('Wrote ' + page.file);
  } else if (!existsSync(at(page.file)) || read(page.file) + '\n' !== html) {
    console.error(page.file + ' does not match src/. Run: npm run build');
    stale = true;
  } else {
    console.log(page.file + ' matches src/');
  }
}
if (stale) process.exitCode = 1;

// Dev-only: print the box chain (padding / margin / height) from a section root down to an element.
// node scripts/probe-chain.mjs <url> <width> <section-selector> <first|last>
import { chromium } from 'playwright';
const [url, width, rootSel, which = 'last'] = process.argv.slice(2);
const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: +width, height: 900 } });
await p.goto(url, { waitUntil: 'networkidle' });
const out = await p.evaluate(({ rootSel, which }) => {
  const root = document.querySelector(rootSel);
  if (!root) return 'no root';
  const vis = (el) => { const r = el.getBoundingClientRect(); const cs = getComputedStyle(el); return r.height > 2 && r.width > 2 && cs.visibility !== 'hidden' && !el.closest('.visually-hidden'); };
  const own = (el) => Array.from(el.childNodes).some((n) => n.nodeType === 3 && n.textContent.trim());
  const items = Array.from(root.querySelectorAll('*')).filter((el) => vis(el) && (own(el) || /^(IMG|BUTTON|INPUT|svg)$/i.test(el.tagName)));
  let pick = items[0];
  for (const el of items) {
    const r = el.getBoundingClientRect(), q = pick.getBoundingClientRect();
    if (which === 'last' ? r.bottom > q.bottom : r.top < q.top) pick = el;
  }
  const lines = [];
  for (let n = pick; n; n = n.parentElement) {
    const cs = getComputedStyle(n), r = n.getBoundingClientRect();
    const cls = (typeof n.className === 'string' ? n.className : '').split(/\s+/).slice(0, 3).join('.');
    lines.push(`${n.tagName.toLowerCase()}.${cls} | pad ${cs.paddingTop}/${cs.paddingBottom} | mar ${cs.marginTop}/${cs.marginBottom} | top ${Math.round(r.top + scrollY)} bottom ${Math.round(r.bottom + scrollY)}`);
    if (n === root) break;
  }
  return lines.join('\n');
}, { rootSel, which });
console.log(out);
await b.close();

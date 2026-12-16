// Measure type roles and vertical rhythm on the theme preview. Dev-only: not part of the theme
// (scripts/ is in .shopifyignore).
//
// Setup (once):   npm --prefix scripts install && npx --prefix scripts playwright install chromium
// Run:            node scripts/measure-layout.mjs <preview-url> [product-path] [extra paths...]
//   e.g.          node scripts/measure-layout.mjs http://127.0.0.1:9292 /products/some-record
//
// For each page at 1440px and 390px it records:
// - type: every visible text element's computed font-family, size, weight, transform,
//   letter-spacing, line-height and colour, grouped into style signatures and sorted into roles
//   (display heading, section title, small heading, mono label, body, meta, button); headings
//   in a stray family, uppercase sans text and odd pixel sizes are flagged
// - gaps: for each pair of consecutive sections (header, main, footer groups), the distance from
//   the last visible content of one to the first visible content of the next, split into the
//   padding and margin on each side (summed along the element chain from the section root to
//   that content) and the remainder; whether the background changes at the boundary; and the
//   row gap of product grids. Odd values, top/bottom padding that differ by more than 8px and
//   gaps outside the targets are flagged.
// Output: scripts/output/report.md (tables) and scripts/output/raw.json.

import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const [base, productPath, ...extra] = process.argv.slice(2);
if (!base) {
  console.error('Usage: node scripts/measure-layout.mjs <preview-url> [product-path] [extra paths...]');
  process.exit(1);
}
const pages = ['/', '/collections/all', '/collections/in-the-shop'];
if (productPath) pages.push(productPath);
pages.push(...extra);
const widths = [1440, 390];

// Runs in the page
function measure() {
  const px = (v) => Math.round(parseFloat(v) * 10) / 10 || 0;
  const visible = (el) => {
    const r = el.getBoundingClientRect();
    if (r.width < 1 || r.height < 1) return false;
    const cs = getComputedStyle(el);
    return cs.visibility !== 'hidden' && cs.display !== 'none' && parseFloat(cs.opacity) > 0;
  };
  const ownText = (el) =>
    Array.from(el.childNodes)
      .filter((n) => n.nodeType === 3)
      .map((n) => n.textContent.trim())
      .join(' ')
      .trim();
  const selectorOf = (el) => {
    const cls = (el.className && typeof el.className === 'string' ? el.className : '')
      .split(/\s+/)
      .filter((c) => c && !/^(scroll-trigger|animate--|color-|gradient)/.test(c))
      .slice(0, 2)
      .join('.');
    return el.tagName.toLowerCase() + (cls ? '.' + cls : '');
  };
  const sectionOf = (el) => {
    const s = el.closest('.shopify-section, header, footer');
    return s ? s.id || selectorOf(s) : '';
  };

  // ---- Type
  const type = [];
  for (const el of document.querySelectorAll('body *')) {
    if (/^(SCRIPT|STYLE|NOSCRIPT|SVG|PATH|TEMPLATE)$/i.test(el.tagName)) continue;
    const text = ownText(el);
    if (!text || !visible(el)) continue;
    if (el.closest('[class*="audioly"], #shopify-pc__banner, .shopify-preview-bar')) continue;
    const cs = getComputedStyle(el);
    type.push({
      section: sectionOf(el),
      tag: el.tagName.toLowerCase(),
      sel: selectorOf(el),
      text: text.slice(0, 40),
      family: cs.fontFamily.split(',')[0].replace(/["']/g, '').trim(),
      size: px(cs.fontSize),
      weight: cs.fontWeight,
      transform: cs.textTransform,
      tracking: cs.letterSpacing === 'normal' ? 0 : px(cs.letterSpacing),
      lineHeight: cs.lineHeight === 'normal' ? 'normal' : px(cs.lineHeight),
      color: cs.color,
      isButton: !!el.closest('button, .button, [class*="button"], [role="button"]'),
      isHeading: /^H[1-6]$/.test(el.tagName) || !!el.closest('h1,h2,h3,h4,h5,h6'),
    });
  }

  // ---- Sections and gaps
  const roots = Array.from(
    document.querySelectorAll('.shopify-section, #shopify-section-header, footer.footer, .shopify-section-group-footer-group')
  ).filter((s, i, all) => visible(s) && !all.some((o) => o !== s && o.contains(s)));
  roots.sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top);

  // Visible content: text, media and form controls (not backgrounds), skipping visually hidden text
  const leafs = (root) =>
    Array.from(root.querySelectorAll('*')).filter((el) => {
      if (!visible(el)) return false;
      if (el.closest('.visually-hidden, [class*="audioly"]')) return false;
      const r = el.getBoundingClientRect();
      if (r.width <= 2 && r.height <= 2) return false;
      if (/^(IMG|svg|INPUT|BUTTON|SELECT|TEXTAREA|VIDEO|IFRAME)$/i.test(el.tagName)) return true;
      return !!ownText(el);
    });
  // padding / margin from the root down to the element, on one side
  const chain = (root, el, side) => {
    let pad = 0;
    let mar = 0;
    for (let n = el; n && n !== root.parentElement; n = n.parentElement) {
      const cs = getComputedStyle(n);
      if (n !== el) pad += parseFloat(cs[`padding${side}`]) || 0;
      mar += parseFloat(cs[`margin${side}`]) || 0;
      if (n === root) break;
    }
    return { pad: Math.round(pad), mar: Math.round(mar) };
  };
  const bgOf = (el) => {
    for (let n = el; n; n = n.parentElement) {
      const cs = getComputedStyle(n);
      if (cs.backgroundImage !== 'none') return 'texture';
      if (cs.backgroundColor !== 'rgba(0, 0, 0, 0)') return cs.backgroundColor;
    }
    return 'page';
  };

  const sections = roots.map((root) => {
    const r = root.getBoundingClientRect();
    const items = leafs(root);
    let top = null;
    let bottom = null;
    for (const el of items) {
      const b = el.getBoundingClientRect();
      if (!top || b.top < top.getBoundingClientRect().top) top = el;
      if (!bottom || b.bottom > bottom.getBoundingClientRect().bottom) bottom = el;
    }
    // the band's own inner padding: the first descendant with a background (or the root)
    let band = root;
    for (const el of root.querySelectorAll('*')) {
      const cs = getComputedStyle(el);
      if (cs.backgroundImage !== 'none' || cs.backgroundColor !== 'rgba(0, 0, 0, 0)') {
        band = el;
        break;
      }
      if (el.getBoundingClientRect().height < r.height - 2) break;
    }
    const br = band.getBoundingClientRect();
    return {
      id: (root.id || selectorOf(root)).replace(/^shopify-section-(template|sections)--\d+__/, ''),
      boxTop: Math.round(r.top + scrollY),
      boxBottom: Math.round(r.bottom + scrollY),
      bandTop: Math.round(br.top + scrollY),
      bandBottom: Math.round(br.bottom + scrollY),
      contentTop: top ? Math.round(top.getBoundingClientRect().top + scrollY) : null,
      contentBottom: bottom ? Math.round(bottom.getBoundingClientRect().bottom + scrollY) : null,
      top: top ? { sel: selectorOf(top), ...chain(root, top, 'Top') } : null,
      bottom: bottom ? { sel: selectorOf(bottom), ...chain(root, bottom, 'Bottom') } : null,
      bg: bgOf(band),
    };
  });

  const gaps = [];
  for (let i = 0; i + 1 < sections.length; i++) {
    const a = sections[i];
    const b = sections[i + 1];
    if (a.contentBottom == null || b.contentTop == null) continue;
    gaps.push({
      from: a.id,
      to: b.id,
      contentGap: b.contentTop - a.contentBottom,
      boxGap: b.boxTop - a.boxBottom,
      aPadBottom: a.bottom.pad,
      aMarBottom: a.bottom.mar,
      bPadTop: b.top.pad,
      bMarTop: b.top.mar,
      bgChange: a.bg !== b.bg,
      aBg: a.bg,
      bBg: b.bg,
    });
  }

  // ---- Product grid row gaps
  const grids = Array.from(document.querySelectorAll('ul.product-grid, ul.grid')).filter(visible);
  const rows = grids.map((g) => {
    const items = Array.from(g.children).filter(visible);
    const tops = [...new Set(items.map((li) => Math.round(li.getBoundingClientRect().top)))].sort((x, y) => x - y);
    if (tops.length < 2) return null;
    const firstRow = items.filter((li) => Math.round(li.getBoundingClientRect().top) === tops[0]);
    const rowBottom = Math.max(...firstRow.map((li) => li.getBoundingClientRect().bottom));
    return { grid: sectionOf(g) + ' ' + selectorOf(g), rowGap: Math.round(tops[1] - rowBottom), rowPitch: tops[1] - tops[0] };
  }).filter(Boolean);

  return { type, sections, gaps, rows };
}

function role(t) {
  const mono = /mono/i.test(t.family);
  if (t.isButton) return 'button';
  if (t.isHeading && t.size >= 36) return 'display heading';
  if (t.isHeading && t.size >= 22) return 'section title';
  if (t.isHeading) return 'small heading';
  if (mono && (t.transform === 'uppercase' || t.size <= 13)) return 'mono label';
  if (t.size >= 36) return 'display heading';
  if (t.size >= 22) return 'section title';
  if (t.size >= 15) return 'body';
  return 'meta';
}

function flagsFor(t, displayFamily) {
  const f = [];
  if (t.isHeading && !new RegExp(displayFamily, 'i').test(t.family)) f.push('heading not in display family');
  if (t.transform === 'uppercase' && !/mono/i.test(t.family)) f.push('uppercase sans');
  if (t.size % 1 !== 0 || t.size % 2 !== 0) f.push('odd size');
  return f;
}

const browser = await chromium.launch();
const raw = {};
for (const width of widths) {
  const ctx = await browser.newContext({ viewport: { width, height: 900 } });
  const page = await ctx.newPage();
  for (const p of pages) {
    const url = new URL(p, base).toString();
    await page.goto(url, { waitUntil: 'networkidle', timeout: 60000 });
    // trigger lazy loading and reveal-on-scroll, then back to the top
    await page.evaluate(async () => {
      for (let y = 0; y < document.body.scrollHeight; y += 600) {
        window.scrollTo(0, y);
        await new Promise((r) => setTimeout(r, 60));
      }
      window.scrollTo(0, 0);
    });
    await page.waitForTimeout(800);
    raw[`${p} @${width}`] = await page.evaluate(measure);
    console.log('measured', p, width);
  }
  await ctx.close();
}
await browser.close();

// ---- Report
const displayFamily = 'Bricolage';
let md = `# Layout measurements\n\nPreview: ${base}\n\n`;
for (const [key, data] of Object.entries(raw)) {
  md += `## ${key}\n\n### Type roles\n\n| Role | Family | Size | Weight | Case | Tracking | Line height | Colour | Count | Example | Flags |\n|---|---|---|---|---|---|---|---|---|---|---|\n`;
  const groups = new Map();
  for (const t of data.type) {
    const sig = [role(t), t.family, t.size, t.weight, t.transform, t.tracking, t.lineHeight, t.color].join('|');
    if (!groups.has(sig)) groups.set(sig, { t, n: 0, ex: [] });
    const g = groups.get(sig);
    g.n++;
    if (g.ex.length < 2) g.ex.push(`${t.sel} "${t.text}" (${t.section})`);
  }
  const sorted = [...groups.values()].sort((a, b) => role(a.t).localeCompare(role(b.t)) || b.t.size - a.t.size);
  for (const { t, n, ex } of sorted) {
    md += `| ${role(t)} | ${t.family} | ${t.size} | ${t.weight} | ${t.transform} | ${t.tracking} | ${t.lineHeight} | ${t.color} | ${n} | ${ex.join('<br>')} | ${flagsFor(t, displayFamily).join(', ')} |\n`;
  }
  md += `\n### Vertical gaps between sections\n\n| From | To | Content gap | Box gap | From: pad-bottom / margin | To: pad-top / margin | Background change | Flags |\n|---|---|---|---|---|---|---|---|\n`;
  for (const g of data.gaps) {
    const flags = [];
    if (g.contentGap % 2) flags.push('odd');
    if (!g.bgChange && (g.contentGap > 120 || g.contentGap < 24)) flags.push('gap outside 24-120');
    if (g.bgChange && Math.abs(g.aPadBottom - g.bPadTop) > 8) flags.push('pads differ');
    if (g.aMarBottom && g.bPadTop) flags.push('stacked margin + padding');
    md += `| ${g.from} | ${g.to} | ${g.contentGap} | ${g.boxGap} | ${g.aPadBottom} / ${g.aMarBottom} | ${g.bPadTop} / ${g.bMarTop} | ${g.bgChange ? g.aBg + ' → ' + g.bBg : 'no'} | ${flags.join(', ')} |\n`;
  }
  md += `\n### Section inner space (section edge to first / last visible content)\n\n| Section | Background | Space above content | Space below content | Padding chain top / bottom | Flags |\n|---|---|---|---|---|---|\n`;
  for (const s of data.sections) {
    if (!s.top) continue;
    const above = s.contentTop - s.boxTop;
    const below = s.boxBottom - s.contentBottom;
    const flags = [];
    if (Math.abs(above - below) > 8) flags.push('above ≠ below');
    if (above % 2 || below % 2) flags.push('odd');
    md += `| ${s.id} | ${s.bg} | ${above} | ${below} | ${s.top.pad}+${s.top.mar}m / ${s.bottom.pad}+${s.bottom.mar}m | ${flags.join(', ')} |\n`;
  }
  if (data.rows.length) {
    md += `\n### Grid rows\n\n| Grid | Gap between rows | Row pitch |\n|---|---|---|\n`;
    for (const r of data.rows) md += `| ${r.grid} | ${r.rowGap} | ${r.rowPitch} |\n`;
  }
  md += '\n';
}
const out = path.join(here, 'output');
fs.mkdirSync(out, { recursive: true });
fs.writeFileSync(path.join(out, 'raw.json'), JSON.stringify(raw, null, 2));
fs.writeFileSync(path.join(out, 'report.md'), md);
console.log('Wrote', path.join(out, 'report.md'));

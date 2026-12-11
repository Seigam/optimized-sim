// A small stand-in for the design canvas runtime: expands sc-for / sc-if / {{holes}},
// writes every screen as static HTML, measures its height and takes a full-length screenshot.
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright-core');

// Usage: node render.cjs <output-dir> <file.dc.html> [...]
const outDir = path.resolve(process.argv[2]);
const files = process.argv.slice(3);
fs.mkdirSync(outDir, { recursive: true });

function build(src) {
  const xdc = src.match(/<x-dc>([\s\S]*)<\/x-dc>/)[1];
  const helmet = (xdc.match(/<helmet>([\s\S]*?)<\/helmet>/) || ['', ''])[1];
  const body = xdc.replace(/<helmet>[\s\S]*?<\/helmet>/, '');
  const script = src.match(/<script type="text\/x-dc"[^>]*>([\s\S]*?)<\/script>/)[1];
  const props = JSON.parse(src.match(/data-props='([^']*)'/)[1]);
  const runtime = `
class DCLogic {}
${script}
window.__missing = [];
window.__noHint = 0;
const vals = new Component().renderVals();
function lookup(p, scope) {
  const parts = p.trim().split('.');
  if (!(parts[0] in scope)) { window.__missing.push(p.trim()); return undefined; }
  let cur = scope[parts[0]];
  for (let i = 1; i < parts.length; i++) {
    if (cur == null || !(parts[i] in Object(cur))) { window.__missing.push(p.trim()); return undefined; }
    cur = cur[parts[i]];
  }
  return cur;
}
function sub(str, scope) { return str.replace(/\\{\\{([^}]*)\\}\\}/g, (m, p) => { const v = lookup(p, scope); return v == null ? '' : String(v); }); }
function strip(s) { return s.replace(/^\\s*\\{\\{|\\}\\}\\s*$/g, ''); }
function expand(node, scope) {
  if (node.nodeType === 3) { if (node.textContent.includes('{{')) node.textContent = sub(node.textContent, scope); return [node]; }
  if (node.nodeType !== 1) return [node];
  const tag = node.tagName.toLowerCase();
  if (tag === 'sc-for') {
    if (!node.hasAttribute('hint-placeholder-count')) window.__noHint++;
    const list = lookup(strip(node.getAttribute('list')), scope) || [];
    const as = node.getAttribute('as');
    const out = [];
    for (const item of list) {
      const s2 = Object.assign({}, scope); s2[as] = item;
      for (const ch of Array.from(node.childNodes)) out.push(...expand(ch.cloneNode(true), s2));
    }
    return out;
  }
  if (tag === 'sc-if') {
    const v = lookup(strip(node.getAttribute('value')), scope);
    if (!v) return [];
    const out = [];
    for (const ch of Array.from(node.childNodes)) out.push(...expand(ch.cloneNode(true), scope));
    return out;
  }
  for (const a of Array.from(node.attributes)) if (a.value.includes('{{')) node.setAttribute(a.name, sub(a.value, scope));
  for (const k of Array.from(node.childNodes)) {
    const res = expand(k, scope);
    if (res.length === 1 && res[0] === k) continue;
    for (const r of res) node.insertBefore(r, k);
    node.removeChild(k);
  }
  return [node];
}
const frag = document.importNode(document.getElementById('tpl').content, true);
const mount = document.getElementById('mount');
for (const ch of Array.from(frag.childNodes)) for (const r of expand(ch, vals)) mount.appendChild(r);
`;
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8">${helmet}</head><body><template id="tpl">${body}</template><div id="mount"></div><script>${runtime}<\/script></body></html>`;
  return { html, props };
}

(async () => {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  for (const f of files) {
    const src = fs.readFileSync(f, 'utf8');
    const { html, props } = build(src);
    const name = path.basename(f, '.dc.html');
    const hp = path.join(outDir, name + '.html');
    fs.writeFileSync(hp, html);
    const page = await browser.newPage({ viewport: { width: props.$preview.width, height: props.$preview.height } });
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    await page.goto('file:///' + hp.replace(/\\/g, '/'));
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(400);
    const info = await page.evaluate(() => {
      const root = document.querySelector('#mount > div');
      const rt = root.getBoundingClientRect().top;
      const cols = [];
      const deep = (el) => { let m = 0; for (const d of el.querySelectorAll('*')) { const r = d.getBoundingClientRect(); if (r.height > 0) m = Math.max(m, r.bottom); } return m; };
      for (const c of root.children) {
        const cs = getComputedStyle(c);
        const need = deep(c) + parseFloat(cs.paddingBottom) - rt;
        cols.push({ tag: c.tagName.toLowerCase(), label: c.getAttribute('aria-label') || c.getAttribute('style').slice(0, 40), need: Math.round(need) });
      }
      // horizontal overflow check: any element wider than its scroll container
      const over = [];
      for (const d of root.querySelectorAll('*')) {
        if (d.scrollWidth > d.clientWidth + 1 && getComputedStyle(d).overflowX === 'visible' && d.clientWidth > 0 && !(d instanceof SVGElement)) {
          const t = (d.textContent || '').trim().slice(0, 50);
          over.push(d.tagName + ' sw=' + d.scrollWidth + ' cw=' + d.clientWidth + ' "' + t + '"');
        }
      }
      // ellipsis truncation check
      const trunc = [];
      for (const d of root.querySelectorAll('*')) {
        const cs = getComputedStyle(d);
        if (cs.textOverflow === 'ellipsis' && d.scrollWidth > d.clientWidth + 1) trunc.push((d.textContent || '').trim().slice(0, 50));
      }
      return { rootH: Math.round(root.getBoundingClientRect().height), minH: getComputedStyle(root).minHeight, cols, missing: window.__missing, noHint: window.__noHint, over: over.slice(0, 15), trunc };
    });
    await page.screenshot({ path: path.join(outDir, name + '.png'), fullPage: true });
    console.log(name, JSON.stringify(info, null, 1), errors.length ? 'ERRORS: ' + errors.join(' | ') : '');
    await page.close();
  }
  await browser.close();
})();

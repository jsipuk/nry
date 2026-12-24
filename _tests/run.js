/* Not Rich Yet: checks to run before every deploy.
   Needs Node and Playwright (npm i -g playwright). From the repo root:
     node _tests/run.js
   GitHub Pages ignores folders that start with an underscore, so this is never published. */
const fs = require('fs'), path = require('path'), http = require('http'), vm = require('vm');
const { chromium } = require('playwright');
const ROOT = path.join(__dirname, '..');
const CALC = ['index.html', 'tax-trap-calculator.html', 'childcare-cliff-calculator.html', 'child-benefit-calculator.html', 'henry-calculator.html'];
const PAGES = [...CALC, 'whats-changing.html', 'privacy.html', '404.html'];
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');

let passed = 0; const failed = [];
const ok = (cond, name, detail = '') => { if (cond) passed++; else failed.push(name + (detail ? `\n      ${detail}` : '')); };
const eq = (got, want, name) => ok(got === want, name, `got ${got}, expected ${want}`);
const near = (got, want, tol, name) => ok(Math.abs(got - want) <= tol, name, `got ${got}, expected ${want}`);

// ── 1. The engine ───────────────────────────────────────────────────────────
const engineOf = f => (read(f).match(/\/\/ ═══ ENGINE START[\s\S]*?ENGINE END[^\n]*/) || [''])[0];
const ENGINE = engineOf(CALC[0]);
ok(ENGINE.length > 2000, 'engine block found');
CALC.forEach(f => ok(engineOf(f) === ENGINE, `engine in ${f} matches index.html`));
const NAMES = ['T', 'calcPA', 'calcIT', 'taxOn', 'incomeTax', 'marginalIT', 'taperCost', 'calcNI', 'marginalNI', 'takeHome', 'cbEntitlement', 'hicbcPct', 'hicbcCharge', 'annualAllowance'];
const E = vm.runInNewContext(`${ENGINE}\n;({${NAMES.join(',')}})`);

// Income tax and NI, worked out by hand from the gov.uk bands
[[12570, 0], [50270, 7540], [60000, 11432], [100000, 27432], [110000, 33432], [125140, 42516], [150000, 53703]].forEach(([i, t]) => eq(E.calcIT(i), t, `income tax on £${i}`));
[[12570, 0], [50270, 3016], [100000, 4011], [125140, 4513]].forEach(([i, t]) => near(E.calcNI(i), t, 1, `NI on £${i}`));
// Scotland at £50,000: 3,967 at 19%, 12,989 at 20%, 14,136 at 21%, the rest at 42%
near(E.incomeTax(50000, true), 3967 * .19 + 12989 * .20 + 14136 * .21 + (37430 - 31092) * .42, 1, 'Scottish tax on £50,000');
for (let i = 0; i <= 200000; i += 500) {
  near(E.calcIT(i), E.taxOn(i - E.calcPA(i), false), 1, `calcIT agrees with the band method at £${i}`);
  for (const s of [false, true]) {
    if ([12570, 100000, 125140].some(e => Math.abs(i - e) < 3)) continue;
    const f = x => E.taxOn(x - Math.max(0, x > 100000 ? 12570 - (x - 100000) / 2 : 12570), s);
    near(E.marginalIT(i, s), f(i + 1) - f(i), 0.011, `marginal rate at £${i}${s ? ' (Scotland)' : ''}`);
  }
}
near(E.marginalIT(110000, false), 0.6, 1e-9, '60% trap rate');
near(E.marginalIT(110000, true), 0.675, 1e-9, '67.5% trap rate in Scotland');
eq(E.taperCost(110000, false), 2000, 'cost of the trap at £110,000');

// Child benefit: figures read from HMRC's own calculator for 2026/27 on 24 December 2026
near(E.cbEntitlement(1), 1433.65, .01, 'benefit, 1 child'); near(E.cbEntitlement(2), 2382.35, .01, 'benefit, 2 children'); near(E.cbEntitlement(3), 3331.05, .01, 'benefit, 3 children');
[[60199, 0, 0, 0], [60200, 14, 23, 33], [72000, 860, 1429, 1998], [72150, 860, 1429, 1998], [85000, 1433, 2382, 3331]].forEach(([i, ...c]) => c.forEach((v, k) => eq(E.hicbcCharge(i, k + 1), v, `HMRC charge at £${i}, ${k + 1} children`)));

// Pension allowance taper
[[200000, 400000, 60000], [250000, 260000, 60000], [250000, 300000, 40000], [250000, 360000, 10000], [250000, 500000, 10000]].forEach(([t, a, v]) => eq(E.annualAllowance(t, a), v, `allowance at threshold £${t}, adjusted £${a}`));

// ── 2. The files ────────────────────────────────────────────────────────────
const local = new Set();
PAGES.forEach(f => {
  const h = read(f), body = h.replace(/<style[\s\S]*?<\/style>/g, '');
  ok(!/[—–]/.test(body.replace(/<!--[\s\S]*?-->/g, '')), `${f}: no em or en dashes`);
  ok(/<html lang="en-GB">/.test(h), `${f}: language set`);
  ok((h.match(/<h1[ >]/g) || []).length === 1, `${f}: one h1`);
  // Ko-fi is a plain link in a new tab: no widget, script or image, and no referrer
  const kofi = (h.match(/<[^>]*ko-fi\.com[^>]*>/g) || []).filter(x => !/^<a href="https:\/\/help\.ko-fi\.com\/[^"]*">$/.test(x)), TIP = '<a href="https://ko-fi.com/R3B72CGZL7" target="_blank" rel="noopener noreferrer">';
  if (f !== '404.html') ok(kofi.length === (/calculator/.test(f) ? 2 : 1) && kofi.every(x => x === TIP), `${f}: Ko-fi links are plain links`, kofi.join(' '));
  ok(!/REPLACE_WITH|PARTNER_URL|capture-form/.test(h), `${f}: no unfinished placeholders`);
  ok(!/href="\/?index\.html/.test(h), `${f}: links to the homepage as /, so it is counted once`);
  ok(!/fonts\.googleapis|sessionStorage|document\.cookie/.test(h), `${f}: no Google Fonts, session storage or cookies`);
  // The visit opt-out is the only thing the site may store, and only the privacy page may set it
  const store = (h.match(/localStorage\.\w+\([^)]*\)/g) || []).map(x => x.replace(/"/g, "'"));
  const allowed = ["localStorage.getItem('nry-count')", ...(f === 'privacy.html' ? ['localStorage.getItem(KEY)', 'localStorage.removeItem(KEY)', "localStorage.setItem(KEY, 'off')"] : [])];
  ok(store.every(x => allowed.includes(x)) && (h.match(/localStorage/g) || []).length === store.length, `${f}: stores nothing but the visit opt-out`, store.join(' '));
  const ids = [...h.matchAll(/ id="([^"$]+)"/g)].map(m => m[1]);
  ok(new Set(ids).size === ids.length, `${f}: ids are unique`, ids.filter((x, i) => ids.indexOf(x) !== i).join(', '));
  [...h.replace(/<!--[\s\S]*?-->/g, '').matchAll(/(?:href|src)="([^"$]+)"/g)].map(m => m[1]).filter(u => !/^(https?:|#|mailto:|data:)/.test(u)).forEach(u => {
    const p = u.replace(/^\//, '').split(/[#?]/)[0] || 'index.html'; local.add(p);
    ok(fs.existsSync(path.join(ROOT, p)), `${f}: ${u} exists`);
  });
  if (f !== '404.html') { ok(/<link rel="canonical"/.test(h), `${f}: canonical link`); const d = (h.match(/name="description" content="([^"]*)"/) || [])[1] || ''; ok(d.length > 50 && d.length <= 200, `${f}: description length`, String(d.length)); }
  [...h.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].forEach(m => { try { JSON.parse(m[1]); passed++; } catch (e) { failed.push(`${f}: structured data is valid JSON`); } });
});
CALC.forEach(f => ok(/not financial advice/i.test(read(f)) && /2026\/27/.test(read(f)) && /gov\.uk on \d/.test(read(f)), `${f}: disclaimer, tax year and check date`));
PAGES.filter(f => f !== '404.html').forEach(f => ok(read('sitemap.xml').includes(f === 'index.html' ? 'co.uk/<' : f), `${f} is in the sitemap`));

// ── 3. The pages, in a browser ──────────────────────────────────────────────
const types = { '.html': 'text/html', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.png': 'image/png' };
const server = http.createServer((q, r) => {
  const p = path.join(ROOT, decodeURIComponent(q.url.split('?')[0]).replace(/\/$/, '/index.html'));
  fs.readFile(p, (e, b) => { r.writeHead(e ? 404 : 200, { 'Content-Type': types[path.extname(p)] || 'text/plain' }); r.end(e ? 'not found' : b); });
});
(async () => {
  await new Promise(r => server.listen(0, r));
  const base = `http://localhost:${server.address().port}/`, browser = await chromium.launch();
  const errors = [];
  const open = async (url, { w = 1280, date = '2026-12-24T12:00:00Z' } = {}) => {
    const ctx = await browser.newContext({ viewport: { width: w, height: 800 }, timezoneId: 'Europe/London' }), p = await ctx.newPage(); p.setDefaultTimeout(5000);
    await p.clock.setFixedTime(new Date(date));
    p.on('pageerror', e => errors.push(`${url}: ${e.message}`)); p.on('console', m => { if (m.type() === 'error') errors.push(`${url}: ${m.text()}`); });
    await p.goto(base + url); return p;
  };
  const text = (p, s) => p.locator(s).first().innerText();
  // Runs jobs side by side, a few at a time
  const pool = async (jobs, size = Math.min(8, require('os').cpus().length * 2)) => { const q = jobs.slice(); await Promise.all(Array.from({ length: size }, async () => { while (q.length) await q.shift()(); })); };
  const has = (t, re, name) => ok(re.test(t), name, `got "${t.replace(/\s+/g, ' ').slice(0, 220)}"`);

  await pool(PAGES.flatMap(f => [1280, 768, 390, 320].map(w => async () => {
    const p = await open(f, { w });
    ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${f} fits a ${w}px screen`);
    const bad = await p.evaluate(() => { const t = document.body.innerText; return (t.match(/.{0,30}(NaN|undefined|null|Infinity|\[object).{0,30}/) || [])[0]; });
    ok(!bad, `${f}: no broken values`, bad);
    if (w === 390) { const un = await p.evaluate(() => [...document.querySelectorAll('input,select')].filter(e => e.type !== 'hidden' && !e.labels.length && !e.getAttribute('aria-label')).map(e => e.id)); ok(!un.length, `${f}: every field has a label`, un.join(', ')); }
    await p.context().close();
  })));

  // Tax trap
  let p = await open('tax-trap-calculator.html#salary=115000');
  has(await text(p, 'main'), /£3,000/, 'trap: £115,000 costs £3,000 extra'); has(await text(p, '#escape'), /£15,000[\s\S]*£5,700[\s\S]*£6,000/, 'trap: £15,000 for £5,700 or £6,000');
  await p.fill('#salary', '110k'); has(await text(p, 'main'), /£2,000/, 'trap: reads 110k');
  await p.selectOption('#region', 'scot'); has(await text(p, 'main'), /69\.5%|67\.5%/, 'trap: Scottish rate');
  await p.fill('#salary', ''); has(await text(p, '#hero'), /./, 'trap: copes with an empty box');
  await p.fill('#salary', '-5'); await p.fill('#salary', 'abc'); await p.fill('#salary', '99999999'); has(await text(p, '#hero'), /£/, 'trap: copes with odd input');
  // Childcare
  p = await open('childcare-cliff-calculator.html#salary=105000&kidsU3=1&kids34=0&kids5=0&hourly=8&bill=850');
  has(await text(p, '#hero'), /£11,120/, 'childcare: £11,120 at stake'); has(await text(p, '#metrics'), /£128,100/, 'childcare: break-even £128,100');
  await p.fill('#salary', '100000'); ok(!/over the line/i.test(await text(p, '#hero-label')), 'childcare: exactly £100,000 is within the limit');
  await p.fill('#salary', '90000'); await p.fill('#partner', '100001'); has(await text(p, '#hero'), /partner/i, 'childcare: partner over the line is caught');
  await p.selectOption('#nation', 'scot'); has(await text(p, '#hero'), /£2,000/, 'childcare: Scotland counts Tax-Free Childcare only');
  // Child benefit
  p = await open('child-benefit-calculator.html#salary=72000&kids=2');
  has(await text(p, '#hero'), /£1,429/, 'child benefit: matches HMRC at £72,000'); has(await text(p, '#escape'), /£12,000/, 'child benefit: £12,000 clears it');
  await p.fill('#salary', '30000'); await p.fill('#partner', '85000'); has(await text(p, '#hero'), /£2,382[\s\S]*partner/i, 'child benefit: higher-earning partner pays');
  // Moving between tools keeps the numbers
  p = await open('tax-trap-calculator.html'); await p.fill('#salary', '123456'); await p.selectOption('#region', 'scot');
  await p.click('.nav-links a[href^="henry"]'); await p.waitForLoadState(); eq(await p.inputValue('#salary'), '123,456', 'numbers carry over to HENRY'); eq(await p.inputValue('#region'), 'scot', 'region carries over');
  await p.click('.nav-links a[href^="childcare"]'); await p.waitForLoadState(); eq(await p.inputValue('#salary'), '123,456', 'and back to childcare'); eq(await p.inputValue('#nation'), 'scot', 'nation carries over');

  // HENRY: the mixed-income tax engine against hand-worked cases
  p = await open('henry-calculator.html');
  const tax = o => p.evaluate(o => fullTax({ salary: 0, bonus: 0, rental: 0, interest: 0, divs: 0, bik: 0, sac: 0, sipp: 0, gift: 0, scot: false, ...o }), o);
  near(await tax({ salary: 110000 }), 33432, 1, 'HENRY: pay only matches the shared engine');
  for (const s of [20000, 45000, 75000, 99000, 101000, 125139, 126000, 250000]) for (const scot of [false, true]) near(await tax({ salary: s, scot }), E.incomeTax(s, scot), 1.01, `HENRY: £${s}${scot ? ' Scotland' : ''} matches the shared engine`);
  near(await tax({ salary: 60000, divs: 10000 }), 11432 + 9500 * .3575, .01, 'HENRY: dividends at 35.75%');
  near(await tax({ salary: 30000, interest: 2000 }), 17430 * .2 + 1000 * .2, .01, 'HENRY: £1,000 of savings interest is free at basic rate');
  near(await tax({ salary: 60000, interest: 2000 }), 11432 + 1500 * .4, .01, 'HENRY: £500 of savings interest is free at higher rate');
  near(await tax({ salary: 110000, sipp: 8000 }), 27432 + 10000 * .2, 1, 'HENRY: SIPP extends the bands and restores the allowance');
  near(await tax({ salary: 60000, sipp: 4000 }), 11432 - 5000 * .2, 1, 'HENRY: SIPP higher-rate relief');
  near(await tax({ divs: 20000 }), (20000 - 12570 - 500) * .1075, .01, 'HENRY: dividends only');
  const run = (hash, sel) => open('henry-calculator.html#' + hash).then(async q => { const t = await text(q, sel); await q.context().close(); return t; });
  has(await run('salary=100000', '#ov-alerts'), /right on the £100,000 line/, 'HENRY: exactly £100,000 is on the line'); has(await run('salary=100000', '#h_pa'), /£12,570/, 'HENRY: full allowance at £100,000');
  has(await run('salary=240000&emp=40000&tab=taper', '#tap-results'), /cut to £50,000/, 'HENRY: taper at £280,000 adjusted');
  has(await run('salary=205000&sipp=8000&emp=70000&tab=taper', '#tap-results'), /full £60,000/, 'HENRY: SIPP lowers threshold income below £200,000');
  has(await run('salary=205000&sac=10000&emp=70000&tab=taper', '#tap-results'), /cut to £52,500/, 'HENRY: salary sacrifice is added back');
  has(await run('salary=150000&emp=20000&tab=carry', '#cf-results'), /£60,000 from 2023\/24 expires/, 'HENRY: 2023/24 allowance flagged');
  has(await run('salary=120000&tab=sa', '#sa-results'), /Nothing here says you must/, 'HENRY: £100,000 alone does not trigger a return');
  has(await run('salary=70000&kids=2&tab=sa', '#sa-results'), /probably need/, 'HENRY: child benefit charge does');
  has(await run('salary=70000&kids=2&tab=hicbc', '#cb-out'), /£1,191/, 'HENRY: charge at £70,000 is half');
  has(await run('salary=105000&childcare=yes&tab=childcare', '#cc-out'), /£11,120/, 'HENRY: childcare agrees with the childcare page');
  const badTabs = [], tabJobs = [];
  for (const h of ['salary=0', 'salary=110000&kids=8&childcare=yes&partner=130000&loan=plan5pg&region=scot', 'salary=400000&bonus=200000&sac=60000&emp=30000&divs=50000&interest=9000&rental=40000&bik=12000&gift=5000&sipp=9000&kids=1', 'salary=30000&age=60&retage=55'])
    for (const t of ['overview', 'chart', 'hicbc', 'childcare', 'bonus', 'isa', 'carry', 'taper', 'toolkit', 'sa']) for (const w of [1280, 360]) tabJobs.push(async () => {
      const q = await open(`henry-calculator.html#${h}&tab=${t}`, { w }), r = await q.evaluate(() => ({ t: document.querySelector('main').innerText, o: document.documentElement.scrollWidth > innerWidth, a: document.querySelectorAll('.tab-pane.active').length }));
      if (/NaN|undefined|Infinity|\[object|£-|−£-/.test(r.t) || r.o || r.a !== 1) badTabs.push(`${h} ${t} ${w}`); await q.context().close();
    });
  await pool(tabJobs);
  ok(!badTabs.length, 'HENRY: every tab holds up with extreme inputs', badTabs.join(' | '));
  await p.focus('#tab-overview'); await p.keyboard.press('ArrowRight'); eq(await p.getAttribute('#tab-chart', 'aria-selected'), 'true', 'HENRY: arrow keys move between tabs');
  await p.check('#var_toggle'); await p.fill('#cm_10', '9000'); has(await text(p, '#h_ani'), /£119,000/, 'HENRY: commission adds to base pay');

  // Homepage check
  p = await open('index.html'); has(await text(p, '.check'), /£4,382[\s\S]*£3,800/, 'home: £110,000 with 2 children');
  await p.fill('#salary', '55000'); has(await text(p, '#verdict-title'), /No traps/, 'home: clear at £55,000');
  await p.fill('#salary', '70000'); has(await text(p, '#verdict-title'), /£1,191/, 'home: charge at £70,000');
  await p.locator('.hit').first().click(); await p.waitForLoadState(); has(await text(p, '#hero'), /£1,191/, 'home: link opens the tool with your numbers');

  // Visitor count. The real address is served from local files, and the counter is a stand-in
  // that records everything a script on the page could read about the address.
  const live = async (url, { init, from } = {}) => {
    const ctx = await browser.newContext(), q = await ctx.newPage(), hits = []; q.setDefaultTimeout(5000);
    if (init) await ctx.addInitScript(init);
    await ctx.route('**/*', route => {
      const u = new URL(route.request().url());
      if (u.host === 'static.cloudflareinsights.com') { hits.push(1); return route.fulfill({ contentType: 'text/javascript', body: `window.__seen = () => JSON.stringify([location.href, document.referrer, performance.getEntries().map(e => e.name), document.querySelector('script[data-cf-beacon]').dataset.cfBeacon]);` }); }
      if (u.host !== 'notrichyet.co.uk') return route.abort();
      const file = path.join(ROOT, u.pathname === '/' ? 'index.html' : u.pathname);
      return fs.existsSync(file) ? route.fulfill({ body: fs.readFileSync(file), contentType: types[path.extname(file)] || 'text/plain' }) : route.fulfill({ status: 404, body: '' });
    });
    q.on('pageerror', e => errors.push(`live ${url}: ${e.message}`));
    await q.goto('https://notrichyet.co.uk/' + url); return { q, hits };
  };
  const seen = q => q.waitForFunction(() => window.__seen).then(() => q.evaluate(() => window.__seen()));
  await pool(PAGES.map(f => async () => { const { q, hits } = await live(f); await seen(q).catch(() => {}); eq(hits.length, 1, `${f}: counted once`); await q.context().close(); }));
  for (const u of ['tax-trap-calculator.html#salary=123456', 'henry-calculator.html#tab=bonus&salary=123456', 'index.html#kids=2']) { const { q, hits } = await live(u); await q.waitForTimeout(150); eq(hits.length, 0, `not counted with numbers in the address: ${u}`); await q.context().close(); }
  { const { q, hits } = await live('henry-calculator.html#tab=carry'); await seen(q); eq(hits.length, 1, 'a tab link is still counted'); await q.context().close(); }
  for (const init of ["Object.defineProperty(navigator, 'globalPrivacyControl', { value: true })", "Object.defineProperty(navigator, 'doNotTrack', { value: '1' })"]) { const { q, hits } = await live('index.html', { init }); await q.waitForTimeout(150); eq(hits.length, 0, 'opt-out is respected'); await q.context().close(); }
  {
    const { q, hits } = await live('privacy.html'); await seen(q); eq(hits.length, 1, 'opt-out: counted by default');
    eq(await q.evaluate(() => localStorage.length), 0, 'opt-out: nothing stored until asked');
    await q.click('#count-btn'); has(await text(q, '#count-state'), /not counted/, 'opt-out: button confirms');
    for (const f of PAGES) { await q.goto('https://notrichyet.co.uk/' + f); await q.waitForTimeout(40); }
    eq(hits.length, 1, 'opt-out: no page counts after opting out'); eq(await q.evaluate(() => JSON.stringify({ ...localStorage })), '{"nry-count":"off"}', 'opt-out: only the choice is stored');
    await q.goto('https://notrichyet.co.uk/privacy.html'); has(await text(q, '#count-state'), /not counted/, 'opt-out: remembered');
    await q.click('#count-btn'); await q.goto('https://notrichyet.co.uk/index.html'); await seen(q); eq(hits.length, 2, 'opt-out: can be turned back on'); eq(await q.evaluate(() => localStorage.length), 0, 'opt-out: choice removed'); await q.context().close();
  }
  { const { q, hits } = await live('privacy.html', { init: "Object.defineProperty(window, 'localStorage', { get() { throw new Error('blocked'); } })" }); await seen(q); await q.click('#count-btn'); has(await text(q, '#count-state'), /would not save/, 'opt-out: says so when storage is blocked'); await q.context().close(); }
  {
    const { q, hits } = await live('index.html'), clean = async name => ok(!/123456|987654/.test(await seen(q)), name);
    await q.fill('#salary', '123456'); await clean('counter cannot see numbers typed on the homepage');
    await q.locator('.hit').first().click(); await q.waitForURL('**/tax-trap-calculator.html'); eq(await q.inputValue('#salary'), '123,456', 'numbers arrive without touching the address'); await clean('counter cannot see numbers carried to a tool');
    await q.reload(); eq(await q.inputValue('#salary'), '123,456', 'numbers survive a reload'); await clean('or after a reload');
    await q.click('.nav-links a[href^="henry"]'); await q.waitForURL('**/henry-calculator.html'); eq(await q.inputValue('#salary'), '123,456', 'and carry on to HENRY'); await clean('counter cannot see numbers carried to HENRY');
    await q.evaluate(() => { navigator.clipboard.writeText = () => Promise.reject(); }); await q.click('#share'); has(await q.inputValue('.share-link'), /salary=123456/, 'share falls back to a box to copy from'); await clean('and keeps the address clean');
    await q.evaluate(() => { location.hash = 'salary=987654'; }); await q.waitForFunction(() => !location.hash); eq(await q.inputValue('#salary'), '987,654', 'a link pasted into an open page works'); ok(!/987654/.test(await q.evaluate(() => location.href)), 'and is cleared from the address');
    eq(await q.evaluate(() => window.name), '', 'nothing is left behind in the tab name'); eq(hits.length, 4, 'every page in the journey was counted'); await q.context().close();
  }

  // The tip link sits after the results, contacts nobody until clicked, and leaves the page as it was
  await pool(PAGES.filter(f => /calculator/.test(f)).map(f => async () => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } }), q = await ctx.newPage(), out = []; q.setDefaultTimeout(5000);
    await ctx.route('https://ko-fi.com/**', route => { out.push(route.request().headers().referer || ''); return route.fulfill({ contentType: 'text/html', body: 'Ko-fi' }); });
    await q.goto(base + f); await q.fill('#salary', '123456');
    eq(out.length, 0, `${f}: nothing loads from Ko-fi by itself`);
    for (const width of [390, 1280]) { await q.setViewportSize({ width, height: 844 }); const b = await q.locator('#support').boundingBox(); ok(b.height < 190 && b.width > 300, `${f}: tip box is compact at ${width}px`, JSON.stringify(b)); }
    const [tab] = await Promise.all([ctx.waitForEvent('page'), q.click('#support a')]); await tab.waitForLoadState();
    eq(tab.url(), 'https://ko-fi.com/R3B72CGZL7', `${f}: tip link opens Ko-fi`); eq(out[0], '', `${f}: Ko-fi is not told where the visitor came from`);
    eq(await q.inputValue('#salary'), '123,456', `${f}: numbers are still there after clicking it`); await ctx.close();
  }));

  // Dates
  p = await open('tax-trap-calculator.html', { date: '2026-08-01T12:00:00Z' }); ok(await p.locator('#year-note').isHidden(), 'dates: no countdown in August');
  p = await open('tax-trap-calculator.html', { date: '2027-04-05T12:00:00+01:00' }); has(await text(p, '#year-note'), /Last day/, 'dates: last day');
  p = await open('tax-trap-calculator.html', { date: '2027-04-06T09:00:00+01:00' }); has(await text(p, '#year-note'), /ended on 5 April 2027/, 'dates: warns once the year is over');

  ok(!errors.length, 'no script errors on any page', [...new Set(errors)].slice(0, 8).join('\n      '));
  await browser.close(); server.close();
  console.log(`${passed} checks passed, ${failed.length} failed`); failed.forEach(f => console.log('  FAIL  ' + f));
  process.exit(failed.length ? 1 : 0);
})();

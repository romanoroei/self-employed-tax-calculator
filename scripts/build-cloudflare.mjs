import { readFile, writeFile, mkdir, cp, readdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { calendarFeed } from './calendar-feed.mjs';
import { renderYields, renderPolicySlide, renderPolicyProof } from './yields.mjs';
import { buildReviews } from './market-reviews.mjs';
import { buildSearchIndex } from './search-index.mjs';

const plain = (html) => html.replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
// Every <details class="fold faq-item"> on a page: the <h3> (or <h4> under a group heading) in its summary is the question, the rest is the answer.
function faqPage(html) {
  const items = [...html.matchAll(/<details class="fold faq-item"[^>]*><summary><h([34])>([\s\S]*?)<\/h\1>[\s\S]*?<\/summary>([\s\S]*?)<\/details>/g)]
    .map(([, , q, a]) => ({ '@type': 'Question', name: plain(q), acceptedAnswer: { '@type': 'Answer', text: plain(a) } }))
    .filter(q => q.name && q.acceptedAnswer.text);
  return items.length ? { '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: items } : null;
}
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const output = path.join(root, 'dist');
const calc = path.join(output, 'self-employed-tax-calculator');
const oldUrl = 'https://romanoroei.github.io/self-employed-tax-calculator/';
const siteUrl = 'https://romanoinvest.co.il/self-employed-tax-calculator/';
// Publish an explicit file list so source, tests and working files stay private.
// Earlier share images stay published so links shared before keep their preview; v5 is the current one.
const assets = ['brand-logo.png', 'whatsapp-share-v2.jpg', 'whatsapp-share-v3.jpg', 'whatsapp-share-v4.jpg', 'whatsapp-share-v5.jpg'];
// The booking link Roei sends existing clients (9.12.2026): romanoinvest.co.il/book-a-meeting, written from book.html with no questions
// (ref=client, counters client:*). The older /book?client=1 keeps working.
const CLIENT_PAGE = 'book-a-meeting';
const publicSiteEntries = ['index.html','about.html','pension-check.html','financial-planning.html','givatayim.html','management-fees.html','pension-fund-or-managers-insurance.html','old-pension-funds.html','cash-in-bank-account.html','first-100k.html','study-fund-withdraw.html','pension-monthly-amount.html','self-employed.html','savings-policy.html','investment-fund.html','severance.html','hachshara-policy.html','phoenix-apollo.html','self-trading-or-managed.html','senior-financial-planning.html','knowledge.html','market-data.html','compass.html','study-fund.html','financial-check.html','meet.html','check.html','booking.html','book.html','how-we-work.html','accessibility.html','disclosure.html','privacy.html','whatsapp-privacy.html','terms.html','favicon.svg','assets','css','js','magazine','questionnaire'];
const expectedRoot = ['404.html',CLIENT_PAGE+'.html','search-index.json','_redirects','_headers','robots.txt','self-employed-tax-calculator','sitemap.xml','market-reviews.html','market-reviews',...publicSiteEntries];
await mkdir(calc, { recursive: true });
// Refuse an output tree containing unexpected files rather than uploading them.
assert.deepEqual((await readdir(output)).filter(n=>!expectedRoot.includes(n)), [], 'Unexpected file in dist; review before publishing');
// "Self-employed and salaried": tax-year settings, engine and UI, each versioned by its content.
const combinedScripts = [['tax-settings.js','@@SETTINGS@@'],['combined-engine.js','@@ENGINE@@'],['combined-ui.js','@@UI@@']];
assert.deepEqual((await readdir(calc)).filter(n=>!['index.html','analytics.js',...combinedScripts.map(([file])=>file),...assets].includes(n)), [], 'Unexpected calculator output file');
const analytics = await readFile(path.join(root, 'analytics.js'), 'utf8');
let html = await readFile(path.join(root, 'index.html'), 'utf8');
assert(html.includes(oldUrl) || html.includes(siteUrl), 'Missing calculator canonical URL');
html = html.replaceAll(oldUrl, siteUrl).replaceAll(encodeURIComponent(oldUrl), encodeURIComponent(siteUrl));
const version = createHash('sha256').update(analytics).digest('hex').slice(0, 12);
html = html.replace(/src="analytics\.js(?:\?[^" ]*)?"/, `src="analytics.js?v=${version}"`);
assert(html.includes(`src="analytics.js?v=${version}"`), 'Missing analytics script');
assert(!html.includes(oldUrl) && !html.includes(encodeURIComponent(oldUrl)), 'Old calculator URL remains');
html = html.replaceAll('https://romanoroei.github.io/roei-romano-landing-page/', '/').replaceAll('רועי רומנו — לדף הנחיתה', 'רועי רומנו — לדף הבית');
for (const [file, marker] of combinedScripts) {
  const source = await readFile(path.join(root, file), 'utf8');
  assert(html.includes(`src="${file}?v=${marker}"`), 'Missing script ' + file);
  html = html.replace(`src="${file}?v=${marker}"`, `src="${file}?v=${createHash('sha256').update(source).digest('hex').slice(0, 12)}"`);
  await writeFile(path.join(calc, file), source);
}
assert(!html.includes('@@'), 'Unresolved script version');
await writeFile(path.join(calc, 'index.html'), html);
await writeFile(path.join(calc, 'analytics.js'), analytics);
for (const asset of assets) await cp(path.join(root, asset), path.join(calc, asset));
for (const entry of publicSiteEntries) await cp(path.join(root, 'business-site', entry), path.join(output, entry), {recursive:true});
{
  const book = await readFile(path.join(output, 'book.html'), 'utf8');
  const page = book.replace('data-home-booking="wa" hidden>', 'data-home-booking="client" hidden>')
    .replaceAll('https://romanoinvest.co.il/book"', `https://romanoinvest.co.il/${CLIENT_PAGE}"`)
    .replace(/<meta name="description" content="[^"]*">/, '<meta name="description" content="בוחרים שעה פנויה ביומן של רועי רומנו לשיחה של חצי שעה.">');
  assert(page.includes('data-home-booking="client"') && page.includes(`canonical" href="https://romanoinvest.co.il/${CLIENT_PAGE}"`), 'Client booking page not written');
  await writeFile(path.join(output, CLIENT_PAGE + '.html'), page);
}
// Calendar apps subscribe to this address, so it must keep its name.
await writeFile(path.join(output, 'magazine', 'financial-calendar.ics'), calendarFeed());
// The yields tile is plain HTML, written from the figures that scripts/update-yields.mjs refreshes.
const homeFile = path.join(output, 'index.html');
const homeSource = await readFile(homeFile, 'utf8');
assert(homeSource.includes('<!-- yields-tile -->'), 'Missing yields tile slot');
const yieldsData = JSON.parse(await readFile(path.join(root, 'scripts', 'yields-data.json'), 'utf8'));
const yieldsHtml = renderYields(yieldsData);
assert(homeSource.includes('<!-- policy-slide -->'), 'Missing policy slide slot');
await writeFile(homeFile, homeSource.replace('<!-- yields-tile -->', yieldsHtml).replace('<!-- policy-slide -->', renderPolicySlide(yieldsData)).replace('<!-- policy-proof -->', renderPolicyProof(yieldsData).proof).replace('<!-- policy-proof-note -->', renderPolicyProof(yieldsData).note));
// /market-data holds the same tile (phones see it there only): copied from the home page, its form link pointing home
const marketTile = homeSource.match(/<!-- market-tile:start -->([\s\S]*?)<!-- market-tile:end -->/);
assert(marketTile, 'Missing market tile markers on the home page');
const marketFile = path.join(output, 'market-data.html');
const marketSource = await readFile(marketFile, 'utf8');
assert(marketSource.includes('<!-- market-tile -->'), 'Missing market tile slot');
const marketHtml = marketTile[1].replace('<!-- yields-tile -->', renderYields(yieldsData, { full: true })).replace(/\s*<a class="yield-cta"[\s\S]*?<\/a>/, '').replace('<p class="yield-top5">מוצגות רק 5 החברות המובילות בכל קטגוריה</p>', '<p class="yield-top5">כל החברות בכל קטגוריה. לחיצה על שורה מוסיפה אותה לגרף</p>').replaceAll('href="#contact"', 'href="/#contact"');
await writeFile(marketFile, marketSource.replace('<!-- market-tile -->', marketHtml));
// Content versions ensure browsers pick up stylesheet and script updates together.
// Monthly market reviews: written from business-site/content/market-reviews, published ones only.
const reviewBuild = await buildReviews(root, output);
const businessPages = publicSiteEntries.filter(p=>p.endsWith('.html')).concat(CLIENT_PAGE + '.html', 'magazine/tides-and-waves.html', 'magazine/financial-calendar.html', 'questionnaire/index.html', ...reviewBuild.pages);
for (const page of businessPages) {
  const file = path.join(output, page);
  let document = await readFile(file, 'utf8');
  const links = [...document.matchAll(/(src|href)="((?:\.\.\/)?(?:css|js)\/[^"?]+\.(?:css|js))(?:\?[^"]*)?"/g)];
  for (const [tag, attr, ref] of links) {
    const bytes = await readFile(path.resolve(path.dirname(file), ref));
    const hash = createHash('sha256').update(bytes).digest('hex').slice(0,12);
    document = document.replace(tag, `${attr}="${ref}?v=${hash}"`);
  }
  // FAQPage for search and AI engines, written from the questions shown on the page so the two never drift apart.
  const faq = faqPage(document);
  if (faq) document = document.replace('</head>', `<script type="application/ld+json">${JSON.stringify(faq)}</script>\n</head>`);
  await writeFile(file, document);
}
// Short links for the market reviews (romanoinvest.co.il/oct26 and per channel), written from the published reviews.
await writeFile(path.join(output,'_redirects'), ['# Homepage is served directly; calculator retains its existing path.', '# Market review short links: one per review and channel, to the review with that channel\'s measuring parameters.', ...reviewBuild.redirects].join('\n') + '\n');
// Security headers of every page (Cloudflare Pages reads dist/_headers). Scripts may come only from this site, Google
// Analytics, TradingView and Cloudflare (its beacon, and the Turnstile check of the booking forms); no other site may show ours inside a frame. HSTS starts at 30
// days; raise it once it has run quietly. A new outside script must be added here, or browsers will refuse it.
await writeFile(path.join(output,'_headers'), ['/*',
  "  Content-Security-Policy: base-uri 'self'; object-src 'none'; frame-ancestors 'self'; form-action 'self'; script-src 'self' 'unsafe-inline' https://www.googletagmanager.com https://s3.tradingview.com https://challenges.cloudflare.com https://static.cloudflareinsights.com",
  '  X-Frame-Options: SAMEORIGIN',
  '  Strict-Transport-Security: max-age=2592000',
  '  Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=(), usb=()',
  '  Cross-Origin-Opener-Policy: same-origin-allow-popups',
].join('\n') + '\n');
await writeFile(path.join(output,'404.html'), '<!doctype html><html lang="he" dir="rtl"><meta charset="utf-8"><title>העמוד לא נמצא</title><h1>העמוד לא נמצא</h1><a href="/">חזרה לאתר</a></html>');
await writeFile(path.join(output,'robots.txt'), 'User-agent: *\nAllow: /\nSitemap: https://romanoinvest.co.il/sitemap.xml\n');
const sitePages = ['', 'about', 'pension-check', 'financial-planning', 'givatayim', 'management-fees', 'pension-fund-or-managers-insurance', 'old-pension-funds', 'cash-in-bank-account', 'first-100k', 'study-fund-withdraw', 'pension-monthly-amount', 'self-employed', 'savings-policy', 'investment-fund', 'severance', 'hachshara-policy', 'phoenix-apollo', 'self-trading-or-managed', 'senior-financial-planning', 'knowledge', 'market-data', 'compass', 'study-fund', 'accessibility','disclosure','privacy','whatsapp-privacy','terms','magazine/tides-and-waves','magazine/financial-calendar',...reviewBuild.sitemap,'self-employed-tax-calculator/'];
await writeFile(path.join(output,'sitemap.xml'), `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${sitePages.map(p=>`<url><loc>https://romanoinvest.co.il/${p}</loc></url>`).join('')}</urlset>`);
// The site search reads one index of every public page, written from the pages as published.
await writeFile(path.join(output,'search-index.json'), JSON.stringify(await buildSearchIndex(output, sitePages)));
const siteCheck = spawnSync(process.execPath, ['scripts/check-site.mjs'], {cwd:root,stdio:'inherit'});
if (siteCheck.error) throw siteCheck.error;
if (siteCheck.status !== 0) process.exit(siteCheck.status || 1);
// A failed financial, consent or compass test fails the build and prevents publication.
const result = spawnSync(process.execPath, ['--test','tests/analytics.test.cjs','tests/pension.test.cjs','tests/combined.test.cjs','tests/compass.test.cjs','tests/reviews.test.cjs','tests/fcheck.test.cjs','tests/questionnaire.test.cjs','tests/contact.test.cjs','tests/booking.test.cjs','tests/security.test.cjs'], {
  cwd: root, stdio: 'inherit', env: {...process.env, CALCULATOR_TEST_ROOT: calc}
});
if (result.error) throw result.error;
if (result.status !== 0) process.exit(result.status || 1);
console.log('Verified Cloudflare output: dist (business site, calculator, public assets and sitemap).');

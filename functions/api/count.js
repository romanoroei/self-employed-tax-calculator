// Cloudflare Pages Function: anonymous totals for the business pages.
// Counts, per month: calendar subscribe clicks, visits from a calendar reminder, clicks on the contact links,
// sent lead forms, the steps of the financial compass (starts, first choices, stages reached, finishes, time bands, sources from a fixed list), clicks on the home page strip, clicks on the travel insurance purchase links, clicks on the savings policy joining links, clicks on the article share buttons, summaries sent from the calculator (the label only, never the amounts), for the market reviews: visits per month, the arrival channel from a fixed list, shares, link copies and contact clicks; and for /financial-check: views, starts and sent forms per campaign partner (a known partner id, "other" or "direct"), the route chosen, the question where a visit ended, the track of the result, form views, failed sends, restarts, changed answers and clicks to the business site. Never an answer, a sum, a grade or a contact detail.
// Also counts which call to action was clicked on /knowledge and /market-data (cta:<page>-<place>-<kind>),
// and on which page the fixed WhatsApp button of phones was pressed (float:wa-<page>).
// And for the compass booking (2026-12-05): whether the calendar loaded, day and slot picked, booked, failed bookings.
// And for the booking at the end of the site questionnaire /check (2026-12-05, fc:*): whether the calendar loaded, day,
// more days, slot, booked (fc:booked-site), "no time fits" and failed bookings.
// And for the home page booking (2026-12-05, home:*): the start, each question answered, whether the calendar loaded,
// day/more days/slot picked, booked, "no time fits" (the old form opened) and failed bookings.
// The client's own page to move or cancel a call (/booking, 2026-12-06): booking:open-<form> when the link is opened,
// booking:cancel-<form> / booking:move-<form> (counted by functions/api/booking.js itself), booking:gone, booking:fail-<reason>.
// "No time fits" (2026-12-05, the same on all four booking pages): <page>:nofit when the short form opens (meet:request-open),
// <page>:request-sent / request-fail (meet:request-sent-<partner>).
// And for /meet (the community booking page): views and bookings per partner, each part read, the unlock of the
// questions, each question answered, whether the calendar loaded, the day/slot/form steps, failed bookings, where a
// visit ended, and contact clicks.
// home:direct-<topic> (2027-01-01): an answer at the top of the page or the top bar button opened the calendar straight away, no questions (direct-open = no topic).
// The WhatsApp link page /book (2026-12-06, wa:*): the same steps as home:*, plus wa:view; /book?client=1 for existing clients counts client:*.
// And visits arriving from a search or AI engine (src:<engine>), and contacts made during such a visit (lead:<engine>).
// Stores only the label and a number (no IP, cookie or identifier), in the KV namespace bound as STATS.
// The address is used only, hashed, as a short-lived key of the edge cache for the limit below, never stored with a count.
// Without that binding it accepts the request and stores nothing, so the page never depends on it.

import { clientNet } from '../../shared/guard.mjs';

const LABEL = /^(?:subscribe:(?:google|apple|outlook|copy)|return:m(?:[1-9]|1[0-2])|contact:(?:whatsapp|phone|email|form|summary(?:-combined)?)|strip:(?:calculator|calendar|study|guide|compass|invest)|hero:(?:need-(?:invest|pension|retire)|invest|compass|knowledge|contact|how|fund-guide|market|policy-guide|policy-fit|policy-join)|path:(?:cash|pension|self|full|retire)|buy:(?:passportcard|harel|fnx)|join:(?:hachshara|fnx|tile-hachshara|tile-fnx|slide-hachshara|slide-fnx|guide-contact|article-hachshara|article-hachshara-offer|article-apollo)|share:(?:self-employed|senior|tides|calendar|savings-policy|investment-fund|severance|hachshara-policy|apollo|self-trading|review-20\d\d-(?:0[1-9]|1[0-2]))|review:(?:hub|(?:view|cta|copy|from-(?:whatsapp|facebook|instagram|tiktok|email|other))-20\d\d-(?:0[1-9]|1[0-2]))|study:(?:start|done|whatsapp|share)|severance:(?:calc|quiz)|senior:calc|compass:(?:step-[a-z]{2,12}|start|resume|pick-[1-6]|primary-[1-6]|stage-[2-5]|done|limited|whatsapp|calculator|share|form|booked|slot|day|nofit|request-(?:sent|fail)|slots-(?:ok|empty|off|error)|fail-(?:taken|calendar|contact|rate|other)|time-(?:fast|mid|slow)|utm-(?:tiktok|instagram|facebook|google|whatsapp|email|youtube|other))|cta:(?:knowledge|market|about|pension-check|financial-planning|givatayim|guide|senior)-(?:top|mid|end)-(?:whatsapp|study|contact)|cta:home-stories-(?:whatsapp|contact)|cta:home-how-contact|cta:financial-planning-(?:sample|life)-contact|sample:(?:view|open)|(?:contact-link|from):[a-z0-9-]{1,50}|float:wa-(?:calculator|home|senior|about|pension|planning|givatayim|guide|self|invest|policy|hachshara|study|severance|knowledge|market|compass|magazine)|(?:home|wa|client):(?:view|start|direct-(?:cash|pension|retire|open)|q-(?:need|amount|focus|study|staff|retire|total|status|when)|slots-(?:ok|empty|off|error)|day|days-more|slot|booked|nofit|request-(?:sent|fail)|fail-(?:taken|calendar|contact|rate|other))|(?:src|lead):(?:google|bing|duckduckgo|chatgpt|perplexity|gemini|copilot|claude)|meet:(?:(?:view|booked)-(?:direct|other|[a-z][a-z0-9_]{0,23})|read-(?:plan|why|what|need)|unlock|go|go-hero|learn|form-(?:cookie|start|submit|bad-(?:name|phone|email)|no-consent)|q-(?:start|need|work|when|sum|free)|small(?:-(?:wa|guide|form))?|slots-(?:ok|empty|off|error)|day|days-more|slot|form|request-(?:open|fail|sent-(?:direct|other|[a-z][a-z0-9_]{0,23}))|fail-(?:taken|calendar|contact|rate|other)|exit-(?:hero|plan|why|what|need|lock|q-need|q-work|q-when|q-sum|q-free|small|slots|alt|form|request|requested)|contact-(?:phone|whatsapp)|site-(?:top|bottom))|booking:(?:(?:open|cancel|move)-(?:meet|home|check|compass)|gone|fail-(?:taken|calendar|gone|past|limit|cancelled|rate|other))|fc:(?:(?:view|start|sent|booked)-(?:direct|other|[a-z][a-z0-9_]{0,23})|slots-(?:ok|empty|off|error)|day|days-more|slot|nofit|request-(?:sent|fail)|fail-(?:taken|calendar|contact|rate|other)|route-(?:invest|monthly|pension|retire|selfemp|unsure)|exit-[a-z][a-z_]{1,24}|step-[a-z]{2,24}|result-(?:invest|savings|pension|retire|selfemp|general)|form|fail|restart|edit|site-(?:top|bottom|result|success)))$/;

// Every count is a KV write, and the account's daily writes are shared with the bookings and the forms. So only our own
// pages may count, one network counts at most NET_HOUR an hour, and all of them together at most DAY_MAX a day
// (COUNT_DAY_MAX changes it; per Cloudflare location). The limits live in the edge cache, which costs no KV write.
// Past a limit the answer is the same 204 and nothing is stored: a missed statistic never matters to the visitor.
const ORIGINS = ['https://romanoinvest.co.il', 'https://www.romanoinvest.co.il'];
const NET_HOUR = 200;
const DAY_MAX = 600;
const memory = new Map(); // where there is no edge cache (the tests)
export function _resetMemory() { memory.clear(); }
async function sha(s) {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, '0')).join('').slice(0, 32);
}
async function under(name, max, seconds) {
  const cache = typeof caches !== 'undefined' ? caches.default : null;
  if (!cache) { const n = memory.get(name) || 0; if (n >= max) return false; memory.set(name, n + 1); return true; }
  try {
    const key = new Request('https://count.cache/' + encodeURIComponent(name));
    const hit = await cache.match(key);
    const n = hit ? parseInt(await hit.text(), 10) || 0 : 0;
    if (n >= max) return false;
    await cache.put(key, new Response(String(n + 1), { headers: { 'Cache-Control': 'public, max-age=' + seconds } }));
  } catch (e) { /* no limit rather than no count */ }
  return true;
}

export async function onRequestPost({ request, env }) {
  if (!ORIGINS.includes(request.headers.get('Origin') || '')) return new Response(null, { status: 403 });
  if (Number(request.headers.get('Content-Length') || 0) > 200) return new Response(null, { status: 413 });
  const label = (await request.text()).trim();
  if (!LABEL.test(label)) return new Response(null, { status: 400 });
  const now = new Date().toISOString();
  if (env.STATS
    && await under('net:' + await sha(clientNet(request) + '|' + now.slice(0, 13)), NET_HOUR, 3600)
    && await under('day:' + now.slice(0, 10), parseInt(env.COUNT_DAY_MAX, 10) || DAY_MAX, 86400)) {
    const key = `${label}:${new Date().toISOString().slice(0, 7)}`;
    const total = parseInt((await env.STATS.get(key)) || '0', 10) + 1;
    await env.STATS.put(key, String(total));
  }
  return new Response(null, { status: 204 });
}

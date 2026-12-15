// Small protections shared by the site's functions (security review, 2026-12-15). Not published; the functions import it.

// The address a limit counts by. One IPv6 customer holds a whole /64 (billions of addresses), so IPv6 counts by its
// first four groups; otherwise a new address for every request would pass any limit. IPv4 stays as it is.
export function netOf(ip) {
  const s = String(ip || '').trim().toLowerCase();
  if (!s.includes(':')) return s || 'unknown';
  const v4 = s.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
  if (v4) return v4[1];
  const [head, tail] = s.split('::');
  const a = head ? head.split(':') : [];
  const b = tail ? tail.split(':') : [];
  const full = tail === undefined ? a : [...a, ...Array(Math.max(0, 8 - a.length - b.length)).fill('0'), ...b];
  return full.slice(0, 4).map((g) => g.replace(/^0+(?=.)/, '') || '0').join(':') + '::/64';
}
export const clientNet = (request) => netOf(request.headers.get('CF-Connecting-IP'));

// A value for Google Sheets: text that starts like a formula gets a leading apostrophe, so Sheets keeps it as text.
// A phone (+972...) holds only digits and separators, so it is left as it is.
export function sheetText(v) {
  const s = String(v == null ? '' : v);
  return /^\s*[=+\-@]/.test(s) && !/^\+?[\d\s\-()]+$/.test(s) ? "'" + s : s;
}

// The first name for an e-mail to the address the visitor typed. Anyone can type someone else's address, so the name
// must not carry a link: only letters and name marks stay ("evil.example/win" cannot become a link).
export function greetingName(name) {
  return String(name || '').split(' ')[0].replace(/[^\p{L}\p{M}'"׳״\-]/gu, ' ').replace(/\s+/g, ' ').trim().split(' ')[0].slice(0, 20);
}

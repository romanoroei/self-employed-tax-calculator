// The guide link Noam sends on WhatsApp carries a short personal code (?n=...). Once the page really opens in a browser,
// it tells Noam, so that his follow-up the next day fits (Roei, 1.1.2027). A link preview runs no script, so it is not
// counted. Nothing else about the visit is sent, and the code leaves the address bar before anything else on the page runs.
(function () {
  var m = /[?&]n=([a-z2-9]{10})(?:&|$)/.exec(location.search);
  if (!m) return;
  try { navigator.sendBeacon('https://noam-reviews.roei1234.workers.dev/g/open', m[1]); } catch (e) { /* optional */ }
  try { history.replaceState(null, '', location.pathname + location.hash); } catch (e) { /* optional */ }
})();

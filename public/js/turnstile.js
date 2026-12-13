/* Cloudflare Turnstile loader, shared by login, register and checkout.
 * The site key comes from the server (/api/config), so it is never written into the HTML. When the captcha is not
 * configured nothing is loaded from Cloudflare and the widget stays hidden. */
(function () {
  var API = 'https://challenges.cloudflare.com/turnstile/v0/api.js', loading = null;
  function load() {
    if (!loading) loading = new Promise(function (ok, bad) {
      var s = document.createElement('script'); s.src = API; s.async = true; s.defer = true; s.onload = ok; s.onerror = bad; document.head.appendChild(s);
    });
    return loading;
  }
  var T = window.FLTurnstile = { enabled: false, siteKey: '' };
  T.ready = fetch('/api/config', { credentials: 'same-origin' }).then(function (r) { return r.json(); }).catch(function () { return {}; }).then(function (c) {
    T.siteKey = c.turnstileSiteKey || ''; T.enabled = !!T.siteKey;
    if (!T.enabled) return false;
    // static widgets on login and register: fill in the key, show them, and Cloudflare's script renders them when it loads
    var els = document.querySelectorAll('.cf-turnstile');
    Array.prototype.forEach.call(els, function (e) { e.setAttribute('data-sitekey', T.siteKey); e.hidden = false; });
    return els.length ? load().then(function () { return true; }, function () { return false; }) : true;
  });
  // widgets created from script (checkout): resolves to the widget id, or null when the captcha is off
  T.render = function (el) {
    return T.ready.then(function (on) {
      if (!on || !el) return null;
      return load().then(function () { return window.turnstile.render(el, { sitekey: T.siteKey, theme: 'light' }); }, function () { return null; });
    });
  };
  T.token = function (id) { try { return (window.turnstile && id !== null) ? (window.turnstile.getResponse(id) || '') : ''; } catch (e) { return ''; } };
  T.remove = function (id) { try { if (window.turnstile && id !== null) window.turnstile.remove(id); } catch (e) { /* already gone */ } };
})();

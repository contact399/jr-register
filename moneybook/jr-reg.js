/* Jupiter Rain · Money book website — sign-in and the link to the server.
 * The pages call JR.rpc(module, action, args). Every call carries this device's session; with none (or an expired one)
 * the sign-in screen appears, and the call goes ahead once Karan's password is accepted.
 * Nothing about the money lives in this file: it all comes from the server after sign-in. */
(function () {
  var API = 'https://script.google.com/macros/s/AKfycbwlPavXAPp1_rGDY0xYpnxech8CAYxBSrgb_aeO1s8Ff1_7iDjNIhviXImy01hZFKg0/exec';
  var LOGIN_PAGE = 'https://script.google.com/a/macros/jupiterrain.com/s/AKfycbxNbeSrlD-uCpCkhp8Oc57wjP33ZR1WYyJBi9UBLtWuB4yqN1JEl3FMQYOAety7ODw/exec?page=login';
  var KEY = 'jrr_session';
  function tok() {
    try { var o = JSON.parse(localStorage.getItem(KEY) || 'null'); if (o && o.t && o.exp > Date.now()) return o.t; localStorage.removeItem(KEY); } catch (e) {}
    return '';
  }
  function keep(t, exp) { try { localStorage.setItem(KEY, JSON.stringify({ t: t, exp: exp })); } catch (e) {} }
  function drop() { try { localStorage.removeItem(KEY); } catch (e) {} }
  function post(body) {
    return fetch(API, { method: 'POST', body: JSON.stringify(body), redirect: 'follow', credentials: 'omit', cache: 'no-store',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' } })
      .then(function (r) { if (!r.ok) throw new Error('Server error (' + r.status + '). Try again.'); return r.json(); },
        function () { throw new Error('No connection. Check your internet and try again.'); });
  }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }

  var waiting = null;
  function signIn() {                       // shows the sign-in screen; resolves once signed in
    if (waiting) return waiting;
    waiting = new Promise(function (ok) {
      var d = document.createElement('div');
      d.id = 'jrr-login';
      d.style.cssText = 'position:fixed;inset:0;z-index:10000;background:#f6f5f2;display:flex;align-items:center;justify-content:center;padding:16px;font:15px/1.45 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Helvetica,Arial,sans-serif;color:#1b1d21';
      d.innerHTML = '<form style="background:#fff;border:1px solid #e3e1dc;border-radius:14px;padding:22px 18px;max-width:360px;width:100%" autocomplete="on">' +
        '<div style="font-size:12px;letter-spacing:.08em;text-transform:uppercase;color:#a8790f;font-weight:700">Jupiter Rain</div>' +
        '<h1 style="font-size:22px;margin:2px 0 14px">Money book</h1>' +
        '<input type="text" name="username" value="Karan" autocomplete="username" style="display:none" aria-hidden="true">' +
        '<label style="font-size:13px;color:#62666d">Password<input id="jrr-p" name="password" type="password" autocomplete="current-password" required ' +
        'style="display:block;width:100%;box-sizing:border-box;font-size:16px;padding:11px;border:1px solid #e3e1dc;border-radius:8px;margin-top:4px"></label>' +
        '<div id="jrr-e" style="color:#b3261e;font-size:13px;min-height:18px;margin-top:6px"></div>' +
        '<button type="submit" style="width:100%;border:0;border-radius:10px;background:#1f3864;color:#fff;font-weight:700;font-size:15px;padding:12px;margin-top:4px;cursor:pointer">Sign in</button>' +
        '<div style="font-size:12px;color:#62666d;margin-top:12px">Forgot it, or locked out? Reset it on your <a href="' + esc(LOGIN_PAGE) + '" target="_blank" rel="noopener" style="color:#1f3864">Login settings page</a> (needs your Google sign-in).</div>' +
        '</form>';
      document.body.appendChild(d);
      var f = d.querySelector('form'), e = d.querySelector('#jrr-e'), p = d.querySelector('#jrr-p'), b = f.querySelector('button');
      setTimeout(function () { p.focus(); }, 50);
      f.onsubmit = function (ev) {
        ev.preventDefault();
        e.textContent = ''; b.disabled = true; b.textContent = 'Signing in…';
        post({ m: 'auth', f: 'login', a: [p.value], ua: navigator.userAgent.slice(0, 160) }).then(function (j) {
          if (!j.ok) throw new Error(j.e || 'Couldn’t sign in.');
          keep(j.r.t, j.r.exp); p.value = ''; d.remove(); ok();
        }).catch(function (x) { b.disabled = false; b.textContent = 'Sign in'; e.textContent = x.message; p.select(); });
      };
    }).then(function () { waiting = null; });
    return waiting;
  }

  window.JR = {
    rpc: function (mod, fn, args, _again) {
      var t = tok();
      if (!t) return signIn().then(function () { return JR.rpc(mod, fn, args, true); });
      return post({ m: mod, f: fn, a: args || [], t: t }).then(function (j) {
        if (j.ok) return j.r;
        if (j.e === 'AUTH') { drop(); if (!_again) return signIn().then(function () { return JR.rpc(mod, fn, args, true); }); throw new Error('Please sign in again.'); }
        throw new Error(j.e || 'Something went wrong.');
      });
    },
    token: function () { return ''; },          // older pages pass this along; the server ignores it
    regLock: function () { return Promise.resolve(); },
    signOut: function () {
      var t = tok(); drop();
      return post({ m: 'auth', f: 'logout', t: t, ua: navigator.userAgent.slice(0, 160) }).catch(function () {}).then(function () { location.reload(); });
    }
  };
})();

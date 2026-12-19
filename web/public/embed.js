/*! Remona embed widget. SPDX-License-Identifier: MIT. See sdk/LICENSE. */
(function () {
  'use strict';

  var script = document.currentScript;
  if (!script) {
    var all = document.querySelectorAll('script[data-demo]');
    script = all[all.length - 1];
  }
  if (!script) return;
  var origin = new URL(script.src, window.location.href).origin;
  var demo = script.getAttribute('data-demo');
  if (!demo) return;

  function encodeQuery(params) {
    var parts = [];
    for (var k in params) {
      if (!params[k]) continue;
      parts.push(encodeURIComponent(k) + '=' + encodeURIComponent(params[k]));
    }
    return parts.length ? '?' + parts.join('&') : '';
  }

  function collectContext() {
    var ctx = {
      uid: script.getAttribute('data-uid') || '',
      email: script.getAttribute('data-email') || '',
      name: script.getAttribute('data-name') || '',
      company: script.getAttribute('data-company') || '',
      page: window.location.origin + window.location.pathname,
    };
    var user = window.remonaUser || window.opendemoUser || window.cedricUser;
    if (user && typeof user === 'object') {
      ctx.uid = user.uid || ctx.uid;
      ctx.email = user.email || ctx.email;
      ctx.name = user.name || ctx.name;
      ctx.company = user.company || ctx.company;
    }
    var tags = {};
    for (var i = 0; i < script.attributes.length; i++) {
      var attr = script.attributes[i];
      if (attr.name.indexOf('data-tag-') === 0) {
        tags[attr.name.slice('data-tag-'.length)] = attr.value;
      }
    }
    var forward = (script.getAttribute('data-forward') || '')
      .split(',')
      .map(function (s) {
        return s.trim();
      })
      .filter(Boolean);
    try {
      var pageParams = new URLSearchParams(window.location.search);
      pageParams.forEach(function (value, key) {
        if (key.indexOf('utm_') === 0 || forward.indexOf(key) !== -1) {
          tags[key] = value;
        }
      });
    } catch (e) {
      /* ignore */
    }
    ctx.tags = tags;
    return ctx;
  }

  function buildUrl(ctx) {
    var params = {
      embed: '1',
      ask_email: script.hasAttribute('data-ask-email') ? '1' : '',
      uid: ctx.uid,
      email: ctx.email,
      name: ctx.name,
      company: ctx.company,
      page: ctx.page,
    };
    var tags = ctx.tags || {};
    for (var k in tags) {
      if (Object.prototype.hasOwnProperty.call(tags, k)) params['tag_' + k] = tags[k];
    }
    return origin + '/d/' + encodeURIComponent(demo) + encodeQuery(params);
  }

  function createFrame(ctx, title) {
    var iframe = document.createElement('iframe');
    iframe.src = buildUrl(ctx);
    iframe.title = title || 'Live product demo';
    iframe.setAttribute('allow', 'microphone; fullscreen; clipboard-write');
    iframe.setAttribute('allowtransparency', 'true');
    iframe.style.border = '0';
    iframe.style.width = '100%';
    iframe.style.height = '100%';
    iframe.style.borderRadius = '16px';
    iframe.style.background = '#f7f8fb';
    iframe.style.colorScheme = 'light';
    iframe.addEventListener('load', function () {
      try {
        iframe.contentWindow.postMessage(
          { remona: 'identify', opendemo: 'identify', user: { uid: ctx.uid, email: ctx.email, name: ctx.name, company: ctx.company } },
          origin
        );
      } catch (e) {
        /* ignore */
      }
    });
    return iframe;
  }

  function dispatchParentEvent(name, detail) {
    try {
      window.dispatchEvent(new CustomEvent('remona:' + name, { detail: detail }));
      window.dispatchEvent(new CustomEvent('opendemo:' + name, { detail: detail }));
    } catch (e) {
      /* ignore */
    }
  }

  function wireParentEvents(iframe) {
    window.addEventListener('message', function (ev) {
      if (ev.origin !== origin || ev.source !== iframe.contentWindow) return;
      var data = ev.data || {};
      var phase = data.remona === 'phase' || data.opendemo === 'phase' || data.cedric === 'phase' ? data.phase : null;
      if (phase) {
        dispatchParentEvent('phase', { phase: phase });
        dispatchParentEvent(phase === 'lobby' ? 'ready' : phase === 'call' ? 'start' : 'end', { phase: phase });
        return;
      }
      var eventName = data.remona === 'event' || data.opendemo === 'event' ? data.event : null;
      if (!eventName) return;
      dispatchParentEvent('event', data);
      dispatchParentEvent(eventName, data);
    });
  }

  function exposeStart(iframe) {
    // The parent page can start the call with:
    // iframe.contentWindow.postMessage({ remona: 'start' }, origin)
    // Legacy: { opendemo: 'start' } or { cedric: 'start' } are also accepted.
    // or with { cedric: 'start' }.
    // Nothing else needed here; the demo page listens for the message.
    iframe.dataset.remonaOrigin = origin;
    iframe.dataset.opendemoOrigin = origin;
  }

  function mountInline() {
    var selector = script.getAttribute('data-mount');
    if (!selector) return false;
    var target = document.querySelector(selector);
    if (!target) return false;
    var ctx = collectContext();
    var iframe = createFrame(ctx, script.getAttribute('data-label') || 'Live product demo');
    target.innerHTML = '';
    target.style.overflow = 'hidden';
    target.style.borderRadius = target.style.borderRadius || '16px';
    target.appendChild(iframe);
    wireParentEvents(iframe);
    exposeStart(iframe);
    return true;
  }

  function createButtonOverlay() {
    var ctx = collectContext();
    var label = script.getAttribute('data-label') || 'Talk to the demo agent';

    var button = document.createElement('button');
    button.type = 'button';
    button.textContent = label;
    button.setAttribute('data-remona-launcher', '1');
    button.setAttribute('data-opendemo-launcher', '1');
    button.style.position = 'fixed';
    button.style.right = '20px';
    button.style.bottom = '20px';
    button.style.zIndex = '2147483646';
    button.style.padding = '12px 18px';
    button.style.borderRadius = '999px';
    button.style.border = '1px solid #4f46e5';
    button.style.background = 'linear-gradient(135deg, #6366f1, #8b5cf6)';
    button.style.color = '#ffffff';
    button.style.font = "700 14px/1.2 'Plus Jakarta Sans', ui-sans-serif, system-ui, -apple-system, Segoe UI, sans-serif";
    button.style.cursor = 'pointer';
    button.style.boxShadow = '0 12px 30px rgba(79,70,229,0.35)';

    // Apply workspace white-label colors to the launcher when available.
    try {
      fetch(origin + '/api/d/' + encodeURIComponent(demo))
        .then(function (r) { return r.ok ? r.json() : null; })
        .then(function (d) {
          var b = d && d.flow && d.flow.branding;
          if (!b) return;
          if (b.primaryColor && b.accentColor) {
            button.style.background = 'linear-gradient(135deg, ' + b.primaryColor + ', ' + b.accentColor + ')';
            button.style.borderColor = b.primaryColor;
            button.style.boxShadow = '0 12px 30px ' + b.primaryColor + '59';
          }
        })
        .catch(function () {});
    } catch (e) { /* ignore */ }

    var overlay = document.createElement('div');
    overlay.style.position = 'fixed';
    overlay.style.inset = '0';
    overlay.style.zIndex = '2147483647';
    overlay.style.background = 'rgba(15,23,42,0.42)';
    overlay.style.backdropFilter = 'blur(6px)';
    overlay.style.display = 'none';
    overlay.style.alignItems = 'center';
    overlay.style.justifyContent = 'center';
    overlay.style.padding = '18px';

    var shell = document.createElement('div');
    shell.style.position = 'relative';
    shell.style.width = 'min(1320px, 100%)';
    shell.style.height = 'min(86vh, 900px)';
    shell.style.minHeight = '520px';

    var close = document.createElement('button');
    close.type = 'button';
    close.setAttribute('aria-label', 'Close demo');
    close.textContent = '×';
    close.style.position = 'absolute';
    close.style.top = '-14px';
    close.style.right = '-10px';
    close.style.zIndex = '2';
    close.style.width = '34px';
    close.style.height = '34px';
    close.style.borderRadius = '50%';
    close.style.border = '1px solid #d0d5dd';
    close.style.background = '#ffffff';
    close.style.color = '#0b1220';
    close.style.font = "600 20px/1 'Plus Jakarta Sans', ui-sans-serif, system-ui, sans-serif";
    close.style.cursor = 'pointer';

    var iframe = null;
    function open() {
      if (!iframe) {
        iframe = createFrame(collectContext(), label);
        wireParentEvents(iframe);
        exposeStart(iframe);
        shell.appendChild(iframe);
      }
      overlay.style.display = 'flex';
      document.documentElement.style.overflow = 'hidden';
    }
    function closeOverlay() {
      overlay.style.display = 'none';
      document.documentElement.style.overflow = '';
    }
    button.addEventListener('click', open);
    close.addEventListener('click', closeOverlay);
    overlay.addEventListener('click', function (ev) {
      if (ev.target === overlay) closeOverlay();
    });
    window.addEventListener('keydown', function (ev) {
      if (ev.key === 'Escape' && overlay.style.display !== 'none') closeOverlay();
    });

    shell.appendChild(close);
    overlay.appendChild(shell);
    document.body.appendChild(button);
    document.body.appendChild(overlay);
  }

  function init() {
    if (mountInline()) return;
    createButtonOverlay();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();

/*!
 * Remona JavaScript SDK v1.0.0
 * Programmatic embed with events, inline mount and floating launcher.
 * Usage: const embed = Remona.create({ demo: 'acme-demo', mount: '#demo' });
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Remona = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var script = typeof document !== 'undefined' ? document.currentScript : null;
  var scriptOrigin = '';
  try {
    if (script && script.src) scriptOrigin = new URL(script.src, window.location.href).origin;
  } catch (e) {
    scriptOrigin = '';
  }

  function cleanOrigin(value) {
    return String(value || '').replace(/\/+$/, '');
  }

  function defaultOrigin(options) {
    if (options && options.origin) return cleanOrigin(options.origin);
    if (scriptOrigin) return scriptOrigin;
    if (typeof window !== 'undefined' && window.location) return cleanOrigin(window.location.origin);
    return '';
  }

  function collectContext(options, identified) {
    var ctx = { uid: '', email: '', name: '', company: '', page: '', tags: {} };
    try {
      ctx.page = window.location.origin + window.location.pathname;
    } catch (e) {
      ctx.page = '';
    }
    var globalUser = (typeof window !== 'undefined' && (window.remonaUser || window.opendemoUser || window.cedricUser)) || {};
    var user = options.user || {};
    var merged = {};
    for (var k in globalUser) if (Object.prototype.hasOwnProperty.call(globalUser, k)) merged[k] = globalUser[k];
    for (var k2 in user) if (Object.prototype.hasOwnProperty.call(user, k2)) merged[k2] = user[k2];
    if (merged.uid) ctx.uid = String(merged.uid);
    if (merged.email) ctx.email = String(merged.email);
    if (merged.name) ctx.name = String(merged.name);
    if (merged.company) ctx.company = String(merged.company);
    var explicit = identified || {};
    if (explicit.uid) ctx.uid = String(explicit.uid);
    if (explicit.email) ctx.email = String(explicit.email);
    if (explicit.name) ctx.name = String(explicit.name);
    if (explicit.company) ctx.company = String(explicit.company);

    var tags = options.tags || {};
    for (var t in tags) if (Object.prototype.hasOwnProperty.call(tags, t) && tags[t] !== undefined && tags[t] !== null) ctx.tags[t] = String(tags[t]);
    var forward = Array.isArray(options.forward) ? options.forward : [];
    try {
      var params = new URLSearchParams(window.location.search);
      params.forEach(function (value, key) {
        if (key.indexOf('utm_') === 0 || forward.indexOf(key) !== -1) ctx.tags[key] = value;
      });
    } catch (e) {
      /* ignore */
    }
    return ctx;
  }

  function buildUrl(origin, demo, options, ctx) {
    var params = new URLSearchParams();
    params.set('embed', '1');
    if (options.askEmail) params.set('ask_email', '1');
    if (ctx.uid) params.set('uid', ctx.uid);
    if (ctx.email) params.set('email', ctx.email);
    if (ctx.name) params.set('name', ctx.name);
    if (ctx.company) params.set('company', ctx.company);
    if (ctx.page) params.set('page', ctx.page);
    var tags = ctx.tags || {};
    for (var key in tags) if (Object.prototype.hasOwnProperty.call(tags, key)) params.set('tag_' + key, tags[key]);
    var extra = options.params || {};
    for (var p in extra) if (Object.prototype.hasOwnProperty.call(extra, p) && extra[p] !== undefined && extra[p] !== null) params.set(p, String(extra[p]));
    return origin + '/d/' + encodeURIComponent(demo) + '?' + params.toString();
  }

  function create(options) {
    options = options || {};
    var demo = String(options.demo || '').trim();
    if (!demo) throw new Error('Remona.create: "demo" is required');
    var origin = defaultOrigin(options);
    if (!origin) throw new Error('Remona.create: could not determine the Remona origin; pass options.origin');
    var mount = options.mount;
    if (typeof mount === 'string' && typeof document !== 'undefined') mount = document.querySelector(mount);
    var inline = mount && typeof mount === 'object' && typeof mount.appendChild === 'function';
    var mode = inline ? 'inline' : 'floating';
    var label = options.label || 'Talk to the demo agent';
    var identified = {};
    var context = collectContext(options, identified);
    var listeners = Object.create(null);
    var iframe = null;
    var frameReady = false;
    var pendingStart = false;
    var destroyed = false;
    var isOpen = false;
    var launcher = null;
    var overlay = null;
    var shell = null;
    var closeButton = null;
    var keydownHandler = null;

    function emit(name, detail) {
      var list = listeners[name];
      if (!list || !list.length) return;
      var copy = list.slice();
      for (var i = 0; i < copy.length; i++) {
        try {
          copy[i](detail);
        } catch (err) {
          if (typeof console !== 'undefined' && console.error) console.error('[Remona SDK] event handler failed:', err);
        }
      }
    }

    function post(payload) {
      if (!iframe || !iframe.contentWindow) return;
      try {
        iframe.contentWindow.postMessage(payload, origin);
      } catch (e) {
        /* ignore */
      }
    }

    function identifyFrame() {
      if (!frameReady) return;
      post({
        remona: 'identify',
        opendemo: 'identify',
        user: { uid: context.uid, email: context.email, name: context.name, company: context.company },
      });
    }

    function onMessage(ev) {
      if (!iframe || destroyed) return;
      if (ev.origin !== origin || ev.source !== iframe.contentWindow) return;
      var data = ev.data || {};
      emit('message', data);
      var phase =
        data.remona === 'phase' || data.opendemo === 'phase' || data.cedric === 'phase' ? data.phase : null;
      if (phase) {
        emit('phase', { phase: phase });
        if (phase === 'lobby') emit('ready', { phase: phase });
        else if (phase === 'call') emit('start', { phase: phase });
        else if (phase === 'done') emit('end', { phase: phase });
        return;
      }
      var eventName = data.remona === 'event' || data.opendemo === 'event' ? data.event : null;
      if (!eventName) return;
      if (eventName === 'lead.submitted') emit('lead', data.lead || {});
      else if (eventName === 'rating.submitted') emit('rating', { rating: Number(data.rating) || 0 });
      else if (eventName === 'handoff.requested') emit('handoff', { reason: data.reason });
      else emit(eventName, data);
    }

    function createFrame() {
      var iframeEl = document.createElement('iframe');
      iframeEl.src = buildUrl(origin, demo, options, context);
      iframeEl.title = options.title || label || 'Live product demo';
      iframeEl.setAttribute('allow', 'microphone; fullscreen; clipboard-write');
      iframeEl.setAttribute('allowtransparency', 'true');
      iframeEl.style.border = '0';
      iframeEl.style.width = '100%';
      iframeEl.style.height = '100%';
      iframeEl.style.borderRadius = '16px';
      iframeEl.style.background = '#f7f8fb';
      iframeEl.style.colorScheme = 'light';
      iframeEl.addEventListener('load', function () {
        frameReady = true;
        identifyFrame();
        if (pendingStart) {
          pendingStart = false;
          post({ remona: 'start', opendemo: 'start' });
        }
      });
      return iframeEl;
    }

    function open() {
      if (destroyed) return;
      if (!iframe) {
        iframe = createFrame();
        if (inline) {
          mount.innerHTML = '';
          mount.style.overflow = 'hidden';
          mount.style.borderRadius = mount.style.borderRadius || '16px';
          mount.appendChild(iframe);
        } else if (shell) {
          shell.appendChild(iframe);
        }
      }
      if (!inline && overlay) {
        overlay.style.display = 'flex';
        document.documentElement.style.overflow = 'hidden';
        isOpen = true;
        emit('open', { mode: mode });
      }
    }

    function close() {
      if (destroyed || inline) return;
      if (overlay) overlay.style.display = 'none';
      document.documentElement.style.overflow = '';
      if (isOpen) {
        isOpen = false;
        emit('close', { mode: mode });
      }
    }

    function start() {
      if (destroyed) return;
      if (!iframe) open();
      if (frameReady) post({ remona: 'start', opendemo: 'start' });
      else pendingStart = true;
    }

    function identify(user) {
      if (destroyed) return;
      var next = user || {};
      if (next.uid) identified.uid = String(next.uid);
      if (next.email) identified.email = String(next.email);
      if (next.name) identified.name = String(next.name);
      if (next.company) identified.company = String(next.company);
      context = collectContext(options, identified);
      identifyFrame();
    }

    function reload() {
      if (destroyed) return;
      context = collectContext(options, identified);
      if (!iframe) {
        open();
        return;
      }
      frameReady = false;
      iframe.src = buildUrl(origin, demo, options, context);
    }

    function destroy() {
      if (destroyed) return;
      destroyed = true;
      window.removeEventListener('message', onMessage);
      if (keydownHandler) window.removeEventListener('keydown', keydownHandler);
      if (iframe && iframe.parentNode) iframe.parentNode.removeChild(iframe);
      if (launcher && launcher.parentNode) launcher.parentNode.removeChild(launcher);
      if (overlay && overlay.parentNode) overlay.parentNode.removeChild(overlay);
      try {
        document.documentElement.style.overflow = '';
      } catch (e) {
        /* ignore */
      }
      iframe = null;
      launcher = null;
      overlay = null;
      shell = null;
      closeButton = null;
      isOpen = false;
    }

    function on(name, handler) {
      if (!name || typeof handler !== 'function') return function () {};
      listeners[name] = listeners[name] || [];
      listeners[name].push(handler);
      return function () {
        off(name, handler);
      };
    }

    function off(name, handler) {
      if (!name || !listeners[name]) return;
      if (!handler) {
        delete listeners[name];
        return;
      }
      listeners[name] = listeners[name].filter(function (fn) {
        return fn !== handler;
      });
    }

    window.addEventListener('message', onMessage);

    if (inline) {
      open();
      isOpen = true;
      setTimeout(function () {
        emit('open', { mode: 'inline' });
      }, 0);
    } else {
      launcher = document.createElement('button');
      launcher.type = 'button';
      launcher.textContent = label;
      launcher.setAttribute('data-remona-launcher', '1');
      launcher.setAttribute('data-opendemo-launcher', '1');
      launcher.style.position = 'fixed';
      launcher.style.right = '20px';
      launcher.style.bottom = '20px';
      launcher.style.zIndex = '2147483646';
      launcher.style.padding = '12px 18px';
      launcher.style.borderRadius = '999px';
      launcher.style.border = '1px solid #4f46e5';
      launcher.style.background = 'linear-gradient(135deg, #6366f1, #8b5cf6)';
      launcher.style.color = '#ffffff';
      launcher.style.font = "700 14px/1.2 'Plus Jakarta Sans', ui-sans-serif, system-ui, -apple-system, Segoe UI, sans-serif";
      launcher.style.cursor = 'pointer';
      launcher.style.boxShadow = '0 12px 30px rgba(79,70,229,0.35)';
      launcher.addEventListener('click', open);

      overlay = document.createElement('div');
      overlay.style.position = 'fixed';
      overlay.style.inset = '0';
      overlay.style.zIndex = '2147483647';
      overlay.style.background = 'rgba(15,23,42,0.42)';
      overlay.style.backdropFilter = 'blur(6px)';
      overlay.style.display = 'none';
      overlay.style.alignItems = 'center';
      overlay.style.justifyContent = 'center';
      overlay.style.padding = '18px';

      shell = document.createElement('div');
      shell.style.position = 'relative';
      shell.style.width = 'min(1320px, 100%)';
      shell.style.height = 'min(86vh, 900px)';
      shell.style.minHeight = '520px';

      closeButton = document.createElement('button');
      closeButton.type = 'button';
      closeButton.setAttribute('aria-label', 'Close demo');
      closeButton.textContent = '×';
      closeButton.style.position = 'absolute';
      closeButton.style.top = '-14px';
      closeButton.style.right = '-10px';
      closeButton.style.zIndex = '2';
      closeButton.style.width = '34px';
      closeButton.style.height = '34px';
      closeButton.style.borderRadius = '50%';
      closeButton.style.border = '1px solid #d0d5dd';
      closeButton.style.background = '#ffffff';
      closeButton.style.color = '#0b1220';
      closeButton.style.font = "600 20px/1 'Plus Jakarta Sans', ui-sans-serif, system-ui, sans-serif";
      closeButton.style.cursor = 'pointer';
      closeButton.addEventListener('click', close);

      overlay.addEventListener('click', function (ev) {
        if (ev.target === overlay) close();
      });
      keydownHandler = function (ev) {
        if (ev.key === 'Escape' && overlay && overlay.style.display !== 'none') close();
      };
      window.addEventListener('keydown', keydownHandler);

      shell.appendChild(closeButton);
      overlay.appendChild(shell);
      document.body.appendChild(launcher);
      document.body.appendChild(overlay);
    }

    // Optional white-label launcher colors.
    if (options.branding !== false && !inline && launcher && typeof fetch === 'function') {
      fetch(origin + '/api/d/' + encodeURIComponent(demo))
        .then(function (r) {
          return r.ok ? r.json() : null;
        })
        .then(function (data) {
          var branding = data && data.flow && data.flow.branding;
          if (!branding || !branding.primaryColor || !branding.accentColor || !launcher) return;
          launcher.style.background = 'linear-gradient(135deg, ' + branding.primaryColor + ', ' + branding.accentColor + ')';
          launcher.style.borderColor = branding.primaryColor;
          launcher.style.boxShadow = '0 12px 30px ' + branding.primaryColor + '59';
        })
        .catch(function () {});
    }

    return {
      version: '1.0.0',
      demo: demo,
      origin: origin,
      mode: mode,
      open: open,
      close: close,
      start: start,
      identify: identify,
      reload: reload,
      destroy: destroy,
      on: on,
      off: off,
      get iframe() {
        return iframe;
      },
      get isOpen() {
        return isOpen;
      },
      get element() {
        return inline ? mount : launcher;
      },
    };
  }

  return {
    version: '1.0.0',
    create: create,
  };
});

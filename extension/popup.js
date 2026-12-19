const $ = (id) => document.getElementById(id);
const fields = ['base', 'key', 'demo', 'title'];

function collectPageData() {
  const selector =
    'a, button, input, textarea, select, [role="button"], [role="link"], [role="tab"], summary, label';
  const vw = window.innerWidth || 1280;
  const vh = window.innerHeight || 800;
  const seen = new Set();
  const hotspots = [];
  for (const el of Array.from(document.querySelectorAll(selector))) {
    const r = el.getBoundingClientRect();
    const st = getComputedStyle(el);
    if (r.width < 12 || r.height < 12 || st.visibility === 'hidden' || st.display === 'none') continue;
    if (r.bottom < 0 || r.right < 0 || r.top > vh || r.left > vw) continue;
    const label = (
      el.innerText ||
      el.value ||
      el.getAttribute('aria-label') ||
      el.getAttribute('placeholder') ||
      el.getAttribute('title') ||
      ''
    )
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 70);
    if (!label) continue;
    const x = Math.max(0, Math.min(1, r.left / vw));
    const y = Math.max(0, Math.min(1, r.top / vh));
    const w = Math.max(0.005, Math.min(1 - x, r.width / vw));
    const h = Math.max(0.005, Math.min(1 - y, r.height / vh));
    const key = label + '|' + x.toFixed(2) + '|' + y.toFixed(2) + '|' + w.toFixed(2) + '|' + h.toFixed(2);
    if (seen.has(key)) continue;
    seen.add(key);
    hotspots.push({
      id: 'h' + (hotspots.length + 1),
      label,
      x: Math.round(x * 1000) / 1000,
      y: Math.round(y * 1000) / 1000,
      w: Math.round(w * 1000) / 1000,
      h: Math.round(h * 1000) / 1000,
      tag: el.tagName.toLowerCase(),
    });
    if (hotspots.length >= 30) break;
  }
  const h1 = (document.querySelector('h1')?.textContent || '').replace(/\s+/g, ' ').trim();
  const sub = (document.querySelector('h1 + p, main p')?.textContent || '').replace(/\s+/g, ' ').trim();
  return {
    title: (h1 || document.title || 'Screen').trim().slice(0, 100),
    caption: [h1, sub].filter(Boolean).join(' — ').slice(0, 600),
    url: location.href.slice(0, 1000),
    text: (document.body.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 2000),
    hotspots,
  };
}

async function loadSettings() {
  const saved = await chrome.storage.local.get(['base', 'key', 'demo', 'title']);
  for (const name of fields) {
    if (saved[name]) $(name).value = saved[name];
  }
  if (!$( 'base').value) $('base').value = 'http://127.0.0.1:8787';
}

for (const id of fields) {
  $(id).addEventListener('change', () => {
    chrome.storage.local.set({ [id]: $(id).value.trim() });
  });
}

$('capture').addEventListener('click', async () => {
  const status = $('status');
  const setStatus = (text, cls = '') => {
    status.textContent = text;
    status.className = cls;
  };
  const base = $('base').value.trim().replace(/\/$/, '');
  const key = $('key').value.trim();
  const demo = $('demo').value.trim();
  const titleOverride = $('title').value.trim();
  if (!base || !key || !demo) {
    setStatus('Fill in Remona URL, API key and demo.', 'err');
    return;
  }
  const btn = $('capture');
  btn.disabled = true;
  setStatus('Capturing tab…');
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab || !tab.id || !/^https?:/i.test(tab.url || '')) {
      throw new Error('Open an http(s) page before capturing.');
    }
    const injected = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: collectPageData });
    const data = injected[0]?.result;
    if (!data) throw new Error('Could not read the page DOM.');
    const image = await chrome.tabs.captureVisibleTab(tab.windowId, { format: 'jpeg', quality: 80 });
    setStatus('Uploading screen to Remona…');
    const res = await fetch(`${base}/api/v1/demos/${encodeURIComponent(demo)}/screens/import`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
      body: JSON.stringify({
        title: titleOverride || data.title,
        url: data.url,
        image,
        caption: data.caption,
        text: data.text,
        hotspots: data.hotspots,
      }),
    });
    const payload = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(payload.error || `HTTP ${res.status}`);
    setStatus(`Saved "${payload.screen?.title || 'screen'}" — demo now has ${payload.demo?.screens_count ?? '?'} screen(s).`, 'ok');
  } catch (err) {
    setStatus(String(err?.message || err), 'err');
  } finally {
    btn.disabled = false;
  }
});

loadSettings();

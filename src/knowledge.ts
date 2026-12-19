export function htmlToText(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
    .replace(/<svg[\s\S]*?<\/svg>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<\/(p|div|li|h[1-6]|tr|section|article|header|footer)>/gi, '\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/[ \t]+/g, ' ')
    .replace(/\n\s*\n+/g, '\n')
    .trim();
}

export type ReadUrlResult = { url: string; text: string; error?: string };

/** Read public pages into plain text (up to maxPages). Used by the knowledge API. */
export async function readUrlsText(urls: string[], maxPages = 8): Promise<ReadUrlResult[]> {
  const list = urls.map((u) => u.trim()).filter(Boolean).slice(0, Math.max(0, maxPages));
  const out: ReadUrlResult[] = [];
  for (const raw of list) {
    let url: URL;
    try {
      url = new URL(raw);
      if (url.protocol !== 'http:' && url.protocol !== 'https:') {
        out.push({ url: raw, text: '', error: 'URL must be http or https' });
        continue;
      }
    } catch {
      out.push({ url: raw, text: '', error: 'Invalid URL' });
      continue;
    }
    try {
      const res = await fetch(url.toString(), {
        headers: { 'User-Agent': 'RemonaBot/0.1 (+self-hosted demo agent)' },
        signal: AbortSignal.timeout(15_000),
      });
      if (!res.ok) {
        out.push({ url: raw, text: '', error: `HTTP ${res.status}` });
        continue;
      }
      const type = res.headers.get('content-type') || '';
      if (!/text\/html|text\/plain|application\/xhtml/i.test(type)) {
        out.push({ url: raw, text: '', error: `Unsupported content type: ${type || 'unknown'}` });
        continue;
      }
      const html = (await res.text()).slice(0, 300_000);
      const text = (/text\/plain/i.test(type) ? html : htmlToText(html)).slice(0, 12_000);
      out.push({ url: raw, text });
    } catch (err) {
      out.push({ url: raw, text: '', error: (err as Error).message });
    }
  }
  return out;
}

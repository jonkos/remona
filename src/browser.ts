import { chromium, type Browser, type LaunchOptions } from 'playwright-core';
import { config } from './config.js';

/** Koliko Chromium procesa sme da radi istovremeno u ovoj aplikaciji. */
const LIMIT = Math.max(1, Math.min(8, Number(process.env.REMONA_BROWSER_CONCURRENCY || 2)));

let active = 0;
const waiters: Array<() => void> = [];

function acquire(): Promise<void> {
  if (active < LIMIT) {
    active += 1;
    return Promise.resolve();
  }
  return new Promise((resolve) => waiters.push(resolve));
}

function release() {
  const next = waiters.shift();
  if (next) next();
  else active = Math.max(0, active - 1);
}

/** Argumenti koji smanjuju potrošnju RAM-a po browseru (--no-sandbox dodaju pozivi). */
const MEMORY_ARGS = [
  '--js-flags=--max-old-space-size=256',
  '--renderer-process-limit=2',
  '--disable-gpu',
  '--disable-background-networking',
  '--disable-component-update',
  '--disable-default-apps',
  '--disable-extensions',
  '--disable-sync',
  '--no-first-run',
];

/**
 * Jedan ulaz za pokretanje Chromiuma.
 *
 * Ograničava broj istovremenih browsera na `REMONA_BROWSER_CONCURRENCY` (podrazumevano 2)
 * i dodaje argumente koji štede memoriju. Slot se oslobađa kad se browser prekine ili kad
 * `close()` završi — pa poziv koji zaboravi `close()` i dalje oslobađa slot pri prekidu.
 */
export async function launchBrowser(options: LaunchOptions = {}): Promise<Browser> {
  await acquire();
  try {
    const browser = await chromium.launch({
      executablePath: config.chromiumPath,
      headless: true,
      ...options,
      args: [...MEMORY_ARGS, ...(options.args || [])],
    });
    let released = false;
    const done = () => {
      if (released) return;
      released = true;
      release();
    };
    browser.on('disconnected', done);
    const close = browser.close.bind(browser);
    browser.close = async (...args: Parameters<Browser['close']>) => {
      try {
        return await close(...args);
      } finally {
        done();
      }
    };
    return browser;
  } catch (err) {
    release();
    throw err;
  }
}

// Characterization-test harness for Prime Gutter Estimator.
//
// The shipping product is a single self-contained file, gutter-estimator.html, that runs
// inside a WKWebView on iPad. These tests drive that *exact* file in a headless Chromium at
// iPad dimensions and assert on its internal functions (compute, parseDS, options, history,
// persistence, ...) via page.evaluate. Nothing in the app is modified — this is a behavior net
// that pins current behavior so a refactor can proceed safely.
//
// Requires playwright-core + a cached Chromium (installed by `npm install` here, or point
// PW_CHROMIUM at a chrome binary). See README.md.

import { chromium } from 'playwright-core';
import { readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

// --- locate the cached Chromium binary -------------------------------------------------
export function findChromium() {
  if (process.env.PW_CHROMIUM) return process.env.PW_CHROMIUM;
  const base = `${process.env.HOME}/.cache/ms-playwright`;
  try {
    const dir = readdirSync(base)
      .filter(d => d.startsWith('chromium-') && !d.includes('headless'))
      .sort()
      .pop();
    if (dir) return `${base}/${dir}/chrome-linux64/chrome`;
  } catch { /* fall through */ }
  throw new Error('Could not find a cached Chromium. Run `npm install` in tests/, or set PW_CHROMIUM to a chrome binary.');
}

// file:// URL of the shipping HTML, resolved relative to this harness.
export const APP_URL = new URL(
  '../PrimeGutterEstimator/PrimeGutterEstimator/gutter-estimator.html',
  import.meta.url,
).href;

const IPAD_UA =
  'Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1';

// Launch a browser + iPad-emulated context + page loaded with the app.
// Returns { browser, context, page, errors, consoleErrs, dialogs } — the arrays accumulate
// runtime errors/console warnings/dialogs for assertions.
export async function launch({ landscape = false } = {}) {
  const browser = await chromium.launch({
    executablePath: findChromium(),
    args: ['--no-sandbox', '--disable-setuid-sandbox'],
  });
  const viewport = landscape ? { width: 1080, height: 810 } : { width: 810, height: 1080 };
  const context = await browser.newContext({
    viewport, deviceScaleFactor: 2, isMobile: true, hasTouch: true,
    userAgent: IPAD_UA, acceptDownloads: true,
  });
  const page = await context.newPage();
  const errors = [], consoleErrs = [], dialogs = [];
  page.on('pageerror', e => errors.push(`${e.name}: ${e.message}`));
  page.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') consoleErrs.push(`[${m.type()}] ${m.text()}`); });
  page.on('dialog', async d => {
    dialogs.push(`${d.type()}: ${d.message()}`);
    try { if (d.type() === 'prompt') await d.accept('20'); else await d.accept(); } catch {}
  });
  await page.goto(APP_URL, { waitUntil: 'networkidle', timeout: 30000 });
  await page.waitForTimeout(300);
  return { browser, context, page, errors, consoleErrs, dialogs };
}

// Fresh slate between tests: clear autosave + reload so init() starts from defaults, and
// clear the accumulator arrays.
export async function resetApp(ctx) {
  const { page } = ctx;
  await page.evaluate(() => { try { localStorage.clear(); } catch {} });
  await page.reload({ waitUntil: 'networkidle', timeout: 30000 });
  await page.waitForTimeout(250);
  ctx.errors.length = 0; ctx.consoleErrs.length = 0; ctx.dialogs.length = 0;
}

// Fast in-page reset to a clean default project (no reload). Use for pure-engine and
// interaction tests. Use resetApp (reload) for persistence/localStorage tests instead.
export async function resetState(page) {
  await page.evaluate(() => {
    P = defaultProject(); nextId = 1;
    initSingleOption(); seedHistory(); ensurePrices();
    sel.clear(); if (typeof segSel !== 'undefined' && segSel) segSel.clear();
    // Normalize the camera to a known zoom so world-space test offsets map onto the canvas
    // predictably (prior tests may have called zoomFit and left cam.scale large/small).
    cam.scale = 1; cam.x = -view.w / 2; cam.y = -view.h / 2;
    refreshAll(); draw();
  });
}

// The world coordinate currently at the visible centre of the canvas.
export async function canvasCenterWorld(page) {
  return page.evaluate(() => {
    const c = document.getElementById('canvas');
    const r = c.getBoundingClientRect();
    return screenToWorld({ x: (r.width / 2) * (view.w / r.width), y: (r.height / 2) * (view.h / r.height) });
  });
}

// Convert a world coordinate to a page (client) coordinate for mouse actions.
export async function worldToPage(page, wx, wy) {
  return page.evaluate(([wx, wy]) => {
    const c = document.getElementById('canvas');
    const r = c.getBoundingClientRect();
    const sv = worldToScreen({ x: wx, y: wy });
    return { x: r.left + sv.x * (r.width / view.w), y: r.top + sv.y * (r.height / view.h) };
  }, [wx, wy]);
}

// Draw a gutter run with the mouse through corners given as world coordinates, then finish.
export async function drawGutter(page, worldPts) {
  await page.evaluate(() => setTool('gutter'));
  for (const [x, y] of worldPts) {
    const p = await worldToPage(page, x, y);
    await page.mouse.click(p.x, p.y);
  }
  await page.keyboard.press('Enter');
  await page.waitForTimeout(80);
  await page.evaluate(() => { try { if (editing) commitEditor(); } catch {} });
}

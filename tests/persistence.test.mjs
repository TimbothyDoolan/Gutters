// Characterization tests for persistence (serialize/applyLoaded/localStorage) and PDF export.
// Uses resetApp (reload + clear storage) for full isolation because these tests touch
// localStorage and reassign P. Includes the quota SILENT-DATA-LOSS bug pinned as current behavior.

import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { launch, resetApp } from './harness.mjs';

let ctx, page;
before(async () => { ctx = await launch(); page = ctx.page; });
after(async () => { await ctx.browser.close(); });
beforeEach(async () => { await resetApp(ctx); });

test('serialize → applyLoaded round-trips meta + objects + lengths losslessly', async () => {
  const r = await page.evaluate(() => {
    P.meta.name = 'Round Trip Co';
    P.objects.push({ t:'gutter', id: uid(), pts:[{x:0,y:0},{x:100,y:0},{x:100,y:100}], lengths:['10','12'], caps:[true,true] });
    P.objects.push({ t:'ds', id: uid(), x:50, y:50, notation:'AB 20', size:'3x4' });
    refreshAll();
    const json = serialize();
    P = defaultProject(); nextId = 1; initSingleOption(); seedHistory();  // wipe
    applyLoaded(JSON.parse(json));                                        // reload
    return { name: P.meta.name, objs: P.objects.length,
      gutter: P.objects.filter(o => o.t === 'gutter').length,
      ds: P.objects.filter(o => o.t === 'ds').length,
      lengths: (P.objects.find(o => o.t === 'gutter') || {}).lengths, grand: compute().grand };
  });
  assert.equal(r.name, 'Round Trip Co');
  assert.equal(r.objs, 2);
  assert.equal(r.gutter, 1);
  assert.equal(r.ds, 1);
  assert.deepEqual(r.lengths, ['10', '12']);
  assert.ok(r.grand > 0);
});

test('localStorage saveLocal/loadLocal works', async () => {
  const r = await page.evaluate(() => {
    P.meta.name = 'Autosave Co'; refreshAll(); saveLocal();
    const saved = !!localStorage.getItem('primeGutterEstimate');
    const loaded = loadLocal();
    return { saved, loaded, name: P.meta.name };
  });
  assert.ok(r.saved);
  assert.equal(r.loaded, true);
  assert.equal(r.name, 'Autosave Co');
});

test('applyLoaded tolerates malformed input without throwing', async () => {
  const r = await page.evaluate(() => {
    try { applyLoaded({ options: 'not-an-array', meta: 42 }); return { threw: false, opts: OPTIONS.length }; }
    catch (e) { return { threw: true, msg: e.message }; }
  });
  assert.equal(r.threw, false);
  assert.ok(r.opts >= 1);
});

test('KNOWN BUG — near-quota autosave silently drops the edit (swallowed QuotaExceededError)', async () => {
  // saveLocal wraps setItem in try{}catch{} with no user feedback, and serialize() inlines base64
  // photos + pretty-prints. Refactor should surface the error and back up to a file.
  const r = await page.evaluate(() => {
    P.meta.name = 'FIRST'; P.photos = []; saveLocal();
    try { const c = 'x'.repeat(256 * 1024); for (let i = 0; i < 60; i++) localStorage.setItem('filler_' + i, c); } catch {}
    P.meta.name = 'SECOND_EDIT';
    P.photos = [{ name:'roofline.png', dataUrl:'data:image/png;base64,' + 'A'.repeat(700 * 1024), w:100, h:100, strokes:[] }];
    let saveThrew = false;
    try { saveLocal(); } catch { saveThrew = true; }
    const after = localStorage.getItem('primeGutterEstimate') || '';
    const persistedName = (after.match(/"name": "([^"]*)"/) || [])[1] || null;
    loadLocal();
    return { saveThrew, persistedName, restoredName: P.meta.name, persistedPhoto: after.includes('roofline.png') };
  });
  assert.equal(r.saveThrew, false, 'PINNED: the quota error is swallowed, not surfaced');
  assert.equal(r.persistedName, 'FIRST', 'PINNED: the new edit is NOT persisted');
  assert.equal(r.persistedPhoto, false);
  assert.equal(r.restoredName, 'FIRST', 'PINNED: reopen restores the stale state');
});

test('PDF export escapes malicious customer name/address (no HTML injection)', async () => {
  const r = await page.evaluate(async () => {
    P.meta.name = '<img src=x onerror=alert(1)>';
    P.meta.address = '"><script>alert(2)</script>';
    try { chooseExportOptions = () => Promise.resolve([0]); } catch {}
    let html = '';
    const realOpen = window.open;
    window.open = () => ({ document: { write: h => { html += h; }, close() {} }, focus() {}, print() {} });
    try { await buildPrintDoc(); } catch (e) { html = 'ERR:' + e.message; }
    window.open = realOpen;
    return { len: html.length, rawImg: html.includes('<img src=x onerror'), rawScript: html.includes('<script>alert(2)'), escImg: html.includes('&lt;img src=x') };
  });
  assert.ok(r.len > 100);
  assert.equal(r.rawImg, false);
  assert.equal(r.rawScript, false);
  assert.equal(r.escImg, true);
});

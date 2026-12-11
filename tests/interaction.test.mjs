// Characterization tests for user interaction: real mouse-driven drawing, segment-length
// editing/resize, keyboard tool shortcuts, rail tabs, the settings modal, and zoom.

import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { launch, resetState, canvasCenterWorld, drawGutter } from './harness.mjs';

let ctx, page;
before(async () => { ctx = await launch(); page = ctx.page; });
after(async () => { await ctx.browser.close(); });
beforeEach(async () => { await resetState(page); });

test('drawing a run with the mouse creates a gutter object and updates the worksheet', async () => {
  const c = await canvasCenterWorld(page);
  await drawGutter(page, [[c.x, c.y], [c.x + 120, c.y], [c.x + 120, c.y + 120]]);
  const st = await page.evaluate(() => {
    const g = P.objects.filter(o => o.t === 'gutter');
    return { count: P.objects.length, gutters: g.length, pts: g[0] ? g[0].pts.length : 0 };
  });
  assert.equal(st.gutters, 1);
  assert.equal(st.pts, 3);   // L-shape: 3 vertices
  assert.deepEqual(ctx.errors, []);
});

test('editing a segment length rescales the run geometry (resizeOnEdit)', async () => {
  const r = await page.evaluate(() => {
    P.settings.autoMeasure = true; P.settings.feetPerSquare = 5; P.settings.resizeOnEdit = true;
    const o = { t:'gutter', id: uid(), pts:[{x:0,y:0},{x:40,y:0}],
      lengths:[autoLen({x:0,y:0},{x:40,y:0})], caps:[true,true] };
    P.objects.push(o); refreshAll();
    editing = { objId: o.id, kind:'seglen', seg:0 };
    FE.innerHTML = '<input value="30">'; FE.querySelector('input').value = '30';
    commitEditor();
    const oo = P.objects[0];
    return { afterLen: +oo.lengths[0], afterDist: dist(oo.pts[0], oo.pts[1]), expect: feetToWorld(30) };
  });
  assert.equal(r.afterLen, 30);
  assert.ok(Math.abs(r.afterDist - r.expect) < 0.5);
});

test('keyboard tool shortcuts select every tool', async () => {
  const map = { v:'select', h:'hand', g:'gutter', d:'ds', s:'valley', t:'text', a:'arrow', y:'hl', x:'demo', n:'screen', m:'stamp' };
  for (const [k, expect] of Object.entries(map)) {
    await page.evaluate(() => { try { closeModal(); } catch {}; document.activeElement && document.activeElement.blur(); });
    await page.keyboard.press(k);
    const t = await page.evaluate(() => tool);
    assert.equal(t, expect, `key "${k}" should select ${expect} (got ${t})`);
  }
});

test('rail tabs (estimate/job/pricing) activate and render content', async () => {
  for (const pane of ['job', 'pricing', 'estimate']) {
    await page.click(`.rail-tab[data-pane="${pane}"]`);
    const shown = await page.evaluate((p) => {
      const el = document.querySelector(`.rail-pane[data-pane="${p}"]`);
      return { active: el.classList.contains('active'), len: el.innerHTML.length };
    }, pane);
    assert.ok(shown.active, `${pane} pane active`);
    assert.ok(shown.len > 20, `${pane} pane has content`);
  }
});

test('settings modal opens with controls', async () => {
  const s = await page.evaluate(() => {
    openSettings();
    const w = document.getElementById('modalWrap');
    const open = w && getComputedStyle(w).display !== 'none';
    const selects = document.querySelectorAll('#modalBody select').length;
    closeModal();
    return { open, selects };
  });
  assert.ok(s.open);
  assert.ok(s.selects > 0);
});

test('zoomFit and zoomAt change the camera scale', async () => {
  const z = await page.evaluate(() => {
    P.objects.push({ t:'gutter', id: uid(), pts:[{x:0,y:0},{x:400,y:200}], lengths:['20'], caps:[true,true] });
    zoomFit(); const fit = cam.scale;
    zoomAt(2, view.w / 2, view.h / 2); const zin = cam.scale;
    return { fit, zin };
  });
  assert.notEqual(z.fit, z.zin);
});

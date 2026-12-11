// Characterization tests for multi-option quotes and undo/redo.
// Includes two KNOWN BUGS pinned as current behavior (marked below) so that when the refactor
// fixes them, these assertions are updated deliberately rather than breaking silently.

import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { launch, resetState, canvasCenterWorld, drawGutter } from './harness.mjs';

let ctx, page;
before(async () => { ctx = await launch(); page = ctx.page; });
after(async () => { await ctx.browser.close(); });
beforeEach(async () => { await resetState(page); });

// ---------- options isolation ----------
test('addOption("blank") creates an empty option; option 0 keeps its drawing', async () => {
  const r = await page.evaluate(() => {
    P.objects.push({ t:'gutter', id: uid(), pts:[{x:0,y:0},{x:100,y:0}], lengths:['10'], caps:[true,true] });
    refreshAll();
    addOption('blank');
    return { opts: OPTIONS.length, active: activeOpt, liveObjs: P.objects.length, opt0: OPTIONS[0].objects.length };
  });
  assert.deepEqual(r, { opts: 2, active: 1, liveObjs: 0, opt0: 1 });
});

test('switchOption restores each option\'s own drawing', async () => {
  const r = await page.evaluate(() => {
    P.objects.push({ t:'gutter', id: uid(), pts:[{x:0,y:0},{x:100,y:0}], lengths:['10'], caps:[true,true] });
    refreshAll(); addOption('blank'); switchOption(0);
    return { active: activeOpt, objs: P.objects.length };
  });
  assert.deepEqual(r, { active: 0, objs: 1 });
});

test('addOption("dup") deep-copies: mutating the duplicate does not touch the source', async () => {
  const r = await page.evaluate(() => {
    P.objects.push({ t:'gutter', id: uid(), pts:[{x:0,y:0},{x:100,y:0}], lengths:['10'], caps:[true,true] });
    refreshAll(); addOption('dup');
    P.objects[0].lengths[0] = '999';               // mutate the dup (now active)
    return { dup: P.objects[0].lengths[0], src: OPTIONS[0].objects[0].lengths[0] };
  });
  assert.equal(r.dup, '999');
  assert.equal(r.src, '10');
});

test('deleteOption removes an option and keeps a valid active index', async () => {
  const r = await page.evaluate(() => {
    addOption('blank'); addOption('blank');
    const before = OPTIONS.length; deleteOption(1);
    return { before, after: OPTIONS.length, active: activeOpt };
  });
  assert.equal(r.after, r.before - 1);
  assert.ok(r.active >= 0 && r.active < r.after);
});

// ---------- undo / redo ----------
test('KNOWN BUG — one Undo does not remove a freshly drawn run (spurious history from the auto-opened keypad)', async () => {
  // Drawing auto-opens the segment-length keypad; commitEditor() records history even with no
  // change, so a single draw produces TWO undo steps. Refactor should make one draw = one step.
  const c = await canvasCenterWorld(page);
  await page.evaluate(() => { seedHistory(); });
  await drawGutter(page, [[c.x, c.y], [c.x + 120, c.y]]);   // draws + commits the empty keypad
  const afterOneUndo = await page.evaluate(() => { const before = history.length; undo(); return { hist: before, objs: P.objects.length }; });
  assert.ok(afterOneUndo.hist >= 3, 'seed + run + spurious keypad-commit = ≥3 history entries');
  assert.equal(afterOneUndo.objs, 1, 'PINNED: run still present after a single undo');
  // second undo removes it
  const afterTwo = await page.evaluate(() => { undo(); return P.objects.length; });
  assert.equal(afterTwo, 0);
});

test('redo restores an undone run', async () => {
  const c = await canvasCenterWorld(page);
  await page.evaluate(() => { seedHistory(); });
  await drawGutter(page, [[c.x, c.y], [c.x + 120, c.y]]);
  const n = await page.evaluate(() => { undo(); undo(); redo(); redo(); return P.objects.length; });
  assert.equal(n, 1);
});

// ---------- state-aliasing invariant ----------
test('KNOWN BUG — undo desyncs the option-tab total from the live worksheet', async () => {
  // restore() replaces P.objects with a fresh clone but does not re-point OPTIONS[activeOpt],
  // so optionTotal (used by the tab label) reads the pre-undo array. Refactor with an explicit
  // store should keep these consistent.
  const c = await canvasCenterWorld(page);
  await page.evaluate(() => { seedHistory(); });
  await drawGutter(page, [[c.x, c.y], [c.x + 120, c.y]]);
  const pre = await page.evaluate(() => ({ aliased: OPTIONS[activeOpt].objects === P.objects }));
  assert.equal(pre.aliased, true, 'live P starts aliased to the active option');

  const post = await page.evaluate(() => {
    undo(); undo();                                        // back to empty
    return { aliased: OPTIONS[activeOpt].objects === P.objects, liveGrand: compute().grand, tabTotal: optionTotal(OPTIONS[activeOpt]) };
  });
  assert.equal(post.aliased, false, 'PINNED: undo breaks the alias');
  assert.equal(post.liveGrand, 0, 'live worksheet reflects the undo');
  assert.notEqual(post.tabTotal, post.liveGrand, 'PINNED: tab total is stale vs the live worksheet');

  // saving heals it (serialize → captureActive), so nothing wrong is persisted
  const healed = await page.evaluate(() => { serialize(); return OPTIONS[activeOpt].objects === P.objects; });
  assert.equal(healed, true, 'save re-syncs the option to live state');
});

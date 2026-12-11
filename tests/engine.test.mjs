// Characterization tests for the takeoff/pricing engine (compute, parseDS, geometry, rounding).
// These pin the CURRENT, verified-correct behavior of the shipping engine so a refactor that
// extracts it into a module can prove it did not change any number.

import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { launch, resetState } from './harness.mjs';

let ctx, page;
before(async () => { ctx = await launch(); page = ctx.page; });
after(async () => { await ctx.browser.close(); });
beforeEach(async () => { await resetState(page); });

const compute = (mut) => page.evaluate((body) => {
  // eslint-disable-next-line no-new-func
  new Function(body)();
  const r = compute();
  return { q: r.q, corners: r.corners, outlets: r.outlets, gutterFootage: r.gutterFootage,
    dsFootage: r.dsFootage, itemizedSub: r.itemizedSub, turnkey: r.turnkey, grand: r.grand,
    deposit: r.deposit, cardFee: r.cardFee, demoFeet: r.demoFeet, demoAmount: r.demoAmount,
    screenRows: r.screenRows, customRows: r.customRows, customTotal: r.customTotal };
}, mut);

// ---------- geometry: corners, miters, end caps ----------
test('closed rectangle → 4 strip miters, 0 end caps, 40 LF (6"K default)', async () => {
  const r = await compute(`
    P.objects.push({ t:'gutter', id: uid(),
      pts:[{x:0,y:0},{x:100,y:0},{x:100,y:100},{x:0,y:100},{x:0,y:0}],
      lengths:['10','10','10','10'], caps:[true,true] });`);
  assert.equal(r.corners, 4);
  assert.equal(r.q.strip, 4);
  assert.equal(r.q.endcap6, 0);      // closed loop → no caps
  assert.equal(r.q.gutter6, 40);
});

test('open L run → 1 corner, 2 end caps, 20 LF', async () => {
  const r = await compute(`
    P.objects.push({ t:'gutter', id: uid(), pts:[{x:0,y:0},{x:100,y:0},{x:100,y:100}],
      lengths:['10','10'], caps:[true,true] });`);
  assert.equal(r.corners, 1);
  assert.equal(r.q.endcap6, 2);
  assert.equal(r.q.gutter6, 20);
});

test('straight run → 0 corners, 2 end caps', async () => {
  const r = await compute(`
    P.objects.push({ t:'gutter', id: uid(), pts:[{x:0,y:0},{x:300,y:0}],
      lengths:['15'], caps:[true,true] });`);
  assert.equal(r.corners, 0);
  assert.equal(r.q.endcap6, 2);
});

test('shallow (~151°) corner is classified as a BAY miter, not strip', async () => {
  const r = await compute(`
    P.objects.push({ t:'gutter', id: uid(), pts:[{x:0,y:0},{x:100,y:0},{x:190,y:50}],
      lengths:['10','10'], caps:[true,true] });`);
  assert.equal(r.q.bay, 1);
  assert.equal(r.q.strip, 0);
});

// ---------- downspout notation + rounding ----------
test('parseDS variants (elbows / offsets / feet / always-1-outlet)', async () => {
  const ds = await page.evaluate(() => ({
    ab20: parseDS('AB 20'), blank: parseDS(''), a2b4: parseDS('A2B4 12.5'), num: parseDS('30'),
  }));
  assert.deepEqual([ds.ab20.elbows, ds.ab20.feet, ds.ab20.outlets], [2, 20, 1]);
  assert.deepEqual([ds.a2b4.elbows, ds.a2b4.offsets, ds.a2b4.feet], [2, 2, 12.5]);
  assert.deepEqual([ds.num.feet, ds.num.elbows], [30, 0]);
  // KNOWN BEHAVIOR (see plan §Bugs): a blank downspout still reports outlets:1.
  assert.equal(ds.blank.outlets, 1);
});

test('downspout: pipe rounds up to 10ft sections; adds outlet + elbows', async () => {
  const r = await compute(`
    P.objects.push({ t:'ds', id: uid(), x:50, y:50, notation:'AB 20', size:'3x4', color:null });`);
  assert.equal(r.q.ds3x4, 20);       // 20 → 20 (already a multiple of 10)
  assert.equal(r.q.outlet3x4, 1);
  assert.equal(r.q.elbow3x4, 2);
});

test('downspout: two drops of same size+color aggregate before 10ft rounding (22 → 30)', async () => {
  const r = await compute(`
    P.objects.push({ t:'ds', id: uid(), x:0, y:0, notation:'AB 12', size:'3x4' });
    P.objects.push({ t:'ds', id: uid(), x:9, y:9, notation:'A 10', size:'3x4' });`);
  assert.equal(r.q.ds3x4, 30);       // (12 + 10) → ceil to 30
  assert.equal(r.q.outlet3x4, 2);
  assert.equal(r.q.elbow3x4, 3);
});

// ---------- stroke tools: demo / screen / custom footage ----------
test('demo footage rounds up to whole ft; screen (EZ) rounds up to a multiple of 4', async () => {
  const r = await compute(`
    P.settings.feetPerSquare = 5;                 // 20px grid → pathFeet = px/4
    P.settings.demoRate = 2; P.settings.screenEzRate = 3;
    P.objects.push({ t:'demo', id: uid(), pts:[{x:0,y:0},{x:90,y:0}], color:'#f00', width:10 });
    P.objects.push({ t:'screen', id: uid(), pts:[{x:0,y:0},{x:50,y:0}], color:'#0f0', width:10, screenType:'ez' });`);
  assert.equal(r.demoFeet, 23);      // 22.5 → 23
  assert.equal(r.demoAmount, 46);
  assert.equal(r.screenRows[0].feet, 16);   // 12.5 → 16
});

test('custom "line" product bills feet × rate', async () => {
  const r = await compute(`
    P.settings.customProducts = [{ id:'c1', name:'Fascia Wrap', pricePerFoot:4, color:'#7a4fd6', mode:'line' }];
    P.objects.push({ t:'custom', id: uid(), productId:'c1', pts:[{x:0,y:0},{x:100,y:0}], lengths:['25'], color:'#7a4fd6' });`);
  assert.equal(r.customRows[0].feet, 25);
  assert.equal(r.customTotal, 100);
});

// ---------- pricing modes ----------
test('itemized vs flat vs card-fee/deposit produce the expected totals', async () => {
  const r = await page.evaluate(() => {
    P.objects.push({ t:'gutter', id: uid(), pts:[{x:0,y:0},{x:300,y:0}], lengths:['20'], caps:[true,true] });
    P.settings.pricingMode = 'itemized'; ensurePrices();
    const it = compute();                                   // 20*10.5 + 2 caps*10.5 = 231
    P.settings.pricingMode = 'flat'; P.settings.flatGutterRate = 9;
    const fl = compute();                                   // gutterFootage * 9
    P.settings.payMethod = 'card'; P.settings.cardFee = 3;
    const card = compute();
    return { it: it.turnkey, itSub: it.itemizedSub, flTurnkey: fl.turnkey, flFoot: fl.gutterFootage,
      cardGrand: card.grand, cardTurnkey: card.turnkey };
  });
  assert.equal(r.it, 231);
  assert.equal(r.it, r.itSub);
  assert.equal(r.flTurnkey, r.flFoot * 9);
  // card fee is 3% of turnkey added onto grand
  assert.ok(Math.abs(r.cardGrand - r.cardTurnkey * 1.03) < 0.001);
});

test('switching gutterType routes footage to the matching style line', async () => {
  const r = await page.evaluate(() => {
    P.objects.push({ t:'gutter', id: uid(), pts:[{x:0,y:0},{x:300,y:0}], lengths:['20'], caps:[true,true] });
    P.settings.gutterType = '5K'; ensurePrices();
    return compute().q;
  });
  assert.equal(r.gutter5, 20);
  assert.equal(r.gutter6, 0);
});

// ---------- robustness ----------
test('empty project computes 0 without throwing', async () => {
  const r = await compute(``);
  assert.equal(r.grand, 0);
  assert.equal(r.turnkey, 0);
});

test('a NaN unit price coerces to 0 (total stays finite)', async () => {
  const grand = await page.evaluate(() => {
    P.objects.push({ t:'gutter', id: uid(), pts:[{x:0,y:0},{x:100,y:0}], lengths:['10'], caps:[true,true] });
    ensurePrices(); P.settings.prices.gutter6 = NaN;
    return compute().grand;
  });
  assert.ok(Number.isFinite(grand));
});

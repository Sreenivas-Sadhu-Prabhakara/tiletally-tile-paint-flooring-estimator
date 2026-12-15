"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const T = require("../assets/estimator.js");

const M = (metres) => BigInt(Math.round(metres * 1000)); // metres -> mm, test input only
const P = (percent) => BigInt(Math.round(percent * 100)); // percent -> scaled

/* ---------------- integer arithmetic and rounding rules ---------------- */

test("ceilDiv rounds every purchasable unit up", () => {
  const cases = [
    [0n, 10n, 0n],      // nothing needed, nothing bought
    [1n, 10n, 1n],      // one piece over zero -> one unit
    [10n, 10n, 1n],     // exactly one unit's worth -> one unit, not two
    [11n, 10n, 2n],     // one piece over a unit -> two units
    [20n, 10n, 2n],
    [21n, 10n, 3n]
  ];
  for (const [a, b, want] of cases) assert.equal(T.ceilDiv(a, b), want, `${a}/${b}`);
  assert.equal(T.ceilDiv(5n, 0n), 0n, "zero divisor yields 0, never Infinity");
});

test("divRound rounds half away from zero", () => {
  assert.equal(T.divRound(5n, 2n), 3n);
  assert.equal(T.divRound(-5n, 2n), -3n);
  assert.equal(T.divRound(4n, 2n), 2n);
  assert.equal(T.divRound(1n, 3n), 0n);
  assert.equal(T.divRound(2n, 3n), 1n);
});

test("pctUp never rounds an allowance down", () => {
  assert.equal(T.pctUp(100n, P(10)), 10n);
  assert.equal(T.pctUp(101n, P(10)), 11n);   // 10.1 -> 11
  assert.equal(T.pctUp(1n, P(1)), 1n);       // 0.01 -> 1, an allowance is never zero
  assert.equal(T.pctUp(100n, 0n), 0n);       // unless the allowance itself is zero
});

test("feet convert to millimetres at 304.8 mm/ft", () => {
  assert.equal(T.ftx100ToMm(100n), 305n);     // 1 ft -> 304.8 -> 305
  assert.equal(T.ftx100ToMm(1000n), 3048n);   // 10 ft exactly
  assert.equal(T.ftx100ToMm(1200n), 3658n);   // 12 ft -> 3657.6 -> 3658
});

/* ---------------- geometry: the grid the tiles actually land on ---------------- */

test("a room that is a whole multiple of the tile has no cut tiles", () => {
  // 3.6 m x 2.4 m floor, 600 mm tiles, no joint: 6 x 4 tiles, nothing to cut.
  const g = T.tileGrid(M(3.6), M(2.4), 600n, 600n, 0n);
  assert.equal(g.across, 6n);
  assert.equal(g.down, 4n);
  assert.equal(g.gridTiles, 24n);
  assert.equal(g.fullTiles, 24n);
  assert.equal(g.wholeMultiple, true);
  assert.equal(T.cutTileCount(g, "straight"), 0n);
});

test("a room that is NOT a whole multiple needs a cut row and a cut column", () => {
  // 4.0 m x 3.1 m, 600 mm tiles: 7 across (4000/600 = 6.67), 6 down (3100/600 = 5.17)
  const g = T.tileGrid(M(4.0), M(3.1), 600n, 600n, 0n);
  assert.equal(g.across, 7n);
  assert.equal(g.down, 6n);
  assert.equal(g.fullAcross, 6n);
  assert.equal(g.fullDown, 5n);
  assert.equal(g.gridTiles, 42n);
  assert.equal(g.fullTiles, 30n);
  assert.equal(g.cutColumn, true);
  assert.equal(g.cutRow, true);
  assert.equal(g.wholeMultiple, false);
  assert.equal(T.cutTileCount(g, "straight"), 12n);
});

test("the joint widens the pitch and can add a row", () => {
  // 3.6 m with a 2 mm joint: pitch 602, 3600/602 = 5.98 -> 6 across, last one cut.
  const g = T.tileGrid(M(3.6), M(3.6), 600n, 600n, 2n);
  assert.equal(g.pitchLengthMm, 602n);
  assert.equal(g.across, 6n);
  assert.equal(g.fullAcross, 5n);
  assert.equal(g.cutColumn, true);
});

/* ---------------- lay pattern drives cut waste ---------------- */

test("pattern changes the cut-tile count: diagonal cuts every tile on a wall", () => {
  const g = T.tileGrid(M(4.0), M(3.0), 600n, 600n, 0n); // 7 x 5 grid
  assert.equal(g.gridTiles, 35n);
  // straight/offset: only the far edges, where the room is not a whole multiple
  assert.equal(T.cutTileCount(g, "straight"), 35n - 30n);
  assert.equal(T.cutTileCount(g, "offset"), 5n);
  // diagonal: the whole perimeter band, interior = (7-2) x (5-2) = 15
  assert.equal(T.cutTileCount(g, "diagonal"), 35n - 15n);
});

test("diagonal in a small room wastes far more than straight in a large one", () => {
  const small = T.tileGrid(M(2.0), M(2.0), 600n, 600n, 0n);
  const large = T.tileGrid(M(8.0), M(6.0), 600n, 600n, 0n);
  const smallBase = T.ceilDiv(M(2.0) * M(2.0), 600n * 600n);
  const largeBase = T.ceilDiv(M(8.0) * M(6.0), 600n * 600n);

  const smallDiag = T.suggestWastage({ grid: small, baseTiles: smallBase, patternKey: "diagonal" });
  const smallStr = T.suggestWastage({ grid: small, baseTiles: smallBase, patternKey: "straight" });
  const largeDiag = T.suggestWastage({ grid: large, baseTiles: largeBase, patternKey: "diagonal" });
  const largeStr = T.suggestWastage({ grid: large, baseTiles: largeBase, patternKey: "straight" });

  assert.ok(smallDiag.pct > smallStr.pct, "diagonal beats straight in the same room");
  assert.ok(largeDiag.pct > largeStr.pct, "and in a large room too");
  assert.ok(smallDiag.pct > largeDiag.pct, "a small room wastes more than a large one, same pattern");
  // no single percentage covers all four
  const all = new Set([smallDiag.pct, smallStr.pct, largeDiag.pct, largeStr.pct].map(String));
  assert.equal(all.size, 4);
});

test("suggested wastage is breakage only when nothing has to be cut", () => {
  const g = T.tileGrid(M(3.6), M(2.4), 600n, 600n, 0n); // whole multiple
  const base = T.ceilDiv(M(3.6) * M(2.4), 600n * 600n);
  assert.equal(base, 24n);
  const s = T.suggestWastage({ grid: g, baseTiles: base, patternKey: "straight", breakagePct: P(3) });
  assert.equal(s.cutTiles, 0n);
  assert.equal(s.cutWasteTiles, 0n);
  assert.equal(s.breakageTiles, 1n);        // ceil(24 x 3%) = ceil(0.72) = 1
  assert.equal(s.pct, T.ceilDiv(1n * T.HUNDRED_PCT, 24n)); // 4.17%
});

test("wastage ingredients add up and the allowances are editable", () => {
  const g = T.tileGrid(M(4.0), M(3.0), 600n, 600n, 0n);
  const base = T.ceilDiv(M(4.0) * M(3.0), 600n * 600n); // ceil(12 m2 / 0.36) = 34
  assert.equal(base, 34n);
  const s = T.suggestWastage({ grid: g, baseTiles: base, patternKey: "diagonal" });
  assert.equal(s.cutTiles, 20n);
  assert.equal(s.cutLossPct, P(40));          // the shipped default for a 45 degree lay
  assert.equal(s.cutWasteTiles, 8n);          // ceil(20 x 40%)
  assert.equal(s.breakageTiles, 2n);          // ceil(34 x 3%) = ceil(1.02)
  assert.equal(s.extraTiles, 10n);
  // overriding the allowance changes the answer: that is the point of it being editable
  const s2 = T.suggestWastage({ grid: g, baseTiles: base, patternKey: "diagonal", cutLossPct: P(10), breakagePct: 0n });
  assert.equal(s2.cutWasteTiles, 2n);
  assert.equal(s2.extraTiles, 2n);
  assert.ok(s2.pct < s.pct);
});

test("unknown pattern is refused, not silently treated as straight", () => {
  const g = T.tileGrid(M(4.0), M(3.0), 600n, 600n, 0n);
  assert.equal(T.suggestWastage({ grid: g, baseTiles: 34n, patternKey: "herringbone" }), null);
});

/* ---------------- tiles: whole boxes only ---------------- */

const order = (over) => T.tileOrder(Object.assign({
  areaMm2: M(4.0) * M(3.0), tileLengthMm: 600n, tileWidthMm: 600n,
  wastagePct: P(10), perBox: 4n
}, over));

test("tiles round up to whole boxes at every boundary", () => {
  // Exactly one box's worth: 4 tiles needed, 4 per box -> 1 box, no surplus.
  const exact = order({ areaMm2: 4n * 600n * 600n, wastagePct: 0n });
  assert.equal(exact.baseTiles, 4n);
  assert.equal(exact.neededTiles, 4n);
  assert.equal(exact.boxes, 1n);
  assert.equal(exact.surplusTiles, 0n);

  // One piece over a box: 5 needed -> 2 boxes, 3 spare.
  const overByOne = order({ areaMm2: 5n * 600n * 600n, wastagePct: 0n });
  assert.equal(overByOne.neededTiles, 5n);
  assert.equal(overByOne.boxes, 2n);
  assert.equal(overByOne.suppliedTiles, 8n);
  assert.equal(overByOne.surplusTiles, 3n);

  // Zero area: refused, and no boxes.
  const none = order({ areaMm2: 0n });
  assert.equal(none.boxes, undefined);
  assert.match(none.problems[0], /greater than zero/);
});

test("a part tile still costs a whole tile", () => {
  // 1 m2 of 600 mm tile = 2.78 tiles -> 3.
  const o = order({ areaMm2: T.MM2_PER_M2, wastagePct: 0n, perBox: 10n });
  assert.equal(o.baseTiles, 3n);
  assert.equal(o.boxes, 1n);
});

test("tile size of zero or negative is refused with a reason", () => {
  for (const bad of [{ tileLengthMm: 0n }, { tileWidthMm: 0n }, { tileLengthMm: -600n }]) {
    const o = order(bad);
    assert.equal(o.boxes, undefined, "no count is produced");
    assert.match(o.problems[0], /greater than zero in both directions/);
  }
});

test("no pieces-per-box reports it instead of guessing a box size", () => {
  const o = order({ perBox: null });
  assert.equal(o.boxes, null);
  assert.equal(o.neededTiles > 0n, true, "pieces are still reported");
  assert.match(o.problems[0], /No pieces-per-box entered/);
});

/* ---------------- dye lot ---------------- */

test("dye-lot advice is tied to the computed surplus", () => {
  const hundredTiles = 100n * 600n * 600n;

  // Needed lands exactly on a whole box: zero spare, the worst case to warn about.
  const none = order({ areaMm2: hundredTiles, wastagePct: 0n, perBox: 20n });
  assert.equal(none.neededTiles, 100n);
  assert.equal(none.boxes, 5n);
  assert.equal(none.surplusTiles, 0n);
  assert.equal(T.dyeLotAdvice(none).level, "none");

  // Box rounding leaves 4 spare but 5% of a 100-tile job is 5: enough to finish,
  // not enough to keep back from this lot.
  const thin = order({ areaMm2: hundredTiles, wastagePct: 0n, perBox: 8n });
  assert.equal(thin.boxes, 13n);
  assert.equal(thin.surplusTiles, 4n);
  const d = T.dyeLotAdvice(thin);
  assert.equal(d.wantSpareTiles, 5n);
  assert.equal(d.level, "thin");
  assert.equal(d.shortfallTiles, 1n);
  assert.equal(d.extraBoxesForSpare, 1n);

  // A big box leaves real attic stock.
  const ok = order({ areaMm2: hundredTiles, wastagePct: 0n, perBox: 30n });
  assert.equal(ok.boxes, 4n);
  assert.equal(ok.surplusTiles, 20n);
  assert.equal(T.dyeLotAdvice(ok).level, "ok");

  // Small job: the floor of two pieces applies, 5% of 10 tiles would be only 1.
  const tiny = order({ areaMm2: 10n * 600n * 600n, wastagePct: 0n, perBox: 11n });
  assert.equal(tiny.surplusTiles, 1n);
  assert.equal(T.dyeLotAdvice(tiny).wantSpareTiles, 2n);
  assert.equal(T.dyeLotAdvice(tiny).level, "thin");

  assert.equal(T.dyeLotAdvice({ boxes: null }), null);
});

/* ---------------- paint ---------------- */

test("openings are deducted from the wall area", () => {
  // 4 x 3 m room, 3 m walls: perimeter 14 m x 3 m = 42 m2.
  const w = T.wallArea({
    roomLengthMm: M(4), roomWidthMm: M(3), wallHeightMm: M(3), includeCeiling: false,
    openings: [
      { count: 1n, widthMm: 900n, heightMm: 2100n },     // door   1.89 m2
      { count: 2n, widthMm: 1200n, heightMm: 1200n }     // windows 2.88 m2
    ]
  });
  assert.equal(w.grossWallMm2, 42n * T.MM2_PER_M2);
  assert.equal(w.ceilingMm2, 0n);
  assert.equal(w.openingsMm2, 900n * 2100n + 2n * 1200n * 1200n);
  assert.equal(w.netMm2, 42n * T.MM2_PER_M2 - 4770000n);
  assert.equal(w.problems.length, 0);
});

test("the ceiling is added only when asked for", () => {
  const w = T.wallArea({
    roomLengthMm: M(4), roomWidthMm: M(3), wallHeightMm: M(3),
    includeCeiling: true, openings: []
  });
  assert.equal(w.ceilingMm2, 12n * T.MM2_PER_M2);
  assert.equal(w.netMm2, 54n * T.MM2_PER_M2);
});

test("openings larger than the wall are flagged, not returned as a negative area", () => {
  const w = T.wallArea({
    roomLengthMm: M(2), roomWidthMm: M(2), wallHeightMm: M(1),
    includeCeiling: false, openings: [{ count: 1n, widthMm: M(10), heightMm: M(10) }]
  });
  assert.equal(w.netMm2, 0n);
  assert.match(w.problems[0], /as large as the surface to paint/);
});

test("paint litres scale with coats and round up to whole tins", () => {
  // 42 m2 at 11 m2/L = 3.818 L per coat; two coats = 7.636 L.
  const p = T.paintEstimate({
    areaMm2: 42n * T.MM2_PER_M2, coats: 2n, covM2PerLx1000: 11000n, tinMl: 4000n
  });
  assert.equal(p.mlPerCoat, 3819n);       // ceil(42e6 / 11000)
  assert.equal(p.mlTotal, 7638n);
  assert.equal(p.tins, 2n);               // ceil(7.638 / 4) -> 2 tins of 4 L
  assert.equal(p.suppliedMl, 8000n);
  assert.equal(p.surplusMl, 362n);
  assert.equal(p.problems.length, 0);

  const onecoat = T.paintEstimate({
    areaMm2: 42n * T.MM2_PER_M2, coats: 1n, covM2PerLx1000: 11000n, tinMl: 4000n
  });
  assert.equal(onecoat.mlTotal, 3819n);
  assert.equal(onecoat.tins, 1n);
});

test("tins round up at the boundary", () => {
  const cov = 10000n;                        // 10 m2/L
  const exact = T.paintEstimate({ areaMm2: 40n * T.MM2_PER_M2, coats: 1n, covM2PerLx1000: cov, tinMl: 4000n });
  assert.equal(exact.mlTotal, 4000n);        // exactly one tin
  assert.equal(exact.tins, 1n);
  assert.equal(exact.surplusMl, 0n);

  const overByOne = T.paintEstimate({ areaMm2: 40n * T.MM2_PER_M2 + 10000n, coats: 1n, covM2PerLx1000: cov, tinMl: 4000n });
  assert.equal(overByOne.mlTotal, 4001n);    // one millilitre over
  assert.equal(overByOne.tins, 2n);          // still a second tin
});

test("no coverage entered reports it loudly and returns no litres", () => {
  const p = T.paintEstimate({ areaMm2: 42n * T.MM2_PER_M2, coats: 2n, covM2PerLx1000: null, tinMl: 4000n });
  assert.equal(p.mlTotal, null);
  assert.equal(p.tins, null);
  assert.match(p.problems[0], /No coverage figure entered/);
  // and a zero or negative figure is refused rather than dividing by zero
  for (const bad of [0n, -5n]) {
    const q = T.paintEstimate({ areaMm2: 42n * T.MM2_PER_M2, coats: 2n, covM2PerLx1000: bad, tinMl: 4000n });
    assert.equal(q.mlTotal, null);
    assert.match(q.problems[0], /greater than zero/);
  }
});

test("coverage without a tin size still gives litres but no tin count", () => {
  const p = T.paintEstimate({ areaMm2: 42n * T.MM2_PER_M2, coats: 2n, covM2PerLx1000: 11000n, tinMl: null });
  assert.equal(p.mlTotal, 7638n);
  assert.equal(p.tins, null);
  assert.match(p.problems[0], /No tin size entered/);
});

/* ---------------- adhesive and grout ---------------- */

test("bagged goods round up to whole bags", () => {
  // 12 m2 at 4.5 kg/m2 = 54 kg; 20 kg bags -> 3 bags.
  const a = T.bagged({ what: "adhesive", areaMm2: 12n * T.MM2_PER_M2, gPerM2: 4500n, bagG: 20000n });
  assert.equal(a.grams, 54000n);
  assert.equal(a.bags, 3n);
  assert.equal(a.surplusG, 6000n);

  // Exactly three bags' worth, then one gram over.
  const exact = T.bagged({ what: "adhesive", areaMm2: 12n * T.MM2_PER_M2, gPerM2: 5000n, bagG: 20000n });
  assert.equal(exact.grams, 60000n);
  assert.equal(exact.bags, 3n);
  assert.equal(exact.surplusG, 0n);
  const over = T.bagged({ what: "adhesive", areaMm2: 12n * T.MM2_PER_M2 + 1000000n, gPerM2: 5000n, bagG: 20000n });
  assert.equal(over.grams, 65000n);
  assert.equal(over.bags, 4n);
});

test("no consumption figure reports it instead of assuming one", () => {
  const a = T.bagged({ what: "adhesive", areaMm2: 12n * T.MM2_PER_M2, gPerM2: null, bagG: 20000n });
  assert.equal(a.grams, null);
  assert.equal(a.bags, null);
  assert.match(a.problems[0], /No adhesive consumption entered/);

  const g = T.bagged({ what: "grout", areaMm2: 12n * T.MM2_PER_M2, gPerM2: 500n, bagG: null });
  assert.equal(g.grams, 6000n);
  assert.equal(g.bags, null);
  assert.match(g.problems[0], /No grout bag size entered/);
});

/* ---------------- skirting ---------------- */

test("skirting runs the perimeter less the doors and is cut from whole tiles", () => {
  // 4 x 3 m: perimeter 14 m, less a 0.9 m door = 13.1 m.
  const s = T.skirting({
    roomLengthMm: M(4), roomWidthMm: M(3), deductMm: 900n,
    heightMm: 100n, tileLengthMm: 600n, tileWidthMm: 600n
  });
  assert.equal(s.runMm, 13100n);
  assert.equal(s.pieces, 22n);          // ceil(13100 / 600)
  assert.equal(s.stripsPerTile, 6n);    // 600 / 100
  assert.equal(s.tiles, 4n);            // ceil(22 / 6)
  assert.equal(s.problems.length, 0);
});

test("skirting tiles are folded into the box count, not ordered separately", () => {
  // Skirting comes off the same tile, so it must come off the same dye lot: it is
  // added before the boxes are rounded, never listed as a separate later purchase.
  const base = {
    roomLengthMm: M(4), roomWidthMm: M(3),
    tileOn: true, tileLengthMm: 600n, tileWidthMm: 600n, jointMm: 0n,
    patternKey: "straight", wastageMode: "suggested", customWastagePct: 0n,
    cutLossPct: null, breakagePct: null, perBox: 4n,
    adhesiveGPerM2: null, adhesiveBagG: null, groutGPerM2: null, groutBagG: null,
    paintOn: false, skirtingOn: false, skirtingHeightMm: 100n, skirtingDeductMm: 900n
  };
  const without = T.estimate(base);
  const withSk = T.estimate(Object.assign({}, base, { skirtingOn: true }));

  assert.equal(without.tile.extraTiles, 0n);
  assert.equal(withSk.skirting.tiles, 4n);
  assert.equal(withSk.tile.extraTiles, 4n);
  assert.equal(withSk.tile.neededTiles, without.tile.neededTiles + 4n);
  assert.ok(withSk.tile.boxes > without.tile.boxes, "the extra tiles reach the box count");
  // and the wastage percentage is still applied to the floor only, not to the skirting
  assert.equal(withSk.tile.wastageTiles, without.tile.wastageTiles);
});

test("skirting taller than the tile is refused", () => {
  const s = T.skirting({
    roomLengthMm: M(4), roomWidthMm: M(3), deductMm: 0n,
    heightMm: 700n, tileLengthMm: 600n, tileWidthMm: 600n
  });
  assert.equal(s.stripsPerTile, 0n);
  assert.equal(s.tiles, null);
  assert.match(s.problems[0], /no strip can be cut/);
});

test("doors wider than the perimeter are refused", () => {
  const s = T.skirting({
    roomLengthMm: M(4), roomWidthMm: M(3), deductMm: M(20),
    heightMm: 100n, tileLengthMm: 600n, tileWidthMm: 600n
  });
  assert.equal(s.runMm, 0n);
  assert.match(s.problems[0], /whole wall perimeter/);
});

/* ---------------- money ---------------- */

test("quote amounts are exact integer minor units", () => {
  const q = T.quoteTotal([
    { label: "Tiles", qty: 10n, rateMinor: 89950n },        // 10 boxes at Rs 899.50
    { label: "Adhesive", qty: 3n, rateMinor: 45000n },      // 3 bags at Rs 450.00
    { label: "Grout", qty: 1n, rateMinor: 32575n }          // 1 bag at Rs 325.75
  ]);
  assert.equal(q.totalMinor, 899500n + 135000n + 32575n);
  assert.equal(q.pricedLines, 3);
  assert.equal(q.unpricedLines, 0);
  assert.equal(T.formatMoney(q.totalMinor, "INR"), "₹10,670.75");
  assert.equal(T.formatMoney(q.totalMinor, "PHP"), "₱10,670.75");
});

test("an unpriced line is counted, not silently dropped from the total", () => {
  const q = T.quoteTotal([
    { label: "Tiles", qty: 10n, rateMinor: 89950n },
    { label: "Adhesive", qty: 3n, rateMinor: null },
    { label: "Nothing needed", qty: 0n, rateMinor: 45000n }
  ]);
  assert.equal(q.totalMinor, 899500n);
  assert.equal(q.pricedLines, 1);
  assert.equal(q.unpricedLines, 1);
});

test("money formatting groups INR the Indian way and PHP the western way", () => {
  assert.equal(T.formatMoney(1500000n, "INR"), "₹15,000.00");
  assert.equal(T.formatMoney(15000000n, "INR"), "₹1,50,000.00");
  assert.equal(T.formatMoney(15000000n, "PHP"), "₱150,000.00");
  assert.equal(T.formatMoney(0n, "INR"), "₹0.00");
  assert.equal(T.formatMoney(-12345n, "INR"), "-₹123.45");
});

/* ---------------- units shown explicitly ---------------- */

test("areas are reported in both m2 and ft2", () => {
  const twelve = 12n * T.MM2_PER_M2;
  assert.equal(T.fmtArea(twelve), "12.00 m²");
  assert.equal(T.fmtAreaSqft(twelve), "129.17 ft²");   // 12 / 0.09290304
  assert.equal(T.fmtLitres(7638n), "7.64 L");
  assert.equal(T.fmtKg(54000n), "54.00 kg");
  assert.equal(T.fmtPct(1250n), "12.5%");
  assert.equal(T.fmtPct(1000n), "10%");
  assert.equal(T.fmtPct(1234n), "12.34%");
});

/* ---------------- end to end ---------------- */

test("the worked example in the README holds", () => {
  // 4.0 x 3.0 m living room, 600 x 600 tile on a 2 mm joint, diagonal lay,
  // 4 pieces per box; walls 3 m with one door and two windows, 2 coats at 11 m2/L.
  const r = T.estimate({
    roomLengthMm: M(4), roomWidthMm: M(3),
    tileOn: true, tileLengthMm: 600n, tileWidthMm: 600n, jointMm: 2n,
    patternKey: "diagonal", wastageMode: "suggested", customWastagePct: 0n,
    cutLossPct: null, breakagePct: null, perBox: 4n,
    adhesiveGPerM2: 4500n, adhesiveBagG: 20000n,
    groutGPerM2: 500n, groutBagG: 5000n,
    skirtingOn: true, skirtingHeightMm: 100n, skirtingDeductMm: 900n,
    paintOn: true, wallHeightMm: M(3), includeCeiling: false, coats: 2n,
    covM2PerLx1000: 11000n, tinMl: 4000n,
    openings: [
      { count: 1n, widthMm: 900n, heightMm: 2100n },
      { count: 2n, widthMm: 1200n, heightMm: 1200n }
    ]
  });

  assert.equal(r.problems.length, 0);
  assert.equal(r.areas.floorMm2, 12n * T.MM2_PER_M2);
  assert.equal(r.areas.perimeterMm, 14000n);

  // grid on a 602 mm pitch: ceil(4000/602)=7 across, ceil(3000/602)=5 down
  assert.equal(r.grid.across, 7n);
  assert.equal(r.grid.down, 5n);
  assert.equal(r.wastage.cutTiles, 35n - 15n);
  assert.equal(r.tile.baseTiles, 34n);
  assert.equal(r.wastage.usedPct, r.wastage.pct);
  assert.equal(r.skirting.pieces, 22n);
  assert.equal(r.skirting.tiles, 4n);
  assert.equal(r.tile.extraTiles, 4n, "skirting tiles ride along in the same order");
  assert.equal(r.tile.neededTiles, r.tile.baseTiles + r.tile.wastageTiles + 4n);
  assert.equal(r.tile.boxes, T.ceilDiv(r.tile.neededTiles, 4n));
  assert.equal(r.tile.suppliedTiles, r.tile.boxes * 4n);
  assert.ok(r.tile.surplusTiles >= 0n);
  assert.ok(r.dyeLot.level === "thin" || r.dyeLot.level === "ok" || r.dyeLot.level === "none");

  assert.equal(r.adhesive.grams, 54000n);
  assert.equal(r.adhesive.bags, 3n);
  assert.equal(r.grout.grams, 6000n);
  assert.equal(r.grout.bags, 2n);

  assert.equal(r.walls.netMm2, 42n * T.MM2_PER_M2 - 4770000n);
  assert.equal(r.paint.coats, 2n);
  assert.equal(r.paint.mlPerCoat, T.ceilDiv(r.walls.netMm2, 11000n));
  assert.equal(r.paint.mlTotal, r.paint.mlPerCoat * 2n);
  assert.equal(r.paint.tins, T.ceilDiv(r.paint.mlTotal, 4000n));
});

test("a custom wastage percent overrides the suggestion", () => {
  const base = {
    roomLengthMm: M(4), roomWidthMm: M(3),
    tileOn: true, tileLengthMm: 600n, tileWidthMm: 600n, jointMm: 0n,
    patternKey: "diagonal", cutLossPct: null, breakagePct: null, perBox: 4n,
    adhesiveGPerM2: null, adhesiveBagG: null, groutGPerM2: null, groutBagG: null,
    skirtingOn: false, paintOn: false
  };
  const suggested = T.estimate(Object.assign({}, base, { wastageMode: "suggested", customWastagePct: 0n }));
  const custom = T.estimate(Object.assign({}, base, { wastageMode: "custom", customWastagePct: P(5) }));
  assert.equal(custom.wastage.usedPct, P(5));
  assert.ok(custom.tile.neededTiles < suggested.tile.neededTiles);
  // and the adhesive/grout figures that were not entered are reported, not invented
  assert.equal(custom.adhesive.grams, null);
  assert.match(custom.adhesive.problems[0], /No adhesive consumption entered/);
});

test("a zero-size room is refused end to end", () => {
  const r = T.estimate({
    roomLengthMm: 0n, roomWidthMm: M(3),
    tileOn: true, tileLengthMm: 600n, tileWidthMm: 600n, jointMm: 0n,
    patternKey: "straight", wastageMode: "suggested", customWastagePct: 0n,
    cutLossPct: null, breakagePct: null, perBox: 4n,
    adhesiveGPerM2: null, adhesiveBagG: null, groutGPerM2: null, groutBagG: null,
    skirtingOn: false, paintOn: false
  });
  assert.match(r.problems[0], /greater than zero/);
  assert.equal(r.tile.boxes, undefined);
});

/* TileTally — tile, paint and flooring estimating logic. Pure: no DOM, no network.

   UNITS ARE PART OF THE MODEL. Every numeric field name carries its unit and every
   value is a BigInt, so there is no binary-float arithmetic anywhere:
     ...Mm      integer millimetres            ...Mm2  integer square millimetres
     ...Ml      integer millilitres            ...G    integer grams
     ...Minor   integer paise / centavos       ...Pct  percent x 100 (12.50% = 1250n)
     covM2PerLx1000  coverage in m2 per litre x 1000 (11.000 m2/L = 11000n)
     gPerM2          consumption in grams per square metre (3.5 kg/m2 = 3500n)

   ROUNDING RULES (all stated in the UI too):
     - purchasable units (boxes, tins, bags, tiles, strips) always round UP (ceilDiv):
       you cannot buy a third of a box.
     - unit conversion (feet to millimetres) rounds half away from zero (divRound).
     - money amounts are qty x unit rate, both integers, so they are exact.

   Coverage, adhesive and grout consumption are BRAND DATASHEET values. This file
   ships none of them. A missing figure yields a problem, never a default.

   Works as a browser global (window.TileTally) and a CommonJS module. */
(function (root) {
  "use strict";

  var PCT = 100n;                 // percent scale: 1% = 100n
  var HUNDRED_PCT = 100n * PCT;   // 100.00%
  var MM2_PER_M2 = 1000000n;
  var MM_PER_FT_x1000 = 304800n;  // 1 ft = 304.8 mm exactly
  var MAX_MM = 1000000n;          // 1 km: beyond any room; guards absurd input

  /* ---------- integer arithmetic ---------- */

  // Ceiling division for non-negative a, positive b. Used for every purchasable unit.
  function ceilDiv(a, b) {
    if (b <= 0n) return 0n;
    return (a + b - 1n) / b;
  }

  // Half away from zero. Used for unit conversion, never for a purchasable count.
  function divRound(a, b) {
    if (b === 0n) return 0n;
    var neg = (a < 0n) !== (b < 0n);
    var x = a < 0n ? -a : a;
    var y = b < 0n ? -b : b;
    var q = (2n * x + y) / (2n * y);
    return neg ? -q : q;
  }

  // ceil(x * pct%) — a quantity allowance never rounds down.
  function pctUp(x, pctScaled) {
    return ceilDiv(x * pctScaled, HUNDRED_PCT);
  }

  function ftx100ToMm(ftHundredths) {
    return divRound(ftHundredths * MM_PER_FT_x1000, 100n * 1000n);
  }

  /* ---------- lay patterns ----------
     cutLossPct is the share of each CUT tile that cannot be re-used elsewhere in the
     room. These are trade allowances, not datasheet values: every one is editable in
     the UI and printed on the quote with that caveat. They are deliberately on the
     conservative side, because under-ordering forces a top-up from a different dye
     lot, which costs far more than a few surplus tiles. */
  var PATTERNS = {
    straight: {
      key: "straight", label: "Straight / stack bond", cutLossPct: 1000n,
      note: "Cuts fall on two edges only; an offcut often fits the opposite edge."
    },
    offset: {
      key: "offset", label: "Offset / brick bond", cutLossPct: 2000n,
      note: "Every row starts with a part tile, so fewer offcuts pair up."
    },
    diagonal: {
      key: "diagonal", label: "Diagonal 45°", cutLossPct: 4000n,
      note: "Every tile touching a wall is cut on the diagonal; triangular offcuts rarely pair."
    }
  };

  function patternOf(key) {
    return Object.prototype.hasOwnProperty.call(PATTERNS, key) ? PATTERNS[key] : null;
  }

  /* ---------- geometry ---------- */

  function rectAreaMm2(lengthMm, widthMm) {
    return lengthMm * widthMm;
  }

  function perimeterMm(lengthMm, widthMm) {
    return 2n * (lengthMm + widthMm);
  }

  // How the tiles actually land in the room. pitch = tile + joint, so a 600 mm tile
  // on a 2 mm joint repeats every 602 mm.
  function tileGrid(roomLengthMm, roomWidthMm, tileLengthMm, tileWidthMm, jointMm) {
    var pitchL = tileLengthMm + jointMm;
    var pitchW = tileWidthMm + jointMm;
    var across = ceilDiv(roomLengthMm, pitchL);
    var down = ceilDiv(roomWidthMm, pitchW);
    var fullAcross = roomLengthMm / pitchL;
    var fullDown = roomWidthMm / pitchW;
    return {
      pitchLengthMm: pitchL,
      pitchWidthMm: pitchW,
      across: across,
      down: down,
      gridTiles: across * down,
      fullAcross: fullAcross,
      fullDown: fullDown,
      fullTiles: fullAcross * fullDown,
      cutColumn: roomLengthMm % pitchL !== 0n,
      cutRow: roomWidthMm % pitchW !== 0n,
      wholeMultiple: roomLengthMm % pitchL === 0n && roomWidthMm % pitchW === 0n
    };
  }

  // Tiles that have to be cut, by pattern. Straight and offset cut only the far edges
  // (none at all when the room is a whole multiple of the pitch); a 45 degree lay cuts
  // every tile that touches a wall, which is why a small room hurts so much.
  function cutTileCount(grid, patternKey) {
    if (patternKey === "diagonal") {
      var inAcross = grid.across > 2n ? grid.across - 2n : 0n;
      var inDown = grid.down > 2n ? grid.down - 2n : 0n;
      return grid.gridTiles - inAcross * inDown;
    }
    return grid.gridTiles - grid.fullTiles;
  }

  /* ---------- wastage ----------
     Returns the SUGGESTED wastage percent, derived from the room's own geometry, with
     every ingredient exposed so the counter staff can justify it. */
  function suggestWastage(opts) {
    var pattern = patternOf(opts.patternKey);
    if (!pattern) return null;
    var cutLossPct = opts.cutLossPct === undefined || opts.cutLossPct === null
      ? pattern.cutLossPct : opts.cutLossPct;
    var breakagePct = opts.breakagePct === undefined || opts.breakagePct === null
      ? 300n : opts.breakagePct;
    var baseTiles = opts.baseTiles;
    var cutTiles = cutTileCount(opts.grid, pattern.key);
    var cutWasteTiles = pctUp(cutTiles, cutLossPct);
    var breakageTiles = pctUp(baseTiles, breakagePct);
    var extraTiles = cutWasteTiles + breakageTiles;
    var pct = baseTiles > 0n ? ceilDiv(extraTiles * HUNDRED_PCT, baseTiles) : 0n;
    return {
      patternKey: pattern.key,
      patternLabel: pattern.label,
      patternNote: pattern.note,
      cutLossPct: cutLossPct,
      breakagePct: breakagePct,
      gridTiles: opts.grid.gridTiles,
      cutTiles: cutTiles,
      cutWasteTiles: cutWasteTiles,
      breakageTiles: breakageTiles,
      extraTiles: extraTiles,
      baseTiles: baseTiles,
      pct: pct
    };
  }

  /* ---------- tiles ---------- */

  // areaMm2 is the surface to cover; tile area uses the NOMINAL tile size (joint
  // ignored), which orders slightly more tile than a joint-inclusive figure would.
  function tileOrder(opts) {
    var problems = [];
    var tileAreaMm2 = opts.tileLengthMm * opts.tileWidthMm;
    if (opts.tileLengthMm <= 0n || opts.tileWidthMm <= 0n) {
      problems.push("Tile size must be greater than zero in both directions — a tile " +
        fmtMm(opts.tileLengthMm) + " × " + fmtMm(opts.tileWidthMm) +
        " cannot cover any area, so no tile count can be worked out.");
      return { problems: problems, tileAreaMm2: 0n, baseTiles: 0n, neededTiles: 0n };
    }
    if (opts.areaMm2 <= 0n) {
      problems.push("Enter a room length and width greater than zero.");
      return { problems: problems, tileAreaMm2: tileAreaMm2, baseTiles: 0n, neededTiles: 0n };
    }
    var baseTiles = ceilDiv(opts.areaMm2, tileAreaMm2);
    var wastageTiles = pctUp(baseTiles, opts.wastagePct);
    // Skirting is cut from the same tile and MUST come off the same dye lot, so it is
    // added before the boxes are rounded, never ordered separately afterwards.
    var extraTiles = opts.extraTiles ? opts.extraTiles : 0n;
    var neededTiles = baseTiles + wastageTiles + extraTiles;

    var perBox = opts.perBox;
    var boxes = null, suppliedTiles = null, surplusTiles = null;
    if (perBox === null || perBox === undefined) {
      problems.push("No pieces-per-box entered — boxes cannot be worked out. " +
        "The piece count is printed on the carton; it changes with tile size and brand.");
    } else if (perBox <= 0n) {
      problems.push("Pieces per box must be greater than zero.");
    } else {
      boxes = ceilDiv(neededTiles, perBox);
      suppliedTiles = boxes * perBox;
      surplusTiles = suppliedTiles - neededTiles;
    }
    return {
      problems: problems,
      tileAreaMm2: tileAreaMm2,
      baseTiles: baseTiles,
      wastagePct: opts.wastagePct,
      wastageTiles: wastageTiles,
      extraTiles: extraTiles,
      neededTiles: neededTiles,
      perBox: perBox === undefined ? null : perBox,
      boxes: boxes,
      suppliedTiles: suppliedTiles,
      surplusTiles: surplusTiles,
      suppliedAreaMm2: suppliedTiles === null ? null : suppliedTiles * tileAreaMm2
    };
  }

  /* ---------- dye lot ----------
     The pain this tool exists for: tiles fired in different batches differ in shade.
     The whole job must come off one lot, ordered once, wastage included up front. */
  function dyeLotAdvice(order) {
    if (order.boxes === null || order.boxes === undefined) return null;
    // Attic stock: spare tiles kept back from THIS lot so a cracked tile can be
    // replaced years later without a top-up box that no longer matches. Two pieces
    // or 5% of the job, whichever is larger. Surplus here is only the box-rounding
    // remainder: the wastage allowance is consumed by cuts during the lay.
    var fivePct = pctUp(order.baseTiles, 500n);
    var wantSpare = fivePct > 2n ? fivePct : 2n;
    var level = order.surplusTiles <= 0n ? "none"
      : order.surplusTiles < wantSpare ? "thin" : "ok";
    return {
      boxes: order.boxes,
      surplusTiles: order.surplusTiles,
      wantSpareTiles: wantSpare,
      shortfallTiles: order.surplusTiles < wantSpare ? wantSpare - order.surplusTiles : 0n,
      extraBoxesForSpare: order.perBox > 0n && order.surplusTiles < wantSpare
        ? ceilDiv(wantSpare - order.surplusTiles, order.perBox) : 0n,
      level: level
    };
  }

  /* ---------- walls and openings (paint) ---------- */

  function openingsAreaMm2(openings) {
    var total = 0n;
    for (var i = 0; i < openings.length; i++) {
      var o = openings[i];
      var count = o.count < 0n ? 0n : o.count;
      var w = o.widthMm < 0n ? 0n : o.widthMm;
      var h = o.heightMm < 0n ? 0n : o.heightMm;
      total += count * w * h;
    }
    return total;
  }

  function wallArea(opts) {
    var problems = [];
    var grossMm2 = perimeterMm(opts.roomLengthMm, opts.roomWidthMm) * opts.wallHeightMm;
    var ceilingMm2 = opts.includeCeiling ? rectAreaMm2(opts.roomLengthMm, opts.roomWidthMm) : 0n;
    var openMm2 = openingsAreaMm2(opts.openings || []);
    var netMm2 = grossMm2 + ceilingMm2 - openMm2;
    if (netMm2 <= 0n) {
      problems.push("Openings (" + fmtArea(openMm2) + ") are as large as the surface to paint (" +
        fmtArea(grossMm2 + ceilingMm2) + ") — check the door and window sizes.");
      netMm2 = 0n;
    }
    return {
      problems: problems,
      grossWallMm2: grossMm2,
      ceilingMm2: ceilingMm2,
      openingsMm2: openMm2,
      netMm2: netMm2
    };
  }

  /* ---------- paint ----------
     millilitres = area(mm2) / (coverage m2/L x 1000). The two scale factors cancel
     exactly, so no float and no rounding creeps in before the tin count. */
  function paintEstimate(opts) {
    var problems = [];
    if (opts.covM2PerLx1000 === null || opts.covM2PerLx1000 === undefined) {
      problems.push("No coverage figure entered — paint cannot be worked out. " +
        "Spreading rate (m² per litre) is on the tin or the product datasheet and " +
        "differs by product, surface and number of coats.");
      return { problems: problems, coats: opts.coats, mlPerCoat: null, mlTotal: null, tins: null };
    }
    if (opts.covM2PerLx1000 <= 0n) {
      problems.push("Coverage must be greater than zero m² per litre.");
      return { problems: problems, coats: opts.coats, mlPerCoat: null, mlTotal: null, tins: null };
    }
    if (opts.coats <= 0n) {
      problems.push("Enter at least one coat.");
      return { problems: problems, coats: opts.coats, mlPerCoat: null, mlTotal: null, tins: null };
    }
    var mlPerCoat = ceilDiv(opts.areaMm2, opts.covM2PerLx1000);
    var mlTotal = mlPerCoat * opts.coats;
    var tins = null, suppliedMl = null, surplusMl = null;
    if (opts.tinMl === null || opts.tinMl === undefined) {
      problems.push("No tin size entered — litres are shown but the number of tins cannot be.");
    } else if (opts.tinMl <= 0n) {
      problems.push("Tin size must be greater than zero.");
    } else {
      tins = ceilDiv(mlTotal, opts.tinMl);
      suppliedMl = tins * opts.tinMl;
      surplusMl = suppliedMl - mlTotal;
    }
    return {
      problems: problems,
      areaMm2: opts.areaMm2,
      covM2PerLx1000: opts.covM2PerLx1000,
      coats: opts.coats,
      mlPerCoat: mlPerCoat,
      mlTotal: mlTotal,
      tinMl: opts.tinMl === undefined ? null : opts.tinMl,
      tins: tins,
      suppliedMl: suppliedMl,
      surplusMl: surplusMl
    };
  }

  /* ---------- bagged goods: adhesive, grout ---------- */

  function bagged(opts) {
    var problems = [];
    if (opts.gPerM2 === null || opts.gPerM2 === undefined) {
      problems.push("No " + opts.what + " consumption entered — quantity cannot be worked out. " +
        "The kg per m² figure is on the bag and depends on trowel notch, tile size and bed thickness.");
      return { problems: problems, grams: null, bags: null };
    }
    if (opts.gPerM2 <= 0n) {
      problems.push(opts.what.charAt(0).toUpperCase() + opts.what.slice(1) +
        " consumption must be greater than zero kg per m².");
      return { problems: problems, grams: null, bags: null };
    }
    var grams = ceilDiv(opts.areaMm2 * opts.gPerM2, MM2_PER_M2);
    var bags = null, suppliedG = null, surplusG = null;
    if (opts.bagG === null || opts.bagG === undefined) {
      problems.push("No " + opts.what + " bag size entered — weight is shown but the number of bags cannot be.");
    } else if (opts.bagG <= 0n) {
      problems.push(opts.what.charAt(0).toUpperCase() + opts.what.slice(1) + " bag size must be greater than zero.");
    } else {
      bags = ceilDiv(grams, opts.bagG);
      suppliedG = bags * opts.bagG;
      surplusG = suppliedG - grams;
    }
    return {
      problems: problems, what: opts.what, areaMm2: opts.areaMm2, gPerM2: opts.gPerM2,
      grams: grams, bagG: opts.bagG === undefined ? null : opts.bagG,
      bags: bags, suppliedG: suppliedG, surplusG: surplusG
    };
  }

  /* ---------- skirting ----------
     Strips cut from full tiles: a 600 x 600 tile at 100 mm height yields 6 strips of
     600 mm. Door widths come off the run. */
  function skirting(opts) {
    var problems = [];
    var runMm = perimeterMm(opts.roomLengthMm, opts.roomWidthMm) - opts.deductMm;
    if (runMm <= 0n) {
      problems.push("Door and gap widths (" + fmtMm(opts.deductMm) +
        ") take up the whole wall perimeter — check the figures.");
      return { problems: problems, runMm: 0n, pieces: 0n, tiles: null };
    }
    if (opts.heightMm <= 0n) {
      problems.push("Skirting height must be greater than zero.");
      return { problems: problems, runMm: runMm, pieces: 0n, tiles: null };
    }
    var pieces = ceilDiv(runMm, opts.tileLengthMm);
    var stripsPerTile = opts.tileWidthMm / opts.heightMm;   // whole strips only; kerf ignored
    var tiles = stripsPerTile > 0n ? ceilDiv(pieces, stripsPerTile) : null;
    if (stripsPerTile === 0n) {
      problems.push("Skirting height " + fmtMm(opts.heightMm) + " is taller than the tile (" +
        fmtMm(opts.tileWidthMm) + ") — no strip can be cut from it.");
    }
    return {
      problems: problems, runMm: runMm, pieceLengthMm: opts.tileLengthMm,
      pieces: pieces, heightMm: opts.heightMm, stripsPerTile: stripsPerTile, tiles: tiles
    };
  }

  /* ---------- money ----------
     Integer paise / centavos throughout. amount = qty x unit rate is exact: both are
     integers, so no rounding happens and none is hidden. */
  function quoteTotal(lines) {
    var total = 0n, priced = 0, unpriced = 0;
    for (var i = 0; i < lines.length; i++) {
      var l = lines[i];
      if (l.qty === null || l.qty === undefined || l.qty <= 0n) continue;
      if (l.rateMinor === null || l.rateMinor === undefined) { unpriced++; continue; }
      l.amountMinor = l.qty * l.rateMinor;
      total += l.amountMinor;
      priced++;
    }
    return { lines: lines, totalMinor: total, pricedLines: priced, unpricedLines: unpriced };
  }

  /* ---------- formatting (display only) ---------- */

  function fmtMm(mm) {
    return String(mm) + " mm";
  }

  // mm2 -> "12.00 m2" with two decimals, truncated-free: half away from zero.
  function fmtArea(mm2) {
    var hundredths = divRound(mm2 * 100n, MM2_PER_M2);
    return decimals(hundredths, 2) + " m²";
  }

  function areaSqft(mm2) {
    // 1 ft2 = 92903.04 mm2 -> use x100 integer scaling
    return divRound(mm2 * 100n * 100n, 9290304n);
  }

  function fmtAreaSqft(mm2) {
    return decimals(areaSqft(mm2), 2) + " ft²";
  }

  function fmtLitres(ml) {
    return decimals(divRound(ml * 100n, 1000n), 2) + " L";
  }

  function fmtKg(g) {
    return decimals(divRound(g * 100n, 1000n), 2) + " kg";
  }

  // 1250n -> "12.5%", 1000n -> "10%", 1234n -> "12.34%"
  function fmtPct(p) {
    var s = decimals(p, 2);
    if (s.slice(-3) === ".00") s = s.slice(0, -3);
    else if (s.slice(-1) === "0") s = s.slice(0, -1);
    return s + "%";
  }

  // Render a scaled integer with n decimal places, keeping the sign.
  function decimals(scaled, n) {
    var neg = scaled < 0n;
    var x = neg ? -scaled : scaled;
    var div = 10n ** BigInt(n);
    var whole = x / div;
    var frac = (x % div).toString().padStart(n, "0");
    return (neg ? "-" : "") + group(whole) + (n > 0 ? "." + frac : "");
  }

  function group(n) {
    var s = n.toString(), out = "", c = 0;
    for (var i = s.length - 1; i >= 0; i--) {
      out = s[i] + out;
      if (++c % 3 === 0 && i > 0) out = "," + out;
    }
    return out;
  }

  // Indian grouping (1,50,000) for INR; western for PHP.
  function groupIndian(n) {
    var s = n.toString();
    if (s.length <= 3) return s;
    var head = s.slice(0, -3), tail = s.slice(-3), out = "";
    while (head.length > 2) { out = "," + head.slice(-2) + out; head = head.slice(0, -2); }
    return head + out + "," + tail;
  }

  function formatMoney(minor, currency) {
    var neg = minor < 0n;
    var x = neg ? -minor : minor;
    var whole = x / 100n;
    var frac = (x % 100n).toString().padStart(2, "0");
    var sym = currency === "PHP" ? "₱" : "₹";
    var w = currency === "PHP" ? group(whole) : groupIndian(whole);
    return (neg ? "-" : "") + sym + w + "." + frac;
  }

  /* ---------- orchestration ----------
     Takes a fully parsed input (BigInts, nulls for "not entered") and returns every
     figure plus the derivation behind it. Never throws; bad input becomes a problem. */
  function estimate(input) {
    var out = { problems: [], areas: {}, tile: null, wastage: null, dyeLot: null,
                adhesive: null, grout: null, skirting: null, paint: null, walls: null };

    var floorMm2 = rectAreaMm2(input.roomLengthMm, input.roomWidthMm);
    out.areas = {
      roomLengthMm: input.roomLengthMm,
      roomWidthMm: input.roomWidthMm,
      floorMm2: floorMm2,
      perimeterMm: perimeterMm(input.roomLengthMm, input.roomWidthMm)
    };

    if (input.roomLengthMm <= 0n || input.roomWidthMm <= 0n) {
      out.problems.push("Enter a room length and width greater than zero.");
    }
    if (input.roomLengthMm > MAX_MM || input.roomWidthMm > MAX_MM) {
      out.problems.push("Room dimensions over 1 km look like a typing slip — check the unit.");
    }

    if (input.tileOn) {
      if (input.tileLengthMm > 0n && input.tileWidthMm > 0n && input.roomLengthMm > 0n && input.roomWidthMm > 0n) {
        var grid = tileGrid(input.roomLengthMm, input.roomWidthMm,
                            input.tileLengthMm, input.tileWidthMm, input.jointMm);
        var baseTiles = ceilDiv(floorMm2, input.tileLengthMm * input.tileWidthMm);
        var sugg = suggestWastage({
          grid: grid, baseTiles: baseTiles, patternKey: input.patternKey,
          cutLossPct: input.cutLossPct, breakagePct: input.breakagePct
        });
        if (!sugg) {
          out.problems.push("Unknown lay pattern — pick straight, offset or diagonal.");
        } else {
          var usePct = input.wastageMode === "custom" ? input.customWastagePct : sugg.pct;
          out.grid = grid;
          out.wastage = sugg;
          out.wastage.mode = input.wastageMode;
          out.wastage.usedPct = usePct;
          if (input.skirtingOn) {
            out.skirting = skirting({
              roomLengthMm: input.roomLengthMm, roomWidthMm: input.roomWidthMm,
              deductMm: input.skirtingDeductMm, heightMm: input.skirtingHeightMm,
              tileLengthMm: input.tileLengthMm, tileWidthMm: input.tileWidthMm
            });
          }
          out.tile = tileOrder({
            areaMm2: floorMm2, tileLengthMm: input.tileLengthMm, tileWidthMm: input.tileWidthMm,
            wastagePct: usePct, perBox: input.perBox,
            extraTiles: out.skirting && out.skirting.tiles ? out.skirting.tiles : 0n
          });
          out.dyeLot = dyeLotAdvice(out.tile);
          out.adhesive = bagged({ what: "adhesive", areaMm2: floorMm2, gPerM2: input.adhesiveGPerM2, bagG: input.adhesiveBagG });
          out.grout = bagged({ what: "grout", areaMm2: floorMm2, gPerM2: input.groutGPerM2, bagG: input.groutBagG });
        }
      } else {
        out.tile = tileOrder({
          areaMm2: floorMm2, tileLengthMm: input.tileLengthMm, tileWidthMm: input.tileWidthMm,
          wastagePct: 0n, perBox: input.perBox
        });
      }
    }

    if (input.paintOn) {
      out.walls = wallArea({
        roomLengthMm: input.roomLengthMm, roomWidthMm: input.roomWidthMm,
        wallHeightMm: input.wallHeightMm, includeCeiling: input.includeCeiling,
        openings: input.openings
      });
      out.paint = paintEstimate({
        areaMm2: out.walls.netMm2, coats: input.coats,
        covM2PerLx1000: input.covM2PerLx1000, tinMl: input.tinMl
      });
    }

    return out;
  }

  var api = {
    PCT: PCT, HUNDRED_PCT: HUNDRED_PCT, MM2_PER_M2: MM2_PER_M2, PATTERNS: PATTERNS,
    ceilDiv: ceilDiv, divRound: divRound, pctUp: pctUp, ftx100ToMm: ftx100ToMm,
    rectAreaMm2: rectAreaMm2, perimeterMm: perimeterMm, tileGrid: tileGrid,
    cutTileCount: cutTileCount, suggestWastage: suggestWastage, tileOrder: tileOrder,
    dyeLotAdvice: dyeLotAdvice, openingsAreaMm2: openingsAreaMm2, wallArea: wallArea,
    paintEstimate: paintEstimate, bagged: bagged, skirting: skirting,
    quoteTotal: quoteTotal, estimate: estimate,
    fmtMm: fmtMm, fmtArea: fmtArea, areaSqft: areaSqft, fmtAreaSqft: fmtAreaSqft,
    fmtLitres: fmtLitres, fmtKg: fmtKg, fmtPct: fmtPct, decimals: decimals,
    group: group, groupIndian: groupIndian, formatMoney: formatMoney
  };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.TileTally = api;
})(typeof globalThis !== "undefined" ? globalThis : this);

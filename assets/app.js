/* TileTally — DOM layer. All arithmetic lives in estimator.js; this file only reads
   fields into BigInts, renders the result panel and builds the printable A4 quote. */
(function (T) {
  "use strict";

  var cur = "INR";
  var unit = "m";                 // room dimensions entered in metres or feet
  var wasteMode = "suggested";
  var exampleLoaded = false;

  function byId(id) { return document.getElementById(id); }

  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined && text !== null) n.textContent = text;
    return n;
  }

  /* ---------- reading fields: text -> scaled BigInt, never a float ---------- */

  // "4.25" with dp=3 -> 4250n. Blank or unreadable -> null ("not entered").
  function scaled(raw, dp) {
    var s = String(raw === undefined || raw === null ? "" : raw).trim();
    if (s === "") return null;
    var m = /^(-?)(\d*)(?:\.(\d*))?$/.exec(s);
    if (!m || (m[2] === "" && (m[3] === undefined || m[3] === ""))) return null;
    var frac = (m[3] || "").slice(0, dp);
    while (frac.length < dp) frac += "0";
    var v = BigInt((m[2] || "0") + frac);
    return m[1] === "-" ? -v : v;
  }

  function fld(id, dp) { return scaled(byId(id).value, dp); }
  function fldOr(id, dp, dflt) { var v = fld(id, dp); return v === null ? dflt : v; }

  // A room dimension, in whatever unit the user picked, as whole millimetres.
  function lengthMm(id) {
    if (unit === "ft") return T.ftx100ToMm(fldOr(id, 2, 0n));
    return fldOr(id, 3, 0n);
  }

  function readInput() {
    var openings = [
      { count: fldOr("doorN", 0, 0n), widthMm: fldOr("doorW", 0, 0n), heightMm: fldOr("doorH", 0, 0n) },
      { count: fldOr("winN", 0, 0n), widthMm: fldOr("winW", 0, 0n), heightMm: fldOr("winH", 0, 0n) }
    ];
    return {
      roomLengthMm: lengthMm("roomL"),
      roomWidthMm: lengthMm("roomW"),

      tileOn: byId("tileOn").checked,
      tileLengthMm: fldOr("tileL", 0, 0n),
      tileWidthMm: fldOr("tileW", 0, 0n),
      jointMm: fldOr("joint", 0, 0n),
      patternKey: byId("pattern").value,
      perBox: fld("perBox", 0),
      wastageMode: wasteMode,
      cutLossPct: fld("cutLoss", 2),
      breakagePct: fldOr("breakage", 2, 0n),
      customWastagePct: fldOr("customWaste", 2, 0n),

      adhesiveGPerM2: fld("adhKg", 3),
      adhesiveBagG: fld("adhBag", 3),
      groutGPerM2: fld("groutKg", 3),
      groutBagG: fld("groutBag", 3),

      skirtingOn: byId("skirtOn").checked,
      skirtingHeightMm: fldOr("skirtH", 0, 0n),
      skirtingDeductMm: fldOr("skirtDeduct", 0, 0n),

      paintOn: byId("paintOn").checked,
      wallHeightMm: lengthMm("wallH"),
      includeCeiling: byId("ceil").checked,
      coats: fldOr("coats", 0, 0n),
      covM2PerLx1000: fld("cov", 3),
      tinMl: fld("tin", 3),
      openings: openings
    };
  }

  function money(minor) { return T.formatMoney(minor, cur); }

  /* ---------- quote lines (priced) ---------- */

  function quoteLines(r, inp) {
    var lines = [];
    if (r.tile && r.tile.boxes) {
      lines.push({
        label: "Tiles " + inp.tileLengthMm + " × " + inp.tileWidthMm + " mm",
        qty: r.tile.boxes, unit: r.tile.boxes === 1n ? "box" : "boxes",
        detail: r.tile.perBox + " pcs/box · " + r.tile.suppliedTiles + " pcs",
        rateMinor: fld("pBox", 2)
      });
    }
    if (r.adhesive && r.adhesive.bags) {
      lines.push({
        label: "Tile adhesive", qty: r.adhesive.bags,
        unit: r.adhesive.bags === 1n ? "bag" : "bags",
        detail: T.fmtKg(r.adhesive.bagG) + "/bag · " + T.fmtKg(r.adhesive.grams) + " needed",
        rateMinor: fld("pAdh", 2)
      });
    }
    if (r.grout && r.grout.bags) {
      lines.push({
        label: "Grout", qty: r.grout.bags, unit: r.grout.bags === 1n ? "bag" : "bags",
        detail: T.fmtKg(r.grout.bagG) + "/bag · " + T.fmtKg(r.grout.grams) + " needed",
        rateMinor: fld("pGrout", 2)
      });
    }
    if (r.paint && r.paint.tins) {
      lines.push({
        label: "Paint, " + r.paint.coats + " coat" + (r.paint.coats === 1n ? "" : "s"),
        qty: r.paint.tins, unit: r.paint.tins === 1n ? "tin" : "tins",
        detail: T.fmtLitres(r.paint.tinMl) + "/tin · " + T.fmtLitres(r.paint.mlTotal) + " needed",
        rateMinor: fld("pTin", 2)
      });
    }
    return T.quoteTotal(lines);
  }

  /* ---------- collect every problem, so none can hide ---------- */

  function allProblems(r) {
    var p = r.problems.slice();
    ["tile", "adhesive", "grout", "skirting", "paint", "walls"].forEach(function (k) {
      if (r[k] && r[k].problems) p = p.concat(r[k].problems);
    });
    return p;
  }

  /* ---------- result panel ---------- */

  function derivRow(tb, label, value, why) {
    var tr = el("tr");
    var td = el("td");
    td.appendChild(document.createTextNode(label));
    if (why) td.appendChild(el("span", "why", why));
    tr.appendChild(td);
    tr.appendChild(el("td", "num", value));
    tb.appendChild(tr);
    return tr;
  }

  function block(title) {
    var b = el("div", "block");
    b.appendChild(el("h3", null, title));
    var t = el("table", "deriv");
    var tb = el("tbody");
    t.appendChild(tb);
    b.appendChild(t);
    b._body = tb;
    return b;
  }

  function hl(k, v, u, muted) {
    var d = el("div", "hl" + (muted ? " muted" : ""));
    d.appendChild(el("div", "k", k));
    d.appendChild(el("div", "v", v));
    if (u) d.appendChild(el("div", "u", u));
    return d;
  }

  function render() {
    var inp = readInput();
    var r = T.estimate(inp);
    var out = byId("out");
    out.textContent = "";

    var confirmed = byId("confirmed").checked;
    renderBanner(confirmed);

    /* headline: the purchasable units */
    var head = el("div", "headline");
    if (inp.tileOn) {
      head.appendChild(r.tile && r.tile.boxes
        ? hl("Tiles", String(r.tile.boxes), (r.tile.boxes === 1n ? "box" : "boxes") + " · " + r.tile.suppliedTiles + " pcs")
        : hl("Tiles", "—", "pieces per box not entered", true));
      head.appendChild(r.adhesive && r.adhesive.bags
        ? hl("Adhesive", String(r.adhesive.bags), (r.adhesive.bags === 1n ? "bag" : "bags") + " · " + T.fmtKg(r.adhesive.grams))
        : hl("Adhesive", "—", "no figure entered", true));
      head.appendChild(r.grout && r.grout.bags
        ? hl("Grout", String(r.grout.bags), (r.grout.bags === 1n ? "bag" : "bags") + " · " + T.fmtKg(r.grout.grams))
        : hl("Grout", "—", "no figure entered", true));
    }
    if (inp.paintOn) {
      head.appendChild(r.paint && r.paint.tins
        ? hl("Paint", String(r.paint.tins), (r.paint.tins === 1n ? "tin" : "tins") + " · " + T.fmtLitres(r.paint.mlTotal))
        : hl("Paint", "—", r.paint && r.paint.mlTotal ? "tin size not entered" : "no coverage entered", true));
    }
    if (!inp.tileOn && !inp.paintOn) head.appendChild(hl("Nothing selected", "—", "tick tiles or paint", true));
    out.appendChild(head);

    /* floor + tiles */
    if (inp.tileOn && r.tile && r.tile.baseTiles > 0n && r.grid) {
      var b = block("Tiles — how the count is built");
      derivRow(b._body, "Floor area", T.fmtArea(r.areas.floorMm2),
        r.areas.roomLengthMm + " × " + r.areas.roomWidthMm + " mm = " + T.fmtAreaSqft(r.areas.floorMm2));
      derivRow(b._body, "One tile", T.fmtArea(r.tile.tileAreaMm2),
        inp.tileLengthMm + " × " + inp.tileWidthMm + " mm nominal, joint not deducted");
      derivRow(b._body, "Base tiles", String(r.tile.baseTiles) + " pcs",
        "ceil(" + T.fmtArea(r.areas.floorMm2) + " ÷ " + T.fmtArea(r.tile.tileAreaMm2) + ") — a part tile costs a whole tile");
      derivRow(b._body, "Grid on a " + r.grid.pitchLengthMm + " mm pitch",
        r.grid.across + " × " + r.grid.down + " = " + r.grid.gridTiles,
        r.grid.wholeMultiple
          ? "the room is a whole multiple of the pitch — nothing to cut"
          : (r.grid.cutColumn ? "a cut column is needed" : "no cut column") + "; " +
            (r.grid.cutRow ? "a cut row is needed" : "no cut row"));
      derivRow(b._body, "Tiles to be cut", String(r.wastage.cutTiles) + " pcs", r.wastage.patternNote);
      if (r.wastage.mode === "custom") {
        derivRow(b._body, "Wastage set by hand", T.fmtPct(r.wastage.usedPct),
          "suggested for this room and pattern was " + T.fmtPct(r.wastage.pct));
      } else {
        derivRow(b._body, "Cut waste", String(r.wastage.cutWasteTiles) + " pcs",
          "ceil(" + r.wastage.cutTiles + " cut × " + T.fmtPct(r.wastage.cutLossPct) + " lost per cut tile)");
        derivRow(b._body, "Breakage & handling", String(r.wastage.breakageTiles) + " pcs",
          "ceil(" + r.wastage.baseTiles + " × " + T.fmtPct(r.wastage.breakagePct) + ")");
        derivRow(b._body, "Suggested wastage", T.fmtPct(r.wastage.usedPct),
          "(" + r.wastage.cutWasteTiles + " + " + r.wastage.breakageTiles + ") ÷ " + r.wastage.baseTiles +
          " · " + r.wastage.patternLabel);
      }
      derivRow(b._body, "Wastage tiles", "+" + r.tile.wastageTiles + " pcs",
        "ceil(" + r.tile.baseTiles + " × " + T.fmtPct(r.tile.wastagePct) + ")");
      if (r.tile.extraTiles > 0n) {
        derivRow(b._body, "Tiles for skirting", "+" + r.tile.extraTiles + " pcs",
          "cut into " + r.skirting.heightMm + " mm strips — added here so the skirting comes off the same lot");
      }
      derivRow(b._body, "Tiles needed", String(r.tile.neededTiles) + " pcs",
        r.tile.baseTiles + " + " + r.tile.wastageTiles +
        (r.tile.extraTiles > 0n ? " + " + r.tile.extraTiles : "")).className = "total";
      if (r.tile.boxes) {
        derivRow(b._body, "Boxes to order", String(r.tile.boxes),
          "ceil(" + r.tile.neededTiles + " ÷ " + r.tile.perBox + " per box) — part boxes are not sold")
          .className = "total";
        derivRow(b._body, "Supplied / surplus",
          r.tile.suppliedTiles + " pcs / +" + r.tile.surplusTiles + " pcs",
          "surplus = " + r.tile.boxes + " × " + r.tile.perBox + " − " + r.tile.neededTiles +
          " = " + T.fmtArea(r.tile.surplusTiles * r.tile.tileAreaMm2));
      }
      out.appendChild(b);

      if (r.dyeLot) out.appendChild(dyeLotFlag(r));
      else out.appendChild(flag("warn", "Dye lot", [
        "Boxes cannot be worked out without the pieces-per-box figure, so the tool cannot tell you whether the order leaves any spares from this lot."
      ]));
    }

    /* adhesive, grout, skirting */
    if (inp.tileOn && r.adhesive) {
      var m = block("Adhesive, grout" + (r.skirting ? " and skirting" : ""));
      baggedRows(m._body, r.adhesive, "Adhesive");
      baggedRows(m._body, r.grout, "Grout");
      if (r.skirting && r.skirting.runMm > 0n) {
        derivRow(m._body, "Skirting run", T.decimals(T.divRound(r.skirting.runMm * 100n, 1000n), 2) + " m",
          "perimeter " + r.areas.perimeterMm + " mm − " + inp.skirtingDeductMm + " mm of openings");
        derivRow(m._body, "Skirting pieces", String(r.skirting.pieces) + " × " + r.skirting.pieceLengthMm + " mm",
          "ceil(" + r.skirting.runMm + " ÷ " + r.skirting.pieceLengthMm + ")");
        if (r.skirting.tiles !== null) {
          derivRow(m._body, "Tiles for skirting", "+" + r.skirting.tiles + " pcs",
            "ceil(" + r.skirting.pieces + " ÷ " + r.skirting.stripsPerTile +
            " strips per tile at " + r.skirting.heightMm + " mm) — already in the box count above");
        }
      }
      out.appendChild(m);
    }

    /* paint */
    if (inp.paintOn && r.walls) {
      var p = block("Paint — how the litres are built");
      derivRow(p._body, "Wall area", T.fmtArea(r.walls.grossWallMm2),
        "perimeter " + r.areas.perimeterMm + " mm × " + inp.wallHeightMm + " mm wall height");
      if (r.walls.ceilingMm2 > 0n) derivRow(p._body, "Ceiling", "+" + T.fmtArea(r.walls.ceilingMm2), "floor area");
      derivRow(p._body, "Openings deducted", "−" + T.fmtArea(r.walls.openingsMm2),
        inp.openings.map(function (o, i) {
          return o.count + " × " + o.widthMm + "×" + o.heightMm + " mm " + (i === 0 ? "door" : "window");
        }).join(", "));
      derivRow(p._body, "Area to paint", T.fmtArea(r.walls.netMm2), T.fmtAreaSqft(r.walls.netMm2)).className = "total";
      if (r.paint.mlTotal) {
        derivRow(p._body, "Coverage used", T.decimals(r.paint.covM2PerLx1000, 3) + " m²/L",
          "your figure, from the tin or datasheet");
        derivRow(p._body, "Litres per coat", T.fmtLitres(r.paint.mlPerCoat),
          "ceil(" + T.fmtArea(r.walls.netMm2) + " ÷ coverage)");
        derivRow(p._body, "Total litres", T.fmtLitres(r.paint.mlTotal),
          r.paint.coats + " coat" + (r.paint.coats === 1n ? "" : "s")).className = "total";
        if (r.paint.tins) {
          derivRow(p._body, "Tins to order", String(r.paint.tins),
            "ceil(" + T.fmtLitres(r.paint.mlTotal) + " ÷ " + T.fmtLitres(r.paint.tinMl) +
            " per tin) — part tins are not sold").className = "total";
          derivRow(p._body, "Surplus", T.fmtLitres(r.paint.surplusMl),
            r.paint.tins + " × " + T.fmtLitres(r.paint.tinMl) + " − " + T.fmtLitres(r.paint.mlTotal));
        }
      }
      out.appendChild(p);
    }

    /* priced quote */
    var q = quoteLines(r, inp);
    if (q.pricedLines > 0) {
      var qb = block("Priced lines");
      for (var i = 0; i < q.lines.length; i++) {
        var l = q.lines[i];
        if (l.rateMinor === null || l.rateMinor === undefined) continue;
        derivRow(qb._body, l.label + " — " + l.qty + " " + l.unit,
          money(l.amountMinor), l.qty + " × " + money(l.rateMinor));
      }
      derivRow(qb._body, "Total", money(q.totalMinor),
        "whole " + (cur === "INR" ? "paise" : "centavos") + " · no tax, freight or labour included")
        .className = "total";
      if (q.unpricedLines > 0) {
        derivRow(qb._body, q.unpricedLines + " line" + (q.unpricedLines === 1 ? "" : "s") + " not priced",
          "—", "quantity only — the total below excludes it").className = "sub";
      }
      out.appendChild(qb);
    }

    /* problems last and loud */
    var probs = allProblems(r);
    if (probs.length) out.appendChild(flag("bad", "Figures this tool cannot work out", probs));

    renderPrintout(r, inp, q, confirmed);
  }

  function baggedRows(tb, b, name) {
    if (!b) return;
    if (b.grams === null) {
      derivRow(tb, name, "—", "no kg/m² figure entered — see the note below");
      return;
    }
    derivRow(tb, name + " needed", T.fmtKg(b.grams),
      T.fmtArea(b.areaMm2) + " × " + T.decimals(b.gPerM2, 3) + " kg/m²");
    if (b.bags !== null) {
      derivRow(tb, name + " bags", String(b.bags),
        "ceil(" + T.fmtKg(b.grams) + " ÷ " + T.fmtKg(b.bagG) + " per bag) — part bags are not sold")
        .className = "total";
    }
  }

  function flag(kind, title, items) {
    var f = el("div", "flag " + kind);
    f.appendChild(el("b", null, title));
    var ul = el("ul");
    for (var i = 0; i < items.length; i++) ul.appendChild(el("li", null, items[i]));
    f.appendChild(ul);
    return f;
  }

  function dyeLotText(d, tile) {
    var items = [
      "Order all " + d.boxes + " box" + (d.boxes === 1n ? "" : "es") + " together and ask for one dye lot " +
      "(batch / shade number). Write the lot number on the invoice."
    ];
    if (d.level === "none") {
      items.push("Box rounding leaves NO spare tiles. One tile cracked while laying and the job stops: " +
        "the top-up box will be a different lot and will show as a patch.");
      items.push("Add " + d.extraBoxesForSpare + " box" + (d.extraBoxesForSpare === 1n ? "" : "es") +
        " now to keep " + d.wantSpareTiles + " spare pieces from this lot.");
    } else if (d.level === "thin") {
      items.push("Box rounding leaves only " + d.surplusTiles + " spare piece" +
        (d.surplusTiles === 1n ? "" : "s") + ". For a job this size, keep back at least " +
        d.wantSpareTiles + " from this lot for future repairs — short by " + d.shortfallTiles + ".");
      items.push("Add " + d.extraBoxesForSpare + " box" + (d.extraBoxesForSpare === 1n ? "" : "es") +
        " now, while the lot is still on the shelf.");
    } else {
      items.push("Box rounding leaves " + d.surplusTiles + " spare pieces (" +
        T.fmtArea(d.surplusTiles * tile.tileAreaMm2) + ") from this lot. Keep them: " +
        "a replacement bought later will not match.");
    }
    return items;
  }

  function dyeLotFlag(r) {
    var d = r.dyeLot;
    return flag(d.level === "ok" ? "ok" : d.level === "thin" ? "warn" : "bad",
      "Dye lot — order once, from one batch", dyeLotText(d, r.tile));
  }

  function renderBanner(confirmed) {
    var b = byId("banner");
    b.textContent = "";
    var d = el("div", "banner " + (confirmed ? "ready" : "draft"));
    if (confirmed) {
      d.appendChild(el("b", null, "CONFIRMED"));
      d.appendChild(document.createTextNode(
        " — you have checked coverage, adhesive and grout against the product label. " +
        "The quote prints without the draft stamp."));
    } else {
      d.appendChild(el("b", null, "DRAFT"));
      d.appendChild(document.createTextNode(
        " — coverage, adhesive and grout figures are not confirmed against a product label." +
        (exampleLoaded ? " Example figures are loaded: round numbers for a demonstration, not any brand's data." : "") +
        " Tick the box at the end of the form before you hand this to a customer."));
    }
    b.appendChild(d);
  }

  /* ---------- the printable A4 quote ---------- */

  function ptable(cls, headRow) {
    var t = el("table", cls);
    if (headRow) {
      var thead = el("thead"), tr = el("tr");
      for (var i = 0; i < headRow.length; i++) {
        var th = el("th", headRow[i].num ? "num" : null, headRow[i].t);
        tr.appendChild(th);
      }
      thead.appendChild(tr);
      t.appendChild(thead);
    }
    var tb = el("tbody");
    t.appendChild(tb);
    t._body = tb;
    return t;
  }

  function prow(tb, cells, cls) {
    var tr = el("tr", cls);
    for (var i = 0; i < cells.length; i++) {
      tr.appendChild(el("td", cells[i].num ? "num" : null, cells[i].t));
    }
    tb.appendChild(tr);
    return tr;
  }

  function txt(id) { return byId(id).value.trim(); }

  function renderPrintout(r, inp, q, confirmed) {
    var P = byId("printout");
    P.textContent = "";

    var head = el("div", "qhead");
    var left = el("div");
    left.appendChild(el("h1", null, txt("dealer") || "Material estimate"));
    var sub = el("p", "qsub", [
      txt("dealer") ? "Material estimate & quote" : "Tile, paint and flooring estimate",
      txt("dealerPhone") ? "Tel " + txt("dealerPhone") : ""
    ].filter(Boolean).join(" · "));
    left.appendChild(sub);
    head.appendChild(left);
    var right = el("div", "qright");
    right.appendChild(el("div", null, "Date: " + new Date().toISOString().slice(0, 10)));
    if (txt("customer")) right.appendChild(el("div", null, "For: " + txt("customer")));
    if (txt("jobRef")) right.appendChild(el("div", null, txt("jobRef")));
    head.appendChild(right);
    P.appendChild(head);

    if (!confirmed) {
      var dm = el("div", "draftmark");
      dm.appendChild(el("b", null, "DRAFT — NOT FOR ORDERING. "));
      dm.appendChild(document.createTextNode(
        "The coverage, adhesive and grout consumption figures used below have not been confirmed " +
        "against the product label or datasheet." +
        (exampleLoaded ? " Example figures were loaded as a demonstration and are not any brand's data." : "")));
      P.appendChild(dm);
    }

    /* job */
    var job = el("section");
    job.appendChild(el("h2", null, "The job"));
    var jt = ptable("kv");
    prow(jt._body, [{ t: "Area" }, { t: inp.roomLengthMm + " × " + inp.roomWidthMm + " mm = " + T.fmtArea(r.areas.floorMm2) + " (" + T.fmtAreaSqft(r.areas.floorMm2) + ")" }]);
    if (txt("product")) prow(jt._body, [{ t: "Product" }, { t: txt("product") }]);
    if (inp.tileOn) {
      prow(jt._body, [{ t: "Tile" }, { t: inp.tileLengthMm + " × " + inp.tileWidthMm + " mm, " + inp.jointMm + " mm joint" }]);
      if (r.wastage) prow(jt._body, [{ t: "Lay pattern" }, { t: r.wastage.patternLabel }]);
      prow(jt._body, [{ t: "Dye lot / batch" }, { t: txt("lot") || "____________________  (write the lot number from the boxes here)" }]);
    }
    if (inp.paintOn) {
      prow(jt._body, [{ t: "Wall height / coats" }, { t: inp.wallHeightMm + " mm · " + inp.coats + " coat" + (inp.coats === 1n ? "" : "s") + (inp.includeCeiling ? " · ceiling included" : "") }]);
    }
    job.appendChild(jt);
    P.appendChild(job);

    /* order list */
    var ord = el("section", "wide");
    ord.appendChild(el("h2", null, "Order list — whole units only"));
    var ot = ptable(null, [{ t: "Item" }, { t: "Qty", num: true }, { t: "Unit" }, { t: "How it was worked out" }]);
    if (r.tile && r.tile.boxes) {
      prow(ot._body, [
        { t: "Tiles " + inp.tileLengthMm + " × " + inp.tileWidthMm + " mm" },
        { t: String(r.tile.boxes), num: true },
        { t: r.tile.boxes === 1n ? "box" : "boxes" },
        { t: T.fmtArea(r.areas.floorMm2) + " ÷ tile = " + r.tile.baseTiles + " pcs, + " +
             T.fmtPct(r.tile.wastagePct) + " wastage = " + r.tile.wastageTiles + " pcs" +
             (r.tile.extraTiles > 0n ? ", + " + r.tile.extraTiles + " pcs for skirting" : "") +
             " = " + r.tile.neededTiles + " pcs, ÷ " + r.tile.perBox +
             " pcs/box rounded up = " + r.tile.boxes +
             " (" + r.tile.suppliedTiles + " pcs, " + r.tile.surplusTiles + " spare)" }
      ]);
    } else if (inp.tileOn) {
      prow(ot._body, [{ t: "Tiles" }, { t: "—", num: true }, { t: "boxes" },
        { t: "Pieces per box not entered — box count not worked out." +
             (r.tile && r.tile.neededTiles ? " Pieces needed: " + r.tile.neededTiles + "." : "") }]);
    }
    if (r.skirting && r.skirting.tiles !== null) {
      prow(ot._body, [
        { t: "Skirting, " + r.skirting.heightMm + " mm, cut from the same tile" },
        { t: String(r.skirting.tiles), num: true }, { t: "tiles (in the boxes above)" },
        { t: r.skirting.pieces + " pieces of " + r.skirting.pieceLengthMm + " mm for a " +
             T.decimals(T.divRound(r.skirting.runMm * 100n, 1000n), 2) + " m run, " +
             r.skirting.stripsPerTile + " strips per tile, rounded up. Included in the tile " +
             "count above so it comes off the same dye lot — do not order it separately." }
      ]);
    }
    [["Tile adhesive", r.adhesive], ["Grout", r.grout]].forEach(function (pair) {
      var b = pair[1];
      if (!b) return;
      if (b.bags) {
        prow(ot._body, [
          { t: pair[0] }, { t: String(b.bags), num: true }, { t: b.bags === 1n ? "bag" : "bags" },
          { t: T.fmtArea(b.areaMm2) + " × " + T.decimals(b.gPerM2, 3) + " kg/m² = " +
               T.fmtKg(b.grams) + ", ÷ " + T.fmtKg(b.bagG) + "/bag rounded up" }
        ]);
      } else {
        prow(ot._body, [{ t: pair[0] }, { t: "—", num: true }, { t: "bags" },
          { t: b.grams === null ? "No kg/m² figure entered — not worked out."
                                : T.fmtKg(b.grams) + " needed; bag size not entered." }]);
      }
    });
    if (r.paint) {
      if (r.paint.tins) {
        prow(ot._body, [
          { t: "Paint, " + r.paint.coats + " coat" + (r.paint.coats === 1n ? "" : "s") },
          { t: String(r.paint.tins), num: true }, { t: r.paint.tins === 1n ? "tin" : "tins" },
          { t: T.fmtArea(r.walls.netMm2) + " to paint ÷ " + T.decimals(r.paint.covM2PerLx1000, 3) +
               " m²/L = " + T.fmtLitres(r.paint.mlPerCoat) + "/coat × " + r.paint.coats +
               " = " + T.fmtLitres(r.paint.mlTotal) + ", ÷ " + T.fmtLitres(r.paint.tinMl) +
               "/tin rounded up" }
        ]);
      } else {
        prow(ot._body, [{ t: "Paint" }, { t: "—", num: true }, { t: "tins" },
          { t: r.paint.mlTotal === null ? "No coverage figure entered — not worked out."
                                        : T.fmtLitres(r.paint.mlTotal) + " needed; tin size not entered." }]);
      }
    }
    ord.appendChild(ot);
    P.appendChild(ord);

    /* money */
    if (q.pricedLines > 0) {
      var pay = el("section");
      pay.appendChild(el("h2", null, "Price"));
      var pt = ptable(null, [{ t: "Item" }, { t: "Qty", num: true }, { t: "Rate", num: true }, { t: "Amount", num: true }]);
      for (var i = 0; i < q.lines.length; i++) {
        var l = q.lines[i];
        if (l.rateMinor === null || l.rateMinor === undefined) continue;
        prow(pt._body, [{ t: l.label + " (" + l.detail + ")" }, { t: l.qty + " " + l.unit, num: true },
          { t: money(l.rateMinor), num: true }, { t: money(l.amountMinor), num: true }]);
      }
      prow(pt._body, [{ t: "Total" + (q.unpricedLines > 0 ? " (excludes " + q.unpricedLines + " unpriced line" + (q.unpricedLines === 1 ? "" : "s") + ")" : "") },
        { t: "", num: true }, { t: "", num: true }, { t: money(q.totalMinor), num: true }], "total");
      pay.appendChild(pt);
      pay.appendChild(el("p", "qsub", "Amounts are quantity × unit rate in whole " +
        (cur === "INR" ? "paise" : "centavos") + ", so nothing is rounded inside the total. " +
        "No tax, freight, labour, screed, primer or sealer is included."));
      P.appendChild(pay);
    }

    /* dye lot */
    if (r.dyeLot) {
      var dl = el("div", "qnote");
      dl.appendChild(el("b", null, "Dye lot — please read before ordering. "));
      var ul = el("ul");
      dyeLotText(r.dyeLot, r.tile).forEach(function (s) { ul.appendChild(el("li", null, s)); });
      dl.appendChild(ul);
      P.appendChild(dl);
    }

    /* unresolved figures */
    var probs = allProblems(r);
    if (probs.length) {
      var pn = el("div", "qnote");
      pn.appendChild(el("b", null, "Figures not worked out. "));
      var pul = el("ul");
      probs.forEach(function (s) { pul.appendChild(el("li", null, s)); });
      pn.appendChild(pul);
      P.appendChild(pn);
    }

    /* basis */
    var basis = el("div", "qnote basis");
    basis.appendChild(el("b", null, "Basis of this estimate. "));
    var bul = el("ul");
    [
      "Every purchasable unit is rounded up: boxes, tins and bags are not sold in parts.",
      inp.tileOn && r.wastage
        ? (r.wastage.mode === "custom"
            ? "Wastage of " + T.fmtPct(r.wastage.usedPct) + " was set by hand (the figure derived for a " +
              r.wastage.patternLabel.toLowerCase() + " lay in this room was " + T.fmtPct(r.wastage.pct) + ")."
            : "Wastage of " + T.fmtPct(r.wastage.usedPct) + " is derived from this room, not a flat rule: " +
              r.wastage.cutTiles + " of " + r.wastage.gridTiles + " tiles have to be cut for a " +
              r.wastage.patternLabel.toLowerCase() + " lay, at " + T.fmtPct(r.wastage.cutLossPct) +
              " lost per cut tile, plus " + T.fmtPct(r.wastage.breakagePct) + " for breakage and handling. " +
              "The loss-per-cut-tile and breakage figures are trade allowances, not product data, and are adjustable.")
        : null,
      "Coverage per litre and adhesive / grout consumption are the product's own datasheet figures, " +
      "entered by hand. This tool ships no brand data and assumes none.",
      "Rectangular area only. Columns, alcoves, levelling screed, primer, sealer and spacers are not included.",
      "Prepared with TileTally, a free open-source Open MSME tool. An estimating aid, not a specification."
    ].filter(Boolean).forEach(function (s) { bul.appendChild(el("li", null, s)); });
    basis.appendChild(bul);
    P.appendChild(basis);

    var sign = el("div", "qsign");
    sign.appendChild(el("div", null, "Customer signature"));
    sign.appendChild(el("div", null, "For " + (txt("dealer") || "the supplier")));
    P.appendChild(sign);

    P.appendChild(el("div", "qfoot",
      "Open MSME · TileTally · quantities and derivations shown above · " +
      "confirm coverage, pieces per box and the dye lot with the supplier before ordering."));
  }

  /* ---------- wiring ---------- */

  var NUM_IDS = ["roomL", "roomW", "tileL", "tileW", "joint", "perBox", "cutLoss", "breakage",
    "customWaste", "adhKg", "adhBag", "groutKg", "groutBag", "skirtH", "skirtDeduct",
    "wallH", "coats", "cov", "tin", "doorN", "doorW", "doorH", "winN", "winW", "winH",
    "pBox", "pTin", "pAdh", "pGrout"];
  var TEXT_IDS = ["dealer", "dealerPhone", "customer", "jobRef", "product", "lot"];
  var DATASHEET_IDS = ["cov", "adhKg", "groutKg", "adhBag", "groutBag", "perBox", "tin"];

  function applyPattern() {
    var p = T.PATTERNS[byId("pattern").value];
    if (!p) return;
    byId("pattern-note").textContent = p.note;
    byId("cutLoss").value = T.decimals(p.cutLossPct, 2).replace(/\.00$/, "");
  }

  function applyUnit() {
    var suf = document.querySelectorAll(".unitsuf");
    for (var i = 0; i < suf.length; i++) suf[i].textContent = unit === "ft" ? "ft" : "m";
    var step = unit === "ft" ? "0.1" : "0.01";
    ["roomL", "roomW", "wallH"].forEach(function (id) { byId(id).step = step; });
  }

  function applyGroups() {
    byId("tileOn").checked
      ? document.querySelector('[data-group="tile"]').removeAttribute("hidden")
      : document.querySelector('[data-group="tile"]').setAttribute("hidden", "");
    byId("paintOn").checked
      ? document.querySelector('[data-group="paint"]').removeAttribute("hidden")
      : document.querySelector('[data-group="paint"]').setAttribute("hidden", "");
    byId("skirtOn").checked
      ? document.querySelector('[data-group="skirt"]').removeAttribute("hidden")
      : document.querySelector('[data-group="skirt"]').setAttribute("hidden", "");
    var sug = wasteMode === "suggested";
    sug ? document.querySelector('[data-group="wsug"]').removeAttribute("hidden")
        : document.querySelector('[data-group="wsug"]').setAttribute("hidden", "");
    sug ? document.querySelector('[data-group="wcustom"]').setAttribute("hidden", "")
        : document.querySelector('[data-group="wcustom"]').removeAttribute("hidden");
  }

  function setPressed(attr, value) {
    var btns = document.querySelectorAll("[" + attr + "]");
    for (var i = 0; i < btns.length; i++) {
      btns[i].setAttribute("aria-pressed", btns[i].getAttribute(attr) === value ? "true" : "false");
    }
  }

  function setCur(next) {
    cur = next === "PHP" ? "PHP" : "INR";
    setPressed("data-cur", cur);
    var syms = document.querySelectorAll(".cursym");
    for (var i = 0; i < syms.length; i++) syms[i].textContent = cur === "PHP" ? "₱" : "₹";
    render();
  }

  // Round, plausible numbers for a demonstration. NOT any brand's data: loading them
  // leaves the quote in DRAFT and says so in the banner and on the printout.
  function loadExample() {
    byId("perBox").value = "4";
    byId("adhKg").value = "4.5";
    byId("adhBag").value = "20";
    byId("groutKg").value = "0.5";
    byId("groutBag").value = "5";
    byId("cov").value = "11";
    byId("tin").value = "4";
    byId("confirmed").checked = false;
    exampleLoaded = true;
    render();
  }

  function reset() {
    DATASHEET_IDS.forEach(function (id) { byId(id).value = ""; });
    ["pBox", "pTin", "pAdh", "pGrout"].forEach(function (id) { byId(id).value = ""; });
    TEXT_IDS.forEach(function (id) { byId(id).value = ""; });
    byId("roomL").value = "4"; byId("roomW").value = "3"; byId("wallH").value = "3";
    byId("tileL").value = "600"; byId("tileW").value = "600"; byId("joint").value = "2";
    byId("breakage").value = "3"; byId("customWaste").value = "10"; byId("coats").value = "2";
    byId("skirtH").value = "100"; byId("skirtDeduct").value = "900";
    byId("doorN").value = "1"; byId("doorW").value = "900"; byId("doorH").value = "2100";
    byId("winN").value = "2"; byId("winW").value = "1200"; byId("winH").value = "1200";
    byId("tileOn").checked = true; byId("paintOn").checked = true;
    byId("skirtOn").checked = false; byId("ceil").checked = false;
    byId("confirmed").checked = false;
    byId("pattern").value = "diagonal";
    wasteMode = "suggested";
    exampleLoaded = false;
    setPressed("data-waste", wasteMode);
    applyPattern(); applyGroups(); render();
  }

  function init() {
    applyPattern();
    applyUnit();
    applyGroups();

    NUM_IDS.concat(TEXT_IDS).forEach(function (id) {
      byId(id).addEventListener("input", function () {
        if (DATASHEET_IDS.indexOf(id) >= 0) exampleLoaded = false;
        render();
      });
    });
    ["tileOn", "paintOn", "skirtOn", "ceil", "confirmed"].forEach(function (id) {
      byId(id).addEventListener("change", function () { applyGroups(); render(); });
    });
    byId("pattern").addEventListener("change", function () { applyPattern(); render(); });

    document.querySelectorAll("[data-cur]").forEach(function (b) {
      b.addEventListener("click", function () { setCur(b.getAttribute("data-cur")); });
    });
    document.querySelectorAll("[data-unit]").forEach(function (b) {
      b.addEventListener("click", function () {
        unit = b.getAttribute("data-unit") === "ft" ? "ft" : "m";
        setPressed("data-unit", unit);
        applyUnit();
        render();
      });
    });
    document.querySelectorAll("[data-waste]").forEach(function (b) {
      b.addEventListener("click", function () {
        wasteMode = b.getAttribute("data-waste") === "custom" ? "custom" : "suggested";
        setPressed("data-waste", wasteMode);
        applyGroups();
        render();
      });
    });

    byId("example").addEventListener("click", loadExample);
    byId("reset").addEventListener("click", reset);
    byId("print").addEventListener("click", function () { window.print(); });

    render();
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})(window.TileTally);

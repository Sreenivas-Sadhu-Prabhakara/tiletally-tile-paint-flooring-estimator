# TileTally — tile, paint & flooring estimator

A free, single-page estimator for tile, paint and hardware counters. Put in the room
dimensions, the tile size and the lay pattern; get back **whole boxes, tins and bags**,
each one shown with the arithmetic behind it, plus a **printable A4 quote** your customer
can take away. Part of the **Open MSME** family of free tools for micro and small
businesses in **India and the Philippines**.

Everything runs in the browser. No account, no server, no network call, nothing stored.

**Live tool:** <https://sreenivas-sadhu-prabhakara.github.io/tiletally-tile-paint-flooring-estimator/>

## What it does

- **Tiles** — floor area ÷ tile area, rounded up, plus a wastage allowance **derived from
  your room and your lay pattern**, then rounded up to whole boxes.
- **Dye lot** — tells you to order the whole job in one purchase from one batch, and
  reports the surplus that box rounding leaves you, with a loud warning when that surplus
  is too thin to keep as spares.
- **Lay pattern** — straight / stack bond, offset / brick bond, or diagonal 45°, each with
  its own cut-waste behaviour. A diagonal lay in a small room produces a much larger
  allowance than a straight lay in a hall, because the cut-tile count comes from the room's
  own geometry.
- **Paint** — wall perimeter × height, plus the ceiling if you want it, **less** every door
  and window, then litres per coat × coats, rounded up to whole tins.
- **Adhesive and grout** — kg/m² × floor area, rounded up to whole bags.
- **Skirting** — strips cut from the same tile, with the extra tiles folded into the box
  count so the skirting comes off the same dye lot.
- **Printable quote** — A4, with your shop name, the customer, the dye-lot number, every
  quantity, the derivation of each one, and optional prices.

## Who it's for

Tile, paint and hardware dealers quoting over the counter, and finishing contractors
pricing a room. Anyone who has had a customer come back for "two more boxes" and found the
shade no longer matches.

## The rules this tool implements

There is **no statutory rule** for tile or paint estimating. Coverage figures belong to the
product, not to the law, and this tool ships none of them. What it does implement is
arithmetic, and every rule below is stated in the UI and printed on the quote.

| Rule | How it is implemented | Where the figure comes from |
|---|---|---|
| Purchasable units round **up** | `ceil()` on tiles, boxes, tins, bags and skirting strips — you cannot buy a third of a box | arithmetic |
| A part tile costs a whole tile | base tiles = `ceil(floor area ÷ nominal tile area)`; the joint is not deducted | arithmetic |
| Cut tiles depend on the **pattern** | straight / offset cut only the far edges (zero if the room is a whole multiple of the pitch); diagonal cuts every tile touching a wall | geometry of your room |
| Suggested wastage % | `(ceil(cut tiles × loss per cut tile) + ceil(base tiles × breakage %)) ÷ base tiles` | derived, both allowances **editable** |
| Loss per cut tile | straight 10%, offset 20%, diagonal 40% | **trade allowance, not product data** — editable, printed on the quote with that caveat |
| Breakage & handling | 3% of base tiles | **trade allowance** — editable |
| Attic stock from the same lot | 5% of the job, minimum 2 pieces; shortfall converted to extra boxes | trade practice, stated on the quote |
| Paint litres | `ceil(area ÷ coverage)` per coat, × coats; tins = `ceil(litres ÷ tin size)` | coverage is **yours to enter** |
| Adhesive / grout | `ceil(area × kg/m²)`, bags = `ceil(kg ÷ bag size)` | consumption is **yours to enter** |
| Skirting | run = perimeter − openings; pieces = `ceil(run ÷ tile length)`; tiles = `ceil(pieces ÷ strips per tile)`, added to the box count | arithmetic |
| Unit conversion | 1 ft = 304.8 mm exactly, rounded half away from zero | definition |
| Money | integer paise / centavos; amount = quantity × unit rate, so nothing is rounded inside a total | arithmetic |

### Figures this tool refuses to invent

Coverage per litre, adhesive and grout consumption, pieces per box, bag and tin sizes are
**brand datasheet values**. They are printed on the tin, the bag and the carton, and they
differ by product, surface, trowel notch and bed thickness. This tool ships none of them
and assumes none:

- leave coverage blank and the result says **"no coverage figure entered"** and shows no
  litres at all — there is no silent default;
- the **"Load example figures"** button fills round numbers clearly labelled as an example,
  and leaves the quote in DRAFT;
- until you tick **"I have checked these figures against the product label or datasheet"**,
  the printed quote carries a **DRAFT — NOT FOR ORDERING** stamp that names what is
  unconfirmed.

An authoritative-looking wrong coverage figure is worse than an empty field.

## Install and run

Nothing to install. Open `index.html` in a browser, or use the live link above.

To run it locally and run the tests:

```sh
git clone https://github.com/Sreenivas-Sadhu-Prabhakara/tiletally-tile-paint-flooring-estimator.git
cd tiletally-tile-paint-flooring-estimator

node --test            # 37 tests over the estimating logic
python3 -m http.server 8000     # then open http://127.0.0.1:8000/
```

The arithmetic lives in `assets/estimator.js` as pure functions with no DOM and no
network; `test/estimator.test.js` exercises them directly with `node --test`. `assets/app.js`
only reads fields, renders the result panel and builds the printable quote.

### Worked example

A 4.0 × 3.0 m living room, 600 × 600 mm tile on a 2 mm joint, laid diagonally, 4 pieces per
box; 3 m walls with one 900 × 2100 door and two 1200 × 1200 windows, two coats at 11 m²/L
in 4 L tins; adhesive 4.5 kg/m² in 20 kg bags, grout 0.5 kg/m² in 5 kg bags; 100 mm
skirting (figures entered by hand — they are an example, not a product's data):

- floor 12.00 m² ÷ 0.36 m² = **34 tiles** base
- grid on a 602 mm pitch: 7 × 5 = 35; a diagonal lay cuts the 20 tiles touching a wall
- suggested wastage = `ceil(20 × 40%) + ceil(34 × 3%)` = 8 + 2 = 10 tiles ÷ 34 = **29.42%**
  (the percentage is rounded up, so applying it back gives `ceil(34 × 29.42%)` = 11 tiles)
- skirting: 13.10 m run ÷ 600 mm = 22 pieces ÷ 6 strips per tile = **4 tiles**
- tiles needed = 34 + 11 + 4 = 49 → ÷ 4 per box → **13 boxes** (52 pcs, 3 spare)
- adhesive 54.00 kg → **3 bags**; grout 6.00 kg → **2 bags**
- walls 42.00 m² − 4.77 m² of openings = 37.23 m² → 3.39 L/coat × 2 = 6.77 L → **2 tins**

## Scope and accuracy — what it does **not** do

- **It does not know any brand's product.** Coverage, consumption, pieces per box and pack
  sizes are yours to enter and yours to verify.
- **Rectangular areas only.** Split an L-shaped room into rectangles and estimate each one
  — but order the whole job on one lot. Columns, alcoves, wardrobes, niches, stair treads
  and curved walls are not handled.
- **Three lay patterns.** Herringbone, basketweave, modular / multi-size and mixed-format
  lays have different cut waste and are deliberately not offered rather than approximated.
- **The wastage allowances are rules of thumb, not measurements.** Loss per cut tile and
  breakage are trade allowances set conservatively, because under-ordering forces a top-up
  from another dye lot. Adjust them to your own experience; the quote prints whatever you
  used.
- **Not included:** levelling screed, primer, sealer, waterproofing, spacers, trims and
  profiles, labour, freight, and tax. Prices are plain unit rates; no GST or VAT is applied
  and no discount logic exists.
- **It does not make anyone compliant with anything,** and it is not a specification. It is
  an estimating aid for the counter.
- **It never claims a figure it does not have.** Anything missing is listed as a figure the
  tool could not work out, on screen and on the printed quote.

## Related Open MSME tools

- [RebarCalc — bar bending schedule & steel weight](https://sreenivas-sadhu-prabhakara.github.io/rebarcalc-bbs-steel-weight/)
- [MixMate — concrete & mortar calculator](https://sreenivas-sadhu-prabhakara.github.io/mixmate-concrete-mortar-calculator/)
- [All Open MSME tools](https://sreenivas-sadhu-prabhakara.github.io/openmsme/)

## Licence

MIT — see [LICENSE](LICENSE).

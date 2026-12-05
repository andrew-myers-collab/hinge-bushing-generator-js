CAUTION: Do not use a printed bushing where a failure can drop a door, gate, or lid onto a person. This is a demonstration and is not load rated.

# hinge-bushing-generator-js

[![ci](https://github.com/andrew-myers-collab/hinge-bushing-generator-js/actions/workflows/ci.yml/badge.svg)](https://github.com/andrew-myers-collab/hinge-bushing-generator-js/actions/workflows/ci.yml)

JavaScript port (Node 22, no dependencies) of `hinge-bushing-generator`, which is a Python tool.

## Problem

A worn or sagging hinge often needs a small bushing. A printed bushing comes out too tight or too loose, because each plastic shrinks by a different amount and each printer prints holes undersize. This tool computes the model dimensions of a flanged hinge bushing, with an optional tilted bore, from a few caliper measurements. It applies a per-material shrink and hole compensation, and it makes the parameters of a fit test coupon so you can measure the real fit before you print the bushing. This port has the checks and the math. It does not have the OpenSCAD models.

## Quick start

```
node bin/cli.js demo
node bin/cli.js presets
node bin/cli.js check samples/my_bushing.json
node bin/cli.js compute presets/HB-PLA-6.json
node bin/cli.js fit samples/coupon_results_ok.csv
node --test
```

Make the parameters of a coupon for a 6 mm pin and a 10 mm knuckle hole:

```
node bin/cli.js coupon --material PLA --pin 6.0 --knuckle 10.0 --out coupon.json
```

## Sample output

Output of `node bin/cli.js demo`:

```
Hinge bushing generator. Demonstration only. Not load rated.
Wrote presets/bushing_presets.json (5 synthetic presets, all valid)
HB-PLA-6  bore 6.250 -> 6.427  OD 10.100 -> 10.070  L 20.000 -> 20.020  tilt 2.0  min wall 1.574
Coupon results: pin clearance 0.15 mm (pin_fit 0.15), knuckle interference 0.10 mm (knuckle_fit 0.10)
```

Commands: `check FILE`, `compute FILE [--format text|json]`, `coupon --material M --pin P --knuckle K
[--hole-steps A:B:S] [--peg-steps A:B:S] [--out FILE]`, `fit RESULTS [--material M]`, `presets`, `demo`.

## Parameters

All lengths are in mm. Axes: the bushing axis is Z and the flange sits at z = 0.

| Key | Range | Meaning |
|---|---|---|
| `pin_diameter` | 2..25 | measured pin |
| `knuckle_bore` | 4..40 | measured hole in the hinge knuckle |
| `length` | 4..60 | bushing length |
| `flange_diameter` | 0, or knuckle_bore + 2..+ 20 | 0 means no flange |
| `flange_thickness` | 0.8..4 | flange thickness |
| `tilt_deg` | 0..8 | bore tilt about X through mid-length |
| `pin_fit` | `slip` 0.10, `running` 0.25, `loose` 0.40, or a number (-0.2..1) | pin clearance |
| `knuckle_fit` | `press` 0.10, `snug` 0.00, or a number (-0.5..1) | interference in the knuckle |
| `material` | key in `materials.json` | shrink and offset profile |
| `fn` | 24..128 | polygon sides |
| `line_width` | 0.3..0.8 | your slicer line width |

The fit names are demo allowances. They are not ISO 286 fits, and the tool does not use ISO 286 tolerance tables.

## How to measure

Measure the pin with a caliper at three places along its length and use the largest value. Measure the knuckle hole at the worn end and at the unworn end, and use the smaller value. Measure to 0.01 mm. Both numbers are the measured values, not the nominal sizes.

## Compensation formulas

Target bore `d_t = pin + pin clearance`. Target outer `D_t = knuckle + knuckle interference`. Shrink factors are `kxy = 1 + shrink_xy_pct / 100` and `kz = 1 + shrink_z_pct / 100`. Model dimensions, in this fixed order:

- bore `d_m = (d_t + hole_offset) * kxy / cos(180 / fn)`
- outer `D_m = (D_t - outer_offset) * kxy`
- flange `F_m = flange_diameter * kxy`; length `L_m = length * kz`; flange thickness `* kz`

The offset is a size in the printed part, so it goes in before the shrink scales the whole part. The polygon factor is a correction of the model itself, so it goes last. The bore uses it because a printed polygon hole has its vertices on the circle and its flats inside the circle. The outer diameter does not use it.

## Tilted bore and min wall

The bore axis turns `tilt_deg` about X through z = L/2. End offset `e = (L/2) * tan(tilt)`. Min wall at target dimensions: `w_min = D_t/2 - e - (d_t/2) / cos(tilt)`. A bushing with a tilt and no flange has no direction mark, so mark the +Y side with a pen before you remove it from the printer (HBG014).

## Coupon workflow

1. Run `coupon` to write the OpenSCAD parameter file. The default hole steps are -0.20 to +0.50 in 0.05 mm steps (15 holes). The default peg steps are -0.10 to +0.20 in 0.05 mm steps (7 pegs).
2. Push the real pin into each printed hole. Grade each hole `no_fit`, `tight`, `slip`, or `loose`.
3. Press each printed peg into the real knuckle. Grade each peg `slip`, `tight`, or `no_fit` (`loose` is also accepted).
4. Write `kind,step_mm,result` rows, for example `hole,0.15,tight`. See `samples/coupon_results_ok.csv`.
5. Run `fit results.csv`. Copy the two numbers into `pin_fit` and `knuckle_fit` of your bushing file.

The pin clearance is the smallest hole step graded `slip`. The knuckle interference is the largest peg step graded `tight`.

## Check table

| ID | Severity | Meaning |
|---|---|---|
| HBG001 | error | unknown key |
| HBG002 | error | missing key |
| HBG003 | error | value is not a number |
| HBG004 | error | value out of range |
| HBG005 | error | unknown name or material |
| HBG010 | error | min wall under two line widths |
| HBG011 | error | no wall left between bore and outer (HBG010 is not also reported) |
| HBG012 | warning | flange lip under two lines wide |
| HBG013 | warning | length / pin_diameter over 6; the print may warp |
| HBG014 | warning | tilt without a flange |
| FIT001 | warning | results not monotonic |
| FIT002 | error | no hole graded `slip`, or no peg graded `tight` |
| FIT003 | error | step not in the coupon step list, or duplicate step |

Exit codes: 0 OK or warnings only; 1 any error finding; 2 usage error, unknown material, or unreadable input.

## Design notes

- `src/hbg.js`: rules, formulas, coupon and fit logic. `src/cli.js`: argument parser and commands. `src/pyfmt.js`: number formats. `src/csv.js`: small CSV reader.
- The original is Python. Python and JavaScript print some numbers differently, so `src/pyfmt.js` has small helpers: fixed-point text that rounds exact ties to even, Python `repr` of a float, and `g` format. This keeps the text output equal to the original.
- The JSON reader uses the source text of each number (`JSON.parse` reviver, Node 22) to know if a value was written as `6.0` or `6`. The messages and the JSON report depend on it.
- The tests compare the port with golden files made by the original (`golden/`), 25 cases. A check on 150 random input files, run on both programs, gave identical output for `check`, `compute`, and `compute --format json`. That check is not part of the repository.

## Differences from the original

- Not ported: `render` (it needs OpenSCAD), the STL and PNG checks, `bushing.scad`, `coupon.scad`, and `tools/gen_samples.py`. The `render` command gives a usage error (exit 2).
- Added: the `demo` command. It runs `presets`, `compute presets/HB-PLA-6.json`, and `fit samples/coupon_results_ok.csv`.
- Error text of an unreadable file or of bad JSON comes from Node, so it differs from the Python text. The exit code is the same (2).
- A missing `materials.json` gives exit 2. The original stops with a Python error.
- A row with too few columns in a results file gives exit 2 (bad row). The original stops with a Python error.
- JSON with `NaN` or `Infinity` words is rejected by Node. The original accepts them.
- In a JSON object with keys that are whole numbers, JavaScript lists those keys first. The order of HBG001 findings can differ in that case.
- In `compute --format json`, a number that the original prints as an integer is kept as an integer only for `d_t` and `D_t` (the only values that can be integers there).
- The `%g` text in the HBG004 flange message uses 6 significant digits, as Python does.

## Limits

- The material values in `materials.json` are demo defaults, not measured data. Replace them with your own coupon results.
- No load, wear, or friction calculation. No strength claim. FDM printers only. Round pins only.
- This tool is a planning aid and does not make a printed part safe.
- Node 22 or newer.

All data is synthetic.

## References

- ISO 286-1:2010 (hole-basis, clearance and interference terms only) and ISO 286-2:2010 (named only; its tolerance tables are not used).
- ISO 4379:2024, source of the flanged bush shape names; no dimensions taken.
- ISO 294-4:2018, the definition of shrinkage percentage only; the FDM values here are not from it.
- nophead, "Polyholes" (HydraRaptor blog, 2011): the 1 / cos(180 / n) hole correction.

## License

MIT. See `LICENSE`.

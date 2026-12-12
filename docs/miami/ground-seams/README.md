# Miami bridge and wall heights

[Venetian shared fill](https://goytheftauto.live/?at=1969.465,-9983.175) · [Venetian east approach](https://goytheftauto.live/?at=3220.48,-10064.56) · [River south bank](https://goytheftauto.live/?at=-1220,-7608) · [MacArthur](https://goytheftauto.live/?at=macarthur) · [Lummus Park](https://goytheftauto.live/?at=lummus-park)

## What needs attention

Three of 63 planned endpoints differ from the packed ground by more than 0.3 m. **Two locations need review** before using these heights to place the ramps. All three samples are on the packed field's flat water value. The original profiles use NOAA raster heights at these landings. Confirm the land mask and resolution at the edge before changing a measured deck.

| Structure and end | Local x, z (m) | Ramp (m NAVD88) | Packed field (m NAVD88) | Difference (m) |
|---|---:|---:|---:|---:|
| 874471 start and 874472 end | −2530.535, −1795.175 | 1.530 | −0.250 | +1.780 |
| 874481 start | −1279.52, −1876.56 | 1.113 | −0.250 | +1.363 |

[All 92 original ends](approaches.csv) · [63 physical landings](landings.csv) · [Every wall exception](walls.csv) · [Totals and input digest](summary.json)

## Scope and method

This offline comparison uses the proposed physical profiles in [#1709](https://github.com/BigOleHealz/Video-Game/pull/1709) and the packed terrain and waterfront on main at `2c95474a`. All coordinates in the registers are packet-local metres, east and south from Ocean Drive at 5th Street. Heights use NAVD88 throughout. A positive ramp difference means the ramp is higher. A positive wall deficit means the ground is higher. Classification uses unrounded values. Display values in the CSV files are rounded to five decimal places for reproducibility, with no implication of survey accuracy.

- The 46 source intervals in eight corridors have 92 ends. Of these, 62 have original outer controls. Each source end maps to its physical deck by interval ID and projected station. Stations within 1 m of a physical end select that landing, including reverse ways. The 23 internal ends stay on the continuous deck. The remaining ends map to 52 comparisons within tolerance, 3 above tolerance, 10 without packed coverage and 4 continuations over water. All original controls remain visible beside the effective ends.
- Checking each physical landing once also covers added structures. Of 63 landings, 48 match within 0.3 m, 3 exceed it, 8 lack packed terrain and 4 continue over water. All 48 in-range heights came from this same packed field. Agreement checks the data path, with no independent evidence of survey accuracy.
- The wall check visits each vertex of all 1,984 hard edges, including both records at shared endpoints. At corners it bisects the incident unit normals, uses the mapped land polygon to choose the inland side and samples exactly 2 m behind the edge. It uses the crest in force at that station, including measured subintervals. Of 5,546 vertices, 4,153 meet or exceed ground, 681 have a lower crest and 712 cannot be checked. The latter include 474 without terrain coverage, 226 with only sea-level padding and 12 whose sample falls outside mapped land. A missing check never counts as a pass. The largest deficit is 3.916 m at two estimated crests, vertex 1 of `sw-5c-miami-river-south-016-011` and vertex 0 of `c261455-1-2-est.69`.
- The measured river south-bank control `sw-5c-miami-river-south-032-005` has a crest of 1.081 m, above the two inland samples at 0.678 m and 0.552 m.

## Remaining dependencies

The prior [ground report](../ground-report.md) sampled medians near joins. This register checks the proposed outer landing heights and exact 2 m inland samples. The live ground field and datum change belong to #1338. The current runtime still uses the flat datum. #1340 and #1341 are closed, while #1338 and #1339 remain open. Recheck the MI3 quay and MI4 deck tests with the final datum, verify which tables the built beach, quay and ramps consume, then capture the actual corridor ends and river quay on Low and Medium at both hours. Until then #1217 stays open.

## Reproduce

Use the Miami Python environment with NumPy and Shapely 2. While the bridge profiles are pending, read the pinned survey commit without switching branches.

```sh
git fetch origin refs/pull/1709/head
git show ffde80a7f05a66a260f304d10975f4926bc18ee7:assets/miami/crossings.json > /tmp/miami-profiles.json
python3 tools/miami/py/seam_audit.py --profiles /tmp/miami-profiles.json --check
python3 -m unittest discover -s tools/miami/py -p 'test_seam*.py'
```

After the surveyed profiles land, omit `--profiles` to use the working tree. Omit `--check` to regenerate the registers and inspect the diff.

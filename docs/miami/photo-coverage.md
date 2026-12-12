# Miami landmark photo coverage

Generated for [#1345](https://github.com/BigOleHealz/Video-Game/issues/1345). Run `node --experimental-strip-types tools/miami/src/photo-coverage.ts` from the repository root.

This offline inventory joins `landmarks.json`, `photo-register.json` and `photo-credits.json` in `assets/miami/`. It excludes North Squared, fallback links and separate civic and venue collections. It fetches no images and verifies no URLs.

- 147 landmarks have 449 references, counted once per landmark and photo ID. The visual register marks 326 strong and usable, and 449 references as unverified.
- 269 candidates have a capture year, a Commons file or Flickr photo page, a CC0, public domain, CC BY or CC BY-SA label, and a matching credit with a licence URL.
- Exclusions from the strong set, in order of first failure, are 28 licence, 22 source, 5 credit or shared date conflict, and 2 missing year.
- 176 candidates have a subject audit of `confirmed` or `visual-consistent`. The checked column records that earlier audit. Link availability, usage rights and exact viewpoints still need independent review.
- 104 landmarks lack a night candidate. 18 of 66 mainland towers lack even one subject-checked candidate.

## Mainland towers without a subject-checked candidate

`1428-brickell`, `avenue-brickell-tower`, `baccarat`, `brickell-heights-north-tower`, `brickell-heights-south-tower`, `downtown-5th-east-tower`, `downtown-5th-west-tower`, `downtown-6th`, `e11even-beyond`, `e11even-hotel`, `legacy-hotels-and-residences`, `mercedes-benz-places`, `okan-tower`, `plaza-on-brickell-tower-ii`, `santander-tower`, `una-residences`, `vizcayne-north-tower`, `vizcayne-south-tower`

## References held for review

Each photo ID has one credit across all landmarks. We set aside all references to an ID when the credit is missing, the metadata disagrees with the credit or the capture years conflict.

- `p-1e83be6355` — `1428-brickell`, `cipriani`
- `p-980fd39815` — `marquis`, `one-thousand-museum`, `ten-museum-park`

## Construction and lifeguard stations

Construction candidates require a capture month in 2025 or 2026. A date alone cannot establish crane position or height.

| Tower | Construction capture dates |
| --- | --- |
| `1428-brickell` | Missing |
| `baccarat` | Missing |
| `cipriani` | Missing |
| `downtown-6th` | Missing |
| `e11even-beyond` | 2025-07-12 |
| `legacy-hotels-and-residences` | Missing |
| `lofty-brickell` | 2025-08-02, 2026-02-21 |
| `mercedes-benz-places` | Missing |
| `okan-tower` | Missing |
| `santander-tower` | Missing |
| `waldorf-astoria` | 2026-07-04, 2026-10-19 |

The following stations have no street candidate from 2022 onward. Check the front and paint scheme manually for the others.

`lifeguard-10th`, `lifeguard-12th`, `lifeguard-13th`, `lifeguard-14th`, `lifeguard-15th`, `lifeguard-17th`, `lifeguard-5th`, `lifeguard-8th`, `lifeguard-lincoln`

## Landmark inventory

A zero in the Night column identifies each missing night view. Street, aerial and night count only explicit view labels among candidates. Street may show any face. The register does not reliably distinguish front, side and corner views or establish perpendicular shaft angles. Unclassified photos still count toward the three-photo target.

### brickell

| Landmark | Kind | References | Candidates | Checked | Street | Aerial | Night |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| `1010-brickell` | tower | 4 | 4 | 3 | 0 | 0 | 1 |
| `1428-brickell` | tower | 3 | 0 | 0 | 0 | 0 | 0 |
| `1450-brickell` | tower | 2 | 2 | 2 | 2 | 0 | 0 |
| `830-brickell` | tower | 4 | 4 | 3 | 0 | 0 | 1 |
| `avenue-brickell-tower` | tower | 1 | 0 | 0 | 0 | 0 | 0 |
| `baccarat` | tower | 4 | 0 | 0 | 0 | 0 | 0 |
| `brickell-city-centre` | complex | 3 | 1 | 1 | 0 | 0 | 1 |
| `brickell-city-centre-east` | tower | 2 | 2 | 1 | 2 | 0 | 0 |
| `brickell-city-centre-reach` | tower | 2 | 2 | 1 | 2 | 0 | 0 |
| `brickell-city-centre-rise` | tower | 2 | 2 | 1 | 2 | 0 | 0 |
| `brickell-flatiron` | tower | 4 | 2 | 1 | 0 | 0 | 1 |
| `brickell-heights-north-tower` | tower | 3 | 2 | 0 | 1 | 0 | 1 |
| `brickell-heights-south-tower` | tower | 3 | 2 | 0 | 1 | 0 | 1 |
| `brickellhouse` | tower | 2 | 2 | 1 | 2 | 0 | 0 |
| `cipriani` | tower | 2 | 1 | 1 | 0 | 0 | 0 |
| `echo-brickell` | tower | 3 | 3 | 2 | 1 | 0 | 1 |
| `four-seasons` | tower | 9 | 6 | 5 | 0 | 1 | 1 |
| `icon-brickell-north-tower` | tower | 5 | 2 | 1 | 0 | 0 | 1 |
| `icon-brickell-south-tower` | tower | 4 | 2 | 1 | 0 | 0 | 1 |
| `icon-brickell-viceroy` | tower | 4 | 1 | 1 | 0 | 0 | 0 |
| `infinity-at-brickell` | tower | 3 | 2 | 1 | 1 | 0 | 0 |
| `jade-at-brickell-bay` | tower | 5 | 4 | 1 | 2 | 0 | 1 |
| `lofty-brickell` | tower | 2 | 2 | 2 | 0 | 0 | 0 |
| `mandarin-oriental-miami` | hotel | 0 | 0 | 0 | 0 | 0 | 0 |
| `mercedes-benz-places` | tower | 2 | 0 | 0 | 0 | 0 | 0 |
| `miami-river-phase-1` | tower | 4 | 3 | 3 | 0 | 0 | 0 |
| `panorama-tower` | tower | 5 | 4 | 4 | 0 | 0 | 1 |
| `plaza-on-brickell-tower-i` | tower | 2 | 2 | 1 | 2 | 0 | 0 |
| `plaza-on-brickell-tower-ii` | tower | 2 | 1 | 0 | 1 | 0 | 0 |
| `santa-maria` | tower | 3 | 2 | 1 | 1 | 0 | 1 |
| `santander-tower` | tower | 1 | 0 | 0 | 0 | 0 | 0 |
| `sls-brickell` | tower | 3 | 3 | 3 | 0 | 0 | 0 |
| `sls-lux-brickell` | tower | 4 | 3 | 1 | 2 | 0 | 1 |
| `solitair-brickell` | tower | 3 | 2 | 2 | 1 | 0 | 0 |
| `una-residences` | tower | 1 | 0 | 0 | 0 | 0 | 0 |

### downtown

| Landmark | Kind | References | Candidates | Checked | Street | Aerial | Night |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| `50-biscayne` | tower | 4 | 2 | 1 | 0 | 0 | 1 |
| `900-biscayne-bay` | tower | 4 | 3 | 2 | 0 | 0 | 1 |
| `adrienne-arsht-center` | public | 0 | 0 | 0 | 0 | 0 | 0 |
| `alfred-i-dupont-building` | public | 0 | 0 | 0 | 0 | 0 | 0 |
| `aston-martin-residences` | tower | 3 | 3 | 3 | 0 | 0 | 0 |
| `avant-at-met-square` | tower | 5 | 4 | 4 | 0 | 0 | 0 |
| `bayside-marketplace` | venue | 0 | 0 | 0 | 0 | 0 | 0 |
| `bezel-at-miami-worldcenter` | tower | 2 | 1 | 1 | 1 | 0 | 0 |
| `downtown-1st` | tower | 2 | 2 | 1 | 2 | 0 | 0 |
| `downtown-5th-east-tower` | tower | 2 | 0 | 0 | 0 | 0 | 0 |
| `downtown-5th-west-tower` | tower | 1 | 0 | 0 | 0 | 0 | 0 |
| `downtown-6th` | tower | 1 | 0 | 0 | 0 | 0 | 0 |
| `e11even-beyond` | tower | 5 | 1 | 0 | 0 | 0 | 0 |
| `e11even-hotel` | tower | 4 | 0 | 0 | 0 | 0 | 0 |
| `elser-hotel-and-residences` | tower | 3 | 3 | 1 | 2 | 0 | 0 |
| `epic-residences` | tower | 2 | 2 | 1 | 1 | 0 | 0 |
| `freedom-tower` | public | 9 | 5 | 4 | 2 | 0 | 1 |
| `frost-science` | public | 0 | 0 | 0 | 0 | 0 | 0 |
| `ivy` | tower | 2 | 2 | 1 | 1 | 0 | 1 |
| `kaseya-center` | venue | 0 | 0 | 0 | 0 | 0 | 0 |
| `legacy-hotels-and-residences` | tower | 2 | 0 | 0 | 0 | 0 | 0 |
| `marina-blue` | tower | 5 | 4 | 1 | 2 | 0 | 1 |
| `marquis` | tower | 4 | 2 | 2 | 0 | 0 | 0 |
| `maurice-a-ferre-park` | public | 0 | 0 | 0 | 0 | 0 | 0 |
| `met-2-marriott-marquis` | tower | 3 | 3 | 1 | 2 | 0 | 0 |
| `miami-dade-county-courthouse` | public | 0 | 0 | 0 | 0 | 0 | 0 |
| `miami-tower` | tower | 9 | 4 | 4 | 0 | 0 | 2 |
| `miami-world-towers-1` | tower | 4 | 4 | 4 | 0 | 0 | 0 |
| `mint-at-riverfront` | tower | 3 | 3 | 1 | 1 | 0 | 1 |
| `natiivo` | tower | 7 | 7 | 3 | 4 | 0 | 0 |
| `okan-tower` | tower | 2 | 0 | 0 | 0 | 0 | 0 |
| `olympia-theater` | public | 0 | 0 | 0 | 0 | 0 | 0 |
| `one-thousand-museum` | tower | 5 | 2 | 2 | 0 | 0 | 0 |
| `paramount-worldcenter` | tower | 5 | 4 | 3 | 1 | 0 | 0 |
| `parkline-south` | tower | 3 | 1 | 1 | 1 | 0 | 0 |
| `perez-art-museum` | public | 0 | 0 | 0 | 0 | 0 | 0 |
| `southeast-financial-center` | tower | 7 | 6 | 5 | 0 | 0 | 1 |
| `stephen-p-clark-center` | public | 3 | 3 | 1 | 2 | 0 | 1 |
| `ten-museum-park` | tower | 4 | 2 | 1 | 1 | 0 | 0 |
| `vizcayne-north-tower` | tower | 4 | 3 | 0 | 2 | 0 | 1 |
| `vizcayne-south-tower` | tower | 4 | 3 | 0 | 2 | 0 | 1 |
| `waldorf-astoria` | tower | 6 | 5 | 5 | 0 | 0 | 0 |
| `wells-fargo-center` | tower | 6 | 4 | 3 | 0 | 0 | 1 |
| `wind` | tower | 3 | 3 | 1 | 2 | 0 | 1 |

### south-beach

| Landmark | Kind | References | Candidates | Checked | Street | Aerial | Night |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| `1111-lincoln-road` | public | 0 | 0 | 0 | 0 | 0 | 0 |
| `abbey-brewing` | nightlife | 0 | 0 | 0 | 0 | 0 | 0 |
| `avalon` | hotel | 4 | 3 | 3 | 2 | 0 | 1 |
| `beacon` | hotel | 4 | 2 | 2 | 2 | 0 | 0 |
| `bodega-south-beach` | nightlife | 0 | 0 | 0 | 0 | 0 | 0 |
| `breakwater` | hotel | 3 | 3 | 3 | 0 | 0 | 0 |
| `cardozo` | hotel | 6 | 4 | 2 | 2 | 0 | 0 |
| `carlyle` | hotel | 5 | 5 | 4 | 0 | 0 | 2 |
| `casa-casuarina` | hotel | 4 | 3 | 3 | 0 | 0 | 1 |
| `clevelander` | hotel | 5 | 3 | 1 | 2 | 0 | 1 |
| `clevelander-beach-club` | nightlife | 0 | 0 | 0 | 0 | 0 | 0 |
| `club-deuce` | nightlife | 0 | 0 | 0 | 0 | 0 | 0 |
| `colony` | hotel | 4 | 4 | 4 | 0 | 0 | 2 |
| `congress` | hotel | 4 | 1 | 1 | 0 | 0 | 0 |
| `crescent` | hotel | 6 | 4 | 1 | 3 | 0 | 0 |
| `deco-welcome-center` | public | 4 | 2 | 2 | 0 | 0 | 0 |
| `delano` | hotel | 5 | 4 | 3 | 0 | 0 | 1 |
| `edison` | hotel | 4 | 2 | 1 | 0 | 0 | 1 |
| `espanola-way` | street | 5 | 2 | 2 | 0 | 0 | 0 |
| `essex-house` | hotel | 6 | 4 | 1 | 2 | 0 | 1 |
| `fillmore` | theatre | 4 | 2 | 2 | 0 | 0 | 0 |
| `hispaniola` | residential | 2 | 0 | 0 | 0 | 0 | 0 |
| `holocaust-memorial` | public | 0 | 0 | 0 | 0 | 0 | 0 |
| `kent` | hotel | 5 | 2 | 2 | 0 | 0 | 0 |
| `kill-your-idol` | nightlife | 0 | 0 | 0 | 0 | 0 | 0 |
| `leslie` | hotel | 5 | 4 | 2 | 2 | 0 | 1 |
| `lifeguard-10th` | lifeguard-station | 3 | 1 | 1 | 1 | 0 | 0 |
| `lifeguard-12th` | lifeguard-station | 3 | 0 | 0 | 0 | 0 | 0 |
| `lifeguard-13th` | lifeguard-station | 4 | 1 | 0 | 1 | 0 | 0 |
| `lifeguard-14th` | lifeguard-station | 3 | 1 | 0 | 1 | 0 | 0 |
| `lifeguard-15th` | lifeguard-station | 3 | 0 | 0 | 0 | 0 | 0 |
| `lifeguard-17th` | lifeguard-station | 2 | 0 | 0 | 0 | 0 | 0 |
| `lifeguard-5th` | lifeguard-station | 3 | 0 | 0 | 0 | 0 | 0 |
| `lifeguard-6th` | lifeguard-station | 3 | 1 | 0 | 1 | 0 | 0 |
| `lifeguard-8th` | lifeguard-station | 5 | 0 | 0 | 0 | 0 | 0 |
| `lifeguard-lincoln` | lifeguard-station | 2 | 0 | 0 | 0 | 0 | 0 |
| `lincoln-theatre` | theatre | 5 | 3 | 1 | 2 | 0 | 0 |
| `lost-weekend` | nightlife | 0 | 0 | 0 | 0 | 0 | 0 |
| `m2` | nightlife | 0 | 0 | 0 | 0 | 0 | 0 |
| `majestic` | hotel | 3 | 3 | 3 | 0 | 0 | 0 |
| `mangos` | nightlife | 0 | 0 | 0 | 0 | 0 | 0 |
| `marlin` | hotel | 5 | 4 | 4 | 0 | 0 | 0 |
| `miami-beach-botanical-garden` | public | 0 | 0 | 0 | 0 | 0 | 0 |
| `miami-beach-city-hall` | public | 0 | 0 | 0 | 0 | 0 | 0 |
| `miami-beach-convention-center` | public | 0 | 0 | 0 | 0 | 0 | 0 |
| `miami-beach-police-hq` | public | 0 | 0 | 0 | 0 | 0 | 0 |
| `miami-beach-post-office` | public | 3 | 2 | 1 | 2 | 0 | 0 |
| `national` | hotel | 5 | 2 | 1 | 0 | 0 | 1 |
| `netherland` | residential | 6 | 3 | 1 | 3 | 0 | 0 |
| `new-world-center` | public | 0 | 0 | 0 | 0 | 0 | 0 |
| `news-cafe` | venue | 0 | 0 | 0 | 0 | 0 | 0 |
| `ocean-rescue-hq` | public | 3 | 1 | 0 | 1 | 0 | 0 |
| `old-city-hall` | public | 0 | 0 | 0 | 0 | 0 | 0 |
| `palace` | nightlife | 0 | 0 | 0 | 0 | 0 | 0 |
| `park-central` | hotel | 5 | 4 | 2 | 2 | 0 | 1 |
| `pelican` | hotel | 3 | 3 | 3 | 0 | 0 | 0 |
| `raleigh` | hotel | 5 | 1 | 1 | 0 | 0 | 0 |
| `sagamore` | hotel | 7 | 2 | 1 | 2 | 0 | 0 |
| `shelborne` | hotel | 7 | 4 | 1 | 3 | 0 | 1 |
| `soundscape-park` | public | 0 | 0 | 0 | 0 | 0 | 0 |
| `tides` | hotel | 5 | 4 | 3 | 0 | 0 | 1 |
| `tiffany` | hotel | 6 | 2 | 2 | 2 | 0 | 0 |
| `twist` | nightlife | 0 | 0 | 0 | 0 | 0 | 0 |
| `victor` | hotel | 4 | 4 | 3 | 0 | 0 | 1 |
| `waldorf-towers` | hotel | 4 | 4 | 3 | 0 | 0 | 1 |
| `webster` | retail | 4 | 1 | 1 | 1 | 0 | 0 |
| `winter-haven` | hotel | 5 | 3 | 2 | 2 | 0 | 1 |
| `wolfsonian` | museum | 4 | 2 | 2 | 0 | 0 | 0 |

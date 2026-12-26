# Rivers, walls and traffic: the figures checked against their sources

The Phase 9 stages were built with figures cited from memory (`src/hydrology.js`, `src/earthworks.js`) or read once
(`src/traffic.js`). Each was looked up on 2026-12-25. Pages were read through a fetching tool that answers questions
about a page, so a value counts as confirmed only when that answer stated it. All these stages are off by default.

**CONFIRMED** the source says this. **CORRECTED** the source says otherwise, and the wording or value here was changed.
**JUDGEMENT** a design choice with no source. **UNVERIFIED** attributed to a source that could not be read for it.
No value in the code was changed: every correction is to a citation, a comment or a check's `basis`.

## Rivers (`src/hydrology.js`, `RIVERS`)

| Figure | Where | In the code | What the source says | Link | Verdict |
|---|---|---|---|---|---|
| Priority flood | file header, `river-drainage` basis | Barnes, Lehman & Mulla 2014 | A search lists the paper under this title; the paper itself was not opened | [arXiv 1511.04463](https://arxiv.org/pdf/1511.04463) | UNVERIFIED (authors, year) |
| Width grows with a square root | `riverWidth` | √ of the area drained | Downstream, width follows discharge to the power 0.5. The law is for discharge, not area; the comment now says so | [Leopold & Maddock 1953, USGS PP 252](https://www.arlis.org/docs/vol1/AK_Heritage/USGS/ProfPaper/2/ProfPaper-252.pdf) p. 16 | CORRECTED |
| Width per √km² | `widthPerRootKm2` | 8 m | Iowa streams, fitted: urban 16.05 A^0.341, other 8.09 A^0.454 (feet, square miles). That is 3.5 m and 1.6 m at 1 km², where the engine has 8 m | [Bonham 2022, tables 2 and 15](https://faculty.sites.iastate.edu/pmoore/files/inline-files/Bonham_thesis.pdf) | JUDGEMENT, wide |
| Depth to width | `depthPerWidth` | 0.1 | The same thesis's depth fits (1.69 A^0.207, 0.94 A^0.302) give a width 7 to 8 times the depth at 1 km² and 11 at 10 km² (computed here) | same | JUDGEMENT, plausible |
| Least width and depth | `minWidth`, `minDepth` | 2 m, 0.5 m | — | — | JUDGEMENT |
| Share that makes a river | `share` | 0.2 % of the plate | — | — | JUDGEMENT |
| Lake or filled hollow | `minLakeDepth` | 1 m | — | — | JUDGEMENT |
| Buildings from the bank | `setback` | 3 m | — | — | JUDGEMENT |
| Approach of a bridge | `ramp` | 8 % | — | — | JUDGEMENT |
| Water too deep to dig under | `deepest` | 4.5 m | — | — | JUDGEMENT |
| Islets left empty | `islet` | 5 % of the corners | — | — | JUDGEMENT |
| Freeboard of bridges | `river-crossings` basis | 0.15 of the relief, 3 m at most, to the deck | Texas gives no figure, but measures from design high water to the lowest part of the deck structure. The basis now says that it is a choice and measured to the deck | [TxDOT Hydraulic Design Manual, freeboard](https://www.txdot.gov/manuals/des/hyd/chapter-9--bridges/section-3--bridge-hydraulic-considerations/freeboard.html) | CORRECTED (basis) |

## Earthworks (`src/earthworks.js`, `EARTHWORKS`)

| Figure | Where | In the code | What the source says | Link | Verdict |
|---|---|---|---|---|---|
| Arterial grade | `arterial`, `street-grade` | 6 %; comment had "AASHTO 6–8 %" | Texas, urban arterials: 8 % (level) at 30 mph, 7 at 35–40, 6 at 45–50, 5 at 55–60; one more on rolling ground. 6 % is inside every limit up to 50 mph. AASHTO's own table was not read | [TxDOT Roadway Design Manual, table 4-11](https://www.txdot.gov/manuals/des/rdw/chapter-4--basic-design-criteria/4-8-vertical-alignment/4-8-1-grades.html) | CORRECTED (citation) |
| Local street grade | `local`, `street-grade` | 10 %; comment had "AASHTO … 10 %" | Texas, urban local streets: 8 % on any terrain. Colorado asks less than 8 % where there are trucks and otherwise refers to AASHTO's tables. No source read gives 10 % | same; [CDOT 2023 guide, ch. 4](https://www.codot.gov/business/designsupport/bulletins_manuals/2023-cdot-roadway-design-guide/chapter_4_facility_type_street.pdf) | CORRECTED (citation); value is a JUDGEMENT, see below |
| Sliding, base on soil | `friction` | 0.5; comment had "NAVFAC: 0.45–0.55 on clean coarse soils" | 0.45–0.55 is for clean fine to medium sand and silty medium to coarse sand; gravel and coarse sand have 0.55–0.60. NAVFAC itself was not read | [US Army Corps ETL 1110-3-446, table C-1](https://usacetechnicalletters.tpub.com/ETL-1110-3-446/ETL-1110-3-4460006.htm) | CORRECTED (citation); value CONFIRMED |
| Factors of safety | `overturning`, `sliding`, `wall-stability` | 2.0, 1.5 | The same two, for fill-type walls | [NYSDOT](https://dot.ny.gov/node/9876) | CONFIRMED |
| Surcharge | `surcharge`, `wall-stability` | 12 kPa | 250 psf, which is 11.97 kPa | same | CONFIRMED |
| Friction angle | `soil.phi`, `wall-stability` | 30° | 30° for retained and foundation soil (New York takes 34°) | [TxDOT Geotechnical Manual](https://www.txdot.gov/manuals/brg/geo/chapter-6--retaining-walls/section-3--design-considerations/design-criteria-for-specific-wall-types.html) | CONFIRMED |
| Unit weight of backfill | `soil.gamma` | 18 kN/m³ | 120 pcf (18.9) in Texas, 125 pcf (19.6) in New York. At 18.85 the bases of walls 1.5 to 8 m high come out the same or 5 cm wider | both above | JUDGEMENT, a little light |
| Concrete | `concrete` | 24 kN/m³ | 24 plain, 1 more when reinforced. The lighter figure is the safe side: the wall holds by its weight | [EN 1991-1-1 table A.1, as reported in New Steel Construction](https://www.newsteelconstruction.com/wp/theyve-changed-the-density-of-concrete-or-have-they/) (the standard is sold, not read) | CONFIRMED, second-hand |
| Side slope | `slope` | 1.5 out to 1 up | 2 to 1 or flatter is routine up to 3 m; anything steeper wants a stability analysis, though 1.5 occurs in mountains | [Caltrans, Embankments](https://dot.ca.gov/-/media/dot-media/programs/engineering/documents/geotechnical-services/202601-gm-embankments-a11y.pdf) | JUDGEMENT, steep, see below |
| Rankine's coefficient | `wallForces` | (1 − sin φ)/(1 + sin φ) | Standard theory; no source opened for it | — | UNVERIFIED |
| Wall from | `wallAt` | 1.5 m | — | — | JUDGEMENT |
| Foundation depth | `footing` | 0.6 m | — | — | JUDGEMENT |
| Stem, toe, wall sections | `wallForces`, `section` | H/12 (0.3 m at least), a quarter of the base, 10 m | — | — | JUDGEMENT |

## Signals (`SIGNALS`)

| Figure | Where | In the code | What the source says | Link | Verdict |
|---|---|---|---|---|---|
| Best cycle | `websterCycle` | (1.5 L + 5)/(1 − Y) | The same, equation 6-1 | [FHWA Signal Timing Manual, ch. 6](https://ops.fhwa.dot.gov/publications/fhwahop08024/chapter6.htm); [TTI 30-1](https://library.ctr.utexas.edu/hostedPDFs/tti/30-1.pdf) p. 16 | CONFIRMED |
| Cycle limits | `cycleMin`, `cycleMax`, `signal-delay` | 60 s, 120 s | 60 s shortest in the HCM quick method; four legs generally not over 120 s. The basis always said "60–120 s", even when the profile set others: it now prints those used | same, §6.6.2 | CONFIRMED; basis CORRECTED |
| Lost time | `lostPerPhase` | 4 s a phase | HCM default, 4 s | [same manual, ch. 3](https://ops.fhwa.dot.gov/publications/fhwahop08024/chapter3.htm) §3.3.3 | CONFIRMED |
| Saturation flow | `satFlow` | 1,800 veh/h a lane | 1,800 as the practical value, 1,900 ideal | same, §3.4.3 and §3.3.2 | CONFIRMED |
| Levels of service | `signal-delay` | D to 55 s, E to 80 s | The same | same, table 3-3 | CONFIRMED |
| Least green | `minGreen` | 7 s | 7 to 15 s, major arterial at 40 mph or less | [same manual, ch. 5](https://ops.fhwa.dot.gov/publications/fhwahop08024/chapter5.htm) table 5-3 | CONFIRMED |
| Webster's delay, first two terms | `websterDelay` | C(1−λ)²/2(1−λx) + x²/2q(1−x) | The same (p. 11, with a factor 0.9 in place of the third term) | TTI 30-1 | CONFIRMED |
| Webster's delay, third term | `websterDelay` | 0.65 (C/q²)^⅓ x^(2+5λ) | Garbled in both copies. They put it at 10–15 % and 5–15 % of the delay; the coded term is 9 % at the median and 2 to 15 % over 27 cases (C 60–120 s, λ 0.3–0.7, x 0.5–0.9, 1,800 veh/h) | TTI 30-1; [Akgüngör](https://nacto.org/wp-content/uploads/analytical_delay_models_for_signalized_intersections_akgungor.pdf) | UNVERIFIED in print, right size |
| Queue past saturation | `maxSaturation`, `overHours` | half the overload for an hour, from x = 0.95 | Steady-state formulas run to infinity at capacity; the overflow queue grows linearly with time and overload. No printed formula was read | Akgüngör | JUDGEMENT |
| Left twice right | `leftTurnSec`, `rightTurnSec` | 10 s, 5 s | Two standard penalties, one, and none straight on. No seconds given | [Rodrigue](https://transportgeography.org/contents/methods/network-data-models/turn-penalty-intersection/) | ratio CONFIRMED; seconds JUDGEMENT |
| Which junctions | `volumeRatio`, `arterials`, `signals` | 3 arterial legs, or 4 ways and v/c over 0.3 | MUTCD's warrants count vehicles (500 and 150 an hour for eight hours, for one lane each way) and none uses v/c. The basis now says that the rule is the engine's | [MUTCD 2009, ch. 4C](https://mutcd.fhwa.dot.gov/htm/2009/part4/part4c.htm) | JUDGEMENT; basis CORRECTED |

## Parking (`PARKING`)

| Figure | Where | In the code | What the source says | Link | Verdict |
|---|---|---|---|---|---|
| Office spaces | `jobSpacesPerKsf` | 3; 2 × 70 % and × 60 % | Proposed: 3 per 1,000 sq ft up to 50,000 sq ft, 2 above; 70 % near a station (60–80), 60 % in transit-oriented centres (50–70). The basis now says "proposed" | [Fairfax County, Parking Reimagined](https://www.fairfaxcounty.gov/planning-development/sites/planning-development/files/assets/documents/zoning/parking-reimagined/parking-comparison.pdf) | CONFIRMED |
| Flats | `dwellingSpaces` | 1.3; × 70 % and × 60 % | 1.3 proposed; 60–80 % and 50–70 % of it: the code takes the middles | same | CONFIRMED |
| Visitors | `visitorSpaces` | 0.2 | 0.2 for attached houses, 0.3 near stations. None given for flats | same | CONFIRMED, applied to flats by choice |
| Time to pass a space | `passSeconds` | 1.8 s, and 1/(1 − occupancy) passed | The same. Simulated searches take 1.4 times as long at 2/3 full, 3.1 at 5/6, 8.5 at 11/12 | [Arnott & Williams 2016](https://webarchive.ucr.edu/economics.ucr.edu/repec/ucr/wpaper/201611.pdf) | CONFIRMED, known to run low |
| Search when full | `fullSearchMin` | 8.1 min | Sixteen studies, 1927 to 2001: about eight minutes. The decimal was not seen; that the average stands for "just full" is a choice | [Shoup 2007](https://escholarship.org/content/qt6sn7s1x2/qt6sn7s1x2.pdf) | CONFIRMED to the minute |
| Target | `freeOccupancy`, `parking` | 85 % | About 85 % | same | CONFIRMED |
| Persons per home | `personsPerDwelling` | 2.4 | 2.40 | [NHTS 2022 summary](https://rosap.ntl.bts.gov/view/dot/73764/dot_73764_DS1.pdf) table 2-6 | CONFIRMED |
| Cells, floor per job, net to gross, a tenth and a half of the cars | `poolM`, `m2PerJob`, `netToGross`, `parking` | 400 m, 15 m², 0.7, 10 % and 50 % | — | — | JUDGEMENT |

## Trips and value feedback (`TRIPS`, `growth.valueFeedback`)

| Figure | Where | In the code | What the source says | Link | Verdict |
|---|---|---|---|---|---|
| Trips a day | `rate` | 0.80, 0.26, 0.67, 0.13 | The same | [NHTS 2022 summary](https://rosap.ntl.bts.gov/view/dot/73764/dot_73764_DS1.pdf) table 4-5 | CONFIRMED |
| Persons per car | `occupancy` | 1.99, 1.52; 1.57 between 1.53 and 1.60 | The same, but as person-miles per vehicle-mile, not per trip. Comment and note now say so | same, table 5-2 | figures CONFIRMED; description CORRECTED |
| Hours, lengths, homeward, parked | `hours`, `medianKm`, `homeward`, `parked` | the arrays | Tabulated by the engine's authors from the public trip file, which was not downloaded again | `trips_parking_signals.md` | UNVERIFIED |
| Half and half | `valueFeedback: true` | 0.5 | — | — | JUDGEMENT |

## Left for the owner

Measured on the 432 Hz disk; each would change cities that use the stage, so none was applied.

1. **Rivers are about two to five times as wide as the Iowa streams measured.** At 3.5 m per √km² the widest goes from 10.1 to 4.4 m on relief
   and from 28.2 to 12.3 m in valleys; six more buildings stand in each.
2. **Local streets to 10 % or 8 %.** At 8 % the valleys' steepest local street goes from 9.7 to 8.0 % and cut and fill move by
   less than 1 %; relief does not change (7.4 % already).
3. **Side slopes at 1.5 to 1** stand at 34°, steeper than the 30° friction angle the walls assume, so a clean sand would not hold
   them. At 2 to 1 the volumes grow by about 1 to 2 %; walls stay.

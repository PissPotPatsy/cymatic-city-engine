# Trips, parking, signals and value feedback — sources and choices

What the Phase 9 traffic stages (`src/traffic.js`) and `growth.valueFeedback` use, where each number comes from, and
which are choices. Read 2026-12-25; checked again the same day in `rivers_walls_traffic_checked.md`. **[S]** = read in the source named; **[T]** = tabulated here from the source's
public data; **[C]** = a design choice of this engine, no source.

## Trips by purpose (`TRIPS`)

Source: *Summary of Travel Trends: 2022 National Household Travel Survey* (FHWA, https://rosap.ntl.bts.gov/view/dot/73764),
and the survey's public-use files, version 2 (https://nhts.ornl.gov/media/2022/download/csv.zip, files dated April 2025).

| Number | Value | Tag |
|---|---|---|
| Trips per person per day, table 4-5 | shopping and errands 0.80, school and church 0.26, social and recreational 0.67, other 0.13 (to and from work 0.42; all 2.28) | [S] |
| Persons per vehicle, table 5-2 (person-miles per vehicle-mile, not per trip) | to and from work 1.08, shopping 1.53, errands 1.60, social 1.99, all 1.52 | [S] |
| Persons per household, table 2-6 | 2.40 | [S] |
| Start hour, % of weekday trips | the `hours` arrays | [T] |
| Median length | work 12.14 km, shopping 5.67, school 5.72, social 7.14, other 12.31 | [T] |
| Share of trips that go home, before / after noon | the `homeward` pairs | [T] |
| Share of the cars driven there that stand there at each hour | the `parked` arrays | [T] |

**How the tabulations were made.** Trips grouped by `WHYTRP90`: 01 work; 03, 04, 06 shopping, errands and medical; 05
school and church; 08, 10 social; 02, 11, 99 other. Hours: `STRTTIME` weighted by `WTTRDFIN5D` (weekdays). Lengths:
weighted median of `TRPMILES`, `WTTRDFIN`. Homeward: `WHYTO` 01 or 02. Parked: trips by a driver (`DRVR_FLG` 01) in a
household-type vehicle, not going home, present at half past each hour from `ENDTIME` for `DWELTIME`. **Check:** the same
grouping, Σ `WTTRDFIN` / Σ `WTPERFIN` / 365, gives 0.418, 0.801, 0.257, 0.673 and 0.126, which are table 4-5's figures.
The report itself shows the hourly split only as a chart (figure 8-1), so the arrays cannot be checked against a printed
table. Weekday trip counts behind them: work 4,680, shopping 8,909, school 2,402, social 6,018, other 1,214; behind the
parked arrays: 2,151, 4,323, 288, 2,010, 518. School's parked array is thin (288 cars).

**Choices.**
- The commute stays the engine's (55 % of residents, 25 % of them in the peak hour). The survey's to-and-from-work rate is
  not added to it. Its hourly shape is scaled so its busiest hour is that 25 %: 1.82 trips a day per commuter, there and back. [C]
- Trips by car are divided by table 5-2's persons per vehicle, which weighs by miles. If long trips carry more people, cars per trip come out low. [C]
- The survey's rates are seven-day averages, its hours are weekdays'. On weekdays alone social trips run at 0.54, not 0.67. [C]
- Shopping's 1.57 persons a car weighs 1.53 and 1.60 by their trips; school and other take the all-purpose 1.52, since the
  table prints none for them. The commute keeps `TRAFFIC.occupancy` (1.3; the survey says 1.08). [C]
- The gravity decay of each purpose is the commute's 5 km × the ratio of median lengths. American distances are not
  carried over, only their proportions. [C]
- What draws a trip: jobs for shopping and other, residents for school (schools stand where people live), both for social.
  The engine has no shops, schools or parks as such. [C]
- Every trip runs between a home and a place. Trips from place to place (22 % of all in the survey, [T]) are not chained. [C]
- One mode model for all purposes: children drive no less than anyone else. [C]

## Signals (`SIGNALS`)

| Number | Value | Tag |
|---|---|---|
| Delay | d = C(1−λ)²/2(1−λx) + x²/2q(1−x) − 0.65 (C/q²)^⅓ x^(2+5λ) | [S] Webster 1958 as restated in TTI report 30-1, pp. 10–11 (https://library.ctr.utexas.edu/hostedPDFs/tti/30-1.pdf). The scan is poor in the third term; the whole expression is also in Akgüngör, NACTO copy (https://nacto.org/wp-content/uploads/analytical_delay_models_for_signalized_intersections_akgungor.pdf) |
| Cycle | C = (1.5 L + 5)/(1 − Y) | [S] FHWA Signal Timing Manual, eq. 6-1 (https://ops.fhwa.dot.gov/publications/fhwahop08024/chapter6.htm) |
| Cycle limits | 60 s shortest (HCM quick method); four legs should generally not exceed 120 s | [S] same chapter |
| Lost time | 4 s a phase | [S] same manual, §3.3.3 |
| Saturation flow | 1,800 veh/h a lane | [S] §3.4.3 |
| Minimum green | 7 s | [S] table 5-3, major arterial at 40 mph or less (7–15 s) |
| Level of service D / E end | 55 s / 80 s | [S] table 3-3 |
| Left turn costs twice a right turn, straight on nothing | 2 : 1 : 0 | [S] Rodrigue, https://transportgeography.org/contents/methods/network-data-models/turn-penalty-intersection/ |
| The right turn itself | 5 s | [C] unverified: no source read gives seconds |
| Queue past saturation | Webster up to x = 0.95, then half the overload for one hour | [C] standard deterministic queue, not looked up |

Webster's 1958 paper itself was not read; it is cited through the two documents above.

- **Turns are expanded, not approximated.** The search runs over directed street links, so each turn and each signal is
  paid between two links. A test compares it with a plain search over every directed street on random costs.
- **Phases:** legs within 45° of facing each other share one; a leg alone has its own. Left turns are permissive and take
  no extra green, and opposing traffic does not slow them. [C]
- **Lanes in:** half the street's lanes, never under one. [C]
- **Turn costs apply at every junction**, signalised or not, once `signals` is on.
- **Double counting.** `TRAFFIC.freeSpeedKmh` are average speeds of signalised streets, so some signal delay was already in
  them. It is left there and the new delay is added: times with signals on are high by that much.
- **Signals are placed on the traffic before them**, then added where rerouted traffic earns one; none is removed.
- **Passes:** three, as in the plain commute; up to 12 while an approach is over 95 % saturated.

## Parking (`PARKING`)

| Number | Value | Tag |
|---|---|---|
| Spaces per 1,000 sq ft of office floor | 3 up to 50,000 sq ft, 2 above; 70 % by a station, 60 % in a transit-oriented centre | [S] Fairfax County VA, Parking Reimagined comparison (https://www.fairfaxcounty.gov/planning-development/sites/planning-development/files/assets/documents/zoning/parking-reimagined/parking-comparison.pdf), proposed rates |
| Spaces per flat | 1.3; 60–80 % of it by a station; 50–70 % in a transit-oriented centre; visitors 0.2 (its rate for attached houses) | [S] same |
| ITE averages quoted there | 1.3 a flat, 2.4 per 1,000 sq ft of office | [S] second-hand: ITE's *Parking Generation* is paywalled and was not read |
| Search | 1 / (1 − occupancy) spaces passed at 1.8 s each | [S] Arnott & Williams 2016 (https://webarchive.ucr.edu/economics.ucr.edu/repec/ucr/wpaper/201611.pdf), who show that it is too low: simulated searches take 1.4 times as long at 2/3 full, 3 times at 5/6, 8.5 times at 11/12 |
| Search when just full | 8.1 min, the mean of 16 studies made from 1927 to 2001 (the text says about eight; the decimal was not seen again in the second check) | [S] Shoup 2007 (https://escholarship.org/content/qt6sn7s1x2/qt6sn7s1x2.pdf) |
| Target occupancy | 85 % | [S] Shoup 2007, and through Arnott & Williams |

- **Zones:** residential takes the small-premises rate and the full flat rate; mixed 2 × 70 % and 70 %; core 2 × 60 % and
  60 %. Which rate goes with which zone is a choice, and it does not ask whether the city has a metro. [C]
- **Cells:** drivers share the spaces of a 400 m square (a cube on the sphere). [C]
- **Past full:** a cell wanted r times over is tried r times, 8.1 min each. [C]
- **The commute's fixed 8 minutes** at the ends already hold a search up to 85 % full; only what comes on top is added.
- **Moving away from the car:** extra minutes weigh on the car at the model's 0.12 a minute; the odds move to the metro
  and to walking alike (a plain logit). Before Phase 9 walking did not answer to car time, and without parking it still does not.
- **Balance:** each cell has one point where cars and search agree; it is found by bisection, not by averaging.
- Residents' own spaces are counted and assumed enough. Cars that circle add no traffic to the streets. Prices, kerb
  parking and garages are not modelled.

## Value feeds growth

- Densification order uses (1 − s) × amplitude + s × land value, where land value is first given the amplitudes' own
  distribution by rank, so `s` is a true share. [C]
- The land value comes from **one** commute run on the finished plan, not one per decade.
- Horizon: each building ends at the height it has without feedback, and no earlier form passes it. The random draws stay
  with the building.
- **The effect is small.** In the order the distance from the founding place weighs more than amplitude, so changing the
  amplitude term moves buildings by 0.8 years on average (4.5 at most) in the default city at s = 0.5.

# South River Drive underpass · #2064

The [two reported approaches](../2021/kerb2783.jpg) meet at the **west end of
SW 1st Street** in the shipped map. The issue calls the bridge West Flagler.
At the reported world point (−2444, −7947), the SW 1st deck centreline is
8.6 m away. West Flagler is about 140 m north. Both test links below use
the original world coordinates.

[Bridge approach](https://goytheftauto.live/?at=-2448.8,-7959,-2.741) ·
[Lower approach](https://goytheftauto.live/?at=-2439.2,-7934,0.334) ·
[Estimates](../../approximations.md#south-river-drive-under-sw-1st-street-2064)

## Same cameras before and after

![Bridge asphalt and lower sidewalk in Low and Medium at 14 and 22](kerb2783.jpg)

The cameras keep the eye and aim heights of the #2021 survey even where
the ground has moved. Before uses main at `1d49a0c87`. These are local
WebGL2 captures with the clock held and ambient actors off. Live links
depend on deployment.

## Both directions below the deck

![Looking south and north along the east pavement in Low and Medium, day and night](under.jpg)

- In the [walk screen](../2021/README.md#repeat-the-screen), use the box
  centred at packet-local (−6949, 232) with half-widths 11 and 13 m. Peak
  grade along the east sidewalk dropped from 84.5% to 1.5% and along the
  west from 76.1% to 2.8%. The test includes the mapped connecting paths.
- The terrain originally came up through the deck near station 122.7.
  Across stations 108–142 the repaired surface leaves over 5 m below the
  beams, allowing 10 cm for kerbs. This measures vertical separation.
  The walking checks also exercise the horizontal gaps past the supports.
- Join at (−2458.8, −7974) and walk south on the kerb side of the east
  sidewalk past the pier and tree to (−2439.2, −7934). Return the same
  way. On the west side use (−2469.3, −7974) to (−2448.7, −7932) past
  the street furniture. The bridge camera starts on the upper level.
  Follow the street below to pass under the bridge.
- Run `pnpm test --maxWorkers=1 packages/shared/src/world/miami/crossings.test.ts tools/miami/src/walk-grades.test.ts`
  for clearance, the character controller round trip, crossfall and
  longitudinal grades, the existing bridge drives and the two-way boat
  passage. The bridge profile, channel and bank outline are unchanged.
- Rebuild street furniture after regrading. The new clearance moves one
  pay station 3 m along the west kerb. Its post stays clear of the route.

## Local game checks

On main at `3159c0c96` plus this repair, browser input completed both
directions on both sidewalks, on Low and Medium, before and after a full
reload. All 16 runs finished at full health with no frame errors. The
largest sampled difference between server foot height and terrain was
under 3 cm. Five lines across each sidewalk inside the kerb, sampled about
18 cm apart along the walk, hit the near paving in all 15,090 checks.
After the 29 mm sidewalk or 35 mm footpath lift, the largest residual
was under 0.25 mm.

With traffic off, a player entered a car parked on the deck and drove
between stations 82 and 154, in each direction and again after reload
on Low. All four runs stayed on the deck. Westbound is a controlled
reverse-direction test on the one-way bridge. Two additional server
drives at about 6 m/s kept contact for all 773 ticks.

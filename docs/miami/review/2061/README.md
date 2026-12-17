# Port Boulevard mainland walk · #2061

[Before the repair in #2058](https://github.com/BigOleHealz/Video-Game/blob/9f0506393484a9f66b589bd56b5316bcb5dbfdc2/docs/miami/review/2021/port.jpg) · [Location and estimates](../../approximations.md#north-walk-at-the-port-boulevard-mainland-approach-2061)

Walk east from the arena sidewalk at `?play&at=-979,-8787.48,-1.57`. At the open north edge, step onto the concrete strip. Follow it uphill inside the parapet past the abutment. The reverse view starts on the deck at `?play&at=-884.81,-8793.17,1.57`. The old ticket cameras now look along the bank outside the walk.

## Game views

Select a sheet to enlarge it. Each has Low above Medium and 14:00 above 22:00 within each tier. The local WebGL2 client used fixed cameras 1.62 m above the walking surface and 1.18 m above the lanes. The HUD was hidden and ambient traffic, pedestrians and police were off. The driving views show the driver's sightline. Vehicle movement was tested separately with simulation inputs.

| View | Eastbound and westbound camera positions in world metres (x, z) |
| --- | --- |
| [Upper sidewalk](port.jpg) | (−902.96, −8792.08) and (−884.81, −8793.17) |
| [Ground to deck](join.jpg) | (−979, −8787.48) and (−957.87, −8786.95) |
| [Original issue cameras](original.jpg) | (−902, −8796) and (−887, −8796) |
| [Driving lanes](drive.jpg) | (−904.41, −8772.05) and (−878.62, −8788.39) |

## Checks

- Sampled both edges and three interior lines at 20 cm intervals. Maximum crossfall was 2.55% on the ground walk and effectively zero on the deck. Maximum longitudinal grades were 2.86% and 6.24% respectively. The original ground ribbon ran across the slope with up to 49% crossfall.
- Walked the center and two offset lines both ways through the local server simulation. Passed under both carriageways in both directions at x = −866. All eight walks finished at full health. Drove east on the south carriageway and west on the north carriageway. Both cars started at deck height and stayed grounded across 841 ticks.
- In Chromium, walked both ways across the ground join and the abutment, then reloaded at each start and repeated. The automated checks in `port-walk.test.ts` sample the generated walk, the barrier opening, merged paving and lower level.
- Across the 32 views, Low peaked at 174 draws, 532,735 triangles and 153.1 MB of textures. Medium peaked at 674 draws, 2,037,950 triangles and 443.0 MB. No frame errors or light key changes were recorded. These are local measurements before final integration.

Only the mainland approach to the north walk is covered. The crossing structure and its access rules are unchanged. Port and horizon review remains with #1549.

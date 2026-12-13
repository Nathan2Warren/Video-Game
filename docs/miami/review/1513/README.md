# Miami map and minimap · #1513

[Direct island starts and map captures](https://github.com/BigOleHealz/Video-Game/actions/runs/49043953097) · [Miami fit and zoom follow-up](https://github.com/BigOleHealz/Video-Game/actions/runs/49044311623)

Each minimap was checked after a fresh load of the named island. The test opened the full map with M on desktop and a tap on the minimap in portrait. After the Miami fit, the test set the map centre and scale for each view with only the covered 3D renderer paused. The real map update kept running. Desktop used 960 × 640 and touch used 390 × 844. The original test starts showed Fisher in open water. The corrected place uses packet-local (−980, 1460). The Di Lido and Fisher links show island terrain before the area has more scenery.

The follow-up verified that a small zoom-out gesture after Miami fit no longer jumps in and that a small zoom-in moves smoothly. It also removed the unreadable pile of distant city markers and their touch targets from this view. The overview screenshots come from that run. The other shots come from the initial direct starts. Both runs predate #1727. A separate JSON record for each run preserves the source metrics.

The city canvas SHA-256 digests matched before and after browsing in every test. The maximum was six 1024 × 1024 tiles, 24 MiB of raw pixels. No page errors or light changes occurred. The slowest Medium tile drawing task took 27.3 ms, and the slowest Low task 20.2 ms. These timings cover map work. The cloud software renderer cannot certify a 50 ms total desktop GPU frame.

| Tier and viewport | Time | Max draws | Max triangles | Max texture MB | Max tile task, ms |
|---|---|---:|---:|---:|---:|
| low · desktop | 14:00 | 40 | 71,515 | 115.22 | 7.7 |
| low · desktop | 22:00 | 42 | 82,625 | 117.14 | 20.2 |
| low · phone | 14:00 | 36 | 69,608 | 111.88 | 12.7 |
| low · phone | 22:00 | 35 | 80,774 | 113.71 | 6.6 |
| medium · desktop | 14:00 | 112 | 339,780 | 411.09 | 10.5 |
| medium · desktop | 22:00 | 95 | 306,953 | 337.10 | 7.5 |
| medium · phone | 14:00 | 91 | 332,448 | 383.08 | 27.3 |
| medium · phone | 22:00 | 88 | 305,698 | 308.73 | 6.6 |

## Game images

| View | Low desktop | Low phone | Medium desktop | Medium phone |
|---|---|---|---|---|
| mini watson island · 14:00 | [low desktop](low-desktop-14-mini-watson-island.png) | [low phone](low-phone-14-mini-watson-island.png) | [medium desktop](medium-desktop-14-mini-watson-island.png) | [medium phone](medium-phone-14-mini-watson-island.png) |
| mini fisher island · 14:00 | [low desktop](low-desktop-14-mini-fisher-island.png) | [low phone](low-phone-14-mini-fisher-island.png) | [medium desktop](medium-desktop-14-mini-fisher-island.png) | [medium phone](medium-phone-14-mini-fisher-island.png) |
| mini di lido · 14:00 | [low desktop](low-desktop-14-mini-di-lido.png) | [low phone](low-phone-14-mini-di-lido.png) | [medium desktop](medium-desktop-14-mini-di-lido.png) | [medium phone](medium-phone-14-mini-di-lido.png) |
| all · 14:00 | [low desktop](low-desktop-14-all.png) | [low phone](low-phone-14-all.png) | [medium desktop](medium-desktop-14-all.png) | [medium phone](medium-phone-14-all.png) |
| watson · 14:00 | [low desktop](low-desktop-14-watson.png) | [low phone](low-phone-14-watson.png) | [medium desktop](medium-desktop-14-watson.png) | [medium phone](medium-phone-14-watson.png) |
| star · 14:00 | [low desktop](low-desktop-14-star.png) | [low phone](low-phone-14-star.png) | [medium desktop](medium-desktop-14-star.png) | [medium phone](medium-phone-14-star.png) |
| palm · 14:00 | [low desktop](low-desktop-14-palm.png) | [low phone](low-phone-14-palm.png) | [medium desktop](medium-desktop-14-palm.png) | [medium phone](medium-phone-14-palm.png) |
| hibiscus · 14:00 | [low desktop](low-desktop-14-hibiscus.png) | [low phone](low-phone-14-hibiscus.png) | [medium desktop](medium-desktop-14-hibiscus.png) | [medium phone](medium-phone-14-hibiscus.png) |
| biscayne · 14:00 | [low desktop](low-desktop-14-biscayne.png) | [low phone](low-phone-14-biscayne.png) | [medium desktop](medium-desktop-14-biscayne.png) | [medium phone](medium-phone-14-biscayne.png) |
| san marco · 14:00 | [low desktop](low-desktop-14-san-marco.png) | [low phone](low-phone-14-san-marco.png) | [medium desktop](medium-desktop-14-san-marco.png) | [medium phone](medium-phone-14-san-marco.png) |
| san marino · 14:00 | [low desktop](low-desktop-14-san-marino.png) | [low phone](low-phone-14-san-marino.png) | [medium desktop](medium-desktop-14-san-marino.png) | [medium phone](medium-phone-14-san-marino.png) |
| di lido · 14:00 | [low desktop](low-desktop-14-di-lido.png) | [low phone](low-phone-14-di-lido.png) | [medium desktop](medium-desktop-14-di-lido.png) | [medium phone](medium-phone-14-di-lido.png) |
| rivo alto · 14:00 | [low desktop](low-desktop-14-rivo-alto.png) | [low phone](low-phone-14-rivo-alto.png) | [medium desktop](medium-desktop-14-rivo-alto.png) | [medium phone](medium-phone-14-rivo-alto.png) |
| belle isle · 14:00 | [low desktop](low-desktop-14-belle-isle.png) | [low phone](low-phone-14-belle-isle.png) | [medium desktop](medium-desktop-14-belle-isle.png) | [medium phone](medium-phone-14-belle-isle.png) |
| monument · 14:00 | [low desktop](low-desktop-14-monument.png) | [low phone](low-phone-14-monument.png) | [medium desktop](medium-desktop-14-monument.png) | [medium phone](medium-phone-14-monument.png) |
| brickell key · 14:00 | [low desktop](low-desktop-14-brickell-key.png) | [low phone](low-phone-14-brickell-key.png) | [medium desktop](medium-desktop-14-brickell-key.png) | [medium phone](medium-phone-14-brickell-key.png) |
| fisher · 14:00 | [low desktop](low-desktop-14-fisher.png) | [low phone](low-phone-14-fisher.png) | [medium desktop](medium-desktop-14-fisher.png) | [medium phone](medium-phone-14-fisher.png) |
| dodge · 14:00 | [low desktop](low-desktop-14-dodge.png) | [low phone](low-phone-14-dodge.png) | [medium desktop](medium-desktop-14-dodge.png) | [medium phone](medium-phone-14-dodge.png) |
| lummus · 14:00 | [low desktop](low-desktop-14-lummus.png) | [low phone](low-phone-14-lummus.png) | [medium desktop](medium-desktop-14-lummus.png) | [medium phone](medium-phone-14-lummus.png) |
| virginia · 14:00 | [low desktop](low-desktop-14-virginia.png) | [low phone](low-phone-14-virginia.png) | [medium desktop](medium-desktop-14-virginia.png) | [medium phone](medium-phone-14-virginia.png) |
| macarthur · 14:00 | [low desktop](low-desktop-14-macarthur.png) | [low phone](low-phone-14-macarthur.png) | [medium desktop](medium-desktop-14-macarthur.png) | [medium phone](medium-phone-14-macarthur.png) |
| venetian · 14:00 | [low desktop](low-desktop-14-venetian.png) | [low phone](low-phone-14-venetian.png) | [medium desktop](medium-desktop-14-venetian.png) | [medium phone](medium-phone-14-venetian.png) |
| port bridge · 14:00 | [low desktop](low-desktop-14-port-bridge.png) | [low phone](low-phone-14-port-bridge.png) | [medium desktop](medium-desktop-14-port-bridge.png) | [medium phone](medium-phone-14-port-bridge.png) |
| rickenbacker · 14:00 | [low desktop](low-desktop-14-rickenbacker.png) | [low phone](low-phone-14-rickenbacker.png) | [medium desktop](medium-desktop-14-rickenbacker.png) | [medium phone](medium-phone-14-rickenbacker.png) |
| river · 14:00 | [low desktop](low-desktop-14-river.png) | [low phone](low-phone-14-river.png) | [medium desktop](medium-desktop-14-river.png) | [medium phone](medium-phone-14-river.png) |
| close up · 14:00 | [low desktop](low-desktop-14-close-up.png) | [low phone](low-phone-14-close-up.png) | [medium desktop](medium-desktop-14-close-up.png) | [medium phone](medium-phone-14-close-up.png) |
| backdrop · 14:00 | [low desktop](low-desktop-14-backdrop.png) | [low phone](low-phone-14-backdrop.png) | [medium desktop](medium-desktop-14-backdrop.png) | [medium phone](medium-phone-14-backdrop.png) |
| corner · 14:00 | [low desktop](low-desktop-14-corner.png) | [low phone](low-phone-14-corner.png) | [medium desktop](medium-desktop-14-corner.png) | [medium phone](medium-phone-14-corner.png) |
| seam · 14:00 | [low desktop](low-desktop-14-seam.png) | [low phone](low-phone-14-seam.png) | [medium desktop](medium-desktop-14-seam.png) | [medium phone](medium-phone-14-seam.png) |
| mini watson island · 22:00 | [low desktop](low-desktop-22-mini-watson-island.png) | [low phone](low-phone-22-mini-watson-island.png) | [medium desktop](medium-desktop-22-mini-watson-island.png) | [medium phone](medium-phone-22-mini-watson-island.png) |
| all · 22:00 | [low desktop](low-desktop-22-all.png) | [low phone](low-phone-22-all.png) | [medium desktop](medium-desktop-22-all.png) | [medium phone](medium-phone-22-all.png) |
| star · 22:00 | [low desktop](low-desktop-22-star.png) | [low phone](low-phone-22-star.png) | [medium desktop](medium-desktop-22-star.png) | [medium phone](medium-phone-22-star.png) |
| seam · 22:00 | [low desktop](low-desktop-22-seam.png) | [low phone](low-phone-22-seam.png) | [medium desktop](medium-desktop-22-seam.png) | [medium phone](medium-phone-22-seam.png) |

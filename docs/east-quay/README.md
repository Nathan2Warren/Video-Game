# East Quay on Low

Comparison for [#1761](https://github.com/BigOleHealz/Video-Game/issues/1761). Both builds use the same generated assets and the same three cameras. The baseline uses the unmodified client sources at 645e8fae. The second run uses the new far cruiser geometry. Headless Chrome rendered at 1440 × 900. Each camera sampled 20 frames after loading.

| View | Scene draws before | Scene draws after | Cruiser draws | Cruiser triangles |
| --- | --- | --- | --- | --- |
| Offshore | [344](before-offshore.jpg) | [327](after-offshore.jpg) | 71 → 54 | 73,635 → 73,933 |
| Outer basin | [299](before-outer.jpg) | [290](after-outer.jpg) | 70 → 61 | 99,526 → 101,531 |
| Near the marina | [377](before-near.jpg) | [366](after-near.jpg) | 100 → 89 | 120,484 → 120,782 |

The hulls share a smaller set of draws. The pieces in a batch now enter the camera view together, which accounts for the slight increase in submitted triangles. The closer model, glass and small fittings stay separate.

| Camera | Eye | Look at |
| --- | --- | --- |
| Offshore | 132, 5.8, −366 | 84, 1.1, −402 |
| Outer basin | 170, 5, −443 | 84, 1, −444 |
| Near the marina | 100, 4, −440 | 76, 1.4, −442 |

![Before](before-outer.jpg)

![After](after-outer.jpg)

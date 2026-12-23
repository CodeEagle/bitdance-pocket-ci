# BitDance Pocket — Visual Regression Summary

- **Generated**: `2026-12-23T05:22:05.650Z`
- **Evaluated Projects**: 50 (Triptychs: 50, Skipped EXACT: 0, No Oracle: 0)
- **Oracles Used**: Oracle B = 0, Oracle A = 50
- **Mean RMSE (Evaluated)**: 27.1779 · **Mean SSIM (Evaluated)**: 0.787395
- **Mean RMSE (All 50)**: 27.1779 · **Mean SSIM (All 50)**: 0.787395
- **RMSE Buckets (Evaluated)**: `<=5`: 8, `<=15`: 10, `<=40`: 17, `>40`: 15

## Worst 20 Projects

| # | Project | Kind | Oracle | Dim | RMSE | SSIM | Match% | MaxΔ | Diff BBox | Triptych |
| ---: | --- | --- | --- | --- | ---: | ---: | ---: | ---: | --- | --- |
| 1 | `Ferris-Wheel-side_122003.pxc` | Deterministic | oracleA (f9) | 64x64 | 6.28 | 0.9959 | 99.32% | 179 | [18,14,55,53] | `triptychs/Ferris-Wheel-side_122003.png` |
| 2 | `Morphing-Gem_122003.pxc` | Deterministic | oracleA (f5) | 64x64 | 4.60 | 0.9813 | 97.80% | 65 | [9,9,54,54] | `triptychs/Morphing-Gem_122003.png` |
| 3 | `Chocolate_122003.pxc` | Deterministic | oracleA (f2) | 128x128 | 4.46 | 0.9942 | 98.58% | 173 | [23,19,102,112] | `triptychs/Chocolate_122003.png` |
| 4 | `Tentacles_122003.pxc` | Deterministic | oracleA (f11) | 64x64 | 3.24 | 0.9969 | 99.78% | 222 | [32,17,48,46] | `triptychs/Tentacles_122003.png` |
| 5 | `Note_122040.pxc` | Deterministic | oracleA (f13) | 64x64 | 1.71 | 0.9992 | 99.90% | 93 | [27,26,50,28] | `triptychs/Note_122040.png` |
| 6 | `Chain_122002.pxc` | Deterministic | oracleA (f4) | 64x64 | 0.91 | 0.9982 | 99.85% | 49 | [2,11,61,52] | `triptychs/Chain_122002.png` |
| 7 | `Building1_122003.pxc` | Deterministic | oracleA (f13) | 64x64 | 0.45 | 0.9999 | 99.90% | 23 | [9,10,54,53] | `triptychs/Building1_122003.png` |
| 8 | `Ocean-wave_122003.pxc` | Stochastic | oracleA (f9) | 64x64 | 66.37 | 0.2964 | 22.68% | 255 | [0,0,63,63] | `triptychs/Ocean-wave_122003.png` |
| 9 | `Abstract-Hex_122003.pxc` | Stochastic | oracleA (f14) | 128x113 | 66.03 | 0.4885 | 38.00% | 254 | [0,0,127,112] | `triptychs/Abstract-Hex_122003.png` |
| 10 | `Rocky-Path_122003.pxc` | Stochastic | oracleA (f0) | 64x64 | 63.25 | 0.3008 | 11.74% | 210 | [0,0,63,63] | `triptychs/Rocky-Path_122003.png` |
| 11 | `Grassy-Cobblestone_122040.pxc` | Stochastic | oracleA (f15) | 64x64 | 57.15 | 0.3262 | 16.89% | 202 | [0,0,63,63] | `triptychs/Grassy-Cobblestone_122040.png` |
| 12 | `Snowy-Day_122003.pxc` | Stochastic | oracleA (f10) | 64x64 | 54.71 | 0.5665 | 34.89% | 255 | [0,0,63,63] | `triptychs/Snowy-Day_122003.png` |
| 13 | `Cabin_122003.pxc` | Stochastic | oracleA (f0) | 64x64 | 53.38 | 0.5867 | 46.34% | 235 | [0,0,63,63] | `triptychs/Cabin_122003.png` |
| 14 | `Hill-Climb_122002.pxc` | Stochastic | oracleA (f10) | 64x64 | 52.20 | 0.6352 | 51.29% | 254 | [0,0,63,63] | `triptychs/Hill-Climb_122002.png` |
| 15 | `Matrix_122040.pxc` | Stochastic | oracleA (f8) | 64x128 | 51.14 | 0.3669 | 62.05% | 243 | [0,0,63,127] | `triptychs/Matrix_122040.png` |
| 16 | `Botanical-Tunnel_122003.pxc` | Stochastic | oracleA (f12) | 64x64 | 50.36 | 0.5923 | 40.28% | 235 | [0,0,63,63] | `triptychs/Botanical-Tunnel_122003.png` |
| 17 | `Church_122003.pxc` | Stochastic | oracleA (f24) | 64x64 | 49.65 | 0.7753 | 72.39% | 255 | [0,1,63,63] | `triptychs/Church_122003.png` |
| 18 | `Underwater-View_122003.pxc` | Stochastic | oracleA (f16) | 64x64 | 47.37 | 0.7703 | 56.27% | 209 | [3,6,60,56] | `triptychs/Underwater-View_122003.png` |
| 19 | `Terrain-Wave_122003.pxc` | Stochastic | oracleA (f7) | 64x64 | 43.49 | 0.6222 | 72.68% | 235 | [6,11,59,57] | `triptychs/Terrain-Wave_122003.png` |
| 20 | `Spiral-Fireball_122003.pxc` | Stochastic | oracleA (f3) | 64x64 | 42.89 | 0.6321 | 63.11% | 235 | [5,5,58,58] | `triptychs/Spiral-Fireball_122003.png` |

### Top Color Diff Pairs (Worst 20)

- **`Ferris-Wheel-side_122003.pxc`** (RMSE=6.28, SSIM=0.9959): `0xffce8bba->0xff458ad5` (6px), `0xff413459->0xff74e7dc` (6px), `0xff372b45->0xff413459` (3px)
- **`Morphing-Gem_122003.pxc`** (RMSE=4.60, SSIM=0.9813): `0xff82aa28->0xff597f1e` (40px), `0xff597f1e->0xff376129` (16px), `0xff82aa28->0xffc3d442` (10px)
- **`Chocolate_122003.pxc`** (RMSE=4.46, SSIM=0.9942): `0xff3e2731->0xff181425` (75px), `0xff733e39->0xff3e2731` (62px), `0xffb86f50->0xff733e39` (35px)
- **`Tentacles_122003.pxc`** (RMSE=3.24, SSIM=0.9969): `0xffb55088->0xff68386c` (2px), `0xff3e2731->0xff181425` (1px), `0xff181425->0xffb86f50` (1px)
- **`Note_122040.pxc`** (RMSE=1.71, SSIM=0.9992): `0xffefb775->0xff927e6a` (4px)
- **`Chain_122002.pxc`** (RMSE=0.91, SSIM=0.9982): `0xff262b44->0xff181425` (4px), `0xff5a6988->0xff68386c` (2px)
- **`Building1_122003.pxc`** (RMSE=0.45, SSIM=0.9999): `0xff45293f->0xff2e222f` (4px)
- **`Ocean-wave_122003.pxc`** (RMSE=66.37, SSIM=0.2964): `0xff1e579c->0xff0098db` (262px), `0xff1e579c->0xff0ce6f2` (174px), `0xff203562->0xff1e579c` (167px)
- **`Abstract-Hex_122003.pxc`** (RMSE=66.03, SSIM=0.4885): `0xff193c3e->0xff181425` (281px), `0xffc0cbdc->0xff181425` (277px), `0xff181425->0xff3e2731` (192px)
- **`Rocky-Path_122003.pxc`** (RMSE=63.25, SSIM=0.3008): `0xff262b44->0xff3e2731` (280px), `0xff262b44->0xff181425` (253px), `0xff181425->0xff3e2731` (228px)
- **`Grassy-Cobblestone_122040.pxc`** (RMSE=57.15, SSIM=0.3262): `0xff7d7071->0xffa0938e` (294px), `0xff5a5353->0xff302c2e` (251px), `0xff7d7071->0xff302c2e` (237px)
- **`Snowy-Day_122003.pxc`** (RMSE=54.71, SSIM=0.5665): `0xff8b9bb4->0xffc0cbdc` (219px), `0xff8b9bb4->0xff5a6988` (172px), `0xff5a6988->0xff8b9bb4` (162px)
- **`Cabin_122003.pxc`** (RMSE=53.38, SSIM=0.5867): `0xff5c3841->0xff000000` (70px), `0xff23213d->0xff5c3841` (69px), `0xff5c3841->0xff23213d` (63px)
- **`Hill-Climb_122002.pxc`** (RMSE=52.20, SSIM=0.6352): `0xff181425->0xff3e2731` (315px), `0xff2ce8f5->0xffffffff` (314px), `0xff3e2731->0xff733e39` (207px)
- **`Matrix_122040.pxc`** (RMSE=51.14, SSIM=0.3669): `0xff1e3a29->0xff040c06` (665px), `0xff040c06->0xff1e3a29` (662px), `0xff040c06->0xff305d42` (278px)
- **`Botanical-Tunnel_122003.pxc`** (RMSE=50.36, SSIM=0.5923): `0xff181425->0xff193c3e` (834px), `0xff181425->0xff265c42` (356px), `0xff181425->0xff3e8948` (335px)
- **`Church_122003.pxc`** (RMSE=49.65, SSIM=0.7753): `0xff2ce8f5->0xffffffff` (215px), `0xff2ce8f5->0xff0099db` (65px), `0xff124e89->0xff3e8948` (48px)
- **`Underwater-View_122003.pxc`** (RMSE=47.37, SSIM=0.7703): `0xff0ce6f2->0xff1e579c` (407px), `0xff1e579c->0xff203562` (170px), `0xff0ce6f2->0xff0098db` (170px)
- **`Terrain-Wave_122003.pxc`** (RMSE=43.49, SSIM=0.6222): `0xff265c42->0xff3e8948` (152px), `0xff193c3e->0xff265c42` (69px), `0xff733e39->0xff3e2731` (52px)
- **`Spiral-Fireball_122003.pxc`** (RMSE=42.89, SSIM=0.6321): `0xffa22633->0xffe43b44` (122px), `0xff181425->0xffa22633` (111px), `0xfff77622->0xfffeae34` (97px)

### Near-EXACT Targets (<= 200 Mismatched Pixels)

- **`Building1_122003.pxc`** (oracleA f13): 4px, RMSE=0.45, bbox=[9,10,54,53] sample=[9,10,0xff2e222f,0xff45293f]
- **`Note_122040.pxc`** (oracleA f13): 4px, RMSE=1.71, bbox=[27,26,50,28] sample=[28,26,0xff927e6a,0xffefb775]
- **`Waffle_122003.pxc`** (oracleA f15): 6px, RMSE=0.89, bbox=[10,49,53,55] sample=[10,49,0xff3a4466,0xff262b44]
- **`Chain_122002.pxc`** (oracleA f4): 6px, RMSE=0.91, bbox=[2,11,61,52] sample=[13,11,0xff68386c,0xff5a6988]
- **`Tentacles_122003.pxc`** (oracleA f11): 9px, RMSE=3.24, bbox=[32,17,48,46] sample=[32,17,0xff181425,0xff3e2731]
- **`Ferris-Wheel-side_122003.pxc`** (oracleA f9): 28px, RMSE=6.28, bbox=[18,14,55,53] sample=[37,14,0xffc34d37,0xffe27330]
- **`Morphing-Gem_122003.pxc`** (oracleA f5): 90px, RMSE=4.60, bbox=[9,9,54,54] sample=[25,9,0xff597f1e,0xff82aa28]
- **`Lotuses_122003.pxc`** (oracleA f8): 191px, RMSE=12.05, bbox=[0,1,127,127] sample=[49,1,0xff376129,0xff23213d]

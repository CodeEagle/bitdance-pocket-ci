# BitDance Pocket — Visual Regression Summary

- **Generated**: `2027-01-02T01:38:46.154Z`
- **Evaluated Projects**: 50 (Triptychs: 50, Skipped EXACT: 0, No Oracle: 0)
- **Oracles Used**: Oracle B = 0, Oracle A = 50
- **Mean RMSE (Evaluated)**: 19.9684 · **Mean SSIM (Evaluated)**: 0.86673
- **Mean RMSE (All 50)**: 19.9684 · **Mean SSIM (All 50)**: 0.86673
- **RMSE Buckets (Evaluated)**: `<=5`: 10, `<=15`: 10, `<=40`: 25, `>40`: 5

## Worst 20 Projects

| # | Project | Kind | Oracle | Dim | RMSE | SSIM | Match% | MaxΔ | Diff BBox | Triptych |
| ---: | --- | --- | --- | --- | ---: | ---: | ---: | ---: | --- | --- |
| 1 | `Morphing-Gem_122003.pxc` | Deterministic | oracleA (f5) | 64x64 | 4.60 | 0.9813 | 97.80% | 65 | [9,9,54,54] | `triptychs/Morphing-Gem_122003.png` |
| 2 | `Chocolate_122003.pxc` | Deterministic | oracleA (f2) | 128x128 | 4.46 | 0.9942 | 98.58% | 173 | [23,19,102,112] | `triptychs/Chocolate_122003.png` |
| 3 | `Ferris-Wheel-side_122003.pxc` | Deterministic | oracleA (f9) | 64x64 | 3.31 | 0.9989 | 99.73% | 176 | [22,14,51,28] | `triptychs/Ferris-Wheel-side_122003.png` |
| 4 | `Note_122040.pxc` | Deterministic | oracleA (f13) | 64x64 | 1.71 | 0.9992 | 99.90% | 93 | [27,26,50,28] | `triptychs/Note_122040.png` |
| 5 | `Chain_122002.pxc` | Deterministic | oracleA (f4) | 64x64 | 0.91 | 0.9982 | 99.85% | 49 | [2,11,61,52] | `triptychs/Chain_122002.png` |
| 6 | `Tentacles_122003.pxc` | Deterministic | oracleA (f11) | 64x64 | 0.67 | 0.9999 | 99.98% | 77 | [48,18,48,18] | `triptychs/Tentacles_122003.png` |
| 7 | `Building1_122003.pxc` | Deterministic | oracleA (f13) | 64x64 | 0.45 | 0.9999 | 99.90% | 23 | [9,10,54,53] | `triptychs/Building1_122003.png` |
| 8 | `Ocean-wave_122003.pxc` | Stochastic | oracleA (f6) | 64x64 | 65.03 | 0.4532 | 36.23% | 255 | [0,0,63,63] | `triptychs/Ocean-wave_122003.png` |
| 9 | `Hill-Climb_122002.pxc` | Stochastic | oracleA (f10) | 64x64 | 52.20 | 0.6352 | 51.29% | 254 | [0,0,63,63] | `triptychs/Hill-Climb_122002.png` |
| 10 | `Matrix_122040.pxc` | Stochastic | oracleA (f8) | 64x128 | 47.74 | 0.5406 | 72.35% | 243 | [0,0,63,127] | `triptychs/Matrix_122040.png` |
| 11 | `Snowy-Day_122003.pxc` | Stochastic | oracleA (f6) | 64x64 | 42.31 | 0.7373 | 63.79% | 255 | [2,2,61,61] | `triptychs/Snowy-Day_122003.png` |
| 12 | `Spiral-Fireball_122003.pxc` | Stochastic | oracleA (f29) | 64x64 | 40.45 | 0.6126 | 61.94% | 230 | [5,5,58,58] | `triptychs/Spiral-Fireball_122003.png` |
| 13 | `Grassy-Cobblestone_122040.pxc` | Stochastic | oracleA (f2) | 64x64 | 39.86 | 0.6404 | 37.87% | 169 | [0,0,63,63] | `triptychs/Grassy-Cobblestone_122040.png` |
| 14 | `Dog-Walking_122003.pxc` | Stochastic | oracleA (f8) | 64x64 | 38.30 | 0.7890 | 77.73% | 255 | [0,1,63,63] | `triptychs/Dog-Walking_122003.png` |
| 15 | `Church_122003.pxc` | Stochastic | oracleA (f26) | 64x64 | 37.17 | 0.8300 | 81.86% | 255 | [0,1,63,63] | `triptychs/Church_122003.png` |
| 16 | `NeedleBloom_122040.pxc` | Stochastic | oracleA (f4) | 64x64 | 34.61 | 0.6534 | 72.34% | 232 | [0,0,63,63] | `triptychs/NeedleBloom_122040.png` |
| 17 | `Alphabet-Rock_122003.pxc` | Stochastic | oracleA (f4) | 64x64 | 33.94 | 0.7334 | 75.32% | 209 | [0,0,63,57] | `triptychs/Alphabet-Rock_122003.png` |
| 18 | `Sewer_122003.pxc` | Stochastic | oracleA (f5) | 64x64 | 31.31 | 0.7457 | 71.39% | 239 | [1,1,62,59] | `triptychs/Sewer_122003.png` |
| 19 | `Night-Star_122003.pxc` | Stochastic | oracleA (f11) | 64x64 | 31.06 | 0.6969 | 75.83% | 214 | [0,0,63,63] | `triptychs/Night-Star_122003.png` |
| 20 | `Cabin_122003.pxc` | Stochastic | oracleA (f0) | 64x64 | 29.87 | 0.8364 | 72.90% | 208 | [0,0,63,63] | `triptychs/Cabin_122003.png` |

### Top Color Diff Pairs (Worst 20)

- **`Morphing-Gem_122003.pxc`** (RMSE=4.60, SSIM=0.9813): `0xff82aa28->0xff597f1e` (40px), `0xff597f1e->0xff376129` (16px), `0xff82aa28->0xffc3d442` (10px)
- **`Chocolate_122003.pxc`** (RMSE=4.46, SSIM=0.9942): `0xff3e2731->0xff181425` (75px), `0xff733e39->0xff3e2731` (62px), `0xffb86f50->0xff733e39` (35px)
- **`Ferris-Wheel-side_122003.pxc`** (RMSE=3.31, SSIM=0.9989): `0xffce8bba->0xff458ad5` (6px), `0xffe27330->0xffc34d37` (2px), `0xff902e37->0xffc34d37` (1px)
- **`Note_122040.pxc`** (RMSE=1.71, SSIM=0.9992): `0xffefb775->0xff927e6a` (4px)
- **`Chain_122002.pxc`** (RMSE=0.91, SSIM=0.9982): `0xff262b44->0xff181425` (4px), `0xff5a6988->0xff68386c` (2px)
- **`Tentacles_122003.pxc`** (RMSE=0.67, SSIM=0.9999): `0xff68386c->0xffb55088` (1px)
- **`Building1_122003.pxc`** (RMSE=0.45, SSIM=0.9999): `0xff45293f->0xff2e222f` (4px)
- **`Ocean-wave_122003.pxc`** (RMSE=65.03, SSIM=0.4532): `0xff1e579c->0xff0098db` (166px), `0xff18467e->0xff1e579c` (153px), `0xff0098db->0xff0ce6f2` (142px)
- **`Hill-Climb_122002.pxc`** (RMSE=52.20, SSIM=0.6352): `0xff181425->0xff3e2731` (315px), `0xff2ce8f5->0xffffffff` (314px), `0xff3e2731->0xff733e39` (207px)
- **`Matrix_122040.pxc`** (RMSE=47.74, SSIM=0.5406): `0xff1e3a29->0xff040c06` (404px), `0xff040c06->0xff1e3a29` (402px), `0xff040c06->0xff89a257` (196px)
- **`Snowy-Day_122003.pxc`** (RMSE=42.31, SSIM=0.7373): `0xffc0cbdc->0xff8b9bb4` (153px), `0xff8b9bb4->0xffc0cbdc` (123px), `0xff8b9bb4->0xff5a6988` (71px)
- **`Spiral-Fireball_122003.pxc`** (RMSE=40.45, SSIM=0.6126): `0xffa22633->0xffe43b44` (119px), `0xfff77622->0xfffeae34` (107px), `0xff181425->0xffa22633` (100px)
- **`Grassy-Cobblestone_122040.pxc`** (RMSE=39.86, SSIM=0.6404): `0xffcfc6b8->0xffa0938e` (211px), `0xffa0938e->0xff7d7071` (195px), `0xffa0938e->0xffcfc6b8` (162px)
- **`Dog-Walking_122003.pxc`** (RMSE=38.30, SSIM=0.7890): `0xff2ce8f5->0xffffffff` (245px), `0xffffffff->0xff2ce8f5` (196px), `0xff63c74d->0xff3e8948` (51px)
- **`Church_122003.pxc`** (RMSE=37.17, SSIM=0.8300): `0xff2ce8f5->0xffffffff` (203px), `0xff2ce8f5->0xff0099db` (65px), `0xff265c42->0xff3e8948` (37px)
- **`NeedleBloom_122040.pxc`** (RMSE=34.61, SSIM=0.6534): `0xff110f4e->0xff2e4ba3` (645px), `0xff110f4e->0xff008bd6` (208px), `0xff2e4ba3->0xff110f4e` (138px)
- **`Alphabet-Rock_122003.pxc`** (RMSE=33.94, SSIM=0.7334): `0xffd17f6b->0xff945848` (153px), `0xff7cd8eb->0xfff2f2f0` (49px), `0xff45a1de->0xff7cd8eb` (42px)
- **`Sewer_122003.pxc`** (RMSE=31.31, SSIM=0.7457): `0xff23213d->0xff376129` (110px), `0xff23213d->0xff597f1e` (104px), `0xff23213d->0xff120300` (91px)
- **`Night-Star_122003.pxc`** (RMSE=31.06, SSIM=0.6969): `0xff3c5e8b->0xff253a5e` (81px), `0xff73bed3->0xff4f8fba` (76px), `0xffa4dddb->0xff73bed3` (67px)
- **`Cabin_122003.pxc`** (RMSE=29.87, SSIM=0.8364): `0xff5c3841->0xff000000` (94px), `0xff23213d->0xff5c3841` (65px), `0xff000000->0xff5c3841` (58px)

### Near-EXACT Targets (<= 200 Mismatched Pixels)

- **`Tentacles_122003.pxc`** (oracleA f11): 1px, RMSE=0.67, bbox=[48,18,48,18] sample=[48,18,0xffb55088,0xff68386c]
- **`Pie_122003.pxc`** (oracleA f9): 2px, RMSE=0.64, bbox=[23,3,40,60] sample=[40,3,0xff3e2731,0xff733e39]
- **`Building1_122003.pxc`** (oracleA f13): 4px, RMSE=0.45, bbox=[9,10,54,53] sample=[9,10,0xff2e222f,0xff45293f]
- **`Note_122040.pxc`** (oracleA f13): 4px, RMSE=1.71, bbox=[27,26,50,28] sample=[28,26,0xff927e6a,0xffefb775]
- **`Waffle_122003.pxc`** (oracleA f15): 6px, RMSE=0.89, bbox=[10,49,53,55] sample=[10,49,0xff3a4466,0xff262b44]
- **`Chain_122002.pxc`** (oracleA f4): 6px, RMSE=0.91, bbox=[2,11,61,52] sample=[13,11,0xff68386c,0xff5a6988]
- **`Ferris-Wheel-side_122003.pxc`** (oracleA f9): 11px, RMSE=3.31, bbox=[22,14,51,28] sample=[37,14,0xffc34d37,0xffe27330]
- **`Lotuses_122003.pxc`** (oracleA f8): 52px, RMSE=5.03, bbox=[0,7,117,120] sample=[115,7,0xff23213d,0x00000000]
- **`Monopteros_122003.pxc`** (oracleA f6): 85px, RMSE=5.08, bbox=[9,17,63,79] sample=[16,17,0xff458ad5,0xff415394]
- **`Morphing-Gem_122003.pxc`** (oracleA f5): 90px, RMSE=4.60, bbox=[9,9,54,54] sample=[25,9,0xff597f1e,0xff82aa28]
- **`Terrain-Wave_122003.pxc`** (oracleA f7): 174px, RMSE=16.07, bbox=[10,9,57,54] sample=[30,9,0xffc0cbdc,0xff193c3e]
- **`Pyramids_122003.pxc`** (oracleA f3): 191px, RMSE=7.35, bbox=[0,7,62,63] sample=[54,7,0xffc0cbdc,0xffffffff]

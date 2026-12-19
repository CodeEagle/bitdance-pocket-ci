# BitDance Pocket — Visual Regression Summary

- **Generated**: `2026-12-19T02:47:00.881Z`
- **Evaluated Projects**: 80 (Triptychs: 80, Skipped EXACT: 33, No Oracle: 0)
- **Oracles Used**: Oracle B = 39, Oracle A = 41
- **Mean RMSE (Evaluated)**: 14.8683 · **Mean SSIM (Evaluated)**: 0.886744
- **Mean RMSE (All 113)**: 10.5262 · **Mean SSIM (All 113)**: 0.919819
- **RMSE Buckets (Evaluated)**: `<=5`: 15, `<=15`: 35, `<=40`: 26, `>40`: 4

## Worst 20 Projects

| # | Project | Kind | Oracle | Dim | RMSE | SSIM | Match% | MaxΔ | Diff BBox | Triptych |
| ---: | --- | --- | --- | --- | ---: | ---: | ---: | ---: | --- | --- |
| 1 | `Tower Badge_121092.pxc` | Deterministic | oracleA (f19) | 82x82 | 0.84 | 0.9998 | 98.11% | 82 | [1,0,80,81] | `triptychs/Tower_Badge_121092.png` |
| 2 | `Portal Cream_121092.pxc` | Stochastic | oracleA (f24) | 96x96 | 56.99 | 0.6099 | 42.07% | 242 | [0,0,95,95] | `triptychs/Portal_Cream_121092.png` |
| 3 | `Disco_121092.pxc` | Stochastic | oracleB (f0) | 64x64 | 44.94 | 0.6805 | 53.05% | 219 | [0,0,63,63] | `triptychs/Disco_121092.png` |
| 4 | `Lava Floor_121092.pxc` | Stochastic | oracleA (f15) | 64x64 | 44.05 | 0.4610 | 6.79% | 219 | [0,0,63,63] | `triptychs/Lava_Floor_121092.png` |
| 5 | `Crochet Flame_121092.pxc` | Stochastic | oracleA (f6) | 128x128 | 41.51 | 0.7015 | 62.09% | 241 | [0,6,127,124] | `triptychs/Crochet_Flame_121092.png` |
| 6 | `Layered Hills_121092.pxc` | Stochastic | oracleA (f2) | 128x64 | 40.00 | 0.5617 | 58.37% | 217 | [0,2,127,61] | `triptychs/Layered_Hills_121092.png` |
| 7 | `Mushroom Cloud_121092.pxc` | Stochastic | oracleA (f0) | 64x64 | 38.80 | 0.7292 | 71.97% | 230 | [6,8,55,55] | `triptychs/Mushroom_Cloud_121092.png` |
| 8 | `Coral Reef_121092.pxc` | Stochastic | oracleB (f0) | 64x64 | 34.28 | 0.6896 | 70.19% | 230 | [1,0,63,63] | `triptychs/Coral_Reef_121092.png` |
| 9 | `Flame Sword Trail_121092.pxc` | Stochastic | oracleA (f21) | 64x64 | 32.66 | 0.8083 | 83.15% | 235 | [18,6,56,56] | `triptychs/Flame_Sword_Trail_121092.png` |
| 10 | `Lava Bubble_121092.pxc` | Stochastic | oracleA (f14) | 64x64 | 29.61 | 0.6182 | 48.93% | 193 | [0,0,63,63] | `triptychs/Lava_Bubble_121092.png` |
| 11 | `Parachute_122002.pxc` | Stochastic | oracleA (f11) | 64x64 | 28.52 | 0.6726 | 79.13% | 255 | [0,0,63,63] | `triptychs/Parachute_122002.png` |
| 12 | `Black Hole_121092.pxc` | Stochastic | oracleA (f2) | 64x64 | 28.44 | 0.5977 | 5.57% | 216 | [0,0,63,63] | `triptychs/Black_Hole_121092.png` |
| 13 | `Ice Mage_121092.pxc` | Stochastic | oracleA (f0) | 64x64 | 27.64 | 0.8317 | 57.84% | 231 | [0,0,63,63] | `triptychs/Ice_Mage_121092.png` |
| 14 | `Dungeon Floor_121092.pxc` | Stochastic | oracleA (f4) | 128x128 | 27.09 | 0.7572 | 78.75% | 210 | [0,0,127,122] | `triptychs/Dungeon_Floor_121092.png` |
| 15 | `Half Hearted_121092.pxc` | Stochastic | oracleA (f30) | 96x96 | 25.64 | 0.8845 | 87.79% | 235 | [9,9,86,95] | `triptychs/Half_Hearted_121092.png` |
| 16 | `Fire Wand_121092.pxc` | Stochastic | oracleB (f0) | 64x64 | 22.91 | 0.9340 | 81.62% | 216 | [10,17,48,54] | `triptychs/Fire_Wand_121092.png` |
| 17 | `Glass Block Refraction_121092.pxc` | Stochastic | oracleB (f0) | 64x64 | 22.38 | 0.9302 | 88.48% | 235 | [1,1,62,62] | `triptychs/Glass_Block_Refraction_121092.png` |
| 18 | `Galaxy_121092.pxc` | Stochastic | oracleB (f0) | 128x128 | 22.25 | 0.7027 | 82.34% | 224 | [0,1,127,127] | `triptychs/Galaxy_121092.png` |
| 19 | `Lillypads_121092.pxc` | Stochastic | oracleA (f0) | 64x64 | 21.28 | 0.8473 | 88.38% | 168 | [0,0,63,63] | `triptychs/Lillypads_121092.png` |
| 20 | `Mountain Wave_121092.pxc` | Stochastic | oracleB (f0) | 128x128 | 20.40 | 0.8165 | 80.44% | 238 | [0,0,127,127] | `triptychs/Mountain_Wave_121092.png` |

### Top Color Diff Pairs (Worst 20)

- **`Tower Badge_121092.pxc`** (RMSE=0.84, SSIM=0.9998): `0xff191526->0xff191525` (9px), `0xff191425->0xff181425` (7px), `0xff1a1526->0xff191526` (7px)
- **`Portal Cream_121092.pxc`** (RMSE=56.99, SSIM=0.6099): `0xff8d697a->0xffffecd6` (405px), `0xff8d697a->0xffffd4a3` (355px), `0xff544e68->0xff8d697a` (308px)
- **`Disco_121092.pxc`** (RMSE=44.94, SSIM=0.6805): `0xff452459->0xff87286a` (237px), `0xff87286a->0xfffe6c90` (163px), `0xff260d34->0xff452459` (161px)
- **`Lava Floor_121092.pxc`** (RMSE=44.05, SSIM=0.4610): `0xffae2334->0xffaf2434` (54px), `0xffae2334->0xffb12535` (46px), `0xffae2334->0xffb02434` (37px)
- **`Crochet Flame_121092.pxc`** (RMSE=41.51, SSIM=0.7015): `0xff323353->0xff2e222f` (240px), `0xff2e222f->0xff323353` (219px), `0xff484a77->0xff2e222f` (210px)
- **`Layered Hills_121092.pxc`** (RMSE=40.00, SSIM=0.5617): `0xff262b44->0xff3a4466` (490px), `0xff8b9bb4->0xff3a4466` (342px), `0xff3a4466->0xff8b9bb4` (282px)
- **`Mushroom Cloud_121092.pxc`** (RMSE=38.80, SSIM=0.7292): `0xff181425->0xffa22633` (129px), `0xff181425->0xffbe4a2f` (108px), `0xfff77622->0xff181425` (101px)
- **`Coral Reef_121092.pxc`** (RMSE=34.28, SSIM=0.6896): `0xff2ce8f5->0xff0099db` (117px), `0xfff77622->0xffe43b44` (62px), `0xff0099db->0xff2ce8f5` (53px)
- **`Flame Sword Trail_121092.pxc`** (RMSE=32.66, SSIM=0.8083): `0xfff77622->0xfffeae34` (102px), `0xffe43b44->0xfffeae34` (52px), `0xffe43b44->0xff181425` (47px)
- **`Lava Bubble_121092.pxc`** (RMSE=29.61, SSIM=0.6182): `0xffe43b44->0xfff77622` (336px), `0xfff77622->0xfffeae34` (235px), `0xfff77622->0xffe43b44` (222px)
- **`Parachute_122002.pxc`** (RMSE=28.52, SSIM=0.6726): `0xffc0cbdc->0xffffffff` (176px), `0xff2ce8f5->0xffc0cbdc` (116px), `0xffc0cbdc->0xff2ce8f5` (91px)
- **`Black Hole_121092.pxc`** (RMSE=28.44, SSIM=0.5977): `0xff0d2b45->0xff031627` (116px), `0xff031627->0xff0d2b45` (103px), `0xff041727->0xff0d2b45` (83px)
- **`Ice Mage_121092.pxc`** (RMSE=27.64, SSIM=0.8317): `0xff124e89->0xff124f8a` (20px), `0xff0099db->0xff124e89` (17px), `0xff124f8a->0xff124e89` (12px)
- **`Dungeon Floor_121092.pxc`** (RMSE=27.09, SSIM=0.7572): `0xff333f58->0xff292831` (1173px), `0xff292831->0xff333f58` (650px), `0xff4a7a96->0xff292831` (267px)
- **`Half Hearted_121092.pxc`** (RMSE=25.64, SSIM=0.8845): `0xffa22633->0xff181425` (184px), `0xffa22633->0xffbe4a2f` (145px), `0xffe43b44->0xffa22633` (116px)
- **`Fire Wand_121092.pxc`** (RMSE=22.91, SSIM=0.9340): `0xff262b44->0xff272c45` (30px), `0xff262b44->0xff282d46` (28px), `0xffffd13f->0xffffffff` (19px)
- **`Glass Block Refraction_121092.pxc`** (RMSE=22.38, SSIM=0.9302): `0xff3e8948->0xff63c74d` (29px), `0xff63c74d->0xff3e8948` (19px), `0xff193c3e->0xff181425` (18px)
- **`Galaxy_121092.pxc`** (RMSE=22.25, SSIM=0.7027): `0xff060620->0xff262749` (493px), `0xff262749->0xff060620` (465px), `0xff262749->0xff6667b2` (159px)
- **`Lillypads_121092.pxc`** (RMSE=21.28, SSIM=0.8473): `0xff0099db->0xff2ce8f5` (73px), `0xff124e89->0xff0099db` (57px), `0xff0099db->0xff124e89` (38px)
- **`Mountain Wave_121092.pxc`** (RMSE=20.40, SSIM=0.8165): `0xff816271->0xff997577` (282px), `0xff4e495f->0xff816271` (244px), `0xff816271->0xff4e495f` (243px)

### Near-EXACT Targets (<= 200 Mismatched Pixels)

- **`Brick Arc_121092.pxc`** (oracleA f6): 2px, RMSE=0.45, bbox=[1,57,55,58] sample=[55,57,0xff181425,0xff262b44]
- **`Cyber Streetview_121092.pxc`** (oracleB f0): 2px, RMSE=0.87, bbox=[215,102,216,104] sample=[215,102,0xffe4a672,0xff181425]
- **`Wooden Ship_121092.pxc`** (oracleB f0): 4px, RMSE=0.93, bbox=[12,49,19,50] sample=[14,49,0xff5a6988,0xff3a4466]
- **`Rusted Iron_121092.pxc`** (oracleB f0): 4px, RMSE=0.99, bbox=[18,37,55,50] sample=[24,37,0xff8b9bb4,0xff5a6988]
- **`Cobweb_121092.pxc`** (oracleA f0): 8px, RMSE=2.04, bbox=[0,37,63,45] sample=[4,37,0xff7c183c,0xffd53c6a]
- **`Armor_121092.pxc`** (oracleB f0): 10px, RMSE=1.09, bbox=[30,18,33,21] sample=[31,18,0xff181425,0xff3e2731]
- **`Facet_121092.pxc`** (oracleA f0): 15px, RMSE=6.05, bbox=[22,34,36,104] sample=[26,34,0xffefa955,0xffe27330]
- **`Watermil_121092.pxc`** (oracleB f0): 19px, RMSE=1.67, bbox=[25,22,46,47] sample=[44,22,0xff3e2731,0xff733e39]
- **`MPM Spaghetti_122002.pxc`** (oracleA f21): 22px, RMSE=4.96, bbox=[22,1,51,60] sample=[28,1,0xfffee761,0xff262b44]
- **`Fire Tornado_121092.pxc`** (oracleA f15): 29px, RMSE=5.19, bbox=[14,13,50,55] sample=[31,13,0xfffeae34,0xfff77622]
- **`Top-Down Shooter_121092.pxc`** (oracleA f0): 31px, RMSE=1.80, bbox=[3,9,63,124] sample=[24,9,0xff397b44,0xff71aa34]
- **`Fruit Randomizer_121092.pxc`** (oracleA f0): 42px, RMSE=15.16, bbox=[9,7,20,29] sample=[15,7,0xff653736,0xff9d5757]
- **`Melting Icecream_121092.pxc`** (oracleB f0): 46px, RMSE=8.01, bbox=[22,30,50,60] sample=[45,30,0xffead4aa,0xffbe4a2f]
- **`Aqua Shots_121092.pxc`** (oracleB f0): 51px, RMSE=12.15, bbox=[25,13,41,21] sample=[27,13,0xffffffff,0xff181425]
- **`Iso Tower_121092.pxc`** (oracleB f0): 54px, RMSE=14.28, bbox=[12,28,42,47] sample=[14,28,0xff265c42,0xff3e8948]
- **`Red Castle_121092.pxc`** (oracleB f0): 59px, RMSE=3.01, bbox=[5,45,63,63] sample=[63,45,0xff181425,0xff193c3e]
- **`Red Sphere thing_121092.pxc`** (oracleB f0): 63px, RMSE=5.55, bbox=[18,27,119,113] sample=[81,27,0xff09010d,0xffff0546]
- **`Sword Gen_121092.pxc`** (oracleB f0): 63px, RMSE=20.24, bbox=[2,6,25,29] sample=[25,6,0xffc0cbdc,0xff8b9bb4]
- **`Icicle_121092.pxc`** (oracleA f18): 64px, RMSE=8.42, bbox=[8,28,55,47] sample=[41,28,0xff3a4466,0xff2ce8f5]
- **`Tram_121092.pxc`** (oracleA f0): 79px, RMSE=4.38, bbox=[10,10,69,61] sample=[10,10,0xffc77b58,0xffd1b187]
- **`Coffee Stain_121092.pxc`** (oracleB f0): 80px, RMSE=5.15, bbox=[0,0,63,63] sample=[59,0,0xff3a4466,0xff5a6988]
- **`Chess Pieces_121092.pxc`** (oracleA f23): 93px, RMSE=2.77, bbox=[1,1,126,125] sample=[50,1,0xff733e39,0xffb86f50]
- **`Tower Badge_121092.pxc`** (oracleA f19): 127px, RMSE=0.84, bbox=[1,0,80,81] sample=[54,0,0xff1c182a,0xff1c192a]
- **`Wooden Wand_121092.pxc`** (oracleA f0): 186px, RMSE=11.67, bbox=[16,21,40,51] sample=[31,21,0xff3e2731,0xff262b44]
- **`Plasma Ball_121092.pxc`** (oracleB f0): 187px, RMSE=1.80, bbox=[1,0,59,63] sample=[26,0,0xff0b0310,0xff0b030f]

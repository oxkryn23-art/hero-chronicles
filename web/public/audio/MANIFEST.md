# Audio package

The game's music loops and interface sounds, delivered final (cut, looped and levelled).
All files are Ogg Vorbis, 44.1 kHz. Do not re-encode or edit them; a replacement is checked
against its md5 here.

| file | cue | duration (s) | md5 |
|---|---|---|---|
| music_village.ogg | Music - home village (loop) | 71.133 | `8395ea35203005f240aa4fadaa3a8858` |
| music_world_map.ogg | Music - world map (loop) | 42.866 | `5d2a4f819c039f54460dc431c7266e92` |
| music_combat.ogg | Music - combat; starts in the Nelychbo team-select scene and continues into battle (loop) | 48.014 | `59f05f91391b4222b8f508af35f5c5e5` |
| sfx_ui_error.ogg | Generic error - everywhere, incl. locked world-map location | 0.140 | `ac74305b30e61cbe4b2e7af69a4eb687` |
| sfx_buy.ogg | Shop - item bought | 0.320 | `152bece4b7a7f775f2f40fe69652be93` |
| sfx_sell.ogg | Shop - item sold | 0.320 | `74a2eeff58f977837e2076f1c1064980` |
| sfx_equip_weapon_warrior.ogg | Equip weapon - warrior | 0.326 | `e71a229415da9fc6af8db46ef00c2c7d` |
| sfx_equip_weapon_hunter.ogg | Equip weapon - hunter | 0.153 | `ab368d284bf89e5d37f37da016bc3c53` |
| sfx_equip_weapon_mage.ogg | Equip weapon - mage | 0.120 | `109789e483af759f2165b8739c0cbd9f` |
| sfx_equip_ring.ogg | Equip ring - all classes | 0.107 | `2f4e0b2a8b21e39a6a1c2eaa27d4150c` |
| sfx_equip_armor_warrior.ogg | Equip helmet/armor/gloves/boots - warrior | 0.391 | `74c44f77d8573f6ec2f94128f7e08ac2` |
| sfx_equip_armor.ogg | Equip helmet/armor/gloves/boots - hunter and mage | 0.249 | `032abd223ea1b7fe6fdcdc11576afe1f` |
| sfx_upgrade_success.ogg | Equipment upgrade - success (3 hammer strikes + result) | 2.630 | `2f40c38cac9cbe71921de685b30ece51` |
| sfx_upgrade_fail.ogg | Equipment upgrade - fail (3 hammer strikes + result) | 2.730 | `e077177f60dddf71d9f4de72db1041f6` |
| sfx_victory.ogg | Battle won | 2.300 | `5ded262c3f84354b4a2de5e1586d92e3` |
| sfx_defeat.ogg | Battle lost | 4.600 | `a608e0d8fc339dcd07c1748b4aee3691` |
| sfx_claim.ogg | Claim reward - quests, events and similar | 0.500 | `02074e3e28aa8da5cfc67d95685b562b` |
| sfx_reward_gold_p08.ogg | Reward scene - gold counting up (sound length = counting time) | 1.900 | `950c1f05f6188319060a93aefe03e3cf` |
| sfx_reward_xp.ogg | Reward scene - XP counting up (sound length = counting time) | 1.900 | `2df598777150d72d01a7bd2a7ef6e6bc` |
| sfx_chest_open.ogg | Reward scene - chest opening. Played as two clips, the file itself untouched: 0-0.56 s (thump and creak) on the lid, 0.72-1.47 s (the glow, quieter) when it is open - web/src/lib/audio/levels.ts `CUE_CLIP` | 3.120 | `b7c72df5828de171b1710f77f2d1e373` |
| sfx_levelup.ogg | Hero level up | 0.800 | `d5476539efa53548de00a785f9031df2` |
| sfx_notify.ogg | Notification - message arrives on the home village scene | 0.550 | `b0ef1b7871de857afde760328fc34eeb` |
| sfx_team_slot.ogg | Team select - hero placed into a slot | 0.060 | `372882440b6f6bbbab9df909b80fc040` |
| sfx_battle_start.ogg | Battle start - after all loading is finished | 1.200 | `1fc30a0dc2b0c276b9895ac372cacf86` |
| sfx_text.ogg | Tutorial dialogue - letter-by-letter text | 0.018 | `209dca3240d96f2b9f8dfe11d3fad2d2` |

Licence note: the glow in sfx_chest_open comes from a YouTube video titled "Shine Compilation Sound Effect (No Copyright)"; check the video description for the source and attribution terms before release.

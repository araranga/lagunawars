# LagunaWars

Browser-based 5v5 single-lane arena game. TypeScript + Three.js + Vite client, authoritative Node.js + Colyseus server, shared JSON configs.

**Design change from original spec:** no leveling system. Shared team XP and skill level-ups (levels 3/6/9) are removed — all 3 equipped active skills are unlocked at full strength from match start.

## Test locally

```bash
npm install
npm run dev
```

- **Game:** http://localhost:5180
- **Server:** `ws://localhost:2567` (Colyseus monitor: http://localhost:2567/colyseus)
- Open the link in one browser: **9 AI bots automatically fill the empty slots** so you can test solo immediately. Open a second tab/window to join as a second human player.
- Pick a loadout (1 weapon, 3 active skills costing ≤ 9, 2 passives, 30 stat points across STR/AGI/INT 5–20) and press **Start Match**.
- Controls: `WASD` move, mouse aim, `Left Click` attack, `Q/E/R` skills, `M` toggle sound.
- Change team on the loadout screen; sound is synthesized via WebAudio (default SFX for all weapons and skill categories).

## Structure

- `shared/src/config/*.json` — all gameplay numbers (game, weapons, 50 skills, 20 passives, creeps).
- `shared/src/index.ts` — shared types, loadout rules, config exports.
- `server/src/engine.ts` — authoritative simulation (movement, hits, damage, cooldowns, deaths, respawns, creeps, towers, cores, status effects, diminishing stuns).
- `server/src/skillModules.ts` — reusable delivery (instant, projectile, zone, support, mobility) + effect modules driven by JSON skill definitions.
- `server/src/bot.ts` — AI behavior (lane push, targeting, kiting, retreating, skill usage).
- `server/src/loadout.ts` — server-side loadout validation and default presets.
- `client/src/models.ts` — distinct hero/weapon/creep/structure models and weapon attack animations.
- `client/src/vfx.ts` — visual effects for all skills, projectiles and zones.
- `client/src/sound.ts` — default synthesized sounds.
- `client/src/ui.ts` — HUD and loadout/end screens.

## Chosen numbers not in the design doc (all in JSON)

| Where | Chosen value |
| --- | --- |
| `game.json` | hero base move speed 5.5, hero radius 0.5, tick rate 20, lane 60×14, respawn ramp +1s/min |
| `game.json` | tower HP 2500 / dmg 120 / 0.8 atk/s / range 7; core HP 4000 / dmg 150 / 0.6 atk/s / range 7 |
| `game.json` | diminishing stun window 4s, 50% per repeat, min 25% |
| `game.json` | spawn offset 6 from core; tower positions ±9, ±19; cores ±30 |
| `weapons.json` | attack ranges (1.6–10.0) for all 10 weapons |
| `skills.json` | damage, range, radius, duration, projectile speed, status magnitudes for all 50 skills |
| `passives.json` | numeric magnitudes for Second Wind, Momentum, Last Stand, Giant Slayer, Burning Touch, Frostbite, Guardian Aura, Creep Hunter, Revenge, etc. |
| `creeps.json` | creep move speeds (3.4 / 3.0 / 2.2), radii (0.45 / 0.45 / 0.9), attack ranges |

## Assets and licenses

- Hero models are selected per weapon in `HERO_MODELS` in `client/src/heroModel.ts`:
  - `sword` → `client/public/models/vanguard.glb` (Vanguard Knight, from Meshy `base_basic_pbr.glb`: 52-joint Mixamo-style rig, `human_000093` idle + `human_000089` walk with root motion stripped, `RightHand` weapon bone; 2K textures downsampled to 1K).
  - `staff` → `client/public/models/staff.glb` (Rune Warden, same 52-joint rig, `human_000093` idle + `human_000089` walk; 1K textures).
  - Meshy rigs without an attack/cast export get code-authored procedural pose clips (`client/src/poseClips.ts`): alternating sword swings on basic attack and a two-arm raise on skill cast.
  - All other weapons → `client/public/models/paladin.glb` (Mixamo-style rigged character with `sword_idle`, `jog_fwd_loop`, `sword_regular_a` clips and `mixamorig:RightHand` weapon bone).
  - Meshy `base_high_pbr.glb` exports are unrigged base meshes and are not used. If a GLB fails to load, the code-built procedural warrior (`client/src/warrior.ts`) is used as fallback.
- `client/public/models/hero.glb` — optional Quaternius "Knight Character" (CC0, via models.codelove.in), currently unused.
- `client/public/hdri/sky.hdr` — Poly Haven "Kloppenheim 02 (Pure Sky)", CC0.
- Everything else (map textures, rocks, trees, weapons, effects, sounds) is procedural in code.

## Commands

```bash
npm run dev          # server + client
npm run dev:server   # server only
npm run dev:client   # client only
npm run check        # typecheck all workspaces
npm run build        # build all workspaces
```

import { CONFIG, getSkill, getWeapon, type HeroState, type PlayerInput, type Team } from '@lagunawars/shared';
import { blankInput, LANE_HALF_X, LANE_HALF_Z } from './engine.js';
import type { Targetable } from './skillModules.js';

export interface BotWorld {
  time: number;
  heroes: HeroState[];
  creeps: Array<Targetable & { kind: 'creep' }>;
  structures: Array<Targetable & { kind: 'tower' | 'core' }>;
}

const PERSONALITIES = ['Aggressive', 'Balanced', 'Cautious', 'Duelist', 'Supportive'];

/** Produces input for bots using the same input channel as human players. */
export function computeBotInput(hero: HeroState, world: BotWorld, slotIndex: number): PlayerInput {
  const input = blankInput();
  if (!hero.alive) return input;

  const weapon = getWeapon(hero.loadout.weaponId);
  const personality = PERSONALITIES[slotIndex % PERSONALITIES.length];
  const isRanged = weapon.range >= 6;
  const forward = hero.team === 'blue' ? 1 : -1;
  const ownCore = world.structures.find(s => s.team === hero.team && s.kind === 'core');
  const hpPct = hero.hp / hero.maxHp;
  const lowHp = hpPct < 0.35;

  const enemies: Targetable[] = [
    ...world.heroes.filter(h => h.alive && h.team !== hero.team),
    ...world.creeps.filter(c => c.alive && c.team !== hero.team),
    ...world.structures.filter(s => s.alive && s.team !== hero.team),
  ];
  const allies = world.heroes.filter(h => h.alive && h.team === hero.team && h.id !== hero.id);

  // Retreat when low HP: head toward own core, use escape/heal skills
  if (lowHp && ownCore) {
    const dx = ownCore.x - hero.x;
    const dz = -hero.z * 0.5;
    const len = Math.max(0.001, Math.hypot(dx, dz));
    input.moveX = dx / len;
    input.moveZ = dz / len;
    const nearestThreat = nearest(hero, enemies, 9);
    input.aimX = nearestThreat ? nearestThreat.x : hero.x + forward * 5;
    input.aimZ = nearestThreat ? nearestThreat.z : hero.z;
    chooseSkills(hero, input, world, nearestThreat, true, isRanged, personality);
    return input;
  }

  // Target selection: nearby enemy hero > nearby creep > structure
  const nearbyHero = nearest(hero, enemies.filter(e => e.kind === 'hero'), personality === 'Aggressive' ? 11 : 8);
  const nearbyCreep = nearest(hero, enemies.filter(e => e.kind === 'creep'), isRanged ? 9 : 6);
  let target: Targetable | undefined = nearbyHero ?? nearbyCreep;
  if (!target) {
    // Push down lane toward the nearest enemy tower/core
    target = nearest(hero, enemies.filter(e => e.kind === 'tower' || e.kind === 'core'), 100);
  }
  if (!target) {
    input.moveX = forward;
    return input;
  }

  const dx = target.x - hero.x;
  const dz = target.z - hero.z;
  const dist = Math.hypot(dx, dz);
  const ux = dx / Math.max(0.001, dist);
  const uz = dz / Math.max(0.001, dist);

  // Lead aim slightly for projectiles
  const lead = isRanged ? Math.min(0.35, dist / 30) : 0;
  input.aimX = target.x + ('vx' in target ? (target as any).vx * lead : 0);
  input.aimZ = target.z + ('vz' in target ? (target as any).vz * lead : 0);

  const desiredRange = Math.max(1.2, weapon.range - target.radius * 0.5);
  if (dist > desiredRange) {
    input.moveX = ux;
    input.moveZ = uz;
  } else if (isRanged && dist < desiredRange * 0.55) {
    // Kite backward while still attacking
    input.moveX = -ux;
    input.moveZ = -uz;
  } else {
    // Slight strafe / spacing so bots don't stack on one pixel
    const strafe = Math.sin(world.time * 1.3 + slotIndex * 1.7) * 0.45;
    input.moveX = -uz * strafe;
    input.moveZ = ux * strafe;
  }

  // Avoid walking into lane walls
  if (hero.x > LANE_HALF_X - 1 && input.moveX > 0) input.moveX = -0.2;
  if (hero.x < -LANE_HALF_X + 1 && input.moveX < 0) input.moveX = 0.2;
  if (Math.abs(hero.z) > LANE_HALF_Z - 1 && Math.sign(hero.z) === Math.sign(input.moveZ)) input.moveZ = -input.moveZ;

  input.attack = dist <= desiredRange + 0.5 && hero.attackCooldown <= 0;
  chooseSkills(hero, input, world, target, false, isRanged, personality, allies);
  return input;
}

function nearest(from: { x: number; z: number }, list: Targetable[], maxRange: number): Targetable | undefined {
  let best: Targetable | undefined;
  let bestDist = maxRange;
  for (const e of list) {
    if (!e.alive) continue;
    const d = Math.hypot(e.x - from.x, e.z - from.z) - e.radius;
    if (d < bestDist) { bestDist = d; best = e; }
  }
  return best;
}

function chooseSkills(
  hero: HeroState,
  input: PlayerInput,
  world: BotWorld,
  target: Targetable | undefined,
  retreating: boolean,
  isRanged: boolean,
  personality: string,
  allies: HeroState[] = [],
) {
  const dist = target ? Math.hypot(target.x - hero.x, target.z - hero.z) : 99;
  const forward = hero.team === 'blue' ? 1 : -1;

  for (let i = 0; i < 3; i++) {
    if (hero.skillCooldowns[i] > 0 || retreating && hero.stunnedUntil > world.time) continue;
    const id = hero.loadout.activeSkillIds[i];
    const def = getSkill(id);
    if (!def) continue;

    let use = false;
    let aimX = input.aimX;
    let aimZ = input.aimZ;

    const isHealOrShield = Boolean(def.heal || def.shield || def.cleanse);
    const isEscape = def.dash !== undefined || def.teleportBehind || def.untargetable || def.stealth || def.speedBuff;
    const isSupportBuff = Boolean(def.teamBuff || def.selfBuff || def.reflect || def.decoy || def.taunt);

    if (isHealOrShield) {
      const hurtAlly = [hero, ...allies].find(a => a.hp / a.maxHp < 0.7);
      if (hurtAlly) { use = true; aimX = hurtAlly.x; aimZ = hurtAlly.z; }
    } else if (retreating && isEscape) {
      use = true;
      aimX = hero.x + (hero.team === 'blue' ? -6 : 6);
      aimZ = hero.z;
    } else if (isSupportBuff) {
      const enemiesNear = world.heroes.filter(h => h.alive && h.team !== hero.team && Math.hypot(h.x - hero.x, h.z - hero.z) < 8).length;
      use = enemiesNear >= 1 || (personality === 'Supportive' && allies.length > 0);
    } else if (target) {
      const range = def.range ?? (def.dash ? Math.abs(def.dash) + 2 : 6);
      if (def.category === 'Mobility' && def.dash && !def.damage) {
        use = dist > (isRanged ? 7 : 3) && dist < range + 2;
        aimX = target.x; aimZ = target.z;
      } else if (def.shape === 'circle' && def.category === 'Area') {
        const clustered = world.creeps.filter(c => c.alive && c.team !== hero.team && Math.hypot(c.x - target.x, c.z - target.z) < (def.radius ?? 3)).length;
        use = dist <= range && (clustered >= 1 || target.kind === 'hero' || dist < 5);
        aimX = target.x; aimZ = target.z;
      } else if (def.category === 'Melee') {
        use = dist <= Math.max(range, 2.6);
        aimX = target.x; aimZ = target.z;
      } else {
        use = dist <= range + (isRanged ? 1.5 : 0.5);
        aimX = target.x; aimZ = target.z;
      }
    }

    if (use) {
      input.skills[i] = true;
      input.aimX = aimX;
      input.aimZ = aimZ;
    }
  }
  void forward;
}

export function botPersonalityName(slot: number): string {
  return PERSONALITIES[slot % PERSONALITIES.length];
}

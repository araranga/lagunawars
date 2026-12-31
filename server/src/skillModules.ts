import type { HeroState, Team, Vec2 } from '@lagunawars/shared';

export interface Targetable {
  id: string;
  team: Team;
  x: number;
  z: number;
  hp: number;
  maxHp: number;
  alive: boolean;
  radius: number;
  kind: 'hero' | 'creep' | 'tower' | 'core';
  /** Present on heroes and creeps (status effects) */
  stunnedUntil?: number;
  slowedUntil?: number;
  slowPct?: number;
  rootedUntil?: number;
  silencedUntil?: number;
  shield?: number;
  shieldUntil?: number;
}

export interface DamageSpec {
  amount: number;
  fromId: string;
  team: Team;
  isSkill: boolean;
  isMelee?: boolean;
  isProjectile?: boolean;
  bonusLowHpThresholdPct?: number;
  bonusLowHpMultiplier?: number;
}

export interface StatusSpec {
  slow?: { pct: number; duration: number };
  dot?: { dps: number; duration: number };
  stun?: number;
  root?: number;
  silence?: number;
  pull?: number;
  knockback?: number;
  taunt?: number;
  cleanse?: boolean;
}

export interface ProjectileSpawn {
  team: Team;
  ownerId: string;
  skillId: number;
  x: number;
  z: number;
  vx: number;
  vz: number;
  damage: number;
  radius: number;
  shape: 'single' | 'line' | 'circle';
  ttl: number;
  splashRadius?: number;
  slow?: { pct: number; duration: number };
  dot?: { dps: number; duration: number };
  pierce?: number;
  returnToOwner?: boolean;
  pull?: number;
  stun?: number;
  silence?: number;
  root?: number;
  color: number;
}

export interface ZoneSpawn {
  team: Team;
  ownerId: string;
  skillId: number;
  kind: 'damage' | 'heal' | 'delayed' | 'pull' | 'wall';
  x: number;
  z: number;
  radius: number;
  damage: number;
  heal?: number;
  delay?: number;
  duration?: number;
  slow?: { pct: number; duration: number };
  dot?: { dps: number; duration: number };
  color: number;
}

export interface EffectApi {
  now(): number;
  damage(target: Targetable, spec: DamageSpec): void;
  heal(target: Targetable, amount: number, fromId: string): void;
  shield(target: Targetable, amount: number, duration: number): void;
  applyStatus(target: Targetable, status: StatusSpec, fromId: string, team: Team): void;
  dash(hero: HeroState, dx: number, dz: number, distance: number): void;
  teleportBehind(hero: HeroState, target: Targetable): void;
  swap(hero: HeroState, target: Targetable): void;
  buff(hero: HeroState, kind: 'speed' | 'damage' | 'invuln' | 'stealth' | 'reflect' | 'decoy' | 'teamDamage', pct: number, duration: number): void;
  spawnZone(zone: ZoneSpawn): void;
  spawnProjectile(projectile: ProjectileSpawn): void;
  emit(kind: 'slash' | 'hit' | 'burst' | 'heal' | 'skill', x: number, z: number, opts?: { radius?: number; color?: number; text?: string }): void;
  enemiesInCircle(team: Team, x: number, z: number, radius: number): Targetable[];
  alliesInCircle(team: Team, x: number, z: number, radius: number): Targetable[];
  nearestEnemy(team: Team, x: number, z: number, maxRange: number): Targetable | undefined;
  enemiesInCone(team: Team, x: number, z: number, dir: Vec2, range: number, angleDeg: number): Targetable[];
  directionTo(hero: HeroState): Vec2;
}

export interface SkillDef {
  id: number;
  name: string;
  category: string;
  effect: string;
  cooldown: number;
  cost: number;
  damage: number;
  range?: number;
  shape?: string;
  angle?: number;
  radius?: number;
  width?: number;
  hits?: number;
  delay?: number;
  duration?: number;
  projectileSpeed?: number;
  projectiles?: number;
  spreadDeg?: number;
  dash?: number;
  heal?: number;
  shield?: number;
  speedBuff?: { pct: number; duration: number };
  selfBuff?: { damagePct: number; damageTakenPct: number; duration: number };
  teamBuff?: { damagePct: number; duration: number };
  slow?: { pct: number; duration: number };
  dot?: { dps: number; duration: number };
  stun?: number;
  root?: number;
  silence?: number;
  pull?: number;
  knockback?: number;
  taunt?: number;
  untargetable?: number;
  stealth?: number;
  reflect?: number;
  decoy?: number;
  cleanse?: boolean;
  return?: boolean;
  swap?: boolean;
  teleportBehind?: boolean;
  bonusLowHp?: { thresholdPct: number; multiplier: number };
}

const defsById = new Map<number, SkillDef>();

export function registerSkillDefs(defs: SkillDef[]) {
  defsById.clear();
  for (const d of defs) defsById.set(d.id, d);
}

export function categoryColor(category?: string): number {
  switch (category) {
    case 'Melee': return 0xffaa55;
    case 'Ranged': return 0x55ccff;
    case 'Area': return 0xff5577;
    case 'Mobility': return 0x77ff99;
    case 'Support': return 0xffee66;
    default: return 0xffffff;
  }
}

function normalize(dx: number, dz: number, fx: number, fz: number): Vec2 {
  const len = Math.hypot(dx, dz);
  return len < 0.001 ? { x: fx, z: fz } : { x: dx / len, z: dz / len };
}

function rotate(v: Vec2, rad: number): Vec2 {
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  return { x: v.x * c - v.z * s, z: v.x * s + v.z * c };
}

/** Reusable delivery + effect pipeline; driven entirely by JSON skill definitions. */
export function executeSkill(skillId: number, caster: HeroState, aim: Vec2, api: EffectApi): boolean {
  const def = defsById.get(skillId);
  if (!def) return false;
  const dir = normalize(aim.x - caster.x, aim.z - caster.z, caster.aimX, caster.aimZ);
  const color = categoryColor(def.category);
  const range = def.range ?? 6;
  const point = { x: caster.x + dir.x * Math.min(range, 8), z: caster.z + dir.z * Math.min(range, 8) };

  // --- Mobility / self-buff module ---
  if (def.dash !== undefined) api.dash(caster, dir.x, dir.z, def.dash);
  if (def.teleportBehind) {
    const t = api.nearestEnemy(caster.team, caster.x, caster.z, range);
    if (t) api.teleportBehind(caster, t);
  }
  if (def.swap) {
    const t = api.nearestEnemy(caster.team, aim.x, aim.z, range);
    if (t) api.swap(caster, t);
  }
  if (def.untargetable) api.buff(caster, 'invuln', 0, def.untargetable);
  if (def.stealth) api.buff(caster, 'stealth', 0, def.stealth);
  if (def.reflect) api.buff(caster, 'reflect', 0, def.reflect);
  if (def.decoy) api.buff(caster, 'decoy', 0, def.decoy);
  if (def.speedBuff) api.buff(caster, 'speed', def.speedBuff.pct, def.speedBuff.duration);
  if (def.selfBuff) api.buff(caster, 'damage', def.selfBuff.damagePct, def.selfBuff.duration);
  if (def.teamBuff) api.buff(caster, 'teamDamage', def.teamBuff.damagePct, def.teamBuff.duration);

  // --- Support module ---
  if (def.cleanse) {
    for (const ally of api.alliesInCircle(caster.team, caster.x, caster.z, range)) {
      if ('stunnedUntil' in ally) api.applyStatus(ally, { cleanse: true }, caster.id, caster.team);
    }
  }
  if (def.shield) {
    const target = pickAlly(api, caster, dir, range, true) ?? caster;
    api.shield(target, def.shield, def.duration ?? 5);
    api.emit('heal', target.x, target.z, { color: 0xffee66 });
  }
  if (def.heal) {
    if (def.shape === 'circle') {
      for (const ally of api.alliesInCircle(caster.team, point.x, point.z, def.radius ?? 3)) {
        api.heal(ally, def.heal, caster.id);
      }
      api.emit('heal', point.x, point.z, { radius: def.radius ?? 3 });
    } else {
      const target = pickAlly(api, caster, dir, range, false) ?? caster;
      api.heal(target, def.heal, caster.id);
      if (target.id !== caster.id) api.emit('heal', target.x, target.z);
    }
  }

  // --- Delayed / persistent zone delivery module ---
  if (def.category === 'Area' && (def.delay || def.duration) && (def.shape === 'circle' || def.shape === 'line')) {
    api.spawnZone({
      team: caster.team,
      ownerId: caster.id,
      skillId: def.id,
      kind: def.heal ? 'heal' : def.delay ? 'delayed' : def.damage > 0 || def.dot ? 'damage' : 'wall',
      x: point.x,
      z: point.z,
      radius: def.radius ?? (def.width ? def.width / 2 : 2.5),
      damage: def.delay ? def.damage : def.hits ? def.damage : def.damage / (def.duration ?? 1),
      heal: def.heal,
      delay: def.delay,
      duration: def.duration,
      slow: def.slow,
      dot: def.dot,
      color,
    });
    api.emit('skill', point.x, point.z, { radius: def.radius ?? 2.5, color, text: def.name });
    return true;
  }

  // --- Projectile delivery module ---
  if (def.projectileSpeed) {
    const count = def.projectiles ?? 1;
    const spread = ((def.spreadDeg ?? 0) * Math.PI) / 180;
    for (let i = 0; i < count; i++) {
      const offset = count === 1 ? 0 : -spread / 2 + (spread * i) / (count - 1);
      const pdir = rotate(dir, offset);
      api.spawnProjectile({
        team: caster.team,
        ownerId: caster.id,
        skillId: def.id,
        x: caster.x + pdir.x * 0.6,
        z: caster.z + pdir.z * 0.6,
        vx: pdir.x * def.projectileSpeed,
        vz: pdir.z * def.projectileSpeed,
        damage: def.damage,
        radius: 0.35,
        shape: def.shape === 'line' ? 'line' : 'single',
        ttl: range / def.projectileSpeed,
        splashRadius: def.radius,
        slow: def.slow,
        dot: def.dot,
        pierce: def.shape === 'line' ? 99 : def.return ? 99 : 0,
        returnToOwner: def.return,
        pull: def.pull,
        stun: def.stun,
        silence: def.silence,
        root: def.root,
        color,
      });
    }
    api.emit('skill', caster.x, caster.z, { color, text: def.name });
    return true;
  }

  // --- Instant hit delivery module (single / cone / circle / line) ---
  const hits = def.hits ?? 1;
  const hitCenter = def.category === 'Mobility' ? { x: caster.x, z: caster.z } :
    def.shape === 'circle' ? { x: caster.x + dir.x * Math.min(range, 6), z: caster.z + dir.z * Math.min(range, 6) } : point;

  for (let i = 0; i < hits; i++) {
    let targets: Targetable[] = [];
    if (def.shape === 'circle') {
      targets = api.enemiesInCircle(caster.team, hitCenter.x, hitCenter.z, def.radius ?? range);
    } else if (def.shape === 'cone') {
      targets = api.enemiesInCone(caster.team, caster.x, caster.z, dir, range, def.angle ?? 100);
    } else if (def.shape === 'line') {
      targets = api.enemiesInCircle(caster.team, point.x, point.z, (def.width ?? 1.5) / 2);
    } else if (def.category === 'Mobility') {
      targets = api.enemiesInCircle(caster.team, caster.x, caster.z, def.radius ?? range);
    } else {
      const t = api.nearestEnemy(caster.team, aim.x, aim.z, Math.max(range, 2.2));
      if (t) targets = [t];
    }

    // Apply per-hit damage and status effects via shared effect module
    applyHitPackage(targets, caster, def.damage / hits, def, api);
    api.emit(def.shape === 'circle' ? 'burst' : 'slash', hitCenter.x, hitCenter.z, {
      radius: def.radius ?? range,
      color,
    });
  }

  if (def.taunt) {
    for (const t of api.enemiesInCircle(caster.team, caster.x, caster.z, def.radius ?? 4)) {
      api.applyStatus(t, { taunt: def.taunt }, caster.id, caster.team);
    }
  }
  api.emit('skill', caster.x, caster.z, { color, text: def.name });
  return true;
}

export function applyHitPackage(
  targets: Targetable[],
  caster: HeroState,
  baseDamage: number,
  spec: {
    bonusLowHp?: { thresholdPct: number; multiplier: number };
    slow?: { pct: number; duration: number };
    dot?: { dps: number; duration: number };
    stun?: number;
    root?: number;
    silence?: number;
    pull?: number;
    knockback?: number;
  },
  api: EffectApi,
) {
  for (const target of targets) {
    let amount = baseDamage;
    if (spec.bonusLowHp && target.hp / target.maxHp <= spec.bonusLowHp.thresholdPct / 100) {
      amount *= spec.bonusLowHp.multiplier;
    }
    if (amount > 0) {
      api.damage(target, { amount, fromId: caster.id, team: caster.team, isSkill: true });
    }
    api.applyStatus(target, {
      slow: spec.slow,
      dot: spec.dot,
      stun: spec.stun,
      root: spec.root,
      silence: spec.silence,
      pull: spec.pull,
      knockback: spec.knockback,
    }, caster.id, caster.team);
  }
}

function pickAlly(api: EffectApi, caster: HeroState, dir: Vec2, range: number, prefersLowHp: boolean): Targetable | undefined {
  const allies = api.alliesInCircle(caster.team, caster.x, caster.z, range);
  let best: Targetable | undefined;
  let bestScore = -Infinity;
  for (const a of allies) {
    const dist = Math.max(0.001, Math.hypot(a.x - caster.x, a.z - caster.z));
    const dot = ((a.x - caster.x) * dir.x + (a.z - caster.z) * dir.z) / dist;
    const missing = (a.maxHp - a.hp) / a.maxHp;
    const score = dot * 2 + (prefersLowHp ? missing * 3 : missing * 2) - dist * 0.05;
    if (score > bestScore) { bestScore = score; best = a; }
  }
  return best;
}

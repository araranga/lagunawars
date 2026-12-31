import {
  CONFIG, getCreep, getPassive, getSkill, getWeapon,
  type CreepState, type EffectEvent, type HeroState, type Loadout,
  type PlayerInput, type ProjectileState, type StructureState, type Team, type Vec2, type ZoneState,
} from '@lagunawars/shared';
import {
  applyHitPackage, categoryColor, executeSkill, registerSkillDefs,
  type DamageSpec, type EffectApi, type StatusSpec, type Targetable,
} from './skillModules.js';

registerSkillDefs(CONFIG.skills);

const { game, weapons, creeps: creepDefs } = CONFIG;
const HERO = game.hero;
const MATCH = game.match;
const TICK_DT = 1 / MATCH.tickRate;
const LANE_HALF_X = game.lane.length / 2 + 3;
const LANE_HALF_Z = game.lane.width / 2;

interface Buff { kind: 'speed' | 'damage' | 'invuln' | 'stealth' | 'reflect' | 'decoy' | 'teamDamage'; pct: number; until: number; }
interface Dot { dps: number; until: number; fromId: string; team: Team; lastTickAt: number; }
interface DotOnTarget { dps: number; until: number; fromId: string; team: Team; lastTickAt: number; }

interface HeroRuntime extends HeroState {
  lastAttackAt: number;
  lastStunAt: number;
  lastStandardStunDuration: number;
  stunCount: number;
  buffs: Buff[];
  dots: Dot[];
  lastCombatAt: number;
  lastStandUsed: boolean;
  tauntTargetId: string | null;
  speedBuffPct: number;
  speedBuffUntil: number;
  damageBuffPct: number;
  damageBuffUntil: number;
  damageTakenBuffPct: number;
  damageTakenBuffUntil: number;
  pendingRespawnTeam?: Team;
}

export interface Snapshot {
  time: number;
  phase: 'lobby' | 'playing' | 'ended';
  winner: Team | null;
  wave: number;
  nextWaveIn: number;
  tickDt: number;
  heroes: HeroState[];
  creeps: CreepState[];
  structures: StructureState[];
  projectiles: ProjectileState[];
  zones: ZoneState[];
  effects: EffectEvent[];
}

export function blankInput(): PlayerInput {
  return { seq: 0, moveX: 0, moveZ: 0, aimX: 0, aimZ: 0, attack: false, skills: [false, false, false] };
}

export class ArenaEngine {
  time = 0;
  phase: 'lobby' | 'playing' | 'ended' = 'lobby';
  winner: Team | null = null;
  wave = 0;
  nextWaveAt = 30;
  private heroes = new Map<string, HeroRuntime>();
  private creeps: CreepState[] = [];
  private structures: StructureState[] = [];
  private projectiles: ProjectileState[] = [];
  private zones: ZoneState[] = [];
  private effects: EffectEvent[] = [];
  private inputs = new Map<string, PlayerInput>();
  private creepDots = new Map<string, DotOnTarget[]>();
  private nextId = 1;
  private revengeUntil = 0;
  private revengeTeam: Team | null = null;
  private corpseCleanup = 0;

  constructor() {
    this.resetLobby();
  }

  private uid(prefix: string): string {
    return `${prefix}_${this.nextId++}`;
  }

  resetLobby() {
    this.heroes.clear();
    this.creeps = [];
    this.projectiles = [];
    this.zones = [];
    this.effects = [];
    this.inputs.clear();
    this.creepDots.clear();
    this.time = 0;
    this.wave = 0;
    this.winner = null;
    this.nextWaveAt = 30;
    this.phase = 'lobby';
    this.buildStructures();
  }

  private buildStructures() {
    const t = game.towers;
    const c = game.core;
    this.structures = [
      { id: 'blue_core', kind: 'core', team: 'blue', radius: c.radius, x: -30, z: 0, hp: c.hp, maxHp: c.hp, alive: true, attackCooldown: 0 },
      { id: 'blue_tower_1', kind: 'tower', team: 'blue', radius: t.radius, x: -19, z: 0, hp: t.hp, maxHp: t.hp, alive: true, attackCooldown: 0 },
      { id: 'blue_tower_2', kind: 'tower', team: 'blue', radius: t.radius, x: -9, z: 0, hp: t.hp, maxHp: t.hp, alive: true, attackCooldown: 0 },
      { id: 'red_core', kind: 'core', team: 'red', radius: c.radius, x: 30, z: 0, hp: c.hp, maxHp: c.hp, alive: true, attackCooldown: 0 },
      { id: 'red_tower_1', kind: 'tower', team: 'red', radius: t.radius, x: 19, z: 0, hp: t.hp, maxHp: t.hp, alive: true, attackCooldown: 0 },
      { id: 'red_tower_2', kind: 'tower', team: 'red', radius: t.radius, x: 9, z: 0, hp: t.hp, maxHp: t.hp, alive: true, attackCooldown: 0 },
    ];
  }

  startMatch() {
    this.time = 0;
    this.wave = 0;
    this.winner = null;
    this.nextWaveAt = 2;
    this.phase = 'playing';
    this.creeps = [];
    this.projectiles = [];
    this.zones = [];
    this.effects = [];
    this.creepDots.clear();
    this.buildStructures();
    for (const hero of this.heroes.values()) {
      const stats = this.computeHeroStats(hero.loadout);
      hero.maxHp = stats.maxHp;
      hero.hp = stats.maxHp;
      hero.alive = true;
      hero.respawnAt = 0;
      hero.x = hero.team === 'blue' ? -26 : 26;
      hero.z = (Math.random() - 0.5) * 4;
      hero.aimX = hero.team === 'blue' ? 1 : -1;
      hero.aimZ = 0;
      hero.vx = 0;
      hero.vz = 0;
      hero.attackCooldown = 0;
      hero.attackSwingAt = 0;
      hero.skillCooldowns = [0, 0, 0];
      hero.stunnedUntil = 0;
      hero.slowedUntil = 0;
      hero.slowPct = 0;
      hero.rootedUntil = 0;
      hero.silencedUntil = 0;
      hero.untargetableUntil = 0;
      hero.stealthUntil = 0;
      hero.shield = 0;
      hero.shieldUntil = 0;
      hero.comboStep = 0;
      hero.damageDealt = 0;
      hero.kills = 0;
      hero.deaths = 0;
      hero.buffs = [];
      hero.dots = [];
      hero.lastCombatAt = 0;
      hero.lastStandUsed = false;
      hero.tauntTargetId = null;
      hero.speedBuffPct = 0;
      hero.speedBuffUntil = 0;
      hero.damageBuffPct = 0;
      hero.damageBuffUntil = 0;
      hero.damageTakenBuffPct = 0;
      hero.damageTakenBuffUntil = 0;
      hero.lastAttackAt = -10;
      hero.lastStunAt = -10;
      hero.lastStandardStunDuration = 0;
      hero.stunCount = 0;
    }
    this.emit('burst', 0, 0, { radius: 4, color: 0xffffff, text: 'MATCH START' });
  }

  addHero(id: string, name: string, team: Team, isBot: boolean, loadout: Loadout): HeroState {
    const stats = this.computeHeroStats(loadout);
    const hero: HeroRuntime = {
      id, kind: 'hero', name, team, isBot,
      radius: HERO.radius,
      x: team === 'blue' ? -26 : 26,
      z: (Math.random() - 0.5) * 4,
      aimX: team === 'blue' ? 1 : -1,
      aimZ: 0,
      vx: 0, vz: 0,
      hp: stats.maxHp, maxHp: stats.maxHp, alive: true, respawnAt: 0,
      attackCooldown: 0, attackSwingAt: 0, skillCooldowns: [0, 0, 0],
      stunnedUntil: 0, slowedUntil: 0, slowPct: 0, rootedUntil: 0,
      silencedUntil: 0, untargetableUntil: 0, stealthUntil: 0,
      shield: 0, shieldUntil: 0, comboStep: 0, loadout,
      damageDealt: 0, kills: 0, deaths: 0,
      lastAttackAt: -10, lastStunAt: -10, lastStandardStunDuration: 0, stunCount: 0,
      buffs: [], dots: [], lastCombatAt: 0, lastStandUsed: false, tauntTargetId: null,
      speedBuffPct: 0, speedBuffUntil: 0, damageBuffPct: 0, damageBuffUntil: 0,
      damageTakenBuffPct: 0, damageTakenBuffUntil: 0,
    };
    this.heroes.set(id, hero);
    this.inputs.set(id, blankInput());
    return this.publicHero(hero);
  }

  removeHero(id: string) {
    this.heroes.delete(id);
    this.inputs.delete(id);
  }

  setInput(id: string, input: PlayerInput) {
    if (!this.heroes.has(id)) return;
    this.inputs.set(id, input);
  }

  getHero(id: string): HeroState | undefined {
    const h = this.heroes.get(id);
    return h ? this.publicHero(h) : undefined;
  }

  allHeroes(): HeroState[] {
    return [...this.heroes.values()].map(h => this.publicHero(h));
  }

  hasPassive(hero: HeroRuntime, id: number): boolean {
    return hero.loadout.passiveIds.includes(id);
  }

  private passive(hero: HeroRuntime, id: number): Record<string, any> | undefined {
    return this.hasPassive(hero, id) ? getPassive(id) : undefined;
  }

  computeHeroStats(loadout: Loadout) {
    const { STR, AGI, INT } = loadout.stats;
    let maxHp = HERO.baseHp + STR * HERO.strHpPerPoint;
    const vit = loadout.passiveIds.includes(3) ? getPassive(3) : undefined;
    if (vit?.maxHpPct) maxHp *= 1 + vit.maxHpPct / 100;
    let moveSpeed = HERO.moveSpeed * (1 + (AGI * HERO.agiMoveSpeedPctPerPoint) / 100);
    const swift = loadout.passiveIds.includes(4) ? getPassive(4) : undefined;
    if (swift?.moveSpeedPct) moveSpeed *= 1 + swift.moveSpeedPct / 100;
    const quick = loadout.passiveIds.includes(5) ? getPassive(5) : undefined;
    const attackSpeedBonus = AGI * HERO.agiAttackSpeedPctPerPoint + (quick?.attackSpeedPct ?? 0);
    const cdr = Math.min(50, INT * HERO.intCooldownReductionPctPerPoint + (loadout.passiveIds.includes(6) ? 10 : 0));
    return { maxHp, moveSpeed, attackSpeedBonus, cdr, skillDamageMultiplier: 1 + (INT * HERO.intSkillDamagePctPerPoint) / 100 };
  }

  step(dt = TICK_DT) {
    if (this.phase !== 'playing') return;
    this.time += dt;
    this.revengeUntil = 0;

    // 1. Heroes: input -> AI or player -> movement/attack/skills
    for (const hero of this.heroes.values()) {
      this.updateHero(hero, dt);
    }
    // 2. Creep waves & creep AI
    if (this.time >= this.nextWaveAt) {
      this.spawnWave();
      this.nextWaveAt += 30;
    }
    this.updateCreeps(dt);
    // 3. Structures
    this.updateStructures(dt);
    // 4. Projectiles, zones and lingering effects
    this.updateProjectiles(dt);
    this.updateZones(dt);
    this.updateDots(dt);
    // 5. Cleanup dead & respawns
    this.cleanup(dt);
    // 6. Win check
    const blueCore = this.structures.find(s => s.id === 'blue_core')!;
    const redCore = this.structures.find(s => s.id === 'red_core')!;
    if (!blueCore.alive || !redCore.alive) {
      this.phase = 'ended';
      this.winner = !blueCore.alive ? 'red' : 'blue';
      this.emit('burst', this.winner === 'blue' ? 30 : -30, 0, { radius: 8, color: this.winner === 'blue' ? 0x4488ff : 0xff4444, text: `${this.winner.toUpperCase()} WINS` });
    }
  }

  private updateHero(hero: HeroRuntime, dt: number) {
    if (!hero.alive) {
      if (this.time >= hero.respawnAt) this.respawnHero(hero);
      return;
    }
    const stats = this.computeHeroStats(hero.loadout);
    hero.attackCooldown = Math.max(0, hero.attackCooldown - dt);
    for (let i = 0; i < 3; i++) hero.skillCooldowns[i] = Math.max(0, hero.skillCooldowns[i] - dt);
    if (hero.shield > 0 && this.time >= hero.shieldUntil) hero.shield = 0;
    if (this.time > hero.lastAttackAt + 2) hero.comboStep = 0;
    if (this.time > hero.speedBuffUntil) hero.speedBuffPct = 0;
    if (this.time > hero.damageBuffUntil) hero.damageBuffPct = 0;
    if (this.time > hero.damageTakenBuffUntil) hero.damageTakenBuffPct = 0;
    hero.buffs = hero.buffs.filter(b => b.until > this.time);

    const input = this.inputs.get(hero.id) ?? blankInput();
    const stunned = this.time < hero.stunnedUntil;
    const rooted = this.time < hero.rootedUntil;
    const silenced = this.time < hero.silencedUntil;

    // Aim
    const aimDx = input.aimX - hero.x;
    const aimDz = input.aimZ - hero.z;
    if (Math.hypot(aimDx, aimDz) > 0.05) {
      const len = Math.hypot(aimDx, aimDz);
      hero.aimX = aimDx / len;
      hero.aimZ = aimDz / len;
    }

    // Movement (with slow, speed buff, root, stun)
    let moveX = input.moveX;
    let moveZ = input.moveZ;
    const mlen = Math.hypot(moveX, moveZ);
    if (mlen > 1) { moveX /= mlen; moveZ /= mlen; }
    let speed = stats.moveSpeed * (1 + hero.speedBuffPct / 100);
    if (this.time < hero.slowedUntil) speed *= 1 - hero.slowPct / 100;
    if (stunned || rooted) { moveX = 0; moveZ = 0; speed = 0; }
    hero.vx = moveX * speed;
    hero.vz = moveZ * speed;
    hero.x = clamp(hero.x + hero.vx * dt, -LANE_HALF_X, LANE_HALF_X);
    hero.z = clamp(hero.z + hero.vz * dt, -LANE_HALF_Z, LANE_HALF_Z);

    // Second Wind regen
    const secondWind = this.passive(hero, 9);
    if (secondWind && this.time - hero.lastCombatAt >= secondWind.outOfCombatDelay) {
      hero.hp = Math.min(hero.maxHp, hero.hp + (hero.maxHp * secondWind.outOfCombatRegenPctPerSec) / 100 * dt);
    }

    // Attack
    if (input.attack && !stunned && hero.attackCooldown <= 0 && !this.isUntargetable(hero)) {
      this.basicAttack(hero, stats);
    }

    // Skills (no leveling: all 3 unlocked at full strength from start)
    if (!stunned && !silenced) {
      const cdr = stats.cdr;
      for (let i = 0; i < 3; i++) {
        if (!input.skills[i]) continue;
        if (hero.skillCooldowns[i] > 0) continue;
        const skillId = hero.loadout.activeSkillIds[i];
        const def = getSkill(skillId);
        if (!def) continue;
        const api = this.makeApi(hero);
        const cast = executeSkill(skillId, hero, { x: input.aimX, z: input.aimZ }, api);
        if (cast) {
          hero.skillCooldowns[i] = def.cooldown * (1 - cdr / 100);
          hero.lastCombatAt = this.time;
        }
      }
    }
  }

  private isUntargetable(hero: HeroRuntime): boolean {
    return this.time < hero.untargetableUntil || this.time < hero.stealthUntil;
  }

  private basicAttack(hero: HeroRuntime, stats: ReturnType<ArenaEngine['computeHeroStats']>) {
    const weapon = getWeapon(hero.loadout.weaponId);
    let attackSpeed = weapon.attacksPerSecond * (1 + stats.attackSpeedBonus / 100 + hero.damageBuffPct * 0);
    const quick = this.passive(hero, 5);
    void quick;
    if (weapon.id === 'dual_axes' && hero.hp / hero.maxHp < 0.5) attackSpeed *= 1.25;
    if (hero.speedBuffPct > 0 && weapon.id === 'daggers') attackSpeed *= 1.1;
    hero.attackCooldown = 1 / Math.max(0.2, attackSpeed);
    hero.lastAttackAt = this.time;
    hero.attackSwingAt = this.time;
    hero.lastCombatAt = this.time;

    const statMult = 1 + hero.loadout.stats[weapon.stat as 'STR' | 'AGI' | 'INT'] / 100;
    let damage = weapon.damage * statMult * (1 + hero.damageBuffPct / 100);
    if (weapon.id === 'staff') damage *= stats.skillDamageMultiplier;
    let range = weapon.range;
    let shape: 'single' | 'cone' = 'single';
    let coneAngle = 60;

    if (weapon.id === 'sword') {
      hero.comboStep = (hero.comboStep + 1) % 3;
      if (hero.comboStep === 0) damage *= 1.5; // 3rd hit bonus
    } else if (weapon.id === 'greatsword') {
      shape = 'cone'; coneAngle = 80;
    } else if (weapon.id === 'sword_shield') {
      range = 1.9;
    }

    this.emit('slash', hero.x, hero.z, { radius: range, color: weapon.stat === 'STR' ? 0xffddee : 0x99ddff });

    // Ranged weapons deliver projectiles
    if (weapon.id === 'bow' || weapon.id === 'crossbow' || weapon.id === 'staff') {
      const speed = weapon.id === 'crossbow' ? 22 : weapon.id === 'staff' ? 15 : 19;
      this.projectiles.push({
        id: this.uid('p'), team: hero.team, ownerId: hero.id,
        x: hero.x + hero.aimX * 0.6, z: hero.z + hero.aimZ * 0.6,
        vx: hero.aimX * speed, vz: hero.aimZ * speed,
        damage, radius: weapon.id === 'crossbow' ? 0.4 : 0.3, shape: 'single',
        ttl: range / speed,
        splashRadius: weapon.id === 'staff' ? 1.8 : undefined,
        pierce: weapon.id === 'crossbow' ? 1 : 0,
        color: weapon.id === 'staff' ? 0xaa77ff : 0xffeeaa,
      });
      return;
    }

    // Melee delivery
    const api = this.makeApi(hero);
    let targets: Targetable[] = shape === 'cone'
      ? api.enemiesInCone(hero.team, hero.x, hero.z, { x: hero.aimX, z: hero.aimZ }, range, coneAngle)
      : this.enemiesInAttackArc(hero, range, weapon.id === 'greatsword' ? 60 : 45);
    for (const t of targets) {
      let finalDamage = damage;
      // Daggers backstab
      if (weapon.id === 'daggers' && 'aimX' in t) {
        const th = t as HeroRuntime;
        const dot = ((hero.x - t.x) * th.aimX + (hero.z - t.z) * th.aimZ) / Math.max(0.001, Math.hypot(hero.x - t.x, hero.z - t.z));
        if (dot < -0.3) finalDamage *= 1.6;
      }
      this.damage(t, { amount: finalDamage, fromId: hero.id, team: hero.team, isSkill: false, isMelee: true });
      if (weapon.id === 'war_hammer') this.applyStatus(t, { knockback: 1.2 }, hero.id, hero.team);
      if (this.passive(hero, 15)) this.applyStatus(t, { dot: { dps: 15, duration: 3 } }, hero.id, hero.team);
      if (this.passive(hero, 16)) this.applyStatus(t, { slow: { pct: 15, duration: 2 } }, hero.id, hero.team);
      if (this.passive(hero, 10) && weapon.id !== 'bow') {
        // Thorns handled on incoming damage
      }
    }
    void api;
  }

  private enemiesInAttackArc(hero: HeroRuntime, range: number, halfAngleDeg: number): Targetable[] {
    const out: Targetable[] = [];
    for (const t of this.allTargetables()) {
      if (t.team === hero.team || !t.alive || t.kind === 'tower' || t.kind === 'core') continue;
      const dx = t.x - hero.x;
      const dz = t.z - hero.z;
      const dist = Math.hypot(dx, dz);
      if (dist > range + t.radius) continue;
      const dot = (dx * hero.aimX + dz * hero.aimZ) / Math.max(0.001, dist);
      if (dot >= Math.cos((halfAngleDeg * Math.PI) / 180)) out.push(t);
    }
    return out;
  }

  private spawnWave() {
    this.wave += 1;
    const count = 3;
    for (let i = 0; i < count; i++) {
      this.spawnCreep('melee', 'blue', -24, -1.8 + i * 1.8);
      this.spawnCreep('melee', 'red', 24, -1.8 + i * 1.8);
    }
    this.spawnCreep('ranged', 'blue', -25, 0);
    this.spawnCreep('ranged', 'red', 25, 0);
    if (this.wave % 5 === 0) {
      this.spawnCreep('siege', 'blue', -25, 0);
      this.spawnCreep('siege', 'red', 25, 0);
    }
    this.emit('burst', 0, 0, { radius: 5, color: 0xffffff, text: `WAVE ${this.wave}` });
  }

  private spawnCreep(kind: 'melee' | 'ranged' | 'siege', team: Team, x: number, z: number) {
    const def = getCreep(kind);
    this.creeps.push({
      id: this.uid('c'), kind: 'creep', creepType: kind, team, radius: def.radius, x, z,
      hp: def.hp, maxHp: def.hp, alive: true,
      attackCooldown: 0, attackSwingAt: 0, slowUntil: 0, slowPct: 0,
    });
  }

  private updateCreeps(dt: number) {
    for (const c of this.creeps) {
      if (!c.alive) continue;
      const def = getCreep(c.creepType);
      c.attackCooldown = Math.max(0, c.attackCooldown - dt);
      const dir = c.team === 'blue' ? 1 : -1;
      const speed = def.moveSpeed * (this.time < c.slowUntil ? 1 - c.slowPct / 100 : 1);
      // Target priority: nearest enemy hero/creep in range, else nearest enemy structure in range, else march
      const enemies = this.allTargetables().filter(t => t.team !== c.team && t.alive);
      let target: Targetable | undefined;
      let best = Infinity;
      for (const e of enemies) {
        if (e.kind !== 'hero' && e.kind !== 'creep' && e.kind !== 'tower' && e.kind !== 'core') continue;
        const d = Math.hypot(e.x - c.x, e.z - c.z) - e.radius;
        if (d <= def.range && d < best) { best = d; target = e; }
      }
      if (target) {
        if (best > def.range * 0.75) {
          const dx = target.x - c.x;
          const dz = target.z - c.z;
          const len = Math.max(0.001, Math.hypot(dx, dz));
          c.x = clamp(c.x + (dx / len) * speed * dt, -LANE_HALF_X, LANE_HALF_X);
          c.z = clamp(c.z + (dz / len) * speed * dt, -LANE_HALF_Z, LANE_HALF_Z);
        }
        if (best <= def.range && c.attackCooldown <= 0) {
          c.attackCooldown = 1 / def.attacksPerSecond;
          c.attackSwingAt = this.time;
          this.damage(target, { amount: def.damage, fromId: c.id, team: c.team, isSkill: false, isMelee: c.creepType === 'melee' });
        }
      } else {
        c.x = clamp(c.x + dir * speed * dt, -LANE_HALF_X, LANE_HALF_X);
        // Creeps drift toward lane center
        c.z += clamp(0 - c.z, -0.6 * dt, 0.6 * dt);
      }
    }
  }

  private updateStructures(dt: number) {
    for (const s of this.structures) {
      if (!s.alive) continue;
      s.attackCooldown = Math.max(0, s.attackCooldown - dt);
      if (s.attackCooldown > 0) continue;
      const cfg = s.kind === 'core' ? game.core : game.towers;
      const enemies = this.allTargetables().filter(t => t.team !== s.team && t.alive && (t.kind === 'creep' || t.kind === 'hero'));
      let best: Targetable | undefined;
      let bestDist = cfg.range;
      for (const e of enemies) {
        const d = Math.hypot(e.x - s.x, e.z - s.z);
        if (d < bestDist) { bestDist = d; best = e; }
      }
      if (best) {
        s.attackCooldown = 1 / cfg.attackSpeed;
        this.projectiles.push({
          id: this.uid('p'), team: s.team, ownerId: s.id,
          x: s.x, z: s.z,
          vx: (best.x - s.x) / Math.max(0.1, bestDist) * 18,
          vz: (best.z - s.z) / Math.max(0.1, bestDist) * 18,
          damage: cfg.damage, radius: 0.4, shape: 'single',
          ttl: bestDist / 18 + 0.2,
          color: s.team === 'blue' ? 0x5599ff : 0xff5555,
        });
      }
    }
  }

  private updateProjectiles(dt: number) {
    for (const p of this.projectiles) {
      if (p.ttl <= 0) continue;
      if (p.returnToOwner && p.skillId) {
        const owner = this.heroes.get(p.ownerId);
        if (owner) {
          const speed = Math.hypot(p.vx, p.vz) || 1;
          const dx = owner.x - p.x;
          const dz = owner.z - p.z;
          const len = Math.hypot(dx, dz);
          if (len < 1) p.ttl = 0;
          else { p.vx = (dx / len) * speed; p.vz = (dz / len) * speed; }
        }
      }
      p.x += p.vx * dt;
      p.z += p.vz * dt;
      p.ttl -= dt;

      const hitIds = new Set<string>();
      for (const t of this.allTargetables()) {
        if (t.team === p.team || !t.alive || t.id === p.ownerId) continue;
        if (t.kind === 'hero' && this.isUntargetable(t as HeroRuntime)) continue;
        const d = Math.hypot(t.x - p.x, t.z - p.z);
        if (d <= p.radius + t.radius) {
          hitIds.add(t.id);
          const owner = this.heroes.get(p.ownerId);
          if (owner) {
            this.damage(t, { amount: p.damage, fromId: p.ownerId, team: p.team, isSkill: Boolean(p.skillId), isProjectile: true });
            this.applyStatus(t, {
              slow: p.slow, dot: p.dot, stun: p.stun, silence: p.silence,
              root: p.root, pull: p.pull,
            }, p.ownerId, p.team);
            if (p.splashRadius) {
              for (const aoe of this.enemiesInCircle(p.team, p.x, p.z, p.splashRadius)) {
                if (aoe.id !== t.id) this.damage(aoe, { amount: p.damage * 0.5, fromId: p.ownerId, team: p.team, isSkill: Boolean(p.skillId) });
              }
              this.emit('burst', p.x, p.z, { radius: p.splashRadius, color: p.color });
            } else {
              this.emit('hit', p.x, p.z, { color: p.color });
            }
          } else {
            // Structure projectile
            this.damage(t, { amount: p.damage, fromId: p.ownerId, team: p.team, isSkill: false, isProjectile: true });
            this.emit('hit', p.x, p.z, { color: p.color });
          }
          if ((p.pierce ?? 0) > 0) p.pierce = (p.pierce ?? 0) - 1;
          else { p.ttl = 0; break; }
        }
      }
      void hitIds;
    }
    this.projectiles = this.projectiles.filter(p => p.ttl > 0);
  }

  private updateZones(dt: number) {
    for (const z of this.zones) {
      if (z.kind === 'delayed') {
        if (z.detonateAt !== undefined && this.time >= z.detonateAt) {
          for (const t of this.enemiesInCircle(z.team, z.x, z.z, z.radius)) {
            this.damage(t, { amount: z.damage, fromId: z.ownerId, team: z.team, isSkill: true });
            if (z.slow) this.applyStatus(t, { slow: z.slow }, z.ownerId, z.team);
            if (z.dot) this.applyStatus(t, { dot: z.dot }, z.ownerId, z.team);
          }
          this.emit('burst', z.x, z.z, { radius: z.radius, color: z.color });
          z.expiresAt = 0;
        }
        continue;
      }
      if (this.time >= z.lastTickAt + z.tickInterval) {
        z.lastTickAt = this.time;
        if (z.kind === 'heal' && z.heal) {
          for (const a of this.alliesInCircle(z.team, z.x, z.z, z.radius)) {
            this.heal(a, z.heal * z.tickInterval, z.ownerId);
          }
        } else if (z.kind === 'damage' || z.kind === 'pull') {
          for (const t of this.enemiesInCircle(z.team, z.x, z.z, z.radius)) {
            if (z.damage > 0) this.damage(t, { amount: z.damage * z.tickInterval, fromId: z.ownerId, team: z.team, isSkill: true });
            if (z.slow) this.applyStatus(t, { slow: z.slow }, z.ownerId, z.team);
            if (z.dot) this.applyStatus(t, { dot: z.dot }, z.ownerId, z.team);
            if (z.kind === 'pull') this.applyStatus(t, { pull: 1.5 * dt }, z.ownerId, z.team);
          }
        }
        if (z.kind === 'damage' && z.skillId === 25) {
          // Thunderstorm random strike inside zone
          const angle = Math.random() * Math.PI * 2;
          const r = Math.random() * z.radius;
          const sx = z.x + Math.cos(angle) * r;
          const sz = z.z + Math.sin(angle) * r;
          for (const t of this.enemiesInCircle(z.team, sx, sz, 1.5)) {
            this.damage(t, { amount: 60, fromId: z.ownerId, team: z.team, isSkill: true });
          }
          this.emit('burst', sx, sz, { radius: 1.5, color: z.color });
        }
      }
    }
    this.zones = this.zones.filter(z => z.expiresAt > this.time);
  }

  private updateDots(_dt: number) {
    for (const hero of this.heroes.values()) {
      if (!hero.alive) { hero.dots = []; continue; }
      hero.dots = hero.dots.filter(d => d.until > this.time);
      let total = 0;
      for (const d of hero.dots) {
        const elapsed = Math.min(this.time, d.until) - d.lastTickAt;
        if (elapsed > 0) {
          total += d.dps * elapsed;
          d.lastTickAt = Math.min(this.time, d.until);
        }
      }
      if (total > 0) {
        const first = hero.dots[0];
        this.damage(hero, { amount: total, fromId: first.fromId, team: first.team, isSkill: true });
      }
    }
    for (const c of this.creeps) {
      if (!c.alive) { this.creepDots.delete(c.id); continue; }
      const list = this.creepDots.get(c.id) ?? [];
      let total = 0;
      for (const d of list) {
        const elapsed = Math.min(this.time, d.until) - d.lastTickAt;
        if (elapsed > 0) { total += d.dps * elapsed; d.lastTickAt = Math.min(this.time, d.until); }
      }
      if (total > 0) this.damage(c, { amount: total, fromId: list[0].fromId, team: list[0].team, isSkill: true });
      this.creepDots.set(c.id, list.filter(d => d.until > this.time));
    }
  }

  private cleanup(dt: number) {
    // Corpses persist briefly for death VFX, then are removed
    this.corpseCleanup += dt;
    if (this.corpseCleanup >= 1) {
      this.corpseCleanup = 0;
      this.creeps = this.creeps.filter(c => c.alive || this.time - c.attackSwingAt < 2);
    }
    this.effects = this.effects.filter(e => this.time - e.time < 2.5);
  }

  private respawnHero(hero: HeroRuntime) {
    hero.respawnAt = 0;
    const stats = this.computeHeroStats(hero.loadout);
    hero.hp = stats.maxHp;
    hero.maxHp = stats.maxHp;
    hero.alive = true;
    hero.x = hero.team === 'blue' ? -26 : 26;
    hero.z = (Math.random() - 0.5) * 4;
    hero.aimX = hero.team === 'blue' ? 1 : -1;
    hero.aimZ = 0;
    hero.vx = 0; hero.vz = 0;
    hero.attackCooldown = 0;
    hero.skillCooldowns = [0, 0, 0];
    hero.stunnedUntil = 0; hero.slowedUntil = 0; hero.slowPct = 0;
    hero.rootedUntil = 0; hero.silencedUntil = 0;
    hero.untargetableUntil = 0; hero.stealthUntil = 0;
    hero.shield = 0; hero.comboStep = 0;
    hero.buffs = []; hero.dots = [];
    hero.lastStandUsed = false;
    hero.tauntTargetId = null;
    hero.speedBuffPct = 0; hero.damageBuffPct = 0; hero.damageTakenBuffPct = 0;
    this.emit('burst', hero.x, hero.z, { radius: 2, color: hero.team === 'blue' ? 0x4488ff : 0xff4444, text: hero.name });
  }

  private damage(target: Targetable, spec: DamageSpec) {
    if (!target.alive || spec.amount <= 0) return;
    if (target.kind === 'hero') {
      const hero = target as HeroRuntime;
      if (hero.team === spec.team) return;
      if (this.isUntargetable(hero)) return;
      hero.lastCombatAt = this.time;
      let amount = spec.amount;
      const attacker = this.heroes.get(spec.fromId);

      if (attacker) {
        const crit = this.passive(attacker, 8);
        if (crit && Math.random() * 100 < crit.critChancePct) {
          amount *= crit.critMultiplier ?? 1.5;
          this.emit('hit', target.x, target.z, { color: 0xffee55, text: 'CRIT' });
        }
        const exec = this.passive(attacker, 7);
        if (exec && target.hp / target.maxHp < exec.enemyHpThresholdPct / 100) amount *= 1 + exec.bonusDamagePct / 100;
        const giant = this.passive(attacker, 14);
        if (giant && target.hp / target.maxHp >= giant.targetHpThresholdPct / 100) amount *= 1 + giant.bonusDamagePct / 100;
        if (this.time < attacker.damageBuffUntil) amount *= 1 + attacker.damageBuffPct / 100;
        if (this.time < this.revengeUntil && attacker.team === this.revengeTeam) amount *= 1.1;
        // Sword & Shield frontal block
        const defenderWeapon = getWeapon(hero.loadout.weaponId);
        if (defenderWeapon.id === 'sword_shield' && spec.isMelee && attacker) {
          const dx = attacker.x - hero.x;
          const dz = attacker.z - hero.z;
          const len = Math.max(0.001, Math.hypot(dx, dz));
          const dot = (dx * hero.aimX + dz * hero.aimZ) / len;
          if (dot > 0.3) amount *= 0.75;
        }
        // Lifesteal (cap 15%)
        const blood = this.passive(attacker, 1);
        if (blood?.lifestealPct) {
          const pct = Math.min(HERO.lifestealCapPct, blood.lifestealPct);
          this.heal(attacker, (amount * pct) / 100, attacker.id);
        }
      }

      // Damage mitigation
      const thick = this.passive(hero, 2);
      if (thick?.damageReductionPct) amount *= 1 - thick.damageReductionPct / 100;
      const guardian = getPassive(17);
      if (this.hasPassive(hero, 17)) amount *= 1 - (guardian?.auraDamageReductionPct ?? 5) / 100;
      if (this.time < hero.damageTakenBuffUntil) amount *= 1 + hero.damageTakenBuffPct / 100;

      // Shield
      if (hero.shield > 0 && this.time < hero.shieldUntil) {
        const absorbed = Math.min(hero.shield, amount);
        hero.shield -= absorbed;
        amount -= absorbed;
        this.emit('hit', hero.x, hero.z, { color: 0xffee66 });
      }
      hero.hp -= amount;
      if (attacker) attacker.damageDealt += amount;

      // Last Stand (once per life)
      const lastStand = this.passive(hero, 12);
      if (lastStand && !hero.lastStandUsed && hero.hp > 0 && hero.hp / hero.maxHp <= (lastStand.triggerHpPct ?? 25) / 100) {
        hero.lastStandUsed = true;
        hero.shield = hero.maxHp * ((lastStand.shieldPctMaxHp ?? 25) / 100);
        hero.shieldUntil = this.time + (lastStand.duration ?? 5);
        this.emit('burst', hero.x, hero.z, { radius: 2, color: 0xffee66, text: 'LAST STAND' });
      }
      // Thorns
      const thorns = this.passive(hero, 10);
      if (thorns && spec.isMelee && attacker && attacker.alive) {
        this.damage(attacker, { amount: (amount * thorns.thornsPct) / 100, fromId: hero.id, team: hero.team, isSkill: false });
      }
      // Momentum on kill
      if (hero.hp <= 0) {
        hero.hp = 0;
        hero.alive = false;
        hero.deaths += 1;
        const minutes = this.time / 60;
        hero.respawnAt = this.time + clamp(MATCH.respawnSecondsStart + minutes * MATCH.respawnScalePerMinute, MATCH.respawnSecondsStart, MATCH.respawnSecondsMax);
        this.emit('death', hero.x, hero.z, { radius: 2, color: hero.team === 'blue' ? 0x4488ff : 0xff4444, text: hero.name });
        if (attacker) {
          attacker.kills += 1;
          const momentum = this.passive(attacker, 11);
          if (momentum) {
            attacker.speedBuffPct = momentum.speedBuffPct ?? 20;
            attacker.speedBuffUntil = this.time + (momentum.speedBuffDuration ?? 4);
          }
        }
        // Revenge for surviving teammates
        for (const ally of this.heroes.values()) {
          if (ally.team === hero.team && ally.alive && this.hasPassive(ally, 20)) {
            this.revengeUntil = this.time + 10;
            this.revengeTeam = hero.team;
          }
        }
        return;
      }
      this.emit('hit', hero.x, hero.z, { color: 0xff5555 });
      return;
    }

    // Creeps / structures
    let amount = spec.amount;
    const attacker = this.heroes.get(spec.fromId);
    if (attacker) {
      const creepHunter = this.passive(attacker, 19);
      if (creepHunter && target.kind === 'creep') amount *= 1 + creepHunter.bonusVsCreepsPct / 100;
      const crit = this.passive(attacker, 8);
      if (crit && Math.random() * 100 < crit.critChancePct) amount *= crit.critMultiplier ?? 1.5;
      if (this.time < attacker.damageBuffUntil) amount *= 1 + attacker.damageBuffPct / 100;
      const blood = this.passive(attacker, 1);
      if (blood?.lifestealPct) {
        this.heal(attacker, (amount * Math.min(HERO.lifestealCapPct, blood.lifestealPct)) / 100, attacker.id);
      }
    }
    target.hp -= amount;
    this.emit('hit', target.x, target.z, { color: 0xffaaaa });
    if (target.hp <= 0) {
      target.hp = 0;
      target.alive = false;
      this.emit('death', target.x, target.z, { radius: target.radius * 2, color: target.team === 'blue' ? 0x4488ff : 0xff4444 });
    }
  }

  private heal(target: Targetable, amount: number, fromId: string) {
    if (!target.alive || amount <= 0) return;
    const attacker = this.heroes.get(fromId);
    if (attacker) {
      const gift = this.passive(attacker, 18);
      if (gift?.healingGivenPct) amount *= 1 + gift.healingGivenPct / 100;
    }
    if (target.kind === 'hero') target.hp = Math.min(target.maxHp, target.hp + amount);
    else target.hp = Math.min(target.maxHp, target.hp + amount);
    this.emit('heal', target.x, target.z, { color: 0x66ff88 });
  }

  private shield(target: Targetable, amount: number, duration: number) {
    const h = this.heroes.get(target.id);
    if (!h || !h.alive) return;
    h.shield = Math.max(h.shield, amount);
    h.shieldUntil = this.time + duration;
  }

  private applyStatus(target: Targetable, status: StatusSpec, fromId: string, team: Team) {
    if (!target.alive) return;
    if (status.cleanse && target.kind === 'hero') {
      const h = target as HeroRuntime;
      h.stunnedUntil = 0; h.slowedUntil = 0; h.slowPct = 0;
      h.rootedUntil = 0; h.silencedUntil = 0; h.dots = [];
      return;
    }
    if (target.kind === 'hero') {
      const h = target as HeroRuntime;
      const tenacity = this.passive(h, 13);
      const ccMult = tenacity ? 1 - (tenacity.ccReductionPct ?? 25) / 100 : 1;
      if (status.slow) { h.slowedUntil = Math.max(h.slowedUntil, this.time + status.slow.duration * ccMult); h.slowPct = Math.max(h.slowPct, status.slow.pct); }
      if (status.root) h.rootedUntil = Math.max(h.rootedUntil, this.time + status.root * ccMult);
      if (status.silence) h.silencedUntil = Math.max(h.silencedUntil, this.time + status.silence * ccMult);
      if (status.stun) {
        // Diminishing returns on repeated stuns within a few seconds
        const cfg = game.stunDiminishing;
        if (this.time - h.lastStunAt <= cfg.windowSeconds) {
          h.stunCount += 1;
          const mult = Math.max(cfg.minMultiplier, Math.pow(cfg.multiplierPerRepeat, h.stunCount));
          h.stunnedUntil = Math.max(h.stunnedUntil, this.time + status.stun * ccMult * mult);
        } else {
          h.stunCount = 0;
          h.stunnedUntil = Math.max(h.stunnedUntil, this.time + status.stun * ccMult);
        }
        h.lastStunAt = this.time;
        h.lastStandardStunDuration = status.stun;
      }
      if (status.dot) {
        h.dots.push({ dps: status.dot.dps, until: this.time + status.dot.duration, fromId, team, lastTickAt: this.time });
      }
      if (status.knockback || status.pull) {
        const dirX = status.pull ? Math.sign((this.heroes.get(fromId)?.x ?? h.x) - h.x) : Math.sign(h.x - (this.heroes.get(fromId)?.x ?? h.x));
        const dist = status.knockback ?? status.pull ?? 0;
        h.x = clamp(h.x + dirX * dist, -LANE_HALF_X, LANE_HALF_X);
      }
      if (status.taunt) h.tauntTargetId = fromId;
    } else {
      const c = target as CreepState;
      if (status.slow) { c.slowUntil = Math.max(c.slowUntil, this.time + status.slow.duration); c.slowPct = Math.max(c.slowPct, status.slow.pct); }
      if (status.dot) {
        const list = this.creepDots.get(c.id) ?? [];
        list.push({ dps: status.dot.dps, until: this.time + status.dot.duration, fromId, team, lastTickAt: this.time });
        this.creepDots.set(c.id, list);
      }
      if (status.knockback || status.pull) {
        const dirX = status.pull ? Math.sign((this.heroes.get(fromId)?.x ?? c.x) - c.x) : Math.sign(c.x - (this.heroes.get(fromId)?.x ?? c.x));
        c.x = clamp(c.x + dirX * (status.knockback ?? status.pull ?? 0), -LANE_HALF_X, LANE_HALF_X);
      }
    }
  }

  private makeApi(caster: HeroRuntime): EffectApi {
    return {
      now: () => this.time,
      damage: (t, s) => this.damage(t, s),
      heal: (t, a, fromId) => this.heal(t, a, fromId),
      shield: (t, a, d) => this.shield(t, a, d),
      applyStatus: (t, s, fromId, team) => this.applyStatus(t, s, fromId, team),
      dash: (hero, dx, dz, distance) => {
        hero.x = clamp(hero.x + dx * distance, -LANE_HALF_X, LANE_HALF_X);
        hero.z = clamp(hero.z + dz * distance, -LANE_HALF_Z, LANE_HALF_Z);
        this.emit('burst', hero.x, hero.z, { radius: 1.2, color: 0x77ff99 });
      },
      teleportBehind: (hero, target) => {
        hero.x = clamp(target.x - (target.team === 'blue' ? 1 : -1) * 1.4, -LANE_HALF_X, LANE_HALF_X);
        hero.z = clamp(target.z, -LANE_HALF_Z, LANE_HALF_Z);
        this.emit('burst', hero.x, hero.z, { radius: 1.5, color: 0xaa77ff });
      },
      swap: (hero, target) => {
        const ox = hero.x, oz = hero.z;
        hero.x = target.x; hero.z = target.z;
        target.x = ox; target.z = oz;
        this.emit('burst', ox, oz, { radius: 1.5, color: 0xaa77ff });
      },
      buff: (hero, kind, pct, duration) => {
        const h = this.heroes.get(hero.id);
        if (!h) return;
        const until = this.time + duration;
        h.buffs.push({ kind, pct, until });
        if (kind === 'invuln') h.untargetableUntil = Math.max(h.untargetableUntil, until);
        if (kind === 'stealth') h.stealthUntil = Math.max(h.stealthUntil, until);
        if (kind === 'speed') { h.speedBuffPct = Math.max(h.speedBuffPct, pct); h.speedBuffUntil = Math.max(h.speedBuffUntil, until); }
        if (kind === 'damage') { h.damageBuffPct = Math.max(h.damageBuffPct, pct); h.damageBuffUntil = Math.max(h.damageBuffUntil, until); h.damageTakenBuffPct = 25; h.damageTakenBuffUntil = until; }
        if (kind === 'teamDamage') {
          for (const ally of this.heroes.values()) {
            if (ally.team === h.team) { ally.damageBuffPct = Math.max(ally.damageBuffPct, pct); ally.damageBuffUntil = Math.max(ally.damageBuffUntil, until); }
          }
        }
        this.emit('skill', h.x, h.z, { color: 0xffee66 });
      },
      spawnZone: z => {
        const now = this.time;
        this.zones.push({
          id: this.uid('z'), team: z.team, ownerId: z.ownerId, skillId: z.skillId,
          kind: z.kind, x: z.x, z: z.z, radius: z.radius, damage: z.damage, heal: z.heal,
          expiresAt: now + (z.delay ?? 0) + (z.duration ?? (z.delay ? 0.1 : 1)),
          detonateAt: z.delay !== undefined ? now + z.delay : undefined,
          tickInterval: 0.5, lastTickAt: now,
          slow: z.slow, dot: z.dot, color: z.color,
        });
      },
      spawnProjectile: p => this.projectiles.push({ id: this.uid('p'), ...p } as ProjectileState),
      emit: (kind, x, z, opts) => this.emit(kind, x, z, opts),
      enemiesInCircle: (team, x, z, r) => this.enemiesInCircle(team, x, z, r),
      alliesInCircle: (team, x, z, r) => this.alliesInCircle(team, x, z, r),
      nearestEnemy: (team, x, z, maxRange) => this.nearestEnemy(team, x, z, maxRange),
      enemiesInCone: (team, x, z, dir, range, angleDeg) => {
        const cos = Math.cos((angleDeg * Math.PI) / 180 / 2);
        return this.enemiesInCircle(team, x, z, range).filter(t => {
          const dx = t.x - x, dz = t.z - z;
          const len = Math.max(0.001, Math.hypot(dx, dz));
          return (dx * dir.x + dz * dir.z) / len >= cos;
        });
      },
      directionTo: h => {
        const t = this.nearestEnemy(h.team, h.x, h.z, 20);
        if (!t) return { x: h.team === 'blue' ? 1 : -1, z: 0 };
        const dx = t.x - h.x, dz = t.z - h.z;
        const len = Math.max(0.001, Math.hypot(dx, dz));
        return { x: dx / len, z: dz / len };
      },
    };
  }

  private emit(kind: EffectEvent['kind'], x: number, z: number, opts?: { radius?: number; color?: number; text?: string }) {
    this.effects.push({ id: this.uid('fx'), kind, x, z, radius: opts?.radius, color: opts?.color, text: opts?.text, time: this.time });
    if (this.effects.length > 200) this.effects.splice(0, this.effects.length - 200);
  }

  private allTargetables(): Targetable[] {
    const out: Targetable[] = [];
    for (const h of this.heroes.values()) if (h.alive) out.push(h);
    for (const c of this.creeps) if (c.alive) out.push(c);
    for (const s of this.structures) if (s.alive) out.push(s);
    return out;
  }

  private enemiesInCircle(team: Team, x: number, z: number, r: number): Targetable[] {
    return this.allTargetables().filter(t => t.team !== team && t.alive && Math.hypot(t.x - x, t.z - z) <= r + t.radius);
  }

  private alliesInCircle(team: Team, x: number, z: number, r: number): Targetable[] {
    return this.allTargetables().filter(t => t.team === team && t.alive && Math.hypot(t.x - x, t.z - z) <= r + t.radius);
  }

  private nearestEnemy(team: Team, x: number, z: number, maxRange: number): Targetable | undefined {
    let best: Targetable | undefined;
    let bestDist = maxRange;
    for (const t of this.allTargetables()) {
      if (t.team === team || !t.alive || t.kind === 'hero' && this.isUntargetable(t as HeroRuntime)) continue;
      const d = Math.hypot(t.x - x, t.z - z);
      if (d < bestDist) { bestDist = d; best = t; }
    }
    return best;
  }

  private publicHero(h: HeroRuntime): HeroState {
    return {
      id: h.id, kind: 'hero', radius: h.radius, name: h.name, team: h.team, isBot: h.isBot,
      x: h.x, z: h.z, aimX: h.aimX, aimZ: h.aimZ, vx: h.vx, vz: h.vz,
      hp: h.hp, maxHp: h.maxHp, alive: h.alive, respawnAt: h.respawnAt,
      attackCooldown: h.attackCooldown, attackSwingAt: h.attackSwingAt,
      skillCooldowns: [...h.skillCooldowns] as [number, number, number],
      stunnedUntil: h.stunnedUntil, slowedUntil: h.slowedUntil, slowPct: h.slowPct,
      rootedUntil: h.rootedUntil, silencedUntil: h.silencedUntil,
      untargetableUntil: h.untargetableUntil, stealthUntil: h.stealthUntil,
      shield: h.shield, shieldUntil: h.shieldUntil, comboStep: h.comboStep,
      loadout: h.loadout, damageDealt: h.damageDealt, kills: h.kills, deaths: h.deaths,
    };
  }

  snapshot(includeEffects = false): Snapshot {
    return {
      time: this.time,
      phase: this.phase,
      winner: this.winner,
      wave: this.wave,
      nextWaveIn: Math.max(0, this.nextWaveAt - this.time),
      tickDt: TICK_DT,
      heroes: this.allHeroes(),
      creeps: this.creeps.map(c => ({ ...c })),
      structures: this.structures.map(s => ({ ...s })),
      projectiles: this.projectiles.map(p => ({ ...p })),
      zones: this.zones.map(z => ({ ...z })),
      effects: includeEffects ? this.effects.slice(-40) : [],
    };
  }

  /** Used by bot AI: state is read-only snapshot of the world. */
  botWorld() {
    return {
      time: this.time,
      heroes: this.allHeroes(),
      creeps: this.creeps.map(c => ({ ...c })),
      structures: this.structures.map(s => ({ ...s })),
    };
  }
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

export { TICK_DT, LANE_HALF_X, LANE_HALF_Z, categoryColor, executeSkill, applyHitPackage };
export type { EffectApi, Targetable };

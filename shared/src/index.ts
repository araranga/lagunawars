import game from './config/game.json' with { type: 'json' };
import weapons from './config/weapons.json' with { type: 'json' };
import skills from './config/skills.json' with { type: 'json' };
import passives from './config/passives.json' with { type: 'json' };
import creeps from './config/creeps.json' with { type: 'json' };

export type Team = 'blue' | 'red';
export type StatName = 'STR' | 'AGI' | 'INT';
export type SkillCategory = 'Melee' | 'Ranged' | 'Area' | 'Mobility' | 'Support';

export interface Stats {
  STR: number;
  AGI: number;
  INT: number;
}

export interface Loadout {
  weaponId: string;
  activeSkillIds: number[];
  passiveIds: number[];
  stats: Stats;
}

export interface Vec2 {
  x: number;
  z: number;
}

export interface PlayerInput {
  seq: number;
  moveX: number;
  moveZ: number;
  aimX: number;
  aimZ: number;
  attack: boolean;
  skills: [boolean, boolean, boolean];
}

export interface HeroState {
  id: string;
  kind: 'hero';
  name: string;
  team: Team;
  isBot: boolean;
  radius: number;
  x: number;
  z: number;
  aimX: number;
  aimZ: number;
  vx: number;
  vz: number;
  hp: number;
  maxHp: number;
  alive: boolean;
  respawnAt: number;
  attackCooldown: number;
  attackSwingAt: number;
  skillCooldowns: [number, number, number];
  stunnedUntil: number;
  slowedUntil: number;
  slowPct: number;
  rootedUntil: number;
  silencedUntil: number;
  untargetableUntil: number;
  stealthUntil: number;
  shield: number;
  shieldUntil: number;
  comboStep: number;
  loadout: Loadout;
  damageDealt: number;
  kills: number;
  deaths: number;
}

export interface CreepState {
  id: string;
  kind: 'creep';
  creepType: 'melee' | 'ranged' | 'siege';
  team: Team;
  radius: number;
  x: number;
  z: number;
  hp: number;
  maxHp: number;
  alive: boolean;
  attackCooldown: number;
  attackSwingAt: number;
  slowUntil: number;
  slowPct: number;
}

export interface StructureState {
  id: string;
  kind: 'tower' | 'core';
  team: Team;
  radius: number;
  x: number;
  z: number;
  hp: number;
  maxHp: number;
  alive: boolean;
  attackCooldown: number;
}

export interface ProjectileState {
  id: string;
  team: Team;
  ownerId: string;
  skillId?: number;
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
  returning?: boolean;
  pull?: number;
  stun?: number;
  silence?: number;
  root?: number;
  color: number;
}

export interface ZoneState {
  id: string;
  team: Team;
  ownerId: string;
  skillId: number;
  kind: 'damage' | 'heal' | 'delayed' | 'pull' | 'wall';
  x: number;
  z: number;
  radius: number;
  damage: number;
  heal?: number;
  expiresAt: number;
  detonateAt?: number;
  tickInterval: number;
  lastTickAt: number;
  delay?: number;
  slow?: { pct: number; duration: number };
  dot?: { dps: number; duration: number };
  color: number;
}

export interface EffectEvent {
  id: string;
  kind: 'slash' | 'hit' | 'burst' | 'heal' | 'projectile' | 'skill' | 'death';
  x: number;
  z: number;
  radius?: number;
  color?: number;
  text?: string;
  time: number;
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

export interface GameConfig {
  game: typeof game;
  weapons: typeof weapons;
  skills: typeof skills;
  passives: typeof passives;
  creeps: typeof creeps;
}

export const CONFIG: GameConfig = { game, weapons, skills, passives, creeps };
export { game, weapons, skills, passives, creeps };

export function getWeapon(id: string) {
  return weapons.find(w => w.id === id) ?? weapons[0];
}

export function getSkill(id: number) {
  return skills.find(s => s.id === id);
}

export function getPassive(id: number) {
  return passives.find(p => p.id === id);
}

export function getCreep(kind: 'melee' | 'ranged' | 'siege') {
  return creeps.find(c => c.id === kind) ?? creeps[0];
}

export const ACTIVE_SKILL_COST_CAP = 9;

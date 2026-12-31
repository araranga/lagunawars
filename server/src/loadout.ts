import { ACTIVE_SKILL_COST_CAP, getPassive, getSkill, getWeapon, type Loadout, type Stats } from '@lagunawars/shared';

export const DEFAULT_LOADOUTS: Record<string, Loadout> = {
  warrior: {
    weaponId: 'sword',
    activeSkillIds: [1, 31, 11], // Cleave 2 + Dash 2 + Fireball 3 = 7
    passiveIds: [1, 2],          // Bloodthirst, Thick Skin
    stats: { STR: 16, AGI: 8, INT: 6 },
  },
  assassin: {
    weaponId: 'daggers',
    activeSkillIds: [9, 31, 35], // Flurry 3 + Dash 2 + Backflip 2 = 7
    passiveIds: [8, 4],          // Critical Eye, Swiftness
    stats: { STR: 5, AGI: 20, INT: 5 },
  },
  mage: {
    weaponId: 'staff',
    activeSkillIds: [11, 12, 32], // Fireball 3 + Ice Shard 2 + Blink 4 = 9
    passiveIds: [6, 8],           // Arcane Mind, Critical Eye
    stats: { STR: 5, AGI: 5, INT: 20 },
  },
  ranger: {
    weaponId: 'bow',
    activeSkillIds: [17, 16, 31], // Piercing Shot 3 + Multishot 2 + Dash 2 = 7
    passiveIds: [4, 8],           // Swiftness, Critical Eye
    stats: { STR: 5, AGI: 18, INT: 7 },
  },
  tank: {
    weaponId: 'sword_shield',
    activeSkillIds: [4, 10, 44], // Shield Bash 3 + Ground Slam 3 + War Cry 3 = 9
    passiveIds: [2, 3],          // Thick Skin, Vitality
    stats: { STR: 20, AGI: 5, INT: 5 },
  },
};

const WEAPON_IDS = new Set([
  'sword', 'greatsword', 'war_hammer', 'dual_axes', 'sword_shield',
  'daggers', 'spear', 'bow', 'crossbow', 'staff',
]);

export function validateLoadout(raw: unknown): { ok: true; loadout: Loadout } | { ok: false; error: string } {
  if (!raw || typeof raw !== 'object') return { ok: false, error: 'Missing loadout' };
  const r = raw as Partial<Loadout>;
  if (typeof r.weaponId !== 'string' || !WEAPON_IDS.has(r.weaponId) || !getWeapon(r.weaponId)) {
    return { ok: false, error: 'Invalid weapon' };
  }

  if (!Array.isArray(r.activeSkillIds) || r.activeSkillIds.length !== 3) {
    return { ok: false, error: 'Must choose exactly 3 active skills' };
  }
  const skillIds = r.activeSkillIds.map(Number);
  if (new Set(skillIds).size !== 3) return { ok: false, error: 'Duplicate active skills' };
  let cost = 0;
  for (const id of skillIds) {
    const s = getSkill(id);
    if (!s) return { ok: false, error: `Unknown active skill ${id}` };
    cost += s.cost;
  }
  if (cost > ACTIVE_SKILL_COST_CAP) return { ok: false, error: `Active skills cost ${cost}, max ${ACTIVE_SKILL_COST_CAP}` };

  if (!Array.isArray(r.passiveIds) || r.passiveIds.length !== 2) {
    return { ok: false, error: 'Must choose exactly 2 passives' };
  }
  const passiveIds = r.passiveIds.map(Number);
  if (new Set(passiveIds).size !== 2) return { ok: false, error: 'Duplicate passives' };
  for (const id of passiveIds) {
    if (!getPassive(id)) return { ok: false, error: `Unknown passive ${id}` };
  }

  const s = r.stats as Partial<Stats> | undefined;
  if (!s) return { ok: false, error: 'Missing stats' };
  const stats: Stats = { STR: Number(s.STR), AGI: Number(s.AGI), INT: Number(s.INT) };
  if (!Number.isInteger(stats.STR) || !Number.isInteger(stats.AGI) || !Number.isInteger(stats.INT)) {
    return { ok: false, error: 'Stats must be integers' };
  }
  for (const v of [stats.STR, stats.AGI, stats.INT]) {
    if (v < 5 || v > 20) return { ok: false, error: 'Stats must be between 5 and 20' };
  }
  if (stats.STR + stats.AGI + stats.INT !== 30) {
    return { ok: false, error: 'Stats must sum to 30' };
  }

  return {
    ok: true,
    loadout: {
      weaponId: r.weaponId,
      activeSkillIds: skillIds as [number, number, number],
      passiveIds: passiveIds as [number, number],
      stats,
    },
  };
}

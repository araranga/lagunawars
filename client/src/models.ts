import * as THREE from 'three';
import type { CreepState, HeroState, StructureState, Team } from '@lagunawars/shared';
import { HpBar } from './hpbar';

const TEAM_BLUE = 0x3b82f6;
const TEAM_RED = 0xef4444;
const STEEL = 0x9aa7b8;
const DARK_STEEL = 0x546274;
const LEATHER = 0x5c3f2c;
const WOOD = 0x7a5230;
const STONE = 0x6c727c;

export function teamColor(team: Team): number {
  return team === 'blue' ? TEAM_BLUE : TEAM_RED;
}

function mat(color: number, opts: Partial<THREE.MeshStandardMaterialParameters> = {}) {
  return new THREE.MeshStandardMaterial({ color, roughness: 0.7, metalness: 0.25, ...opts });
}

function box(w: number, h: number, d: number, material: THREE.Material, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
  m.position.set(x, y, z);
  m.castShadow = true;
  return m;
}

function cyl(rt: number, rb: number, h: number, material: THREE.Material, x = 0, y = 0, z = 0, seg = 8) {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, seg), material);
  m.position.set(x, y, z);
  m.castShadow = true;
  return m;
}

function sphere(r: number, material: THREE.Material, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(new THREE.SphereGeometry(r, 10, 8), material);
  m.position.set(x, y, z);
  m.castShadow = true;
  return m;
}

export function makeLabel(text: string, color: string): THREE.Sprite {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 64;
  const ctx = canvas.getContext('2d')!;
  ctx.font = 'bold 26px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = 'rgba(0,0,0,0.55)';
  ctx.fillRect(20, 12, 216, 40);
  ctx.fillStyle = color;
  ctx.fillText(text.slice(0, 14), 128, 33);
  const tex = new THREE.CanvasTexture(canvas);
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false }));
  sprite.scale.set(2.6, 0.65, 1);
  sprite.position.y = 2.5;
  return sprite;
}

export interface HeroVisual {
  root: THREE.Group;
  body: THREE.Group;
  weaponMount: THREE.Group;
  weapon: THREE.Group;
  ring: THREE.Mesh;
  hpBar: HpBar;
  weaponId: string;
  weaponBase: THREE.Vector3;
  swingAt: number;
  lastAttackSwingAt: number;
  lastSwingAt: number;
  attackUntil: number;
  prevX: number;
  prevZ: number;
  bobPhase: number;
  mixer?: THREE.AnimationMixer;
  actions?: { idle?: THREE.AnimationAction; run?: THREE.AnimationAction; attack?: THREE.AnimationAction };
  currentAction?: THREE.AnimationAction;
}

/** Armored warrior: broad shoulders, large hands, open-faced helmet with short crest, team cape/tabard. */
export function createHeroVisual(hero: HeroState): HeroVisual {
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);

  const tc = teamColor(hero.team);
  const plate = mat(STEEL, { metalness: 0.65, roughness: 0.4 });
  const dark = mat(DARK_STEEL, { metalness: 0.5 });
  const leather = mat(LEATHER);
  const team = mat(tc, { roughness: 0.65 });

  // Legs & boots
  body.add(box(0.24, 0.65, 0.26, dark, -0.2, 0.33, 0));
  body.add(box(0.24, 0.65, 0.26, dark, 0.2, 0.33, 0));
  body.add(box(0.28, 0.18, 0.36, leather, -0.2, 0.09, 0.04));
  body.add(box(0.28, 0.18, 0.36, leather, 0.2, 0.09, 0.04));

  // Torso: chest plate + team tabard
  body.add(box(0.72, 0.72, 0.44, plate, 0, 1.02, 0));
  body.add(box(0.32, 0.62, 0.05, team, 0, 1.0, 0.24));
  body.add(box(0.8, 0.12, 0.48, leather, 0, 0.68, 0));

  // Broad shoulder guards + arms + large hands
  body.add(sphere(0.24, plate, -0.52, 1.3, 0));
  body.add(sphere(0.24, plate, 0.52, 1.3, 0));
  body.add(box(0.2, 0.55, 0.2, dark, -0.52, 0.98, 0.04));
  body.add(box(0.2, 0.55, 0.2, dark, 0.52, 0.98, 0.12));
  body.add(sphere(0.14, leather, -0.52, 0.68, 0.06));
  body.add(sphere(0.15, leather, 0.52, 0.68, 0.16));

  // Cape flowing behind
  const cape = box(0.66, 0.85, 0.06, team, 0, 0.95, -0.28);
  cape.rotation.x = -0.16;
  body.add(cape);

  // Open-faced helmet with short crest
  body.add(cyl(0.23, 0.25, 0.38, plate, 0, 1.62, 0, 10));
  body.add(box(0.34, 0.1, 0.14, dark, 0, 1.58, 0.19)); // visor brow
  body.add(box(0.08, 0.22, 0.36, team, 0, 1.88, 0));   // crest

  // Team ground ring & name tag
  const ring = new THREE.Mesh(
    new THREE.RingGeometry(0.56, 0.72, 24),
    new THREE.MeshBasicMaterial({ color: tc, transparent: true, opacity: 0.85, side: THREE.DoubleSide }),
  );
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.03;
  root.add(ring);

  if (!hero.isBot) {
    const label = makeLabel(hero.name, hero.team === 'blue' ? '#9ec5ff' : '#ffaaaa');
    label.position.y = 2.7;
    root.add(label);
  }

  const hpBar = new HpBar(hero.team, 1.4, 2.2);
  root.add(hpBar.sprite);

  // Weapon mount in right hand
  const weaponMount = new THREE.Group();
  weaponMount.position.set(0.55, 0.78, 0.2);
  body.add(weaponMount);
  const weapon = buildWeapon(hero.loadout.weaponId, tc);
  weaponMount.add(weapon);

  return {
    root, body, weaponMount, weapon, ring, hpBar,
    weaponId: hero.loadout.weaponId, weaponBase: new THREE.Vector3(0.55, 0.78, 0.2), swingAt: 0,
    lastAttackSwingAt: -10, lastSwingAt: hero.attackSwingAt, attackUntil: 0,
    prevX: hero.x, prevZ: hero.z, bobPhase: Math.random() * 6,
  };
}

/** Every weapon has a distinct silhouette matching the design doc. */
export function buildWeapon(id: string, teamColorValue: number): THREE.Group {
  const g = new THREE.Group();
  const steel = mat(STEEL, { metalness: 0.8, roughness: 0.25 });
  const dark = mat(DARK_STEEL, { metalness: 0.6 });
  const leather = mat(LEATHER);
  const wood = mat(WOOD);
  const team = mat(teamColorValue);

  switch (id) {
    case 'sword': {
      g.add(cyl(0.045, 0.045, 0.3, leather, 0, 0.1, 0));
      g.add(box(0.24, 0.05, 0.08, dark, 0, 0.27, 0));
      g.add(box(0.09, 1.05, 0.035, steel, 0, 0.82, 0));
      const tip = new THREE.Mesh(new THREE.ConeGeometry(0.055, 0.18, 4), steel);
      tip.position.y = 1.42;
      g.add(tip);
      break;
    }
    case 'greatsword': {
      g.add(cyl(0.055, 0.055, 0.42, leather, 0, 0.14, 0));
      g.add(box(0.4, 0.07, 0.1, dark, 0, 0.38, 0));
      g.add(box(0.22, 1.55, 0.05, steel, 0, 1.18, 0));
      const tip = new THREE.Mesh(new THREE.ConeGeometry(0.13, 0.28, 4), steel);
      tip.position.y = 2.08;
      g.add(tip);
      break;
    }
    case 'war_hammer': {
      g.add(cyl(0.05, 0.055, 1.35, wood, 0, 0.68, 0));
      g.add(box(0.5, 0.42, 0.42, dark, 0, 1.38, 0));
      g.add(box(0.54, 0.08, 0.46, steel, 0, 1.59, 0));
      break;
    }
    case 'dual_axes': {
      g.add(cyl(0.04, 0.04, 0.72, wood, 0, 0.36, 0));
      const blade = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.3, 0.04, 8, 1, false, -0.8, 1.6), steel);
      blade.rotation.z = Math.PI / 2;
      blade.position.set(0.16, 0.68, 0);
      g.add(blade);
      const offhand = g.clone();
      offhand.position.set(-1.05, -0.1, 0.05);
      offhand.rotation.y = Math.PI;
      const wrapper = new THREE.Group();
      wrapper.add(g, offhand);
      return wrapper;
    }
    case 'sword_shield': {
      g.add(cyl(0.045, 0.045, 0.25, leather, 0, 0.1, 0));
      g.add(box(0.2, 0.05, 0.07, dark, 0, 0.24, 0));
      g.add(box(0.08, 0.8, 0.03, steel, 0, 0.66, 0));
      const shield = new THREE.Group();
      shield.position.set(-1.05, 0.1, 0.35);
      const disc = cyl(0.46, 0.46, 0.09, team, 0, 0, 0, 16);
      disc.rotation.x = Math.PI / 2;
      shield.add(disc);
      shield.add(cyl(0.12, 0.12, 0.12, steel, 0, 0, 0.06, 10).rotateX(Math.PI / 2));
      const wrapper = new THREE.Group();
      wrapper.add(g, shield);
      return wrapper;
    }
    case 'daggers': {
      g.add(cyl(0.03, 0.03, 0.22, leather, 0, 0.1, 0));
      const blade = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.52, 4), steel);
      blade.position.y = 0.46;
      g.add(blade);
      const offhand = g.clone();
      offhand.position.set(-1.05, 0, 0.1);
      const wrapper = new THREE.Group();
      wrapper.add(g, offhand);
      return wrapper;
    }
    case 'spear': {
      g.add(cyl(0.04, 0.045, 2.1, wood, 0, 1.05, 0));
      const leaf = new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.48, 4), steel);
      leaf.position.y = 2.3;
      g.add(leaf);
      break;
    }
    case 'bow': {
      const curve = new THREE.Mesh(new THREE.TorusGeometry(0.55, 0.045, 6, 14, Math.PI * 1.1), wood);
      curve.rotation.y = Math.PI / 2;
      curve.position.y = 0.7;
      g.add(curve);
      g.add(box(0.012, 1.05, 0.012, mat(0xe8e0c8), 0, 0.7, 0));
      break;
    }
    case 'crossbow': {
      g.add(box(0.14, 0.12, 0.85, wood, 0, 0, 0.25));
      g.add(box(0.9, 0.06, 0.08, dark, 0, 0.05, 0.55));
      g.add(box(0.05, 0.05, 0.6, steel, 0, 0.08, 0.4));
      break;
    }
    case 'staff': {
      g.add(cyl(0.045, 0.055, 1.75, wood, 0, 0.88, 0));
      const crystal = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.22),
        new THREE.MeshStandardMaterial({ color: 0xbb88ff, emissive: 0x7744ff, emissiveIntensity: 0.9, roughness: 0.2 }),
      );
      crystal.position.y = 1.85;
      g.add(crystal);
      break;
    }
    default:
      g.add(box(0.1, 1, 0.1, steel, 0, 0.5, 0));
  }
  return g;
}

/** Weapon-specific attack motion driven by server attackSwingAt. aimYaw turns the hero toward its aim. */
export function animateWeaponVisual(v: HeroVisual, hero: HeroState, now: number, aimYaw: number) {
  if (v.weaponId !== hero.loadout.weaponId) {
    v.weaponMount.remove(v.weapon);
    v.weapon = buildWeapon(hero.loadout.weaponId, teamColor(hero.team));
    v.weaponMount.add(v.weapon);
    v.weaponId = hero.loadout.weaponId;
  }
  const swingDur = 0.28;
  const elapsed = now - hero.attackSwingAt;
  const p = elapsed >= 0 && elapsed < swingDur ? elapsed / swingDur : -1;
  const s = p >= 0 ? Math.sin(p * Math.PI) : 0;
  const alt = hero.comboStep % 2 === 0 ? 1 : -1;
  const base = v.weaponBase;

  v.weaponMount.rotation.set(0, 0, 0);
  v.weaponMount.position.copy(base);
  v.body.rotation.y = aimYaw;

  switch (v.weaponId) {
    case 'sword':
      v.weaponMount.rotation.x = -0.3 - s * 1.5;
      v.weaponMount.rotation.z = alt * s * 1.1;
      v.body.rotation.y = aimYaw + alt * s * 0.35;
      break;
    case 'greatsword':
      v.weaponMount.rotation.x = -0.2 - s * 1.9;
      v.weaponMount.rotation.y = s * 2.4 - 1.2;
      v.body.rotation.y = aimYaw + s * 1.1 - 0.4;
      break;
    case 'war_hammer':
      v.weaponMount.rotation.x = -1.2 + s * 2.3;
      v.weaponMount.position.y = base.y + s * 0.4;
      break;
    case 'dual_axes':
      v.weaponMount.rotation.x = -0.4 - s * 1.4;
      v.weaponMount.rotation.z = s * 1.2 * alt;
      break;
    case 'sword_shield':
      v.weaponMount.position.z = base.z + s * 0.85;
      v.weaponMount.rotation.x = -0.1 - s * 0.25;
      break;
    case 'daggers':
      v.weaponMount.position.z = base.z + s * 0.7;
      v.weaponMount.rotation.z = s * 0.7 * alt;
      break;
    case 'spear':
      v.weaponMount.position.z = base.z + s * 1.1;
      v.weaponMount.rotation.x = -Math.PI / 2 + 0.1;
      break;
    case 'bow':
      v.weaponMount.rotation.x = -0.1 - s * 0.2;
      v.weaponMount.position.z = base.z - s * 0.25;
      break;
    case 'crossbow':
      v.weaponMount.rotation.x = -Math.PI / 2 + s * 0.15;
      v.weaponMount.position.z = base.z - s * 0.15;
      break;
    case 'staff':
      v.weaponMount.rotation.x = -0.2 - s * 0.5;
      v.weaponMount.position.y = base.y + s * 0.25;
      break;
  }
  v.swingAt = p;
}

/** Brightens a unit's materials on hit. amount 0..1, eased back to 0 by the caller. */
export function applyFlash(root: THREE.Object3D, amount: number) {
  root.traverse(o => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const m of mats) {
      const std = m as THREE.MeshStandardMaterial;
      if (!std.emissive) continue;
      if (!std.userData.baseEmissive) std.userData.baseEmissive = std.emissive.clone();
      std.emissive.copy(std.userData.baseEmissive as THREE.Color).addScalar(amount * 0.8);
    }
  });
}

export interface CreepVisual { root: THREE.Group; hpBar: HpBar; creepType: CreepState['creepType']; }

/** Stone-and-iron constructs, team glow eyes & chest core. */
export function createCreepVisual(c: CreepState): CreepVisual {
  const root = new THREE.Group();
  const stone = mat(STONE, { roughness: 0.95 });
  const iron = mat(DARK_STEEL, { metalness: 0.7 });
  const glow = new THREE.MeshStandardMaterial({
    color: teamColor(c.team), emissive: teamColor(c.team), emissiveIntensity: 1.6,
  });

  if (c.creepType === 'melee') {
    root.add(box(0.7, 0.6, 0.55, stone, 0, 0.5, 0));
    root.add(box(0.45, 0.35, 0.4, stone, 0, 1.0, 0.05));
    root.add(box(0.24, 0.5, 0.24, iron, -0.5, 0.55, 0.12));
    root.add(box(0.24, 0.5, 0.24, iron, 0.5, 0.55, 0.12));
    root.add(box(0.09, 0.08, 0.05, glow, -0.12, 1.02, 0.26));
    root.add(box(0.09, 0.08, 0.05, glow, 0.12, 1.02, 0.26));
    root.add(box(0.16, 0.16, 0.05, glow, 0, 0.55, 0.29));
  } else if (c.creepType === 'ranged') {
    root.add(cyl(0.18, 0.28, 1.1, stone, 0, 0.65, 0, 6));
    root.add(box(0.38, 0.3, 0.34, stone, 0, 1.3, 0));
    root.add(sphere(0.16, glow, 0, 1.35, 0.25));
    root.add(box(0.08, 0.08, 0.05, glow, -0.1, 1.34, 0.19));
    root.add(box(0.08, 0.08, 0.05, glow, 0.1, 1.34, 0.19));
  } else {
    // Four-legged ram carrying a boulder launcher
    root.add(box(1.4, 0.8, 1.0, stone, 0, 0.8, 0));
    for (const sx of [-0.55, 0.55]) for (const sz of [-0.38, 0.38]) {
      root.add(box(0.22, 0.55, 0.22, iron, sx, 0.28, sz));
    }
    root.add(sphere(0.42, stone, 0, 1.4, 0.1));
    root.add(cyl(0.12, 0.16, 0.9, iron, 0, 1.55, 0.55).rotateX(Math.PI / 3));
    root.add(sphere(0.16, glow, 0, 0.85, 0.52));
  }

  const hpBar = new HpBar(c.team, 0.9, c.creepType === 'siege' ? 2.2 : 1.65);
  root.add(hpBar.sprite);
  return { root, hpBar, creepType: c.creepType };
}

export interface StructureVisual { root: THREE.Group; hpBar: HpBar; kind: 'tower' | 'core'; }

export function createStructureVisual(s: StructureState): StructureVisual {
  const root = new THREE.Group();
  const tc = teamColor(s.team);
  const stone = mat(0x4b5563, { roughness: 0.9 });
  const glow = new THREE.MeshStandardMaterial({ color: tc, emissive: tc, emissiveIntensity: 1.2 });
  const size = s.kind === 'core' ? 1.5 : 1.0;

  root.add(cyl(size * 1.1, size * 1.35, 0.5, mat(0x364152), 0, 0.25, 0, 8));
  root.add(cyl(size * 0.8, size * 0.95, s.kind === 'core' ? 3.2 : 2.5, stone, 0, s.kind === 'core' ? 2.0 : 1.7, 0, 8));
  root.add(cyl(size * 1.05, size * 1.05, 0.3, mat(tc), 0, s.kind === 'core' ? 3.6 : 2.9, 0, 8));
  const crystal = new THREE.Mesh(new THREE.OctahedronGeometry(size * 0.55), glow);
  crystal.position.y = s.kind === 'core' ? 4.4 : 3.5;
  root.add(crystal);
  root.add(new THREE.PointLight(tc, 1.4, 10));

  const hpBar = new HpBar(s.team, size * 2.4, s.kind === 'core' ? 5.3 : 4.3);
  root.add(hpBar.sprite);

  return { root, hpBar, kind: s.kind };
}

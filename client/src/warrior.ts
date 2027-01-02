import * as THREE from 'three';
import type { HeroState } from '@lagunawars/shared';
import { HpBar } from './hpbar';
import { buildWeapon, makeLabel, teamColor, type HeroVisual } from './models';

/** Armored warrior from the character sheet: steel and leather, gold trim, chainmail, round shield on back, long hair. */
const COLOR = {
  steel: 0x8e99a6,
  steelDark: 0x4d5663,
  gold: 0xc9a54a,
  leather: 0x5a3b26,
  leatherDark: 0x3a2618,
  chain: 0x6b717b,
  tunic: 0x34404f,
  trousers: 0x2a2b2e,
  boots: 0x4a2f1f,
  skin: 0xc89a76,
  hair: 0x3b2a1e,
};

const WALK_SPEED_RANGE = 3;

function material(color: number, opts: Partial<THREE.MeshStandardMaterialParameters> = {}) {
  return new THREE.MeshStandardMaterial({ color, roughness: 0.7, metalness: 0.3, ...opts });
}

function part(parent: THREE.Object3D, geo: THREE.BufferGeometry, mat: THREE.Material, x = 0, y = 0, z = 0) {
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.set(x, y, z);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

function box(parent: THREE.Object3D, w: number, h: number, d: number, mat: THREE.Material, x = 0, y = 0, z = 0) {
  return part(parent, new THREE.BoxGeometry(w, h, d), mat, x, y, z);
}

function sphere(parent: THREE.Object3D, r: number, mat: THREE.Material, x = 0, y = 0, z = 0) {
  return part(parent, new THREE.SphereGeometry(r, 12, 9), mat, x, y, z);
}

export interface WarriorPose {
  legL: THREE.Group;
  legR: THREE.Group;
  armL: THREE.Group;
  armR: THREE.Group;
  phase: number;
}

export function createWarriorVisual(hero: HeroState): HeroVisual {
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);

  const tc = teamColor(hero.team);
  const steel = material(COLOR.steel, { metalness: 0.75, roughness: 0.32 });
  const steelDark = material(COLOR.steelDark, { metalness: 0.6, roughness: 0.45 });
  const gold = material(COLOR.gold, { metalness: 0.8, roughness: 0.3 });
  const leather = material(COLOR.leather, { roughness: 0.85, metalness: 0 });
  const leatherDark = material(COLOR.leatherDark, { roughness: 0.9, metalness: 0 });
  const chain = material(COLOR.chain, { metalness: 0.6, roughness: 0.5 });
  const tunic = material(COLOR.tunic, { roughness: 0.9, metalness: 0 });
  const trousers = material(COLOR.trousers, { roughness: 0.9, metalness: 0 });
  const boots = material(COLOR.boots, { roughness: 0.8, metalness: 0 });
  const skin = material(COLOR.skin, { roughness: 0.8, metalness: 0 });
  const hair = material(COLOR.hair, { roughness: 0.9, metalness: 0 });
  const team = material(tc, { roughness: 0.7, metalness: 0 });

  // Legs pivot at the hip so run cycles can swing them
  const legs: THREE.Group[] = [];
  for (const x of [-0.19, 0.19]) {
    const leg = new THREE.Group();
    leg.position.set(x, 0.92, 0);
    body.add(leg);
    box(leg, 0.24, 0.46, 0.26, trousers, 0, -0.23, 0);
    box(leg, 0.27, 0.36, 0.29, steelDark, 0, -0.6, 0);
    box(leg, 0.3, 0.2, 0.42, boots, 0, -0.82, 0.05);
    legs.push(leg);
  }

  // Waist: chainmail, leather belt with gold buckle, dark tunic skirt, steel breastplate with gold trim
  box(body, 0.66, 0.3, 0.42, chain, 0, 1.0, 0);
  box(body, 0.72, 0.08, 0.44, leather, 0, 0.9, 0);
  box(body, 0.1, 0.09, 0.03, gold, 0, 0.9, 0.23);
  box(body, 0.66, 0.26, 0.36, tunic, 0, 0.7, 0);
  box(body, 0.74, 0.56, 0.44, steel, 0, 1.26, 0);
  box(body, 0.05, 0.5, 0.02, gold, 0, 1.26, 0.23);
  box(body, 0.42, 0.04, 0.02, gold, 0, 1.46, 0.23);
  box(body, 0.3, 0.5, 0.03, team, 0, 0.98, 0.23);
  sphere(body, 0.05, gold, 0.14, 1.38, 0.23);
  sphere(body, 0.05, gold, -0.14, 1.38, 0.23);

  // Gorget and neck
  box(body, 0.3, 0.12, 0.28, steelDark, 0, 1.5, 0);
  box(body, 0.16, 0.12, 0.16, skin, 0, 1.58, 0);

  // Shoulder guards with gold studs
  for (const x of [-0.5, 0.5]) {
    const pauldron = sphere(body, 0.22, steel, x, 1.4, 0);
    pauldron.scale.set(1, 0.8, 1);
    sphere(body, 0.05, gold, x, 1.5, 0.05);
  }

  // Arms: shoulder pivot -> elbow pivot (forearm carries the weapon on the right)
  const armL = new THREE.Group();
  armL.position.set(-0.52, 1.36, 0);
  body.add(armL);
  box(armL, 0.2, 0.44, 0.22, steel, 0, -0.22, 0);
  const foreL = new THREE.Group();
  foreL.position.set(0, -0.44, 0);
  armL.add(foreL);
  box(foreL, 0.2, 0.3, 0.22, leather, 0, -0.15, 0);
  sphere(foreL, 0.14, leatherDark, 0, -0.36, 0.02);

  const armR = new THREE.Group();
  armR.position.set(0.52, 1.36, 0);
  body.add(armR);
  box(armR, 0.2, 0.44, 0.22, steel, 0, -0.22, 0);
  const foreR = new THREE.Group();
  foreR.position.set(0, -0.44, 0);
  armR.add(foreR);
  box(foreR, 0.2, 0.3, 0.22, leather, 0, -0.15, 0);
  sphere(foreR, 0.14, leatherDark, 0, -0.36, 0.02);

  armR.rotation.x = -0.45;
  foreR.rotation.x = -0.35;
  armL.rotation.x = -0.2;

  // Head: open face, long hair with braid, short beard
  sphere(body, 0.12, skin, 0, 1.7, 0.02).scale.set(1.2, 1.25, 1);
  box(body, 0.04, 0.08, 0.05, skin, 0, 1.72, 0.13);
  box(body, 0.16, 0.08, 0.1, hair, 0, 1.62, 0.1);
  box(body, 0.26, 0.1, 0.26, hair, 0, 1.86, 0);
  box(body, 0.24, 0.44, 0.1, hair, 0, 1.66, -0.15);
  box(body, 0.08, 0.36, 0.08, hair, 0, 1.46, -0.22);

  // Round shield on the back with team-colored face, steel rim and gold boss
  const shieldRim = part(body, new THREE.CylinderGeometry(0.32, 0.32, 0.04, 16), steelDark, -0.32, 1.12, -0.27);
  shieldRim.rotation.x = Math.PI / 2;
  const shieldFace = part(body, new THREE.CylinderGeometry(0.28, 0.28, 0.05, 16), team, -0.32, 1.12, -0.29);
  shieldFace.rotation.x = Math.PI / 2;
  sphere(body, 0.07, gold, -0.32, 1.12, -0.33);

  // Cape hanging from the shoulders, team color
  const cape = box(body, 0.66, 1.05, 0.03, team, 0, 0.98, -0.23);
  cape.rotation.x = -0.06;

  // Weapon mount in the right hand; swing animation sets rotation on it
  const weaponMount = new THREE.Group();
  const weaponBase = new THREE.Vector3(0, -0.36, 0.02);
  weaponMount.position.copy(weaponBase);
  foreR.add(weaponMount);
  const weapon = buildWeapon(hero.loadout.weaponId, tc);
  weaponMount.add(weapon);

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

  const pose: WarriorPose = { legL: legs[0], legR: legs[1], armL, armR, phase: 0 };

  return {
    root, body, weaponMount, weapon, ring, hpBar,
    weaponId: hero.loadout.weaponId, weaponBase, swingAt: 0,
    lastAttackSwingAt: -10, lastSwingAt: hero.attackSwingAt, attackUntil: 0,
    castUntil: 0, prevCooldowns: [...hero.skillCooldowns],
    prevX: hero.x, prevZ: hero.z, bobPhase: 0,
    pose,
  };
}

/** Run cycle from speed, idle breathing otherwise. Attacks come from the weapon swing. */
export function animateWarriorPose(v: HeroVisual, dt: number, speed: number) {
  const pose = v.pose;
  if (!pose) return;
  const moving = Math.min(1, speed / WALK_SPEED_RANGE);
  pose.phase += dt * (moving > 0.05 ? 4 + speed * 1.2 : 1.6);
  const swing = Math.sin(pose.phase) * 0.7 * moving;
  pose.legL.rotation.x = swing;
  pose.legR.rotation.x = -swing;
  pose.armL.rotation.x = -0.2 - swing * 0.6;
  v.body.position.y = moving > 0.05 ? Math.abs(Math.sin(pose.phase)) * 0.04 : Math.sin(pose.phase) * 0.01;
}

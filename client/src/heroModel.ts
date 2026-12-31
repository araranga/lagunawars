import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { CONFIG, type HeroState } from '@lagunawars/shared';
import { HpBar } from './hpbar';
import { buildWeapon, makeLabel, teamColor, type HeroVisual } from './models';
import { animateWarriorPose, createWarriorVisual } from './warrior';

const TEAM_TINT_MATERIAL = /teamcolor/i;
const FADE_TIME = 0.2;
const MOVE_SPEED_THRESHOLD = 0.6;
const HAND_BONE = /palm\.?r$|righthand$|right_hand$/i;

let template: GLTF | null = null;
const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);

/** Set true to use a rigged GLB hero model (e.g. paladin.glb). */
const USE_GLB_HERO = true;

export async function loadHeroTemplate(url: string): Promise<void> {
  if (!USE_GLB_HERO) return;
  template = await loader.loadAsync(url);
}

/** Uses hero.glb when enabled and loaded, otherwise the warrior from the character sheet. */
export function createHeroRig(hero: HeroState): HeroVisual {
  return template ? createGltfHeroVisual(hero, template) : createWarriorVisual(hero);
}

/** Picks the first clip matching the preferred patterns, in order. */
function pickClip(clips: THREE.AnimationClip[], patterns: RegExp[]): THREE.AnimationClip | undefined {
  for (const re of patterns) {
    const clip = clips.find(c => re.test(c.name));
    if (clip) return clip;
  }
  return undefined;
}

function createGltfHeroVisual(hero: HeroState, gltf: GLTF): HeroVisual {
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);

  const model = SkeletonUtils.clone(gltf.scene) as THREE.Group;
  model.updateMatrixWorld(true);
  const bounds = new THREE.Box3().setFromObject(model);
  const height = Math.max(0.001, bounds.max.y - bounds.min.y);
  const scale = CONFIG.game.hero.heightM / height;
  model.scale.setScalar(scale);
  model.position.y = -bounds.min.y * scale;
  body.add(model);

  const tc = teamColor(hero.team);
  const tint = new THREE.Color(tc);
  let tinted = false;
  model.traverse(obj => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.material = Array.isArray(mesh.material) ? mesh.material.map(m => m.clone()) : mesh.material.clone();
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const m of mats) {
      if (TEAM_TINT_MATERIAL.test(m.name) && 'color' in m) {
        (m as THREE.MeshStandardMaterial).color.copy(tint);
        tinted = true;
      }
    }
  });

  if (!tinted) {
    const cloth = new THREE.MeshStandardMaterial({ color: tc, roughness: 0.75, metalness: 0 });
    const cape = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.95, 0.03), cloth);
    cape.position.set(0, 1.0, -0.22);
    cape.castShadow = true;
    const tabard = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.6, 0.04), cloth);
    tabard.position.set(0, 0.98, 0.2);
    tabard.castShadow = true;
    body.add(cape, tabard);
  }

  const nodes: THREE.Object3D[] = [];
  model.traverse(o => nodes.push(o));
  const hand = nodes.find(o => HAND_BONE.test(o.name));

  const weaponMount = new THREE.Group();
  let weaponBase = new THREE.Vector3(0.55, 0.78, 0.2);
  if (hand) {
    // The rig sits under a 100x armature scale; the anchor cancels the hand's world scale so weapon units stay in meters.
    root.updateMatrixWorld(true);
    const handScale = hand.getWorldScale(new THREE.Vector3()).x;
    const anchor = new THREE.Group();
    anchor.scale.setScalar(1 / Math.max(1e-6, handScale));
    hand.add(anchor);
    anchor.add(weaponMount);
    weaponBase = new THREE.Vector3(0, 0.06, 0);
  } else {
    body.add(weaponMount);
  }
  weaponMount.position.copy(weaponBase);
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

  const mixer = new THREE.AnimationMixer(model);
  const clips = gltf.animations;
  const actions: NonNullable<HeroVisual['actions']> = {};
  const idleClip = pickClip(clips, [/sword_idle/i, /idle_swordright/i, /\|idle$/i, /^idle$/i, /idle/i]);
  const runClip = pickClip(clips, [/jog_fwd_loop/i, /run_swordright/i, /sprint_loop/i, /\|run$/i, /^run$/i, /run/i, /walk_loop/i, /walk/i]);
  const attackClip = pickClip(clips, [/sword_regular_a/i, /sword_attack/i, /swordattack(?!jump)/i, /attack|slash|swing|punch/i]);
  if (idleClip) actions.idle = mixer.clipAction(idleClip);
  if (runClip) actions.run = mixer.clipAction(runClip);
  if (attackClip) {
    actions.attack = mixer.clipAction(attackClip);
    actions.attack.setLoop(THREE.LoopOnce, 1);
    actions.attack.clampWhenFinished = true;
  }

  const visual: HeroVisual = {
    root, body, weaponMount, weapon, ring, hpBar,
    weaponId: hero.loadout.weaponId, weaponBase, swingAt: 0,
    lastAttackSwingAt: -10, lastSwingAt: hero.attackSwingAt, attackUntil: 0,
    prevX: hero.x, prevZ: hero.z, bobPhase: 0,
    mixer, actions,
  };
  if (actions.idle) {
    actions.idle.play();
    visual.currentAction = actions.idle;
  }
  return visual;
}

function fadeTo(v: HeroVisual, next: THREE.AnimationAction | undefined) {
  if (!next || v.currentAction === next) return;
  next.reset().setEffectiveWeight(1).fadeIn(FADE_TIME).play();
  v.currentAction?.fadeOut(FADE_TIME);
  v.currentAction = next;
}

/** Per-frame animation: mixer update, idle/run from movement speed, attack clip on each server swing. */
export function updateHeroRig(v: HeroVisual, dt: number, hero: HeroState, simNow: number) {
  v.mixer?.update(dt);

  const dx = v.root.position.x - v.prevX;
  const dz = v.root.position.z - v.prevZ;
  v.prevX = v.root.position.x;
  v.prevZ = v.root.position.z;
  const speed = dt > 0 ? Math.hypot(dx, dz) / dt : 0;

  if (hero.attackSwingAt !== v.lastSwingAt) {
    v.lastSwingAt = hero.attackSwingAt;
    const attack = v.actions?.attack;
    if (attack) {
      attack.reset().setEffectiveWeight(1).fadeIn(0.08).play();
      v.currentAction?.fadeOut(0.1);
      v.currentAction = attack;
      v.attackUntil = simNow + attack.getClip().duration * 0.8;
    }
  }

  // Procedural warrior (no GLB mixer): animate legs/arms from movement speed.
  if (v.pose) {
    animateWarriorPose(v, dt, speed);
  }

  if (!v.actions || simNow < v.attackUntil) return;
  fadeTo(v, speed > MOVE_SPEED_THRESHOLD ? v.actions.run : v.actions.idle);
}

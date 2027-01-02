import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { CONFIG, type HeroState } from '@lagunawars/shared';
import { HpBar } from './hpbar';
import { buildWeapon, makeLabel, teamColor, type HeroVisual } from './models';
import { animateWarriorPose, createWarriorVisual } from './warrior';
import { buildPoseClips } from './poseClips';

const TEAM_TINT_MATERIAL = /teamcolor/i;
const FADE_TIME = 0.2;
const MOVE_SPEED_THRESHOLD = 0.6;
const HAND_BONE = /palm\.?r$|righthand$|right_hand$/i;

const templates = new Map<string, GLTF>();
const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);

/** Per-weapon hero GLB models. Weapons without an entry use the default paladin GLB. */
const HERO_MODELS: Record<string, string> = {
  sword: '/models/vanguard.glb',
  staff: '/models/staff.glb',
};
const DEFAULT_MODEL = '/models/paladin.glb';

/** Loads all configured hero GLBs in parallel; failures fall back to the procedural warrior. */
export async function loadHeroTemplates(): Promise<void> {
  const urls = [...new Set([DEFAULT_MODEL, ...Object.values(HERO_MODELS)])];
  await Promise.all(urls.map(async url => {
    try {
      templates.set(url, await loader.loadAsync(url));
    } catch (err) {
      console.warn('hero model failed to load: ' + url + ' ' + String((err as Error)?.message ?? err));
    }
  }));
}

export function heroModelUrl(weaponId: string): string {
  return HERO_MODELS[weaponId] ?? DEFAULT_MODEL;
}

/** Uses the GLB for the hero's weapon when loaded, otherwise the warrior from the character sheet. */
export function createHeroRig(hero: HeroState): HeroVisual {
  const template = templates.get(heroModelUrl(hero.loadout.weaponId));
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

/** Removes forward root motion from locomotion clips so animations stay in place under server authority. */
function inPlace(clip: THREE.AnimationClip | undefined): THREE.AnimationClip | undefined {
  if (!clip) return undefined;
  const tracks = clip.tracks.filter(t => !/hips\d*\.position$/i.test(t.name));
  if (tracks.length === clip.tracks.length) return clip;
  const copy = clip.clone();
  copy.tracks = tracks;
  return copy;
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

  // No extra cape/tabard boxes for GLB characters; team is shown by ring + HP bar.
  void tinted;

  const nodes: THREE.Object3D[] = [];
  model.traverse(o => nodes.push(o));
  const hand = nodes.find(o => HAND_BONE.test(o.name));

  const weaponMount = new THREE.Group();
  const size = bounds.getSize(new THREE.Vector3());
  let weaponBase = new THREE.Vector3(size.x * 0.42, size.y * 0.56, size.z * 0.25);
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
    // Static (unrigged) GLB: anchor the weapon at an estimated right-hand position.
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
  let idleClip = pickClip(clips, [/sword_idle/i, /idle_swordright/i, /\|idle$/i, /^idle$/i, /idle/i]);
  let runClip = inPlace(pickClip(clips, [/jog_fwd_loop/i, /run_swordright/i, /sprint_loop/i, /\|run$/i, /^run$/i, /run/i, /walk_loop/i, /walk/i]));
  // Meshy auto-rigs use opaque clip names (human_000093 = idle, human_000089 = walk).
  if (!idleClip && clips.length) {
    const sorted = [...clips].sort((a, b) => b.duration - a.duration);
    idleClip = sorted[0];
    if (!runClip && sorted.length > 1) runClip = inPlace(sorted[sorted.length - 1]);
  }
  const glbAttack = pickClip(clips, [/sword_regular_a/i, /sword_attack/i, /swordattack(?!jump)/i, /attack|slash|swing|punch/i]);
  const glbCast = pickClip(clips, [/cast|spell|magic/i]);
  const proc = buildPoseClips(model);
  const attackClip = glbAttack ?? proc.attackA;
  if (idleClip) actions.idle = mixer.clipAction(idleClip);
  if (runClip) actions.run = mixer.clipAction(runClip);
  const once = (clip: THREE.AnimationClip | undefined) => {
    if (!clip) return undefined;
    const a = mixer.clipAction(clip);
    a.setLoop(THREE.LoopOnce, 1);
    a.clampWhenFinished = true;
    return a;
  };
  actions.attack = once(attackClip);
  actions.attackAlt = glbAttack ? undefined : once(proc.attackB);
  actions.cast = once(glbCast ?? proc.cast);

  const visual: HeroVisual = {
    root, body, weaponMount, weapon, ring, hpBar,
    weaponId: hero.loadout.weaponId, modelUrl: heroModelUrl(hero.loadout.weaponId), weaponBase, swingAt: 0,
    lastAttackSwingAt: -10, lastSwingAt: hero.attackSwingAt, attackUntil: 0,
    castUntil: 0, prevCooldowns: [...hero.skillCooldowns],
    prevX: hero.x, prevZ: hero.z, bobPhase: 0,
    staticModel: !hand, riggedAttack: !!actions.attack,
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

  // A cooldown jump means the hero just cast a skill (server-authoritative).
  const casted = hero.skillCooldowns.some((c, i) => c > (v.prevCooldowns[i] ?? 0) + 0.5);
  v.prevCooldowns = [...hero.skillCooldowns];
  if (casted && v.actions?.cast) {
    const cast = v.actions.cast;
    cast.reset().setEffectiveWeight(1).fadeIn(0.08).play();
    v.currentAction?.fadeOut(0.12);
    v.currentAction = cast;
    v.castUntil = simNow + cast.getClip().duration * 0.75;
  }

  if (hero.attackSwingAt !== v.lastSwingAt) {
    v.lastSwingAt = hero.attackSwingAt;
    const attack = (hero.comboStep % 2 === 1 ? v.actions?.attackAlt : undefined) ?? v.actions?.attack;
    if (attack) {
      attack.reset().setEffectiveWeight(1).fadeIn(0.08).play();
      v.currentAction?.fadeOut(0.1);
      v.currentAction = attack;
      v.attackUntil = simNow + attack.getClip().duration * 0.75;
    }
  }

  // Procedural warrior (no GLB mixer): animate legs/arms from movement speed.
  if (v.pose) {
    animateWarriorPose(v, dt, speed);
  } else if (v.staticModel) {
    // Unrigged static GLB: subtle bob and lean so idle/run still feel alive.
    v.bobPhase += dt * (speed > MOVE_SPEED_THRESHOLD ? 8 : 2.2);
    const moving = Math.min(1, speed / 3);
    v.body.position.y = Math.abs(Math.sin(v.bobPhase)) * 0.045 * moving + Math.sin(v.bobPhase) * 0.012;
    v.body.rotation.z = Math.sin(v.bobPhase * 0.5) * 0.03 * moving;
    v.body.rotation.x = moving * 0.06;
  }

  if (!v.actions || simNow < Math.max(v.attackUntil, v.castUntil)) return;
  fadeTo(v, speed > MOVE_SPEED_THRESHOLD ? v.actions.run : v.actions.idle);
}

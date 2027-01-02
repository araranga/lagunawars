import * as THREE from 'three';
import { RGBELoader } from 'three/examples/jsm/loaders/RGBELoader.js';
import { Client, type Room } from 'colyseus.js';
import {
  CONFIG, getSkill, getWeapon,
  type HeroState, type Loadout, type PlayerInput, type Snapshot, type Team,
} from '@lagunawars/shared';
import {
  animateWeaponVisual, applyFlash, createCreepVisual, createStructureVisual,
  type CreepVisual, type HeroVisual, type StructureVisual,
} from './models';
import { VfxManager } from './vfx';
import { buildArenaMap } from './map';
import { createHeroRig, heroModelUrl, loadHeroTemplates, updateHeroRig } from './heroModel';
import { statusFor } from './status';
import { sound } from './sound';
import { Ui } from './ui';

const canvas = document.getElementById('game-canvas') as HTMLCanvasElement;
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x9fb8c9);
scene.fog = new THREE.Fog(0x9fb8c9, 55, 135);

const pmrem = new THREE.PMREMGenerator(renderer);
new RGBELoader().load('/hdri/sky.hdr', hdr => {
  scene.environment = pmrem.fromEquirectangular(hdr).texture;
  scene.environmentIntensity = 0.7;
  hdr.dispose();
  pmrem.dispose();
});

const CAMERA_OFFSET = new THREE.Vector3(0, 14, 11);
const CAMERA_FOLLOW_SPEED = 6;
const camera = new THREE.PerspectiveCamera(35, window.innerWidth / window.innerHeight, 0.5, 150);
const cameraFocus = new THREE.Vector3(-26, 0, 0);
camera.position.copy(cameraFocus).add(CAMERA_OFFSET);
camera.lookAt(cameraFocus);

scene.add(new THREE.HemisphereLight(0x8db4e0, 0x1a2230, 0.25));
const SUN_OFFSET = new THREE.Vector3(18, 38, 16);
const sun = new THREE.DirectionalLight(0xffd9a6, 2.2);
sun.position.copy(SUN_OFFSET);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.bias = -0.0004;
sun.shadow.normalBias = 0.03;
sun.shadow.camera.left = -22;
sun.shadow.camera.right = 22;
sun.shadow.camera.top = 22;
sun.shadow.camera.bottom = -22;
scene.add(sun, sun.target);

const { game } = CONFIG;
const laneLen = game.lane.length + 12;
const laneWidth = game.lane.width;
buildArenaMap(scene, {
  laneLen,
  laneWidth,
  bases: [{ x: -30, color: 0x2a5bb5 }, { x: 30, color: 0xb52a2a }],
});

const vfx = new VfxManager(scene);

// Connection
const serverUrl = new URLSearchParams(location.search).get('server') ?? `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.hostname}:2567`;
const client = new Client(serverUrl);
let room: Room | null = null;
let localId = '';
let localTeam: Team = 'blue';
let localLoadout: Loadout = {
  weaponId: 'sword',
  activeSkillIds: [1, 31, 11],
  passiveIds: [1, 2],
  stats: { STR: 16, AGI: 8, INT: 6 },
};
let localName = '';
let currentSnapshot: Snapshot | null = null;

const ui = new Ui({
  onStart: () => room?.send('start'),
  onRematch: () => room?.send('rematch'),
  onLoadoutChange: (loadout, team, name) => {
    localLoadout = loadout;
    localTeam = team;
    localName = name;
    room?.send('set_loadout', loadout);
  },
});

// Entity visuals
const heroVisuals = new Map<string, HeroVisual>();
const creepVisuals = new Map<string, CreepVisual>();
const structureVisuals = new Map<string, StructureVisual>();
const lastHp = new Map<string, number>();

/** Detects HP drops between snapshots and triggers hit flash, sparks and an optional damage number. */
function reportDamage(root: THREE.Object3D, id: string, hp: number, x: number, y: number, z: number, numberColor: number | null) {
  const prev = lastHp.get(id);
  lastHp.set(id, hp);
  if (prev === undefined || hp >= prev - 0.5) return;
  root.userData.flash = 1;
  vfx.hitSpark(x, z, 0xffd58a);
  if (numberColor !== null) vfx.damageNumber(x, y, z, prev - hp, numberColor);
}

function decayFlash(root: THREE.Object3D, dt: number) {
  const f = (root.userData.flash as number | undefined) ?? 0;
  if (f <= 0) return;
  const next = Math.max(0, f - dt * 6);
  root.userData.flash = next;
  applyFlash(root, next);
}

// Input state
const keys = new Set<string>();
let mouseX = 0, mouseY = 0;
let aimX = 0, aimZ = 0;
let attacking = false;
let seq = 0;
const skillPressUntil = [0, 0, 0];
const raycaster = new THREE.Raycaster();
const groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
const mouseNdc = new THREE.Vector2();
const aimPoint = new THREE.Vector3();

// Local movement prediction
let predX = localTeam === 'blue' ? -26 : 26;
let predZ = 0;
let lastServerAt = performance.now() / 1000;

window.addEventListener('keydown', e => {
  sound.unlock();
  const k = e.key.toLowerCase();
  keys.add(k);
  if (k === 'q' || k === 'e' || k === 'r') {
    const idx = { q: 0, e: 1, r: 2 }[k];
    skillPressUntil[idx] = performance.now() + 90;
  }
  if (k === 'm') {
    sound.enabled = !sound.enabled;
    ui.toast(`Sound ${sound.enabled ? 'ON' : 'OFF'}`);
  }
});
window.addEventListener('keyup', e => keys.delete(e.key.toLowerCase()));
window.addEventListener('blur', () => { keys.clear(); attacking = false; });
window.addEventListener('mousemove', e => { mouseX = e.clientX; mouseY = e.clientY; });
canvas.addEventListener('mousedown', e => {
  sound.unlock();
  if (e.button === 0) attacking = true;
});
window.addEventListener('mouseup', e => { if (e.button === 0) attacking = false; });
canvas.addEventListener('contextmenu', e => e.preventDefault());
window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

function readAim() {
  mouseNdc.set((mouseX / window.innerWidth) * 2 - 1, -(mouseY / window.innerHeight) * 2 + 1);
  raycaster.setFromCamera(mouseNdc, camera);
  if (raycaster.ray.intersectPlane(groundPlane, aimPoint)) {
    aimX = aimPoint.x;
    aimZ = aimPoint.z;
  }
}

function readMove(): { x: number; z: number } {
  let x = 0, z = 0;
  if (keys.has('w') || keys.has('arrowup')) z -= 1;
  if (keys.has('s') || keys.has('arrowdown')) z += 1;
  if (keys.has('a') || keys.has('arrowleft')) x -= 1;
  if (keys.has('d') || keys.has('arrowright')) x += 1;
  const len = Math.hypot(x, z);
  return len > 1 ? { x: x / len, z: z / len } : { x, z };
}

function calcLocalSpeed(loadout: Loadout): number {
  const { STR, AGI } = loadout.stats;
  let speed = game.hero.moveSpeed * (1 + (AGI * game.hero.agiMoveSpeedPctPerPoint) / 100);
  if (loadout.passiveIds.includes(4)) speed *= 1.08;
  void STR;
  return speed;
}

async function connect() {
  try {
    room = await client.joinOrCreate('arena', {
      name: localName,
      team: localTeam,
      loadout: localLoadout,
    });
    localId = room.sessionId;
    room.onMessage('welcome', (msg: any) => {
      localId = msg.id;
      localTeam = msg.team;
      localLoadout = msg.loadout;
      ui.setLocal(localId, localTeam, localLoadout, localName);
      ui.showLoadout();
      ui.toast('Bots will fill empty slots — pick a loadout and Start');
    });
    room.onMessage('error', (msg: any) => {
      ui.showLoadout(msg.message ?? 'Server rejected loadout');
    });
    room.onMessage('loadout_ok', (msg: any) => {
      localLoadout = msg.loadout;
    });
    room.onMessage('match_start', () => {
      ui.hideOverlay();
      ui.toast('Match started!');
    });
    room.onMessage('state', (snap: Snapshot) => {
      currentSnapshot = snap;
      handleSnapshot(snap);
    });
  } catch (err) {
    console.error('Connection failed', err);
    ui.showLoadout('Cannot reach game server on port 2567. Start it with `npm run dev:server`.');
  }
}

function handleSnapshot(snap: Snapshot) {
  // Effects & sounds (dedup by id on both client and engine)
  for (const e of snap.effects) {
    vfx.playEffect(e);
    const local = snap.heroes.find(h => h.id === localId);
    const near = local ? Math.hypot(e.x - local.x, e.z - local.z) < 16 : false;
    if (!near) continue;
    switch (e.kind) {
      case 'slash': {
        const h = snap.heroes.find(hh => Math.hypot(hh.x - e.x, hh.z - e.z) < 1.2);
        if (h) sound.attack(h.loadout.weaponId);
        break;
      }
      case 'hit': sound.hit(e.text === 'CRIT'); break;
      case 'heal': sound.heal(); break;
      case 'death': sound.death(); break;
      case 'burst':
        if (e.text?.includes('WAVE')) sound.wave();
        break;
      case 'skill': {
        const h = snap.heroes.find(hh => Math.hypot(hh.x - e.x, hh.z - e.z) < 1.2 && hh.loadout.activeSkillIds.some(id => getSkill(id)?.name === e.text));
        if (h) {
          const sid = h.loadout.activeSkillIds.find(id => getSkill(id)?.name === e.text);
          const def = sid ? getSkill(sid) : undefined;
          if (def) sound.skill(def.category, def.id);
        }
        break;
      }
    }
  }
  vfx.sync(snap.projectiles, snap.zones, snap.time);

  // Sync hero visuals
  const liveHeroes = new Set<string>();
  for (const h of snap.heroes) {
    liveHeroes.add(h.id);
    let v = heroVisuals.get(h.id);
    if (v && v.modelUrl !== heroModelUrl(h.loadout.weaponId)) {
      scene.remove(v.root);
      v.hpBar.dispose();
      vfx.removeTrail(h.id);
      heroVisuals.delete(h.id);
      v = undefined;
    }
    if (!v) {
      v = createHeroRig(h);
      heroVisuals.set(h.id, v);
      scene.add(v.root);
    }
    v.hpBar.set(h.hp / h.maxHp, h.shield / h.maxHp);
    v.root.visible = h.alive;
    reportDamage(v.root, h.id, h.hp, h.x, 2.4, h.z, h.id === localId ? 0xff6b6b : 0xffffff);
    v.root.userData.tx = h.x;
    v.root.userData.tz = h.z;
    v.root.userData.hero = h;
    if (h.id === localId) {
      predX = h.x;
      predZ = h.z;
      lastServerAt = performance.now() / 1000;
    }
  }
  for (const [id, v] of heroVisuals) {
    if (!liveHeroes.has(id)) { scene.remove(v.root); v.hpBar.dispose(); vfx.removeTrail(id); heroVisuals.delete(id); }
  }

  // Sync creep visuals
  const liveCreeps = new Set<string>();
  for (const c of snap.creeps) {
    liveCreeps.add(c.id);
    let v = creepVisuals.get(c.id);
    if (!v) {
      v = createCreepVisual(c);
      creepVisuals.set(c.id, v);
      scene.add(v.root);
    }
    v.hpBar.set(c.hp / c.maxHp);
    v.root.visible = c.alive;
    reportDamage(v.root, c.id, c.hp, c.x, 1.9, c.z, null);
    v.root.userData.tx = c.x;
    v.root.userData.tz = c.z;
  }
  for (const [id, v] of creepVisuals) {
    if (!liveCreeps.has(id)) { scene.remove(v.root); v.hpBar.dispose(); creepVisuals.delete(id); }
  }

  // Sync structures
  const liveStructures = new Set<string>();
  for (const s of snap.structures) {
    liveStructures.add(s.id);
    let v = structureVisuals.get(s.id);
    if (!v) {
      v = createStructureVisual(s);
      structureVisuals.set(s.id, v);
      scene.add(v.root);
    }
    v.hpBar.set(s.hp / s.maxHp);
    v.root.visible = s.alive;
    reportDamage(v.root, s.id, s.hp, s.x, s.kind === 'core' ? 6.2 : 5.2, s.z, 0xffffff);
  }
  for (const [id, v] of structureVisuals) {
    if (!liveStructures.has(id)) { scene.remove(v.root); v.hpBar.dispose(); structureVisuals.delete(id); }
  }

  ui.renderHud(snap);
}

// Send input at server tick rate
let lastInputSend = 0;
function sendInput(nowMs: number) {
  if (!room || !currentSnapshot || currentSnapshot.phase !== 'playing') return;
  if (nowMs - lastInputSend < 1000 / CONFIG.game.match.tickRate) return;
  lastInputSend = nowMs;
  const move = readMove();
  seq++;
  const input: PlayerInput = {
    seq,
    moveX: move.x,
    moveZ: move.z,
    aimX,
    aimZ,
    attack: attacking,
    skills: [
      nowMs < skillPressUntil[0],
      nowMs < skillPressUntil[1],
      nowMs < skillPressUntil[2],
    ],
  };
  room.send('input', input);
}

let prev = performance.now() / 1000;
function frame() {
  requestAnimationFrame(frame);
  const now = performance.now() / 1000;
  const dt = Math.min(0.05, now - prev);
  prev = now;
  readAim();
  sendInput(now * 1000);

  // Local movement prediction
  const local = currentSnapshot?.heroes.find(h => h.id === localId);
  if (local && local.alive && currentSnapshot?.phase === 'playing') {
    const move = readMove();
    const speed = calcLocalSpeed(local.loadout);
    predX = Math.max(-33, Math.min(33, predX + move.x * speed * dt));
    predZ = Math.max(-7, Math.min(7, predZ + move.z * speed * dt));
    // Correct drift from server
    const corr = 1 - Math.exp(-12 * dt);
    predX += (local.x - predX) * corr;
    predZ += (local.z - predZ) * corr;
  }

  // Interpolate remote entities, rotate hero toward aim
  const lerpFactor = 1 - Math.exp(-14 * dt);
  const simNow = currentSnapshot?.time ?? now;
  for (const [id, v] of heroVisuals) {
    const h = v.root.userData.hero as HeroState | undefined;
    const tx = v.root.userData.tx as number;
    const tz = v.root.userData.tz as number;
    if (id === localId && local?.alive) {
      v.root.position.set(predX, 0, predZ);
    } else {
      v.root.position.x += (tx - v.root.position.x) * lerpFactor;
      v.root.position.z += (tz - v.root.position.z) * lerpFactor;
    }
    if (h) {
      if (h.alive) animateWeaponVisual(v, h, simNow, Math.atan2(h.aimX, h.aimZ));
      updateHeroRig(v, dt, h, simNow);
      vfx.updateTrail(id, v.weapon, h.loadout.weaponId, h.alive && v.swingAt >= 0);
      statusFor(v.root).update(simNow, h, performance.now() / 1000, v.body);
    }
    decayFlash(v.root, dt);
  }
  for (const v of creepVisuals.values()) decayFlash(v.root, dt);
  for (const v of structureVisuals.values()) decayFlash(v.root, dt);
  for (const v of creepVisuals.values()) {
    v.root.position.x += ((v.root.userData.tx as number) - v.root.position.x) * lerpFactor;
    v.root.position.z += ((v.root.userData.tz as number) - v.root.position.z) * lerpFactor;
  }

  // Smooth follow: the camera sits at a fixed offset from the local player and looks at them
  const followAlpha = 1 - Math.exp(-CAMERA_FOLLOW_SPEED * dt);
  cameraFocus.x += (predX - cameraFocus.x) * followAlpha;
  cameraFocus.z += (predZ - cameraFocus.z) * followAlpha;
  camera.position.copy(cameraFocus).add(CAMERA_OFFSET);
  camera.lookAt(cameraFocus);
  sun.target.position.copy(cameraFocus);
  sun.position.copy(cameraFocus).add(SUN_OFFSET);

  vfx.update(dt);
  renderer.render(scene, camera);
  void lastServerAt;
  void getWeapon;
}

ui.showLoadout();
frame();
loadHeroTemplates().finally(() => void connect());

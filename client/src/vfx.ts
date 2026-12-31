import * as THREE from 'three';
import { getSkill, type EffectEvent, type ProjectileState, type ZoneState } from '@lagunawars/shared';
import { ParticleSystem } from './particles';
import { WeaponTrail } from './trail';
import { elementPalette, skillByName, skillElement, type Element } from './skillFx';

type ZoneStyle = 'rise' | 'drift' | 'swirl' | 'bolts' | 'meteor' | 'fall' | 'wall' | 'trap' | 'ground';

const ZONE_STYLE: Record<number, ZoneStyle> = {
  21: 'meteor', 22: 'drift', 23: 'rise', 24: 'drift', 25: 'bolts',
  26: 'swirl', 27: 'trap', 28: 'trap', 29: 'wall', 30: 'fall',
};

interface Transient {
  obj: THREE.Object3D;
  born: number;
  life: number;
  update?: (t: number) => void;
}

interface ProjectileVisual {
  group: THREE.Group;
  element: Element;
  skillId?: number;
  x: number;
  z: number;
  vx: number;
  vz: number;
}

interface ZoneVisual {
  group: THREE.Group;
  style: ZoneStyle;
  element: Element;
  x: number;
  z: number;
  radius: number;
  ring: THREE.Mesh;
  meteor?: THREE.Mesh;
  delay?: number;
  detonateAt?: number;
  stormTimer: number;
}

function disposeObject(obj: THREE.Object3D) {
  obj.traverse(o => {
    const mesh = o as THREE.Mesh;
    if (!(o instanceof THREE.Sprite)) mesh.geometry?.dispose();
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const m of mats) {
      if (!m) continue;
      (m as THREE.MeshBasicMaterial).map?.dispose();
      m.dispose();
    }
  });
}

function randInDisc(radius: number): [number, number] {
  const a = Math.random() * Math.PI * 2;
  const d = Math.sqrt(Math.random()) * radius;
  return [Math.cos(a) * d, Math.sin(a) * d];
}

function buildProjectile(p: ProjectileState, element: Element): THREE.Group {
  const pal = elementPalette(element);
  const g = new THREE.Group();
  const glow = new THREE.MeshBasicMaterial({ color: pal.glow, transparent: true, opacity: 0.9, depthWrite: false });
  const core = new THREE.MeshBasicMaterial({ color: pal.core });
  const add = (geo: THREE.BufferGeometry, mat: THREE.Material) => {
    const m = new THREE.Mesh(geo, mat);
    g.add(m);
    return m;
  };

  if (p.skillId === 18) {
    add(new THREE.CylinderGeometry(0.34, 0.34, 0.06, 14), glow).rotation.x = Math.PI / 2;
    return g;
  }
  switch (element) {
    case 'fire':
      add(new THREE.SphereGeometry(0.24, 10, 8), glow);
      add(new THREE.SphereGeometry(0.13, 8, 6), core);
      break;
    case 'ice':
      add(new THREE.OctahedronGeometry(0.22), glow).scale.set(0.55, 0.55, 2.0);
      break;
    case 'lightning':
      add(new THREE.SphereGeometry(0.16, 8, 6), core);
      add(new THREE.SphereGeometry(0.3, 8, 6), glow);
      break;
    case 'poison':
      add(new THREE.SphereGeometry(0.2, 8, 6), glow);
      break;
    case 'void':
      add(new THREE.SphereGeometry(0.2, 10, 8), glow);
      add(new THREE.TorusGeometry(0.32, 0.03, 6, 16), core).rotation.x = Math.PI / 2;
      break;
    case 'light':
      add(new THREE.BoxGeometry(0.12, 0.12, 2.4), core);
      break;
    default: {
      add(new THREE.CylinderGeometry(0.03, 0.03, 1.0, 5), core).rotation.x = Math.PI / 2;
      const tip = add(new THREE.ConeGeometry(0.08, 0.22, 6), glow);
      tip.rotation.x = Math.PI / 2;
      tip.position.z = 0.6;
    }
  }
  return g;
}

function buildZone(z: ZoneState, style: ZoneStyle, element: Element): ZoneVisual {
  const pal = elementPalette(element);
  const group = new THREE.Group();
  group.position.set(z.x, 0, z.z);
  const disc = new THREE.Mesh(
    new THREE.CircleGeometry(z.radius, 32),
    new THREE.MeshBasicMaterial({ color: pal.glow, transparent: true, opacity: 0.16, side: THREE.DoubleSide, depthWrite: false }),
  );
  disc.rotation.x = -Math.PI / 2;
  disc.position.y = 0.04;
  const ring = new THREE.Mesh(
    new THREE.RingGeometry(z.radius * 0.96, z.radius, 48),
    new THREE.MeshBasicMaterial({ color: pal.glow, transparent: true, opacity: 0.7, side: THREE.DoubleSide, depthWrite: false }),
  );
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.05;
  group.add(disc, ring);

  const skill = getSkill(z.skillId);
  const visual: ZoneVisual = {
    group, style, element, x: z.x, z: z.z, radius: z.radius, ring,
    delay: skill?.delay, detonateAt: z.detonateAt, stormTimer: 0,
  };

  if (style === 'wall') {
    const wall = new THREE.Mesh(
      new THREE.BoxGeometry(z.radius * 2, 1.4, 0.5),
      new THREE.MeshStandardMaterial({ color: 0x8a6a46, roughness: 0.9 }),
    );
    wall.position.y = 0.7;
    wall.castShadow = true;
    group.add(wall);
  }
  if (style === 'trap') {
    for (let i = 0; i < 6; i++) {
      const [dx, dz] = randInDisc(z.radius * 0.8);
      const spike = new THREE.Mesh(
        new THREE.ConeGeometry(0.12, 0.3, 4),
        new THREE.MeshStandardMaterial({ color: 0x6b6f76, metalness: 0.6, roughness: 0.4 }),
      );
      spike.position.set(dx, 0.15, dz);
      spike.rotation.set((Math.random() - 0.5) * 0.8, Math.random() * 6, (Math.random() - 0.5) * 0.8);
      group.add(spike);
    }
  }
  if (style === 'meteor') {
    const meteor = new THREE.Mesh(
      new THREE.SphereGeometry(0.55, 12, 10),
      new THREE.MeshBasicMaterial({ color: pal.core }),
    );
    meteor.visible = false;
    group.add(meteor);
    visual.meteor = meteor;
  }
  return visual;
}

export class VfxManager {
  private scene: THREE.Scene;
  private transients: Transient[] = [];
  private seenEffects = new Set<string>();
  private particles: ParticleSystem;
  private trails = new Map<string, WeaponTrail>();
  private projectiles = new Map<string, ProjectileVisual>();
  private zones = new Map<string, ZoneVisual>();
  private simTime = 0;
  private lastNow = performance.now() / 1000;

  constructor(scene: THREE.Scene) {
    this.scene = scene;
    this.particles = new ParticleSystem(scene);
  }

  private add(obj: THREE.Object3D, life: number, update?: (t: number) => void) {
    this.scene.add(obj);
    this.transients.push({ obj, born: performance.now() / 1000, life, update });
  }

  private ring(x: number, z: number, radius: number, color: number, thickness = 0.16) {
    const m = new THREE.Mesh(
      new THREE.RingGeometry(Math.max(0.05, radius - thickness), radius, 28),
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.9, side: THREE.DoubleSide, depthWrite: false }),
    );
    m.rotation.x = -Math.PI / 2;
    m.position.set(x, 0.08, z);
    return m;
  }

  private sparks(x: number, z: number, color: number, count = 8, speed = 3.5) {
    this.particles.emit(x, 0.9, z, color, count * 2, speed, 0.45);
  }

  /** Quick spark spray where a unit was hit. */
  hitSpark(x: number, z: number, color: number) {
    this.sparks(x, z, color, 6, 2.6);
  }

  /** Floating damage number that rises and fades above a unit. */
  damageNumber(x: number, y: number, z: number, amount: number, color: number) {
    const canvas = document.createElement('canvas');
    canvas.width = 160;
    canvas.height = 72;
    const ctx = canvas.getContext('2d')!;
    const label = String(Math.round(amount));
    ctx.font = 'bold 40px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 6;
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.85)';
    ctx.strokeText(label, 80, 36);
    ctx.fillStyle = '#' + color.toString(16).padStart(6, '0');
    ctx.fillText(label, 80, 36);
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    const material = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false });
    const sprite = new THREE.Sprite(material);
    sprite.scale.set(1.5, 0.675, 1);
    sprite.position.set(x + (Math.random() - 0.5) * 0.6, y, z);
    sprite.renderOrder = 20;
    this.add(sprite, 0.9, t => {
      sprite.position.y = y + t * 1.1;
      material.opacity = 1 - t * t;
    });
  }

  updateTrail(id: string, weapon: THREE.Object3D, weaponId: string, swinging: boolean) {
    let trail = this.trails.get(id);
    if (!trail) {
      trail = new WeaponTrail(this.scene, weaponId);
      this.trails.set(id, trail);
    }
    trail.update(weapon, weaponId, swinging, performance.now() / 1000);
  }

  removeTrail(id: string) {
    const trail = this.trails.get(id);
    if (!trail) return;
    trail.dispose(this.scene);
    this.trails.delete(id);
  }

  private ringBurst(x: number, z: number, radius: number, color: number) {
    const r = this.ring(x, z, 0.3, color, 0.25);
    this.add(r, 0.5, t => {
      r.scale.setScalar(Math.max(0.1, 0.3 + (radius / 0.3) * t));
      (r.material as THREE.MeshBasicMaterial).opacity = Math.max(0, 0.9 - t * 1.8);
    });
  }

  private text(x: number, z: number, text: string, color: number, y = 2.9) {
    const canvas = document.createElement('canvas');
    canvas.width = 320;
    canvas.height = 64;
    const ctx = canvas.getContext('2d')!;
    ctx.font = 'bold 28px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#' + color.toString(16).padStart(6, '0');
    ctx.shadowColor = '#000';
    ctx.shadowBlur = 6;
    ctx.fillText(text, 160, 32);
    const tex = new THREE.CanvasTexture(canvas);
    const material = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false });
    const sprite = new THREE.Sprite(material);
    sprite.scale.set(3.6, 0.72, 1);
    sprite.position.set(x, y, z);
    this.add(sprite, 0.9, t => {
      sprite.position.y = y + t * 1.4;
      material.opacity = 1 - t * t;
    });
  }

  /** Element-colored burst where a projectile or zone ends. */
  private impact(element: Element, x: number, z: number, radius: number) {
    const pal = elementPalette(element);
    this.particles.emit(x, 0.8, z, pal.particle, 18, 3.4, 0.55);
    this.ringBurst(x, z, Math.max(0.6, radius), pal.glow);
  }

  private lightningBolt(x1: number, y1: number, z1: number, x2: number, y2: number, z2: number, color: number, life: number) {
    const points: THREE.Vector3[] = [];
    for (let i = 0; i <= 6; i++) {
      const t = i / 6;
      const jitter = i === 0 || i === 6 ? 0 : 0.35;
      points.push(new THREE.Vector3(
        x1 + (x2 - x1) * t + (Math.random() - 0.5) * jitter,
        y1 + (y2 - y1) * t + (Math.random() - 0.5) * jitter,
        z1 + (z2 - z1) * t + (Math.random() - 0.5) * jitter,
      ));
    }
    const line = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints(points),
      new THREE.LineBasicMaterial({ color, transparent: true, opacity: 1, blending: THREE.AdditiveBlending, depthWrite: false }),
    );
    this.add(line, life, t => {
      (line.material as THREE.LineBasicMaterial).opacity = 1 - t;
    });
  }

  playEffect(e: EffectEvent) {
    if (this.seenEffects.has(e.id)) return;
    this.seenEffects.add(e.id);
    if (this.seenEffects.size > 500) {
      const arr = [...this.seenEffects];
      this.seenEffects = new Set(arr.slice(-200));
    }
    const color = e.color ?? 0xffffff;
    const radius = e.radius ?? 1.2;

    switch (e.kind) {
      case 'slash': {
        const arc = new THREE.Mesh(
          new THREE.RingGeometry(radius * 0.45, radius, 18, 1, -Math.PI / 3, (2 * Math.PI) / 3),
          new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.85, side: THREE.DoubleSide, depthWrite: false }),
        );
        arc.rotation.x = -Math.PI / 2;
        arc.position.set(e.x, 0.9, e.z);
        this.add(arc, 0.22, t => {
          arc.scale.setScalar(0.8 + t * 1.4);
          (arc.material as THREE.MeshBasicMaterial).opacity = Math.max(0, 0.85 - t * 3.5);
        });
        this.sparks(e.x, e.z, color, 5, 2.2);
        break;
      }
      case 'hit':
        this.sparks(e.x, e.z, color, 4, 2);
        break;
      case 'burst': {
        this.ringBurst(e.x, e.z, radius, color);
        const disc = new THREE.Mesh(
          new THREE.CircleGeometry(radius, 24),
          new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.28, side: THREE.DoubleSide, depthWrite: false }),
        );
        disc.rotation.x = -Math.PI / 2;
        disc.position.set(e.x, 0.06, e.z);
        this.add(disc, 0.45, t => { (disc.material as THREE.MeshBasicMaterial).opacity = Math.max(0, 0.28 - t * 0.7); });
        this.sparks(e.x, e.z, color, 10, radius * 1.4);
        if (e.text) this.text(e.x, e.z, e.text, color);
        break;
      }
      case 'heal': {
        const r = this.ring(e.x, e.z, radius * 0.8, 0x66ff99, 0.2);
        this.add(r, 0.6, t => {
          r.position.y = 0.1 + t * 1.6;
          (r.material as THREE.MeshBasicMaterial).opacity = Math.max(0, 0.9 - t * 1.5);
        });
        this.particles.emit(e.x, 0.6, e.z, 0x66ff99, 10, 1.6, 0.7);
        break;
      }
      case 'death': {
        const r = this.ring(e.x, e.z, 0.4, color, 0.4);
        this.add(r, 0.7, t => {
          r.scale.setScalar(0.4 + t * radius * 2.2);
          (r.material as THREE.MeshBasicMaterial).opacity = Math.max(0, 0.9 - t * 1.3);
        });
        this.sparks(e.x, e.z, color, 14, 4.5);
        if (e.text) this.text(e.x, e.z, `${e.text} DOWN`, 0xffcccc);
        break;
      }
      case 'skill': {
        const def = skillByName(e.text);
        const element: Element = def ? skillElement(def.id) : 'steel';
        const pal = elementPalette(element);
        this.ringBurst(e.x, e.z, 1.1, pal.glow);
        this.particles.emit(e.x, 1.0, e.z, pal.particle, 14, 3, 0.5);
        if (e.text) this.text(e.x, e.z, e.text.toUpperCase(), pal.glow, 3.1);
        break;
      }
      case 'projectile':
        break;
    }
  }

  sync(projectiles: ProjectileState[], zones: ZoneState[], simTime: number) {
    this.simTime = simTime;

    const liveP = new Set<string>();
    for (const p of projectiles) {
      liveP.add(p.id);
      const element: Element = p.skillId !== undefined ? skillElement(p.skillId) : 'steel';
      let v = this.projectiles.get(p.id);
      if (!v) {
        const group = buildProjectile(p, element);
        this.scene.add(group);
        v = { group, element, skillId: p.skillId, x: p.x, z: p.z, vx: p.vx, vz: p.vz };
        this.projectiles.set(p.id, v);
      }
      v.x = p.x;
      v.z = p.z;
      v.vx = p.vx;
      v.vz = p.vz;
      v.group.position.set(p.x, 0.95, p.z);
      if (v.skillId !== 18) v.group.lookAt(p.x + p.vx, 0.95, p.z + p.vz);
    }
    for (const [id, v] of this.projectiles) {
      if (liveP.has(id)) continue;
      this.impact(v.element, v.x, v.z, 0.7);
      this.scene.remove(v.group);
      disposeObject(v.group);
      this.projectiles.delete(id);
    }

    const liveZ = new Set<string>();
    for (const z of zones) {
      liveZ.add(z.id);
      if (this.zones.has(z.id)) continue;
      const style = ZONE_STYLE[z.skillId] ?? (z.kind === 'heal' ? 'drift' : z.kind === 'delayed' ? 'fall' : 'rise');
      const element = skillElement(z.skillId);
      const visual = buildZone(z, style, element);
      this.scene.add(visual.group);
      this.zones.set(z.id, visual);
    }
    for (const [id, v] of this.zones) {
      if (liveZ.has(id)) continue;
      this.impact(v.element, v.x, v.z, v.radius);
      if (v.style === 'meteor') this.craterAt(v.x, v.z, v.radius);
      this.scene.remove(v.group);
      disposeObject(v.group);
      this.zones.delete(id);
    }
  }

  private craterAt(x: number, z: number, radius: number) {
    const crater = new THREE.Mesh(
      new THREE.CircleGeometry(radius, 28),
      new THREE.MeshBasicMaterial({ color: 0x1a0d08, transparent: true, opacity: 0.6, depthWrite: false }),
    );
    crater.rotation.x = -Math.PI / 2;
    crater.position.set(x, 0.03, z);
    this.add(crater, 2.5, t => { (crater.material as THREE.MeshBasicMaterial).opacity = 0.6 * (1 - t); });
  }

  private updateProjectile(v: ProjectileVisual, dt: number) {
    const pal = elementPalette(v.element);
    const x = v.x, z = v.z;
    switch (v.element) {
      case 'fire':
        for (let i = 0; i < 2; i++) this.particles.spawn({ x: x + (Math.random() - 0.5) * 0.3, y: 0.9, z: z + (Math.random() - 0.5) * 0.3, vx: 0, vy: 1.6 + Math.random(), vz: 0, color: pal.particle, life: 0.35, gravity: 0.3 });
        break;
      case 'ice':
        this.particles.spawn({ x: x + (Math.random() - 0.5) * 0.2, y: 0.95, z: z + (Math.random() - 0.5) * 0.2, vx: 0, vy: 0.3, vz: 0, color: pal.particle, life: 0.4, gravity: 0.2 });
        break;
      case 'poison':
        this.particles.spawn({ x, y: 0.9, z, vx: 0, vy: 0, vz: 0, color: pal.particle, life: 0.5, gravity: 1 });
        break;
      case 'lightning':
        this.particles.spawn({ x: x + (Math.random() - 0.5) * 0.4, y: 0.95, z: z + (Math.random() - 0.5) * 0.4, vx: (Math.random() - 0.5) * 2, vy: (Math.random() - 0.5) * 2, vz: (Math.random() - 0.5) * 2, color: pal.particle, life: 0.2, gravity: 0.5 });
        break;
      case 'void':
        this.particles.spawn({ x: x + (Math.random() - 0.5) * 0.3, y: 0.95, z: z + (Math.random() - 0.5) * 0.3, vx: 0, vy: 0.2, vz: 0, color: pal.particle, life: 0.45, gravity: 0 });
        break;
      default:
        this.particles.spawn({ x, y: 0.9, z, vx: 0, vy: 0.2, vz: 0, color: pal.particle, life: 0.25, gravity: 0.2 });
    }
    if (v.skillId === 18) v.group.rotation.y += dt * 14;
  }

  private updateZone(v: ZoneVisual, dt: number, now: number) {
    const pal = elementPalette(v.element);
    const R = v.radius;
    const delayed = v.detonateAt !== undefined && v.delay !== undefined;
    if (delayed) (v.ring.material as THREE.MeshBasicMaterial).opacity = 0.45 + 0.3 * Math.sin(now * 6);

    switch (v.style) {
      case 'rise':
        for (let i = 0; i < 3; i++) {
          const [dx, dz] = randInDisc(R);
          this.particles.spawn({ x: v.x + dx, y: 0.2, z: v.z + dz, vx: (Math.random() - 0.5) * 0.3, vy: 1.6 + Math.random() * 1.2, vz: (Math.random() - 0.5) * 0.3, color: pal.particle, life: 0.6, gravity: 0.3 });
        }
        break;
      case 'drift':
        for (let i = 0; i < 2; i++) {
          const [dx, dz] = randInDisc(R);
          this.particles.spawn({ x: v.x + dx, y: 0.4 + Math.random() * 1.2, z: v.z + dz, vx: (Math.random() - 0.5) * 0.4, vy: 0.2 + Math.random() * 0.3, vz: (Math.random() - 0.5) * 0.4, color: pal.particle, life: 1.4, gravity: 0 });
        }
        break;
      case 'swirl':
        for (let i = 0; i < 4; i++) {
          const a = Math.random() * Math.PI * 2;
          const c = Math.cos(a), s = Math.sin(a);
          this.particles.spawn({
            x: v.x + c * R, y: 1 + Math.random() * 0.6, z: v.z + s * R,
            vx: -c * 2.2 - s * 1.4, vy: 0, vz: -s * 2.2 + c * 1.4,
            color: pal.particle, life: 0.9, gravity: 0,
          });
        }
        break;
      case 'fall':
        if (delayed) {
          for (let i = 0; i < 3; i++) {
            const [dx, dz] = randInDisc(R);
            this.particles.spawn({ x: v.x + dx, y: 7 + Math.random() * 2, z: v.z + dz, vx: 0, vy: -12, vz: 0, color: pal.particle, life: 0.5, gravity: 0 });
          }
        }
        break;
      case 'bolts':
        v.stormTimer -= dt;
        if (v.stormTimer <= 0) {
          v.stormTimer = 0.35 + Math.random() * 0.3;
          const [dx, dz] = randInDisc(R);
          this.lightningBolt(v.x + dx, 10, v.z + dz, v.x + dx + (Math.random() - 0.5), 0.1, v.z + dz + (Math.random() - 0.5), pal.glow, 0.2);
          this.particles.emit(v.x + dx, 0.3, v.z + dz, pal.particle, 6, 2, 0.3);
        }
        break;
      case 'meteor':
        if (v.meteor && delayed && v.delay && v.detonateAt !== undefined) {
          const p = Math.min(1, Math.max(0, 1 - (v.detonateAt - this.simTime) / v.delay));
          v.meteor.visible = p < 1;
          const y = 12 * (1 - p) + 0.6;
          v.meteor.position.set(0, y, 0);
          for (let i = 0; i < 3; i++) {
            this.particles.spawn({ x: v.x + (Math.random() - 0.5) * 0.4, y, z: v.z + (Math.random() - 0.5) * 0.4, vx: 0, vy: 1 + Math.random(), vz: 0, color: pal.particle, life: 0.4, gravity: 0.2 });
          }
        }
        break;
      default:
        break;
    }
  }

  update(dt: number) {
    const now = performance.now() / 1000;
    for (let i = this.transients.length - 1; i >= 0; i--) {
      const t = this.transients[i];
      const age = (now - t.born) / t.life;
      if (age >= 1) {
        this.scene.remove(t.obj);
        disposeObject(t.obj);
        this.transients.splice(i, 1);
      } else if (t.update) {
        t.update(age);
      }
    }
    for (const v of this.projectiles.values()) this.updateProjectile(v, dt);
    for (const v of this.zones.values()) this.updateZone(v, dt, now);
    this.particles.update(dt);
    this.lastNow = now;
  }
}

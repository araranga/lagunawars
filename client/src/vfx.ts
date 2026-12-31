import * as THREE from 'three';
import type { EffectEvent, ProjectileState, ZoneState } from '@lagunawars/shared';

interface Transient {
  obj: THREE.Object3D;
  born: number;
  life: number;
  update?: (t: number) => void;
}

export class VfxManager {
  private scene: THREE.Scene;
  private transients: Transient[] = [];
  private seenEffects = new Set<string>();
  private projectileMeshes = new Map<string, THREE.Mesh>();
  private zoneMeshes = new Map<string, THREE.Mesh>();

  constructor(scene: THREE.Scene) {
    this.scene = scene;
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
    const group = new THREE.Group();
    group.position.set(x, 0.9, z);
    const mat = new THREE.MeshBasicMaterial({ color, transparent: true });
    const geo = new THREE.BoxGeometry(0.08, 0.08, 0.22);
    const dirs: Array<{ vx: number; vy: number; vz: number; mesh: THREE.Mesh }> = [];
    for (let i = 0; i < count; i++) {
      const mesh = new THREE.Mesh(geo, mat);
      group.add(mesh);
      const a = (i / count) * Math.PI * 2 + Math.random() * 0.4;
      const s = speed * (0.5 + Math.random() * 0.7);
      dirs.push({ vx: Math.cos(a) * s, vy: 1 + Math.random() * 2.5, vz: Math.sin(a) * s, mesh });
    }
    this.add(group, 0.45, t => {
      for (const d of dirs) {
        d.mesh.position.set(d.vx * t, d.vy * t - 4 * t * t, d.vz * t);
        d.mesh.rotation.y = Math.atan2(d.vx, d.vz);
      }
      group.scale.setScalar(Math.max(0.01, 1 - t * 1.4));
    });
  }

  private text(x: number, z: number, text: string, color: number) {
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
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false }));
    sprite.scale.set(3.6, 0.72, 1);
    sprite.position.set(x, 2.9, z);
    this.add(sprite, 0.9, t => { sprite.position.y = 2.9 + t * 1.4; });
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
        const r = this.ring(e.x, e.z, 0.3, color, 0.25);
        this.add(r, 0.5, t => {
          const s = 0.3 + (radius / 0.3) * t;
          r.scale.setScalar(Math.max(0.1, s));
          (r.material as THREE.MeshBasicMaterial).opacity = Math.max(0, 0.9 - t * 1.8);
        });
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
        const r = this.ring(e.x, e.z, 1.2, color, 0.18);
        this.add(r, 0.35, t => {
          r.scale.setScalar(1 + t * 0.8);
          (r.material as THREE.MeshBasicMaterial).opacity = Math.max(0, 0.8 - t * 2.2);
        });
        if (e.text) this.text(e.x, e.z, e.text.toUpperCase(), color);
        break;
      }
      case 'projectile':
        break;
    }
  }

  sync(projectiles: ProjectileState[], zones: ZoneState[]) {
    const liveP = new Set<string>();
    for (const p of projectiles) {
      liveP.add(p.id);
      let m = this.projectileMeshes.get(p.id);
      if (!m) {
        const geo = p.shape === 'line'
          ? new THREE.BoxGeometry(0.18, 0.18, 1.1)
          : new THREE.SphereGeometry(p.radius + 0.08, 8, 6);
        m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: p.color ?? 0xffffff }));
        this.scene.add(m);
        this.projectileMeshes.set(p.id, m);
      }
      m.position.set(p.x, 0.95, p.z);
      m.rotation.y = Math.atan2(p.vx, p.vz);
    }
    for (const [id, m] of this.projectileMeshes) {
      if (!liveP.has(id)) { this.scene.remove(m); m.geometry.dispose(); this.projectileMeshes.delete(id); }
    }

    const liveZ = new Set<string>();
    for (const z of zones) {
      liveZ.add(z.id);
      let m = this.zoneMeshes.get(z.id);
      if (!m) {
        m = this.ring(z.x, z.z, z.radius, z.color ?? 0xff5577, Math.min(0.6, z.radius * 0.25));
        const fill = new THREE.Mesh(
          new THREE.CircleGeometry(z.radius, 24),
          new THREE.MeshBasicMaterial({ color: z.color ?? 0xff5577, transparent: true, opacity: 0.16, side: THREE.DoubleSide, depthWrite: false }),
        );
        fill.rotation.x = -Math.PI / 2;
        m.add(fill);
        this.scene.add(m);
        this.zoneMeshes.set(z.id, m);
      }
      (m.material as THREE.MeshBasicMaterial).opacity = z.kind === 'delayed' ? 0.4 + 0.4 * Math.sin(performance.now() / 100) : 0.8;
    }
    for (const [id, m] of this.zoneMeshes) {
      if (!liveZ.has(id)) { this.scene.remove(m); m.geometry.dispose(); this.zoneMeshes.delete(id); }
    }
  }

  update() {
    const now = performance.now() / 1000;
    for (let i = this.transients.length - 1; i >= 0; i--) {
      const t = this.transients[i];
      const age = (now - t.born) / t.life;
      if (age >= 1) {
        this.scene.remove(t.obj);
        this.transients.splice(i, 1);
      } else if (t.update) {
        t.update(age);
      }
    }
  }
}

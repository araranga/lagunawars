import * as THREE from 'three';

interface Particle {
  life: number;
  age: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  g: number;
  r: number;
  gr: number;
  b: number;
  ground: boolean;
}

export interface SpawnOptions {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  color: number;
  life?: number;
  gravity?: number;
}

/** Pooled additive point sprites for sparks, trails and bursts. Fades to black, so additive blending hides it. */
export class ParticleSystem {
  private parts: Particle[];
  private positions: Float32Array;
  private colors: Float32Array;
  private geometry = new THREE.BufferGeometry();
  private cursor = 0;

  constructor(scene: THREE.Scene, capacity = 2000) {
    this.parts = Array.from({ length: capacity }, () => ({
      life: 0, age: 1, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, g: 1, r: 0, gr: 0, b: 0, ground: true,
    }));
    this.positions = new Float32Array(capacity * 3);
    this.colors = new Float32Array(capacity * 3);
    this.geometry.setAttribute('position', new THREE.BufferAttribute(this.positions, 3));
    this.geometry.setAttribute('color', new THREE.BufferAttribute(this.colors, 3));
    const material = new THREE.PointsMaterial({
      size: 0.2,
      vertexColors: true,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const points = new THREE.Points(this.geometry, material);
    points.frustumCulled = false;
    scene.add(points);
  }

  spawn(o: SpawnOptions) {
    const c = new THREE.Color(o.color);
    const p = this.parts[this.cursor];
    this.cursor = (this.cursor + 1) % this.parts.length;
    p.life = o.life ?? 0.5;
    p.age = 0;
    p.x = o.x;
    p.y = o.y;
    p.z = o.z;
    p.vx = o.vx;
    p.vy = o.vy;
    p.vz = o.vz;
    p.g = o.gravity ?? 1;
    p.r = c.r;
    p.gr = c.g;
    p.b = c.b;
    p.ground = true;
  }

  /** Radial burst of particles around a point. */
  emit(x: number, y: number, z: number, color: number, count: number, speed: number, life = 0.5) {
    for (let i = 0; i < count; i++) {
      const angle = Math.random() * Math.PI * 2;
      const s = speed * (0.4 + Math.random() * 0.8);
      this.spawn({
        x, y, z,
        vx: Math.cos(angle) * s,
        vy: 1 + Math.random() * speed * 0.6,
        vz: Math.sin(angle) * s,
        color,
        life: life * (0.7 + Math.random() * 0.6),
      });
    }
  }

  update(dt: number) {
    for (let i = 0; i < this.parts.length; i++) {
      const p = this.parts[i];
      if (p.age < p.life) {
        p.age += dt;
        p.vy -= 7 * p.g * dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.z += p.vz * dt;
        if (p.ground && p.y < 0.02) {
          p.y = 0.02;
          p.vy *= -0.3;
          p.vx *= 0.6;
          p.vz *= 0.6;
        }
      }
      const alive = p.age < p.life;
      const fade = alive ? 1 - p.age / p.life : 0;
      const k = i * 3;
      this.positions[k] = alive ? p.x : 0;
      this.positions[k + 1] = alive ? p.y : -100;
      this.positions[k + 2] = alive ? p.z : 0;
      this.colors[k] = p.r * fade;
      this.colors[k + 1] = p.gr * fade;
      this.colors[k + 2] = p.b * fade;
    }
    (this.geometry.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
    (this.geometry.getAttribute('color') as THREE.BufferAttribute).needsUpdate = true;
  }
}

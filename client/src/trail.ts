import * as THREE from 'three';

/** Blade length per melee weapon, in weapon-local meters. Ranged weapons have no trail. */
const REACH: Record<string, number> = {
  sword: 1.45,
  greatsword: 2.1,
  war_hammer: 1.6,
  dual_axes: 1.0,
  sword_shield: 1.1,
  daggers: 0.7,
  spear: 2.8,
};
const COLOR: Record<string, number> = {
  greatsword: 0xcfe6ff,
  war_hammer: 0xd9c8a0,
  dual_axes: 0xf0f0f0,
  sword_shield: 0xffe9b0,
  daggers: 0xfff1c0,
  spear: 0xdff3ff,
};
const DEFAULT_COLOR = 0xeaf6ff;
const MAX_AGE = 0.22;
const MAX_SAMPLES = 16;

interface Sample {
  root: THREE.Vector3;
  tip: THREE.Vector3;
  t: number;
}

/** Ribbon that follows the weapon tip during a swing, fading out over MAX_AGE seconds. */
export class WeaponTrail {
  private samples: Sample[] = [];
  private geometry = new THREE.BufferGeometry();
  private positions = new Float32Array(MAX_SAMPLES * 6 * 3);
  private colors = new Float32Array(MAX_SAMPLES * 6 * 3);
  private mesh: THREE.Mesh;
  private baseColor: THREE.Color;

  constructor(scene: THREE.Scene, weaponId: string) {
    this.baseColor = new THREE.Color(COLOR[weaponId] ?? DEFAULT_COLOR);
    this.geometry.setAttribute('position', new THREE.BufferAttribute(this.positions, 3));
    this.geometry.setAttribute('color', new THREE.BufferAttribute(this.colors, 3));
    this.geometry.setDrawRange(0, 0);
    this.mesh = new THREE.Mesh(
      this.geometry,
      new THREE.MeshBasicMaterial({
        vertexColors: true,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
      }),
    );
    this.mesh.frustumCulled = false;
    scene.add(this.mesh);
  }

  update(weapon: THREE.Object3D, weaponId: string, swinging: boolean, now: number) {
    const reach = REACH[weaponId];
    if (swinging && reach) {
      weapon.updateWorldMatrix(true, false);
      this.samples.push({
        root: weapon.localToWorld(new THREE.Vector3(0, reach * 0.3, 0)),
        tip: weapon.localToWorld(new THREE.Vector3(0, reach, 0)),
        t: now,
      });
      if (this.samples.length > MAX_SAMPLES) this.samples.shift();
    }
    this.samples = this.samples.filter(s => now - s.t < MAX_AGE);
    this.rebuild(now);
  }

  private rebuild(now: number) {
    let v = 0;
    const put = (p: THREE.Vector3, fade: number) => {
      const k = v * 3;
      this.positions[k] = p.x;
      this.positions[k + 1] = p.y;
      this.positions[k + 2] = p.z;
      this.colors[k] = this.baseColor.r * fade;
      this.colors[k + 1] = this.baseColor.g * fade;
      this.colors[k + 2] = this.baseColor.b * fade;
      v++;
    };
    for (let i = 0; i + 1 < this.samples.length; i++) {
      const a = this.samples[i];
      const b = this.samples[i + 1];
      const fa = Math.max(0, 1 - (now - a.t) / MAX_AGE);
      const fb = Math.max(0, 1 - (now - b.t) / MAX_AGE);
      put(a.root, fa);
      put(a.tip, fa);
      put(b.root, fb);
      put(a.tip, fa);
      put(b.tip, fb);
      put(b.root, fb);
    }
    this.geometry.setDrawRange(0, v);
    (this.geometry.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
    (this.geometry.getAttribute('color') as THREE.BufferAttribute).needsUpdate = true;
  }

  dispose(scene: THREE.Scene) {
    scene.remove(this.mesh);
    this.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }
}

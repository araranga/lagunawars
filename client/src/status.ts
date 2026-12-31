import * as THREE from 'three';
import type { HeroState } from '@lagunawars/shared';

/** Status visuals driven by snapshot fields: stun stars, slow ring, shield dome, stealth fade. */
export class StatusFx {
  private stars: THREE.Mesh[] = [];
  private slowRing: THREE.Mesh;
  private dome: THREE.Mesh;
  private stealthOn = false;

  constructor(root: THREE.Object3D) {
    const starMat = new THREE.MeshBasicMaterial({ color: 0xffe066 });
    for (let i = 0; i < 3; i++) {
      const star = new THREE.Mesh(new THREE.OctahedronGeometry(0.12), starMat);
      star.visible = false;
      root.add(star);
      this.stars.push(star);
    }

    this.slowRing = new THREE.Mesh(
      new THREE.RingGeometry(0.55, 0.7, 28),
      new THREE.MeshBasicMaterial({ color: 0x7fd4ff, transparent: true, opacity: 0.8, side: THREE.DoubleSide, depthWrite: false }),
    );
    this.slowRing.rotation.x = -Math.PI / 2;
    this.slowRing.position.y = 0.06;
    this.slowRing.visible = false;
    root.add(this.slowRing);

    this.dome = new THREE.Mesh(
      new THREE.SphereGeometry(1.15, 18, 12),
      new THREE.MeshBasicMaterial({ color: 0xffe27a, transparent: true, opacity: 0.2, depthWrite: false }),
    );
    this.dome.position.y = 1.0;
    this.dome.visible = false;
    root.add(this.dome);
  }

  update(simNow: number, h: HeroState, t: number, body: THREE.Object3D) {
    const stunned = simNow < h.stunnedUntil;
    this.stars.forEach((star, i) => {
      star.visible = stunned;
      if (!stunned) return;
      const a = t * 4 + (i * Math.PI * 2) / 3;
      star.position.set(Math.cos(a) * 0.45, 2.45, Math.sin(a) * 0.45);
      star.rotation.y = t * 5;
    });

    const slowed = simNow < h.slowedUntil;
    this.slowRing.visible = slowed;
    if (slowed) (this.slowRing.material as THREE.MeshBasicMaterial).opacity = 0.55 + 0.25 * Math.sin(t * 6);

    const shielded = h.shield > 0;
    this.dome.visible = shielded;
    if (shielded) (this.dome.material as THREE.MeshBasicMaterial).opacity = 0.18 + 0.06 * Math.sin(t * 4);

    const stealth = simNow < h.stealthUntil;
    if (stealth !== this.stealthOn) {
      this.stealthOn = stealth;
      body.traverse(o => {
        const mesh = o as THREE.Mesh;
        if (!mesh.isMesh) return;
        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        for (const m of mats) {
          m.transparent = stealth || m.transparent;
          m.opacity = stealth ? 0.3 : 1;
          m.needsUpdate = true;
        }
      });
    }
  }
}

export function statusFor(root: THREE.Object3D): StatusFx {
  if (!root.userData.status) root.userData.status = new StatusFx(root);
  return root.userData.status as StatusFx;
}

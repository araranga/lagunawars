import * as THREE from 'three';
import type { Team } from '@lagunawars/shared';

const W = 240;
const H = 40;
const PAD = 4;
const TEAM_HEX: Record<Team, string> = { blue: '#3b82f6', red: '#ef4444' };

/** Camera-facing HP bar drawn on a canvas texture. Redraws only when the value changes. */
export class HpBar {
  readonly sprite: THREE.Sprite;
  private canvas = document.createElement('canvas');
  private ctx: CanvasRenderingContext2D;
  private texture: THREE.CanvasTexture;
  private team: Team;
  private lastKey = '';

  constructor(team: Team, width: number, y: number) {
    this.team = team;
    this.canvas.width = W;
    this.canvas.height = H;
    this.ctx = this.canvas.getContext('2d')!;
    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    const material = new THREE.SpriteMaterial({ map: this.texture, transparent: true, depthTest: false });
    this.sprite = new THREE.Sprite(material);
    this.sprite.scale.set(width, (width * H) / W, 1);
    this.sprite.position.y = y;
    this.sprite.renderOrder = 10;
    this.set(1);
  }

  set(ratio: number, shieldRatio = 0) {
    const hp = clamp01(ratio);
    const shield = clamp01(shieldRatio);
    const key = `${Math.round(hp * 200)}:${Math.round(shield * 200)}`;
    if (key === this.lastKey) return;
    this.lastKey = key;

    const ctx = this.ctx;
    const innerW = W - PAD * 2;
    const innerH = H - PAD * 2;
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = 'rgba(6, 10, 16, 0.9)';
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = '#1d2836';
    ctx.fillRect(PAD, PAD, innerW, innerH);
    ctx.fillStyle = TEAM_HEX[this.team];
    ctx.fillRect(PAD, PAD, innerW * hp, innerH);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.22)';
    ctx.fillRect(PAD, PAD, innerW * hp, innerH * 0.35);
    if (shield > 0) {
      const end = Math.min(1, hp + shield);
      ctx.fillStyle = '#ffe066';
      ctx.fillRect(PAD + innerW * hp, PAD, innerW * (end - hp), innerH);
    }
    ctx.strokeStyle = '#000';
    ctx.lineWidth = 3;
    ctx.strokeRect(1.5, 1.5, W - 3, H - 3);
    this.texture.needsUpdate = true;
  }

  dispose() {
    this.texture.dispose();
    (this.sprite.material as THREE.SpriteMaterial).dispose();
  }
}

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

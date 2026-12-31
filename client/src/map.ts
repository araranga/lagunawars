import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export interface MapOptions {
  laneLen: number;
  laneWidth: number;
  bases: Array<{ x: number; color: number }>;
}

const TILE_UNITS = 4;

function mulberry32(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function makeStoneCanvas(): HTMLCanvasElement {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const rnd = mulberry32(7);
  ctx.fillStyle = '#34383f';
  ctx.fillRect(0, 0, size, size);
  const rows = 4;
  const rowH = size / rows;
  for (let r = 0; r < rows; r++) {
    let x = -rnd() * 96;
    while (x < size) {
      const w = 64 + rnd() * 56;
      const y = r * rowH;
      const shade = 98 + rnd() * 52;
      ctx.fillStyle = `rgb(${shade}, ${shade + 3}, ${shade + 7})`;
      ctx.fillRect(x + 3, y + 3, w - 6, rowH - 6);
      for (let k = 0; k < 14; k++) {
        ctx.fillStyle = `rgba(0, 0, 0, ${rnd() * 0.28})`;
        ctx.fillRect(x + 3 + rnd() * (w - 6), y + 3 + rnd() * (rowH - 6), 2 + rnd() * 3, 2 + rnd() * 3);
      }
      x += w;
    }
  }
  return canvas;
}

function makeGrassCanvas(): HTMLCanvasElement {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const rnd = mulberry32(42);
  ctx.fillStyle = '#2e5530';
  ctx.fillRect(0, 0, size, size);
  for (let i = 0; i < 2400; i++) {
    const hue = 96 + rnd() * 30;
    const light = 16 + rnd() * 20;
    ctx.fillStyle = `hsla(${hue}, ${32 + rnd() * 22}%, ${light}%, 0.9)`;
    ctx.fillRect(rnd() * size, rnd() * size, 1.4, 3 + rnd() * 3);
  }
  return canvas;
}

function tiledTexture(canvas: HTMLCanvasElement, repeatX: number, repeatY: number): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

function rockGeometry(rnd: () => number): THREE.BufferGeometry {
  const geo = new THREE.IcosahedronGeometry(1, 0);
  const pos = geo.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const k = 0.8 + rnd() * 0.4;
    pos.setXYZ(i, pos.getX(i) * k, pos.getY(i) * k * 0.8, pos.getZ(i) * k);
  }
  geo.computeVertexNormals();
  return geo;
}

function treeCanopyGeometry(): THREE.BufferGeometry {
  const low = new THREE.ConeGeometry(0.95, 2.1, 7);
  low.translate(0, 2.0, 0);
  const high = new THREE.ConeGeometry(0.62, 1.7, 7);
  high.translate(0, 3.1, 0);
  return mergeGeometries([low, high])!;
}

/** Procedural stone lane, grass field, stone curbs, instanced rocks and trees, and base pads. */
export function buildArenaMap(scene: THREE.Scene, opts: MapOptions) {
  const { laneLen, laneWidth, bases } = opts;
  const groundW = laneLen + 30;
  const groundH = laneWidth + 30;
  const stoneCanvas = makeStoneCanvas();
  const grassCanvas = makeGrassCanvas();

  const grass = new THREE.Mesh(
    new THREE.PlaneGeometry(groundW, groundH),
    new THREE.MeshStandardMaterial({
      map: tiledTexture(grassCanvas, groundW / (TILE_UNITS * 2), groundH / (TILE_UNITS * 2)),
      roughness: 1,
    }),
  );
  grass.rotation.x = -Math.PI / 2;
  grass.receiveShadow = true;
  scene.add(grass);

  const lane = new THREE.Mesh(
    new THREE.PlaneGeometry(laneLen, laneWidth),
    new THREE.MeshStandardMaterial({
      map: tiledTexture(stoneCanvas, laneLen / TILE_UNITS, laneWidth / TILE_UNITS),
      roughness: 0.92,
      color: 0xdfe3e8,
    }),
  );
  lane.rotation.x = -Math.PI / 2;
  lane.position.y = 0.01;
  lane.receiveShadow = true;
  scene.add(lane);

  for (const z of [-laneWidth / 2, laneWidth / 2]) {
    const curb = new THREE.Mesh(
      new THREE.BoxGeometry(laneLen, 0.6, 0.5),
      new THREE.MeshStandardMaterial({
        map: tiledTexture(stoneCanvas, laneLen / TILE_UNITS, 0.6 / TILE_UNITS),
        roughness: 0.9,
        color: 0xc9ced6,
      }),
    );
    curb.position.set(0, 0.3, z);
    curb.castShadow = true;
    curb.receiveShadow = true;
    scene.add(curb);
  }

  for (const base of bases) {
    const pad = new THREE.Mesh(
      new THREE.CircleGeometry(5.2, 32),
      new THREE.MeshBasicMaterial({ color: base.color, transparent: true, opacity: 0.28, depthWrite: false }),
    );
    pad.rotation.x = -Math.PI / 2;
    pad.position.set(base.x, 0.025, 0);
    scene.add(pad);
  }

  const rnd = mulberry32(1234);
  const scatter = (count: number, minOffset: number, maxOffset: number) => {
    const out: Array<{ x: number; z: number }> = [];
    for (let i = 0; i < count; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      const offset = minOffset + rnd() * (maxOffset - minOffset);
      out.push({
        x: (rnd() * 2 - 1) * (laneLen / 2 + 8),
        z: side * (laneWidth / 2 + offset),
      });
    }
    return out;
  };

  const rockCount = 64;
  const rocks = new THREE.InstancedMesh(
    rockGeometry(rnd),
    new THREE.MeshStandardMaterial({ color: 0x7c828c, roughness: 0.95, flatShading: true }),
    rockCount,
  );
  const dummy = new THREE.Object3D();
  scatter(rockCount, 1.2, 6.5).forEach((p, i) => {
    const s = 0.35 + rnd() * 0.75;
    dummy.position.set(p.x, s * 0.25, p.z);
    dummy.rotation.set(rnd() * 0.4, rnd() * Math.PI * 2, rnd() * 0.4);
    dummy.scale.set(s, s * (0.7 + rnd() * 0.4), s * (0.8 + rnd() * 0.4));
    dummy.updateMatrix();
    rocks.setMatrixAt(i, dummy.matrix);
    rocks.setColorAt(i, new THREE.Color().setHSL(0.6, 0.05, 0.42 + rnd() * 0.12));
  });
  rocks.castShadow = true;
  rocks.receiveShadow = true;
  scene.add(rocks);

  const treeCount = 54;
  const trunks = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(0.1, 0.16, 1.4, 6).translate(0, 0.7, 0),
    new THREE.MeshStandardMaterial({ color: 0x5a3b26, roughness: 0.95 }),
    treeCount,
  );
  const canopies = new THREE.InstancedMesh(
    treeCanopyGeometry(),
    new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85, flatShading: true }),
    treeCount,
  );
  const trees = scatter(treeCount, 2.8, 11);
  trees.forEach((p, i) => {
    const s = 0.8 + rnd() * 0.6;
    dummy.position.set(p.x, 0, p.z);
    dummy.rotation.set(0, rnd() * Math.PI * 2, 0);
    dummy.scale.setScalar(s);
    dummy.updateMatrix();
    trunks.setMatrixAt(i, dummy.matrix);
    canopies.setMatrixAt(i, dummy.matrix);
    canopies.setColorAt(i, new THREE.Color().setHSL(0.31 + rnd() * 0.05, 0.42, 0.2 + rnd() * 0.08));
  });
  for (const mesh of [trunks, canopies]) {
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    scene.add(mesh);
  }
}

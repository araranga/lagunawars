import * as THREE from 'three';

export interface PoseClipSet {
  attackA?: THREE.AnimationClip;
  attackB?: THREE.AnimationClip;
  cast?: THREE.AnimationClip;
}

type EulerDeg = [number, number, number];
type Vec3 = [number, number, number];

interface PoseEntry {
  /** World-axis Euler rotation in degrees applied to the bone's bind orientation. */
  euler?: EulerDeg;
  /** World-space direction the bone should point toward (uses its first child bone). */
  pointTo?: Vec3;
}

type Pose = Record<string, PoseEntry>;

interface BoneInfo {
  name: string;
  local: THREE.Quaternion;
  parentWorld: THREE.Quaternion;
  dirWorld: THREE.Vector3;
}

/** Strips Mixamo namespace prefixes so procedural poses work on any humanoid rig. */
function boneKey(name: string): string {
  return name.replace(/^mixamorig:/i, '');
}

const UP: Vec3 = [0, 1, 0];
const FWD: Vec3 = [0, 0, 1];
const RIGHT: Vec3 = [1, 0, 0];

function v(x: number, y: number, z: number): Vec3 {
  return [x, y, z];
}

function dir(...parts: Array<[number, Vec3]>): Vec3 {
  const out = new THREE.Vector3();
  for (const [w, d] of parts) out.addScaledVector(new THREE.Vector3(...d).normalize(), w);
  return [out.x, out.y, out.z];
}

/** Attack A: wind up, sweep across, follow through, recover. */
const ATTACK_A: Array<{ t: number; pose: Pose }> = [
  { t: 0, pose: {} },
  {
    t: 0.16,
    pose: {
      Hips: { euler: [0, -14, 0] },
      Spine: { euler: [6, -8, 0] },
      Spine2: { euler: [0, -22, 0] },
      Head: { euler: [0, 10, 0] },
      RightArm: { pointTo: dir([0.6, RIGHT], [0.5, UP], [-0.4, FWD]) },
      RightForeArm: { pointTo: dir([0.7, UP], [0.4, RIGHT], [-0.3, FWD]) },
      LeftArm: { pointTo: dir([0.6, FWD], [0.4, UP], [-0.5, RIGHT]) },
    },
  },
  {
    t: 0.32,
    pose: {
      Hips: { euler: [10, 18, 0] },
      Spine: { euler: [16, 14, 0] },
      Spine2: { euler: [10, 30, 0] },
      Head: { euler: [-6, -12, 0] },
      RightArm: { pointTo: dir([0.8, FWD], [0.4, v(-1, 0, 0)], [0.2, UP]) },
      RightForeArm: { pointTo: dir([0.7, FWD], [0.5, v(-1, 0, 0)]) },
      LeftArm: { pointTo: dir([0.5, v(-1, 0, 0)], [0.5, UP], [0.3, FWD]) },
    },
  },
  {
    t: 0.44,
    pose: {
      Hips: { euler: [8, 22, 0] },
      Spine: { euler: [12, 18, 0] },
      Spine2: { euler: [8, 34, 0] },
      RightArm: { pointTo: dir([0.6, FWD], [0.6, v(-1, 0, 0)], [0.2, v(0, -1, 0)]) },
      RightForeArm: { pointTo: dir([0.7, FWD], [0.6, v(-1, 0, 0)]) },
    },
  },
  { t: 0.6, pose: {} },
];

/** Attack B: reverse diagonal chop, for combo variety. */
const ATTACK_B: Array<{ t: number; pose: Pose }> = [
  { t: 0, pose: {} },
  {
    t: 0.14,
    pose: {
      Hips: { euler: [0, 14, 0] },
      Spine2: { euler: [0, 26, 0] },
      RightArm: { pointTo: dir([0.7, RIGHT], [0.5, UP], [-0.3, FWD]) },
      RightForeArm: { pointTo: dir([0.7, UP], [0.4, v(-1, 0, 0)]) },
      LeftArm: { pointTo: dir([0.5, FWD], [0.5, UP]) },
    },
  },
  {
    t: 0.3,
    pose: {
      Hips: { euler: [12, -16, 0] },
      Spine: { euler: [18, -12, 0] },
      Spine2: { euler: [10, -28, 0] },
      RightArm: { pointTo: dir([0.7, FWD], [0.6, v(-1, 0, 0)], [0.2, v(0, -1, 0)]) },
      RightForeArm: { pointTo: dir([0.8, FWD], [0.4, v(-1, 0, 0)]) },
      LeftArm: { pointTo: dir([0.6, RIGHT], [0.4, UP]) },
    },
  },
  { t: 0.6, pose: {} },
];

/** Cast: raise both arms forward, pulse once, lower. */
const CAST: Array<{ t: number; pose: Pose }> = [
  { t: 0, pose: {} },
  {
    t: 0.2,
    pose: {
      Hips: { euler: [-5, 0, 0] },
      Spine: { euler: [-8, 0, 0] },
      Spine2: { euler: [-8, 0, 0] },
      Head: { euler: [-12, 0, 0] },
      RightArm: { pointTo: dir([0.8, FWD], [0.55, UP], [0.3, RIGHT]) },
      RightForeArm: { pointTo: dir([0.85, FWD], [0.4, UP]) },
      LeftArm: { pointTo: dir([0.8, FWD], [0.55, UP], [0.3, v(-1, 0, 0)]) },
      LeftForeArm: { pointTo: dir([0.85, FWD], [0.4, UP]) },
    },
  },
  {
    t: 0.42,
    pose: {
      Hips: { euler: [-7, 0, 0] },
      Spine: { euler: [-10, 0, 0] },
      Spine2: { euler: [-10, 0, 0] },
      Head: { euler: [-16, 0, 0] },
      RightArm: { pointTo: dir([0.75, FWD], [0.65, UP], [0.25, RIGHT]) },
      RightForeArm: { pointTo: dir([0.8, FWD], [0.5, UP]) },
      LeftArm: { pointTo: dir([0.75, FWD], [0.65, UP], [0.25, v(-1, 0, 0)]) },
      LeftForeArm: { pointTo: dir([0.8, FWD], [0.5, UP]) },
    },
  },
  { t: 0.8, pose: {} },
];

/** Builds world-space-authored animation clips converted to this rig's local bone quaternions. */
export function buildPoseClips(model: THREE.Object3D): PoseClipSet {
  model.updateMatrixWorld(true);
  const bones = new Map<string, BoneInfo>();
  model.traverse(obj => {
    const bone = obj as THREE.Bone;
    if (!bone.isBone) return;
    const child = bone.children.find(c => (c as THREE.Bone).isBone);
    const dirWorld = new THREE.Vector3();
    if (child) {
      child.getWorldPosition(dirWorld).sub(bone.getWorldPosition(new THREE.Vector3())).normalize();
    }
    const parentWorld = new THREE.Quaternion();
    bone.parent?.getWorldQuaternion(parentWorld);
    bones.set(boneKey(bone.name), { name: bone.name, local: bone.quaternion.clone(), parentWorld, dirWorld });
  });

  const toLocal = (name: string, entry: PoseEntry): THREE.Quaternion | null => {
    const info = bones.get(name);
    if (!info) return null;
    const delta = new THREE.Quaternion();
    if (entry.pointTo && info.dirWorld.lengthSq() > 0.01) {
      const target = new THREE.Vector3(...entry.pointTo).normalize();
      delta.setFromUnitVectors(info.dirWorld, target);
    } else if (entry.euler) {
      const [rx, ry, rz] = entry.euler.map(d => THREE.MathUtils.degToRad(d));
      delta.setFromEuler(new THREE.Euler(rx, ry, rz, 'YXZ'));
    } else {
      return info.local.clone();
    }
    const invParent = info.parentWorld.clone().invert();
    return invParent.multiply(delta).multiply(info.parentWorld).multiply(info.local).normalize();
  };

  const build = (name: string, frames: Array<{ t: number; pose: Pose }>): THREE.AnimationClip => {
    const used = new Set<string>();
    for (const f of frames) for (const bone of Object.keys(f.pose)) used.add(bone);
    const times = frames.map(f => f.t);
    const tracks: THREE.QuaternionKeyframeTrack[] = [];
    for (const bone of used) {
      const info = bones.get(bone);
      if (!info) continue;
      const values: number[] = [];
      for (const f of frames) {
        const q = toLocal(bone, f.pose[bone] ?? {}) ?? info.local.clone();
        values.push(q.x, q.y, q.z, q.w);
      }
      tracks.push(new THREE.QuaternionKeyframeTrack(`${info.name}.quaternion`, times, values));
    }
    return new THREE.AnimationClip(name, times[times.length - 1], tracks);
  };

  const result: PoseClipSet = {};
  if (bones.has('RightArm') && bones.has('RightForeArm')) {
    result.attackA = build('proc_attack_a', ATTACK_A);
    result.attackB = build('proc_attack_b', ATTACK_B);
  }
  if (bones.has('RightArm') && bones.has('LeftArm')) {
    result.cast = build('proc_cast', CAST);
  }
  return result;
}

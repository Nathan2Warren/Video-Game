import * as THREE from 'three/webgpu';

/**
 * The male sprint looks down about 12 degrees further than the jog. Ease the hunch at
 * the waist and lift the chin the rest of the way. Correcting just these keys lets
 * the mixer fade the lift with the sprint, keeping the nod and footwork intact.
 */
export function withSprintPosture(id: string, clip: THREE.AnimationClip): THREE.AnimationClip {
  if (id !== 'rocketbox/male' || clip.name !== 'sprint') return clip;
  const right = new THREE.Vector3(0, 0, -1); // Local -Z points to the avatar's right on both bones.
  const tracks = clip.tracks.map((track) => {
    const lift = track.name === 'Bip01_Spine.quaternion' ? 7 : track.name === 'Bip01_Neck.quaternion' ? 5 : 0;
    if (!lift) return track;
    const offset = new THREE.Quaternion().setFromAxisAngle(right, THREE.MathUtils.degToRad(lift));
    const corrected = track.clone();
    const q = new THREE.Quaternion();
    for (let i = 0; i < corrected.values.length; i += 4) {
      q.fromArray(track.values, i).multiply(offset).toArray(corrected.values, i);
    }
    return corrected;
  });
  return new THREE.AnimationClip(clip.name, clip.duration, tracks, clip.blendMode);
}

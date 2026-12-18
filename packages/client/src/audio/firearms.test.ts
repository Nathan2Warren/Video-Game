import { Weapon, WEAPONS } from '@game/shared';
import { describe, expect, it } from 'vitest';
import { SOUNDS } from '../../../../tools/assets/src/audio';
import { FIREARMS } from './firearms';
import { GameAudio, SOUND_NAMES } from './game-audio';

const at = { x: 0, y: 0, z: 0 };

function rig(ready = new Set(Object.keys(SOUNDS))) {
  const played: string[] = [];
  const loads: string[][] = [];
  const audio = Object.create(GameAudio.prototype) as GameAudio;
  Object.assign(audio, {
    listener: at, counter: 0, handlingLoading: true, firearmLoads: new Set(),
    bank: { has: (name: string) => ready.has(name), load: (keys: string[]) => loads.push(keys) },
    play: (name: string) => played.push(name), eject: () => {},
  });
  const remote = (slot: number, x: number) => audio['gunshot'](slot, { ...at, x }, false);
  return { audio, remote, played, loads };
}

describe('firearm recordings', () => {
  it('plays dedicated close, distant and reload takes for every additional gun', () => {
    const files = new Set<string>();
    WEAPONS.forEach((w, slot) => {
      if (w.kind !== 'gun' || slot === Weapon.Carbine || slot === Weapon.Sidearm) return;
      const voice = FIREARMS[slot]!;
      expect(voice, w.name).toBeDefined();
      const { audio, remote, played, loads } = rig();
      audio.localShot(slot);
      expect(played[0]).toBe(voice);
      remote(slot, 170);
      audio.reload(slot, at, true);
      expect(played.slice(-2)).toEqual([voice + '-far', voice + '-reload']);
      expect(loads).toEqual([[voice, voice + '-far', voice + '-reload']]);
      for (const [id, count] of [[voice, 3], [voice + '-far', 2], [voice + '-reload', 1]] as const) {
        expect(SOUNDS[id]!.files).toHaveLength(count);
        for (const file of SOUNDS[id]!.files) {
          expect(files.has(file)).toBe(false);
          files.add(file);
        }
      }
    });
  });

  it('uses available takes independently during the crossfade and fetches each bank once', () => {
    const ready = new Set(SOUND_NAMES);
    const { audio, remote, played, loads } = rig(ready);
    audio.localShot(Weapon.Ak47);
    audio.reload(Weapon.Ak47, at, true);
    ready.add('ak47');
    remote(Weapon.Ak47, 85);
    ready.add('ak47-far');
    remote(Weapon.Ak47, 85);
    expect(played).toEqual(['carbine-own', 'reload-carbine', 'ak47', 'carbine-far', 'ak47', 'ak47-far']);
    expect(loads).toHaveLength(1);
  });

  it('works only nearby manual bolts and preserves the original starting guns and coax', () => {
    const { audio, remote, played } = rig();
    audio.localShot(Weapon.Rifle);
    remote(Weapon.M24, 30);
    audio.localShot(Weapon.M82B);
    audio.localShot(Weapon.Sidearm);
    audio.localShot(Weapon.Carbine);
    audio['gunshot'](Weapon.Rifle, at, false, 'coax');
    expect(played).toEqual(['awp', 'bolt-open', 'bolt-close', 'm24', 'm82b', 'sidearm-own', 'carbine-own', 'coax']);
  });
});

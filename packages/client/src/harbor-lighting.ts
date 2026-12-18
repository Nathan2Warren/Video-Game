import * as THREE from 'three/webgpu';
import { mix, positionWorld, step, uniform } from 'three/tsl';
import { TICK_HZ, ZOMBIE_CITY_STAGES, zombieWeatherBlend, type ZombieCityStage, type ZombieCityState, type ZombieRoundEvent } from '@game/shared';
import { litPoolMaterial } from './lit-pool';

// Streets dividing the market, Deco and Pelican blocks. The same split drives
// real lights and the emissive surfaces in merged meshes.
const CROSS_STREET = -216;
export const FULL_POWER = new THREE.Vector4(1, 1, 1, 1);

export function powerAt(grid: THREE.Vector4, p: { x: number; z: number }): number {
  return grid.getComponent((p.x >= 0 ? 1 : 0) + (p.z >= CROSS_STREET ? 2 : 0));
}

export class GridUniform {
  readonly banks = uniform(FULL_POWER.clone());
  readonly power = mix(
    mix(this.banks.x, this.banks.y, step(0, positionWorld.x)),
    mix(this.banks.z, this.banks.w, step(0, positionWorld.x)),
    step(CROSS_STREET, positionWorld.z),
  );
}

const targets: Record<ZombieCityStage, [number, number, THREE.Vector4]> = {
  outbreak: [17.5, 0, FULL_POWER],
  evacuation: [19, 0.002, FULL_POWER],
  'rolling-blackouts': [19.95, 0.004, new THREE.Vector4(0, 1, 1, 0)],
  'grid-failure': [20.45, 0.007, new THREE.Vector4(0, 0, 0, 0)],
  storm: [21.5, 0.014, new THREE.Vector4(0, 0, 0, 0)],
  isolation: [22.5, 0.006, new THREE.Vector4(0, 0, 0, 0)],
};

const ease = (seconds: number, duration: number) => THREE.MathUtils.smoothstep(seconds, 0, duration);
const CITY_FOG = new THREE.Color(0x202f40);
const EVENT_FOG = {
  fog: new THREE.Color(0x536574),
  'blood-moon': new THREE.Color(0x651828),
  blackout: new THREE.Color(0x0a1020),
};

/** Absolute room time, never the machine clock. Capture the current blend on interruption. */
export class HarborLighting {
  hour = 17.5;
  fog = 0;
  readonly fogColor = CITY_FOG.clone();
  /** Signed sky transition from blackout (-1) through normal (0) to Blood Moon (1). */
  sky = 0;
  private weather: keyof typeof EVENT_FOG | null = null;
  private fade = 0;
  readonly banks = FULL_POWER.clone();
  shoulder = false;
  private current: ZombieCityState | undefined;
  private fromHour = 0;
  private fromFog = 0;
  private fromBanks = FULL_POWER.clone();

  update(city: ZombieCityState | undefined, tick: number, warning?: number, event: ZombieRoundEvent = null, dt = 2, cityPowerUntil = 0): void {
    if (this.current?.runId !== city?.runId) {
      this.weather = null;
      this.fade = this.sky = 0;
      this.fogColor.copy(CITY_FOG);
    }
    if (!city) {
      this.current = undefined;
      this.hour = 17.5;
      this.fog = 0;
      this.banks.copy(FULL_POWER);
      this.shoulder = false;
      return;
    }
    if (this.current !== city) {
      if (this.current?.runId === city.runId) {
        this.sample(this.current, city.stageTick);
      } else {
        // Joining partway through a fade also starts at the preceding stage's target.
        const prior = targets[ZOMBIE_CITY_STAGES[Math.max(0, ZOMBIE_CITY_STAGES.indexOf(city.stage) - 1)]!];
        this.hour = prior[0];
        this.fog = prior[1];
        this.banks.copy(prior[2]);
      }
      this.current = city;
      this.fromHour = this.hour;
      this.fromFog = this.fog;
      this.fromBanks.copy(this.banks);
    }
    this.shoulder = warning !== undefined || city.stage === 'grid-failure' || city.stage === 'storm' || city.stage === 'isolation';
    this.sample(city, tick);
    // Leave the underlying blackout and weather clocks running during a repair.
    if (tick < cityPowerUntil) this.banks.copy(FULL_POWER);
    // Apply the fight after sampling so the next transition always starts from
    // the actual city clock, even when evacuation begins during the event.
    const active = event === 'fog' || event === 'blood-moon' || event === 'blackout';
    if (active && this.weather !== event) {
      this.weather = event;
      this.fade = this.sky = 0;
    }
    if (!this.weather) return;
    this.fade = THREE.MathUtils.clamp(this.fade + (active ? dt : -dt) / 2, 0, 1);
    const k = ease(this.fade, 1);
    this.fogColor.lerpColors(CITY_FOG, EVENT_FOG[this.weather], k);
    if (this.weather === 'fog') {
      // Exponential fog retains 70% contrast at 20 m and 4% at 60 m.
      this.fog = THREE.MathUtils.lerp(this.fog, 0.03, k);
    } else {
      this.hour = THREE.MathUtils.lerp(this.hour, 22.5, k);
      this.sky = this.weather === 'blackout' ? -k : k;
      if (this.weather === 'blackout' && tick >= cityPowerUntil && k > 0) {
        this.banks.multiplyScalar(1 - k);
        this.shoulder = true;
      }
      this.fog = Math.max(this.fog, 0.006 * k);
    }
    if (!k) this.weather = null;
  }

  private sample(city: ZombieCityState, tick: number): void {
    const [hour, fog, banks] = targets[city.stage];
    const seconds = (tick - city.stageTick) / TICK_HZ;
    const blend = zombieWeatherBlend(city, tick);
    this.hour = THREE.MathUtils.lerp(this.fromHour, hour, blend);
    this.fog = THREE.MathUtils.lerp(this.fromFog, fog, blend);
    this.banks.lerpVectors(this.fromBanks, banks, ease(seconds, 8));
    if (city.stage === 'rolling-blackouts') {
      this.banks.x = this.fromBanks.x * (1 - ease(seconds, 4));
      this.banks.w = this.fromBanks.w * (1 - ease(seconds - 4, 4));
    }
  }
}

/** A soft pool ahead of the survivor. No shadow map or additional light on Low. */
export class ShoulderLight {
  readonly pool = new THREE.Mesh(new THREE.PlaneGeometry(6, 14).rotateX(-Math.PI / 2),
    litPoolMaterial({ name: 'shoulder-light', warmth: new THREE.Color(0.92, 0.97, 1), gain: 5 }));
  private fill = new THREE.PointLight(0xe5f1ff, 0, 12, 2);

  constructor(scene: THREE.Scene, private projectedOnly: boolean) {
    this.pool.visible = false;
    this.fill.visible = false;
    this.pool.material.opacity = 1;
    scene.add(this.pool);
    if (!projectedOnly) scene.add(this.fill);
  }

  update(p: { x: number; y: number; z: number } | undefined, yaw: number, blackout = 0): void {
    this.pool.visible = !!p;
    this.fill.visible = !!p && !this.projectedOnly;
    if (!p) return;
    // The projected beam multiplies the road's own brightness. Compensate for
    // lost moonlight on Low, where there is no point light to fill the scene.
    if (this.projectedOnly) this.pool.material.opacity = 1 + 5 * blackout;
    const dx = -Math.sin(yaw), dz = -Math.cos(yaw);
    this.pool.rotation.y = yaw;
    this.pool.position.set(p.x + 6 * dx, p.y + 0.045, p.z + 6 * dz);
    this.fill.intensity = 15;
    this.fill.position.set(p.x + dx, p.y + 1.35, p.z + dz);
  }

  dispose(): void {
    this.pool.geometry.dispose();
    this.pool.material.dispose();
    this.fill.dispose();
    this.pool.removeFromParent();
    this.fill.removeFromParent();
  }
}

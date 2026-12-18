import { afterEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three/webgpu';
import { MERCHANT_SITES, VAN_HALF } from '@game/shared';
import type { AssetLibrary } from './assets';
import { ARMORED_STYLE } from './car-styles';
import { PROFILES } from './quality';
import { ZombieMerchantView } from './zombie-merchant-view';

const first = { site: 0, visit: 5, sold: 0 };

afterEach(() => vi.unstubAllGlobals());

describe('armored merchant van', () => {
  it('reuses the van, keeps its paint private, and leaves fleet resources intact on disposal', async () => {
    const context = { fillRect() {}, strokeRect() {}, fillText() {}, measureText: () => ({ width: 100 }) };
    vi.stubGlobal('document', { createElement: () => ({ getContext: () => context }) });
    const paint = new THREE.MeshStandardMaterial({ name: ARMORED_STYLE.body[0]! });
    const shared = new THREE.BoxGeometry(2.1, 2.4, 6).translate(0, 1.2, 0);
    const body = new THREE.Mesh(shared, paint);
    const livery = new THREE.Mesh(shared, new THREE.MeshBasicMaterial({ name: 'Livery' }));
    const model = new THREE.Group().add(body, livery);
    const instantiate = vi.fn(async () => model);
    let finish!: () => void;
    const compile = vi.fn(() => new Promise<void>(resolve => { finish = resolve; }));
    const view = new ZombieMerchantView({ has: () => true, instantiate } as unknown as AssetLibrary, 'low', compile);
    view.update(null);
    expect(instantiate).not.toHaveBeenCalled();
    const loading = view.prepare();
    view.update(first);
    await vi.waitFor(() => expect(compile).toHaveBeenCalledOnce());
    expect(view.group.visible).toBe(false);
    view.update(undefined);
    finish();
    await loading;
    expect(view.group.visible).toBe(false);
    view.update(first);
    expect(view.group.visible).toBe(true);
    expect(instantiate).toHaveBeenCalledWith(ARMORED_STYLE.model, PROFILES.low.carLod);
    expect(body.material).not.toBe(paint);
    expect(paint.color.getHex()).toBe(0xffffff);
    expect(livery.visible).toBe(false);
    expect(new THREE.Box3().setFromObject(view.group).getSize(new THREE.Vector3()).z).toBeCloseTo(VAN_HALF.z * 2);
    view.update(undefined);
    expect(view.group.visible).toBe(false);
    view.update({ site: 1, visit: 10, sold: 0 });
    expect(view.group.visible).toBe(true);
    expect(view.group.position.x).toBe(MERCHANT_SITES[1].x);
    expect(instantiate).toHaveBeenCalledTimes(1);
    const privatePaint = vi.spyOn(body.material, 'dispose');
    const fleetPaint = vi.spyOn(paint, 'dispose');
    const geometry = vi.spyOn(shared, 'dispose');
    view.dispose();
    expect(privatePaint).toHaveBeenCalledOnce();
    expect(fleetPaint).not.toHaveBeenCalled();
    expect(geometry).not.toHaveBeenCalled();
    expect(view.group.children).toHaveLength(0);
  });

  it('releases a clone that finishes loading after teardown', async () => {
    const model = new THREE.Group();
    const released = vi.spyOn(model, 'dispatchEvent');
    const assets = { has: () => true, instantiate: async () => model };
    const view = new ZombieMerchantView(assets as unknown as AssetLibrary, 'medium', async () => {});
    view.update(first);
    view.dispose();
    await vi.waitFor(() => expect(released).toHaveBeenCalledWith({ type: 'dispose' }));
    expect(view.group.children).toHaveLength(0);
  });
});

import * as THREE from 'three/webgpu';

/** Bake the small fittings into the cabin or one of its moving groups, never individual draws. */
export class Parts {
  private positions: number[] = [];
  private normals: number[] = [];
  private colors: number[] = [];

  add(g: THREE.BufferGeometry, color: number, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0): void {
    const c = new THREE.Color(color);
    g.rotateX(rx).rotateY(ry).rotateZ(rz).translate(x, y, z);
    const p = g.getAttribute('position');
    const n = g.getAttribute('normal');
    for (let i = 0; i < (g.index?.count ?? p.count); i++) {
      const j = g.index?.getX(i) ?? i;
      this.positions.push(p.getX(j), p.getY(j), p.getZ(j));
      this.normals.push(n.getX(j), n.getY(j), n.getZ(j));
      this.colors.push(c.r, c.g, c.b);
    }
    g.dispose();
  }

  box(c: number, x: number, y: number, z: number, w: number, h: number, d: number, rx = 0, ry = 0, rz = 0): void {
    this.add(new THREE.BoxGeometry(w, h, d), c, x, y, z, rx, ry, rz);
  }

  oval(c: number, x: number, y: number, z: number, w: number, h: number, d: number, rx = 0, rz = 0): void {
    this.add(new THREE.SphereGeometry(1, 8, 6).scale(w, h, d), c, x, y, z, rx, 0, rz);
  }

  shaft(c: number, x: number, y: number, z: number, r: number, h: number, front = false, bottom = r): void {
    this.add(new THREE.CylinderGeometry(r, bottom, h, 8, 1, true), c, x, y, z, front ? Math.PI / 2 : 0);
  }

  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.positions, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.normals, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.colors, 3));
    return g;
  }
}

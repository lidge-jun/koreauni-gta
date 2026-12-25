/**
 * Lightweight procedural BufferGeometry builder for landmark_craft.
 * Produces merged multi-part architectural geometries with per-vertex colour,
 * surface material parameters (roughness, metalness, nightGlow), and UVs.
 */
import { BufferAttribute, BufferGeometry } from 'three/webgpu';

export type Rgb = readonly [number, number, number];
export type SurfaceLook = readonly [roughness: number, metalness: number, glow: number];
export type UvRect = readonly [u0: number, v0: number, u1: number, v1: number];

export const WHITE_UV: UvRect = [15.2 / 16, 15.2 / 16, 15.8 / 16, 15.8 / 16];

export function hexRgb(hex: number): Rgb {
  return [((hex >> 16) & 255) / 255, ((hex >> 8) & 255) / 255, (hex & 255) / 255];
}

export class CraftBuilder {
  private readonly pos: number[] = [];
  private readonly nrm: number[] = [];
  private readonly uvs: number[] = [];
  private readonly col: number[] = [];
  private readonly srf: number[] = [];
  private readonly idx: number[] = [];

  private pushVert(
    x: number,
    y: number,
    z: number,
    nx: number,
    ny: number,
    nz: number,
    u: number,
    v: number,
    rgb: Rgb,
    look: SurfaceLook,
  ): number {
    const id = this.pos.length / 3;
    this.pos.push(x, y, z);
    this.nrm.push(nx, ny, nz);
    this.uvs.push(u, v);
    this.col.push(rgb[0], rgb[1], rgb[2]);
    this.srf.push(look[0], look[1], look[2]);
    return id;
  }

  /** Adds a planar quad (a -> b -> c -> d in CCW order when viewed from front). */
  quad(
    a: readonly [number, number, number],
    b: readonly [number, number, number],
    c: readonly [number, number, number],
    d: readonly [number, number, number],
    rgb: Rgb,
    look: SurfaceLook,
    uvRect: UvRect = WHITE_UV,
  ): void {
    const ux = b[0] - a[0];
    const uy = b[1] - a[1];
    const uz = b[2] - a[2];
    const vx = d[0] - a[0];
    const vy = d[1] - a[1];
    const vz = d[2] - a[2];
    let nx = uy * vz - uz * vy;
    let ny = uz * vx - ux * vz;
    let nz = ux * vy - uy * vx;
    const len = Math.hypot(nx, ny, nz) || 1;
    nx /= len;
    ny /= len;
    nz /= len;

    const [u0, v0, u1, v1] = uvRect;
    const i0 = this.pushVert(a[0], a[1], a[2], nx, ny, nz, u0, v1, rgb, look);
    const i1 = this.pushVert(b[0], b[1], b[2], nx, ny, nz, u1, v1, rgb, look);
    const i2 = this.pushVert(c[0], c[1], c[2], nx, ny, nz, u1, v0, rgb, look);
    const i3 = this.pushVert(d[0], d[1], d[2], nx, ny, nz, u0, v0, rgb, look);
    this.idx.push(i0, i1, i2, i0, i2, i3);
  }

  /** Axis-aligned box [x0..x1, y0..y1, z0..z1] with optional per-face UV override. */
  box(
    x0: number,
    y0: number,
    z0: number,
    x1: number,
    y1: number,
    z1: number,
    rgb: Rgb,
    look: SurfaceLook,
    opts?: {
      readonly frontUv?: UvRect;
      readonly backUv?: UvRect;
      readonly leftUv?: UvRect;
      readonly rightUv?: UvRect;
      readonly topUv?: UvRect;
      readonly bottomUv?: UvRect;
      readonly skipBottom?: boolean;
    },
  ): void {
    const uvF = opts?.frontUv ?? WHITE_UV;
    const uvB = opts?.backUv ?? WHITE_UV;
    const uvL = opts?.leftUv ?? WHITE_UV;
    const uvR = opts?.rightUv ?? WHITE_UV;
    const uvT = opts?.topUv ?? WHITE_UV;
    const uvD = opts?.bottomUv ?? WHITE_UV;

    // +Z front
    this.quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], rgb, look, uvF);
    // -Z back
    this.quad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], rgb, look, uvB);
    // +X right
    this.quad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], rgb, look, uvR);
    // -X left
    this.quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], rgb, look, uvL);
    // +Y top
    this.quad([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], rgb, look, uvT);
    // -Y bottom
    if (!opts?.skipBottom) {
      this.quad([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], rgb, look, uvD);
    }
  }

  /**
   * Sloped wedge / prism along +Z (back height [yBack0..yBack1] at z0, front height [yFront0..yFront1] at z1).
   * Used for sloped commercial awnings, glass subway canopy roofs, and beveled stone caps.
   */
  slopedBox(
    x0: number,
    x1: number,
    z0: number,
    z1: number,
    yBack0: number,
    yBack1: number,
    yFront0: number,
    yFront1: number,
    rgb: Rgb,
    look: SurfaceLook,
    topUv: UvRect = WHITE_UV,
  ): void {
    // Top sloped face (+Y/+Z)
    this.quad([x0, yFront1, z1], [x1, yFront1, z1], [x1, yBack1, z0], [x0, yBack1, z0], rgb, look, topUv);
    // Bottom face
    this.quad([x0, yBack0, z0], [x1, yBack0, z0], [x1, yFront0, z1], [x0, yFront0, z1], rgb, look, topUv);
    // Front valance face (+Z)
    this.quad([x0, yFront0, z1], [x1, yFront0, z1], [x1, yFront1, z1], [x0, yFront1, z1], rgb, look, topUv);
    // Back face (-Z)
    this.quad([x1, yBack0, z0], [x0, yBack0, z0], [x0, yBack1, z0], [x1, yBack1, z0], rgb, look, WHITE_UV);
    // Right face (+X)
    this.quad([x1, yFront0, z1], [x1, yBack0, z0], [x1, yBack1, z0], [x1, yFront1, z1], rgb, look, WHITE_UV);
    // Left face (-X)
    this.quad([x0, yBack0, z0], [x0, yFront0, z1], [x0, yFront1, z1], [x0, yBack1, z0], rgb, look, WHITE_UV);
  }

  /** Vertical cylinder or cone frustum centered at (cx, cz) from y0 (r0) to y1 (r1). */
  cylinder(
    cx: number,
    cz: number,
    y0: number,
    y1: number,
    r0: number,
    r1: number,
    segments: number,
    rgb: Rgb,
    look: SurfaceLook,
    capTop = true,
    capBottom = false,
  ): void {
    const dy = y1 - y0;
    const dr = r0 - r1;
    const nLen = Math.hypot(dy, dr) || 1;
    const ny = dr / nLen;
    const nr = dy / nLen;
    const [uM, vM] = [WHITE_UV[0], WHITE_UV[1]];

    const ring0: number[] = [];
    const ring1: number[] = [];
    for (let i = 0; i <= segments; i++) {
      const a = (i / segments) * Math.PI * 2;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      ring0.push(this.pushVert(cx + ca * r0, y0, cz + sa * r0, ca * nr, ny, sa * nr, uM, vM, rgb, look));
      ring1.push(this.pushVert(cx + ca * r1, y1, cz + sa * r1, ca * nr, ny, sa * nr, uM, vM, rgb, look));
    }
    for (let i = 0; i < segments; i++) {
      const a = ring0[i]!;
      const b = ring0[i + 1]!;
      const c = ring1[i + 1]!;
      const d = ring1[i]!;
      this.idx.push(a, d, c, a, c, b);
    }

    if (capTop && r1 > 1e-4) {
      const center = this.pushVert(cx, y1, cz, 0, 1, 0, uM, vM, rgb, look);
      const rim: number[] = [];
      for (let i = 0; i < segments; i++) {
        const a = (i / segments) * Math.PI * 2;
        rim.push(this.pushVert(cx + Math.cos(a) * r1, y1, cz + Math.sin(a) * r1, 0, 1, 0, uM, vM, rgb, look));
      }
      for (let i = 0; i < segments; i++) {
        this.idx.push(center, rim[(i + 1) % segments]!, rim[i]!);
      }
    }

    if (capBottom && r0 > 1e-4) {
      const center = this.pushVert(cx, y0, cz, 0, -1, 0, uM, vM, rgb, look);
      const rim: number[] = [];
      for (let i = 0; i < segments; i++) {
        const a = (i / segments) * Math.PI * 2;
        rim.push(this.pushVert(cx + Math.cos(a) * r0, y0, cz + Math.sin(a) * r0, 0, -1, 0, uM, vM, rgb, look));
      }
      for (let i = 0; i < segments; i++) {
        this.idx.push(center, rim[i]!, rim[(i + 1) % segments]!);
      }
    }
  }

  finish(): BufferGeometry {
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(this.pos), 3));
    g.setAttribute('normal', new BufferAttribute(new Float32Array(this.nrm), 3));
    g.setAttribute('uv', new BufferAttribute(new Float32Array(this.uvs), 2));
    g.setAttribute('aColour', new BufferAttribute(new Float32Array(this.col), 3));
    g.setAttribute('aSurface', new BufferAttribute(new Float32Array(this.srf), 3));
    g.setIndex(this.idx);
    g.computeBoundingSphere();
    return g;
  }
}

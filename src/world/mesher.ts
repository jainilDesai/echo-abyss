import type { SdfGrid } from './sdf-grid.ts';

export interface CaveMesh {
  positions: Float32Array;
  normals: Float32Array;
  indices: Uint32Array;
}

/** Naive surface nets: one vertex per cell the rock surface crosses, one quad per crossed edge. */
export function meshCave(grid: SdfGrid): CaveMesh {
  const { nx, ny, nz, cell, data } = grid;
  const vertexOf = new Int32Array(nx * ny * nz).fill(-1);
  const positions: number[] = [];
  const normals: number[] = [];
  const indices: number[] = [];
  const at = (x: number, y: number, z: number) => x + nx * (y + ny * z);

  for (let z = 0; z < nz - 1; z++)
    for (let y = 0; y < ny - 1; y++)
      for (let x = 0; x < nx - 1; x++) {
        let sx = 0, sy = 0, sz = 0, n = 0;
        const edge = (x0: number, y0: number, z0: number, ax: number, ay: number, az: number) => {
          const a = data[at(x + x0, y + y0, z + z0)]!, b = data[at(x + x0 + ax, y + y0 + ay, z + z0 + az)]!;
          if (a > 0 === b > 0) return;
          const t = a / (a - b);
          sx += x0 + ax * t;
          sy += y0 + ay * t;
          sz += z0 + az * t;
          n++;
        };
        for (let k = 0; k < 4; k++) {
          const u = k & 1, v = k >> 1;
          edge(0, u, v, 1, 0, 0);
          edge(u, 0, v, 0, 1, 0);
          edge(u, v, 0, 0, 0, 1);
        }
        if (!n) continue;
        const px = (x + sx / n) * cell, py = (y + sy / n) * cell, pz = (z + sz / n) * cell;
        vertexOf[at(x, y, z)] = positions.length / 3;
        positions.push(px, py, pz);
        normals.push(...grid.normal(px, py, pz));
      }

  const quad = (a: number, b: number, c: number, d: number, flip: boolean) => {
    if (flip) indices.push(a, c, b, a, d, c);
    else indices.push(a, b, c, a, c, d);
  };
  for (let z = 1; z < nz - 1; z++)
    for (let y = 1; y < ny - 1; y++)
      for (let x = 1; x < nx - 1; x++) {
        const here = data[at(x, y, z)]! > 0;
        const v = (dx: number, dy: number, dz: number) => vertexOf[at(x - dx, y - dy, z - dz)]!;
        if (here !== data[at(x + 1, y, z)]! > 0) quad(v(0, 1, 1), v(0, 0, 1), v(0, 0, 0), v(0, 1, 0), here);
        if (here !== data[at(x, y + 1, z)]! > 0) quad(v(1, 0, 1), v(1, 0, 0), v(0, 0, 0), v(0, 0, 1), here);
        if (here !== data[at(x, y, z + 1)]! > 0) quad(v(1, 1, 0), v(0, 1, 0), v(0, 0, 0), v(1, 0, 0), here);
      }
  return {
    positions: new Float32Array(positions),
    normals: new Float32Array(normals),
    indices: new Uint32Array(indices),
  };
}

/** World state: the 148x384 block slice, water mask and dug cells. */

export const CELL = 16;

function decodeB64(b64) {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export async function loadWorld() {
  const res = await fetch(new URL("../data/world.json", import.meta.url));
  if (!res.ok) throw new Error(`world.json: ${res.status}`);
  return new World(await res.json());
}

export class World {
  constructor(data) {
    this.cols = data.cols;
    this.rows = data.rows;
    this.cell = data.cell || CELL;
    this.surfaceRow = data.surfaceRow;
    this.maxDepth = data.maxDepth;
    this.shaftX = data.shaftX;
    this.landmarks = data.landmarks || [];
    this.waterRows = data.waterRows || [null, null];
    this.grid = decodeB64(data.grid);
    this.removed = new Uint8Array(this.cols * this.rows);
    this.materials = data.materials || [];
  }

  idx(x, y) {
    return y * this.cols + x;
  }

  inBounds(x, y) {
    return x >= 0 && y >= 0 && x < this.cols && y < this.rows;
  }

  isWater(x, y) {
    return this.inBounds(x, y) && this.grid[this.idx(x, y)] === 1;
  }

  isRemoved(x, y) {
    return this.inBounds(x, y) && this.removed[this.idx(x, y)] === 1;
  }

  /** Solid for an explosion ray (water is solid with resistance 100). */
  solidAt(x, y) {
    return this.inBounds(x, y) && !this.isRemoved(x, y);
  }

  /** Blocking for a falling TNT (water and dug cells are passable). */
  blocksTnt(x, y) {
    return this.solidAt(x, y) && !this.isWater(x, y);
  }

  resistanceAt(x, y) {
    return this.isWater(x, y) ? 100 : 6;
  }

  destructibleAt(x, y) {
    return this.solidAt(x, y) && !this.isWater(x, y);
  }

  destroy(x, y) {
    if (!this.destructibleAt(x, y)) return false;
    this.removed[this.idx(x, y)] = 1;
    return true;
  }

  reset() {
    this.removed.fill(0);
  }

  /** First TNT-blocking row at or below `from`. rows means "open bottom". */
  floorRow(x, from = 0) {
    for (let y = Math.max(0, from); y < this.rows; y++) {
      if (this.blocksTnt(x, y)) return y;
    }
    return this.rows;
  }

  depthForFloor(row) {
    const scaled = (Math.max(0, row) / this.rows) * this.maxDepth;
    return Math.max(0, Math.min(this.maxDepth, Math.round(scaled)));
  }
}

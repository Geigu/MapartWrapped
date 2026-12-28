/**
 * Vanilla-flavoured Minecraft TNT blast, projected onto the 2D slice.
 *
 * One TNT has power 4. A ray starts with intensity `power * (0.7 + rand*0.6)`,
 * advances 0.3 blocks at a time, loses `(blastResistance + 0.3) * 0.3` while it
 * is inside a block and 0.225 every step. Cells with positive intensity are
 * destroyed. Water has resistance 100 and stops the ray without being removed.
 */

export const TNT_POWER = 14;

const STEP = 0.3;
const STEP_LOSS = 0.225;
const MAX_STEPS = 80;
const RAYS = 720;

export function cellsToKeys(cells, cols) {
  return new Set(cells.map((c) => c.y * cols + c.x));
}

/**
 * @param {{cols:number,rows:number,solidAt:(x:number,y:number)=>boolean,
 *          resistanceAt:(x:number,y:number)=>number,
 *          destructibleAt:(x:number,y:number)=>boolean}} world
 * @param {number} cx explosion centre in cell coordinates
 * @param {number} cy explosion centre in cell coordinates
 * @param {number} power TNT explosion power (vanilla = 4)
 * @param {() => number} rng
 * @returns {{x:number,y:number}[]} unique cells to destroy
 */
export function carveExplosion(world, cx, cy, power = TNT_POWER, rng = Math.random) {
  const { cols, rows } = world;
  const solidAt = (x, y) => world.solidAt(x, y);
  const resistanceAt = (x, y) => world.resistanceAt(x, y);
  const destructibleAt = (x, y) => world.destructibleAt(x, y);
  const seen = new Set();
  const out = [];
  const centerX = Math.floor(cx);
  const seed = (rng() * 0xffffffff) >>> 0;

  const castRay = (ax, ay) => {
    let intensity = power * (0.7 + rng() * 0.6);
    let x = cx;
    let y = cy;
    for (let step = 0; step < MAX_STEPS && intensity > 0; step++) {
      const bx = Math.floor(x);
      const by = Math.floor(y);
      if (bx >= 0 && by >= 0 && bx < cols && by < rows && solidAt(bx, by)) {
        intensity -= (resistanceAt(bx, by) + 0.3) * 0.3;
        if (intensity <= 0) break;
        if (destructibleAt(bx, by)) {
          const key = by * cols + bx;
          if (!seen.has(key)) {
            seen.add(key);
            out.push({ x: bx, y: by });
          }
        }
      }
      x += ax * STEP;
      y += ay * STEP;
      intensity -= STEP_LOSS;
    }
  };

  // Even ring + one guaranteed straight-down ray, so a TNT sitting on a
  // cobblestone floor always takes that floor block with it.
  for (let i = 0; i < RAYS; i++) {
    const a = (i / RAYS) * Math.PI * 2;
    castRay(Math.cos(a), Math.sin(a));
  }
  castRay(0, 1);

  // Keep the central 7-wide shaft clean, then rough the last two columns on
  // each side: some blocks survive the ray, so the tunnel wall keeps jutting
  // chunks instead of being a clean 9-wide rectangle.
  return out.filter((c) => {
    const dx = Math.abs(c.x - centerX);
    if (dx <= 3) return true;
    const h = hash(c.x + seed, c.y - seed);
    if (dx === 4) return h < 0.68;
    if (dx === 5) return h < 0.22;
    return false;
  });
}

function hash(x, y) {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

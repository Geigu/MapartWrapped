/** Canvas renderer: the slice, dark dug cells, TNT and particles. */

const IMG = (p) => new URL(`../assets/${p}`, import.meta.url).href;
const DUG_MIN_X = 50;
const DUG_MAX_X = 99;

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`image failed: ${src}`));
    img.src = src;
  });
}


export class Renderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d", { alpha: false });
    this.ctx.imageSmoothingEnabled = false;

    this.world = null;
    this.slice = null;
    this.thresholds = [];
    this.glow = null;
    this.idleRow = -5;
    this.idleMotion = true;
    this.tntSide = null;
    this.tntTop = null;
    this.explosionFrames = [];
    this.smokeFrames = [];
    this.flame = null;

    this.zoom = 1;
    this.scale = 1;
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.camX = 0;
    this.camY = 0;
    this.targetX = 0;
    this.targetY = 0;
    this.manualUntil = 0;

    this.tnts = [];
    this.particles = [];
    this.shakeAmt = 0;
    this.flash = 0;
    this.dust = 0;

    this.dugCanvas = document.createElement("canvas");
    this.dugCtx = this.dugCanvas.getContext("2d");

    this.stars = Array.from({ length: 90 }, (_, i) => ({
      x: ((i * 97 + 13) % 1000) / 1000,
      y: ((i * 53 + 41) % 1000) / 1000,
      s: 1 + ((i * 7) % 3),
      a: 0.12 + ((i * 37) % 50) / 90,
    }));
    this.pointer = null;
    this.onResize = () => this.resize();
    window.addEventListener("resize", this.onResize);
    this.resizeObserver = new ResizeObserver(this.onResize);
    this.resizeObserver.observe(canvas);
    this.bindPan();
  }

  async load(world) {
    this.world = world;
    const [slice, cobble, tntSide, tntTop, flame, explosions, smokes, artworks] = await Promise.all([
      loadImage(IMG("slice.webp")),
      loadImage(IMG("blocks/cobblestone.png")),
      loadImage(IMG("blocks/tnt_side.png")),
      loadImage(IMG("blocks/tnt_top.png")),
      loadImage(IMG("particles/flame.png")),
      Promise.all(Array.from({ length: 16 }, (_, i) => loadImage(IMG(`particles/explosion_${i}.png`)))),
      Promise.all(Array.from({ length: 12 }, (_, i) => loadImage(IMG(`particles/big_smoke_${i}.png`)))),
      Promise.all([
        "349277718954901514-1560343853872054333.webp",
        "349277718954901514-1518998941360848916.webp",
        "349277718954901514-1465360680994734243.webp"
      ].map(name => loadImage(new URL(`../../art/${name}`, import.meta.url).href))),
    ]);
    this.slice = slice;
    this.wallPattern = this.ctx.createPattern(cobble, 'repeat');
    this.tntSide = tntSide;
    this.tntTop = tntTop;
    this.flame = flame;
    this.explosionFrames = explosions;
    this.smokeFrames = smokes;
    this.artworks = [
      {image: artworks[0], name: 'Survival!', x: 68, y: 30, width: 5, height: 5},
      {image: artworks[1], name: 'The Veiled Empress', x: 68, y: 121, width: 5, height: 7},
      {image: artworks[2], name: 'all hail the bull', x: 76, y: 238, width: 8, height: 8}
    ];

    this.imageW = slice.naturalWidth;
    this.imageH = slice.naturalHeight;
    this.setupDugCanvas();
    this.resize();
    this.camX = this.targetX = (world.shaftX + 0.5) * world.cell;
    this.camY = this.targetY = -world.cell * 2;
    this.render();
  }

  setupDugCanvas() {
    this.dugCanvas.width = (DUG_MAX_X - DUG_MIN_X + 1) * 16;
    this.dugCanvas.height = this.world.rows * 16;
    this.dugCtx.imageSmoothingEnabled = false;
    this.dugCtx.clearRect(0, 0, this.dugCanvas.width, this.dugCanvas.height);
  }

  destroy() {
    window.removeEventListener("resize", this.onResize);
    this.resizeObserver.disconnect();
    this.tnts.length = 0;
    this.particles.length = 0;
  }

  reset(world) {
    this.world = world;
    this.tnts.length = 0;
    this.particles.length = 0;
    this.shakeAmt = 0;
    this.flash = 0;
    this.thresholds = [];
    this.glow = null;
    this.idleRow = -5;
    this.setupDugCanvas();
    this.camX = this.targetX = (world.shaftX + 0.5) * world.cell;
    this.camY = this.targetY = -world.cell * 2;
    this.zoom = 1;
    this.resize();
  }

  resize() {
    const cssW = this.canvas.clientWidth;
    const cssH = this.canvas.clientHeight;
    if (!cssW || !cssH) return;
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = Math.round(cssW * this.dpr);
    this.canvas.height = Math.round(cssH * this.dpr);
    this.cssW = cssW;
    this.cssH = cssH;
    const viewBlocks = 30;
    this.scale = (this.canvas.width / (viewBlocks * 16)) * this.zoom;
    this.ctx.imageSmoothingEnabled = false;
  }

  setZoomAt(factor, cssX, cssY) {
    const old = this.scale;
    this.zoom = Math.max(0.55, Math.min(3.2, this.zoom * factor));
    const viewBlocks = 30;
    const next = (this.canvas.width / (viewBlocks * 16)) * this.zoom;
    const wx = this.camX + (cssX * this.dpr - this.canvas.width / 2) / old;
    const wy = this.camY + (cssY * this.dpr - this.canvas.height / 2) / old;
    this.scale = next;
    this.camX = wx - (cssX * this.dpr - this.canvas.width / 2) / this.scale;
    this.camY = wy - (cssY * this.dpr - this.canvas.height / 2) / this.scale;
    this.manualUntil = performance.now() + 4000;
  }

  setFocus(row, instant = false) {
    this.targetY = row * 16 - 96;
    if (instant) this.camY = this.targetY;
    if (!this.manualUntil || performance.now() > this.manualUntil) {
      this.targetX = (this.world.shaftX + 0.5) * 16;
    }
  }

  bindPan() {
    const canvas = this.canvas;
    canvas.addEventListener("pointerdown", (e) => {
      if (e.button !== 0 && e.pointerType === "mouse") return;
      this.pointer = { x: e.clientX, y: e.clientY };
      canvas.classList.add("dragging");
      canvas.setPointerCapture?.(e.pointerId);
    });
    canvas.addEventListener("pointermove", (e) => {
      if (!this.pointer) return;
      const dx = e.clientX - this.pointer.x;
      const dy = e.clientY - this.pointer.y;
      this.pointer = { x: e.clientX, y: e.clientY };
      this.camX -= (dx * this.dpr) / this.scale;
      this.camY -= (dy * this.dpr) / this.scale;
      this.targetX = this.camX;
      this.targetY = this.camY;
      this.manualUntil = performance.now() + 4000;
      this.clampCamera();
    });
    const end = () => {
      this.pointer = null;
      canvas.classList.remove("dragging");
    };
    canvas.addEventListener("pointerup", end);
    canvas.addEventListener("pointercancel", end);
    canvas.addEventListener("pointerleave", end);
    canvas.addEventListener("wheel", (e) => {
      e.preventDefault();
      const rect = canvas.getBoundingClientRect();
      this.setZoomAt(e.deltaY > 0 ? 0.9 : 1.1, e.clientX - rect.left, e.clientY - rect.top);
    }, { passive: false });
    canvas.addEventListener("dblclick", () => {
      this.zoom = 1;
      this.resize();
      this.camX = this.targetX = (this.world.shaftX + 0.5) * 16;
      this.manualUntil = 0;
    });
  }

  clampCamera() {
    if (!this.imageW) return;
    const halfW = (this.canvas.width / 2) / this.scale;
    const halfH = (this.canvas.height / 2) / this.scale;
    this.camX = Math.max(-halfW * 0.5, Math.min(this.imageW + halfW * 0.5, this.camX));
    this.camY = Math.max(-halfH * 0.6, Math.min(this.imageH + halfH, this.camY));
  }

  digCells(cells) {
    const g = this.dugCtx;
    g.imageSmoothingEnabled = false;
    for (const c of cells) {
      if (c.x < DUG_MIN_X || c.x > DUG_MAX_X) continue;
      const px = (c.x - DUG_MIN_X) * 16;
      const py = c.y * 16;
      g.drawImage(this.slice, c.x * 16, py, 16, 16, px, py, 16, 16);
      g.fillStyle = "rgba(0,0,0,.58)";
      g.fillRect(px, py, 16, 16);
    }
  }

  launchTnt(xBlock, fromY, toY, fallMs, fuseMs, onExplode) {
    this.tnts.push({
      x: xBlock,
      y: fromY,
      fromY,
      toY,
      start: performance.now(),
      fallMs,
      fuseMs,
      exploded: false,
      onExplode,
    });
    this.dust = Math.max(this.dust, 1);
  }

  addExplosion(xBlock, yBlock, radius = 4.2) {
    const cx = xBlock * 16;
    const cy = yBlock * 16;
    for (let i = 0; i < 14; i++) {
      const a = Math.random() * Math.PI * 2;
      const d = Math.random() * radius * 16;
      const life = 0.3 + Math.random() * 0.45;
      this.particles.push({
        kind: "explosion",
        img: this.explosionFrames[(Math.random() * 16) | 0],
        x: cx + Math.cos(a) * d,
        y: cy + Math.sin(a) * d,
        vx: Math.cos(a) * 20,
        vy: Math.sin(a) * 20 - 10,
        size: 12 + Math.random() * 38,
        life,
        maxLife: life,
        spin: (Math.random() - 0.5) * 4,
        rot: Math.random() * 6,
        add: true,
      });
    }
    for (let i = 0; i < 5; i++) {
      const life = 0.7 + Math.random() * 0.8;
      this.particles.push({
        kind: "smoke",
        img: this.smokeFrames[(Math.random() * 12) | 0],
        x: cx + (Math.random() - 0.5) * 32,
        y: cy + (Math.random() - 0.5) * 24,
        vx: (Math.random() - 0.5) * 14,
        vy: -8 - Math.random() * 14,
        size: 20 + Math.random() * 34,
        life,
        maxLife: life,
        spin: (Math.random() - 0.5) * 1.5,
        rot: Math.random() * 6,
        add: false,
      });
    }
    for (let i = 0; i < 9; i++) this.addDebris(cx, cy, 2);
    this.shakeAmt = Math.max(this.shakeAmt, 5.5);
    this.flash = Math.max(this.flash, 0.4);
    if (this.particles.length > 800) this.particles.splice(0, this.particles.length - 800);
  }

  addDebris(x, y, power) {
    const life = 0.4 + Math.random() * 0.6;
    this.particles.push({
      kind: "debris",
      x: x + (Math.random() - 0.5) * 20,
      y: y + (Math.random() - 0.5) * 16,
      vx: (Math.random() - 0.5) * 70 * power,
      vy: -20 - Math.random() * 60 * power,
      size: 1 + Math.random() * 3,
      life,
      maxLife: life,
      gravity: 380,
      color: Math.random() < 0.5 ? "#5c5c5c" : "#7a7a7a",
      add: false,
    });
  }

  shake(n) {
    this.shakeAmt = Math.max(this.shakeAmt, n);
  }

  update(dt) {
    const now = performance.now();
    if (!this.manualUntil || now > this.manualUntil) {
      const k = Math.min(1, dt * 6);
      this.camX += (this.targetX - this.camX) * k;
      this.camY += (this.targetY - this.camY) * k;
      this.clampCamera();
    }

    for (const t of this.tnts) {
      const elapsed = now - t.start;
      if (elapsed < t.fallMs) {
        const p = elapsed / t.fallMs;
        const e = p * p;
        t.y = t.fromY + (t.toY - t.fromY) * e;
      } else {
        t.y = t.toY;
        if (!t.exploded && elapsed >= t.fallMs + t.fuseMs) {
          t.exploded = true;
          try {
            t.onExplode?.();
          } catch (err) {
            console.error(err);
          }
        }
      }
    }
    this.tnts = this.tnts.filter((t) => !t.exploded);

    for (const p of this.particles) {
      p.life -= dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      if (p.gravity) p.vy += p.gravity * dt;
      if (p.kind === "smoke") p.size += dt * 12;
      p.rot += p.spin * dt;
    }
    this.particles = this.particles.filter((p) => p.life > 0);
    this.shakeAmt *= Math.max(0, 1 - dt * 7);
    this.flash = Math.max(0, this.flash - dt * 3.4);
    this.dust = Math.max(0, this.dust - dt * 2);
  }

  render() {
    const ctx = this.ctx;
    const s = this.scale;
    const W = this.canvas.width;
    const H = this.canvas.height;
    const shake = this.shakeAmt;
    const sx = shake ? (Math.random() - 0.5) * shake * 2 : 0;
    const sy = shake ? (Math.random() - 0.5) * shake * 2 : 0;

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    const sky = ctx.createLinearGradient(0, 0, 0, H);
    sky.addColorStop(0, "#0b1426");
    sky.addColorStop(0.5, "#080c15");
    sky.addColorStop(1, "#05060a");
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, W, H);
    for (const st of this.stars) {
      const x = (((st.x * W - this.camX * 0.05) % W) + W) % W;
      const y = (((st.y * H - this.camY * 0.08) % H) + H) % H;
      ctx.globalAlpha = st.a;
      ctx.fillStyle = "#cfe2ff";
      ctx.fillRect(Math.round(x), Math.round(y), st.s, st.s);
    }
    ctx.globalAlpha = 1;

    ctx.setTransform(s, 0, 0, s, W / 2 - this.camX * s + sx, H / 2 - this.camY * s + sy);
    ctx.imageSmoothingEnabled = false;

    const halfW = W / (2 * s);
    const halfH = H / (2 * s);
    const minX = Math.max(0, Math.floor(this.camX - halfW - 32));
    const minY = Math.max(0, Math.floor(this.camY - halfH - 32));
    const maxX = Math.min(this.imageW, Math.ceil(this.camX + halfW + 32));
    const maxY = Math.min(this.imageH, Math.ceil(this.camY + halfH + 32));
    if (maxX > minX && maxY > minY) {
      ctx.drawImage(this.slice, minX, minY, maxX - minX, maxY - minY, minX, minY, maxX - minX, maxY - minY);
    }

    ctx.drawImage(this.dugCanvas, DUG_MIN_X * 16, 0);
    for (const art of this.artworks) {
      ctx.fillStyle = this.wallPattern;
      ctx.fillRect(art.x * 16, (art.y - 1) * 16, art.width * 16, (art.height + 2) * 16);
      ctx.fillStyle = '#17130f';
      ctx.fillRect(art.x * 16 - 2, art.y * 16 - 2, art.width * 16 + 4, art.height * 16 + 4);
      ctx.drawImage(art.image, art.x * 16, art.y * 16, art.width * 16, art.height * 16);
      ctx.font = '8px sans-serif';
      ctx.textBaseline = 'top';
      ctx.fillStyle = '#fff';
      ctx.fillText(art.name, art.x * 16, (art.y + art.height) * 16 + 4);
    }
    const unit = this.dpr / s;
    for (const tier of this.thresholds) {
      const y = tier.row * 16;
      if (y < minY - 24 || y > maxY + 24) continue;
      ctx.strokeStyle = tier.color;
      ctx.lineWidth = 3 * unit;
      ctx.beginPath();
      ctx.moveTo(this.camX - halfW, y);
      ctx.lineTo(this.camX + halfW, y);
      ctx.stroke();
    }
    let nextLabelTop = Infinity;
    for (let i = this.thresholds.length - 1; i >= 0; i--) {
      const tier = this.thresholds[i], y = tier.row * 16;
      if (y < minY - 24 || y > maxY + 24) continue;
      const top = Math.min(y - 27 * unit, nextLabelTop - 28 * unit);
      nextLabelTop = top;
      ctx.font = `bold ${15 * unit}px sans-serif`;
      ctx.textBaseline = "bottom";
      const label = `${tier.label} · +${tier.blocks} blocks`;
      const x = this.camX - halfW + 12 * unit;
      const textWidth = ctx.measureText(label).width;
      ctx.fillStyle = "rgba(8,7,13,.86)";
      ctx.fillRect(x - 6 * unit, top, textWidth + 12 * unit, 26 * unit);
      ctx.fillStyle = tier.color;
      ctx.fillText(label, x, top + 21 * unit);
    }

    for (const p of this.particles) {
      if (p.kind === "debris") {
        ctx.globalAlpha = Math.min(1, p.life / 0.25);
        ctx.fillStyle = p.color;
        ctx.fillRect(p.x, p.y, p.size, p.size);
      } else {
        const a = Math.max(0, p.life / p.maxLife);
        if (a <= 0) continue;
        ctx.save();
        ctx.globalAlpha = p.add ? a * 0.9 : a * 0.68;
        if (p.add) ctx.globalCompositeOperation = "lighter";
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        const sz = p.size * (p.kind === "smoke" ? 1 : 0.7 + (1 - a) * 0.8);
        ctx.drawImage(p.img, -sz / 2, -sz / 2, sz, sz);
        ctx.restore();
      }
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = "source-over";

    const now = performance.now();
    if (this.idleRow !== null && !this.tnts.length) {
      ctx.save();
      ctx.translate((this.world.shaftX + .5) * 16, this.idleRow * 16);
      ctx.drawImage(this.tntSide, -8, -8, 16, 16);
      ctx.drawImage(this.tntTop, -8, -11, 16, 3);
      if (this.idleMotion) {
        ctx.globalAlpha = .12 + .32 * (1 + Math.sin(now / 180)) / 2;
        ctx.fillStyle = '#fff';
        ctx.fillRect(-8, -8, 16, 16);
      }
      ctx.restore();
    }
    for (const t of this.tnts) {
      const px = t.x * 16;
      const py = t.y * 16;
      const elapsed = now - t.start;
      const fusing = elapsed >= t.fallMs;
      ctx.save();
      ctx.translate(px, py);
      if (this.glow) {
        ctx.shadowColor = this.glow;
        ctx.shadowBlur = 5 + 4 * (1 + Math.sin(now / 350));
      }
      const wob = Math.sin(now / 70 + t.start) * 0.04;
      ctx.rotate(wob);
      ctx.drawImage(this.tntSide, -8, -8, 16, 16);
      ctx.drawImage(this.tntTop, -8, -11, 16, 3);
      if (fusing) {
        const blink = (Math.sin(now / 38 + t.start) + 1) * 0.5;
        ctx.globalAlpha = 0.2 + blink * 0.55;
        ctx.fillStyle = "#fff";
        ctx.fillRect(-8, -8, 16, 16);
        ctx.globalAlpha = 1;
        const spark = 4 + Math.random() * 5;
        ctx.drawImage(this.flame, -spark / 2, -14 - spark * 0.6, spark, spark);
      }
      ctx.restore();
    }

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    if (this.flash > 0.01) {
      ctx.fillStyle = `rgba(255, 196, 110, ${this.flash * 0.12})`;
      ctx.fillRect(0, 0, W, H);
    }
    if (this.dust > 0.01) {
      ctx.fillStyle = `rgba(200, 175, 130, ${this.dust * 0.02})`;
      ctx.fillRect(0, 0, W, H);
    }
  }
}

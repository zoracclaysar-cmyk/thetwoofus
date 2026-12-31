export interface ConfettiParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  width: number;
  height: number;
  color: string;
  rotation: number;
  rotationSpeed: number;
  tilt: number;
  tiltSpeed: number;
  drag: number;
  gravity: number;
  opacity: number;
  decay: number;
  shape: 'ribbon' | 'foil' | 'star' | 'spark';
}

const PALETTE = [
  '#E6C687', // Champagne Gold
  '#F5E5C0', // Pale Gold
  '#F7F3EB', // Warm Ivory
  '#D89A8A', // Rose Champagne
  '#C9A255', // Antique Brass
  '#E8D3B5', // Soft Linen
];

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export class ConfettiEngine {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private particles: ConfettiParticle[] = [];
  private rafId: number | null = null;
  private lastTime = 0;
  private width = 0;
  private height = 0;
  private dpr = 1;
  private maxParticles = 420;
  private onActiveChange?: (count: number) => void;

  constructor(canvas: HTMLCanvasElement, onActiveChange?: (count: number) => void) {
    this.canvas = canvas;
    const context = canvas.getContext('2d');
    if (!context) {
      throw new Error('2D canvas context unavailable');
    }
    this.ctx = context;
    this.onActiveChange = onActiveChange;
    this.resize();
  }

  resize(): void {
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.width = window.innerWidth;
    this.height = window.innerHeight;
    this.canvas.width = Math.floor(this.width * this.dpr);
    this.canvas.height = Math.floor(this.height * this.dpr);
    this.canvas.style.width = `${this.width}px`;
    this.canvas.style.height = `${this.height}px`;
    this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
  }

  launchBurst(seed: number, intensity: 'standard' | 'finale' = 'standard'): void {
    const rand = mulberry32(seed);
    const countPerCannon = intensity === 'finale' ? 95 : 58;
    const cannons = [
      { x: this.width * 0.14, y: this.height * 0.92, baseAngle: -Math.PI * 0.34 },
      { x: this.width * 0.86, y: this.height * 0.92, baseAngle: -Math.PI * 0.66 },
    ];

    for (const cannon of cannons) {
      for (let i = 0; i < countPerCannon; i++) {
        const spread = (rand() - 0.5) * 0.78;
        const angle = cannon.baseAngle + spread;
        const speed = (intensity === 'finale' ? 14 : 11) + rand() * 11;
        const shapeRoll = rand();
        const shape: ConfettiParticle['shape'] =
          shapeRoll < 0.48 ? 'ribbon' : shapeRoll < 0.84 ? 'foil' : 'star';

        this.pushParticle({
          x: cannon.x + (rand() - 0.5) * 24,
          y: cannon.y + (rand() - 0.5) * 18,
          vx: Math.cos(angle) * speed * (this.width < 640 ? 0.78 : 1),
          vy: Math.sin(angle) * speed * (this.height < 700 ? 0.84 : 1),
          width: shape === 'ribbon' ? 5 + rand() * 4 : 6 + rand() * 5,
          height: shape === 'ribbon' ? 14 + rand() * 10 : 6 + rand() * 4,
          color: PALETTE[Math.floor(rand() * PALETTE.length)] ?? '#E6C687',
          rotation: rand() * Math.PI * 2,
          rotationSpeed: (rand() - 0.5) * 0.22,
          tilt: rand() * Math.PI * 2,
          tiltSpeed: 0.08 + rand() * 0.12,
          drag: 0.978 + rand() * 0.012,
          gravity: 0.2 + rand() * 0.08,
          opacity: 1,
          decay: intensity === 'finale' ? 0.0022 + rand() * 0.002 : 0.003 + rand() * 0.0024,
          shape,
        });
      }
    }

    if (intensity === 'finale') {
      // High-sky golden shower burst centered above the clock
      this.spawnSkyBurst(this.width * 0.5, this.height * 0.26, 65, rand);
    }

    this.ensureLoop();
  }

  spawnSkyBurst(cx: number, cy: number, count: number, rand: () => number = Math.random): void {
    for (let i = 0; i < count; i++) {
      const angle = (Math.PI * 2 * i) / count + (rand() - 0.5) * 0.2;
      const speed = 2.5 + rand() * 6.5;
      this.pushParticle({
        x: cx,
        y: cy,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 1.2,
        width: 3 + rand() * 3,
        height: 3 + rand() * 3,
        color: PALETTE[Math.floor(rand() * PALETTE.length)] ?? '#F7F3EB',
        rotation: rand() * Math.PI * 2,
        rotationSpeed: (rand() - 0.5) * 0.18,
        tilt: rand() * Math.PI,
        tiltSpeed: 0.1,
        drag: 0.96,
        gravity: 0.1,
        opacity: 1,
        decay: 0.01 + rand() * 0.008,
        shape: 'spark',
      });
    }
    this.ensureLoop();
  }

  spawnAmbientSpark(): void {
    const x = Math.random() * this.width;
    const y = this.height * (0.2 + Math.random() * 0.65);
    this.pushParticle({
      x,
      y,
      vx: (Math.random() - 0.5) * 1.1,
      vy: -0.9 - Math.random() * 1.4,
      width: 2.5 + Math.random() * 2,
      height: 2.5 + Math.random() * 2,
      color: Math.random() > 0.35 ? '#E6C687' : '#F7F3EB',
      rotation: 0,
      rotationSpeed: 0.04,
      tilt: 0,
      tiltSpeed: 0.05,
      drag: 0.992,
      gravity: -0.01,
      opacity: 0.95,
      decay: 0.018 + Math.random() * 0.012,
      shape: 'spark',
    });
    this.ensureLoop();
  }

  private pushParticle(p: ConfettiParticle): void {
    if (this.particles.length >= this.maxParticles) {
      this.particles.shift();
    }
    this.particles.push(p);
  }

  private ensureLoop(): void {
    if (this.rafId !== null) return;
    this.lastTime = performance.now();
    this.onActiveChange?.(this.particles.length);
    const tick = (now: number) => {
      const dt = Math.min(2.2, Math.max(0.5, (now - this.lastTime) / 16.667));
      this.lastTime = now;
      this.updateAndDraw(dt);
      if (this.particles.length > 0) {
        this.rafId = requestAnimationFrame(tick);
      } else {
        this.rafId = null;
        this.onActiveChange?.(0);
      }
    };
    this.rafId = requestAnimationFrame(tick);
  }

  private updateAndDraw(dt: number): void {
    const ctx = this.ctx;
    ctx.clearRect(0, 0, this.width, this.height);

    const surviving: ConfettiParticle[] = [];
    for (const p of this.particles) {
      p.vx *= Math.pow(p.drag, dt);
      p.vy *= Math.pow(p.drag, dt);
      p.vy += p.gravity * dt;
      p.tilt += p.tiltSpeed * dt;
      p.rotation += p.rotationSpeed * dt;
      // Subtle flutter drift for tumbling foil & ribbons
      p.x += (p.vx + Math.sin(p.tilt) * 0.55) * dt;
      p.y += p.vy * dt;
      p.opacity -= p.decay * dt;

      if (p.opacity <= 0.02 || p.y > this.height + 60) {
        continue;
      }
      surviving.push(p);

      ctx.save();
      ctx.globalAlpha = Math.max(0, Math.min(1, p.opacity));
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rotation);
      ctx.fillStyle = p.color;

      if (p.shape === 'spark') {
        ctx.beginPath();
        ctx.arc(0, 0, p.width * 0.6, 0, Math.PI * 2);
        ctx.fill();
      } else if (p.shape === 'star') {
        this.drawFourPointStar(ctx, p.width * 0.9);
      } else {
        const flipScale = Math.cos(p.tilt);
        ctx.scale(1, Math.max(0.18, Math.abs(flipScale)));
        ctx.fillRect(-p.width / 2, -p.height / 2, p.width, p.height);
      }
      ctx.restore();
    }

    this.particles = surviving;
  }

  private drawFourPointStar(ctx: CanvasRenderingContext2D, r: number): void {
    ctx.beginPath();
    ctx.moveTo(0, -r);
    ctx.lineTo(r * 0.28, -r * 0.28);
    ctx.lineTo(r, 0);
    ctx.lineTo(r * 0.28, r * 0.28);
    ctx.lineTo(0, r);
    ctx.lineTo(-r * 0.28, r * 0.28);
    ctx.lineTo(-r, 0);
    ctx.lineTo(-r * 0.28, -r * 0.28);
    ctx.closePath();
    ctx.fill();
  }

  clear(): void {
    this.particles = [];
    this.ctx.clearRect(0, 0, this.width, this.height);
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    this.onActiveChange?.(0);
  }

  destroy(): void {
    this.clear();
  }
}

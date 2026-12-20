// Shared procedural art for the hero scenes (2D canvas and 3D).

export function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * A small "photo" in the palette, rendered once per seed and cached. Four kinds so the roll looks
 * like a real camera roll: mountains, a city at night, the sea at sunset, and bokeh lights.
 * Moods: blue hour, dusk, golden light, night.
 */
export function paintPhoto(seed: number, size = 160): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d')!;
  const rnd = mulberry32(seed);
  const moods = [
    { sky: ['#1b2a4a', '#4a79bb', '#a9c4e8'], ridge: ['#22324f', '#151f33', '#0b111d'], sun: '#e6f1ff' },
    { sky: ['#2a1630', '#b5462c', '#ffb36b'], ridge: ['#4a2220', '#2a1416', '#140b0e'], sun: '#ffe0a3' },
    { sky: ['#2b2f3d', '#8a6a3a', '#ffc857'], ridge: ['#3a3326', '#221f18', '#12110d'], sun: '#fff1c9' },
    { sky: ['#0b1020', '#1a2a4f', '#33507f'], ridge: ['#141c30', '#0d1322', '#070a12'], sun: '#cfe0ff' },
  ];
  const m = moods[Math.floor(rnd() * moods.length)];
  const pick = rnd();
  const kind = pick < 0.38 ? 'mountains' : pick < 0.62 ? 'sea' : pick < 0.86 ? 'city' : 'bokeh';

  const skyFill = (horizon: number) => {
    const sky = g.createLinearGradient(0, 0, 0, horizon);
    sky.addColorStop(0, m.sky[0]);
    sky.addColorStop(0.65, m.sky[1]);
    sky.addColorStop(1, m.sky[2]);
    g.fillStyle = sky;
    g.fillRect(0, 0, size, size);
  };
  const sun = (sx: number, sy: number, sr: number) => {
    const halo = g.createRadialGradient(sx, sy, 0, sx, sy, sr * 5);
    halo.addColorStop(0, m.sun + 'aa');
    halo.addColorStop(1, m.sun + '00');
    g.fillStyle = halo;
    g.fillRect(0, 0, size, size);
    g.fillStyle = m.sun;
    g.beginPath();
    g.arc(sx, sy, sr, 0, Math.PI * 2);
    g.fill();
  };

  if (kind === 'bokeh') {
    // Night lights out of focus: dark ground, soft discs in blue, ember and gold.
    const bg = g.createLinearGradient(0, 0, size, size);
    bg.addColorStop(0, '#0b0d16');
    bg.addColorStop(1, m.ridge[1]);
    g.fillStyle = bg;
    g.fillRect(0, 0, size, size);
    const hues = ['#7ea6e0', '#ff7a5c', '#ffc857', '#e6f1ff'];
    for (let i = 0; i < 16; i++) {
      const x = rnd() * size, y = rnd() * size, r = size * (0.04 + rnd() * 0.12);
      const col = hues[Math.floor(rnd() * hues.length)];
      const d = g.createRadialGradient(x, y, r * 0.2, x, y, r);
      d.addColorStop(0, col + '88');
      d.addColorStop(0.8, col + '55');
      d.addColorStop(1, col + '00');
      g.fillStyle = d;
      g.beginPath();
      g.arc(x, y, r, 0, Math.PI * 2);
      g.fill();
    }
    return c;
  }

  if (kind === 'sea') {
    const horizon = size * (0.52 + rnd() * 0.1);
    skyFill(horizon);
    const sx = size * (0.3 + rnd() * 0.4), sr = size * (0.06 + rnd() * 0.04);
    sun(sx, horizon - sr * 0.6, sr);
    const water = g.createLinearGradient(0, horizon, 0, size);
    water.addColorStop(0, m.sky[1]);
    water.addColorStop(1, m.ridge[2]);
    g.fillStyle = water;
    g.fillRect(0, horizon, size, size - horizon);
    // Sun glitter breaking up toward the viewer.
    g.fillStyle = m.sun + '88';
    for (let i = 0; i < 14; i++) {
      const y = horizon + 3 + i * (size - horizon) / 14;
      const w = sr * (0.8 + i * 0.25) * (0.5 + rnd());
      g.fillRect(sx - w / 2 + (rnd() - 0.5) * sr, y, w, 1.6);
    }
    return c;
  }

  if (kind === 'city') {
    const horizon = size * 0.62;
    skyFill(horizon);
    if (rnd() < 0.6) sun(size * (0.15 + rnd() * 0.7), size * (0.18 + rnd() * 0.2), size * 0.04);
    let x = -4;
    while (x < size) {
      const w = size * (0.08 + rnd() * 0.12);
      const h = size * (0.22 + rnd() * 0.45);
      g.fillStyle = rnd() < 0.5 ? m.ridge[1] : m.ridge[2];
      g.fillRect(x, size - h, w, h);
      // Lit windows
      for (let wy = size - h + 5; wy < size - 4; wy += 6) {
        for (let wx = x + 3; wx < x + w - 3; wx += 5) {
          if (rnd() < 0.32) {
            g.fillStyle = rnd() < 0.75 ? '#ffc85799' : '#7ea6e099';
            g.fillRect(wx, wy, 2, 2.5);
          }
        }
      }
      x += w + 1;
    }
    return c;
  }

  // Mountains, sometimes with a lake.
  const horizon = size * (0.5 + rnd() * 0.15);
  skyFill(horizon);
  const sx = size * (0.2 + rnd() * 0.6), sy = horizon * (0.35 + rnd() * 0.4), sr = size * (0.05 + rnd() * 0.05);
  sun(sx, sy, sr);
  for (let layer = 0; layer < 3; layer++) {
    const base = horizon + layer * size * 0.08 - size * 0.06;
    const amp = size * (0.05 + layer * 0.03) * (0.6 + rnd());
    const f1 = 1 + rnd() * 3, f2 = 4 + rnd() * 6, ph = rnd() * 10;
    g.fillStyle = m.ridge[layer];
    g.beginPath();
    g.moveTo(0, size);
    for (let px = 0; px <= size; px += 2) {
      const u = px / size;
      g.lineTo(px, base - amp * (0.6 * Math.sin(u * f1 * Math.PI + ph) + 0.4 * Math.sin(u * f2 * Math.PI + ph * 2)));
    }
    g.lineTo(size, size);
    g.closePath();
    g.fill();
  }
  if (rnd() < 0.4) {
    const wy = size * 0.78;
    const water = g.createLinearGradient(0, wy, 0, size);
    water.addColorStop(0, m.sky[1] + 'cc');
    water.addColorStop(1, m.ridge[2]);
    g.fillStyle = water;
    g.fillRect(0, wy, size, size - wy);
    g.fillStyle = m.sun + '66';
    for (let i = 0; i < 6; i++) g.fillRect(sx - sr * (1.6 - i * 0.2), wy + 4 + i * 5, sr * (3.2 - i * 0.4), 2);
  }
  return c;
}

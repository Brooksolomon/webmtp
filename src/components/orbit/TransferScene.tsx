'use client';

import { useEffect, useRef } from 'react';
import { paintPhoto } from './scene-art';

/**
 * The landing hero: a phone and a Mac folder joined by one USB cable. Photos are picked on the
 * phone, arc down into the port, and travel the cable as blue light into the Mac; now and then a
 * file goes the other way in ember. The gold link node on the cable is the live accent: `energy`
 * (0..1, e.g. hovering Connect) speeds the traffic and lights the cable.
 *
 * mode="waiting" (the connect screen) moves no files. Instead the phone acts out the one step
 * people miss: the "Charging this device via USB" notification is tapped and File transfer chosen.
 *
 * Everything is drawn on one 2D canvas in a fixed 1000x900 scene scaled to fit.
 */

const W = 1000;
const H = 900;

const C = {
  approach: '#e6f1ff',
  dim: '#a7b3c6',
  faint: '#8792a6',
  blue: '#7ea6e0',
  emberSoft: '#ff7a5c',
  gold: '#ffc857',
};

// ——— Scene geometry (logical units) ———
const PHONE = { x: 70, y: 140, w: 270, h: 560, r: 32 };
const SCREEN = { x: PHONE.x + 11, y: PHONE.y + 11, w: PHONE.w - 22, h: PHONE.h - 22, r: 22 };
const GRID = { x: SCREEN.x + 12, y: SCREEN.y + 112, cols: 3, gap: 5 };
const TILE = (SCREEN.w - 24 - GRID.gap * 2) / 3;
const GRID_ROWS = 5;
const GRID_SLOTS = GRID.cols * GRID_ROWS;
const MAC = { x: 410, y: 96, w: 560, h: 460, r: 16 };
const SIDEBAR = 150;
const LIST = { x: MAC.x + SIDEBAR + 20, right: MAC.x + MAC.w - 22, y: MAC.y + 96, rowH: 36, maxRows: 9 };

type Pt = { x: number; y: number };
type TileKind = 'photo' | 'video' | 'doc';

interface Tile { id: number; kind: TileKind; seed: number; label?: string; slot: number; x: number; y: number; born: number; picked: number }
interface Row { id: number; name: string; size: string; dir: 'in' | 'out'; seed: number; progress: number; slot: number; y: number; born: number; flash: number; leaving?: boolean }
interface Packet {
  dir: 'in' | 'out'; t: number; phase: 'select' | 'lift' | 'cable';
  seed: number; kind: TileKind; name: string; size: string; label?: string;
  tileId?: number; rowId?: number; passedLink?: boolean;
}
interface Spark { x: number; y: number; vx: number; vy: number; life: number; max: number; color: 'blue' | 'ember' | 'gold' }
interface Ring { t: number }

const UPLOADS = [
  { name: 'boarding-pass.pdf', size: '184 KB', label: 'PDF' },
  { name: 'slides-final.key', size: '12.4 MB', label: 'KEY' },
  { name: 'ringtone.mp3', size: '1.1 MB', label: 'MP3' },
  { name: 'notes.txt', size: '8 KB', label: 'TXT' },
  { name: 'tickets.pdf', size: '96 KB', label: 'PDF' },
];

const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const easeInOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const easeOut = (t: number) => 1 - Math.pow(1 - t, 3);
const easeIn = (t: number) => t * t * t;
const easeOutBack = (t: number) => {
  const c1 = 1.9, c3 = c1 + 1;
  return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
};

function tilePos(slot: number): Pt {
  const col = slot % GRID.cols;
  const row = Math.floor(slot / GRID.cols);
  return { x: GRID.x + col * (TILE + GRID.gap), y: GRID.y + row * (TILE + GRID.gap) };
}

/** Samples the cable: phone port, down and across, up into the Mac. Sways slightly. */
function buildCable(phoneOff: Pt, macOff: Pt, sway: number) {
  const a = { x: PHONE.x + PHONE.w / 2 + phoneOff.x, y: PHONE.y + PHONE.h + 22 + phoneOff.y };
  const d = { x: MAC.x + 260 + macOff.x, y: MAC.y + MAC.h + 22 + macOff.y };
  const b = { x: a.x + 20 + sway * 4, y: 882 + sway * 7 };
  const c = { x: d.x - 20 + sway * 4, y: 878 - sway * 5 };
  const N = 160;
  const pts: Pt[] = [];
  const lens: number[] = [0];
  for (let i = 0; i <= N; i++) {
    const t = i / N;
    const mt = 1 - t;
    const x = mt * mt * mt * a.x + 3 * mt * mt * t * b.x + 3 * mt * t * t * c.x + t * t * t * d.x;
    const y = mt * mt * mt * a.y + 3 * mt * mt * t * b.y + 3 * mt * t * t * c.y + t * t * t * d.y;
    if (i > 0) lens.push(lens[i - 1] + Math.hypot(x - pts[i - 1].x, y - pts[i - 1].y));
    pts.push({ x, y });
  }
  const total = lens[N];
  const at = (u: number): Pt => {
    const s = clamp(u) * total;
    let lo = 0, hi = N;
    while (lo < hi - 1) {
      const mid = (lo + hi) >> 1;
      if (lens[mid] < s) lo = mid; else hi = mid;
    }
    const f = (s - lens[lo]) / (lens[hi] - lens[lo] || 1);
    return { x: pts[lo].x + (pts[hi].x - pts[lo].x) * f, y: pts[lo].y + (pts[hi].y - pts[lo].y) * f };
  };
  return { pts, at, start: a, end: d };
}

function glowSprite(color: string, size = 64): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  grad.addColorStop(0, '#ffffff');
  grad.addColorStop(0.12, color);
  grad.addColorStop(0.35, color + '88');
  grad.addColorStop(1, color + '00');
  g.fillStyle = grad;
  g.fillRect(0, 0, size, size);
  return c;
}

export function TransferScene({
  energy = 0,
  mode = 'demo',
  className,
}: {
  energy?: number;
  mode?: 'demo' | 'waiting';
  className?: string;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const energyRef = useRef(energy);
  const modeRef = useRef(mode);

  useEffect(() => { energyRef.current = energy; }, [energy]);
  useEffect(() => { modeRef.current = mode; }, [mode]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const css = getComputedStyle(document.body);
    const sans = css.getPropertyValue('--font-geist-sans').trim() || 'system-ui, sans-serif';
    const mono = css.getPropertyValue('--font-geist-mono').trim() || 'ui-monospace, monospace';
    const display = css.getPropertyValue('--font-saira').trim() || sans;

    const sprites = { blue: glowSprite(C.blue), ember: glowSprite(C.emberSoft), gold: glowSprite(C.gold) };
    const art = new Map<number, HTMLCanvasElement>();
    const photo = (seed: number) => {
      let a = art.get(seed);
      if (!a) { a = paintPhoto(seed); art.set(seed, a); }
      return a;
    };

    // ——— State ———
    let nextId = 1;
    let seedCounter = 7;
    const tiles: Tile[] = [];
    for (let i = 0; i < GRID_SLOTS; i++) {
      const p = tilePos(i);
      tiles.push({ id: nextId++, kind: i === 4 || i === 11 ? 'video' : 'photo', seed: seedCounter++ * 977, slot: i, x: p.x, y: p.y, born: -10, picked: -10 });
    }
    const rows: Row[] = [];
    ([
      ['IMG_2041.jpg', '3.1 MB'], ['IMG_2040.jpg', '2.8 MB'], ['VID_2039.mp4', '214 MB'], ['IMG_2036.jpg', '3.4 MB'],
      ['IMG_2035.jpg', '2.6 MB'], ['IMG_2031.jpg', '4.0 MB'],
    ] as const).forEach(([name, size], i) => rows.push({
      id: nextId++, name, size, dir: 'in', seed: seedCounter++ * 977, progress: 1, slot: i, y: LIST.y + i * LIST.rowH, born: -10, flash: -10,
    }));
    const packets: Packet[] = [];
    const sparks: Spark[] = [];
    const rings: Ring[] = [];
    const dust: { u: number; dir: 1 | -1; speed: number; a: number }[] = [];
    let photoCounter = 2042;
    let uploadIndex = 0;
    let nextDownload = 1.2;
    let nextUpload = 4.5;
    let e = energyRef.current;
    let pulseU = 0;

    const pointer = { x: 0, y: 0, tx: 0, ty: 0 };
    const onPointer = (ev: PointerEvent) => {
      pointer.tx = (ev.clientX / window.innerWidth) * 2 - 1;
      pointer.ty = (ev.clientY / window.innerHeight) * 2 - 1;
    };
    window.addEventListener('pointermove', onPointer, { passive: true });

    // ——— Sizing ———
    let scale = 1, ox = 0, oy = 0, dpr = 1;
    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      scale = Math.min(rect.width / W, rect.height / H);
      // Text in the scene is small, so render a little above device pixels when the scene is scaled down.
      dpr = Math.min((window.devicePixelRatio || 1) * (scale < 0.75 ? 1.5 : 1), 3);
      canvas.width = Math.max(1, Math.round(rect.width * dpr));
      canvas.height = Math.max(1, Math.round(rect.height * dpr));
      ox = (rect.width - W * scale) / 2;
      oy = (rect.height - H * scale) / 2;
    };
    resize();

    // ——— Events ———
    const burst = (at: Pt, color: Spark['color'], n: number) => {
      for (let i = 0; i < n; i++) {
        const a = -Math.PI / 2 + (Math.random() - 0.5) * Math.PI * 1.4;
        const v = 60 + Math.random() * 140;
        sparks.push({ x: at.x, y: at.y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 0, max: 0.4 + Math.random() * 0.35, color });
      }
    };

    const spawnDownload = () => {
      const busy = new Set(packets.map(p => p.tileId));
      const candidates = tiles.filter(t => t.slot < GRID_SLOTS - 3 && t.kind !== 'doc' && !busy.has(t.id));
      const tile = candidates[Math.floor(Math.random() * candidates.length)];
      if (!tile) return;
      const n = photoCounter++;
      const video = tile.kind === 'video';
      packets.push({
        dir: 'in', t: 0, phase: 'select', seed: tile.seed, kind: tile.kind, tileId: tile.id,
        name: video ? `VID_${n}.mp4` : `IMG_${n}.jpg`,
        size: video ? `${(120 + Math.random() * 180).toFixed(0)} MB` : `${(2.1 + Math.random() * 2.6).toFixed(1)} MB`,
      });
    };

    const pushRow = (row: Omit<Row, 'slot' | 'y'>) => {
      rows.forEach(r => { if (!r.leaving) r.slot += 1; });
      const created: Row = { ...row, slot: 0, y: LIST.y - LIST.rowH * 0.6 };
      rows.push(created);
      return created;
    };

    const spawnUpload = (time: number) => {
      const u = UPLOADS[uploadIndex++ % UPLOADS.length];
      const row = pushRow({ id: nextId++, name: u.name, size: u.size, dir: 'out', seed: 0, progress: 1, born: time, flash: time });
      packets.push({ dir: 'out', t: 0, phase: 'select', seed: 0, kind: 'doc', name: u.name, size: u.size, label: u.label, rowId: row.id });
    };

    const landDownload = (p: Packet, time: number) => {
      pushRow({ id: nextId++, name: p.name, size: p.size, dir: 'in', seed: p.seed, progress: 0, born: time, flash: time });
    };

    const landUpload = (p: Packet, time: number) => {
      tiles.forEach(t => {
        t.slot += 1;
        // Tiles that wrap to the next row slide in from the screen edge, not diagonally.
        if (t.slot % GRID.cols === 0) {
          const pos = tilePos(t.slot);
          t.x = pos.x - (TILE + GRID.gap);
          t.y = pos.y;
        }
      });
      for (let i = tiles.length - 1; i >= 0; i--) if (tiles[i].slot >= GRID_SLOTS + 3) tiles.splice(i, 1);
      const pos = tilePos(0);
      tiles.push({ id: nextId++, kind: 'doc', seed: 0, label: p.label, slot: 0, x: pos.x, y: pos.y, born: time, picked: -10 });
    };

    // ——— Drawing: shared ———
    const drawTileArt = (kind: TileKind, seed: number, label: string | undefined, x: number, y: number, s: number) => {
      ctx.save();
      ctx.beginPath();
      ctx.roundRect(x, y, s, s, Math.min(6, s * 0.12));
      ctx.clip();
      if (kind === 'doc') {
        const g = ctx.createLinearGradient(x, y, x, y + s);
        g.addColorStop(0, '#2a1712');
        g.addColorStop(1, '#140c0b');
        ctx.fillStyle = g;
        ctx.fillRect(x, y, s, s);
        // Page with a folded corner.
        const pw = s * 0.42, ph = s * 0.52, px = x + (s - pw) / 2, py = y + s * 0.14, fold = pw * 0.3;
        ctx.fillStyle = 'rgba(255,122,92,0.16)';
        ctx.strokeStyle = 'rgba(255,122,92,0.8)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(px, py);
        ctx.lineTo(px + pw - fold, py);
        ctx.lineTo(px + pw, py + fold);
        ctx.lineTo(px + pw, py + ph);
        ctx.lineTo(px, py + ph);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        if (s > 30) {
          ctx.fillStyle = C.emberSoft;
          ctx.font = `600 ${s * 0.13}px ${mono}`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'alphabetic';
          ctx.fillText(label ?? 'DOC', x + s / 2, y + s - s * 0.1);
        }
      } else {
        ctx.drawImage(photo(seed), x, y, s, s);
        if (kind === 'video' && s > 30) {
          const bg = ctx.createLinearGradient(x, y + s * 0.6, x, y + s);
          bg.addColorStop(0, 'rgba(0,0,0,0)');
          bg.addColorStop(1, 'rgba(0,0,0,0.6)');
          ctx.fillStyle = bg;
          ctx.fillRect(x, y + s * 0.6, s, s * 0.4);
          ctx.fillStyle = 'rgba(230,241,255,0.95)';
          ctx.font = `500 ${s * 0.12}px ${mono}`;
          ctx.textAlign = 'right';
          ctx.textBaseline = 'alphabetic';
          ctx.fillText('0:42', x + s - 5, y + s - 5);
          ctx.beginPath();
          ctx.moveTo(x + 6, y + s - 13);
          ctx.lineTo(x + 13, y + s - 9);
          ctx.lineTo(x + 6, y + s - 5);
          ctx.fill();
        }
      }
      ctx.restore();
    };

    // ——— Drawing: phone ———
    const drawStatusBar = () => {
      const y = SCREEN.y + 20;
      ctx.fillStyle = C.approach;
      ctx.font = `500 12px ${sans}`;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText('10:24', SCREEN.x + 20, y);
      // Centred punch-hole camera
      ctx.fillStyle = '#000';
      ctx.beginPath();
      ctx.arc(SCREEN.x + SCREEN.w / 2, y, 6, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(126,166,224,0.25)';
      ctx.lineWidth = 1;
      ctx.stroke();
      const rx = SCREEN.x + SCREEN.w - 20;
      ctx.fillStyle = C.approach;
      // Wi-Fi: a filled fan
      ctx.beginPath();
      ctx.moveTo(rx - 46, y + 5);
      ctx.arc(rx - 46, y + 5, 10, Math.PI * 1.25, Math.PI * 1.75);
      ctx.closePath();
      ctx.fill();
      // Cellular: a solid right triangle
      ctx.beginPath();
      ctx.moveTo(rx - 30, y + 5);
      ctx.lineTo(rx - 18, y + 5);
      ctx.lineTo(rx - 18, y - 6);
      ctx.closePath();
      ctx.fill();
      // Battery: upright, mostly full
      ctx.strokeStyle = 'rgba(230,241,255,0.75)';
      ctx.beginPath();
      ctx.roundRect(rx - 10, y - 6, 8, 13, 1.5);
      ctx.stroke();
      ctx.fillRect(rx - 7.5, y - 8, 3, 2);
      ctx.fillRect(rx - 8.5, y - 3, 5, 8.5);
    };

    /** The Android USB notification; on the connect screen it acts out choosing File transfer. */
    const drawNotification = (time: number, waiting: boolean) => {
      let show: number, tapAt = -1, chosen: boolean;
      if (waiting) {
        const t = time % 7;
        show = t < 0.5 ? easeOut(t / 0.5) : t > 6.4 ? 1 - easeIn((t - 6.4) / 0.6) : 1;
        chosen = t > 3.1;
        if (t > 2.2 && t < 3.2) tapAt = t - 2.2;
      } else {
        const t = time % 18;
        show = t < 0.6 ? easeOut(t / 0.6) : t < 4 ? 1 : t < 4.6 ? 1 - easeIn((t - 4) / 0.6) : 0;
        chosen = true;
      }
      if (show <= 0) return;
      const title = chosen ? 'USB file transfer turned on' : 'Charging this device via USB';
      const body = 'Tap for more options';
      const w = SCREEN.w - 16, h = 66;
      const x = SCREEN.x + 8;
      const y = SCREEN.y + 36 - (1 - show) * (h + 40);
      ctx.save();
      ctx.globalAlpha = clamp(show * 1.4);
      ctx.shadowColor = 'rgba(0,0,0,0.6)';
      ctx.shadowBlur = 18;
      ctx.shadowOffsetY = 6;
      ctx.beginPath();
      ctx.roundRect(x, y, w, h, 20);
      ctx.fillStyle = '#171a24';
      ctx.fill();
      ctx.shadowColor = 'transparent';
      ctx.strokeStyle = chosen ? 'rgba(255,200,87,0.55)' : 'rgba(135,146,166,0.35)';
      ctx.lineWidth = 1;
      ctx.stroke();
      // Header: small USB icon, "Android System · now"
      const ix = x + 20, iy = y + 17;
      ctx.beginPath();
      ctx.arc(ix, iy, 8, 0, Math.PI * 2);
      ctx.fillStyle = chosen ? C.gold : C.dim;
      ctx.fill();
      ctx.strokeStyle = '#171a24';
      ctx.lineWidth = 1.4;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(ix, iy + 4.5);
      ctx.lineTo(ix, iy - 4.5);
      ctx.moveTo(ix - 2, iy - 2.5);
      ctx.lineTo(ix, iy - 4.5);
      ctx.lineTo(ix + 2, iy - 2.5);
      ctx.moveTo(ix, iy + 1);
      ctx.lineTo(ix - 3, iy - 1.5);
      ctx.moveTo(ix, iy + 2.5);
      ctx.lineTo(ix + 3, iy);
      ctx.stroke();
      ctx.fillStyle = C.faint;
      ctx.font = `400 10px ${sans}`;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText('Android System · now', x + 34, iy);
      ctx.fillStyle = C.approach;
      ctx.font = `600 12px ${sans}`;
      ctx.textBaseline = 'alphabetic';
      ctx.fillText(title, x + 14, y + 43);
      ctx.fillStyle = chosen ? C.gold : C.faint;
      ctx.font = `400 11px ${sans}`;
      ctx.fillText(body, x + 14, y + 58);
      if (tapAt >= 0) {
        const tx = x + w * 0.62, ty = y + h / 2;
        ctx.globalAlpha = (1 - tapAt) * 0.9;
        ctx.fillStyle = 'rgba(230,241,255,0.35)';
        ctx.beginPath();
        ctx.arc(tx, ty, 8 + tapAt * 4, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = 'rgba(230,241,255,0.7)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.arc(tx, ty, 10 + tapAt * 26, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.restore();
    };

    const drawPhone = (off: Pt, time: number, waiting: boolean) => {
      ctx.save();
      ctx.translate(off.x, off.y);
      // Side buttons
      ctx.fillStyle = '#1c1f29';
      ctx.beginPath();
      ctx.roundRect(PHONE.x + PHONE.w - 1, PHONE.y + 120, 5, 46, 2);
      ctx.roundRect(PHONE.x + PHONE.w - 1, PHONE.y + 186, 5, 80, 2);
      ctx.fill();
      // Body
      ctx.save();
      ctx.shadowColor = 'rgba(0,0,0,0.7)';
      ctx.shadowBlur = 40;
      ctx.shadowOffsetY = 24;
      ctx.beginPath();
      ctx.roundRect(PHONE.x, PHONE.y, PHONE.w, PHONE.h, PHONE.r);
      const body = ctx.createLinearGradient(PHONE.x, PHONE.y, PHONE.x + PHONE.w, PHONE.y + PHONE.h);
      body.addColorStop(0, '#20232d');
      body.addColorStop(0.5, '#111319');
      body.addColorStop(1, '#0a0b10');
      ctx.fillStyle = body;
      ctx.fill();
      ctx.restore();
      // Lit rim: blue from the top-left, warming toward the bottom-right.
      const rim = ctx.createLinearGradient(PHONE.x, PHONE.y, PHONE.x + PHONE.w, PHONE.y + PHONE.h);
      rim.addColorStop(0, 'rgba(126,166,224,0.75)');
      rim.addColorStop(0.45, 'rgba(126,166,224,0.12)');
      rim.addColorStop(1, 'rgba(255,200,87,0.25)');
      ctx.strokeStyle = rim;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.roundRect(PHONE.x + 0.75, PHONE.y + 0.75, PHONE.w - 1.5, PHONE.h - 1.5, PHONE.r);
      ctx.stroke();

      // Screen
      ctx.beginPath();
      ctx.roundRect(SCREEN.x, SCREEN.y, SCREEN.w, SCREEN.h, SCREEN.r);
      ctx.fillStyle = '#05060a';
      ctx.fill();
      ctx.save();
      ctx.clip();
      drawStatusBar();
      // Material app bar: back arrow, title, overflow menu
      const barY = SCREEN.y + 60;
      ctx.strokeStyle = C.approach;
      ctx.lineWidth = 1.8;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(GRID.x + 16, barY);
      ctx.lineTo(GRID.x + 2, barY);
      ctx.moveTo(GRID.x + 8, barY - 6);
      ctx.lineTo(GRID.x + 2, barY);
      ctx.lineTo(GRID.x + 8, barY + 6);
      ctx.stroke();
      ctx.fillStyle = C.approach;
      ctx.font = `500 18px ${sans}`;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText('Camera', GRID.x + 30, barY + 1);
      for (let i = -1; i <= 1; i++) {
        ctx.beginPath();
        ctx.arc(SCREEN.x + SCREEN.w - 20, barY + i * 5.5, 1.7, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = C.faint;
      ctx.font = `400 11px ${sans}`;
      ctx.fillText('Today', GRID.x + 2, SCREEN.y + 96);
      ctx.textAlign = 'right';
      ctx.font = `400 11px ${mono}`;
      ctx.fillText(`${248 + tiles.filter(t => t.kind === 'doc').length} items`, SCREEN.x + SCREEN.w - 14, SCREEN.y + 96);

      // Grid
      for (const t of tiles) {
        const target = tilePos(t.slot);
        const k = reduced ? 1 : 0.15;
        t.x += (target.x - t.x) * k;
        t.y += (target.y - t.y) * k;
        if (t.slot >= GRID_SLOTS) continue;
        const appear = clamp((time - t.born) / 0.55);
        let s = TILE * (t.born > 0 ? Math.max(0, easeOutBack(appear)) : 1);
        const sincePick = time - t.picked;
        if (sincePick >= 0 && sincePick < 0.5) s *= 1 - 0.07 * Math.sin((sincePick / 0.5) * Math.PI);
        ctx.globalAlpha = (waiting ? 0.42 : 1) * clamp(appear * 1.5);
        drawTileArt(t.kind, t.seed, t.label, t.x + (TILE - s) / 2, t.y + (TILE - s) / 2, s);
        ctx.globalAlpha = 1;
        // Picked: gold ring and check badge.
        if (sincePick >= 0 && sincePick < 1.6) {
          const a = sincePick < 0.12 ? sincePick / 0.12 : 1 - clamp((sincePick - 1.0) / 0.6);
          ctx.save();
          ctx.globalAlpha = a;
          ctx.strokeStyle = C.gold;
          ctx.lineWidth = 2.5;
          ctx.beginPath();
          ctx.roundRect(t.x + 1, t.y + 1, TILE - 2, TILE - 2, 6);
          ctx.stroke();
          const bx = t.x + 13, by = t.y + 13;
          ctx.fillStyle = C.gold;
          ctx.beginPath();
          ctx.arc(bx, by, Math.max(0, 8 * easeOutBack(clamp(sincePick / 0.3))), 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = '#07070a';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(bx - 3.5, by);
          ctx.lineTo(bx - 1, by + 2.5);
          ctx.lineTo(bx + 3.5, by - 2.5);
          ctx.stroke();
          ctx.restore();
        }
        // A file that just arrived glows ember for a moment.
        if (t.kind === 'doc' && time - t.born < 1.4) {
          ctx.save();
          ctx.globalAlpha = 1 - clamp((time - t.born - 0.5) / 0.9);
          ctx.strokeStyle = C.emberSoft;
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.roundRect(t.x - 1, t.y - 1, TILE + 2, TILE + 2, 7);
          ctx.stroke();
          ctx.restore();
        }
      }
      // Grid fades out into Android's three-button navigation bar.
      const navH = 34;
      const fade = ctx.createLinearGradient(0, SCREEN.y + SCREEN.h - navH - 50, 0, SCREEN.y + SCREEN.h - navH);
      fade.addColorStop(0, 'rgba(5,6,10,0)');
      fade.addColorStop(1, 'rgba(5,6,10,1)');
      ctx.fillStyle = fade;
      ctx.fillRect(SCREEN.x, SCREEN.y + SCREEN.h - navH - 50, SCREEN.w, 50);
      ctx.fillStyle = '#05060a';
      ctx.fillRect(SCREEN.x, SCREEN.y + SCREEN.h - navH, SCREEN.w, navH);
      const ny = SCREEN.y + SCREEN.h - navH / 2;
      const ncx = SCREEN.x + SCREEN.w / 2;
      ctx.strokeStyle = 'rgba(230,241,255,0.7)';
      ctx.lineWidth = 1.5;
      ctx.lineJoin = 'round';
      ctx.beginPath(); // back
      ctx.moveTo(ncx - 58, ny);
      ctx.lineTo(ncx - 49, ny - 6);
      ctx.lineTo(ncx - 49, ny + 6);
      ctx.closePath();
      ctx.stroke();
      ctx.beginPath(); // home
      ctx.arc(ncx, ny, 6.5, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath(); // recents
      ctx.roundRect(ncx + 47, ny - 6, 12, 12, 1.5);
      ctx.stroke();

      drawNotification(time, waiting);

      // Glass sheen
      const sheen = ctx.createLinearGradient(SCREEN.x, SCREEN.y, SCREEN.x + SCREEN.w, SCREEN.y + SCREEN.h * 0.6);
      sheen.addColorStop(0, 'rgba(255,255,255,0.07)');
      sheen.addColorStop(0.35, 'rgba(255,255,255,0.015)');
      sheen.addColorStop(0.36, 'rgba(255,255,255,0)');
      ctx.fillStyle = sheen;
      ctx.fillRect(SCREEN.x, SCREEN.y, SCREEN.w, SCREEN.h);
      ctx.restore();

      // USB-C port
      ctx.fillStyle = '#030305';
      ctx.beginPath();
      ctx.roundRect(PHONE.x + PHONE.w / 2 - 15, PHONE.y + PHONE.h - 3, 30, 6, 3);
      ctx.fill();
      ctx.restore();
    };

    // ——— Drawing: Mac ———
    const drawMac = (off: Pt, time: number, waiting: boolean) => {
      ctx.save();
      ctx.translate(off.x, off.y);
      ctx.save();
      ctx.shadowColor = 'rgba(0,0,0,0.75)';
      ctx.shadowBlur = 50;
      ctx.shadowOffsetY = 26;
      ctx.beginPath();
      ctx.roundRect(MAC.x, MAC.y, MAC.w, MAC.h, MAC.r);
      ctx.fillStyle = 'rgba(13,14,20,0.97)';
      ctx.fill();
      ctx.restore();
      ctx.save();
      ctx.beginPath();
      ctx.roundRect(MAC.x, MAC.y, MAC.w, MAC.h, MAC.r);
      ctx.clip();
      // Sidebar
      ctx.fillStyle = 'rgba(26,31,51,0.38)';
      ctx.fillRect(MAC.x, MAC.y, SIDEBAR, MAC.h);
      ctx.strokeStyle = 'rgba(43,47,61,0.9)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(MAC.x + SIDEBAR, MAC.y);
      ctx.lineTo(MAC.x + SIDEBAR, MAC.y + MAC.h);
      ctx.stroke();
      for (let i = 0; i < 3; i++) {
        ctx.beginPath();
        ctx.arc(MAC.x + 22 + i * 19, MAC.y + 24, 5.5, 0, Math.PI * 2);
        ctx.strokeStyle = 'rgba(135,146,166,0.55)';
        ctx.stroke();
      }
      const heading = (label: string, y: number) => {
        ctx.fillStyle = C.faint;
        ctx.font = `500 9.5px ${display}`;
        ctx.letterSpacing = '2px';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillText(label, MAC.x + 16, y);
        ctx.letterSpacing = '0px';
      };
      const item = (label: string, y: number, opts: { selected?: boolean; phone?: boolean } = {}) => {
        if (opts.selected) {
          ctx.fillStyle = 'rgba(126,166,224,0.16)';
          ctx.beginPath();
          ctx.roundRect(MAC.x + 8, y - 13, SIDEBAR - 16, 26, 7);
          ctx.fill();
        }
        ctx.fillStyle = opts.selected ? C.approach : C.dim;
        ctx.font = `400 14px ${sans}`;
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillText(label, MAC.x + 36, y);
        ctx.strokeStyle = opts.selected ? C.blue : C.faint;
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        if (opts.phone) ctx.roundRect(MAC.x + 18, y - 7, 9, 14, 2);
        else ctx.roundRect(MAC.x + 16, y - 5, 13, 10, 2);
        ctx.stroke();
        if (opts.phone) {
          ctx.globalAlpha = waiting ? 0.3 + 0.25 * Math.sin(time * 3) : 1;
          ctx.fillStyle = C.gold;
          ctx.beginPath();
          ctx.arc(MAC.x + SIDEBAR - 20, y, 3.5, 0, Math.PI * 2);
          ctx.fill();
          ctx.globalAlpha = 1;
        }
      };
      heading('FAVORITES', MAC.y + 66);
      item('Downloads', MAC.y + 92, { selected: true });
      item('Desktop', MAC.y + 120);
      item('Documents', MAC.y + 148);
      heading('LOCATIONS', MAC.y + 190);
      item(waiting ? 'No phone' : 'Android phone', MAC.y + 216, { phone: true });

      // Toolbar
      ctx.fillStyle = C.approach;
      ctx.font = `600 15px ${sans}`;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText('Downloads', LIST.x - 4, MAC.y + 26);
      if (!waiting) {
        ctx.fillStyle = C.faint;
        ctx.font = `400 11px ${mono}`;
        ctx.textAlign = 'right';
        ctx.fillText(`${rows.filter(r => r.dir === 'in').length + 37} items`, LIST.right, MAC.y + 27);
      }
      ctx.strokeStyle = 'rgba(43,47,61,0.9)';
      ctx.beginPath();
      ctx.moveTo(MAC.x + SIDEBAR, MAC.y + 48);
      ctx.lineTo(MAC.x + MAC.w, MAC.y + 48);
      ctx.stroke();
      // Column headers
      ctx.fillStyle = C.faint;
      ctx.font = `500 9.5px ${display}`;
      ctx.letterSpacing = '2px';
      ctx.textAlign = 'left';
      ctx.fillText('NAME', LIST.x + 32, MAC.y + 72);
      ctx.textAlign = 'right';
      ctx.fillText('SIZE', LIST.right, MAC.y + 72);
      ctx.letterSpacing = '0px';
      ctx.beginPath();
      ctx.moveTo(LIST.x - 6, MAC.y + 86);
      ctx.lineTo(LIST.right, MAC.y + 86);
      ctx.stroke();

      if (waiting) {
        ctx.fillStyle = C.faint;
        ctx.font = `400 14px ${sans}`;
        ctx.textAlign = 'center';
        ctx.fillText('Waiting for a phone…', (LIST.x + LIST.right) / 2, MAC.y + MAC.h / 2 + 30);
      } else {
        ctx.save();
        ctx.beginPath();
        ctx.rect(MAC.x + SIDEBAR + 1, MAC.y + 88, MAC.w, MAC.h - 90);
        ctx.clip();
        for (let i = rows.length - 1; i >= 0; i--) {
          const r = rows[i];
          if (r.slot >= LIST.maxRows) r.leaving = true;
          const target = LIST.y + r.slot * LIST.rowH;
          r.y += (target - r.y) * (reduced ? 1 : 0.14);
          if (r.leaving && r.y > MAC.y + MAC.h) { rows.splice(i, 1); continue; }
          if (r.dir === 'in' && r.progress < 1) r.progress = Math.min(1, r.progress + (reduced ? 1 : 0.018 * (1 + e)));
          const appear = clamp((time - r.born) / 0.4);
          const fadeOut = 1 - clamp((r.y - (LIST.y + (LIST.maxRows - 2) * LIST.rowH)) / (LIST.rowH * 2));
          const y = r.y;
          const since = time - r.flash;
          // Blue as a file lands; ember while one is picked to send.
          if (since >= 0 && since < 1.6) {
            const fa = since < 0.2 ? since / 0.2 : 1 - clamp((since - 0.9) / 0.7);
            ctx.fillStyle = r.dir === 'in' ? `rgba(126,166,224,${0.16 * fa})` : `rgba(255,62,31,${0.18 * fa})`;
            ctx.beginPath();
            ctx.roundRect(LIST.x - 8, y + 3, LIST.right - LIST.x + 14, LIST.rowH - 6, 8);
            ctx.fill();
          }
          ctx.globalAlpha = appear * fadeOut;
          const dx = (1 - easeOut(appear)) * -14;
          const ts = 22;
          drawTileArt(r.dir === 'out' ? 'doc' : 'photo', r.seed, undefined, LIST.x + dx, y + (LIST.rowH - ts) / 2, ts);
          ctx.fillStyle = C.approach;
          ctx.font = `400 15px ${sans}`;
          ctx.textAlign = 'left';
          ctx.textBaseline = 'middle';
          ctx.fillText(r.name, LIST.x + 32 + dx, y + LIST.rowH / 2);
          ctx.textAlign = 'right';
          ctx.font = `400 12px ${mono}`;
          if (r.dir === 'in' && r.progress < 1) {
            const bw = 84, bx = LIST.right - bw, by = y + LIST.rowH / 2 - 1.5;
            ctx.fillStyle = 'rgba(43,47,61,0.95)';
            ctx.beginPath();
            ctx.roundRect(bx, by, bw, 3, 1.5);
            ctx.fill();
            ctx.fillStyle = C.blue;
            ctx.beginPath();
            ctx.roundRect(bx, by, Math.max(3, bw * easeOut(r.progress)), 3, 1.5);
            ctx.fill();
          } else {
            ctx.fillStyle = r.dir === 'out' ? C.emberSoft : C.faint;
            ctx.fillText(r.dir === 'out' ? `→ phone  ${r.size}` : r.size, LIST.right, y + LIST.rowH / 2);
          }
          ctx.globalAlpha = 1;
        }
        ctx.restore();
      }
      ctx.restore();
      // Rim: ember toward the bottom-right, where files leave.
      const rim = ctx.createLinearGradient(MAC.x, MAC.y, MAC.x + MAC.w, MAC.y + MAC.h);
      rim.addColorStop(0, 'rgba(135,146,166,0.35)');
      rim.addColorStop(0.6, 'rgba(135,146,166,0.12)');
      rim.addColorStop(1, 'rgba(255,122,92,0.6)');
      ctx.strokeStyle = rim;
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      ctx.roundRect(MAC.x + 0.5, MAC.y + 0.5, MAC.w - 1, MAC.h - 1, MAC.r);
      ctx.stroke();
      ctx.restore();
    };

    /** A comet along the cable: bright head, tapering trail behind it. */
    const drawTrail = (at: (u: number) => Pt, u: number, dir: 1 | -1, sprite: HTMLCanvasElement, length: number, head: number) => {
      const steps = 26;
      ctx.globalCompositeOperation = 'lighter';
      for (let j = steps; j >= 1; j--) {
        const uu = u - dir * (j / steps) * length;
        if (uu < 0 || uu > 1) continue;
        const q = at(uu);
        const f = 1 - j / steps;
        ctx.globalAlpha = f * f * 0.9;
        const s = 4 + f * head * 0.7;
        ctx.drawImage(sprite, q.x - s / 2, q.y - s / 2, s, s);
      }
      const h = at(u);
      ctx.globalAlpha = 1;
      ctx.drawImage(sprite, h.x - head, h.y - head, head * 2, head * 2);
    };

    // ——— Frame ———
    let raf = 0;
    let last = performance.now();
    const t0 = last / 1000;
    let visible = true;

    const draw = (time: number, dt: number) => {
      const waiting = modeRef.current === 'waiting';
      e += (energyRef.current - e) * Math.min(1, dt * 4);
      const speed = 1 + 1.2 * e;

      pointer.x += (pointer.tx - pointer.x) * Math.min(1, dt * 3);
      pointer.y += (pointer.ty - pointer.y) * Math.min(1, dt * 3);
      const bob = reduced ? 0 : 1;
      const phoneOff = { x: pointer.x * -8, y: pointer.y * -6 + Math.sin(time * 0.9) * 2.5 * bob };
      const macOff = { x: pointer.x * 11, y: pointer.y * 8 + Math.sin(time * 0.7 + 1) * 2 * bob };
      const cable = buildCable(phoneOff, macOff, Math.sin(time * 0.8) * bob);
      const link = cable.at(0.5);

      if (!waiting && !reduced) {
        nextDownload -= dt * speed;
        nextUpload -= dt * speed;
        if (nextDownload <= 0) { spawnDownload(); nextDownload = 1.3 + Math.random() * 0.8; }
        if (nextUpload <= 0) { spawnUpload(time); nextUpload = 6 + Math.random() * 2.5; }
        if (Math.random() < dt * (8 + 36 * e)) {
          const dir = Math.random() < 0.75 ? 1 : -1;
          dust.push({ u: dir === 1 ? 0 : 1, dir, speed: 0.16 + Math.random() * 0.2, a: 0.2 + Math.random() * 0.45 });
        }
      }

      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.setTransform(dpr * scale, 0, 0, dpr * scale, dpr * ox, dpr * oy);
      ctx.globalCompositeOperation = 'source-over';

      // Ambient light: blue behind the phone, ember behind the Mac, gold at the link.
      const glow = (x: number, y: number, r: number, rgb: string, a: number) => {
        const g = ctx.createRadialGradient(x, y, 0, x, y, r);
        g.addColorStop(0, `rgba(${rgb},${a})`);
        g.addColorStop(1, `rgba(${rgb},0)`);
        ctx.fillStyle = g;
        ctx.fillRect(x - r, y - r, r * 2, r * 2);
      };
      glow(PHONE.x + PHONE.w / 2, PHONE.y + PHONE.h * 0.45, 380, '74,121,187', 0.17);
      glow(MAC.x + MAC.w * 0.7, MAC.y + MAC.h * 0.6, 440, '255,62,31', 0.075);
      glow(link.x, link.y, 230 + 90 * e, '255,200,87', 0.05 + 0.16 * e);

      drawMac(macOff, time, waiting);

      // Cable: sheath, then a lit core.
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      cable.pts.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
      ctx.strokeStyle = '#13161e';
      ctx.lineWidth = 10;
      ctx.stroke();
      ctx.strokeStyle = 'rgba(126,166,224,0.08)';
      ctx.lineWidth = 6;
      ctx.stroke();
      const core = ctx.createLinearGradient(cable.start.x, 0, cable.end.x, 0);
      core.addColorStop(0, C.blue);
      core.addColorStop(0.5, C.gold);
      core.addColorStop(1, C.emberSoft);
      ctx.strokeStyle = core;
      ctx.globalAlpha = 0.25 + 0.55 * e;
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.globalAlpha = 1;
      for (const p of [cable.start, cable.end]) {
        ctx.beginPath();
        ctx.roundRect(p.x - 10, p.y - 22, 20, 24, 5);
        const plug = ctx.createLinearGradient(p.x - 10, 0, p.x + 10, 0);
        plug.addColorStop(0, '#262a35');
        plug.addColorStop(1, '#14161d');
        ctx.fillStyle = plug;
        ctx.fill();
        ctx.strokeStyle = 'rgba(135,146,166,0.35)';
        ctx.lineWidth = 1;
        ctx.stroke();
      }

      drawPhone(phoneOff, time, waiting);

      // Data dust
      ctx.globalCompositeOperation = 'lighter';
      for (let i = dust.length - 1; i >= 0; i--) {
        const d = dust[i];
        d.u += d.dir * d.speed * dt * speed;
        if (d.u < 0 || d.u > 1) { dust.splice(i, 1); continue; }
        const p = cable.at(d.u);
        ctx.globalAlpha = d.a * Math.sin(Math.PI * d.u);
        ctx.drawImage(d.dir === 1 ? sprites.blue : sprites.ember, p.x - 5, p.y - 5, 10, 10);
      }
      ctx.globalAlpha = 1;

      // Waiting: a slow gold pulse searches the cable.
      if (waiting) {
        pulseU = (pulseU + dt * (0.2 + 0.5 * e)) % 1.5;
        if (pulseU <= 1) drawTrail(cable.at, pulseU, 1, sprites.gold, 0.14, 20);
      }

      // Packets
      for (let i = packets.length - 1; i >= 0; i--) {
        const p = packets[i];
        p.t += dt * speed;
        const sprite = p.dir === 'in' ? sprites.blue : sprites.ember;
        const port = p.dir === 'in' ? cable.start : cable.end;

        if (p.phase === 'select') {
          if (p.dir === 'in') {
            const tile = tiles.find(t => t.id === p.tileId);
            if (tile && tile.picked < time - 2) tile.picked = time;
          }
          if (p.t >= 0.55) { p.phase = 'lift'; p.t = 0; }
          continue;
        }

        if (p.phase === 'lift') {
          const k = clamp(p.t / 0.6);
          let from: Pt = port;
          if (p.dir === 'in') {
            const tile = tiles.find(t => t.id === p.tileId);
            if (tile) from = { x: tile.x + TILE / 2 + phoneOff.x, y: tile.y + TILE / 2 + phoneOff.y };
          } else {
            const row = rows.find(r => r.id === p.rowId);
            if (row) from = { x: LIST.x + 11 + macOff.x, y: row.y + LIST.rowH / 2 + macOff.y };
          }
          // Arc out and down into the port, shrinking into a point of light.
          const ek = easeInOut(k);
          const ctrl = p.dir === 'in'
            ? { x: Math.max(from.x, port.x) + 90, y: (from.y + port.y) / 2 }
            : { x: port.x + 120, y: (from.y + port.y) / 2 };
          const mt = 1 - ek;
          const x = mt * mt * from.x + 2 * mt * ek * ctrl.x + ek * ek * port.x;
          const y = mt * mt * from.y + 2 * mt * ek * ctrl.y + ek * ek * port.y;
          const s0 = p.dir === 'in' ? TILE * 1.04 : 26;
          const s = s0 * (1 - ek) + 6 * ek;
          ctx.globalCompositeOperation = 'source-over';
          ctx.save();
          ctx.globalAlpha = 1 - easeIn(k) * 0.8;
          ctx.shadowColor = p.dir === 'in' ? 'rgba(126,166,224,0.6)' : 'rgba(255,122,92,0.6)';
          ctx.shadowBlur = 18;
          ctx.translate(x, y);
          ctx.rotate((p.dir === 'in' ? 0.25 : -0.25) * Math.sin(k * Math.PI));
          drawTileArt(p.kind, p.seed, p.label, -s / 2, -s / 2, s);
          ctx.restore();
          ctx.globalCompositeOperation = 'lighter';
          ctx.globalAlpha = ek;
          ctx.drawImage(sprite, x - 18, y - 18, 36, 36);
          ctx.globalAlpha = 1;
          if (k >= 1) {
            p.phase = 'cable';
            p.t = 0;
            burst(port, p.dir === 'in' ? 'blue' : 'ember', 8);
          }
          continue;
        }

        const k = clamp(p.t / 1.45);
        const u = p.dir === 'in' ? easeInOut(k) : 1 - easeInOut(k);
        drawTrail(cable.at, u, p.dir === 'in' ? 1 : -1, sprite, 0.16, 26);
        if (!p.passedLink && Math.abs(u - 0.5) < 0.03) {
          p.passedLink = true;
          rings.push({ t: 0 });
        }
        if (k >= 1) {
          const end = p.dir === 'in' ? cable.end : cable.start;
          burst(end, p.dir === 'in' ? 'blue' : 'ember', 16);
          if (p.dir === 'in') landDownload(p, time); else landUpload(p, time);
          packets.splice(i, 1);
        }
      }

      // Sparks
      ctx.globalCompositeOperation = 'lighter';
      for (let i = sparks.length - 1; i >= 0; i--) {
        const s = sparks[i];
        s.life += dt;
        if (s.life >= s.max) { sparks.splice(i, 1); continue; }
        s.x += s.vx * dt;
        s.y += s.vy * dt;
        s.vx *= 0.92;
        s.vy = s.vy * 0.92 + 120 * dt;
        const a = 1 - s.life / s.max;
        ctx.globalAlpha = a;
        const sz = 8 * a + 2;
        ctx.drawImage(sprites[s.color], s.x - sz / 2, s.y - sz / 2, sz, sz);
      }
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';

      // Shockwave rings where packets cross the link
      for (let i = rings.length - 1; i >= 0; i--) {
        const r = rings[i];
        r.t += dt;
        if (r.t > 0.9) { rings.splice(i, 1); continue; }
        const k = r.t / 0.9;
        ctx.strokeStyle = `rgba(255,200,87,${(1 - k) * 0.8})`;
        ctx.lineWidth = 1.5 * (1 - k) + 0.5;
        ctx.beginPath();
        ctx.ellipse(link.x, link.y, 12 + easeOut(k) * 60, 8 + easeOut(k) * 26, 0, 0, Math.PI * 2);
        ctx.stroke();
      }

      // Link node
      ctx.globalCompositeOperation = 'lighter';
      const pulse = 0.5 + 0.5 * Math.sin(time * (2 + 3 * e));
      ctx.globalAlpha = 0.4 + 0.25 * pulse + 0.35 * e;
      ctx.drawImage(sprites.gold, link.x - 30, link.y - 30, 60, 60);
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
      ctx.beginPath();
      ctx.arc(link.x, link.y, 5.5, 0, Math.PI * 2);
      ctx.fillStyle = C.gold;
      ctx.fill();
      ctx.beginPath();
      ctx.arc(link.x, link.y, 12 + 3 * e + pulse * 1.5, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(255,200,87,${0.4 + 0.45 * e})`;
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.fillStyle = C.gold;
      ctx.font = `500 11px ${display}`;
      ctx.letterSpacing = '3px';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';
      ctx.fillText('USB · MTP', link.x, link.y - 26);
      ctx.letterSpacing = '0px';
    };

    const frame = (nowMs: number) => {
      const dt = Math.min(0.05, (nowMs - last) / 1000);
      last = nowMs;
      draw(nowMs / 1000 - t0, dt);
      raf = visible ? requestAnimationFrame(frame) : 0;
    };

    // Reduced motion: one still frame mid-transfer, with the notification showing.
    const still = () => draw(1.5, 0);

    if (reduced) {
      spawnDownload();
      if (packets[0]) { packets[0].phase = 'cable'; packets[0].t = 0.55; }
      still();
      document.fonts?.ready.then(still);
    } else {
      raf = requestAnimationFrame(frame);
    }

    const ro = new ResizeObserver(() => { resize(); if (reduced) still(); });
    ro.observe(canvas);
    const io = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      if (visible && !raf && !reduced) {
        last = performance.now();
        raf = requestAnimationFrame(frame);
      }
    });
    io.observe(canvas);

    return () => {
      cancelAnimationFrame(raf);
      raf = 0;
      io.disconnect();
      ro.disconnect();
      window.removeEventListener('pointermove', onPointer);
    };
  }, []);

  return <canvas ref={canvasRef} className={className} aria-hidden="true" />;
}

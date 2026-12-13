import { useEffect, useRef } from 'react';

const SIZE = 180;

function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  const k = (n: number) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => l - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1));
  return [f(0) * 255, f(8) * 255, f(4) * 255];
}

const hex = (r: number, g: number, b: number) => `#${[r, g, b].map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`;

function toHsl(h: string): [number, number, number] {
  const n = parseInt(h.slice(1), 16);
  const r = ((n >> 16) & 255) / 255;
  const g = ((n >> 8) & 255) / 255;
  const b = (n & 255) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  const d = max - min;
  if (!d) return [0, 0, l];
  const s = d / (1 - Math.abs(2 * l - 1));
  const hue = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [(hue * 60 + 360) % 360, s, l];
}

/** Hue around, saturation outwards, with a lightness slider. Drag to pick. */
export function ColorWheel({ value, onChange }: { value: string; onChange: (hex: string) => void }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [h, s, l] = toHsl(value);
  const light = Math.round(l * 100);

  useEffect(() => {
    const c = ref.current;
    const ctx = c?.getContext('2d');
    if (!c || !ctx) return;
    const img = ctx.createImageData(SIZE, SIZE);
    const r0 = SIZE / 2;
    for (let y = 0; y < SIZE; y++)
      for (let x = 0; x < SIZE; x++) {
        const dx = x - r0 + 0.5;
        const dy = y - r0 + 0.5;
        const r = Math.hypot(dx, dy) / r0;
        const i = (y * SIZE + x) * 4;
        if (r > 1) continue;
        const [R, G, B] = hslToRgb((Math.atan2(dy, dx) * 180) / Math.PI + 360, r, Math.max(0.15, Math.min(0.85, l)));
        img.data.set([R, G, B, 255], i);
      }
    ctx.putImageData(img, 0, 0);
  }, [Math.round(l * 50)]); // eslint-disable-line react-hooks/exhaustive-deps

  const pick = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const b = e.currentTarget.getBoundingClientRect();
    const dx = e.clientX - b.left - b.width / 2;
    const dy = e.clientY - b.top - b.height / 2;
    const r = Math.min(1, Math.hypot(dx, dy) / (b.width / 2));
    onChange(hex(...hslToRgb((Math.atan2(dy, dx) * 180) / Math.PI + 360, r, l)));
  };
  const a = (h * Math.PI) / 180;
  return (
    <div className="wheel">
      <div className="wheel-disc">
        <canvas
          ref={ref}
          width={SIZE}
          height={SIZE}
          aria-label="Colour wheel"
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId);
            pick(e);
          }}
          onPointerMove={(e) => e.buttons && pick(e)}
        />
        <span className="wheel-dot" style={{ left: `${50 + Math.cos(a) * s * 50}%`, top: `${50 + Math.sin(a) * s * 50}%`, background: value }} />
      </div>
      <label className="field">
        <span className="label">Lightness {light}%</span>
        <input type="range" min={0} max={100} value={light} onChange={(e) => onChange(hex(...hslToRgb(h, s, Number(e.target.value) / 100)))} />
      </label>
    </div>
  );
}

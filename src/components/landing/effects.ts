/**
 * Pixel wordmark for the landing page, ported from the paclo site: the word flies in as pixel
 * squares, locks into a grid, and glitches now and then. Reads colours from CSS tokens on
 * `themeRoot` (--fg, --pix-tan), follows its data-theme, respects prefers-reduced-motion, and
 * returns a cleanup function.
 */

const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const token = (el: Element, name: string, fallback: string) =>
  getComputedStyle(el).getPropertyValue(name).trim() || fallback;

interface PixelLayout { pts: Array<[number, number]>; cell: number; pad: number; W: number; H: number; wr: DOMRect }

/** Assemble `word` (already rendered as transparent spans inside `wd`) from pixel squares. */
export function mountPixelWord(wd: HTMLElement, themeRoot: HTMLElement): () => void {
  const RM = reducedMotion();
  const spans = Array.from(wd.querySelectorAll('span'));
  const stat = document.createElement('canvas');
  stat.setAttribute('aria-hidden', 'true');
  wd.appendChild(stat);
  let PX: PixelLayout | null = null;
  let pfx: HTMLCanvasElement | null = null;
  let run = 0;
  let alive = true;
  const timers: number[] = [];

  const sample = (cb: () => void) => {
    if (!spans.length || !wd.offsetParent) return;
    const cs = getComputedStyle(spans[0]);
    const font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
    const go = () => {
      if (!alive) return;
      const wr = wd.getBoundingClientRect();
      if (!wr.width) return;
      const fs = parseFloat(cs.fontSize);
      const cell = Math.max(4, Math.min(10, Math.round(fs / 26)));
      const pad = cell * 2;
      // Draw the letters where the DOM puts them, then sample on a square grid
      const off = document.createElement('canvas');
      const W = Math.ceil(wr.width) + pad * 2, H = Math.ceil(wr.height) + pad * 2;
      off.width = W;
      off.height = H;
      const o = off.getContext('2d')!;
      o.font = font;
      o.fillStyle = '#000';
      o.textBaseline = 'alphabetic';
      const m = o.measureText('p');
      const asc = m.fontBoundingBoxAscent || fs * 0.95, dsc = m.fontBoundingBoxDescent || fs * 0.25;
      spans.forEach((sp) => {
        const r = sp.getBoundingClientRect();
        o.fillText(sp.textContent ?? '', r.left - wr.left + pad, r.top - wr.top + pad + (r.height - (asc + dsc)) / 2 + asc);
      });
      const d = o.getImageData(0, 0, W, H).data;
      const pts: Array<[number, number]> = [];
      for (let y = cell / 2; y < H; y += cell)
        for (let x = cell / 2; x < W; x += cell) if (d[((y | 0) * W + (x | 0)) * 4 + 3] > 110) pts.push([x, y]);
      if (!pts.length) return;
      PX = { pts, cell, pad, W, H, wr };
      cb();
    };
    (document.fonts?.load ? document.fonts.load(font) : Promise.resolve()).then(go, go);
  };

  const drawStatic = (band?: { y0: number; y1: number; dx: number }) => {
    if (!PX) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const c = stat.getContext('2d')!;
    const s = PX.cell * 0.9;
    stat.style.left = stat.style.top = `${-PX.pad}px`;
    stat.style.width = `${PX.W}px`;
    stat.style.height = `${PX.H}px`;
    if (stat.width !== PX.W * dpr || stat.height !== PX.H * dpr) {
      stat.width = PX.W * dpr;
      stat.height = PX.H * dpr;
    }
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.clearRect(0, 0, PX.W, PX.H);
    c.fillStyle = token(themeRoot, '--fg', '#111');
    PX.pts.forEach(([px, py]) => {
      const x = band && py > band.y0 && py < band.y1 ? px + band.dx : px;
      c.fillRect(x - s / 2, py - s / 2, s, s);
    });
  };

  // Squares fly in from across the screen (ink + tan), then lock into the word
  const fly = () => {
    const myRun = ++run;
    const P0 = PX!;
    const { cell, wr } = P0;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const vw = window.innerWidth, vh = window.innerHeight, sy = window.scrollY;
    if (!pfx) {
      pfx = document.createElement('canvas');
      pfx.setAttribute('aria-hidden', 'true');
      pfx.style.cssText = 'position:absolute;left:0;pointer-events:none;z-index:60';
      document.body.appendChild(pfx);
    }
    pfx.style.top = `${sy}px`;
    pfx.style.width = `${vw}px`;
    pfx.style.height = `${vh}px`;
    pfx.width = vw * dpr;
    pfx.height = vh * dpr;
    pfx.style.display = 'block';
    const c = pfx.getContext('2d')!;
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    const ink = token(themeRoot, '--fg', '#111');
    const tan = token(themeRoot, '--pix-tan', '#c4a07a');
    const ox = wr.left - P0.pad, oy = wr.top - P0.pad;
    const P = P0.pts.map(([px, py]) => {
      const a = Math.random() * 6.283, r = Math.max(vw, vh) * (0.35 + Math.random() * 0.55);
      return {
        tx: ox + px, ty: oy + py,
        sx: vw / 2 + Math.cos(a) * r * (0.6 + Math.random() * 0.6), sy: vh * 0.45 + Math.sin(a) * r * 0.75,
        dl: (px / P0.W) * 0.55 + Math.random() * 0.4, du: 0.9 + Math.random() * 0.7,
        tan: Math.random() < 0.38, sp: (Math.random() - 0.5) * 2,
      };
    });
    stat.style.opacity = '0';
    const t0 = performance.now();
    const end = Math.max(...P.map((p) => p.dl + p.du));
    const ease = (u: number) => 1 - Math.pow(1 - u, 4);
    const step = (now: number) => {
      if (myRun !== run || !alive || !pfx) return;
      const t = (now - t0) / 1000;
      c.clearRect(0, 0, vw, vh);
      for (const p of P) {
        const u = Math.max(0, Math.min(1, (t - p.dl) / p.du)), e = ease(u);
        if (u <= 0 && Math.random() > 0.03) continue;
        const x = p.sx + (p.tx - p.sx) * e + Math.sin(u * 3.14) * p.sp * 40;
        const y = p.sy + (p.ty - p.sy) * e;
        const s = cell * (0.35 + 0.55 * e);
        c.globalAlpha = Math.min(1, 0.15 + u * 1.6);
        c.fillStyle = p.tan && u < 0.97 ? tan : ink;
        c.fillRect(x - s / 2, y - s / 2, s, s);
      }
      c.globalAlpha = 1;
      if (t < end + 0.1) requestAnimationFrame(step);
      else {
        drawStatic();
        stat.style.opacity = '1';
        c.clearRect(0, 0, vw, vh);
        pfx.style.display = 'none';
      }
    };
    requestAnimationFrame(step);
  };

  const assemble = () =>
    sample(() => {
      if (RM) {
        drawStatic();
        stat.style.opacity = '1';
      } else fly();
    });

  let rzt = 0;
  const onResize = () => {
    clearTimeout(rzt);
    rzt = window.setTimeout(() => PX && sample(() => drawStatic()), 150);
  };
  const themeObserver = new MutationObserver(() => drawStatic());
  wd.addEventListener('click', assemble);
  window.addEventListener('resize', onResize);
  themeObserver.observe(themeRoot, { attributes: true, attributeFilter: ['data-theme'] });
  timers.push(window.setTimeout(assemble, 80));
  // Small glitch: a band of rows slips sideways for a moment
  if (!RM)
    timers.push(
      window.setInterval(() => {
        if (!PX || document.hidden || stat.style.opacity === '0') return;
        const y0 = Math.random() * PX.H * 0.8;
        drawStatic({ y0, y1: y0 + PX.cell * (2 + Math.random() * 4), dx: (Math.random() < 0.5 ? -1 : 1) * PX.cell * (1 + ((Math.random() * 2) | 0)) });
        window.setTimeout(() => drawStatic(), 120);
      }, 4200),
    );

  return () => {
    alive = false;
    run++;
    timers.forEach((t) => { clearTimeout(t); clearInterval(t); });
    clearTimeout(rzt);
    themeObserver.disconnect();
    wd.removeEventListener('click', assemble);
    window.removeEventListener('resize', onResize);
    pfx?.remove();
    stat.remove();
  };
}

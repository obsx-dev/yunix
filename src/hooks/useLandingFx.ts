export function initLandingFx() {
  const clamp = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x));
  const mix = (a: number, b: number, p: number) => a + (b - a) * p;
  const seg = (t: number, a: number, b: number) => clamp((t - a) / (b - a));
  const soft = (p: number) => {
    const f = (q: number) => 1 - Math.exp(-7 * q) * (1 + 7 * q);
    return p <= 0 ? 0 : p >= 1 ? 1 : f(p) / f(1);
  };
  const P = {
    follow: { k: 900, d: 50 },
    settle: { k: 280, d: 22 },
    soft: { k: 260, d: 24 },
    lead: { k: 620, d: 36 },
    trail: { k: 190, d: 19 },
  };
  function spr(i = 0, c = P.settle) {
    let x = i, v = 0, tt = i;
    return {
      get x() { return x; }, get t() { return tt; }, set t(n: number) { tt = n; }, cfg: c,
      snap(n: number) { x = tt = n; v = 0; },
      step(dt: number) {
        const n = Math.max(1, Math.ceil(dt * 120)), h = dt / n;
        for (let k = 0; k < n; k++) { v += (-this.cfg.k * (x - tt) - this.cfg.d * v) * h; x += v * h; }
        return x;
      },
      rest() { return Math.abs(x - tt) < 0.0005 && Math.abs(v) < 0.0005; }
    };
  }

  const $ = <T extends Element = Element>(s: string, r: Document | Element = document) => r.querySelector(s) as T | null;
  const $$ = <T extends Element = Element>(s: string, r: Document | Element = document) => Array.from(r.querySelectorAll(s)) as T[];
  const RM = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const FINE = window.matchMedia('(pointer: fine)').matches;
  const fns: Array<(dt: number, t: number) => void> = [];
  let last = performance.now();
  let raf = 0;
  let stopped = false;

  function loop(n: number) {
    if (stopped) return;
    const dt = Math.min(0.05, (n - last) / 1000);
    last = n;
    const t = RM ? 5 : n / 1000;
    for (const f of fns) f(dt, t);
    raf = requestAnimationFrame(loop);
  }

  // Progress + glow
  const prog = $('#prog') as HTMLElement | null;
  const glow = $('#glow') as HTMLElement | null;
  const gx = spr(window.innerWidth / 2, P.follow);
  const gy = spr(window.innerHeight / 2, P.follow);
  const onPointer = (e: PointerEvent) => { gx.t = e.clientX; gy.t = e.clientY; if (glow) glow.style.opacity = '1'; };
  window.addEventListener('pointermove', onPointer, { passive: true });
  fns.push((dt) => {
    const h = document.documentElement;
    const p = h.scrollHeight - h.clientHeight;
    if (prog) prog.style.transform = `scaleX(${p > 0 ? h.scrollTop / p : 0})`;
    if (!glow) return;
    if (RM || !FINE) { glow.style.transform = `translate3d(${gx.t}px,${gy.t}px,0)`; return; }
    glow.style.transform = `translate3d(${gx.step(dt)}px,${gy.step(dt)}px,0)`;
  });

  // Magnetic buttons
  const cleanups: Array<() => void> = [];
  if (FINE && !RM) {
    $$<HTMLElement>('[data-mag]').forEach((b) => {
      const x = spr(0, P.follow), y = spr(0, P.follow);
      const inner = b.firstElementChild as HTMLElement | null;
      let on = false;
      const move = (e: PointerEvent) => {
        const r = b.getBoundingClientRect();
        const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
        const dx = e.clientX - cx, dy = e.clientY - cy;
        if (Math.hypot(dx, dy) < Math.max(r.width, r.height) * 0.8) {
          if (!on) { on = true; x.cfg = y.cfg = P.follow; }
          x.t = dx * 0.3; y.t = dy * 0.3;
        } else if (on) { on = false; x.cfg = y.cfg = P.settle; x.t = y.t = 0; }
      };
      window.addEventListener('pointermove', move, { passive: true });
      cleanups.push(() => window.removeEventListener('pointermove', move));
      fns.push((dt) => {
        if (!on && x.rest() && y.rest()) return;
        const a = x.step(dt), c = y.step(dt);
        b.style.transform = `translate3d(${a}px,${c}px,0)`;
        if (inner) inner.style.transform = `translate3d(${a * 0.45}px,${c * 0.45}px,0)`;
      });
    });
  }

  // Spotlight cards
  $$<HTMLElement>('.ynx-card').forEach((c) => {
    const move = (e: PointerEvent) => {
      const r = c.getBoundingClientRect();
      c.style.setProperty('--mx', (e.clientX - r.left) + 'px');
      c.style.setProperty('--my', (e.clientY - r.top) + 'px');
    };
    c.addEventListener('pointermove', move);
    cleanups.push(() => c.removeEventListener('pointermove', move));
  });

  // Island morph + dock pill
  const isl = $('#island') as HTMLElement | null;
  const w = spr(0, P.soft);
  const dock = $('#dock') as HTMLElement | null;
  const pill = $('#pill') as HTMLElement | null;
  const L = spr(0, P.trail); const R = spr(0, P.trail);
  let pOn = false;
  fns.push((dt) => {
    if (!isl) return;
    w.t = clamp(window.scrollY / 160);
    const p = w.step(dt);
    isl.style.width = `min(${mix(1120, 860, p)}px,calc(100% - 24px))`;
    isl.style.height = mix(60, 54, p) + 'px';
    if (pill && (pOn || !L.rest() || !R.rest())) {
      const l = L.step(dt), r = R.step(dt);
      pill.style.transform = `translateX(${l}px)`;
      pill.style.width = Math.max(0, r - l) + 'px';
    }
  });
  if (dock && pill) {
    $$<HTMLAnchorElement>('#dock a').forEach((a) => {
      const enter = () => {
        const d = dock.getBoundingClientRect(), r = a.getBoundingClientRect();
        const l = r.left - d.left, rr = l + r.width;
        if (!pOn) { L.snap(l); R.snap(rr); pill.style.opacity = '1'; pOn = true; }
        const right = l > L.t;
        L.cfg = right ? P.trail : P.lead;
        R.cfg = right ? P.lead : P.trail;
        L.t = l; R.t = rr;
      };
      a.addEventListener('pointerenter', enter);
      cleanups.push(() => a.removeEventListener('pointerenter', enter));
    });
    const leave = () => { pill.style.opacity = '0'; pOn = false; };
    dock.addEventListener('pointerleave', leave);
    cleanups.push(() => dock.removeEventListener('pointerleave', leave));
  }

  raf = requestAnimationFrame(loop);
  return () => {
    stopped = true;
    cancelAnimationFrame(raf);
    window.removeEventListener('pointermove', onPointer);
    cleanups.forEach((fn) => fn());
  };
}

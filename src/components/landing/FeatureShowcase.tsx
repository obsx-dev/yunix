import { useEffect } from 'react';

export default function FeatureShowcase() {
  useEffect(() => {
    const clamp = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x));
    const mix = (a: number, b: number, p: number) => a + (b - a) * p;
    const seg = (t: number, a: number, b: number) => clamp((t - a) / (b - a));
    const soft = (p: number) => {
      const f = (q: number) => 1 - Math.exp(-7 * q) * (1 + 7 * q);
      return p <= 0 ? 0 : p >= 1 ? 1 : f(p) / f(1);
    };
    const B: Array<[string, number]> = [['Asia', .46], ['London', .78], ['NY', .64], ['Late', .32]];
    const barsRoot = document.getElementById('bars');
    if (barsRoot) {
      barsRoot.innerHTML = B.map((b) => `<div><span class="num"></span><i></i><b style="font-weight:500">${b[0]}</b></div>`).join('');
    }
    const bi = Array.from(document.querySelectorAll('#bars i')) as HTMLElement[];
    const bt = Array.from(document.querySelectorAll('#bars span')) as HTMLElement[];

    let sd = 7;
    const rnd = () => (sd = (sd * 16807) % 2147483647) / 2147483647;
    const pts: Array<[number, number]> = [];
    let py = 60;
    for (let i = 0; i <= 40; i++) { py = clamp(py + (rnd() - .58) * 14, 12, 78); pts.push([i * 300 / 40, i > 30 ? py - (i - 30) * 2.2 : py]); }
    const pd = pts.map((p, i) => (i ? 'L' : 'M') + p[0].toFixed(1) + ' ' + p[1].toFixed(1)).join(' ');
    const bt0 = document.getElementById('bt0') as SVGPathElement | null;
    const bt1 = document.getElementById('bt1') as SVGPathElement | null;
    const bd = document.getElementById('btd') as SVGCircleElement | null;
    const be = document.getElementById('bte') as SVGGElement | null;
    const bl = document.getElementById('btl');
    if (bt0) bt0.setAttribute('d', pd);
    if (bt1) bt1.setAttribute('d', pd);

    const J = ['Followed plan', 'Risk ≤ 1%', 'Calm · focused'];
    const jrRoot = document.getElementById('jr');
    if (jrRoot) {
      jrRoot.innerHTML = J.map((j, idx) => `<div class="ynx-rw"><svg viewBox="0 0 24 24"><path class="c" d="M5 12.5l4.5 4.5L19 7" pathLength="1" stroke-dasharray="1" stroke-dashoffset="1"/></svg><span>${j}</span><i class="ln" style="transform:scaleX(0);opacity:.5"></i><em>${['Plan', 'Risk', 'Mood'][idx]}</em></div>`).join('');
    }
    const jc = Array.from(document.querySelectorAll('#jr .c')) as SVGPathElement[];
    const jl = Array.from(document.querySelectorAll('#jr .ln')) as HTMLElement[];
    const jr = Array.from(document.querySelectorAll('#jr .ynx-rw')) as HTMLElement[];

    const M: Array<[string, number, 'o' | 'g', string, string]> = [['Daily loss limit', .24, 'o', '1.2%', 'of 5%'], ['Max drawdown', .34, 'o', '3.4%', 'of 10%'], ['Profit target', .61, 'g', '6.1%', 'of 10%']];
    const tkRoot = document.getElementById('tk');
    if (tkRoot) {
      tkRoot.innerHTML = M.map((m) => `<div class="ynx-mt ${m[2] == 'g' ? 'g' : ''}"><small><span>${m[0]}</span><span class="num mono"></span></small><div class="tr"><i></i></div></div>`).join('');
    }
    const mf = Array.from(document.querySelectorAll('#tk i')) as HTMLElement[];
    const ml = Array.from(document.querySelectorAll('#tk small span:last-child')) as HTMLElement[];

    const AI = 'Your strongest window is the London open. You follow your plan more often there, and your risk-to-reward is cleaner. Late Friday entries are where your average loss grows.';
    const a1 = document.getElementById('a1');
    const a2 = document.getElementById('a2') as HTMLElement | null;
    let lastAI = '';

    let raf = 0;
    let stopped = false;
    let last = performance.now();
    const loop = (n: number) => {
      if (stopped) return;
      last = n;
      const t = window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 5 : n / 1000;

      B.forEach((b, i) => {
        const v = clamp(b[1] + .07 * Math.sin(t * .9 + i * 1.3));
        const k = soft(seg(t, .2 + i * .1, 1.4 + i * .1));
        if (bi[i]) bi[i].style.height = (v * 70 * k) + '%';
        if (bt[i]) bt[i].textContent = Math.round(v * 100) + '%';
      });

      if (bt1 && bd && be && bl) {
        const l = t % 9, p = clamp(l / 6.5), i = Math.min(39, Math.floor(p * 40)), f = p * 40 - i;
        const a = pts[i], b = pts[i + 1] || a, x = mix(a[0], b[0], f), y = mix(a[1], b[1], f), fade = 1 - soft(seg(l, 8.2, 9));
        bt1.style.strokeDasharray = `${p} 2`;
        bt1.style.opacity = String(fade);
        bd.setAttribute('cx', String(x)); bd.setAttribute('cy', String(y)); bd.style.opacity = String(fade);
        be.setAttribute('transform', `translate(${clamp(x - 19, 0, 262)} ${clamp(y - 30, 0, 70)})`);
        be.style.opacity = String(soft(seg(l, 6.4, 7)) * fade);
        bl.textContent = p < 1 ? 'Annotating…' : 'Rules matched';
      }

      const lj = t % 7, out = 1 - soft(seg(lj, 6.2, 7));
      jr.forEach((r, i) => {
        const p = soft(seg(lj, .8 + i * 1.2, 1.4 + i * 1.2));
        if (jc[i]) jc[i].style.strokeDashoffset = String(1 - p);
        if (jl[i]) jl[i].style.transform = `scaleX(${soft(seg(lj, 1.8 + i * 1.2, 2.5 + i * 1.2))})`;
        r.style.opacity = String(mix(1, .55, soft(seg(lj, 1.8 + i * 1.2, 2.5 + i * 1.2))) * out);
      });

      M.forEach((m, i) => {
        const v = m[1] * (.9 + .1 * Math.sin(t * .7 + i * 2)) * soft(seg(t, .3 + i * .15, 1.6 + i * .15));
        if (mf[i]) mf[i].style.width = (v * 100) + '%';
        if (ml[i]) ml[i].textContent = (v * (m[2] == 'g' ? 10 : (i ? 10 : 5))).toFixed(1) + '% ' + m[4];
      });

      if (a1 && a2) {
        const la = t % 13, n = Math.floor(clamp((la - 1.5) / 4.8) * AI.length), outA = 1 - soft(seg(la, 12, 13));
        const h = la < 1.3 ? '<span class="ynx-shim">Thinking…</span>' : AI.slice(0, n) + (n < AI.length ? '<span class="ynx-caret"></span>' : '');
        if (h !== lastAI) { a1.innerHTML = h; lastAI = h; }
        a1.style.opacity = String(outA);
        a2.style.opacity = String(soft(seg(la, 7.4, 8.1)) * outA);
        a2.style.transform = `translateY(${(1 - soft(seg(la, 7.4, 8.1))) * 8}px)`;
      }

      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => { stopped = true; cancelAnimationFrame(raf); };
  }, []);

  return (
    <section id="features">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-20 lg:py-28">
        <div className="ynx-split">
          <div>
            <span className="ynx-tag"><i></i>Platform</span>
            <h2 style={{ marginTop: 20, fontSize: 'clamp(2rem, 5vw, 3.5rem)', lineHeight: 0.95, letterSpacing: '-0.03em', fontWeight: 800, color: '#F4F4F5' }}>
              Built for serious<br />traders. <span style={{ color: '#FA8C38' }}>Period.</span>
            </h2>
          </div>
          <p style={{ color: '#9095A2', fontSize: 18, lineHeight: 1.7, maxWidth: 620 }}>
            Every feature exists to make you more profitable and disciplined. Local-first by design, with your trading data kept on your device.
          </p>
        </div>
        <div className="ynx-bento">
          <article className="ynx-card ynx-s2" tabIndex={0}>
            <div className="ynx-ico">📊</div>
            <h3>Advanced Analytics Engine</h3>
            <p>Win rate by session, P&amp;L by pair, performance by day of week. Know exactly when and why you win.</p>
            <div className="ynx-viz">
              <div className="ynx-bars" id="bars"></div>
              <div className="ynx-cap"><span>Win rate by session</span><span style={{ color: '#FA8C38' }}>Real-time</span></div>
            </div>
          </article>

          <article className="ynx-card ynx-s2" tabIndex={0}>
            <div className="ynx-ico">🔁</div>
            <h3>Smart Backtesting</h3>
            <p>Replay price action against your actual rules. Find edge before risking real capital.</p>
            <div className="ynx-viz">
              <svg viewBox="0 0 300 90" style={{ width: '100%', height: 90 }} aria-hidden="true">
                <path id="bt0" fill="none" stroke="rgba(255,255,255,.1)" strokeWidth="2" />
                <path id="bt1" fill="none" stroke="#FA8C38" strokeWidth="2.4" strokeLinecap="round" pathLength={1} />
                <circle id="btd" r="5" fill="#FA8C38" />
                <g id="bte" opacity="0">
                  <rect x="0" y="0" width="38" height="18" rx="9" fill="#22C55E" />
                  <text x="19" y="12.5" textAnchor="middle" fontSize="9" fontWeight="700" fill="#052e12" fontFamily="JetBrains Mono, ui-monospace, monospace">TP ✓</text>
                </g>
              </svg>
              <div className="ynx-cap"><span>Replay · 1.0×</span><span style={{ color: '#FA8C38' }} id="btl">Annotating…</span></div>
            </div>
          </article>

          <article className="ynx-card ynx-s2" tabIndex={0}>
            <div className="ynx-ico">📓</div>
            <h3>Trade Journal + Screenshots</h3>
            <p>Notes, emotional state, conditions and charts, logged on every trade.</p>
            <div className="ynx-viz" id="jr"></div>
          </article>

          <article className="ynx-card ynx-s2" tabIndex={0}>
            <div className="ynx-ico">🛡️</div>
            <h3>Account &amp; Challenge Tracker</h3>
            <p>Daily loss, drawdown and targets across every prop account. Never blow a funded account again.</p>
            <div className="ynx-viz" id="tk"></div>
          </article>

          <article className="ynx-card ynx-s4" tabIndex={0}>
            <div className="ynx-ai">
              <div>
                <div className="ynx-ico">🤖</div>
                <h3>AI Trading Assistant</h3>
                <p>Your mentor, available 24/7. Ask about patterns, get pre-session briefings and post-trade debriefs, powered by your own journal data.</p>
                <p style={{ marginTop: 14, borderLeft: '2px solid rgba(250,140,56,.4)', paddingLeft: 14, fontSize: 13, color: '#9095A2' }}>Your core trading records stay local-first, and you stay in control.</p>
              </div>
              <div className="ynx-chat">
                <div className="ynx-who">YUNIX AI</div>
                <div className="ynx-bub" id="a1" style={{ minHeight: 96 }}></div>
                <div className="ynx-who" style={{ textAlign: 'right' }}>YOU</div>
                <div className="ynx-bub me" id="a2" style={{ opacity: 0 }}>Yes, and what’s my best session historically?</div>
              </div>
            </div>
          </article>
        </div>
      </div>
    </section>
  );
}

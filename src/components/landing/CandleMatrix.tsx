import { useEffect, useRef } from "react";

export default function CandleMatrix() {
  const svgRef = useRef<SVGSVGElement | null>(null);

  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;

    const COLOR_BULL = '#F59E0B';
    const COLOR_BEAR = '#646873';
    const SIZE_TIERS = [
      { scale: 0.55, weight: 0.42 },
      { scale: 0.95, weight: 0.38 },
      { scale: 1.45, weight: 0.20 },
    ];

    function pickBinaryScale() {
      const r = Math.random();
      let acc = 0;
      for (const tier of SIZE_TIERS) {
        acc += tier.weight;
        if (r <= acc) return tier.scale;
      }
      return 1.0;
    }

    function renderCandles() {
      if (!svg) return;
      const width = window.innerWidth;
      const height = window.innerHeight;
      svg.setAttribute('viewBox', `0 0 ${width} ${height}`);

      const areaFactor = Math.max(0.6, (width * height) / (1440 * 900));
      const desired = Math.round(220 * areaFactor);
      const placed: Array<{ x: number; y: number; minSpacing: number }> = [];
      let markup = '';
      let attempts = 0;
      const maxAttempts = desired * 12;

      while (placed.length < desired && attempts < maxAttempts) {
        attempts++;
        const scale = pickBinaryScale();
        const bodyW = +(6.5 * scale).toFixed(2);
        const bodyH = +((14 + Math.random() * 14) * scale).toFixed(2);
        const wickW = +(1.6 * Math.max(0.75, scale)).toFixed(2);
        const topWick = +((4 + Math.random() * 7) * scale).toFixed(2);
        const botWick = +((4 + Math.random() * 7) * scale).toFixed(2);
        const totalH = topWick + bodyH + botWick;

        const padX = Math.max(18, bodyW);
        const padY = Math.max(24, totalH * 0.6);
        const cx = padX + Math.random() * Math.max(10, width - padX * 2);
        const cy = padY + Math.random() * Math.max(10, height - padY * 2);

        const minSpacing = Math.max(18, 22 * scale);
        let tooClose = false;
        for (let i = 0; i < placed.length; i++) {
          const p = placed[i];
          const dx = p.x - cx;
          const dy = p.y - cy;
          const requiredDist = (minSpacing + p.minSpacing) * 0.52;
          if (dx * dx + dy * dy < requiredDist * requiredDist) {
            tooClose = true;
            break;
          }
        }
        if (tooClose) continue;
        placed.push({ x: cx, y: cy, minSpacing });

        const isBull = Math.random() > 0.46;
        const color = isBull ? COLOR_BULL : COLOR_BEAR;
        const topY = cy - totalH / 2;
        const bodyY = topY + topWick;
        markup += `
        <g opacity="${(0.55 + Math.random() * 0.25).toFixed(2)}">
          <rect x="${(cx - wickW / 2).toFixed(1)}" y="${topY.toFixed(1)}" width="${wickW}" height="${totalH.toFixed(1)}" fill="${color}" />
          <rect x="${(cx - bodyW / 2).toFixed(1)}" y="${bodyY.toFixed(1)}" width="${bodyW}" height="${bodyH}" rx="0.6" fill="${color}" />
        </g>`;
      }
      svg.innerHTML = markup;
    }

    const onMove = (e: PointerEvent) => {
      svg.style.setProperty('--mx', `${e.clientX}px`);
      svg.style.setProperty('--my', `${e.clientY}px`);
    };
    const onLeave = () => {
      svg.style.setProperty('--mx', '-999px');
      svg.style.setProperty('--my', '-999px');
    };

    let resizeTimer: number | undefined;
    const onResize = () => {
      window.clearTimeout(resizeTimer);
      resizeTimer = window.setTimeout(renderCandles, 180);
    };

    window.addEventListener('pointermove', onMove, { passive: true });
    document.addEventListener('pointerleave', onLeave);
    window.addEventListener('resize', onResize);
    renderCandles();

    return () => {
      window.removeEventListener('pointermove', onMove);
      document.removeEventListener('pointerleave', onLeave);
      window.removeEventListener('resize', onResize);
      window.clearTimeout(resizeTimer);
    };
  }, []);

  return <svg ref={svgRef} id="ynxCandleMatrix" className="ynx-candle-bg" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" />;
}

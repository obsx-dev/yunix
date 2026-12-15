import { useScrollProgress, useMouseParallax } from '@/hooks/useScrollAnimation';
import { cn } from '@/lib/utils';

interface ScrollGradientBackgroundProps {
  className?: string;
}

export default function ScrollGradientBackground({ className }: ScrollGradientBackgroundProps) {
  const scrollProgress = useScrollProgress();
  const mousePos = useMouseParallax(30);
  const gradientOffset = scrollProgress * 100;

  return (
    <div className={cn('fixed inset-0 pointer-events-none overflow-hidden -z-10', className)}>
      {/* Primary warm amber orb */}
      <div
        className="absolute w-[900px] h-[900px] rounded-full blur-[140px] opacity-20 transition-transform duration-300 will-change-transform"
        style={{
          background: 'radial-gradient(circle, hsl(24 95% 58% / 0.35) 0%, transparent 68%)',
          top: `${-220 + gradientOffset * 1.6 + mousePos.y}px`,
          right: `${-180 - gradientOffset * 0.8 + mousePos.x}px`,
          transform: `scale(${1 + scrollProgress * 0.2}) translateZ(0)`,
        }}
      />

      {/* Secondary deep orange orb */}
      <div
        className="absolute w-[700px] h-[700px] rounded-full blur-[120px] opacity-15 transition-transform duration-300 will-change-transform"
        style={{
          background: 'radial-gradient(circle, hsl(16 92% 52% / 0.28) 0%, transparent 70%)',
          bottom: `${-180 - gradientOffset * 1.2 - mousePos.y}px`,
          left: `${-160 + gradientOffset * 0.4 - mousePos.x}px`,
          transform: `scale(${1.15 - scrollProgress * 0.15}) translateZ(0)`,
        }}
      />

      {/* Soft amber core */}
      <div
        className="absolute w-[420px] h-[420px] rounded-full blur-[90px] opacity-10 transition-transform duration-500 will-change-transform"
        style={{
          background: 'radial-gradient(circle, hsl(32 96% 62% / 0.22) 0%, transparent 72%)',
          top: `${42 + gradientOffset * 2.2}%`,
          left: `${34 + Math.sin(scrollProgress * Math.PI) * 8}%`,
          transform: 'translateZ(0)',
        }}
      />

      {/* Subtle grid pattern overlay */}
      <div
        className="absolute inset-0 opacity-[0.035] will-change-transform"
        style={{
          backgroundImage: `
            linear-gradient(hsl(var(--foreground) / 0.35) 1px, transparent 1px),
            linear-gradient(90deg, hsl(var(--foreground) / 0.35) 1px, transparent 1px)
          `,
          backgroundSize: '72px 72px',
          transform: `translateY(${scrollProgress * -20}px) translateZ(0)`,
          maskImage: 'radial-gradient(ellipse at center, black 30%, transparent 85%)',
          WebkitMaskImage: 'radial-gradient(ellipse at center, black 30%, transparent 85%)',
        }}
      />

      {/* Noise texture overlay */}
      <div
        className="absolute inset-0 opacity-[0.035] pointer-events-none will-change-transform"
        style={{
          backgroundImage: `url("data:image/svg+xml,%3Csvg viewBox='0 0 256 256' xmlns='http://www.w3.org/2000/svg'%3E%3Cfilter id='noise'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.9' numOctaves='4' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23noise)'/%3E%3C/svg%3E")`,
          mixBlendMode: 'overlay',
          transform: 'translateZ(0)',
        }}
      />
    </div>
  );
}

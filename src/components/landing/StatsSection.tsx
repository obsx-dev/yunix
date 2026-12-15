import ScrollReveal from './ScrollReveal';
import AnimatedCounter from './AnimatedCounter';
import { Users, Shield, HardDrive, Sparkles } from 'lucide-react';

interface StatsSectionProps {
  userCount: number;
}

export default function StatsSection({ userCount }: StatsSectionProps) {
  const safeCount = userCount > 0 ? userCount : 60;
  const items = [
    { icon: Users, label: 'Traders signed up', value: safeCount, suffix: '+', numeric: true },
    { icon: HardDrive, label: 'Local-first storage', text: 'On your device', numeric: false },
    { icon: Shield, label: 'Data privacy', text: 'No harvesting', numeric: false },
    { icon: Sparkles, label: 'Built for discipline', text: 'Journal. Review. Improve.', numeric: false },
  ];

  return (
    <section className="relative py-20 lg:py-28 px-4 sm:px-6 lg:px-8 overflow-hidden">
      <div className="absolute inset-0 pointer-events-none" style={{ background: 'radial-gradient(ellipse at center, hsl(var(--primary) / 0.08) 0%, transparent 70%)' }} />
      <div className="max-w-7xl mx-auto relative z-10">
        <ScrollReveal direction="up">
          <div className="max-w-2xl mb-12">
            <div className="flex items-center gap-3 mb-5">
              <span className="h-px w-8 bg-primary/70" />
              <span className="text-[11px] font-semibold tracking-[0.18em] uppercase text-muted-foreground">Why Yunix</span>
            </div>
            <h2 className="font-display text-3xl sm:text-4xl lg:text-5xl font-extrabold tracking-[-0.03em] mb-4">
              Built for traders who value <span className="text-primary">clarity</span>
            </h2>
            <p className="text-lg text-muted-foreground leading-relaxed">
              A focused trading workspace with honest numbers and privacy-first foundations.
            </p>
          </div>
        </ScrollReveal>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 lg:gap-5">
          {items.map((stat, index) => (
            <ScrollReveal key={stat.label} direction="up" delay={index * 100}>
              <div className="group relative h-full p-6 rounded-2xl bg-card/60 border border-border hover:border-primary/25 transition-colors duration-300">
                <div className="inline-flex items-center justify-center h-11 w-11 rounded-xl bg-primary/10 border border-primary/20 mb-5">
                  <stat.icon className="h-5 w-5 text-primary" />
                </div>
                <div className="font-display text-2xl sm:text-3xl font-bold text-foreground mb-2">
                  {stat.numeric ? (
                    <span className="text-primary"><AnimatedCounter target={stat.value as number} suffix={stat.suffix} duration={2200} /></span>
                  ) : (
                    <span className="text-foreground">{stat.text}</span>
                  )}
                </div>
                <div className="text-sm text-muted-foreground font-medium">{stat.label}</div>
              </div>
            </ScrollReveal>
          ))}
        </div>
      </div>
    </section>
  );
}

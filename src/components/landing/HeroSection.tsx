import { useNavigate } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { ArrowRight, Play, ChevronDown, Shield, Database, Sparkles } from 'lucide-react';
import ScrollReveal from './ScrollReveal';
import AnimatedCounter from './AnimatedCounter';
import DashboardMockup from './DashboardMockup';

interface HeroSectionProps {
  userCount: number;
}

export default function HeroSection({ userCount }: HeroSectionProps) {
  const navigate = useNavigate();
  const safeCount = userCount > 0 ? userCount : 60;

  return (
    <section className="relative min-h-screen flex flex-col justify-center pt-28 lg:pt-36 pb-16 lg:pb-24 px-4 sm:px-6 lg:px-8 overflow-hidden">
      <div className="absolute inset-0 overflow-hidden pointer-events-none">
        <div
          className="absolute -top-[140px] right-[-80px] w-[760px] h-[760px] rounded-full blur-[100px]"
          style={{ background: 'radial-gradient(circle, rgba(250,140,56,0.20) 0%, rgba(217,107,0,0.06) 35%, transparent 72%)' }}
        />
        <div
          className="absolute bottom-[-120px] left-[-120px] w-[560px] h-[560px] rounded-full blur-[100px]"
          style={{ background: 'radial-gradient(circle, rgba(255,166,77,0.10) 0%, transparent 72%)' }}
        />
        <div
          className="absolute inset-0 opacity-[0.08]"
          style={{
            backgroundImage: 'linear-gradient(hsl(var(--foreground) / 0.18) 1px, transparent 1px), linear-gradient(90deg, hsl(var(--foreground) / 0.18) 1px, transparent 1px)',
            backgroundSize: '88px 88px',
            maskImage: 'radial-gradient(ellipse 70% 60% at 50% 35%, black 30%, transparent 100%)',
            WebkitMaskImage: 'radial-gradient(ellipse 70% 60% at 50% 35%, black 30%, transparent 100%)',
          }}
        />
      </div>

      <div className="max-w-7xl mx-auto relative z-10 w-full">
        <div className="grid lg:grid-cols-[1.1fr_0.9fr] gap-10 lg:gap-8 items-end">
          <div className="max-w-3xl">
            <ScrollReveal direction="fade" delay={0}>
              <div className="inline-flex items-center gap-3 mb-8">
                <span className="h-px w-10 bg-primary/70" />
                <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-primary/10 border border-primary/20">
                  <span className="w-1.5 h-1.5 rounded-full bg-primary" />
                  <span className="text-[11px] font-semibold text-primary uppercase tracking-[0.18em]">
                    Local-first <span className="text-primary/70 mx-1">/</span> Private by design
                  </span>
                </div>
              </div>
            </ScrollReveal>

            <ScrollReveal direction="up" delay={100}>
              <p className="text-[11px] sm:text-xs font-semibold tracking-[0.28em] uppercase text-muted-foreground mb-5">
                Yunix Trading Journal
              </p>
              <h1 className="font-display text-4xl sm:text-5xl md:text-6xl lg:text-7xl font-extrabold tracking-[-0.03em] leading-[0.95] mb-6">
                <span className="block text-foreground">The Journal That</span>
                <span className="block text-primary mt-2">Funded Traders</span>
                <span className="block text-foreground/45 mt-2">Actually Use</span>
              </h1>
            </ScrollReveal>

            <ScrollReveal direction="up" delay={200}>
              <div className="flex flex-col sm:flex-row sm:items-start gap-6 mb-10">
                <div className="hidden sm:block w-px self-stretch bg-gradient-to-b from-primary/60 via-primary/20 to-transparent" />
                <p className="text-base sm:text-lg text-muted-foreground max-w-xl leading-relaxed">
                  Track every trade. Decode every pattern. Let AI reveal what's holding you back — before the market does.
                </p>
              </div>
            </ScrollReveal>

            <ScrollReveal direction="up" delay={300}>
              <div className="flex flex-col sm:flex-row items-start sm:items-center gap-4">
                <button
                  type="button"
                  onClick={() => navigate('/auth')}
                  className="btn-mag p group w-full sm:w-auto"
                  data-mag
                >
                  <span>Start Free <ArrowRight className="h-4 w-4 group-hover:translate-x-1 transition-transform" /></span>
                </button>
                <button
                  type="button"
                  onClick={() => navigate('/auth')}
                  className="btn-mag group w-full sm:w-auto"
                  data-mag
                >
                  <span><Play className="h-4 w-4 text-primary group-hover:scale-110 transition-transform" /> Watch Demo</span>
                </button>
                <p className="text-xs text-muted-foreground sm:ml-2">No credit card required</p>
              </div>
            </ScrollReveal>
          </div>

          <ScrollReveal direction="scale" delay={250}>
            <div className="relative lg:pb-6">
              <div className="absolute -inset-4 rounded-3xl bg-primary/5 blur-2xl pointer-events-none" />
              <div className="relative rounded-2xl border border-border bg-card/60 backdrop-blur-sm p-5 sm:p-6">
                <div className="flex items-center justify-between pb-4 border-b border-border">
                  <span className="text-[11px] font-semibold tracking-[0.18em] uppercase text-muted-foreground">Built for real traders</span>
                  <span className="text-[11px] font-mono text-primary">YUNIX</span>
                </div>

                <div className="pt-5">
                  <div className="flex items-end gap-3">
                    <div className="font-display text-4xl sm:text-5xl font-bold text-primary leading-none">
                      <AnimatedCounter target={safeCount} suffix="+" duration={1800} />
                    </div>
                    <p className="text-sm text-muted-foreground pb-1">traders signed up</p>
                  </div>
                  <p className="mt-3 text-sm text-muted-foreground leading-relaxed max-w-sm">
                    A growing community using Yunix to journal trades, review performance, and build discipline.
                  </p>
                </div>

                <div className="mt-6 grid gap-3">
                  {[
                    { icon: Database, title: 'Local-first storage', text: 'Your trading data stays on your device.' },
                    { icon: Shield, title: 'Private by default', text: 'No harvesting. No selling your data.' },
                    { icon: Sparkles, title: 'AI when you need it', text: 'Insights that help you improve, not noise.' },
                  ].map((item) => (
                    <div key={item.title} className="flex items-start gap-3 rounded-xl border border-border bg-background/40 px-4 py-3">
                      <div className="mt-0.5 h-8 w-8 rounded-lg bg-primary/10 border border-primary/20 flex items-center justify-center shrink-0">
                        <item.icon className="h-4 w-4 text-primary" />
                      </div>
                      <div>
                        <div className="text-sm font-medium text-foreground">{item.title}</div>
                        <div className="text-xs text-muted-foreground mt-0.5">{item.text}</div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </ScrollReveal>
        </div>

        <ScrollReveal direction="up" delay={450} className="mt-12 sm:mt-16 lg:mt-20">
          <div className="relative">
            <div className="flex items-center justify-between mb-4">
              <div className="flex items-center gap-3">
                <span className="h-px w-8 bg-primary/60" />
                <span className="text-[11px] font-semibold tracking-[0.2em] uppercase text-muted-foreground">Your trading workspace</span>
              </div>
              <span className="hidden sm:block text-[11px] text-muted-foreground">Built for disciplined execution</span>
            </div>
            <div className="relative max-w-[95vw] sm:max-w-[92vw] lg:max-w-6xl mx-auto">
              <div className="absolute -inset-px rounded-3xl bg-gradient-to-b from-primary/20 via-transparent to-transparent pointer-events-none" />
              <DashboardMockup />
            </div>
          </div>
        </ScrollReveal>

        <div className="absolute bottom-6 left-1/2 -translate-x-1/2 hidden md:flex items-center gap-3 text-muted-foreground">
          <span className="text-[10px] tracking-[0.2em] uppercase">Scroll</span>
          <ChevronDown className="h-4 w-4 animate-bounce" />
        </div>
      </div>
    </section>
  );
}

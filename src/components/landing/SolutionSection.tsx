import { Badge } from '@/components/ui/badge';
import { Sparkles, Shield, HardDrive, LineChart } from 'lucide-react';
import ScrollReveal from './ScrollReveal';
import YunixLogo from '@/components/YunixLogo';

export default function SolutionSection() {
  return (
    <section className="relative py-24 lg:py-32 px-4 sm:px-6 lg:px-8 overflow-hidden">
      <div className="absolute inset-0 pointer-events-none">
        <div
          className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[900px] h-[900px] rounded-full opacity-25 blur-3xl"
          style={{ background: 'radial-gradient(circle, hsl(var(--primary) / 0.22) 0%, transparent 68%)' }}
        />
      </div>

      <div className="max-w-7xl mx-auto relative z-10">
        <div className="grid lg:grid-cols-[1fr_1fr] gap-10 lg:gap-14 items-center">
          <ScrollReveal direction="up">
            <div>
              <div className="flex items-center gap-3 mb-5">
                <span className="h-px w-8 bg-primary/70" />
                <Badge variant="secondary" className="px-3 py-1 text-[11px] font-medium tracking-[0.18em] uppercase">
                  <Sparkles className="h-3 w-3 mr-1" />
                  The Solution
                </Badge>
              </div>
              <h2 className="font-display text-4xl sm:text-5xl lg:text-6xl font-extrabold tracking-[-0.03em] leading-[0.95] mb-6">
                This is where{' '}
                <span className="text-primary">everything changes</span>
              </h2>
              <p className="text-lg text-muted-foreground max-w-xl leading-relaxed mb-8">
                YUNIX brings journaling, analytics, and AI-powered insights into one focused workspace — so you can trade with clarity and discipline.
              </p>
              <div className="flex flex-wrap gap-3">
                {['AI-Powered', 'Real-time Analytics', 'Smart Journaling', 'Backtesting'].map((feature) => (
                  <span key={feature} className="px-4 py-2 rounded-full bg-primary/10 text-primary text-sm font-medium border border-primary/20">
                    {feature}
                  </span>
                ))}
              </div>
            </div>
          </ScrollReveal>

          <ScrollReveal direction="up" delay={120}>
            <div className="relative rounded-3xl border border-border bg-card/70 p-6 sm:p-8 overflow-hidden">
              <div className="absolute top-0 right-0 w-56 h-56 bg-primary/10 blur-3xl pointer-events-none" />
              <div className="flex items-center justify-between mb-8">
                <div className="inline-flex items-center justify-center p-4 rounded-2xl bg-background/60 border border-border">
                  <YunixLogo />
                </div>
                <span className="text-[11px] font-mono tracking-[0.16em] uppercase text-muted-foreground">Local-first workspace</span>
              </div>

              <div className="space-y-4">
                <div className="rounded-2xl border border-border bg-background/40 p-5">
                  <div className="flex items-start gap-4">
                    <div className="h-10 w-10 rounded-xl bg-primary/10 border border-primary/20 flex items-center justify-center shrink-0">
                      <HardDrive className="h-5 w-5 text-primary" />
                    </div>
                    <div>
                      <h3 className="font-display text-lg font-semibold mb-1">Your data stays yours</h3>
                      <p className="text-sm text-muted-foreground leading-relaxed">Yunix is built local-first. Your journal and trading data are stored on your device — not harvested, not sold, not used to profile you.</p>
                    </div>
                  </div>
                </div>

                <div className="grid sm:grid-cols-2 gap-4">
                  <div className="rounded-2xl border border-border bg-background/40 p-5">
                    <div className="h-10 w-10 rounded-xl bg-primary/10 border border-primary/20 flex items-center justify-center mb-4">
                      <Shield className="h-5 w-5 text-primary" />
                    </div>
                    <h3 className="font-semibold mb-1">Private by design</h3>
                    <p className="text-sm text-muted-foreground leading-relaxed">Trade with confidence knowing your personal data isn’t the product.</p>
                  </div>
                  <div className="rounded-2xl border border-border bg-background/40 p-5">
                    <div className="h-10 w-10 rounded-xl bg-primary/10 border border-primary/20 flex items-center justify-center mb-4">
                      <LineChart className="h-5 w-5 text-primary" />
                    </div>
                    <h3 className="font-semibold mb-1">Clarity that compounds</h3>
                    <p className="text-sm text-muted-foreground leading-relaxed">Turn every trade into feedback you can actually use.</p>
                  </div>
                </div>
              </div>
            </div>
          </ScrollReveal>
        </div>
      </div>
    </section>
  );
}

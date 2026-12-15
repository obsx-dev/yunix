import { useNavigate } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { ArrowRight } from 'lucide-react';
import ScrollReveal from './ScrollReveal';

export default function CTASection() {
  const navigate = useNavigate();

  return (
    <section className="py-20 lg:py-28 px-4 sm:px-6 lg:px-8">
      <div className="max-w-7xl mx-auto">
        <ScrollReveal direction="up">
          <div className="relative overflow-hidden rounded-3xl border border-border bg-card/70 px-6 py-12 sm:px-10 sm:py-16 lg:px-16 lg:py-20">
            <div className="absolute inset-0 pointer-events-none" style={{
              backgroundImage: `linear-gradient(hsl(var(--foreground) / 0.06) 1px, transparent 1px), linear-gradient(90deg, hsl(var(--foreground) / 0.06) 1px, transparent 1px)`,
              backgroundSize: '72px 72px',
              maskImage: 'radial-gradient(circle at 70% 40%, black 20%, transparent 85%)',
              WebkitMaskImage: 'radial-gradient(circle at 70% 40%, black 20%, transparent 85%)',
            }} />
            <div className="absolute -top-24 right-0 w-[420px] h-[420px] rounded-full bg-primary/10 blur-3xl pointer-events-none" />
            <div className="absolute top-0 left-0 right-0 h-px bg-gradient-to-r from-primary/50 via-primary/10 to-transparent" />

            <div className="relative grid lg:grid-cols-[1.1fr_0.9fr] gap-10 items-end">
              <div>
                <div className="flex items-center gap-3 mb-6">
                  <span className="h-px w-8 bg-primary/70" />
                  <span className="text-[11px] font-semibold tracking-[0.18em] uppercase text-muted-foreground">Get started</span>
                </div>
                <h2 className="font-display text-4xl sm:text-5xl lg:text-6xl font-extrabold tracking-[-0.03em] leading-[0.95] mb-6">
                  Start trading with<br />
                  <span className="text-primary">real clarity</span>
                </h2>
                <p className="text-lg text-muted-foreground max-w-xl leading-relaxed">
                  Journal every trade, review what matters, and build discipline with a workspace that keeps your data local and private.
                </p>
              </div>

              <div className="lg:justify-self-end w-full max-w-md">
                <div className="rounded-2xl border border-border bg-background/40 p-6">
                  <p className="text-sm text-muted-foreground mb-5">Create your free Yunix account and start building a trading process you can trust.</p>
                  <div className="flex flex-col gap-3">
                    <button
                      type="button"
                      onClick={() => navigate('/auth')}
                      className="btn-mag p group w-full justify-center"
                      data-mag
                    >
                      <span>Create Free Account <ArrowRight className="h-4 w-4 group-hover:translate-x-1 transition-transform" /></span>
                    </button>
                    <button
                      type="button"
                      onClick={() => navigate('/pricing')}
                      className="btn-mag w-full justify-center"
                      data-mag
                    >
                      <span>View Pricing</span>
                    </button>
                  </div>
                  <p className="mt-5 text-xs text-muted-foreground">
                    No credit card required • Free plan available • Cancel anytime
                  </p>
                </div>
              </div>
            </div>
          </div>
        </ScrollReveal>
      </div>
    </section>
  );
}

import { Badge } from '@/components/ui/badge';
import ScrollReveal from './ScrollReveal';

const problems = [
  {
    number: '01',
    title: 'Zero visibility',
    description: "Spreadsheets tell you nothing. You need real-time pattern recognition, not manual tallies that age out by Monday."
  },
  {
    number: '02',
    title: 'Emotion destroys discipline',
    description: "Every funded trader knows the feeling — revenge trades, moving stop-losses, doubling down. Without a journal you can't break the cycle."
  },
  {
    number: '03',
    title: 'No feedback loop',
    description: "Data without insight is noise. You need clear feedback that spots your weaknesses before they cost you the account."
  }
];

export default function ProblemSection() {
  return (
    <section className="py-24 lg:py-32 px-4 sm:px-6 lg:px-8">
      <div className="max-w-7xl mx-auto">
        <div className="grid lg:grid-cols-[0.9fr_1.1fr] gap-10 lg:gap-16 items-start mb-14">
          <ScrollReveal direction="up">
            <div>
              <div className="flex items-center gap-3 mb-5">
                <span className="h-px w-8 bg-primary/70" />
                <Badge variant="secondary" className="px-3 py-1 text-[11px] font-medium tracking-[0.18em] uppercase">The Problem</Badge>
              </div>
              <h2 className="font-display text-4xl sm:text-5xl lg:text-6xl font-extrabold tracking-[-0.03em] leading-[0.95]">
                Most traders fail <span className="text-primary">not</span><br />from bad trades
              </h2>
            </div>
          </ScrollReveal>
          <ScrollReveal direction="up" delay={100}>
            <p className="text-lg text-muted-foreground max-w-xl lg:pt-10 leading-relaxed">
              They fail from lack of clarity. No system. No feedback. No pattern recognition. That's what YUNIX fixes.
            </p>
          </ScrollReveal>
        </div>

        <div className="grid md:grid-cols-3 gap-4 lg:gap-5">
          {problems.map((problem, index) => (
            <ScrollReveal key={problem.number} direction="up" delay={index * 100}>
              <div className="group relative h-full rounded-2xl border border-border bg-card/70 p-8 lg:p-9 overflow-hidden transition-colors hover:border-primary/25 hover:bg-card">
                <div className="absolute top-0 left-0 right-0 h-px bg-gradient-to-r from-primary/60 to-transparent opacity-0 group-hover:opacity-100 transition-opacity" />
                <div className="flex items-start justify-between gap-4 mb-10">
                  <span className="font-mono text-sm text-primary/80">{problem.number}</span>
                  <span className="h-8 w-8 rounded-full border border-border bg-background/50 flex items-center justify-center text-muted-foreground group-hover:border-primary/30 group-hover:text-primary transition-colors">
                    <span className="block h-1.5 w-1.5 rounded-full bg-current" />
                  </span>
                </div>
                <h3 className="font-display text-2xl font-bold mb-4 tracking-tight">{problem.title}</h3>
                <p className="text-muted-foreground leading-relaxed">{problem.description}</p>
              </div>
            </ScrollReveal>
          ))}
        </div>
      </div>
    </section>
  );
}

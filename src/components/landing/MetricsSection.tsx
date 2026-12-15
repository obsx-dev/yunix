import ScrollReveal from './ScrollReveal';

const metrics = [
  { value: '60+', label: 'Traders signed up' },
  { value: 'Local-first', label: 'Your data stays on your device' },
  { value: 'Private', label: 'No harvesting or selling your data' },
  { value: '24/7', label: 'Your journal, always available' },
];

export default function MetricsSection() {
  return (
    <section className="py-14 px-4 sm:px-6 lg:px-8">
      <div className="max-w-7xl mx-auto">
        <ScrollReveal direction="up">
          <div className="rounded-2xl border border-border bg-card/50 px-6 py-8 sm:px-8">
            <div className="grid grid-cols-2 md:grid-cols-4 gap-8">
              {metrics.map((metric) => (
                <div key={metric.label} className="text-center md:text-left">
                  <div className={`font-display text-2xl sm:text-3xl font-bold mb-2 ${metric.value === '60+' ? 'text-primary' : 'text-foreground'}`}>
                    {metric.value}
                  </div>
                  <p className="text-sm text-muted-foreground leading-relaxed">{metric.label}</p>
                </div>
              ))}
            </div>
          </div>
        </ScrollReveal>
      </div>
    </section>
  );
}

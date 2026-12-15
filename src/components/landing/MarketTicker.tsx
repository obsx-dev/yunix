import React from 'react';

interface TickerItem {
  symbol: string;
  value: string;
  change: string;
  isPositive: boolean;
}

const tickerItems: TickerItem[] = [
  { symbol: 'EURUSD', value: '1.0842', change: '+0.12%', isPositive: true },
  { symbol: 'GBPUSD', value: '1.2674', change: '+0.08%', isPositive: true },
  { symbol: 'NAS100', value: '17,923', change: '+1.24%', isPositive: true },
  { symbol: 'SPX500', value: '5,102', change: '-0.31%', isPositive: false },
  { symbol: 'XAUUSD', value: '2,341', change: '+0.54%', isPositive: true },
  { symbol: 'USDJPY', value: '153.20', change: '-0.17%', isPositive: false },
  { symbol: 'BTCUSD', value: '67,420', change: '+2.11%', isPositive: true },
  { symbol: 'GBPJPY', value: '191.44', change: '+0.26%', isPositive: true },
];

function Row({ reverse = false }: { reverse?: boolean }) {
  // Duplicate twice so -50% transform loops seamlessly.
  const items = [...tickerItems, ...tickerItems];
  return (
    <div className="flex overflow-hidden">
      <div className={`flex min-w-max items-center gap-10 sm:gap-14 py-1 ${reverse ? 'animate-marquee-reverse' : 'animate-marquee'}`}>
        {items.map((item, index) => (
          <TickerItem key={`${reverse ? 'r' : 'l'}-${index}-${item.symbol}`} {...item} />
        ))}
      </div>
    </div>
  );
}

export default function MarketTicker() {
  return (
    <div className="relative my-16 border-y border-border bg-[#0a0b10] overflow-hidden">
      <div className="absolute top-0 bottom-0 left-0 w-24 sm:w-40 bg-gradient-to-r from-background to-transparent z-10 pointer-events-none" />
      <div className="absolute top-0 bottom-0 right-0 w-24 sm:w-40 bg-gradient-to-l from-background to-transparent z-10 pointer-events-none" />
      <div className="absolute left-4 sm:left-8 top-1/2 -translate-y-1/2 z-20 hidden md:flex items-center gap-2">
        <span className="w-1.5 h-1.5 rounded-full bg-primary" />
        <span className="text-[10px] font-semibold tracking-[0.2em] uppercase text-muted-foreground">Markets</span>
      </div>

      <div className="py-5 sm:py-6 space-y-4">
        <Row />
        <div className="h-px bg-border/70 mx-6 sm:mx-10" />
        <Row reverse />
      </div>
    </div>
  );
}

function TickerItem({ symbol, value, change, isPositive }: TickerItem) {
  return (
    <div className="flex items-center gap-3 font-mono text-sm sm:text-[15px] whitespace-nowrap px-1">
      <span className="font-semibold text-foreground tracking-wide">{symbol}</span>
      <span className="text-muted-foreground">{value}</span>
      <span className={`text-xs sm:text-sm ${isPositive ? 'text-emerald-400' : 'text-red-400'}`}>
        {change}
      </span>
      <span className="ml-4 h-1 w-1 rounded-full bg-border" aria-hidden="true" />
    </div>
  );
}

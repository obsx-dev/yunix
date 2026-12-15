import { useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Menu, ArrowDownToLine, ArrowRight, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import MobileNavigation from "@/components/MobileNavigation";
import { initLandingFx } from "@/hooks/useLandingFx";
import { supabase } from "@/integrations/supabase/client";

const specRows = [
  { index: "01", title: "Native Engine", desc: "A desktop-native runtime built for trading workflows. No browser tabs, no extension overhead, no throttled background execution.", meta: "WIN32 / X64" },
  { index: "02", title: "Hardware Acceleration", desc: "GPU-accelerated charting and smooth interaction at high refresh rates, so your workspace stays responsive under load.", meta: "120FPS TARGET" },
  { index: "03", title: "Local Vault Architecture", desc: "Your journal, accounts, and analytics stay on your machine in a local-first vault. Private by default, with zero telemetry.", meta: "SQLITE / LOCAL-FIRST" },
];

const requirements = [
  { k: "OS", v: "Windows 10 / 11 (64-bit)" },
  { k: "CPU", v: "Dual-core 2.0 GHz+" },
  { k: "RAM", v: "8 GB minimum (16 GB recommended)" },
  { k: "STORAGE", v: "500 MB available space" },
  { k: "GPU", v: "DirectX 11 compatible" },
  { k: "NETWORK", v: "Optional (offline ready)" },
];

const changelog = [
  { ver: "v3.0.0", date: "2026", tag: "CURRENT", notes: ["Native desktop workspace shell", "Local-first vault architecture", "Performance-focused charting pipeline", "Dark technical drafting UI system"] },
  { ver: "v2.x", date: "2025", tag: "PREVIOUS", notes: ["Web workspace foundation", "Trade journal and analytics core", "Account and backtesting workflows"] },
];

type StatState = { total: number; exe: number; zip: number; lastClick: string };
const STAT_KEY = 'ynx_download_stats_v1';
const defaultStats: StatState = { total: 0, exe: 0, zip: 0, lastClick: '—' };
function readStats(): StatState { try { const raw = localStorage.getItem(STAT_KEY); return raw ? { ...defaultStats, ...JSON.parse(raw) } : { ...defaultStats }; } catch { return { ...defaultStats }; } }
function writeStats(next: StatState) { try { localStorage.setItem(STAT_KEY, JSON.stringify(next)); } catch { /* ignore */ } }

const CHANNELS = [
  { id: 'yt_yunix', group: 'official', title: 'YouTube — @yunixgroup', href: 'https://www.youtube.com/@yunixgroup?sub_confirmation=1' },
  { id: 'tg_yunix', group: 'official', title: 'Telegram — OfficialYunix', href: 'https://t.me/OfficialYunix' },
  { id: 'ig_yunix', group: 'official', title: 'Instagram — @yunixofficial1', href: 'https://www.instagram.com/yunixofficial1' },
  { id: 'tt_yunix', group: 'official', title: 'TikTok — @yunixofficial', href: 'https://www.tiktok.com/@yunixofficial' },
  { id: 'tg_personal', group: 'personal', title: 'Telegram — sonfx1', href: 'https://t.me/sonfx1' },
  { id: 'tt_personal', group: 'personal', title: 'TikTok — @sontrading_1', href: 'https://www.tiktok.com/@sontrading_1' },
] as const;

type DownloadKind = 'exe' | 'zip';

export default function Download() {
  const navigate = useNavigate();
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [stats, setStats] = useState<StatState>(defaultStats);
  const [syncLabel, setSyncLabel] = useState('INCREMENTS ON EVERY DOWNLOAD CLICK');
  const [user, setUser] = useState<import('@supabase/supabase-js').User | null>(null);

  const [gateOpen, setGateOpen] = useState(false);
  const [pendingKind, setPendingKind] = useState<DownloadKind>('exe');
  const [pendingHref, setPendingHref] = useState('/Yunix-Setup.exe');
  const [visited, setVisited] = useState<Record<string, boolean>>({});
  const [proofHandle, setProofHandle] = useState('');
  const [proofFileName, setProofFileName] = useState('');
  const [hasProofFile, setHasProofFile] = useState(false);
  const [gateError, setGateError] = useState('');
  const [countdownActive, setCountdownActive] = useState(false);
  const [countdown, setCountdown] = useState(10);
  const [downloadStarted, setDownloadStarted] = useState(false);
  const timerRef = useRef<number | null>(null);

  useEffect(() => { return initLandingFx(); }, []);
  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => setUser(session?.user ?? null));
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => setUser(session?.user ?? null));
    return () => subscription.unsubscribe();
  }, []);
  useEffect(() => {
    const local = readStats();
    setStats(local);
    (async () => {
      try {
        const { data, error } = await supabase.from('download_stats').select('key,count,updated_at');
        if (error || !data) return;
        const map: Record<string, number> = {};
        let last: string | null = null;
        for (const row of data as Array<{ key: string; count: number; updated_at?: string }>) { map[row.key] = Number(row.count || 0); if (row.updated_at && (!last || row.updated_at > last)) last = row.updated_at; }
        setStats((prev) => {
          const merged: StatState = { total: Math.max(prev.total, map.total || 0), exe: Math.max(prev.exe, map.exe || 0), zip: Math.max(prev.zip, map.zip || 0), lastClick: prev.lastClick !== '—' ? prev.lastClick : (last ? new Date(last).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }) : '—') };
          writeStats(merged); return merged;
        });
        setSyncLabel('LIVE SYNCED');
      } catch { /* ignore */ }
    })();
  }, []);

  useEffect(() => () => { if (timerRef.current) window.clearInterval(timerRef.current); }, []);

  const recordStat = (kind: DownloadKind) => {
    const nowTime = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    setStats((prev) => {
      const next: StatState = { total: (prev.total || 0) + 1, exe: kind === 'exe' ? (prev.exe || 0) + 1 : (prev.exe || 0), zip: kind === 'zip' ? (prev.zip || 0) + 1 : (prev.zip || 0), lastClick: `${kind.toUpperCase()} · ${nowTime}` };
      writeStats(next); return next;
    });
    (async () => {
      try { await supabase.rpc('increment_download_stat', { metric_key: 'total' }); await supabase.rpc('increment_download_stat', { metric_key: kind }); setSyncLabel('LIVE SYNCED'); } catch { /* ignore */ }
    })();
  };

  const resetGate = () => {
    if (timerRef.current) { window.clearInterval(timerRef.current); timerRef.current = null; }
    setVisited({});
    setProofHandle('');
    setProofFileName('');
    setHasProofFile(false);
    setGateError('');
    setCountdownActive(false);
    setCountdown(10);
    setDownloadStarted(false);
  };

  const closeGate = () => { resetGate(); setGateOpen(false); };

  const openGate = (kind: DownloadKind, href: string) => {
    resetGate();
    setPendingKind(kind);
    setPendingHref(href);
    setGateOpen(true);
  };

  const handleDownloadClick = async (e: React.MouseEvent<HTMLAnchorElement>, kind: DownloadKind) => {
    e.preventDefault();
    const href = (e.currentTarget.getAttribute('href') || (kind === 'zip' ? '/Yunix-Portable.zip' : '/Yunix-Setup.exe'));
    const { data: { session } } = await supabase.auth.getSession();
    if (!session?.user) {
      navigate('/auth?returnTo=/download');
      return;
    }
    setUser(session.user);
    openGate(kind, href);
  };

  const markVisited = (id: string) => {
    setVisited((v) => ({ ...v, [id]: true }));
    setGateError('');
  };

  const triggerFileDownload = (href: string) => {
    const a = document.createElement('a');
    a.href = href;
    a.setAttribute('download', '');
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  const startCountdown = () => {
    const allVisited = CHANNELS.every((c) => visited[c.id]);
    const handleOk = proofHandle.trim().length > 0;
    const proofOk = handleOk || hasProofFile;
    if (!allVisited) { setGateError(`Please open and join all 6 channels first (${Object.values(visited).filter(Boolean).length}/6 opened).`); return; }
    if (!proofOk) { setGateError('Please enter your handle/username or attach proof before continuing.'); return; }
    setGateError('');
    setCountdownActive(true);
    setCountdown(10);
    setDownloadStarted(false);

    let remaining = 10;
    timerRef.current = window.setInterval(() => {
      remaining -= 1;
      if (remaining > 0) {
        setCountdown(remaining);
      } else {
        if (timerRef.current) { window.clearInterval(timerRef.current); timerRef.current = null; }
        setCountdown(0);
        setDownloadStarted(true);
        recordStat(pendingKind);
        triggerFileDownload(pendingHref);
      }
    }, 1000);
  };

  const official = CHANNELS.filter((c) => c.group === 'official');
  const personal = CHANNELS.filter((c) => c.group === 'personal');

  return (
    <div className="min-h-screen bg-transparent text-[#F4F4F5] overflow-x-hidden" style={{ fontFamily: "'Plus Jakarta Sans', Inter, system-ui, sans-serif" }}>
      <div id="prog"></div>
      <div id="glow" aria-hidden="true"></div>

      {/* Existing nav pattern (NOT modified globally) */}
      <header className="ynx-header">
        <nav id="island" aria-label="Main">
          <Link className="ynx-brand" to="/" aria-label="YUNIX home">
            <img src="/yunix logo.png" alt="" onError={(e) => { (e.currentTarget as HTMLImageElement).style.display = 'none'; }} />
            <b>YUNIX</b>
          </Link>
          <div id="dock">
            <i id="pill"></i>
            <a href="/#features">Features</a>
            <a href="/#why">Why Yunix</a>
            <Link to="/pricing">Pricing</Link>
            <Link to="/download">Download</Link>
          </div>
          <div className="nav-r">
            <Link className="btn-mag sm ghost hidden sm:inline-flex" to="/auth" data-mag><span>Sign In</span></Link>
            <Link className="btn-mag sm p" to="/auth" data-mag><span>Get Started</span></Link>
            <Button variant="ghost" size="icon" className="md:hidden h-10 w-10 min-h-[44px] min-w-[44px] ml-1" onClick={() => setIsMobileMenuOpen(true)} aria-label="Open menu">
              <Menu className="h-5 w-5" />
            </Button>
          </div>
        </nav>
      </header>
      <MobileNavigation isOpen={isMobileMenuOpen} onClose={() => setIsMobileMenuOpen(false)} />

      <main>
        <section id="orbital-overview" className="dl-hero">
          <div className="dl-hero-grid" aria-hidden="true" />
          <svg className="dl-orbits" viewBox="0 0 1200 1200" aria-hidden="true">
            <defs><radialGradient id="dlOrbitGlow" cx="50%" cy="50%" r="50%"><stop offset="0%" stopColor="#FA8C38" stopOpacity="0.22" /><stop offset="100%" stopColor="#FA8C38" stopOpacity="0" /></radialGradient></defs>
            <circle cx="600" cy="600" r="520" fill="none" stroke="rgba(255,255,255,0.08)" strokeWidth="1" />
            <circle cx="600" cy="600" r="430" fill="none" stroke="rgba(255,255,255,0.10)" strokeWidth="1" />
            <circle cx="600" cy="600" r="340" fill="none" stroke="rgba(250,140,56,0.22)" strokeWidth="1" />
            <circle cx="600" cy="600" r="250" fill="none" stroke="rgba(255,255,255,0.09)" strokeWidth="1" />
            <circle cx="600" cy="600" r="160" fill="none" stroke="rgba(255,255,255,0.07)" strokeWidth="1" />
            <circle cx="600" cy="600" r="340" fill="url(#dlOrbitGlow)" />
            <path d="M600 80 L600 1120 M80 600 L1120 600" stroke="rgba(255,255,255,0.04)" strokeWidth="1" />
            <path d="M250 250 L950 950 M950 250 L250 950" stroke="rgba(255,255,255,0.03)" strokeWidth="1" />
            {[[600,170],[1030,600],[600,1030],[170,600],[840,360],[360,360],[360,840],[840,840],[940,600],[260,600]].map(([cx,cy],i)=>(
              <g key={i}><circle cx={cx} cy={cy} r="3" fill={i<4?"#FA8C38":"rgba(255,255,255,0.45)"} /><circle cx={cx} cy={cy} r="10" fill="none" stroke={i<4?"rgba(250,140,56,0.35)":"rgba(255,255,255,0.10)"} strokeWidth="1" /></g>
            ))}
          </svg>
          <div className="dl-ruler" aria-hidden="true">{Array.from({ length: 33 }).map((_, i) => (<div key={i} className={`dl-tick ${i % 8 === 0 ? 'major' : i % 4 === 0 ? 'mid' : ''}`}>{i % 8 === 0 && <span>{String(100 - Math.round((i / 32) * 100)).padStart(2, '0')}</span>}</div>))}</div>
          <div className="dl-tile dl-tile-a"><div className="dl-tile-icon"><svg width="20" height="20" viewBox="0 0 24 24" fill="none"><path d="M4 19h16M6 16V9m6 7V5m6 11v-7" stroke="#FA8C38" strokeWidth="1.5" strokeLinecap="round"/></svg></div><span className="dl-tile-label">ANALYTICS</span></div>
          <div className="dl-tile dl-tile-b"><div className="dl-tile-icon"><svg width="20" height="20" viewBox="0 0 24 24" fill="none"><path d="M7 7h10v10H7z" stroke="#FA8C38" strokeWidth="1.5"/><path d="M4 4h3M17 4h3M4 20h3M17 20h3" stroke="#FA8C38" strokeWidth="1.5" strokeLinecap="round"/></svg></div><span className="dl-tile-label">JOURNAL</span></div>
          <div className="dl-tile dl-tile-c"><div className="dl-tile-icon"><svg width="20" height="20" viewBox="0 0 24 24" fill="none"><path d="M12 3v18M3 12h18" stroke="#FA8C38" strokeWidth="1.5" strokeLinecap="round"/><circle cx="12" cy="12" r="7" stroke="#FA8C38" strokeWidth="1.5"/></svg></div><span className="dl-tile-label">EXECUTION</span></div>
          <div className="dl-tile dl-tile-d"><div className="dl-tile-icon"><svg width="20" height="20" viewBox="0 0 24 24" fill="none"><path d="M4 12a8 8 0 1 0 2.34-5.66" stroke="#FA8C38" strokeWidth="1.5" strokeLinecap="round"/><path d="M4 5v4h4" stroke="#FA8C38" strokeWidth="1.5" strokeLinecap="round"/></svg></div><span className="dl-tile-label">BACKTEST</span></div>
          <div className="dl-tile dl-tile-e"><div className="dl-tile-icon"><svg width="20" height="20" viewBox="0 0 24 24" fill="none"><path d="M12 3l7 3v5c0 5-3 7.5-7 9-4-1.5-7-4-7-9V6l7-3z" stroke="#FA8C38" strokeWidth="1.5" strokeLinejoin="round"/></svg></div><span className="dl-tile-label">LOCAL VAULT</span></div>

          <div className="dl-hero-inner">
            <div className="dl-kicker"><span className="dl-kicker-line" /><span className="dl-kicker-text">NATIVE WINDOWS APPLICATION / RELEASE CHANNEL</span></div>
            <h1 className="dl-wordmark"><span className="dl-wordmark-top">YUNIX</span><span className="dl-wordmark-sub">DESKTOP</span></h1>
            <p className="dl-sub">Native speed. Zero browser lag.</p>
            <div className="dl-cta-row">
              <a className="dl-btn dl-btn-primary" href="/Yunix-Setup.exe" data-track-download="exe" onClick={(e) => handleDownloadClick(e, 'exe')} data-mag><span><ArrowDownToLine size={16} /> DOWNLOAD FOR WINDOWS</span></a>
              <a className="dl-btn dl-btn-outline" href="/Yunix-Portable.zip" data-track-download="zip" onClick={(e) => handleDownloadClick(e, 'zip')} data-mag><span>PORTABLE .ZIP <ArrowDownToLine size={15} /></span></a>
              <a className="dl-btn dl-btn-outline" href="#release-changelog" data-mag><span>VIEW RELEASE NOTES <ArrowRight size={15} /></span></a>
            </div>
            <div className="dl-meta-row">
              <span className="dl-meta">FOR WINDOWS 10 / 11 · 64-BIT INSTALLER (.EXE)</span>
              <span className="dl-meta-sep" aria-hidden="true">/</span>
              <a className="dl-meta-link" href="#system-requirements">SYSTEM REQUIREMENTS <ChevronRight size={13} /></a>
            </div>
            <div className="dl-spec-strip">{['LOCAL-FIRST SQLITE', 'ZERO TELEMETRY', '120FPS CHARTING', 'OFFLINE READY'].map((s, i) => (<span key={s} className="dl-spec-item">{i > 0 && <span className="dl-spec-dot" aria-hidden="true" />}{s}</span>))}</div>
          </div>
        </section>

        <section id="stats" className="ynx-stats-band" aria-label="Download statistics">
          <div className="dl-section-head" style={{ marginBottom: 24 }}>
            <div>
              <div className="dl-kicker"><span className="dl-kicker-line" /><span className="dl-kicker-text">// LIVE TELEMETRY &amp; COUNTERS</span></div>
              <h2 className="dl-h2" style={{ fontSize: 'clamp(1.8rem, 3.2vw, 2.8rem)' }}>Download &amp; click statistics.</h2>
            </div>
            <span className="dl-meta" id="statSyncStatus">{syncLabel}</span>
          </div>
          <div className="ynx-stats-grid">
            <div className="ynx-stat-cell"><span className="ynx-stat-label">TOTAL DOWNLOAD CLICKS</span><span className="ynx-stat-value" id="statTotalDownloads">{Number(stats.total || 0).toLocaleString()}</span><span className="ynx-stat-sub">All desktop package triggers</span></div>
            <div className="ynx-stat-cell"><span className="ynx-stat-label">WINDOWS .EXE CLICKS</span><span className="ynx-stat-value neutral" id="statExeDownloads">{Number(stats.exe || 0).toLocaleString()}</span><span className="ynx-stat-sub">64-bit installer requests</span></div>
            <div className="ynx-stat-cell"><span className="ynx-stat-label">PORTABLE .ZIP CLICKS</span><span className="ynx-stat-value neutral" id="statZipDownloads">{Number(stats.zip || 0).toLocaleString()}</span><span className="ynx-stat-sub">No-install archive requests</span></div>
            <div className="ynx-stat-cell"><span className="ynx-stat-label">LAST CLICK RECORDED</span><span className="ynx-stat-value neutral" id="statLastClick" style={{ fontSize: '1rem', paddingTop: 8, display: 'block' }}>{stats.lastClick || '—'}</span><span className="ynx-stat-sub">Updated live in session &amp; store</span></div>
          </div>
        </section>

        <section id="desktop-engine" className="dl-section">
          <div className="dl-wrap">
            <div className="dl-section-head">
              <div><div className="dl-kicker"><span className="dl-kicker-line" /><span className="dl-kicker-text">DESKTOP ENGINE</span></div><h2 className="dl-h2">Built for the <span style={{ color: '#FA8C38' }}>trading desk</span>.</h2></div>
              <p className="dl-lead">A focused native workspace engineered for speed, privacy, and precision. Every layer is designed to stay out of your way.</p>
            </div>
            <div className="dl-spec-grid">{specRows.map((row) => (<article key={row.index} className="dl-spec-card"><div className="dl-spec-top"><span className="dl-spec-index">{row.index}</span><span className="dl-spec-meta">{row.meta}</span></div><h3 className="dl-spec-title">{row.title}</h3><p className="dl-spec-desc">{row.desc}</p><div className="dl-spec-rule" /></article>))}</div>
          </div>
        </section>

        <section id="system-requirements" className="dl-section dl-section-border">
          <div className="dl-wrap dl-two-col">
            <div><div className="dl-kicker"><span className="dl-kicker-line" /><span className="dl-kicker-text">SYSTEM REQUIREMENTS</span></div><h2 className="dl-h2">Minimal footprint.<br />Maximum clarity.</h2><p className="dl-lead" style={{ marginTop: 18, maxWidth: 520 }}>Yunix Desktop runs lean on modern Windows machines and stays fully usable offline once installed.</p></div>
            <div className="dl-req-table">{requirements.map((r) => (<div key={r.k} className="dl-req-row"><span className="dl-req-k">{r.k}</span><span className="dl-req-v">{r.v}</span></div>))}</div>
          </div>
        </section>

        <section id="release-changelog" className="dl-section">
          <div className="dl-wrap dl-two-col">
            <div><div className="dl-kicker"><span className="dl-kicker-line" /><span className="dl-kicker-text">RELEASE CHANGELOG</span></div><h2 className="dl-h2">Versioned with <span style={{ color: '#FA8C38' }}>intent</span>.</h2><p className="dl-lead" style={{ marginTop: 18, maxWidth: 520 }}>A clear record of what ships. Built for traders who care about reliability.</p></div>
            <div className="dl-changelog">{changelog.map((c) => (<article key={c.ver} className="dl-log"><div className="dl-log-head"><div className="dl-log-ver"><span className="dl-log-version">{c.ver}</span><span className={`dl-log-tag ${c.tag === 'CURRENT' ? 'current' : ''}`}>{c.tag}</span></div><span className="dl-log-date">{c.date}</span></div><ul className="dl-log-list">{c.notes.map((n) => <li key={n}><span className="dl-log-bullet" />{n}</li>)}</ul></article>))}</div>
          </div>
        </section>

        <section id="channels" className="ynx-channels-section" aria-label="Join the channels">
          <div className="dl-section-head" style={{ marginTop: 24, marginBottom: 32 }}>
            <div><div className="dl-kicker"><span className="dl-kicker-line" /><span className="dl-kicker-text">// COMMUNITY &amp; DISPATCH</span></div><h2 className="dl-h2" style={{ fontSize: 'clamp(1.8rem, 3.2vw, 2.8rem)' }}>Join the channels before you download.</h2></div>
            <span className="dl-meta">RELEASE ALERTS · LIVE SETUPS · UPDATES</span>
          </div>
          <div className="ynx-channels-groups">
            <div className="ynx-channel-box">
              <div className="ynx-channel-box-head"><h3>Yunix Official Social</h3><span className="dl-meta" style={{ margin: 0 }}>OFFICIAL</span></div>
              <div className="ynx-channel-list">
                <a className="ynx-channel-link" href="https://www.youtube.com/@yunixgroup?sub_confirmation=1" target="_blank" rel="noopener noreferrer"><div><div className="ynx-channel-platform">YouTube</div><div className="ynx-channel-handle">@yunixgroup (Subscribe)</div></div><span className="ynx-channel-arrow">JOIN ↗</span></a>
                <a className="ynx-channel-link" href="https://t.me/OfficialYunix" target="_blank" rel="noopener noreferrer"><div><div className="ynx-channel-platform">Telegram</div><div className="ynx-channel-handle">t.me/OfficialYunix</div></div><span className="ynx-channel-arrow">JOIN ↗</span></a>
                <a className="ynx-channel-link" href="https://www.instagram.com/yunixofficial1" target="_blank" rel="noopener noreferrer"><div><div className="ynx-channel-platform">Instagram</div><div className="ynx-channel-handle">@yunixofficial1</div></div><span className="ynx-channel-arrow">JOIN ↗</span></a>
                <a className="ynx-channel-link" href="https://www.tiktok.com/@yunixofficial" target="_blank" rel="noopener noreferrer"><div><div className="ynx-channel-platform">TikTok</div><div className="ynx-channel-handle">@yunixofficial</div></div><span className="ynx-channel-arrow">JOIN ↗</span></a>
              </div>
            </div>
            <div className="ynx-channel-box">
              <div className="ynx-channel-box-head"><h3>My Account</h3><span className="dl-meta" style={{ margin: 0 }}>DIRECT</span></div>
              <div className="ynx-channel-list">
                <a className="ynx-channel-link" href="https://t.me/sonfx1" target="_blank" rel="noopener noreferrer"><div><div className="ynx-channel-platform">Telegram</div><div className="ynx-channel-handle">t.me/sonfx1</div></div><span className="ynx-channel-arrow">JOIN ↗</span></a>
                <a className="ynx-channel-link" href="https://www.tiktok.com/@sontrading_1" target="_blank" rel="noopener noreferrer"><div><div className="ynx-channel-platform">TikTok</div><div className="ynx-channel-handle">@sontrading_1</div></div><span className="ynx-channel-arrow">JOIN ↗</span></a>
              </div>
            </div>
          </div>
        </section>

        <section id="direct-installer" className="dl-section dl-installer">
          <div className="dl-wrap dl-installer-inner">
            <div><div className="dl-kicker"><span className="dl-kicker-line" /><span className="dl-kicker-text">DIRECT INSTALLER</span></div><h2 className="dl-h2">Ready when you are.</h2><p className="dl-lead" style={{ marginTop: 14 }}>Download the Windows installer and bring your trading workspace to the desktop.</p></div>
            <div className="dl-installer-cta">
              <a className="dl-btn dl-btn-primary" href="/Yunix-Setup.exe" data-track-download="exe" onClick={(e) => handleDownloadClick(e, 'exe')} data-mag><span><ArrowDownToLine size={16} /> DOWNLOAD FOR WINDOWS</span></a>
              <a className="dl-btn dl-btn-outline" href="/Yunix-Portable.zip" data-track-download="zip" onClick={(e) => handleDownloadClick(e, 'zip')} data-mag><span><ArrowDownToLine size={16} /> PORTABLE .ZIP</span></a>
              <span className="dl-meta">64-BIT · WINDOWS 10/11 · .EXE / .ZIP</span>
            </div>
          </div>
        </section>
      </main>

      <nav className="dl-index" aria-label="Page sections">
        {[['ORBITAL OVERVIEW', '#orbital-overview'], ['DOWNLOAD STATS', '#stats'], ['DESKTOP ENGINE', '#desktop-engine'], ['SYSTEM REQUIREMENTS', '#system-requirements'], ['RELEASE CHANGELOG', '#release-changelog'], ['CHANNELS', '#channels'], ['DIRECT INSTALLER', '#direct-installer']].map(([label, href], i) => (<a key={href} href={href} className="dl-index-item"><span className="dl-index-num">0{i + 1}</span><span className="dl-index-label">{label}</span></a>))}
      </nav>

      {/* 6-Channel Join & Proof Verification Modal */}
      <div id="ynxDownloadGate" className={`ynx-gate-backdrop ${gateOpen ? 'is-open' : ''}`} role="dialog" aria-modal="true" aria-labelledby="ynxGateTitle">
        <div className="ynx-gate-modal">
          <div className="ynx-gate-top">
            <div>
              <span className="ynx-arch-code">// CHANNEL VERIFICATION REQUIRED</span>
              <h3 id="ynxGateTitle">Join all 6 channels &amp; submit proof</h3>
              <p id="ynxGateTargetLabel">{pendingKind === 'zip' ? 'Selected build: Portable Archive (.ZIP · No Install)' : 'Selected build: Windows 64-bit Installer (.EXE)'}</p>
            </div>
            <button type="button" id="ynxGateClose" className="ynx-gate-close" aria-label="Close modal" onClick={closeGate}>✕</button>
          </div>

          {!countdownActive && (
            <div id="ynxGateFormBody">
              <div className="ynx-gate-group-label">Yunix Official Social (4 Channels)</div>
              {official.map((c) => (
                <div key={c.id} className={`ynx-gate-item ${visited[c.id] ? 'is-visited' : ''}`} data-channel-id={c.id}>
                  <div>
                    <div className="ynx-gate-item-title">{c.title}</div>
                    <div className="ynx-gate-item-sub" style={{ color: visited[c.id] ? '#FA8C38' : undefined }}>{visited[c.id] ? 'Link opened · Proof ready' : 'Pending visit'}</div>
                  </div>
                  <a className="ynx-gate-join-btn" href={c.href} target="_blank" rel="noopener noreferrer" onClick={() => markVisited(c.id)}>JOIN ↗</a>
                </div>
              ))}

              <div className="ynx-gate-group-label">My Account (2 Channels)</div>
              {personal.map((c) => (
                <div key={c.id} className={`ynx-gate-item ${visited[c.id] ? 'is-visited' : ''}`} data-channel-id={c.id}>
                  <div>
                    <div className="ynx-gate-item-title">{c.title}</div>
                    <div className="ynx-gate-item-sub" style={{ color: visited[c.id] ? '#FA8C38' : undefined }}>{visited[c.id] ? 'Link opened · Proof ready' : 'Pending visit'}</div>
                  </div>
                  <a className="ynx-gate-join-btn" href={c.href} target="_blank" rel="noopener noreferrer" onClick={() => markVisited(c.id)}>JOIN ↗</a>
                </div>
              ))}

              <div className="ynx-gate-proof-grid">
                <div className="ynx-gate-field">
                  <label htmlFor="ynxProofHandle">Your Handle / Username Proof</label>
                  <input id="ynxProofHandle" type="text" placeholder="@yourusername or Telegram handle" value={proofHandle} onChange={(e) => setProofHandle(e.target.value)} />
                </div>
                <div className="ynx-gate-field">
                  <label htmlFor="ynxProofFile">Proof Screenshot / Reference</label>
                  <input id="ynxProofFile" type="file" accept="image/*" onChange={(e) => { const f = e.target.files?.[0]; setHasProofFile(!!f); setProofFileName(f?.name || ''); }} />
                  {proofFileName && <div style={{ marginTop: 6, fontSize: 11, color: '#9095A2', fontFamily: "'JetBrains Mono', monospace" }}>{proofFileName}</div>}
                </div>
              </div>

              <div id="ynxGateError" className="ynx-gate-error">{gateError}</div>

              <div style={{ marginTop: 16, display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
                <button type="button" id="ynxSubmitProofBtn" className="ynx-tech-btn primary" onClick={startCountdown}>SUBMIT PROOF &amp; UNLOCK</button>
              </div>
            </div>
          )}

          {countdownActive && (
            <div id="ynxGateCountdownBox" className="ynx-gate-countdown is-active">
              <div className="ynx-arch-code">// PROOF VERIFIED — QUEUING PACKAGE</div>
              <p id="ynxCountdownMessage" style={{ fontSize: 15, fontWeight: 600, color: '#F4F4F5', marginTop: 8 }}>
                {downloadStarted ? 'Download started. If it did not begin automatically, use the manual link below.' : `Proof received. Your download starts in ${countdown} seconds...`}
              </p>
              <div id="ynxCountdownSeconds" className="ynx-gate-timer-num">{countdown}s</div>
              <p id="ynxManualFallbackWrap" style={{ fontSize: 12.5, color: '#9095A2', display: downloadStarted ? 'block' : 'none', marginTop: 10 }}>
                If your browser did not start automatically, <a id="ynxManualDownloadLink" href={pendingHref} download style={{ color: '#FA8C38' }} onClick={() => { /* manual click still counts? no, already counted */ }}>click here to download manually</a>.
              </p>
              <div className="ynx-gate-progress-track">
                <div id="ynxCountdownBar" className="ynx-gate-progress-bar" style={{ width: `${(countdown / 10) * 100}%`, transition: 'width 1s linear' }} />
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Footer (untouched global pattern) */}
      <footer id="contact" className="ynx-footer">
        <img src="/yunix%20logo.svg" alt="" aria-hidden="true" className="ynx-footer-wm" onError={(e) => { const img = e.currentTarget as HTMLImageElement; if (!img.dataset.fallback) { img.dataset.fallback = '1'; img.src = '/yunix logo.png'; } }} />
        <div className="ynx-footer-inner">
          <p className="ynx-footer-lead">The AI-powered trading journal built for disciplined, funded traders.</p>
          <div className="ynx-footer-cols">
            <div className="ynx-footer-col"><h4>Products</h4><ul><li><a href="/#courses">Education</a></li><li><Link to="/download">Windows App</Link></li></ul></div>
            <div className="ynx-footer-col"><h4>Company</h4><ul><li><Link to="/about">About</Link></li><li><Link to="/blog">Blog</Link></li><li><Link to="/careers">Career</Link></li><li><Link to="/contact">Contact</Link></li><li><Link to="/privacy">Privacy Policy</Link></li></ul></div>
          </div>
          <div className="ynx-footer-bottom">
            <span>© 2025 YUNIX. All rights reserved. | Developed by <a href="https://official.cloverdigital.com" target="_blank" rel="noopener noreferrer">Clover Digital</a></span>
            <span>v3.0 · Built for traders, by traders</span>
          </div>
        </div>
      </footer>
    </div>
  );
}

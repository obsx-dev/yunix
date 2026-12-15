import React from "react";
import {
  LayoutDashboard,
  BookOpen,
  BarChart3,
  Settings,
  Import,
  CandlestickChart,
  Wallet,
  Award,
  GraduationCap,
  Trophy,
} from "lucide-react";

export type NavPage = "dashboard" | "backtest" | "trade-journal" | "analytics" | "accounts" | "leaderboard" | "certificates" | "courses" | "settings" | "import-export";

interface NavItem {
  id: NavPage;
  label: string;
  icon: React.ElementType;
}

const NAV_ITEMS: NavItem[] = [
  { id: "dashboard", label: "Dashboard", icon: LayoutDashboard },
  { id: "backtest", label: "Backtest", icon: CandlestickChart },
  { id: "trade-journal", label: "Trade journal", icon: BookOpen },
  { id: "analytics", label: "Analytics", icon: BarChart3 },
  { id: "accounts", label: "Accounts", icon: Wallet },
  { id: "leaderboard", label: "Leaderboard", icon: Trophy },
  { id: "certificates", label: "Certificates", icon: Award },
  { id: "courses", label: "Courses", icon: GraduationCap },
  { id: "settings", label: "Settings", icon: Settings },
  { id: "import-export", label: "Import / Export", icon: Import },
];

interface SidebarNavProps {
  currentPage: NavPage;
  onNavigate: (page: NavPage) => void;
  isLocal: boolean;
}

export default function SidebarNav({ currentPage, onNavigate, isLocal }: SidebarNavProps) {
  return (
    <aside className="sidebar">
      <div className="brand">
        <span className="brand-mark" aria-hidden="true">y</span>
        <span>
          <div className="brand-name">Yunix</div>
          <div className="brand-sub">Trading journal</div>
        </span>
      </div>

      <nav className="nav" aria-label="Main">
        <div className="nav-label">Workspace</div>
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const isActive = currentPage === item.id;
          return (
            <button
              key={item.id}
              type="button"
              className={`nav-item${isActive ? " active" : ""}`}
              aria-current={isActive ? "page" : undefined}
              onClick={() => onNavigate(item.id)}
            >
              <Icon size={16} strokeWidth={1.5} aria-hidden="true" />
              {item.label}
            </button>
          );
        })}
      </nav>

      <div className="sidebar-footer">
        <span
          className="status"
          data-mode={isLocal ? "local" : "preview"}
          title={isLocal ? "Writes to the local AppData store" : "Browser preview, not written to disk"}
        >
          <span className="status-dot" aria-hidden="true" />
          {isLocal ? "Local store" : "Preview"}
        </span>
        <div className="sidebar-footer-note">v0.1.0 · Data stays on this PC.</div>
      </div>
    </aside>
  );
}

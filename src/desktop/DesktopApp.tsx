// Stage A architectural proof only: a minimal, independent desktop entry.
// Intentionally does NOT import the web App.tsx, AuthProvider, web layouts,
// landing pages, or ProtectedRoute.
import DesktopShell from "./components/DesktopShell";

export default function DesktopApp() {
  return <DesktopShell />;
}

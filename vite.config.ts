import { defineConfig } from "vite";
import react from "@vitejs/plugin-react-swc";
import path from "path";
import { componentTagger } from "lovable-tagger";

// https://vitejs.dev/config/
export default defineConfig(({ mode }) => ({
  server: {
    host: "localhost",
    port: 8080,
  },
  plugins: [
    react(),
    // Include componentTagger only in development mode if it's a Vite plugin.
    mode === 'development' && componentTagger(),
  ].filter(Boolean),
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
  // Desktop entry: build desktop.html into its own output directory so the
  // desktop bundle cannot contain web app modules. Web builds are unchanged.
  // Vite emits the HTML under its source basename (desktop.html); the
  // build:desktop script renames it to index.html for Tauri's frontendDist.
  ...(mode === "desktop" && {
    build: {
      outDir: "dist-desktop",
      rollupOptions: {
        input: [path.resolve(__dirname, "desktop.html")],
      },
    },
  }),
}));

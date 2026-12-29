import { createHash } from "node:crypto";
import { defineConfig } from "vitest/config";
import { loadEnv } from "vite";
import type { Plugin } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

/* Zasady bezpieczeństwa treści (CSP) w zbudowanej stronie. GitHub Pages nie
   pozwala ustawić nagłówków, więc zasady idą w znaczniku <meta>. Skrypty
   tylko z tej strony, połączenia tylko do własnego projektu Supabase:
   wstrzyknięty obcy skrypt nie wyśle danych nigdzie indziej. */
function contentSecurityPolicy(supabaseUrl: string | undefined): Plugin {
  let api = "";
  let files = "";
  try {
    if (supabaseUrl) {
      const u = new URL(supabaseUrl);
      api = ` ${u.origin} wss://${u.host}`;
      files = ` ${u.origin}`;
    }
  } catch {
    api = "";
    files = "";
  }
  const policy = [
    "default-src 'self'",
    "script-src 'self'",
    /* Style w atrybutach (paski, animacje) i reguły podświetlenia grafiku. */
    "style-src 'self' 'unsafe-inline'",
    /* Zdjęcia usterek z magazynu tego samego projektu Supabase. */
    `img-src 'self' data: blob:${files}`,
    "font-src 'self' data:",
    `connect-src 'self'${api}`,
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-src 'none'",
    "worker-src 'self' blob:",
    "manifest-src 'self'",
    "upgrade-insecure-requests",
  ].join("; ");
  return {
    name: "postoj-csp",
    apply: "build",
    transformIndexHtml: () => [
      { tag: "meta", attrs: { "http-equiv": "Content-Security-Policy", content: policy }, injectTo: "head" },
    ],
  };
}

/* Numer wersji w adresach plików (index.js?v=…), także w importach między nimi.
   Bez niego przeglądarka przez 10 minut po wdrożeniu bierze stary plik z pamięci,
   nawet po odświeżeniu strony. Jeden numer dla wszystkich plików: nowy index.js
   nigdy nie trafi na stary react.js. Serwer pomija ten dopisek, więc stary
   index.html dalej działa. */
function versionedAssets(): Plugin {
  return {
    name: "postoj-versions",
    apply: "build",
    enforce: "post",
    generateBundle: {
      order: "post",
      handler(_options, bundle) {
        const files = Object.values(bundle).sort((a, b) => a.fileName.localeCompare(b.fileName));
        const hash = createHash("sha256");
        for (const f of files) hash.update(f.fileName).update(f.type === "chunk" ? f.code : f.source);
        const v = hash.digest("hex").slice(0, 10);
        const names = files.filter((f) => /^assets\/.+\.(js|css)$/.test(f.fileName)).map((f) => f.fileName.slice("assets/".length));
        const stamp = (text: string, dir: string) =>
          names.reduce((t, n) => t.replaceAll(`"${dir}${n}"`, `"${dir}${n}?v=${v}"`), text);
        for (const f of files) {
          if (f.type === "chunk") f.code = stamp(f.code, "./");
          else if (f.fileName === "index.html") f.source = stamp(String(f.source), "./assets/");
        }
      },
    },
  };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "VITE_");
  return {
    /* Ścieżki względne i adresy z krzyżykiem: ten sam build działa lokalnie
       i w podkatalogu GitHub Pages, bez konfiguracji i bez 404.html. */
    base: "./",
    plugins: [react(), tailwindcss(), contentSecurityPolicy(env.VITE_SUPABASE_URL), versionedAssets()],
    build: {
      rollupOptions: {
        output: {
          /* Stałe nazwy plików. GitHub Pages trzyma index.html w pamięci
             podręcznej przez 10 minut; przy nazwach z hashem stary index
             wskazywałby po wdrożeniu na pliki, których już nie ma. */
          entryFileNames: "assets/[name].js",
          chunkFileNames: "assets/[name].js",
          assetFileNames: "assets/[name][extname]",
          /* Biblioteki osobno: zmiana w aplikacji nie unieważnia ich w pamięci podręcznej. */
          manualChunks: {
            react: ["react", "react-dom", "react-router-dom"],
            supabase: ["@supabase/supabase-js"],
          },
        },
      },
    },
    test: { environment: "node", include: ["src/**/*.test.ts"] },
  };
});

# `02-ARCHITECTURE.md` — System Architecture: UTest

## 1. Ringkasan Arsitektur

**UTest** dibangun sebagai **Full TypeScript Monorepo** (`pnpm workspaces`) yang terdiri dari empat paket produksi dan satu aplikasi target dummy untuk pengujian E2E:

1. **`apps/api` (Backend & Static Host):** Server HTTP berbasis **Hono (Node.js)** yang menangani autentikasi, REST API dashboard, Visual Picker token store (*in-memory TTL*), endpoint *ingestion* publik (klik, wrong/rage/dead click, *hint usage* + sumbernya, & *chunk* `rrweb`), verifikasi snippet, agregasi tabel laporan + narasi otomatis, generator ekspor CSV & Excel (`.xlsx`), sekaligus menyajikan file statis `/sdk/*` dan build produksi React SPA.
2. **`apps/web` (Dashboard, Print Report, & Participant Entry):** Aplikasi SPA berbasis **React + Vite + Tailwind CSS** bergaya **Monokrom Tajam + Warna Semantik** dengan *progressive disclosure*, Stepper 4 langkah + **Live Preview Mission Bar**, halaman responden (`/t/:shortCode`), kuesioner **SUS 10 butir**, tampilan tabel laporan scannable, halaman **Print / Save as PDF (`/studies/:id/report-print`)**, heatmap, dan pemutar *session replay*.
3. **`packages/tracker` (Client SDK — Tri-Bundle Architecture):** Skrip Vanilla TypeScript yang dikompilasi dengan **esbuild** menjadi tiga file mandiri:
   * `tracker.js` (**Loader**, < 5 KB gzip)
   * `runner.js` (**Test Runtime**, *lazy-loaded*): Shadow DOM Mission Bar (monokrom tajam dengan blok **Konteks Awal** persisten default terbuka, tombol pindah sudut `↙/↘`, adaptif mobile bottom sheet, micro-feedback sukses ~500 ms, Hint, Akun Demo, Preview Banner, Toast Guardrail, Banner Off-Path), `RouteWatcher`, `ElementVisibilityWatcher` (`MutationObserver`), **`GuardrailEngine` (3 Mode)**, `ClickTracker` (Wrong/Rage/Dead Click), dan `rrweb`.
   * `picker.js` (**Visual Element Picker**, *lazy-loaded* saat `?utest_picker=1`): Overlay highlight elemen (Shadow DOM `#utest-picker-root`) untuk memilih target sukses maupun selector *Strict Guard*.
4. **`packages/shared` (Shared Contracts):** Skema **Zod**, tipe TypeScript (`MissionGuardrailConfig`, `HintSource`, dll.), 10 pernyataan baku SUS, kalkulator SUS (`calculateSusBreakdown`), generator `buildAutoIssueFlags`, generator `generateNarrativeSummary`, normalisasi URL, dan klasifikasi viewport.
5. **`examples/demo-target` (Mini Web Dummy Pengujian):** Aplikasi mini HTML+JS statis (port `5500`) untuk verifikasi E2E mandiri terhadap seluruh fitur UTest.

---

## 2. Tech Stack & Alasan Pemilihan

| Layer | Teknologi | Alasan Pemilihan |
| :--- | :--- | :--- |
| **Package Manager** | `pnpm` (Workspaces) | Hemat disk, instalasi cepat, dukungan monorepo bawaan. |
| **Backend API** | **Hono** (`@hono/node-server`) | Sangat ringan, standar Web Fetch API, middleware bersih. |
| **Database** | **PostgreSQL** (Neon / Supabase / Docker) | Relasional kuat, `JSONB` untuk guardrail/profil/SUS, `BYTEA` untuk chunk terkompresi. |
| **ORM & Migrasi** | **Drizzle ORM** + `drizzle-kit` | Tanpa binary engine berat, *type-safe* penuh, migrasi transparan. |
| **Autentikasi** | **JWT (`jose`)** di `HttpOnly Cookie` + `bcryptjs` | *Stateless*, aman terhadap XSS, pure JS tanpa kompilasi native. |
| **Export Excel** | **ExcelJS** (`exceljs`) | Pure JS, mendukung multi-sheet, styling header, lebar kolom, dan rumus Excel asli (`SUM`, `AVERAGE`). |
| **QR Code** | **`qrcode`** (client-side di `apps/web`) | Ringan, menghasilkan SVG/DataURL PNG langsung di browser. |
| **Frontend UI** | **React 19 + Vite + Tailwind CSS + Lucide Icons** | Cepat di-build, clean flat-vector monokrom, dukungan `@media print` rapi. |
| **State & Fetching** | **TanStack Query (React Query)** + React Router | Caching otomatis dan sinkronisasi state dashboard. |
| **Validasi Data** | **Zod** | *Single source of truth* antara payload API dan form frontend. |
| **SDK Bundler** | **esbuild** | Kompilasi IIFE super cepat ke 3 bundle terpisah tanpa dependensi eksternal. |
| **Replay & Heatmap** | `rrweb`, `rrweb-player`, & HTML5 Canvas | Perekaman DOM ringan; heatmap dirender langsung via Canvas. |

---

## 3. Struktur Folder Monorepo

```text
utest/
├── AGENTS.md                     # Panduan kerja wajib untuk AI coding agent
├── package.json                  # Workspace scripts (dev, build, typecheck, seed:demo, demo:target)
├── pnpm-workspace.yaml
├── tsconfig.base.json
├── Dockerfile                    # Multi-stage build untuk single-container deployment
├── docker-compose.yml            # PostgreSQL lokal untuk development
├── docs/                         # Dokumen perancangan (01 sampai 07)
├── examples/
│   └── demo-target/              # Mini web target lokal (port 5500) untuk tes E2E
│       ├── index.html
│       ├── app.js
│       └── server.mjs            # Zero-dependency static HTTP server (SPA fallback)
├── packages/
│   ├── shared/
│   │   ├── src/
│   │   │   ├── constants/        # SUS_QUESTIONS_ID, STUDY_TEMPLATES, DEFAULT_GUARDRAIL_CONFIG
│   │   │   ├── schemas/          # Zod schemas (auth, study, mission, guardrail, ingest, picker, survey, qualitative)
│   │   │   ├── types/            # Shared TypeScript interfaces
│   │   │   └── utils/            # calculateSusBreakdown, getSusInterpretation, buildAutoIssueFlags, generateNarrativeSummary, normalizeUrl, getViewportBucket
│   │   └── package.json
│   └── tracker/
│       ├── src/
│       │   ├── loader.ts         # Entry -> apps/api/public/sdk/tracker.js (< 5 KB gzip)
│       │   ├── runner.ts         # Entry -> apps/api/public/sdk/runner.js (lazy-loaded)
│       │   ├── picker.ts         # Entry -> apps/api/public/sdk/picker.js (Visual Element Picker)
│       │   ├── ui/               # Shadow DOM Mission Bar (Konteks Awal + Dock Toggle + Mobile Sheet + Success Micro-Feedback + Hint + Toast + Off-Path + Akun Demo), Post-Mission Modal, Picker Overlay
│       │   ├── modules/          # guardrail, route-watcher, element-watcher, click-tracker, selector-gen, rrweb-recorder, beacon-queue
│       │   └── styles/           # CSS terisolasi untuk ShadowRoot
│       ├── build.mjs
│       └── package.json
├── apps/
│   ├── api/
│   │   ├── src/
│   │   │   ├── index.ts          # Entry server Hono
│   │   │   ├── config/           # Env parser (Zod) & konstanta
│   │   │   ├── db/               # Drizzle client, schema.ts, migrate.ts, seed.ts, migrations/
│   │   │   ├── middleware/       # auth.ts, dynamic-cors.ts, rate-limit.ts
│   │   │   ├── routes/           # auth, studies, missions, picker, public-runner, ingest, analytics, export
│   │   │   └── services/         # analytics-engine, report-tables, dropoff-resolver, picker-store, replay-storage, csv-exporter, xlsx-exporter
│   │   ├── public/sdk/           # Hasil build tracker.js, runner.js, & picker.js
│   │   ├── public/web/           # Hasil build produksi React SPA (Vite)
│   │   └── package.json
│   └── web/
│       ├── src/
│       │   ├── main.tsx
│       │   ├── api/              # Fetch wrapper & React Query hooks
│       │   ├── utils/            # copyTableToClipboard, inviteMessageBuilder
│       │   ├── pages/
│       │   │   ├── auth/         # Login, Register
│       │   │   ├── dashboard/    # StudyList, StudyBuilder, StudyAnalytics, ReportPrintPage, SessionReplayPage
│       │   │   └── participant/  # WelcomePage (/t/:code), PostSurveyPage, ThankYouPage
│       │   └── components/       # UTestLogo, Skeletons, EmptyState, ToastProvider, CollapsibleSection, TooltipIcon, MissionBarPreview, GuardrailEditor, PreFlightModal, ShareKitModal, SnippetTabs, NarrativeCard, TaskReportTables, SusReportTables, ProfileTable, HeatmapCanvas, ReplayViewer
│       └── package.json
```

---

## 4. Keputusan Arsitektur Kunci

### A. Tri-Bundle Loading (`tracker.js` -> `runner.js` / `picker.js`)
1. Web target memuat `<script src="https://HOST_UTEST/sdk/tracker.js" data-study-id="STUDY_ID" defer></script>`.
2. `tracker.js` mengecek prioritas: `?utest_verify=1` -> `?utest_picker=1` (muat `picker.js`) -> `?utest_session=...` / `sessionStorage.__utest_session` (muat `runner.js`) -> *early exit* (< 2 ms).

### B. Panel Konteks Awal Task Persisten & Dock Position (`runner.js`)
* State buka/tutup **Konteks Awal** disimpan per task di `sessionStorage.__utest_ctx_open_${missionId}` dengan default **`true` (terbuka)** untuk setiap task baru.
* Posisi sudut default (`bottom-right` atau `bottom-left` dari tombol pindah sudut `↙/↘`) disimpan di `sessionStorage.__utest_dock_corner` agar konsisten lintas halaman MPA.
* Di Study Builder (`apps/web`), komponen `MissionBarPreview.tsx` mereplikasi tata letak visual yang sama secara interaktif agar peneliti melihat representasi *1:1* dari tampilan responden.

### C. Arsitektur Smart Guardrail & Auto-Hint (`modules/guardrail.ts`)
1. **Mode A — Strict Guard (`strictGuardEnabled`):** Mencegat klik pada `blockedSelectors` atau di luar `allowedSelectors` (otomatis mengizinkan `successValue` jika `element_click`), menjalankan `preventDefault` + `stopPropagation`, mencatat `isWrongClick = true` & `wrongClickCount`, menampilkan toast + membuka kotak petunjuk, lalu mengirim `mission-hint` (`source: 'auto_strict_guard'`).
2. **Mode B — Smart Friction Auto-Hint (`smartFrictionEnabled`):** Membuka kotak petunjuk otomatis (`source: 'auto_friction'`) saat *Rage Click*, *Dead Click ≥ ambang batas*, atau klik melebihi batas.
3. **Mode C — Off-Path URL Guard (`offPathGuardEnabled`):** Saat responden nyasar ke URL di luar `allowedUrlPatterns`, menaikkan `offPathCount`, menampilkan banner + kotak petunjuk + tombol **"↩ Kembali"**, dan mengirim `mission-hint` (`source: 'auto_off_path'`).

### D. Visual Element Picker, Preview Isolation, Auto-Close Kuota, & Export
* **Visual Element Picker:** Token TTL 10 menit di `picker-store.ts` (lintas-origin anti-COOP), mendukung target sukses maupun selector *Strict Guard*.
* **Preview Isolation:** Sesi preview (`isPreview = true`, `participantSeq = null`) dikecualikan dari seluruh laporan, metrik, kuota `maxRespondents`, heatmap, CSV, dan Excel.
* **Auto-Close Kuota:** Saat sesi `completed` non-preview mencapai `maxRespondents`, status studi otomatis berubah ke `closed`.
* **Export Excel Multi-Sheet (`exceljs`) & Print PDF (`/report-print`):** Laporan formal bebas dependensi Puppeteer/headless browser.

---

## 5. Keamanan, CORS, & Isolasi

* **Dashboard API (`/api/auth/*`, `/api/studies/*`):** *Same-origin* dengan React SPA di `APP_URL`; cookie `HttpOnly` (`SameSite=Lax`, `Secure` otomatis jika `APP_URL` `https://`).
* **Public SDK Static (`/sdk/*`):** `Access-Control-Allow-Origin: *`, `Cache-Control: public, max-age=300`.
* **Public Runner, Picker, & Ingestion (`/api/public/*`):** Middleware `dynamic-cors.ts` memvalidasi `Origin` terhadap `studies.targetOrigin` (plus `http://localhost:*` dan `http://127.0.0.1:*`).
* **Shadow DOM & Privasi:** UI `runner.js` di `#utest-root` (`blockSelector: '#utest-root'`), UI `picker.js` di `#utest-picker-root`, klik di dalam `#utest-root` (termasuk toggle Konteks Awal, tombol pindah sudut, Hint, & Akun Demo) dikecualikan dari metrik klik web target, dan input `type="password"` / `[data-utest-mask]` disamarkan sebelum dikirim.

---

## 6. Topologi Deployment & Environment Variables (Single-Container)

Seluruh layanan dikemas dalam **1 Docker container** multi-stage:
* `/api/*` — REST API Dashboard, Export, & Public Ingestion
* `/sdk/*` — Static file `tracker.js`, `runner.js`, & `picker.js`
* `/*` — Static asset React SPA (`public/web/`) dengan fallback ke `index.html`

```env
PORT=4000
NODE_ENV=production
APP_URL=https://utest.domain-kamu.com
DATABASE_URL=postgresql://user:password@host:5432/utest
JWT_SECRET=ganti-dengan-minimal-32-karakter-acak-yang-aman
MAX_REPLAY_BYTES_PER_SESSION=5242880
```

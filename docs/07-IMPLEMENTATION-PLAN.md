# `07-IMPLEMENTATION-PLAN.md` — Phased Build Plan & AI Agent Guide: UTest

## 1. Spesifikasi Mini Web Dummy (`examples/demo-target/`) & Seed Data (`pnpm seed:demo`)

### A. Mini Web Dummy (`examples/demo-target/`)
Aplikasi statis lokal di `http://localhost:5500` (`pnpm demo:target`, zero-dependency `server.mjs` dengan SPA fallback) untuk pengujian E2E mandiri:
1. Memuat `<script src="http://localhost:4000/sdk/tracker.js" data-study-id="REPLACE_WITH_STUDY_ID" defer></script>` (mendukung override `?demo_study_id=...`).
2. **Halaman Login (`/login`):** Form email & password (masking `type="password"` & kartu **Akun Demo**).
3. **Halaman Produk (`/products`):**
   * Navigasi SPA via `history.pushState`.
   * **Tombol Jebakan (`#btn-logout-trap`):** Menguji **Mode A (*Strict Guard — Block & Hint*)**.
   * **Banner Non-Interaktif (`.promo-banner-static`):** Menguji **Dead Click**, **Rage Click**, & **Mode B (*Smart Friction Auto-Hint*)**.
   * **Link Keluar Jalur (`/about-offpath`):** Menguji **Mode C (*Off-Path URL Guard*)** + tombol **"↩ Kembali"**.
   * **Tombol "Tambah ke Keranjang"** memunculkan `.toast-cart-success`: Menguji **`element_visible`** & **Visual Element Picker**.
4. **Halaman Checkout (`/checkout` -> `/order-confirmed`):** Menguji `url_contains`.

### B. Script Seed Data Demo (`apps/api/src/db/seed.ts` -> `pnpm seed:demo`)
Script idempoten mengisi database lokal:
* Akun peneliti demo: `demo@utest.local` / `Password123!`
* 1 Studi aktif (`Uji Usability Toko Online Demo`, `maxRespondents: 10`, 2 field profil `Peran` & `Usia`, Akun Demo aktif, 3 Task lengkap dengan `contextText`, `instruction`, `hintText`, dan variasi Guardrail Mode A/B/C)
* 5 Sesi responden asli (`R1` s.d. `R5`) dengan variasi realistis: *Unassisted Success*, *Assisted Success* (`hintSource: 'manual'`, `'auto_strict_guard'`, `'auto_friction'`, `'auto_off_path'`), `wrongClickCount`, `offPathCount`, *Give Up*, *Rage/Dead Click*, feedback teks kualitatif, catatan observasi peneliti, dan 10 skor SUS lengkap.

---

## 2. Urutan Pengerjaan Bertahap (6 Milestones)

AI agent wajib mengerjakan proyek **berurutan dari Milestone 1 hingga Milestone 6**. Jangan melompat ke milestone berikutnya sebelum seluruh kriteria verifikasi lulus.

### Milestone 1: Monorepo Setup, Shared Package, & Database Foundation
* **Target:** Struktur workspace `pnpm`, `packages/shared` (SUS 10 butir, `STUDY_TEMPLATES` termasuk contoh `contextText` tiap task, `DEFAULT_GUARDRAIL_CONFIG`, `calculateSusBreakdown`, `getSusInterpretation`, `buildAutoIssueFlags`, `generateNarrativeSummary`, `normalizeUrl`, Zod schemas), PostgreSQL + Drizzle schema (10 tabel lengkap termasuk `contextText`, `hintSourceEnum`, `guardrailConfig`, `wrongClickCount`, `offPathCount`, `isWrongClick`), `seed.ts`, dan server Hono dengan `/api/health`.
* **Kriteria Verifikasi:**
  * `docker compose up -d` menjalankan PostgreSQL lokal.
  * `pnpm --filter @utest/api db:generate && pnpm --filter @utest/api db:migrate` membuat 10 tabel tanpa error.
  * `pnpm seed:demo` berjalan sukses dan idempoten.
  * `GET http://localhost:4000/api/health` mengembalikan `{ "ok": true, "db": "connected" }`.
  * Unit test lulus untuk `calculateSusBreakdown`, `buildAutoIssueFlags`, dan `generateNarrativeSummary`.

### Milestone 2: Auth, Design System Monokrom, Study Builder (Stepper + Live Preview), & Share Kit
* **Target:** Auth JWT cookie + CRUD Studi (preset `web_sus_3tasks`, `maxRespondents`, Duplicate, Pre-Test Profile Fields, Demo Account), Task (`contextText`, `hintText`, `guardrailConfig`, 6 mode `successType`, reorder), endpoint `picker-session`, dan Web UI bergaya **Monokrom Tajam (`zinc-50`/`zinc-900`) + Warna Semantik Murni** lengkap dengan:
  * Komponen dasar polish: `UTestLogo`, `Skeletons`, `EmptyState`, `ToastProvider`, `CollapsibleSection` (terlipat default), `TooltipIcon`.
  * Study Builder ber-**Stepper 4 Langkah** (`1. Setup & Pasang ✓` -> `2. Task` -> `3. SUS` -> `4. Sebar`), **Split-Screen `MissionBarPreview` (60:40)** pada Step 2, indikator simpan/unsaved bar, **GuardrailEditor**, **SnippetTabs (HTML/Vite & Next.js)**, **Pre-Flight Check Modal**, dan **Share Kit (QR + PNG + Undangan WA)**.
* **Kriteria Verifikasi:**
  * Isolasi tenant terverifikasi (User A tidak bisa akses/ubah studi User B).
  * Preset `web_sus_3tasks` langsung membuat 3 task lengkap dengan `contextText`, 2 field profil, dan SUS aktif.
  * `MissionBarPreview` di Step 2 memperbarui tampilan Konteks Awal, Instruksi, Petunjuk, dan Akun Demo secara *real-time* saat form diketik.
  * Seluruh halaman mematuhi tema monokrom tajam + aturan low-text + *skeleton loader* (tanpa teks `"Loading..."`).
  * `pnpm -r typecheck` lulus tanpa error.

### Milestone 3: Client Tracker SDK (`tracker.js`, `runner.js`, `picker.js`) & `examples/demo-target`
* **Target:** Membangun 3 bundle SDK (`tracker.js` < 5 KB gzip, `runner.js` bergaya monokrom dengan **panel Konteks Awal default terbuka**, tombol **pindah sudut 1-klik `↙/↘`**, adaptif **mobile bottom sheet `< 640px`**, **micro-feedback centang hijau ~500 ms**, **`GuardrailEngine` Mode A/B/C**, Toast Guardrail, Banner Off-Path, Hint, Akun Demo, Preview Banner, `RouteWatcher`, `ElementVisibilityWatcher`, `ClickTracker` Wrong/Rage/Dead Click, `rrweb`, `BeaconQueue`; dan `picker.js`), plus `examples/demo-target/`.
* **Kriteria Verifikasi:**
  * `pnpm --filter @utest/tracker build` menghasilkan `tracker.js` (**< 5 KB gzip**), `runner.js`, dan `picker.js`.
  * Buka `examples/demo-target` (`:5500`) tanpa parameter -> nol request jaringan ke `runner.js`, `picker.js`, atau API.
  * **Panel Konteks Awal & UX Sopan:** `Konteks Awal` tampil **terbuka default**, dapat ditutup/dibuka ulang, tombol `↙/↘` memindahkan sudut bar, layar `< 640px` berubah jadi *bottom sheet*, micro-feedback centang hijau muncul ~500 ms saat sukses, dan seluruh klik di `#utest-root` tidak menambah `missionClickCount`.
  * **Guardrail 3 Mode & Picker:** Mode A mencegat `#btn-logout-trap` (`isWrongClick: true`), Mode B memicu auto-hint saat Rage/Dead click, Mode C menampilkan banner + `↩ Kembali` di `/about-offpath`, dan `picker.js` bekerja untuk target sukses & Strict Guard.

### Milestone 4: Public Participant Flow (SUS Anti-Capek), Visual Picker Sync, Mode Preview, Quota Auto-Close, & Ingestion
* **Target:** Halaman responden (`/t/:shortCode`, `/survey` dengan progress bar `x/10` + sorot aktif + tombol 1–5 besar ramah HP, `/thanks`), `POST /api/studies/:id/preview`, `POST /api/public/picker/select` + polling Task Builder, auto-close `maxRespondents`, `dynamicCors`, `POST /api/public/sessions/mission-hint` (dengan `source`), dan ingestion klik + replay chunk.
* **Kriteria Verifikasi:**
  * Visual Picker di Task Builder mengisi `#btn-logout-trap` ke *Blocked Selectors* dan `.toast-cart-success` ke `successValue` secara otomatis.
  * Mode **Preview** berjalan mulus tanpa mencatat data ke `R1` atau laporan.
  * Publish studi dengan `maxRespondents = 1` -> selesaikan 1 sesi nyata di `demo-target` (termasuk mengisi SUS 10 butir) -> seluruh metrik tersimpan akurat lalu studi otomatis berubah ke `closed`.

### Milestone 5: Scannable Report Tables, Narasi Otomatis, Print PDF, Excel (`.xlsx`), Heatmap, Replay, & Delete Session
* **Target:**
  * Endpoint `GET /reports/tables`, `PATCH /qualitative`, `DELETE /sessions/:sessionId`, `GET /export.csv`, dan `GET /export.xlsx` (`exceljs`).
  * UI Tab Overview (**Kartu Ringkasan Narasi Otomatis**), Tab **Tabel Task** (pemilih task ber-badge isu `Task 2 · 3 isu`, kolom `Responden` sticky, micro-bar waktu, auto-grow catatan peneliti), Tab **SUS & Profil** (tint warna skor SUS), Tab **Heatmap**, dan Tab **Session Replay** (shortcut `Space` Play/Pause + timeline marker lengkap + tombol **Hapus Sesi**).
  * Halaman **`/studies/:id/report-print`** dengan `@media print` & tombol **Cetak / Simpan sebagai PDF**.
* **Kriteria Verifikasi:**
  * Login akun `pnpm seed:demo` -> seluruh tabel laporan, badge isu task, micro-bar waktu, tint warna SUS, narasi otomatis, dan `/report-print` tampil bersih, scannable, dan akurat 100%.
  * Menghapus 1 sesi individu memperbarui KPI, narasi, dan tabel tanpa menggeser kode responden lain.
  * File `export.xlsx` terbuka rapi dengan multi-sheet lengkap beserta rumus aktif.
  * Replay Viewer mendukung shortcut `Space` dan menampilkan timeline marker lengkap tanpa menampilkan Mission Bar UTest di dalam rekaman.

### Milestone 6: Single-Container Production Build & Smoke Test
* **Target:** Static serving React SPA + 3 file SDK di server Hono produksi, multi-stage `Dockerfile`, dan verifikasi jalannya container tunggal.
* **Kriteria Verifikasi:**
  * `docker build -t utest:latest .` sukses tanpa error.
  * Container berjalan pada 1 port (`4000`) dengan `APP_URL=http://localhost:4000`, migrasi otomatis sukses, login dashboard, Visual Picker, Panel Konteks Awal, 3 Mode Guardrail, Preview, sesi penuh di `demo-target`, Print PDF, dan ekspor `.xlsx` berjalan mulus.

---

## 3. Referensi Multi-Stage `Dockerfile` (Single-Container)

```dockerfile
FROM node:22-alpine AS builder
RUN corepack enable && corepack prepare pnpm@9 --activate
WORKDIR /app

COPY package.json pnpm-workspace.yaml pnpm-lock.yaml* tsconfig.base.json ./
COPY packages/shared/package.json packages/shared/
COPY packages/tracker/package.json packages/tracker/
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
RUN pnpm install --frozen-lockfile || pnpm install

COPY . .

RUN pnpm --filter @utest/shared build
RUN pnpm --filter @utest/tracker build
RUN pnpm --filter @utest/web build
RUN pnpm --filter @utest/api build

FROM node:22-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production

COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/packages/shared ./packages/shared
COPY --from=builder /app/apps/api/package.json ./apps/api/package.json
COPY --from=builder /app/apps/api/node_modules ./apps/api/node_modules
COPY --from=builder /app/apps/api/dist ./apps/api/dist
COPY --from=builder /app/apps/api/src/db/migrations ./apps/api/src/db/migrations
COPY --from=builder /app/apps/api/public ./apps/api/public

EXPOSE 4000
CMD ["sh", "-c", "node apps/api/dist/db/migrate.js && node apps/api/dist/index.js"]
```

---

## 4. Prompt Awal Siap Pakai untuk AI Agent

Setelah mengekstrak `utest-docs-v8.zip` ke folder root proyek kosongmu (sehingga terdapat `AGENTS.md` dan folder `docs/`), mulai sesi AI agent dengan prompt ini:

```markdown
Baca `AGENTS.md` dan seluruh dokumen spesifikasi di folder `docs/` (`01-PRD.md` sampai `07-IMPLEMENTATION-PLAN.md`).
Setelah selesai membaca, mulai kerjakan **Milestone 1** sesuai `docs/07-IMPLEMENTATION-PLAN.md` dan jalankan seluruh kriteria verifikasinya sebelum lanjut ke Milestone 2.
```

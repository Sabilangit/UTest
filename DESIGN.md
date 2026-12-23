# DESIGN.md: UTest Visual & Interaction Direction

**Design Read:** Workbench riset *unmoderated usability testing* untuk UX researcher dan product designer. Seluruh aplikasi web UTest — mulai dari **Auth** (`/login`, `/register`), **Dashboard Daftar Studi** (`/`), **Study & Prototype Builder** (`/studies/:id/edit`), **Results / Analytics** (`/studies/:id/analytics`), **Session Replay** (`/studies/:id/sessions/:sessionId`), **toolbar layar Report & Laporan Gabungan** (`/studies/:id/report-print`, `/studies/combined-report`), hingga **Alur Responden** (`/t/:shortCode`, `/survey`, `/thanks`) — mengadopsi **Maze Studio Visual Language (Opsi A — User Override)** secara menyeluruh dengan permukaan putih bersih + stage cool off-white, hairline border, ikon block berkode warna, dan aksen primer **Maze Electric Blue (`#0068FF`)**.

## 1. Recorded Direction & Overrides
- **User-Requested Maze Studio Visual System (Opsi A Override):** Pengguna secara eksplisit meminta tampilan seluruh antarmuka web UTest diselaraskan dengan gaya visual Maze.co: **Maze Electric Blue (`#0068FF`)** sebagai warna aksi primer (`--ios-primary` & `--mz-accent`), indikator aktif, border block terpilih, dan tab aktif, disertai **color-coded square block icons** untuk pemindaian instan antar tipe studi dan block.
- **Data Semantics Preserved:** Warna semantik data UX tetap murni dan tidak bercampur dengan chrome — `emerald` (Sukses Murni / Saved / Acceptable), `amber` (Hint / Warning / Marginal), `rose` (Salah Klik / Error Validasi / Drop-off / Not Acceptable), dan `violet` (Mode Preview dry-run).
- **Functional & Print Contract Preserved:** Perubahan bersifat visual murni (zero perubahan API, database, maupun Tracker SDK). Halaman cetak/PDF akademik (`ReportPrintPage` & `CombinedReportPage` `.utest-print-paper` / `@media print`) tetap terkunci ke kertas putih + tinta gelap formal (`#18181b`).

## 2. Token Warna & Permukaan (Maze Studio `.mz-workspace`)

| Token | Light Mode (Primary Maze) | Dark Mode Fallback | Tujuan |
| :--- | :--- | :--- | :--- |
| `--mz-surface` | `#FFFFFF` | `#111318` | Top bar tunggal, Block Rail, Inspector, kartu konten & tabel |
| `--mz-canvas` | `#F7F8FA` | `#0B0D12` | Stage kanan Builder (Preview / Flow Map / Kanvas) & latar Report |
| `--mz-tile` | `#F4F6FA` | `#171A21` | Stat tiles (`Avg. duration`, `Responses`) & header tabel uppercase |
| `--mz-border` | `#E6EAF0` | `#242934` | Hairline divider `1px` antar kolom, kartu, dan baris |
| `--mz-border-strong` | `#D0D7E2` | `#343B4A` | Hover border & kontrol interaktif |
| `--mz-accent` | `#0068FF` | `#3B82F6` | Tombol CTA primer (`Publish`, `Import`, `Ekspor`), border aktif, tab underline |
| `--mz-accent-hover` | `#0055D4` | `#2563EB` | Hover CTA primer |
| `--mz-accent-soft` | `#EBF3FF` | `rgba(59,130,246,0.16)` | Pill navigasi aktif & latar lembut kartu block terpilih |
| `--mz-ink` | `#111827` | `#F8FAFC` | Teks utama kontras tinggi |
| `--mz-muted` | `#64748B` | `#94A3B8` | Metadata, sublabel block, dan header tabel |

## 3. Color-Coded Block Icons (`32×32` / `40×40` `rounded-lg`)
- **Welcome / Thank You / Overview:** `#111827` (Hitam pekat, ikon putih)
- **Web Task / Figma Prototype Task:** `#0068FF` (Maze Blue, ikon putih)
- **SUS & Survei:** `#0D9488` (Teal, ikon putih)
- **Heatmap:** `#8B5CF6` (Violet, ikon putih)
- **Sintesis Isu:** `#E11D48` (Coral/Rose, ikon putih)
- **Sesi & Replay:** `#4F46E5` (Indigo, ikon putih)
- **Pengaturan Studi:** `#475569` (Slate, ikon putih)

## 4. Layout Architecture & Motion
- **Dashboard & Auth:** Header aplikasi tunggal (`h-14`) dengan `⌘K` Quick Search dan menu avatar; Dashboard dilengkapi 4-kartu KPI interaktif (`Total Studi`, `Studi Aktif`, `Total Responden`, `Rata-rata SUS` + badge isu), filter pill termasuk `Ada Isu`, kartu & tabel dengan ikon block berkode warna, serta CTA kontekstual (`Lanjut Edit` vs `Lihat Hasil`). Auth menggunakan kanvas `.mz-dot-grid` dengan kartu `rounded-2xl` bersih.
- **Single-Row Study Top Bar (`h-14`):** `← Studi / {Title}` di kiri, navigasi mode terpusat (`Setup · Build · Sebar · Analyze · Report ↗`) di tengah, status simpan (`✓`) + aksi utama di kanan.
- **3-Column Full-Viewport Builder (`Build`):** Left Block Rail (`280px`) · Middle Configuration Inspector (`420px`) · Right Interactive Stage (`flex-1` dengan tab `Preview` / `Kanvas` / `Uji Live` / `Flow Map`).
- **2-Column Master-Detail Results (`Analyze`) & Session Replay:** Collapsible Left Results Rail (`268px` ↔ icon rail `64px`) · Right Results Canvas dengan filter pill ringkas, Block Header + Stat Tiles di semua tab (Overview, Task, SUS, Issues, Heatmap, Sessions), 3-Column Hero Metrics, tabel border `1px` header uppercase, dan sticky bottom pager (`← Sebelumnya / Selanjutnya →`). Halaman **Session Replay** memakai header tunggal `h-14` dengan switcher sesi prev/next dan panel tab biru `Momen | Task`.
- **Alur Responden (WYSIWYG):** `WelcomePage` (split screen + kanvas dot-grid), `PostSurveyPage` (sticky progress bar + highlight kartu SUS aktif Maze Blue), dan `ThankYouPage` (kartu dot-grid + ikon trofi emerald) selaras langsung dengan live preview di Builder.
- **Tipografi & Angka:** `Inter` untuk UI; `tabular-nums` + `JetBrains Mono` wajib untuk angka metrik, skor SUS, URL, dan CSS selector.
- **Motion & Accessibility:** Transisi halus `140ms–200ms` dengan dukungan `prefers-reduced-motion`, fokus keyboard terlihat jelas (`outline: 2px solid var(--mz-accent)`), skeleton loader sesuai layout aktual, dan print paper lock pada `.utest-print-paper`.

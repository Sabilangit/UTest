# DESIGN.md: UTest Visual & Interaction Direction

**Design Read:** Workbench riset *unmoderated usability testing* untuk UX researcher dan product designer, bergaya **iOS Graphite Precision Instrument** (system grouped surfaces, optical typography, single translucent chrome bar, fisika spring/sheet, dan warna semantik murni untuk data UX).

**Dial:** `ENERGY 1 / RHYTHM 2 / MOTION 1`

## 1. Recorded Direction & Overrides (R-30, R-37)
- **User-Requested iOS Visual Language (R-30 Override):** Pengguna secara eksplisit meminta gaya antarmuka iOS. Seluruh permukaan grouped, corner radii berhierarki, segmented control, inset grouped list, translucent chrome bar, dan fisika bottom sheet mengikuti Apple HIG, sambil menjaga identitas fungsional UTest.
- **Graphite Primary Accent (`AGENTS.md` Alignment):** Seluruh aksi primer menggunakan Graphite/Ink (`#18181B` pada Light Mode, `#F5F5F7` pada Dark Mode) tanpa chrome biru atau ungu mencolok, agar warna semantik data (`emerald`, `amber`, `rose`) dan Mode Preview (`violet`) tetap langsung terbaca dalam 2 detik.

## 2. Token Warna & Permukaan (Light + Dark Mode, WCAG AA >= 4.5:1)

| Token | Light Mode | Dark Mode | Tujuan (R-31) |
| :--- | :--- | :--- | :--- |
| `--ios-bg` | `#F2F2F7` | `#000000` | Latar kanvas grouped iOS untuk memisahkan kartu dari latar tanpa shadow berat |
| `--ios-surface` | `#FFFFFF` | `#1C1C1E` | Permukaan kartu utama, tabel, dan grup pengaturan |
| `--ios-elevated` | `#FFFFFF` | `#2C2C2E` | Lapisan mengambang: modal, sheet, dropdown, command palette, dan toast |
| `--ios-fill` | `rgba(118,118,128,0.12)` | `rgba(118,118,128,0.24)` | Search bar *filled* dan track segmented control khas iOS |
| `--ios-fill-secondary` | `rgba(120,120,128,0.08)` | `rgba(120,120,128,0.18)` | Telemetry band inset dan micro-bar latar |
| `--ios-chrome` | `rgba(249,249,251,0.78)` | `rgba(28,28,30,0.78)` | Satu lapis bar navigasi translucent (`blur(20px) saturate(180%)`) |
| `--ios-sep` | `rgba(60,60,67,0.12)` | `rgba(84,84,88,0.48)` | Hairline divider antar baris dan tepi kartu |
| `--ios-ink` | `#18181B` | `#F5F5F7` | Teks utama kontras tinggi |
| `--ios-secondary` | `#52525B` | `#A1A1AA` | Metadata dan label sekunder (rasio kontras >= 5.2:1 di kedua mode) |
| `--ios-primary` / `fg` | `#18181B` / `#FFFFFF` | `#F5F5F7` / `#111113` | Aksi primer monokrom tegas |
| Semantik Data | `emerald` / `amber` / `rose` (`-50` / `-700`) | Translusen (`-500/15` + teks `-300` + border `-500/30`) | Eksklusif untuk status, SUS, isu task, dan Preview (`violet`) |

## 3. Keputusan Tipografi, Radius, Material, & Motion (R-31)
- **Tipografi Optical:** Stack `-apple-system, BlinkMacSystemFont, "SF Pro Text", "SF Pro Display", "Inter", system-ui, sans-serif` dengan `font-optical-sizing: auto`. *Large Title* menggunakan `1.75rem`, `line-height: 1.15`, dan `letter-spacing: -0.028em`; angka riset wajib `tabular-nums` dan monospace `JetBrains Mono`.
- **Variasi Radius (R-11):** `12px` (`rounded-xl`) untuk kontrol input/tombol/segment, `16px` (`rounded-2xl`) untuk kartu konten dan toast, `22px` (`rounded-[22px]`) untuk modal desktop, dan `24px` pada mobile bottom sheet.
- **Dose Cap Material & Shadow (R-10, R-12):** Hanya `AppHeader` (dan backdrop modal saat aktif) yang memakai `backdrop-filter`; kartu konten tetap solid. Mendukung fallback solid untuk `prefers-reduced-transparency: reduce` dan border tegas pada `prefers-contrast: more`.
- **Motion Craft (MOTION 1):**
  - Easing: `--ease-out: cubic-bezier(0.23, 1, 0.32, 1)`, `--ease-in-out: cubic-bezier(0.77, 0, 0.175, 1)`, `--ease-drawer: cubic-bezier(0.32, 0.72, 0, 1)`.
  - Tactile press: `:active { transform: scale(0.97); }` dalam `140ms var(--ease-out)`.
  - Aksi keyboard (`Ctrl+K` Command Palette, navigasi angka SUS) berjalan `0ms` instan.
  - Hover elevation dikurung di `@media (hover: hover) and (pointer: fine)` agar bebas sticky hover di perangkat sentuh.
  - Print PDF (`ReportPrintPage`) terkunci ke permukaan kertas putih dan tinta gelap terlepas dari tema aktif.

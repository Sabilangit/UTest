# `09-COMBINED-REPORT-PLAN.md` — Rencana Implementasi Laporan Gabungan Multi-Studi (Gabung / Pisah Tabel)

> **Tujuan Dokumen:** Spesifikasi kerja lengkap (*handoff-ready*) untuk melanjutkan pengembangan fitur **Laporan Gabungan Multi-Studi** pada **UTest** di AI coding agent berikutnya.
> **Aturan Gerbang Utama:** Sebelum mengimplementasikan API dan UI penuh, AI agent **WAJIB membuat 2 contoh PDF laporan gabungan terlebih dahulu** (mode `Gabung Semua` dan mode `Pisah per Studi`) dan meminta persetujuan pengguna.

---

## 1. Konteks & Ruang Lingkup

* **Skenario pengguna:** Beberapa studi berada di **1 akun peneliti yang sama** (bukan beda akun), dengan responden berbeda di tiap studi (mis. Gelombang 1 vs Gelombang 2, Web vs Prototype, atau Studi A vs Studi B).
* **Kebutuhan inti:**
  1. Menggabungkan **2 hingga 20 studi milik akun yang sama** menjadi **1 laporan akademik** (`PDF Akademik` siap cetak & unduh `.pdf`, serta tetap terhubung ke `Excel (.xlsx)` dan `CSV`).
  2. Pengguna dapat memilih apakah tiap kelompok tabel **digabung (`merged`)** atau **dipisah per studi (`separated`)** — baik lewat preset cepat maupun toggle per kelompok tabel.
* **Batasan eksplisit (tetap sederhana & aman):**
  * **Tanpa** ekspor/impor file `.json` (seluruh studi sudah satu akun).
  * **Tanpa** migrasi skema database baru.
  * **Tanpa** dependensi npm baru (pakai generator PDF 1.4 murni TypeScript yang sudah ada di `apps/web/src/utils/academicPdf.ts`).
  * **Tetap** mematuhi isolasi tenant (`studies.userId === currentUser.id`) dan mengecualikan sesi preview (`isPreview === true`).
  * **Tetap** memakai aturan desain `AGENTS.md`: monokrom tajam (`zinc-50`, `white`, `zinc-200`, tombol primer `zinc-900`), warna semantik murni (`emerald`, `amber`, `rose`), `tabular-nums`, *low-text* + *progressive disclosure*, dan narasi deterministik tanpa AI API eksternal.

---

## 2. Kondisi Kode Saat Ini (Acuan Wajib)

Commit `cebe6e2` (*academic PDF export, SUS ruler, task scenarios, and usability metrics*) sudah ada dan di-push ke `origin/main`. File existing yang relevan:

| File | Peran Saat Ini |
| :--- | :--- |
| [packages/shared/src/utils/sus.ts](file:///c:/Users/src/UTest/packages/shared/src/utils/sus.ts) | `calculateSusBreakdown`, `getSusInterpretation`, `computeSusItemDiagnostics`, `SUS_LIKERT_SCALE`, `SUS_ACCEPTABILITY_RANGES` (`< 50` Not Acceptable, `50–70` Marginal, `> 70` Acceptable), `SUS_GRADE_RANGES` (`A >= 80.3`, `B 68–<80.3`, `C 51–<68`, `D 25–<51`, `F < 25`), `SUS_ADJECTIVE_RANGES`. |
| [packages/shared/src/utils/metrics.ts](file:///c:/Users/src/UTest/packages/shared/src/utils/metrics.ts) | `hasAttemptError`, `formatMissionObjective`, `computeUsabilityMetrics`, `buildAcademicDefaultSections`. |
| [packages/shared/src/types/index.ts](file:///c:/Users/src/UTest/packages/shared/src/types/index.ts) | Tipe domain bersama (`TaskScenarioRow`, `UsabilityMetricsSummary`, `StudyIssueDto`, dll.). |
| [packages/shared/src/utils/shared.test.ts](file:///c:/Users/src/UTest/packages/shared/src/utils/shared.test.ts) | Suite unit test Node (`53/53` lulus). |
| [apps/api/src/services/report-tables.ts](file:///c:/Users/src/UTest/apps/api/src/services/report-tables.ts) | `getStudyAnalyticsAndTables(studyId, filters?, preloadedStudy?)` — sudah mengembalikan `study` (termasuk `description`), `analytics` (termasuk `usabilityMetrics`), dan `tables` (`taskScenarios`, `usabilityMetrics`, `profiles`, `tasks`, `sus`, `customSurvey`, `issues`). |
| [apps/api/src/routes/combined-export.ts](file:///c:/Users/src/UTest/apps/api/src/routes/combined-export.ts) | Endpoint `/api/studies/combined/*` dengan helper `resolveOwnedBundles(c, userId)` — saat ini menyediakan `/summary`, `/export.xlsx`, dan `/export.csv`. **Belum** ada `/reports`. |
| [apps/api/src/services/combined-report.ts](file:///c:/Users/src/UTest/apps/api/src/services/combined-report.ts) | `buildCombinedReport`, `buildCombinedXlsxExport`, `buildCombinedCsvExport` (sudah menangani union `profileLabels` lintas studi). |
| [apps/web/src/utils/academicReportMeta.ts](file:///c:/Users/src/UTest/apps/web/src/utils/academicReportMeta.ts) | `PrintReportData`, `PrintAnalyticsData`, `AcademicReportMeta`, `HINT_LABEL`, `fmtDec`, `formatOffsetMs`, `formatMissionStatusLabel`, persistence `localStorage` per kunci. |
| [apps/web/src/utils/academicPdf.ts](file:///c:/Users/src/UTest/apps/web/src/utils/academicPdf.ts) | Generator **PDF 1.4 A4 murni TypeScript** (font *Times-Roman/Bold/Italic*, 2–3 pass untuk nomor halaman eksak di `DAFTAR ISI`, `DAFTAR TABEL`, `DAFTAR GAMBAR`, header tabel berulang, border hitam tajam, vector `Gambar 1. Rating scale SUS scores`, logo sampul opsional). **Bebas dependensi React / `rrweb-player`**, sehingga bisa dijalankan langsung via `tsx` di Node untuk membuat PDF contoh! |
| [apps/web/src/components/AcademicReportPreview.tsx](file:///c:/Users/src/UTest/apps/web/src/components/AcademicReportPreview.tsx) | Pratinjau HTML A4 mode akademik untuk 1 studi. |
| [apps/web/src/components/SusRatingRuler.tsx](file:///c:/Users/src/UTest/apps/web/src/components/SusRatingRuler.tsx) | Komponen SVG 3-lapis Bangor (`semantic` & `monochrome`), ambang `50` / `70`. |
| [apps/web/src/components/CombinedReportModal.tsx](file:///c:/Users/src/UTest/apps/web/src/components/CombinedReportModal.tsx) | Modal `Ringkasan & Ekspor Gabungan` (mode `Gabungkan` & `Bandingkan Before vs After`). **Bug kecil yang ikut diperbaiki:** baris 44 masih `score >= 68` → harus diselaraskan ke `score > 70`. |
| [apps/web/src/pages/dashboard/StudyListPage.tsx](file:///c:/Users/src/UTest/apps/web/src/pages/dashboard/StudyListPage.tsx) | Tombol **`Gabungkan`** (muncul saat `studies.length >= 2`). |
| [apps/web/src/App.tsx](file:///c:/Users/src/UTest/apps/web/src/App.tsx) | Daftar route React Router. Route baru `/studies/combined-report` wajib ditempatkan **sebelum** `/studies/:id/*` agar tidak bentrok dengan parameter `:id`. |

### Catatan Environment Windows
* Jika `pnpm` gagal dengan `ERR_PNPM_UNEXPECTED_STORE` (karena `node_modules` ditautkan ke store akun user lain), **jangan** mengubah store global atau `pnpm-lock.yaml`. Jalankan tool langsung via Node:
  * Typecheck/build `shared`: `node packages/shared/node_modules/typescript/bin/tsc -p packages/shared/tsconfig.json`
  * Unit test `shared`: `node --test packages/shared/dist/utils/*.test.js`
  * Typecheck/build `api`: `node apps/api/node_modules/typescript/bin/tsc -p apps/api/tsconfig.json`
  * Typecheck `web`: `node apps/web/node_modules/typescript/bin/tsc -p apps/web/tsconfig.json --noEmit`
  * Build `web`: `Push-Location apps/web; node node_modules/vite/bin/vite.js build; Pop-Location`
  * Eksekusi skrip TS sementara (membuat PDF contoh): `node apps/api/node_modules/tsx/dist/cli.mjs <path-ke-skrip.ts>` (bungkus dalam `async function main()` karena format CJS menolak top-level `await`).

---

## 3. Gerbang 0 (WAJIB SEBELUM IMPLEMENTASI PENUH): Buat 2 Contoh PDF Laporan Gabungan

Pengguna meminta secara eksplisit agar **contoh PDF laporan gabungan dibuat terlebih dahulu sebelum seluruh fitur diimplementasikan**.

### Instruksi Gerbang 0
1. Buat skrip uji sementara di direktori scratch/artifact (jangan di-commit ke repo) yang membangun **2 file PDF contoh nyata** memakai renderer PDF 1.4 yang sama dengan `apps/web/src/utils/academicPdf.ts`:
   * **File 1 — `sample-combined-merged.pdf` (Preset `Gabung Semua`):**
     * 2 studi realistis (mis. `S1: Evaluasi Skill Swap — Gelombang 1`, `10 responden`, `3 task`; `S2: Evaluasi Skill Swap — Gelombang 2`, `10 responden`, `3 task` — atau sertakan variasi `task` ke-4 pada S2 bila ingin mendemonstrasikan edge case).
     * Penomoran responden **`R1..R20`** dengan kolom kompak **`Studi`** (`S1`/`S2`) dan legenda sumber studi (`S1 = ...`, `S2 = ...`).
     * `Task 1 + Task 1`, `Task 2 + Task 2`, dst. digabung dalam 1 tabel per nomor task (rata-rata & total dihitung ulang dari 20 baris mentah).
     * `Temuan Masalah` digabung dalam 1 tabel, urut `S4 -> S0`, dengan kolom `Studi`.
     * `Skor Mentah SUS`, `Perhitungan SUS`, `Diagnostik Q1–Q10`, dan **`Gambar 1. Rating scale SUS scores`** digabung (1 rata-rata gabungan untuk 20 responden).
     * `Profil Responden` digabung (union kolom; nilai kosong `-`).
     * `Tabel Hasil Perhitungan Metrik` agregat + `PENUTUP` gabungan.
   * **File 2 — `sample-combined-separated.pdf` (Preset `Pisah per Studi`):**
     * 2 studi yang sama dengan penomoran responden tetap **`R1..R10`** per studi (jelas dipisahkan per sub-bagian **`Studi 1 (S1)`** dan **`Studi 2 (S2)`**).
     * `Task Scenario`, `Data Kuantitatif`, `Data Kualitatif`, `Temuan Masalah`, `Skor Mentah SUS`, `Perhitungan SUS`, `Diagnostik Q1–Q10`, dan `Profil Responden` tampil **terpisah per studi**.
     * **`Gambar 1. Rating scale SUS scores (S1: ...)`** dan **`Gambar 2. Rating scale SUS scores (S2: ...)`** masing-masing tampil di bagian studinya + `DAFTAR GAMBAR` akurat.
     * Di bagian akhir sebelum `PENUTUP`: tampilkan **`Tabel Perbandingan Antar Studi`** (`Metrik | S1 | S2 | Gabungan`) dan **`Tabel Hasil Perhitungan Metrik`** (baris `S1`, `S2`, dan `Gabungan`).
2. **Wajib periksa visual** setiap halaman kedua PDF tersebut (buka via tool baca PDF):
   * Pastikan sampul, `DAFTAR ISI`, `DAFTAR TABEL`, dan `DAFTAR GAMBAR` memiliki nomor halaman **eksak** & dot leader rapi.
   * Pastikan border tabel hitam tajam, tidak ada teks menabrak garis, header `thead` berulang saat pindah halaman, `Gambar 1..M` tidak bertumpuk labelnya, dan `PENUTUP` tidak terpotong yatim.
3. **STOP & minta persetujuan pengguna** atas kedua contoh PDF tersebut (tanyakan juga preferensi default: `Gabung Semua` vs `Pisah per Studi`, `parallel` vs `sequential`, `renumber` vs `prefixed`). **Jangan** melanjutkan ke Tahap 1–4 sebelum pengguna menyetujui contoh PDF.

---

## 4. Desain Arsitektur Lengkap (Tahap Implementasi Setelah Gerbang 0 Disetujui)

### A. Kontrak Endpoint Backend (`apps/api/src/routes/combined-export.ts`)

Tambahkan **1 endpoint aditif baru** yang memakai ulang `resolveOwnedBundles(c, user.sub)`:

```http
GET /api/studies/combined/reports?ids=<uuid1>,<uuid2>,...
```

* **Auth:** `requireAuth` (sudah aktif di `combinedExportRoutes.use('*', requireAuth)`).
* **Validasi:** 1–20 UUID valid, seluruh studi wajib milik `user.sub`.
* **Urutan respons:** Wajib mengikuti urutan `ids` dari query parameter (karena `resolveOwnedBundles` memetakan `ids.map(...)`).
* **Respons `200 OK`:**
  ```json
  {
    "bundles": [ /* ReportBundle[] persis output getStudyAnalyticsAndTables */ ]
  }
  ```
* **Tanpa endpoint ekspor baru:** tombol Excel & CSV di halaman baru tetap memakai `GET /api/studies/combined/export.xlsx?ids=...` dan `GET /api/studies/combined/export.csv?ids=...`.
* *(Opsional bila pengguna meminta Excel ikut mode `separated`/urutan custom: tambahkan `?mode=...` belakangan — jangan *overbuild* sebelum diminta.)*

---

### B. Kontrak Shared Engine (`packages/shared/src/utils/report-merge.ts`)

Buat file baru & re-export dari [packages/shared/src/index.ts](file:///c:/Users/src/UTest/packages/shared/src/index.ts):

```ts
export type TableMergeMode = 'merged' | 'separated';
export type ParticipantLabelMode = 'renumber' | 'prefixed';
export type TaskAlignmentMode = 'parallel' | 'sequential';
export type CombinedTablePreset = 'merged_all' | 'separated_by_study' | 'custom';

export interface CombinedTableOptions {
  preset: CombinedTablePreset;
  participantLabelMode: ParticipantLabelMode; // 'renumber' (R1..R20) | 'prefixed' (S1-R1, S2-R1)
  taskAlignment: TaskAlignmentMode;           // 'parallel' (Task 1 + Task 1) | 'sequential' ([S1] Task 1, [S2] Task 1)
  scenarios: TableMergeMode;
  quantitative: TableMergeMode;
  qualitative: TableMergeMode;
  issues: TableMergeMode;
  sus: TableMergeMode;
  profiles: TableMergeMode;
  metrics: TableMergeMode;
}

export interface StudySourceDescriptor {
  studyId: string;
  alias: string; // default 'S1', 'S2', ...
  title: string;
  baseUrl: string;
  targetType: 'web' | 'prototype';
}
```

#### Aturan Kalkulasi Ulang di `mergeReportBundles(bundles, aliases, options)`
1. **Mapping Kode Responden (anti-bentrok `R1`):**
   * Saat tabel terkait berstatus `separated`: pertahankan kode asli `R1, R2, ...` di dalam blok studi masing-masing.
   * Saat tabel terkait berstatus `merged`:
     * `renumber`: urutkan ulang berurutan per studi (`S1`: `R1..R10`, `S2`: `R11..R20`, dst.), simpan `sourceStudyAlias` pada tiap baris.
     * `prefixed`: `${alias}-${participantCode}` (mis. `S1-R1`, `S2-R1`).
   * **Penting:** mapping `(studyId, sessionId) -> mergedParticipantCode` harus konsisten dipakai di **seluruh tabel gabungan** (Kuantitatif, Kualitatif, Bukti Replay Isu, SUS Mentah, SUS Perhitungan, & Profil) agar kode responden selalu merujuk orang yang sama!
2. **Skenario Task (`scenarios`):**
   * `separated`: 1 tabel per studi (`Task Scenario — S1`, `Task Scenario — S2`).
   * `merged`:
     * Bila `taskAlignment === 'parallel'` dan `taskCount` sama: tampilkan 1 baris per nomor task (tampilkan catatan jika judul/konteks antar studi berbeda; gabungkan perbedaan ringkas bila perlu).
     * Bila `taskAlignment === 'sequential'` atau `taskCount` berbeda: 1 tabel gabungan dengan kolom `Studi` (`[S1] Task 1`, `[S2] Task 1`, dst.).
3. **Data Kuantitatif & Kualitatif (`quantitative`, `qualitative`):**
   * **WAJIB dihitung ulang dari baris mentah**, **bukan** rata-rata dari rata-rata!
     * `avgDurationSec = sum(durationSec) / rowCount` (2 desimal).
     * `avgClicks = sum(clickCount) / rowCount` (1 desimal).
     * `wrongClickTotal`, `offPathTotal`, `rageClickTotal`, `deadClickTotal` = `sum(...)`.
     * `successRatePct = (successCount / rowCount) * 100` (1 desimal).
   * Bila `taskAlignment === 'parallel'` dan jumlah task antar studi berbeda (mis. 3 vs 4 task):
     * Kembalikan array `warnings: string[]` (mis. `"Jumlah task berbeda (3 vs 4): Task 4 hanya berisi data dari S2."`).
     * Jangan pernah mengisi responden kosong dengan nilai `0` untuk studi yang tidak punya Task 4.
4. **Temuan Masalah (`issues`):**
   * `separated`: 1 tabel per studi.
   * `merged`: gabungkan semua isu lintas studi, urutkan `severity DESC` (`S4 -> S0`), lalu `evidenceCount DESC`, tambahkan `sourceStudyAlias`, dan terjemahkan `participantCode` di daftar bukti timestamp sesuai mapping gabungan.
5. **SUS (`sus`):**
   * Hanya sertakan responden yang memiliki 10 jawaban lengkap (`1..5`). Studi tanpa data SUS tidak boleh menyumbang nilai `0` atau pembagi.
   * `merged`: gabungkan `rawTable` & `calculationTable`, hitung ulang `avgSusScore` (`round(sum/n, 1)`), `interpretation = getSusInterpretation(avgSusScore)`, dan `computeSusItemDiagnostics(...)`.
   * `separated`: pertahankan tabel + `avgSusScore` + `interpretation` + diagnostik per studi, sekaligus tetap hitung `combinedSus` untuk tabel perbandingan akhir (`S1 | S2 | Gabungan`).
6. **Profil Responden (`profiles`):**
   * `separated`: 1 tabel profil per studi.
   * `merged`: buat **union** seluruh label `profileFields` (case-sensitive trim, seperti `combined-report.ts`), tampilkan `-` bila field tidak ada di suatu studi.
7. **Ringkasan 4 Metrik Usability (`metrics`):**
   * Hitung ulang per studi (`perStudyMetrics[]`) dan agregat (`combinedMetrics`) memakai `computeUsabilityMetrics(...)` dari seluruh task percobaan mentah.
   * Sediakan `comparisonRows` (`Studi | Responden | Learnability | Efficiency | Error Rate | SUS | Grade | Kategori`) untuk ditampilkan pada mode `separated` maupun sebagai ringkasan eksekutif.
8. **Teks Akademik Default (`Latar Belakang`, `Pendahuluan`, `Penutup`):**
   * Deterministik Bahasa Indonesia baku, menyebut jumlah studi, daftar judul studi, total responden gabungan, skor SUS gabungan (atau perbandingan antar studi jika `sus === 'separated'`), metrik gabungan, dan isu prioritas tertinggi.

---

### C. Ekstensi Renderer PDF & Pratinjau HTML (`academicPdf.ts` & `AcademicReportPreview.tsx`)

* **Backward-compatible 100%:** Laporan 1 studi di `ReportPrintPage.tsx` tidak boleh berubah perilaku atau tampilannya.
* Tambahkan input opsional `combined?: MergedReportOutput` (atau fungsi terpisah `generateCombinedAcademicReportPdf(...)` yang memakai ulang primitif `PdfDocBuilder` & `drawSusRuler` dari `academicPdf.ts` — **jangan duplikasi class `PdfDocBuilder`!**).
* **Penomoran global otomatis:**
  * `Tabel 1. ...` sampai `Tabel N. ...` berurutan di seluruh dokumen.
  * `Gambar 1. ...` sampai `Gambar M. ...` berurutan (1 gambar jika SUS `merged`, M gambar jika SUS `separated`).
  * 2–3 pass otomatis memastikan `DAFTAR ISI`, `DAFTAR TABEL`, dan `DAFTAR GAMBAR` 100% akurat.
* **Legenda Sumber Studi:** sebelum `A. Task Scenario` (atau pada awal `PEMBAHASAN`), tampilkan tabel/daftar kecil **Daftar Studi yang Digabungkan** (`Alias | Judul Studi | Tipe | Responden | Task`) agar kode `S1`, `S2`, dst. langsung dipahami pembaca.
* **Kolom `Studi` kompak:** hanya ditampilkan pada tabel yang sedang dalam mode `merged` (untuk membedakan baris `S1` vs `S2` tanpa mengganggu tabel mode `separated`).
* **Lebar kolom:** total `colWidths` pada setiap tabel PDF wajib tetap tepat **`483.28 pt`** (`PAGE_W 595.28 - MARGIN_L 56 - MARGIN_R 56`).
* **Typography & `PENUTUP`:** jaga `ensureSpace(150)` sebelum `PENUTUP` dan jarak lega `SUS Score` pada `drawSusRuler` (sudah diperbaiki di `academicPdf.ts`).

---

### D. Halaman Baru `/studies/combined-report` (`apps/web/src/pages/dashboard/CombinedReportPage.tsx`)

Mengikuti aturan visual `AGENTS.md` (monokrom tajam, tombol primer `zinc-900`, *low-text*, *progressive disclosure*):

1. **Toolbar Atas (sticky, `print:hidden`):**
   * `Kembali` (ke `/studies`), `Sampul & Bab` (toggle collapsible), `Aturan Tabel` (toggle collapsible), `ThemeToggleButton`, `Cetak / Simpan PDF`, `Unduh PDF (.pdf)`.
2. **Panel `Sumber Studi & Urutan` (`print:hidden`):**
   * Baca query awal `?ids=uuid1,uuid2` dari URL.
   * Checklist semua studi milik akun (maks. 20), input alias singkat (`S1`, `S2`), tombol urut `↑ / ↓`.
   * Peringatan kuning ringkas otomatis jika `warnings.length > 0` (mis. beda jumlah task).
3. **Panel `Aturan Tabel: Gabung / Pisah` (`print:hidden`):**
   * Segmented control preset: **`Gabung Semua`** | **`Pisah per Studi`** | **`Kustom`**.
   * Saat `Kustom`: toggle `Gabung` / `Pisah` untuk `Skenario`, `Kuantitatif`, `Kualitatif`, `Temuan Isu`, `SUS`, `Profil`, `Metrik`, plus `Penomoran Responden` (`R1..R20` | `S1-R1`) dan `Perataan Task` (`Paralel` | `Berurutan`).
4. **Panel `Sampul & Bab` (`print:hidden`, collapsible):**
   * Pakai ulang struktur `AcademicReportMeta` dengan `localStorage` key `utest_academic_report_meta:combined`.
5. **Checkbox Bagian Dokumen:** `Narasi`, `Skenario`, `Kuantitatif`, `Kualitatif`, `Temuan Isu`, `SUS Lengkap`, `Diagnostik Q1–Q10`, `Profil`.
6. **Pratinjau A4 + Panel Tombol Akhir (bawah halaman, `print:hidden`):**
   * Tombol: **`Cetak / Simpan PDF`**, **`Unduh PDF (.pdf)`**, **`Export Excel (.xlsx)`**, **`CSV SUS`** (link ke endpoint `/api/studies/combined/export.*`).

---

### E. Perubahan Minimal di File Existing

1. [apps/web/src/App.tsx](file:///c:/Users/src/UTest/apps/web/src/App.tsx): tambah `<Route path="/studies/combined-report" ... />` **sebelum** `/studies/:id/edit`.
2. [apps/web/src/components/CombinedReportModal.tsx](file:///c:/Users/src/UTest/apps/web/src/components/CombinedReportModal.tsx):
   * Tambah tombol **`PDF Akademik Gabungan`** yang mengarah ke `/studies/combined-report?ids=${encodeURIComponent(idsParam)}`.
   * Perbaiki `susBadgeClass`: `if (score >= 68)` → `if (score > 70)` agar konsisten dengan [sus.ts](file:///c:/Users/src/UTest/packages/shared/src/utils/sus.ts).
3. *(Tidak perlu ubah `StudyListPage.tsx` kecuali dirasa perlu; tombol `Gabungkan` sudah tersedia saat `studies.length >= 2`.)*

---

## 5. Urutan Pengerjaan & Checklist Verifikasi

* **Gerbang 0:** Buat 2 PDF contoh (`sample-combined-merged.pdf` & `sample-combined-separated.pdf`) → inspeksi visual → **tunggu persetujuan pengguna**.
* **Tahap 1:** Buat `packages/shared/src/utils/report-merge.ts`, export di `index.ts`, tambah unit test menyeluruh di `shared.test.ts` (uji `renumber` vs `prefixed`, `parallel` vs `sequential`, jumlah task beda, studi tanpa SUS, union `profileFields`, urutan `severity DESC`, kalkulasi ulang rata-rata tidak bias).
* **Tahap 2:** Tambah `GET /api/studies/combined/reports` di `apps/api/src/routes/combined-export.ts` (pertahankan urutan `ids`, tetap isolasi tenant).
* **Tahap 3:** Refactor ringan primitif `PdfDocBuilder` agar bisa dipakai bersama + dukungan multi-studi di `academicPdf.ts` & `AcademicReportPreview.tsx` (pastikan single-study tidak regresi!).
* **Tahap 4:** Buat `CombinedReportPage.tsx`, daftarkan route di `App.tsx`, update `CombinedReportModal.tsx` (tombol PDF gabungan + threshold SUS `> 70`).
* **Tahap 5 (Gerbang Akhir):**
  1. `tsc` lulus 0 error di `packages/shared`, `apps/api`, dan `apps/web`.
  2. Unit test `packages/shared` lulus semua (`0` gagal).
  3. Build `apps/api` dan `apps/web` (Vite) lulus.
  4. Uji render ulang PDF mode `merged` & `separated` + cek single-study PDF tidak regresi.
  5. Laporkan hasil lengkap ke pengguna sebelum melakukan `git commit` / `git push`.

---

## 6. Pertanyaan Default yang Perlu Dipastikan saat Review Gerbang 0

1. Default preset halaman `/studies/combined-report`: **`Gabung Semua`** (`R1..R20`) atau **`Pisah per Studi`**?
2. Default perataan task antar studi: **`Paralel`** (`Task 1 + Task 1`) atau **`Berurutan`** (`[S1] Task 1`, `[S2] Task 1`)?
3. Default penomoran responden saat mode `Gabung`: **`R1..R20` berurutan** atau **`S1-R1`, `S2-R1` ber-prefix**?
4. Saat ada file Excel gabungan dari `/studies/combined-report`: apakah endpoint Excel yang sudah ada sudah cukup, atau ingin Excel ikut memiliki opsi `Pisah per Studi` per sheet?

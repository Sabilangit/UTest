# `01-PRD.md` — Product Requirements Document: UTest

## 1. Ringkasan Produk
**UTest** adalah platform *unmoderated web usability testing* berbasis SaaS (multi-user) yang ringan, bergaya visual **Monokrom Tajam (ala Linear/Vercel) + Warna Semantik Murni**, minim teks (*low-text & intuitive*), dan mudah di-deploy, dirancang khusus untuk menguji aplikasi web yang sudah berjalan (*live* / *staging*) dengan standar **Task-Based Usability Testing** dan **System Usability Scale (SUS)**.

Peneliti cukup menempelkan satu baris skrip (`tracker.js`) pada web target (tersedia snippet siap salin untuk **HTML/Vite** dan **Next.js App Router**). Skrip hanya aktif ketika URL dibuka melalui sesi tes, verifikasi, atau *Visual Element Picker*, sehingga tidak membebani pengunjung normal. Di Study Builder, peneliti dipandu **Stepper Progres Bernomor** lengkap dengan **Live Preview Mission Bar** secara *real-time*. Selama responden mengerjakan task, tersedia panel **Konteks Awal Task** yang selalu hadir (bisa dibuka/ditutup kapan saja, **default terbuka**), tombol pindah sudut 1-klik (`↙/↘`), instruksi tugas ringkas, tombol **Butuh Petunjuk?**, **Info Akun Demo**, dan **Smart Guardrail & Auto-Hint (3 Mode)**. Seluruh hasil langsung dirangkum ke dalam **laporan tabel kuantitatif, kualitatif & task issue, profil responden, skor mentah & perhitungan SUS, narasi evaluasi otomatis, halaman cetak PDF, CSV, dan Excel `.xlsx`**.

### Target Pengguna
1. **Researcher (Peneliti / Pengguna Terdaftar):** Desainer UI/UX, developer, atau mahasiswa/tim produk yang ingin setup cepat tanpa bingung membaca banyak teks, melihat pratinjau langsung tampilan responden, memilih elemen target/jebakan secara visual, mencoba *Preview*, menyebarkan link/QR/WA, dan langsung mengambil tabel laporan.
2. **Participant (Responden):** Pengguna akhir yang menguji web target lewat tautan unik atau QR code tanpa akun/login, dengan pengalaman yang rapi baik di Desktop maupun Mobile.

---

## 2. Ruang Lingkup MVP (v1) vs. Out of Scope

### Masuk MVP (v1)
* **Multi-user Auth:** Registrasi, login, logout, dan isolasi data per akun peneliti (*personal workspace*).
* **Clean, Low-Text Study & Task Builder:**
  * **Sistem Visual Monokrom Tajam + Warna Semantik:** Base `zinc-50`, surface `white`, border `1px`, tombol primer `zinc-900`, dan warna semantik murni (`emerald`, `amber`, `rose`) khusus untuk data/status.
  * **Stepper Progres Bernomor:** `1. Setup & Pasang` (otomatis `✓` setelah verifikasi) -> `2. Task (N)` -> `3. SUS` -> `4. Sebar`.
  * **Split-Screen *Live Preview* Mission Bar (Desktop):** Form ringkas di kiri (60%) dan simulasi interaktif Mission Bar *real-time* di kanan (40%) agar peneliti bisa langsung mengecek tampilan **Konteks Awal**, **Instruksi**, **Petunjuk**, dan **Akun Demo** sebelum publish.
  * **UI Minim Teks & Progressive Disclosure:** Label pendek, tombol ringkas (1–3 kata), tanpa paragraf panjang; pengaturan opsional/lanjutan (*Profil Responden*, *Akun Demo*, *Guardrail 3 Mode*, *Pesan Welcome/Thank You*, *Pertanyaan Kustom*) terlipat rapi (*collapsed accordion*) secara default.
  * **Preset Template Studi:** **Kosong (Blank)** atau **Template Evaluasi Web + SUS (3 Task)**.
  * **Snippet per Framework:** Tab kode siap tempel untuk **HTML / Vite** dan **Next.js (App Router)**.
  * **Visual Element Picker (`?utest_picker=1`):** Memilih elemen target sukses maupun elemen *Strict Guard* langsung di web tanpa membuka Inspect Element.
  * **1–N Task/Misi:** Dilengkapi **Konteks Awal Task (`contextText`)** terpisah dari **Instruksi Tugas**, **Teks Petunjuk / Hint** opsional, 6 mode Kondisi Sukses (`url_exact`, `url_contains`, `url_regex`, `element_click`, `element_visible`, `manual`), **Smart Guardrail & Auto-Hint (3 Mode)**, serta pertanyaan pasca-misi (SEQ & feedback kualitatif).
  * Preset **Kuesioner SUS (10 pernyataan baku — aktif default)** dengan UX anti-capek, **Pre-Flight Check**, **Mode Preview / Dry Run**, **Duplicate Study**, dan **Hapus Sesi Individu**.
* **Panel Konteks Awal Task & Mission Bar "Sopan" di Layar Responden:**
  * Blok **Konteks Awal** selalu tersedia di bagian atas panel sepanjang task, **default terbuka**, dan punya tombol **Tutup ▲ / Buka ▼** independen.
  * Tombol **pindah sudut 1-klik (`↙/↘`)** (selain drag manual), mode **compact bottom sheet** otomatis pada layar mobile (`< 640px`), dan **micro-feedback centang hijau (~500 ms)** saat task sukses sebelum modal SEQ muncul.
* **Smart Guardrail & Auto-Hint (3 Mode Opsional per Task):**
  * **Mode A — Block & Hint (*Strict Guard*):** Mencegat klik elemen jebakan (`block_list`) atau di luar daftar izin (`allow_list`), mencegah aksi salah (`preventDefault` + `stopPropagation`), dan langsung menampilkan toast + kotak petunjuk.
  * **Mode B — Smart Friction Auto-Hint:** Otomatis membuka petunjuk saat terdeteksi *Rage Click*, *Dead Click ≥ ambang batas*, atau kelebihan klik.
  * **Mode C — Off-Path URL Guard:** Saat responden nyasar ke URL di luar `allowedUrlPatterns`, Mission Bar bergetar lembut menampilkan petunjuk + tombol **"↩ Kembali"**.
* **Distribusi Praktis ke Responden:** **QR Code Instan** (perbesar & unduh PNG), tombol **Salin Undangan WA**, dan **Target Batas Responden (`maxRespondents`)** dengan auto-close otomatis.
* **Lightweight Tracker SDK (`tracker.js` + `runner.js` + `picker.js`):** Shadow DOM Mission Bar, deteksi **Rage Click** & **Dead Click**, deteksi rute SPA/MPA & `element_visible`, dan perekaman `rrweb`.
* **Laporan Lengkap & Scannable dalam 2 Detik:**
  * **Ringkasan Narasi Otomatis (*Rule-Based*)** + tombol *Salin*.
  * **Tabel Kuantitatif per Task**, **Tabel Kualitatif & Task Issue per Task** (auto-flag + inline edit peneliti), **Tabel Profil Responden**, **Tabel Skor Mentah SUS (`Q1–Q10`)**, dan **Tabel Hasil Perhitungan SUS** (dengan kolom `Responden` sticky, micro-bar waktu, tint warna SUS, dan catatan auto-grow).
  * **Halaman Siap Cetak PDF (`/studies/:id/report-print`)**, **Click Heatmap**, **Session Replay** dengan *timeline markers* & shortcut `Space`, **Copy Table (TSV/HTML)**, **Export CSV**, & **Export Excel Multi-Sheet (`.xlsx`)**.
* **Seed Data Contoh (`pnpm seed:demo`):** Data demo realistis siap eksplorasi.

### Ditunda (Out of Scope v1)
* Pengujian prototipe Figma / Adobe XD.
* Rekaman video webcam, audio suara (*think-aloud*), atau *screen capture* MP4.
* Kolaborasi multi-anggota dalam satu workspace (RBAC / Team Invite).
* Panel rekrutmen responden berbayar.
* Ringkasan analitik berbasis AI / LLM eksternal.

---

## 3. Alur Pengguna Utama (User Flows)

### A. Alur Peneliti (Setup Cepat via Stepper & Live Preview)
1. **Login / Register** -> buat studi dari **Kosong** atau **Template Evaluasi Web + SUS (3 Task)** -> isi judul, *Base URL*, dan opsional `maxRespondents`.
2. **Step 1 — Setup & Pasang:** Pilih tab **HTML / Vite** atau **Next.js** -> salin snippet -> klik **Verifikasi** (Stepper 1 otomatis berubah `✓`). Buka accordion opsional (*Profil Responden*, *Akun Demo*) hanya jika dibutuhkan.
3. **Step 2 — Task (dengan Split-Screen Live Preview):** Isi **Judul Task**, **Konteks Awal**, **Instruksi Tugas**, dan **Petunjuk** sambil langsung melihat hasil tampilannya di simulasi Mission Bar sebelah kanan. Pilih target sukses (dan selector *Strict Guard* bila perlu) memakai **Visual Element Picker**.
4. **Step 3 — SUS:** Pastikan preset **SUS 10 Butir** aktif (default ON), tambah pertanyaan kustom jika perlu.
5. **Step 4 — Sebar & Publish:** Coba alur lewat **Preview** -> klik **Publish** (*Pre-Flight Check*) -> sebar lewat **Link / QR Code / Pesan WA**.

### B. Alur Responden (Pengerjaan Tes)
1. Membuka `/t/{shortCode}` -> mengisi profil singkat (bila aktif) -> klik **Mulai Tes** -> masuk ke `startUrl`.
2. *Floating Mission Bar* muncul terbuka (di HP tampil sebagai *compact bottom sheet*):
   * Blok **Konteks Awal** (bila diisi) **otomatis terbuka default** di bagian atas, dapat ditutup/dibuka kapan saja lewat `Tutup ▲ / Buka ▼`.
   * Di bawahnya tampil **Tugas Utama**, tombol bantu (**Akun Demo**, **Petunjuk**), dan tombol **pindah sudut (`↙/↘`)** di header.
   * Jika **Guardrail** aktif: salah pencet dicegat + muncul petunjuk; friksi tinggi memicu petunjuk otomatis; keluar jalur memunculkan tombol **"↩ Kembali"**.
3. Saat kondisi sukses tercapai: timer & counter berhenti seketika, muncul **micro-feedback centang hijau (~500 ms)**, lalu modal SEQ + feedback kualitatif -> lanjut task berikutnya -> **Kuesioner SUS (10 butir, progress bar `x/10`)** -> *Thank You Screen*.

### C. Alur Analisis & Pelaporan (Dashboard Hasil)
1. **Overview:** Ringkasan Narasi Otomatis, 4 KPI, progres kuota responden, dan funnel per task.
2. **Tabel Task:** Pemilih task ber-badge isu (`Task 2 · 3 isu`), Ringkasan Task Issue, Tabel Kuantitatif (sticky `Responden` + micro-bar waktu), dan Tabel Kualitatif & Task Issue (auto-flag + inline auto-grow catatan peneliti).
3. **SUS & Profil:** Tabel Skor Mentah SUS, Tabel Perhitungan SUS (tint warna skor), dan Tabel Profil Responden.
4. **Heatmap, Replay, Cetak PDF, & Ekspor:** Heatmap, Session Replay (`Space` Play/Pause + timeline markers), Print PDF (`/report-print`), Copy Tabel, CSV, & Excel `.xlsx`.

---

## 4. Kebutuhan Fungsional (Functional Requirements)

| ID | Modul | Deskripsi Kebutuhan |
| :--- | :--- | :--- |
| **FR-01** | Auth & Multi-Tenant | Register, login, logout, dan isolasi penuh data per akun peneliti. |
| **FR-02** | Study Lifecycle, Template, Duplicate, & Quota | CRUD Study (`draft`, `active`, `paused`, `closed`), preset **Template Evaluasi Web + SUS (3 Task)**, **Duplicate Study**, **Pre-Flight Check**, serta batas `maxRespondents` dengan auto-close. |
| **FR-03** | Pre-Test Profile & Demo Account | Hingga 5 field profil responden di Welcome Screen dan kartu *Info Akun Demo* (copy 1-klik di Mission Bar). |
| **FR-04** | Mission, Context, Live Preview, Hint, Guardrail, & Picker | Stepper 4 langkah, split-screen *Live Preview* Mission Bar, reorder task, **Konteks Awal (`contextText`)**, `hintText`, 6 kondisi sukses, **3 Mode Guardrail**, **Visual Element Picker**, SEQ & feedback teks, serta preset SUS 10 butir. |
| **FR-05** | Preview / Dry Run & Delete Session | Menjalankan sesi *Preview* (terisolasi dari laporan & kuota) serta menghapus sesi individu dari dashboard. |
| **FR-06** | Framework Snippets & Distribution Kit | Tab instalasi **HTML / Vite** & **Next.js App Router**, verifikasi tracker, **QR Code Instan** (modal + PNG), dan tombol **Salin Undangan WA**. |
| **FR-07** | Isolated Mission UI & Persistent Task Context | Shadow DOM UI untuk Mission Bar dengan **Konteks Awal** (default terbuka, tombol buka/tutup independen), tombol pindah sudut `↙/↘`, adaptif mobile *bottom sheet*, micro-feedback centang hijau (~500 ms), tombol Hint, toast/callout Guardrail, tombol *"↩ Kembali"*, kartu Akun Demo, banner Mode Preview, modal pasca-task, dan overlay Visual Picker. |
| **FR-08** | Guardrail Interception & Auto-Hint Engine | Mencegat klik salah pada *Strict Guard*, mendeteksi *Smart Friction Auto-Hint*, dan mendeteksi *Off-Path URL Guard* dengan cooldown. |
| **FR-09** | Route, Visibility, & Click Capture | Deteksi navigasi MPA/SPA, `element_visible` (`MutationObserver`), pencatatan klik, *Wrong Click*, *Rage Click*, & *Dead Click*, batching + `navigator.sendBeacon`. |
| **FR-10** | Real-Time Hint Source Tracking | Merekam `usedHint`, `hintSource` (`manual`, `auto_strict_guard`, `auto_friction`, `auto_off_path`), dan `hintUsedAt` secara real-time. |
| **FR-11** | Session Replay Recording | Merekam mutasi DOM via `rrweb` dalam chunk terkompresi gzip dengan masking input sensitif. |
| **FR-12** | Report Tables & Rule-Based Narrative | Menghasilkan Ringkasan Narasi Otomatis, Tabel Profil Responden, Tabel Kuantitatif per Task, Tabel Kualitatif & Task Issue per Task, Tabel Skor Mentah SUS, dan Tabel Perhitungan SUS. |
| **FR-13** | Heatmap & Replay Viewer | Heatmap Canvas + DOM snapshot/upload manual, serta `rrweb-player` dengan *timeline markers* & shortcut `Space`. |
| **FR-14** | Print PDF, Copy Table, CSV, & Excel (`.xlsx`) | Halaman **Laporan Siap Cetak PDF** (`@media print`), salin tabel (TSV/HTML), ekspor `.csv`, dan ekspor workbook **`.xlsx` multi-sheet** dengan rumus Excel. |

---

## 5. Kebutuhan Non-Fungsional (Non-Functional Requirements)

* **NFR-01 (Zero Impact pada Non-Tester):** Loader `tracker.js` wajib di bawah **5 KB (gzip)** dan melakukan *lazy-load* `runner.js` atau `picker.js` hanya saat mode terkait aktif.
* **NFR-02 (Keamanan & CORS):** Endpoint `/api/public/*` memvalidasi `Origin` terhadap `target_origin` studi (plus `localhost` / `127.0.0.1`).
* **NFR-03 (Privasi Data):** Semua `input[type="password"]` dan elemen `[data-utest-mask]` disamarkan sebelum dikirim.
* **NFR-04 (Efisiensi Storage Replay):** Chunk `rrweb` dikompresi `gzip`, dibatasi **5 MB terkompresi** dan **30 menit** per sesi.
* **NFR-05 (Kualitas UI/UX & Low-Text):** Antarmuka wajib memakai desain monokrom tajam + warna semantik murni, menghindari teks berlebih (*wall of text*), menerapkan *progressive disclosure*, *skeleton loader*, *empty state* ringkas, dan responsif penuh Desktop & Mobile.
* **NFR-06 (Kemudahan Deploy):** Single-Container Docker dengan 6 variabel lingkungan standar.

---

## 6. Rumus Metrik Utama, Guardrail, SUS, & Narasi Otomatis

### A. Metrik Kuantitatif, Guardrail, & Task Issue per Task
* **Total Waktu (detik):** `round(duration_ms / 1000, 2)`
* **Jumlah Klik:** Total klik valid pada web target (termasuk `wrong_click_count`; klik dalam `#utest-root` dikecualikan)
* **Salah Klik (`wrong_click_count`):** Jumlah klik yang dicegat oleh Mode A (*Strict Guard*)
* **Nyasar Halaman (`off_path_count`):** Jumlah navigasi ke luar jalur pada Mode C (*Off-Path URL Guard*)
* **Rage Click:** ≥ 3 klik dalam rentang ≤ 1.000 ms pada radius ≤ 30 px (`rage_click_count`)
* **Dead Click:** Klik pada elemen non-interaktif (`dead_click_count`)
* **Sumber Petunjuk (`hint_source`):** `none` (Tidak), `manual` (Hint Manual), `auto_strict_guard` (Auto-Hint: Salah Klik), `auto_friction` (Auto-Hint: Friksi), `auto_off_path` (Auto-Hint: Nyasar URL)
* **Unassisted vs Assisted Success:** `Unassisted` (`status === 'success' && !used_hint`) vs `Assisted` (`status === 'success' && used_hint`).
* **Auto-Flag Task Issue (`buildAutoIssueFlags`):** `Hint Manual`, `Auto-Hint: Salah Klik`, `Auto-Hint: Friksi`, `Auto-Hint: Nyasar URL`, `Salah Klik (Nx)`, `Nyasar Halaman (Nx)`, `Rage Click (Nx)`, `Dead Click (Nx)` (jika ≥ 2), `Menyerah`, `Drop-off`, `Skor Kemudahan Rendah` (`seq_score <= 2`).

### B. Sistem Penilaian SUS (Brooke, 1996 & Skala Bangor et al.)
1. **10 Pernyataan Baku SUS (Skala 1 = Sangat Tidak Setuju s.d. 5 = Sangat Setuju):**
   * **Q1 (+):** Saya berpikir akan menggunakan sistem ini lagi.
   * **Q2 (-):** Saya merasa sistem ini rumit untuk digunakan.
   * **Q3 (+):** Saya merasa sistem ini mudah digunakan.
   * **Q4 (-):** Saya membutuhkan bantuan dari orang lain atau teknisi dalam menggunakan sistem ini.
   * **Q5 (+):** Saya merasa fitur-fitur sistem ini berjalan dengan semestinya.
   * **Q6 (-):** Saya merasa ada banyak hal yang tidak konsisten (tidak serasi) pada sistem ini.
   * **Q7 (+):** Saya merasa orang lain akan memahami cara menggunakan sistem ini dengan cepat.
   * **Q8 (-):** Saya merasa sistem ini membingungkan.
   * **Q9 (+):** Saya merasa tidak ada hambatan dalam menggunakan sistem ini.
   * **Q10 (-):** Saya perlu membiasakan diri terlebih dahulu sebelum menggunakan sistem ini.
2. **Konversi per Item:** Ganjil = `x - 1`; Genap = `5 - x` (0–4).
3. **Jumlah & Skor:** `Jumlah = sum(c1..c10)` (0–40), `Skor SUS = Jumlah * 2.5` (0–100).
4. **Interpretasi (Bangor et al.):**
   * **Acceptability:** `< 50` = *Not Acceptable*, `50 – 70` = *Marginal*, `> 70` = *Acceptable*.
   * **Grade:** `>= 80.3` = `A`, `68 – 80.2` = `B`, `51 – 67.9` = `C`, `25 – 50.9` = `D`, `< 25` = `F`.
   * **Adjective Rating:** `>= 85` = *Best Imaginable*, `73 – 84.9` = *Excellent*, `52 – 72.9` = *Good*, `39 – 51.9` = *OK*, `25 – 38.9` = *Poor*, `< 25` = *Worst Imaginable*.

### C. Aturan Ringkasan Narasi Otomatis (`generateNarrativeSummary`)
Fungsi deterministik di `packages/shared` menghasilkan 2–3 paragraf ringkas Bahasa Indonesia: (1) Ringkasan responden, *Completion Rate*, & skor SUS + interpretasi; (2) Task terbaik vs task dengan friksi tertinggi; (3) Prioritas perbaikan awal berbasis angka aktual.

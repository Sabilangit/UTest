# `06-UI-UX-SPEC.md` — UI/UX & Analytics Visualization Specification: UTest

## 1. Sistem Desain: Monokrom Tajam (ala Linear / Vercel) + Warna Semantik Murni

Agar UTest terasa seperti produk matang (bukan template dashboard AI generik) dan data masalah UX langsung terbaca dalam 2 detik:

### A. Palet Warna & Permukaan (Tailwind CSS)
* **Base & Surface:** Background utama `zinc-50` (`#FAFAFA`), permukaan kartu `white` (`#FFFFFF`) dengan border tipis `1px` (`zinc-200` / `#E4E4E7`), tanpa *drop shadow* tebal dan tanpa gradasi mencolok.
* **Aksi Utama (Chrome Netral):** Tombol primer **hitam pekat (`bg-zinc-900 text-white hover:bg-zinc-800`)**; tombol sekunder `bg-white border border-zinc-200 text-zinc-700 hover:bg-zinc-50`.
* **Warna Khusus Semantik Data:**
  * **Sukses / Unassisted / Active / Acceptable:** `emerald-700` teks / `emerald-50` latar / `emerald-200` border.
  * **Petunjuk (Manual/Auto) / Menyerah / Marginal:** `amber-700` teks / `amber-50` latar / `amber-200` border.
  * **Salah Klik / Rage Click / Drop-off / Not Acceptable:** `rose-700` teks / `rose-50` latar / `rose-200` border.
  * **Mode Preview (khusus dry-run):** `violet-700` / `violet-50`.
* **Logo & Tipografi:**
  * **Logo `UTestLogo`:** Ikon SVG geometris datar simpel (`20x20`, monokrom `#18181B`) + wordmark `UTest` (`font-semibold tracking-tight`).
  * Sans-serif bersih (`Inter` / system sans) untuk UI; monospace + wajib **`tabular-nums`** untuk semua angka detik, jumlah klik, persentase, skor SUS, URL, CSS selector, dan snippet kode.

### B. Aturan Anti-Kebanyakan Teks (Low-Text & Progressive Disclosure)
* **Tombol:** Maksimal 1–3 kata (`Buat Study`, `Preview`, `Bagikan`, `Publish`, `Pilih di Web`, `Salin Tabel`).
* **Label Input:** Maksimal 1–4 kata (`URL Web Target`, `Konteks Awal`, `Instruksi Tugas`, `Petunjuk`).
* **Tanpa Paragraf Penjelas di Form:** Gunakan **placeholder konkret** (1 baris singkat) atau **`TooltipIcon` (`?`)** saat hover.
* **Progressive Disclosure:** Semua pengaturan opsional/lanjutan (*Profil Responden*, *Akun Demo*, *Teks Welcome & Penutup*, *Guardrail 3 Mode*, *Pertanyaan Kustom*) wajib terlipat default di dalam `CollapsibleSection` dengan badge status ringkas (`Aktif` / `Opsional`).

### C. Standar Polish Wajib (Anti-"AI Polosan")
* **Skeleton Loader:** Seluruh proses fetch data wajib memakai `Skeletons` berbentuk kartu/baris tabel asli (`animate-pulse bg-zinc-200/70 rounded`), **dilarang** menampilkan sekadar teks `"Loading..."`.
* **Empty State Ringkas:** Maksimal 1 ikon datar (`zinc-400`), 1 kalimat pendek (≤ 8 kata), dan 1 tombol CTA (`zinc-900`).
* **Toast Feedback Konsisten:** Notifikasi singkat di pojok kanan bawah (`ToastProvider`) untuk setiap aksi simpan, salin, verifikasi, duplikat, dan hapus.
* **Keyboard Shortcut:** Mendukung `Space` untuk Play/Pause pada halaman **Session Replay** (ketika fokus tidak berada di input/textarea).

---

## 2. Peta Halaman (Client-Side Routes)

| Route | Akses | Fungsi Utama |
| :--- | :--- | :--- |
| `/login` | Publik | Login peneliti (kartu tunggal minimalis di tengah) |
| `/register` | Publik | Registrasi peneliti |
| `/` atau `/studies` | Auth | Daftar studi + modal **Buat Study** (pilih Template) + aksi cepat |
| `/studies/:id/edit` | Auth | Study Builder dengan **Stepper 4 Langkah** + **Live Preview Mission Bar** |
| `/studies/:id/analytics` | Auth | Dashboard Hasil (Overview + Narasi, **Tabel Task**, **SUS & Profil**, Heatmap, Replay) |
| `/studies/:id/report-print` | Auth | **Halaman Laporan Siap Cetak / Save as PDF** (`@media print`) |
| `/studies/:id/sessions/:sessionId` | Auth | Pemutar Session Replay (`Space` Play/Pause) + timeline markers + catatan & Hapus Sesi |
| `/t/:shortCode` | Publik | Welcome Screen ringkas (Nama + Profil) & tombol **Mulai Tes** |
| `/t/:shortCode/survey` | Publik | Form **Kuesioner SUS (10 butir)** anti-capek + pertanyaan kustom opsional |
| `/t/:shortCode/thanks` | Publik | Thank You Screen ringkas |

---

## 3. Spesifikasi Halaman Utama

### A. Study List & Modal Buat Study (`/studies`)
* **Modal Buat Study:** 2 kartu pilihan (`Template Web + SUS (3 Task)` | `Kosong`), 3 input singkat (`Judul`, `URL Web Target`, `Batas Responden`), tombol hitam `Buat`.
* **Kartu Studi:** Judul, badge status semantik, angka ringkas `tabular-nums` (`12/15 Responden • SUS 78.5`), dan tombol aksi ringkas (`Hasil`, `Edit`, `Bagikan`, `Duplikat`, `Hapus`).

### B. Study Builder (`/studies/:id/edit`) — Stepper Bernomor + Live Preview
* **Header Sticky Ringkas:** Judul studi, badge status, indikator auto-save halus (`Tersimpan` / `Belum disimpan`), tombol **`Preview`**, **`Bagikan`**, dan **`Publish`** (atau `Pause`).
* **Unsaved Changes Bar:** Bila ada perubahan yang belum disimpan, muncul bar mengambang ringkas di tepi bawah (`Ada perubahan • [Batal] [Simpan]`).
* **Stepper Progres Bernomor (menggantikan tab datar):**
  `1. Setup & Pasang` *(otomatis centang hijau `✓` bila `verifiedAt` terisi)* → `2. Task (N)` → `3. SUS` → `4. Sebar`

1. **Step 1 — Setup & Pasang:**
   * *Terbuka default:* `Judul`, `URL Web Target`, `Batas Responden`, **Kartu Pasang Tracker** (Tab `HTML / Vite` | `Next.js`, tombol `Salin` & `Verifikasi`).
   * *Terlipat default (`CollapsibleSection`):* `Profil Responden`, `Akun Demo`, `Teks Welcome & Penutup`, `Opsi Rekaman`.
2. **Step 2 — Task (Split-Screen Desktop `60% Kiri : 40% Kanan`):**
   * **Kolom Kiri (60% — Form Ringkas):** Daftar task (reorder), `Judul Task`, **`Konteks Awal`** (2 baris), `Instruksi Tugas` (2 baris), `Petunjuk (Opsional)`, `URL Mulai`, `Kondisi Sukses` (6 mode) + tombol **`🎯 Pilih di Web`**, serta accordion terlipat **`🛡️ Guardrail & Auto-Hint`** (Mode A/B/C + `🎯 Pilih di Web`) dan **`Pasca-Task (SEQ & Feedback)`**.
   * **Kolom Kanan (40% — Sticky `MissionBarPreview`):** Simulasi *live* interaktif *Floating Mission Bar* dari task yang sedang dipilih/diedit. Perubahan pada **Konteks Awal**, **Instruksi**, **Petunjuk**, dan **Akun Demo** langsung tampak *real-time*; peneliti dapat mengklik tombol `Tutup ▲ / Buka ▼` Konteks Awal, `💡 Petunjuk`, dan `🔑 Akun Demo` langsung di preview (di mobile/layar `< 1024px`, tampil lewat tombol toggle *"Lihat Preview"*).
3. **Step 3 — SUS & Survei:** Toggle **SUS 10 Butir** (aktif default; daftar 10 pernyataan di dalam accordion terlipat) + `CollapsibleSection` `Pertanyaan Tambahan`.
4. **Step 4 — Sebar & Publikasi:** Menampilkan kartu status kesiapan (*Pre-Flight Checklist* inline), tombol **`Publish`** / **`Pause`**, Shareable Link + `Salin`, **QR Code Instan** (`Perbesar` / `Unduh PNG`), dan tombol **`Salin Undangan WA`**. (Aksi *Share Kit* dan *Pre-Flight Modal* juga tetap dapat diakses langsung dari tombol header di semua langkah).

---

### C. Study Analytics (`/studies/:id/analytics`) — Scannable dalam 2 Detik
Header ringkas: **`Cetak PDF`**, **`Excel (.xlsx)`**, **`CSV ▾`**, **`Bagikan`**, dan **`Edit`**.

#### Tab 1 — Overview
* **Kartu Ringkasan Narasi Otomatis:** 2–3 paragraf padat + tombol `Salin`.
* **4 KPI Cards:** `Responden` (`12/15`), `Completion Rate`, `Rata-rata Durasi`, `Skor SUS` (`78.5 • B • Good`).
* **Funnel per Task:** Stacked bar (`Sukses Murni`, `Sukses + Petunjuk`, `Menyerah`, `Drop-off`).

#### Tab 2 — Tabel Task (Kuantitatif, Kualitatif, & Task Issue)
* **Pemilih Task dengan Badge Isu:** Pill berformat `Semua` | `Task 1` | `Task 2 · 3 isu` | `Task 3` (badge amber/rose otomatis muncul jika `issueFlaggedCount > 0`).
* **Strip Ringkasan Task Issue:** 6 angka kompak (`Sukses Murni`, `Hint Manual`, `Auto-Hint`, `Salah Klik/Nyasar`, `Rage/Dead Click`, `Gagal`).
* **Tabel Kuantitatif (Task N)** (+ `Salin Tabel` & `CSV`):
  * **Sticky Kolom Kiri:** Kolom `Responden` (`sticky left-0 z-10 bg-white border-r border-zinc-200`) terkunci saat scroll horizontal.
  * **Micro-Bar Waktu:** Latar sel `Waktu (dtk)` menampilkan batang progres super tipis (`bg-zinc-100`) proporsional terhadap `maxDurationSec` agar responden terlama langsung terbaca.
  * Kolom: `Responden` | `Waktu (dtk)` | `Klik` | `Salah Klik` | `Rage / Dead` | `Petunjuk` | `Status` | `Success Rate` (pill hijau `100%` / merah `0%`) + baris `Rata-rata / Total`.
* **Tabel Kualitatif & Task Issue (Task N)** (+ toggle `Hanya Bermasalah`, `Salin Tabel`, `CSV`):
  * **Sticky Kolom Kiri (`Responden`).**
  * **Auto-Grow Catatan Peneliti:** Kolom `Catatan Peneliti` tampil ringkas 1 baris secara default agar tinggi tabel seragam, dan melebar mulus otomatis saat diklik/fokus.
  * Kolom: `Responden` | `Status` | `Petunjuk` | `SEQ` | `Feedback Responden` | `Task Issue` (auto-flag badges + inline input) | `Catatan Peneliti` | `▶ Replay`.

#### Tab 3 — SUS & Profil
1. **Kartu Skor SUS** (Skor Akhir, Grade A–F, Adjective, Acceptability).
2. **Tabel Skor Mentah SUS (`Q1–Q10`)** + sticky `Responden` + baris `Rata-rata` (`Salin Tabel`, `CSV`, toggle `Lihat Q1–Q10`).
3. **Tabel Perhitungan SUS (`x-1` / `5-x`, `Jumlah`, `Skor ×2.5`, `Kategori`)** + sticky `Responden` + **tint warna lembut pada sel `Skor SUS`** (`bg-emerald-50 text-emerald-700` jika `>= 68`, `bg-amber-50 text-amber-700` jika `50–67.9`, `bg-rose-50 text-rose-700` jika `< 50`) + baris `Rata-rata`.
4. **Tabel Profil Responden** (`Responden`, `Nama`, `Perangkat`, field profil, `Status`).

#### Tab 4 — Heatmap & Tab 5 — Session Replay
* Heatmap Canvas + filter ringkas (`URL`, `Viewport`, `Task`, toggle `Salah/Rage/Dead Click`, `Upload Gambar`).
* Daftar Sesi (`Putar`, `Hapus`) + Replay Viewer (`Space` untuk Play/Pause, timeline markers berwarna: `Mulai`, `💡 Petunjuk`, `⛔ Salah Klik`, `↩ Nyasar`, `⚡ Rage Click`, `Selesai`).

---

### D. Halaman Responden (SUS Anti-Capek) & Print PDF
* **Welcome (`/t/:shortCode`):** Layout 1 kolom bersih (`max-w-lg`), minim teks, tombol hitam besar `Mulai Tes`.
* **Kuesioner SUS (`/t/:shortCode/survey`):**
  * Sticky progress bar tipis di atas halaman (`3 / 10 terjawab`).
  * Efek sorot lembut (*active card highlight*) pada pernyataan yang sedang diisi.
  * Tombol pilihan angka `1–5` besar (`min-h-[44px]`, nyaman di-tap di HP) dengan label ekstrem jelas di ujung kiri (*Sangat Tidak Setuju*) dan kanan (*Sangat Setuju*).
* **Print PDF (`/studies/:id/report-print`):** Toolbar atas non-cetak (`Kembali` + `Cetak / Simpan PDF`) dan dokumen cetak formal berlatar putih bersih.

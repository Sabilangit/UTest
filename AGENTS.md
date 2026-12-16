# AGENTS.md — Pedoman Kerja AI Coding Agent: UTest

Kamu sedang membangun **UTest**, platform *unmoderated web usability testing* berbasis **Full TypeScript Monorepo** (`pnpm workspaces`) dengan deployment **Single-Container Docker**.

## 1. Sumber Kebenaran (Baca Sebelum Menulis Kode)
Seluruh spesifikasi arsitektur, database, API, SDK, UI, dan rencana milestone berada di folder `docs/`:
1. `docs/01-PRD.md` — Ruang lingkup MVP, Prinsip UI Ringkas (Low-Text), panel **Konteks Awal Task** (selalu ada, buka/tutup, default terbuka), fitur kemudahan pakai, **Smart Guardrail & Auto-Hint (3 Mode)**, rumus metrik, SUS, & Rage/Dead/Wrong Click.
2. `docs/02-ARCHITECTURE.md` — Tech stack, struktur folder monorepo, tri-bundle SDK (`tracker.js`, `runner.js`, `picker.js`), arsitektur `guardrail.ts`, strategi CORS/Shadow DOM, single-container `.env`.
3. `docs/03-DATABASE-SCHEMA.md` — Skema 10 tabel PostgreSQL (Drizzle ORM), enum (`hint_source`, dll.), `contextText`, `guardrailConfig`, `wrongClickCount`, `offPathCount`, `isWrongClick`, index, aturan multi-tenancy, & preview isolation.
4. `docs/04-API-CONTRACT.md` — Kontrak lengkap seluruh endpoint REST, Visual Picker session, ingestion (`sendBeacon`), `mission-hint` dengan `source`, report tables + narasi otomatis, Excel/CSV export.
5. `docs/05-TRACKER-SDK-SPEC.md` — Spesifikasi `tracker.js` (< 5 KB gzip), `runner.js` (Shadow DOM Mission Bar monokrom tajam dengan panel **Konteks Awal** default terbuka, tombol pindah sudut `↙/↘`, adaptif mobile bottom sheet, micro-feedback centang hijau ~500 ms, Hint, Akun Demo, `element_visible`, **3 Mode Guardrail**, Rage/Dead Click, `rrweb`), dan `picker.js` (Visual Element Picker).
6. `docs/06-UI-UX-SPEC.md` — **Sistem Desain Monokrom Tajam (ala Linear/Vercel) + Warna Semantik Murni**, Aturan Anti-Kebanyakan Teks, Stepper Bernomor + Split-Screen *Live Preview* Mission Bar, Tabel Scannable (Sticky kolom Responden, micro-bar waktu, tint SUS, auto-grow catatan), SUS Anti-Capek, serta standar polish (Skeleton Loader, Empty State, Toast, Shortcut `Space`).
7. `docs/07-IMPLEMENTATION-PLAN.md` — 6 Milestone bertahap, spesifikasi `examples/demo-target/`, `pnpm seed:demo`, Dockerfile, dan kriteria lulus verifikasi.

## 2. Aturan Ketat (Wajib Dipatuhi)
* **Jangan ubah kontrak sembarangan:** Ikuti nama tabel, kolom, enum, path endpoint, dan struktur JSON pada `docs/03` dan `docs/04` secara persis.
* **Sistem Visual Monokrom Tajam & Anti-"AI Polosan" (Wajib):**
  * Base: `zinc-50` (`#FAFAFA`), surface kartu: `white` dengan border tipis `1px` (`zinc-200` / `#E4E4E7`), tanpa *drop shadow* tebal atau gradasi mencolok.
  * Tombol primer: **hitam pekat (`zinc-900`, hover `zinc-800`)** teks putih (JANGAN pakai warna biru/indigo mencolok untuk chrome UI).
  * Gunakan warna (`emerald`, `amber`, `rose`) **hanya** untuk status semantik data agar masalah UX langsung menonjol, serta `violet` khusus untuk banner Mode Preview.
  * Wajib `tabular-nums` pada seluruh angka tabel/metrik, *Skeleton Loader* berbentuk kerangka asli (bukan teks `"Loading..."`), *Empty State* ringkas (1 ikon + 1 kalimat + 1 CTA), dan *Toast* konsisten.
* **UI Ringkas & Anti-Kebanyakan Teks (Wajib):**
  * Label input maksimal 1–4 kata, tombol maksimal 1–3 kata.
  * Dilarang menulis paragraf petunjuk panjang di halaman dashboard/form — gunakan placeholder singkat atau ikon tooltip (`?`) saat hover.
  * Terapkan **Progressive Disclosure**: semua pengaturan opsional/lanjutan (*Profil Responden*, *Akun Demo*, *Guardrail 3 Mode*, *Pesan Welcome/Thank You*, *Pertanyaan Kustom*) wajib tampil dalam keadaan **terlipat (collapsed accordion)** secara default dengan badge ringkas (`Aktif` / `Opsional`).
* **Panel Konteks Awal Task & UX Sopan (Wajib di Runner):**
  * Setiap task yang memiliki `contextText` wajib menampilkan blok **"Konteks Awal"** (latar `#F8FAFC` + garis aksen kiri `3px`) yang selalu tersedia di bagian atas Floating Mission Bar, memiliki tombol buka/tutup independen, dan **terbuka secara default** saat task dimulai.
  * Sediakan tombol pindah sudut 1-klik (`↙/↘`), mode *compact bottom sheet* untuk layar mobile (`< 640px`), dan *micro-feedback* centang hijau (~500 ms) saat task sukses sebelum modal SEQ tampil.
* **Kerjakan 1 Milestone dalam 1 waktu:** Eksekusi berurutan dari Milestone 1 hingga Milestone 6 sesuai `docs/07-IMPLEMENTATION-PLAN.md`. Jangan lompat ke Milestone berikutnya sebelum seluruh kriteria verifikasi lulus dan disetujui pengguna.
* **Single-Container Env Only:** Gunakan hanya 6 variabel lingkungan berikut: `PORT`, `NODE_ENV`, `APP_URL`, `DATABASE_URL`, `JWT_SECRET`, `MAX_REPLAY_BYTES_PER_SESSION`. Flag `Secure` pada cookie auth wajib diturunkan otomatis dari `APP_URL.startsWith('https://')`.
* **Isolasi Tenant & Data Preview:**
  * Semua endpoint `/api/studies/*` wajib memverifikasi `studies.userId === currentUser.id`.
  * Semua sesi dengan `isPreview === true` wajib dikecualikan dari `participantSeq` (`NULL`), hitungan `maxRespondents`, Analytics, Tabel Laporan, Heatmap, CSV, dan Excel.
* **Integritas Data Guardrail & Hint:**
  * Setiap klik yang dicegat oleh *Strict Guard* wajib tetap tercatat di `click_events` (`isWrongClick = true`) dan `mission_results.wrongClickCount`.
  * Baik petunjuk manual (`manual`) maupun petunjuk otomatis (`auto_strict_guard`, `auto_friction`, `auto_off_path`) wajib menandai `usedHint = true` sehingga keberhasilan task tetap dihitung sebagai **Assisted Success** (bukan *Unassisted Success*).
* **Tracker Zero Overhead:** `tracker.js` wajib < 5 KB gzip, tanpa dependensi eksternal, dan langsung *return* (< 2 ms) jika tidak ada `?utest_verify=1`, `?utest_picker=1`, `?utest_session=...`, atau `sessionStorage.__utest_session`.
* **Isolasi UI Web Target:** Seluruh UI `runner.js` dan `picker.js` berada dalam Shadow DOM (`#utest-root` / `#utest-picker-root`) dengan `rrweb` `blockSelector: '#utest-root'`. Klik di dalam `#utest-root` (termasuk tombol buka/tutup Konteks Awal & pindah sudut) tidak boleh masuk `click_events` atau `missionClickCount`.
* **Rule-Based Only (No External AI API):** Ringkasan Narasi Otomatis wajib deterministik murni di `packages/shared/src/utils/narrative.ts`, tanpa memanggil LLM atau API eksternal.
* **Hindari Scope Creep:** Jangan menambahkan fitur di luar MVP `docs/01-PRD.md`.

## 3. Gerbang Verifikasi Wajib Tiap Akhir Milestone
Sebelum melaporkan penyelesaian Milestone ke pengguna, selalu jalankan dan pastikan lulus:
1. `pnpm -r typecheck` (nol error TypeScript di seluruh workspace).
2. `pnpm -r build` (khusus Milestone 3 ke atas, pastikan `tracker.js` < 5 KB gzip).
3. Verifikasi fungsional sesuai daftar **Kriteria Verifikasi** pada Milestone terkait di `docs/07-IMPLEMENTATION-PLAN.md` (termasuk pengujian menggunakan `examples/demo-target/` dan `pnpm seed:demo`).

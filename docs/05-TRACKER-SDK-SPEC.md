# `05-TRACKER-SDK-SPEC.md` — Client Tracker SDK Specification: UTest

## 1. Tujuan & Strategi Tri-Bundle

Folder `packages/tracker` menghasilkan **tiga file JavaScript mandiri (IIFE)** via `esbuild` ke `apps/api/public/sdk/`:
1. **`tracker.js` (Loader — < 5 KB gzip):** Tanpa dependensi eksternal; *early exit* (< 2 ms) bagi pengunjung biasa.
2. **`runner.js` (Test Runtime — Lazy-loaded saat sesi tes/preview):** Shadow DOM Mission Bar bergaya monokrom tajam (dengan blok **Konteks Awal** persisten default terbuka, tombol pindah sudut `↙/↘`, adaptif mobile bottom sheet, micro-feedback centang hijau ~500 ms, Hint, Toast Guardrail, Banner Off-Path, Akun Demo, Preview Banner), `RouteWatcher`, `ElementVisibilityWatcher`, **`GuardrailEngine` (3 Mode)**, `ClickTracker` (Wrong/Rage/Dead Click), `BeaconQueue`, dan `rrweb`.
3. **`picker.js` (Visual Element Picker — Lazy-loaded saat `?utest_picker=1`):** Overlay highlight elemen (Shadow DOM `#utest-picker-root`) + generator CSS selector stabil untuk target sukses maupun selector *Strict Guard*.

---

## 2. Alur Eksekusi `loader.ts` (`tracker.js`)

1. Ambil `data-study-id` dari `document.currentScript` dan turunkan `apiOrigin = new URL(scriptEl.src).origin`.
2. **Prioritas 1 (`?utest_verify=1`):** Kirim `POST ${apiOrigin}/api/public/verify`, tampilkan toast singkat ("UTest terhubung!"), lalu berhenti.
3. **Prioritas 2 (`?utest_picker=1` atau `sessionStorage.__utest_picker_token`):** Simpan token, bersihkan URL via `history.replaceState`, lalu muat `picker.js` dan berhenti.
4. **Prioritas 3 (`?utest_session=...` atau `sessionStorage.__utest_session`):** Simpan token (+ `__utest_preview` jika ada), bersihkan URL via `history.replaceState`, cegah double-load dengan `window.__UTEST_LOADED__`, lalu muat `runner.js`.
5. **Early Exit:** Jika tak satu pun aktif -> **return segera (< 2 ms)**.

---

## 3. Spesifikasi `picker.ts` (`picker.js` — Visual Element Picker)

* Mount `<div id="utest-picker-root"></div>` di `document.documentElement` (Shadow DOM, `z-index: 2147483647`).
* Toolbar atas ringkas monokrom (`#18181B` teks putih): toggle **`🎯 Pilih`** <-> **`🧭 Navigasi`**, pratinjau selector monospace, tombol **"Pakai URL Ini"**, dan **"Tutup"**.
* Saat klik elemen di mode Pilih (`capture: true`, `preventDefault()`, `stopPropagation()`): jalankan `generateStableSelector(el)` (`[data-testid]` -> `#id` unik -> `tag[name]`/`[aria-label]` -> jalur pendek), tampilkan konfirmasi dengan tombol **"Kirim ke UTest"** (`POST ${apiOrigin}/api/public/picker/select`) + **"Salin"**.

---

## 4. Spesifikasi UI Shadow DOM "Sopan" & Panel Konteks Awal (`ui/mission-bar.ts`)

Dirender di `<div id="utest-root">` pada `document.documentElement` (`attachShadow({ mode: 'open' })`, `z-index: 2147483647`) bergaya **Monokrom Tajam** (`#FFFFFF` surface, `#E4E4E7` border 1px, `#18181B` tombol primer, radius `12px`, shadow super halus `0 8px 24px rgba(0,0,0,0.08)`):

* **Banner Mode Preview (jika `isPreview === true`):** Strip violet tipis *"MODE PREVIEW"* + tombol *Keluar*.
* **Toast Guardrail (Mode A):** Muncul 3 detik di atas kartu Mission Bar saat klik salah dicegat (*"⚠ Ups, bukan tombol ini..."*).
* **Floating Mission Bar — Desktop (`>= 640px`):**
  * Posisi default sudut kanan bawah (`bottom: 20px; right: 20px; width: 350px`).
  * **Bebas Geser (Free-Drag) dengan Grip `⋮⋮`:** Header panel penuh maupun **Compact Instruction Strip** memiliki ikon grip `⋮⋮` dan mendukung drag bebas 1:1 via Pointer Events (`setPointerCapture` + `transform` GPU). Saat dilepas dekat tepi viewport (`<= 20px`), menempel rapi ke margin `12px` (*soft magnetic edge snap*); posisi relatif disimpan di `sessionStorage.__utest_panel_pos` lintas reload/task dan otomatis di-clamp/re-anchor saat panel buka-tutup atau viewport berubah ukuran. Double-click header mengembalikan ke posisi default.
  * **Tombol Pindah 4 Sudut 1-Klik (`↙/↖/↗/↘`):** Di header bar (bersebelahan dengan tombol ringkaskan `—`), 1 klik memutar posisi di antara 4 sudut (`bottom-right` → `bottom-left` → `top-left` → `top-right`, tersimpan di `sessionStorage.__utest_dock_corner`).
  * **Mode Ringkas Tapi Instruksi Terbaca (Compact Instruction Strip):** Tombol `—` mengecilkan panel menjadi strip tipis 1 baris (`[ ⋮⋮ | Task 1/3 | ringkasan instruksi... | 💡 | ⌃/⌄ ]`) yang tetap dapat digeser bebas, memiliki akses cepat tombol Petunjuk bila aktif, dan terbuka kembali secara otomatis saat task baru dimulai, guardrail/auto-hint terpicu, atau task selesai.
* **Adaptif Mobile (`< 640px`):**
  * Menggunakan media query internal di Shadow DOM: panel penuh menempel rapi sebagai compact sheet di **atas** layar secara default (`mobile-top`, jauh dari bilah navigasi OS dan keyboard; dapat ditukar ke bawah lewat tombol `↑/↓` atau geser vertikal header) dan **tetap terbuka** saat responden mengetuk halaman atau mengisi input sampai responden menekan `—`. Mode ringkas tampil sebagai strip 1 baris mengambang yang bisa digeser bebas secara vertikal dengan *soft edge snap* atas/bawah.
* **Struktur Hirarki Visual di Dalam Panel:**
  1. **Header Ringkas:** Ikon grip `⋮⋮` + Badge `Task 1/3` (`#F4F4F5` teks `#3F3F46`) + Judul Task + tombol ikon **🔑 Akun Demo** (bila aktif) + tombol **4 sudut (`↙/↖/↗/↘`)** (desktop) / **`↑/↓`** (mobile) + tombol **`—`**.
  2. **Blok Konteks Awal Task (Selalu Tersedia, Default Terbuka):**
     * Tampil selama `mission.contextText.trim().length > 0`. Mendukung format `**tebal**`, daftar poin (`-` / `1.`), dan chip salin `` `teks` ``.
     * **Visual Terbedakan:** Latar abu lembut (`#F8FAFC`), garis aksen kiri tipis (`3px solid #D4D4D8`), padding ringkas (`8px 10px`), radius `6px`.
     * **Header Blok:** Label kecil **`Konteks Awal`** (`#52525B`, uppercase `11px` tracking-wide) + tombol toggle **`Tutup ▲` / `Buka ▼`**.
     * **Default & Persistensi:** **Default `isContextOpen = true` (terbuka)** setiap kali task baru dimulai; status buka/tutup per `missionId` tersimpan di `sessionStorage` lintas reload MPA dan otomatis kembali terbuka saat pindah ke task berikutnya.
  3. **Blok Tugas Utama:** Latar putih bersih (`#FFFFFF`), teks `mission.instruction` berukuran `13.5px` warna pekat (`#18181B`), mendukung format `**tebal**`, poin pendek (`-` / `1.`), dan chip salin `` `teks` `` agar mata langsung membedakan konteks vs aksi utama.
  4. **Banner Off-Path (Mode C — saat keluar jalur):** Strip amber (`#FFFBEB` border `#FDE68A`) bertuliskan *"Di luar halaman tugas"* + tombol **"↩ Kembali"**.
  5. **Area Petunjuk (bila `mission.hintText` terisi atau dipicu Guardrail):** Tombol sekunder **`💡 Petunjuk`**; setelah dibuka menampilkan callout kuning lembut (`#FEFCE8` border `#FEF08A`) berisi `mission.hintText` (+ badge *"Otomatis"* bila dipicu Guardrail) serta **langsung menyalakan Visual Spotlight Hint** berupa lingkaran/kotak sorot + **panah penunjuk animasi** + **callout fungsi/petunjuk singkat** mengarah ke checkpoint aktif atau elemen target (1-klik langsung nyala, disertai tombol *"Sorot Ulang"*).
  6. **Baris Aksi Bawah:** Tombol primer hitam (`#18181B`) **"Selesai"** (khusus `manual`) dan tombol teks sekunder **"Lewati"** (konfirmasi 1 klik lagi *"Yakin lewati?"*).
* **Micro-Feedback Sukses (~500 ms):**
  * Tepat saat kondisi sukses task terpenuhi: hentikan timer & counter klik seketika, tampilkan overlay/state singkat **`✓ Task Selesai!`** berwarna hijau (`#ECFDF5` teks `#059669`) pada Mission Bar selama **500 ms** sebelum membuka `POST_MISSION_MODAL` (atau lanjut ke task berikutnya), sehingga responden langsung mendapat konfirmasi visual bahwa aksinya berhasil.
* **Filter Klik Wajib:** Seluruh klik di dalam `#utest-root` (termasuk toggle **Konteks Awal**, pindah sudut `↙/↘`, **Petunjuk**, dan **Akun Demo**) tidak boleh menambah `missionClickCount` maupun masuk ke `click_events`.

---

## 5. Spesifikasi Smart Guardrail & Auto-Hint (`modules/guardrail.ts`)

Berjalan terkoordinasi dengan `ClickTracker`, `RouteWatcher`, dan `MissionBar` saat `STATE === 'MISSION_ACTIVE'`:

* **Mode A — Block & Hint (*Strict Guard*):** Aktif jika `strictGuardEnabled === true`. Pasang listener `click` (`capture: true`) sebelum handler web target. Cek `blockedSelectors` (`block_list`) atau di luar `allowedSelectors` (`allow_list`, otomatis mengizinkan `mission.successValue` bila `element_click`). Bila dilanggar: `preventDefault()`, `stopPropagation()`, `stopImmediatePropagation()`; naikkan `missionWrongClicks` & `missionClickCount`; catat event klik berflag `isWrongClick: true`; buka Mission Bar + toast (cooldown 1.500 ms) + buka kotak petunjuk; kirim `mission-hint` (`source: 'auto_strict_guard'`).
* **Mode B — Smart Friction Auto-Hint:** Aktif jika `smartFrictionEnabled === true && !usedHint`. Jika *Rage Click* (`triggerOnRageClick`), atau `missionDeadClicks >= deadClickThreshold`, atau `missionClickCount >= maxClicksBeforeHint` -> buka Mission Bar + buka kotak petunjuk otomatis + kirim `mission-hint` (`source: 'auto_friction'`).
* **Mode C — Off-Path URL Guard:** Aktif jika `offPathGuardEnabled === true && allowedUrlPatterns.length > 0`. Jika URL di luar `startUrl`, target URL sukses, & `allowedUrlPatterns` -> naikkan `missionOffPathCount` (deduplikasi per URL), buka Mission Bar dengan animasi getar lembut + banner *"Di luar halaman tugas"* + tombol **"↩ Kembali"** + kotak petunjuk, kirim `mission-hint` (`source: 'auto_off_path'`).

---

## 6. State Machine `runner.ts`, Route/Visibility, Rage/Dead Click, & `rrweb`

* **BOOT -> INIT -> `MISSION_ACTIVE` -> (`SUCCESS_FEEDBACK_500MS`) -> `POST_MISSION_MODAL` -> `TRANSITION/COMPLETE`.**
* **Route Watcher:** Patch `history.pushState`/`replaceState` + `popstate` + `hashchange` + safety polling `500 ms`.
* **Element Visibility Watcher (`element_visible`):** `MutationObserver` (throttle `150 ms`) mengecek `display`, `visibility`, `opacity`, dan `getBoundingClientRect()`.
* **Rage Click:** ≥ 3 klik dalam ≤ 1.000 ms, radius ≤ 30 px (cooldown 1.500 ms).
* **Dead Click:** Klik di luar elemen interaktif (`a, button, input, select, textarea, label, summary, details, [role="button"], [role="link"], ...`, `cursor: pointer`, `html`/`body`) dan bukan klik yang dicegat *Strict Guard*.
* **`rrweb`:** `blockSelector: '#utest-root'`, `maskInputOptions: { password: true }`, `maskTextSelector: '[data-utest-mask]'`, chunk gzip tiap 5 detik / 50 event, berhenti bila > 30 menit / 5 MB / `isPreview`.
* **`sendBeacon`:** Flush sisa antrean klik pada `visibilitychange` (`hidden`) & `pagehide` (`Content-Type: text/plain`).

## Bukti preview web

Runner melaporkan kesiapan, path terakhir, pencapaian checkpoint dan outcome ke endpoint jejak. Snapshot mempunyai revisi per sesi dan tugas, disimpan saat reload dan dikirim kembali saat jaringan pulih atau dokumen ditutup. Path mengabaikan query dan fragmen. Matcher input hanya menghasilkan ID checkpoint dan waktu, sehingga isi input tidak masuk snapshot.

# UTest Live Research Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Membantu peneliti memvalidasi tugas, menemukan hambatan dengan bukti, mengukur hasil perbaikan, dan merekrut peserta yang sesuai.

**Architecture:** Pertahankan jalur sesi dan hasil tugas yang ada. Runner mengirim progres ringkas ke Hono, PostgreSQL menyimpan jejak per sesi dan tugas, lalu dashboard memakainya untuk verifikasi preview atau analisis peserta sesuai jenis sesi. Uji ulang memakai duplikasi studi dan pemetaan ID tugas.

**Tech Stack:** Node.js 22, pnpm 9, TypeScript, Zod, Hono, Drizzle, PostgreSQL, React, TanStack Query, rrweb, node:test.

**Spec:** [Roadmap dan target pilot](../../08-ROADMAP-UTEST.md) · [PRD](../../01-PRD.md) · [Milestone MVP](../../07-IMPLEMENTATION-PLAN.md) · [Aturan repo](../../../AGENTS.md)

## Global Constraints

- Rencana ini mengusulkan penambahan kontrak setelah MVP. Konfirmasi hasil verifikasi milestone 1–6 dan persetujuan sesuai AGENTS sebelum implementasi lanjutan. Kerjakan dan tinjau satu sprint pada satu waktu.
- Pertahankan satu container dan enam variabel `PORT`, `NODE_ENV`, `APP_URL`, `DATABASE_URL`, `JWT_SECRET`, `MAX_REPLAY_BYTES_PER_SESSION`. Flag Secure mengikuti `APP_URL.startsWith('https://')`.
- Validasi kepemilikan semua sumber dan tujuan di `/api/studies/*` melalui `getOwnedStudy`. Di endpoint peserta, turunkan studi dari sesi. Preview memiliki `participantSeq = NULL` dan terpisah dari hasil, kuota, heatmap, replay peserta, laporan dan ekspor.
- Pertahankan `tracker.js` < 5 KB gzip, tanpa dependensi eksternal, keluar < 2 ms saat tidak aktif. Perluasan berjalan di runner. Pertahankan isolasi Shadow DOM, `blockSelector: '#utest-root'`, klik UI di luar hitungan, Konteks Awal terbuka, tombol pindah sudut, bottom sheet < 640px dan centang sukses ~500 ms.
- Strict Guard mencatat `isWrongClick = true` dan `wrongClickCount`. Sumber `manual`, `auto_strict_guard`, `auto_friction` dan `auto_off_path` selalu menandai `usedHint = true`. Pertahankan narasi deterministik.
- Terapkan [spesifikasi UI](../../06-UI-UX-SPEC.md), label 1–4 kata, tombol 1–3 kata, opsi lanjutan terlipat, warna semantik, angka tabular, skeleton, keadaan kosong, toast, fokus keyboard dan tampilan ponsel.

## Review Focus

1. **S1.2** — Respons tersimpan tetapi jaringan putus. Pengulangan harus mengembalikan hasil yang sama tanpa melewati tugas berikutnya.
2. **S2.2** — Target berubah setelah preview. Dashboard meminta uji ulang hanya pada tugas terdampak.
3. **S3.1** — Peserta menutup tab, melewati langkah opsional, atau mengerjakan langkah bebas. Angka harus membedakan data parsial, urutan bebas dan kegagalan.
4. **S4.1** — Tugas diurutkan ulang atau dihapus. Perbandingan mengikuti ID dan menandai pasangan yang hilang.
5. **S6.1** — Dua permintaan memperebutkan slot terakhir, lalu sesi lama berusaha menyelesaikan survei setelah kedaluwarsa. Kapasitas harus tetap konsisten.

---

## Peta pekerjaan

Semua jalur relatif terhadap root repo. Nama tabel, endpoint dan tipe baru di bawah adalah rancangan untuk ditambahkan ke [skema](../../03-DATABASE-SCHEMA.md) dan [kontrak API](../../04-API-CONTRACT.md) bersama implementasi. Awali setiap perubahan basis data dengan `apps/api/src/db/schema.ts` dan berkas SQL di `apps/api/src/db/migrations/`, daftarkan di `meta/_journal.json` dengan nomor berikutnya. Uji peningkatan dari migrasi 0003 dan instalasi kosong. Pertahankan kompatibilitas pembaca lama lewat kolom opsional atau tabel baru.

| Urutan | Ketergantungan | Bagian utama | Alokasi hari engineer termasuk verifikasi |
|---|---|---|---|
| S1.1–S1.3 | Demo dan basis data uji | Acuan awal, penyelesaian tugas dan sesi | 2 + 4 + 4 |
| S2.1–S2.3 | S1 | Kontrak jejak, preview, UI pre-flight | 3 + 4 + 3 |
| S3.1–S3.3 | S2 | Pelacakan peserta, agregasi, bukti | 3 + 4 + 3 |
| S4.1–S4.2 | S3 | Duplikasi tertaut, perbandingan | 5 + 5 |
| S5.1–S5.3 | S1, pilot S4 | Seleksi, tautan undangan, evaluasi | 4 + 4 + 2 |
| S6.1–S6.2 | S5 dan kebutuhan kuota tervalidasi | Reservasi, pelepasan dan tampilan kuota | 6 + 4 |

### Cara memeriksa setiap tugas

- Untuk setiap tugas kode, tulis kasus uji yang disebutkan, jalankan hingga terlihat kegagalan sesuai perilaku yang kurang, implementasikan perubahan, lalu ulangi hingga lulus. Gunakan `node:test` dan `node:assert/strict`. Jalankan setiap file API baru dengan `pnpm --filter @utest/api exec tsx --test test/<nama>.test.ts` sesuai nama pada tugas. Jalankan tes shared dengan `pnpm --filter @utest/shared build` lalu `pnpm --filter @utest/shared test`.
- Gunakan `app.request` dari `apps/api/src/app.ts` dan PostgreSQL khusus pengujian. Buat data terisolasi per tes, bersihkan hanya data yang dibuat tes, tutup pool setelah selesai. Untuk UI, reproduksi skenario manual sebelum dan sesudah melalui halaman yang disebutkan. Simpan bukti hasil dan satu commit terfokus per tugas yang lulus.

## Sprint 1 · Pastikan angka dasar dapat dipercaya

### S1.1 · Ukur kondisi awal dan periksa kesesuaian prototipe

- [ ] Jalankan alur demo pada [bagian verifikasi](#verifikasi-dan-rilis). Duplikasi studi demo agar lima sesi asli tetap menjadi acuan. Catat versi aplikasi dan waktu setup satu tugas checkout.
- [ ] Jalankan protokol di roadmap pada versi awal. Catat untuk tiap fitur Maze jenis studi, paket, tanggal dan bukti yang tersedia. Tandai hambatan akses secara eksplisit.
- [ ] Di `packages/figma-plugin/src/code.ts`, `apps/web/src/features/prototype/components/PrototypeImportPanel.tsx` dan `apps/web/src/features/prototype/PrototypePlayerPage.tsx`, telusuri satu prototipe tiga frame dengan dua jalur dan tombol kembali. Bandingkan ID tujuan, ukuran, hotspot dan kondisi sukses pada desktop dan ponsel. Rekam selisih per frame, pisahkan kegagalan impor dari kegagalan player.
- [ ] Simpan lembar pengukuran pilot tanpa nama peserta. Tandai setiap skenario sebagai lulus, gagal atau belum diuji beserta alasannya.

### S1.2 · Satu hasil per sesi dan tugas

**Berkas** — `apps/api/src/routes/public-runner.ts`, `apps/api/src/services/session-management.ts`, `apps/api/test/mission-state.test.ts` (baru).

- [ ] Kirim dua payload identik ke `POST /api/public/sessions/mission-state` secara berurutan dan bersamaan. Uji tugas pertama dari tiga tugas. Harapkan dua respons sukses, `currentMissionIndex = 1`, satu hasil terminal dan satu hasil berikutnya. Payload bertentangan harus ditolak tanpa perubahan.
- [ ] Gunakan transaksi dan urutan kunci studi lalu sesi. Periksa studi, tugas aktif dan baris hasil. Gunakan pasangan unik `sessionId, missionId` yang ada. Ulangi respons sukses untuk hasil terminal yang identik. Tolak konflik dengan 409. Ubah hasil aktif, naikkan indeks dan buat hasil berikutnya dalam transaksi yang sama.
- [ ] Uji hint tiba sebelum dan sesudah hasil akhir. Pertahankan waktu dan sumber bantuan pertama yang valid, termasuk saat payload akhir menyebut `usedHint = false`. Uji empat sumber hint dan kiriman untuk tugas studi lain. Verifikasi hitungan salah klik.
- [ ] Jalankan tes dengan jalur web dan payload player prototipe. Simulasikan kegagalan insert tugas berikutnya. Hasil dan indeks harus kembali ke keadaan semula.

### S1.3 · Selesaikan sesi dengan dan tanpa survei

**Berkas** — `apps/api/src/routes/public-runner.ts`, `apps/api/src/routes/public-prototype.ts`, `apps/api/src/services/session-management.ts`, `apps/api/src/services/dropoff-resolver.ts`, `apps/api/test/session-finish.test.ts` (baru).

- [ ] Pada studi satu tugas, uji empat kombinasi SUS aktif atau mati dan pertanyaan kustom ada atau kosong. Pastikan jalur langsung ke `/thanks` menghasilkan `completed`. Bila survei diperlukan, hasil tugas terakhir tetap menunggu survei. Ulangi dengan preview.
- [ ] Satukan keputusan `needsSurvey = enableSus || questionCount > 0` pada config web, prototipe, resume dan finalisasi. Tambahkan `finishSessionTx(tx: DbTransaction, sessionId: string): Promise<void>` untuk penyelesaian tepat sekali, waktu selesai dan auto-close berbasis sesi selesai non-preview. Panggil sesudah tugas terakhir tanpa survei atau penyimpanan survei valid.
- [ ] Simpan jawaban dan perubahan status dalam satu transaksi. Uji submit survei ganda dan putus saat penyimpanan. Cegah sesi aktif berubah menjadi drop-off bila sudah selesai ketika resolver berjalan.
- [ ] Cek `maxRespondents = 1` pada kedua jalur dan sesi preview. Pastikan auto-close, total dashboard, CSV dan Excel sepakat.

## Sprint 2 · Buktikan tugas bisa dijalankan

### S2.1 · Simpan jejak kecil yang bisa dikirim ulang

**Berkas** — `packages/shared/src/schemas/index.ts`, `packages/shared/src/types/index.ts`, `apps/api/src/routes/public-runner.ts`, `apps/api/src/routes/studies.ts`, `apps/api/src/services/mission-trace.ts` (baru), migrasi `0004_mission_traces.sql`, `apps/api/test/mission-trace.test.ts` (baru).

Kontrak baru untuk `POST /api/public/sessions/mission-trace` dengan respons `{ ok: true }`. Tambahkan `configVersion` per tugas di respons config web. Server menghitung versi dari URL dasar, URL awal, instruksi, target, petunjuk dan konfigurasi guardrail yang dinormalisasi. Abaikan perubahan waktu simpan.

```ts
type MissionTrace = {
  missionId: string
  configVersion: string
  revision: number
  runnerReadyAtMs: number
  previewPath?: string
  reached: Array<{ checkpointId: string, timestampMs: number }>
  outcome?: 'success' | 'give_up'
  endedAtMs?: number
}
type TraceRequest = MissionTrace & { sessionToken: string }
```

- [ ] Uji validasi ID sesi, kepemilikan tugas dalam studi, ID checkpoint terdaftar, maksimal 10 ID unik, waktu epoch milidetik, revisi bulat positif dan pasangan outcome/waktu akhir. Tolak kolom bebas, nilai input dan teks DOM. Uji event kiriman ulang, revisi 3 lalu 2, dan reset preview.
- [ ] Buat `mission_traces` dengan kunci primer `(session_id, mission_id)`, FK cascade ke sesi dan tugas, versi konfigurasi, revisi, waktu siap, path terakhir saat preview, daftar pencapaian JSONB, hasil jejak dan waktu akhir. Indeks untuk pembacaan per tugas. Ambil status preview dari sesi di server. S2 menerima preview web saja.
- [ ] Upsert snapshot penuh hanya jika revisi lebih baru, abaikan duplikat. Tolak versi konfigurasi usang. Saat preview dibuat, simpan daftar versi saat itu di sesi preview agar tab lama tak mengesahkan target baru. Uji hapus sesi, dua akun, token peserta dan versi lama.

### S2.2 · Kirim bukti dari runner

**Berkas** — `packages/tracker/src/runner.ts`, `packages/tracker/src/modules/types.ts`, `packages/tracker/src/modules/mission-trace.ts` (baru), `docs/05-TRACKER-SDK-SPEC.md`.

- [ ] Reproduksi target `/order-confirmed-typo` pada salinan checkout. Buka preview lalu tutup sebelum memulai. Harapkan status “Belum teruji”. Ulangi setelah tracker aktif. Target salah harus tetap terlihat sebagai “Target belum tercapai”.
- [ ] Buat jejak saat runner aktif, catat waktu saat `evaluateCheckpoints` menambah ID, dan kirim hasil dari jalur sukses atau menyerah sebelum perpindahan tugas. Kirim snapshot baru saat pergantian rute, pemuatan dokumen, reset preview dan `pagehide` bila ada data tertunda. Gunakan mekanisme retry runner dan payload teks kompatibel beacon. Pertahankan isolasi `BeaconQueue` untuk klik dan replay.
- [ ] Isi `previewPath` hanya pada sesi preview dengan pathname terakhir, tanpa query, fragmen atau token. Pada setiap rute baru kirim path dan sinyal runner aktif. Jika tracker hilang, laporkan halaman terakhir yang teramati dan target yang belum tercapai. Uji navigasi dari halaman terpasang tracker ke halaman tanpa tracker.
- [ ] Simpan revisi dan progres per sesi, tugas dan versi saat reload. Saat reset preview, kosongkan progres dan naikkan revisi. Hapus hanya antrean kiriman yang sudah diterima. Uji preview satu tugas, seluruh studi, pindah halaman penuh, SPA, matcher `input_filled` tanpa isi input di payload, dan jaringan terputus.
- [ ] Ubah target setelah preview berhasil. Kiriman dari tab sebelumnya tidak boleh memvalidasi konfigurasi baru. Uji pula target manual yang memerlukan konfirmasi eksplisit.

### S2.3 · Tampilkan hasil di builder

**Berkas** — `apps/api/src/routes/studies.ts`, `apps/web/src/api/client.ts`, `apps/web/src/pages/dashboard/StudyBuilderPage.tsx`, `apps/web/src/components/PreFlightModal.tsx`, `apps/api/test/preflight.test.ts` (baru).

- [ ] Tambahkan `GET /api/studies/:studyId/preflight` untuk pemilik. Kembalikan per tugas `missionId`, `state`, `reachedIds`, `previewPath`, `lastCheckedAt`. Nilai state adalah `untested | ready | incomplete | passed | stale`. Pilih preview terbaru yang menargetkan tugas itu. Simpan ID tugas yang ditargetkan saat membuat preview tunggal.
- [ ] Uji satu preview sukses lalu preview baru yang ditutup sebelum tracker siap. Tampilkan percobaan terbaru. Beri status usang jika versi berubah. Status lulus mensyaratkan sukses sesuai logika runner dan checkpoint wajib yang diberlakukan. Tandai pengesahan manual.
- [ ] Tampilkan ringkasan di langkah Sebar dan modal dengan aksi “Uji tugas”. Gunakan handler preview per tugas, simpan draft lebih dahulu, muat ulang saat tab kembali fokus. Pertahankan validasi wajib lama dan sajikan hasil uji runtime sebagai peringatan. Pertahankan alur pre-flight prototipe.
- [ ] Uji 3 tugas dengan hasil lulus, belum tercapai dan belum diuji. Pastikan tautan uji membuka tugas yang benar, preview tetap terisolasi dan angka laporan demo tetap sama. Rilis pilot 1.

## Sprint 3 · Telusuri langkah hingga bukti

### S3.1 · Catat progres peserta walaupun sesi terputus

**Berkas** — `packages/tracker/src/runner.ts`, `packages/tracker/src/modules/mission-trace.ts`, `packages/shared/src/schemas/index.ts`, `apps/api/src/services/mission-trace.ts`, `apps/api/src/routes/public-runner.ts`, `apps/api/test/mission-trace.test.ts`.

- [ ] Aktifkan kontrak S2.1 untuk sesi peserta web dengan checkpoint. Wajib ada hasil untuk sesi dan tugas yang sama. Simpan capaian pertama tiap ID. Pertahankan snapshot pada reload dan cegah revisi lebih baru menghapus capaian peserta. Tolak `previewPath` pada sesi peserta. Ubah tes S2.1 agar token peserta hanya bisa menulis jejak sendiri. Batasi reset pada preview.
- [ ] Sertakan `trace?: MissionTrace` pada `missionStateSchema` untuk pengiriman akhir. Validasi pasangan ID dan simpan bersama hasil melalui transaksi S1.2. Versi usang harus ditandai terpisah tanpa menggagalkan hasil tugas. Pastikan payload runner lama tetap bekerja.
- [ ] Jadikan `mission_results` sumber status dan waktu hint pertama. Gunakan jejak sebagai bukti langkah. Sesi dengan hasil akhir tetapi jejak tidak lengkap diberi status parsial. Untuk `drop_off`, laporkan “Terakhir teramati” dari jejak tersimpan dan beri penanda parsial.
- [ ] Uji tab ditutup setelah checkpoint pertama, flush tertunda, callback berulang, replay mati, langkah opsional dilewati dan urutan bebas B lalu A. Satu ID tetap dihitung satu kali. Sesi lama tanpa jejak ditandai “Data tidak tersedia”.

### S3.2 · Hitung langkah dan hasil akhirnya

**Berkas** — `apps/api/src/services/report-tables.ts`, `apps/api/src/routes/analytics.ts`, `apps/api/src/services/checkpoint-report.ts` (baru), `apps/api/test/checkpoint-report.test.ts` (baru).

- [ ] Tambahkan `GET /api/studies/:studyId/missions/:missionId/checkpoints`. Gunakan `parseSegmentationFilters` dan pemilihan sesi yang sama dengan laporan untuk `viewport`, `profileField` dan `profileValue`. Keluarkan preview, pisahkan `in_progress`, dan jalankan resolver sesi kedaluwarsa sebelum agregasi.
- [ ] Kembalikan `ended, tracked, partial, missing, active, steps`. Hitung `tracked` dari jejak terminal valid dengan versi sesuai. Pisahkan `partial` dan `missing` sehingga `ended = tracked + partial + missing`. Di setiap langkah tampilkan jumlah mencapai langkah dan rincian sukses mandiri, sukses dibantu, menyerah dan keluar, dengan data parsial disajikan terpisah.
- [ ] Untuk urutan ketat, hitung berhenti di antara dua langkah wajib hanya jika peserta mencapai langkah sebelumnya, belum mencapai berikutnya dan berakhir menyerah atau keluar. Sediakan baris sebelum langkah pertama dan setelah langkah terakhir. Untuk urutan bebas atau langkah opsional, tampilkan capaian per ID tanpa menyimpulkan urutan. Labeli hint berdasarkan waktu pertama, jangan menyimpulkan lokasi macet dari waktu hint saja.
- [ ] Uji contoh berikut, lalu ubah filter, hapus satu sesi dan hitung ulang. Periksa jumlah terhadap tabel tugas, termasuk alasan perbedaan penyebut.

| Sesi uji | Jejak | Hasil | Harapan |
|---|---|---|---|
| R1 | A, B, akhir | Sukses | Mandiri |
| R2 | A, hint, B, akhir | Sukses | Dibantu |
| R3 | A, akhir | Menyerah | Berhenti setelah A pada urutan ketat |
| R4 | A, tab ditutup | Drop-off | Parsial, terakhir teramati A |
| R5 | Runner lama | Sukses | Data langkah tidak tersedia |
| R6 | A | Masih aktif | Terpisah dari penyebut |
| Preview | A, B, akhir | Sukses | Dikecualikan |

Hasil yang diharapkan untuk data lengkap adalah `ended=5, tracked=3, partial=1, missing=1, active=1`, A tercapai 3/3 dan B 2/3. Periksa secara terpisah bahwa R4 memiliki bukti parsial A.

### S3.3 · Hubungkan tabel dengan replay dan isu

**Berkas** — `apps/web/src/pages/dashboard/StudyAnalyticsPage.tsx`, `apps/web/src/components/analytics/CheckpointTable.tsx` (baru), `apps/web/src/pages/dashboard/SessionReplayPage.tsx`, `apps/web/src/components/analytics/IssueSynthesisTab.tsx`, `apps/api/src/routes/analytics.ts`.

- [ ] Muat tabel saat tugas web dengan checkpoint dipilih. Sertakan ID studi, tugas dan filter dalam query key. Sediakan rincian sesi per langkah melalui parameter `checkpointId` dan paginasi 25 baris. Gunakan ID sesi tetap untuk tautan dan kode responden untuk label.
- [ ] Buka `/studies/:studyId/sessions/:sessionId?missionId=…&t=…` memakai epoch ms dari kejadian yang dipilih. Gunakan rentang chunk untuk menentukan ketersediaan rekaman. Jika rekaman kosong, terpotong atau di luar rentang, tampilkan status dan data langkah yang ada.
- [ ] Pakai formulir catatan replay yang sudah bisa membuat atau memilih isu. Pastikan ID tugas dan waktu sesuai momen. Kembali ke dashboard dengan tugas serta filter yang sama. Muat ulang bukti sesudah catatan disimpan atau sesi dihapus.
- [ ] Uji alur R2 dari tabel sampai isu dan buka kembali buktinya. Verifikasi pada ponsel dan desktop, lalu coba akun lain dan R4 tanpa replay. Jalankan pengukuran waktu ke temuan pertama untuk pilot 2.

## Sprint 4 · Uji ulang perbaikan dari isu

### S4.1 · Buat draft yang terhubung ke studi awal

**Berkas** — `apps/api/src/routes/studies.ts`, `apps/api/src/services/study-retest.ts` (baru), migrasi `0005_study_retests.sql`, `apps/web/src/components/analytics/IssueSynthesisTab.tsx`, `apps/api/test/study-retest.test.ts` (baru).

- [ ] Tambahkan aksi “Uji ulang” pada isu web. Jika isu tanpa tugas, minta peneliti memilih tugas studi tersebut. Kirim `POST /api/studies/:studyId/issues/:issueId/retests` dengan `{ missionId, requestId }` berupa UUID. Kembalikan `{ studyId, missionId }` dari salinan baru. Simpan requestId yang sama sampai percobaan berhasil.
- [ ] Gunakan kembali logika duplikasi web. Salin semua tugas dan pertanyaan agar prasyarat alur ikut terbawa. Buat kode studi dan ID tugas baru, status draft, tanpa hasil, catatan atau status preview. Simpan relasi dan semua salinan dalam satu transaksi. Jalur duplikasi biasa dan pemetaan screen/hotspot prototipe harus tetap lulus.
- [ ] Buat `study_retests` dengan ID studi sumber dan tujuan, ID isu, pasangan tugas fokus, versi skenario sumber, waktu batas data awal dan ID permintaan unik per studi sumber. Simpan pemetaan saat insert, gunakan FK yang melepas relasi ketika sumber dihapus dan cascade relasi saat tujuan dihapus. Hindari penyalinan identitas peserta.
- [ ] Pastikan dua klik menghasilkan satu draft. Uji dua tugas berjudul sama, reorder, penghapusan sumber, penghapusan tugas, kegagalan di tengah transaksi dan akun berbeda. Arahkan ke `/studies/:studyId/edit` setelah sukses. ID hilang harus menampilkan “Pasangan tidak tersedia”.

### S4.2 · Tampilkan perubahan antarputaran

**Berkas** — `apps/api/src/routes/analytics.ts`, `apps/api/src/services/study-retest.ts`, `packages/shared/src/utils/retest.ts` dan `retest.test.ts` di folder yang sama (baru), `apps/web/src/pages/dashboard/StudyAnalyticsPage.tsx`, `apps/web/src/components/analytics/RetestComparison.tsx` (baru).

- [ ] Buat fungsi murni `summarizeRound(rows: RoundRow[]): RoundSummary` di shared. Input memuat `status: MissionResultStatus`, `usedHint: boolean` dan `durationMs: number | null`. Hasil memuat jumlah akhir, mandiri, dibantu, pemakai hint, menyerah, keluar dan median durasi sukses yang valid beserta jumlah observasinya.
- [ ] Untuk kedua putaran gunakan hanya hasil terminal non-preview. Hitung persen mandiri dan pemakai hint terhadap semua hasil terminal. Hitung selisih poin persentase sebelum pembulatan. Sampel kosong atau durasi kosong ditampilkan sebagai “—”. Uji 10/20 → 15/20 = +25 poin, median dua durasi 10 dan 20 detik = 15 detik, nilai null, sampel ganjil dan hint pada peserta menyerah.
- [ ] Tambahkan `GET /api/studies/:studyId/retest` di studi tujuan. Periksa kepemilikan kedua studi, gunakan ID pasangan dan batasi hasil sumber sampai waktu pembuatan draft. Hitung ulang jika sesi sumber dihapus. Tampilkan ukuran dan komposisi sampel, instruksi, URL, target, checkpoint, aturan bantuan dan perangkat yang berbeda. Tandai riwayat konfigurasi yang belum bisa dipastikan.
- [ ] Sajikan kartu perbandingan pada hasil studi lanjutan serta tautan dari isu asal. Jika definisi tugas berubah, beri label “Skenario berubah” dan sembunyikan selisih otomatis. Biarkan peneliti menentukan status isu. Uji dua putaran checkout pada tiga tim pilot. Rilis inti jika hitungan dapat direproduksi.

## Sprint 5 · Saring dan lacak undangan

### S5.1 · Seleksi dari profil yang sudah ada

**Berkas** — `packages/shared/src/schemas/index.ts`, `apps/api/src/routes/studies.ts`, `apps/api/src/routes/public-runner.ts`, `apps/web/src/components/builder/StudyOptionalSettings.tsx`, `apps/web/src/pages/participant/WelcomePage.tsx`, migrasi `0006_recruitment.sql`, `apps/api/test/recruitment.test.ts` (baru).

- [ ] Tambahkan `studies.screening_rules` berupa JSONB default `[]` dengan aturan `{ fieldId: string, acceptedValues: string[] }`. Gunakan field profil wajib berjenis select. Terapkan OR untuk opsi satu field dan AND untuk beberapa field. Tolak referensi field atau opsi yang dihapus. Gunakan pengaturan terlipat dan tampilkan ringkasan sebelum publish.
- [ ] Pada `POST /api/public/sessions`, validasi persetujuan, profil dan kelayakan sebelum alokasi nomor peserta. Jawaban kosong atau tidak dikenal menghasilkan validasi 400. Jawaban valid yang tidak lolos menghasilkan 403 `SCREENED_OUT` dan ucapan terima kasih yang sesuai. Simpan data sesi hanya saat lolos.
- [ ] Uji studi lama, peserta lolos, gugur, profil diubah, preview, tautan resume, fitur duplikasi dan retest. Pastikan aturan privat tidak muncul di respons studi publik. Verifikasi nomor, kuota dan statistik menggunakan dua studi terpisah.

### S5.2 · Sumber per tautan, QR dan WhatsApp

**Berkas** — migrasi S5.1 untuk `sessions.invite_source` nullable, `apps/web/src/components/ShareKitModal.tsx`, `apps/web/src/components/builder/SharePublishStepSection.tsx`, `apps/web/src/pages/participant/WelcomePage.tsx`, `apps/api/src/routes/public-runner.ts`, `apps/api/src/services/report-tables.ts`, `apps/web/src/pages/dashboard/StudyAnalyticsPage.tsx`, tes S5.1.

- [ ] Sediakan pilihan `direct | whatsapp | qr` dan gunakan satu pembuat URL untuk kedua lokasi berbagi. Kaitkan `?src=whatsapp` di teks undangan, `?src=qr` di QR dan `direct` untuk tautan biasa. Anggap nilai asing sebagai direct. Tampilkan sesi lama bernilai null sebagai “Tidak diketahui”.
- [ ] Tambahkan `inviteSource` opsional ke skema mulai sesi. Pertahankan sumber pertama saat reload dan resume. Simpan di sesi dan hindari meneruskannya ke URL website target. Tampilkan jumlah mulai, selesai dan rasio selesai per sumber setelah filter aktif. Jelaskan bahwa sumber mengikuti tautan yang dipakai.
- [ ] Uji salin tautan, pindai QR, salin undangan WA dan jalur lama. Uji tiga sesi berbeda, dua selesai dan satu keluar. Pastikan jumlah mulai 3 dan selesai 2. Preview serta peserta gugur dikecualikan.

### S5.3 · Evaluasi dan keputusan kuota

- [ ] Ulangi benchmark dengan protokol dan ukuran sampel di roadmap. Catat jumlah tim yang menyusun kuota manual serta contoh segmen dan kebutuhan kapasitasnya.
- [ ] Bandingkan setiap target dengan hasil terukur. Jika bukti sesi salah arah atau metrik tidak dapat direproduksi, tahan rilis dan ulangi tes terkait. Terbitkan ringkasan hasil internal beserta keterbatasan akses Maze.
- [ ] Rilis distribusi. Lanjut ke S6 bila sedikitnya dua dari tiga tim menyatakan kebutuhan kuota dengan contoh nyata. Jika belum terpenuhi, catat keputusan dan tutup pekerjaan di S5.

## Sprint 6 · Kuota segmen bila dibutuhkan

### S6.1 · Reservasi dan pelepasan slot

**Berkas** — migrasi `0007_segment_quotas.sql`, `apps/api/src/services/session-management.ts`, `apps/api/src/services/dropoff-resolver.ts`, `apps/api/src/routes/public-runner.ts`, `apps/api/src/routes/ingest.ts`, `apps/api/test/segment-quota.test.ts` (baru).

- [ ] Batasi versi pertama ke satu field select wajib. Tambahkan `studies.segment_quota` nullable berbentuk `{ fieldId, limits: Record<string, number> }`. Tiap opsi yang lolos screener memiliki batas bilangan bulat positif. Bila `maxRespondents` diisi, jumlah semua batas harus sama dengannya. Simpan nilai segmen saat diterima di `sessions.quota_segment`.
- [ ] Uji dua permintaan bersamaan saat satu tempat tersisa. Dalam transaksi mulai sesi yang sudah mengunci studi, baca ulang konfigurasi, lepaskan sesi kedaluwarsa, cek batas total dan segmen, lalu buat sesi. Hitung sesi selesai dan reservasi aktif non-preview. Harapkan satu 201 dan satu 403 `SEGMENT_FULL`.
- [ ] Gunakan batas inaktivitas 30 menit yang ada. Perbarui aktivitas dari progres dan interaksi peserta valid. Pastikan resolver memeriksa kembali status dan waktu saat update. Uji balapan antara kedaluwarsa dan submit. Tolak penyelesaian sesi yang slotnya sudah dilepas. Cek penghapusan sesi dan pastikan kuota studi tanpa segmen tetap mengikuti aturan lama.
- [ ] Bedakan reservasi penuh sementara dari semua kuota selesai. Hanya tutup otomatis saat kuota selesai terpenuhi. Uji kasus tanpa batas global, dua segmen, preview dan pengiriman ulang survei.

### S6.2 · Tampilkan kapasitas dan uji penerimaan

**Berkas** — `apps/web/src/components/builder/StudyOptionalSettings.tsx`, `apps/web/src/pages/participant/WelcomePage.tsx`, `apps/web/src/pages/dashboard/StudyAnalyticsPage.tsx`, `apps/api/src/routes/studies.ts`, `apps/api/src/services/report-tables.ts`.

- [ ] Batasi pengaturan segmen pada draft. Tampilkan per opsi jumlah selesai, aktif, tersisa dan batas. Tampilkan pesan ringkas untuk peserta saat segmen penuh. Uji alur saat segmen lain masih tersedia.
- [ ] Jalankan simulasi dua browser dengan kapasitas 1 dan 2. Periksa angka sesudah masuk, sesi ditinggalkan, reservasi kedaluwarsa, penyelesaian terakhir dan penghapusan satu sesi. Verifikasi angka terhadap DB dan catat keputusan rilis.

## Verifikasi dan rilis

Gunakan PostgreSQL lokal terisolasi. Siapkan konfigurasi mengikuti [README](../../../README.md). Jalankan setiap perintah terpisah dari root repo. Jalankan dua server terakhir di terminal berbeda.

```bash
pnpm install --frozen-lockfile
docker compose up -d --wait postgres
pnpm --filter @utest/shared build
pnpm --filter @utest/tracker build
pnpm db:migrate
pnpm seed:demo
pnpm dev
pnpm demo:target
```

- [ ] Setiap akhir sprint jalankan `pnpm -r typecheck`, `pnpm -r build`, `pnpm test` dan `pnpm --filter @utest/api exec tsx --test test/*.test.ts` untuk tes API baru. Pastikan nol error, semua kasus lulus dan ukuran gzip sesuai batas. Ulangi migrasi untuk memastikan penerapan kedua aman.
- [ ] Uji di `http://localhost:5173/login` dan `http://localhost:5173/t/demo-shop` dengan target port 5500. Periksa isolasi dua akun, preview, studi lama, web dan prototipe, mobile dan desktop, hint, hasil, SUS, heatmap, replay, PDF, CSV serta Excel. Jalankan pemeriksaan milestone terkait di [dokumen 07](../../07-IMPLEMENTATION-PLAN.md).
- [ ] Sebelum rilis pilot, bangun container sesuai Dockerfile dan periksa `/api/health`, halaman studi, file SDK dan satu sesi lengkap di staging. Catat versi sebelumnya, migrasi, hasil pengujian, temuan terbuka, keputusan peneliti dan persetujuan rilis.
- [ ] Jalankan migrasi aditif saat startup sebelum image yang sama menyajikan API, runner dan web. Uji aplikasi dengan runner versi sebelumnya yang masih tersimpan di cache. Bila ada gangguan, hentikan undangan, jeda studi terdampak, kembalikan image yang kompatibel dan pertahankan tabel baru. Untuk studi dengan screener atau kuota, buka kembali setelah versi aktif menjalankan aturannya.

# Rencana implementasi keandalan sesi UTest

> **Untuk pelaksana:** Gunakan skill `executing-plans` untuk eksekusi langsung atau `subagent-driven-development` jika pengguna memilih delegasi. Semua langkah menunggu persetujuan rencana.

**Tujuan**  
Pulihkan sesi lama yang terbukti selesai serta pastikan satu hasil tugas tetap tercatat satu kali ketika peserta kehilangan koneksi atau memuat ulang halaman.

**Arsitektur**  
Pulihkan data historis melalui perintah pemeliharaan per studi, dengan dry run bawaan dan daftar sesi eksplisit saat menerapkan perubahan. Runner web menyimpan satu payload hasil yang sudah dikirim di penyimpanan sesi browser dan menggunakan status dari server saat melanjutkan. Laporan dan kuota memakai status sesi yang sama melalui jalur yang sudah ada.

**Stack dan spesifikasi**  
TypeScript, pnpm 9, Hono, Drizzle, PostgreSQL 16, node:test, dan runner web. Acuan produk dan kontrak ada di [roadmap](../../08-ROADMAP-UTEST.md), [kontrak API](../../04-API-CONTRACT.md), dan [pedoman repo](../../../AGENTS.md). Baseline review adalah `a88c129`. Periksa HEAD kembali sebelum eksekusi.

## Batas dan keputusan yang perlu disetujui

- Pemulihan historis berlaku pada studi web dan prototipe. Perubahan mekanisme retry di sprint ini berlaku pada runner web. Prototipe tetap masuk uji regresi API.
- Operator memberikan ID studi dan batas waktu UTC sebelum deployment yang memperkenalkan finalisasi otomatis. Operator juga memverifikasi dari catatan studi bahwa SUS dan pertanyaan tambahan memang dinonaktifkan saat sesi kandidat berlangsung. Konfigurasi saat ini saja tidak cukup.
- Sesi kandidat harus berupa sesi peserta berstatus `in_progress` atau `abandoned` dengan `completedAt = null`, seluruh tugas studi saat ini cocok dengan hasil sesi, indeks sesi tepat di akhir daftar tugas, dan semua hasil berstatus `success` atau `give_up` dengan `endedAt` sebelum batas waktu. Sesi tanpa tugas, dengan `drop_off`, jawaban survei tersimpan, atau bukti yang ambigu dilewati. Studi harus sedang tanpa SUS dan tanpa pertanyaan tambahan.
- Isi `completedAt` dengan waktu akhir hasil tugas paling akhir. Pertahankan `lastActivityAt`, nomor peserta, hasil per tugas, dan penanda hint. Jika jumlah peserta selesai sudah memenuhi kuota, gunakan aturan penutupan studi aktif yang sama dengan finalisasi normal. Cetak perubahan status studi yang diperkirakan pada dry run karena ini dapat menghentikan rekrutmen.
- Pertahankan endpoint, skema database, dan isolasi data preview. Gunakan PostgreSQL terpisah dengan nama berakhiran `_test` saat verifikasi. Perubahan data lingkungan riil memerlukan persetujuan setelah hasil dry run dibaca.

## Peta berkas

| Berkas | Tanggung jawab |
| --- | --- |
| `apps/api/src/services/session-recovery.ts` | Kriteria kandidat, pratinjau, dan pemulihan dalam transaksi |
| `apps/api/src/services/session-management.ts` | Aturan penutupan studi berdasarkan capaian kuota yang dipakai bersama |
| `apps/api/src/db/recover-legacy-sessions.ts` | Perintah operator dan ringkasan tanpa nama, jawaban, atau token sesi |
| `apps/api/test/session-recovery.test.ts` | Fixture historis, paritas laporan, dan konkurensi |
| `packages/tracker/src/runner.ts` dan `packages/tracker/src/modules/pending-mission-result.ts` | Penyimpanan payload, retry, pemulihan saat reload, dan navigasi |
| `apps/api/test/session-finish.test.ts` dan `apps/api/test/mission-state.test.ts` | Verifikasi kontrak finalisasi dan retry |
| `docs/panduan-pengguna/checklist-dan-template.md` | Prosedur operator untuk dry run, penerapan, dan verifikasi hasil |

## Fokus review

- Survei pernah aktif, daftar tugas berubah, atau tugas berakhir dengan drop-off. Operator melewati studi yang riwayat surveinya tak terverifikasi dan perintah mengecualikan sesi dengan bukti yang tidak lengkap.
- Preview, sesi dari studi lain, sesi sudah selesai, dan sesi yang berakhir setelah cutoff tetap di luar hasil pemulihan.
- Dua operator menerapkan daftar yang sama. Timestamp historis tetap stabil dan setiap sesi dihitung sekali.
- Respons hilang setelah server menyimpan tugas terakhir. Setelah reload peserta mencapai halaman terima kasih dari status server.
- Reload sebelum server menerima hasil. Klik, SEQ, komentar, tag, hint, dan trace yang sudah dikirim tetap sama pada retry.

## Tugas 1 · Pemulihan historis dan rekonsiliasi hitungan

**Antarmuka**  
`recoverLegacySessions(options: { studyId: string; before: Date; applySessionIds?: readonly string[] }): Promise<RecoverySummary>`. Ringkasan memuat ID kandidat internal, waktu selesai historis, jumlah diterapkan/dilewati, jumlah selesai saat ini dan proyeksi, serta apakah studi aktif akan ditutup.

- [ ] Tambahkan tes `legacy recovery is scoped and idempotent`. Buat sesi kandidat dengan dua tugas `success` dan `give_up`. Gunakan cutoff `2026-12-19T00:00:00Z` pada fixture, dengan waktu akhir tugas terakhir `2026-12-18T12:00:00Z`. Tambahkan kontrol preview, studi lain, sudah selesai, drop-off, hasil hilang, SUS aktif, custom survey aktif, jawaban tersimpan, dan hasil tepat pada cutoff. Pastikan dry run mengembalikan kandidat yang tepat dan tidak mengubah status.
- [ ] Tambahkan tes `recovery updates reporting and closes a capped active study once`. Terapkan daftar kandidat dua kali secara bersamaan. Jumlah baris yang berubah pada kedua respons jika dijumlahkan harus satu. Pastikan `completedAt.toISOString()` sama dengan akhir tugas historis, `lastActivityAt` tetap, dan laporan menambah satu sesi selesai. Periksa baris profil CSV `?type=profiles` dan angka “Selesai Penuh” pada XLSX. Studi aktif dengan kuota satu berubah menjadi `closed`; studi yang sudah `closed` tetap `closed`.
- [ ] Jalankan `pnpm --filter @utest/api exec tsx --test test/session-recovery.test.ts` pada database uji yang telah dimigrasi. Tes merah harus menunjukkan pemulihan belum tersedia atau kandidat belum diproses.
- [ ] Implementasikan layanan dan perintah operator. Saat apply, kunci studi lalu sesi dengan urutan yang sama seperti finalisasi normal. Evaluasi ulang bukti dalam transaksi dan proses hanya ID yang diberikan. Pakai perhitungan kuota bersama. Tolak argumen tanggal/UUID yang invalid, apply tanpa daftar ID, serta pemilihan flag yang bertentangan.
- [ ] Dokumentasikan alur di staging. Jalankan `pnpm --filter @utest/api exec tsx src/db/recover-legacy-sessions.ts --study-id <UUID> --before <ISO-UTC>` untuk dry run. Setelah hasil disetujui, argumen `--apply --session-ids <UUID,UUID>` menerapkan daftar itu. Ulangi dry run dan cocokkan angka dashboard serta ekspor. Simpan snapshot sebelum apply dan catat ID yang berubah. Jika ada selisih, hentikan batch berikutnya dan periksa baris terdampak memakai snapshot.
- [ ] Jalankan ulang tes pemulihan, finalisasi sesi, dan kuota segmen. Semua lulus. Simpan perubahan dalam satu commit pemulihan setelah review.

## Tugas 2 · Retry hasil tugas web setelah reload

**Antarmuka**  
Tambahkan tipe `PendingMissionResult = { missionId: string; missionIndex: number; body: string }`. Modul `pending-mission-result.ts` membaca, menyimpan, dan menghapus satu payload per sesi dalam `sessionStorage`. Runner menentukan tindakan berdasarkan `status` dan `currentMissionIndex` dari endpoint konfigurasi yang sudah ada.

- [ ] Tambahkan tes API yang mengulangi payload tugas terakhir tanpa survei dan mengharapkan HTTP `200` dua kali, satu hasil tugas dan `completedAt` yang sama. Konfirmasi payload dengan status berbeda menerima `409`. Jalankan tes untuk menetapkan baseline kontrak.
- [ ] Uji dua skenario browser dengan toko demo sebelum perubahan. Putuskan koneksi sebelum POST sampai ke server lalu reload setelah koneksi pulih. Ulangi dengan server sudah menyimpan POST, tetapi respons pertama diblokir hingga reload. Catat payload yang hilang atau redirect selesai yang tidak terjadi pada baseline.
- [ ] Simpan string JSON final sebelum percobaan POST pertama. Setelah reload, tampilkan dialog retry yang sudah ada bila konfigurasi masih menunjukkan tugas yang sama. Kirim string yang sama dan pertahankan sampai server mengonfirmasi hasil. Jika konfigurasi menunjukkan indeks sudah maju, hapus payload lama dan lanjutkan sesuai konfigurasi. Sesi yang sudah selesai diarahkan ke halaman terima kasih. Tangani sesi berakhir dan konflik tanpa retry otomatis berulang. Jika penyimpanan browser tidak tersedia, pertahankan retry dari memori selama halaman masih terbuka.
- [ ] Ulangi kedua uji browser dan verifikasi tidak ada tugas ganda. Cek kasus tugas berikutnya, tugas terakhir dengan survei dan tanpa survei, serta preview. Cocokkan kembali payload retry byte demi byte dan pastikan hasil preview tidak masuk analitik.
- [ ] Jalankan suite API dan build SDK. Simpan perubahan runner dan tes dalam satu commit setelah review.

## Gerbang rilis dan estimasi

- [ ] Jalankan `pnpm -r typecheck`, `pnpm -r build`, `pnpm test`, dan `pnpm --filter @utest/api exec tsx --test test/*.test.ts`. Terapkan migrasi yang ada dua kali pada PostgreSQL uji. Pastikan semua lulus dan `tracker.js` tetap di bawah 5 KB gzip.
- [ ] Verifikasi alur di `examples/demo-target/` memakai `pnpm seed:demo` dan `pnpm demo:target`. Cocokkan hitungan studi, kuota, CSV, dan XLSX. Rekam hasil skenario browser dan batasan verifikasi.
- [ ] Ajukan hasil staging dan dry run sebelum menerapkan pemulihan pada database riil. Jika ada perbedaan hitungan, tunda pemulihan data dan perluasan pilot.

Estimasi awal **5–7 hari kerja** untuk satu engineer. Pemulihan dan verifikasi data 2–3 hari, perbaikan runner 2–3 hari, dan pemeriksaan rilis 1 hari. Waktu konfirmasi riwayat studi dan persetujuan pemulihan bergantung pada pemilik studi.

## Urutan pekerjaan setelah sprint ini

1. **Pilot checkpoint sampai uji ulang.** Lima peneliti mencoba menemukan hambatan dan membuka replay yang cocok. Target minimal 4 dari 5 menemukan bukti dalam 10 menit dan minimal 95% percobaan berakhir punya jejak valid.
2. **Laporan PDF berbasis bukti.** Tambahkan checkpoint bermasalah beserta penyebut, tautan replay untuk pembaca yang berwenang, dan ringkasan uji ulang. Spesifikasikan isi final dari temuan pilot.
3. **Audit impor Figma.** Uji prototipe nyata dengan overlay, aksi kembali dan percabangan. Jadikan frame atau hotspot yang hilang sebagai kasus regresi bila membuat tugas tidak bisa diselesaikan.

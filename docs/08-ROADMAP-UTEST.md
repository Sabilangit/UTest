# Roadmap UTest untuk pengujian website live

**Usulan pengembangan setelah MVP • 19 Desember 2026 • acuan kode `aa73e66`**

Tujuannya agar peneliti bisa menemukan langkah yang membuat peserta tersendat, menyimpan bukti, lalu melihat apakah lebih banyak peserta berhasil secara mandiri setelah desain diperbaiki. Pengguna awal yang diasumsikan adalah tim produk yang mengelola website sendiri dan bisa mengundang peserta lewat tautan.

[Buka rincian pengerjaan dan checklist teknis](superpowers/plans/2026-12-19-utest-live-research.md)

## Hasil yang ingin dilihat peneliti

> Contoh ilustratif untuk tugas checkout. Dari 20 percobaan yang berakhir, 18 punya data langkah yang dapat dibaca. Enam dari 18 mencapai keranjang lalu berhenti sebelum konfirmasi. Peneliti membuka rekaman salah satu sesi, menyimpan isu “Tombol konfirmasi sulit ditemukan”, lalu membuat uji ulang. Pada putaran berikutnya, keberhasilan mandiri berubah dari 10/20 menjadi 15/20, naik 25 poin persentase.

Angka langkah memakai 18 percobaan yang terlacak. Keberhasilan tugas memakai seluruh 20 percobaan yang berakhir. Laporan memperlihatkan kedua penyebut, perubahan instruksi, komposisi peserta, dan pengaturan bantuan. Peneliti memeriksa bukti sebelum menyimpulkan penyebab.

## Keputusan produk dari perbandingan dengan Maze

Perbandingan awal memakai informasi produk yang dikenal. Akses langsung ke situs dan pusat bantuan Maze sebelumnya menghasilkan HTTP 403. Tim perlu memeriksa kembali dukungan per jenis studi dan paket pada sprint pertama. Harga, batas paket, dan keunggulan kecepatan belum terukur. [Maze](https://maze.co/) · [Pusat bantuan Maze](https://help.maze.co/)

| Kebutuhan | Acuan Maze yang perlu dikonfirmasi | Kondisi UTest di repo | Keputusan |
|---|---|---|---|
| Menyiapkan tugas | Uji website live dan preview | Visual Picker, pengecekan konfigurasi dan preview per tugas. Waktu preview terisi ketika sesi dibuat. | Buktikan tracker, checkpoint, dan target benar-benar terpicu. [Preview](../apps/api/src/routes/studies.ts#L483) |
| Menemukan titik macet | Analisis jalur, heatmap, hasil per tugas. Cek perbedaan website dan prototipe. | Runner mendeteksi checkpoint. Hasil tugas menyimpan status dan bantuan. Replay bisa dibuka pada waktu tertentu. | Simpan waktu pencapaian tiap langkah, tampilkan cakupan data, sambungkan ke bukti. [Runner](../packages/tracker/src/runner.ts#L503) · [Replay](../apps/web/src/pages/dashboard/SessionReplayPage.tsx#L78) |
| Menilai perbaikan | Periksa cara membandingkan dua putaran dan menautkan temuan | Sudah ada duplikasi studi, isu, catatan replay dan ekspor gabungan. | Pertahankan hubungan isu dan tugas antarputaran serta jelaskan perbedaan skenario. [Duplikasi](../apps/api/src/routes/studies.ts#L360) · [Isu](../apps/web/src/components/analytics/IssueSynthesisTab.tsx#L449) |
| Merekrut peserta | Panel, penyaringan dan distribusi | Tautan, WhatsApp, QR, profil, perangkat dan batas total. | Mulai dengan peserta milik tim, ukur kebutuhan kuota per segmen. [Undangan](../apps/web/src/components/ShareKitModal.tsx) |
| Menjalankan studi lain | Prototipe, survei, card sorting dan tree testing | Plugin Figma, player, SUS, SEQ dan pertanyaan tambahan tersedia. | Audit kesesuaian impor Figma. Tinjau metode tambahan berdasarkan permintaan pilot. [Plugin](../packages/figma-plugin/README.md) |

## Jadwal dan penanggung jawab

Estimasi awal memakai satu engineer full-stack dengan 8 hari implementasi dan 2 hari verifikasi per sprint dua minggu. Peneliti atau product designer mendampingi 1–2 hari tiap sprint untuk uji alur. Hari tunggu peserta, akses produk pembanding, serta persetujuan rilis bisa menggeser jadwal. Kalibrasi ulang setelah sprint pertama.

| Sprint | Minggu | Prioritas dan pekerjaan | Bukti yang diperlukan untuk lanjut |
|---|---|---|---|
| 1 | 1–2 | **P0 · Keandalan data**. Peneliti mengukur alur awal dan mengaudit Figma. Engineer menguji retry hasil tugas, penyelesaian sesi tanpa survei dan konsistensi hitungan. | Skenario demo bisa diulang. Satu pengiriman ulang menghasilkan satu hasil. Sesi dengan dan tanpa survei berakhir tepat sekali. |
| 2 | 3–4 | **P0 · Pre-flight per tugas**. Engineer menambah jejak preview dan status per tugas. Designer menguji pemulihan dari target salah. | Target yang rusak terlihat sebelum publish. Preview terpisah dari analitik dan kuota. **Rilis pilot 1**. |
| 3 | 5–6 | **P0 · Diagnosis**. Engineer mencatat checkpoint peserta dan membuat tabel langkah. Peneliti menguji alur dari langkah ke replay dan isu. | Angka sesuai data uji, peserta tanpa rekaman tetap terhitung, bukti terbuka pada waktu yang benar. **Rilis pilot 2**. |
| 4 | 7–8 | **P1 · Uji ulang**. Engineer menghubungkan isu, salinan studi dan hasil per putaran. Peneliti membandingkan tugas dengan kondisi yang setara. | Studi lanjutan terbit sebagai draft, pasangan tugas stabil saat diurutkan ulang, selisih dan jumlah sampel bisa diperiksa. **Rilis inti**. |
| 5 | 9–10 | **P1 · Rekrutmen**. Designer menguji alur peserta. Engineer menambah penyaringan berbasis profil dan sumber undangan. Peneliti mengulang benchmark. | Peserta yang gugur tidak mengambil nomor atau kuota. Tautan biasa, QR dan WA konsisten. **Rilis distribusi**. |
| 6 | 11–12 | **P2 · Kuota segmen, bersyarat**. Kerjakan jika sedikitnya 2 dari 3 tim pilot perlu membatasi segmen dan saat ini mengelolanya manual. | Dua peserta memperebutkan satu tempat, hanya satu diterima. Tempat yang kedaluwarsa dapat digunakan lagi. Jika kebutuhan belum terbukti, akhiri cakupan di sprint 5. |

Satu sprint dikerjakan dalam satu waktu. Urutan teknisnya adalah finalisasi sesi → bukti preview → diagnosis → uji ulang. Penyaringan memakai finalisasi sesi dan profil. Kuota segmen membutuhkan penyaringan dan data sesi yang konsisten. Bila kapasitas turun, pertahankan sprint 1–3 sebagai rilis yang sudah bisa diuji pengguna.

## Cara menilai hasil

| Metrik | Cara hitung | Target pilot yang diusulkan |
|---|---|---|
| Waktu ke temuan pertama | Sejak peneliti membuka hasil sampai menyimpan tugas, langkah, dampak dan bukti sesi yang cocok. Catat yang gagal dalam 10 menit secara terpisah. | Median minimal 30% lebih cepat dari UTest awal, minimal 4 dari 5 peneliti berhasil dalam 10 menit. |
| Setup studi | Dari draft kosong sampai satu tugas benar-benar berhasil di preview. Ukur pemasangan tracker awal secara terpisah. | Median maksimal 10 menit pada website yang telah terhubung. |
| Kualitas data | Percobaan berakhir dengan jejak valid dibagi semua percobaan berakhir pada tugas web dengan checkpoint dan runner baru. Laporkan jumlah data parsial. | Minimal 95% terlacak pada pilot. Nol preview atau sesi akun lain di hasil. |
| Uji ulang | Jumlah tim yang berhasil membandingkan dua putaran dari isu tanpa menyusun spreadsheet. | Minimal 2 dari 3 tim menyelesaikannya dalam pilot. |
| Rekrutmen | Sesi diterima dan selesai per sumber, dibandingkan dengan daftar uji. | Semua kasus uji cocok. Nol sesi untuk peserta yang gugur. |

### Protokol pembandingan

1. Gunakan salinan studi demo. Buat tugas dari `/products` dengan klik `[data-testid="add-to-cart"]`, kunjungan ke `/checkout`, lalu klik `#btn-confirm-order` hingga `/order-confirmed`. Gunakan navigasi Checkout di header. Simpan satu variasi dengan target salah untuk pengujian pre-flight. [Toko demo](../examples/demo-target/app.js) · [Navigasi](../examples/demo-target/index.html)
2. Minta lima peneliti menilai hasil dengan instruksi sama. Pakai dua set sesi dengan jumlah, jenis hambatan dan tingkat kesulitan sebanding. Tukar urutan alat dan set sesi antarpengguna untuk mengurangi efek belajar. Catat pengalaman sebelumnya dan perangkat. Gunakan data uji tanpa identitas pribadi.
3. Bandingkan UTest awal, UTest baru, dan Maze jika tersedia untuk jenis studi yang sama. Matikan hint, bantuan visual, pembatasan klik dan enforcement checkpoint saat mengukur perilaku alami. Uji mode dengan bantuan secara terpisah. Bila alat memakai format bukti berbeda, terima rujukan sesi dan waktu yang dapat diperiksa pengamat.
4. Rekam satu baris per percobaan berisi kode peneliti, alat dan paket, tanggal, skenario, urutan, detik setup, detik analisis, status selesai, bukti valid dan catatan. Cantumkan nilai mentah, median kasus selesai, jumlah gagal, dan ukuran sampel per alat. Tandai akses atau kemampuan yang belum diverifikasi sebagai “belum diuji”.
5. Ulangi setelah sprint 3 dan 5. Gunakan hasil lima peneliti sebagai petunjuk perbaikan. Bandingkan dengan Maze hanya pada putaran yang punya kondisi setara. Jika akses tertunda, tetap putuskan rilis dari perbandingan internal. Jika waktu membaik tetapi bukti kurang akurat, perbaiki penelusuran bukti dahulu.

## Batas rilis dan keputusan lanjutan

- Perluasan ini diusulkan setelah verifikasi MVP di [rencana awal](07-IMPLEMENTATION-PLAN.md). Perbarui spesifikasi produk, data dan kontrak terkait saat paket pekerjaan masuk implementasi. Masing-masing rilis melewati pemeriksaan teknis di [checklist](superpowers/plans/2026-12-19-utest-live-research.md#verifikasi-dan-rilis).
- Hentikan perluasan pilot jika preview memengaruhi hasil, hitungan lintas akun bercampur, status sukses berubah saat pengiriman ulang, atau bukti mengarah ke sesi keliru. Kembalikan versi aplikasi sebelumnya, pertahankan data dan periksa ulang studi terdampak sebelum membuka akses.
- Tinjau hasil audit Figma bila frame atau hotspot wajib hilang. Masukkan perbaikan impor yang terbukti menghambat studi ke backlog teratas. Tinjau metode riset baru, panel berbayar dan kolaborasi tim setelah pilot menjelaskan studi apa yang gagal dijalankan beserta frekuensinya.

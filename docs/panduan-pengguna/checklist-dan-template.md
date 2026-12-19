# Checklist dan Template Studi

Salin lembar ini untuk studi baru. Ganti teks dalam kurung siku dengan konteks risetmu dan hapus bagian yang tidak digunakan.

## Ringkasan studi

- **Nama studi:** [judul]
- **Target:** [URL situs atau nama prototipe]
- **Tujuan:** [hal yang ingin diketahui]
- **Pertanyaan utama:** [pertanyaan yang akan dijawab]
- **Peserta yang dicari:** [karakteristik relevan]
- **Jumlah responden rencana:** [jumlah dan alasannya]
- **Metode:** [web / prototipe Figma]
- **Data yang dikumpulkan:** [klik, replay, profil, SEQ, SUS, jawaban]
- **Pemilik studi:** [nama atau tim]

## Template tugas

Duplikasi bagian ini untuk tiap task.

### Task [nomor] — [judul singkat]

- **Tujuan pengguna:** [apa yang ingin dicapai]
- **Konteks awal:** [situasi yang peserta perlu tahu]
- **Instruksi:** [hasil yang diminta, tanpa menyebut langkah]
- **Lokasi mulai:** [URL atau layar]
- **Kondisi sukses:** [URL / elemen / teks / checkpoint / manual]
- **Nilai sukses:** [URL, teks, selector, atau checkpoint]
- **Petunjuk opsional:** [bantuan bila peserta tersendat]
- **SEQ:** [aktif / nonaktif]
- **Guardrail atau Auto-Hint:** [aturan dan alasan]
- **Risiko deteksi:** [variasi URL, teks dinamis, akun]

### Contoh — tambah barang ke keranjang

- **Tujuan pengguna:** memasukkan barang yang sesuai ke keranjang.
- **Konteks awal:** kamu ingin membeli satu barang untuk kebutuhan rumah.
- **Instruksi:** temukan barang yang cocok dan masukkan ke keranjang.
- **Kondisi sukses:** indikator keranjang berubah sesuai perilaku situs.
- **Petunjuk:** jika perlu, buka halaman barang dan cari pilihan untuk menambahkan barang.
- **Pemeriksaan Preview:** pastikan task tidak selesai sebelum barang masuk keranjang.

Contoh ini hanya pola penulisan. Sesuaikan dengan perilaku target yang sesungguhnya.

## Checklist sebelum Preview

### Target

- [ ] Target dapat dibuka dari browser peserta.
- [ ] URL dan origin sesuai.
- [ ] Situs web memiliki tracker terpasang dan terverifikasi.
- [ ] Prototipe memiliki screen, layar awal, dan hotspot yang disinkronkan.

### Task

- [ ] Judul ringkas dan tidak membocorkan jawaban.
- [ ] Konteks dan instruksi mudah dibedakan.
- [ ] Instruksi meminta tujuan, bukan jalur klik.
- [ ] URL atau layar mulai benar.
- [ ] Kondisi sukses sesuai perilaku target.
- [ ] Petunjuk memberi bantuan tanpa menjawab seluruh task jika keberhasilan mandiri penting.
- [ ] Checkpoint dan guardrail tidak memblokir alur yang benar.

### Peserta dan survei

- [ ] Consent menjelaskan data yang dikumpulkan bila diaktifkan.
- [ ] Profil hanya meminta data yang dibutuhkan.
- [ ] Pengaturan replay sesuai rencana dan sudah diberitahukan kepada peserta.
- [ ] SEQ, SUS, dan pertanyaan tambahan sesuai kebutuhan.
- [ ] Kuota responden dan undangan siap.

### Uji alur

- [ ] Selesaikan Preview dari awal hingga selesai.
- [ ] Pastikan task selesai pada kondisi yang benar.
- [ ] Coba petunjuk dan guardrail yang relevan.
- [ ] Periksa layout pada perangkat yang akan dipakai peserta.
- [ ] Perbaiki masalah sebelum Publish.

## Checklist sebelum mengirim tautan

- [ ] Studi berstatus aktif.
- [ ] Tautan membuka studi yang benar.
- [ ] Tautan sudah dicoba di jendela privat atau perangkat lain.
- [ ] Halaman welcome, consent, dan target dapat dibuka.
- [ ] Instruksi peserta siap.
- [ ] Kontak peneliti untuk kendala tersedia.

## Template undangan

**Subjek:** Undangan ikut uji coba penggunaan [nama produk]

Halo [nama],

Kami mempelajari cara orang menggunakan [deskripsi produk]. Kami mengundangmu untuk mencoba beberapa tugas melalui tautan berikut.

[tautan studi]

Sesi diperkirakan berlangsung sekitar [durasi]. Gunakan [perangkat atau browser] dan kerjakan sesuai cara yang terasa alami. Kami mengevaluasi produk, bukan kemampuanmu.

Studi ini akan mengumpulkan [jenis data, termasuk rekaman layar bila aktif]. [Jelaskan persetujuan dan cara menghubungi peneliti.] Partisipasi bersifat [sukarela atau ketentuan lain].

Terima kasih,

[nama peneliti atau tim]

Sebelum mengirim undangan, pastikan durasi, jenis data, privasi, dan pernyataan consent benar sesuai pengaturan studi.

## Template catatan temuan

| Kolom | Catatan |
|---|---|
| **Pengamatan** | [kejadian yang terlihat, tanpa dugaan penyebab] |
| **Task** | [nomor dan judul] |
| **Bukti** | [jumlah peserta, data tabel, catatan, waktu replay] |
| **Dampak** | [pengaruh pada penyelesaian task] |
| **Interpretasi** | [dugaan penyebab, tandai sebagai hipotesis] |
| **Usulan** | [perubahan yang bisa diuji] |
| **Prioritas** | [alasan frekuensi dan dampak] |

### Contoh

- **Pengamatan:** 2 dari 5 peserta membuka menu akun saat mencari keranjang.
- **Interpretasi:** akses keranjang mungkin kurang terlihat.
- **Usulan:** uji label dan posisi kontrol keranjang.

Bedakan bukti yang tercatat dengan interpretasi tim. Jika replay tersedia, simpan rujukan sesi dan titik waktu agar temuan dapat ditinjau lagi.
# Memulihkan sesi selesai yang belum terhitung

Gunakan prosedur ini setelah pembaruan runner ketika sesi lama mungkin sudah menyelesaikan semua tugas, tetapi statusnya masih terbuka. Pemulihan hanya berlaku untuk studi tanpa SUS dan tanpa pertanyaan akhir kustom.

1. Pastikan pemilik studi mengonfirmasi bahwa studi tidak memakai SUS atau pertanyaan akhir ketika sesi kandidat berlangsung.
2. Buat snapshot database dan catat status studi serta kuotanya.
3. Jalankan dry run. Ganti UUID studi dan cutoff UTC dengan nilai yang sudah disepakati.

   ```bash
   pnpm --filter @utest/api exec tsx src/db/recover-legacy-sessions.ts --study-id UUID-STUDI --before 2026-12-19T00:00:00Z
   ```

4. Periksa ID kandidat dan waktu tugas terakhir. Pastikan tidak ada drop-off, tugas yang hilang, sesi preview, atau tugas yang selesai setelah cutoff. Tinjau `closesStudy` karena apply dapat menutup studi yang sudah memenuhi kuota.
5. Setelah hasil dry run disetujui, terapkan hanya ID yang telah diperiksa.

   ```bash
   pnpm --filter @utest/api exec tsx src/db/recover-legacy-sessions.ts --study-id UUID-STUDI --before 2026-12-19T00:00:00Z --apply --session-ids UUID-SESI-1,UUID-SESI-2
   ```

6. Jalankan dry run lagi. Kandidat terpulihkan harus hilang dari daftar. Cocokkan angka selesai pada dashboard dan ekspor CSV/XLSX dengan snapshot.

Jika hasil tidak cocok, hentikan batch berikutnya dan gunakan snapshot untuk menyelidiki sesi terkait.

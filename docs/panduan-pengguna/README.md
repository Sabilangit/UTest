# Modul Praktik UTest

Panduan langkah demi langkah untuk merancang studi usability, membagikannya kepada peserta, lalu mengubah hasil menjadi temuan yang bisa ditindaklanjuti.

**Untuk siapa:** peneliti UX, desainer produk, PM, developer, atau siapa pun yang ingin mengetahui apakah pengguna bisa menyelesaikan tugas di situs atau prototipe.

**Waktu belajar:** sekitar 45–60 menit. Ikuti jalur demo untuk latihan pertama.

> Nama tombol di sini mengikuti antarmuka UTest saat panduan ditulis. Tampilan dapat berbeda antarversi. Jalur halaman disebutkan supaya kamu tetap dapat menemukan langkahnya.

## Peta belajar

| Bab | Hasil |
|---|---|
| [1. Coba demo](#1-coba-utest-tanpa-menyiapkan-studi) | Kenali alur peserta dan dashboard. |
| [2. Rancang studi](#2-rancang-studi-yang-bisa-dijawab-dengan-uji) | Tulis tujuan, kriteria peserta, dan ukuran keberhasilan. |
| [3. Siapkan target](#3-siapkan-target-pengujian) | Hubungkan situs atau impor prototipe Figma. |
| [4. Susun tugas](#4-susun-tugas-dan-survei) | Atur task, guardrail, SEQ, dan SUS. |
| [5. Publish](#5-pratinjau-dan-publikasikan-studi) | Periksa alur peserta dan bagikan tautan. |
| [6. Baca hasil](#6-baca-hasil-dan-buat-ringkasan) | Temukan hambatan dalam data dan buat laporan. |
| [7. Atasi kendala](#7-jika-sesuatu-tidak-berjalan) | Pecahkan masalah umum. |

Lembar kerja siap pakai ada di [checklist dan template](checklist-dan-template.md). Instruksi untuk peserta ada di [panduan peserta](panduan-peserta.md).

## Istilah yang akan ditemui

- **Studi** berisi target, daftar tugas, pengaturan peserta, dan hasil riset.
- **Task** adalah satu hal yang diminta dari peserta.
- **Kondisi keberhasilan** adalah aturan yang menandai task selesai. Kondisinya bisa berdasarkan URL, elemen, teks, checkpoint, atau penilaian manual.
- **Mission Bar** adalah panel instruksi pada situs target yang menampilkan konteks, petunjuk, dan progres tugas.
- **Preview** adalah percobaan peneliti. Sesi preview ditandai sebagai pratinjau dan tidak digabungkan sebagai sesi responden biasa.
- **SEQ** (*Single Ease Question*) menanyakan seberapa mudah satu task setelah selesai.
- **SUS** (*System Usability Scale*) adalah kuesioner sepuluh pernyataan untuk mengukur persepsi kegunaan sistem.
- **Guardrail** mengamati atau membatasi interaksi sesuai pengaturan studi.

---

## 1. Coba UTest tanpa menyiapkan studi

Mulai dengan demo untuk melihat layar peneliti, pengalaman peserta, dan analitik.

1. Jalankan UTest mengikuti [Mulai cepat di README](../../README.md#mulai-cepat). Pastikan PostgreSQL sehat, API terhubung ke database, dan server web aktif.
2. Buka terminal kedua di root repository lalu jalankan:

   ~~~bash
   pnpm seed:demo
   pnpm demo:target
   ~~~

3. Masuk ke http://localhost:5173/login dengan akun contoh yang disebutkan di [README](../../README.md#coba-studi-demo).
4. Dari **Daftar Studi**, pilih **Uji Usability Toko Online Demo**, lalu **Hasil**.
5. Di **Overview**, baca ringkasan, jumlah responden, completion rate, skor SUS, dan task dengan friksi utama.
6. Buka **Tabel Task** untuk membandingkan durasi, klik, petunjuk, dan status per peserta. Buka **SUS & Profil**, **Heatmap**, dan **Sesi & Replay** untuk melihat detail lain.
7. Di browser lain buka http://localhost:5173/t/demo-shop, lalu coba tugas sebagai peserta.

Demo ini ditujukan untuk database pengembangan lokal. Jangan bagikan akun demo sebagai akun produksi. Replay hanya terlihat bila perekaman aktif dan sesi memiliki data rekaman.

## 2. Rancang studi yang bisa dijawab dengan uji

Tulis tujuan satu kalimat sebelum membuat studi. Contoh, “Mengetahui apakah pembeli baru dapat menyelesaikan checkout tanpa bantuan.” Tujuan spesifik membantu menentukan tugas dan metrik.

### Tentukan peserta dan pertanyaan

Pilih peserta yang relevan dengan pengguna produk. Untuk toko online, misalnya orang yang pernah belanja daring tetapi belum pernah memakai toko yang diuji. Catat kriteria peserta agar tim memahami siapa yang diwakili hasilnya.

Tentukan jumlah responden berdasarkan tujuan, waktu, dan sumber peserta. Batas responden di studi membatasi pengumpulan, tetapi tidak menjamin semua orang menyelesaikan studi.

### Ubah tujuan menjadi tugas

Satu task sebaiknya menguji satu tujuan pengguna. Hindari menyebut tombol atau jalur yang ingin dievaluasi.

| Terlalu mengarahkan | Lebih netral |
|---|---|
| “Klik Produk, pilih barang A, lalu tekan Tambah.” | “Temukan barang yang cocok dan masukkan ke keranjang.” |
| “Buka Checkout dan tekan Konfirmasi.” | “Lanjutkan pembelian sampai pesanan berhasil dibuat.” |

Tambahkan **Konteks Awal** bila peserta perlu skenario atau peran. Konteks menjelaskan keadaan. Instruksi task menjelaskan tujuan.

### Pilih kondisi keberhasilan yang bisa diamati

- **URL Mengandung** untuk mengenali sebagian path, seperti /order-confirmed.
- **URL Persis** untuk satu alamat akhir.
- **Klik Elemen**, **Elemen Muncul**, atau **Teks Muncul** untuk keberhasilan yang terlihat di antarmuka.
- **Klik Tombol Berteks** untuk tombol dengan label yang stabil.
- **Tombol Selesai Manual** bila peneliti perlu menandai keberhasilan.
- Kondisi URL Regex untuk pola URL khusus.

Gunakan Visual Picker di Builder bila perlu memilih elemen atau titik pada target. Coba kondisinya di Preview. Perubahan URL, variasi bahasa, atau teks dinamis dapat mengubah deteksi.

## 3. Siapkan target pengujian

Pilih jenis target ketika membuat studi. Setup web dan Figma berbeda, lalu keduanya bertemu pada pengaturan task dan survei.

### Jalur A — Situs web

1. Pastikan situs dapat dibuka di browser peserta. Siapkan akun demo jika skenario membutuhkan login.
2. Buat studi web dan isi URL target dasar.
3. Di langkah **Setup & Pasang**, salin snippet tracker yang UTest tampilkan dan pasang di situs sesuai teknologinya.
4. Klik **Verifikasi**. Status terverifikasi menandakan tracker terdeteksi.
5. Gunakan Visual Picker untuk memilih elemen yang dibutuhkan kondisi task. Coba dari browser target melalui Preview.

**Hasil yang diharapkan:** situs dapat dibuka dan tracker terverifikasi. Jika verifikasi gagal, periksa lokasi snippet, URL target, dan aturan origin. Untuk deployment, minta bantuan pemilik situs atau developer.

### Jalur B — Prototipe Figma

1. Buat studi prototipe dan buka langkah **Setup & Screen**.
2. Di Figma Desktop, ikuti petunjuk pemasangan plugin di [README UTest Sync](../../packages/figma-plugin/README.md).
3. Masukkan URL server dan token sync dari langkah Setup di UTest. Pilih **Sync ke UTest**. Menu Figma dapat sedikit berbeda antarversi.
4. Pilih layar awal dan tambahkan hotspot untuk area interaksi.
5. Jalankan Preview sebagai peserta. Periksa perpindahan layar dan kondisi keberhasilan.

**Hasil yang diharapkan:** jumlah layar muncul di Setup, layar awal tersedia, dan hotspot dapat digunakan. Bila Sync gagal, lihat bagian [kendala umum](#7-jika-sesuatu-tidak-berjalan).

## 4. Susun tugas dan survei

Di langkah **Task**, tambahkan satu tugas untuk setiap tujuan pengguna. Isi judul singkat, konteks bila perlu, instruksi, petunjuk opsional, lokasi mulai, dan kondisi sukses.

Tulis instruksi yang berfokus pada hasil, bukan cara mencapai hasil. Petunjuk dapat membantu peserta yang buntu, tetapi keberhasilan dengan petunjuk perlu dibaca berbeda dari keberhasilan mandiri.

### Checkpoint dan navigasi bertahap

Tambahkan checkpoint saat keberhasilan memiliki beberapa langkah yang harus dikenali berurutan. Contoh checkout dapat memakai checkpoint “produk masuk keranjang”, “halaman pengiriman tampil”, dan “konfirmasi pesanan terlihat”. Uji setiap checkpoint di Preview agar alur tidak berhenti terlalu cepat.

### Guardrail dan Auto-Hint

- **Strict Guard** berguna mencegah aksi yang berbahaya atau tidak relevan pada skenario, seperti keluar akun pada situs demo.
- **Off-path guard** membantu menangani peserta yang keluar dari jalur halaman yang diharapkan.
- **Smart Friction dan Auto-Hint** menawarkan bantuan setelah sistem mendeteksi tanda kesulitan, misalnya klik berulang atau tidak ada kemajuan.

Gunakan pengaturan ini secara selektif karena dapat mengubah perilaku peserta. Catat yang diaktifkan dan uji tombol terblokir, navigasi, serta pemicu petunjuk di Preview.

### Profil, consent, SEQ, dan SUS

- Minta **profil responden** yang memang diperlukan untuk membandingkan kelompok.
- **Consent** menjelaskan penggunaan data dan rekaman. Aktifkan bila studi memerlukan persetujuan sebelum mulai.
- **SEQ** menilai kemudahan setelah satu task.
- **SUS** tampil di akhir studi jika diaktifkan. Peserta menjawab sepuluh pernyataan dengan skala 1–5. Pertahankan maksud pernyataan standar.
- **Pertanyaan kustom** sebaiknya ringkas dan tidak meminta data pribadi yang tidak dibutuhkan.

Pengaturan survei dan profil ada di opsi studi. Setelah task dan kuesioner siap, lanjutkan ke **Sebar**.

## 5. Pratinjau dan publikasikan studi

Klik **Preview** dan ikuti pengalaman peserta dari halaman welcome hingga beberapa task. Untuk web, periksa Mission Bar, kondisi sukses, bantuan, dan navigasi. Untuk prototipe, periksa layar dan hotspot.

Sebelum **Publish**, tinjau **Pre-Flight Check**. Syarat wajib mencakup setidaknya satu task valid, URL atau layar mulai, kondisi sukses, konfigurasi target yang valid, dan screen prototipe jika memakai Figma. Perbaiki semua syarat wajib yang belum terpenuhi.

### Checklist sebelum publikasi

- [ ] Tujuan riset dan kriteria peserta jelas.
- [ ] Situs atau prototipe dapat dibuka oleh peserta.
- [ ] Setiap task memiliki instruksi, lokasi mulai, dan kondisi sukses.
- [ ] Tracker terverifikasi atau layar awal dan hotspot siap.
- [ ] Guardrail tidak memblokir jalur yang benar.
- [ ] Consent, rekaman, profil, SEQ, dan SUS sesuai rencana.
- [ ] Alur peserta sudah dicoba dalam Preview.
- [ ] Kuota responden dan teks undangan sudah diperiksa.

Setelah publish, buka **Bagikan** dan salin tautan peserta. Coba tautan itu di jendela privat atau perangkat yang tidak masuk sebagai peneliti. Periksa welcome screen dan akses ke target sebelum mengirim undangan. Gunakan **Pause** untuk menghentikan penerimaan peserta baru sementara.

## 6. Baca hasil dan buat ringkasan

Mulai di **Overview**. Cari task yang tampak paling sulit, lalu periksa bukti rinci melalui tab lain.

| Area | Cara membaca |
|---|---|
| **Overview** | Tinjau jumlah sesi, completion rate, durasi, SUS, ringkasan, dan friksi utama. Angka agregat menunjukkan pola, bukan penyebab. |
| **Tabel Task** | Bandingkan waktu, klik, klik salah, petunjuk, SEQ, status, dan catatan per peserta. Bedakan sukses mandiri dengan sukses setelah petunjuk. |
| **Sintesis Isu** | Kelompokkan kejadian serupa. Catat bukti, dampak pada tugas, dan prioritas perbaikan. |
| **SUS & Profil** | Baca skor dan kategori bersama konteks peserta dan studi. |
| **Heatmap** | Cocokkan URL, task, dan viewport. Peta klik menunjukkan area perhatian, bukan otomatis penyebab masalah. |
| **Sesi & Replay** | Amati urutan interaksi dan catatan sesi. Replay memerlukan perekaman aktif saat sesi berlangsung. |

### Pisahkan pengamatan, interpretasi, dan usulan

1. **Pengamatan:** “Dua dari lima peserta membuka menu akun saat mencari keranjang.”
2. **Interpretasi:** “Akses ke keranjang mungkin kurang terlihat.”
3. **Usulan:** “Uji label Keranjang dengan penekanan visual lebih jelas.”

Catat jumlah peserta yang mengalami kejadian dan tautkan ke sesi terkait bila tersedia. Jangan menyebut dugaan penyebab sebagai fakta.

### Ekspor

Pilih **Ekspor** untuk Excel atau CSV. Pilih **Cetak PDF**, lalu dari dialog cetak browser gunakan **Save as PDF**. Periksa filter dan tab sebelum membagikan hasil, terutama bila laporan berisi informasi peserta.

## 7. Jika sesuatu tidak berjalan

| Gejala | Yang perlu diperiksa |
|---|---|
| API menyebut database disconnected | Pastikan Postgres sehat lewat docker compose ps dan DATABASE_URL mengarah ke database yang benar. Jika environment mengatur variabel sendiri, muat .env lokal sebelum server development. Lihat [Mulai cepat](../../README.md#mulai-cepat). |
| Verifikasi tracker gagal | Periksa snippet, ID studi, URL target, dan apakah tracker diblokir. Pastikan origin sesuai. |
| Halaman peserta kosong atau gagal mulai | Coba tautan dalam browser privat. Pastikan studi aktif, origin cocok, URL awal benar, dan akun demo tersedia bila dibutuhkan. |
| Task tidak ditandai selesai | Periksa URL mulai, selector, teks yang dicari, variasi URL setelah aksi, dan konfigurasi kondisi sukses. Coba lagi dengan Preview. |
| Guardrail memblokir jalur yang benar | Periksa allowlist, blocklist, pola URL, dan selector. Perbaiki aturan lalu ulangi Preview. |
| Hasil kosong atau sesi kurang | Periksa status studi, tautan, filter Analitik, dan apakah peserta mengirim sesi sampai selesai. Preview tidak dihitung sebagai sesi responden biasa. |
| Replay tidak ada | Perekaman harus aktif saat sesi dimulai. Sesi sebelumnya tidak otomatis mendapat rekaman. |
| Heatmap tidak sesuai harapan | Periksa filter task, URL, dan viewport. Data hanya ada untuk sesi yang mengirim event klik terkait. |
| Figma Sync gagal | Jalankan plugin di Figma Desktop. Periksa URL server, token sync, dan langkah impor manifest di [petunjuk plugin](../../packages/figma-plugin/README.md). |

## Lanjutkan

- Gunakan [checklist dan template](checklist-dan-template.md) untuk studi berikutnya.
- Bagikan [panduan peserta](panduan-peserta.md) kepada responden.
- Untuk detail teknis, lihat [spesifikasi UI](../06-UI-UX-SPEC.md) dan [kontrak API](../04-API-CONTRACT.md).

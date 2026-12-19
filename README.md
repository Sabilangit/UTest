---
title: UTest
sdk: docker
app_port: 4000
---

<div align="center">
  <h1>UTest</h1>
  <p><strong>Temukan di mana pengguna tersendat, dan tugas mana yang perlu diperbaiki lebih dulu.</strong></p>
  <p>Platform uji kegunaan tanpa moderator untuk situs web dan prototipe Figma.</p>
  <p>
    <img alt="TypeScript" src="https://img.shields.io/badge/TypeScript-3178C6?logo=typescript&amp;logoColor=white">
    <img alt="React 19" src="https://img.shields.io/badge/React-19-20232A?logo=react&amp;logoColor=61DAFB">
    <img alt="PostgreSQL" src="https://img.shields.io/badge/PostgreSQL-4169E1?logo=postgresql&amp;logoColor=white">
  </p>
  <p>
    <a href="#mulai-cepat">Mulai cepat</a> ·
    <a href="#coba-studi-demo">Studi demo</a> ·
    <a href="#dokumentasi-teknis">Dokumentasi teknis</a>
  </p>
</div>

![Dashboard UTest menampilkan ringkasan studi demo, skor SUS, tingkat penyelesaian, durasi rata-rata, dan tugas dengan friksi tertinggi.](docs/images/utest-analytics.webp)

*Dashboard analitik menggunakan data contoh dari studi Toko Online Demo.*

## Dari tugas ke temuan

1. **Rancang studi.** Pilih situs web atau prototipe Figma, susun tugas dan kondisi keberhasilan, lalu tentukan apakah peserta mengisi survei SUS atau pertanyaan tambahan.
2. **Pratinjau dan bagikan.** Uji alur sebagai peserta, lalu bagikan tautan studi. Peserta bisa mengerjakan tugas sendiri dengan instruksi, konteks, dan petunjuk di Mission Bar.
3. **Tinjau hasil.** Bandingkan keberhasilan mandiri dengan keberhasilan setelah petunjuk. Buka heatmap atau rekaman sesi untuk menyelidiki titik friksi, lalu ekspor hasil untuk tim.

| Kebutuhan riset | Fitur UTest |
| --- | --- |
| Menentukan kapan tugas dinyatakan berhasil | Visual Picker untuk memilih elemen di situs target, kondisi keberhasilan berdasarkan URL atau interaksi, serta layar dan hotspot pada prototipe. |
| Membantu peserta yang tersendat | Petunjuk manual dan otomatis, deteksi navigasi di luar jalur, serta Strict Guard yang bisa mencegah interaksi tertentu. |
| Membaca hasil kuantitatif dan kualitatif | Tingkat keberhasilan, durasi dan klik per tugas, penilaian kemudahan per tugas (SEQ), System Usability Scale (SUS), serta catatan dan sintesis isu. |
| Menelusuri kejadian dalam sesi | Heatmap klik, indikator rage click dan dead click, serta replay sesi web saat perekaman diaktifkan. |
| Membagikan temuan | Ekspor Excel dan CSV, serta laporan siap cetak yang bisa disimpan sebagai PDF dari browser. |

## Mulai cepat

Siapkan **Node.js 22** dan **pnpm 9** agar sesuai dengan toolchain [Dockerfile](Dockerfile), serta **Docker dengan Compose v2** untuk menjalankan PostgreSQL.

```bash
git clone https://github.com/Sabilangit/UTest.git
cd UTest

pnpm install --frozen-lockfile
test -f .env || cp .env.example .env
docker compose up -d --wait postgres

pnpm --filter @utest/shared build
pnpm --filter @utest/tracker build
pnpm db:migrate
pnpm dev
```

Buka [localhost:5173](http://localhost:5173) dan buat akun peneliti. API berjalan di port `4000`. Endpoint [`/api/health`](http://localhost:4000/api/health) mengembalikan `{"ok":true,"db":"connected"}` saat API terhubung ke PostgreSQL.

<details>
<summary>API mengembalikan 503</summary>

Periksa apakah layanan `postgres` berstatus sehat dengan `docker compose ps`. Jika terminal atau platform cloud sudah mengatur `DATABASE_URL`, nilai tersebut didahulukan oleh aplikasi. Untuk memakai database lokal, muat konfigurasi dari `.env` yang kamu siapkan dan jalankan ulang server.

```bash
set -a
. ./.env
set +a
pnpm db:migrate
pnpm dev
```

</details>

## Coba studi demo

Dengan aplikasi tetap berjalan, buka terminal kedua di root repo.

```bash
pnpm seed:demo
pnpm demo:target
```

1. Masuk di [localhost:5173/login](http://localhost:5173/login) memakai akun contoh `demo@utest.local` dengan kata sandi `Password123!`.
2. Buka **Uji Usability Toko Online Demo**, lalu pilih **Hasil** untuk melihat data contoh dari lima sesi.
3. Buka [halaman peserta demo](http://localhost:5173/t/demo-shop) untuk mencoba tugas login, menambah produk ke keranjang, dan checkout pada toko demo di port `5500`. Gunakan **Preview** di editor jika ingin mencoba alur tanpa menambah hasil studi.

> Akun dan data dari seed demo ditujukan untuk database pengembangan lokal.

## Struktur proyek

| Lokasi | Isi |
| --- | --- |
| [`apps/web`](apps/web) | Aplikasi peneliti dan peserta dengan React, Vite, dan Tailwind CSS. |
| [`apps/api`](apps/api) | API Hono, skema dan migrasi Drizzle ORM, pengolahan hasil, serta ekspor. |
| [`packages/tracker`](packages/tracker) | SDK situs target yang memuat tracker, Mission Bar, dan Visual Picker. |
| [`packages/shared`](packages/shared) | Tipe, validasi, dan perhitungan metrik yang dipakai bersama. |
| [`packages/figma-plugin`](packages/figma-plugin) | Plugin UTest Sync untuk mengirim frame dan hotspot atau mengekspor data prototipe. |
| [`examples/demo-target`](examples/demo-target) | Toko demo untuk mencoba alur peserta dan guardrail. |

### Perintah pengembangan

| Perintah | Fungsi |
| --- | --- |
| `pnpm build` | Membangun aplikasi, paket bersama, dan SDK. |
| `pnpm typecheck` | Memeriksa tipe TypeScript di workspace. |
| `pnpm test` | Menjalankan tes workspace setelah build. |
| `pnpm --filter @utest/figma-plugin build` | Membangun plugin Figma ke folder `dist` paket tersebut. |

Untuk deployment, [Dockerfile](Dockerfile) membangun web, API, dan SDK dalam satu image aplikasi, lalu menjalankan migrasi saat container dimulai. Siapkan PostgreSQL terpisah, atur `DATABASE_URL`, `APP_URL` publik, dan `JWT_SECRET` khusus deployment. Lihat [contoh variabel lingkungan](.env.example) untuk daftar lengkap.

## Dokumentasi teknis

- [Modul Praktik UTest](docs/panduan-pengguna/README.md) — panduan untuk peneliti dan peserta, dari rancangan studi sampai membaca hasil.
- [Arsitektur dan deployment](docs/02-ARCHITECTURE.md)
- [Skema database](docs/03-DATABASE-SCHEMA.md)
- [Kontrak REST API](docs/04-API-CONTRACT.md)
- [Tracker SDK, Mission Bar, dan Visual Picker](docs/05-TRACKER-SDK-SPEC.md)
- [Spesifikasi UI dan analitik](docs/06-UI-UX-SPEC.md)
- [Skenario demo dan verifikasi](docs/07-IMPLEMENTATION-PLAN.md)

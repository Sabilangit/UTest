# `04-API-CONTRACT.md` — REST API & Ingestion Contract: UTest

## 1. Konvensi Umum

* **Base URL:** Satu origin dengan frontend (`APP_URL`, misal `https://utest.domain-kamu.com` atau `http://localhost:4000`).
* **Format Data:** `application/json; charset=utf-8` (endpoint *ingestion*, *mission-hint*, & *picker/select* juga wajib menerima `text/plain` berisi JSON).
* **Autentikasi Peneliti (Dashboard):** Cookie `utest_auth` (`HttpOnly`, `SameSite=Lax`, `Path=/`, `Max-Age=604800`, `Secure` aktif otomatis jika `APP_URL` `https://`).
* **Autentikasi Responden:** `sessionToken` pada body JSON (`POST`) atau query parameter (`GET`).
* **Format Error Standar:**
```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Penjelasan singkat error",
    "details": {}
  }
}
```
* **Kode Error Standar:** `UNAUTHORIZED` (401), `FORBIDDEN` (403), `NOT_FOUND` (404), `CONFLICT` (409), `VALIDATION_ERROR` (400), `STUDY_NOT_ACTIVE` (403), `STUDY_QUOTA_REACHED` (403), `RATE_LIMITED` (429), `INTERNAL_ERROR` (500).

---

## 2. Auth Endpoints (`/api/auth`)

| Method | Path | Auth | Deskripsi |
| :--- | :--- | :--- | :--- |
| `POST` | `/api/auth/register` | Publik | Daftar akun peneliti baru & set cookie |
| `POST` | `/api/auth/login` | Publik | Login email & password, set cookie |
| `POST` | `/api/auth/logout` | Cookie | Hapus cookie `utest_auth` |
| `GET` | `/api/auth/me` | Cookie | Ambil profil peneliti yang sedang login |

---

## 3. Study, Task, Picker, Preview, & Survey Builder Endpoints (`/api/studies`)

Semua endpoint di grup ini **wajib** memakai `requireAuth` dan memverifikasi `studies.userId === user.id`.

### A. Studies & Lifecycle

| Method | Path | Deskripsi |
| :--- | :--- | :--- |
| `GET` | `/api/studies` | List semua studi milik peneliti + ringkasan (`sessionCount` non-preview, `completedCount`, `maxRespondents`, `completionRate`, `avgSusScore`, `status`) |
| `POST` | `/api/studies` | Buat studi baru (`template?: 'blank' \| 'web_sus_3tasks'`, `maxRespondents?: number \| null`) |
| `GET` | `/api/studies/:studyId` | Detail studi lengkap (`maxRespondents`, `verifiedAt`, `previewRunAt`, `profileFields`, `demoAccount*`, `missions[]` termasuk `contextText` & `guardrailConfig`, `surveyQuestions[]`, `snippets: { html, nextjs }`, `shareUrl`) |
| `PATCH` | `/api/studies/:studyId` | Update metadata, `baseUrl`, `maxRespondents`, `profileFields` (maks 5), `demoAccount*`, welcome/thank-you copy, & toggles |
| `PATCH` | `/api/studies/:studyId/status` | Ubah status (`draft`, `active`, `paused`, `closed`). Validasi wajib: minimal 1 task sebelum `active` |
| `POST` | `/api/studies/:studyId/duplicate` | **Duplicate Study:** Kloning studi (termasuk `missions`, `contextText`, `guardrailConfig`, & `surveyQuestions`) ke draft baru tanpa data sesi |
| `POST` | `/api/studies/:studyId/preview` | **Mulai Mode Preview / Dry Run:** Set `studies.previewRunAt = NOW()`, buat sesi sementara (`isPreview: true`, `participantSeq: null`); kembalikan `{ previewToken, welcomePreviewUrl }` |
| `DELETE` | `/api/studies/:studyId` | Hapus studi beserta seluruh data terkait (`CASCADE`) |
| `GET` | `/api/studies/:studyId/verify-status` | Cek status `verifiedAt` untuk polling verifikasi |

### B. Visual Element Picker Session

| Method | Path | Deskripsi |
| :--- | :--- | :--- |
| `POST` | `/api/studies/:studyId/picker-session` | Body `{ targetUrl?: string, purpose?: 'success_target' \| 'guardrail_selector' }`. Membuat `pickerToken` (TTL 10 menit di `picker-store.ts`), kembalikan `{ pickerToken, pickerUrl }` |
| `GET` | `/api/studies/:studyId/picker-session/:pickerToken` | Polling dari Task Builder: `{ status: 'pending' }` atau `{ status: 'picked', selector, pageUrl, elementTag, elementText }` |

### C. Missions (Tasks) & Survey Questions

| Method | Path | Deskripsi |
| :--- | :--- | :--- |
| `POST` | `/api/studies/:studyId/missions` | Tambah task baru (`title`, `contextText`, `instruction`, `hintText`, `guardrailConfig`, `startUrl`, `successType`, `successValue`, opsi SEQ & teks) |
| `PATCH` | `/api/studies/:studyId/missions/:missionId` | Update task termasuk `contextText` dan `guardrailConfig` (Mode A/B/C) |
| `PUT` | `/api/studies/:studyId/missions/reorder` | Urutkan ulang task: `{ "orderedIds": ["uuid-2", "uuid-1"] }` |
| `DELETE` | `/api/studies/:studyId/missions/:missionId` | Hapus task dan rapikan `orderIndex` |
| `PUT` | `/api/studies/:studyId/survey-questions` | Sinkronisasi daftar pertanyaan kustom (`upsert` + urutan) |

---

## 4. Public Participant, Runner, & Picker Endpoints (`/api/public`)

### A. Entry Responden (Same-Origin dari `apps/web`)

| Method | Path | Deskripsi |
| :--- | :--- | :--- |
| `GET` | `/api/public/studies/:shortCode` | Query opsional `?previewToken=...`. Welcome Screen, `profileFields`, status, `isQuotaReached`, jumlah task, `enableSus`, pertanyaan kustom |
| `POST` | `/api/public/sessions` | Mulai sesi baru (`shortCode`, `participantName`, `participantProfile`, `viewportW`, `viewportH`, `previewToken?`). Tolak `STUDY_QUOTA_REACHED` (403) jika bukan preview dan kuota penuh |
| `POST` | `/api/public/sessions/:sessionToken/survey` | Kirim jawaban SUS (`susAnswers: number[10]`) & pertanyaan kustom, hitung `susScore`, tandai sesi `completed`, cek auto-close `maxRespondents` |

### B. Komunikasi dari `tracker.js` / `runner.js` / `picker.js` (Cross-Origin dari Web Target)

| Method | Path | Deskripsi |
| :--- | :--- | :--- |
| `POST` | `/api/public/verify` | Ping `?utest_verify=1`, validasi `Origin`, isi `studies.verifiedAt = NOW()` |
| `POST` | `/api/public/picker/select` | Terima `{ pickerToken, selector, pageUrl, elementTag, elementText }` dari `picker.js` |
| `GET` | `/api/public/runner/config?sessionToken=...` | Mengembalikan `isPreview`, state sesi, `demoAccount`, daftar task lengkap dengan **`contextText`**, `instruction`, `hintText`, `guardrailConfig`, `usedHint`, `hintSource`, feature flags, dan `returnUrl` |
| `POST` | `/api/public/sessions/mission-hint` | Mencatat pembukaan petunjuk (Manual maupun Auto-Hint Guardrail) secara real-time & idempoten |
| `POST` | `/api/public/sessions/mission-state` | Melaporkan `status` (`success` / `give_up`), `durationMs`, `clickCount`, `wrongClickCount`, `offPathCount`, `rageClickCount`, `deadClickCount`, `usedHint`, `hintSource`, `hintUsedAtMs`, `seqScore`, `feedbackText`, dan memajukan ke task berikutnya |

**`POST /api/public/sessions/mission-hint`**
```json
{
  "sessionToken": "b8F2...",
  "missionId": "mission-uuid-1",
  "source": "auto_strict_guard",
  "timestampMs": 1765872015400,
  "triggerDetail": "button#btn-logout-trap"
}
```

---

## 5. Public Ingestion Endpoints (`/api/public/ingest`)

Menerima `Content-Type: application/json` dan `text/plain` (`sendBeacon`), selalu memperbarui `sessions.lastActivityAt = NOW()`. Untuk sesi `isPreview === true`, validasi payload lalu balas `{ ok: true }` tanpa menulis ke database.

* **`POST /api/public/ingest/clicks`**: Batch maks 100 event klik (`isWrongClick`, `isRageClick`, `isDeadClick`).
* **`POST /api/public/ingest/replay`**: Upload chunk `rrweb` terkompresi gzip.

---

## 6. Analytics, Report Tables, Sessions, Heatmap, Replay, & Export (`/api/studies/:studyId/...`)

Semua endpoint di bawah wajib `requireAuth` + cek kepemilikan + `resolveExpiredDropOffs(studyId)` + mengecualikan `isPreview === true`.

| Method | Path | Deskripsi |
| :--- | :--- | :--- |
| `GET` | `/api/studies/:studyId/analytics` | Overview KPI, kuota (`completedCount`, `maxRespondents`), `narrativeSummary`, funnel (`unassistedSuccess`, `assistedSuccess`, `giveUp`, `dropOff`), total wrong/rage/dead clicks, SEQ, SUS |
| `GET` | `/api/studies/:studyId/reports/tables` | Data siap render: `narrativeSummary`, `profiles`, `tasks[].issueSummary` (termasuk `issueFlaggedCount` untuk badge pemilih task), `tasks[].quantitative` (termasuk `maxDurationSec` untuk micro-bar), `tasks[].qualitative`, dan `sus` (`rawTable`, `calculationTable`) |
| `PATCH` | `/api/studies/:studyId/mission-results/:resultId/qualitative` | Inline edit `usabilityIssue` & `researcherNote` peneliti |
| `GET` | `/api/studies/:studyId/heatmap` | Query: `?pageUrl=...&viewportBucket=desktop&missionId=optional` |
| `POST` | `/api/studies/:studyId/snapshots` | Upload screenshot manual (`multipart/form-data`, maks 2 MB) |
| `GET` | `/api/studies/:studyId/snapshots/:snapshotId/asset` | Asset gambar manual atau JSON `FullSnapshot` |
| `GET` | `/api/studies/:studyId/sessions` | Daftar sesi non-preview dengan paginasi |
| `POST` | `/api/studies/:studyId/sessions/bulk-delete` | **Hapus Sesi Massal / Reset:** Hapus sesi terpilih (`sessionIds[]`) atau reset seluruh sesi non-preview (`deleteAll: true`) + rapikan ulang `participantSeq` |
| `DELETE` | `/api/studies/:studyId/sessions/:sessionId` | **Hapus Sesi Individu** (`CASCADE`) + rapikan ulang `participantSeq` |
| `GET` | `/api/studies/:studyId/sessions/:sessionId/replay` | Event `rrweb` lengkap + `missionMarkers` (`task_start`, `hint_opened`, `wrong_click`, `off_path`, `rage_click`, `task_end`) + `missionResults` |
| `GET` | `/api/studies/:studyId/export.csv` | Unduh CSV (`?type=all\|profiles\|quantitative\|qualitative\|sus_raw\|sus_calc&missionId=optional`) |
| `GET` | `/api/studies/:studyId/export.xlsx` | **Unduh Excel Multi-Sheet (`.xlsx`)** dengan rumus Excel aktif |

## Verifikasi runtime tugas web

- `GET /api/studies/:studyId/preflight` membutuhkan kepemilikan studi dan mengembalikan `{ missions: [{missionId, state, reachedIds, manual, previewPath?, lastCheckedAt}] }`. Status mengikuti percobaan preview terbaru yang menargetkan tugas.
- `GET /api/public/runner/config` menyertakan `configVersion` pada setiap tugas web.
- `POST /api/public/sessions/mission-trace` menerima `{ sessionToken, trace }`. Jejak memuat `missionId`, `configVersion`, `revision`, `runnerReadyAtMs`, `reached: [{checkpointId, timestampMs}]`, `outcome?`, `endedAtMs?`, dan `previewPath?`. Path hanya tersedia untuk preview. Waktu memakai epoch milidetik. Pengiriman ulang revisi yang sama aman.

### Analisis checkpoint peserta

- Endpoint jejak menerima progres sesi peserta web yang punya checkpoint. Outcome terminal ikut pada properti opsional `trace` di `POST /api/public/sessions/mission-state`.
- `GET /api/studies/:studyId/missions/:missionId/checkpoints` mendukung segmentasi analitik yang sama, `checkpointId` untuk bukti dan `page` berbasis nol. Hasil menyertakan total terminal, jejak lengkap, parsial, tidak tersedia, dan aktif.

### Uji ulang dari isu

`POST /api/studies/:studyId/issues/:issueId/retests` menerima `{ missionId, requestId }`, keduanya UUID. Respons berisi `{ studyId, missionId }` dari draft turunan. Request ID yang sama mengembalikan draft sebelumnya. `GET /api/studies/:studyId/retest` memuat perbandingan pada studi turunan. `GET /api/studies/:studyId/issues` menyertakan tautan uji ulang.

### Penyaring dan sumber undangan

`PATCH /api/studies/:studyId` menerima `screeningRules: [{ fieldId, acceptedValues }]` untuk field pilihan wajib. Aturan bersifat privat. `POST /api/public/sessions` menerima `inviteSource` opsional dan mengembalikan `SCREENED_OUT` untuk profil yang tidak lolos. Analitik menyertakan jumlah mulai dan selesai per tautan.

### Kuota segmen

`PATCH /api/studies/:studyId` menerima `segmentQuota: { fieldId, limits } | null` untuk draft sebelum ada sesi peserta. Batas per opsi harus positif. Jika ada batas global, jumlah batas opsi harus sama dengannya. Saat reservasi segmen penuh, endpoint mulai sesi mengembalikan 403 `SEGMENT_FULL`. Reservasi aktif berakhir setelah 30 menit tanpa aktivitas. Ringkasan analitik menampilkan kapasitas seluruh studi.

import { useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  BarChart3,
  CheckCircle2,
  Download,
  Layers,
  Link2,
  MousePointerClick,
  Play,
  Puzzle,
  Route,
  ShieldCheck,
  Upload,
} from 'lucide-react';
import { Modal } from '../../../components/Modal.js';
import { Button } from '../../../components/ui/index.js';

export const PROTO_ONBOARDING_STORAGE_KEY = 'utest_proto_onboarding_seen_v1';

interface PrototypeOnboardingModalProps {
  open: boolean;
  onClose: (dontShowAgain: boolean) => void;
  onJumpToStep: (step: 1 | 2 | 3 | 4) => void;
}

interface GuideStep {
  num: number;
  shortTitle: string;
  title: string;
  targetStep?: 1 | 2 | 3 | 4;
  targetLabel?: string;
  icon: typeof Layers;
  summary: string;
  content: React.ReactNode;
}

const GUIDE_STEPS: GuideStep[] = [
  {
    num: 1,
    shortTitle: 'Siapkan Figma',
    title: '1. Siapkan File Figma agar Terbaca Sempurna',
    targetStep: 1,
    targetLabel: 'Ke Step 1',
    icon: Layers,
    summary:
      'Pastikan struktur halaman dan interaksi di Figma mengikuti aturan ini supaya semua screen & hotspot masuk tanpa error.',
    content: (
      <div className="space-y-3 text-xs text-ios-ink">
        <ul className="space-y-2">
          <li className="flex items-start gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" aria-hidden="true" />
            <span>
              <strong>Satu halaman aktif:</strong> letakkan semua frame & overlay yang saling terhubung pada 1 Page yang sama (langsung di page atau di dalam 1 level <code className="font-mono px-1 rounded bg-ios-fill">SECTION</code>).
            </span>
          </li>
          <li className="flex items-start gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" aria-hidden="true" />
            <span>
              <strong>Trigger wajib <code className="font-mono px-1 rounded bg-ios-fill">On click</code>:</strong> interaksi <code className="font-mono px-1 rounded bg-ios-fill">On hover</code>, <code className="font-mono px-1 rounded bg-ios-fill">Mouse down</code>, dan <code className="font-mono px-1 rounded bg-ios-fill">After timeout</code> tidak dijadikan hotspot utama.
            </span>
          </li>
          <li className="flex items-start gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" aria-hidden="true" />
            <span>
              <strong>Pasang di tombol/elemen dalam:</strong> jangan pasang klik navigasi langsung di root frame utama.
            </span>
          </li>
          <li className="flex items-start gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" aria-hidden="true" />
            <span>
              <strong>Hindari <code className="font-mono px-1 rounded bg-ios-fill">Conditional</code> untuk pindah screen:</strong> gunakan aksi langsung <code className="font-mono px-1 rounded bg-ios-fill">Navigate to</code>, <code className="font-mono px-1 rounded bg-ios-fill">Open overlay</code>, <code className="font-mono px-1 rounded bg-ios-fill">Back</code>, atau <code className="font-mono px-1 rounded bg-ios-fill">Close overlay</code>.
            </span>
          </li>
          <li className="flex items-start gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" aria-hidden="true" />
            <span>
              <strong>Flow Starting Point:</strong> pasang titik mulai pada layar pertama (mis. Login / Beranda) agar urutan Screen 1 langsung benar.
            </span>
          </li>
        </ul>

        <div className="p-3 rounded-xl bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/60 flex items-start gap-2 text-[11.5px] text-amber-900 dark:text-amber-200">
          <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" aria-hidden="true" />
          <span>
            Aksi <code className="font-mono">Change to</code> (ganti varian komponen lokal) dan <code className="font-mono">Scroll to</code> otomatis diabaikan agar tidak menimbulkan hotspot palsu.
          </span>
        </div>
      </div>
    ),
  },
  {
    num: 2,
    shortTitle: 'Impor Screen',
    title: '2. Pilih Cara Impor Screen ke UTest',
    targetStep: 1,
    targetLabel: 'Buka Impor',
    icon: Download,
    summary:
      'Ada 3 metode di Step 1. Untuk akun Figma gratis/Starter, selalu utamakan Plugin Figma.',
    content: (
      <div className="space-y-3 text-xs text-ios-ink">
        <div className="grid grid-cols-1 gap-2.5">
          <div className="p-3 rounded-xl border border-ios-sep-strong bg-ios-fill-secondary space-y-1">
            <div className="flex items-center gap-1.5 font-semibold">
              <Puzzle className="w-3.5 h-3.5" aria-hidden="true" />
              Plugin Figma (Rekomendasi · Gratis & Tanpa Rate Limit)
            </div>
            <ol className="list-decimal pl-4 space-y-0.5 text-ios-secondary">
              <li>Klik tombol <strong>Unduh Plugin Figma (.zip)</strong> di Step 1 lalu ekstrak.</li>
              <li>Di <strong>Figma Desktop</strong>: <code className="font-mono">Plugins → Development → Import plugin from manifest...</code> → pilih <code className="font-mono">manifest.json</code>.</li>
              <li>Di UTest klik <strong>Buat Token Sync</strong>, salin URL Server & Token ke plugin, lalu klik <strong>Sync ke UTest</strong>.</li>
              <li><em>Mode offline:</em> di plugin klik <strong>Unduh JSON</strong> → <strong>Simpan File JSON</strong>, lalu di UTest klik <strong>Unggah File JSON</strong>.</li>
            </ol>
          </div>

          <div className="p-3 rounded-xl border border-ios-sep bg-ios-surface space-y-1">
            <div className="flex items-center gap-1.5 font-semibold">
              <Link2 className="w-3.5 h-3.5" aria-hidden="true" />
              Link Figma (REST API · Cocok Akun Pro / Education / Org)
            </div>
            <p className="text-ios-secondary">
              Tempel link file Figma + Personal Access Token (scope baca file) → klik <strong>Muat Daftar Frame</strong> → centang semua frame → klik <strong>Impor</strong>. Token tidak disimpan di server.
            </p>
          </div>

          <div className="p-3 rounded-xl border border-ios-sep bg-ios-surface space-y-1">
            <div className="flex items-center gap-1.5 font-semibold">
              <Upload className="w-3.5 h-3.5" aria-hidden="true" />
              Upload Gambar Manual
            </div>
            <p className="text-ios-secondary">
              Unggah PNG/JPG/WebP (maks 3 MB per gambar) lalu gambar area klik langsung di kanvas Step 2.
            </p>
          </div>
        </div>

        <div className="p-3 rounded-xl border border-emerald-200 dark:border-emerald-800/60 bg-emerald-50/70 dark:bg-emerald-950/30 text-[11.5px] text-emerald-900 dark:text-emerald-200">
          <strong>Tips Re-sync:</strong> saat revisi desain, selalu gunakan mode <strong>Perbarui (aman untuk Task)</strong> agar ID screen, hotspot manual, dan Task yang sudah dibuat tidak putus.
        </div>
      </div>
    ),
  },
  {
    num: 3,
    shortTitle: 'Cek Koneksi',
    title: '3. Bereskan Peringatan Flow Health di Kanvas',
    targetStep: 2,
    targetLabel: 'Ke Step 2',
    icon: MousePointerClick,
    summary:
      'Di bagian atas kanvas Step 2, banner kuning Flow Health membantu mendeteksi alur yang terputus sebelum responden mencoba.',
    content: (
      <div className="space-y-2.5 text-xs text-ios-ink">
        <div className="p-3 rounded-xl border border-amber-200 dark:border-amber-800/60 bg-amber-50/60 dark:bg-amber-950/30 space-y-1.5">
          <div>
            <strong className="text-amber-900 dark:text-amber-200">Tanpa tujuan:</strong>{' '}
            <span className="text-ios-secondary">
              hotspot belum punya screen tujuan (atau tujuannya terhapus). Klik tombol <strong>Perbaiki Semua</strong> untuk mengisi tujuan, mengubah ke <em>Back / Tutup Overlay</em>, atau menghapus sekaligus.
            </span>
          </div>
          <div>
            <strong className="text-amber-900 dark:text-amber-200">Buntu:</strong>{' '}
            <span className="text-ios-secondary">
              screen belum punya tombol keluar dan belum menjadi target sukses <code className="font-mono">Sampai di Screen</code>. Tambahkan hotspot keluar, atau jadikan layar itu target Task.
            </span>
          </div>
          <div>
            <strong className="text-amber-900 dark:text-amber-200">Tak terhubung:</strong>{' '}
            <span className="text-ios-secondary">
              tidak ada screen lain yang mengarah ke layar ini. Hubungkan dari menu/tombol di screen lain, atau jadikan <em>Screen Mulai</em>.
            </span>
          </div>
        </div>

        <p className="text-ios-secondary">
          Di kanvas kamu juga bisa klik <strong>Gambar Hotspot</strong> untuk menambah area klik baru, geser/tarik sudut kotak untuk menyesuaikan ukuran, dan <strong>klik 2x</strong> hotspot untuk melompat cepat ke screen tujuannya.
        </p>
      </div>
    ),
  },
  {
    num: 4,
    shortTitle: 'Rekam Alur',
    title: '4. Buat Task & Rekam Alur di Prototype',
    targetStep: 2,
    targetLabel: 'Buka Step 2',
    icon: Route,
    summary:
      'Daripada memilih screen satu per satu dari dropdown, cukup mainkan prototype secara langsung untuk membuat alur & langkah Task.',
    content: (
      <div className="space-y-3 text-xs text-ios-ink">
        <ol className="list-decimal pl-4 space-y-1.5 text-ios-secondary">
          <li>
            Klik <strong>Tambah Task</strong>, isi <em>Judul</em>, <em>Konteks Awal</em> (cerita situasi responden), dan <em>Instruksi Tugas</em>.
          </li>
          <li>
            Klik tombol <strong>Rekam Alur di Prototype</strong> (indikator titik merah) di kartu <em>Screen & Target Sukses</em> — panel kanan langsung pindah ke tab <strong>Uji Live</strong> dan mulai merekam.
          </li>
          <li>
            Klik tombol-tombol pada layar prototype dari awal sampai layar tujuan seperti responden asli.
          </li>
          <li>
            Klik <strong>Terapkan Alur (N)</strong> untuk mengisi otomatis <em>Screen Mulai</em>, <em>Screen Tujuan</em>, <em>Off-Path Guard</em>, dan daftar <strong>Langkah Alur (Checkpoints)</strong>.
          </li>
          <li>
            Tersedia juga tombol cepat <strong>Set Mulai</strong>, <strong>Set Tujuan</strong>, dan <strong>Target Hotspot</strong>.
          </li>
        </ol>

        <div className="p-3 rounded-xl border border-ios-sep bg-ios-fill-secondary text-[11.5px] text-ios-secondary space-y-1">
          <div>
            <strong className="text-ios-ink">Wajib lewati & Urutan:</strong> aktifkan <em>Wajib lewati</em> bila responden harus mengunjungi langkah tertentu sebelum task dianggap selesai, lalu pilih <em>Urutan bebas</em> atau <em>Harus berurutan</em>.
          </div>
          <div>
            <strong className="text-ios-ink">Cek Ketercapaian:</strong> badge hijau <code className="font-mono">Jalur terpendek: X klik</code> memastikan target benar-benar bisa dicapai dari Screen Mulai.
          </div>
        </div>
      </div>
    ),
  },
  {
    num: 5,
    shortTitle: 'Uji & Guardrail',
    title: '5. Guardrail, Preview & Pre-Flight Check',
    targetStep: 2,
    targetLabel: 'Ke Step 2',
    icon: ShieldCheck,
    summary:
      'Uji sendiri sebelum menyebarkan link agar responden tidak tersesat dan data tetap bersih.',
    content: (
      <div className="space-y-3 text-xs text-ios-ink">
        <ul className="space-y-2 text-ios-secondary">
          <li className="flex items-start gap-2">
            <Play className="w-3.5 h-3.5 text-violet-600 dark:text-violet-400 shrink-0 mt-0.5" aria-hidden="true" />
            <span>
              <strong className="text-ios-ink">Uji Task Ini / Preview:</strong> membuka Mode Preview yang tidak masuk ke statistik, kuota responden, atau export Excel/CSV.
            </span>
          </li>
          <li className="flex items-start gap-2">
            <ShieldCheck className="w-3.5 h-3.5 text-ios-ink shrink-0 mt-0.5" aria-hidden="true" />
            <span>
              <strong className="text-ios-ink">Guardrail Opsional:</strong> buka accordion <em>Guardrail & Auto-Hint</em> untuk mengaktifkan <strong>Strict Guard</strong> (cegat hotspot jebakan), <strong>Smart Friction</strong> (buka petunjuk otomatis saat missclick/idle), dan <strong>Off-Path Guard</strong>.
            </span>
          </li>
          <li className="flex items-start gap-2">
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" aria-hidden="true" />
            <span>
              <strong className="text-ios-ink">Pre-Flight Check:</strong> saat klik <strong>Publish</strong>, UTest otomatis memastikan semua referensi screen & hotspot pada setiap Task masih valid (tidak terhapus).
            </span>
          </li>
        </ul>
      </div>
    ),
  },
  {
    num: 6,
    shortTitle: 'Sebar & Hasil',
    title: '6. Sebarkan Link & Pantau Analitik',
    targetStep: 4,
    targetLabel: 'Ke Step 4',
    icon: BarChart3,
    summary:
      'Atur survei SUS di Step 3 (opsional), lalu bagikan link atau QR code dari Step 4.',
    content: (
      <div className="space-y-3 text-xs text-ios-ink">
        <ul className="space-y-2 text-ios-secondary">
          <li className="flex items-start gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" aria-hidden="true" />
            <span>
              <strong className="text-ios-ink">Sesuaikan perangkat:</strong> untuk frame desktop (1440px) sebaiknya pilih kebijakan <em>Desktop Only</em> agar tombol tidak terlalu kecil di HP. Untuk frame mobile (390px), responden desktop otomatis diberi opsi QR untuk pindah ke HP.
            </span>
          </li>
          <li className="flex items-start gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" aria-hidden="true" />
            <span>
              <strong className="text-ios-ink">Ingat simpan perubahan:</strong> sebelum menutup tab atau membagikan link, pastikan status di header bertuliskan <em>Tersimpan</em> (atau tekan <code className="font-mono px-1 rounded bg-ios-fill">Ctrl/Cmd + S</code>).
            </span>
          </li>
          <li className="flex items-start gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" aria-hidden="true" />
            <span>
              <strong className="text-ios-ink">Baca hasil:</strong> di halaman Analitik kamu bisa melihat tingkat keberhasilan (<em>Unassisted vs Assisted</em>), skor SEQ & SUS, jejak checkpoint, session replay, serta heatmap per screen.
            </span>
          </li>
        </ul>
      </div>
    ),
  },
];

export function PrototypeOnboardingModal({
  open,
  onClose,
  onJumpToStep,
}: PrototypeOnboardingModalProps) {
  const [activeIdx, setActiveIdx] = useState(0);
  const [dontShowAgain, setDontShowAgain] = useState(true);

  const stepDef = GUIDE_STEPS[activeIdx] ?? GUIDE_STEPS[0];
  const Icon = stepDef.icon;
  const isFirst = activeIdx === 0;
  const isLast = activeIdx === GUIDE_STEPS.length - 1;

  const handleClose = () => onClose(dontShowAgain);

  return (
    <Modal
      open={open}
      title="Panduan Studi Prototype Figma"
      onClose={handleClose}
      maxWidthClass="max-w-2xl"
    >
      <div className="space-y-4">
        {/* Step Pill Navigation */}
        <div
          className="flex items-center gap-1.5 overflow-x-auto pb-1"
          role="tablist"
          aria-label="Bab panduan prototype"
        >
          {GUIDE_STEPS.map((item, idx) => {
            const active = idx === activeIdx;
            const visited = idx < activeIdx;
            return (
              <button
                key={item.num}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setActiveIdx(idx)}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-medium whitespace-nowrap border cursor-pointer transition-colors ${
                  active
                    ? 'bg-ios-primary text-ios-primary-fg border-ios-primary'
                    : visited
                      ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800/60'
                      : 'bg-ios-surface text-ios-secondary border-ios-sep hover:text-ios-ink hover:bg-ios-fill-secondary'
                }`}
              >
                <span className="tabular-nums">{item.num}.</span>
                {item.shortTitle}
              </button>
            );
          })}
        </div>

        {/* Step Card Body */}
        <div className="rounded-xl border border-ios-sep bg-ios-surface p-4 space-y-3">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-2.5 min-w-0">
              <span className="w-8 h-8 rounded-lg bg-ios-fill-secondary border border-ios-sep flex items-center justify-center shrink-0">
                <Icon className="w-4 h-4 text-ios-ink" aria-hidden="true" />
              </span>
              <div className="space-y-0.5 min-w-0">
                <h3 className="text-sm font-semibold text-ios-ink">{stepDef.title}</h3>
                <p className="text-xs text-ios-secondary leading-relaxed">{stepDef.summary}</p>
              </div>
            </div>
            {stepDef.targetStep && stepDef.targetLabel && (
              <Button
                variant="secondary"
                size="xs"
                className="shrink-0"
                onClick={() => {
                  onJumpToStep(stepDef.targetStep!);
                  handleClose();
                }}
              >
                {stepDef.targetLabel}
              </Button>
            )}
          </div>

          <div className="pt-2 border-t border-ios-sep">{stepDef.content}</div>
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-ios-sep">
          <label className="inline-flex items-center gap-2 text-xs text-ios-secondary cursor-pointer select-none">
            <input
              type="checkbox"
              checked={dontShowAgain}
              onChange={(e) => setDontShowAgain(e.target.checked)}
              className="accent-zinc-900 dark:accent-zinc-100"
            />
            Jangan tampilkan otomatis lagi
          </label>

          <div className="flex items-center gap-2">
            <span className="text-[11px] text-ios-secondary tabular-nums mr-1">
              {activeIdx + 1}/{GUIDE_STEPS.length}
            </span>
            <Button
              variant="secondary"
              size="sm"
              disabled={isFirst}
              onClick={() => setActiveIdx((i) => Math.max(0, i - 1))}
            >
              <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
              Sebelumnya
            </Button>
            {isLast ? (
              <Button variant="primary" size="sm" onClick={handleClose}>
                Selesai
              </Button>
            ) : (
              <Button
                variant="primary"
                size="sm"
                onClick={() => setActiveIdx((i) => Math.min(GUIDE_STEPS.length - 1, i + 1))}
              >
                Lanjut
                <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
              </Button>
            )}
          </div>
        </div>
      </div>
    </Modal>
  );
}

import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { Copy, Download, Maximize2, MessageSquare, X } from 'lucide-react';
import { useToast } from './ToastProvider.js';

interface ShareKitModalProps {
  open: boolean;
  studyTitle: string;
  shareUrl: string;
  missionCount: number;
  onClose: () => void;
}

export function ShareKitModal({
  open,
  studyTitle,
  shareUrl,
  missionCount,
  onClose,
}: ShareKitModalProps) {
  const { toast } = useToast();
  const [qrDataUrl, setQrDataUrl] = useState('');
  const [enlarged, setEnlarged] = useState(false);

  useEffect(() => {
    if (!open || !shareUrl) return;
    QRCode.toDataURL(shareUrl, {
      width: enlarged ? 360 : 200,
      margin: 2,
      color: { dark: '#18181B', light: '#FFFFFF' },
    })
      .then(setQrDataUrl)
      .catch(() => {});
  }, [open, shareUrl, enlarged]);

  if (!open) return null;

  const copyLink = async () => {
    await navigator.clipboard.writeText(shareUrl);
    toast('Link studi disalin');
  };

  const copyWhatsAppInvite = async () => {
    const estMinutes = Math.max(3, missionCount * 2);
    const msg = `Halo! Mohon bantuannya untuk mengikuti uji coba usability "${studyTitle}" (~${estMinutes} menit).\n\nSilakan buka tautan berikut:\n${shareUrl}\n\nTerima kasih!`;
    await navigator.clipboard.writeText(msg);
    toast('Undangan WhatsApp disalin');
  };

  const downloadQr = () => {
    if (!qrDataUrl) return;
    const a = document.createElement('a');
    a.href = qrDataUrl;
    a.download = `utest-qr-${studyTitle.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.png`;
    a.click();
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
      <div className="bg-white border border-zinc-200 rounded-lg w-full max-w-md p-5 space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-semibold text-zinc-900">Bagikan Studi</h2>
          <button
            type="button"
            onClick={onClose}
            className="text-zinc-400 hover:text-zinc-700 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="space-y-1.5">
          <label className="block text-xs font-medium text-zinc-700">Tautan Responden</label>
          <div className="flex items-center gap-2">
            <input
              type="text"
              readOnly
              value={shareUrl}
              className="flex-1 px-3 py-2 text-xs font-mono bg-zinc-50 border border-zinc-200 rounded-md text-zinc-800"
            />
            <button
              type="button"
              onClick={copyLink}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md bg-zinc-900 text-white hover:bg-zinc-800 cursor-pointer"
            >
              <Copy className="w-3.5 h-3.5" />
              Salin
            </button>
          </div>
        </div>

        {qrDataUrl && (
          <div className="border border-zinc-200 rounded-lg p-4 flex flex-col items-center gap-3 bg-zinc-50">
            <img
              src={qrDataUrl}
              alt="QR Code Studi"
              className={`bg-white p-2 rounded border border-zinc-200 ${
                enlarged ? 'w-64 h-64' : 'w-36 h-36'
              }`}
            />
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setEnlarged((v) => !v)}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-md border border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50 cursor-pointer"
              >
                <Maximize2 className="w-3.5 h-3.5" />
                {enlarged ? 'Perkecil' : 'Perbesar'}
              </button>
              <button
                type="button"
                onClick={downloadQr}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-md border border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                Unduh PNG
              </button>
            </div>
          </div>
        )}

        <button
          type="button"
          onClick={copyWhatsAppInvite}
          className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-medium rounded-md border border-zinc-200 bg-white text-zinc-800 hover:bg-zinc-50 cursor-pointer"
        >
          <MessageSquare className="w-3.5 h-3.5" />
          Salin Undangan WA
        </button>
      </div>
    </div>
  );
}

import { inviteUrl } from '@utest/shared';
import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { Copy, Download, Maximize2, MessageSquare } from 'lucide-react';
import { Modal } from './Modal.js';
import { useToast } from './ToastProvider.js';
import { Button, Input } from './ui/index.js';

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
    QRCode.toDataURL(inviteUrl(shareUrl, 'qr'), {
      width: enlarged ? 360 : 200,
      margin: 2,
      color: { dark: '#18181B', light: '#FFFFFF' },
    })
      .then(setQrDataUrl)
      .catch(() => {});
  }, [open, shareUrl, enlarged]);

  const copyLink = async () => {
    await navigator.clipboard.writeText(inviteUrl(shareUrl, 'direct'));
    toast('Link studi disalin');
  };

  const copyWhatsAppInvite = async () => {
    const estMinutes = Math.max(3, missionCount * 2);
    const msg = `Halo! Mohon bantuannya untuk mengikuti uji coba usability "${studyTitle}" (~${estMinutes} menit).\n\nSilakan buka tautan berikut:\n${inviteUrl(shareUrl, 'whatsapp')}\n\nTerima kasih!`;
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
    <Modal open={open} title="Bagikan Studi" onClose={onClose}>
      <div className="space-y-1.5">
        <label htmlFor="share-kit-url" className="block text-xs font-medium text-ios-ink">
          Tautan Responden
        </label>
        <div className="flex items-center gap-2">
          <Input
            id="share-kit-url"
            type="text"
            readOnly
            mono
            controlSize="sm"
            value={shareUrl}
            className="flex-1 bg-ios-fill-secondary"
          />
          <Button variant="primary" size="sm" onClick={copyLink}>
            <Copy className="w-3.5 h-3.5" aria-hidden="true" />
            Salin
          </Button>
        </div>
      </div>

      {qrDataUrl && (
        <div className="border border-ios-sep rounded-2xl p-4 flex flex-col items-center gap-3 bg-ios-fill-secondary">
          <img
            src={qrDataUrl}
            alt="QR Code Studi"
            width={enlarged ? 256 : 144}
            height={enlarged ? 256 : 144}
            loading="lazy"
            decoding="async"
            className={`bg-white p-2 rounded-xl border border-zinc-200 transition-[width,height] duration-200 ease-[var(--ease-out)] ${
              enlarged ? 'w-64 h-64' : 'w-36 h-36'
            }`}
          />
          <div className="flex items-center gap-2">
            <Button variant="secondary" size="sm" onClick={() => setEnlarged((v) => !v)}>
              <Maximize2 className="w-3.5 h-3.5" aria-hidden="true" />
              {enlarged ? 'Perkecil' : 'Perbesar'}
            </Button>
            <Button variant="secondary" size="sm" onClick={downloadQr}>
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              Unduh PNG
            </Button>
          </div>
        </div>
      )}

      <Button variant="secondary" size="md" onClick={copyWhatsAppInvite} className="w-full">
        <MessageSquare className="w-3.5 h-3.5" aria-hidden="true" />
        Salin Undangan WA
      </Button>
    </Modal>
  );
}

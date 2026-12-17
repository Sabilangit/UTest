import { Modal } from './Modal.js';

interface ConfirmDialogProps {
  open: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  destructive?: boolean;
  loading?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export function ConfirmDialog({
  open,
  title,
  message,
  confirmLabel = 'Hapus',
  cancelLabel = 'Batal',
  destructive = true,
  loading = false,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  return (
    <Modal open={open} title={title} onClose={onCancel} maxWidthClass="max-w-sm">
      <p className="text-sm text-zinc-600 leading-relaxed">{message}</p>
      <div className="flex items-center justify-end gap-2 pt-2 border-t border-zinc-100">
        <button
          type="button"
          onClick={onCancel}
          disabled={loading}
          className="px-3.5 py-2 text-xs font-medium rounded-md border border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50 cursor-pointer"
        >
          {cancelLabel}
        </button>
        <button
          type="button"
          onClick={onConfirm}
          disabled={loading}
          className={`px-4 py-2 text-xs font-medium rounded-md text-white disabled:opacity-50 cursor-pointer ${
            destructive
              ? 'bg-rose-600 hover:bg-rose-700'
              : 'bg-zinc-900 hover:bg-zinc-800'
          }`}
        >
          {loading ? 'Memproses...' : confirmLabel}
        </button>
      </div>
    </Modal>
  );
}

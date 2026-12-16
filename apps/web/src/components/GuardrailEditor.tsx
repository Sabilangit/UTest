import type { MissionGuardrailConfig } from '@utest/shared';
import { Crosshair } from 'lucide-react';
import { CollapsibleSection } from './CollapsibleSection.js';

interface GuardrailEditorProps {
  config: MissionGuardrailConfig;
  onChange: (next: MissionGuardrailConfig) => void;
  onPickSelector: () => void;
  pickingGuardrail?: boolean;
}

export function GuardrailEditor({
  config,
  onChange,
  onPickSelector,
  pickingGuardrail = false,
}: GuardrailEditorProps) {
  const anyActive =
    config.strictGuardEnabled || config.smartFrictionEnabled || config.offPathGuardEnabled;

  return (
    <CollapsibleSection
      title="Guardrail & Auto-Hint"
      badge={anyActive ? 'Aktif' : 'Opsional'}
      badgeVariant={anyActive ? 'active' : 'optional'}
    >
      <div className="space-y-4 text-sm">
        {/* Mode A: Strict Guard */}
        <div className="border border-zinc-200 rounded-md p-3 space-y-2.5">
          <label className="flex items-center justify-between cursor-pointer">
            <span className="font-medium text-zinc-900">Mode A — Strict Guard (Cegat Klik)</span>
            <input
              type="checkbox"
              checked={config.strictGuardEnabled}
              onChange={(e) =>
                onChange({ ...config, strictGuardEnabled: e.target.checked })
              }
              className="h-4 w-4 accent-zinc-900"
            />
          </label>
          {config.strictGuardEnabled && (
            <div className="space-y-2.5 pt-1">
              <div className="flex items-center gap-2">
                <select
                  value={config.strictGuardMode}
                  onChange={(e) =>
                    onChange({
                      ...config,
                      strictGuardMode: e.target.value as 'block_list' | 'allow_list',
                    })
                  }
                  className="px-2.5 py-1.5 text-xs border border-zinc-200 rounded-md bg-white"
                >
                  <option value="block_list">Blokir Selector Tertentu</option>
                  <option value="allow_list">Hanya Izinkan Selector Tertentu</option>
                </select>
                <button
                  type="button"
                  onClick={onPickSelector}
                  disabled={pickingGuardrail}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-md border border-zinc-200 bg-white hover:bg-zinc-50 cursor-pointer"
                >
                  <Crosshair className="w-3.5 h-3.5" />
                  {pickingGuardrail ? 'Menunggu...' : 'Pilih di Web'}
                </button>
              </div>
              <div>
                <label className="block text-xs text-zinc-600 mb-1">
                  {config.strictGuardMode === 'block_list'
                    ? 'Selector Diblokir (1 per baris)'
                    : 'Selector Diizinkan (1 per baris)'}
                </label>
                <textarea
                  rows={2}
                  value={
                    (config.strictGuardMode === 'block_list'
                      ? config.blockedSelectors
                      : config.allowedSelectors
                    ).join('\n')
                  }
                  onChange={(e) => {
                    const list = e.target.value
                      .split('\n')
                      .map((s) => s.trim())
                      .filter(Boolean);
                    onChange(
                      config.strictGuardMode === 'block_list'
                        ? { ...config, blockedSelectors: list }
                        : { ...config, allowedSelectors: list },
                    );
                  }}
                  placeholder="#btn-logout-trap"
                  className="w-full px-2.5 py-1.5 text-xs font-mono border border-zinc-200 rounded-md"
                />
              </div>
              <div>
                <label className="block text-xs text-zinc-600 mb-1">Pesan Teguran</label>
                <input
                  type="text"
                  value={config.strictGuardMessage}
                  onChange={(e) =>
                    onChange({ ...config, strictGuardMessage: e.target.value })
                  }
                  className="w-full px-2.5 py-1.5 text-xs border border-zinc-200 rounded-md"
                />
              </div>
            </div>
          )}
        </div>

        {/* Mode B: Smart Friction */}
        <div className="border border-zinc-200 rounded-md p-3 space-y-2.5">
          <label className="flex items-center justify-between cursor-pointer">
            <span className="font-medium text-zinc-900">Mode B — Smart Friction Auto-Hint</span>
            <input
              type="checkbox"
              checked={config.smartFrictionEnabled}
              onChange={(e) =>
                onChange({ ...config, smartFrictionEnabled: e.target.checked })
              }
              className="h-4 w-4 accent-zinc-900"
            />
          </label>
          {config.smartFrictionEnabled && (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-1">
              <label className="flex items-center gap-2 text-xs text-zinc-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={config.triggerOnRageClick}
                  onChange={(e) =>
                    onChange({ ...config, triggerOnRageClick: e.target.checked })
                  }
                  className="accent-zinc-900"
                />
                Picu saat Rage Click
              </label>
              <div>
                <label className="block text-xs text-zinc-600 mb-1">Batas Dead Click</label>
                <input
                  type="number"
                  min={1}
                  max={20}
                  value={config.deadClickThreshold}
                  onChange={(e) =>
                    onChange({
                      ...config,
                      deadClickThreshold: Math.max(1, Number(e.target.value) || 2),
                    })
                  }
                  className="w-full px-2.5 py-1 text-xs tabular-nums border border-zinc-200 rounded-md"
                />
              </div>
              <div>
                <label className="block text-xs text-zinc-600 mb-1">Maks Klik (0 = Off)</label>
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={config.maxClicksBeforeHint}
                  onChange={(e) =>
                    onChange({
                      ...config,
                      maxClicksBeforeHint: Math.max(0, Number(e.target.value) || 0),
                    })
                  }
                  className="w-full px-2.5 py-1 text-xs tabular-nums border border-zinc-200 rounded-md"
                />
              </div>
            </div>
          )}
        </div>

        {/* Mode C: Off-Path URL Guard */}
        <div className="border border-zinc-200 rounded-md p-3 space-y-2.5">
          <label className="flex items-center justify-between cursor-pointer">
            <span className="font-medium text-zinc-900">Mode C — Off-Path URL Guard</span>
            <input
              type="checkbox"
              checked={config.offPathGuardEnabled}
              onChange={(e) =>
                onChange({ ...config, offPathGuardEnabled: e.target.checked })
              }
              className="h-4 w-4 accent-zinc-900"
            />
          </label>
          {config.offPathGuardEnabled && (
            <div className="pt-1">
              <label className="block text-xs text-zinc-600 mb-1">
                Pola URL Diizinkan (1 per baris)
              </label>
              <textarea
                rows={2}
                value={config.allowedUrlPatterns.join('\n')}
                onChange={(e) =>
                  onChange({
                    ...config,
                    allowedUrlPatterns: e.target.value
                      .split('\n')
                      .map((s) => s.trim())
                      .filter(Boolean),
                  })
                }
                placeholder="/products&#10;/checkout"
                className="w-full px-2.5 py-1.5 text-xs font-mono border border-zinc-200 rounded-md"
              />
            </div>
          )}
        </div>
      </div>
    </CollapsibleSection>
  );
}

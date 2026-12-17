import {
  GUARDRAIL_PRESETS,
  normalizeGuardrailConfig,
  type MissionGuardrailConfig,
} from '@utest/shared';
import { Crosshair } from 'lucide-react';
import { CollapsibleSection } from './CollapsibleSection.js';

interface GuardrailEditorProps {
  config: MissionGuardrailConfig;
  onChange: (next: MissionGuardrailConfig) => void;
  onPickSelector: () => void;
  onPickAllowedUrls: () => void;
  pickingGuardrail?: boolean;
  pickingUrls?: boolean;
}

function ModeSwitch({
  label,
  checked,
  onToggle,
}: {
  label: string;
  checked: boolean;
  onToggle: (next: boolean) => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onToggle(!checked)}
      className="w-full flex items-center justify-between gap-3 text-left cursor-pointer"
    >
      <span className="font-medium text-zinc-900">{label}</span>
      <span
        aria-hidden="true"
        className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors duration-150 ${
          checked ? 'bg-zinc-900' : 'bg-zinc-200'
        }`}
      >
        <span
          className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow-xs transition-transform duration-150 ${
            checked ? 'translate-x-4.5' : 'translate-x-1'
          }`}
        />
      </span>
    </button>
  );
}

function detectActivePreset(
  config: MissionGuardrailConfig,
): keyof typeof GUARDRAIL_PRESETS | null {
  if (!config.strictGuardEnabled && !config.smartFrictionEnabled && !config.offPathGuardEnabled) {
    return 'off';
  }
  const balanced = GUARDRAIL_PRESETS.balanced.config;
  if (
    !config.strictGuardEnabled &&
    config.smartFrictionEnabled &&
    config.offPathGuardEnabled &&
    config.idleHintSeconds === balanced.idleHintSeconds &&
    config.deadClickThreshold === balanced.deadClickThreshold
  ) {
    return 'balanced';
  }
  const strict = GUARDRAIL_PRESETS.strict.config;
  if (
    config.strictGuardEnabled &&
    config.smartFrictionEnabled &&
    config.offPathGuardEnabled &&
    config.idleHintSeconds === strict.idleHintSeconds
  ) {
    return 'strict';
  }
  return null;
}

export function GuardrailEditor({
  config: rawConfig,
  onChange,
  onPickSelector,
  onPickAllowedUrls,
  pickingGuardrail = false,
  pickingUrls = false,
}: GuardrailEditorProps) {
  const config = normalizeGuardrailConfig(rawConfig);
  const anyActive =
    config.strictGuardEnabled || config.smartFrictionEnabled || config.offPathGuardEnabled;
  const activePreset = detectActivePreset(config);

  const applyPreset = (presetKey: keyof typeof GUARDRAIL_PRESETS) => {
    const preset = GUARDRAIL_PRESETS[presetKey].config;
    if (presetKey === 'off') {
      onChange({
        ...config,
        strictGuardEnabled: false,
        smartFrictionEnabled: false,
        offPathGuardEnabled: false,
      });
      return;
    }
    onChange({
      ...config,
      ...preset,
      blockedSelectors: config.blockedSelectors,
      allowedSelectors: config.allowedSelectors,
      allowedUrlPatterns: config.allowedUrlPatterns,
      visualHintSelector: config.visualHintSelector,
      autoNavigateStartUrl: config.autoNavigateStartUrl,
      showBriefingBeforeStart: config.showBriefingBeforeStart,
      checkpoints: config.checkpoints,
      checkpointEnforce: config.checkpointEnforce,
      checkpointOrder: config.checkpointOrder,
      showCheckpointsInBar: config.showCheckpointsInBar,
    });
  };

  return (
    <CollapsibleSection
      title="Guardrail & Auto-Hint"
      badge={anyActive ? 'Aktif' : 'Opsional'}
      badgeVariant={anyActive ? 'active' : 'optional'}
    >
      <div className="space-y-4 text-sm">
        {/* Preset 1-Klik */}
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs text-zinc-500">Preset:</span>
          {(['off', 'balanced', 'strict'] as const).map((key) => {
            const selected = activePreset === key;
            return (
              <button
                key={key}
                type="button"
                aria-pressed={selected}
                onClick={() => applyPreset(key)}
                className={`px-2.5 py-1 text-xs font-medium rounded-md border transition-colors cursor-pointer ${
                  selected
                    ? 'bg-zinc-900 text-white border-zinc-900'
                    : 'border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50'
                }`}
              >
                {GUARDRAIL_PRESETS[key].label}
              </button>
            );
          })}
        </div>

        {/* Mode A: Strict Guard */}
        <div className="border border-zinc-200 rounded-md p-3 space-y-2.5">
          <ModeSwitch
            label="Mode A — Strict Guard (Cegat Klik)"
            checked={config.strictGuardEnabled}
            onToggle={(checked) => onChange({ ...config, strictGuardEnabled: checked })}
          />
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
          <ModeSwitch
            label="Mode B — Smart Friction Auto-Hint"
            checked={config.smartFrictionEnabled}
            onToggle={(checked) => onChange({ ...config, smartFrictionEnabled: checked })}
          />
          {config.smartFrictionEnabled && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 pt-1">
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
              <div>
                <label className="block text-xs text-zinc-600 mb-1">
                  Diam Terlalu Lama (dtk)
                </label>
                <input
                  type="number"
                  min={0}
                  max={600}
                  value={config.idleHintSeconds}
                  onChange={(e) =>
                    onChange({
                      ...config,
                      idleHintSeconds: Math.max(0, Number(e.target.value) || 0),
                    })
                  }
                  placeholder="0 = Off"
                  className="w-full px-2.5 py-1 text-xs tabular-nums border border-zinc-200 rounded-md"
                />
              </div>
            </div>
          )}
        </div>

        {/* Mode C: Off-Path URL Guard */}
        <div className="border border-zinc-200 rounded-md p-3 space-y-2.5">
          <ModeSwitch
            label="Mode C — Off-Path URL Guard"
            checked={config.offPathGuardEnabled}
            onToggle={(checked) => onChange({ ...config, offPathGuardEnabled: checked })}
          />
          {config.offPathGuardEnabled && (
            <div className="pt-1 space-y-1.5">
              <div className="flex items-center justify-between">
                <label className="block text-xs text-zinc-600">
                  Pola URL Diizinkan (1 per baris)
                </label>
                <button
                  type="button"
                  onClick={onPickAllowedUrls}
                  disabled={pickingUrls}
                  className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium rounded-md border border-zinc-200 bg-white hover:bg-zinc-50 cursor-pointer"
                >
                  <Crosshair className="w-3 h-3" />
                  {pickingUrls ? 'Menunggu...' : 'Pilih URL'}
                </button>
              </div>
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

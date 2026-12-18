import {
  GUARDRAIL_PRESETS,
  normalizeGuardrailConfig,
  type MissionGuardrailConfig,
} from '@utest/shared';
import { Crosshair } from 'lucide-react';
import { CollapsibleSection } from './CollapsibleSection.js';
import { Button, Input, Select, Switch, Textarea } from './ui/index.js';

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
    <div className="w-full flex items-center justify-between gap-3">
      <span className="font-medium text-ios-ink">{label}</span>
      <Switch checked={checked} onCheckedChange={onToggle} ariaLabel={label} />
    </div>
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
      <div className="space-y-3.5 text-sm">
        {/* Preset 1-Klik */}
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs text-ios-secondary">Preset:</span>
          <div className="inline-flex rounded-xl bg-ios-fill p-1">
            {(['off', 'balanced', 'strict'] as const).map((key) => {
              const selected = activePreset === key;
              return (
                <button
                  key={key}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => applyPreset(key)}
                  className={`px-2.5 py-1 text-xs font-medium rounded-[9px] transition-[background-color,color] duration-150 cursor-pointer ${
                    selected
                      ? 'bg-ios-surface dark:bg-ios-elevated text-ios-ink shadow-xs'
                      : 'text-ios-secondary hover:text-ios-ink'
                  }`}
                >
                  {GUARDRAIL_PRESETS[key].label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Mode A: Strict Guard */}
        <div className="border border-ios-sep bg-ios-fill-secondary rounded-2xl p-3.5 space-y-2.5">
          <ModeSwitch
            label="Mode A: Strict Guard (Cegat Klik)"
            checked={config.strictGuardEnabled}
            onToggle={(checked) => onChange({ ...config, strictGuardEnabled: checked })}
          />
          {config.strictGuardEnabled && (
            <div className="space-y-2.5 pt-1">
              <div className="flex flex-wrap items-center gap-2">
                <Select
                  controlSize="sm"
                  value={config.strictGuardMode}
                  onChange={(e) =>
                    onChange({
                      ...config,
                      strictGuardMode: e.target.value as 'block_list' | 'allow_list',
                    })
                  }
                >
                  <option value="block_list">Blokir Selector Tertentu</option>
                  <option value="allow_list">Hanya Izinkan Selector Tertentu</option>
                </Select>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={onPickSelector}
                  disabled={pickingGuardrail}
                >
                  <Crosshair className="w-3.5 h-3.5" aria-hidden="true" />
                  {pickingGuardrail ? 'Menunggu...' : 'Pilih di Web'}
                </Button>
              </div>
              <div>
                <label className="block text-xs text-ios-secondary mb-1">
                  {config.strictGuardMode === 'block_list'
                    ? 'Selector Diblokir (1 per baris)'
                    : 'Selector Diizinkan (1 per baris)'}
                </label>
                <Textarea
                  rows={2}
                  mono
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
                />
              </div>
              <div>
                <label className="block text-xs text-ios-secondary mb-1">Pesan Teguran</label>
                <Input
                  type="text"
                  controlSize="sm"
                  value={config.strictGuardMessage}
                  onChange={(e) =>
                    onChange({ ...config, strictGuardMessage: e.target.value })
                  }
                />
              </div>
            </div>
          )}
        </div>

        {/* Mode B: Smart Friction */}
        <div className="border border-ios-sep bg-ios-fill-secondary rounded-2xl p-3.5 space-y-2.5">
          <ModeSwitch
            label="Mode B: Smart Friction Auto-Hint"
            checked={config.smartFrictionEnabled}
            onToggle={(checked) => onChange({ ...config, smartFrictionEnabled: checked })}
          />
          {config.smartFrictionEnabled && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 pt-1">
              <label className="flex items-center gap-2 text-xs text-ios-ink cursor-pointer">
                <input
                  type="checkbox"
                  checked={config.triggerOnRageClick}
                  onChange={(e) =>
                    onChange({ ...config, triggerOnRageClick: e.target.checked })
                  }
                />
                Picu saat Rage Click
              </label>
              <div>
                <label className="block text-xs text-ios-secondary mb-1">Batas Dead Click</label>
                <Input
                  type="number"
                  controlSize="sm"
                  min={1}
                  max={20}
                  value={config.deadClickThreshold}
                  onChange={(e) =>
                    onChange({
                      ...config,
                      deadClickThreshold: Math.max(1, Number(e.target.value) || 2),
                    })
                  }
                  className="tabular-nums"
                />
              </div>
              <div>
                <label className="block text-xs text-ios-secondary mb-1">Maks Klik (0 = Off)</label>
                <Input
                  type="number"
                  controlSize="sm"
                  min={0}
                  max={100}
                  value={config.maxClicksBeforeHint}
                  onChange={(e) =>
                    onChange({
                      ...config,
                      maxClicksBeforeHint: Math.max(0, Number(e.target.value) || 0),
                    })
                  }
                  className="tabular-nums"
                />
              </div>
              <div>
                <label className="block text-xs text-ios-secondary mb-1">
                  Diam Terlalu Lama (dtk)
                </label>
                <Input
                  type="number"
                  controlSize="sm"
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
                  className="tabular-nums"
                />
              </div>
            </div>
          )}
        </div>

        {/* Mode C: Off-Path URL Guard */}
        <div className="border border-ios-sep bg-ios-fill-secondary rounded-2xl p-3.5 space-y-2.5">
          <ModeSwitch
            label="Mode C: Off-Path URL Guard"
            checked={config.offPathGuardEnabled}
            onToggle={(checked) => onChange({ ...config, offPathGuardEnabled: checked })}
          />
          {config.offPathGuardEnabled && (
            <div className="pt-1 space-y-1.5">
              <div className="flex items-center justify-between">
                <label className="block text-xs text-ios-secondary">
                  Pola URL Diizinkan (1 per baris)
                </label>
                <Button
                  variant="secondary"
                  size="xs"
                  onClick={onPickAllowedUrls}
                  disabled={pickingUrls}
                >
                  <Crosshair className="w-3 h-3" aria-hidden="true" />
                  {pickingUrls ? 'Menunggu...' : 'Pilih URL'}
                </Button>
              </div>
              <Textarea
                rows={2}
                mono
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
              />
            </div>
          )}
        </div>
      </div>
    </CollapsibleSection>
  );
}

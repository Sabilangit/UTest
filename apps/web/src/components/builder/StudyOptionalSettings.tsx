import { useId } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import {
  DEFAULT_CONSENT_TEXT,
  formatThankYouMessage,
  parseThankYouMessage,
  type ProfileFieldDef,
  type StudyDevicePolicy,
} from '@utest/shared';
import type { StudyDetail } from '../../api/client.js';
import { CollapsibleSection } from '../CollapsibleSection.js';
import { Button, Input, Select, Switch, Textarea } from '../ui/index.js';

interface StudyOptionalSettingsProps {
  studyDraft: StudyDetail;
  onUpdateField: <K extends keyof StudyDetail>(key: K, val: StudyDetail[K]) => void;
  onAddProfileField: () => void;
}

export function StudyOptionalSettings({
  studyDraft,
  onUpdateField,
  onAddProfileField,
}: StudyOptionalSettingsProps) {
  const uid = useId();
  const parsedTy = parseThankYouMessage(studyDraft.thankYouMessage);
  const rules = studyDraft.screeningRules ?? [];
  const eligibleFields = studyDraft.profileFields.filter(field =>
    field.required && field.fieldType === 'select' && field.options?.length,
  );

  const quota = studyDraft.segmentQuota;
  const quotaField = eligibleFields.find(field => field.id === quota?.fieldId);
  const quotaOptions = rules.find(rule => rule.fieldId === quotaField?.id)?.acceptedValues ?? quotaField?.options ?? [];
  const quotaSum = quotaOptions.reduce((sum, value) => sum + (quota?.limits[value] ?? 0), 0);

  return (
    <>
      <CollapsibleSection
        title="Profil Responden"
        badge={studyDraft.profileFields.length > 0 ? 'Aktif' : 'Opsional'}
        badgeVariant={studyDraft.profileFields.length > 0 ? 'active' : 'optional'}
      >
        <div className="space-y-3">
          {studyDraft.profileFields.map((field, idx) => (
            <div
              key={field.id}
              className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center border border-ios-sep rounded-xl p-2.5 bg-ios-fill-secondary"
            >
              <Input
                type="text"
                controlSize="sm"
                aria-label={`Label field profil ${idx + 1}`}
                value={field.label}
                onChange={(e) => {
                  const next = [...studyDraft.profileFields];
                  next[idx] = { ...field, label: e.target.value };
                  onUpdateField('profileFields', next);
                }}
                placeholder="Label field"
                className="sm:col-span-5"
              />
              <Select
                controlSize="sm"
                aria-label={`Tipe field profil ${idx + 1}`}
                value={field.fieldType}
                onChange={(e) => {
                  const next = [...studyDraft.profileFields];
                  next[idx] = {
                    ...field,
                    fieldType: e.target.value as ProfileFieldDef['fieldType'],
                  };
                  onUpdateField('profileFields', next);
                }}
                className="sm:col-span-3"
              >
                <option value="text">Teks</option>
                <option value="select">Pilihan</option>
                <option value="number">Angka</option>
              </Select>
              <Input
                type="text"
                controlSize="sm"
                aria-label={`Opsi pilihan field ${idx + 1}`}
                disabled={field.fieldType !== 'select'}
                value={(field.options ?? []).join(', ')}
                onChange={(e) => {
                  const next = [...studyDraft.profileFields];
                  next[idx] = {
                    ...field,
                    options: e.target.value
                      .split(',')
                      .map((s) => s.trim())
                      .filter(Boolean),
                  };
                  onUpdateField('profileFields', next);
                }}
                placeholder="Opsi1, Opsi2"
                className="sm:col-span-3"
              />
              <button
                type="button"
                aria-label={`Hapus field ${field.label}`}
                onClick={() => {
                  onUpdateField(
                    'profileFields',
                    studyDraft.profileFields.filter((_, i) => i !== idx),
                  );
                }}
                className="sm:col-span-1 p-1.5 text-ios-secondary hover:text-rose-700 dark:hover:text-rose-300 cursor-pointer justify-self-end sm:justify-self-center"
              >
                <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
              <label className="flex items-center gap-2 text-xs sm:col-span-12">
                <input type="checkbox" checked={field.required} onChange={event => onUpdateField(
                  'profileFields', studyDraft.profileFields.map(item => item.id === field.id
                    ? { ...item, required: event.target.checked } : item),
                )} />
                Wajib diisi
              </label>
            </div>
          ))}
          {studyDraft.profileFields.length < 5 && (
            <Button variant="secondary" size="sm" onClick={onAddProfileField}>
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              Tambah Field
            </Button>
          )}
        </div>
      </CollapsibleSection>

      <CollapsibleSection title="Penyaring Peserta" badge={rules.length ? 'Aktif' : 'Opsional'}>
        <div className="space-y-3 text-sm">
          {eligibleFields.length === 0 && <p className="text-xs text-ios-secondary">Tambahkan profil pilihan yang wajib diisi.</p>}
          {eligibleFields.map(field => {
            const selected = rules.find(rule => rule.fieldId === field.id)?.acceptedValues ?? [];
            return <fieldset key={field.id} className="space-y-2 rounded-lg border border-ios-sep p-3">
              <legend className="px-1 font-medium">{field.label || 'Pilihan'}</legend>
              {field.options?.map(option => <label key={option} className="flex items-center gap-2 text-xs">
                <input type="checkbox" checked={selected.includes(option)} onChange={event => {
                  const acceptedValues = event.target.checked ? [...selected, option]
                    : selected.filter(value => value !== option);
                  const others = rules.filter(rule => rule.fieldId !== field.id);
                  onUpdateField('screeningRules', acceptedValues.length
                    ? [...others, { fieldId: field.id, acceptedValues }] : others);
                }} />
                Terima {option}
              </label>)}
            </fieldset>;
          })}
          {rules.filter(rule => !eligibleFields.find(field => field.id === rule.fieldId &&
            rule.acceptedValues.every(option => field.options?.includes(option)))).map(rule => (
            <div key={rule.fieldId} className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs">Opsi penyaring berubah.</p>
              <Button size="sm" variant="secondary" onClick={() => onUpdateField('screeningRules',
                rules.filter(item => item.fieldId !== rule.fieldId))}>Hapus aturan</Button>
            </div>
          ))}
        </div>
      </CollapsibleSection>

      <CollapsibleSection title="Kuota Segmen" badge={quota ? 'Aktif' : 'Opsional'}>
        <fieldset disabled={studyDraft.status !== 'draft'} className="space-y-2 text-sm">
          <label className="block space-y-1">
            Profil segmen
            <Select value={quota?.fieldId ?? ''} onChange={event => {
              const field = eligibleFields.find(item => item.id === event.target.value);
              const options = rules.find(rule => rule.fieldId === field?.id)?.acceptedValues ?? field?.options ?? [];
              onUpdateField('segmentQuota', field ? {
                fieldId: field.id, limits: Object.fromEntries(options.map(option => [option, 1])),
              } : null);
            }}>
              <option value="">Tanpa kuota</option>
              {quota && !quotaField && <option value={quota.fieldId}>Profil perlu diperbaiki</option>}
              {eligibleFields.map(field => <option key={field.id} value={field.id}>{field.label}</option>)}
            </Select>
          </label>
          {quota && quotaOptions.map(option => (
            <label key={option} className="flex items-center justify-between gap-3 text-xs">
              <span>{option}</span>
              <Input aria-label={`Kuota ${option}`} type="number" min={1} max={10000}
                controlSize="sm" value={quota.limits[option] ?? ''} className="w-24 tabular-nums"
                onChange={event => onUpdateField('segmentQuota', {
                  ...quota, limits: Object.fromEntries(quotaOptions.map(value => [
                    value, value === option ? Number(event.target.value) : quota.limits[value] ?? 1,
                  ])),
                })} />
            </label>
          ))}
          {quota && <p className="text-xs text-ios-secondary tabular-nums">
            Total kuota {quotaSum}{studyDraft.maxRespondents !== null ? ` · Batas studi ${studyDraft.maxRespondents}` : ''}
          </p>}
        </fieldset>
      </CollapsibleSection>

      <CollapsibleSection
        title="Akun Demo"
        badge={studyDraft.demoAccountEnabled ? 'Aktif' : 'Opsional'}
        badgeVariant={studyDraft.demoAccountEnabled ? 'active' : 'optional'}
      >
        <div className="space-y-3 text-sm">
          <div className="flex items-center justify-between gap-3">
            <label
              htmlFor={`${uid}-demo-enabled`}
              className="text-xs font-medium text-ios-ink cursor-pointer"
            >
              Tampilkan Akun Demo di Mission Bar
            </label>
            <Switch
              id={`${uid}-demo-enabled`}
              checked={studyDraft.demoAccountEnabled}
              onCheckedChange={(checked) => onUpdateField('demoAccountEnabled', checked)}
            />
          </div>
          {studyDraft.demoAccountEnabled && (
            <div className="space-y-3 pt-1">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor={`${uid}-demo-email`}
                    className="block text-xs text-ios-secondary mb-1"
                  >
                    Email Demo
                  </label>
                  <Input
                    id={`${uid}-demo-email`}
                    type="text"
                    controlSize="sm"
                    mono
                    value={studyDraft.demoAccountEmail}
                    onChange={(e) => onUpdateField('demoAccountEmail', e.target.value)}
                    placeholder="user@demo.local"
                  />
                </div>
                <div>
                  <label
                    htmlFor={`${uid}-demo-pass`}
                    className="block text-xs text-ios-secondary mb-1"
                  >
                    Password Demo
                  </label>
                  <Input
                    id={`${uid}-demo-pass`}
                    type="text"
                    controlSize="sm"
                    mono
                    value={studyDraft.demoAccountPassword}
                    onChange={(e) => onUpdateField('demoAccountPassword', e.target.value)}
                    placeholder="Demo123!"
                  />
                </div>
              </div>
              <div>
                <label htmlFor={`${uid}-demo-note`} className="block text-xs text-ios-secondary mb-1">
                  Catatan Akun Demo (Opsional)
                </label>
                <Input
                  id={`${uid}-demo-note`}
                  type="text"
                  controlSize="sm"
                  value={studyDraft.demoAccountNote}
                  onChange={(e) => onUpdateField('demoAccountNote', e.target.value)}
                  placeholder="Gunakan akun ini untuk masuk pada Task 1."
                />
              </div>
            </div>
          )}
        </div>
      </CollapsibleSection>

      <CollapsibleSection title="Teks Welcome & Penutup" badge="Opsional">
        <div className="space-y-3 text-xs">
          <div>
            <label htmlFor={`${uid}-welcome-title`} className="block text-ios-secondary mb-1">
              Judul Welcome
            </label>
            <Input
              id={`${uid}-welcome-title`}
              type="text"
              controlSize="sm"
              value={studyDraft.welcomeTitle}
              onChange={(e) => onUpdateField('welcomeTitle', e.target.value)}
            />
          </div>
          <div>
            <label htmlFor={`${uid}-welcome-msg`} className="block text-ios-secondary mb-1">
              Pesan Welcome
            </label>
            <Textarea
              id={`${uid}-welcome-msg`}
              rows={2}
              value={studyDraft.welcomeMessage}
              onChange={(e) => onUpdateField('welcomeMessage', e.target.value)}
            />
          </div>
          <div>
            <label htmlFor={`${uid}-ty-title`} className="block text-ios-secondary mb-1">
              Judul Penutup
            </label>
            <Input
              id={`${uid}-ty-title`}
              type="text"
              controlSize="sm"
              value={studyDraft.thankYouTitle}
              onChange={(e) => onUpdateField('thankYouTitle', e.target.value)}
            />
          </div>
          <div>
            <label htmlFor={`${uid}-ty-msg`} className="block text-ios-secondary mb-1">
              Pesan Penutup
            </label>
            <Textarea
              id={`${uid}-ty-msg`}
              rows={2}
              value={parsedTy.body}
              onChange={(e) =>
                onUpdateField(
                  'thankYouMessage',
                  formatThankYouMessage(
                    e.target.value,
                    parsedTy.ctaLabel ?? '',
                    parsedTy.ctaUrl ?? '',
                  ),
                )
              }
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-2 border-t border-ios-sep">
            <div>
              <label htmlFor={`${uid}-ty-cta-label`} className="block text-ios-secondary mb-1">
                Tombol Penutup (Opsional)
              </label>
              <Input
                id={`${uid}-ty-cta-label`}
                type="text"
                controlSize="sm"
                value={parsedTy.ctaLabel ?? ''}
                onChange={(e) =>
                  onUpdateField(
                    'thankYouMessage',
                    formatThankYouMessage(parsedTy.body, e.target.value, parsedTy.ctaUrl ?? ''),
                  )
                }
                placeholder="Contoh: Klaim Insentif"
              />
            </div>
            <div>
              <label htmlFor={`${uid}-ty-cta-url`} className="block text-ios-secondary mb-1">
                URL Tujuan (https://...)
              </label>
              <Input
                id={`${uid}-ty-cta-url`}
                type="url"
                controlSize="sm"
                mono
                value={parsedTy.ctaUrl ?? ''}
                onChange={(e) =>
                  onUpdateField(
                    'thankYouMessage',
                    formatThankYouMessage(parsedTy.body, parsedTy.ctaLabel ?? '', e.target.value),
                  )
                }
                placeholder="https://form.contoh.com"
              />
            </div>
          </div>
        </div>
      </CollapsibleSection>

      <CollapsibleSection
        title="Latihan Singkat (Warm-Up)"
        badge={studyDraft.enableWarmup ? 'Aktif' : 'Opsional'}
        badgeVariant={studyDraft.enableWarmup ? 'active' : 'optional'}
      >
        <div className="flex items-center justify-between gap-3 text-xs">
          <div className="space-y-0.5">
            <label
              htmlFor={`${uid}-enable-warmup`}
              className="font-medium text-ios-ink cursor-pointer block"
            >
              Kartu Latihan 5 Detik Sebelum Task 1
            </label>
            <p className="text-[11px] text-ios-secondary">
              Mengenalkan fungsi Mission Bar &amp; Hint tanpa mencatat metrik Task 1.
            </p>
          </div>
          <Switch
            id={`${uid}-enable-warmup`}
            checked={Boolean(studyDraft.enableWarmup)}
            onCheckedChange={(checked) => onUpdateField('enableWarmup', checked)}
          />
        </div>
      </CollapsibleSection>

      <CollapsibleSection
        title="Privasi & Perangkat"
        badge={
          studyDraft.consentEnabled ||
          studyDraft.oneResponsePerDevice ||
          (studyDraft.devicePolicy && studyDraft.devicePolicy !== 'any')
            ? 'Aktif'
            : 'Opsional'
        }
        badgeVariant={
          studyDraft.consentEnabled ||
          studyDraft.oneResponsePerDevice ||
          (studyDraft.devicePolicy && studyDraft.devicePolicy !== 'any')
            ? 'active'
            : 'optional'
        }
      >
        <div className="space-y-3 text-xs">
          <div className="flex items-center justify-between gap-3">
            <label
              htmlFor={`${uid}-consent-enabled`}
              className="font-medium text-ios-ink cursor-pointer"
            >
              Persetujuan Privasi (Informed Consent)
            </label>
            <Switch
              id={`${uid}-consent-enabled`}
              checked={Boolean(studyDraft.consentEnabled)}
              onCheckedChange={(checked) => {
                onUpdateField('consentEnabled', checked);
                if (checked && !studyDraft.consentText?.trim()) {
                  onUpdateField('consentText', DEFAULT_CONSENT_TEXT);
                }
              }}
            />
          </div>

          {studyDraft.consentEnabled && (
            <div>
              <label htmlFor={`${uid}-consent-text`} className="block text-ios-secondary mb-1">
                Teks Persetujuan
              </label>
              <Textarea
                id={`${uid}-consent-text`}
                rows={2}
                value={studyDraft.consentText ?? DEFAULT_CONSENT_TEXT}
                onChange={(e) => onUpdateField('consentText', e.target.value)}
                placeholder={DEFAULT_CONSENT_TEXT}
              />
            </div>
          )}

          <div className="flex items-center justify-between gap-3 pt-2 border-t border-ios-sep">
            <div className="space-y-0.5">
              <label
                htmlFor={`${uid}-one-response`}
                className="font-medium text-ios-ink cursor-pointer block"
              >
                1 Respons per Perangkat
              </label>
              <p className="text-[11px] text-ios-secondary">
                Cegah pengisian ulang dari perangkat yang sama.
              </p>
            </div>
            <Switch
              id={`${uid}-one-response`}
              checked={Boolean(studyDraft.oneResponsePerDevice)}
              onCheckedChange={(checked) => onUpdateField('oneResponsePerDevice', checked)}
            />
          </div>

          <div className="pt-2 border-t border-ios-sep">
            <label htmlFor={`${uid}-device-policy`} className="block text-ios-secondary mb-1">
              Kebijakan Perangkat
            </label>
            <Select
              id={`${uid}-device-policy`}
              controlSize="sm"
              value={studyDraft.devicePolicy ?? 'any'}
              onChange={(e) =>
                onUpdateField('devicePolicy', e.target.value as StudyDevicePolicy)
              }
              className="w-full"
            >
              <option value="any">Bebas (Semua Perangkat)</option>
              <option value="prefer_desktop">Rekomendasi Desktop</option>
              <option value="desktop_only">Wajib Desktop / Laptop</option>
              <option value="mobile_only">Wajib HP (Mobile)</option>
            </Select>
          </div>
        </div>
      </CollapsibleSection>

      <CollapsibleSection title="Opsi Rekaman" badge="Aktif" badgeVariant="active">
        <div className="flex flex-wrap gap-5 text-xs text-ios-ink">
          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={studyDraft.enableClickTracking}
              onChange={(e) => onUpdateField('enableClickTracking', e.target.checked)}
            />
            Rekam Klik & Heatmap
          </label>
          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={studyDraft.enableSessionReplay}
              onChange={(e) => onUpdateField('enableSessionReplay', e.target.checked)}
            />
            Rekam Session Replay
          </label>
        </div>
      </CollapsibleSection>
    </>
  );
}

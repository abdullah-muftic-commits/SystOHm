'use client';
import { useState } from 'react';
import { Save, Archive, Bot, ShieldAlert } from 'lucide-react';
import { ActionForm, ActionButton, SubmitButton, Dialog } from '@/components/ui-client';
import { Field, Input, Select, Textarea, btn } from '@/components/ui';
import { saveDataSettings, setArchivalMode, saveAi, handleDataRequest } from '../actions';
import { cn } from '@/lib/utils';

type DS = { storage: { maxUploadMb: number; quotaGb: number; blockedExtensions: string[] }; retention: { trashDays: number; deactivatedAccountDays: number; auditYears: number; notificationDays: number };
  registration: { requireApproval: boolean; allowedEmailDomains: string[]; institutionalEmailHint: boolean } };

export function DataSettingsForm({ v }: { v: DS }) {
  return (
    <ActionForm action={saveDataSettings} className="space-y-6">
      <fieldset className="grid grid-cols-1 gap-3 sm:grid-cols-2"><legend className="mb-2 text-sm font-medium text-ink">Storage</legend>
        <Field label="Largest upload (MB)"><Input type="number" name="maxUploadMb" defaultValue={v.storage.maxUploadMb} min={1} max={2048} /></Field>
        <Field label="Total storage quota (GB)"><Input type="number" name="quotaGb" defaultValue={v.storage.quotaGb} min={1} /></Field>
        <div className="sm:col-span-2"><Field label="Blocked file extensions" hint="Comma-separated. Executable and script files are refused at upload."><Input name="blockedExtensions" defaultValue={v.storage.blockedExtensions.join(', ')} /></Field></div>
      </fieldset>
      <fieldset className="grid grid-cols-1 gap-3 sm:grid-cols-2"><legend className="mb-2 text-sm font-medium text-ink">Retention</legend>
        <Field label="Keep deleted items in the bin (days)"><Input type="number" name="trashDays" defaultValue={v.retention.trashDays} min={1} /></Field>
        <Field label="Anonymise deactivated accounts after (days)"><Input type="number" name="deactivatedAccountDays" defaultValue={v.retention.deactivatedAccountDays} min={30} /></Field>
        <Field label="Keep the audit trail (years)" hint="Audit entries are never edited; only expired entries are removed."><Input type="number" name="auditYears" defaultValue={v.retention.auditYears} min={1} max={30} /></Field>
        <Field label="Remove read notifications after (days)"><Input type="number" name="notificationDays" defaultValue={v.retention.notificationDays} min={7} /></Field>
      </fieldset>
      <fieldset className="space-y-3"><legend className="mb-2 text-sm font-medium text-ink">Registration</legend>
        <label className="flex items-start gap-3 text-sm"><input type="checkbox" name="requireApproval" defaultChecked={v.registration.requireApproval} className="mt-0.5 accent-[var(--primary)]" />
          <span><span className="font-medium text-ink">Administrators approve new accounts</span><span className="block text-xs text-muted">Even with a valid invitation, new members wait for approval (invitations sent by account managers are approved automatically).</span></span></label>
        <label className="flex items-start gap-3 text-sm"><input type="checkbox" name="institutionalEmailHint" defaultChecked={v.registration.institutionalEmailHint} className="mt-0.5 accent-[var(--primary)]" />
          <span className="font-medium text-ink">Suggest institutional email addresses on invitation forms</span></label>
        <Field label="Only allow members from these email domains (optional)" hint="Comma-separated, e.g. uni.example, inst.example. Guests are not restricted."><Input name="allowedEmailDomains" defaultValue={v.registration.allowedEmailDomains.join(', ')} /></Field>
      </fieldset>
      <div className="flex justify-end"><SubmitButton><Save className="h-4 w-4" />Save</SubmitButton></div>
    </ActionForm>
  );
}

export function ArchivalToggle({ on }: { on: boolean }) {
  return (
    <div className={cn('flex flex-wrap items-center gap-4 rounded-xl border p-4', on ? 'border-ochre/50 bg-ochre-soft/50' : 'border-line')}>
      <Archive className={cn('h-6 w-6', on ? 'text-ochre' : 'text-muted')} />
      <div className="min-w-0 flex-1"><div className="font-medium text-ink">Read-only archival mode is {on ? 'ON' : 'off'}</div>
        <p className="text-xs text-muted">For the end of the Action: everyone can still sign in, search, read and export, but nothing can be created or changed. Enforced in the database for every request.</p></div>
      <ActionButton action={() => setArchivalMode(!on)} variant={on ? 'secondary' : 'danger'} size="sm" confirm={on ? 'Turn archival mode off and allow changes again?' : 'Make the whole platform read-only for everyone?'}>{on ? 'Turn off' : 'Turn on'}</ActionButton>
    </div>
  );
}

export function AiForm({ v }: { v: { enabled: boolean; provider: string; endpoint: string; model: string; dataProtectionConfirmed: boolean; maxClassification?: string; confirmedAt?: string | null } }) {
  const [provider, setProvider] = useState(v.provider === 'external' ? 'none' : v.provider);
  const [max, setMax] = useState(v.maxClassification ?? 'internal');
  const external = provider === 'anthropic';
  return (
    <ActionForm action={saveAi} className="space-y-4">
      <div className="flex items-start gap-3 border border-line bg-surface-2/50 p-3 text-sm text-ink-2">
        <Bot className="mt-0.5 h-5 w-5 shrink-0 text-primary" />
        <p>The assistant is optional and off by default; the platform works fully without it. When on, it only reads what the asking member may read, never uses private conversations, cites its sources, and never turns a summary into a decision, minutes or a task without a person doing so. Every request is recorded in the audit log (item identifiers, never content).</p>
      </div>
      <label className="flex items-center gap-3 text-sm"><input type="checkbox" name="enabled" defaultChecked={v.enabled} className="accent-[var(--primary)]" /><span className="font-medium text-ink">Enable the assistant for members holding “Use the AI assistant”</span></label>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Field label="Provider"><Select name="provider" value={provider} onChange={(e) => { setProvider(e.target.value); if (e.target.value === 'anthropic' && (max === 'restricted' || max === 'confidential')) setMax('internal'); }}>
          <option value="none">None</option><option value="self_hosted">Self-hosted model (data stays on our infrastructure)</option><option value="anthropic">Anthropic Claude (external provider)</option></Select></Field>
        <Field label="Model" hint={external ? 'Leave empty for claude-opus-5-5.' : 'The model name your server expects.'}><Input name="model" defaultValue={v.model} placeholder={external ? 'claude-opus-5-5' : 'Model name'} /></Field>
      </div>
      <Field label="Endpoint" hint={external ? 'Leave empty to use Anthropic’s API. The key is read from the ANTHROPIC_API_KEY environment variable on the server.' : 'OpenAI-compatible base URL, e.g. https://llm.example.eu/v1. An optional key is read from AI_API_KEY.'}>
        <Input name="endpoint" defaultValue={v.endpoint} placeholder="https://…" /></Field>
      <Field label="Highest classification that may be sent to the model" hint="Items above this level are never included, even when the member can open them.">
        <Select name="maxClassification" value={max} onChange={(e) => setMax(e.target.value)}>
          <option value="public">Public only</option><option value="internal">Up to internal</option><option value="confidential">Up to confidential</option>
          <option value="restricted" disabled={external}>Up to restricted{external ? ' (not for external providers)' : ''}</option>
        </Select></Field>
      {external && (
        <label className="flex items-start gap-3 border border-danger/30 bg-danger-soft/40 p-3 text-sm animate-pop">
          <input type="checkbox" name="dataProtectionConfirmed" defaultChecked={v.dataProtectionConfirmed} className="mt-0.5 accent-[var(--danger)]" />
          <span><span className="flex items-center gap-1.5 font-medium text-ink"><ShieldAlert className="h-4 w-4 text-danger" />I confirm the data protection arrangements</span>
            <span className="block text-xs text-ink-2">A data processing agreement with this provider is signed, international transfers are covered by appropriate safeguards, the provider does not train on our data, and the controller has authorised sending research content to it. Your name and the date are recorded.{v.confirmedAt ? ` Last confirmed ${v.confirmedAt.slice(0, 10)}.` : ''}</span></span>
        </label>
      )}
      {external && max === 'confidential' && (
        <label className="flex items-start gap-3 border border-danger/30 bg-danger-soft/40 p-3 text-sm animate-pop">
          <input type="checkbox" name="confidentialConfirmed" className="mt-0.5 accent-[var(--danger)]" />
          <span><span className="font-medium text-ink">Also send material classified confidential</span>
            <span className="block text-xs text-ink-2">Only if the controller has explicitly authorised it for this provider.</span></span>
        </label>
      )}
      <div className="flex justify-end"><SubmitButton><Save className="h-4 w-4" />Save assistant settings</SubmitButton></div>
    </ActionForm>
  );
}

export function HandleRequest({ id, type }: { id: string; type: string }) {
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen} title={`Handle ${type} request`} trigger={<button className={btn('secondary', 'xs')}>Handle</button>}>
      <ActionForm action={handleDataRequest.bind(null, id)} onSuccess={() => setOpen(false)} className="space-y-3">
        <Field label="Status"><Select name="status" defaultValue="in_progress"><option value="in_progress">In progress</option><option value="completed">Completed</option><option value="rejected">Refused (with reason)</option></Select></Field>
        <Field label="Note to the person" hint="Required when refusing: explain the legal or accountability reason."><Textarea name="resolution" className="min-h-20" /></Field>
        <div className="flex justify-end"><SubmitButton>Save</SubmitButton></div>
      </ActionForm>
    </Dialog>
  );
}

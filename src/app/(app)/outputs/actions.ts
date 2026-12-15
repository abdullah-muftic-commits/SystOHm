'use server';
import { revalidatePath } from 'next/cache';
import { requireMember, requirePerm } from '@/lib/auth';
import { asUser } from '@/lib/db';
import { run, UserError } from '@/lib/action';
import { audit } from '@/lib/events';
import { DOI } from '@/lib/database-model';
import { createZenodoDraft, depositFiles, depositSchema, zenodoConfigured, type DepositMetadata } from '@/lib/zenodo';

/** An output qualifies when it is an approved document or the recorded final output of a deliverable. */
async function eligible(tx: Parameters<Parameters<typeof asUser>[1]>[0], resourceId: string) {
  const [r] = await tx<{ ok: boolean }[]>`
    select (r.kind in ('document','file') and (r.status = 'approved' or exists (select 1 from deliverables d where d.final_output_id = r.id))) as ok
      from resources r where r.id = ${resourceId} and r.deleted_at is null`;
  return !!r?.ok;
}

export async function prepareDeposit(resourceId: string, input: DepositMetadata, confirm: { authors: boolean; rights: boolean }) {
  return run(async () => {
    const u = await requireMember();
    requirePerm(u, 'outputs.deposit');
    if (!confirm.authors) throw new UserError('Confirm that the author list has been agreed with the authors.');
    if (!confirm.rights) throw new UserError('Confirm that the output may be published openly under the chosen licence and contains no confidential or personal data.');
    const meta = depositSchema.parse(input);
    return asUser(u.id, async (tx) => {
      if (!(await eligible(tx, resourceId))) throw new UserError('Only approved documents and recorded final outputs of deliverables can be deposited.');
      const [open] = await tx<{ n: number }[]>`select count(*)::int as n from deposits where resource_id = ${resourceId} and status in ('prepared','draft_created')`;
      if (open.n) throw new UserError('A deposit of this output is already in progress. Continue it below.');
      const [d] = await tx<{ id: string }[]>`insert into deposits(resource_id, metadata, created_by) values (${resourceId}, ${tx.json(meta as never)}, ${u.id}) returning id`;
      await audit(tx, 'output.deposit_prepared', { resourceId, new: { depositId: d.id, title: meta.title, licence: meta.licence, creators: meta.creators.length, confirmedAuthors: true, confirmedRights: true } });
      revalidatePath('/outputs');
      return d.id;
    });
  }, 'Deposit prepared');
}

export async function updateDeposit(id: string, input: DepositMetadata) {
  return run(async () => {
    const u = await requireMember();
    requirePerm(u, 'outputs.deposit');
    const meta = depositSchema.parse(input);
    await asUser(u.id, async (tx) => {
      const [d] = await tx<{ resourceId: string; status: string }[]>`select resource_id, status from deposits where id = ${id}`;
      if (!d) throw new UserError('This deposit no longer exists.');
      if (d.status !== 'prepared') throw new UserError('The Zenodo draft already exists. Edit the metadata on Zenodo before publishing.');
      await tx`update deposits set metadata = ${tx.json(meta as never)}, updated_by = ${u.id}, updated_at = now() where id = ${id}`;
      await audit(tx, 'output.deposit_updated', { resourceId: d.resourceId, new: { depositId: id } });
    });
    revalidatePath('/outputs');
  }, 'Deposit updated');
}

export async function sendToZenodo(id: string) {
  return run(async () => {
    const u = await requireMember();
    requirePerm(u, 'outputs.deposit');
    if (!zenodoConfigured()) throw new UserError('Zenodo is not connected yet. Download the deposit package instead, or ask the administrator to set ZENODO_TOKEN.');
    const { meta, files, resourceId } = await asUser(u.id, async (tx) => {
      const [d] = await tx<{ resourceId: string; status: string; metadata: DepositMetadata }[]>`select resource_id, status, metadata from deposits where id = ${id}`;
      if (!d) throw new UserError('This deposit no longer exists.');
      if (d.status !== 'prepared') throw new UserError('A Zenodo draft has already been created for this deposit.');
      if (!(await eligible(tx, d.resourceId))) throw new UserError('This output is no longer approved, so it cannot be deposited.');
      const files = await depositFiles(tx, d.resourceId);
      if (!files.length) throw new UserError('There is no file to deposit (or the file was blocked by the malware scan).');
      return { meta: d.metadata, files, resourceId: d.resourceId };
    });
    // Network call outside the transaction; the result is recorded afterwards.
    const draft = await createZenodoDraft(meta, files);
    await asUser(u.id, async (tx) => {
      await tx`update deposits set status = 'draft_created', remote_id = ${draft.id}, remote_url = ${draft.url}, updated_by = ${u.id}, updated_at = now() where id = ${id}`;
      await audit(tx, 'output.zenodo_draft_created', { resourceId, new: { depositId: id, zenodoId: draft.id, files: files.map((f) => f.name) } });
    });
    revalidatePath('/outputs');
    return draft.url;
  }, 'Draft created on Zenodo. Review it there and press Publish when ready.');
}

export async function recordDoi(id: string, doiInput: string) {
  return run(async () => {
    const u = await requireMember();
    requirePerm(u, 'outputs.deposit');
    const m = doiInput.trim().match(DOI);
    if (!m) throw new UserError('Enter the DOI Zenodo assigned, for example 10.5281/zenodo.1234567.');
    const doi = m[1];
    return asUser(u.id, async (tx) => {
      const [d] = await tx<{ resourceId: string }[]>`select resource_id from deposits where id = ${id}`;
      if (!d) throw new UserError('This deposit no longer exists.');
      await tx`update deposits set status = 'published', doi = ${doi}, updated_by = ${u.id}, updated_at = now() where id = ${id}`;
      // Add the DOI to the item itself when the person may edit it; otherwise the item's managers can add it.
      const [lvl] = await tx<{ n: number }[]>`select app.level_for(${d.resourceId}, ${u.id}) as n`;
      const onItem = lvl.n >= 3;
      if (onItem) await tx`update resources set doi = ${doi}, updated_by = ${u.id} where id = ${d.resourceId}`;
      await audit(tx, 'output.doi_recorded', { resourceId: d.resourceId, new: { depositId: id, doi, addedToItem: onItem } });
      revalidatePath('/outputs');
      return { onItem };
    });
  }, 'DOI recorded');
}

export async function withdrawDeposit(id: string) {
  return run(async () => {
    const u = await requireMember();
    requirePerm(u, 'outputs.deposit');
    await asUser(u.id, async (tx) => {
      const [d] = await tx<{ resourceId: string; status: string }[]>`select resource_id, status from deposits where id = ${id}`;
      if (!d) throw new UserError('This deposit no longer exists.');
      if (d.status === 'published') throw new UserError('Published records cannot be withdrawn from here. Zenodo records are permanent; contact Zenodo support if needed.');
      await tx`update deposits set status = 'withdrawn', updated_by = ${u.id}, updated_at = now() where id = ${id}`;
      await audit(tx, 'output.deposit_withdrawn', { resourceId: d.resourceId, new: { depositId: id, hadZenodoDraft: d.status === 'draft_created' } });
    });
    revalidatePath('/outputs');
  }, 'Deposit withdrawn');
}

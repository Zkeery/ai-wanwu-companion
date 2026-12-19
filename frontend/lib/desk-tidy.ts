import { request } from './api';
import { array, object, type Character } from './contracts';

export type Partner = Pick<Character, 'id' | 'created_at'>;
export type DeskRecord = { partner: Partner; revision: number; completed_at: number };
export type DeskState = {
  step: 0 | 1 | 2; revision: number; partner: Partner | null; records: DeskRecord[]; more: boolean;
};
export type DeskAction = 'paper' | 'book' | 'abandon' | 'restart';

export function samePartner(a: Partner, b: Partner) {
  return a.id === b.id && a.created_at === b.created_at;
}

const invalid = () => new Error('暂时无法核对书桌进度');

function integer(value: unknown, min: number) {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < min) throw invalid();
  return value;
}

function partner(value: unknown): Partner {
  const row = object(value);
  if (typeof row.created_at !== 'string' || !Number.isFinite(Date.parse(row.created_at))) throw invalid();
  return { id: integer(row.id, 1), created_at: row.created_at };
}

export function parseDesk(value: unknown, before?: number): DeskState {
  const row = object(value);
  const { step, more } = row;
  if ((step !== 0 && step !== 1 && step !== 2) || typeof more !== 'boolean') throw invalid();
  const revision = integer(row.revision, step);
  const person = row.partner === null ? null : partner(row.partner);
  if ((step === 0) !== (person === null)) throw invalid();
  let previous = before ?? revision + 1;
  const records = array(row.records, raw => {
    const entry = object(raw);
    const rev = integer(entry.revision, 2);
    const time = integer(entry.completed_at, 0);
    if (rev >= previous || rev > revision || time > 253402300799) throw invalid();
    previous = rev;
    return { revision: rev, completed_at: time, partner: partner(entry.partner) };
  });
  if (more && !records.length) throw invalid();
  if (!before && step === 2 && (records[0]?.revision !== revision ||
    !person || !samePartner(person, records[0].partner))) throw invalid();
  return { revision, step, partner: person, records, more };
}

const path = (id: string) => `/living/spaces/${encodeURIComponent(id)}/desk-tidy`;

export const deskApi = {
  async read(id: string, signal: AbortSignal, before?: number) {
    return parseDesk(await request(path(id) + (before ? '?before=' + before : ''), { signal }), before);
  },
  async save(id: string, signal: AbortSignal, action: DeskAction, revision: number, person: Partner | null) {
    const result = parseDesk(await request(path(id), {
      method: 'POST', signal,
      body: JSON.stringify({ action, expected_revision: revision,
        partner: person && { id: person.id, created_at: person.created_at } }),
    }));
    if (result.revision !== revision + 1 || result.step !== (action === 'paper' ? 1 : action === 'book' ? 2 : 0) ||
        (person && (!result.partner || !samePartner(person, result.partner)))) throw invalid();
    return result;
  },
};

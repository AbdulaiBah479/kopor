import { describe, expect, it } from 'vitest';
import { merge } from '@/cloud/sync';
import { db } from '@/db/schema';

describe('offline contact sync', () => {
  it.each([99, 100])('keeps an unsent edit when the server timestamp is %i', async (timestamp) => {
    const id = 'pending-' + timestamp;
    const row = { id, org_id: 'shop', name: 'Original', created_at: 1, updated_at: 90 };
    await merge('contacts', [row]);
    await db.contacts.update(id, { name: 'Offline', updated_at: 100, dirty: 1 });
    await merge('contacts', [{ ...row, updated_at: timestamp }]);
    expect(await db.contacts.get(id)).toMatchObject({ name: 'Offline', dirty: 1, updated_at: 100 });
  });

  it('applies a newer server edit once even when a revision is read twice', async () => {
    const row = { id: 'replay', org_id: 'shop', created_at: '1', updated_at: '100', name: 'Original' };
    await merge('contacts', [row]);
    await db.contacts.update(row.id, { name: 'Offline', dirty: 1 });
    const remote = { ...row, name: 'Latest', updated_at: '101', rev: 320 };
    await merge('contacts', [remote]);
    await merge('contacts', [remote]);
    expect(await db.contacts.get(row.id)).toEqual({ ...row, name: 'Latest', created_at: 1, updated_at: 101, dirty: 0 });
  });
});

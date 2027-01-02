import { describe, expect, it } from 'vitest';
import { merge } from '@/cloud/sync';
import { db, KoporDB } from '@/db/schema';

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

it('reconciles two offline devices after out-of-order delivery and replay', async () => {
  const devices = [new KoporDB('owner-qa'), new KoporDB('staff-qa')];
  try {
    const original = { id: 'contact', org_id: 'shop', name: 'Original', created_at: 1, updated_at: 1 };
    for (const device of devices) await merge('contacts', [original], device);
    await devices[0].contacts.update('contact', { name: 'Owner', updated_at: 2, dirty: 1 });
    await devices[1].contacts.update('contact', { name: 'Staff', updated_at: 3, dirty: 1 });
    const earlier = { ...original, name: 'Owner', updated_at: 2 };
    const latest = { ...original, name: 'Staff', updated_at: 3 };
    await merge('contacts', [earlier], devices[1]);
    expect(await devices[1].contacts.get('contact')).toMatchObject({ name: 'Staff', dirty: 1 });
    // A successful push acknowledges the staff edit.
    await devices[1].contacts.update('contact', { dirty: 0 });
    for (const device of devices) {
      await merge('contacts', [latest, earlier, latest], device);
      expect(await device.contacts.toArray()).toEqual([{ ...latest, dirty: 0 }]);
    }
  } finally {
    await Promise.all(devices.map((device) => device.delete()));
  }
});

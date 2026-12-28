import test from 'node:test';
import assert from 'node:assert/strict';
import { filterRealProposals } from '../src/lib/supabase/filterProposals.ts';

test('lista de propostas: apagada some, não apagada fica', () => {
  const visible = { id: 'a', number: 4202, title: 'Proposta', deleted_at: null };
  const deleted = { id: 'b', number: 1, deleted_at: '2026-01-01T00:00:00Z' };

  assert.deepEqual(filterRealProposals([visible, deleted, null, { number: 2 }]), [visible]);
  assert.deepEqual(filterRealProposals(undefined), []);
});

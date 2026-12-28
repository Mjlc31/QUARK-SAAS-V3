// node --test --experimental-strip-types src/lib/dates.test.ts
// O fuso do processo fica em UTC de propósito: o resultado não pode depender dele.
process.env.TZ = 'UTC';
import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import { addDaysIso, addMonthsIso, maceioDay, recordDay, todayIso } from './dates.ts';

const MOMENTOS = [
  // [hora de Maceió, hoje, amanhã, daqui a 6 meses]
  ['2027-01-31T20:59:00-03:00', '2027-01-31', '2027-02-01', '2027-07-31'],
  ['2027-01-31T21:00:00-03:00', '2027-01-31', '2027-02-01', '2027-07-31'],
  ['2026-12-31T23:59:00-03:00', '2026-12-31', '2027-01-01', '2027-07-01'],
  ['2027-01-01T00:00:00-03:00', '2027-01-01', '2027-01-02', '2027-07-01'],
];

for (const [hora, hoje, amanha, seisMeses] of MOMENTOS) {
  test(`hoje, amanhã e 6 meses às ${hora}`, () => {
    mock.timers.enable({ apis: ['Date'], now: new Date(hora) });
    try {
      assert.equal(todayIso(), hoje);
      assert.equal(addDaysIso(1), amanha);
      assert.equal(addMonthsIso(6), seisMeses);
    } finally {
      mock.timers.reset();
    }
  });
}

test('instante do banco vira o dia de Maceió; data só de dia não muda', () => {
  assert.equal(maceioDay('2027-01-01T01:00:00+00:00'), '2026-12-31');
  assert.equal(maceioDay('2027-01-01T03:00:00Z'), '2027-01-01');
  assert.equal(maceioDay('2027-01-01'), '2027-01-01');
  assert.equal(addDaysIso(0, '2027-01-01'), '2027-01-01');
});

test('data de instalação gravada à meia-noite UTC fica no mesmo dia', () => {
  assert.equal(recordDay('2027-02-01T00:00:00+00:00'), '2027-02-01');
  assert.equal(recordDay('2027-02-01T00:00:00.000Z'), '2027-02-01');
  assert.equal(recordDay('2027-02-01T00:30:00Z'), '2027-01-31');
});

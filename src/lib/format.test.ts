// TZ=America/Maceio node --test --experimental-strip-types src/lib/format.test.ts
process.env.TZ = 'America/Maceio';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatDateOnlyBR, isDateExpired, isDueToday } from './format.ts';

// 31/12 às 23h30 em Maceió já é 01/01 em UTC
const noite = new Date('2027-01-01T02:30:00Z');

test('prazo de hoje não está atrasado, o de ontem está (noite e virada do ano)', () => {
  assert.equal(noite.getDate(), 31);
  assert.equal(isDateExpired('2026-12-31', noite), false);
  assert.equal(isDueToday('2026-12-31', noite), true);
  assert.equal(isDateExpired('2026-12-30', noite), true);
  assert.equal(isDueToday('2027-01-01', noite), false);
  assert.equal(isDateExpired('2027-01-01', noite), false);
});

test('logo depois da meia-noite o dia anterior passa a contar como atrasado', () => {
  const madrugada = new Date('2027-02-01T03:05:00Z'); // 01/02 00h05 em Maceió
  assert.equal(isDateExpired('2027-01-31', madrugada), true);
  assert.equal(isDueToday('2027-02-01', madrugada), true);
});

test('data só de dia é exibida como está; vazia não vira "Invalid Date"', () => {
  assert.equal(formatDateOnlyBR('2027-01-01'), '01/01/2027');
  assert.equal(formatDateOnlyBR(''), null);
  assert.equal(formatDateOnlyBR(null), null);
  assert.equal(isDueToday(null), false);
});

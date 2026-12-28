import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_QUICK, quickQuote } from '../src/lib/quick-quote.ts';
import { quickEstimate } from '../src/lib/quick-estimate.ts';
import { fioBFactor } from '../src/lib/pricing.ts';

const quote = (year, extra = {}) => quickQuote({ ...DEFAULT_QUICK, ...extra }, year);

test('orçamento rápido: Fio B sobe ano a ano', () => {
  const q = quote(2026);
  assert.equal(q.modules, 10);
  assert.ok(q.savings25y > 148_000 && q.savings25y < 152_000, String(q.savings25y));
  assert.ok(quote(2027).savings25y < q.savings25y);
  assert.ok(q.annualSavings > quote(2027).annualSavings); // 60% contra 75% no 1º ano
  // nunca mais que repetir o 1º ano (o erro antigo)
  assert.ok(q.savings25y < q.annualSavings * 25 * 0.95);
  // a partir de 2029 o percentual é fixo em 100%
  const fim = quote(2029);
  assert.equal(fioBFactor(2029), 1);
  assert.ok(Math.abs(fim.savings25y - fim.annualSavings * 25 * 0.95) < 0.01);
});

test('orçamento rápido: retorno soma ano a ano até o preço à vista', () => {
  const q = quote(2026);
  assert.ok(q.paybackYears >= Number((q.cashPrice / q.annualSavings).toFixed(1)));
  const fim = quote(2029);
  assert.equal(fim.paybackYears, Number((fim.cashPrice / fim.annualSavings).toFixed(1)));
  assert.equal(quote(2026, { price: 0 }).paybackYears, 0);
});

test('quickEstimate: parâmetros novos não mudam o padrão e yearlySavings segue o motor', () => {
  for (const bill of [100, 300, 700, 2000, 5000]) {
    const base = quickEstimate({ bill });
    assert.deepEqual(quickEstimate({ bill, tariffIncrease: undefined, startYear: undefined }), base);
    const proj = quickEstimate({ bill, tariffIncrease: 4, startYear: 2026 });
    assert.equal(proj.yearlySavings.length, 25);
    assert.equal(proj.consumption, base.consumption);
    assert.ok(proj.yearlySavings.every((v) => v >= 0));
  }
});

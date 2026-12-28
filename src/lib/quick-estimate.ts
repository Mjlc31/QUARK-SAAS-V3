/**
 * Estimativa instantânea para a página de captura: a partir do valor da conta de luz,
 * dimensiona o sistema e calcula a economia com o mesmo motor das propostas (fio B, taxa
 * mínima e iluminação pública inclusos). Não mostra preço: isso é papel do consultor.
 */
import { DEFAULT_INPUTS, effectiveTariff } from "./defaults.ts";
import { calcEnergy, type ConnectionType } from "./pricing.ts";

export const QUICK_MODULE_W = 610;
const MODULE_AREA_M2 = 2.7;

export interface QuickParams {
  bill: number; // R$ por mês
  consumption?: number; // kWh/mês lido da fatura; quando vem, substitui a estimativa pelo valor
  connectionType?: ConnectionType;
  tariff?: number;
  sunHours?: number;
  fioBTariff?: number;
  publicLighting?: number;
  tariffIncrease?: number; // % ao ano na projeção
  startYear?: number; // ano de início (define o percentual do fio B)
}

export function quickEstimate(p: QuickParams) {
  const lighting = p.publicLighting ?? DEFAULT_INPUTS.publicLighting;
  // Com consumo e valor da conta reais (sem tarifa), a tarifa média é a da própria conta, sem a iluminação pública.
  const ownTariff = p.tariff == null && p.consumption && p.bill > lighting ? (p.bill - lighting) / p.consumption : undefined;
  const tariff = effectiveTariff(p.tariff ?? ownTariff);
  const sunHours = p.sunHours || DEFAULT_INPUTS.sunHours;
  const connectionType = p.connectionType ?? "bi";
  const consumption = Math.max(0, Math.round(p.consumption ?? (Math.max(0, p.bill) - lighting) / tariff));
  const kwpNeeded = consumption / (sunHours * 30 * DEFAULT_INPUTS.performanceRatio);
  const modules = Math.max(consumption > 0 ? 4 : 0, Math.ceil((kwpNeeded * 1000) / QUICK_MODULE_W));
  const energy = calcEnergy(
    {
      ...DEFAULT_INPUTS,
      modulePowerW: QUICK_MODULE_W,
      moduleQty: modules,
      consumptionKwh: consumption,
      tariff,
      sunHours,
      connectionType,
      fioBTariff: p.fioBTariff ?? DEFAULT_INPUTS.fioBTariff,
      publicLighting: lighting,
      tariffIncrease: p.tariffIncrease ?? DEFAULT_INPUTS.tariffIncrease,
    },
    0,
    p.startYear,
  );
  return {
    consumption,
    kwp: (modules * QUICK_MODULE_W) / 1000,
    modules,
    areaM2: Math.round(modules * MODULE_AREA_M2),
    generation: Math.round(energy.monthlyGeneration),
    billBefore: energy.monthlyBillBefore,
    billAfter: energy.monthlyBillAfter,
    monthlySavings: energy.monthlySavings,
    savingsPct: energy.savingsPct,
    annualSavings: energy.annualSavings,
    savings25y: energy.savings25y,
    yearlySavings: energy.cashflow.map((c) => c.savings),
    co2Tons25y: energy.co2TonsPerYear * 25,
    trees: energy.treesEquivalent,
  };
}

export type QuickEstimate = ReturnType<typeof quickEstimate>;

/** Regra de envio da proposta solar (#8). S.A.V.E não tem kWp de geração e fica de fora. */
export const SOLAR_SEND_ERROR =
  "Proposta sem preço ou sem potência não pode ser enviada. Preencha o kit, a quantidade e a potência das placas.";

export function canSendProposal(p: { inputs?: object | null; final_price?: unknown; power_kwp?: unknown }): boolean {
  if ((p.inputs as { product?: unknown } | null)?.product === "save") return true;
  return Number(p.final_price) > 0 && Number(p.power_kwp) > 0;
}

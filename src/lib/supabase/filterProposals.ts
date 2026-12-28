import type { StoredProposal } from "./client";

/** Esconde propostas apagadas e linhas sem id. */
export function filterRealProposals(list: any[]): StoredProposal[] {
  if (!Array.isArray(list)) return [];
  return list.filter(p => Boolean(p && p.id && !p.deleted_at));
}

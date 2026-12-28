// Qual versão do contrato vale: a assinada, senão a mais nova que terminou de ser gerada (issue #45).

export type VersionLike = { id: string; version: number; status: string; document_id: string | null };

export function resumirVersoes<T extends VersionLike>(versoes: T[]) {
  const ordem = [...versoes].sort((a, b) => b.version - a.version);
  const assinada = ordem.find((v) => v.status === "assinado") ?? null;
  const vigente = ordem.find((v) => v.status !== "rascunho") ?? ordem[0];
  // "enviado" sem documento = envio interrompido: pode tentar de novo
  const podeEnviar = !assinada && (vigente.status === "gerado" || (vigente.status === "enviado_assinatura" && !vigente.document_id));
  const substituidas = assinada ? [] : ordem.filter((v) => v.version < vigente.version && v.status === "enviado_assinatura" && v.document_id);
  return { ordem, assinada, atual: assinada ?? vigente, enviavel: podeEnviar ? vigente : null, substituidas };
}

// Lista de clientes do seletor da aba de Contratos.
// Regra: todo cliente do CRM aparece, em qualquer fase. Só a busca por texto filtra.

type LeadLike = {
  name?: string | null;
  cpfCnpj?: string | null;
  city?: string | null;
  phone?: string | null;
};

export function listarClientesParaContrato<T extends LeadLike>(leads: T[], busca: string): T[] {
  // Ordenação estrita alfabética A-Z por nome
  const sorted = [...leads].sort((a, b) => (a.name || '').localeCompare(b.name || '', 'pt-BR'));

  const q = busca.trim().toLowerCase();
  if (!q) return sorted;
  return sorted.filter((l) =>
    (l.name && l.name.toLowerCase().includes(q)) ||
    (l.cpfCnpj && l.cpfCnpj.includes(q)) ||
    (l.city && l.city.toLowerCase().includes(q)) ||
    (l.phone && l.phone.includes(q))
  );
}

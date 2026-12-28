export async function api<T>(path: string, init?: RequestInit): Promise<T> {
  // Mesma origem: função serverless em produção (api/contratos.js), proxy do Vite para o Express em dev.
  const res = await fetch(`/api/contratos${path}`, { ...init, headers: { "content-type": "application/json", ...init?.headers } });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(body.error || `Erro ${res.status}`), { status: res.status });
  return body as T;
}

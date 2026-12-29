// Lote 1: a tela só mostra o que está no banco e só diz "salvo" quando o banco confirma.
// Dados inventados; todo o Supabase é respondido em memória. Não toca o banco.
import { test, expect, type Page, type Route } from "@playwright/test";

type Row = Record<string, any>;
type Tables = Record<string, Row[]>;
const CLIENTE = "33333333-3333-4333-8333-333333333333";
const USER = "11111111-1111-4111-8111-111111111111";
const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*" };
const json = (route: Route, status: number, body: unknown) => route.fulfill({ status, headers: cors, contentType: "application/json", body: JSON.stringify(body) });

async function abrir(page: Page, rota: string, tables: Tables = {}, local: Record<string, string> = {}, falha: string[] = []) {
  const db = { tables, writes: [] as { method: string; table: string; body: any }[], failRead: new Set<string>(falha), failWrite: new Set<string>(), zeroWrite: new Set<string>(), deadRoutes: [] as string[] };
  await page.clock.setFixedTime(new Date("2026-12-27T15:00:00Z"));
  await page.addInitScript(
    ({ user, local }) => {
      if (sessionStorage.getItem("seeded")) return;
      sessionStorage.setItem("seeded", "1");
      localStorage.setItem("quark_cache_epoch", "v4.2-clean-crm-20261101");
      localStorage.setItem("quark-auth-token", JSON.stringify({ access_token: "x.y.z", refresh_token: "r", token_type: "bearer", expires_in: 3600, expires_at: 4102444800, user }));
      for (const [k, v] of Object.entries(local)) localStorage.setItem(k, v);
    },
    { user: { id: USER, email: "vendedor@exemplo.com", aud: "authenticated", app_metadata: {}, user_metadata: { name: "Vendedor Exemplo", role: "admin" }, created_at: "2026-01-01T00:00:00Z" }, local },
  );
  await page.routeWebSocket(/\/realtime\/v1\//, () => {});
  await page.route(/^https?:\/\/[^/]+\/(api|agent)\//, (route) => {
    db.deadRoutes.push(new URL(route.request().url()).pathname);
    return json(route, 404, { error: "NOT_FOUND" }); // como em produção
  });
  await page.route(/\/(rest|auth|storage|functions)\/v1\//, (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const table = url.pathname.split("/rest/v1/")[1] ?? "";
    const one = req.headers().accept?.includes("pgrst.object");
    if (req.method() === "OPTIONS") return json(route, 200, {});
    if (req.method() === "GET") {
      if (db.failRead.has(table)) return json(route, 500, { message: "boom" });
      const rows = (tables[table] ?? []).filter((r) => !r.deleted_at);
      return json(route, 200, one ? (rows[0] ?? null) : rows);
    }
    if (table.startsWith("rpc/") || !table) return json(route, 200, tables[table] ?? []);
    const body = req.postDataJSON();
    db.writes.push({ method: req.method(), table, body });
    if (db.failWrite.has(table)) return json(route, 403, { code: "42501", message: "permission denied for table users" });
    if (db.zeroWrite.has(table)) return json(route, 200, []);
    if (req.method() === "POST") {
      const rows = (Array.isArray(body) ? body : [body]).map((r, i) => ({ id: `novo-${db.writes.length}-${i}`, created_at: "2026-12-27T15:00:00Z", ...r }));
      tables[table] = [...(tables[table] ?? []), ...rows];
      return json(route, 201, rows);
    }
    const ids = (url.searchParams.get("id") ?? "").replace(/^(eq\.|in\.\()|\)$/g, "").split(",");
    const hit = (tables[table] ?? []).filter((r) => ids.includes(r.id));
    hit.forEach((r) => Object.assign(r, body));
    return json(route, 200, hit);
  });
  await page.goto(rota, { waitUntil: "domcontentloaded" });
  return db;
}
const gravou = (db: Awaited<ReturnType<typeof abrir>>, table: string, method = "POST") => db.writes.filter((w) => w.table === table && w.method === method).map((w) => w.body);
const portal = (): Tables => ({ client_portal_users: [{ id: CLIENTE, auth_user_id: USER, name: "Cliente Portal", is_active: true, deleted_at: null }] });

/* ------------------------------------------------------------------ Portal */

const abrirNovoChamado = async (page: Page) => {
  await page.getByRole("button", { name: /Novo Chamado|Abrir Chamado/i }).first().click();
  await page.getByPlaceholder("Ex: Problema com o inversor").fill("Inversor desligado");
  await page.getByPlaceholder("Descreva sua solicitação com detalhes...").fill("Parou ontem");
};

test("portal: chamado do cliente chega ao banco com o cadastro dele", async ({ page }) => {
  const db = await abrir(page, "/portal/tickets", portal());
  await abrirNovoChamado(page);
  await page.getByRole("button", { name: "Abrir Chamado", exact: true }).last().click();
  await expect(page.getByText("Chamado enviado com sucesso.")).toBeVisible();
  expect(gravou(db, "support_tickets")).toEqual([expect.objectContaining({ client_id: CLIENTE, subject: "Inversor desligado", description: "Parou ontem", category: "manutencao", priority: "urgente", status: "aberto" })]);
  await expect(page.getByText("Inversor desligado")).toBeVisible();
  expect(db.deadRoutes.filter((r) => r.includes("tickets"))).toEqual([]);
});

test("portal: cliente vê a resposta da equipe e a dele é gravada", async ({ page }) => {
  const t = portal();
  t.support_tickets = [{ id: "44444444-4444-4444-8444-444444444444", client_id: CLIENTE, subject: "Dúvida", description: "Olá", category: "financeiro", status: "aberto", created_at: "2026-12-20T10:00:00Z", ticket_messages: [{ sender_type: "operator", message: "Já estamos vendo", created_at: "2026-12-21T10:00:00Z" }] }];
  const db = await abrir(page, "/portal/tickets", t);
  await page.getByText("Dúvida", { exact: true }).click();
  await expect(page.getByText("Já estamos vendo").last()).toBeVisible();
  const campo = page.getByPlaceholder("Digite sua mensagem e pressione Enter...");
  db.failWrite.add("ticket_messages");
  await campo.fill("Obrigado");
  await campo.press("Enter");
  await expect(page.getByRole("alert")).toContainText("não foi enviada");
  await expect(campo).toHaveValue("Obrigado");
  db.failWrite.clear();
  await campo.press("Enter");
  await expect(campo).toHaveValue("");
  expect(gravou(db, "ticket_messages").pop()).toEqual({ ticket_id: "44444444-4444-4444-8444-444444444444", sender_type: "client", message: "Obrigado" });
});

test("portal: indicação recusada avisa e mantém os dados; confirmada chega ao CRM", async ({ page }) => {
  const db = await abrir(page, "/portal/shop", portal());
  const nome = page.getByPlaceholder("Ex: Carlos Eduardo");
  await nome.fill("Amigo Exemplo");
  await page.getByPlaceholder("(82) 99999-0000").first().fill("82911112222");
  db.failWrite.add("leads");
  await page.locator("form button[type=submit]").click();
  await expect(page.getByText(/A indicação não foi enviada/)).toBeVisible();
  await expect(nome).toHaveValue("Amigo Exemplo");
  db.failWrite.clear();
  await page.locator("form button[type=submit]").click();
  await expect(page.getByText(/Indicação enviada com sucesso/)).toBeVisible();
  expect(gravou(db, "client_referrals")).toEqual([expect.objectContaining({ referrer_client_id: CLIENTE, referred_phone: "82911112222", lead_id: db.tables.leads[0].id })]);
});

/* ------------------------------------------------------------------ Tickets da equipe */

const chamado = (): Tables => ({ support_tickets: [{ id: "t1", subject: "Sem geração", client_name: "Cliente Um", status: "aberto", priority: "alta", category: "manutencao", description: "Parou", created_at: "2026-12-20T10:00:00Z" }] });

test("tickets: resposta que falha continua no campo; status só muda com o banco", async ({ page }) => {
  const db = await abrir(page, "/tickets", chamado());
  await page.getByText("Sem geração").first().click();
  const campo = page.locator("textarea, input[placeholder*='resposta' i]").last();
  db.failWrite.add("ticket_messages");
  await campo.fill("Vamos aí amanhã");
  await page.getByRole("button", { name: "Enviar resposta" }).click();
  await expect(page.getByText("A resposta não foi enviada")).toBeVisible();
  await expect(campo).toHaveValue("Vamos aí amanhã");
  db.failWrite.clear();
  await page.getByRole("button", { name: "Enviar resposta" }).click();
  await expect(campo).toHaveValue("");
  db.zeroWrite.add("support_tickets");
  await page.getByRole("button", { name: "resolvido", exact: true }).click();
  await expect(page.getByText("O status não foi alterado")).toBeVisible();
  expect(db.tables.support_tickets[0].status).toBe("aberto");
});

/* ------------------------------------------------------------------ Manutenção */

const novaOS = async (page: Page) => {
  await page.getByRole("button", { name: /Novo Serviço|Nova OS|Novo/i }).first().click();
  const form = page.locator("form");
  await form.locator("input").first().fill("Cliente Manual");
  await form.locator("input[type=date]").fill("2027-01-10");
  await form.locator("input[type=number]").first().fill("350");
  await form.locator("button[type=submit]").click();
};

test("manutenção: recusa mantém o formulário aberto; confirmação salva e aparece", async ({ page }) => {
  const db = await abrir(page, "/maintenance", { maintenance_services: [] });
  db.failWrite.add("maintenance_services");
  await novaOS(page);
  await expect(page.getByText("O serviço não foi salvo")).toBeVisible();
  await expect(page.locator("form")).toBeVisible();
  db.failWrite.clear();
  await page.locator("form button[type=submit]").click();
  await expect(page.getByText("Serviço salvo.")).toBeVisible();
  await expect(page.locator("form")).toHaveCount(0);
  await expect(page.getByText("Cliente Manual").first()).toBeVisible();
});

test("pós-venda: prevista vira agendamento com o cliente certo e some da lista", async ({ page }) => {
  const db = await abrir(page, "/maintenance", {
    maintenance_services: [],
    client_intelligence: [{ id: "ci1", client_id: CLIENTE, client_name: "Usina Exemplo", next_maintenance_date: "2027-02-10", client: { phone: "82900001111", city: "Maceió" } }],
  });
  await expect(page.getByText("1 cliente com manutenção prevista")).toBeVisible();
  await expect(page.getByRole("main").getByRole("link", { name: "WhatsApp" })).toHaveAttribute("href", /wa\.me\/5582900001111/);
  await page.getByRole("button", { name: "Agendar" }).click();
  await page.locator("form input[type=number]").first().fill("350");
  await page.locator("form button[type=submit]").click();
  await expect(page.getByText("Serviço salvo.")).toBeVisible();
  expect(gravou(db, "maintenance_services")[0]).toMatchObject({ client_id: CLIENTE, client_name: "Usina Exemplo", scheduled_date: "2027-02-10" });
  await expect(page.getByText("cliente com manutenção prevista")).toHaveCount(0);
});

/* ------------------------------------------------------------------ Obras */

test("obras: sem cliente do portal avança com confirmação e, se falhar no meio, volta", async ({ page }) => {
  const db = await abrir(page, "/engineering", {
    project_tracking: [{ id: "o1", client_id: null, opportunity_id: "op1", user_id: USER, phase: "venda_confirmada", phase_label: "Venda", started_at: "2026-11-01T12:00:00Z", is_current: true, opportunities: { id: "op1", title: "Obra Exemplo", client_name: "Obra Exemplo" } }],
  });
  await expect(page.getByText("56 dias na etapa")).toBeVisible();
  await expect(page.getByText("1 há 30 dias ou mais na mesma etapa")).toBeVisible();
  const avancar = () => page.getByRole("button", { name: /Avançar/ }).first();
  db.failWrite.add("project_tracking");
  await avancar().click();
  await expect(page.getByText(/A obra não avançou/)).toBeVisible();
  expect(db.tables.project_tracking.filter((r) => r.is_current)).toHaveLength(1);
  db.failWrite.clear();
  await avancar().click();
  await expect.poll(() => db.tables.project_tracking.filter((r) => r.is_current && !r.deleted_at).map((r) => [r.opportunity_id, r.phase !== "venda_confirmada"])).toEqual([["op1", true]]);
});

/* ------------------------------------------------------------------ Relatórios */

test("relatórios: números do banco, por período, e nada inventado", async ({ page }) => {
  const venda = (extra: Row) => ({ type: "receita", category: "instalacao_residencial", amount: 10000, date: "2026-05-10", opportunity_id: "a", ...extra });
  const db = await abrir(page, "/reports", {
    financial_transactions: [venda({}), venda({ amount: 7000, date: "2025-05-10", opportunity_id: null }), venda({ type: "custo", amount: 6000, opportunity_id: null })],
    opportunities: [{ id: "a", status: "Ganho", amount: 10000, source: null, user_id: USER, created_at: "2026-04-01T12:00:00Z", updated_at: "2026-05-01T12:00:00Z" }],
    profiles: [{ id: USER, name: "Vendedor Exemplo" }],
  });
  const card = (nome: string) => page.getByText(nome, { exact: true }).locator("xpath=..");
  await expect(card("Receita recebida")).toContainText("10.000");
  await expect(card("Margem bruta")).toContainText("40%");
  await expect(card("Custo por venda (CAC)")).toContainText("Sem dado");
  await expect(page.getByText("Não informada")).toBeVisible();
  await expect(page.getByRole("row", { name: /Vendedor Exemplo/ })).toContainText("10.000");
  await page.getByRole("tab", { name: "Tudo" }).click();
  await expect(card("Receita recebida")).toContainText("17.000");
  await expect(page.getByText(/Arthur Duda|Anderson Alves|Tempo Real|185\.000/)).toHaveCount(0);
  db.failRead.add("financial_transactions");
  await page.reload();
  await expect(page.getByRole("alert")).toContainText("Não foi possível carregar os relatórios", { timeout: 20_000 });
});

/* ------------------------------------------------------------------ WhatsApp e clientes */

test("whatsapp: sem conversa inventada, nem a que ficou no navegador", async ({ page }) => {
  const db = await abrir(page, "/conversations", {}, { quark_chats_cache: JSON.stringify([{ id: "x", name: "Conversa Inventada", phone: "1", messages: [] }]) });
  await expect(page.getByText("Nenhuma conversa registrada.")).toBeVisible();
  await expect(page.getByRole("note")).toContainText("Nenhum número conectado");
  await expect(page.getByText(/Conversa Inventada|Clínica Médica|QR|Bot/)).toHaveCount(0);
  expect(db.deadRoutes).toEqual([]);
});

test("whatsapp: responder abre o aparelho com o texto", async ({ page }) => {
  await abrir(page, "/conversations", { whatsapp_messages: [{ id: "m2", chat_id: "5582900001111@s.whatsapp.net", chat_name: "Contato Real", body: "Quero sim", from_me: false, is_group: false, timestamp: 1790000100 }] });
  await page.getByRole("button", { name: /Contato Real/ }).click();
  await page.getByLabel("Resposta").fill("Combinado");
  await expect(page.getByRole("link", { name: "Abrir no WhatsApp" })).toHaveAttribute("href", "https://wa.me/5582900001111?text=Combinado");
});

test("clientes: banco fora mostra erro, nunca pessoa inventada", async ({ page }) => {
  await abrir(page, "/propostas/nova", {}, {}, ["client_portal_users", "opportunities"]);
  await page.getByRole("button", { name: "Abrir lista de clientes" }).click();
  await expect(page.getByText("Não foi possível carregar os clientes")).toBeVisible();
  await expect(page.getByText(/Luanda|Haroldo|Nenhum cliente cadastrado/)).toHaveCount(0);
});

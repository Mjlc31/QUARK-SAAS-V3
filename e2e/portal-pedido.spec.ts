// Portal: pedido só aparece como enviado quando o banco confirma (issue #60).
// Dados inventados; Supabase e /api respondidos em memória. Não toca o banco.
import { test, expect, type Page, type Route } from "@playwright/test";

const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*" };
const json = (route: Route, status: number, body: unknown) => route.fulfill({ status, headers: cors, contentType: "application/json", body: JSON.stringify(body) });
const UID = "11111111-1111-4111-8111-111111111111";
const CID = "22222222-2222-4222-8222-222222222222";

type Modo = "ok" | "recusa" | "semrede";

async function abrir(page: Page, rota: string, guardados: Record<string, unknown[]> = {}) {
  const db = { modo: "ok" as Modo, leitura: "ok" as "ok" | "erro", inserts: [] as any[], servicos: [] as any[], tickets: [] as any[] };
  await page.addInitScript(({ uid, guardados }) => {
    if (sessionStorage.getItem("seeded")) return;
    sessionStorage.setItem("seeded", "1");
    const user = { id: uid, email: "cliente@exemplo.com", aud: "authenticated", app_metadata: {}, user_metadata: {}, created_at: "2026-01-01T00:00:00Z" };
    localStorage.setItem("quark-auth-token", JSON.stringify({ access_token: "x.y.z", refresh_token: "r", token_type: "bearer", expires_in: 3600, expires_at: 4102444800, user }));
    localStorage.setItem("quark_cache_epoch", "v4.2-clean-crm-20261101");
    for (const [k, v] of Object.entries(guardados)) localStorage.setItem(k, JSON.stringify(v));
  }, { uid: UID, guardados });
  await page.route(/\/(rest|auth|storage|functions)\/v1\//, (route) => json(route, 200, []));
  await page.route(/\/rest\/v1\/client_portal_users/, (route) => json(route, 200, [{ id: CID, auth_user_id: UID, name: "Cliente Exemplo", email: "cliente@exemplo.com", is_active: true }]));
  await page.route(/\/rest\/v1\/maintenance_services/, async (route) => {
    const req = route.request();
    if (req.method() === "OPTIONS") return json(route, 200, {});
    if (req.method() !== "POST") return db.leitura === "erro" ? json(route, 500, { message: "boom" }) : json(route, 200, db.servicos);
    if (db.modo === "semrede") return route.abort();
    if (db.modo === "recusa") return json(route, 403, { code: "42501", message: "new row violates row-level security policy" });
    db.inserts.push(req.postDataJSON());
    db.servicos.push({ id: `s${db.inserts.length}`, ...req.postDataJSON() });
    return json(route, 201, {});
  });
  // Chamado e resposta vão direto ao banco: as rotas /api/tickets não existem em produção.
  for (const tabela of ["support_tickets", "ticket_messages"])
    await page.route(new RegExp(`/rest/v1/${tabela}`), (route) => {
      const req = route.request();
      if (req.method() === "OPTIONS") return json(route, 200, {});
      if (req.method() !== "POST") return json(route, 200, db.tickets);
      if (db.modo === "semrede") return route.abort();
      if (db.modo === "recusa") return json(route, 403, { code: "42501", message: "permission denied for table users" });
      const linha = { id: "33333333-3333-4333-8333-333333333333", created_at: new Date().toISOString(), ...req.postDataJSON() };
      if (tabela === "support_tickets") db.tickets.push(linha);
      return json(route, 201, [linha]);
    });
  await page.goto(rota);
  return db;
}

const semRolagemLateral = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
const shot = async (page: Page, nome: string) => { if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${nome}.png` }); };
const sucesso = (page: Page) => page.getByText(/enviad[ao] com sucesso/);

for (const [largura, altura] of [[390, 844], [1280, 800]]) {
  test(`manutenção ${largura}px: recusa e sem rede mostram erro; só o banco confirma`, async ({ page }) => {
    await page.setViewportSize({ width: largura, height: altura });
    const db = await abrir(page, "/portal/payments");
    await page.getByRole("button", { name: "Solicitar Este Serviço" }).first().click();
    await page.getByPlaceholder("Ex: 12").fill("12");
    await page.getByPlaceholder(/Descreva detalhes/).fill("Observação de teste");
    for (const modo of ["recusa", "semrede"] as const) {
      db.modo = modo;
      await page.getByRole("button", { name: modo === "recusa" ? "Confirmar Solicitação" : "Tentar de novo" }).click();
      await expect(page.getByRole("alert")).toContainText("Não conseguimos enviar seu pedido");
      await expect(sucesso(page)).toHaveCount(0);
      await expect(page.getByPlaceholder(/Descreva detalhes/)).toHaveValue("Observação de teste");
    }
    const href = await page.getByRole("link", { name: "Pedir pelo WhatsApp" }).getAttribute("href");
    expect(href).toContain("wa.me/5582994241835");
    expect(decodeURIComponent(href!)).toContain("Observação de teste");
    await shot(page, `manutencao-erro-${largura}`);
    expect(await semRolagemLateral(page)).toBe(true);
    expect(await page.evaluate(() => localStorage.getItem("quark_maintenance_services"))).toBeNull();

    db.modo = "ok";
    await page.getByRole("button", { name: "Tentar de novo" }).click();
    await expect(sucesso(page)).toBeVisible();
    expect(db.inserts).toHaveLength(1);
    // formato gravado é o mesmo de antes
    expect(Object.keys(db.inserts[0]).sort()).toEqual(["after_photos", "before_photos", "client_id", "cost", "created_at", "notes", "price", "service_type", "status", "technician", "updated_at", "user_id"]);
    expect(db.inserts[0].notes).toBe("[Portal do Cliente] Solicitação de Manutenção Preventiva. Cliente: Cliente Exemplo. Painéis: 12. Telhado: Cerâmica. Observações: Observação de teste");
  });
}

const PEDIDO = { id: "srv-1", client_id: CID, service_type: "limpeza", status: "pendente", price: 250, notes: "Pedido guardado de teste", created_at: "2026-12-01T12:00:00Z" };

test("manutenção guardada só no navegador: avisa que não chegou e reenvia", async ({ page }) => {
  const db = await abrir(page, "/portal/payments", { quark_maintenance_services: [PEDIDO] });
  const aviso = page.getByTestId("nao-chegou");
  await expect(aviso).toContainText("não chegou à Quark");
  await expect(page.getByText("Nenhum serviço contratado ainda")).toBeVisible(); // não conta como enviado
  db.modo = "recusa";
  await aviso.getByRole("button", { name: "Reenviar" }).click();
  await expect(aviso).toContainText("Ainda não foi");
  db.modo = "ok";
  await aviso.getByRole("button", { name: "Reenviar" }).click();
  await expect(sucesso(page)).toBeVisible();
  await expect(aviso).toHaveCount(0);
  expect(db.inserts[0].notes).toBe(PEDIDO.notes);
});

test("manutenção: histórico que não carrega não vira 'nada enviado' nem 'enviado'", async ({ page }) => {
  const db = await abrir(page, "about:blank", { quark_maintenance_services: [PEDIDO] });
  db.leitura = "erro";
  await page.goto("/portal/payments");
  await expect(page.getByText("Não foi possível carregar o histórico")).toBeVisible();
  await expect(page.getByTestId("nao-chegou")).toHaveCount(0);
  await expect(page.getByText("R$ 250.00")).toHaveCount(0);
});

test("chamado: recusa e sem rede mantêm o formulário; só o banco confirma", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const db = await abrir(page, "/portal/tickets");
  await page.getByRole("button", { name: "Novo Chamado" }).click();
  await page.getByPlaceholder("Ex: Problema com o inversor").fill("Assunto de teste");
  await page.getByPlaceholder(/Descreva sua solicitação/).fill("Descrição de teste");
  db.modo = "recusa";
  await page.getByRole("button", { name: "Abrir Chamado" }).click();
  for (const modo of ["recusa", "semrede"] as const) {
    db.modo = modo;
    await page.getByRole("button", { name: "Tentar de novo" }).click();
    await expect(page.getByRole("alert")).toContainText("Não conseguimos abrir seu chamado");
    await expect(page.getByPlaceholder("Ex: Problema com o inversor")).toHaveValue("Assunto de teste");
    await expect(sucesso(page)).toHaveCount(0);
  }
  await shot(page, "chamado-erro-390");
  expect(await semRolagemLateral(page)).toBe(true);
  db.modo = "ok";
  await page.getByRole("button", { name: "Tentar de novo" }).click();
  await expect(sucesso(page)).toBeVisible();
  await expect(page.getByRole("heading", { name: "Assunto de teste" })).toBeVisible();

  // resposta que falha não aparece na conversa
  await page.getByRole("heading", { name: "Assunto de teste" }).click();
  db.modo = "recusa";
  const campo = page.getByPlaceholder("Digite sua mensagem e pressione Enter...");
  await campo.fill("Resposta de teste");
  await campo.press("Enter");
  await expect(page.getByRole("alert")).toContainText("não foi enviada");
  await expect(campo).toHaveValue("Resposta de teste");
  await expect(page.locator("p", { hasText: /^Resposta de teste$/ })).toHaveCount(0);
});

test("chamado guardado só no navegador: avisa e reenvia, fora da lista de enviados", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  const t = { id: "TKT-1234", client_id: CID, subject: "Chamado antigo de teste", description: "Sem gravação", category: "outros", priority: "normal", created_at: "2026-12-01T12:00:00Z" };
  await abrir(page, "/portal/tickets", { quark_support_tickets: [t] });
  const aviso = page.getByTestId("nao-chegou");
  await expect(aviso).toContainText("não chegou à Quark");
  await expect(page.getByText("Você ainda não possui chamados abertos")).toBeVisible();
  await shot(page, "chamado-pendente-1280");
  await aviso.getByRole("button", { name: "Reenviar" }).click();
  await expect(sucesso(page)).toBeVisible();
  await expect(aviso).toHaveCount(0);
  await expect(page.getByRole("heading", { name: t.subject })).toBeVisible();
});

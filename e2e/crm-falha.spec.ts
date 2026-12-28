// CRM: nada aparece como salvo sem confirmação do banco, e cópia do navegador não vira dado (issue #24).
// Dados inventados; todo o Supabase é respondido em memória. Não toca o banco.
import { test, expect, type Page, type Route } from "@playwright/test";

type Mode = "ok" | "zero" | "error" | "expired" | "offline" | "hang"; // hang = nunca responde
const ID = "22222222-2222-4222-8222-222222222222";
const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*" };
const json = (route: Route, status: number, body: unknown) => route.fulfill({ status, headers: cors, contentType: "application/json", body: JSON.stringify(body) });

async function abrirCrm(page: Page, opts: { read?: Mode; write?: Mode; delay?: number; empty?: boolean; session?: boolean } = {}) {
  const row: Record<string, any> = { id: ID, title: "Cliente Exemplo", client_name: "Cliente Exemplo", status: "Lead", pipeline_stage: "Lead", amount: 1000, system_power: 5, city: "Cidade X", services: ["solar"], segment: "solar", temperature: "morno", created_at: "2026-12-01T12:00:00Z", updated_at: "2026-12-01T12:00:00Z" };
  const db = { row, read: opts.read ?? ("ok" as Mode), write: opts.write ?? ("ok" as Mode), patches: 0, inserts: 0, sideEffects: [] as string[], express: 0 };

  await page.addInitScript((session) => {
    if (sessionStorage.getItem("seeded")) return;
    sessionStorage.setItem("seeded", "1");
    const user = { id: "11111111-1111-4111-8111-111111111111", email: "vendedor@exemplo.com", aud: "authenticated", app_metadata: {}, user_metadata: { name: "Vendedor Exemplo" }, created_at: "2026-01-01T00:00:00Z" };
    if (session) localStorage.setItem("quark-auth-token", JSON.stringify({ access_token: "x.y.z", refresh_token: "r", token_type: "bearer", expires_in: 3600, expires_at: 4102444800, user }));
    else localStorage.setItem("quark_offline_user", JSON.stringify({ id: "offline", email: "vendedor@exemplo.com", name: "Offline", role: "Admin", avatarInitials: "OF" }));
    localStorage.setItem("quark_cache_epoch", "v4.2-clean-crm-20261101");
    const ghost = { id: "velho", title: "Cache Fantasma", status: "Lead", amount: 999 };
    localStorage.setItem("quark_crm_kanban_v4", JSON.stringify({ opps: [ghost], proposals: [], views: [] }));
    localStorage.setItem("quark_leads", JSON.stringify([{ ...ghost, name: ghost.title }]));
  }, opts.session ?? true);

  await page.route(/\/(rest|auth|storage|functions)\/v1\//, (route) => {
    const req = route.request();
    if (req.method() === "POST" && /\/rest\/v1\/(client_portal_users|financial_transactions|tasks|agent_notes|project_tracking)/.test(req.url())) db.sideEffects.push(new URL(req.url()).pathname);
    return json(route, 200, []);
  });
  await page.route(/\/api\/opportunities/, (route) => {
    db.express++;
    return json(route, 404, {});
  });
  await page.route(/\/rest\/v1\/opportunities/, async (route) => {
    const req = route.request();
    if (req.method() === "OPTIONS") return json(route, 200, {});
    if (req.method() === "PATCH") {
      db.patches++;
      if (opts.delay) await new Promise((r) => setTimeout(r, opts.delay));
      if (db.write === "hang") return;
      if (db.write === "offline") return route.abort();
      if (db.write === "error") return json(route, 403, { code: "42501", message: "permission denied" });
      if (db.write === "zero") return json(route, 200, []); // RLS: recusa sem erro
      Object.assign(db.row, req.postDataJSON());
      return json(route, 200, [{ id: ID }]);
    }
    if (req.method() === "POST") db.inserts++;
    if (db.read === "offline") return route.abort();
    if (db.read === "error") return json(route, 500, { message: "boom" });
    if (db.read === "expired") return json(route, 401, { code: "PGRST301", message: "JWT expired" });
    return json(route, 200, opts.empty ? [] : [db.row]);
  });
  await page.goto("/crm");
  return db;
}

const coluna = (page: Page, nome: string) => page.getByRole("heading", { name: nome, exact: true }).locator("xpath=ancestor::div[contains(@class,'flex-col')][1]");
const abrirPainel = async (page: Page) => {
  await page.getByRole("heading", { name: "Cliente Exemplo" }).click();
  return page.locator("aside").last();
};
const temCache = (page: Page) => page.evaluate(() => Object.keys(localStorage).some((k) => k === "quark_crm_kanban_v4" || (k.startsWith("quark_live_") && localStorage.getItem(k)!.includes("Cliente Exemplo"))));

for (const write of ["zero", "error"] as const) {
  test(`etapa recusada (${write}): cartão volta, avisa e nada mais é disparado`, async ({ page }) => {
    const db = await abrirCrm(page, { write });
    const painel = await abrirPainel(page);
    await painel.getByRole("button", { name: "Ganho", exact: true }).click();
    await expect(page.getByText(/Não foi possível mudar a etapa/)).toBeVisible();
    await expect(coluna(page, "Lead").getByRole("heading", { name: "Cliente Exemplo" })).toBeVisible();
    await expect(page.getByText(/virou cliente/)).toHaveCount(0);
    expect(db.sideEffects).toEqual([]);
    expect(db.express).toBe(0);
  });
}

test("sucesso só depois da confirmação; clique duplo grava uma vez", async ({ page }) => {
  const db = await abrirCrm(page, { delay: 1500 });
  const painel = await abrirPainel(page);
  await painel.getByRole("button", { name: "Ganho", exact: true }).dblclick();
  await page.waitForTimeout(500);
  await expect(page.getByText(/virou cliente/)).toHaveCount(0);
  expect(db.sideEffects).toEqual([]);
  await expect(page.getByText(/virou cliente/)).toBeVisible();
  expect(db.patches).toBe(1);
  expect(db.express).toBe(0);
  expect(await temCache(page)).toBe(false);
});

test("edição recusada volta ao valor anterior", async ({ page }) => {
  await abrirCrm(page, { write: "zero" });
  const campo = (await abrirPainel(page)).getByText("Cidade", { exact: true }).locator("xpath=..");
  await campo.getByRole("button").click();
  await campo.locator("input").fill("Outra");
  await campo.locator("input").press("Enter");
  await expect(page.getByText(/valor anterior foi restaurado/)).toBeVisible();
  await expect(campo.getByRole("button")).toHaveText("Cidade X");
});

for (const width of [1280, 390]) {
  test(`erro de carga, sessão expirada e vazio (${width}px): nunca o cache`, async ({ browser }) => {
    for (const [opts, texto] of [
      [{ read: "error" }, "Não foi possível carregar o CRM"],
      [{ read: "expired" }, "Acessar Sistema"], // token vencido sem renovação: volta ao login
      [{ session: false }, "Sessão expirada"],
      [{ empty: true }, "Ainda não há oportunidades"],
    ] as const) {
      const context = await browser.newContext({ viewport: { width, height: 844 }, baseURL: test.info().project.use.baseURL });
      const page = await context.newPage();
      await abrirCrm(page, opts);
      await expect(page.getByText(texto, { exact: true })).toBeVisible({ timeout: 20_000 });
      await expect(page.getByText("Cache Fantasma")).toHaveCount(0);
      expect(await temCache(page)).toBe(false);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
      await context.close();
    }
  });
}

test("390px: etapa por select de 44px, filtro vazio e saída sem cópia do CRM", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const db = await abrirCrm(page);
  const select = (await abrirPainel(page)).getByRole("combobox", { name: "Etapa" });
  expect((await select.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await select.selectOption("Qualificado");
  await expect.poll(() => db.row.status).toBe("Qualificado");
  await expect(select).toHaveValue("Qualificado");
  await page.getByRole("button", { name: "Fechar", exact: true }).click();
  await page.getByPlaceholder(/Buscar por nome/).fill("zzz");
  await expect(page.getByText("Nenhum resultado para este filtro")).toBeVisible();
  await page.getByRole("button", { name: "Limpar filtros" }).click();
  await expect(page.getByRole("heading", { name: "Cliente Exemplo" })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  // Cópia deixada por versão antiga também sai ao sair da conta.
  await page.evaluate(() => localStorage.setItem("quark_crm_kanban_v4", "{}"));
  await page.setViewportSize({ width: 1280, height: 844 });
  await page.locator("button:has(svg.lucide-log-out)").first().click();
  await expect.poll(() => page.evaluate(() => localStorage.getItem("quark_crm_kanban_v4"))).toBeNull();
});

test("cópia antiga do financeiro sai na abertura e ao sair; a tela carrega do banco", async ({ page }) => {
  const venda = { id: "venda-1", description: "Venda do banco", type: "receita", category: "instalacao_residencial", amount: 1000, date: "2026-12-05", note: null, attachment_url: null };
  const temCopia = () => page.evaluate(() => localStorage.getItem("quark_financial_transactions"));
  await abrirCrm(page);
  await page.route(/\/rest\/v1\/financial_transactions/, (route) => json(route, 200, [venda]));
  await page.clock.setFixedTime(new Date("2026-12-15T15:00:00Z"));
  await page.evaluate(() => localStorage.setItem("quark_financial_transactions", JSON.stringify([{ id: "velho", description: "Dado velho", type: "receita", category: "outros_receita", amount: 999, date: "2026-12-01" }])));
  await page.reload(); // abertura da versão nova
  await expect(page.getByRole("heading", { name: "Cliente Exemplo" })).toBeVisible();
  expect(await temCopia()).toBeNull();
  await page.goto("/financeiro");
  await page.getByRole("button", { name: /Lançamentos/ }).first().click();
  await expect(page.getByText("Venda do banco").first()).toBeVisible();
  await expect(page.getByText("Dado velho")).toHaveCount(0);
  await page.locator("button:has(svg.lucide-log-out)").first().click();
  await expect.poll(temCopia).toBeNull();
});

const ANOTACAO = "Visita feita: telhado colonial, quer 12 placas e pagar em 21x.";
for (const [caso, falha] of [["recusada pelo banco", { write: "zero" }], ["com a conexão caindo", { write: "offline", read: "offline" }]] as const) {
  test(`anotação ${caso}: o texto digitado continua na tela e pode ser salvo depois`, async ({ page }) => {
    const db = await abrirCrm(page);
    await abrirPainel(page);
    Object.assign(db, falha);
    const nota = page.getByPlaceholder(/Anotações livres/);
    await nota.fill(ANOTACAO);
    await nota.blur();
    await expect(page.getByText(/A anotação não foi salva/)).toBeVisible();
    await page.waitForTimeout(1500); // recarga que vem depois da falha
    await expect(nota).toHaveValue(ANOTACAO);

    Object.assign(db, { write: "ok", read: "ok" });
    await nota.focus();
    await nota.blur();
    await expect.poll(() => db.row.notes).toBe(ANOTACAO);
  });
}

test("gravação sem resposta: avisa e volta a etapa", async ({ page }) => {
  await abrirCrm(page, { write: "hang" });
  await (await abrirPainel(page)).getByRole("button", { name: "Qualificado", exact: true }).click();
  await expect(page.getByText(/Não foi possível mudar a etapa/)).toBeVisible({ timeout: 15_000 });
  await expect(coluna(page, "Lead").getByRole("heading", { name: "Cliente Exemplo" })).toBeVisible();
});

test("CRM não carregou: não cadastra, porque um cliente repetido seria regravado como Lead com valor zero", async ({ page }) => {
  const db = await abrirCrm(page, { read: "error" });
  await expect(page.getByText("Não foi possível carregar o CRM")).toBeVisible();
  await page.getByRole("button", { name: /Nova oportunidade/ }).first().click();
  await page.getByRole("dialog").locator("input").first().fill("Cliente Exemplo");
  await page.getByRole("dialog").locator("select", { has: page.locator("option", { hasText: "Indicação" }) }).selectOption({ label: "Indicação" });
  await page.getByRole("button", { name: /Salvar|Cadastrar|Criar/ }).last().click();
  await expect(page.getByText(/O CRM ainda não carregou/)).toBeVisible();
  expect(db.inserts).toBe(0);
});

test("dois serviços marcados em seguida: os dois são gravados", async ({ page }) => {
  const db = await abrirCrm(page, { delay: 800 });
  const painel = await abrirPainel(page);
  const servicos = painel.getByRole("button", { name: /Manutenção|Projeto/ });
  await servicos.nth(0).click();
  await servicos.nth(1).click();
  await expect.poll(() => db.row.services.length).toBe(3);
});

test("ganhar com telefone de cliente de outra venda: o cadastro não muda de dono", async ({ page }) => {
  const db = await abrirCrm(page);
  db.row.phone = "82900000001";
  await page.route(/\/rest\/v1\/client_portal_users/, (route) => {
    const req = route.request();
    // Único cadastro com este telefone já é de outra venda: só aparece para quem não filtra por cadastro livre
    const achou = req.method() === "GET" && req.url().includes("phone=eq.") && !req.url().includes("opportunity_id=is.null");
    return json(route, 200, achou ? [{ id: "33333333-3333-4333-8333-333333333333" }] : []);
  });
  await page.reload();
  const painel = await abrirPainel(page);
  const gravou = page.waitForRequest((r) => r.method() !== "GET" && r.method() !== "OPTIONS" && r.url().includes("/rest/v1/client_portal_users"));
  await painel.getByRole("button", { name: "Ganho", exact: true }).click();
  expect((await gravou).method()).toBe("POST"); // PATCH = tirou o cadastro da outra venda
});

test("ganhar negócio de quem já é cliente: a tela só completa o cadastro, não apaga CPF, e-mail nem nascimento", async ({ page }) => {
  const db = await abrirCrm(page);
  db.row.address = "Rua Exemplo, 1";
  const cadastro = { id: "33333333-3333-4333-8333-333333333333", opportunity_id: ID, name: "Cliente Exemplo da Silva", cpf: "00000000191", email: "cliente@exemplo.com", birth_date: "1980-01-01", notes: "obra antiga", address: null, is_active: true };
  await page.route(/\/rest\/v1\/client_portal_users/, (route) => json(route, 200, [cadastro]));
  await page.reload();
  const painel = await abrirPainel(page);
  const gravou = page.waitForRequest((r) => r.method() === "PATCH" && r.url().includes("/rest/v1/client_portal_users"));
  await painel.getByRole("button", { name: "Ganho", exact: true }).click();
  const enviado = (await gravou).postDataJSON();
  expect(enviado.address).toBe("Rua Exemplo, 1");
  for (const campo of ["name", "cpf", "email", "birth_date", "notes"]) expect(enviado).not.toHaveProperty(campo);
});

test("venda sem cadastro próprio não cria cliente fantasma no navegador", async ({ page }) => {
  await abrirCrm(page);
  await page.route(/\/rest\/v1\/client_portal_users/, (route) =>
    route.request().method() === "POST" ? json(route, 409, { code: "23505", message: "duplicate key" }) : json(route, 200, []));
  const painel = await abrirPainel(page);
  const nota = page.waitForRequest((r) => r.method() === "POST" && r.url().includes("/rest/v1/agent_notes")); // último passo do ganho
  await painel.getByRole("button", { name: "Ganho", exact: true }).click();
  await nota;
  expect(await page.evaluate(() => localStorage.getItem("quark_clients_cache") ?? "")).not.toContain("Cliente Exemplo");
});

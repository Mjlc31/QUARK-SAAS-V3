// CRM: próximo passo, fila do dia e uso com o polegar. Dados inventados; Supabase respondido em memória.
import { test, expect, type Page, type Route } from "@playwright/test";

const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*" };
const json = (route: Route, status: number, body: unknown) => route.fulfill({ status, headers: cors, contentType: "application/json", body: JSON.stringify(body) });
const id = (n: number) => `00000000-0000-4000-8000-00000000000${n}`;
const deal = (n: number, title: string, extra = {}) => ({ id: id(n), title, client_name: title, status: "Lead", amount: 1000, phone: "82900001111", city: "Maceió", services: ["solar"], source: "Indicação", created_at: "2026-12-20T12:00:00Z", updated_at: "2026-12-26T12:00:00Z", next_action_date: null, next_action_text: null, ...extra });

async function abrir(page: Page, rota = "/crm") {
  const deals = [
    deal(1, "Atrasado Exemplo", { next_action_date: "2026-12-20", next_action_text: "Ligar de novo" }),
    deal(2, "Futuro Exemplo", { next_action_date: "2027-02-10", next_action_text: "Visita combinada" }),
    deal(3, "Parado Exemplo", { updated_at: "2026-10-01T12:00:00Z" }),
    deal(4, "Importado Exemplo", { status: "Novo" }),
    deal(5, "Ganho Exemplo", { status: "Ganho" }),
  ];
  const prop = (n: number, extra = {}) => ({ id: `p${n}`, number: 60 + n, status: "enviada", final_price: 18000, profit_value: 3000, power_kwp: 5, client_name: deals[n].title, lead_id: deals[n].id, public_token: `tok${n}`, inputs: { moduleQty: 10, modulePowerW: 550 }, created_at: "2026-12-01T12:00:00Z", updated_at: "2026-12-01T12:00:00Z", ...extra });
  const proposals = [prop(1), prop(2), prop(0, { status: "rascunho" })];
  const views = [{ id: "v1", proposal_id: "p1", viewed_at: "2026-12-10T12:00:00Z", viewer: "client" }];
  const db = { deals, fail: false, patches: [] as Record<string, any>[], notes: [] as string[], inserts: 0, dead: [] as string[] };
  await page.clock.setFixedTime(new Date("2026-12-27T15:00:00Z"));
  await page.addInitScript(() => {
    const user = { id: "11111111-1111-4111-8111-111111111111", email: "vendedor@exemplo.com", aud: "authenticated", app_metadata: {}, user_metadata: { name: "Vendedor Exemplo", role: "admin" }, created_at: "2026-01-01T00:00:00Z" };
    localStorage.setItem("quark-auth-token", JSON.stringify({ access_token: "x.y.z", refresh_token: "r", token_type: "bearer", expires_in: 3600, expires_at: 4102444800, user }));
  });
  await page.routeWebSocket(/\/realtime\/v1\//, () => {});
  await page.route(/^https?:\/\/[^/]+\/api\//, (route) => { db.dead.push(new URL(route.request().url()).pathname); return json(route, 404, {}); });
  await page.route(/\/(rest|auth|storage|functions)\/v1\//, (route) => {
    const req = route.request();
    const url = req.url();
    if (/agent_notes/.test(url) && req.method() === "POST") db.notes.push(JSON.stringify(req.postDataJSON()));
    if (/rpc\/get_proposals|\/proposals\?/.test(url)) return json(route, 200, proposals);
    if (/proposal_views/.test(url)) return json(route, 200, views);
    return json(route, 200, []);
  });
  await page.route(/\/rest\/v1\/opportunities/, (route) => {
    const req = route.request();
    if (req.method() === "POST") db.inserts++;
    if (req.method() !== "PATCH") return json(route, 200, deals);
    db.patches.push(req.postDataJSON());
    if (db.fail) return json(route, 200, []);
    const hit = deals.filter((d) => req.url().includes(d.id));
    hit.forEach((d) => Object.assign(d, req.postDataJSON()));
    return json(route, 200, hit.map((d) => ({ id: d.id })));
  });
  await page.goto(rota, { waitUntil: "domcontentloaded" });
  return db;
}
const cartao = (page: Page, nome: string) => page.locator("[draggable=true]", { hasText: nome });

test("fila do dia: contagem e filtro, só com negócio aberto", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 844 });
  await abrir(page);
  await expect(cartao(page, "Atrasado Exemplo")).toContainText("Atrasado desde 20/12/2026 · Ligar de novo", { timeout: 20_000 }); // primeira compilação do Vite
  await expect(cartao(page, "Futuro Exemplo")).toContainText("10/02/2027 · Visita combinada");
  await expect(cartao(page, "Importado Exemplo")).toBeVisible(); // etapa fora do quadro não some
  const fila = (nome: string) => page.getByRole("group", { name: "Fila do dia" }).getByRole("button", { name: nome });
  await expect(fila("Atrasados e hoje")).toContainText("1");
  await expect(fila("Sem próximo passo")).toContainText("2");
  await expect(fila("Parados há 30 dias")).toContainText("1");
  await expect(fila("Viram a proposta")).toContainText("1");
  await fila("Parados há 30 dias").click();
  await expect(page.locator("[draggable=true]")).toHaveCount(1);
  await expect(cartao(page, "Parado Exemplo")).toBeVisible();
});

test.describe("no celular", () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

  test("troca de etapa pelo cartão sugere o próximo passo na mesma gravação e respeita o futuro", async ({ page }) => {
    const db = await abrir(page);
    await cartao(page, "Parado Exemplo").getByRole("combobox").selectOption("Qualificado");
    await expect(page.getByText("Próximo passo em 28/12/2026: Montar o projeto e a proposta")).toBeVisible();
    await cartao(page, "Futuro Exemplo").getByRole("combobox").selectOption("Qualificado");
    await expect.poll(() => db.patches).toEqual([
      { status: "Qualificado", amount: 1000, next_action_date: "2026-12-28", next_action_text: "Montar o projeto e a proposta" },
      { status: "Qualificado", amount: 1000 },
    ]);
    await expect(page.getByRole("tab", { name: /Qualificado/ })).toContainText("2");
    await page.getByRole("tab", { name: /Qualificado/ }).click();
    await expect(cartao(page, "Futuro Exemplo")).toContainText("Visita combinada");
    expect(db.notes.join()).not.toContain("Automação disparada");
    expect(db.dead).toEqual([]);
  });

  test("banco recusa: etapa e próximo passo voltam", async ({ page }) => {
    const db = await abrir(page);
    db.fail = true;
    await cartao(page, "Parado Exemplo").getByRole("combobox").selectOption("Proposta");
    await expect(page.getByText(/voltou para a etapa anterior/)).toBeVisible();
    await expect(cartao(page, "Parado Exemplo")).toContainText("Sem próximo passo");
  });

  test("Perdido pelo cartão pede o motivo antes de gravar", async ({ page }) => {
    const db = await abrir(page);
    await cartao(page, "Atrasado Exemplo").getByRole("combobox").selectOption("Perdido");
    await expect(page.getByRole("heading", { name: "Motivo da perda" })).toBeVisible();
    expect(db.patches).toEqual([]);
  });

  test("primeiro cartão na primeira tela e ações do tamanho do dedo", async ({ page }) => {
    await abrir(page);
    const card = cartao(page, "Atrasado Exemplo");
    await expect(card).toBeVisible();
    expect((await card.boundingBox())!.y).toBeLessThan(640);
    for (const alvo of [card.getByRole("combobox"), card.getByRole("link", { name: /Ligar/ }), card.getByRole("link", { name: /WhatsApp/ })])
      expect(Math.round((await alvo.boundingBox())!.height)).toBeGreaterThanOrEqual(44);
    await page.getByRole("button", { name: "Contratos" }).last().click();
    await expect(page).toHaveURL(/\/contratos/);
  });

  test("propostas: lista na primeira tela, filtro Vistas e envio pelo WhatsApp", async ({ page }) => {
    await abrir(page, "/propostas");
    const linha = page.getByRole("listitem").filter({ hasText: "Futuro Exemplo" });
    await expect(linha).toBeVisible();
    expect((await linha.boundingBox())!.y).toBeLessThan(640);
    expect(await linha.getByText("Futuro Exemplo", { exact: true }).evaluate((e) => e.scrollWidth <= e.clientWidth)).toBe(true); // nome inteiro
    const enviar = linha.getByRole("link", { name: /pelo WhatsApp/ });
    await expect(enviar).toHaveAttribute("href", /wa\.me\/5582900001111\?text=.*%2Fp%2Ftok1$/);
    expect(Math.round((await enviar.boundingBox())!.height)).toBeGreaterThanOrEqual(44);
    await expect(page.getByRole("link", { name: /proposta 60 pelo WhatsApp/ })).toHaveCount(0); // rascunho não envia
    await page.getByRole("tab", { name: "Vistas" }).click();
    await expect(page.getByRole("listitem").filter({ hasText: "Exemplo" })).toHaveCount(1);
    await expect(linha).toBeVisible();
  });
});

test("nova oportunidade exige a origem", async ({ page }) => {
  const db = await abrir(page);
  await expect(cartao(page, "Atrasado Exemplo")).toBeVisible();
  await page.getByRole("button", { name: "Nova oportunidade" }).click();
  await page.getByPlaceholder("Ex.: Maria Souza").fill("Pessoa Nova");
  await page.getByRole("button", { name: "Salvar oportunidade" }).click();
  await expect(page.getByText("Informe a origem")).toBeVisible();
  expect(db.inserts).toBe(0);
});

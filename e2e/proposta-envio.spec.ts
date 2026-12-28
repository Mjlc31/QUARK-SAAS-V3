// Proposta solar sem preço ou potência não é enviada; rascunho continua salvando (issue #8).
// Dados inventados; todo o Supabase é respondido em memória. Não toca o banco.
import { test, expect, type Page, type Route } from "@playwright/test";

const ID = "44444444-4444-4444-8444-444444444444";
const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*" };
const json = (route: Route, status: number, body: unknown) => route.fulfill({ status, headers: cors, contentType: "application/json", body: JSON.stringify(body) });

const inputs = { kitPrice: 12000, moduleQty: 10, modulePowerW: 550, inverterPowerKw: 5, inverterQty: 1, consumptionKwh: 650, tariff: 1.1, connectionType: "bi" };

async function abrir(page: Page, caminho: string, proposta?: Record<string, any>) {
  const db = { saves: [] as any[], sessao: true, row: proposta };
  await page.addInitScript(() => {
    const user = { id: "11111111-1111-4111-8111-111111111111", email: "vendedor@exemplo.com", aud: "authenticated", app_metadata: {}, user_metadata: { name: "Vendedor Exemplo" }, created_at: "2026-01-01T00:00:00Z" };
    localStorage.setItem("quark-auth-token", JSON.stringify({ access_token: "x.y.z", refresh_token: "r", token_type: "bearer", expires_in: 3600, expires_at: 4102444800, user }));
    localStorage.setItem("quark_cache_epoch", "v4.2-clean-crm-20261101");
    (window as any).__abertas = [];
    window.open = (() => { const w = { location: { set href(u: string) { (window as any).__abertas.push(u); } }, close() {} }; return w; }) as any;
    Object.defineProperty(navigator, "clipboard", { value: { writeText: async (t: string) => { (window as any).__abertas.push(t); } } });
  });
  await page.route(/\/(rest|auth|storage|functions)\/v1\//, (route) => json(route, 200, []));
  await page.route(/\/api\//, (route) => json(route, 404, {}));
  await page.route(/\/rest\/v1\/rpc\/save_proposal/, (route) => {
    if (route.request().method() === "OPTIONS") return json(route, 200, {});
    if (!db.sessao) return json(route, 401, { code: "PGRST301", message: "JWT expired" });
    const p = route.request().postDataJSON().p_proposal;
    db.saves.push(p);
    db.row = { id: ID, number: 7, public_token: "tok_teste", status: "rascunho", created_at: "2026-12-01T12:00:00Z", ...db.row, ...p };
    return json(route, 200, db.row);
  });
  await page.route(/\/rest\/v1\/proposals/, (route) => {
    const um = route.request().headers()["accept"]?.includes("vnd.pgrst.object");
    return json(route, 200, um ? (db.row ?? null) : db.row ? [db.row] : []);
  });
  await page.goto(caminho);
  return db;
}

const existente = (extra: Record<string, unknown> = {}, over: Record<string, unknown> = {}) => ({
  id: ID, number: 7, public_token: "tok_teste", status: "rascunho", client_name: "Cliente Exemplo", title: "Teste", lead_id: "lead_1",
  inputs: { ...inputs, ...extra }, final_price: 20000, power_kwp: 5.5, system_size_kw: 5.5, monthly_generation: 700,
  created_at: "2026-12-01T12:00:00Z", updated_at: "2026-12-01T12:00:00Z", valid_until: "2027-01-30T12:00:00Z", ...over,
});
const enviados = (page: Page) => page.evaluate(() => (window as any).__abertas as string[]);
const botao = (page: Page, nome: RegExp) => page.getByRole("button", { name: nome }).filter({ visible: true }).first();

for (const [largura, altura] of [[390, 844], [1280, 800]]) test(`sem kit ${largura}px: copiar link, WhatsApp e PDF avisam e nada é gravado nem enviado`, async ({ page }) => {
  await page.setViewportSize({ width: largura, height: altura });
  const db = await abrir(page, `/propostas/${ID}`, existente({ kitPrice: 0, moduleQty: 0, modulePowerW: 0, extraCosts: [] }, { final_price: 0, power_kwp: 0 }));
  await expect(page.getByRole("heading", { name: /Orçamento #7/ })).toBeVisible();
  for (const nome of [/Copiar/, /WhatsApp/, /PDF/]) {
    await botao(page, nome).click();
    await expect(page.getByText(/sem preço ou sem potência/).first()).toBeVisible();
  }
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/sem-kit-${largura}.png` });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  expect(await enviados(page)).toEqual([]);
  expect(db.saves.filter((s) => s.status === "enviada")).toEqual([]);
});

test("rascunho completo: clique duplo envia uma vez, com valores calculados e link só depois de gravar", async ({ page }) => {
  const db = await abrir(page, `/propostas/${ID}`, existente({}, { final_price: 0, power_kwp: 0 }));
  await expect(page.getByRole("heading", { name: /Orçamento #7/ })).toBeVisible();
  await botao(page, /Copiar/).dblclick();
  await expect.poll(() => enviados(page)).toHaveLength(1);
  const envios = db.saves.filter((s) => s.status === "enviada");
  expect(envios).toHaveLength(1);
  expect(envios[0].power_kwp).toBeCloseTo(5.5);
  expect(envios[0].system_size_kw).toBeCloseTo(5.5);
  expect(envios[0].final_price).toBeGreaterThan(12000);
});

test("sessão expirada: não entrega link e pede login", async ({ page }) => {
  const db = await abrir(page, `/propostas/${ID}`, existente());
  await expect(page.getByRole("heading", { name: /Orçamento #7/ })).toBeVisible();
  db.sessao = false;
  await botao(page, /Copiar/).click();
  await expect(page.getByText(/sessão expirou/i).first()).toBeVisible();
  expect(await enviados(page)).toEqual([]);
});

test("inversor acima de 10 kW sem trifásico não é enviado", async ({ page }) => {
  const db = await abrir(page, `/propostas/${ID}`, existente({ inverterPowerKw: 12 }));
  await expect(page.getByRole("heading", { name: /Orçamento #7/ })).toBeVisible();
  await botao(page, /Copiar/).click();
  await expect(page.getByText(/exige ligação trifásica/).first()).toBeVisible();
  expect(await enviados(page)).toEqual([]);
  expect(db.saves.filter((s) => s.status === "enviada")).toEqual([]);
});

test("orçamento novo é gravado como rascunho", async ({ page }) => {
  const db = await abrir(page, "/propostas/nova");
  await page.getByPlaceholder(/cliente/i).first().fill("Cliente Exemplo");
  await page.locator("#sec-kit select").first().selectOption({ index: 1 });
  await botao(page, /Salvar orçamento/).click();
  await expect.poll(() => db.saves.length).toBeGreaterThan(0);
  expect(db.saves[0].status).toBe("rascunho");
  expect(db.saves[0].final_price).toBeGreaterThan(0);
});

test("lista de propostas: rascunho não tem Copiar link; enviada tem", async ({ page }) => {
  const db = await abrir(page, "/propostas", existente());
  // a lista se redesenha ao terminar de carregar: reabre o menu até ele ficar
  const abrirMenu = async () => {
    await page.waitForLoadState("networkidle");
    await expect(async () => {
      const verProposta = page.getByRole("link", { name: "Ver proposta" });
      if (!(await verProposta.isVisible())) await page.getByRole("button", { name: "Ações", exact: true }).click();
      await expect(verProposta).toBeVisible({ timeout: 1000 });
    }).toPass({ timeout: 15_000 });
  };
  await abrirMenu();
  await expect(page.getByRole("link", { name: "Abrir para enviar" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Copiar link" })).toHaveCount(0);
  db.row!.status = "enviada";
  await page.reload();
  await abrirMenu();
  await page.getByRole("button", { name: "Copiar link" }).click();
  await expect.poll(() => enviados(page)).toHaveLength(1);
});

for (const [nome, extra, over, aviso] of [
  ["solar em rascunho", {}, {}, /em rascunho/],
  ["S.A.V.E enviada sem kWp", { product: "save" }, { status: "enviada", power_kwp: 0 }, null],
] as const) {
  test(`painel da oportunidade, ${nome}`, async ({ page }) => {
    const opp = "22222222-2222-4222-8222-222222222222";
    const row = existente(extra, { ...over, lead_id: opp, opportunity_id: opp });
    // o CRM só recebe as colunas que pede: sem "inputs" o produto não é reconhecido
    await abrir(page, "/propostas", row);
    await page.route(/\/rest\/v1\/proposals/, (route) => {
      const colunas = new URL(route.request().url()).searchParams.get("select") ?? "*";
      return json(route, 200, [colunas === "*" ? row : Object.fromEntries(colunas.split(",").map((c) => [c.trim(), (row as any)[c.trim()]]))]);
    });
    await page.route(/\/rest\/v1\/opportunities/, (route) => json(route, 200, [{ id: opp, title: "Cliente Exemplo", client_name: "Cliente Exemplo", status: "Lead", pipeline_stage: "Lead", services: ["solar"], segment: "solar", created_at: "2026-12-01T12:00:00Z", updated_at: "2026-12-01T12:00:00Z" }]));
    await page.goto("/crm");
    await page.getByRole("heading", { name: "Cliente Exemplo" }).click();
    const painel = page.locator("aside").last();
    await painel.getByRole("tab", { name: /Propostas/ }).click();
    await painel.getByRole("button", { name: "Copiar link" }).click();
    if (aviso) {
      await expect(page.getByText(aviso)).toBeVisible();
      expect(await enviados(page)).toEqual([]);
    } else {
      await expect.poll(() => enviados(page)).toHaveLength(1);
    }
  });
}

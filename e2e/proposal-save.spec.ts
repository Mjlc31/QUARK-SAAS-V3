// Salvar orçamento novo e proposta existente, sem travar.
// Dados inventados; todo o Supabase é respondido em memória. Não toca o banco.
import { test, expect, type Page, type Route } from "@playwright/test";

const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*" };
const json = (route: Route, status: number, body: unknown) => route.fulfill({ status, headers: cors, contentType: "application/json", body: JSON.stringify(body) });

const LEAD = "55555555-5555-4555-8555-555555555555";
const NOVA = "66666666-6666-4666-8666-666666666666";
const EXISTENTE = "41000000-0000-0000-0000-000000000041";

const proposta41 = {
  id: EXISTENTE, number: 41, public_token: "tok_teste", status: "rascunho", client_name: "Cliente Exemplo", title: "Teste", lead_id: LEAD,
  inputs: { kitPrice: 12000, moduleQty: 10, modulePowerW: 550, inverterPowerKw: 5, inverterQty: 1, consumptionKwh: 650, tariff: 1.1, connectionType: "bi" },
  final_price: 20000, power_kwp: 5.5, system_size_kw: 5.5, monthly_generation: 700,
  created_at: "2026-12-01T12:00:00Z", updated_at: "2026-12-01T12:00:00Z", valid_until: "2027-01-30T12:00:00Z",
};

async function abrir(page: Page, caminho: string, inicial?: Record<string, any>) {
  const db = { saves: [] as any[], row: inicial };
  await page.addInitScript(() => {
    const user = { id: "11111111-1111-4111-8111-111111111111", email: "vendedor@exemplo.com", aud: "authenticated", app_metadata: {}, user_metadata: { name: "Vendedor Exemplo" }, created_at: "2026-01-01T00:00:00Z" };
    localStorage.setItem("quark-auth-token", JSON.stringify({ access_token: "x.y.z", refresh_token: "r", token_type: "bearer", expires_in: 3600, expires_at: 4102444800, user }));
    localStorage.setItem("quark_cache_epoch", "v4.2-clean-crm-20261101");
  });
  await page.route(/\/\/(?!127\.0\.0\.1|localhost)/, (route) => route.abort());
  await page.route(/\/(rest|auth|storage|functions)\/v1\//, (route) => json(route, 200, []));
  await page.route(/\/api\//, (route) => json(route, 404, {}));
  await page.route(/\/rest\/v1\/opportunities/, (route) => json(route, 200, [{ id: LEAD, title: "Cliente Exemplo", client_name: "Cliente Exemplo", city: "Maceió", avg_bill: 665, created_at: "2026-12-01T12:00:00Z" }]));
  await page.route(/\/rest\/v1\/rpc\/save_proposal/, (route) => {
    if (route.request().method() === "OPTIONS") return json(route, 200, {});
    const p = route.request().postDataJSON().p_proposal;
    db.saves.push(p);
    db.row = { id: NOVA, number: 7, public_token: "tok_novo", status: "rascunho", created_at: "2026-12-01T12:00:00Z", ...db.row, ...p };
    return json(route, 200, db.row);
  });
  await page.route(/\/rest\/v1\/proposals/, (route) => {
    const um = route.request().headers()["accept"]?.includes("vnd.pgrst.object");
    return json(route, 200, um ? (db.row ?? null) : db.row ? [db.row] : []);
  });
  await page.goto(caminho, { waitUntil: "networkidle" });
  return db;
}

test.describe("Propostas - Fluxo de Salvamento e Verificação E2E", () => {
  test("Deve carregar /propostas/nova, selecionar lead, salvar orçamento sem travar e redirecionar", async ({ page }) => {
    const db = await abrir(page, `/propostas/nova?lead=${LEAD}`);

    await expect(page.locator("text=Novo orçamento")).toBeVisible({ timeout: 10_000 });

    const billInput = page.getByPlaceholder("Ex.: 450");
    if (await billInput.isVisible()) {
      await billInput.fill("665");
      await billInput.blur();
    }

    const kitSelect = page.locator("#sec-kit select").first();
    await expect(kitSelect).toBeVisible();
    await kitSelect.selectOption({ index: 1 });

    const saveBtn = page.getByRole("button", { name: "Salvar orçamento" }).first();
    await expect(saveBtn).toBeVisible();
    await saveBtn.click();

    // não pode ficar travado no spinner: redireciona para a proposta gravada
    await expect(page).toHaveURL(new RegExp(`/propostas/${NOVA}`), { timeout: 15_000 });
    await expect(page.locator("text=Orçamento #").first()).toBeVisible({ timeout: 10_000 });

    expect(db.saves[0]).toMatchObject({ lead_id: LEAD, client_name: "Cliente Exemplo", status: "rascunho" });
    expect(db.saves[0].final_price).toBeGreaterThan(0);
    expect(db.saves[0].power_kwp).toBeGreaterThan(0);
  });

  test("Deve abrir proposta existente, alterar dados, salvar via botão e manter integridade", async ({ page }) => {
    const db = await abrir(page, `/propostas/${EXISTENTE}`, proposta41);

    await expect(page.getByRole("heading", { name: /Orçamento #41/i })).toBeVisible({ timeout: 10_000 });

    const saveBtn = page.getByRole("button", { name: /^Salvar$/i }).first();
    await expect(saveBtn).toBeVisible();
    await saveBtn.click();

    await expect(page.locator("text=Orçamento salvo com sucesso!")).toBeVisible({ timeout: 10_000 });
    await expect(saveBtn).toBeEnabled({ timeout: 5_000 });

    // grava na mesma proposta, sem trocar cliente nem status
    const enviado = db.saves.at(-1);
    expect(enviado).toMatchObject({ id: EXISTENTE, lead_id: LEAD, client_name: "Cliente Exemplo" });
    expect(enviado.status).toBeUndefined();
    expect(enviado.inputs).toMatchObject({ moduleQty: 10, modulePowerW: 550, consumptionKwh: 650 });
    await expect(page).toHaveURL(new RegExp(`/propostas/${EXISTENTE}`));
  });
});

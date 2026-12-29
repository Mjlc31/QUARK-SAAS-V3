// "Hoje" é o dia de Maceió, mesmo depois das 21h (issue #89).
// Dados inventados; todo o Supabase é respondido em memória. Não toca o banco.
import { test, expect, type Page, type Route } from "@playwright/test";

test.use({ timezoneId: "America/Maceio" });

const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*" };
const json = (route: Route, status: number, body: unknown) => route.fulfill({ status, headers: cors, contentType: "application/json", body: JSON.stringify(body) });

async function abrir(page: Page, rota: string, hora: string) {
  const db = { lancamentos: [] as any[] };
  await page.clock.setFixedTime(new Date(hora));
  await page.addInitScript(() => {
    const user = { id: "11111111-1111-4111-8111-111111111111", email: "pessoa@exemplo.com", aud: "authenticated", app_metadata: {}, user_metadata: { name: "Pessoa Exemplo" }, created_at: "2026-01-01T00:00:00Z" };
    localStorage.setItem("quark-auth-token", JSON.stringify({ access_token: "x.y.z", refresh_token: "r", token_type: "bearer", expires_in: 3600, expires_at: 4102444800, user }));
    localStorage.setItem("quark_cache_epoch", "v4.2-clean-crm-20261101");
  });
  await page.route(/\/\/(?!127\.0\.0\.1|localhost)/, (route) => route.abort());
  await page.route(/\/(rest|auth|storage|functions)\/v1\//, (route) => json(route, 200, []));
  await page.route(/\/api\//, (route) => json(route, 404, {}));
  await page.route(/\/rest\/v1\/financial_transactions/, (route) => {
    if (route.request().method() !== "POST") return json(route, 200, db.lancamentos);
    db.lancamentos.push(route.request().postDataJSON());
    return json(route, 201, db.lancamentos.at(-1));
  });
  await page.goto(rota);
  return db;
}

const MOMENTOS = [
  ["2027-01-31T20:59:00-03:00", "2027-01-31"],
  ["2027-01-31T21:00:00-03:00", "2027-01-31"],
  ["2026-12-31T23:59:00-03:00", "2026-12-31"],
  ["2027-01-01T00:00:00-03:00", "2027-01-01"],
];

for (const [hora, hoje] of MOMENTOS) {
  test(`Financeiro e Recibos às ${hora.slice(0, 16)}`, async ({ page }) => {
    const db = await abrir(page, "/financeiro", hora);
    await page.getByRole("button", { name: "Lançamento Rápido" }).click();
    await expect(page.locator('input[type="date"]').first()).toHaveValue(hoje);
    await page.getByPlaceholder("Ex: Almoço Cliente ou Venda João").fill("Venda Exemplo");
    await page.getByPlaceholder("0,00").fill("100");
    await page.getByRole("button", { name: "Salvar Lançamento" }).click();
    await expect.poll(() => db.lancamentos.map((l) => l.date)).toEqual([hoje]);
    // o mês filtrado é o de Maceió: o lançamento aparece na lista
    await page.getByRole("button", { name: "Lançamentos", exact: true }).click();
    await expect(page.getByText("Venda Exemplo")).toBeVisible();

    await page.goto("/recibos");
    await expect(page.locator('input[type="date"]').first()).toHaveValue(hoje);
  });
}

// A prévia do lote mostra o mesmo dia e hora que o servidor grava (issue #93).
// Dados inventados; Supabase e /api respondidos em memória. Nada é agendado nem publicado.
import { test, expect, type Page, type Route } from "@playwright/test";
import { horariosDoLote } from "../backend/lote.js";

// Aparelho fora de Maceió: a prévia continua em horário de Maceió.
test.use({ timezoneId: "Asia/Tokyo" });

const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*" };
const json = (route: Route, status: number, body: unknown) => route.fulfill({ status, headers: cors, contentType: "application/json", body: JSON.stringify(body) });

async function abrir(page: Page) {
  const db = { envios: [] as any[] };
  await page.addInitScript(() => {
    const user = { id: "11111111-1111-4111-8111-111111111111", email: "pessoa@exemplo.com", aud: "authenticated", app_metadata: {}, user_metadata: { name: "Pessoa Exemplo" }, created_at: "2026-01-01T00:00:00Z" };
    localStorage.setItem("quark-auth-token", JSON.stringify({ access_token: "x.y.z", refresh_token: "r", token_type: "bearer", expires_in: 3600, expires_at: 4102444800, user }));
    localStorage.setItem("quark_cache_epoch", "v4.2-clean-crm-20261101");
  });
  await page.route(/\/\/(?!127\.0\.0\.1|localhost)/, (route) => route.abort());
  await page.route(/\/(rest|auth|storage|functions)\/v1\//, (route) => json(route, 200, []));
  await page.route(/\/api\//, (route) => json(route, 200, { success: true, posts: [], accounts: [] }));
  await page.route(/\/api\/social\/posts$/, (route) => {
    if (route.request().method() === "POST") db.envios.push(route.request().postDataJSON());
    return json(route, 200, { success: true, posts: [] });
  });
  await page.goto("/social-studio");
  await page.getByRole("button", { name: /Agendador em Massa/ }).click();
  await page.getByRole("button", { name: /Vídeos de Teste/ }).click();
  return db;
}

const data = (page: Page) => page.locator('input[type="date"]');
const hora = (page: Page) => page.locator('input[type="time"]');
const periodo = (page: Page) => page.getByText(/^Período:/);
const confirmar = (page: Page) => page.getByRole("button", { name: /Confirmar e Agendar/ });
const emMaceio = (iso: string) => new Date(iso).toLocaleDateString("pt-BR", { timeZone: "America/Maceio", weekday: "short", day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });

for (const horas of [4, 12, 24, 48, 72]) {
  test(`intervalo de ${horas}h a partir de 31/01 às 22h: prévia igual ao que o servidor grava`, async ({ page }) => {
    const db = await abrir(page);
    await data(page).fill("2027-01-31");
    await hora(page).fill("22:00");
    await page.locator("select").filter({ hasText: "A cada 4 horas" }).selectOption(String(horas));
    const previa = await page.locator("span.text-lime-400.block").allTextContents();
    await confirmar(page).click();
    await expect.poll(() => db.envios.length).toBe(1);

    const { bulk_items, stagger_config } = db.envios[0];
    const gravado = horariosDoLote(bulk_items.length, stagger_config)!;
    expect(gravado[0]).toBe("2027-02-01T01:00:00.000Z"); // 31/01 22h em Maceió
    expect(Date.parse(gravado[1]) - Date.parse(gravado[0])).toBe(horas * 3600000);
    expect(previa).toEqual(gravado.map(emMaceio));
  });
}

test("0h aparece como 0h; sem data, avisa e não deixa agendar", async ({ page }) => {
  const db = await abrir(page);
  await data(page).fill("2027-03-01");
  await hora(page).fill("00:00");
  await expect(periodo(page)).toContainText(/01 de mar\.?, 00:00/);
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/lote.png`, fullPage: true });

  await data(page).fill("");
  await expect(page.getByRole("alert").filter({ hasText: "Data de início inválida" })).toBeVisible();
  await expect(confirmar(page)).toBeDisabled();
  await expect(page.getByText("Invalid Date")).toHaveCount(0);
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/sem-data.png`, fullPage: true });
  expect(db.envios).toHaveLength(0);
});

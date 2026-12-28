// Portal: resgate só aparece como feito quando o servidor confirma (issue #66).
// Dados inventados; Supabase e /api respondidos em memória. Não toca o banco.
import { test, expect, type Page, type Route } from "@playwright/test";

const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*" };
const json = (route: Route, status: number, body: unknown) => route.fulfill({ status, headers: cors, contentType: "application/json", body: JSON.stringify(body) });
const UID = "11111111-1111-4111-8111-111111111111";
const CID = "22222222-2222-4222-8222-222222222222";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

type Modo = "ok" | "recusa" | "semrede" | "semservidor" | "semconfirmacao";

async function abrir(page: Page) {
  const db = { modo: "ok" as Modo, pedidos: [] as any[], rpc: 0 };
  await page.addInitScript(({ uid, cid }) => {
    const user = { id: uid, email: "cliente@exemplo.com", aud: "authenticated", app_metadata: {}, user_metadata: {}, created_at: "2026-01-01T00:00:00Z" };
    localStorage.setItem("quark-auth-token", JSON.stringify({ access_token: "x.y.z", refresh_token: "r", token_type: "bearer", expires_in: 3600, expires_at: 4102444800, user }));
    localStorage.setItem("quark_cache_epoch", "v4.2-clean-crm-20261101");
    // saldo falso deixado no aparelho: não pode valer
    localStorage.setItem(`quark_client_points_${cid}`, "99999");
  }, { uid: UID, cid: CID });
  await page.route(/\/(rest|auth|storage|functions)\/v1\//, (route) => json(route, 200, []));
  await page.route(/\/rest\/v1\/client_portal_users/, (route) => json(route, 200, [{ id: CID, auth_user_id: UID, name: "Cliente Exemplo", email: "cliente@exemplo.com", is_active: true, quark_points: 900 }]));
  await page.route(/\/rest\/v1\/rpc\/redeem_quark_points/, (route) => { db.rpc++; return json(route, 200, { success: true, new_balance: 0 }); });
  await page.route(/\/api\/portal\/points\//, (route) => {
    const req = route.request();
    if (req.method() !== "POST") return route.fulfill({ status: 404, contentType: "text/plain", body: "Not Found" });
    db.pedidos.push(req.postDataJSON());
    if (db.modo === "semrede") return route.abort();
    if (db.modo === "semservidor") return route.fulfill({ status: 404, contentType: "text/plain", body: "Not Found" });
    if (db.modo === "semconfirmacao") return route.fulfill({ status: 200, contentType: "text/html", body: "<html></html>" });
    if (db.modo === "recusa") return json(route, 400, { success: false, error: "Saldo de pontos insuficiente" });
    return json(route, 200, { success: true, new_balance: 400, redemption_id: "r1" });
  });
  await page.goto("/portal/shop");
  await expect(page.getByText("Recompensas Disponíveis")).toBeVisible();
  return db;
}

const semRolagemLateral = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
const shot = async (page: Page, nome: string) => { if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${nome}.png` }); };
const abrirResgate = (page: Page) => page.getByRole("button", { name: "Resgatar Benefício" }).first().click();
const confirmar = (page: Page) => page.getByRole("button", { name: "Confirmar Resgate" }).click();
const sucesso = (page: Page) => page.getByText(/resgatado com sucesso/);

for (const modo of ["recusa", "semrede", "semservidor", "semconfirmacao"] as Modo[]) {
  test(`gravação sem confirmação (${modo}): sem sucesso, saldo igual, aviso e WhatsApp`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const db = await abrir(page);
    db.modo = modo;
    await abrirResgate(page);
    await confirmar(page);

    await expect(page.getByRole("alert")).toBeVisible();
    await expect(page.getByRole("link", { name: "Falar no WhatsApp" })).toHaveAttribute("href", /wa\.me/);
    await expect(sucesso(page)).toHaveCount(0);
    await expect(page.getByText("900 pts").first()).toBeVisible();
    expect(db.rpc).toBe(0);
    const local = await page.evaluate((cid) => [localStorage.getItem(`quark_client_points_${cid}`), localStorage.getItem(`quark_client_redemptions_${cid}`)], CID);
    expect(local).toEqual(["99999", null]);
    expect(await semRolagemLateral(page)).toBe(true);
    await shot(page, `resgate-${modo}`);
  });
}

test("reenvio repete o request_id; resgate novo leva outro", async ({ page }) => {
  const db = await abrir(page);
  db.modo = "semrede";
  await abrirResgate(page);
  await confirmar(page);
  await expect(page.getByRole("alert")).toBeVisible();

  db.modo = "ok";
  await confirmar(page);
  await expect(sucesso(page)).toBeVisible();

  await abrirResgate(page);
  await expect(page.getByRole("alert")).toHaveCount(0);
  await confirmar(page);
  await expect.poll(() => db.pedidos.length).toBe(3);

  const [a, b, c] = db.pedidos.map((p) => p.request_id);
  expect(a).toMatch(UUID);
  expect(b).toBe(a);
  expect(c).toMatch(UUID);
  expect(c).not.toBe(a);
});

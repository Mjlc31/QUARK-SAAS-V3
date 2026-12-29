// Celular: a barra de baixo não cobre o fim das listas nem o menu da última linha (issue #57).
// Dados inventados; todo o Supabase é respondido em memória. Não toca o banco.
import { test, expect, type Page, type Route } from "@playwright/test";

const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*" };
const json = (route: Route, status: number, body: unknown) => route.fulfill({ status, headers: cors, contentType: "application/json", body: JSON.stringify(body) });
const SEGURA = 34; // área segura do iPhone

const propostas = Array.from({ length: 30 }, (_, i) => ({
  id: `44444444-4444-4444-8444-4444444444${String(i).padStart(2, "0")}`, number: i + 1, public_token: `tok${i}`, status: "enviada",
  client_name: `Cliente Exemplo ${i + 1}`, title: "Teste", final_price: 20000, power_kwp: 5.5, inputs: {},
  created_at: "2026-12-01T12:00:00Z", updated_at: "2026-12-01T12:00:00Z", valid_until: "2027-01-30T12:00:00Z",
}));

async function abrir(page: Page, caminho: string) {
  await page.addInitScript(() => {
    const user = { id: "11111111-1111-4111-8111-111111111111", email: "vendedor@exemplo.com", aud: "authenticated", app_metadata: {}, user_metadata: { name: "Vendedor Exemplo" }, created_at: "2026-01-01T00:00:00Z" };
    localStorage.setItem("quark-auth-token", JSON.stringify({ access_token: "x.y.z", refresh_token: "r", token_type: "bearer", expires_in: 3600, expires_at: 4102444800, user }));
    localStorage.setItem("quark_cache_epoch", "v4.2-clean-crm-20261101");
  });
  await page.route(/\/\/(?!127\.0\.0\.1|localhost)/, (route) => route.abort());
  await page.route(/\/(rest|auth|storage|functions)\/v1\//, (route) => json(route, 200, []));
  await page.route(/\/api\//, (route) => json(route, 404, {}));
  await page.route(/\/rest\/v1\/proposals/, (route) => json(route, 200, propostas));
  const contratos = propostas.map((p, i) => ({ id: `c${i}`, proposal_id: p.id, version: 1, status: "gerado", created_at: p.created_at, cliente: p.client_name, kwp: "5,5", valor: "20000" }));
  await page.route(/\/rest\/v1\/generated_contracts/, (route) => json(route, 200, contratos));
  await page.route(/\/rest\/v1\/whatsapp_messages/, (route) => json(route, 200, [{ id: "m1", chat_id: "5582900000000@c.us", chat_name: "Contato Exemplo", body: "Olá", from_me: false, is_group: false, timestamp: 1_790_000_000 }]));
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Emulation.setSafeAreaInsetsOverride" as any, { insets: { bottom: SEGURA } } as any);
  await page.goto(caminho);
}

const barra = (page: Page) => page.locator("nav[data-bottom-nav]");
/** Rola até o fim e devolve quanto o conteúdo passa para trás da barra (0 ou menos = nada coberto). */
const coberto = (page: Page) =>
  page.evaluate(() => {
    const main = document.querySelector<HTMLElement>("main.app-main")!;
    main.scrollTop = main.scrollHeight;
    const topo = document.querySelector("[data-bottom-nav]")!.getBoundingClientRect().top;
    const fundos = [...main.querySelectorAll<HTMLElement>("button, a, input, select, textarea, p, td, h3")]
      .filter((e) => e.getClientRects().length && !e.closest(".fixed"))
      .map((e) => e.getBoundingClientRect().bottom);
    return Math.round(Math.max(...fundos) - topo);
  });

test.describe("390px", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("área segura emulada entra na barra", async ({ page }) => {
    await abrir(page, "/propostas");
    await expect.poll(async () => (await barra(page).boundingBox())!.height).toBeGreaterThanOrEqual(64 + SEGURA);
  });

  test("propostas: última linha e menu visíveis e clicáveis", async ({ page }) => {
    await abrir(page, "/propostas");
    await expect(page.getByText("Cliente Exemplo 30").first()).toBeVisible();
    await page.waitForLoadState("networkidle");
    await expect.poll(() => coberto(page)).toBeLessThanOrEqual(0);
    await page.getByRole("button", { name: "Ações", exact: true }).last().click(); // falha se a barra estiver por cima
    for (const nome of ["Copiar link", "Duplicar", "Excluir"]) await page.getByRole("button", { name: nome }).click({ trial: true });
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/propostas-menu-390.png` });
  });

  test("contratos: último cartão e botões acima da barra", async ({ page }) => {
    await abrir(page, "/contratos");
    await expect(page.getByText("Cliente Exemplo 30").first()).toBeVisible();
    await page.waitForLoadState("networkidle");
    await expect.poll(() => coberto(page)).toBeLessThanOrEqual(0);
    await page.locator("main.app-main button:visible").last().click({ trial: true });
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/contratos-390.png` });
  });

  for (const rota of ["/", "/tasks", "/financeiro", "/faturas-site", "/maintenance", "/reports", "/tickets", "/price-list", "/equipe", "/recibos", "/ferramentas", "/prospeccao", "/ranking"]) {
    test(`fim de ${rota} fica acima da barra`, async ({ page }) => {
      await abrir(page, rota);
      await page.waitForLoadState("networkidle");
      await expect.poll(() => coberto(page)).toBeLessThanOrEqual(0);
    });
  }

  test("conversas: a lista e a conversa aberta terminam acima da barra", async ({ page }) => {
    await abrir(page, "/conversations");
    await expect(page.getByText("Contato Exemplo")).toBeVisible();
    await expect.poll(() => coberto(page)).toBeLessThanOrEqual(0);
    await page.getByText("Contato Exemplo").click();
    await expect(page.getByRole("link", { name: "Abrir no WhatsApp" }).or(page.getByText("Abrir no WhatsApp"))).toBeVisible();
    const tela = page.locator("main.app-main div.overflow-hidden.rounded-2xl").first();
    await expect.poll(async () => { const t = (await tela.boundingBox())!; return Math.round(t.y + t.height - (await barra(page).boundingBox())!.y); }).toBeLessThanOrEqual(0);
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/conversa-390.png` });
  });
});

test.describe("portal 390px", () => {
  test.use({ viewport: { width: 390, height: 844 } });
  test("chamados: o fim da lista fica acima da barra do portal", async ({ page }) => {
    const uid = "11111111-1111-4111-8111-111111111111";
    const chamados = Array.from({ length: 30 }, (_, i) => ({ id: `t${i}`, title: `Chamado Exemplo ${i + 1}`, subject: `Chamado Exemplo ${i + 1}`, description: "Teste", status: "aberto", priority: "media", created_at: "2026-12-01T12:00:00Z" }));
    await page.route(/\/rest\/v1\/client_portal_users/, (route) => json(route, 200, [{ id: uid, auth_user_id: uid, name: "Cliente Exemplo", email: "cliente@exemplo.com", is_active: true }]));
    await page.route(/\/rest\/v1\/support_tickets/, (route) => json(route, 200, chamados));
    // `abrir` registra as rotas genéricas; as específicas do portal precisam vir depois
    await abrir(page, "about:blank");
    await page.route(/\/rest\/v1\/client_portal_users/, (route) => json(route, 200, [{ id: uid, auth_user_id: uid, name: "Cliente Exemplo", email: "cliente@exemplo.com", is_active: true }]));
    await page.route(/\/rest\/v1\/support_tickets/, (route) => json(route, 200, chamados));
    await page.goto("/portal/tickets");
    await expect(page.getByText("Chamado Exemplo 30").first()).toBeVisible();
    await page.waitForLoadState("networkidle");
    await expect
      .poll(() => page.evaluate(() => {
        window.scrollTo(0, document.documentElement.scrollHeight);
        const main = document.querySelector("main")!;
        main.scrollTop = main.scrollHeight;
        const topo = document.querySelector("[data-bottom-nav]")!.getBoundingClientRect().top;
        return Math.round(Math.max(...[...main.querySelectorAll("button, a, p, h3, h4, span")].filter((e) => e.getClientRects().length && !e.closest(".fixed")).map((e) => e.getBoundingClientRect().bottom)) - topo);
      }))
      .toBeLessThanOrEqual(0);
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/portal-chamados-390.png` });
  });
});

test.describe("1280px", () => {
  test.use({ viewport: { width: 1280, height: 800 } });
  test("computador: sem barra, menu continua abrindo para baixo", async ({ page }) => {
    await abrir(page, "/propostas");
    await expect(page.getByText("Cliente Exemplo 30").first()).toBeVisible();
    await page.waitForLoadState("networkidle");
    await expect(barra(page)).toBeHidden();
    const acoes = page.getByRole("button", { name: "Ações", exact: true }).last();
    await acoes.click();
    const botao = (await acoes.boundingBox())!;
    expect((await page.getByRole("button", { name: "Duplicar" }).boundingBox())!.y).toBeGreaterThan(botao.y);
  });
});

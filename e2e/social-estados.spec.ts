// Estúdio de posts: status verdadeiro, "sem dados" no lugar de número fixo e aviso quando o servidor não responde (issue #96).
// Dados inventados; Supabase e /api respondidos em memória. Nada é publicado.
import { test, expect, type Page, type Route } from "@playwright/test";

test.use({ timezoneId: "America/Maceio" });

const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*" };
const json = (route: Route, status: number, body: unknown) => route.fulfill({ status, headers: cors, contentType: "application/json", body: JSON.stringify(body) });

const post = (id: string, status: string, extra: Record<string, unknown> = {}) => ({
  id, account_id: "a1", caption: `Legenda ${id}`, media_urls: [], media_type: "REELS", status,
  scheduled_at: "2027-03-10T21:00:00.000Z", ...extra,
});
const POSTS = [
  post("futuro", "scheduled"),
  post("vencido", "scheduled", { scheduled_at: "2026-10-01T21:00:00.000Z" }),
  post("indo", "publishing"),
  post("saiu", "published", { published_post_url: "https://example.com/p/1", views_count: 0, likes_count: 3 }),
  post("semlink", "published"),
  post("quebrou", "failed", { error_message: "A Meta recusou a publicação." }),
  post("guardado", "draft"),
  post("estranho", "outra_coisa"),
  post("dataruim", "draft", { scheduled_at: "data-invalida" }),
];
const CONTA = { id: "a1", username: "conta_exemplo", avatar_url: null, media_count: null };

async function abrir(page: Page) {
  const db = {
    fora: false,
    publicar: "erro" as "erro" | "semresposta",
    connect: "ok" as "ok" | "erro500",
    leituras: 0,
    noBanco: 0,
    patches: [] as any[],
  };
  await page.clock.setFixedTime(new Date("2027-03-01T12:00:00-03:00"));
  await page.addInitScript(() => {
    const user = { id: "11111111-1111-4111-8111-111111111111", email: "pessoa@exemplo.com", aud: "authenticated", app_metadata: {}, user_metadata: { name: "Pessoa Exemplo" }, created_at: "2026-01-01T00:00:00Z" };
    localStorage.setItem("quark-auth-token", JSON.stringify({ access_token: "x.y.z", refresh_token: "r", token_type: "bearer", expires_in: 3600, expires_at: 4102444800, user }));
    localStorage.setItem("quark_cache_epoch", "v4.2-clean-crm-20261101");
  });
  await page.route(/\/\/(?!127\.0\.0\.1|localhost)/, (route) => route.abort());
  await page.route(/\/(rest|auth|storage|functions)\/v1\//, (route) => json(route, 200, []));
  await page.route(/\/rest\/v1\/social_accounts/, (route) => { db.noBanco++; return json(route, 200, []); });
  await page.route(/\/api\//, (route) => json(route, 200, { success: true }));
  await page.route(/\/api\/social\//, (route) => {
    // como na hospedagem sem o servidor: página de erro que não é JSON
    if (db.fora) return route.fulfill({ status: 404, contentType: "text/html", body: "<h1>Not Found</h1>" });
    const url = new URL(route.request().url()).pathname;
    const metodo = route.request().method();
    if (url.endsWith("/accounts")) return json(route, 200, { success: true, accounts: [CONTA] });
    if (url.endsWith("/connect")) {
      return db.connect === "erro500"
        ? json(route, 500, { success: false, error: "Não foi possível conectar a conta." })
        : json(route, 200, { success: true, data: { requiresToken: true } });
    }
    if (url.endsWith("/analytics")) return json(route, 200, { success: true, analytics: { avgViews: null, engagementRate: null, bestReel: null, tokenHealth: { status: "unknown", daysRemaining: null, expiresAt: null } } });
    if (url.endsWith("/publish-now")) return db.publicar === "erro" ? json(route, 502, { success: false, error: "A Meta recusou a publicação." }) : route.abort();
    if (metodo === "PATCH") { db.patches.push(route.request().postDataJSON()); return json(route, 200, { success: true }); }
    db.leituras++;
    return json(route, 200, { success: true, posts: POSTS });
  });
  await page.goto("/social-studio");
  await expect(page.getByRole("heading", { name: /Social Studio/ })).toBeVisible({ timeout: 15000 });
  return db;
}

const cartao = (page: Page, id: string) => page.locator("div.glass-panel.flex-col").filter({ hasText: `Legenda ${id}` });
const shot = async (page: Page, nome: string) => {
  if (!process.env.SHOTS) return;
  await page.waitForTimeout(600); // fim da animação de entrada
  await page.screenshot({ path: `${process.env.SHOTS}/${nome}.png` });
  if (!(await page.getByText("Legenda quebrou").count())) return;
  await page.getByText("Legenda quebrou").first().scrollIntoViewIfNeeded();
  await page.screenshot({ path: `${process.env.SHOTS}/${nome}-cartoes.png` });
};
const semRolagemLateral = (page: Page) =>
  page.evaluate(() => {
    const main = document.querySelector("main");
    return (
      document.documentElement.scrollWidth <= window.innerWidth &&
      (!main || (main.scrollWidth <= main.clientWidth && main.scrollLeft === 0))
    );
  });

for (const [largura, altura] of [[390, 844], [1280, 800]]) {
  test.describe(`${largura}px`, () => {
    test.use({ viewport: { width: largura, height: altura } });

    test("cada status com o nome certo, motivo da falha e filtro", async ({ page }) => {
      await abrir(page);
      for (const [id, nome] of [["futuro", "Agendado"], ["vencido", "Não saiu"], ["indo", "Publicando"], ["saiu", "Publicado"], ["quebrou", "Falhou"], ["guardado", "Rascunho"], ["estranho", "Status desconhecido"]]) {
        await expect(cartao(page, id).getByText(nome, { exact: true })).toBeVisible();
      }
      await expect(cartao(page, "estranho").getByText("Publicado", { exact: true })).toHaveCount(0);
      await expect(cartao(page, "quebrou")).toContainText("A Meta recusou a publicação.");
      for (const id of ["quebrou", "vencido"]) {
        await expect(cartao(page, id).getByTitle("Publicar Agora")).toBeVisible();
        await expect(cartao(page, id).getByTitle("Reagendar")).toBeVisible();
      }
      await expect(cartao(page, "semlink")).toContainText("sem o link");
      await expect(cartao(page, "semlink").getByTitle("Abrir no Instagram")).toHaveCount(0);
      await expect(cartao(page, "saiu").getByTitle("Abrir no Instagram")).toBeVisible();
      await shot(page, `estados-${largura}`);
      expect(await semRolagemLateral(page)).toBe(true);

      await page.getByRole("button", { name: "Falharam (1)" }).click();
      await expect(cartao(page, "quebrou")).toBeVisible();
      await expect(cartao(page, "saiu")).toHaveCount(0);
      await page.getByRole("button", { name: "Publicados (2)" }).click();
      await expect(cartao(page, "estranho")).toHaveCount(0);
    });

    test("sem dado real aparece \"sem dados\", nunca número fixo", async ({ page }) => {
      await abrir(page);
      await expect(page.getByText("Seguidores: sem dados • Mídias: sem dados")).toBeVisible();
      await expect(page.getByText("Dias restantes do acesso: sem dados")).toBeVisible();
      await expect(page.getByText("Taxa de engajamento: sem dados")).toBeVisible();
      await expect(cartao(page, "semlink").getByTitle("Visualizações")).toHaveText("sem dados");
      await expect(cartao(page, "saiu").getByTitle("Visualizações")).toHaveText("0");
      for (const fixo of [/14\.8k/, /168/, /58 dias/, /2787/, /6\.9%/, /4210/, /284 likes/]) await expect(page.getByText(fixo)).toHaveCount(0);
      await cartao(page, "semlink").getByRole("button", { name: "Ver Mockup" }).click();
      for (const fixo of ["1.8k", "142"]) await expect(page.getByText(fixo, { exact: true })).toHaveCount(0);
      await page.goto("/social-studio");
      await expect(page.getByRole("heading", { name: /Social Studio/ })).toBeVisible({ timeout: 15000 });
      await page.getByRole("button", { name: "Contas Conectadas" }).click();
      await expect(page.getByText("Publicações: sem dados")).toBeVisible();
      expect(await semRolagemLateral(page)).toBe(true);
      await page.getByRole("button", { name: /Agendador em Massa/ }).click();
      expect(await semRolagemLateral(page)).toBe(true);
    });

    test("erro ao publicar não vira sucesso e a lista recarrega", async ({ page }) => {
      const db = await abrir(page);
      for (const [modo, aviso] of [["erro", "A Meta recusou a publicação."], ["semresposta", "Estúdio indisponível: sem resposta do servidor."]] as const) {
        db.publicar = modo;
        const antes = db.leituras;
        await cartao(page, "quebrou").getByTitle("Publicar Agora").click();
        await expect(page.getByRole("status").filter({ hasText: aviso })).toBeVisible();
        await expect.poll(() => db.leituras).toBeGreaterThan(antes);
      }
      await expect(page.getByText(/publicado no Instagram com sucesso/)).toHaveCount(0);
    });

    test("servidor sem resposta: avisa indisponível, sem conta de exemplo nem consulta direta ao banco", async ({ page }) => {
      const db = await abrir(page);
      await expect(cartao(page, "futuro")).toBeVisible();
      db.fora = true;
      await page.getByRole("button", { name: "Sincronizar Feed" }).first().click();
      await expect(page.getByRole("alert")).toContainText("Estúdio indisponível");
      await expect(page.getByText(/quarkenergia|Lista atualizada|Nenhuma Conta/)).toHaveCount(0);
      expect(db.noBanco).toBe(0);
      await shot(page, `indisponivel-${largura}`);
      expect(await semRolagemLateral(page)).toBe(true);
      db.fora = false;
      await page.getByRole("button", { name: "Tentar de novo" }).click();
      await expect(cartao(page, "futuro")).toBeVisible();
    });
  });
}

test("reagendar mostra o horário de Maceió, não o de Londres", async ({ page }) => {
  const db = await abrir(page);
  await cartao(page, "quebrou").getByTitle("Reagendar").click();
  await expect(page.locator('input[type="datetime-local"]')).toHaveValue("2027-03-10T18:00");
  await page.getByRole("button", { name: "Salvar Alterações" }).click();
  await expect.poll(() => db.patches.map((p) => p.scheduled_at)).toEqual(["2027-03-10T21:00:00.000Z"]);
});

test("editar post com data inválida não quebra a tela", async ({ page }) => {
  const erros: string[] = [];
  page.on("pageerror", (e) => erros.push(e.message));
  await abrir(page);
  await cartao(page, "dataruim").getByTitle("Editar Post").click();
  await expect(page.getByRole("heading", { name: "Editar Post / Reagendar Horário" })).toBeVisible();
  await expect(page.locator('input[type="datetime-local"]')).toHaveValue("");
  expect(erros).toEqual([]);
});

test("conexão e upload mostram erro claro com servidor fora ou erro 500", async ({ page }) => {
  const db = await abrir(page);
  // Caso B: /connect com 500 mostra o erro e não abre modal de token
  db.connect = "erro500";
  await page.getByRole("button", { name: "Reconectar" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Não foi possível conectar a conta." })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Conectar Conta via Access Token" })).toHaveCount(0);

  // Caso A1: /connect com servidor fora (HTML) mostra Estúdio indisponível
  db.fora = true;
  const r1 = page.waitForResponse((r) => r.url().includes("/api/social/connect"));
  await page.getByRole("button", { name: "Reconectar" }).click();
  await r1;
  const avisos = page.getByRole("status").filter({ hasText: "Estúdio indisponível: sem resposta do servidor." });
  await expect(avisos).toHaveCount(1);
  await expect(page.getByText(/Unexpected token/)).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Conectar Conta via Access Token" })).toHaveCount(0);

  // Caso A2: envio de token manual com servidor fora
  await page.getByRole("button", { name: "Contas Conectadas" }).click();
  await page.getByRole("button", { name: "Conectar via Token" }).click();
  await page.locator('textarea[placeholder*="Cole seu token"]').fill("token_exemplo");
  const antesA2 = await avisos.count();
  const r2 = page.waitForResponse((r) => r.url().includes("/api/social/accounts/connect-token"));
  await page.locator("form").getByRole("button", { name: "Conectar Conta" }).click();
  await r2;
  await expect.poll(() => avisos.count()).toBeGreaterThanOrEqual(antesA2 + 1);
  await expect(page.getByText(/Unexpected token/)).toHaveCount(0);
  await page.getByRole("button", { name: "Cancelar" }).click();

  // Caso A3: upload de mídia com servidor fora
  await page.getByRole("button", { name: /Agendador em Massa/ }).click();
  const antesA3 = await avisos.count();
  const r3 = page.waitForResponse((r) => r.url().includes("/api/social/upload-media"));
  await page.locator('input[type="file"]').setInputFiles({
    name: "teste.mp4",
    mimeType: "video/mp4",
    buffer: Buffer.from("fake-video"),
  });
  await r3;
  await expect.poll(() => avisos.count()).toBeGreaterThanOrEqual(antesA3 + 1);
  await expect(page.getByText(/Unexpected token/)).toHaveCount(0);
});

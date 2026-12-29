// Agendador em lote: só Instagram ativo; TikTok e YouTube Shorts desativados com "Ainda não disponível" (issue #101).
// Dados inventados; Supabase e /api respondidos em memória. Nada é agendado nem publicado.
import { test, expect, type Page, type Route } from "@playwright/test";

test.use({ timezoneId: "America/Maceio" });

const cors = {
  "access-control-allow-origin": "*",
  "access-control-allow-headers": "*",
  "access-control-allow-methods": "*",
};
const json = (route: Route, status: number, body: unknown) =>
  route.fulfill({ status, headers: cors, contentType: "application/json", body: JSON.stringify(body) });

const CONTA = { id: "a1", username: "conta_exemplo", avatar_url: null, media_count: 12 };

const POSTS_LEGADOS = [
  {
    id: "rascunho-legado",
    account_id: "a1",
    caption: "Rascunho legado com 3 redes",
    media_urls: ["https://example.com/v1.mp4"],
    media_type: "REELS",
    status: "draft",
    scheduled_at: "2027-03-10T21:00:00.000Z",
    platforms: ["instagram", "tiktok", "youtube_shorts"],
  },
  {
    id: "lote-legado-so-outras",
    account_id: "a1",
    caption: "Post legado com TikTok e YouTube",
    media_urls: ["https://example.com/v2.mp4"],
    media_type: "REELS",
    status: "scheduled",
    scheduled_at: "2027-03-11T21:00:00.000Z",
    platforms: ["tiktok", "youtube_shorts"],
  },
];

async function abrirEstudio(
  page: Page,
  opts: { atrasarPostMs?: number; posts?: unknown[]; semSessao?: boolean } = {}
) {
  const db = {
    postsCriados: [] as any[],
    patches: [] as any[],
    publicados: [] as string[],
    noBanco: 0,
  };

  await page.clock.setFixedTime(new Date("2027-03-01T12:00:00-03:00"));
  if (!opts.semSessao) {
    await page.addInitScript(() => {
      const user = {
        id: "11111111-1111-4111-8111-111111111111",
        email: "pessoa@exemplo.com",
        aud: "authenticated",
        app_metadata: {},
        user_metadata: { name: "Pessoa Exemplo" },
        created_at: "2026-01-01T00:00:00Z",
      };
      localStorage.setItem(
        "quark-auth-token",
        JSON.stringify({
          access_token: "x.y.z",
          refresh_token: "r",
          token_type: "bearer",
          expires_in: 3600,
          expires_at: 4102444800,
          user,
        })
      );
      localStorage.setItem("quark_cache_epoch", "v4.2-clean-crm-20261101");
    });
  }

  await page.route(/\/\/(?!127\.0\.0\.1|localhost)/, (route) => route.abort());
  await page.route(/\/(rest|auth|storage|functions)\/v1\//, (route) => {
    if (route.request().url().includes("/rest/v1/social_")) db.noBanco++;
    return json(route, 200, []);
  });
  await page.route(/\/api\//, (route) => json(route, 200, { success: true }));
  await page.route(/\/api\/social\//, async (route) => {
    const url = new URL(route.request().url()).pathname;
    const metodo = route.request().method();
    if (opts.semSessao) return json(route, 401, { success: false, error: "Não autorizado." });
    if (url.endsWith("/accounts")) return json(route, 200, { success: true, accounts: [CONTA] });
    if (url.endsWith("/analytics")) {
      return json(route, 200, {
        success: true,
        analytics: {
          avgViews: null,
          engagementRate: null,
          bestReel: null,
          tokenHealth: { status: "unknown", daysRemaining: null, expiresAt: null },
        },
      });
    }
    if (url.endsWith("/publish-now") && metodo === "POST") {
      db.publicados.push(url);
      return json(route, 200, { success: true, post: { id: "ok", status: "published" } });
    }
    if (url.includes("/posts/") && metodo === "PATCH") {
      db.patches.push(route.request().postDataJSON());
      return json(route, 200, { success: true, post: { id: "ok" } });
    }
    if (url.endsWith("/posts") && metodo === "POST") {
      db.postsCriados.push(route.request().postDataJSON());
      if (opts.atrasarPostMs) await new Promise((r) => setTimeout(r, opts.atrasarPostMs));
      return json(route, 200, { success: true, count: 4, posts: [] });
    }
    return json(route, 200, { success: true, posts: opts.posts ?? [] });
  });

  await page.goto("/social-studio");
  return db;
}

const semRolagemLateral = (page: Page) =>
  page.evaluate(() => {
    const main = document.querySelector("main");
    return (
      document.documentElement.scrollWidth <= window.innerWidth &&
      (!main || (main.scrollWidth <= main.clientWidth && main.scrollLeft === 0))
    );
  });

for (const [largura, altura] of [
  [390, 844],
  [1280, 800],
]) {
  test.describe(`plataformas do lote em ${largura}px`, () => {
    test.use({ viewport: { width: largura, height: altura } });

    test("só Instagram vem selecionado; TikTok e YouTube desativados com 'Ainda não disponível' e bom layout", async ({
      page,
    }) => {
      const db = await abrirEstudio(page);
      await expect(page.getByRole("heading", { name: /Social Studio/ })).toBeVisible({ timeout: 15000 });
      await page.getByRole("button", { name: /Agendador em Massa/ }).click();

      const ig = page.getByRole("button", { name: /Instagram Reels/ });
      const tiktok = page.getByRole("button", { name: /TikTok/ });
      const youtube = page.getByRole("button", { name: /YouTube Shorts/ });

      // Estado inicial
      await expect(ig).toBeEnabled();
      await expect(ig).toHaveAttribute("aria-pressed", "true");
      for (const desativado of [tiktok, youtube]) {
        await expect(desativado).toBeDisabled();
        await expect(desativado).toHaveAttribute("aria-disabled", "true");
        await expect(desativado).toContainText("Ainda não disponível");
        await expect(desativado).toHaveCSS("cursor", "not-allowed");
      }

      // Sem textos enganosos nem promessa de data/"Em breve"
      await expect(page.getByText(/Pronto para envio|Canal Quark|Em breve/i)).toHaveCount(0);

      // Clique (forçado e duplo) e teclado não selecionam TikTok/YouTube
      for (const desativado of [tiktok, youtube]) {
        await desativado.click({ force: true });
        await desativado.dblclick({ force: true });
        await desativado.press("Enter", { force: true }).catch(() => {});
        await desativado.press("Space", { force: true }).catch(() => {});
        await expect(desativado).toBeDisabled();
      }
      // Navegação via Tab pula botões desativados e não dá foco a eles
      await ig.focus();
      await page.keyboard.press("Tab");
      const focoTexto = await page.evaluate(() => document.activeElement?.textContent || "");
      expect(focoTexto).not.toMatch(/TikTok|YouTube Shorts/);

      // Layout: sem rolagem lateral, sem corte e em 1280px grade de 3 colunas
      expect(await semRolagemLateral(page)).toBe(true);
      if (process.env.SHOTS) {
        await page.waitForTimeout(300);
        await page.screenshot({ path: `${process.env.SHOTS}/plataformas-${largura}.png`, fullPage: true });
      }
      const caixas = await Promise.all([ig.boundingBox(), tiktok.boundingBox(), youtube.boundingBox()]);
      for (const box of caixas) {
        expect(box).not.toBeNull();
        expect(box!.x).toBeGreaterThanOrEqual(0);
        expect(box!.x + box!.width).toBeLessThanOrEqual(largura);
      }
      if (largura === 1280) {
        expect(Math.abs(caixas[0]!.y - caixas[1]!.y)).toBeLessThanOrEqual(2);
        expect(Math.abs(caixas[1]!.y - caixas[2]!.y)).toBeLessThanOrEqual(2);
      }

      // Contraste legível no texto "Ainda não disponível" (WCAG AA >= 4.5:1 sobre fundo escuro)
      const contraste = await tiktok.evaluate((btn) => {
        const sub = Array.from(btn.querySelectorAll("span")).find((s) =>
          s.textContent?.includes("Ainda não disponível")
        );
        const rgb = getComputedStyle(sub!).color.match(/\d+/g)!.map(Number);
        const lum = (c: number) => {
          const s = c / 255;
          return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
        };
        const L1 = 0.2126 * lum(rgb[0]) + 0.7152 * lum(rgb[1]) + 0.0722 * lum(rgb[2]);
        const L2 = 0.2126 * lum(15) + 0.7152 * lum(15) + 0.0722 * lum(18); // fundo zinc-950/zinc-900
        return (Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05);
      });
      expect(contraste).toBeGreaterThanOrEqual(4.5);

      // Carregar vídeos, testar desmarcar Instagram (bloqueia e avisa), remarcar e enviar payload só com instagram
      await page.getByRole("button", { name: /Vídeos de Teste/ }).click();
      const confirmar = page.getByRole("button", { name: /Confirmar e Agendar/ });
      await expect(confirmar).toBeEnabled();

      await ig.click();
      await expect(ig).toHaveAttribute("aria-pressed", "false");
      await expect(page.getByRole("alert")).toContainText("Selecione o Instagram para agendar o lote.");
      await expect(confirmar).toBeDisabled();
      expect(db.postsCriados).toHaveLength(0);

      await ig.click();
      await expect(ig).toHaveAttribute("aria-pressed", "true");
      await expect(confirmar).toBeEnabled();
      await confirmar.click();

      await expect.poll(() => db.postsCriados.length).toBe(1);
      expect(db.postsCriados[0].platforms).toEqual(["instagram"]);
    });
  });
}

test("clique duplo em Confirmar e Agendar não duplica envio", async ({ page }) => {
  const db = await abrirEstudio(page, { atrasarPostMs: 250 });
  await expect(page.getByRole("heading", { name: /Social Studio/ })).toBeVisible({ timeout: 15000 });
  await page.getByRole("button", { name: /Agendador em Massa/ }).click();
  await page.getByRole("button", { name: /Vídeos de Teste/ }).click();

  const confirmar = page.getByRole("button", { name: /Confirmar e Agendar/ });
  await confirmar.dblclick();
  await expect.poll(() => db.postsCriados.length).toBe(1);
  await page.waitForTimeout(350);
  expect(db.postsCriados).toHaveLength(1);
  expect(db.postsCriados[0].platforms).toEqual(["instagram"]);
});

test("rascunho e lote legados com TikTok/YouTube não quebram, não exibem 'Pronto para envio' e não reenviam redes", async ({
  page,
}) => {
  const erros: string[] = [];
  page.on("pageerror", (e) => erros.push(e.message));
  const db = await abrirEstudio(page, { posts: POSTS_LEGADOS });
  await expect(page.getByRole("heading", { name: /Social Studio/ })).toBeVisible({ timeout: 15000 });

  const cardRascunho = page.locator("div.glass-panel.flex-col").filter({ hasText: "Rascunho legado com 3 redes" });
  const cardLegado = page.locator("div.glass-panel.flex-col").filter({ hasText: "Post legado com TikTok e YouTube" });
  await expect(cardRascunho).toBeVisible();
  await expect(cardLegado).toBeVisible();
  await expect(page.getByText(/Pronto para envio|Canal Quark/i)).toHaveCount(0);

  // Editar/reagendar rascunho legado: não reescreve platforms
  await cardRascunho.getByTitle("Editar Post").click();
  await expect(page.getByRole("heading", { name: "Editar Post / Reagendar Horário" })).toBeVisible();
  await page.getByRole("button", { name: "Salvar Alterações" }).click();
  await expect.poll(() => db.patches.length).toBe(1);
  expect(db.patches[0].platforms).toBeUndefined();

  // Publicar Agora no post legado chama apenas publish-now (Instagram no servidor)
  await cardLegado.getByTitle("Publicar Agora").click();
  await expect.poll(() => db.publicados.length).toBe(1);
  expect(db.publicados[0]).toContain("/posts/lote-legado-so-outras/publish-now");
  expect(erros).toEqual([]);
});

test("sem sessão (anon): não consulta tabelas sociais direto no Supabase", async ({ page }) => {
  const db = await abrirEstudio(page, { semSessao: true });
  await page.waitForTimeout(800);
  expect(db.noBanco).toBe(0);
});

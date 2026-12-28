// Páginas de captação (issue #79): medição só com aceite, envio sem resposta e WhatsApp sem dados do formulário.
// Dados inventados; Supabase, Google e Meta são simulados. Não envia nada.
import { test, expect, type Page, type Route } from "@playwright/test";

const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*" };
const json = (route: Route, status: number, body: unknown) => route.fulfill({ status, headers: cors, contentType: "application/json", body: JSON.stringify(body) });
const IDS = { gaId: "G-TESTE0000", metaPixelId: "000000000" };

async function preparar(page: Page, ids: Record<string, string> = IDS) {
  const db = { pedidos: [] as Route[], medicao: [] as string[], responder: true };
  await page.route(/\/\/(?!127\.0\.0\.1|localhost)/, (route) => {
    if (/googletagmanager|facebook|google-analytics/.test(route.request().url())) db.medicao.push(new URL(route.request().url()).host);
    return route.abort();
  });
  await page.route(/\/(rest|auth|storage|functions)\/v1\//, (route) => json(route, 200, []));
  await page.route(/\/rest\/v1\/rpc\/get_public_company/, (route) => json(route, 200, { company_name: "Empresa Exemplo", whatsapp: "82900000000", ...ids }));
  await page.route(/\/rest\/v1\/rpc\/create_(crm|public)_lead/, (route) => {
    if (route.request().method() === "OPTIONS") return json(route, 200, {});
    db.pedidos.push(route);
    if (db.responder) return json(route, 200, {});
  });
  return db;
}

const semRolagemLateral = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
const aviso = (page: Page) => page.getByRole("region", { name: "Aviso de cookies" });
const foto = async (page: Page, nome: string) => process.env.SHOTS && (await page.screenshot({ path: `${process.env.SHOTS}/${nome}.png` }));
const semDados = async (link: ReturnType<Page["getByRole"]>) => {
  const href = decodeURIComponent((await link.getAttribute("href"))!);
  expect(href).toContain("wa.me/5582900000000?text=Olá");
  expect(href).not.toMatch(/Cliente|98888|exemplo\.com/);
};

async function irAteContato(page: Page, rota: "captura" | "anamnese" | "bio") {
  if (rota === "captura") {
    await page.goto("/captura?interesse=solar");
    const nome = page.getByPlaceholder("Seu nome");
    for (let i = 0; i < 6 && !(await nome.isVisible()); i++) {
      const telhado = page.getByRole("button", { name: /Cerâmico/ });
      if (await telhado.isVisible()) await telhado.click();
      else await page.getByRole("button", { name: /Continuar|Ver/ }).first().click();
      await page.waitForTimeout(800);
    }
    await nome.fill("Cliente Exemplo");
    await page.getByLabel("WhatsApp").fill("82 98888-7777");
    await page.getByLabel("E-mail").fill("cliente@exemplo.com");
    return page.getByRole("button", { name: /Quero receber gratuitamente|Enviando/ });
  }
  if (rota === "anamnese") {
    await page.goto("/anamnese?s=solar&nome=Cliente%20Exemplo&tel=82988887777");
    const fim = page.getByRole("button", { name: "Enviar anamnese" });
    for (let i = 0; i < 10 && !(await fim.isVisible()); i++) {
      const imediato = page.getByRole("button", { name: "Imediato" });
      if (await imediato.isVisible()) await imediato.click();
      const valor = page.getByRole("slider", { name: "Valor da conta" });
      if (await valor.isVisible()) await valor.fill("500");
      await page.getByRole("button", { name: /Continuar/ }).click();
      await page.waitForTimeout(600);
    }
    return fim;
  }
  await page.goto("/bio");
  await page.getByRole("button", { name: /^Energia solar/ }).click();
  await page.waitForTimeout(800);
  const nome = page.getByLabel("Seu nome");
  for (let i = 0; i < 8 && !(await nome.isVisible()); i++) {
    for (const grupo of await page.getByRole("group").all()) await grupo.getByRole("button").first().click();
    await page.getByRole("button", { name: "Continuar" }).click();
    await page.waitForTimeout(800);
  }
  await nome.fill("Cliente Exemplo");
  await page.getByLabel("WhatsApp", { exact: true }).fill("82 98888-7777");
  return page.locator('form button[type="submit"]');
}

const FINAL = {
  captura: (p: Page) => p.getByRole("link", { name: "Falar com um especialista agora" }),
  anamnese: (p: Page) => p.getByRole("link", { name: "Falar agora no WhatsApp" }),
  bio: (p: Page) => p.getByRole("link", { name: "Adiantar pelo WhatsApp" }),
};

for (const [largura, altura] of [[390, 844], [1280, 800]]) {
  test.describe(`${largura}px`, () => {
    test.use({ viewport: { width: largura, height: altura } });

    for (const rota of ["captura", "anamnese", "bio"] as const) {
      test(`${rota}: sem resposta em 15s avisa, não repete o pedido e segue quando ele chega`, async ({ page }) => {
        await page.clock.install();
        const db = await preparar(page, {});
        db.responder = false;
        const enviar = await irAteContato(page, rota);
        await enviar.click();
        await expect.poll(() => db.pedidos.length).toBe(1);
        await page.clock.fastForward(16_000);
        const alerta = page.getByRole("alert");
        await expect(alerta).toContainText("o pedido pode já ter chegado");
        await semDados(alerta.getByRole("link", { name: "Falar no WhatsApp" }));
        await expect(enviar).toBeEnabled();
        if (rota !== "anamnese") await expect(page.getByLabel("WhatsApp", { exact: true })).toHaveValue("(82) 98888-7777");
        else await expect(page.getByText("(82) 98888-7777")).toBeVisible();
        expect(await semRolagemLateral(page)).toBe(true);
        // o botão do WhatsApp aparece sem a pessoa rolar e sem nada por cima
        await expect
          .poll(() => alerta.getByRole("link").evaluate((a) => {
            const r = a.getBoundingClientRect();
            return a.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
          }))
          .toBe(true);
        await foto(page, `${rota}-demora-${largura}`);

        await enviar.click(); // tentar de novo espera o mesmo pedido
        await page.clock.fastForward(16_000);
        await expect(alerta).toContainText("o pedido pode já ter chegado");
        expect(db.pedidos.length).toBe(1);

        await json(db.pedidos[0], 200, {});
        await semDados(FINAL[rota](page));
        expect(db.pedidos.length).toBe(1);
        expect(db.medicao).toEqual([]);
      });
    }

    for (const rota of ["captura", "anamnese", "bio"] as const) {
      test(`${rota}: medição só depois do aceite`, async ({ page }) => {
        const db = await preparar(page);
        await page.goto(`/${rota}`);
        await expect(aviso(page)).toBeInViewport({ ratio: 1 });
        await page.waitForTimeout(500);
        expect(db.medicao).toEqual([]);
        expect(await semRolagemLateral(page)).toBe(true);
        await foto(page, `${rota}-aviso-${largura}`);

        await aviso(page).getByRole("button", { name: "Recusar" }).click();
        await page.reload();
        await page.waitForTimeout(1000);
        await expect(aviso(page)).toHaveCount(0);
        expect(db.medicao).toEqual([]);

        await page.getByRole("button", { name: "Preferências de cookies" }).click();
        await aviso(page).getByRole("button", { name: "Aceitar" }).click();
        await expect.poll(() => [...new Set(db.medicao)].sort()).toEqual(["connect.facebook.net", "www.googletagmanager.com"]);
      });
    }

    test("sem ID cadastrado nada aparece nem carrega", async ({ page }) => {
      const db = await preparar(page, { gaId: "", metaPixelId: "" });
      for (const rota of ["captura", "anamnese", "bio"]) {
        await page.goto(`/${rota}`);
        await page.waitForTimeout(1000);
        await expect(aviso(page)).toHaveCount(0);
        await expect(page.getByRole("button", { name: "Preferências de cookies" })).toHaveCount(0);
      }
      expect(db.medicao).toEqual([]);
    });

    test("nome e telefone saem do endereço da anamnese antes da medição", async ({ page }) => {
      await preparar(page);
      await page.addInitScript(() => localStorage.setItem("quark_cookie_consent", "accepted"));
      await page.goto("/anamnese?s=solar&nome=Cliente%20Exemplo&tel=82988887777");
      await expect.poll(() => page.url()).not.toContain("nome=");
      expect(page.url()).not.toContain("tel=");
      expect(page.url()).toContain("s=solar");
    });
  });
}

// issue #83
for (const [largura, altura] of [[390, 844], [1280, 800]]) {
  test.describe(`preferências e correção ${largura}px`, () => {
    test.use({ viewport: { width: largura, height: altura } });

    test("mudar a escolha não apaga o digitado; recusar para os envios e apaga os cookies", async ({ page }) => {
      const db = await preparar(page);
      const enviar = await irAteContato(page, "captura");
      await aviso(page).getByRole("button", { name: "Aceitar" }).click();
      await expect.poll(() => db.medicao.length).toBeGreaterThan(0);
      await page.evaluate(() => { document.cookie = "_ga=1; path=/"; document.cookie = "_fbp=1; path=/"; });

      await page.getByRole("button", { name: "Preferências de cookies" }).click();
      await expect(aviso(page)).toBeInViewport({ ratio: 1 });
      await foto(page, `preferencias-${largura}`);
      await aviso(page).getByRole("button", { name: "Recusar" }).click();
      await expect(aviso(page)).toHaveCount(0);
      await expect(page.getByPlaceholder("Seu nome")).toHaveValue("Cliente Exemplo");
      await expect(page.getByLabel("E-mail")).toHaveValue("cliente@exemplo.com");
      expect(await page.evaluate(() => document.cookie)).not.toMatch(/_ga|_fbp/);

      await enviar.click();
      await expect(FINAL.captura(page)).toBeVisible();
      const eventos = await page.evaluate((id) => {
        const w = window as any;
        return { desligado: w[`ga-disable-${id}`], ga: JSON.stringify((w.dataLayer ?? []).map((a: any) => Array.from(a))), meta: JSON.stringify((w.fbq?.queue ?? []).map((a: any) => Array.from(a))) };
      }, IDS.gaId);
      expect(eventos.desligado).toBe(true);
      expect(eventos.ga).not.toContain("generate_lead");
      expect(eventos.meta).not.toContain("Lead");
      expect(eventos.meta).toContain('["consent","revoke"]');
    });

    for (const rota of ["captura", "bio"] as const) {
      test(`${rota}: correção depois de envio sem resposta não é confirmada como enviada`, async ({ page }) => {
        await page.clock.install();
        const db = await preparar(page, {});
        db.responder = false;
        const enviar = await irAteContato(page, rota);
        await enviar.click();
        await expect.poll(() => db.pedidos.length).toBe(1);
        await page.clock.fastForward(16_000);
        const nome = rota === "captura" ? page.getByPlaceholder("Seu nome") : page.getByLabel("Seu nome");
        await nome.fill("Cliente Corrigido");
        await enviar.click();
        await json(db.pedidos[0], 200, { duplicate: false, created: true });
        const alerta = page.getByRole("alert");
        await expect(alerta).toContainText("a correção não foi enviada");
        await expect(FINAL[rota](page)).toHaveCount(0);
        await expect(nome).toHaveValue("Cliente Corrigido");
        await semDados(alerta.getByRole("link", { name: "Falar no WhatsApp" }));
        await foto(page, `${rota}-correcao-${largura}`);

        // reenviar: o banco reconhece o mesmo contato e não grava a correção
        await enviar.click();
        await expect.poll(() => db.pedidos.length).toBe(2);
        await json(db.pedidos[1], 200, { duplicate: true });
        await expect(alerta).toContainText("a correção não foi enviada");
        await expect(FINAL[rota](page)).toHaveCount(0);
      });
    }

    for (const rota of ["captura", "anamnese", "bio"] as const) {
      test(`${rota}: contato que já existia, correção não é confirmada nem no segundo toque`, async ({ page }) => {
        await page.clock.install();
        const db = await preparar(page, {});
        db.responder = false;
        const enviar = await irAteContato(page, rota);
        await enviar.click();
        await expect.poll(() => db.pedidos.length).toBe(1);
        await page.clock.fastForward(16_000);
        if (rota === "anamnese") {
          await page.getByRole("button", { name: /Contato/ }).click();
          await page.getByPlaceholder("Seu nome").fill("Cliente Corrigido");
          for (let i = 0; i < 8 && !(await enviar.isVisible()); i++) {
            await page.getByRole("button", { name: /Continuar/ }).click();
            await page.clock.runFor(600);
          }
        } else await page.getByLabel(rota === "bio" ? "Seu nome" : "Nome", { exact: true }).fill("Cliente Corrigido");
        await enviar.click();
        await json(db.pedidos[0], 200, { duplicate: true });
        const alerta = page.getByRole("alert");
        await expect(alerta).toContainText("a correção não foi enviada");

        for (const tentativa of [2, 3]) {
          await enviar.click();
          await expect.poll(() => db.pedidos.length).toBe(tentativa);
          const resposta = page.waitForResponse(/create_crm_lead/);
          await json(db.pedidos[tentativa - 1], 200, { duplicate: true });
          await resposta;
          await expect(enviar).toBeEnabled();
          await expect(alerta).toContainText("a correção não foi enviada");
          await expect(FINAL[rota](page)).toHaveCount(0);
        }
      });
    }

    test("da bio para a anamnese os dados não vão no endereço; link antigo continua", async ({ page }) => {
      await preparar(page, {});
      const enviar = await irAteContato(page, "bio");
      await enviar.click();
      const link = page.getByRole("link", { name: "Responder anamnese completa" });
      await expect(link).toHaveAttribute("href", "/anamnese?s=solar");
      const enderecos: string[] = [];
      page.on("request", (r) => r.isNavigationRequest() && enderecos.push(r.url()));
      await link.click();
      const conferir = async () => {
        await page.getByRole("button", { name: /Continuar/ }).click();
        await expect(page.getByPlaceholder("Seu nome")).toHaveValue("Cliente Exemplo");
        await expect(page.getByLabel(/WhatsApp/)).toHaveValue("(82) 98888-7777");
      };
      await conferir();
      expect(enderecos.join(" ")).not.toMatch(/Cliente|98888/);
      expect(await page.evaluate(() => sessionStorage.getItem("quark_prefill"))).toBeNull();

      await page.goto("/anamnese?s=solar&nome=Cliente%20Exemplo&tel=82988887777");
      await conferir();
    });
  });
}

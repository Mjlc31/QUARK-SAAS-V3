// Envio público que falha mostra o WhatsApp e mantém o preenchido; telefone com +55 chega completo (issue #74).
// Dados inventados; todo o Supabase é respondido em memória. Não envia nada.
import { test, expect, type Page, type Route } from "@playwright/test";

const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*" };
const json = (route: Route, status: number, body: unknown) => route.fulfill({ status, headers: cors, contentType: "application/json", body: JSON.stringify(body) });

async function abrir(page: Page, rota: string) {
  const db = { falha: true, envios: [] as any[] };
  await page.route(/\/\/(?!127\.0\.0\.1|localhost)/, (route) => route.abort());
  await page.route(/\/(rest|auth|storage|functions)\/v1\//, (route) => json(route, 200, []));
  await page.route(/\/rest\/v1\/rpc\/get_public_company/, (route) => json(route, 200, { company_name: "Empresa Exemplo", whatsapp: "82900000000" }));
  await page.route(/\/rest\/v1\/rpc\/create_(crm|public)_lead/, (route) => {
    if (route.request().method() === "OPTIONS") return json(route, 200, {});
    if (db.falha) return json(route, 500, { message: "boom" });
    db.envios.push(route.request().postDataJSON().p);
    return json(route, 200, {});
  });
  await page.goto(rota);
  return db;
}

const semRolagemLateral = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
const whats = (page: Page) => page.getByRole("alert").getByRole("link", { name: "Falar no WhatsApp" });

async function conferir(page: Page, db: { falha: boolean; envios: any[] }, enviar: () => Promise<void>, campo: ReturnType<Page["getByLabel"]>, largura: number) {
  await enviar();
  await expect(whats(page)).toBeVisible();
  await expect(whats(page)).toHaveAttribute("href", /wa\.me\/5582900000000\?text=Ol/);
  expect(decodeURIComponent((await whats(page).getAttribute("href"))!)).not.toContain("Cliente");
  await expect(campo).toHaveValue("(82) 98888-7777");
  expect(await semRolagemLateral(page)).toBe(true);
  await page.getByRole("alert").scrollIntoViewIfNeeded();
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${new URL(page.url()).pathname.slice(1)}-${largura}.png` });
  db.falha = false;
  await enviar();
  await expect.poll(() => db.envios.length).toBe(1);
  expect(db.envios[0].phone.replace(/\D/g, "")).toBe("82988887777");
}

for (const [largura, altura] of [[390, 844], [1280, 800]]) {
  test.describe(`${largura}px`, () => {
    test.use({ viewport: { width: largura, height: altura } });

    test("simulador", async ({ page }) => {
      const db = await abrir(page, "/captura?interesse=solar");
      const nome = page.getByPlaceholder("Seu nome");
      for (let i = 0; i < 6 && !(await nome.isVisible()); i++) {
        const telhado = page.getByRole("button", { name: /Cerâmico/ });
        if (await telhado.isVisible()) await telhado.click();
        else await page.getByRole("button", { name: /Continuar|Ver/ }).first().click();
        await page.waitForTimeout(800);
      }
      await nome.fill("Cliente Exemplo");
      const fone = page.getByLabel("WhatsApp");
      await fone.fill("82 98888");
      await page.getByLabel("E-mail").fill("cliente@exemplo.com");
      const enviar = () => page.getByRole("button", { name: "Quero receber gratuitamente" }).click();
      await enviar();
      await expect(page.getByRole("alert")).toContainText("Confira o WhatsApp");
      await fone.fill("+55 82 98888-7777");
      await conferir(page, db, enviar, fone, largura);
    });

    test("anamnese", async ({ page }) => {
      const db = await abrir(page, "/anamnese?s=solar&nome=Cliente%20Exemplo&tel=%2B55%2082%2098888-7777");
      const fim = page.getByRole("button", { name: "Enviar anamnese" });
      for (let i = 0; i < 10 && !(await fim.isVisible()); i++) {
        const imediato = page.getByRole("button", { name: "Imediato" });
        if (await imediato.isVisible()) await imediato.click();
        const valor = page.getByRole("slider", { name: "Valor da conta" });
        if (await valor.isVisible()) await valor.fill("500");
        await page.getByRole("button", { name: /Continuar/ }).click();
        await page.waitForTimeout(600);
      }
      await fim.click();
      await expect(whats(page)).toBeVisible();
      await expect(page.getByText("(82) 98888-7777")).toBeVisible(); // revisão continua preenchida
      expect(await semRolagemLateral(page)).toBe(true);
      db.falha = false;
      await fim.click();
      await expect.poll(() => db.envios.length).toBe(1);
      expect(db.envios[0].phone.replace(/\D/g, "")).toBe("82988887777");
    });

    test("bio", async ({ page }) => {
      const db = await abrir(page, "/bio");
      await page.getByRole("button", { name: /^Energia solar/ }).click();
      await page.waitForTimeout(800);
      const nome = page.getByLabel("Seu nome");
      for (let i = 0; i < 8 && !(await nome.isVisible()); i++) {
        for (const grupo of await page.getByRole("group").all()) await grupo.getByRole("button").first().click();
        await page.getByRole("button", { name: "Continuar" }).click();
        await page.waitForTimeout(800);
      }
      await nome.fill("Cliente Exemplo");
      const fone = page.getByLabel("WhatsApp", { exact: true });
      await fone.fill("+55 82 98888-7777");
      await conferir(page, db, () => page.getByRole("button", { name: "Quero meu atendimento" }).click(), fone, largura);
    });
  });
}

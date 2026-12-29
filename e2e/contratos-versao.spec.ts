// Contratos: só a versão mais nova vale, envio confirmado, erros visíveis (issue #45).
// Dados inventados; Supabase e /api/contratos respondidos em memória. Não toca o banco.
import { test, expect, type Page, type Route } from "@playwright/test";
import { resumirVersoes } from "../src/lib/contractVersions";

const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*" };
const json = (route: Route, status: number, body: unknown) => route.fulfill({ status, headers: cors, contentType: "application/json", body: JSON.stringify(body) });

const versao = (version: number, status: string, document_id: string | null = null) => ({
  id: `c${version}`, proposal_id: "p1", version, status, document_id, created_at: `2026-12-0${version}T12:00:00Z`, created_by: null,
  docx_path: "a.docx", pdf_path: null, cliente: "Cliente Exemplo", doc: "111.444.777-35", kwp: "16,33", valor: "33867", warnings: [],
});

const DADOS = {
  cliente: { nome: "Cliente Exemplo", documento: "11144477735", genero: "f", endereco: { logradouro: "Rua Exemplo", numero: "1", complemento: "", cep: "57000000", bairro: "Centro", cidade: "Maceió", uf: "AL" } },
  sistema: { qtd_modulos: 23, potencia_modulo_wp: 710, qtd_inversores: 1, inversor_marca: "Marca", inversor_potencia_kw: 15 },
  tipo_estrutura: "Telhado", valor_total: 33867, pagamentos: [{ tipo: "pix", valor: 33867 }], fornecedora: "TESTE",
  garantia_modulo_anos: 12, garantia_linear_anos: 25, garantia_eficiencia: 80, garantia_inversor_anos: 10, garantia_estrutura_anos: 5, data_assinatura: "2026-12-28",
};

type Opts = { rows?: ReturnType<typeof versao>[]; signers?: "ok" | "error"; leads?: "ok" | "error"; proposals?: "ok" | "error"; gerar?: number };

async function abrir(page: Page, opts: Opts = {}) {
  const db = { rows: opts.rows ?? [versao(2, "gerado"), versao(1, "enviado_assinatura", "d1")], envios: 0, geracoes: 0, previa: 200, dados: DADOS as unknown, escritasLeads: 0, falhas: { leads: opts.leads, signers: opts.signers } };
  await page.addInitScript(() => {
    if (sessionStorage.getItem("seeded")) return;
    sessionStorage.setItem("seeded", "1");
    const user = { id: "11111111-1111-4111-8111-111111111111", email: "vendedor@exemplo.com", aud: "authenticated", app_metadata: {}, user_metadata: { name: "Vendedor Exemplo" }, created_at: "2026-01-01T00:00:00Z" };
    localStorage.setItem("quark-auth-token", JSON.stringify({ access_token: "x.y.z", refresh_token: "r", token_type: "bearer", expires_in: 3600, expires_at: 4102444800, user }));
    localStorage.setItem("quark_cache_epoch", "v4.2-clean-crm-20261101");
    localStorage.setItem("quark_leads", JSON.stringify([{ id: "velho", name: "Cache Fantasma" }]));
  });
  await page.route(/\/(rest|auth|storage|functions)\/v1\//, (route) => json(route, 200, []));
  // a renovação do token funciona, mas o servidor segue recusando: é o caso em que a tela precisa do botão
  await page.route(/\/auth\/v1\/token/, (route) => json(route, 200, { access_token: "x.y.w", refresh_token: "r2", token_type: "bearer", expires_in: 3600, expires_at: 4102444800, user: { id: "11111111-1111-4111-8111-111111111111", email: "vendedor@exemplo.com", aud: "authenticated", app_metadata: {}, user_metadata: {} } }));
  await page.route(/\/rest\/v1\/generated_contracts/, (route) => json(route, 200, db.rows));
  await page.route(/\/rest\/v1\/proposals/, (route) =>
    opts.proposals === "error" ? json(route, 500, { message: "boom" }) : json(route, 200, [{ id: "p1", number: 7, status: "aceita", final_price: 33867, power_kwp: 16.33, opportunity_id: null, lead_id: "l1" }]));
  await page.route(/\/rest\/v1\/leads/, (route) => {
    if (route.request().method() === "POST") db.escritasLeads++;
    return db.falhas.leads === "error" ? json(route, 500, { message: "boom" }) : json(route, 200, [{ id: "l1", name: "Cliente Do Banco", deleted_at: null }]);
  });
  await page.route(/\/rest\/v1\/document_signers/, (route) =>
    db.falhas.signers === "error" ? json(route, 500, { message: "boom" }) : json(route, 200, [{ document_id: "d1", token: "tok-v1", role: "contratante", name: "Cliente Exemplo" }]));
  await page.route(/\/api\/contratos\//, async (route) => {
    const url = route.request().url();
    if (url.includes("/enviar-assinatura")) {
      db.envios++;
      await new Promise((r) => setTimeout(r, 500));
      db.rows = [versao(2, "enviado_assinatura", "d2"), versao(1, "enviado_assinatura", "d1")];
      return json(route, 200, { sign_token: "tok-v2" });
    }
    if (url.endsWith("/preview-dados")) return json(route, 200, { dados: db.dados, salvo: { id: db.rows.find((v) => v.status !== "rascunho")?.id, dados: DADOS }, versoes: db.rows, avisos: [] });
    if (url.endsWith("/previa")) return json(route, db.previa, { campos: { condicao_pagamento: "à vista" }, avisos: [] });
    if (url.endsWith("/gerar")) {
      db.geracoes++;
      if (opts.gerar) return json(route, opts.gerar, { error: "Não autenticado" });
      return json(route, 201, { contrato: versao(3, "gerado"), avisos: [] });
    }
    return json(route, 200, { blocos: [{ t: "p", text: "Texto do contrato de teste" }] });
  });
  await page.goto("/contratos");
  return db;
}

const semRolagemLateral = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
const menores = (page: Page, seletor: string) =>
  page.locator(seletor).evaluateAll((els) => els.filter((e) => e.getClientRects().length && e.getBoundingClientRect().height < 43.5).map((e) => e.textContent || e.getAttribute("aria-label")));

test("regra das versões: assinada vale; senão a mais nova gerada", () => {
  const r = resumirVersoes([versao(1, "enviado_assinatura", "d1"), versao(2, "gerado"), versao(3, "rascunho")]);
  expect([r.atual.id, r.enviavel?.id, r.substituidas.map((v) => v.id)]).toEqual(["c2", "c2", ["c1"]]);
  const s = resumirVersoes([versao(1, "assinado", "d1"), versao(2, "gerado")]);
  expect([s.atual.id, s.enviavel, s.substituidas]).toEqual(["c1", null, []]);
});

test("versão substituída não oferece link; envio pede confirmação e sai uma vez só", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  const db = await abrir(page);
  const card = page.getByTestId("contrato");
  await expect(card.getByTestId("substituida")).toContainText("v1 foi enviada e substituída");
  await expect(card.getByRole("button", { name: "WhatsApp" })).toHaveCount(0);
  // ações numa linha
  const ys = await Promise.all(["Ver", "Editar", "DOCX", "Enviar para assinatura"].map(async (n) => (await card.getByRole("button", { name: n, exact: true }).boundingBox())!.y));
  expect(new Set(ys.map(Math.round)).size).toBe(1);
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/1280.png` });

  await card.getByRole("button", { name: "Enviar para assinatura" }).click();
  const resumo = page.getByTestId("resumo-envio");
  for (const t of ["Cliente Exemplo", "33.867,00", "16,33 kWp", "versão 2"]) await expect(resumo).toContainText(t);
  expect(db.envios).toBe(0);
  await page.getByTestId("confirmar-envio").dblclick();
  await expect(page.getByTestId("confirmar-envio")).toBeDisabled();
  await expect(resumo).toHaveCount(0);
  expect(db.envios).toBe(1);
});

test("390px: sem rolagem lateral e alvos de 44px", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await abrir(page);
  await expect(page.getByTestId("contrato")).toBeVisible();
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/390.png`, fullPage: true });
  expect(await semRolagemLateral(page)).toBe(true);
  expect(await menores(page, "[data-testid=contrato] button, [role=tablist] button, [data-testid=novo-contrato]")).toEqual([]);
  await page.getByRole("button", { name: "Enviar para assinatura" }).click();
  expect(await menores(page, "[role=dialog] button")).toEqual([]);
  await page.getByRole("button", { name: "Revisar contrato" }).click();
  await expect(page.getByText("Texto do contrato de teste")).toBeVisible();
  expect(await menores(page, "[role=dialog] button")).toEqual([]);
  await page.getByRole("button", { name: "Fechar" }).click();
  await page.getByRole("button", { name: "Editar", exact: true }).click();
  await expect(page.getByLabel("CPF", { exact: true })).toBeVisible();
  expect(await menores(page, "[role=dialog] button:not([role=switch])")).toEqual([]);
  expect(await semRolagemLateral(page)).toBe(true);
});

test("fechar com alteração pergunta; aviso antes de cancelar o link enviado", async ({ page }) => {
  const db = await abrir(page, { rows: [versao(1, "enviado_assinatura", "d1")] });
  await page.getByRole("button", { name: "Editar", exact: true }).click();
  const nome = page.getByLabel("Nome completo / razão social");
  await nome.fill("Nome Alterado Teste");
  const pergunta = page.getByRole("dialog", { name: "Descartar alterações?" });

  await page.keyboard.press("Escape");
  await expect(pergunta).toBeVisible();
  await page.keyboard.press("Escape"); // fecha só a pergunta
  await expect(pergunta).toHaveCount(0);
  await expect(nome).toHaveValue("Nome Alterado Teste");
  await page.mouse.click(10, 10); // toque fora
  await expect(pergunta).toBeVisible();
  await page.getByRole("button", { name: "Continuar editando" }).click();
  await page.getByRole("button", { name: "Fechar" }).last().click();
  await expect(pergunta).toBeVisible();
  await page.getByRole("button", { name: "Continuar editando" }).click();

  // descartar fecha os dois modais e a página volta a rolar
  await page.getByRole("button", { name: "Fechar" }).last().click();
  await page.getByRole("button", { name: "Descartar" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(await page.evaluate(() => document.body.style.overflow)).toBe("");
  await page.getByRole("button", { name: "Editar", exact: true }).click();
  await expect(nome).toHaveValue("Cliente Exemplo");

  await page.getByTestId("gerar-contrato").click();
  await expect(page.getByRole("dialog", { name: "Cancelar o link enviado?" })).toBeVisible();
  expect(db.geracoes).toBe(0);
  await page.getByTestId("confirmar-nova-versao").click();
  await expect.poll(() => db.geracoes).toBe(1);
});

test("sessão expirada: botão para entrar de novo, sem perder o digitado", async ({ page }) => {
  await abrir(page, { rows: [versao(1, "gerado")], gerar: 401 });
  await page.getByRole("button", { name: "Editar", exact: true }).click();
  await page.getByLabel("Nome completo / razão social").fill("Digitado Antes De Expirar");
  await page.getByTestId("gerar-contrato").click();
  await page.getByRole("button", { name: "Entrar de novo" }).click();
  await expect(page.locator('input[type="password"]')).toBeVisible();
  // volta a entrar (aqui: recoloca a sessão e recarrega a mesma página)
  await page.evaluate(() => sessionStorage.removeItem("seeded"));
  await page.reload();
  await expect(page.getByLabel("Nome completo / razão social")).toHaveValue("Digitado Antes De Expirar");
});

test("rascunho mais novo não muda os dados da confirmação", async ({ page }) => {
  const db = await abrir(page, { rows: [versao(3, "rascunho"), versao(2, "gerado")] });
  db.dados = { ...DADOS, valor_total: 99999, pagamentos: [{ tipo: "pix", valor: 99999 }] };
  await page.getByRole("button", { name: "Editar", exact: true }).click();
  await page.getByTestId("versao").filter({ hasText: "v2" }).getByRole("button", { name: "Enviar para assinatura" }).click();
  await expect(page.getByTestId("resumo-envio")).toContainText("33.867,00");
  await expect(page.getByTestId("resumo-envio")).not.toContainText("99.999");
});

test("390px: sessão que expira deixa o botão à vista; interruptor com 44px", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const db = await abrir(page, { rows: [versao(1, "gerado")], gerar: 401 });
  db.dados = { ...DADOS, pagamentos: [{ tipo: "cartao", valor: 33867, parcelas: 2, juros: false }] };
  await page.getByRole("button", { name: "Editar", exact: true }).click();
  const interruptor = page.getByRole("switch");
  expect((await interruptor.locator("xpath=..").boundingBox())!.height).toBeGreaterThanOrEqual(43.5);
  // fim do formulário, onde o aviso no topo ficaria fora da tela
  await page.getByLabel("Data de assinatura").evaluate((e) => e.closest("details")!.setAttribute("open", ""));
  await page.getByLabel("Data de assinatura").fill("2026-12-29");
  await page.getByTestId("gerar-contrato").click();
  await expect(page.getByRole("button", { name: "Entrar de novo" })).toBeInViewport();
  // expira enquanto digita (a prévia responde 401)
  db.previa = 401;
  await page.getByLabel("Nome completo / razão social").fill("Outro Nome Teste");
  await expect(page.getByRole("button", { name: "Entrar de novo" })).toBeInViewport();
});

test("erro nas assinaturas: assinado continua assinado, sem linhas em branco", async ({ page }) => {
  await abrir(page, { rows: [versao(2, "gerado"), versao(1, "assinado", "d1")], signers: "error" });
  const card = page.getByTestId("contrato");
  await expect(card).toContainText("Assinado (v1)");
  await expect(card.getByRole("button", { name: "Enviar para assinatura" })).toHaveCount(0);
  await card.getByRole("button", { name: "Ver", exact: true }).click();
  await expect(page.getByText("Não foi possível conferir as assinaturas").first()).toBeVisible();
  await expect(page.getByText("Texto do contrato de teste")).toBeVisible();
  await expect(page.getByRole("dialog").getByText("aguardando assinatura")).toHaveCount(0);
});

test("seletor: erro mostra tentar de novo, sem cópia do navegador nem gravação", async ({ page }) => {
  const db = await abrir(page, { rows: [], leads: "error" });
  await page.getByTestId("novo-contrato").click();
  const dialogo = page.getByRole("dialog", { name: "Novo contrato" });
  await expect(dialogo.getByRole("button", { name: "Tentar de novo" })).toBeVisible();
  await expect(dialogo.getByTestId("cliente-crm")).toHaveCount(0);
  await expect(dialogo).not.toContainText("Cache Fantasma");
  db.falhas.leads = "ok";
  await dialogo.getByRole("button", { name: "Tentar de novo" }).click();
  await expect(dialogo.getByTestId("cliente-crm")).toContainText("Cliente Do Banco");
});

test("link público de versão substituída avisa que há versão nova", async ({ page }) => {
  await page.route(/\/rest\/v1\/rpc\/get_public_document/, (route) => json(route, 200, { cancelled: true, superseded: true, company: { company_name: "Quark Teste" } }));
  await page.goto("/assinar/tok-antigo");
  await expect(page.getByRole("heading", { name: "Há uma versão nova deste contrato" })).toBeVisible();
  await expect(page.locator("canvas")).toHaveCount(0);
});

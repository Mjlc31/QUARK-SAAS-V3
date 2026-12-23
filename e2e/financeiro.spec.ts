// Financeiro: nada aparece como salvo ou excluído sem confirmação do banco (issue #31).
// Todo o Supabase é interceptado e respondido em memória. Não toca o banco.
import { test, expect, type Page, type Route } from "@playwright/test";

type Row = { id: string; description: string; type: string; category: string; amount: number; date: string; note: string | null; attachment_url: string | null; deleted_at?: string | null };
// refuse = o banco recusa; lost = grava, mas a resposta se perde; hang = nunca responde
type Mode = "ok" | "refuse" | "lost" | "hang";

const VENDA: Row = { id: "venda-1", description: "Venda Exemplo", type: "receita", category: "instalacao_residencial", amount: 1000, date: "2026-12-05", note: null, attachment_url: null };
const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*" };
const json = (route: Route, status: number, body: unknown) => route.fulfill({ status, headers: cors, contentType: "application/json", body: JSON.stringify(body) });

async function abrirFinanceiro(page: Page) {
  const db = { rows: [{ ...VENDA }] as Row[], uploads: [] as string[], posts: 0, read: "ok" as Mode, write: "ok" as Mode, upload: "ok" as Mode };
  const ativos = () => db.rows.filter((r) => !r.deleted_at);

  await page.clock.setFixedTime(new Date("2026-12-15T15:00:00Z"));
  await page.addInitScript(() => {
    const user = { id: "11111111-1111-4111-8111-111111111111", email: "vendedor@exemplo.com", aud: "authenticated", app_metadata: {}, user_metadata: { name: "Vendedor Exemplo" }, created_at: "2026-01-01T00:00:00Z" };
    localStorage.setItem("quark-auth-token", JSON.stringify({ access_token: "x.y.z", refresh_token: "r", token_type: "bearer", expires_in: 3600, expires_at: 4102444800, user }));
    // Cópia local de versões antigas: não pode aparecer como dado atual
    localStorage.setItem("quark_financial_transactions", JSON.stringify([{ id: "velho", description: "Dado velho do cache", type: "receita", category: "outros_receita", amount: 999, date: "2026-12-01" }]));
  });
  await page.route(/\/(rest|auth|storage|functions)\/v1\//, (route) => json(route, 200, []));
  await page.route(/\/storage\/v1\/object\/attachments\//, (route) => {
    if (db.upload !== "ok") return json(route, 400, { statusCode: "415", error: "invalid_mime_type", message: "mime type not supported" });
    db.uploads.push(new URL(route.request().url()).pathname.split("/attachments/")[1]);
    return json(route, 200, { Key: "ok", Id: "1" });
  });
  await page.route(/\/rest\/v1\/rpc\/get_financial_dre_summary/, (route) => {
    const soma = (type: string, category?: string) => ativos().filter((r) => r.type === type && (!category || r.category === category)).reduce((a, r) => a + r.amount, 0);
    return json(route, 200, {
      receita_bruta: soma("receita"), rec_residencial: soma("receita"), cpv_equipamentos: soma("custo"), cpv_mao_obra: 0, cpv_frete: 0, cpv_outros: 0,
      desp_salarios: 0, desp_marketing: 0, desp_aluguel: 0, desp_combustivel: 0, desp_software: 0, desp_outras: 0, impostos: 0,
    });
  });
  await page.route(/\/rest\/v1\/financial_transactions/, (route) => {
    const req = route.request();
    const mode = req.method() === "GET" ? db.read : db.write;
    if (mode === "hang") return; // o app desiste sozinho
    if (mode === "refuse" && req.method() !== "PATCH") return json(route, 400, { code: "23514", message: "violates check constraint" });
    if (mode === "refuse") return json(route, 406, { code: "PGRST116", message: "0 rows" }); // sem permissão, o PATCH atinge zero linhas
    if (req.method() === "GET") return json(route, 200, ativos());
    if (req.method() === "PATCH") {
      const row = db.rows.find((r) => `eq.${r.id}` === new URL(req.url()).searchParams.get("id"))!;
      row.deleted_at = req.postDataJSON().deleted_at;
      return json(route, 200, { id: row.id });
    }
    db.posts++;
    const row = req.postDataJSON() as Row;
    db.rows = [...db.rows.filter((r) => r.id !== row.id), row];
    return mode === "lost" ? route.abort() : json(route, 201, row);
  });

  await page.goto("/financeiro", { waitUntil: "domcontentloaded" });
  return db;
}

const abrirLista = (page: Page) => page.getByRole("button", { name: "Lançamentos", exact: true }).click();
const abrirForm = (page: Page) => page.getByRole("button", { name: "Lançamento Rápido" }).click();
const descricao = (page: Page) => page.getByPlaceholder("Ex: Almoço Cliente ou Venda João");
const salvar = (page: Page) => page.getByRole("button", { name: "Salvar Lançamento" });
const alerta = (page: Page) => page.getByRole("alert");
async function preencher(page: Page, nome: string, valor: string) {
  await descricao(page).fill(nome);
  await page.getByPlaceholder("0,00").fill(valor);
}

for (const width of [390, 1280]) {
  test(`banco recusa: avisa, mantém o formulário e não lança nada (${width}px)`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    const db = await abrirFinanceiro(page);
    await abrirLista(page);
    await expect(page.getByText("1.000,00 entrada")).toBeVisible();
    db.write = "refuse";
    await abrirForm(page);
    await preencher(page, "Venda Recusada", "500");
    await salvar(page).click();

    await expect(alerta(page)).toContainText("O banco recusou");
    await expect(alerta(page)).toBeInViewport({ ratio: 1 });
    await page.screenshot({ path: `e2e/.results/financeiro-${width}.png` });
    await expect(descricao(page)).toHaveValue("Venda Recusada");
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    await page.getByRole("button", { name: "Cancelar" }).click();
    await expect(page.getByText("Venda Recusada")).toHaveCount(0);
    await expect(page.getByText("1.000,00 entrada")).toBeVisible();
  });
}

test("resposta perdida: tentar de novo não duplica, e os totais acompanham", async ({ page }) => {
  const db = await abrirFinanceiro(page);
  await abrirLista(page);
  db.write = "lost";
  await abrirForm(page);
  await preencher(page, "Venda Sem Resposta", "500");
  await salvar(page).click();
  await expect(alerta(page)).toContainText("O banco não respondeu");

  db.write = "ok";
  await salvar(page).dblclick();
  await expect(descricao(page)).toHaveCount(0);
  await expect(page.getByText("Venda Sem Resposta")).toHaveCount(1);
  await expect(page.getByText("1.500,00 entrada")).toBeVisible();
  expect(db.rows).toHaveLength(2);
});

test("resposta perdida e cancelamento: o próximo lançamento não sobrescreve o anterior", async ({ page }) => {
  const db = await abrirFinanceiro(page);
  await abrirLista(page);
  db.write = "lost";
  await abrirForm(page);
  await preencher(page, "Primeira Venda", "500");
  await salvar(page).click();
  await expect(alerta(page)).toBeVisible();
  await page.getByRole("button", { name: "Cancelar" }).click();
  await abrirLista(page);
  await expect(page.getByText("Primeira Venda")).toHaveCount(1); // relido do banco

  db.write = "ok";
  await abrirForm(page);
  await expect(descricao(page)).toHaveValue("");
  await preencher(page, "Segunda Venda", "200");
  await salvar(page).click();
  await expect(page.getByText("Segunda Venda")).toHaveCount(1);
  await expect(page.getByText("Primeira Venda")).toHaveCount(1);
  expect(db.rows).toHaveLength(3);
});

test("comprovante recusado: não salva a saída sem anexo; aceito, grava o caminho", async ({ page }) => {
  const db = await abrirFinanceiro(page);
  await abrirLista(page);
  await abrirForm(page);
  await page.getByRole("button", { name: "Custo", exact: false }).last().click();
  await preencher(page, "Kit Exemplo", "300");
  await salvar(page).click();
  await expect(alerta(page)).toContainText("obrigatório anexar");

  db.upload = "refuse";
  await page.locator('input[type="file"]').setInputFiles({ name: "nota.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4") });
  await salvar(page).click();
  await expect(alerta(page)).toContainText("Não foi possível enviar o comprovante");
  expect(db.posts).toBe(0);

  db.upload = "ok";
  await salvar(page).click();
  await expect(page.getByText("Kit Exemplo")).toHaveCount(1);
  expect(db.rows.at(-1)!.attachment_url).toBe(db.uploads[0]);
  expect(db.uploads[0]).toMatch(/^financial\/\d+\.pdf$/);
});

test("exclusão: recusada ou sem resposta, o item fica; confirmada, some da lista e dos totais", async ({ page }) => {
  const db = await abrirFinanceiro(page);
  await abrirLista(page);
  const item = page.getByText("Venda Exemplo");
  await item.hover();
  const excluir = page.getByRole("button", { name: "Excluir lançamento" });

  db.write = "refuse";
  await excluir.click();
  await expect(page.getByText("O banco recusou a operação")).toBeVisible();
  await expect(item).toBeVisible();

  db.write = "hang";
  await excluir.click();
  await expect(excluir).toBeDisabled();
  await expect(page.getByText("O banco não respondeu")).toBeVisible({ timeout: 12_000 });
  await expect(item).toBeVisible();

  db.write = "ok";
  await excluir.click();
  await expect(item).toHaveCount(0);
  await expect(page.getByText(/R\$\s0,00 entrada/)).toBeVisible();
});

test("falha de leitura: esconde os valores, não usa a cópia local e permite tentar de novo", async ({ page }) => {
  const db = await abrirFinanceiro(page);
  await expect(page.getByText("Receita Bruta").first()).toBeVisible();

  db.read = "refuse";
  await page.reload();
  await expect(alerta(page)).toContainText("Não foi possível carregar os lançamentos de 2026");
  await expect(page.getByText("Receita Bruta")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Relatório PDF" })).toBeDisabled();

  db.read = "ok";
  await page.getByRole("button", { name: "Tentar de novo" }).click();
  await abrirLista(page);
  await expect(page.getByText("Venda Exemplo")).toHaveCount(1);
  await expect(page.getByText("Dado velho do cache")).toHaveCount(0);
});

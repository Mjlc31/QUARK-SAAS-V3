// Painéis e modais no celular: botão principal e de fechar ficam acima do cabeçalho e da barra inferior, dentro da área segura do iPhone.
// Supabase, /api, /agent e Realtime são respondidos em memória. Não toca o banco.
import { test, expect, type Locator, type Page, type Route } from "@playwright/test";

test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

const SAFE = { top: 59, bottom: 34 }; // iPhone com Dynamic Island, app na tela de início
const LEAD = { id: "lead-1", title: "Cliente Exemplo", client_name: "Cliente Exemplo", status: "Lead", amount: 10000, phone: "82900000000", city: "Maceió", created_at: "2026-12-01T12:00:00Z", updated_at: "2026-12-01T12:00:00Z", services: ["solar"] };
const KIT = { id: "kit-1", name: "Kit Exemplo", kitPrice: 5000, structureType: "Cerâmico", moduleBrand: "Marca", modulePowerW: 600, moduleQty: 8, inverterBrand: "Marca", inverterPowerKw: 4, inverterQty: 1, priceHistory: [] };
const POST = { id: "post-1", caption: "Legenda de exemplo", media_type: "REELS", platforms: ["instagram"], status: "scheduled", scheduled_at: "2026-12-30T12:00:00Z", created_at: "2026-12-01T12:00:00Z" };
const TABELAS: Record<string, unknown[]> = {
  opportunities: [LEAD],
  settings: [{ id: 1, data: { kit_presets: [KIT] } }],
  whatsapp_messages: [{ id: "m1", chat_id: "5582900000000@s.whatsapp.net", chat_name: "Contato Exemplo", body: "Olá", from_me: false, timestamp: 1765800000 }],
  support_tickets: [{ id: "ticket-0001", client_id: "c1", client_name: "Cliente Exemplo", subject: "Chamado de exemplo", description: "Descrição", category: "limpeza", priority: "normal", status: "aberto", created_at: "2026-12-01T12:00:00Z", updated_at: "2026-12-01T12:00:00Z" }],
  project_tracking: [{ id: "obra-1", project_id: "p1", client_id: "c1", phase: "instalacao", phase_label: "Instalação", is_current: true, started_at: "2026-12-01T12:00:00Z", client: { id: "c1", name: "Cliente Exemplo", phone: "82900000000", system_size_kw: 5 } }],
  generated_contracts: [{ id: "contrato-1", proposal_id: "prop-1", version: 1, status: "gerado", created_at: "2026-12-01T12:00:00Z", created_by: null, docx_path: "x.docx", pdf_path: null, document_id: null, cliente: "Cliente Exemplo", doc: null, kwp: "5", valor: "10000" }],
};
const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*" };
const json = (route: Route, body: unknown) => route.fulfill({ status: 200, headers: cors, contentType: "application/json", body: JSON.stringify(body) });

async function abrirTela(page: Page, rota: string) {
  await page.addInitScript(() => {
    const user = { id: "11111111-1111-4111-8111-111111111111", email: "vendedor@exemplo.com", aud: "authenticated", app_metadata: {}, user_metadata: { name: "Vendedor Exemplo" }, created_at: "2026-01-01T00:00:00Z" };
    localStorage.setItem("quark-auth-token", JSON.stringify({ access_token: "x.y.z", refresh_token: "r", token_type: "bearer", expires_in: 3600, expires_at: 4102444800, user }));
  });
  await page.routeWebSocket(/\/realtime\/v1\//, () => {});
  await page.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/, (route) => route.abort());
  await page.route(/\/(rest|auth|storage|functions)\/v1\//, (route) => {
    const linhas = TABELAS[new URL(route.request().url()).pathname.split("/rest/v1/")[1]] ?? [];
    return json(route, route.request().headers().accept?.includes("pgrst.object") ? (linhas[0] ?? null) : linhas);
  });
  await page.route(/^https?:\/\/[^/]+\/(api|agent)\//, (route) => json(route, { posts: [POST], accounts: [], blocos: [{ t: "p", text: "Texto do contrato" }] }));
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Emulation.setSafeAreaInsetsOverride", { insets: SAFE });
  await page.goto(rota, { waitUntil: "domcontentloaded" });
}

/** O toque chega no botão em qualquer ponto dele: nada por cima, nada fora da área segura. */
const expectTocavel = (alvo: Locator) =>
  expect.poll(() => alvo.evaluate((el, safe) => {
    const r = el.getBoundingClientRect();
    if (r.width === 0 || r.left < 0 || r.right > innerWidth || r.top < safe.top || r.bottom > innerHeight - safe.bottom)
      return `fora da área segura: x ${Math.round(r.left)}-${Math.round(r.right)}, y ${Math.round(r.top)}-${Math.round(r.bottom)}`;
    for (const [x, y] of [[0.5, 0.5], [0.5, 0.15], [0.5, 0.85], [0.15, 0.5], [0.85, 0.5]]) {
      const topo = document.elementFromPoint(r.left + r.width * x, r.top + r.height * y);
      if (!el.contains(topo)) return `coberto por <${topo?.tagName}> ${topo?.closest("nav, aside, header, div")?.className}`;
    }
    return "ok";
  }, SAFE)).toBe("ok");

const botao = (page: Page, name: string | RegExp) => page.getByRole("button", { name, exact: typeof name === "string" });
const xDe = (page: Page, titulo: string) => page.getByRole("heading", { name: titulo }).locator("xpath=ancestor::*[.//button][1]").getByRole("button").first();

interface Painel { nome: string; rota: string; abrir: (p: Page) => Promise<unknown>; fechar: (p: Page) => Locator; principal: (p: Page) => Locator }
// Rola até o fim antes: é onde ficam os cartões, e o painel não pode depender da rolagem da página
const abrirLead = async (p: Page) => {
  const cartao = p.getByText("Cliente Exemplo").first();
  await cartao.waitFor();
  await p.locator("main").evaluate((m) => m.scrollTo(0, m.scrollHeight));
  await cartao.click();
};

const PAINEIS: Painel[] = [
  { nome: "CRM: painel do lead", rota: "/crm", abrir: abrirLead, fechar: (p) => botao(p, "Fechar"), principal: (p) => botao(p, "Orçamento solar") },
  {
    nome: "CRM: motivo da perda", rota: "/crm",
    abrir: async (p) => { await abrirLead(p); await p.locator("aside select:visible").first().selectOption("Perdido"); await botao(p, /preço/i).first().click(); },
    fechar: (p) => botao(p, "Cancelar"), principal: (p) => botao(p, "Confirmar perda"),
  },
  { nome: "CRM: ações em lote", rota: "/crm", abrir: (p) => p.getByTitle("Selecionar todos da coluna").first().click(), fechar: (p) => p.getByTitle("Desmarcar todos"), principal: (p) => botao(p, "Excluir selecionados") },
  { nome: "Tarefas: nova tarefa", rota: "/tasks", abrir: (p) => p.locator("button:has(.lucide-plus):visible").first().click(), fechar: (p) => xDe(p, "Nova Tarefa"), principal: (p) => botao(p, "Salvar Tarefa") },
  { nome: "Manutenção: novo serviço", rota: "/maintenance", abrir: (p) => botao(p, /Novo Serviço|Agendar/).first().click(), fechar: (p) => xDe(p, "Novo Serviço"), principal: (p) => botao(p, "Salvar Serviço") },
  {
    nome: "Tickets: conversa", rota: "/tickets",
    abrir: async (p) => { await p.getByText("Chamado de exemplo").click(); await p.getByPlaceholder("Escreva sua resposta...").fill("Oi"); },
    fechar: (p) => p.locator("button:has(.lucide-x):visible").last(), principal: (p) => p.getByTitle("Enviar Resposta (Dispara WhatsApp)"),
  },
  { nome: "Obras: detalhe", rota: "/engineering", abrir: (p) => p.getByText("Instalação Solar - Cliente Exemplo").click(), fechar: (p) => botao(p, "Fechar"), principal: (p) => botao(p, "Avançar Obra") },
  { nome: "Contratos: visualizador", rota: "/contratos", abrir: (p) => botao(p, "Ver contrato de Cliente Exemplo").click(), fechar: (p) => botao(p, "Fechar"), principal: (p) => p.getByRole("dialog").getByRole("button", { name: "Editar" }) },
  { nome: "Propostas: configurações", rota: "/propostas", abrir: (p) => botao(p, /Configura/).first().click(), fechar: (p) => p.locator("button:has(.lucide-x):visible").last(), principal: (p) => botao(p, "Salvar Configurações") },
  { nome: "Lista de preços: novo kit", rota: "/price-list", abrir: (p) => botao(p, /Kit/).first().click(), fechar: (p) => xDe(p, "Cadastrar Novo Kit"), principal: (p) => botao(p, "Salvar") },
  { nome: "Lista de preços: histórico", rota: "/price-list", abrir: (p) => p.getByTitle("Histórico de Preços").first().click(), fechar: (p) => xDe(p, "Histórico de Preço"), principal: (p) => botao(p, "Fechar") },
  { nome: "Conversas: QR Code", rota: "/conversations", abrir: (p) => p.locator("button:has(.lucide-qr-code):visible").first().click(), fechar: (p) => xDe(p, "Conectar WhatsApp"), principal: (p) => botao(p, "Gerar novamente") },
  {
    nome: "Conversas: contato", rota: "/conversations",
    abrir: async (p) => { await p.getByText("Contato Exemplo").first().click(); await p.getByTitle("Painel do Contato").click(); },
    fechar: (p) => p.locator("button:has(.lucide-x):visible").last(), principal: (p) => p.locator("button:has(.lucide-x):visible").last(),
  },
  { nome: "Social: prévia do Reels", rota: "/social-studio", abrir: (p) => p.locator("button:has(.lucide-eye):visible").first().click(), fechar: (p) => p.locator("button:has(.lucide-x):visible").last(), principal: (p) => botao(p, "Publicar Agora no Instagram") },
  { nome: "Orçamento solar: detalhes", rota: "/propostas/nova", abrir: (p) => botao(p, "Detalhes").click(), fechar: (p) => botao(p, "Fechar"), principal: (p) => botao(p, "Fechar") },
  { nome: "Orçamento Save: detalhes", rota: "/propostas/nova?tipo=save", abrir: (p) => botao(p, "Detalhes").click(), fechar: (p) => botao(p, "Fechar"), principal: (p) => botao(p, "Fechar") },
];

for (const { nome, rota, abrir, fechar, principal } of PAINEIS) {
  test(nome, async ({ page }) => {
    await abrirTela(page, rota);
    await abrir(page);
    await page.waitForTimeout(500); // fim da animação de entrada
    await page.screenshot({ path: `e2e/.results/painel-${nome.replace(/\W+/g, "-")}.png` });
    await expectTocavel(fechar(page));
    await principal(page).scrollIntoViewIfNeeded();
    await expectTocavel(principal(page));
  });
}

test("sem painel aberto, o conteúdo não passa por cima do cabeçalho, da barra nem do menu", async ({ page }) => {
  await abrirTela(page, "/prospeccao"); // tem um cartão com z-50 e listas com z-60
  const cartao = page.locator("main .z-50").first();
  await cartao.waitFor();
  // Leva o cartão para baixo do cabeçalho; a folga garante rolagem mesmo com a lista vazia
  await page.locator("main").evaluate((m) => { (m.firstElementChild as HTMLElement).style.paddingBottom = "100vh"; });
  await cartao.evaluate((c) => { const m = c.closest("main")!; m.scrollTop += c.getBoundingClientRect().top - 20; });
  await expectTocavel(botao(page, "Abrir menu"));
  await expectTocavel(botao(page, "CRM"));
  await botao(page, "Abrir menu").click();
  await page.waitForTimeout(400);
  await expectTocavel(page.getByRole("link", { name: "Leads & CRM" }));
});

test("menu suspenso não conta como painel: o cabeçalho continua por cima", async ({ page }) => {
  await abrirTela(page, "/ferramentas");
  await botao(page, /Histórico/).first().click();
  await expect(page.locator("main .fixed.inset-0")).toHaveCount(1);
  await expectTocavel(botao(page, "Abrir menu"));
  await expectTocavel(botao(page, "CRM"));
});

test("editor de orçamento: a barra de salvar fica na tela e não esconde o último cartão", async ({ page }) => {
  await abrirTela(page, "/propostas/nova");
  await botao(page, "Detalhes").waitFor();
  await page.waitForTimeout(500);
  await expectTocavel(botao(page, "Salvar"));
  await page.locator("main").evaluate((m) => m.scrollTo(0, m.scrollHeight));
  await expectTocavel(botao(page, /Premissas técnicas/));
  await expectTocavel(botao(page, "Salvar"));
});

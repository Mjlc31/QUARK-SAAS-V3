// Data sem hora não pode aparecer um dia antes em Maceió (issue #46).
// Dados inventados; todo o Supabase é respondido em memória. Não toca o banco.
import { test, expect, type Page, type Route } from "@playwright/test";

test.use({ timezoneId: "America/Maceio" });

const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*" };
const json = (route: Route, body: unknown) => route.fulfill({ status: 200, headers: cors, contentType: "application/json", body: JSON.stringify(body) });
const UID = "11111111-1111-4111-8111-111111111111";

// 31/12 às 23h30 em Maceió: em UTC já é 01/01
const NOITE = new Date("2026-12-31T23:30:00-03:00");

async function abrir(page: Page, rota: string, tabelas: Record<string, unknown[]>) {
  await page.clock.setFixedTime(NOITE);
  await page.addInitScript((uid) => {
    const user = { id: uid, email: "pessoa@exemplo.com", aud: "authenticated", app_metadata: {}, user_metadata: { name: "Pessoa Exemplo" }, created_at: "2026-01-01T00:00:00Z" };
    localStorage.setItem("quark-auth-token", JSON.stringify({ access_token: "x.y.z", refresh_token: "r", token_type: "bearer", expires_in: 3600, expires_at: 4102444800, user }));
    localStorage.setItem("quark_cache_epoch", "v4.2-clean-crm-20261101");
  }, UID);
  await page.route(/\/\/(?!127\.0\.0\.1|localhost)/, (route) => route.abort());
  await page.route(/\/(rest|auth|storage|functions)\/v1\//, (route) => json(route, []));
  for (const [tabela, linhas] of Object.entries(tabelas)) await page.route(new RegExp(`/rest/v1/${tabela}\\b`), (route) => json(route, linhas));
  await page.goto(rota);
}

test("Equipe: mostra o dia gravado; vence hoje não é atraso, ontem é", async ({ page }) => {
  const tarefa = (id: string, title: string, deadline: string) => ({ id, data: { title, assignee: "Pessoa Exemplo", deadline, priority: "Medium", completed: false } });
  await abrir(page, "/equipe", {
    profiles: [{ id: UID, name: "Pessoa Exemplo", email: "pessoa@exemplo.com", role: "Admin", avatar_initials: "PE" }],
    tasks: [tarefa("t1", "Vence ontem", "2026-12-30"), tarefa("t2", "Vence hoje", "2026-12-31"), tarefa("t3", "Vence amanhã", "2027-01-01")],
  });
  // feitas / atrasadas: só a de ontem conta
  await expect(page.getByRole("row", { name: /Pessoa Exemplo/ })).toContainText("0/1");
  await page.getByRole("button", { name: "tarefas", exact: true }).click();
  for (const dia of ["30/12/2026", "31/12/2026", "01/01/2027"]) await expect(page.getByText(`Prazo: ${dia}`)).toBeVisible();
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/equipe.png` });
});

test("Portal: data do serviço é a agendada; sem ela, o dia local da criação", async ({ page }) => {
  await abrir(page, "/portal/payments", {
    client_portal_users: [{ id: "22222222-2222-4222-8222-222222222222", auth_user_id: UID, name: "Cliente Exemplo", email: "pessoa@exemplo.com", is_active: true }],
    maintenance_services: [
      { id: "s1", service_type: "preventive", status: "scheduled", scheduled_date: "2027-01-01", created_at: "2026-12-01T12:00:00Z" },
      // criado 31/12 às 22h de Maceió (01/01 em UTC)
      { id: "s2", service_type: "cleaning", status: "scheduled", scheduled_date: null, created_at: "2027-01-01T01:00:00Z" },
    ],
  });
  await expect(page.getByRole("cell", { name: "01/01/2027" })).toHaveCount(1);
  await expect(page.getByRole("cell", { name: "31/12/2026" })).toHaveCount(1);
  await expect(page.getByText("Invalid Date")).toHaveCount(0);
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/portal.png`, fullPage: true });
});

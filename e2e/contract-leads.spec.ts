// Seletor de clientes da aba de Contratos: lista todo cliente do CRM, sem filtro de fase.
// Dados fictícios. Não toca o banco nem a tela logada.
import { test, expect } from "@playwright/test";
import { listarClientesParaContrato } from "../src/lib/contractLeads";

const CRM = [
  { id: "1", name: "Cliente Fechado Exemplo", status: "Venda Fechada", cpfCnpj: "111.444.777-35", city: "Maceió", phone: "82900000001" },
  { id: "2", name: "Cliente Proposta Exemplo", status: "Proposta Enviada", cpfCnpj: "", city: "Arapiraca", phone: "82900000002" },
  { id: "3", name: "Cliente Novo Exemplo", status: "Novo Lead", cpfCnpj: "", city: "Maceió", phone: "82900000003" },
  { id: "4", name: "Empresa Exemplo LTDA", status: "Perdido", cpfCnpj: "11.444.777/0001-61", city: "Maceió", phone: "82900000004" },
];

test("lista todos os clientes do CRM, em qualquer fase", () => {
  const lista = listarClientesParaContrato(CRM, "");
  expect(lista.map((l) => l.id).sort()).toEqual(["1", "2", "3", "4"]);
});

test("ordena A-Z por nome", () => {
  const nomes = listarClientesParaContrato(CRM, "").map((l) => l.name);
  expect(nomes).toEqual([...nomes].sort((a, b) => a.localeCompare(b, "pt-BR")));
});

test("busca filtra por nome, documento, cidade e telefone, sem depender da fase", () => {
  expect(listarClientesParaContrato(CRM, "proposta").map((l) => l.id)).toEqual(["2"]);
  expect(listarClientesParaContrato(CRM, "11.444.777/0001").map((l) => l.id)).toEqual(["4"]);
  expect(listarClientesParaContrato(CRM, "arapiraca").map((l) => l.id)).toEqual(["2"]);
  expect(listarClientesParaContrato(CRM, "82900000003").map((l) => l.id)).toEqual(["3"]);
  expect(listarClientesParaContrato(CRM, "   ").length).toBe(4);
});

test("não altera a lista original", () => {
  const antes = CRM.map((l) => l.id).join(",");
  listarClientesParaContrato(CRM, "");
  expect(CRM.map((l) => l.id).join(",")).toBe(antes);
});

// Rodar: node --test routes/contratos.test.js (Supabase falso em memória, sem rede)
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'module';
import { createApp } from '../../api/contratos.js';
import { fakeDb } from '../contratos/test/fake-supabase.mjs';

const require = createRequire(import.meta.url);
const exemplo = require('../contratos/exemplos/cliente-exemplo.json');

const PROPOSTA = { id: 'p1', status: 'aceita', final_price: 33867, client_name: 'Cliente Exemplo da Silva', deleted_at: null, opportunity_id: null, lead_id: 'x', phone: '82999990000', inputs: { moduleQty: 23, modulePowerW: 710, inverterQty: 1, inverterBrand: 'SolPlanet', inverterPowerKw: 15 } };

async function withApp(seed, fn, { pdf = null } = {}) {
  const fake = fakeDb(seed);
  // Mesmo app da função serverless (api/contratos.js), com auth e Supabase falsos
  const app = createApp({
    auth: (req, _res, next) => { req.auth = { user: { id: 'u-team' }, isTeam: true }; next(); },
    db: () => fake.client,
    converterParaPdf: async () => (pdf ? { pdf } : { pdf: null, aviso: 'PDF não gerado' }),
  });
  // 127.0.0.1 explícito: em :: outro processo de teste pode ocupar a mesma porta em 127.0.0.1
  const server = app.listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  const base = `http://127.0.0.1:${server.address().port}/api/contratos`;
  const call = async (method, path, body) => {
    const r = await fetch(base + path, { method, headers: { 'content-type': 'application/json' }, body: body && JSON.stringify(body) });
    return { status: r.status, body: await r.json() };
  };
  try { await fn(call, fake); } finally { server.close(); }
}

test('preview-dados: pré-preenche e lista pendências (sem CPF na proposta)', () =>
  withApp({ proposals: [PROPOSTA] }, async (call) => {
    const r = await call('GET', '/p1/preview-dados');
    assert.equal(r.status, 200);
    assert.equal(r.body.dados.cliente.nome, 'Cliente Exemplo da Silva');
    assert.equal(r.body.dados.sistema.qtd_modulos, 23);
    assert.equal(r.body.campos, null);
    assert.ok(r.body.pendencias.includes('cliente.documento é obrigatório'));
  }));

test('proposta não aprovada (cliente em qualquer fase) gera com aviso; inexistente → 404', () =>
  withApp({ proposals: [{ ...PROPOSTA, status: 'enviada' }] }, async (call) => {
    const pre = await call('GET', '/p1/preview-dados');
    assert.equal(pre.status, 200);
    assert.ok(pre.body.avisos.some((a) => /não aprovada/.test(a)));
    const g = await call('POST', '/p1/gerar', { dados: exemplo });
    assert.equal(g.status, 201);
    assert.ok(g.body.avisos.some((a) => /não aprovada/.test(a)));
    assert.equal((await call('GET', '/zz/preview-dados')).status, 404);
  }));

test('dados inválidos → 422 legível e nada é gravado', () =>
  withApp({ proposals: [PROPOSTA] }, async (call, fake) => {
    const r = await call('POST', '/p1/gerar', { dados: { ...exemplo, cliente: { ...exemplo.cliente, documento: '111.111.111-11' } } });
    assert.equal(r.status, 422);
    assert.match(r.body.error, /CPF inválido/);
    const soma = await call('POST', '/p1/gerar', { dados: { ...exemplo, valor_total: 40000 } });
    assert.equal(soma.status, 422);
    assert.match(soma.body.error, /Pagamentos somam/);
    assert.equal((fake.tables.generated_contracts || []).length, 0);
    assert.equal(fake.files.size, 0);
  }));

test('prévia devolve a cláusula 3.1', () =>
  withApp({ proposals: [PROPOSTA] }, async (call) => {
    const r = await call('POST', '/p1/previa', { dados: exemplo });
    assert.equal(r.status, 200);
    assert.match(r.body.campos.condicao_pagamento, /18 parcelas com juros; e o valor de R\$ 10\.000,00/);
  }));

test('gerar cria versões novas, salva DOCX/PDF e download devolve URL assinada', () =>
  withApp({ proposals: [PROPOSTA] }, async (call, fake) => {
    const v1 = await call('POST', '/p1/gerar', { dados: exemplo });
    assert.equal(v1.status, 201);
    assert.equal(v1.body.contrato.version, 1);
    assert.equal(v1.body.contrato.status, 'gerado');
    assert.equal(v1.body.contrato.docx_path, 'p1/v1/contrato.docx');
    assert.equal(v1.body.contrato.pdf_path, 'p1/v1/contrato.pdf');
    assert.deepEqual(fake.tables.generated_contracts[0].input_snapshot, exemplo);

    const v2 = await call('POST', '/p1/gerar', { dados: exemplo });
    assert.equal(v2.body.contrato.version, 2);
    assert.ok(fake.files.has('contratos/p1/v1/contrato.docx') && fake.files.has('contratos/p1/v2/contrato.docx'));

    const dl = await call('GET', `/${v2.body.contrato.id}/download?formato=pdf`);
    assert.equal(dl.status, 200);
    assert.match(dl.body.url, /contratos\/p1\/v2\/contrato\.pdf\?ttl=120/);
    assert.equal(dl.body.nome, 'CONTRATO - CLIENTE EXEMPLO DA SILVA (v2).pdf');
    assert.equal((await call('GET', '/nao-existe/download')).status, 404);
  }, { pdf: Buffer.from('%PDF-fake') }));

test('sem conversor de PDF: gera só DOCX com aviso; download pdf → 404', () =>
  withApp({ proposals: [PROPOSTA] }, async (call) => {
    const r = await call('POST', '/p1/gerar', { dados: { ...exemplo, valor_total: 33867 } });
    assert.equal(r.body.contrato.pdf_path, null);
    assert.ok(r.body.avisos.some((a) => /PDF não gerado/.test(a)));
    assert.equal((await call('GET', `/${r.body.contrato.id}/download?formato=pdf`)).status, 404);
  }));

test('enviar para assinatura cria documento + signatários e marca a versão', () =>
  withApp({ proposals: [PROPOSTA] }, async (call, fake) => {
    const g = await call('POST', '/p1/gerar', { dados: exemplo });
    const id = g.body.contrato.id;
    const r = await call('POST', `/${id}/enviar-assinatura`);
    assert.equal(r.status, 200);
    assert.ok(r.body.sign_token);
    const doc = fake.tables.documents[0];
    assert.equal(doc.kind, 'contrato');
    assert.equal(doc.user_id, 'u-team');
    assert.equal(doc.data.price, 33867);
    assert.ok(doc.data.generatedBlocks.some((b) => b.text.startsWith('3.1. O CONTRATANTE pagará o valor de R$ 23.867,00')));
    assert.equal(doc.data.generatedBlocks.at(-1).t, 'place');
    assert.deepEqual(fake.tables.document_signers.map((s) => s.role), ['contratada', 'contratante']);
    assert.equal(fake.tables.document_signers[1].cpf, '111.444.777-35');
    assert.equal(fake.tables.generated_contracts[0].status, 'enviado_assinatura');
    assert.equal(fake.tables.generated_contracts[0].document_id, doc.id);
    assert.equal((await call('POST', `/${id}/enviar-assinatura`)).status, 409); // não envia duas vezes
  }));

test('blocos: texto da versão com numeração das listas e negrito, igual ao Word', () =>
  withApp({ proposals: [PROPOSTA] }, async (call) => {
    const g = await call('POST', '/p1/gerar', { dados: exemplo });
    const r = await call('GET', `/${g.body.contrato.id}/blocos`);
    assert.equal(r.status, 200);
    const { blocos } = r.body;
    assert.equal(blocos[0].t, 'title');
    const memorial = blocos.find((b) => b.text === 'a. Memorial descritivo;');
    assert.equal(memorial.t, 'li');
    assert.equal(memorial.num, 'a.');
    assert.ok(blocos.some((b) => b.text.startsWith('iii. Instalação e Comissionamento')));
    const partes = blocos.find((b) => b.text.startsWith('CONTRATADA'));
    assert.deepEqual(partes.runs[0], { text: 'CONTRATADA', b: true });
    assert.equal(blocos.at(-1).t, 'place');
    assert.equal((await call('GET', '/nao-existe/blocos')).status, 404);
  }));

const gerarDuas = async (call) => {
  const a = (await call('POST', '/p1/gerar', { dados: yulia })).body.contrato;
  const b = (await call('POST', '/p1/gerar', { dados: yulia })).body.contrato;
  return [a.id, b.id];
};

test('envio: versão antiga não vai para assinatura; só a mais nova', () =>
  withApp({ proposals: [PROPOSTA] }, async (call, fake) => {
    const [v1, v2] = await gerarDuas(call);
    const velho = await call('POST', `/${v1}/enviar-assinatura`);
    assert.equal(velho.status, 409);
    assert.match(velho.body.error, /versão mais nova/);
    assert.equal((fake.tables.documents || []).length, 0);
    assert.equal((await call('POST', `/${v2}/enviar-assinatura`)).status, 200);
  }));

test('envio: dois cliques ao mesmo tempo criam um documento só', () =>
  withApp({ proposals: [PROPOSTA] }, async (call, fake) => {
    const id = (await call('POST', '/p1/gerar', { dados: yulia })).body.contrato.id;
    const r = await Promise.all([call('POST', `/${id}/enviar-assinatura`), call('POST', `/${id}/enviar-assinatura`)]);
    assert.deepEqual(r.map((x) => x.status).sort(), [200, 409]);
    assert.equal(fake.tables.documents.length, 1);
    assert.equal(fake.tables.document_signers.length, 2);
  }));

test('envio interrompido: a reserva sem documento só é retomada depois de 2 minutos', () =>
  withApp({ proposals: [PROPOSTA] }, async (call, fake) => {
    const id = (await call('POST', '/p1/gerar', { dados: yulia })).body.contrato.id;
    const row = fake.tables.generated_contracts[0];
    Object.assign(row, { status: 'enviado_assinatura', updated_at: new Date().toISOString() });
    assert.equal((await call('POST', `/${id}/enviar-assinatura`)).status, 409);
    row.updated_at = new Date(Date.now() - 3 * 60_000).toISOString();
    assert.equal((await call('POST', `/${id}/enviar-assinatura`)).status, 200);
  }));

test('envio que falha no meio libera a versão para tentar de novo', () =>
  withApp({ proposals: [PROPOSTA] }, async (call, fake) => {
    const id = (await call('POST', '/p1/gerar', { dados: yulia })).body.contrato.id;
    fake.files.clear(); // o download do .docx falha
    assert.equal((await call('POST', `/${id}/enviar-assinatura`)).status, 500);
    assert.equal(fake.tables.generated_contracts[0].status, 'gerado');
  }));

test('contrato assinado em qualquer versão: não gera nem envia outra', () =>
  withApp({ proposals: [PROPOSTA] }, async (call, fake) => {
    const [, v2] = await gerarDuas(call);
    fake.tables.generated_contracts[0].status = 'assinado';
    assert.equal((await call('POST', '/p1/gerar', { dados: yulia })).status, 409);
    assert.equal((await call('POST', `/${v2}/enviar-assinatura`)).status, 409);
    assert.equal(fake.tables.generated_contracts.length, 2);
  }));

test('preview-dados: os dados para envio são da versão gerada, não de um rascunho mais novo', () =>
  withApp({ proposals: [PROPOSTA] }, async (call, fake) => {
    const id = (await call('POST', '/p1/gerar', { dados: yulia })).body.contrato.id;
    fake.tables.generated_contracts.unshift({ id: 'rascunho', proposal_id: 'p1', version: 2, status: 'rascunho', input_snapshot: { ...yulia, valor_total: 99999 } });
    const r = await call('GET', '/p1/preview-dados');
    assert.equal(r.body.salvo.id, id);
    assert.equal(r.body.salvo.dados.valor_total, yulia.valor_total);
  }));

test('função serverless: sem JWT → 401 antes de tocar no banco', async () => {
  const server = createApp().listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  try {
    const r = await fetch(`http://127.0.0.1:${server.address().port}/api/contratos/p1/preview-dados`);
    assert.equal(r.status, 401);
  } finally { server.close(); }
});

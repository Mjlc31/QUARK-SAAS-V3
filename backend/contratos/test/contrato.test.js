const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const PizZip = require('pizzip');
const { gerarContrato, montarCampos, condicaoPagamento, cpfValido, cnpjValido, ErroValidacao } = require('../lib/contrato');
const ext = require('../lib/extenso');
const { paragrafos } = require('../lib/texto');

const raiz = path.join(__dirname, '..');
const exemplo = () => JSON.parse(fs.readFileSync(path.join(raiz, 'exemplos/cliente-exemplo.json'), 'utf8'));
const empresa = () => JSON.parse(fs.readFileSync(path.join(raiz, 'exemplos/empresa-financiamento.json'), 'utf8'));
process.env.CONTRATO_REP_CPF = '111.444.777-35'; // inventado

test('CPF e CNPJ', () => {
  assert.ok(cpfValido('11144477735'));
  assert.ok(!cpfValido('11144477736'));
  assert.ok(!cpfValido('11111111111'));
  assert.ok(cnpjValido('11222333000181'));
  assert.ok(!cnpjValido('11222333000182'));
  assert.ok(!cnpjValido('00000000000000'));
  const d = exemplo();
  d.cliente.documento = '111.444.777-36';
  assert.throws(() => montarCampos(d), (e) => e instanceof ErroValidacao && /CPF inválido/.test(e.message));
  d.cliente.documento = '123';
  assert.throws(() => montarCampos(d), ErroValidacao);
});

test('soma dos pagamentos tem que bater com o total', () => {
  const d = exemplo();
  d.pagamentos[1].valor = 9999.99;
  assert.throws(() => montarCampos(d), (e) => e instanceof ErroValidacao && /somam R\$ 33\.866,99/.test(e.message));
  d.pagamentos.push({ tipo: 'texto', texto: 'saldo combinado à parte' });
  assert.doesNotThrow(() => montarCampos(d)); // com texto livre não há como somar
});

test('campos obrigatórios e pagamentos inválidos viram ErroValidacao', () => {
  const d = exemplo();
  delete d.cliente.nome;
  d.cliente.endereco.cep = '123';
  d.pagamentos = [{ tipo: 'pix', valor: 0 }, { tipo: 'cartao', valor: 33867, parcelas: 0 }];
  assert.throws(() => montarCampos(d), (e) => e instanceof ErroValidacao && /cliente\.nome/.test(e.message) && /cep/.test(e.message) && /parcelas/.test(e.message));
  assert.throws(() => montarCampos({ ...exemplo(), pagamentos: [{ tipo: 'cheque', valor: 33867 }] }), ErroValidacao);
});

test('inversor no singular e no plural', () => {
  assert.equal(montarCampos(exemplo()).campos.inversor_label, 'Inversor');
  const { campos } = montarCampos(empresa());
  assert.equal(campos.inversor_label, 'Inversores');
  assert.equal(campos.qtd_inversores_extenso, 'dois');
});

test('PF × PJ e gênero', () => {
  const pf = montarCampos(exemplo()).campos;
  assert.equal(pf.cliente_doc_tipo, 'CPF');
  assert.equal(pf.cliente_o_a, 'a');
  assert.equal(pf.cliente_domicilio, 'residente e domiciliada');
  const m = exemplo();
  m.cliente.genero = 'm';
  assert.equal(montarCampos(m).campos.cliente_domicilio, 'residente e domiciliado');
  const semGenero = exemplo();
  delete semGenero.cliente.genero;
  assert.match(montarCampos(semGenero).avisos.join(), /gênero/);
  const pj = montarCampos(empresa());
  assert.equal(pj.campos.cliente_doc_tipo, 'CNPJ');
  assert.equal(pj.campos.cliente_doc, '11.444.777/0001-61');
  assert.equal(pj.campos.cliente_domicilio, 'com sede');
  assert.equal(pj.avisos.length, 0);
});

test('kWp calculado e aviso de divergência', () => {
  assert.equal(montarCampos(exemplo()).campos.potencia_kwp, '16,33');
  const d = exemplo();
  d.sistema.potencia_kwp = 16;
  assert.match(montarCampos(d).avisos[0], /16 kWp ≠ calculada 16\.33/);
});

test('cláusula 3.1 para cada forma de pagamento', () => {
  assert.equal(
    condicaoPagamento([{ tipo: 'boleto', valor: 5000, parcelas: 5 }, { tipo: 'financiamento', valor: 80000, banco: 'Banco do Nordeste' }]),
    'o valor de R$ 5.000,00 (cinco mil reais) em 5 parcelas mensais via boleto bancário; e o valor de R$ 80.000,00 (oitenta mil reais) por meio de financiamento bancário junto ao Banco do Nordeste, com liberação do recurso diretamente para a CONTRATADA.',
  );
  assert.equal(condicaoPagamento([{ tipo: 'cartao', valor: 100, parcelas: 1 }]), 'o valor de R$ 100,00 (cem reais) no cartão de crédito à vista.');
  assert.equal(condicaoPagamento([{ tipo: 'transferencia', valor: 1 }]), 'o valor de R$ 1,00 (um real) à vista, via transferência bancária, diretamente para a CONTRATADA, no ato da assinatura deste contrato.');
});

test('cartão com juros: total parcelado na 3.1 e diferença na 3.2', () => {
  const d = { ...empresa(), valor_total: 31200, pagamentos: [{ tipo: 'cartao', valor: 31200, parcelas: 21, juros: true, valor_parcela: 1796.04 }] };
  const { campos, avisos } = montarCampos(d);
  assert.equal(campos.condicao_pagamento, 'o valor de R$ 31.200,00 (trinta e um mil e duzentos reais) por meio de cartão de crédito, em 21 (vinte e uma) parcelas mensais, totalizando R$ 37.716,84 (trinta e sete mil setecentos e dezesseis reais e oitenta e quatro centavos), no ato da assinatura deste contrato.');
  assert.equal(campos.tem_juros, true);
  assert.equal(campos.juros_valor, 'R$ 6.516,84');
  assert.deepEqual(avisos, []);
  const texto = paragrafos(gerarContrato(d).buffer);
  assert.ok(texto.includes('3.2. A diferença de R$ 6.516,84 (seis mil quinhentos e dezesseis reais e oitenta e quatro centavos) entre o valor total do sistema e o total parcelado corresponde aos juros e encargos do parcelamento no cartão de crédito, de responsabilidade do CONTRATANTE, em razão da sua opção pelo pagamento parcelado.'));
  assert.ok(texto.some((p) => p.startsWith('5.1 A FORNECEDORA (FOTUS)')));
  assert.ok(texto.some((p) => p.includes('alumínio são de 12 (doze) anos')));
  // sem juros não há 3.2; parcela que não cobre o valor é recusada; sem fornecedor é recusado
  assert.ok(!paragrafos(gerarContrato(empresa()).buffer).some((p) => p.startsWith('3.2')));
  assert.throws(() => montarCampos({ ...d, pagamentos: [{ ...d.pagamentos[0], valor_parcela: 1000 }] }), /abaixo do valor/);
  assert.throws(() => montarCampos({ ...d, fornecedora: '' }), /fornecedora/);
  assert.equal(ext.inteiro(21, 'f'), 'vinte e uma');
});

test('regressão: texto do cliente de exemplo igual ao esperado', () => {
  const { buffer, nomeArquivo } = gerarContrato(exemplo());
  assert.equal(nomeArquivo, 'CONTRATO - CLIENTE EXEMPLO DA SILVA.docx');
  const esperado = fs.readFileSync(path.join(__dirname, 'cliente-exemplo.esperado.txt'), 'utf8').trimEnd().split('\n');
  assert.deepEqual(paragrafos(buffer).join("\n").split("\n"), esperado);
});

test('regressão: diferenças em relação ao original são só as correções aprovadas', () => {
  const orig = paragrafos(fs.readFileSync(path.join(raiz, 'referencia/CONTRATO - CLIENTE EXEMPLO DA SILVA.docx')));
  const ger = paragrafos(gerarContrato(exemplo()).buffer);
  const iData = ger.indexOf('Maceió/AL, 13 de novembro de 2026.');
  assert.ok(iData > 0, 'fecho com local e data (correção: o original não tinha data)');
  const semData = ger.filter((_, i) => i !== iData);
  // 15/12/2026: Arthur aprovou Lei 14.300/REN 1.000, "baixa tensão", "1 (um) ano", extenso de 5%/10%, "da CONTRATADA",
  // exceção de recebíveis de cartão na 9.3 e assinatura com nome e documento em linhas próprias.
  const corrigidos = {
    2: 'qualificação PF', 4: 'vírgula decimal, "de 710 Wp", "15 kW", Lei 14.300', 19: 'quadro de baixa tensão', 24: 'extenso sem "e" sobrando',
    25: 'cláusula 3.1 montada', 30: 'REN 1.000 e "de melhorias"', 41: '1 (um) ano', 74: '5% (cinco)', 76: '10% (dez)', 79: 'da CONTRATADA',
    81: 'recebíveis de cartão', 90: 'CPF em vez de CNPJ e quebra de linha na assinatura',
  };
  assert.equal(semData.length, orig.length);
  const diffs = semData.map((p, i) => (p !== orig[i] ? i : -1)).filter((i) => i >= 0);
  assert.deepEqual(diffs, Object.keys(corrigidos).map(Number));
  for (const trecho of ['482', '(vinte por cento)', 'baixa atenção', 'CONTRATADAS']) assert.ok(!ger.join('\n').includes(trecho), trecho);
});

test('regressão: formatação do original preservada (estilos, cabeçalho, rodapé, seções, parágrafos)', () => {
  const g = new PizZip(gerarContrato(exemplo()).buffer);
  const r = new PizZip(fs.readFileSync(path.join(raiz, 'referencia/CONTRATO - CLIENTE EXEMPLO DA SILVA.docx')));
  const norm = (s) => s.replace(/<\?xml[^>]*\?>/, '').replace(/\s+/g, ' ').replace(/> </g, '><').replace(/ xmlns:\w+="[^"]*"/g, '').trim();
  for (const f of ['word/styles.xml', 'word/numbering.xml', 'word/header1.xml', 'word/header2.xml', 'word/footer1.xml', 'word/footer2.xml', 'word/settings.xml', 'word/theme/theme1.xml', 'word/fontTable.xml']) {
    assert.equal(norm(g.file(f).asText()), norm(r.file(f).asText()), f);
  }
  assert.ok(Buffer.from(g.file('word/media/image1.png').asUint8Array()).equals(Buffer.from(r.file('word/media/image1.png').asUint8Array())), 'timbrado');
  const ppr = (z) => z.file('word/document.xml').asText().split('</w:p>').map((p) => (p.match(/<w:pPr>.*?<\/w:pPr>/s) || [''])[0].replace(/<w:rPr>.*<\/w:rPr>/s, ''));
  const sect = (z) => (z.file('word/document.xml').asText().match(/<w:sectPr[\s\S]*?<\/w:sectPr>/g) || []).map((s) => s.replace(/ w:rsid\w*="[^"]*"/g, ''));
  const a = ppr(g), b = ppr(r);
  const extra = a.findIndex((p, i) => p !== b[i]); // o parágrafo do "local, data" inserido
  assert.deepEqual(a.filter((_, i) => i !== extra), b);
  assert.deepEqual(sect(g), sect(r));
});

test('sem o CPF do representante no servidor não sai contrato', () => {
  const antes = process.env.CONTRATO_REP_CPF;
  delete process.env.CONTRATO_REP_CPF;
  try {
    assert.throws(() => montarCampos(exemplo()), (e) => e instanceof ErroValidacao && /CONTRATO_REP_CPF/.test(e.message));
  } finally {
    process.env.CONTRATO_REP_CPF = antes;
  }
});

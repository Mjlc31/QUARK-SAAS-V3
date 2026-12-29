import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import express from 'express';
import axios from 'axios';

// Banco de mentira: só social_posts, com os filtros que o servidor usa.
let linhas = [];
const banco = http.createServer((req, res) => {
  let corpo = '';
  req.on('data', (d) => { corpo += d; }).on('end', () => {
    const filtros = [...new URL(req.url, 'http://x').searchParams].filter(([k]) => !['select', 'order'].includes(k));
    const casam = linhas.filter((l) => filtros.every(([k, v]) =>
      v.startsWith('eq.') ? String(l[k]) === v.slice(3) : v.slice(4, -1).split(',').includes(l[k])));
    if (req.method === 'PATCH') casam.forEach((l) => Object.assign(l, JSON.parse(corpo)));
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify(casam));
  });
});
await new Promise((r) => banco.listen(0, '127.0.0.1', r));

const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'social-'));
process.env.SOCIAL_DATA_DIR = pasta;
process.env.SUPABASE_URL = `http://127.0.0.1:${banco.address().port}`;
process.env.SUPABASE_ANON_KEY = 'anon-de-teste';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'service-de-teste';
process.env.META_ACCESS_TOKEN = '';
const { default: router, processarAgendados } = await import('./social.js');

// Sem esperar os 3s entre consultas à Meta.
const relogio = globalThis.setTimeout;
globalThis.setTimeout = (fn, ms, ...a) => relogio(fn, ms === 3000 ? 0 : ms, ...a);

const app = express().use(express.json()).use(router).listen(0, '127.0.0.1');
await new Promise((r) => app.once('listening', r));
test.after(() => { app.close(); banco.close(); globalThis.setTimeout = relogio; fs.rmSync(pasta, { recursive: true, force: true }); });

const arquivo = (nome) => path.join(pasta, nome);
const gravar = (nome, dados) => fs.writeFileSync(arquivo(nome), JSON.stringify(dados));
const posts = () => JSON.parse(fs.readFileSync(arquivo('social_posts_store.json'), 'utf8'));
const conta = { id: 'acc_teste', username: 'teste', instagram_business_id: '1', access_token: 'token-falso', token_expires_at: null };
const horas = (n) => new Date(Date.now() + n * 3600000).toISOString();
const post = (id, extra = {}) => ({ id, account_id: 'acc_teste', media_urls: ['https://exemplo.invalid/v.mp4'], status: 'scheduled', scheduled_at: horas(-1), ...extra });
const chamar = async (method, rota, body) => {
  const r = await fetch(`http://127.0.0.1:${app.address().port}${rota}`, {
    method, headers: { 'content-type': 'application/json' }, body: body && JSON.stringify(body),
  });
  return { status: r.status, ...(await r.json()) };
};

/** Meta simulada: nenhuma chamada sai da máquina. */
function meta(t, { situacao = 'FINISHED', publicar, link = 'https://www.instagram.com/reel/REAL/' } = {}) {
  const chamadas = { publicacoes: 0, total: 0 };
  t.mock.method(axios, 'post', async (url) => {
    chamadas.total++;
    if (!url.endsWith('media_publish')) return { data: { id: 'container' } };
    chamadas.publicacoes++;
    return publicar ? publicar() : { data: { id: 'midia' } };
  });
  t.mock.method(axios, 'get', async (url, { params }) => {
    chamadas.total++;
    return { data: params.fields.startsWith('status') ? { status_code: situacao } : { permalink: link || undefined } };
  });
  return chamadas;
}

function preparar(lista, contas = [conta]) {
  gravar('social_posts_store.json', lista);
  gravar('social_accounts_store.json', contas);
  linhas = lista.map((p) => ({ post_key: p.id, status: p.status }));
}

test('publica só com confirmação, e grava o link real', async (t) => {
  meta(t);
  preparar([post('a')]);
  const r = await chamar('POST', '/posts/a/publish-now');
  assert.equal(r.status, 200);
  assert.equal(posts()[0].status, 'published');
  assert.equal(posts()[0].published_post_url, 'https://www.instagram.com/reel/REAL/');
  assert.equal(linhas[0].status, 'published');
});

test('sem link da Meta o campo fica vazio', async (t) => {
  meta(t, { link: null });
  preparar([post('a')]);
  await chamar('POST', '/posts/a/publish-now');
  assert.equal(posts()[0].published_post_url, null);
  assert.match(posts()[0].error_message, /não devolveu o link/);
});

const semResposta = () => Promise.reject(new Error('timeout'));
const recusa = () => Promise.reject(Object.assign(new Error('400'), { response: { status: 400, data: { error: { code: 190 } } } }));
for (const [caso, opcoes, lista, contas, motivo] of [
  ['vídeo recusado', { situacao: 'ERROR' }, [post('a')], [conta], /não aceitou o vídeo/],
  ['vídeo que não termina', { situacao: 'IN_PROGRESS' }, [post('a')], [conta], /não terminou/],
  ['token vencido', { publicar: recusa }, [post('a')], [conta], /acesso à conta expirou/],
  ['Meta sem resposta na publicação', { publicar: semResposta }, [post('a')], [conta], /Confira no Instagram/],
  ['resposta sem ID', { publicar: async () => ({ data: {} }) }, [post('a')], [conta], /Confira no Instagram/],
  ['sem conta', {}, [post('a')], [], /não está conectada/],
  ['conta removida', {}, [post('a', { account_id: 'acc_antiga' })], [conta], /não está conectada/],
  ['sem vídeo', {}, [post('a', { media_urls: [] })], [conta], /não tem um vídeo/],
]) {
  test(`falha vira erro visível, nunca publicado: ${caso}`, async (t) => {
    const chamadas = meta(t, opcoes);
    preparar(lista, contas);
    await processarAgendados();
    const [p] = posts();
    assert.equal(p.status, 'failed');
    assert.match(p.error_message, motivo);
    assert.equal(p.published_at, undefined);
    assert.equal(p.published_post_url, undefined);
    assert.equal(linhas[0].status, 'failed');
    const antes = chamadas.total;
    await processarAgendados(); // não tenta de novo sozinho
    assert.equal(chamadas.total, antes);
  });
}

test('vencido há mais de 24h espera a equipe; com menos, sai', async (t) => {
  const chamadas = meta(t);
  preparar([post('velho', { scheduled_at: '2026-10-28T21:00:00Z' }), post('limite', { scheduled_at: horas(-25) }), post('recente', { scheduled_at: horas(-23) }), post('futuro', { scheduled_at: horas(2) })]);
  await processarAgendados();
  assert.deepEqual(posts().map((p) => p.status), ['failed', 'failed', 'published', 'scheduled']);
  assert.equal(chamadas.publicacoes, 1);
  assert.match(posts()[0].error_message, /mais de 24 horas/);

  // A equipe pode publicar pelo botão ou reagendar.
  assert.equal((await chamar('POST', '/posts/velho/publish-now')).status, 200);
  const r = await chamar('PATCH', '/posts/limite', { scheduled_at: horas(5) });
  assert.equal(r.post.status, 'scheduled');
  assert.equal(r.post.error_message, null);
  assert.equal(linhas[1].status, 'scheduled');
});

test('dois cliques e o agendador juntos publicam uma vez só', async (t) => {
  const chamadas = meta(t);
  preparar([post('a')]);
  const [um, dois] = await Promise.all([chamar('POST', '/posts/a/publish-now'), chamar('POST', '/posts/a/publish-now'), processarAgendados()]);
  assert.equal(chamadas.publicacoes, 1);
  assert.ok([um.status, dois.status].filter((s) => s === 200).length <= 1);
  assert.equal((await chamar('POST', '/posts/a/publish-now')).status, 409);
  assert.equal(chamadas.publicacoes, 1);
});

test('outro processo já cuidando do post: não publica', async (t) => {
  const chamadas = meta(t);
  preparar([post('a')]);
  fs.writeFileSync(arquivo('.publicando-a'), '');
  assert.equal((await chamar('POST', '/posts/a/publish-now')).status, 409);
  fs.rmSync(arquivo('.publicando-a'));
  linhas[0].status = 'published'; // outra máquina publicou
  assert.equal((await chamar('POST', '/posts/a/publish-now')).status, 409);
  assert.equal(chamadas.total, 0);
});

test('o que a equipe faz durante uma volta do agendador não é desfeito', async (t) => {
  let soltar, chegou;
  const naMeta = new Promise((r) => { chegou = r; });
  const chamadas = meta(t, {
    // Só a primeira publicação (a do agendador) fica presa na Meta.
    publicar: () => chamadas.publicacoes > 1 ? { data: { id: 'midia' } }
      : new Promise((r) => { soltar = () => r({ data: { id: 'midia' } }); chegou(); }),
  });
  const vencido = { scheduled_at: horas(-72) };
  preparar([post('a'), post('b', vencido), post('c', vencido)]);
  linhas = []; // só no arquivo: sem a proteção do banco
  const volta = processarAgendados();
  await naMeta;
  assert.equal((await chamar('POST', '/posts/b/publish-now')).status, 200);
  await chamar('PATCH', '/posts/c', { scheduled_at: horas(24) });
  soltar();
  await volta;
  assert.deepEqual(posts().map((p) => p.status), ['published', 'published', 'scheduled']);
  assert.equal((await chamar('POST', '/posts/b/publish-now')).status, 409);
  assert.equal(chamadas.publicacoes, 2);
});

test('sem a credencial de servidor, nada sai sozinho', async (t) => {
  const chamadas = meta(t);
  preparar([post('a')]);
  await processarAgendados(null, { comServiceRole: false });
  assert.equal(posts()[0].status, 'failed');
  assert.match(posts()[0].error_message, /Use Publicar agora/);
  assert.equal(chamadas.total, 0);
  assert.equal((await chamar('POST', '/posts/a/publish-now')).status, 200);
});

test('publicação interrompida vira erro, sem repetir', async (t) => {
  const chamadas = meta(t);
  preparar([post('a', { status: 'publishing', publishing_since: horas(-1) })]);
  await processarAgendados();
  assert.equal(posts()[0].status, 'failed');
  assert.equal(chamadas.total, 0);
});

test('sem dado real, métricas e token ficam vazios', async () => {
  preparar([post('a', { status: 'published' })]);
  const { analytics } = await chamar('GET', '/analytics');
  assert.equal(analytics.totalViews, null);
  assert.equal(analytics.avgViews, null);
  assert.equal(analytics.engagementRate, null);
  assert.equal(analytics.bestReel, null);
  assert.deepEqual(analytics.tokenHealth, { status: 'unknown', daysRemaining: null, expiresAt: null });

  preparar([post('a', { status: 'published', views_count: 200, likes_count: 10 })], [{ ...conta, token_expires_at: horas(24 * 30 + 1) }]);
  const real = (await chamar('GET', '/analytics')).analytics;
  assert.deepEqual([real.totalViews, real.avgViews, real.engagementRate, real.tokenHealth.daysRemaining], [200, 200, '5.0%', 30]);
});

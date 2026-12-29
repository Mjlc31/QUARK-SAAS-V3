import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import express from 'express';
import axios from 'axios';

const banco = http.createServer((req, res) => {
  req.resume().on('end', () => { res.writeHead(200, { 'content-type': 'application/json' }); res.end('[]'); });
});
await new Promise((r) => banco.listen(0, '127.0.0.1', r));

const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'contas-'));
process.env.SOCIAL_DATA_DIR = pasta;
process.env.SUPABASE_URL = `http://127.0.0.1:${banco.address().port}`;
process.env.SUPABASE_ANON_KEY = 'anon-de-teste';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'service-de-teste';
process.env.META_ACCESS_TOKEN = 'SIGILO-ambiente';
process.env.META_APP_ID = '';
process.env.FACEBOOK_APP_ID = '';
const { default: router } = await import('./social.js');

const app = express().use(express.json()).use(router).listen(0, '127.0.0.1');
await new Promise((r) => app.once('listening', r));
test.after(() => { app.close(); banco.close(); fs.rmSync(pasta, { recursive: true, force: true }); });

const arquivo = path.join(pasta, 'social_accounts_store.json');
const guardada = { id: 'acc_teste', username: 'teste', avatar_url: 'a.png', media_count: 3, access_token: 'SIGILO-guardado', campo_novo: 'SIGILO-novo' };
const CAMPOS = ['avatar_url', 'id', 'media_count', 'username'];
const chamar = async (method, rota, body) => {
  const r = await fetch(`http://127.0.0.1:${app.address().port}${rota}`, {
    method, headers: { 'content-type': 'application/json' }, body: body && JSON.stringify(body),
  });
  const texto = await r.text();
  assert.doesNotMatch(texto, /SIGILO/, `${method} ${rota}`);
  return { status: r.status, texto, corpo: texto.startsWith('{') ? JSON.parse(texto) : null };
};

/** Meta simulada. */
const perfil = { id: '1', username: 'teste', media_count: 3, account_type: 'BUSINESS', access_token: 'SIGILO-meta', extra: 'SIGILO-extra' };
function meta(t, { erro = false } = {}) {
  t.mock.method(axios, 'get', async (url) => {
    if (erro) throw Object.assign(new Error('SIGILO-erro'), { response: { data: { error: { message: 'SIGILO-recusa' } } } });
    if (url.endsWith('me/accounts')) return { data: { data: [{ id: '9', access_token: 'SIGILO-pagina', instagram_business_account: perfil }] } };
    if (url.includes('oauth') || url.includes('refresh')) return { data: { access_token: 'SIGILO-novo', expires_in: 100 } };
    return { data: perfil };
  });
}

test('lista e conexões devolvem só os campos da tela', async (t) => {
  meta(t);
  fs.writeFileSync(arquivo, JSON.stringify([guardada]));
  const lista = await chamar('GET', '/accounts');
  assert.deepEqual(Object.keys(lista.corpo.accounts[0]).sort(), CAMPOS);
  assert.equal(lista.corpo.accounts[0].username, 'teste');

  const direta = await chamar('POST', '/connect', {});
  assert.deepEqual(Object.keys(direta.corpo.data.account).sort(), CAMPOS);

  const manual = await chamar('POST', '/accounts/connect-token', { token: 'SIGILO-digitado' });
  assert.deepEqual(Object.keys(manual.corpo.account).sort(), CAMPOS);

  assert.equal((await chamar('DELETE', '/accounts/acc_teste')).status, 200);
});

test('retorno do login e renovação não devolvem dados guardados', async (t) => {
  meta(t);
  process.env.META_APP_ID = 'app';
  process.env.META_APP_SECRET = 'SIGILO-app';
  t.after(() => { process.env.META_APP_ID = ''; delete process.env.META_APP_SECRET; });
  fs.writeFileSync(arquivo, JSON.stringify([guardada]));
  assert.match((await chamar('GET', '/callback/instagram?code=x')).texto, /@teste Conectado/);

  const renovacao = await chamar('POST', '/token/refresh', {});
  assert.equal(renovacao.corpo.success, true);
  assert.ok(renovacao.corpo.expires_at);
});

test('erros têm mensagem fixa', async (t) => {
  meta(t, { erro: true });
  for (const [rota, status] of [['/connect', 500], ['/accounts/connect-token', 400], ['/token/refresh', 400]]) {
    const r = await chamar('POST', rota, {});
    assert.equal(r.status, status, rota);
    assert.equal(r.corpo.success, false);
  }
});
  assert.equal((await chamar('GET', '/accounts')).status, 200);
});

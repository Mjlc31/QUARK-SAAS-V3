import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import express from 'express';

// Storage de mentira: aceita ou recusa, e guarda o Authorization recebido.
let recusar = false, auth = '';
const storage = http.createServer((req, res) => {
  auth = req.headers.authorization;
  req.resume().on('end', () => {
    res.writeHead(recusar ? 403 : 200, { 'content-type': 'application/json' });
    res.end(JSON.stringify(recusar ? { statusCode: '403', error: 'Unauthorized', message: 'recusado' } : { Key: 'social-media/x', Id: '1' }));
  });
});

test('upload-media usa a sessão do usuário e devolve erro quando o Storage recusa', async (t) => {
  await new Promise((r) => storage.listen(0, '127.0.0.1', r));
  process.env.SUPABASE_URL = `http://127.0.0.1:${storage.address().port}`;
  process.env.SUPABASE_ANON_KEY = 'anon-de-teste';
  delete process.env.SUPABASE_SERVICE_ROLE_KEY;
  const { default: router } = await import('./social.js');
  const app = express().use(express.json()).use(router).listen(0, '127.0.0.1');
  await new Promise((r) => app.once('listening', r));
  t.after(() => { app.close(); storage.close(); });
  const enviar = () => fetch(`http://127.0.0.1:${app.address().port}/upload-media`, {
    method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer token-do-usuario' },
    body: JSON.stringify({ file_data: 'aGVsbG8=', filename: 'a.png', mime_type: 'image/png' }),
  });

  const ok = await enviar(), corpo = await ok.json();
  assert.equal(ok.status, 200);
  assert.equal(auth, 'Bearer token-do-usuario');
  assert.match(corpo.url, /\/storage\/v1\/object\/public\/social-media\/uploads\//);

  recusar = true;
  const erro = await enviar(), falha = await erro.json();
  assert.equal(erro.status, 502);
  assert.equal(falha.success, false);
  assert.equal(falha.url, undefined);
});

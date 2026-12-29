import express from 'express';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import axios from 'axios';
import { GoogleGenerativeAI } from '@google/generative-ai';
import { supabase, supabaseAs, hasServiceRoleKey, SUPABASE_ANON_KEY } from '../services/supabase.js';
import { maceioDay } from '../dates.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const router = express.Router();

const DATA_DIR = process.env.SOCIAL_DATA_DIR || path.resolve(__dirname, '../data');
const ACCOUNTS_FILE = path.join(DATA_DIR, 'social_accounts_store.json');
const POSTS_FILE = path.join(DATA_DIR, 'social_posts_store.json');
const UPLOADS_DIR = path.resolve(__dirname, '../uploads/social');

// Garante que o diretório de uploads local existe
if (!fs.existsSync(UPLOADS_DIR)) {
  fs.mkdirSync(UPLOADS_DIR, { recursive: true });
}

// Helper para ler arquivos locais
function readJson(filePath, defaultValue = []) {
  try {
    if (fs.existsSync(filePath)) {
      const data = fs.readFileSync(filePath, 'utf8');
      return JSON.parse(data);
    }
  } catch (err) {
    console.error(`[SocialAPI] Erro ao ler ${filePath}:`, err.message);
  }
  return defaultValue;
}

// Helper para salvar arquivos locais
function writeJson(filePath, data) {
  try {
    fs.writeFileSync(filePath, JSON.stringify(data, null, 2), 'utf8');
  } catch (err) {
    console.error(`[SocialAPI] Erro ao escrever ${filePath}:`, err.message);
  }
}

// Inicializa Gemini para auxílio em legendas
const GEMINI_KEY = process.env.GEMINI_API_KEY || process.env.VITE_GOOGLE_AI_KEY;
let geminiClient = null;
if (GEMINI_KEY && !GEMINI_KEY.includes('mock')) {
  try {
    geminiClient = new GoogleGenerativeAI(GEMINI_KEY);
  } catch (e) {
    console.warn('[SocialAPI] Falha ao inicializar Gemini:', e.message);
  }
}

// Token padrão configurado no .env
const DEFAULT_META_TOKEN = process.env.META_ACCESS_TOKEN || '';
let lastAccountsSyncTime = 0;

// ─── 0. MOTOR OFICIAL DE PUBLICAÇÃO DE REELS (Meta Container API) ───────────
export async function publishReelToMeta(post, account = null) {
  const token = account?.access_token || DEFAULT_META_TOKEN;
  const igUserId = account?.instagram_business_id;

  if (!token) {
    throw falha('Nenhum acesso à Meta configurado. Conecte o Instagram de novo.');
  }

  const mediaUrl = post.media_urls?.[0];
  if (!mediaUrl) {
    throw falha('O post não tem um vídeo com endereço válido.');
  }

  console.log(`[MetaReels] Iniciando publicação oficial de Reel no Instagram para @${account?.username || 'quarkenergia'}...`);
  console.log(`[MetaReels] Mídia: ${mediaUrl.substring(0, 60)}...`);

  const isDirectIgToken = token.startsWith('IGAAN');
  const containerEndpoint = isDirectIgToken
    ? 'https://graph.instagram.com/v19.0/me/media'
    : `https://graph.facebook.com/v19.0/${igUserId}/media`;

  // 1. Criar o Container de Vídeo
  const containerParams = {
    media_type: 'REELS',
    video_url: mediaUrl,
    caption: post.caption || 'Publicado via Quark Social Studio',
    share_to_feed: true,
    access_token: token
  };

  const containerResp = await axios.post(containerEndpoint, null, {
    params: containerParams,
    timeout: 20000
  });

  const containerId = containerResp.data?.id;
  if (!containerId) {
    throw new Error('Meta Graph API não retornou ID de container para o vídeo.');
  }
  console.log(`[MetaReels] Container criado com sucesso: ${containerId}. Aguardando codificação nos servidores da Meta...`);

  // 2. Polling de status do container até status_code === 'FINISHED' (ou timeout de 60s)
  const statusEndpoint = isDirectIgToken
    ? `https://graph.instagram.com/v19.0/${containerId}`
    : `https://graph.facebook.com/v19.0/${containerId}`;

  let isReady = false;
  let attempts = 0;
  while (!isReady && attempts < 20) {
    await new Promise(r => setTimeout(r, 3000));
    attempts++;
    let checkResp;
    try {
      checkResp = await axios.get(statusEndpoint, {
        params: { fields: 'status_code,status', access_token: token },
        timeout: 10000
      });
    } catch (checkErr) {
      if (attempts >= 20) throw checkErr;
      continue;
    }
    const statusCode = checkResp.data?.status_code;
    console.log(`[MetaReels] Polling container ${containerId} [${attempts}/20]: ${statusCode}`);

    if (statusCode === 'FINISHED') isReady = true;
    else if (statusCode === 'ERROR' || statusCode === 'EXPIRED') {
      throw falha('A Meta não aceitou o vídeo.');
    }
  }
  if (!isReady) throw falha('A Meta não terminou de processar o vídeo. Nada foi publicado.');

  // 3. Publicar o Container no ar
  const publishEndpoint = isDirectIgToken
    ? 'https://graph.instagram.com/v19.0/me/media_publish'
    : `https://graph.facebook.com/v19.0/${igUserId}/media_publish`;

  // Daqui em diante, sem resposta clara não dá para saber se o post saiu.
  const incerto = 'A Meta não confirmou a publicação. Confira no Instagram antes de tentar de novo.';
  let publishResp;
  try {
    publishResp = await axios.post(publishEndpoint, null, {
      params: {
        creation_id: containerId,
        access_token: token
      },
      timeout: 20000
    });
  } catch (err) {
    if (!err.response || err.response.status >= 500) throw falha(incerto);
    throw err;
  }

  const publishedMediaId = publishResp.data?.id;
  if (!publishedMediaId) throw falha(incerto);
  console.log(`[MetaReels] Reels publicado. Media ID: ${publishedMediaId}`);

  // 4. Buscar Permalink do post publicado
  let livePermalink = null;
  try {
    const mediaInfoResp = await axios.get(
      isDirectIgToken
        ? `https://graph.instagram.com/v19.0/${publishedMediaId}`
        : `https://graph.facebook.com/v19.0/${publishedMediaId}`,
      {
        params: { fields: 'permalink,timestamp', access_token: token },
        timeout: 10000
      }
    );
    livePermalink = mediaInfoResp.data?.permalink || null;
  } catch (e) {
    console.warn('[MetaReels] Aviso ao buscar permalink ao vivo:', e.message);
  }

  return {
    success: true,
    container_id: containerId,
    live_media_id: publishedMediaId,
    published_post_url: livePermalink
  };
}

/** Toda conta que sai numa resposta passa por aqui: só o que a tela usa. */
const CAMPOS_DA_CONTA = ['id', 'username', 'avatar_url', 'media_count'];
const contaParaTela = (conta) => Object.fromEntries(CAMPOS_DA_CONTA.map((campo) => [campo, conta?.[campo] ?? null]));

// ─── 1. LISTAR CONTAS CONECTADAS ─────────────────────────────────────────────
router.get('/accounts', async (req, res) => {
  try {
    let accounts = readJson(ACCOUNTS_FILE, []);
    const now = Date.now();

    // Sincroniza métricas da conta principal se já conectada e o token do .env estiver ativo (cache de 2 minutos)
    if (DEFAULT_META_TOKEN && accounts.length > 0 && now - lastAccountsSyncTime > 120000) {
      try {
        const resp = await axios.get(
          `https://graph.instagram.com/me?fields=id,username,account_type,media_count&access_token=${DEFAULT_META_TOKEN}`,
          { timeout: 5000 }
        );
        if (resp.data && resp.data.id) {
          const liveData = resp.data;
          const idx = accounts.findIndex(a => a.username === liveData.username || a.instagram_business_id === liveData.id);

          if (idx >= 0 && accounts[idx].media_count !== liveData.media_count) {
            accounts[idx].media_count = liveData.media_count || accounts[idx].media_count;
            accounts[idx].updated_at = new Date().toISOString();
            writeJson(ACCOUNTS_FILE, accounts);

            // Persiste no Supabase
            try {
              await supabase.from('social_accounts').update({
                media_count: accounts[idx].media_count,
                updated_at: accounts[idx].updated_at
              }).eq('username', accounts[idx].username);
            } catch (_) {}
          }
          lastAccountsSyncTime = now;
        }
      } catch (graphErr) {
        console.warn('[SocialAPI] Erro ao sincronizar Graph API ao vivo:', graphErr.message);
      }
    }

    res.json({ success: true, accounts: accounts.map(contaParaTela) });
  } catch (error) {
    console.error('[SocialAPI] Erro ao buscar contas:', error.message);
    res.status(500).json({ success: false, error: 'Não foi possível buscar as contas.' });
  }
});

// ─── 2. CONEXÃO ESTILO CUT.PRO (OAuth ou Quick Connect) ──────────────────────
router.post('/connect', async (req, res) => {
  try {
    const { type = 'instagram', from = '' } = req.body || {};
    const appId = process.env.META_APP_ID || process.env.FACEBOOK_APP_ID;
    const redirectUri = process.env.META_REDIRECT_URI || `${req.protocol}://${req.get('host')}/api/social/callback/instagram`;

    // Se as credenciais OAuth de App estiverem configuradas, retorna a AuthUrl oficial da Meta
    if (appId) {
      const scopes = [
        'instagram_basic',
        'instagram_content_publish',
        'instagram_manage_insights',
        'pages_show_list',
        'pages_read_engagement'
      ].join(',');

      const state = Buffer.from(JSON.stringify({ from, timestamp: Date.now() })).toString('base64');
      const authUrl = `https://www.facebook.com/v19.0/dialog/oauth?client_id=${appId}&redirect_uri=${encodeURIComponent(redirectUri)}&scope=${scopes}&response_type=code&state=${state}`;

      return res.json({
        success: true,
        data: { AuthUrl: authUrl, type: 'oauth' }
      });
    }

    // Se o token já está configurado no .env, realiza a conexão instantânea de alta performance
    if (DEFAULT_META_TOKEN) {
      const resp = await axios.get(
        `https://graph.instagram.com/me?fields=id,username,account_type,media_count&access_token=${DEFAULT_META_TOKEN}`,
        { timeout: 7000 }
      );
      const acc = {
        id: `acc_${resp.data.username || 'quarkenergia'}`,
        platform: 'instagram',
        account_name: 'Quark Energia Solar',
        username: resp.data.username || 'quarkenergia',
        avatar_url: 'https://images.unsplash.com/photo-1509391365360-2e959784a276?w=200&auto=format&fit=crop&q=80',
        instagram_business_id: resp.data.id,
        account_type: resp.data.account_type || 'BUSINESS',
        media_count: resp.data.media_count ?? null,
        followers_count: null,
        status: 'connected',
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString()
      };

      const accounts = readJson(ACCOUNTS_FILE, []);
      const exists = accounts.find(a => a.username === acc.username);
      if (!exists) {
        accounts.push(acc);
      } else {
        Object.assign(exists, acc);
      }
      writeJson(ACCOUNTS_FILE, accounts);

      try {
        await supabase.from('social_accounts').upsert({
          account_name: acc.account_name,
          username: acc.username,
          avatar_url: acc.avatar_url,
          instagram_business_id: acc.instagram_business_id,
          media_count: acc.media_count,
          followers_count: acc.followers_count,
          status: 'connected'
        }, { onConflict: 'username' });
      } catch (_) {}

      return res.json({
        success: true,
        data: {
          connected: true,
          account: contaParaTela(acc),
          message: 'Conta @quarkenergia conectada e sincronizada com sucesso!'
        }
      });
    }

    // Fallback: Solicita inserção manual ou configuração rápida
    res.json({
      success: true,
      data: {
        requiresToken: true,
        message: 'Insira o Access Token da Meta ou configure META_APP_ID no .env'
      }
    });
  } catch (error) {
    console.error('[SocialAPI] Erro ao iniciar conexão:', error.message);
    res.status(500).json({ success: false, error: 'Não foi possível conectar a conta.' });
  }
});

// ─── 2.1 OAUTH CALLBACK DA META (Cut.Pro Callback Handler) ──────────────────
router.get('/callback/instagram', async (req, res) => {
  try {
    const { code, state, error, error_reason, error_description } = req.query;

    let fromUrl = '/social-studio';
    if (state) {
      try {
        const decoded = JSON.parse(Buffer.from(String(state), 'base64').toString('utf8'));
        if (
          typeof decoded?.from === 'string' &&
          decoded.from.startsWith('/') &&
          !decoded.from.startsWith('//') &&
          !/[\\"'<>]/.test(decoded.from)
        ) {
          fromUrl = decoded.from;
        }
      } catch (_) {}
    }

    if (error || !code) {
      console.warn('[SocialOAuth] Conexão cancelada ou erro no OAuth:', error, error_description);
      const sep = fromUrl.includes('?') ? '&' : '?';
      return res.redirect(`${fromUrl}${sep}error=${encodeURIComponent(error_description || error || 'Conexão cancelada pelo usuário')}`);
    }

    const appId = process.env.META_APP_ID || process.env.FACEBOOK_APP_ID;
    const appSecret = process.env.META_APP_SECRET || process.env.FACEBOOK_APP_SECRET;
    const redirectUri = process.env.META_REDIRECT_URI || `${req.protocol}://${req.get('host')}/api/social/callback/instagram`;

    if (!appId || !appSecret) {
      const sep = fromUrl.includes('?') ? '&' : '?';
      return res.redirect(`${fromUrl}${sep}error=${encodeURIComponent('META_APP_ID ou META_APP_SECRET ausentes no arquivo .env')}`);
    }

    // 1. Troca o code por Short-Lived Access Token
    const tokenResp = await axios.get('https://graph.facebook.com/v19.0/oauth/access_token', {
      timeout: 15000,
      params: {
        client_id: appId,
        client_secret: appSecret,
        redirect_uri: redirectUri,
        code
      }
    });

    const shortLivedToken = tokenResp.data?.access_token;
    if (!shortLivedToken) {
      throw new Error('Falha ao obter token de acesso inicial da Meta.');
    }

    // 2. Troca por Long-Lived Token (Válido por 60 dias)
    const longLivedResp = await axios.get('https://graph.facebook.com/v19.0/oauth/access_token', {
      timeout: 15000,
      params: {
        grant_type: 'fb_exchange_token',
        client_id: appId,
        client_secret: appSecret,
        fb_exchange_token: shortLivedToken
      }
    });

    const longLivedToken = longLivedResp.data?.access_token || shortLivedToken;
    const expiresIn = longLivedResp.data?.expires_in;
    const tokenExpiresAt = expiresIn ? new Date(Date.now() + expiresIn * 1000).toISOString() : null;

    // 3. Descobre a conta de Instagram conectada à página do Facebook
    const accountsResp = await axios.get('https://graph.facebook.com/v19.0/me/accounts', {
      timeout: 15000,
      params: {
        fields: 'id,name,access_token,instagram_business_account{id,username,name,profile_picture_url,followers_count,media_count}',
        access_token: longLivedToken
      }
    });

    let targetAccount = null;
    const pages = accountsResp.data?.data || [];
    for (const page of pages) {
      if (page.instagram_business_account) {
        const ig = page.instagram_business_account;
        targetAccount = {
          id: `acc_${ig.username || ig.id}`,
          platform: 'instagram',
          account_name: ig.name || page.name || 'Quark Energia Solar',
          username: ig.username,
          avatar_url: ig.profile_picture_url || 'https://images.unsplash.com/photo-1509391365360-2e959784a276?w=200&auto=format&fit=crop&q=80',
          instagram_business_id: ig.id,
          facebook_page_id: page.id,
          access_token: page.access_token || longLivedToken,
          token_expires_at: tokenExpiresAt,
          followers_count: ig.followers_count ?? null,
          media_count: ig.media_count ?? null,
          status: 'connected',
          updated_at: new Date().toISOString()
        };
        break;
      }
    }

    // Fallback: se não encontrou via pages, tenta no endpoint do Instagram Basic Display
    if (!targetAccount) {
      const igDirectResp = await axios.get('https://graph.instagram.com/me', {
        params: {
          fields: 'id,username,account_type,media_count',
          access_token: longLivedToken
        }
      });
      if (igDirectResp.data?.id) {
        targetAccount = {
          id: `acc_${igDirectResp.data.username || igDirectResp.data.id}`,
          platform: 'instagram',
          account_name: 'Quark Energia Solar',
          username: igDirectResp.data.username,
          avatar_url: 'https://images.unsplash.com/photo-1509391365360-2e959784a276?w=200&auto=format&fit=crop&q=80',
          instagram_business_id: igDirectResp.data.id,
          access_token: longLivedToken,
          token_expires_at: tokenExpiresAt,
          media_count: igDirectResp.data.media_count ?? null,
          followers_count: null,
          status: 'connected',
          updated_at: new Date().toISOString()
        };
      }
    }

    if (!targetAccount) {
      throw new Error('Nenhuma conta comercial do Instagram vinculada à sua página do Facebook foi encontrada.');
    }

    // Salva localmente
    const accounts = readJson(ACCOUNTS_FILE, []);
    const idx = accounts.findIndex(a => a.username === targetAccount.username);
    if (idx >= 0) {
      accounts[idx] = { ...accounts[idx], ...targetAccount };
    } else {
      accounts.unshift(targetAccount);
    }
    writeJson(ACCOUNTS_FILE, accounts);

    // Salva no Supabase
    try {
      await supabase.from('social_accounts').upsert({
        account_name: targetAccount.account_name,
        username: targetAccount.username,
        avatar_url: targetAccount.avatar_url,
        instagram_business_id: targetAccount.instagram_business_id,
        facebook_page_id: targetAccount.facebook_page_id,
        access_token: targetAccount.access_token,
        token_expires_at: targetAccount.token_expires_at,
        followers_count: targetAccount.followers_count,
        media_count: targetAccount.media_count,
        status: 'connected'
      }, { onConflict: 'username' });
    } catch (_) {}

    const sep = fromUrl.includes('?') ? '&' : '?';
    const safeUsername = String(targetAccount.username || '').replace(/[^a-zA-Z0-9._-]/g, '');
    const redirectUrl = `${fromUrl}${sep}connected=success&username=${encodeURIComponent(safeUsername)}`;

    return res.send(`
      <!DOCTYPE html>
      <html>
      <head>
        <meta charset="utf-8">
        <title>Conexão Meta Realizada</title>
        <style>
          body { background: #09090b; color: #84cc16; font-family: system-ui, -apple-system, sans-serif; display: flex; align-items: center; justify-content: center; height: 100vh; margin: 0; }
          .card { text-align: center; padding: 2.5rem; background: rgba(255,255,255,0.03); border: 1px solid rgba(132, 204, 22, 0.3); border-radius: 1.5rem; box-shadow: 0 20px 25px -5px rgba(0,0,0,0.5); max-width: 400px; }
          h2 { margin: 0 0 0.5rem 0; font-size: 1.25rem; font-weight: 700; color: #ffffff; }
          p { margin: 0; color: #a1a1aa; font-size: 0.875rem; }
        </style>
      </head>
      <body>
        <div class="card">
          <h2>🎉 @${safeUsername} Conectado!</h2>
          <p>Conexão com a Meta Graph API estabelecida com sucesso. Retornando ao Quark Social Studio...</p>
        </div>
        <script>
          const safeUser = ${JSON.stringify(safeUsername)};
          const safeRedirect = ${JSON.stringify(redirectUrl)};
          if (window.opener) {
            try {
              window.opener.postMessage({ type: 'META_AUTH_SUCCESS', username: safeUser }, window.location.origin);
            } catch (e) {}
            setTimeout(() => window.close(), 1000);
          } else {
            window.location.href = safeRedirect;
          }
        </script>
      </body>
      </html>
    `);
  } catch (err) {
    console.error('[SocialOAuth] Erro fatal no callback:', err.response?.data || err.message);
    res.redirect(`/social-studio?error=${encodeURIComponent(err.response?.data?.error?.message || err.message || 'Falha ao autenticar com a Meta')}`);
  }
});

// ─── 2.2 UPLOAD DE MÍDIA PARA HOSPEDAGEM PÚBLICA (Para Reels da Meta) ───────
router.post('/upload-media', async (req, res) => {
  try {
    const { file_data, filename = 'video.mp4', mime_type = 'video/mp4' } = req.body;
    const allowedMimes = new Set(['video/mp4', 'video/quicktime', 'image/jpeg', 'image/png', 'image/webp']);
    const cleanMime = String(mime_type).toLowerCase().trim();
    if (!file_data || typeof file_data !== 'string') {
      return res.status(400).json({ success: false, error: 'Dados do arquivo de vídeo ausentes.' });
    }
    if (!allowedMimes.has(cleanMime)) {
      return res.status(400).json({ success: false, error: 'Tipo de mídia não suportado.' });
    }

    const base64Data = file_data.replace(/^data:[^;]+;base64,/, '');
    const buffer = Buffer.from(base64Data, 'base64');
    if (buffer.length > 50 * 1024 * 1024) {
      return res.status(413).json({ success: false, error: 'Arquivo excede o limite de 50 MB.' });
    }
    const cleanFilename = `${Date.now()}_${crypto.randomBytes(4).toString('hex')}_${String(filename).replace(/[^a-zA-Z0-9._-]/g, '_')}`;

    // Envia com a sessão de quem está logado (requireTeam já validou o token).
    const token = req.headers.authorization?.replace(/^Bearer\s+/i, '');
    const bucket = supabaseAs(token).storage.from('social-media');
    const { error: uploadErr } = await bucket.upload(`uploads/${cleanFilename}`, buffer, {
      contentType: cleanMime,
      upsert: false
    });
    if (uploadErr) {
      console.warn('[SocialAPI] Storage recusou o envio:', uploadErr.message);
      return res.status(502).json({ success: false, error: 'Não foi possível salvar o arquivo. Entre novamente e tente de novo.' });
    }
    const publicUrl = bucket.getPublicUrl(`uploads/${cleanFilename}`).data.publicUrl;

    res.json({
      success: true,
      url: publicUrl,
      filename: cleanFilename,
      size: buffer.length,
      mime_type
    });
  } catch (error) {
    console.error('[SocialAPI] Erro no upload de mídia:', error);
    res.status(500).json({ success: false, error: 'Falha no envio do arquivo.' });
  }
});

// ─── 2.3 RENOVAÇÃO DO TOKEN DE 60 DIAS (Long-Lived Token Refresh) ───────────
router.post('/token/refresh', async (req, res) => {
  try {
    const { token } = req.body;
    const tokenToRefresh = token || DEFAULT_META_TOKEN;
    if (!tokenToRefresh) {
      return res.status(400).json({ success: false, error: 'Token de acesso não informado.' });
    }

    const refreshResp = await axios.get('https://graph.instagram.com/refresh_access_token', {
      params: {
        grant_type: 'ig_refresh_token',
        access_token: tokenToRefresh
      },
      timeout: 8000
    });

    const expiresIn = refreshResp.data?.expires_in;
    const newExpiresAt = expiresIn ? new Date(Date.now() + expiresIn * 1000).toISOString() : null;

    res.json({
      success: true,
      expires_at: newExpiresAt,
      message: 'Token renovado por mais 60 dias com sucesso!'
    });
  } catch (err) {
    console.error('[SocialAPI] Erro ao renovar token:', err.response?.data || err.message);
    res.status(400).json({
      success: false,
      error: 'Falha ao renovar token com a Meta.'
    });
  }
});

// ─── 2.4 WEBHOOK HANDSHAKE DA META ──────────────────────────────────────────
router.get('/webhook', (req, res) => {
  const mode = req.query['hub.mode'];
  const token = req.query['hub.verify_token'];
  const challenge = req.query['hub.challenge'];
  const verifyToken = process.env.INSTA_VERIFY_TOKEN || 'quark_insta_token';

  if (mode === 'subscribe' && token === verifyToken) {
    console.log('[MetaWebhook] Handshake de verificação aceito pela Meta!');
    return res.status(200).send(challenge);
  }
  return res.status(403).send('Forbidden');
});

router.post('/webhook', (req, res) => {
  const appSecret = process.env.META_APP_SECRET || process.env.FACEBOOK_APP_SECRET;
  const sigHeader = req.get('x-hub-signature-256');
  if (appSecret) {
    if (!sigHeader || !req.rawBody) {
      return res.status(401).send('Missing signature');
    }
    const expected = 'sha256=' + crypto.createHmac('sha256', appSecret).update(req.rawBody).digest('hex');
    const a = Buffer.from(sigHeader);
    const b = Buffer.from(expected);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      return res.status(403).send('Invalid signature');
    }
  }
  const body = req.body;
  console.log('[MetaWebhook] Evento recebido da Meta');
  const io = req.app.get('io');
  if (io) {
    io.emit('social_meta_event', body);
  }
  res.status(200).send('EVENT_RECEIVED');
});

// ─── 3. CONEXÃO MANUAL VIA ACCESS TOKEN (Para Criadores e Agências) ─────────
router.post('/accounts/connect-token', async (req, res) => {
  try {
    const { token, account_name } = req.body;
    const tokenToUse = token || DEFAULT_META_TOKEN;

    if (!tokenToUse) {
      return res.status(400).json({ success: false, error: 'Token de acesso não informado.' });
    }

    const resp = await axios.get(
      `https://graph.instagram.com/me?fields=id,username,account_type,media_count&access_token=${tokenToUse}`,
      { timeout: 7000 }
    );

    const liveData = resp.data;
    if (!liveData || !liveData.id) {
      return res.status(400).json({ success: false, error: 'Token inválido ou expirado pela Meta.' });
    }

    const accounts = readJson(ACCOUNTS_FILE, []);
    const newAccount = {
      id: `acc_${liveData.username}_${Date.now()}`,
      platform: 'instagram',
      account_name: account_name || 'Quark Energia Solar',
      username: liveData.username,
      avatar_url: 'https://images.unsplash.com/photo-1509391365360-2e959784a276?w=200&auto=format&fit=crop&q=80',
      instagram_business_id: liveData.id,
      account_type: liveData.account_type || 'BUSINESS',
      media_count: liveData.media_count ?? null,
      followers_count: null,
      status: 'connected',
      updated_at: new Date().toISOString()
    };

    const existingIdx = accounts.findIndex(a => a.username === liveData.username);
    if (existingIdx >= 0) {
      accounts[existingIdx] = { ...accounts[existingIdx], ...newAccount };
    } else {
      accounts.unshift(newAccount);
    }

    writeJson(ACCOUNTS_FILE, accounts);

    try {
      await supabase.from('social_accounts').upsert({
        account_name: newAccount.account_name,
        username: newAccount.username,
        avatar_url: newAccount.avatar_url,
        instagram_business_id: newAccount.instagram_business_id,
        media_count: newAccount.media_count,
        followers_count: newAccount.followers_count,
        status: 'connected'
      }, { onConflict: 'username' });
    } catch (_) {}

    res.json({ success: true, account: contaParaTela(newAccount) });
  } catch (error) {
    console.error('[SocialAPI] Erro ao validar token:', error.response?.data || error.message);
    res.status(400).json({
      success: false,
      error: 'Falha ao validar o token com a Meta.'
    });
  }
});

// ─── 4. DESCONECTAR CONTA ───────────────────────────────────────────────────
router.delete('/accounts/:id', async (req, res) => {
  try {
    const { id } = req.params;
    let accounts = readJson(ACCOUNTS_FILE, []);
    accounts = accounts.filter(a => a.id !== id && a.username !== id);
    writeJson(ACCOUNTS_FILE, accounts);

    try {
      await supabase.from('social_accounts').delete().eq('username', id);
    } catch (_) {}

    res.json({ success: true, message: 'Conta desconectada com sucesso.' });
  } catch (error) {
    console.error('[SocialAPI] Erro ao desconectar conta:', error.message);
    res.status(500).json({ success: false, error: 'Não foi possível desconectar a conta.' });
  }
});

// ─── 5. LISTAR POSTS (Agendados, Fila e Feed Publicado) ──────────────────────
router.get('/posts', async (req, res) => {
  try {
    const { status, include_live } = req.query;
    let posts = [];

    // Tenta carregar do Supabase primeiro (persistência real em nuvem)
    try {
      let query = supabase.from('social_posts').select('*').order('scheduled_at', { ascending: false });
      if (status && status !== 'all') {
        query = query.eq('status', status);
      }
      const { data: dbPosts, error: dbErr } = await query;
      if (!dbErr && dbPosts && dbPosts.length > 0) {
        posts = dbPosts.map(p => ({
          id: p.post_key || p.id,
          db_id: p.id,
          account_id: p.account_username ? `acc_${p.account_username}` : 'acc_quarkenergia_main',
          caption: p.caption,
          media_urls: p.media_urls || [],
          thumbnail_url: p.thumbnail_url || (p.media_urls?.[0] || ''),
          media_type: p.media_type || 'REELS',
          status: p.status,
          scheduled_at: p.scheduled_at,
          published_at: p.published_at,
          published_post_url: p.published_post_url,
          views_count: p.metadata?.views_count ?? null,
          likes_count: p.metadata?.likes_count ?? null,
          error_message: p.error_message,
          created_at: p.created_at
        }));
      }
    } catch (e) {
      console.warn('[SocialAPI] Fallback para arquivo local de posts:', e.message);
    }

    // Se o Supabase estiver indisponível ou vazio, recorre ao JSON local
    if (posts.length === 0) {
      posts = readJson(POSTS_FILE, []);
      if (status && status !== 'all') {
        posts = posts.filter(p => p.status === status);
      }
    }

    // Sincroniza feed oficial do Instagram ao vivo se solicitado ou se a lista estiver vazia
    if ((include_live === 'true' || posts.length === 0) && DEFAULT_META_TOKEN) {
      try {
        const liveMediaResp = await axios.get(
          `https://graph.instagram.com/me/media?fields=id,caption,media_type,media_url,permalink,timestamp,thumbnail_url&limit=12&access_token=${DEFAULT_META_TOKEN}`,
          { timeout: 8000 }
        );

        if (liveMediaResp.data && Array.isArray(liveMediaResp.data.data)) {
          const livePosts = liveMediaResp.data.data.map(m => ({
            id: `ig_${m.id}`,
            account_id: 'acc_quarkenergia_main',
            caption: m.caption || 'Publicação no Instagram @quarkenergia',
            media_urls: [m.media_url || m.thumbnail_url],
            thumbnail_url: m.thumbnail_url || m.media_url,
            media_type: m.media_type === 'VIDEO' ? 'REELS' : 'IMAGE',
            status: 'published',
            scheduled_at: m.timestamp,
            published_at: m.timestamp,
            published_post_url: m.permalink,
            views_count: null,
            likes_count: null,
            is_live_synced: true,
            created_at: m.timestamp
          }));

          const existingIds = new Set(posts.map(p => p.id));
          for (const lp of livePosts) {
            if (!existingIds.has(lp.id)) {
              posts.push(lp);
            }
          }
        }
      } catch (err) {
        console.warn('[SocialAPI] Erro ao sincronizar mídia do Instagram:', err.message);
      }
    }

    if (status && status !== 'all') {
      posts = posts.filter(p => p.status === status);
    }

    posts.sort((a, b) => new Date(b.scheduled_at || b.created_at) - new Date(a.scheduled_at || a.created_at));

    res.json({ success: true, posts });
  } catch (error) {
    console.error('[SocialAPI] Erro ao buscar posts:', error);
    res.status(500).json({ success: false, error: error.message });
  }
});

// ─── 6. AGENDAMENTO EM MASSA (Bulk Video Scheduler Cut.Pro) ─────────────────
/** Instante de cada post do lote. Dia e hora são os de Maceió, seja qual for o fuso do servidor. */
export function horariosDoLote(total, config, now = new Date()) {
  const { start_date: startDate, time_of_day: timeOfDay, interval_hours: intervalHours } = config || {};
  const [h, m] = String(timeOfDay || '').split(':').map((v) => (v === '' ? NaN : Number(v)));
  const hora = Number.isInteger(h) && h >= 0 && h <= 23 ? h : 18;
  const minuto = Number.isInteger(m) && m >= 0 && m <= 59 ? m : 0;
  // Maceió não tem horário de verão: UTC-3 o ano todo.
  const emMaceio = (dia, hh, mm) => new Date(`${dia}T${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}:00-03:00`);

  const soDia = /^\d{4}-\d{2}-\d{2}$/.test(startDate);
  // Data sem hora começa na meia-noite de Maceió; sem horário escolhido, vale o padrão de 18h.
  const base = soDia
    ? emMaceio(startDate, timeOfDay ? 0 : hora, 0)
    : startDate ? new Date(startDate) : now;

  return Array.from({ length: total }, (_, index) => {
    const instante = new Date(base.getTime() + index * (intervalHours || 24) * 60 * 60 * 1000);
    return (timeOfDay ? emMaceio(maceioDay(instante), hora, minuto) : instante).toISOString();
  });
}

router.post('/posts', async (req, res) => {
  try {
    const {
      account_id = 'acc_quarkenergia_main',
      caption = '',
      media_urls = [],
      media_type = 'REELS',
      scheduled_at,
      bulk_items = [],
      stagger_config = null
    } = req.body;

    let posts = readJson(POSTS_FILE, []);
    const createdPosts = [];

    // CASO A: Upload e Agendamento em Massa (Múltiplos Vídeos com espaçamento inteligente)
    if (Array.isArray(bulk_items) && bulk_items.length > 0) {
      const horarios = horariosDoLote(bulk_items.length, stagger_config);

      bulk_items.forEach((item, index) => {
        const newPost = {
          id: `post_${Date.now()}_${index}_${Math.random().toString(36).substring(2, 7)}`,
          account_id,
          caption: item.caption || caption || `🚀 Novo Reels da Quark Energia! Confira os bastidores e como economizar até 95% na conta de luz. #energiasolar #quarkenergia #maceio`,
          media_urls: item.media_urls || [item.url],
          thumbnail_url: item.thumbnail_url || 'https://images.unsplash.com/photo-1509391365360-2e959784a276?w=600&auto=format&fit=crop&q=80',
          media_type: item.media_type || 'REELS',
          status: 'scheduled',
          scheduled_at: horarios[index],
          created_at: new Date().toISOString()
        };

        createdPosts.push(newPost);
        posts.unshift(newPost);
      });
    }
    // CASO B: Agendamento individual
    else {
      const newPost = {
        id: `post_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
        account_id,
        caption,
        media_urls,
        thumbnail_url: req.body.thumbnail_url || 'https://images.unsplash.com/photo-1509391365360-2e959784a276?w=600&auto=format&fit=crop&q=80',
        media_type,
        status: scheduled_at ? 'scheduled' : 'draft',
        scheduled_at: scheduled_at || new Date().toISOString(),
        created_at: new Date().toISOString()
      };

      createdPosts.push(newPost);
      posts.unshift(newPost);
    }

    writeJson(POSTS_FILE, posts);

    // Persiste no Supabase
    try {
      await supabase.from('social_posts').insert(
        createdPosts.map(p => ({
          account_username: 'quarkenergia',
          post_key: p.id,
          caption: p.caption,
          media_urls: p.media_urls,
          thumbnail_url: p.thumbnail_url,
          media_type: p.media_type,
          status: p.status,
          scheduled_at: p.scheduled_at
        }))
      );
    } catch (dbErr) {
      console.warn('[SocialAPI] Erro ao sincronizar novo post no Supabase:', dbErr.message);
    }

    res.json({
      success: true,
      count: createdPosts.length,
      posts: createdPosts,
      message: `${createdPosts.length} post(s) adicionados à fila de agendamento com sucesso!`
    });
  } catch (error) {
    console.error('[SocialAPI] Erro ao criar post:', error);
    res.status(500).json({ success: false, error: error.message });
  }
});

// ─── 7. GERADOR DE LEGENDAS & HASHTAGS COM IA (Gemini Copilot) ──────────────
router.post('/posts/generate-captions', async (req, res) => {
  try {
    const { topic = 'energia solar', tone = 'persuasivo', cta_type = 'whatsapp' } = req.body;

    if (!geminiClient) {
      return res.json({
        success: true,
        captions: [
          {
            title: '🔥 Gancho de Impacto Direto',
            caption: `Você sabia que uma residência em Alagoas com conta de R$ 1.200 gasta mais de R$ 70.000 em 5 anos sem ter NADA de volta?\n\nCom a Quark, esse valor vira patrimônio com 25 anos de garantia. Quitou o sistema? A energia do seu telhado é sua.\n\n📲 Quer ver a simulação do seu telhado na ponta do lápis? Toque no link da bio ou mande mensagem!\n\n#energiasolar #maceio #economia #alagoas #investimento`,
            hashtags: ['#energiasolar', '#maceio', '#economia', '#quarkenergia', '#investimento']
          },
          {
            title: '💡 Quebra de Mitos & Prova Social',
            caption: `“Energia solar é cara demais.” Será mesmo?\n\nHoje o payback de um sistema de engenharia da Quark é de 2 a 3 anos. É o investimento com o maior retorno financeiro do Brasil atualmente, rendendo mais que CDI ou poupança.\n\n👉 Solicite agora um estudo de viabilidade gratuito pelo WhatsApp!\n\n#quark #sustentabilidade #engenhariasolar #telhadoenergiasolar #zerarcontadeluz`,
            hashtags: ['#quark', '#sustentabilidade', '#engenhariasolar', '#telhadoenergiasolar']
          }
        ]
      });
    }

    const model = geminiClient.getGenerativeModel({ model: 'gemini-1.5-flash' });
    const prompt = `Você é o estrategista de mídias sociais e especialista em copywriting da "Quark Energia Solar", empresa de engenharia solar e mobilidade elétrica de alto padrão em Maceió/Alagoas.
Crie 3 opções de legendas envolventes e de alta conversão para Instagram Reels sobre: "${topic}".
Tom desejado: ${tone}. Tipo de chamada de ação: ${cta_type}.

Retorne ESTRITAMENTE um JSON no seguinte formato (sem blocos markdown adicionais):
{
  "captions": [
    {
      "title": "Nome do Estilo",
      "caption": "Texto completo da legenda incluindo emojis e espaçamentos adequados para Instagram",
      "hashtags": ["#hashtag1", "#hashtag2", "#hashtag3", "#hashtag4", "#hashtag5"]
    }
  ]
}`;

    const result = await model.generateContent(prompt);
    const responseText = result.response.text();
    const cleanJson = responseText.replace(/```json/g, '').replace(/```/g, '').trim();
    const parsed = JSON.parse(cleanJson);

    res.json({ success: true, captions: parsed.captions || [] });
  } catch (error) {
    console.error('[SocialAPI] Erro ao gerar legenda com Gemini:', error);
    res.json({
      success: true,
      captions: [
        {
          title: '🔥 Gancho de Retorno de Investimento',
          caption: `Quanto dinheiro você vai dar para a distribuidora de energia esse ano?\n\nTroque uma despesa contínua por um ativo de engenharia que valoriza seu imóvel e reduz até 95% da sua fatura.\n\n👉 Clique no link da bio para fazer seu estudo técnico gratuito!\n\n#energiasolar #maceio #economia #quarkenergia`,
          hashtags: ['#energiasolar', '#maceio', '#economia', '#quarkenergia']
        }
      ]
    });
  }
});

// ─── 8. PUBLICAR AGORA (Trigger Instantâneo via Meta Container Flow) ─────────
router.post('/posts/:id/publish-now', async (req, res) => {
  try {
    const { code, error, post } = await publicarPost(req.params.id, { db: bancoDe(req) });
    if (error) return res.status(code).json({ success: false, error, post });

    req.app.get('io')?.emit('social_post_published', { post });
    res.json({ success: true, post, meta_published: true, message: 'Reels publicado com sucesso no Instagram!' });
  } catch (error) {
    console.error('[SocialAPI] Erro ao publicar post:', error.message);
    res.status(500).json({ success: false, error: 'Não foi possível publicar o post.' });
  }
});

// ─── 9. EXCLUIR POST DA FILA ────────────────────────────────────────────────
router.delete('/posts/:id', async (req, res) => {
  try {
    const { id } = req.params;
    let posts = readJson(POSTS_FILE, []);
    posts = posts.filter(p => p.id !== id);
    writeJson(POSTS_FILE, posts);

    // Sincroniza no Supabase (suporta UUID nativo ou post_key customizado)
    try {
      const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);
      if (isUuid) {
        await supabase.from('social_posts').delete().eq('id', id);
      } else {
        await supabase.from('social_posts').delete().eq('post_key', id);
      }
    } catch (_) {}

    res.json({ success: true, message: 'Post removido da fila.' });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// ─── 9.1 EDITAR POST / REAGENDAR (Patch Post estilo Cut.Pro) ────────────────
router.patch('/posts/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const { caption, scheduled_at, platforms, media_type } = req.body;
    let posts = readJson(POSTS_FILE, []);
    const idx = posts.findIndex(p => p.id === id);

    if (idx === -1) {
      return res.status(404).json({ success: false, error: 'Post não encontrado.' });
    }

    if (caption !== undefined) posts[idx].caption = caption;
    if (scheduled_at !== undefined) posts[idx].scheduled_at = scheduled_at;
    if (platforms !== undefined) posts[idx].platforms = platforms;
    if (media_type !== undefined) posts[idx].media_type = media_type;
    const reagendado = posts[idx].status === 'failed' && new Date(scheduled_at) > new Date();
    if (reagendado) Object.assign(posts[idx], { status: 'scheduled', error_message: null });
    posts[idx].updated_at = new Date().toISOString();

    writeJson(POSTS_FILE, posts);

    // Sincroniza no Supabase
    try {
      const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);
      const updateData = { updated_at: posts[idx].updated_at };
      if (caption !== undefined) updateData.caption = caption;
      if (scheduled_at !== undefined) updateData.scheduled_at = scheduled_at;
      if (media_type !== undefined) updateData.media_type = media_type;
      if (reagendado) Object.assign(updateData, { status: 'scheduled', error_message: null });

      if (isUuid) {
        await supabase.from('social_posts').update(updateData).eq('id', id);
      } else {
        await supabase.from('social_posts').update(updateData).eq('post_key', id);
      }
    } catch (_) {}

    res.json({ success: true, post: posts[idx], message: 'Post atualizado com sucesso!' });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

function saudeDoToken(account) {
  const expiresAt = account?.token_expires_at;
  // Esta data era fixa no código antigo, não veio da Meta.
  const fim = expiresAt === '2026-12-31T23:59:59Z' ? NaN : Date.parse(expiresAt);
  if (Number.isNaN(fim)) return { status: 'unknown', daysRemaining: null, expiresAt: null };
  const dias = Math.floor((fim - Date.now()) / (24 * 60 * 60 * 1000));
  return { status: dias < 0 ? 'expired' : dias <= 7 ? 'expiring' : 'healthy', daysRemaining: Math.max(dias, 0), expiresAt };
}

// ─── 9.2 ANALYTICS DE CANAL & MELHOR REEL (Cut.Pro ChannelStats & Best) ─────
router.get('/analytics', async (req, res) => {
  try {
    const posts = readJson(POSTS_FILE, []);
    const published = posts.filter(p => p.status === 'published');
    const scheduled = posts.filter(p => p.status === 'scheduled');

    // Só entra na conta o que tem número real.
    const comViews = published.filter(p => Number.isFinite(p.views_count));
    const totalViews = comViews.length ? comViews.reduce((soma, p) => soma + p.views_count, 0) : null;
    const bestReel = [...comViews].sort((a, b) => b.views_count - a.views_count)[0] || null;
    const avgViews = comViews.length ? Math.round(totalViews / comViews.length) : null;
    const comAmbos = comViews.filter(p => Number.isFinite(p.likes_count));
    const viewsDeAmbos = comAmbos.reduce((soma, p) => soma + p.views_count, 0);
    const engagementRate = viewsDeAmbos > 0
      ? `${((comAmbos.reduce((soma, p) => soma + p.likes_count, 0) / viewsDeAmbos) * 100).toFixed(1)}%`
      : null;

    const sortedScheduled = [...scheduled].sort((a, b) => new Date(a.scheduled_at) - new Date(b.scheduled_at));
    const nextReel = sortedScheduled[0] || null;

    res.json({
      success: true,
      analytics: {
        totalViews,
        avgViews,
        engagementRate,
        publishedCount: published.length,
        scheduledCount: scheduled.length,
        bestReel: bestReel ? {
          id: bestReel.id,
          caption: bestReel.caption,
          thumbnail_url: bestReel.thumbnail_url,
          views_count: bestReel.views_count,
          likes_count: bestReel.likes_count,
          published_post_url: bestReel.published_post_url,
          published_at: bestReel.published_at
        } : null,
        nextReel: nextReel ? {
          id: nextReel.id,
          caption: nextReel.caption,
          thumbnail_url: nextReel.thumbnail_url,
          media_urls: nextReel.media_urls,
          scheduled_at: nextReel.scheduled_at,
          platforms: nextReel.platforms || ['instagram']
        } : null,
        tokenHealth: saudeDoToken(readJson(ACCOUNTS_FILE, [])[0])
      }
    });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// ─── 10. PUBLICAÇÃO E AGENDAMENTOS ──────────────────────────────────────────
const MAX_ATRASO_MS = 24 * 60 * 60 * 1000;
const TRAVA_VELHA_MS = 10 * 60 * 1000; // bem acima do tempo máximo de uma publicação
const VENCIDO = 'O horário passou há mais de 24 horas e o post não saiu sozinho. Publique agora ou reagende.';

/** Erro cujo texto pode ir para a tela. */
function falha(mensagem) {
  return Object.assign(new Error(mensagem), { paraTela: true });
}

function motivoSimples(err) {
  if (err.paraTela) return err.message;
  if (err.response?.data?.error?.code === 190) return 'O acesso à conta expirou. Conecte o Instagram de novo.';
  return err.response ? 'A Meta recusou a publicação.' : 'Não consegui falar com a Meta. Nada foi publicado.';
}

/** Sem service role, o banco só responde com a sessão de quem clicou. */
function bancoDe(req) {
  const token = req.headers.authorization?.replace(/^Bearer\s+/i, '');
  return !hasServiceRoleKey && token && SUPABASE_ANON_KEY ? supabaseAs(token) : supabase;
}

const colunaDoId = (id) => (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id) ? 'id' : 'post_key');
const lerPost = (id) => readJson(POSTS_FILE, []).find((p) => p.id === id);

/** Relê o arquivo antes de gravar, para não desfazer o que mudou enquanto a Meta respondia. */
function gravarPost(id, mudancas) {
  const posts = readJson(POSTS_FILE, []);
  const post = posts.find((p) => p.id === id);
  if (!post) return null;
  Object.assign(post, mudancas, { updated_at: new Date().toISOString() });
  // Direto, sem writeJson: se não der para gravar, não pode publicar.
  fs.writeFileSync(POSTS_FILE, JSON.stringify(posts, null, 2), 'utf8');
  return post;
}

async function atualizarNoBanco(db, id, dados, seStatus) {
  try {
    let query = db.from('social_posts').update(dados).eq(colunaDoId(id), id);
    if (seStatus) query = query.eq('status', seStatus);
    const { error } = await query;
    if (error) console.warn('[SocialAPI] Banco não atualizado:', error.message);
  } catch (err) {
    console.warn('[SocialAPI] Banco não atualizado:', err.message);
  }
}

/** Arquivo exclusivo: vale entre cliques e entre processos na mesma máquina. */
function travar(id) {
  const arquivo = path.join(DATA_DIR, `.publicando-${String(id).replace(/[^a-zA-Z0-9_-]/g, '_')}`);
  for (let tentativa = 0; tentativa < 2; tentativa++) {
    try {
      fs.closeSync(fs.openSync(arquivo, 'wx'));
      return () => fs.rmSync(arquivo, { force: true });
    } catch (err) {
      if (err.code !== 'EEXIST') throw err;
      const idade = Date.now() - (fs.statSync(arquivo, { throwIfNoEntry: false })?.mtimeMs ?? 0);
      if (idade < TRAVA_VELHA_MS) return null;
      fs.rmSync(arquivo, { force: true });
    }
  }
  return null;
}

/** Reserva o post no banco, para outra máquina não publicar o mesmo. */
async function reservarNoBanco(db, id) {
  const coluna = colunaDoId(id);
  const { data: linhas, error } = await db.from('social_posts').select('status').eq(coluna, id);
  if (error) return { code: 503, error: 'Não consegui conferir o post no banco. Tente de novo.' };
  if (!linhas?.length) return {}; // só existe nesta máquina: a trava local basta

  const { data: reservadas, error: erroReserva } = await db.from('social_posts')
    .update({ status: 'publishing', updated_at: new Date().toISOString() })
    .eq(coluna, id).in('status', ['scheduled', 'draft', 'failed']).select('status');
  if (erroReserva || !reservadas?.length) {
    return { code: 409, error: 'Este post já foi publicado ou está sendo publicado.', statusNoBanco: linhas[0].status };
  }
  return {};
}

async function publicarPost(id, { db = supabase, automatico = false } = {}) {
  if (!lerPost(id)) return { code: 404, error: 'Post não encontrado.' };
  const soltar = travar(id);
  if (!soltar) return { code: 409, error: 'Este post já está sendo publicado.' };

  try {
    const post = lerPost(id);
    if (!post) return { code: 404, error: 'Post não encontrado.' };
    if (post.status === 'published') return { code: 409, error: 'Este post já foi publicado.', post };
    if (post.status === 'publishing') return { code: 409, error: 'Este post já está sendo publicado.', post };
    if (automatico && post.status !== 'scheduled') return { code: 409, error: 'Post não está agendado.', post };

    const reserva = await reservarNoBanco(db, id);
    if (reserva.error) {
      if (reserva.statusNoBanco === 'published') gravarPost(id, { status: 'published' });
      return { code: reserva.code, error: reserva.error, post };
    }
    gravarPost(id, { status: 'publishing', publishing_since: new Date().toISOString(), error_message: null });

    let resultado;
    try {
      const accounts = readJson(ACCOUNTS_FILE, []);
      // 'acc_quarkenergia_main' é o padrão da tela quando não há conta escolhida.
      const account = accounts.find((a) => a.id === post.account_id)
        || (!post.account_id || post.account_id === 'acc_quarkenergia_main' ? accounts[0] : null);
      if (!account?.instagram_business_id) throw falha('A conta do Instagram deste post não está conectada.');
      if (!/^https?:\/\//i.test(post.media_urls?.[0] || '')) throw falha('O post não tem um vídeo com endereço válido.');

      const meta = await publishReelToMeta(post, account);
      resultado = {
        status: 'published',
        published_at: new Date().toISOString(),
        published_post_url: meta.published_post_url,
        error_message: meta.published_post_url ? null : 'Publicado, mas a Meta não devolveu o link.'
      };
    } catch (err) {
      console.warn(`[SocialAPI] Post ${id} não publicado:`, err.message);
      resultado = { status: 'failed', error_message: motivoSimples(err) };
    }

    const salvo = gravarPost(id, resultado) || { ...post, ...resultado };
    await atualizarNoBanco(db, id, resultado);
    return resultado.status === 'failed' ? { code: 502, error: resultado.error_message, post: salvo } : { post: salvo };
  } finally {
    soltar();
  }
}

/** Marca falha só se ninguém estiver publicando e o post ainda estiver como o agendador viu. */
async function marcarFalha(id, statusAtual, motivo) {
  const soltar = travar(id);
  if (!soltar) return;
  const mudancas = { status: 'failed', error_message: motivo };
  try {
    if (lerPost(id)?.status !== statusAtual) return;
    gravarPost(id, mudancas);
  } finally {
    soltar();
  }
  await atualizarNoBanco(supabase, id, mudancas, statusAtual);
}

/** Uma volta do agendador. */
export async function processarAgendados(io, { comServiceRole = hasServiceRoleKey } = {}) {
  for (const { id } of readJson(POSTS_FILE, [])) {
    // Cada publicação demora: relê o post, que pode ter mudado desde o começo da volta.
    const post = lerPost(id);
    if (!post) continue;
    const now = new Date();

    // Publicação interrompida (servidor caiu no meio): não repete sozinho.
    if (post.status === 'publishing' && now - new Date(post.publishing_since || 0) > TRAVA_VELHA_MS) {
      await marcarFalha(id, 'publishing', 'A publicação foi interrompida. Confira no Instagram antes de tentar de novo.');
      continue;
    }

    if (post.status !== 'scheduled' || !post.scheduled_at) continue;
    const atraso = now - new Date(post.scheduled_at);
    if (!(atraso >= 0)) continue; // futuro ou data inválida

    if (atraso > MAX_ATRASO_MS) {
      await marcarFalha(id, 'scheduled', VENCIDO);
      continue;
    }

    // Sem essa credencial não há como reservar o post no banco.
    if (!comServiceRole) {
      await marcarFalha(id, 'scheduled', 'O servidor está sem a credencial para publicar sozinho. Use Publicar agora.');
      continue;
    }

    console.log(`[SocialCron] Publicando post agendado ${id}`);
    const { error, post: publicado } = await publicarPost(id, { automatico: true });
    if (!error) io?.emit('social_post_published', { post: publicado });
  }
}

export function initSocialCronWorker(io) {
  setInterval(() => {
    processarAgendados(io).catch((err) => console.error('[SocialCron] Erro no worker de agendamento:', err.message));
  }, 60 * 1000);
}

export default router;

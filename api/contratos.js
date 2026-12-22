// Função serverless (Vercel) com as rotas /api/contratos do Express: o Express completo não é publicado.
// O vercel.json reescreve /api/contratos/* para cá; o req.url chega com o caminho original.
// Banco com o JWT do usuário (RLS); sem service role. PDF: sem Gotenberg/soffice na Vercel, sai só o .docx.
import express from 'express';
import { createContratosRouter } from '../backend/routes/contratos.js';
import { requireTeam } from '../backend/middleware/auth.js';

export function createApp({ auth = requireTeam, ...deps } = {}) {
  const app = express();
  app.use(express.json({ limit: '1mb' }));
  app.use('/api/contratos', auth, createContratosRouter(deps));
  app.use((_req, res) => res.status(404).json({ success: false, error: 'Rota não encontrada' }));
  return app;
}

export default createApp();

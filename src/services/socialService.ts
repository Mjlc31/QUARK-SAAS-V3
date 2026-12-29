export interface SocialAccount {
  id: string;
  platform: 'instagram' | 'facebook' | 'tiktok' | 'youtube';
  account_name: string;
  username: string;
  avatar_url?: string;
  instagram_business_id?: string;
  account_type?: string;
  media_count?: number;
  followers_count?: number;
  status: 'connected' | 'expired' | 'error' | 'disconnected';
  token_expires_at?: string;
  created_at?: string;
  updated_at?: string;
}

export interface SocialPost {
  id: string;
  account_id: string;
  caption: string;
  media_urls: string[];
  thumbnail_url?: string;
  media_type: 'REELS' | 'IMAGE' | 'CAROUSEL' | 'STORY';
  status: 'draft' | 'scheduled' | 'publishing' | 'published' | 'failed';
  scheduled_at: string;
  published_at?: string;
  published_post_url?: string;
  views_count?: number | null;
  likes_count?: number | null;
  is_live_synced?: boolean;
  platforms?: Array<'instagram' | 'tiktok' | 'youtube_shorts' | 'facebook'>;
  error_message?: string;
  created_at?: string;
}

export interface SocialAnalytics {
  totalViews: number | null;
  avgViews: number | null;
  engagementRate: string | null;
  publishedCount: number;
  scheduledCount: number;
  bestReel?: {
    id: string;
    caption: string;
    thumbnail_url: string;
    views_count: number;
    likes_count?: number;
    published_post_url?: string;
    published_at?: string;
  } | null;
  nextReel?: {
    id: string;
    caption: string;
    thumbnail_url?: string;
    media_urls?: string[];
    scheduled_at: string;
    platforms?: string[];
  } | null;
  tokenHealth: {
    status: 'healthy' | 'expiring' | 'expired' | 'unknown';
    daysRemaining: number | null;
    expiresAt: string | null;
  };
}

export interface StaggerConfig {
  interval_hours: number;
  start_date?: string;
  time_of_day?: string;
}

export interface BulkUploadItem {
  url: string;
  caption?: string;
  thumbnail_url?: string;
  media_type?: 'REELS' | 'IMAGE';
  title?: string;
  duration?: number;
}

const API_BASE = '/api/social';

export const INDISPONIVEL = 'Estúdio indisponível: sem resposta do servidor.';

/** Toda resposta passa por aqui: sem servidor ou recusada, vira erro. */
async function pedir(caminho: string, falha: string, init?: RequestInit): Promise<any> {
  let res: Response;
  let data: any;
  try {
    res = await fetch(`${API_BASE}${caminho}`, init);
    data = await res.json();
  } catch {
    throw new Error(INDISPONIVEL);
  }
  if (res.status === 401) throw new Error('Sua sessão expirou. Entre novamente.');
  if (!res.ok || data?.success === false) throw new Error(data?.error || falha);
  return data;
}

const enviar = (method: string, body?: unknown): RequestInit => ({
  method,
  ...(body !== undefined && { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
});

export const socialService = {
  /**
   * Lista todas as contas sociais conectadas
   */
  async getAccounts(): Promise<SocialAccount[]> {
    const data = await pedir('/accounts', INDISPONIVEL);
    if (!Array.isArray(data.accounts)) throw new Error(INDISPONIVEL);
    return data.accounts;
  },

  /**
   * Conecta Instagram via fluxo estilo Cut.Pro (OAuth Dialog ou Instant Connect)
   */
  async connectInstagram(type = 'instagram', from = window.location.href) {
    const res = await fetch(`${API_BASE}/connect`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ type, from })
    });
    const data = await res.json();
    if (data.data?.AuthUrl) {
      window.location.href = data.data.AuthUrl;
    }
    return data;
  },

  /**
   * Conecta conta via Access Token manual ou token direto da Meta
   */
  async connectManualToken(token?: string, account_name?: string): Promise<{ success: boolean; account?: SocialAccount; error?: string }> {
    const res = await fetch(`${API_BASE}/accounts/connect-token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token, account_name })
    });
    return res.json();
  },

  /**
   * Desconecta uma conta social
   */
  async disconnectAccount(id: string): Promise<void> {
    await pedir(`/accounts/${id}`, 'Não foi possível desconectar a conta.', enviar('DELETE'));
  },

  /**
   * Lista posts agendados e publicados com suporte a sincronização ao vivo
   */
  async getPosts(options: { status?: string; include_live?: boolean } = {}): Promise<SocialPost[]> {
    const query = new URLSearchParams();
    if (options.status) query.append('status', options.status);
    if (options.include_live) query.append('include_live', 'true');

    const data = await pedir(`/posts?${query.toString()}`, INDISPONIVEL);
    if (!Array.isArray(data.posts)) throw new Error(INDISPONIVEL);
    return data.posts;
  },

  /**
   * Cria agendamento individual
   */
  async createPost(post: Partial<SocialPost>): Promise<SocialPost> {
    const data = await pedir('/posts', 'Falha ao agendar post', enviar('POST', post));
    return data.posts?.[0];
  },

  /**
   * Agendamento em Massa de Vídeos / Reels com espaçamento automático (Cut.Pro style)
   */
  async createBulkPosts(params: {
    bulk_items: BulkUploadItem[];
    stagger_config: StaggerConfig;
    account_id?: string;
    caption?: string;
  }): Promise<{ count: number; posts: SocialPost[] }> {
    return pedir('/posts', 'Falha ao agendar em massa', enviar('POST', params));
  },

  /**
   * Gera legendas persuasivas com IA (Gemini Copilot)
   */
  async generateCaptions(topic: string, tone = 'persuasivo', cta_type = 'whatsapp'): Promise<Array<{ title: string; caption: string; hashtags: string[] }>> {
    const data = await pedir('/posts/generate-captions', 'Erro ao gerar legendas com IA.', enviar('POST', { topic, tone, cta_type }));
    if (!data.captions?.length) throw new Error('Erro ao gerar legendas com IA.');
    return data.captions;
  },

  /**
   * Publica imediatamente um post da fila
   */
  async publishNow(postId: string): Promise<SocialPost> {
    const data = await pedir(`/posts/${postId}/publish-now`, 'Falha ao publicar post', enviar('POST'));
    return data.post;
  },

  /**
   * Atualiza / Reagenda post existente
   */
  async updatePost(postId: string, patch: Partial<SocialPost>): Promise<SocialPost> {
    const data = await pedir(`/posts/${postId}`, 'Falha ao atualizar post', enviar('PATCH', patch));
    return data.post;
  },

  /**
   * Obtém métricas do canal e melhor Reel (Cut.Pro ChannelStats)
   */
  async getAnalytics(): Promise<SocialAnalytics | null> {
    try {
      const res = await fetch(`${API_BASE}/analytics`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      return data.analytics;
    } catch (err) {
      console.warn('[socialService] Erro ao buscar analytics:', err);
      return null;
    }
  },

  /**
   * Exclui post da fila
   */
  async deletePost(postId: string): Promise<void> {
    await pedir(`/posts/${postId}`, 'Erro ao excluir post.', enviar('DELETE'));
  },

  /**
   * Faz upload de mídia para Supabase Storage / CDN com URL pública HTTPS permanente
   */
  async uploadMedia(fileData: string, filename: string, mimeType = 'video/mp4'): Promise<{ success: boolean; url: string; filename: string }> {
    const res = await fetch(`${API_BASE}/upload-media`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ file_data: fileData, filename, mime_type: mimeType })
    });
    if (res.status === 401) throw new Error('Sua sessão expirou. Entre novamente para enviar.');
    const data = await res.json();
    if (!data.success) throw new Error(data.error || 'Falha no upload de mídia');
    return data;
  },

  /**
   * Renova token de longa duração da Meta por mais 60 dias
   */
  async refreshToken(token?: string): Promise<{ success: boolean; access_token: string; expires_at: string; message: string }> {
    const res = await fetch(`${API_BASE}/token/refresh`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token })
    });
    const data = await res.json();
    if (!data.success) throw new Error(data.error || 'Falha ao renovar token');
    return data;
  }
};

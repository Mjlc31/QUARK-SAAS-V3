// Rota pública da proposta (/api/public/proposal/:token): abertura, leitura e aceite.
// A resposta repete o que o banco decidiu; `ok: true` só quando ele confirma.
const EVENT_KINDS = ['open', 'section', 'time', 'click'];

export const publicProposalHandler = (sb) => async (req, res) => {
  try {
    const { token } = req.params;
    const { action, name, kind, detail, value, device } = req.body || {};

    const call = async (fn, args) => {
      const { data, error } = await sb.rpc(fn, args);
      if (error) throw error;
      return data;
    };
    const reply = (ok, message) => res.json(ok ? { ok: true } : { ok: false, error: message });

    if (action === 'event') {
      if (!EVENT_KINDS.includes(String(kind))) return res.status(400).json({ ok: false, error: 'invalid kind' });
      const data = await call('track_proposal_event', {
        p_token: token,
        p_kind: kind,
        p_detail: String(detail || '').slice(0, 60),
        p_value: Math.round(Number(value) || 0),
        p_device: String(device || '').slice(0, 20),
      });
      return reply(data === true, 'Não foi possível registrar.');
    }

    if (action === 'view') {
      // devolve null quando a proposta não existe
      const data = await call('track_proposal_view', { p_token: token });
      return reply(Boolean(data), 'Não foi possível registrar.');
    }

    if (action === 'accept') {
      const data = await call('accept_public_proposal', { p_token: token, p_name: name || 'Cliente' });
      return reply(data?.ok === true, 'Não foi possível registrar o aceite.');
    }

    res.status(400).json({ ok: false, error: 'Ação inválida' });
  } catch (e) {
    console.error('[API Proposal Error]:', e?.message || e);
    res.status(500).json({ ok: false, error: 'Erro no servidor' });
  }
};

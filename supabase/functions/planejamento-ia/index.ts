// Monta (ou refaz) a proposta da IA de um planejamento de gravação.
// Chamada só pelo banco (pedir_proposta_ia), com o cabeçalho x-g7-segredo. Responde na hora e
// trabalha em segundo plano: junta os dados da gravação e do cliente, pede a proposta ao G7 OS
// (função planejamento-gravacao, que usa a chave do Claude de lá) e guarda o resultado.
// Publicar: supabase functions deploy planejamento-ia --no-verify-jwt
import { createClient } from 'npm:@supabase/supabase-js@2.45.4';

declare const EdgeRuntime: { waitUntil(p: Promise<unknown>): void } | undefined;

const G7OS = 'https://bmigxffsoczyfctqzuhw.supabase.co/functions/v1/planejamento-gravacao';

const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
  auth: { persistSession: false, autoRefreshToken: false },
});

const json = (corpo: unknown, status = 200) =>
  new Response(JSON.stringify(corpo), { status, headers: { 'Content-Type': 'application/json' } });

interface Config {
  segredo: string | null;
  g7os: string | null;
}

let config: Config | null = null;
async function carregarConfig(): Promise<Config> {
  if (config?.segredo && config.g7os) return config;
  const { data } = await admin.rpc('planejamento_config');
  config = (data as Config | null) ?? { segredo: null, g7os: null };
  return config;
}

interface Video {
  titulo?: string;
}

async function gerar(id: string, pedido: string) {
  const falhar = async (mensagem: string) => {
    await admin
      .from('planejamentos')
      .update({ proposta_status: 'erro', proposta_erro: mensagem, updated_at: new Date().toISOString() })
      .eq('id', id)
      .eq('proposta_pedido', pedido);
  };

  try {
    const { data: p } = await admin
      .from('planejamentos')
      .select('*, gravacoes(*), clientes(*)')
      .eq('id', id)
      .maybeSingle();
    if (!p || p.proposta_pedido !== pedido) return; // pedido antigo: já existe outro mais novo
    const c = p.clientes;
    const g = p.gravacoes;
    if (!c) return falhar('Cliente não encontrado.');

    const [solicitacao, realizadas, anteriores] = await Promise.all([
      g
        ? admin.from('solicitacoes').select('observacoes, anexo_nome').eq('gravacao_id', g.id).maybeSingle()
        : Promise.resolve({ data: null }),
      admin.from('gravacoes').select('id', { count: 'exact', head: true }).eq('cliente_id', c.id).eq('status', 'realizada'),
      admin
        .from('planejamentos')
        .select('data, proposta')
        .eq('cliente_id', c.id)
        .neq('id', id)
        .not('proposta', 'is', null)
        .order('data', { ascending: false })
        .limit(3),
    ]);

    const historico = (anteriores.data ?? [])
      .map((a: { data: string; proposta: { videos?: Video[] } | null }) => ({
        data: a.data,
        videos: (a.proposta?.videos ?? []).map((v) => v.titulo ?? '').filter(Boolean),
      }))
      .filter((h: { videos: string[] }) => h.videos.length);

    const entrada = {
      cliente: {
        empresa: c.empresa,
        contato: c.nome_contato,
        tipo: c.tipo,
        g7os_client_id: c.g7os_client_id,
        gravacoes_realizadas: realizadas.count ?? 0,
      },
      gravacao: {
        data: g?.data ?? p.data,
        periodo: g?.periodo ?? p.periodo,
        local: g?.local_tipo ?? 'estudio',
        endereco: g?.endereco ?? null,
        observacoes: g?.observacoes ?? null,
        anexo: g?.anexo_nome ?? solicitacao.data?.anexo_nome ?? null,
      },
      observacoes_pedido: solicitacao.data?.observacoes ?? null,
      historico,
      anotacoes: p.anotacoes,
      instrucao: p.proposta_instrucao,
    };

    const { g7os } = await carregarConfig();
    if (!g7os) return falhar('A ligação com o G7 OS não está configurada.');

    let resposta: Response;
    try {
      resposta = await fetch(G7OS, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-agenda-segredo': g7os },
        body: JSON.stringify(entrada),
        signal: AbortSignal.timeout(145_000),
      });
    } catch {
      return falhar('A IA demorou demais para responder. Tente de novo.');
    }
    const corpo = (await resposta.json().catch(() => null)) as
      | { proposta?: unknown; modelo?: string; cliente_g7os?: { id: string } | null; error?: string }
      | null;
    if (!resposta.ok || !corpo?.proposta) {
      return falhar(corpo?.error ?? `O G7 OS respondeu com erro (${resposta.status}).`);
    }

    const agora = new Date().toISOString();
    await admin
      .from('planejamentos')
      .update({
        proposta: corpo.proposta,
        proposta_status: 'pronta',
        proposta_erro: null,
        proposta_gerada_em: agora,
        proposta_modelo: corpo.modelo ?? null,
        proposta_versao: (p.proposta_versao ?? 0) + 1,
        updated_at: agora,
      })
      .eq('id', id)
      .eq('proposta_pedido', pedido);

    // Guarda a ligação com o cliente do G7 OS achada pelo nome, para as próximas vezes
    if (!c.g7os_client_id && corpo.cliente_g7os?.id) {
      await admin.from('clientes').update({ g7os_client_id: corpo.cliente_g7os.id }).eq('id', c.id);
    }
  } catch (e) {
    console.error('planejamento-ia', e);
    await falhar('Não foi possível montar a proposta agora. Tente de novo.');
  }
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ error: 'Método não permitido.' }, 405);
  const { segredo } = await carregarConfig();
  if (!segredo || req.headers.get('x-g7-segredo') !== segredo) return json({ error: 'Não autorizado.' }, 401);

  const corpo = (await req.json().catch(() => null)) as { planejamento_id?: string; pedido?: string } | null;
  if (!corpo?.planejamento_id || !corpo.pedido) return json({ error: 'Envie planejamento_id e pedido.' }, 400);

  const trabalho = gerar(corpo.planejamento_id, corpo.pedido);
  if (typeof EdgeRuntime !== 'undefined' && EdgeRuntime?.waitUntil) {
    EdgeRuntime.waitUntil(trabalho);
    return json({ ok: true, em_andamento: true }, 202);
  }
  await trabalho;
  return json({ ok: true });
});

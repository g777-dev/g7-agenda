// Envia notificação para os aparelhos da equipe G7 (ex.: "Loja da Ana pediu horário").
// Chamada pelo próprio banco (função avisar), nunca pelo navegador.
// papel: 'admin' (padrão, quem tem acesso total) ou 'planejamento' (quem planeja as gravações).
// usuarios: lista de ids para mandar só para essas pessoas (ex.: o botão de teste).
// Publicar: supabase functions deploy notificar-equipe --no-verify-jwt
import webpush from 'npm:web-push@3.6.7';
import { createClient } from 'npm:@supabase/supabase-js@2.45.4';

interface Config {
  publica: string;
  privada: string;
  segredo: string;
}

interface Aviso {
  titulo?: string;
  texto?: string;
  tag?: string | null;
  url?: string;
  atraso?: number;
  papel?: string;
  usuarios?: unknown;
}

const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
  auth: { persistSession: false, autoRefreshToken: false },
});

let config: Config | null = null;

async function carregarConfig(): Promise<Config | null> {
  if (config) return config;
  const { data, error } = await admin.rpc('push_config');
  const c = data as Config | null;
  if (error || !c?.publica || !c.privada || !c.segredo) return null;
  webpush.setVapidDetails('mailto:solucoesdigitaisg7@gmail.com', c.publica, c.privada);
  config = c;
  return c;
}

const json = (corpo: unknown, status = 200) =>
  new Response(JSON.stringify(corpo), { status, headers: { 'Content-Type': 'application/json' } });

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ error: 'Método não permitido.' }, 405);

  const c = await carregarConfig();
  if (!c) return json({ error: 'Chaves de notificação não configuradas.' }, 500);
  if (req.headers.get('x-g7-segredo') !== c.segredo) return json({ error: 'Não autorizado.' }, 401);

  const aviso = (await req.json().catch(() => null)) as Aviso | null;
  if (!aviso?.titulo) return json({ error: 'Aviso sem título.' }, 400);

  // Usado pelo botão de teste: dá tempo de fechar o app para ver a notificação chegando
  const atraso = Math.min(Math.max(Number(aviso.atraso) || 0, 0), 20);
  if (atraso) await new Promise((ok) => setTimeout(ok, atraso * 1000));

  let ids: string[];
  const escolhidos = Array.isArray(aviso.usuarios)
    ? aviso.usuarios.filter((u): u is string => typeof u === 'string' && UUID.test(u))
    : [];
  if (escolhidos.length) {
    ids = escolhidos;
  } else {
    const papel = aviso.papel === 'planejamento' ? 'planejamento' : 'admin';
    const { data: papeis } = await admin.from('user_roles').select('user_id').eq('role', papel);
    ids = (papeis ?? []).map((p: { user_id: string }) => p.user_id);
  }
  if (ids.length === 0) return json({ enviados: 0, total: 0 });

  const { data: inscricoes } = await admin.from('push_inscricoes').select('endpoint, p256dh, auth').in('user_id', ids);

  const corpo = JSON.stringify({
    titulo: aviso.titulo,
    texto: aviso.texto ?? '',
    tag: aviso.tag ?? null,
    url: aviso.url ?? '/painel',
  });

  const resultados = await Promise.all(
    (inscricoes ?? []).map(async (s: { endpoint: string; p256dh: string; auth: string }) => {
      try {
        const r = await webpush.sendNotification(
          { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
          corpo,
          { TTL: 86400, urgency: 'high' },
        );
        return { ok: true, status: r.statusCode };
      } catch (e) {
        const status = (e as { statusCode?: number }).statusCode ?? 0;
        // Aparelho desinstalou o app ou desligou as notificações: remove da lista
        if (status === 404 || status === 410) await admin.from('push_inscricoes').delete().eq('endpoint', s.endpoint);
        return { ok: false, status, erro: String((e as { body?: string }).body ?? (e as Error).message ?? e).slice(0, 200) };
      }
    }),
  );

  return json({ enviados: resultados.filter((r) => r.ok).length, total: resultados.length, resultados });
});

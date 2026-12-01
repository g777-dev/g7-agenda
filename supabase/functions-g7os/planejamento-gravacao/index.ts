// Planejamento de gravação: a G7 Agenda pede, o G7 OS responde com a proposta da IA.
//
// Quem chama: a função planejamento-ia da G7 Agenda (projeto hconebxvwjiffnenwfpq), quando uma
// gravação é confirmada ou quando a social media pede outra versão.
// Autenticação: cabeçalho x-agenda-segredo = internal_config.agenda_planejamento_secret.
// O que faz: acha o cliente aqui no G7 OS (pelo id ou pelo nome), junta nicho e DNA, monta o
// contexto da sessão e pede ao Claude a proposta em JSON. Se o planejamento do mês (content_plans) do cliente
// estiver aprovado, os vídeos são os Reels dele no período da gravação (até 45 dias depois); Reels com roteiro já aprovado
// pela videomaker na tela /roteiros (content_scripts) entram com esse roteiro, sem reescrever. Não grava nada no banco do G7 OS.
// Fonte também no repositório da agenda: supabase/functions-g7os/planejamento-gravacao/index.ts
import { createClient } from 'npm:@supabase/supabase-js@2.45.4';
import Anthropic from 'npm:@anthropic-ai/sdk';

const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
  auth: { persistSession: false, autoRefreshToken: false },
});
const ORG = '92afd6e9-33ae-4f22-8121-0f8272d88c88'; // G7 Soluções Digitais
const MODELO = 'claude-opus-5-5';

const json = (corpo: unknown, status = 200) =>
  new Response(JSON.stringify(corpo), { status, headers: { 'content-type': 'application/json' } });

/* ------------------------------- entrada ------------------------------- */

interface Entrada {
  cliente: {
    empresa: string;
    contato?: string | null;
    tipo: 'novo' | 'recorrente';
    g7os_client_id?: string | null;
    gravacoes_realizadas?: number;
  };
  gravacao: {
    data: string; // AAAA-MM-DD
    periodo: 'manha' | 'tarde';
    local: 'estudio' | 'cliente';
    endereco?: string | null;
    observacoes?: string | null;
    anexo?: string | null;
  };
  observacoes_pedido?: string | null;
  historico?: { data: string; videos: string[] }[];
  anotacoes?: string | null;
  instrucao?: string | null;
}

/* -------------------------------- datas -------------------------------- */

const UM_DIA = 86_400_000;
const paraData = (iso: string) => {
  const [a, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(a, m - 1, d));
};
const paraISO = (d: Date) => d.toISOString().slice(0, 10);
const somar = (iso: string, n: number) => paraISO(new Date(paraData(iso).getTime() + n * UM_DIA));
const DIAS = ['domingo', 'segunda-feira', 'terça-feira', 'quarta-feira', 'quinta-feira', 'sexta-feira', 'sábado'];
const fmt = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;

function pascoa(ano: number): string {
  const a = ano % 19, b = Math.floor(ano / 100), c = ano % 100, d = Math.floor(b / 4), e = b % 4;
  const f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const mes = Math.floor((h + l - 7 * m + 114) / 31), dia = ((h + l - 7 * m + 114) % 31) + 1;
  return paraISO(new Date(Date.UTC(ano, mes - 1, dia)));
}

/** n-ésimo domingo do mês (mês de 0 a 11) */
function domingo(ano: number, mes: number, n: number): string {
  const primeiro = new Date(Date.UTC(ano, mes, 1)).getUTCDay();
  return paraISO(new Date(Date.UTC(ano, mes, 1 + ((7 - primeiro) % 7) + (n - 1) * 7)));
}

/** Sexta depois da 4ª quinta de novembro */
function blackFriday(ano: number): string {
  const primeiro = new Date(Date.UTC(ano, 10, 1)).getUTCDay();
  return paraISO(new Date(Date.UTC(ano, 10, 1 + ((4 - primeiro + 7) % 7) + 21 + 1)));
}

/** Datas comerciais que caem entre a gravação e os 45 dias seguintes (quando o conteúdo vai ao ar) */
function datasComemorativas(inicio: string, dias = 45): string[] {
  const fim = somar(inicio, dias);
  const ano = Number(inicio.slice(0, 4));
  const lista: [string, string][] = [];
  for (const a of [ano, ano + 1]) {
    const p = pascoa(a);
    lista.push(
      [`${a}-01-01`, 'Ano Novo'],
      [somar(p, -47), 'Carnaval'],
      [`${a}-03-08`, 'Dia Internacional da Mulher'],
      [`${a}-03-15`, 'Dia do Consumidor'],
      [p, 'Páscoa'],
      [domingo(a, 4, 2), 'Dia das Mães'],
      [`${a}-06-12`, 'Dia dos Namorados'],
      [`${a}-06-24`, 'São João (festas juninas)'],
      [domingo(a, 7, 2), 'Dia dos Pais'],
      [`${a}-09-15`, 'Dia do Cliente'],
      [`${a}-10-12`, 'Dia das Crianças'],
      [blackFriday(a), 'Black Friday'],
      [`${a}-12-25`, 'Natal'],
      [`${a}-12-31`, 'Réveillon'],
    );
  }
  return lista
    .filter(([d]) => d >= inicio && d <= fim)
    .sort(([x], [y]) => (x < y ? -1 : 1))
    .map(([d, nome]) => `${fmt(d).slice(0, 5)} (${DIAS[paraData(d).getUTCDay()]}): ${nome}`);
}

/* ------------------------------- cliente ------------------------------- */

const normalizar = (s: string) =>
  s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');

interface ClienteG7 {
  id: string;
  name: string;
  niche: string | null;
  segment: string | null;
  tags: string[] | null;
  notes: string | null;
  instagram: string | null;
  website: string | null;
}
const CAMPOS_CLIENTE = 'id, name, niche, segment, tags, notes, instagram, website';

async function acharCliente(id: string | null | undefined, empresa: string): Promise<ClienteG7 | null> {
  if (id) {
    const { data } = await admin.from('clients').select(CAMPOS_CLIENTE).eq('id', id).is('deleted_at', null).maybeSingle();
    if (data) return data as ClienteG7;
  }
  const alvo = normalizar(empresa);
  if (alvo.length < 3) return null;
  const { data } = await admin.from('clients').select(CAMPOS_CLIENTE).eq('organization_id', ORG).is('deleted_at', null);
  const todos = (data ?? []) as ClienteG7[];
  const exatos = todos.filter((c) => normalizar(c.name) === alvo);
  if (exatos.length === 1) return exatos[0];
  if (alvo.length < 4) return null;
  const parecidos = todos.filter((c) => {
    const n = normalizar(c.name);
    return n.length >= 4 && (n.includes(alvo) || alvo.includes(n));
  });
  return parecidos.length === 1 ? parecidos[0] : null;
}

async function contextoDoCliente(c: ClienteG7): Promise<string[]> {
  const [{ data: dna }, { data: call }] = await Promise.all([
    admin
      .from('client_dna')
      .select(
        'positioning, target_audience, tone_of_voice, differentiators, active_offers, default_cta, forbidden_words, main_goal, specific_goals, visual_references, summary_ai',
      )
      .eq('client_id', c.id)
      .maybeSingle(),
    admin.from('clientes_dna').select('dna_json').eq('client_id', c.id).order('versao', { ascending: false }).limit(1).maybeSingle(),
  ]);
  const d = (dna ?? {}) as Record<string, string | null>;
  const linhas = [
    (c.niche || c.segment) && `Nicho: ${(c.niche ?? c.segment ?? '').trim()}`,
    c.tags?.length && `Etiquetas no G7 OS: ${c.tags.join(', ')}`,
    c.instagram && `Instagram: ${c.instagram}`,
    c.website && `Site: ${c.website}`,
    c.notes && `Anotações do cliente no G7 OS: ${c.notes}`,
    d.summary_ai && `Resumo do cliente: ${d.summary_ai}`,
    d.positioning && `Posicionamento: ${d.positioning}`,
    d.target_audience && `Público: ${d.target_audience}`,
    d.tone_of_voice && `Tom de voz: ${d.tone_of_voice}`,
    d.differentiators && `Diferenciais: ${d.differentiators}`,
    d.active_offers && `Produtos, serviços e ofertas ativas: ${d.active_offers}`,
    d.main_goal && `Objetivo principal: ${d.main_goal}`,
    d.specific_goals && `Objetivos específicos: ${d.specific_goals}`,
    d.default_cta && `CTA padrão: ${d.default_cta}`,
    d.visual_references && `Referências: ${d.visual_references}`,
    d.forbidden_words && `PALAVRAS PROIBIDAS (nunca usar): ${d.forbidden_words}`,
  ].filter(Boolean) as string[];

  // DNA da call de onboarding: só as partes que ajudam a planejar conteúdo
  const j = (call?.dna_json ?? null) as Record<string, unknown> | null;
  if (j) {
    const partes: Record<string, unknown> = {};
    for (const k of ['empresa', 'oferta', 'publico', 'posicionamento', 'conteudo', 'sazonalidade', 'alertas']) {
      if (j[k]) partes[k] = j[k];
    }
    if (Object.keys(partes).length) linhas.push(`DNA da call de onboarding (JSON): ${JSON.stringify(partes).slice(0, 6000)}`);
  }
  return linhas;
}


/* ------------------------ planejamento do mês ------------------------- */

// O planejamento mensal (G7 Social → Planejamentos) é a base do roteiro: quando a Bruna aprovou o
// mês, a captação grava os Reels dele (e aproveita para as fotos), em vez de inventar vídeos.
interface PostPlano {
  data: string; // AAAA-MM-DD em que o post vai ao ar
  dia: string;
  funil: string;
  formato: string;
  titulo: string;
  gancho: string;
  orientacao: string;
  tema: string;
  data_especial: string | null;
  roteiro?: RoteiroAprovado | null; // roteiro que a videomaker já lapidou e aprovou no G7 OS (/roteiros)
}
interface RoteiroAprovado {
  // formato atual (doc "ROTEIROS DE REELS | <CLIENTE>"): blocos em ordem
  titulo: string; especialista?: string; formato: string; gancho?: string; cta?: string; legenda: string;
  blocos?: { tipo: string; quem: string | null; texto: string }[]; edicao?: string; validacao?: string | null;
  // formato antigo (cenas/falas), ainda aceito
  observacao?: string | null; cena_gancho?: string; cenas?: { cena: string; falas: { quem: string | null; texto: string }[] }[]; cena_final?: string | null;
}
interface BasePlano {
  meses: string[];
  posts: PostPlano[];
  aguardando: string[]; // meses com planejamento ainda não aprovado (só para avisar)
}

const OFFSET_DIA: Record<string, number> = {
  'segunda-feira': 0, 'terça-feira': 1, 'terca-feira': 1, 'quarta-feira': 2, 'quinta-feira': 3,
  'sexta-feira': 4, 'sábado': 5, 'sabado': 5, 'domingo': 6,
};
const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];

async function planejamentoAprovado(achado: ClienteG7 | null, empresa: string, dataGravacao: string, dias = 45): Promise<BasePlano | null> {
  const { data: linhas } = await admin
    .from('social_post_control_rows')
    .select('id, name, client_id')
    .eq('organization_id', ORG);
  const nomes = [empresa, achado?.name].filter(Boolean).map((n) => normalizar(n!));
  const ids = ((linhas ?? []) as { id: string; name: string; client_id: string | null }[])
    .filter((r) => (achado && r.client_id === achado.id) || nomes.includes(normalizar(r.name)))
    .map((r) => r.id);
  if (!ids.length) return null;

  const fim = somar(dataGravacao, dias);
  const mesIni = `${dataGravacao.slice(0, 7)}-01`;
  const { data: planos } = await admin
    .from('content_plans')
    .select('id, month, status, plan')
    .in('row_id', ids)
    .gte('month', mesIni)
    .lte('month', fim)
    .order('month');
  // roteiros já aprovados pela videomaker (content_scripts), por planejamento + data + formato do post
  const aprovadosIds = ((planos ?? []) as { id: string; status: string }[]).filter((p) => p.status === 'aprovado').map((p) => p.id);
  const { data: roteiros } = aprovadosIds.length
    ? await admin.from('content_scripts').select('plan_id, post_date, post, script').in('plan_id', aprovadosIds).eq('status', 'aprovado')
    : { data: [] };
  const roteiroDe = (planId: string, data: string, formato: string) =>
    ((roteiros ?? []) as { plan_id: string; post_date: string | null; post: { formato?: string }; script: RoteiroAprovado | null }[])
      .find((r) => r.plan_id === planId && r.post_date === data && String(r.post?.formato ?? '').toUpperCase() === formato)?.script ?? null;
  const base: BasePlano = { meses: [], posts: [], aguardando: [] };
  for (const pl of (planos ?? []) as { id: string; month: string; status: string; plan: { semanas?: { inicio?: string; tema?: string; posts?: Record<string, unknown>[] }[] } | null }[]) {
    const nomeMes = `${MESES[Number(pl.month.slice(5, 7)) - 1]} de ${pl.month.slice(0, 4)}`;
    if (pl.status !== 'aprovado') {
      base.aguardando.push(nomeMes);
      continue;
    }
    base.meses.push(nomeMes);
    for (const sem of pl.plan?.semanas ?? []) {
      if (!sem.inicio || !/^\d{4}-\d{2}-\d{2}$/.test(sem.inicio)) continue;
      for (const x of sem.posts ?? []) {
        const dia = String(x.dia ?? '').toLowerCase().trim();
        const quando = somar(sem.inicio, OFFSET_DIA[dia] ?? 0);
        if (quando < dataGravacao || quando > fim) continue;
        base.posts.push({
          data: quando,
          dia,
          funil: String(x.funil ?? ''),
          formato: String(x.formato ?? '').toUpperCase(),
          titulo: String(x.titulo ?? ''),
          gancho: String(x.gancho ?? ''),
          orientacao: String(x.orientacao ?? ''),
          tema: String(sem.tema ?? ''),
          data_especial: x.data_especial ? String(x.data_especial) : null,
          roteiro: roteiroDe(pl.id, quando, String(x.formato ?? '').toUpperCase()),
        });
      }
    }
  }
  base.posts.sort((a, b) => (a.data < b.data ? -1 : 1));
  return base.meses.length || base.aguardando.length ? base : null;
}

/** Roteiro aprovado no G7 OS → passos na ordem do vídeo (formato do roteiro da Agenda). */
function roteiroEmPassos(r: RoteiroAprovado): string[] {
  const sem = (t: string) => t.replace(/^["“]|["”]$/g, '');
  if (r.blocos?.length) {
    // cada CENA abre um passo; as falas seguintes entram no mesmo passo
    const passos: string[] = [];
    let n = 0;
    for (const b of r.blocos) {
      if (b.tipo === 'CENA') passos.push(`Cena ${++n}: ${b.texto}`);
      else {
        const fala = `${b.tipo}${b.quem ? ` ${b.quem}` : ''}: "${sem(b.texto)}"`;
        if (passos.length) passos[passos.length - 1] += ` | ${fala}`;
        else passos.push(fala);
      }
    }
    return passos;
  }
  const fala = (f: { quem: string | null; texto: string }) => `${f.quem ? `${f.quem}: ` : 'Fala: '}"${sem(f.texto)}"`;
  return [
    r.cena_gancho ? `Abertura: ${r.cena_gancho} | Gancho: "${sem(r.gancho ?? '')}"` : `Gancho: "${sem(r.gancho ?? '')}"`,
    ...(r.cenas ?? []).map((c, i) => `Cena ${i + 1}: ${c.cena}${c.falas.length ? ` | ${c.falas.map(fala).join(' ')}` : ''}`),
    ...(r.cena_final ? [`Final: ${r.cena_final}`] : []),
  ];
}
const ganchoDe = (r: RoteiroAprovado) => r.blocos?.find((b) => b.tipo === 'GANCHO' || b.tipo === 'PERGUNTA DA CAIXINHA' || b.tipo === 'TEXTO NA TELA')?.texto ?? r.gancho ?? '';
const ctaDe = (r: RoteiroAprovado) => [...(r.blocos ?? [])].reverse().find((b) => b.tipo === 'CTA')?.texto ?? r.cta ?? '';

const ehReels = (p: PostPlano) => /REELS|V[ÍI]DEO/.test(p.formato);
const ehFoto = (p: PostPlano) => /FOTO/.test(p.formato);

function textoDoPlano(b: BasePlano): string | null {
  const reels = b.posts.filter(ehReels);
  const fotos = b.posts.filter(ehFoto);
  const outros = b.posts.filter((p) => !ehReels(p) && !ehFoto(p));
  if (!reels.length && !fotos.length) return null;
  const linha = (p: PostPlano) =>
    `- ${p.formato} | vai ao ar ${p.dia}, ${fmt(p.data)} | ${p.funil} | semana "${p.tema}"${p.data_especial ? ` | data: ${p.data_especial}` : ''}\n  Título: ${p.titulo}\n  Gancho: ${p.gancho}\n  Orientação: ${p.orientacao}` +
    (p.roteiro ? `\n  ROTEIRO JÁ APROVADO PELA VIDEOMAKER (use igual, não reescreva as falas; só encaixe no cronograma e nos takes):\n  ${roteiroEmPassos(p.roteiro).join('\n  ')}` : '');
  return [
    `PLANEJAMENTO DO MÊS APROVADO PELA SOCIAL MEDIA (${b.meses.join(' e ')}) — é a base desta captação:`,
    reels.length ? `Reels a gravar (cada um vira um vídeo da proposta, na mesma ordem):\n${reels.map(linha).join('\n')}` : 'Nenhum Reels no período: grave as fotos abaixo e proponha poucos vídeos de apoio.',
    fotos.length ? `Fotos do planejamento para fazer na mesma sessão (vão em takes_extras):\n${fotos.map(linha).join('\n')}` : null,
    outros.length ? `Carrosséis do período (feitos na arte; só peça imagem se a orientação pedir foto do cliente):\n${outros.map((p) => `- ${fmt(p.data)}: ${p.titulo}`).join('\n')}` : null,
  ].filter(Boolean).join('\n\n');
}

/* -------------------------------- prompt ------------------------------- */

const SISTEMA = `Você é estrategista de conteúdo sênior da G7 Soluções Digitais, agência de marketing do Rio de Janeiro que atende negócios locais. A videomaker da G7 grava os vídeos dos clientes em sessões de cerca de 2h30 (manhã 09:30–12:00 ou tarde 14:30–17:00), no estúdio da G7 ou no local do cliente. Antes de cada sessão, a social media da G7 prepara o planejamento: o que gravar, como e em que ordem.

Sua tarefa: escrever a PROPOSTA DE PLANEJAMENTO de uma sessão, pronta para a social media revisar, ajustar e levar para a gravação.

Regras:
- Português do Brasil, linguagem simples e direta, como alguém do time escreveria. Sem emojis e sem hashtags.
- Use SOMENTE os fatos do contexto. Nunca invente preço, promoção, prazo, produto específico, endereço, nome de pessoa, número ou depoimento. Quando um vídeo precisar de uma informação que não está no contexto, escreva entre colchetes o que falta (ex.: "[preço do kit churrasco]") e repita essa dúvida em perguntas_para_o_cliente.
- Se o nicho do negócio não estiver claro pelo contexto, deduza com cuidado pelo nome e diga isso no resumo, sugerindo confirmar com o cliente.
- Tudo precisa caber na sessão: uma videomaker com câmera ou celular, 2h30 no total, incluindo montagem. Seja realista com troca de cenário, figurino e quantidade de takes. No estúdio, não conte com o ambiente do cliente (balcão, fachada, equipe trabalhando); no local do cliente, aproveite esse ambiente.
- Vídeos verticais 9:16 para Reels e TikTok, de 15 a 60 segundos, salvo motivo claro.
- Equilibre os objetivos: Alcance (atrair gente nova), Conexão ou Autoridade (confiança no negócio) e Conversão (pedido, visita, agendamento, WhatsApp).
- Cliente novo (primeira gravação com a G7): inclua um vídeo de apresentação do negócio e de quem está por trás dele.
- Datas comemorativas: use apenas as da lista fornecida, e só se combinarem com o negócio. Não cite nenhuma outra data.
- Não repita as ideias já propostas em gravações anteriores: traga ângulos novos.
- As observações que o cliente escreveu têm prioridade. A instrução da social media para esta versão também.
- Gancho: a frase exata dos primeiros 3 segundos (fala ou texto na tela), forte e específica do negócio. Nada genérico como "Você sabia?".
- Roteiro: de 3 a 6 passos curtos, na ordem em que aparecem no vídeo (falas e ações).
- Takes: os planos que a videomaker precisa captar para aquele vídeo.
- Cronograma: a ordem de gravação dentro do horário da sessão, com horários, agrupando os vídeos que usam o mesmo cenário.

Quando vier o PLANEJAMENTO DO MÊS APROVADO:
- Ele manda. Cada Reels listado vira um vídeo da proposta, na mesma ordem. Não invente vídeos fora dele.
- titulo: o formato e o título do planejamento (ex.: "REELS 1 — ANTES E DEPOIS: o óculos cansado x o novo").
- gancho: use o gancho do planejamento (pode ajustar a fala para soar natural na câmera, sem mudar a ideia).
- Siga a orientação do post à risca (quem aparece, cenário, transição, CTA). O seu trabalho é transformar a ideia em roteiro gravável: passos, falas, takes, CTA e legenda.
- formato: diga também o dia em que o post vai ao ar (ex.: "Reels de 30s, vai ao ar qua 06/01").
- Se não couber tudo nas 2h30, grave primeiro os que vão ao ar antes e diga no resumo quais ficaram para a próxima captação.
- Se um Reels do planejamento já aparece nas gravações anteriores, pule e avise no resumo.
- As fotos do planejamento entram em takes_extras, com o que fotografar.
- No resumo, diga que a proposta segue o planejamento aprovado do mês.

Responda APENAS com um objeto JSON válido, sem markdown e sem texto antes ou depois, com exatamente estas chaves:
{
  "resumo": "2 ou 3 frases com a estratégia da sessão",
  "foco": "o tema central em poucas palavras",
  "videos": [
    {
      "titulo": "nome curto do vídeo",
      "objetivo": "Alcance | Conexão | Autoridade | Conversão (escolha um)",
      "formato": "ex.: Reels de 30s, dono falando para a câmera",
      "gancho": "frase dos primeiros 3 segundos",
      "roteiro": ["passo 1", "passo 2", "passo 3"],
      "takes": ["plano 1", "plano 2"],
      "cta": "chamada para ação no final",
      "legenda": "1 ou 2 frases de legenda para o post"
    }
  ],
  "cronograma": ["09:30–09:50 montagem e imagens do ambiente", "..."],
  "takes_extras": ["imagens de apoio para aproveitar a sessão"],
  "preparar": ["o que pedir ao cliente ou separar antes da gravação"],
  "perguntas_para_o_cliente": ["dúvidas a confirmar antes da gravação"]
}
Sem planejamento aprovado: entre 4 e 6 vídeos. Com planejamento aprovado: um vídeo por Reels listado. Em qualquer caso, a instrução da social media pode pedir outra quantidade (máximo 10).`;

function montarPedido(e: Entrada, linhasCliente: string[], achado: ClienteG7 | null, plano: string | null, avisoPlano: string | null): string {
  const g = e.gravacao;
  const horario = g.periodo === 'manha' ? 'manhã, das 09:30 às 12:00' : 'tarde, das 14:30 às 17:00';
  const local =
    g.local === 'cliente'
      ? `no local do cliente${g.endereco ? ` (${g.endereco})` : ''}`
      : 'no estúdio da G7';
  const realizadas = e.cliente.gravacoes_realizadas ?? 0;
  const tipo =
    e.cliente.tipo === 'novo'
      ? 'cliente novo: esta é a primeira gravação com a G7'
      : `cliente recorrente${realizadas ? ` (${realizadas} ${realizadas === 1 ? 'gravação feita' : 'gravações feitas'} com a G7)` : ''}`;
  const datas = datasComemorativas(g.data);
  const obs = [g.observacoes, e.observacoes_pedido]
    .map((x) => x?.trim())
    .filter((x, i, l): x is string => !!x && l.indexOf(x) === i);

  const partes = [
    `Cliente: ${e.cliente.empresa}${achado && normalizar(achado.name) !== normalizar(e.cliente.empresa) ? ` (no G7 OS: ${achado.name})` : ''}`,
    `Situação: ${tipo}`,
    e.cliente.contato && `Contato do cliente: ${e.cliente.contato}`,
    ...linhasCliente,
    linhasCliente.length === 0 && 'Não há ficha nem DNA desse cliente no G7 OS: use o nome e as observações, e marque o que precisa confirmar.',
    '',
    `Sessão: ${DIAS[paraData(g.data).getUTCDay()]}, ${fmt(g.data)}, ${horario}, ${local}.`,
    obs.length ? `Observações que o cliente escreveu ao pedir a gravação:\n${obs.map((o) => `- ${o}`).join('\n')}` : 'O cliente não escreveu observações.',
    g.anexo && `O cliente enviou um arquivo junto do pedido: "${g.anexo}" (a social media consegue abrir no app).`,
    '',
    datas.length
      ? `Datas comemorativas entre a gravação e os 45 dias seguintes (as únicas que você pode usar):\n${datas.map((d) => `- ${d}`).join('\n')}`
      : 'Nenhuma data comemorativa relevante nos 45 dias após a gravação: não cite datas.',
    plano,
    avisoPlano,
    '',
    e.historico?.length
      ? `Ideias já propostas em gravações anteriores (não repetir):\n${e.historico
          .map((h) => `- Gravação de ${fmt(h.data)}: ${h.videos.join('; ')}`)
          .join('\n')}`
      : null,
    e.anotacoes?.trim() && `Anotações da social media sobre esta gravação: ${e.anotacoes.trim()}`,
    e.instrucao?.trim() && `Instrução da social media para esta versão da proposta (siga): ${e.instrucao.trim()}`,
  ];
  return partes.filter((p) => p !== null && p !== undefined && p !== false).join('\n');
}

/* ------------------------------- resposta ------------------------------ */

interface Video {
  titulo: string;
  objetivo: string;
  formato: string;
  gancho: string;
  roteiro: string[];
  takes: string[];
  cta: string;
  legenda: string;
}
interface Proposta {
  resumo: string;
  foco: string;
  videos: Video[];
  cronograma: string[];
  takes_extras: string[];
  preparar: string[];
  perguntas_para_o_cliente: string[];
}

const OBJETIVOS = ['Alcance', 'Conexão', 'Autoridade', 'Conversão'];
const texto = (v: unknown, max = 1500) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const lista = (v: unknown, itens = 12, max = 500) =>
  Array.isArray(v) ? v.map((x) => texto(x, max)).filter(Boolean).slice(0, itens) : [];

function validar(x: unknown): Proposta {
  const o = (x ?? {}) as Record<string, unknown>;
  const videos = (Array.isArray(o.videos) ? o.videos : [])
    .map((v) => {
      const w = (v ?? {}) as Record<string, unknown>;
      const objetivo = texto(w.objetivo, 40);
      return {
        titulo: texto(w.titulo, 140),
        objetivo: OBJETIVOS.find((ob) => normalizar(ob) === normalizar(objetivo)) ?? objetivo,
        formato: texto(w.formato, 200),
        gancho: texto(w.gancho, 400),
        roteiro: lista(w.roteiro, 8),
        takes: lista(w.takes, 10),
        cta: texto(w.cta, 300),
        legenda: texto(w.legenda, 600),
      };
    })
    .filter((v) => v.titulo && v.gancho && v.roteiro.length)
    .slice(0, 10);
  const resumo = texto(o.resumo, 1200);
  if (!resumo || videos.length === 0) throw new SyntaxError('Proposta fora do formato.');
  return {
    resumo,
    foco: texto(o.foco, 160),
    videos,
    cronograma: lista(o.cronograma, 12),
    takes_extras: lista(o.takes_extras, 12),
    preparar: lista(o.preparar, 12),
    perguntas_para_o_cliente: lista(o.perguntas_para_o_cliente, 12),
  };
}

/* -------------------------------- Claude ------------------------------- */

async function chaveClaude(): Promise<string> {
  const env = Deno.env.get('ANTHROPIC_API_KEY');
  if (env) return env;
  const { data } = await admin
    .from('integrations')
    .select('credentials:integration_credentials(api_key)')
    .eq('organization_id', ORG)
    .eq('provider', 'claude')
    .maybeSingle();
  // deno-lint-ignore no-explicit-any
  const cred: any = Array.isArray(data?.credentials) ? data?.credentials[0] : data?.credentials;
  if (!cred?.api_key) throw new Error('A chave do Claude não está configurada no G7 OS (integração Claude).');
  return cred.api_key as string;
}

// deno-lint-ignore no-explicit-any
async function perguntar(client: Anthropic, pedido: string, aviso?: string): Promise<{ proposta: Proposta; modelo: string }> {
  const base = {
    model: MODELO,
    max_tokens: 8000,
    system: SISTEMA,
    messages: [{ role: 'user' as const, content: aviso ? `${pedido}\n\n${aviso}` : pedido }],
  };
  // deno-lint-ignore no-explicit-any
  let msg: any;
  try {
    // Mesmo formato das outras funções do G7 OS (com modelo reserva se o principal estiver fora)
    // deno-lint-ignore no-explicit-any
    msg = await client.beta.messages.create({
      ...base,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      output_config: { effort: 'low' },
    } as any);
  } catch (e) {
    if (e instanceof Anthropic.APIError && e.status === 400) {
      // deno-lint-ignore no-explicit-any
      msg = await client.messages.create(base as any);
    } else throw e;
  }
  if (msg.stop_reason === 'refusal') throw new Error('A IA recusou montar esta proposta.');
  if (msg.stop_reason === 'max_tokens') throw new SyntaxError('A proposta ficou grande demais.');
  // deno-lint-ignore no-explicit-any
  const resposta = (msg.content as any[]).filter((b) => b.type === 'text').map((b) => b.text).join('');
  const ini = resposta.indexOf('{');
  const fim = resposta.lastIndexOf('}');
  if (ini < 0 || fim <= ini) throw new SyntaxError('Resposta sem JSON.');
  return { proposta: validar(JSON.parse(resposta.slice(ini, fim + 1))), modelo: String(msg.model ?? MODELO) };
}

async function gerar(pedido: string) {
  const client = new Anthropic({ apiKey: await chaveClaude(), maxRetries: 1, timeout: 120_000 });
  try {
    return await perguntar(client, pedido);
  } catch (e) {
    if (e instanceof Anthropic.APIError && e.status !== 429 && e.status < 500) throw e;
    // 2ª e última tentativa (JSON fora do formato, sobrecarga)
    return await perguntar(client, pedido, 'Atenção: devolva apenas o JSON válido, no formato pedido, sem nenhum texto fora dele.');
  }
}

/* ------------------------------- servidor ------------------------------ */

let segredo: string | null = null;
async function segredoEsperado(): Promise<string | null> {
  if (segredo) return segredo;
  const { data } = await admin.from('internal_config').select('value').eq('key', 'agenda_planejamento_secret').maybeSingle();
  segredo = (data?.value as string | undefined) ?? null;
  return segredo;
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ error: 'Método não permitido.' }, 405);
  const esperado = await segredoEsperado();
  if (!esperado || req.headers.get('x-agenda-segredo') !== esperado) return json({ error: 'Não autorizado.' }, 401);

  const e = (await req.json().catch(() => null)) as Entrada | null;
  if (!e?.cliente?.empresa || !e.gravacao?.data || !/^\d{4}-\d{2}-\d{2}$/.test(e.gravacao.data)) {
    return json({ error: 'Envie cliente.empresa e gravacao.data (AAAA-MM-DD).' }, 400);
  }

  try {
    const achado = await acharCliente(e.cliente.g7os_client_id, e.cliente.empresa);
    const linhas = achado ? await contextoDoCliente(achado) : [];
    const base = await planejamentoAprovado(achado, e.cliente.empresa, e.gravacao.data).catch((err) => {
      console.error('planejamento do mês', err);
      return null;
    });
    const plano = base ? textoDoPlano(base) : null;
    const pendentes = base?.aguardando.join(' e ');
    const avisoPlano = !pendentes
      ? null
      : plano
        ? `O planejamento de ${pendentes} ainda não foi aprovado: use só os posts aprovados acima e diga no resumo que os de ${pendentes} entram quando ele for aprovado.`
        : `O planejamento de ${pendentes} ainda não foi aprovado pela social media: monte a proposta normalmente e diga no resumo que ela não segue o planejamento do mês porque ele ainda não foi aprovado.`;
    const { proposta, modelo } = await gerar(montarPedido(e, linhas, achado, plano, avisoPlano));
    for (const p of base?.posts ?? []) {
      if (!p.roteiro || !ehReels(p)) continue;
      const chave = normalizar(p.formato);
      // "REELS 1 — ..." casa com REELS 1, mas não com REELS 10
      const v = proposta.videos.find((x) => { const t = normalizar(x.titulo); return t.startsWith(chave) && !/^\d/.test(t.slice(chave.length)); });
      if (!v) continue;
      v.gancho = ganchoDe(p.roteiro) || v.gancho;
      v.roteiro = roteiroEmPassos(p.roteiro).slice(0, 8);
      v.cta = ctaDe(p.roteiro) || v.cta;
      if (p.roteiro.legenda) v.legenda = p.roteiro.legenda;
      const preparar = p.roteiro.validacao ?? p.roteiro.observacao;
      if (p.roteiro.edicao) v.takes = [...v.takes, `Edição: ${p.roteiro.edicao}`].slice(0, 10);
      if (preparar) v.takes = [...v.takes, `Confirmar antes: ${preparar}`].slice(0, 10);
    }
    const reels = plano ? base!.posts.filter(ehReels).length : 0;
    return json({
      ok: true,
      proposta: {
        ...proposta,
        base: plano
          ? { tipo: 'planejamento_mensal', meses: base!.meses, reels, fotos: base!.posts.filter(ehFoto).length, roteiros_aprovados: base!.posts.filter((p) => p.roteiro).length }
          : { tipo: 'livre', aguardando_aprovacao: base?.aguardando ?? [] },
      },
      modelo,
      cliente_g7os: achado ? { id: achado.id, nome: achado.name } : null,
    });
  } catch (err) {
    console.error('planejamento-gravacao', err);
    let msg = err instanceof Error ? err.message : String(err);
    if (err instanceof Anthropic.APIError) {
      msg =
        err.status === 429
          ? 'A IA está sobrecarregada agora. Tente de novo em alguns minutos.'
          : err.status === 401
            ? 'A chave do Claude no G7 OS não foi aceita.'
            : `A IA respondeu com erro (${err.status}).`;
    } else if (err instanceof SyntaxError) {
      msg = 'A IA respondeu fora do formato duas vezes.';
    }
    return json({ error: msg }, 502);
  }
});

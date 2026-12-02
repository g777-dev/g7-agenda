import { PERIODOS, fmtDiaMes, fmtSlot, nomeDia } from './datas';
import type { LocalTipo, Periodo, Proposta, Solicitacao } from './tipos';

// Textos prontos para copiar e colar no WhatsApp (*texto* vira negrito lá).

const maiuscula = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
const primeiroNome = (nome?: string | null) => nome?.trim().split(/\s+/)[0] ?? '';

/** Assim que o cliente pede horário: agradece e repete as duas opções. */
export function mensagemPedido(s: Solicitacao): string {
  const nome = primeiroNome(s.clientes?.nome_contato) || 'tudo bem';
  return [
    `Olá, ${nome}! 👋`,
    '',
    'Obrigado por marcar sua gravação com a G7 Soluções Digitais! 🎬',
    '',
    'Recebemos suas opções:',
    `📅 1ª opção: ${maiuscula(fmtSlot(s.opcao1_data, s.opcao1_periodo))}`,
    `📅 2ª opção: ${maiuscula(fmtSlot(s.opcao2_data, s.opcao2_periodo))}`,
    '',
    'Nossa equipe vai confirmar o horário em breve aqui no grupo. Qualquer dúvida, é só chamar! 💙',
  ].join('\n');
}

export interface DadosConfirmacao {
  empresa?: string | null;
  nome_contato?: string | null;
  data: string;
  periodo: Periodo;
  local_tipo: LocalTipo;
  endereco?: string | null;
}

/**
 * Depois que a gravação foi confirmada. Modelo da equipe:
 * "Olá, Alessandra! Obrigado por marcar sua gravação com a G7 Soluções Digitais 🎬
 *  Ficou confirmada para quarta, 16/12/2026, manhã (09:30–12:00). Qualquer dúvida, estou à disposição!"
 */
export function mensagemConfirmacao(d: DadosConfirmacao): string {
  const nome = primeiroNome(d.nome_contato);
  return [
    `${nome ? `Olá, ${nome}!` : 'Olá!'} Obrigado por marcar sua gravação com a G7 Soluções Digitais 🎬`,
    `Ficou confirmada para ${fmtSlot(d.data, d.periodo)}. Qualquer dúvida, estou à disposição!`,
  ].join('\n');
}

/** 1h30 antes da gravação: confirma com o cliente que está tudo certo. */
export function mensagemLembrete(d: { nome_contato?: string | null; periodo: Periodo }): string {
  const nome = primeiroNome(d.nome_contato);
  return `${nome ? `Oi, ${nome}!` : 'Oi!'} Tudo certo pra nossa captação hoje às ${PERIODOS[d.periodo].inicio}? 🎬`;
}

/** Proposta de planejamento em texto corrido, para colar no grupo, na planilha ou num documento. */
export function textoPlanejamento(
  empresa: string,
  g: { data: string; periodo: Periodo; local_tipo?: LocalTipo | null; endereco?: string | null },
  p: Proposta,
): string {
  const local =
    g.local_tipo === 'cliente' ? `no local do cliente${g.endereco ? ` (${g.endereco})` : ''}` : 'no estúdio da G7';
  const linhas: string[] = [
    `*Planejamento: ${empresa}*`,
    `Gravação: ${maiuscula(nomeDia(g.data))}, ${fmtDiaMes(g.data)}, ${PERIODOS[g.periodo].nome.toLowerCase()} (${PERIODOS[g.periodo].horario}), ${local}`,
    '',
  ];
  if (p.foco) linhas.push(`*Foco:* ${p.foco}`);
  linhas.push(p.resumo, '');
  p.videos.forEach((v, i) => {
    linhas.push(`*Vídeo ${i + 1}: ${v.titulo}*${v.objetivo ? ` (${v.objetivo})` : ''}`);
    if (v.formato) linhas.push(`Formato: ${v.formato}`);
    linhas.push(`Gancho: "${v.gancho}"`);
    if (v.roteiro.length) {
      linhas.push('Roteiro:');
      v.roteiro.forEach((r, j) => linhas.push(`${j + 1}. ${r}`));
    }
    if (v.takes.length) linhas.push(`Takes: ${v.takes.join('; ')}`);
    if (v.cta) linhas.push(`CTA: ${v.cta}`);
    if (v.legenda) linhas.push(`Legenda: ${v.legenda}`);
    linhas.push('');
  });
  const secao = (titulo: string, itens: string[]) => {
    if (!itens.length) return;
    linhas.push(`*${titulo}*`, ...itens.map((x) => `- ${x}`), '');
  };
  secao('Ordem da gravação', p.cronograma);
  secao('Imagens extras', p.takes_extras);
  secao('Preparar antes', p.preparar);
  secao('Confirmar com o cliente', p.perguntas_para_o_cliente);
  return linhas.join('\n').trim();
}

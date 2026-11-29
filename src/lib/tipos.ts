export type Periodo = 'manha' | 'tarde';
export type TipoCliente = 'novo' | 'recorrente';
export type LocalTipo = 'estudio' | 'cliente';
/** admin: acesso total ao painel. planejamento: vê a agenda e planeja as gravações. */
export type Papel = 'admin' | 'planejamento' | 'cliente';

export type StatusGravacao = 'confirmada' | 'realizada' | 'nao_realizada' | 'cancelada';
export type StatusSolicitacao = 'pendente' | 'aprovada' | 'recusada' | 'cancelada';
export type TipoPedido = 'cancelamento' | 'remarcacao';
export type StatusPedido = 'pendente' | 'resolvido';

export interface Cliente {
  id: string;
  user_id: string | null;
  nome_contato: string;
  empresa: string;
  email: string;
  whatsapp: string | null;
  tipo: TipoCliente;
  data_onboarding: string | null;
  ativo: boolean;
  created_at: string;
  usuario: string | null;
}

export interface Gravacao {
  id: string;
  cliente_id: string;
  data: string;
  periodo: Periodo;
  local_tipo: LocalTipo;
  endereco: string | null;
  observacoes: string | null;
  status: StatusGravacao;
  motivo_cancelamento: string | null;
  motivo_nao_realizada: string | null;
  ultima_alteracao: string | null;
  anexo_path: string | null;
  anexo_nome: string | null;
  created_at: string;
  updated_at: string;
  clientes?: Cliente | null;
}

/** Gravação com só alguns campos do cliente (select "*, clientes(empresa, tipo)") */
export interface GravacaoResumo extends Omit<Gravacao, 'clientes'> {
  clientes?: Pick<Cliente, 'empresa' | 'tipo'> | null;
}

export interface Solicitacao {
  id: string;
  cliente_id: string;
  opcao1_data: string;
  opcao1_periodo: Periodo;
  opcao2_data: string;
  opcao2_periodo: Periodo;
  local_tipo: LocalTipo;
  endereco: string | null;
  observacoes: string | null;
  status: StatusSolicitacao;
  motivo_recusa: string | null;
  gravacao_id: string | null;
  ultima_alteracao: string | null;
  anexo_path: string | null;
  anexo_nome: string | null;
  created_at: string;
  updated_at: string;
  clientes?: Cliente | null;
  gravacoes?: Gravacao | null;
}

export interface PedidoAlteracao {
  id: string;
  gravacao_id: string;
  cliente_id: string;
  tipo: TipoPedido;
  motivo: string;
  status: StatusPedido;
  resolvido_por: string | null;
  resolvido_em: string | null;
  created_at: string;
  gravacoes?: Gravacao | null;
  clientes?: Cliente | null;
}

export interface Bloqueio {
  id: string;
  data: string;
  /** null = dia inteiro */
  periodo: Periodo | null;
  motivo: string;
  created_at: string;
}

export type PapelEquipe = 'admin' | 'planejamento';

export interface MembroEquipe {
  email: string;
  nome: string;
  created_at: string;
  usuario: string | null;
  papel: PapelEquipe;
}

/** Mês de agenda aberto para clientes recorrentes. `mes` no formato "AAAA-MM". */
export interface Janela {
  mes: string;
  aberta: boolean;
  aberta_por: string | null;
  created_at: string;
  updated_at: string;
}

export interface Configuracao {
  id: number;
  whatsapp_equipe: string | null;
  senha_padrao: string;
  apresentacao_ativa: boolean;
  apresentacao_nome: string | null;
  apresentacao_cargo: string | null;
  apresentacao_texto: string | null;
  apresentacao_foto: string | null;
  planejamento_dias_antes: number;
}

/** Apresentação da videomaker mostrada ao cliente quando ele entra no sistema. */
export type Apresentacao = Pick<
  Configuracao,
  'apresentacao_ativa' | 'apresentacao_nome' | 'apresentacao_cargo' | 'apresentacao_texto' | 'apresentacao_foto'
>;

/** Linha devolvida pela RPC ocupacao_slots */
export interface OcupacaoSlot {
  data: string;
  periodo: Periodo;
  proprio: boolean;
  tipo_cliente: TipoCliente | null;
}

export interface Slot {
  data: string;
  periodo: Periodo;
}

// ---------- Planejamento das gravações ----------

export type StatusPlanejamento = 'a_fazer' | 'em_andamento' | 'pronto' | 'cancelado';
export type StatusProposta = 'gerando' | 'pronta' | 'erro';

/** Um vídeo da proposta feita pela IA */
export interface VideoProposta {
  titulo: string;
  objetivo: string;
  formato: string;
  gancho: string;
  roteiro: string[];
  takes: string[];
  cta: string;
  legenda: string;
}

/** Proposta de planejamento da sessão, feita pela IA */
export interface Proposta {
  resumo: string;
  foco: string;
  videos: VideoProposta[];
  cronograma: string[];
  takes_extras: string[];
  preparar: string[];
  perguntas_para_o_cliente: string[];
}

export interface Planejamento {
  id: string;
  gravacao_id: string | null;
  cliente_id: string;
  data: string;
  periodo: Periodo;
  prazo: string;
  status: StatusPlanejamento;
  proposta: Proposta | null;
  proposta_status: StatusProposta;
  proposta_erro: string | null;
  proposta_pedida_em: string | null;
  proposta_gerada_em: string | null;
  proposta_instrucao: string | null;
  proposta_versao: number;
  link: string | null;
  anotacoes: string | null;
  ultima_alteracao: string | null;
  concluido_por: string | null;
  concluido_em: string | null;
  created_at: string;
  updated_at: string;
  clientes?: Cliente | null;
  gravacoes?: Gravacao | null;
}

/** Só o que a agenda precisa para mostrar a situação do planejamento de cada gravação */
export type PlanejamentoResumo = Pick<Planejamento, 'id' | 'gravacao_id' | 'status' | 'prazo' | 'proposta_status'>;

import { useCallback, useEffect, useMemo, useState, type DragEvent, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { ChevronLeft, ChevronRight, ClipboardList, GripVertical, Paperclip, Plus } from 'lucide-react';
import { copiarTexto } from '../../lib/acesso';
import { mensagemLembrete } from '../../lib/mensagens';
import { useAuth } from '../../contexts/AuthContext';
import { abrirAnexo } from '../../lib/anexos';
import { supabase } from '../../lib/supabase';
import { useBloqueios, useTempoReal } from '../../lib/dados';
import {
  LISTA_PERIODOS,
  PERIODOS,
  chaveSlot,
  diasUteisDaSemana,
  emJanelaDeLembrete,
  fmtDiaMes,
  hojeBR,
  inicioDaSemana,
  motivoSlotFechado,
  nomeDiaCurto,
  somarDias,
} from '../../lib/datas';
import type { Gravacao, Periodo, PlanejamentoResumo, Slot, Solicitacao } from '../../lib/tipos';
import type { DadosConfirmacao } from '../../lib/mensagens';
import { Botao, Carregando, Modal, Selo, useToast } from '../../components/ui';
import { ResumoHorario } from '../../components/comuns';
import { GravacaoModal, NovaGravacaoModal } from '../../components/painel/ModaisGravacao';
import { ModalConfirmada } from '../../components/painel/Mensagens';
import { useMover } from '../../components/painel/acoes';

type PedidoSlot = Pick<Solicitacao, 'opcao1_data' | 'opcao1_periodo' | 'opcao2_data' | 'opcao2_periodo'>;

export default function Agenda() {
  const { mostrar } = useToast();
  const { papel } = useAuth();
  // Quem planeja só vê a agenda: não agenda, não arrasta e não altera gravações
  const leitura = papel !== 'admin';
  const hoje = hojeBR();
  // relógio de 1 em 1 minuto: acende a bolinha de lembrete 1h30 antes de cada gravação
  const [agora, setAgora] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setAgora(new Date()), 60_000);
    return () => clearInterval(t);
  }, []);
  const [semana, setSemana] = useState(inicioDaSemana(hoje));
  const dias = diasUteisDaSemana(semana);
  const sexta = dias[4];
  const { mapa, pronto } = useBloqueios(semana, sexta);

  const [gravacoes, setGravacoes] = useState<Gravacao[] | null>(null);
  const [pendentes, setPendentes] = useState<PedidoSlot[]>([]);
  const [aberta, setAberta] = useState<Gravacao | null>(null);
  const [nova, setNova] = useState<{ slot: Slot | null } | null>(null);
  const [arrastando, setArrastando] = useState<string | null>(null);
  const [alvo, setAlvo] = useState<string | null>(null);
  const [planejamentos, setPlanejamentos] = useState<Map<string, PlanejamentoResumo>>(new Map());
  const [confirmada, setConfirmada] = useState<DadosConfirmacao | null>(null);
  const [vendo, setVendo] = useState<Gravacao | null>(null);

  const carregar = useCallback(async () => {
    const [g, s, pl] = await Promise.all([
      supabase
        .from('gravacoes')
        .select('*, clientes(*)')
        .in('status', ['confirmada', 'realizada', 'nao_realizada'])
        .gte('data', semana)
        .lte('data', sexta),
      leitura
        ? Promise.resolve({ data: [] })
        : supabase
            .from('solicitacoes')
            .select('opcao1_data, opcao1_periodo, opcao2_data, opcao2_periodo')
            .eq('status', 'pendente'),
      supabase
        .from('planejamentos')
        .select('id, gravacao_id, status, prazo, proposta_status')
        .gte('data', semana)
        .lte('data', sexta),
    ]);
    setGravacoes((g.data as Gravacao[] | null) ?? []);
    setPendentes((s.data as PedidoSlot[] | null) ?? []);
    const mapaPl = new Map<string, PlanejamentoResumo>();
    for (const x of (pl.data as PlanejamentoResumo[] | null) ?? []) if (x.gravacao_id) mapaPl.set(x.gravacao_id, x);
    setPlanejamentos(mapaPl);
  }, [semana, sexta, leitura]);

  useEffect(() => {
    carregar();
  }, [carregar]);
  useTempoReal(leitura ? ['gravacoes', 'planejamentos'] : ['gravacoes', 'solicitacoes', 'planejamentos'], carregar);

  const { mover, modal: modalTroca } = useMover(carregar);

  // Uma gravação por horário; "não realizada" só aparece se não houver outra no mesmo horário.
  const porSlot = useMemo(() => {
    const m = new Map<string, Gravacao>();
    for (const g of gravacoes ?? []) {
      const k = chaveSlot(g.data, g.periodo);
      if (!m.has(k) || g.status !== 'nao_realizada') m.set(k, g);
    }
    return m;
  }, [gravacoes]);

  const pedidosPorSlot = useMemo(() => {
    const m = new Map<string, number>();
    for (const s of pendentes) {
      for (const k of [chaveSlot(s.opcao1_data, s.opcao1_periodo), chaveSlot(s.opcao2_data, s.opcao2_periodo)]) {
        m.set(k, (m.get(k) ?? 0) + 1);
      }
    }
    return m;
  }, [pendentes]);

  const soltar = async (e: DragEvent, slot: Slot) => {
    e.preventDefault();
    setAlvo(null);
    const id = e.dataTransfer.getData('text/plain');
    setArrastando(null);
    const g = gravacoes?.find((x) => x.id === id);
    if (!g) return;
    if (motivoSlotFechado(slot.data, slot.periodo, mapa)) return mostrar('Esse horário está bloqueado.', 'erro');
    if (slot.data < hoje) return mostrar('Não é possível mover para uma data que já passou.', 'erro');
    await mover(g, slot);
  };

  if (!gravacoes || !pronto) return <Carregando />;

  function celula(slot: Slot): ReactNode {
    const chave = chaveSlot(slot.data, slot.periodo);
    const fechado = motivoSlotFechado(slot.data, slot.periodo, mapa);
    const g = porSlot.get(chave);
    const pedidos = pedidosPorSlot.get(chave) ?? 0;
    const passado = slot.data < hoje;
    const destacado = alvo === chave && !!arrastando && !fechado && !passado;
    const alvoProps = leitura ? {} : {
      onDragOver: (e: DragEvent) => {
        if (fechado || passado) return;
        e.preventDefault();
        setAlvo(chave);
      },
      onDragLeave: () => setAlvo((a) => (a === chave ? null : a)),
      onDrop: (e: DragEvent) => soltar(e, slot),
    };
    const base = `min-h-[104px] rounded-xl text-left transition-colors ${destacado ? 'ring-2 ring-azul ring-offset-2 ring-offset-fundo' : ''}`;

    if (fechado) {
      return (
        <div
          className={`${base} flex items-center justify-center bg-superficie2 p-2.5 text-center text-xs text-apagado [background-image:repeating-linear-gradient(135deg,transparent_0_8px,rgb(var(--linha)/.6)_8px_9px)]`}
        >
          {fechado}
        </div>
      );
    }

    if (g) {
      const c = g.clientes;
      const corBorda =
        g.status === 'realizada'
          ? 'border-l-verde'
          : g.status === 'nao_realizada'
            ? 'border-l-vermelho'
            : c?.tipo === 'novo'
              ? 'border-l-ambar'
              : 'border-l-azul';
      const arrastavel = !leitura && g.status === 'confirmada' && !passado;
      const pl = g.status === 'confirmada' && !passado ? planejamentos.get(g.id) : undefined;
      const lembrete = g.status === 'confirmada' && emJanelaDeLembrete(g.data, g.periodo, agora)
        ? mensagemLembrete({ nome_contato: c?.nome_contato, periodo: g.periodo })
        : null;
      return (
        <div {...alvoProps} className={`${base} relative`}>
          {lembrete && (
            <button
              onClick={() => copiarTexto(lembrete, mostrar, 'Mensagem copiada. É só colar no grupo.')}
              title={`Hora de confirmar: "${lembrete}" (clique pra copiar)`}
              aria-label="Copiar mensagem de confirmação da captação"
              className="absolute -right-1.5 -top-1.5 z-10 flex h-4 w-4 cursor-pointer items-center justify-center"
            >
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-ambar opacity-70" />
              <span className="relative inline-flex h-3 w-3 rounded-full bg-ambar ring-2 ring-fundo" />
            </button>
          )}
          <button
            draggable={arrastavel}
            onDragStart={(e) => {
              e.dataTransfer.setData('text/plain', g.id);
              e.dataTransfer.effectAllowed = 'move';
              setArrastando(g.id);
            }}
            onDragEnd={() => {
              setArrastando(null);
              setAlvo(null);
            }}
            onClick={() => (leitura ? setVendo(g) : setAberta(g))}
            className={`flex h-full min-h-[104px] w-full flex-col gap-1 rounded-xl border border-linha border-l-4 bg-superficie p-2.5 text-left hover:bg-superficie2 cursor-pointer ${corBorda} ${arrastando === g.id ? 'opacity-40' : ''} ${arrastavel ? 'active:cursor-grabbing' : ''}`}
          >
            <span className="flex w-full items-start justify-between gap-1">
              <span className="text-sm font-bold leading-tight">{c?.empresa}</span>
              {arrastavel && <GripVertical className="hidden h-4 w-4 shrink-0 text-apagado lg:block" aria-hidden />}
            </span>
            <span className="text-xs text-apagado">{c?.nome_contato}</span>
            {lembrete && <span className="text-xs font-semibold text-ambar-tinta">💬 {lembrete}</span>}
            {g.status === 'realizada' && <span className="text-xs font-semibold text-verde-tinta">Realizada</span>}
            {g.status === 'nao_realizada' && <span className="text-xs font-semibold text-vermelho-tinta">Não realizada</span>}
            {pl && <SituacaoPlanejamento pl={pl} hoje={hoje} />}
            {pedidos > 0 && (
              <span className="mt-auto text-xs font-semibold text-ambar-tinta">
                {pedidos} {pedidos === 1 ? 'pedido' : 'pedidos'} para este horário
              </span>
            )}
          </button>
        </div>
      );
    }

    return (
      <div {...alvoProps} className={`${base} flex flex-col border border-dashed border-linha p-1.5`}>
        {passado || leitura ? (
          <span className="m-auto text-xs text-apagado">{passado ? 'Sem gravação' : 'Livre'}</span>
        ) : (
          <button
            onClick={() => setNova({ slot })}
            className="flex flex-1 flex-col items-center justify-center gap-1 rounded-lg text-xs font-semibold text-apagado hover:bg-superficie2 hover:text-tinta cursor-pointer"
            aria-label={`Agendar em ${fmtDiaMes(slot.data)}, ${PERIODOS[slot.periodo].nome}`}
          >
            <Plus className="h-4 w-4" aria-hidden />
            Livre
            {pedidos > 0 && (
              <span className="text-ambar-tinta">
                {pedidos} {pedidos === 1 ? 'pedido' : 'pedidos'}
              </span>
            )}
          </button>
        )}
      </div>
    );
  }

  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="titulo text-3xl font-bold">Agenda</h1>
          <p className="mt-1 text-apagado">
            {leitura
              ? 'Gravações confirmadas da semana. Clique numa gravação para ver os detalhes e o planejamento.'
              : 'Arraste uma gravação para outro horário para remarcar. Clique para ver detalhes.'}
          </p>
        </div>
        {!leitura && (
          <Botao icone={<Plus className="h-4 w-4" />} onClick={() => setNova({ slot: null })}>
            Nova gravação
          </Botao>
        )}
      </div>

      <div className="mt-6 flex flex-wrap items-center gap-2">
        <button
          onClick={() => setSemana(somarDias(semana, -7))}
          className="flex h-10 w-10 items-center justify-center rounded-lg border border-linha bg-superficie hover:bg-superficie2 cursor-pointer"
          aria-label="Semana anterior"
        >
          <ChevronLeft className="h-5 w-5" />
        </button>
        <button
          onClick={() => setSemana(somarDias(semana, 7))}
          className="flex h-10 w-10 items-center justify-center rounded-lg border border-linha bg-superficie hover:bg-superficie2 cursor-pointer"
          aria-label="Próxima semana"
        >
          <ChevronRight className="h-5 w-5" />
        </button>
        <p className="titulo numeros px-2 text-xl font-bold">
          {fmtDiaMes(semana)} a {fmtDiaMes(sexta)}
        </p>
        {semana !== inicioDaSemana(hoje) && (
          <Botao variante="fantasma" tamanho="p" onClick={() => setSemana(inicioDaSemana(hoje))}>
            Esta semana
          </Botao>
        )}
        <div className="ml-auto flex flex-wrap gap-3 text-xs text-apagado">
          <Legenda cor="bg-ambar" texto="Cliente novo" />
          <Legenda cor="bg-azul" texto="Recorrente" />
          <Legenda cor="bg-verde" texto="Realizada" />
          <Legenda cor="bg-vermelho" texto="Não realizada" />
        </div>
      </div>

      {/* Grade: períodos nas linhas, dias nas colunas (no celular, um dia embaixo do outro) */}
      <div className="mt-4 overflow-x-auto">
        <div className="grid min-w-[300px] gap-3 lg:min-w-[900px] lg:grid-cols-[90px_repeat(5,minmax(0,1fr))] lg:gap-2">
          <div className="hidden lg:block" />
          {dias.map((d) => (
            <div key={d} className={`hidden rounded-lg px-2 py-2 text-center lg:block ${d === hoje ? 'bg-azul text-sobre' : ''}`}>
              <p className="text-xs font-semibold capitalize opacity-75">{nomeDiaCurto(d)}</p>
              <p className="titulo numeros text-2xl font-extrabold">{fmtDiaMes(d)}</p>
            </div>
          ))}

          {LISTA_PERIODOS.map((p) => (
            <LinhaPeriodo key={p} periodo={p} dias={dias} render={(d) => celula({ data: d, periodo: p })} />
          ))}

          {/* Celular / tablet: um cartão por dia */}
          {dias.map((d) => (
            <div key={`m-${d}`} className="rounded-xl border border-linha bg-superficie p-3 lg:hidden">
              <p className={`titulo mb-2 text-lg font-extrabold capitalize ${d === hoje ? 'text-azul-tinta' : ''}`}>
                {nomeDiaCurto(d)} {fmtDiaMes(d)}
                {d === hoje && <span className="ml-2 text-xs font-semibold">hoje</span>}
              </p>
              <div className="grid gap-2 sm:grid-cols-2">
                {LISTA_PERIODOS.map((p) => (
                  <div key={p}>
                    <p className="mb-1 text-xs font-semibold text-apagado">
                      {PERIODOS[p].nome}, {PERIODOS[p].horario}
                    </p>
                    {celula({ data: d, periodo: p })}
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>

      <GravacaoModal
        gravacao={aberta}
        planejamento={aberta ? planejamentos.get(aberta.id) : undefined}
        aoFechar={() => setAberta(null)}
        aoMudar={carregar}
      />
      <NovaGravacaoModal
        aberto={!!nova}
        slotInicial={nova?.slot}
        aoFechar={() => setNova(null)}
        aoSalvar={carregar}
        aoAgendado={setConfirmada}
      />
      <ModalConfirmada dados={confirmada} aoFechar={() => setConfirmada(null)} />
      <GravacaoLeituraModal
        gravacao={vendo}
        planejamento={vendo ? planejamentos.get(vendo.id) : undefined}
        aoFechar={() => setVendo(null)}
      />
      {modalTroca}
    </div>
  );
}

function LinhaPeriodo({ periodo, dias, render }: { periodo: Periodo; dias: string[]; render: (dia: string) => ReactNode }) {
  const p = PERIODOS[periodo];
  return (
    <>
      <div className="hidden flex-col justify-center pr-2 lg:flex">
        <p className="titulo text-lg font-bold">{p.nome}</p>
        <p className="numeros text-xs text-apagado">{p.horario}</p>
      </div>
      {dias.map((d) => (
        <div key={d} className="hidden lg:block">
          {render(d)}
        </div>
      ))}
    </>
  );
}

function Legenda({ cor, texto }: { cor: string; texto: string }) {
  return (
    <span className="flex items-center gap-1.5">
      <span className={`h-2.5 w-2.5 rounded-sm ${cor}`} aria-hidden />
      {texto}
    </span>
  );
}

/** Linha curta no cartão da gravação: como está o planejamento dela */
function SituacaoPlanejamento({ pl, hoje }: { pl: PlanejamentoResumo; hoje: string }) {
  const [texto, cor] =
    pl.status === 'pronto'
      ? ['Planejamento pronto', 'text-verde-tinta']
      : pl.status === 'em_andamento'
        ? ['Planejamento em andamento', 'text-azul-tinta']
        : pl.prazo < hoje
          ? ['Planejamento atrasado', 'text-vermelho-tinta']
          : pl.prazo === hoje
            ? ['Planejar hoje', 'text-ambar-tinta']
            : [`Planejar até ${fmtDiaMes(pl.prazo)}`, 'text-apagado'];
  return (
    <span className={`flex items-center gap-1 text-xs font-semibold ${cor}`}>
      <ClipboardList className="h-3.5 w-3.5 shrink-0" aria-hidden /> {texto}
    </span>
  );
}

/** Detalhes da gravação para quem só vê a agenda (sem ações de alterar) */
function GravacaoLeituraModal({
  gravacao,
  planejamento,
  aoFechar,
}: {
  gravacao: Gravacao | null;
  planejamento?: PlanejamentoResumo;
  aoFechar: () => void;
}) {
  const navegar = useNavigate();
  if (!gravacao) return null;
  const c = gravacao.clientes;
  return (
    <Modal
      aberto
      aoFechar={aoFechar}
      titulo={c?.empresa ?? 'Gravação'}
      rodape={
        <>
          <Botao variante="secundario" onClick={aoFechar}>
            Fechar
          </Botao>
          {planejamento && (
            <Botao icone={<ClipboardList className="h-4 w-4" />} onClick={() => navegar(`/painel?p=${planejamento.id}`)}>
              Abrir planejamento
            </Botao>
          )}
        </>
      }
    >
      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          <Selo tipo={c?.tipo === 'novo' ? 'novo' : 'recorrente'}>{c?.tipo === 'novo' ? 'Cliente novo' : 'Recorrente'}</Selo>
          {gravacao.status === 'realizada' && <Selo tipo="sucesso">Realizada</Selo>}
          {gravacao.status === 'nao_realizada' && <Selo tipo="erro">Não realizada</Selo>}
        </div>
        <ResumoHorario data={gravacao.data} periodo={gravacao.periodo} tamanho="g" />
        <dl className="grid gap-3 rounded-lg bg-superficie2 p-4 text-sm sm:grid-cols-2">
          <div>
            <dt className="text-apagado">Contato</dt>
            <dd className="font-medium">{c?.nome_contato}</dd>
          </div>
          <div>
            <dt className="text-apagado">Local</dt>
            <dd className="font-medium">
              {gravacao.local_tipo === 'cliente'
                ? `No local do cliente${gravacao.endereco ? `: ${gravacao.endereco}` : ''}`
                : 'No estúdio da G7'}
            </dd>
          </div>
        </dl>
        {gravacao.observacoes && (
          <div>
            <p className="text-sm font-semibold">Observações do cliente</p>
            <p className="mt-1 whitespace-pre-line text-sm text-apagado">{gravacao.observacoes}</p>
          </div>
        )}
        {gravacao.anexo_path && (
          <button
            onClick={() => gravacao.anexo_path && abrirAnexo(gravacao.anexo_path)}
            className="flex w-full items-center gap-2 rounded-lg border border-linha p-3 text-left text-sm hover:border-azul cursor-pointer"
          >
            <Paperclip className="h-4 w-4 shrink-0 text-azul" aria-hidden />
            <span className="truncate font-medium">{gravacao.anexo_nome ?? 'Arquivo do cliente'}</span>
          </button>
        )}
        {planejamento && <SituacaoPlanejamento pl={planejamento} hoje={hojeBR()} />}
      </div>
    </Modal>
  );
}

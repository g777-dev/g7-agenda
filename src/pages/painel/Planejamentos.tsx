import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  ChevronDown,
  CircleCheck,
  Copy,
  ExternalLink,
  History,
  LoaderCircle,
  Paperclip,
  Play,
  RotateCcw,
  Save,
  Sparkles,
} from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { mensagemErro } from '../../lib/erros';
import { useTempoReal } from '../../lib/dados';
import { PERIODOS, fmtDataHora, fmtDiaMes, hojeBR, nomeDia, nomeDiaCurto, somarDias } from '../../lib/datas';
import { abrirAnexo } from '../../lib/anexos';
import { copiarTexto } from '../../lib/acesso';
import { textoPlanejamento } from '../../lib/mensagens';
import type { Planejamento, Proposta, StatusPlanejamento, VideoProposta } from '../../lib/tipos';
import { AreaTexto, Aviso, Botao, Campo, Cartao, Carregando, Entrada, Modal, Selo, Vazio, useToast } from '../../components/ui';

type Aba = 'abertos' | 'prontos' | 'anteriores';

/** A IA costuma levar uns 30 segundos; passados 5 minutos, consideramos que não respondeu. */
const LIMITE_IA_MS = 5 * 60_000;

const diaCurto = (iso: string) => `${nomeDiaCurto(iso)} ${fmtDiaMes(iso)}`;

export default function Planejamentos() {
  const hoje = hojeBR();
  const [parametros, setParametros] = useSearchParams();
  const destaque = parametros.get('p');
  const [lista, setLista] = useState<Planejamento[] | null>(null);
  const [aba, setAba] = useState<Aba>('abertos');
  const [, setRelogio] = useState(0);

  const carregar = useCallback(async () => {
    const { data } = await supabase
      .from('planejamentos')
      .select('*, clientes(*), gravacoes(*)')
      .gte('data', somarDias(hojeBR(), -60))
      .order('data');
    setLista((data as Planejamento[] | null) ?? []);
  }, []);

  useEffect(() => {
    carregar();
  }, [carregar]);
  useTempoReal(['planejamentos', 'gravacoes'], carregar);

  // Enquanto alguma proposta está sendo escrita, atualiza a tela para perceber se a IA travou
  const algumaGerando = !!lista?.some((p) => p.proposta_status === 'gerando');
  useEffect(() => {
    if (!algumaGerando) return;
    const t = setInterval(() => setRelogio((n) => n + 1), 30_000);
    return () => clearInterval(t);
  }, [algumaGerando]);

  const grupos = useMemo(() => {
    const abertos: Planejamento[] = [];
    const prontos: Planejamento[] = [];
    const anteriores: Planejamento[] = [];
    for (const p of lista ?? []) {
      if (p.status === 'cancelado' || p.data < hoje) anteriores.push(p);
      else if (p.status === 'pronto') prontos.push(p);
      else abertos.push(p);
    }
    abertos.sort((a, b) => (a.prazo === b.prazo ? (a.data < b.data ? -1 : 1) : a.prazo < b.prazo ? -1 : 1));
    anteriores.sort((a, b) => (a.data < b.data ? 1 : -1));
    return { abertos, prontos, anteriores };
  }, [lista, hoje]);

  // Link de uma notificação ou da agenda (?p=id): abre a aba certa e rola até o planejamento
  useEffect(() => {
    if (!destaque || !lista) return;
    const p = lista.find((x) => x.id === destaque);
    if (!p) return;
    const alvo: Aba = grupos.prontos.includes(p) ? 'prontos' : grupos.anteriores.includes(p) ? 'anteriores' : 'abertos';
    setAba(alvo);
    const t = setTimeout(() => document.getElementById(`pl-${destaque}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 120);
    return () => clearTimeout(t);
  }, [destaque, lista, grupos]);

  if (!lista) return <Carregando />;

  const abas: { id: Aba; texto: string; n: number }[] = [
    { id: 'abertos', texto: 'A planejar', n: grupos.abertos.length },
    { id: 'prontos', texto: 'Prontos', n: grupos.prontos.length },
    { id: 'anteriores', texto: 'Anteriores', n: grupos.anteriores.length },
  ];
  const atuais = grupos[aba];

  return (
    <div className="mx-auto max-w-4xl">
      <h1 className="titulo text-3xl font-bold">Planejamento</h1>
      <p className="mt-1 max-w-2xl text-apagado">
        Cada gravação confirmada aparece aqui com uma proposta feita pela IA. Revise, ajuste e marque como pronto até o
        prazo.
      </p>

      <div className="mt-6 inline-flex rounded-lg border border-linha bg-superficie p-1" role="tablist" aria-label="Situação">
        {abas.map((a) => (
          <button
            key={a.id}
            role="tab"
            aria-selected={aba === a.id}
            onClick={() => {
              setAba(a.id);
              if (destaque) setParametros({}, { replace: true });
            }}
            className={`flex items-center gap-2 rounded-md px-3 py-1.5 text-sm font-semibold transition-colors cursor-pointer ${
              aba === a.id ? 'bg-azul text-sobre' : 'text-apagado hover:text-tinta'
            }`}
          >
            {a.texto}
            <span className="numeros text-xs opacity-80">{a.n}</span>
          </button>
        ))}
      </div>

      <div className="mt-4 space-y-4">
        {atuais.length === 0 ? (
          aba === 'abertos' ? (
            <Vazio
              titulo="Nada para planejar agora"
              texto="Quando uma gravação for confirmada na agenda, ela aparece aqui com a proposta da IA."
            />
          ) : aba === 'prontos' ? (
            <Vazio titulo="Nenhum planejamento pronto" texto="Os planejamentos que você marcar como prontos ficam aqui até a gravação." />
          ) : (
            <Vazio titulo="Nada por aqui" texto="Gravações dos últimos 60 dias e as canceladas aparecem aqui." />
          )
        ) : (
          atuais.map((p) => <CartaoPlanejamento key={p.id} p={p} hoje={hoje} destacado={p.id === destaque} />)
        )}
      </div>
    </div>
  );
}

// ---------- Um planejamento ----------

function CartaoPlanejamento({ p, hoje, destacado }: { p: Planejamento; hoje: string; destacado: boolean }) {
  const { mostrar } = useToast();
  const c = p.clientes;
  const g = p.gravacoes;
  const cancelado = p.status === 'cancelado';
  const passou = p.data < hoje;
  const editavel = !cancelado && !passou;
  const [salvandoStatus, setSalvandoStatus] = useState<StatusPlanejamento | null>(null);
  const [novaVersao, setNovaVersao] = useState(false);

  const mudarStatus = async (status: StatusPlanejamento) => {
    setSalvandoStatus(status);
    const { error } = await supabase.rpc('planejamento_salvar', { p_id: p.id, p_status: status });
    setSalvandoStatus(null);
    if (error) return mostrar(mensagemErro(error), 'erro');
    mostrar(status === 'pronto' ? 'Planejamento marcado como pronto.' : status === 'em_andamento' ? 'Planejamento em andamento.' : 'Planejamento reaberto.');
  };

  const local =
    g?.local_tipo === 'cliente'
      ? `No local do cliente${g.endereco ? `: ${g.endereco}` : ''}`
      : g
        ? 'No estúdio da G7'
        : null;

  return (
    <Cartao
      className={`p-4 sm:p-5 ${destacado ? 'ring-2 ring-azul ring-offset-2 ring-offset-fundo' : ''} ${
        cancelado ? 'opacity-75' : ''
      }`}
    >
      <div id={`pl-${p.id}`} className="flex scroll-mt-24 flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="titulo text-xl font-bold">{c?.empresa ?? 'Cliente'}</h2>
            {c && <Selo tipo={c.tipo === 'novo' ? 'novo' : 'recorrente'}>{c.tipo === 'novo' ? 'Cliente novo' : 'Recorrente'}</Selo>}
          </div>
          <p className="mt-1 text-sm font-semibold">
            <span className="capitalize">{nomeDia(p.data)}</span>, {fmtDiaMes(p.data)}, {PERIODOS[p.periodo].nome.toLowerCase()} (
            <span className="numeros">{PERIODOS[p.periodo].horario}</span>)
          </p>
          {local && <p className="text-sm text-apagado">{local}</p>}
        </div>
        <SituacaoPrazo p={p} hoje={hoje} />
      </div>

      {p.ultima_alteracao && (
        <p className="mt-2 flex items-center gap-1.5 text-xs text-apagado">
          <History className="h-3.5 w-3.5 shrink-0" aria-hidden /> {p.ultima_alteracao}
        </p>
      )}

      {(g?.observacoes || g?.anexo_path) && (
        <div className="mt-3 space-y-2 rounded-lg bg-superficie2 p-3">
          {g?.observacoes && (
            <p className="whitespace-pre-line text-sm">
              <span className="font-semibold">O cliente escreveu: </span>
              {g.observacoes}
            </p>
          )}
          {g?.anexo_path && (
            <button
              onClick={() => g.anexo_path && abrirAnexo(g.anexo_path)}
              className="flex items-center gap-1.5 text-sm font-medium text-azul-tinta hover:underline cursor-pointer"
            >
              <Paperclip className="h-4 w-4" aria-hidden /> {g.anexo_nome ?? 'Arquivo do cliente'}
            </button>
          )}
        </div>
      )}

      <SecaoProposta p={p} editavel={editavel} aoPedirVersao={() => setNovaVersao(true)} />

      {editavel && (
        <>
          <AreaDeTrabalho p={p} />
          <div className="mt-4 flex flex-wrap gap-2 border-t border-linha pt-4">
            {p.status === 'a_fazer' && (
              <Botao
                variante="secundario"
                icone={<Play className="h-4 w-4" />}
                carregando={salvandoStatus === 'em_andamento'}
                onClick={() => mudarStatus('em_andamento')}
              >
                Começar
              </Botao>
            )}
            {p.status !== 'pronto' ? (
              <Botao
                icone={<CircleCheck className="h-4 w-4" />}
                carregando={salvandoStatus === 'pronto'}
                onClick={() => mudarStatus('pronto')}
              >
                Marcar como pronto
              </Botao>
            ) : (
              <Botao
                variante="secundario"
                icone={<RotateCcw className="h-4 w-4" />}
                carregando={salvandoStatus === 'em_andamento'}
                onClick={() => mudarStatus('em_andamento')}
              >
                Reabrir
              </Botao>
            )}
          </div>
        </>
      )}

      {!editavel && (p.link || p.anotacoes) && (
        <div className="mt-4 space-y-2 border-t border-linha pt-4 text-sm">
          {p.link && <LinkPlanejamento url={p.link} />}
          {p.anotacoes && <p className="whitespace-pre-line text-apagado">{p.anotacoes}</p>}
        </div>
      )}

      <PedirVersaoModal p={p} aberto={novaVersao} aoFechar={() => setNovaVersao(false)} />
    </Cartao>
  );
}

function SituacaoPrazo({ p, hoje }: { p: Planejamento; hoje: string }) {
  if (p.status === 'cancelado') return <Selo tipo="erro">Gravação cancelada</Selo>;
  if (p.status === 'pronto')
    return (
      <div className="text-right">
        <Selo tipo="sucesso">
          <CircleCheck className="h-3.5 w-3.5" aria-hidden /> Pronto
        </Selo>
        {p.concluido_por && (
          <p className="mt-1 text-xs text-apagado">
            por {p.concluido_por}
            {p.concluido_em ? ` em ${fmtDataHora(new Date(p.concluido_em))}` : ''}
          </p>
        )}
      </div>
    );
  if (p.data < hoje) return <Selo tipo="neutro">Gravação já passou</Selo>;
  const andamento = p.status === 'em_andamento' ? <Selo tipo="recorrente">Em andamento</Selo> : null;
  const prazo =
    p.prazo < hoje ? (
      <Selo tipo="erro">Atrasado: era até {diaCurto(p.prazo)}</Selo>
    ) : p.prazo === hoje ? (
      <Selo tipo="pendente">Prazo hoje</Selo>
    ) : (
      <Selo tipo="neutro">Planejar até {diaCurto(p.prazo)}</Selo>
    );
  return (
    <div className="flex flex-wrap justify-end gap-1.5">
      {andamento}
      {prazo}
    </div>
  );
}

// ---------- Proposta da IA ----------

function SecaoProposta({ p, editavel, aoPedirVersao }: { p: Planejamento; editavel: boolean; aoPedirVersao: () => void }) {
  const { mostrar } = useToast();
  const [aberta, setAberta] = useState(false);
  const [tentando, setTentando] = useState(false);
  const travou =
    p.proposta_status === 'gerando' &&
    !!p.proposta_pedida_em &&
    Date.now() - new Date(p.proposta_pedida_em).getTime() > LIMITE_IA_MS;
  const gerando = p.proposta_status === 'gerando' && !travou;
  const erro = p.proposta_status === 'erro' || travou;

  const tentarDeNovo = async () => {
    setTentando(true);
    const { error } = await supabase.rpc('planejamento_nova_proposta', { p_id: p.id, p_instrucao: p.proposta_instrucao });
    setTentando(false);
    if (error) mostrar(mensagemErro(error), 'erro');
  };

  const copiar = (proposta: Proposta) =>
    copiarTexto(
      textoPlanejamento(
        p.clientes?.empresa ?? 'Cliente',
        { data: p.data, periodo: p.periodo, local_tipo: p.gravacoes?.local_tipo, endereco: p.gravacoes?.endereco },
        proposta,
      ),
      mostrar,
      'Planejamento copiado.',
    );

  return (
    <section className="mt-4 rounded-xl border border-linha" aria-label="Proposta da IA">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-linha px-4 py-3">
        <p className="flex items-center gap-2 text-sm font-semibold">
          <Sparkles className="h-4 w-4 text-azul" aria-hidden /> Proposta da IA
          {p.proposta_versao > 1 && <span className="text-xs font-normal text-apagado">versão {p.proposta_versao}</span>}
        </p>
        {p.proposta && !gerando && (
          <div className="flex flex-wrap gap-2">
            <Botao tamanho="p" variante="secundario" icone={<Copy className="h-4 w-4" />} onClick={() => p.proposta && copiar(p.proposta)}>
              Copiar planejamento
            </Botao>
            {editavel && (
              <Botao tamanho="p" variante="fantasma" icone={<Sparkles className="h-4 w-4" />} onClick={aoPedirVersao}>
                Pedir outra versão
              </Botao>
            )}
          </div>
        )}
      </div>

      <div className="px-4 py-3">
        {gerando && (
          <p className="flex items-center gap-2 py-2 text-sm text-apagado" role="status">
            <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden />
            {p.proposta ? 'A IA está escrevendo uma nova versão.' : 'A IA está montando a proposta.'} Leva cerca de 30
            segundos.
          </p>
        )}

        {erro && (
          <Aviso tipo="erro" titulo="A proposta não saiu" className="my-1">
            <p>{travou ? 'A IA não respondeu a tempo.' : p.proposta_erro ?? 'Algo deu errado ao montar a proposta.'}</p>
            {editavel && (
              <Botao className="mt-2" tamanho="p" variante="secundario" carregando={tentando} onClick={tentarDeNovo}>
                Tentar de novo
              </Botao>
            )}
          </Aviso>
        )}

        {p.proposta && !gerando && (
          <div className="space-y-3">
            {p.proposta.foco && <p className="font-semibold">{p.proposta.foco}</p>}
            <p className="text-sm leading-relaxed text-apagado">{p.proposta.resumo}</p>
            {p.proposta_instrucao && (
              <p className="text-xs text-apagado">Versão feita com o pedido: "{p.proposta_instrucao}"</p>
            )}

            {!aberta ? (
              <>
                <ol className="space-y-1.5 text-sm">
                  {p.proposta.videos.map((v, i) => (
                    <li key={i} className="flex items-baseline gap-2">
                      <span className="numeros w-5 shrink-0 text-right text-apagado">{i + 1}.</span>
                      <span className="font-medium">{v.titulo}</span>
                      {v.objetivo && <span className="text-xs text-apagado">{v.objetivo}</span>}
                    </li>
                  ))}
                </ol>
                <Botao
                  tamanho="p"
                  variante="secundario"
                  icone={<ChevronDown className="h-4 w-4" />}
                  onClick={() => setAberta(true)}
                >
                  Ver proposta completa
                </Botao>
              </>
            ) : (
              <PropostaCompleta proposta={p.proposta} aoFechar={() => setAberta(false)} />
            )}
          </div>
        )}
      </div>
    </section>
  );
}

function PropostaCompleta({ proposta, aoFechar }: { proposta: Proposta; aoFechar: () => void }) {
  return (
    <div className="space-y-4">
      <div className="space-y-3">
        {proposta.videos.map((v, i) => (
          <CartaoVideo key={i} v={v} n={i + 1} />
        ))}
      </div>
      <ListaSecao titulo="Ordem da gravação" itens={proposta.cronograma} numeros />
      <ListaSecao titulo="Imagens extras para aproveitar a sessão" itens={proposta.takes_extras} />
      <ListaSecao titulo="Preparar antes" itens={proposta.preparar} />
      <ListaSecao titulo="Confirmar com o cliente" itens={proposta.perguntas_para_o_cliente} />
      <Botao tamanho="p" variante="fantasma" icone={<ChevronDown className="h-4 w-4 rotate-180" />} onClick={aoFechar}>
        Mostrar menos
      </Botao>
    </div>
  );
}

function CartaoVideo({ v, n }: { v: VideoProposta; n: number }) {
  return (
    <article className="rounded-lg bg-superficie2 p-3.5">
      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
        <h3 className="font-bold">
          <span className="numeros text-apagado">{n}.</span> {v.titulo}
        </h3>
        {v.objetivo && <Selo tipo="neutro">{v.objetivo}</Selo>}
      </div>
      {v.formato && <p className="mt-0.5 text-xs text-apagado">{v.formato}</p>}
      <p className="mt-2 border-l-2 border-azul pl-3 text-sm font-medium">{v.gancho}</p>
      {v.roteiro.length > 0 && (
        <ol className="mt-2 list-decimal space-y-1 pl-5 text-sm">
          {v.roteiro.map((r, i) => (
            <li key={i}>{r}</li>
          ))}
        </ol>
      )}
      <dl className="mt-2 space-y-1 text-sm">
        {v.takes.length > 0 && (
          <div>
            <dt className="inline font-semibold">Takes: </dt>
            <dd className="inline text-apagado">{v.takes.join('; ')}</dd>
          </div>
        )}
        {v.cta && (
          <div>
            <dt className="inline font-semibold">CTA: </dt>
            <dd className="inline text-apagado">{v.cta}</dd>
          </div>
        )}
        {v.legenda && (
          <div>
            <dt className="inline font-semibold">Legenda: </dt>
            <dd className="inline text-apagado">{v.legenda}</dd>
          </div>
        )}
      </dl>
    </article>
  );
}

function ListaSecao({ titulo, itens, numeros }: { titulo: string; itens: string[]; numeros?: boolean }) {
  if (!itens.length) return null;
  const Lista = numeros ? 'ol' : 'ul';
  return (
    <div>
      <h3 className="text-sm font-semibold">{titulo}</h3>
      <Lista className={`mt-1 space-y-1 pl-5 text-sm text-apagado ${numeros ? 'list-decimal' : 'list-disc'}`}>
        {itens.map((x, i) => (
          <li key={i}>{x}</li>
        ))}
      </Lista>
    </div>
  );
}

// ---------- Link e anotações ----------

function AreaDeTrabalho({ p }: { p: Planejamento }) {
  const { mostrar } = useToast();
  const [link, setLink] = useState(p.link ?? '');
  const [anotacoes, setAnotacoes] = useState(p.anotacoes ?? '');
  const [salvando, setSalvando] = useState(false);
  const mudou = link.trim() !== (p.link ?? '') || anotacoes.trim() !== (p.anotacoes ?? '');

  // Atualiza com o que veio do banco (outra pessoa salvou), sem apagar o que está sendo digitado
  useEffect(() => {
    if (!mudou) {
      setLink(p.link ?? '');
      setAnotacoes(p.anotacoes ?? '');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p.link, p.anotacoes]);

  const salvar = async () => {
    setSalvando(true);
    const { error } = await supabase.rpc('planejamento_salvar', {
      p_id: p.id,
      p_link: link.trim(),
      p_anotacoes: anotacoes.trim(),
    });
    setSalvando(false);
    if (error) return mostrar(mensagemErro(error), 'erro');
    mostrar('Anotações salvas.');
  };

  return (
    <div className="mt-4 grid gap-4 sm:grid-cols-2">
      <Campo rotulo="Link do planejamento" htmlFor={`link-${p.id}`} dica="Planilha, documento ou pasta com o planejamento final.">
        <Entrada
          id={`link-${p.id}`}
          type="url"
          inputMode="url"
          placeholder="https://"
          value={link}
          onChange={(e) => setLink(e.target.value)}
        />
      </Campo>
      <Campo rotulo="Anotações" htmlFor={`notas-${p.id}`} dica="A IA também lê estas anotações quando você pede outra versão.">
        <AreaTexto
          id={`notas-${p.id}`}
          rows={3}
          className="min-h-[44px]"
          value={anotacoes}
          onChange={(e) => setAnotacoes(e.target.value)}
        />
      </Campo>
      {(mudou || p.link) && (
        <div className="flex flex-wrap items-center gap-3 sm:col-span-2">
          {mudou && (
            <Botao tamanho="p" icone={<Save className="h-4 w-4" />} carregando={salvando} onClick={salvar}>
              Salvar anotações
            </Botao>
          )}
          {!mudou && p.link && <LinkPlanejamento url={p.link} />}
        </div>
      )}
    </div>
  );
}

function LinkPlanejamento({ url }: { url: string }) {
  return (
    <a
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      className="inline-flex items-center gap-1.5 text-sm font-semibold text-azul-tinta hover:underline"
    >
      <ExternalLink className="h-4 w-4" aria-hidden /> Abrir o planejamento
    </a>
  );
}

// ---------- Pedir outra versão ----------

function PedirVersaoModal({ p, aberto, aoFechar }: { p: Planejamento; aberto: boolean; aoFechar: () => void }) {
  const { mostrar } = useToast();
  const [instrucao, setInstrucao] = useState('');
  const [enviando, setEnviando] = useState(false);

  useEffect(() => {
    if (aberto) setInstrucao('');
  }, [aberto]);

  const pedir = async () => {
    setEnviando(true);
    const { error } = await supabase.rpc('planejamento_nova_proposta', { p_id: p.id, p_instrucao: instrucao.trim() });
    setEnviando(false);
    if (error) return mostrar(mensagemErro(error), 'erro');
    mostrar('Pedido enviado. A nova versão fica pronta em cerca de 30 segundos.');
    aoFechar();
  };

  return (
    <Modal
      aberto={aberto}
      aoFechar={aoFechar}
      titulo={`Outra versão para ${p.clientes?.empresa ?? 'o cliente'}`}
      rodape={
        <>
          <Botao variante="secundario" onClick={aoFechar}>
            Voltar
          </Botao>
          <Botao icone={<Sparkles className="h-4 w-4" />} carregando={enviando} onClick={pedir}>
            Pedir nova proposta
          </Botao>
        </>
      }
    >
      <div className="space-y-3">
        <Campo
          rotulo="O que mudar nesta versão?"
          htmlFor="instrucao-ia"
          dica="Opcional. A proposta atual é substituída pela nova."
        >
          <AreaTexto
            id="instrucao-ia"
            rows={4}
            maxLength={600}
            placeholder="Ex.: mais foco no Natal, 8 vídeos, sem o dono aparecer, mais humor"
            value={instrucao}
            onChange={(e) => setInstrucao(e.target.value)}
          />
        </Campo>
        {p.anotacoes && <p className="text-xs text-apagado">A IA também vai ler as suas anotações deste planejamento.</p>}
      </div>
    </Modal>
  );
}

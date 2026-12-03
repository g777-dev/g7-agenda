import { useCallback, useEffect, useState } from 'react';
import { BellRing, Copy } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { copiarTexto } from '../../lib/acesso';
import { mensagemLembrete } from '../../lib/mensagens';
import { PERIODOS, emJanelaDeLembrete, hojeBR, minutosAteInicio } from '../../lib/datas';
import type { Periodo } from '../../lib/tipos';
import { useToast } from '../ui';

interface Item {
  id: string;
  data: string;
  periodo: Periodo;
  clientes: { empresa: string | null; nome_contato: string | null } | null;
}

/** Alerta no topo de todo o painel: 1h30 antes de cada captação, com a mensagem pronta pra copiar. */
export function AvisoLembretes() {
  const { mostrar } = useToast();
  const [lista, setLista] = useState<Item[]>([]);
  const [agora, setAgora] = useState(() => new Date());

  const carregar = useCallback(async () => {
    const { data } = await supabase
      .from('gravacoes')
      .select('id, data, periodo, clientes(empresa, nome_contato)')
      .eq('status', 'confirmada')
      .eq('data', hojeBR());
    setLista((data as unknown as Item[]) ?? []);
  }, []);

  useEffect(() => {
    carregar();
    const t = setInterval(() => {
      setAgora(new Date());
      carregar();
    }, 60_000);
    return () => clearInterval(t);
  }, [carregar]);

  const ativos = lista.filter((g) => emJanelaDeLembrete(g.data, g.periodo, agora));
  if (!ativos.length) return null;

  return (
    <div className="mb-5 space-y-2">
      {ativos.map((g) => {
        const msg = mensagemLembrete({ nome_contato: g.clientes?.nome_contato, periodo: g.periodo });
        const falta = minutosAteInicio(g.data, g.periodo, agora);
        const quando = falta > 0 ? `começa em ${falta} min` : 'em andamento';
        return (
          <div key={g.id} className="flex flex-wrap items-center gap-3 rounded-lg border border-ambar bg-ambar/10 p-3">
            <span className="relative flex h-3 w-3 shrink-0">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-ambar opacity-70" />
              <span className="relative inline-flex h-3 w-3 rounded-full bg-ambar" />
            </span>
            <BellRing className="h-4 w-4 shrink-0 text-ambar-tinta" aria-hidden />
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold">
                Confirmar captação: {g.clientes?.empresa ?? 'Cliente'} às {PERIODOS[g.periodo].inicio} ({quando})
              </p>
              <p className="text-sm text-apagado">{msg}</p>
            </div>
            <button
              onClick={() => copiarTexto(msg, mostrar, 'Mensagem copiada. É só colar no grupo.')}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-md bg-ambar px-3 py-1.5 text-sm font-semibold text-black hover:opacity-90"
            >
              <Copy className="h-4 w-4" /> Copiar mensagem
            </button>
          </div>
        );
      })}
    </div>
  );
}

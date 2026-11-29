import { CircleCheck, Copy, MessageCircle } from 'lucide-react';
import { copiarTexto } from '../../lib/acesso';
import { mensagemConfirmacao, type DadosConfirmacao } from '../../lib/mensagens';
import { Botao, Modal, useToast } from '../ui';

/** Caixa com um texto pronto e o botão de copiar para colar no grupo do cliente. */
export function CaixaMensagem({ titulo, texto }: { titulo: string; texto: string }) {
  const { mostrar } = useToast();
  return (
    <div className="rounded-lg border border-linha bg-superficie p-3">
      <div className="mb-2 flex items-center justify-between gap-2">
        <p className="flex items-center gap-1.5 text-xs font-semibold text-apagado">
          <MessageCircle className="h-4 w-4" aria-hidden /> {titulo}
        </p>
        <Botao
          tamanho="p"
          variante="azul"
          icone={<Copy className="h-4 w-4" />}
          onClick={() => copiarTexto(texto, mostrar, 'Mensagem copiada. É só colar no grupo.')}
        >
          Copiar mensagem
        </Botao>
      </div>
      <p className="whitespace-pre-line text-sm">{texto}</p>
    </div>
  );
}

/** Abre logo depois de aprovar ou agendar: a gravação está confirmada e a mensagem está pronta. */
export function ModalConfirmada({ dados, aoFechar }: { dados: DadosConfirmacao | null; aoFechar: () => void }) {
  if (!dados) return null;
  return (
    <Modal
      aberto
      aoFechar={aoFechar}
      titulo={`Gravação de ${dados.empresa ?? 'cliente'} confirmada`}
      rodape={
        <Botao variante="secundario" onClick={aoFechar}>
          Fechar
        </Botao>
      }
    >
      <div className="space-y-3">
        <p className="flex items-start gap-2 text-sm text-apagado">
          <CircleCheck className="mt-0.5 h-4 w-4 shrink-0 text-verde" aria-hidden />
          Copie a mensagem e cole no grupo do cliente para avisar que está confirmado.
        </p>
        <CaixaMensagem titulo="Mensagem de confirmação" texto={mensagemConfirmacao(dados)} />
      </div>
    </Modal>
  );
}

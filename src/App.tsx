import type { ReactNode } from 'react';
import { Navigate, Route, Routes, useLocation, useSearchParams } from 'react-router-dom';
import { useAuth } from './contexts/AuthContext';
import { Botao, Carregando } from './components/ui';
import { Marca } from './components/comuns';
import type { Papel } from './lib/tipos';
import Login from './pages/Login';
import EntrarG7 from './pages/EntrarG7';
import ClienteInicio from './pages/cliente/ClienteInicio';
import Solicitar from './pages/cliente/Solicitar';
import PainelLayout from './pages/painel/PainelLayout';
import Solicitacoes from './pages/painel/Solicitacoes';
import Agenda from './pages/painel/Agenda';
import Janelas from './pages/painel/Janelas';
import Clientes from './pages/painel/Clientes';
import Bloqueios from './pages/painel/Bloqueios';
import Configuracoes from './pages/painel/Configuracoes';
import Planejamentos from './pages/painel/Planejamentos';

function SemAcesso() {
  const { sair } = useAuth();
  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-4 px-4 text-center">
      <Marca />
      <h1 className="titulo text-2xl font-bold">Seu acesso não está ativo</h1>
      <p className="max-w-sm text-sm text-apagado">Fale com a equipe G7 para reativar o seu acesso.</p>
      <Botao variante="secundario" onClick={sair}>
        Sair
      </Botao>
    </main>
  );
}

/** Tela inicial de cada papel */
const inicioDo = (papel: Papel) => (papel === 'cliente' ? '/' : '/painel');

function Protegida({ papeis, children }: { papeis: Papel[]; children: ReactNode }) {
  const { sessao, papel: atual, carregando } = useAuth();
  const local = useLocation();
  if (carregando) return <Carregando />;
  if (!sessao) return <Navigate to={`/login?voltar=${encodeURIComponent(local.pathname + local.search)}`} replace />;
  if (!atual) return <SemAcesso />;
  if (!papeis.includes(atual)) return <Navigate to={inicioDo(atual)} replace />;
  return <>{children}</>;
}

/** Páginas do painel que só quem tem acesso total abre */
function SoAdmin({ children }: { children: ReactNode }) {
  const { papel } = useAuth();
  if (papel !== 'admin') return <Navigate to="/painel" replace />;
  return <>{children}</>;
}

/** Início do painel: solicitações para a equipe, planejamentos para quem planeja */
function InicioPainel() {
  const { papel } = useAuth();
  return papel === 'planejamento' ? <Planejamentos /> : <Solicitacoes />;
}

function RotaLogin() {
  const { sessao, papel, carregando } = useAuth();
  const [parametros] = useSearchParams();
  if (carregando) return <Carregando />;
  if (sessao && papel) {
    // Cliente que abriu o link de agendamento antes de entrar volta para ele
    const voltar = parametros.get('voltar');
    if (papel === 'cliente' && voltar?.startsWith('/agendar')) return <Navigate to={voltar} replace />;
    if (papel !== 'cliente' && voltar?.startsWith('/painel')) return <Navigate to={voltar} replace />;
    return <Navigate to={inicioDo(papel)} replace />;
  }
  if (sessao && !papel) return <SemAcesso />;
  return <Login />;
}

export default function App() {
  return (
    <Routes>
      <Route path="/login" element={<RotaLogin />} />
      <Route path="/entrar-g7" element={<EntrarG7 />} />
      <Route path="/" element={<Protegida papeis={['cliente']}><ClienteInicio /></Protegida>} />
      <Route path="/agendar" element={<Protegida papeis={['cliente']}><Solicitar /></Protegida>} />
      <Route path="/agendar/:mes" element={<Protegida papeis={['cliente']}><Solicitar /></Protegida>} />
      <Route path="/solicitar" element={<Navigate to="/agendar" replace />} />
      <Route path="/painel" element={<Protegida papeis={['admin', 'planejamento']}><PainelLayout /></Protegida>}>
        <Route index element={<InicioPainel />} />
        <Route path="agenda" element={<Agenda />} />
        <Route path="planejamento" element={<Planejamentos />} />
        <Route path="janelas" element={<SoAdmin><Janelas /></SoAdmin>} />
        <Route path="clientes" element={<SoAdmin><Clientes /></SoAdmin>} />
        <Route path="bloqueios" element={<SoAdmin><Bloqueios /></SoAdmin>} />
        <Route path="configuracoes" element={<SoAdmin><Configuracoes /></SoAdmin>} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}

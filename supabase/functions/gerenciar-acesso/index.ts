// Cria, edita e remove logins (usuário + senha) e troca senhas. Só a equipe G7 com acesso total (admin) pode usar.
// Equipe: papel 'admin' (acesso total) ou 'planejamento' (vê a agenda e planeja as gravações).
import { createClient } from 'npm:@supabase/supabase-js@2.45.4';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const DOMINIO = 'clientes.g7agenda.app';
const SENHA_PADRAO = 'G7123456';
const FORMATO_USUARIO = /^[a-z0-9][a-z0-9._-]{1,39}$/;
const MSG_USUARIO = 'Usuário inválido. Use de 2 a 40 letras minúsculas, números, ponto, hífen ou _ (sem espaço e sem acento).';

function resposta(corpo: unknown, status = 200) {
  return new Response(JSON.stringify(corpo), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
}
function erro(mensagem: string, status = 400) {
  return resposta({ error: mensagem }, status);
}
const papelValido = (p: unknown) => (p === 'planejamento' ? 'planejamento' : 'admin');

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });

  try {
    const url = Deno.env.get('SUPABASE_URL')!;
    const servico = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
    const admin = createClient(url, servico, { auth: { persistSession: false } });

    const token = (req.headers.get('Authorization') ?? '').replace('Bearer ', '');
    const { data: quem } = await admin.auth.getUser(token);
    if (!quem?.user) return erro('Faça login novamente.', 401);
    const { data: papel } = await admin
      .from('user_roles').select('role').eq('user_id', quem.user.id).eq('role', 'admin').maybeSingle();
    if (!papel) return erro('Apenas a equipe G7 pode fazer isso.', 403);

    const corpo = await req.json();
    const acao = String(corpo.acao ?? '');
    const usuario = String(corpo.usuario ?? '').trim().toLowerCase();
    const senhaInformada = String(corpo.senha ?? '').trim();
    const senha = senhaInformada || SENHA_PADRAO;

    const usuarioEmUso = async (u: string, ignorarClienteId?: string) => {
      const [c, e] = await Promise.all([
        admin.from('clientes').select('id').eq('usuario', u).maybeSingle(),
        admin.from('equipe').select('email').eq('usuario', u).maybeSingle(),
      ]);
      if (c.data && c.data.id !== ignorarClienteId) return true;
      return Boolean(e.data);
    };

    if (acao === 'criar_cliente' || acao === 'criar_equipe') {
      if (!FORMATO_USUARIO.test(usuario)) return erro(MSG_USUARIO);
      if (senha.length < 6) return erro('A senha precisa ter pelo menos 6 caracteres.');
      if (await usuarioEmUso(usuario)) return erro('Este usuário já existe. Escolha outro.');
      const email = `${usuario}@${DOMINIO}`;

      if (acao === 'criar_cliente') {
        const empresa = String(corpo.empresa ?? '').trim();
        const nome = String(corpo.nome_contato ?? '').trim();
        const tipo = corpo.tipo === 'recorrente' ? 'recorrente' : 'novo';
        const onboarding = corpo.data_onboarding ? String(corpo.data_onboarding) : null;
        if (!empresa || !nome) return erro('Preencha empresa e nome do contato.');
        if (tipo === 'novo' && !onboarding) return erro('Informe a data do onboarding do cliente novo.');

        const { data: cliente, error: e1 } = await admin.from('clientes').insert({
          usuario, email, empresa, nome_contato: nome,
          whatsapp: corpo.whatsapp ? String(corpo.whatsapp).trim() : null,
          tipo, data_onboarding: onboarding,
        }).select('id').single();
        if (e1) return erro(e1.message);

        const { error: e2 } = await admin.auth.admin.createUser({
          email, password: senha, email_confirm: true, user_metadata: { usuario },
        });
        if (e2) {
          await admin.from('clientes').delete().eq('id', cliente.id);
          return erro(`Não foi possível criar o login: ${e2.message}`);
        }
        return resposta({ ok: true, cliente_id: cliente.id, usuario, senha });
      }

      const nome = String(corpo.nome ?? '').trim();
      if (!nome) return erro('Preencha o nome.');
      const { error: e1 } = await admin.from('equipe').insert({ email, nome, usuario, papel: papelValido(corpo.papel) });
      if (e1) return erro(e1.message);
      const { error: e2 } = await admin.auth.admin.createUser({
        email, password: senha, email_confirm: true, user_metadata: { usuario },
      });
      if (e2) {
        await admin.from('equipe').delete().eq('email', email);
        return erro(`Não foi possível criar o login: ${e2.message}`);
      }
      return resposta({ ok: true, usuario, senha });
    }

    if (acao === 'redefinir_senha') {
      if (senha.length < 6) return erro('A senha precisa ter pelo menos 6 caracteres.');
      const { data: email } = await admin.rpc('email_do_usuario', { p_usuario: usuario });
      if (!email) return erro('Usuário não encontrado.');
      const { data: id } = await admin.rpc('id_usuario_por_email', { p_email: email });
      if (!id) return erro('Este usuário ainda não tem login criado.');
      const { error } = await admin.auth.admin.updateUserById(id, { password: senha });
      if (error) return erro(error.message);
      return resposta({ ok: true, senha });
    }

    // Edita todos os dados do cliente, inclusive o usuário de login e (opcional) a senha
    if (acao === 'editar_cliente') {
      const id = String(corpo.cliente_id ?? '');
      const { data: atual } = await admin.from('clientes').select('*').eq('id', id).maybeSingle();
      if (!atual) return erro('Cliente não encontrado.');
      const empresa = String(corpo.empresa ?? '').trim();
      const nome = String(corpo.nome_contato ?? '').trim();
      const tipo = corpo.tipo === 'recorrente' ? 'recorrente' : 'novo';
      const onboarding = corpo.data_onboarding ? String(corpo.data_onboarding) : null;
      if (!empresa || !nome) return erro('Preencha empresa e nome do contato.');
      if (tipo === 'novo' && !onboarding) return erro('Informe a data do onboarding do cliente novo.');
      const novoUsuario = usuario || atual.usuario;
      if (!FORMATO_USUARIO.test(novoUsuario)) return erro(MSG_USUARIO);
      if (novoUsuario !== atual.usuario && (await usuarioEmUso(novoUsuario, id))) {
        return erro('Este usuário já existe. Escolha outro.');
      }
      if (senhaInformada && senhaInformada.length < 6) return erro('A senha precisa ter pelo menos 6 caracteres.');
      const novoEmail = novoUsuario !== atual.usuario ? `${novoUsuario}@${DOMINIO}` : atual.email;

      if (atual.user_id && (novoEmail !== atual.email || senhaInformada)) {
        const mudancas: Record<string, unknown> = {};
        if (novoEmail !== atual.email) {
          mudancas.email = novoEmail;
          mudancas.email_confirm = true;
          mudancas.user_metadata = { usuario: novoUsuario };
        }
        if (senhaInformada) mudancas.password = senhaInformada;
        const { error } = await admin.auth.admin.updateUserById(atual.user_id, mudancas);
        if (error) return erro(`Não foi possível atualizar o login: ${error.message}`);
      }

      const { error: e1 } = await admin.from('clientes').update({
        empresa, nome_contato: nome, usuario: novoUsuario, email: novoEmail,
        whatsapp: corpo.whatsapp ? String(corpo.whatsapp).trim() : null,
        tipo, data_onboarding: onboarding,
        ativo: corpo.ativo === undefined ? atual.ativo : Boolean(corpo.ativo),
      }).eq('id', id);
      if (e1) return erro(e1.message);

      if (!atual.user_id && senhaInformada) {
        const { data: novo, error: e2 } = await admin.auth.admin.createUser({
          email: novoEmail, password: senhaInformada, email_confirm: true, user_metadata: { usuario: novoUsuario },
        });
        if (e2) return erro(`Dados salvos, mas não deu para criar o login: ${e2.message}`);
        if (novo?.user) await admin.from('clientes').update({ user_id: novo.user.id }).eq('id', id);
      }
      return resposta({ ok: true, usuario: novoUsuario });
    }

    // Remove o cliente (e as gravações/solicitações dele) e apaga o login
    if (acao === 'remover_cliente') {
      const id = String(corpo.cliente_id ?? '');
      const { data: atual } = await admin.from('clientes').select('id, user_id').eq('id', id).maybeSingle();
      if (!atual) return erro('Cliente não encontrado.');
      const { error: e1 } = await admin.from('clientes').delete().eq('id', id);
      if (e1) return erro(e1.message);
      if (atual.user_id) await admin.auth.admin.deleteUser(atual.user_id);
      return resposta({ ok: true });
    }

    // Edita nome, usuário, acesso e senha de alguém da equipe
    if (acao === 'editar_equipe') {
      const emailAtual = String(corpo.email ?? '').toLowerCase();
      const nome = String(corpo.nome ?? '').trim();
      if (!nome) return erro('Preencha o nome.');
      const { data: atual } = await admin.from('equipe').select('*').eq('email', emailAtual).maybeSingle();
      if (!atual) return erro('Pessoa não encontrada.');
      const novoUsuario = usuario || atual.usuario;
      if (novoUsuario && novoUsuario !== atual.usuario) {
        if (!FORMATO_USUARIO.test(novoUsuario)) return erro(MSG_USUARIO);
        if (await usuarioEmUso(novoUsuario)) return erro('Este usuário já existe. Escolha outro.');
      }
      const mudancas: Record<string, unknown> = { nome, usuario: novoUsuario || null };
      if (corpo.papel !== undefined) mudancas.papel = papelValido(corpo.papel);
      const { error } = await admin.from('equipe').update(mudancas).eq('email', emailAtual);
      if (error) return erro(error.message);
      if (senhaInformada) {
        if (senhaInformada.length < 6) return erro('A senha precisa ter pelo menos 6 caracteres.');
        const { data: uid } = await admin.rpc('id_usuario_por_email', { p_email: emailAtual });
        if (uid) {
          const { error: e2 } = await admin.auth.admin.updateUserById(uid, { password: senhaInformada });
          if (e2) return erro(e2.message);
        }
      }
      return resposta({ ok: true });
    }

    return erro('Ação desconhecida.');
  } catch (e) {
    return erro(e instanceof Error ? e.message : 'Erro inesperado.', 500);
  }
});

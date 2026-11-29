# Planejamento das gravações (já aplicado no Supabase em 27/11/2026)

O banco e as funções já estão no ar. Esta pasta é só registro do que foi feito.

- Papel novo `planejamento` (ex.: Bruna, usuário `bruna`): vê a agenda e os planejamentos, não altera gravações.
- Tabela `planejamentos`: cada gravação confirmada vira um planejamento com prazo (Equipe e ajustes > Prazo do planejamento).
- Gatilho adiado em `gravacoes`: cria, remarca ou arquiva o planejamento no fim da transação (trocar horários gera um aviso só).
- `functions/planejamento-ia`: pede a proposta ao G7 OS e guarda o resultado.
- `functions-g7os/planejamento-gravacao`: roda no projeto do G7 OS, usa a chave do Claude de lá e o nicho/DNA do cliente.
- `functions/notificar-equipe`: agora avisa por papel (`admin` ou `planejamento`).
- `functions/gerenciar-acesso`: cria e edita pessoas da equipe com o tipo de acesso.

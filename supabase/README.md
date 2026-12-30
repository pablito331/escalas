# Supabase no Escalas — passo 1: as tabelas

Migração das planilhas para tabelas, espelhando o que já existe hoje:

| Planilha (aba)        | Tabela           |
| --------------------- | ---------------- |
| Índice central        | `perfis` + `membros` (email → ministério, convite, aprovação) |
| Membros               | `membros`        |
| Escalas               | `escalas`        |
| Escalados             | `escalados`      |
| Repertorio            | `musicas`        |
| Repertorio_Escala     | `escala_musicas` (ordem + tom definido = a playlist) |
| Disponibilidade       | `disponibilidade` |
| —                     | `ministerios`    |

Regras que já nascem prontas:

- **Login com Google** (Supabase Auth); o perfil é criado sozinho no primeiro login.
- **Cada ministério só vê os próprios dados** (RLS). Membro aprovado lê; líder escreve.
- **Música sem duplicar**: título + artista normalizados são únicos por ministério.
  É isso que permite ao Músicas e Pads enviar a playlist reaproveitando a música
  que já está cadastrada — e só enviar letra/cifra/tom/tempo quando ela ainda não existe.
- A planilha continua funcionando como reserva até a migração ser confirmada.

## Como aplicar (um passo)

1. Criar um projeto gratuito em https://supabase.com (se ainda não tiver um para o Escalas).
2. No projeto: **SQL Editor → New query**, colar o conteúdo de
   `supabase/migrations/202612300001_tabelas_iniciais.sql` e **Run**.
   (Ou, com a CLI: `supabase link` + `supabase db push`.)
3. Em **Authentication → Providers**, ligar o **Google**.
4. Guardar a URL do projeto e a chave pública (`anon`) — elas vão no `.env`
   do app como `VITE_SUPABASE_URL` e `VITE_SUPABASE_ANON_KEY`.
   A chave `service_role` nunca entra no repositório nem no app.

Nenhuma chave ou segredo fica neste repositório.

## Próximos passos (em partes)

1. App lê do Supabase (escalas, equipe, repertório) com a planilha como reserva.
2. Botão **“Enviar para o Escalas”** no Músicas e Pads: cria/atualiza a escala da
   data, reaproveita música existente, envia dados só do que falta.
3. Equipe abre o Escalas e já vê a playlist na ordem e no tom; o líder ajusta
   quem são os músicos depois.

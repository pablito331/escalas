# Integração Escalas ↔ Músicas e Pads (preparada)

Estado: código pronto nos dois repositórios, desligado até o projeto
Supabase existir. Nada aqui muda o comportamento atual: sem `.env`
configurado, o Escalas segue no Firebase + planilha e o Músicas e Pads
exporta a playlist em arquivo.

## O que já está no código

**Escalas**
- `supabase/migrations/202612300001_tabelas_iniciais.sql` — tabelas,
  RLS por ministério, música sem duplicar (título + artista).
- `src/lib/supabase.ts` — cliente REST/Auth sem SDK, lê
  `VITE_SUPABASE_URL` / `VITE_SUPABASE_ANON_KEY`, login Google pelo
  Supabase atrás da flag `VITE_SUPABASE_LOGIN=1`.
- `src/services/escalasSupabase.ts` — ministérios, membros, escalas,
  músicas, playlist da escala e `receberPlaylist()` (reaproveita música
  existente, cadastra a que faltar, liga ordem + tom).
- `.env.supabase.example` — modelo sem chave real.

**Músicas e Pads (PWA)**
- Botão **Enviar para o Escalas** em cada playlist.
- `escalas-send.js` — monta a playlist (data, título, ordem, tom,
  letra, cifra, tempo, tags); com Supabase configurado e login Google,
  envia direto reaproveitando o repertório; sem configurar, baixa o
  arquivo `.escalas.json` para compartilhar/importar depois.
- URL, chave pública e código do ministério ficam só no aparelho.

## À noite, para ligar (na ordem)

1. Criar o projeto **escalas** no Supabase (conta do amigo) e convidar
   o Pablo como administrador.
2. SQL Editor: rodar a migração das tabelas.
3. Authentication > Providers: ligar **Google** (Client ID/Secret do
   Google Cloud) e cadastrar as URLs de retorno dos dois PWAs.
4. Escalas: preencher `.env` com URL + chave pública, publicar.
   Testar leitura das tabelas com a planilha ainda como reserva.
5. Músicas e Pads: abrir uma playlist > Enviar para o Escalas,
   preencher endereço, chave pública e código do ministério, entrar
   com Google e enviar. Conferir no Escalas a playlist na ordem e no tom.
6. Só depois de confirmado: virar `VITE_SUPABASE_LOGIN=1` e aposentar
   a planilha aos poucos.

Segurança: só a chave pública (anon/publishable) vai para os apps.
A `service_role` nunca entra em repositório nem em aparelho.

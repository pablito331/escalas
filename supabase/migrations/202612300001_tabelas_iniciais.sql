-- Escalas — tabelas iniciais no Supabase (passo 1 da integração com o Músicas e Pads)
-- Espelha as abas da planilha atual: Membros, Escalas, Escalados,
-- Repertorio, Repertorio_Escala e Disponibilidade, mais o índice central
-- (email -> ministério, convite e aprovação pelo líder).
-- Login: Supabase Auth com Google. Nenhuma chave fica neste arquivo.

create extension if not exists pgcrypto;
create extension if not exists unaccent;

-- ---------- utilidades ----------
create or replace function public.normalizar_texto(t text)
returns text language sql immutable as $$
  select lower(regexp_replace(unaccent(coalesce(t, '')), '\s+', ' ', 'g'))
$$;

create or replace function public.tocar_atualizado_em()
returns trigger language plpgsql as $$
begin
  new.atualizado_em := now();
  return new;
end $$;

-- ---------- perfis (quem logou com Google) ----------
create table if not exists public.perfis (
  id uuid primary key references auth.users (id) on delete cascade,
  email text not null unique,
  nome text,
  foto_url text,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);

-- cria o perfil automaticamente no primeiro login
create or replace function public.criar_perfil_novo_usuario()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.perfis (id, email, nome, foto_url)
  values (
    new.id,
    new.email,
    coalesce(new.raw_user_meta_data ->> 'full_name', new.raw_user_meta_data ->> 'name'),
    new.raw_user_meta_data ->> 'avatar_url'
  )
  on conflict (id) do nothing;
  return new;
end $$;

drop trigger if exists ao_criar_usuario on auth.users;
create trigger ao_criar_usuario
  after insert on auth.users
  for each row execute function public.criar_perfil_novo_usuario();

-- ---------- ministérios ----------
create table if not exists public.ministerios (
  id uuid primary key default gen_random_uuid(),
  nome text not null,
  igreja text,
  codigo_convite text not null unique default upper(substr(md5(random()::text), 1, 8)),
  criado_por uuid references public.perfis (id),
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);

-- ---------- membros do ministério (aba Membros + índice central) ----------
create table if not exists public.membros (
  id uuid primary key default gen_random_uuid(),
  ministerio_id uuid not null references public.ministerios (id) on delete cascade,
  perfil_id uuid references public.perfis (id) on delete set null,
  email text not null,
  nome text,
  funcoes text[] not null default '{}',          -- ex.: {voz,violao,teclado,bateria,baixo}
  papel text not null default 'membro'
    check (papel in ('lider', 'membro')),
  status text not null default 'pendente'
    check (status in ('pendente', 'aprovado', 'recusado')),
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  unique (ministerio_id, email)
);
create index if not exists membros_perfil_idx on public.membros (perfil_id);
create index if not exists membros_email_idx on public.membros (lower(email));

-- ---------- escalas (aba Escalas) ----------
create table if not exists public.escalas (
  id uuid primary key default gen_random_uuid(),
  ministerio_id uuid not null references public.ministerios (id) on delete cascade,
  titulo text,
  data date not null,
  hora time,
  local text,
  observacoes text,
  criado_por uuid references public.perfis (id),
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);
create index if not exists escalas_ministerio_data_idx
  on public.escalas (ministerio_id, data);

-- ---------- escalados (aba Escalados) ----------
create table if not exists public.escalados (
  id uuid primary key default gen_random_uuid(),
  escala_id uuid not null references public.escalas (id) on delete cascade,
  membro_id uuid not null references public.membros (id) on delete cascade,
  funcao text,
  confirmado boolean,
  criado_em timestamptz not null default now(),
  unique (escala_id, membro_id, funcao)
);
create index if not exists escalados_escala_idx on public.escalados (escala_id);

-- ---------- músicas / repertório (aba Repertorio) ----------
create table if not exists public.musicas (
  id uuid primary key default gen_random_uuid(),
  ministerio_id uuid not null references public.ministerios (id) on delete cascade,
  titulo text not null,
  artista text,
  tom text,
  tempo_bpm int check (tempo_bpm is null or tempo_bpm between 20 and 300),
  letra text,
  cifra text,
  links jsonb not null default '{}'::jsonb,      -- ex.: {"youtube": "...", "cifra": "..."}
  tags text[] not null default '{}',
  titulo_normalizado text generated always as (public.normalizar_texto(titulo)) stored,
  artista_normalizado text generated always as (public.normalizar_texto(coalesce(artista, ''))) stored,
  criado_por uuid references public.perfis (id),
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  -- sem duplicar: mesma música (título + artista) uma vez por ministério.
  -- É isto que faz o "Enviar para o Escalas" reaproveitar a que já existe.
  unique (ministerio_id, titulo_normalizado, artista_normalizado)
);
create index if not exists musicas_ministerio_idx on public.musicas (ministerio_id);

-- ---------- músicas da escala = a playlist (aba Repertorio_Escala) ----------
create table if not exists public.escala_musicas (
  id uuid primary key default gen_random_uuid(),
  escala_id uuid not null references public.escalas (id) on delete cascade,
  musica_id uuid not null references public.musicas (id) on delete cascade,
  ordem int not null check (ordem >= 1),
  tom_definido text,                              -- tom que vai cantar nesta escala
  observacoes text,
  criado_em timestamptz not null default now(),
  unique (escala_id, ordem),
  unique (escala_id, musica_id)
);
create index if not exists escala_musicas_escala_idx
  on public.escala_musicas (escala_id, ordem);

-- ---------- disponibilidade (aba Disponibilidade) ----------
create table if not exists public.disponibilidade (
  id uuid primary key default gen_random_uuid(),
  membro_id uuid not null references public.membros (id) on delete cascade,
  data date not null,
  disponivel boolean not null default true,
  observacoes text,
  criado_em timestamptz not null default now(),
  unique (membro_id, data)
);

-- ---------- atualizado_em automático ----------
do $$
declare t text;
begin
  foreach t in array array['perfis','ministerios','membros','escalas','musicas']
  loop
    execute format('drop trigger if exists tocar_%s on public.%I', t, t);
    execute format(
      'create trigger tocar_%s before update on public.%I
       for each row execute function public.tocar_atualizado_em()', t, t);
  end loop;
end $$;

-- ---------- quem pode ver o quê (RLS) ----------
-- Regra: cada ministério só enxerga os próprios dados.
-- Membro aprovado lê; líder escreve (escalas, escalados, repertório).
-- A pessoa sempre vê o próprio perfil e os próprios pedidos de entrada.

create or replace function public.eh_membro_aprovado(mid uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.membros m
    where m.ministerio_id = mid
      and m.perfil_id = auth.uid()
      and m.status = 'aprovado'
  )
$$;

create or replace function public.eh_lider(mid uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.membros m
    where m.ministerio_id = mid
      and m.perfil_id = auth.uid()
      and m.status = 'aprovado'
      and m.papel = 'lider'
  )
$$;

alter table public.perfis enable row level security;
alter table public.ministerios enable row level security;
alter table public.membros enable row level security;
alter table public.escalas enable row level security;
alter table public.escalados enable row level security;
alter table public.musicas enable row level security;
alter table public.escala_musicas enable row level security;
alter table public.disponibilidade enable row level security;

-- perfis: cada um vê/edita o seu; membros do mesmo ministério veem nome/foto
drop policy if exists perfis_proprio on public.perfis;
create policy perfis_proprio on public.perfis
  for all using (id = auth.uid()) with check (id = auth.uid());

-- ministérios: membro aprovado vê; quem criou pode criar; líder edita
drop policy if exists ministerios_ver on public.ministerios;
create policy ministerios_ver on public.ministerios
  for select using (public.eh_membro_aprovado(id) or criado_por = auth.uid());
drop policy if exists ministerios_criar on public.ministerios;
create policy ministerios_criar on public.ministerios
  for insert with check (criado_por = auth.uid());
drop policy if exists ministerios_editar on public.ministerios;
create policy ministerios_editar on public.ministerios
  for update using (public.eh_lider(id)) with check (public.eh_lider(id));

-- membros: a pessoa vê os próprios vínculos; membro aprovado vê a equipe;
-- pedir entrada = inserir a si mesmo como pendente; líder aprova/edita
drop policy if exists membros_ver on public.membros;
create policy membros_ver on public.membros
  for select using (
    perfil_id = auth.uid() or public.eh_membro_aprovado(ministerio_id)
  );
drop policy if exists membros_pedir_entrada on public.membros;
create policy membros_pedir_entrada on public.membros
  for insert with check (
    (perfil_id = auth.uid() and status = 'pendente' and papel = 'membro')
    or public.eh_lider(ministerio_id)
  );
drop policy if exists membros_editar on public.membros;
create policy membros_editar on public.membros
  for update using (public.eh_lider(ministerio_id))
  with check (public.eh_lider(ministerio_id));
drop policy if exists membros_remover on public.membros;
create policy membros_remover on public.membros
  for delete using (public.eh_lider(ministerio_id) or perfil_id = auth.uid());

-- escalas, escalados, músicas, playlist: equipe lê, líder escreve
drop policy if exists escalas_ver on public.escalas;
create policy escalas_ver on public.escalas
  for select using (public.eh_membro_aprovado(ministerio_id));
drop policy if exists escalas_escrever on public.escalas;
create policy escalas_escrever on public.escalas
  for all using (public.eh_lider(ministerio_id))
  with check (public.eh_lider(ministerio_id));

drop policy if exists musicas_ver on public.musicas;
create policy musicas_ver on public.musicas
  for select using (public.eh_membro_aprovado(ministerio_id));
drop policy if exists musicas_escrever on public.musicas;
create policy musicas_escrever on public.musicas
  for all using (public.eh_lider(ministerio_id))
  with check (public.eh_lider(ministerio_id));

drop policy if exists escalados_ver on public.escalados;
create policy escalados_ver on public.escalados
  for select using (exists (
    select 1 from public.escalas e
    where e.id = escala_id and public.eh_membro_aprovado(e.ministerio_id)
  ));
drop policy if exists escalados_escrever on public.escalados;
create policy escalados_escrever on public.escalados
  for all using (exists (
    select 1 from public.escalas e
    where e.id = escala_id and public.eh_lider(e.ministerio_id)
  ))
  with check (exists (
    select 1 from public.escalas e
    where e.id = escala_id and public.eh_lider(e.ministerio_id)
  ));

drop policy if exists escala_musicas_ver on public.escala_musicas;
create policy escala_musicas_ver on public.escala_musicas
  for select using (exists (
    select 1 from public.escalas e
    where e.id = escala_id and public.eh_membro_aprovado(e.ministerio_id)
  ));
drop policy if exists escala_musicas_escrever on public.escala_musicas;
create policy escala_musicas_escrever on public.escala_musicas
  for all using (exists (
    select 1 from public.escalas e
    where e.id = escala_id and public.eh_lider(e.ministerio_id)
  ))
  with check (exists (
    select 1 from public.escalas e
    where e.id = escala_id and public.eh_lider(e.ministerio_id)
  ));

-- disponibilidade: a pessoa marca a sua; equipe vê; líder ajusta
drop policy if exists disponibilidade_ver on public.disponibilidade;
create policy disponibilidade_ver on public.disponibilidade
  for select using (exists (
    select 1 from public.membros m
    where m.id = membro_id
      and (m.perfil_id = auth.uid() or public.eh_membro_aprovado(m.ministerio_id))
  ));
drop policy if exists disponibilidade_escrever on public.disponibilidade;
create policy disponibilidade_escrever on public.disponibilidade
  for all using (exists (
    select 1 from public.membros m
    where m.id = membro_id
      and (m.perfil_id = auth.uid() or public.eh_lider(m.ministerio_id))
  ))
  with check (exists (
    select 1 from public.membros m
    where m.id = membro_id
      and (m.perfil_id = auth.uid() or public.eh_lider(m.ministerio_id))
  ));

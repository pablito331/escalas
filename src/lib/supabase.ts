// Escalas — cliente Supabase (preparado, desligado até configurar o .env)
// Sem SDK: usa a API REST/Auth do Supabase direto, para não pesar o PWA.
// Nenhuma chave real fica no repositório: URL e chave pública (anon) vêm
// do .env de quem publica. A chave service_role NUNCA entra no app.

const url = (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.replace(/\/$/, "");
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

/** true só quando o projeto Supabase estiver configurado no .env */
export const supabaseConfigurado = Boolean(url && anonKey);

/** Liga o login Google pelo Supabase só se a flag estiver ligada no .env.
 *  Enquanto isso, o login continua sendo o Firebase + planilha (reserva). */
export const loginSupabaseAtivo =
  supabaseConfigurado && import.meta.env.VITE_SUPABASE_LOGIN === "1";

const TOKEN_KEY = "escalas-supabase-token";

export function tokenAtual(): string | null {
  try { return localStorage.getItem(TOKEN_KEY); } catch { return null; }
}

/** Depois do redirect do Google, o token vem no hash da URL. Guardar e limpar. */
export function capturarTokenDoRedirect(): boolean {
  const hash = new URLSearchParams(location.hash.replace(/^#/, ""));
  const token = hash.get("access_token");
  if (!token) return false;
  try { localStorage.setItem(TOKEN_KEY, token); } catch { /* sem storage */ }
  history.replaceState(null, "", location.pathname + location.search);
  return true;
}

export function entrarComGoogleSupabase() {
  if (!supabaseConfigurado) throw new Error("Supabase ainda não configurado neste app.");
  const redirect = encodeURIComponent(location.origin + location.pathname);
  location.href = `${url}/auth/v1/authorize?provider=google&redirect_to=${redirect}`;
}

export function sairSupabase() {
  try { localStorage.removeItem(TOKEN_KEY); } catch { /* ok */ }
}

export async function usuarioAtual(): Promise<{ id: string; email: string } | null> {
  const token = tokenAtual();
  if (!supabaseConfigurado || !token) return null;
  const r = await fetch(`${url}/auth/v1/user`, {
    headers: { apikey: anonKey!, Authorization: `Bearer ${token}` },
  });
  if (!r.ok) return null;
  const u = await r.json();
  return u?.id ? { id: u.id, email: u.email } : null;
}

/** Chamada REST genérica às tabelas (PostgREST). Respeita o RLS:
 *  cada ministério só enxerga os próprios dados. */
export async function supabaseRest<T = unknown>(
  caminho: string,
  opcoes: { metodo?: string; corpo?: unknown; prefer?: string } = {},
): Promise<T> {
  if (!supabaseConfigurado) throw new Error("Supabase ainda não configurado neste app.");
  const token = tokenAtual();
  const r = await fetch(`${url}/rest/v1/${caminho}`, {
    method: opcoes.metodo || "GET",
    headers: {
      apikey: anonKey!,
      Authorization: `Bearer ${token || anonKey}`,
      "Content-Type": "application/json",
      ...(opcoes.prefer ? { Prefer: opcoes.prefer } : {}),
    },
    body: opcoes.corpo === undefined ? undefined : JSON.stringify(opcoes.corpo),
  });
  if (!r.ok) {
    const detalhe = await r.text().catch(() => "");
    throw new Error(`Supabase respondeu ${r.status}. ${detalhe.slice(0, 200)}`);
  }
  const texto = await r.text();
  return (texto ? JSON.parse(texto) : null) as T;
}

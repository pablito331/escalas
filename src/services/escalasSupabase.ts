// Escalas — camada de dados no Supabase (espelha as abas da planilha)
// ministerios, membros, escalas, escalados, musicas, escala_musicas,
// disponibilidade. Enquanto o .env não estiver configurado, nada aqui é
// chamado e o app segue na planilha (reserva), como hoje.
import { supabaseConfigurado, supabaseRest } from "../lib/supabase";

export interface Ministerio { id: string; nome: string; igreja?: string; codigo_convite: string }
export interface Membro {
  id: string; ministerio_id: string; perfil_id?: string; email: string;
  nome?: string; funcoes: string[]; papel: "lider" | "membro";
  status: "pendente" | "aprovado" | "recusado";
}
export interface Escala {
  id: string; ministerio_id: string; titulo?: string; data: string;
  hora?: string; local?: string; observacoes?: string;
}
export interface Musica {
  id: string; ministerio_id: string; titulo: string; artista?: string;
  tom?: string; tempo_bpm?: number; letra?: string; cifra?: string;
  links: Record<string, string>; tags: string[];
}
export interface MusicaDaEscala {
  id: string; escala_id: string; musica_id: string; ordem: number;
  tom_definido?: string; observacoes?: string; musicas?: Musica;
}

/** Título/artista comparáveis, igual ao normalizar_texto do banco. */
export function normalizar(t: string): string {
  return (t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .toLowerCase().replace(/\s+/g, " ").trim();
}

const exigir = () => {
  if (!supabaseConfigurado) throw new Error("Supabase ainda não configurado; usando a planilha.");
};

export async function listarMinisterios(): Promise<Ministerio[]> {
  exigir();
  return supabaseRest("ministerios?select=*&order=criado_em");
}

export async function listarMembros(ministerioId: string): Promise<Membro[]> {
  exigir();
  return supabaseRest(`membros?ministerio_id=eq.${ministerioId}&select=*&order=nome`);
}

export async function listarEscalas(ministerioId: string): Promise<Escala[]> {
  exigir();
  return supabaseRest(`escalas?ministerio_id=eq.${ministerioId}&select=*&order=data`);
}

export async function listarMusicas(ministerioId: string): Promise<Musica[]> {
  exigir();
  return supabaseRest(`musicas?ministerio_id=eq.${ministerioId}&select=*&order=titulo`);
}

/** Playlist da escala: músicas na ordem, com o tom definido. */
export async function playlistDaEscala(escalaId: string): Promise<MusicaDaEscala[]> {
  exigir();
  return supabaseRest(
    `escala_musicas?escala_id=eq.${escalaId}&select=*,musicas(*)&order=ordem`,
  );
}

/** Reaproveita a música se já existir (título+artista), senão cadastra.
 *  É o coração do "Enviar para o Escalas" sem duplicar. */
export async function garantirMusica(
  ministerioId: string,
  dados: Omit<Musica, "id" | "ministerio_id" | "links" | "tags"> &
    Partial<Pick<Musica, "links" | "tags">>,
): Promise<Musica> {
  exigir();
  const existentes = await listarMusicas(ministerioId);
  const achada = existentes.find(
    (m) => normalizar(m.titulo) === normalizar(dados.titulo) &&
           normalizar(m.artista || "") === normalizar(dados.artista || ""),
  );
  if (achada) return achada;
  const [nova] = await supabaseRest<Musica[]>("musicas", {
    metodo: "POST",
    prefer: "return=representation",
    corpo: { ministerio_id: ministerioId, links: {}, tags: [], ...dados },
  });
  return nova;
}

/** Recebe a playlist vinda do Músicas e Pads: cria/atualiza a escala da
 *  data e liga as músicas na ordem e no tom, sem duplicar repertório. */
export async function receberPlaylist(payload: {
  ministerio_id: string; titulo?: string; data: string; hora?: string;
  musicas: Array<{
    ordem: number; titulo: string; artista?: string; tom?: string;
    tom_definido?: string; tempo_bpm?: number; letra?: string;
    cifra?: string; tags?: string[];
  }>;
}): Promise<Escala> {
  exigir();
  const titulo = payload.titulo || "Culto";
  const existentes = await supabaseRest<Escala[]>(
    `escalas?ministerio_id=eq.${payload.ministerio_id}&data=eq.${payload.data}` +
    `&titulo=eq.${encodeURIComponent(titulo)}&select=*`);
  let escala = existentes[0];
  if (!escala) {
    [escala] = await supabaseRest<Escala[]>("escalas", {
      metodo: "POST",
      prefer: "return=representation",
      corpo: {
        ministerio_id: payload.ministerio_id, titulo,
        data: payload.data, hora: payload.hora || null,
      },
    });
  }
  // limpa a playlist anterior desta escala e remonta na ordem enviada
  await supabaseRest(`escala_musicas?escala_id=eq.${escala.id}`, { metodo: "DELETE" });
  for (const item of payload.musicas) {
    const musica = await garantirMusica(payload.ministerio_id, {
      titulo: item.titulo, artista: item.artista, tom: item.tom,
      tempo_bpm: item.tempo_bpm, letra: item.letra, cifra: item.cifra,
      tags: item.tags || [],
    });
    await supabaseRest("escala_musicas", {
      metodo: "POST",
      corpo: {
        escala_id: escala.id, musica_id: musica.id, ordem: item.ordem,
        tom_definido: item.tom_definido || item.tom || null,
      },
    });
  }
  return escala;
}

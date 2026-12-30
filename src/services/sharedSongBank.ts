// Banco compartilhado de músicas (Músicas e Pads): índice público no mesmo
// site do PWA parceiro. Busca é só leitura do índice; a música escolhida é
// baixada uma a uma (letra/cifra/tom/tempo/tags). Preset nunca vem junto e
// nada é importado em lote para o Firestore.
const BANK_BASE = 'https://pablito331.github.io/musica-e-pads/songs/';

export interface SharedSongIndexEntry {
  bankId: string;        // id canônico: song:<arquivo>
  fingerprint: string;   // sha256 do arquivo na base
  sizeBytes: number;
  file: string;
  title: string;
  artist: string;
  musicalKey: string;
  bpm: number;
  tags: string[];
  lyricsOnly: boolean;
  updatedAt?: string;
}

export interface SharedSongDetail extends SharedSongIndexEntry {
  lyrics: string;
  chords: string;
}

export const normalizeText = (s = '') =>
  s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();

let indexPromise: Promise<SharedSongIndexEntry[]> | null = null;

export function loadSharedSongIndex(): Promise<SharedSongIndexEntry[]> {
  if (!indexPromise) {
    indexPromise = fetch(`${BANK_BASE}index.json`, { cache: 'no-cache' })
      .then(async (r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        const data = await r.json();
        const songs = Array.isArray(data?.songs) ? data.songs : [];
        return songs.map((s: any) => ({
          bankId: s.id || `song:${s.file || ''}`,
          fingerprint: s.sha256 || '',
          sizeBytes: Number(s.sizeBytes) || 0,
          file: s.file || '',
          title: s.title || '',
          artist: s.artist || '',
          musicalKey: s.musicalKey || '',
          bpm: Number(s.bpm) || 0,
          tags: Array.isArray(s.tags) ? s.tags : [],
          lyricsOnly: !!s.lyricsOnly,
          updatedAt: s.updatedAt,
        })).filter((s: SharedSongIndexEntry) => s.file && s.title);
      })
      .catch((e) => { indexPromise = null; throw e; });
  }
  return indexPromise;
}

export function searchSharedSongs(index: SharedSongIndexEntry[], query: string, tag?: string | null, limit = 30) {
  const q = normalizeText(query);
  const terms = q.split(' ').filter(Boolean);
  const scored: Array<{ song: SharedSongIndexEntry; score: number }> = [];
  for (const song of index) {
    if (tag && !song.tags.some((t) => normalizeText(t) === normalizeText(tag))) continue;
    const title = normalizeText(song.title);
    const artist = normalizeText(song.artist);
    const tags = song.tags.map(normalizeText).join(' ');
    if (terms.length && !terms.every((t) => title.includes(t) || artist.includes(t) || tags.includes(t))) continue;
    let score = 0;
    if (q && title === q) score += 100;
    if (q && title.startsWith(q)) score += 50;
    if (q && title.includes(q)) score += 30;
    if (q && artist.includes(q)) score += 15;
    if (!song.lyricsOnly) score += 2;
    scored.push({ song, score });
  }
  return scored.sort((a, b) => b.score - a.score || a.song.title.localeCompare(b.song.title))
    .slice(0, limit).map((x) => x.song);
}

export async function fetchSharedSongDetail(entry: SharedSongIndexEntry): Promise<SharedSongDetail> {
  const r = await fetch(`${BANK_BASE}${encodeURIComponent(entry.file)}`, { cache: 'no-cache' });
  if (!r.ok) throw new Error(`Não consegui baixar a música (HTTP ${r.status}).`);
  const data = await r.json();
  const s = data?.song || data || {};
  // Só a música: presets/dependências do arquivo são ignorados de propósito.
  return {
    ...entry,
    title: s.title || entry.title,
    artist: s.artist ?? entry.artist,
    musicalKey: s.musicalKey || entry.musicalKey,
    bpm: Number(s.bpm) || entry.bpm,
    tags: Array.isArray(s.tags) && s.tags.length ? s.tags : entry.tags,
    lyricsOnly: !!(s.lyricsOnly ?? entry.lyricsOnly) || !s.chords,
    lyrics: s.lyrics || '',
    chords: s.chords || '',
  };
}

// Cache offline das músicas referenciadas (só as escolhidas, no aparelho).
const CACHE_KEY = 'escalas_bank_cache_v1';
export function cacheSharedDetail(d: SharedSongDetail) {
  try {
    const all = JSON.parse(localStorage.getItem(CACHE_KEY) || '{}');
    all[d.bankId] = d;
    localStorage.setItem(CACHE_KEY, JSON.stringify(all));
  } catch {}
}
export function cachedSharedDetail(bankId: string): SharedSongDetail | null {
  try { return JSON.parse(localStorage.getItem(CACHE_KEY) || '{}')[bankId] || null; } catch { return null; }
}
export async function resolveSharedDetail(entry: SharedSongIndexEntry): Promise<SharedSongDetail> {
  try {
    const d = await fetchSharedSongDetail(entry);
    cacheSharedDetail(d);
    return d;
  } catch (e) {
    const cached = cachedSharedDetail(entry.bankId);
    if (cached) return cached;
    throw e;
  }
}

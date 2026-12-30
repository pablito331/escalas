import React, { useEffect, useMemo, useState } from 'react';
import { Search, Music, Plus, Loader2, FileText, Eye } from 'lucide-react';
import {
  SharedSongDetail, SharedSongIndexEntry,
  loadSharedSongIndex, searchSharedSongs, fetchSharedSongDetail, normalizeText, cacheSharedDetail,
} from '../services/sharedSongBank';
import { Escala, Musica } from '../types';

interface Props {
  repertorio: Musica[];
  schedules?: Escala[];
  addLabel: string;
  onAdd: (song: SharedSongDetail, scheduleId?: string) => Promise<string>;
}

export const SharedSongSearch: React.FC<Props> = ({ repertorio, schedules, addLabel, onAdd }) => {
  const [open, setOpen] = useState(false);
  const [index, setIndex] = useState<SharedSongIndexEntry[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [tag, setTag] = useState<string | null>(null);
  const [preview, setPreview] = useState<SharedSongDetail | null>(null);
  const [previewTab, setPreviewTab] = useState<'letra' | 'cifra'>('letra');
  const [busyFile, setBusyFile] = useState('');
  const [scheduleId, setScheduleId] = useState('');
  const [feedback, setFeedback] = useState('');

  useEffect(() => {
    if (!open || index || loading) return;
    setLoading(true); setError('');
    loadSharedSongIndex()
      .then(setIndex)
      .catch(() => setError('Não consegui abrir o banco de músicas agora. Confira a internet e tente de novo.'))
      .finally(() => setLoading(false));
  }, [open, index, loading]);

  const topTags = useMemo(() => {
    if (!index) return [];
    const count = new Map<string, number>();
    index.forEach((s) => s.tags.forEach((t) => count.set(t, (count.get(t) || 0) + 1)));
    return [...count.entries()].sort((a, b) => b[1] - a[1]).slice(0, 12).map(([t]) => t);
  }, [index]);

  const results = useMemo(
    () => (index && (query.trim() || tag) ? searchSharedSongs(index, query, tag) : []),
    [index, query, tag],
  );

  const alreadyInMinistry = (s: SharedSongIndexEntry) =>
    repertorio.some((m) => normalizeText(m.musica) === normalizeText(s.title)
      && normalizeText(m.artista_original) === normalizeText(s.artist));

  const showPreview = async (entry: SharedSongIndexEntry) => {
    setBusyFile(entry.file); setError('');
    try {
      const detail = await fetchSharedSongDetail(entry);
      cacheSharedDetail(detail);
      setPreview(detail);
      setPreviewTab(detail.lyricsOnly || !detail.chords ? 'letra' : 'letra');
    } catch (e: any) { setError(e?.message || 'Não consegui abrir a música.'); }
    finally { setBusyFile(''); }
  };

  const add = async (entry: SharedSongIndexEntry) => {
    setBusyFile(entry.file); setError(''); setFeedback('');
    try {
      const detail = preview?.file === entry.file ? preview : await fetchSharedSongDetail(entry);
      cacheSharedDetail(detail);
      const msg = await onAdd(detail, scheduleId || undefined);
      setFeedback(msg);
    } catch (e: any) { setError(e?.message || 'Não consegui adicionar a música.'); }
    finally { setBusyFile(''); }
  };

  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)}
        className="w-full inline-flex items-center justify-center gap-2 px-4 py-3 rounded-2xl bg-slate-900 hover:bg-slate-800 text-amber-400 text-xs font-extrabold transition-colors">
        <Search className="w-4 h-4" /> Buscar no banco compartilhado de músicas
      </button>
    );
  }

  return (
    <div className="rounded-2xl border border-amber-300/60 bg-amber-50/60 p-4 space-y-3 text-left">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-xs font-extrabold text-amber-800 uppercase tracking-wider flex items-center gap-2">
          <Music className="w-4 h-4" /> Banco compartilhado{index ? ` · ${index.length} músicas` : ''}
        </h3>
        <button type="button" onClick={() => setOpen(false)} className="text-xs font-bold text-slate-500 hover:text-slate-800">Fechar</button>
      </div>
      <p className="text-[11px] text-slate-600">Busque por título, artista ou momento do culto. Só a música escolhida entra — letra, cifra, tom e tempo, sem preset.</p>

      <div className="relative">
        <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
        <input autoFocus value={query} onChange={(e) => setQuery(e.target.value)}
          placeholder="Ex.: Bondade de Deus, Isaías Saad, santa ceia..."
          className="w-full bg-white border border-slate-200 rounded-xl pl-10 pr-4 py-2.5 text-sm text-slate-900 placeholder-slate-400 focus:outline-none focus:border-amber-400" />
      </div>

      {topTags.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {topTags.map((t) => (
            <button key={t} type="button" onClick={() => setTag(tag === t ? null : t)}
              className={`px-2.5 py-1 rounded-full text-[11px] font-extrabold border transition-colors ${tag === t ? 'bg-amber-500 text-slate-950 border-amber-400' : 'bg-white text-slate-600 border-slate-200 hover:border-amber-300'}`}>
              #{t}
            </button>
          ))}
        </div>
      )}

      {schedules && schedules.length > 0 && (
        <label className="block text-[11px] font-bold text-slate-600">
          Adicionar direto numa escala (opcional)
          <select value={scheduleId} onChange={(e) => setScheduleId(e.target.value)}
            className="mt-1 w-full bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs font-bold text-slate-900 focus:outline-none focus:border-amber-400">
            <option value="">Só no repertório do ministério</option>
            {schedules.map((e) => (
              <option key={e.id} value={e.id}>
                {e.tipo_culto} · {e.data} {e.horario} ({e.status === 'rascunho' ? 'rascunho' : 'publicada — volta a rascunho p/ revisar'})
              </option>
            ))}
          </select>
        </label>
      )}

      {loading && <p className="text-xs text-slate-600 flex items-center gap-2"><Loader2 className="w-4 h-4 animate-spin" /> Abrindo o banco de músicas...</p>}
      {error && <p className="text-xs font-semibold text-rose-700 bg-rose-50 border border-rose-200 rounded-xl px-3 py-2">{error}</p>}
      {feedback && <p className="text-xs font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-xl px-3 py-2">{feedback}</p>}

      {index && !query.trim() && !tag && (
        <p className="text-xs text-slate-500">Digite algo ou toque numa tag para ver as músicas.</p>
      )}
      {index && (query.trim() || tag) && results.length === 0 && !loading && (
        <p className="text-xs text-slate-500">Nenhuma música encontrada com essa busca.</p>
      )}

      <div className="space-y-2 max-h-96 overflow-y-auto pr-1">
        {results.map((s) => (
          <div key={s.file} className="bg-white border border-slate-200 rounded-2xl p-3 space-y-2">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="text-sm font-extrabold text-slate-900 truncate">{s.title}</p>
                <p className="text-[11px] text-slate-500 font-medium">{s.artist || 'Artista não informado'}</p>
              </div>
              <div className="flex flex-wrap justify-end gap-1 shrink-0">
                {s.musicalKey && <span className="px-2 py-0.5 rounded-md bg-slate-100 border border-slate-200 text-[10px] font-extrabold text-amber-800">Tom {s.musicalKey}</span>}
                {s.bpm > 0 && <span className="px-2 py-0.5 rounded-md bg-slate-100 border border-slate-200 text-[10px] font-extrabold text-slate-600">{s.bpm} BPM</span>}
                {s.lyricsOnly
                  ? <span className="px-2 py-0.5 rounded-md bg-rose-50 border border-rose-200 text-[10px] font-extrabold text-rose-700">Só letra</span>
                  : <span className="px-2 py-0.5 rounded-md bg-emerald-50 border border-emerald-200 text-[10px] font-extrabold text-emerald-700">Letra + cifra</span>}
                {alreadyInMinistry(s) && <span className="px-2 py-0.5 rounded-md bg-sky-50 border border-sky-200 text-[10px] font-extrabold text-sky-700">Já no ministério</span>}
              </div>
            </div>
            {s.tags.length > 0 && (
              <div className="flex flex-wrap gap-1">
                {s.tags.slice(0, 5).map((t) => <span key={t} className="text-[10px] font-bold text-slate-500">#{t}</span>)}
              </div>
            )}
            <div className="flex gap-2">
              <button type="button" disabled={busyFile === s.file} onClick={() => showPreview(s)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-extrabold disabled:opacity-50">
                <Eye className="w-3.5 h-3.5" /> Ver letra/cifra
              </button>
              <button type="button" disabled={busyFile === s.file} onClick={() => add(s)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-extrabold disabled:opacity-50">
                {busyFile === s.file ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5" />} {addLabel}
              </button>
            </div>
            {preview?.file === s.file && (
              <div className="border-t border-slate-100 pt-2 space-y-2">
                <div className="flex gap-1.5">
                  <button type="button" onClick={() => setPreviewTab('letra')}
                    className={`px-3 py-1 rounded-full text-[11px] font-extrabold ${previewTab === 'letra' ? 'bg-slate-900 text-amber-400' : 'bg-slate-100 text-slate-600'}`}>Só letra</button>
                  <button type="button" disabled={!preview.chords} onClick={() => setPreviewTab('cifra')}
                    className={`px-3 py-1 rounded-full text-[11px] font-extrabold disabled:opacity-40 ${previewTab === 'cifra' ? 'bg-slate-900 text-amber-400' : 'bg-slate-100 text-slate-600'}`}>
                    Cifra{!preview.chords ? ' (não tem)' : ''}
                  </button>
                </div>
                <pre className="whitespace-pre-wrap font-sans text-xs leading-relaxed text-slate-800 bg-slate-50 border border-slate-100 rounded-xl p-3 max-h-64 overflow-y-auto">
                  {previewTab === 'cifra' ? preview.chords : (preview.lyrics || 'Letra não informada.')}
                </pre>
              </div>
            )}
          </div>
        ))}
      </div>
      <p className="text-[10px] text-slate-400 flex items-center gap-1"><FileText className="w-3 h-3" /> A música entra como rascunho na escala para revisar antes de publicar.</p>
    </div>
  );
};

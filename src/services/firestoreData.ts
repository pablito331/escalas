// Camada Firestore do Escalas (escolhido em vez de Supabase: mesmo login Google/Firebase).
// Colecoes por ministerio: ministries/{id}/members|schedules|scheduleMembers|songs|scheduleSongs|availability
// Firestore ligado por padrao; VITE_USE_FIRESTORE=false volta para a planilha Google (reserva).
import { getApp } from "firebase/app";
import { getFirestore, collection, doc, getDocs, setDoc, addDoc, query, where, serverTimestamp } from "firebase/firestore";

export const useFirestore = import.meta.env.VITE_USE_FIRESTORE !== "false";
const db = () => getFirestore(getApp());
export const normalizeKey = (t = "", a = "") =>
  `${t}|${a}`.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
const col = (mid: string, name: string) => collection(db(), "ministries", mid, name);

export async function listSongs(mid: string) {
  const snap = await getDocs(col(mid, "songs"));
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
}
// Reaproveita musica ja cadastrada (titulo+artista); so cadastra a que faltar.
export async function ensureSong(mid: string, s: any) {
  const chave = normalizeKey(s.titulo, s.artista);
  const snap = await getDocs(query(col(mid, "songs"), where("chave", "==", chave)));
  if (!snap.empty) return { id: snap.docs[0].id, ...snap.docs[0].data(), reaproveitada: true };
  const ref = await addDoc(col(mid, "songs"), {
    chave, titulo: s.titulo, artista: s.artista || "", tom: s.tom || "",
    tempoBpm: s.tempo_bpm ?? s.tempoBpm ?? null, letra: s.letra || "", cifra: s.cifra || "",
    tags: s.tags || [], criadoEm: serverTimestamp(),
  });
  return { id: ref.id, reaproveitada: false };
}
// Recebe playlist do Musicas e Pads: cria/atualiza escala da data e liga na ordem e no tom.
export async function receivePlaylist(mid: string, payload: any) {
  const existentes = await getDocs(query(col(mid, "schedules"),
    where("data", "==", payload.data), where("titulo", "==", payload.titulo)));
  const escalaRef = existentes.empty
    ? await addDoc(col(mid, "schedules"), { titulo: payload.titulo, data: payload.data, hora: payload.hora || null, criadoEm: serverTimestamp() })
    : existentes.docs[0].ref;
  const resultado = [];
  for (const item of payload.musicas || []) {
    const musica: any = await ensureSong(mid, item);
    await setDoc(doc(col(mid, "scheduleSongs"), `${escalaRef.id}_${item.ordem}`), {
      scheduleId: escalaRef.id, songId: musica.id, ordem: item.ordem,
      tomDefinido: item.tom_definido || item.tom || "", tempoBpm: item.tempo_bpm ?? null,
    });
    resultado.push({ ordem: item.ordem, titulo: item.titulo, reaproveitada: !!musica.reaproveitada });
  }
  return { scheduleId: escalaRef.id, musicas: resultado };
}
export const listSchedules = async (mid: string) =>
  (await getDocs(col(mid, "schedules"))).docs.map((d) => ({ id: d.id, ...d.data() }));
export const listScheduleSongs = async (mid: string, scheduleId: string) =>
  (await getDocs(query(col(mid, "scheduleSongs"), where("scheduleId", "==", scheduleId))))
    .docs.map((d) => ({ id: d.id, ...d.data() })).sort((a: any, b: any) => a.ordem - b.ordem);

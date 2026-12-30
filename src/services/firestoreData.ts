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
    ? await addDoc(col(mid, "schedules"), { titulo: payload.titulo, data: payload.data, hora: payload.hora || null, status: "rascunho", origem: "musicas-e-pads", criadoEm: serverTimestamp() })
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

// ── Ministerio do usuario (login -> onboarding/app, sem planilha) ──
import { getDoc, updateDoc } from "firebase/firestore";
export let lastFirestoreDiag = '';
export async function getUserMinistry(uid: string) {
  let mid: string | null = null;
  const erros: string[] = [];
  try { const u = await getDoc(doc(db(), "users", uid)); if (u.exists()) mid = u.data().ministryId || null; }
  catch (e: any) { erros.push(`users: ${e?.code || e}`); }
  if (!mid) mid = localStorage.getItem("escalas_ministry_id");
  if (!mid) {
    try {
      const own = await getDocs(query(collection(db(), "ministries"), where("ownerUid", "==", uid)));
      if (!own.empty) mid = own.docs[0].id;
    } catch (e: any) { erros.push(`ministries(ownerUid): ${e?.code || e}`); }
  }
  lastFirestoreDiag = erros.join(' | ');
  if (!mid) {
    // Sem ministerio encontrado: se foi permissao, avisa (regras antigas no console);
    // senao e usuario novo -> onboarding normal.
    if (erros.some((e) => e.includes('permission-denied'))) {
      const err: any = new Error('Sem permissão para ler o ministério no banco. Publique as regras novas do Firestore (firestore.rules do repositório).');
      err.code = 'permission-denied'; throw err;
    }
    return null;
  }
  let min: any, mem: any;
  try {
    [min, mem] = await Promise.all([
      getDoc(doc(db(), "ministries", mid)),
      getDoc(doc(db(), "ministries", mid, "members", uid)),
    ]);
  } catch (e: any) {
    lastFirestoreDiag = `ministerio/membro: ${e?.code || e}`;
    throw e;
  }
  if (!min.exists()) { localStorage.removeItem("escalas_ministry_id"); return null; }
  return { ministryId: mid, ministry: min.data(), member: mem.exists() ? mem.data() : null };
}
export async function createMinistryFirestore(user: any, nome: string, codigo: string) {
  const ref = await addDoc(collection(db(), "ministries"), {
    nome, codigo: codigo.toUpperCase(), ownerUid: user.uid,
    liderEmail: user.email, liderNome: user.name, criadoEm: serverTimestamp(),
  });
  await setDoc(doc(db(), "ministries", ref.id, "members", user.uid), {
    uid: user.uid, nome: user.name, email: user.email, role: "leader", status: "pending", criadoEm: serverTimestamp(),
  });
  await updateDoc(doc(db(), "ministries", ref.id, "members", user.uid), { status: "approved" });
  localStorage.setItem("escalas_ministry_id", ref.id);
  try { await setDoc(doc(db(), "users", user.uid), { ministryId: ref.id, email: user.email, nome: user.name }); } catch {}
  return ref.id;
}
export async function joinMinistryByCode(user: any, codigo: string) {
  let snap; try { snap = await getDocs(query(collection(db(), "ministries"), where("codigo", "==", codigo.trim().toUpperCase()))); } catch { throw new Error("Não foi possível buscar o ministério agora. Tente de novo em instantes."); }
  if (snap.empty) throw new Error("Código de ministério não encontrado. Confira com seu líder.");
  const min = snap.docs[0];
  const memRef = doc(db(), "ministries", min.id, "members", user.uid);
  const existing = await getDoc(memRef);
  if (!existing.exists()) {
    await setDoc(memRef, { uid: user.uid, nome: user.name, email: user.email, role: "member", status: "pending", criadoEm: serverTimestamp() });
  }
  localStorage.setItem("escalas_ministry_id", min.id);
  try { await setDoc(doc(db(), "users", user.uid), { ministryId: min.id, email: user.email, nome: user.name }); } catch {}
  return { ministryId: min.id, ministry: min.data(), member: existing.exists() ? existing.data() : { status: "pending", role: "member" } };
}
export let lastLoadDiag = '';
export async function loadMinistryAppData(mid: string) {
  // Uma colecao falhar nao derruba as outras; erro fica visivel no diagnostico.
  const nomes = ["members","schedules","songs","scheduleSongs","availability"];
  const res = await Promise.allSettled(nomes.map(async (c) =>
    (await getDocs(col(mid, c))).docs.map((d) => ({ id: d.id, ...d.data() }))));
  const out:any = {}; const erros:string[] = [];
  res.forEach((x,i)=>{ if(x.status==='fulfilled') out[nomes[i]]=x.value; else { out[nomes[i]]=[]; erros.push(`${nomes[i]}: ${(x.reason as any)?.code||x.reason}`); } });
  lastLoadDiag = erros.join(' | ');
  if (erros.length === nomes.length) throw new Error(lastLoadDiag);
  return out;
}
export async function publishSchedule(mid:string, scheduleId:string){
  await updateDoc(doc(db(),"ministries",mid,"schedules",scheduleId), { status:"publicada", publicadoEm: serverTimestamp() });
}

// ── Admin geral (PIN) + admin do lider ──
export async function listAllMinistries(){ return (await getDocs(collection(db(),"ministries"))).docs.map(d=>({id:d.id,...d.data()})); }
export async function listMinistryMembers(mid:string){ return (await getDocs(col(mid,"members"))).docs.map(d=>({id:d.id,...d.data()})); }
export async function updateMember(mid:string,uid:string,data:any){ await updateDoc(doc(db(),"ministries",mid,"members",uid),data); }
export async function getAdminPinHash(uid:string){ try{const u=await getDoc(doc(db(),"users",uid));return u.exists()?(u.data().adminPinHash||null):null;}catch{return null;} }
export async function setAdminPinHash(uid:string,hash:string){ await setDoc(doc(db(),"users",uid),{adminPinHash:hash},{merge:true}); }
export async function isSuperAdmin(uid:string){ try{const a=await getDoc(doc(db(),"admins",uid));return a.exists();}catch{return false;} }

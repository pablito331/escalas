import React, { useEffect, useState } from 'react';
import { Shield, Lock, Check, Crown } from 'lucide-react';
import { listAllMinistries, listMinistryMembers, updateMember, getAdminPinHash, setAdminPinHash, isSuperAdmin } from '../services/firestoreData';

async function hashPin(pin: string) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('escalas-admin:' + pin));
  return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
}

// Admin geral (PIN, so para quem tem admins/{uid} no banco) + admin do lider (so o ministerio dele).
export const AdminView: React.FC<{ uid: string | null; isLeader: boolean; ministryId: string | null }> = ({ uid, isLeader, ministryId }) => {
  const [pin, setPin] = useState(''); const [pin2, setPin2] = useState('');
  const [hasPin, setHasPin] = useState<boolean | null>(null);
  const [unlocked, setUnlocked] = useState(sessionStorage.getItem('escalas_admin_unlocked') === '1');
  const [superOk, setSuperOk] = useState(false);
  const [mins, setMins] = useState<any[]>([]); const [members, setMembers] = useState<Record<string, any[]>>({});
  const [msg, setMsg] = useState(''); const [err, setErr] = useState('');

  useEffect(() => { if (uid) { getAdminPinHash(uid).then(h => setHasPin(!!h)); isSuperAdmin(uid).then(setSuperOk); } }, [uid]);
  const load = async () => {
    try {
      const list = unlocked && superOk ? await listAllMinistries() : (ministryId ? [{ id: ministryId, nome: 'Meu ministério' }] : []);
      setMins(list);
      const m: Record<string, any[]> = {};
      for (const min of list) { try { m[min.id] = await listMinistryMembers(min.id); } catch { m[min.id] = []; } }
      setMembers(m);
    } catch (e: any) { setErr(e?.message || 'Erro ao carregar. Publique as regras novas do Firestore.'); }
  };
  useEffect(() => { if (unlocked || isLeader) load(); }, [unlocked, superOk, isLeader]);

  const setupPin = async () => {
    setErr('');
    if (!uid) return setErr('Faça login primeiro.');
    if (pin.length < 4) return setErr('PIN de pelo menos 4 dígitos.');
    if (pin !== pin2) return setErr('Os PINs não conferem.');
    await setAdminPinHash(uid, await hashPin(pin)); setHasPin(true);
    sessionStorage.setItem('escalas_admin_unlocked', '1'); setUnlocked(true); setMsg('PIN criado. Admin geral desbloqueado nesta sessão.');
  };
  const unlock = async () => {
    setErr(''); if (!uid) return;
    const h = await getAdminPinHash(uid);
    if (h && h === await hashPin(pin)) { sessionStorage.setItem('escalas_admin_unlocked', '1'); setUnlocked(true); }
    else setErr('PIN incorreto.');
  };
  const act = async (mid: string, uidM: string, data: any) => { await updateMember(mid, uidM, data); setMsg('Atualizado.'); load(); };

  return (
    <div className="space-y-4 pb-24">
      <h2 className="text-xl font-extrabold flex items-center gap-2"><Shield className="w-5 h-5 text-amber-500" /> Admin</h2>
      {err && <p className="bg-rose-50 border border-rose-200 text-rose-700 text-sm rounded-xl px-3 py-2">{err}</p>}
      {msg && <p className="bg-emerald-50 border border-emerald-200 text-emerald-700 text-sm rounded-xl px-3 py-2">{msg}</p>}

      {!unlocked && (
        <section className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
          <h3 className="font-bold flex items-center gap-2"><Lock className="w-4 h-4" /> Admin geral {hasPin === false ? '— criar PIN' : '— PIN'}</h3>
          <p className="text-xs text-slate-500">{hasPin === false
            ? 'Primeira vez: escolha seu PIN de gerenciamento (você define, ninguém escolhe por você). Ele fica guardado só como código embaralhado na sua conta.'
            : 'Digite seu PIN para gerenciar todos os ministérios. O acesso total também exige seu cadastro de admin geral no banco.'}</p>
          <input inputMode="numeric" type="password" value={pin} onChange={e => setPin(e.target.value)} placeholder="PIN" className="w-full border rounded-xl px-3 py-2" />
          {hasPin === false && <input inputMode="numeric" type="password" value={pin2} onChange={e => setPin2(e.target.value)} placeholder="Repita o PIN" className="w-full border rounded-xl px-3 py-2" />}
          <button onClick={hasPin === false ? setupPin : unlock} className="bg-amber-500 text-slate-950 font-bold rounded-xl px-4 py-2 w-full">
            {hasPin === false ? 'Criar PIN e entrar' : 'Desbloquear Admin geral'}
          </button>
        </section>
      )}

      {(unlocked || isLeader) && (
        <section className="space-y-3">
          <h3 className="font-bold">{unlocked && superOk ? 'Todos os ministérios' : 'Admin do meu ministério (líder)'}</h3>
          {unlocked && !superOk && <p className="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2">PIN ok, mas seu cadastro de admin geral ainda não está no banco (admins/&#123;seu id&#125;, criado no console). Até lá você gerencia só o seu ministério, como líder.</p>}
          {mins.map(min => (
            <div key={min.id} className="bg-white rounded-2xl border border-slate-200 p-4">
              <p className="font-bold">{min.nome || min.id} {min.codigo && <span className="text-xs text-slate-400">· {min.codigo}</span>}</p>
              {(members[min.id] || []).map((m: any) => (
                <div key={m.id} className="flex flex-wrap items-center gap-2 py-2 border-t border-slate-100 text-sm">
                  <span className="flex-1 min-w-[140px]">{m.nome || m.email} <span className="text-xs text-slate-400">{m.role} · {m.status}</span></span>
                  {m.status !== 'approved' && <button onClick={() => act(min.id, m.id, { status: 'approved' })} className="bg-emerald-600 text-white text-xs font-bold rounded-lg px-2 py-1 flex items-center gap-1"><Check className="w-3 h-3" />Aprovar</button>}
                  {m.role !== 'leader' && <button onClick={() => act(min.id, m.id, { role: 'leader', status: 'approved' })} className="bg-amber-500 text-slate-950 text-xs font-bold rounded-lg px-2 py-1 flex items-center gap-1"><Crown className="w-3 h-3" />Tornar líder</button>}
                  {m.role === 'leader' && <button onClick={() => act(min.id, m.id, { role: 'member' })} className="bg-slate-200 text-slate-700 text-xs font-bold rounded-lg px-2 py-1">Tirar liderança</button>}
                </div>
              ))}
              {(members[min.id] || []).length === 0 && <p className="text-xs text-slate-400 py-2">Sem membros visíveis (regras novas publicadas?).</p>}
            </div>
          ))}
        </section>
      )}
      {!isLeader && !unlocked && <p className="text-xs text-slate-500">Líderes de ministério gerenciam o próprio ministério aqui depois de aprovados como líder.</p>}
    </div>
  );
};

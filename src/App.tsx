/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  ActiveTab, AppDataState, Escala, Escalado, GoogleUserProfile,
  Indisponibilidade, Membro, Musica, MusicaEscala, StatusConfirmacao,
  AppSession, MinisterioInfo, SUPER_ADMIN_EMAIL,
} from './types';
import { INITIAL_APP_DATA } from './data/mockData';
import {
  createDefaultSpreadsheet, fetchSpreadsheetData, writeFullAppDataToSheet,
} from './services/googleSheets';
import {
  googleSignInWithFirebase, consumeRedirectResult, completeBridgeLogin, watchAuthUser, logout as firebaseLogout, APP_VERSION,
} from './services/firebaseAuth';
import {
  registrarUsuario, buscarPermissaoUsuario, carregarMinisterioInfo,
  gerarTokenConvite, garantirAbaPermissoes, lerPermissoes,
} from './services/permissoes';
import { registrarNoIndice, buscarMinisterioPorEmail, adicionarEmailNoIndice } from './services/indice';
import { getUserMinistry, createMinistryFirestore, joinMinistryByCode, loadMinistryAppData, publishSchedule, ensureSong, addSongToSchedule, saveScheduleWithSongs, updateSongReference } from './services/firestoreData';
import type { SharedSongDetail } from './services/sharedSongBank';
import { normalizeText, loadSharedSongIndex, resolveSharedDetail } from './services/sharedSongBank';
import { lastLoadDiag } from './services/firestoreData';
import { LoginView } from './components/LoginView';
import { OnboardingView } from './components/OnboardingView';
import { AguardandoView } from './components/AguardandoView';
import { SuperAdminView } from './components/SuperAdminView';
import { AdminView } from './components/AdminView';
import { Navbar } from './components/Navbar';
import { HomeDashboard } from './components/HomeDashboard';
import { EscalasList } from './components/EscalasList';
import { EscalaDetail } from './components/EscalaDetail';
import { EscalaForm } from './components/EscalaForm';
import { RepertorioView } from './components/RepertorioView';
import { MembrosView } from './components/MembrosView';
import { DisponibilidadeView } from './components/DisponibilidadeView';
import { SetupView } from './components/SetupView';
import { PerfilView } from './components/PerfilView';
import { FeedbackButton } from './components/FeedbackButton';
import { ConfirmDialog } from './components/ConfirmDialog';
import { Check, CloudOff, RefreshCw as SyncIcon, Cloud } from 'lucide-react';

const STORAGE_KEYS = {
  SPREADSHEET_ID: 'escalalouvor_spreadsheet_id',
  ACCESS_TOKEN: 'escalalouvor_access_token',
  USER_PROFILE: 'escalalouvor_user_profile',
  MINISTERIO: 'escalalouvor_ministerio',
  SESSION_ROLE: 'escalalouvor_session_role',
  APP_DATA: 'escalalouvor_app_data_v2',
};

declare global {
  interface Window { google?: any; }
}

export default function App() {
  const [session, setSession] = useState<AppSession>({ stage: 'loading' });
  const [activeTab, setActiveTab] = useState<ActiveTab>('home');
  const [selectedEscalaId, setSelectedEscalaId] = useState<string | null>(null);
  const [editingEscalaId, setEditingEscalaId] = useState<string | null>(null);

  const [appData, setAppData] = useState<AppDataState>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEYS.APP_DATA);
      return saved ? JSON.parse(saved) : INITIAL_APP_DATA;
    } catch { return INITIAL_APP_DATA; }
  });

  const [user, setUser] = useState<GoogleUserProfile | null>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEYS.USER_PROFILE);
      return saved ? JSON.parse(saved) : null;
    } catch { return null; }
  });

  const [accessToken, setAccessToken] = useState<string | null>(
    () => localStorage.getItem(STORAGE_KEYS.ACCESS_TOKEN)
  );
  const [spreadsheetId, setSpreadsheetId] = useState<string | null>(
    () => localStorage.getItem(STORAGE_KEYS.SPREADSHEET_ID)
  );
  const [ministerio, setMinisterio] = useState<MinisterioInfo | null>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEYS.MINISTERIO);
      return saved ? JSON.parse(saved) : null;
    } catch { return null; }
  });

  const [isLoading, setIsLoading] = useState(false);
  const [uid, setUid] = useState<string | null>(() => localStorage.getItem('escalas_uid'));
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [diag, setDiag] = useState<string>('');
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [isVerificando, setIsVerificando] = useState(false);
  const [deferredPrompt, setDeferredPrompt] = useState<any>(null);
  const [isInstallable, setIsInstallable] = useState(false);
  const [isOnline, setIsOnline] = useState(navigator.onLine);
  const [syncStatus, setSyncStatus] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const [pendentesCount, setPendentesCount] = useState(0);
  const [tokenExpirado, setTokenExpirado] = useState(false);

  // Confirmação de exclusão
  const [confirmDialog, setConfirmDialog] = useState<{
    open: boolean;
    titulo: string;
    descricao: string;
    onConfirmar: () => void;
  }>({ open: false, titulo: '', descricao: '', onConfirmar: () => {} });

  const confirmar = (titulo: string, descricao: string, onConfirmar: () => void) => {
    setConfirmDialog({ open: true, titulo, descricao, onConfirmar });
  };
  const fecharConfirm = () => setConfirmDialog(prev => ({ ...prev, open: false }));

  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 3500);
  };

  // Persiste sessão, ministério e dados no localStorage
  useEffect(() => {
    if (ministerio) localStorage.setItem(STORAGE_KEYS.MINISTERIO, JSON.stringify(ministerio));
    else localStorage.removeItem(STORAGE_KEYS.MINISTERIO);
  }, [ministerio]);

  useEffect(() => {
    if (session.stage === 'app') {
      localStorage.setItem(STORAGE_KEYS.SESSION_ROLE, session.role);
    }
  }, [session]);

  useEffect(() => {
    // #6 Guard correto: só salva se tiver dados reais
    const temDados = appData.membros.length > 0 || appData.escalas.length > 0 ||
      appData.repertorio.length > 0 || appData.disponibilidades.length > 0;
    if (temDados) {
      localStorage.setItem(STORAGE_KEYS.APP_DATA, JSON.stringify(appData));
    }
  }, [appData]);

  // PWA + online/offline + sync pendente offline
  useEffect(() => {
    const handler = (e: Event) => { e.preventDefault(); setDeferredPrompt(e); setIsInstallable(true); };
    window.addEventListener('beforeinstallprompt', handler);
    const goOnline = () => {
      setIsOnline(true);
      // #9 Sync ao voltar online
      const savedData = localStorage.getItem(STORAGE_KEYS.APP_DATA);
      const sid = localStorage.getItem(STORAGE_KEYS.SPREADSHEET_ID);
      const token = localStorage.getItem(STORAGE_KEYS.ACCESS_TOKEN);
      if (savedData && sid && token && token !== 'local-demo') {
        try {
          const data = JSON.parse(savedData);
          writeFullAppDataToSheet(sid, token, data).catch(() => {});
        } catch {}
      }
    };
    const goOffline = () => setIsOnline(false);
    window.addEventListener('online', goOnline);
    window.addEventListener('offline', goOffline);
    return () => {
      window.removeEventListener('beforeinstallprompt', handler);
      window.removeEventListener('online', goOnline);
      window.removeEventListener('offline', goOffline);
    };
  }, []);

  const handleInstallPwa = async () => {
    if (!deferredPrompt) return;
    deferredPrompt.prompt();
    const { outcome } = await deferredPrompt.userChoice;
    if (outcome === 'accepted') setIsInstallable(false);
    setDeferredPrompt(null);
  };

  // ── Determinar sessão ao iniciar ──────────────────────────────────────────
  const resolverFirestore = useCallback(async (u: GoogleUserProfile, userUid: string) => {
    try {
      const found: any = await getUserMinistry(userUid);
      if (!found) { setSession({ stage: 'onboarding' }); return; }
      const info: MinisterioInfo = {
        spreadsheet_id: 'fs:' + found.ministryId,
        nome: found.ministry.nome || 'Ministério', codigo: found.ministry.codigo || '',
        lider_email: found.ministry.liderEmail || '', lider_nome: found.ministry.liderNome || '', membros: [],
      };
      setMinisterio(info); setSpreadsheetId(info.spreadsheet_id);
      localStorage.setItem(STORAGE_KEYS.SPREADSHEET_ID, info.spreadsheet_id); localStorage.setItem('escalas_ministry_id', found.ministryId);
      if (!found.member || found.member.status !== 'approved') {
        setSession({ stage: 'aguardando_aprovacao', ministerio: info }); return;
      }
      try {
        const d: any = await loadMinistryAppData(found.ministryId);
        setAppData(prev => ({
          ...prev,
          membros: d.members.filter((m:any)=>m.status==='approved').map((m:any)=>({id:m.id,nome:m.nome||'',email:m.email||'',telefone:m.telefone||'',funcoes:m.funcoes||[m.role==='leader'?'Líder':'Vocal'],ministerio:info.nome,ativo:true})),
          repertorio: d.songs.map((m:any)=>({id:m.id,musica:m.titulo||m.musica||'',artista_original:m.artista||'',tom:m.overrides?.tom||m.tom||'',link_cifra:'',link_audio:'',link_video:'',tags:m.overrides?.tags||m.tags||[],letra:m.overrides?.letra||m.letra||'',cifra:m.overrides?.cifra||m.cifra||'',bpm:m.overrides?.bpm||m.tempoBpm||0,lyricsOnly:!!m.lyricsOnly,bankId:m.bankId||undefined,fingerprint:m.fingerprint||undefined,baseSizeBytes:m.baseSizeBytes||0,overrides:m.overrides||undefined,baseDismissedFingerprint:m.baseDismissedFingerprint||undefined})),
          escalas: d.schedules.map((e:any)=>({id:e.id,data:e.data||'',horario:e.hora||e.horario||'',tipo_culto:e.titulo||'Culto',status:(e.status==='rascunho'?'rascunho':'publicada') as 'rascunho'|'publicada',observacoes:e.observacoes||''})),
          repertorioEscala: d.scheduleSongs.map((r:any)=>({id:r.id,escala_id:r.scheduleId,musica_id:r.songId,ordem:r.ordem,tom_definido:r.tomDefinido||''})),
        }));
        if (lastLoadDiag) setDiag('Leitura do banco: ' + lastLoadDiag);
      } catch (e:any) { console.warn('load firestore', e); setDiag('Leitura do banco falhou: ' + (e?.code||e?.message||e)); }
      setSession({ stage: 'app', role: found.member.role === 'leader' ? 'lider' : 'membro', ministerio: info });
    } catch (e: any) {
      setDiag(`ministério: ${e?.code || ''} ${e?.message || e}`);
      setErrorMessage('Não foi possível carregar seu ministério. Verifique a internet e tente de novo.' + (e?.code === 'permission-denied' ? ' (permissão negada no banco — regras do Firestore)' : ''));
      setSession({ stage: 'onboarding' });
    }
  }, []);

  // Recarrega do Firestore ao abrir/voltar ao app: playlist enviada pelo
  // Musicas e Pads aparece sem precisar sair e logar de novo.
  const recarregarFirestore = useCallback(async () => {
    const sid = localStorage.getItem(STORAGE_KEYS.SPREADSHEET_ID) || '';
    let mid = sid.startsWith('fs:') ? sid.slice(3) : localStorage.getItem('escalas_ministry_id');
    if (!mid && uid) { try { const f:any = await getUserMinistry(uid); if (f) { mid = f.ministryId; localStorage.setItem('escalas_ministry_id', mid); } } catch {} }
    if (!mid || !navigator.onLine) return;
    try {
      const d: any = await loadMinistryAppData(mid);
      setAppData(prev => ({
        ...prev,
        membros: d.members.filter((m:any)=>m.status==='approved').map((m:any)=>({id:m.id,nome:m.nome||'',email:m.email||'',telefone:m.telefone||'',funcoes:m.funcoes||[m.role==='leader'?'Líder':'Vocal'],ministerio:prev.membros[0]?.ministerio||'',ativo:true})),
        repertorio: d.songs.map((m:any)=>({id:m.id,musica:m.titulo||m.musica||'',artista_original:m.artista||'',tom:m.overrides?.tom||m.tom||'',link_cifra:'',link_audio:'',link_video:'',tags:m.overrides?.tags||m.tags||[],letra:m.overrides?.letra||m.letra||'',cifra:m.overrides?.cifra||m.cifra||'',bpm:m.overrides?.bpm||m.tempoBpm||0,lyricsOnly:!!m.lyricsOnly,bankId:m.bankId||undefined,fingerprint:m.fingerprint||undefined,baseSizeBytes:m.baseSizeBytes||0,overrides:m.overrides||undefined,baseDismissedFingerprint:m.baseDismissedFingerprint||undefined})),
        escalas: d.schedules.map((e:any)=>({id:e.id,data:e.data||'',horario:e.hora||e.horario||'',tipo_culto:e.titulo||'Culto',status:(e.status==='rascunho'?'rascunho':'publicada') as 'rascunho'|'publicada',observacoes:e.observacoes||''})),
        repertorioEscala: d.scheduleSongs.map((r:any)=>({id:r.id,escala_id:r.scheduleId,musica_id:r.songId,ordem:r.ordem,tom_definido:r.tomDefinido||''})),
      }));
      if (lastLoadDiag) setDiag('Leitura do banco: ' + lastLoadDiag);
    } catch (e:any) { console.warn('recarregar firestore', e); setDiag('Leitura do banco falhou: ' + (e?.code||e?.message||e)); }
  }, [uid]);
  useEffect(() => {
    if (session.stage !== 'app') return;
    recarregarFirestore();
    const onVis = () => { if (document.visibilityState === 'visible') recarregarFirestore(); };
    document.addEventListener('visibilitychange', onVis);
    window.addEventListener('focus', recarregarFirestore);
    const t = setInterval(recarregarFirestore, 30000);
    return () => { document.removeEventListener('visibilitychange', onVis); window.removeEventListener('focus', recarregarFirestore); clearInterval(t); };
  }, [session.stage, recarregarFirestore]);

  const resolverSessao = useCallback(async (
    u: GoogleUserProfile,
    token: string,
    sheetId: string | null
  ) => {
    // Super admin
    if (u.email.toLowerCase() === SUPER_ADMIN_EMAIL.toLowerCase() && new URLSearchParams(location.search).has('admin')) {
      setSession({ stage: 'super_admin' });
      return;
    }

    // Sem planilha → tenta encontrar no índice pelo email
    if (!sheetId) {
      // Busca silenciosa no índice central pelo email do usuário
      const encontrado = await buscarMinisterioPorEmail(token, u.email).catch(() => null);
      if (encontrado) {
        // Encontrou — usa o spreadsheetId do índice
        sheetId = encontrado.spreadsheet_id;
        setSpreadsheetId(sheetId);
        localStorage.setItem(STORAGE_KEYS.SPREADSHEET_ID, sheetId);
      } else {
        setSession({ stage: 'onboarding' });
        return;
      }
    }

    // Tem planilha → verifica permissão
    try {
      await garantirAbaPermissoes(sheetId, token);
      const permissao = await buscarPermissaoUsuario(sheetId, token, u.email);

      if (!permissao) {
        setSession({ stage: 'onboarding' });
        return;
      }

      const info = await carregarMinisterioInfo(sheetId, token);
      setMinisterio(info);

      if (!permissao.aprovado && permissao.role !== 'lider') {
        setSession({ stage: 'aguardando_aprovacao', ministerio: info });
        return;
      }

      // Carrega dados da planilha e garante que o usuário está na lista de membros
      try {
        const dados = await fetchSpreadsheetData(sheetId, token);
        const jaEstaNaLista = dados.membros.some(m => m.email.toLowerCase() === u.email.toLowerCase());
        if (!jaEstaNaLista) {
          const novoMembro: Membro = {
            id: `m_${Date.now()}`,
            nome: u.name,
            email: u.email,
            telefone: '',
            funcoes: permissao.role === 'lider' ? ['Líder'] : ['Vocal'],
            ministerio: info.nome,
            ativo: true,
          };
          dados.membros.push(novoMembro);
          await writeFullAppDataToSheet(sheetId, token, dados);
        }
        setAppData(dados);
      } catch {}

      setSession({ stage: 'app', role: permissao.role, ministerio: info });
    } catch (e) {
      setSession({ stage: 'onboarding' });
    }
  }, []);

  // Ao montar: restaura sessão do cache ou resolve via planilha
  useEffect(() => {
    let alive = true;
    const timeout = setTimeout(() => { if (alive) setSession(prev => { if (prev.stage === 'loading') { setErrorMessage('Demorou para confirmar o login. Toque em Continuar com Google.'); return { stage: 'login' }; } return prev; }); }, 12000);
    (async () => {
      // Volta do login no navegador (APK): #auth=state=..&idToken=..&accessToken=..
      if (location.hash.startsWith('#auth=')) {
        try {
          const q = new URLSearchParams(location.hash.slice(6));
          history.replaceState(null, '', location.pathname + location.search);
          const expected = localStorage.getItem('escalas_auth_state');
          if (expected && q.get('state') !== expected) throw new Error('estado de login não confere');
          localStorage.removeItem('escalas_auth_state');
          const done = await completeBridgeLogin(q.get('idToken') || '', q.get('accessToken') || '');
          if (!alive) return;
          setUser(done.user); setUid(done.user.uid);
          localStorage.setItem('escalas_uid', done.user.uid);
          localStorage.setItem(STORAGE_KEYS.USER_PROFILE, JSON.stringify(done.user));
          if (done.accessToken) { setAccessToken(done.accessToken); localStorage.setItem(STORAGE_KEYS.ACCESS_TOKEN, done.accessToken); }
          await resolverFirestore(done.user, done.user.uid);
          return;
        } catch (e: any) {
          setDiag(`login: ${e?.code || ''} ${e?.message || e}`);
          setErrorMessage('O login voltou, mas não concluiu. Toque em Continuar com Google para tentar de novo.');
          setSession({ stage: 'login' });
          return;
        }
      }
      const redir = await consumeRedirectResult().catch((e:any) => { setDiag(`redirect: ${e?.code||''} ${e?.message||e}`); return null; });
      if (redir?.user && alive) {
        setUser(redir.user); setUid(redir.user.uid);
        localStorage.setItem('escalas_uid', redir.user.uid);
        localStorage.setItem(STORAGE_KEYS.USER_PROFILE, JSON.stringify(redir.user));
        await resolverFirestore(redir.user, redir.user.uid);
        return;
      }
      const unsub = watchAuthUser(async (fu) => {
        if (!alive || !fu) return;
        // Ja logado no Firebase (ex.: voltou do redirect): entra sem pedir login de novo.
        if (sessionStorage.getItem('escalas_login_redirect') || !localStorage.getItem(STORAGE_KEYS.MINISTERIO)) {
          sessionStorage.removeItem('escalas_login_redirect');
          setUser(fu); setUid(fu.uid); localStorage.setItem('escalas_uid', fu.uid);
          localStorage.setItem(STORAGE_KEYS.USER_PROFILE, JSON.stringify(fu));
          await resolverFirestore(fu, fu.uid);
        }
      });
      setTimeout(() => unsub(), 10000);
    })();
    const savedRole = localStorage.getItem(STORAGE_KEYS.SESSION_ROLE);

    if (user && ministerio && savedRole) {
      // Sessão em cache — entra direto sem ir na planilha
      if (user.email.toLowerCase() === SUPER_ADMIN_EMAIL.toLowerCase() && new URLSearchParams(location.search).has('admin')) {
        setSession({ stage: 'super_admin' });
      } else {
        setSession({ stage: 'app', role: savedRole as any, ministerio });
      }
      // Tenta atualizar da planilha em background se online
      if (accessToken && accessToken !== 'local-demo' && spreadsheetId && navigator.onLine) {
        fetchSpreadsheetData(spreadsheetId, accessToken)
          .then(dados => setAppData(dados))
          .catch((e) => {
            // #1 Token expirado — pede novo login
            if (e.message?.includes('401') || e.message?.includes('PERMISSION_DENIED')) {
              setTokenExpirado(true);
            }
          });
        // #9 Verificar pendentes para líder
        if (savedRole === 'lider') {
          lerPermissoes(spreadsheetId, accessToken)
            .then(perms => setPendentesCount(perms.filter(p => !p.aprovado).length))
            .catch(() => {});
        }
      }
    } else if (user && accessToken && accessToken !== 'local-demo') {
      resolverSessao(user, accessToken, spreadsheetId);
    } else if (user && accessToken === 'local-demo') {
      setSession({ stage: 'app', role: 'lider', ministerio: ministerio || {
        spreadsheet_id: 'local', nome: 'Modo Local', codigo: 'LOCAL',
        lider_email: user.email, lider_nome: user.name, membros: [],
      }});
    } else if (!sessionStorage.getItem('escalas_login_redirect')) {
      setSession({ stage: 'login' });
    }
    return () => { alive = false; clearTimeout(timeout); };
  }, []);

  // ── Login Google ──────────────────────────────────────────────────────────
  const handleGoogleLogin = async () => {
    setIsLoading(true); setErrorMessage(null);
    try {
      const result = await googleSignInWithFirebase();
      setUser(result.user); setUid(result.user.uid);
      localStorage.setItem('escalas_uid', result.user.uid);
      localStorage.setItem(STORAGE_KEYS.USER_PROFILE, JSON.stringify(result.user));
      if (result.accessToken) { setAccessToken(result.accessToken); localStorage.setItem(STORAGE_KEYS.ACCESS_TOKEN, result.accessToken); }
      await resolverFirestore(result.user, result.user.uid);
    } catch (e: any) {
      if (e?.message !== 'REDIRECTING') {
        setErrorMessage(e?.code === 'auth/unauthorized-domain'
          ? 'Este endereço ainda não foi autorizado no login Google. Avise o líder.'
          : (e?.message || 'Erro ao fazer login. Tente de novo.'));
        setSession({ stage: 'login' });
      }
    } finally { setIsLoading(false); }
  };

  const handleLogout = () => {
    setUser(null);
    setAccessToken(null);
    setSpreadsheetId(null);
    setMinisterio(null);
    localStorage.removeItem(STORAGE_KEYS.ACCESS_TOKEN);
    localStorage.removeItem(STORAGE_KEYS.USER_PROFILE);
    localStorage.removeItem(STORAGE_KEYS.SPREADSHEET_ID);
    localStorage.removeItem(STORAGE_KEYS.MINISTERIO);
    localStorage.removeItem(STORAGE_KEYS.SESSION_ROLE);
    localStorage.removeItem(STORAGE_KEYS.APP_DATA);
    localStorage.removeItem('escalalouvor_app_data_v1'); // limpa cache antigo
    firebaseLogout().catch(() => {});
    setSession({ stage: 'login' });
  };

  const handleUseLocalMode = () => {
    const demoProfile: GoogleUserProfile = { name: 'Líder Local', email: 'lider@local.com', picture: '' };
    setUser(demoProfile);
    setAccessToken('local-demo');
    localStorage.setItem(STORAGE_KEYS.ACCESS_TOKEN, 'local-demo');
    localStorage.setItem(STORAGE_KEYS.USER_PROFILE, JSON.stringify(demoProfile));
    const localMin: MinisterioInfo = {
      spreadsheet_id: 'local', nome: 'Modo Local', codigo: 'LOCAL',
      lider_email: demoProfile.email, lider_nome: demoProfile.name, membros: [],
    };
    setMinisterio(localMin);
    setSession({ stage: 'app', role: 'lider', ministerio: localMin });
  };

  // ── Criar ministério ──────────────────────────────────────────────────────
  const handleCriarMinisterio = async (nome: string, codigo: string) => {
    if (!user) return;
    if (uid) {
      setIsLoading(true); setErrorMessage(null);
      try {
        const mid = await createMinistryFirestore({ ...user, uid }, nome, codigo);
        const info: MinisterioInfo = { spreadsheet_id: 'fs:' + mid, nome, codigo, lider_email: user.email, lider_nome: user.name, membros: [] };
        setMinisterio(info); setSpreadsheetId(info.spreadsheet_id);
        localStorage.setItem(STORAGE_KEYS.SPREADSHEET_ID, info.spreadsheet_id); localStorage.setItem('escalas_ministry_id', mid);
        setAppData(prev => ({ ...prev, membros: [{ id: uid, nome: user.name, email: user.email, telefone: '', funcoes: ['Líder'], ministerio: nome, ativo: true }] }));
        showToast(`Ministério "${nome}" criado! Código de convite: ${codigo}`);
        setSession({ stage: 'app', role: 'lider', ministerio: info });
      } catch (e: any) { setErrorMessage(e.message || 'Erro ao criar ministério.'); }
      finally { setIsLoading(false); }
      return;
    }
    if (!accessToken) return;
    setIsLoading(true);
    setErrorMessage(null);
    try {
      const { id } = await createDefaultSpreadsheet(accessToken);
      setSpreadsheetId(id);
      localStorage.setItem(STORAGE_KEYS.SPREADSHEET_ID, id);

      const permissao = {
        email: user.email,
        nome: user.name,
        role: 'lider' as const,
        spreadsheet_id: id,
        ministerio_nome: nome,
        ministerio_codigo: codigo,
        aprovado: true,
      };
      await registrarUsuario(id, accessToken, permissao, user.picture || '');

      // Adiciona o líder como membro na lista de membros da equipe
      const liderMembro: Membro = {
        id: `m_lider_${Date.now()}`,
        nome: user.name,
        email: user.email,
        telefone: '',
        funcoes: ['Líder'],
        ministerio: nome,
        ativo: true,
      };
      const appDataComLider = { ...INITIAL_APP_DATA, membros: [liderMembro] };
      setAppData(appDataComLider);
      await writeFullAppDataToSheet(id, accessToken, appDataComLider);

      const info: MinisterioInfo = {
        spreadsheet_id: id, nome, codigo,
        lider_email: user.email, lider_nome: user.name,
        membros: [permissao],
      };
      setMinisterio(info);

      // Registra no índice central do super admin (silencioso se falhar)
      registrarNoIndice(accessToken, {
        spreadsheet_id: id,
        ministerio_nome: nome,
        ministerio_codigo: codigo,
        lider_email: user.email,
        lider_nome: user.name,
      }).catch(() => {});

      const token = gerarTokenConvite(id, codigo);
      // #10 Copia automaticamente e mostra só o código curto
      try { navigator.clipboard.writeText(token); } catch {}
      showToast(`Ministério "${nome}" criado! Código copiado: ${codigo}`);
      setSession({ stage: 'app', role: 'lider', ministerio: info });
    } catch (e: any) {
      setErrorMessage(e.message || 'Erro ao criar ministério.');
    } finally {
      setIsLoading(false);
    }
  };

  // ── Entrar em ministério existente ────────────────────────────────────────
  const handleEntrarMinisterio = async (sheetId: string, codigo: string) => {
    if (!user) return;
    if (uid && (!sheetId || sheetId === codigo)) {
      setIsLoading(true); setErrorMessage(null);
      try {
        const found: any = await joinMinistryByCode({ ...user, uid }, codigo);
        const info: MinisterioInfo = { spreadsheet_id: 'fs:' + found.ministryId, nome: found.ministry.nome || 'Ministério', codigo: found.ministry.codigo || codigo, lider_email: found.ministry.liderEmail || '', lider_nome: found.ministry.liderNome || '', membros: [] };
        setMinisterio(info); setSpreadsheetId(info.spreadsheet_id);
        if (found.member?.status === 'approved') setSession({ stage: 'app', role: found.member.role === 'leader' ? 'lider' : 'membro', ministerio: info });
        else setSession({ stage: 'aguardando_aprovacao', ministerio: info });
      } catch (e: any) { setErrorMessage(e.message || 'Código inválido. Confira com seu líder.'); }
      finally { setIsLoading(false); }
      return;
    }
    if (!accessToken) return;
    setIsLoading(true);
    setErrorMessage(null);
    try {
      await garantirAbaPermissoes(sheetId, accessToken);
      const jaExiste = await buscarPermissaoUsuario(sheetId, accessToken, user.email);

      if (!jaExiste) {
        // Busca o nome do ministério da planilha antes de registrar
        const infoPrevia = await carregarMinisterioInfo(sheetId, accessToken);
        const permissao = {
          email: user.email, nome: user.name, role: 'membro' as const,
          spreadsheet_id: sheetId,
          ministerio_nome: infoPrevia.nome || '',
          ministerio_codigo: codigo,
          aprovado: false,
        };
        await registrarUsuario(sheetId, accessToken, permissao, user.picture || '');
      }

      setSpreadsheetId(sheetId);
      localStorage.setItem(STORAGE_KEYS.SPREADSHEET_ID, sheetId);
      const info = await carregarMinisterioInfo(sheetId, accessToken);
      setMinisterio(info);

      const permissaoAtual = await buscarPermissaoUsuario(sheetId, accessToken, user.email);
      if (permissaoAtual?.aprovado) {
        // Carrega dados e garante que o membro está na lista
        const dados = await fetchSpreadsheetData(sheetId, accessToken);
        const jaEstaNaLista = dados.membros.some(m => m.email.toLowerCase() === user.email.toLowerCase());
        if (!jaEstaNaLista) {
          const novoMembro: Membro = {
            id: `m_${Date.now()}`,
            nome: user.name,
            email: user.email,
            telefone: '',
            funcoes: ['Vocal'],
            ministerio: info.nome,
            ativo: true,
          };
          dados.membros.push(novoMembro);
          await writeFullAppDataToSheet(sheetId, accessToken, dados);
        }
        setAppData(dados);
        setSession({ stage: 'app', role: permissaoAtual.role, ministerio: info });
        // Adiciona email no índice para login automático futuro
        adicionarEmailNoIndice(accessToken, sheetId, user.email).catch(() => {});
      } else {
        setSession({ stage: 'aguardando_aprovacao', ministerio: info });
      }
    } catch (e: any) {
      setErrorMessage('Código inválido ou planilha inacessível. Verifique com seu líder.');
    } finally {
      setIsLoading(false);
    }
  };

  // ── Verificar aprovação ───────────────────────────────────────────────────
  const handleVerificarAprovacao = async () => {
    if (user && uid) { setIsVerificando(true); await resolverFirestore(user, uid); setIsVerificando(false); return; }
    if (!user || !accessToken || !spreadsheetId) return;
    setIsVerificando(true);
    try {
      const permissao = await buscarPermissaoUsuario(spreadsheetId, accessToken, user.email);
      if (permissao?.aprovado && ministerio) {
        // Carrega dados da planilha para ter os membros atualizados
        const dados = await fetchSpreadsheetData(spreadsheetId, accessToken);
        setAppData(dados);
        setSession({ stage: 'app', role: permissao.role, ministerio });
        // Adiciona email no índice para login automático futuro
        adicionarEmailNoIndice(spreadsheetId, accessToken, user.email).catch(() => {});
        showToast('Acesso aprovado! Bem-vindo ao ministério.');
      } else {
        showToast('Ainda aguardando aprovação do líder.');
      }
    } catch {}
    setIsVerificando(false);
  };

  // ── Sync & dados ──────────────────────────────────────────────────────────
  const syncToSheetIfConnected = async (newData: AppDataState) => {
    if (!spreadsheetId || spreadsheetId.startsWith('fs:') || !accessToken || accessToken === 'local-demo') return;
    if (!navigator.onLine) return; // #12 não tenta sync offline
    setSyncStatus('saving');
    try {
      await writeFullAppDataToSheet(spreadsheetId, accessToken, newData);
      setSyncStatus('saved');
      setTimeout(() => setSyncStatus('idle'), 2000);
    } catch (e: any) {
      // #1 Detectar token expirado
      if (e.message?.includes('401') || e.message?.includes('403')) {
        setTokenExpirado(true);
      }
      setSyncStatus('error');
      setTimeout(() => setSyncStatus('idle'), 3000);
    }
  };

  const handleCreateNewSpreadsheet = async () => {
    if (!accessToken) { handleGoogleLogin(); return; }
    setIsLoading(true);
    try {
      const { id } = await createDefaultSpreadsheet(accessToken);
      setSpreadsheetId(id);
      localStorage.setItem(STORAGE_KEYS.SPREADSHEET_ID, id);
      showToast('Nova planilha criada com sucesso!');
      setActiveTab('home');
    } catch (e: any) {
      setErrorMessage(e.message || 'Erro ao criar planilha');
    } finally { setIsLoading(false); }
  };

  const handleSaveSpreadsheetId = async (id: string) => {
    if (!accessToken) { handleGoogleLogin(); return; }
    setIsLoading(true);
    try {
      const loadedData = await fetchSpreadsheetData(id, accessToken);
      setSpreadsheetId(id);
      localStorage.setItem(STORAGE_KEYS.SPREADSHEET_ID, id);
      setAppData(loadedData);
      showToast('Planilha carregada com sucesso!');
      setActiveTab('home');
    } catch (e: any) {
      setErrorMessage(e.message || 'Erro ao conectar à planilha');
    } finally { setIsLoading(false); }
  };

  const handleConfirmPresence = (escaladoId: string, status: StatusConfirmacao) => {
    setAppData(prev => {
      const next = { ...prev, escalados: prev.escalados.map(e => e.id === escaladoId ? { ...e, confirmado: status } : e) };
      syncToSheetIfConnected(next);
      return next;
    });
    showToast(status === 'sim' ? 'Presença confirmada!' : 'Aviso registrado.');
  };

  const ministryIdAtual = () => {
    const sid = localStorage.getItem(STORAGE_KEYS.SPREADSHEET_ID) || '';
    return sid.startsWith('fs:') ? sid.slice(3) : localStorage.getItem('escalas_ministry_id');
  };
  const handleSaveEscala = async (
    escalaData: Omit<Escala, 'id'>,
    escaladosList: Array<{ membro_id: string; funcao: string }>,
    setlistList: Array<{ musica_id: string; ordem: number; tom_definido: string; shared?: SharedSongDetail }>,
    existingId?: string
  ) => {
    let escalaId = existingId || `esc_${Date.now()}`;
    const mid = ministryIdAtual();
    let songIdMap = new Map<string, string>();
    if (mid) {
      try {
        const itens = setlistList.map((item) => {
          const local = appData.repertorio.find((m) => m.id === item.musica_id);
          const sh = item.shared;
          return {
            titulo: sh?.title || local?.musica || '', artista: sh?.artist || local?.artista_original || '',
            tom: sh?.musicalKey || local?.tom || '', tempo_bpm: sh?.bpm || local?.bpm || null,
            // Da base: só referência. Local sem base: mantém letra/cifra próprias.
            letra: sh ? '' : (local?.letra || ''), cifra: sh ? '' : (local?.cifra || ''),
            bankId: sh?.bankId || local?.bankId || '', fingerprint: sh?.fingerprint || local?.fingerprint || '',
            baseSizeBytes: sh?.sizeBytes || local?.baseSizeBytes || 0, overrides: local?.overrides || {},
            tags: sh?.tags || local?.tags || [], lyricsOnly: sh?.lyricsOnly || local?.lyricsOnly || false,
            fonte: sh ? 'banco-compartilhado' : '', tomDefinido: item.tom_definido, _localId: item.musica_id,
          };
        }).filter((i) => i.titulo);
        const salvo = await saveScheduleWithSongs(mid,
          { titulo: escalaData.tipo_culto, data: escalaData.data, hora: escalaData.horario, status: escalaData.status, observacoes: escalaData.observacoes },
          itens, existingId);
        escalaId = salvo.scheduleId;
        itens.forEach((item, idx) => songIdMap.set(item._localId, salvo.musicas[idx]?.songId || item._localId));
        // Músicas novas do banco entram no repertório local já com o id do Firestore.
        const novas: Musica[] = [];
        setlistList.forEach((item) => {
          const realId = songIdMap.get(item.musica_id);
          if (item.shared && realId && !appData.repertorio.some((m) => m.id === realId)) {
            novas.push({ id: realId, musica: item.shared.title, artista_original: item.shared.artist, tom: item.shared.musicalKey, link_cifra: '', link_audio: '', link_video: '', tags: item.shared.tags, letra: item.shared.lyrics, cifra: item.shared.chords, bpm: item.shared.bpm, lyricsOnly: item.shared.lyricsOnly, bankId: item.shared.bankId, fingerprint: item.shared.fingerprint, baseSizeBytes: item.shared.sizeBytes });
          }
        });
        if (novas.length) setAppData(prev => ({ ...prev, repertorio: [...novas, ...prev.repertorio.filter(m => !novas.some(n => n.id === m.id))] }));
      } catch (e: any) {
        setDiag('Salvar escala no banco falhou: ' + (e?.code || e?.message || e));
        showToast('Não consegui salvar no banco. Confira a internet.');
        return;
      }
    }
    const newEscala: Escala = { ...escalaData, id: escalaId };
    const newEscalados: Escalado[] = escaladosList.map((item, idx) => ({
      id: `escd_${escalaId}_${idx}`, escala_id: escalaId,
      membro_id: item.membro_id, funcao: item.funcao, confirmado: 'pendente',
    }));
    const newSetlist: MusicaEscala[] = setlistList.map((item, idx) => ({
      id: `re_${escalaId}_${idx}`, escala_id: escalaId,
      musica_id: songIdMap.get(item.musica_id) || item.musica_id, ordem: item.ordem, tom_definido: item.tom_definido,
    }));
    setAppData(prev => {
      const next = {
        ...prev,
        escalas: [newEscala, ...prev.escalas.filter(e => e.id !== escalaId)],
        escalados: [...newEscalados, ...prev.escalados.filter(e => e.escala_id !== escalaId)],
        repertorioEscala: [...newSetlist, ...prev.repertorioEscala.filter(re => re.escala_id !== escalaId)],
      };
      syncToSheetIfConnected(next);
      return next;
    });
    showToast(escalaData.status === 'publicada' ? 'Escala publicada!' : 'Rascunho salvo!');
    setSelectedEscalaId(escalaId);
    setActiveTab('escala_detalhe');
  };

  const handlePublishEscala = async (id: string) => {
    const sid2 = localStorage.getItem(STORAGE_KEYS.SPREADSHEET_ID) || '';
    const mid2 = sid2.startsWith('fs:') ? sid2.slice(3) : localStorage.getItem('escalas_ministry_id');
    if (mid2) { try { await publishSchedule(mid2, id); } catch(e:any){ setDiag('Publicar falhou: '+(e?.code||e?.message||e)); showToast('Não consegui publicar no banco.'); return; } }
    setAppData(prev => {
      const next = { ...prev, escalas: prev.escalas.map(e => e.id === id ? { ...e, status: 'publicada' as const } : e) };
      syncToSheetIfConnected(next);
      return next;
    });
    showToast('Escala publicada!');
  };

  const handleDeleteEscala = (id: string) => {
    confirmar(
      'Excluir Escala',
      'Isso removerá a escala, todos os escalados e o repertório associado. Não pode ser desfeito.',
      () => {
        setAppData(prev => {
          const next = { ...prev, escalas: prev.escalas.filter(e => e.id !== id), escalados: prev.escalados.filter(e => e.escala_id !== id), repertorioEscala: prev.repertorioEscala.filter(re => re.escala_id !== id) };
          syncToSheetIfConnected(next);
          return next;
        });
        showToast('Escala excluída.');
        setActiveTab('escalas');
        fecharConfirm();
      }
    );
  };
  const handleAddMusica = (musica: Omit<Musica, 'id'>) => {
    const newSong: Musica = { ...musica, id: `mus_${Date.now()}` };
    setAppData(prev => { const next = { ...prev, repertorio: [newSong, ...prev.repertorio] }; syncToSheetIfConnected(next); return next; });
    showToast('Música adicionada!');
  };
  // Resolve referências da base: letra/cifra vêm da base (cache offline no
  // aparelho); melhoria da base propaga sozinha, salvo edição local (override),
  // aí vira Atualizar/Manter minha edição.
  const bankResolvedRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    const pendentes = appData.repertorio.filter(m => m.bankId && !bankResolvedRef.current.has(`${m.bankId}@${m.fingerprint || ''}`));
    if (!pendentes.length) return;
    pendentes.forEach(m => bankResolvedRef.current.add(`${m.bankId}@${m.fingerprint || ''}`));
    (async () => {
      let index: any[] = [];
      try { index = await loadSharedSongIndex(); } catch { /* offline: usa cache */ }
      const mid = ministryIdAtual();
      for (const m of pendentes) {
        const entry = index.find((e: any) => e.bankId === m.bankId);
        const temOverride = !!(m.overrides && Object.keys(m.overrides).length);
        const baseMelhorou = !!(entry?.fingerprint && m.fingerprint && entry.fingerprint !== m.fingerprint);
        try {
          const detail = entry ? await resolveSharedDetail(entry) : null;
          if (!detail) continue;
          if (baseMelhorou && !temOverride && mid) {
            try { await updateSongReference(mid, m.id, { fingerprint: entry.fingerprint, baseSizeBytes: entry.sizeBytes }); } catch {}
          }
          setAppData(prev => ({ ...prev, repertorio: prev.repertorio.map(x => x.id !== m.id ? x : {
            ...x,
            musica: detail.title, artista_original: detail.artist,
            tom: x.overrides?.tom || detail.musicalKey || x.tom,
            bpm: x.overrides?.bpm || detail.bpm || x.bpm,
            tags: x.overrides?.tags || detail.tags,
            letra: x.overrides?.letra || detail.lyrics,
            cifra: x.overrides?.cifra || detail.chords,
            lyricsOnly: detail.lyricsOnly,
            baseSizeBytes: entry?.sizeBytes || x.baseSizeBytes,
            fingerprint: baseMelhorou && !temOverride ? entry.fingerprint : x.fingerprint,
            baseNovaFingerprint: baseMelhorou && temOverride && x.baseDismissedFingerprint !== entry.fingerprint ? entry.fingerprint : undefined,
          }) }));
        } catch { /* sem rede e sem cache: fica só a referência */ }
      }
    })();
  }, [appData.repertorio]);

  const handleBaseUpdateChoice = async (song: Musica, atualizar: boolean) => {
    const mid = ministryIdAtual();
    const nova = song.baseNovaFingerprint;
    if (!nova) return;
    if (mid) {
      try {
        await updateSongReference(mid, song.id, atualizar
          ? { fingerprint: nova, baseDismissedFingerprint: '' }
          : { baseDismissedFingerprint: nova });
      } catch (e: any) { setDiag('Salvar escolha falhou: ' + (e?.code || e?.message || e)); return; }
    }
    bankResolvedRef.current.delete(`${song.bankId}@${song.fingerprint || ''}`);
    setAppData(prev => ({ ...prev, repertorio: prev.repertorio.map(x => x.id !== song.id ? x : {
      ...x, baseNovaFingerprint: undefined,
      fingerprint: atualizar ? nova : x.fingerprint,
      baseDismissedFingerprint: atualizar ? undefined : nova,
      // Atualizar: relê da base na próxima resolução; overrides continuam valendo.
      letra: atualizar ? (x.overrides?.letra || '') : x.letra,
      cifra: atualizar ? (x.overrides?.cifra || '') : x.cifra,
    }) }));
    showToast(atualizar ? 'Base atualizada, tua edição local continua.' : 'Mantive tua edição.');
  };

  const handleAddSharedSong = async (song: SharedSongDetail, scheduleId?: string): Promise<string> => {
    const mid = ministryIdAtual();
    const payload = { titulo: song.title, artista: song.artist, tom: song.musicalKey, tempo_bpm: song.bpm || null, bankId: song.bankId, fingerprint: song.fingerprint, baseSizeBytes: song.sizeBytes, tags: song.tags, lyricsOnly: song.lyricsOnly, fonte: 'banco-compartilhado' };
    let realId = appData.repertorio.find((m) => normalizeText(m.musica) === normalizeText(song.title) && normalizeText(m.artista_original) === normalizeText(song.artist))?.id || '';
    let reaproveitada = !!realId;
    let jaNaEscala = false;
    if (mid && scheduleId) {
      const r = await addSongToSchedule(mid, scheduleId, payload);
      realId = r.songId; reaproveitada = r.reaproveitada; jaNaEscala = r.jaNaEscala;
    } else if (mid) {
      const r: any = await ensureSong(mid, payload);
      realId = r.id; reaproveitada = !!r.reaproveitada;
    }
    if (!realId) realId = `mus_${Date.now()}`;
    const musicaLocal: Musica = { id: realId, musica: song.title, artista_original: song.artist, tom: song.musicalKey, link_cifra: '', link_audio: '', link_video: '', tags: song.tags, letra: song.lyrics, cifra: song.chords, bpm: song.bpm, lyricsOnly: song.lyricsOnly, bankId: song.bankId, fingerprint: song.fingerprint, baseSizeBytes: song.sizeBytes };
    setAppData(prev => {
      let next = { ...prev, repertorio: [musicaLocal, ...prev.repertorio.filter(m => m.id !== realId)] };
      if (scheduleId) {
        const ja = prev.repertorioEscala.some(re => re.escala_id === scheduleId && re.musica_id === realId);
        const ordem = prev.repertorioEscala.filter(re => re.escala_id === scheduleId).length + 1;
        next = { ...next,
          escalas: prev.escalas.map(e => e.id === scheduleId ? { ...e, status: 'rascunho' as const } : e),
          repertorioEscala: ja ? prev.repertorioEscala : [...prev.repertorioEscala, { id: `${scheduleId}_${ordem}`, escala_id: scheduleId, musica_id: realId, ordem, tom_definido: song.musicalKey }] };
      }
      syncToSheetIfConnected(next);
      return next;
    });
    if (scheduleId) return jaNaEscala ? `"${song.title}" já estava nessa escala — não dupliquei.` : `"${song.title}" entrou na escala como rascunho. Revisa e publica quando estiver pronta.`;
    return reaproveitada ? `"${song.title}" já estava no ministério — reaproveitei e completei o que faltava.` : `"${song.title}" entrou no repertório do ministério.`;
  };
  const handleEditMusica = (id: string, musica: Omit<Musica, 'id'>) => {
    setAppData(prev => { const next = { ...prev, repertorio: prev.repertorio.map(m => m.id === id ? { ...musica, id } : m) }; syncToSheetIfConnected(next); return next; });
    showToast('Música atualizada!');
  };
  const handleDeleteMusica = (id: string) => {
    confirmar(
      'Remover Música',
      'A música será removida do repertório. Não pode ser desfeito.',
      () => {
        setAppData(prev => { const next = { ...prev, repertorio: prev.repertorio.filter(m => m.id !== id) }; syncToSheetIfConnected(next); return next; });
        showToast('Música removida.');
        fecharConfirm();
      }
    );
  };
  const handleAddMembro = (membro: Omit<Membro, 'id'>) => {
    const newMembro: Membro = { ...membro, id: `m_${Date.now()}` };
    setAppData(prev => { const next = { ...prev, membros: [...prev.membros, newMembro] }; syncToSheetIfConnected(next); return next; });
    showToast('Membro cadastrado!');
  };
  const handleEditMembro = (id: string, membro: Omit<Membro, 'id'>) => {
    setAppData(prev => { const next = { ...prev, membros: prev.membros.map(m => m.id === id ? { ...membro, id } : m) }; syncToSheetIfConnected(next); return next; });
    showToast('Membro atualizado!');
  };
  const handleDeleteMembro = (id: string) => {
    confirmar(
      'Remover Membro',
      'O membro será removido da equipe. Não pode ser desfeito.',
      () => {
        setAppData(prev => { const next = { ...prev, membros: prev.membros.filter(m => m.id !== id) }; syncToSheetIfConnected(next); return next; });
        showToast('Membro removido.');
        fecharConfirm();
      }
    );
  };
  const handleAddDisponibilidade = (membroId: string, dataIndisponivel: string, motivo: string) => {
    const newInd: Indisponibilidade = { id: `ind_${Date.now()}`, membro_id: membroId, data_indisponivel: dataIndisponivel, motivo };
    setAppData(prev => { const next = { ...prev, disponibilidades: [newInd, ...prev.disponibilidades] }; syncToSheetIfConnected(next); return next; });
    showToast('Aviso cadastrado!');
  };
  const handleDeleteDisponibilidade = (id: string) => {
    setAppData(prev => { const next = { ...prev, disponibilidades: prev.disponibilidades.filter(d => d.id !== id) }; syncToSheetIfConnected(next); return next; });
    showToast('Aviso removido.');
  };

  // ── Salvar perfil do usuário ──────────────────────────────────────────────
  const handleSavePerfil = (telefone: string, funcoes: string[]) => {
    if (!user) return;
    setAppData(prev => {
      const idx = prev.membros.findIndex(m => m.email.toLowerCase() === user.email.toLowerCase());
      let novos: typeof prev.membros;
      if (idx !== -1) {
        novos = prev.membros.map((m, i) => i === idx ? { ...m, telefone, funcoes } : m);
      } else {
        const novoMembro: Membro = {
          id: `m_${Date.now()}`,
          nome: user.name,
          email: user.email,
          telefone,
          funcoes,
          ministerio: ministerio?.nome || '',
          ativo: true,
        };
        novos = [...prev.membros, novoMembro];
      }
      const next = { ...prev, membros: novos };
      syncToSheetIfConnected(next);
      return next;
    });
    showToast('Perfil atualizado!');
  };

  // ── Render por stage ──────────────────────────────────────────────────────
  if (session.stage === 'loading') {
    return (
      <div className="min-h-screen bg-[#0f172a] flex items-center justify-center">
        <div className="flex flex-col items-center gap-3">
          <div className="w-12 h-12 rounded-xl bg-amber-500 flex items-center justify-center animate-pulse">
            <span className="text-slate-950 font-black text-lg">E</span>
          </div>
          <p className="text-slate-400 text-sm">Carregando o Escalas…</p>
          {diag && <p className="text-rose-300 text-xs max-w-xs text-center">{diag}</p>}
        </div>
      </div>
    );
  }

  if (session.stage === 'login' || (session.stage !== 'app' && !user)) {
    return <LoginView isLoading={isLoading} errorMessage={errorMessage} diag={diag} version={APP_VERSION} onGoogleLogin={handleGoogleLogin} />;
  }

  if (session.stage === 'onboarding' && user) {
    return (
      <OnboardingView
        user={user}
        isLoading={isLoading}
        errorMessage={errorMessage}
        onCriarMinisterio={handleCriarMinisterio}
        onEntrarMinisterio={handleEntrarMinisterio}
        onLogout={handleLogout}
      />
    );
  }

  if (session.stage === 'aguardando_aprovacao' && user) {
    return (
      <AguardandoView
        user={user}
        ministerio={session.ministerio}
        onLogout={handleLogout}
        onVerificar={handleVerificarAprovacao}
        isVerificando={isVerificando}
      />
    );
  }

  if (session.stage === 'super_admin' && user) {
    return <SuperAdminView user={user} accessToken={accessToken} onLogout={handleLogout} />;
  }
  // ── App principal ─────────────────────────────────────────────────────────
  const isLeader = session.stage === 'app' && (session.role === 'lider' || session.role === 'super_admin');
  const currentMinisterio = session.stage === 'app' ? session.ministerio : null;

  return (
    <div className="min-h-screen bg-[#F8F7F3] text-slate-900 flex flex-col font-['Plus_Jakarta_Sans',sans-serif]">
      {/* Toast */}
      {toastMessage && (
        <div className="fixed top-4 right-4 z-50 bg-amber-500 text-slate-950 px-4 py-3 rounded-2xl font-bold text-xs shadow-xl flex items-center gap-2 border border-amber-400">
          <Check className="w-4 h-4 stroke-[3]" />
          <span>{toastMessage}</span>
        </div>
      )}

      {/* #1 Banner token expirado */}
      {tokenExpirado && (
        <div className="fixed top-0 left-0 right-0 z-50 bg-rose-600 text-white text-xs font-semibold text-center py-2 flex items-center justify-center gap-3">
          <span>Sessão expirada. Faça login novamente para continuar sincronizando.</span>
          <button onClick={handleGoogleLogin} className="underline font-extrabold">Reconectar</button>
        </div>
      )}

      {/* Offline banner */}
      {!isOnline && !tokenExpirado && (
        <div className="fixed top-0 left-0 right-0 z-50 bg-slate-800 text-slate-300 text-xs font-semibold text-center py-1.5 flex items-center justify-center gap-2">
          <CloudOff className="w-3.5 h-3.5 text-rose-400" />
          Modo offline — mostrando dados salvos localmente
        </div>
      )}

      {/* #8 Indicador de sincronização */}
      {syncStatus !== 'idle' && isOnline && (
        <div className={`fixed bottom-20 left-4 md:bottom-8 z-40 flex items-center gap-2 px-3 py-1.5 rounded-xl text-xs font-semibold shadow-lg transition-all ${
          syncStatus === 'saving' ? 'bg-slate-800 text-slate-300 border border-slate-700' :
          syncStatus === 'saved' ? 'bg-emerald-800 text-emerald-300 border border-emerald-700' :
          'bg-rose-800 text-rose-300 border border-rose-700'
        }`}>
          {syncStatus === 'saving' && <SyncIcon className="w-3.5 h-3.5 animate-spin" />}
          {syncStatus === 'saved' && <Cloud className="w-3.5 h-3.5" />}
          {syncStatus === 'error' && <CloudOff className="w-3.5 h-3.5" />}
          {syncStatus === 'saving' ? 'Salvando...' : syncStatus === 'saved' ? 'Sincronizado' : 'Erro ao salvar'}
        </div>
      )}

      <Navbar
        activeTab={activeTab}
        setActiveTab={setActiveTab}
        user={user}
        isLeader={isLeader}
        ministerio={currentMinisterio}
        spreadsheetId={spreadsheetId}
        isInstallable={isInstallable}
        pendentesCount={pendentesCount}
        onInstallPwa={handleInstallPwa}
        onOpenSetup={() => setActiveTab('setup')}
      />

      <main className={`flex-1 max-w-6xl w-full mx-auto px-4 py-6 ${tokenExpirado || !isOnline ? 'mt-8' : ''}`}>
        {activeTab === 'home' && (
          <HomeDashboard appData={appData} user={user} isLeader={isLeader} setActiveTab={setActiveTab}
            onSelectEscala={id => { setSelectedEscalaId(id); setActiveTab('escala_detalhe'); }}
            onConfirmPresence={handleConfirmPresence}
            onCreateEscala={() => { setEditingEscalaId(null); setActiveTab('escala_form'); }} />
        )}
        {activeTab === 'escalas' && (
          <EscalasList appData={appData} isLeader={isLeader}
            onSelectEscala={id => { setSelectedEscalaId(id); setActiveTab('escala_detalhe'); }}
            onCreateEscala={() => { setEditingEscalaId(null); setActiveTab('escala_form'); }} />
        )}
        {activeTab === 'escala_detalhe' && selectedEscalaId && (
          <EscalaDetail escalaId={selectedEscalaId} appData={appData} isLeader={isLeader} user={user}
            onBack={() => setActiveTab('escalas')}
            onEditEscala={id => { setEditingEscalaId(id); setActiveTab('escala_form'); }}
            onPublishEscala={handlePublishEscala} onDeleteEscala={handleDeleteEscala}
            onConfirmPresence={handleConfirmPresence} />
        )}
        {activeTab === 'escala_form' && (
          <EscalaForm escalaIdToEdit={editingEscalaId} appData={appData}
            onBack={() => setActiveTab(selectedEscalaId ? 'escala_detalhe' : 'escalas')}
            onSaveEscala={handleSaveEscala} />
        )}
        {activeTab === 'repertorio' && (
          <RepertorioView appData={appData} isLeader={isLeader}
            onAddMusica={handleAddMusica} onEditMusica={handleEditMusica} onDeleteMusica={handleDeleteMusica} onAddSharedSong={handleAddSharedSong} onBaseUpdateChoice={handleBaseUpdateChoice} />
        )}
        {activeTab === 'membros' && (
          <MembrosView appData={appData} isLeader={isLeader} currentUserEmail={user?.email}
            onAddMembro={handleAddMembro} onEditMembro={handleEditMembro} onDeleteMembro={handleDeleteMembro} />
        )}
        {activeTab === 'disponibilidade' && (
          <DisponibilidadeView appData={appData} user={user} isLeader={isLeader}
            onAddDisponibilidade={handleAddDisponibilidade} onDeleteDisponibilidade={handleDeleteDisponibilidade} />
        )}
        {diag && <div className="mx-4 mt-3 rounded-xl bg-rose-500/15 border border-rose-400/40 text-rose-200 text-xs px-4 py-2">{diag} <button className="underline ml-2" onClick={()=>setDiag('')}>fechar</button></div>}
        {activeTab === 'setup' && (
          <SetupView user={user} spreadsheetId={spreadsheetId} accessToken={accessToken}
            onSaveSpreadsheetId={handleSaveSpreadsheetId} onCreateNewSpreadsheet={handleCreateNewSpreadsheet}
            onGoogleLogin={handleGoogleLogin} onUseLocalMode={handleUseLocalMode}
            isLoading={isLoading} errorMessage={errorMessage} />
        )}
        {activeTab === 'admin' && (<AdminView uid={uid} isLeader={isLeader} ministryId={localStorage.getItem('escalas_ministry_id')} />)}
        {activeTab === 'perfil' && (
          <PerfilView user={user} isLeader={isLeader} ministerio={currentMinisterio}
            appData={appData}
            spreadsheetId={spreadsheetId} isInstallable={isInstallable}
            onInstallPwa={handleInstallPwa} onOpenSetup={() => setActiveTab('setup')}
            onGoogleLogin={handleGoogleLogin} onLogout={handleLogout}
            onSavePerfil={handleSavePerfil} />
        )}
      </main>

      {/* #11 Botão de feedback flutuante */}
      <FeedbackButton user={user} accessToken={accessToken} ministerio={currentMinisterio} />

      {/* Confirmação de exclusão */}
      <ConfirmDialog
        open={confirmDialog.open}
        titulo={confirmDialog.titulo}
        descricao={confirmDialog.descricao}
        onConfirmar={confirmDialog.onConfirmar}
        onCancelar={fecharConfirm}
      />

      <footer className="border-t border-slate-200/80 bg-[#F8F7F3] py-6 text-center text-xs text-slate-500 mb-16 md:mb-0">
        <p>Escalas de Louvor • Sistema de Gestão de Escalas e Ministérios</p>
      </footer>
    </div>
  );
}

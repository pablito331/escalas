import { initializeApp, getApps, getApp } from 'firebase/app';
import { getAuth, signInWithPopup, signInWithRedirect, getRedirectResult, signInWithCredential, GoogleAuthProvider, onAuthStateChanged, User } from 'firebase/auth';

// Configuracao web publica do Firebase (identificadores publicos, nao segredos).
// Variaveis de ambiente, quando presentes, substituem estes padroes.
const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY || 'AIzaSyDW2oRCtM8p26n-LlOYoeIgzE7ngUcMT50',
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN || 'escalalouvor-4161c.firebaseapp.com',
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID || 'escalalouvor-4161c',
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET || 'escalalouvor-4161c.firebasestorage.app',
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID || '381055501836',
  appId: import.meta.env.VITE_FIREBASE_APP_ID || '1:381055501836:web:399f8ce634e8fb8e325029',
  measurementId: import.meta.env.VITE_FIREBASE_MEASUREMENT_ID,
};

const app = getApps().length === 0 ? initializeApp(firebaseConfig) : getApp();
export const auth = getAuth(app);

// Login padrao: so email/perfil (escopos nao sensiveis, sem tela de app nao verificado).
// Sheets/Drive so sao pedidos depois, em acao explicita de reserva (requestSheetsAccess).
const provider = new GoogleAuthProvider();
provider.addScope('https://www.googleapis.com/auth/userinfo.email');
provider.addScope('https://www.googleapis.com/auth/userinfo.profile');
provider.setCustomParameters({ prompt: 'select_account' });

export const isWebView = () => /; wv\)|Version\/[\d.]+ Chrome\/[\d.]+ Mobile/.test(navigator.userAgent) || !!(window as any).AndroidEscalas;

let cachedAccessToken: string | null = null;
let isSigningIn = false;

export function getCachedAccessToken(): string | null {
  return cachedAccessToken;
}

export function setCachedAccessToken(token: string | null) {
  cachedAccessToken = token;
}

export const initAuthListener = (
  onSuccess: (user: User, token: string) => void,
  onFailure: () => void
) => {
  return onAuthStateChanged(auth, async (user) => {
    if (user && cachedAccessToken) {
      onSuccess(user, cachedAccessToken);
    } else if (!isSigningIn) {
      onFailure();
    }
  });
};

function profileOf(u: User) {
  return { name: u.displayName || u.email || 'Usuário', email: u.email || '', picture: u.photoURL || undefined, uid: u.uid };
}

export async function googleSignInWithFirebase(): Promise<{
  user: { name: string; email: string; picture?: string; uid: string };
  accessToken: string;
}> {
  // No APK/WebView o redirect do Firebase trava na pagina branca do handler
  // (authDomain em outra origem + armazenamento particionado). Login vai para
  // o navegador do aparelho (auth-bridge.html) e volta por deep link do app.
  if (isWebView()) {
    const state = Math.random().toString(36).slice(2) + Date.now().toString(36);
    localStorage.setItem('escalas_auth_state', state);
    const bridge = new URL('auth-bridge.html', location.href);
    bridge.searchParams.set('state', state);
    const android = (window as any).AndroidEscalas;
    if (android?.openAuth) android.openAuth(bridge.toString());
    else location.href = bridge.toString();
    throw new Error('REDIRECTING');
  }
  try {
    isSigningIn = true;
    const result = await signInWithPopup(auth, provider);
    const token = GoogleAuthProvider.credentialFromResult(result)?.accessToken || '';
    cachedAccessToken = token || null;
    return { user: profileOf(result.user), accessToken: token };
  } catch (e: any) {
    if (['auth/popup-blocked','auth/popup-closed-by-user','auth/cancelled-popup-request','auth/operation-not-supported-in-this-environment'].includes(e?.code)) {
      sessionStorage.setItem('escalas_login_redirect', '1');
      await signInWithRedirect(auth, provider);
      throw new Error('REDIRECTING');
    }
    throw e;
  } finally { isSigningIn = false; }
}

// Chamar ao abrir o app: conclui login por redirect e devolve usuario logado, se houver.
export async function consumeRedirectResult() {
  try {
    const result = await getRedirectResult(auth);
    if (result?.user) {
      const token = GoogleAuthProvider.credentialFromResult(result)?.accessToken || '';
      cachedAccessToken = token || null;
      return { user: profileOf(result.user), accessToken: token };
    }
  } catch (e) { console.warn('redirect result', e); }
  return null;
}

export function watchAuthUser(cb: (u: {name:string;email:string;picture?:string;uid:string}|null) => void) {
  return onAuthStateChanged(auth, (u) => cb(u ? profileOf(u) : null));
}

// Reserva planilha: escopos sensiveis so nesta acao explicita do usuario.
export async function requestSheetsAccess(): Promise<string> {
  const p = new GoogleAuthProvider();
  p.addScope('https://www.googleapis.com/auth/spreadsheets');
  p.addScope('https://www.googleapis.com/auth/drive.file');
  const result = await signInWithPopup(auth, p);
  const token = GoogleAuthProvider.credentialFromResult(result)?.accessToken || '';
  cachedAccessToken = token || null;
  return token;
}

export function getOAuthClientId(): string {
  return import.meta.env.VITE_FIREBASE_OAUTH_CLIENT_ID || '';
}

export async function logout(): Promise<void> {
  await auth.signOut();
  cachedAccessToken = null;
}

// Conclui login vindo do navegador (auth-bridge -> deep link -> #auth=...).
export async function completeBridgeLogin(idToken: string, accessToken: string) {
  const cred = GoogleAuthProvider.credential(idToken || null, accessToken || null);
  const result = await signInWithCredential(auth, cred);
  cachedAccessToken = accessToken || null;
  return { user: profileOf(result.user), accessToken: accessToken || '' };
}
export const APP_VERSION = '1.3';

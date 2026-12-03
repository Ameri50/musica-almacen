import {
  GoogleAuthProvider,
  getRedirectResult,
  onAuthStateChanged,
  signInWithPopup,
  signInWithRedirect,
  signOut,
} from 'firebase/auth';
import { collection, doc, getDocs, setDoc } from 'firebase/firestore';
import { getDownloadURL, ref, uploadBytes } from 'firebase/storage';
import { auth, db, storage } from './firebase';

const COL_ALBUMS = 'onda_albums';
const COL_TRACKS = 'onda_tracks';

const audioPath = (uid, trackId) => `onda/${uid}/${trackId}`;
const coverPath = (uid, albumId) => `onda/${uid}/cover-${albumId}`;

export const watchAuth = (cb) => onAuthStateChanged(auth, cb);
export const signOutUser = () => signOut(auth);

const REDIRECT_FLAG = 'almacen-google-redirect';

const readRedirectFlag = () => {
  try {
    return sessionStorage.getItem(REDIRECT_FLAG);
  } catch {
    return null;
  }
};

const clearRedirectFlag = () => {
  try {
    sessionStorage.removeItem(REDIRECT_FLAG);
  } catch {
    /* modo privado sin almacenamiento */
  }
};

export async function completeGoogleRedirect() {
  const result = await getRedirectResult(auth);
  const pending = readRedirectFlag();
  clearRedirectFlag();
  if (!result?.user && pending) {
    const err = new Error('Google no devolvió la sesión tras la redirección');
    err.code = 'auth/redirect-lost';
    throw err;
  }
  return result;
}

const googleProvider = () => {
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  return provider;
};

const isMobileBrowser = () => {
  const ua = navigator.userAgent;
  return (
    /iPhone|iPad|iPod|Android/i.test(ua) ||
    (/Macintosh/i.test(ua) && navigator.maxTouchPoints > 1)
  );
};

const isIosDevice = () => /iPhone|iPad|iPod/i.test(navigator.userAgent || '');

export const isIosStandalone = () =>
  isIosDevice() &&
  (window.matchMedia?.('(display-mode: standalone)')?.matches ||
    window.navigator.standalone === true);

async function redirectToGoogle() {
  try {
    sessionStorage.setItem(REDIRECT_FLAG, String(Date.now()));
  } catch {
    /* sin almacenamiento: solo se pierde la detección */
  }
  await signInWithRedirect(auth, googleProvider());
  return null;
}

export async function signInWithGoogle() {
  const popupFirst = isIosDevice() && !isIosStandalone();
  if (isMobileBrowser() && !popupFirst) {
    return redirectToGoogle();
  }
  try {
    return await signInWithPopup(auth, googleProvider());
  } catch (err) {
    const code = err?.code || '';
    if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
      throw err;
    }
    if (
      code === 'auth/popup-blocked' ||
      code === 'auth/operation-not-supported-in-this-environment' ||
      code === 'auth/web-storage-unsupported'
    ) {
      return redirectToGoogle();
    }
    throw err;
  }
}

// La biblioteca es compartida: cualquier cuenta que entre ve todo ONDA.
export async function fetchLibrary() {
  const [albumsSnap, tracksSnap] = await Promise.all([
    getDocs(collection(db, COL_ALBUMS)),
    getDocs(collection(db, COL_TRACKS)),
  ]);
  return {
    albums: albumsSnap.docs.map((d) => ({ id: d.id, ...d.data() })),
    tracks: tracksSnap.docs.map((d) => ({ id: d.id, ...d.data() })),
  };
}

export async function uploadAlbumCover(uid, albumId, blob) {
  const r = ref(storage, coverPath(uid, albumId));
  await uploadBytes(r, blob, { contentType: blob.type || 'image/jpeg' });
  return getDownloadURL(r);
}

export async function saveAlbumCloud(uid, album) {
  await setDoc(doc(db, COL_ALBUMS, album.id), {
    uid: album.ownerUid || uid,
    name: album.name,
    artist: album.artist || '',
    spotifyUrl: album.spotifyUrl || '',
    ytUrl: album.ytUrl || '',
    coverUrl: album.coverUrl || '',
    builtIn: Boolean(album.builtIn),
    createdAt: Number(album.createdAt) || Date.now(),
  });
}

export async function uploadTrackAudio(uid, trackId, blob) {
  const r = ref(storage, audioPath(uid, trackId));
  await uploadBytes(r, blob, { contentType: blob.type || 'audio/mpeg' });
}

export async function saveTrackCloud(uid, track) {
  await setDoc(doc(db, COL_TRACKS, track.id), {
    uid: track.ownerUid || uid,
    albumId: track.albumId,
    title: track.title,
    artist: track.artist || '',
    duration: Number(track.duration) || 0,
    fileName: track.fileName || '',
    addedAt: Number(track.addedAt) || Date.now(),
    lyrics: track.lyrics || '',
  });
}

export function storageErrorMessage(err) {
  const raw = `${err?.customData?.serverResponse || ''} ${err?.message || ''}`;
  if (/billing|accountdisabled|state closed/i.test(raw)) {
    return 'Firebase Storage está deshabilitado: la facturación del proyecto está cerrada.';
  }
  if (err?.code === 'storage/unauthorized') {
    return 'Firebase rechazó la subida (revisa las reglas).';
  }
  if (err?.code === 'storage/retry-limit-exceeded' || err?.code === 'storage/canceled') {
    return 'Se cortó la subida. Revisa tu conexión.';
  }
  if (err?.code === 'storage/quota-exceeded') {
    return 'Se llenó la cuota de Storage del proyecto Firebase (plan gratuito: 5 GB). Libera espacio en Firebase → Storage o activa el plan Blaze y vuelve a intentar.';
  }
  return err?.code || 'No se pudo subir este archivo.';
}

// Errores que no se arreglan reintentando el mismo archivo: cuota, permisos
// o facturación. Conviene detener la subida entera en lugar de marcar las 152
// canciones una por una.
export function isFatalStorageError(err) {
  const code = err?.code || '';
  const raw = `${err?.customData?.serverResponse || ''} ${err?.message || ''}`;
  return (
    code === 'storage/quota-exceeded' ||
    code === 'storage/unauthorized' ||
    code === 'storage/unauthenticated' ||
    code === 'resource-exhausted' ||
    code === 'permission-denied' ||
    /billing|accountdisabled|quota/i.test(raw)
  );
}

export function authErrorMessage(err) {
  const code = err?.code || '';
  if (code.includes('network-request-failed')) return 'Sin conexión a internet.';
  if (code.includes('operation-not-allowed')) {
    return 'El inicio de sesión con Google está desactivado en Firebase.';
  }
  if (code.includes('unauthorized-domain')) {
    return 'Google no está autorizado en este enlace. Abre https://ameri50.github.io/musica-almacen/ e inicia sesión ahí.';
  }
  if (code.includes('popup-blocked')) {
    return 'El navegador bloqueó la ventana de Google. Permite las ventanas emergentes e intenta de nuevo.';
  }
  if (code.includes('popup-closed-by-user') || code.includes('cancelled-popup-request')) {
    return 'Se canceló el inicio de sesión con Google.';
  }
  if (code.includes('web-storage-unsupported')) {
    return 'Safari está bloqueando el almacenamiento. Desactiva la navegación privada e intenta de nuevo.';
  }
  if (code.includes('redirect-cancelled-by-user')) {
    return 'Se canceló el inicio de sesión con Google.';
  }
  if (code.includes('redirect-lost')) {
    return isIosStandalone()
      ? 'Google entró pero la app instalada no pudo recuperar la sesión. Abre esta página en Safari e intenta de nuevo.'
      : 'Google se abrió pero el navegador no devolvió la sesión. Toca de nuevo y elige la misma cuenta.';
  }
  if (code.includes('redirect-operation-pending')) {
    return 'Ya hay un inicio de sesión en curso. Espera un momento.';
  }
  if (code.includes('account-exists-with-different-credential')) {
    return 'Ese correo ya está registrado de otra forma en Firebase.';
  }
  if (code.includes('disallowed_useragent')) {
    return 'Google bloqueó el navegador integrado de otra app. Abre esta página en Safari o Chrome.';
  }
  if (code.includes('permission-denied')) {
    return 'Esta cuenta no tiene permisos en Firebase.';
  }
  return 'No se pudo iniciar sesión. Intenta de nuevo.';
}

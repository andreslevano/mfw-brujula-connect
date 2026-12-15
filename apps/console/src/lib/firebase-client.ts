'use client';

import { getApps, initializeApp } from 'firebase/app';
import { getAuth, inMemoryPersistence, sendSignInLinkToEmail, setPersistence, type Auth } from 'firebase/auth';

/**
 * Configuración web de Firebase. Identifica el proyecto ante el navegador: no es un secreto.
 * Next la incrusta al construir la imagen (variables de GitHub, ver deploy.yml); por eso se lee
 * con el nombre literal de cada variable.
 */
export const firebaseConfig = {
  apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY ?? '',
  authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN ?? '',
  projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID ?? '',
};

/** El email se guarda para terminar el acceso sin volver a pedirlo al abrir el enlace en este navegador. */
export const EMAIL_KEY = 'brujula-login-email';

/** `null` si no hay configuración (entorno local con usuarios de ejemplo). */
export async function clientAuth(idpTenantId: string | null): Promise<Auth | null> {
  if (!firebaseConfig.apiKey) return null;
  const app = getApps().find((a) => a.name === 'login') ?? initializeApp(firebaseConfig, 'login');
  const auth = getAuth(app);
  auth.languageCode = 'es';
  auth.tenantId = idpTenantId;
  // La sesión vive en la cookie del servidor: el navegador no guarda tokens.
  await setPersistence(auth, inMemoryPersistence);
  return auth;
}

export async function sendLoginLink(auth: Auth, email: string, path: string): Promise<void> {
  await sendSignInLinkToEmail(auth, email, { url: `${window.location.origin}${path}`, handleCodeInApp: true });
  window.localStorage.setItem(EMAIL_KEY, email);
}

import { initializeApp, cert, applicationDefault, getApps } from 'firebase-admin/app';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import { getAppBaseUrl } from './app-specs.js';
import { QUIZ_SCHEMA_VERSION, type CreateQuizInput } from './schemas.js';

export function ensureFirebaseAdmin(): void {
  if (getApps().length > 0) {
    return;
  }

  const serviceAccountJson = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
  if (serviceAccountJson) {
    const parsed = JSON.parse(serviceAccountJson);
    initializeApp({ credential: cert(parsed) });
    return;
  }

  const projectId = process.env.FIREBASE_PROJECT_ID;
  const clientEmail = process.env.FIREBASE_CLIENT_EMAIL;
  const privateKey = process.env.FIREBASE_PRIVATE_KEY?.replace(/\\n/g, '\n');
  if (projectId && clientEmail && privateKey) {
    initializeApp({
      credential: cert({
        projectId,
        clientEmail,
        privateKey,
      }),
    });
    return;
  }

  if (process.env.GOOGLE_APPLICATION_CREDENTIALS) {
    initializeApp({ credential: applicationDefault() });
    return;
  }

  throw new Error(
    'Credenciais do Firebase Admin não configuradas. Defina FIREBASE_SERVICE_ACCOUNT_JSON, ou (FIREBASE_PROJECT_ID + FIREBASE_CLIENT_EMAIL + FIREBASE_PRIVATE_KEY), ou GOOGLE_APPLICATION_CREDENTIALS.'
  );
}

export async function saveSharedQuiz(
  input: CreateQuizInput
): Promise<{ id: string; url: string }> {
  ensureFirebaseAdmin();
  const db = getFirestore();

  const docRef = await db.collection('shared_quizzes').add({
    ...input,
    schemaVersion: QUIZ_SCHEMA_VERSION,
    source: 'mcp',
    createdAt: FieldValue.serverTimestamp(),
  });

  const baseUrl = getAppBaseUrl(input.app).replace(/\/+$/, '');
  return {
    id: docRef.id,
    url: `${baseUrl}/?quiz=${docRef.id}`,
  };
}

import { getAppBaseUrl } from './app-specs.js';
import { QUIZ_SCHEMA_VERSION, type CreateQuizInput } from './schemas.js';

/** Chamada à API REST do Supabase com a chave secreta (somente no servidor). */
export async function supabaseRequest<T>(path: string, body: unknown): Promise<T> {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SECRET_KEY;
  if (!url || !key) {
    throw new Error('Credenciais do Supabase não configuradas. Defina SUPABASE_URL e SUPABASE_SECRET_KEY.');
  }

  const headers: Record<string, string> = {
    apikey: key,
    'Content-Type': 'application/json',
    Prefer: 'return=representation',
  };
  // Chaves legadas (JWT) também exigem o cabeçalho Authorization.
  if (key.startsWith('eyJ')) headers.Authorization = `Bearer ${key}`;

  const response = await fetch(`${url.replace(/\/+$/, '')}/rest/v1/${path}`, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  });
  if (!response.ok) {
    throw new Error(`Supabase respondeu ${response.status}: ${await response.text()}`);
  }
  return (await response.json()) as T;
}

export async function saveSharedQuiz(
  input: CreateQuizInput
): Promise<{ id: string; url: string }> {
  const [row] = await supabaseRequest<{ id: string }[]>('shared_quizzes?select=id', {
    data: {
      ...input,
      schemaVersion: QUIZ_SCHEMA_VERSION,
      source: 'mcp',
      createdAt: new Date().toISOString(),
    },
  });

  const baseUrl = getAppBaseUrl(input.app).replace(/\/+$/, '');
  return {
    id: row.id,
    url: `${baseUrl}/?quiz=${row.id}`,
  };
}

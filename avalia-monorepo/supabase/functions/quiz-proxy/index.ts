// Acesso gerenciado (código de acesso ou conta PRO). As chaves ficam só aqui.
// Segredos: ACCESS_CODE, GOOGLE_AI_KEY (e, se quiser, GROQ_API_KEY e OPENROUTER_API_KEY).
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS'
};

const GOOGLE = 'https://generativelanguage.googleapis.com/v1beta';
const MAX_INPUT_CHARS = 60_000;

const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);

const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

/** `fatal` impede o app de insistir com outro modelo. */
const deny = (error: string, status: number) => reply({ error, fatal: true }, status);

const sha256 = async (value: string) =>
  new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value)));

const sameSecret = async (a: string, b: string) => {
  const [x, y] = await Promise.all([sha256(a), sha256(b)]);
  return x.reduce((diff, byte, i) => diff | (byte ^ y[i]), 0) === 0;
};

const withinLimit = async (key: string, limit: number, windowSeconds: number) => {
  const { data, error } = await admin.rpc('hit_rate_limit', { p_key: key, p_limit: limit, p_window_seconds: windowSeconds });
  if (error) console.error('[quiz-proxy] limite indisponível:', error.message);
  return data === true; // sem o controle de limite, nega
};

/** Quem errou demais fica bloqueado, mesmo que acerte depois. */
const isBlocked = async (key: string, limit: number, windowSeconds: number) => {
  const since = new Date(Date.now() - windowSeconds * 1000).toISOString();
  const { data, error } = await admin.from('rate_limits').select('request_count')
    .eq('rate_key', key).gt('window_start', since).maybeSingle();
  if (error) console.error('[quiz-proxy] limite indisponível:', error.message);
  return !!error || (data?.request_count ?? 0) >= limit;
};

const isProUser = async (req: Request): Promise<string | null> => {
  const token = req.headers.get('authorization')?.replace(/^Bearer\s+/i, '');
  if (!token) return null;
  const { data } = await admin.auth.getUser(token);
  if (!data.user || data.user.is_anonymous) return null;
  const { data: profile } = await admin.from('profiles').select('is_pro').eq('id', data.user.id).maybeSingle();
  return profile?.is_pro ? data.user.id : null;
};

const providerKey = (provider: string) => Deno.env.get(
  provider === 'google-ai' ? 'GOOGLE_AI_KEY' : provider === 'groq' ? 'GROQ_API_KEY' : provider === 'openrouter' ? 'OPENROUTER_API_KEY' : ''
);

const upstreamError = async (response: Response) => {
  const data = await response.json().catch(() => null);
  const message = data?.error?.message || `Falha no provedor de IA (HTTP ${response.status}).`;
  // Chave do sistema recusada não se resolve trocando de modelo.
  return reply({ error: message, fatal: response.status === 401 || response.status === 403 }, response.status);
};

const googleGenerate = (key: string, model: string, body: unknown) =>
  fetch(`${GOOGLE}/models/${encodeURIComponent(model)}:generateContent`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
    body: JSON.stringify(body)
  });

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: CORS });
  if (req.method !== 'POST') return deny('Método não permitido.', 405);

  const raw = await req.text();
  if (raw.length > MAX_INPUT_CHARS) return deny('Pedido grande demais.', 413);
  let body: any;
  try { body = JSON.parse(raw); } catch { return deny('Pedido inválido.', 400); }

  const ip = req.headers.get('cf-connecting-ip') || req.headers.get('x-forwarded-for')?.split(',').pop()?.trim() || 'desconhecido';

  let identity: string;
  if (typeof body.secretCode === 'string') {
    const expected = Deno.env.get('ACCESS_CODE');
    if (!expected) return deny('Acesso por código não está habilitado.', 403);
    if (await isBlocked(`code-fail:${ip}`, 10, 900)) return deny('Muitas tentativas. Aguarde alguns minutos.', 429);
    if (!(await sameSecret(body.secretCode, expected))) {
      if (!(await withinLimit(`code-fail:${ip}`, 10, 900))) return deny('Muitas tentativas. Aguarde alguns minutos.', 429);
      return deny('Código de acesso incorreto.', 401);
    }
    identity = `code:${ip}`;
  } else {
    const userId = await isProUser(req);
    if (!userId) return deny('Acesso PRO não autorizado.', 401);
    identity = `pro:${userId}`;
  }

  if (body.action === 'validate') return reply({ valid: true });
  if (!(await withinLimit(`use:${identity}`, 300, 3600))) return deny('Limite de uso por hora atingido.', 429);

  const provider = String(body.provider || 'google-ai');
  const key = providerKey(provider);
  if (!key) return deny('Provedor não disponível no servidor.', 400);
  const model = String(body.model || '');
  if (!/^[\w.:/-]{0,100}$/.test(model)) return deny('Modelo inválido.', 400);

  if (body.action === 'models') {
    if (provider === 'google-ai') {
      const response = await fetch(`${GOOGLE}/models?pageSize=1000`, { headers: { 'x-goog-api-key': key } });
      if (!response.ok) return upstreamError(response);
      const data = await response.json();
      return reply({
        models: (data.models || [])
          .filter((m: any) => m.supportedGenerationMethods?.includes('generateContent'))
          .map((m: any) => String(m.name).replace(/^models\//, ''))
      });
    }
    return reply({ models: [] }); // o app usa a lista padrão desses provedores
  }

  if (!model) return deny('Modelo não informado.', 400);
  // Com chave do sistema no OpenRouter, só modelos gratuitos.
  if (provider === 'openrouter' && model !== 'openrouter/free' && !model.endsWith(':free')) return deny('Modelo não permitido.', 400);

  if (body.action === 'speech') {
    if (provider !== 'google-ai' || !model.includes('tts')) return deny('Modelo de voz inválido.', 400);
    const response = await googleGenerate(key, model, {
      contents: [{ role: 'user', parts: [{ text: String(body.text || '') }] }],
      generationConfig: {
        responseModalities: ['AUDIO'],
        speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: String(body.voiceName || 'Kore') } } }
      }
    });
    if (!response.ok) return upstreamError(response);
    const data = await response.json();
    return reply({ audio: data.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data });
  }

  if (body.action !== 'generate' || !Array.isArray(body.messages)) return deny('Ação inválida.', 400);
  const system = String(body.system || '');
  const temperature = typeof body.temperature === 'number' ? body.temperature : undefined;

  if (provider === 'google-ai') {
    const response = await googleGenerate(key, model, {
      systemInstruction: { parts: [{ text: system }] },
      contents: body.messages.map((m: any) => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: String(m.content) }] })),
      generationConfig: {
        temperature,
        maxOutputTokens: 16384,
        ...(body.json ? { responseMimeType: 'application/json', responseSchema: body.schema } : {})
      }
    });
    if (!response.ok) return upstreamError(response);
    const data = await response.json();
    const text = (data.candidates?.[0]?.content?.parts || []).filter((p: any) => !p.thought).map((p: any) => p.text || '').join('');
    return reply({ text });
  }

  const base = provider === 'groq' ? 'https://api.groq.com/openai/v1' : 'https://openrouter.ai/api/v1';
  const response = await fetch(`${base}/chat/completions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
    body: JSON.stringify({
      model,
      temperature,
      max_tokens: 8192,
      messages: [{ role: 'system', content: system }, ...body.messages.map((m: any) => ({ role: m.role === 'assistant' ? 'assistant' : 'user', content: String(m.content) }))]
    })
  });
  if (!response.ok) return upstreamError(response);
  const data = await response.json();
  return reply({ text: data.choices?.[0]?.message?.content || '' });
});

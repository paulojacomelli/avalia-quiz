// Cliente único de IA: escolhe o modelo sozinho e fala com o provedor
// (chave própria) ou com a função `quiz-proxy` (código de acesso / PRO).
import { GoogleGenAI, Modality } from '@google/genai';

export type ByokProvider = 'google-ai' | 'groq' | 'openrouter' | 'openai' | 'claude';

const ACCESS_PREFIX = 'access:';

/** Credencial gerenciada: a chave real fica no servidor. */
export const isManagedCredential = (credential: string): boolean =>
  credential.startsWith(ACCESS_PREFIX) || credential.startsWith('pro_') || credential === 'SYSTEM_KEY';

export const toAccessCredential = (code: string): string => `${ACCESS_PREFIX}${code.trim()}`;

export const detectProviderFromKey = (key: string): ByokProvider | null => {
  const k = key.trim();
  if (k.startsWith('AIza') || k.startsWith('AQ.')) return 'google-ai';
  if (k.startsWith('gsk_')) return 'groq';
  if (k.startsWith('sk-or-')) return 'openrouter';
  if (k.startsWith('sk-ant-')) return 'claude';
  if (k.startsWith('sk-')) return 'openai';
  return null;
};

export class AiError extends Error {
  status?: number;
  /** Erro que não melhora trocando de modelo. */
  fatal: boolean;

  constructor(message: string, status?: number, fatal?: boolean) {
    super(message);
    this.name = 'AiError';
    this.status = status;
    this.fatal = fatal ?? (status === 401 || status === 403 || /api[ _]key not valid|api_key_invalid/i.test(message));
  }
}

export const toAiError = (error: any): AiError => {
  if (error instanceof AiError) return error;
  const message = String(error?.message || error);
  const status = typeof error?.status === 'number'
    ? error.status
    : Number(message.match(/\b(400|401|402|403|404|429|500|502|503|504)\b/)?.[1]) || undefined;
  return new AiError(message, status);
};

// ─── Servidor (código de acesso / PRO) ──────────────────────────────────────

const callProxy = async <T>(credential: string, body: Record<string, unknown>): Promise<T> => {
  const { supabase } = await import('./supabase');
  const secretCode = credential.startsWith(ACCESS_PREFIX) ? credential.slice(ACCESS_PREFIX.length) : undefined;
  const { data, error } = await supabase.functions.invoke('quiz-proxy', { body: { ...body, secretCode } });
  if (!error) return data as T;

  const response: Response | undefined = (error as any).context;
  const payload = await response?.json?.().catch(() => null);
  if (!payload?.error) {
    throw new AiError('O servidor de acesso está indisponível. Use sua própria chave de API ou tente mais tarde.', response?.status, true);
  }
  throw new AiError(payload.error, response?.status, payload.fatal || undefined);
};

export const validateAccessCode = async (code: string): Promise<void> => {
  await callProxy(toAccessCredential(code), { action: 'validate' });
};

// ─── Descoberta de modelos ──────────────────────────────────────────────────

const OPENAI_COMPATIBLE: Record<string, string> = {
  openai: 'https://api.openai.com/v1',
  deepseek: 'https://api.deepseek.com',
  groq: 'https://api.groq.com/openai/v1',
  openrouter: 'https://openrouter.ai/api/v1'
};

const DEFAULT_MODELS: Record<string, string[]> = {
  'google-ai': ['gemini-flash-latest', 'gemini-flash-lite-latest'],
  groq: ['llama-3.3-70b-versatile', 'openai/gpt-oss-120b', 'llama-3.1-8b-instant'],
  openrouter: ['openrouter/free'],
  openai: ['gpt-4o-mini']
};

const NOT_TEXT = /image|robotics|tts|audio|speech|whisper|guard|orpheus|embed|moderation|rerank|nano-banana|lyria|omni|transcri|antigravity|deep-research|computer-use|live/i;

const httpError = async (response: Response): Promise<AiError> => {
  const text = await response.text().catch(() => '');
  let message = text;
  try { message = JSON.parse(text).error?.message || text; } catch { /* resposta sem JSON */ }
  return new AiError(message || `HTTP ${response.status}`, response.status);
};

const claudeHeaders = (key: string) => ({
  'x-api-key': key,
  'anthropic-version': '2023-06-01',
  'anthropic-dangerous-direct-browser-access': 'true'
});

const listGoogleModels = async (key: string): Promise<string[]> => {
  const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models?pageSize=1000&key=${encodeURIComponent(key)}`);
  if (!response.ok) throw await httpError(response);
  const data = await response.json();
  return (data.models || [])
    .filter((m: any) => m.supportedGenerationMethods?.includes('generateContent'))
    .map((m: any) => String(m.name).replace(/^models\//, ''));
};

/** Todos os modelos que a credencial enxerga (inclui os de voz no Google). */
const listModels = async (credential: string, provider: string): Promise<string[]> => {
  if (isManagedCredential(credential)) {
    return (await callProxy<{ models: string[] }>(credential, { action: 'models', provider })).models;
  }
  if (provider === 'google-ai' || provider === 'vertex') return listGoogleModels(credential);
  if (provider === 'claude') {
    const response = await fetch('https://api.anthropic.com/v1/models?limit=100', { headers: claudeHeaders(credential) });
    if (!response.ok) throw await httpError(response);
    return ((await response.json()).data || []).map((m: any) => String(m.id));
  }
  const base = OPENAI_COMPATIBLE[provider];
  if (!base) return [];
  const response = await fetch(`${base}/models`, { headers: { Authorization: `Bearer ${credential}` } });
  if (!response.ok) throw await httpError(response);
  return ((await response.json()).data || []).map((m: any) => String(m.id));
};

/** Confere a chave sem gastar cota de geração. */
export const checkApiKey = async (key: string, provider: ByokProvider): Promise<void> => {
  if (provider === 'openrouter') {
    // A lista de modelos do OpenRouter é pública, então não serve para validar.
    const response = await fetch('https://openrouter.ai/api/v1/key', { headers: { Authorization: `Bearer ${key}` } });
    if (!response.ok) throw await httpError(response);
    return;
  }
  await listModels(key, provider);
};

// ─── Escolha e troca automática de modelo ───────────────────────────────────

const lastModelKey = (provider: string, kind: string) => `avalia_last_model:${kind}:${provider}`;
const readLastModel = (provider: string, kind: string): string =>
  typeof localStorage === 'undefined' ? '' : localStorage.getItem(lastModelKey(provider, kind)) || '';
const saveLastModel = (provider: string, kind: string, model: string) => {
  if (typeof localStorage !== 'undefined') localStorage.setItem(lastModelKey(provider, kind), model);
};

/**
 * Ordem: último que funcionou, preferidos do admin, padrões, demais descobertos.
 * Quando o provedor informa a lista, nomes que não existem nela são ignorados.
 */
export const rankModels = (provider: string, discovered: string[], preferred: string[] = [], last = ''): string[] => {
  const usable = discovered.filter(id => !NOT_TEXT.test(id));
  const others = usable.filter(id => {
    if (provider === 'google-ai') return id.startsWith('gemini') && id.includes('flash');
    if (provider === 'openrouter') return id.endsWith(':free'); // nunca escolhe modelo pago sozinho
    if (provider === 'openai') return /^(gpt|o\d)/.test(id) && !/realtime|instruct|search|codex|-pro/.test(id);
    return true;
  });
  // Nos provedores pagos, os modelos mais baratos vêm primeiro.
  const cheap = provider === 'openai' ? /mini|nano/ : provider === 'claude' ? /haiku|sonnet/ : null;
  if (cheap) others.sort((a, b) => Number(cheap.test(b)) - Number(cheap.test(a)));
  const wanted = [last, ...preferred, ...(DEFAULT_MODELS[provider] || [])]
    .filter(id => id && (usable.length === 0 || usable.includes(id) || id === 'openrouter/free'));
  return Array.from(new Set([...wanted, ...others]));
};

const withTimeout = <T>(promise: Promise<T>, ms: number, model: string): Promise<T> => {
  let timer: ReturnType<typeof setTimeout>;
  return Promise.race([
    promise,
    new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new AiError(`Tempo limite atingido no modelo ${model}.`, 504)), ms);
    })
  ]).finally(() => clearTimeout(timer));
};

export interface FallbackOptions {
  preferred?: string[];
  maxAttempts?: number;
  timeoutMs?: number;
}

const tryModels = async <T>(
  provider: string,
  kind: 'text' | 'tts',
  models: string[],
  attempt: (model: string) => Promise<T>,
  { maxAttempts = 4, timeoutMs = 30000 }: FallbackOptions
): Promise<T> => {
  let lastError = new AiError('Nenhum modelo disponível para esta chave.');
  for (const model of models.slice(0, maxAttempts)) {
    try {
      const result = await withTimeout(attempt(model), timeoutMs, model);
      saveLastModel(provider, kind, model);
      return result;
    } catch (error) {
      lastError = toAiError(error);
      if (lastError.fatal) throw lastError;
      console.warn(`[IA] ${provider}/${model} falhou (${lastError.status ?? 'erro'}): ${lastError.message}`);
    }
  }
  throw lastError;
};

export const runWithModelFallback = async <T>(
  credential: string,
  provider: string,
  attempt: (model: string) => Promise<T>,
  options: FallbackOptions = {}
): Promise<T> => {
  let discovered: string[] = [];
  try {
    discovered = await listModels(credential, provider);
  } catch (error) {
    const aiError = toAiError(error);
    if (aiError.fatal) throw aiError;
    console.warn(`[IA] Não foi possível listar os modelos de ${provider}:`, aiError.message);
  }
  const models = rankModels(provider, discovered, options.preferred, readLastModel(provider, 'text'));
  return tryModels(provider, 'text', models, attempt, options);
};

// ─── Geração de texto ───────────────────────────────────────────────────────

export interface TextRequest {
  system: string;
  messages: { role: 'user' | 'assistant'; content: string }[];
  temperature?: number;
  json?: boolean;
  /** Esquema de resposta (só o Google usa). */
  schema?: unknown;
  appName?: string;
}

export interface TextResult {
  text: string;
  usage?: { promptTokens?: number; completionTokens?: number; totalTokens?: number };
}

export const generateText = async (credential: string, provider: string, model: string, request: TextRequest): Promise<TextResult> => {
  const { system, messages, temperature, json, schema, appName } = request;
  let result: TextResult;

  if (isManagedCredential(credential)) {
    result = await callProxy<TextResult>(credential, { action: 'generate', provider, model, system, messages, temperature, json, schema });
  } else if (provider === 'google-ai' || provider === 'vertex') {
    const response = await new GoogleGenAI({ apiKey: credential }).models.generateContent({
      model,
      contents: messages.map(m => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.content }] })),
      config: {
        systemInstruction: system,
        temperature,
        ...(json ? { responseMimeType: 'application/json', responseSchema: schema as any } : {}),
        // A linha 2.5 pensa por padrão, o que estoura o tempo na geração de JSON.
        ...(model.includes('2.5') ? { thinkingConfig: { thinkingBudget: 0 } } : {})
      }
    });
    result = {
      text: response.text || '',
      usage: {
        promptTokens: response.usageMetadata?.promptTokenCount,
        completionTokens: response.usageMetadata?.candidatesTokenCount,
        totalTokens: response.usageMetadata?.totalTokenCount
      }
    };
  } else if (provider === 'claude') {
    const response = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...claudeHeaders(credential) },
      body: JSON.stringify({ model, system, messages, max_tokens: 4096 })
    });
    if (!response.ok) throw await httpError(response);
    result = { text: (await response.json()).content?.[0]?.text || '' };
  } else {
    const base = OPENAI_COMPATIBLE[provider];
    if (!base) throw new AiError(`Provedor de IA desconhecido: '${provider}'.`, undefined, true);
    const headers: Record<string, string> = { 'Content-Type': 'application/json', Authorization: `Bearer ${credential}` };
    if (provider === 'openrouter' && appName) headers['X-Title'] = appName;
    const payload: Record<string, unknown> = {
      model,
      temperature,
      messages: [{ role: 'system', content: system }, ...messages],
      ...(json ? { response_format: { type: 'json_object' } } : {})
    };
    const send = () => fetch(`${base}/chat/completions`, { method: 'POST', headers, body: JSON.stringify(payload) });
    let response = await send();
    // Vários modelos recusam response_format; tenta uma vez sem ele.
    if (response.status === 400 && json) {
      delete payload.response_format;
      response = await send();
    }
    if (!response.ok) throw await httpError(response);
    const data = await response.json();
    result = {
      text: data.choices?.[0]?.message?.content || '',
      usage: {
        promptTokens: data.usage?.prompt_tokens,
        completionTokens: data.usage?.completion_tokens,
        totalTokens: data.usage?.total_tokens
      }
    };
  }

  if (!result.text.trim()) throw new AiError(`O modelo ${model} não retornou conteúdo.`);
  return result;
};

// ─── Voz ────────────────────────────────────────────────────────────────────

/** Narração com o Google, trocando de modelo de voz quando um falha. */
export const synthesizeSpeech = async (credential: string, text: string, voiceName: string): Promise<string> => {
  const discovered = (await listModels(credential, 'google-ai')).filter(id => id.includes('tts'));
  const last = readLastModel('google-ai', 'tts');
  const flashFirst = [...discovered].sort((a, b) => Number(b.includes('flash')) - Number(a.includes('flash')));
  const models = Array.from(new Set([...(discovered.includes(last) ? [last] : []), ...flashFirst]));

  return tryModels('google-ai', 'tts', models, async (model) => {
    let audio: string | undefined;
    if (isManagedCredential(credential)) {
      audio = (await callProxy<{ audio?: string }>(credential, { action: 'speech', model, text, voiceName })).audio;
    } else {
      const response = await new GoogleGenAI({ apiKey: credential }).models.generateContent({
        model,
        contents: [{ role: 'user', parts: [{ text }] }],
        config: {
          responseModalities: [Modality.AUDIO],
          speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName } } }
        }
      });
      audio = (response as any).data;
    }
    if (!audio) throw new AiError(`O modelo ${model} não devolveu áudio.`);
    return audio;
  }, { maxAttempts: 3 });
};

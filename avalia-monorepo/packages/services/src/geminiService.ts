import { GoogleGenAI, Type, Modality } from "@google/genai";
import { QuizConfig, TopicMode, GeneratedQuiz, QuizQuestion, HintType, QuizFormat, EvaluationResult, TTSConfig, AiProvider, shuffleQuizOptions, shuffleQuestionOptions } from "@avalia/core";
import { getQuestionReadAloudText } from "./tts";
import { PROMPTS } from "@avalia/core";
import { buildQuizPrompt, parseQuizResponse } from "@avalia/ai-prompts";
import { supabase, logTelemetryEvent, getClientId, fetchAiFallbackConfig } from "./supabase";
import { generateText, runWithModelFallback, synthesizeSpeech, toAiError } from "./aiClient";

export const COMPATIBILITY_CONTRACT_VERSION = 'v1';

export type ModelCompatibilityState = 'compatible' | 'incompatible' | 'untested';

/**
 * Le o status de compatibilidade armazenado no localStorage para um par provider + model.
 * Retorna:
 * - 'Incompatível' se foi comprovadamente incompatível com o contrato estruturado
 * - '' (string vazia) se foi testado com sucesso (compatível)
 * - 'Não testado' se nunca foi testado
 */
export const getStoredModelCompatibility = (provider: string, model: string): { state: ModelCompatibilityState; statusTag: string } => {
  if (typeof localStorage === 'undefined' || !provider || !model) {
    return { state: 'untested', statusTag: 'Não testado' };
  }

  const cleanModel = model.replace(/^models\//, '');
  const cleanProvider = provider.includes('google') ? 'google-ai' : provider;
  const storageKey = `avalia_compat:${COMPATIBILITY_CONTRACT_VERSION}:${cleanProvider}:${cleanModel}`;
  const stored = localStorage.getItem(storageKey);

  if (stored === 'incompatible') {
    return { state: 'incompatible', statusTag: 'Incompatível' };
  }
  if (stored === 'compatible') {
    return { state: 'compatible', statusTag: '' };
  }

  return { state: 'untested', statusTag: 'Não testado' };
};

/**
 * Grava a compatibilidade confirmada no localStorage e Firestore para disponibilidade imediata e multiplataforma.
 */
export const recordModelCompatibilityStatus = (provider: string, model: string, status: 'compatible' | 'incompatible'): void => {
  if (!provider || !model) return;

  const cleanModel = model.replace(/^models\//, '');
  const cleanProvider = provider.includes('google') ? 'google-ai' : provider;
  
  if (typeof localStorage !== 'undefined') {
    const storageKey = `avalia_compat:${COMPATIBILITY_CONTRACT_VERSION}:${cleanProvider}:${cleanModel}`;
    localStorage.setItem(storageKey, status);
  }

  // Persiste no Supabase para refletir entre todos os modos e dispositivos
  const docId = `${cleanProvider}_${cleanModel}_v1`;
  try {
    supabase.from('model_compatibility').upsert({
      id: docId,
      provider: cleanProvider,
      model: cleanModel,
      contract_version: COMPATIBILITY_CONTRACT_VERSION,
      status,
      reason_code: null,
      updated_at: new Date().toISOString()
    }).then(() => {}).catch(() => {});
  } catch { }
};

/**
 * Remove prefixos de provedores ou caminhos legados ('google-ai/', 'models/', etc.)
 * para que o SDK oficial do Google (@google/genai) receba estritamente o identificador nativo do modelo.
 */
export const sanitizeGoogleModelName = (modelName: string): string => {
  if (!modelName) return '';
  return modelName
    .trim()
    .replace(/^(google-ai|vertex|openrouter|claude|openai)\//i, '')
    .replace(/^models\//i, '');
};

/**
 * Extrai o status HTTP real ou código de erro a partir de um objeto de erro do provedor de IA.
 * Não utiliza fallbacks arbitrários (como 429) para evitar falsos alarmes de limite de requisições.
 */
export const extractErrorStatusCode = (error: any): string | number => {
  if (!error) return 'ERROR';
  if (typeof error.status === 'number' || (typeof error.status === 'string' && /^\d{3}$/.test(error.status))) {
    return error.status;
  }
  if (typeof error.code === 'number' || (typeof error.code === 'string' && /^\d{3}$/.test(error.code))) {
    return error.code;
  }
  const str = String(error.message || error);
  const match = str.match(/\b(400|401|402|403|404|429|500|502|503|504)\b/);
  if (match) return match[1];
  if (str.toLowerCase().includes('resource_exhausted') || str.toLowerCase().includes('quota exceeded')) return '429';
  if (str.toLowerCase().includes('permission_denied') || str.toLowerCase().includes('unauthorized') || str.toLowerCase().includes('api_key_invalid')) return '401';
  return 'ERROR';
};

/**
 * Formata mensagens de erro HTTP cruas da API em texto amigável em Português sem mascarar o motivo técnico real.
 */
const parseApiErrorMessage = (errorText: string, status: number | string): string => {
  let cleanMsg = errorText;
  try {
    const parsed = typeof errorText === 'string' ? JSON.parse(errorText) : errorText;
    cleanMsg = parsed?.error?.message || parsed?.message || parsed?.error || errorText;
    if (typeof cleanMsg === 'object') {
      cleanMsg = JSON.stringify(cleanMsg);
    }
  } catch {
    // mantém a string original se não for JSON
  }

  const lowerMsg = String(cleanMsg).toLowerCase();
  const lowerFullStr = String(errorText).toLowerCase();

  // Tratamento amigável para modelo não encontrado / não suportado (HTTP 404)
  if (status === 404 || status === '404' || lowerMsg.includes('not found') || lowerMsg.includes('is not found') || lowerFullStr.includes('404')) {
    const modelMatch = String(errorText).match(/'([^']+)'|models\/([a-zA-Z0-9.\-_]+)/);
    const modelName = modelMatch ? (modelMatch[1] || modelMatch[2]) : '';
    return modelName 
      ? `O modelo de IA "${modelName}" não está disponível ou foi descontinuado pelo provedor. Tente novamente.`
      : `Modelo de IA não encontrado no provedor (404): ${cleanMsg}`;
  }

  const isExplicit429 = status === 429 || status === '429';
  const hasQuotaKeyword = lowerMsg.includes('quota exceeded') || lowerMsg.includes('resource_exhausted') || lowerMsg.includes('rate_limit') || lowerMsg.includes('free_tier_requests');

  if (isExplicit429 || hasQuotaKeyword) {
    return `Limite de requisições ou cota atingida no provedor (429): ${cleanMsg}`;
  }
  if (lowerMsg.includes('no :free endpoints') || lowerMsg.includes('no free endpoints') || lowerMsg.includes('no endpoints available')) {
    return 'Servidores gratuitos do OpenRouter temporariamente sem capacidade. Tente novamente em alguns segundos ou escolha outro provedor.';
  }
  if (status === 402 || status === '402' || lowerMsg.includes('insufficient balance') || lowerMsg.includes('insufficient_balance') || lowerMsg.includes('credit balance is too low') || lowerMsg.includes('purchase credits')) {
    return `Saldo insuficiente na conta da API (402): ${cleanMsg}`;
  }
  if (status === 403 || status === 401 || status === '403' || status === '401' || lowerMsg.includes('invalid api key') || lowerMsg.includes('api key not valid')) {
    return `Chave de API inválida ou sem permissão (${status}): ${cleanMsg}`;
  }
  if ((typeof status === 'number' && status >= 500) || Number(status) >= 500) {
    return `Falha temporária no servidor de IA (HTTP ${status}): ${cleanMsg}`;
  }

  // Remove formatação JSON / HTTP bruta da mensagem se restou
  const sanitized = String(cleanMsg)
    .replace(/^Falha ao validar modelo preconfigurado no Firestore '[^']+':\s*/, '')
    .replace(/HTTP \d+\.?\s*/g, '')
    .replace(/\{"error":\s*\{.*\}\}/g, '')
    .trim();

  return sanitized.length > 5 ? sanitized : `Erro na comunicação com IA (${status}): ${errorText}`;
};

/**
 * Registra o evento de erro de API na telemetria do Firestore e localStorage.
 */
const logApiErrorToTelemetry = (provider: string, status: number | string, message: string, appName: string) => {
  try {
    logTelemetryEvent({
      eventType: 'error',
      errorCode: String(status),
      errorMessage: message,
      aiModel: provider,
      appName
    });
  } catch (e) {
    console.warn("Falha ao gravar erro na telemetria:", e);
  }
};

/**
 * Helper para obter a instância do SDK configurada para o provedor correto.
 */
const getSDKInstance = (apiKey: string) => {
  return new GoogleGenAI({ apiKey });
};

const getFetchHeaders = (apiKey: string, provider: AiProvider, appName?: string) => {
  if (provider === 'claude') {
    return {
      "Content-Type": "application/json",
      "x-api-key": apiKey,
      "anthropic-version": "2023-06-01",
      "anthropic-dangerous-direct-browser-access": "true"
    };
  }
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    "Authorization": `Bearer ${apiKey}`
  };
  if (provider === 'openrouter' && appName) {
    headers["X-Title"] = appName;
  }
  return headers;
};

/**
 * Busca dinamicamente os modelos disponíveis na API do Claude (GET /v1/models)
 */
export const fetchClaudeModels = async (apiKey: string): Promise<{ value: string; label: string; status?: string; isBlocked?: boolean; isDefault?: boolean }[]> => {
  if (!apiKey || !apiKey.trim()) return [];
  try {
    const res = await fetch("https://api.anthropic.com/v1/models", {
      method: "GET",
      headers: {
        "x-api-key": apiKey.trim(),
        "anthropic-version": "2023-06-01",
        "anthropic-dangerous-direct-browser-access": "true"
      }
    });
    if (!res.ok) return [];
    const data = await res.json();
    if (data && Array.isArray(data.data)) {
      const models = data.data.map((m: any) => ({
        value: m.id,
        label: m.display_name || m.id
      }));

      return models.sort((a: any, b: any) => {
        const extractVersion = (str: string): number => {
          const match = str.match(/(\d+(?:\.\d+)?)/);
          return match ? parseFloat(match[1]) : 0;
        };

        const verA = extractVersion(a.label || a.value);
        const verB = extractVersion(b.label || b.value);

        if (verB !== verA) {
          return verB - verA;
        }

        const getFamilyRank = (str: string): number => {
          const s = str.toLowerCase();
          if (s.includes('fable')) return 4;
          if (s.includes('sonnet')) return 3;
          if (s.includes('opus')) return 2;
          if (s.includes('haiku')) return 1;
          return 0;
        };

        const rankA = getFamilyRank(a.label || a.value);
        const rankB = getFamilyRank(b.label || b.value);

        if (rankB !== rankA) {
          return rankB - rankA;
        }

        return b.label.localeCompare(a.label, undefined, { numeric: true, sensitivity: 'base' });
      });
    }
  } catch (e) {
    console.warn("Erro ao buscar modelos dinâmicos do Claude:", e);
  }
  return [];
};

/**
 * Busca dinamicamente os modelos disponíveis em tempo real para qualquer provedor suportado.
 */
export const fetchDynamicModels = async (
  provider: AiProvider, 
  apiKey: string, 
  target: 'text' | 'tts' = 'text'
): Promise<{ value: string; label: string; status?: string; isBlocked?: boolean; isDefault?: boolean }[]> => {
  if (!apiKey || !apiKey.trim()) return [];
  const key = apiKey.trim();

  try {
    if (provider === 'claude') {
      if (target === 'tts') return [];
      return await fetchClaudeModels(key);
    }

    if (provider === 'google-ai' || provider === 'vertex') {
      const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models?pageSize=1000&key=${key}`);
      if (!res.ok) return [];
      const data = await res.json();
      if (data && Array.isArray(data.models)) {
        let defaultModel = '';
        const compatMap = new Map<string, { status: string; reasonCode?: string }>();
        let textExcludedPatterns: string[] = [];
        try {
          const { data: configRow } = await supabase.from('settings').select('config').eq('id', 'auth_config').maybeSingle();
          if (configRow?.config) {
            const cfg = configRow.config;
            defaultModel = target === 'tts' 
              ? (cfg.admin_tts_model || cfg.admin_model_google_ai || '')
              : (cfg.admin_model_google_ai || '');
          }

          const { data: compatRows } = await supabase.from('model_compatibility').select('model, status, reason_code').eq('contract_version', 'v1');
          if (compatRows && Array.isArray(compatRows)) {
            compatRows.forEach((d: any) => {
              if (d.model && d.status) {
                const targetModel = String(d.model).replace(/^models\//, '');
                compatMap.set(targetModel, { status: d.status, reasonCode: d.reason_code });
              }
            });
          }

          const { data: exclusionsRow } = await supabase.from('settings').select('config').eq('id', 'model_exclusions').maybeSingle();
          if (exclusionsRow?.config) {
            const exclusionsData = exclusionsRow.config;
            if (Array.isArray(exclusionsData.text_excluded_patterns)) {
              textExcludedPatterns = exclusionsData.text_excluded_patterns.map((p: any) => String(p).toLowerCase());
            }
          }
        } catch (err) {
          console.error("[fetchDynamicModels] Erro ao buscar configurações do Supabase:", err);
        }

        const TTS_PATTERNS = ['tts', 'audio', 'speech'];

        const models = data.models
          .filter((m: any) => {
            if (!m.name) return false;
            const nameLower = m.name.toLowerCase();
            const isTts = TTS_PATTERNS.some(p => nameLower.includes(p));
            // Voz exige geração de conteúdo: modelos de conversa ao vivo não servem.
            if (target === 'tts') return nameLower.includes('tts') && m.supportedGenerationMethods?.includes('generateContent');
            
            const isNonText = isTts || textExcludedPatterns.some(p => nameLower.includes(p));

            if (isNonText) return false;
            return m.supportedGenerationMethods?.includes('generateContent');
          })
          .map((m: any) => {
            const cleanId = m.name.replace(/^models\//, '');
            const isConfiguredDefault = defaultModel && cleanId === defaultModel;
            const firestoreCompat = compatMap.get(cleanId);
            const localCompat = getStoredModelCompatibility(provider, cleanId);
            const isShutdown = firestoreCompat?.reasonCode === 'DEPRECATED_SHUTDOWN';
            
            const isCompatible = firestoreCompat?.status === 'compatible' || localCompat.state === 'compatible';
            const isIncompatible = isShutdown || firestoreCompat?.status === 'incompatible' || localCompat.state === 'incompatible';
            const isBlocked = isIncompatible;

            let displayStatus = 'Não testado';
            if (isConfiguredDefault) {
              displayStatus = isShutdown ? 'Padrão · Shutdown' : (isBlocked ? 'Padrão · Incompatível' : 'Padrão');
            } else if (isShutdown) {
              displayStatus = 'Shutdown';
            } else if (isCompatible) {
              displayStatus = ''; // Sem tag para testados e compativeis
            } else if (isIncompatible) {
              displayStatus = 'Incompatível';
            }

            const rank = isConfiguredDefault ? 0 : (isCompatible ? 1 : (isShutdown || isIncompatible ? 3 : 2));
            return {
              value: cleanId,
              label: m.displayName ? `${m.displayName} (${cleanId})` : cleanId,
              status: displayStatus || undefined,
              isBlocked,
              isDefault: isConfiguredDefault,
              rank
            };
          });

        return models.sort((a: any, b: any) => {
          if (a.rank !== b.rank) return a.rank - b.rank;
          return b.label.localeCompare(a.label, undefined, { numeric: true, sensitivity: 'base' });
        });
      }
    }

    if (provider === 'openai' || provider === 'deepseek' || provider === 'groq' || provider === 'openrouter') {
      const url = provider === 'openai'
        ? "https://api.openai.com/v1/models"
        : provider === 'deepseek'
          ? "https://api.deepseek.com/models"
          : provider === 'groq'
            ? "https://api.groq.com/openai/v1/models"
            : "https://openrouter.ai/api/v1/models";

      const headers = getFetchHeaders(key, provider);
      const res = await fetch(url, { method: "GET", headers });
      if (!res.ok) return [];
      const data = await res.json();
      if (data && Array.isArray(data.data)) {
        let defaultModel = '';
        const compatMap = new Map<string, { status: string; reasonCode?: string }>();
        try {
          const { data: configRow } = await supabase.from('settings').select('config').eq('id', 'auth_config').maybeSingle();
          if (configRow?.config) {
            const confData = configRow.config;
            const slug = provider === 'openai' ? 'openai' : provider;
            defaultModel = confData[`admin_model_${slug}`] || '';
          }

          const { data: compatRows } = await supabase.from('model_compatibility').select('model, status, reason_code').eq('contract_version', 'v1');
          if (compatRows && Array.isArray(compatRows)) {
            compatRows.forEach((d: any) => {
              if (d.model && d.status) {
                const targetModel = String(d.model).replace(/^models\//, '');
                compatMap.set(targetModel, { status: d.status, reasonCode: d.reason_code });
              }
            });
          }
        } catch { }

        const models = data.data
          .filter((m: any) => {
            if (!m.id) return false;
            const idLower = m.id.toLowerCase();
            const isTts = idLower.includes('tts') || idLower.includes('audio') || idLower.includes('realtime') || idLower.includes('whisper') || idLower.includes('speech');
            if (target === 'tts') return isTts;
            if (isTts) return false;

            const isNonText = idLower.includes('dall-e') || 
              idLower.includes('image') || 
              idLower.includes('embed') || 
              idLower.includes('moderation') || 
              idLower.includes('transcription') || 
              idLower.includes('rerank');

            if (isNonText) return false;

            if (provider === 'openai') {
              return idLower.startsWith('gpt') || idLower.startsWith('o1') || idLower.startsWith('o3');
            }
            return true;
          })
          .map((m: any) => {
            const cleanId = m.id;
            const isConfiguredDefault = defaultModel && cleanId === defaultModel;
            const firestoreCompat = compatMap.get(cleanId);
            const localCompat = getStoredModelCompatibility(provider, cleanId);
            
            const isCompatible = firestoreCompat?.status === 'compatible' || localCompat.state === 'compatible';
            const isIncompatible = firestoreCompat?.status === 'incompatible' || localCompat.state === 'incompatible';
            const isBlocked = isIncompatible;

            let displayStatus = 'Não testado';
            if (isConfiguredDefault) {
              displayStatus = isBlocked ? 'Padrão · Incompatível' : 'Padrão';
            } else if (isCompatible) {
              displayStatus = ''; // Sem tag para testados e compativeis
            } else if (isIncompatible) {
              displayStatus = 'Incompatível';
            }

            const rank = isConfiguredDefault ? 0 : (isCompatible ? 1 : (isIncompatible ? 3 : 2));
            let label = m.name || m.id;
            
            if (provider === 'openrouter') {
              const promptVal = m.pricing ? parseFloat(m.pricing.prompt || '0') : 0;
              const completionVal = m.pricing ? parseFloat(m.pricing.completion || '0') : 0;
              const isFree = (m.id && m.id.endsWith(':free')) || (promptVal === 0 && completionVal === 0);
              if (!displayStatus || displayStatus === 'Não testado') {
                if (isFree) displayStatus = 'Grátis';
              }
            }

            return {
              value: cleanId,
              label,
              status: displayStatus || undefined,
              isBlocked,
              isDefault: isConfiguredDefault,
              rank
            };
          });

        return models.sort((a: any, b: any) => {
          if (a.rank !== b.rank) return a.rank - b.rank;
          return a.label.localeCompare(b.label, undefined, { numeric: true, sensitivity: 'base' });
        });
      }
    }
  } catch (e) {
    console.warn(`Erro ao buscar modelos dinâmicos do ${provider} (${target}):`, e);
  }
  return [];
};

/**
 * Retorna o label composto "provider/modelo" para fins de telemetria.
 * Exemplo: "groq/llama-3.3-70b-versatile", "openrouter/google/gemini-2.5-flash"
 */
export const resolveAiModelLabel = (provider: string, specificModel: string): string => {
  if (!provider) {
    throw new Error("Provedor de IA não informado.");
  }
  if (!specificModel) {
    throw new Error("Modelo de IA não informado.");
  }
  
  if (specificModel.startsWith(`${provider}/`)) {
    return specificModel;
  }
  
  return `${provider}/${specificModel}`;
};

const cleanJson = (text: string): string => {
  if (!text) return "";
  return text.replace(/```json\n?|\n?```/g, '').replace(/```\n?|\n?```/g, '').trim();
};

const getSystemInstruction = (librasEnabled?: boolean, customPrompt?: string) => `
${customPrompt || "Você é um assistente criador de quizzes educacionais. Siga estritamente as regras de formato."}

${librasEnabled ? glosaInstructions : ""}
`;

const glosaInstructions = `
6. TRADUÇÃO NEURAL PARA LIBRAS...
`;

const getTopicPrompt = (config: QuizConfig) => {
  if (config.mode === TopicMode.OTHER) {
    return `Tema Livre Obrigatório: "${config.specificTopic}".`;
  }
  return `Área: ${config.mode}. Subtema Específico: ${config.subTopic || 'Geral'}.`;
};

const getFormatInstruction = (config: QuizConfig) => {
  if (config.quizFormat === QuizFormat.TRUE_FALSE) return `FORMATO: VERDADEIRO OU FALSO. options: ["Verdadeiro", "Falso"]. IMPORTANTE: Distribua as respostas equilibradamente entre afirmativas verdadeiras (indiceRespostaCorreta: 0) e falsas (indiceRespostaCorreta: 1), aproximando de 50% para cada.`;
  if (config.quizFormat === QuizFormat.OPEN_ENDED) return `FORMATO: RESPOSTA LIVRE. options: []. correctAnswerIndex: -1. Preencha correctAnswerText.`;
  return `FORMATO: MÚLTIPLA ESCOLHA. 4 alternativas.`;
};

const validateApiKeyCore = async (apiKey: string, provider: AiProvider, model: string): Promise<boolean> => {
  if (!apiKey) return false;
  if (!model) throw new Error(`Modelo de IA para o provedor '${provider}' não foi fornecido.`);

  if (provider === 'openai' || provider === 'deepseek' || provider === 'groq' || provider === 'openrouter') {
    const apiUrl = provider === 'openai'
      ? "https://api.openai.com/v1/chat/completions"
      : provider === 'deepseek'
        ? "https://api.deepseek.com/chat/completions"
        : provider === 'groq'
          ? "https://api.groq.com/openai/v1/chat/completions"
          : "https://openrouter.ai/api/v1/chat/completions";
    const displayName = provider === 'openai' ? "OpenAI" : provider === 'deepseek' ? "DeepSeek" : provider === 'groq' ? "Groq" : "OpenRouter";

    try {
      const response = await fetch(apiUrl, {
        method: "POST",
        headers: getFetchHeaders(apiKey, provider),
        body: JSON.stringify({
          model: model,
          messages: [
            { role: "user", content: "Reply 'OK'." }
          ],
          max_tokens: 5
        })
      });

      if (!response.ok) {
        const errorText = await response.text();
        console.error(`${displayName} validation failed:`, response.status, errorText);

        let apiMessage = "";
        try {
          const errObj = JSON.parse(errorText);
          apiMessage = errObj.error?.message || errObj.message || "";
        } catch (e) { }

        const friendlyMsg = parseApiErrorMessage(errorText, response.status);
        throw new Error(friendlyMsg);
      }

      const data = await response.json();
      return !!data.choices?.[0]?.message?.content;
    } catch (error: any) {
      console.error(`${displayName} Validation Error:`, error);
      if (error.message && (error.message.includes("Failed to fetch") || error.message.includes("fetch"))) {
        throw new Error(`Erro de conexão com o ${displayName}. Pode ser devido a restrições de CORS no navegador ou falta de internet.`);
      }
      throw error;
    }
  }

  if (provider === 'claude') {
    try {
      const response = await fetch("https://api.anthropic.com/v1/messages", {
        method: "POST",
        headers: getFetchHeaders(apiKey, provider),
        body: JSON.stringify({
          model: model,
          messages: [{ role: "user", content: "Reply 'OK'." }],
          max_tokens: 5
        })
      });

      if (!response.ok) {
        const errorText = await response.text();
        console.error("Claude validation failed:", response.status, errorText);
        let apiMessage = "";
        try {
          const errObj = JSON.parse(errorText);
          apiMessage = errObj.error?.message || errObj.message || "";
        } catch (e) { }

        const friendlyMsg = parseApiErrorMessage(errorText, response.status);
        throw new Error(friendlyMsg);
      }

      const data = await response.json();
      return !!(data.content && data.content[0]?.text);
    } catch (error: any) {
      console.error("Claude Validation Error:", error);
      if (error.message && (error.message.includes("Failed to fetch") || error.message.includes("fetch"))) {
        throw new Error("Erro de conexão com o Claude (Anthropic). Pode ser devido a restrições de CORS no navegador ou falta de internet.");
      }
      throw error;
    }
  }

  if (provider === 'google-ai' || provider === 'vertex') {
    try {
      const genAI = getSDKInstance(apiKey);
      const cleanModel = sanitizeGoogleModelName(model);
      const result = await genAI.models.generateContent({
        model: cleanModel,
        contents: [{ role: "user", parts: [{ text: "Reply 'OK'." }] }]
      });
      
      if (result.text) {
        const docId = `${provider}_${cleanModel}_v1`;
        try {
          supabase.from('model_compatibility').upsert({
            id: docId,
            provider,
            model: cleanModel,
            contract_version: "v1",
            status: "compatible",
            reason_code: null,
            updated_at: new Date().toISOString()
          }).then(() => {}).catch(() => {});
        } catch { }
      }

      return !!result.text;
    } catch (error: any) {
      console.error("Google AI Validation Error:", error);
      const statusCode = extractErrorStatusCode(error);
      const friendlyMsg = parseApiErrorMessage(error.message || String(error), statusCode);
      throw new Error(friendlyMsg);
    }
  }

  throw new Error(`Provedor de IA desconhecido: '${provider}'.`);
};

/**
 * Valida a chave de API de um provedor de IA e emite evento de telemetria 'model_validation'.
 * A telemetria é fire-and-forget — erros de log não afetam o resultado da validação.
 */
export const validateApiKey = async (apiKey: string, provider: AiProvider, model: string, ttsModel?: string): Promise<boolean> => {
  const startTime = Date.now();
  try {
    const result = await validateApiKeyCore(apiKey, provider, model);

    // Se um modelo de TTS específico for informado, realiza também a validação do modelo de áudio
    if (result && ttsModel && ttsModel.trim()) {
      const cleanTtsModel = ttsModel.trim();
      if (provider === 'google-ai' || provider === 'vertex') {
        const genAI = getSDKInstance(apiKey);
        await genAI.models.generateContent({
          model: cleanTtsModel,
          contents: [{ role: "user", parts: [{ text: "Teste de voz" }] }],
          config: {
            responseModalities: [Modality.AUDIO],
            speechConfig: {
              voiceConfig: { prebuiltVoiceConfig: { voiceName: 'Kore' } }
            }
          }
        });
        recordModelCompatibilityStatus('google-ai', cleanTtsModel, 'compatible');
      } else if (provider === 'openai') {
        const resp = await fetch('https://api.openai.com/v1/audio/speech', {
          method: 'POST',
          headers: getFetchHeaders(apiKey, provider),
          body: JSON.stringify({
            model: cleanTtsModel,
            input: "Teste de voz",
            voice: 'coral'
          })
        });
        if (!resp.ok) {
          const errText = await resp.text();
          const friendlyMsg = parseApiErrorMessage(errText, resp.status);
          throw new Error(`Validação do modelo TTS (${cleanTtsModel}): ${friendlyMsg}`);
        }
        recordModelCompatibilityStatus('openai', cleanTtsModel, 'compatible');
      }
    }

    logTelemetryEvent({
      eventType: 'model_validation',
      appName: 'system',
      aiModel: `${provider}/${model}${ttsModel ? ` (TTS: ${ttsModel})` : ''}`,
      errorCode: '200',
      durationMs: Date.now() - startTime
    }).catch(() => {});
    return result;
  } catch (error: any) {
    logTelemetryEvent({
      eventType: 'model_validation',
      appName: 'system',
      aiModel: `${provider}/${model}${ttsModel ? ` (TTS: ${ttsModel})` : ''}`,
      errorCode: 'error',
      errorMessage: error.message,
      durationMs: Date.now() - startTime
    }).catch(() => {});
    throw error;
  }
};

const QUESTION_PROPERTIES = {
  id: { type: Type.STRING },
  enunciado: { type: Type.STRING },
  opcoes: { type: Type.ARRAY, items: { type: Type.STRING } },
  indiceRespostaCorreta: { type: Type.INTEGER },
  textoRespostaCorreta: { type: Type.STRING },
  referencia: { type: Type.STRING },
  justificativa: { type: Type.STRING },
  glosa: { type: Type.STRING },
  dica: { type: Type.STRING }
};

const QUESTION_SCHEMA = { type: Type.OBJECT, properties: QUESTION_PROPERTIES, required: Object.keys(QUESTION_PROPERTIES) };

const QUIZ_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    titulo: { type: Type.STRING },
    palavrasChave: { type: Type.ARRAY, items: { type: Type.STRING } },
    perguntas: { type: Type.ARRAY, items: QUESTION_SCHEMA }
  },
  required: ["titulo", "palavrasChave", "perguntas"]
};

const assertRequest = (apiKey: string, provider: AiProvider) => {
  if (!apiKey) throw new Error("Chave de API não fornecida.");
  if (!provider) throw new Error("Provedor de IA não informado.");
};

/** Executa a chamada trocando de modelo sozinho e devolve um erro legível. */
const withAutoModel = async <T>(apiKey: string, provider: AiProvider, attempt: (model: string) => Promise<T>): Promise<T> => {
  const config = await fetchAiFallbackConfig();
  try {
    return await runWithModelFallback(apiKey, provider, attempt, {
      preferred: config.preferred_order?.[provider],
      maxAttempts: Math.max(3, config.max_attempts || 0),
      timeoutMs: Math.max(5, config.timeout_seconds || 30) * 1000
    });
  } catch (error) {
    const aiError = toAiError(error);
    if (aiError.fatal && aiError.status !== 401 && aiError.status !== 403) throw aiError;
    throw new Error(parseApiErrorMessage(aiError.message, aiError.status ?? 'ERROR'));
  }
};

export const generateQuizContent = async (apiKey: string, config: QuizConfig, globalExclusions: string[] = [], provider: AiProvider, model: string, appName: string): Promise<GeneratedQuiz> => {
  assertRequest(apiKey, provider);
  if (!appName) throw new Error("Nome do aplicativo não informado.");
  const startTime = Date.now();
  const prompt = buildQuizPrompt(config, globalExclusions);

  try {
    return await withAutoModel(apiKey, provider, async (currentModel) => {
      const result = await generateText(apiKey, provider, currentModel, {
        system: getSystemInstruction(config.librasEnabled, config.systemPrompt) + "\nResponda APENAS em JSON.",
        messages: [{ role: 'user', content: prompt }],
        temperature: config.temperature,
        json: true,
        schema: QUIZ_SCHEMA,
        appName
      });
      const parsed: GeneratedQuiz = parseQuizResponse(result.text);
      logTelemetryEvent({
        eventType: 'quiz_generated',
        errorCode: '200',
        appName,
        title: parsed.title,
        topic: config.mode,
        aiModel: `${provider}/${currentModel}`,
        clientId: getClientId(),
        ...result.usage,
        durationMs: Date.now() - startTime
      });
      return shuffleQuizOptions(parsed, config.quizFormat);
    });
  } catch (error: any) {
    logApiErrorToTelemetry(provider, extractErrorStatusCode(error), error.message, appName);
    throw error;
  }
};

export const generateReplacementQuestion = async (apiKey: string, config: QuizConfig, avoidQuestionText: string, provider: AiProvider, model: string, appName: string): Promise<QuizQuestion> => {
  assertRequest(apiKey, provider);
  const prompt = `Gere uma nova pergunta para o tema: ${getTopicPrompt(config)}. Dificuldade: ${config.difficulty}. NÃO repita esta ideia: "${avoidQuestionText}". ${getFormatInstruction(config)}
Responda com um objeto JSON com os campos: ${Object.keys(QUESTION_PROPERTIES).join(', ')}.`;

  return withAutoModel(apiKey, provider, async (currentModel) => {
    const { text } = await generateText(apiKey, provider, currentModel, {
      system: getSystemInstruction(config.librasEnabled, config.systemPrompt) + "\nResponda APENAS em JSON.",
      messages: [{ role: 'user', content: prompt }],
      temperature: config.temperature,
      json: true,
      schema: QUESTION_SCHEMA,
      appName
    });
    const p = JSON.parse(cleanJson(text));
    if (!p.enunciado) throw new Error("Pergunta de substituição incompleta.");
    return shuffleQuestionOptions({
      id: `sub-${Date.now()}`,
      question: p.enunciado,
      options: p.opcoes || [],
      correctAnswerIndex: p.indiceRespostaCorreta ?? -1,
      correctAnswerText: p.textoRespostaCorreta,
      reference: p.referencia || "",
      explanation: p.justificativa || "",
      glosa: p.glosa || "",
      hint: p.dica || ""
    });
  });
};

const parseEvaluationResult = (rawText: string): EvaluationResult => {
  if (!rawText || !rawText.trim() || rawText.trim() === '{}') {
    throw new Error("IA retornou resposta vazia ou inválida para avaliação.");
  }
  const cleaned = cleanJson(rawText);
  const parsed = JSON.parse(cleaned); // lança SyntaxError se inválido — propagado ao chamador
  const score = typeof parsed.score === 'number'
    ? parsed.score
    : (typeof parsed.pontuacao === 'number' ? parsed.pontuacao : (parsed.isCorrect ? 1.0 : 0.0));
  const isCorrect = typeof parsed.isCorrect === 'boolean'
    ? parsed.isCorrect
    : (score >= 0.6);
  const feedback = parsed.feedback || parsed.comentario || (isCorrect ? 'Resposta aceitável.' : 'Resposta incorreta.');
  return { score, feedback, isCorrect };
};

export const evaluateFreeResponse = async (apiKey: string, question: string, modelAnswer: string, userAnswer: string, provider: AiProvider, model: string): Promise<EvaluationResult> => {
  assertRequest(apiKey, provider);
  const prompt = `Avalie a resposta do jogador. Pergunta: "${question}". Gabarito esperado: "${modelAnswer}". Resposta do jogador: "${userAnswer}".
Responda com um objeto JSON: {"score": número de 0.0 a 1.0, "feedback": "explicação didática", "isCorrect": booleano}.`;

  return withAutoModel(apiKey, provider, async (currentModel) => {
    const { text } = await generateText(apiKey, provider, currentModel, {
      system: getSystemInstruction(false) + "\nResponda APENAS em JSON.",
      messages: [{ role: 'user', content: prompt }],
      temperature: 0.3,
      json: true,
      schema: {
        type: Type.OBJECT,
        properties: { score: { type: Type.NUMBER }, feedback: { type: Type.STRING }, isCorrect: { type: Type.BOOLEAN } },
        required: ["score", "feedback", "isCorrect"]
      }
    });
    return parseEvaluationResult(text);
  });
};

export const askAiAboutQuestion = async (
  apiKey: string,
  question: QuizQuestion,
  userQuery: string,
  provider: AiProvider,
  model: string,
  appName: string = 'Avalia Quiz',
  chatHistory: { role: 'user' | 'assistant' | 'model'; content: string }[] = []
): Promise<string> => {
  assertRequest(apiKey, provider);

  const systemInstruction = `Você é o Mestre do Quiz. O jogador está tirando dúvidas sobre a seguinte questão:
- Pergunta: "${question.question}"
- Opções: ${question.options?.join(', ') || 'N/A'}
- Resposta Correta: "${question.options?.[question.correctAnswerIndex] || question.correctAnswerText || 'N/A'}"
- Explicação: "${question.explanation || 'N/A'}"

Responda às perguntas do usuário mantendo o contexto da conversa anterior, de forma rápida, carismática e instrutiva.`;

  return withAutoModel(apiKey, provider, async (currentModel) => {
    const { text } = await generateText(apiKey, provider, currentModel, {
      system: systemInstruction,
      messages: [
        ...chatHistory.map(msg => ({ role: msg.role === 'user' ? 'user' as const : 'assistant' as const, content: msg.content })),
        { role: 'user' as const, content: userQuery }
      ],
      temperature: 0.7,
      appName
    });
    return text;
  });
};

export const generateSpeech = async (apiKey: string, text: string, config: TTSConfig, provider: AiProvider = 'google-ai'): Promise<string | null> => {
  // A narração por IA só existe no Google.
  if (!apiKey || (provider !== 'google-ai' && provider !== 'vertex')) return null;
  try {
    return await synthesizeSpeech(apiKey, text, config.gender === 'male' ? 'Fenrir' : 'Kore');
  } catch (error) {
    console.warn('[TTS] Nenhum modelo de voz respondeu:', error);
    return null;
  }
};

export const preGenerateQuizAudio = async (apiKey: string, quiz: GeneratedQuiz, ttsConfig: TTSConfig, teamNames: string[] = [], provider: AiProvider = 'google-ai'): Promise<GeneratedQuiz> => {
  if (!apiKey) throw new Error("Chave de API ausente para geração de áudio por IA.");
  const updatedQuestions = [...quiz.questions];
  for (let i = 0; i < updatedQuestions.length; i++) {
    const q = updatedQuestions[i];
    let activeTeamName = teamNames.length > 0 ? teamNames[i % teamNames.length] : "";
    const textToRead = getQuestionReadAloudText(q, activeTeamName);
    
    const audioBase64 = await generateSpeech(apiKey, textToRead, ttsConfig, provider);
    if (!audioBase64) {
      throw new Error(`Falha ao gerar narração de IA para a pergunta ${i + 1}. Verifique a cota da API ou tente novamente.`);
    }
    updatedQuestions[i].audioBase64 = audioBase64;
  }
  return { ...quiz, questions: updatedQuestions };
}


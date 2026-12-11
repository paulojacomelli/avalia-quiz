import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { detectProviderFromKey, isManagedCredential, rankModels, runWithModelFallback, toAccessCredential, AiError } from '../../services/src/aiClient';

const googleList = (...names: string[]) => ({
  ok: true,
  json: async () => ({ models: names.map(n => ({ name: `models/${n}`, supportedGenerationMethods: ['generateContent'] })) })
});

describe('aiClient', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.stubGlobal('fetch', vi.fn(async () => googleList('gemini-flash-latest', 'gemini-flash-lite-latest', 'gemini-x-pro')));
  });
  afterEach(() => vi.unstubAllGlobals());

  it('reconhece o provedor pelo formato da chave', () => {
    expect(detectProviderFromKey('AIzaXXXX')).toBe('google-ai');
    expect(detectProviderFromKey('AQ.XXXX')).toBe('google-ai');
    expect(detectProviderFromKey('gsk_XXXX')).toBe('groq');
    expect(detectProviderFromKey('sk-or-v1-XXXX')).toBe('openrouter');
    expect(detectProviderFromKey('sk-ant-XXXX')).toBe('claude');
    expect(detectProviderFromKey('sk-proj-XXXX')).toBe('openai');
    expect(detectProviderFromKey('outra-coisa')).toBeNull();
  });

  it('não confunde chave própria com acesso gerenciado', () => {
    expect(isManagedCredential('formato-novo-de-chave')).toBe(false);
    expect(isManagedCredential(toAccessCredential('1234'))).toBe(true);
    expect(isManagedCredential('pro_managed_session')).toBe(true);
  });

  it('só escolhe modelos gratuitos no OpenRouter', () => {
    expect(rankModels('openrouter', ['vendor/pago', 'vendor/livre:free'])).toEqual(['openrouter/free', 'vendor/livre:free']);
  });

  it('passa para o próximo modelo e lembra o que funcionou', async () => {
    const tried: string[] = [];
    const attempt = async (model: string) => {
      tried.push(model);
      if (model === 'gemini-flash-latest') throw new AiError('cota', 429);
      return model;
    };
    await expect(runWithModelFallback('AIzaK', 'google-ai', attempt)).resolves.toBe('gemini-flash-lite-latest');
    expect(tried).toEqual(['gemini-flash-latest', 'gemini-flash-lite-latest']);

    tried.length = 0;
    await runWithModelFallback('AIzaK', 'google-ai', attempt);
    expect(tried).toEqual(['gemini-flash-lite-latest']);
  });

  it('para na hora quando a chave é inválida', async () => {
    const attempt = vi.fn(async () => { throw new AiError('API key not valid', 400); });
    await expect(runWithModelFallback('AIzaK', 'google-ai', attempt)).rejects.toThrow('API key not valid');
    expect(attempt).toHaveBeenCalledTimes(1);
  });
});

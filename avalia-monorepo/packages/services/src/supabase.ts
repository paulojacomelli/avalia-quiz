import { createClient, SupabaseClient } from '@supabase/supabase-js';
import { GeneratedQuiz, QuizQuestion, TelemetryLogEntry, UserProfile, AiFallbackConfig, SharedQuizDocument } from '@avalia/core';
import { resolveThemeLabel } from './themeUtils';

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL || 'https://nmddlnucluoskbketmmc.supabase.co';
const supabaseKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY || import.meta.env.VITE_SUPABASE_ANON_KEY || 'sb_publishable_5VmFcRsi5kD8NHM4RAqS9A_Os3Vz5QN';

if (!supabaseUrl || !supabaseKey) {
    console.error('[Supabase] Credenciais ausentes. Verifique VITE_SUPABASE_URL e VITE_SUPABASE_PUBLISHABLE_KEY.');
}

export const supabase: SupabaseClient = createClient(supabaseUrl, supabaseKey);

const QUIZZES_TABLE = 'generated_quizzes';
const TELEMETRY_TABLE = 'telemetry_logs';
const ADMINS_TABLE = 'admins';
const QUIZ_AUDIO_BUCKET = 'quiz-audio';

/**
 * Obtém ou gera um Visitor Client ID único persistido no localStorage
 */
export const getClientId = (): string => {
    if (typeof window === 'undefined' || !window.localStorage) {
        return 'ssr-client';
    }
    try {
        let clientId = localStorage.getItem('avalia_client_id');
        if (!clientId) {
            clientId = typeof crypto !== 'undefined' && crypto.randomUUID
                ? crypto.randomUUID()
                : `client_${Date.now()}_${Math.random().toString(36).substring(2, 11)}`;
            localStorage.setItem('avalia_client_id', clientId);
        }
        return clientId;
    } catch {
        return 'unknown-client';
    }
};

/**
 * Autenticação via Google Provider do Supabase
 */
export const loginWithGoogle = async (): Promise<any> => {
    try {
        const { data, error } = await supabase.auth.signInWithOAuth({
            provider: 'google',
            options: {
                redirectTo: typeof window !== 'undefined' ? window.location.origin : undefined
            }
        });
        if (error) throw error;
        return data;
    } catch (error) {
        console.error('[Supabase:Auth] Erro no login com Google:', error);
        throw error;
    }
};

/**
 * Autenticação via E-mail e Senha no Supabase
 */
export const loginWithEmail = async (email: string, password: string): Promise<any> => {
    try {
        const { data, error } = await supabase.auth.signInWithPassword({
            email: email.trim(),
            password: password.trim()
        });
        if (error) throw error;
        return data;
    } catch (error) {
        console.error('[Supabase:Auth] Erro no login com e-mail:', error);
        throw error;
    }
};

/**
 * Cadastro de novo usuário via E-mail e Senha no Supabase
 */
export const signUpWithEmail = async (email: string, password: string): Promise<any> => {
    try {
        const { data, error } = await supabase.auth.signUp({
            email: email.trim(),
            password: password.trim()
        });
        if (error) throw error;
        return data;
    } catch (error) {
        console.error('[Supabase:Auth] Erro no cadastro com e-mail:', error);
        throw error;
    }
};

/**
 * Logout no Supabase
 */
export const logoutGoogle = async (): Promise<void> => {
    try {
        const { error } = await supabase.auth.signOut();
        if (error) throw error;
    } catch (error) {
        console.error('[Supabase:Auth] Erro ao fazer logout:', error);
        throw error;
    }
};

/**
 * Escuta alterações no estado de autenticação
 */
export const subscribeAuthState = (callback: (user: any) => void) => {
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
        callback(session?.user ?? null);
    });

    // Dispara estado inicial
    supabase.auth.getSession().then(({ data: { session } }) => {
        callback(session?.user ?? null);
    }).catch(err => {
        console.error('[Supabase:Auth] Erro ao obter sessão inicial:', err);
    });

    return () => {
        subscription.unsubscribe();
    };
};

/**
 * Faz upload de áudio TTS (base64) para o Supabase Storage Bucket 'quiz-audio'
 */
export const uploadQuizAudiosToStorage = async (
    quiz: GeneratedQuiz,
    docId: string
): Promise<GeneratedQuiz> => {
    const updatedQuestions: QuizQuestion[] = await Promise.all(
        quiz.questions.map(async (question, index) => {
            if (!question.audioBase64) return question;

            try {
                // Converte base64 para Uint8Array / Blob
                const byteCharacters = atob(question.audioBase64);
                const byteNumbers = new Array(byteCharacters.length);
                for (let i = 0; i < byteCharacters.length; i++) {
                    byteNumbers[i] = byteCharacters.charCodeAt(i);
                }
                const byteArray = new Uint8Array(byteNumbers);
                const blob = new Blob([byteArray], { type: 'audio/mpeg' });

                const storagePath = `${docId}/q_${index}.mp3`;
                const { error: uploadError } = await supabase.storage
                    .from(QUIZ_AUDIO_BUCKET)
                    .upload(storagePath, blob, {
                        contentType: 'audio/mpeg',
                        upsert: true
                    });

                if (uploadError) {
                    console.error(`[Supabase:Storage] Erro no upload da questão ${index}:`, uploadError);
                    return question;
                }

                const { data } = supabase.storage
                    .from(QUIZ_AUDIO_BUCKET)
                    .getPublicUrl(storagePath);

                return {
                    ...question,
                    audioUrl: data.publicUrl,
                    audioBase64: undefined
                };
            } catch (error) {
                console.error(`[Supabase:Storage] Falha ao processar áudio da questão ${index}:`, error);
                return question;
            }
        })
    );

    return { ...quiz, questions: updatedQuestions };
};

/**
 * Salva um quiz gerado no Supabase (tabela generated_quizzes)
 */
export const saveGeneratedQuiz = async (
    quiz: GeneratedQuiz,
    appName: string,
    theme?: string,
    subTopic?: string,
    metadata?: { clientId?: string | null; userAgent?: string; aiModel?: string }
): Promise<string | null> => {
    try {
        const payload = {
            title: quiz.title,
            focal_theme: quiz.focalTheme,
            keywords: quiz.keywords || [],
            app_name: appName,
            theme: resolveThemeLabel(theme, appName),
            sub_topic: subTopic || '',
            client_id: metadata?.clientId || getClientId(),
            user_agent: metadata?.userAgent || (typeof navigator !== 'undefined' ? navigator.userAgent : 'unknown'),
            ai_model: metadata?.aiModel || null,
            questions: quiz.questions.map(q => ({
                id: q.id,
                question: q.question,
                options: q.options,
                correctAnswerIndex: q.correctAnswerIndex,
                correctAnswerText: q.correctAnswerText,
                reference: q.reference,
                hint: q.hint,
                explanation: q.explanation,
                glosa: q.glosa,
                audioUrl: q.audioUrl
            }))
        };

        const { data, error } = await supabase
            .from(QUIZZES_TABLE)
            .insert(payload)
            .select('id')
            .single();

        if (error) {
            console.error('[Supabase:DB] Erro ao salvar quiz:', error);
            return null;
        }

        return data?.id ? String(data.id) : null;
    } catch (error) {
        console.error('[Supabase:DB] Falha crítica ao salvar quiz:', error);
        return null;
    }
};

/**
 * Obtém keywords únicas da comunidade
 */
export const getGlobalKeywords = async (max: number = 35, appName?: string): Promise<string[]> => {
    try {
        let query = supabase
            .from(QUIZZES_TABLE)
            .select('keywords')
            .limit(100);

        if (appName) {
            query = query.eq('app_name', appName);
        }

        const { data, error } = await query;
        if (error) {
            console.error('[Supabase:DB] Erro ao buscar keywords:', error);
            return [];
        }

        const keywordsSet = new Set<string>();
        data?.forEach((row: { keywords?: string[] }) => {
            if (Array.isArray(row.keywords)) {
                row.keywords.forEach(kw => {
                    if (keywordsSet.size < max) keywordsSet.add(kw);
                });
            }
        });

        return Array.from(keywordsSet);
    } catch (error) {
        console.error('[Supabase:DB] Falha ao processar global keywords:', error);
        return [];
    }
};

/**
 * Retorna um quiz pré-construído aleatório da biblioteca
 */
export const getRandomPrebuiltQuiz = async (appName: string, theme?: string, subTopic?: string): Promise<GeneratedQuiz | null> => {
    try {
        let query = supabase
            .from(QUIZZES_TABLE)
            .select('*')
            .eq('app_name', appName)
            .limit(50);

        if (theme && subTopic) {
            query = query.eq('theme', theme).eq('sub_topic', subTopic);
        } else if (theme) {
            query = query.eq('theme', theme);
        }

        const { data, error } = await query;
        if (error || !data || data.length === 0) {
            if (error) console.error('[Supabase:DB] Erro ao buscar prebuilt quiz:', error);
            return null;
        }

        const randomIndex = Math.floor(Math.random() * data.length);
        const item = data[randomIndex];

        return {
            title: item.title,
            questions: item.questions,
            keywords: item.keywords || [],
            focalTheme: item.focal_theme || 'Comunidade'
        } as GeneratedQuiz;
    } catch (error) {
        console.error('[Supabase:DB] Falha ao buscar prebuilt quiz:', error);
        return null;
    }
};

/**
 * Identifica quais temas e subtemas possuem quizzes disponíveis
 */
export const getAvailableLibraryThemes = async (appName: string): Promise<Record<string, string[]>> => {
    try {
        const { data, error } = await supabase
            .from(QUIZZES_TABLE)
            .select('theme, sub_topic')
            .eq('app_name', appName)
            .limit(200);

        if (error || !data) {
            if (error) console.error('[Supabase:DB] Erro ao buscar temas da biblioteca:', error);
            return {};
        }

        const themesMap: Record<string, Set<string>> = {};
        data.forEach((row: { theme?: string; sub_topic?: string }) => {
            const theme = row.theme || 'Geral';
            const sub = row.sub_topic || '';
            if (!themesMap[theme]) themesMap[theme] = new Set();
            if (sub) themesMap[theme].add(sub);
        });

        const result: Record<string, string[]> = {};
        Object.keys(themesMap).forEach(key => {
            result[key] = Array.from(themesMap[key]);
        });

        return result;
    } catch (error) {
        console.error('[Supabase:DB] Falha ao processar temas da biblioteca:', error);
        return {};
    }
};

/**
 * Registra evento de telemetria no Supabase
 */
export const logTelemetryEvent = async (entry: TelemetryLogEntry): Promise<void> => {
    const isoDate = new Date().toISOString();
    const userAgent = typeof navigator !== 'undefined' ? navigator.userAgent : 'unknown';
    const clientId = entry.clientId || getClientId();

    const payload = {
        event_type: entry.eventType,
        app_name: entry.appName,
        topic: entry.topic ? resolveThemeLabel(entry.topic, entry.appName) : null,
        client_id: clientId,
        anonymous_uid: entry.anonymousUid || null,
        metadata: (entry as any).metadata || {
            title: entry.title,
            subTopic: entry.subTopic,
            errorCode: entry.errorCode,
            errorMessage: entry.errorMessage,
            solution: entry.solution,
            aiModel: entry.aiModel,
            durationMs: entry.durationMs,
            totalTokens: entry.totalTokens
        },
        iso_date: isoDate
    };

    try {
        const { error } = await supabase
            .from(TELEMETRY_TABLE)
            .insert(payload);

        if (error) {
            console.error('[Supabase:Telemetry] Erro ao gravar telemetria:', error);
            throw error;
        }
    } catch (error) {
        console.error('[Supabase:Telemetry] Falha crítica ao gravar log:', error);
        throw error;
    }
};

/**
 * Busca logs de telemetria no Supabase para o Painel Administrativo
 */
export const fetchTelemetryLogs = async (limitCount: number = 1000): Promise<TelemetryLogEntry[]> => {
    try {
        const { data, error } = await supabase
            .from(TELEMETRY_TABLE)
            .select('*')
            .order('created_at', { ascending: false })
            .limit(limitCount);

        if (error) {
            console.error('[Supabase:Telemetry] Erro ao buscar logs:', error);
            throw error;
        }

        return (data || []).map((row: any) => {
            const meta = row.metadata || {};
            return {
                id: row.id,
                eventType: row.event_type,
                appName: row.app_name,
                topic: row.topic,
                clientId: row.client_id,
                anonymousUid: row.anonymous_uid,
                userAgent: row.user_agent,
                timestamp: row.iso_date || row.created_at || 'Recente',
                createdAt: row.created_at,
                metadata: meta,
                ...meta
            };
        }) as TelemetryLogEntry[];
    } catch (error) {
        console.error('[Supabase:Telemetry] Falha ao consultar telemetria:', error);
        throw error;
    }
};

/**
 * Escuta eventos de telemetria em tempo real via Realtime Channels do Supabase
 */
export const subscribeTelemetryLogs = (
    onLogsUpdate: (logs: TelemetryLogEntry[]) => void,
    limitCount: number = 1000
): (() => void) => {
    // Carrega logs iniciais
    fetchTelemetryLogs(limitCount)
        .then(initialLogs => onLogsUpdate(initialLogs))
        .catch(err => console.error('[Supabase:Realtime] Falha ao obter dados iniciais:', err));

    const channel = supabase
        .channel('telemetry_realtime_channel')
        .on(
            'postgres_changes',
            { event: 'INSERT', schema: 'public', table: TELEMETRY_TABLE },
            () => {
                // Atualiza lista completa ao receber novo insert
                fetchTelemetryLogs(limitCount)
                    .then(updatedLogs => onLogsUpdate(updatedLogs))
                    .catch(err => console.error('[Supabase:Realtime] Erro ao atualizar logs pós-insert:', err));
            }
        )
        .subscribe();

    return () => {
        supabase.removeChannel(channel);
    };
};

/**
 * Busca todos os quizzes salvos no Supabase para o Painel Administrativo
 */
export const fetchSavedQuizzes = async (limitCount: number = 100): Promise<any[]> => {
    try {
        const { data, error } = await supabase
            .from(QUIZZES_TABLE)
            .select('*')
            .order('created_at', { ascending: false })
            .limit(limitCount);

        if (error) {
            console.error('[Supabase:DB] Erro ao buscar quizzes salvos:', error);
            return [];
        }

        return (data || []).map((row: any) => ({
            id: row.id,
            title: row.title,
            focalTheme: row.focal_theme,
            appName: row.app_name,
            theme: row.theme,
            subTopic: row.sub_topic,
            keywords: row.keywords,
            questions: row.questions,
            clientId: row.client_id,
            userAgent: row.user_agent,
            aiModel: row.ai_model,
            createdAt: row.created_at
        }));
    } catch (error) {
        console.error('[Supabase:DB] Falha ao consultar quizzes salvos:', error);
        return [];
    }
};

/**
 * Atualiza questões de um quiz salvo
 */
export const updateSavedQuizQuestions = async (quizId: string, updatedQuestions: any[]): Promise<boolean> => {
    try {
        if (!quizId || quizId.startsWith('local_')) return true;

        const { error } = await supabase
            .from(QUIZZES_TABLE)
            .update({ questions: updatedQuestions })
            .eq('id', quizId);

        if (error) {
            console.error('[Supabase:DB] Erro ao atualizar questões do quiz:', error);
            return false;
        }

        return true;
    } catch (error) {
        console.error('[Supabase:DB] Falha ao atualizar quiz:', error);
        return false;
    }
};

/**
 * Exclui um quiz do Supabase
 */
export const deleteSavedQuiz = async (quizId: string): Promise<boolean> => {
    try {
        if (!quizId || quizId.startsWith('local_')) return true;

        const { error } = await supabase
            .from(QUIZZES_TABLE)
            .delete()
            .eq('id', quizId);

        if (error) {
            console.error('[Supabase:DB] Erro ao excluir quiz:', error);
            return false;
        }

        return true;
    } catch (error) {
        console.error('[Supabase:DB] Falha ao excluir quiz:', error);
        return false;
    }
};

/**
 * Valida se um usuário é administrador na tabela 'admins' do Supabase
 */
export const checkIsUserAdmin = async (email?: string | null, uid?: string | null): Promise<boolean> => {
    if (!email && !uid) return false;

    try {
        let query = supabase.from(ADMINS_TABLE).select('id, active');

        if (email) {
            query = query.eq('email', email.toLowerCase().trim());
        } else if (uid) {
            query = query.eq('user_id', uid);
        }

        const { data, error } = await query.maybeSingle();

        if (error) {
            console.warn('[Supabase:Admin] Erro ao validar admin:', error);
            return false;
        }

        return data ? data.active !== false : false;
    } catch (error) {
        console.warn('[Supabase:Admin] Falha ao verificar admin:', error);
        return false;
    }
};

/**
 * Valida código de acesso e obtém modelos permitidos diretamente via Supabase
 */
export const validateAccessCodeWithSupabase = async (
    secretCode: string,
    provider: string = 'google-ai',
    target: 'text' | 'tts' = 'text'
): Promise<{ valid: boolean; models: any[]; defaultModel?: string }> => {
    const cleanPin = (secretCode || '').trim();
    if (!cleanPin) {
        throw new Error('Código de acesso não informado.');
    }

    try {
        // 1. Tenta validar via Supabase Edge Function 'quiz-proxy' se implantada
        const { data: edgeData, error: edgeError } = await supabase.functions.invoke('quiz-proxy', {
            body: { action: 'validate', secretCode: cleanPin, provider, target }
        });

        if (!edgeError && edgeData && edgeData.valid) {
            return {
                valid: true,
                models: Array.isArray(edgeData.models) ? edgeData.models : [],
                defaultModel: edgeData.defaultModel
            };
        }
    } catch {
        // Continua para checagem na tabela settings
    }

    // 2. Validação direta via tabela settings no Supabase (documento auth_config)
    const { data: settingsData, error: settingsError } = await supabase
        .from('settings')
        .select('config')
        .eq('id', 'auth_config')
        .maybeSingle();

    if (settingsError) {
        console.error('[Supabase:Auth] Erro ao consultar configurações:', settingsError);
        throw new Error('Falha ao conectar com o servidor Supabase para validar o código.');
    }

    const config = settingsData?.config || {};
    const configuredPin = String(config.access_code || config.secret_code || '').trim();

    if (configuredPin && configuredPin !== cleanPin) {
        throw new Error('Código de acesso incorreto.');
    }

    // Se o código for válido ou se nenhum código restritivo estiver definido na tabela
    const slug = provider === 'google-ai' ? 'google_ai' : provider.replace('-', '_');
    const defaultModel = target === 'tts'
        ? (config.admin_tts_model || '')
        : (config[`admin_model_${slug}`] || config.default_model || 'gemini-2.5-flash');

    const models = Array.isArray(config.models) && config.models.length > 0
        ? config.models
        : [
            { value: defaultModel, label: `${provider} (${defaultModel})`, status: 'Oficial' }
        ];

    return {
        valid: true,
        models,
        defaultModel
    };
};

/**
 * Gera quiz via Supabase Edge Function quando o usuário utiliza Código de Acesso
 */
export const generateQuizWithSupabase = async (
    secretCode: string,
    quizPayload: any
): Promise<any> => {
    const { data, error } = await supabase.functions.invoke('quiz-proxy', {
        body: {
            action: 'generateQuiz',
            secretCode,
            ...quizPayload
        }
    });

    if (error || !data || !data.quiz) {
        const errorMsg = error?.message || data?.error || 'Erro ao gerar quiz no servidor Supabase.';
        throw new Error(errorMsg);
    }

    return data.quiz;
};

/**
 * Realiza autenticação anônima (Convidado) no Supabase
 */
export const loginAnonymously = async (): Promise<any> => {
    try {
        const { data, error } = await supabase.auth.signInAnonymously();
        if (error) throw error;
        return data;
    } catch (error) {
        console.error('[Supabase:Auth] Erro no login anônimo:', error);
        throw error;
    }
};

/**
 * Obtém o perfil de um usuário a partir do Supabase (tabela profiles)
 */
export const getUserProfile = async (userId: string): Promise<UserProfile | null> => {
    if (!userId) return null;
    try {
        const { data, error } = await supabase
            .from('profiles')
            .select('id, email, display_name, avatar_url, is_pro')
            .eq('id', userId)
            .maybeSingle();

        if (error) {
            console.warn('[Supabase:Profile] Erro ao buscar perfil:', error);
            return null;
        }

        if (!data) return null;

        return {
            id: data.id,
            email: data.email,
            displayName: data.display_name,
            avatarUrl: data.avatar_url,
            isPro: !!data.is_pro
        };
    } catch (error) {
        console.warn('[Supabase:Profile] Falha ao carregar perfil do usuário:', error);
        return null;
    }
};

/**
 * Verifica se um usuário possui plano PRO
 */
export const checkIsUserPro = async (userId?: string | null): Promise<boolean> => {
    if (!userId) return false;
    const profile = await getUserProfile(userId);
    return profile?.isPro || false;
};

/**
 * Busca todos os perfis cadastrados para gestão no AdminDashboard
 */
export const fetchAllProfiles = async (): Promise<UserProfile[]> => {
    try {
        const { data, error } = await supabase
            .from('profiles')
            .select('id, email, display_name, avatar_url, is_pro')
            .order('created_at', { ascending: false })
            .limit(100);

        if (error) {
            console.error('[Supabase:Admin] Erro ao listar perfis:', error);
            return [];
        }

        return (data || []).map((p: any) => ({
            id: p.id,
            email: p.email,
            displayName: p.display_name,
            avatarUrl: p.avatar_url,
            isPro: !!p.is_pro
        }));
    } catch (error) {
        console.error('[Supabase:Admin] Falha ao consultar perfis:', error);
        return [];
    }
};

/**
 * Atualiza o status PRO de um usuário (apenas administradores)
 */
export const updateUserProfilePro = async (userId: string, isPro: boolean): Promise<void> => {
    const { error } = await supabase
        .from('profiles')
        .update({ is_pro: isPro, updated_at: new Date().toISOString() })
        .eq('id', userId);

    if (error) {
        console.error('[Supabase:Admin] Erro ao alterar status PRO:', error);
        throw new Error(`Falha ao atualizar plano do usuário: ${error.message}`);
    }
};

/**
 * Configuração padrão recomendada de resiliência e fallbacks dinâmicos
 */
export const DEFAULT_AI_FALLBACK_CONFIG: AiFallbackConfig = {
    enabled: true,
    max_attempts: 3,
    timeout_seconds: 30,
    only_validated: true,
    preferred_order: {}
};

/**
 * Retorna os modelos já testados e validados como compatíveis para um provedor no Supabase
 */
export const fetchValidatedModelsForProvider = async (provider: string): Promise<string[]> => {
    try {
        const cleanProvider = provider.includes('google') ? 'google-ai' : provider;
        const { data, error } = await supabase
            .from('model_compatibility')
            .select('model')
            .eq('provider', cleanProvider)
            .eq('status', 'compatible');

        if (error || !data) return [];
        return data.map((row: any) => String(row.model).replace(/^models\//, ''));
    } catch (e) {
        console.warn(`[Supabase:Models] Erro ao buscar modelos validados para ${provider}:`, e);
        return [];
    }
};

/**
 * Busca a configuração de fallbacks automáticos armazenada no Supabase
 */
export const fetchAiFallbackConfig = async (): Promise<AiFallbackConfig> => {
    try {
        const { data, error } = await supabase
            .from('settings')
            .select('config')
            .eq('id', 'ai_fallback_config')
            .maybeSingle();

        if (error || !data?.config) {
            return DEFAULT_AI_FALLBACK_CONFIG;
        }

        const cfg = data.config;
        return {
            enabled: typeof cfg.enabled === 'boolean' ? cfg.enabled : DEFAULT_AI_FALLBACK_CONFIG.enabled,
            max_attempts: typeof cfg.max_attempts === 'number' ? cfg.max_attempts : DEFAULT_AI_FALLBACK_CONFIG.max_attempts,
            timeout_seconds: typeof cfg.timeout_seconds === 'number' ? cfg.timeout_seconds : DEFAULT_AI_FALLBACK_CONFIG.timeout_seconds,
            only_validated: typeof cfg.only_validated === 'boolean' ? cfg.only_validated : true,
            preferred_order: cfg.preferred_order && typeof cfg.preferred_order === 'object' ? cfg.preferred_order : {},
            chains: cfg.chains && typeof cfg.chains === 'object' ? cfg.chains : undefined
        };
    } catch (e) {
        console.warn('[Supabase:Fallback] Falha ao ler ai_fallback_config, usando padrão:', e);
        return DEFAULT_AI_FALLBACK_CONFIG;
    }
};

/**
 * Salva a configuração de fallbacks automáticos no Supabase
 */
export const saveAiFallbackConfig = async (config: AiFallbackConfig): Promise<void> => {
    const { error } = await supabase
        .from('settings')
        .upsert({
            id: 'ai_fallback_config',
            config,
            updated_at: new Date().toISOString()
        });

    if (error) {
        console.error('[Supabase:Admin] Erro ao salvar ai_fallback_config:', error);
        throw new Error(`Erro ao salvar configurações de fallback: ${error.message}`);
    }
};


/** Quiz compartilhado (?quiz=id), lido apenas por id. */
export const getSharedQuizById = async (quizId: string): Promise<SharedQuizDocument | null> => {
    const { data, error } = await supabase.rpc('get_shared_quiz', { p_id: quizId });
    if (error) throw error;
    return data as SharedQuizDocument | null;
};

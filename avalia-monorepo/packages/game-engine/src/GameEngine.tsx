import React, { useState, useEffect, useRef, useCallback } from 'react';
import { useAuth } from './contexts/AuthContext';
import {
  GeneratedQuiz, QuizConfig, Team, HintType, ApiErrorDetail,
  TUTORIAL_CONFIG, TUTORIAL_DATA, AiProvider,
  extractSharedQuizIdFromSearch, convertSharedQuizToGeneratedQuiz, isSharedQuizForApp
} from '@avalia/core';
import {
  playSound, speakText, stopSpeech, resolveAiModelLabel, validateApiKey, logTelemetryEvent, getClientId,
  checkAccessCodeLock, registerFailedCodeAttempt, resetFailedCodeAttempts, getSharedQuizById
} from '@avalia/services';
import {
  Translate, HandsClapping, SpeakerHigh, SpeakerSlash, House, CornersOut
} from '@phosphor-icons/react';
import {
  CookieBanner, PrivacyPolicyModal, ReadyCheck,
  SetupForm, QuizCard, LoginScreen,
  TourOverlay, TourStep,
  SettingsMenu, ThemeMode,
  VLibras, VLibrasTest, AdminDashboard,
  AppLogo, renderFormattedAppTitle, FormattedTitle, useCanaryLogo
} from '@avalia/design-system';

// Hooks Customizados
import { useGameSettings } from './hooks/useGameSettings';
import { useGameShortcuts } from './hooks/useGameShortcuts';
import { useNarration, getInitialTTSState } from './hooks/useNarration';
import { useSignLanguage } from './hooks/useSignLanguage';
import { useGameLoop } from './hooks/useGameLoop';

interface GameEngineProps {
  appConfig?: QuizConfig;
  isCanary?: boolean;
  onGameStateChange?: (state: string) => void;
}

const TOUR_STEPS: TourStep[] = [
  { target: '[data-tour="setup"]', content: "Aqui você configura o seu quiz." },
  { target: '[data-tour="tts"]', content: "Ative a narração para uma experiência mais acessível." }
];

export default function GameEngine({ appConfig, isCanary: isCanaryProp, onGameStateChange }: GameEngineProps) {

  const checkIsAdminPath = () => {
    if (typeof window === 'undefined') return false;
    const p = window.location.pathname.toLowerCase();
    const h = window.location.hash.toLowerCase();
    const s = window.location.search.toLowerCase();
    return (
      p.includes('/admin') ||
      p.includes('/restrict') ||
      h.includes('admin') ||
      h.includes('restrict') ||
      s.includes('admin') ||
      s.includes('restrict')
    );
  };

  const [showAdmin, setShowAdmin] = useState(checkIsAdminPath);

  useEffect(() => {
    const handleUrlChange = () => {
      if (checkIsAdminPath()) {
        setShowAdmin(true);
      }
    };

    window.addEventListener('popstate', handleUrlChange);
    window.addEventListener('hashchange', handleUrlChange);
    return () => {
      window.removeEventListener('popstate', handleUrlChange);
      window.removeEventListener('hashchange', handleUrlChange);
    };
  }, []);

  // --- App Identity ---
  const appName: string = appConfig?.appName ?? 'Avalia Quiz';
  const storagePrefix: string = appConfig?.storagePrefix ?? 'quiz';
  const primaryColor: string = appConfig?.theme?.primaryColor ?? '#5b3c88';

  useEffect(() => {
    if (primaryColor) {
      document.documentElement.style.setProperty('--accent-primary', primaryColor);
      document.documentElement.style.setProperty('--brand-blue', primaryColor);
    }
  }, [primaryColor]);

  const themeLabelMap = (appConfig as any)?.topicModes?.reduce((acc: Record<string, string>, item: any) => {
    if (item.value && item.label) {
      acc[item.value] = item.label;
    }
    return acc;
  }, {}) || {};

  if (showAdmin) {
    return (
      <AdminDashboard
        appName={appName}
        themeLabelMap={themeLabelMap}
        onReturnToQuiz={() => {
          setShowAdmin(false);
          if (typeof window !== 'undefined') window.history.pushState({}, '', '/');
        }}
      />
    );
  }

  if (window.location.pathname === '/vlibras') {
    return <VLibrasTest />;
  }

  const getTeamColor = (t?: any): string => {
    if (!t || !t.color || t.color === '#4287f5' || t.color === '#3b82f6') {
      return primaryColor;
    }
    return t.color;
  };

  const {
    isAuthenticated, apiKey, clientId, provider, model,
    user, userProfile, isPro,
    login, loginWithGoogle, loginWithEmail, signUpWithEmail, logout, forgetKey
  } = useAuth();
  const { isCanary: isCanaryHook } = useCanaryLogo();
  const isCanary = isCanaryProp ?? isCanaryHook ?? true;



  // --- Registra Acesso do Visitante (Analytics / GA4 style) ---
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const sessionKey = `app_accessed_${appName}`;
    if (sessionStorage.getItem(sessionKey)) return;
    sessionStorage.setItem(sessionKey, 'true');

    const activeClientId = clientId || getClientId();
    logTelemetryEvent({
      eventType: 'app_accessed',
      appName,
      title: 'Acesso à Aplicação',
      clientId: activeClientId
    }).catch(e => console.warn("Falha ao registrar acesso inicial:", e));
  }, [appName]);

  const [setupStep, setSetupStep] = useState(1);
  const [isGuideOpen, setIsGuideOpen] = useState(false);
  const [isPrivacyPolicyOpen, setIsPrivacyPolicyOpen] = useState(false);

  // --- 1. Hook de Configurações ---
  const settings = useGameSettings({
    storagePrefix,
    onInactivityTimeout: () => {
      game.setGameState('START_SCREEN');
      game.setQuizData(null);
      game.setQuizConfig(null);
    }
  });

  // --- 2. Hook de Narração ---
  const [usedTopics, setUsedTopics] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem(`${storagePrefix}-used-keywords`);
      return saved ? JSON.parse(saved) : [];
    } catch { return []; }
  });

  const initialTTS = getInitialTTSState(storagePrefix, provider || undefined);

  const game = useGameLoop({
    storagePrefix,
    appName,
    apiKey,
    clientId,
    provider: provider || undefined,
    model: model || '',
    ttsEnabled: initialTTS.ttsEnabled,
    ttsConfig: initialTTS.ttsConfig,
    usedTopics,
    setUsedTopics,
    stopSpeech,
    speakText,
    logout
  });

  useEffect(() => {
    if (onGameStateChange) {
      onGameStateChange(game.gameState);
    }
  }, [game.gameState, onGameStateChange]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const sharedQuizId = extractSharedQuizIdFromSearch(window.location.search);
    if (!sharedQuizId) return;

    let cancelled = false;
    (async () => {
      try {
        const doc = await getSharedQuizById(sharedQuizId);
        if (cancelled) return;
        if (!doc) {
          game.setErrorDetail({
            title: 'Quiz não encontrado',
            message: `O quiz compartilhado "${sharedQuizId}" não foi encontrado ou expirou.`,
            solution: 'Verifique o link recebido ou solicite um novo link.',
            code: 'SHARED_QUIZ_NOT_FOUND',
          });
          return;
        }
        if (!isSharedQuizForApp(doc, storagePrefix)) {
          game.setErrorDetail({
            title: 'Quiz de outro aplicativo',
            message: 'Este link pertence a outro aplicativo Avalia e não pode ser aberto aqui.',
            solution: 'Abra o link original recebido ou solicite um novo.',
            code: 'SHARED_QUIZ_WRONG_APP',
          });
          return;
        }
        const { quiz, config } = convertSharedQuizToGeneratedQuiz(doc, appConfig);
        game.startSharedQuiz(quiz, config);
      } catch (err) {
        if (cancelled) return;
        console.error('Erro ao carregar quiz compartilhado:', err);
        game.setErrorDetail({
          title: 'Erro ao carregar quiz',
          message: 'Não foi possível carregar o quiz compartilhado no momento.',
          solution: 'Recarregue a página ou tente novamente mais tarde.',
          code: 'SHARED_QUIZ_LOAD_ERROR',
        });
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [appConfig, storagePrefix, game.startSharedQuiz, game.setErrorDetail]);

  // Hook de Narração Reativo
  const narration = useNarration({
    storagePrefix,
    provider: provider || undefined,
    apiKey,
    gameState: game.gameState,
    quizData: game.quizData,
    quizConfig: game.quizConfig,
    currentQuestionIndex: game.currentQuestionIndex,
    teams: game.teams,
    currentTeamIndex: game.currentTeamIndex,
    isCurrentQuestionAnswered: game.isCurrentQuestionAnswered,
    isSkipping: game.isSkipping,
    cooldownTime: game.cooldownTime
  });


  // --- 3. Hook de Libras ---
  const [isLibrasReady, setIsLibrasReady] = useState(false);
  const [mostrarLegenda, setMostrarLegenda] = useState(() => localStorage.getItem('avalia_legenda_libras') !== 'off');
  const [zoomAvatar, setZoomAvatar] = useState(() => Number(localStorage.getItem('avalia_zoom_libras')) || 1);
  const mudarZoom = (passo: number) => {
    const novo = Math.min(2, Math.max(0.6, Math.round((zoomAvatar + passo) * 10) / 10));
    localStorage.setItem('avalia_zoom_libras', String(novo));
    setZoomAvatar(novo);
  };
  const libras = useSignLanguage({
    interfaceLanguage: game.interfaceLanguage,
    isLibrasReady,
    gameState: game.gameState,
    setupStep,
    quizData: game.quizData,
    currentQuestionIndex: game.currentQuestionIndex,
    countdownValue: game.countdownValue,
    onReadyChange: setIsLibrasReady
  });

  // Leitura automática da primeira tela: diz o que ela faz e percorre as opções, destacando cada uma
  const [opcaoLida, setOpcaoLida] = useState<string>();
  const leituraRef = useRef(0);
  const pararLeitura = () => { leituraRef.current++; setOpcaoLida(undefined); };

  useEffect(() => {
    if (game.interfaceLanguage !== 'libras' || game.gameState !== 'SETUP' || setupStep !== 1 || !isLibrasReady || game.isPrebuiltQuiz) return;
    const leitura = ++leituraRef.current;
    const roteiro = [
      { glosa: 'AGORA CONFIGURAR JOGO' },
      { glosa: 'TEMA ESCOLHER' },
      ...((appConfig as any)?.topicModes || []).map((o: any) => ({ valor: o.value as string, glosa: (o.glosa || o.label.toUpperCase()) as string })),
    ] as { valor?: string; glosa: string }[];
    const inicio = setTimeout(async () => {
      for (const passo of roteiro) {
        if (leitura !== leituraRef.current) return;
        setOpcaoLida(passo.valor);
        if (passo.valor) document.querySelector('#setup-form-container .destaque-leitura')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
        await libras.vlibrasRef.current?.falar(passo.glosa);
        await new Promise(r => setTimeout(r, 600));
      }
      if (leitura === leituraRef.current) setOpcaoLida(undefined);
    }, 800);
    return () => { clearTimeout(inicio); pararLeitura(); };
  }, [game.interfaceLanguage, game.gameState, setupStep, isLibrasReady, game.isPrebuiltQuiz]);

  // Leitura automática da tela de entrada: boas-vindas padrão do VLibras + opções da tela
  useEffect(() => {
    if (isAuthenticated || game.isPrebuiltQuiz || game.interfaceLanguage !== 'libras' || !isLibrasReady) return;
    const leitura = ++leituraRef.current;
    const roteiro = [
      'COLAR CHAVE API COMECAR JOGO',
      'OU EXPLORAR BIBLIOTECA JOGO PRONTO',
      'OU USAR CODIGO ACESSO',
    ];
    const inicio = setTimeout(async () => {
      await libras.vlibrasRef.current?.playWelcome();
      for (const glosa of roteiro) {
        if (leitura !== leituraRef.current) return;
        await new Promise(r => setTimeout(r, 600));
        if (leitura !== leituraRef.current) return;
        await libras.vlibrasRef.current?.falar(glosa);
      }
    }, 600);
    return () => { clearTimeout(inicio); pararLeitura(); };
  }, [isAuthenticated, game.isPrebuiltQuiz, game.interfaceLanguage, isLibrasReady]);

  // --- 4. Hook de Atalhos ---
  useGameShortcuts({
    gameState: game.gameState,
    isCurrentQuestionAnswered: game.isCurrentQuestionAnswered,
    isReviewing: game.isReviewing,
    reviewIndex: game.reviewIndex,
    totalQuestions: game.quizData?.questions.length || 0,
    cooldownTime: game.cooldownTime,
    hasError: !!game.errorDetail,
    hasPendingAction: !!game.pendingAction,
    onConfirmStart: game.handleConfirmStart,
    onNextQuestion: game.handleNextQuestion,
    onNextRound: game.handleNextRound,
    onReviewNext: () => game.setReviewIndex(prev => prev + 1),
    playSound
  });

  // --- Helper UI ---
  const getTimerStyles = () => {
    if (game.isCurrentQuestionAnswered && !game.isReviewing) return 'bg-brand-hover text-gray-400';
    const percentage = (game.timeLeft / game.timeLimit) * 100;
    if (percentage > 50) return 'bg-emerald-600 text-white shadow-[0_0_15px_rgba(5,150,105,0.4)]';
    if (percentage > 20) return 'bg-amber-500 text-white shadow-[0_0_15px_rgba(245,158,11,0.4)] animate-pulse';
    return 'bg-red-600 text-white shadow-[0_0_15px_rgba(220,38,38,0.5)] animate-bounce';
  };

  // Unity Log Silencer
  useEffect(() => {
    const originalLog = window.console.log;
    const silentPatterns = ['[UnityCache]', 'Initialize engine version', 'Creating WebGL 2.0 context'];
    window.console.log = (...args: any[]) => {
      if (typeof args[0] === 'string' && silentPatterns.some(p => args[0].includes(p))) return;
      originalLog.apply(console, args);
    };
    return () => { window.console.log = originalLog; };
  }, []);

  // --- Renderização ---

  // Disponível desde a entrada; durante o jogo o seletor fica no topo.
  const floatingLanguage = (
    <div role="group" aria-label="Idioma" className="fixed top-4 right-4 z-50 flex gap-1 p-1 rounded-full bg-[#1a1a1a]/90 backdrop-blur-sm border border-white/10 shadow-xl">
      {(['pt', 'libras'] as const).map(lang => (
        <button
          key={lang}
          type="button"
          aria-pressed={game.interfaceLanguage === lang}
          onClick={() => { playSound('click'); game.setInterfaceLanguage(lang); }}
          className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-bold transition-all cursor-pointer active:scale-95 ${game.interfaceLanguage === lang ? 'text-white shadow-lg' : 'text-gray-500 hover:text-gray-300'}`}
          style={game.interfaceLanguage === lang ? { backgroundColor: 'var(--accent-primary, #4287f5)' } : undefined}
        >
          {lang === 'libras' && <img src="/libras.svg" alt="" className="w-4 h-4 object-contain" />}
          {lang === 'pt' ? 'PT' : 'Libras'}
        </button>
      ))}
    </div>
  );

  if (!isAuthenticated && !game.isPrebuiltQuiz) {
    return (
      <>
        <div className={game.interfaceLanguage === 'libras' ? 'h-[100dvh] flex flex-col lg:flex-row overflow-hidden bg-[#0d0d0d]' : ''}>
          {game.interfaceLanguage === 'libras' && (
            <div className="w-full lg:w-1/3 h-[250px] lg:h-full bg-[#2b2b30] relative border-b lg:border-b-0 lg:border-r border-white/10 shrink-0">
              <VLibras ref={libras.vlibrasRef} active={true} onReady={() => setIsLibrasReady(true)} />
            </div>
          )}
          <div className={game.interfaceLanguage === 'libras' ? 'flex-1 overflow-y-auto [&>div]:min-h-full' : ''}>
            <LoginScreen
              appName={appName}
              logo={appConfig?.customLogo}
              onPlayPrebuilt={game.handlePlayPrebuilt}
              isLoading={game.loading}
              loadingMessage={game.loadingMessage}
              apiError={game.errorDetail}
              user={user}
              userProfile={userProfile}
              isPro={isPro}
              onLoginWithGoogle={loginWithGoogle}
              onLoginWithEmail={loginWithEmail}
              onSignUpWithEmail={signUpWithEmail}
              onLogout={logout}
              onLoginWithApiKey={async (key, prov) => login(key, prov)}
              onOpenAdmin={() => setShowAdmin(true)}
            />
          </div>
        </div>
        {floatingLanguage}
        <CookieBanner onOpenPrivacy={() => setIsPrivacyPolicyOpen(true)} />
        <PrivacyPolicyModal isOpen={isPrivacyPolicyOpen} onClose={() => setIsPrivacyPolicyOpen(false)} appName={appName} />
      </>
    );
  }

  return (
    <div className="min-h-screen bg-[#0d0d0d] font-sans text-brand-text overflow-hidden">
      {(game.gameState === 'START_SCREEN' || game.gameState === 'SETTINGS') && floatingLanguage}
      {game.gameState === 'START_SCREEN' ? (
        <div className="min-h-screen flex items-center justify-center p-4 animate-fade-in">
          <div className="bg-[#1a1a1a] w-full max-w-md p-10 md:p-12 rounded-[2rem] shadow-2xl border border-white/5 flex flex-col items-center relative overflow-hidden">
            <div className="absolute top-0 left-0 right-0 h-[2.5px] bg-[var(--accent-primary,#4287f5)] shadow-[0_0_15px_var(--accent-primary,rgba(66,135,245,0.5))]"></div>
            <h1 className="text-3xl font-black text-white text-center mb-1 tracking-tight mt-2 flex flex-col items-center justify-center gap-4">
              {appConfig?.customLogo || <img src="/logo.svg" alt="Logo" className="w-16 h-16 object-contain shrink-0 drop-shadow-xl" />}
              <span>{renderFormattedAppTitle(appName)}</span>
            </h1>

            <p className="text-sm text-gray-400 mb-10">Selecione o idioma para começar.</p>

            <div className="w-full bg-black/40 p-2 rounded-3xl flex gap-3 mb-8 border border-white/5">
              <button onClick={() => game.setInterfaceLanguage('pt')} className={`flex-1 flex flex-col items-center justify-center gap-2 py-4 rounded-2xl transition-all font-bold ${game.interfaceLanguage === 'pt' ? 'bg-[#2a2a2a] text-white shadow-lg' : 'text-gray-600'}`}>
                <svg viewBox="0 0 720 504" className="w-8 h-6 object-contain rounded-xs shadow-xs">
                  <rect width="720" height="504" fill="#009933" />
                  <polygon points="360,54 666,252 360,450 54,252" fill="#ffcc00" />
                  <circle cx="360" cy="252" r="126" fill="#002776" />
                </svg>
                <span>Português</span>
              </button>
              <button onClick={() => game.setInterfaceLanguage('libras')} className={`flex-1 flex flex-col items-center justify-center gap-2 py-4 rounded-2xl transition-all font-bold ${game.interfaceLanguage === 'libras' ? 'bg-[#2a2a2a] text-white shadow-lg' : 'text-gray-600 hover:text-gray-400'}`}>
                <img
                  src="/libras.svg"
                  alt="Libras"
                  className="w-8 h-8 object-contain"
                />
                <span>Libras</span>
              </button>
            </div>

            <button onClick={() => game.setGameState('SETTINGS')} className="w-full text-white font-bold py-4 rounded-xl shadow-xl transition-all hover:brightness-110" style={{ backgroundColor: 'var(--accent-primary, #4287f5)' }}>Avançar</button>
          </div>
        </div>
      ) : game.gameState === 'SETTINGS' ? (
        <div className="min-h-screen flex items-center justify-center p-4 animate-fade-in">
          <div className="bg-[#1a1a1a] w-full max-w-md p-8 md:p-10 rounded-[2rem] shadow-2xl border border-white/5 flex flex-col relative overflow-hidden">
            <div className="absolute top-0 left-0 right-0 h-[2.5px] bg-[var(--accent-primary,#4287f5)] shadow-[0_0_15px_var(--accent-primary,rgba(66,135,245,0.5))]"></div>

            <div className="flex items-center justify-between mb-6">
              <h2 className="text-xl font-bold text-white flex items-center gap-2">
                <SpeakerHigh size={24} className="text-[var(--accent-primary,#4287f5)]" />
                <span>Configurações de Áudio</span>
              </h2>
              <button
                onClick={() => game.setGameState('START_SCREEN')}
                className="text-xs text-gray-400 hover:text-white transition-colors"
              >
                Voltar
              </button>
            </div>

            <p className="text-sm text-gray-400 mb-6">Ajuste os efeitos sonoros e a narração antes de iniciar.</p>

            <div className="flex flex-col gap-4 mb-8">
              {/* Opção de Efeitos Sonoros */}
              <div className="bg-black/40 border border-white/5 rounded-2xl p-4 flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <div className="p-2.5 rounded-xl bg-white/5 text-gray-300">
                    {settings.soundEnabled ? <SpeakerHigh size={20} /> : <SpeakerSlash size={20} />}
                  </div>
                  <div>
                    <h3 className="text-sm font-semibold text-white">Efeitos Sonoros</h3>
                    <p className="text-xs text-gray-400">Sons de cliques, acertos e timer</p>
                  </div>
                </div>
                <button
                  onClick={() => {
                    playSound('click');
                    settings.toggleSound();
                  }}
                  className={`w-12 h-6 rounded-full transition-colors relative p-1 flex items-center ${settings.soundEnabled ? 'bg-[var(--accent-primary,#4287f5)]' : 'bg-white/10'
                    }`}
                >
                  <span className={`w-4 h-4 rounded-full bg-white transition-transform ${settings.soundEnabled ? 'translate-x-6' : 'translate-x-0'
                    }`} />
                </button>
              </div>

              {/* Opção de Narração (TTS) */}
              <div className="bg-black/40 border border-white/5 rounded-2xl p-4 flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <div className="p-2.5 rounded-xl bg-purple-500/10 text-purple-400">
                    <SpeakerHigh size={20} />
                  </div>
                  <div>
                    <h3 className="text-sm font-semibold text-white">Narração de IA (TTS)</h3>
                    <p className="text-xs text-gray-400">Leitura automática de perguntas e opções</p>
                  </div>
                </div>
                <button
                  onClick={() => {
                    playSound('click');
                    narration.handleTTSSelection(narration.ttsEnabled ? 'off' : 'gemini');
                  }}
                  className={`w-12 h-6 rounded-full transition-colors relative p-1 flex items-center ${narration.ttsEnabled ? 'bg-purple-600' : 'bg-white/10'
                    }`}
                >
                  <span className={`w-4 h-4 rounded-full bg-white transition-transform ${narration.ttsEnabled ? 'translate-x-6' : 'translate-x-0'
                    }`} />
                </button>
              </div>
            </div>

            <div className="flex gap-3">
              <button
                onClick={() => game.setGameState('START_SCREEN')}
                className="flex-1 font-bold py-3.5 rounded-xl border border-white/10 text-gray-300 hover:bg-white/5 transition-all text-sm"
              >
                Voltar
              </button>
              <button
                onClick={() => game.setGameState('SETUP')}
                className="flex-1 text-white font-bold py-3.5 rounded-xl shadow-xl transition-all hover:brightness-110 text-sm"
                style={{ backgroundColor: 'var(--accent-primary, #4287f5)' }}
              >
                Iniciar Quiz
              </button>
            </div>
          </div>
        </div>
      ) : (
        <div className="h-screen flex flex-col font-sans bg-brand-dark text-brand-text overflow-hidden" style={{ zoom: settings.zoomLevel }}>
          <header className="bg-[#161616] text-white h-16 shrink-0 flex items-center shadow-lg z-20 border-b border-white/10 relative">
            <div className="absolute top-0 left-0 right-0 h-[2.5px]" style={{ backgroundColor: 'var(--accent-primary, #4287f5)' }}></div>
            <div className="container mx-auto px-4 flex items-center justify-between">
              {/* Lado Esquerdo: Título + Modelo + Tutorial */}
              <div className="flex items-center gap-3">
                <h1 className="text-base font-semibold truncate flex items-center gap-2">
                  <img src="/logo.svg" alt="Logo" className="w-6 h-6 object-contain" />
                  <span>{renderFormattedAppTitle(appName)}</span>
                </h1>

                {provider && model && (
                  <span className="bg-white/10 text-gray-300 text-xs font-mono font-medium px-2.5 py-0.5 rounded-md border border-white/10 shadow-xs flex items-center gap-1.5 shrink-0 hidden md:flex">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse"></span>
                    {provider === 'google-ai' ? 'Google' : provider === 'groq' ? 'Groq' : provider === 'openrouter' ? 'OpenRouter' : provider === 'openai' ? 'ChatGPT' : provider === 'claude' ? 'Claude' : provider}
                  </span>
                )}
                {game.isTutorialMode && <span className="bg-emerald-500 text-[10px] uppercase font-bold px-2 py-0.5 rounded-full">Tutorial</span>}
              </div>

              {/* Lado Direito: Ações rápidas (Tela Cheia + Configurações) */}
              <div className="flex items-center gap-2">
                {/* Alternador Tela Cheia */}
                <button
                  onClick={() => { playSound('click'); settings.toggleFullscreen(); }}
                  title={settings.isFullscreen ? 'Sair da Tela Cheia' : 'Tela Cheia'}
                  className="p-2 rounded-lg bg-white/5 hover:bg-white/10 text-gray-300 hover:text-white transition-colors border border-white/10"
                >
                  <CornersOut size={18} weight="bold" />
                </button>

                {/* Menu de Configurações Complementares */}
                <SettingsMenu
                  open={settings.isSettingsOpen}
                  onToggle={() => settings.setIsSettingsOpen(!settings.isSettingsOpen)}
                  onClose={() => settings.setIsSettingsOpen(false)}
                  soundEnabled={settings.soundEnabled}
                  onToggleSound={settings.toggleSound}
                  theme={settings.theme}
                  onThemeChange={settings.setTheme}
                  ttsMode={narration.ttsEnabled ? 'gemini' : 'off'}
                  onTtsChange={narration.handleTTSSelection}
                  ttsDisabled={!!provider && provider !== 'google-ai'}
                  zoomValue={settings.zoomLevel}
                  onZoomIn={() => settings.setZoomLevel(z => Math.min(1.5, z + 0.05))}
                  onZoomOut={() => settings.setZoomLevel(z => Math.max(0.75, z - 0.05))}
                  isFullscreen={settings.isFullscreen}
                  onToggleFullscreen={settings.toggleFullscreen}
                  onOpenGuide={() => setIsGuideOpen(true)}
                  onOpenPolicies={() => setIsPrivacyPolicyOpen(true)}
                  onGoHome={game.executeReset}
                  onLogout={() => game.setPendingAction('LOGOUT')}
                  interfaceLanguage={game.interfaceLanguage}
                  onLanguageChange={game.setInterfaceLanguage}
                />
              </div>
            </div>
          </header>

          <div className="flex-1 flex flex-col lg:flex-row overflow-hidden">
            {game.interfaceLanguage === 'libras' && (
              <div className="w-full lg:w-1/3 h-[250px] lg:h-full bg-[#05050a] relative border-b lg:border-r border-white/5 shrink-0">
                <VLibras ref={libras.vlibrasRef} active={true} mostrarLegenda={mostrarLegenda} zoom={zoomAvatar} onReady={() => setIsLibrasReady(true)} />
                {isLibrasReady && (
                  <>
                  <div className="absolute inset-y-0 left-3 flex flex-col justify-center gap-2 z-30">
                    {[{ passo: 0.2, nome: 'Aproximar avatar', sinal: '+', fim: zoomAvatar >= 2 }, { passo: -0.2, nome: 'Afastar avatar', sinal: '−', fim: zoomAvatar <= 0.6 }].map(b => (
                      <button key={b.nome} onClick={() => mudarZoom(b.passo)} disabled={b.fim} aria-label={b.nome} title={b.nome} className="rounded-full bg-black/60 text-white border border-white/10 w-10 h-10 flex items-center justify-center text-xl font-bold disabled:opacity-30">{b.sinal}</button>
                    ))}
                  </div>
                  <div className="absolute inset-y-0 right-3 flex flex-col justify-center gap-2 z-30">
                    <button onClick={() => {
                      const speeds = [0.5, 0.75, 1, 1.25, 1.5];
                      const next = speeds[(speeds.indexOf(libras.vlibrasSpeed) + 1) % speeds.length];
                      libras.setVlibrasSpeed(next);
                      libras.vlibrasRef.current?.setSpeed?.(next);
                    }} className="p-2.5 rounded-full bg-black/60 text-white border border-white/10 text-xs font-bold w-10 h-10 flex items-center justify-center">{libras.vlibrasSpeed}x</button>
                    <button onClick={() => libras.vlibrasRef.current?.nextAvatar?.()} aria-label="Trocar personagem" title="Trocar personagem" className="p-2.5 rounded-full bg-black/60 text-white border border-white/10 w-10 h-10 flex items-center justify-center">
                      <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor" className="w-5 h-5"><path strokeLinecap="round" strokeLinejoin="round" d="M15.75 6a3.75 3.75 0 11-7.5 0 3.75 3.75 0 017.5 0zM4.501 20.118a7.5 7.5 0 0114.998 0A17.933 17.933 0 0112 21.75c-2.676 0-5.216-.584-7.499-1.632z" /></svg>
                    </button>
                    <button onClick={() => { localStorage.setItem('avalia_legenda_libras', mostrarLegenda ? 'off' : 'on'); setMostrarLegenda(!mostrarLegenda); }} aria-pressed={mostrarLegenda} aria-label={mostrarLegenda ? 'Ocultar legenda' : 'Mostrar legenda'} title={mostrarLegenda ? 'Ocultar legenda' : 'Mostrar legenda'} className={`p-2.5 rounded-full bg-black/60 border border-white/10 w-10 h-10 flex items-center justify-center ${mostrarLegenda ? 'text-white' : 'text-white/40'}`}>
                      <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor" className="w-5 h-5"><path strokeLinecap="round" strokeLinejoin="round" d="M4 5h16a1 1 0 011 1v12a1 1 0 01-1 1H4a1 1 0 01-1-1V6a1 1 0 011-1zm6.5 5.5a2 2 0 100 3m7-3a2 2 0 100 3" />{!mostrarLegenda && <path strokeLinecap="round" d="M3 3l18 18" />}</svg>
                    </button>
                    <button onClick={() => libras.vlibrasRef.current?.repeat?.()} className="p-2.5 rounded-full bg-black/60 text-white border border-white/10 w-10 h-10 flex items-center justify-center">
                      <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor" className="w-5 h-5"><path strokeLinecap="round" strokeLinejoin="round" d="M16.023 9.348h4.992v-.001M2.985 19.644v-4.992m0 0h4.992m-4.993 0l3.181 3.183a8.25 8.25 0 0013.803-3.7M4.031 9.865a8.25 8.25 0 0113.803-3.7l3.181 3.182m0-4.991v4.99" /></svg>
                    </button>
                  </div>
                  </>
                )}
              </div>
            )}

            <div className="relative z-10 flex flex-col flex-1 overflow-y-auto custom-scrollbar">
              {game.loading && (
                <div className="fixed inset-0 z-[60] bg-[#121212] flex flex-col items-center justify-center animate-fade-in px-4">
                  <div className="w-16 h-16 border-4 border-gray-800 border-t-brand-blue rounded-full animate-spin mb-6"></div>
                  <h2 className="text-2xl font-bold text-gray-300 mb-2">Processando...</h2>
                  <p className="text-gray-400 italic opacity-80">"{game.loadingMessage}"</p>
                </div>
              )}

              {game.pendingAction && (
                <div className="fixed inset-0 z-[70] flex items-end justify-center !p-0 [&>div:last-child]:!rounded-b-none [&>div:last-child]:!rounded-t-3xl [&>div:last-child]:animate-fade-in-up [&>div:last-child]:before:content-[''] [&>div:last-child]:before:block [&>div:last-child]:before:w-10 [&>div:last-child]:before:h-1 [&>div:last-child]:before:rounded-full [&>div:last-child]:before:bg-white/25 [&>div:last-child]:before:mx-auto [&>div:last-child]:before:mb-3 [&>div:last-child]:before:shrink-0 bg-black/70 backdrop-blur-sm p-4">
                  <div className="bg-brand-card max-w-sm w-full rounded-2xl p-6 border border-gray-700">
                    <h3 className="text-xl font-bold mb-2">Confirmar Ação</h3>
                    <p className="text-sm opacity-70 mb-6">Deseja realmente realizar esta ação?</p>
                    <div className="flex gap-3">
                      <button onClick={() => game.setPendingAction(null)} className="flex-1 py-3 bg-brand-hover rounded-lg">Cancelar</button>
                      <button onClick={() => {
                        if (game.pendingAction === 'LOGOUT') logout();
                        else if (game.pendingAction === 'CHANGE_KEY') { game.executeReset(); game.setIsPrebuiltQuiz(false); forgetKey(); }
                        else if (game.pendingAction === 'RESET') game.executeReset();
                        else if (game.pendingAction === 'CLEAR_HISTORY') { setUsedTopics([]); localStorage.removeItem(`${storagePrefix}-used-keywords`); }
                        game.setPendingAction(null);
                      }} className="flex-1 py-3 bg-brand-blue text-white rounded-lg font-bold">Confirmar</button>
                    </div>
                  </div>
                </div>
              )}

              {game.errorDetail && (
                <div className="fixed inset-0 z-[80] flex items-end justify-center !p-0 [&>div:last-child]:!rounded-b-none [&>div:last-child]:!rounded-t-3xl [&>div:last-child]:animate-fade-in-up [&>div:last-child]:before:content-[''] [&>div:last-child]:before:block [&>div:last-child]:before:w-10 [&>div:last-child]:before:h-1 [&>div:last-child]:before:rounded-full [&>div:last-child]:before:bg-white/25 [&>div:last-child]:before:mx-auto [&>div:last-child]:before:mb-3 [&>div:last-child]:before:shrink-0 bg-black/80 backdrop-blur-sm p-4 animate-fade-in">
                  <div className="bg-brand-card max-w-md w-full rounded-2xl p-6 border border-red-500/50 shadow-2xl text-white">
                    <div className="flex items-center gap-3 mb-4 text-red-400">
                      <svg xmlns="http://www.w3.org/2000/svg" className="h-7 w-7 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
                      </svg>
                      <h3 className="text-xl font-bold">{game.errorDetail.title || "Erro no Quiz"}</h3>
                    </div>
                    <p className="text-sm text-gray-300 mb-4 leading-relaxed">{game.errorDetail.message}</p>
                    {game.errorDetail.solution && (
                      <div className="text-xs text-gray-300 bg-black/40 p-3.5 rounded-xl border border-gray-800 mb-6 font-mono">
                        {game.errorDetail.solution}
                      </div>
                    )}
                    <button
                      onClick={() => game.setErrorDetail(null)}
                      className="w-full py-3 bg-red-600 hover:bg-red-500 font-bold rounded-xl transition-colors shadow-lg"
                    >
                      Entendi
                    </button>
                  </div>
                </div>
              )}


              {game.gameState === 'SETUP' && (
                <main className="flex-1 container mx-auto px-4 py-10 max-w-2xl flex flex-col items-center">
                  {game.interfaceLanguage !== 'libras' && (
                  <div className="text-center mb-10">
                    <h2 className="text-3xl md:text-4xl font-bold text-white mb-4">Configurar Quiz</h2>
                    <p className="text-gray-400">Personalize seu desafio abaixo.</p>
                  </div>
                  )}
                  <div className="w-full" onPointerDownCapture={pararLeitura}>
                  <SetupForm 
                    appConfig={appConfig} 
                    onGenerate={game.handleGenerate} 
                    isLoading={game.loading} 
                    ttsEnabled={narration.ttsEnabled}
                    forcedStep={setupStep} 
                    onStepChange={setSetupStep}
                    usedTopics={usedTopics} 
                    onClearHistory={() => game.setPendingAction('CLEAR_HISTORY')}
                    isPrebuiltQuiz={game.isPrebuiltQuiz}
                    availableThemes={game.availableThemes} 
                    onPlayGlosa={(glosa: string, emocao?: any) => { libras.vlibrasRef.current?.play(glosa); if (emocao) libras.vlibrasRef.current?.setEmotion(emocao); }} 
                    highlightedValue={opcaoLida}
                    onFalar={(glosa: string) => libras.vlibrasRef.current?.falar(glosa)}
                    textoReduzido={game.interfaceLanguage === 'libras'}
                  />
                  </div>
                </main>
              )}

              {game.gameState === 'READY_CHECK' && (
                <ReadyCheck isVisible={true} title={game.quizData?.title || ''} onConfirm={game.handleConfirmStart} onDiscard={game.executeReset} apiKey={apiKey} />
              )}

              {game.gameState === 'COUNTDOWN' && (
                <div className="fixed inset-0 z-50 flex flex-col items-center justify-center text-white" style={{ backgroundColor: getTeamColor(game.teams[game.currentTeamIndex] || game.teams[0]) }}>
                  <div className="text-[12rem] font-black animate-ping absolute opacity-20">{game.countdownValue > 0 ? game.countdownValue : 'JÁ!'}</div>
                  <div className="text-[10rem] font-black relative z-10">{game.countdownValue > 0 ? game.countdownValue : 'JÁ!'}</div>
                </div>
              )}

              {game.gameState === 'PLAYING' && (!game.quizData || !game.quizData.questions || game.quizData.questions.length === 0) && (
                <div className="flex-1 flex items-center justify-center p-6 text-center">
                  <div className="bg-[#1a1a1a] p-8 rounded-2xl border border-white/10 max-w-sm">
                    <p className="text-gray-300 mb-4">Nenhum dado de pergunta encontrado para este quiz.</p>
                    <button onClick={game.executeReset} className="px-6 py-2.5 bg-amber-500 text-black font-bold rounded-xl">Voltar ao Início</button>
                  </div>
                </div>
              )}

              {game.gameState === 'PLAYING' && game.quizData && game.quizData.questions && game.quizData.questions.length > 0 && (
                <main className="flex-1 container mx-auto px-4 py-6 flex flex-col">
                  {/* Status Bar */}
                  <div className="flex justify-between items-center mb-6 bg-black/20 p-4 rounded-xl">
                    <div className="flex gap-4 items-center">
                      {game.teams.map((t, idx) => (
                        <div key={t.id} className={`px-4 py-1 rounded-full border-2 transition-all ${idx === game.currentTeamIndex ? 'text-white font-bold' : 'opacity-40'}`} style={{ backgroundColor: idx === game.currentTeamIndex ? getTeamColor(t) : 'transparent', borderColor: getTeamColor(t) }}>
                          {t.name}: {t.score}
                        </div>
                      ))}
                    </div>
                    <div className="flex items-center gap-4">
                      <div className="font-mono text-sm opacity-80">Pergunta {Math.min(game.currentQuestionIndex + 1, game.quizData.questions.length)}/{game.quizData.questions.length}</div>
                      {game.quizConfig?.enableTimer && (
                        <div className={`px-4 py-1.5 rounded-full font-bold text-sm shadow-md flex items-center gap-1.5 transition-all ${getTimerStyles()}`}>
                          <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor" className="w-4 h-4">
                            <path strokeLinecap="round" strokeLinejoin="round" d="M12 6v6h4.5m4.5 0a9 9 0 11-18 0 9 9 0 0118 0z" />
                          </svg>
                          <span className="font-mono">{game.timeLeft}s</span>
                        </div>
                      )}
                    </div>
                  </div>

                  <QuizCard question={game.quizData.questions[game.currentQuestionIndex] || game.quizData.questions[0]} index={Math.min(game.currentQuestionIndex, game.quizData.questions.length - 1)} total={game.quizData.questions.length}
                    timeLeft={game.timeLeft} onAnswer={game.handleAnswer} isTimeUp={game.timeLeft === 0}
                    hintsRemaining={game.hintsRemaining} onRevealHint={game.handleUseHint}
                    activeTeamName={game.teams[game.currentTeamIndex]?.name} activeTeamColor={getTeamColor(game.teams[game.currentTeamIndex])}
                    onVoid={() => game.handleReplaceQuestion(game.currentQuestionIndex)}
                    ttsConfig={narration.ttsConfig} onSkip={game.handleSkipQuestion} isSkipping={game.isSkipping} apiKey={apiKey}
                    provider={provider} model={model}
                    interfaceLanguage={game.interfaceLanguage} />
                </main>
              )}

              {game.gameState === 'ROUND_SUMMARY' && (
                <main className="flex-1 flex items-center justify-center p-6">
                  <div className="bg-brand-card p-10 rounded-3xl shadow-2xl border border-gray-700 text-center max-w-lg w-full">
                    <h2 className="text-3xl font-bold mb-8">Fim da Rodada {game.currentRound}</h2>
                    <div className="space-y-4 mb-10">
                      {game.teams.map(t => (
                        <div key={t.id} className="flex justify-between items-center p-4 bg-black/20 rounded-xl border-l-4" style={{ borderLeftColor: getTeamColor(t) }}>
                          <span className="font-bold">{t.name}</span>
                          <span className="text-2xl font-black">{t.score}</span>
                        </div>
                      ))}
                    </div>
                    <button onClick={game.handleNextRound} className="w-full py-4 text-white rounded-xl font-bold shadow-lg" style={{ backgroundColor: primaryColor }}>Próxima Rodada</button>
                  </div>
                </main>
              )}

              {game.gameState === 'FINISHED' && game.quizData && (
                <main className="flex-1 container mx-auto px-4 py-10 flex flex-col items-center">
                  <h2 className="text-4xl font-black mb-10 text-white">Partida Finalizada!</h2>

                  <div className={`w-full max-w-4xl mb-12 ${game.teams.length === 1 ? 'flex justify-center' : 'grid grid-cols-1 md:grid-cols-2 gap-6'}`}>
                    {game.teams.map(t => (
                      <div key={t.id} className={`bg-brand-card p-8 rounded-3xl border-b-8 shadow-2xl overflow-hidden ${game.teams.length === 1 ? 'w-full max-w-md' : ''}`} style={{ borderBottomColor: getTeamColor(t) }}>
                        <div className="text-sm font-bold opacity-50 uppercase mb-2">{t.name}</div>
                        <div className="text-6xl font-black mb-4">{t.score}</div>
                        <div className="flex gap-4 text-sm font-medium">
                          <span className="text-emerald-400">Acertos: {t.correctCount}</span>
                          <span className="text-red-400">Erros: {t.wrongCount}</span>
                        </div>
                      </div>
                    ))}
                  </div>

                  <div className="flex flex-wrap gap-4 justify-center">
                    <button onClick={() => game.setIsReviewing(true)} className="px-8 py-4 bg-brand-hover rounded-2xl font-bold transition-colors hover:bg-white/10">Revisar Respostas</button>
                    <button onClick={game.handleConfirmStart} className="px-8 py-4 bg-emerald-600 text-white rounded-2xl font-bold shadow-lg hover:bg-emerald-500 transition-all active:scale-95">Jogar Novamente</button>
                    <button onClick={game.executeReset} className="px-8 py-4 text-white rounded-2xl font-bold shadow-lg hover:opacity-90 transition-all active:scale-95" style={{ backgroundColor: primaryColor }}>Menu Inicial</button>
                  </div>

                  {game.isReviewing && (
                    <div className="fixed inset-0 z-[80] bg-[#0a0a0a] p-4 md:p-10 flex flex-col animate-fade-in">
                      <div className="flex justify-between items-center mb-8">
                        <h2 className="text-2xl font-bold">Revisão: Pergunta {game.reviewIndex + 1}</h2>
                        <button onClick={() => game.setIsReviewing(false)} className="p-2 bg-white/10 rounded-full hover:bg-white/20 transition-all">
                          <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor" className="w-6 h-6"><path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" /></svg>
                        </button>
                      </div>
                      <div className="flex-1 flex items-center justify-center">
                        <QuizCard question={game.quizData.questions[game.reviewIndex]} index={game.reviewIndex} total={game.quizData.questions.length}
                          showAnswerKey={true} forceSelectedOption={typeof game.userAnswers[game.reviewIndex] === 'number' ? game.userAnswers[game.reviewIndex] as number : null}
                          ttsConfig={narration.ttsConfig} apiKey={apiKey} interfaceLanguage={game.interfaceLanguage} />
                      </div>
                      <div className="flex justify-between mt-8 pb-4">
                        <button onClick={() => game.setReviewIndex(i => Math.max(0, i - 1))} disabled={game.reviewIndex === 0} className="px-8 py-3 bg-brand-hover rounded-xl disabled:opacity-20 hover:bg-white/10 transition-colors">Anterior</button>
                        <button onClick={() => game.setReviewIndex(i => Math.min(game.quizData!.questions.length - 1, i + 1))} disabled={game.reviewIndex === game.quizData.questions.length - 1} className="px-8 py-3 bg-brand-hover rounded-xl disabled:opacity-20 hover:bg-white/10 transition-colors">Próxima</button>
                      </div>
                    </div>
                  )}
                </main>
              )}

              {/* FOOTER */}
              <footer className="w-full shrink-0 py-6 text-center text-[10px] opacity-40 hover:opacity-100 transition-opacity flex flex-col gap-1 border-t border-white/5 font-sans mt-auto">
                <div className="flex flex-col gap-0.5">
                  <span>Versão: {appConfig?.version || '1.4.96'}{isCanary ? ' (Canary)' : ''}</span>
                  <span>Copyright © Paulo Jacomelli 2026</span>
                </div>

              </footer>
            </div>
          </div>

          {game.gameState === 'SETUP' && (
            <nav aria-label="Navegação principal" className="shrink-0 bg-[#161616] border-t border-white/10 pb-[env(safe-area-inset-bottom)] z-20">
              <ul className="max-w-md mx-auto grid grid-cols-4">
                {[
                  { label: 'Criar', active: !game.isPrebuiltQuiz, onClick: () => game.setIsPrebuiltQuiz(false), path: 'M9.813 15.904L9 18.75l-.813-2.846a4.5 4.5 0 00-3.09-3.09L2.25 12l2.846-.813a4.5 4.5 0 003.09-3.09L9 5.25l.813 2.846a4.5 4.5 0 003.09 3.09L15.75 12l-2.846.813a4.5 4.5 0 00-3.09 3.09zM18.259 8.715L18 9.75l-.259-1.035a3.375 3.375 0 00-2.455-2.456L14.25 6l1.036-.259a3.375 3.375 0 002.455-2.456L18 2.25l.259 1.035a3.375 3.375 0 002.456 2.456L21.75 6l-1.035.259a3.375 3.375 0 00-2.456 2.456z' },
                  { label: 'Biblioteca', active: game.isPrebuiltQuiz, onClick: () => { game.handlePlayPrebuilt(); }, path: 'M12 6.042A8.967 8.967 0 006 3.75c-1.052 0-2.062.18-3 .512v14.25A8.987 8.987 0 016 18c2.305 0 4.408.867 6 2.292m0-14.25a8.966 8.966 0 016-2.292c1.052 0 2.062.18 3 .512v14.25A8.987 8.987 0 0018 18a8.967 8.967 0 00-6 2.292m0-14.25v14.25' },
                  { label: 'Alterar chave', active: false, onClick: () => game.setPendingAction('CHANGE_KEY'), path: 'M15.75 5.25a3 3 0 013 3m3 0a6 6 0 01-7.029 5.912c-.563-.097-1.159.026-1.563.43L10.5 17.25H8.25v2.25H6v2.25H2.25v-2.818c0-.597.237-1.17.659-1.591l6.499-6.499c.404-.404.527-1 .43-1.563A6 6 0 1121.75 8.25z' },
                  { label: 'Sair', active: false, onClick: () => game.setPendingAction('LOGOUT'), path: 'M15.75 9V5.25A2.25 2.25 0 0013.5 3h-6a2.25 2.25 0 00-2.25 2.25v13.5A2.25 2.25 0 007.5 21h6a2.25 2.25 0 002.25-2.25V15m3 0l3-3m0 0l-3-3m3 3H9' }
                ].map(item => (
                  <li key={item.label}>
                    <button
                      type="button"
                      aria-current={item.active ? 'page' : undefined}
                      onClick={() => { playSound('click'); item.onClick(); }}
                      className={`w-full flex flex-col items-center gap-1 py-2.5 text-[11px] font-bold transition-all active:scale-95 cursor-pointer ${item.active ? 'text-white' : 'text-gray-500 hover:text-gray-300'}`}
                    >
                      <span className="px-4 py-1 rounded-full transition-all" style={item.active ? { backgroundColor: 'var(--accent-primary, #4287f5)' } : undefined}>
                        <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.8} stroke="currentColor" className="w-5 h-5"><path strokeLinecap="round" strokeLinejoin="round" d={item.path} /></svg>
                      </span>
                      {item.label}
                    </button>
                  </li>
                ))}
              </ul>
            </nav>
          )}
        </div>
      )}

      {/* Footer / Floating Next */}
      {game.gameState === 'PLAYING' && game.isCurrentQuestionAnswered && (
        <div className="fixed bottom-8 right-8 z-50 animate-fade-in-up">
          <button onClick={game.handleNextQuestion} className="bg-brand-blue text-white font-bold py-4 px-10 rounded-full shadow-2xl hover:scale-105 active:scale-95 transition-all flex items-center gap-3">
            Avançar
            <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={2.5} stroke="currentColor" className="w-5 h-5"><path strokeLinecap="round" strokeLinejoin="round" d="M13.5 4.5L21 12m0 0l-7.5 7.5M21 12H3" /></svg>
          </button>
        </div>
      )}

      <CookieBanner onOpenPrivacy={() => setIsPrivacyPolicyOpen(true)} />
      <PrivacyPolicyModal isOpen={isPrivacyPolicyOpen} onClose={() => setIsPrivacyPolicyOpen(false)} appName={appName} />
      <TourOverlay steps={TOUR_STEPS} isOpen={isGuideOpen} onClose={() => setIsGuideOpen(false)} onComplete={() => { setIsGuideOpen(false); game.handleStartTutorial(); }} />
    </div>
  );
}


import React, { useState, useEffect, useRef } from 'react';
import { GoogleGenAI, Type } from "@google/genai";
import { QuizQuestion, TTSConfig, EvaluationResult, AiProvider } from '@avalia/core';
import { playSound, startLoadingDrone, stopLoadingDrone } from '@avalia/services';
import { speakText, stopSpeech, isSpeaking, getQuestionReadAloudText } from '@avalia/services';
import { SettingsMenu, ThemeMode, VLibras, VLibrasTest, QuizOptions } from '@avalia/design-system';
import { askAiAboutQuestion, evaluateFreeResponse, LiveApiSession, LiveSessionPhase, logTelemetryEvent } from '@avalia/services';

/**
 * Converte marcadores simples de Markdown (**negrito**, *itálico*) em elementos JSX seguros.
 */
const renderFormattedMarkdown = (text: string) => {
  if (!text) return null;

  // Split por blocos de negrito **texto**
  const parts = text.split(/(\*\*.*?\*\*|\*.*?\*)/g);
  return parts.map((part, i) => {
    if (part.startsWith('**') && part.endsWith('**')) {
      return <strong key={i} className="font-bold text-yellow-300 dark:text-yellow-200">{part.slice(2, -2)}</strong>;
    }
    if (part.startsWith('*') && part.endsWith('*')) {
      return <em key={i} className="italic">{part.slice(1, -1)}</em>;
    }
    return part;
  });
};

interface QuizCardProps {
  question: QuizQuestion;
  index: number;
  total: number;
  showAnswerKey?: boolean;
  timeLeft?: number;
  onAnswer?: (result: { score: number, isCorrect: boolean, selectedIndex?: number | null, textAnswer?: string }) => void;
  forceSelectedOption?: number | null;
  isTimeUp?: boolean;
  hintsRemaining?: number; 
  onRevealHint?: () => void;
  activeTeamName?: string;
  activeTeamColor?: string;
  ttsConfig?: TTSConfig;
  allowAskAi?: boolean;
  allowStandardHint?: boolean;
  onSkip?: () => void;
  isSkipping?: boolean;
  onVoid?: () => void;
  isVoided?: boolean;
  apiKey?: string | null;
  provider?: AiProvider;
  model?: string;
  interfaceLanguage?: 'pt' | 'libras';
  openEndedMode?: 'normal' | 'live';
}

export const QuizCard: React.FC<QuizCardProps> = ({ 
  question, 
  index, 
  total, 
  showAnswerKey = false,
  timeLeft,
  onAnswer,
  forceSelectedOption = null,
  isTimeUp = false,
  hintsRemaining = -1,
  onRevealHint,
  activeTeamName,
  activeTeamColor,
  ttsConfig,
  allowAskAi = false,
  allowStandardHint = true,
  onSkip,
  isSkipping = false,
  onVoid,
  isVoided = false,
  apiKey,
  provider = 'google-ai',
  model,
  interfaceLanguage = 'pt',
  openEndedMode = 'normal',
}) => {
  const [internalSelectedOption, setInternalSelectedOption] = useState<number | null>(null);
  const [hasConfirmed, setHasConfirmed] = useState(false);
  const [textAnswer, setTextAnswer] = useState('');
  const [isRecording, setIsRecording] = useState(false);
  const [isEvaluating, setIsEvaluating] = useState(false);
  const [evaluationResult, setEvaluationResult] = useState<EvaluationResult | null>(null);
  const recognitionRef = useRef<any>(null);
  const [showAskAi, setShowAskAi] = useState(false);
  const [askInput, setAskInput] = useState('');
  const [chatMessages, setChatMessages] = useState<{ id: string; role: 'user' | 'assistant'; content: string }[]>([]);
  const [isAskLoading, setIsAskLoading] = useState(false);
  const [showSkipConfirmModal, setShowSkipConfirmModal] = useState(false);
  const [showHintConfirmModal, setShowHintConfirmModal] = useState(false);
  const [showHintOptions, setShowHintOptions] = useState(false);
  const [activeHint, setActiveHint] = useState<string | null>(null);
  const [notificacao, setNotificacao] = useState<{ tipo: 'erro' | 'info'; mensagem: string } | null>(null);
  const notificacaoTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // --- Live Mode State ---
  const [livePhase, setLivePhase] = useState<LiveSessionPhase>('idle');
  const [liveTranscript, setLiveTranscript] = useState('');
  const [liveModelTranscript, setLiveModelTranscript] = useState('');
  const liveSessionRef = useRef<LiveApiSession | null>(null);

  const selectedOption = forceSelectedOption !== null ? forceSelectedOption : internalSelectedOption;
  const isMultipleChoice = question.options && question.options.length > 0;
  const isAnsweredOrFinished = hasConfirmed || isTimeUp || showAnswerKey || !!evaluationResult || forceSelectedOption !== null;

  useEffect(() => {
    setInternalSelectedOption(null);
    setHasConfirmed(false);
    setShowHintOptions(false);
    setActiveHint(null);
    setShowAskAi(false);
    setAskInput('');
    setChatMessages([]);
    setTextAnswer('');
    setEvaluationResult(null);
    setIsEvaluating(false);
    setIsRecording(false);
    // Live mode reset
    setLivePhase('idle');
    setLiveTranscript('');
    setLiveModelTranscript('');
    if (liveSessionRef.current) { liveSessionRef.current.stop(); liveSessionRef.current = null; }
    if (notificacaoTimeoutRef.current) {
      clearTimeout(notificacaoTimeoutRef.current);
      notificacaoTimeoutRef.current = null;
    }
  }, [question?.id]);

  useEffect(() => {
    return () => {
      if (notificacaoTimeoutRef.current) clearTimeout(notificacaoTimeoutRef.current);
    };
  }, []);

  const exibirNotificacao = (mensagem: string, tipo: 'erro' | 'info' = 'erro') => {
    if (notificacaoTimeoutRef.current) clearTimeout(notificacaoTimeoutRef.current);
    setNotificacao({ tipo, mensagem });
    notificacaoTimeoutRef.current = setTimeout(() => {
      setNotificacao(null);
      notificacaoTimeoutRef.current = null;
    }, 3500);
  };

  useEffect(() => {
    if (isAskLoading || isEvaluating || isSkipping) startLoadingDrone();
    else stopLoadingDrone();
  }, [isAskLoading, isEvaluating, isSkipping]);

  // --- Live Mode: Gemini Live API ---
  const startLiveSession = () => {
    if (!apiKey) {
      exibirNotificacao('API Key necessária para o modo Live.', 'info');
      return;
    }
    if (liveSessionRef.current) { liveSessionRef.current.stop(); liveSessionRef.current = null; }
    setLivePhase('connecting');
    setLiveTranscript('');
    setLiveModelTranscript('');

    const session = new LiveApiSession({
      onPhaseChange: (phase) => setLivePhase(phase),
      onTranscript: (text) => setLiveTranscript(text),
      onModelTranscript: (text) => setLiveModelTranscript(text),
      onEvaluationReady: async (transcript) => {
        setTextAnswer(transcript);
        setIsEvaluating(true);
        try {
          const result = await evaluateFreeResponse(
            apiKey,
            question.question,
            question.correctAnswerText || '',
            transcript,
            provider
          );
          setEvaluationResult(result);
          if (onAnswer) onAnswer({ score: result.score, isCorrect: result.isCorrect, textAnswer: transcript });
        } catch {
          exibirNotificacao('Erro ao avaliar resposta. Tente novamente.');
          setLivePhase('idle');
        } finally {
          setIsEvaluating(false);
        }
      },
      onError: (msg) => exibirNotificacao(msg, 'erro'),
    });

    liveSessionRef.current = session;
    const liveModel = localStorage.getItem('gemini_live_model') || undefined;
    session.start(apiKey, question.question, liveModel);
  };

  useEffect(() => {
    const isLive = openEndedMode === 'live';
    const isOpenEnded = !(question.options && question.options.length > 0);
    if (!isLive || !isOpenEnded || evaluationResult) return;

    startLiveSession();

    return () => {
      if (liveSessionRef.current) { liveSessionRef.current.stop(); liveSessionRef.current = null; }
    };
  }, [question.id, openEndedMode]);

  useEffect(() => {
    if (isTimeUp && !hasConfirmed && !showAnswerKey) handleConfirm();
  }, [isTimeUp, hasConfirmed, showAnswerKey]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const tagName = (e.target as HTMLElement).tagName;
      if (tagName === 'INPUT' || tagName === 'TEXTAREA') return;
      if (isAnsweredOrFinished || isSkipping) return;
      const key = e.key.toLowerCase();
      if ((key === 'enter' || key === ' ') && internalSelectedOption !== null && !hasConfirmed && isMultipleChoice) {
          e.preventDefault();
          handleConfirm();
          return;
      }
      if (!isMultipleChoice) return;
      const mapping: Record<string, number> = { '1': 0, 'a': 0, '2': 1, 'b': 1, '3': 2, 'c': 2, '4': 3, 'd': 3 };
      if (mapping[key] !== undefined && mapping[key] < question.options.length) handleSelect(mapping[key]);
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [showAnswerKey, internalSelectedOption, hasConfirmed, isAnsweredOrFinished, isSkipping, isMultipleChoice, question.options.length]);

  const handleSelect = (idx: number) => {
    if (isAnsweredOrFinished || isSkipping) return; 
    playSound('click');
    setInternalSelectedOption(idx);
  };

  const handleConfirm = () => {
    if (internalSelectedOption === null && !isTimeUp) return;
    if (hasConfirmed) return; 
    setHasConfirmed(true);
    const idx = internalSelectedOption;
    const isCorrect = idx !== null && idx === question.correctAnswerIndex;
    if (onAnswer) onAnswer({ score: isCorrect ? 1 : 0, isCorrect, selectedIndex: idx });
  };

  const handleSubmitFreeResponse = async () => {
    if (!textAnswer.trim() || isEvaluating || isSkipping || evaluationResult || !apiKey) return;
    setIsEvaluating(true);
    playSound('click');
    try {
      const result = await evaluateFreeResponse(apiKey, question.question, question.correctAnswerText || '', textAnswer, provider, model || '');
      setEvaluationResult(result);
      if (onAnswer) onAnswer({ score: result.score, isCorrect: result.isCorrect, textAnswer: textAnswer });
    } catch (e: any) {
      console.error("Erro ao avaliar resposta livre:", e);
      exibirNotificacao(e?.message || 'Erro ao avaliar resposta. Tente novamente.');
    } finally {
      setIsEvaluating(false);
    }
  };

  const toggleRecording = () => {
    if (isRecording) {
      if (recognitionRef.current) recognitionRef.current.stop();
      setIsRecording(false);
      return;
    }
    const SpeechRecognition = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRecognition) {
      exibirNotificacao('Seu navegador não suporta entrada de voz.', 'info');
      return;
    }
    const recognition = new SpeechRecognition();
    recognition.lang = 'pt-BR';
    recognition.continuous = false;
    recognition.interimResults = false;
    recognition.onstart = () => setIsRecording(true);
    recognition.onend = () => setIsRecording(false);
    recognition.onresult = (event: any) => {
      const transcript = event.results[0][0].transcript;
      setTextAnswer(prev => prev + (prev ? ' ' : '') + transcript);
    };
    recognition.onerror = () => setIsRecording(false);
    recognitionRef.current = recognition;
    recognition.start();
  };

  const handleMainHelpClick = () => {
    if (hintsRemaining === 0 && !activeHint && !showAskAi) return;
    if (allowStandardHint && allowAskAi) {
      setShowHintOptions(!showHintOptions);
      playSound('click');
    } else if (allowStandardHint) activateStandardHint();
    else if (allowAskAi) activateChat();
  };

  const activateStandardHint = () => {
    if (hintsRemaining === 0 && !activeHint) return;
    setShowHintConfirmModal(true);
  };

  const confirmAndShowStandardHint = () => {
    playSound('click');
    setActiveHint(question.hint);
    setShowHintOptions(false);
    setShowAskAi(false);
    setShowHintConfirmModal(false);
    if (onRevealHint) onRevealHint();
  };

  const activateChat = () => {
    if (hintsRemaining === 0 && !showAskAi) return;
    playSound('click');
    setShowAskAi(true);
    setActiveHint(null);
    setShowHintOptions(false);
    if (onRevealHint) onRevealHint();
  };

  const handleSubmitAskAi = async (e: React.FormEvent) => {
    e.preventDefault();
    const query = askInput.trim();
    if (!query || !apiKey) return;

    const userMsgId = Date.now().toString();
    const userMsg = { id: userMsgId, role: 'user' as const, content: query };
    const currentHistory = [...chatMessages, userMsg];

    setChatMessages(currentHistory);
    setAskInput('');
    setIsAskLoading(true);
    playSound('click');

    try {
      const response = await askAiAboutQuestion(
        apiKey, 
        question, 
        query, 
        provider, 
        model || '',
        'Avalia Quiz',
        chatMessages.map(m => ({ role: m.role, content: m.content }))
      );
      setChatMessages(prev => [...prev, { id: (Date.now() + 1).toString(), role: 'assistant', content: response }]);

      logTelemetryEvent({
        eventType: 'ai_chat_response',
        appName: 'Avalia Quiz',
        title: `Chat com IA: "${query.slice(0, 40)}${query.length > 40 ? '...' : ''}"`,
        errorCode: '200',
        questionId: question.id,
        aiModel: `${provider || 'desconhecido'}/${model || 'desconhecido'}`
      }).catch(e => console.warn("Falha ao registrar telemetria do chat:", e));
    } catch (error: any) {
      const errorMsg = error?.message || "Desculpe, não consegui conectar ao chat agora. Verifique a cota ou chave de API.";
      setChatMessages(prev => [...prev, { id: (Date.now() + 1).toString(), role: 'assistant', content: errorMsg }]);
    } finally {
      setIsAskLoading(false);
    }
  };

  const handleReadAloud = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!ttsConfig) return;
    if (isSpeaking()) stopSpeech();
    else {
      const textToRead = getQuestionReadAloudText(question, activeTeamName);
      speakText(textToRead, ttsConfig, apiKey || undefined, question.audioBase64, provider);
    }
  };

  const getOptionStyle = (optIndex: number) => {
    const baseStyle = "group w-full p-3 md:p-4 rounded-lg text-left transition-all duration-200 text-sm md:text-base relative flex items-center";
    if (showAnswerKey) {
      if (optIndex === question.correctAnswerIndex) return `${baseStyle} bg-green-900/30 border border-green-700 text-green-300`;
      if (optIndex === selectedOption && selectedOption !== question.correctAnswerIndex) return `${baseStyle} bg-red-900/30 border border-red-700 text-red-300`;
      return `${baseStyle} bg-brand-card border border-transparent opacity-50`;
    }
    if (hasConfirmed || isTimeUp) {
       if (optIndex === question.correctAnswerIndex) return `${baseStyle} bg-green-900/40 border border-green-600 text-green-200`;
       if (optIndex === selectedOption && selectedOption !== question.correctAnswerIndex) return `${baseStyle} bg-red-900/40 border border-red-800 text-red-200`;
       return `${baseStyle} bg-brand-card border border-transparent opacity-40`;
    }
    if (internalSelectedOption === optIndex) return `${baseStyle} bg-brand-blue text-white shadow-md transform scale-[1.01] border border-transparent`;
    return `${baseStyle} bg-brand-card hover:bg-brand-hover text-brand-text border border-transparent hover:border-gray-500/50 ${isSkipping ? 'opacity-50 cursor-not-allowed' : ''}`;
  };

  return (
    <div className="w-full max-w-3xl mx-auto flex flex-col h-full justify-center relative p-2 md:p-0">
      {notificacao && (
        <div className={`absolute top-2 right-2 z-40 px-3 py-2 rounded-lg text-[10px] font-bold shadow-lg border ${notificacao.tipo === 'erro' ? 'bg-red-900/80 border-red-700 text-red-100' : 'bg-brand-card border-gray-600 text-gray-200'}`}>
          {notificacao.mensagem}
        </div>
      )}
      
      {isVoided && (
         <div className="absolute inset-0 z-30 bg-black/60 backdrop-blur-sm flex flex-col items-center justify-center rounded-2xl animate-fade-in pointer-events-none">
            <div className="bg-red-600/90 text-white px-8 py-4 rounded-lg shadow-2xl border border-red-400 transform -rotate-2">
               <h2 className="text-2xl font-black uppercase tracking-widest border-2 border-white p-2">Questão Anulada</h2>
               <p className="text-center text-sm font-medium mt-1">Ponto Atribuído</p>
            </div>
         </div>
      )}

      {activeTeamName && !showAnswerKey && (
        <div className="mb-4 inline-block self-start text-white px-3 py-1 rounded-full text-xs font-bold uppercase tracking-wider animate-fade-in shadow-sm"
          style={{ backgroundColor: activeTeamColor || 'var(--accent-primary)' }}>
          Vez de: {activeTeamName}
        </div>
      )}

      <div className="mb-6 flex items-start gap-4 group/header relative z-10">
        <span className="font-mono mt-1 text-sm opacity-50">{index + 1}.</span>
        <div className="flex-1">
          <h3 className="text-lg md:text-2xl font-medium text-brand-text leading-relaxed">
            {interfaceLanguage === 'pt' ? question.question : (
              <div id="libras-player-container-target" className="w-full h-[300px] md:h-[400px] bg-brand-card/30 rounded-xl flex items-center justify-center overflow-hidden border border-white/5 animate-fade-in">
                <div className="text-[10px] opacity-20 uppercase tracking-widest">Aguardando Sinalização...</div>
              </div>
            )}
          </h3>
          {isAnsweredOrFinished && <span className="block mt-2 text-sm opacity-50 italic animate-fade-in">Ref: {question.reference}</span>}
          {showAnswerKey && !isMultipleChoice && (
             <div className="mt-2 text-sm text-green-300 bg-green-900/20 p-2 rounded">
                <strong>Solução Oficial:</strong> {question.correctAnswerText}
             </div>
          )}
        </div>
        
        {ttsConfig?.enabled && (
           <button onClick={handleReadAloud} className="opacity-50 hover:opacity-100 p-2 rounded-full hover:bg-brand-hover transition-all shrink-0" title="Ler em voz alta">
             <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor" className="w-5 h-5">
               <path strokeLinecap="round" strokeLinejoin="round" d="M19.114 5.636a9 9 0 010 12.728M16.463 8.288a5.25 5.25 0 010 7.424M6.75 8.25l4.72-4.72a.75.75 0 011.28.53v15.88a.75.75 0 01-1.28.53l-4.72-4.72H4.51c-.88 0-1.704-.507-1.938-1.354A9.01 9.01 0 012.25 12c0-.83.112-1.633.322-2.396C2.806 8.756 3.63 8.25 4.51 8.25H6.75z" /></svg>
           </button>
        )}
      </div>

      <div className="pl-0 md:pl-8 min-h-[150px] relative z-10">
        {isMultipleChoice ? (
          <QuizOptions
            question={question}
            selectedOption={selectedOption}
            internalSelectedOption={internalSelectedOption}
            showAnswerKey={showAnswerKey}
            hasConfirmed={hasConfirmed}
            isTimeUp={isTimeUp}
            isSkipping={isSkipping}
            isVoided={isVoided}
            isAnsweredOrFinished={isAnsweredOrFinished}
            activeTeamColor={activeTeamColor}
            onSelect={handleSelect}
            onConfirm={handleConfirm}
            onHover={() => playSound('hover')}
          />
        ) : openEndedMode === 'live' ? (
          // --- LIVE MODE UI ---
          <div className="space-y-4 animate-fade-in">
            {!evaluationResult && !showAnswerKey ? (
              <div className="flex flex-col items-center justify-center py-8 gap-6">
                {(livePhase === 'connecting') && (
                  <div className="flex flex-col items-center gap-3 animate-fade-in">
                    <div className="w-4 h-4 border-2 border-brand-blue border-t-transparent rounded-full animate-spin"></div>
                    <p className="text-sm text-gray-400">Conectando ao modo Live...</p>
                  </div>
                )}
                {livePhase === 'speaking' && (
                  <div className="flex flex-col items-center gap-3 animate-fade-in">
                    <div className="w-16 h-16 rounded-full bg-brand-blue/10 flex items-center justify-center">
                      <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor" className="w-8 h-8 text-brand-blue animate-pulse">
                        <path strokeLinecap="round" strokeLinejoin="round" d="M19.114 5.636a9 9 0 010 12.728M16.463 8.288a5.25 5.25 0 010 7.424M6.75 8.25l4.72-4.72a.75.75 0 011.28.53v15.88a.75.75 0 01-1.28.53l-4.72-4.72H4.51c-.88 0-1.704-.507-1.938-1.354A9.01 9.01 0 012.25 12c0-.83.112-1.633.322-2.396C2.806 8.756 3.63 8.25 4.51 8.25H6.75z" />
                      </svg>
                    </div>
                    <p className="text-sm text-gray-400">Lendo a pergunta...</p>
                    {liveModelTranscript && (
                      <p className="text-xs text-gray-500 italic max-w-xs text-center">{liveModelTranscript}</p>
                    )}
                  </div>
                )}
                {livePhase === 'listening' && (
                  <div className="flex flex-col items-center gap-4 animate-fade-in w-full">
                    <div className="w-16 h-16 rounded-full bg-red-600/10 border-2 border-red-500 flex items-center justify-center animate-pulse">
                      <svg xmlns="http://www.w3.org/2000/svg" fill="currentColor" viewBox="0 0 24 24" className="w-8 h-8 text-red-400">
                        <path d="M12 18.75a6 6 0 006-6v-1.5m-6 7.5a6 6 0 01-6-6v-1.5m6 7.5v3.75m-3.75 0h7.5M12 15.75a3 3 0 01-3-3V4.5a3 3 0 116 0v8.25a3 3 0 01-3 3z" />
                      </svg>
                    </div>
                    <p className="text-sm text-red-400 font-bold tracking-wide">Ouvindo...</p>
                    {liveTranscript && (
                      <div className="w-full bg-brand-hover border border-gray-600 rounded-lg p-4 text-sm italic text-gray-300 min-h-[60px]">
                        {liveTranscript}
                      </div>
                    )}
                  </div>
                )}
                {livePhase === 'processing' && (
                  <div className="flex flex-col items-center gap-3 animate-fade-in">
                    <div className="w-4 h-4 border-2 border-brand-blue border-t-transparent rounded-full animate-spin"></div>
                    <p className="text-sm text-gray-400">Avaliando resposta...</p>
                    {liveTranscript && <p className="text-xs text-gray-500 italic max-w-xs text-center">"{liveTranscript}"</p>}
                  </div>
                )}
                {(livePhase === 'idle' || livePhase === 'error') && (
                  <div className="flex flex-col items-center gap-3 animate-fade-in">
                    <p className="text-sm text-gray-500">Nenhuma resposta detectada.</p>
                    <button onClick={startLiveSession} className="flex items-center gap-2 px-5 py-2 bg-brand-blue text-white rounded-full text-sm font-bold hover:bg-opacity-90 transition-all">
                      <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor" className="w-4 h-4"><path strokeLinecap="round" strokeLinejoin="round" d="M12 18.75a6 6 0 006-6v-1.5m-6 7.5a6 6 0 01-6-6v-1.5m6 7.5v3.75m-3.75 0h7.5M12 15.75a3 3 0 01-3-3V4.5a3 3 0 116 0v8.25a3 3 0 01-3 3z" /></svg>
                      Tentar novamente
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <div className="bg-brand-card p-4 md:p-6 rounded-lg border border-gray-700">
                <div className="text-sm opacity-60 mb-2">Sua resposta (voz):</div>
                <div className="mb-4 italic">"{textAnswer}"</div>
                {evaluationResult && (
                  <div className={`p-4 rounded border ${evaluationResult.score > 0.6 ? 'bg-green-900/20 border-green-800' : 'bg-red-900/20 border-red-800'}`}>
                    <div className="flex justify-between items-center mb-2">
                      <span className="font-bold">{evaluationResult.score > 0.6 ? 'Correto' : 'Incorreto'}</span>
                      <span className="text-sm font-mono bg-black/30 px-2 py-1 rounded">Nota: {(evaluationResult.score * 100).toFixed(0)}%</span>
                    </div>
                    <p className="text-sm">{evaluationResult.feedback}</p>
                  </div>
                )}
                {showAnswerKey && (
                  <div className="mt-4 pt-4 border-t border-gray-700/50 text-sm">
                    <span className="font-bold text-brand-blue">Solução Oficial:</span> {question.correctAnswerText}
                  </div>
                )}
              </div>
            )}
          </div>
        ) : (
          // --- NORMAL MODE UI ---
          <div className="space-y-4 animate-fade-in">
              {!evaluationResult && !showAnswerKey ? (
                <>
                    <div className="relative animate-fade-in">
                      <textarea value={textAnswer} onChange={(e) => setTextAnswer(e.target.value)} placeholder="Digite sua resposta aqui..." className="w-full h-32 md:h-40 bg-brand-hover border border-gray-600 rounded-lg p-4 text-sm md:text-base focus:ring-2 focus:ring-brand-blue outline-none resize-none" disabled={isEvaluating || isTimeUp || isSkipping} autoFocus />
                      <button onClick={toggleRecording} className={`absolute bottom-4 right-4 p-2 rounded-full transition-all ${isRecording ? 'bg-red-600 animate-pulse text-white' : 'bg-brand-card text-gray-400 hover:text-brand-blue'}`} title="Falar resposta (Ditado)" disabled={isEvaluating || isTimeUp || isSkipping}>
                        <svg xmlns="http://www.w3.org/2000/svg" fill={isRecording ? "currentColor" : "none"} viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor" className="w-5 h-5">
                          <path strokeLinecap="round" strokeLinejoin="round" d="M12 18.75a6 6 0 006-6v-1.5m-6 7.5a6 6 0 01-6-6v-1.5m6 7.5v3.75m-3.75 0h7.5M12 15.75a3 3 0 01-3-3V4.5a3 3 0 116 0v8.25a3 3 0 01-3 3z" />
                        </svg>
                      </button>
                    </div>
                     <div className="flex justify-end mt-4">
                         <button onClick={handleSubmitFreeResponse} disabled={!textAnswer.trim() || isEvaluating || isTimeUp || isSkipping} className="px-6 py-2 bg-brand-blue text-white rounded-lg font-bold hover:bg-opacity-90 disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-2">
                         {isEvaluating ? <><div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin"></div> Avaliando...</> : 'Confirmar e Enviar'}
                         </button>
                     </div>
                </>
              ) : (
                <div className="bg-brand-card p-4 md:p-6 rounded-lg border border-gray-700">
                   <div className="text-sm opacity-60 mb-2">Sua resposta:</div>
                   <div className="mb-4 italic">"{textAnswer || (forceSelectedOption as any)}"</div>
                   {evaluationResult && (
                     <div className={`p-4 rounded border ${evaluationResult.score > 0.6 ? 'bg-green-900/20 border-green-800' : 'bg-red-900/20 border-red-800'}`}>
                       <div className="flex justify-between items-center mb-2">
                         <span className="font-bold">{evaluationResult.score > 0.6 ? 'Correto' : 'Incorreto'}</span>
                         <span className="text-sm font-mono bg-black/30 px-2 py-1 rounded">Nota: {(evaluationResult.score * 100).toFixed(0)}%</span>
                       </div>
                       <p className="text-sm">{evaluationResult.feedback}</p>
                     </div>
                   )}
                   {showAnswerKey && (
                      <div className="mt-4 pt-4 border-t border-gray-700/50 text-sm">
                         <span className="font-bold text-brand-blue">Solução Oficial:</span> {question.correctAnswerText}
                      </div>
                   )}
                </div>
              )}
          </div>
        )}
      </div>

      {isAnsweredOrFinished && !showAnswerKey && (
         <div className="pl-0 md:pl-8 mt-6 animate-fade-in space-y-4 relative z-10">
           {isMultipleChoice && (
             <p className={`text-sm font-medium ${selectedOption === question.correctAnswerIndex ? 'text-green-400' : 'text-red-400'}`}>
               {isTimeUp && selectedOption === null ? 'Tempo Esgotado' : (selectedOption === question.correctAnswerIndex ? 'Resposta Correta' : 'Resposta Incorreta')}
             </p>
           )}
           {question.explanation && (
              <div className="bg-brand-hover/50 p-4 rounded-lg border-l-4 border-brand-blue text-sm leading-relaxed text-brand-text opacity-90">
                  <strong className="block text-xs uppercase tracking-wider opacity-60 mb-1">Por que?</strong>
                  {renderFormattedMarkdown(question.explanation)}
              </div>
           )}
           <div className="flex gap-2">
              <button onClick={() => { setShowAskAi(true); playSound('click'); }} className="text-xs bg-brand-card hover:bg-brand-hover border border-gray-600 px-3 py-2 rounded-lg flex items-center gap-2 transition-colors">
                <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor" className="w-4 h-4 text-brand-blue"><path strokeLinecap="round" strokeLinejoin="round" d="M9.879 7.519c1.171-1.025 3.071-1.025 4.242 0 1.172 1.025 1.172 2.687 0 3.712-.203.179-.43.322-.67.442-.745.361-1.45.999-1.45 1.827v.75M21 12a9 9 0 11-18 0 9 9 0 0118 0zm-9 5.25h.008v.008H12v-.008z" /></svg>
                Tirar Dúvida
              </button>
           </div>
         </div>
      )}
      
      {!isAnsweredOrFinished && (
        <div className="pl-0 md:pl-8 mt-6 relative z-10">
          <div className="flex items-center gap-2 md:gap-4 flex-wrap">
            {(allowStandardHint || allowAskAi) && (
               <div className="relative">
                  <button onClick={handleMainHelpClick} onMouseEnter={() => !isSkipping && playSound('hover')} disabled={(hintsRemaining === 0 && !activeHint && !showAskAi) || isSkipping || isEvaluating} className={`flex items-center text-sm py-2 px-4 rounded-full bg-brand-card border border-gray-700 hover:border-brand-blue transition-colors ${(hintsRemaining === 0 && !activeHint && !showAskAi) || isSkipping || 'opacity-80 hover:opacity-100 shadow-sm'}`}>
                    <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor" className="w-4 h-4 mr-2"><path strokeLinecap="round" strokeLinejoin="round" d="M12 18v-5.25m0 0a6.01 6.01 0 001.5-.189m-1.5.189a6.01 6.01 0 01-1.5-.189m3.75 7.478a12.06 12.06 0 01-4.5 0m3.75 2.383a14.406 14.406 0 01-3 0M14.25 18v-.192c0-.983.658-1.823 1.508-2.316a7.5 7.5 0 10-7.517 0c.85.493 1.509 1.333 1.509 2.316V18" /></svg>
                    {activeHint ? 'Esconder Dica' : (showAskAi ? 'Fechar Chat' : 'Ajuda')}
                  </button>
                  {showHintOptions && (
                    <div className="absolute bottom-full left-0 mb-2 w-48 bg-brand-card border border-gray-700 rounded-lg shadow-xl overflow-hidden z-20 animate-fade-in">
                       <button onClick={activateStandardHint} className="w-full text-left px-4 py-3 hover:bg-brand-hover text-sm border-b border-gray-700/50 flex items-center gap-2">
                          <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor" className="w-4 h-4"><path strokeLinecap="round" strokeLinejoin="round" d="M12 18v-5.25m0 0a6.01 6.01 0 001.5-.189m-1.5.189a6.01 6.01 0 01-1.5-.189m3.75 7.478a12.06 12.06 0 01-4.5 0m3.75 2.383a14.406 14.406 0 01-3 0M14.25 18v-.192c0-.983.658-1.823 1.508-2.316a7.5 7.5 0 10-7.517 0c.85.493 1.509 1.333 1.509 2.316V18" /></svg>
                          Dica Padrão
                       </button>
                       <button onClick={activateChat} className="w-full text-left px-4 py-3 hover:bg-brand-hover text-sm flex items-center gap-2">
                          <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor" className="w-4 h-4"><path strokeLinecap="round" strokeLinejoin="round" d="M7.5 8.25h9m-9 3H12m-9.75 1.51c0 1.6 1.123 2.994 2.707 3.227 1.129.166 2.27.293 3.423.379.35.026.67.21.865.501L12 21l2.755-4.133a1.14 1.14 0 01.865-.501 48.172 48.172 0 003.423-.379c1.584-.233 2.707-1.626 2.707-3.228V6.741c0-1.602-1.123-2.995-2.707-3.228A48.394 48.394 0 0012 3c-2.392 0-4.744.175-7.043.513C3.373 3.746 2.25 5.14 2.25 6.741v6.018z" /></svg>
                          Perguntar ao Chat
                       </button>
                    </div>
                  )}
               </div>
            )}
            {onSkip && (
               <button onClick={() => setShowSkipConfirmModal(true)} onMouseEnter={() => !isSkipping && playSound('hover')} disabled={isSkipping || isEvaluating} className={`flex items-center text-sm py-2 px-4 rounded-full bg-brand-card border border-red-900/50 hover:border-red-500 text-red-300 transition-colors ${isSkipping ? 'opacity-50 cursor-not-allowed' : 'opacity-80 hover:opacity-100 shadow-sm'}`}>
                 {isSkipping ? <><div className="w-3 h-3 mr-2 border-2 border-red-300 border-t-transparent rounded-full animate-spin"></div> Pulando...</> : <><svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor" className="w-4 h-4 mr-2"><path strokeLinecap="round" strokeLinejoin="round" d="M3 8.688c0-.864.933-1.405 1.683-.977l7.108 4.062a1.125 1.125 0 010 1.953l-7.108 4.062A1.125 1.125 0 013 16.81V8.688zM12.75 8.688c0-.864.933-1.405 1.683-.977l7.108 4.062a1.125 1.125 0 010 1.953l-7.108 4.062a1.125 1.125 0 01-1.683-.977V8.688z" /></svg>Pular</>}
               </button>
            )}
            {hintsRemaining !== -1 && <span className="text-xs font-mono opacity-50 ml-auto md:ml-0">Dicas: {hintsRemaining}</span>}
          </div>
          {activeHint && (
            <div className="w-full mt-4 text-sm text-blue-300 bg-blue-900/20 p-4 rounded-lg border border-blue-900/50 animate-fade-in relative">
              <button onClick={() => setActiveHint(null)} className="absolute top-2 right-2 opacity-50 hover:opacity-100 p-1" title="Fechar dica">
                <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor" className="w-4 h-4"><path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" /></svg>
              </button>
              <span className="font-bold mr-1 block mb-1 text-blue-200">Dica:</span> {activeHint}
            </div>
          )}
        </div>
      )}

      {showAskAi && (
        <div className="w-full mt-4 bg-brand-hover/50 p-4 rounded-xl border border-gray-700/50 animate-fade-in relative pl-0 md:pl-8 z-10 flex flex-col gap-3">
          <div className="flex items-center justify-between border-b border-gray-700/50 pb-2.5">
            <div className="font-bold text-sm text-brand-blue flex items-center gap-2">
              <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor" className="w-4 h-4">
                <path strokeLinecap="round" strokeLinejoin="round" d="M7.5 8.25h9m-9 3H12m-9.75 1.51c0 1.6 1.123 2.994 2.707 3.227 1.129.166 2.27.293 3.423.379.35.026.67.21.865.501L12 21l2.755-4.133a1.14 1.14 0 01.865-.501 48.172 48.172 0 003.423-.379c1.584-.233 2.707-1.626 2.707-3.228V6.741c0-1.602-1.123-2.995-2.707-3.228A48.394 48.394 0 0012 3c-2.392 0-4.744.175-7.043.513C3.373 3.746 2.25 5.14 2.25 6.741v6.018z" />
              </svg>
              Chat com Mestre de Quiz
            </div>
            <div className="flex items-center gap-2">
              {chatMessages.length > 0 && (
                <button 
                  type="button"
                  onClick={() => setChatMessages([])} 
                  className="text-[11px] text-gray-400 hover:text-red-400 transition-colors underline"
                  title="Limpar histórico da conversa"
                >
                  Limpar Chat
                </button>
              )}
              <button 
                type="button"
                onClick={() => setShowAskAi(false)} 
                className="opacity-50 hover:opacity-100 p-1 text-gray-400 hover:text-white" 
                title="Fechar Chat"
              >
                <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor" className="w-4 h-4">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            </div>
          </div>

          {/* Histórico Rolável de Mensagens */}
          <div className="max-h-64 overflow-y-auto space-y-3 pr-1 custom-scrollbar flex flex-col">
            {chatMessages.length === 0 ? (
              <div className="text-xs text-gray-400 italic py-2 text-center">
                Tire suas dúvidas sobre a questão, opções ou explicações com o Mestre do Quiz!
              </div>
            ) : (
              chatMessages.map(msg => (
                <div 
                  key={msg.id} 
                  className={`flex flex-col text-sm rounded-xl p-3 max-w-[90%] leading-relaxed ${
                    msg.role === 'user' 
                      ? 'self-end bg-brand-blue/20 text-blue-100 border border-blue-500/20 rounded-br-none shadow-sm' 
                      : 'self-start bg-indigo-950/40 text-indigo-100 border border-indigo-500/20 rounded-bl-none shadow-sm'
                  }`}
                >
                  <span className="text-[10px] font-bold uppercase tracking-wider mb-1 opacity-70">
                    {msg.role === 'user' ? 'Você' : 'Mestre do Quiz'}
                  </span>
                  <div>{renderFormattedMarkdown(msg.content)}</div>
                </div>
              ))
            )}

            {isAskLoading && (
              <div className="self-start bg-indigo-950/40 text-indigo-200 border border-indigo-700/40 rounded-xl p-3 text-xs flex items-center gap-2 animate-pulse">
                <div className="w-3 h-3 border-2 border-indigo-400 border-t-transparent rounded-full animate-spin"></div>
                O Mestre do Quiz está digitando...
              </div>
            )}
          </div>

          {/* Form para envio contínuo */}
          <form onSubmit={handleSubmitAskAi} className="flex gap-2 mt-1">
            <input 
              type="text" 
              value={askInput} 
              onChange={(e) => setAskInput(e.target.value)} 
              placeholder={isAnsweredOrFinished ? "Faça uma nova pergunta sobre a questão..." : "Ex: Por que a opção A não é a correta?"} 
              className="flex-1 bg-brand-card border border-gray-600 rounded-xl px-3.5 py-2.5 text-sm focus:ring-1 focus:ring-brand-blue outline-none placeholder-gray-500 text-white" 
              disabled={isAskLoading} 
            />
            <button 
              type="submit" 
              disabled={isAskLoading || !askInput.trim()} 
              className="bg-brand-blue text-white px-4 py-2.5 rounded-xl text-sm font-semibold hover:bg-opacity-90 disabled:opacity-50 transition-all shadow-md shrink-0 flex items-center gap-1.5" 
              onMouseEnter={() => playSound('hover')}
            >
              <span>Enviar</span>
              <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor" className="w-4 h-4">
                <path strokeLinecap="round" strokeLinejoin="round" d="M6 12L3.269 3.126A59.768 59.768 0 0121.485 12 59.77 59.77 0 013.27 20.876L5.999 12zm0 0h7.5" />
              </svg>
            </button>
          </form>
        </div>
      )}

      {showAnswerKey && onVoid && !isVoided && (
         <div className="mt-8 pt-4 border-t border-gray-700/30 flex justify-end relative z-20">
            <button onClick={onVoid} className="text-brand-blue hover:text-white hover:bg-brand-blue border border-brand-blue text-sm font-bold flex items-center gap-2 px-4 py-2 rounded-full transition-all" title="Gerar uma nova pergunta para tentar responder novamente">
               <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor" className="w-4 h-4">
                 <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v3.75m-9.303 3.376c-.866 1.5.217 3.374 1.948 3.374h14.71c1.73 0 2.813-1.874 1.948-3.374L13.949 3.378c-.866-1.5-3.032-1.5-3.898 0L2.697 16.126zM12 15.75h.007v.008H12v-.008z" />
               </svg>
               Contestar / Substituir
            </button>
         </div>
      )}

      {/* Modal de Confirmação de Pulo com Aviso de Dificuldade */}
      {showSkipConfirmModal && (
        <div className="fixed inset-0 bg-black/70 backdrop-blur-sm z-50 flex items-end justify-center !p-0 [&>div:last-child]:!rounded-b-none [&>div:last-child]:!rounded-t-3xl [&>div:last-child]:animate-fade-in-up [&>div:last-child]:before:content-[''] [&>div:last-child]:before:block [&>div:last-child]:before:w-10 [&>div:last-child]:before:h-1 [&>div:last-child]:before:rounded-full [&>div:last-child]:before:bg-white/25 [&>div:last-child]:before:mx-auto [&>div:last-child]:before:mb-3 [&>div:last-child]:before:shrink-0 p-4 animate-fade-in">
          <div className="bg-[#1c1c1c] border border-amber-500/30 rounded-2xl max-w-md w-full p-6 shadow-2xl relative text-left">
            <div className="w-12 h-12 rounded-full bg-amber-500/10 border border-amber-500/20 flex items-center justify-center mb-4 text-amber-400">
              <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor" className="w-6 h-6">
                <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v3.75m-9.303 3.376c-.866 1.5.217 3.374 1.948 3.374h14.71c1.73 0 2.813-1.874 1.948-3.374L13.949 3.378c-.866-1.5-3.032-1.5-3.898 0L2.697 16.126zM12 15.75h.007v.008H12v-.008z" />
              </svg>
            </div>

            <h3 className="text-lg font-bold text-white mb-2">Pular esta Pergunta?</h3>
            
            <p className="text-sm text-gray-300 mb-4 leading-relaxed">
              Ao pular, a resposta atual será revelada e a <strong className="text-amber-400 font-semibold">próxima pergunta será um nível mais difícil</strong> que a atual.
            </p>

            <p className="text-xs text-amber-400/90 font-medium mb-6 bg-amber-950/40 p-3 rounded-lg border border-amber-800/40">
              Tem certeza que deseja pular e enfrentar o próximo nível?
            </p>

            <div className="flex items-center justify-end gap-3">
              <button
                onClick={() => setShowSkipConfirmModal(false)}
                className="px-4 py-2.5 rounded-xl text-sm font-semibold text-gray-400 hover:text-white hover:bg-white/5 transition-all"
              >
                Cancelar
              </button>
              <button
                onClick={() => {
                  setShowSkipConfirmModal(false);
                  if (onSkip) onSkip();
                }}
                className="px-5 py-2.5 rounded-xl text-sm font-bold bg-amber-500 hover:bg-amber-400 text-black shadow-lg shadow-amber-500/20 transition-all flex items-center gap-2"
              >
                Sim, Pular
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

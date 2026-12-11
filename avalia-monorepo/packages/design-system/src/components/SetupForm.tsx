import { createPortal } from 'react-dom';
import React, { useState, useEffect, useRef } from 'react';
import { DIFFICULTY_OPTIONS, MODE_OPTIONS, HINT_TYPE_OPTIONS, FORMAT_OPTIONS, SUB_TOPICS, TIME_OPTIONS } from '@avalia/core';
import { Difficulty, QuizConfig, TopicMode, HintType, QuizFormat, validateUrlDomain } from '@avalia/core';
import { playSound } from '@avalia/services';
import { stopSpeech } from '@avalia/services';

interface SetupFormProps {
  appConfig?: any;
  onGenerate: (config: QuizConfig) => void;
  isLoading: boolean;
  ttsEnabled: boolean;
  forcedStep?: number;
  onStepChange?: (step: number) => void;
  usedTopics?: string[];
  onClearHistory?: () => void;
  isPrebuiltQuiz?: boolean;
  availableThemes?: Record<string, string[]>;
  interfaceLanguage?: 'pt' | 'libras';
  /** Modo Libras: o mínimo de texto na tela */
  textoReduzido?: boolean;
  /** Sinaliza e resolve quando o avatar terminar */
  onFalar?: (glosa: string) => Promise<void> | undefined;
  highlightedValue?: string;
  onPlayGlosa?: (glosa: string, emotion?: string) => void;
}

const OPTION_GLOSAS: Record<string, string> = {
  // Categorias / Temas
  'GENERAL': 'GERAL',
  'ACADEMIC': 'ESTUDAR',
  'ENTERTAINMENT': 'JOGAR',
  'ARTS_CULTURE': 'ARTE',
  'GEOPOLITICS': 'GEOPOLÍTICA',
  'ANIMALS': 'ANIMAL',
  'OTHER': 'OUTRO',

  // Dificuldades
  'easy': 'FÁCIL',
  'medium': 'BOM',
  'hard': 'DIFÍCIL',

  // Formatos
  'multiple_choice': 'PERGUNTA',
  'true_false': 'VERDADEIRO FALSO',
  'open_ended': 'RESPOSTA',

  // Tipos de dicas
  'standard': 'DICA',
  'ask_ai': 'CONVERSAR',
};

/** Lista de opções em folha inferior, no lugar do <select> nativo */
const SheetSelect = ({ value, options, onChange }: { value: string; options: string[]; onChange: (v: string) => void }) => {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(true)} className="w-full p-3 pr-10 text-left rounded-lg bg-brand-hover border border-gray-600 text-brand-text cursor-pointer">
        {value || <span className="text-gray-400">Escolher</span>}
      </button>
      {open && createPortal(
        <div className="fixed inset-0 z-[100] flex items-end justify-center bg-black/70 animate-fade-in font-sans" onClick={() => setOpen(false)} onKeyDown={(e) => { if (e.key === 'Escape') setOpen(false); }}>
          <div role="dialog" aria-modal="true" aria-label="Opções" onClick={(e) => e.stopPropagation()} className="w-full max-w-md max-h-[75vh] flex flex-col bg-[#222] border-t border-white/10 rounded-t-3xl shadow-[0_-10px_40px_rgba(0,0,0,0.5)] animate-fade-in-up">
            <div className="w-10 h-1 rounded-full bg-white/25 mx-auto mt-2.5 shrink-0" />
            <div className="flex justify-end px-4 py-2 border-b border-white/10 shrink-0">
              <button type="button" aria-label="Fechar" onClick={() => setOpen(false)} className="w-8 h-8 rounded-full text-gray-400 hover:text-white hover:bg-white/10 cursor-pointer">✕</button>
            </div>
            <ul className="overflow-y-auto p-3 pb-6">
              {options.map(opcao => (
                <li key={opcao}>
                  <button type="button" autoFocus={opcao === value} aria-current={opcao === value} onClick={() => { onChange(opcao); setOpen(false); }} className={`w-full text-left px-4 py-3 rounded-xl text-sm font-bold cursor-pointer transition-colors ${opcao === value ? 'bg-brand-blue text-white' : 'text-gray-300 hover:bg-white/5'}`}>
                    {opcao}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        </div>,
        document.body
      )}
    </>
  );
};

// Modo Libras: cards baixos, com ícone e nome na mesma linha
const CARDS_EM_LINHA = 'gap-3 [&>button]:!flex-row [&>button]:!justify-start [&>button]:!p-3 [&>button]:gap-2.5 [&>button]:min-h-14 [&>button>div]:!mb-0 [&>button>div]:!w-7 [&>button>div]:!h-7 [&>button>svg]:!mb-0 [&>button>svg]:shrink-0 [&_svg]:!w-7 [&_svg]:!h-7 [&>button>span]:text-left [&>button>span]:leading-tight';

export const SetupForm: React.FC<SetupFormProps> = ({
  appConfig,
  onGenerate,
  isLoading,
  ttsEnabled,
  forcedStep,
  onStepChange,
  usedTopics = [],
  onClearHistory,
  isPrebuiltQuiz = false,
  availableThemes = {},
  interfaceLanguage = 'pt',
  textoReduzido = false,
  onFalar,
  highlightedValue,
  onPlayGlosa
}) => {
  // --- Wizard State ---
  const [internalStep, setInternalStep] = useState(1);
  const [librasStep, setLibrasStep] = useState(1); 
  // Libras: destaca cada tipo de fonte enquanto o avatar fala dele
  const [fonteLida, setFonteLida] = useState<'tema' | 'pagina'>();
  const leituraFonteRef = useRef(0);
  const pararLeituraFonte = () => { leituraFonteRef.current++; setFonteLida(undefined); };
  const lerFontes = async () => {
    const leitura = ++leituraFonteRef.current;
    for (const [fonte, glosa] of [['tema', 'TEMA DIGITAR'], ['pagina', 'WWW LINK']] as const) {
      if (leitura !== leituraFonteRef.current) return;
      setFonteLida(fonte);
      await onFalar?.(glosa);
    }
    if (leitura === leituraFonteRef.current) setFonteLida(undefined);
  };
  const destaqueFonte = (fonte: string) => fonteLida === fonte ? ' ring-4 ring-brand-blue animate-pulse' : '';
  const sinalizar = textoReduzido || interfaceLanguage === 'libras';
  const TOTAL_STEPS = interfaceLanguage === 'libras' ? 8 : 4;

  useEffect(() => {
    if (forcedStep !== undefined) {
      if (interfaceLanguage === 'libras') setLibrasStep(forcedStep);
      else setInternalStep(forcedStep);
    }
  }, [forcedStep, interfaceLanguage]);

  const currentStep = forcedStep !== undefined ? forcedStep : (interfaceLanguage === 'libras' ? librasStep : internalStep);

  const updateStep = (newStep: number) => {
    if (interfaceLanguage === 'libras') setLibrasStep(newStep);
    else setInternalStep(newStep);
    if (onStepChange) onStepChange(newStep);
  };

  // Se o app fornece topicModes customizados, não pré-seleciona nenhum
  const hasCustomModes = !!(appConfig?.topicModes?.length);
  const [mode, setMode] = useState<TopicMode | null>(
    hasCustomModes ? null : TopicMode.ACADEMIC
  );
  const [subTopic, setSubTopic] = useState<string>('Geral');
  const hideDomainSource = appConfig?.formRules?.hideDomainSource || false;
  const allowedPageDomains = appConfig?.formRules?.allowedPageDomains || null;
  const pageUrlPlaceholder = appConfig?.formRules?.pageUrlPlaceholder || "Ex: https://pt.wikipedia.org/wiki/React";

  const [specificTopic, setSpecificTopic] = useState<string>('');
  const [specificTopicType, setSpecificTopicType] = useState<'tema' | 'dominio' | 'pagina'>('tema');
  const [difficulty, setDifficulty] = useState<Difficulty>(Difficulty.MEDIUM);
  const [temperature, setTemperature] = useState<number>(1.0);
  const [quizFormat, setQuizFormat] = useState<QuizFormat>(QuizFormat.MULTIPLE_CHOICE);
  const [openEndedMode, setOpenEndedMode] = useState<'normal' | 'live'>('normal');
  const [count, setCount] = useState<number>(10);
  const [questionsPerRound, setQuestionsPerRound] = useState<number>(5);

  const [enableTimer, setEnableTimer] = useState<boolean>(true);
  const [enableTimerSound, setEnableTimerSound] = useState<boolean>(true);
  const [timeLimit, setTimeLimit] = useState<number>(60);

  const [maxHints, setMaxHints] = useState<number>(3);
  const [hintTypes, setHintTypes] = useState<HintType[]>([HintType.STANDARD]);

  const [isTeamMode, setIsTeamMode] = useState(false);
  const [teamNames, setTeamNames] = useState<string[]>(['Time A', 'Time B']);

  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    if (questionsPerRound > count) setQuestionsPerRound(count);
  }, [count, questionsPerRound]);

  const validateStep1 = () => {
    if (!mode) {
      setFormError("Por favor, selecione um tema para continuar.");
      return false;
    }
    if (mode === TopicMode.OTHER) {
      if (!specificTopic.trim()) {
        setFormError(
          specificTopicType === 'tema' ? "Por favor, digite o assunto específico." :
          specificTopicType === 'dominio' ? "Por favor, insira o domínio." :
          "Por favor, insira o link da página."
        );
        return false;
      }
      if (allowedPageDomains && allowedPageDomains.length > 0) {
        const isUrlInput = specificTopic.trim().startsWith('http://') || 
                           specificTopic.trim().startsWith('https://') || 
                           specificTopic.trim().startsWith('www.') ||
                           specificTopicType === 'pagina' || 
                           specificTopicType === 'dominio';
                           
        if (isUrlInput) {
          const isValid = validateUrlDomain(specificTopic, allowedPageDomains);
          if (!isValid) {
            setFormError(`Apenas URLs do domínio permitido são aceitas: ${allowedPageDomains.join(', ')}`);
            return false;
          }
        }
      }
    }
    const temSubtemas = (appConfig?.topicModes || MODE_OPTIONS).find((m: any) => m.value === mode)?.subtopics?.length > 0;
    if (!isPrebuiltQuiz && mode !== TopicMode.OTHER && temSubtemas && !subTopic) {
      setFormError("Escolha uma opção da lista para continuar.");
      return false;
    }
    setFormError(null);
    return true;
  };

  const handleNextStep = () => {
    if (currentStep === 1 && !validateStep1()) return;
    playSound('click');
    if (currentStep < TOTAL_STEPS) {
      if (interfaceLanguage === 'libras') {
        if (currentStep === 1) {
          if (mode === TopicMode.OTHER) updateStep(3);
          else updateStep(4);
        } else if (currentStep === 3) {
          updateStep(4);
        } else {
          updateStep(currentStep + 1);
        }
      } else {
        updateStep(currentStep + 1);
      }
    }
  };

  const handlePrevStep = () => {
    playSound('click');
    if (currentStep > 1) {
      if (interfaceLanguage === 'libras') {
        if (currentStep === 4) {
          if (mode === TopicMode.OTHER) updateStep(3);
          else updateStep(1);
        } else if (currentStep === 3) {
          updateStep(1);
        } else {
          updateStep(currentStep - 1);
        }
      } else {
        updateStep(currentStep - 1);
      }
    }
  };

  const handleFinalSubmit = () => {
    stopSpeech();
    onGenerate({
      mode: mode!,
      subTopic: mode !== TopicMode.OTHER ? subTopic : undefined,
      specificTopic: mode === TopicMode.OTHER ? (
        specificTopicType === 'dominio' ? `DOMAIN:${specificTopic}` :
        specificTopicType === 'pagina' ? `LINK:${specificTopic}` :
        specificTopic
      ) : undefined,
      difficulty,
      temperature,
      quizFormat,
      openEndedMode: quizFormat === QuizFormat.OPEN_ENDED ? openEndedMode : undefined,
      count,
      enableTimer,
      enableTimerSound,
      timeLimit: enableTimer ? timeLimit : 0,
      maxHints,
      hintTypes: hintTypes.length > 0 ? hintTypes : [HintType.STANDARD],
      isTeamMode,
      teams: isTeamMode ? teamNames : [],
      questionsPerRound: isTeamMode ? questionsPerRound : count,
      systemPrompt: appConfig?.systemPrompt ?? undefined,
      tts: {
        enabled: false,
        autoRead: true,
        engine: 'gemini',
        gender: 'female',
        rate: 1.5,
        volume: 1.0
      }
    });
  };

  const onFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (currentStep < TOTAL_STEPS) handleNextStep();
    else handleFinalSubmit();
  };

  const toggleHintType = (type: HintType) => {
    setHintTypes(prev => {
      if (prev.includes(type)) {
        if (prev.length === 1) return prev;
        return prev.filter(t => t !== type);
      }
      return [...prev, type];
    });
  };

  return (
    <div id="setup-form-container" className="w-full max-w-2xl mx-auto bg-brand-card p-4 md:p-8 rounded-xl shadow-2xl border border-gray-700/30 transition-colors duration-300">
      {textoReduzido ? (
        // Libras: o número fica dentro da própria barra
        <ol className="grid grid-cols-4 mb-4 rounded-full overflow-hidden bg-gray-700/40 text-center text-[11px] font-bold leading-5">
          {Array.from({ length: 4 }, (_, i) => (
            <li key={i} aria-current={currentStep === i + 1 ? 'step' : undefined} className={`transition-colors duration-300 ${currentStep >= i + 1 ? 'bg-brand-blue text-white' : 'text-gray-400'}`}>
              {i + 1}
            </li>
          ))}
        </ol>
      ) : (
      <div className="mb-8">
        <ol className="grid grid-cols-4 text-center text-[10px] sm:text-xs font-bold uppercase sm:tracking-widest mb-2 text-gray-500">
          {['Conteúdo', 'Formato', 'Dinâmica', 'Ajudas'].map((label, i) => (
            <li key={label} aria-current={currentStep === i + 1 ? 'step' : undefined} className={`flex flex-col sm:flex-row sm:justify-center sm:gap-1 whitespace-nowrap ${currentStep >= i + 1 ? 'text-brand-blue' : ''}`}>
              <span>{i + 1}.</span>
              <span>{label}</span>
            </li>
          ))}
        </ol>
        <div className="w-full bg-gray-700/40 h-2 rounded-full overflow-hidden">
          <div
            className="bg-brand-blue h-full transition-all duration-300"
            style={{ width: `${(currentStep / TOTAL_STEPS) * 100}%` }}
          />
        </div>
      </div>
      )}

      <form onSubmit={onFormSubmit} className="space-y-6">
        {/* STEP 1: CONTEÚDO */}
        {((interfaceLanguage === 'pt' && currentStep === 1) || (interfaceLanguage === 'libras' && (currentStep === 1 || currentStep === 3))) && (
          <div className="space-y-6 animate-fade-in">
            {isPrebuiltQuiz ? (
              <>
                <div id="field-mode">
                  <label className="block text-sm font-bold text-gray-700 dark:text-gray-200 mb-4">Escolha um Tema{!textoReduzido && ' Principal'}</label>
                  <div className={`grid grid-cols-2 ${textoReduzido ? CARDS_EM_LINHA : 'gap-4'}`}>
                    {(appConfig?.topicModes || MODE_OPTIONS).filter((opt: any) => {
                      if (opt.value === TopicMode.OTHER) return false;
                      if (!availableThemes || Object.keys(availableThemes).length === 0) return true;
                      return (
                        availableThemes[opt.value] !== undefined ||
                        availableThemes[opt.label] !== undefined ||
                        availableThemes[opt.value?.toLowerCase()] !== undefined ||
                        availableThemes[opt.label?.toLowerCase()] !== undefined
                      );
                    }).map((opt: any) => {
                      const matchedKey = Object.keys(availableThemes || {}).find(k => 
                        k.toLowerCase() === opt.value?.toLowerCase() || 
                        k.toLowerCase() === opt.label?.toLowerCase()
                      );
                      const subtopicsForThis = matchedKey ? availableThemes[matchedKey] : (opt.subtopics || []);

                      return (
                        <button
                          key={opt.value}
                          type="button"
                          onMouseEnter={() => playSound('hover')}
                          onClick={() => {
                            setMode(opt.value as TopicMode);
                            if (subtopicsForThis && subtopicsForThis.length > 0) {
                              setSubTopic(subtopicsForThis[0]);
                            } else {
                              setSubTopic('Geral');
                            }
                            if (sinalizar) {
                              if (onPlayGlosa) {
                                const glosa = opt.glosa || OPTION_GLOSAS[opt.value] || opt.label.toUpperCase();
                                onPlayGlosa(glosa, 'feliz');
                              }
                              if (interfaceLanguage === 'libras') handleNextStep();
                            }
                          }}
                          className={`flex flex-col items-center justify-center p-6 rounded-2xl border-2 transition-all duration-300 ${
                            mode === opt.value
                              ? 'bg-brand-blue border-brand-blue text-white shadow-lg shadow-brand-blue/30 transform scale-[1.02]'
                              : 'border-gray-700/20 bg-brand-hover/50 text-gray-400'
                          } ${highlightedValue === opt.value ? 'destaque-leitura ring-4 ring-brand-blue animate-pulse' : ''}`}
                        >
                          {React.isValidElement(opt.icon) ? (
                            <div className={`w-9 h-9 mb-3 flex items-center justify-center text-2xl shrink-0 ${mode === opt.value ? 'text-white [&_svg_g]:!fill-white [&_svg_path]:!stroke-white' : ''}`}>
                              {opt.icon}
                            </div>
                          ) : typeof opt.icon === 'function' ? (
                            <div className={`w-9 h-9 mb-3 flex items-center justify-center text-2xl shrink-0 ${mode === opt.value ? 'text-white [&_svg_g]:!fill-white [&_svg_path]:!stroke-white' : ''}`}>
                              {React.createElement(opt.icon, { className: "w-9 h-9" })}
                            </div>
                          ) : (
                            <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor" className={`w-8 h-8 mb-3 ${mode === opt.value ? 'text-white' : 'opacity-60'}`}>
                              <path strokeLinecap="round" strokeLinejoin="round" d={opt.icon} />
                            </svg>
                          )}
                          <span className="text-sm font-bold">{(textoReduzido && opt.labelLibras) || opt.label}</span>
                        </button>
                      );
                    })}

                    {/* OPÇÃO ALEATÓRIA */}
                    <button
                      type="button"
                      onMouseEnter={() => playSound('hover')}
                      onClick={() => {
                        setMode(TopicMode.OTHER);
                        setSubTopic('Aleatório');
                        if (sinalizar) {
                          if (onPlayGlosa) {
                            onPlayGlosa('ALEATÓRIO', 'feliz');
                          }
                          if (interfaceLanguage === 'libras') handleNextStep();
                        }
                      }}
                      className={`flex flex-col items-center justify-center p-6 rounded-2xl border-2 transition-all duration-300 ${
                        mode === TopicMode.OTHER
                          ? 'bg-brand-blue border-brand-blue text-white shadow-lg shadow-brand-blue/30 transform scale-[1.02]'
                          : 'border-gray-700/20 bg-brand-hover/50 text-gray-400'
                      } ${highlightedValue === TopicMode.OTHER ? 'destaque-leitura ring-4 ring-brand-blue animate-pulse' : ''}`}
                    >
                      <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor" className={`w-9 h-9 mb-3 ${mode === TopicMode.OTHER ? 'text-white' : 'opacity-60'}`}>
                        <path strokeLinecap="round" strokeLinejoin="round" d="M19.5 12c0-1.232-.046-2.453-.138-3.662a4.006 4.006 0 00-3.7-3.7 48.678 48.678 0 00-7.324 0 4.006 4.006 0 00-3.7 3.7c-.017.22-.032.441-.046.662M19.5 12l3-3m-3 3l-3-3m-12 3c0 1.232.046 2.453.138 3.662a4.006 4.006 0 003.7 3.7 48.656 48.656 0 007.324 0 4.006 4.006 0 003.7-3.7c.017-.22.032-.441.046-.662M4.5 12l3 3m-3-3l-3 3" />
                      </svg>
                      <span className="text-sm font-bold">Aleatório</span>
                    </button>
                  </div>
                </div>

                {(() => {
                  const selectedModeConfig = (appConfig?.topicModes || MODE_OPTIONS).find((m: any) => m.value === mode);
                  const isCustomInput = selectedModeConfig?.hasCustomInput || mode === TopicMode.OTHER;
                  
                  const matchedKey = Object.keys(availableThemes || {}).find(k => 
                    mode && (
                      k.toLowerCase() === mode.toLowerCase() || 
                      (selectedModeConfig && k.toLowerCase() === selectedModeConfig.label.toLowerCase())
                    )
                  );
                  const themes = matchedKey ? availableThemes[matchedKey] : (selectedModeConfig?.subtopics || []);

                  if (!isCustomInput && themes && themes.length > 0) {
                    return (
                      <div className="animate-fade-in">
                        {!textoReduzido && <label className="block text-sm font-bold text-gray-700 dark:text-gray-200 mb-2">Escolha um Subtema</label>}
                        <div className="relative">
                          <SheetSelect value={subTopic} options={themes} onChange={setSubTopic} />
                          <div className="absolute inset-y-0 right-3 flex items-center pointer-events-none opacity-50">
                            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M19 9l-7 7-7-7" /></svg>
                          </div>
                        </div>
                      </div>
                    );
                  }
                  return null;
                })()}
                
                {!textoReduzido && <p className="text-center text-xs opacity-50 mt-4">
                  Clique em "Próximo" para jogar um quiz já gerado por outro usuário!
                </p>}
              </>
            ) : (
              <>
                <div id="field-mode">
                  <label className="block text-sm font-bold text-gray-700 dark:text-gray-200 mb-4">Escolha um Tema{!textoReduzido && ' Principal'}</label>
                  <div className={`grid grid-cols-2 ${textoReduzido ? CARDS_EM_LINHA : 'gap-4'}`}>
                    {(appConfig?.topicModes || MODE_OPTIONS).map((opt: any) => (
                      <button
                        key={opt.value} type="button" onMouseEnter={() => playSound('hover')}
                        onClick={() => {
                          setMode(opt.value as TopicMode);
                          if (opt.hasCustomInput || opt.value === TopicMode.OTHER) {
                            // custom input mode, don't set subtopic
                          } else if (opt.subtopics && opt.subtopics.length > 0) {
                            setSubTopic(''); // a pessoa escolhe
                            setFormError(null);
                          } else {
                            setSubTopic('Geral');
                          }
                          if (sinalizar) {
                            if (onPlayGlosa) {
                              const nome = opt.glosa || OPTION_GLOSAS[opt.value] || opt.label.toUpperCase();
                              // diz o que fazer em seguida quando o tema abre outra escolha
                              const glosa = opt.hasCustomInput || opt.value === TopicMode.OTHER
                                ? 'TEMA DIGITAR WWW LINK'
                                : opt.subtopics?.length > 0 ? `${nome} ESCOLHER` : nome;
                              pararLeituraFonte();
                              if (onFalar && (opt.hasCustomInput || opt.value === TopicMode.OTHER)) lerFontes();
                              else onPlayGlosa(glosa, 'feliz');
                            }
                            if (interfaceLanguage === 'libras') handleNextStep();
                          }
                        }}
                        className={`flex flex-col items-center justify-center p-6 rounded-2xl border-2 transition-all duration-300 ${mode === opt.value
                          ? 'bg-brand-blue border-brand-blue text-white shadow-lg shadow-brand-blue/30 transform scale-[1.02]'
                          : 'border-gray-700/20 bg-brand-hover/50 text-gray-400'
                          } ${highlightedValue === opt.value ? 'destaque-leitura ring-4 ring-brand-blue animate-pulse' : ''}`}
                      >
                        {React.isValidElement(opt.icon) ? (
                          <div className={`w-9 h-9 mb-3 flex items-center justify-center text-2xl shrink-0 ${mode === opt.value ? 'text-white [&_svg_g]:!fill-white [&_svg_path]:!stroke-white' : ''}`}>
                            {opt.icon}
                          </div>
                        ) : typeof opt.icon === 'function' ? (
                          <div className={`w-9 h-9 mb-3 flex items-center justify-center text-2xl shrink-0 ${mode === opt.value ? 'text-white [&_svg_g]:!fill-white [&_svg_path]:!stroke-white' : ''}`}>
                            {React.createElement(opt.icon, { className: "w-9 h-9" })}
                          </div>
                        ) : (
                          <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor" className={`w-8 h-8 mb-3 ${mode === opt.value ? 'text-white' : 'opacity-60'}`}>
                            <path strokeLinecap="round" strokeLinejoin="round" d={opt.icon} />
                          </svg>
                        )}
                        <span className="text-sm font-bold">{(textoReduzido && opt.labelLibras) || opt.label}</span>
                      </button>
                    ))}
                  </div>
                </div>

                {(() => {
                  const selectedModeConfig = (appConfig?.topicModes || MODE_OPTIONS).find((m: any) => m.value === mode);
                  const isCustomInput = selectedModeConfig?.hasCustomInput || mode === TopicMode.OTHER;
                  const showCustomInput = isCustomInput && (interfaceLanguage === 'pt' || currentStep === 3);
                  
                  if (showCustomInput) {
                    return (
                      <div className="animate-fade-in space-y-3 mt-4">
                        <label className="block text-sm font-bold text-gray-700 dark:text-gray-200">Tipo de Fonte</label>
                        <div className="flex gap-2 mb-2">
                          <button type="button" onClick={() => { pararLeituraFonte(); setSpecificTopicType('tema'); setSpecificTopic(''); setFormError(null); if (sinalizar) onPlayGlosa?.('TEMA DIGITAR'); }} className={`flex-1 py-2 text-xs md:text-sm font-bold rounded-lg border transition-colors ${specificTopicType === 'tema' ? 'bg-brand-blue text-white border-transparent' : 'bg-brand-hover text-gray-400 border-gray-600'}${destaqueFonte('tema')}`}>Tema</button>
                          {!hideDomainSource && (
                            <button type="button" onClick={() => { pararLeituraFonte(); setSpecificTopicType('dominio'); setSpecificTopic(''); setFormError(null); if (sinalizar) onPlayGlosa?.('WWW LINK'); }} className={`flex-1 py-2 text-xs md:text-sm font-bold rounded-lg border transition-colors ${specificTopicType === 'dominio' ? 'bg-brand-blue text-white border-transparent' : 'bg-brand-hover text-gray-400 border-gray-600'}`}>Domínio</button>
                          )}
                          <button type="button" onClick={() => { pararLeituraFonte(); setSpecificTopicType('pagina'); setSpecificTopic(''); setFormError(null); if (sinalizar) onPlayGlosa?.('WWW LINK'); }} className={`flex-1 py-2 text-xs md:text-sm font-bold rounded-lg border transition-colors ${specificTopicType === 'pagina' ? 'bg-brand-blue text-white border-transparent' : 'bg-brand-hover text-gray-400 border-gray-600'}${destaqueFonte('pagina')}`}>Página Específica</button>
                        </div>
                        <label className="block text-sm font-bold text-gray-700 dark:text-gray-200">
                          {specificTopicType === 'tema' ? (selectedModeConfig?.customInputLabel || 'Qual o assunto?') : 
                           specificTopicType === 'dominio' ? 'Insira o domínio base' : 'Insira a URL da página'}
                        </label>
                        <input
                          type={specificTopicType === 'tema' ? 'text' : 'url'}
                          value={specificTopic}
                          onChange={(e) => { setSpecificTopic(e.target.value); if (formError) setFormError(null); }}
                          placeholder={
                            specificTopicType === 'tema' ? (selectedModeConfig?.customInputPlaceholder || "Ex: História do Mundo, Ciência, Cinema...") : 
                            specificTopicType === 'dominio' ? "Ex: meudominio.com.br" : 
                            pageUrlPlaceholder
                          }
                          className="w-full p-3 rounded-lg bg-brand-hover border border-gray-400 dark:border-gray-600 text-brand-text focus:ring-2 focus:ring-brand-blue outline-none"
                          autoFocus
                        />
                        {formError && <p className="text-red-500 text-xs mt-2 font-bold">{formError}</p>}
                      </div>
                    );
                  }
                  return null;
                })()}

                {(() => {
                  const selectedModeConfig = (appConfig?.topicModes || MODE_OPTIONS).find((m: any) => m.value === mode);
                  const isCustomInput = selectedModeConfig?.hasCustomInput || mode === TopicMode.OTHER;
                  const topics = selectedModeConfig?.subtopics;
                  
                  if (!isCustomInput && topics && topics.length > 0 && (interfaceLanguage === 'pt' || currentStep === 3)) {
                    return (
                      <div className="animate-fade-in mt-4">
                    {!textoReduzido && <label className="block text-sm font-bold text-gray-700 dark:text-gray-200 mb-2">{selectedModeConfig?.subtopicsLabel || "Escolha um Subtema"}</label>}
                    <div className="relative">
                      <SheetSelect value={subTopic} options={topics} onChange={(v) => { setSubTopic(v); setFormError(null); }} />
                      {formError && <p className="text-red-500 text-xs mt-2 font-bold">{formError}</p>}
                      <div className="absolute inset-y-0 right-3 flex items-center pointer-events-none opacity-50">
                        <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M19 9l-7 7-7-7" /></svg>
                      </div>
                    </div>
                  </div>
                    );
                  }
                  return null;
                })()}
              </>
            )}
          </div>
        )}

        {/* LIBRAS STEPS 4-6 OR PT STEP 2 (IA & FORMATO) */}
        {((interfaceLanguage === 'libras' && (currentStep >= 4 && currentStep <= 6)) || (interfaceLanguage === 'pt' && currentStep === 2)) && (
          <div className="space-y-6 animate-fade-in">
            {(currentStep === 4 || (interfaceLanguage === 'pt' && currentStep === 2)) && (
              <div id="field-difficulty">
                <label className="block text-sm font-bold text-gray-700 dark:text-gray-200 mb-2">Dificuldade</label>
                <div className="flex gap-2">
                  {DIFFICULTY_OPTIONS.map((opt) => (
                    <label key={opt.value} className="flex-1 cursor-pointer group" onMouseEnter={() => playSound('hover')}>
                      <input type="radio" name="difficulty" value={opt.value} checked={difficulty === opt.value} onChange={() => {
                        setDifficulty(opt.value);
                        if (sinalizar) {
                          if (onPlayGlosa) {
                            const glosa = OPTION_GLOSAS[opt.value] || opt.label.toUpperCase();
                            onPlayGlosa(glosa);
                          }
                          if (interfaceLanguage === 'libras') handleNextStep();
                        }
                      }} className="sr-only" />
                      <div className={`text-center py-2 rounded-lg text-sm border transition-all ${difficulty === opt.value ? 'bg-brand-blue text-white font-bold border-transparent shadow-md' : 'border-gray-400 dark:border-gray-600 bg-brand-hover text-gray-600 dark:text-gray-300 hover:border-brand-blue/50'} ${highlightedValue === 'difficulty' && difficulty === opt.value ? 'ring-4 ring-yellow-400' : ''}`}>
                        {opt.label}
                      </div>
                    </label>
                  ))}
                </div>
              </div>
            )}

            {(currentStep === 5 || (interfaceLanguage === 'pt' && currentStep === 2)) && (
              <div id="field-creativity">
                <div className="flex justify-between mb-2">
                  <label className="block text-sm font-bold text-gray-700 dark:text-gray-200">Criatividade</label>
                  <span className="text-sm font-mono text-brand-blue">{temperature.toFixed(1)}</span>
                </div>
                <input
                  type="range" min="0.5" max="1.5" step="0.1" value={temperature}
                  onChange={(e) => setTemperature(parseFloat(e.target.value))}
                  className={`w-full h-2 rounded-lg appearance-none bg-gray-300 dark:bg-gray-700 accent-brand-blue ${highlightedValue === 'creativity' ? 'ring-4 ring-yellow-400' : ''}`}
                />
                <div className="flex justify-between text-[10px] text-gray-500 mt-1 uppercase tracking-wider">
                  <span>Conservador</span>
                  <span>Equilibrado</span>
                  <span>Criativo</span>
                </div>
              </div>
            )}

            {(currentStep === 6 || (interfaceLanguage === 'pt' && currentStep === 2)) && (
              <div id="field-format" className="space-y-4">
                <div>
                  <label className="block text-sm font-bold text-gray-700 dark:text-gray-200 mb-2">Formato</label>
                  <div className="flex gap-2">
                    {FORMAT_OPTIONS.map((opt) => (
                      <label key={opt.value} className="flex-1 cursor-pointer group">
                        <input type="radio" name="format" value={opt.value} checked={quizFormat === opt.value} onChange={() => {
                          setQuizFormat(opt.value as QuizFormat);
                          if (sinalizar && onPlayGlosa) {
                            const glosa = OPTION_GLOSAS[opt.value] || opt.label.toUpperCase();
                            onPlayGlosa(glosa);
                          }
                        }} className="sr-only" />
                        <div className={`text-center py-2 rounded-lg text-sm border transition-all ${quizFormat === opt.value ? 'bg-brand-blue text-white font-bold border-transparent shadow-md' : 'border-gray-400 dark:border-gray-600 bg-brand-hover text-gray-600 dark:text-gray-300 hover:border-brand-blue/50'} ${highlightedValue === 'format' && quizFormat === opt.value ? 'ring-4 ring-yellow-400' : ''}`}>
                          {opt.label}
                        </div>
                      </label>
                    ))}
                  </div>
                </div>

                {quizFormat === QuizFormat.OPEN_ENDED && (
                  <div className="p-4 bg-brand-hover/20 rounded-lg animate-fade-in">
                    <label className="block text-sm font-bold text-gray-700 dark:text-gray-200 mb-2">Modo de Interação Livre</label>
                    <div className="flex gap-2">
                      <label className="flex-1 cursor-pointer group">
                        <input type="radio" name="openEndedMode" value="normal" checked={openEndedMode === 'normal'} onChange={() => {
                          setOpenEndedMode('normal');
                          if (sinalizar && onPlayGlosa) {
                            onPlayGlosa('RESPOSTA');
                          }
                        }} className="sr-only" />
                        <div className={`text-center py-2 rounded-lg text-sm border transition-all ${openEndedMode === 'normal' ? 'bg-brand-blue text-white font-bold border-transparent shadow-md' : 'border-gray-400 dark:border-gray-600 bg-brand-hover text-gray-600 dark:text-gray-300 hover:border-brand-blue/50'}`}>
                          Normal (Texto)
                        </div>
                      </label>
                      <label className="flex-1 cursor-pointer group">
                        <input type="radio" name="openEndedMode" value="live" checked={openEndedMode === 'live'} onChange={() => {
                          setOpenEndedMode('live');
                          if (sinalizar && onPlayGlosa) {
                            onPlayGlosa('RESPOSTA');
                          }
                        }} className="sr-only" />
                        <div className={`text-center py-2 rounded-lg text-sm border transition-all ${openEndedMode === 'live' ? 'bg-indigo-600 text-white font-bold border-transparent shadow-md' : 'border-gray-400 dark:border-gray-600 bg-brand-hover text-gray-600 dark:text-gray-300 hover:border-indigo-500/50'}`}>
                          Live (Voz & IA)
                        </div>
                      </label>
                    </div>
                    {!textoReduzido && <p className="mt-3 text-xs opacity-70 text-center">
                      {openEndedMode === 'live' 
                        ? 'A IA lerá a pergunta e aguardará sua resposta em voz alta. Você pode até pedir uma dica falando!' 
                        : 'A pergunta será exibida na tela e você avaliará sua própria resposta de texto com ajuda da IA.'}
                    </p>}
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* LIBRAS STEP 7 OR PT STEP 3 (DINÂMICA DE JOGO) */}
        {((interfaceLanguage === 'libras' && currentStep === 7) || (interfaceLanguage === 'pt' && currentStep === 3)) && (
          <div className="space-y-6 animate-fade-in">
            <div className="space-y-4">
              {/* Equipes */}
              <div id="field-team-mode" className="flex items-center justify-between p-4 bg-brand-hover/30 rounded-lg">
                <span className="text-sm font-bold">Modo Competição (Equipes)</span>
                <button type="button" onClick={() => setIsTeamMode(!isTeamMode)} className={`w-11 h-6 rounded-full transition-colors ${isTeamMode ? 'bg-brand-blue' : 'bg-gray-500'}`}>
                  <span className={`block w-4 h-4 bg-white rounded-full transition-transform ${isTeamMode ? 'translate-x-6' : 'translate-x-1'}`} />
                </button>
              </div>
              {isTeamMode && (
                <div className="p-4 bg-brand-hover/20 rounded-lg space-y-3">
                  <label className="block text-xs font-bold text-gray-500 uppercase">Nomes das Equipes</label>
                  {teamNames.map((name, idx) => (
                    <input 
                      key={idx} type="text" value={name} 
                      onChange={(e) => {
                        const newNames = [...teamNames];
                        newNames[idx] = e.target.value;
                        setTeamNames(newNames);
                      }}
                      className="w-full p-2 text-sm rounded bg-brand-hover border border-gray-600 focus:border-brand-blue outline-none" 
                    />
                  ))}
                  <div className="flex gap-2">
                    <button type="button" onClick={() => teamNames.length < 4 && setTeamNames([...teamNames, `Time ${String.fromCharCode(65 + teamNames.length)}`])} className="text-xs bg-brand-blue/20 text-brand-blue px-3 py-1 rounded hover:bg-brand-blue/30 disabled:opacity-50" disabled={teamNames.length >= 4}>+ Adicionar</button>
                    <button type="button" onClick={() => teamNames.length > 2 && setTeamNames(teamNames.slice(0, -1))} className="text-xs bg-red-500/20 text-red-400 px-3 py-1 rounded hover:bg-red-500/30 disabled:opacity-50" disabled={teamNames.length <= 2}>- Remover</button>
                  </div>
                  <div className="mt-4 pt-3 border-t border-gray-700/50">
                    <label className="block text-xs font-bold text-gray-500 uppercase mb-2">Perguntas por Rodada: {questionsPerRound}</label>
                    <input type="range" min="1" max={count} value={questionsPerRound} onChange={(e) => setQuestionsPerRound(parseInt(e.target.value))} className="w-full h-2 rounded-lg appearance-none bg-gray-300 dark:bg-gray-700 accent-brand-blue" />
                  </div>
                </div>
              )}

              {/* Timer */}
              <div className="space-y-2">
                <div id="field-timer" className="flex items-center justify-between p-4 bg-brand-hover/30 rounded-lg">
                  <span className="text-sm font-bold">Temporizador por Pergunta</span>
                  <button 
                    type="button" 
                    onClick={() => {
                      const next = !enableTimer;
                      setEnableTimer(next);
                      if (!next) {
                        setTimeLimit(0);
                      } else if (timeLimit === 0) {
                        setTimeLimit(60);
                      }
                    }} 
                    className={`w-11 h-6 rounded-full transition-colors ${enableTimer ? 'bg-brand-blue' : 'bg-gray-500'}`}
                  >
                    <span className={`block w-4 h-4 bg-white rounded-full transition-transform ${enableTimer ? 'translate-x-6' : 'translate-x-1'}`} />
                  </button>
                </div>
                <div className="p-4 bg-brand-hover/20 rounded-lg space-y-4">
                  <div>
                    <label className="block text-xs font-bold text-gray-500 uppercase mb-2">Tempo Limite</label>
                    <div className="grid grid-cols-3 md:grid-cols-6 gap-2">
                      {TIME_OPTIONS.map((opt) => {
                        const isSelected = (enableTimer ? timeLimit : 0) === opt.value;
                        return (
                          <label key={opt.value} className="cursor-pointer">
                            <input 
                              type="radio" 
                              name="timeLimit" 
                              value={opt.value} 
                              checked={isSelected} 
                              onChange={() => {
                                if (opt.value === 0) {
                                  setEnableTimer(false);
                                  setTimeLimit(0);
                                } else {
                                  setEnableTimer(true);
                                  setTimeLimit(opt.value);
                                }
                              }} 
                              className="sr-only" 
                            />
                            <div className={`text-center py-1.5 rounded text-xs border transition-all ${isSelected ? 'bg-brand-blue text-white font-bold border-transparent shadow-md' : 'border-gray-500 text-gray-500 hover:border-brand-blue/50'}`}>
                              {opt.label}
                            </div>
                          </label>
                        );
                      })}
                    </div>
                  </div>
                </div>
              </div>

              {/* Count */}
              <div id="field-count">
                <label className="block text-sm font-bold mb-2">Total de Perguntas: {count}</label>
                <input type="range" min="5" max="50" value={count} onChange={(e) => setCount(parseInt(e.target.value))} className="w-full h-2 rounded-lg appearance-none bg-gray-300 dark:bg-gray-700 accent-brand-blue" />
                {isPrebuiltQuiz && !textoReduzido && <span className="text-[10px] text-brand-blue block mt-1 font-medium">Na biblioteca, você pode reduzir o total de perguntas, mas não exceder o limite do arquivo original.</span>}
              </div>
            </div>
          </div>
        )}

        {/* LIBRAS STEP 8 OR PT STEP 4 (AJUDAS & DICAS) */}
        {(currentStep === 8 || (interfaceLanguage === 'pt' && currentStep === 4)) && (
          <div className="space-y-6 animate-fade-in" id="field-hints">
            {/* Hints Config */}
            <div>
              <div className="flex justify-between mb-2">
                <label className="block text-sm font-bold text-gray-700 dark:text-gray-200">Limite de Dicas</label>
                <span className="text-sm font-bold text-brand-blue">{maxHints}</span>
              </div>
              <input
                type="range" min="0" max="10" value={maxHints}
                onChange={(e) => setMaxHints(parseInt(e.target.value))}
                className="w-full h-2 bg-gray-300 dark:bg-gray-700 rounded-lg appearance-none cursor-pointer accent-brand-blue touch-none"
              />
            </div>

            <div>
              <label className="block text-sm font-bold text-gray-700 dark:text-gray-200 mb-2">Tipos de Ajuda Disponíveis</label>
              <div className="grid grid-cols-2 gap-3">
                {HINT_TYPE_OPTIONS.map((opt) => {
                  const isSelected = hintTypes.includes(opt.value);
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => {
                        toggleHintType(opt.value);
                        if (sinalizar && onPlayGlosa) {
                          const glosa = OPTION_GLOSAS[opt.value] || opt.label.toUpperCase();
                          onPlayGlosa(glosa);
                        }
                      }}
                      className={`flex flex-col items-center justify-center p-3 rounded-lg border transition-all duration-200 ${isSelected
                        ? 'bg-brand-blue text-white border-transparent shadow-md'
                        : 'bg-brand-hover border-transparent text-gray-500 dark:text-gray-400 hover:text-brand-text hover:border-gray-500'
                        } ${highlightedValue === opt.value ? 'destaque-leitura ring-4 ring-brand-blue animate-pulse' : ''}`}
                      title={opt.label}
                    >
                      <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor" className={`w-8 h-8 mb-2 ${isSelected ? 'text-white' : 'opacity-70'}`}>
                        <path strokeLinecap="round" strokeLinejoin="round" d={opt.icon} />
                      </svg>
                      <span className="text-sm font-bold">{(textoReduzido && opt.labelLibras) || opt.label}</span>
                      <span className="text-xs opacity-70 mt-1">
                        {opt.value === HintType.STANDARD ? "Dica direta gerada automaticamente" : "Chat interativo para tirar dúvidas"}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {/* NAVIGATION */}
        <div className="flex flex-col gap-2 pt-4 border-t border-gray-700/30">
          {(() => {
            const selectedModeConfig = (appConfig?.topicModes || []).find((m: any) => m.value === mode);
            const modeRequiresInput = selectedModeConfig?.hasCustomInput || mode === TopicMode.OTHER;
            const isStep1Blocked = currentStep === 1 && (
              !mode ||
              (modeRequiresInput && !specificTopic.trim())
            );
            return (
              <>
                {isStep1Blocked && (
                  <p className="flex items-center justify-center gap-1.5 text-center text-sm text-gray-500 animate-fade-in">
                    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="w-4 h-4 shrink-0"><circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/></svg>
                    {!mode ? 'Selecione um tema para continuar' : 'Preencha o campo acima para continuar'}
                  </p>
                )}
                <div className="flex gap-4">
                  {currentStep > 1 && (
                    <button type="button" onClick={handlePrevStep} className="flex-1 py-3 bg-brand-hover text-brand-text font-bold rounded-full hover:bg-opacity-80 transition-colors">Voltar</button>
                  )}
                  {currentStep < TOTAL_STEPS ? (
                    <button
                      type="button"
                      onClick={handleNextStep}
                      disabled={isStep1Blocked}
                      className={`flex-1 py-3 font-bold rounded-full transition-colors shadow-lg ${
                        isStep1Blocked
                          ? 'bg-gray-700 text-gray-500 cursor-not-allowed'
                          : 'bg-brand-blue text-white hover:bg-opacity-90'
                      }`}
                    >Próximo</button>
                  ) : (
                    <button type="button" onClick={handleFinalSubmit} disabled={isLoading} className="flex-1 py-3 bg-brand-text text-brand-dark font-bold rounded-full hover:bg-opacity-90 flex justify-center items-center shadow-lg text-lg">
                      {isLoading ? "Gerando..." : "Iniciar Quiz"}
                    </button>
                  )}
                </div>
              </>
            );
          })()}
        </div>

      </form>
    </div>
  );
};

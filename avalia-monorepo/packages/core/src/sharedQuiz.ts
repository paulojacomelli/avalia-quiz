import {
  Difficulty,
  GeneratedQuiz,
  HintType,
  QuizConfig,
  QuizFormat,
  QuizQuestion,
  TopicMode,
} from './types';

export interface SharedQuizFollowUp {
  q: string;
  a: string;
}

export interface SharedQuizQuestion {
  id: string;
  difficulty: Difficulty;
  question: string;
  options: string[];
  correctAnswerIndex: number;
  correctAnswerText: string;
  reference: string;
  explanation: string;
  wrongExplanations: Record<string, string>;
  hints: [string, string, string];
  funFact: string;
  followUps: SharedQuizFollowUp[];
  glosa?: string;
}

export interface SharedQuizSessionTexts {
  opening: string;
  summaries: {
    low: string;
    medium: string;
    high: string;
    excellent: string;
  };
  streaks: {
    streak3: string;
    streak5: string;
    streak10: string;
  };
}

export interface SharedQuizDocument {
  id?: string;
  schemaVersion?: number;
  app: 'avalia-quiz' | 'avalia-jw-quiz' | 'avalia-kids-quiz';
  title: string;
  focalTheme: string;
  keywords: string[];
  config: {
    mode: TopicMode;
    subTopic?: string;
    specificTopic?: string;
    quizFormat: QuizFormat.MULTIPLE_CHOICE | QuizFormat.TRUE_FALSE;
    adaptiveDifficulty?: boolean;
    enableTimer?: boolean;
    timeLimit?: number;
    maxHints?: number;
    isTeamMode?: boolean;
    teams?: string[];
    librasEnabled?: boolean;
  };
  sessionTexts: SharedQuizSessionTexts;
  questions: SharedQuizQuestion[];
}

const APP_BY_STORAGE_PREFIX: Record<string, SharedQuizDocument['app']> = {
  'generic-quiz': 'avalia-quiz',
  'jw-quiz': 'avalia-jw-quiz',
  'kids-quiz': 'avalia-kids-quiz',
};

/** Um quiz só pode ser aberto no app para o qual foi criado. Prefixo desconhecido é recusado. */
export function isSharedQuizForApp(doc: Pick<SharedQuizDocument, 'app'>, storagePrefix: string): boolean {
  return APP_BY_STORAGE_PREFIX[storagePrefix] === doc.app;
}

const SHARED_QUIZ_ID_REGEX = /^[a-zA-Z0-9_-]{4,128}$/;

export function extractSharedQuizIdFromSearch(search: string): string | null {
  if (!search) return null;
  const params = new URLSearchParams(search);
  const raw = params.get('quiz');
  if (!raw) return null;
  const trimmed = raw.trim();
  return SHARED_QUIZ_ID_REGEX.test(trimmed) ? trimmed : null;
}

export function convertSharedQuizToGeneratedQuiz(
  doc: SharedQuizDocument,
  baseConfig?: Partial<QuizConfig>
): { quiz: GeneratedQuiz; config: QuizConfig } {
  const questions: QuizQuestion[] = doc.questions.map((q) => ({
    id: q.id,
    question: q.question,
    options: q.options,
    correctAnswerIndex: q.correctAnswerIndex,
    correctAnswerText: q.correctAnswerText,
    reference: q.reference,
    hint: q.hints[0] ?? '',
    explanation: q.explanation,
    glosa: q.glosa,
  }));

  const quiz: GeneratedQuiz = {
    title: doc.title,
    focalTheme: doc.focalTheme,
    keywords: doc.keywords,
    questions,
  };

  const config: QuizConfig = {
    mode: doc.config.mode,
    subTopic: doc.config.subTopic,
    specificTopic: doc.config.specificTopic,
    difficulty: doc.questions[0]?.difficulty ?? Difficulty.MEDIUM,
    temperature: baseConfig?.temperature ?? 0.7,
    quizFormat: doc.config.quizFormat,
    count: doc.questions.length,
    timeLimit: doc.config.timeLimit ?? baseConfig?.timeLimit ?? 30,
    maxHints: doc.config.maxHints ?? baseConfig?.maxHints ?? 3,
    hintTypes: baseConfig?.hintTypes ?? [HintType.STANDARD],
    enableTimer: doc.config.enableTimer ?? baseConfig?.enableTimer ?? true,
    enableTimerSound: baseConfig?.enableTimerSound ?? true,
    isTeamMode: doc.config.isTeamMode ?? false,
    teams: doc.config.teams ?? [],
    questionsPerRound: baseConfig?.questionsPerRound ?? doc.questions.length,
    tts: baseConfig?.tts ?? {
      enabled: false,
      autoRead: false,
      engine: 'browser',
      gender: 'female',
      rate: 1,
      volume: 1,
    },
    librasEnabled: doc.config.librasEnabled ?? baseConfig?.librasEnabled ?? false,
  };

  return { quiz, config };
}

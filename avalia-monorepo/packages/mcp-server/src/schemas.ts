import { z } from 'zod';
import { Difficulty, QuizFormat, TopicMode } from '@avalia/core';

export const AppTargetSchema = z.enum([
  'avalia-quiz',
  'avalia-jw-quiz',
  'avalia-kids-quiz',
]);

export type AppTarget = z.infer<typeof AppTargetSchema>;

// Tamanhos máximos: o endpoint é público, então todo texto precisa de teto.
const SHORT = 200;
const MEDIUM = 500;
const LONG = 1500;

export const FollowUpSchema = z.object({
  q: z.string().min(5).max(MEDIUM),
  a: z.string().min(10).max(LONG),
});

export const PreGeneratedQuestionSchema = z
  .object({
    id: z.string().min(1).max(SHORT),
    difficulty: z.nativeEnum(Difficulty),
    question: z.string().min(10).max(MEDIUM),
    options: z.array(z.string().min(1).max(SHORT)).min(2).max(4),
    correctAnswerIndex: z.number().int().min(0).max(3),
    correctAnswerText: z.string().min(1).max(SHORT),
    reference: z.string().min(1).max(MEDIUM),

    // Campos obrigatórios para eliminar BYOK em tempo de jogo
    explanation: z.string().min(15).max(LONG),
    wrongExplanations: z.record(z.enum(['0', '1', '2', '3']), z.string().min(10).max(LONG)),
    hints: z.tuple([
      z.string().min(5).max(MEDIUM), // Nível 1: dica leve
      z.string().min(5).max(MEDIUM), // Nível 2: dica forte
      z.string().min(5).max(MEDIUM), // Nível 3: quase a resposta
    ]),
    funFact: z.string().min(10).max(LONG),
    followUps: z.array(FollowUpSchema).min(1).max(4),

    // Opcional (ex.: acessibilidade Libras)
    glosa: z.string().max(LONG).optional(),
  })
  .superRefine((q, ctx) => {
    if (q.correctAnswerIndex >= q.options.length) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['correctAnswerIndex'],
        message: `Índice ${q.correctAnswerIndex} fora do limite de options (${q.options.length}).`,
      });
      return;
    }

    if (q.options[q.correctAnswerIndex] !== q.correctAnswerText) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['correctAnswerText'],
        message: 'correctAnswerText deve ser idêntico a options[correctAnswerIndex].',
      });
    }

    // Exige explicação para cada alternativa errada (indexada por posição)
    q.options.forEach((_, idx) => {
      if (idx !== q.correctAnswerIndex && !q.wrongExplanations[String(idx) as '0' | '1' | '2' | '3']) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['wrongExplanations', String(idx)],
          message: `Falta explicação para a alternativa errada de índice ${idx}.`,
        });
      }
    });
  });

export const SessionTextsSchema = z.object({
  opening: z.string().min(15).max(MEDIUM),
  summaries: z.object({
    low: z.string().min(15).max(MEDIUM),       // 0–40%
    medium: z.string().min(15).max(MEDIUM),    // 40–70%
    high: z.string().min(15).max(MEDIUM),      // 70–90%
    excellent: z.string().min(15).max(MEDIUM), // 90–100%
  }),
  streaks: z.object({
    streak3: z.string().min(5).max(SHORT),
    streak5: z.string().min(5).max(SHORT),
    streak10: z.string().min(5).max(SHORT),
  }),
});

export const QUIZ_SCHEMA_VERSION = 1;

export const CreateQuizBaseSchema = z.object({
  app: AppTargetSchema,
  title: z.string().min(3).max(SHORT),
  focalTheme: z.string().min(3).max(SHORT),
  keywords: z.array(z.string().min(2).max(SHORT)).min(2).max(5),
  config: z.object({
    mode: z.nativeEnum(TopicMode),
    subTopic: z.string().max(SHORT).optional(),
    specificTopic: z.string().max(SHORT).optional(),
    quizFormat: z.enum([QuizFormat.MULTIPLE_CHOICE, QuizFormat.TRUE_FALSE]),
    adaptiveDifficulty: z.boolean().default(true),
    enableTimer: z.boolean().default(true),
    timeLimit: z.number().int().min(10).max(300).default(30),
    maxHints: z.number().int().min(1).max(3).default(3),
    isTeamMode: z.boolean().default(false),
    teams: z.array(z.string().max(SHORT)).max(10).default([]),
    librasEnabled: z.boolean().default(false),
  }),
  sessionTexts: SessionTextsSchema,
  questions: z.array(PreGeneratedQuestionSchema).min(5).max(30),
});

export const CreateQuizInputSchema = CreateQuizBaseSchema.superRefine((data, ctx) => {
  if (data.config.quizFormat === QuizFormat.TRUE_FALSE) {
    data.questions.forEach((q, idx) => {
      if (q.options.length !== 2) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['questions', idx, 'options'],
          message: `No formato TRUE_FALSE, a pergunta ${idx} deve ter exatamente 2 opções (recebeu ${q.options.length}).`,
        });
      }
      if (q.correctAnswerIndex > 1) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['questions', idx, 'correctAnswerIndex'],
          message: `No formato TRUE_FALSE, correctAnswerIndex deve ser 0 ou 1 (recebeu ${q.correctAnswerIndex}).`,
        });
      }
    });
  }

  if (data.config.adaptiveDifficulty) {
    const presentLevels = new Set(data.questions.map((q) => q.difficulty));
    for (const level of [Difficulty.EASY, Difficulty.MEDIUM, Difficulty.HARD]) {
      if (!presentLevels.has(level)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['questions'],
          message: `Com adaptiveDifficulty ativo, é necessário ao menos 1 pergunta no nível "${level}".`,
        });
      }
    }
  }
});

export type CreateQuizInput = z.infer<typeof CreateQuizInputSchema>;

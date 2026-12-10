import { isSharedQuizForApp } from './sharedQuiz';
import { describe, it, expect } from 'vitest';
import { Difficulty, QuizFormat, TopicMode } from './types';
import {
  convertSharedQuizToGeneratedQuiz,
  extractSharedQuizIdFromSearch,
  type SharedQuizDocument,
} from './sharedQuiz';

describe('extractSharedQuizIdFromSearch', () => {
  it('extrai ID válido do parâmetro ?quiz=', () => {
    expect(extractSharedQuizIdFromSearch('?quiz=abc123XYZ')).toBe('abc123XYZ');
    expect(extractSharedQuizIdFromSearch('?foo=1&quiz=quiz_01-ab')).toBe('quiz_01-ab');
  });

  it('retorna null quando ausente, vazio ou inválido', () => {
    expect(extractSharedQuizIdFromSearch('')).toBeNull();
    expect(extractSharedQuizIdFromSearch('?quiz=')).toBeNull();
    expect(extractSharedQuizIdFromSearch('?quiz=ab')).toBeNull();
    expect(extractSharedQuizIdFromSearch('?quiz=abc$invalid!')).toBeNull();
  });
});

describe('convertSharedQuizToGeneratedQuiz', () => {
  it('converte SharedQuizDocument em GeneratedQuiz e QuizConfig', () => {
    const doc: SharedQuizDocument = {
      id: 'doc-1234',
      schemaVersion: 1,
      app: 'avalia-quiz',
      title: 'Quiz de Física',
      focalTheme: 'Mecânica Clássica',
      keywords: ['física', 'newton'],
      config: {
        mode: TopicMode.ACADEMIC,
        quizFormat: QuizFormat.MULTIPLE_CHOICE,
        enableTimer: true,
        timeLimit: 45,
        maxHints: 3,
      },
      sessionTexts: {
        opening: 'Bem-vindo ao quiz!',
        summaries: {
          low: 'Resumo baixo.',
          medium: 'Resumo médio.',
          high: 'Resumo alto.',
          excellent: 'Resumo excelente.',
        },
        streaks: {
          streak3: '3 seguidas!',
          streak5: '5 seguidas!',
          streak10: '10 seguidas!',
        },
      },
      questions: [
        {
          id: 'q-1',
          difficulty: Difficulty.EASY,
          question: 'Qual a unidade de força no SI?',
          options: ['Joule', 'Newton', 'Watt', 'Pascal'],
          correctAnswerIndex: 1,
          correctAnswerText: 'Newton',
          reference: 'Sistema Internacional de Unidades',
          explanation: 'A unidade de força no SI é o Newton (N).',
          wrongExplanations: {
            '0': 'Joule é unidade de energia.',
            '2': 'Watt é unidade de potência.',
            '3': 'Pascal é unidade de pressão.',
          },
          hints: ['Nome de um famoso físico inglês.', 'Começa com N.', 'Newton.'],
          funFact: '1 N equivale a 1 kg·m/s².',
          followUps: [{ q: 'Quem foi Newton?', a: 'Físico e matemático inglês.' }],
        },
      ],
    };

    const { quiz, config } = convertSharedQuizToGeneratedQuiz(doc);
    expect(quiz.title).toBe('Quiz de Física');
    expect(quiz.focalTheme).toBe('Mecânica Clássica');
    expect(quiz.questions).toHaveLength(1);
    expect(quiz.questions[0].hint).toBe('Nome de um famoso físico inglês.');
    expect(config.count).toBe(1);
    expect(config.timeLimit).toBe(45);
    expect(config.quizFormat).toBe(QuizFormat.MULTIPLE_CHOICE);
  });
});

describe('isSharedQuizForApp', () => {
  it('aceita apenas o app para o qual o quiz foi criado', () => {
    expect(isSharedQuizForApp({ app: 'avalia-kids-quiz' }, 'kids-quiz')).toBe(true);
    expect(isSharedQuizForApp({ app: 'avalia-quiz' }, 'kids-quiz')).toBe(false);
    expect(isSharedQuizForApp({ app: 'avalia-quiz' }, 'desconhecido')).toBe(false);
  });
});

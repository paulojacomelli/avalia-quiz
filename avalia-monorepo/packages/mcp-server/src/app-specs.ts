import { Difficulty, QuizFormat, TopicMode } from '@avalia/core';
import type { AppTarget } from './schemas.js';

interface AppSpecConfig {
  baseUrl: string;
  guidelines: string[];
}

export function getAppBaseUrl(app: AppTarget): string {
  switch (app) {
    case 'avalia-quiz':
      return process.env.AVALIA_QUIZ_URL || 'https://avalia-quiz.web.app';
    case 'avalia-jw-quiz':
      return process.env.AVALIA_JW_QUIZ_URL || 'https://avalia-jw-quiz.web.app';
    case 'avalia-kids-quiz':
      return process.env.AVALIA_KIDS_QUIZ_URL || 'https://avalia-kids-quiz.web.app';
  }
}

const APP_GUIDELINES: Record<AppTarget, string[]> = {
  'avalia-quiz': [
    'Público geral: tom educativo, claro, envolvente e preciso.',
    'Alternativas plausíveis e bem distribuídas, evitando pegadinhas ambíguas.',
    'Referências verificáveis (livros, artigos, fatos históricos ou científicos).',
  ],
  'avalia-jw-quiz': [
    'Conteúdo bíblico/teocrático: fidelidade estrita às Escrituras (Tradução do Novo Mundo) e publicações oficiais.',
    'Referências devem citar livro, capítulo e versículo bíblico ou publicação específica.',
    'Tom respeitoso, edificante e adequado para estudo em família ou congregação.',
  ],
  'avalia-kids-quiz': [
    'Público infantil: linguagem simples, lúdica, positiva e encorajadora.',
    'Perguntas curtas, vocabulário acessível e explicações didáticas sem termos técnicos pesados.',
    'Evitar temas assustadores, violentos ou inadequados para crianças.',
  ],
};

export function getQuizSpec(app: AppTarget) {
  const baseUrl = getAppBaseUrl(app);
  const spec: AppSpecConfig = {
    baseUrl,
    guidelines: APP_GUIDELINES[app],
  };

  return {
    app,
    baseUrl: spec.baseUrl,
    guidelines: spec.guidelines,
    enums: {
      Difficulty: Object.values(Difficulty),
      TopicMode: Object.values(TopicMode),
      QuizFormat: [QuizFormat.MULTIPLE_CHOICE, QuizFormat.TRUE_FALSE],
    },
    contract: {
      questionsCount: { min: 5, max: 30 },
      keywordsCount: { min: 2, max: 5 },
      hintsPerQuestion: 3,
      requiredQuestionFields: [
        'id',
        'difficulty',
        'question',
        'options (2 a 4)',
        'correctAnswerIndex (0..options.length-1)',
        'correctAnswerText (idêntico a options[correctAnswerIndex])',
        'reference',
        'explanation (min 15 chars)',
        'wrongExplanations (chave para cada índice errado)',
        'hints (tupla com 3 níveis: leve, forte, quase a resposta)',
        'funFact (min 10 chars)',
        'followUps (1 a 4 pares { q, a })',
      ],
      requiredSessionTexts: [
        'opening',
        'summaries.{low, medium, high, excellent}',
        'streaks.{streak3, streak5, streak10}',
      ],
    },
  };
}

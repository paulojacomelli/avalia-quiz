import { describe, it, expect } from 'vitest';
import { Difficulty, QuizFormat, TopicMode } from '@avalia/core';
import { CreateQuizInputSchema } from '../schemas.js';

function makeQuestion(index: number, difficulty: Difficulty = Difficulty.MEDIUM) {
  return {
    id: `q-${index}`,
    difficulty,
    question: `Pergunta de exemplo número ${index} com texto suficientemente longo?`,
    options: ['Opção A', 'Opção B', 'Opção C', 'Opção D'],
    correctAnswerIndex: 1,
    correctAnswerText: 'Opção B',
    reference: `Referência ${index}`,
    explanation: 'Explicação detalhada e didática do porquê a Opção B está correta.',
    wrongExplanations: {
      '0': 'A Opção A está incorreta porque não corresponde ao conceito.',
      '2': 'A Opção C está incorreta porque confunde os termos.',
      '3': 'A Opção D está incorreta porque inverte a ordem.',
    },
    hints: [
      'Dica leve sobre o tema.',
      'Dica forte eliminando duas opções.',
      'Quase a resposta: começa com B.',
    ] as [string, string, string],
    funFact: 'Curiosidade interessante relacionada ao assunto da pergunta.',
    followUps: [
      {
        q: 'Por que isso importa?',
        a: 'Porque ajuda a consolidar o entendimento do conceito principal.',
      },
    ],
  };
}

function makeValidPayload() {
  return {
    app: 'avalia-quiz' as const,
    title: 'Quiz de Teste',
    focalTheme: 'Ciência Geral',
    keywords: ['ciência', 'física'],
    config: {
      mode: TopicMode.ACADEMIC,
      quizFormat: QuizFormat.MULTIPLE_CHOICE,
    },
    sessionTexts: {
      opening: 'Bem-vindo ao quiz de Ciência Geral! Vamos começar.',
      summaries: {
        low: 'Bom começo! Continue praticando para melhorar sua pontuação.',
        medium: 'Bom trabalho! Você acertou boa parte das questões.',
        high: 'Ótimo desempenho! Você domina bem este assunto.',
        excellent: 'Excelente! Pontuação quase perfeita neste quiz.',
      },
      streaks: {
        streak3: '3 acertos seguidos!',
        streak5: '5 acertos seguidos! Incrível!',
        streak10: '10 acertos seguidos! Imparável!',
      },
    },
    questions: [
      makeQuestion(1, Difficulty.EASY),
      makeQuestion(2, Difficulty.EASY),
      makeQuestion(3, Difficulty.MEDIUM),
      makeQuestion(4, Difficulty.MEDIUM),
      makeQuestion(5, Difficulty.HARD),
    ],
  };
}

describe('CreateQuizInputSchema', () => {
  it('aceita payload válido completo', () => {
    const result = CreateQuizInputSchema.safeParse(makeValidPayload());
    expect(result.success).toBe(true);
  });

  it('rejeita correctAnswerIndex fora do limite de options', () => {
    const payload = makeValidPayload();
    payload.questions[0].correctAnswerIndex = 4;
    const result = CreateQuizInputSchema.safeParse(payload);
    expect(result.success).toBe(false);
  });

  it('rejeita correctAnswerText divergente de options[correctAnswerIndex]', () => {
    const payload = makeValidPayload();
    payload.questions[0].correctAnswerText = 'Opção A';
    const result = CreateQuizInputSchema.safeParse(payload);
    expect(result.success).toBe(false);
  });

  it('rejeita quando falta explicação em wrongExplanations para alternativa errada', () => {
    const payload = makeValidPayload();
    delete (payload.questions[0].wrongExplanations as Record<string, string>)['2'];
    const result = CreateQuizInputSchema.safeParse(payload);
    expect(result.success).toBe(false);
  });

  it('rejeita hints com quantidade diferente de 3', () => {
    const payload = makeValidPayload();
    (payload.questions[0] as unknown as { hints: string[] }).hints = [
      'Dica 1 suficiente',
      'Dica 2 suficiente',
    ];
    const result = CreateQuizInputSchema.safeParse(payload);
    expect(result.success).toBe(false);
  });

  it('rejeita questions com menos de 5 itens', () => {
    const payload = makeValidPayload();
    payload.questions = payload.questions.slice(0, 4);
    const result = CreateQuizInputSchema.safeParse(payload);
    expect(result.success).toBe(false);
  });

  it('rejeita TRUE_FALSE quando alguma pergunta tem 4 opções', () => {
    const payload = makeValidPayload();
    payload.config.quizFormat = QuizFormat.TRUE_FALSE;
    const result = CreateQuizInputSchema.safeParse(payload);
    expect(result.success).toBe(false);
  });

  it('aceita TRUE_FALSE quando todas as perguntas têm 2 opções e correctAnswerIndex 0 ou 1', () => {
    const payload = makeValidPayload();
    payload.config.quizFormat = QuizFormat.TRUE_FALSE;
    payload.questions = payload.questions.map((q) => ({
      ...q,
      options: ['Verdadeiro', 'Falso'],
      correctAnswerIndex: 0,
      correctAnswerText: 'Verdadeiro',
      wrongExplanations: {
        '1': 'Falso está incorreto porque a afirmação é verdadeira.',
      },
    }));
    const result = CreateQuizInputSchema.safeParse(payload);
    expect(result.success).toBe(true);
  });

  it('rejeita adaptiveDifficulty true quando falta algum nível de dificuldade', () => {
    const payload = makeValidPayload();
    payload.questions = payload.questions.map((q) => ({
      ...q,
      difficulty: Difficulty.EASY,
    }));
    const result = CreateQuizInputSchema.safeParse(payload);
    expect(result.success).toBe(false);
  });

  it('aceita adaptiveDifficulty false quando todas as perguntas têm o mesmo nível', () => {
    const payload = {
      ...makeValidPayload(),
      config: {
        ...makeValidPayload().config,
        adaptiveDifficulty: false,
      },
    };
    payload.questions = payload.questions.map((q) => ({
      ...q,
      difficulty: Difficulty.EASY,
    }));
    const result = CreateQuizInputSchema.safeParse(payload);
    expect(result.success).toBe(true);
  });
});

describe('limites de tamanho', () => {
  it('recusa textos acima do máximo', () => {
    const payload = makeValidPayload();
    payload.title = 'a'.repeat(201);
    expect(CreateQuizInputSchema.safeParse(payload).success).toBe(false);
  });
});

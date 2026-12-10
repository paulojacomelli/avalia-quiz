import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { AppTargetSchema, CreateQuizBaseSchema, CreateQuizInputSchema } from './schemas.js';
import { getQuizSpec } from './app-specs.js';
import { saveSharedQuiz } from './firestore.js';
import type { WriteRateLimiter } from './rate-limit.js';

export function createAvaliaMcpServer(
  clientKey: string,
  rateLimiter: WriteRateLimiter
): McpServer {
  const server = new McpServer({
    name: 'avalia-mcp-server',
    version: '0.1.0',
  });

  server.tool(
    'get_quiz_spec',
    'Retorna o contrato JSON, enums e diretrizes editoriais para gerar um quiz pré-pronto em um dos apps Avalia.',
    {
      app: AppTargetSchema,
    },
    async ({ app }) => {
      const spec = getQuizSpec(app);
      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify(spec, null, 2),
          },
        ],
      };
    }
  );

  server.tool(
    'create_quiz',
    'Valida um quiz pré-gerado completo (perguntas, explicações, dicas, follow-ups e textos de sessão), salva em shared_quizzes/{id} no Firestore e retorna a URL pronta.',
    CreateQuizBaseSchema.shape,
    async (rawInput) => {
      const parsed = CreateQuizInputSchema.safeParse(rawInput);
      if (!parsed.success) {
        return {
          isError: true,
          content: [
            {
              type: 'text',
              text: JSON.stringify(
                {
                  error: 'ValidationError',
                  issues: parsed.error.issues,
                },
                null,
                2
              ),
            },
          ],
        };
      }

      const rate = rateLimiter.check(clientKey);
      if (!rate.allowed) {
        return {
          isError: true,
          content: [
            {
              type: 'text',
              text: JSON.stringify(
                {
                  error: 'RateLimitExceeded',
                  message: `Limite de criação de quizzes atingido. Tente novamente em ${rate.retryAfterSeconds}s.`,
                  retryAfterSeconds: rate.retryAfterSeconds,
                },
                null,
                2
              ),
            },
          ],
        };
      }

      const result = await saveSharedQuiz(parsed.data);
      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify(
              {
                id: result.id,
                url: result.url,
                app: parsed.data.app,
                title: parsed.data.title,
                questionCount: parsed.data.questions.length,
              },
              null,
              2
            ),
          },
        ],
      };
    }
  );

  return server;
}

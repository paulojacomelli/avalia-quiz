# Plano: sair do Firebase para Vercel + Supabase

Situação levantada em 10/12/2026.

## O que já está no Supabase
- Login (Google, e-mail e anônimo), perfis e administradores.
- Quizzes gerados, biblioteca, keywords, telemetria e áudios.
- Esquema em `avalia-monorepo/supabase/migrations/`.

## O que ainda depende do Firebase

| Parte | Onde | Destino |
|---|---|---|
| Abrir quiz compartilhado (`?quiz=`) | `services/src/firebase.ts`, `GameEngine.tsx` | Tabela `shared_quizzes` no Supabase |
| Servidor MCP (gravação e limite de uso) | `mcp-server/src/firestore.ts`, `rate-limit.ts` | Supabase; continua na Vercel |
| Proxy de geração e lista de modelos | `functions/src/index.ts` | Vercel Functions |
| Hospedagem dos sites | `firebase.json`, workflows `deploy-firebase*.yml` | Vercel |
| Scripts antigos | `scripts/*.mjs` | Remover |

**Lacuna atual:** o app chama a Edge Function `quiz-proxy`, mas o projeto Supabase não tem nenhuma função publicada. Os caminhos que dependem dela não funcionam hoje.

## Etapas
Cada etapa é testada na `dev` antes da próxima. O Firebase só é desligado no fim.

- [ ] 1. Quiz compartilhado e MCP: criar `shared_quizzes` (leitura pública por id, escrita só pelo servidor), trocar o código e copiar os links existentes **mantendo os mesmos ids**.
- [ ] 2. Proxy: portar para Vercel Functions o que o app usa, no lugar de `quiz-proxy`.
- [ ] 3. Dados: conferir se os quizzes e a telemetria do Firestore já foram copiados; copiar o que faltar.
- [ ] 4. Hospedagem: um projeto Vercel por app (quiz, JW e kids), com as variáveis de ambiente.
- [ ] 5. Login: conferir as URLs de retorno do Google no Supabase para os domínios novos.
- [ ] 6. Redirecionar os endereços `*.web.app` para a Vercel.
- [ ] 7. Remover pacotes, código, workflows e arquivos do Firebase.

## A decidir
1. **Domínios:** os links já distribuídos usam `*.web.app`. A proposta é manter o Firebase Hosting só redirecionando; desligá-lo quebra esses links.
2. **Apps:** migrar os três, ou algum será aposentado?

## Riscos
- O plano gratuito do Supabase pausa projetos parados, o que derrubaria o app. Para produção, considerar o plano pago ou monitorar o uso.
- Contas criadas no Firebase Auth não passam automaticamente para o Supabase.

---

# Plano: entrada por chave própria (1.9.84)

- Modelo automático: último que funcionou, `preferred_order` do admin, padrões, lista do provedor.
- Chave lembrada no aparelho; "Alterar Chave / Sair" apaga.
- Código de acesso e PRO passam pela Edge Function `quiz-proxy`.

## Publicação (nesta ordem)
1. Aplicar `supabase/migrations/20261210_seguranca_acesso.sql`.
2. `supabase secrets set ACCESS_CODE=... GOOGLE_AI_KEY=...`
3. `supabase functions deploy quiz-proxy`
4. Publicar os apps.

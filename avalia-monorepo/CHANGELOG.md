# Changelog

Todas as mudanças notáveis neste projeto serão documentadas neste arquivo.

O formato segue o padrão [Keep a Changelog](https://keepachangelog.com/pt-BR/1.0.0/),
e este projeto adere ao [Versionamento Semântico](https://semver.org/lang/pt-BR/).

---

## [1.9.126] - 2026-12-11

### Corrigido
- Libras: expressões do avatar usam os nomes aceitos pelo VLibras
- Libras: glosas do glossário com acento, e palavras fora dele não são mais descartadas
- Libras: validador lê o dicionário oficial atual
- Exclusão de quiz no Firebase falhava por falta do import `deleteDoc`

### Adicionado
- Documentação local do VLibras em `docs/vlibras/`

## [1.9.121] - 2026-12-10

### Adicionado
- Em "Outro", os botões Tema e Página Específica são destacados enquanto o avatar fala de cada um

## [1.9.120] - 2026-12-10

### Corrigido
- Glosa de "Outro" passa a ser `OUTRO DIGITAR` (existe sinal no dicionário)

## [1.9.119] - 2026-12-10

### Adicionado
- Ao escolher um tema com sub-opções, o avatar diz o que fazer (`BÍBLIA ESCOLHER`; em Outro, `TEMA DIGITAR WWW LINK`)

## [1.9.118] - 2026-12-10

### Alterado
- Listas de subtema começam sem opção marcada e pedem a escolha antes de avançar

## [1.9.117] - 2026-12-10

### Corrigido
- Respiro acima e abaixo da barra de etapas em Libras

## [1.9.116] - 2026-12-10

### Alterado
- Em Libras, número da etapa dentro da barra de progresso

## [1.9.115] - 2026-12-10

### Alterado
- Avalia JW Quiz: o tema "Geral" não pede mais subtema

## [1.9.114] - 2026-12-10

### Alterado
- Em Libras, indicador de etapas mais compacto

## [1.9.113] - 2026-12-10

### Alterado
- Em Libras, "Assunto Específico" aparece como "Outro" e sinaliza `OUTRO DIGITE`

## [1.9.112] - 2026-12-10

### Alterado
- Em Libras, cards de tema mais baixos, com ícone e nome em linha (2 colunas)

## [1.9.111] - 2026-12-10

### Alterado
- Listas e janelas flutuantes abrem como folha inferior, no estilo das Configurações
- Destaque da leitura em Libras na cor do tema

## [1.9.110] - 2026-12-10

### Adicionado
- Em Libras, a primeira tela é lida automaticamente, destacando cada opção; tocar no formulário interrompe

## [1.9.109] - 2026-12-10

### Alterado
- "A História" (Avalia JW Quiz) sinaliza `TJ HISTORIA`

### Corrigido
- Fala agendada após as boas-vindas podia sobrepor a opção escolhida (as boas-vindas deixaram de tocar)

## [1.9.108] - 2026-12-10

### Adicionado
- Zoom do avatar de Libras (botões + e −)

### Alterado
- Em Libras, "Livros da Bíblia" aparece como "Bíblia"

### Corrigido
- O avatar não sinalizava a opção tocada (o filtro local descartava palavras, e faltavam acentos nas glosas)

## [1.9.107] - 2026-12-10

### Adicionado
- Botão para ocultar ou mostrar a legenda de Libras
- O avatar sinaliza a opção selecionada na configuração do quiz

### Alterado
- Em Libras, a configuração mostra só os números das etapas e "Escolha um Tema"

### Corrigido
- Legenda preta original reaparecendo atrás da branca

## [1.9.106] - 2026-12-10

### Alterado
- Botões do avatar centralizados na vertical
- Avatar de Libras com brilho, contraste e saturação reduzidos
- Modo Libras com menos texto na configuração do quiz (o português mantém os textos)

## [1.9.105] - 2026-12-10

### Adicionado
- Botão para trocar o personagem de Libras (Ícaro, Hosana, Guga)

## [1.9.104] - 2026-12-10

### Alterado
- Legenda do avatar de Libras em branco, desenhada pelo app
- Removido o subtítulo da tela "Configurar Quiz"

## [1.9.103] - 2026-12-10

### Alterado
- Divisória do painel de Libras mais discreta

## [1.9.102] - 2026-12-10

### Corrigido
- Fundo do avatar de Libras desenhado em cinza pelo próprio player (continuava branco em alguns navegadores)

## [1.9.101] - 2026-12-10

### Corrigido
- Carregamento do avatar de Libras sem a abertura branca nem a faixa embaixo

## [1.9.100] - 2026-12-10

### Alterado
- Fundo do avatar de Libras em cinza escuro

### Corrigido
- Sinais de Libras bloqueados por CORS (dicionário passa a vir de `dicionario2.vlibras.gov.br`)

## [1.9.99] - 2026-12-10

### Corrigido
- Avatar de Libras voltou a carregar (o VLibras mudou os arquivos de lugar)

## [1.9.98] - 2026-12-10

### Alterado
- Configurações em folha inferior, com ícones em idioma e narração

## [1.9.97] - 2026-12-10

### Alterado
- Idioma e narração movidos do topo para o menu de configurações

## [1.9.96] - 2026-12-10

### Removido
- Botões "Criar com IA" e "Biblioteca Comunitária" do formulário (já estão na barra inferior)

## [1.9.95] - 2026-12-10

### Corrigido
- Nomes dos passos não quebram mais no meio em telas estreitas

## [1.9.94] - 2026-12-10

### Alterado
- Barra inferior: "Alterar chave" no lugar de "Guia"

## [1.9.93] - 2026-12-10

### Adicionado
- Barra de navegação inferior na configuração do quiz

### Corrigido
- "Guia" do menu de configurações não abria

## [1.9.92] - 2026-12-10

### Alterado
- Modal de conta redesenhado

## [1.9.91] - 2026-12-10

### Alterado
- "Entrar" e "Código de acesso" abrem em modal

## [1.9.90] - 2026-12-10

### Alterado
- Modal de chaves simplificado: só o nome e o tipo (Free tier ou Pago)

## [1.9.89] - 2026-12-10

### Alterado
- Criação de chave em modal, com o free tier de cada provedor

## [1.9.88] - 2026-12-10

### Adicionado
- Limite gratuito de cada provedor na lista de criação de chave

## [1.9.87] - 2026-12-10

### Adicionado
- Botão flutuante de idioma (PT/Libras) desde a tela de entrada

## [1.9.86] - 2026-12-10

### Alterado
- Chaves do ChatGPT e do Claude aceitas; lista "Criar chave grátis" recolhida por padrão

## [1.9.85] - 2026-12-10

### Corrigido
- Links para criar chave alinhados na tela de entrada

## [1.9.84] - 2026-12-10

### Alterado
- Tela de entrada centrada em chave própria (Google, Groq ou OpenRouter), com código de acesso e conta opcionais
- O modelo de IA passa a ser escolhido automaticamente, com troca quando um falha
- Sessão anônima criada em segundo plano ao entrar

### Segurança
- Políticas e permissões de `profiles`: cada usuário lê o próprio perfil (antes o PRO não era reconhecido) e só admins alteram
- Código de acesso conferido somente no servidor (`quiz-proxy`)

## [1.9.58] - 2026-08-03

### Adicionado
- Telemetria `model_validation` em `validateApiKey` — registra validações de chaves de API (sucesso e falha) no Firestore com provider, model e duração
- Evento `model_validation` adicionado ao union type `TelemetryEventType`

### Alterado
- Runtime das Cloud Functions: Node.js 20 → Node.js 22 (`firebase.json` + `functions/package.json`)
- `engines.node` das functions: `"22"` → `">=22"` (forward-compatible com Node 24+)
- Autenticação CI/CD: `FIREBASE_TOKEN` (deprecated) → `GOOGLE_APPLICATION_CREDENTIALS` (Service Account)
- `package-lock.json` atualizado (invalida cache antigo do runner com entrada `functions@1.0.0`)

### Removido
- Bloco legado de leitura de `admin_key_*` e `admin_key` do Firestore em `resolveAutoConnection.ts` — campos migrados para GCP Secret Manager
- Import morto de `resolveAutoConnection` em `GameEngine.tsx` (função nunca foi chamada)

### Corrigido
- Deploy paralelo `dev` + `main` causando HTTP 409 nas Cloud Functions — estabelecido fluxo sequencial
- `EBADENGINE` de `functions@1.0.0` no CI causado por cache stale do runner

### Segurança
- Migração completa de autenticação Firebase para Service Account JSON via GitHub Secrets

---

## [1.9.57] - 2026-07-31

### Adicionado
- Sistema de `customProviderService.ts` com CRUD completo para provedores de IA personalizados
- `CustomProviderModal.tsx` para criação e edição de provedores customizados

### Corrigido
- Rules of Hooks violation em `GameEngine.tsx` (early returns antes dos hooks)
- `resolveAiModelLabel()` lançando exceção quando `provider` é `undefined` em `useGameLoop`

---

## [1.9.52] - 2026-07-25

### Adicionado
- Design system atualizado com componentes de glassmorphism e micro-animações
- Suporte a múltiplos provedores de IA: OpenRouter, Groq, Claude, DeepSeek, OpenAI

### Alterado
- Chaves de API migradas do Firestore para GCP Secret Manager
- Arquitetura de Cloud Functions: `generateQuizProxy` e `getAvailableModelsProxy`

---

_Releases anteriores a 1.9.52 não foram documentadas retroativamente._

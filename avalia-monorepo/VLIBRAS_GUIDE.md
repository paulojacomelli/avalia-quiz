# 📘 Guia Consolidado de Integração e Correção do VLibras

**Data de Atualização**: 27 de Julho de 2026  
**Versão Atual**: `1.4.5-beta` → `1.4.7`  
**Status**: 🟢 Produção / Validado


> **12/2026:** a referência atual é [docs/vlibras/](docs/vlibras/README.md). Onde este guia divergir, vale a de lá.

---

## 📌 1. Visão Geral & Arquitetura

O ecossistema **VLibras** no Avalia Monorepo fornece a tradução de interface e o suporte de acessibilidade em Libras (Língua Brasileira de Sinais). Este guia consolida o histórico de correções do motor Unity, o ajuste nos métodos de reprodução e o funcionamento do **Runtime Safeguard** (validador de dicionário).

### Diagrama de Arquitetura da Solução
```
┌──────────────────────────────────────────────────────────────┐
│ GameEngine / Design System (UI do Quiz)                      │
└──────────────────────────────────────────────────────────────┘
                             ↓
┌──────────────────────────────────────────────────────────────┐
│ Validador de Dicionário (Runtime Safeguard)                   │
│ - packages/core/src/vlibras-dictionary-validator.ts         │
│ - Sanitiza glosas e remove tokens inválidos (evita 404)      │
└──────────────────────────────────────────────────────────────┘
                             ↓
┌──────────────────────────────────────────────────────────────┐
│ Componente VLibras / VLibrasHandle                           │
│ - packages/design-system/src/components/VLibras.tsx          │
│ - Chama player.play(glosaSanitizada)                        │
└──────────────────────────────────────────────────────────────┘
                             ↓
┌──────────────────────────────────────────────────────────────┐
│ Motor Unity / Player WebGL (CDN Oficial / Bridge JS)        │
└──────────────────────────────────────────────────────────────┘
```

---

## 🔧 2. Correção do Motor Unity (Script Error & Fallback)

### Problema Histórico
Erros do tipo `"An error occurred running the Unity content on this page. Script error."` ocorriam devido à desincronização entre o bundle local `vlibras-player.js` e a estrutura de pacotes do UnityLoader.

### Soluções Aplicadas
1. **Monkey Patch de Métodos Internos**:
   - Sobrescrita de `_getTargetScript()` e `_initializeTarget()` no `VLibras.tsx` apontando para a CDN oficial do governo (`https://vlibras.gov.br`).
2. **Fallback Automático via CDN**:
   - Se o script local falhar ou apresentar bloqueio, o componente migra silenciosamente para o script remoto oficial `https://vlibras.gov.br/app/vlibras-plugin.js`.
3. **Cabeçalhos de Origem e CORS**:
   - Adicionada a propriedade `crossOrigin = 'anonymous'` ao elemento `<script>` dinâmico.

---

## 🛠️ 3. Correção de Métodos & Runtime Safeguard

### A. Correção da API de Reprodução (`playGlosa()` → `play()`)
- **Falha Anterior**: Vários arquivos chamavam o método inexistente `playGlosa()`.
- **Correção**: Toda a camada do `GameEngine` e componentes de teste chamam estritamente o método nativo da ponte:
  ```typescript
  vlibrasRef.current?.play(glosaSanitizada);
  ```

### B. Funcionamento do Runtime Safeguard
O módulo `vlibras-dictionary-validator.ts` impede a soletração (datilologia) causada por tokens inexistentes na CDN oficial do governo.

#### Estratégia de Validação Determinística:
1. **Verificação Exata**: Checa se o token completo existe no dicionário (ex: `"BEM_VINDO"`).
2. **Remoção de Sufixo de Variação**: Transforma `"DOIS.1"` em `"DOIS"`.
3. **Remoção de Desambiguação**: Transforma `"BANCO&DINHEIRO"` em `"BANCO"`.
4. **Respeito a Marcadores**: Preserva marcadores de pontuação (`"[PONTO]"`, `"[INTERROGACAO]"`).
5. **Rejeição**: Se todas as estratégias falharem, o token é removido para prevenir datilologia.

---

## 📊 4. Matriz de Componentes e ArquivosAfetados

| Módulo / Arquivo | Responsabilidade | Status |
|------------------|-------------------|--------|
| `packages/core/src/vlibras-dictionary-validator.ts` | Validação determinística de glosas contra a API oficial. | ✅ Implementado |
| `packages/design-system/src/components/VLibras.tsx` | Componente React com monkey patch e suporte WebGL. | ✅ Estável |
| `packages/game-engine/src/GameEngine.tsx` | Orquestração dos estados do jogo e envio de glosas limpas. | ✅ Integrado |
| `packages/design-system/src/components/VLibrasControls.tsx` | UI dos controles flutuantes de velocidade, avatar e replay. | ✅ Integrado |

---

## 🧪 5. Guia de Teste e Validação

Para validar o funcionamento correto da integração do VLibras:

1. Inicie a aplicação localmente:
   ```powershell
   npm run dev --prefix avalia-monorepo
   ```
2. Abra o aplicativo em `http://localhost:5173` ou `http://localhost:5174`.
3. Ative o modo **LIBRAS** no painel de configurações.
4. Abra o DevTools (Console) e verifique os logs do validador:
   - Status do cache: `[VLibras Validator] Dicionário oficial carregado com sucesso.`
   - Confirmar ausência de chamadas 404 e ausência de soletração letra-por-letra.

---

## 🧩 6. Ajustes para o VLibras 7 (12/2026, versões 1.9.99 a 1.9.104)

Onde houver divergência com as seções anteriores, vale esta. Os ajustes de código ficam em `packages/design-system/src/components/VLibras.tsx`.

| Sintoma | Causa | Solução |
| --- | --- | --- |
| Preso em "Carregando avatar..." | Os arquivos do Unity saíram de `/app/target/` (404) | Usar `/app/unity/unity-loader.js` e `/app/unity/playerweb.json` |
| Sinais não baixam (erro de CORS), avatar só soletra | O host `dicionario2-dth` redireciona para um endereço sem CORS | Em `apps/*/public/js/vlibras-player.js`, usar `https://dicionario2.vlibras.gov.br/static/BUNDLES/2018.3.1/WEBGL/` |
| Fundo branco | `playerweb.json` define `#FFFFFF` e o Unity limpa a tela em branco; em alguns navegadores a transparência não resolve | Interceptar `clearColor` do WebGL e trocar o branco por `#2b2b30` (`pintarFundoDoAvatar`) |
| Abertura branca e faixa embaixo ao carregar | O canvas nasce menor que o painel e desenha a abertura em branco | Canvas em 100% e invisível até o evento `load` |
| Legenda preta, ilegível no fundo escuro | A legenda é desenhada dentro do Unity, sem opção de cor | Desligar com `toggleSubtitle()` e desenhar em HTML a partir do evento `response:glosa` |

### Cuidados
- A documentação oficial não oferece opção para mudar o fundo; a personalização do avatar é restrita a instituições parceiras.
- Os três apps têm cópias iguais do `vlibras-player.js`: alterar sempre as três.
- Depois de mexer no fundo, recarregar a página (Ctrl+Shift+R): a interceptação só vale para um avatar criado depois dela.
- O navegador sem janela (headless) não reproduziu o fundo branco visto no Chrome do usuário. Validar visualmente em um navegador real.
- O sinal `AVALIA` falha ao baixar ("Failed to decompress"); a causa não foi investigada.
- Cor e brilho do avatar: filtro CSS em `.vlibras-stage canvas` (`brightness`, `contrast`, `saturate`).
- Troca de personagem: `nextAvatar()` alterna entre `icaro`, `hosana` e `guga` e salva a escolha em `localStorage`.
- Modo Libras usa o mínimo de texto: ao criar telas, condicionar explicações a `!textoReduzido` (o `SetupForm` não recebe `interfaceLanguage` do app, então o fluxo de 8 etapas em Libras dele está inativo).
- Glosas precisam de acento (`BÍBLIA`, `FÁCIL`): sem ele o dicionário responde 404.
- As opções do formulário tocam a glosa direto no player; `playGlosaSegura` descarta palavras fora do glossário local.
- Rótulo curto para Libras: `labelLibras` na opção do `quizConfig`.
- Zoom: propriedade `zoom` do `VLibras` (0,6 a 2), salva em `localStorage`.
- Leitura automática da etapa 1: roteiro no `GameEngine` (`falar()` espera o fim de cada sinal). As boas-vindas não tocam mais.

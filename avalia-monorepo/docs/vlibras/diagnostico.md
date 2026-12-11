# Diagnóstico do nosso código (11/12/2026)

Achados por leitura de código e chamadas aos servidores. Itens 1 a 4 corrigidos na versão 1.9.126 (falta testar no navegador); 5 e 6 seguem abertos. A tabela descreve o estado anterior.

| # | Problema | Onde | Efeito | Correção sugerida |
| --- | --- | --- | --- | --- |
| 1 | `setEmotion` envia `feliz`, `triste`, `pensa`, `duvida` como ação do Unity, sem intensidade | `VLibras.tsx`, `useSignLanguage.ts` | Expressões não devem funcionar | Mapear para `Apply...Emotion` com intensidade `2` |
| 2 | 13 das 83 glosas do glossário local não existem: `COMECAR FACIL DIFICIL RAPIDO TRES CRIANCA FAMILIA MAE AVALIA NAO VOCE [INTERROGACAO] [EXCLAMACAO]` | `core/src/vlibras-glossary.ts` | Soletração | Acentuar (`AVALIA` não tem sinal) |
| 3 | `sanitizarGlosa` descarta tudo que não está nessa lista de 83 | idem | Palavras válidas, como `BÍBLIA` ou `[INTERROGAÇÃO]` se ausentes da lista, somem da frase | Validar contra o dicionário oficial |
| 4 | O validador busca `/api/dict`, que responde 404, e então guarda um conjunto vazio | `core/src/vlibras-dictionary-validator.ts` | Validação inútil | Usar a árvore em `/static/TREES/2018.3.1.json` |
| 5 | `setRegion` com endereço `static` | `public/js/vlibras-player.js` (3 apps) | 404 em sinais sem variação regional | Ver [região](expressoes-legenda-regiao.md#regionalismo) |
| 6 | `VLIBRAS_GUIDE.md` diz que a legenda não tem opção de cor e cita fallback para script remoto | `VLIBRAS_GUIDE.md` | Informação desatualizada | Atualizar após testar |

Ordem sugerida: 4 e 3 juntos, depois 2, 1 e 5.

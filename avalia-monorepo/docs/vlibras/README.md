# VLibras no Avalia: documentação local

Levantada em 11/12/2026. Usamos o **player puro** (`VLibras.Player`), não o widget flutuante.
Fora do escopo: rig, esqueleto e animação dos avatares.

| Documento | Responde |
| --- | --- |
| [player-e-controles.md](player-e-controles.md) | Carregar, tocar, pausar, velocidade, avatar, eventos |
| [expressoes-legenda-regiao.md](expressoes-legenda-regiao.md) | Expressões faciais, legenda, fundo, regionalismo |
| [glosa-dicionario-apis.md](glosa-dicionario-apis.md) | Como escrever glosa, dicionário, tradução e endereços |
| [diagnostico.md](diagnostico.md) | O que está quebrado ou desatualizado no nosso código |
| [dicionario-sinais.md](dicionario-sinais.md) | Lista completa de sinais |
| [oficial/](oficial/) | Material oficial importado |

## Perguntas frequentes

- **Link oficial do dicionário?** https://dicionario2.vlibras.gov.br/static/TREES/2018.3.1.json
- **Por que o avatar soletra uma palavra?** O sinal não existe com aquela grafia (quase sempre falta acento) ou o download falhou.
- **Dá para mudar a cor da legenda?** O player oficial atual tem comandos para isso. Ainda não testamos no nosso.
- **Dá para mudar a expressão do avatar?** Sim, oito expressões. `VLibras.tsx` traduz os nomes do app para as ações do Unity.
- **Dá para mudar o fundo?** Não encontramos comando oficial; continuamos interceptando o `clearColor`.

## Fontes

- https://github.com/spbgovbr-vlibras/vlibras-web-browsers (7.12.3, commit `5710cf0`, 30/11/2026): referência principal
- https://github.com/spbgovbr-vlibras/vlibras-player-webjs (commit `5389767`, 22/09/2025): base da API do nosso bundle
- https://vlibras.gov.br/files/Dev_VLibras_Plugin_Widget.pdf
- Chamadas diretas aos servidores do VLibras, feitas em 11/12/2026

"Verificado" significa lido no código oficial ou obtido do servidor. Nada aqui foi testado visualmente no navegador.

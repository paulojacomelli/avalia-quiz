# Glosa, dicionário e APIs

## Como escrever glosa

| Regra | Exemplo |
| --- | --- |
| Maiúsculas, **com acento e cedilha** | `BÍBLIA`, `FÁCIL`, `VOCÊ` |
| Expressão composta com `_` | `BEM_VINDO` |
| Sentido desambiguado com `&` | `TEMPO&HORA`, `TEMPO&METEOROLOGIA` |
| Pontuação como marcador | `[PONTO]`, `[INTERROGAÇÃO]`, `[EXCLAMAÇÃO]` |
| Negação incorporada | `NÃO_ACEITAR` |
| Concordância de pessoa | `1P_AJUDAR_2S` |

O widget também usa o prefixo `[WLCM]` em sinais das boas-vindas (`[WLCM]ICARO_SINAL`).
Sinal que não é encontrado é soletrado.

## Dicionário

- Lista (árvore de prefixos em JSON): https://dicionario2.vlibras.gov.br/static/TREES/2018.3.1.json
- Cópia local: [dicionario-sinais.md](dicionario-sinais.md)
- Lista simples (array): https://dicionario2.vlibras.gov.br/bundles
- Categorias: `https://repositorio.vlibras.gov.br/api/tags`
- Sinais de uma categoria: `https://repositorio.vlibras.gov.br/api/tagsigns?tag=ADJETIVOS`
- Animação de um sinal: `https://dicionario2.vlibras.gov.br/static/BUNDLES/2018.3.1/WEBGL/BR/<SINAL>`

Leitura da árvore: cada nó tem `children` (uma letra por chave) e `end` (fecha uma palavra).

Vocabulário do quiz que existe: `CORRETO`, `ERRADO`, `PARABÉNS`, `PERGUNTA`, `RESPOSTA`, `PONTUAÇÃO`,
`DICA`, `TEMPO`, `QUIZ`, `JOGO`, `VENCER`, `EQUIPE`, `TIME`, `MÚLTIPLA`, `FALSO`.
Não existem `AVALIA` nem `MÚLTIPLA_ESCOLHA`.

## Tradução (português para glosa)

```http
POST https://traducao2.vlibras.gov.br/translate
Content-Type: application/json

{"text": "Quer começar o jogo?"}
```

A resposta é texto puro ou JSON com o campo `traducao`. O widget usa limite de 10 s.
Em 11/12/2026 este endereço respondeu 500 (`Translation Core Unavailable`) e o
`traducao2-dth.../dl/translate`, que está no nosso bundle, respondeu 503. Trate como serviço que pode cair.

Avaliação de tradução: `POST https://traducao2.vlibras.gov.br/review` com `text`, `translation`, `review`, `rating` (`good` ou `bad`).
Não foi testado, pois grava dados no serviço.

## Hospedagem própria

Há código aberto da [API de tradução](https://github.com/spbgovbr-vlibras/vlibras-translator-api)
(MongoDB, Redis, RabbitMQ e os motores de tradução) e da
[API do dicionário](https://github.com/spbgovbr-vlibras/vlibras-dictionary-api) (MongoDB).
Não usamos.

# Player e controles

## Como carregamos

`packages/design-system/src/components/VLibras.tsx` carrega `/js/vlibras-player.js` (cópia local em cada app),
sobrescreve `_getTargetScript` e `_initializeTarget` e busca o Unity em `https://vlibras.gov.br/app/unity/`
(`unity-loader.js` e `playerweb.json`, build 7.12.2).

```ts
const player = new window.VLibras.Player({ targetPath, avatar });
player.on('load', aoCarregar);
player.load(elementoContainer);
```

## Métodos do nosso bundle

| Método | Comando no Unity (`objeto.método`) | Observação |
| --- | --- | --- |
| `play(glosa, opções)` | `PlayerManager.playNow` | Sem glosa, repete a última |
| `translate(texto)` | usa a API de tradução | Se a API falhar, toca o texto em maiúsculas |
| `pause()` | `setPauseState(1)` | |
| `continue()` | `setPauseState(0)` | |
| `repeat()` | `playNow` com a última glosa | |
| `stop()` | `stopAll` | Não exposto no `VLibrasHandle` |
| `setSpeed(n)` | `setSlider` | O widget oficial oferece 0.5, 1, 1.5, 2 e 2.5 |
| `changeAvatar(nome)` | `Change` | `icaro`, `hosana`, `guga` |
| `toggleSubtitle()` | `setSubtitlesState` | Apenas alterna |
| `setRegion(uf)` | `setBaseUrl` | Ver [região](expressoes-legenda-regiao.md#regionalismo) |
| `applyEmotion(ação, intensidade)` | `EmotionBridge.<ação>` | Ver [expressões](expressoes-legenda-regiao.md#expressões-faciais) |
| `setPersonalization(url)` | `CustomizationBridge.setURL` | JSON de aparência |
| `playWellcome()` | `playWellcome` | A grafia com dois "l" é a oficial |

`play` troca o endereço base do dicionário para `<dicionário>/<região>/` antes de tocar.

## Eventos

| Evento | Quando |
| --- | --- |
| `load` | Avatar pronto |
| `animation:play` / `animation:pause` / `animation:end` | Mudança de estado |
| `animation:progress` | Progresso de carregamento |
| `response:glosa` `(contador, total)` | A cada sinal; usamos para a legenda em HTML |
| `gloss:start` / `gloss:end` | Início e fim de uma glosa |
| `translate:start` / `translate:end` | Só com `translate()` |
| `start:welcome` / `stop:welcome` | Boas-vindas |
| `GetAvatar` | Avatar informado pelo Unity |
| `error` `('timeout_error')` | Tradução passou de 30 s |

## Controles no app

- `VLibrasHandle`: `play`, `falar` (espera o fim, limite de 15 s), `playWelcome`, `pause`, `continue`,
  `repeat`, `setSpeed`, `setRegion`, `setEmotion`, `changeAvatar`, `nextAvatar` (salva em `localStorage`).
- Propriedades: `mostrarLegenda`, `zoom`, `avatar`, `containerId`.

## Como o widget oficial atual faz (alternativa)

O 7.x não usa `VLibras.Player`. Ele abre `https://vlibras.gov.br/app/unity/index.html` em um `iframe` e conversa por `postMessage`:

```js
iframe.contentWindow.postMessage({ type: 'unity', object: 'PlayerManager', method: 'playNow', params: 'CASA' }, '*');
// eventos recebidos: { type: 'unity_event', event, data }
```

Eventos: `on_load_player`, `on_playing_state_change`, `counter_gloss`, `update_progress`, `get_avatar`, `finish_welcome`.
Ao receber, conferir `event.source === iframe.contentWindow`.

Migrar para isso dispensaria os remendos no bundle, mas não permitiria interceptar o `clearColor` (o iframe é de outra origem).

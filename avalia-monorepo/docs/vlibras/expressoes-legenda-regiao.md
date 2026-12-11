# Expressões, legenda, aparência e região

Os comandos vêm do código oficial 7.12.3. O build do Unity que carregamos é o 7.12.2.
**Falta testar no navegador.**

## Expressões faciais

| Expressão | Ação | Nome no nosso código |
| --- | --- | --- |
| Padrão | `ApplyDefaultEmotion` | `pensa`, `duvida` |
| Feliz | `ApplyHappyEmotion` | `feliz` |
| Triste | `ApplySadEmotion` | `triste` |
| Raiva | `ApplyAngryEmotion` | |
| Nojo | `ApplyDisgustEmotion` | |
| Medo | `ApplyFearEmotion` | |
| Surpresa | `ApplySurpriseEmotion` |  |
| Chateado | `ApplyUpsetEmotion` | |

A intensidade padrão do widget é `2`.

```js
player.applyEmotion('ApplyHappyEmotion', 2);
```

A expressão de pergunta faz parte da glosa: use o marcador `[INTERROGAÇÃO]`.

## Legenda

| Ação | Comando |
| --- | --- |
| Ligar ou desligar | `PlayerManager.setSubtitlesState` (`1` ou `0`) |
| Cor | `CustomizationBridge.SetSubtitleColor` |
| Contorno | `CustomizationBridge.SetSubtitleOutlineColor` |
| Sombra | `CustomizationBridge.SetSubtitleShadowColor` |

No tema escuro o widget usa texto `white`, contorno `white` e sombra `black`.

```js
const unity = player.playerManager.player;
unity.SendMessage('CustomizationBridge', 'SetSubtitleColor', 'white');
```

Se funcionar no nosso player, substitui a legenda em HTML e o `desligarLegendaUnity`.

## Aparência

- **Avatares:** `icaro`, `hosana`, `guga`.
- **Personalização:** `setPersonalization(url)` recebe a URL de um JSON (cabelo, roupa, pele, logotipo na camisa), segundo o guia de 2021.
- **Fundo:** `playerweb.json` define `#FFFFFF` e não achamos comando para mudar. Mantemos `pintarFundoDoAvatar`.

## Regionalismo

Siglas: `BR` (padrão) e as 27 unidades federativas.

| Endereço | Sinal sem variação regional |
| --- | --- |
| `/2018.3.1/WEBGL/SP/CASA` | Redireciona para o `BR` |
| `/static/BUNDLES/2018.3.1/WEBGL/SP/CASA` | 404 |

Nosso bundle usa o endereço `static` para os dois casos, por causa do CORS no redirecionamento do host `-dth`.
Com isso, `setRegion` tende a falhar nos sinais sem variação. O host sem `-dth` redireciona para si mesmo;
vale testar no navegador `https://dicionario2.vlibras.gov.br/2018.3.1/WEBGL/`.

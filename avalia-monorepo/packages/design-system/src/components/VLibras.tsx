import React, { useImperativeHandle, forwardRef, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

/**
 * ARQUITETURA — VLibras Avalia (Player Puro)
 *
 * O bundle oficial vlibras-plugin.js exporta window.VLibras = { Player, Widget, Plugin }.
 * Usamos apenas VLibras.Player — a camada primitiva de renderização WebGL — sem instanciar
 * o Widget ou Plugin, evitando poluição de DOM e overhead desnecessário.
 */

declare global {
  interface Window {
    VLibras: {
      Player: any;
      Widget: any;
      Plugin: any;
    };
  }
}

export interface VLibrasHandle {
  play: (glosa: string) => void;
  /** Sinaliza e resolve quando o avatar terminar */
  falar: (glosa: string) => Promise<void>;
  playWelcome: () => Promise<void>;
  setEmotion: (emotion: 'pensa' | 'feliz' | 'triste' | 'duvida') => void;
  setRegion: (region: string) => void;
  setSpeed: (speed: number) => void;
  changeAvatar: (avatar: string) => void;
  nextAvatar: () => void;
  pause: () => void;
  continue: () => void;
  repeat: () => void;
  isReady: boolean;
}

interface VLibrasProps {
  active: boolean;
  containerId?: string;
  avatar?: string;
  onReady?: (ready: boolean) => void;
  mostrarLegenda?: boolean;
  zoom?: number;
}

// URL única e estável para Assets (WebGL/Unity) — Mantida na CDN do Governo
const VLIBRAS_CDN = 'https://vlibras.gov.br/app';

// Script local compilado a partir do vlibras-player-webjs
const VLIBRAS_SCRIPT_URL = '/js/vlibras-player.js';

// O Unity limpa a tela em branco e, em alguns computadores, ignora a transparência.
// Troca o branco pelo cinza do painel no próprio desenho do avatar.
let fundoAjustado = false;
const pintarFundoDoAvatar = () => {
  if (fundoAjustado) return;
  fundoAjustado = true;

  const getContext = HTMLCanvasElement.prototype.getContext as any;
  HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, ...args: any[]) {
    const ctx = getContext.apply(this, args);
    if (ctx && String(args[0]).includes('webgl') && this.closest('.vlibras-stage') && !ctx.__fundoCinza) {
      const clearColor = ctx.clearColor.bind(ctx);
      ctx.clearColor = (r: number, g: number, b: number, a: number) =>
        r > 0.99 && g > 0.99 && b > 0.99 ? clearColor(43 / 255, 43 / 255, 48 / 255, 1) : clearColor(r, g, b, a);
      ctx.__fundoCinza = true;
    }
    return ctx;
  } as any;
};

// Personagens oficiais do VLibras; a escolha fica salva no aparelho
const AVATARES = ['icaro', 'hosana', 'guga'];
const AVATAR_KEY = 'avalia_avatar_libras';

// O player só sabe "alternar" a legenda do Unity; força o estado para sempre desligá-la.
// Chamada em vários momentos porque a troca de personagem e o recarregamento a religam.
const desligarLegendaUnity = (player: any) => {
  if (!player?.playerManager) return;
  player.playerManager.subtitle = true;
  player.toggleSubtitle();
};

// Nomes das ações do Unity (EmotionBridge). A pergunta em si é marcada por [INTERROGAÇÃO] na glosa.
const EXPRESSOES = {
  feliz: 'ApplyHappyEmotion',
  triste: 'ApplySadEmotion',
  pensa: 'ApplyDefaultEmotion',
  duvida: 'ApplyDefaultEmotion',
} as const;

// Singleton: evita reinjetar o script em re-renders ou HMR
let scriptLoaded = false;

    const carregarScript = (): Promise<void> =>
  new Promise((resolve, reject) => {
    if (scriptLoaded || window.VLibras?.Player) {
      scriptLoaded = true;
      resolve();
      return;
    }

    if (document.querySelector(`script[src="${VLIBRAS_SCRIPT_URL}"]`)) {
      scriptLoaded = true;
      resolve();
      return;
    }

    const s = document.createElement('script');
    s.src = VLIBRAS_SCRIPT_URL;
    s.async = true;
    s.crossOrigin = 'anonymous';
    s.onload = () => { 
      scriptLoaded = true; 
      resolve(); 
    };
    s.onerror = () => {
      reject(new Error('Falha ao carregar vlibras-player.js local'));
    };
    document.body.appendChild(s);
  });

const VLibras = forwardRef<VLibrasHandle, VLibrasProps>(
  ({ active, containerId, avatar = 'icaro', onReady, mostrarLegenda = true, zoom = 1 }, ref) => {
    const playerRef = useRef<any>(null);
    const containerRef = useRef<HTMLDivElement>(null);
    const [isReady, setIsReady] = useState(false);
    const [status, setStatus] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle');
    const [erroMsg, setErroMsg] = useState<string | null>(null);
    const [retry, setRetry] = useState(0);
    const [legenda, setLegenda] = useState('');
    const palavrasRef = useRef<string[]>([]);
    const fimRef = useRef<{ comecou: boolean; resolver: () => void } | null>(null);
    const [portalElement, setPortalElement] = useState<HTMLElement | null>(null);

    // Efeito para localizar o container do portal de forma reativa e persistente
    useEffect(() => {
      if (!containerId || !active) {
        setPortalElement(null);
        return;
      }

      let mounted = true;
      let attempts = 0;

      const findContainer = () => {
        if (!mounted) return;
        const el = document.getElementById(containerId);
        if (el) {
          setPortalElement(el);
        } else if (attempts < 20) { // Tenta por até 2 segundos (20 * 100ms)
          attempts++;
          setTimeout(findContainer, 100);
        }
      };

      findContainer();
      return () => { mounted = false; };
    }, [containerId, active]);

    useEffect(() => {
      if (playerRef.current) {
        setIsReady(true);
        setStatus('ready');
        return;
      }

      let cancelado = false;
      setStatus('loading');
      setErroMsg(null);

      const bootstrap = async () => {
        try {
          pintarFundoDoAvatar();
          await carregarScript();
          const player: any = await new Promise((resolve, reject) => {
            const inicio = Date.now();
            const checar = () => {
              if (cancelado) { reject(new Error('Cancelado')); return; }
              if (window.VLibras?.Player) { resolve(window.VLibras.Player); return; }
              if (Date.now() - inicio > 15_000) {
                reject(new Error('window.VLibras.Player não encontrado após 15s.'));
                return;
              }
              setTimeout(checar, 400);
            };
            checar();
          });

          // Redireciona o carregador Unity para a CDN oficial.
          // Sem esse override, o player busca UnityLoader.js localmente (404).
          // Desde o VLibras 7 os arquivos ficam em /unity (antes, /target).
          player.prototype._getTargetScript = function () {
            return `${VLIBRAS_CDN}/unity/unity-loader.js`;
          };

          // Também faz override do _initializeTarget para garantir que targetPath está correto
          player.prototype._initializeTarget = function () {
            const targetSetup = `${VLIBRAS_CDN}/unity/playerweb.json`;
            const targetScript = document.createElement('script');

            targetScript.src = this._getTargetScript();
            targetScript.onload = () => {
              if (typeof UnityLoader !== 'undefined') {
                this.player = UnityLoader.instantiate('gameContainer', targetSetup, {
                  compatibilityCheck: (_, accept, deny) => {
                    if (UnityLoader.SystemInfo.hasWebGL) {
                      return accept();
                    }
                    console.error('Seu navegador não suporta WEBGL');
                    deny();
                  },
                });
                this.playerManager.setPlayerReference(this.player);
              }
            };

            targetScript.onerror = () => {
              console.error('Falha ao carregar UnityLoader de:', this._getTargetScript());
              targetScript.remove();
              if (cancelado) return;
              setStatus('error');
              setErroMsg('O servidor do VLibras não entregou o avatar.');
            };

            document.body.appendChild(targetScript);
          };

          const instancia = new player({
            targetPath: VLIBRAS_CDN + '/unity',
            avatar,
          });

          const wrapperNode = containerRef.current;
          if (!wrapperNode) throw new Error('Container não disponível.');

          instancia.on('load', () => {
            if (cancelado) return;
            setIsReady(true);
            setStatus('ready');
            // A legenda do Unity é preta: desliga e usa a nossa, em branco
            desligarLegendaUnity(instancia);
            const salvo = localStorage.getItem(AVATAR_KEY);
            if (salvo && salvo !== avatar && AVATARES.includes(salvo)) instancia.changeAvatar?.(salvo);
          });

          instancia.on('response:glosa', (indice: number) => {
            const idx = indice > 0 ? indice - 1 : 0;
            const palavra = palavrasRef.current[idx];
            if (palavra) setLegenda(palavra.replace(/_/g, '-'));
          });
          // O player não avisa a primeira palavra
          instancia.on('animation:play', () => {
            desligarLegendaUnity(instancia);
            if (fimRef.current) fimRef.current.comecou = true;
            setLegenda(atual => atual || (palavrasRef.current[0] ?? '').replace(/_/g, '-'));
          });
          instancia.on('animation:end', () => {
            setLegenda('');
            if (fimRef.current?.comecou) fimRef.current.resolver();
          });

          instancia.load(wrapperNode);
          playerRef.current = instancia;

        } catch (err: any) {
          if (cancelado) return;
          console.error('VLibras: Falha na inicialização:', err);
          setStatus('error');
          setErroMsg(err?.message ?? 'Erro ao inicializar o VLibras. Verifique a conexão com a CDN do VLibras (vlibras.gov.br).');
        }
      };

      bootstrap();
      return () => { cancelado = true; };
    }, [retry, avatar]);

    useImperativeHandle(ref, () => ({
      play: (glosa: string) => {
        if (playerRef.current && isReady) {
          console.log('[VLibras] play:', glosa);
          palavrasRef.current = glosa.trim().split(/\s+/);
          desligarLegendaUnity(playerRef.current);
          playerRef.current.play(glosa, false);
        } else {
          console.warn('[VLibras] Player not ready or glosa is empty');
        }
      },
      falar: (glosa: string) => new Promise<void>(resolve => {
        if (!playerRef.current || !isReady) return resolve();
        // limite de segurança caso o player não avise o fim
        const limite = setTimeout(() => resolver(), 15_000);
        const resolver = () => { clearTimeout(limite); fimRef.current = null; resolve(); };
        fimRef.current = { comecou: false, resolver };
        palavrasRef.current = glosa.trim().split(/\s+/);
        setLegenda('');
        desligarLegendaUnity(playerRef.current);
        playerRef.current.play(glosa, false);
      }),
      playWelcome: () => new Promise<void>(resolve => {
        const p = playerRef.current;
        if (!p || !isReady || typeof p.playWellcome !== 'function') return resolve();
        let resolvido = false;
        const concluir = () => {
          if (resolvido) return;
          resolvido = true;
          clearTimeout(limite);
          p.off?.('stop:welcome', concluir);
          resolve();
        };
        const limite = setTimeout(concluir, 15_000);
        if (typeof p.once === 'function') {
          p.once('stop:welcome', concluir);
        } else {
          p.on?.('stop:welcome', concluir);
        }
        setLegenda('');
        desligarLegendaUnity(p);
        p.playWellcome();
      }),
      setEmotion: (emotion: keyof typeof EXPRESSOES) => {
        console.log('[VLibras] setEmotion:', emotion);
        playerRef.current?.applyEmotion?.(EXPRESSOES[emotion], 2);
      },
      setRegion: (region: string) => {
        console.log('[VLibras] setRegion:', region);
        playerRef.current?.setRegion?.(region);
      },
      setSpeed: (speed: number) => {
        console.log('[VLibras] setSpeed:', speed);
        playerRef.current?.setSpeed?.(speed);
      },
      changeAvatar: (avatar: string) => {
        console.log('[VLibras] changeAvatar:', avatar);
        if (playerRef.current?.changeAvatar) {
          playerRef.current.changeAvatar(avatar);
        } else {
          console.warn('[VLibras] changeAvatar não disponível');
        }
      },
      nextAvatar: () => {
        if (!playerRef.current?.changeAvatar) return;
        const atual = localStorage.getItem(AVATAR_KEY) ?? avatar;
        const proximo = AVATARES[(AVATARES.indexOf(atual) + 1) % AVATARES.length];
        localStorage.setItem(AVATAR_KEY, proximo);
        playerRef.current.changeAvatar(proximo);
        desligarLegendaUnity(playerRef.current);
      },
      pause: () => {
        console.log('[VLibras] pause');
        playerRef.current?.pause?.();
      },
      continue: () => {
        console.log('[VLibras] continue');
        playerRef.current?.continue?.();
      },
      repeat: () => {
        console.log('[VLibras] repeat');
        desligarLegendaUnity(playerRef.current);
        playerRef.current?.repeat?.();
      },
      isReady,
    }), [isReady]);

    // Efeito para disparar onReady quando o player estiver pronto
    useEffect(() => {
      if (isReady && onReady) {
        onReady(true);
      }
    }, [isReady, onReady]);

    // Efeito para garantir que o avatar ocupe todo o espaço (ResizeObserver para suportar trocas de container)
    useEffect(() => {
      if (!isReady || !containerRef.current) return;

      const resize = () => {
        const wrapper = containerRef.current;
        if (!wrapper) return;
        const canvas = wrapper.querySelector('canvas');
        if (canvas) {
          canvas.style.width = '100%';
          canvas.style.height = '100%';
          canvas.style.objectFit = 'cover';
          canvas.style.display = 'block';
          canvas.setAttribute('width', wrapper.clientWidth.toString());
          canvas.setAttribute('height', wrapper.clientHeight.toString());
        }
      };

      // Executa imediatamente
      resize();

      // Observa mudanças de tamanho no wrapper
      const observer = new ResizeObserver(resize);
      observer.observe(containerRef.current);

      return () => observer.disconnect();
    }, [isReady, containerId]);

    const playerUI = (
      <div
        style={{
          display: active ? 'flex' : 'none',
          width: '100%',
          height: '100%',
          minHeight: '150px',
          justifyContent: 'center',
          alignItems: 'center',
          backgroundColor: '#2b2b30',
          overflow: 'hidden',
          position: 'relative',
        }}
      >
        {/* O Unity pinta o contêiner de branco e nasce menor que o painel */}
        <style>{`
          .vlibras-stage * { background: transparent !important; }
          /* o avatar vem com cor e brilho estourados */
          .vlibras-stage canvas { filter: brightness(0.9) contrast(0.92) saturate(0.8); }
          .vlibras-stage #gameContainer, .vlibras-stage canvas { width: 100% !important; height: 100% !important; }
        `}</style>
        <div
          className="vlibras-stage"
          ref={containerRef}
          style={{ 
            width: '100%', 
            height: '100%', 
            position: 'absolute', 
            top: 0, 
            left: 0,
            overflow: 'hidden',
            // A abertura do Unity é desenhada em branco: só mostra o canvas quando o avatar estiver pronto
            opacity: status === 'ready' ? 1 : 0,
            transform: `scale(${zoom})`,
            transformOrigin: '50% 20%',
            transition: 'opacity 0.4s ease, transform 0.25s ease'
          }}
        />
        {mostrarLegenda && status === 'ready' && legenda && (
          <div className="absolute top-2 inset-x-0 z-10 px-3 text-center text-white text-lg font-bold uppercase tracking-wide pointer-events-none">
            {legenda}
          </div>
        )}
        {active && status !== 'ready' && (
          <div className="absolute inset-0 flex items-center justify-center z-10">
            {status === 'error' ? (
              <div className="flex flex-col items-center gap-3 text-center px-6">
                <span className="text-red-400 text-xs font-bold">{erroMsg}</span>
                <button
                  type="button"
                  onClick={() => { playerRef.current = null; scriptLoaded = false; setRetry(p => p + 1); }}
                  className="px-3 py-1.5 rounded-full bg-blue-600 text-white text-[10px] font-bold hover:bg-blue-700 transition-colors"
                >
                  Tentar novamente
                </button>
              </div>
            ) : (
              <div className="opacity-30 animate-pulse text-white text-[10px] uppercase tracking-widest">
                Carregando Avatar...
              </div>
            )}
          </div>
        )}
      </div>
    );

    // Se houver um portalElement definido, teleporta o player para lá
    if (active && portalElement) {
      return createPortal(playerUI, portalElement);
    }

    return playerUI;
  }
);

export default VLibras;

import React, { useState } from 'react';
import { checkApiKey, detectProviderFromKey, toAccessCredential, validateAccessCode, ByokProvider } from '@avalia/services';
import { ApiErrorDetail, AiProvider, UserProfile } from '@avalia/core';
import { renderFormattedAppTitle } from './FormattedTitle';

interface LoginScreenProps {
  onPlayPrebuilt: () => void;
  isLoading?: boolean;
  loadingMessage?: string;
  apiError?: ApiErrorDetail | null;
  onClearError?: () => void;
  appName?: string;
  title?: React.ReactNode;
  logo?: React.ReactNode;
  user?: any | null;
  userProfile?: UserProfile | null;
  isPro?: boolean;
  onLoginWithGoogle?: () => Promise<void>;
  onLoginWithEmail?: (email: string, pass: string) => Promise<any>;
  onSignUpWithEmail?: (email: string, pass: string) => Promise<any>;
  onLogout?: () => Promise<void>;
  onLoginWithApiKey: (key: string, provider: AiProvider, model?: string) => Promise<void>;
  onOpenAdmin?: () => void;
}

const KEY_LINKS: { provider: ByokProvider; label: string; url: string; paid?: boolean }[] = [
  { provider: 'google-ai', label: 'Google', url: 'https://aistudio.google.com/app/api-keys' },
  { provider: 'groq', label: 'Groq', url: 'https://console.groq.com/keys' },
  { provider: 'openrouter', label: 'OpenRouter', url: 'https://openrouter.ai/keys' },
  { provider: 'openai', label: 'ChatGPT', url: 'https://platform.openai.com/api-keys', paid: true },
  { provider: 'claude', label: 'Claude', url: 'https://console.anthropic.com/settings/keys', paid: true }
];

const INPUT_CLASS = 'w-full bg-[#262626] border border-white/5 rounded-xl px-4 py-3.5 text-white placeholder-gray-600 focus:outline-none focus:ring-2 focus:ring-[var(--accent-primary,#4287f5)] transition-all text-sm font-medium';
const PRIMARY_CLASS = 'w-full text-white font-bold text-base py-4 rounded-xl hover:brightness-110 transition-all active:scale-[0.98] shadow-xl disabled:opacity-40 disabled:cursor-not-allowed flex justify-center items-center cursor-pointer';
const PRIMARY_STYLE = { backgroundColor: 'var(--accent-primary, #4287f5)' };
const LINK_CLASS = 'text-xs font-semibold text-gray-400 hover:text-white transition-colors cursor-pointer';

const Spinner = () => <span className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin" aria-label="Carregando"></span>;

const Modal = ({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) => (
  <div
    className="fixed inset-0 z-[55] flex items-end justify-center !p-0 [&>div:last-child]:!rounded-b-none [&>div:last-child]:!rounded-t-3xl [&>div:last-child]:animate-fade-in-up [&>div:last-child]:before:content-[''] [&>div:last-child]:before:block [&>div:last-child]:before:w-10 [&>div:last-child]:before:h-1 [&>div:last-child]:before:rounded-full [&>div:last-child]:before:bg-white/25 [&>div:last-child]:before:mx-auto [&>div:last-child]:before:mb-3 [&>div:last-child]:before:shrink-0 p-4 bg-black/80 backdrop-blur-sm animate-fade-in"
    onClick={onClose}
    onKeyDown={(e) => { if (e.key === 'Escape') onClose(); }}
  >
    <div role="dialog" aria-modal="true" aria-label={title} onClick={(e) => e.stopPropagation()} className="w-full max-w-sm max-h-full overflow-y-auto bg-[#1a1a1a] border border-white/10 rounded-3xl shadow-2xl p-5">
      <div className="flex items-center justify-between mb-4">
        <h2 className="text-lg font-black text-white">{title}</h2>
        <button type="button" autoFocus aria-label="Fechar" onClick={onClose} className="w-8 h-8 rounded-full text-gray-400 hover:text-white hover:bg-white/10 transition-all cursor-pointer">✕</button>
      </div>
      {children}
    </div>
  </div>
);

export const LoginScreen: React.FC<LoginScreenProps> = ({
  onPlayPrebuilt,
  isLoading = false,
  loadingMessage = 'Carregando...',
  apiError = null,
  onClearError,
  appName = 'Avalia Quiz',
  title,
  logo,
  user,
  userProfile,
  isPro = false,
  onLoginWithGoogle,
  onLoginWithEmail,
  onSignUpWithEmail,
  onLogout,
  onLoginWithApiKey,
  onOpenAdmin
}) => {
  // Se a foto falhar ao carregar, exibe a inicial do usuário.
  const [brokenAvatar, setBrokenAvatar] = useState<string>();
  const avatarSrc: string | undefined = user?.user_metadata?.avatar_url || userProfile?.avatarUrl;
  const account = user && !user.is_anonymous ? user : null;

  const [inputKey, setInputKey] = useState('');
  const [chosenProvider, setChosenProvider] = useState<ByokProvider | null>(null);
  const [accessCode, setAccessCode] = useState('');
  const [panel, setPanel] = useState<'code' | 'account' | null>(null);

  const [authEmail, setAuthEmail] = useState('');
  const [authPassword, setAuthPassword] = useState('');
  const [emailAuthMode, setEmailAuthMode] = useState<'login' | 'signup'>('login');

  const [showKeyLinks, setShowKeyLinks] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const detected = detectProviderFromKey(inputKey);
  const provider = detected || chosenProvider;
  const askProvider = !detected && inputKey.trim().length >= 8;

  const run = async (action: () => Promise<unknown> | unknown, fallbackMessage: string) => {
    setError('');
    setBusy(true);
    try {
      await action();
    } catch (err: any) {
      setError(err?.message || fallbackMessage);
    } finally {
      setBusy(false);
    }
  };

  const handleKeySubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const key = inputKey.trim();
    if (!key || !provider) return;
    run(async () => {
      try {
        await checkApiKey(key, provider);
      } catch (err: any) {
        const status = err?.status;
        throw new Error(status === 400 || status === 401 || status === 403
          ? 'Chave de API inválida ou sem permissão. Confira se copiou a chave inteira.'
          : 'Não foi possível conferir a chave agora. Verifique sua conexão e tente de novo.');
      }
      await onLoginWithApiKey(key, provider, 'auto');
    }, 'Não foi possível entrar com essa chave.');
  };

  const handleCodeSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const code = accessCode.trim();
    if (!code) return;
    run(async () => {
      await validateAccessCode(code);
      await onLoginWithApiKey(toAccessCredential(code), 'google-ai', 'auto');
    }, 'Não foi possível validar o código.');
  };

  const handleEmailSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const email = authEmail.trim();
    const password = authPassword.trim();
    if (!email || !password) {
      setError('Preencha seu e-mail e senha.');
      return;
    }
    const action = emailAuthMode === 'signup' ? onSignUpWithEmail : onLoginWithEmail;
    run(() => action?.(email, password), 'Erro ao entrar com e-mail.');
  };

  const openPanel = (next: 'code' | 'account' | null) => {
    setError('');
    setPanel(next);
  };

  const errorMessage = error && (
    <p role="alert" className="w-full mt-4 text-xs font-medium text-red-300 bg-red-500/10 border border-red-500/30 rounded-xl px-4 py-3 text-center animate-fade-in">
      {error}
    </p>
  );

  return (
    <div className="min-h-screen flex flex-col items-center justify-start bg-[#0d0d0d] p-4 py-8 sm:py-12 animate-fade-in font-sans overflow-y-auto">
      <div className="bg-[#1a1a1a] w-full max-w-md my-auto p-8 md:p-10 rounded-[2rem] shadow-2xl border border-white/5 flex flex-col items-center relative overflow-hidden shrink-0">
        <div className="absolute top-0 left-0 right-0 h-[2px] bg-[var(--accent-primary)] shadow-[0_0_15px_var(--accent-primary)]"></div>

        {title || (
          <h1 className="text-3xl font-black text-white text-center mb-1 tracking-tight mt-2 flex flex-col items-center justify-center gap-4">
            {logo || <img src="/logo.svg" alt="Logo" className="w-16 h-16 object-contain shrink-0 drop-shadow-xl" />}
            <span>{renderFormattedAppTitle(appName)}</span>
          </h1>
        )}
        <p className="text-sm text-gray-400 font-medium mb-8 text-center">Cole sua chave e comece o quiz.</p>

        {account && (
          <div className="w-full flex items-center justify-between gap-3 mb-6 pb-4 border-b border-white/5">
            <div className="flex items-center gap-3 min-w-0">
              {avatarSrc && avatarSrc !== brokenAvatar ? (
                <img src={avatarSrc} alt="" referrerPolicy="no-referrer" onError={() => setBrokenAvatar(avatarSrc)} className="w-8 h-8 rounded-full object-cover shrink-0" />
              ) : (
                <div className="w-8 h-8 rounded-full bg-brand-blue/20 text-brand-blue font-bold flex items-center justify-center shrink-0 text-xs">
                  {(account.email || 'U')[0].toUpperCase()}
                </div>
              )}
              <span className="text-sm font-bold text-white truncate">
                {account.user_metadata?.full_name || userProfile?.displayName || account.email?.split('@')[0]}
              </span>
              {isPro && <span className="text-[9px] font-black px-1.5 py-0.5 rounded bg-amber-400/20 text-amber-300 uppercase tracking-wider">PRO</span>}
            </div>
            <div className="flex items-center gap-3 shrink-0">
              {onOpenAdmin && <button type="button" onClick={onOpenAdmin} className="text-xs text-amber-400 hover:text-amber-300 font-bold cursor-pointer">Painel Admin</button>}
              {onLogout && <button type="button" onClick={onLogout} className={LINK_CLASS}>Sair</button>}
            </div>
          </div>
        )}

        {account && isPro && (
          <>
            <button type="button" disabled={busy} onClick={() => run(() => onLoginWithApiKey('pro_managed_session', 'google-ai', 'auto'), 'Falha ao iniciar com acesso PRO.')} className={PRIMARY_CLASS} style={PRIMARY_STYLE}>
              Começar com acesso PRO
            </button>
            <span className="text-[10px] font-bold text-gray-600 uppercase tracking-widest my-5">ou use sua chave</span>
          </>
        )}

        <form onSubmit={handleKeySubmit} className="w-full space-y-3">
          <label htmlFor="api-key" className="sr-only">Chave de API</label>
          <input
            id="api-key"
            type="password"
            autoComplete="off"
            value={inputKey}
            onChange={(e) => { setInputKey(e.target.value); setError(''); }}
            placeholder="Cole sua chave de API"
            className={INPUT_CLASS}
          />
          {detected && (
            <p className="text-xs font-semibold text-emerald-400 animate-fade-in">
              Chave reconhecida: {KEY_LINKS.find(l => l.provider === detected)?.label}
            </p>
          )}
          {askProvider && (
            <fieldset className="animate-fade-in">
              <legend className="text-xs font-bold text-gray-500 mb-2">De qual provedor é essa chave?</legend>
              <div className="grid grid-cols-3 gap-2">
                {KEY_LINKS.map(l => (
                  <button
                    key={l.provider}
                    type="button"
                    aria-pressed={chosenProvider === l.provider}
                    onClick={() => setChosenProvider(l.provider)}
                    className={`py-2.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${chosenProvider === l.provider ? 'bg-brand-blue/15 ring-1 ring-brand-blue/50 text-white' : 'bg-[#262626] text-gray-400 hover:text-white'}`}
                  >
                    {l.label}
                  </button>
                ))}
              </div>
            </fieldset>
          )}
          <button type="submit" disabled={busy || !inputKey.trim() || !provider} className={PRIMARY_CLASS} style={PRIMARY_STYLE}>
            {busy && !panel ? <Spinner /> : 'Começar'}
          </button>
        </form>

        <p className="text-[11px] text-gray-500 mt-3 text-center">
          A chave fica salva só neste aparelho, até você sair.
        </p>
        <button type="button" aria-haspopup="dialog" onClick={() => setShowKeyLinks(true)} className={`${LINK_CLASS} mt-4`}>
          Criar chave de API
        </button>

        <div className="w-full h-px bg-white/5 my-6"></div>

        <button
          type="button"
          onClick={onPlayPrebuilt}
          className="w-full bg-white/5 border border-white/10 hover:border-brand-blue/40 text-white font-bold py-3.5 rounded-xl transition-all active:scale-[0.98] cursor-pointer"
        >
          Explorar Biblioteca
        </button>

        <div className="w-full flex items-center justify-center gap-5 mt-4">
          <button type="button" aria-haspopup="dialog" onClick={() => openPanel('code')} className={LINK_CLASS}>Tenho um código de acesso</button>
          {!account && <button type="button" aria-haspopup="dialog" onClick={() => openPanel('account')} className={LINK_CLASS}>Entrar (opcional)</button>}
        </div>

        {!panel && errorMessage}
      </div>

      {showKeyLinks && (
        <Modal title="Criar chave de API" onClose={() => setShowKeyLinks(false)}>
          <p className="text-xs text-gray-500 mb-4">Os limites do free tier são definidos por cada provedor e podem mudar.</p>
            <ul className="space-y-1.5">
              {KEY_LINKS.map(l => (
                <li key={l.provider}>
                  <a href={l.url} target="_blank" rel="noopener noreferrer" className="flex items-center justify-between gap-3 px-4 py-3 rounded-xl bg-white/5 border border-white/5 hover:border-[#F7D33C]/40 transition-all active:scale-[0.98]">
                    <span className="text-sm font-bold text-white">{l.label}</span>
                    <span className={`shrink-0 text-[11px] font-black uppercase tracking-wider ${l.paid ? 'text-gray-500' : 'text-[#F7D33C]'}`}>{l.paid ? 'Pago' : 'Free tier'}</span>
                  </a>
                </li>
              ))}
            </ul>
        </Modal>
      )}

      {panel === 'code' && (
        <Modal title="Código de acesso" onClose={() => openPanel(null)}>
          <form onSubmit={handleCodeSubmit} className="w-full space-y-3">
            <label htmlFor="access-code" className="sr-only">Código de acesso</label>
            <input id="access-code" type="password" autoComplete="off" value={accessCode} onChange={(e) => { setAccessCode(e.target.value); setError(''); }} placeholder="Código de acesso" className={INPUT_CLASS} />
            <button type="submit" disabled={busy || !accessCode.trim()} className={PRIMARY_CLASS} style={PRIMARY_STYLE}>
              {busy ? <Spinner /> : 'Entrar com código'}
            </button>
          </form>
          {errorMessage}
        </Modal>
      )}

      {panel === 'account' && !account && (
        <Modal title={emailAuthMode === 'signup' ? 'Criar conta' : 'Entrar'} onClose={() => openPanel(null)}>
          <p className="text-xs text-gray-400 -mt-2 mb-5">Opcional: serve para sincronizar e liberar o PRO.</p>
          <button
            type="button"
            disabled={busy}
            onClick={() => run(() => onLoginWithGoogle?.(), 'Falha ao autenticar com o Google.')}
            className="w-full bg-white hover:bg-gray-100 text-gray-800 font-bold text-sm py-3.5 rounded-xl shadow-lg transition-all flex items-center justify-center gap-3 active:scale-[0.98] disabled:opacity-50 cursor-pointer"
          >
            <svg className="w-5 h-5 shrink-0" viewBox="0 0 24 24">
                    <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" />
                    <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" />
                    <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z" />
                    <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z" />
                  </svg>
            Continuar com Google
          </button>
          <div className="flex items-center gap-3 my-5">
            <div className="flex-1 h-px bg-white/10"></div>
            <span className="text-[10px] font-bold uppercase tracking-widest text-gray-500">ou com e-mail</span>
            <div className="flex-1 h-px bg-white/10"></div>
          </div>
          <form onSubmit={handleEmailSubmit} className="space-y-3">
            <label className="block">
              <span className="block text-xs font-bold text-gray-400 mb-1.5">E-mail</span>
              <input type="email" autoComplete="email" value={authEmail} onChange={(e) => { setAuthEmail(e.target.value); setError(''); }} placeholder="seu@email.com" className={INPUT_CLASS} />
            </label>
            <label className="block">
              <span className="block text-xs font-bold text-gray-400 mb-1.5">Senha</span>
              <input type="password" autoComplete={emailAuthMode === 'signup' ? 'new-password' : 'current-password'} value={authPassword} onChange={(e) => { setAuthPassword(e.target.value); setError(''); }} placeholder="••••••••" className={INPUT_CLASS} />
            </label>
            <button type="submit" disabled={busy} className={`${PRIMARY_CLASS} !mt-5`} style={PRIMARY_STYLE}>
              {busy ? <Spinner /> : emailAuthMode === 'signup' ? 'Criar conta' : 'Entrar'}
            </button>
          </form>
          {errorMessage}
          <p className="text-xs text-gray-500 text-center mt-4">
            {emailAuthMode === 'signup' ? 'Já tem uma conta? ' : 'Não tem uma conta? '}
            <button type="button" onClick={() => { setEmailAuthMode(m => (m === 'login' ? 'signup' : 'login')); setError(''); }} className="font-bold text-[#F7D33C] hover:opacity-80 cursor-pointer">
              {emailAuthMode === 'signup' ? 'Entrar' : 'Cadastre-se'}
            </button>
          </p>
        </Modal>
      )}

      {/* Overlay de Carregamento */}
      {isLoading && (
        <div className="fixed inset-0 z-[60] bg-[#121212]/90 backdrop-blur-sm flex flex-col items-center justify-center animate-fade-in text-center px-4 cursor-wait">
          <div className="relative mb-8">
            <div className="w-16 h-16 md:w-20 md:h-20 border-[6px] border-gray-800 rounded-full"></div>
            <div className="w-16 h-16 md:w-20 md:h-20 border-[6px] border-t-brand-blue border-r-transparent border-b-transparent border-l-transparent rounded-full animate-spin absolute top-0 left-0"></div>
          </div>
          <h2 className="text-2xl md:text-3xl font-bold text-gray-300 mb-6 tracking-wide">Aguarde...</h2>
          <p className="text-gray-400 text-sm md:text-base max-w-lg italic font-serif opacity-80 leading-relaxed animate-pulse">
            "{loadingMessage}"
          </p>
        </div>
      )}

      {/* Modal de Erro Global */}
      {apiError && (
        <div className="fixed inset-0 z-[70] flex items-end justify-center !p-0 [&>div:last-child]:!rounded-b-none [&>div:last-child]:!rounded-t-3xl [&>div:last-child]:animate-fade-in-up [&>div:last-child]:before:content-[''] [&>div:last-child]:before:block [&>div:last-child]:before:w-10 [&>div:last-child]:before:h-1 [&>div:last-child]:before:rounded-full [&>div:last-child]:before:bg-white/25 [&>div:last-child]:before:mx-auto [&>div:last-child]:before:mb-3 [&>div:last-child]:before:shrink-0 bg-black/80 backdrop-blur-sm p-4 animate-fade-in">
          <div className="bg-[#1e1e1e] max-w-md w-full rounded-2xl shadow-2xl border border-red-500/30 overflow-hidden">
            <div className="bg-red-900/20 p-6 border-b border-red-500/20 flex items-start gap-4">
              <div className="p-3 bg-red-500/20 rounded-full shrink-0">
                <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor" className="w-6 h-6 text-red-400">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v3.75m-9.303 3.376c-.866 1.5.217 3.374 1.948 3.374h14.71c1.73 0 2.813-1.874 1.948-3.374L13.949 3.378c-.866-1.5-3.032-1.5-3.898 0L2.697 16.126zM12 15.75h.007v.008H12v-.008z" />
                </svg>
              </div>
              <div>
                <h3 className="text-xl font-bold text-red-200">{apiError.title}</h3>
                <p className="text-red-300/70 text-sm font-mono mt-1">Código: {apiError.code}</p>
              </div>
            </div>
            <div className="p-6 space-y-4">
              <p className="text-gray-300 opacity-90 leading-relaxed">{apiError.message}</p>
              <div className="bg-black/30 p-4 rounded-lg text-sm opacity-80 border border-gray-600/30 text-gray-400">
                <strong>Sugestão:</strong> {apiError.solution}
              </div>
              {onClearError && (
                <button
                  onClick={onClearError}
                  className="w-full py-3 bg-brand-blue hover:bg-opacity-90 text-white font-bold rounded-lg transition-colors shadow-lg cursor-pointer"
                >
                  Entendido
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

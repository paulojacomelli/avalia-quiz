import React, { createContext, useState, useContext, useEffect, ReactNode } from 'react';
import { AiProvider, UserProfile } from '@avalia/core';
import {
  subscribeAuthState,
  loginWithGoogle as supabaseLoginWithGoogle,
  loginWithEmail as supabaseLoginWithEmail,
  signUpWithEmail as supabaseSignUpWithEmail,
  logoutGoogle as supabaseLogoutGoogle,
  loginAnonymously as supabaseLoginAnonymously,
  getUserProfile,
  isManagedCredential
} from '@avalia/services';

/** O modelo é escolhido automaticamente a cada chamada. */
const AUTO_MODEL = 'auto';

interface AuthContextType {
  apiKey: string | null;
  provider: AiProvider;
  model: string;
  clientId: string | null;
  user: any | null;
  userProfile: UserProfile | null;
  isPro: boolean;
  isAuthenticated: boolean;
  login: (key: string, provider?: AiProvider) => void;
  loginWithGoogle: () => Promise<void>;
  loginWithEmail: (email: string, pass: string) => Promise<any>;
  signUpWithEmail: (email: string, pass: string) => Promise<any>;
  loginAsGuest: () => Promise<void>;
  logout: () => Promise<void>;
  /** Apaga só a chave; a conta continua conectada. */
  forgetKey: () => void;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

interface AuthProviderProps {
  children: ReactNode;
  storageKeyPrefix?: string;
}

export const AuthProvider: React.FC<AuthProviderProps> = ({ children, storageKeyPrefix = 'avalia_quiz' }) => {
  const [apiKey, setApiKey] = useState<string | null>(null);
  const [provider, setProvider] = useState<AiProvider>('' as AiProvider);
  const [model, setModel] = useState<string>('');
  const [clientId, setClientId] = useState<string | null>(null);
  const [user, setUser] = useState<any | null>(null);
  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);
  const [isPro, setIsPro] = useState<boolean>(false);

  const keyName = `${storageKeyPrefix}_api_key`;
  const providerName = `${storageKeyPrefix}_ai_provider`;
  const clientKeyName = `${storageKeyPrefix}_client_id`;

  // 1. Inicializa Client ID e restaura credenciais salvas no localStorage
  useEffect(() => {
    let storedClientId = localStorage.getItem(clientKeyName);
    if (!storedClientId) {
      storedClientId = crypto.randomUUID?.() || Math.random().toString(36).substring(2, 15);
      localStorage.setItem(clientKeyName, storedClientId);
    }
    setClientId(storedClientId);

    const storedKey = localStorage.getItem(keyName);
    const storedProvider = localStorage.getItem(providerName) as AiProvider;

    if (storedKey && storedProvider) {
      setApiKey(storedKey);
      setProvider(storedProvider);
      setModel(AUTO_MODEL);
    }
  }, [keyName, providerName, clientKeyName]);

  // 2. Escuta mudanças na autenticação do Supabase
  useEffect(() => {
    const unsubscribe = subscribeAuthState(async (currentUser) => {
      setUser(currentUser);
      if (currentUser && currentUser.id) {
        try {
          const profile = await getUserProfile(currentUser.id);
          if (profile) {
            setUserProfile(profile);
            const proActive = !!profile.isPro;
            setIsPro(proActive);

            // Se for usuário PRO, habilita a sessão gerenciada pelo sistema se ele não tiver chave própria configurada
            if (proActive) {
              const currentKey = localStorage.getItem(keyName);
              if (!currentKey || isManagedCredential(currentKey)) {
                const proSessionKey = `pro_session_${currentUser.id}`;
                const preferredProvider: AiProvider = 'google-ai';

                setApiKey(proSessionKey);
                setProvider(preferredProvider);
                setModel(AUTO_MODEL);

                localStorage.setItem(keyName, proSessionKey);
                localStorage.setItem(providerName, preferredProvider);
              }
            }
          }
        } catch (e) {
          console.warn('[AuthContext] Falha ao sincronizar perfil do usuário:', e);
        }
      } else {
        setUserProfile(null);
        setIsPro(false);
      }
    });

    return () => {
      unsubscribe();
    };
  }, [keyName, providerName]);

  const login = (key: string, newProvider?: AiProvider) => {
    const prov = newProvider || 'google-ai';

    if (typeof sessionStorage !== 'undefined') {
      sessionStorage.removeItem(`${storageKeyPrefix}-session-v1`);
    }

    localStorage.setItem(keyName, key);
    localStorage.setItem(providerName, prov);

    setModel(AUTO_MODEL);
    setApiKey(key);
    setProvider(prov);

    // Sessão anônima em segundo plano: não bloqueia a entrada se falhar.
    if (!user) {
      supabaseLoginAnonymously().catch(e => console.warn('[AuthContext] Sessão anônima indisponível:', e));
    }
  };

  const loginWithGoogle = async () => {
    await supabaseLoginWithGoogle();
  };

  const loginWithEmail = async (email: string, pass: string) => {
    return await supabaseLoginWithEmail(email, pass);
  };

  const signUpWithEmail = async (email: string, pass: string) => {
    return await supabaseSignUpWithEmail(email, pass);
  };

  const loginAsGuest = async () => {
    await supabaseLoginAnonymously();
  };

  const forgetKey = () => {
    if (typeof sessionStorage !== 'undefined') {
      sessionStorage.removeItem(`${storageKeyPrefix}-session-v1`);
    }
    localStorage.removeItem(keyName);
    localStorage.removeItem(providerName);
    setApiKey(null);
    setProvider('' as AiProvider);
    setModel('');
  };

  const logout = async () => {
    if (typeof sessionStorage !== 'undefined') {
      sessionStorage.removeItem(`${storageKeyPrefix}-session-v1`);
    }
    localStorage.removeItem(keyName);
    localStorage.removeItem(providerName);

    setApiKey(null);
    setProvider('' as AiProvider);
    setModel('');
    setUser(null);
    setUserProfile(null);
    setIsPro(false);

    try {
      await supabaseLogoutGoogle();
    } catch { }
  };

  const isAuthenticated = !!apiKey;

  return (
    <AuthContext.Provider
      value={{
        apiKey,
        provider,
        model,
        clientId,
        user,
        userProfile,
        isPro,
        isAuthenticated,
        login,
        loginWithGoogle,
        loginWithEmail,
        signUpWithEmail,
        loginAsGuest,
        logout,
        forgetKey
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};

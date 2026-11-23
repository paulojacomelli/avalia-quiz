import React, { createContext, useState, useContext, useEffect, ReactNode } from 'react';
import { AiProvider, UserProfile } from '@avalia/core';
import {
  subscribeAuthState,
  loginWithGoogle as supabaseLoginWithGoogle,
  loginWithEmail as supabaseLoginWithEmail,
  signUpWithEmail as supabaseSignUpWithEmail,
  logoutGoogle as supabaseLogoutGoogle,
  loginAnonymously as supabaseLoginAnonymously,
  getUserProfile
} from '@avalia/services';

interface AuthContextType {
  apiKey: string | null;
  provider: AiProvider;
  model: string;
  clientId: string | null;
  user: any | null;
  userProfile: UserProfile | null;
  isPro: boolean;
  isAuthenticated: boolean;
  login: (key: string, provider?: AiProvider, model?: string) => void;
  loginWithGoogle: () => Promise<void>;
  loginWithEmail: (email: string, pass: string) => Promise<any>;
  signUpWithEmail: (email: string, pass: string) => Promise<any>;
  loginAsGuest: () => Promise<void>;
  logout: () => Promise<void>;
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
  const modelNameKey = `${storageKeyPrefix}_ai_model`;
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
    const storedModel = localStorage.getItem(modelNameKey);

    const isModelValid = storedModel && storedModel.trim() && storedModel !== 'default';
    if (storedKey && storedProvider && isModelValid) {
      setApiKey(storedKey);
      setProvider(storedProvider);
      setModel(storedModel.trim());
    }
  }, [keyName, providerName, modelNameKey, clientKeyName]);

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
              if (!currentKey || !currentKey.startsWith('AIza') && !currentKey.startsWith('sk-') && !currentKey.startsWith('gsk_')) {
                const proSessionKey = `pro_session_${currentUser.id}`;
                const preferredProvider: AiProvider = 'google-ai';
                const preferredModel = 'gemini-2.5-flash';

                setApiKey(proSessionKey);
                setProvider(preferredProvider);
                setModel(preferredModel);

                localStorage.setItem(keyName, proSessionKey);
                localStorage.setItem(providerName, preferredProvider);
                localStorage.setItem(modelNameKey, preferredModel);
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
  }, [keyName, providerName, modelNameKey]);

  const login = (key: string, newProvider?: AiProvider, newModel?: string) => {
    const prov = newProvider || 'google-ai';
    const mod = newModel && newModel.trim() && newModel !== 'default' ? newModel.trim() : 'gemini-2.5-flash';

    if (typeof sessionStorage !== 'undefined') {
      sessionStorage.removeItem(`${storageKeyPrefix}-session-v1`);
    }

    localStorage.setItem(keyName, key);
    localStorage.setItem(providerName, prov);
    localStorage.setItem(modelNameKey, mod);

    setModel(mod);
    setApiKey(key);
    setProvider(prov);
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

  const logout = async () => {
    if (typeof sessionStorage !== 'undefined') {
      sessionStorage.removeItem(`${storageKeyPrefix}-session-v1`);
    }
    localStorage.removeItem(keyName);
    localStorage.removeItem(providerName);
    localStorage.removeItem(modelNameKey);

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
        logout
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

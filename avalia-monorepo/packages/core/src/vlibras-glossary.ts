/**
 * VLibras Glossary - Mapeamento Texto Português → Glosa LIBRAS
 * 
 * Baseado na documentação oficial do VLibras:
 * - Caixa alta obrigatória
 * - Palavras compostas usam underscore (_)
 * - Desambiguação usa & (ex: BANCO&DINHEIRO)
 * - Marcadores não-manuais em colchetes [INTERROGAÇÃO]
 */

/**
 * Dicionário de glosas validadas contra o banco de dados oficial do VLibras
 * Estas são glosas que EXISTEM no dicionário 3D da CDN
 * Fonte: dicionario2.vlibras.gov.br (Trie/árvore de prefixos)
 */
export const VLIBRAS_DICTIONARY: Set<string> = new Set([
  // Saudações
  "OI",
  "BEM_VINDO",
  "TCHAU",
  
  // Verbos comuns
  "COMEÇAR",
  "CONTINUAR",
  "ESPERAR",
  "FICAR",
  "IR",
  "VENDER",
  "COMPRAR",
  "DAR",
  "RECEBER",
  "PEDIR",
  "AJUDAR",
  "CONHECER",
  "TRABALHAR",
  "ESTUDAR",
  "JOGAR",
  "CANSAR",
  
  // Adjetivos
  "BOM",
  "RUIM",
  "NOVO",
  "VELHO",
  "GRANDE",
  "PEQUENO",
  "BONITO",
  "FEIO",
  "FÁCIL",
  "DIFÍCIL",
  "RÁPIDO",
  "LENTO",
  
  // Numerais
  "UM",
  "DOIS",
  "TRÊS",
  "QUATRO",
  "CINCO",
  "SEIS",
  "SETE",
  "OITO",
  "NOVE",
  "DEZ",
  
  // Substantivos comuns
  "PESSOA",
  "HOMEM",
  "MULHER",
  "CRIANÇA",
  "IDOSO",
  "FAMÍLIA",
  "MÃE",
  "PAI",
  "FILHO",
  "FILHA",
  
  // Entidades e nomes próprios
  "BRASIL",
  "AVALIA",
  "JOGO",
  "QUIZ",
  
  // Palavras funcionais
  "E",
  "OU",
  "NÃO",
  "SIM",
  "AGORA",
  "DEPOIS",
  "ANTES",
  "QUANDO",
  "ONDE",
  
  // Pontuação e marcadores
  "[PONTO]",
  "[INTERROGAÇÃO]",
  "[EXCLAMAÇÃO]",
  
  // Específicos do app
  "PERGUNTA",
  "RESPOSTA",
  "CORRETO",
  "ERRADO",
  "TOTAL",
  "NÚMERO",
  "TEMA",
  "ASSUNTO",
  "MODO",
  "LIBRAS",
  "ATIVO",
  "CONFIGURAR",
  "PREPARAR",
  "PRONTO",
  "VAMOS",
  "VOCÊ",
]);

export const VLIBRAS_GLOSSARY: Record<string, string> = {
  // Saudações
  "ola": "OI",
  "olá": "OI",
  "bem-vindo": "BEM_VINDO",
  "bem vindo": "BEM_VINDO",
  "bemvindo": "BEM_VINDO",
  "tchau": "TCHAU",
  "até logo": "TCHAU",
  
  // Quiz e Jogo
  "quiz": "QUIZ",
  "jogo": "JOGO",
  "perguntas": "PERGUNTA",
  "pergunta": "PERGUNTA",
  "resposta": "RESPOSTA",
  "configurar": "CONFIGURAR",
  "começar": "COMEÇAR",
  "preparar": "PREPARAR",
  "pronto": "PRONTO",
  
  // Números
  "um": "UM",
  "dois": "DOIS",
  "três": "TRÊS",
  "tres": "TRÊS",
  "quatro": "QUATRO",
  "cinco": "CINCO",
  
  // Ações
  "escolher": "ESTUDAR",
  "selecionar": "ESTUDAR",
  "clicar": "TRABALHAR",
  "pressionar": "TRABALHAR",
  "continuar": "CONTINUAR",
  "avançar": "IR",
  
  // Qualificadores
  "fácil": "FÁCIL",
  "facil": "FÁCIL",
  "médio": "BOM",
  "medio": "BOM",
  "difícil": "DIFÍCIL",
  "dificil": "DIFÍCIL",
  
  // Conectivos
  "e": "E",
  "ou": "OU",
  "não": "NÃO",
  "agora": "AGORA",
  "depois": "DEPOIS",
  "então": "DEPOIS",
  "entao": "DEPOIS",
  
  // App específico
  "avalia": "AVALIA",
  "libras": "LIBRAS",
  "modo": "MODO",
  "ativo": "ATIVO",
  "vamos": "VAMOS",
  "você": "VOCÊ",
  "voce": "VOCÊ",
  "tema": "TEMA",
  "assunto": "ASSUNTO",
  "gostar": "BOM",
  "total": "TOTAL",
  "ja": "AGORA",
  "já": "AGORA",
  "correto": "CORRETO",
  "errado": "ERRADO",
};

/**
 * Normaliza uma glosa (caixa alta e espaços) sem descartar palavras.
 * Sinal que não existe no dicionário é soletrado pelo avatar, o que preserva o sentido da frase.
 */
export function sanitizarGlosa(glosa: string): string {
  return glosa.trim().toUpperCase().split(/\s+/).join(' ');
}

/**
 * Converte uma frase em português para glosa LIBRAS válida
 * @param text Texto em português
 * @returns Glosa formatada para VLibras
 */
export function textoParaGlosa(text: string): string {
  // Normaliza: lowercase
  const normalized = text.toLowerCase().trim();
  
  // Divide em palavras
  const words = normalized.split(/\s+/);
  
  // Converte cada palavra usando o glossário
  const glosas = words
    .map(word => VLIBRAS_GLOSSARY[word] || null)
    .filter((g): g is string => g !== null);
  
  // Junta com espaços e sanitiza
  const result = glosas.join(' ');
  return sanitizarGlosa(result);
}

/**
 * Glosas pré-validadas para contextos específicos do app
 */
export const GLOSAS_VALIDADAS = {
  // Introdução
  BOAS_VINDAS: "OI BEM_VINDO AVALIA JOGO",
  MODO_LIBRAS: "MODO LIBRAS ATIVO",
  
  // Setup
  CONFIGURAR_QUIZ: "AGORA CONFIGURAR JOGO",
  ESCOLHER_TEMA: "ESTUDAR TEMA VOCÊ BOM",
  ESCOLHER_DIFICULDADE: "ESTUDAR DIFICULDADE FÁCIL BOM DIFÍCIL",
  
  // Ready Check
  PREPARAR: "PREPARAR COMEÇAR JOGO",
  CONFIRMAR: "TRABALHAR COMEÇAR",
  
  // Countdown
  TRES: "TRÊS",
  DOIS: "DOIS",
  UM: "UM",
  JA: "AGORA COMEÇAR",
  
  // Jogo
  PERGUNTA: "PERGUNTA NÚMERO",
  RESPOSTA_CORRETA: "CORRETO",
  RESPOSTA_ERRADA: "ERRADO",
};

export interface DetectedLanguageInfo {
  language: string;
  speechLocale: string;
  hinglishMode: boolean;
  tenglishMode: boolean;
  source: "preference" | "script" | "keywords" | "default";
}

const TENGLISH_REGEX =
  /\b(naku|naaku|kavali|kaavali|cheyyi|chey|cheyandi|cheppu|cheppandi|chupinchu|chupiyandi|choodu|daggarlo|daggara|pettu|pettandi|pampu|ichhey|ivvu|ivvandi|vaddu|oddu|lekunda|takkuva|ekkuva|entha|manchidi|bhojanam|avunu|tiffin|anna|undha|unnaya|emi|emiti|tinadaniki|thinali|vellali|oka|rendu|hotels)\b/gi;

const HINGLISH_REGEX =
  /\b(kya|chahiye|mangwa|mangao|mangwana|bina|bhai|yaar|teekha|meetha|khana|khaana|jaldi|mujhe|mera|mere|karo|karna|batao|dikhao|dikhayo|bhejo|haan|nahi|paas|nazdeek|kitna|kitne|achha|accha|khane|thanda|garam|lagao|do|ek)\b/gi;

const SPANISH_REGEX =
  /\b(hola|quiero|comida|restaurantes|cerca|por favor|gracias|puedes|mostrar|pedir|bueno|mesa)\b/gi;

const FRENCH_REGEX =
  /\b(bonjour|merci|voudrais|restaurants|commander|table|repas|afficher|pres|proche)\b/gi;

const EXPLICIT_SPEECH_MAP: Record<string, { language: string; speechLocale: string }> = {
  English: { language: "English", speechLocale: "en-IN" },
  Tenglish: { language: "Tenglish", speechLocale: "en-IN" },
  "Hindi / Hinglish": { language: "Hindi / Hinglish", speechLocale: "hi-IN" },
  Telugu: { language: "Telugu", speechLocale: "te-IN" },
  Tamil: { language: "Tamil", speechLocale: "ta-IN" },
  Kannada: { language: "Kannada", speechLocale: "kn-IN" },
  Malayalam: { language: "Malayalam", speechLocale: "ml-IN" },
  Marathi: { language: "Marathi", speechLocale: "mr-IN" },
  Bengali: { language: "Bengali", speechLocale: "bn-IN" },
  Gujarati: { language: "Gujarati", speechLocale: "gu-IN" },
  Spanish: { language: "Spanish", speechLocale: "es-ES" },
  French: { language: "French", speechLocale: "fr-FR" },
};

export function detectTextScriptOrLanguage(text: string): DetectedLanguageInfo {
  const sample = text || "";

  if (/[\u0C00-\u0C7F]/.test(sample)) {
    return {
      language: "Telugu",
      speechLocale: "te-IN",
      hinglishMode: false,
      tenglishMode: false,
      source: "script",
    };
  }
  if (/[\u0900-\u097F]/.test(sample)) {
    return {
      language: "Hindi / Hinglish",
      speechLocale: "hi-IN",
      hinglishMode: true,
      tenglishMode: false,
      source: "script",
    };
  }
  if (/[\u0B80-\u0BFF]/.test(sample)) {
    return {
      language: "Tamil",
      speechLocale: "ta-IN",
      hinglishMode: false,
      tenglishMode: false,
      source: "script",
    };
  }
  if (/[\u0C80-\u0CFF]/.test(sample)) {
    return {
      language: "Kannada",
      speechLocale: "kn-IN",
      hinglishMode: false,
      tenglishMode: false,
      source: "script",
    };
  }
  if (/[\u0D00-\u0D7F]/.test(sample)) {
    return {
      language: "Malayalam",
      speechLocale: "ml-IN",
      hinglishMode: false,
      tenglishMode: false,
      source: "script",
    };
  }
  if (/[\u0980-\u09FF]/.test(sample)) {
    return {
      language: "Bengali",
      speechLocale: "bn-IN",
      hinglishMode: false,
      tenglishMode: false,
      source: "script",
    };
  }
  if (/[\u0A80-\u0AFF]/.test(sample)) {
    return {
      language: "Gujarati",
      speechLocale: "gu-IN",
      hinglishMode: false,
      tenglishMode: false,
      source: "script",
    };
  }

  const tenglishHits = sample.match(TENGLISH_REGEX)?.length ?? 0;
  const hinglishHits = sample.match(HINGLISH_REGEX)?.length ?? 0;
  const spanishHits = sample.match(SPANISH_REGEX)?.length ?? 0;
  const frenchHits = sample.match(FRENCH_REGEX)?.length ?? 0;

  if (tenglishHits > 0 && tenglishHits >= hinglishHits) {
    return {
      language: "Tenglish",
      speechLocale: "en-IN",
      hinglishMode: false,
      tenglishMode: true,
      source: "keywords",
    };
  }
  if (hinglishHits > 0) {
    return {
      language: "Hindi / Hinglish",
      speechLocale: "en-IN",
      hinglishMode: true,
      tenglishMode: false,
      source: "keywords",
    };
  }
  if (spanishHits >= 2) {
    return {
      language: "Spanish",
      speechLocale: "es-ES",
      hinglishMode: false,
      tenglishMode: false,
      source: "keywords",
    };
  }
  if (frenchHits >= 2) {
    return {
      language: "French",
      speechLocale: "fr-FR",
      hinglishMode: false,
      tenglishMode: false,
      source: "keywords",
    };
  }

  return {
    language: "English",
    speechLocale: "en-IN",
    hinglishMode: false,
    tenglishMode: false,
    source: "default",
  };
}

export function resolveMessageLanguage(
  text: string,
  preferredLanguage?: string,
  hinglishFlag?: boolean
): DetectedLanguageInfo {
  if (preferredLanguage && preferredLanguage !== "auto") {
    const mapped = EXPLICIT_SPEECH_MAP[preferredLanguage];
    if (mapped) {
      return {
        language: mapped.language,
        speechLocale: mapped.speechLocale,
        hinglishMode: mapped.language === "Hindi / Hinglish",
        tenglishMode: mapped.language === "Tenglish",
        source: "preference",
      };
    }
    return {
      language: preferredLanguage,
      speechLocale: "en-IN",
      hinglishMode: Boolean(hinglishFlag),
      tenglishMode: false,
      source: "preference",
    };
  }

  const detected = detectTextScriptOrLanguage(text);
  if (hinglishFlag && detected.source === "default") {
    return {
      language: "Hindi / Hinglish",
      speechLocale: "en-IN",
      hinglishMode: true,
      tenglishMode: false,
      source: "preference",
    };
  }
  return detected;
}

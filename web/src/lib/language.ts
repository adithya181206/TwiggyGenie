export interface DetectedLanguageInfo {
  language: string;
  speechLocale: string;
}

const TENGLISH_REGEX =
  /\b(naku|naaku|kavali|kaavali|cheyyi|chey|cheyandi|cheppu|cheppandi|chupinchu|chupiyandi|choodu|daggarlo|daggara|pettu|pettandi|pampu|ichhey|ivvu|ivvandi|vaddu|oddu|lekunda|takkuva|ekkuva|entha|manchidi|bhojanam|avunu|tiffin|anna|undha|unnaya|emi|emiti|tinadaniki|thinali|vellali|oka|rendu|hotels)\b/gi;

const HINGLISH_REGEX =
  /\b(kya|chahiye|mangwa|mangao|mangwana|bina|bhai|yaar|teekha|meetha|khana|khaana|jaldi|mujhe|mera|mere|karo|karna|batao|dikhao|dikhayo|bhejo|haan|nahi|paas|nazdeek|kitna|kitne|achha|accha|khane|thanda|garam|lagao|do|ek)\b/gi;

const SPANISH_REGEX =
  /\b(hola|quiero|comida|restaurantes|cerca|por favor|gracias|puedes|mostrar|pedir|bueno|mesa)\b/gi;

const FRENCH_REGEX =
  /\b(bonjour|merci|voudrais|restaurants|commander|table|repas|afficher|pres|proche)\b/gi;

export function detectTextLanguageAndLocale(text: string): DetectedLanguageInfo {
  const sample = text || "";

  if (/[\u0C00-\u0C7F]/.test(sample)) {
    return { language: "Telugu", speechLocale: "te-IN" };
  }
  if (/[\u0900-\u097F]/.test(sample)) {
    return { language: "Hindi / Hinglish", speechLocale: "hi-IN" };
  }
  if (/[\u0B80-\u0BFF]/.test(sample)) {
    return { language: "Tamil", speechLocale: "ta-IN" };
  }
  if (/[\u0C80-\u0CFF]/.test(sample)) {
    return { language: "Kannada", speechLocale: "kn-IN" };
  }
  if (/[\u0D00-\u0D7F]/.test(sample)) {
    return { language: "Malayalam", speechLocale: "ml-IN" };
  }
  if (/[\u0980-\u09FF]/.test(sample)) {
    return { language: "Bengali", speechLocale: "bn-IN" };
  }
  if (/[\u0A80-\u0AFF]/.test(sample)) {
    return { language: "Gujarati", speechLocale: "gu-IN" };
  }

  const tenglishHits = sample.match(TENGLISH_REGEX)?.length ?? 0;
  const hinglishHits = sample.match(HINGLISH_REGEX)?.length ?? 0;
  const spanishHits = sample.match(SPANISH_REGEX)?.length ?? 0;
  const frenchHits = sample.match(FRENCH_REGEX)?.length ?? 0;

  if (tenglishHits > 0 && tenglishHits >= hinglishHits) {
    return { language: "Tenglish", speechLocale: "en-IN" };
  }
  if (hinglishHits > 0) {
    return { language: "Hindi / Hinglish", speechLocale: "en-IN" };
  }
  if (spanishHits >= 2) {
    return { language: "Spanish", speechLocale: "es-ES" };
  }
  if (frenchHits >= 2) {
    return { language: "French", speechLocale: "fr-FR" };
  }

  return { language: "English", speechLocale: "en-IN" };
}

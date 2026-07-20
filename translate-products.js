/**
 * translate-products.js
 * 
 * Translates product fields from English to Arabic with quality control.
 * Only saves translations that are:
 * - Complete (not empty or partial)
 * - High quality (proper Arabic, not mixed or low confidence)
 * - Verified (contains Arabic characters, not just English repeated)
 * 
 * If translation fails or is low quality, falls back to English.
 * Never breaks product creation.
 */

const axios = require('axios');

// Translation configuration
const TRANSLATION_API = process.env.TRANSLATION_API || 'google-cloud';
const GOOGLE_CLOUD_API_KEY = process.env.GOOGLE_CLOUD_TRANSLATION_API_KEY;
const DEEPL_API_KEY = process.env.DEEPL_API_KEY;

/**
 * Detect if text contains Arabic characters
 */
function hasArabicCharacters(text) {
  if (!text) return false;
  // Arabic Unicode range: U+0600 to U+06FF
  const arabicRegex = /[\u0600-\u06FF]/;
  return arabicRegex.test(text);
}

/**
 * Check if translation is valid and high quality
 * Rejects: empty, null, partial, mixed languages, repeated English
 */
function isValidTranslation(englishText, arabicText) {
  // Check 1: Not empty
  if (!arabicText || arabicText.trim().length === 0) {
    return { valid: false, reason: 'Empty translation' };
  }

  // Check 2: Contains Arabic characters
  if (!hasArabicCharacters(arabicText)) {
    return { valid: false, reason: 'No Arabic characters detected' };
  }

  // Check 3: Not just English repeated
  if (arabicText.trim().toLowerCase() === englishText.trim().toLowerCase()) {
    return { valid: false, reason: 'Translation is identical to English' };
  }

  // Check 4: Reasonable length (not too short)
  if (arabicText.length < Math.max(englishText.length * 0.5, 2)) {
    return { valid: false, reason: 'Translation too short (possibly incomplete)' };
  }

  // Check 5: Not mostly English with some Arabic
  const englishCharCount = (arabicText.match(/[a-z0-9]/gi) || []).length;
  const englishPercentage = englishCharCount / arabicText.length;
  if (englishPercentage > 0.3) {
    return { valid: false, reason: 'Translation contains too much English (possibly mixed)' };
  }

  return { valid: true, reason: 'Valid translation' };
}

/**
 * Translate text to Arabic using Google Cloud Translation API
 */
async function translateWithGoogleCloud(text) {
  if (!GOOGLE_CLOUD_API_KEY) {
    throw new Error('GOOGLE_CLOUD_TRANSLATION_API_KEY not configured');
  }

  try {
    const response = await axios.post(
      `https://translation.googleapis.com/language/translate/v2`,
      {
        q: text,
        source_language: 'en',
        target_language: 'ar'
      },
      {
        params: { key: GOOGLE_CLOUD_API_KEY },
        timeout: 5000
      }
    );

    if (response.data?.data?.translations?.[0]?.translatedText) {
      return response.data.data.translations[0].translatedText;
    }

    throw new Error('No translation returned from API');
  } catch (err) {
    throw new Error(`Google Cloud API error: ${err.message}`);
  }
}

/**
 * Translate text to Arabic using DeepL API
 */
async function translateWithDeepL(text) {
  if (!DEEPL_API_KEY) {
    throw new Error('DEEPL_API_KEY not configured');
  }

  try {
    const response = await axios.post(
      'https://api-free.deepl.com/v2/translate',
      {
        text: [text],
        source_lang: 'EN',
        target_lang: 'AR'
      },
      {
        headers: { Authorization: `DeepL-Auth-Key ${DEEPL_API_KEY}` },
        timeout: 5000
      }
    );

    if (response.data?.translations?.[0]?.text) {
      return response.data.translations[0].text;
    }

    throw new Error('No translation returned from API');
  } catch (err) {
    throw new Error(`DeepL API error: ${err.message}`);
  }
}

/**
 * Mock translation for development/testing
 * Returns "[AR] English text" format
 */
function translateWithMock(text) {
  // Simple mock: reverse text and add Arabic markers
  return `[AR] ${text}`;
}

/**
 * Main translation function
 * @param {string} englishText - Text to translate
 * @returns {Promise<string>} - Arabic translation, or empty string if failed
 */
async function translateToArabic(englishText) {
  if (!englishText || englishText.trim().length === 0) {
    return '';
  }

  try {
    let arabicText = '';

    // Try primary translation API
    if (TRANSLATION_API === 'google-cloud') {
      arabicText = await translateWithGoogleCloud(englishText);
    } else if (TRANSLATION_API === 'deepl') {
      arabicText = await translateWithDeepL(englishText);
    } else if (TRANSLATION_API === 'mock') {
      arabicText = translateWithMock(englishText);
    } else {
      throw new Error(`Unknown translation API: ${TRANSLATION_API}`);
    }

    // Validate translation quality
    const validation = isValidTranslation(englishText, arabicText);
    if (!validation.valid) {
      console.warn(`⚠️  Translation validation failed: ${validation.reason}`);
      console.warn(`   English: "${englishText}"`);
      console.warn(`   Arabic: "${arabicText}"`);
      return '';
    }

    return arabicText;
  } catch (err) {
    console.warn(`⚠️  Translation error: ${err.message}`);
    return '';
  }
}

/**
 * Translate multiple product fields
 * @param {object} product - Product object with English fields
 * @returns {Promise<object>} - Product with Arabic translations added (_ar fields)
 */
async function translateProductFields(product) {
  const result = { ...product };

  const fieldsToTranslate = [
    { en: 'name', ar: 'name_ar' },
    { en: 'description', ar: 'description_ar' },
    { en: 'shortDescription', ar: 'shortDescription_ar' },
    { en: 'category', ar: 'category_ar' },
    { en: 'subcategory', ar: 'subcategory_ar' },
    { en: 'brand', ar: 'brand_ar' }
  ];

  for (const field of fieldsToTranslate) {
    const englishValue = result[field.en];

    if (englishValue && englishValue.trim().length > 0) {
      try {
        const arabicTranslation = await translateToArabic(englishValue);
        if (arabicTranslation) {
          result[field.ar] = arabicTranslation;
          console.log(`✓ Translated ${field.en} → ${field.ar}`);
        } else {
          console.log(`⊘ Translation skipped for ${field.en} (quality check failed)`);
          result[field.ar] = ''; // Explicitly set to empty, will fallback to English in frontend
        }
      } catch (err) {
        console.warn(`⚠️  Failed to translate ${field.en}: ${err.message}`);
        result[field.ar] = '';
      }
    } else {
      result[field.ar] = '';
    }
  }

  return result;
}

module.exports = {
  translateToArabic,
  translateProductFields,
  isValidTranslation,
  hasArabicCharacters
};

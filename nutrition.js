(function publish(root, factory) {
  const nutrition = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = nutrition;
  else root.mahlzeitNutrition = nutrition;
})(globalThis, function createNutrition() {
  'use strict';
  class NutritionError extends Error {}
  const fields = ['calories', 'protein', 'carbs', 'fat'];
  const prompt = `Lies deutsche Mahlzeiten und antworte ausschließlich als JSON:
{"items":[{"name":"Lebensmittelname ohne Mengenangabe","brand":"","variant":"","quantity":200,"unit":"g","gramsPerUnit":1,"per100g":{"calories":76,"protein":10,"carbs":6,"fat":1.5},"meal":"","foodId":""}],"question":""}
WICHTIG: per100g enthält immer kcal (nicht kJ) und Gramm pro 100 g, nie Werte pro Portion oder für die gegessene Gesamtmenge. Bei 200 g Proteinpudding ist quantity 200, unit g und gramsPerUnit 1. Bei vier Scheiben Vollkorntoast ist quantity 4, unit Scheibe, gramsPerUnit das Gewicht EINER Scheibe (oft ca. 25–45 g) und per100g die Werte für 100 g. Bei Toast als Stück sind Scheiben gemeint, außer die Eingabe nennt eine Packung oder einen ganzen Laib. Bei kg rechne die erfasste Menge nach Gramm um. Bei ml schätze Gramm pro ml. foodId nur bei passendem Produkt mitsamt Marke, Variante und Zubereitung verwenden. Stelle keine Rückfragen. Nutze das passende gespeicherte Lebensmittel, sonst schätze bei fehlenden Angaben eine übliche Portion, Stückgröße oder neutrale Standardvariante. Bei „2 L Eier“ oder „2l Eier“ sind zwei Eier der Größe L gemeint. Liter sind nur bei tatsächlich genannten Flüssigkeiten eine Einheit. Falls kein Lebensmittel erkennbar ist, gib items leer und question leer zurück. meal ist breakfast, lunch, dinner, snack oder leer.`;

  const normalized = value => String(value || '').normalize('NFD')
    .replace(/\p{M}/gu,'').toLowerCase().trim();
  const isGrams = unit => /^(g|gramm)$/.test(normalized(unit));
  const isToastSlice = item => /toast|sandwich\s*brot/.test(normalized(item.name)) &&
    /^(scheiben?|stucke?|stk\.?)$/.test(normalized(item.unit));
  const isProteinPudding = item => /protein.*pudding|pudding.*protein/.test(normalized(item.name + ' ' + (item.variant || '')));

  function plausiblePer100(item, nutrition) {
    if (!fields.every(key => typeof nutrition[key] === 'number' && Number.isFinite(nutrition[key]) && nutrition[key] >= 0)) return false;
    const {calories, protein, carbs, fat} = nutrition;
    if (calories > 910 || protein + carbs + fat > 103) return false;
    if (isProteinPudding(item) && calories > 180) return false;
    const macroCalories = 4 * (protein + carbs) + 9 * fat;
    // Allow label rounding, fibre and other energy sources without accepting a unit mix-up.
    return Math.abs(calories - macroCalories) <= Math.max(30, 0.35 * Math.max(calories, macroCalories));
  }

  function plausibleProfile(item) {
    if (item.source === 'manual') return true;
    const weight = isGrams(item.unit) ? 1 : Number(item.grams) || 0;
    if (!weight) return false;
    if (isToastSlice(item) && (weight > 65 || item.calories > 160)) return false;
    return plausiblePer100(item, Object.fromEntries(fields.map(key => [key, item[key] * 100 / weight])));
  }

  function candidate(raw) {
    if (!raw || typeof raw.name !== 'string' || !raw.name.trim() ||
        typeof raw.unit !== 'string' || !raw.unit.trim() ||
        typeof raw.quantity !== 'number' || !Number.isFinite(raw.quantity) || raw.quantity <= 0 ||
        !raw.per100g || !plausiblePer100(raw, raw.per100g)) {
      throw new NutritionError('Nährwertbasis unplausibel.');
    }
    const grams = isGrams(raw.unit) ? 1 : raw.gramsPerUnit;
    if (typeof grams !== 'number' || !Number.isFinite(grams) || grams <= 0 || raw.quantity * grams > 20000 ||
        (isToastSlice(raw) && (grams > 65 || raw.per100g.calories * grams / 100 > 160))) {
      throw new NutritionError('Portionsgewicht unplausibel.');
    }
    return {
      name:raw.name, brand:raw.brand, variant:raw.variant,
      unit:isGrams(raw.unit) ? 'g' : raw.unit.trim(), grams, source:'estimated',
      ...Object.fromEntries(fields.map(key => [key, raw.per100g[key] * grams / 100])),
    };
  }

  const counts = {ein:1, eine:1, eins:1, zwei:2, drei:3, vier:4, fünf:5, sechs:6, sieben:7, acht:8, neun:9, zehn:10};
  const countPattern = '[1-9]\\d{0,2}|' + Object.keys(counts).join('|');
  const sizePattern = 'XL|L|M|S';
  const eggPattern = '(?:Hühner)?Ei(?:er)?';
  const sizeFirst = new RegExp(`\\b(${countPattern})\\s*[-–]?\\s*(${sizePattern})\\s*[-–]?\\s*(${eggPattern})\\b`, 'gi');
  const eggOnly = new RegExp(`^(${countPattern})\\s+(${eggPattern})\\s+(?:Größe\\s+)?(${sizePattern})[.!]?$|^(${countPattern})\\s*[-–]?\\s*(${sizePattern})\\s*[-–]?\\s*(${eggPattern})[.!]?$`, 'i');
  const edibleGrams = {S:43, M:51, L:60, XL:68};

  function normalizeMealText(text) {
    return text.replace(sizeFirst, (_, count, size) => `${count} Eier Größe ${size.toUpperCase()}`);
  }

  function simpleEggs(text) {
    const match = eggOnly.exec(text.trim());
    if (!match) return undefined;
    const count = match[1] || match[4];
    const size = (match[3] || match[5]).toUpperCase();
    const raw = {
      name:'Ei', variant:'Größe ' + size, unit:'Stück', quantity: counts[count.toLowerCase()] ?? Number(count),
      gramsPerUnit:edibleGrams[size],
      // USDA SR 01123 for whole egg. Size weights are estimates for the edible portion.
      per100g:{calories:143, protein:12.56, carbs:0.72, fat:9.51},
    };
    return {items:[{raw,nutrition:candidate(raw)}]};
  }

  async function checkedRecognition(request) {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const response = await request(attempt === 1);
        if (typeof response.question === 'string' && response.question.trim()) throw new NutritionError('Unerwartete Rückfrage.');
        return {...response, items:response.items.map(raw => ({raw, nutrition:candidate(raw)}))};
      } catch (error) {
        if (!(error instanceof NutritionError)) throw error;
      }
    }
    throw new NutritionError('Die KI konnte keine plausiblen Nährwerte ermitteln. Es wurde nichts gespeichert. Du kannst den Text ändern oder das Lebensmittel manuell erfassen.');
  }
  return {prompt, NutritionError, plausibleProfile, candidate, checkedRecognition, normalizeMealText, simpleEggs};
});

// Static deployment: data stays in the browser's IndexedDB.
window.browserStore = (() => {
'use strict';
const {prompt:nutritionPrompt, NutritionError, plausibleProfile, checkedRecognition, normalizeMealText, simpleEggs} = window.mahlzeitNutrition;
const defaults={calories:2000,protein:120,carbs:220,fat:70,breakfast:'04:00',lunch:'12:00',snack:'16:00',dinner:'18:00',late:'22:00',baseUrl:'https://api.nano-gpt.com/api/v1',model:'',theme:'light'};
const uid=()=>crypto.randomUUID();
function recordId(value) {
  if (!value) return uid();
  if (typeof value !== 'string' || !/^[a-zA-Z0-9_-]{1,100}$/.test(value)) throw Error('Ungültige ID in den Daten.');
  return value;
} const num=x=>{x=Number(x);if(!Number.isFinite(x)||x<0||x>100000)throw Error('Ungültiger Nährwert oder Menge.');return x};
function food(x){if(typeof x.name!=='string'||!x.name.trim())throw Error('Ein Lebensmittelname fehlt.');return {id:recordId(x.id),name:x.name.trim(),brand:String(x.brand||''),variant:String(x.variant||''),unit:String(x.unit||'Stück'),grams:x.grams?num(x.grams):0,calories:num(x.calories),protein:num(x.protein),carbs:num(x.carbs),fat:num(x.fat),source:x.source==='manual'?'manual':'estimated',aliases:String(x.aliases||'')}}
function entry(x){const f=food(x);const quantity=num(x.quantity);if(!quantity)throw Error('Die Menge muss größer als null sein.');if(!/^\d{4}-\d{2}-\d{2}$/.test(x.date)||!['breakfast','lunch','dinner','snack'].includes(x.meal))throw Error('Ungültiges Datum oder Mahlzeit.');return {...f,id:recordId(x.id),foodId:x.foodId||'',quantity,date:x.date,meal:x.meal,time:String(x.time||new Date().toTimeString().slice(0,5))}}
function normalize(value = '') {
  return String(value).toLowerCase().replace(/ß/g,'ss').normalize('NFD')
    .replace(/\p{M}/gu,'').replace(/[^a-z0-9]+/g,' ').trim();
}

function identity(item) {
  let name = normalize(item.name);
  let variant = normalize(item.variant).replace(/^(grosse|size) /,'');
  const egg = /^(?:(s|m|l|xl) (?:huhner)?eier?|(?:huhner)?eier?(?: (?:grosse )?(s|m|l|xl))?)$/.exec(name);
  if (egg) {
    name = 'ei';
    variant ||= egg[1] || egg[2] || '';
  }
  return {name, variant, brand:normalize(item.brand)};
}

function matchingFood(item, foods) {
  const wanted = identity(item);
  const candidates = foods.filter(profile => {
    const known = identity(profile);
    if (wanted.brand !== known.brand || wanted.variant !== known.variant) return false;
    return wanted.name === known.name || profile.aliases.split(',').some(alias => normalize(alias) === wanted.name);
  });
  const manual = candidates.filter(profile => profile.source === 'manual');
  const best = manual.length ? manual : candidates;
  return best.find(profile => profile.id === item.foodId) || (best.length === 1 ? best[0] : undefined);
}

function quantityForProfile(raw, profile) {
  const quantity = num(raw.quantity);
  const canonicalUnit = value => normalize(value)
    .replace(/^(stucke?|stk)$/,'stuck').replace(/^scheiben?$/,'scheibe')
    .replace(/^portion(?:en)?$/,'portion').replace(/^gramm$/,'g');
  const requested = canonicalUnit(raw.unit || 'Stück');
  const stored = canonicalUnit(profile.unit);
  if (requested === stored) return quantity;
  const grams = requested === 'g' ? 1 : num(raw.grams || 0);
  const profileGrams = stored === 'g' ? 1 : profile.grams;
  if (grams && profileGrams) return quantity * grams / profileGrams;
  throw Error('Die Menge passt nicht zur gespeicherten Einheit. Bitte gib die Menge in „' + profile.unit + '“ an.');
}

function relevantFoods(foods, text) {
  const words = new Set(normalize(text).split(' ').filter(word => word.length >= 3));
  return foods.filter(profile => plausibleProfile(profile) &&
    (normalize([profile.name,profile.brand,profile.aliases].join(' ')).split(' ').some(word => words.has(word)) ||
      (identity(profile).name === 'ei' && /\bei(?:er)?\b/.test(normalize(text)))));
}

async function ai(s,text,foods,retry=false){if(!s.apiKey||!s.model)throw Error('Bitte zuerst API-Schlüssel und Modell in den Einstellungen speichern.');const base=new URL(s.baseUrl);if(base.protocol!=='https:')throw Error('Die API-URL muss HTTPS verwenden.');const endpoint=s.baseUrl.replace(/\/$/,'')+'/chat/completions';const prompt = nutritionPrompt + (retry ? ' Nutze plausible Standardwerte. Antworte mit Einträgen ohne Rückfrage und prüfe die Basis pro 100 g.' : '') +
  ' Passende gespeicherte Lebensmittel: ' + JSON.stringify(relevantFoods(foods, text)).slice(0,12000);
const response=await fetch(endpoint,{method:'POST',redirect:'error',headers:{'Content-Type':'application/json','Authorization':'Bearer '+s.apiKey},body:JSON.stringify({model:s.model,messages:[{role:'system',content:prompt},{role:'user',content:text}],temperature:0.1,response_format:{type:'json_object'}}),signal:AbortSignal.timeout(60000)});if(!response.ok)throw Error('KI-Anbieter meldet HTTP '+response.status+'. Bitte Konfiguration prüfen.');const result=await response.json();let parsed;try{parsed=JSON.parse(result.choices[0].message.content)}catch{throw new NutritionError('Die KI hat kein gültiges JSON zurückgegeben.')}if(!Array.isArray(parsed.items)||parsed.items.length>50)throw new NutritionError('Ungültiges KI-Antwortformat.');return parsed}

const settingsFields = ['calories','protein','carbs','fat','breakfast','lunch','snack','dinner','late','baseUrl','model'];
let opening;

function openDatabase() {
  if (!opening) opening = new Promise((resolve, reject) => {
    const request = indexedDB.open('mahlzeit:' + new URL('.', location.href).pathname, 1);
    request.onupgradeneeded = () => request.result.createObjectStore('storage');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(new Error('Der lokale Speicher ist nicht verfügbar.'));
  });
  return opening;
}

// A read/write transaction keeps simultaneous tabs from replacing each other's changes.
async function useData(action, write = false) {
  const database = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = database.transaction('storage', write ? 'readwrite' : 'readonly');
    const storage = tx.objectStore('storage');
    const request = storage.get('journal');
    let result, failure;
    request.onsuccess = () => {
      const data = request.result || {settings:{...defaults}, foods:[], entries:[], captures:{}};
      try {
        result = action(data);
        if (write) storage.put(data, 'journal');
      } catch (error) {
        failure = error;
        tx.abort();
      }
    };
    tx.oncomplete = () => resolve(result);
    tx.onabort = () => reject(failure || tx.error || new Error('Daten konnten nicht gespeichert werden.'));
  });
}

async function protectKey(secret, baseUrl) {
  const key = await crypto.subtle.generateKey({name:'AES-GCM',length:256}, false, ['encrypt','decrypt']);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const cipher = await crypto.subtle.encrypt({name:'AES-GCM',iv}, key, new TextEncoder().encode(secret));
  return {key,iv,cipher,baseUrl};
}

async function providerSettings(data) {
  const secret = data.secret;
  const settings = data.settings;
  if (!secret || secret.baseUrl !== settings.baseUrl) throw Error('Bitte gib in den Einstellungen einen API-Schlüssel für diesen Anbieter ein.');
  const raw = await crypto.subtle.decrypt({name:'AES-GCM',iv:secret.iv},secret.key,secret.cipher);
  return {...settings,apiKey:new TextDecoder().decode(raw)};
}

function validatedSettings(body, prior) {
  const result = {...prior};
  for (const field of settingsFields) {
    if (Object.hasOwn(body, field)) result[field] = body[field];
  }
  for (const field of settingsFields.slice(0,4)) result[field] = num(result[field]);
  const times = settingsFields.slice(4,9).map(field => result[field]);
  if (!times.every((time,i) => /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time) && (!i || time > times[i-1]))) {
    throw Error('Bitte gib die Mahlzeitenzeiten in aufsteigender Reihenfolge ein.');
  }
  const base = new URL(String(result.baseUrl).trim());
  if (base.protocol !== 'https:' || base.username || base.password || base.search || base.hash) {
    throw Error('Die API-Base-URL muss eine HTTPS-Adresse ohne Zugangsdaten sein.');
  }
  result.baseUrl = base.href.replace(/\/$/,'');
  result.model = String(result.model || '').trim();
  return result;
}

function upsert(list, value) {
  const position = list.findIndex(item => item.id === value.id);
  if (position === -1) list.push(value);
  else list[position] = value;
  return value;
}

function receipt(data, requestId) {
  const ids = data.captures[requestId];
  const entries = data.entries.filter(item => ids.includes(item.id));
  return {requestId,count:entries.length,entries};
}

async function recognize(body) {
  const requestId = body.requestId;
  if (!/^[0-9a-f-]{36}$/i.test(requestId) || typeof body.text !== 'string' || !body.text.trim()) throw Error('Eingabe fehlt.');
  const current = await useData(data => data);
  if (Object.hasOwn(current.captures,requestId)) return receipt(current,requestId);
  let result;
  try {
    result = simpleEggs(body.text);
    if (!result) {
      const settings = await providerSettings(current);
      result = await checkedRecognition(retry => ai(settings,normalizeMealText(body.text),current.foods,retry));
    }
  } catch (error) {
    if (error instanceof TypeError) throw Error('KI-Verbindung fehlgeschlagen. Prüfe das Internet und ob dein Anbieter Anfragen aus dem Browser erlaubt.');
    throw error;
  }
  if (!result.items.length) return {count:0,entries:[]};
  return useData(data => {
    if (Object.hasOwn(data.captures,requestId)) return receipt(data,requestId);
    data.captures[requestId] = result.items.map(({raw,nutrition}) => {
      const proposed = food(nutrition);
      const lookup = {...proposed,foodId:raw.foodId};
      const usable = matchingFood(lookup,data.foods.filter(plausibleProfile));
      const outdated = usable ? undefined : matchingFood(lookup,data.foods);
      const profile = usable || upsert(data.foods,{...proposed,id:outdated?.id || proposed.id,aliases:outdated?.aliases || ''});
      const saved = entry({...profile,id:uid(),foodId:profile.id,
        quantity:quantityForProfile({...nutrition,quantity:raw.quantity},profile),date:body.date,time:body.time,
        meal:['breakfast','lunch','dinner','snack'].includes(raw.meal) ? raw.meal : body.meal});
      upsert(data.entries,saved);
      return saved.id;
    });
    return receipt(data,requestId);
  },true);
}

return async function request(url, method = 'GET', body = {}) {
  const [route,query] = url.split('?');
  const id = new URLSearchParams(query).get('id');
  if (route === 'state' || route === 'export') return useData(data => {
    const result = {settings:data.settings,foods:data.foods,entries:data.entries};
    return route === 'export' ? {...result,version:1} : {...result,hasKey:data.secret?.baseUrl === data.settings.baseUrl};
  });
  if (route === 'settings') {
    const prior = await useData(data => data.settings);
    const settings = validatedSettings(body,prior);
    const secret = body.apiKey?.trim() ? await protectKey(body.apiKey.trim(),settings.baseUrl) : undefined;
    return useData(data => {
      data.settings = settings;
      if (secret) data.secret = secret;
      return {ok:true};
    },true);
  }
  if (route === 'test') {
    const current = await useData(data => data);
    await ai(await providerSettings(current),'Antworte mit leerer items-Liste.',[]);
    return {ok:true};
  }
  if (route === 'recognize') return recognize(body);
  return useData(data => {
    if (route === 'recognize/undo') {
      if (!Object.hasOwn(data.captures,body.requestId)) throw Error('Diese Erfassung wurde nicht gefunden.');
      const ids = data.captures[body.requestId];
      data.entries = data.entries.filter(item => !ids.includes(item.id));
      data.captures[body.requestId] = [];
    } else if (route === 'foods') {
      if (method === 'DELETE') data.foods = data.foods.filter(item => item.id !== id);
      else return upsert(data.foods,food({...body,source:'manual'}));
    } else if (route === 'entries') {
      if (method === 'DELETE') data.entries = data.entries.filter(item => item.id !== id);
      else {
        const updated = entry(body);
        if (body.saveFood === true) {
          const prior = data.foods.find(item => item.id === updated.foodId) || matchingFood(updated,data.foods);
          const profile = upsert(data.foods,food({...updated,id:prior?.id || uid(),aliases:prior?.aliases || updated.aliases,source:'manual'}));
          updated.foodId = profile.id;
          updated.source = 'manual';
        }
        return upsert(data.entries,updated);
      }
    } else if (route === 'import') {
      if (body.version !== 1 || !Array.isArray(body.foods) || !Array.isArray(body.entries)) throw Error('Ungültige Sicherungsdatei.');
      data.settings = validatedSettings(body.settings || {},data.settings);
      data.foods = body.foods.map(food);
      data.entries = body.entries.map(entry);
      data.captures = {};
    } else throw Error('Funktion nicht gefunden.');
    return {ok:true};
  },true);
};
})();

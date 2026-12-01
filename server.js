const {prompt:nutritionPrompt, NutritionError, plausibleProfile, checkedRecognition, normalizeMealText, simpleEggs} = require('./nutrition.js');
const http=require('node:http'), fs=require('node:fs'), path=require('node:path'), crypto=require('node:crypto');
const {DatabaseSync}=require('node:sqlite');
const root=__dirname, db=new DatabaseSync(path.join(root,'data.sqlite')); db.exec(`PRAGMA journal_mode=WAL; CREATE TABLE IF NOT EXISTS foods(id TEXT PRIMARY KEY, data TEXT NOT NULL); CREATE TABLE IF NOT EXISTS entries(id TEXT PRIMARY KEY, date TEXT NOT NULL, data TEXT NOT NULL); CREATE TABLE IF NOT EXISTS settings(id INTEGER PRIMARY KEY CHECK(id=1), data TEXT NOT NULL); CREATE TABLE IF NOT EXISTS requests(id TEXT PRIMARY KEY); CREATE TABLE IF NOT EXISTS capture_entries(request_id TEXT NOT NULL, entry_id TEXT NOT NULL, PRIMARY KEY(request_id, entry_id));`);
const defaults={calories:2000,protein:120,carbs:220,fat:70,breakfast:'04:00',lunch:'12:00',snack:'16:00',dinner:'18:00',late:'22:00',baseUrl:'https://nano-gpt.com/api/v1',model:'',theme:'light'};
const keyPath=path.join(root,'.secret-key'); if(!fs.existsSync(keyPath))fs.writeFileSync(keyPath,crypto.randomBytes(32),{mode:0o600}); const key=fs.readFileSync(keyPath);
function encrypt(s){const iv=crypto.randomBytes(12), c=crypto.createCipheriv('aes-256-gcm',key,iv), b=Buffer.concat([c.update(s,'utf8'),c.final()]);return Buffer.concat([iv,c.getAuthTag(),b]).toString('base64')}
function decrypt(s){if(!s)return '';const b=Buffer.from(s,'base64'),d=crypto.createDecipheriv('aes-256-gcm',key,b.subarray(0,12));d.setAuthTag(b.subarray(12,28));return Buffer.concat([d.update(b.subarray(28)),d.final()]).toString()}
const getSettings=()=>({...defaults,...JSON.parse(db.prepare('SELECT data FROM settings WHERE id=1').get()?.data||'{}')});
const all=(table)=>db.prepare(`SELECT data FROM ${table}`).all().map(x=>JSON.parse(x.data));
const uid=()=>crypto.randomUUID(); const num=x=>{x=Number(x);if(!Number.isFinite(x)||x<0||x>100000)throw Error('Ungültiger Nährwert oder Menge.');return x};
function food(x){if(typeof x.name!=='string'||!x.name.trim())throw Error('Ein Lebensmittelname fehlt.');return {id:x.id||uid(),name:x.name.trim(),brand:String(x.brand||''),variant:String(x.variant||''),unit:String(x.unit||'Stück'),grams:x.grams?num(x.grams):0,calories:num(x.calories),protein:num(x.protein),carbs:num(x.carbs),fat:num(x.fat),source:x.source==='manual'?'manual':'estimated',aliases:String(x.aliases||'')}}
function saveFood(x){x=food(x);db.prepare('INSERT OR REPLACE INTO foods VALUES (?,?)').run(x.id,JSON.stringify(x));return x}
function entry(x){const f=food(x);const quantity=num(x.quantity);if(!quantity)throw Error('Die Menge muss größer als null sein.');if(!/^\d{4}-\d{2}-\d{2}$/.test(x.date)||!['breakfast','lunch','dinner','snack'].includes(x.meal))throw Error('Ungültiges Datum oder Mahlzeit.');return {...f,id:x.id||uid(),foodId:x.foodId||'',quantity,date:x.date,meal:x.meal,time:String(x.time||new Date().toTimeString().slice(0,5))}}
function saveEntry(x){x=entry(x);db.prepare('INSERT OR REPLACE INTO entries VALUES (?,?,?)').run(x.id,x.date,JSON.stringify(x));return x}
function transaction(action) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = action();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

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

const hasRequest = id => Boolean(db.prepare('SELECT id FROM requests WHERE id=?').get(id));
function captureResult(requestId) {
  const entries = db.prepare(`SELECT entries.data FROM capture_entries JOIN entries
    ON entries.id = capture_entries.entry_id WHERE capture_entries.request_id = ? ORDER BY capture_entries.rowid`)
    .all(requestId).map(row => JSON.parse(row.data));
  return {requestId, count:entries.length, entries};
}

function json(res,status,data){res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});res.end(JSON.stringify(data))}
async function read(req){let s='';for await(const c of req){s+=c;if(s.length>2e6)throw Error('Anfrage zu groß.')}return JSON.parse(s||'{}')}
function relevantFoods(foods, text) {
  const words = new Set(normalize(text).split(' ').filter(word => word.length >= 3));
  return foods.filter(profile => plausibleProfile(profile) &&
    (normalize([profile.name,profile.brand,profile.aliases].join(' ')).split(' ').some(word => words.has(word)) ||
      (identity(profile).name === 'ei' && /\bei(?:er)?\b/.test(normalize(text)))));
}

async function ai(s,text,foods,retry=false){if(!s.apiKey||!s.model)throw Error('Bitte zuerst API-Schlüssel und Modell in den Einstellungen speichern.');const base=new URL(s.baseUrl);if(base.protocol!=='https:')throw Error('Die API-URL muss HTTPS verwenden.');const endpoint=s.baseUrl.replace(/\/$/,'')+'/chat/completions';const prompt = nutritionPrompt + (retry ? ' Nutze plausible Standardwerte. Antworte mit Einträgen ohne Rückfrage und prüfe die Basis pro 100 g.' : '') +
  ' Passende gespeicherte Lebensmittel: ' + JSON.stringify(relevantFoods(foods, text)).slice(0,12000);
const response=await fetch(endpoint,{method:'POST',headers:{'Content-Type':'application/json','Authorization':'Bearer '+decrypt(s.apiKey)},body:JSON.stringify({model:s.model,messages:[{role:'system',content:prompt},{role:'user',content:text}],temperature:0.1,response_format:{type:'json_object'}}),signal:AbortSignal.timeout(60000)});if(!response.ok)throw Error('KI-Anbieter meldet HTTP '+response.status+'. Bitte Konfiguration prüfen.');const result=await response.json();let parsed;try{parsed=JSON.parse(result.choices[0].message.content)}catch{throw new NutritionError('Die KI hat kein gültiges JSON zurückgegeben.')}if(!Array.isArray(parsed.items)||parsed.items.length>50)throw new NutritionError('Ungültiges KI-Antwortformat.');return parsed}
const server=http.createServer(async(req,res)=>{try{const u=new URL(req.url,'http://localhost');if(!u.pathname.startsWith('/api/')){let p=u.pathname==='/'?'index.html':u.pathname.slice(1);if(!['index.html','app.js','browser-store.js','nutrition.js','style.css','manifest.json','sw.js','icon.svg','apple-touch-icon.png'].includes(p))return json(res,404,{error:'Nicht gefunden'});res.writeHead(200,{'Content-Type':p.endsWith('.html')?'text/html; charset=utf-8':p.endsWith('.css')?'text/css; charset=utf-8':p.endsWith('.png')?'image/png':p.endsWith('.svg')?'image/svg+xml':p.endsWith('.json')?'application/json':'application/javascript; charset=utf-8','X-Content-Type-Options':'nosniff'});return fs.createReadStream(path.join(root,p)).pipe(res)}
if(req.headers.origin && new URL(req.headers.origin).host!==req.headers.host)throw Error('Ungültiger Ursprung.');const body=req.method==='GET'?{}:await read(req), id=u.searchParams.get('id');
if(u.pathname==='/api/state'&&req.method==='GET'){let s=getSettings();delete s.apiKey;return json(res,200,{settings:s,hasKey:!!getSettings().apiKey,foods:all('foods'),entries:all('entries')})}
if(u.pathname==='/api/settings'&&req.method==='POST'){let s=getSettings();for(const k of ['calories','protein','carbs','fat'])s[k]=num(body[k]);for(const k of ['breakfast','lunch','snack','dinner','late']){if(!/^\d\d:\d\d$/.test(body[k]))throw Error('Ungültige Uhrzeit.');s[k]=body[k]}if(![s.breakfast,s.lunch,s.snack,s.dinner,s.late].every((v,i,a)=>i===0||v>a[i-1]))throw Error('Mahlzeitenzeiten müssen aufsteigend sein.');s.baseUrl=String(body.baseUrl||'');s.model=String(body.model||'');s.theme=body.theme==='dark'?'dark':'light';if(body.apiKey)s.apiKey=encrypt(String(body.apiKey));db.prepare('INSERT OR REPLACE INTO settings VALUES (1,?)').run(JSON.stringify(s));return json(res,200,{ok:true})}
if(u.pathname==='/api/test'&&req.method==='POST'){const v=await ai(getSettings(),'Antworte mit leerer items-Liste.',[]);return json(res,200,{ok:true})}
if(u.pathname==='/api/foods'&&req.method==='POST')return json(res,200,saveFood({...body,source:'manual'}));
if(u.pathname==='/api/foods'&&req.method==='DELETE'){db.prepare('DELETE FROM foods WHERE id=?').run(id);return json(res,200,{ok:true})}
if(u.pathname==='/api/entries'&&req.method==='POST'){
  const updated = entry(body);
  const saved = transaction(() => {
    if (body.saveFood === true) {
      const current = all('foods').find(candidate => candidate.id === updated.foodId);
      const matching = matchingFood(updated, all('foods'));
      const target = current || matching;
      const profile = saveFood({
        ...updated, id: target?.id || uid(), aliases: target?.aliases || updated.aliases,
        source: 'manual',
      });
      updated.foodId = profile.id;
      updated.source = 'manual';
    }
    return saveEntry(updated);
  });
  return json(res,200,saved);
}
if(u.pathname==='/api/entries'&&req.method==='DELETE'){db.prepare('DELETE FROM entries WHERE id=?').run(id);return json(res,200,{ok:true})}
if(u.pathname==='/api/recognize'&&req.method==='POST'){
  if (typeof body.requestId !== 'string' || !body.requestId || typeof body.text !== 'string' || !body.text.trim()) throw Error('Eingabe fehlt.');
  const requestId = body.requestId;
  if (hasRequest(requestId)) return json(res,200,captureResult(requestId));
  const settings = getSettings(), known = all('foods');
  const result = simpleEggs(body.text) || await checkedRecognition(retry => ai(settings,normalizeMealText(body.text),known,retry));
  if (hasRequest(requestId)) return json(res,200,captureResult(requestId));
  if (!result.items.length) return json(res,200,{count:0,entries:[]});

  transaction(() => {
    const foods = all('foods');
    for (const {raw,nutrition} of result.items) {
      const proposed = food(nutrition);
      const lookup = {...proposed,foodId:raw.foodId};
      const usable = matchingFood(lookup,foods.filter(plausibleProfile));
      const outdated = usable ? undefined : matchingFood(lookup,foods);
      const profile = usable || saveFood({...proposed,id:outdated?.id || proposed.id,aliases:outdated?.aliases || ''});
      if (!usable) {
        const index = foods.findIndex(item => item.id === profile.id);
        if (index < 0) foods.push(profile);
        else foods[index] = profile;
      }
      const quantity = quantityForProfile({...nutrition,quantity:raw.quantity}, profile);
      const saved = saveEntry({
        ...profile, id:uid(), foodId:profile.id, quantity, date:body.date, time:body.time,
        meal:['breakfast','lunch','dinner','snack'].includes(raw.meal)?raw.meal:body.meal,
      });
      db.prepare('INSERT INTO capture_entries VALUES (?,?)').run(requestId,saved.id);
    }
    db.prepare('INSERT INTO requests VALUES (?)').run(requestId);
  });
  return json(res,200,captureResult(requestId));
}
if(u.pathname==='/api/recognize/undo'&&req.method==='POST'){
  if (typeof body.requestId !== 'string' || !hasRequest(body.requestId)) throw Error('Diese Erfassung wurde nicht gefunden.');
  transaction(() => {
    db.prepare('DELETE FROM entries WHERE id IN (SELECT entry_id FROM capture_entries WHERE request_id=?)').run(body.requestId);
    db.prepare('DELETE FROM capture_entries WHERE request_id=?').run(body.requestId);
  });
  return json(res,200,{ok:true});
}
if(u.pathname==='/api/export'&&req.method==='GET'){let s=getSettings();delete s.apiKey;return json(res,200,{version:1,settings:s,foods:all('foods'),entries:all('entries')})}
if(u.pathname==='/api/import'&&req.method==='POST'){if(body.version!==1||!Array.isArray(body.foods)||!Array.isArray(body.entries))throw Error('Ungültige Sicherungsdatei.');const foods=body.foods.map(food),entries=body.entries.map(entry);db.exec('BEGIN');try{db.exec('DELETE FROM foods; DELETE FROM entries; DELETE FROM capture_entries;');foods.forEach(saveFood);entries.forEach(saveEntry);let s={...getSettings(),...body.settings,apiKey:getSettings().apiKey};db.prepare('INSERT OR REPLACE INTO settings VALUES (1,?)').run(JSON.stringify(s));db.exec('COMMIT')}catch(e){db.exec('ROLLBACK');throw e}return json(res,200,{ok:true})}
return json(res,404,{error:'Nicht gefunden'});
}catch(e){json(res,400,{error:e.message||'Ein Fehler ist aufgetreten.'})}});server.listen(Number(process.env.MAHLZEIT_PORT || 3000),'127.0.0.1',()=>console.log('Ernährungs-App läuft auf http://localhost:'+server.address().port));

let state={},page='today',date=localDate();const $=s=>document.querySelector(s),esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));function localDate(d=new Date()){return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`}const meals={breakfast:['Frühstück','☀️'],lunch:['Mittagessen','🥗'],dinner:['Abendessen','🌙'],snack:['Snacks','🍎']};function toast(s){let x=$('#toast');x.textContent=s;x.style.display='block';setTimeout(()=>x.style.display='none',4500)}const browserMode = location.hostname.endsWith('.github.io') || new URLSearchParams(location.search).has('static');
async function api(url,method='GET',data){if(browserMode)return window.browserStore(url,method,data);let r=await fetch('/api/'+url,{method,headers:{'Content-Type':'application/json'},body:method==='GET'?undefined:JSON.stringify(data||{})});let x=await r.json();if(!r.ok)throw Error(x.error);return x}async function refresh(){state=await api('state');render()}function fmt(n){return Math.round(n*10)/10}function mealNow(){let t=new Date().toTimeString().slice(0,5),s=state.settings;return t>=s.late||t<s.breakfast?'snack':t<s.lunch?'breakfast':t<s.snack?'lunch':t<s.dinner?'snack':'dinner'}function nav(p){page=p;render();$('main').scrollTop=0;window.scrollTo(0,0)}document.querySelectorAll('[data-page]').forEach(x=>x.onclick=()=>{if(state.settings)nav(x.dataset.page)});function render(){document.querySelectorAll('[data-page]').forEach(x=>{const active=x.dataset.page===page;x.classList.toggle('active',active);if(active)x.setAttribute('aria-current','page');else x.removeAttribute('aria-current')});$('#title').textContent=page==='today'?'Tagebuch':page==='foods'?'Lebensmittel':'Einstellungen';if(page==='today')renderToday();if(page==='foods')renderFoods();if(page==='settings')renderSettings()}

const mealArt = {
  breakfast: ['☀︎', '#3e3326', '#ffcb83'],
  lunch: ['◉', '#303c2d', '#c4e3a9'],
  dinner: ['☾', '#2f2c42', '#c1b6ff'],
  snack: ['◇', '#3e2b33', '#f4a8ba'],
};
const displayNumber = new Intl.NumberFormat('de-DE', {maximumFractionDigits: 1});
const formatValue = value => displayNumber.format(value);
const progress = (value, goal) => goal > 0 ? Math.min(100, value / goal * 100) : 0;
let captureDraft = '';
let recognizing = false;
let lastCapture;
const mealExpansion = new Map();

function renderToday() {
  const entries = state.entries.filter(entry => entry.date === date);
  const totals = {calories: 0, protein: 0, carbs: 0, fat: 0};
  for (const entry of entries) {
    for (const key of Object.keys(totals)) totals[key] += entry[key] * entry.quantity;
  }
  const goals = state.settings;
  const isToday = date === localDate();
  const day = new Date(date + 'T12:00:00').toLocaleDateString('de-DE', {weekday:'short', day:'numeric', month:'long'});
  const macros = [
    ['protein', 'Protein', '#b6a4ff'],
    ['carbs', 'Kohlenhydrate', '#ffbe82'],
    ['fat', 'Fett', '#83d7ca'],
  ];
  $('#content').innerHTML = `
    <div class="topline">
      <div class="date-nav" aria-label="Datum">
        <button class="iconbtn" id="prev" aria-label="Vorheriger Tag">‹</button>
        ${isToday
          ? `<span class="date">Heute, ${esc(day.replace(/^.*?, /, ''))}</span>`
          : `<button type="button" class="date date-reset" id="today" aria-label="Zu heute wechseln">${esc(day)} <span aria-hidden="true">· Heute</span></button>`}
        <button class="iconbtn" id="next" aria-label="Nächster Tag">›</button>
      </div>
    </div>
    <section class="card overview" aria-labelledby="balance-title">
      <div class="card-head"><h2 id="balance-title">Tagesbilanz</h2><span class="goal-label">Ziel ${formatValue(goals.calories)} kcal</span></div>
      <div class="cal-body">
        <div class="ring" style="--pct:${progress(totals.calories, goals.calories)}%">
          <div class="ring-inner"><strong>${formatValue(totals.calories)}</strong><small>kcal gegessen</small></div>
        </div>
        <div class="numbers">
          <div><strong>${formatValue(Math.abs(goals.calories - totals.calories))}</strong><small>${totals.calories > goals.calories ? 'kcal über dem Ziel' : 'kcal verbleibend'}</small></div>
        </div>
      </div>
      <div class="macros">
        ${macros.map(([key, label, color]) => `<div class="macro">
          <div class="macro-label"><strong>${label}</strong><span>${formatValue(totals[key])} / ${formatValue(goals[key])} g</span></div>
          <div class="bar" aria-hidden="true"><span style="--c:${color};width:${progress(totals[key], goals[key])}%"></span></div>
        </div>`).join('')}
      </div>
    </section>
    <section class="card capture" aria-labelledby="capture-title">
      <div class="capture-head"><span class="capture-icon" aria-hidden="true">✦</span><h2 id="capture-title">Mit KI erfassen</h2></div>
      <form class="capture-input">
        <input id="description" placeholder="z. B. Zwei Eier" aria-label="Mahlzeit beschreiben" value="${esc(captureDraft)}" required>
        <button type="button" class="mic" id="mic" aria-label="Spracheingabe"><span class="mic-icon" aria-hidden="true"></span></button>
        <button class="primary" id="recognize" ${recognizing ? 'disabled' : ''}>${recognizing ? 'Erfasse …' : 'Erfassen'}</button>
      </form>
      <p class="form-status" role="status"></p>
      ${renderCaptureReceipt(entries)}
    </section>
    <div class="section-title"><h2>Mahlzeiten</h2><span class="muted">${entries.length} ${entries.length === 1 ? 'Eintrag' : 'Einträge'}</span></div>
    <div class="meals">${Object.entries(meals).map(([key, [name]]) => renderMeal(key, name, entries)).join('')}</div>`;

  $('#prev').onclick = () => shift(-1);
  $('#next').onclick = () => shift(1);
  if (!isToday) {
    $('#today').onclick = () => {
      date = localDate();
      renderToday();
      $('#prev').focus();
    };
  }
  $('.capture-input').onsubmit = event => { event.preventDefault(); recognize(); };
  $('#description').oninput = event => { captureDraft = event.target.value; };
  $('#mic').onclick = voice;
  for (const edit of document.querySelectorAll('[data-capture-edit]')) {
    edit.onclick = () => openEntry(edit.dataset.captureEdit);
  }
  const undo = $('#undo-capture');
  if (undo) undo.onclick = undoCapture;
  const displayedDay = date;
  for (const toggle of document.querySelectorAll('[data-meal-toggle]')) {
    toggle.onclick = () => {
      const expanded = toggle.getAttribute('aria-expanded') === 'true';
      mealExpansion.set(displayedDay + ':' + toggle.dataset.mealToggle, !expanded);
      toggle.setAttribute('aria-expanded', String(!expanded));
      document.getElementById(toggle.getAttribute('aria-controls')).hidden = expanded;
    };
  }
  for (const add of document.querySelectorAll('[data-add-meal]')) {
    add.onclick = () => openEntry(null, add.dataset.addMeal);
  }
  for (const item of document.querySelectorAll('[data-edit-entry]')) {
    item.onclick = () => openEntry(item.dataset.editEntry);
  }
}

function renderCaptureReceipt(entries) {
  if (!lastCapture || lastCapture.date !== date) return '';
  const captured = entries.filter(entry => lastCapture.ids.includes(entry.id));
  if (!captured.length) return '';
  const groups = Object.entries(meals).map(([key, [name]]) => {
    const group = captured.filter(entry => entry.meal === key);
    if (!group.length) return '';
    return `<div class="receipt-meal">
      <strong>${name}</strong>
      ${group.map(entry => `<div class="receipt-entry">
        <span>${esc([entry.name, entry.variant].filter(Boolean).join(' · '))}<small>${esc(entryQuantity(entry))}</small></span>
        <button type="button" class="textbtn" data-capture-edit="${esc(entry.id)}">Bearbeiten</button>
      </div>`).join('')}
    </div>`;
  }).join('');
  return `<section class="capture-receipt" aria-label="Letzte KI-Erfassung">
    <div class="receipt-heading"><h3>${captured.length === 1 ? '1 Eintrag hinzugefügt' : captured.length + ' Einträge hinzugefügt'}</h3>
      <button type="button" class="textbtn" id="undo-capture">Rückgängig</button>
    </div>
    ${groups}
  </section>`;
}

async function undoCapture() {
  const capture = lastCapture;
  const button = $('#undo-capture');
  button.disabled = true;
  try {
    await api('recognize/undo', 'POST', {requestId:capture.requestId});
    if (lastCapture === capture) lastCapture = undefined;
    await refresh();
    toast('KI-Erfassung rückgängig gemacht.');
  } catch (error) {
    toast(error.message);
  } finally {
    button.disabled = false;
  }
}

function renderMeal(key, name, entries) {
  const [icon, tint, color] = mealArt[key];
  const items = entries.filter(entry => entry.meal === key);
  const calories = items.reduce((sum, entry) => sum + entry.calories * entry.quantity, 0);
  const expanded = mealExpansion.get(date + ':' + key) ?? items.length > 0;
  const count = items.length + (items.length === 1 ? ' Eintrag' : ' Einträge');
  return `<section class="meal" aria-label="${name}">
    <div class="meal-head">
      <button type="button" class="meal-toggle" data-meal-toggle="${key}" aria-expanded="${expanded}" aria-controls="meal-${key}">
        <span class="meal-emoji" style="--tint:${tint};--meal-color:${color}" aria-hidden="true">${icon}</span>
        <span class="meal-title"><strong>${name}</strong><small>${items.length ? count + ' · ' + formatValue(calories) + ' kcal' : 'Keine Einträge'}</small></span>
        <span class="chevron" aria-hidden="true"></span>
      </button>
      <button type="button" class="add" data-add-meal="${key}" aria-label="${name} hinzufügen">+</button>
    </div>
    <div id="meal-${key}" ${expanded ? '' : 'hidden'}>
      ${items.length ? items.map(renderEntry).join('') : '<p class="empty">Noch nichts eingetragen.</p>'}
    </div>
  </section>`;
}

function entryQuantity(entry) {
  const plurals = {Scheibe: 'Scheiben', Portion: 'Portionen', Esslöffel: 'Esslöffel', Teelöffel: 'Teelöffel'};
  const unit = entry.quantity !== 1 && Object.hasOwn(plurals, entry.unit) ? plurals[entry.unit] : entry.unit;
  return formatValue(entry.quantity) + ' ' + unit;
}

function renderEntry(entry) {
  const variant = entry.variant?.trim().toLowerCase() === entry.unit.trim().toLowerCase() ? '' : entry.variant;
  const title = [entry.name, entry.brand, variant].filter(Boolean).join(' · ');
  const metadata = [entryQuantity(entry)];
  const isGrams = /^(g|gramm)$/i.test(entry.unit.trim());
  if (entry.grams > 0 && !isGrams) metadata.push('je ' + formatValue(entry.grams) + ' g');
  const total = nutrient => formatValue(entry[nutrient] * entry.quantity);
  return `<button type="button" class="item" data-edit-entry="${esc(entry.id)}" aria-description="Zum Bearbeiten öffnen">
    <strong class="item-name">${esc(title)}</strong>
    <strong class="item-kcal">${total('calories')} kcal</strong>
    <span class="item-meta">${esc(metadata.join(' · '))}</span>
    <span class="item-macros" title="Protein, Kohlenhydrate und Fett">
      <span><b>Protein</b> ${total('protein')} g</span>
      <span><b><abbr title="Kohlenhydrate">KH</abbr></b> ${total('carbs')} g</span>
      <span><b>Fett</b> ${total('fat')} g</span>
    </span>
  </button>`;
}

function shift(offset) {
  const selected = new Date(date + 'T12:00:00');
  selected.setDate(selected.getDate() + offset);
  date = localDate(selected);
  renderToday();
}

async function recognize() {
  const text = captureDraft.trim();
  if (!text || recognizing) return;
  recognizing = true;
  const button = $('#recognize');
  button.disabled = true;
  button.textContent = 'Erfasse …';
  const status = $('.form-status');
  const captureDate = date;
  status.textContent = '';
  try {
    const result = await api('recognize', 'POST', {
      text, date:captureDate, time: new Date().toTimeString().slice(0, 5),
      meal: mealNow(), requestId: crypto.randomUUID(),
    });
    if (result.question) {
      if ($('.form-status')) $('.form-status').textContent = result.question;
      return;
    }
    if (!result.count) {
      if ($('.form-status')) $('.form-status').textContent = 'Keine Lebensmittel gefunden.';
      return;
    }
    lastCapture = {requestId:result.requestId, date:captureDate, ids:result.entries.map(entry => entry.id)};
    if (captureDraft.trim() === text) captureDraft = '';
    recognizing = false;
    await refresh();
    toast(`${result.count || 0} Lebensmittel hinzugefügt.`);
  } catch (error) {
    if ($('.form-status')) $('.form-status').textContent = error.message;
    else toast(error.message);
  } finally {
    recognizing = false;
    const activeButton = $('#recognize');
    if (activeButton) {
      activeButton.disabled = false;
      activeButton.textContent = 'Erfassen';
    }
  }
}

function voice() {
  const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!Recognition) {
    toast('Spracheingabe ist hier nicht verfügbar. Verwende das Mikrofon deiner iPhone-Tastatur.');
    return;
  }
  const recognition = new Recognition();
  recognition.lang = 'de-DE';
  recognition.onresult = event => {
    captureDraft = event.results[0][0].transcript;
    const input = $('#description');
    if (input) input.value = captureDraft;
  };
  recognition.onerror = () => toast('Spracheingabe nicht verfügbar.');
  try {
    recognition.start();
    toast('Ich höre zu …');
  } catch {
    toast('Spracheingabe nicht verfügbar.');
  }
}
function renderFoods(){ $('#content').innerHTML=`<div class="toolbar"><input id="search" placeholder="Lebensmittel suchen …" aria-label="Lebensmittel suchen"><button class="primary" onclick="openFood()">+ Neu</button></div><div class="card" id="food-list"></div>`;$('#search').oninput=drawFoods;drawFoods()}function drawFoods(){let q=$('#search').value.toLowerCase(),list=state.foods.filter(f=>`${f.name} ${f.brand} ${f.variant} ${f.aliases}`.toLowerCase().includes(q));$('#food-list').innerHTML=list.length?list.map(f=>`<div class="food-row"><div><strong>${esc(f.name)} ${esc(f.variant)}</strong><small>${esc(f.brand)} · ${fmt(f.calories)} kcal / ${esc(f.unit)} · ${f.source==='manual'?'Manuell bestätigt':'Geschätzt'}</small></div><button class="textbtn" onclick="addFood('${f.id}')">+ Tagebuch</button><button class="textbtn" onclick="openFood('${f.id}')">Bearbeiten</button></div>`).join(''):'<p class="empty">Noch keine Lebensmittel gefunden.</p>'}function fields(x,forEntry=false){return `<div class="form-grid">${[['name','Lebensmittel','text'],['brand','Marke','text'],['variant','Variante / Größe','text'],['unit','Einheit (Nährwerte pro Einheit)','text'],['grams','Gramm pro Einheit','number'],['calories','Kalorien pro Einheit','number'],['protein','Protein pro Einheit (g)','number'],['carbs','Kohlenhydrate pro Einheit (g)','number'],['fat','Fett pro Einheit (g)','number'],...(!forEntry?[['aliases','Synonyme (kommagetrennt)','text']]:[['quantity','Menge','number'],['date','Datum','date'],['time','Uhrzeit','time']])].map(([k,label,type])=>`<label class="field">${label}<input name="${k}" type="${type}" ${type==='number'?'min="0" step="any"':''} value="${esc(x[k]??(type==='number'?0:''))}" ${k==='name'?'required':''}></label>`).join('')}${forEntry?`<label class="field">Mahlzeit<select name="meal">${Object.entries(meals).map(([k,v])=>`<option value="${k}" ${x.meal===k?'selected':''}>${v[0]}</option>`).join('')}</select></label>`:''}</div>`}function modal(html){$('#modal-content').innerHTML=html;$('#modal').showModal()}function closeModal(){$('#modal').close()}function formValues(form){return Object.fromEntries(new FormData(form).entries())}
function openFood(id){let x=state.foods.find(f=>f.id===id)||{unit:'Stück'};modal(`<div class="modal-title"><h2>Lebensmittel ${id?'bearbeiten':'erstellen'}</h2><button onclick="closeModal()">×</button></div><form id="editform">${fields(x)}<div class="actions"><button class="primary">Speichern</button>${id?'<button type="button" class="secondary" id="delete">Löschen</button>':''}</div></form>`);$('#editform').onsubmit=async e=>{e.preventDefault();try{await api('foods','POST',{...x,...formValues(e.target)});closeModal();await refresh();toast('Lebensmittel gespeichert.')}catch(err){toast(err.message)}};if(id)$('#delete').onclick=async()=>{if(confirm('Lebensmittel wirklich löschen? Tagebucheinträge bleiben erhalten.')){await api('foods?id='+id,'DELETE');closeModal();refresh()}}}
function openEntry(id, meal) {
  const existing = state.entries.find(item => item.id === id);
  if (id && !existing) return;
  const current = existing || {
    unit:'Stück', quantity:1, date, time:new Date().toTimeString().slice(0,5),
    meal:meal || mealNow(), source:'manual',
  };
  modal(`<div class="modal-title"><h2>Eintrag ${id ? 'bearbeiten' : 'hinzufügen'}</h2><button type="button" aria-label="Schließen" onclick="closeModal()">×</button></div>
    <form id="editform">${fields(current,true)}
      <div class="entry-save-options">
        <button class="primary" type="submit" value="entry">${id ? 'Nur diesen Eintrag ändern' : 'Nur im Tagebuch speichern'}</button>
        <button class="secondary" type="submit" value="profile">Auch für künftige Einträge speichern</button>
        <small class="muted">Die zweite Option merkt sich die Nährwerte pro Einheit für dieses Lebensmittel.</small>
      </div>
      ${id ? '<div class="actions"><button type="button" class="textbtn" id="duplicate">Duplizieren</button><button type="button" class="textbtn" id="delete">Löschen</button></div>' : ''}
      <p class="form-status" role="status"></p>
    </form>`);
  const form = $('#editform');
  form.onsubmit = async event => {
    event.preventDefault();
    const saveFood = event.submitter?.value === 'profile';
    const submits = form.querySelectorAll('[type="submit"]');
    for (const button of submits) button.disabled = true;
    try {
      await api('entries','POST',{...current, ...formValues(form), saveFood});
      closeModal();
      await refresh();
      toast(saveFood ? 'Eintrag und Nährwerte für die Zukunft gespeichert.' : 'Eintrag gespeichert.');
    } catch (error) {
      form.querySelector('.form-status').textContent = error.message;
    } finally {
      for (const button of submits) button.disabled = false;
    }
  };
  if (!id) return;
  $('#delete').onclick = async () => {
    if (!confirm('Eintrag löschen?')) return;
    try {
      await api('entries?id=' + encodeURIComponent(id),'DELETE');
      closeModal();
      await refresh();
    } catch (error) {
      form.querySelector('.form-status').textContent = error.message;
    }
  };
  $('#duplicate').onclick = async () => {
    try {
      await api('entries','POST',{...current,id:crypto.randomUUID()});
      closeModal();
      await refresh();
      toast('Eintrag dupliziert.');
    } catch (error) {
      form.querySelector('.form-status').textContent = error.message;
    }
  };
}
function addFood(id){let f=state.foods.find(x=>x.id===id);modal(`<div class="modal-title"><h2>Zum Tagebuch hinzufügen</h2><button onclick="closeModal()">×</button></div><p>${esc(f.name)} ${esc(f.variant)}</p><form id="addform"><div class="form-grid"><label class="field">Menge (${esc(f.unit)})<input type="number" name="quantity" value="1" min="0.01" step="any" required></label><label class="field">Mahlzeit<select name="meal">${Object.entries(meals).map(([k,v])=>`<option value="${k}" ${k===mealNow()?'selected':''}>${v[0]}</option>`).join('')}</select></label></div><div class="actions"><button class="primary">Hinzufügen</button></div></form>`);$('#addform').onsubmit=async e=>{e.preventDefault();try{await api('entries','POST',{...f,...formValues(e.target),id:crypto.randomUUID(),foodId:f.id,date,time:new Date().toTimeString().slice(0,5)});closeModal();await refresh();toast('Zum Tagebuch hinzugefügt.')}catch(err){toast(err.message)}}}
const kcalPerGram = {protein:4, carbs:4, fat:9};

function bindMacroBalance(form, saved) {
  const keys = Object.keys(kcalPerGram);
  const fields = Object.fromEntries(['calories', ...keys].map(key => [key, form.elements[key]]));
  const result = $('#macro-balance-value');
  const message = $('#macro-balance-message');
  const match = $('#match-macros');
  const percent = new Intl.NumberFormat('de-DE',{maximumFractionDigits:2});

  function update() {
    const target = fields.calories.valueAsNumber;
    const valid = target >= 1 && keys.every(key => Number.isFinite(fields[key].valueAsNumber) && fields[key].valueAsNumber >= 0);
    const energy = valid ? keys.reduce((sum,key) => sum + fields[key].valueAsNumber * kcalPerGram[key],0) : 0;
    const ratio = valid ? energy / target * 100 : 0;
    const inRange = valid && ratio + 1e-9 >= 95 && ratio - 1e-9 <= 103;
    const changed = Object.entries(fields).some(([key,field]) => Number(field.value) !== Number(saved[key]));
    const shouldBlock = changed && !inRange;
    fields.calories.setCustomValidity(shouldBlock ? 'Die Makros müssen 95–103 % des Kalorienziels ergeben.' : '');
    result.textContent = valid ? percent.format(ratio) + ' %' : '–';
    result.dataset.state = !valid ? 'neutral' : inRange ? 'ok' : 'warning';
    message.textContent = valid
      ? formatValue(energy) + ' von ' + formatValue(target) + ' kcal aus Makros · ' + (inRange ? 'im Bereich' : ratio < 95 ? 'zu niedrig' : 'zu hoch')
      : 'Gib ein positives Kalorienziel und deine Makros ein.';
    match.disabled = !valid || energy <= 0 || !Number.isFinite(target / energy);
    return {energy,target};
  }

  for (const field of Object.values(fields)) field.addEventListener('input',update);
  match.addEventListener('click',() => {
    const {energy,target} = update();
    if (match.disabled) return;
    for (const key of keys) {
      fields[key].value = Number((fields[key].valueAsNumber * target / energy).toFixed(3));
    }
    update();
  });
  update();
}

function renderSettings(){let s=state.settings;const group=(fields)=>`<div class="form-grid">${fields.map(([k,label,type])=>`<label class="field">${label}<input name="${k}" type="${type}" value="${esc(s[k]??'')}" ${type==='number'?'min="0" step="any"':''}${k==='model'?'':' required'}></label>`).join('')}</div>`;$('#content').innerHTML=`<form id="settings"><div class="card settings-card"><h2>Deine Tagesziele</h2>${group([['calories','Kalorien (kcal)','number'],['protein','Protein (g)','number'],['carbs','Kohlenhydrate (g)','number'],['fat','Fett (g)','number']])}
<div class="macro-balance">
  <div class="macro-balance-heading"><h3>Kalorien aus Makros</h3><output id="macro-balance-value" aria-live="polite"></output></div>
  <div id="macro-balance-message" class="muted"></div>
  <p class="muted">Zielbereich 95–103 %. Protein und Kohlenhydrate zählen je 4 kcal/g, Fett 9 kcal/g.</p>
  <button type="button" class="secondary" id="match-macros">Makros ans Kalorienziel anpassen</button>
</div></div><div class="card settings-card"><h2>Mahlzeitenzeiten</h2><p class="muted">Beginn der jeweiligen Zeitspanne. Nach der letzten Zeit werden Einträge Snacks zugeordnet.</p>${group([['breakfast','Frühstück ab','time'],['lunch','Mittagessen ab','time'],['snack','Snacks ab','time'],['dinner','Abendessen ab','time'],['late','Späte Snacks ab','time']])}</div><div class="card settings-card"><h2>KI-Verbindung</h2><p class="muted">OpenAI-kompatible API. ${browserMode ? 'Dein Schlüssel wird lokal verschlüsselt und für KI-Anfragen direkt an die angegebene API gesendet.' : 'Der Schlüssel wird verschlüsselt auf diesem Gerät gespeichert.'}</p>${group([['baseUrl','API-Base-URL','url'],['model','Modellname','text']])}<label class="field" style="margin-top:14px">API-Schlüssel ${state.hasKey?'(gespeichert; leer lassen zum Beibehalten)':''}<input name="apiKey" type="password" autocomplete="off" placeholder="${state.hasKey?'••••••••':'API-Schlüssel'}"></label><div class="actions"><button type="button" class="secondary" id="test">Gespeicherte Verbindung testen</button></div></div><div class="card settings-card"><h2>Daten</h2>${browserMode ? '<p class="muted">Dein Tagebuch bleibt auf diesem Gerät. Mit Export und Import kannst du es sichern oder übertragen.</p>' : ''}<div class="actions"><button type="button" class="secondary" id="export">Daten exportieren</button><button type="button" class="secondary" id="import">Daten importieren</button><input id="file" type="file" accept="application/json" hidden></div></div><button class="primary">Einstellungen speichern</button></form>`;bindMacroBalance($('#settings'),s);$('#settings').onsubmit=async e=>{e.preventDefault();try{await api('settings','POST',formValues(e.target));await refresh();toast('Einstellungen gespeichert.')}catch(err){toast(err.message)}};$('#test').onclick=async()=>{try{toast('Verbindung wird getestet …');await api('test','POST');toast('Verbindung erfolgreich.')}catch(e){toast(e.message)}};$('#export').onclick=async()=>{let x=await api('export');let a=document.createElement('a');a.href=URL.createObjectURL(new Blob([JSON.stringify(x,null,2)],{type:'application/json'}));a.download='mahlzeit-sicherung.json';a.click();URL.revokeObjectURL(a.href)};$('#import').onclick=()=>$('#file').click();$('#file').onchange=async e=>{if(!e.target.files[0]||!confirm('Import ersetzt alle vorhandenen Lebensmittel und Tagebucheinträge. Fortfahren?'))return;try{let x=JSON.parse(await e.target.files[0].text());await api('import','POST',x);await refresh();toast('Daten importiert.')}catch(err){toast(err.message)}}}
function showStartupMessage(message) {
  $('#content').innerHTML = `<section class="card settings-card" role="status">
    <h2>mahlzeit konnte nicht starten</h2>
    <p class="muted">${esc(message)}</p>
  </section>`;
  for (const button of document.querySelectorAll('[data-page]')) button.disabled = true;
}

refresh().then(() => {
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js').catch(() => {});
}).catch(() => showStartupMessage(browserMode
  ? 'Prüfe, ob Safari dieser Website erlaubt, lokale Daten zu speichern, und lade sie erneut.'
  : 'Prüfe, ob der mahlzeit-Server läuft, und lade die Seite erneut.'));

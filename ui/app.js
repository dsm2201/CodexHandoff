"use strict";
const api=acquireVsCodeApi();
const $=s=>document.querySelector(s);
const dlg=$("#dialog");
let state,busy=false,timer;
const e=v=>String(v??"").replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;").replaceAll('"',"&quot;").replaceAll("'","&#39;");
const btn=(a,t,c="",id="",off=false)=>`<button type="button" class="${c}" data-action="${a}" data-id="${e(id)}" ${off?"disabled":""}>${e(t)}</button>`;
const tag=(t,c="good")=>`<span class="tag ${c}">${e(t)}</span>`;
const row=(title,body,right="")=>`<div class="card"><div class="grow"><h3>${e(title)}</h3><p>${body}</p></div><div class="actions">${right}</div></div>`;
const field=(name,title,value="",extra="")=>`<label>${title}<input autocomplete="off" name="${name}" value="${e(value)}" ${extra}></label>`;
const option=(v,t,selected)=>`<option value="${e(v)}" ${selected===v?"selected":""}>${e(t)}</option>`;
const modes=p=>`<label>Как запускать Codex<select name="mode">${[["auto","Автоматически"],["direct","Обычный Codex"],["switcher","Codex Account Profiles"]].map(([v,t])=>option(v,t,p.mode)).join("")}</select></label>`;
const fresh=p=>p?.ok&&Date.now()-p.at<600000;
const heading=(h,t)=>`<h1>${h}</h1><p class="lead">${t}</p>`;
const foot=(back,go,actions="")=>`<footer>${back?btn("back","← Назад","link"):""}<div class="right">${actions}${go}</div></footer>`;
const how=()=>`<details><summary>Как это работает и кто получит доступ</summary><p>В обычном окне VS Code открой панель Codex и историю. Метка после названия показывает, где хранится чат. Удалённые команды и правки выполняются там же, с активным аккаунтом того ПК. Новые чаты создаются здесь.</p><p>Компьютер с проектом должен быть включён и доступен. Для общения в обе стороны пройди мастер на каждом ПК. Разрешай вход только своим устройствам. Доступ через Codex позволяет читать файлы и выполнять команды.</p></details>`;
const fps=p=>`<div class="mono pad">Клиент · ${e(p.fp)}<br>Сервер · ${e(p.serverFp)}</div>`;

function local() {
    const {self:p,sys:s}=state;
    const hostList=[...new Set([p.host,...s.addresses])];
    return heading("С чего начнём?","Дай этому компьютеру короткое имя. По нему ты узнаешь его чаты на других устройствах.")+`
    <section class="grid">
      <form class="box stack" id="self">
        <div class="split"><h2>Этот компьютер</h2>${tag("Windows x64")}</div>
        <div class="mono">${e(p.machine)} · ${e(p.user)}</div>
        ${field("name","Название в списке чатов",p.name,'required maxlength="48" placeholder="Например, Ноутбук"')}
        <label>Мой адрес для других ПК<select name="host">${hostList.map(a=>option(a,a+(s.tail.self?.host===a?" · Tailscale":s.addresses.includes(a)?" · Локальная сеть":" · проверь адрес"),p.host)).join("")}</select></label>
        <details><summary>Дополнительные настройки</summary><div class="stack">${field("port","Мой порт SSH",p.port,'type="number" min="1" max="65535"')}${modes(p)}<small>Выбери уже настроенный порт. Мастер не меняет порт службы SSH. В режиме «Автоматически» используется доступный профиль переключателя, если он найден.</small></div></details>
        ${btn("save","Сохранить","small")}
      </form>
      <div class="box">
        <div class="split"><h2>Готовность</h2>${btn("refresh","Проверить ещё раз","link small")}</div>
        ${row("Codex",s.cli?(state.mode==="switcher"?"Через переключатель аккаунтов":"Обычный запуск"):"Установи расширение OpenAI и войди.",s.cli?btn("login","Открыть Codex","link small"):btn("codex","Открыть в VS Code","small"))}
        ${row("Сеть",s.tail.connected?"Можно найти Windows-компьютеры в Tailscale.":"Подойдёт локальная сеть или настроенный SSH.",s.tail.connected?tag("Tailscale"):btn("tailscale",s.tailscale?"О Tailscale":"Скачать Tailscale","link small"))}
        ${row("Клиент SSH","Чтобы видеть чужие чаты здесь.",s.client?tag("Готов"):btn("client","Установить","small"))}
        ${row("Сервер SSH","Чтобы этот ПК принимал подключения.",s.server==="Running"?tag("Работает"):btn("server",s.server==="missing"?"Установить":"Запустить","small"))}
      </div>
    </section>
    <section class="box">${row("Подключаетесь впервые?","На каждом ПК запусти сервер SSH и создай ключ. Дальше обменяйтесь карточками. Если SSH уже работает по ключу, пропусти этот шаг.",s.publicKey?tag("Ключ есть"):btn("keys","Создать ключ","small","",!s.client))}
      ${s.server==="Running"&&!s.serverKey?'<p class="warn">Не найден открытый ключ сервера Ed25519. Проверь OpenSSH или используй готовое соединение.</p>':""}
      ${how()}
    </section>${foot(false,btn("saveNext","К компьютерам →","primary"))}`;
}
function devices() {
    const {sys:s,self,peers}=state;
    const candidates=s.tail.peers.filter(x=>!peers.some(p=>p.host===x.host||p.machine.toLowerCase()===x.machine.toLowerCase()));
    const canExport=s.publicKey&&s.serverKey&&s.server==="Running";
    return heading("Мои компьютеры","Добавь свои Windows-компьютеры. Здесь сохраняется черновик. Панель Codex изменится только на последнем шаге.")+`
    ${state.legacy.length?`<section class="note split"><div class="grow"><h3>Нашлась прежняя настройка Handoff</h3><p>${state.legacy.map(p=>e(p.name)).join(" · ")}. Можно использовать готовые подключения SSH.</p></div>${btn("legacy","Добавить из настроек","primary")}</section>`:""}
    <section class="box">
        <div class="split"><h2>Окружение · ${1+peers.length}</h2>${btn("manual","＋ Добавить вручную","small")}</div>
        ${row(self.name,e(self.user)+"@"+e(self.host),tag("Этот ПК")+btn("local","Изменить","link small"))}
        ${peers.map(p=>`<div class="card"><div class="grow"><h3>${e(p.name)} ${p.enabled?"":tag("Отключён","warn")}</h3>
            <p>${e((p.user?p.user+"@":"")+p.host+(p.port?":"+p.port:""))} · ${p.publicKey?"По карточке":"Настроенный SSH"}</p>
            ${p.publicKey?`<details><summary>Отпечатки и разрешения</summary>${fps(p)}<p>${p.granted?"Правило входа создано. Проверь связь и с другой стороны.":"Пока этот ПК не давал разрешение через мастер."}</p></details>`:""}
            </div><div class="actions">
                ${p.publicKey?btn(p.granted?"revoke":"allow",p.granted?"Отозвать вход":"Разрешить вход",p.granted?"danger small":"small",p.id):""}
                ${btn("edit","Изменить","small",p.id)}${btn("toggle",p.enabled?"Отключить":"Включить","small",p.id)}${btn("remove","Убрать","link small",p.id)}
            </div></div>`).join("")}
    </section>
    <section class="grid">
      <div class="box"><h2>Первое подключение</h2>
        <ol><li>Скопируй свою карточку. В ней есть адрес, логин и два открытых ключа.</li><li>Передай её лично на второй ПК. Там нажми «Вставить карточку» и сверь отпечатки.</li><li>Повтори обмен в обратную сторону. На обоих ПК нажми «Разрешить вход».</li></ol>
        <div class="actions">${canExport?btn("export","Моя карточка","small"):btn("local","Подготовить этот ПК","small")}${btn("import","Вставить карточку","small")}</div>
        ${state.fingerprints?fps(state.fingerprints):""}
      </div>
      <div class="box"><div class="split"><h2>Найдены в Tailscale</h2>${btn("refresh","Обновить","link small")}</div><p>Для уже настроенного SSH. Проверь логин Windows перед добавлением.</p>
      ${candidates.map(p=>row(p.name,e(p.host)+" · "+(p.online?"в сети":"нет связи"),btn("discovered","Добавить","small",p.host))).join("")||'<p class="pad">Других доступных Windows-устройств пока нет. Можно указать имя или IP вручную.</p>'}
      </div>
    </section>
    <p>Для добавления через карточку нужен локальный администратор Windows. Для стандартного пользователя доступен вход через уже настроенный SSH.</p>
    <p>Отключение скрывает исходящие чаты после применения. Входящий доступ отзывается отдельно.</p>
    ${foot(true,btn("check","Проверить связь →","primary","",!peers.some(p=>p.enabled)),btn("prompts","Промпты для Codex","link"))}`;
}

function tests() {
    const {self,peers,checks}=state;
    const all=[self,...peers.filter(p=>p.enabled)];
    const ok=all.filter(p=>fresh(checks[p.id])).length;
    return heading("Проверка связи","Проверяем вход в Codex и доступ к списку чатов. Тест не отправляет сообщения и не правит проекты.")+`
    <section class="box">
      <div class="split"><h2>Готово ${ok} из ${all.length}</h2>${btn("check","Повторить всё","small")}</div>
      ${all.map(p=>{
        const local=p===self;
        const r=checks[p.id]||{};
        const item=(t,v)=>tag(t,v?"good":r.running||!r.at?"":"warn");
        return `<div class="card"><div class="grow">
        <h3>${e(local?self.name+" · этот ПК":self.name+" → "+p.name)}</h3>
        <div class="actions">${local?"":item(r.tcp==="proxy"?"Прокси":"Сеть",r.tcp)+item("SSH",r.ssh)}${item("Codex",r.rpc)}${item("Вход",r.login)}${item("Чаты",r.catalog)}</div>
        ${r.running?'<p>Проверяю…</p>':r.error?`<p class="warn">${e(r.error)}</p>`:r.ok?`<p>${r.empty?"Каталог доступен, пока пуст.":"Список чатов доступен."} ${e(r.endpoint)} · ${e(new Date(r.at).toLocaleTimeString("ru-RU"))}</p>`:""}
        ${r.reverse?`<p class="${r.reverse.ok?"good":"warn"}">${e(p.name)} → ${e(self.name)} · ${e(r.reverse.ok?"Чаты доступны":r.reverse.error)}</p>`:""}
        </div><div class="actions">${r.ok&&!local&&!p.publicKey?btn("reverse","Проверить обратно","small",p.id):""}${r.error?btn("help","Промпт","link small",p.id):""}${btn("check","Проверить","small",p.id)}</div></div>`;
      }).join("")}
    </section>
    <section class="note"><h3>Проверь и обратное направление</h3><p>Здесь видны соединения с «${e(self.name)}». Открой мастер на втором ПК и проверь путь к этому. Если компьютер сейчас выключен, можно временно отключить его в окружении.</p></section>
    ${foot(true,btn("finish","К подключению →","primary","",ok!==all.length||ok<2))}`;
}
function finish() {
    const {self,peers,installed,pending,changed}=state;
    const active=peers.filter(p=>p.enabled);
    return heading(installed&&!pending?"Чаты подключены":"Общий список чатов","После применения перезагрузи окно, открой Codex → История и выбери чат по имени компьютера.")+`
    <section class="grid">
    <div class="box"><h2>Как будет выглядеть история</h2><p>Пример названий</p>
        ${row("План проекта","На этом ПК · "+e(self.name))}
        ${active.map(p=>row("Работа над проектом · "+p.name,"На компьютере "+e(p.machine||p.host))).join("")}
    </div><div class="box stack">
        <h2>Перед подключением</h2>
        <p>Локальный запуск · ${state.mode==="switcher"?"Codex Account Profiles":"обычный Codex"}. История и файлы остаются на своих компьютерах.</p>
        <p>Мастер проверит запускатель во временном процессе, сохранит прежнее значение <code>chatgpt.cliExecutable</code> и применит новый путь. Это экспериментальная настройка. После обновления расширений проверь связь повторно.</p>
        ${installed?btn("rollback","Вернуть предыдущую настройку","danger small"):""}
        ${changed?'<p class="warn">Другое приложение изменило путь запуска. Проверь настройки переключателя перед повторным применением.</p>':""}
    </div></section>
    ${installed?'<section class="note"><h3>Когда окно перезагрузится</h3><p>Открой существующий удалённый чат и попроси показать имя компьютера и текущую папку. Если чат занят, дождись окончания ответа и закрой его на первом ПК.</p></section>':""}
    ${how()}
    ${foot(true,installed&&!pending?btn("reload","Перезагрузить окно","primary"):btn("install","Проверить и применить","primary"))}`;
}
function lock(on){
    busy=on;
    $("#progress").hidden=!on;
    for(const n of document.querySelectorAll("button:not([data-action=close]),input,select")){
        if(on&&!n.disabled){n.dataset.locked="true";n.disabled=true;}
        if(!on&&n.dataset.locked){delete n.dataset.locked;n.disabled=false;}
    }
}
function tell(text,error=false){
    clearTimeout(timer);
    const toast=$("#toast");
    toast.hidden=!text;
    toast.textContent=text||"";
    toast.className=error?"bad":"";
    if(text)timer=setTimeout(()=>toast.hidden=true,error?11500:5500);
}
function send(action,params={}) {
    if(busy)return;
    lock(true);
    api.postMessage({...params,action});
}
function render(){
    $("#tools").innerHTML=btn("health","Диагностика · RU / EN","small")+btn("about","О программе","small")+(state.installed?btn("status","Путь настроен","link small"):state.changed?btn("status","Проверить путь","link small"):"")+btn("prompts","Промпт для Codex","small");
    $("#root").innerHTML=`<nav aria-label="Шаги настройки">${["Этот ПК","Компьютеры","Проверка","Подключение"].map((t,i)=>`<button data-action="step" data-id="${i}" ${state.step===i?'aria-current="step"':""}><b>${i+1}</b>${t}</button>`).join("")}</nav>`+[local,devices,tests,finish][state.step]();
}
function modal(title,body,action="") {
    dlg.innerHTML=`<div class="split"><h2 id="modalTitle">${e(title)}</h2>${btn("close","Закрыть","link small")}</div><form class="stack pad" id="modalForm">${body}<div class="bad" role="alert" id="warning"></div>${action}</form>`;
    if(!dlg.open)dlg.showModal();
}
function edit(p={},id=""){
    modal(id?"Изменить компьютер":"Добавить компьютер",`<input type="hidden" name="id" value="${e(id)}">
      ${field("name","Название",p.name,'required maxlength="48" placeholder="Например, Рабочий ПК"')}
      ${p.publicKey?"<p>Для смены адреса или ключей отзови вход, убери устройство и обменяйся новыми карточками.</p>":`
        ${field("host","Адрес или псевдоним SSH",p.host,'required placeholder="192.168.1.25 или my-pc"')}
        ${field("user","Пользователь Windows на том ПК",p.user,'placeholder="Можно оставить пустым для SSH-псевдонима"')}
        <details><summary>Порт, проверка имени и аккаунты</summary><div class="stack">
        ${field("port","Порт SSH",p.port,'type="number" min="1" max="65535" placeholder="Из настроек SSH, обычно 22"')}
        ${field("machine","Ожидаемое имя ПК Windows",p.machine,'placeholder="Необязательно"')}${modes(p)}</div></details>`}`,
        '<button class="primary" type="submit">Сохранить</button>');
    $("#modalForm").onsubmit=ev=>{ev.preventDefault();send("edit",Object.fromEntries(new FormData(ev.target)));};
}
function copyPrompt(m){
    modal("Промпт для Codex",`<label>Вставь в Codex на выбранном ПК<select id="target">${[state.self,...state.peers].map(p=>option(p.id,p.name+(p.id==="here"?" · здесь":""),m.id)).join("")}</select></label>
    <textarea readonly aria-label="Промпт">${e(m.value)}</textarea>
    <small>Текст содержит сетевые адреса и логины. Проверь его перед отправкой. Пароли, ключи и чаты в него не включаются.</small>`,btn("copy","Скопировать промпт","primary",m.id));
    $("#target").onchange=ev=>send("prompt",{id:ev.target.value});
}
function save(next=false) {
    const form=$("#self");
    if(form.reportValidity())send("self",{...Object.fromEntries(new FormData(form)),next});
}
document.addEventListener("submit",ev=>{
    if(ev.target.id==="self"){ev.preventDefault();save(true);}
});
document.addEventListener("click",ev=>{
    const button=ev.target.closest("[data-action]");
    if(!button)return;
    const {action:a,id}=button.dataset;
    if(a==="close")return dlg.close();
    if(busy)return;
    if(a==="step")return state.step===0&&id==="1"?save(true):send("nav",{step:Number(id)});
    if(a==="health")return api.postMessage({action:"health"});
    if(a==="about")return api.postMessage({action:"about"});
    if(a==="save"||a==="saveNext")return save(a==="saveNext");
    if(a==="back")return send("nav",{step:state.step-1});
    if(a==="local")return send("nav",{step:0});
    if(a==="finish"||a==="status")return send("nav",{step:3});
    if(a==="manual")return edit();
    if(a==="edit")return edit(state.peers.find(p=>p.id===id),id);
    if(a==="discovered")return edit(state.sys.tail.peers.find(p=>p.host===id));
    if(a==="prompts"||a==="help"||a==="copy")return send("prompt",{id:id||"here",copy:a==="copy"});
    if(a==="reverse"){
        const p=state.peers.find(p=>p.id===id);
        modal("Обратное подключение",`<p>Запрошу с «${e(p.name)}» подключение обратно к «${e(state.self.name)}» и проверю список чатов. Используются ключи на том ПК.</p>
            ${field("alias","Псевдоним этого ПК в SSH на другом компьютере","","placeholder=\"Необязательно\"")}
            <small>Без псевдонима будет использован ${e(state.self.user)}@${e(state.self.host)}:${e(state.self.port)}. Нужен уже подтверждённый ключ хоста.</small>`,'<button class="primary" type="submit">Проверить обратный вход</button>');
        $("#modalForm").onsubmit=event=>{event.preventDefault();const alias=event.target.elements.alias.value;dlg.close();send("reverse",{id,alias});};
        return;
    }
    if(a==="import"){
        modal("Карточка другого ПК",'<label>Вставь карточку целиком<textarea name="text" required maxlength="4096" placeholder="Ctrl + V"></textarea></label><small>Проверь отпечатки на экране второго ПК перед подтверждением.</small>','<button class="primary" type="submit">Проверить карточку</button>');
        $("#modalForm").onsubmit=event=>{event.preventDefault();send("import",{text:event.target.elements.text.value});};
        return;
    }
    send(a,{id});
});
window.addEventListener("message",ev=>{
    const m=ev.data;
    if(m.kind==="error"){lock(false);$("#root").textContent=m.text;$("#root").insertAdjacentHTML("beforeend",btn("refresh","Повторить"));return;}
    if(m.kind==="prompt"){copyPrompt(m);lock(false);return;}
    if(m.kind==="busy"){
        lock(true);
        if(["client","server","allow","revoke"].includes(m.action))tell("Ожидаю подтверждение Windows. Установка компонентов может занять несколько минут.");
        if(m.action==="reverse")tell("Проверяю подключение обратно к этому ПК…");
        if(m.action==="install")tell("Проверяю запускатель и доступ к чатам…");
        return;
    }
    if(m.kind!=="state")return;
    lock(false);
    const old=state?.step;
    const form=$("#self");
    const draft=form&&old===0&&m.step===0&&m.accepted!=="self"?Object.fromEntries(new FormData(form)):null;
    state=m;
    if(dlg.open&&m.error){$("#warning").textContent=m.error;return;}
    if(dlg.open&&!m.busy)dlg.close();
    render();
    if(draft)for(const [k,v] of Object.entries(draft))$("#self").elements[k].value=v;
    if(old!==m.step)window.scrollTo(0,0);
    lock(!!m.busy);
    if(!m.busy)tell(m.error||m.message,!!m.error);
});
send("start");

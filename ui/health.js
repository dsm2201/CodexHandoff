"use strict";
const api=acquireVsCodeApi();
const $=s=>document.querySelector(s);
const el=(tag,cls="",text="")=>{
    const node=document.createElement(tag);
    if(cls)node.className=cls;
    node.textContent=text;
    return node;
};
const group=(tag,cls,...nodes)=>{
    const node=el(tag,cls);
    node.append(...nodes.filter(Boolean));
    return node;
};
function button(action,text,key,cls="",disabled=false){
    const b=el("button",cls,text);
    b.dataset.action=action;
    if(key)b.dataset.key=key;
    b.disabled=disabled;
    return b;
}
const openRows=new Set(),closed=new Set();
function renderAbout(root,m){
    const r=m.release,t=(ru,en)=>m.lang==="ru"?ru:en;
    const status={
        idle:t("Проверка ещё не выполнялась","No checks yet"),
        current:t("Установлена актуальная версия","You’re up to date"),
        available:t("Доступна версия ","Available version ")+r.target,
        installing:t("Проверяю подпись и устанавливаю ","Verifying and installing ")+r.target,
        installed:t("Установлена версия ","Installed version ")+r.target+t(". После завершения задач перезагрузи окно VS Code.",". Reload VS Code after tasks finish."),
        invalid:t("Проверка релиза не пройдена. Установка отменена.","Release verification failed. Installation stopped."),
        network:t("Нет связи с GitHub. Проверь сеть или прокси.","GitHub is unreachable. Check your connection or proxy."),
        busy:t("Проверку выполняет другое окно. Повтори позже.","Another window is checking. Try again later."),
        rate:t("GitHub ограничил запросы. Повтори позже.","GitHub limited requests. Try again later."),
        missing:t("Публичный стабильный выпуск пока недоступен.","No public stable release is available yet."),
        failed:t("VS Code не установил обновление. Проверь разрешения и повтори установку.","VS Code did not install the update. Check your permissions and retry.")
    };
    const link=(key,label)=>button("link",label+" ↗",key,"link");
    const toggle=el("input");
    toggle.type="checkbox";toggle.checked=r.auto;toggle.dataset.action="updateAuto";
    toggle.onchange=()=>api.postMessage({action:"updateAuto",enabled:toggle.checked});
    const result=el("strong","",r.working&&r.code!=="installing"?t("Проверяю GitHub…","Checking GitHub…"):status[r.code]);
    result.setAttribute("role","status");
    const action=r.code==="available"?button("installRelease",t("Установить","Install"),null,"primary",r.working):
        button("checkRelease",t("Проверить обновления","Check for updates"),null,"primary",r.working||r.code==="installed");
    root.replaceChildren(
        group("div","line top",el("h1","",t("О программе","About")),el("span","active","v"+r.version+" · Windows x64")),
        el("p","",t("Codex Handoff объединяет историю Codex в одном окне VS Code. Проект и работа с файлами остаются на компьютере, где создан чат.","Codex Handoff brings chat history into one VS Code window. Your project and file operations stay on the computer that owns each chat.")),
        group("div","line row",group("div","",el("div","sub",t("Автор","Author")),link("author","@dsm2201")),group("div","buttons",link("repo",t("Исходники","Source")),link("issues",t("Сообщить об ошибке","Report an issue")))),
        el("h2","",t("Обновления","Updates")),
        group("section","row",group("div","line",group("div","grow",result,r.at&&el("div","sub",new Date(r.at).toLocaleString(m.lang))),action),
          group("label","auto",toggle,t("Автоматически устанавливать стабильные выпуски","Automatically install stable releases")),
          el("p","sub",t("Проверка запускается через минуту после старта и каждые 12 часов. Handoff проверяет подпись VSIX. Окно не перезапускается автоматически.","Checks run a minute after startup and every 12 hours. Handoff verifies the VSIX signature. It never reloads your window automatically.")),
          link("releases","GitHub Releases")),
        el("h2","",t("Аккаунты и чаты","Accounts and chats")),
        el("p","sub",t("Для одного аккаунта достаточно Codex. Для нескольких можно подключить отдельное расширение Codex Account Profiles. Переключатель обновляется отдельно.","For one account, Codex is enough. For several, you can add Codex Account Profiles. The switcher updates separately.")),
        button("diagnostics","← "+m.strings.title));
}
let toast;
function render(m){
    const {lang,strings:t,summary:s,checking}=m;
    const root=$("#root");
    document.documentElement.lang=lang;
    $("#languages").setAttribute("aria-label",t.language);
    for(const b of document.querySelectorAll("[data-lang]"))b.setAttribute("aria-pressed",b.dataset.lang===lang);
    $("#wizard").textContent=t.wizard;
    $("#about").textContent=m.about?t.title:(lang==="ru"?"О программе":"About");
    $("#about").dataset.action=m.about?"diagnostics":"about";
    const focus=document.activeElement;
    const restore=root.contains(focus)&&[focus.dataset.action,focus.dataset.key];
    if(m.about){
        renderAbout(root,m);
        if(restore)Array.from(root.querySelectorAll("button,input")).find(b=>b.dataset.action===restore[0]&&b.dataset.key===restore[1])?.focus({preventScroll:true});
        return;
    }
    const dt=(ts,date=false)=>new Date(ts).toLocaleString(lang==="ru"?"ru-RU":"en-GB",{hour:"2-digit",minute:"2-digit",...(date?{day:"numeric",month:"short"}:{second:"2-digit"})});
    const pieces=[];
    const footer=el("span","sub",checking?t.checking:s.issues.length?t.problems+" · "+s.issues.length:s.good===s.total&&s.total?t.ready:t.checkHint);
    footer.setAttribute("role","status");
    const total=button(checking?"cancel":"all",checking?t.cancel:t.all,null,checking?"":"primary",!checking&&!s.total);
    pieces.push(group("div","line top",group("div","",el("h1","",t.title),el("div","sub",m.name+"  ·  "+(m.applied?t.applied:t.draft))),total),
        group("div","line summary",footer,el("span","counter",t.checked+"  "+s.good+" / "+s.total)),el("p","sub scope",t.scope));
    const auto=el("input");
    auto.type="checkbox";auto.checked=m.auto;auto.dataset.action="auto";
    auto.onchange=()=>api.postMessage({action:"auto",enabled:auto.checked});
    pieces.push(group("label","auto",auto,t.auto));
    if(!m.applied&&m.auto)pieces.push(el("small","sub",t.localOnly));
    function card(r,notice=false){
        const {key,guide:g}=r;
        const kind=r.running?"running":r.warn?"warn":r.issue==="ok"?"good":"";
        const title=notice?g.title:r.profile||t.direct;
        const name=group("div","name",el("h3","",title),r.active&&el("span","active",t.active),r.active&&m.busy&&el("span","sub",t.busy));
        const left=group("div","grow",name);
        const status=r.running?t.checking:g.title;
        const timed=r.at?("  ·  "+(r.cached?t.saved:t.fresh)+" "+dt(r.at,Date.now()-r.at>86400000)):"";
        const label=r.loginLabel&&(!r.local||!r.profile||r.issue==="mismatch")?"  ·  "+(r.local?"":"SSH · ")+r.loginLabel:"";
        if(!notice)left.append(el("div","sub",status+label+timed));
        const actions=el("div","buttons");
        const help=button("toggle",r.warn?t.details:t.how,key,"link");
        const details=el("div","detail");
        details.id="help-"+key;
        help.setAttribute("aria-controls",details.id);
        const show=on=>{
            details.hidden=!on;
            help.setAttribute("aria-expanded",String(on));
        };
        show(openRows.has(key)||(r.warn&&!closed.has(key+"#"+r.issue)));
        help.onclick=()=>{
            if(details.hidden){openRows.add(key);closed.delete(key+"#"+r.issue);}
            else {openRows.delete(key);closed.add(key+"#"+r.issue);}
            show(details.hidden);
        };
        if(g.steps.length)actions.append(help);
        if(!notice)actions.append(button("retry",r.checked?t.again:t.check,key,"",checking));
        const body=el("article","row "+kind);
        body.append(group("div","line",group("div","identity",el("span","dot",kind==="warn"?"!":kind==="good"?"✓":"·"),left),actions));
        if(r.windows?.length){
            const meters=el("div","meters");
            for(const w of r.windows){
                const duration=w.minutes===10080?t.week:!w.minutes?t.window:w.minutes%60?w.minutes+" "+t.mins:(w.minutes/60)+" "+t.hours;
                const pct=w.remaining.toLocaleString(lang)+"%";
                const meter=el("progress");
                meter.max=100;meter.value=w.remaining;meter.setAttribute("aria-label",duration+" "+t.remaining+" "+pct);
                meters.append(group("div","meter",group("div","line",el("span","",duration),el("strong","",t.remaining+" "+pct)),meter,
                    w.reset&&el("small","sub",t.reset+" · "+dt(w.reset,true))));
            }
            body.append(meters);
        }
        if(r.checked&&!r.running){
            const checks=el("div","stages");
            [r.rpc,r.login,r.catalog,r.usage].forEach((ok,i)=>checks.append(el("span",ok?"done":"",(ok?"✓ ":"– ")+t.stages[i])));
            body.append(checks);
        }
        if(g.steps.length){
            const list=el("ol");
            for(const step of g.steps)list.append(el("li","",step));
            details.append(el("strong","",t.location+" · "+(r.local||g.action==="wizard"?m.name:r.profile)),list);
            const buttons=group("div","buttons",g.action&&button("repair",t[g.action],key,"primary",checking),button("copy",t.copy,key));
            details.append(buttons);
            body.append(details);
        }
        return body;
    }
    for(const n of m.notices)pieces.push(card(n,true));
    for(const local of [true,false]){
        const rows=m.rows.filter(r=>r.local===local);
        if(local&&!rows.length)continue;
        pieces.push(group("h2","",local?t.accounts:t.devices,el("span","count",String(rows.length))));
        if(!local&&rows.length)pieces.push(el("p","sub",t.remote));
        if(!rows.length)pieces.push(group("div","line row",el("p","sub",t.empty),button("wizard",t.wizard)));
        for(const row of rows)pieces.push(card(row));
    }
    pieces.push(el("p","hint",t.help));
    root.replaceChildren(...pieces);
    if(restore)Array.from(root.querySelectorAll("button,input")).find(b=>b.dataset.action===restore[0]&&b.dataset.key===restore[1])?.focus({preventScroll:true});
}
document.addEventListener("click",event=>{
    const b=event.target.closest("button[data-action]");
    if(!b||b.disabled||b.dataset.action==="toggle")return;
    api.postMessage({...b.dataset});
});
window.addEventListener("message",ev=>{
    const m=ev.data;
    if(m.kind==="render")render(m);
    if(m.kind==="note"){
        const note=$("#note");note.textContent=m.text;note.hidden=false;clearTimeout(toast);
        toast=setTimeout(()=>note.hidden=true,5500);
    }
});
api.postMessage({action:"start"});

"use strict";
const vscode=require("vscode");
const path=require("node:path");
const fs=require("node:fs");
const crypto=require("node:crypto");
const {samePath}=require("./lib/windows");

const {readPlan,peer,environment,load,save,card,instructions,fingerprint}=require("./lib/model");
const {info,check,reverse}=require("./lib/check");
const {makeKey,selectedProfile}=require("./lib/transport");
const {discoverLegacy,hydrateLegacy,uid,request,elevated,install,rollback}=require("./lib/setup");
const settings={
    read:()=>vscode.workspace.getConfiguration("chatgpt").inspect("cliExecutable")?.globalValue,
    set:x=>vscode.workspace.getConfiguration("chatgpt").update("cliExecutable",x,vscode.ConfigurationTarget.Global)
};
const ext=()=>{
    const root=vscode.extensions.getExtension("openai.chatgpt")?.extensionPath;
    return root&&fs.existsSync(path.join(root,"bin","windows-x86_64","codex.exe"))?root:undefined;
};
const confirm=async (title,detail,action)=>await vscode.window.showWarningMessage(title,{modal:true,detail},action)===action;
const invalid=text=>{throw Error(text);};
const label=p=>p?.publicKey?{...p,fp:fingerprint(p.publicKey),serverFp:fingerprint(p.serverKey)}:p;
const fresh=p=>p?.ok&&Date.now()-p.at<10*60*1000;
function setup(context,panel) {
    const root=context.globalStorageUri.fsPath;
    const filename=path.join(root,"environment.json");
    const previous=path.join(root,"rollback.json");
    const keyed=path.join(root,"pinned");
    let sys,env,legacy=[],step=0,busy=false,checks={},ready=false;
    const send=(kind,data={})=>panel.webview.postMessage({kind,...data});
    const find=id=>env.peers.find(p=>p.id===id)||invalid("Выбери компьютер.");
    const localOptions=()=>{
        let mode=env.self.mode;
        if(mode==="auto"){
            try{mode=sys.switcher&&selectedProfile()?"switcher":"direct";}
            catch{mode="switcher";}
        }
        return {extensionRoot:ext(),mode};
    };
    const persist=()=>{
        environment(env.self,env.peers);
        save(filename,env);
    };
    function state(extra={}) {
        if(!sys||!env)return;
        const backup=load(previous,null);
        const installed=!!backup&&samePath(backup.file,settings.read());
        send("state",{sys:{...sys,publicKey:!!sys.publicKey,serverKey:!!sys.serverKey,cli:!!ext()&&sys.cli},
            fingerprints:sys.publicKey&&sys.serverKey?{fp:fingerprint(sys.publicKey),serverFp:fingerprint(sys.serverKey)}:null,
            step,self:env.self,peers:env.peers.map(label),legacy:legacy.filter(x=>!env.peers.some(y=>y.host===x.host)),
            checks,installed,changed:!!backup&&!installed,settingsPresent:!!settings.read(),mode:localOptions().mode,
            pending:JSON.stringify(backup?.file&&fs.existsSync(backup.file)?load(path.join(path.dirname(backup.file),"config.json"),null):null)!==JSON.stringify(config()),
            ...extra});
    }
    function config() {
        return {...localOptions(),remotes:env.peers.filter(p=>p.enabled).map(peer)};
    }
    async function refresh() {
        sys=await info(ext());
        legacy=discoverLegacy(settings.read());
        if (!env) {
            const saved=load(filename,null);
            const first=peer({host:sys.tail.self?.host||sys.addresses[0]||sys.hostname,name:sys.hostname,machine:sys.hostname,user:sys.user,port:22});
            env={self:{...first,id:"here"},peers:[]};
            if(saved?.self?.machine===sys.hostname&&saved.self.user===sys.user){
                env.self={...peer(saved.self),id:"here"};
                env.peers=saved.peers.map(p=>({...peer(p),id:p.id,granted:p.granted,aliasHost:p.aliasHost}));
                environment(env.self,env.peers);
                if(env.peers.length)step=1;
            }
        }
        checks={};
        ready=true;
    }
    function myCard() {
        if(!sys.addresses.includes(env.self.host))invalid("Выбери актуальный IPv4 этого ПК на первом шаге.");
        if(sys.server!=="Running"||!sys.serverKey||!sys.publicKey)invalid("Подготовь OpenSSH Server и ключ Handoff на первом шаге.");
        return peer({...env.self,publicKey:sys.publicKey,serverKey:sys.serverKey});
    }
    async function run(m) {
        if(m.action==="start"||m.action==="refresh"){await refresh();return "Проверка компьютера завершена.";}
        if(!ready)invalid("Сначала обнови состояние.");
        switch(m.action) {
            case "nav":step=[0,1,2,3].includes(m.step)?m.step:0;break;
            case "self":{
                const me=peer({...env.self,host:m.host,name:m.name,port:m.port||22,mode:m.mode});
                if(env.peers.some(p=>p.granted)&&(me.port!==env.self.port||me.mode!==env.self.mode||me.host!==env.self.host))invalid("Сначала отзови управляемые разрешения на шаге 2, затем выдай их с новыми настройками.");
                environment(me,env.peers);env.self={...me,id:"here"};
                persist();checks={};if(m.next)step=1;return "Настройки этого ПК сохранены.";
            }
            case "login":await vscode.commands.executeCommand("chatgpt.openSidebar");break;
            case "codex":await vscode.commands.executeCommand("extension.open","openai.chatgpt");break;
            case "tailscale":await vscode.env.openExternal(vscode.Uri.parse("https://tailscale.com/download/windows"));break;
            case "client":case "server":{
                const server=m.action==="server";
                if(!await confirm(server?"Подготовить входящие подключения?":"Добавить клиент OpenSSH в Windows?",server?
                    "Будет установлена или запущена служба OpenSSH Server с автоматическим запуском. Существующие правила доступа и пароли сохранятся. Для новой установки общее правило будет выключено. Точечные разрешения выдаются на шаге 2. Windows запросит права администратора.":"Windows установит OpenSSH Client. Может понадобиться интернет и подтверждение администратора.","Продолжить"))break;
                await elevated(request(m.action));await refresh();return "Проверь результат в списке компонентов.";
            }
            case "keys":{
                if(!await confirm("Создать ключ этого компьютера?","Отдельная пара Ed25519 для Handoff в папке .ssh. Для фоновых соединений ключ без парольной фразы. Приватная часть остаётся на этом ПК. Существующие пары не заменяются.","Создать ключ"))break;
                await makeKey();await refresh();return "Открытый ключ готов. Скопируй карточку.";
            }
            case "export":{
                const p=myCard();
                await vscode.env.clipboard.writeText(JSON.stringify({format:"handoff-peer-1",...p},null,2));
                return "Карточка скопирована. Передай её лично на другой ПК и сверь оба отпечатка.";
            }
            case "prompt":{
                const value=instructions(m.id,env);
                if(m.copy){await vscode.env.clipboard.writeText(value);return "Промпт скопирован. Вставь его в Codex на выбранном компьютере.";}
                send("prompt",{value,id:m.id});break;
            }
            case "legacy":{
                const add=legacy.filter(x=>!env.peers.some(y=>y.host===x.host));
                const rows=await hydrateLegacy(add,keyed);
                const next=[...env.peers,...rows];environment(env.self,next);env.peers=next;persist();return "Импортированы только названия и параметры SSH. Рабочая конфигурация не изменена.";
            }
            case "import":{
                const p=card(m.text);
                if (p.publicKey===sys.publicKey||p.serverKey===sys.serverKey)invalid("Это карточка текущего ПК. Вставь карточку другого компьютера.");
                const match=env.peers.find(x=>!x.publicKey&&(x.host===p.host||x.aliasHost===p.host||x.machine.toLowerCase()===p.machine.toLowerCase()));
                const next=env.peers.filter(x=>x!==match);
                if(match)p.name=match.name;
                environment(env.self,[...next,p]);
                if(!await confirm(match?"Заменить параметры SSH для «"+match.name+"» данными карточки?":"Сверь отпечатки с экраном второго ПК",p.name+"  ·  "+p.user+"@"+p.host+"\nКлиент    "+fingerprint(p.publicKey)+"\nСервер    "+fingerprint(p.serverKey)+"\nДобавляй только свой доверенный компьютер. Разрешение на вход выдаётся отдельно.","Совпадают"))break;
                env.peers=[...next,{...p,id:uid()}];persist();return "Компьютер добавлен. Повтори обмен на другом ПК и разреши вход с обеих сторон.";
            }
            case "edit":{
                const current=m.id&&find(m.id);
                const p=current?.publicKey?peer({...current,name:m.name}):peer({name:m.name,host:m.host,user:m.user,port:m.port,machine:m.machine,mode:m.mode,enabled:current?.enabled});
                const row={...p,id:current?.id||uid(),granted:current?.granted};
                const next=current?env.peers.map(x=>x===current?row:x):[...env.peers,row];
                environment(env.self,next);env.peers=next;delete checks[row.id];persist();return "Компьютер сохранён в черновике.";
            }
            case "toggle":{const p=find(m.id);p.enabled=!p.enabled;delete checks[p.id];persist();return "Изменение вступит в силу после применения.";}
            case "remove":{
                const p=find(m.id);
                if(p.granted)invalid("Сначала отзови входящий доступ в карточке компьютера.");
                if(await confirm("Убрать «"+p.name+"» из окружения?","История и настройки SSH сохранятся. После применения чаты исчезнут из общего списка.","Убрать")){
                    env.peers=env.peers.filter(x=>x!==p);delete checks[p.id];persist();
                }break;
            }
            case "allow":case "revoke":{
                const p=find(m.id);
                const allow=m.action==="allow";
                const me=allow?myCard():env.self;
                if(!p.publicKey)invalid("Для этого шага нужна карточка.");
                if(!await confirm(allow?"Разрешить доступ с «"+p.name+"»?":"Отозвать доступ с «"+p.name+"»?",allow?
                    "Вход с "+p.host+" по ключу "+fingerprint(p.publicKey)+". Через Codex на этом ПК можно читать историю, изменять файлы и запускать команды с правами "+sys.user+". Мастер добавит ограниченный SSH-ключ и правило брандмауэра для этого IP. Сверь отпечаток лично.":"Будут удалены только созданное мастером правило и строка ключа. Уже открытые подключения нужно завершить отдельно.",allow?"Разрешить":"Отозвать")) break;
                if(allow&&!sys.client)invalid("Подготовь клиент OpenSSH на первом шаге.");
                await elevated(request(m.action,me,p));
                p.granted=allow;persist();return allow?"Правило создано. Проверь вход с другого ПК.":"Разрешение отозвано.";
            }
            case "reverse":{
                const p=find(m.id);
                if(!checks[p.id]?.ok||!p.enabled)invalid("Сначала выполни обычную проверку.");
                const result=await reverse(p,env.self,String(m.alias||"").trim());
                checks[p.id].reverse=result;
                return result.ok?"Обратный вход и список чатов проверены.":"Проверь подсказку обратного подключения.";
            }
            case "check":{
                step=2;
                const todo=m.id?[m.id==="here"?env.self:find(m.id)]:[env.self,...env.peers.filter(x=>x.enabled)];
                const queue=todo.slice();
                for(const p of todo)checks[p.id]={running:true};
                state({busy:true});
                const worker=async()=>{while(queue.length){
                    const p=queue.shift(),here=p===env.self;
                    checks[p.id]=here&&(!ext()||!sys.cli)?{at:Date.now(),ok:false,error:"Установи расширение Codex от OpenAI именно в этом профиле VS Code и вернись к шагу 1."}:await check(here?localOptions():p,keyed,here);
                    state({busy:true});
                }};
                await Promise.all(Array.from({length:Math.min(4,queue.length)},worker));
                return todo.every(p=>checks[p.id].ok)?"Проверка прошла. Можно продолжать.":"Ниже есть подсказки для каждого шага.";
            }
            case "install":{
                const enabled=env.peers.filter(p=>p.enabled);
                if(!ext()||!sys.cli||!enabled.length||![env.self,...enabled].every(p=>fresh(checks[p.id])))invalid("Сначала проверь все включённые компьютеры. Срок проверки — 10 минут.");
                const expected=settings.read();
                if(!await confirm("Подключить общий список в обычном VS Code?",enabled.map(p=>p.name).join(" · ")+"\nИзменится пользовательская настройка chatgpt.cliExecutable. Это экспериментальная интеграция. Сохраним прежнее значение для отката. Сторонний переключатель может заменить путь при обновлении.\nСейчас задано: "+(expected||"по умолчанию"),"Проверить и применить"))break;
                persist();
                await install({root,settings,config:config(),expected});
                return "Готово. Закончи текущие задачи и перезагрузи окно, чтобы увидеть чаты.";
            }
            case "rollback":{
                if(await confirm("Вернуть предыдущую настройку Codex?","Разрешения SSH и черновик сохранятся. Входящие разрешения можно отозвать отдельно на шаге 2.","Вернуть")){
                    await rollback(root,settings);return "Настройка восстановлена. Перезагрузи окно.";
                }break;
            }
            case "reload":if(await confirm("Перезагрузить это окно?","Сохрани файлы и дождись завершения активных задач Codex.","Перезагрузить"))await vscode.commands.executeCommand("workbench.action.reloadWindow");break;
        }
    }
    panel.webview.onDidReceiveMessage(async m=>{
        if(!vscode.workspace.isTrusted||busy||!m?.action)return;
        if(m.action==="health")return vscode.commands.executeCommand("codexHandoff.health");
        if(m.action==="about")return vscode.commands.executeCommand("codexHandoff.about");
        busy=true;
        const before=env&&structuredClone(env);
        try {
            send("busy",{action:m.action});
            const message=await run(m);
            if(m.action!=="prompt"||m.copy)state({message,accepted:m.action});
        } catch(e) {
            if(before)env=before;
            if(env&&sys)state({error:e.message||"Не удалось выполнить действие."});
            else send("error",{text:e.message});
        } finally {busy=false;}
    });
    const asset=name=>panel.webview.asWebviewUri(vscode.Uri.file(path.join(context.extensionPath,"ui",name))).toString();
    const nonce=crypto.randomBytes(18).toString("base64");
    panel.webview.html=fs.readFileSync(path.join(context.extensionPath,"ui","index.html"),"utf8")
        .replaceAll("@nonce@",nonce).replaceAll("@origin@",panel.webview.cspSource).replace("@css@",asset("style.css")).replace("@js@",asset("app.js"));
    return async encoded=>{
        for(let i=0;i<150&&(!ready||busy);i++)await new Promise(r=>setTimeout(r,100));
        if(!ready||busy||!vscode.workspace.isTrusted)invalid("Открой мастер в доверенном окне и повтори импорт.");
        const incoming=readPlan(encoded,sys);
        const rows=incoming.peers.filter(p=>!env.peers.some(x=>x.host===p.host||x.aliasHost===p.host||(p.machine&&p.machine.toLowerCase()===x.machine.toLowerCase())));
        const self=env.peers.length?env.self:{...env.self,name:incoming.self.name,host:sys.addresses.includes(incoming.self.host)?incoming.self.host:env.self.host};
        const next=environment(self,[...env.peers,...rows.map(p=>({...p,id:uid()}))]);
        if(!rows.length){state({message:"Все компьютеры уже в черновике."});return;}
        busy=true;
        send("busy",{action:"plan"});
        try{
            if(await confirm("Добавить компьютеры в черновик для «"+self.name+"»?",rows.map(p=>p.name+" · "+(p.user?p.user+"@":"")+p.host+":"+(p.port||22)).join("\n")+"\n\nПроверь адреса. Доступ и подключение включаются отдельно.","Добавить")){
                save(filename,next);env=next;step=1;
            }
        }finally{busy=false;state();}
    };
}
function activate(context) {
    let panel,importPlan;
    function open() {
        if(process.platform!=="win32"||process.arch!=="x64")return vscode.window.showErrorMessage("Эта сборка рассчитана на Windows x64.");
        if(panel)return panel.reveal();
        panel=vscode.window.createWebviewPanel("codexHandoff","Codex Handoff",vscode.ViewColumn.Active,{
            enableScripts:true,retainContextWhenHidden:true,localResourceRoots:[vscode.Uri.file(path.join(context.extensionPath,"ui"))]});
        panel.onDidDispose(()=>panel=undefined);
        importPlan=setup(context,panel);
    }
    context.subscriptions.push(vscode.window.registerUriHandler({
        async handleUri(uri) {
            if(uri.path!=="/setup"||!vscode.workspace.isTrusted)return;
            try{
                open();await importPlan(new URLSearchParams(uri.query).get("plan")||"");
            }catch{vscode.window.showErrorMessage("Не удалось импортировать. Проверь имя компьютера и логин, целостность ссылки и список устройств.");}
        }
    }));
    if(vscode.workspace.getConfiguration("codexHandoff").get("openOnStartup")===true)open();
    context.subscriptions.push(vscode.commands.registerCommand("codexHandoff.setup",open));
    // Keep the 0.2 command for existing key bindings. Never open another window at startup.
    context.subscriptions.push(vscode.commands.registerCommand("codexHandoff.resume",()=>{
        if(!process.env.LOCALAPPDATA||!vscode.workspace.isTrusted)return open();
        const legacy=path.join(process.env.LOCALAPPDATA,"CodexHandoff","native");
        const editor=path.join(legacy,"editor");
        if(!fs.existsSync(path.join(editor,"User","settings.json")))return open();
        const env={...process.env};delete env.ELECTRON_RUN_AS_NODE;
        const child=require("node:child_process").spawn(process.execPath,[
            "--user-data-dir",editor,"--extensions-dir",path.join(legacy,"extensions"),"--new-window"
        ],{detached:true,stdio:"ignore",windowsHide:true,env});
        child.once("error",()=>vscode.window.showErrorMessage("Codex Handoff · Could not open the legacy window."));
        child.unref();
    }));
    require("./lib/healthPanel").activateHealth(vscode,context,ext,settings);
}
module.exports={activate};

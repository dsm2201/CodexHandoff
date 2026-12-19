"use strict";
const net=require("node:net");
const fs=require("node:fs");
const path=require("node:path");
const os=require("node:os");
const {createInterface}=require("node:readline");
const {spawn}=require("node:child_process");
const {exec,ps,ps64,sshExe,options,serverCommand,remoteProcess,localProcess,resolveSSH,cliPath,publicPart,identity,switchFile}=require("./transport");
const {tail,addresses,address,peer}=require("./model");
const {failure,redactLabel,windowsOf}=require("./diagnose");

function diagnose(raw) {
    for(const [re,msg] of [
        [/HANDOFF_MACHINE|HANDOFF_USER/i,"Ответил другой ПК или другой пользователь. Проверь имя Windows и логин."],
        [/HANDOFF_SWITCHER/i,"Выбери профиль на том ПК или укажи обычный Codex."],
        [/HANDOFF_CODEX/i,"Установи официальный Codex в обычный VS Code на том ПК."],
        [/REMOTE HOST IDENTIFICATION HAS CHANGED|Offending .* key/i,"Ключ компьютера изменился. Остановись и сверь отпечаток на самом устройстве."],
        [/Host key verification failed|No .*host key is known/i,"Ключ хоста пока не подтверждён. Обменяйтесь карточками либо сверь отпечаток при первом входе SSH."],
        [/Permission denied|sign_and_send_pubkey|no such identity/i,"SSH не принял ключ. Проверь логин и разрешение входа на другом ПК. Для ключа с паролем нужен ssh-agent."],
        [/refused/i,"Порт закрыт. Проверь службу OpenSSH Server и номер порта на том ПК."],
        [/getaddrinfo|could not resolve|ENOTFOUND/i,"Имя не найдено. Проверь адрес, DNS или псевдоним SSH."],
        [/timed out|unreachable|ETIMEDOUT/i,"Нет связи. Проверь питание, сеть, порт и правила входа на другом ПК."],
        [/ENOENT/i,"Установи клиент OpenSSH в дополнительных компонентах Windows."],
        [/bad configuration|unsupported option|bad owner/i,"Проверь конфигурацию и права доступа к файлам OpenSSH."],
        [/connection reset|closed by/i,"Соединение прервано. Проверь разрешение SSH и имя пользователя."]
    ]) if(re.test(raw)) return msg;
    return "Нет ответа Codex. Проверь вход, наличие расширения для Windows x64 и запуск PowerShell на этом ПК.";
}
function tcp({host,port,proxy}) {
    if(proxy) return Promise.resolve("proxy");
    return new Promise((ok,bad)=>{
        const sock=net.createConnection({host,port});
        sock.setTimeout(4000);
        sock.once("connect",()=>{sock.destroy();ok("ok");});
        sock.once("error",bad);
        sock.once("timeout",()=>{sock.destroy();bad(Error("ETIMEDOUT"));});
    });
}
function rpcTest(child, state={}, timeout=17500, options={}) {
    return new Promise(resolve=>{
        let stderr="",done=false,stage=1;
        const line=createInterface({input:child.stdout});
        const timer=setTimeout(()=>end("Время ожидания Codex истекло. Проверь вход и повтори проверку.","timeout"),timeout);
        const abort=()=>end("Проверка отменена.","cancelled");
        function end(error,issue) {
            if(done)return;
            done=true;
            options.signal?.removeEventListener("abort",abort);
            clearTimeout(timer);
            line.close();
            child.stdin.end();
            const kill=setTimeout(()=>{if(child.exitCode==null)child.kill();},1200);
            kill.unref();
            resolve({...state,ok:!error,error,issue,at:Date.now()});
        }
        const send=(id,method,params)=>child.stdin.write(JSON.stringify({id,method,params})+"\n");
        child.stderr.on("data",b=>{stderr=(stderr+b.toString()).slice(-8192);});
        child.on("error",e=>end(diagnose(e.code||stderr),e.code==="ENOENT"?(state.local?"noCodex":"noSSH"):failure(stage,stderr,state.local)));
        child.stdin.on("error",()=>{});
        child.on("close",()=>end(diagnose(stderr),failure(stage,stderr,state.local)));
        line.on("line",s=>{
            if(done)return;
            let m;try{m=JSON.parse(s);}catch{return;}
            if(m.method || m.id!==stage)return;
            if(m.error || !m.result) return end(["","Codex отклонил подключение. Обнови расширение на обоих ПК.","Не удалось проверить вход в Codex.","Не удалось прочитать список чатов. Проверь права и версию Codex.","Не удалось получить лимиты."][stage],
                failure(stage,JSON.stringify(m.error),state.local));
            if(stage===1){
                state.ssh=state.local?undefined:true;
                state.rpc=true;
                send(undefined,"initialized");
                send(++stage,"account/read",{refreshToken:false});
            } else if(stage===2) {
                if(!m.result.account && m.result.requiresOpenaiAuth!==false) return end("Открой Codex на этом компьютере и войди в аккаунт.","login");
                if(options.deep){
                    const acc=m.result.account;
                    if(typeof acc?.email==="string"){
                        state.loginLabel=options.labelFor?.(acc.email)||redactLabel(acc.email);
                        if(options.email&&options.email.trim().toLowerCase()!==acc.email.trim().toLowerCase())return end("Другая учётная запись.","mismatch");
                    }
                    state.noUsage=!acc||/apikey|api_key/i.test(acc.type);
                }
                state.login=true;
                send(++stage,"thread/list",{limit:options.deep?1:5,archived:false});
            } else if (stage===3) {
                if(!Array.isArray(m.result.data)) return end("Неожиданный формат списка чатов.","catalog");
                state.catalog=true;state.empty=m.result.data.length===0;
                if(!options.deep)return end();
                if(state.noUsage)return end("Доступность аккаунта не подтверждена.","noUsage");
                send(++stage,"account/rateLimits/read",{});
            } else if(stage===4) {
                state.windows=windowsOf(m.result);
                state.usage=true;
                if(!state.windows.length)return end("Нет данных о лимитах.","noUsage");
                if(m.result.rateLimits?.credits?.unlimited!==true&&state.windows.some(w=>w.remaining===0))return end("Одно из окон исчерпано.","exhausted");
                end();
            }
        });
        if(options.signal?.aborted)return abort();
        options.signal?.addEventListener("abort",abort,{once:true});
        send(1,"initialize",{clientInfo:{name:"codex_handoff",version:require("../package.json").version,title:"Codex Handoff"}});
    });
}
async function check(p,root,local=false) {
    const state={local,at:Date.now()};
    try {
        if(local)return await rpcTest(localProcess(p,["app-server"],{probe:true}),state);
        const info=await resolveSSH(p,root);
        state.endpoint=info.host+":"+info.port;
        state.tcp=await tcp(info);
        return await rpcTest(remoteProcess(p,root),state);
    } catch(e){return {...state,ok:false,error:local?e.message:diagnose(e.code||e.message)};}
}
async function reverse(remote,self,alias) {
    const p=peer(remote);
    if(p.publicKey)throw Error("Для подключения по карточке запусти проверку на другом ПК.");
    // Alias and command are strictly bounded, including under cmd.exe on the Windows peer.
    const dest=address(alias||self.host);
    const opts=["ssh.exe","-T","-o","StrictHostKeyChecking=yes","-o","BatchMode=yes","-o","ConnectTimeout=6","-o","ForwardAgent=no","-o","ClearAllForwardings=yes","-o","UpdateHostKeys=no"];
    if(!alias){
        if(!/^[a-zA-Z0-9._-]+$/.test(self.user))throw Error("Для этого логина укажи псевдоним SSH.");
        opts.push("-p",String(peer(self).port||22),"-l",self.user);
    }
    const command=[...opts,dest,serverCommand(self)].join(" ");
    const child=spawn(sshExe,[...options(p),command],{windowsHide:true});
    return rpcTest(child,{},23000);
}
async function info(extensionRoot) {
    const ts=path.join(process.env.ProgramFiles,"Tailscale","tailscale.exe");
    const result={hostname:os.hostname(),user:os.userInfo().username,addresses:addresses(),cli:!!cliPath(extensionRoot),
        switcher:fs.existsSync(switchFile),client:fs.existsSync(sshExe),tailscale:fs.existsSync(ts),tail:{peers:[]}};
    await Promise.all([
        exec(ps,["-NoProfile","-NonInteractive","-EncodedCommand",ps64("$s=Get-Service sshd -ErrorAction SilentlyContinue;if($s){$s.Status.ToString()}else{'missing'}")])
            .then(s=>result.server=s).catch(()=>result.server="unknown"),
        result.tailscale&&exec(ts,["status","--json"],5000).then(text=>result.tail=tail(JSON.parse(text))).catch(()=>{}),
    ]);
    try {result.publicKey=publicPart(identity+".pub");result.serverKey=publicPart(path.join(process.env.ProgramData,"ssh","ssh_host_ed25519_key.pub"));}catch{}
    return result;
}
module.exports={reverse,info,check,diagnose,rpcTest,tcp};

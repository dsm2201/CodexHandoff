"use strict";
const path = require("node:path");
const fs = require("node:fs");
const os = require("node:os");
const {spawn,execFile} = require("node:child_process");
const {promisify}=require("node:util");
const {peer,load, key} = require("./model");
const win = process.env.SystemRoot || "C:\\Windows";
const sshExe = path.join(win,"System32","OpenSSH","ssh.exe");
const keygen = path.join(path.dirname(sshExe),"ssh-keygen.exe");
const ps = path.join(win,"System32","WindowsPowerShell","v1.0","powershell.exe");
const identity = path.join(os.homedir(),".ssh","codex_handoff_v1");
const switchRoot=path.join(process.env.APPDATA||os.homedir(),"Code","User","globalStorage","tahaluh.tahaluh-codex-account-switcher");
const switchFile=path.join(switchRoot,"bin","codex-account-profiles");
const publicPart = file => fs.existsSync(file) ? key(fs.readFileSync(file,"utf8")) : "";
const exec = async (exe,args,timeout=9000) => (await promisify(execFile)(exe,args,{windowsHide:true,timeout,maxBuffer:4*1024*1024})).stdout.trim();
const ps64 = text => Buffer.from(text,"utf16le").toString("base64");
async function makeKey() {
    fs.mkdirSync(path.dirname(identity),{recursive:true});
    if (fs.existsSync(identity) || fs.existsSync(identity+".pub")) {
        if (!fs.existsSync(identity) || !fs.existsSync(identity+".pub")) throw Error("Неполная пара ключей Handoff. Проверь папку .ssh. Ничего не перезаписано.");
    } else await exec(keygen,["-q","-t","ed25519","-C","codex-handoff","-f",identity,"-N",""]);
    return publicPart(identity+".pub");
}
function cliPath(root) {
    const dir=path.join(os.homedir(),".vscode","extensions");
    const find=folder=>path.join(folder,"bin","windows-x86_64","codex.exe");
    if (root && fs.existsSync(find(root))) return find(root);
    if (!fs.existsSync(dir)) return;
    return fs.readdirSync(dir).filter(x=>/^openai\.chatgpt-\d/.test(x)).sort((a,b)=>b.localeCompare(a,"en",{numeric:true})).map(x=>find(path.join(dir,x))).find(x=>fs.existsSync(x));
}
function selectedProfile() {
    const file=path.join(switchRoot,"accounts.json");
    if (!fs.existsSync(file)) return;
    const accounts=load(file,{}).accounts?.filter(a=>a.enabled && a.codexHome);
    const id=load(path.join(switchRoot,"selection.json"),{})?.accountId;
    return (accounts?.find(a=>a.id===id)||accounts?.[0])?.codexHome;
}
function localProcess(cfg,args,{probe=false,probeHome}={}) {
    const env={...process.env};
    delete env.ELECTRON_RUN_AS_NODE;
    let exe=cliPath(cfg.extensionRoot);
    if(!exe) throw Error("Официальный Codex для Windows x64 не найден.");
    if (cfg.mode==="switcher") {
        if(probe){
            const home=probeHome||selectedProfile();
            if (!home) throw Error("Выбери рабочий профиль в переключателе Codex.");
            env.CODEX_HOME=home;
            args=["-c","sqlite_home="+JSON.stringify(path.join(os.homedir(),".codex").replaceAll("\\","/")),"-c",'cli_auth_credentials_store="file"',...args];
        } else {
            if(!fs.existsSync(switchFile)) throw Error("Запускатель переключателя недоступен.");
            env.CODEX_ACCOUNT_PROFILES_NATIVE_INTEGRATION="1";
            env.CODEX_ACCOUNT_PROFILES_LAUNCHER_PID=String(process.pid);
            if (process.versions.electron) env.ELECTRON_RUN_AS_NODE="1";
            exe=process.execPath;
            args=[switchFile,...args];
        }
    }
    return spawn(exe,args,{env,windowsHide:true,stdio:args.includes("app-server")?"pipe":"inherit"});
}
// This same fixed command is used as the forced command on keys issued by the wizard.
// No original SSH command or user-provided script is evaluated.
function serverCommand(raw) {
    const {machine,mode,user}=peer(raw);
    const script = [
      "$ErrorActionPreference='Stop';$ProgressPreference='SilentlyContinue'",
      machine ? "if($env:COMPUTERNAME -ne '"+machine+"'){throw 'HANDOFF_MACHINE'}" : "",
      user && !user.includes("@") ? "if($env:USERNAME -ne '"+user+"'){throw 'HANDOFF_USER'}" : "",
      "$r=Join-Path $env:APPDATA 'Code\\User\\globalStorage\\tahaluh.tahaluh-codex-account-switcher'",
      "$x=Join-Path $r 'accounts.json';$opts=@()",
      "$e=Get-ChildItem (Join-Path $env:USERPROFILE '.vscode\\extensions') -Directory -Filter 'openai.chatgpt-*'|Where-Object {Test-Path ($_.FullName+'\\bin\\windows-x86_64\\codex.exe')}|Sort-Object {[version](($_.Name -split '-')[1])} -Descending|Select-Object -First 1",
      "if(!$e){throw 'HANDOFF_CODEX'}",
      mode==="switcher"?"if(!(Test-Path $x)){throw 'HANDOFF_SWITCHER'}":"",
      mode==="direct"?"": "if(Test-Path $x){"+
        "$s=Join-Path $r 'selection.json';$id=$null;if(Test-Path $s){$id=(Get-Content $s -Raw -Encoding UTF8|ConvertFrom-Json).accountId};"+
        "$a=@((Get-Content $x -Raw -Encoding UTF8|ConvertFrom-Json).accounts|Where-Object enabled);"+
        "$p=$a|Where-Object id -eq $id|Select-Object -First 1;if(!$p){$p=$a[0]};if(!$p){throw 'HANDOFF_SWITCHER'};"+
        "$env:CODEX_HOME=$p.codexHome;$db=(Join-Path $env:USERPROFILE '.codex').Replace('\\','/');$opts=@('-c',('sqlite_home=\"'+$db+'\"'))}".replaceAll('"','\\"'),
      "& ($e.FullName+'\\bin\\windows-x86_64\\codex.exe') @opts app-server"
    ].filter(Boolean).join("\n");
    return "powershell.exe -NoLogo -NoProfile -NonInteractive -EncodedCommand "+ps64(script);
}
function options(p, root) {
    const a=["-T","-o","BatchMode=yes","-o","StrictHostKeyChecking=yes","-o","ConnectTimeout=6","-o","ClearAllForwardings=yes","-o","ForwardAgent=no","-o","UpdateHostKeys=no","-o","ServerAliveInterval=20","-o","ServerAliveCountMax=2"];
    if (p.serverKey) {
        const name = p.port===22?p.host:"["+p.host+"]:"+p.port;
        const file=path.join(root,"host-"+require("node:crypto").createHash("sha256").update(name+" "+p.serverKey).digest("hex"));
        fs.mkdirSync(root,{recursive:true});
        const data=name+" "+p.serverKey+"\n";
        if (!fs.existsSync(file)) {try { fs.writeFileSync(file,data,{flag:"wx"}); } catch(e){if(e.code!=="EEXIST") throw e;}}
        if (fs.readFileSync(file,"utf8")!==data) throw Error("Запись ключа хоста повреждена.");
        a.push("-F","none","-i",identity,"-o","IdentitiesOnly=yes","-o","HostKeyAlgorithms=ssh-ed25519","-o",'UserKnownHostsFile="'+file.replaceAll("\\","/")+'"',"-o","GlobalKnownHostsFile=none");
    }
    if(p.port) a.push("-p",String(p.port));
    if(p.user) a.push("-l",p.user);
    return [...a,p.host];
}
function remoteProcess(raw,root) {
    const p=peer(raw);
    return spawn(sshExe,[...options(p,root),serverCommand(p)],{windowsHide:true});
}
async function resolveSSH(raw,root) {
    const p=peer(raw);
    if(p.serverKey)return p;
    const text=await exec(sshExe,["-G",...options(p,root)]);
    const read=k=>text.match(new RegExp("^"+k+" (.+)$","mi"))?.[1]?.trim();
    return {host:read("hostname"),port:Number(read("port")),user:read("user"),proxy:!!(read("proxycommand")||read("proxyjump"))};
}
module.exports={ps,ps64,exec,sshExe,keygen,identity,publicPart,makeKey,cliPath,serverCommand,localProcess,remoteProcess,options,resolveSSH,switchFile,selectedProfile};

"use strict";
const path=require("node:path"),fs=require("node:fs/promises");
const {latest,links,installRelease,newer}=require("./releases");
const interval=12*60*60*1000;
const autoKey="handoff.autoUpdate";
function createUpdates(vscode,context,render,getLang,service={latest,installRelease}) {
    const {workspace,commands,window,env,Uri}=vscode;
    const root=context.globalStorageUri.fsPath;
    const version=context.extension?.packageJSON.version||require("../package.json").version;
    const lock=path.join(root,"checking-release.lock");
    const cache=path.join(root,"release-status.json");
    const auto=()=>context.globalState.get(autoKey)!==false;
    let state={code:"idle"},working=false,disposed=false;
    const change=(code,fields={})=>{state={code,...fields};if(!disposed)render();};
    const enabled=()=>!disposed&&workspace.isTrusted&&process.platform==="win32"&&process.arch==="x64";
    async function check(manual=false,apply=false){
        if(!enabled()||working||(!manual&&!auto()))return;
        working=true;
        const mark=()=>{if(!disposed)render();};
        mark();
        let handle;
        try{
            await fs.mkdir(root,{recursive:true});
            const stats=await fs.stat(lock).catch(()=>null);
            if(stats&&Date.now()-stats.mtimeMs>30*60*1000)await fs.unlink(lock).catch(()=>{});
            try{handle=await fs.open(lock,"wx");}
            catch(e){if(e.code==="EEXIST")return change("busy");throw e;}
            const prev=await fs.readFile(cache,"utf8").then(JSON.parse).catch(()=>null);
            const at=Date.now();
            if(prev?.from===version&&prev.code==="installed"&&newer(prev.target,version)){
                return change("installed",{target:prev.target,at:prev.at});
            }
            if(!manual&&prev?.from===version&&prev.at<=at&&at-prev.at<interval&&["current","missing","rate","network","invalid"].includes(prev.code)){
                return change(prev.code,{at:prev.at});
            }
            const candidate=await service.latest(version);
            if(!enabled())return;
            if(!candidate)change("current",{at});
            else if(manual&&!apply)change("available",{at,target:candidate.version});
            else if(!manual&&!auto())return;
            else{
                change("installing",{target:candidate.version,at});
                await service.installRelease(candidate,root,async file=>{
                    if(!enabled()||(!manual&&!auto()))throw Object.assign(Error(),{reason:"idle"});
                    try{await commands.executeCommand("workbench.extensions.installExtension",Uri.file(file));}
                    catch{throw Object.assign(Error(),{reason:"failed"});}
                });
                change("installed",{at,target:candidate.version});
                if(!disposed)void window.showInformationMessage("Handoff "+candidate.version+" · "+(getLang()==="ru"?
                    "После завершения задач перезагрузи окно VS Code.":"Reload VS Code after your tasks finish."));
            }
        }catch(e){change(e.reason||"network",{at:Date.now()});}
        finally{
            if(handle){
                if(!disposed)await fs.writeFile(cache,JSON.stringify({...state,from:version})).catch(()=>{});
                await handle.close().catch(()=>{});
                await fs.unlink(lock).catch(()=>{});
            }
            working=false;mark();
        }
    }
    const start=setTimeout(()=>void check(),60000);
    const repeat=setInterval(()=>void check(),interval);
    start.unref?.();repeat.unref?.();
    context.subscriptions.push({dispose(){disposed=true;clearTimeout(start);clearInterval(repeat);}});
    return {
        model:()=>({...state,version,auto:auto(),working}),
        async action(m){
            if(!enabled())return;
            if(m.action==="link"&&Object.hasOwn(links,m.key))return env.openExternal(Uri.parse(links[m.key]));
            if(m.action==="updateAuto"){
                await context.globalState.update(autoKey,m.enabled===true);render();
                if(auto())await check();
            }
            if(m.action==="checkRelease")await check(true);
            if(m.action==="installRelease"&&state.code==="available")await check(true,true);
        }
    };
}
module.exports={createUpdates};

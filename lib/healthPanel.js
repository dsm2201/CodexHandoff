"use strict";
const path=require("node:path"),fs=require("node:fs"),os=require("node:os"),crypto=require("node:crypto");
const health=require("./health");
const {row,summarize,neutral}=health;
const {guide,copy}=require("./guide");

function activateHealth(vscode,context,ext,settings,{snapshot,probe}=health) {
    const {window,commands,workspace,env}=vscode;
    const root=context.globalStorageUri.fsPath;
    const bar=window.createStatusBarItem("codexHandoff.health",vscode.StatusBarAlignment.Left,12);
    bar.name="Codex Handoff";
    bar.command="codexHandoff.health";
    const results=new Map(),pending=new Set();
    let panel,job,disposed=false,previous,actions=new Map(),auto=false,next=0,lastAlert="";
    const pref="codexHandoff.healthLanguage";
    let lang=context.globalState.get(pref)||(env.language?.toLowerCase().startsWith("ru")?"ru":"en");
    let about=false;
    const updates=require("./updates").createUpdates(vscode,context,()=>refresh(true),()=>lang);
    function send(data){if(panel)void panel.webview.postMessage(data).then(undefined,()=>{});}
    function snapshotNow(){
        try {return snapshot({root,ext:ext(),cli:settings.read()});}
        catch{return {name:os.hostname(),notices:["broken"],targets:[]};}
    }
    function refresh(force=false) {
        if(disposed)return;
        if(!workspace.isTrusted||process.platform!=="win32"||process.arch!=="x64"){bar.hide();return;}
        const s=snapshotNow();
        const c=copy(lang),now=Date.now();
        const ttl=1000*workspace.getConfiguration("codexAccountProfiles").get("cacheTtlSeconds",60);
        const rows=s.targets.map(t=>row(t,results.get(t.key),pending.has(t.key),now,ttl));
        for(const k of results.keys())if(!rows.some(r=>r.key===k))results.delete(k);
        const summary=summarize(rows,s.notices);
        const warnings=summary.issues.length;
        const priority=rows.find(r=>!neutral.includes(r.issue)&&r.issue!=="ok");
        const queued=rows.find(r=>r.waiting);
        const stale=rows.some(r=>r.issue==="stale");
        const all=summary.total>0&&summary.total===summary.good&&s.applied;
        const icon=job?"sync~spin":warnings?"warning":queued?"watch":all?"check":stale?"history":"remote-explorer";
        bar.text="$("+icon+") Handoff"+(job?" …":warnings?" · "+warnings:all?" "+summary.good+"/"+summary.total:"")+(auto?" $(clock)":"");
        bar.tooltip=["Codex Handoff · "+c.status,
            ...s.notices.map(code=>guide(lang,code,{local:true}).title),
            ...[priority,queued].filter(Boolean).map(r=>[r.local?s.name:null,r.profile,guide(lang,r.issue,r).title].filter(Boolean).join(" · ")),
            auto?c.auto:null,stale?guide(lang,"stale").title:null,
            job?c.checking:all?c.ready:c.checkHint].filter(Boolean).join("\n");
        bar.color=warnings?new vscode.ThemeColor("list.warningForeground"):undefined;
        bar.show();
        const alert=priority?priority.key+"#"+priority.issue:"";
        if(!job){
            if(auto&&alert&&lastAlert!==alert&&!panel?.visible){
                const title=[priority.local?s.name:null,priority.profile,guide(lang,priority.issue,priority).title].filter(Boolean).join(" · ");
                void window.showWarningMessage("Handoff · "+title,c.title).then(button=>{if(button===c.title&&!disposed)open();});
            }
            lastAlert=alert;
        }
        if(!panel)return;
        const notices=s.notices.map(issue=>({key:"notice-"+issue,local:true,issue}));
        const model={name:s.name,applied:s.applied,busy:s.busy,lang,rows,notices,summary,checking:!!job,auto,about,release:updates.model()};
        const serial=JSON.stringify(model);
        if(!force&&previous===serial)return;
        previous=serial;
        actions=new Map();
        for(const r of [...notices,...rows]){
            const g=guide(lang,r.issue,r);
            actions.set(r.key,{...g,target:r.local?s.name:r.profile,profile:r.local?r.profile:r.loginLabel});
            r.guide=g;
            r.warn=!neutral.includes(r.issue)&&r.issue!=="ok";
        }
        send({kind:"render",...model,strings:c});
    }
    async function check(key,background=false){
        if(job||disposed||!workspace.isTrusted)return;
        const snapshot=snapshotNow();
        const queue=snapshot.targets.filter(t=>(!key||t.key===key)&&(!background||t.local||snapshot.applied));
        if(!key)next=Date.now()+300000;
        if(!queue.length)return refresh(true);
        const controller=new AbortController();
        job=controller;
        for(const t of queue)pending.add(t.key);
        refresh();
        try {
            const worker=async localQueue=>{
                while(localQueue.length&&!controller.signal.aborted){
                    const t=localQueue.shift();
                    const r=await probe(t,root,controller.signal);
                    if(!controller.signal.aborted)results.set(t.key,r);
                    pending.delete(t.key);refresh();
                }
            };
            // Only one local profile at a time. Never launch competing sign-ins.
            const remote=queue.filter(t=>!t.local);
            await Promise.all([worker(queue.filter(t=>t.local)),worker(remote),worker(remote)]);
        }finally{job=undefined;pending.clear();if(!key)next=Date.now()+300000;refresh(true);}
    }
    async function handle(m){
        if(!m||!workspace.isTrusted||disposed)return;
        const note=text=>send({kind:"note",text});
        const text=copy(lang);
        try{
            if(m.action==="start")return refresh(true);
            if(m.action==="lang"&&["ru","en"].includes(m.lang)){
                lang=m.lang;setTitle();refresh(true);await context.globalState.update(pref,lang);return;
            }
            if(m.action==="about"||m.action==="diagnostics"){about=m.action==="about";setTitle();refresh(true);return;}
            if(about&&["updateAuto","checkRelease","installRelease","link"].includes(m.action))return await updates.action(m);
            if(m.action==="auto"){
                auto=m.enabled===true;
                next=Date.now()+300000;refresh(true);
                if(auto&&!job)await check(null,true);
                return;
            }
            if(m.action==="cancel"){auto=false;job?.abort();return;}
            if(m.action==="all")return await check();
            if(m.action==="wizard")return await commands.executeCommand("codexHandoff.setup");
            const a=actions.get(m.key);
            if(!a)return;
            if(m.action==="retry")return await check(m.key);
            if(m.action==="copy"){
                const lines=[[a.target,a.profile,a.title].filter(Boolean).join(" · "),...a.steps.map((s,i)=>(i+1)+". "+s)];
                await env.clipboard.writeText(lines.join("\n"));note(text.copied);return;
            }
            if(m.action!=="repair"||!a.action||job)return;
            // Do not accept command IDs, shell commands or profile paths from the webview.
            const id={wizard:"codexHandoff.setup",auth:"codexAccountProfiles.reauthenticateAccount",
                profiles:"codexAccountProfiles.accountsView.focus",limits:"codexAccountProfiles.showLimits",
                open:"chatgpt.openSidebar",install:"extension.open"}[a.action];
            if(!id)return;
            if(a.action==="auth")note(text.reminder);
            await commands.executeCommand(id,...(a.action==="install"?["openai.chatgpt"]:[]));
        }catch{note(text.closed);}
    }
    function setTitle(){panel.title="Handoff · "+(about?(lang==="ru"?"О программе":"About"):copy(lang).title);}
    function open(showAbout=false){
        if(!workspace.isTrusted||process.platform!=="win32"||process.arch!=="x64")return;
        about=showAbout===true;
        if(panel){panel.reveal();setTitle();refresh(true);return;}
        const ui=path.join(context.extensionPath,"ui");
        panel=window.createWebviewPanel("codexHandoff.health","Handoff · "+copy(lang).title,vscode.ViewColumn.Active,
            {enableScripts:true,retainContextWhenHidden:true,localResourceRoots:[vscode.Uri.file(ui)]});
        setTitle();
        const view=panel.webview;
        const resource=name=>view.asWebviewUri(vscode.Uri.file(path.join(ui,name))).toString();
        panel.onDidDispose(()=>{if(!auto)job?.abort();panel=undefined;previous=undefined;actions.clear();});
        view.onDidReceiveMessage(handle);
        view.html=fs.readFileSync(path.join(ui,"health.html"),"utf8")
            .replaceAll("@nonce@",crypto.randomBytes(18).toString("base64")).replaceAll("@origin@",view.cspSource)
            .replace("@css@",resource("health.css")).replace("@js@",resource("health.js"));
    }
    const timer=setInterval(()=>{
        refresh();
        if(auto&&!disposed&&!job&&Date.now()>=next)void check(null,true).catch(()=>{auto=false;refresh(true);});
    },6000);
    context.subscriptions.push(bar,commands.registerCommand("codexHandoff.health",open),
        commands.registerCommand("codexHandoff.about",()=>open(true)),
        workspace.onDidChangeConfiguration(e=>{if(e.affectsConfiguration("chatgpt.cliExecutable"))refresh(true);}),
        {dispose(){disposed=true;clearInterval(timer);job?.abort();panel?.dispose();}});
    refresh();
}
module.exports={activateHealth};


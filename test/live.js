// Opt-in. Use only a temporary runtime with existing, explicitly trusted SSH aliases.
const {stage,discoverLegacy,hydrateLegacy}=require("../lib/setup");
const {check,info}=require("../lib/check");
const {spawn}=require("node:child_process");
const {createInterface}=require("node:readline");
const path=require("node:path"),fs=require("node:fs"),os=require("node:os");
const assert=require("node:assert/strict");
async function main(){
    const root=fs.mkdtempSync(path.join(os.tmpdir(),"Handoff live "));
    const snapshot=await info();
    const peers=await hydrateLegacy(discoverLegacy(),root);
    assert.ok(peers.length);
    const config={mode:"switcher",remotes:peers};
    const checks=await Promise.all([check(config,root,true),...peers.map(p=>check(p,root))]);
    console.log("App server checks:",checks.map(c=>c.ok||c.error));
    const file=stage(root,config,path.join(process.env.LOCALAPPDATA,"Programs","Microsoft VS Code","Code.exe"));
    console.log("Tailscale Windows devices",snapshot.tail.peers.length,"launcher in temporary folder");
    const child=spawn(file,["app-server"],{windowsHide:true,cwd:path.dirname(file)});
    const timeout=setTimeout(()=>{child.kill();process.exitCode=2;console.log("Timeout");},35000);
    child.stderr.on("data",b=>{if(/(SyntaxError|not found|Error:|ENOENT|Cannot find)/.test(b.toString())) console.log("Launch error",b.toString().slice(0,200));});
    child.stdin.on("error",()=>{});
    const send=(id,method,params)=>child.stdin.write(JSON.stringify({id,method,params})+"\n");
    let complete=false;
    const pending=new Map();
    const finish=()=>{complete=true;child.stdin.end();};
    createInterface({input:child.stdout}).on("line",s=>{
        const m=JSON.parse(s);
        if(m.method)return;
        if(m.error){console.log("RPC failed",m.id,m.error.code);process.exitCode=1;return finish();}
        if(m.id===1){send(undefined,"initialized");send(2,"thread/list",{limit:30,archived:false});}
        if(m.id===2) {
            const rows=m.result.data;
            let i=2;
            for(const p of peers) {
                const found=rows.find(x=>x.name?.endsWith(" · "+p.name));
                if(!found){console.log("Missing peer",p.name);process.exitCode=1;continue;}
                pending.set(++i,{id:found.id,name:p.name});
                send(i,"thread/read",{threadId:found.id,includeTurns:false});
            }
            console.log("Local rows present",rows.some(x=>!peers.some(p=>x.name?.endsWith(" · "+p.name))));
            if(!pending.size) finish();
        } else if(pending.has(m.id)) {
            const p=pending.get(m.id);
            const match=m.result.thread.id===p.id && m.result.thread.name.endsWith(" · "+p.name);
            if(!match) process.exitCode=1;
            console.log("Remote metadata",p.name,match);
            pending.delete(m.id);
            if(!pending.size)finish();
        }
    });
    child.on("close",code=>{
        clearTimeout(timeout);
        if(!complete||code)process.exitCode=1;
        console.log("Launcher exit",code);
        fs.rmSync(root,{recursive:true,force:true});
    });
    send(1,"initialize",{clientInfo:{name:"handoff_smoke",version:"0.3.0"}});
}
main().catch(e=>{console.error(e.message);process.exitCode=1;});

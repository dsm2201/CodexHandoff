"use strict";
// Launch a throwaway VS Code instance. Supply an older VSIX built by you and the signed candidate.
// Only the two GitHub downloads and release metadata are replaced by local files.
const fs=require("node:fs"),path=require("node:path"),os=require("node:os");
const {spawnSync,spawn}=require("node:child_process");
const assert=require("node:assert/strict");
const root=fs.mkdtempSync(path.join(os.tmpdir(),"handoff-isolated-"));
const editor=path.join(process.env.LOCALAPPDATA,"Programs","Microsoft VS Code","Code.exe");
const flags=["--user-data-dir",path.join(root,"data"),"--extensions-dir",path.join(root,"extensions")];
const older=path.resolve(process.argv[2]);
const version=require("../package.json").version;
const candidate=path.resolve(__dirname,"..","..","release","codex-handoff-"+version+".vsix");
const fixture=path.join(root,"fixture");
const report=path.join(root,"test.json");
const env={...process.env};
for(const k of Object.keys(env))if(k.startsWith("VSCODE_")||k==="ELECTRON_RUN_AS_NODE")delete env[k];
const bin=path.dirname(editor);
const stamp=fs.readFileSync(path.join(bin,"bin","code.cmd"),"utf8").match(/\\([a-f0-9]+)\\resources\\app\\out\\cli\.js/i)?.[1];
const result=spawnSync(editor,[path.join(bin,stamp||"","resources","app","out","cli.js"),...flags,"--install-extension",older],{
    env:{...env,ELECTRON_RUN_AS_NODE:"1"},windowsHide:true,encoding:"utf8",timeout:30000});
assert.equal(result.status,0,result.stderr);
fs.mkdirSync(fixture);
const index=path.join(root,"extensions","extensions.json");
const current=()=>JSON.parse(fs.readFileSync(index)).find(x=>x.identifier.id==="dsm2201.codex-handoff")?.version;
const previous=current();
assert.ok(require("../lib/releases").newer(version,previous));
fs.writeFileSync(path.join(fixture,"package.json"),JSON.stringify({name:"update-test",version:previous,publisher:"test",engines:{vscode:"^1.96.0"},activationEvents:["onStartupFinished"],main:"./test.js"}));
function testExtension(opts){
    const vs=require("vscode"),fs=require("fs");
    exports.activate=async function(ctx){
        try{
            const release=require(opts.lib+"/releases");
            const get=async url=>{
                const name="codex-handoff-"+opts.version+".vsix";
                if(url.endsWith("/latest"))return Buffer.from(JSON.stringify({
                    draft:false,prerelease:false,tag_name:"v"+opts.version,
                    assets:[name,name+".sig"].map(n=>({name:n,state:"uploaded",size:fs.statSync(opts.candidate+n.slice(name.length)).size,
                        browser_download_url:release.links.releases+"/download/v"+opts.version+"/"+n}))
                }));
                return fs.readFileSync(opts.candidate+(url.endsWith(".sig")?".sig":""));
            };
            const service={latest:v=>release.latest(v,get),installRelease:(a,b,c)=>release.installRelease(a,b,c,get)};
            const updates=require(opts.lib+"/updates").createUpdates(vs,ctx,()=>{},()=>"en",service);
            await updates.action({action:"updateAuto",enabled:true});
            fs.writeFileSync(opts.report,JSON.stringify(updates.model()));
        }catch(e){fs.writeFileSync(opts.report,JSON.stringify({error:e.message}));}
    };
}
fs.writeFileSync(path.join(fixture,"test.js"),"("+testExtension.toString()+")("+JSON.stringify({lib:path.resolve(__dirname,"../lib"),candidate,version,report})+");");
console.log("root="+root,"from",previous,"to",version);
const cli=spawn(editor,[...flags,"--new-window","--skip-welcome","--skip-release-notes","--disable-updates","--extensionDevelopmentPath="+fixture],{env,windowsHide:true,stdio:"ignore"});
let elapsed=0;
const poll=setInterval(()=>{
    if(!fs.existsSync(report)&&++elapsed<55)return;
    clearInterval(poll);
    const status=fs.existsSync(report)?JSON.parse(fs.readFileSync(report)):{error:"timed out"};
    console.log("Update result",status,"installed",current());
    if(status.code!=="installed"||current()!==version)process.exitCode=1;
    // Close only this disposable instance, identified by PID and user-data directory.
    spawnSync("powershell.exe",["-NoProfile","-NonInteractive","-Command",
        "$p=Get-CimInstance Win32_Process -Filter 'ProcessId="+cli.pid+"'; if($p.Name -eq 'Code.exe' -and $p.CommandLine.Contains($env:HANDOFF_SMOKE_ROOT)){(Get-Process -Id $p.ProcessId).CloseMainWindow()}"],
        {env:{...env,HANDOFF_SMOKE_ROOT:root},windowsHide:true,timeout:10000});
    cli.unref();
},1000);

"use strict";
const {test}=require("node:test");
const assert=require("node:assert/strict");
const crypto=require("node:crypto");
const fs=require("node:fs/promises"),os=require("node:os"),path=require("node:path");
const {download,select,installRelease,newer,latest}=require("../lib/releases");
const {createUpdates}=require("../lib/updates");
const id="dsm2201.codex-handoff",version="1.2.3",name="codex-handoff-"+version+".vsix";
const bytes=Buffer.from("fake test payload");
const digest=crypto.createHash("sha256").update(bytes).digest("hex");
const release=()=>({draft:false,prerelease:false,tag_name:"v"+version,assets:[name,name+".sig"].map(n=>({
    name:n,browser_download_url:"https://github.com/dsm2201/CodexHandoff/releases/download/v"+version+"/"+n,
    state:"uploaded",size:n===name?bytes.length:384,digest:n===name?"sha256:"+digest:null
}))});
async function temp(t){
    const root=await fs.mkdtemp(path.join(os.tmpdir(),"handoff-release-"));
    t.after(()=>fs.rm(root,{recursive:true,force:true}));
    return root;
}
test("Updates require strictly newer stable tags and the exact fixed GitHub assets",async()=>{
    assert.ok(newer("0.10.0","0.9.9"));
    assert.equal(select(release(),version),null);
    assert.equal(select(release(),"2.0.0"),null);
    for(const bad of [{draft:true},{prerelease:true},{assets:[]},{tag_name:"v01.0.0"},{tag_name:"v0.5.1-rc"},{tag_name:"v../../evil"}]){
        assert.throws(()=>select({...release(),...bad},"0.4.0"),/invalid/);
    }
    const r=release();
    r.assets[0].browser_download_url="https://github.com/other/other";
    assert.throws(()=>select(r,"0.4.0"),/invalid/);
    const ok=await latest("0.4.0",async url=>{
        assert.equal(url,"https://api.github.com/repos/dsm2201/CodexHandoff/releases/latest");
        return Buffer.from(JSON.stringify(release()));
    });
    assert.equal(ok.version,version);
});
test("Refuse off-site redirects, oversized replies and GitHub errors",async()=>{
    const u="https://github.com/";
    for(const target of ["http://github.com","https://github.com.fake.test","https://127.0.0.1","https://user:pass@github.com","https://github.com:9090"]){
        let n=0;
        await assert.rejects(download(u,64,async()=>{n++;return Response.redirect(target,302);}),/invalid/);
        assert.equal(n,1);
    }
    await assert.rejects(download(u,2,async()=>new Response("bad")),/invalid/);
    for(const [status,err] of [[404,"missing"],[403,"rate"],[500,"network"]]){
        await assert.rejects(download(u,64,async()=>new Response("",{status})),new RegExp(err));
    }
});
test("Only a valid signed package reaches VS Code. No residue on success or failure",async t=>{
    const dir=await temp(t);
    const {publicKey,privateKey}=crypto.generateKeyPairSync("rsa",{modulusLength:3072});
    const sig=crypto.sign("sha256",Buffer.from(id+"\n"+version+"\n"+digest+"\n"),privateKey);
    const candidate=select(release(),"0.4.0");
    const reader=async url=>url.endsWith(".sig")?sig:bytes;
    let hits=0;
    const run=async file=>{hits++;assert.deepEqual(await fs.readFile(file),bytes);};
    await installRelease(candidate,dir,run,reader,publicKey);
    await assert.rejects(installRelease(candidate,dir,run,reader),/invalid/);
    await assert.rejects(installRelease({...candidate,version:"0.5.2"},dir,run,reader,publicKey),/invalid/);
    await assert.rejects(installRelease(candidate,dir,run,async u=>u.endsWith(".sig")?sig:Buffer.alloc(bytes.length),publicKey),/invalid/);
    await assert.rejects(installRelease(candidate,dir,()=>{throw Error("rejected");},reader,publicKey),/rejected/);
    assert.equal(hits,1);assert.deepEqual(await fs.readdir(dir),[]);
});
test("Explicit checks do not install. Automatic updates respect opt-out and other windows", {skip:process.platform!=="win32"},async t=>{
    const root=await temp(t),calls=[];
    const context={globalStorageUri:{fsPath:root},globalState:new Map(),subscriptions:[],extension:{packageJSON:{version:"0.4.0"}}};
    context.globalState.update=context.globalState.set;
    const vs={workspace:{isTrusted:true},window:{showInformationMessage(){}},Uri:{file:f=>f},env:{},commands:{executeCommand:async(...a)=>calls.push(a)}};
    const service={latest:async()=>({version}),installRelease:async(c,root,install)=>install("trusted.vsix")};
    const panel=createUpdates(vs,context,()=>{},()=>"en",service);
    t.after(()=>context.subscriptions.forEach(d=>d.dispose()));
    await panel.action({action:"updateAuto",enabled:false});
    assert.equal(panel.model().auto,false);
    await panel.action({action:"checkRelease"});
    assert.equal(panel.model().code,"available");assert.equal(calls.length,0);
    await panel.action({action:"link",key:"file:///untrusted"});
    await panel.action({action:"updateAuto",enabled:true});
    assert.equal(panel.model().code,"installed");
    assert.deepEqual(calls,[["workbench.extensions.installExtension","trusted.vsix"]]);
    await panel.action({action:"checkRelease"});
    assert.equal(calls.length,1);
});

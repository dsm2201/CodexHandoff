"use strict";
const {test}=require("node:test");
const assert=require("node:assert/strict");
const {spawn}=require("node:child_process");
const {createInterface}=require("node:readline");
const path=require("node:path"),fs=require("node:fs"),os=require("node:os");
function prepareRouter(dir,config){
    // Exercise production staging when a build is available. The RPC fixture
    // itself only runs JS and should work immediately after a clean clone.
    if(fs.existsSync(path.resolve(__dirname,"../assets/CodexHandoff.exe"))){
        return path.dirname(require("../lib/setup").stage(dir,config));
    }
    for(const file of ["run.js","router.js"]){
        fs.copyFileSync(path.resolve(__dirname,"../lib",file),path.join(dir,file));
    }
    fs.writeFileSync(path.join(dir,"config.json"),JSON.stringify(config));
    return dir;
}
function harness(t){
    const dir=fs.mkdtempSync(path.join(os.tmpdir(),"Handoff rpc "));
    const runtime=prepareRouter(dir,{mode:"direct",remotes:[{name:"Рабочий"},{name:"Спит"}]});
    fs.writeFileSync(path.join(runtime,"transport.js"),[
        'const {spawn}=require("node:child_process");',
        'const start=label=>spawn(process.execPath,[require("node:path").join(__dirname,"fake.js"),label],{windowsHide:true});',
        'exports.localProcess=()=>start("local");exports.remoteProcess=p=>start(p.name);'
    ].join("\n"));
    fs.writeFileSync(path.join(runtime,"fake.js"),[
        'const label=process.argv[2];if(label==="Спит")process.exit(1);',
        'const tell=m=>console.log(JSON.stringify(m));',
        'require("node:readline").createInterface({input:process.stdin}).on("line",s=>{',
        'const {id,method,params:p,result}=JSON.parse(s);if(id==null)return;',
        'if(!method)return tell({method:"ack",params:{threadId:label,id,answer:result}});',
        'if(method==="thread/list")return tell({id,result:{data:[{id:label+(p.cursor?"2":""),cwd:label,name:"Чат",updatedAt:2}],nextCursor:(!p.cursor&&label!=="local")?"token":null}});',
        'if(method==="turn/start")tell({id:42,method:"request",params:{threadId:p.threadId}});',
        'tell({id,result:{label,cwd:p?.cwd}});});'
    ].join("\n"));
    const child=spawn(process.execPath,[path.join(runtime,"run.js"),"app-server"],{windowsHide:true});
    const pending=[],messages=[];
    const lines=createInterface({input:child.stdout});
    lines.on("line",s=>pending.length?pending.shift()(JSON.parse(s)):messages.push(JSON.parse(s)));
    const next=()=>messages.length?Promise.resolve(messages.shift()):new Promise(resolve=>pending.push(resolve));
    const send=m=>child.stdin.write(JSON.stringify(m)+"\n");
    t.after(async()=>{
        if(child.exitCode==null)await new Promise(r=>{child.on("exit",r);child.stdin.end();});
        fs.rmSync(dir,{recursive:true,force:true,maxRetries:5,retryDelay:120});
    });
    let count=0;
    async function rpc(method,params={}) {
        send({method,id:++count,params});
        const m=await next();
        assert.equal(m.id,count);
        return m.result;
    }
    return {send,next,rpc};
}
test("Offline peer, native list, independent pagination, cwd and approval roundtrip",{timeout:15000},async t=>{
    const {rpc,send,next}=harness(t);
    assert.equal((await rpc("initialize")).label,"local");
    const page=await rpc("thread/list",{cwd:"local"});
    assert.deepEqual(page.data.map(r=>r.name),["Чат","Чат · Рабочий"]);
    assert.ok(page.nextCursor);
    const page2=await rpc("thread/list",{cursor:page.nextCursor});
    assert.equal(page2.nextCursor,null);assert.equal(page2.data[0].id,"Рабочий2");
    const remote=await rpc("thread/resume",{threadId:"Рабочий",cwd:"bad"});
    assert.equal(remote.label,"Рабочий");assert.equal(remote.cwd,undefined);
    assert.equal((await rpc("thread/start")).label,"local");
    send({id:100,method:"turn/start",params:{threadId:"Рабочий",cwd:"bad"}});
    const approval=await next();
    assert.match(approval.id,/^handoff-approval:/);
    assert.equal((await next()).result.cwd,"Рабочий");
    send({id:approval.id,result:"decline"});
    const ack=await next();
    assert.equal(ack.params.id,42);assert.equal(ack.params.answer,"decline");
    assert.equal(ack.params.threadId,"Рабочий");
});

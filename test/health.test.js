"use strict";
const {test}=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const {spawn}=require("node:child_process");
const {rpcTest}=require("../lib/check");
const {reason}=require("../lib/diagnose");
const {row,summarize,snapshot,runtime}=require("../lib/health");
const {guide,copy}=require("../lib/guide");
const {save}=require("../lib/model");
function temp(t){
    const dir=fs.mkdtempSync(path.join(os.tmpdir(),"handoff-health-"));
    t.after(()=>fs.rmSync(dir,{recursive:true,force:true,maxRetries:4,retryDelay:120}));return dir;
}
const expected={revoked:"401 your refresh token was revoked",expired:"401 token_expired",login:"401 Unauthorized",denied:"403 Forbidden",
    limited:"429 Too many requests",dns:"Could not resolve",offline:"Connection refused",hostKey:"Host key verification failed",
    sshKey:"Permission denied (publickey)",noCodex:"HANDOFF_CODEX",wrongHost:"HANDOFF_MACHINE",noProfiles:"HANDOFF_SWITCHER",timeout:"timed out"};
test("Classifies login, connectivity and SSH trust failures without suggesting the wrong repair",()=>{
    for(const [code,s] of Object.entries(expected))assert.equal(reason(s),code);
    assert.equal(reason("unknown"),"unavailable");
    for(const c of [...Object.keys(expected),"mismatch","switchFailed","switchTimeout","noUsage","exhausted","account","catalog","usage","stale","cached","setup","broken","conflict","noSSH","ssh","cancelled","network","queued","unavailable","unchecked"]){
        for(const local of [false,true]){
            const ru=guide("ru",c,{local,profile:"Test"}),en=guide("en",c,{local,profile:"Test"});
            assert.ok(ru.steps.length&&en.steps.length,c);
            assert.notEqual(ru.title,en.title);
            assert.doesNotMatch(JSON.stringify(en),/[а-яё]/i,c);
            if(!local)assert.ok(!["auth","open","limits","install","profiles"].includes(en.action));
            if(en.action)assert.ok(copy("ru")[en.action]&&copy("en")[en.action]);
        }
    }
    assert.equal(guide("en","expired",{local:true,profile:"Test"}).action,"auth");
    assert.equal(guide("ru","revoked",{local:true}).action,"open");
    assert.equal(guide("ru","switchTimeout",{local:true,profile:"A"}).action,"profiles");
});
function fake(mode){
    const script=[
      'const send=x=>console.log(JSON.stringify(x));',
      'const mode=process.argv[1];',
      'require("node:readline").createInterface({input:process.stdin}).on("line",s=>{',
      'const {id,method}=JSON.parse(s);if(!id)return;',
      'if(method==="initialize")return send({id,result:{}});',
      'if(method==="account/read")return send({id,result:{account:mode==="missing"?null:{type:mode==="api"?"apiKey":"chatgpt",email:"name@private.test"},requiresOpenaiAuth:true}});',
      'if(method==="thread/list")return send({id,result:{data:[{title:"chat-secret"}]}});',
      'if(method!=="account/rateLimits/read")return process.exit(1);',
      'if(mode==="stall")return;',
      'if(mode==="bad")return send({id,error:{message:"401 refresh token was revoked secret-detail"}});',
      'send({id,result:{rateLimits:{primary:{usedPercent:mode==="zero"?100:21,windowDurationMins:300,resetsAt:1900000000},secondary:{usedPercent:23,windowDurationMins:10080}}}});});'
    ].join("\n");
    return spawn(process.execPath,["-e",script,mode],{windowsHide:true});
}
test("Live check does not confuse list success with valid online sign-in or leak raw replies",async()=>{
    for(const [mode,issue] of [["bad","revoked"],["ok",undefined],["missing","login"],["api","noUsage"],["zero","exhausted"]]){
        const r=await rpcTest(fake(mode),{},4000,{deep:true});
        assert.equal(r.issue,issue);assert.equal(r.ok,!issue);
        if(mode==="bad")assert.ok(r.catalog&&r.login&&!r.usage);
        if(mode==="ok")assert.deepEqual(r.windows.map(w=>w.remaining),[79,77]);
        assert.doesNotMatch(JSON.stringify(r),/private.test|name@|secret/);
    }
    const a=await rpcTest(fake("ok"),{},4000,{deep:true,email:"other@domain.test"});
    assert.equal(a.issue,"mismatch");
    const tagged=await rpcTest(fake("ok"),{},4000,{deep:true,labelFor:()=>"Office"});
    assert.equal(tagged.loginLabel,"Office");
    const basic=await rpcTest(fake("bad"));
    assert.equal(basic.ok,true);
    assert.equal(basic.loginLabel,undefined);
});
test("Cancellation closes the probe and never records a successful reply",async()=>{
    const a=new AbortController(),child=fake("stall");
    const ended=new Promise(resolve=>child.once("close",resolve));
    const result=rpcTest(child,{},4000,{deep:true,signal:a.signal});
    a.abort();assert.equal((await result).issue,"cancelled");await ended;
});
test("Host-specific switch result, queue and rollback do not change the confirmed profile",t=>{
    const dir=temp(t),now=Date.now();
    const write=(file,x)=>save(path.join(dir,file+".json"),{runtimeId:"hostA",...x});
    write("launcher",{accountId:"A",updatedAt:now,activeTurns:true});write("current-account",{accountId:"A"});
    write("switch-result",{accountId:"B",success:false,completedAt:now,error:"conversation restoration timed out"});
    let v=runtime(dir,now);assert.equal(v.active,"A");assert.equal(v.failed,"B");assert.equal(v.busy,true);
    write("switch-request",{accountId:"C"});v=runtime(dir,now);assert.equal(v.waiting,"C");assert.equal(v.failed,undefined);
    write("launcher",{accountId:"C",runtimeId:"hostB",updatedAt:now});v=runtime(dir,now);
    assert.equal(v.active,undefined);assert.equal(v.waiting,undefined);assert.equal(v.failed,undefined);
    assert.deepEqual(runtime(dir,now+25000),{});
});
test("Direct and multi-profile installs, disabled entries and masks",t=>{
    const dir=temp(t);
    const opts={root:dir,store:dir,cachePath:path.join(dir,"empty"),ext:"mock"};
    assert.equal(snapshot(opts).targets[0].key,"direct");
    save(path.join(dir,"accounts.json"),{accounts:[{id:"A",name:"name@private.test",enabled:true,codexHome:dir,email:"name@private.test"},{id:"B",enabled:false,codexHome:dir}]});
    const s=snapshot(opts);
    assert.equal(s.targets.length,1);const safe=row(s.targets[0],null,false);
    assert.doesNotMatch(JSON.stringify(safe),/private.test|codexHome|handoff-health-/);
    const file=path.join(dir,"versions","v1","CodexHandoff.exe");
    save(path.join(dir,"rollback.json"),{file});save(file,{});
    save(path.join(path.dirname(file),"config.json"),{mode:"direct",remotes:[{host:"foo"},{host:"bar",enabled:false}]});
    assert.ok(snapshot(opts).notices.includes("conflict"));
    const direct=snapshot({...opts,cli:file});
    assert.deepEqual(direct.targets.map(x=>x.key==="direct"),[true,false]);
    assert.ok(direct.applied&&!direct.switcher);
});
test("Windows drive letter casing is equivalent but a different launcher still conflicts",{skip:process.platform!=="win32"},t=>{
    const dir=temp(t);
    const file=path.join(dir,"versions","v1","CodexHandoff.exe");
    save(file,{});
    save(path.join(path.dirname(file),"config.json"),{mode:"direct",remotes:[]});
    const opts={root:dir.toUpperCase(),cli:file,ext:"mock"};
    save(path.join(dir,"rollback.json"),{file:file[0].toLowerCase()+file.slice(1)});
    assert.equal(snapshot(opts).applied,true);
    assert.deepEqual(snapshot(opts).notices,[]);
    assert.deepEqual(snapshot({...opts,cli:file+".new"}).notices,["conflict"]);
});
test("Old or missing data is never green and cannot hide sign-in errors",()=>{
    const now=Date.now(),target={key:"id",profile:"Desk",local:true,cache:{windows:[],at:now}};
    const r=result=>row(target,result,false,now);
    assert.equal(r().issue,"cached");assert.equal(r({at:now-600000,ok:true}).issue,"stale");
    const bad=r({at:now-600000,issue:"revoked"});assert.equal(bad.issue,"revoked");
    const summary=summarize([r(),bad,r({at:now,ok:true})],[]);
    assert.deepEqual(summary,{issues:["revoked"],good:1,total:3});
});


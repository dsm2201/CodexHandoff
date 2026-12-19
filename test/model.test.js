"use strict";
const {test}=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs"),path=require("node:path"),os=require("node:os");
const {spawn,execFileSync}=require("node:child_process");
const {environment,peer,card,tail,fingerprint,instructions,plan,readPlan,load,save}=require("../lib/model");
const {options,sshExe,keygen,serverCommand,ps,ps64}=require("../lib/transport");
const {rpcTest,diagnose}=require("../lib/check");
const {rollback,request}=require("../lib/setup");
function temp(t){
    const dir=fs.mkdtempSync(path.join(os.tmpdir(),"Handoff tests "));
    t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
    return dir;
}
const sample=n=>"ssh-ed25519 "+Buffer.concat([Buffer.from("0000000b7373682d6564323535313900000020","hex"),Buffer.alloc(32,n)]).toString("base64");
const a={id:"a",...peer({host:"192.0.2.1",name:"Ноутбук",user:"anna",machine:"LAPTOP",port:22})};
const b={id:"b",...peer({host:"192.0.2.2",name:"Рабочий ПК",user:"alex",machine:"PC",port:2222,publicKey:sample(2),serverKey:sample(3)})};
const c={id:"c",...peer({name:"Другой",host:"alias",machine:"OFFICE"}),aliasHost:"192.0.2.3"};
test("Cards include only validated fields; no arbitrary commands or secret fields",()=>{
    const data={...b,format:"handoff-peer-1",password:"bad",command:"bad",granted:true};
    assert.deepEqual(card(JSON.stringify(data)),peer(b));
    for (const [k,v] of Object.entries({serverKey:sample(2),host:"-x",name:"<svg/>",publicKey:"ssh-rsa xxx",user:"x;echo",machine:"X'&",port:0}))
        assert.throws(()=>card(JSON.stringify({...data,[k]:v})));
    assert.throws(()=>card('{"format":"handoff-peer-1"}'));
});
test("Duplicate names, SSH injection, bogus IP and duplicate keys blocked",()=>{
    for(const host of ["-V","a@b","$(a)","a\ncmd","999.1.1.1","1.2.3","x /bad"])assert.throws(()=>peer({host}));
    assert.throws(()=>environment(a,[b,{...c,name:"ноутбук"}]));
    assert.throws(()=>environment(a,[b,{...c,publicKey:b.publicKey}]));
    assert.doesNotThrow(()=>environment(a,[b,c]));
});
test("Tailscale discovery omits non-Windows, invalid names and sorts by online",()=>{
    const item={HostName:"Office",OS:"windows",TailscaleIPs:["::1","192.0.2.1"],Online:true};
    const result=tail({Self:item,BackendState:"Running",Peer:{a:{...item,Online:false},b:item,c:{...item,OS:"ios"},d:{...item,HostName:"a&&cmd"}}});
    assert.equal(result.peers.length,2);assert.equal(result.peers[0].online,true);
    assert.equal(result.self.host,"192.0.2.1");
});
test("Plans target one PC and never transfer pinned keys, account tokens or trust",()=>{
    const env=environment(a,[{...b,session:"test-secret",granted:true},c]);
    const texts=[a,b,c].map(x=>instructions(x.id,env));
    assert.equal(new Set(texts).size,3);
    const code=plan("b",env);
    assert.ok(texts[1].includes("vscode://dsm2201.codex-handoff/setup?plan="+code));
    const msg=texts.join(" ")+Buffer.from(code,"base64url").toString();
    assert.doesNotMatch(msg,/ssh-ed25519|test-secret|granted/);
    const sys={hostname:"pc",user:"Alex",addresses:[]};
    assert.throws(()=>readPlan(code,{...sys,user:"bob"}));
    assert.throws(()=>readPlan(code,{...sys,hostname:"other"}));
    const parsed=readPlan(code,sys);
    assert.equal(parsed.peers[1].host,c.aliasHost);
    assert.ok(parsed.peers.every(p=>!p.publicKey));
    assert.throws(()=>readPlan("abc@",sys));
});
test("SSH host pinning, alternate port and Windows OpenSSH argument parsing",t=>{
    const dir=temp(t),args=options(b,dir);
    const text=execFileSync(sshExe,["-G",...args],{encoding:"utf8",windowsHide:true,stdio:["ignore","pipe","pipe"]});
    assert.match(text,/stricthostkeychecking (true|yes)/i);
    assert.match(text,/identitiesonly (true|yes)/i);
    assert.match(text,/port 2222/);
    const file=path.join(dir,fs.readdirSync(dir)[0]);
    assert.equal(fs.readFileSync(file,"utf8"),"[192.0.2.2]:2222 "+b.serverKey+"\n");
    fs.writeFileSync(file,"incorrect");assert.throws(()=>options(b,dir));
});
test("OpenSSH Ed25519 public fingerprint matches ssh-keygen in a disposable directory",t=>{
    const file=path.join(temp(t),"demo");
    execFileSync(keygen,["-q","-t","ed25519","-f",file,"-N",""],{windowsHide:true});
    const k=fs.readFileSync(file+".pub","utf8");
    const fp=execFileSync(keygen,["-lf",file+".pub"],{windowsHide:true,encoding:"utf8"});
    assert.ok(fp.includes(fingerprint(k)));
});
test("Windows command syntax, no external command interpolation, forced server bound to user",()=>{
    const q=request("allow",a,b);
    assert.equal(q.ip,b.host);assert.equal(q.port,a.port);
    assert.equal(q.command,serverCommand(a));
    const script=Buffer.from(q.command.split(" ").pop(),"base64").toString("utf16le");
    assert.match(script,/HANDOFF_USER/);assert.match(script,/HANDOFF_MACHINE/);
    assert.doesNotMatch(script,/SSH_ORIGINAL_COMMAND/);
    assert.ok(q.command.length<7600);
    const parser="$e=$null;$t=$null;[System.Management.Automation.Language.Parser]::ParseFile('"+path.join(__dirname,"..","scripts","access.ps1").replaceAll("'","''")+"',[ref]$t,[ref]$e)|Out-Null;if($e){exit 1}";
    execFileSync(ps,["-NonInteractive","-NoProfile","-EncodedCommand",ps64(parser)],{windowsHide:true});
});
test("No login and stalled RPC fail without output of private data",async()=>{
    const child=spawn(process.execPath,["-e","process.stdin.on('data',()=>console.log(JSON.stringify({id:++n,result:n===1?{}:{account:null,requiresOpenaiAuth:true,private:'anything'}})));let n=0;"],{windowsHide:true});
    const result=await rpcTest(child);
    assert.equal(result.ok,false);assert.equal(result.rpc,true);assert.match(result.error,/войди/);
    assert.doesNotMatch(JSON.stringify(result),/anything/);
    const stall=spawn(process.execPath,["-e","process.stdin.resume()"],{windowsHide:true});
    assert.equal((await rpcTest(stall,{},30)).ok,false);
    assert.match(diagnose("REMOTE HOST IDENTIFICATION HAS CHANGED"),/изменился/);
    assert.match(diagnose("Permission denied"),/ключ/);
});
test("Rollback restores undefined, null or a custom file and protects later external edits",async t=>{
    const dir=temp(t),file=path.join(dir,"rollback.json");
    let current="third party";
    const settings={read:()=>current,set:x=>current=x};
    for (const old of [undefined,null,__filename]) {
        save(file,{file:"ours",old,unset:old===undefined,previous:null});
        await assert.rejects(rollback(dir,settings));current="ours";
        await rollback(dir,settings);assert.equal(current,old);assert.equal(load(file),null);
    }
});

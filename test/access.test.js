"use strict";
const {test}=require("node:test");
const assert=require("node:assert/strict");
const path=require("node:path"),fs=require("node:fs"),os=require("node:os");
const {spawnSync}=require("node:child_process");
const {ps,ps64}=require("../lib/transport");
const {request}=require("../lib/setup");
const {peer}=require("../lib/model");
test("Temporary authorized_keys fixture: add twice, scoped rule, revoke, preserve unrelated keys",t=>{
    const temp=fs.mkdtempSync(path.join(os.tmpdir(),"handoff-key-test-"));
    t.after(()=>fs.rmSync(temp,{recursive:true,force:true}));
    const target=path.join(temp,"ssh","administrators_authorized_keys");
    fs.mkdirSync(path.dirname(target));
    const original="# test fixture\r\nssh-ed25519 OTHER dummy\r\n";
    fs.writeFileSync(target,original);
    const script=fs.readFileSync(path.join(__dirname,"..","scripts","access.ps1"),"utf8")
        .replace(/\$admin = .*$/m,"$admin = $true")
        .replace("$dir = Join-Path $env:ProgramData 'ssh'","$dir = Join-Path $env:TEST_ROOT 'ssh'")
        .replace(/Get-NetFirewallRule[^\r\n]*/g,"$null")
        .replace(/Remove-NetFirewallRule/g,"Out-Null")
        .replace(/New-NetFirewallRule[^\r\n]*/g,"[Console]::Write($q.ip)")
        .replace(/& "\$env:SystemRoot.*icacls.*$/m,"throw 'unexpected nonfixture'")
        .replace(/    if \(\$q.action -in @\('server','client'\)\) \{[^]*?    if \(\$q.action -notin/,"    if ($q.action -notin");
    assert.doesNotMatch(script,/NetFirewallRule|ProgramData|Set-Service|Add-WindowsCapability|icacls/);
    const fixture=path.join(temp,"fixture.ps1");fs.writeFileSync(fixture,script);
    const sample=n=>"ssh-ed25519 "+Buffer.concat([Buffer.from("0000000b7373682d6564323535313900000020","hex"),Buffer.alloc(32,n)]).toString("base64");
    const self=peer({host:"192.0.2.1",user:"alice",machine:"ONE",port:22});
    const p=peer({host:"192.0.2.2",user:"bob",machine:"TWO",port:22,publicKey:sample(2),serverKey:sample(3)});
    function run(action) {
        const data=request(action,self,p);
        const arg=Buffer.from(JSON.stringify(data)).toString("base64");
        const cmd="& '"+fixture.replaceAll("'","''")+"' -Request '"+arg+"';exit $LASTEXITCODE";
        const r=spawnSync(ps,["-NoLogo","-NoProfile","-NonInteractive","-EncodedCommand",ps64(cmd)],{env:{...process.env,TEST_ROOT:temp},windowsHide:true,encoding:"utf8"});
        assert.equal(r.status,0,r.stderr);
        if(action==="allow")assert.equal(r.stdout,p.host);
    }
    run("allow");run("allow");
    const text=fs.readFileSync(target,"utf8");
    assert.equal(text.split("handoff-").length,2);
    assert.ok(text.includes('from="192.0.2.2",restrict,command="powershell.exe'));
    run("revoke");assert.equal(fs.readFileSync(target,"utf8"),original);
});

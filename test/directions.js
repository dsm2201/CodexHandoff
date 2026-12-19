"use strict";
// Opt-in. Use the same three previously verified SSH aliases on all three PCs.
// Relay the stream directly; never forward the SSH agent, a token or the account profile.
const {spawn}=require("node:child_process");
const {sshExe,serverCommand}=require("../lib/transport");
const {address}=require("../lib/model");
const {rpcTest}=require("../lib/check");
const hosts=process.argv.slice(2).map(address);
if(hosts.length!==3||new Set(hosts).size!==3)throw Error("Specify three distinct trusted aliases, local first.");
const opts=["-T","-o","StrictHostKeyChecking=yes","-o","BatchMode=yes","-o","ForwardAgent=no","-o","ConnectTimeout=6"];
async function run(h,i) {
    for(const to of hosts.filter(x=>x!==h)){
        const shell=serverCommand({host:to});
        const args=i===0?[...opts,to,shell]:[...opts,h,["ssh.exe",...opts,to,shell].join(" ")];
        const child=spawn(sshExe,args,{windowsHide:true});
        const r=await rpcTest(child,{},16000);
        console.log(h,"->",to,r.ok&&r.ssh&&r.catalog?"SSH + Codex + login + list OK":r.error||"no reply");
        if(!r.ok||!r.ssh||!r.catalog)process.exitCode=1;
    }
}
hosts.forEach(run);

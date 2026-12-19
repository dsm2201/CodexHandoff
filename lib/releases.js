"use strict";
const crypto=require("node:crypto");
const fs=require("node:fs/promises");
const path=require("node:path");
const repo="dsm2201/CodexHandoff";
const base="https://github.com/"+repo;
const links={author:"https://github.com/dsm2201",repo:base,releases:base+"/releases",issues:base+"/issues"};
const endpoint="https://api.github.com/repos/"+repo+"/releases/latest";
const releaseKey=crypto.createPublicKey({key:require("./release-key.json"),format:"jwk"});
const hosts=new Set(["github.com","api.github.com","release-assets.githubusercontent.com","objects.githubusercontent.com","github-releases.githubusercontent.com"]);
const max=8*1024*1024;
const invalid=code=>{throw Object.assign(new Error(code),{reason:code});};
function parts(version){
    if(typeof version!=="string"||!/^(0|[1-9]\d{0,7})\.(0|[1-9]\d{0,7})\.(0|[1-9]\d{0,7})$/.test(version))invalid("invalid");
    return version.split(".").map(Number);
}
function newer(a,b){
    const x=parts(a),y=parts(b);
    return (x[0]-y[0]||x[1]-y[1]||x[2]-y[2])>0;
}
function select(release,current){
    if(release?.draft!==false||release.prerelease!==false||typeof release.tag_name!=="string"||!release.tag_name.startsWith("v"))invalid("invalid");
    const version=release.tag_name.slice(1);
    if(!newer(version,current))return null;
    const filename="codex-handoff-"+version+".vsix";
    const assets=[filename,filename+".sig"].map(name=>{
        const url=base+"/releases/download/v"+version+"/"+name;
        const rows=Array.isArray(release.assets)?release.assets.filter(a=>a?.name===name):[];
        const a=rows[0];
        if(rows.length!==1||a.state!=="uploaded"||a.browser_download_url!==url||!Number.isSafeInteger(a.size)||
            a.size<1||a.size>max||(name.endsWith(".sig")&&a.size!==384))invalid("invalid");
        return {url,size:a.size,digest:a.digest};
    });
    return {version,filename,assets};
}
async function download(url,limit,request=fetch){
    const signal=AbortSignal.timeout(25000);
    for(let i=0;i<5;i++){
        const u=new URL(url);
        if(u.protocol!=="https:"||!hosts.has(u.hostname)||u.username||u.password||u.port)invalid("invalid");
        const response=await request(u.href,{redirect:"manual",credentials:"omit",headers:{"User-Agent":"CodexHandoff-Updater",Accept:u.hostname==="api.github.com"?"application/vnd.github+json":"application/octet-stream"},signal});
        if([301,302,303,307,308].includes(response.status)){
            await response.body?.cancel();
            const location=response.headers.get("location");
            if(!location)invalid("invalid");
            url=new URL(location,u).href;continue;
        }
        if(response.status!==200||!response.body){
            await response.body?.cancel();
            invalid(response.status===404?"missing":[403,429].includes(response.status)?"rate":"network");
        }
        if(Number(response.headers.get("content-length"))>limit){await response.body.cancel();invalid("invalid");}
        const chunks=[];
        let size=0;
        for await(const part of response.body){
            size+=part.byteLength;
            if(size>limit)invalid("invalid");
            chunks.push(part);
        }
        return Buffer.concat(chunks,size);
    }
    invalid("invalid");
}
async function latest(current,get=download){
    const bytes=await get(endpoint,1024*1024);
    let response;
    try{response=JSON.parse(bytes.toString("utf8"));}catch{invalid("invalid");}
    return select(response,current);
}
function verify(version,vsix,sig,key=releaseKey){
    parts(version);
    const digest=crypto.createHash("sha256").update(vsix).digest("hex");
    const message=Buffer.from("dsm2201.codex-handoff\n"+version+"\n"+digest+"\n");
    if(!crypto.verify("sha256",message,key,sig))invalid("invalid");
    return digest;
}
async function installRelease(candidate,root,install,get=download,key=releaseKey){
    const {assets,filename,version}=candidate;
    const [vsix,sig]=await Promise.all(assets.map(a=>get(a.url,a.size)));
    if(vsix.length!==assets[0].size||sig.length!==assets[1].size)invalid("invalid");
    const digest=verify(version,vsix,sig,key);
    if(assets[0].digest&&assets[0].digest!=="sha256:"+digest)invalid("invalid");
    const dir=await fs.mkdtemp(path.join(root,"upgrade-"));
    const file=path.join(dir,filename);
    try {
        await fs.writeFile(file,vsix,{flag:"wx",mode:0o600});
        await install(file);
    }finally{
        await fs.unlink(file).catch(()=>{});
        await fs.rmdir(dir).catch(()=>{});
    }
}
module.exports={latest,select,download,installRelease,newer,verify,links};

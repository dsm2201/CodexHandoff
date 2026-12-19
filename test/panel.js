"use strict";
const path=require("node:path"),fs=require("node:fs"),assert=require("node:assert/strict");
const root=process.argv[2],action=process.argv[3]||"state";
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function main(){
    assert.ok(path.basename(root).startsWith("handoff-isolated-"));
    const port=Number(fs.readFileSync(path.join(root,"port"),"utf8"));
    const url="http://127.0.0.1:"+port;
    const pages=await (await fetch(url+"/json/list")).json();
    const page=pages.find(x=>x.type==="page");
    if(action==="close"){await fetch(url+"/json/close/"+page.id);return;}
    const frame=action==="catalog"?pages.find(x=>x.type==="iframe"&&x.url.includes("openai.chatgpt")):pages.find(x=>x.type==="iframe"&&x.url.includes("dsm2201.codex-handoff"))||pages.find(x=>x.type==="iframe");
    const ws=new WebSocket((action==="open"?page:frame||page).webSocketDebuggerUrl);
    await new Promise(resolve=>ws.onopen=resolve);
    let id=0;
    const contexts=new Map(),res=new Map();
    ws.onmessage=e=>{
        const m=JSON.parse(e.data);
        if(m.method==="Runtime.executionContextCreated")contexts.set(m.params.context.id,m.params.context);
        if(m.method==="Runtime.executionContextDestroyed")contexts.delete(m.params.executionContextId);
        if(res.has(m.id))res.get(m.id)(m.result||m.error);
    };
    const call=(method,params={})=>new Promise(resolve=>{res.set(++id,resolve);ws.send(JSON.stringify({id,method,params}));});
    const run=async (expression,contextId)=>(await call("Runtime.evaluate",{expression,contextId,returnByValue:true})).result?.value;
    try{
        await call("Runtime.enable");
        if(action==="open"){
            console.log("Status bar",await run("Array.from(document.querySelectorAll('.statusbar-item')).find(n=>n.textContent.includes('Handoff'))?.querySelector('a')?.click()||document.querySelector('.statusbar')?.innerText"));
            await sleep(3500);
        }
        if(action==="catalog"){
            if(!frame)throw Error("Codex view not open");
            for(const [n,c] of contexts)if(c.auxData?.isDefault){
                if(process.argv[4]==="next")await run("Array.from(document.querySelectorAll('button')).find(b=>['Next','Get started','Skip','Continue'].includes(b.innerText.trim()))?.click()",n);
                if(process.argv[4]==="history")await run("Array.from(document.querySelectorAll('button')).find(b=>/chat history|история чатов|recent chats/i.test(b.getAttribute('aria-label')||b.title))?.click()",n);
                console.log("Codex panel",await run("({chars:document.body.innerText.length,buttonsCount:document.querySelectorAll('button').length,ryzen:document.body.innerText.includes('· Ryzen'),xeon:document.body.innerText.includes('· Xeon'),localChat:Array.from(document.querySelectorAll('button')).some(x=>x.innerText.includes(process.env.HANDOFF_TEST_LOCAL_NAME||'__unset__')),buttons:Array.from(document.querySelectorAll('button')).map(b=>b.getAttribute('aria-label')||b.title).filter(v=>v&&/chat history|истори|recent|недавн/i.test(v))})",n));
            }
            return;
        }
        let ctx;
        for(const [n,c] of contexts)if(c.auxData?.isDefault&&await run("!!document.querySelector('#tools,#languages')",n))ctx=n;
        if(!ctx){
            console.log("Contexts",Array.from(contexts.values()).map(c=>[c.id,c.origin?.split(':')[0],c.auxData?.isDefault]));
            console.log((await run("document.body.innerText"))?.slice(-500));return;
        }
        const ui=s=>run(s,ctx);
        if(["en","ru"].includes(action)){
            await ui("document.querySelector('[data-lang="+action+"]').click()");
            await sleep(350);
            assert.equal(await ui("document.documentElement.lang"),action);
        }
        if(["all","wizard","health","cancel"].includes(action)){
            assert.equal(await ui("!!document.querySelector('[data-action="+action+"]:not(:disabled)')"),true);
            await ui("document.querySelector('[data-action="+action+"]').click()");await sleep(600);
        }
        const click=async (a,ms=200)=>{assert.equal(await ui("!!document.querySelector('[data-action="+a+"]:not(:disabled)')"),true,a);await ui("document.querySelector('[data-action="+a+"]:not(:disabled)').click()");await sleep(ms);};
        if(["about","diagnostics","checkRelease","installRelease"].includes(action)){
            await click(action,action==="checkRelease"?3500:500);
            console.log(await ui("document.querySelector('#root').innerText.slice(0,700)"));return;
        }
        if(action==="auto"){
            const enabled=await ui("document.querySelector('[data-action=auto]').checked");
            await ui("document.querySelector('[data-action=auto]').click()");
            await sleep(350);
            assert.equal(await ui("document.querySelector('[data-action=auto]').checked"),!enabled);
            console.log("Background",!enabled);return;
        }
        if(action==="report"){
            const result=await ui("({lang:document.documentElement.lang,summary:document.querySelector('.summary')?.innerText,items:[...document.querySelectorAll('.row .identity .sub')].map(n=>n.innerText),widthOk:document.body.scrollWidth<=window.innerWidth,repair:[...document.querySelectorAll('[data-action=repair]')].map(n=>n.textContent)})");
            console.log(result);assert.ok(result.widthOk);return;
        }
        if(action==="devices")await click("saveNext");
        if(action==="legacy")await click("legacy",1700);
        if(action==="prompt"){
            await click("prompts",300);
            console.log("Prompt targets",await ui("document.querySelector('#target').options.length"));
            const values=[];
            for(const i of [0,1,2]){
                await ui("document.querySelector('#target').selectedIndex="+i+";document.querySelector('#target').dispatchEvent(new Event('change'))");await sleep(250);
                values.push(await ui("document.querySelector('textarea').value"));
            }
            assert.equal(new Set(values).size,3);
            assert.ok(values.every(x=>x.includes("Handoff")&&!x.includes("ssh-ed25519 ")));
            console.log("3 unique prompts");await click("close");
        }
        if(action==="test")await click("check",8500);
        if(action==="reverse"){
            const alias=process.argv[4];
            assert.match(alias,/^[a-zA-Z0-9_-]+$/);
            for(const i of [0,1]){
                await ui("document.querySelectorAll('[data-action=reverse]')["+i+"].click()");
                await sleep(200);
                await ui("document.querySelector('input[name=alias]').value='"+alias+"';document.querySelector('#modalForm').requestSubmit()");
                for(let j=0;j<90 && !await ui("document.querySelector('#progress').hidden");j++) await sleep(300);
                console.log("reverse checks",(await ui("document.querySelector('#root').innerText.match(/Чаты доступны/g)?.length"))||0);
            }
        }
        if(action==="finish")await click("finish");
        if(action==="local")await ui("document.querySelector('nav button').click()");
        if(["install","rollback","reload","login","status"].includes(action)){
            await click(action);
        }
        if(action==="snap"){
            const capture=new WebSocket(page.webSocketDebuggerUrl);
            await new Promise(resolve=>capture.onopen=resolve);
            const shot=await new Promise(resolve=>{capture.onmessage=event=>resolve(JSON.parse(event.data).result);capture.send(JSON.stringify({id:1,method:"Page.captureScreenshot",params:{format:"png"}}));});
            capture.close();
            fs.writeFileSync(path.join(root,"ui.png"),Buffer.from(shot.data,"base64"));
        }
        console.log(await ui("[document.querySelector('h1')?.innerText,document.querySelector('#root').innerText.slice(0,850),document.querySelector('#toast')?.innerText,document.body.scrollWidth <= window.innerWidth]"));
    }finally{ws.close();}
}
main().catch(e=>{console.error(e.message);process.exitCode=1;});

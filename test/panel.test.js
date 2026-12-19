"use strict";
const {test}=require("node:test");
const assert=require("node:assert/strict");
const path=require("node:path");
const {activateHealth}=require("../lib/healthPanel");
function mock(t,applied=true){
    const commands=new Map(),calls=[],events=[],visited=[];
    let handle,clip;
    const bar={show(){},hide(){}};
    const webview={asWebviewUri:v=>v,cspSource:"self",onDidReceiveMessage:f=>handle=f,
        postMessage:async data=>events.push(data)};
    const win={webview,visible:true,onDidDispose(){},dispose(){}};
    const vs={
        window:{createStatusBarItem:()=>bar,createWebviewPanel:()=>win},
        commands:{registerCommand:(cmd,run)=>commands.set(cmd,run),executeCommand:async(...a)=>calls.push(a)},
        env:{language:"ru-RU",clipboard:{writeText:async str=>{clip=str;}}},
        workspace:{isTrusted:true,getConfiguration:()=>({get:(_key,def)=>def}),onDidChangeConfiguration(){}},
        StatusBarAlignment:{Left:1},ViewColumn:{Active:1},Uri:{file:f=>f},ThemeColor:class{}
    };
    const context={extensionPath:path.resolve(__dirname,".."),subscriptions:[],globalStorageUri:{fsPath:"test"},globalState:new Map()};
    context.globalState.update=context.globalState.set;
    let issue="revoked";
    const snapshot=()=>({applied,name:"PC",notices:[],targets:[
        {key:"a",local:true,profile:"Desk",account:{codexHome:"privateHome",email:"personal@example.test"}},
        {key:"b",local:false,profile:"Office",remote:{host:"privateHost"}}
    ]});
    const probe=async target=>{visited.push(target.key);return {issue,at:Date.now(),error:"privateDump",ok:!issue};};
    activateHealth(vs,context,()=>"/test",{read:()=>"test"},{snapshot,probe});
    t.after(()=>{for(const entry of context.subscriptions)entry?.dispose?.();});
    commands.get(bar.command)();
    return {send:m=>handle(m),state:()=>events.filter(m=>m.kind==="render").at(-1),
        events,calls,visited,bar,clip:()=>clip,fix:()=>{issue=undefined;}};
}
test("Bilingual panel points to the right device and only permits local sign-in", {skip:process.platform!=="win32"},async t=>{
    const v=mock(t);
    await v.send({action:"start"});
    assert.equal(v.state().lang,"ru");assert.equal(v.visited.length,0);
    await v.send({action:"all"});
    assert.match(v.bar.text,/warning/);assert.match(v.bar.tooltip,/Сеанс отозван/);
    await v.send({action:"lang",lang:"en"});
    assert.equal(v.state().rows[0].guide.title,"Session revoked");
    await v.send({action:"repair",key:"b",command:"codexAccountProfiles.reauthenticateAccount"});
    assert.equal(v.calls.length,0);
    await v.send({action:"copy",key:"b"});
    assert.match(v.clip(),/Office.*Session revoked/);
    await v.send({action:"repair",key:"a",command:"anything"});
    assert.deepEqual(v.calls,[["codexAccountProfiles.reauthenticateAccount"]]);
    assert.doesNotMatch(JSON.stringify(v.events),/privateHome|privateHost|personal@example.test|privateDump/);
    v.fix();await v.send({action:"retry",key:"a"});
    assert.equal(v.state().summary.good,1);
    await v.send({action:"all"});assert.match(v.bar.text,/2\/2/);
});
test("Watch mode is opt-in and skips draft SSH destinations", {skip:process.platform!=="win32"},async t=>{
    const v=mock(t,false);
    await v.send({action:"start"});
    assert.equal(v.state().auto,false);
    await v.send({action:"auto",enabled:true});
    assert.deepEqual(v.visited,["a"]);
    await v.send({action:"auto",enabled:false});assert.equal(v.state().auto,false);
});

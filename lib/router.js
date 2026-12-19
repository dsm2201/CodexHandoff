"use strict";

const { createInterface }=require("node:readline");
const {localProcess,remoteProcess}=require("./transport");
const configuration=require("./config.json");
const activeThreads = new Map();
const threadDirectories = new Map();
const approvals = new Map();
const pages=new Map();
let shuttingDown=false;
const hosts = [];
let sequence = 0;
let initialize;
const emit = message => process.stdout.write(JSON.stringify(message) + "\n");

class Backend {
    constructor(name, child) {
        this.name = name;
        this.child = child;
        this.pending = new Map();
        this.dead = false;
        this.ready = null;
        createInterface({ input: child.stdout }).on("line", line => {
            try { this.receive(JSON.parse(line)); }
            catch (error) { process.stderr.write(this.name + ": invalid RPC message\n"); }
        });
        child.stdin.on("error", () => {});
        child.stderr.resume();
        child.once("error", () => this.close());
        child.once("exit", () => this.close());
    }

    close() {
        if (this.dead) return;
        this.dead = true;
        this.failedAt=Date.now();
        for (const [id,r] of approvals) if(r.backend===this)approvals.delete(id);
        for (const { reject } of this.pending.values()) reject(new Error(this.name + " offline"));
        this.pending.clear();
    }

    send(message) {
        if (this.dead) throw new Error(this.name + " offline");
        this.child.stdin.write(JSON.stringify(message) + "\n");
    }

    request(method, params, timeout = 30000) {
        const id = "handoff:" + ++sequence;
        return new Promise((resolve, reject) => {
            if (this.dead) return reject(new Error(this.name + " offline"));
            const timer = setTimeout(() => {
                this.pending.delete(id);
                reject(new Error(this.name + " timed out"));
            }, timeout);
            this.pending.set(id, {
                resolve: reply => { clearTimeout(timer); resolve(reply); },
                reject: error => { clearTimeout(timer); reject(error); },
            });
            try { this.send({ id, method, params }); }
            catch (error) {
                this.pending.delete(id);
                clearTimeout(timer);
                reject(error);
            }
        });
    }

    receive(message) {
        if (!message.method) {
            const pending = this.pending.get(message.id);
            if (pending) {
                this.pending.delete(message.id);
                pending.resolve(message);
            }
            return;
        }
        const threadId = message.params?.threadId ?? message.params?.thread?.id;
        if (this !== hosts[0] && (!threadId || activeThreads.get(threadId) !== this)) return;
        if (message.id !== undefined) {
            const id = "handoff-approval:" + ++sequence;
            approvals.set(id, { backend: this, originalId: message.id });
            message.id = id;
        }
        emit(message);
    }
}

const local=new Backend("Локально",localProcess(configuration,process.argv.slice(2)));
hosts.push(local);
function connect(i) {
    const old=hosts[i];
    if(old && (!old.dead || Date.now()-old.failedAt<8000)) return old;
    if(shuttingDown) throw Error("Codex Handoff закрывается");
    const p=configuration.remotes[i-1];
    const host=new Backend(p.name,remoteProcess(p,__dirname));
    hosts[i]=host;
    return host;
}

async function initializedHost(host) {
    if (!host.ready) {
        host.ready = host.request("initialize", initialize, 9000).then(reply => {
            if (reply.error) throw new Error(host.name + ": initialization failed");
            host.send({ method: "initialized" });
            return reply;
        }).catch(e=>{if(host!==local) {host.close();host.child.kill();}throw e;});
    }
    return host.ready;
}

async function list(params={}) {
    if (params.archived || !configuration.remotes.length) return local.request("thread/list",params);
    const prev=params.cursor ? pages.get(params.cursor) : null;
    if(params.cursor && !prev) {
        if (String(params.cursor).startsWith("handoff:")) throw Error("Обнови список чатов.");
        return local.request("thread/list",params);
    }
    const ids=prev ? new Set(prev.ids) : new Set();
    const cursors=prev?.cursors || [null,...configuration.remotes.map(()=>null)];
    const items=await Promise.allSettled(cursors.map(async (cursor,i)=>{
        if(cursor===false)return;
        const host=i?connect(i):local;
        await initializedHost(host);
        const query={...params,cursor};
        if(i){delete query.cwd;query.limit=Math.min(50,query.limit||50);}
        const reply=await host.request("thread/list",query,i?6500:30000);
        if(reply.error)throw Error(host.name+": не удалось прочитать список чатов");
        return {host,result:reply.result};
    }));
    if(items[0].status==="rejected") throw items[0].reason;
    if(process.env.HANDOFF_PREVIEW==="1" && items.some(x=>x.status==="rejected"))throw Error("Не все компьютеры доступны в пробном запуске.");
    const data=[],next=cursors.map(()=>false);
    for(const [i,item] of items.entries()) {
        if(item.status!=="fulfilled"||!item.value)continue;
        const {host,result}=item.value;
        next[i]=result.nextCursor||false;
        for(const row of result.data){
            if(ids.has(row.id))continue;
            ids.add(row.id);
            if(!i){activeThreads.delete(row.id);data.push(row);continue;}
            activeThreads.set(row.id,host);
            threadDirectories.set(row.id,row.cwd);
            data.push({...row,name:(row.name||row.preview||"Чат")+" · "+host.name});
        }
    }
    const nextCursor=next.some(Boolean)?"handoff:"+ ++sequence:null;
    if(nextCursor){
        if(pages.size>=64)pages.delete(pages.keys().next().value);
        pages.set(nextCursor,{ids,cursors:next});
    }
    data.sort((a,b)=>(b.updatedAt||0)-(a.updatedAt||0));
    return {result:{...items[0].value?.result,data,nextCursor}};
}

async function dispatch(message) {
    if (!message.method) {
        const route = approvals.get(message.id);
        if (route) {
            approvals.delete(message.id);
            if(!route.backend.dead) route.backend.send({ ...message, id: route.originalId });
        }
        return;
    }
    const { method, params, id } = message;
    if (method === "initialized") return;
    if (method === "initialize") initialize = params;
    const backend = activeThreads.get(params?.threadId) ?? local;
    try {
        let reply;
        if (method === "initialize") reply = await initializedHost(local);
        else if (method === "thread/list") reply = await list(params);
        else if (id === undefined) { backend.send(message); return; }
        else {
            if (backend !== local && params && (method === "thread/resume" || method === "thread/fork")) {
                delete params.cwd;
            }
            if (backend !== local && params && method === "turn/start" && threadDirectories.has(params.threadId)) {
                params.cwd = threadDirectories.get(params.threadId);
            }
            reply = await backend.request(method, params, 60000);
            if (backend !== local && reply.result?.thread?.id) {
                const thread = reply.result.thread;
                activeThreads.set(thread.id, backend);
                threadDirectories.set(thread.id, thread.cwd);
                thread.name = (thread.name ?? thread.preview ?? "Чат") + " · " + backend.name;
            }
        }
        const { result, error } = reply;
        emit(error ? { id, error } : { id, result });
    } catch (error) {
        if (id !== undefined) emit({ id, error: { code: -32000, message: error.message } });
    }
}

createInterface({ input: process.stdin })
    .on("line", line => {
        try { void dispatch(JSON.parse(line)); }
        catch { process.stderr.write("Invalid request\n"); }
    })
    .on("close", () => { shuttingDown=true;for(const h of hosts)if(h){h.close();h.child.stdin.end();setTimeout(()=>h.child.kill(),1000).unref();} });

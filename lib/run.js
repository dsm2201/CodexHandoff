"use strict";
const cfg=require("./config.json");
const args=process.argv.slice(2);
if(args.includes("app-server")) require("./router");
else {
    const child=require("./transport").localProcess(cfg,args);
    child.once("error",()=>{process.exitCode=1;});
    child.once("exit",code=>{process.exitCode=code??1;});
}
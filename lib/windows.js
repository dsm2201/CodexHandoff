"use strict";
const path=require("node:path");
// VS Code URI.fsPath and Windows environment variables can disagree on the drive letter.
function samePath(a,b){
    if(typeof a==="string"&&a.length&&a===b)return true;
    if(typeof a!=="string"||typeof b!=="string"||!path.isAbsolute(a)||!path.isAbsolute(b))return false;
    return path.relative(a,b)==="";
}
module.exports={samePath};

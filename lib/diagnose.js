"use strict";
// Convert external errors to a finite set of codes. Never send raw RPC payloads to a webview.
function reason(raw, fallback="unavailable") {
    const s=String(raw||"").slice(0,8192);
    for(const [key,re] of [
        ["wrongHost",/HANDOFF_MACHINE|HANDOFF_USER/i],
        ["noProfiles",/HANDOFF_SWITCHER/i],
        ["noCodex",/HANDOFF_CODEX/i],
        ["hostKey",/REMOTE HOST IDENTIFICATION HAS CHANGED|Offending .* key|Host key verification failed|No .*host key is known|запись ключа хоста/i],
        ["sshKey",/Permission denied \(publickey|sign_and_send_pubkey|no such identity|identity file .*not accessible/i],
        ["dns",/could not resolve|getaddrinfo|ENOTFOUND/i],
        ["offline",/connection refused|connection timed out|EHOSTUNREACH|network is unreachable|no route to host/i],
        ["revoked",/refresh_token_(reused|revoked)|token.{0,48}(revoked|already been used|reuse detected)|session.{0,12}revoked/i],
        ["expired",/token_expired|expired.{0,20}token|token.{0,25}expired/i],
        ["login",/\b401\b|unauthorized|invalid_grant|not logged in|please (?:log|sign) in|authentication required/i],
        ["denied",/\b403\b|forbidden/i],
        ["limited",/\b429\b|too many requests|usage limit reached/i],
        ["timeout",/timeout|timed out|ETIMEDOUT/i],
        ["network",/failed to fetch|connection reset|failed to connect|ENETUNREACH|error sending request|\b50[0234]\b/i]
    ]) if(re.test(s))return key;
    return fallback;
}
function redactLabel(name) {
    const text=String(name||"").replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g,"").trim();
    if(text.includes("@"))return text.slice(0,2)+"•••@•••";
    return text.slice(0,48);
}
function windowsOf(result){
    const r=result?.rateLimits;
    return [r?.primary,r?.secondary]
        .filter(x=>Number.isFinite(x?.usedPercent)&&x.usedPercent>=0&&x.usedPercent<=100)
        .map(x=>({remaining:Math.round((100-x.usedPercent)*10)/10,
            minutes:Number.isFinite(x.windowDurationMins)?x.windowDurationMins:null,
            reset:Number.isFinite(x.resetsAt)&&x.resetsAt>0&&x.resetsAt<1e11?x.resetsAt*1000:null}));
}
function failure(stage,raw,local) {
    return reason(raw,["unavailable",local?"unavailable":"ssh","account","catalog","usage"][stage]);
}
module.exports={reason,redactLabel,windowsOf,failure};


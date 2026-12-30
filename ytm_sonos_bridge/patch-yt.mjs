// Build step: teaches yt-cast-receiver 2.1.0 the screen ID secret that YouTube asks for.
// It checks every place it changes and stops the build if the library looks different.
import fs from "node:fs";
const B="/app/node_modules/yt-cast-receiver/";
const v=JSON.parse(fs.readFileSync(B+"package.json")).version;
const p=(f,e)=>{let s=fs.readFileSync(B+"dist/lib/"+f,"utf8");
for(const [a,b,c] of e){const n=s.split(a).length-1;
if(n!==c) throw new Error(f+": "+n+"x "+a);
s=s.split(a).join(b);} fs.writeFileSync(B+"dist/lib/"+f,s);};
const S=`__classPrivateFieldGet(this, _Session_screen, "f")`, P=`__classPrivateFieldGet(this, _Session_bindParams, "f")`, G=`await __classPrivateFieldGet(this, _Session_instances, "m", _Session_generateScreenId).call(this);`, Q="\x27", R=`__classPrivateFieldGet(this, _PairingCodeRequestService_screen, "f")`, I=`__classPrivateFieldGet(this, _PairingCodeRequestService_bindParams, "f").id`;
if(v==="2.1.0"){ p("Constants.js",[["/pairing/generate_screen_id`","/pairing/generate_screen_id?enable_screen_id_secret_generation=true`",1]]);
p("app/BindParams.js",[["t: this.t\n",`t: this.t, ...(this.screenIdSecret ? { screenIdSecret: this.screenIdSecret, enforce_screen_id_secret_validation: "true" } : {})\n`,1]]);
p("app/PairingCodeRequestService.js",[[`${Q}device_id${Q}: ${I}`,`device_id: ${I}, ...(${R}.secret ? { screenIdSecret: ${R}.secret, screenId: ${R}.id, enforce_screen_id_secret_validation: "true" } : {})`,1]]);
p("app/Session.js",[["if (storedMdxContext?.screenId) {","if (false) {",1],[`${S}.id = ${G}`,`{ const g = ${G} ${S}.id = g.screenId;
${S}.secret = ${P}.screenIdSecret = g.screenIdSecret;
}`,2],[`${Q}device_id${Q}: ${P}.id`,`device_id: ${P}.id, ...(${S}.secret ? { screenIdSecret: ${S}.secret, enforce_screen_id_secret_validation: "true" } : {})`,1],["const screenId = await response.text();",`const text = (await response.text()).trim();
const { screenId, screenIdSecret } = text.startsWith("{") ? JSON.parse(text) : { screenId: text };
if (!screenId) { throw Error("Unexpected screen Id response");
}`,1],["return screenId;","return { screenId, screenIdSecret };",1]]);
// A receiver that was given up must stay down. Without this its sessions come back
// in the background and keep connections to YouTube open.
const E=`await __classPrivateFieldGet(this, _Session_rpcConnection, "f").connect();`;
p("app/YouTubeApp.js",[["session.removeAllListeners();","session.removeAllListeners();\n            session.dead = true;",2]]);
p("app/Session.js",[["const smTask = task;","if (this.dead) { task.cancel(); return; }\n            const smTask = task;",1],
[E,`if (!this.dead) ${E}`,1],
[`__classPrivateFieldSet(this, _Session_status, ${Q}refreshing${Q}, "f");`,`if (this.dead) return;\n    __classPrivateFieldSet(this, _Session_status, ${Q}refreshing${Q}, "f");`,1]]);
console.log("yt-cast-receiver patched");
} else console.log("yt-cast-receiver "+v+": nothing to patch");

const puppeteer = require("puppeteer-core");
const express = require("express");
const fs = require("fs");
const path = require("path");

const PORT = 3000;

const SCREEN_DIR = path.join(__dirname, "screenshots");
const PUBLIC_DIR = path.join(__dirname, "public");

if (!fs.existsSync(SCREEN_DIR)) fs.mkdirSync(SCREEN_DIR);
if (!fs.existsSync(PUBLIC_DIR)) fs.mkdirSync(PUBLIC_DIR);

(async () => {

const browser = await puppeteer.connect({
browserURL: "http://localhost:9222"
});

const pages = await browser.pages();
const page = pages[0];

const app = express();

app.use(express.json());

app.use("/screenshots", express.static(SCREEN_DIR));
app.use("/", express.static(PUBLIC_DIR));

function filename(prefix){
return `${prefix}-${Date.now()}.png`;
}

/* DRAW DOT */

async function drawDot(x,y){

await page.evaluate(({x,y})=>{

let old = document.getElementById("debug-click-dot");
if(old) old.remove();

const dot = document.createElement("div");

dot.id="debug-click-dot";
dot.style.position="fixed";
dot.style.left=x+"px";
dot.style.top=y+"px";
dot.style.width="16px";
dot.style.height="16px";
dot.style.background="black";
dot.style.borderRadius="50%";
dot.style.zIndex="999999";
dot.style.pointerEvents="none";
dot.style.transform="translate(-50%,-50%)";

document.body.appendChild(dot);

},{x,y});

}

/* CLOUDFLARE WAIT */

async function waitForCloudflare(){

try{

await page.waitForFunction(()=>{

const text=document.body.innerText.toLowerCase();

if(
text.includes("checking your browser") ||
text.includes("verify you are human") ||
text.includes("cf-challenge") ||
text.includes("just a moment")
){
return false;
}

return document.readyState==="complete";

},{timeout:30000});

return true;

}catch{
return false;
}

}

/* PAGE INFO */

async function pageInfo(){

return await page.evaluate(()=>({
title:document.title,
url:location.href,
width:window.innerWidth,
height:window.innerHeight,
userAgent:navigator.userAgent
}));

}

/* ---------------------------
 SINGLE ACTION
--------------------------- */

app.post("/action", async (req,res)=>{

const {url,x,y}=req.body;

try{

if(url){

await page.goto(url,{waitUntil:"domcontentloaded"});

const passed=await waitForCloudflare();

const verifyFile=filename("goto");
const verifyPath=path.join(SCREEN_DIR,verifyFile);

await page.screenshot({path:verifyPath});

if(!passed){

return res.json({
status:"verification_required",
screenshot:`/screenshots/${verifyFile}`
});

}

}

/* INFO ONLY */

if(x===undefined || y===undefined){

const file=filename("page");
const full=path.join(SCREEN_DIR,file);

await page.screenshot({path:full});

return res.json({
status:"ok",
page:await pageInfo(),
screenshot:`/screenshots/${file}`
});

}

/* CLICK */

await drawDot(x,y);

const beforeFile=filename("before");
await page.screenshot({path:path.join(SCREEN_DIR,beforeFile)});

const navPromise=page.waitForNavigation({
waitUntil:"networkidle2",
timeout:8000
}).catch(()=>null);

await page.mouse.move(x,y,{steps:10});
await page.mouse.click(x,y);

await navPromise;

await waitForCloudflare();

const afterFile=filename("after");
await page.screenshot({path:path.join(SCREEN_DIR,afterFile)});

res.json({
status:"ok",
click:{x,y},
page:await pageInfo(),
screenshots:{
before:`/screenshots/${beforeFile}`,
after:`/screenshots/${afterFile}`
}
});

}catch(err){

res.json({
status:"error",
message:err.message
});

}

});

/* ---------------------------
 AUTOMATION PATH
--------------------------- */

app.post("/run-path", async (req,res)=>{

const {steps}=req.body;

if(!steps || !Array.isArray(steps)){
return res.json({error:"steps array required"});
}

const results=[];

try{

for(let i=0;i<steps.length;i++){

const step=steps[i];

console.log("STEP",i,step);

/* URL STEP */

if(step.url){

await page.goto(step.url,{waitUntil:"domcontentloaded"});

await waitForCloudflare();

}

/* CLICK STEP */

if(step.click){

const {x,y}=step.click;

await drawDot(x,y);

const navPromise=page.waitForNavigation({
waitUntil:"networkidle2",
timeout:8000
}).catch(()=>null);

await page.mouse.move(x,y,{steps:10});
await page.mouse.click(x,y);

await navPromise;

await waitForCloudflare();

}

/* SCREENSHOT */

const file=filename(`step-${i}`);
await page.screenshot({
path:path.join(SCREEN_DIR,file)
});

results.push({
step:i,
screenshot:`/screenshots/${file}`,
page:await pageInfo()
});

}

res.json({
status:"done",
steps:results
});

}catch(err){

res.json({
status:"error",
message:err.message
});

}

});

/* START SERVER */

app.listen(PORT,()=>{

console.log("");
console.log("Browser Control UI Running");
console.log("---------------------------");
console.log(`Open UI: http://localhost:${PORT}`);
console.log("");

});

})();
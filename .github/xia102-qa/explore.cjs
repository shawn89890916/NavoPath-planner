const fs=require("node:fs");
const path=require("node:path");
const {_electron}=require(path.join(process.env.XIA102_QA_TOOLS,"node_modules","playwright"));
const temp=__dirname;
const out=process.env.XIA102_QA_EVIDENCE;
const fixture=JSON.parse(fs.readFileSync(path.join(temp,"fixture.json"),"utf8"));
const {date,workspace:data,taskToAdd:title}=fixture;
async function launchElectron(){
  const profile=fs.mkdtempSync(path.join(process.env.RUNNER_TEMP,"xia-102-profile-"));
  const app=await _electron.launch({
    executablePath:process.env.XIA102_QA_EXECUTABLE,
    args:["--user-data-dir="+profile],
    timeout:45000,
  });
  const metadata=await app.evaluate(({app})=>({asPackaged:app.isPackaged,version:app.getVersion(),exe:process.execPath,userData:app.getPath("userData")}));
  if(!metadata.asPackaged||metadata.version!=="2.0.0-beta.37"||
      path.resolve(metadata.exe).toLowerCase()!==path.resolve(process.env.XIA102_QA_EXECUTABLE).toLowerCase()||
      metadata.userData.toLowerCase()!==profile.toLowerCase()){
    await app.close();
    throw Error("Unverified installation or product profile: "+JSON.stringify(metadata));
  }
  console.log("Installed app "+JSON.stringify(metadata));
  return app;
}
async function seed(page,theme="light"){
  await page.waitForURL(url=>url.protocol==="file:",{timeout:20000});
  const url=new URL(page.url());
  if(url.protocol!=="file:"||!url.pathname.includes("/resources/app.asar/dist/index.html"))throw Error("Unexpected packaged app URL "+url);
  url.searchParams.set("preview","local");
  // Freeze the test wall clock, leaving animation and timers operational.
  await page.clock.setFixedTime(new Date(date+"T09:00:00"));
  await page.goto(url.href,{waitUntil:"domcontentloaded"});
  await page.evaluate(({data,theme})=>{
    localStorage.setItem("planner-preview-data",JSON.stringify(data));
    localStorage.setItem("planner-preview-settings",JSON.stringify({
      language:"zh", theme, workspaceGuideStep:"done", continuousCrossDayScroll:false,
      proactiveAssistantEnabled:false, proactiveAssistantIntroSeen:true, autoLocalBackupEnabled:false,
      autoEstimateTaskDuration:false, autoAssignTaskProject:false
    }));
  },{data,theme});
  await page.reload({waitUntil:"domcontentloaded"});
  await page.locator(".df-app").waitFor({timeout:25000});
  await page.waitForFunction(()=>window.plannerApi?.getAuthState);
  if((await page.evaluate(()=>window.plannerApi.getAuthState())).mode!=="local")
     throw Error("Test workspace must be isolated and local");
}
async function details(page){
  return page.evaluate(()=>({url:location.href,size:[innerWidth,innerHeight],layout:document.querySelector(".df-app")?.dataset.workspaceLayout,body:document.body.innerText.slice(0,600)}));
}
module.exports={fs,out,temp,title,data,date,seed,launchElectron,details};

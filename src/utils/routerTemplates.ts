import type { GeneratedFile, HotspotConfig } from '../types/hotspot';
import { formatConfigJs } from './hotspotLogic';
import { RAW_HOTSPOT_ASSETS } from '../data/rawHotspotAssets';
import { NITRO_CYBER_SVG_MARKUP } from '../components/NitroLogo';

const FINGERPRINT_BTN_MARKUP = `<span class="fp-sensor"><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" class="fp-svg" aria-hidden="true"><path d="M12 10a2 2 0 0 0-2 2c0 1.02-.1 2.51-.26 4"/><path d="M14 13.12c0 2.38 0 6.38-1 8.88"/><path d="M17.29 21.02c.12-.6.43-2.3.5-3.02"/><path d="M2 12a10 10 0 0 1 18-6"/><path d="M2 16h.01"/><path d="M21.8 16c.2-2 .131-5.354 0-6"/><path d="M5 19.5C5.5 18 6 15 6 12a6 6 0 0 1 .34-2"/><path d="M8.65 22c.21-.66.45-1.32.57-2"/><path d="M9 6.8a6 6 0 0 1 9 5.2v2"/></svg></span><span class="login-btn-text">تسجيل الدخول</span>`;

const UPDATE_BLOCKER_MARKUP = `<div class="update-center-box"><button id=toggleBtn type=button value=*no** aria-label="إيقاف التحديثات" class="update-shield-toggle bg-red-500"><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="upd-svg" aria-hidden="true"><path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z"/><path d="m9 12 2 2 4-4"/></svg></button><div class="update-label">إيقاف التحديثات</div><div id=statusText class="text-xs font-bold text-red-400">مُلغى</div></div>`;

const ACTION_LOGOUT_CONTENT = `<span class="action-tile-icon"><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m16 17 5-5-5-5"/><path d="M21 12H9"/><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/></svg></span><span class="action-tile-label">تسجيل الخروج</span>`;

const ACTION_DISCONNECT_CONTENT = `<span class="action-tile-icon"><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20h.01"/><path d="M8.5 16.429a5 5 0 0 1 7 0"/><path d="M5 12.859a10 10 0 0 1 5.17-2.69"/><path d="M19 12.859a10 10 0 0 0-2.007-1.523"/><path d="M2 8.82a15 15 0 0 1 4.177-2.643"/><path d="M22 8.82a15 15 0 0 0-11.288-3.764"/><path d="m2 2 20 20"/></svg></span><span class="action-tile-label">قطع الاتصال</span>`;

const ACTION_LOUNGE_CONTENT = `<span class="action-tile-icon"><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 2v2"/><path d="M14 2v2"/><path d="M16 8a1 1 0 0 1 1 1v8a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4V9a1 1 0 0 1 1-1h14a4 4 0 1 1 0 8h-1"/><path d="M6 2v2"/></svg></span><span class="action-tile-label">الاستراحة</span>`;

const ACTION_LIVE_CONTENT = `<span class="action-tile-icon"><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m17 2-5 5-5-5"/><rect width="20" height="15" x="2" y="7" rx="2"/></svg></span><span class="action-tile-label">بث مباشر</span>`;

const STATUS_BALANCE_CHART_MARKUP = `<div id="nitroBalanceChartBox" class="nitro-balance-chart"><div class="nbc-head"><span>مؤشر الرصيد الديناميكي</span><span id="nbcPct">100%</span></div><svg viewBox="0 0 320 92" class="nbc-svg"><defs><linearGradient id="nbcArea" x1="0%" y1="0%" x2="0%" y2="100%"><stop offset="0%" stop-color="#00F0FF" stop-opacity="0.34"/><stop offset="100%" stop-color="#00F0FF" stop-opacity="0.02"/></linearGradient></defs><path id="nbcAreaPath" d="M 10 18 L 310 18 L 310 80 L 10 80 Z" fill="url(#nbcArea)"/><path id="nbcLinePath" d="M 10 18 L 310 18" fill="none" stroke="#00F0FF" stroke-width="2.5" stroke-linecap="round"/><circle id="nbcDot" cx="310" cy="18" r="4" fill="#00F0FF" stroke="#ffffff" stroke-width="1.5"/></svg><div class="nbc-bar"><span id="nbcRemainBar" style="width:100%"></span></div></div>`;

const BALANCE_CHART_BIND_SCRIPT = `(function(){var ct=document.getElementById("circle-text"),lp=document.getElementById("nbcLinePath"),ap=document.getElementById("nbcAreaPath"),dt=document.getElementById("nbcDot"),pb=document.getElementById("nbcRemainBar"),pt=document.getElementById("nbcPct");if(!ct||!lp||!ap)return;var pts=[100,100,100,100,100,100];function sync(){var v=parseInt(ct.textContent||"100",10);if(isNaN(v))v=100;v=Math.max(0,Math.min(100,v));pts.push(v);if(pts.length>8)pts.shift();if(pt)pt.textContent=v+"%";if(pb)pb.style.width=v+"%";var c="",lastX=310,lastY=18;for(var i=0;i<pts.length;i++){var x=10+(i/(pts.length-1))*300,y=80-(pts[i]/100)*62;c+=(i===0?"M ":" L ")+x.toFixed(1)+" "+y.toFixed(1);lastX=x;lastY=y}lp.setAttribute("d",c);ap.setAttribute("d",c+" L 310 80 L 10 80 Z");if(dt){dt.setAttribute("cx",lastX.toFixed(1));dt.setAttribute("cy",lastY.toFixed(1))}}sync();new MutationObserver(sync).observe(ct,{childList:true,characterData:true,subtree:true})})();`;

const REAL_SPEED_TEST_MARKUP = `<div style="display:none" aria-hidden="true"><span id=sps></span><div id=speed-container2></div></div><div id="nitroSpeedTestCard" class="nst-card"><div class="nst-head"><div><div class="nst-title">فحص سرعة الإنترنت</div><div id="nstServer" class="nst-sub">فحص الاتصال المباشر</div></div><span id="nstPhase" class="nst-phase">جاهز للفحص</span></div><div class="nst-dial-wrap"><svg viewBox="0 0 240 172" class="nst-dial"><defs><linearGradient id="nstGrad" x1="0%" y1="100%" x2="100%" y2="0%"><stop offset="0%" stop-color="#0284C7"/><stop offset="55%" stop-color="#00F0FF"/><stop offset="100%" stop-color="#10B981"/></linearGradient></defs><path d="M 47.25 160 A 84 84 0 1 1 192.75 160" fill="none" stroke="rgba(255,255,255,0.12)" stroke-width="12" stroke-linecap="round"/><path id="nstArcVal" d="M 47.25 160 A 84 84 0 1 1 192.75 160" fill="none" stroke="url(#nstGrad)" stroke-width="12" stroke-linecap="round" stroke-dasharray="351.86" stroke-dashoffset="351.86"/></svg><div class="nst-center"><div id="nstMbps" dir="ltr" class="nst-mbps">0.0</div><div class="nst-unit">Mbps</div></div></div><div class="nst-metrics"><div><span>التحميل</span><strong id="nstDown" dir="ltr">--</strong></div><div><span>الرفع</span><strong id="nstUp" dir="ltr">--</strong></div><div><span>الاستجابة</span><strong id="nstPing" dir="ltr">--</strong></div></div><button id="nstStartBtn" type="button" class="nst-btn">بدء فحص السرعة</button></div>`;

const REAL_SPEED_TEST_SCRIPT = `(function(){var btn=document.getElementById("nstStartBtn"),mb=document.getElementById("nstMbps"),ph=document.getElementById("nstPhase"),sv=document.getElementById("nstServer"),dw=document.getElementById("nstDown"),up=document.getElementById("nstUp"),pg=document.getElementById("nstPing"),arc=document.getElementById("nstArcVal");if(!btn||!arc)return;var busy=false,ab=null,L=351.86;function setGauge(v){var r=v>0?Math.min(1,Math.log10(1+Math.min(v,100)*0.99)/Math.log10(100)):0;arc.style.strokeDashoffset=(L*(1-r)).toFixed(2);mb.textContent=v>=100?Math.round(v):(v>=10?v.toFixed(1):v.toFixed(2))}function mbps(b,ms){return b>0&&ms>0?Math.round((b*8)/(ms*10))/100:0}btn.onclick=async function(){if(busy){if(ab)ab.abort();busy=false;btn.textContent="بدء فحص السرعة";ph.textContent="تم الإيقاف";return}busy=true;ab=typeof AbortController!=="undefined"?new AbortController():null;var sig=ab?ab.signal:undefined;btn.textContent="إيقاف الفحص";ph.textContent="قياس الاستجابة...";dw.textContent="--";up.textContent="--";pg.textContent="--";setGauge(0);var ext=true,cfP="https://speed.cloudflare.com/__down?bytes=0",cfD="https://speed.cloudflare.com/__down?bytes=1500000",cfU="https://speed.cloudflare.com/__up",loc=window.location.href.split("#")[0],lats=[];try{var t0=performance.now();var r0=await fetch(cfP+"&t="+Date.now(),{cache:"no-store",signal:sig});if(!r0.ok)throw 1;await r0.arrayBuffer();lats.push(Math.max(1,performance.now()-t0));sv.textContent="خادم الإنترنت · Cloudflare"}catch(e){if(sig&&sig.aborted)return;ext=false;sv.textContent="بوابة الشبكة المحلية"}for(var i=lats.length;i<4;i++){if(sig&&sig.aborted)return;try{var s=performance.now(),u=(ext?cfP:loc)+(loc.indexOf("?")>-1?"&":"?")+"t="+Date.now()+i;var r=await fetch(u,{cache:"no-store",signal:sig});await r.arrayBuffer();lats.push(Math.max(1,performance.now()-s))}catch(e){}}var minP=lats.length?Math.round(Math.min.apply(null,lats)):1;pg.textContent=minP+" ms";ph.textContent="فحص سرعة التحميل...";var dB=0,d0=performance.now(),dUrl=ext?cfD:loc,passes=ext?2:5;for(var p=0;p<passes;p++){if(sig&&sig.aborted)return;try{var res=await fetch(dUrl+(dUrl.indexOf("?")>-1?"&":"?")+"d="+Date.now()+p,{cache:"no-store",signal:sig});var buf=await res.arrayBuffer();dB+=buf.byteLength;var cur=mbps(dB,Math.max(1,performance.now()-d0));setGauge(cur);dw.textContent=cur.toFixed(1)+" Mbps"}catch(e){break}}var fDown=mbps(dB,Math.max(1,performance.now()-d0));dw.textContent=fDown.toFixed(1)+" Mbps";ph.textContent="فحص سرعة الرفع...";var payload=new Uint8Array(ext?262144:65536),uB=0,u0=performance.now(),uUrl=ext?cfU:loc;for(var k=0;k<2;k++){if(sig&&sig.aborted)return;try{await fetch(uUrl+(uUrl.indexOf("?")>-1?"&":"?")+"u="+Date.now()+k,{method:"POST",cache:"no-store",body:new Blob([payload]),signal:sig});uB+=payload.byteLength;var curU=mbps(uB,Math.max(1,performance.now()-u0));setGauge(curU);up.textContent=curU.toFixed(1)+" Mbps"}catch(e){break}}var fUp=uB>0?mbps(uB,Math.max(1,performance.now()-u0)):0;up.textContent=fUp.toFixed(1)+" Mbps";setGauge(fDown);ph.textContent="اكتمل الفحص";btn.textContent="إعادة الفحص";busy=false}})();`;

const CONN_STATUS_BIND_SCRIPT = `(function(){var el=document.getElementById("nitroConnBadge"),tx=document.getElementById("nitroConnText");if(!el||!tx)return;function sync(){var on=typeof navigator!=="undefined"?navigator.onLine!==false:true;el.className="nitro-conn-status "+(on?"is-online":"is-offline");tx.textContent=on?"متصل بالإنترنت":"انقطع الاتصال"}sync();window.addEventListener("online",sync);window.addEventListener("offline",sync)})();`;

const APP_HANDOFF_MARKUP = `<div id="nitroAppHandoffBox" class="nitro-app-handoff-banner"><div class="nitro-app-handoff-info"><strong>تطبيق NITRO مثبّت لديك؟</strong><span>افتح الواجهة الذكية لإدخال الكرت أو أكمل الدخول التقليدي بالأسفل</span></div><button id="nitroOpenAppBtn" type="button" class="nitro-app-handoff-btn">فتح في تطبيق NITRO</button><div id="nitroAppHandoffHint" class="nitro-app-handoff-note" hidden></div></div>`;

const APP_HANDOFF_BIND_SCRIPT = `(function(){var btn=document.getElementById("nitroOpenAppBtn"),hint=document.getElementById("nitroAppHandoffHint"),inp=document.getElementById("myInput");if(!btn)return;btn.onclick=function(){var ua=typeof navigator!=="undefined"?(navigator.userAgent||""):"";var isAnd=/Android/i.test(ua);var isWv=/;\\s*wv\\b|\\bwv\\)/i.test(ua);var fb=window.location.href.split("#")[0];if(hint){hint.hidden=false;hint.textContent=isWv?"جاري محاولة الفتح أو أدخل رقم الكرت أدناه مباشرة":"جاري التحويل إلى تطبيق NITRO..."}if(isAnd&&!isWv){var intentUrl="intent://portal-login#Intent;scheme=nitrohotspot;package=com.nitro.hotspot.dnaoop;S.browser_fallback_url="+encodeURIComponent(fb)+";end";window.location.href=intentUrl;setTimeout(function(){if(document.visibilityState!=="hidden"&&hint){hint.textContent="إذا لم يفتح التطبيق تلقائياً، أدخل رقم الكرت بالأسفل لإتمام الدخول"}},1100);return}try{if(isAnd){var f=document.createElement("iframe");f.style.display="none";f.src="nitrohotspot://portal-login";document.body.appendChild(f);setTimeout(function(){if(f.parentNode)f.parentNode.removeChild(f)},1200)}}catch(e){}setTimeout(function(){if(document.visibilityState!=="hidden"){if(hint)hint.textContent="أدخل رقم الكرت بالأسفل مباشرة للدخول بالطريقة التقليدية";if(inp&&typeof inp.focus==="function")inp.focus()}},900)}})();`;

const CYBER_MOBILE_CSS_PATCH = `html{-webkit-text-size-adjust:100%;text-size-adjust:100%;-webkit-tap-highlight-color:transparent;background-color:#03060E}body{background-color:#03060E!important;background-image:radial-gradient(ellipse 68% 52% at 50% 10%,rgba(0,240,255,.17) 0%,transparent 72%),radial-gradient(ellipse 56% 46% at 14% 84%,rgba(139,92,246,.17) 0%,transparent 72%),radial-gradient(ellipse 52% 42% at 88% 88%,rgba(236,72,153,.11) 0%,transparent 72%)!important;min-height:100vh;min-height:100dvh;overflow-x:hidden}input,select,textarea{font-size:16px!important;min-height:48px}button,.login-submit{min-height:48px}.nitro-app-handoff-banner{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px;padding:12px 14px;margin-bottom:14px;border-radius:16px;background:linear-gradient(145deg,rgba(8,14,28,.78) 0%,rgba(0,240,255,.08) 100%);-webkit-backdrop-filter:blur(22px) saturate(165%);backdrop-filter:blur(22px) saturate(165%);border:1px solid rgba(0,240,255,.32);box-shadow:inset 0 1px 0 rgba(255,255,255,.16),0 10px 26px -14px rgba(0,240,255,.4)}.nitro-app-handoff-info{flex:1;min-width:190px;display:flex;flex-direction:column;gap:2px}.nitro-app-handoff-info strong{font-size:13px;font-weight:800;color:#F8FAFC}.nitro-app-handoff-info span{font-size:11px;color:#CBD5E1;line-height:1.4}.nitro-app-handoff-btn{display:inline-flex;align-items:center;justify-content:center;gap:6px;min-height:48px;padding:10px 16px;border-radius:12px;border:1px solid rgba(0,240,255,.58);background:linear-gradient(135deg,rgba(0,240,255,.22) 0%,rgba(14,165,233,.28) 100%);color:#ECFEFF;font-size:12px;font-weight:800;cursor:pointer;white-space:nowrap;transition:transform .18s ease,border-color .2s ease,box-shadow .22s ease}@media (max-width:520px){.nitro-app-handoff-btn{width:100%}}.nitro-app-handoff-btn:hover{transform:translateY(-1px);border-color:#00F0FF;box-shadow:0 0 22px -6px rgba(0,240,255,.6)}.nitro-app-handoff-btn:focus-visible{outline:2px solid #00F0FF;outline-offset:2px}.nitro-app-handoff-note{width:100%;font-size:11px;font-weight:700;color:#67E8F9;padding-top:4px}.login-input-row{display:flex;align-items:stretch;gap:10px;width:100%}.login-input-pill{flex:1;min-width:0;display:flex;align-items:center;background:linear-gradient(145deg,rgba(255,255,255,.1) 0%,rgba(11,17,32,.36) 60%,rgba(0,240,255,.06) 100%)!important;-webkit-backdrop-filter:blur(24px) saturate(165%)!important;backdrop-filter:blur(24px) saturate(165%)!important;border:1px solid rgba(255,255,255,.18)!important;box-shadow:inset 0 1px 0 rgba(255,255,255,.18),0 12px 28px -14px rgba(0,0,0,.6)!important;transition:border-color .22s ease,box-shadow .24s ease!important}.login-input-pill:hover,.login-input-pill:focus-within{border-color:rgba(0,240,255,.55)!important;box-shadow:inset 0 1px 0 rgba(255,255,255,.24),0 0 26px -8px rgba(0,240,255,.42)!important}#mySwitch.login-submit{display:inline-flex!important;flex-direction:column!important;align-items:center!important;justify-content:center!important;gap:5px!important;min-width:88px!important;padding:8px 10px!important;border-radius:16px!important;background-color:rgba(4,11,24,.66)!important;background-image:linear-gradient(155deg,rgba(0,245,255,.2) 0%,rgba(14,165,233,.13) 55%,rgba(168,85,247,.2) 100%),linear-gradient(to right,rgba(0,245,255,.08) 1px,transparent 1px),linear-gradient(to bottom,rgba(0,245,255,.08) 1px,transparent 1px)!important;background-size:100% 100%,8px 8px,8px 8px!important;-webkit-backdrop-filter:blur(22px) saturate(165%)!important;backdrop-filter:blur(22px) saturate(165%)!important;border:1px solid rgba(0,245,255,.52)!important;color:#67E8F9!important;box-shadow:inset 0 0 20px rgba(0,245,255,.18),0 10px 28px -10px rgba(0,245,255,.48)!important;flex-shrink:0!important;transition:transform .2s ease,box-shadow .24s ease,border-color .22s ease!important}#mySwitch.login-submit:hover{transform:translateY(-1px);border-color:#00F5FF!important;box-shadow:inset 0 0 24px rgba(0,245,255,.28),0 0 32px -6px rgba(0,245,255,.65)!important}#mySwitch .fp-sensor{display:flex;align-items:center;justify-content:center;width:38px;height:38px;border-radius:10px;border:1px solid rgba(0,245,255,.45);background:rgba(0,245,255,.1)}#mySwitch .fp-svg{width:24px!important;height:24px!important}#mySwitch .login-btn-text{display:block;font-size:11px;font-weight:800;line-height:1.1;color:#F8FAFC;white-space:nowrap}.update-center-box{display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;gap:8px;padding:14px 12px;border-radius:16px;background:linear-gradient(150deg,rgba(255,255,255,.08) 0%,rgba(11,17,32,.36) 100%);-webkit-backdrop-filter:blur(24px) saturate(165%);backdrop-filter:blur(24px) saturate(165%);border:1px solid rgba(255,255,255,.16);box-shadow:inset 0 1px 0 rgba(255,255,255,.18)}.update-shield-toggle{display:inline-flex!important;align-items:center!important;justify-content:center!important;min-width:68px!important;min-height:60px!important;padding:10px 16px!important;border-radius:16px!important;border:1px solid rgba(255,255,255,.18)!important;background:rgba(255,255,255,.06)!important;-webkit-backdrop-filter:blur(20px)!important;backdrop-filter:blur(20px)!important;color:#CBD5E1!important;transition:all .22s ease!important}.update-shield-toggle:hover{transform:translateY(-1px);border-color:rgba(0,240,255,.55)!important;box-shadow:0 0 26px -6px rgba(0,240,255,.55)!important}.update-shield-toggle.bg-green-500{border-color:#00F0FF!important;background:rgba(0,240,255,.18)!important;color:#00F0FF!important;box-shadow:0 0 26px -6px rgba(0,240,255,.55)!important}.update-shield-toggle .upd-svg{width:24px!important;height:24px!important}.update-label{font-size:13px;font-weight:800;color:#F1F5F9}.nitro-balance-chart{margin-top:12px;padding:12px;border-radius:16px;background:linear-gradient(150deg,rgba(255,255,255,.08) 0%,rgba(11,17,32,.38) 100%);-webkit-backdrop-filter:blur(24px) saturate(165%);backdrop-filter:blur(24px) saturate(165%);border:1px solid rgba(255,255,255,.16);box-shadow:inset 0 1px 0 rgba(255,255,255,.16);transition:border-color .22s ease,box-shadow .24s ease}.nitro-balance-chart:hover{border-color:rgba(0,240,255,.42);box-shadow:0 0 26px -10px rgba(0,240,255,.35)}.nbc-head{display:flex;align-items:center;justify-content:space-between;font-size:11px;font-weight:800;color:#E2E8F0;margin-bottom:6px}.nbc-head #nbcPct{color:#00F0FF;font-family:monospace}.nbc-svg{width:100%;height:78px;display:block;overflow:visible}.nbc-bar{height:7px;border-radius:999px;background:rgba(255,255,255,.1);overflow:hidden;margin-top:6px}.nbc-bar span{display:block;height:100%;background:linear-gradient(90deg,#0EA5E9,#00F0FF);transition:width .4s ease}.nst-card{padding:16px;border-radius:18px;background:linear-gradient(150deg,rgba(255,255,255,.08) 0%,rgba(11,17,32,.4) 100%);-webkit-backdrop-filter:blur(24px) saturate(165%);backdrop-filter:blur(24px) saturate(165%);border:1px solid rgba(255,255,255,.16);box-shadow:inset 0 1px 0 rgba(255,255,255,.18);transition:border-color .22s ease,box-shadow .24s ease}.nst-card:hover{border-color:rgba(0,240,255,.42);box-shadow:0 0 28px -10px rgba(0,240,255,.35)}.nst-head{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:8px}.nst-title{font-size:14px;font-weight:800;color:#F8FAFC}.nst-sub{font-size:11px;color:#94A3B8}.nst-phase{font-size:11px;font-weight:700;color:#00F0FF}.nst-dial-wrap{position:relative;display:flex;justify-content:center;align-items:center;margin:4px 0}.nst-dial{width:220px;height:auto;display:block}.nst-center{position:absolute;top:52px;text-align:center}.nst-mbps{font-size:28px;font-weight:900;font-family:monospace;color:#FFFFFF;line-height:1}.nst-unit{font-size:11px;font-weight:700;color:#00F0FF;margin-top:4px}.nst-metrics{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px;padding:10px 0;border-top:1px solid rgba(255,255,255,.1);text-align:center}.nst-metrics span{display:block;font-size:11px;color:#94A3B8}.nst-metrics strong{display:block;font-size:13px;font-weight:800;font-family:monospace;color:#F8FAFC;margin-top:2px}.nst-btn{width:100%;min-height:48px;border-radius:12px;background:linear-gradient(125deg,#00F0FF,#0EA5E9,#8B5CF6);color:#04070D;font-size:14px;font-weight:800;border:none;cursor:pointer;transition:transform .18s ease,box-shadow .22s ease}.nst-btn:hover{transform:translateY(-1px);box-shadow:0 12px 30px -6px rgba(0,240,255,.55)}#btns{display:grid!important;grid-template-columns:repeat(2,minmax(0,1fr))!important;gap:10px!important}#btns .action-icon-tile{display:flex!important;flex-direction:column!important;align-items:center!important;justify-content:center!important;gap:8px!important;min-height:86px!important;padding:10px!important;border-radius:16px!important;background:linear-gradient(145deg,rgba(255,255,255,.08) 0%,rgba(11,17,32,.42) 100%)!important;-webkit-backdrop-filter:blur(22px) saturate(165%)!important;backdrop-filter:blur(22px) saturate(165%)!important;border:1px solid rgba(255,255,255,.16)!important;color:#F8FAFC!important;width:100%!important;transition:transform .2s ease,border-color .2s ease,box-shadow .24s ease!important}#btns .action-icon-tile:hover{transform:translateY(-2px)}#btns .action-tile-icon{display:flex;align-items:center;justify-content:center;width:42px;height:42px;border-radius:12px;border:1px solid rgba(255,255,255,.18);background:rgba(255,255,255,.06)}#btns .action-tile-icon svg{width:20px;height:20px}#btns .action-tile-label{font-size:11px;font-weight:800;white-space:nowrap}#btns .action-tile-danger{border-color:rgba(239,68,68,.4)!important}#btns .action-tile-danger:hover{border-color:rgba(239,68,68,.78)!important;box-shadow:0 0 24px -6px rgba(239,68,68,.55)!important}#btns .action-tile-danger .action-tile-icon{color:#FB7185;border-color:rgba(239,68,68,.45);background:rgba(239,68,68,.16)}#btns .action-tile-warn{border-color:rgba(245,158,11,.4)!important}#btns .action-tile-warn:hover{border-color:rgba(245,158,11,.78)!important;box-shadow:0 0 24px -6px rgba(245,158,11,.55)!important}#btns .action-tile-warn .action-tile-icon{color:#FBBF24;border-color:rgba(245,158,11,.45);background:rgba(245,158,11,.16)}#btns .action-tile-cyber{border-color:rgba(0,240,255,.42)!important}#btns .action-tile-cyber:hover{border-color:rgba(0,240,255,.8)!important;box-shadow:0 0 26px -6px rgba(0,240,255,.58)!important}#btns .action-tile-cyber .action-tile-icon{color:#00F0FF;border-color:rgba(0,240,255,.45);background:rgba(0,240,255,.14)}#btns .action-tile-live{border-color:rgba(16,185,129,.42)!important}#btns .action-tile-live:hover{border-color:rgba(16,185,129,.8)!important;box-shadow:0 0 26px -6px rgba(16,185,129,.58)!important}#btns .action-tile-live .action-tile-icon{color:#34D399;border-color:rgba(16,185,129,.45);background:rgba(16,185,129,.16)}.password-field{display:none!important}.glass-premium{background:linear-gradient(145deg,rgba(255,255,255,.09) 0%,rgba(11,17,32,.4) 60%,rgba(0,240,255,.05) 100%)!important;-webkit-backdrop-filter:blur(26px) saturate(175%)!important;backdrop-filter:blur(26px) saturate(175%)!important;border:1px solid rgba(255,255,255,.17)!important;box-shadow:inset 0 1px 0 rgba(255,255,255,.2),0 18px 44px -18px rgba(0,0,0,.7)!important;transition:border-color .22s ease,box-shadow .24s ease!important}.glass-premium:hover{border-color:rgba(0,240,255,.4)!important;box-shadow:inset 0 1px 0 rgba(255,255,255,.24),0 0 28px -10px rgba(0,240,255,.35)!important}.nitro-top-header{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:8px 0 14px;border-bottom:1px solid rgba(255,255,255,.12);margin-bottom:12px}.nitro-header-brand{display:flex;align-items:center;gap:8px;min-width:0}.nitro-logo{width:128px!important;max-width:152px!important;margin:0!important;padding:6px 10px!important;border-radius:16px!important;background:linear-gradient(145deg,rgba(255,255,255,.11) 0%,rgba(11,17,32,.42) 60%,rgba(242,198,83,.09) 100%)!important;border:1px solid rgba(255,255,255,.2)!important;box-shadow:inset 0 1px 0 rgba(255,255,255,.22),0 10px 28px -10px rgba(242,198,83,.42)!important;-webkit-backdrop-filter:blur(24px) saturate(170%)!important;backdrop-filter:blur(24px) saturate(170%)!important}.nitro-logo svg.nitro-cyber-svg{position:relative;z-index:2;display:block;width:100%;height:auto;filter:drop-shadow(0 2px 10px rgba(242,198,83,.38))}.nitro-conn-status{display:inline-flex;align-items:center;gap:6px;padding:5px 10px;border-radius:999px;font-size:11px;font-weight:800;white-space:nowrap;-webkit-backdrop-filter:blur(20px);backdrop-filter:blur(20px)}.nitro-conn-status.is-online{background:rgba(16,185,129,.15);border:1px solid rgba(16,185,129,.45);color:#6EE7B7;box-shadow:0 0 18px -6px rgba(16,185,129,.5)}.nitro-conn-status.is-offline{background:rgba(239,68,68,.2);border:1px solid rgba(239,68,68,.7);color:#FCA5A5;animation:nitroOfflineFlash 1.05s ease-in-out infinite}.nitro-conn-dot{width:8px;height:8px;border-radius:999px;display:inline-block}.is-online .nitro-conn-dot{background:#10B981;box-shadow:0 0 8px #10B981;animation:nitroOnlinePulse 1.6s ease-in-out infinite}.is-offline .nitro-conn-dot{background:#EF4444;box-shadow:0 0 10px #EF4444}@keyframes nitroOnlinePulse{0%,100%{transform:scale(1);opacity:1}50%{transform:scale(1.35);opacity:.65}}@keyframes nitroOfflineFlash{0%,100%{opacity:1;box-shadow:0 0 18px -4px rgba(239,68,68,.65)}50%{opacity:.45;box-shadow:0 0 6px -2px rgba(239,68,68,.25)}}`;

export function generateIndexHtml(config: HotspotConfig): string {
  let html: string = RAW_HOTSPOT_ASSETS.indexHtml;

  const netTitle = config.networkBannerTitle || 'شــبــكــة نــيــتــرو';
  const topHeaderMarkup = `<header class="nitro-top-header"><div class="nitro-header-brand"><div class="nitro-logo"><img src="logo.png" alt="Logo"></div><div id="nitroConnBadge" class="nitro-conn-status is-online" role="status" aria-live="polite"><span class="nitro-conn-dot" aria-hidden="true"></span><span id="nitroConnText">متصل بالإنترنت</span></div></div><div style="text-align:left"><div style="font-size:12px;font-weight:800;color:#F8FAFC">${netTitle}</div></div></header>`;

  html = html.replace(
    /<div class="mb-3 animate-fade-in">[\s\S]*?<\/div>\s*(?=<form name=login)/,
    `${topHeaderMarkup}${APP_HANDOFF_MARKUP}`
  );

  const inlineSubmitBtn = `<button id=mySwitch type=button aria-label="تسجيل الدخول بالبصمة" class="login-submit processing" enable-hot-cookie>${FINGERPRINT_BTN_MARKUP}</button>`;

  html = html.replace(
    /<div class="flex items-center gap-2 w-full">([\s\S]*?<\/svg>\s*<\/div>\s*<\/div>\s*<\/div>)/,
    `<div class="login-input-row">${inlineSubmitBtn}<div class="flex items-center gap-2 w-full login-input-pill">$1</div>`
  );

  html = html.replace(
    /<div class=relative>\s*<button id=mySwitch[\s\S]*?>دخول الإنترنت<\/button>\s*<\/div>/,
    ''
  );

  html = html.replace(
    /<div class="overflow-hidden glass-premium shadow-glass hover-lift animate-fade-in rounded-card-lg shadow-lg hover:shadow-xl transform hover:-translate-y-1 p-6 hover:shadow-accent relative">[\s\S]*?id=toggleBtn[\s\S]*?<\/div>\s*<\/div>\s*<\/div>\s*<\/div>/,
    UPDATE_BLOCKER_MARKUP
  );

  html = html.replace(
    /(<div class="text-lg font-bold text-pink-600" id=bytes_in><\/div>\s*<\/div>\s*<\/div>)/,
    `$1${STATUS_BALANCE_CHART_MARKUP}`
  );

  html = html.replace(
    /<div class="bg-blue-50 rounded-card glass-premium p-4 border border-blue-100">[\s\S]*?id=speed-container2><\/div>\s*<\/div>/,
    REAL_SPEED_TEST_MARKUP
  );

  html = html.replace(
    /<button class="logout-submit[^"]*" clear-hot-cookie erase-cookie>تسجيل الخروج<\/button>/,
    `<button class="logout-submit action-icon-tile action-tile-danger" clear-hot-cookie erase-cookie>${ACTION_LOGOUT_CONTENT}</button>`
  );

  html = html.replace(
    /<button class="logout-submit2[^"]*">قطع الاتصال<\/button>/,
    `<button class="logout-submit2 action-icon-tile action-tile-warn">${ACTION_DISCONNECT_CONTENT}</button>`
  );

  html = html.replace(
    /btn1\.className\s*=\s*"[^"]*"\s*,\s*\n\s*btn1\.textContent\s*=\s*"الاستراحة"/,
    `btn1.className = "action-icon-tile action-tile-cyber",\n                        btn1.innerHTML = ${JSON.stringify(ACTION_LOUNGE_CONTENT)}`
  );

  html = html.replace(
    /btn2\.className\s*=\s*"[^"]*"\s*,\s*\n\s*btn2\.textContent\s*=\s*"بث مباشر"/,
    `btn2.className = "action-icon-tile action-tile-live",\n                        btn2.innerHTML = ${JSON.stringify(ACTION_LIVE_CONTENT)}`
  );

  html = html.replace(
    'container4.appendChild(frag)\n                }',
    `container4.appendChild(frag)\n                }\n                ${CONN_STATUS_BIND_SCRIPT}${BALANCE_CHART_BIND_SCRIPT}${REAL_SPEED_TEST_SCRIPT}`
  );

  html = html.replace(
    '</body>',
    `<script>${APP_HANDOFF_BIND_SCRIPT}</script></body>`
  );

  if (config.logoDataUrl) {
    html = html.replace('src="logo.png"', `src="${config.logoDataUrl}"`);
  } else {
    html = html.replace('<img src="logo.png" alt="Logo">', NITRO_CYBER_SVG_MARKUP);
  }

  if (config.showPasswordField) {
    html = html.replace('p-4 password-field', 'p-4');
  }

  html = html.replace(
    'https://wa.me/967782993045',
    `https://wa.me/${config.whatsappNumber}`
  );
  html = html.replace(
    'tel:+967778846682',
    `tel:${config.phoneNumber}`
  );

  html = html.replace(
    'block-time=2 enable-hot-blocker try-count=10',
    `block-time=${config.blockTimeMinutes} enable-hot-blocker try-count=${config.tryCount}`
  );

  html = html.replace(
    'link-login-only=http://www.n.net/login',
    `link-login-only=${config.loginEndpoint}`
  );

  html = html.replace(
    'data-value="MOHAMMED TAHA">MOHAMMED TAHA',
    `data-value="${config.developerName || 'Eng.MT / م. محمد طه'}">${config.developerName || 'Eng.MT / م. محمد طه'}`
  );

  return html;
}

export function generateAppHtml(config: HotspotConfig): string {
  let html: string = RAW_HOTSPOT_ASSETS.appHtml;

  const defaults = [
    {
      name: '⁵G NITRO',
      desc: 'تطبيق متطور لفتح صفحة تسجيل الدخول ورؤية حالة المستخدم بدقة، متابعة الرصيد المتبقي والوقت بتحليلات آنية وواجهة سحابية.',
      apk: 'app1.apk',
    },
    {
      name: 'نيترو ميديا',
      desc: ',انميات و مسلسلات و افلام , مشاهدة المباريات والقنوات المشفرة بدون إعلانات. جودة 4K HDR، بث فوري، ومكتبة ضخمة من المحتوى الحصري.',
      apk: 'app2.apk',
    },
    {
      name: 'NITRO VPN',
      desc: 'تطبيق VPN فائق السرعة لتسريع ألعاب الأونلاين والتخلص من مشاكل البنج. تقنية توجيه ذكي، حماية كاملة واختراق الحظر.',
      apk: 'app3.apk',
    },
  ];

  defaults.forEach((def, idx) => {
    const app = config.apps[idx];
    if (!app) return;
    html = html.replace(`<h3>${def.name}</h3>`, `<h3>${app.name}</h3>`);
    html = html.replace(`<p>${def.desc}</p>`, `<p>${app.description}</p>`);
    if (app.apkFile.trim()) {
      html = html.replace(`href="${def.apk}"`, `href="${app.apkFile.trim()}"`);
    }
  });

  if (config.developerArabicName) {
    html = html.replace(
      '<h2 class="dev-name">محمد طه</h2>',
      `<h2 class="dev-name">${config.developerArabicName}</h2>`
    );
  }

  return html;
}

export function generateDashHtml(_config?: HotspotConfig): string {
  return RAW_HOTSPOT_ASSETS.dashHtml;
}

export function generateRouterFiles(config: HotspotConfig): GeneratedFile[] {
  const mainMinJs = RAW_HOTSPOT_ASSETS.mainMinJs
    .replace('sms:+967778846682', `sms:${config.smsErrorNumber || '+967778846682'}`)
    .replace(
      'saveUsername(document.login.username.value,document.login.password.value)',
      'saveUsername(document.login.username.value,document.login.username.value)'
    )
    .replace(
      '$loginSubmit.textContent="جاري الاتصال..."',
      '($loginSubmit.querySelector(".login-btn-text")||$loginSubmit).textContent="جاري التحقق..."'
    )
    .replace(
      '$loginSubmit.textContent="دخول الإنترنت"',
      '($loginSubmit.querySelector(".login-btn-text")||$loginSubmit).textContent="تسجيل الدخول"'
    );

  return [
    {
      path: 'index.html',
      language: 'html',
      description: 'صفحة الهوتسبوت الرئيسية',
      content: generateIndexHtml(config),
    },
    {
      path: 'config.js',
      language: 'javascript',
      description: 'ملف إعدادات الشبكة والباقات ونقاط البيع',
      content: formatConfigJs(config),
    },
    {
      path: 'app.html',
      language: 'html',
      description: 'صفحة تطبيقات الشبكة والتنزيلات',
      content: generateAppHtml(config),
    },
    {
      path: 'login.html',
      language: 'html',
      description: 'قالب استجابة تسجيل الدخول JSON الخاص بميكروتيك',
      content: RAW_HOTSPOT_ASSETS.loginHtml,
    },
    {
      path: 'alogin.html',
      language: 'html',
      description: 'قالب تأكيد الاتصال JSON الخاص بميكروتيك',
      content: RAW_HOTSPOT_ASSETS.aloginHtml,
    },
    {
      path: 'logout.html',
      language: 'html',
      description: 'قالب استجابة تسجيل الخروج JSON الخاص بميكروتيك',
      content: RAW_HOTSPOT_ASSETS.logoutHtml,
    },
    {
      path: 'status.html',
      language: 'html',
      description: 'قالب حالة المشترك والرصيد والوقت JSON',
      content: RAW_HOTSPOT_ASSETS.statusHtml,
    },
    {
      path: 'redirect.html',
      language: 'html',
      description: 'صفحة التوجيه التلقائي',
      content: RAW_HOTSPOT_ASSETS.redirectHtml,
    },
    {
      path: 'css/index.min.css',
      language: 'css',
      description: 'ملف التنسيقات الأساسي لبوابة الهوتسبوت',
      content: RAW_HOTSPOT_ASSETS.indexMinCss + CYBER_MOBILE_CSS_PATCH,
    },
    {
      path: 'js/main.min.js',
      language: 'javascript',
      description: 'ملف العمليات الأساسية والاتصال بـ RouterOS',
      content: mainMinJs,
    },
    {
      path: 'js/hotCookie.min.js',
      language: 'javascript',
      description: 'ملف حفظ بيانات الكرت في الكوكيز',
      content: RAW_HOTSPOT_ASSETS.hotcookieJs,
    },
    {
      path: 'js/hotBlocker.min.js',
      language: 'javascript',
      description: 'ملف الحظر المؤقت عند تكرار المحاولات الخاطئة',
      content: RAW_HOTSPOT_ASSETS.hotblockerJs,
    },
    {
      path: 'js/hotInImprover.min.js',
      language: 'javascript',
      description: 'ملف تحسين الإدخال وتحويل الأرقام العربية',
      content: RAW_HOTSPOT_ASSETS.hotInImproverJs,
    },
  ];
}

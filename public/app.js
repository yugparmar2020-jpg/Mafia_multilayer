const socket=io();
const $=id=>document.getElementById(id);
let room=null, me=null, privateData=null, selected=null, reveal=null, chatMessages=[], roleRevealSeen=false;
const panel=$("panel"),game=$("game"),hero=document.querySelector(".hero");
function toast(msg){const t=$("toast");t.textContent=msg;t.classList.add("show");setTimeout(()=>t.classList.remove("show"),2800)}
function showPanel(html){hero.classList.add("hidden");game.classList.add("hidden");panel.classList.remove("hidden");panel.innerHTML=html}
function showGame(){hero.classList.add("hidden");panel.classList.add("hidden");game.classList.remove("hidden")}
function home(){hero.classList.remove("hidden");panel.classList.add("hidden");game.classList.add("hidden")}
$("createOpen").onclick=()=>showPanel(`<h2>CREATE A ROOM</h2><p class="sub">Become GOD and host the game.</p><label class="field">YOUR NICKNAME<input id="nickname" maxlength="20" placeholder="Enter nickname"></label><label class="field">NUMBER OF MAFIA<select id="mafia"><option value="1">1 Mafia</option><option value="2">2 Mafia</option><option value="3">3 Mafia</option></select></label><button class="primary wide" id="create">GENERATE ROOM</button><button class="link wide" id="back">BACK</button>`);
$("joinOpen").onclick=()=>showPanel(`<h2>JOIN A ROOM</h2><p class="sub">Enter the code shared by GOD.</p><label class="field">YOUR NICKNAME<input id="nickname" maxlength="20" placeholder="Enter nickname"></label><label class="field">ROOM CODE<input id="roomcode" maxlength="6" placeholder="6-character code" style="text-transform:uppercase"></label><button class="primary wide" id="join">JOIN GAME</button><button class="link wide" id="back">BACK</button>`);
$("how").onclick=()=>showPanel(`<h2>HOW TO PLAY</h2><p class="sub">A night of secrets. A day of suspicion.</p><div class="result"><b>MAFIA</b><p class="small">Agree on one player to eliminate during the night.</p></div><div class="result"><b>DOCTOR</b><p class="small">Protect one living player. Save the Mafia's target to prevent an elimination.</p></div><div class="result"><b>DETECTIVE</b><p class="small">Investigate one player and privately learn whether they are Mafia.</p></div><div class="result"><b>CIVILIANS</b><p class="small">Discuss and vote to eliminate every Mafia member.</p></div><p class="small">GOD hosts the room and is not a playable character.</p><button class="secondary wide" id="back">CLOSE</button>`);
document.addEventListener("click",e=>{
 if(e.target.id==="back")home();
 if(e.target.id==="create")socket.emit("room:create",{name:$("nickname").value,mafiaCount:$("mafia").value},res=>{if(res.error)return toast(res.error);me=res.playerId;});
 if(e.target.id==="join")socket.emit("room:join",{name:$("nickname").value,code:$("roomcode").value},res=>{if(res.error)return toast(res.error);me=res.playerId;});
 if(e.target.id==="start")socket.emit("game:start");
 if(e.target.id==="continueRole"){roleRevealSeen=true;renderRoom();}
 if(e.target.id==="restart")socket.emit("game:restart");
 if(e.target.id==="copy")navigator.clipboard?.writeText(room.code).then(()=>toast("Room code copied")).catch(()=>toast(room.code));
 if(e.target.id==="confirmAction" && selected)socket.emit("action:select",{targetId:selected});
 if(e.target.id==="confirmVote" && selected)socket.emit("vote:cast",{targetId:selected});
 if(e.target.id==="sendChat"){const input=$("chatInput");if(input.value.trim()){socket.emit("chat:send",{message:input.value});input.value="";}}
 if(e.target.classList.contains("target")){document.querySelectorAll(".target").forEach(x=>x.classList.remove("selected"));e.target.classList.add("selected");selected=e.target.dataset.id;}
});
socket.on("room:update",r=>{room=r;renderRoom()});
socket.on("private:state",p=>{privateData=p;renderRoom()});
socket.on("game:error",toast);
socket.on("action:ack",x=>toast(x.message));
socket.on("vote:ack",toast);
socket.on("chat:message",m=>{chatMessages.push(m);if(chatMessages.length>80)chatMessages.shift();renderChat()});
socket.on("vote:result",r=>{toast(r.eliminated?`${r.eliminated} voted out`:r.tied?"Vote tied":"No elimination")});
socket.on("game:reveal",r=>{reveal=r;renderReveal()});
function fmt(){if(!room?.deadline)return "--:--";let s=Math.max(0,Math.ceil((room.deadline-Date.now())/1000));return `${String(Math.floor(s/60)).padStart(2,"0")}:${String(s%60).padStart(2,"0")}`}
setInterval(()=>{const t=$("timer");if(t)t.textContent=fmt()},250);
function playerCards(filter=true){return room.players.filter(p=>!p.isGod&&(!filter||p.alive))}
function renderRoom(){
 if(!room)return;
 showGame();
 const mePlayer=room.players.find(p=>p.id===me);
 if(room.status==="lobby"){
  game.innerHTML=`<span class="phase">WAITING LOBBY</span><h2>THE ROOM IS READY</h2><p class="sub">Share this code with your crew.</p><div class="code">${room.code}</div><button class="secondary wide" id="copy">COPY ROOM CODE</button><p class="small">${room.players.length-1} player(s) joined · ${room.mafiaCount} Mafia selected</p><div class="players">${room.players.map(p=>`<div class="player">${esc(p.name)} ${p.isGod?'<span class="status">GOD</span>':`<span class="status">${p.connected?'ONLINE':'OFFLINE'}</span>`}</div>`).join("")}</div>${mePlayer?.isGod?`<p class="small">Minimum 5 players, excluding GOD. Roles are assigned randomly.</p><button class="primary wide" id="start">START GAME</button>`:'<p class="muted">Waiting for GOD to start the game…</p>'}`;
  return;
 }
 if(room.status==="finished")return;
 const role=privateData?.role||"";
 if(room.status==="playing" && privateData && !roleRevealSeen){
  const roleLabels={mafia:"MAFIA",doctor:"DOCTOR",detective:"DETECTIVE",civilian:"CIVILIAN",god:"GOD"};
  const descriptions={mafia:"Work with your fellow Mafia members. Eliminate the others without being discovered.",doctor:"Protect one living player each night. Can you keep the innocent alive?",detective:"Investigate one player each night. Use what you learn to expose the Mafia.",civilian:"Observe, debate, and vote. Find every Mafia member to win.",god:"You are the Game Master. Keep the game moving and watch over the players."};
  game.innerHTML=`<span class="phase">YOUR SECRET ROLE</span><h2>THE PAPER HAS YOUR FATE</h2><div class="role-paper"><div class="seal">✦</div><p style="letter-spacing:.2em;font-size:10px">YOUR ROLE IS</p><h3>${roleLabels[role]||"PLAYER"}</h3><p>${descriptions[role]||"Stay alert."}</p></div><p class="small">Keep your role secret. Do not show this screen to other players.</p><button class="primary wide" id="continueRole">CONTINUE</button>`;
  return;
 }
 const roleName={mafia:"MAFIA",doctor:"DOCTOR",detective:"DETECTIVE",civilian:"CIVILIAN",god:"GOD"}[role]||"PLAYER";
 let body="";
 if(room.phase==="mafia"||room.phase==="doctor"||room.phase==="detective"){
   const isMyPhase=role===room.phase;
   const targets=playerCards().filter(p=>p.id!==me);
   body=isMyPhase?`<p class="sub">${room.message}</p>${room.phase==="mafia"&&privateData.mafiaTeammates?.length?`<p class="small">Your Mafia team: ${privateData.mafiaTeammates.map(p=>esc(p.name)).join(", ")}</p>`:""}<div class="card-grid">${targets.map(p=>`<button class="target" data-id="${p.id}">${esc(p.name)}</button>`).join("")}</div><button class="primary wide" id="confirmAction">CONFIRM ${room.phase==="mafia"?"TARGET":room.phase==="doctor"?"PROTECTION":"INVESTIGATION"}</button>${privateData.actionUsed?'<p class="small">Action submitted. Waiting for the phase to finish.</p>':''}`:`<div class="result"><b>${room.phase==="mafia"?"The Mafia is choosing…":room.phase==="doctor"?"The Doctor is deciding…":"The Detective is investigating…"}</b><p class="small">Your role is ${roleName}. Stay alert.</p></div>`;
 }else if(room.phase==="announcement"){
  body=`<div class="result">${esc(room.message)}</div><p class="small">The next phase will begin shortly.</p>`;
 }else if(room.phase==="discussion"){
  body=`<p class="sub">${esc(room.message)}</p><div class="players">${playerCards().map(p=>`<div class="player">${esc(p.name)} <span class="status">ALIVE</span></div>`).join("")}</div><div class="chat" id="chat">${chatMessages.map(m=>`<div class="chatline"><b>${esc(m.name)}:</b> ${esc(m.message)}</div>`).join("")}</div>${mePlayer?.alive&&!mePlayer?.isGod?`<div class="row"><input class="chat-input" id="chatInput" placeholder="Share your suspicion…" maxlength="300"><button class="primary" id="sendChat">SEND</button></div>`:"<p class='small'>You are observing this discussion.</p>"}`;
 }else if(room.phase==="voting"){
  body=`<p class="sub">${esc(room.message)}</p><div class="card-grid">${playerCards().filter(p=>p.id!==me).map(p=>`<button class="target" data-id="${p.id}">${esc(p.name)}</button>`).join("")}</div><button class="primary wide" id="confirmVote">SUBMIT SECRET VOTE</button>`;
 }else if(room.phase==="vote-result"){
  body=`<div class="result">${esc(room.message)}</div>${room.votes?room.votes.counts.map(v=>`<div class="player">${esc(v.name)} <b>${v.count} vote(s)</b></div>`).join(""):""}`;
 }
 game.innerHTML=`<div class="row"><span class="phase">${room.phase.replace("-"," ").toUpperCase()}</span><span class="small" style="text-align:right">ROUND ${room.round}</span></div><h2>${roleName==="GOD"?"GAME MASTER":roleName}</h2><div class="timer" id="timer">${fmt()}</div><p class="small">${room.phase==="discussion"?"Discuss carefully.":room.phase==="voting"?"Your vote is secret.":"The night is full of secrets."}</p>${body}<div class="divider"></div><p class="small">You are ${esc(mePlayer?.name||"a player")}. ${mePlayer?.alive?"Alive":"Eliminated"} · ${room.players.filter(p=>!p.isGod&&p.alive).length} alive</p>`;
 renderChat();
}
function renderChat(){const c=$("chat");if(c){c.innerHTML=chatMessages.map(m=>`<div class="chatline"><b>${esc(m.name)}:</b> ${esc(m.message)}</div>`).join("");c.scrollTop=c.scrollHeight}}
function renderReveal(){
 if(!reveal)return;showGame();
 const names={mafia:"MAFIA",doctor:"DOCTOR",detective:"DETECTIVE",civilian:"CIVILIAN",god:"GOD"};
 game.innerHTML=`<span class="phase">GAME OVER</span><h2>${reveal.winner==="mafia"?"MAFIA WINS":"CIVILIANS WIN"}</h2><div class="role-paper"><div class="seal">✦</div><h3>${reveal.winner==="mafia"?"THE NIGHT BELONGS TO MAFIA":"THE CITY IS SAFE"}</h3><p>All secrets are now revealed.</p></div><h2>FINAL ROLES</h2><div class="players">${reveal.players.map(p=>`<div class="player">${esc(p.name)} <b>${names[p.role]||p.role}</b></div>`).join("")}</div>${room?.players.some(p=>p.isGod&&p.id===me)?'<button class="primary wide" id="restart">PLAY AGAIN</button>':''}`;
}
function esc(s){return String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]))}
if("serviceWorker" in navigator)navigator.serviceWorker.register("/sw.js").catch(()=>{});

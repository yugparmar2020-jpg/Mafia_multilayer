import express from "express";
import http from "http";
import { Server } from "socket.io";
import crypto from "crypto";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: "*" } });
app.use(express.static(path.join(__dirname, "public")));

const rooms = new Map();
const timers = new Map();
const durations = { mafia: 90, doctor: 30, detective: 30, discussion: 240, voting: 45 };

const code = () => crypto.randomBytes(3).toString("hex").toUpperCase();
const uid = () => crypto.randomUUID();
const living = room => room.players.filter(p => p.alive);
const roleCounts = room => ({
  mafia: room.players.filter(p => p.role === "mafia").length,
  nonMafia: room.players.filter(p => p.alive && p.role !== "mafia").length
});
function clearTimer(roomCode) {
  if (timers.has(roomCode)) clearTimeout(timers.get(roomCode));
  timers.delete(roomCode);
}
function publicRoom(room) {
  return {
    code: room.code, status: room.status, phase: room.phase,
    players: room.players.map(p => ({ id:p.id, name:p.name, alive:p.alive, connected:p.connected, isGod:p.isGod })),
    mafiaCount: room.mafiaCount, deadline: room.deadline,
    message: room.message, round: room.round, votes: room.votesClosed ? room.voteSummary : null
  };
}
function sendRoom(room) { io.to(room.code).emit("room:update", publicRoom(room)); }
function privateState(room, playerId) {
  const p = room.players.find(x => x.id === playerId);
  if (!p) return;
  const mafiaTeammates = p.role === "mafia"
    ? room.players.filter(x => x.role === "mafia").map(x => ({id:x.id,name:x.name,alive:x.alive}))
    : [];
  io.to(p.socketId).emit("private:state", {
    role:p.role, isGod:p.isGod, mafiaTeammates,
    investigation:p.investigation ?? null,
    actionUsed:p.actionUsed ?? false
  });
}
function broadcastPrivate(room) { room.players.forEach(p => privateState(room,p.id)); }
function setPhase(room, phase, seconds, message) {
  clearTimer(room.code);
  room.phase = phase;
  room.deadline = Date.now() + seconds * 1000;
  room.message = message;
  room.actionSelections = {};
  room.votesClosed = false;
  sendRoom(room);
  broadcastPrivate(room);
  timers.set(room.code, setTimeout(() => onTimeout(room.code, phase), seconds * 1000));
}
function finishGame(room, winner) {
  clearTimer(room.code);
  room.status = "finished";
  room.phase = "finished";
  room.deadline = null;
  room.winner = winner;
  room.message = winner === "mafia" ? "The Mafia has taken control." : "The civilians have exposed every Mafia member.";
  sendRoom(room);
  io.to(room.code).emit("game:reveal", {
    winner, players: room.players.map(p => ({id:p.id,name:p.name,role:p.role,alive:p.alive}))
  });
}
function checkWin(room) {
  const c = roleCounts(room);
  if (c.mafia === 0) { finishGame(room, "civilians"); return true; }
  if (c.mafia >= c.nonMafia) { finishGame(room, "mafia"); return true; }
  return false;
}
function startNight(room) {
  room.round += 1;
  room.players.forEach(p => { p.actionUsed = false; p.investigation = null; });
  setPhase(room, "mafia", durations.mafia, `Night ${room.round}: Mafia, agree on one target.`);
}
function afterMafia(room) {
  const selected = room.actionSelections.mafia || null;
  room.nightTarget = selected;
  setPhase(room, "doctor", durations.doctor, "Doctor: choose one living player to protect.");
}
function afterDoctor(room) {
  room.doctorTarget = room.actionSelections.doctor || null;
  setPhase(room, "detective", durations.detective, "Detective: investigate one living player.");
}
function afterDetective(room) {
  const target = room.nightTarget;
  const saved = target && room.doctorTarget === target;
  if (target && !saved) {
    const victim = room.players.find(p => p.id === target);
    if (victim) victim.alive = false;
    room.message = `${victim?.name || "A player"} was found eliminated.`;
  } else {
    room.message = "Morning: nobody was eliminated.";
  }
  sendRoom(room);
  if (checkWin(room)) return;
  setPhase(room, "announcement", 5, room.message);
  clearTimer(room.code);
  timers.set(room.code, setTimeout(() => startDiscussion(room), 5000));
}
function startDiscussion(room) {
  setPhase(room, "discussion", durations.discussion, "Discuss who you suspect. You have 4 minutes.");
}
function startVoting(room) {
  room.ballots = {};
  setPhase(room, "voting", durations.voting, "Vote privately for one living player.");
}
function resolveVotes(room) {
  clearTimer(room.code);
  room.votesClosed = true;
  const counts = {};
  Object.values(room.ballots).forEach(id => counts[id] = (counts[id] || 0) + 1);
  const max = Math.max(0, ...Object.values(counts));
  const leaders = Object.keys(counts).filter(id => counts[id] === max && max > 0);
  let eliminated = null;
  if (leaders.length === 1) {
    eliminated = room.players.find(p => p.id === leaders[0] && p.alive);
    if (eliminated) eliminated.alive = false;
  }
  room.voteSummary = {
    counts: room.players.filter(p => p.alive || counts[p.id]).map(p => ({name:p.name,count:counts[p.id] || 0})),
    eliminated: eliminated?.name || null, tied: leaders.length > 1
  };
  room.phase = "vote-result";
  room.deadline = Date.now() + 6000;
  room.message = eliminated ? `${eliminated.name} was voted out.` : (leaders.length > 1 ? "The vote is tied. Nobody is eliminated." : "No votes were cast. Nobody is eliminated.");
  sendRoom(room);
  io.to(room.code).emit("vote:result", room.voteSummary);
  if (checkWin(room)) return;
  timers.set(room.code, setTimeout(() => startNight(room), 6000));
}
function onTimeout(roomCode, phase) {
  const room = rooms.get(roomCode);
  if (!room || room.phase !== phase) return;
  if (phase === "mafia") afterMafia(room);
  else if (phase === "doctor") afterDoctor(room);
  else if (phase === "detective") afterDetective(room);
  else if (phase === "discussion") startVoting(room);
  else if (phase === "voting") resolveVotes(room);
}
function reject(socket, message) { socket.emit("game:error", message); }

io.on("connection", socket => {
  socket.on("room:create", ({name, mafiaCount}, cb = () => {}) => {
    name = String(name || "").trim().slice(0,20);
    mafiaCount = Number(mafiaCount);
    if (!name || !Number.isInteger(mafiaCount) || mafiaCount < 1) return cb({error:"Enter a nickname and valid Mafia count."});
    let roomCode; do { roomCode = code(); } while (rooms.has(roomCode));
    const god = {id:uid(), socketId:socket.id, name, isGod:true, alive:true, connected:true};
    const room = {code:roomCode, godId:god.id, players:[god], mafiaCount, status:"lobby", phase:"lobby", round:0, deadline:null, message:"Waiting for players to join."};
    rooms.set(roomCode, room); socket.join(roomCode); socket.data.room=roomCode; socket.data.player=god.id;
    cb({code:roomCode, playerId:god.id}); sendRoom(room);
  });
  socket.on("room:join", ({code:roomCode,name}, cb = () => {}) => {
    roomCode = String(roomCode || "").trim().toUpperCase();
    name = String(name || "").trim().slice(0,20);
    const room = rooms.get(roomCode);
    if (!room || room.status !== "lobby") return cb({error:"Room not found or the game has already started."});
    if (!name) return cb({error:"Enter a nickname."});
    if (room.players.some(p => p.name.toLowerCase() === name.toLowerCase())) return cb({error:"That nickname is already taken."});
    const p = {id:uid(), socketId:socket.id, name, alive:true, connected:true, isGod:false};
    room.players.push(p); socket.join(roomCode); socket.data.room=roomCode; socket.data.player=p.id;
    cb({code:roomCode, playerId:p.id}); sendRoom(room);
  });
  socket.on("game:start", () => {
    const room = rooms.get(socket.data.room);
    if (!room || room.godId !== socket.data.player || room.status !== "lobby") return reject(socket,"Only GOD can start the game.");
    const participants = room.players.filter(p => !p.isGod);
    if (participants.length < 5) return reject(socket,"At least 5 players (excluding GOD) are required.");
    if (room.mafiaCount > participants.length - 3) return reject(socket,"Choose fewer Mafia members so the Doctor, Detective, and at least one Civilian can play.");
    const roles = [];
    for(let i=0;i<room.mafiaCount;i++) roles.push("mafia");
    roles.push("doctor","detective");
    while(roles.length < participants.length) roles.push("civilian");
    for(let i=roles.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[roles[i],roles[j]]=[roles[j],roles[i]];}
    participants.forEach((p,i)=>{p.role=roles[i];p.alive=true;});
    room.status="playing";
    room.players.find(p=>p.isGod).role="god";
    sendRoom(room); broadcastPrivate(room); startNight(room);
  });
  socket.on("action:select", ({targetId}) => {
    const room = rooms.get(socket.data.room);
    const p = room?.players.find(x=>x.id===socket.data.player);
    if (!room || !p || !p.alive || !["mafia","doctor","detective"].includes(room.phase)) return reject(socket,"You cannot act right now.");
    const target = room.players.find(x=>x.id===targetId && x.alive && !x.isGod);
    if (!target || target.id===p.id) return reject(socket,"Choose another living player.");
    if (room.phase === "mafia" && target.role === "mafia") return reject(socket,"Mafia cannot target another Mafia member.");
    if (p.actionUsed) return reject(socket,"You have already submitted an action.");
    if (room.phase==="mafia" && p.role!=="mafia") return reject(socket,"Only Mafia can choose a target.");
    if (room.phase==="doctor" && p.role!=="doctor") return reject(socket,"Only the Doctor can protect someone.");
    if (room.phase==="detective" && p.role!=="detective") return reject(socket,"Only the Detective can investigate.");
    if (room.phase==="mafia") {
      room.actionSelections.mafiaVotes ||= {};
      room.actionSelections.mafiaVotes[p.id]=targetId;
      const mafia = room.players.filter(x=>x.role==="mafia" && x.alive);
      const votes = Object.values(room.actionSelections.mafiaVotes);
      const agreed = mafia.length && mafia.every(m=>room.actionSelections.mafiaVotes[m.id]===targetId);
      if (agreed) room.actionSelections.mafia=targetId;
      else if (votes.length===mafia.length) room.actionSelections.mafia=null;
      p.actionUsed=true;
      socket.emit("action:ack",{message:agreed?"Mafia agreement reached.":"Selection submitted; waiting for other Mafia members."});
      const allDone=mafia.every(m=>room.actionSelections.mafiaVotes[m.id]);
      if(allDone) afterMafia(room);
    } else {
      p.actionUsed=true;
      room.actionSelections[room.phase]=targetId;
      if(room.phase==="detective") {
        p.investigation={targetId,result:target.role==="mafia"};
        privateState(room,p.id);
        afterDetective(room);
      } else {
        afterDoctor(room);
      }
    }
  });
  socket.on("vote:cast", ({targetId}) => {
    const room=rooms.get(socket.data.room);
    const p=room?.players.find(x=>x.id===socket.data.player);
    if(!room || room.phase!=="voting" || !p || !p.alive || p.isGod) return reject(socket,"Voting is not available.");
    if(room.ballots[p.id]) return reject(socket,"You have already voted.");
    const target=room.players.find(x=>x.id===targetId && x.alive && !x.isGod);
    if(!target || target.id===p.id) return reject(socket,"Choose another living player.");
    room.ballots[p.id]=targetId;
    socket.emit("vote:ack","Your vote has been submitted.");
    const voters=living(room).filter(x=>!x.isGod);
    if(voters.every(x=>room.ballots[x.id])) resolveVotes(room);
  });
  socket.on("chat:send", ({message}) => {
    const room=rooms.get(socket.data.room);
    const p=room?.players.find(x=>x.id===socket.data.player);
    if(!room || room.phase!=="discussion" || !p?.alive || p.isGod) return;
    const clean=String(message||"").trim().slice(0,300);
    if(clean) io.to(room.code).emit("chat:message",{name:p.name,message:clean,at:Date.now()});
  });
  socket.on("game:restart", () => {
    const room=rooms.get(socket.data.room);
    if(!room || room.godId!==socket.data.player) return;
    clearTimer(room.code); room.players=room.players.filter(p=>p.isGod);
    room.status="lobby"; room.phase="lobby"; room.round=0; room.deadline=null; room.message="Waiting for players to join.";
    sendRoom(room);
  });
  socket.on("disconnect", () => {
    const room=rooms.get(socket.data.room);
    const p=room?.players.find(x=>x.id===socket.data.player);
    if(p){p.connected=false;sendRoom(room);}
  });
});

const PORT=process.env.PORT || 3000;
server.listen(PORT,()=>console.log(`Mafia server running on http://localhost:${PORT}`));

import express from 'express';
import { createServer } from 'http';
import { Server } from 'socket.io';

const app = express();
const httpServer = createServer(app);
const io = new Server(httpServer, {
  cors: { origin: '*', methods: ['GET', 'POST'] }
});

let state = {
  score: 100, riskLevel: 'LOW', cheatProbability: 0, events: [], elapsed: 0, riskHistory: [100]
};

let startTime = Date.now();
let heartbeatInterval = null;
const lastEventTimes = {}; // Tracks cooldowns

// FEATURE 2: Fix Event Time Display (Formats to MM:SS)
const formatTime = (totalSeconds) => {
  if (isNaN(totalSeconds) || totalSeconds < 0) return "00:00";
  const m = Math.floor(totalSeconds / 60).toString().padStart(2, '0');
  const s = (totalSeconds % 60).toString().padStart(2, '0');
  return `${m}:${s}`;
};

const calculateRisk = (score) => {
  if (score >= 80) return 'LOW';
  if (score >= 50) return 'MEDIUM';
  return 'HIGH';
};

io.on('connection', (socket) => {
  console.log('Client connected:', socket.id);
  socket.emit('state_update', state);

  socket.on('sus_event', (data) => {
    const now = Date.now();
    const eventType = data.type;

    // Server-side Anti-Spam Cooldown (5 seconds)
    if (lastEventTimes[eventType] && (now - lastEventTimes[eventType] < 5000)) return;
    lastEventTimes[eventType] = now;

    const currentElapsed = Math.floor((now - startTime) / 1000) || 0;
    
    state.score = Math.max(0, Math.min(100, state.score - (data.penalty || 0)));
    state.riskLevel = calculateRisk(state.score);
    
    // Create new event with formatted time & snapshot
    const newEvent = {
      id: now.toString(),
      type: eventType,
      time: formatTime(currentElapsed), // Time formatted here!
      snapshot: data.snapshot || null,
      severity: state.score < 50 ? 'HIGH' : 'MEDIUM'
    };
    
    state.events.unshift(newEvent);

    const eventFactor = state.events.length * 8; 
    const scoreFactor = (100 - state.score) * 0.5;
    state.cheatProbability = Math.min(100, Math.floor(eventFactor + scoreFactor));

    io.emit('state_update', state);
  });

  socket.on('reset', () => {
    startTime = Date.now();
    state = { score: 100, riskLevel: 'LOW', cheatProbability: 0, events: [], elapsed: 0, riskHistory: [100] };
    for (let key in lastEventTimes) delete lastEventTimes[key]; 
    io.emit('state_update', state);
  });

  socket.on('disconnect', () => console.log('Client disconnected'));
});

const startHeartbeat = () => {
  if (heartbeatInterval) clearInterval(heartbeatInterval);
  heartbeatInterval = setInterval(() => {
    state.elapsed = Math.floor((Date.now() - startTime) / 1000) || 0;
    state.riskHistory.push(state.score);
    if (state.riskHistory.length > 60) state.riskHistory.shift();
    io.emit('state_update', state);
  }, 1000);
};

startHeartbeat();

const PORT = process.env.PORT || 3001;
httpServer.listen(PORT, () => console.log(`Server running on port ${PORT}`));
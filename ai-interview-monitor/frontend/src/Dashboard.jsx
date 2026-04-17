import React, { useEffect, useState, useRef, useCallback } from 'react';
import { socket } from './socket';
import { setupDetectors, setupFaceDetection } from './detectors';

export default function Dashboard() {
  // --- STATE & LOGIC (UNCHANGED) ---
  const [sessionState, setSessionState] = useState({
    score: 100,
    riskLevel: 'LOW',
    events: [],
    elapsed: 0,
    riskHistory: []
  });
  const [isConnected, setIsConnected] = useState(false);
  const [isWebcamActive, setIsWebcamActive] = useState(false);
  const [isFlashing, setIsFlashing] = useState(false); // NEW: Flash effect state
  
  const videoRef = useRef(null);
  const cleanupDetectorsRef = useRef(null);
  const cleanupFaceRef = useRef(null);
  const prevEventsLength = useRef(0);

  // Hook 1: Sockets & Detectors
  useEffect(() => {
    socket.connect();

    const onConnect = () => {
      setIsConnected(true);
      socket.emit('reset');
      setTimeout(() => {
        cleanupDetectorsRef.current = setupDetectors((event) => {
          socket.emit('sus_event', event);
        });
      }, 2000);
    };

    const onDisconnect = () => setIsConnected(false);
    const onStateUpdate = (newState) => setSessionState(newState);

    socket.on('connect', onConnect);
    socket.on('disconnect', onDisconnect);
    socket.on('state_update', onStateUpdate);

    return () => {
      socket.off('connect', onConnect);
      socket.off('disconnect', onDisconnect);
      socket.off('state_update', onStateUpdate);
      socket.disconnect();
      if (cleanupDetectorsRef.current) cleanupDetectorsRef.current();
    };
  }, []);

  // Hook 2: Trigger Camera Flash on New Event
  useEffect(() => {
    if (sessionState.events.length > prevEventsLength.current) {
      setIsFlashing(true);
      setTimeout(() => setIsFlashing(false), 400); // Remove flash after 400ms
    }
    prevEventsLength.current = sessionState.events.length;
  }, [sessionState.events]);

  // Hook 3: Webcam Setup
  const toggleWebcam = useCallback(async () => {
    if (isWebcamActive) {
      const stream = videoRef.current?.srcObject;
      if (stream) stream.getTracks().forEach(track => track.stop());
      if (videoRef.current) videoRef.current.srcObject = null;
      setIsWebcamActive(false);
      if (cleanupFaceRef.current) cleanupFaceRef.current();
    } else {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ video: true });
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          setIsWebcamActive(true);
          cleanupFaceRef.current = setupFaceDetection(videoRef.current, (event) => {
             socket.emit('sus_event', event);
          });
        }
      } catch (err) {
        console.error("Webcam access denied", err);
        alert("Webcam access is required for monitoring.");
      }
    }
  }, [isWebcamActive]);

  useEffect(() => {
    return () => {
      if (cleanupFaceRef.current) cleanupFaceRef.current();
      const stream = videoRef.current?.srcObject;
      if (stream) stream.getTracks().forEach(track => track.stop());
    };
  }, []);

  // --- UI HELPERS ---
  const formatTime = (seconds) => {
    const m = Math.floor(seconds / 60).toString().padStart(2, '0');
    const s = (seconds % 60).toString().padStart(2, '0');
    return `${m}:${s}`;
  };

  const getRiskColor = (level, type = 'text') => {
    if (level === 'HIGH') return type === 'text' ? 'text-rose-500' : 'bg-rose-500';
    if (level === 'MEDIUM') return type === 'text' ? 'text-amber-500' : 'bg-amber-500';
    return type === 'text' ? 'text-emerald-500' : 'bg-emerald-500';
  };

  const getEventIcon = (type) => {
    if (type.toLowerCase().includes('tab')) return '🖥️';
    if (type.toLowerCase().includes('face')) return '👤';
    return '⏱️';
  };

  // --- SVG GRAPH GENERATORS ---
  const getGraphCoordinates = () => {
    const history = sessionState.riskHistory;
    if (history.length === 0) return [];
    const width = 400;
    const height = 100;
    const step = width / (Math.max(history.length - 1, 1));
    return history.map((score, index) => ({
      x: index * step,
      y: height - (score / 100) * height
    }));
  };

  const coords = getGraphCoordinates();
  const linePath = coords.length > 0 
    ? coords.map((c, i) => `${i === 0 ? 'M' : 'L'} ${c.x} ${c.y}`).join(" ") 
    : "";
  
  // Create a closed path for the gradient fill below the line
  const fillPath = coords.length > 0
    ? `${linePath} L 400 100 L 0 100 Z`
    : "";

  return (
    <div className="min-h-screen text-slate-200 p-4 md:p-8 font-sans selection:bg-blue-500/30">
      <div className="max-w-7xl mx-auto space-y-6">
        
        {/* HEADER */}
        <header className="flex flex-col md:flex-row justify-between items-start md:items-center pb-6 border-b border-white/10">
          <div>
            <div className="flex items-center gap-3">
              <div className="relative flex h-3 w-3">
                {isConnected && <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>}
                <span className={`relative inline-flex rounded-full h-3 w-3 ${isConnected ? 'bg-emerald-500' : 'bg-rose-500'}`}></span>
              </div>
              <h1 className="text-2xl md:text-3xl font-bold tracking-tight bg-gradient-to-r from-white to-slate-400 bg-clip-text text-transparent">
                Interview Monitor Pro
              </h1>
            </div>
            <p className="text-slate-400 text-sm mt-1 ml-6">AI-Powered Integrity Analysis</p>
          </div>
          <div className="mt-4 md:mt-0 flex items-center gap-4 bg-white/5 px-4 py-2 rounded-full border border-white/5 backdrop-blur-sm">
            <span className="text-slate-400 text-sm font-medium">Session Timer:</span>
            <span className="text-xl font-mono text-white tracking-wider">{formatTime(sessionState.elapsed)}</span>
          </div>
        </header>

        {/* HIGH RISK ALERT BANNER */}
        {sessionState.score < 50 && (
          <div className="bg-rose-500/10 border border-rose-500/30 p-4 rounded-xl flex items-center gap-4 animate-pulse shadow-[0_0_20px_rgba(244,63,94,0.1)]">
            <span className="text-2xl">⚠️</span>
            <div>
              <h3 className="text-rose-400 font-bold text-lg">High Risk Behavior Detected</h3>
              <p className="text-rose-400/80 text-sm">The integrity score has dropped below the acceptable threshold. Session flagged.</p>
            </div>
          </div>
        )}

        {/* TOP METRICS GRID */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 md:gap-6">
          
          {/* Integrity Score Card */}
          <div className="bg-slate-900/50 backdrop-blur-md border border-white/5 p-6 rounded-2xl shadow-xl flex flex-col justify-between relative overflow-hidden group">
            <div className="absolute top-0 right-0 p-4 opacity-10 group-hover:opacity-20 transition-opacity">
              <svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg>
            </div>
            <h2 className="text-slate-400 text-sm font-medium tracking-wide uppercase">Integrity Score</h2>
            <div className={`text-6xl font-black mt-2 tracking-tighter ${getRiskColor(sessionState.riskLevel)} transition-colors duration-500`}>
              {sessionState.score}
            </div>
          </div>

          {/* Risk Level Badge */}
          <div className="bg-slate-900/50 backdrop-blur-md border border-white/5 p-6 rounded-2xl shadow-xl flex flex-col justify-center items-start">
            <h2 className="text-slate-400 text-sm font-medium tracking-wide uppercase mb-4">Current Status</h2>
            <div className={`px-4 py-2 rounded-full text-sm font-bold tracking-widest border shadow-lg ${
              sessionState.riskLevel === 'HIGH' ? 'bg-rose-500/20 border-rose-500/50 text-rose-400 shadow-rose-500/20' :
              sessionState.riskLevel === 'MEDIUM' ? 'bg-amber-500/20 border-amber-500/50 text-amber-400 shadow-amber-500/20' :
              'bg-emerald-500/20 border-emerald-500/50 text-emerald-400 shadow-emerald-500/20'
            }`}>
              {sessionState.riskLevel} RISK
            </div>
          </div>

          {/* Focus Progress Bar */}
          <div className="bg-slate-900/50 backdrop-blur-md border border-white/5 p-6 rounded-2xl shadow-xl flex flex-col justify-center lg:col-span-2">
            <div className="flex justify-between items-end mb-3">
              <h2 className="text-slate-400 text-sm font-medium tracking-wide uppercase">Focus Retention</h2>
              <span className="text-white font-mono">{sessionState.score}%</span>
            </div>
            <div className="h-3 w-full bg-slate-800 rounded-full overflow-hidden border border-white/5 shadow-inner">
              <div 
                className={`h-full rounded-full transition-all duration-1000 ease-out ${getRiskColor(sessionState.riskLevel, 'bg')}`}
                style={{ width: `${sessionState.score}%` }}
              />
            </div>
            <div className="flex justify-between text-xs text-slate-500 mt-2 font-medium">
              <span>0%</span>
              <span>Acceptable: 80%+</span>
              <span>100%</span>
            </div>
          </div>
        </div>

        {/* MIDDLE SECTION: Graph & Webcams */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          
          {/* Live Chart */}
          <div className="bg-slate-900/50 backdrop-blur-md border border-white/5 p-6 rounded-2xl shadow-xl lg:col-span-2 flex flex-col">
            <div className="flex justify-between items-center mb-6">
              <h2 className="text-white font-semibold flex items-center gap-2">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M3 3v18h18"/><path d="m19 9-5 5-4-4-3 3"/></svg>
                Real-time Focus Trend
              </h2>
              <span className="text-xs font-medium px-2 py-1 bg-white/5 rounded text-slate-400 border border-white/5">Last 60s</span>
            </div>
            <div className="flex-1 w-full bg-slate-950/50 rounded-xl relative overflow-hidden border border-white/5">
              <svg width="100%" height="100%" viewBox="0 0 400 100" preserveAspectRatio="none" className="absolute top-0 left-0">
                <defs>
                  <linearGradient id="gradientFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor={sessionState.riskLevel === 'HIGH' ? '#f43f5e' : '#3b82f6'} stopOpacity="0.3" />
                    <stop offset="100%" stopColor={sessionState.riskLevel === 'HIGH' ? '#f43f5e' : '#3b82f6'} stopOpacity="0.0" />
                  </linearGradient>
                </defs>
                <path d={fillPath} fill="url(#gradientFill)" />
                <path 
                  d={linePath} 
                  fill="none" 
                  stroke={sessionState.riskLevel === 'HIGH' ? '#f43f5e' : '#60a5fa'} 
                  strokeWidth="3"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  vectorEffect="non-scaling-stroke"
                  className="transition-all duration-300"
                />
              </svg>
            </div>
          </div>

          {/* Webcam Panel */}
          <div className="bg-slate-900/50 backdrop-blur-md border border-white/5 p-6 rounded-2xl shadow-xl flex flex-col">
            <div className="flex justify-between items-center mb-4">
              <h2 className="text-white font-semibold flex items-center gap-2">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/><circle cx="12" cy="13" r="4"/></svg>
                Candidate Feed
              </h2>
              {isWebcamActive && (
                <span className="flex items-center gap-1.5 text-xs font-bold text-rose-500 bg-rose-500/10 px-2 py-1 rounded border border-rose-500/20">
                  <span className="h-1.5 w-1.5 rounded-full bg-rose-500 animate-pulse"></span>
                  LIVE
                </span>
              )}
            </div>
            
            <div className="relative aspect-video bg-slate-950 rounded-xl overflow-hidden border border-white/10 shadow-inner group flex-1">
              {/* Flash Overlay */}
              {isFlashing && <div className="absolute inset-0 z-50 animate-flash pointer-events-none"></div>}
              
              <video 
                ref={videoRef} 
                autoPlay 
                playsInline 
                muted 
                className={`w-full h-full object-cover transition-opacity duration-500 ${!isWebcamActive ? 'opacity-0' : 'opacity-100'}`}
              />
              
              {!isWebcamActive && (
                <div className="absolute inset-0 flex flex-col items-center justify-center text-slate-500 gap-3">
                  <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5"><path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/><line x1="3" y1="3" x2="21" y2="21"/></svg>
                  <span className="text-sm font-medium">Camera Offline</span>
                </div>
              )}
              
              <div className="absolute bottom-4 left-0 right-0 flex justify-center opacity-0 group-hover:opacity-100 transition-opacity">
                <button 
                  onClick={toggleWebcam}
                  className={`px-5 py-2 rounded-full text-sm font-bold shadow-lg backdrop-blur-md transition-transform hover:scale-105 active:scale-95 ${
                    isWebcamActive 
                      ? 'bg-rose-500/80 text-white border border-rose-400' 
                      : 'bg-blue-600 text-white border border-blue-500 shadow-blue-500/25'
                  }`}
                >
                  {isWebcamActive ? 'Stop Feed' : 'Start Camera'}
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* BOTTOM SECTION: Event Log */}
        <div className="bg-slate-900/50 backdrop-blur-md border border-white/5 p-6 rounded-2xl shadow-xl flex flex-col max-h-[400px]">
          <div className="flex justify-between items-center mb-6 pb-4 border-b border-white/5">
            <h2 className="text-white font-semibold flex items-center gap-2">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><line x1="8" y1="6" x2="21" y2="6"/><line x1="8" y1="12" x2="21" y2="12"/><line x1="8" y1="18" x2="21" y2="18"/><line x1="3" y1="6" x2="3.01" y2="6"/><line x1="3" y1="12" x2="3.01" y2="12"/><line x1="3" y1="18" x2="3.01" y2="18"/></svg>
              Activity Log
            </h2>
            <div className="flex gap-2 text-xs">
              <span className="bg-rose-500/20 text-rose-400 px-3 py-1.5 rounded-full border border-rose-500/20 font-medium tracking-wide">
                {sessionState.events.length} Infractions
              </span>
            </div>
          </div>
          
          <div className="flex-1 overflow-y-auto pr-2 space-y-3 custom-scrollbar">
            {sessionState.events.length === 0 ? (
              <div className="flex flex-col items-center justify-center h-32 text-slate-500 gap-2">
                <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg>
                <p>Clean session. No suspicious activity detected.</p>
              </div>
            ) : (
              sessionState.events.map((ev, i) => (
                <div 
                  key={ev.id} 
                  className="animate-slide-in flex justify-between items-center p-4 bg-slate-800/50 hover:bg-slate-800 border border-white/5 rounded-xl transition-colors"
                >
                  <div className="flex items-center gap-4">
                    <div className="w-10 h-10 rounded-full bg-slate-900 border border-white/5 flex items-center justify-center text-lg shadow-inner">
                      {getEventIcon(ev.type)}
                    </div>
                    <div>
                      <span className="block font-semibold text-slate-200">{ev.type}</span>
                      <span className="block text-xs text-rose-400 font-medium mt-0.5">Score Penalty Applied</span>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 bg-slate-950 px-3 py-1.5 rounded-md border border-white/5">
                    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="text-slate-500"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>
                    <span className="text-slate-300 font-mono text-sm tracking-wide">
                      {ev.time}
                    </span>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
        
      </div>
    </div>
  );
}
import React, { useEffect, useState, useRef, useCallback } from 'react';
import { socket } from './socket';
import { setupDetectors, setupFaceDetection } from './detectors';
import { setupVisionMonitoring } from './advancedDetectors';
import { startMultipleFaceDetection } from './face'; // NEW: MediaPipe integration

export function ToastAlerts({ latestEvent }) {
  const [toasts, setToasts] = useState([]);
  const lastEventId = useRef(null);

  useEffect(() => {
    if (!latestEvent || latestEvent.id === lastEventId.current) return;
    lastEventId.current = latestEvent.id; 
    const toastId = Date.now();
    setToasts(prev => [...prev, { _toastId: toastId, ...latestEvent }]);
    const timer = setTimeout(() => setToasts(prev => prev.filter(t => t._toastId !== toastId)), 4000);
    return () => clearTimeout(timer);
  }, [latestEvent]);

  if (toasts.length === 0) return null;

  return (
    <div className="fixed top-6 right-6 z-[100] flex flex-col gap-3 pointer-events-none">
      {toasts.map(toast => (
        <div key={toast._toastId} className="animate-slide-in flex items-center gap-3 bg-slate-900/90 backdrop-blur-md border border-rose-500/50 text-rose-200 px-5 py-3 rounded-xl shadow-2xl">
          <span className="text-xl">⚠️</span>
          <div className="flex flex-col">
            <span className="font-bold text-sm text-white capitalize">{toast.type.replace(/_/g, ' ')}</span>
            <span className="text-xs text-rose-400">At {toast.time}</span>
          </div>
        </div>
      ))}
    </div>
  );
}

export default function Dashboard() {
  const [sessionState, setSessionState] = useState({ score: 100, cheatProbability: 0, events: [], elapsed: 0, riskHistory: [] });
  const [isConnected, setIsConnected] = useState(false);
  const [isWebcamActive, setIsWebcamActive] = useState(false);
  const [isFlashing, setIsFlashing] = useState(false);
  const [selectedSnapshot, setSelectedSnapshot] = useState(null);
  const [showReport, setShowReport] = useState(false);
  const [faceStatus, setFaceStatus] = useState('⏳ Waiting...');
  const [lastEventTimes, setLastEventTimes] = useState({});
  
  const videoRef = useRef(null);
  const canvasRef = useRef(null);
  const cleanupRefs = useRef({ basic: null, face: null, vision: null, multiFace: null });
  const prevEventsLength = useRef(0);

  const captureSnapshot = () => {
    try {
      if (!videoRef.current || !canvasRef.current || !isWebcamActive) return null;
      const video = videoRef.current;
      const canvas = canvasRef.current;
      canvas.width = video.videoWidth || 320;
      canvas.height = video.videoHeight || 240;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      return canvas.toDataURL('image/jpeg', 0.5);
    } catch (err) {
      return null;
    }
  };

  const handleSuspiciousEvent = (eventData) => {
    const now = Date.now();
    // Normalize event types to UPPER_SNAKE_CASE for consistency
    const eventType = eventData.type.toUpperCase().replace(/ /g, '_').replace(/[\(\)]/g, '');
    
    // Frontend cooldown: 5 seconds per event type
    if (lastEventTimes[eventType] && (now - lastEventTimes[eventType] < 5000)) {
      return;
    }
    
    // Update cooldown state
    setLastEventTimes(prev => ({ ...prev, [eventType]: now }));
    
    // Wait slightly for webcam frame if needed
    setTimeout(() => {
      const snapshot = captureSnapshot();
      socket.emit('sus_event', { ...eventData, type: eventType, snapshot });
    }, 100);
  };

  useEffect(() => {
    socket.connect();
    const onConnect = () => {
      setIsConnected(true);
      socket.emit('reset');
      setTimeout(() => {
        cleanupRefs.current.basic = setupDetectors(handleSuspiciousEvent);
      }, 2000);
    };

    socket.on('connect', onConnect);
    socket.on('disconnect', () => setIsConnected(false));
    socket.on('state_update', (newState) => setSessionState(newState));

    return () => {
      socket.disconnect();
      Object.values(cleanupRefs.current).forEach(cleanup => cleanup && cleanup());
    };
  }, [isWebcamActive]);

  const toggleWebcam = useCallback(async () => {
    if (isWebcamActive) {
      if (videoRef.current?.srcObject) videoRef.current.srcObject.getTracks().forEach(t => t.stop());
      if (videoRef.current) videoRef.current.srcObject = null;
      setIsWebcamActive(false);
      setFaceStatus('❌ Camera Offline');
      if (cleanupRefs.current.face) cleanupRefs.current.face();
      if (cleanupRefs.current.vision) cleanupRefs.current.vision();
      if (cleanupRefs.current.multiFace) cleanupRefs.current.multiFace();
    } else {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          setIsWebcamActive(true);
          setFaceStatus('✅ Face Detected');
          
          // Start all vision detectors
          cleanupRefs.current.face = setupFaceDetection(videoRef.current, handleSuspiciousEvent);
          cleanupRefs.current.vision = setupVisionMonitoring(videoRef.current, handleSuspiciousEvent, setFaceStatus);
          cleanupRefs.current.multiFace = startMultipleFaceDetection(videoRef.current, handleSuspiciousEvent); // MediaPipe
        }
      } catch (err) {
        alert("Webcam access required.");
      }
    }
  }, [isWebcamActive]);

  useEffect(() => {
    if (sessionState.events.length > prevEventsLength.current) {
      setIsFlashing(true);
      setTimeout(() => setIsFlashing(false), 400);
    }
    prevEventsLength.current = sessionState.events.length;
  }, [sessionState.events]);

  const formatTime = (s) => `${Math.floor(s / 60).toString().padStart(2, '0')}:${(s % 60).toString().padStart(2, '0')}`;
  
  const getGraphCoords = () => {
    const history = sessionState.riskHistory;
    if (history.length === 0) return [];
    const step = 400 / Math.max(history.length - 1, 1);
    return history.map((score, i) => ({ x: i * step, y: 100 - (score / 100) * 100 }));
  };
  const coords = getGraphCoords();
  const linePath = coords.length > 0 ? coords.map((c, i) => `${i === 0 ? 'M' : 'L'} ${c.x} ${c.y}`).join(" ") : "";
  const fillPath = coords.length > 0 ? `${linePath} L 400 100 L 0 100 Z` : "";

  return (
    <div className="min-h-screen bg-[#030712] text-slate-200 p-4 md:p-8 relative">
      <ToastAlerts latestEvent={sessionState.events[0]} />
      <canvas ref={canvasRef} className="hidden" />

      <div className="max-w-7xl mx-auto space-y-6">
        <header className="flex justify-between items-center pb-6 border-b border-white/10">
          <div className="flex items-center gap-3">
             <div className="relative flex h-3 w-3">
                {isConnected && <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>}
                <span className={`relative inline-flex rounded-full h-3 w-3 ${isConnected ? 'bg-emerald-500' : 'bg-rose-500'}`}></span>
              </div>
            <h1 className="text-3xl font-bold bg-gradient-to-r from-blue-400 to-emerald-400 bg-clip-text text-transparent">AI Proctor Core</h1>
          </div>
          <div className="flex gap-4 items-center">
            <span className="text-xl font-mono">{formatTime(sessionState.elapsed)}</span>
            <button onClick={() => setShowReport(true)} className="bg-rose-600 hover:bg-rose-700 text-white px-4 py-2 rounded-lg font-bold transition-colors">
              End Session & Report
            </button>
          </div>
        </header>

        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          <div className="bg-slate-900/50 p-6 rounded-2xl border border-white/5">
            <h2 className="text-slate-400 text-xs font-bold uppercase tracking-wider">Integrity Score</h2>
            <div className={`text-4xl font-black mt-2 ${sessionState.score < 50 ? 'text-rose-500' : sessionState.score < 80 ? 'text-amber-500' : 'text-emerald-500'}`}>
              {sessionState.score}
            </div>
          </div>
          <div className="bg-slate-900/50 p-6 rounded-2xl border border-white/5">
            <h2 className="text-slate-400 text-xs font-bold uppercase tracking-wider">Cheating Prob.</h2>
            <div className={`text-4xl font-black mt-2 ${sessionState.cheatProbability > 50 ? 'text-rose-500' : 'text-blue-500'}`}>
              {sessionState.cheatProbability}%
            </div>
          </div>
          <div className="bg-slate-900/50 p-4 rounded-2xl border border-white/5 md:col-span-2 flex flex-col justify-center">
            <h2 className="text-slate-400 text-xs font-bold uppercase tracking-wider mb-3">System Sensors</h2>
            <div className="grid grid-cols-2 gap-2 text-xs font-medium">
              <div className="flex justify-between bg-slate-950 px-3 py-1.5 rounded"><span className="text-slate-400">Browser/Tabs:</span><span className="text-emerald-400">🟢 Active</span></div>
              <div className="flex justify-between bg-slate-950 px-3 py-1.5 rounded"><span className="text-slate-400">Inactivity:</span><span className="text-emerald-400">🟢 Active</span></div>
              <div className="flex justify-between bg-slate-950 px-3 py-1.5 rounded"><span className="text-slate-400">Webcam:</span><span className={isWebcamActive ? 'text-emerald-400' : 'text-slate-600'}>{isWebcamActive ? '🟢 Live' : '⚪ Off'}</span></div>
              <div className="flex justify-between bg-slate-950 px-3 py-1.5 rounded"><span className="text-slate-400">AI Vision:</span><span className={isWebcamActive ? 'text-blue-400' : 'text-slate-600'}>{isWebcamActive ? '🔵 Analyzing' : '⚪ Off'}</span></div>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="bg-slate-900/50 p-6 rounded-2xl border border-white/5 lg:col-span-2 flex flex-col">
            <h2 className="text-white font-semibold mb-6">Real-time Focus Trend</h2>
            <div className="flex-1 w-full bg-slate-950/50 rounded-xl relative overflow-hidden border border-white/5">
              <svg width="100%" height="100%" viewBox="0 0 400 100" preserveAspectRatio="none" className="absolute top-0 left-0">
                <defs>
                  <linearGradient id="g" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor={sessionState.score < 50 ? '#f43f5e' : '#3b82f6'} stopOpacity="0.3" />
                    <stop offset="100%" stopColor={sessionState.score < 50 ? '#f43f5e' : '#3b82f6'} stopOpacity="0.0" />
                  </linearGradient>
                </defs>
                <path d={fillPath} fill="url(#g)" />
                <path d={linePath} fill="none" stroke={sessionState.score < 50 ? '#f43f5e' : '#60a5fa'} strokeWidth="3" vectorEffect="non-scaling-stroke" />
              </svg>
            </div>
          </div>

          <div className="bg-slate-900/50 p-6 rounded-2xl border border-white/5 flex flex-col">
            <div className="flex justify-between items-center mb-4">
              <h2 className="text-white font-semibold">Candidate Feed</h2>
              <span className={`text-xs px-2 py-1 rounded-md font-bold ${faceStatus.includes('✅') ? 'bg-emerald-500/20 text-emerald-400' : faceStatus.includes('⚠️') ? 'bg-amber-500/20 text-amber-400' : 'bg-rose-500/20 text-rose-400'}`}>
                {faceStatus}
              </span>
            </div>
            <div className="relative aspect-video bg-black rounded-xl overflow-hidden border border-white/10 group flex-1">
              {isFlashing && <div className="absolute inset-0 z-50 bg-white/80 animate-flash pointer-events-none"></div>}
              <video ref={videoRef} autoPlay playsInline muted className={`w-full h-full object-cover ${!isWebcamActive && 'hidden'}`} />
              <div className="absolute bottom-4 left-0 right-0 flex justify-center opacity-0 group-hover:opacity-100 transition-opacity">
                <button onClick={toggleWebcam} className="px-5 py-2 bg-blue-600 text-white rounded-full text-sm font-bold shadow-lg">
                  {isWebcamActive ? 'Stop Feed' : 'Start Camera'}
                </button>
              </div>
            </div>
          </div>
        </div>

        <div className="bg-slate-900/50 p-6 rounded-2xl border border-white/5 flex flex-col h-[400px]">
          <div className="flex justify-between items-center mb-6 pb-4 border-b border-white/5">
            <h2 className="text-white font-semibold">Activity & Evidence Log</h2>
            <span className="bg-rose-500/20 text-rose-400 px-3 py-1.5 rounded-full text-xs font-medium">{sessionState.events.length} Infractions</span>
          </div>
          <div className="flex-1 overflow-y-auto pr-2 space-y-3 custom-scrollbar">
            {sessionState.events.map(ev => (
              <div key={ev.id} className="bg-slate-800/40 border border-white/5 p-4 rounded-xl flex items-center justify-between">
                <div>
                  <div className="flex items-center gap-3">
                    <span className={ev.severity === 'HIGH' ? 'text-rose-400 font-bold' : 'text-amber-400 font-bold'}>{ev.type.replace(/_/g, ' ')}</span>
                    <span className="text-xs bg-slate-950 px-2 py-1 rounded text-slate-400 font-mono border border-white/5">Time: {ev.time}</span>
                  </div>
                </div>
                {ev.snapshot && (
                  <button onClick={() => setSelectedSnapshot(ev.snapshot)} className="bg-blue-600/20 hover:bg-blue-600/40 text-blue-300 border border-blue-500/30 px-4 py-1.5 rounded-md text-xs font-bold transition-colors">
                    📸 View Snapshot
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      </div>

      {selectedSnapshot && (
        <div className="fixed inset-0 bg-black/80 backdrop-blur-sm z-[200] flex items-center justify-center p-4" onClick={() => setSelectedSnapshot(null)}>
          <div className="bg-slate-900 p-6 rounded-2xl border border-white/10 max-w-2xl w-full shadow-2xl" onClick={e => e.stopPropagation()}>
            <div className="flex justify-between items-center mb-4">
              <h3 className="font-bold text-xl text-white">Infraction Evidence</h3>
              <button onClick={() => setSelectedSnapshot(null)} className="text-slate-400 hover:text-white h-8 w-8 rounded-full flex items-center justify-center bg-slate-800">✕</button>
            </div>
            <img src={selectedSnapshot} alt="Evidence" className="w-full rounded-xl border border-white/5 bg-black" />
          </div>
        </div>
      )}

{showReport && (
        <div className="fixed inset-0 bg-black/80 backdrop-blur-md z-[200] flex items-center justify-center p-4">
          <div className="bg-slate-900 p-8 rounded-3xl border border-white/10 max-w-2xl w-full max-h-[90vh] overflow-y-auto shadow-2xl">
            <div className="text-center border-b border-white/10 pb-6 mb-8">
              <h2 className="text-3xl font-bold bg-gradient-to-r from-blue-400 to-emerald-400 bg-clip-text text-transparent">📊 Session Integrity Report</h2>
              <div className={`mt-4 inline-block px-6 py-2 rounded-full text-lg font-bold tracking-widest border-2 ${
                sessionState.score < 50 ? 'bg-rose-500/20 text-rose-400 border-rose-500/50' :
                sessionState.score < 80 ? 'bg-amber-500/20 text-amber-400 border-amber-500/50' :
                'bg-emerald-500/20 text-emerald-400 border-emerald-500/50'
              }`}>
                FINAL VERDICT: {sessionState.score < 50 ? '🚨 HIGH RISK - FAIL' : sessionState.score < 80 ? '⚠️ MEDIUM RISK - REVIEW' : '✅ LOW RISK - PASS'}
              </div>
            </div>
            
            <div className="space-y-6 mb-8">
              {/* Score Breakdown */}
              <div className="grid grid-cols-2 gap-6">
                <div className="bg-slate-800/50 p-6 rounded-2xl border border-white/10">
                  <h3 className="text-emerald-400 font-bold text-lg mb-2">🎯 Final Score</h3>
                  <div className={`text-4xl font-black ${sessionState.score < 50 ? 'text-rose-500' : sessionState.score < 80 ? 'text-amber-500' : 'text-emerald-500'}`}>
                    {sessionState.score}/100
                  </div>
                </div>
                <div className="bg-slate-800/50 p-6 rounded-2xl border border-white/10">
                  <h3 className="text-rose-400 font-bold text-lg mb-2">📈 Cheating Probability</h3>
                  <div className={`text-4xl font-black text-blue-400`}>
                    {sessionState.cheatProbability}%
                  </div>
                </div>
              </div>
              
              {/* Violations Summary */}
              <div className="bg-slate-800/50 p-6 rounded-2xl border border-rose-500/30">
                <h3 className="text-rose-400 font-bold text-xl mb-4 flex items-center gap-2">🚨 Infractions Summary ({sessionState.events.length})</h3>
                {sessionState.events.length === 0 ? (
                  <p className="text-emerald-400 text-center py-8 text-lg">✅ No violations detected!</p>
                ) : (
                  <div className="space-y-3 max-h-48 overflow-y-auto pr-2 custom-scrollbar">
                    {sessionState.events.slice(0, 8).map(ev => (
                      <div key={ev.id} className="flex items-center justify-between p-3 bg-slate-900/50 rounded-lg">
                        <div className="flex items-center gap-3">
                          <span className={`px-3 py-1 rounded-full text-xs font-bold ${
                            ev.severity === 'HIGH' ? 'bg-rose-500/30 text-rose-300' : 'bg-amber-500/30 text-amber-300'
                          }`}>
                            {ev.type.replace(/_/g, ' ')}
                          </span>
                          <span className="text-sm text-slate-400 font-mono">{ev.time}</span>
                          {ev.count && <span className="text-xs bg-slate-700 px-2 py-1 rounded">x{ev.count}</span>}
                        </div>
                        {ev.snapshot && <span className="text-blue-400 text-xs">📸 Snapshot</span>}
                      </div>
                    ))}
                    {sessionState.events.length > 8 && (
                      <p className="text-center text-slate-500 text-sm pt-2">+{sessionState.events.length - 8} more...</p>
                    )}
                  </div>
                )}
              </div>
            </div>
            
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6 mb-8 text-sm">
              <div className="bg-slate-800/50 p-4 rounded-xl border border-white/10">
                <h4 className="font-bold text-slate-300 mb-3">📋 Detection Systems Active:</h4>
                <ul className="space-y-1 text-slate-400">
                  <li>✅ Tab Switching Monitor</li>
                  <li>✅ 15s Inactivity Detection</li>
                  <li>✅ MediaPipe Face Detection (Multi-person)</li>
                  <li>✅ Camera Coverage Detection</li>
                  <li>✅ Gaze Tracking</li>
                </ul>
              </div>
              <div className="bg-slate-800/50 p-4 rounded-xl border border-white/10">
                <h4 className="font-bold text-slate-300 mb-3">⏱️ Session Duration:</h4>
                <div className="text-2xl font-mono text-emerald-400 mb-4">{formatTime(sessionState.elapsed)}</div>
                <p className="text-xs text-slate-500">5s cooldown prevents event spam</p>
              </div>
            </div>
            
            <div className="flex gap-3 pt-4 border-t border-white/10">
              <button onClick={() => setShowReport(false)} className="flex-1 bg-slate-700 hover:bg-slate-600 text-slate-300 font-bold py-3 px-6 rounded-xl transition-colors border border-slate-600">
                Close Report
              </button>
              <button onClick={() => {
                // Generate summary for copy/export
                const summary = `AI Proctor Report\nScore: ${sessionState.score}/100\nViolations: ${sessionState.events.length}\nVerdict: ${sessionState.score < 50 ? 'HIGH RISK' : sessionState.score < 80 ? 'MEDIUM RISK' : 'LOW RISK'}\n\n`;
                navigator.clipboard.writeText(summary + sessionState.events.slice(0,10).map(e => `${e.time}: ${e.type}`).join('\n'));
                alert('Report summary copied to clipboard!');
                setShowReport(false);
              }} className="flex-1 bg-emerald-600 hover:bg-emerald-700 text-white font-bold py-3 px-6 rounded-xl transition-colors shadow-lg">
                📋 Copy Summary
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

import React, { useEffect, useState } from 'react';
import { Play, Plus, RefreshCw, Users, Volume2, VolumeX } from 'lucide-react';
import type { PublicRoomInfo } from '../../shared/mobaTypes';
import { TITLE_KEYART_URL } from '../game/assets';
import type { NetworkStatus } from '../game/network';
import { soundEngine } from '../game/sound';

interface TitleScreenProps {
  playerName: string;
  onChangeName: (name: string) => void;
  networkStatus: NetworkStatus;
  onlineCount: number;
  rooms: PublicRoomInfo[];
  errorMsg: string | null;
  muted: boolean;
  onToggleMute: () => void;
  onQuickMatch: () => void;
  onCreateRoom: (teamSize: 3 | 5) => void;
  onJoinRoom: (code: string) => void;
  onRefreshRooms: () => void;
}

export const TitleScreen: React.FC<TitleScreenProps> = ({
  playerName,
  onChangeName,
  networkStatus,
  onlineCount,
  rooms,
  errorMsg,
  muted,
  onToggleMute,
  onQuickMatch,
  onCreateRoom,
  onJoinRoom,
  onRefreshRooms,
}) => {
  const [joinCode, setJoinCode] = useState('');
  const [teamSize, setTeamSize] = useState<3 | 5>(3);
  const [showRooms, setShowRooms] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (document.activeElement?.tagName === 'INPUT') return;
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        soundEngine.unlock();
        soundEngine.playClick();
        onQuickMatch();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onQuickMatch]);

  const isConnected = networkStatus === 'connected';

  return (
    <div className="relative w-full h-full overflow-hidden bg-[#090d16] text-slate-100">
      {/* Illustrated Key-Art Backdrop */}
      <img
        src={TITLE_KEYART_URL}
        alt="Aether Legends battleground arena"
        referrerPolicy="no-referrer"
        className="absolute inset-0 w-full h-full object-cover object-right sm:object-center"
      />

      {/* Measured contrast scrim preserving calm negative space on the left */}
      <div className="absolute inset-0 bg-gradient-to-r from-[#060911]/95 via-[#090e1c]/78 to-[#090e1c]/25" />
      <div className="absolute inset-0 bg-gradient-to-t from-[#060911]/95 via-transparent to-[#060911]/55" />

      {/* Top-right quiet utility bar: live connection info & sound toggle */}
      <div className="relative z-10 flex items-center justify-end gap-4 px-5 pt-4 sm:px-8 sm:pt-6">
        <div className="flex items-center gap-2 text-xs text-slate-300 tabular-nums">
          <span
            className={`w-2 h-2 rounded-full ${
              isConnected ? 'bg-emerald-400' : 'bg-amber-400'
            }`}
          />
          <span>{isConnected ? `${onlineCount} Online` : 'Connecting...'}</span>
        </div>
        <button
          type="button"
          onClick={onToggleMute}
          className="w-10 h-10 rounded-lg border border-slate-700/80 bg-slate-950/75 text-slate-200 hover:border-amber-300/60 flex items-center justify-center transition-colors"
          aria-label={muted ? 'Unmute audio' : 'Mute audio'}
        >
          {muted ? <VolumeX size={18} /> : <Volume2 size={18} />}
        </button>
      </div>

      {/* Main Left-Aligned Title Lockup & Multiplayer Launch Panel */}
      <div className="relative z-10 h-[calc(100%-96px)] flex flex-col justify-center px-6 sm:px-12 lg:px-16 max-w-xl">
        {/* Bespoke inline SVG Title Lockup */}
        <div className="mb-5">
          <svg
            viewBox="0 0 460 118"
            className="w-full max-w-[400px] h-auto drop-shadow-[0_6px_22px_rgba(0,0,0,0.7)]"
            role="img"
            aria-label="Aether Legends"
          >
            <defs>
              <linearGradient id="goldTitleGrad" x1="0%" y1="0%" x2="0%" y2="100%">
                <stop offset="0%" stopColor="#fef3c7" />
                <stop offset="48%" stopColor="#f59e0b" />
                <stop offset="100%" stopColor="#b45309" />
              </linearGradient>
              <linearGradient id="azureLineGrad" x1="0%" y1="0%" x2="100%" y2="0%">
                <stop offset="0%" stopColor="#38bdf8" stopOpacity="0" />
                <stop offset="50%" stopColor="#38bdf8" stopOpacity="1" />
                <stop offset="100%" stopColor="#38bdf8" stopOpacity="0" />
              </linearGradient>
            </defs>
            {/* Crest diamond ornament */}
            <polygon points="230,4 238,14 230,24 222,14" fill="#38bdf8" />
            <line x1="76" y1="14" x2="214" y2="14" stroke="url(#azureLineGrad)" strokeWidth="1.5" />
            <line x1="246" y1="14" x2="384" y2="14" stroke="url(#azureLineGrad)" strokeWidth="1.5" />
            <text
              x="0"
              y="66"
              fill="url(#goldTitleGrad)"
              fontFamily="Cinzel, Georgia, serif"
              fontWeight="800"
              fontSize="46"
              letterSpacing="5"
            >
              AETHER
            </text>
            <text
              x="2"
              y="108"
              fill="#f8fafc"
              fontFamily="Cinzel, Georgia, serif"
              fontWeight="700"
              fontSize="38"
              letterSpacing="11"
            >
              LEGENDS
            </text>
          </svg>
          <p className="mt-2 text-sm sm:text-base text-slate-300 max-w-md leading-relaxed">
            Real-time 3-lane online MOBA arena with twin-stick touch controls, drag-to-aim skills, turrets, and live squad lobbies.
          </p>
        </div>

        {/* Player Callsign + Primary Start CTA */}
        <div className="space-y-3.5 max-w-md">
          <div className="flex items-center gap-2.5">
            <label htmlFor="player-name" className="sr-only">
              Hero Name
            </label>
            <input
              id="player-name"
              type="text"
              maxLength={16}
              value={playerName}
              onChange={(e) => onChangeName(e.target.value)}
              placeholder="Enter your name"
              className="flex-1 h-11 px-3.5 rounded-lg bg-slate-950/85 border border-slate-700/80 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-amber-400"
            />
            <div className="flex items-center p-1 rounded-lg bg-slate-950/85 border border-slate-700/80 shrink-0">
              <button
                type="button"
                onClick={() => setTeamSize(3)}
                className={`px-2.5 py-1 text-xs font-semibold rounded transition-colors whitespace-nowrap ${
                  teamSize === 3 ? 'bg-amber-500 text-slate-950' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                3v3
              </button>
              <button
                type="button"
                onClick={() => setTeamSize(5)}
                className={`px-2.5 py-1 text-xs font-semibold rounded transition-colors whitespace-nowrap ${
                  teamSize === 5 ? 'bg-amber-500 text-slate-950' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                5v5
              </button>
            </div>
          </div>

          <button
            type="button"
            disabled={!isConnected}
            onClick={() => {
              soundEngine.unlock();
              soundEngine.playClick();
              onQuickMatch();
            }}
            className="w-full h-13 px-6 rounded-xl bg-gradient-to-r from-amber-500 via-amber-400 to-yellow-400 hover:from-amber-400 hover:to-yellow-300 disabled:opacity-50 text-slate-950 font-bold text-base tracking-wide shadow-[0_8px_28px_rgba(245,158,11,0.38)] flex items-center justify-center gap-2.5 transition-transform active:scale-[0.98] whitespace-nowrap"
          >
            <Play size={20} fill="currentColor" />
            <span>Play Online Match</span>
          </button>

          {/* Secondary Room Controls: Create Private Room / Join by Code */}
          <div className="flex flex-wrap sm:flex-nowrap items-center gap-2">
            <button
              type="button"
              disabled={!isConnected}
              onClick={() => {
                soundEngine.unlock();
                soundEngine.playClick();
                onCreateRoom(teamSize);
              }}
              className="h-11 px-4 rounded-lg bg-slate-900/90 hover:bg-slate-800 border border-slate-700/80 text-sm font-medium text-slate-100 flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
            >
              <Plus size={16} />
              <span>Create Room</span>
            </button>

            <div className="flex-1 flex items-center gap-1.5 min-w-[180px]">
              <input
                type="text"
                maxLength={4}
                value={joinCode}
                onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                placeholder="Room code"
                className="w-full h-11 px-3 rounded-lg bg-slate-950/85 border border-slate-700/80 text-sm font-mono-num uppercase tracking-widest text-slate-100 placeholder:text-slate-500 placeholder:tracking-normal placeholder:font-sans focus:outline-none focus:border-sky-400"
              />
              <button
                type="button"
                disabled={!isConnected || joinCode.trim().length < 3}
                onClick={() => {
                  soundEngine.unlock();
                  soundEngine.playClick();
                  onJoinRoom(joinCode);
                }}
                className="h-11 px-4 rounded-lg bg-sky-500/20 hover:bg-sky-500/30 disabled:opacity-40 border border-sky-400/50 text-sm font-semibold text-sky-200 transition-colors whitespace-nowrap shrink-0"
              >
                Join
              </button>
            </div>
          </div>

          {/* Toggle Live Public Rooms Browser */}
          <div className="pt-1 flex items-center justify-between text-xs text-slate-400">
            <button
              type="button"
              onClick={() => {
                setShowRooms((v) => !v);
                onRefreshRooms();
              }}
              className="inline-flex items-center gap-1.5 text-sky-300 hover:text-sky-200 font-medium"
            >
              <Users size={14} />
              <span>
                {showRooms ? 'Hide Open Lobbies' : `Browse Open Lobbies (${rooms.filter((r) => r.phase === 'lobby').length})`}
              </span>
            </button>
            {showRooms && (
              <button
                type="button"
                onClick={onRefreshRooms}
                className="inline-flex items-center gap-1 text-slate-400 hover:text-slate-200"
              >
                <RefreshCw size={12} />
                <span>Refresh</span>
              </button>
            )}
          </div>

          {showRooms && (
            <div className="max-h-36 overflow-y-auto rounded-lg border border-slate-800 bg-slate-950/90 divide-y divide-slate-800/80">
              {rooms.filter((r) => r.phase === 'lobby').length === 0 ? (
                <div className="px-3.5 py-3 text-xs text-slate-400">
                  No open lobbies right now. Start a match or create a room to invite friends.
                </div>
              ) : (
                rooms
                  .filter((r) => r.phase === 'lobby')
                  .map((r) => (
                    <div key={r.code} className="px-3.5 py-2 flex items-center justify-between gap-3">
                      <div className="min-w-0 text-xs">
                        <span className="font-mono-num font-bold text-amber-300 mr-2">{r.code}</span>
                        <span className="text-slate-200 truncate">{r.hostName}</span>
                        <span className="text-slate-500 mx-1.5">·</span>
                        <span className="text-slate-400 tabular-nums">
                          {r.humanCount}/{r.maxHumans}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          soundEngine.unlock();
                          soundEngine.playClick();
                          onJoinRoom(r.code);
                        }}
                        className="px-3 py-1 rounded bg-sky-500/20 hover:bg-sky-500/35 border border-sky-400/40 text-xs font-semibold text-sky-200 shrink-0"
                      >
                        Join
                      </button>
                    </div>
                  ))
              )}
            </div>
          )}

          {errorMsg && (
            <p className="text-xs text-rose-300 bg-rose-950/75 border border-rose-500/40 rounded-lg px-3 py-2">
              {errorMsg}
            </p>
          )}
        </div>
      </div>

      {/* Single flat control-hint line at bottom */}
      <div className="pointer-events-none absolute bottom-3 left-0 right-0 z-10 px-6 sm:px-12 lg:px-16">
        <p className="text-[11px] sm:text-xs text-slate-400 tracking-wide truncate">
          Touch Joystick &amp; Drag-Aim Skills · Desktop: WASD Move · Space Attack · Q / E / R Skills · B Recall · F Blink · Esc Pause
        </p>
      </div>
    </div>
  );
};

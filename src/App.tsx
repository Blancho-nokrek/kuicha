import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Coins, Pause, ShoppingBag, Volume2, VolumeX } from 'lucide-react';
import { HEROES, ITEMS } from '../shared/heroes';
import type {
  AnnouncerEvent,
  HeroId,
  LobbyPlayer,
  MatchSnapshot,
  PublicRoomInfo,
  ServerMessage,
  Team,
} from '../shared/mobaTypes';
import { LobbyScreen } from './components/LobbyScreen';
import { PauseModal, ScoreboardModal, ShopModal, VictoryModal } from './components/MatchModals';
import { Minimap } from './components/Minimap';
import { SkillWheel } from './components/SkillWheel';
import { TitleScreen } from './components/TitleScreen';
import { TouchJoystick } from './components/TouchJoystick';
import { preloadHeroPortraits } from './game/assets';
import { MobaNetworkClient, type NetworkStatus } from './game/network';
import { MobaArenaRenderer, type SkillAimPreview } from './game/renderer';
import { soundEngine } from './game/sound';

type ScreenMode = 'TITLE' | 'LOBBY' | 'PLAYING';

function formatMatchTime(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

export default function App() {
  const [screen, setScreen] = useState<ScreenMode>('TITLE');
  const [playerName, setPlayerName] = useState<string>(() => {
    try {
      return localStorage.getItem('aether_legends_name') || `Commander${Math.floor(10 + Math.random() * 89)}`;
    } catch {
      return 'Commander';
    }
  });
  const [networkStatus, setNetworkStatus] = useState<NetworkStatus>('connecting');
  const [onlineCount, setOnlineCount] = useState(1);
  const [pingMs, setPingMs] = useState<number | null>(null);
  const [rooms, setRooms] = useState<PublicRoomInfo[]>([]);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [muted, setMuted] = useState(false);

  // Lobby state
  const [myPlayerId, setMyPlayerId] = useState('');
  const [roomCode, setRoomCode] = useState('');
  const [teamSize, setTeamSize] = useState<3 | 5>(3);
  const [lobbyPlayers, setLobbyPlayers] = useState<LobbyPlayer[]>([]);
  const [countdown, setCountdown] = useState<number | null>(null);

  // Active Match UI state (lightweight React state; canvas loop uses refs!)
  const [hudSnapshot, setHudSnapshot] = useState<MatchSnapshot | null>(null);
  const [announcer, setAnnouncer] = useState<AnnouncerEvent | null>(null);
  const [shopOpen, setShopOpen] = useState(false);
  const [scoreboardOpen, setScoreboardOpen] = useState(false);
  const [pauseOpen, setPauseOpen] = useState(false);

  // Refs for isolated 60fps canvas & low-latency input
  const networkRef = useRef<MobaNetworkClient | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const rendererRef = useRef<MobaArenaRenderer | null>(null);
  const latestSnapshotRef = useRef<MatchSnapshot | null>(null);
  const myPlayerIdRef = useRef<string>('');
  const aimPreviewRef = useRef<SkillAimPreview | null>(null);
  const scoutPosRef = useRef<{ x: number; y: number } | null>(null);
  const lastMoveSentRef = useRef<{ dx: number; dy: number; at: number }>({ dx: 0, dy: 0, at: 0 });
  const keysHeldRef = useRef<Set<string>>(new Set());
  const announcerTimerRef = useRef<number | null>(null);

  useEffect(() => {
    preloadHeroPortraits();
    try {
      localStorage.setItem('aether_legends_name', playerName);
    } catch {
      // Ignore storage errors
    }
  }, [playerName]);

  // Connect to online multiplayer server
  useEffect(() => {
    const net = new MobaNetworkClient();
    networkRef.current = net;

    const unsubStatus = net.onStatus(setNetworkStatus);
    const unsubPing = net.onPing(setPingMs);
    const unsubMsg = net.onMessage((msg: ServerMessage) => {
      if (msg.type === 'connected') {
        setMyPlayerId(msg.playerId);
        myPlayerIdRef.current = msg.playerId;
        setOnlineCount(msg.onlineCount);
      } else if (msg.type === 'rooms_list') {
        setRooms(msg.rooms);
        setOnlineCount(msg.onlineCount);
      } else if (msg.type === 'error') {
        setErrorMsg(msg.message);
        window.setTimeout(() => setErrorMsg(null), 4000);
      } else if (msg.type === 'lobby_state') {
        setErrorMsg(null);
        setRoomCode(msg.code);
        setTeamSize(msg.teamSize);
        setLobbyPlayers(msg.players);
        setCountdown(msg.countdown);
        setMyPlayerId(msg.myPlayerId);
        myPlayerIdRef.current = msg.myPlayerId;
        if (msg.phase === 'lobby') {
          setScreen('LOBBY');
          setHudSnapshot(null);
          latestSnapshotRef.current = null;
          setShopOpen(false);
          setScoreboardOpen(false);
          setPauseOpen(false);
        }
      } else if (msg.type === 'match_state') {
        setMyPlayerId(msg.myPlayerId);
        myPlayerIdRef.current = msg.myPlayerId;
        latestSnapshotRef.current = msg.snapshot;
        rendererRef.current?.ingestSnapshot(msg.snapshot, msg.myPlayerId);
        setHudSnapshot(msg.snapshot);
        setScreen('PLAYING');

        if (msg.snapshot.announcements.length > 0) {
          const latest = msg.snapshot.announcements[msg.snapshot.announcements.length - 1];
          const me = msg.snapshot.heroes.find((h) => h.id === msg.myPlayerId);
          let soundTone = latest.tone;
          if (latest.tone === 'victory' && me && latest.team && latest.team !== me.team) {
            soundTone = 'defeat';
          }
          soundEngine.playAnnouncer(soundTone);
          setAnnouncer(latest);
          if (announcerTimerRef.current !== null) {
            window.clearTimeout(announcerTimerRef.current);
          }
          announcerTimerRef.current = window.setTimeout(() => {
            setAnnouncer(null);
          }, 2900);
        }
      }
    });

    net.connect();
    return () => {
      unsubStatus();
      unsubPing();
      unsubMsg();
      net.disconnect();
    };
  }, []);

  // Isolated 60fps Canvas rendering loop
  useEffect(() => {
    if (screen !== 'PLAYING') return;
    if (!rendererRef.current) {
      rendererRef.current = new MobaArenaRenderer();
    }

    let rafId = 0;
    let lastTime = performance.now();

    const resizeCanvas = () => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = window.innerWidth;
      const h = window.innerHeight;
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      canvas.style.width = `${w}px`;
      canvas.style.height = `${h}px`;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      }
    };

    resizeCanvas();
    window.addEventListener('resize', resizeCanvas);

    const frame = (now: number) => {
      const rawDt = (now - lastTime) / 1000;
      lastTime = now;
      const dt = Math.min(Math.max(rawDt, 0.001), 0.05);

      const canvas = canvasRef.current;
      const ctx = canvas?.getContext('2d');
      if (canvas && ctx && rendererRef.current) {
        rendererRef.current.render(
          ctx,
          window.innerWidth,
          window.innerHeight,
          dt,
          latestSnapshotRef.current,
          myPlayerIdRef.current,
          aimPreviewRef.current,
          scoutPosRef.current,
        );
      }
      rafId = window.requestAnimationFrame(frame);
    };

    rafId = window.requestAnimationFrame(frame);
    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resizeCanvas);
    };
  }, [screen]);

  const sendMove = useCallback((dx: number, dy: number) => {
    const now = performance.now();
    const prev = lastMoveSentRef.current;
    const isStop = dx === 0 && dy === 0;
    if (!isStop && now - prev.at < 32 && Math.hypot(dx - prev.dx, dy - prev.dy) < 0.05) {
      return;
    }
    if (isStop && prev.dx === 0 && prev.dy === 0) return;
    lastMoveSentRef.current = { dx, dy, at: now };
    networkRef.current?.send({ type: 'input_move', dx, dy });
  }, []);

  const handleAttack = useCallback((mode: 'auto' | 'minion' | 'turret') => {
    networkRef.current?.send({ type: 'input_attack', targetMode: mode });
  }, []);

  const handleCastSkill = useCallback(
    (skill: 's1' | 's2' | 'ult', angle: number, distRatio: number, autoAim: boolean) => {
      networkRef.current?.send({ type: 'input_skill', skill, angle, distRatio, autoAim });
    },
    [],
  );

  const handleCastSpell = useCallback((spell: 'recall' | 'regen' | 'flicker') => {
    networkRef.current?.send({ type: 'input_spell', spell });
  }, []);

  const handleBuyItem = useCallback((itemId: string) => {
    networkRef.current?.send({ type: 'buy_item', itemId });
  }, []);

  // Desktop keyboard controls (hybrid alongside smooth touch controls!)
  useEffect(() => {
    if (screen !== 'PLAYING') return;

    const recomputeKeyMove = () => {
      const held = keysHeldRef.current;
      let dx = 0;
      let dy = 0;
      if (held.has('w') || held.has('arrowup')) dy -= 1;
      if (held.has('s') || held.has('arrowdown')) dy += 1;
      if (held.has('a') || held.has('arrowleft')) dx -= 1;
      if (held.has('d') || held.has('arrowright')) dx += 1;
      if (dx !== 0 && dy !== 0) {
        const inv = 1 / Math.SQRT2;
        dx *= inv;
        dy *= inv;
      }
      sendMove(dx, dy);
    };

    const onKeyDown = (e: KeyboardEvent) => {
      const key = e.key.toLowerCase();
      if (key === 'escape') {
        e.preventDefault();
        if (shopOpen) setShopOpen(false);
        else if (scoreboardOpen) setScoreboardOpen(false);
        else setPauseOpen((p) => !p);
        return;
      }
      if (key === 'tab') {
        e.preventDefault();
        setScoreboardOpen((s) => !s);
        return;
      }
      if (['w', 'a', 's', 'd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(key)) {
        if (!keysHeldRef.current.has(key)) {
          keysHeldRef.current.add(key);
          recomputeKeyMove();
        }
        return;
      }
      if (e.repeat) return;

      soundEngine.unlock();
      if (key === ' ' || key === 'j') {
        e.preventDefault();
        const me = latestSnapshotRef.current?.heroes.find((h) => h.id === myPlayerIdRef.current);
        if (me) soundEngine.playAttack(HEROES[me.heroId].isMelee);
        handleAttack('auto');
      } else if (key === 'q' || key === '1') {
        soundEngine.playSkill(false);
        handleCastSkill('s1', 0, 0.75, true);
      } else if (key === 'e' || key === '2') {
        soundEngine.playSkill(false);
        handleCastSkill('s2', 0, 0.75, true);
      } else if (key === 'r' || key === '3') {
        soundEngine.playSkill(true);
        handleCastSkill('ult', 0, 0.78, true);
      } else if (key === 'b') {
        soundEngine.playClick();
        handleCastSpell('recall');
      } else if (key === 'g') {
        soundEngine.playClick();
        handleCastSpell('regen');
      } else if (key === 'f') {
        soundEngine.playSkill(false);
        handleCastSpell('flicker');
      } else if (key === 'p') {
        setShopOpen((v) => !v);
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      const key = e.key.toLowerCase();
      if (keysHeldRef.current.has(key)) {
        keysHeldRef.current.delete(key);
        recomputeKeyMove();
      }
    };

    const onBlur = () => {
      keysHeldRef.current.clear();
      sendMove(0, 0);
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
      keysHeldRef.current.clear();
    };
  }, [screen, shopOpen, scoreboardOpen, sendMove, handleAttack, handleCastSkill, handleCastSpell]);

  const toggleMute = () => {
    const next = !muted;
    setMuted(next);
    soundEngine.setMuted(next);
  };

  const myHero = useMemo(
    () => hudSnapshot?.heroes.find((h) => h.id === myPlayerId),
    [hudSnapshot, myPlayerId],
  );

  // Next affordable quick-buy item (iconic Mobile Legends lane quick-buy!)
  const quickBuyItem = useMemo(() => {
    if (!myHero || myHero.items.length >= 6) return null;
    return ITEMS.find((item) => !myHero.items.includes(item.id) && myHero.gold >= item.cost) ?? null;
  }, [myHero]);

  if (screen === 'TITLE') {
    return (
      <TitleScreen
        playerName={playerName}
        onChangeName={setPlayerName}
        networkStatus={networkStatus}
        onlineCount={onlineCount}
        rooms={rooms}
        errorMsg={errorMsg}
        muted={muted}
        onToggleMute={toggleMute}
        onQuickMatch={() => networkRef.current?.send({ type: 'quick_match', playerName })}
        onCreateRoom={(size) => networkRef.current?.send({ type: 'create_room', playerName, teamSize: size })}
        onJoinRoom={(code) => networkRef.current?.send({ type: 'join_room', code, playerName })}
        onRefreshRooms={() => networkRef.current?.send({ type: 'list_rooms' })}
      />
    );
  }

  if (screen === 'LOBBY') {
    return (
      <LobbyScreen
        code={roomCode}
        teamSize={teamSize}
        players={lobbyPlayers}
        myPlayerId={myPlayerId}
        countdown={countdown}
        onSelectHero={(heroId: HeroId) => networkRef.current?.send({ type: 'lobby_select_hero', heroId })}
        onSwitchTeam={(team: Team) => networkRef.current?.send({ type: 'lobby_switch_team', team })}
        onToggleReady={() => networkRef.current?.send({ type: 'lobby_toggle_ready' })}
        onStartMatch={() => networkRef.current?.send({ type: 'lobby_start_match' })}
        onLeave={() => {
          networkRef.current?.send({ type: 'leave_room' });
          setScreen('TITLE');
        }}
      />
    );
  }

  return (
    <div className="relative w-full h-full overflow-hidden bg-[#090d16] select-none touch-none">
      {/* Isolated Full-Viewport 60fps Game Canvas */}
      <canvas ref={canvasRef} className="block w-full h-full" />

      {/* Low-Occlusion MOBA HUD Overlay (pointer-events-none root, no backdrop-filter!) */}
      <div className="pointer-events-none fixed inset-0 z-20">
        {/* Top-Left: Interactive Minimap */}
        <div className="absolute top-2.5 left-2.5 sm:top-3.5 sm:left-3.5 flex flex-col gap-1.5">
          <Minimap
            snapshot={hudSnapshot}
            myPlayerId={myPlayerId}
            onScout={(pos) => {
              scoutPosRef.current = pos;
            }}
          />
          {myHero && (
            <div className="flex items-center gap-2 text-[11px] font-mono-num text-slate-200 bg-slate-950/80 border border-slate-800/80 rounded px-2 py-0.5 w-fit">
              <span className="text-amber-300 font-bold">Lv.{myHero.level}</span>
              <span className="text-slate-500">·</span>
              <span>
                {myHero.kills}/{myHero.deaths}/{myHero.assists}
              </span>
              {pingMs !== null && (
                <>
                  <span className="text-slate-500">·</span>
                  <span className={pingMs < 90 ? 'text-emerald-400' : 'text-amber-300'}>{pingMs}ms</span>
                </>
              )}
            </div>
          )}
        </div>

        {/* Top-Center: MLBB Compact Match Scoreboard Header */}
        {hudSnapshot && (
          <button
            type="button"
            onClick={() => setScoreboardOpen((s) => !s)}
            className="pointer-events-auto absolute top-2.5 left-1/2 -translate-x-1/2 flex items-center gap-3 px-4 py-1.5 rounded-xl border border-amber-400/35 bg-slate-950/88 hover:border-amber-300/70 transition-colors shadow-lg"
            title="Toggle Full Scoreboard (Tab)"
          >
            <div className="flex items-center gap-1.5 font-mono-num">
              <span className="text-[11px] text-sky-400/90 hidden sm:inline">T:{hudSnapshot.blueTurrets}</span>
              <span className="text-base sm:text-lg font-bold text-sky-400">{hudSnapshot.blueKills}</span>
            </div>
            <div className="px-2.5 py-0.5 rounded bg-slate-900 border border-slate-800 font-mono-num text-xs font-semibold text-slate-200">
              {formatMatchTime(hudSnapshot.matchTime)}
            </div>
            <div className="flex items-center gap-1.5 font-mono-num">
              <span className="text-base sm:text-lg font-bold text-rose-400">{hudSnapshot.redKills}</span>
              <span className="text-[11px] text-rose-400/90 hidden sm:inline">T:{hudSnapshot.redTurrets}</span>
            </div>
          </button>
        )}

        {/* Top-Right: Gold, Quick-Buy Item, Shop, Audio, Pause */}
        <div className="pointer-events-auto absolute top-2.5 right-2.5 sm:top-3.5 sm:right-3.5 flex flex-col items-end gap-2">
          <div className="flex items-center gap-1.5">
            {myHero && (
              <button
                type="button"
                onClick={() => setShopOpen(true)}
                className="h-9 px-2.5 rounded-lg border border-amber-400/45 bg-slate-950/88 hover:border-amber-300 text-xs font-mono-num font-bold text-amber-300 inline-flex items-center gap-1.5"
                title="Open Equipment Armory (P)"
              >
                <Coins size={14} />
                <span>{myHero.gold}</span>
                <ShoppingBag size={13} className="text-slate-300 ml-0.5" />
              </button>
            )}
            <button
              type="button"
              onClick={toggleMute}
              className="w-9 h-9 rounded-lg border border-slate-700/80 bg-slate-950/88 text-slate-300 hover:text-white flex items-center justify-center"
              aria-label={muted ? 'Unmute' : 'Mute'}
            >
              {muted ? <VolumeX size={16} /> : <Volume2 size={16} />}
            </button>
            <button
              type="button"
              onClick={() => setPauseOpen(true)}
              className="w-9 h-9 rounded-lg border border-slate-700/80 bg-slate-950/88 text-slate-300 hover:text-white flex items-center justify-center"
              aria-label="Menu"
            >
              <Pause size={16} />
            </button>
          </div>

          {/* Signature MLBB One-Tap Quick-Buy Item Prompt */}
          {quickBuyItem && (
            <button
              type="button"
              onClick={() => {
                soundEngine.playGold();
                handleBuyItem(quickBuyItem.id);
              }}
              className="px-3 py-1.5 rounded-lg border border-amber-400/80 bg-slate-950/92 hover:bg-amber-500/20 text-left shadow-lg transition-transform active:scale-95"
            >
              <div className="flex items-center gap-2 text-xs font-semibold text-amber-200">
                <span className="w-2 h-2 rounded-sm" style={{ backgroundColor: quickBuyItem.color }} />
                <span>Buy {quickBuyItem.name}</span>
                <span className="font-mono-num text-amber-400">{quickBuyItem.cost}g</span>
              </div>
              <div className="text-[10px] text-slate-400">{quickBuyItem.summary}</div>
            </button>
          )}
        </div>

        {/* Transient Battle Announcer Callout */}
        {announcer && (
          <div
            key={announcer.id}
            className="animate-announcer pointer-events-none absolute top-16 sm:top-20 left-1/2 px-6 py-2 rounded-xl border border-amber-400/60 bg-slate-950/92 text-center shadow-2xl"
          >
            <div className="font-display text-base sm:text-xl font-extrabold tracking-widest text-amber-300">
              {announcer.title}
            </div>
            <div className="text-[11px] sm:text-xs text-slate-300">{announcer.subtitle}</div>
          </div>
        )}

        {/* Respawn Countdown Bar */}
        {myHero && !myHero.alive && hudSnapshot?.phase === 'playing' && (
          <div className="pointer-events-none absolute bottom-24 left-1/2 -translate-x-1/2 px-5 py-2 rounded-xl border border-rose-500/50 bg-slate-950/90 text-center">
            <div className="text-xs font-semibold text-rose-300">Respawning at Sanctuary</div>
            <div className="font-mono-num text-xl font-bold text-slate-100">
              {Math.max(1, Math.ceil(myHero.respawnTimer))}s
            </div>
          </div>
        )}

        {/* Recall Channeling Bar */}
        {myHero && myHero.alive && myHero.recalling && (
          <div className="pointer-events-none absolute bottom-28 left-1/2 -translate-x-1/2 w-44 rounded-lg border border-sky-400/50 bg-slate-950/90 p-2 text-center">
            <div className="text-[11px] font-semibold text-sky-300 mb-1">Recalling to Base...</div>
            <div className="h-1.5 w-full rounded bg-slate-800 overflow-hidden">
              <div
                className="h-full bg-sky-400"
                style={{ width: `${Math.min(100, Math.round(myHero.recallProgress * 100))}%` }}
              />
            </div>
          </div>
        )}

        {/* Left Smooth Floating Touch Joystick */}
        <TouchJoystick onMove={sendMove} disabled={!myHero?.alive || hudSnapshot?.phase === 'ended'} />

        {/* Right Smooth MLBB Skill Wheel + Drag-to-Aim + Battle Spells */}
        <SkillWheel
          hero={myHero}
          onAttack={handleAttack}
          onCastSkill={handleCastSkill}
          onCastSpell={handleCastSpell}
          onAimChange={(preview) => {
            aimPreviewRef.current = preview;
          }}
        />
      </div>

      {/* Modals */}
      {shopOpen && myHero && (
        <ShopModal hero={myHero} onBuy={handleBuyItem} onClose={() => setShopOpen(false)} />
      )}
      {scoreboardOpen && hudSnapshot && (
        <ScoreboardModal
          snapshot={hudSnapshot}
          myPlayerId={myPlayerId}
          onClose={() => setScoreboardOpen(false)}
        />
      )}
      {pauseOpen && (
        <PauseModal
          roomCode={roomCode}
          muted={muted}
          onToggleMute={toggleMute}
          onResume={() => setPauseOpen(false)}
          onLeave={() => {
            setPauseOpen(false);
            networkRef.current?.send({ type: 'leave_room' });
            setScreen('TITLE');
          }}
        />
      )}
      {hudSnapshot?.phase === 'ended' && (
        <VictoryModal
          snapshot={hudSnapshot}
          myPlayerId={myPlayerId}
          onRematch={() => networkRef.current?.send({ type: 'rematch' })}
          onLeave={() => {
            networkRef.current?.send({ type: 'leave_room' });
            setScreen('TITLE');
          }}
        />
      )}
    </div>
  );
}

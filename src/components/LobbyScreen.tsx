import React, { useState } from 'react';
import { ArrowLeft, Check, Copy, Play, Shield, Sword } from 'lucide-react';
import { HEROES, HERO_LIST } from '../../shared/heroes';
import type { HeroId, LobbyPlayer, Team } from '../../shared/mobaTypes';
import { HERO_PORTRAITS } from '../game/assets';
import { soundEngine } from '../game/sound';

interface LobbyScreenProps {
  code: string;
  teamSize: 3 | 5;
  players: LobbyPlayer[];
  myPlayerId: string;
  countdown: number | null;
  onSelectHero: (heroId: HeroId) => void;
  onSwitchTeam: (team: Team) => void;
  onToggleReady: () => void;
  onStartMatch: () => void;
  onLeave: () => void;
}

export const LobbyScreen: React.FC<LobbyScreenProps> = ({
  code,
  teamSize,
  players,
  myPlayerId,
  countdown,
  onSelectHero,
  onSwitchTeam,
  onToggleReady,
  onStartMatch,
  onLeave,
}) => {
  const [copied, setCopied] = useState(false);

  const me = players.find((p) => p.id === myPlayerId);
  const selectedHero = HEROES[me?.heroId ?? 'kaelen'];
  const bluePlayers = players.filter((p) => p.team === 'blue');
  const redPlayers = players.filter((p) => p.team === 'red');

  const copyCode = () => {
    navigator.clipboard?.writeText(code).catch(() => {});
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  };

  const renderRoster = (team: Team, list: LobbyPlayer[]) => {
    const isBlue = team === 'blue';
    const slots = Array.from({ length: teamSize }, (_, idx) => list[idx] ?? null);
    const canSwitch = me && me.team !== team && list.length < teamSize;

    return (
      <div className="flex-1 min-w-0 rounded-xl border border-slate-800 bg-slate-900/75 p-3.5">
        <div className="flex items-center justify-between mb-2.5">
          <div className="flex items-center gap-2">
            <span className={`text-sm font-bold tracking-wide ${isBlue ? 'text-sky-300' : 'text-rose-300'}`}>
              {isBlue ? 'Azure Legion' : 'Crimson Dominion'}
            </span>
            <span className="text-xs text-slate-500 tabular-nums">
              {list.length}/{teamSize}
            </span>
          </div>
          {canSwitch && (
            <button
              type="button"
              onClick={() => {
                soundEngine.playClick();
                onSwitchTeam(team);
              }}
              className="text-xs font-medium text-slate-300 hover:text-white underline underline-offset-4"
            >
              Switch Side
            </button>
          )}
        </div>

        <div className="space-y-1.5">
          {slots.map((player, i) => {
            if (!player) {
              return (
                <div
                  key={`bot_${team}_${i}`}
                  className="h-11 px-3 rounded-lg border border-dashed border-slate-800 bg-slate-950/40 flex items-center justify-between text-xs text-slate-500"
                >
                  <span>AI Hero Backfill</span>
                  <span>Auto</span>
                </div>
              );
            }
            const h = HEROES[player.heroId];
            const isMe = player.id === myPlayerId;
            return (
              <div
                key={player.id}
                className={`h-11 px-2.5 rounded-lg border flex items-center justify-between gap-2 ${
                  isMe
                    ? 'border-amber-400/70 bg-amber-500/10'
                    : 'border-slate-800 bg-slate-950/70'
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <img
                    src={HERO_PORTRAITS[player.heroId]}
                    alt={h.name}
                    referrerPolicy="no-referrer"
                    className="w-8 h-8 rounded-full object-cover object-top border border-slate-600 shrink-0"
                  />
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-slate-100 truncate">
                      {player.name}
                      {isMe ? ' (You)' : ''}
                    </div>
                    <div className="text-[11px] text-slate-400 truncate">
                      {h.name} · {h.role}
                    </div>
                  </div>
                </div>
                <span className={`text-[11px] font-semibold shrink-0 ${player.ready ? 'text-emerald-400' : 'text-slate-500'}`}>
                  {player.ready ? 'Ready' : player.isHost ? 'Host' : 'Selecting'}
                </span>
              </div>
            );
          })}
        </div>
      </div>
    );
  };

  return (
    <div className="w-full h-full bg-[#090d16] text-slate-100 flex flex-col overflow-hidden">
      {/* Compact Lobby Top Bar */}
      <header className="shrink-0 flex items-center justify-between gap-4 px-4 sm:px-8 py-3 border-b border-slate-800/90 bg-slate-950/80">
        <button
          type="button"
          onClick={() => {
            soundEngine.playClick();
            onLeave();
          }}
          className="h-9 px-3 rounded-lg border border-slate-800 hover:border-slate-600 text-xs font-medium text-slate-300 hover:text-white inline-flex items-center gap-1.5 whitespace-nowrap"
        >
          <ArrowLeft size={15} />
          <span>Leave</span>
        </button>

        <div className="flex items-center gap-3 text-sm">
          <span className="font-display font-bold tracking-wider text-amber-300 hidden sm:inline">
            Hero Draft
          </span>
          <span className="text-slate-600 hidden sm:inline">·</span>
          <button
            type="button"
            onClick={copyCode}
            className="h-9 px-3 rounded-lg border border-amber-400/40 bg-amber-500/10 hover:bg-amber-500/20 text-xs font-mono-num font-bold text-amber-200 inline-flex items-center gap-2 whitespace-nowrap"
            title="Copy room code to invite friends"
          >
            <span>Room {code}</span>
            {copied ? <Check size={14} className="text-emerald-400" /> : <Copy size={14} />}
          </button>
        </div>

        <div className="text-xs text-slate-400 tabular-nums whitespace-nowrap">
          {countdown !== null ? (
            <span className="text-amber-300 font-bold">Launching in {Math.ceil(countdown)}s</span>
          ) : (
            <span>{teamSize}v{teamSize} Arena</span>
          )}
        </div>
      </header>

      {/* Scrollable Body for Compact Mobile Landscape or Full Desktop */}
      <div className="flex-1 overflow-y-auto px-4 sm:px-8 py-4">
        <div className="max-w-5xl mx-auto grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Left 7 Cols: Champion Roster + Selected Hero Skills */}
          <div className="lg:col-span-7 flex flex-col gap-4">
            {/* 5 Playable Heroes Grid */}
            <div>
              <h2 className="text-xs font-semibold text-slate-400 mb-2.5">Select Your Champion</h2>
              <div className="grid grid-cols-5 gap-2 sm:gap-3">
                {HERO_LIST.map((hero) => {
                  const active = me?.heroId === hero.id;
                  return (
                    <button
                      key={hero.id}
                      type="button"
                      onClick={() => {
                        soundEngine.playClick();
                        onSelectHero(hero.id);
                      }}
                      className={`group rounded-xl overflow-hidden border-2 text-left transition-transform duration-150 active:scale-95 ${
                        active
                          ? 'border-amber-400 shadow-[0_0_20px_rgba(251,191,36,0.3)]'
                          : 'border-slate-800 hover:border-slate-600'
                      }`}
                    >
                      <div className="aspect-square overflow-hidden bg-slate-900">
                        <img
                          src={HERO_PORTRAITS[hero.id]}
                          alt={hero.name}
                          referrerPolicy="no-referrer"
                          className={`w-full h-full object-cover object-top transition-transform duration-200 group-hover:scale-105 ${
                            hero.id === 'bram' ? 'scale-115' : ''
                          }`}
                        />
                      </div>
                      <div className="px-2 py-1.5 bg-slate-950/95">
                        <div className="text-xs font-bold text-slate-100 truncate">{hero.name}</div>
                        <div className="text-[10px] text-slate-400 truncate">{hero.role}</div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Selected Champion Tactical Breakdown */}
            <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
              <div className="flex items-start justify-between gap-4 mb-3">
                <div>
                  <h3 className="font-display text-lg font-bold text-amber-200">
                    {selectedHero.name} — {selectedHero.title}
                  </h3>
                  <div className="flex items-center gap-2 text-xs text-slate-400 mt-0.5 tabular-nums">
                    <span>{selectedHero.role}</span>
                    <span>·</span>
                    <span>HP {selectedHero.maxHp}</span>
                    <span>·</span>
                    <span>ATK {selectedHero.attackDamage}</span>
                    <span>·</span>
                    <span>SPD {selectedHero.moveSpeed}</span>
                  </div>
                </div>
                <div className="flex items-center gap-1.5 text-xs text-slate-300 shrink-0">
                  {selectedHero.isMelee ? <Sword size={14} className="text-amber-400" /> : <Shield size={14} className="text-sky-400" />}
                  <span>{selectedHero.isMelee ? 'Melee' : 'Ranged'}</span>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                {(['s1', 's2', 'ult'] as const).map((key, idx) => {
                  const sk = selectedHero.skills[key];
                  return (
                    <div key={key} className="rounded-lg bg-slate-950/80 border border-slate-800/90 p-2.5">
                      <div className="flex items-center justify-between gap-2 mb-1">
                        <span className={`text-xs font-bold ${key === 'ult' ? 'text-amber-300' : 'text-sky-300'}`}>
                          {idx === 2 ? 'ULT' : `S${idx + 1}`} · {sk.name}
                        </span>
                        <span className="text-[10px] font-mono-num text-slate-500">{sk.cooldown}s</span>
                      </div>
                      <p className="text-[11px] text-slate-400 leading-snug">{sk.description}</p>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Right 5 Cols: Blue vs Red Squad Rosters & Launch CTA */}
          <div className="lg:col-span-5 flex flex-col gap-3.5">
            <div className="flex flex-col sm:flex-row lg:flex-col gap-3">
              {renderRoster('blue', bluePlayers)}
              {renderRoster('red', redPlayers)}
            </div>

            <div className="mt-auto flex items-center gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => {
                  soundEngine.playClick();
                  onToggleReady();
                }}
                className={`h-12 px-5 rounded-xl border text-sm font-semibold transition-colors whitespace-nowrap ${
                  me?.ready
                    ? 'border-emerald-400/70 bg-emerald-500/20 text-emerald-200'
                    : 'border-slate-700 bg-slate-900 hover:bg-slate-800 text-slate-200'
                }`}
              >
                {me?.ready ? 'Ready' : 'Mark Ready'}
              </button>

              {me?.isHost ? (
                <button
                  type="button"
                  onClick={() => {
                    soundEngine.unlock();
                    soundEngine.playSkill(true);
                    onStartMatch();
                  }}
                  className="flex-1 h-12 px-5 rounded-xl bg-gradient-to-r from-amber-500 to-yellow-400 hover:from-amber-400 hover:to-yellow-300 text-slate-950 font-bold text-sm tracking-wide shadow-lg inline-flex items-center justify-center gap-2 transition-transform active:scale-[0.98] whitespace-nowrap"
                >
                  <Play size={18} fill="currentColor" />
                  <span>Enter Battle</span>
                </button>
              ) : (
                <div className="flex-1 h-12 px-4 rounded-xl border border-slate-800 bg-slate-950/70 flex items-center justify-center text-xs text-slate-400">
                  Waiting for host to launch match...
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

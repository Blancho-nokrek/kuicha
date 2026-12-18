import React from 'react';
import { Award, Check, Coins, RotateCcw, ShoppingBag, Trophy, X } from 'lucide-react';
import { HEROES, ITEMS } from '../../shared/heroes';
import type { HeroState, MatchSnapshot } from '../../shared/mobaTypes';
import { HERO_PORTRAITS } from '../game/assets';
import { soundEngine } from '../game/sound';

interface ShopModalProps {
  hero: HeroState;
  onBuy: (itemId: string) => void;
  onClose: () => void;
}

export const ShopModal: React.FC<ShopModalProps> = ({ hero, onBuy, onClose }) => {
  return (
    <div className="pointer-events-auto fixed inset-0 z-40 bg-slate-950/75 flex items-center justify-center p-4">
      <div className="animate-modal w-full max-w-2xl rounded-2xl border border-amber-400/35 bg-[#0d1322] shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-800">
          <div className="flex items-center gap-2.5">
            <ShoppingBag size={18} className="text-amber-300" />
            <h2 className="font-display text-base font-bold text-slate-100">Equipment Armory</h2>
          </div>
          <div className="flex items-center gap-4">
            <div className="flex items-center gap-1.5 text-sm font-mono-num font-bold text-amber-300">
              <Coins size={15} />
              <span>{hero.gold}g</span>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="w-8 h-8 rounded-lg bg-slate-900 border border-slate-700 text-slate-300 hover:text-white flex items-center justify-center"
            >
              <X size={16} />
            </button>
          </div>
        </div>

        <div className="p-4 grid grid-cols-1 sm:grid-cols-2 gap-3 max-h-[68vh] overflow-y-auto">
          {ITEMS.map((item) => {
            const owned = hero.items.includes(item.id);
            const canAfford = !owned && hero.gold >= item.cost && hero.items.length < 6;
            return (
              <div
                key={item.id}
                className={`p-3.5 rounded-xl border flex items-center justify-between gap-3 ${
                  owned
                    ? 'border-emerald-500/40 bg-emerald-950/20'
                    : canAfford
                      ? 'border-amber-400/50 bg-slate-900/90'
                      : 'border-slate-800 bg-slate-950/70 opacity-75'
                }`}
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="w-2.5 h-2.5 rounded-sm shrink-0" style={{ backgroundColor: item.color }} />
                    <span className="text-sm font-semibold text-slate-100 truncate">{item.name}</span>
                  </div>
                  <p className="text-xs text-slate-400 mt-1">{item.summary}</p>
                </div>

                {owned ? (
                  <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-400 shrink-0">
                    <Check size={14} /> Owned
                  </span>
                ) : (
                  <button
                    type="button"
                    disabled={!canAfford}
                    onClick={() => {
                      soundEngine.playGold();
                      onBuy(item.id);
                    }}
                    className="h-9 px-3 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:bg-slate-800 disabled:text-slate-500 text-slate-950 font-mono-num text-xs font-bold shrink-0"
                  >
                    {item.cost}g
                  </button>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};

interface ScoreboardModalProps {
  snapshot: MatchSnapshot;
  myPlayerId: string;
  onClose: () => void;
}

export const ScoreboardModal: React.FC<ScoreboardModalProps> = ({ snapshot, myPlayerId, onClose }) => {
  const blue = snapshot.heroes.filter((h) => h.team === 'blue');
  const red = snapshot.heroes.filter((h) => h.team === 'red');

  const renderTeam = (title: string, tone: string, list: HeroState[]) => (
    <div>
      <div className={`text-xs font-bold mb-2 ${tone}`}>{title}</div>
      <div className="space-y-1.5">
        {list.map((h) => {
          const isMe = h.id === myPlayerId;
          return (
            <div
              key={h.id}
              className={`px-3 py-2 rounded-lg border flex items-center justify-between gap-2 text-xs ${
                isMe ? 'border-amber-400/60 bg-amber-500/10' : 'border-slate-800 bg-slate-950/75'
              }`}
            >
              <div className="flex items-center gap-2 min-w-0">
                <img
                  src={HERO_PORTRAITS[h.heroId]}
                  alt={HEROES[h.heroId].name}
                  referrerPolicy="no-referrer"
                  className="w-7 h-7 rounded-full object-cover object-top shrink-0"
                />
                <div className="min-w-0">
                  <div className="font-semibold text-slate-100 truncate">{h.name}</div>
                  <div className="text-[10px] text-slate-400">
                    Lv.{h.level} · {HEROES[h.heroId].name}
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-4 font-mono-num shrink-0">
                <span className="text-slate-200 font-semibold">
                  {h.kills}/{h.deaths}/{h.assists}
                </span>
                <span className="text-amber-300 w-14 text-right">{h.gold}g</span>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );

  return (
    <div className="pointer-events-auto fixed inset-0 z-40 bg-slate-950/75 flex items-center justify-center p-4">
      <div className="animate-modal w-full max-w-3xl rounded-2xl border border-slate-700 bg-[#0d1322] shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-800">
          <div className="flex items-center gap-3 font-mono-num text-sm font-bold">
            <span className="text-sky-400">Blue {snapshot.blueKills}</span>
            <span className="text-slate-500">vs</span>
            <span className="text-rose-400">Red {snapshot.redKills}</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-lg bg-slate-900 border border-slate-700 text-slate-300 hover:text-white flex items-center justify-center"
          >
            <X size={16} />
          </button>
        </div>
        <div className="p-4 grid grid-cols-1 md:grid-cols-2 gap-4 max-h-[70vh] overflow-y-auto">
          {renderTeam('Azure Legion', 'text-sky-300', blue)}
          {renderTeam('Crimson Dominion', 'text-rose-300', red)}
        </div>
      </div>
    </div>
  );
};

interface PauseModalProps {
  roomCode: string;
  muted: boolean;
  onToggleMute: () => void;
  onResume: () => void;
  onLeave: () => void;
}

export const PauseModal: React.FC<PauseModalProps> = ({
  roomCode,
  muted,
  onToggleMute,
  onResume,
  onLeave,
}) => {
  return (
    <div className="pointer-events-auto fixed inset-0 z-50 bg-slate-950/80 flex items-center justify-center p-4">
      <div className="animate-modal w-full max-w-sm rounded-2xl border border-slate-700 bg-[#0d1322] p-6 text-center shadow-2xl">
        <h2 className="font-display text-xl font-bold text-amber-200 mb-1">Match Menu</h2>
        <p className="text-xs text-slate-400 mb-5">
          Room <span className="font-mono-num text-slate-200">{roomCode}</span> · Online match remains live
        </p>

        <div className="space-y-2.5">
          <button
            type="button"
            onClick={onResume}
            className="w-full h-11 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-sm"
          >
            Resume Battle
          </button>
          <button
            type="button"
            onClick={onToggleMute}
            className="w-full h-11 rounded-xl border border-slate-700 bg-slate-900 hover:bg-slate-800 text-slate-200 font-medium text-sm"
          >
            {muted ? 'Unmute Sound Effects' : 'Mute Sound Effects'}
          </button>
          <button
            type="button"
            onClick={onLeave}
            className="w-full h-11 rounded-xl border border-rose-500/40 bg-rose-950/40 hover:bg-rose-950/70 text-rose-200 font-medium text-sm"
          >
            Leave Match
          </button>
        </div>
      </div>
    </div>
  );
};

interface VictoryModalProps {
  snapshot: MatchSnapshot;
  myPlayerId: string;
  onRematch: () => void;
  onLeave: () => void;
}

export const VictoryModal: React.FC<VictoryModalProps> = ({
  snapshot,
  myPlayerId,
  onRematch,
  onLeave,
}) => {
  const me = snapshot.heroes.find((h) => h.id === myPlayerId);
  const won = me ? snapshot.winner === me.team : snapshot.winner === 'blue';
  const sorted = [...snapshot.heroes].sort((a, b) => b.kills * 2 + b.assists - (a.kills * 2 + a.assists));
  const mvpId = sorted[0]?.id;

  return (
    <div className="pointer-events-auto fixed inset-0 z-50 bg-slate-950/85 flex items-center justify-center p-4">
      <div className="animate-modal w-full max-w-2xl rounded-2xl border border-amber-400/40 bg-[#0d1322] p-5 sm:p-6 shadow-2xl">
        <div className="text-center mb-5">
          <div className="inline-flex items-center justify-center w-14 h-14 rounded-full bg-amber-500/15 border border-amber-400/50 mb-2">
            <Trophy size={28} className={won ? 'text-amber-300' : 'text-rose-400'} />
          </div>
          <h2
            className={`font-display text-3xl sm:text-4xl font-extrabold tracking-widest ${
              won ? 'text-amber-300' : 'text-rose-400'
            }`}
          >
            {won ? 'VICTORY' : 'DEFEAT'}
          </h2>
          <div className="mt-1 flex items-center justify-center gap-3 text-sm font-mono-num text-slate-300">
            <span className="text-sky-400 font-bold">Blue {snapshot.blueKills}</span>
            <span>·</span>
            <span className="text-rose-400 font-bold">Red {snapshot.redKills}</span>
          </div>
        </div>

        <div className="max-h-56 overflow-y-auto space-y-1.5 mb-5">
          {sorted.map((h) => (
            <div
              key={h.id}
              className={`px-3 py-2 rounded-lg border flex items-center justify-between gap-2 text-xs ${
                h.id === myPlayerId
                  ? 'border-amber-400/60 bg-amber-500/10'
                  : 'border-slate-800 bg-slate-950/75'
              }`}
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <img
                  src={HERO_PORTRAITS[h.heroId]}
                  alt={HEROES[h.heroId].name}
                  referrerPolicy="no-referrer"
                  className="w-7 h-7 rounded-full object-cover object-top shrink-0"
                />
                <span className={`font-semibold truncate ${h.team === 'blue' ? 'text-sky-200' : 'text-rose-200'}`}>
                  {h.name}
                </span>
                {h.id === mvpId && (
                  <span className="inline-flex items-center gap-1 text-[10px] font-bold text-amber-300 shrink-0">
                    <Award size={12} /> MVP
                  </span>
                )}
              </div>
              <div className="flex items-center gap-4 font-mono-num shrink-0">
                <span className="text-slate-100 font-semibold">
                  {h.kills}/{h.deaths}/{h.assists}
                </span>
                <span className="text-amber-300 w-14 text-right">{h.gold}g</span>
              </div>
            </div>
          ))}
        </div>

        <div className="flex items-center justify-center gap-3">
          <button
            type="button"
            onClick={onRematch}
            className="h-11 px-6 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-sm inline-flex items-center gap-2 whitespace-nowrap"
          >
            <RotateCcw size={16} />
            <span>Play Again</span>
          </button>
          <button
            type="button"
            onClick={onLeave}
            className="h-11 px-5 rounded-xl border border-slate-700 bg-slate-900 hover:bg-slate-800 text-slate-200 font-semibold text-sm whitespace-nowrap"
          >
            Main Menu
          </button>
        </div>
      </div>
    </div>
  );
};

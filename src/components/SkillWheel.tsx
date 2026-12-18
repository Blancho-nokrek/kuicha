import React, { useEffect, useRef, useState } from 'react';
import {
  Crosshair,
  Flame,
  HeartPulse,
  Home,
  Shield,
  Sparkles,
  Sword,
  Target,
  X,
  Zap,
} from 'lucide-react';
import { HEROES } from '../../shared/heroes';
import type { HeroState, SkillDef } from '../../shared/mobaTypes';
import type { SkillAimPreview } from '../game/renderer';
import { soundEngine } from '../game/sound';

interface SkillWheelProps {
  hero: HeroState | undefined;
  onAttack: (mode: 'auto' | 'minion' | 'turret') => void;
  onCastSkill: (skill: 's1' | 's2' | 'ult', angle: number, distRatio: number, autoAim: boolean) => void;
  onCastSpell: (spell: 'recall' | 'regen' | 'flicker') => void;
  onAimChange: (preview: SkillAimPreview | null) => void;
}

function renderSkillIcon(icon: SkillDef['icon'], size = 22) {
  switch (icon) {
    case 'sword':
    case 'daggers':
      return <Sword size={size} />;
    case 'whirl':
    case 'eclipse':
      return <Sparkles size={size} />;
    case 'dragon':
    case 'fireball':
    case 'meteor':
    case 'ring':
      return <Flame size={size} />;
    case 'shield':
    case 'slam':
      return <Shield size={size} />;
    case 'beam':
    case 'blink':
    case 'vortex':
      return <Zap size={size} />;
    default:
      return <Crosshair size={size} />;
  }
}

export const SkillWheel: React.FC<SkillWheelProps> = ({
  hero,
  onAttack,
  onCastSkill,
  onCastSpell,
  onAimChange,
}) => {
  const [holdingAttack, setHoldingAttack] = useState<'auto' | 'minion' | 'turret' | null>(null);
  const [draggingSkill, setDraggingSkill] = useState<'s1' | 's2' | 'ult' | null>(null);
  const [isCanceling, setIsCanceling] = useState(false);

  const skillPointerRef = useRef<{
    pointerId: number;
    skillKey: 's1' | 's2' | 'ult';
    originX: number;
    originY: number;
    moved: boolean;
    angle: number;
    distRatio: number;
    canceling: boolean;
  } | null>(null);
  const cancelZoneRef = useRef<HTMLDivElement | null>(null);

  // Repeat basic attack smoothly while finger holds Attack button
  useEffect(() => {
    if (!holdingAttack) return;
    const id = window.setInterval(() => {
      onAttack(holdingAttack);
    }, 180);
    return () => window.clearInterval(id);
  }, [holdingAttack, onAttack]);

  if (!hero) return null;
  const def = HEROES[hero.heroId];
  const disabled = !hero.alive;

  const startAttack = (mode: 'auto' | 'minion' | 'turret') => (e: React.PointerEvent) => {
    e.preventDefault();
    if (disabled) return;
    soundEngine.unlock();
    soundEngine.playAttack(def.isMelee);
    onAttack(mode);
    setHoldingAttack(mode);
  };

  const stopAttack = () => {
    setHoldingAttack(null);
  };

  const handleSkillDown = (skillKey: 's1' | 's2' | 'ult') => (e: React.PointerEvent<HTMLButtonElement>) => {
    e.preventDefault();
    if (disabled) return;
    const skillDef = def.skills[skillKey];
    if (hero.cd[skillKey] > 0 || hero.mana < skillDef.manaCost) return;

    soundEngine.unlock();
    e.currentTarget.setPointerCapture(e.pointerId);
    skillPointerRef.current = {
      pointerId: e.pointerId,
      skillKey,
      originX: e.clientX,
      originY: e.clientY,
      moved: false,
      angle: hero.facing,
      distRatio: 0.72,
      canceling: false,
    };
    setDraggingSkill(skillKey);
    setIsCanceling(false);
    onAimChange({
      skill: skillDef,
      angle: hero.facing,
      distRatio: 0.72,
      canceling: false,
    });
  };

  const handleSkillMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    const state = skillPointerRef.current;
    if (!state || state.pointerId !== e.pointerId) return;
    e.preventDefault();

    const dx = e.clientX - state.originX;
    const dy = e.clientY - state.originY;
    const dist = Math.hypot(dx, dy);

    if (dist > 14) {
      state.moved = true;
      state.angle = Math.atan2(dy, dx);
      state.distRatio = Math.min(1, Math.max(0.25, dist / 88));
    }

    let canceling = false;
    const cancelRect = cancelZoneRef.current?.getBoundingClientRect();
    if (cancelRect) {
      const cx = cancelRect.left + cancelRect.width / 2;
      const cy = cancelRect.top + cancelRect.height / 2;
      if (Math.hypot(e.clientX - cx, e.clientY - cy) < 52) {
        canceling = true;
      }
    }
    state.canceling = canceling;
    setIsCanceling(canceling);

    onAimChange({
      skill: def.skills[state.skillKey],
      angle: state.angle,
      distRatio: state.distRatio,
      canceling,
    });
  };

  const handleSkillUp = (e: React.PointerEvent<HTMLButtonElement>) => {
    const state = skillPointerRef.current;
    if (!state || state.pointerId !== e.pointerId) return;
    e.preventDefault();
    skillPointerRef.current = null;
    setDraggingSkill(null);
    setIsCanceling(false);
    onAimChange(null);

    if (!state.canceling) {
      soundEngine.playSkill(state.skillKey === 'ult');
      onCastSkill(state.skillKey, state.angle, state.distRatio, !state.moved);
    }
  };

  const renderSkillButton = (
    skillKey: 's1' | 's2' | 'ult',
    posClass: string,
    hotkey: string,
    isUlt = false,
  ) => {
    const skill = def.skills[skillKey];
    const cd = hero.cd[skillKey];
    const maxCd = Math.max(0.1, hero.maxCd[skillKey]);
    const onCd = cd > 0.05;
    const noMana = hero.mana < skill.manaCost;
    const ready = !onCd && !noMana && !disabled;
    const isDragging = draggingSkill === skillKey;

    return (
      <button
        type="button"
        onPointerDown={handleSkillDown(skillKey)}
        onPointerMove={handleSkillMove}
        onPointerUp={handleSkillUp}
        onPointerCancel={handleSkillUp}
        className={`pointer-events-auto touch-none absolute ${posClass} ${
          isUlt ? 'w-[64px] h-[64px] sm:w-[68px] sm:h-[68px]' : 'w-[56px] h-[56px] sm:w-[60px] sm:h-[60px]'
        } rounded-full border-2 flex flex-col items-center justify-center transition-transform duration-100 active:scale-95 ${
          isDragging
            ? 'scale-110 border-amber-300 shadow-[0_0_24px_rgba(251,191,36,0.55)]'
            : ready
              ? isUlt
                ? 'border-amber-300/90 bg-gradient-to-b from-amber-500/40 via-slate-900/90 to-slate-950/95 text-amber-200 shadow-lg'
                : 'border-sky-300/80 bg-gradient-to-b from-sky-500/30 via-slate-900/90 to-slate-950/95 text-sky-100 shadow-lg'
              : 'border-slate-700/80 bg-slate-950/85 text-slate-500'
        }`}
        title={`${skill.name} (${hotkey}): ${skill.description}`}
      >
        <div className="relative z-10">{renderSkillIcon(skill.icon, isUlt ? 24 : 20)}</div>

        {/* Cooldown numeric overlay */}
        {onCd && (
          <div className="absolute inset-0 rounded-full bg-slate-950/75 flex items-center justify-center z-20">
            <span className="font-mono-num text-sm font-bold text-slate-100">
              {cd >= 10 ? Math.ceil(cd) : cd.toFixed(1)}
            </span>
          </div>
        )}

        {/* Cooldown ring indicator */}
        {onCd && (
          <svg className="absolute inset-0 w-full h-full -rotate-90 pointer-events-none z-20" viewBox="0 0 64 64">
            <circle
              cx="32"
              cy="32"
              r="29"
              fill="none"
              stroke="rgba(56,189,248,0.65)"
              strokeWidth="3"
              strokeDasharray={`${(1 - cd / maxCd) * 182} 182`}
            />
          </svg>
        )}

        {/* Subtle desktop hotkey label */}
        <span className="hidden sm:block absolute -top-1.5 -right-1 text-[10px] font-mono-num font-bold text-slate-200 bg-slate-900/95 border border-slate-600/80 rounded px-1 leading-tight z-30">
          {hotkey}
        </span>

        {/* Mana cost micro-text */}
        {!onCd && (
          <span
            className={`absolute -bottom-1 text-[10px] font-mono-num font-semibold px-1 rounded bg-slate-950/90 ${
              noMana ? 'text-rose-400' : 'text-sky-300'
            }`}
          >
            {skill.manaCost}
          </span>
        )}
      </button>
    );
  };

  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden">
      {/* Skill Cancel Target Zone (appears when dragging a skill!) */}
      {draggingSkill && (
        <div
          ref={cancelZoneRef}
          className={`pointer-events-none absolute right-6 top-24 sm:top-28 w-16 h-16 rounded-full border-2 flex flex-col items-center justify-center transition-transform duration-150 ${
            isCanceling
              ? 'scale-115 bg-rose-600/85 border-rose-200 text-white'
              : 'bg-slate-950/80 border-rose-400/75 text-rose-300'
          }`}
        >
          <X size={24} />
          <span className="text-[10px] font-semibold tracking-wide">Cancel</span>
        </div>
      )}

      {/* Battle Spells Strip (Recall · Regen · Flicker) */}
      <div className="pointer-events-auto absolute bottom-5 right-[228px] sm:right-[252px] flex items-center gap-2.5">
        {/* Recall */}
        <button
          type="button"
          onPointerDown={(e) => {
            e.preventDefault();
            if (disabled) return;
            soundEngine.playClick();
            onCastSpell('recall');
          }}
          className={`relative w-11 h-11 sm:w-12 sm:h-12 rounded-full border flex flex-col items-center justify-center transition-transform active:scale-95 ${
            hero.recalling
              ? 'border-sky-300 bg-sky-500/35 text-sky-100'
              : 'border-slate-500/70 bg-slate-950/80 text-sky-300 hover:border-sky-300/80'
          }`}
          title="Recall to Base (B)"
        >
          <Home size={18} />
          <span className="text-[9px] font-medium leading-none mt-0.5 text-slate-300">Base</span>
        </button>

        {/* Regen */}
        <button
          type="button"
          onPointerDown={(e) => {
            e.preventDefault();
            if (disabled || hero.cd.regen > 0) return;
            soundEngine.playClick();
            onCastSpell('regen');
          }}
          className={`relative w-11 h-11 sm:w-12 sm:h-12 rounded-full border flex flex-col items-center justify-center transition-transform active:scale-95 ${
            hero.cd.regen > 0
              ? 'border-slate-700 bg-slate-950/85 text-slate-500'
              : 'border-emerald-400/70 bg-slate-950/80 text-emerald-300 hover:border-emerald-300'
          }`}
          title="Regen Heal (G)"
        >
          <HeartPulse size={18} />
          {hero.cd.regen > 0 ? (
            <span className="font-mono-num text-[10px] font-bold text-slate-200">{Math.ceil(hero.cd.regen)}</span>
          ) : (
            <span className="text-[9px] font-medium leading-none mt-0.5 text-slate-300">Heal</span>
          )}
        </button>

        {/* Flicker */}
        <button
          type="button"
          onPointerDown={(e) => {
            e.preventDefault();
            if (disabled || hero.cd.flicker > 0) return;
            soundEngine.playSkill(false);
            onCastSpell('flicker');
          }}
          className={`relative w-11 h-11 sm:w-12 sm:h-12 rounded-full border flex flex-col items-center justify-center transition-transform active:scale-95 ${
            hero.cd.flicker > 0
              ? 'border-slate-700 bg-slate-950/85 text-slate-500'
              : 'border-amber-400/75 bg-slate-950/80 text-amber-300 hover:border-amber-300'
          }`}
          title="Flicker Dash (F)"
        >
          <Zap size={18} />
          {hero.cd.flicker > 0 ? (
            <span className="font-mono-num text-[10px] font-bold text-slate-200">{Math.ceil(hero.cd.flicker)}</span>
          ) : (
            <span className="text-[9px] font-medium leading-none mt-0.5 text-slate-300">Blink</span>
          )}
        </button>
      </div>

      {/* MLBB Signature Right-Hand Combat Wheel */}
      <div className="pointer-events-none absolute bottom-4 right-4 sm:bottom-6 sm:right-6 w-[210px] h-[210px] sm:w-[230px] sm:h-[230px]">
        {/* Skill 1 (Left-Bottom Arc) */}
        {renderSkillButton('s1', 'bottom-3 left-0 sm:bottom-4 sm:left-0', 'Q')}

        {/* Skill 2 (Diagonal Mid Arc) */}
        {renderSkillButton('s2', 'bottom-[78px] left-[28px] sm:bottom-[86px] sm:left-[32px]', 'E')}

        {/* Ultimate (Top Arc) */}
        {renderSkillButton('ult', 'top-0 right-5 sm:top-0 sm:right-6', 'R', true)}

        {/* Minion Lock Button */}
        <button
          type="button"
          onPointerDown={startAttack('minion')}
          onPointerUp={stopAttack}
          onPointerLeave={stopAttack}
          onPointerCancel={stopAttack}
          className="pointer-events-auto touch-none absolute bottom-[6px] right-[96px] sm:right-[104px] w-10 h-10 rounded-full border border-slate-500/80 bg-slate-950/85 text-slate-200 flex items-center justify-center active:scale-95"
          title="Attack Minions / Creeps"
        >
          <Target size={16} />
        </button>

        {/* Turret Lock Button */}
        <button
          type="button"
          onPointerDown={startAttack('turret')}
          onPointerUp={stopAttack}
          onPointerLeave={stopAttack}
          onPointerCancel={stopAttack}
          className="pointer-events-auto touch-none absolute bottom-[92px] right-[6px] sm:bottom-[100px] sm:right-[6px] w-10 h-10 rounded-full border border-amber-400/70 bg-slate-950/85 text-amber-300 flex items-center justify-center active:scale-95"
          title="Attack Turret"
        >
          <Shield size={16} />
        </button>

        {/* Primary Basic Attack Button */}
        <button
          type="button"
          onPointerDown={startAttack('auto')}
          onPointerUp={stopAttack}
          onPointerLeave={stopAttack}
          onPointerCancel={stopAttack}
          className={`pointer-events-auto touch-none absolute bottom-1 right-1 w-[82px] h-[82px] sm:w-[88px] sm:h-[88px] rounded-full border-[3px] flex flex-col items-center justify-center transition-transform duration-75 ${
            holdingAttack === 'auto'
              ? 'scale-95 border-amber-200 bg-gradient-to-br from-amber-500/80 to-rose-700/90 text-white shadow-[0_0_24px_rgba(251,191,36,0.5)]'
              : 'border-amber-400/90 bg-gradient-to-br from-amber-600/45 via-slate-900/90 to-slate-950/95 text-amber-100 shadow-xl'
          }`}
          title="Basic Attack (Space / Hold)"
        >
          <Sword size={32} className="drop-shadow" />
          <span className="text-[10px] font-semibold tracking-wide text-amber-200/90 mt-0.5">Attack</span>
        </button>
      </div>
    </div>
  );
};

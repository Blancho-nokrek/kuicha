import React, { useEffect, useRef } from 'react';
import { MAP_SIZE } from '../../shared/heroes';
import type { MatchSnapshot } from '../../shared/mobaTypes';

interface MinimapProps {
  snapshot: MatchSnapshot | null;
  myPlayerId: string;
  onScout: (pos: { x: number; y: number } | null) => void;
}

export const Minimap: React.FC<MinimapProps> = ({ snapshot, myPlayerId, onScout }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const draggingRef = useRef(false);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const size = canvas.width;
    const scale = size / MAP_SIZE;

    // Background turf
    ctx.fillStyle = '#0f261e';
    ctx.fillRect(0, 0, size, size);

    // River
    ctx.strokeStyle = '#0e7490';
    ctx.lineWidth = 8;
    ctx.beginPath();
    ctx.moveTo(10, 10);
    ctx.lineTo(size - 10, size - 10);
    ctx.stroke();

    // 3 Lanes
    ctx.strokeStyle = '#646251';
    ctx.lineWidth = 7;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    // Top
    ctx.beginPath();
    ctx.moveTo(14, size - 14);
    ctx.lineTo(14, 14);
    ctx.lineTo(size - 14, 14);
    ctx.stroke();
    // Bot
    ctx.beginPath();
    ctx.moveTo(14, size - 14);
    ctx.lineTo(size - 14, size - 14);
    ctx.lineTo(size - 14, 14);
    ctx.stroke();
    // Mid
    ctx.beginPath();
    ctx.moveTo(14, size - 14);
    ctx.lineTo(size - 14, 14);
    ctx.stroke();

    if (!snapshot) return;
    const me = snapshot.heroes.find((h) => h.id === myPlayerId);
    const myTeam = me?.team ?? 'blue';

    // Jungle creeps
    for (const c of snapshot.creeps) {
      if (!c.alive) continue;
      ctx.fillStyle = c.kind === 'lord' ? '#facc15' : '#94a3b8';
      ctx.beginPath();
      ctx.arc(c.x * scale, c.y * scale, c.kind === 'lord' ? 3.5 : 2, 0, Math.PI * 2);
      ctx.fill();
    }

    // Minions
    for (const m of snapshot.minions) {
      ctx.fillStyle = m.team === 'blue' ? '#60a5fa' : '#f87171';
      ctx.fillRect(m.x * scale - 1.2, m.y * scale - 1.2, 2.4, 2.4);
    }

    // Turrets
    for (const t of snapshot.turrets) {
      if (!t.alive) continue;
      const r = t.tier === 3 ? 4.8 : 3.2;
      ctx.fillStyle = t.team === 'blue' ? '#38bdf8' : '#ef4444';
      ctx.fillRect(t.x * scale - r, t.y * scale - r, r * 2, r * 2);
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 1;
      ctx.strokeRect(t.x * scale - r, t.y * scale - r, r * 2, r * 2);
    }

    // Heroes
    for (const h of snapshot.heroes) {
      if (!h.alive) continue;
      if (h.team !== myTeam && h.inBrush) continue;
      const isMe = h.id === myPlayerId;
      ctx.beginPath();
      ctx.arc(h.x * scale, h.y * scale, isMe ? 4.8 : 3.6, 0, Math.PI * 2);
      ctx.fillStyle = isMe ? '#fbbf24' : h.team === myTeam ? '#38bdf8' : '#ef4444';
      ctx.fill();
      ctx.strokeStyle = '#090d16';
      ctx.lineWidth = 1.4;
      ctx.stroke();
    }
  }, [snapshot, myPlayerId]);

  const emitScout = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const nx = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const ny = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
    onScout({ x: nx * MAP_SIZE, y: ny * MAP_SIZE });
  };

  return (
    <div className="pointer-events-auto relative rounded-lg overflow-hidden border border-amber-300/35 bg-slate-950/90 shadow-lg">
      <canvas
        ref={canvasRef}
        width={138}
        height={138}
        onPointerDown={(e) => {
          e.preventDefault();
          e.currentTarget.setPointerCapture(e.pointerId);
          draggingRef.current = true;
          emitScout(e);
        }}
        onPointerMove={(e) => {
          if (!draggingRef.current) return;
          e.preventDefault();
          emitScout(e);
        }}
        onPointerUp={() => {
          draggingRef.current = false;
          onScout(null);
        }}
        onPointerCancel={() => {
          draggingRef.current = false;
          onScout(null);
        }}
        className="block w-[112px] h-[112px] sm:w-[138px] sm:h-[138px] touch-none cursor-crosshair"
      />
    </div>
  );
};

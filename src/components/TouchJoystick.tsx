import React, { useRef, useState } from 'react';

interface TouchJoystickProps {
  onMove: (dx: number, dy: number) => void;
  disabled?: boolean;
}

const MAX_RADIUS = 54;
const DEADZONE = 6;

export const TouchJoystick: React.FC<TouchJoystickProps> = ({ onMove, disabled }) => {
  const zoneRef = useRef<HTMLDivElement | null>(null);
  const activePointerId = useRef<number | null>(null);
  const originRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const [active, setActive] = useState(false);
  const [basePos, setBasePos] = useState<{ x: number; y: number }>({ x: 96, y: 96 });
  const [knobOffset, setKnobOffset] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [angle, setAngle] = useState<number | null>(null);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (disabled || activePointerId.current !== null) return;
    const rect = zoneRef.current?.getBoundingClientRect();
    if (!rect) return;

    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    activePointerId.current = e.pointerId;

    const lx = Math.max(58, Math.min(rect.width - 58, e.clientX - rect.left));
    const ly = Math.max(58, Math.min(rect.height - 58, e.clientY - rect.top));
    originRef.current = { x: e.clientX, y: e.clientY };
    setBasePos({ x: lx, y: ly });
    setKnobOffset({ x: 0, y: 0 });
    setAngle(null);
    setActive(true);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (activePointerId.current !== e.pointerId) return;
    e.preventDefault();

    const rawDx = e.clientX - originRef.current.x;
    const rawDy = e.clientY - originRef.current.y;
    const dist = Math.hypot(rawDx, rawDy);

    if (dist < DEADZONE) {
      setKnobOffset({ x: 0, y: 0 });
      setAngle(null);
      onMove(0, 0);
      return;
    }

    const clamped = Math.min(dist, MAX_RADIUS);
    const nx = rawDx / dist;
    const ny = rawDy / dist;
    setKnobOffset({ x: nx * clamped, y: ny * clamped });
    setAngle(Math.atan2(ny, nx));

    // Smooth responsive curve: full speed reached cleanly near 75% radius
    const mag = Math.min(1, clamped / (MAX_RADIUS * 0.78));
    onMove(nx * mag, ny * mag);
  };

  const release = (e: React.PointerEvent<HTMLDivElement>) => {
    if (activePointerId.current !== e.pointerId) return;
    activePointerId.current = null;
    setActive(false);
    setKnobOffset({ x: 0, y: 0 });
    setAngle(null);
    onMove(0, 0);
  };

  return (
    <div
      ref={zoneRef}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={release}
      onPointerCancel={release}
      onLostPointerCapture={release}
      className="pointer-events-auto absolute bottom-0 left-0 w-[44vw] max-w-[360px] h-[54vh] max-h-[340px] touch-none"
      aria-label="Movement Joystick"
    >
      {/* Idle subtle guide ring in bottom-left */}
      {!active && (
        <div
          className="pointer-events-none absolute bottom-7 left-7 sm:bottom-9 sm:left-9 w-28 h-28 rounded-full border border-sky-200/20 bg-slate-950/25 flex items-center justify-center"
        >
          <div className="w-12 h-12 rounded-full border border-amber-300/35 bg-slate-900/45 shadow-inner flex items-center justify-center">
            <div className="w-2.5 h-2.5 rounded-full bg-amber-300/50" />
          </div>
        </div>
      )}

      {/* Dynamic floating active joystick */}
      {active && (
        <div
          className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 w-[118px] h-[118px] rounded-full border-2 border-sky-300/45 bg-slate-950/35 flex items-center justify-center"
          style={{ left: basePos.x, top: basePos.y }}
        >
          {/* Directional chevron */}
          {angle !== null && (
            <div
              className="absolute inset-0 flex items-center justify-end pr-1"
              style={{ transform: `rotate(${angle}rad)` }}
            >
              <div className="w-0 h-0 border-y-[5px] border-y-transparent border-l-[8px] border-l-amber-300" />
            </div>
          )}

          {/* Tactile thumb knob */}
          <div
            className="w-12 h-12 rounded-full border-2 border-amber-200/80 bg-gradient-to-br from-amber-300/75 via-sky-400/55 to-slate-900/90 shadow-lg"
            style={{
              transform: `translate3d(${knobOffset.x}px, ${knobOffset.y}px, 0)`,
            }}
          />
        </div>
      )}
    </div>
  );
};

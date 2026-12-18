import {
  BLUE_FOUNTAIN,
  HEROES,
  MAP_BRUSHES,
  MAP_OBSTACLES,
  MAP_SIZE,
  RED_FOUNTAIN,
} from '../../shared/heroes';
import type {
  DamageNumberEvent,
  EffectEvent,
  HeroState,
  MatchSnapshot,
  SkillDef,
  Team,
} from '../../shared/mobaTypes';
import { getHeroPortraitImage } from './assets';
import { soundEngine } from './sound';

export interface SkillAimPreview {
  skill: SkillDef;
  angle: number;
  distRatio: number;
  canceling: boolean;
}

interface VisualEffect extends EffectEvent {
  age: number;
}

interface FloatingText extends DamageNumberEvent {
  age: number;
  vy: number;
}

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  color: string;
  life: number;
  maxLife: number;
}

interface InterpPos {
  x: number;
  y: number;
  facing: number;
}

export class MobaArenaRenderer {
  private terrainCanvas: HTMLCanvasElement;
  private terrainScale = 0.5; // 1600x1600 offscreen cached map -> super crisp & fast 60fps on mobile!

  private heroPos = new Map<string, InterpPos>();
  private minionPos = new Map<string, InterpPos>();
  private creepPos = new Map<string, InterpPos>();
  private projPos = new Map<string, { x: number; y: number }>();

  private effects: VisualEffect[] = [];
  private floatingTexts: FloatingText[] = [];
  private particles: Particle[] = [];

  public cameraX = BLUE_FOUNTAIN.x;
  public cameraY = BLUE_FOUNTAIN.y;
  private cameraInitialized = false;
  private shakeMag = 0;
  private time = 0;
  private lastTurretWarningAt = 0;

  constructor() {
    this.terrainCanvas = document.createElement('canvas');
    this.terrainCanvas.width = Math.round(MAP_SIZE * this.terrainScale);
    this.terrainCanvas.height = Math.round(MAP_SIZE * this.terrainScale);
    this.buildTerrainCache();
  }

  private buildTerrainCache(): void {
    const ctx = this.terrainCanvas.getContext('2d');
    if (!ctx) return;
    const s = this.terrainScale;
    ctx.save();
    ctx.scale(s, s);

    // 1. Rich emerald highland turf base
    const bgGrad = ctx.createLinearGradient(0, MAP_SIZE, MAP_SIZE, 0);
    bgGrad.addColorStop(0, '#17362b');
    bgGrad.addColorStop(0.5, '#1d4433');
    bgGrad.addColorStop(1, '#263029');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, MAP_SIZE, MAP_SIZE);

    // Subtle organic mossy terrain patches
    for (let i = 0; i < 160; i++) {
      const px = ((i * 733) % MAP_SIZE);
      const py = ((i * 1297) % MAP_SIZE);
      const pr = 90 + (i % 5) * 35;
      ctx.fillStyle = i % 2 === 0 ? 'rgba(42, 92, 62, 0.22)' : 'rgba(13, 30, 24, 0.22)';
      ctx.beginPath();
      ctx.arc(px, py, pr, 0, Math.PI * 2);
      ctx.fill();
    }

    // 2. Diagonal River cutting top-left to bottom-right
    ctx.save();
    ctx.strokeStyle = '#155e75';
    ctx.lineCap = 'round';
    ctx.lineWidth = 220;
    ctx.beginPath();
    ctx.moveTo(260, 260);
    ctx.quadraticCurveTo(1600, 1600, MAP_SIZE - 260, MAP_SIZE - 260);
    ctx.stroke();

    ctx.strokeStyle = '#0e7490';
    ctx.lineWidth = 172;
    ctx.stroke();

    ctx.strokeStyle = '#22d3ee';
    ctx.globalAlpha = 0.22;
    ctx.lineWidth = 96;
    ctx.stroke();
    ctx.restore();

    // 3. Stone-paved MOBA Lanes (Top, Mid, Bottom)
    const drawLane = (points: Array<[number, number]>, width: number) => {
      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      // Border curb
      ctx.strokeStyle = '#3b4a3e';
      ctx.lineWidth = width + 28;
      ctx.beginPath();
      points.forEach(([x, y], idx) => (idx === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
      ctx.stroke();
      // Main sandstone path
      ctx.strokeStyle = '#6f6b58';
      ctx.lineWidth = width;
      ctx.stroke();
      // Inner sunlit cobble strip
      ctx.strokeStyle = '#8b836b';
      ctx.lineWidth = width * 0.62;
      ctx.stroke();
      // Subtle center stone seam
      ctx.strokeStyle = 'rgba(255, 248, 220, 0.12)';
      ctx.setLineDash([24, 34]);
      ctx.lineWidth = 6;
      ctx.stroke();
      ctx.restore();
    };

    // Top Lane
    drawLane(
      [
        [330, 2720],
        [330, 380],
        [2720, 330],
      ],
      195,
    );
    // Bot Lane
    drawLane(
      [
        [480, 2870],
        [2820, 2870],
        [2870, 480],
      ],
      195,
    );
    // Mid Lane
    drawLane(
      [
        [410, 2790],
        [1600, 1600],
        [2790, 410],
      ],
      205,
    );

    // Mid river stone bridge highlight
    ctx.save();
    ctx.translate(1600, 1600);
    ctx.rotate(-Math.PI / 4);
    ctx.fillStyle = 'rgba(214, 206, 178, 0.25)';
    ctx.fillRect(-130, -108, 260, 216);
    ctx.strokeStyle = 'rgba(251, 191, 36, 0.28)';
    ctx.lineWidth = 4;
    ctx.strokeRect(-124, -102, 248, 204);
    ctx.restore();

    // 4. Blue & Red Base Sanctuary Platforms
    const drawBasePlatform = (cx: number, cy: number, team: Team) => {
      const grad = ctx.createRadialGradient(cx, cy, 40, cx, cy, 520);
      if (team === 'blue') {
        grad.addColorStop(0, '#1e3a5f');
        grad.addColorStop(0.55, '#274359');
        grad.addColorStop(1, 'rgba(39, 67, 89, 0)');
      } else {
        grad.addColorStop(0, '#5a222b');
        grad.addColorStop(0.55, '#47252b');
        grad.addColorStop(1, 'rgba(71, 37, 43, 0)');
      }
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(cx, cy, 520, 0, Math.PI * 2);
      ctx.fill();

      // Ornate stone ring
      ctx.strokeStyle = team === 'blue' ? 'rgba(56, 189, 248, 0.42)' : 'rgba(248, 113, 113, 0.42)';
      ctx.lineWidth = 10;
      ctx.beginPath();
      ctx.arc(cx, cy, 360, 0, Math.PI * 2);
      ctx.stroke();
    };

    drawBasePlatform(410, 2790, 'blue');
    drawBasePlatform(2790, 410, 'red');

    // Healing Fountain Pads
    const drawFountain = (fx: number, fy: number, color: string) => {
      ctx.save();
      ctx.fillStyle = 'rgba(15, 23, 42, 0.65)';
      ctx.beginPath();
      ctx.arc(fx, fy, 150, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = color;
      ctx.lineWidth = 8;
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(fx, fy, 92, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(255,255,255,0.35)';
      ctx.lineWidth = 4;
      ctx.stroke();
      ctx.restore();
    };

    drawFountain(BLUE_FOUNTAIN.x, BLUE_FOUNTAIN.y, '#38bdf8');
    drawFountain(RED_FOUNTAIN.x, RED_FOUNTAIN.y, '#ef4444');

    // 5. Jungle Sanctuary Camps Circles
    const drawCampPad = (x: number, y: number, r: number, accent: string) => {
      ctx.save();
      ctx.fillStyle = 'rgba(15, 23, 42, 0.28)';
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = accent;
      ctx.lineWidth = 4;
      ctx.setLineDash([12, 10]);
      ctx.stroke();
      ctx.restore();
    };
    drawCampPad(960, 1620, 82, 'rgba(56, 189, 248, 0.45)');
    drawCampPad(2240, 1580, 82, 'rgba(56, 189, 248, 0.45)');
    drawCampPad(1620, 2260, 82, 'rgba(251, 146, 60, 0.45)');
    drawCampPad(1580, 940, 82, 'rgba(251, 146, 60, 0.45)');
    drawCampPad(980, 980, 125, 'rgba(250, 204, 21, 0.55)');

    // 6. Sculpted 2.5D Jungle Cliffs / Walls
    for (const obs of MAP_OBSTACLES) {
      // Ground drop shadow
      ctx.fillStyle = 'rgba(4, 10, 14, 0.55)';
      ctx.beginPath();
      ctx.arc(obs.x + 14, obs.y + 18, obs.r + 6, 0, Math.PI * 2);
      ctx.fill();

      // Cliff rock base
      const rockGrad = ctx.createRadialGradient(obs.x - obs.r * 0.28, obs.y - obs.r * 0.32, obs.r * 0.1, obs.x, obs.y, obs.r);
      rockGrad.addColorStop(0, '#475569');
      rockGrad.addColorStop(0.65, '#2b383f');
      rockGrad.addColorStop(1, '#182428');
      ctx.fillStyle = rockGrad;
      ctx.beginPath();
      ctx.arc(obs.x, obs.y, obs.r, 0, Math.PI * 2);
      ctx.fill();

      // Mossy highland crown cap
      ctx.fillStyle = '#23533a';
      ctx.beginPath();
      ctx.arc(obs.x - 4, obs.y - 8, obs.r * 0.72, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = 'rgba(148, 163, 184, 0.25)';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(obs.x, obs.y, obs.r - 2, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Outer arena border stone wall
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 110;
    ctx.strokeRect(0, 0, MAP_SIZE, MAP_SIZE);

    ctx.restore();
  }

  public ingestSnapshot(snapshot: MatchSnapshot, myPlayerId: string): void {
    const me = snapshot.heroes.find((h) => h.id === myPlayerId);

    for (const fx of snapshot.effects) {
      this.effects.push({ ...fx, age: 0 });
      this.spawnParticlesForEffect(fx);

      if (me) {
        const d = Math.hypot(fx.x - me.x, fx.y - me.y);
        if (d < 680) {
          if (fx.kind === 'turret_boom' || fx.kind === 'meteor' || fx.kind === 'slam' || fx.kind === 'vortex' || fx.kind === 'beam') {
            this.shakeMag = Math.max(this.shakeMag, fx.kind === 'turret_boom' ? 14 : 9);
            soundEngine.playSkill(true);
          } else if (fx.kind === 'levelup') {
            if (d < 90) soundEngine.playLevelUp();
          } else if (fx.kind === 'hit' && d < 280) {
            soundEngine.playHit();
          }
        }
      }
    }

    for (const dn of snapshot.damageNumbers) {
      this.floatingTexts.push({ ...dn, age: 0, vy: -46 });
      if (dn.kind === 'gold' && me && Math.hypot(dn.x - me.x, dn.y - me.y) < 420) {
        soundEngine.playGold();
      }
    }

    // Turret lock warning sound
    if (me && me.alive) {
      const targetedByEnemyTurret = snapshot.turrets.some(
        (t) => t.alive && t.team !== me.team && t.targetId === me.id,
      );
      if (targetedByEnemyTurret && this.time - this.lastTurretWarningAt > 0.75) {
        this.lastTurretWarningAt = this.time;
        soundEngine.playTurretWarning();
      }
    }
  }

  private spawnParticlesForEffect(fx: EffectEvent): void {
    if (this.particles.length > 260) return;
    const count = fx.kind === 'turret_boom' ? 24 : fx.kind === 'hit' ? 6 : 12;
    for (let i = 0; i < count; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = 70 + Math.random() * (fx.kind === 'turret_boom' ? 260 : 150);
      this.particles.push({
        x: fx.x,
        y: fx.y,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd,
        r: 2.5 + Math.random() * 4,
        color: fx.color,
        life: 0,
        maxLife: 0.25 + Math.random() * 0.35,
      });
    }
  }

  public render(
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
    dt: number,
    snapshot: MatchSnapshot | null,
    myPlayerId: string,
    aimPreview: SkillAimPreview | null,
    scoutPos: { x: number; y: number } | null,
  ): void {
    this.time += dt;
    this.shakeMag = Math.max(0, this.shakeMag - dt * 34);

    if (!snapshot) {
      ctx.fillStyle = '#090d16';
      ctx.fillRect(0, 0, width, height);
      return;
    }

    const me = snapshot.heroes.find((h) => h.id === myPlayerId) ?? snapshot.heroes[0];
    const myTeam: Team = me?.team ?? 'blue';

    // Interpolate entity positions smoothly at 60fps
    const lerpRate = Math.min(1, dt * 15);
    const activeHeroIds = new Set<string>();
    for (const h of snapshot.heroes) {
      activeHeroIds.add(h.id);
      const prev = this.heroPos.get(h.id);
      if (!prev || Math.hypot(h.x - prev.x, h.y - prev.y) > 360) {
        this.heroPos.set(h.id, { x: h.x, y: h.y, facing: h.facing });
      } else {
        prev.x += (h.x - prev.x) * lerpRate;
        prev.y += (h.y - prev.y) * lerpRate;
        prev.facing = h.facing;
      }
    }

    const activeMinionIds = new Set<string>();
    for (const m of snapshot.minions) {
      activeMinionIds.add(m.id);
      const prev = this.minionPos.get(m.id);
      if (!prev) this.minionPos.set(m.id, { x: m.x, y: m.y, facing: m.facing });
      else {
        prev.x += (m.x - prev.x) * lerpRate;
        prev.y += (m.y - prev.y) * lerpRate;
        prev.facing = m.facing;
      }
    }
    for (const id of this.minionPos.keys()) {
      if (!activeMinionIds.has(id)) this.minionPos.delete(id);
    }

    for (const c of snapshot.creeps) {
      const prev = this.creepPos.get(c.id);
      if (!prev || !c.alive) this.creepPos.set(c.id, { x: c.x, y: c.y, facing: 0 });
      else {
        prev.x += (c.x - prev.x) * lerpRate;
        prev.y += (c.y - prev.y) * lerpRate;
      }
    }

    const activeProjIds = new Set<string>();
    for (const p of snapshot.projectiles) {
      activeProjIds.add(p.id);
      const prev = this.projPos.get(p.id);
      if (!prev) this.projPos.set(p.id, { x: p.x, y: p.y });
      else {
        prev.x += (p.x - prev.x) * Math.min(1, dt * 22);
        prev.y += (p.y - prev.y) * Math.min(1, dt * 22);
      }
    }
    for (const id of this.projPos.keys()) {
      if (!activeProjIds.has(id)) this.projPos.delete(id);
    }

    // Camera follow (or minimap scouting)
    const meInterp = me ? this.heroPos.get(me.id) : null;
    const camTargetX = scoutPos ? scoutPos.x : meInterp ? meInterp.x : MAP_SIZE / 2;
    const camTargetY = scoutPos ? scoutPos.y : meInterp ? meInterp.y : MAP_SIZE / 2;
    if (!this.cameraInitialized) {
      this.cameraX = camTargetX;
      this.cameraY = camTargetY;
      this.cameraInitialized = true;
    } else {
      const camLerp = Math.min(1, dt * (scoutPos ? 16 : 9.5));
      this.cameraX += (camTargetX - this.cameraX) * camLerp;
      this.cameraY += (camTargetY - this.cameraY) * camLerp;
    }

    // Responsive zoom so mobile & desktop see a great MOBA viewport!
    const zoom = Math.max(0.76, Math.min(1.12, Math.min(width / 1080, height / 640)));
    const shakeX = this.shakeMag > 0.2 ? (Math.random() - 0.5) * this.shakeMag : 0;
    const shakeY = this.shakeMag > 0.2 ? (Math.random() - 0.5) * this.shakeMag : 0;

    ctx.save();
    ctx.fillStyle = '#090d16';
    ctx.fillRect(0, 0, width, height);

    ctx.translate(width / 2 + shakeX, height / 2 + shakeY);
    ctx.scale(zoom, zoom);
    ctx.translate(-this.cameraX, -this.cameraY);

    // 1. Cached terrain map
    ctx.drawImage(this.terrainCanvas, 0, 0, MAP_SIZE, MAP_SIZE);

    // Animated river ripples
    this.drawRiverShimmer(ctx);

    // 2. Stealth Grass Bushes
    this.drawBrushes(ctx, meInterp?.x ?? -9999, meInterp?.y ?? -9999);

    // 3. Turret Range & Danger Warning Rings
    this.drawTurretIndicators(ctx, snapshot, me, meInterp);

    // 4. Skillshot Aiming Preview (under heroes for crystal-clear readability)
    if (aimPreview && me && me.alive && meInterp) {
      this.drawSkillAimPreview(ctx, meInterp.x, meInterp.y, aimPreview);
    }

    // 5. Jungle Creeps
    this.drawCreeps(ctx, snapshot);

    // 6. Minions
    this.drawMinions(ctx, snapshot);

    // 7. Turrets & Base Crystals
    this.drawTurrets(ctx, snapshot);

    // 8. Heroes
    for (const h of snapshot.heroes) {
      if (!h.alive) continue;
      // Brush stealth rule: hide enemy in brush unless close to an ally
      if (h.team !== myTeam && h.inBrush) {
        const revealed = snapshot.heroes.some(
          (ally) => ally.alive && ally.team === myTeam && Math.hypot(ally.x - h.x, ally.y - h.y) < 190,
        );
        if (!revealed) continue;
      }
      const pos = this.heroPos.get(h.id) ?? { x: h.x, y: h.y, facing: h.facing };
      this.drawHero(ctx, h, pos, h.id === myPlayerId, myTeam);
    }

    // 9. Projectiles
    this.drawProjectiles(ctx, snapshot);

    // 10. Visual Effects
    this.updateAndDrawEffects(ctx, dt);

    // 11. Particles
    this.updateAndDrawParticles(ctx, dt);

    // 12. Floating Damage & Gold Numbers
    this.updateAndDrawFloatingTexts(ctx, dt);

    ctx.restore();
  }

  private drawRiverShimmer(ctx: CanvasRenderingContext2D): void {
    ctx.save();
    ctx.strokeStyle = 'rgba(165, 243, 252, 0.22)';
    ctx.lineWidth = 4;
    const offset = (this.time * 28) % 120;
    for (let i = 360; i < MAP_SIZE - 360; i += 140) {
      const x = i + offset * 0.4;
      const y = i + offset * 0.4;
      ctx.beginPath();
      ctx.moveTo(x - 28, y + 18);
      ctx.quadraticCurveTo(x, y, x + 28, y - 18);
      ctx.stroke();
    }
    ctx.restore();
  }

  private drawBrushes(ctx: CanvasRenderingContext2D, meX: number, meY: number): void {
    const sway = Math.sin(this.time * 2.4) * 3;
    for (const b of MAP_BRUSHES) {
      const distToMe = Math.hypot(meX - b.x, meY - b.y);
      ctx.save();
      ctx.translate(b.x, b.y);
      ctx.rotate(b.angle);
      ctx.globalAlpha = distToMe < Math.max(b.rx, b.ry) + 20 ? 0.55 : 0.92;

      // Shadow
      ctx.fillStyle = 'rgba(7, 22, 16, 0.45)';
      ctx.beginPath();
      ctx.ellipse(4, 6, b.rx, b.ry, 0, 0, Math.PI * 2);
      ctx.fill();

      // Deep foliage cluster
      ctx.fillStyle = '#14532d';
      ctx.beginPath();
      ctx.ellipse(0, 0, b.rx, b.ry, 0, 0, Math.PI * 2);
      ctx.fill();

      // Swaying grass blades
      ctx.fillStyle = '#16a34a';
      for (let i = -3; i <= 3; i++) {
        const gx = (i / 3.5) * b.rx * 0.72;
        ctx.beginPath();
        ctx.ellipse(gx + sway, -3, b.rx * 0.24, b.ry * 0.55, 0, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
  }

  private drawTurretIndicators(
    ctx: CanvasRenderingContext2D,
    snapshot: MatchSnapshot,
    me: HeroState | undefined,
    mePos: InterpPos | null | undefined,
  ): void {
    if (!me || !me.alive || !mePos) return;
    for (const t of snapshot.turrets) {
      if (!t.alive || t.team === me.team) continue;
      const d = Math.hypot(t.x - mePos.x, t.y - mePos.y);
      if (d > t.range + 190) continue;

      const isTargetingMe = t.targetId === me.id;
      ctx.save();
      ctx.beginPath();
      ctx.arc(t.x, t.y, t.range, 0, Math.PI * 2);
      ctx.strokeStyle = isTargetingMe
        ? 'rgba(239, 68, 68, 0.85)'
        : d < t.range + 60
          ? 'rgba(251, 191, 36, 0.55)'
          : 'rgba(148, 163, 184, 0.28)';
      ctx.lineWidth = isTargetingMe ? 4 : 2;
      ctx.setLineDash(isTargetingMe ? [] : [12, 10]);
      ctx.stroke();

      if (isTargetingMe) {
        ctx.fillStyle = 'rgba(239, 68, 68, 0.1)';
        ctx.fill();
        // Danger targeting laser line
        ctx.beginPath();
        ctx.moveTo(t.x, t.y - 26);
        ctx.lineTo(mePos.x, mePos.y);
        ctx.strokeStyle = 'rgba(248, 113, 113, 0.78)';
        ctx.lineWidth = 3;
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  private drawSkillAimPreview(ctx: CanvasRenderingContext2D, hx: number, hy: number, aim: SkillAimPreview): void {
    const { skill, angle, distRatio, canceling } = aim;
    const stroke = canceling ? 'rgba(239, 68, 68, 0.88)' : 'rgba(56, 189, 248, 0.9)';
    const fill = canceling ? 'rgba(239, 68, 68, 0.22)' : 'rgba(56, 189, 248, 0.18)';

    ctx.save();
    // Outer max range circle
    ctx.beginPath();
    ctx.arc(hx, hy, skill.range, 0, Math.PI * 2);
    ctx.strokeStyle = canceling ? 'rgba(239, 68, 68, 0.45)' : 'rgba(125, 211, 252, 0.35)';
    ctx.lineWidth = 2;
    ctx.stroke();

    if (skill.aimType === 'self') {
      ctx.beginPath();
      ctx.arc(hx, hy, skill.radius, 0, Math.PI * 2);
      ctx.fillStyle = fill;
      ctx.fill();
      ctx.strokeStyle = stroke;
      ctx.lineWidth = 3;
      ctx.stroke();
    } else if (skill.aimType === 'aoe') {
      const tx = hx + Math.cos(angle) * skill.range * distRatio;
      const ty = hy + Math.sin(angle) * skill.range * distRatio;
      ctx.beginPath();
      ctx.arc(tx, ty, skill.radius, 0, Math.PI * 2);
      ctx.fillStyle = fill;
      ctx.fill();
      ctx.strokeStyle = stroke;
      ctx.lineWidth = 3;
      ctx.stroke();
    } else if (skill.aimType === 'cone') {
      ctx.beginPath();
      ctx.moveTo(hx, hy);
      ctx.arc(hx, hy, skill.range, angle - 0.34, angle + 0.34);
      ctx.closePath();
      ctx.fillStyle = fill;
      ctx.fill();
      ctx.strokeStyle = stroke;
      ctx.lineWidth = 3;
      ctx.stroke();
    } else {
      // line or dash directional corridor
      ctx.translate(hx, hy);
      ctx.rotate(angle);
      const len = skill.aimType === 'dash' ? skill.range * Math.max(0.55, distRatio) : skill.range;
      const w = Math.max(28, Math.min(72, skill.radius * 0.9));
      ctx.fillStyle = fill;
      ctx.strokeStyle = stroke;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(0, -w * 0.5);
      ctx.lineTo(len - 22, -w * 0.5);
      ctx.lineTo(len, 0);
      ctx.lineTo(len - 22, w * 0.5);
      ctx.lineTo(0, w * 0.5);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
    ctx.restore();
  }

  private drawTurrets(ctx: CanvasRenderingContext2D, snapshot: MatchSnapshot): void {
    for (const t of snapshot.turrets) {
      if (!t.alive) {
        // Ruined rubble pedestal
        ctx.save();
        ctx.fillStyle = 'rgba(15, 23, 42, 0.55)';
        ctx.beginPath();
        ctx.arc(t.x, t.y, t.tier === 3 ? 44 : 28, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
        continue;
      }

      const isNexus = t.tier === 3;
      const r = isNexus ? 52 : 34;
      const teamColor = t.team === 'blue' ? '#38bdf8' : '#ef4444';
      const glowColor = t.team === 'blue' ? 'rgba(56, 189, 248, 0.38)' : 'rgba(239, 68, 68, 0.38)';

      ctx.save();
      // Drop shadow
      ctx.fillStyle = 'rgba(0, 0, 0, 0.45)';
      ctx.beginPath();
      ctx.ellipse(t.x + 8, t.y + 12, r * 1.08, r * 0.85, 0, 0, Math.PI * 2);
      ctx.fill();

      // Stone octagon base
      ctx.fillStyle = t.hitFlash > 0.1 ? '#f8fafc' : '#334155';
      ctx.strokeStyle = teamColor;
      ctx.lineWidth = isNexus ? 4 : 3;
      ctx.beginPath();
      ctx.arc(t.x, t.y, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Tower spire body (2.5D vertical lift)
      ctx.fillStyle = '#1e293b';
      ctx.beginPath();
      ctx.arc(t.x, t.y - 12, r * 0.68, 0, Math.PI * 2);
      ctx.fill();

      // Pulsing crystal core
      const pulse = 1 + Math.sin(this.time * 4 + t.x) * 0.1;
      ctx.fillStyle = glowColor;
      ctx.beginPath();
      ctx.arc(t.x, t.y - 20, r * 0.52 * pulse, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = teamColor;
      ctx.beginPath();
      ctx.moveTo(t.x, t.y - 20 - (isNexus ? 26 : 18));
      ctx.lineTo(t.x + (isNexus ? 18 : 12), t.y - 20);
      ctx.lineTo(t.x, t.y - 20 + (isNexus ? 20 : 13));
      ctx.lineTo(t.x - (isNexus ? 18 : 12), t.y - 20);
      ctx.closePath();
      ctx.fill();

      // Orbiting Nexus ring
      if (isNexus) {
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.55)';
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.ellipse(t.x, t.y - 20, 40, 16, this.time * 0.8, 0, Math.PI * 2);
        ctx.stroke();
      }

      // Health bar
      const bw = isNexus ? 104 : 74;
      const bh = isNexus ? 10 : 7;
      const bx = t.x - bw / 2;
      const by = t.y - r - 24;
      ctx.fillStyle = 'rgba(9, 13, 22, 0.85)';
      ctx.fillRect(bx - 1, by - 1, bw + 2, bh + 2);
      ctx.fillStyle = teamColor;
      ctx.fillRect(bx, by, bw * Math.max(0, t.hp / t.maxHp), bh);

      ctx.restore();
    }
  }

  private drawCreeps(ctx: CanvasRenderingContext2D, snapshot: MatchSnapshot): void {
    for (const c of snapshot.creeps) {
      if (!c.alive) continue;
      const pos = this.creepPos.get(c.id) ?? { x: c.x, y: c.y, facing: 0 };
      const isLord = c.kind === 'lord';
      const r = isLord ? 34 : 22;
      const bodyColor =
        c.kind === 'lord' ? '#eab308' : c.kind === 'blue_buff' ? '#0ea5e9' : '#f97316';

      ctx.save();
      // Shadow
      ctx.fillStyle = 'rgba(0,0,0,0.42)';
      ctx.beginPath();
      ctx.ellipse(pos.x, pos.y + 8, r, r * 0.72, 0, 0, Math.PI * 2);
      ctx.fill();

      // Glowing aura
      ctx.fillStyle = c.hitFlash > 0.1 ? '#ffffff' : bodyColor;
      ctx.beginPath();
      ctx.arc(pos.x, pos.y - 4, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 3;
      ctx.stroke();

      // Inner rune crest
      ctx.fillStyle = '#0f172a';
      ctx.beginPath();
      ctx.arc(pos.x, pos.y - 4, r * 0.45, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#fef08a';
      ctx.beginPath();
      ctx.arc(pos.x, pos.y - 4, r * 0.22, 0, Math.PI * 2);
      ctx.fill();

      // HP Bar
      const bw = isLord ? 86 : 56;
      const bx = pos.x - bw / 2;
      const by = pos.y - r - 18;
      ctx.fillStyle = 'rgba(9, 13, 22, 0.82)';
      ctx.fillRect(bx - 1, by - 1, bw + 2, 7);
      ctx.fillStyle = bodyColor;
      ctx.fillRect(bx, by, bw * Math.max(0, c.hp / c.maxHp), 5);
      ctx.restore();
    }
  }

  private drawMinions(ctx: CanvasRenderingContext2D, snapshot: MatchSnapshot): void {
    for (const m of snapshot.minions) {
      const pos = this.minionPos.get(m.id) ?? { x: m.x, y: m.y, facing: m.facing };
      const r = m.kind === 'melee' ? 14 : 12;
      const color = m.team === 'blue' ? '#3b82f6' : '#ef4444';

      ctx.save();
      ctx.fillStyle = 'rgba(0,0,0,0.38)';
      ctx.beginPath();
      ctx.ellipse(pos.x, pos.y + 5, r, r * 0.7, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = m.hitFlash > 0.1 ? '#ffffff' : color;
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 2;
      ctx.beginPath();
      if (m.kind === 'ranged') {
        // Diamond mage minion
        ctx.moveTo(pos.x, pos.y - r - 2);
        ctx.lineTo(pos.x + r, pos.y);
        ctx.lineTo(pos.x, pos.y + r);
        ctx.lineTo(pos.x - r, pos.y);
        ctx.closePath();
      } else {
        ctx.arc(pos.x, pos.y, r, 0, Math.PI * 2);
      }
      ctx.fill();
      ctx.stroke();

      // Tiny HP bar
      const bw = 30;
      ctx.fillStyle = 'rgba(9, 13, 22, 0.78)';
      ctx.fillRect(pos.x - bw / 2, pos.y - r - 10, bw, 4);
      ctx.fillStyle = m.team === 'blue' ? '#60a5fa' : '#f87171';
      ctx.fillRect(pos.x - bw / 2, pos.y - r - 10, bw * Math.max(0, m.hp / m.maxHp), 4);
      ctx.restore();
    }
  }

  private drawHero(
    ctx: CanvasRenderingContext2D,
    h: HeroState,
    pos: InterpPos,
    isMe: boolean,
    myTeam: Team,
  ): void {
    const def = HEROES[h.heroId];
    const r = 25;
    const isAlly = h.team === myTeam;
    const teamRing = isMe ? '#fbbf24' : isAlly ? '#38bdf8' : '#ef4444';

    ctx.save();
    if (h.inBrush && isAlly) {
      ctx.globalAlpha = 0.72;
    }

    // Recall channeling magic circle
    if (h.recalling) {
      ctx.save();
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(pos.x, pos.y, 44, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * h.recallProgress);
      ctx.stroke();
      ctx.fillStyle = 'rgba(56, 189, 248, 0.16)';
      ctx.beginPath();
      ctx.arc(pos.x, pos.y, 38, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Ultimate / Lord buff golden aura
    if (h.buffTimer > 0) {
      ctx.strokeStyle = 'rgba(251, 191, 36, 0.65)';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(pos.x, pos.y, r + 9 + Math.sin(this.time * 8) * 2, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Ground drop shadow
    ctx.fillStyle = 'rgba(0, 0, 0, 0.45)';
    ctx.beginPath();
    ctx.ellipse(pos.x, pos.y + 10, r * 1.08, r * 0.72, 0, 0, Math.PI * 2);
    ctx.fill();

    // Facing arrow indicator under feet
    ctx.save();
    ctx.translate(pos.x, pos.y);
    ctx.rotate(pos.facing);
    ctx.fillStyle = teamRing;
    ctx.beginPath();
    ctx.moveTo(r + 12, 0);
    ctx.lineTo(r + 2, -7);
    ctx.lineTo(r + 2, 7);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    // Outer team medallion ring
    ctx.beginPath();
    ctx.arc(pos.x, pos.y, r + 3, 0, Math.PI * 2);
    ctx.fillStyle = h.hitFlash > 0.15 ? '#ffffff' : teamRing;
    ctx.fill();

    // Portrait medallion clipped inside circle
    const portrait = getHeroPortraitImage(h.heroId);
    ctx.save();
    ctx.beginPath();
    ctx.arc(pos.x, pos.y, r, 0, Math.PI * 2);
    ctx.clip();
    if (portrait) {
      // Slight crop scale to frame portrait faces crisply
      const scale = h.heroId === 'bram' ? 1.24 : 1.12;
      const drawSize = r * 2 * scale;
      ctx.drawImage(portrait, pos.x - drawSize / 2, pos.y - drawSize * 0.44, drawSize, drawSize);
    } else {
      ctx.fillStyle = def.accentColor;
      ctx.fillRect(pos.x - r, pos.y - r, r * 2, r * 2);
    }
    if (h.hitFlash > 0.15) {
      ctx.fillStyle = `rgba(255, 255, 255, ${h.hitFlash * 0.55})`;
      ctx.fillRect(pos.x - r, pos.y - r, r * 2, r * 2);
    }
    ctx.restore();

    // Shield energy shell
    if (h.shield > 0) {
      ctx.strokeStyle = '#fcd34d';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(pos.x, pos.y, r + 6, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Stun indicator
    if (h.stunTimer > 0) {
      ctx.fillStyle = '#facc15';
      for (let i = 0; i < 3; i++) {
        const a = this.time * 7 + (i * Math.PI * 2) / 3;
        ctx.beginPath();
        ctx.arc(pos.x + Math.cos(a) * 18, pos.y - r - 6 + Math.sin(a) * 5, 3.5, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Overhead MLBB Health / Mana / Level nameplate
    const bw = 74;
    const bx = pos.x - bw / 2;
    const by = pos.y - r - 22;

    // Name
    ctx.font = '600 11px Outfit, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(0,0,0,0.75)';
    ctx.fillText(h.name, pos.x + 1, by - 4);
    ctx.fillStyle = isMe ? '#fde68a' : '#f1f5f9';
    ctx.fillText(h.name, pos.x, by - 5);

    // Level badge circle on left of HP bar
    ctx.fillStyle = '#0f172a';
    ctx.strokeStyle = teamRing;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(bx - 9, by + 5, 10, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.font = '700 10px "JetBrains Mono", monospace';
    ctx.fillStyle = '#f8fafc';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(h.level), bx - 9, by + 5.5);
    ctx.textBaseline = 'alphabetic';

    // HP bar background
    ctx.fillStyle = 'rgba(9, 13, 22, 0.88)';
    ctx.fillRect(bx - 1, by - 1, bw + 2, 13);

    // HP fill
    const hpRatio = Math.max(0, h.hp / h.maxHp);
    ctx.fillStyle = isMe ? '#22c55e' : isAlly ? '#38bdf8' : '#ef4444';
    ctx.fillRect(bx, by, bw * hpRatio, 7);

    // Shield overlay on HP bar
    if (h.shield > 0) {
      const shW = Math.min(bw, (h.shield / h.maxHp) * bw);
      ctx.fillStyle = '#f8fafc';
      ctx.fillRect(bx + Math.max(0, bw * hpRatio - shW), by, shW, 7);
    }

    // Mana bar
    const manaRatio = Math.max(0, h.mana / h.maxMana);
    ctx.fillStyle = '#3b82f6';
    ctx.fillRect(bx, by + 8, bw * manaRatio, 3);

    ctx.restore();
  }

  private drawProjectiles(ctx: CanvasRenderingContext2D, snapshot: MatchSnapshot): void {
    for (const p of snapshot.projectiles) {
      const pos = this.projPos.get(p.id) ?? { x: p.x, y: p.y };
      const ang = Math.atan2(p.vy, p.vx);

      ctx.save();
      ctx.translate(pos.x, pos.y);
      ctx.rotate(ang);

      if (p.kind === 'arrow' || p.kind === 'pierce' || p.kind === 'dagger') {
        const len = p.kind === 'pierce' ? 38 : 22;
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.moveTo(len * 0.6, 0);
        ctx.lineTo(-len * 0.5, -p.radius * 0.55);
        ctx.lineTo(-len * 0.3, 0);
        ctx.lineTo(-len * 0.5, p.radius * 0.55);
        ctx.closePath();
        ctx.fill();
      } else if (p.kind === 'fissure') {
        ctx.fillStyle = 'rgba(245, 158, 11, 0.85)';
        ctx.beginPath();
        ctx.arc(0, 0, p.radius, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#fef3c7';
        ctx.lineWidth = 3;
        ctx.stroke();
      } else {
        // Glowing orb / turret blast / fireball
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(0, 0, p.radius, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(0, 0, p.radius * 0.48, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
  }

  private updateAndDrawEffects(ctx: CanvasRenderingContext2D, dt: number): void {
    for (let i = this.effects.length - 1; i >= 0; i--) {
      const fx = this.effects[i];
      fx.age += dt;
      const t = fx.age / Math.max(0.05, fx.duration);
      if (t >= 1) {
        this.effects.splice(i, 1);
        continue;
      }
      const alpha = 1 - t;

      ctx.save();
      ctx.globalAlpha = alpha;

      if (fx.kind === 'beam' && fx.x2 !== undefined && fx.y2 !== undefined) {
        ctx.lineCap = 'round';
        ctx.strokeStyle = fx.color;
        ctx.lineWidth = fx.radius * (1.2 - t * 0.5);
        ctx.beginPath();
        ctx.moveTo(fx.x, fx.y);
        ctx.lineTo(fx.x2, fx.y2);
        ctx.stroke();
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = fx.radius * 0.45 * (1 - t * 0.4);
        ctx.stroke();
      } else if (fx.kind === 'blink' && fx.x2 !== undefined && fx.y2 !== undefined) {
        ctx.strokeStyle = fx.color;
        ctx.lineWidth = 10 * alpha;
        ctx.beginPath();
        ctx.moveTo(fx.x, fx.y);
        ctx.lineTo(fx.x2, fx.y2);
        ctx.stroke();
      } else if (fx.kind === 'slash') {
        if (fx.x2 !== undefined && fx.y2 !== undefined) {
          ctx.strokeStyle = fx.color;
          ctx.lineWidth = 22 * alpha;
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.moveTo(fx.x, fx.y);
          ctx.lineTo(fx.x2, fx.y2);
          ctx.stroke();
        } else {
          ctx.translate(fx.x, fx.y);
          ctx.rotate(fx.angle ?? 0);
          ctx.strokeStyle = fx.color;
          ctx.lineWidth = 7 * alpha;
          ctx.beginPath();
          ctx.arc(0, 0, fx.radius * (0.6 + t * 0.4), -1.1, 1.1);
          ctx.stroke();
        }
      } else if (fx.kind === 'whirl' || fx.kind === 'eclipse') {
        ctx.strokeStyle = fx.color;
        ctx.lineWidth = 9 * alpha;
        ctx.beginPath();
        ctx.arc(fx.x, fx.y, fx.radius * (0.35 + t * 0.7), t * 5, t * 5 + Math.PI * 1.4);
        ctx.stroke();
        ctx.fillStyle = fx.color;
        ctx.globalAlpha = alpha * 0.22;
        ctx.beginPath();
        ctx.arc(fx.x, fx.y, fx.radius * (0.5 + t * 0.5), 0, Math.PI * 2);
        ctx.fill();
      } else if (fx.kind === 'vortex') {
        ctx.strokeStyle = fx.color;
        ctx.lineWidth = 8 * alpha;
        ctx.beginPath();
        ctx.arc(fx.x, fx.y, fx.radius * (1 - t * 0.65), 0, Math.PI * 2);
        ctx.stroke();
      } else {
        // nova, meteor, slam, turret_boom, levelup, recall, heal, hit
        const r = fx.radius * (0.3 + t * 0.78);
        ctx.fillStyle = fx.color;
        ctx.globalAlpha = alpha * 0.34;
        ctx.beginPath();
        ctx.arc(fx.x, fx.y, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.globalAlpha = alpha;
        ctx.strokeStyle = fx.color;
        ctx.lineWidth = 4;
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  private updateAndDrawParticles(ctx: CanvasRenderingContext2D, dt: number): void {
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life += dt;
      if (p.life >= p.maxLife) {
        this.particles.splice(i, 1);
        continue;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vx *= 0.92;
      p.vy *= 0.92;
      ctx.save();
      ctx.globalAlpha = 1 - p.life / p.maxLife;
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  private updateAndDrawFloatingTexts(ctx: CanvasRenderingContext2D, dt: number): void {
    for (let i = this.floatingTexts.length - 1; i >= 0; i--) {
      const ft = this.floatingTexts[i];
      ft.age += dt;
      if (ft.age > 0.78) {
        this.floatingTexts.splice(i, 1);
        continue;
      }
      ft.y += ft.vy * dt;
      const alpha = 1 - ft.age / 0.78;
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.textAlign = 'center';
      ctx.font = ft.kind === 'crit' ? '800 18px "JetBrains Mono", monospace' : '700 14px "JetBrains Mono", monospace';
      const label =
        ft.kind === 'gold'
          ? `+${ft.amount}g`
          : ft.kind === 'heal'
            ? `+${ft.amount}`
            : ft.kind === 'crit'
              ? `${ft.amount}!`
              : `${ft.amount}`;
      const fill =
        ft.kind === 'gold'
          ? '#facc15'
          : ft.kind === 'heal'
            ? '#34d399'
            : ft.kind === 'crit'
              ? '#fb923c'
              : ft.kind === 'magic'
                ? '#c084fc'
                : '#f8fafc';
      ctx.fillStyle = 'rgba(0, 0, 0, 0.78)';
      ctx.fillText(label, ft.x + 1, ft.y + 1);
      ctx.fillStyle = fill;
      ctx.fillText(label, ft.x, ft.y);
      ctx.restore();
    }
  }
}

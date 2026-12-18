import {
  BLUE_FOUNTAIN,
  HEROES,
  HERO_LIST,
  ITEMS,
  JUNGLE_CAMPS,
  LANE_WAYPOINTS,
  MAP_BRUSHES,
  MAP_OBSTACLES,
  MAP_SIZE,
  RED_FOUNTAIN,
  TURRET_BLUEPRINTS,
} from '../shared/heroes.ts';
import type {
  AnnouncerEvent,
  DamageNumberEvent,
  EffectEvent,
  HeroId,
  HeroState,
  JungleCreepState,
  LobbyPlayer,
  MatchSnapshot,
  MinionState,
  ProjectileState,
  Team,
  TurretState,
} from '../shared/mobaTypes.ts';

interface InternalInput {
  dx: number;
  dy: number;
  attackQueued: boolean;
  attackMode: 'auto' | 'minion' | 'turret';
}

interface InternalHero extends HeroState {
  input: InternalInput;
  assignedLane: 'top' | 'mid' | 'bot';
  lastHitBy: Map<string, number>; // attackerId -> timestamp
  lastDamagedEnemyHeroAt: number;
  baseAdBonus: number;
  bonusHp: number;
  bonusSpeed: number;
  bonusCdr: number;
  bonusLifesteal: number;
  bonusArmor: number;
  bonusAttackSpeed: number;
  botSkillTimer: number;
}

interface InternalMinion extends MinionState {
  waypointIdx: number;
  attackCd: number;
}

interface InternalProjectile extends ProjectileState {
  ownerId: string;
  damage: number;
  damageKind: 'phys' | 'magic';
  maxDist: number;
  traveled: number;
  pierce: boolean;
  hitIds: Set<string>;
  slowDur: number;
  stunDur: number;
  explodeRadius: number;
  speedBoostOwner?: boolean;
  homingTargetId?: string;
}

interface InternalCreep extends JungleCreepState {
  attackCd: number;
  aggroId: string | null;
}

interface InternalTurret extends TurretState {
  attackCd: number;
}

const BOT_NAMES = [
  'Auron',
  'Sera',
  'Kira',
  'Thane',
  'Nyx',
  'Orin',
  'Vael',
  'Zara',
  'Dax',
  'Lina',
];

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function dist(ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax;
  const dy = by - ay;
  return Math.sqrt(dx * dx + dy * dy);
}

function distSq(ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax;
  const dy = by - ay;
  return dx * dx + dy * dy;
}

function isPointInBrush(x: number, y: number): boolean {
  for (const b of MAP_BRUSHES) {
    const cos = Math.cos(-b.angle);
    const sin = Math.sin(-b.angle);
    const dx = x - b.x;
    const dy = y - b.y;
    const lx = dx * cos - dy * sin;
    const ly = dx * sin + dy * cos;
    if ((lx * lx) / (b.rx * b.rx) + (ly * ly) / (b.ry * b.ry) <= 1) {
      return true;
    }
  }
  return false;
}

function resolveWorldPos(x: number, y: number, radius: number): { x: number; y: number } {
  let rx = clamp(x, 70 + radius, MAP_SIZE - 70 - radius);
  let ry = clamp(y, 70 + radius, MAP_SIZE - 70 - radius);
  for (const obs of MAP_OBSTACLES) {
    const dx = rx - obs.x;
    const dy = ry - obs.y;
    const minDist = obs.r + radius;
    const d2 = dx * dx + dy * dy;
    if (d2 < minDist * minDist) {
      const d = Math.sqrt(d2) || 0.001;
      rx = obs.x + (dx / d) * minDist;
      ry = obs.y + (dy / d) * minDist;
    }
  }
  return { x: rx, y: ry };
}

export class MobaMatch {
  public tick = 0;
  public matchTime = 0;
  public phase: 'playing' | 'ended' = 'playing';
  public winner: Team | null = null;
  public blueKills = 0;
  public redKills = 0;
  public firstBloodDone = false;

  private heroes: Map<string, InternalHero> = new Map();
  private turrets: InternalTurret[] = [];
  private minions: InternalMinion[] = [];
  private creeps: InternalCreep[] = [];
  private projectiles: InternalProjectile[] = [];
  private pendingEffects: EffectEvent[] = [];
  private pendingDamageNumbers: DamageNumberEvent[] = [];
  private pendingAnnouncements: AnnouncerEvent[] = [];

  private nextEntityId = 1;
  private nextWaveTime = 3;
  private passiveGoldAccum = 0;

  constructor(lobbyPlayers: LobbyPlayer[], teamSize: 3 | 5) {
    this.initTurrets();
    this.initCreeps();
    this.initHeroes(lobbyPlayers, teamSize);
  }

  private uid(prefix: string): string {
    return `${prefix}_${this.nextEntityId++}`;
  }

  private initTurrets(): void {
    this.turrets = TURRET_BLUEPRINTS.map((bp) => ({
      ...bp,
      hp: bp.maxHp,
      alive: true,
      targetId: null,
      hitFlash: 0,
      attackCd: 0,
    }));
  }

  private initCreeps(): void {
    this.creeps = JUNGLE_CAMPS.map((c) => ({
      id: c.id,
      kind: c.kind,
      name: c.name,
      x: c.x,
      y: c.y,
      homeX: c.x,
      homeY: c.y,
      hp: c.maxHp,
      maxHp: c.maxHp,
      alive: true,
      respawnTimer: 0,
      hitFlash: 0,
      attackCd: 0,
      aggroId: null,
    }));
  }

  private initHeroes(lobbyPlayers: LobbyPlayer[], teamSize: 3 | 5): void {
    const lanes: Array<'top' | 'mid' | 'bot'> = ['mid', 'top', 'bot', 'top', 'bot'];
    const bluePlayers = lobbyPlayers.filter((p) => p.team === 'blue');
    const redPlayers = lobbyPlayers.filter((p) => p.team === 'red');

    const allHeroIds: HeroId[] = HERO_LIST.map((h) => h.id);
    let botIdx = 0;

    const fillTeam = (team: Team, list: LobbyPlayer[]) => {
      const usedHeroes = new Set<HeroId>(list.map((p) => p.heroId));
      const fullList: LobbyPlayer[] = [...list];
      while (fullList.length < teamSize) {
        const available = allHeroIds.filter((id) => !usedHeroes.has(id));
        const picked = available[0] ?? allHeroIds[fullList.length % allHeroIds.length];
        usedHeroes.add(picked);
        fullList.push({
          id: `bot_${team}_${fullList.length + 1}`,
          name: `${BOT_NAMES[botIdx++ % BOT_NAMES.length]} [AI]`,
          team,
          heroId: picked,
          ready: true,
          isBot: true,
          isHost: false,
        });
      }

      const spawnBase = team === 'blue' ? BLUE_FOUNTAIN : RED_FOUNTAIN;
      fullList.forEach((p, idx) => {
        const def = HEROES[p.heroId];
        const angle = (idx / Math.max(1, fullList.length)) * Math.PI * 2;
        const sx = spawnBase.x + Math.cos(angle) * 68;
        const sy = spawnBase.y + Math.sin(angle) * 68;
        const hero: InternalHero = {
          id: p.id,
          name: p.name,
          team,
          heroId: p.heroId,
          isBot: p.isBot,
          x: sx,
          y: sy,
          vx: 0,
          vy: 0,
          facing: team === 'blue' ? -Math.PI / 4 : (3 * Math.PI) / 4,
          hp: def.maxHp,
          maxHp: def.maxHp,
          mana: def.maxMana,
          maxMana: def.maxMana,
          shield: 0,
          level: 1,
          xp: 0,
          xpToNext: 140,
          gold: 350,
          kills: 0,
          deaths: 0,
          assists: 0,
          alive: true,
          respawnTimer: 0,
          inBrush: false,
          recalling: false,
          recallProgress: 0,
          stunTimer: 0,
          slowTimer: 0,
          buffTimer: 0,
          regenTimer: 0,
          cd: { atk: 0, s1: 0, s2: 0, ult: 0, flicker: 0, regen: 0 },
          maxCd: {
            s1: def.skills.s1.cooldown,
            s2: def.skills.s2.cooldown,
            ult: def.skills.ult.cooldown,
            flicker: 36,
            regen: 28,
          },
          items: [],
          killStreak: 0,
          attackAnim: 0,
          hitFlash: 0,
          input: { dx: 0, dy: 0, attackQueued: false, attackMode: 'auto' },
          assignedLane: lanes[idx % lanes.length],
          lastHitBy: new Map(),
          lastDamagedEnemyHeroAt: -10,
          baseAdBonus: 0,
          bonusHp: 0,
          bonusSpeed: 0,
          bonusCdr: 0,
          bonusLifesteal: 0,
          bonusArmor: 0,
          bonusAttackSpeed: 0,
          botSkillTimer: 0.4 + Math.random() * 0.8,
        };
        this.heroes.set(hero.id, hero);
      });
    };

    fillTeam('blue', bluePlayers);
    fillTeam('red', redPlayers);
  }

  public convertPlayerToBot(playerId: string): void {
    const hero = this.heroes.get(playerId);
    if (hero) {
      hero.isBot = true;
      if (!hero.name.endsWith('[AI]')) {
        hero.name = `${hero.name} [AI]`;
      }
      hero.input.dx = 0;
      hero.input.dy = 0;
      hero.input.attackQueued = false;
    }
  }

  public setMoveInput(playerId: string, dx: number, dy: number): void {
    const hero = this.heroes.get(playerId);
    if (!hero || hero.isBot) return;
    const len = Math.sqrt(dx * dx + dy * dy);
    if (len > 1) {
      hero.input.dx = dx / len;
      hero.input.dy = dy / len;
    } else if (len < 0.08) {
      hero.input.dx = 0;
      hero.input.dy = 0;
    } else {
      hero.input.dx = dx;
      hero.input.dy = dy;
    }
    if (Math.abs(hero.input.dx) > 0.1 || Math.abs(hero.input.dy) > 0.1) {
      hero.recalling = false;
      hero.recallProgress = 0;
    }
  }

  public queueAttack(playerId: string, mode: 'auto' | 'minion' | 'turret' = 'auto'): void {
    const hero = this.heroes.get(playerId);
    if (!hero || hero.isBot || !hero.alive || hero.stunTimer > 0) return;
    hero.recalling = false;
    hero.recallProgress = 0;
    hero.input.attackMode = mode;
    if (hero.cd.atk <= 0) {
      this.performBasicAttack(hero, mode);
    } else {
      hero.input.attackQueued = true;
    }
  }

  public castSkill(
    playerId: string,
    skillKey: 's1' | 's2' | 'ult',
    angle: number,
    distRatio: number,
    autoAim?: boolean,
  ): void {
    const hero = this.heroes.get(playerId);
    if (!hero || !hero.alive || hero.stunTimer > 0) return;
    const def = HEROES[hero.heroId];
    const skill = def.skills[skillKey];
    if (hero.cd[skillKey] > 0 || hero.mana < skill.manaCost) return;

    hero.recalling = false;
    hero.recallProgress = 0;

    let finalAngle = angle;
    let finalDistRatio = clamp(distRatio, 0.2, 1);

    if (autoAim) {
      const target = this.findBestTarget(hero, Math.max(skill.range + 80, 420), 'auto');
      if (target) {
        finalAngle = Math.atan2(target.y - hero.y, target.x - hero.x);
        finalDistRatio = clamp(dist(hero.x, hero.y, target.x, target.y) / Math.max(1, skill.range), 0.25, 1);
      } else {
        finalAngle = hero.facing;
        finalDistRatio = 0.72;
      }
    }

    hero.facing = finalAngle;
    hero.mana = Math.max(0, hero.mana - skill.manaCost);
    const cdrMult = 1 - clamp(hero.bonusCdr, 0, 0.4);
    hero.cd[skillKey] = skill.cooldown * cdrMult;
    hero.maxCd[skillKey] = skill.cooldown * cdrMult;
    hero.attackAnim = 1;

    const powerScale = 1 + (hero.level - 1) * 0.11 + hero.baseAdBonus / 150;
    const skillDamage = Math.round(skill.damage * powerScale);

    // Execute bespoke hero skill behaviors
    if (hero.heroId === 'kaelen') {
      if (skillKey === 's1') {
        // Sky Pierce: dash forward + damage + slow
        const dashDist = skill.range * Math.max(0.55, finalDistRatio);
        const sx = hero.x;
        const sy = hero.y;
        const next = resolveWorldPos(hero.x + Math.cos(finalAngle) * dashDist, hero.y + Math.sin(finalAngle) * dashDist, 24);
        hero.x = next.x;
        hero.y = next.y;
        this.addEffect('slash', sx, sy, skill.radius, skill.color, 0.3, finalAngle, next.x, next.y);
        this.damageEnemiesAlongLine(hero, sx, sy, next.x, next.y, 74, skillDamage, 'phys', 1.8, 0);
      } else if (skillKey === 's2') {
        // Whirlwind Cleave: 360 AoE + 30% lifesteal
        this.addEffect('whirl', hero.x, hero.y, skill.radius, skill.color, 0.36);
        const totalDealt = this.damageEnemiesInRadius(hero, hero.x, hero.y, skill.radius, skillDamage, 'phys', 0, 0);
        if (totalDealt > 0) {
          this.healHero(hero, Math.round(totalDealt * 0.3));
        }
      } else {
        // Dragon's Wrath: AoE slam + stun + speed/attack buff
        hero.buffTimer = 6.5;
        this.addEffect('slam', hero.x, hero.y, skill.radius, skill.color, 0.55);
        this.damageEnemiesInRadius(hero, hero.x, hero.y, skill.radius, skillDamage, 'phys', 1.5, 1.1, 80);
      }
      return;
    }

    if (hero.heroId === 'lyra') {
      if (skillKey === 's1') {
        // Piercing Star
        this.spawnProjectile(hero, finalAngle, 960, skill.range, 24, skillDamage, 'phys', skill.color, 'pierce', {
          pierce: true,
          speedBoostOwner: true,
        });
      } else if (skillKey === 's2') {
        // Frost Volley: 5 arrows in cone
        const spread = [-0.3, -0.15, 0, 0.15, 0.3];
        for (const offset of spread) {
          this.spawnProjectile(hero, finalAngle + offset, 820, skill.range, 16, Math.round(skillDamage * 0.72), 'phys', skill.color, 'arrow', {
            slowDur: 2.2,
          });
        }
      } else {
        // Starlight Cannon: huge laser beam
        const ex = hero.x + Math.cos(finalAngle) * skill.range;
        const ey = hero.y + Math.sin(finalAngle) * skill.range;
        this.addEffect('beam', hero.x, hero.y, skill.radius, skill.color, 0.52, finalAngle, ex, ey);
        this.damageEnemiesAlongLine(hero, hero.x, hero.y, ex, ey, skill.radius, skillDamage, 'magic', 0, 0);
      }
      return;
    }

    if (hero.heroId === 'ignis') {
      if (skillKey === 's1') {
        // Flame Wave explosive orb
        this.spawnProjectile(hero, finalAngle, 740, skill.range, 26, skillDamage, 'magic', skill.color, 'fireball', {
          explodeRadius: skill.radius,
        });
      } else if (skillKey === 's2') {
        // Searing Ring AoE stun
        const tx = hero.x + Math.cos(finalAngle) * (skill.range * finalDistRatio);
        const ty = hero.y + Math.sin(finalAngle) * (skill.range * finalDistRatio);
        this.addEffect('nova', tx, ty, skill.radius, skill.color, 0.45);
        this.damageEnemiesInRadius(hero, tx, ty, skill.radius, skillDamage, 'magic', 0, 1.15);
      } else {
        // Meteor Cataclysm
        const tx = hero.x + Math.cos(finalAngle) * (skill.range * finalDistRatio);
        const ty = hero.y + Math.sin(finalAngle) * (skill.range * finalDistRatio);
        this.addEffect('meteor', tx, ty, skill.radius, skill.color, 0.65);
        this.damageEnemiesInRadius(hero, tx, ty, skill.radius, skillDamage, 'magic', 2.0, 0.5);
      }
      return;
    }

    if (hero.heroId === 'bram') {
      if (skillKey === 's1') {
        // Tectonic Slam fissure projectile
        this.spawnProjectile(hero, finalAngle, 680, skill.range, 34, skillDamage, 'phys', skill.color, 'fissure', {
          pierce: true,
          slowDur: 2.5,
        });
      } else if (skillKey === 's2') {
        // Vanguard Charge dash + shield + knockback
        const sx = hero.x;
        const sy = hero.y;
        const dashDist = skill.range * Math.max(0.6, finalDistRatio);
        const next = resolveWorldPos(hero.x + Math.cos(finalAngle) * dashDist, hero.y + Math.sin(finalAngle) * dashDist, 26);
        hero.x = next.x;
        hero.y = next.y;
        hero.shield = Math.min(hero.maxHp * 0.45, hero.shield + 480 + hero.level * 40);
        this.addEffect('slash', sx, sy, skill.radius, skill.color, 0.35, finalAngle, next.x, next.y);
        this.damageEnemiesAlongLine(hero, sx, sy, next.x, next.y, 88, skillDamage, 'phys', 1.2, 0.4);
      } else {
        // Sacred Implosion: pull enemies inward & stun 1.5s
        this.addEffect('vortex', hero.x, hero.y, skill.radius, skill.color, 0.6);
        this.damageEnemiesInRadius(hero, hero.x, hero.y, skill.radius, skillDamage, 'magic', 0, 1.5, -135);
      }
      return;
    }

    if (hero.heroId === 'vex') {
      if (skillKey === 's1') {
        // Phantom Daggers: 3 daggers fan
        const spread = [-0.22, 0, 0.22];
        for (const offset of spread) {
          this.spawnProjectile(hero, finalAngle + offset, 900, skill.range, 16, Math.round(skillDamage * 0.78), 'phys', skill.color, 'dagger', {
            slowDur: 1.5,
          });
        }
      } else if (skillKey === 's2') {
        // Shadow Blink dash
        const sx = hero.x;
        const sy = hero.y;
        const dashDist = skill.range * Math.max(0.65, finalDistRatio);
        const next = resolveWorldPos(hero.x + Math.cos(finalAngle) * dashDist, hero.y + Math.sin(finalAngle) * dashDist, 22);
        hero.x = next.x;
        hero.y = next.y;
        this.addEffect('blink', sx, sy, 62, skill.color, 0.32, finalAngle, next.x, next.y);
        this.damageEnemiesAlongLine(hero, sx, sy, next.x, next.y, 76, skillDamage, 'phys', 1.0, 0);
      } else {
        // Eclipse Execution: blink to target zone + execute AoE
        const tx = hero.x + Math.cos(finalAngle) * (skill.range * finalDistRatio);
        const ty = hero.y + Math.sin(finalAngle) * (skill.range * finalDistRatio);
        const next = resolveWorldPos(tx, ty, 22);
        this.addEffect('blink', hero.x, hero.y, 50, skill.color, 0.28, finalAngle, next.x, next.y);
        hero.x = next.x;
        hero.y = next.y;
        this.addEffect('eclipse', hero.x, hero.y, skill.radius, skill.color, 0.52);
        this.damageEnemiesInRadius(hero, hero.x, hero.y, skill.radius, skillDamage, 'phys', 1.2, 0.35, 0, true);
      }
    }
  }

  public castBattleSpell(playerId: string, spell: 'recall' | 'regen' | 'flicker', angle?: number): void {
    const hero = this.heroes.get(playerId);
    if (!hero || !hero.alive || hero.stunTimer > 0) return;

    if (spell === 'recall') {
      if (!hero.recalling) {
        hero.recalling = true;
        hero.recallProgress = 0;
        hero.input.dx = 0;
        hero.input.dy = 0;
      }
      return;
    }

    if (spell === 'regen') {
      if (hero.cd.regen > 0) return;
      hero.cd.regen = hero.maxCd.regen;
      hero.regenTimer = 4.0;
      this.addEffect('heal', hero.x, hero.y, 64, '#34d399', 0.45);
      return;
    }

    if (spell === 'flicker') {
      if (hero.cd.flicker > 0) return;
      hero.cd.flicker = hero.maxCd.flicker;
      hero.recalling = false;
      hero.recallProgress = 0;
      const dir = typeof angle === 'number' && !Number.isNaN(angle) ? angle : hero.facing;
      const sx = hero.x;
      const sy = hero.y;
      const next = resolveWorldPos(hero.x + Math.cos(dir) * 285, hero.y + Math.sin(dir) * 285, 24);
      hero.x = next.x;
      hero.y = next.y;
      hero.facing = dir;
      this.addEffect('blink', sx, sy, 52, '#fbbf24', 0.32, dir, next.x, next.y);
    }
  }

  public buyItem(playerId: string, itemId: string): boolean {
    const hero = this.heroes.get(playerId);
    if (!hero || hero.items.length >= 6) return false;
    if (hero.items.includes(itemId)) return false;
    const item = ITEMS.find((i) => i.id === itemId);
    if (!item || hero.gold < item.cost) return false;

    hero.gold -= item.cost;
    hero.items.push(item.id);
    if (item.bonusAd) hero.baseAdBonus += item.bonusAd;
    if (item.bonusHp) {
      hero.bonusHp += item.bonusHp;
      hero.maxHp += item.bonusHp;
      hero.hp += item.bonusHp;
    }
    if (item.bonusSpeed) hero.bonusSpeed += item.bonusSpeed;
    if (item.bonusCdr) hero.bonusCdr = Math.min(0.4, hero.bonusCdr + item.bonusCdr);
    if (item.bonusLifesteal) hero.bonusLifesteal = Math.min(0.35, hero.bonusLifesteal + item.bonusLifesteal);
    if (item.bonusArmor) hero.bonusArmor += item.bonusArmor;
    if (item.bonusAttackSpeed) hero.bonusAttackSpeed = Math.min(0.7, hero.bonusAttackSpeed + item.bonusAttackSpeed);
    this.addEffect('levelup', hero.x, hero.y, 58, item.color, 0.45);
    return true;
  }

  public step(dt: number): void {
    if (this.phase === 'ended') return;
    this.tick++;
    this.matchTime += dt;

    // Passive gold income (MLBB pace: ~6 gold/sec)
    this.passiveGoldAccum += dt;
    if (this.passiveGoldAccum >= 1) {
      this.passiveGoldAccum -= 1;
      for (const h of this.heroes.values()) {
        h.gold += 6;
      }
    }

    // Spawn minion waves every 22s
    if (this.matchTime >= this.nextWaveTime) {
      this.nextWaveTime = this.matchTime + 22;
      this.spawnMinionWave();
    }

    // Update Heroes
    for (const hero of this.heroes.values()) {
      this.updateHero(hero, dt);
    }

    // Update Minions
    this.updateMinions(dt);

    // Update Jungle Creeps
    this.updateCreeps(dt);

    // Update Turrets
    this.updateTurrets(dt);

    // Update Projectiles
    this.updateProjectiles(dt);
  }

  public consumeSnapshot(): MatchSnapshot {
    const blueTurrets = this.turrets.filter((t) => t.team === 'blue' && t.alive && t.tier < 3).length;
    const redTurrets = this.turrets.filter((t) => t.team === 'red' && t.alive && t.tier < 3).length;

    const heroes: HeroState[] = [];
    for (const h of this.heroes.values()) {
      heroes.push({
        id: h.id,
        name: h.name,
        team: h.team,
        heroId: h.heroId,
        isBot: h.isBot,
        x: Math.round(h.x),
        y: Math.round(h.y),
        vx: Math.round(h.vx),
        vy: Math.round(h.vy),
        facing: Number(h.facing.toFixed(3)),
        hp: Math.round(h.hp),
        maxHp: Math.round(h.maxHp),
        mana: Math.round(h.mana),
        maxMana: Math.round(h.maxMana),
        shield: Math.round(h.shield),
        level: h.level,
        xp: Math.round(h.xp),
        xpToNext: Math.round(h.xpToNext),
        gold: Math.round(h.gold),
        kills: h.kills,
        deaths: h.deaths,
        assists: h.assists,
        alive: h.alive,
        respawnTimer: Number(h.respawnTimer.toFixed(1)),
        inBrush: h.inBrush,
        recalling: h.recalling,
        recallProgress: Number(h.recallProgress.toFixed(2)),
        stunTimer: Number(h.stunTimer.toFixed(2)),
        slowTimer: Number(h.slowTimer.toFixed(2)),
        buffTimer: Number(h.buffTimer.toFixed(2)),
        regenTimer: Number(h.regenTimer.toFixed(2)),
        cd: {
          atk: Number(h.cd.atk.toFixed(2)),
          s1: Number(h.cd.s1.toFixed(2)),
          s2: Number(h.cd.s2.toFixed(2)),
          ult: Number(h.cd.ult.toFixed(2)),
          flicker: Number(h.cd.flicker.toFixed(2)),
          regen: Number(h.cd.regen.toFixed(2)),
        },
        maxCd: { ...h.maxCd },
        items: [...h.items],
        killStreak: h.killStreak,
        attackAnim: Number(h.attackAnim.toFixed(2)),
        hitFlash: Number(h.hitFlash.toFixed(2)),
      });
    }

    const snapshot: MatchSnapshot = {
      tick: this.tick,
      matchTime: Number(this.matchTime.toFixed(1)),
      phase: this.phase,
      winner: this.winner,
      blueKills: this.blueKills,
      redKills: this.redKills,
      blueTurrets,
      redTurrets,
      heroes,
      turrets: this.turrets.map((t) => ({
        id: t.id,
        team: t.team,
        lane: t.lane,
        tier: t.tier,
        x: t.x,
        y: t.y,
        hp: Math.round(t.hp),
        maxHp: t.maxHp,
        range: t.range,
        alive: t.alive,
        targetId: t.targetId,
        hitFlash: Number(t.hitFlash.toFixed(2)),
      })),
      minions: this.minions.map((m) => ({
        id: m.id,
        team: m.team,
        lane: m.lane,
        kind: m.kind,
        x: Math.round(m.x),
        y: Math.round(m.y),
        facing: Number(m.facing.toFixed(2)),
        hp: Math.round(m.hp),
        maxHp: m.maxHp,
        hitFlash: Number(m.hitFlash.toFixed(2)),
      })),
      creeps: this.creeps.map((c) => ({
        id: c.id,
        kind: c.kind,
        name: c.name,
        x: Math.round(c.x),
        y: Math.round(c.y),
        homeX: c.homeX,
        homeY: c.homeY,
        hp: Math.round(c.hp),
        maxHp: c.maxHp,
        alive: c.alive,
        respawnTimer: Number(c.respawnTimer.toFixed(1)),
        hitFlash: Number(c.hitFlash.toFixed(2)),
      })),
      projectiles: this.projectiles.map((p) => ({
        id: p.id,
        team: p.team,
        x: Math.round(p.x),
        y: Math.round(p.y),
        vx: Math.round(p.vx),
        vy: Math.round(p.vy),
        radius: p.radius,
        color: p.color,
        kind: p.kind,
      })),
      effects: this.pendingEffects,
      damageNumbers: this.pendingDamageNumbers,
      announcements: this.pendingAnnouncements,
    };

    this.pendingEffects = [];
    this.pendingDamageNumbers = [];
    this.pendingAnnouncements = [];
    return snapshot;
  }

  private updateHero(hero: InternalHero, dt: number): void {
    const def = HEROES[hero.heroId];
    hero.attackAnim = Math.max(0, hero.attackAnim - dt * 3.5);
    hero.hitFlash = Math.max(0, hero.hitFlash - dt * 4);
    hero.cd.atk = Math.max(0, hero.cd.atk - dt);
    hero.cd.s1 = Math.max(0, hero.cd.s1 - dt);
    hero.cd.s2 = Math.max(0, hero.cd.s2 - dt);
    hero.cd.ult = Math.max(0, hero.cd.ult - dt);
    hero.cd.flicker = Math.max(0, hero.cd.flicker - dt);
    hero.cd.regen = Math.max(0, hero.cd.regen - dt);
    hero.stunTimer = Math.max(0, hero.stunTimer - dt);
    hero.slowTimer = Math.max(0, hero.slowTimer - dt);
    hero.buffTimer = Math.max(0, hero.buffTimer - dt);

    if (!hero.alive) {
      hero.respawnTimer -= dt;
      if (hero.respawnTimer <= 0) {
        const fountain = hero.team === 'blue' ? BLUE_FOUNTAIN : RED_FOUNTAIN;
        hero.alive = true;
        hero.x = fountain.x + (Math.random() - 0.5) * 90;
        hero.y = fountain.y + (Math.random() - 0.5) * 90;
        hero.hp = hero.maxHp;
        hero.mana = hero.maxMana;
        hero.shield = 0;
        hero.stunTimer = 0;
        hero.slowTimer = 0;
        hero.recalling = false;
        hero.recallProgress = 0;
        this.addEffect('recall', hero.x, hero.y, 64, '#38bdf8', 0.45);
      }
      return;
    }

    // Shield decay
    if (hero.shield > 0) {
      hero.shield = Math.max(0, hero.shield - 45 * dt);
    }

    // Passive HP & Mana regen
    hero.hp = Math.min(hero.maxHp, hero.hp + 14 * dt);
    hero.mana = Math.min(hero.maxMana, hero.mana + 22 * dt);

    // Regen battle spell HoT
    if (hero.regenTimer > 0) {
      hero.regenTimer = Math.max(0, hero.regenTimer - dt);
      hero.hp = Math.min(hero.maxHp, hero.hp + (hero.maxHp * 0.095) * dt);
    }

    // Base Fountain rapid healing
    const fountain = hero.team === 'blue' ? BLUE_FOUNTAIN : RED_FOUNTAIN;
    if (distSq(hero.x, hero.y, fountain.x, fountain.y) < 235 * 235) {
      hero.hp = Math.min(hero.maxHp, hero.hp + hero.maxHp * 0.24 * dt);
      hero.mana = Math.min(hero.maxMana, hero.mana + hero.maxMana * 0.35 * dt);
    }

    // Recall channeling
    if (hero.recalling) {
      hero.recallProgress += dt / 3.4;
      hero.vx = 0;
      hero.vy = 0;
      if (hero.recallProgress >= 1) {
        hero.recalling = false;
        hero.recallProgress = 0;
        hero.x = fountain.x + (Math.random() - 0.5) * 70;
        hero.y = fountain.y + (Math.random() - 0.5) * 70;
        hero.hp = Math.min(hero.maxHp, hero.hp + hero.maxHp * 0.35);
        this.addEffect('recall', hero.x, hero.y, 76, '#38bdf8', 0.5);
      }
      hero.inBrush = isPointInBrush(hero.x, hero.y);
      return;
    }

    // Run Bot AI decision logic
    if (hero.isBot) {
      this.runBotAI(hero, dt);
    }

    // Queued basic attack
    if (hero.input.attackQueued && hero.cd.atk <= 0 && hero.stunTimer <= 0) {
      hero.input.attackQueued = false;
      this.performBasicAttack(hero, hero.input.attackMode);
    }

    // Movement
    if (hero.stunTimer > 0) {
      hero.vx = 0;
      hero.vy = 0;
    } else {
      let speed = def.moveSpeed + hero.bonusSpeed;
      if (hero.buffTimer > 0) speed *= 1.28;
      if (hero.slowTimer > 0) speed *= 0.62;
      hero.vx = hero.input.dx * speed;
      hero.vy = hero.input.dy * speed;
      if (Math.abs(hero.vx) > 4 || Math.abs(hero.vy) > 4) {
        hero.facing = Math.atan2(hero.vy, hero.vx);
        const next = resolveWorldPos(hero.x + hero.vx * dt, hero.y + hero.vy * dt, 24);
        hero.x = next.x;
        hero.y = next.y;
      }
    }

    hero.inBrush = isPointInBrush(hero.x, hero.y);
  }

  private runBotAI(bot: InternalHero, dt: number): void {
    const def = HEROES[bot.heroId];
    bot.botSkillTimer -= dt;

    // Auto-buy affordable items
    if (bot.items.length < 6 && this.tick % 25 === 0) {
      const affordable = ITEMS.find((item) => !bot.items.includes(item.id) && bot.gold >= item.cost);
      if (affordable) {
        this.buyItem(bot.id, affordable.id);
      }
    }

    const fountain = bot.team === 'blue' ? BLUE_FOUNTAIN : RED_FOUNTAIN;
    const hpRatio = bot.hp / bot.maxHp;

    // Use regen spell if moderately hurt
    if (hpRatio < 0.6 && bot.cd.regen <= 0) {
      this.castBattleSpell(bot.id, 'regen');
    }

    // Retreat to base if low HP
    if (hpRatio < 0.28) {
      const dBase = dist(bot.x, bot.y, fountain.x, fountain.y);
      if (dBase > 200) {
        const ang = Math.atan2(fountain.y - bot.y, fountain.x - bot.x);
        bot.input.dx = Math.cos(ang);
        bot.input.dy = Math.sin(ang);
        return;
      }
    }

    // Check danger: inside enemy turret range without allied minions
    const dangerTurret = this.turrets.find(
      (t) =>
        t.alive &&
        t.team !== bot.team &&
        dist(bot.x, bot.y, t.x, t.y) < t.range + 28 &&
        !this.minions.some((m) => m.team === bot.team && dist(m.x, m.y, t.x, t.y) < t.range - 10),
    );
    if (dangerTurret) {
      const ang = Math.atan2(bot.y - dangerTurret.y, bot.x - dangerTurret.x);
      bot.input.dx = Math.cos(ang);
      bot.input.dy = Math.sin(ang);
      return;
    }

    // Look for nearby enemy heroes, minions, or turrets
    const enemyHero = this.findNearestEnemyHero(bot, 490);
    const enemyMinion = this.findNearestEnemyMinion(bot, 410);
    const enemyTurret = this.turrets.find(
      (t) =>
        t.alive &&
        t.team !== bot.team &&
        dist(bot.x, bot.y, t.x, t.y) < 420 &&
        this.minions.some((m) => m.team === bot.team && dist(m.x, m.y, t.x, t.y) < t.range - 5),
    );

    const target = enemyHero ?? enemyTurret ?? enemyMinion;

    if (target) {
      const d = dist(bot.x, bot.y, target.x, target.y);
      const ang = Math.atan2(target.y - bot.y, target.x - bot.x);

      // Cast skills at enemy heroes
      if (enemyHero && bot.botSkillTimer <= 0 && bot.stunTimer <= 0) {
        bot.botSkillTimer = 0.75 + Math.random() * 0.6;
        if (bot.cd.ult <= 0 && bot.mana >= def.skills.ult.manaCost && d <= def.skills.ult.range * 0.92) {
          this.castSkill(bot.id, 'ult', ang, clamp(d / def.skills.ult.range, 0.3, 1), false);
          return;
        }
        if (bot.cd.s2 <= 0 && bot.mana >= def.skills.s2.manaCost && d <= def.skills.s2.range * 0.92) {
          this.castSkill(bot.id, 's2', ang, clamp(d / def.skills.s2.range, 0.3, 1), false);
          return;
        }
        if (bot.cd.s1 <= 0 && bot.mana >= def.skills.s1.manaCost && d <= def.skills.s1.range * 0.95) {
          this.castSkill(bot.id, 's1', ang, clamp(d / def.skills.s1.range, 0.3, 1), false);
          return;
        }
      }

      // Engage / Kite positioning
      const desiredRange = def.isMelee ? def.attackRange * 0.8 : def.attackRange * 0.85;
      if (d > desiredRange) {
        bot.input.dx = Math.cos(ang);
        bot.input.dy = Math.sin(ang);
      } else if (!def.isMelee && enemyHero && d < desiredRange * 0.55) {
        // Marksman / Mage kites backward slightly
        bot.input.dx = -Math.cos(ang) * 0.85;
        bot.input.dy = -Math.sin(ang) * 0.85;
      } else {
        bot.input.dx = 0;
        bot.input.dy = 0;
      }

      if (d <= def.attackRange + 28 && bot.cd.atk <= 0) {
        this.performBasicAttack(bot, 'auto');
      }
      return;
    }

    // March along assigned lane waypoints toward enemy base
    const waypoints = LANE_WAYPOINTS[bot.team][bot.assignedLane];
    let targetWp = waypoints[waypoints.length - 1];
    for (let i = 0; i < waypoints.length; i++) {
      const wp = waypoints[i];
      const nextWp = waypoints[Math.min(waypoints.length - 1, i + 1)];
      if (dist(bot.x, bot.y, wp.x, wp.y) < 190 && i < waypoints.length - 1) {
        targetWp = nextWp;
        break;
      }
      // Pick first waypoint ahead of bot relative to enemy base
      const enemyBase = bot.team === 'blue' ? RED_FOUNTAIN : BLUE_FOUNTAIN;
      if (dist(wp.x, wp.y, enemyBase.x, enemyBase.y) < dist(bot.x, bot.y, enemyBase.x, enemyBase.y) - 60) {
        targetWp = wp;
        break;
      }
    }

    const ang = Math.atan2(targetWp.y - bot.y, targetWp.x - bot.x);
    bot.input.dx = Math.cos(ang);
    bot.input.dy = Math.sin(ang);
  }

  private performBasicAttack(hero: InternalHero, mode: 'auto' | 'minion' | 'turret'): void {
    const def = HEROES[hero.heroId];
    const searchRange = def.attackRange + (def.isMelee ? 46 : 36);
    const target = this.findBestTarget(hero, searchRange, mode);

    const asMult = 1 / (1 + hero.bonusAttackSpeed + (hero.buffTimer > 0 ? 0.25 : 0));
    hero.cd.atk = def.attackCooldown * asMult;
    hero.attackAnim = 1;

    const ad = Math.round(
      (def.attackDamage + (hero.level - 1) * def.adPerLevel + hero.baseAdBonus) * (hero.buffTimer > 0 ? 1.25 : 1),
    );

    if (!target) {
      // Whiff swing in facing direction so touch attack always feels responsive!
      if (def.isMelee) {
        this.addEffect(
          'slash',
          hero.x + Math.cos(hero.facing) * 32,
          hero.y + Math.sin(hero.facing) * 32,
          56,
          def.accentColor,
          0.18,
          hero.facing,
        );
      } else {
        this.spawnProjectile(hero, hero.facing, 860, def.attackRange + 40, 11, ad, 'phys', def.accentColor, hero.heroId === 'ignis' ? 'orb' : 'arrow');
      }
      return;
    }

    const ang = Math.atan2(target.y - hero.y, target.x - hero.x);
    hero.facing = ang;

    if (def.isMelee) {
      this.addEffect(
        'slash',
        hero.x + Math.cos(ang) * 34,
        hero.y + Math.sin(ang) * 34,
        64,
        def.accentColor,
        0.2,
        ang,
      );
      const isCrit = Math.random() < 0.16;
      const dmg = isCrit ? Math.round(ad * 1.45) : ad;
      this.applyDamageToEntity(hero, target.kind, target.id, dmg, isCrit ? 'crit' : 'phys');
    } else {
      this.spawnProjectile(
        hero,
        ang,
        920,
        def.attackRange + 130,
        11,
        ad,
        hero.heroId === 'ignis' ? 'magic' : 'phys',
        def.accentColor,
        hero.heroId === 'ignis' ? 'orb' : 'arrow',
        { homingTargetId: target.id },
      );
    }
  }

  private findNearestEnemyHero(hero: InternalHero, maxRange: number): InternalHero | null {
    let best: InternalHero | null = null;
    let bestDist = maxRange;
    for (const other of this.heroes.values()) {
      if (!other.alive || other.team === hero.team) continue;
      if (other.inBrush && dist(hero.x, hero.y, other.x, other.y) > 155) continue;
      const d = dist(hero.x, hero.y, other.x, other.y);
      if (d < bestDist) {
        bestDist = d;
        best = other;
      }
    }
    return best;
  }

  private findNearestEnemyMinion(hero: InternalHero, maxRange: number): InternalMinion | null {
    let best: InternalMinion | null = null;
    let bestDist = maxRange;
    for (const m of this.minions) {
      if (m.team === hero.team || m.hp <= 0) continue;
      const d = dist(hero.x, hero.y, m.x, m.y);
      if (d < bestDist) {
        bestDist = d;
        best = m;
      }
    }
    return best;
  }

  private findBestTarget(
    hero: InternalHero,
    maxRange: number,
    mode: 'auto' | 'minion' | 'turret',
  ): { kind: 'hero' | 'minion' | 'turret' | 'creep'; id: string; x: number; y: number } | null {
    const checkTurret = () => {
      let best: InternalTurret | null = null;
      let bestD = maxRange + 35;
      for (const t of this.turrets) {
        if (!t.alive || t.team === hero.team) continue;
        const d = dist(hero.x, hero.y, t.x, t.y);
        if (d < bestD) {
          bestD = d;
          best = t;
        }
      }
      return best ? { kind: 'turret' as const, id: best.id, x: best.x, y: best.y } : null;
    };

    const checkHero = () => {
      // MLBB smart targeting: prefer lowest HP enemy hero within range!
      let best: InternalHero | null = null;
      let bestScore = Infinity;
      for (const h of this.heroes.values()) {
        if (!h.alive || h.team === hero.team) continue;
        const d = dist(hero.x, hero.y, h.x, h.y);
        if (d > maxRange) continue;
        if (h.inBrush && d > 155) continue;
        const score = h.hp + d * 1.4;
        if (score < bestScore) {
          bestScore = score;
          best = h;
        }
      }
      return best ? { kind: 'hero' as const, id: best.id, x: best.x, y: best.y } : null;
    };

    const checkMinionOrCreep = () => {
      let best: { kind: 'minion' | 'creep'; id: string; x: number; y: number } | null = null;
      let bestD = maxRange + 15;
      for (const m of this.minions) {
        if (m.team === hero.team || m.hp <= 0) continue;
        const d = dist(hero.x, hero.y, m.x, m.y);
        if (d < bestD) {
          bestD = d;
          best = { kind: 'minion', id: m.id, x: m.x, y: m.y };
        }
      }
      for (const c of this.creeps) {
        if (!c.alive) continue;
        const d = dist(hero.x, hero.y, c.x, c.y);
        if (d < bestD + 20) {
          bestD = d;
          best = { kind: 'creep', id: c.id, x: c.x, y: c.y };
        }
      }
      return best;
    };

    if (mode === 'turret') {
      return checkTurret() ?? checkMinionOrCreep() ?? checkHero();
    }
    if (mode === 'minion') {
      return checkMinionOrCreep() ?? checkTurret() ?? checkHero();
    }
    return checkHero() ?? checkTurret() ?? checkMinionOrCreep();
  }

  private spawnProjectile(
    owner: InternalHero,
    angle: number,
    speed: number,
    maxDist: number,
    radius: number,
    damage: number,
    damageKind: 'phys' | 'magic',
    color: string,
    kind: ProjectileState['kind'],
    opts?: {
      pierce?: boolean;
      slowDur?: number;
      stunDur?: number;
      explodeRadius?: number;
      speedBoostOwner?: boolean;
      homingTargetId?: string;
    },
  ): void {
    this.projectiles.push({
      id: this.uid('proj'),
      team: owner.team,
      ownerId: owner.id,
      x: owner.x + Math.cos(angle) * 24,
      y: owner.y + Math.sin(angle) * 24,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      radius,
      color,
      kind,
      damage,
      damageKind,
      maxDist,
      traveled: 0,
      pierce: opts?.pierce ?? false,
      hitIds: new Set(),
      slowDur: opts?.slowDur ?? 0,
      stunDur: opts?.stunDur ?? 0,
      explodeRadius: opts?.explodeRadius ?? 0,
      speedBoostOwner: opts?.speedBoostOwner,
      homingTargetId: opts?.homingTargetId,
    });
  }

  private spawnMinionWave(): void {
    const lanes: Array<'top' | 'mid' | 'bot'> = ['top', 'mid', 'bot'];
    const teams: Team[] = ['blue', 'red'];
    const scaleHp = 1 + Math.floor(this.matchTime / 60) * 0.14;

    for (const team of teams) {
      for (const lane of lanes) {
        const start = LANE_WAYPOINTS[team][lane][0];
        const kinds: Array<'melee' | 'ranged'> = ['melee', 'melee', 'ranged'];
        kinds.forEach((kind, idx) => {
          const offset = (idx - 1) * 34;
          const maxHp = Math.round((kind === 'melee' ? 560 : 400) * scaleHp);
          this.minions.push({
            id: this.uid('min'),
            team,
            lane,
            kind,
            x: start.x + offset,
            y: start.y + offset * 0.5,
            facing: team === 'blue' ? -Math.PI / 4 : (3 * Math.PI) / 4,
            hp: maxHp,
            maxHp,
            hitFlash: 0,
            waypointIdx: 1,
            attackCd: 0,
          });
        });
      }
    }
  }

  private updateMinions(dt: number): void {
    for (let i = this.minions.length - 1; i >= 0; i--) {
      const m = this.minions[i];
      if (m.hp <= 0) {
        this.minions.splice(i, 1);
        continue;
      }
      m.hitFlash = Math.max(0, m.hitFlash - dt * 4);
      m.attackCd = Math.max(0, m.attackCd - dt);

      const atkRange = m.kind === 'melee' ? 68 : 225;
      let target: { kind: 'minion' | 'turret' | 'hero'; id: string; x: number; y: number } | null = null;
      let bestDist = 290;

      // Priority: enemy minions -> enemy turrets -> enemy heroes
      for (const other of this.minions) {
        if (other.team === m.team || other.hp <= 0) continue;
        const d = dist(m.x, m.y, other.x, other.y);
        if (d < bestDist) {
          bestDist = d;
          target = { kind: 'minion', id: other.id, x: other.x, y: other.y };
        }
      }
      if (!target) {
        for (const t of this.turrets) {
          if (!t.alive || t.team === m.team) continue;
          const d = dist(m.x, m.y, t.x, t.y);
          if (d < 300) {
            target = { kind: 'turret', id: t.id, x: t.x, y: t.y };
            break;
          }
        }
      }
      if (!target) {
        for (const h of this.heroes.values()) {
          if (!h.alive || h.team === m.team || h.inBrush) continue;
          const d = dist(m.x, m.y, h.x, h.y);
          if (d < 250) {
            target = { kind: 'hero', id: h.id, x: h.x, y: h.y };
            break;
          }
        }
      }

      if (target) {
        const d = dist(m.x, m.y, target.x, target.y);
        const ang = Math.atan2(target.y - m.y, target.x - m.x);
        m.facing = ang;
        if (d <= atkRange + (target.kind === 'turret' ? 38 : 10)) {
          if (m.attackCd <= 0) {
            m.attackCd = 1.15;
            const dmg = m.kind === 'melee' ? 42 : 52;
            if (m.kind === 'ranged') {
              this.projectiles.push({
                id: this.uid('mproj'),
                team: m.team,
                ownerId: m.id,
                x: m.x,
                y: m.y,
                vx: Math.cos(ang) * 560,
                vy: Math.sin(ang) * 560,
                radius: 7,
                color: m.team === 'blue' ? '#60a5fa' : '#f87171',
                kind: 'minion',
                damage: dmg,
                damageKind: 'phys',
                maxDist: 310,
                traveled: 0,
                pierce: false,
                hitIds: new Set(),
                slowDur: 0,
                stunDur: 0,
                explodeRadius: 0,
                homingTargetId: target.id,
              });
            } else {
              this.applyNonHeroDamage(m.team, target.kind, target.id, dmg);
            }
          }
        } else {
          m.x += Math.cos(ang) * 165 * dt;
          m.y += Math.sin(ang) * 165 * dt;
        }
      } else {
        const wps = LANE_WAYPOINTS[m.team][m.lane];
        const wp = wps[Math.min(wps.length - 1, m.waypointIdx)];
        const d = dist(m.x, m.y, wp.x, wp.y);
        if (d < 46 && m.waypointIdx < wps.length - 1) {
          m.waypointIdx++;
        } else if (d > 4) {
          const ang = Math.atan2(wp.y - m.y, wp.x - m.x);
          m.facing = ang;
          m.x += Math.cos(ang) * 172 * dt;
          m.y += Math.sin(ang) * 172 * dt;
        }
      }
    }
  }

  private updateCreeps(dt: number): void {
    for (const c of this.creeps) {
      c.hitFlash = Math.max(0, c.hitFlash - dt * 4);
      c.attackCd = Math.max(0, c.attackCd - dt);

      if (!c.alive) {
        c.respawnTimer -= dt;
        if (c.respawnTimer <= 0) {
          c.alive = true;
          c.hp = c.maxHp;
          c.x = c.homeX;
          c.y = c.homeY;
          c.aggroId = null;
        }
        continue;
      }

      if (c.aggroId) {
        const target = this.heroes.get(c.aggroId);
        if (!target || !target.alive || dist(c.homeX, c.homeY, target.x, target.y) > 390) {
          c.aggroId = null;
        } else {
          const d = dist(c.x, c.y, target.x, target.y);
          if (d <= 86) {
            if (c.attackCd <= 0) {
              c.attackCd = 1.25;
              const dmg = c.kind === 'lord' ? 145 : 78;
              this.applyNonHeroDamage(null, 'hero', target.id, dmg);
            }
          } else {
            const ang = Math.atan2(target.y - c.y, target.x - c.x);
            c.x += Math.cos(ang) * 150 * dt;
            c.y += Math.sin(ang) * 150 * dt;
          }
          continue;
        }
      }

      // Return home and regenerate
      const dh = dist(c.x, c.y, c.homeX, c.homeY);
      if (dh > 6) {
        const ang = Math.atan2(c.homeY - c.y, c.homeX - c.x);
        c.x += Math.cos(ang) * 175 * dt;
        c.y += Math.sin(ang) * 175 * dt;
        c.hp = Math.min(c.maxHp, c.hp + c.maxHp * 0.14 * dt);
      }
    }
  }

  private updateTurrets(dt: number): void {
    for (const t of this.turrets) {
      t.hitFlash = Math.max(0, t.hitFlash - dt * 4);
      if (!t.alive) continue;
      t.attackCd = Math.max(0, t.attackCd - dt);

      // Authentic MOBA turret targeting:
      // 1) Enemy hero who recently damaged an allied hero near this turret
      // 2) Enemy minions in range
      // 3) Nearest enemy hero in range
      let target: { id: string; x: number; y: number; kind: 'hero' | 'minion' } | null = null;

      for (const h of this.heroes.values()) {
        if (!h.alive || h.team === t.team) continue;
        if (dist(t.x, t.y, h.x, h.y) <= t.range && this.matchTime - h.lastDamagedEnemyHeroAt < 2.2) {
          target = { id: h.id, x: h.x, y: h.y, kind: 'hero' };
          break;
        }
      }

      if (!target) {
        let bestD = t.range;
        for (const m of this.minions) {
          if (m.team === t.team || m.hp <= 0) continue;
          const d = dist(t.x, t.y, m.x, m.y);
          if (d <= bestD) {
            bestD = d;
            target = { id: m.id, x: m.x, y: m.y, kind: 'minion' };
          }
        }
      }

      if (!target) {
        let bestD = t.range;
        for (const h of this.heroes.values()) {
          if (!h.alive || h.team === t.team) continue;
          const d = dist(t.x, t.y, h.x, h.y);
          if (d <= bestD) {
            bestD = d;
            target = { id: h.id, x: h.x, y: h.y, kind: 'hero' };
          }
        }
      }

      t.targetId = target ? target.id : null;

      if (target && t.attackCd <= 0) {
        t.attackCd = t.tier === 3 ? 0.92 : 1.08;
        const ang = Math.atan2(target.y - t.y, target.x - t.x);
        const dmg = target.kind === 'hero' ? (t.tier === 3 ? 340 : 285) : 165;
        this.projectiles.push({
          id: this.uid('tproj'),
          team: t.team,
          ownerId: t.id,
          x: t.x,
          y: t.y - 24,
          vx: Math.cos(ang) * 690,
          vy: Math.sin(ang) * 690,
          radius: 14,
          color: t.team === 'blue' ? '#38bdf8' : '#ef4444',
          kind: 'turret',
          damage: dmg,
          damageKind: 'magic',
          maxDist: t.range + 220,
          traveled: 0,
          pierce: false,
          hitIds: new Set(),
          slowDur: 0,
          stunDur: 0,
          explodeRadius: 0,
          homingTargetId: target.id,
        });
      }
    }
  }

  private updateProjectiles(dt: number): void {
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];

      // Homing correction for basic ranged & turret shots
      if (p.homingTargetId) {
        const pos = this.getEntityPosition(p.homingTargetId);
        if (pos) {
          const speed = Math.sqrt(p.vx * p.vx + p.vy * p.vy) || 650;
          const ang = Math.atan2(pos.y - p.y, pos.x - p.x);
          p.vx = Math.cos(ang) * speed;
          p.vy = Math.sin(ang) * speed;
        }
      }

      const stepX = p.vx * dt;
      const stepY = p.vy * dt;
      p.x += stepX;
      p.y += stepY;
      p.traveled += Math.sqrt(stepX * stepX + stepY * stepY);

      let expired = p.traveled >= p.maxDist;
      const ownerHero = this.heroes.get(p.ownerId) ?? null;

      // Check hits
      const checkHit = (entityKind: 'hero' | 'minion' | 'turret' | 'creep', id: string, ex: number, ey: number, er: number) => {
        if (p.hitIds.has(id)) return false;
        const rSum = p.radius + er;
        if (distSq(p.x, p.y, ex, ey) <= rSum * rSum) {
          p.hitIds.add(id);
          if (p.explodeRadius > 0 && ownerHero) {
            this.addEffect('nova', p.x, p.y, p.explodeRadius, p.color, 0.35);
            this.damageEnemiesInRadius(ownerHero, p.x, p.y, p.explodeRadius, p.damage, p.damageKind, p.slowDur, p.stunDur);
            expired = true;
            return true;
          }

          if (ownerHero) {
            this.applyDamageToEntity(ownerHero, entityKind, id, p.damage, p.damageKind, p.slowDur, p.stunDur);
            if (p.speedBoostOwner && entityKind === 'hero') {
              ownerHero.buffTimer = Math.max(ownerHero.buffTimer, 2.2);
            }
          } else {
            this.applyNonHeroDamage(p.team, entityKind, id, p.damage);
          }

          if (!p.pierce) {
            expired = true;
          }
          return true;
        }
        return false;
      };

      // Priority hit homing target if set
      if (p.homingTargetId) {
        const pos = this.getEntityPosition(p.homingTargetId);
        if (pos) {
          checkHit(pos.kind, p.homingTargetId, pos.x, pos.y, pos.r);
        } else {
          expired = true;
        }
      } else {
        for (const h of this.heroes.values()) {
          if (!h.alive || h.team === p.team) continue;
          if (checkHit('hero', h.id, h.x, h.y, 24) && expired) break;
        }
        if (!expired) {
          for (const m of this.minions) {
            if (m.team === p.team || m.hp <= 0) continue;
            if (checkHit('minion', m.id, m.x, m.y, 17) && expired) break;
          }
        }
        if (!expired) {
          for (const c of this.creeps) {
            if (!c.alive) continue;
            if (checkHit('creep', c.id, c.x, c.y, c.kind === 'lord' ? 38 : 28) && expired) break;
          }
        }
        if (!expired) {
          for (const t of this.turrets) {
            if (!t.alive || t.team === p.team) continue;
            if (checkHit('turret', t.id, t.x, t.y, t.tier === 3 ? 52 : 38) && expired) break;
          }
        }
      }

      if (expired) {
        this.projectiles.splice(i, 1);
      }
    }
  }

  private getEntityPosition(id: string): { kind: 'hero' | 'minion' | 'turret' | 'creep'; x: number; y: number; r: number } | null {
    const h = this.heroes.get(id);
    if (h && h.alive) return { kind: 'hero', x: h.x, y: h.y, r: 24 };
    const m = this.minions.find((x) => x.id === id && x.hp > 0);
    if (m) return { kind: 'minion', x: m.x, y: m.y, r: 16 };
    const t = this.turrets.find((x) => x.id === id && x.alive);
    if (t) return { kind: 'turret', x: t.x, y: t.y, r: t.tier === 3 ? 50 : 36 };
    const c = this.creeps.find((x) => x.id === id && x.alive);
    if (c) return { kind: 'creep', x: c.x, y: c.y, r: c.kind === 'lord' ? 38 : 28 };
    return null;
  }

  private damageEnemiesInRadius(
    attacker: InternalHero,
    cx: number,
    cy: number,
    radius: number,
    damage: number,
    kind: 'phys' | 'magic',
    slowDur: number,
    stunDur: number,
    pushDist = 0,
    executeBonus = false,
  ): number {
    let total = 0;
    for (const h of this.heroes.values()) {
      if (!h.alive || h.team === attacker.team) continue;
      const d = dist(cx, cy, h.x, h.y);
      if (d <= radius + 22) {
        const missingRatio = executeBonus ? 1 - h.hp / h.maxHp : 0;
        const finalDmg = Math.round(damage * (1 + missingRatio * 0.45));
        total += this.applyDamageToEntity(attacker, 'hero', h.id, finalDmg, kind, slowDur, stunDur);
        if (pushDist !== 0 && d > 1) {
          const ang = Math.atan2(h.y - cy, h.x - cx);
          const next = resolveWorldPos(h.x + Math.cos(ang) * pushDist, h.y + Math.sin(ang) * pushDist, 24);
          h.x = next.x;
          h.y = next.y;
        }
      }
    }
    for (const m of this.minions) {
      if (m.team === attacker.team || m.hp <= 0) continue;
      if (dist(cx, cy, m.x, m.y) <= radius + 16) {
        total += this.applyDamageToEntity(attacker, 'minion', m.id, damage, kind, slowDur, stunDur);
      }
    }
    for (const c of this.creeps) {
      if (!c.alive) continue;
      if (dist(cx, cy, c.x, c.y) <= radius + 30) {
        total += this.applyDamageToEntity(attacker, 'creep', c.id, damage, kind, slowDur, stunDur);
      }
    }
    return total;
  }

  private damageEnemiesAlongLine(
    attacker: InternalHero,
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    halfWidth: number,
    damage: number,
    kind: 'phys' | 'magic',
    slowDur: number,
    stunDur: number,
  ): void {
    const dx = x2 - x1;
    const dy = y2 - y1;
    const lenSq = dx * dx + dy * dy || 1;

    const pointToSegDist = (px: number, py: number) => {
      const t = clamp(((px - x1) * dx + (py - y1) * dy) / lenSq, 0, 1);
      const projX = x1 + t * dx;
      const projY = y1 + t * dy;
      return dist(px, py, projX, projY);
    };

    for (const h of this.heroes.values()) {
      if (!h.alive || h.team === attacker.team) continue;
      if (pointToSegDist(h.x, h.y) <= halfWidth + 22) {
        this.applyDamageToEntity(attacker, 'hero', h.id, damage, kind, slowDur, stunDur);
      }
    }
    for (const m of this.minions) {
      if (m.team === attacker.team || m.hp <= 0) continue;
      if (pointToSegDist(m.x, m.y) <= halfWidth + 16) {
        this.applyDamageToEntity(attacker, 'minion', m.id, damage, kind, slowDur, stunDur);
      }
    }
    for (const c of this.creeps) {
      if (!c.alive) continue;
      if (pointToSegDist(c.x, c.y) <= halfWidth + 28) {
        this.applyDamageToEntity(attacker, 'creep', c.id, damage, kind, slowDur, stunDur);
      }
    }
  }

  private applyDamageToEntity(
    attacker: InternalHero,
    kind: 'hero' | 'minion' | 'turret' | 'creep',
    targetId: string,
    rawDamage: number,
    dmgKind: 'phys' | 'magic' | 'crit',
    slowDur = 0,
    stunDur = 0,
  ): number {
    if (kind === 'hero') {
      const target = this.heroes.get(targetId);
      if (!target || !target.alive) return 0;
      const def = HEROES[target.heroId];
      const armor = def.armor + target.bonusArmor;
      const mitigation = 100 / (100 + armor);
      let dmg = Math.max(12, Math.round(rawDamage * mitigation));

      attacker.lastDamagedEnemyHeroAt = this.matchTime;
      target.lastHitBy.set(attacker.id, this.matchTime);
      target.recalling = false;
      target.recallProgress = 0;
      target.hitFlash = 1;
      if (slowDur > 0) target.slowTimer = Math.max(target.slowTimer, slowDur);
      if (stunDur > 0) target.stunTimer = Math.max(target.stunTimer, stunDur);

      if (target.shield > 0) {
        const absorbed = Math.min(target.shield, dmg);
        target.shield -= absorbed;
        dmg -= absorbed;
      }

      target.hp = Math.max(0, target.hp - dmg);
      this.addDamageNumber(target.x, target.y - 26, dmg, dmgKind);
      this.addEffect('hit', target.x, target.y, 28, dmgKind === 'magic' ? '#f97316' : '#f8fafc', 0.18);

      if (attacker.bonusLifesteal > 0 && dmg > 0) {
        this.healHero(attacker, Math.round(dmg * attacker.bonusLifesteal));
      }

      if (target.hp <= 0) {
        this.handleHeroDeath(target, attacker);
      }
      return dmg;
    }

    if (kind === 'minion') {
      const m = this.minions.find((x) => x.id === targetId && x.hp > 0);
      if (!m) return 0;
      m.hp -= rawDamage;
      m.hitFlash = 1;
      this.addDamageNumber(m.x, m.y - 18, rawDamage, dmgKind);
      if (attacker.bonusLifesteal > 0) {
        this.healHero(attacker, Math.round(rawDamage * attacker.bonusLifesteal * 0.6));
      }
      if (m.hp <= 0) {
        const gold = m.kind === 'melee' ? 52 : 62;
        this.grantRewards(attacker, gold, 65);
        this.addDamageNumber(m.x, m.y - 28, gold, 'gold');
      }
      return rawDamage;
    }

    if (kind === 'creep') {
      const c = this.creeps.find((x) => x.id === targetId && x.alive);
      if (!c) return 0;
      c.hp -= rawDamage;
      c.hitFlash = 1;
      c.aggroId = attacker.id;
      this.addDamageNumber(c.x, c.y - 26, rawDamage, dmgKind);
      if (attacker.bonusLifesteal > 0) {
        this.healHero(attacker, Math.round(rawDamage * attacker.bonusLifesteal));
      }
      if (c.hp <= 0) {
        c.alive = false;
        c.respawnTimer = c.kind === 'lord' ? 75 : 42;
        c.aggroId = null;
        const gold = c.kind === 'lord' ? 320 : 140;
        const xp = c.kind === 'lord' ? 300 : 150;
        this.grantRewards(attacker, gold, xp);
        attacker.buffTimer = Math.max(attacker.buffTimer, c.kind === 'lord' ? 18 : 12);
        this.healHero(attacker, Math.round(attacker.maxHp * 0.25));
        this.addDamageNumber(c.x, c.y - 36, gold, 'gold');
        if (c.kind === 'lord') {
          for (const ally of this.heroes.values()) {
            if (ally.team === attacker.team) {
              ally.gold += 180;
              ally.buffTimer = Math.max(ally.buffTimer, 14);
            }
          }
          this.pendingAnnouncements.push({
            id: this.uid('ann'),
            title: 'SANCTUARY LORD SLAIN!',
            subtitle: `${attacker.name} empowered the ${attacker.team === 'blue' ? 'Azure' : 'Crimson'} Legion`,
            tone: 'lord',
            team: attacker.team,
          });
        }
      }
      return rawDamage;
    }

    if (kind === 'turret') {
      const t = this.turrets.find((x) => x.id === targetId && x.alive);
      if (!t) return 0;
      // Backdoor protection if no allied minions nearby
      const hasMinions = this.minions.some((m) => m.team === attacker.team && dist(m.x, m.y, t.x, t.y) < t.range + 40);
      const dmg = Math.round(rawDamage * (hasMinions ? 1 : 0.45));
      t.hp = Math.max(0, t.hp - dmg);
      t.hitFlash = 1;
      this.addDamageNumber(t.x, t.y - 44, dmg, dmgKind);
      if (t.hp <= 0) {
        this.handleTurretDestroyed(t, attacker.team, attacker.name);
      }
      return dmg;
    }
    return 0;
  }

  private applyNonHeroDamage(
    sourceTeam: Team | null,
    kind: 'hero' | 'minion' | 'turret' | 'creep',
    targetId: string,
    damage: number,
  ): void {
    if (kind === 'hero') {
      const target = this.heroes.get(targetId);
      if (!target || !target.alive) return;
      let dmg = damage;
      target.hitFlash = 1;
      target.recalling = false;
      target.recallProgress = 0;
      if (target.shield > 0) {
        const absorbed = Math.min(target.shield, dmg);
        target.shield -= absorbed;
        dmg -= absorbed;
      }
      target.hp = Math.max(0, target.hp - dmg);
      this.addDamageNumber(target.x, target.y - 24, dmg, 'phys');
      if (target.hp <= 0) {
        // Credit recent enemy hero attacker if any
        let credit: InternalHero | null = null;
        let latest = -1;
        for (const [aid, ts] of target.lastHitBy.entries()) {
          if (this.matchTime - ts < 8 && ts > latest) {
            const candidate = this.heroes.get(aid);
            if (candidate && candidate.team !== target.team) {
              credit = candidate;
              latest = ts;
            }
          }
        }
        this.handleHeroDeath(target, credit);
      }
    } else if (kind === 'minion') {
      const m = this.minions.find((x) => x.id === targetId && x.hp > 0);
      if (m) {
        m.hp -= damage;
        m.hitFlash = 1;
      }
    } else if (kind === 'turret') {
      const t = this.turrets.find((x) => x.id === targetId && x.alive);
      if (t) {
        t.hp = Math.max(0, t.hp - damage);
        t.hitFlash = 1;
        if (t.hp <= 0) {
          this.handleTurretDestroyed(t, sourceTeam ?? (t.team === 'blue' ? 'red' : 'blue'), 'Minions');
        }
      }
    }
  }

  private handleHeroDeath(victim: InternalHero, killer: InternalHero | null): void {
    victim.alive = false;
    victim.deaths++;
    victim.killStreak = 0;
    victim.respawnTimer = clamp(6 + victim.level * 1.3, 7, 22);
    victim.recalling = false;
    victim.recallProgress = 0;
    this.addEffect('turret_boom', victim.x, victim.y, 72, victim.team === 'blue' ? '#38bdf8' : '#ef4444', 0.45);

    if (killer) {
      killer.kills++;
      killer.killStreak++;
      if (killer.team === 'blue') this.blueKills++;
      else this.redKills++;

      const bounty = 220 + (this.firstBloodDone ? 0 : 120);
      this.grantRewards(killer, bounty, 210);
      this.addDamageNumber(victim.x, victim.y - 38, bounty, 'gold');

      // Assists
      for (const [aid, ts] of victim.lastHitBy.entries()) {
        if (aid !== killer.id && this.matchTime - ts < 9) {
          const assister = this.heroes.get(aid);
          if (assister && assister.team === killer.team) {
            assister.assists++;
            this.grantRewards(assister, 95, 110);
          }
        }
      }

      if (!this.firstBloodDone) {
        this.firstBloodDone = true;
        this.pendingAnnouncements.push({
          id: this.uid('ann'),
          title: 'FIRST BLOOD!',
          subtitle: `${killer.name} eliminated ${victim.name}`,
          tone: 'streak',
          team: killer.team,
        });
      } else if (killer.killStreak >= 2) {
        const titles: Record<number, string> = {
          2: 'DOUBLE KILL!',
          3: 'TRIPLE KILL!',
          4: 'MANIAC!',
          5: 'SAVAGE!',
        };
        const title = titles[Math.min(5, killer.killStreak)] ?? 'UNSTOPPABLE!';
        this.pendingAnnouncements.push({
          id: this.uid('ann'),
          title,
          subtitle: `${killer.name} is dominating the arena`,
          tone: 'streak',
          team: killer.team,
        });
      } else {
        this.pendingAnnouncements.push({
          id: this.uid('ann'),
          title: 'HERO SLAIN',
          subtitle: `${killer.name} defeated ${victim.name}`,
          tone: 'kill',
          team: killer.team,
        });
      }
    } else {
      if (victim.team === 'blue') this.redKills++;
      else this.blueKills++;
    }
    victim.lastHitBy.clear();
  }

  private handleTurretDestroyed(turret: InternalTurret, byTeam: Team, killerName: string): void {
    turret.alive = false;
    turret.targetId = null;
    this.addEffect('turret_boom', turret.x, turret.y, turret.tier === 3 ? 190 : 125, '#fbbf24', 0.85);

    for (const h of this.heroes.values()) {
      if (h.team === byTeam) {
        this.grantRewards(h, turret.tier === 3 ? 500 : 180, 140);
      }
    }

    if (turret.tier === 3) {
      this.phase = 'ended';
      this.winner = byTeam;
      this.pendingAnnouncements.push({
        id: this.uid('ann'),
        title: byTeam === 'blue' ? 'BLUE VICTORY!' : 'RED VICTORY!',
        subtitle: `${killerName} shattered the Sanctuary Crystal`,
        tone: 'victory',
        team: byTeam,
      });
    } else {
      this.pendingAnnouncements.push({
        id: this.uid('ann'),
        title: 'TURRET DESTROYED!',
        subtitle: `${turret.lane.toUpperCase()} lane tower fell to ${killerName}`,
        tone: 'turret',
        team: byTeam,
      });
    }
  }

  private grantRewards(hero: InternalHero, gold: number, xp: number): void {
    hero.gold += gold;
    if (hero.level >= 15) return;
    hero.xp += xp;
    while (hero.xp >= hero.xpToNext && hero.level < 15) {
      hero.xp -= hero.xpToNext;
      hero.level++;
      hero.xpToNext = Math.round(140 + hero.level * 65);
      const def = HEROES[hero.heroId];
      hero.maxHp = def.maxHp + (hero.level - 1) * def.hpPerLevel + hero.bonusHp;
      hero.hp = Math.min(hero.maxHp, hero.hp + def.hpPerLevel + 160);
      hero.mana = Math.min(hero.maxMana, hero.mana + 120);
      this.addEffect('levelup', hero.x, hero.y, 64, '#fbbf24', 0.55);
    }
  }

  private healHero(hero: InternalHero, amount: number): void {
    if (amount <= 0 || !hero.alive) return;
    hero.hp = Math.min(hero.maxHp, hero.hp + amount);
    this.addDamageNumber(hero.x, hero.y - 26, amount, 'heal');
  }

  private addEffect(
    kind: EffectEvent['kind'],
    x: number,
    y: number,
    radius: number,
    color: string,
    duration: number,
    angle?: number,
    x2?: number,
    y2?: number,
  ): void {
    this.pendingEffects.push({
      id: this.uid('fx'),
      kind,
      x: Math.round(x),
      y: Math.round(y),
      x2: typeof x2 === 'number' ? Math.round(x2) : undefined,
      y2: typeof y2 === 'number' ? Math.round(y2) : undefined,
      radius: Math.round(radius),
      angle,
      color,
      duration,
      createdAt: this.matchTime,
    });
  }

  private addDamageNumber(x: number, y: number, amount: number, kind: DamageNumberEvent['kind']): void {
    this.pendingDamageNumbers.push({
      id: this.uid('dmg'),
      x: Math.round(x + (Math.random() - 0.5) * 26),
      y: Math.round(y),
      amount: Math.round(amount),
      kind,
    });
  }
}

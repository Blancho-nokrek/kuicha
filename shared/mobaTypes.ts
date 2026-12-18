export type Team = 'blue' | 'red';

export type HeroId = 'kaelen' | 'lyra' | 'ignis' | 'bram' | 'vex';

export type HeroRole = 'Fighter' | 'Marksman' | 'Mage' | 'Tank' | 'Assassin';

export type AimType = 'line' | 'cone' | 'aoe' | 'self' | 'dash';

export interface SkillDef {
  key: 's1' | 's2' | 'ult';
  name: string;
  description: string;
  cooldown: number;
  manaCost: number;
  range: number;
  radius: number;
  damage: number;
  aimType: AimType;
  color: string;
  icon: 'sword' | 'whirl' | 'dragon' | 'arrow' | 'frost' | 'beam' | 'fireball' | 'ring' | 'meteor' | 'slam' | 'shield' | 'vortex' | 'daggers' | 'blink' | 'eclipse';
}

export interface HeroDef {
  id: HeroId;
  name: string;
  title: string;
  role: HeroRole;
  accentColor: string;
  secondaryColor: string;
  isMelee: boolean;
  maxHp: number;
  hpPerLevel: number;
  maxMana: number;
  attackDamage: number;
  adPerLevel: number;
  attackRange: number;
  attackCooldown: number;
  moveSpeed: number;
  armor: number;
  skills: {
    s1: SkillDef;
    s2: SkillDef;
    ult: SkillDef;
  };
}

export interface ItemDef {
  id: string;
  name: string;
  cost: number;
  summary: string;
  category: 'attack' | 'magic' | 'defense' | 'movement';
  color: string;
  bonusAd?: number;
  bonusHp?: number;
  bonusSpeed?: number;
  bonusCdr?: number; // 0..0.35
  bonusLifesteal?: number; // 0..0.3
  bonusArmor?: number;
  bonusAttackSpeed?: number; // 0..0.5
}

export interface MapObstacle {
  id: string;
  x: number;
  y: number;
  r: number;
  kind: 'cliff' | 'pillar';
}

export interface MapBrush {
  id: string;
  x: number;
  y: number;
  rx: number;
  ry: number;
  angle: number;
}

export interface LobbyPlayer {
  id: string;
  name: string;
  team: Team;
  heroId: HeroId;
  ready: boolean;
  isBot: boolean;
  isHost: boolean;
}

export interface PublicRoomInfo {
  code: string;
  phase: 'lobby' | 'playing' | 'ended';
  humanCount: number;
  maxHumans: number;
  hostName: string;
  matchTime: number;
}

export interface HeroState {
  id: string;
  name: string;
  team: Team;
  heroId: HeroId;
  isBot: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  facing: number;
  hp: number;
  maxHp: number;
  mana: number;
  maxMana: number;
  shield: number;
  level: number;
  xp: number;
  xpToNext: number;
  gold: number;
  kills: number;
  deaths: number;
  assists: number;
  alive: boolean;
  respawnTimer: number;
  inBrush: boolean;
  recalling: boolean;
  recallProgress: number;
  stunTimer: number;
  slowTimer: number;
  buffTimer: number; // ult / speed surge
  regenTimer: number;
  cd: {
    atk: number;
    s1: number;
    s2: number;
    ult: number;
    flicker: number;
    regen: number;
  };
  maxCd: {
    s1: number;
    s2: number;
    ult: number;
    flicker: number;
    regen: number;
  };
  items: string[];
  killStreak: number;
  attackAnim: number; // 0..1
  hitFlash: number; // 0..1
}

export interface TurretState {
  id: string;
  team: Team;
  lane: 'top' | 'mid' | 'bot' | 'base';
  tier: 1 | 2 | 3; // 3 = Base Crystal (Nexus)
  x: number;
  y: number;
  hp: number;
  maxHp: number;
  range: number;
  alive: boolean;
  targetId: string | null;
  hitFlash: number;
}

export interface MinionState {
  id: string;
  team: Team;
  lane: 'top' | 'mid' | 'bot';
  kind: 'melee' | 'ranged';
  x: number;
  y: number;
  facing: number;
  hp: number;
  maxHp: number;
  hitFlash: number;
}

export interface JungleCreepState {
  id: string;
  kind: 'blue_buff' | 'red_buff' | 'lord';
  name: string;
  x: number;
  y: number;
  homeX: number;
  homeY: number;
  hp: number;
  maxHp: number;
  alive: boolean;
  respawnTimer: number;
  hitFlash: number;
}

export interface ProjectileState {
  id: string;
  team: Team;
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  color: string;
  kind: 'arrow' | 'orb' | 'turret' | 'fireball' | 'dagger' | 'minion' | 'pierce' | 'fissure';
}

export interface EffectEvent {
  id: string;
  kind:
    | 'slash'
    | 'whirl'
    | 'slam'
    | 'beam'
    | 'nova'
    | 'meteor'
    | 'vortex'
    | 'blink'
    | 'hit'
    | 'levelup'
    | 'recall'
    | 'turret_boom'
    | 'heal'
    | 'eclipse';
  x: number;
  y: number;
  x2?: number;
  y2?: number;
  radius: number;
  angle?: number;
  color: string;
  duration: number;
  createdAt: number;
}

export interface DamageNumberEvent {
  id: string;
  x: number;
  y: number;
  amount: number;
  kind: 'phys' | 'magic' | 'crit' | 'heal' | 'gold';
}

export interface AnnouncerEvent {
  id: string;
  title: string;
  subtitle: string;
  tone: 'kill' | 'streak' | 'turret' | 'lord' | 'victory' | 'defeat';
  team?: Team;
}

export interface MatchSnapshot {
  tick: number;
  matchTime: number;
  phase: 'playing' | 'ended';
  winner: Team | null;
  blueKills: number;
  redKills: number;
  blueTurrets: number;
  redTurrets: number;
  heroes: HeroState[];
  turrets: TurretState[];
  minions: MinionState[];
  creeps: JungleCreepState[];
  projectiles: ProjectileState[];
  effects: EffectEvent[];
  damageNumbers: DamageNumberEvent[];
  announcements: AnnouncerEvent[];
}

export type ClientMessage =
  | { type: 'list_rooms' }
  | { type: 'quick_match'; playerName: string }
  | { type: 'create_room'; playerName: string; teamSize: 3 | 5 }
  | { type: 'join_room'; code: string; playerName: string }
  | { type: 'leave_room' }
  | { type: 'lobby_select_hero'; heroId: HeroId }
  | { type: 'lobby_switch_team'; team: Team }
  | { type: 'lobby_toggle_ready' }
  | { type: 'lobby_start_match' }
  | { type: 'rematch' }
  | { type: 'input_move'; dx: number; dy: number }
  | { type: 'input_attack'; targetMode?: 'auto' | 'minion' | 'turret' }
  | { type: 'input_skill'; skill: 's1' | 's2' | 'ult'; angle: number; distRatio: number; autoAim?: boolean }
  | { type: 'input_spell'; spell: 'recall' | 'regen' | 'flicker'; angle?: number }
  | { type: 'buy_item'; itemId: string }
  | { type: 'ping'; ts: number };

export type ServerMessage =
  | { type: 'connected'; playerId: string; onlineCount: number }
  | { type: 'rooms_list'; rooms: PublicRoomInfo[]; onlineCount: number }
  | {
      type: 'lobby_state';
      code: string;
      phase: 'lobby' | 'playing' | 'ended';
      teamSize: 3 | 5;
      players: LobbyPlayer[];
      countdown: number | null;
      myPlayerId: string;
    }
  | { type: 'match_state'; snapshot: MatchSnapshot; myPlayerId: string }
  | { type: 'error'; message: string }
  | { type: 'pong'; ts: number };

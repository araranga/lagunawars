import { Room, Client } from '@colyseus/core';
import { CONFIG, type Loadout, type PlayerInput, type Team } from '@lagunawars/shared';
import { ArenaEngine, blankInput, TICK_DT } from './engine.js';
import { computeBotInput, botPersonalityName } from './bot.js';
import { DEFAULT_LOADOUTS, validateLoadout } from './loadout.js';

const TEAM_SIZE = 5;
const BOT_NAMES = ['Garrick', 'Brynn', 'Kael', 'Sera', 'Doran', 'Mira', 'Talon', 'Vessa', 'Orin', 'Rook'];

interface ClientMeta {
  team: Team;
  slot: number;
  loadout: Loadout;
}

export class ArenaRoom extends Room {
  maxClients = 10;
  private engine = new ArenaEngine();
  private clientMeta = new Map<string, ClientMeta>();
  private botInputs = new Map<string, PlayerInput>();
  private loop: NodeJS.Timeout | null = null;
  private effectsSent = false;

  onCreate(_options: any) {
    this.engine.resetLobby();
    let acc = 0;
    let last = Date.now();
    this.onMessage('input', (client, message) => this.handleMessage(client, 'input', message));
    this.onMessage('set_loadout', (client, message) => this.handleMessage(client, 'set_loadout', message));
    this.onMessage('start', (client, message) => this.handleMessage(client, 'start', message));
    this.onMessage('rematch', (client, message) => this.handleMessage(client, 'rematch', message));

    this.loop = setInterval(() => {
      const now = Date.now();
      const elapsed = Math.min(0.25, (now - last) / 1000);
      last = now;
      if (this.engine.phase !== 'playing') {
        this.broadcast('state', this.engine.snapshot(true));
        return;
      }
      acc += elapsed;
      while (acc >= TICK_DT) {
        this.updateBots();
        this.engine.step(TICK_DT);
        acc -= TICK_DT;
      }
      // Send effect events on the tick they occurred, then clear via snapshot(includeEffects=true) every tick
      this.broadcast('state', this.engine.snapshot(true));
      this.effectsSent = true;
    }, 1000 / CONFIG.game.match.tickRate);
  }

  onJoin(client: Client, options: any) {
    const requestedTeam: Team = options?.team === 'red' ? 'red' : 'blue';
    const counts = { blue: 0, red: 0 };
    for (const meta of this.clientMeta.values()) counts[meta.team]++;
    const team: Team = requestedTeam === 'red' && counts.red < TEAM_SIZE ? 'red'
      : counts.blue < TEAM_SIZE ? 'blue' : 'red';

    let loadout: Loadout = DEFAULT_LOADOUTS.warrior;
    if (options?.loadout) {
      const check = validateLoadout(options.loadout);
      if (check.ok) loadout = check.loadout;
    }
    const slot = team === 'blue' ? counts.blue : counts.red;
    const name = typeof options?.name === 'string' && options.name.trim()
      ? options.name.trim().slice(0, 16)
      : `Player ${slot + 1}`;

    this.clientMeta.set(client.sessionId, { team, slot, loadout });
    this.engine.addHero(client.sessionId, name, team, false, loadout);
    this.fillBots();
    client.send('welcome', { id: client.sessionId, team, slot, loadout });
    this.broadcast('state', this.engine.snapshot(false));
  }

  private handleMessage(client: Client, type: string, message: any) {
    if (type === 'input') {
      const m = message as PlayerInput;
      if (!m || typeof m.seq !== 'number') return;
      this.engine.setInput(client.sessionId, {
        seq: m.seq,
        moveX: clampNum(m.moveX),
        moveZ: clampNum(m.moveZ),
        aimX: Number.isFinite(m.aimX) ? m.aimX : 0,
        aimZ: Number.isFinite(m.aimZ) ? m.aimZ : 0,
        attack: Boolean(m.attack),
        skills: [Boolean(m.skills?.[0]), Boolean(m.skills?.[1]), Boolean(m.skills?.[2])],
      });
      return;
    }
    if (type === 'set_loadout') {
      if (this.engine.phase === 'playing') return; // locked at match start
      const check = validateLoadout(message);
      if (!check.ok) {
        client.send('error', { message: check.error });
        return;
      }
      const meta = this.clientMeta.get(client.sessionId);
      if (!meta) return;
      meta.loadout = check.loadout;
      const hero = this.engine.getHero(client.sessionId);
      if (hero) {
        this.engine.removeHero(client.sessionId);
        this.engine.addHero(client.sessionId, hero.name, meta.team, false, check.loadout);
      }
      client.send('loadout_ok', { loadout: check.loadout });
      this.broadcast('state', this.engine.snapshot(false));
      return;
    }
    if (type === 'start') {
      this.fillBots();
      this.engine.startMatch();
      this.broadcast('match_start', { tickDt: TICK_DT });
      this.broadcast('state', this.engine.snapshot(true));
      return;
    }
    if (type === 'rematch') {
      this.engine.resetLobby();
      this.fillBots();
      this.broadcast('state', this.engine.snapshot(false));
    }
  }

  onLeave(client: Client) {
    this.clientMeta.delete(client.sessionId);
    this.engine.removeHero(client.sessionId);
    this.botInputs.delete(client.sessionId);
    this.fillBots();
  }

  onDispose() {
    if (this.loop) clearInterval(this.loop);
  }

  /** Fill empty slots with AI bots so a single browser can test immediately. */
  private fillBots() {
    const counts = { blue: 0, red: 0 };
    for (const meta of this.clientMeta.values()) counts[meta.team]++;
    const usedNames = new Set(this.engine.allHeroes().map(h => h.name));
    const loadoutKeys = Object.keys(DEFAULT_LOADOUTS);

    for (const team of ['blue', 'red'] as Team[]) {
      const need = TEAM_SIZE - counts[team];
      for (let i = counts[team]; i < TEAM_SIZE; i++) {
        const id = `bot_${team}_${i}`;
        if (this.engine.getHero(id)) continue;
        const name = BOT_NAMES.find(n => !usedNames.has(n)) ?? `${team} Bot ${i + 1}`;
        usedNames.add(name);
        const key = loadoutKeys[(i + (team === 'red' ? 2 : 0)) % loadoutKeys.length];
        this.engine.addHero(id, name, team, true, DEFAULT_LOADOUTS[key]);
        this.botInputs.set(id, blankInput());
        void need;
      }
    }
  }

  private updateBots() {
    const world = this.engine.botWorld();
    for (const hero of world.heroes) {
      if (!hero.isBot) continue;
      const slot = Number(hero.id.split('_').pop() ?? 0);
      const input = computeBotInput(hero, world, slot);
      this.engine.setInput(hero.id, input);
      this.botInputs.set(hero.id, input);
      void botPersonalityName;
    }
  }
}

function clampNum(v: unknown): number {
  const n = Number(v);
  if (!Number.isFinite(n)) return 0;
  return Math.max(-1, Math.min(1, n));
}

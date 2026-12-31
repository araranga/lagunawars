import { ACTIVE_SKILL_COST_CAP, CONFIG, getSkill, getWeapon, type HeroState, type Loadout, type Snapshot, type Team } from '@lagunawars/shared';
import { sound } from './sound';

const { weapons, skills, passives, game } = CONFIG;

export interface UiCallbacks {
  onStart(): void;
  onRematch(): void;
  onLoadoutChange(loadout: Loadout, team: Team, name: string): void;
}

export class Ui {
  private hud = document.getElementById('hud')!;
  private overlay = document.getElementById('overlay')!;
  private toastEl = document.getElementById('toast')!;
  private toastTimer: number | null = null;
  private localId = '';
  private lastPhase = '';
  private loadout: Loadout = {
    weaponId: 'sword',
    activeSkillIds: [1, 31, 11],
    passiveIds: [1, 2],
    stats: { STR: 16, AGI: 8, INT: 6 },
  };
  private team: Team = 'blue';
  private name = '';
  private error = '';
  private callbacks: UiCallbacks;

  constructor(callbacks: UiCallbacks) {
    this.callbacks = callbacks;
  }

  setLocal(id: string, team: Team, loadout: Loadout, name: string) {
    this.localId = id;
    this.team = team;
    this.loadout = loadout;
    this.name = name;
  }

  toast(msg: string) {
    this.toastEl.textContent = msg;
    this.toastEl.classList.add('show');
    if (this.toastTimer) window.clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => this.toastEl.classList.remove('show'), 2200);
  }

  showLoadout(error = '') {
    this.error = error;
    this.overlay.classList.remove('hidden');
    this.renderLoadout();
  }

  hideOverlay() {
    this.overlay.classList.add('hidden');
  }

  private renderLoadout() {
    const l = this.loadout;
    const cost = l.activeSkillIds.reduce((s, id) => s + (getSkill(id)?.cost ?? 0), 0);
    const validStats = l.stats.STR >= 5 && l.stats.STR <= 20 && l.stats.AGI >= 5 && l.stats.AGI <= 20 && l.stats.INT >= 5 && l.stats.INT <= 20
      && l.stats.STR + l.stats.AGI + l.stats.INT === 30;
    const ready = l.activeSkillIds.length === 3 && cost <= ACTIVE_SKILL_COST_CAP && l.passiveIds.length === 2 && validStats;

    const weaponCards = weapons.map(w => `
      <div class="card ${l.weaponId === w.id ? 'sel' : ''}" data-w="${w.id}">
        <div class="name">${w.name}</div>
        <div class="meta">${w.stat} · ${w.attacksPerSecond}/s · ${w.damage} dmg</div>
        <div class="meta">${w.special}</div>
      </div>`).join('');

    const skillCards = skills.map(s => {
      const sel = l.activeSkillIds.includes(s.id);
      return `<div class="card ${sel ? 'sel' : ''}" data-s="${s.id}">
        <div class="name">${s.name}</div>
        <div class="meta">${s.category} · ${s.cost} pts · ${s.cooldown}s</div>
        <div class="meta">${s.effect}</div>
      </div>`;
    }).join('');

    const passiveCards = passives.map(p => `
      <div class="card ${l.passiveIds.includes(p.id) ? 'sel' : ''}" data-p="${p.id}">
        <div class="name">${p.name}</div>
        <div class="meta">${p.effect}</div>
      </div>`).join('');

    const statRow = (['STR', 'AGI', 'INT'] as const).map(k => `
      <div class="stat-box">
        <span>${k}</span>
        <button data-stat="${k}" data-d="-1">−</button>
        <span class="val">${l.stats[k]}</span>
        <button data-stat="${k}" data-d="1">+</button>
      </div>`).join('');

    this.overlay.innerHTML = `
      <div class="panel">
        <h1>LagunaWars</h1>
        <div class="subtitle">5v5 single-lane arena · no leveling — all 3 equipped skills unlocked from match start · bots fill empty slots</div>
        <div class="actions" style="margin: 0 0 10px; align-items: center; justify-content: space-between;">
          <div style="display:flex; gap:10px; align-items:center;">
            <span class="info">Team:</span>
            <button class="btn secondary ${this.team === 'blue' ? '' : 'secondary'}" id="team-btn" style="padding:6px 14px;">${this.team === 'blue' ? 'BLUE' : 'RED'}</button>
            <input id="name-input" placeholder="Your name" value="${escapeHtml(this.name)}" maxlength="16"
              style="background:#172536;border:1px solid #2b3e56;color:#e8eef5;border-radius:7px;padding:7px 10px;font-size:13px;" />
          </div>
          <button class="btn secondary" id="sound-btn" style="padding:6px 14px;">Sound: ${sound.enabled ? 'ON' : 'OFF'}</button>
        </div>

        <h2>Weapon (choose 1)</h2>
        <div class="grid" id="weapon-grid">${weaponCards}</div>

        <h2>Active skills — choose 3 (cost ${cost} / ${ACTIVE_SKILL_COST_CAP})</h2>
        <div class="grid" id="skill-grid">${skillCards}</div>

        <h2>Passive skills (choose 2)</h2>
        <div class="grid" id="passive-grid">${passiveCards}</div>

        <h2>Stats (30 points · 5–20 each)</h2>
        <div class="stats-row">${statRow}<span class="info">STR: +${game.hero.strHpPerPoint} HP &amp; +1% STR weapon dmg/pt · AGI: +2% atk spd, +0.5% move, +1% AGI dmg/pt · INT: +2% skill/staff dmg, -1% CD/pt</span></div>

        ${this.error ? `<div class="error">${escapeHtml(this.error)}</div>` : ''}
        <div class="actions">
          <button class="btn" id="start-btn" ${ready ? '' : 'disabled'}>Start Match (with AI bots)</button>
          <span class="info">WASD move · Mouse aim · Left click attack · Q / E / R skills</span>
        </div>
      </div>`;

    this.overlay.querySelectorAll<HTMLElement>('[data-w]').forEach(el => el.onclick = () => {
      sound.ui();
      this.loadout.weaponId = el.dataset.w!;
      this.pushLoadout();
    });
    this.overlay.querySelectorAll<HTMLElement>('[data-s]').forEach(el => el.onclick = () => {
      sound.ui();
      const id = Number(el.dataset.s);
      const idx = this.loadout.activeSkillIds.indexOf(id);
      if (idx >= 0) this.loadout.activeSkillIds.splice(idx, 1);
      else if (this.loadout.activeSkillIds.length < 3) this.loadout.activeSkillIds.push(id);
      else this.loadout.activeSkillIds = [...this.loadout.activeSkillIds.slice(1), id];
      const newCost = this.loadout.activeSkillIds.reduce((s, sid) => s + (getSkill(sid)?.cost ?? 0), 0);
      if (newCost > ACTIVE_SKILL_COST_CAP) {
        this.loadout.activeSkillIds.pop();
        this.error = `Active skill cost would exceed ${ACTIVE_SKILL_COST_CAP}`;
      } else this.error = '';
      this.pushLoadout();
    });
    this.overlay.querySelectorAll<HTMLElement>('[data-p]').forEach(el => el.onclick = () => {
      sound.ui();
      const id = Number(el.dataset.p);
      const idx = this.loadout.passiveIds.indexOf(id);
      if (idx >= 0) this.loadout.passiveIds.splice(idx, 1);
      else if (this.loadout.passiveIds.length < 2) this.loadout.passiveIds.push(id);
      else this.loadout.passiveIds = [this.loadout.passiveIds[1], id];
      this.pushLoadout();
    });
    this.overlay.querySelectorAll<HTMLElement>('[data-stat]').forEach(el => el.onclick = () => {
      sound.ui();
      const k = el.dataset.stat as 'STR' | 'AGI' | 'INT';
      const d = Number(el.dataset.d);
      const next = this.loadout.stats[k] + d;
      const otherSum = 30 - this.loadout.stats[k];
      if (next >= 5 && next <= 20 && otherSum >= 10 && otherSum <= 25) {
        this.loadout.stats[k] = next;
        this.pushLoadout();
      }
    });
    this.overlay.querySelector<HTMLButtonElement>('#team-btn')!.onclick = () => {
      sound.ui();
      this.team = this.team === 'blue' ? 'red' : 'blue';
      this.pushLoadout();
    };
    const nameInput = this.overlay.querySelector<HTMLInputElement>('#name-input')!;
    nameInput.onchange = () => { this.name = nameInput.value.trim().slice(0, 16); this.pushLoadout(); };
    this.overlay.querySelector<HTMLButtonElement>('#sound-btn')!.onclick = () => {
      sound.enabled = !sound.enabled;
      sound.ui();
      this.pushLoadout();
    };
    this.overlay.querySelector<HTMLButtonElement>('#start-btn')!.onclick = () => {
      sound.unlock();
      sound.ui();
      this.callbacks.onStart();
    };
  }

  private pushLoadout() {
    this.callbacks.onLoadoutChange(this.loadout, this.team, this.name);
    this.renderLoadout();
  }

  showEnd(snap: Snapshot) {
    this.overlay.classList.remove('hidden');
    const won = snap.winner === this.hero()?.team;
    this.overlay.innerHTML = `
      <div class="panel" style="text-align:center; max-width:520px;">
        <h1 style="color:${snap.winner === 'blue' ? '#69a6ff' : '#ff6b6b'}">${snap.winner?.toUpperCase()} TEAM WINS</h1>
        <div class="subtitle">${won ? 'Victory!' : 'Defeat.'} Core destroyed at ${formatTime(snap.time)} · Wave ${snap.wave}</div>
        <div id="scoreboard" style="text-align:left; margin:16px 0;"></div>
        <button class="btn" id="rematch-btn">Play Again</button>
      </div>`;
    const rows = snap.heroes.map(h => `<div style="display:flex;justify-content:space-between;padding:5px 8px;border-bottom:1px solid #223146;font-size:13px;">
      <span class="${h.team}">${h.name}${h.isBot ? ' (AI)' : ''}</span>
      <span>${getWeapon(h.loadout.weaponId).name}</span>
      <span>${h.kills} K / ${h.deaths} D / ${Math.round(h.damageDealt)} DMG</span>
    </div>`).join('');
    this.overlay.querySelector('#scoreboard')!.innerHTML = rows;
    this.overlay.querySelector<HTMLButtonElement>('#rematch-btn')!.onclick = () => {
      sound.ui();
      this.callbacks.onRematch();
    };
  }

  private hero(): HeroState | undefined {
    return this.lastHero;
  }
  private lastHero: HeroState | undefined;

  renderHud(snap: Snapshot) {
    const local = snap.heroes.find(h => h.id === this.localId);
    this.lastHero = local;
    if (snap.phase !== this.lastPhase) {
      this.lastPhase = snap.phase;
      if (snap.phase === 'ended') {
        this.showEnd(snap);
        if (snap.winner === local?.team) sound.win(); else sound.lose();
      } else if (snap.phase === 'playing') {
        this.hideOverlay();
      }
    }
    if (snap.phase !== 'playing' || !local) return;

    const blueCore = snap.structures.find(s => s.id === 'blue_core');
    const redCore = snap.structures.find(s => s.id === 'red_core');
    const blueCorePct = blueCore ? Math.max(0, (blueCore.hp / blueCore.maxHp) * 100) : 0;
    const redCorePct = redCore ? Math.max(0, (redCore.hp / redCore.maxHp) * 100) : 0;

    const skillSlots = local.loadout.activeSkillIds.map((id, i) => {
      const def = getSkill(id)!;
      const cd = local.skillCooldowns[i];
      return `<div class="slot ${cd <= 0 ? 'ready' : ''}">
        <span class="key">${['Q', 'E', 'R'][i]}</span>
        <span>${def.name}</span>
        <span class="cost">${def.cost}</span>
        ${cd > 0 ? `<div class="cd">${cd.toFixed(1)}</div>` : ''}
      </div>`;
    }).join('');

    this.hud.innerHTML = `
      <div class="topbar">
        <span class="team-score blue">BLUE ${Math.round(blueCorePct)}%</span>
        <span class="timer">${formatTime(snap.time)} · Wave ${snap.wave} · next ${Math.ceil(snap.nextWaveIn)}s</span>
        <span class="team-score red">${Math.round(redCorePct)}% RED</span>
        <span class="info">${snap.heroes.filter(h => h.team === local.team).length}v${snap.heroes.filter(h => h.team !== local.team).length}</span>
      </div>
      <div class="bottom">
        <div class="hpbar-wrap">
          <div class="hpbar-label"><span>${escapeHtml(local.name)} · ${getWeapon(local.loadout.weaponId).name}</span><span>${Math.ceil(local.hp)} / ${Math.round(local.maxHp)} HP${local.shield > 0 ? ` (+${Math.round(local.shield)})` : ''}</span></div>
          <div class="hpbar-track">
            <div class="hpbar-fill" style="width:${Math.max(0, (local.hp / local.maxHp) * 100)}%"></div>
            <div class="hpbar-shield" style="width:${Math.min(100, (local.shield / local.maxHp) * 100)}%"></div>
          </div>
        </div>
        <div class="skillbar">${skillSlots}<div class="slot attack"><span class="key">LMB</span><span>Attack</span></div></div>
        <div class="controls-hint">WASD move · Mouse aim · LMB attack · Q/E/R skills · M mute</div>
      </div>
      ${local.alive ? '' : `<div class="respawn">Respawning in ${Math.max(0, local.respawnAt - snap.time).toFixed(1)}s</div>`}`;
  }
}

function formatTime(t: number): string {
  const m = Math.floor(t / 60);
  const s = Math.floor(t % 60);
  return `${m}:${s.toString().padStart(2, '0')}`;
}

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
}

const CONFIG = {
  API_BASE: 'https://db.ygoprodeck.com/api/v7',
  INITIAL_LP: 8000,
  HAND_SIZE: 5,
  DECK_SIZE: 20,
  MONSTER_ZONES: 5,
  SPELL_ZONES: 5,
};


const CardService = {
  async fetchRandomCards(count = 60) {
    const res = await fetch(`${CONFIG.API_BASE}/cardinfo.php?type=Normal%20Monster,Effect%20Monster,Spell%20Card,Trap%20Card&num=${count}&offset=${Math.floor(Math.random()*400)}&level=lte5`);
    const data = await res.json();
    return data.data || [];
  },

  normalizeCard(raw) {
    const isMonster = raw.type.includes('Monster');
    const isSpell   = raw.type.includes('Spell');
    return {
      id: raw.id,
      name: raw.name,
      type: isMonster ? 'monster' : (isSpell ? 'spell' : 'trap'),
      atk: raw.atk ?? 0,
      def: raw.def ?? 0,
      desc: raw.desc?.slice(0, 80) + (raw.desc?.length > 80 ? '…' : '') ?? '',
      image: raw.card_images[0]?.image_url_small ?? '',
    };
  },

  buildDeck(cards, size) {
    const shuffled = [...cards].sort(() => Math.random() - 0.5);
    return shuffled.slice(0, size).map(c => ({ ...this.normalizeCard(c), uid: Math.random().toString(36).slice(2) }));
  },
};


const State = {
  allCards: [],
  phase: 'draw', 
  turn: 1,
  isPlayerTurn: true,
  playerLP: CONFIG.INITIAL_LP,
  enemyLP: CONFIG.INITIAL_LP,
  playerDeck: [],
  enemyDeck: [],
  playerHand: [],
  enemyHand: [],
  playerField: { monsters: Array(CONFIG.MONSTER_ZONES).fill(null), spells: Array(CONFIG.SPELL_ZONES).fill(null) },
  enemyField:  { monsters: Array(CONFIG.MONSTER_ZONES).fill(null), spells: Array(CONFIG.SPELL_ZONES).fill(null) },
  selectedHandCard: null,
  selectedFieldCard: null,
  attackMode: false,
  hasSummonedThisTurn: false,
  monstersAttackedThisTurn: new Set(),
};


const Renderer = {
  renderAll() {
    this.renderHand();
    this.renderField();
    this.renderHUD();
    this.renderDeckCounts();
    this.updateButtons();
    this.renderPhases();
  },

  renderHUD() {
    const pPct = (State.playerLP / CONFIG.INITIAL_LP) * 100;
    const ePct = (State.enemyLP / CONFIG.INITIAL_LP) * 100;
    document.getElementById('player-lp').textContent = State.playerLP;
    document.getElementById('enemy-lp').textContent  = State.enemyLP;
    const pBar = document.getElementById('player-lp-bar');
    const eBar = document.getElementById('enemy-lp-bar');
    pBar.style.width = `${Math.max(0, pPct)}%`;
    pBar.className = `lp-fill${pPct < 30 ? ' danger' : ''}`;
    eBar.style.width = `${Math.max(0, ePct)}%`;
    eBar.className = `lp-fill${ePct < 30 ? ' danger' : ''}`;
    document.getElementById('turn-display').textContent =
      `TURNO ${State.turn} — ${State.isPlayerTurn ? 'SUA VEZ' : 'VEZ DO INIMIGO'}`;
  },

  renderPhases() {
    document.querySelectorAll('.phase-badge').forEach(b => {
      b.classList.toggle('current', b.dataset.phase === State.phase);
    });
  },

  renderDeckCounts() {
    document.getElementById('player-deck-count').textContent = State.playerDeck.length;
    document.getElementById('enemy-deck-count').textContent  = State.enemyDeck.length;
    this.renderDeckStack('player-deck-display', State.playerDeck.length);
    this.renderDeckStack('enemy-deck-display',  State.enemyDeck.length);
  },

  renderDeckStack(id, count) {
    const el = document.getElementById(id);
    el.innerHTML = '';
    const layers = Math.min(3, Math.ceil(count / 7));
    for (let i = 0; i < layers; i++) {
      const c = document.createElement('div');
      c.className = 'deck-stack-card';
      c.style.cssText = `bottom:${i*3}px;left:${i*2}px;`;
      el.appendChild(c);
    }
  },

  renderHand() {
    const container = document.getElementById('player-hand');
    container.innerHTML = '';
    State.playerHand.forEach((card, i) => {
      const el = this.createHandCard(card, i);
      container.appendChild(el);
    });
  },

  createHandCard(card, index) {
    const div = document.createElement('div');
    div.className = `hand-card ${card.type}`;
    if (State.selectedHandCard?.uid === card.uid) div.classList.add('selected');
    div.innerHTML = `
      <img src="${card.image}" alt="${card.name}" loading="lazy" onerror="this.src='data:image/svg+xml,<svg xmlns=%22http://www.w3.org/2000/svg%22 width=%2286%22 height=%2252%22><rect width=%22100%25%22 height=%22100%25%22 fill=%22%23111%22/><text x=%2250%25%22 y=%2250%25%22 dominant-baseline=%22middle%22 text-anchor=%22middle%22 font-size=%228%22 fill=%22%23666%22>IMG</text></svg>'">
      <div class="card-info">
        <div class="card-name">${card.name}</div>
        <div class="card-type-badge ${card.type}">${card.type === 'monster' ? 'Monstro' : card.type === 'spell' ? 'Magia' : 'Armadilha'}</div>
        ${card.type === 'monster' ? `<div class="card-atk-def">ATK <span>${card.atk}</span> DEF <span>${card.def}</span></div>` : ''}
      </div>`;
    div.addEventListener('click', () => Game.selectHandCard(card));
    return div;
  },

  renderField() {
    this.renderFieldRow('player-monster-row', State.playerField.monsters, 'monster', true);
    this.renderFieldRow('player-spell-row',   State.playerField.spells,   'spell',   true);
    this.renderFieldRow('enemy-monster-row',  State.enemyField.monsters,  'monster', false);
    this.renderFieldRow('enemy-spell-row',    State.enemyField.spells,    'spell',   false);
  },

  renderFieldRow(id, zone, type, isPlayer) {
    const container = document.getElementById(id);
    container.innerHTML = '';
    zone.forEach((card, i) => {
      const slot = document.createElement('div');
      slot.className = 'card-slot';
      if (!card) {
        slot.innerHTML = `<span class="slot-label">${type === 'monster' ? 'MON' : 'MAG'}</span>`;
        if (isPlayer && State.selectedHandCard && State.isPlayerTurn && State.phase === 'main') {
          const selected = State.selectedHandCard;
          if ((type === 'monster' && selected.type === 'monster') ||
              (type === 'spell'   && selected.type !== 'monster')) {
            slot.classList.add('valid-target');
          }
        }
        if (isPlayer) slot.addEventListener('click', () => Game.placeCard(i, type));
      } else {
        const cardEl = this.createFieldCard(card, i, isPlayer, type);
        slot.appendChild(cardEl);
        if (!isPlayer && State.attackMode) {
          slot.classList.add('valid-target');
          slot.addEventListener('click', () => Game.attackTarget('monster', i));
        }
      }
      container.appendChild(slot);
    });


    if (!isPlayer && State.attackMode) {
      const hasEnemyMonsters = State.enemyField.monsters.some(m => m !== null);
      if (!hasEnemyMonsters) {
        container.addEventListener('click', () => Game.attackDirect(), { once: true });
      }
    }
  },

  createFieldCard(card, index, isPlayer, rowType) {
    const div = document.createElement('div');
    div.className = `card ${card.type}`;
    const isAttacked = !isPlayer && State.attackMode;
    div.innerHTML = `
      <img src="${card.image}" alt="${card.name}" loading="lazy" onerror="this.style.display='none'">
      <div class="card-info">
        <div class="card-name">${card.name}</div>
        <div class="card-type-badge ${card.type}">${card.type}</div>
        ${card.type === 'monster' ? `<div class="card-atk-def">ATK <span>${card.atk}</span></div>` : ''}
      </div>
      <div class="card-tooltip" style="position:absolute;bottom:calc(100% + 8px);left:50%;transform:translateX(-50%);width:180px;">
        <h4>${card.name}</h4>
        <p>${card.desc}</p>
        ${card.type === 'monster' ? `<p style="margin-top:4px;color:var(--gold-dark)">ATK: ${card.atk} / DEF: ${card.def}</p>` : ''}
      </div>`;

    if (isPlayer && State.phase === 'battle' && !State.monstersAttackedThisTurn.has(card.uid)) {
      const isSelected = State.selectedFieldCard?.uid === card.uid;
      if (isSelected) div.classList.add('selected');
      div.addEventListener('click', () => Game.selectFieldCard(card));
    }
    return div;
  },

  updateButtons() {
    const isMain   = State.phase === 'main';
    const isBattle = State.phase === 'battle';
    const isPlayer = State.isPlayerTurn;
    const sel = State.selectedHandCard;
    const fSel = State.selectedFieldCard;

    const btnSummon   = document.getElementById('btn-summon');
    const btnActivate = document.getElementById('btn-activate');
    const btnAttack   = document.getElementById('btn-attack');

    btnSummon.disabled   = !(isPlayer && isMain && sel?.type === 'monster' && !State.hasSummonedThisTurn);
    btnActivate.disabled = !(isPlayer && isMain && sel && sel.type !== 'monster');
    btnAttack.disabled   = !(isPlayer && isBattle && fSel && !State.monstersAttackedThisTurn.has(fSel.uid));
  },

  log(msg) {
    document.getElementById('game-log').textContent = msg;
  },

  showResult(win) {
    const overlay = document.getElementById('result-overlay');
    const title   = document.getElementById('result-title');
    const sub     = document.getElementById('result-sub');
    title.textContent = win ? '⚔ VITÓRIA!' : '💀 DERROTA';
    title.className = `result-title ${win ? 'win' : 'lose'}`;
    sub.textContent = win ? 'Você reduziu os LP do inimigo a zero!' : 'Seus LP chegaram a zero...';
    overlay.classList.add('visible');
  },

  showDamage(amount, isPlayer) {
    const popup = document.createElement('div');
    popup.className = 'damage-popup';
    popup.textContent = `-${amount}`;
    popup.style.cssText = `top:${isPlayer ? '70%' : '20%'};left:${30 + Math.random()*40}%;`;
    document.body.appendChild(popup);
    setTimeout(() => popup.remove(), 1200);
  },
};


const Game = {
  async init() {
    try {
      const raw = await CardService.fetchRandomCards(80);
      State.allCards = raw;
      document.getElementById('intro-loading').style.display = 'none';
      document.getElementById('btn-start').style.display = 'inline-block';
    } catch (err) {
      document.getElementById('intro-loading').innerHTML = `<p style="color:var(--red-hp);font-size:0.7rem">Erro ao carregar cartas. Verifique a conexão.</p>`;
      console.error(err);
    }
  },

  start() {
    State.playerDeck = CardService.buildDeck(State.allCards, CONFIG.DECK_SIZE);
    State.enemyDeck  = CardService.buildDeck(State.allCards, CONFIG.DECK_SIZE);
    State.playerLP   = CONFIG.INITIAL_LP;
    State.enemyLP    = CONFIG.INITIAL_LP;
    State.playerHand = [];
    State.enemyHand  = [];
    State.playerField = { monsters: Array(CONFIG.MONSTER_ZONES).fill(null), spells: Array(CONFIG.SPELL_ZONES).fill(null) };
    State.enemyField  = { monsters: Array(CONFIG.MONSTER_ZONES).fill(null), spells: Array(CONFIG.SPELL_ZONES).fill(null) };
    State.turn = 1;
    State.isPlayerTurn = true;
    State.selectedHandCard = null;
    State.selectedFieldCard = null;
    State.attackMode = false;
    State.hasSummonedThisTurn = false;
    State.monstersAttackedThisTurn = new Set();
    State.phase = 'draw';


    for (let i = 0; i < CONFIG.HAND_SIZE; i++) {
      this._drawCard(true);
      this._drawCard(false);
    }

    document.getElementById('screen-intro').classList.remove('active');
    document.getElementById('screen-game').classList.add('active');
    document.getElementById('result-overlay').classList.remove('visible');

    Renderer.renderAll();
    this._startDrawPhase();
  },

  restart() {
    this.start();
  },

  _drawCard(isPlayer) {
    const deck = isPlayer ? State.playerDeck : State.enemyDeck;
    const hand = isPlayer ? State.playerHand : State.enemyHand;
    if (deck.length === 0) return false;
    hand.push(deck.shift());
    return true;
  },

  _startDrawPhase() {
    State.phase = 'draw';
    Renderer.renderPhases();
    if (State.isPlayerTurn) {
      const drawn = this._drawCard(true);
      if (!drawn) { this._checkDeckOut(); return; }
      Renderer.log('Fase de Compra: você comprou uma carta!');
      Renderer.renderHand();
      Renderer.renderDeckCounts();
      setTimeout(() => this._startMainPhase(), 600);
    } else {
      this._drawCard(false);
      Renderer.renderDeckCounts();
      setTimeout(() => this._enemyTurn(), 800);
    }
  },

  _startMainPhase() {
    State.phase = 'main';
    State.hasSummonedThisTurn = false;
    Renderer.renderPhases();
    Renderer.log('Fase Principal: invoque monstros ou ative magias/armadilhas.');
    Renderer.updateButtons();
    Renderer.renderField();
  },

  _checkDeckOut() {
    if (State.playerDeck.length === 0 && State.isPlayerTurn) {
      Renderer.showResult(false);
    } else if (State.enemyDeck.length === 0 && !State.isPlayerTurn) {
      Renderer.showResult(true);
    }
  },

  selectHandCard(card) {
    if (!State.isPlayerTurn) return;
    if (State.phase !== 'main') {
      Renderer.log('Você só pode jogar cartas na Fase Principal!');
      return;
    }
    State.selectedHandCard = State.selectedHandCard?.uid === card.uid ? null : card;
    State.selectedFieldCard = null;
    Renderer.renderHand();
    Renderer.renderField();
    Renderer.updateButtons();
    if (State.selectedHandCard) Renderer.log(`Selecionado: ${card.name}`);
  },

  placeCard(slotIndex, rowType) {
    if (!State.selectedHandCard || !State.isPlayerTurn || State.phase !== 'main') return;
    const card = State.selectedHandCard;
    if (rowType === 'monster' && card.type !== 'monster') { Renderer.log('Coloque monstros na zona de monstros!'); return; }
    if (rowType === 'spell' && card.type === 'monster') { Renderer.log('Coloque magias/armadilhas na zona correta!'); return; }

    const zone = rowType === 'monster' ? State.playerField.monsters : State.playerField.spells;
    if (zone[slotIndex] !== null) { Renderer.log('Esta zona já está ocupada!'); return; }

    if (rowType === 'monster') {
      if (State.hasSummonedThisTurn) { Renderer.log('Você já invocou um monstro neste turno!'); return; }
      State.hasSummonedThisTurn = true;
      zone[slotIndex] = card;
      Renderer.log(`${card.name} foi invocado! ATK: ${card.atk}`);
    } else {
      zone[slotIndex] = card;
      Renderer.log(`${card.name} foi ativado!`);
      if (card.type === 'spell') this._applySpellEffect(card);
    }

    State.playerHand = State.playerHand.filter(c => c.uid !== card.uid);
    State.selectedHandCard = null;
    Renderer.renderAll();
  },

  summonSelected() {
    if (!State.selectedHandCard || State.selectedHandCard.type !== 'monster') return;
    const emptySlot = State.playerField.monsters.findIndex(m => m === null);
    if (emptySlot === -1) { Renderer.log('Campo cheio! Destrua um monstro primeiro.'); return; }
    this.placeCard(emptySlot, 'monster');
  },

  activateSelected() {
    if (!State.selectedHandCard || State.selectedHandCard.type === 'monster') return;
    const emptySlot = State.playerField.spells.findIndex(s => s === null);
    if (emptySlot === -1) { Renderer.log('Zona de magias/armadilhas cheia!'); return; }
    this.placeCard(emptySlot, 'spell');
  },

  _applySpellEffect(card) {

    const desc = (card.name + card.desc).toLowerCase();
    if (desc.includes('attack') || desc.includes('power') || desc.includes('strength')) {
      State.playerField.monsters.forEach(m => { if (m) m.atk += 300; });
      Renderer.log(`${card.name}: Monstros recebem +300 ATK!`);
    } else if (desc.includes('life') || desc.includes('heal') || desc.includes('point')) {
      const heal = 500;
      State.playerLP = Math.min(CONFIG.INITIAL_LP, State.playerLP + heal);
      Renderer.log(`${card.name}: Recuperou ${heal} LP!`);
    } else {

      this._drawCard(true);
      Renderer.log(`${card.name}: Compre uma carta!`);
      Renderer.renderHand();
    }
  },

  selectFieldCard(card) {
    if (!State.isPlayerTurn || State.phase !== 'battle') return;
    State.selectedFieldCard = State.selectedFieldCard?.uid === card.uid ? null : card;
    State.selectedHandCard = null;
    Renderer.renderField();
    Renderer.updateButtons();
    if (State.selectedFieldCard) Renderer.log(`${card.name} pronto para atacar!`);
  },

  enterAttackMode() {
    if (!State.selectedFieldCard) return;
    State.phase = 'battle';
    State.attackMode = true;
    Renderer.log(`${State.selectedFieldCard.name} ataca! Escolha um alvo inimigo.`);
    Renderer.renderField();
    Renderer.renderPhases();
  },

  attackTarget(_, slotIndex) {
    if (!State.attackMode || !State.selectedFieldCard) return;
    const attacker  = State.selectedFieldCard;
    const defender  = State.enemyField.monsters[slotIndex];
    if (!defender) return;

    State.attackMode = false;
    Renderer.log(`${attacker.name} ataca ${defender.name}!`);

    if (attacker.atk >= defender.atk) {
      const diff = attacker.atk - defender.def;
      if (diff > 0) State.enemyLP -= diff;
      State.enemyField.monsters[slotIndex] = null;
      Renderer.log(`${defender.name} destruído! ${diff > 0 ? `Inimigo perde ${diff} LP!` : ''}`);
      if (diff > 0) Renderer.showDamage(diff, false);
    } else {
      const diff = defender.atk - attacker.atk;
      State.playerLP -= diff;
      const attackerIdx = State.playerField.monsters.findIndex(m => m?.uid === attacker.uid);
      State.playerField.monsters[attackerIdx] = null;
      State.selectedFieldCard = null;
      Renderer.log(`${attacker.name} foi destruído! Você perde ${diff} LP!`);
      Renderer.showDamage(diff, true);
    }

    State.monstersAttackedThisTurn.add(attacker.uid);
    State.selectedFieldCard = null;
    Renderer.renderAll();
    this._checkWin();
  },

  attackDirect() {
    if (!State.attackMode || !State.selectedFieldCard) return;
    const attacker = State.selectedFieldCard;
    const damage   = attacker.atk;
    State.attackMode = false;
    State.enemyLP -= damage;
    State.monstersAttackedThisTurn.add(attacker.uid);
    State.selectedFieldCard = null;
    Renderer.log(`${attacker.name} ataca diretamente! Inimigo perde ${damage} LP!`);
    Renderer.showDamage(damage, false);
    Renderer.renderAll();
    this._checkWin();
  },

  endTurn() {
    if (!State.isPlayerTurn) return;
    State.phase = 'end';
    State.selectedHandCard = null;
    State.selectedFieldCard = null;
    State.attackMode = false;
    State.monstersAttackedThisTurn.clear();
    Renderer.log('Você passou o turno para o inimigo.');
    Renderer.renderAll();
    State.isPlayerTurn = false;
    State.turn++;
    setTimeout(() => this._startDrawPhase(), 800);
  },

  _enemyTurn() {
    State.phase = 'main';
    Renderer.log('Turno do inimigo...');
    Renderer.renderPhases();


    setTimeout(() => {
      const monsterInHand = State.enemyHand.find(c => c.type === 'monster');
      const emptySlot     = State.enemyField.monsters.findIndex(m => m === null);
      if (monsterInHand && emptySlot !== -1) {
        State.enemyField.monsters[emptySlot] = monsterInHand;
        State.enemyHand = State.enemyHand.filter(c => c.uid !== monsterInHand.uid);
        Renderer.log(`Inimigo invoca ${monsterInHand.name}!`);
        Renderer.renderField();
      }


      const spellInHand = State.enemyHand.find(c => c.type !== 'monster');
      const emptySpellSlot = State.enemyField.spells.findIndex(s => s === null);
      if (spellInHand && emptySpellSlot !== -1) {
        State.enemyField.spells[emptySpellSlot] = spellInHand;
        State.enemyHand = State.enemyHand.filter(c => c.uid !== spellInHand.uid);
      }

      setTimeout(() => this._enemyBattlePhase(), 1000);
    }, 1000);
  },

  _enemyBattlePhase() {
    State.phase = 'battle';
    Renderer.renderPhases();
    const attackers = State.enemyField.monsters.filter(m => m !== null);
    if (attackers.length === 0) { this._enemyEndTurn(); return; }

    let delay = 0;
    attackers.forEach(attacker => {
      delay += 900;
      setTimeout(() => {
        const playerMonsters = State.playerField.monsters;
        const targetIdx = playerMonsters.findIndex(m => m !== null);

        if (targetIdx !== -1) {
          const defender = playerMonsters[targetIdx];
          Renderer.log(`${attacker.name} (${attacker.atk}) ataca ${defender.name} (${defender.atk})!`);
          if (attacker.atk >= defender.atk) {
            const diff = attacker.atk - defender.def;
            if (diff > 0) { State.playerLP -= diff; Renderer.showDamage(diff, true); }
            playerMonsters[targetIdx] = null;
          } else {
            const diff = defender.atk - attacker.atk;
            State.enemyLP -= diff;
            Renderer.showDamage(diff, false);
            const aIdx = State.enemyField.monsters.findIndex(m => m?.uid === attacker.uid);
            if (aIdx !== -1) State.enemyField.monsters[aIdx] = null;
          }
        } else {

          State.playerLP -= attacker.atk;
          Renderer.log(`${attacker.name} ataque direto! Você perde ${attacker.atk} LP!`);
          Renderer.showDamage(attacker.atk, true);
        }
        Renderer.renderAll();
        this._checkWin();
      }, delay);
    });

    setTimeout(() => this._enemyEndTurn(), delay + 600);
  },

  _enemyEndTurn() {
    State.isPlayerTurn = true;
    State.turn++;
    State.monstersAttackedThisTurn.clear();
    State.selectedHandCard = null;
    State.selectedFieldCard = null;
    State.attackMode = false;
    Renderer.log('Turno do inimigo encerrado. Sua vez!');
    setTimeout(() => this._startDrawPhase(), 400);
  },

  _checkWin() {
    if (State.enemyLP <= 0) { Renderer.showResult(true);  return true; }
    if (State.playerLP <= 0) { Renderer.showResult(false); return true; }
    return false;
  },
};


Game.init();



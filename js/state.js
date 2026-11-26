(function (global) {
  'use strict';

  const Kishitan = (global.Kishitan = global.Kishitan || {});
  const C = Kishitan.Constants;

  const STORAGE_KEY = 'kishitan_gm_state_v2';
  const MAX_HISTORY = 60;
  const MAX_LOGS = 120;

  function deepClone(obj) {
    return JSON.parse(JSON.stringify(obj));
  }

  function createEmptySumCounts() {
    const counts = {};
    for (let i = 2; i <= 12; i++) counts[i] = 0;
    return counts;
  }

  function createPlayer(index, name, colorId) {
    const fallback = C.DEFAULT_PLAYERS[index % C.DEFAULT_PLAYERS.length];
    return {
      id: `p${index + 1}`,
      name: (name && name.trim()) || fallback.name,
      colorId: colorId || fallback.colorId,
      settlements: 1,
      cities: 1,
      walls: 0,
      heroes: 0,
      vpCards: 0,
      dev: { trade: 0, politics: 0, science: 0 },
      knights: []
    };
  }

  function createInitialState(options = {}) {
    const playerConfigs = Array.isArray(options.players) && options.players.length >= 2
      ? options.players
      : C.DEFAULT_PLAYERS.slice(0, options.playerCount || 4);

    const players = playerConfigs.map((cfg, idx) =>
      createPlayer(idx, cfg.name, cfg.colorId)
    );

    const targetVp = Math.max(
      C.RULES.MIN_TARGET_VP,
      Math.min(C.RULES.MAX_TARGET_VP, Number(options.targetVp) || C.RULES.DEFAULT_TARGET_VP)
    );

    const initialScores = {};
    players.forEach((p) => {
      initialScores[p.id] = 3; // 1 settlement + 1 city
    });

    const state = {
      version: 2,
      config: {
        targetVp,
        autoAdvanceBarbarian: options.autoAdvanceBarbarian !== false,
        enforcePieceLimits: options.enforcePieceLimits !== false,
        soundEnabled: options.soundEnabled !== false,
        soundVolume: typeof options.soundVolume === 'number' ? options.soundVolume : 0.55
      },
      players,
      awards: {
        merchantPlayerId: null,
        longestRoadPlayerId: null,
        metropolis: {
          trade: null,
          politics: null,
          science: null
        }
      },
      barbarian: {
        position: 0,
        raidsCompleted: 0,
        pendingRaid: false
      },
      turn: {
        number: 1,
        activePlayerIndex: 0
      },
      dice: {
        lastRoll: null,
        sumCounts: createEmptySumCounts(),
        eventCounts: { barbarian: 0, trade: 0, politics: 0, science: 0 },
        totalRolls: 0
      },
      vpHistory: [
        { turn: 1, label: '開始', scores: initialScores }
      ],
      logs: [
        {
          id: 1,
          turn: 1,
          time: formatTime(),
          type: 'system',
          message: `新たなカタン島を開拓開始！（${players.length}人対戦 / 目標 ${targetVp}点）`
        }
      ],
      victory: {
        winnerId: null,
        dismissed: false
      },
      nextKnightUid: 1,
      nextLogUid: 2
    };

    return state;
  }

  function formatTime() {
    const d = new Date();
    const hh = String(d.getHours()).padStart(2, '0');
    const mm = String(d.getMinutes()).padStart(2, '0');
    return `${hh}:${mm}`;
  }

  // ===== Pure calculation helpers =====

  function getPlayerById(state, playerId) {
    return state.players.find((p) => p.id === playerId) || null;
  }

  function getPlayerMetropolisTracks(state, playerId) {
    const tracks = [];
    for (const key of ['trade', 'politics', 'science']) {
      if (state.awards.metropolis[key] === playerId) {
        tracks.push(key);
      }
    }
    return tracks;
  }

  function getPlayerVpBreakdown(state, playerId) {
    const p = getPlayerById(state, playerId);
    if (!p) {
      return { settlements: 0, cities: 0, metropolis: 0, longestRoad: 0, merchant: 0, heroes: 0, vpCards: 0, total: 0 };
    }
    const metroCount = getPlayerMetropolisTracks(state, playerId).length;
    const settlements = p.settlements * 1;
    const cities = p.cities * 2;
    const metropolis = metroCount * 2;
    const longestRoad = state.awards.longestRoadPlayerId === playerId ? 2 : 0;
    const merchant = state.awards.merchantPlayerId === playerId ? 1 : 0;
    const heroes = p.heroes * 1;
    const vpCards = p.vpCards * 1;
    const total = settlements + cities + metropolis + longestRoad + merchant + heroes + vpCards;
    return { settlements, cities, metropolis, longestRoad, merchant, heroes, vpCards, total };
  }

  function getPlayerActiveKnightPower(player) {
    return player.knights.reduce((sum, k) => sum + (k.active ? k.level : 0), 0);
  }

  function getPlayerTotalKnightPower(player) {
    return player.knights.reduce((sum, k) => sum + k.level, 0);
  }

  function getTotalCities(state) {
    return state.players.reduce((sum, p) => sum + p.cities, 0);
  }

  function getTotalActiveKnightPower(state) {
    return state.players.reduce((sum, p) => sum + getPlayerActiveKnightPower(p), 0);
  }

  function getVulnerableCitiesCount(state, playerId) {
    const p = getPlayerById(state, playerId);
    if (!p) return 0;
    const metroCount = getPlayerMetropolisTracks(state, playerId).length;
    return Math.max(0, p.cities - metroCount);
  }

  function getHandLimit(player) {
    return 7 + (player.walls || 0) * 2;
  }

  function getProgressWinners(state, eventFace, redDie) {
    if (!['trade', 'politics', 'science'].includes(eventFace)) return [];
    const winners = [];
    for (const p of state.players) {
      const level = p.dev[eventFace] || 0;
      if (level >= 1 && level + 1 >= redDie) {
        winners.push({
          playerId: p.id,
          playerName: p.name,
          colorId: p.colorId,
          trackKey: eventFace,
          level
        });
      }
    }
    return winners;
  }

  function evaluateBarbarianRaid(state) {
    const barbarianStrength = getTotalCities(state);
    const catanDefense = getTotalActiveKnightPower(state);
    const defended = catanDefense >= barbarianStrength;

    const playerPowers = state.players.map((p) => ({
      playerId: p.id,
      name: p.name,
      colorId: p.colorId,
      activePower: getPlayerActiveKnightPower(p),
      totalPower: getPlayerTotalKnightPower(p),
      cities: p.cities,
      vulnerableCities: getVulnerableCitiesCount(state, p.id)
    }));

    if (defended) {
      const maxPower = Math.max(0, ...playerPowers.map((x) => x.activePower));
      if (maxPower === 0) {
        return {
          barbarianStrength,
          catanDefense,
          defended: true,
          outcome: 'peaceful',
          heroWinnerId: null,
          tiedPlayerIds: [],
          victimIds: [],
          playerPowers
        };
      }
      const topPlayers = playerPowers.filter((x) => x.activePower === maxPower);
      if (topPlayers.length === 1) {
        return {
          barbarianStrength,
          catanDefense,
          defended: true,
          outcome: 'hero',
          heroWinnerId: topPlayers[0].playerId,
          tiedPlayerIds: [],
          victimIds: [],
          playerPowers
        };
      }
      return {
        barbarianStrength,
        catanDefense,
        defended: true,
        outcome: 'tie',
        heroWinnerId: null,
        tiedPlayerIds: topPlayers.map((x) => x.playerId),
        victimIds: [],
        playerPowers
      };
    }

    // Defense failed: only players with at least 1 non-metropolis city can lose a city
    const vulnerable = playerPowers.filter((x) => x.vulnerableCities > 0);
    if (vulnerable.length === 0) {
      return {
        barbarianStrength,
        catanDefense,
        defended: false,
        outcome: 'no_vulnerable',
        heroWinnerId: null,
        tiedPlayerIds: [],
        victimIds: [],
        playerPowers
      };
    }

    const minPower = Math.min(...vulnerable.map((x) => x.activePower));
    const victims = vulnerable.filter((x) => x.activePower === minPower);
    return {
      barbarianStrength,
      catanDefense,
      defended: false,
      outcome: 'pillage',
      heroWinnerId: null,
      tiedPlayerIds: [],
      victimIds: victims.map((x) => x.playerId),
      playerPowers
    };
  }

  function computeEndgameAwards(state) {
    const awards = [];
    const players = state.players;

    // 1. Defender (most heroes)
    const maxHeroes = Math.max(0, ...players.map((p) => p.heroes));
    if (maxHeroes > 0) {
      const tops = players.filter((p) => p.heroes === maxHeroes);
      awards.push({
        icon: '🛡️',
        title: 'カタンの真の守護者',
        winners: tops.map((p) => p.name).join('・'),
        detail: `英雄ポイント ${maxHeroes}点`
      });
    }

    // 2. Master Scholar (highest total dev level)
    const devSums = players.map((p) => ({
      p,
      sum: p.dev.trade + p.dev.politics + p.dev.science
    }));
    const maxDev = Math.max(0, ...devSums.map((x) => x.sum));
    if (maxDev > 0) {
      const tops = devSums.filter((x) => x.sum === maxDev).map((x) => x.p);
      awards.push({
        icon: '🏛️',
        title: '文明開化の先駆者',
        winners: tops.map((p) => p.name).join('・'),
        detail: `都市開発 合計Lv.${maxDev}`
      });
    }

    // 3. Grand Architect (most cities + settlements)
    const buildSums = players.map((p) => ({
      p,
      sum: p.cities * 2 + p.settlements,
      cities: p.cities,
      settlements: p.settlements
    }));
    const maxBuild = Math.max(0, ...buildSums.map((x) => x.sum));
    if (maxBuild > 3) {
      const tops = buildSums.filter((x) => x.sum === maxBuild).map((x) => x.p);
      awards.push({
        icon: '🏰',
        title: '大建築マスター',
        winners: tops.map((p) => p.name).join('・'),
        detail: `建築点 ${maxBuild}点`
      });
    }

    // 4. Knight Commander (highest total knight power)
    const knightSums = players.map((p) => ({ p, sum: getPlayerTotalKnightPower(p) }));
    const maxKnight = Math.max(0, ...knightSums.map((x) => x.sum));
    if (maxKnight > 0) {
      const tops = knightSums.filter((x) => x.sum === maxKnight).map((x) => x.p);
      awards.push({
        icon: '⚔️',
        title: '鉄壁の騎士団長',
        winners: tops.map((p) => p.name).join('・'),
        detail: `騎士総戦力 ${maxKnight}`
      });
    }

    return awards;
  }

  // ===== Stateful Store =====

  class GameStore {
    constructor() {
      this.state = null;
      this.undoStack = [];
      this.redoStack = [];
      this.listeners = [];
      this.load();
    }

    subscribe(fn) {
      this.listeners.push(fn);
      return () => {
        this.listeners = this.listeners.filter((f) => f !== fn);
      };
    }

    emit(meta = {}) {
      this.save();
      this.listeners.forEach((fn) => fn(this.state, meta));
    }

    save() {
      try {
        if (typeof localStorage !== 'undefined') {
          localStorage.setItem(STORAGE_KEY, JSON.stringify(this.state));
        }
      } catch (e) {
        // Ignore storage errors (private mode, quota, etc.)
      }
    }

    load() {
      try {
        if (typeof localStorage !== 'undefined') {
          const raw = localStorage.getItem(STORAGE_KEY);
          if (raw) {
            const parsed = JSON.parse(raw);
            if (parsed && parsed.version === 2 && Array.isArray(parsed.players) && parsed.players.length >= 2) {
              this.state = parsed;
              return;
            }
          }
        }
      } catch (e) {
        // Fallback to fresh state
      }
      this.state = createInitialState();
    }

    pushUndo() {
      this.undoStack.push(deepClone(this.state));
      if (this.undoStack.length > MAX_HISTORY) {
        this.undoStack.shift();
      }
      this.redoStack = [];
    }

    canUndo() {
      return this.undoStack.length > 0;
    }

    canRedo() {
      return this.redoStack.length > 0;
    }

    undo() {
      if (!this.canUndo()) return false;
      this.redoStack.push(deepClone(this.state));
      this.state = this.undoStack.pop();
      this.emit({ action: 'undo', sound: 'undo', toast: '1つ前の状態に戻しました' });
      return true;
    }

    redo() {
      if (!this.canRedo()) return false;
      this.undoStack.push(deepClone(this.state));
      this.state = this.redoStack.pop();
      this.emit({ action: 'redo', sound: 'click', toast: '操作をやり直しました' });
      return true;
    }

    addLog(type, message, playerId = null) {
      this.state.logs.unshift({
        id: this.state.nextLogUid++,
        turn: this.state.turn.number,
        time: formatTime(),
        type,
        message,
        playerId
      });
      if (this.state.logs.length > MAX_LOGS) {
        this.state.logs.length = MAX_LOGS;
      }
    }

    recordVpSnapshot(label = null) {
      const scores = {};
      this.state.players.forEach((p) => {
        scores[p.id] = getPlayerVpBreakdown(this.state, p.id).total;
      });
      const turn = this.state.turn.number;
      const last = this.state.vpHistory[this.state.vpHistory.length - 1];
      if (last && last.turn === turn && !label) {
        last.scores = scores;
      } else {
        this.state.vpHistory.push({
          turn,
          label: label || `T${turn}`,
          scores
        });
      }
    }

    checkVictory() {
      const target = this.state.config.targetVp;
      // Prefer active player if multiple reach target simultaneously
      const activePlayer = this.state.players[this.state.turn.activePlayerIndex];
      const candidates = this.state.players.filter(
        (p) => getPlayerVpBreakdown(this.state, p.id).total >= target
      );

      if (candidates.length === 0) {
        this.state.victory.winnerId = null;
        this.state.victory.dismissed = false;
        return null;
      }

      const alreadyWon = this.state.victory.winnerId;
      let winner = candidates.find((p) => activePlayer && p.id === activePlayer.id) || candidates[0];
      // Highest VP wins if not active
      candidates.forEach((p) => {
        if (getPlayerVpBreakdown(this.state, p.id).total > getPlayerVpBreakdown(this.state, winner.id).total) {
          winner = p;
        }
      });

      this.state.victory.winnerId = winner.id;
      if (!alreadyWon) {
        this.state.victory.dismissed = false;
        this.addLog('victory', `🎉 ${winner.name} が目標の ${target}点 に到達！カタンの覇者となった！`, winner.id);
        return winner.id;
      }
      return null;
    }

    dismissVictory() {
      this.state.victory.dismissed = true;
      this.emit({ action: 'dismissVictory' });
    }

    newGame(options = {}) {
      this.pushUndo();
      const preservedSound = {
        soundEnabled: this.state.config.soundEnabled,
        soundVolume: this.state.config.soundVolume
      };
      this.state = createInitialState(Object.assign(preservedSound, options));
      this.emit({ action: 'newGame', sound: 'upgrade', toast: '新しいゲームを開始しました！' });
    }

    updateConfig(partial, { silent = false } = {}) {
      this.state.config = Object.assign({}, this.state.config, partial);
      const newWinner = this.checkVictory();
      this.emit({ action: 'config', sound: newWinner ? 'victory' : (silent ? null : 'click'), newWinner });
    }

    updatePlayerMeta(playerId, { name, colorId }) {
      const p = getPlayerById(this.state, playerId);
      if (!p) return;
      this.pushUndo();
      if (typeof name === 'string' && name.trim()) p.name = name.trim();
      if (colorId) p.colorId = colorId;
      this.emit({ action: 'playerMeta', sound: 'click' });
    }

    // ===== Building & VP actions =====

    adjustStat(playerId, field, delta) {
      const p = getPlayerById(this.state, playerId);
      if (!p) return { ok: false };

      const limits = this.state.config.enforcePieceLimits;
      let nextVal = (p[field] || 0) + delta;
      if (nextVal < 0) return { ok: false };

      if (limits) {
        if (field === 'settlements' && nextVal > C.RULES.MAX_SETTLEMENTS) {
          return { ok: false, toast: `開拓地の上限は${C.RULES.MAX_SETTLEMENTS}個です` };
        }
        if (field === 'cities' && nextVal > C.RULES.MAX_CITIES) {
          return { ok: false, toast: `都市の上限は${C.RULES.MAX_CITIES}個です` };
        }
        if (field === 'walls' && nextVal > Math.min(C.RULES.MAX_WALLS, p.cities)) {
          return { ok: false, toast: `城壁は都市数（最大${C.RULES.MAX_WALLS}個）まで建設できます` };
        }
      }

      this.pushUndo();
      p[field] = nextVal;

      if (field === 'cities' && p.walls > p.cities) {
        p.walls = p.cities;
      }

      const labels = {
        settlements: '開拓地',
        cities: '都市',
        walls: '城壁',
        heroes: '英雄 (カタンの守護者)',
        vpCards: '勝利点カード'
      };
      const sign = delta > 0 ? `+${delta}` : `${delta}`;
      this.addLog(delta > 0 ? 'build' : 'minus', `${p.name}：${labels[field]} ${sign}（現在 ${p[field]}）`, p.id);
      this.recordVpSnapshot();
      const newWinner = this.checkVictory();
      const sound = newWinner ? 'victory' : (delta > 0 ? (field === 'heroes' || field === 'vpCards' ? 'award' : 'build') : 'minus');
      this.emit({ action: 'adjustStat', sound, newWinner });
      return { ok: true };
    }

    upgradeToCity(playerId) {
      const p = getPlayerById(this.state, playerId);
      if (!p) return { ok: false };
      if (p.settlements < 1) {
        return { ok: false, toast: `${p.name} は都市化できる開拓地がありません` };
      }
      if (this.state.config.enforcePieceLimits && p.cities >= C.RULES.MAX_CITIES) {
        return { ok: false, toast: `都市の上限（${C.RULES.MAX_CITIES}個）に達しています` };
      }

      this.pushUndo();
      p.settlements -= 1;
      p.cities += 1;
      this.addLog('build', `🏰 ${p.name} が開拓地を「都市」へアップグレード！（都市:${p.cities} / 開拓地:${p.settlements}）`, p.id);
      this.recordVpSnapshot();
      const newWinner = this.checkVictory();
      this.emit({ action: 'upgradeToCity', sound: newWinner ? 'victory' : 'upgrade', newWinner, toast: `${p.name}：開拓地 → 都市へ建設！` });
      return { ok: true };
    }

    downgradeCity(playerId) {
      const p = getPlayerById(this.state, playerId);
      if (!p) return { ok: false };
      if (p.cities < 1) {
        return { ok: false, toast: `${p.name} は破壊される都市がありません` };
      }
      const metroCount = getPlayerMetropolisTracks(this.state, playerId).length;
      if (p.cities <= metroCount) {
        return { ok: false, toast: `メトロポリスが乗った都市は蛮族に破壊されません！（手動調整は都市-ボタンを使用）` };
      }

      this.pushUndo();
      p.cities -= 1;
      p.settlements += 1;
      if (p.walls > p.cities) p.walls = p.cities;
      this.addLog('raid', `💥 ${p.name} の都市が破壊され開拓地へ降格（都市:${p.cities} / 開拓地:${p.settlements}）`, p.id);
      this.recordVpSnapshot();
      this.checkVictory();
      this.emit({ action: 'downgradeCity', sound: 'destroy', toast: `${p.name}：都市が破壊され開拓地に戻りました` });
      return { ok: true };
    }

    // ===== Exclusive awards: Merchant, Longest Road, Metropolis =====

    toggleMerchant(playerId) {
      const p = getPlayerById(this.state, playerId);
      if (!p) return;
      this.pushUndo();
      const prevId = this.state.awards.merchantPlayerId;
      let toast = '';
      if (prevId === playerId) {
        this.state.awards.merchantPlayerId = null;
        this.addLog('minus', `⚖️ ${p.name} が「商人」を手放しました`, p.id);
        toast = `${p.name} から商人を解除`;
      } else {
        const prev = getPlayerById(this.state, prevId);
        this.state.awards.merchantPlayerId = playerId;
        const msg = prev
          ? `⚖️ ${p.name} が ${prev.name} から「商人 (+1点)」を奪取！`
          : `⚖️ ${p.name} が「商人 (+1点)」を獲得！`;
        this.addLog('award', msg, p.id);
        toast = msg;
      }
      this.recordVpSnapshot();
      const newWinner = this.checkVictory();
      this.emit({ action: 'toggleMerchant', sound: newWinner ? 'victory' : (prevId === playerId ? 'minus' : 'award'), newWinner, toast });
    }

    toggleLongestRoad(playerId) {
      const p = getPlayerById(this.state, playerId);
      if (!p) return;
      this.pushUndo();
      const prevId = this.state.awards.longestRoadPlayerId;
      let toast = '';
      if (prevId === playerId) {
        this.state.awards.longestRoadPlayerId = null;
        this.addLog('minus', `🛤️ ${p.name} が「最長交易路」を失いました`, p.id);
        toast = `${p.name} から最長交易路を解除`;
      } else {
        const prev = getPlayerById(this.state, prevId);
        this.state.awards.longestRoadPlayerId = playerId;
        const msg = prev
          ? `🛤️ ${p.name} が ${prev.name} から「最長交易路 (+2点)」を奪取！`
          : `🛤️ ${p.name} が「最長交易路 (+2点)」を獲得！`;
        this.addLog('award', msg, p.id);
        toast = msg;
      }
      this.recordVpSnapshot();
      const newWinner = this.checkVictory();
      this.emit({ action: 'toggleLongestRoad', sound: newWinner ? 'victory' : (prevId === playerId ? 'minus' : 'award'), newWinner, toast });
    }

    toggleMetropolisManual(playerId, trackKey) {
      const p = getPlayerById(this.state, playerId);
      const track = C.DEV_TRACKS.find((t) => t.key === trackKey);
      if (!p || !track) return;
      this.pushUndo();
      const prevId = this.state.awards.metropolis[trackKey];
      let toast = '';
      if (prevId === playerId) {
        this.state.awards.metropolis[trackKey] = null;
        this.addLog('minus', `👑 ${p.name} の「${track.name}メトロポリス」を解除`, p.id);
        toast = `${track.name}メトロポリスを解除`;
      } else {
        const prev = getPlayerById(this.state, prevId);
        this.state.awards.metropolis[trackKey] = playerId;
        const msg = prev
          ? `👑 ${p.name} が ${prev.name} から「${track.name}メトロポリス (+2点)」を奪取！`
          : `👑 ${p.name} が「${track.name}メトロポリス (+2点)」を獲得！`;
        this.addLog('metropolis', msg, p.id);
        toast = msg;
      }
      this.recordVpSnapshot();
      const newWinner = this.checkVictory();
      this.emit({ action: 'toggleMetropolis', sound: newWinner ? 'victory' : (prevId === playerId ? 'minus' : 'metropolis'), newWinner, toast });
    }

    // ===== City Development Tracks (auto metropolis logic!) =====

    changeDevLevel(playerId, trackKey, delta) {
      const p = getPlayerById(this.state, playerId);
      const track = C.DEV_TRACKS.find((t) => t.key === trackKey);
      if (!p || !track) return { ok: false };

      const oldLevel = p.dev[trackKey] || 0;
      const newLevel = Math.max(0, Math.min(C.RULES.MAX_DEV_LEVEL, oldLevel + delta));
      if (newLevel === oldLevel) return { ok: false };

      this.pushUndo();
      p.dev[trackKey] = newLevel;

      let sound = delta > 0 ? 'build' : 'minus';
      let toast = `${p.name}：${track.name} Lv.${newLevel}（${track.levels[newLevel]}）`;
      this.addLog(delta > 0 ? 'dev' : 'minus', `${track.icon} ${p.name}：${track.name}開発 Lv.${oldLevel} → Lv.${newLevel}`, p.id);

      // Official Metropolis auto-claim & auto-steal logic
      const currentOwnerId = this.state.awards.metropolis[trackKey];
      const currentOwner = getPlayerById(this.state, currentOwnerId);

      if (delta > 0) {
        if (newLevel >= C.RULES.METROPOLIS_UNLOCK_LEVEL && !currentOwnerId) {
          this.state.awards.metropolis[trackKey] = p.id;
          sound = 'metropolis';
          toast = `👑 ${p.name} が一番乗りで「${track.name}メトロポリス (+2点)」を建設！`;
          this.addLog('metropolis', toast, p.id);
        } else if (
          newLevel === C.RULES.MAX_DEV_LEVEL &&
          currentOwner &&
          currentOwner.id !== p.id &&
          (currentOwner.dev[trackKey] || 0) < C.RULES.MAX_DEV_LEVEL
        ) {
          this.state.awards.metropolis[trackKey] = p.id;
          sound = 'metropolis';
          toast = `👑 ${p.name} が Lv.5 到達！${currentOwner.name} から「${track.name}メトロポリス (+2点)」を奪取！`;
          this.addLog('metropolis', toast, p.id);
        }
      } else if (currentOwnerId === p.id && newLevel < C.RULES.METROPOLIS_UNLOCK_LEVEL) {
        // Re-evaluate if lowered below Lv.4 (e.g. correcting misclick)
        const eligible = this.state.players
          .filter((other) => (other.dev[trackKey] || 0) >= C.RULES.METROPOLIS_UNLOCK_LEVEL)
          .sort((a, b) => b.dev[trackKey] - a.dev[trackKey]);
        this.state.awards.metropolis[trackKey] = eligible.length > 0 ? eligible[0].id : null;
        this.addLog('minus', `👑 ${track.name}メトロポリス所有権を再判定しました`, p.id);
      }

      this.recordVpSnapshot();
      const newWinner = this.checkVictory();
      if (newWinner) sound = 'victory';
      this.emit({ action: 'changeDevLevel', sound, newWinner, toast });
      return { ok: true };
    }

    // ===== Knights management =====

    addKnight(playerId, level = 1, active = false) {
      const p = getPlayerById(this.state, playerId);
      if (!p) return { ok: false };
      if (this.state.config.enforcePieceLimits) {
        const sameLvCount = p.knights.filter((k) => k.level === level).length;
        if (sameLvCount >= C.RULES.MAX_KNIGHTS_PER_LEVEL) {
          return { ok: false, toast: `Lv.${level}騎士は各プレイヤー最大${C.RULES.MAX_KNIGHTS_PER_LEVEL}体までです` };
        }
        if (p.knights.length >= C.RULES.MAX_TOTAL_KNIGHTS) {
          return { ok: false, toast: `騎士は最大${C.RULES.MAX_TOTAL_KNIGHTS}体までです` };
        }
      }
      this.pushUndo();
      p.knights.push({ id: this.state.nextKnightUid++, level, active: !!active });
      this.addLog('knight', `⚔️ ${p.name} が Lv.${level}騎士 を雇用（${active ? '活性' : '非活性'}）`, p.id);
      this.emit({ action: 'addKnight', sound: active ? 'knight' : 'build' });
      return { ok: true };
    }

    toggleKnightActive(playerId, knightId) {
      const p = getPlayerById(this.state, playerId);
      if (!p) return;
      const k = p.knights.find((item) => item.id === knightId);
      if (!k) return;
      this.pushUndo();
      k.active = !k.active;
      this.addLog('knight', `⚔️ ${p.name} の Lv.${k.level}騎士 を${k.active ? '活性化' : '非活性に'}`, p.id);
      this.emit({ action: 'toggleKnight', sound: k.active ? 'knight' : 'knightRest' });
    }

    promoteKnight(playerId, knightId) {
      const p = getPlayerById(this.state, playerId);
      if (!p) return { ok: false };
      const k = p.knights.find((item) => item.id === knightId);
      if (!k || k.level >= 3) return { ok: false, toast: 'すでに最強騎士 (Lv.3) です' };

      const targetLevel = k.level + 1;
      if (this.state.config.enforcePieceLimits) {
        const sameLvCount = p.knights.filter((item) => item.level === targetLevel).length;
        if (sameLvCount >= C.RULES.MAX_KNIGHTS_PER_LEVEL) {
          return { ok: false, toast: `Lv.${targetLevel}騎士の上限（${C.RULES.MAX_KNIGHTS_PER_LEVEL}体）に達しています` };
        }
      }

      let warning = null;
      if (targetLevel === 3 && (p.dev.politics || 0) < 3) {
        warning = '※参考：通常Lv.3昇格には政治Lv.3「砦」が必要です（昇格は反映しました）';
      }

      this.pushUndo();
      k.level = targetLevel;
      this.addLog('knight', `⚔️ ${p.name} の騎士が Lv.${targetLevel} へ昇格！`, p.id);
      this.emit({ action: 'promoteKnight', sound: 'upgrade', toast: warning || `${p.name}：騎士を Lv.${targetLevel} へ昇格！` });
      return { ok: true };
    }

    removeKnight(playerId, knightId) {
      const p = getPlayerById(this.state, playerId);
      if (!p) return;
      const k = p.knights.find((item) => item.id === knightId);
      if (!k) return;
      this.pushUndo();
      p.knights = p.knights.filter((item) => item.id !== knightId);
      this.addLog('minus', `⚔️ ${p.name} の Lv.${k.level}騎士 を盤上から除去`, p.id);
      this.emit({ action: 'removeKnight', sound: 'minus' });
    }

    activateAllPlayerKnights(playerId, flag) {
      const p = getPlayerById(this.state, playerId);
      if (!p || p.knights.length === 0) return;
      this.pushUndo();
      p.knights.forEach((k) => { k.active = !!flag; });
      this.addLog('knight', `⚔️ ${p.name} の全騎士を${flag ? '活性化' : '非活性に'}`, p.id);
      this.emit({ action: 'batchKnights', sound: flag ? 'knight' : 'knightRest' });
    }

    // ===== Barbarian Ship & Raid =====

    setBarbarianPosition(pos) {
      const clamped = Math.max(0, Math.min(C.RULES.BARBARIAN_RAID_STEP, Number(pos) || 0));
      if (clamped === this.state.barbarian.position) return;
      this.pushUndo();
      this.state.barbarian.position = clamped;
      this.state.barbarian.pendingRaid = clamped >= C.RULES.BARBARIAN_RAID_STEP;
      const isRaid = this.state.barbarian.pendingRaid;
      this.addLog(
        'raid',
        isRaid ? '⛵🔥 蛮族船がカタン島へ上陸！蛮族襲撃が発生！！' : `⛵ 蛮族船がマス ${clamped} / 7 へ移動`
      );
      this.emit({
        action: 'barbarianMove',
        sound: isRaid ? 'raidAlarm' : 'barbarianStep',
        triggerRaidModal: isRaid
      });
    }

    advanceBarbarian() {
      const next = Math.min(C.RULES.BARBARIAN_RAID_STEP, this.state.barbarian.position + 1);
      this.setBarbarianPosition(next);
    }

    resolveBarbarianRaid() {
      const result = evaluateBarbarianRaid(this.state);
      this.pushUndo();

      let sound = 'defendSuccess';
      let toast = '';

      if (result.outcome === 'hero' && result.heroWinnerId) {
        const winner = getPlayerById(this.state, result.heroWinnerId);
        if (winner) {
          winner.heroes += 1;
          toast = `🛡️ 防衛成功！${winner.name} が「カタンの守護者 (+1点)」を獲得！`;
          this.addLog('award', toast, winner.id);
        }
      } else if (result.outcome === 'tie') {
        const names = result.tiedPlayerIds.map((id) => getPlayerById(this.state, id)?.name).join('・');
        toast = `🛡️ 防衛成功（同率トップ：${names}）！各自好きな進歩カードを1枚獲得`;
        this.addLog('award', toast);
      } else if (result.outcome === 'peaceful') {
        toast = '🛡️ 蛮族襲撃を通過（防衛成功・英雄獲得なし）';
        this.addLog('raid', toast);
      } else if (result.outcome === 'pillage') {
        sound = 'destroy';
        const names = [];
        result.victimIds.forEach((id) => {
          const v = getPlayerById(this.state, id);
          if (v && v.cities > 0) {
            v.cities -= 1;
            v.settlements += 1;
            if (v.walls > v.cities) v.walls = v.cities;
            names.push(v.name);
          }
        });
        toast = `💥 防衛失敗… ${names.join('・')} の都市が破壊され開拓地へ降格！`;
        this.addLog('raid', toast);
      } else if (result.outcome === 'no_vulnerable') {
        sound = 'barbarianStep';
        toast = '🏰 防衛失敗だが破壊可能な都市なし（メトロポリスにより全都市保護）';
        this.addLog('raid', toast);
      }

      // Official rule: deactivate ALL knights across all players after every raid
      this.state.players.forEach((p) => {
        p.knights.forEach((k) => { k.active = false; });
      });

      this.state.barbarian.position = 0;
      this.state.barbarian.pendingRaid = false;
      this.state.barbarian.raidsCompleted += 1;

      this.recordVpSnapshot(`襲撃#${this.state.barbarian.raidsCompleted}`);
      const newWinner = this.checkVictory();
      if (newWinner) sound = 'victory';
      this.emit({ action: 'resolveRaid', sound, newWinner, toast, raidResult: result });
      return result;
    }

    // ===== Dice & Turn Progression =====

    recordDiceRoll(white, red, eventFace) {
      const w = Math.max(1, Math.min(6, Number(white) || 1));
      const r = Math.max(1, Math.min(6, Number(red) || 1));
      const validEvents = ['barbarian', 'trade', 'politics', 'science'];
      const ev = validEvents.includes(eventFace) ? eventFace : 'barbarian';
      const sum = w + r;

      this.pushUndo();

      const progressWinners = getProgressWinners(this.state, ev, r);
      const activePlayer = this.state.players[this.state.turn.activePlayerIndex];

      this.state.dice.totalRolls += 1;
      this.state.dice.sumCounts[sum] = (this.state.dice.sumCounts[sum] || 0) + 1;
      this.state.dice.eventCounts[ev] = (this.state.dice.eventCounts[ev] || 0) + 1;
      this.state.dice.lastRoll = {
        white: w,
        red: r,
        sum,
        event: ev,
        turnNumber: this.state.turn.number,
        rollerId: activePlayer ? activePlayer.id : null,
        progressWinners
      };

      const faceMeta = C.EVENT_DIE_FACES.find((f) => f.id === ev);
      let detail = `🎲 出目【${sum}】（白${w} + 赤${r}） / ${faceMeta.icon}${faceMeta.short}`;
      if (progressWinners.length > 0) {
        detail += ` → 進歩カード：${progressWinners.map((x) => x.playerName).join('・')}`;
      }
      this.addLog('dice', detail, activePlayer ? activePlayer.id : null);

      let triggerRaidModal = false;
      let sound = sum === 7 ? 'robber' : 'click';

      if (ev === 'barbarian' && this.state.config.autoAdvanceBarbarian) {
        const nextPos = Math.min(C.RULES.BARBARIAN_RAID_STEP, this.state.barbarian.position + 1);
        this.state.barbarian.position = nextPos;
        if (nextPos >= C.RULES.BARBARIAN_RAID_STEP) {
          this.state.barbarian.pendingRaid = true;
          triggerRaidModal = true;
          sound = 'raidAlarm';
          this.addLog('raid', '⛵🔥 蛮族船がマス 7 に到達！襲撃発生！！');
        } else {
          sound = sum === 7 ? 'robber' : 'barbarianStep';
        }
      }

      this.emit({
        action: 'diceRoll',
        sound,
        triggerRaidModal,
        lastRoll: this.state.dice.lastRoll
      });
      return this.state.dice.lastRoll;
    }

    rollRandomDice() {
      const white = Math.floor(Math.random() * 6) + 1;
      const red = Math.floor(Math.random() * 6) + 1;
      // 3/6 barbarian, 1/6 trade, 1/6 politics, 1/6 science
      const evRoll = Math.floor(Math.random() * 6);
      const evMap = ['barbarian', 'barbarian', 'barbarian', 'trade', 'politics', 'science'];
      return this.recordDiceRoll(white, red, evMap[evRoll]);
    }

    nextTurn() {
      this.pushUndo();
      this.state.turn.activePlayerIndex = (this.state.turn.activePlayerIndex + 1) % this.state.players.length;
      this.state.turn.number += 1;
      const nextP = this.state.players[this.state.turn.activePlayerIndex];
      this.recordVpSnapshot();
      this.addLog('turn', `▶ ターン ${this.state.turn.number}：${nextP.name} の手番`, nextP.id);
      this.emit({ action: 'nextTurn', sound: 'turn' });
    }

    setActivePlayer(index) {
      if (index < 0 || index >= this.state.players.length) return;
      if (index === this.state.turn.activePlayerIndex) return;
      this.pushUndo();
      this.state.turn.activePlayerIndex = index;
      const p = this.state.players[index];
      this.addLog('turn', `🎯 手番を ${p.name} に変更`, p.id);
      this.emit({ action: 'setActivePlayer', sound: 'click' });
    }
  }

  Kishitan.State = {
    createInitialState,
    getPlayerById,
    getPlayerMetropolisTracks,
    getPlayerVpBreakdown,
    getPlayerActiveKnightPower,
    getPlayerTotalKnightPower,
    getTotalCities,
    getTotalActiveKnightPower,
    getVulnerableCitiesCount,
    getHandLimit,
    getProgressWinners,
    evaluateBarbarianRaid,
    computeEndgameAwards,
    GameStore
  };
})(typeof window !== 'undefined' ? window : globalThis);

(function (global) {
  'use strict';

  const Kishitan = global.Kishitan;
  const C = Kishitan.Constants;
  const S = Kishitan.State;
  const Sound = Kishitan.Sound;
  const Charts = Kishitan.Charts;

  const store = new S.GameStore();

  // Transient UI state (not persisted)
  const ui = {
    activeTab: 'board',
    manualDiceOpen: false,
    manualWhite: 3,
    manualRed: 4,
    manualEvent: 'barbarian',
    isRolling: false,
    editingPlayerId: null,
    setupDraft: null
  };

  function esc(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function showToast(message, variant = 'default') {
    if (!message) return;
    const container = document.getElementById('toast-container');
    if (!container) return;
    const el = document.createElement('div');
    el.className = `toast ${variant === 'danger' ? 'toast-danger' : variant === 'success' ? 'toast-success' : ''}`;
    el.textContent = message;
    container.appendChild(el);
    setTimeout(() => {
      el.style.opacity = '0';
      el.style.transform = 'translateY(6px)';
      el.style.transition = 'opacity 0.25s ease, transform 0.25s ease';
      setTimeout(() => el.remove(), 260);
    }, 3200);
  }

  function openModal(id) {
    const el = document.getElementById(id);
    if (!el) return;
    el.classList.add('open');
    el.setAttribute('aria-hidden', 'false');
  }

  function closeModal(id) {
    const el = document.getElementById(id);
    if (!el) return;
    el.classList.remove('open');
    el.setAttribute('aria-hidden', 'true');
    if (id === 'modal-victory') {
      Charts.Confetti.stop();
    }
  }

  function syncAudioConfig(state) {
    Sound.setEnabled(state.config.soundEnabled);
    Sound.setVolume(state.config.soundVolume);
    const icon = document.getElementById('sound-icon');
    if (icon) {
      icon.textContent = state.config.soundEnabled ? '🔊' : '🔇';
    }
  }

  // ===== Renderers =====

  function renderHeader(state) {
    const turnCluster = document.getElementById('turn-cluster');
    const activeP = state.players[state.turn.activePlayerIndex] || state.players[0];
    const color = C.getColorById(activeP.colorId);

    turnCluster.innerHTML = `
      <span class="turn-badge">TURN ${state.turn.number}</span>
      <span class="turn-player-pill" style="border-color:${color.hex}66">
        <span class="color-dot" style="background:${color.hex}; box-shadow: 0 0 8px ${color.glow}"></span>
        <span>${esc(activeP.name)} の手番</span>
      </span>
      <button type="button" class="btn-next-turn" data-action="next-turn" title="次のプレイヤーへ (N)">
        次のターン ▶
      </button>
    `;

    const undoBtn = document.getElementById('btn-undo');
    const redoBtn = document.getElementById('btn-redo');
    if (undoBtn) undoBtn.disabled = !store.canUndo();
    if (redoBtn) redoBtn.disabled = !store.canRedo();
  }

  function renderBarbarianPanel(state) {
    const el = document.getElementById('barbarian-panel');
    const pos = state.barbarian.position;
    const totalCities = S.getTotalCities(state);
    const totalDefense = S.getTotalActiveKnightPower(state);
    const diff = totalDefense - totalCities;
    const safe = diff >= 0;

    let nodesHtml = '';
    for (let i = 0; i <= C.RULES.BARBARIAN_RAID_STEP; i++) {
      const isCurrent = i === pos;
      const isPassed = i < pos;
      const isRaid = i === C.RULES.BARBARIAN_RAID_STEP;
      const cls = ['track-node'];
      if (isPassed) cls.push('passed');
      if (isCurrent) cls.push('current');
      if (isRaid) cls.push('raid-node');

      nodesHtml += `
        <button type="button" class="${cls.join(' ')}" data-action="set-barbarian" data-pos="${i}" title="蛮族船をマス ${i} に設定">
          ${isCurrent ? `<span class="ship-emoji">${isRaid ? '🔥' : '⛵'}</span>` : `<span>${isRaid ? '🏰' : (i === 0 ? '海' : i)}</span>`}
          <small>${isRaid ? '襲撃' : `${i}/7`}</small>
        </button>
      `;
    }

    el.innerHTML = `
      <div class="deck-head">
        <div class="deck-title">⛵ 蛮族船トラック＆カタン防衛戦況 <span class="muted" style="font-size:0.75rem; font-family:var(--font-sans)">（過去襲撃 ${state.barbarian.raidsCompleted}回）</span></div>
        <div class="barbarian-controls">
          <button type="button" class="mini-btn" data-action="advance-barbarian" title="蛮族船を1マス前進">⛵ +1前進</button>
          <button type="button" class="mini-btn ${state.barbarian.pendingRaid ? 'danger-btn' : 'gold-btn'}" data-action="open-raid-modal">
            ${state.barbarian.pendingRaid ? '🔥 襲撃を処理！' : '⚔️ 襲撃判定'}
          </button>
        </div>
      </div>
      <div class="barbarian-track">${nodesHtml}</div>
      <div class="defense-row">
        <div class="defense-metrics">
          <div class="metric-chip" title="全プレイヤーの都市数の合計＝蛮族の攻撃力">
            <span>🏰 蛮族戦力 (総都市)</span>
            <strong style="color:#fca5a5">${totalCities}</strong>
          </div>
          <span class="muted">VS</span>
          <div class="metric-chip" title="全プレイヤーの活性騎士戦力の合計＝カタンの防衛力">
            <span>⚔️ 活性騎士総戦力</span>
            <strong style="color:#86efac">${totalDefense}</strong>
          </div>
        </div>
        <div class="defense-status ${safe ? 'safe' : 'danger'}">
          ${safe ? `🛡️ 防衛圏内 (+${diff})` : `🔥 防衛失敗危機 (${diff})`}
        </div>
      </div>
    `;
  }

  function renderDicePanel(state) {
    const el = document.getElementById('dice-panel');
    const last = state.dice.lastRoll;
    const evFace = last
      ? C.EVENT_DIE_FACES.find((f) => f.id === last.event) || C.EVENT_DIE_FACES[0]
      : null;

    let outcomeHtml = '<span class="muted">「ダイスを振る」または物理ダイスを記録すると、イベント＆進歩カード獲得者を自動判定します。</span>';
    if (last) {
      const parts = [];
      if (last.sum === 7) {
        if (state.barbarian.raidsCompleted === 0) {
          parts.push('<span style="color:#fca5a5; font-weight:700">⚠️ 7出現！手札バースト判定（※初回蛮族襲撃前のため盗賊移動なし）</span>');
        } else {
          parts.push('<span style="color:#fca5a5; font-weight:700">🦹 7出現！手札バースト確認＆盗賊を移動</span>');
        }
      }
      if (last.event === 'barbarian') {
        const pos = state.barbarian.position;
        parts.push(`<span style="color:#f87171; font-weight:700">⛵ 蛮族船${state.config.autoAdvanceBarbarian ? `が前進（現在 ${pos}/7）` : 'が出現（手動進行設定）'}</span>`);
      } else {
        const track = C.DEV_TRACKS.find((t) => t.key === last.event);
        if (last.progressWinners && last.progressWinners.length > 0) {
          const pills = last.progressWinners.map((w) => {
            const col = C.getColorById(w.colorId);
            return `<span class="winner-pill" style="background:${col.soft}; border-color:${col.hex}; color:${col.text}">${esc(w.playerName)} (Lv.${w.level})</span>`;
          }).join('');
          parts.push(`<span style="color:${track.color}; font-weight:700">${track.icon} ${track.name}カード獲得 (赤${last.red}):</span> ${pills}`);
        } else {
          parts.push(`<span class="muted">${track.icon} ${track.name} (赤${last.red}) — 進歩カード獲得者なし</span>`);
        }
      }
      outcomeHtml = parts.join(' <span class="muted">|</span> ');
    }

    let manualHtml = '';
    if (ui.manualDiceOpen) {
      const mkNumBtns = (group, current) => [1, 2, 3, 4, 5, 6].map((n) =>
        `<button type="button" class="die-pick-btn ${current === n ? 'selected' : ''}" data-action="pick-manual" data-group="${group}" data-val="${n}">${n}</button>`
      ).join('');

      const evBtns = C.EVENT_DIE_FACES.map((f) =>
        `<button type="button" class="die-pick-btn ${ui.manualEvent === f.id ? 'selected' : ''}" data-action="pick-manual" data-group="event" data-val="${f.id}">${f.icon}${f.short}</button>`
      ).join('');

      manualHtml = `
        <div class="manual-dice-bar">
          <div class="manual-dice-row"><label>⬜ 白ダイス</label>${mkNumBtns('white', ui.manualWhite)}</div>
          <div class="manual-dice-row"><label>🟥 赤ダイス</label>${mkNumBtns('red', ui.manualRed)}</div>
          <div class="manual-dice-row"><label>🎲 イベント</label>${evBtns}</div>
          <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; margin-top:2px;">
            <span class="muted" style="font-size:0.78rem">合計: <strong>${ui.manualWhite + ui.manualRed}</strong></span>
            <button type="button" class="mini-btn gold-btn" data-action="submit-manual-dice">✓ この出目を記録</button>
          </div>
        </div>
      `;
    }

    el.innerHTML = `
      <div class="deck-head">
        <div class="deck-title">🎲 ダイス＆イベント判定 <span class="muted" style="font-size:0.74rem; font-family:var(--font-sans)">（計 ${state.dice.totalRolls}投）</span></div>
        <button type="button" class="mini-btn ${ui.manualDiceOpen ? 'gold-btn' : ''}" data-action="toggle-manual-dice">
          📝 リアルダイス入力
        </button>
      </div>
      <div class="dice-stage">
        <div class="dice-trio">
          <div class="die-box die-white ${ui.isRolling ? 'rolling' : ''}" id="die-white-el">
            <span>${last ? last.white : '–'}</span>
            <span class="die-caption">白</span>
          </div>
          <div class="die-box die-red ${ui.isRolling ? 'rolling' : ''}" id="die-red-el">
            <span>${last ? last.red : '–'}</span>
            <span class="die-caption">赤</span>
          </div>
          <div class="die-box die-event ${ui.isRolling ? 'rolling' : ''}" id="die-event-el" style="${evFace ? `border-color:${evFace.color}` : ''}">
            <span>${evFace ? evFace.icon : '🎲'}</span>
            <span class="die-caption">${evFace ? evFace.short : 'EVENT'}</span>
          </div>
          <div class="dice-sum-badge ${last && last.sum === 7 ? 'is-seven' : ''}">
            <span class="sum-num">${last ? last.sum : '–'}</span>
            <small>合計</small>
          </div>
        </div>
        <button type="button" class="btn-roll-dice" data-action="roll-dice" ${ui.isRolling ? 'disabled' : ''} title="ダイスを振る (R)">
          🎲 ダイスを振る
        </button>
      </div>
      <div class="dice-outcome-bar">${outcomeHtml}</div>
      ${manualHtml}
    `;
  }

  function renderAwardsBanner(state) {
    const el = document.getElementById('awards-banner');
    const ownerTag = (playerId) => {
      const p = S.getPlayerById(state, playerId);
      if (!p) return '<span class="muted">未獲得</span>';
      const col = C.getColorById(p.colorId);
      return `<span style="color:${col.text}; font-weight:800">● ${esc(p.name)}</span>`;
    };

    el.innerHTML = `
      <div class="award-summary-chip">🛤️ <strong>最長交易路 (+2)</strong>: ${ownerTag(state.awards.longestRoadPlayerId)}</div>
      <div class="award-summary-chip">⚖️ <strong>商人 (+1)</strong>: ${ownerTag(state.awards.merchantPlayerId)}</div>
      <div class="award-summary-chip">👑 <strong style="color:var(--trade)">商業メトロ (+2)</strong>: ${ownerTag(state.awards.metropolis.trade)}</div>
      <div class="award-summary-chip">👑 <strong style="color:var(--politics)">政治メトロ (+2)</strong>: ${ownerTag(state.awards.metropolis.politics)}</div>
      <div class="award-summary-chip">👑 <strong style="color:var(--science)">科学メトロ (+2)</strong>: ${ownerTag(state.awards.metropolis.science)}</div>
    `;
  }

  function renderPlayersGrid(state) {
    const grid = document.getElementById('players-grid');
    const targetVp = state.config.targetVp;

    grid.innerHTML = state.players.map((p, idx) => {
      const col = C.getColorById(p.colorId);
      const vp = S.getPlayerVpBreakdown(state, p.id);
      const isActiveTurn = idx === state.turn.activePlayerIndex;
      const isWinner = state.victory.winnerId === p.id;
      const isReach = !isWinner && vp.total === targetVp - 1;
      const progressPct = Math.min(100, Math.round((vp.total / targetVp) * 100));

      const hasLongestRoad = state.awards.longestRoadPlayerId === p.id;
      const hasMerchant = state.awards.merchantPlayerId === p.id;
      const activeKnightPower = S.getPlayerActiveKnightPower(p);
      const totalKnightPower = S.getPlayerTotalKnightPower(p);
      const handLimit = S.getHandLimit(p);

      // Dev tracks HTML
      const devHtml = C.DEV_TRACKS.map((track) => {
        const lv = p.dev[track.key] || 0;
        const ownsMetro = state.awards.metropolis[track.key] === p.id;
        const pips = [1, 2, 3, 4, 5].map((n) => {
          const filled = lv >= n;
          const isMetroZone = n >= 4;
          return `
            <button type="button"
              class="dev-pip ${filled ? 'filled' : ''} ${isMetroZone ? 'metro-zone' : ''}"
              style="--track-color:${track.color}"
              data-action="set-dev-exact"
              data-player="${p.id}"
              data-track="${track.key}"
              data-level="${lv === n ? n - 1 : n}"
              title="${track.name} ${track.levels[n]}">
              ${n}
            </button>
          `;
        }).join('');

        return `
          <div class="dev-row">
            <span class="dev-name" style="color:${track.color}" title="${track.levels[lv]}">${track.icon}${track.name}</span>
            <div class="dev-pips">${pips}</div>
            <div class="dev-mini-steps">
              <button type="button" class="dev-mini-btn" data-action="dev-delta" data-player="${p.id}" data-track="${track.key}" data-delta="-1" ${lv <= 0 ? 'disabled' : ''}>−</button>
              <button type="button" class="dev-mini-btn" data-action="dev-delta" data-player="${p.id}" data-track="${track.key}" data-delta="1" ${lv >= 5 ? 'disabled' : ''}>+</button>
            </div>
            <button type="button"
              class="metro-btn ${ownsMetro ? 'owned' : ''}"
              data-action="toggle-metro"
              data-player="${p.id}"
              data-track="${track.key}"
              title="${track.name}メトロポリス (+2点) を手動切替">
              👑${ownsMetro ? '+2' : ''}
            </button>
          </div>
        `;
      }).join('');

      // Knights HTML
      const knightsChipsHtml = p.knights.length > 0
        ? p.knights.map((k) => `
            <div class="knight-chip ${k.active ? 'active' : ''}">
              <button type="button" class="knight-toggle" data-action="toggle-knight" data-player="${p.id}" data-knight="${k.id}" title="クリックで活性/非活性を切替">
                <span>${k.active ? '⚔️' : '🛡️'}</span>
                <span>Lv.${k.level}</span>
                <small style="opacity:0.75">${k.active ? '活性' : '休'}</small>
              </button>
              ${k.level < 3 ? `<button type="button" class="knight-act-btn" data-action="promote-knight" data-player="${p.id}" data-knight="${k.id}" title="Lv.${k.level + 1}へ昇格">⬆</button>` : ''}
              <button type="button" class="knight-act-btn" data-action="remove-knight" data-player="${p.id}" data-knight="${k.id}" title="騎士を除去">×</button>
            </div>
          `).join('')
        : '<span class="muted" style="font-size:0.76rem">配置された騎士はまだいません</span>';

      return `
        <article class="player-card ${isActiveTurn ? 'is-active-turn' : ''} ${isWinner ? 'is-winner' : ''}"
                 style="--p-color:${col.hex}; --p-glow:${col.glow}">
          <div class="p-header">
            <div class="p-identity">
              <div class="p-name-row">
                <span class="p-swatch"></span>
                <button type="button" class="p-name-btn" data-action="edit-player" data-player="${p.id}" title="クリックして名前・色を編集">
                  ${esc(p.name)}
                </button>
              </div>
              <div class="p-badges">
                ${isActiveTurn
                  ? '<span class="p-tag turn-tag">▶ 現在の手番</span>'
                  : `<button type="button" class="p-tag" data-action="set-active-player" data-index="${idx}" title="このプレイヤーを手番にする">手番にする</button>`
                }
                ${isWinner ? '<span class="p-tag win-tag">👑 勝利！</span>' : ''}
                ${isReach ? '<span class="p-tag reach-tag">🔥 リーチ！</span>' : ''}
                <span class="p-tag" title="7が出たときバーストしない上限枚数 (7 + 城壁×2)">✋上限 ${handLimit}枚</span>
              </div>
            </div>
            <div class="p-vp-box">
              <div class="p-vp-num">${vp.total}</div>
              <div class="p-vp-target">/ ${targetVp} VP</div>
            </div>
          </div>

          <div class="vp-progress-track">
            <div class="vp-progress-fill" style="width:${progressPct}%"></div>
          </div>

          <div class="quick-actions">
            <button type="button" class="quick-btn" data-action="upgrade-city" data-player="${p.id}" title="開拓地を1つ都市にアップグレード">
              🏠→🏰 都市化
            </button>
            <button type="button" class="quick-btn destructive" data-action="downgrade-city" data-player="${p.id}" title="蛮族被害などで都市を開拓地に降格">
              💥 都市破壊
            </button>
            <button type="button" class="quick-btn ${hasLongestRoad ? 'active-award' : ''}" data-action="toggle-road" data-player="${p.id}">
              🛤️ 最長交易路 ${hasLongestRoad ? '(+2)' : ''}
            </button>
            <button type="button" class="quick-btn ${hasMerchant ? 'active-award' : ''}" data-action="toggle-merchant" data-player="${p.id}">
              ⚖️ 商人 ${hasMerchant ? '(+1)' : ''}
            </button>
          </div>

          <div class="stat-grid">
            <div class="stat-row">
              <div class="stat-label">🏠 開拓地<small>各1pt (計${vp.settlements})</small></div>
              <div class="stepper">
                <button type="button" class="step-btn" data-action="stat" data-player="${p.id}" data-field="settlements" data-delta="-1" ${p.settlements <= 0 ? 'disabled' : ''}>−</button>
                <span class="step-val">${p.settlements}</span>
                <button type="button" class="step-btn" data-action="stat" data-player="${p.id}" data-field="settlements" data-delta="1">+</button>
              </div>
            </div>
            <div class="stat-row">
              <div class="stat-label">🏰 都市<small>各2pt (計${vp.cities})</small></div>
              <div class="stepper">
                <button type="button" class="step-btn" data-action="stat" data-player="${p.id}" data-field="cities" data-delta="-1" ${p.cities <= 0 ? 'disabled' : ''}>−</button>
                <span class="step-val">${p.cities}</span>
                <button type="button" class="step-btn" data-action="stat" data-player="${p.id}" data-field="cities" data-delta="1">+</button>
              </div>
            </div>
            <div class="stat-row">
              <div class="stat-label">🛡️ 英雄<small>防衛勝利 (+${vp.heroes})</small></div>
              <div class="stepper">
                <button type="button" class="step-btn" data-action="stat" data-player="${p.id}" data-field="heroes" data-delta="-1" ${p.heroes <= 0 ? 'disabled' : ''}>−</button>
                <span class="step-val">${p.heroes}</span>
                <button type="button" class="step-btn" data-action="stat" data-player="${p.id}" data-field="heroes" data-delta="1">+</button>
              </div>
            </div>
            <div class="stat-row">
              <div class="stat-label">📜 VPカード<small>印刷機/憲法 (+${vp.vpCards})</small></div>
              <div class="stepper">
                <button type="button" class="step-btn" data-action="stat" data-player="${p.id}" data-field="vpCards" data-delta="-1" ${p.vpCards <= 0 ? 'disabled' : ''}>−</button>
                <span class="step-val">${p.vpCards}</span>
                <button type="button" class="step-btn" data-action="stat" data-player="${p.id}" data-field="vpCards" data-delta="1">+</button>
              </div>
            </div>
            <div class="stat-row full-span">
              <div class="stat-label">🧱 城壁 <small>1つにつき手札上限+2（現在上限 ${handLimit}枚 / 最大3）</small></div>
              <div class="stepper">
                <button type="button" class="step-btn" data-action="stat" data-player="${p.id}" data-field="walls" data-delta="-1" ${p.walls <= 0 ? 'disabled' : ''}>−</button>
                <span class="step-val">${p.walls}</span>
                <button type="button" class="step-btn" data-action="stat" data-player="${p.id}" data-field="walls" data-delta="1">+</button>
              </div>
            </div>
          </div>

          <div class="card-section-title">
            <span>🏛️ 都市開発＆メトロポリス</span>
            <span>計 +${vp.metropolis}pt</span>
          </div>
          <div class="dev-tracks-box">${devHtml}</div>

          <div class="card-section-title">
            <span>⚔️ 騎士団</span>
            <span style="color:${activeKnightPower > 0 ? '#86efac' : 'var(--text-muted)'}">活性戦力 ${activeKnightPower} / 総戦力 ${totalKnightPower}</span>
          </div>
          <div class="knights-box">
            <div class="knights-chips">${knightsChipsHtml}</div>
            <div class="knight-controls">
              <button type="button" class="mini-btn" data-action="add-knight" data-player="${p.id}" data-active="0">+ 騎士雇用(休)</button>
              <button type="button" class="mini-btn gold-btn" data-action="add-knight" data-player="${p.id}" data-active="1">+ 活性雇用</button>
              ${p.knights.length > 0 ? `
                <button type="button" class="mini-btn" data-action="batch-knight" data-player="${p.id}" data-active="1">全活性</button>
                <button type="button" class="mini-btn" data-action="batch-knight" data-player="${p.id}" data-active="0">全休止</button>
              ` : ''}
            </div>
          </div>
        </article>
      `;
    }).join('');
  }

  function renderStatsTab(state) {
    const el = document.getElementById('stats-content');
    const totalRolls = state.dice.totalRolls || 0;

    const eventCards = C.EVENT_DIE_FACES.map((f) => {
      const cnt = state.dice.eventCounts[f.id] || 0;
      const pct = totalRolls > 0 ? Math.round((cnt / totalRolls) * 100) : 0;
      return `
        <div class="event-stat-card">
          <span>${f.icon} ${f.short}</span>
          <strong style="color:${f.color}">${cnt}回 <small class="muted">(${pct}%)</small></strong>
        </div>
      `;
    }).join('');

    const ranked = [...state.players]
      .map((p) => ({ p, vp: S.getPlayerVpBreakdown(state, p.id) }))
      .sort((a, b) => b.vp.total - a.vp.total);

    const rowsHtml = ranked.map(({ p, vp }, i) => {
      const col = C.getColorById(p.colorId);
      return `
        <tr>
          <td>
            <span style="display:inline-flex; align-items:center; gap:6px; font-weight:700">
              <span class="muted">#${i + 1}</span>
              <span class="color-dot" style="background:${col.hex}"></span>
              ${esc(p.name)}
            </span>
          </td>
          <td>${vp.settlements}</td>
          <td>${vp.cities}</td>
          <td>${vp.metropolis}</td>
          <td>${vp.longestRoad}</td>
          <td>${vp.merchant}</td>
          <td>${vp.heroes}</td>
          <td>${vp.vpCards}</td>
          <td style="font-weight:900; color:var(--gold-bright); font-size:0.95rem">${vp.total}</td>
        </tr>
      `;
    }).join('');

    el.innerHTML = `
      <div class="panel-card">
        <div class="panel-head">
          <h2>📈 勝利点（VP）推移グラフ</h2>
          <span class="muted" style="font-size:0.78rem">目標 ${state.config.targetVp}点</span>
        </div>
        ${Charts.renderVpChartSvg(state)}
      </div>

      <div class="panel-card">
        <div class="panel-head">
          <h2>🎲 出目統計（総投数 ${totalRolls}）</h2>
          <span class="muted" style="font-size:0.75rem">破線＝2d6理論期待値</span>
        </div>
        ${Charts.renderDiceChartSvg(state)}
        <div class="event-stat-bars">${eventCards}</div>
      </div>

      <div class="panel-card" style="grid-column: 1 / -1; overflow-x:auto">
        <div class="panel-head">
          <h2>👑 勝利点内訳リーダーボード</h2>
          ${state.victory.winnerId ? '<button type="button" class="mini-btn gold-btn" data-action="open-victory-modal">🏆 リザルト画面を開く</button>' : ''}
        </div>
        <table class="breakdown-table">
          <thead>
            <tr>
              <th>プレイヤー</th>
              <th>開拓地</th>
              <th>都市</th>
              <th>メトロ</th>
              <th>最長路</th>
              <th>商人</th>
              <th>英雄</th>
              <th>VP札</th>
              <th>合計VP</th>
            </tr>
          </thead>
          <tbody>${rowsHtml}</tbody>
        </table>
      </div>
    `;
  }

  function renderLogTab(state) {
    const list = document.getElementById('log-list');
    const count = document.getElementById('log-count');
    count.textContent = `最新 ${state.logs.length} 件`;

    list.innerHTML = state.logs.map((entry) => `
      <div class="log-item type-${esc(entry.type)}">
        <span class="log-meta">T${entry.turn} · ${esc(entry.time)}</span>
        <span>${esc(entry.message)}</span>
      </div>
    `).join('');
  }

  function renderReferenceTab() {
    const el = document.getElementById('reference-content');
    if (el.dataset.rendered === '1') return;
    el.dataset.rendered = '1';

    const R = C.REFERENCE_DATA;
    el.innerHTML = `
      <div class="panel-card">
        <div class="panel-head"><h2>🔨 建設・騎士・開発コスト表</h2></div>
        <table class="ref-table">
          <thead><tr><th>アクション</th><th>必要コスト</th><th>備考</th></tr></thead>
          <tbody>
            ${R.costs.map((c) => `<tr><td><strong>${esc(c.name)}</strong></td><td style="color:var(--gold-bright)">${esc(c.cost)}</td><td class="muted">${esc(c.note)}</td></tr>`).join('')}
          </tbody>
        </table>
      </div>

      <div class="panel-card">
        <div class="panel-head"><h2>📜 進歩カード取得条件（赤ダイス対応）</h2></div>
        <table class="ref-table">
          <thead><tr><th>都市開発Lv</th><th>獲得できる赤ダイス出目</th><th>確率</th></tr></thead>
          <tbody>
            ${R.progressCondition.map((r) => `<tr><td><strong>${esc(r.level)}</strong></td><td style="color:var(--gold-bright); font-weight:700">${esc(r.red)}</td><td class="muted">${esc(r.prob)}</td></tr>`).join('')}
          </tbody>
        </table>
        <div class="panel-head" style="margin-top:16px"><h2>📦 資源 ⇄ 交易品 対応表</h2></div>
        <table class="ref-table">
          <thead><tr><th>資源（地形）</th><th>都市の交易品</th><th>対応開発分野</th></tr></thead>
          <tbody>
            ${R.commodities.map((c) => `<tr><td>${esc(c.resource)} <span class="muted">(${esc(c.hex)})</span></td><td><strong>${esc(c.commodity)}</strong></td><td>${esc(c.track)}</td></tr>`).join('')}
          </tbody>
        </table>
      </div>

      <div class="panel-card">
        <div class="panel-head"><h2>👑 勝利点（VP）計算ルール一覧</h2></div>
        <table class="ref-table">
          <thead><tr><th>項目</th><th>勝利点</th><th>詳細</th></tr></thead>
          <tbody>
            ${R.vpTable.map((v) => `<tr><td><strong>${esc(v.item)}</strong></td><td style="color:var(--gold-bright); font-weight:700; white-space:nowrap">${esc(v.vp)}</td><td class="muted">${esc(v.rule)}</td></tr>`).join('')}
          </tbody>
        </table>
      </div>

      <div class="panel-card">
        <div class="panel-head"><h2>⚠️ 忘れがちな騎士タン公式裁定</h2></div>
        <ul class="faq-list">
          ${R.faq.map((line) => `<li>${esc(line)}</li>`).join('')}
        </ul>
      </div>
    `;
  }

  function renderRaidModal(state) {
    const evalRes = S.evaluateBarbarianRaid(state);
    const body = document.getElementById('raid-modal-body');
    const footer = document.getElementById('raid-modal-footer');

    let outcomeMsg = '';
    if (evalRes.outcome === 'hero') {
      const winner = S.getPlayerById(state, evalRes.heroWinnerId);
      outcomeMsg = `🛡️ <strong>カタン防衛成功！</strong> 単独トップの <strong>${esc(winner.name)}</strong> が「カタンの守護者（英雄 +1点）」を獲得します！`;
    } else if (evalRes.outcome === 'tie') {
      const names = evalRes.tiedPlayerIds.map((id) => esc(S.getPlayerById(state, id)?.name)).join('・');
      outcomeMsg = `⚖️ <strong>カタン防衛成功（同率トップ）！</strong> ${names} は英雄ポイントの代わりに、好きな進歩カードを1枚ずつ引いてください。`;
    } else if (evalRes.outcome === 'peaceful') {
      outcomeMsg = `🛡️ 防衛成功（双方戦力0のため英雄獲得なし）。`;
    } else if (evalRes.outcome === 'pillage') {
      const names = evalRes.victimIds.map((id) => esc(S.getPlayerById(state, id)?.name)).join('・');
      outcomeMsg = `💥 <strong>カタン防衛失敗！</strong> 活性戦力最少の <strong>${names}</strong> は都市を1つ破壊され、開拓地へ降格します！`;
    } else {
      outcomeMsg = `🏰 <strong>防衛失敗</strong>ですが、全都市がメトロポリスで保護されているため破壊される都市はありません！`;
    }

    const powerRows = evalRes.playerPowers
      .slice()
      .sort((a, b) => b.activePower - a.activePower)
      .map((row) => {
        const col = C.getColorById(row.colorId);
        const isHero = evalRes.heroWinnerId === row.playerId || evalRes.tiedPlayerIds.includes(row.playerId);
        const isVictim = evalRes.victimIds.includes(row.playerId);
        const cls = isHero ? 'highlight-good' : (isVictim ? 'highlight-bad' : '');
        const tag = isHero
          ? (evalRes.outcome === 'hero' ? '🏆 英雄 +1pt' : '📜 進歩カード+1')
          : isVictim
            ? '💥 都市破壊対象'
            : (row.cities > 0 && row.vulnerableCities === 0 ? '👑 メトロ保護済' : '');

        return `
          <div class="raid-power-row ${cls}">
            <span style="display:inline-flex; align-items:center; gap:7px; font-weight:700">
              <span class="color-dot" style="background:${col.hex}"></span>
              ${esc(row.name)}
              <small class="muted">(都市:${row.cities})</small>
            </span>
            <span style="display:inline-flex; align-items:center; gap:10px">
              <strong>⚔️ 活性戦力 ${row.activePower}</strong>
              ${tag ? `<span style="font-weight:800; font-size:0.8rem">${tag}</span>` : ''}
            </span>
          </div>
        `;
      }).join('');

    body.innerHTML = `
      <div class="raid-vs-banner">
        <div>
          <div class="muted" style="font-size:0.78rem">⛵ 蛮族の攻撃力（総都市数）</div>
          <div class="raid-score-big" style="color:#fca5a5">${evalRes.barbarianStrength}</div>
        </div>
        <div style="font-weight:900; color:var(--gold-bright); font-size:1.1rem">VS</div>
        <div>
          <div class="muted" style="font-size:0.78rem">⚔️ カタン防衛力（活性騎士合計）</div>
          <div class="raid-score-big" style="color:#86efac">${evalRes.catanDefense}</div>
        </div>
      </div>

      <div class="raid-outcome-box ${evalRes.defended ? 'success' : 'fail'}">
        ${outcomeMsg}
      </div>

      <div>
        <div class="muted" style="font-size:0.78rem; margin-bottom:6px">各プレイヤーの活性騎士戦力一覧：</div>
        <div class="raid-power-list">${powerRows}</div>
      </div>

      <p class="muted" style="font-size:0.78rem; margin:0">
        ※「襲撃を確定する」を押すと、上記の結果が反映され、公式ルール通り<strong>全プレイヤーの騎士が非活性に戻り</strong>、蛮族船がスタート位置（0/7）へ戻ります。
      </p>
    `;

    footer.innerHTML = `
      <button type="button" class="btn-secondary" data-close-modal="modal-raid">あとで処理（盤面を調整）</button>
      <button type="button" class="${evalRes.defended ? 'btn-primary' : 'btn-danger'}" data-action="confirm-raid">
        ⚔️ 襲撃を確定する
      </button>
    `;
  }

  function renderVictoryModal(state) {
    const winner = S.getPlayerById(state, state.victory.winnerId);
    if (!winner) return;
    const col = C.getColorById(winner.colorId);
    const vp = S.getPlayerVpBreakdown(state, winner.id);
    const awards = S.computeEndgameAwards(state);
    const ranked = [...state.players]
      .map((p) => ({ p, vp: S.getPlayerVpBreakdown(state, p.id) }))
      .sort((a, b) => b.vp.total - a.vp.total);

    const body = document.getElementById('victory-modal-body');
    const footer = document.getElementById('victory-modal-footer');

    body.innerHTML = `
      <div class="victory-hero">
        <div class="victory-crown">👑</div>
        <h3 class="victory-name" style="color:${col.text}">${esc(winner.name)} の完全勝利！</h3>
        <p class="muted" style="margin:4px 0 0">最終勝利点 <strong style="color:var(--gold-bright); font-size:1.15rem">${vp.total} VP</strong>（ターン ${state.turn.number} / 襲撃 ${state.barbarian.raidsCompleted}回）</p>
      </div>

      <div class="raid-power-list">
        ${ranked.map(({ p, vp: pvp }, idx) => {
          const pc = C.getColorById(p.colorId);
          return `
            <div class="raid-power-row ${idx === 0 ? 'highlight-good' : ''}">
              <span style="display:inline-flex; align-items:center; gap:8px; font-weight:800">
                <span>${idx === 0 ? '🥇' : idx === 1 ? '🥈' : idx === 2 ? '🥉' : `#${idx + 1}`}</span>
                <span class="color-dot" style="background:${pc.hex}"></span>
                ${esc(p.name)}
              </span>
              <span>
                <strong style="color:var(--gold-bright); font-size:1rem">${pvp.total} VP</strong>
                <small class="muted">（開${p.settlements}・都${p.cities}・メ${pvp.metropolis / 2}・英${p.heroes}）</small>
              </span>
            </div>
          `;
        }).join('')}
      </div>

      ${awards.length > 0 ? `
        <div>
          <div class="muted" style="font-size:0.78rem; margin-bottom:6px">🏅 マッチ称号アワード</div>
          <div class="awards-grid">
            ${awards.map((a) => `
              <div class="award-card">
                <div class="a-icon">${a.icon}</div>
                <div class="a-title">${esc(a.title)}</div>
                <div class="a-winner">${esc(a.winners)}</div>
                <div class="a-detail">${esc(a.detail)}</div>
              </div>
            `).join('')}
          </div>
        </div>
      ` : ''}

      <div class="form-section">
        <h3>📈 勝利点推移グラフ</h3>
        ${Charts.renderVpChartSvg(state)}
      </div>
    `;

    footer.innerHTML = `
      <button type="button" class="btn-secondary" data-action="continue-after-victory">盤面を確認・続行する</button>
      <button type="button" class="btn-primary" data-action="open-settings-from-victory">⚔️ 新しいゲームを始める</button>
    `;
  }

  function renderSettingsModal(state) {
    if (!ui.setupDraft) {
      ui.setupDraft = {
        playerCount: state.players.length,
        targetVp: state.config.targetVp,
        players: C.DEFAULT_PLAYERS.map((def, i) => ({
          name: state.players[i] ? state.players[i].name : def.name,
          colorId: state.players[i] ? state.players[i].colorId : def.colorId
        }))
      };
    }

    const d = ui.setupDraft;
    const body = document.getElementById('settings-modal-body');
    const footer = document.getElementById('settings-modal-footer');

    const countBtns = [3, 4, 5, 6].map((n) => `
      <button type="button" class="die-pick-btn ${d.playerCount === n ? 'selected' : ''}" data-action="draft-count" data-val="${n}">${n}人</button>
    `).join('');

    const playerRows = d.players.slice(0, d.playerCount).map((pl, idx) => {
      const swatches = C.PLAYER_COLORS.map((col) => `
        <button type="button"
          class="swatch-pick ${pl.colorId === col.id ? 'selected' : ''}"
          style="background:${col.hex}"
          data-action="draft-color"
          data-index="${idx}"
          data-color="${col.id}"
          title="${col.label}"></button>
      `).join('');
      return `
        <div class="player-setup-row">
          <span class="muted">P${idx + 1}</span>
          <input type="text" class="input-field" maxlength="16" value="${esc(pl.name)}" data-action="draft-name" data-index="${idx}" placeholder="プレイヤー名">
          <div class="color-swatches">${swatches}</div>
        </div>
      `;
    }).join('');

    body.innerHTML = `
      <div class="form-section">
        <h3>🔧 進行中ゲームのオプション</h3>
        <div class="form-row">
          <label for="cfg-target-vp">勝利目標点数（標準13点）</label>
          <input type="number" id="cfg-target-vp" class="input-field" style="width:84px" min="${C.RULES.MIN_TARGET_VP}" max="${C.RULES.MAX_TARGET_VP}" value="${state.config.targetVp}">
        </div>
        <div class="form-row">
          <label for="cfg-auto-barb">イベントダイスの蛮族船で自動的に船を前進</label>
          <input type="checkbox" id="cfg-auto-barb" ${state.config.autoAdvanceBarbarian ? 'checked' : ''}>
        </div>
        <div class="form-row">
          <label for="cfg-limits">公式コマ上限チェック（開拓地5・都市4・城壁3・騎士各2）</label>
          <input type="checkbox" id="cfg-limits" ${state.config.enforcePieceLimits ? 'checked' : ''}>
        </div>
        <div class="form-row">
          <label for="cfg-vol">効果音の音量 (${Math.round(state.config.soundVolume * 100)}%)</label>
          <input type="range" id="cfg-vol" min="0" max="1" step="0.05" value="${state.config.soundVolume}">
        </div>
      </div>

      <div class="form-section">
        <h3>⚔️ 新しいゲームを開始（セットアップ）</h3>
        <div class="form-row">
          <span>プレイ人数</span>
          <div style="display:flex; gap:6px">${countBtns}</div>
        </div>
        <div style="display:flex; flex-direction:column; gap:8px; margin-top:4px">${playerRows}</div>
        <div style="margin-top:6px; display:flex; justify-content:flex-end">
          <button type="button" class="btn-danger" data-action="start-new-game">🔥 この構成で新規ゲーム開始</button>
        </div>
      </div>
    `;

    footer.innerHTML = `
      <button type="button" class="btn-primary" data-close-modal="modal-settings">閉じる</button>
    `;
  }

  function renderPlayerEditModal(state) {
    const p = S.getPlayerById(state, ui.editingPlayerId);
    if (!p) return;
    const body = document.getElementById('player-modal-body');
    const footer = document.getElementById('player-modal-footer');

    const swatches = C.PLAYER_COLORS.map((col) => `
      <button type="button"
        class="swatch-pick ${p.colorId === col.id ? 'selected' : ''}"
        style="background:${col.hex}"
        data-action="edit-player-color"
        data-color="${col.id}"
        title="${col.label}"></button>
    `).join('');

    body.innerHTML = `
      <div class="form-row">
        <label for="edit-p-name">プレイヤー名</label>
        <input type="text" id="edit-p-name" class="input-field" style="flex:1" maxlength="16" value="${esc(p.name)}">
      </div>
      <div class="form-row">
        <span>カラー</span>
        <div class="color-swatches" id="edit-p-swatches" data-selected-color="${p.colorId}">${swatches}</div>
      </div>
    `;

    footer.innerHTML = `
      <button type="button" class="btn-secondary" data-close-modal="modal-player">キャンセル</button>
      <button type="button" class="btn-primary" data-action="save-player-edit">保存する</button>
    `;
  }

  function renderAll(state, meta = {}) {
    syncAudioConfig(state);
    renderHeader(state);
    renderBarbarianPanel(state);
    renderDicePanel(state);
    renderAwardsBanner(state);
    renderPlayersGrid(state);
    renderStatsTab(state);
    renderLogTab(state);
    renderReferenceTab();

    if (meta.sound) {
      Sound.play(meta.sound);
    }
    if (meta.toast) {
      const variant = meta.action === 'downgradeCity' ? 'danger' : (meta.action === 'resolveRaid' && meta.raidResult && !meta.raidResult.defended ? 'danger' : 'default');
      showToast(meta.toast, variant);
    }
    if (meta.triggerRaidModal) {
      renderRaidModal(state);
      openModal('modal-raid');
    }
    if (meta.newWinner) {
      renderVictoryModal(state);
      openModal('modal-victory');
      Charts.Confetti.start(document.getElementById('confetti-canvas'));
    }
  }

  // ===== Dice Roll Animation =====

  function triggerAnimatedDiceRoll() {
    if (ui.isRolling) return;
    ui.isRolling = true;
    Sound.play('dice');
    renderDicePanel(store.state);

    const whiteEl = document.getElementById('die-white-el');
    const redEl = document.getElementById('die-red-el');
    const eventEl = document.getElementById('die-event-el');

    let ticks = 0;
    const interval = setInterval(() => {
      ticks++;
      if (whiteEl) whiteEl.firstElementChild.textContent = String(Math.floor(Math.random() * 6) + 1);
      if (redEl) redEl.firstElementChild.textContent = String(Math.floor(Math.random() * 6) + 1);
      if (eventEl) {
        const randEv = C.EVENT_DIE_FACES[Math.floor(Math.random() * C.EVENT_DIE_FACES.length)];
        eventEl.firstElementChild.textContent = randEv.icon;
      }
      if (ticks >= 6) {
        clearInterval(interval);
        ui.isRolling = false;
        store.rollRandomDice();
      }
    }, 52);
  }

  // ===== Event Wiring =====

  function switchTab(tabName) {
    ui.activeTab = tabName;
    document.querySelectorAll('.tab-btn').forEach((btn) => {
      const isMatch = btn.dataset.tab === tabName;
      btn.classList.toggle('active', isMatch);
      btn.setAttribute('aria-selected', isMatch ? 'true' : 'false');
    });
    document.querySelectorAll('.tab-view').forEach((view) => {
      view.classList.toggle('active', view.id === `view-${tabName}`);
    });
    Sound.play('click');
  }

  function handleDocumentClick(e) {
    const closeBtn = e.target.closest('[data-close-modal]');
    if (closeBtn) {
      closeModal(closeBtn.dataset.closeModal);
      return;
    }

    // Backdrop click closes modal
    if (e.target.classList.contains('modal-backdrop')) {
      closeModal(e.target.id);
      return;
    }

    const tabBtn = e.target.closest('.tab-btn[data-tab]');
    if (tabBtn) {
      switchTab(tabBtn.dataset.tab);
      return;
    }

    const btn = e.target.closest('[data-action]');
    if (!btn) return;

    const action = btn.dataset.action;
    const playerId = btn.dataset.player;

    switch (action) {
      case 'next-turn':
        store.nextTurn();
        break;

      case 'set-active-player':
        store.setActivePlayer(Number(btn.dataset.index));
        break;

      case 'stat': {
        const res = store.adjustStat(playerId, btn.dataset.field, Number(btn.dataset.delta));
        if (!res.ok && res.toast) showToast(res.toast, 'danger');
        break;
      }

      case 'upgrade-city': {
        const res = store.upgradeToCity(playerId);
        if (!res.ok && res.toast) showToast(res.toast, 'danger');
        break;
      }

      case 'downgrade-city': {
        const res = store.downgradeCity(playerId);
        if (!res.ok && res.toast) showToast(res.toast, 'danger');
        break;
      }

      case 'toggle-road':
        store.toggleLongestRoad(playerId);
        break;

      case 'toggle-merchant':
        store.toggleMerchant(playerId);
        break;

      case 'toggle-metro':
        store.toggleMetropolisManual(playerId, btn.dataset.track);
        break;

      case 'dev-delta':
        store.changeDevLevel(playerId, btn.dataset.track, Number(btn.dataset.delta));
        break;

      case 'set-dev-exact': {
        const p = S.getPlayerById(store.state, playerId);
        if (p) {
          const targetLv = Number(btn.dataset.level);
          const curLv = p.dev[btn.dataset.track] || 0;
          if (targetLv !== curLv) {
            store.changeDevLevel(playerId, btn.dataset.track, targetLv - curLv);
          }
        }
        break;
      }

      case 'add-knight': {
        const res = store.addKnight(playerId, 1, btn.dataset.active === '1');
        if (!res.ok && res.toast) showToast(res.toast, 'danger');
        break;
      }

      case 'toggle-knight':
        store.toggleKnightActive(playerId, Number(btn.dataset.knight));
        break;

      case 'promote-knight': {
        const res = store.promoteKnight(playerId, Number(btn.dataset.knight));
        if (!res.ok && res.toast) showToast(res.toast, 'danger');
        break;
      }

      case 'remove-knight':
        store.removeKnight(playerId, Number(btn.dataset.knight));
        break;

      case 'batch-knight':
        store.activateAllPlayerKnights(playerId, btn.dataset.active === '1');
        break;

      case 'set-barbarian':
        store.setBarbarianPosition(Number(btn.dataset.pos));
        break;

      case 'advance-barbarian':
        store.advanceBarbarian();
        break;

      case 'open-raid-modal':
        renderRaidModal(store.state);
        openModal('modal-raid');
        Sound.play('click');
        break;

      case 'confirm-raid':
        closeModal('modal-raid');
        store.resolveBarbarianRaid();
        break;

      case 'roll-dice':
        triggerAnimatedDiceRoll();
        break;

      case 'toggle-manual-dice':
        ui.manualDiceOpen = !ui.manualDiceOpen;
        renderDicePanel(store.state);
        Sound.play('click');
        break;

      case 'pick-manual': {
        const grp = btn.dataset.group;
        if (grp === 'white') ui.manualWhite = Number(btn.dataset.val);
        if (grp === 'red') ui.manualRed = Number(btn.dataset.val);
        if (grp === 'event') ui.manualEvent = btn.dataset.val;
        renderDicePanel(store.state);
        Sound.play('click');
        break;
      }

      case 'submit-manual-dice':
        store.recordDiceRoll(ui.manualWhite, ui.manualRed, ui.manualEvent);
        break;

      case 'open-victory-modal':
        renderVictoryModal(store.state);
        openModal('modal-victory');
        Charts.Confetti.start(document.getElementById('confetti-canvas'));
        break;

      case 'continue-after-victory':
        closeModal('modal-victory');
        store.dismissVictory();
        break;

      case 'open-settings-from-victory':
        closeModal('modal-victory');
        ui.setupDraft = null;
        renderSettingsModal(store.state);
        openModal('modal-settings');
        break;

      case 'draft-count':
        if (ui.setupDraft) {
          ui.setupDraft.playerCount = Number(btn.dataset.val);
          renderSettingsModal(store.state);
          Sound.play('click');
        }
        break;

      case 'draft-color':
        if (ui.setupDraft) {
          ui.setupDraft.players[Number(btn.dataset.index)].colorId = btn.dataset.color;
          renderSettingsModal(store.state);
          Sound.play('click');
        }
        break;

      case 'start-new-game':
        if (ui.setupDraft) {
          const playersCfg = ui.setupDraft.players.slice(0, ui.setupDraft.playerCount);
          const targetVpInput = document.getElementById('cfg-target-vp');
          const targetVp = targetVpInput ? Number(targetVpInput.value) : store.state.config.targetVp;
          closeModal('modal-settings');
          store.newGame({
            players: playersCfg,
            targetVp,
            autoAdvanceBarbarian: store.state.config.autoAdvanceBarbarian,
            enforcePieceLimits: store.state.config.enforcePieceLimits
          });
          ui.setupDraft = null;
        }
        break;

      case 'edit-player':
        ui.editingPlayerId = playerId;
        renderPlayerEditModal(store.state);
        openModal('modal-player');
        Sound.play('click');
        break;

      case 'edit-player-color': {
        const container = document.getElementById('edit-p-swatches');
        if (container) {
          container.dataset.selectedColor = btn.dataset.color;
          container.querySelectorAll('.swatch-pick').forEach((s) => {
            s.classList.toggle('selected', s.dataset.color === btn.dataset.color);
          });
        }
        Sound.play('click');
        break;
      }

      case 'save-player-edit': {
        const nameInput = document.getElementById('edit-p-name');
        const container = document.getElementById('edit-p-swatches');
        if (ui.editingPlayerId && nameInput && container) {
          store.updatePlayerMeta(ui.editingPlayerId, {
            name: nameInput.value,
            colorId: container.dataset.selectedColor
          });
          closeModal('modal-player');
          showToast('プレイヤー情報を更新しました');
        }
        break;
      }

      default:
        break;
    }
  }

  function handleDocumentInput(e) {
    const t = e.target;
    if (t.dataset.action === 'draft-name' && ui.setupDraft) {
      ui.setupDraft.players[Number(t.dataset.index)].name = t.value;
      return;
    }
    if (t.id === 'cfg-vol') {
      const vol = Number(t.value);
      store.updateConfig({ soundVolume: vol }, { silent: true });
      const label = document.querySelector('label[for="cfg-vol"]');
      if (label) label.textContent = `効果音の音量 (${Math.round(vol * 100)}%)`;
      return;
    }
  }

  function handleDocumentChange(e) {
    const t = e.target;
    if (t.id === 'cfg-target-vp') {
      const val = Math.max(C.RULES.MIN_TARGET_VP, Math.min(C.RULES.MAX_TARGET_VP, Number(t.value) || 13));
      t.value = val;
      store.updateConfig({ targetVp: val });
      return;
    }
    if (t.id === 'cfg-auto-barb') {
      store.updateConfig({ autoAdvanceBarbarian: t.checked });
      return;
    }
    if (t.id === 'cfg-limits') {
      store.updateConfig({ enforcePieceLimits: t.checked });
      return;
    }
    if (t.id === 'cfg-vol') {
      Sound.play('award');
    }
  }

  function init() {
    store.subscribe((state, meta) => renderAll(state, meta));

    document.addEventListener('click', handleDocumentClick);
    document.addEventListener('input', handleDocumentInput);
    document.addEventListener('change', handleDocumentChange);

    document.getElementById('btn-undo').addEventListener('click', () => store.undo());
    document.getElementById('btn-redo').addEventListener('click', () => store.redo());
    document.getElementById('btn-sound').addEventListener('click', () => {
      const next = !store.state.config.soundEnabled;
      store.updateConfig({ soundEnabled: next });
      if (next) Sound.play('award');
      showToast(next ? '効果音を ON にしました' : '効果音をミュートにしました');
    });
    document.getElementById('btn-open-settings').addEventListener('click', () => {
      ui.setupDraft = null;
      renderSettingsModal(store.state);
      openModal('modal-settings');
      Sound.play('click');
    });

    // Global keyboard shortcuts
    document.addEventListener('keydown', (e) => {
      const tag = (e.target && e.target.tagName || '').toLowerCase();
      const inInput = tag === 'input' || tag === 'textarea' || tag === 'select';

      if (e.key === 'Escape') {
        ['modal-raid', 'modal-victory', 'modal-settings', 'modal-player'].forEach(closeModal);
        return;
      }
      if (inInput) return;

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) store.redo();
        else store.undo();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        store.redo();
        return;
      }
      if (!e.ctrlKey && !e.metaKey && !e.altKey) {
        if (e.key.toLowerCase() === 'r') {
          e.preventDefault();
          triggerAnimatedDiceRoll();
        } else if (e.key.toLowerCase() === 'n') {
          e.preventDefault();
          store.nextTurn();
        }
      }
    });

    window.addEventListener('resize', () => Charts.Confetti.resize());

    // Initial render
    renderAll(store.state, {});
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})(window);

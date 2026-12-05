/**
 * Игровой модуль «Слова Чушпана. Никополь: тень над Днепром»
 * Пошаговая стратегия контроля районов поверх Leaflet.js.
 * Полностью изолирован от редактора заметок.
 */
(function () {
  const SAVE_KEY = 'chushpan_strategy_save_v1';

  // ==================== ВЫМЫШЛЕННЫЕ ФРАКЦИИ (ЛОКАЛЬНАЯ ГЕОГРАФИЯ) ====================
  const FACTIONS = {
    north: {
      id: 'north',
      name: 'Северные',
      short: 'Сев.',
      color: '#a855f7',
      homeKey: 'severny',
      tagline: 'Массовые спальники за переездом и прямой выход к НЗФ.',
      startCash: 650,
      startIron: 24
    },
    factory: {
      id: 'factory',
      name: 'Заводские',
      short: 'Зав.',
      color: '#3b82f6',
      homeKey: 'socgorod',
      tagline: 'Сталинки Соцгорода, крепкая дисциплина и близость к ЮТЗ.',
      startCash: 680,
      startIron: 28
    },
    shore: {
      id: 'shore',
      name: 'Береговые',
      short: 'Бер.',
      color: '#06b6d4',
      homeKey: 'lapinka',
      tagline: 'Тихие дворы Лапинки, лучшая маскировка и сильная оборона.',
      startCash: 620,
      startIron: 24
    },
    oldtown: {
      id: 'oldtown',
      name: 'Старогородские',
      short: 'Стар.',
      color: '#ef4444',
      homeKey: 'staraya',
      tagline: 'Старая часть и Набережная — опора на южном фланге города.',
      startCash: 660,
      startIron: 24
    },
    east: {
      id: 'east',
      name: 'Кристалловские',
      short: 'Крист.',
      color: '#22c55e',
      homeKey: 'kristall',
      tagline: 'Плотная многоэтажная застройка между Центром и Довгалёвкой.',
      startCash: 660,
      startIron: 24
    }
  };

  // ==================== ПРОГРЕССИЯ ПОДВАЛОВ-КАЧАЛОК (1–10 УР.) ====================
  // Сбалансированный рост без экспоненциального слома
  const GYM_LEVELS = [
    { level: 0, costCash: 0, costIron: 0, skorlupa: 0, fighters: 0, elderEvery: 0, defBonus: 0, heat: 0 },
    { level: 1, costCash: 180, costIron: 4, skorlupa: 2, fighters: 0, elderEvery: 0, defBonus: 0, heat: 2 },
    { level: 2, costCash: 260, costIron: 6, skorlupa: 4, fighters: 0, elderEvery: 0, defBonus: 0, heat: 3 },
    { level: 3, costCash: 360, costIron: 10, skorlupa: 4, fighters: 2, elderEvery: 0, defBonus: 0, heat: 5 },
    { level: 4, costCash: 480, costIron: 14, skorlupa: 6, fighters: 3, elderEvery: 0, defBonus: 0.05, heat: 6 },
    { level: 5, costCash: 620, costIron: 18, skorlupa: 7, fighters: 5, elderEvery: 0, defBonus: 0.08, heat: 8 },
    { level: 6, costCash: 780, costIron: 24, skorlupa: 9, fighters: 7, elderEvery: 0, defBonus: 0.10, heat: 10 },
    { level: 7, costCash: 960, costIron: 30, skorlupa: 11, fighters: 9, elderEvery: 0, defBonus: 0.15, heat: 12 },
    { level: 8, costCash: 1180, costIron: 38, skorlupa: 12, fighters: 12, elderEvery: 0, defBonus: 0.18, heat: 14 },
    { level: 9, costCash: 1420, costIron: 46, skorlupa: 14, fighters: 15, elderEvery: 0, defBonus: 0.20, heat: 16 },
    { level: 10, costCash: 1750, costIron: 58, skorlupa: 16, fighters: 19, elderEvery: 3, defBonus: 0.25, heat: 19 }
  ];

  // Запасные спецификации (если полигон перерисован в редакторе без properties)
  const FALLBACK_SPECS = {
    nzf: { tier: 1, tierLabel: 'Тир-1 • Промгигант', owner: null, controlPercent: 0, garrison: { skorlupa: 12, fighters: 6, elders: 1 }, garrisonRequired: 18, policeHeat: 12, gymLevel: 0, maxGymLevel: 5, youthPool: 90, baseCash: 320, baseIron: 24, heatMultiplier: 0.75, defenseBonus: 1.15, neighbors: ['yutz', 'severny'] },
    yutz: { tier: 1, tierLabel: 'Тир-1 • Промгигант', owner: null, controlPercent: 0, garrison: { skorlupa: 10, fighters: 5, elders: 1 }, garrisonRequired: 16, policeHeat: 15, gymLevel: 0, maxGymLevel: 6, youthPool: 110, baseCash: 280, baseIron: 20, heatMultiplier: 0.85, defenseBonus: 1.10, neighbors: ['nzf', 'sulitske', 'socgorod', 'vokzal', 'severny'] },
    centr: { tier: 2, tierLabel: 'Тир-2 • Торговый узел', owner: null, controlPercent: 0, garrison: { skorlupa: 10, fighters: 4, elders: 1 }, garrisonRequired: 14, policeHeat: 24, gymLevel: 0, maxGymLevel: 7, youthPool: 170, baseCash: 420, baseIron: 8, heatMultiplier: 1.45, defenseBonus: 1.0, neighbors: ['lapinka', 'socgorod', 'vokzal', 'varus', 'kristall', 'staraya'] },
    vokzal: { tier: 2, tierLabel: 'Тир-2 • Транспортный узел', owner: null, controlPercent: 0, garrison: { skorlupa: 10, fighters: 4, elders: 1 }, garrisonRequired: 14, policeHeat: 26, gymLevel: 0, maxGymLevel: 6, youthPool: 150, baseCash: 390, baseIron: 10, heatMultiplier: 1.50, defenseBonus: 1.0, neighbors: ['yutz', 'socgorod', 'centr', 'varus', 'severny'] },
    varus: { tier: 2, tierLabel: 'Тир-2 • Торгово-жилой узел', owner: null, controlPercent: 0, garrison: { skorlupa: 9, fighters: 4, elders: 0 }, garrisonRequired: 12, policeHeat: 18, gymLevel: 0, maxGymLevel: 8, youthPool: 200, baseCash: 350, baseIron: 8, heatMultiplier: 1.30, defenseBonus: 1.05, neighbors: ['vokzal', 'centr', 'kristall', 'dovgalevka', 'severny'] },
    severny: { tier: 3, tierLabel: 'Тир-3 • Спальный массив', owner: 'north', controlPercent: 100, garrison: { skorlupa: 12, fighters: 4, elders: 1 }, garrisonRequired: 8, policeHeat: 10, gymLevel: 1, maxGymLevel: 10, youthPool: 270, baseCash: 190, baseIron: 5, heatMultiplier: 1.0, defenseBonus: 1.05, neighbors: ['nzf', 'yutz', 'vokzal', 'varus'] },
    socgorod: { tier: 3, tierLabel: 'Тир-3 • Спальный массив', owner: 'factory', controlPercent: 100, garrison: { skorlupa: 12, fighters: 4, elders: 1 }, garrisonRequired: 8, policeHeat: 10, gymLevel: 1, maxGymLevel: 10, youthPool: 250, baseCash: 210, baseIron: 7, heatMultiplier: 1.05, defenseBonus: 1.05, neighbors: ['sulitske', 'yutz', 'vokzal', 'centr', 'lapinka'] },
    kristall: { tier: 3, tierLabel: 'Тир-3 • Спальный массив', owner: 'east', controlPercent: 100, garrison: { skorlupa: 12, fighters: 4, elders: 1 }, garrisonRequired: 8, policeHeat: 12, gymLevel: 1, maxGymLevel: 10, youthPool: 260, baseCash: 220, baseIron: 5, heatMultiplier: 1.10, defenseBonus: 1.05, neighbors: ['centr', 'varus', 'dovgalevka', 'staraya'] },
    lapinka: { tier: 4, tierLabel: 'Тир-4 • Частный сектор', owner: 'shore', controlPercent: 100, garrison: { skorlupa: 11, fighters: 4, elders: 1 }, garrisonRequired: 4, policeHeat: 5, gymLevel: 1, maxGymLevel: 4, youthPool: 145, baseCash: 115, baseIron: 4, heatMultiplier: 0.60, defenseBonus: 1.25, neighbors: ['sulitske', 'socgorod', 'centr', 'staraya'] },
    staraya: { tier: 4, tierLabel: 'Тир-4 • Частный сектор', owner: 'oldtown', controlPercent: 100, garrison: { skorlupa: 11, fighters: 4, elders: 1 }, garrisonRequired: 5, policeHeat: 8, gymLevel: 1, maxGymLevel: 4, youthPool: 135, baseCash: 140, baseIron: 4, heatMultiplier: 0.70, defenseBonus: 1.25, neighbors: ['lapinka', 'centr', 'kristall', 'dovgalevka'] },
    dovgalevka: { tier: 4, tierLabel: 'Тир-4 • Частный сектор', owner: null, controlPercent: 0, garrison: { skorlupa: 6, fighters: 2, elders: 0 }, garrisonRequired: 4, policeHeat: 5, gymLevel: 0, maxGymLevel: 4, youthPool: 125, baseCash: 105, baseIron: 3, heatMultiplier: 0.55, defenseBonus: 1.25, neighbors: ['staraya', 'kristall', 'varus', 'novopavlovka'] },
    novopavlovka: { tier: 4, tierLabel: 'Тир-4 • Окраина', owner: null, controlPercent: 0, garrison: { skorlupa: 6, fighters: 2, elders: 0 }, garrisonRequired: 4, policeHeat: 4, gymLevel: 0, maxGymLevel: 4, youthPool: 155, baseCash: 95, baseIron: 3, heatMultiplier: 0.50, defenseBonus: 1.30, neighbors: ['dovgalevka'] },
    sulitske: { tier: 4, tierLabel: 'Тир-4 • Западная окраина', owner: null, controlPercent: 0, garrison: { skorlupa: 7, fighters: 2, elders: 0 }, garrisonRequired: 5, policeHeat: 6, gymLevel: 0, maxGymLevel: 4, youthPool: 165, baseCash: 125, baseIron: 5, heatMultiplier: 0.60, defenseBonus: 1.25, neighbors: ['lapinka', 'socgorod', 'yutz'] }
  };

  function resolveDistrictKey(p) {
    if (p && p.properties && p.properties.key && FALLBACK_SPECS[p.properties.key]) return p.properties.key;
    const id = String((p && p.id) || '');
    const name = String((p && p.name) || '').toLowerCase();
    if (id === 'ch_dist_nzf' || name.includes('нзф')) return 'nzf';
    if (id === 'ch_dist_yutz_trubnik' || name.includes('ютз') || name.includes('трубник')) return 'yutz';
    if (id === 'ch_dist_severny_zhukovskogo' || name.includes('северн') || name.includes('жуковск')) return 'severny';
    if (id === 'ch_dist_vokzal_selyansky' || name.includes('вокзал') || name.includes('селянск')) return 'vokzal';
    if (id === 'ch_dist_varus_tupik' || name.includes('варус') || name.includes('тупик')) return 'varus';
    if (id === 'ch_dist_socgorod' || name.includes('соцгород')) return 'socgorod';
    if (id === 'ch_dist_centr_8kv' || name.includes('цум') || name.includes('8-й') || name.includes('8 кв')) return 'centr';
    if (id === 'ch_dist_kristall' || name.includes('кристалл') || name.includes('24-я')) return 'kristall';
    if (id === 'ch_dist_lapinka' || name.includes('лапинк')) return 'lapinka';
    if (id === 'ch_dist_staraya_chast' || name.includes('старая') || name.includes('старый')) return 'staraya';
    if (id === 'ch_dist_dovgalevka' || name.includes('довгал')) return 'dovgalevka';
    if (id === 'ch_dist_novopavlovka' || name.includes('новопавлов')) return 'novopavlovka';
    if (id === 'ch_dist_sulitske' || name.includes('сулицк') || name.includes('3-й')) return 'sulitske';
    return null;
  }

  // ==================== СОСТОЯНИЕ МОДУЛЯ ====================
  let map = null;
  let hooks = {};
  let active = false;
  let gameLayerGroup = null;
  let gameOverlayLayerGroup = null;
  const polyLayersByKey = new Map();

  let state = null; // сохраняемое игровое состояние
  let selectedKey = null;
  let activeSubAction = null; // null | 'strelka' | 'raid' | 'transfer'
  let subActionSourceKey = null;
  let chronicleOpen = true;
  let domMounted = false;
  let ui = {};

  // ==================== УТИЛИТЫ ====================
  function clamp(v, min, max) {
    return Math.max(min, Math.min(max, v));
  }

  function esc(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function totalGarrison(g) {
    if (!g) return 0;
    return (g.skorlupa || 0) + (g.fighters || 0) + (g.elders || 0);
  }

  function calcSquadPower(g, ironPool = 0) {
    if (!g) return 0;
    const raw = (g.skorlupa || 0) * 1.0 + (g.fighters || 0) * 2.5 + (g.elders || 0) * 6.0;
    const ironMult = 1 + Math.min(0.35, (ironPool || 0) / 250);
    return raw * ironMult;
  }

  function getPoliceStage(heat) {
    if (heat >= 86) return { id: 'lockdown', label: 'Оцепление', color: '#ef4444', incomeMult: 0 };
    if (heat >= 61) return { id: 'raids', label: 'Облавы', color: '#f97316', incomeMult: 0.75 };
    if (heat >= 31) return { id: 'patrols', label: 'Усил. патрули', color: '#eab308', incomeMult: 0.80 };
    return { id: 'calm', label: 'Тишина', color: '#22c55e', incomeMult: 1.0 };
  }

  function isGlobalAlert() {
    if (!state) return false;
    let hot = 0;
    for (const d of Object.values(state.districts)) {
      if (d.policeHeat > 70) hot++;
    }
    return hot >= 3;
  }

  function hasLogisticsLink(district) {
    if (!district || district.tier !== 1 || !district.owner) return true;
    return (district.neighbors || []).some((nk) => {
      const nb = state.districts[nk];
      return nb && nb.owner === district.owner && nb.lockdownTurns <= 0;
    });
  }

  function computeDistrictIncome(d) {
    if (!d.owner || d.lockdownTurns > 0 || d.layingLow) {
      return { cash: 0, iron: 0, garrisonPenalty: false, logisticsPenalty: false, policeStage: getPoliceStage(d.policeHeat) };
    }
    const stage = getPoliceStage(d.policeHeat);
    let mult = (d.controlPercent / 100) * stage.incomeMult;
    let garrisonPenalty = false;
    let logisticsPenalty = false;

    if ((d.tier === 1 || d.tier === 2) && totalGarrison(d.garrison) < d.garrisonRequired) {
      mult *= 0.25;
      garrisonPenalty = true;
    }
    if (d.tier === 1 && !hasLogisticsLink(d)) {
      mult *= 0.40;
      logisticsPenalty = true;
    }
    return {
      cash: Math.round(d.baseCash * mult),
      iron: Math.round(d.baseIron * mult),
      garrisonPenalty,
      logisticsPenalty,
      policeStage: stage
    };
  }

  function getFactionTotals(factionId) {
    let districtsCount = 0;
    let skorlupa = 0;
    let fighters = 0;
    let elders = 0;
    let jailed = 0;
    let projCash = 0;
    let projIron = 0;

    for (const d of Object.values(state.districts)) {
      if (d.owner === factionId) {
        districtsCount++;
        skorlupa += d.garrison.skorlupa;
        fighters += d.garrison.fighters;
        elders += d.garrison.elders;
        const inc = computeDistrictIncome(d);
        projCash += inc.cash;
        projIron += inc.iron;
      }
    }
    for (const j of state.jailedQueue || []) {
      if (j.factionId === factionId) jailed += totalGarrison(j.squad);
    }
    return {
      districtsCount,
      people: skorlupa + fighters + elders,
      skorlupa,
      fighters,
      elders,
      jailed,
      projCash,
      projIron
    };
  }

  function addLog(type, text) {
    if (!state) return;
    state.logs.unshift({
      turn: state.turn,
      type, // 'battle' | 'police' | 'economy' | 'tactic' | 'ai'
      text
    });
    if (state.logs.length > 90) state.logs.length = 90;
  }

  // ==================== SVG-ПАТТЕРН ОЦЕПЛЕНИЯ НА КАРТЕ LEAFLET ====================
  function ensureLockdownSvgPattern() {
    if (!map) return;
    const overlayPane = map.getPane('overlayPane');
    if (!overlayPane) return;
    const svg = overlayPane.querySelector('svg');
    if (!svg) return;
    if (svg.querySelector('#policeLockdownHatch')) return;

    let defs = svg.querySelector('defs');
    if (!defs) {
      defs = document.createElementNS('http://www.w3.org/2000/svg', 'defs');
      svg.insertBefore(defs, svg.firstChild);
    }
    const pattern = document.createElementNS('http://www.w3.org/2000/svg', 'pattern');
    pattern.setAttribute('id', 'policeLockdownHatch');
    pattern.setAttribute('width', '14');
    pattern.setAttribute('height', '14');
    pattern.setAttribute('patternUnits', 'userSpaceOnUse');
    pattern.setAttribute('patternTransform', 'rotate(45)');

    const bg = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
    bg.setAttribute('width', '14');
    bg.setAttribute('height', '14');
    bg.setAttribute('fill', 'rgba(15, 23, 42, 0.55)');

    const stripeRed = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
    stripeRed.setAttribute('x', '0');
    stripeRed.setAttribute('y', '0');
    stripeRed.setAttribute('width', '5');
    stripeRed.setAttribute('height', '14');
    stripeRed.setAttribute('fill', 'rgba(239, 68, 68, 0.72)');

    const stripeBlue = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
    stripeBlue.setAttribute('x', '7');
    stripeBlue.setAttribute('y', '0');
    stripeBlue.setAttribute('width', '5');
    stripeBlue.setAttribute('height', '14');
    stripeBlue.setAttribute('fill', 'rgba(37, 99, 235, 0.72)');

    pattern.appendChild(bg);
    pattern.appendChild(stripeRed);
    pattern.appendChild(stripeBlue);
    defs.appendChild(pattern);
  }

  // ==================== СОЗДАНИЕ / ЗАГРУЗКА / СОХРАНЕНИЕ КАМПАНИИ ====================
  function buildFreshState(playerFactionId, rawPlaces) {
    const districts = {};
    for (const p of rawPlaces || []) {
      if (p.type !== 'polygon' && p.type !== 'rectangle') continue;
      const key = resolveDistrictKey(p);
      if (!key) continue;
      const spec = (p.properties && p.properties.tier) ? p.properties : FALLBACK_SPECS[key];
      if (!spec) continue;
      districts[key] = {
        key,
        sourceId: p.id,
        name: p.name,
        description: p.description || '',
        latlngs: (p.latlngs || []).map((pt) => ({ lat: pt.lat, lng: pt.lng })),
        tier: spec.tier,
        tierLabel: spec.tierLabel || `Тир-${spec.tier}`,
        owner: spec.owner || null,
        controlPercent: spec.owner ? (spec.controlPercent || 100) : 0,
        garrison: {
          skorlupa: (spec.garrison && spec.garrison.skorlupa) || 6,
          fighters: (spec.garrison && spec.garrison.fighters) || 2,
          elders: (spec.garrison && spec.garrison.elders) || 0
        },
        garrisonRequired: spec.garrisonRequired || 6,
        policeHeat: spec.policeHeat || 5,
        gymLevel: spec.gymLevel || 0,
        maxGymLevel: spec.maxGymLevel || (spec.tier === 4 ? 4 : spec.tier === 3 ? 10 : 6),
        youthPool: spec.youthPool || 150,
        baseCash: spec.baseCash || 150,
        baseIron: spec.baseIron || 5,
        heatMultiplier: spec.heatMultiplier || 1.0,
        defenseBonus: spec.defenseBonus || 1.0,
        neighbors: Array.isArray(spec.neighbors) ? spec.neighbors.slice() : [],
        lockdownTurns: 0,
        layingLow: false,
        actedThisTurn: false,
        gymElderCounter: 0
      };
    }

    const factions = {};
    for (const [fid, f] of Object.entries(FACTIONS)) {
      factions[fid] = {
        id: fid,
        name: f.name,
        short: f.short,
        color: f.color,
        cash: f.startCash,
        iron: f.startIron,
        eliminated: false
      };
    }

    return {
      version: 1,
      turn: 1,
      playerFaction: playerFactionId,
      winner: null,
      factions,
      districts,
      jailedQueue: [],
      logs: [
        {
          turn: 1,
          type: 'economy',
          text: `Начало кампании! Вы возглавили группировку «${FACTIONS[playerFactionId].name}». Закрепите контроль над Никополем (цель — 9 из 13 районов) и не попадите под облаву полиции.`
        }
      ]
    };
  }

  function syncGeometryFromPlaces(rawPlaces) {
    if (!state || !rawPlaces) return;
    for (const p of rawPlaces) {
      if (p.type !== 'polygon' && p.type !== 'rectangle') continue;
      const key = resolveDistrictKey(p);
      if (key && state.districts[key] && p.latlngs && p.latlngs.length >= 3) {
        state.districts[key].latlngs = p.latlngs.map((pt) => ({ lat: pt.lat, lng: pt.lng }));
        state.districts[key].name = p.name;
      }
    }
  }

  function saveState() {
    if (!state) return;
    try {
      localStorage.setItem(SAVE_KEY, JSON.stringify(state));
    } catch {}
  }

  function loadSavedState() {
    try {
      const raw = localStorage.getItem(SAVE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (parsed && parsed.districts && parsed.factions && parsed.playerFaction) return parsed;
    } catch {}
    return null;
  }

  // ==================== БОЕВАЯ МЕХАНИКА И ПРИКАЗЫ ====================
  function executeStrelka(fromKey, toKey, squad, actorId) {
    const src = state.districts[fromKey];
    const dst = state.districts[toKey];
    const attFaction = state.factions[actorId];
    if (!src || !dst || !attFaction) return { ok: false, msg: 'Неверные районы' };
    if (src.owner !== actorId) return { ok: false, msg: 'Атаковать можно только из своего района' };
    if (dst.owner === actorId) return { ok: false, msg: 'Нельзя атаковать свой район' };
    if (!src.neighbors.includes(toKey)) return { ok: false, msg: 'Районы должны быть смежными' };
    if (src.lockdownTurns > 0 || dst.lockdownTurns > 0) return { ok: false, msg: 'Район в оцеплении — стрелка невозможна!' };

    const sendS = clamp(Math.floor(squad.skorlupa || 0), 0, src.garrison.skorlupa);
    const sendF = clamp(Math.floor(squad.fighters || 0), 0, src.garrison.fighters);
    const sendE = clamp(Math.floor(squad.elders || 0), 0, src.garrison.elders);
    const totalSent = sendS + sendF + sendE;
    if (totalSent < 2) return { ok: false, msg: 'На стрелку нужно отправить минимум 2 человек' };
    if (totalGarrison(src.garrison) - totalSent < 1) {
      return { ok: false, msg: 'Оставьте хотя бы 1 человека на районе' };
    }

    // Списываем ушедших со своего района
    src.garrison.skorlupa -= sendS;
    src.garrison.fighters -= sendF;
    src.garrison.elders -= sendE;
    src.layingLow = false;

    const sentSquad = { skorlupa: sendS, fighters: sendF, elders: sendE };
    const defFaction = dst.owner ? state.factions[dst.owner] : null;
    const gymDefBonus = GYM_LEVELS[dst.gymLevel || 0].defBonus || 0;

    const attPower = calcSquadPower(sentSquad, attFaction.iron) * (0.9 + Math.random() * 0.22);
    const defPower =
      calcSquadPower(dst.garrison, defFaction ? defFaction.iron : 10) *
      (dst.defenseBonus + gymDefBonus) *
      (0.9 + Math.random() * 0.22);

    // Шум полиции растёт в обоих районах
    const heatBase = 16 + Math.min(18, Math.round(totalSent * 0.6));
    dst.policeHeat = clamp(Math.round(dst.policeHeat + heatBase * dst.heatMultiplier), 0, 100);
    src.policeHeat = clamp(Math.round(src.policeHeat + heatBase * 0.45 * src.heatMultiplier), 0, 100);

    const ratio = attPower / Math.max(1, defPower);
    let logMsg = '';

    if (ratio >= 1.0) {
      // Победа атакующего
      const attLossRate = clamp(0.16 + 0.28 / ratio, 0.14, 0.50);
      const defLossRate = clamp(0.45 + 0.18 * ratio, 0.45, 0.85);

      const survAtt = {
        skorlupa: Math.max(0, Math.round(sendS * (1 - attLossRate))),
        fighters: Math.max(0, Math.round(sendF * (1 - attLossRate * 0.85))),
        elders: Math.max(0, Math.round(sendE * (1 - attLossRate * 0.55)))
      };
      if (totalGarrison(survAtt) === 0) survAtt.skorlupa = 1;

      dst.garrison.skorlupa = Math.max(0, Math.floor(dst.garrison.skorlupa * (1 - defLossRate)));
      dst.garrison.fighters = Math.max(0, Math.floor(dst.garrison.fighters * (1 - defLossRate)));
      dst.garrison.elders = Math.max(0, Math.floor(dst.garrison.elders * (1 - defLossRate * 0.7)));

      const controlShift = Math.round(clamp(45 + (ratio - 1) * 45, 45, 100));
      const prevOwnerName = defFaction ? `«${defFaction.name}»` : 'нейтралов';

      if (totalGarrison(dst.garrison) <= 2 || !dst.owner || dst.controlPercent - controlShift <= 0) {
        // Полный захват района!
        dst.owner = actorId;
        dst.controlPercent = clamp(Math.round(55 + (ratio - 1) * 30), 55, 95);
        dst.garrison = survAtt;
        dst.layingLow = false;
        logMsg = `⚔️ «${attFaction.name}» выиграли стрелку на границе и ЗАБРАЛИ район «${dst.name}» у ${prevOwnerName}! (контроль ${dst.controlPercent}%, шум полиции ${dst.policeHeat}%).`;
      } else {
        // Ослабление контроля врага, выжившие возвращаются на базу
        dst.controlPercent = clamp(dst.controlPercent - controlShift, 15, 100);
        src.garrison.skorlupa += survAtt.skorlupa;
        src.garrison.fighters += survAtt.fighters;
        src.garrison.elders += survAtt.elders;
        logMsg = `⚔️ «${attFaction.name}» продавили ${prevOwnerName} в районе «${dst.name}» (контроль врага упал до ${dst.controlPercent}%), но район пока держится.`;
      }
    } else {
      // Отбили атаку
      const attLossRate = clamp(0.45 + (1 - ratio) * 0.35, 0.42, 0.80);
      const defLossRate = clamp(0.18 + ratio * 0.22, 0.15, 0.42);

      src.garrison.skorlupa += Math.max(0, Math.floor(sendS * (1 - attLossRate)));
      src.garrison.fighters += Math.max(0, Math.floor(sendF * (1 - attLossRate * 0.85)));
      src.garrison.elders += Math.max(0, Math.floor(sendE * (1 - attLossRate * 0.55)));

      dst.garrison.skorlupa = Math.max(0, Math.floor(dst.garrison.skorlupa * (1 - defLossRate)));
      dst.garrison.fighters = Math.max(0, Math.floor(dst.garrison.fighters * (1 - defLossRate * 0.85)));
      dst.garrison.elders = Math.max(0, Math.floor(dst.garrison.elders * (1 - defLossRate * 0.5)));

      const defName = defFaction ? `«${defFaction.name}»` : 'местные';
      logMsg = `🛡️ Стрелка в районе «${dst.name}»: ${defName} отбили накат «${attFaction.name}»! Шум полиции вырос до ${dst.policeHeat}%.`;
    }

    src.actedThisTurn = true;
    addLog('battle', logMsg);
    checkVictoryCondition();
    return { ok: true, msg: logMsg };
  }

  function executeRaid(fromKey, toKey, squad, actorId) {
    const src = state.districts[fromKey];
    const dst = state.districts[toKey];
    const attFaction = state.factions[actorId];
    if (!src || !dst || !attFaction) return { ok: false, msg: 'Неверные районы' };
    if (src.owner !== actorId || !dst.owner || dst.owner === actorId) {
      return { ok: false, msg: 'Пробежку можно устроить только на смежный вражеский район' };
    }
    if (!src.neighbors.includes(toKey)) return { ok: false, msg: 'Районы не смежные' };
    if (src.lockdownTurns > 0 || dst.lockdownTurns > 0) return { ok: false, msg: 'Район в оцеплении!' };

    const sendS = clamp(Math.floor(squad.skorlupa || 0), 0, src.garrison.skorlupa);
    const sendF = clamp(Math.floor(squad.fighters || 0), 0, src.garrison.fighters);
    const sendE = clamp(Math.floor(squad.elders || 0), 0, src.garrison.elders);
    const totalSent = sendS + sendF + sendE;
    if (totalSent < 2) return { ok: false, msg: 'Для пробежки нужно минимум 2 бойца' };
    if (totalGarrison(src.garrison) - totalSent < 1) return { ok: false, msg: 'Оставьте минимум 1 человека дома' };

    const defFaction = state.factions[dst.owner];
    const attPower = calcSquadPower({ skorlupa: sendS, fighters: sendF, elders: sendE }, attFaction.iron) * 1.15;
    const defPower = calcSquadPower(dst.garrison, defFaction.iron) * dst.defenseBonus;

    dst.policeHeat = clamp(Math.round(dst.policeHeat + 14 * dst.heatMultiplier), 0, 100);
    src.policeHeat = clamp(Math.round(src.policeHeat + 7 * src.heatMultiplier), 0, 100);

    const success = attPower >= defPower * 0.72;
    const lossRate = success ? 0.18 : 0.38;
    src.garrison.skorlupa -= Math.round(sendS * lossRate);
    src.garrison.fighters -= Math.round(sendF * lossRate * 0.8);
    src.garrison.elders -= Math.round(sendE * lossRate * 0.4);
    src.layingLow = false;
    src.actedThisTurn = true;

    let msg = '';
    if (success) {
      const stolenCash = Math.min(defFaction.cash, Math.round(dst.baseCash * 0.45 + 60));
      const stolenIron = Math.min(defFaction.iron, Math.round(dst.baseIron * 0.35 + 2));
      defFaction.cash -= stolenCash;
      defFaction.iron -= stolenIron;
      attFaction.cash += stolenCash;
      attFaction.iron += stolenIron;

      let gymHit = '';
      if (dst.gymLevel > 0) {
        const drop = dst.gymLevel >= 4 ? 2 : 1;
        dst.gymLevel = Math.max(0, dst.gymLevel - drop);
        gymHit = `, разгромлена качалка (-${drop} ур.)`;
      }
      dst.controlPercent = Math.max(25, dst.controlPercent - 15);
      msg = `💨 Пробежка «${attFaction.name}» по району «${dst.name}»: вынесено ${stolenCash} Общака и ${stolenIron} Железа${gymHit}!`;
    } else {
      msg = `💨 Пробежка «${attFaction.name}» на «${dst.name}» захлебнулась — «${defFaction.name}» встретили рейд на подступах.`;
    }
    addLog('battle', msg);
    return { ok: true, msg };
  }

  function executeTransfer(fromKey, toKey, squad, actorId) {
    const src = state.districts[fromKey];
    const dst = state.districts[toKey];
    const faction = state.factions[actorId];
    if (!src || !dst || src.owner !== actorId || dst.owner !== actorId) {
      return { ok: false, msg: 'Переброска возможна только между своими смежными районами' };
    }
    if (!src.neighbors.includes(toKey)) return { ok: false, msg: 'Районы не граничат друг с другом' };
    if (src.lockdownTurns > 0 || dst.lockdownTurns > 0) return { ok: false, msg: 'Район в оцеплении — переброска невозможна' };

    const sendS = clamp(Math.floor(squad.skorlupa || 0), 0, src.garrison.skorlupa);
    const sendF = clamp(Math.floor(squad.fighters || 0), 0, src.garrison.fighters);
    const sendE = clamp(Math.floor(squad.elders || 0), 0, src.garrison.elders);
    const totalSent = sendS + sendF + sendE;
    if (totalSent < 1) return { ok: false, msg: 'Выберите хотя бы 1 человека' };
    if (totalGarrison(src.garrison) - totalSent < 1) return { ok: false, msg: 'Оставьте минимум 1 человека в районе' };

    const patrolMult = src.policeHeat > 30 || dst.policeHeat > 30 ? 2 : 1;
    const alertMult = isGlobalAlert() ? 2 : 1;
    const costCash = totalSent * 5 * patrolMult * alertMult;
    if (faction.cash < costCash) {
      return { ok: false, msg: `Не хватает Общака на переброску (нужно ${costCash})` };
    }

    faction.cash -= costCash;
    src.garrison.skorlupa -= sendS;
    src.garrison.fighters -= sendF;
    src.garrison.elders -= sendE;
    dst.garrison.skorlupa += sendS;
    dst.garrison.fighters += sendF;
    dst.garrison.elders += sendE;

    if (isGlobalAlert()) {
      dst.policeHeat = clamp(dst.policeHeat + 8, 0, 100);
    }

    const msg = `🚚 «${faction.name}» перебросили ${totalSent} чел. из «${src.name}» в «${dst.name}» (${costCash} Общака).`;
    if (actorId === state.playerFaction) addLog('tactic', msg);
    return { ok: true, msg };
  }

  function executeUpgradeGym(key, actorId) {
    const d = state.districts[key];
    const f = state.factions[actorId];
    if (!d || d.owner !== actorId) return { ok: false, msg: 'Не ваш район' };
    if (d.lockdownTurns > 0) return { ok: false, msg: 'Район в оцеплении — качалка опечатана' };
    if (d.gymLevel >= d.maxGymLevel) return { ok: false, msg: `Достигнут потолок застройки (макс. ${d.maxGymLevel} ур.)` };

    const next = GYM_LEVELS[d.gymLevel + 1];
    if (f.cash < next.costCash || f.iron < next.costIron) {
      return { ok: false, msg: `Нужно ${next.costCash} Общака и ${next.costIron} Железа` };
    }

    f.cash -= next.costCash;
    f.iron -= next.costIron;
    d.gymLevel += 1;
    d.policeHeat = clamp(Math.round(d.policeHeat + 3 * d.heatMultiplier), 0, 100);
    const msg = `🏋️ В районе «${d.name}» открыт/улучшен подвал-качалка до ${d.gymLevel} ур. (+${next.skorlupa + next.fighters} рекрутов/ход).`;
    if (actorId === state.playerFaction) addLog('economy', msg);
    return { ok: true, msg };
  }

  function executeTrainSquad(key, actorId) {
    const d = state.districts[key];
    const f = state.factions[actorId];
    if (!d || d.owner !== actorId) return { ok: false, msg: 'Не ваш район' };
    if (d.lockdownTurns > 0) return { ok: false, msg: 'Район в оцеплении' };
    if (d.garrison.skorlupa < 2) return { ok: false, msg: 'Нужно минимум 2 «Скорлупы» для подготовки Бойцов' };
    const count = Math.min(3, d.garrison.skorlupa);
    const cashCost = count * 45;
    const ironCost = count * 3;
    if (f.cash < cashCost || f.iron < ironCost) {
      return { ok: false, msg: `Нужно ${cashCost} Общака и ${ironCost} Железа` };
    }
    f.cash -= cashCost;
    f.iron -= ironCost;
    d.garrison.skorlupa -= count;
    d.garrison.fighters += count;
    const msg = `🥊 В районе «${d.name}» ${count} чел. из Скорлупы переведены в «Бойцов».`;
    if (actorId === state.playerFaction) addLog('tactic', msg);
    return { ok: true, msg };
  }

  function executeLayLow(key, actorId) {
    const d = state.districts[key];
    if (!d || d.owner !== actorId) return { ok: false, msg: 'Не ваш район' };
    if (d.layingLow) return { ok: false, msg: 'Район уже залёг на дно в этот ход' };
    const drop = d.tier === 4 ? 36 : 18;
    d.layingLow = true;
    d.policeHeat = clamp(d.policeHeat - drop, 0, 100);
    const msg = `🤫 «${state.factions[actorId].name}» залегли на дно в районе «${d.name}» (шум полиции -${drop}%${d.tier === 4 ? ', бонус окраины x2' : ''}).`;
    if (actorId === state.playerFaction) addLog('tactic', msg);
    return { ok: true, msg };
  }

  function executeBribe(key, actorId) {
    const d = state.districts[key];
    const f = state.factions[actorId];
    if (!d || d.owner !== actorId) return { ok: false, msg: 'Не ваш район' };
    if (d.policeHeat <= 5 && d.lockdownTurns === 0) return { ok: false, msg: 'В районе и так тихо' };
    const cost = Math.round(220 + d.policeHeat * 3.5);
    if (f.cash < cost) return { ok: false, msg: `Нужно ${cost} Общака чтобы откупиться` };
    f.cash -= cost;
    d.policeHeat = clamp(d.policeHeat - 35, 0, 100);
    if (d.lockdownTurns > 0) d.lockdownTurns = Math.max(0, d.lockdownTurns - 1);
    const msg = `💼 «${f.name}» откупились в районе «${d.name}» за ${cost} Общака — внимание полиции снижено до ${d.policeHeat}%.`;
    if (actorId === state.playerFaction) addLog('police', msg);
    return { ok: true, msg };
  }

  function executeSetupEnemy(targetKey, actorId) {
    const dst = state.districts[targetKey];
    const f = state.factions[actorId];
    if (!dst || !dst.owner || dst.owner === actorId) return { ok: false, msg: 'Подставу можно сделать только вражескому району' };
    const hasAdj = dst.neighbors.some((nk) => state.districts[nk] && state.districts[nk].owner === actorId);
    if (!hasAdj) return { ok: false, msg: 'Нужен смежный контролируемый район' };
    const costCash = 240;
    const costIron = 6;
    if (f.cash < costCash || f.iron < costIron) {
      return { ok: false, msg: `Нужно ${costCash} Общака и ${costIron} Железа` };
    }
    f.cash -= costCash;
    f.iron -= costIron;
    const added = Math.round(24 * dst.heatMultiplier);
    dst.policeHeat = clamp(dst.policeHeat + added, 0, 100);
    const msg = `🎭 Подстава на границе «${dst.name}»: внимание полиции к району «${state.factions[dst.owner].name}» подскочило на +${added}% (до ${dst.policeHeat}%)!`;
    addLog('police', msg);
    return { ok: true, msg };
  }

  // ==================== ИИ СОПЕРНИКОВ ====================
  function runAiFactions() {
    for (const fid of Object.keys(state.factions)) {
      if (fid === state.playerFaction) continue;
      const faction = state.factions[fid];
      const owned = Object.values(state.districts).filter((d) => d.owner === fid);
      if (owned.length === 0) {
        faction.eliminated = true;
        continue;
      }

      // 1. Борьба с высоким шумом полиции
      for (const d of owned) {
        if (d.policeHeat >= 65) {
          const bribeCost = Math.round(220 + d.policeHeat * 3.5);
          if (faction.cash >= bribeCost + 180) {
            executeBribe(d.key, fid);
          } else if (!d.layingLow) {
            executeLayLow(d.key, fid);
          }
        }
      }

      // 2. Улучшение качалки в самом перспективном районе (приоритет Тир-3)
      const gymCandidates = owned
        .filter((d) => d.lockdownTurns === 0 && d.gymLevel < d.maxGymLevel && d.policeHeat < 55 && d.youthPool > 25)
        .sort((a, b) => (b.tier === 3 ? 20 : 0) - (a.tier === 3 ? 20 : 0) + (a.gymLevel - b.gymLevel));
      if (gymCandidates.length > 0) {
        const bestGym = gymCandidates[0];
        const nextLvl = GYM_LEVELS[bestGym.gymLevel + 1];
        if (faction.cash >= nextLvl.costCash + 120 && faction.iron >= nextLvl.costIron) {
          executeUpgradeGym(bestGym.key, fid);
        }
      }

      // 3. Тренировка бойцов, если есть лишняя скорлупа и железо
      const trainDist = owned.find((d) => d.lockdownTurns === 0 && d.garrison.skorlupa >= 5);
      if (trainDist && faction.cash >= 220 && faction.iron >= 12) {
        executeTrainSquad(trainDist.key, fid);
      }

      // 4. Экспансия или накат на смежный район
      let acted = false;
      const attackers = owned
        .filter((d) => d.lockdownTurns === 0 && !d.layingLow && totalGarrison(d.garrison) >= d.garrisonRequired + 4)
        .sort((a, b) => totalGarrison(b.garrison) - totalGarrison(a.garrison));

      for (const src of attackers) {
        if (acted) break;
        const targets = src.neighbors
          .map((nk) => state.districts[nk])
          .filter((t) => t && t.owner !== fid && t.lockdownTurns === 0);

        // Предпочитаем нейтральные или слабые вражеские районы
        targets.sort((a, b) => {
          const scoreA = (a.owner ? 0 : 18) + (5 - a.tier) * 6 - calcSquadPower(a.garrison, 10) * 0.6;
          const scoreB = (b.owner ? 0 : 18) + (5 - b.tier) * 6 - calcSquadPower(b.garrison, 10) * 0.6;
          return scoreB - scoreA;
        });

        for (const dst of targets) {
          const spareS = Math.max(0, src.garrison.skorlupa - Math.ceil(src.garrisonRequired * 0.45));
          const spareF = Math.max(0, src.garrison.fighters - Math.floor(src.garrisonRequired * 0.25));
          const spareE = src.garrison.elders > 1 ? 1 : 0;
          const send = { skorlupa: spareS, fighters: spareF, elders: spareE };
          if (totalGarrison(send) < 4) continue;

          const myPow = calcSquadPower(send, faction.iron);
          const defIron = dst.owner ? state.factions[dst.owner].iron : 10;
          const defPow = calcSquadPower(dst.garrison, defIron) * dst.defenseBonus;

          if (myPow >= defPow * 1.12) {
            executeStrelka(src.key, dst.key, send, fid);
            acted = true;
            break;
          } else if (dst.owner && myPow >= defPow * 0.85 && Math.random() < 0.35) {
            executeRaid(src.key, dst.key, send, fid);
            acted = true;
            break;
          }
        }
      }
    }
  }

  // ==================== ФАЗА ПОЛИЦИИ, ЭКОНОМИКИ И РЕКРУТИНГА ====================
  function processPoliceAndEconomy() {
    // 1. Освобождение из «обезьянника» (через 3 хода)
    const remainingJail = [];
    for (const entry of state.jailedQueue) {
      entry.turnsLeft -= 1;
      if (entry.turnsLeft <= 0) {
        const d = state.districts[entry.districtKey];
        if (d && d.owner === entry.factionId) {
          d.garrison.skorlupa += entry.squad.skorlupa;
          d.garrison.fighters += entry.squad.fighters;
          d.garrison.elders += entry.squad.elders;
          if (entry.factionId === state.playerFaction) {
            addLog('police', `🔓 Из «обезьянника» вернулись ${totalGarrison(entry.squad)} чел. в район «${d.name}».`);
          }
        }
      } else {
        remainingJail.push(entry);
      }
    }
    state.jailedQueue = remainingJail;

    // 2. Проход по всем районам: полиция -> экономика -> рекрутинг
    for (const d of Object.values(state.districts)) {
      // Уменьшение таймера оцепления
      if (d.lockdownTurns > 0) {
        d.lockdownTurns -= 1;
        d.policeHeat = clamp(d.policeHeat - 18, 0, 100);
        if (d.lockdownTurns === 0) {
          addLog('police', `🚧 Оцепление в районе «${d.name}» снято — движение возобновлено.`);
        }
        d.layingLow = false;
        d.actedThisTurn = false;
        continue;
      }

      // Пассивное остывание или прирост шума от качалки
      const gymSpec = GYM_LEVELS[d.gymLevel || 0];
      const passiveCool = d.tier === 4 ? 10 : 5;
      const gymHeat = Math.round(gymSpec.heat * d.heatMultiplier * 0.7);
      d.policeHeat = clamp(d.policeHeat + gymHeat - passiveCool, 0, 100);

      // Порог 86–100%: ОЦЕПЛЕНИЕ
      if (d.policeHeat >= 86) {
        d.lockdownTurns = 2 + (Math.random() < 0.4 ? 1 : 0);
        addLog('police', `🚨 ОЦЕПЛЕНИЕ! Полиция перекрыла «${d.name}» на ${d.lockdownTurns} хода — доход 0, атаки заблокированы.`);
        d.layingLow = false;
        d.actedThisTurn = false;
        continue;
      }

      // Порог 61–85%: ОБЛАВЫ
      if (d.policeHeat >= 61 && d.owner && totalGarrison(d.garrison) > 2) {
        const arrestedS = Math.round(d.garrison.skorlupa * 0.30);
        const arrestedF = Math.round(d.garrison.fighters * 0.25);
        const arrestedE = d.garrison.elders > 1 && Math.random() < 0.25 ? 1 : 0;
        const totalArr = arrestedS + arrestedF + arrestedE;

        if (totalArr > 0) {
          d.garrison.skorlupa = Math.max(0, d.garrison.skorlupa - arrestedS);
          d.garrison.fighters = Math.max(0, d.garrison.fighters - arrestedF);
          d.garrison.elders = Math.max(0, d.garrison.elders - arrestedE);
          state.jailedQueue.push({
            districtKey: d.key,
            factionId: d.owner,
            squad: { skorlupa: arrestedS, fighters: arrestedF, elders: arrestedE },
            turnsLeft: 3
          });
        }

        let gymSealedTxt = '';
        if (d.gymLevel > 0 && Math.random() < 0.45) {
          const drop = Math.min(2, d.gymLevel);
          d.gymLevel -= drop;
          gymSealedTxt = ` и опечатала качалку (-${drop} ур.)`;
        }
        d.policeHeat = clamp(d.policeHeat - 8, 0, 100);
        addLog(
          'police',
          `🚔 Облава в «${d.name}» («${state.factions[d.owner].name}»): полиция забрала ${totalArr} чел. в обезьянник на 3 хода${gymSealedTxt}!`
        );
      }

      // Экономика и рекрутинг владельца
      if (d.owner) {
        const f = state.factions[d.owner];
        const inc = computeDistrictIncome(d);
        f.cash += inc.cash;
        f.iron += inc.iron;

        // Постепенное закрепление контроля, если в районе тихо
        if (d.controlPercent < 100 && d.policeHeat < 60 && !d.layingLow) {
          d.controlPercent = clamp(d.controlPercent + 8, 0, 100);
        }

        // Рекрутинг из качалки (ограничен youthPool)
        if (d.gymLevel > 0 && !d.layingLow && d.youthPool > 0) {
          const gSpec = GYM_LEVELS[d.gymLevel];
          const wantTotal = gSpec.skorlupa + gSpec.fighters;
          const actualTotal = Math.min(wantTotal, d.youthPool);
          if (actualTotal > 0) {
            const ratio = actualTotal / Math.max(1, wantTotal);
            const addF = Math.floor(gSpec.fighters * ratio);
            const addS = Math.max(0, actualTotal - addF);
            d.garrison.skorlupa += addS;
            d.garrison.fighters += addF;
            d.youthPool = Math.max(0, d.youthPool - actualTotal);
          }

          if (gSpec.elderEvery > 0) {
            d.gymElderCounter = (d.gymElderCounter || 0) + 1;
            if (d.gymElderCounter >= gSpec.elderEvery) {
              d.gymElderCounter = 0;
              d.garrison.elders += 1;
              if (d.owner === state.playerFaction) {
                addLog('economy', `👑 Качалка 10 ур. в «${d.name}» вырастила нового «Старшего»!`);
              }
            }
          }
        }
      }

      // Естественное медленное пополнение молодёжи в спальниках/окраинах
      const maxYouth = d.tier === 3 ? 280 : d.tier === 2 ? 200 : 160;
      d.youthPool = Math.min(maxYouth, d.youthPool + (d.tier === 3 ? 6 : 3));

      d.layingLow = false;
      d.actedThisTurn = false;
    }

    if (isGlobalAlert()) {
      addLog('police', '⚠️ ОБЩЕГОРОДСКАЯ ТРЕВОГА! В 3+ районах высокий шум — полиция перекрыла переезды (переброска x2, +8% шума).');
    }
  }

  function checkVictoryCondition() {
    if (!state || state.winner) return;
    for (const fid of Object.keys(state.factions)) {
      const count = Object.values(state.districts).filter((d) => d.owner === fid).length;
      if (count >= 9) {
        state.winner = fid;
        addLog('battle', `🏆 «${state.factions[fid].name}» установили контроль над Никополем (${count}/13 районов)!`);
        return;
      }
    }
  }

  function endTurn() {
    if (!state || state.winner) return;
    runAiFactions();
    processPoliceAndEconomy();
    state.turn += 1;
    checkVictoryCondition();
    saveState();
    renderAll();
    if (hooks.showToast) {
      hooks.showToast(`Началась неделя ${state.turn}`);
    }
  }

  // ==================== РЕНДЕР КАРТЫ LEAFLET ====================
  function renderGameMap() {
    if (!active || !map || !state) return;
    gameLayerGroup.clearLayers();
    gameOverlayLayerGroup.clearLayers();
    polyLayersByKey.clear();

    for (const d of Object.values(state.districts)) {
      if (!d.latlngs || d.latlngs.length < 3) continue;
      const faction = d.owner ? state.factions[d.owner] : null;
      const baseColor = faction ? faction.color : '#64748b';
      const isSelected = d.key === selectedKey;
      const isLockdown = d.lockdownTurns > 0;
      const isHighHeat = d.policeHeat >= 61 && !isLockdown;

      let className = 'game-district-poly';
      if (isLockdown) className += ' game-poly-lockdown';
      else if (isHighHeat) className += ' game-poly-raid-risk';
      if (isSelected) className += ' game-poly-selected';

      const poly = L.polygon(
        d.latlngs.map((pt) => [pt.lat, pt.lng]),
        {
          color: isSelected ? '#ffffff' : isLockdown ? '#ef4444' : baseColor,
          weight: isSelected ? 4 : isLockdown ? 3.5 : 2.2,
          fillColor: baseColor,
          fillOpacity: isLockdown ? 0.72 : faction ? 0.34 : 0.16,
          className
        }
      );

      poly.on('click', (e) => {
        L.DomEvent.stopPropagation(e);
        selectedKey = d.key;
        activeSubAction = null;
        subActionSourceKey = null;
        renderGameMap();
        renderTacticalPanel();
      });

      gameLayerGroup.addLayer(poly);
      polyLayersByKey.set(d.key, poly);

      // Применяем сине-красную SVG-штриховку оцепления прямо к элементу полигона
      if (isLockdown) {
        ensureLockdownSvgPattern();
        const pathEl = poly.getElement();
        if (pathEl) pathEl.setAttribute('fill', 'url(#policeLockdownHatch)');
      }

      // Информативный маркер-бейдж в центре района
      const center = poly.getBounds().getCenter();
      const total = totalGarrison(d.garrison);
      const policeIcon = isLockdown ? '🚨' : d.policeHeat >= 61 ? '🚔' : '';
      const gymBadge = d.gymLevel > 0 ? `🏋️${d.gymLevel}` : '';
      const badgeHtml = `
        <div class="game-district-badge ${isSelected ? 'selected' : ''} ${isLockdown ? 'lockdown' : ''}" style="--fcolor:${baseColor}">
          <div class="gdb-name">${esc(d.name.split('(')[0].trim())}</div>
          <div class="gdb-stats">
            <span class="gdb-tier">Т${d.tier}</span>
            <span>👥${total}</span>
            ${gymBadge ? `<span>${gymBadge}</span>` : ''}
            ${policeIcon ? `<span>${policeIcon}${d.policeHeat}%</span>` : ''}
          </div>
        </div>
      `;
      const centerMarker = L.marker(center, {
        interactive: true,
        icon: L.divIcon({
          className: 'game-badge-wrapper',
          iconSize: [140, 40],
          iconAnchor: [70, 20],
          html: badgeHtml
        })
      });
      centerMarker.on('click', (e) => {
        L.DomEvent.stopPropagation(e);
        selectedKey = d.key;
        activeSubAction = null;
        subActionSourceKey = null;
        renderGameMap();
        renderTacticalPanel();
      });
      gameOverlayLayerGroup.addLayer(centerMarker);
    }
  }

  // ==================== DOM ИНТЕРФЕЙС ИГРЫ ====================
  function mountDom() {
    if (domMounted) return;
    domMounted = true;

    const root = document.createElement('div');
    root.id = 'chushpanGameRoot';
    root.className = 'ch-game-root hidden';
    root.innerHTML = `
      <!-- Верхний HUD-бар -->
      <header id="chHud" class="ch-hud">
        <div class="ch-hud-left">
          <button type="button" id="chBtnHome" class="ch-hud-icon-btn" title="Главное меню">🏠</button>
          <div class="ch-faction-pill">
            <span id="chFactionDot" class="ch-faction-dot"></span>
            <strong id="chFactionName">—</strong>
            <span id="chDistrictsOwned" class="ch-districts-badge">0/13</span>
          </div>
          <div class="ch-mode-switch" role="group" aria-label="Переключатель режима">
            <button type="button" class="ch-switch-btn active" data-ch-view="game">🎮 Стратегия</button>
            <button type="button" id="chBtnToEditor" class="ch-switch-btn" data-ch-view="editor">✏️ Редактор</button>
          </div>
        </div>

        <div class="ch-hud-resources">
          <div class="ch-res" title="Общак (деньги)">
            <span class="ch-res-label">💰 Общак</span>
            <strong id="chResCash">0</strong>
            <small id="chResCashDelta">+0</small>
          </div>
          <div class="ch-res" title="Личный состав во всех ваших районах">
            <span class="ch-res-label">👥 Люди</span>
            <strong id="chResPeople">0</strong>
            <small id="chResJailed"></small>
          </div>
          <div class="ch-res" title="Железо (снаряжение и авторитет)">
            <span class="ch-res-label">⚙️ Железо</span>
            <strong id="chResIron">0</strong>
            <small id="chResIronDelta">+0</small>
          </div>
          <div id="chGlobalAlertPill" class="ch-alert-pill calm" title="Общегородская тревога полиции (активируется при 3+ районах > 70% шума)">
            🚓 Тихо
          </div>
        </div>

        <div class="ch-hud-right">
          <div class="ch-turn-info">
            <span>Неделя</span>
            <strong id="chTurnNum">1</strong>
          </div>
          <button type="button" id="chBtnEndTurn" class="ch-end-turn-btn">Завершить ход →</button>
          <button type="button" id="chBtnNewGame" class="ch-hud-icon-btn" title="Новая игра / сменить фракцию">↻</button>
        </div>
      </header>

      <!-- Тактическая панель выбранного района -->
      <aside id="chTacticalPanel" class="ch-tactical-panel hidden"></aside>

      <!-- Лента оперативных сводок (хроника хода) -->
      <section id="chChronicle" class="ch-chronicle">
        <div class="ch-chronicle-header">
          <strong>📰 Оперативная хроника Никополя</strong>
          <button type="button" id="chBtnToggleChronicle" class="ch-mini-btn">Свернуть</button>
        </div>
        <div id="chChronicleList" class="ch-chronicle-list"></div>
      </section>

      <!-- Стартовый выбор фракции -->
      <div id="chFactionPicker" class="ch-picker-overlay hidden">
        <div class="ch-picker-card">
          <div class="ch-picker-header">
            <span class="ch-picker-eyebrow">Слова Чушпана. Никополь: тень над Днепром</span>
            <h2>Выберите группировку</h2>
            <p>Вымышленные дворовые объединения Никополя. Захватите 9 из 13 районов, развивайте подвалы-качалки и держите полицию под контролем.</p>
          </div>
          <div id="chFactionGrid" class="ch-faction-grid"></div>
          <div class="ch-picker-footer">
            <button type="button" id="chPickerToEditor" class="secondary-btn">✏️ Открыть редактор карты</button>
            <button type="button" id="chPickerBackMenu" class="secondary-btn">🏠 В главное меню</button>
          </div>
        </div>
      </div>

      <!-- Экран победы / поражения -->
      <div id="chVictoryOverlay" class="ch-picker-overlay hidden">
        <div class="ch-picker-card ch-victory-card">
          <h2 id="chVictoryTitle">Победа!</h2>
          <p id="chVictoryDesc"></p>
          <div class="ch-picker-footer">
            <button type="button" id="chBtnContinueAfterWin" class="secondary-btn">Продолжить на карте</button>
            <button type="button" id="chBtnRestartWin" class="primary-btn">Начать новую кампанию</button>
          </div>
        </div>
      </div>
    `;
    document.body.appendChild(root);

    ui = {
      root,
      btnHome: document.getElementById('chBtnHome'),
      btnToEditor: document.getElementById('chBtnToEditor'),
      factionDot: document.getElementById('chFactionDot'),
      factionName: document.getElementById('chFactionName'),
      districtsOwned: document.getElementById('chDistrictsOwned'),
      resCash: document.getElementById('chResCash'),
      resCashDelta: document.getElementById('chResCashDelta'),
      resPeople: document.getElementById('chResPeople'),
      resJailed: document.getElementById('chResJailed'),
      resIron: document.getElementById('chResIron'),
      resIronDelta: document.getElementById('chResIronDelta'),
      globalAlertPill: document.getElementById('chGlobalAlertPill'),
      turnNum: document.getElementById('chTurnNum'),
      btnEndTurn: document.getElementById('chBtnEndTurn'),
      btnNewGame: document.getElementById('chBtnNewGame'),
      tacticalPanel: document.getElementById('chTacticalPanel'),
      chronicle: document.getElementById('chChronicle'),
      chronicleList: document.getElementById('chChronicleList'),
      btnToggleChronicle: document.getElementById('chBtnToggleChronicle'),
      factionPicker: document.getElementById('chFactionPicker'),
      factionGrid: document.getElementById('chFactionGrid'),
      pickerToEditor: document.getElementById('chPickerToEditor'),
      pickerBackMenu: document.getElementById('chPickerBackMenu'),
      victoryOverlay: document.getElementById('chVictoryOverlay'),
      victoryTitle: document.getElementById('chVictoryTitle'),
      victoryDesc: document.getElementById('chVictoryDesc'),
      btnContinueAfterWin: document.getElementById('chBtnContinueAfterWin'),
      btnRestartWin: document.getElementById('chBtnRestartWin')
    };

    ui.btnHome.addEventListener('click', () => {
      exit();
      if (hooks.onOpenMainMenu) hooks.onOpenMainMenu();
    });
    ui.btnToEditor.addEventListener('click', () => {
      exit();
      if (hooks.onExitToEditor) hooks.onExitToEditor();
    });
    ui.pickerToEditor.addEventListener('click', () => {
      exit();
      if (hooks.onExitToEditor) hooks.onExitToEditor();
    });
    ui.pickerBackMenu.addEventListener('click', () => {
      exit();
      if (hooks.onOpenMainMenu) hooks.onOpenMainMenu();
    });
    ui.btnEndTurn.addEventListener('click', endTurn);
    ui.btnNewGame.addEventListener('click', () => {
      if (!state || confirm('Начать новую кампанию и выбрать группировку заново?')) {
        openFactionPicker();
      }
    });
    ui.btnToggleChronicle.addEventListener('click', () => {
      chronicleOpen = !chronicleOpen;
      ui.chronicle.classList.toggle('collapsed', !chronicleOpen);
      ui.btnToggleChronicle.textContent = chronicleOpen ? 'Свернуть' : 'Открыть';
    });
    ui.btnContinueAfterWin.addEventListener('click', () => {
      ui.victoryOverlay.classList.add('hidden');
    });
    ui.btnRestartWin.addEventListener('click', () => {
      ui.victoryOverlay.classList.add('hidden');
      openFactionPicker();
    });
  }

  function openFactionPicker() {
    ui.factionGrid.innerHTML = Object.values(FACTIONS)
      .map(
        (f) => `
        <button type="button" class="ch-faction-choice" data-pick-faction="${f.id}" style="--fcolor:${f.color}">
          <div class="ch-fc-top">
            <span class="ch-faction-dot" style="background:${f.color}"></span>
            <strong>«${esc(f.name)}»</strong>
          </div>
          <p>${esc(f.tagline)}</p>
          <div class="ch-fc-meta">💰 ${f.startCash} • ⚙️ ${f.startIron}</div>
        </button>
      `
      )
      .join('');

    ui.factionGrid.onclick = (e) => {
      const btn = e.target.closest('[data-pick-faction]');
      if (!btn) return;
      const fid = btn.dataset.pickFaction;
      const rawPlaces = hooks.getRawPlaces ? hooks.getRawPlaces() : [];
      state = buildFreshState(fid, rawPlaces);
      selectedKey = FACTIONS[fid].homeKey;
      activeSubAction = null;
      saveState();
      ui.factionPicker.classList.add('hidden');
      renderAll();
      focusOnSelectedDistrict();
    };

    ui.factionPicker.classList.remove('hidden');
  }

  function focusOnSelectedDistrict() {
    if (!selectedKey || !polyLayersByKey.has(selectedKey)) return;
    const poly = polyLayersByKey.get(selectedKey);
    if (poly && poly.getBounds) {
      map.flyToBounds(poly.getBounds(), { padding: [90, 90], maxZoom: 14, duration: 0.6 });
    }
  }

  function renderHud() {
    if (!state) return;
    const pf = state.factions[state.playerFaction];
    const totals = getFactionTotals(state.playerFaction);

    ui.factionDot.style.background = pf.color;
    ui.factionName.textContent = `«${pf.name}»`;
    ui.districtsOwned.textContent = `${totals.districtsCount}/13`;
    ui.resCash.textContent = pf.cash.toLocaleString('ru-RU');
    ui.resCashDelta.textContent = `+${totals.projCash}`;
    ui.resPeople.textContent = totals.people;
    ui.resJailed.textContent = totals.jailed > 0 ? `⛓️${totals.jailed}` : `(${totals.skorlupa}/${totals.fighters}/${totals.elders})`;
    ui.resIron.textContent = pf.iron;
    ui.resIronDelta.textContent = `+${totals.projIron}`;
    ui.turnNum.textContent = state.turn;

    const alert = isGlobalAlert();
    ui.globalAlertPill.className = `ch-alert-pill ${alert ? 'alert' : 'calm'}`;
    ui.globalAlertPill.textContent = alert ? '🚨 ТРЕВОГА ГОРОДА' : '🚓 Полиция: норма';

    if (state.winner && !ui.victoryOverlay.dataset.shownForTurn) {
      const wf = state.factions[state.winner];
      ui.victoryTitle.textContent =
        state.winner === state.playerFaction ? '🏆 Никополь под вашим контролем!' : `💀 «${wf.name}» захватили город`;
      ui.victoryDesc.textContent = `Итог кампании на ${state.turn}-й неделе: группировка «${wf.name}» контролирует большинство районов Никополя.`;
      ui.victoryOverlay.dataset.shownForTurn = String(state.turn);
      ui.victoryOverlay.classList.remove('hidden');
    }
  }

  function renderChronicle() {
    if (!state) return;
    ui.chronicleList.innerHTML = state.logs
      .slice(0, 35)
      .map(
        (item) => `
        <div class="ch-log-item ch-log-${item.type}">
          <span class="ch-log-turn">Н${item.turn}</span>
          <span>${esc(item.text)}</span>
        </div>
      `
      )
      .join('');
  }

  function renderTacticalPanel() {
    if (!state || !selectedKey || !state.districts[selectedKey]) {
      ui.tacticalPanel.classList.add('hidden');
      return;
    }

    const d = state.districts[selectedKey];
    const pf = state.factions[state.playerFaction];
    const ownerFaction = d.owner ? state.factions[d.owner] : null;
    const isMine = d.owner === state.playerFaction;
    const isEnemy = Boolean(d.owner && d.owner !== state.playerFaction);
    const total = totalGarrison(d.garrison);
    const inc = computeDistrictIncome(d);
    const stage = getPoliceStage(d.policeHeat);

    const myAdjacent = d.neighbors
      .map((nk) => state.districts[nk])
      .filter((nb) => nb && nb.owner === state.playerFaction && nb.lockdownTurns === 0);

    const nextGym = d.gymLevel < d.maxGymLevel ? GYM_LEVELS[d.gymLevel + 1] : null;
    const bribeCost = Math.round(220 + d.policeHeat * 3.5);

    // Предупреждения по району
    const warnings = [];
    if (d.lockdownTurns > 0) warnings.push(`🚨 ОЦЕПЛЕНИЕ: осталось ${d.lockdownTurns} ход(а) — доход 0, действия заблокированы`);
    if (d.layingLow) warnings.push('🤫 Район залёг на дно на этот ход (доход 0)');
    if (inc.garrisonPenalty) warnings.push(`⚠️ Малый гарнизон (${total}/${d.garrisonRequired}): доход урезан до 25%!`);
    if (inc.logisticsPenalty) warnings.push('⚠️ Нет смежного своего района для вывоза сырья: доход Тир-1 урезан до 40%!');

    // Блок под-действия (выбор отряда для Стрелки / Пробежки / Переброски)
    let subActionHtml = '';
    if (activeSubAction && myAdjacent.length > 0) {
      if (!subActionSourceKey || !myAdjacent.some((x) => x.key === subActionSourceKey)) {
        subActionSourceKey = myAdjacent[0].key;
      }
      const src = state.districts[subActionSourceKey];
      const maxS = src.garrison.skorlupa;
      const maxF = src.garrison.fighters;
      const maxE = src.garrison.elders;
      const defS = Math.max(0, Math.min(maxS, Math.ceil(maxS * 0.6)));
      const defF = Math.max(0, Math.min(maxF, Math.ceil(maxF * 0.6)));
      const defE = maxE > 1 ? 1 : 0;
      const titleMap = {
        strelka: '⚔️ Стрелка (захват района)',
        raid: '💨 Пробежка (налёт и грабёж)',
        transfer: '🚚 Переброска состава'
      };
      subActionHtml = `
        <div class="ch-subaction-box">
          <div class="ch-subaction-title">${titleMap[activeSubAction]}</div>
          <label class="ch-sub-label">Откуда отправить людей:
            <select id="chSubSource">
              ${myAdjacent
                .map(
                  (nb) =>
                    `<option value="${nb.key}" ${nb.key === subActionSourceKey ? 'selected' : ''}>${esc(nb.name)} (👥${totalGarrison(nb.garrison)})</option>`
                )
                .join('')}
            </select>
          </label>
          <div class="ch-sliders">
            <label>Скорлупа: <strong id="chValS">${defS}</strong> / ${maxS}
              <input type="range" id="chRngS" min="0" max="${maxS}" value="${defS}" />
            </label>
            <label>Бойцы: <strong id="chValF">${defF}</strong> / ${maxF}
              <input type="range" id="chRngF" min="0" max="${maxF}" value="${defF}" />
            </label>
            <label>Старшие: <strong id="chValE">${defE}</strong> / ${maxE}
              <input type="range" id="chRngE" min="0" max="${maxE}" value="${defE}" />
            </label>
          </div>
          <div id="chSubPreview" class="ch-sub-preview"></div>
          <div class="ch-sub-btns">
            <button type="button" id="chBtnExecSub" class="ch-act-btn primary">Подтвердить</button>
            <button type="button" id="chBtnCancelSub" class="ch-act-btn">Отмена</button>
          </div>
        </div>
      `;
    }

    // Кнопки доступных действий
    let actionsHtml = '';
    if (isMine) {
      actionsHtml = `
        <div class="ch-actions-grid">
          <button type="button" class="ch-act-btn primary" data-gact="upgrade-gym" ${!nextGym || d.lockdownTurns > 0 ? 'disabled' : ''}>
            🏋️ ${d.gymLevel === 0 ? 'Открыть качалку' : nextGym ? `Качалка → ${d.gymLevel + 1} ур.` : 'Макс. ур.'}
            ${nextGym ? `<small>💰${nextGym.costCash} ⚙️${nextGym.costIron}</small>` : ''}
          </button>
          <button type="button" class="ch-act-btn" data-gact="train" ${d.garrison.skorlupa < 2 || d.lockdownTurns > 0 ? 'disabled' : ''}>
            🥊 В Бойцы (до 3)
            <small>💰${Math.min(3, d.garrison.skorlupa) * 45} ⚙️${Math.min(3, d.garrison.skorlupa) * 3}</small>
          </button>
          <button type="button" class="ch-act-btn" data-gact="open-transfer" ${myAdjacent.length === 0 || d.lockdownTurns > 0 ? 'disabled' : ''}>
            🚚 Перебросить сюда
            <small>${myAdjacent.length > 0 ? 'из смежного района' : 'нет смежных своих'}</small>
          </button>
          <button type="button" class="ch-act-btn" data-gact="lay-low" ${d.layingLow || d.lockdownTurns > 0 ? 'disabled' : ''}>
            🤫 Залечь на дно
            <small>шум -${d.tier === 4 ? 36 : 18}%${d.tier === 4 ? ' (x2!)' : ''}</small>
          </button>
          <button type="button" class="ch-act-btn warn" data-gact="bribe" ${d.policeHeat <= 5 && d.lockdownTurns === 0 ? 'disabled' : ''}>
            💼 Откупиться
            <small>💰${bribeCost} (шум -35%)</small>
          </button>
        </div>
      `;
    } else {
      actionsHtml = `
        <div class="ch-actions-grid">
          <button type="button" class="ch-act-btn danger" data-gact="open-strelka" ${myAdjacent.length === 0 || d.lockdownTurns > 0 ? 'disabled' : ''}>
            ⚔️ Устроить стрелку
            <small>${myAdjacent.length > 0 ? 'захват контроля' : 'нужен смежный свой район'}</small>
          </button>
          ${
            isEnemy
              ? `
            <button type="button" class="ch-act-btn warn" data-gact="open-raid" ${myAdjacent.length === 0 || d.lockdownTurns > 0 ? 'disabled' : ''}>
              💨 Пробежка / Рейд
              <small>грабёж и снос качалки</small>
            </button>
            <button type="button" class="ch-act-btn" data-gact="setup-enemy" ${myAdjacent.length === 0 ? 'disabled' : ''}>
              🎭 Подстава полиции
              <small>💰240 ⚙️6 (+${Math.round(24 * d.heatMultiplier)}% шума)</small>
            </button>
          `
              : ''
          }
        </div>
      `;
    }

    ui.tacticalPanel.innerHTML = `
      <div class="ch-tp-header">
        <div>
          <span class="ch-tier-tag tier-${d.tier}">${esc(d.tierLabel)}</span>
          <h3>${esc(d.name)}</h3>
        </div>
        <button type="button" id="chBtnCloseTp" class="icon-btn small">&times;</button>
      </div>

      <div class="ch-tp-body">
        <div class="ch-owner-row">
          <span>Владелец:</span>
          <strong style="color:${ownerFaction ? ownerFaction.color : '#94a3b8'}">
            ${ownerFaction ? `«${esc(ownerFaction.name)}»` : 'Нейтральная территория'}
          </strong>
        </div>

        <div class="ch-bars">
          <div class="ch-bar-block">
            <div class="ch-bar-head"><span>Контроль асфальта</span><strong>${d.controlPercent}%</strong></div>
            <div class="ch-bar-track"><div class="ch-bar-fill" style="width:${d.controlPercent}%;background:${ownerFaction ? ownerFaction.color : '#64748b'}"></div></div>
          </div>
          <div class="ch-bar-block">
            <div class="ch-bar-head"><span>Внимание полиции (${stage.label})</span><strong style="color:${stage.color}">${d.policeHeat}%</strong></div>
            <div class="ch-bar-track"><div class="ch-bar-fill" style="width:${d.policeHeat}%;background:${stage.color}"></div></div>
          </div>
        </div>

        <div class="ch-stats-grid">
          <div class="ch-stat-cell">
            <span>Гарнизон (мин. ${d.garrisonRequired})</span>
            <strong>👥 ${total}</strong>
            <small>Ск: ${d.garrison.skorlupa} • Бой: ${d.garrison.fighters} • Ст: ${d.garrison.elders}</small>
          </div>
          <div class="ch-stat-cell">
            <span>Доход за ход</span>
            <strong>💰+${inc.cash} ⚙️+${inc.iron}</strong>
            <small>База: ${d.baseCash} / ${d.baseIron}</small>
          </div>
          <div class="ch-stat-cell">
            <span>Подвал-качалка</span>
            <strong>🏋️ ${d.gymLevel} / ${d.maxGymLevel} ур.</strong>
            <small>+${GYM_LEVELS[d.gymLevel].skorlupa + GYM_LEVELS[d.gymLevel].fighters} рекр./ход</small>
          </div>
          <div class="ch-stat-cell">
            <span>Молодёжь / Оборона</span>
            <strong>🧑 ${d.youthPool}</strong>
            <small>Защита x${(d.defenseBonus + GYM_LEVELS[d.gymLevel].defBonus).toFixed(2)}</small>
          </div>
        </div>

        ${warnings.length > 0 ? `<div class="ch-warnings">${warnings.map((w) => `<div>${esc(w)}</div>`).join('')}</div>` : ''}

        ${subActionHtml}
        ${actionsHtml}
      </div>
    `;

    ui.tacticalPanel.classList.remove('hidden');

    document.getElementById('chBtnCloseTp').onclick = () => {
      selectedKey = null;
      activeSubAction = null;
      renderGameMap();
      ui.tacticalPanel.classList.add('hidden');
    };

    ui.tacticalPanel.querySelectorAll('[data-gact]').forEach((btn) => {
      btn.onclick = () => {
        const act = btn.dataset.gact;
        let res = null;
        if (act === 'upgrade-gym') res = executeUpgradeGym(d.key, state.playerFaction);
        else if (act === 'train') res = executeTrainSquad(d.key, state.playerFaction);
        else if (act === 'lay-low') res = executeLayLow(d.key, state.playerFaction);
        else if (act === 'bribe') res = executeBribe(d.key, state.playerFaction);
        else if (act === 'setup-enemy') res = executeSetupEnemy(d.key, state.playerFaction);
        else if (act === 'open-strelka') {
          activeSubAction = 'strelka';
          renderTacticalPanel();
          return;
        } else if (act === 'open-raid') {
          activeSubAction = 'raid';
          renderTacticalPanel();
          return;
        } else if (act === 'open-transfer') {
          activeSubAction = 'transfer';
          renderTacticalPanel();
          return;
        }

        if (res) {
          if (hooks.showToast) hooks.showToast(res.msg);
          if (res.ok) {
            saveState();
            renderAll();
          }
        }
      };
    });

    // Обработчики ползунков под-действия
    if (activeSubAction) {
      const selSrc = document.getElementById('chSubSource');
      const rngS = document.getElementById('chRngS');
      const rngF = document.getElementById('chRngF');
      const rngE = document.getElementById('chRngE');
      const valS = document.getElementById('chValS');
      const valF = document.getElementById('chValF');
      const valE = document.getElementById('chValE');
      const prevEl = document.getElementById('chSubPreview');

      const updatePreview = () => {
        const sq = { skorlupa: Number(rngS.value), fighters: Number(rngF.value), elders: Number(rngE.value) };
        valS.textContent = sq.skorlupa;
        valF.textContent = sq.fighters;
        valE.textContent = sq.elders;

        if (activeSubAction === 'transfer') {
          const srcD = state.districts[subActionSourceKey];
          const patrolM = srcD.policeHeat > 30 || d.policeHeat > 30 ? 2 : 1;
          const alertM = isGlobalAlert() ? 2 : 1;
          const cost = totalGarrison(sq) * 5 * patrolM * alertM;
          prevEl.textContent = `Стоимость переброски: 💰 ${cost} Общака${alertM > 1 ? ' (Тревога x2 +8% шума)' : ''}`;
        } else {
          const attPow = calcSquadPower(sq, pf.iron);
          const defIron = ownerFaction ? ownerFaction.iron : 10;
          const defPow = calcSquadPower(d.garrison, defIron) * (d.defenseBonus + GYM_LEVELS[d.gymLevel].defBonus);
          const chance = clamp(Math.round((attPow / Math.max(1, attPow + defPow)) * 100), 5, 95);
          prevEl.textContent = `Сила отряда: ${attPow.toFixed(1)} против обороны ${defPow.toFixed(1)} • Шанс успеха: ~${chance}%`;
        }
      };

      if (selSrc) {
        selSrc.onchange = () => {
          subActionSourceKey = selSrc.value;
          renderTacticalPanel();
        };
      }
      [rngS, rngF, rngE].forEach((r) => r && r.addEventListener('input', updatePreview));
      updatePreview();

      document.getElementById('chBtnCancelSub').onclick = () => {
        activeSubAction = null;
        renderTacticalPanel();
      };
      document.getElementById('chBtnExecSub').onclick = () => {
        const sq = { skorlupa: Number(rngS.value), fighters: Number(rngF.value), elders: Number(rngE.value) };
        let res = null;
        if (activeSubAction === 'strelka') res = executeStrelka(subActionSourceKey, d.key, sq, state.playerFaction);
        else if (activeSubAction === 'raid') res = executeRaid(subActionSourceKey, d.key, sq, state.playerFaction);
        else if (activeSubAction === 'transfer') res = executeTransfer(subActionSourceKey, d.key, sq, state.playerFaction);

        if (res && hooks.showToast) hooks.showToast(res.msg);
        if (res && res.ok) {
          activeSubAction = null;
          saveState();
          renderAll();
        }
      };
    }
  }

  function renderAll() {
    if (!active || !state) return;
    renderGameMap();
    renderHud();
    renderTacticalPanel();
    renderChronicle();
  }

  // ==================== ПУБЛИЧНЫЙ ЖИЗНЕННЫЙ ЦИКЛ ====================
  function init(leafletMap, appHooks) {
    map = leafletMap;
    hooks = appHooks || {};
    gameLayerGroup = L.featureGroup();
    gameOverlayLayerGroup = L.layerGroup();
    mountDom();
  }

  function enter(rawPlaces) {
    if (!map) return;
    active = true;
    document.body.classList.add('chushpan-strategy-active');
    ui.root.classList.remove('hidden');
    gameLayerGroup.addTo(map);
    gameOverlayLayerGroup.addTo(map);

    const saved = loadSavedState();
    if (saved) {
      state = saved;
      syncGeometryFromPlaces(rawPlaces);
      ui.factionPicker.classList.add('hidden');
      renderAll();
    } else {
      state = null;
      openFactionPicker();
    }
    setTimeout(() => map.invalidateSize(), 80);
  }

  function exit() {
    if (!active) return;
    active = false;
    document.body.classList.remove('chushpan-strategy-active');
    ui.root.classList.add('hidden');
    ui.factionPicker.classList.add('hidden');
    ui.victoryOverlay.classList.add('hidden');
    if (map) {
      map.removeLayer(gameLayerGroup);
      map.removeLayer(gameOverlayLayerGroup);
    }
    setTimeout(() => map && map.invalidateSize(), 80);
  }

  function updateSourcePlaces(rawPlaces) {
    if (state) {
      syncGeometryFromPlaces(rawPlaces);
      if (active) renderGameMap();
    }
  }

  window.ChushpanGame = {
    init,
    enter,
    exit,
    isActive: () => active,
    updateSourcePlaces
  };
})();

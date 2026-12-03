/**
 * Интерактивная карта Никополя — Основная логика приложения
 */
(function () {
  const NIKOPOL_CENTER = [47.5712, 34.3964];
  const DEFAULT_ZOOM = 13;
  const SEEDED_FLAG_KEY = 'nikopol_map_seeded_v1';
  const UI_SETTINGS_KEY = 'nikopol_map_ui_settings_v1';

  // ==================== СОСТОЯНИЕ ====================
  let places = [];
  const leafletLayersById = new Map();
  let selectedPlaceId = null;
  let activeFilter = 'all';
  let searchFilterQuery = '';
  let activeTool = 'pan';
  let movingPlaceId = null;
  let movingOriginalLatLng = null;
  let draggingMarkerId = null;

  // Настройки отображения
  let uiSettings = {
    darkUi: false,
    showLabels: true,
    photoPins: true,
    baseLayer: 'voyager'
  };

  // Черновик рисования на карте
  let drawState = {
    points: [],
    tempLayer: null,
    vertexMarkers: [],
    startPoint: null,
    isDraggingShape: false
  };

  // Черновик модального окна
  let modalDraft = {
    editingId: null,
    geometry: null, // { type, latlng?, latlngs?, center?, radius? }
    color: '#2563eb',
    photos: []
  };

  // Состояние Lightbox
  let lightboxState = {
    photos: [],
    index: 0,
    placeTitle: ''
  };

  // Контекстное меню (координаты правого клика)
  let contextLatLng = null;

  // Временный маркер найденного адреса
  let searchResultMarker = null;

  // ==================== ИНИЦИАЛИЗАЦИЯ КАРТЫ LEAFLET ====================
  const map = L.map('map', {
    center: NIKOPOL_CENTER,
    zoom: DEFAULT_ZOOM,
    minZoom: 4,
    maxZoom: 22,
    zoomControl: false,
    doubleClickZoom: true
  });

  L.control.zoom({ position: 'bottomright' }).addTo(map);
  L.control.scale({ position: 'bottomleft', imperial: false, metric: true }).addTo(map);

  // Слой Bing Maps Aerial HD (quadkey, родной зум до z19 по всей Украине)
  const BingAerialLayer = L.TileLayer.extend({
    getTileUrl(coords) {
      let quadkey = '';
      const z = this._getZoomForUrl();
      for (let i = z; i > 0; i--) {
        let digit = 0;
        const mask = 1 << (i - 1);
        if ((coords.x & mask) !== 0) digit += 1;
        if ((coords.y & mask) !== 0) digit += 2;
        quadkey += digit;
      }
      const sub = (Math.abs(coords.x + coords.y) % 4);
      return `https://ecn.t${sub}.tiles.virtualearth.net/tiles/a${quadkey}.jpeg?g=14122`;
    }
  });

  // Слои подложки по всей Украине во всех масштабах:
  // — Спутник: чёткий Esri/Maxar с maxNativeZoom: 18 (без серых заглушек на z19-z22!)
  // — Спутник 2: чёткий Bing Aerial с родным z19 по всей Украине
  // — Гибрид: чёткий Esri/Maxar + прозрачные названия улиц и дорог сверху
  const tileLayers = {
    voyager: L.tileLayer('https://mt{s}.google.com/vt/lyrs=m&hl=ru&x={x}&y={y}&z={z}', {
      subdomains: ['0', '1', '2', '3'],
      minZoom: 3,
      maxNativeZoom: 20,
      maxZoom: 22,
      attribution: '&copy; Google Maps'
    }),
    osm: L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      minZoom: 3,
      maxNativeZoom: 19,
      maxZoom: 22,
      attribution: '&copy; OpenStreetMap contributors'
    }),
    satellite: L.tileLayer(
      'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
      {
        minZoom: 3,
        maxNativeZoom: 18,
        maxZoom: 22,
        attribution: '&copy; Esri, Maxar, Earthstar Geographics'
      }
    ),
    bing: new BingAerialLayer('', {
      minZoom: 3,
      maxNativeZoom: 19,
      maxZoom: 22,
      attribution: '&copy; Bing Maps Aerial'
    }),
    hybrid: L.layerGroup([
      L.tileLayer(
        'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
        {
          minZoom: 3,
          maxNativeZoom: 18,
          maxZoom: 22,
          attribution: '&copy; Esri, Maxar'
        }
      ),
      L.tileLayer('https://mt{s}.google.com/vt/lyrs=h&hl=ru&x={x}&y={y}&z={z}', {
        subdomains: ['0', '1', '2', '3'],
        minZoom: 3,
        maxNativeZoom: 20,
        maxZoom: 22,
        attribution: '&copy; Google Labels'
      })
    ])
  };

  let currentBaseLayer = null;
  function setBaseLayer(name) {
    if (!tileLayers[name]) name = 'voyager';
    if (currentBaseLayer) map.removeLayer(currentBaseLayer);
    currentBaseLayer = tileLayers[name];
    currentBaseLayer.addTo(map);
    uiSettings.baseLayer = name;
    saveUiSettings();

    document.querySelectorAll('.layer-btn').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.layer === name);
    });
  }

  // Группа всех пользовательских объектов
  const placesLayerGroup = L.featureGroup().addTo(map);
  const drawingLayerGroup = L.layerGroup().addTo(map);

  // ==================== DOM ССЫЛКИ ====================
  const el = {
    sidebar: document.getElementById('sidebar'),
    btnToggleSidebar: document.getElementById('btnToggleSidebar'),
    btnToggleTheme: document.getElementById('btnToggleTheme'),
    iconSun: document.getElementById('iconSun'),
    iconMoon: document.getElementById('iconMoon'),

    geoSearchForm: document.getElementById('geoSearchForm'),
    geoSearchInput: document.getElementById('geoSearchInput'),
    btnClearGeoSearch: document.getElementById('btnClearGeoSearch'),
    geoSearchResults: document.getElementById('geoSearchResults'),

    placeFilterInput: document.getElementById('placeFilterInput'),
    countAll: document.getElementById('countAll'),
    countPoints: document.getElementById('countPoints'),
    countAreas: document.getElementById('countAreas'),
    countPhotos: document.getElementById('countPhotos'),
    chkShowLabels: document.getElementById('chkShowLabels'),
    chkPhotoPins: document.getElementById('chkPhotoPins'),
    placesList: document.getElementById('placesList'),

    btnExportJson: document.getElementById('btnExportJson'),
    btnExportGeoJson: document.getElementById('btnExportGeoJson'),
    inputImportFile: document.getElementById('inputImportFile'),
    btnClearAll: document.getElementById('btnClearAll'),

    mapContainer: document.getElementById('map'),
    drawingBanner: document.getElementById('drawingBanner'),
    drawingBannerText: document.getElementById('drawingBannerText'),
    btnFinishShape: document.getElementById('btnFinishShape'),
    btnUndoVertex: document.getElementById('btnUndoVertex'),
    btnCancelDrawing: document.getElementById('btnCancelDrawing'),
    cursorCoords: document.getElementById('cursorCoords'),
    openInGoogleMaps: document.getElementById('openInGoogleMaps'),

    modalOverlay: document.getElementById('placeModalOverlay'),
    modalGeometryBadge: document.getElementById('modalGeometryBadge'),
    modalTitle: document.getElementById('modalTitle'),
    btnCloseModal: document.getElementById('btnCloseModal'),
    placeForm: document.getElementById('placeForm'),
    placeName: document.getElementById('placeName'),
    placeCategory: document.getElementById('placeCategory'),
    colorPalette: document.getElementById('colorPalette'),
    fillOpacityGroup: document.getElementById('fillOpacityGroup'),
    placeFillOpacity: document.getElementById('placeFillOpacity'),
    fillOpacityLabel: document.getElementById('fillOpacityLabel'),
    placeDescription: document.getElementById('placeDescription'),
    photoDropzone: document.getElementById('photoDropzone'),
    photoFileInput: document.getElementById('photoFileInput'),
    photoUrlInput: document.getElementById('photoUrlInput'),
    btnAddPhotoUrl: document.getElementById('btnAddPhotoUrl'),
    modalPhotosGrid: document.getElementById('modalPhotosGrid'),
    modalMetaInfo: document.getElementById('modalMetaInfo'),
    btnDeleteInModal: document.getElementById('btnDeleteInModal'),
    btnCancelModal: document.getElementById('btnCancelModal'),

    lightboxOverlay: document.getElementById('lightboxOverlay'),
    btnCloseLightbox: document.getElementById('btnCloseLightbox'),
    btnPrevPhoto: document.getElementById('btnPrevPhoto'),
    btnNextPhoto: document.getElementById('btnNextPhoto'),
    lightboxImg: document.getElementById('lightboxImg'),
    lightboxPlaceTitle: document.getElementById('lightboxPlaceTitle'),
    lightboxCaption: document.getElementById('lightboxCaption'),
    lightboxCounter: document.getElementById('lightboxCounter'),

    docsModalOverlay: document.getElementById('docsModalOverlay'),
    btnOpenDocsSidebar: document.getElementById('btnOpenDocsSidebar'),
    btnOpenDocsToolbar: document.getElementById('btnOpenDocsToolbar'),
    btnOpenDocsInModal: document.getElementById('btnOpenDocsInModal'),
    btnCloseDocsModal: document.getElementById('btnCloseDocsModal'),
    btnCloseDocsFooter: document.getElementById('btnCloseDocsFooter'),

    contextMenu: document.getElementById('mapContextMenu'),
    toastContainer: document.getElementById('toastContainer')
  };

  // ==================== ГЕОМЕТРИЧЕСКИЕ РАСЧЁТЫ ====================
  function computePolygonAreaSqMeters(latlngs) {
    if (!latlngs || latlngs.length < 3) return 0;
    const R = 6378137;
    let area = 0;
    for (let i = 0; i < latlngs.length; i++) {
      const p1 = latlngs[i];
      const p2 = latlngs[(i + 1) % latlngs.length];
      const x1 = ((p1.lng - p2.lng) * Math.PI) / 180;
      const y1 = Math.sin((p1.lat * Math.PI) / 180) + Math.sin((p2.lat * Math.PI) / 180);
      area += x1 * y1;
    }
    return Math.abs((area * R * R) / 2);
  }

  function computePolylineLengthMeters(latlngs) {
    if (!latlngs || latlngs.length < 2) return 0;
    let dist = 0;
    for (let i = 0; i < latlngs.length - 1; i++) {
      dist += map.distance(latlngs[i], latlngs[i + 1]);
    }
    return dist;
  }

  function formatArea(sqMeters) {
    if (sqMeters >= 1_000_000) return (sqMeters / 1_000_000).toFixed(2) + ' км²';
    if (sqMeters >= 10_000) return (sqMeters / 10_000).toFixed(2) + ' га';
    return Math.round(sqMeters).toLocaleString('ru-RU') + ' м²';
  }

  function formatDistance(meters) {
    if (meters >= 1000) return (meters / 1000).toFixed(2) + ' км';
    return Math.round(meters) + ' м';
  }

  function getShapeTypeLabel(type) {
    switch (type) {
      case 'marker': return 'Точка';
      case 'polygon': return 'Выделенная область';
      case 'rectangle': return 'Прямоугольный участок';
      case 'circle': return 'Круглая зона';
      case 'polyline': return 'Маршрут / Линия';
      default: return 'Объект';
    }
  }

  function getPlaceMetricsText(p) {
    if (p.type === 'marker' && p.latlng) {
      return `${p.latlng.lat.toFixed(5)}, ${p.latlng.lng.toFixed(5)}`;
    }
    if ((p.type === 'polygon' || p.type === 'rectangle') && p.latlngs) {
      return `Площадь: ${formatArea(computePolygonAreaSqMeters(p.latlngs))}`;
    }
    if (p.type === 'circle' && p.radius) {
      const area = Math.PI * p.radius * p.radius;
      return `Радиус: ${formatDistance(p.radius)} • ${formatArea(area)}`;
    }
    if (p.type === 'polyline' && p.latlngs) {
      return `Длина: ${formatDistance(computePolylineLengthMeters(p.latlngs))}`;
    }
    return '';
  }

  function getPlaceCenterLatLng(p) {
    if (p.type === 'marker') return L.latLng(p.latlng.lat, p.latlng.lng);
    if (p.type === 'circle') return L.latLng(p.center.lat, p.center.lng);
    if (p.latlngs && p.latlngs.length > 0) {
      const bounds = L.latLngBounds(p.latlngs.map((pt) => [pt.lat, pt.lng]));
      return bounds.getCenter();
    }
    return L.latLng(NIKOPOL_CENTER[0], NIKOPOL_CENTER[1]);
  }

  // ==================== УВЕДОМЛЕНИЯ ====================
  function showToast(msg) {
    const t = document.createElement('div');
    t.className = 'toast';
    t.textContent = msg;
    el.toastContainer.appendChild(t);
    setTimeout(() => {
      t.style.opacity = '0';
      t.style.transition = 'opacity 0.25s';
      setTimeout(() => t.remove(), 260);
    }, 2600);
  }

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  // ==================== ИКОНКИ МАРКЕРОВ И СЛОИ ОБЪЕКТОВ ====================
  function buildMarkerIcon(place) {
    const hasPhotos = Array.isArray(place.photos) && place.photos.length > 0;
    const color = place.color || '#2563eb';
    const photoBadge = hasPhotos
      ? `<span class="pin-photo-badge">📷 ${place.photos.length}</span>`
      : '';

    if (uiSettings.photoPins && hasPhotos) {
      const thumbSrc = escapeHtml(place.photos[0].src);
      return L.divIcon({
        className: 'custom-pin-wrapper',
        iconSize: [48, 56],
        iconAnchor: [24, 54],
        popupAnchor: [0, -50],
        tooltipAnchor: [0, -52],
        html: `
          <div class="photo-pin-marker" style="--pin-color:${color}">
            <img src="${thumbSrc}" alt="" />
            ${place.photos.length > 1 ? `<span class="pin-photo-badge">+${place.photos.length - 1}</span>` : ''}
          </div>
        `
      });
    }

    const emoji = escapeHtml(place.category || '📍');
    return L.divIcon({
      className: 'custom-pin-wrapper',
      iconSize: [36, 44],
      iconAnchor: [18, 42],
      popupAnchor: [0, -38],
      tooltipAnchor: [0, -40],
      html: `
        <div class="pin-marker">
          <svg viewBox="0 0 36 44" width="36" height="44" xmlns="http://www.w3.org/2000/svg">
            <path d="M18 1.5C9.16 1.5 2 8.66 2 17.5C2 28.75 18 42.5 18 42.5C18 42.5 34 28.75 34 17.5C34 8.66 26.84 1.5 18 1.5Z"
              fill="${color}" stroke="#ffffff" stroke-width="2.4"/>
            <circle cx="18" cy="16.5" r="10.5" fill="rgba(255,255,255,0.92)"/>
          </svg>
          <span class="pin-emoji">${emoji}</span>
          ${photoBadge}
        </div>
      `
    });
  }

  function buildPopupHtml(place) {
    const photos = place.photos || [];
    const center = getPlaceCenterLatLng(place);
    const gmapsUrl = `https://www.google.com/maps?q=${center.lat.toFixed(6)},${center.lng.toFixed(6)}`;

    let galleryHtml = '';
    if (photos.length > 0) {
      const mainSrc = escapeHtml(photos[0].src);
      galleryHtml = `
        <div class="popup-gallery" data-action="open-lightbox" data-id="${place.id}" data-idx="0" title="Нажмите, чтобы увеличить фото">
          <img src="${mainSrc}" alt="${escapeHtml(place.name)}" />
          <span class="popup-photo-count">📷 ${photos.length} фото</span>
        </div>
      `;
      if (photos.length > 1) {
        const thumbs = photos
          .slice(0, 6)
          .map(
            (ph, idx) =>
              `<img src="${escapeHtml(ph.src)}" data-action="open-lightbox" data-id="${place.id}" data-idx="${idx}" alt="" />`
          )
          .join('');
        galleryHtml += `<div class="popup-thumbs-strip">${thumbs}</div>`;
      }
    }

    const descHtml = place.description
      ? `<p class="popup-desc">${escapeHtml(place.description)}</p>`
      : '';

    const metrics = getPlaceMetricsText(place);
    const moveBtnHtml =
      place.type === 'marker'
        ? `<button type="button" class="popup-btn" data-action="move-place" data-id="${place.id}" title="Переместить точку на карте">✥ Перенести</button>`
        : '';
    const moveHintHtml =
      place.type === 'marker'
        ? `<div class="popup-move-hint">Точка выбрана — можно перетащить её мышкой или нажать «Перенести»</div>`
        : '';

    return `
      <div class="popup-card">
        ${galleryHtml}
        <div class="popup-body">
          <h3 class="popup-title">
            <span>${escapeHtml(place.category || '📍')}</span>
            <span>${escapeHtml(place.name)}</span>
          </h3>
          ${descHtml}
          <div class="popup-metrics">${escapeHtml(getShapeTypeLabel(place.type))} • ${escapeHtml(metrics)}</div>
          ${moveHintHtml}
          <div class="popup-actions">
            <button type="button" class="popup-btn primary" data-action="edit-place" data-id="${place.id}">✏️ Изменить / Фото</button>
            ${moveBtnHtml}
            <a class="popup-btn" href="${gmapsUrl}" target="_blank" rel="noopener noreferrer" title="Открыть в Google Maps">G-Maps ↗</a>
            <button type="button" class="popup-btn danger" data-action="delete-place" data-id="${place.id}" title="Удалить">🗑</button>
          </div>
        </div>
      </div>
    `;
  }

  function enableMarkerDragging(layer) {
    if (!layer || !layer.dragging) return;
    layer.dragging.enable();
    const iconEl = layer.getElement && layer.getElement();
    if (iconEl) iconEl.classList.add('marker-movable');
  }

  function disableMarkerDragging(layer) {
    if (!layer || !layer.dragging) return;
    layer.dragging.disable();
    const iconEl = layer.getElement && layer.getElement();
    if (iconEl) iconEl.classList.remove('marker-movable');
  }

  function startMovingMarker(place) {
    cancelMovingMarker();
    if (!place || place.type !== 'marker') return;
    const layer = leafletLayersById.get(place.id);
    if (!layer) return;

    movingPlaceId = place.id;
    movingOriginalLatLng = { lat: place.latlng.lat, lng: place.latlng.lng };
    map.closePopup();
    if (map.dragging && !map.dragging.enabled()) map.dragging.enable();
    enableMarkerDragging(layer);
    el.mapContainer.classList.remove('crosshair-cursor');
    el.drawingBanner.classList.remove('hidden');
    el.btnFinishShape.textContent = '✓ Сохранить место';
    el.btnFinishShape.classList.remove('hidden');
    el.btnUndoVertex.classList.add('hidden');
    el.drawingBannerText.textContent = `Перенос «${place.name}»: двигайте карту, перетащите точку или кликните новое место`;
  }

  function finishMovingCleanup() {
    const id = movingPlaceId;
    movingPlaceId = null;
    movingOriginalLatLng = null;
    if (id) {
      const prevLayer = leafletLayersById.get(id);
      if (prevLayer && draggingMarkerId !== id) {
        setTimeout(() => disableMarkerDragging(prevLayer), 0);
      }
    }
    if (map.dragging && !map.dragging.enabled()) map.dragging.enable();
    el.btnFinishShape.textContent = 'Завершить';
    if (activeTool === 'pan') {
      el.mapContainer.classList.remove('crosshair-cursor');
      el.drawingBanner.classList.add('hidden');
      el.btnFinishShape.classList.add('hidden');
    }
  }

  async function confirmMovingMarker() {
    if (!movingPlaceId) return;
    const place = places.find((p) => p.id === movingPlaceId);
    const layer = leafletLayersById.get(movingPlaceId);
    const pos = layer ? layer.getLatLng() : null;
    finishMovingCleanup();
    if (place && layer && pos) {
      await moveMarkerToLatLng(place, layer, pos);
    }
  }

  function cancelMovingMarker() {
    if (!movingPlaceId) return;
    const layer = leafletLayersById.get(movingPlaceId);
    if (layer && movingOriginalLatLng) {
      layer.setLatLng([movingOriginalLatLng.lat, movingOriginalLatLng.lng]);
    }
    finishMovingCleanup();
  }

  async function moveMarkerToLatLng(place, layer, pos) {
    place.latlng = { lat: pos.lat, lng: pos.lng };
    place.updatedAt = Date.now();
    layer.setLatLng(pos);
    await window.NikopolDB.savePlace(place);
    layer.setPopupContent(buildPopupHtml(place));
    renderSidebarList();
    showToast('Местоположение точки обновлено');
    scheduleAutoPublish();
  }

  function renderPlaceOnMap(place) {
    // Если слой уже был — удалим перед пересозданием
    const prev = leafletLayersById.get(place.id);
    if (prev) {
      placesLayerGroup.removeLayer(prev);
      leafletLayersById.delete(place.id);
    }

    const color = place.color || '#2563eb';
    const fillOpacity = place.fillOpacity ?? 0.25;
    let layer = null;

    if (place.type === 'marker') {
      // По умолчанию точки закреплены; при переносе включён autoPan для прокрутки карты у краёв
      layer = L.marker([place.latlng.lat, place.latlng.lng], {
        icon: buildMarkerIcon(place),
        draggable: false,
        autoPan: true,
        autoPanPadding: [80, 80],
        autoPanSpeed: 15
      });
      layer.on('dragstart', () => {
        draggingMarkerId = place.id;
      });
      layer.on('dragend', async () => {
        const pos = layer.getLatLng();
        draggingMarkerId = null;
        if (map.dragging && !map.dragging.enabled()) map.dragging.enable();
        if (movingPlaceId === place.id) {
          // В режиме «Перенести» оставляем точку разблокированной, чтобы можно было ещё подвинуть карту и подправить
          return;
        }
        setTimeout(() => {
          disableMarkerDragging(layer);
          if (map.dragging && !map.dragging.enabled()) map.dragging.enable();
        }, 0);
        await moveMarkerToLatLng(place, layer, pos);
      });
    } else if (place.type === 'polygon' || place.type === 'rectangle') {
      const pts = place.latlngs.map((pt) => [pt.lat, pt.lng]);
      layer = L.polygon(pts, {
        color,
        weight: 2.6,
        fillColor: color,
        fillOpacity
      });
    } else if (place.type === 'circle') {
      layer = L.circle([place.center.lat, place.center.lng], {
        radius: place.radius,
        color,
        weight: 2.6,
        fillColor: color,
        fillOpacity
      });
    } else if (place.type === 'polyline') {
      const pts = place.latlngs.map((pt) => [pt.lat, pt.lng]);
      layer = L.polyline(pts, {
        color,
        weight: 4,
        opacity: 0.9
      });
    }

    if (!layer) return;

    layer._placeId = place.id;
    layer._placeType = place.type;

    // Подпись на карте
    const labelPrefix = place.photos && place.photos.length > 0 && !uiSettings.photoPins ? '📷 ' : '';
    layer.bindTooltip(`${labelPrefix}${place.name}`, {
      permanent: true,
      direction: place.type === 'marker' ? 'top' : 'center',
      className: 'map-place-label'
    });

    // Всплывающая карточка
    layer.bindPopup(() => buildPopupHtml(place), {
      maxWidth: 320,
      minWidth: 280
    });

    layer.on('click', (e) => {
      if (movingPlaceId) {
        L.DomEvent.stopPropagation(e);
        const movingLayer = leafletLayersById.get(movingPlaceId);
        if (movingLayer && movingPlaceId !== place.id) {
          movingLayer.setLatLng(e.latlng);
        }
        return;
      }
      if (activeTool !== 'pan') {
        // Если мы сейчас рисуем новую фигуру — не открываем попап чужой фигуры
        L.DomEvent.stopPropagation(e);
        handleMapDrawClick(e.latlng);
        return;
      }
      selectedPlaceId = place.id;
      highlightSelectedCard();
    });

    placesLayerGroup.addLayer(layer);
    leafletLayersById.set(place.id, layer);

    if (place.type === 'marker' && movingPlaceId === place.id) {
      enableMarkerDragging(layer);
    }
  }

  function rebuildAllMapLayers() {
    placesLayerGroup.clearLayers();
    leafletLayersById.clear();
    for (const p of places) {
      renderPlaceOnMap(p);
    }
  }

  // Делегирование кликов внутри открытого Leaflet Popup + разблокировка перетаскивания только для нажатой точки
  map.on('popupopen', (e) => {
    const source = e.popup && e.popup._source;
    if (source && source._placeType === 'marker') {
      enableMarkerDragging(source);
    }

    const popupEl = e.popup.getElement();
    if (!popupEl) return;
    popupEl.onclick = (ev) => {
      const target = ev.target.closest('[data-action]');
      if (!target) return;
      const action = target.dataset.action;
      const id = target.dataset.id;
      const place = places.find((p) => p.id === id);
      if (!place) return;

      if (action === 'edit-place') {
        map.closePopup();
        openEditModal(place);
      } else if (action === 'move-place') {
        startMovingMarker(place);
      } else if (action === 'delete-place') {
        if (confirm(`Удалить «${place.name}»?`)) {
          removePlaceById(place.id);
        }
      } else if (action === 'open-lightbox') {
        const idx = Number(target.dataset.idx || 0);
        openLightbox(place.photos || [], idx, place.name);
      }
    };
  });

  map.on('popupclose', (e) => {
    const source = e.popup && e.popup._source;
    if (
      source &&
      source._placeType === 'marker' &&
      draggingMarkerId !== source._placeId &&
      movingPlaceId !== source._placeId
    ) {
      disableMarkerDragging(source);
    }
  });

  // ==================== СПИСОК МЕСТ В БОКОВОЙ ПАНЕЛИ ====================
  function isAreaShape(type) {
    return type === 'polygon' || type === 'rectangle' || type === 'circle' || type === 'polyline';
  }

  function updateCounters() {
    el.countAll.textContent = places.length;
    el.countPoints.textContent = places.filter((p) => p.type === 'marker').length;
    el.countAreas.textContent = places.filter((p) => isAreaShape(p.type)).length;
    el.countPhotos.textContent = places.filter((p) => p.photos && p.photos.length > 0).length;
  }

  function getFilteredPlaces() {
    const q = searchFilterQuery.trim().toLowerCase();
    return places.filter((p) => {
      if (activeFilter === 'point' && p.type !== 'marker') return false;
      if (activeFilter === 'area' && !isAreaShape(p.type)) return false;
      if (activeFilter === 'photo' && (!p.photos || p.photos.length === 0)) return false;

      if (q) {
        const hay = `${p.name || ''} ${p.description || ''} ${p.category || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }

  function renderSidebarList() {
    updateCounters();
    const list = getFilteredPlaces();

    if (list.length === 0) {
      el.placesList.innerHTML = `
        <div class="empty-state">
          <strong>${places.length === 0 ? 'На карте пока нет ваших меток' : 'Ничего не найдено'}</strong>
          Выберите инструмент сверху («Точка», «Область», «Участок» или «Радиус») или кликните правой кнопкой мыши по любому месту Никополя, чтобы добавить подпись и фото.
        </div>
      `;
      return;
    }

    el.placesList.innerHTML = list
      .map((p) => {
        const hasPhoto = p.photos && p.photos.length > 0;
        const thumbContent = hasPhoto
          ? `<img src="${escapeHtml(p.photos[0].src)}" alt="" /><span class="photo-count-pill">📷 ${p.photos.length}</span>`
          : `<span>${escapeHtml(p.category || '📍')}</span>`;

        const selectedCls = p.id === selectedPlaceId ? 'selected' : '';
        return `
          <div class="place-card ${selectedCls}" data-card-id="${p.id}">
            <div class="place-thumb" data-thumb-id="${p.id}">
              ${thumbContent}
            </div>
            <div class="place-info">
              <div class="place-title-row">
                <span class="color-dot" style="background:${escapeHtml(p.color || '#2563eb')}"></span>
                <span class="place-title">${escapeHtml(p.name)}</span>
              </div>
              ${p.description ? `<div class="place-desc">${escapeHtml(p.description)}</div>` : ''}
              <div class="place-meta-row">
                <span>${escapeHtml(getPlaceMetricsText(p))}</span>
                <div class="place-actions">
                  <button type="button" class="card-action-btn" data-card-action="edit" data-id="${p.id}" title="Редактировать и добавить фото">Изменить</button>
                  <button type="button" class="card-action-btn delete" data-card-action="delete" data-id="${p.id}" title="Удалить">&times;</button>
                </div>
              </div>
            </div>
          </div>
        `;
      })
      .join('');
  }

  function highlightSelectedCard() {
    el.placesList.querySelectorAll('.place-card').forEach((c) => {
      c.classList.toggle('selected', c.dataset.cardId === selectedPlaceId);
    });
  }

  el.placesList.addEventListener('click', (e) => {
    const actionBtn = e.target.closest('[data-card-action]');
    if (actionBtn) {
      e.stopPropagation();
      const id = actionBtn.dataset.id;
      const place = places.find((p) => p.id === id);
      if (!place) return;
      if (actionBtn.dataset.cardAction === 'edit') {
        focusPlaceOnMap(place, false);
        openEditModal(place);
      } else if (actionBtn.dataset.cardAction === 'delete') {
        if (confirm(`Удалить «${place.name}»?`)) {
          removePlaceById(id);
        }
      }
      return;
    }

    const thumbEl = e.target.closest('[data-thumb-id]');
    if (thumbEl) {
      const place = places.find((p) => p.id === thumbEl.dataset.thumbId);
      if (place && place.photos && place.photos.length > 0) {
        e.stopPropagation();
        openLightbox(place.photos, 0, place.name);
        return;
      }
    }

    const card = e.target.closest('[data-card-id]');
    if (card) {
      const place = places.find((p) => p.id === card.dataset.cardId);
      if (place) {
        selectedPlaceId = place.id;
        highlightSelectedCard();
        focusPlaceOnMap(place, true);
      }
    }
  });

  function focusPlaceOnMap(place, openPopup = true) {
    const layer = leafletLayersById.get(place.id);
    if (!layer) return;

    if (place.type === 'marker') {
      map.flyTo([place.latlng.lat, place.latlng.lng], Math.max(map.getZoom(), 16), { duration: 0.55 });
    } else if (layer.getBounds) {
      map.flyToBounds(layer.getBounds(), { padding: [70, 70], maxZoom: 17, duration: 0.55 });
    }
    if (openPopup) {
      setTimeout(() => layer.openPopup(), 350);
    }
  }

  async function removePlaceById(id) {
    markDeleted([id]);
    await window.NikopolDB.deletePlace(id);
    places = places.filter((p) => p.id !== id);
    const layer = leafletLayersById.get(id);
    if (layer) {
      placesLayerGroup.removeLayer(layer);
      leafletLayersById.delete(id);
    }
    if (selectedPlaceId === id) selectedPlaceId = null;
    renderSidebarList();
    showToast('Место удалено');
    scheduleAutoPublish();
  }

  // ==================== ИНСТРУМЕНТЫ РИСОВАНИЯ НА КАРТЕ ====================
  function setActiveTool(tool) {
    cancelMovingMarker();
    cancelCurrentDrawing();
    activeTool = tool;
    el.btnFinishShape.textContent = 'Завершить';

    document.querySelectorAll('.tool-btn').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.tool === tool);
    });

    if (tool === 'pan') {
      el.mapContainer.classList.remove('crosshair-cursor');
      el.drawingBanner.classList.add('hidden');
      map.doubleClickZoom.enable();
      return;
    }

    el.mapContainer.classList.add('crosshair-cursor');
    el.drawingBanner.classList.remove('hidden');
    el.btnFinishShape.classList.add('hidden');
    el.btnUndoVertex.classList.add('hidden');

    if (tool === 'marker') {
      el.drawingBannerText.textContent = 'Кликните в любое место карты Никополя, чтобы поставить точку';
      map.doubleClickZoom.enable();
    } else if (tool === 'polygon') {
      el.drawingBannerText.textContent = 'Кликайте по углам территории, чтобы выделить область';
      map.doubleClickZoom.disable();
    } else if (tool === 'polyline') {
      el.drawingBannerText.textContent = 'Кликайте вдоль улицы или маршрута';
      map.doubleClickZoom.disable();
    } else if (tool === 'rectangle') {
      el.drawingBannerText.textContent = 'Кликните первый угол участка, затем противоположный угол';
      map.doubleClickZoom.enable();
    } else if (tool === 'circle') {
      el.drawingBannerText.textContent = 'Кликните в центр зоны, затем укажите радиус вторым кликом';
      map.doubleClickZoom.enable();
    }
  }

  function cancelCurrentDrawing() {
    drawingLayerGroup.clearLayers();
    drawState = {
      points: [],
      tempLayer: null,
      vertexMarkers: [],
      startPoint: null,
      isDraggingShape: false
    };
  }

  function addVertexHandle(latlng, isFirst) {
    const m = L.circleMarker(latlng, {
      radius: isFirst ? 7 : 5,
      color: '#2563eb',
      weight: 2,
      fillColor: isFirst ? '#22c55e' : '#ffffff',
      fillOpacity: 1
    }).addTo(drawingLayerGroup);

    if (isFirst && (activeTool === 'polygon')) {
      m.bindTooltip('Кликните сюда, чтобы замкнуть контур', { direction: 'top' });
      m.on('click', (ev) => {
        L.DomEvent.stopPropagation(ev);
        if (drawState.points.length >= 3) {
          finishMultiPointDrawing();
        }
      });
    }
    drawState.vertexMarkers.push(m);
  }

  function updateTempMultiShape(cursorLatLng) {
    const pts = cursorLatLng ? [...drawState.points, cursorLatLng] : [...drawState.points];
    if (drawState.tempLayer) {
      drawingLayerGroup.removeLayer(drawState.tempLayer);
      drawState.tempLayer = null;
    }
    if (pts.length < 2) return;

    if (activeTool === 'polygon') {
      drawState.tempLayer = L.polygon(pts, {
        color: '#2563eb',
        weight: 2.5,
        dashArray: '6, 5',
        fillColor: '#2563eb',
        fillOpacity: 0.22
      }).addTo(drawingLayerGroup);

      if (pts.length >= 3) {
        const area = computePolygonAreaSqMeters(pts);
        el.drawingBannerText.textContent = `Точек: ${drawState.points.length} • Площадь: ${formatArea(area)} (двойной клик или «Завершить»)`;
      }
    } else if (activeTool === 'polyline') {
      drawState.tempLayer = L.polyline(pts, {
        color: '#2563eb',
        weight: 3.5,
        dashArray: '6, 5'
      }).addTo(drawingLayerGroup);

      const len = computePolylineLengthMeters(pts);
      el.drawingBannerText.textContent = `Точек: ${drawState.points.length} • Длина: ${formatDistance(len)} (двойной клик или «Завершить»)`;
    }
  }

  function handleMapDrawClick(latlng) {
    if (activeTool === 'marker') {
      const geometry = {
        type: 'marker',
        latlng: { lat: latlng.lat, lng: latlng.lng }
      };
      setActiveTool('pan');
      openCreateModal(geometry);
      return;
    }

    if (activeTool === 'polygon' || activeTool === 'polyline') {
      drawState.points.push(latlng);
      addVertexHandle(latlng, drawState.points.length === 1);
      updateTempMultiShape(null);

      el.btnUndoVertex.classList.toggle('hidden', drawState.points.length === 0);
      const minPts = activeTool === 'polygon' ? 3 : 2;
      el.btnFinishShape.classList.toggle('hidden', drawState.points.length < minPts);
      return;
    }

    if (activeTool === 'rectangle') {
      if (!drawState.startPoint) {
        drawState.startPoint = latlng;
        addVertexHandle(latlng, true);
        el.drawingBannerText.textContent = 'Переместите курсор и кликните второй угол участка';
      } else {
        const bounds = L.latLngBounds(drawState.startPoint, latlng);
        const nw = bounds.getNorthWest();
        const ne = bounds.getNorthEast();
        const se = bounds.getSouthEast();
        const sw = bounds.getSouthWest();
        const rectLatLngs = [nw, ne, se, sw].map((p) => ({ lat: p.lat, lng: p.lng }));
        if (computePolygonAreaSqMeters(rectLatLngs) < 2) {
          showToast('Участок слишком мал — укажите второй угол чуть дальше');
          return;
        }
        setActiveTool('pan');
        openCreateModal({ type: 'rectangle', latlngs: rectLatLngs });
      }
      return;
    }

    if (activeTool === 'circle') {
      if (!drawState.startPoint) {
        drawState.startPoint = latlng;
        addVertexHandle(latlng, true);
        el.drawingBannerText.textContent = 'Переместите курсор для выбора радиуса и кликните';
      } else {
        const radius = Math.max(5, Math.round(map.distance(drawState.startPoint, latlng)));
        const center = { lat: drawState.startPoint.lat, lng: drawState.startPoint.lng };
        setActiveTool('pan');
        openCreateModal({ type: 'circle', center, radius });
      }
    }
  }

  function finishMultiPointDrawing() {
    if (activeTool === 'polygon' && drawState.points.length >= 3) {
      const latlngs = drawState.points.map((p) => ({ lat: p.lat, lng: p.lng }));
      setActiveTool('pan');
      openCreateModal({ type: 'polygon', latlngs });
    } else if (activeTool === 'polyline' && drawState.points.length >= 2) {
      const latlngs = drawState.points.map((p) => ({ lat: p.lat, lng: p.lng }));
      setActiveTool('pan');
      openCreateModal({ type: 'polyline', latlngs });
    }
  }

  map.on('click', (e) => {
    hideContextMenu();
    if (movingPlaceId) {
      const movingLayer = leafletLayersById.get(movingPlaceId);
      if (movingLayer) {
        movingLayer.setLatLng(e.latlng);
      }
      return;
    }
    if (activeTool === 'pan') return;
    handleMapDrawClick(e.latlng);
  });

  map.on('dblclick', (e) => {
    if (activeTool === 'polygon' || activeTool === 'polyline') {
      L.DomEvent.stopPropagation(e);
      finishMultiPointDrawing();
    }
  });

  map.on('mousemove', (e) => {
    const { lat, lng } = e.latlng;
    el.cursorCoords.textContent = `${lat.toFixed(5)}, ${lng.toFixed(5)}`;

    if (activeTool === 'polygon' || activeTool === 'polyline') {
      if (drawState.points.length > 0) {
        updateTempMultiShape(e.latlng);
      }
    } else if (activeTool === 'rectangle' && drawState.startPoint) {
      if (drawState.tempLayer) drawingLayerGroup.removeLayer(drawState.tempLayer);
      const bounds = L.latLngBounds(drawState.startPoint, e.latlng);
      drawState.tempLayer = L.rectangle(bounds, {
        color: '#2563eb',
        weight: 2.5,
        dashArray: '6, 5',
        fillColor: '#2563eb',
        fillOpacity: 0.22
      }).addTo(drawingLayerGroup);
      const nw = bounds.getNorthWest();
      const ne = bounds.getNorthEast();
      const se = bounds.getSouthEast();
      const sw = bounds.getSouthWest();
      const area = computePolygonAreaSqMeters([nw, ne, se, sw]);
      el.drawingBannerText.textContent = `Площадь участка: ${formatArea(area)} — кликните для фиксации`;
    } else if (activeTool === 'circle' && drawState.startPoint) {
      if (drawState.tempLayer) drawingLayerGroup.removeLayer(drawState.tempLayer);
      const radius = Math.max(5, map.distance(drawState.startPoint, e.latlng));
      drawState.tempLayer = L.circle(drawState.startPoint, {
        radius,
        color: '#2563eb',
        weight: 2.5,
        dashArray: '6, 5',
        fillColor: '#2563eb',
        fillOpacity: 0.22
      }).addTo(drawingLayerGroup);
      el.drawingBannerText.textContent = `Радиус: ${formatDistance(radius)} — кликните для фиксации`;
    }
  });

  map.on('moveend', () => {
    const c = map.getCenter();
    const z = map.getZoom();
    el.openInGoogleMaps.href = `https://www.google.com/maps/@${c.lat.toFixed(5)},${c.lng.toFixed(5)},${z}z`;
  });

  // Кнопки на баннере рисования
  el.btnFinishShape.addEventListener('click', () => {
    if (movingPlaceId) confirmMovingMarker();
    else finishMultiPointDrawing();
  });
  el.btnUndoVertex.addEventListener('click', () => {
    if (drawState.points.length === 0) return;
    drawState.points.pop();
    const lastMarker = drawState.vertexMarkers.pop();
    if (lastMarker) drawingLayerGroup.removeLayer(lastMarker);
    updateTempMultiShape(null);
    el.btnUndoVertex.classList.toggle('hidden', drawState.points.length === 0);
    const minPts = activeTool === 'polygon' ? 3 : 2;
    el.btnFinishShape.classList.toggle('hidden', drawState.points.length < minPts);
  });
  el.btnCancelDrawing.addEventListener('click', () => {
    if (movingPlaceId) cancelMovingMarker();
    else setActiveTool('pan');
  });

  // Панель инструментов
  document.querySelectorAll('.tool-btn').forEach((btn) => {
    btn.addEventListener('click', () => setActiveTool(btn.dataset.tool));
  });

  // ==================== КОНТЕКСТНОЕ МЕНЮ ПРАВОЙ КНОПКИ ====================
  map.on('contextmenu', (e) => {
    contextLatLng = e.latlng;
    const { clientX, clientY } = e.originalEvent;
    const menuWidth = 230;
    const menuHeight = 190;
    const left = Math.min(clientX, window.innerWidth - menuWidth - 10);
    const top = Math.min(clientY, window.innerHeight - menuHeight - 10);
    el.contextMenu.style.left = `${left}px`;
    el.contextMenu.style.top = `${top}px`;
    el.contextMenu.classList.remove('hidden');
  });

  function hideContextMenu() {
    el.contextMenu.classList.add('hidden');
  }

  document.addEventListener('click', (e) => {
    if (!e.target.closest('#mapContextMenu')) hideContextMenu();
    if (!e.target.closest('#geoSearchForm')) el.geoSearchResults.classList.add('hidden');
  });

  el.contextMenu.addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-ctx]');
    if (!btn || !contextLatLng) return;
    const action = btn.dataset.ctx;
    hideContextMenu();

    if (action === 'add-point') {
      openCreateModal({
        type: 'marker',
        latlng: { lat: contextLatLng.lat, lng: contextLatLng.lng }
      });
    } else if (action === 'start-polygon') {
      setActiveTool('polygon');
      handleMapDrawClick(contextLatLng);
    } else if (action === 'start-circle') {
      setActiveTool('circle');
      handleMapDrawClick(contextLatLng);
    } else if (action === 'copy-coords') {
      const txt = `${contextLatLng.lat.toFixed(6)}, ${contextLatLng.lng.toFixed(6)}`;
      try {
        await navigator.clipboard.writeText(txt);
        showToast(`Координаты скопированы: ${txt}`);
      } catch {
        showToast(txt);
      }
    } else if (action === 'open-gmaps') {
      window.open(
        `https://www.google.com/maps?q=${contextLatLng.lat.toFixed(6)},${contextLatLng.lng.toFixed(6)}`,
        '_blank',
        'noopener'
      );
    }
  });

  // ==================== МОДАЛЬНОЕ ОКНО СОЗДАНИЯ / РЕДАКТИРОВАНИЯ ====================
  function openCreateModal(geometry, suggestedName = '') {
    modalDraft = {
      editingId: null,
      geometry,
      color: '#2563eb',
      photos: []
    };

    el.modalGeometryBadge.textContent = getShapeTypeLabel(geometry.type);
    el.modalTitle.textContent =
      geometry.type === 'marker' ? 'Новая точка на карте' : 'Новое выделенное место';
    el.placeName.value = suggestedName;
    el.placeCategory.value = geometry.type === 'marker' ? '📍' : '🏗️';
    el.placeDescription.value = '';
    el.placeFillOpacity.value = 25;
    el.fillOpacityLabel.textContent = '25%';
    el.fillOpacityGroup.classList.toggle(
      'hidden',
      !(geometry.type === 'polygon' || geometry.type === 'rectangle' || geometry.type === 'circle')
    );

    setActiveSwatch('#2563eb');
    renderModalPhotos();
    el.modalMetaInfo.textContent = getPlaceMetricsText({ ...geometry });
    el.btnDeleteInModal.classList.add('hidden');
    el.modalOverlay.classList.remove('hidden');
    setTimeout(() => el.placeName.focus(), 60);
  }

  function openEditModal(place) {
    const geometry = { type: place.type };
    if (place.latlng) geometry.latlng = { ...place.latlng };
    if (place.latlngs) geometry.latlngs = place.latlngs.map((pt) => ({ ...pt }));
    if (place.center) geometry.center = { ...place.center };
    if (place.radius) geometry.radius = place.radius;

    modalDraft = {
      editingId: place.id,
      geometry,
      color: place.color || '#2563eb',
      photos: (place.photos || []).map((ph) => ({ ...ph }))
    };

    el.modalGeometryBadge.textContent = getShapeTypeLabel(place.type);
    el.modalTitle.textContent = 'Редактировать место';
    el.placeName.value = place.name || '';
    el.placeCategory.value = place.category || '📍';
    el.placeDescription.value = place.description || '';

    const opPct = Math.round((place.fillOpacity ?? 0.25) * 100);
    el.placeFillOpacity.value = opPct;
    el.fillOpacityLabel.textContent = `${opPct}%`;
    el.fillOpacityGroup.classList.toggle(
      'hidden',
      !(place.type === 'polygon' || place.type === 'rectangle' || place.type === 'circle')
    );

    setActiveSwatch(modalDraft.color);
    renderModalPhotos();
    el.modalMetaInfo.textContent = getPlaceMetricsText(place);
    el.btnDeleteInModal.classList.remove('hidden');
    el.modalOverlay.classList.remove('hidden');
  }

  function closeModal() {
    el.modalOverlay.classList.add('hidden');
    el.photoUrlInput.value = '';
  }

  function setActiveSwatch(color) {
    modalDraft.color = color;
    el.colorPalette.querySelectorAll('.color-swatch').forEach((sw) => {
      sw.classList.toggle('active', sw.dataset.color === color);
    });
  }

  el.colorPalette.addEventListener('click', (e) => {
    const sw = e.target.closest('.color-swatch');
    if (sw) setActiveSwatch(sw.dataset.color);
  });

  el.placeFillOpacity.addEventListener('input', () => {
    el.fillOpacityLabel.textContent = `${el.placeFillOpacity.value}%`;
  });

  // Работа с фотографиями в модалке
  function renderModalPhotos() {
    if (modalDraft.photos.length === 0) {
      el.modalPhotosGrid.innerHTML = '';
      return;
    }
    el.modalPhotosGrid.innerHTML = modalDraft.photos
      .map(
        (ph, idx) => `
        <div class="modal-photo-item" data-photo-idx="${idx}">
          <img src="${escapeHtml(ph.src)}" alt="" />
          <button type="button" class="remove-photo-btn" data-remove-photo="${idx}" title="Удалить фото">&times;</button>
          <input type="text" data-caption-photo="${idx}" value="${escapeHtml(ph.caption || '')}" placeholder="Подпись к фото..." />
        </div>
      `
      )
      .join('');
  }

  el.modalPhotosGrid.addEventListener('click', (e) => {
    const rm = e.target.closest('[data-remove-photo]');
    if (rm) {
      const idx = Number(rm.dataset.removePhoto);
      modalDraft.photos.splice(idx, 1);
      renderModalPhotos();
    }
  });

  el.modalPhotosGrid.addEventListener('input', (e) => {
    const capInput = e.target.closest('[data-caption-photo]');
    if (capInput) {
      const idx = Number(capInput.dataset.captionPhoto);
      if (modalDraft.photos[idx]) {
        modalDraft.photos[idx].caption = capInput.value;
      }
    }
  });

  async function handleImageFiles(fileList) {
    const files = Array.from(fileList || []).filter((f) => f.type && f.type.startsWith('image/'));
    if (files.length === 0) return;
    for (const file of files) {
      try {
        const compressed = await window.NikopolDB.compressImageFile(file);
        modalDraft.photos.push(compressed);
      } catch (err) {
        showToast(err.message || 'Ошибка при обработке изображения');
      }
    }
    renderModalPhotos();
    showToast(`Добавлено фото: ${files.length}`);
  }

  el.photoDropzone.addEventListener('click', () => el.photoFileInput.click());
  el.photoFileInput.addEventListener('change', (e) => {
    handleImageFiles(e.target.files);
    el.photoFileInput.value = '';
  });

  el.photoDropzone.addEventListener('dragover', (e) => {
    e.preventDefault();
    el.photoDropzone.classList.add('dragover');
  });
  el.photoDropzone.addEventListener('dragleave', () => {
    el.photoDropzone.classList.remove('dragover');
  });
  el.photoDropzone.addEventListener('drop', (e) => {
    e.preventDefault();
    el.photoDropzone.classList.remove('dragover');
    if (e.dataTransfer && e.dataTransfer.files) {
      handleImageFiles(e.dataTransfer.files);
    }
  });

  // Вставка скриншота / картинки из буфера (Ctrl+V) прямо в открытой модалке!
  document.addEventListener('paste', (e) => {
    if (el.modalOverlay.classList.contains('hidden')) return;
    const items = e.clipboardData && e.clipboardData.items;
    if (!items) return;
    const imgFiles = [];
    for (const item of items) {
      if (item.type && item.type.startsWith('image/')) {
        const blob = item.getAsFile();
        if (blob) imgFiles.push(blob);
      }
    }
    if (imgFiles.length > 0) {
      handleImageFiles(imgFiles);
    }
  });

  el.btnAddPhotoUrl.addEventListener('click', () => {
    const url = el.photoUrlInput.value.trim();
    if (!url) return;
    if (!/^https?:\/\/.+/i.test(url) && !url.startsWith('data:image/')) {
      showToast('Введите корректную ссылку https://...');
      return;
    }
    modalDraft.photos.push({
      id: 'ph_' + Date.now(),
      src: url,
      caption: ''
    });
    el.photoUrlInput.value = '';
    renderModalPhotos();
  });

  // Сохранение формы места
  el.placeForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const name = el.placeName.value.trim();
    if (!name) {
      el.placeName.focus();
      return;
    }

    const isEditing = Boolean(modalDraft.editingId);
    const existing = isEditing ? places.find((p) => p.id === modalDraft.editingId) : null;

    const placeObj = {
      id: existing ? existing.id : 'pl_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
      ...modalDraft.geometry,
      name,
      category: el.placeCategory.value,
      color: modalDraft.color,
      fillOpacity: Number(el.placeFillOpacity.value) / 100,
      description: el.placeDescription.value.trim(),
      photos: modalDraft.photos,
      createdAt: existing ? existing.createdAt : Date.now(),
      updatedAt: Date.now()
    };

    await window.NikopolDB.savePlace(placeObj);

    if (existing) {
      const idx = places.findIndex((p) => p.id === existing.id);
      if (idx >= 0) places[idx] = placeObj;
    } else {
      places.unshift(placeObj);
    }

    selectedPlaceId = placeObj.id;
    renderPlaceOnMap(placeObj);
    renderSidebarList();
    closeModal();

    const layer = leafletLayersById.get(placeObj.id);
    if (layer) layer.openPopup();
    showToast(isEditing ? 'Изменения сохранены' : 'Место добавлено на карту');
    scheduleAutoPublish();
  });

  el.btnCloseModal.addEventListener('click', closeModal);
  el.btnCancelModal.addEventListener('click', closeModal);
  el.btnDeleteInModal.addEventListener('click', () => {
    if (!modalDraft.editingId) return;
    if (confirm('Удалить это место с карты?')) {
      const id = modalDraft.editingId;
      closeModal();
      removePlaceById(id);
    }
  });

  // ==================== ПРОСМОТРЩИК ФОТО (LIGHTBOX) ====================
  function openLightbox(photos, index, placeTitle) {
    if (!photos || photos.length === 0) return;
    lightboxState = {
      photos,
      index: Math.max(0, Math.min(index, photos.length - 1)),
      placeTitle: placeTitle || ''
    };
    updateLightboxView();
    el.lightboxOverlay.classList.remove('hidden');
  }

  function updateLightboxView() {
    const { photos, index, placeTitle } = lightboxState;
    const item = photos[index];
    if (!item) return;
    el.lightboxImg.src = item.src;
    el.lightboxPlaceTitle.textContent = placeTitle;
    el.lightboxCaption.textContent = item.caption || '';
    el.lightboxCounter.textContent = photos.length > 1 ? `Фото ${index + 1} из ${photos.length}` : '';
    el.btnPrevPhoto.classList.toggle('hidden', photos.length <= 1);
    el.btnNextPhoto.classList.toggle('hidden', photos.length <= 1);
  }

  function closeLightbox() {
    el.lightboxOverlay.classList.add('hidden');
    el.lightboxImg.src = '';
  }

  el.btnCloseLightbox.addEventListener('click', closeLightbox);
  el.lightboxOverlay.addEventListener('click', (e) => {
    if (e.target === el.lightboxOverlay) closeLightbox();
  });
  el.btnPrevPhoto.addEventListener('click', () => {
    const len = lightboxState.photos.length;
    if (len <= 1) return;
    lightboxState.index = (lightboxState.index - 1 + len) % len;
    updateLightboxView();
  });
  el.btnNextPhoto.addEventListener('click', () => {
    const len = lightboxState.photos.length;
    if (len <= 1) return;
    lightboxState.index = (lightboxState.index + 1) % len;
    updateLightboxView();
  });

  // ==================== ДОКУМЕНТАЦИЯ И УСЛОВНЫЕ ОБОЗНАЧЕНИЯ ====================
  function openDocsModal() {
    el.docsModalOverlay.classList.remove('hidden');
  }

  function closeDocsModal() {
    el.docsModalOverlay.classList.add('hidden');
  }

  if (el.btnOpenDocsSidebar) el.btnOpenDocsSidebar.addEventListener('click', openDocsModal);
  if (el.btnOpenDocsToolbar) el.btnOpenDocsToolbar.addEventListener('click', openDocsModal);
  if (el.btnOpenDocsInModal) el.btnOpenDocsInModal.addEventListener('click', openDocsModal);
  if (el.btnCloseDocsModal) el.btnCloseDocsModal.addEventListener('click', closeDocsModal);
  if (el.btnCloseDocsFooter) el.btnCloseDocsFooter.addEventListener('click', closeDocsModal);
  if (el.docsModalOverlay) {
    el.docsModalOverlay.addEventListener('click', (e) => {
      if (e.target === el.docsModalOverlay) closeDocsModal();
    });
  }

  // Горячие клавиши
  document.addEventListener('keydown', (e) => {
    if (!el.lightboxOverlay.classList.contains('hidden')) {
      if (e.key === 'Escape') closeLightbox();
      else if (e.key === 'ArrowLeft') el.btnPrevPhoto.click();
      else if (e.key === 'ArrowRight') el.btnNextPhoto.click();
      return;
    }

    if (el.docsModalOverlay && !el.docsModalOverlay.classList.contains('hidden')) {
      if (e.key === 'Escape') closeDocsModal();
      return;
    }

    if (!el.modalOverlay.classList.contains('hidden')) {
      if (e.key === 'Escape') closeModal();
      return;
    }

    const activeTag = document.activeElement && document.activeElement.tagName;
    if (activeTag === 'INPUT' || activeTag === 'TEXTAREA' || activeTag === 'SELECT') return;

    if (e.key === 'Escape') {
      if (movingPlaceId) cancelMovingMarker();
      else setActiveTool('pan');
    } else if (e.key === 'Enter' && movingPlaceId) {
      confirmMovingMarker();
    } else if (e.key === 'Enter' && (activeTool === 'polygon' || activeTool === 'polyline')) {
      finishMultiPointDrawing();
    } else if (e.key === '1') setActiveTool('marker');
    else if (e.key === '2') setActiveTool('polygon');
    else if (e.key === '3') setActiveTool('rectangle');
    else if (e.key === '4') setActiveTool('circle');
    else if (e.key === '5') setActiveTool('polyline');
  });

  // ==================== ПОИСК УЛИЦ, МЕСТ И КООРДИНАТ ====================
  function tryParseCoordsOrGoogleUrl(raw) {
    // Ссылка Google Maps вида @47.5712,34.3964 или ?q=47.5712,34.3964
    const atMatch = raw.match(/@(-?\d+\.\d+),\s*(-?\d+\.\d+)/);
    if (atMatch) return { lat: parseFloat(atMatch[1]), lng: parseFloat(atMatch[2]) };

    const plainMatch = raw.trim().match(/^(-?\d{1,2}\.\d+)\s*[,;\s]\s*(-?\d{1,3}\.\d+)$/);
    if (plainMatch) return { lat: parseFloat(plainMatch[1]), lng: parseFloat(plainMatch[2]) };

    return null;
  }

  el.geoSearchInput.addEventListener('input', () => {
    el.btnClearGeoSearch.classList.toggle('hidden', !el.geoSearchInput.value);
  });

  el.btnClearGeoSearch.addEventListener('click', () => {
    el.geoSearchInput.value = '';
    el.btnClearGeoSearch.classList.add('hidden');
    el.geoSearchResults.classList.add('hidden');
    if (searchResultMarker) {
      map.removeLayer(searchResultMarker);
      searchResultMarker = null;
    }
  });

  el.geoSearchForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const query = el.geoSearchInput.value.trim();
    if (!query) return;

    const parsed = tryParseCoordsOrGoogleUrl(query);
    if (parsed && !isNaN(parsed.lat) && !isNaN(parsed.lng)) {
      jumpToFoundLocation(parsed.lat, parsed.lng, `Координаты: ${parsed.lat.toFixed(5)}, ${parsed.lng.toFixed(5)}`);
      el.geoSearchResults.classList.add('hidden');
      return;
    }

    el.geoSearchResults.innerHTML = `<div class="geo-result-item"><span>Поиск «${escapeHtml(query)}» по Украине...</span></div>`;
    el.geoSearchResults.classList.remove('hidden');

    try {
      // Ищем по всей Украине с мягким приоритетом текущей видимой области карты
      const b = map.getBounds();
      const viewbox = `${b.getWest().toFixed(4)},${b.getNorth().toFixed(4)},${b.getEast().toFixed(4)},${b.getSouth().toFixed(4)}`;
      const uaUrl = `https://nominatim.openstreetmap.org/search?format=jsonv2&accept-language=ru,uk&countrycodes=ua&limit=8&viewbox=${viewbox}&q=${encodeURIComponent(query)}`;
      let res = await fetch(uaUrl);
      let data = await res.json();

      if (!Array.isArray(data) || data.length === 0) {
        const fallbackUrl = `https://nominatim.openstreetmap.org/search?format=jsonv2&accept-language=ru,uk&limit=8&q=${encodeURIComponent(query)}`;
        res = await fetch(fallbackUrl);
        data = await res.json();
      }

      if (!Array.isArray(data) || data.length === 0) {
        el.geoSearchResults.innerHTML = `<div class="geo-result-item"><span>Ничего не найдено. Попробуйте уточнить название города или улицы.</span></div>`;
        return;
      }

      el.geoSearchResults.innerHTML = data
        .map((item) => {
          const parts = (item.display_name || '').split(',');
          const title = parts[0] || query;
          const sub = parts.slice(1, 4).join(',').trim();
          const bbox = Array.isArray(item.boundingbox) ? item.boundingbox.join(',') : '';
          return `
            <button type="button" class="geo-result-item" data-lat="${item.lat}" data-lng="${item.lon}" data-bbox="${escapeHtml(bbox)}" data-title="${escapeHtml(title)}">
              <strong>${escapeHtml(title)}</strong>
              <span>${escapeHtml(sub)}</span>
            </button>
          `;
        })
        .join('');
    } catch {
      el.geoSearchResults.innerHTML = `<div class="geo-result-item"><span>Не удалось выполнить онлайн-поиск адреса.</span></div>`;
    }
  });

  el.geoSearchResults.addEventListener('click', (e) => {
    const btn = e.target.closest('.geo-result-item[data-lat]');
    if (!btn) return;
    const lat = parseFloat(btn.dataset.lat);
    const lng = parseFloat(btn.dataset.lng);
    const title = btn.dataset.title || 'Найденное место';
    const bboxRaw = btn.dataset.bbox ? btn.dataset.bbox.split(',').map(Number) : null;
    el.geoSearchResults.classList.add('hidden');
    jumpToFoundLocation(lat, lng, title, bboxRaw);
  });

  function jumpToFoundLocation(lat, lng, label, bbox = null) {
    if (searchResultMarker) map.removeLayer(searchResultMarker);
    if (bbox && bbox.length === 4 && bbox.every((n) => !isNaN(n))) {
      const bounds = L.latLngBounds([bbox[0], bbox[2]], [bbox[1], bbox[3]]);
      const span = Math.max(Math.abs(bbox[1] - bbox[0]), Math.abs(bbox[3] - bbox[2]));
      if (span > 0.008) {
        map.flyToBounds(bounds, { padding: [40, 40], maxZoom: 16, duration: 0.7 });
      } else {
        map.flyTo([lat, lng], 17, { duration: 0.65 });
      }
    } else {
      map.flyTo([lat, lng], 17, { duration: 0.65 });
    }
    searchResultMarker = L.marker([lat, lng])
      .addTo(map)
      .bindPopup(
        `<div style="padding:10px 12px;font-size:13px;">
          <strong style="display:block;margin-bottom:6px;">${escapeHtml(label)}</strong>
          <button type="button" id="btnPromoteSearchPin" class="popup-btn primary" style="width:100%;">+ Сохранить как мою точку</button>
        </div>`
      )
      .openPopup();

    setTimeout(() => {
      const promoteBtn = document.getElementById('btnPromoteSearchPin');
      if (promoteBtn) {
        promoteBtn.onclick = () => {
          if (searchResultMarker) {
            map.removeLayer(searchResultMarker);
            searchResultMarker = null;
          }
          openCreateModal({ type: 'marker', latlng: { lat, lng } }, label);
        };
      }
    }, 80);
  }

  // Быстрые чипы районов Никополя
  document.querySelectorAll('.chip-btn').forEach((chip) => {
    chip.addEventListener('click', () => {
      const lat = parseFloat(chip.dataset.lat);
      const lng = parseFloat(chip.dataset.lng);
      const zoom = parseInt(chip.dataset.zoom || '15', 10);
      map.flyTo([lat, lng], zoom, { duration: 0.6 });
    });
  });

  // ==================== НАСТРОЙКИ, ФИЛЬТРЫ, ЭКСПОРТ И ИМПОРТ ====================
  document.querySelectorAll('.layer-btn').forEach((btn) => {
    btn.addEventListener('click', () => setBaseLayer(btn.dataset.layer));
  });

  el.btnToggleSidebar.addEventListener('click', () => {
    el.sidebar.classList.toggle('collapsed');
    setTimeout(() => map.invalidateSize(), 260);
  });

  el.btnToggleTheme.addEventListener('click', () => {
    uiSettings.darkUi = !uiSettings.darkUi;
    applyUiSettings();
    saveUiSettings();
  });

  el.chkShowLabels.addEventListener('change', () => {
    uiSettings.showLabels = el.chkShowLabels.checked;
    applyUiSettings();
    saveUiSettings();
  });

  el.chkPhotoPins.addEventListener('change', () => {
    uiSettings.photoPins = el.chkPhotoPins.checked;
    saveUiSettings();
    rebuildAllMapLayers();
  });

  el.placeFilterInput.addEventListener('input', () => {
    searchFilterQuery = el.placeFilterInput.value;
    renderSidebarList();
  });

  document.querySelectorAll('.filter-tab').forEach((tab) => {
    tab.addEventListener('click', () => {
      activeFilter = tab.dataset.filter;
      document.querySelectorAll('.filter-tab').forEach((t) => t.classList.toggle('active', t === tab));
      renderSidebarList();
    });
  });

  function downloadFile(filename, content, mime = 'application/json') {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  el.btnExportJson.addEventListener('click', () => {
    const payload = {
      app: 'nikopol-interactive-map',
      version: 1,
      exportedAt: new Date().toISOString(),
      places
    };
    const dateStr = new Date().toISOString().slice(0, 10);
    downloadFile(`nikopol-map-${dateStr}.json`, JSON.stringify(payload, null, 2));
    showToast('Карта со всеми фото сохранена в файл .json');
  });

  el.btnExportGeoJson.addEventListener('click', () => {
    const geo = window.NikopolDB.placesToGeoJSON(places);
    const dateStr = new Date().toISOString().slice(0, 10);
    downloadFile(`nikopol-map-${dateStr}.geojson`, JSON.stringify(geo, null, 2), 'application/geo+json');
    showToast('Экспортирован файл GeoJSON');
  });

  el.inputImportFile.addEventListener('change', async (e) => {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      let incoming = [];
      if (Array.isArray(parsed.places)) {
        incoming = parsed.places;
      } else if (Array.isArray(parsed)) {
        incoming = parsed;
      } else if (parsed.type === 'FeatureCollection') {
        incoming = window.NikopolDB.geoJSONToPlaces(parsed);
      }

      if (incoming.length === 0) {
        showToast('В выбранном файле не найдено объектов карты');
        return;
      }

      const byId = new Map(places.map((p) => [p.id, p]));
      const importedIds = [];
      for (const item of incoming) {
        if (item && item.id && item.type) {
          item.updatedAt = Date.now();
          byId.set(item.id, item);
          importedIds.push(item.id);
        }
      }
      unmarkDeleted(importedIds);
      places = Array.from(byId.values()).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
      await window.NikopolDB.saveManyPlaces(places);
      rebuildAllMapLayers();
      renderSidebarList();
      showToast(`Загружено объектов: ${incoming.length}`);
      scheduleAutoPublish();
    } catch {
      showToast('Не удалось прочитать JSON-файл');
    } finally {
      el.inputImportFile.value = '';
    }
  });

  el.btnClearAll.addEventListener('click', async () => {
    if (places.length === 0) return;
    if (!confirm(`Удалить все объекты (${places.length}) с карты Никополя?`)) return;
    markDeleted(places.map((p) => p.id));
    await window.NikopolDB.clearAllPlaces();
    places = [];
    selectedPlaceId = null;
    rebuildAllMapLayers();
    renderSidebarList();
    showToast('Карта очищена');
    scheduleAutoPublish();
  });

  // ==================== НАСТРОЙКИ UI И СТАРТОВЫЕ ПРИМЕРЫ ====================
  function loadUiSettings() {
    try {
      const raw = localStorage.getItem(UI_SETTINGS_KEY);
      if (raw) {
        uiSettings = { ...uiSettings, ...JSON.parse(raw) };
      }
    } catch {}
  }

  function saveUiSettings() {
    try {
      localStorage.setItem(UI_SETTINGS_KEY, JSON.stringify(uiSettings));
    } catch {}
  }

  function applyUiSettings() {
    document.body.classList.toggle('dark-ui', Boolean(uiSettings.darkUi));
    document.body.classList.toggle('labels-hidden', !uiSettings.showLabels);
    el.iconSun.classList.toggle('hidden', !uiSettings.darkUi);
    el.iconMoon.classList.toggle('hidden', Boolean(uiSettings.darkUi));
    el.chkShowLabels.checked = Boolean(uiSettings.showLabels);
    el.chkPhotoPins.checked = Boolean(uiSettings.photoPins);
  }

  function getStarterPlaces() {
    const now = Date.now();
    return [
      {
        id: 'demo_nikopol_center',
        type: 'marker',
        latlng: { lat: 47.56835, lng: 34.39635 },
        name: 'Центр Никополя (пр. Трубников)',
        category: '🏛️',
        color: '#2563eb',
        fillOpacity: 0.25,
        description: 'Пример точки на карте. Нажмите «Изменить / Фото», чтобы прикрепить свои фотографии или перетащите маркер мышью.',
        photos: [],
        createdAt: now - 1000
      },
      {
        id: 'demo_victory_park',
        type: 'polygon',
        latlngs: [
          { lat: 47.5739, lng: 34.3878 },
          { lat: 47.5754, lng: 34.3948 },
          { lat: 47.5712, lng: 34.3967 },
          { lat: 47.5698, lng: 34.3901 }
        ],
        name: 'Парк Победы (пример выделенной зоны)',
        category: '🌳',
        color: '#16a34a',
        fillOpacity: 0.25,
        description: 'Пример выделения территории многоугольником с автоматическим расчётом площади. Вы можете изменить цвет, прозрачность, добавить описание и фото.',
        photos: [],
        createdAt: now - 2000
      },
      {
        id: 'demo_embankment',
        type: 'marker',
        latlng: { lat: 47.5518, lng: 34.3915 },
        name: 'Набережная Никополя',
        category: '📷',
        color: '#0891b2',
        fillOpacity: 0.25,
        description: 'Видовая точка у береговой линии. Сюда удобно добавлять видовые фотографии (через файл, перетаскивание или Ctrl+V).',
        photos: [],
        createdAt: now - 3000
      }
    ];
  }

  // ==================== ОБЩАЯ КАРТА ДЛЯ ВСЕХ (GitHub) ====================
  const GH_OWNER = '5skk';
  const GH_REPO = 'nikopol-map';
  const GH_BRANCH = 'main';
  const GH_DATA_PATH = 'data/places.json';
  const GH_TOKEN_KEY = 'nikopol_map_gh_token_v1';
  const TOMBSTONES_KEY = 'nikopol_map_tombstones_v2';
  const VERSION_KEY = 'nikopol_map_last_seen_version_v2';

  const DIR_API_URL = `https://api.github.com/repos/${GH_OWNER}/${GH_REPO}/contents/data`;
  const FILE_API_URL = `https://api.github.com/repos/${GH_OWNER}/${GH_REPO}/contents/${GH_DATA_PATH}`;
  const BLOB_API_BASE = `https://api.github.com/repos/${GH_OWNER}/${GH_REPO}/git/blobs`;
  const RAW_GH_URL = `https://raw.githubusercontent.com/${GH_OWNER}/${GH_REPO}/${GH_BRANCH}/${GH_DATA_PATH}`;

  const elPublishBtn = document.getElementById('btnPublish');
  const elPublishStatus = document.getElementById('publishStatus');

  // Удаляем устаревший ключ старой версии, из-за которого при задержке GitHub Pages пропадали метки
  try {
    localStorage.removeItem('nikopol_map_last_published_ids_v1');
  } catch {}

  let lastLoadedSha = null;
  let lastDirEtag = null;
  let publishTimer = null;
  let isPublishing = false;

  function getLocalTombstones() {
    try {
      const parsed = JSON.parse(localStorage.getItem(TOMBSTONES_KEY) || '{}');
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
    } catch {
      return {};
    }
  }

  function saveLocalTombstones(mapObj) {
    try {
      localStorage.setItem(TOMBSTONES_KEY, JSON.stringify(mapObj));
    } catch {}
  }

  function markDeleted(ids) {
    const mapObj = getLocalTombstones();
    const now = Date.now();
    ids.forEach((id) => {
      if (id) mapObj[id] = now;
    });
    saveLocalTombstones(mapObj);
  }

  function unmarkDeleted(ids) {
    const mapObj = getLocalTombstones();
    ids.forEach((id) => delete mapObj[id]);
    saveLocalTombstones(mapObj);
  }

  function mergeTombstones(a, b) {
    const out = { ...(a || {}) };
    for (const [id, ts] of Object.entries(b || {})) {
      const num = Number(ts) || 1;
      if (!out[id] || num > out[id]) out[id] = num;
    }
    return out;
  }

  function isPlaceDeleted(place, tombstones) {
    if (!place || !place.id) return true;
    const delTs = tombstones[place.id];
    if (!delTs) return false;
    const placeTs = place.updatedAt || place.createdAt || 0;
    return delTs >= placeTs;
  }

  function getLastSeenVersion() {
    return Number(localStorage.getItem(VERSION_KEY) || 0);
  }

  function setLastSeenVersion(v) {
    if (!v) return;
    try {
      localStorage.setItem(VERSION_KEY, String(v));
    } catch {}
  }

  function normalizeRemote(data) {
    if (Array.isArray(data)) {
      return { version: 0, places: data, deleted: {} };
    }
    const deleted = {};
    const rawDel = data && data.deleted;
    if (Array.isArray(rawDel)) {
      for (const id of rawDel) if (id) deleted[id] = 1;
    } else if (rawDel && typeof rawDel === 'object') {
      for (const [id, ts] of Object.entries(rawDel)) {
        if (id) deleted[id] = Number(ts) || 1;
      }
    }
    return {
      version: Number(data && data.version) || 0,
      places: (data && Array.isArray(data.places) && data.places) || [],
      deleted
    };
  }

  function buildAuthHeaders(token) {
    const h = { 'X-GitHub-Api-Version': '2022-11-28' };
    if (token) h.Authorization = `Bearer ${token}`;
    return h;
  }

  /**
   * Читает актуальный SHA и содержимое data/places.json напрямую из GitHub API (без задержки GitHub Pages).
   * Работает для файлов любого размера (до 100 МБ через Git Blobs API) и не качает файл повторно, если SHA не менялся.
   */
  async function fetchRemoteViaApi(token, skipIfUnchangedSha = false) {
    const dirHeaders = {
      ...buildAuthHeaders(token),
      Accept: 'application/vnd.github+json'
    };
    if (!token && lastDirEtag && skipIfUnchangedSha) {
      dirHeaders['If-None-Match'] = lastDirEtag;
    }

    const dirUrl = token
      ? `${DIR_API_URL}?ref=${GH_BRANCH}&t=${Date.now()}`
      : `${DIR_API_URL}?ref=${GH_BRANCH}`;
    const dirRes = await fetch(dirUrl, {
      headers: dirHeaders,
      cache: token ? 'no-store' : 'default'
    });

    if (dirRes.status === 304) {
      return { sha: lastLoadedSha, unchanged: true, remote: null };
    }
    if (dirRes.status === 401) throw new Error('auth:401');
    if (dirRes.status === 404) {
      return { sha: null, unchanged: false, remote: { version: 0, places: [], deleted: {} } };
    }
    if (!dirRes.ok) {
      throw new Error(`api:${dirRes.status}`);
    }

    const etag = dirRes.headers.get('etag');
    if (etag) lastDirEtag = etag;

    const list = await dirRes.json();
    const entry = Array.isArray(list) ? list.find((f) => f && f.name === 'places.json') : null;
    if (!entry || !entry.sha) {
      return { sha: null, unchanged: false, remote: { version: 0, places: [], deleted: {} } };
    }

    if (skipIfUnchangedSha && lastLoadedSha && entry.sha === lastLoadedSha) {
      return { sha: entry.sha, unchanged: true, remote: null };
    }

    // Скачиваем точный блоб по SHA (мгновенно, без кэша и без лимита 1 МБ)
    let rawRes = await fetch(`${BLOB_API_BASE}/${entry.sha}`, {
      headers: {
        ...buildAuthHeaders(token),
        Accept: 'application/vnd.github.raw+json'
      }
    });

    if (!rawRes.ok) {
      rawRes = await fetch(`${FILE_API_URL}?ref=${GH_BRANCH}&t=${Date.now()}`, {
        headers: {
          ...buildAuthHeaders(token),
          Accept: 'application/vnd.github.raw+json'
        },
        cache: 'no-store'
      });
    }
    if (!rawRes.ok) {
      throw new Error(`blob:${rawRes.status}`);
    }

    const data = await rawRes.json();
    return {
      sha: entry.sha,
      unchanged: false,
      remote: normalizeRemote(data)
    };
  }

  /**
   * Получает общую карту для любого посетителя (с токеном или без).
   */
  async function fetchPublished(skipIfUnchangedSha = false) {
    const token = localStorage.getItem(GH_TOKEN_KEY);
    if (token) {
      try {
        return await fetchRemoteViaApi(token, skipIfUnchangedSha);
      } catch (err) {
        if (!String(err.message).startsWith('auth:')) {
          // Попробуем без токена или через резервный источник
        }
      }
    }

    try {
      return await fetchRemoteViaApi(null, skipIfUnchangedSha);
    } catch {}

    try {
      const r = await fetch(`${RAW_GH_URL}?t=${Date.now()}`, { cache: 'no-store' });
      if (r.ok) {
        return { sha: null, unchanged: false, remote: normalizeRemote(await r.json()) };
      }
    } catch {}

    try {
      const r = await fetch(`${GH_DATA_PATH}?t=${Date.now()}`, { cache: 'no-store' });
      if (r.ok) {
        return { sha: null, unchanged: false, remote: normalizeRemote(await r.json()) };
      }
    } catch {}

    return null;
  }

  /**
   * Неразрушающее слияние своих и общих меток:
   * — ни одна метка никогда не удаляется из-за устаревшего кэша;
   * — удаляются только объекты с явной меткой удаления (deleted);
   * — при редактировании одной и той же метки побеждает более свежая (updatedAt).
   */
  function mergePlaces(localList, remotePlaces, tombstones) {
    const byId = new Map();
    for (const p of localList) {
      if (p && p.id && p.type && !isPlaceDeleted(p, tombstones)) {
        byId.set(p.id, p);
      }
    }
    for (const pub of remotePlaces) {
      if (!pub || !pub.id || !pub.type || isPlaceDeleted(pub, tombstones)) continue;
      const loc = byId.get(pub.id);
      const pubTime = pub.updatedAt || pub.createdAt || 0;
      const locTime = loc ? loc.updatedAt || loc.createdAt || 0 : -1;
      if (!loc || pubTime > locTime) {
        byId.set(pub.id, pub);
      }
    }
    return Array.from(byId.values()).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
  }

  function utf8ToBase64(str) {
    const bytes = new TextEncoder().encode(str);
    let binary = '';
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
      binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
    }
    return btoa(binary);
  }

  function setPublishStatus(text) {
    elPublishStatus.textContent = text;
  }

  async function syncWithRemote(remote, sha = null) {
    if (!remote) return false;
    if (sha) lastLoadedSha = sha;

    // Игнорируем заведомо старый кэшированный ответ, если уже видели более новую версию
    if (remote.version && remote.version < getLastSeenVersion()) {
      return false;
    }
    if (remote.version) setLastSeenVersion(remote.version);

    const allTombstones = mergeTombstones(getLocalTombstones(), remote.deleted);
    saveLocalTombstones(allTombstones);

    const toDeleteIds = places.filter((p) => isPlaceDeleted(p, allTombstones)).map((p) => p.id);
    for (const id of toDeleteIds) {
      await window.NikopolDB.deletePlace(id);
    }

    const merged = mergePlaces(places, remote.places, allTombstones);
    const sig = (list) => JSON.stringify(list.map((p) => [p.id, p.updatedAt || p.createdAt, (p.photos || []).length]));
    const changed = sig(places) !== sig(merged);

    places = merged;
    await window.NikopolDB.saveManyPlaces(places);

    if (changed) {
      rebuildAllMapLayers();
      renderSidebarList();
    }
    return changed;
  }

  function hasUnpublishedLocalChanges(remote) {
    if (!remote) return false;
    const remoteById = new Map((remote.places || []).map((p) => [p.id, p]));
    for (const p of places) {
      const rp = remoteById.get(p.id);
      if (!rp) return true;
      if ((p.updatedAt || p.createdAt || 0) > (rp.updatedAt || rp.createdAt || 0)) return true;
    }
    const remoteDel = remote.deleted || {};
    for (const [id, ts] of Object.entries(getLocalTombstones())) {
      if (!remoteDel[id] || ts > remoteDel[id]) {
        if (remoteById.has(id)) return true;
      }
    }
    return false;
  }

  function scheduleAutoPublish() {
    if (!localStorage.getItem(GH_TOKEN_KEY)) {
      setPublishStatus('Метка сохранена у вас. Нажмите «Опубликовать», чтобы её увидели все.');
      return;
    }
    clearTimeout(publishTimer);
    publishTimer = setTimeout(() => publishToEveryone(true), 1200);
  }

  async function publishToEveryone(silent = false) {
    if (isPublishing) {
      clearTimeout(publishTimer);
      publishTimer = setTimeout(() => publishToEveryone(silent), 1500);
      return;
    }
    let token = localStorage.getItem(GH_TOKEN_KEY);
    if (!token) {
      if (silent) return;
      token = prompt(
        'Для публикации нужен GitHub-токен с доступом к репозиторию nikopol-map (Contents: Read and write).\nОн сохранится только в этом браузере, дальше метки будут публиковаться автоматически.'
      );
      if (!token) return;
      token = token.trim();
    }

    isPublishing = true;
    elPublishBtn.disabled = true;
    setPublishStatus('Синхронизация и публикация...');

    try {
      for (let attempt = 0; attempt < 5; attempt++) {
        // 1. Всегда берём самую свежую общую карту напрямую из GitHub API
        const { sha, remote } = await fetchRemoteViaApi(token, false);

        // 2. Объединяем свои метки и чужие метки без потери данных
        const allTombstones = mergeTombstones(getLocalTombstones(), remote.deleted);
        const merged = mergePlaces(places, remote.places, allTombstones);
        const newVersion = Math.max(remote.version || 0, getLastSeenVersion()) + 1;

        const payloadObj = {
          version: newVersion,
          updatedAt: new Date().toISOString(),
          places: merged,
          deleted: allTombstones
        };
        const payload = JSON.stringify(payloadObj, null, 1);
        const sizeMb = new Blob([payload]).size / 1024 / 1024;
        if (sizeMb > 45) {
          throw new Error(`Слишком много фото (${sizeMb.toFixed(1)} МБ). Удалите часть фото: лимит около 45 МБ.`);
        }

        // 3. Записываем объединённый список в репозиторий
        const putRes = await fetch(FILE_API_URL, {
          method: 'PUT',
          headers: {
            ...buildAuthHeaders(token),
            Accept: 'application/vnd.github+json',
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({
            message: `Обновление карты: ${merged.length} объектов`,
            content: utf8ToBase64(payload),
            branch: GH_BRANCH,
            ...(sha ? { sha } : {})
          })
        });

        if (putRes.status === 409 || putRes.status === 422) {
          // Друг опубликовал метку в ту же секунду — перечитываем и объединяем заново
          continue;
        }
        if (putRes.status === 401 || putRes.status === 403 || putRes.status === 404) {
          throw new Error('auth:' + putRes.status);
        }
        if (!putRes.ok) {
          const errText = await putRes.text();
          throw new Error(`GitHub ответил ${putRes.status}: ${errText.slice(0, 160)}`);
        }

        let newSha = null;
        try {
          const putJson = await putRes.json();
          newSha = putJson && putJson.content && putJson.content.sha;
        } catch {}

        localStorage.setItem(GH_TOKEN_KEY, token);
        await syncWithRemote(payloadObj, newSha);
        setPublishStatus(`Синхронизировано: ${places.length} объектов видны всем сразу.`);
        showToast(silent ? 'Сохранено в общую карту' : 'Карта опубликована для всех!');
        return;
      }
      throw new Error('Не удалось опубликовать из-за одновременных правок — нажмите «Опубликовать» ещё раз');
    } catch (err) {
      if (String(err.message).startsWith('auth')) {
        const code = err.message.split(':')[1];
        localStorage.removeItem(GH_TOKEN_KEY);
        if (code === '401') {
          setPublishStatus('Ошибка 401: токен неверный или скопирован не полностью.');
          showToast('Токен неверный (401)');
        } else {
          setPublishStatus(
            `Ошибка ${code}: у токена нет доступа к репозиторию nikopol-map или права Contents: Read and write.`
          );
          showToast(`У токена нет прав на запись (${code})`);
        }
      } else {
        setPublishStatus('Ошибка публикации (ваши метки сохранены локально)');
        showToast(err.message || 'Ошибка публикации');
      }
    } finally {
      isPublishing = false;
      elPublishBtn.disabled = false;
    }
  }

  elPublishBtn.addEventListener('click', () => publishToEveryone(false));

  // Автообновление: проверяем SHA файла и подтягиваем новые метки друга без удаления своих
  async function pollRemote() {
    if (isPublishing || document.hidden) return;
    if (movingPlaceId || draggingMarkerId) return;
    if (!el.modalOverlay.classList.contains('hidden')) return;
    if (activeTool !== 'pan') return;

    const res = await fetchPublished(true);
    if (!res || res.unchanged || !res.remote) return;
    const changed = await syncWithRemote(res.remote, res.sha);
    if (changed) {
      setPublishStatus(`Общая карта обновлена: ${places.length} объектов`);
      showToast('На карте появились обновления');
    }
  }

  async function init() {
    loadUiSettings();
    applyUiSettings();
    setBaseLayer(uiSettings.baseLayer || 'voyager');

    places = await window.NikopolDB.getAllPlaces();
    // Сразу рисуем локальные метки, не дожидаясь сети
    rebuildAllMapLayers();
    renderSidebarList();

    const fetched = await fetchPublished(false);
    if (fetched && fetched.remote) {
      await syncWithRemote(fetched.remote, fetched.sha);
      rebuildAllMapLayers();
      renderSidebarList();

      const hasToken = Boolean(localStorage.getItem(GH_TOKEN_KEY));
      setPublishStatus(
        hasToken
          ? `Общая карта: ${places.length} объектов. Метки синхронизируются автоматически.`
          : `Общая карта: ${places.length} объектов. Обновляется автоматически.`
      );

      // Если до перезагрузки страницы оставались неопубликованные локальные метки — отправим их
      if (hasToken && hasUnpublishedLocalChanges(fetched.remote)) {
        scheduleAutoPublish();
      }
    } else {
      if (places.length === 0 && !localStorage.getItem(SEEDED_FLAG_KEY)) {
        const demos = getStarterPlaces();
        await window.NikopolDB.saveManyPlaces(demos);
        localStorage.setItem(SEEDED_FLAG_KEY, '1');
        places = demos;
        rebuildAllMapLayers();
        renderSidebarList();
      }
      setPublishStatus('Локальный режим (нет связи с общей картой)');
    }

    const pollMs = localStorage.getItem(GH_TOKEN_KEY) ? 12000 : 25000;
    setInterval(pollRemote, pollMs);
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) pollRemote();
    });
  }

  init();
})();

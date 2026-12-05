/**
 * Хранилище данных карты Никополя (IndexedDB с резервным откатом на localStorage)
 * + сжатие загружаемых фотографий и экспорт/импорт JSON & GeoJSON.
 */
(function () {
  const DB_VERSION = 1;
  const STORE_PLACES = 'places';
  const MODE_DB_CONFIG = {
    notes: {
      dbName: 'NikopolInteractiveMapDB',
      fallbackKey: 'nikopol_map_places_backup_v1'
    },
    chushpan: {
      dbName: 'NikopolChushpanMapDB',
      fallbackKey: 'nikopol_chushpan_places_backup_v1'
    }
  };

  let currentMode = 'notes';
  const dbInstances = new Map();

  function setMode(mode) {
    currentMode = MODE_DB_CONFIG[mode] ? mode : 'notes';
  }

  function getMode() {
    return currentMode;
  }

  function getActiveConfig() {
    return MODE_DB_CONFIG[currentMode] || MODE_DB_CONFIG.notes;
  }

  function openDB() {
    const { dbName } = getActiveConfig();
    if (dbInstances.has(dbName)) return Promise.resolve(dbInstances.get(dbName));
    return new Promise((resolve, reject) => {
      if (!window.indexedDB) {
        reject(new Error('IndexedDB not supported'));
        return;
      }
      const req = indexedDB.open(dbName, DB_VERSION);
      req.onupgradeneeded = (e) => {
        const db = e.target.result;
        if (!db.objectStoreNames.contains(STORE_PLACES)) {
          db.createObjectStore(STORE_PLACES, { keyPath: 'id' });
        }
      };
      req.onsuccess = () => {
        dbInstances.set(dbName, req.result);
        resolve(req.result);
      };
      req.onerror = () => reject(req.error);
    });
  }

  async function getAllPlaces() {
    try {
      const db = await openDB();
      return await new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_PLACES, 'readonly');
        const store = tx.objectStore(STORE_PLACES);
        const req = store.getAll();
        req.onsuccess = () => {
          const items = req.result || [];
          items.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
          resolve(items);
        };
        req.onerror = () => reject(req.error);
      });
    } catch {
      try {
        const raw = localStorage.getItem(getActiveConfig().fallbackKey);
        const items = raw ? JSON.parse(raw) : [];
        items.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
        return items;
      } catch {
        return [];
      }
    }
  }

  async function savePlace(place) {
    try {
      const db = await openDB();
      await new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_PLACES, 'readwrite');
        tx.objectStore(STORE_PLACES).put(place);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
    } catch {
      const all = await getAllPlaces();
      const idx = all.findIndex((p) => p.id === place.id);
      if (idx >= 0) all[idx] = place;
      else all.unshift(place);
      localStorage.setItem(getActiveConfig().fallbackKey, JSON.stringify(all));
    }
  }

  async function saveManyPlaces(places) {
    try {
      const db = await openDB();
      await new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_PLACES, 'readwrite');
        const store = tx.objectStore(STORE_PLACES);
        for (const p of places) {
          store.put(p);
        }
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
    } catch {
      localStorage.setItem(getActiveConfig().fallbackKey, JSON.stringify(places));
    }
  }

  async function deletePlace(id) {
    try {
      const db = await openDB();
      await new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_PLACES, 'readwrite');
        tx.objectStore(STORE_PLACES).delete(id);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
    } catch {
      const all = await getAllPlaces();
      localStorage.setItem(getActiveConfig().fallbackKey, JSON.stringify(all.filter((p) => p.id !== id)));
    }
  }

  async function clearAllPlaces() {
    try {
      const db = await openDB();
      await new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_PLACES, 'readwrite');
        tx.objectStore(STORE_PLACES).clear();
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
    } catch {
      localStorage.removeItem(getActiveConfig().fallbackKey);
    }
  }

  /**
   * Сжимает загруженный файл изображения до аккуратного размера (до 1600px),
   * чтобы десятки фотографий быстро отображались и занимали минимум места.
   */
  function compressImageFile(file, maxSide = 1600, quality = 0.84) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('Не удалось прочитать файл'));
      reader.onload = () => {
        const img = new Image();
        img.onerror = () => reject(new Error('Некорректный формат изображения'));
        img.onload = () => {
          let { width, height } = img;
          if (width > maxSide || height > maxSide) {
            if (width >= height) {
              height = Math.round((height * maxSide) / width);
              width = maxSide;
            } else {
              width = Math.round((width * maxSide) / height);
              height = maxSide;
            }
          }
          const canvas = document.createElement('canvas');
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext('2d');
          ctx.drawImage(img, 0, 0, width, height);
          const dataUrl = canvas.toDataURL('image/jpeg', quality);
          resolve({
            id: 'ph_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7),
            src: dataUrl,
            caption: file.name ? file.name.replace(/\.[^.]+$/, '') : ''
          });
        };
        img.src = reader.result;
      };
      reader.readAsDataURL(file);
    });
  }

  /**
   * Преобразует список наших объектов в стандартный GeoJSON FeatureCollection
   */
  function placesToGeoJSON(places) {
    const features = places.map((p) => {
      let geometry = null;
      if (p.type === 'marker') {
        geometry = {
          type: 'Point',
          coordinates: [p.latlng.lng, p.latlng.lat]
        };
      } else if (p.type === 'circle') {
        geometry = {
          type: 'Point',
          coordinates: [p.center.lng, p.center.lat]
        };
      } else if (p.type === 'polyline') {
        geometry = {
          type: 'LineString',
          coordinates: p.latlngs.map((pt) => [pt.lng, pt.lat])
        };
      } else if (p.type === 'polygon' || p.type === 'rectangle') {
        const ring = p.latlngs.map((pt) => [pt.lng, pt.lat]);
        if (ring.length > 0) {
          const first = ring[0];
          const last = ring[ring.length - 1];
          if (first[0] !== last[0] || first[1] !== last[1]) {
            ring.push([first[0], first[1]]);
          }
        }
        geometry = {
          type: 'Polygon',
          coordinates: [ring]
        };
      }

      return {
        type: 'Feature',
        geometry,
        properties: {
          id: p.id,
          name: p.name,
          description: p.description || '',
          category: p.category || '📍',
          color: p.color || '#2563eb',
          shapeType: p.type,
          radius: p.radius || null,
          fillOpacity: p.fillOpacity ?? 0.25,
          photoCount: (p.photos || []).length,
          createdAt: p.createdAt
        }
      };
    });

    return {
      type: 'FeatureCollection',
      name: 'Карта Никополя',
      features
    };
  }

  /**
   * Импорт из GeoJSON FeatureCollection
   */
  function geoJSONToPlaces(geojson) {
    if (!geojson || !Array.isArray(geojson.features)) return [];
    const imported = [];
    for (const f of geojson.features) {
      if (!f || !f.geometry) continue;
      const props = f.properties || {};
      const base = {
        id: props.id || 'pl_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7),
        name: props.name || 'Импортированный объект',
        description: props.description || '',
        category: props.category || '📍',
        color: props.color || '#2563eb',
        fillOpacity: props.fillOpacity ?? 0.25,
        photos: Array.isArray(props.photos) ? props.photos : [],
        createdAt: props.createdAt || Date.now()
      };

      const g = f.geometry;
      if (g.type === 'Point' && Array.isArray(g.coordinates)) {
        if (props.shapeType === 'circle' && props.radius) {
          imported.push({
            ...base,
            type: 'circle',
            center: { lat: g.coordinates[1], lng: g.coordinates[0] },
            radius: Number(props.radius)
          });
        } else {
          imported.push({
            ...base,
            type: 'marker',
            latlng: { lat: g.coordinates[1], lng: g.coordinates[0] }
          });
        }
      } else if (g.type === 'LineString' && Array.isArray(g.coordinates)) {
        imported.push({
          ...base,
          type: 'polyline',
          latlngs: g.coordinates.map((c) => ({ lat: c[1], lng: c[0] }))
        });
      } else if (g.type === 'Polygon' && Array.isArray(g.coordinates) && g.coordinates[0]) {
        const ring = g.coordinates[0].slice();
        if (ring.length > 1) {
          const first = ring[0];
          const last = ring[ring.length - 1];
          if (first[0] === last[0] && first[1] === last[1]) ring.pop();
        }
        imported.push({
          ...base,
          type: props.shapeType === 'rectangle' ? 'rectangle' : 'polygon',
          latlngs: ring.map((c) => ({ lat: c[1], lng: c[0] }))
        });
      }
    }
    return imported;
  }

  window.NikopolDB = {
    setMode,
    getMode,
    getAllPlaces,
    savePlace,
    saveManyPlaces,
    deletePlace,
    clearAllPlaces,
    compressImageFile,
    placesToGeoJSON,
    geoJSONToPlaces
  };
})();

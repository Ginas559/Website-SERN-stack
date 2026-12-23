import { useEffect, useRef, useState } from 'react'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'

const DEFAULT_HCM_CENTER = { lat: 10.7769, lng: 106.7009 }
const TILE_URL = 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png'
const OSRM_ROUTE_BASE = 'https://router.project-osrm.org/route/v1/driving'
const PHOTON_SEARCH_URL = 'https://photon.komoot.io/api/'
const HCM_BBOX = '106.33,10.35,107.05,11.20'

function isValidLatLng(point) {
  const lat = Number(point?.lat)
  const lng = Number(point?.lng)
  return Number.isFinite(lat) && Number.isFinite(lng) && lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180
}

export function createPinIcon(color, label) {
  return L.divIcon({
    className: 'location-pin-icon',
    html: `<div style="background:${color};color:#fff;width:30px;height:30px;border-radius:50%;display:flex;align-items:center;justify-content:center;font-weight:700;font-size:13px;border:2px solid #fff;box-shadow:0 2px 6px rgba(0,0,0,0.35);">${label}</div>`,
    iconSize: [30, 30],
    iconAnchor: [15, 15],
    popupAnchor: [0, -15],
  })
}

function formatPhotonFeature(feature) {
  const props = feature?.properties || {}
  const coords = feature?.geometry?.coordinates
  if (!Array.isArray(coords) || coords.length < 2) return null
  const lng = Number(coords[0])
  const lat = Number(coords[1])
  if (!isValidLatLng({ lat, lng })) return null

  const streetPart = [props.housenumber, props.street].filter(Boolean).join(' ')
  const title = props.name && props.name !== streetPart
    ? (streetPart ? `${props.name} - ${streetPart}` : props.name)
    : (streetPart || props.name || props.district || 'Vị trí trên bản đồ')
  const subtitle = [props.district, props.locality, props.city || props.county, props.state]
    .filter(Boolean)
    .filter((v, i, arr) => arr.indexOf(v) === i)
    .join(', ')

  return {
    key: `${props.osm_type || 'x'}_${props.osm_id || `${lat}_${lng}`}`,
    title,
    subtitle,
    lat: Number(lat.toFixed(6)),
    lng: Number(lng.toFixed(6)),
  }
}

function cleanPhotonQuery(raw) {
  const rawQuery = String(raw || '').trim()
  if (rawQuery.length < 2) return ''
  const cleanedParts = rawQuery
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean)
    .filter((part) => {
      const lower = part.toLowerCase()
      if (/^(quận|quan|q\.?|huyện|huyen|thị xã|thi xa)\s+/i.test(lower)) return false
      if (/^(thành phố|thanh pho|tp\.?)\s+(thủ đức|thu duc|hồ chí minh|ho chi minh|hcm)$/i.test(lower)) return false
      if (/^(hồ chí minh|ho chi minh|ho chi minh city|tp\.?hcm|hcm|việt nam|viet nam|vietnam)$/i.test(lower)) return false
      return true
    })
    .map((part) => part.replace(/^(phường|phuong|p\.?|xã|xa|thị trấn|thi tran)\s+/i, '').trim())
    .filter(Boolean)
  return cleanedParts.join(' ').trim() || rawQuery
}

export default function LocationPinPicker({
  value = null,
  origin = null,
  onChange = null,
  editable = true,
  height = 300,
  pinLabel = 'Vị trí đã ghim',
  pinText = 'G',
  pinColor = '#d93025',
  originLabel = 'Chi nhánh',
  helperText = '',
  autoSearchQuery = '',
  className = '',
}) {
  const containerRef = useRef(null)
  const mapRef = useRef(null)
  const pinMarkerRef = useRef(null)
  const originMarkerRef = useRef(null)
  const routeLayerRef = useRef(null)
  const onChangeRef = useRef(onChange)
  const valueRef = useRef(value)
  const initialPinRef = useRef(
    isValidLatLng(value) ? { lat: Number(value.lat), lng: Number(value.lng) } : null
  )
  const lastValidPinRef = useRef(
    isValidLatLng(value) ? { lat: Number(value.lat), lng: Number(value.lng) } : null
  )
  const lastAutoRawRef = useRef('')
  const autoCacheRef = useRef(new Map())
  const [expanded, setExpanded] = useState(false)
  const [pinHistory, setPinHistory] = useState([])
  const pushPinHistory = (point) => {
    if (!isValidLatLng(point)) return
    const normalized = { lat: Number(point.lat), lng: Number(point.lng) }
    setPinHistory((prev) => {
      const last = prev[prev.length - 1]
      if (last && last.lat === normalized.lat && last.lng === normalized.lng) return prev
      const next = [...prev, normalized]
      return next.length > 20 ? next.slice(next.length - 20) : next
    })
  }
  const pushPinHistoryRef = useRef(pushPinHistory)
  pushPinHistoryRef.current = pushPinHistory
  const [searchText, setSearchText] = useState('')
  const [searchResults, setSearchResults] = useState([])
  const [searching, setSearching] = useState(false)
  const [searchMessage, setSearchMessage] = useState('')

  useEffect(() => {
    onChangeRef.current = onChange
  }, [onChange])

  useEffect(() => {
    valueRef.current = value
    if (isValidLatLng(value)) {
      const normalized = { lat: Number(value.lat), lng: Number(value.lng) }
      lastValidPinRef.current = normalized
      if (!initialPinRef.current) {
        initialPinRef.current = normalized
      }
    }
  }, [value])

  useEffect(() => {
    if (!editable || isValidLatLng(value)) return undefined
    const rawAuto = String(autoSearchQuery || '').trim()
    const query = cleanPhotonQuery(rawAuto)
    if (query.length < 2) {
      lastAutoRawRef.current = ''
      return undefined
    }
    if (rawAuto === lastAutoRawRef.current) return undefined
    lastAutoRawRef.current = rawAuto

    const isExactNumberMatch = (rawInput, candidateTitle) => {
      const firstPart = String(rawInput || '').split(',')[0] || ''
      const normalize = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd')
      const inputNumbers = normalize(firstPart).match(/\d+[a-z]*(?:\/\d+[a-z]*)*/g) || []
      if (inputNumbers.length === 0) return true
      const titleNumbers = normalize(candidateTitle).match(/\d+[a-z]*(?:\/\d+[a-z]*)*/g) || []
      return inputNumbers.every((num) => titleNumbers.includes(num))
    }

    const applyAutoItems = (items) => {
      if (items.length === 1) {
        const only = items[0]
        if (!isExactNumberMatch(rawAuto, only.title)) {
          setSearchResults(items)
          setSearchMessage('Không tìm thấy đúng số nhà/hẻm — chỉ có gợi ý gần đúng bên dưới, vui lòng chọn hoặc chấm ghim trên bản đồ.')
          return
        }
        if (isValidLatLng(lastValidPinRef.current)) {
          pushPinHistoryRef.current(lastValidPinRef.current)
        }
        onChangeRef.current?.({ lat: only.lat, lng: only.lng })
        setSearchText(only.subtitle ? `${only.title}, ${only.subtitle}` : only.title)
        setSearchResults([])
        setSearchMessage('')
        if (mapRef.current && typeof mapRef.current.setView === 'function') {
          mapRef.current.setView([only.lat, only.lng], 16)
        }
        return
      }
      if (items.length > 1) {
        setSearchResults(items)
        setSearchMessage('Tìm thấy nhiều vị trí khớp — vui lòng chọn đúng chỗ hoặc bấm trực tiếp lên bản đồ.')
        return
      }
      setSearchResults([])
      setSearchMessage('Chưa tự định vị được — vui lòng gõ tên đường hoặc chấm ghim trên bản đồ.')
    }

    setSearchText(rawAuto)
    if (autoCacheRef.current.has(query)) {
      applyAutoItems(autoCacheRef.current.get(query))
      return undefined
    }

    let cancelled = false
    setSearching(true)
    setSearchMessage('')
    const url = `${PHOTON_SEARCH_URL}?q=${encodeURIComponent(query)}&limit=5&lat=${DEFAULT_HCM_CENTER.lat}&lon=${DEFAULT_HCM_CENTER.lng}&bbox=${HCM_BBOX}`
    fetch(url)
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (cancelled) return
        const items = (Array.isArray(data?.features) ? data.features : [])
          .map(formatPhotonFeature)
          .filter(Boolean)
        autoCacheRef.current.set(query, items)
        applyAutoItems(items)
      })
      .catch(() => {
        if (cancelled) return
        setSearchResults([])
        setSearchMessage('Chưa tự định vị được — vui lòng gõ tên đường hoặc chấm ghim trên bản đồ.')
      })
      .finally(() => {
        if (!cancelled) setSearching(false)
      })

    return () => {
      cancelled = true
    }
  }, [autoSearchQuery, editable, value])

  async function handleSearch() {
    const rawQuery = searchText.trim()
    if (rawQuery.length < 2) {
      setSearchResults([])
      setSearchMessage('Nhập ít nhất 2 ký tự tên đường hoặc địa điểm.')
      return
    }
    const query = cleanPhotonQuery(rawQuery)
    setSearching(true)
    setSearchMessage('')
    try {
      const url = `${PHOTON_SEARCH_URL}?q=${encodeURIComponent(query)}&limit=5&lat=${DEFAULT_HCM_CENTER.lat}&lon=${DEFAULT_HCM_CENTER.lng}&bbox=${HCM_BBOX}`
      const res = await fetch(url)
      if (!res.ok) {
        setSearchResults([])
        setSearchMessage('Không tìm được lúc này, bạn thử bấm trực tiếp trên bản đồ.')
        return
      }
      const data = await res.json()
      const items = (Array.isArray(data?.features) ? data.features : [])
        .map(formatPhotonFeature)
        .filter(Boolean)
      setSearchResults(items)
      if (items.length === 0) {
        setSearchMessage('Không thấy kết quả trong TP.HCM. Thử gõ tên đường (bỏ số nhà/phường cũ).')
      }
    } catch {
      setSearchResults([])
      setSearchMessage('Lỗi kết nối khi tìm địa chỉ.')
    } finally {
      setSearching(false)
    }
  }

  function savePreviousPin() {
    const current = isValidLatLng(valueRef.current) ? valueRef.current : lastValidPinRef.current
    pushPinHistoryRef.current(current)
  }

  function handleRestorePreviousPin() {
    if (pinHistory.length === 0) return
    const restore = pinHistory[pinHistory.length - 1]
    setPinHistory((prev) => prev.slice(0, -1))
    onChangeRef.current?.(restore)
    if (mapRef.current && typeof mapRef.current.setView === 'function') {
      mapRef.current.setView([restore.lat, restore.lng], 16)
    }
  }

  function handleResetToInitialPin() {
    const initial = initialPinRef.current
    if (!initial) return
    setPinHistory([])
    onChangeRef.current?.({ lat: initial.lat, lng: initial.lng })
    if (mapRef.current && typeof mapRef.current.setView === 'function') {
      mapRef.current.setView([initial.lat, initial.lng], 16)
    }
  }

  function handleSelectResult(item) {
    savePreviousPin()
    onChangeRef.current?.({ lat: item.lat, lng: item.lng })
    setSearchText(item.subtitle ? `${item.title}, ${item.subtitle}` : item.title)
    setSearchResults([])
    setSearchMessage('')
    if (mapRef.current && typeof mapRef.current.setView === 'function') {
      mapRef.current.setView([item.lat, item.lng], 16)
    }
  }

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return undefined

    const initialCenter = isValidLatLng(value)
      ? [Number(value.lat), Number(value.lng)]
      : isValidLatLng(origin)
        ? [Number(origin.lat), Number(origin.lng)]
        : [DEFAULT_HCM_CENTER.lat, DEFAULT_HCM_CENTER.lng]

    const map = L.map(containerRef.current, {
      center: initialCenter,
      zoom: isValidLatLng(value) ? 15 : 12,
      scrollWheelZoom: true,
    })

    L.tileLayer(TILE_URL, {
      maxZoom: 19,
      attribution: '&copy; OpenStreetMap',
    }).addTo(map)

    if (editable) {
      map.on('click', (event) => {
        if (!onChangeRef.current) return
        const fallbackPrev = isValidLatLng(valueRef.current) ? valueRef.current : lastValidPinRef.current
        pushPinHistoryRef.current(fallbackPrev)
        const nextLat = Number(event.latlng.lat.toFixed(6))
        const nextLng = Number(event.latlng.lng.toFixed(6))
        onChangeRef.current({ lat: nextLat, lng: nextLng })
      })
    }

    mapRef.current = map
    setTimeout(() => {
      try {
        map.invalidateSize()
      } catch {
        // Ignore unmount race during test teardown
      }
    }, 50)

    return () => {
      try {
        map.remove()
      } catch {
        // Ignore cleanup errors
      }
      mapRef.current = null
      pinMarkerRef.current = null
      originMarkerRef.current = null
      routeLayerRef.current = null
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editable])

  useEffect(() => {
    const map = mapRef.current
    if (!map) return
    const timer = setTimeout(() => {
      try {
        map.invalidateSize()
      } catch {
        // Ignore unmount race
      }
    }, 80)
    return () => clearTimeout(timer)
  }, [expanded])

  useEffect(() => {
    const map = mapRef.current
    if (!map) return undefined

    const hasPin = isValidLatLng(value)
    const hasOrigin = isValidLatLng(origin)

    if (hasPin) {
      const coords = [Number(value.lat), Number(value.lng)]
      if (!pinMarkerRef.current) {
        const marker = L.marker(coords, {
          draggable: editable,
          icon: createPinIcon(pinColor, pinText),
        }).addTo(map)
        marker.bindPopup(pinLabel)
        if (editable) {
          marker.on('dragend', () => {
            if (!onChangeRef.current) return
            const fallbackPrev = isValidLatLng(valueRef.current) ? valueRef.current : lastValidPinRef.current
            pushPinHistoryRef.current(fallbackPrev)
            const pos = marker.getLatLng()
            onChangeRef.current({
              lat: Number(pos.lat.toFixed(6)),
              lng: Number(pos.lng.toFixed(6)),
            })
          })
        }
        pinMarkerRef.current = marker
      } else {
        pinMarkerRef.current.setLatLng(coords)
      }
    } else if (pinMarkerRef.current) {
      map.removeLayer(pinMarkerRef.current)
      pinMarkerRef.current = null
    }

    if (hasOrigin) {
      const originCoords = [Number(origin.lat), Number(origin.lng)]
      if (!originMarkerRef.current) {
        originMarkerRef.current = L.marker(originCoords, {
          draggable: false,
          icon: createPinIcon('#1a73e8', 'S'),
        }).addTo(map).bindPopup(originLabel)
      } else {
        originMarkerRef.current.setLatLng(originCoords)
      }
    } else if (originMarkerRef.current) {
      map.removeLayer(originMarkerRef.current)
      originMarkerRef.current = null
    }

    if (routeLayerRef.current) {
      map.removeLayer(routeLayerRef.current)
      routeLayerRef.current = null
    }

    if (hasPin && !hasOrigin) {
      map.setView([Number(value.lat), Number(value.lng)], Math.max(map.getZoom() || 15, 14))
      return undefined
    }

    if (!hasPin || !hasOrigin) {
      return undefined
    }

    const originLat = Number(origin.lat)
    const originLng = Number(origin.lng)
    const pinLat = Number(value.lat)
    const pinLng = Number(value.lng)

    const fallbackBounds = L.latLngBounds([
      [originLat, originLng],
      [pinLat, pinLng],
    ])
    if (typeof map.fitBounds === 'function') {
      map.fitBounds(fallbackBounds, { padding: [30, 30], maxZoom: 15 })
    }

    let cancelled = false
    const routeUrl = `${OSRM_ROUTE_BASE}/${originLng},${originLat};${pinLng},${pinLat}?overview=full&geometries=geojson`
    fetch(routeUrl)
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (cancelled || !mapRef.current) return
        const geometry = data?.routes?.[0]?.geometry
        if (!geometry || typeof L.geoJSON !== 'function') {
          routeLayerRef.current = L.polyline(
            [[originLat, originLng], [pinLat, pinLng]],
            { color: '#1a73e8', weight: 3, dashArray: '6 6' }
          ).addTo(mapRef.current)
          return
        }
        routeLayerRef.current = L.geoJSON(geometry, {
          style: { color: '#008fa3', weight: 5, opacity: 0.9 },
        }).addTo(mapRef.current)
        if (typeof mapRef.current.fitBounds === 'function') {
          mapRef.current.fitBounds(routeLayerRef.current.getBounds(), { padding: [30, 30], maxZoom: 15 })
        }
      })
      .catch(() => {
        if (cancelled || !mapRef.current) return
        routeLayerRef.current = L.polyline(
          [[originLat, originLng], [pinLat, pinLng]],
          { color: '#1a73e8', weight: 3, dashArray: '6 6' }
        ).addTo(mapRef.current)
      })

    return () => {
      cancelled = true
    }
  }, [value, origin, editable, pinLabel, pinText, pinColor, originLabel])

  const wrapperStyle = expanded
    ? {
        position: 'fixed',
        inset: '24px',
        zIndex: 9999,
        background: '#fff',
        borderRadius: '12px',
        padding: '12px',
        boxShadow: '0 20px 60px rgba(0,0,0,0.35)',
        display: 'flex',
        flexDirection: 'column',
      }
    : { position: 'relative' }

  return (
    <div className={`location-pin-picker ${className}`.trim()} style={wrapperStyle}>
      {editable && (
        <div style={{ position: 'relative', marginBottom: '8px' }}>
          <div style={{ display: 'flex', gap: '6px' }}>
            <input
              type="text"
              value={searchText}
              onChange={(e) => setSearchText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault()
                  e.stopPropagation()
                  handleSearch()
                }
              }}
              placeholder="Tìm tên đường hoặc địa điểm ở TP.HCM (VD: Hoàng Diệu 2, Võ Văn Ngân...)"
              aria-label="Tìm vị trí trên bản đồ"
              style={{
                flex: 1,
                padding: '7px 10px',
                fontSize: '13px',
                borderRadius: '6px',
                border: '1px solid #d0d7de',
                outline: 'none',
              }}
            />
            <button
              type="button"
              onClick={handleSearch}
              disabled={searching}
              style={{
                padding: '7px 12px',
                fontSize: '13px',
                fontWeight: 600,
                borderRadius: '6px',
                border: '1px solid #0b6d85',
                background: '#0b6d85',
                color: '#fff',
                cursor: searching ? 'wait' : 'pointer',
                whiteSpace: 'nowrap',
              }}
            >
              {searching ? 'Đang tìm...' : 'Tìm'}
            </button>
          </div>
          {searchResults.length > 0 && (
            <ul
              style={{
                position: 'absolute',
                top: '100%',
                left: 0,
                right: 0,
                zIndex: 1100,
                margin: '4px 0 0',
                padding: 0,
                listStyle: 'none',
                background: '#fff',
                border: '1px solid #d0d7de',
                borderRadius: '6px',
                boxShadow: '0 6px 18px rgba(0,0,0,0.16)',
                maxHeight: '200px',
                overflowY: 'auto',
              }}
            >
              {searchResults.map((item) => (
                <li key={item.key}>
                  <button
                    type="button"
                    onClick={() => handleSelectResult(item)}
                    style={{
                      width: '100%',
                      textAlign: 'left',
                      padding: '8px 10px',
                      border: 'none',
                      borderBottom: '1px solid #f0f2f5',
                      background: '#fff',
                      cursor: 'pointer',
                      fontSize: '13px',
                    }}
                  >
                    <div style={{ fontWeight: 600, color: '#1f2328' }}>{item.title}</div>
                    {item.subtitle && (
                      <div style={{ fontSize: '12px', color: '#57606a' }}>{item.subtitle}</div>
                    )}
                  </button>
                </li>
              ))}
            </ul>
          )}
          {searchMessage && (
            <p style={{ margin: '4px 0 0', fontSize: '12px', color: '#9a6700' }}>
              {searchMessage}
            </p>
          )}
        </div>
      )}
      <div
        style={{
          position: 'relative',
          flex: expanded ? 1 : undefined,
          display: expanded ? 'flex' : undefined,
          flexDirection: expanded ? 'column' : undefined,
          minHeight: expanded ? 0 : undefined,
        }}
      >
        <div
          style={{
            position: 'absolute',
            top: '10px',
            right: '10px',
            zIndex: 1000,
            display: 'flex',
            gap: '6px',
          }}
        >
          {editable && pinHistory.length > 0 && (
            <button
              type="button"
              onClick={handleRestorePreviousPin}
              title={`Còn ${pinHistory.length} bước hoàn tác`}
              style={{
                background: '#ffffff',
                color: '#9a6700',
                border: '1px solid #d4a72c',
                borderRadius: '6px',
                padding: '6px 10px',
                fontSize: '12px',
                fontWeight: 600,
                cursor: 'pointer',
                boxShadow: '0 2px 6px rgba(0,0,0,0.15)',
              }}
            >
              ↺ Hoàn tác
            </button>
          )}
          {editable && initialPinRef.current && (!isValidLatLng(value) || Number(value.lat) !== initialPinRef.current.lat || Number(value.lng) !== initialPinRef.current.lng) && (pinHistory.length > 1 || !isValidLatLng(value)) && (
            <button
              type="button"
              onClick={handleResetToInitialPin}
              title="Quay thẳng về vị trí ghim ban đầu"
              style={{
                background: '#ffffff',
                color: '#57606a',
                border: '1px solid #d0d7de',
                borderRadius: '6px',
                padding: '6px 10px',
                fontSize: '12px',
                fontWeight: 600,
                cursor: 'pointer',
                boxShadow: '0 2px 6px rgba(0,0,0,0.15)',
              }}
            >
              Về mặc định
            </button>
          )}
          <button
            type="button"
            onClick={() => setExpanded((prev) => !prev)}
            style={{
              background: '#ffffff',
              color: '#0b6d85',
              border: '1px solid #d0d7de',
              borderRadius: '6px',
              padding: '6px 10px',
              fontSize: '12px',
              fontWeight: 600,
              cursor: 'pointer',
              boxShadow: '0 2px 6px rgba(0,0,0,0.15)',
            }}
          >
            {expanded ? 'Thu nhỏ / Xong' : 'Phóng to bản đồ'}
          </button>
        </div>
        <div
          ref={containerRef}
          style={{
            width: '100%',
            height: expanded ? '100%' : `${height}px`,
            flex: expanded ? 1 : undefined,
            borderRadius: '8px',
            border: '1px solid #d0d7de',
            overflow: 'hidden',
            background: '#f6f8fa',
          }}
          data-testid="location-pin-map"
        />
      </div>
      {helperText && (
        <p style={{ margin: '6px 0 0', fontSize: '12px', color: '#57606a' }}>
          {helperText}
        </p>
      )}
    </div>
  )
}

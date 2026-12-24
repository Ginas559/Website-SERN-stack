import { useCallback, useEffect, useRef, useState } from 'react'
import { BrowserMultiFormatReader } from '@zxing/browser'

const CAMERA_SWITCH_COOLDOWN_MS = 2000

function IsbnScanner({ onScan, onCameraStart, historyCount = 0, historyOpen = false, onHistoryToggle, disabled = false, collapseCamera = false, autoStart = false }) {
  const videoRef = useRef(null)
  const readerRef = useRef(null)
  const controlsRef = useRef(null)
  const cameraRunRef = useRef(0)
  const cameraSessionRef = useRef(false)
  const cooldownTimerRef = useRef(null)
  const cooldownUntilRef = useRef(0)
  const handledScanRef = useRef(false)
  const imageInputRef = useRef(null)
  const [isbn, setIsbn] = useState('')
  const [cameraRequested, setCameraRequested] = useState(autoStart)
  const [cameraActive, setCameraActive] = useState(false)
  const [cameraOpening, setCameraOpening] = useState(autoStart)
  const [cameraError, setCameraError] = useState('')
  const [imageLoading, setImageLoading] = useState(false)
  const [cameraStarted, setCameraStarted] = useState(autoStart)
  const [cameraCoolingDown, setCameraCoolingDown] = useState(false)

  const clearCameraCooldown = useCallback(() => {
    if (cooldownTimerRef.current) {
      window.clearTimeout(cooldownTimerRef.current)
      cooldownTimerRef.current = null
    }
    cooldownUntilRef.current = 0
    setCameraCoolingDown(false)
  }, [])

  const startCameraCooldown = useCallback(() => {
    cooldownUntilRef.current = Date.now() + CAMERA_SWITCH_COOLDOWN_MS
    setCameraCoolingDown(true)
    if (cooldownTimerRef.current) {
      window.clearTimeout(cooldownTimerRef.current)
    }
    cooldownTimerRef.current = window.setTimeout(() => {
      setCameraCoolingDown(false)
      cooldownTimerRef.current = null
      cooldownUntilRef.current = 0
    }, CAMERA_SWITCH_COOLDOWN_MS)
  }, [])

  const releaseCamera = useCallback(() => {
    cameraSessionRef.current = false
    cameraRunRef.current += 1
    try {
      controlsRef.current?.stop()
    } catch {
      setCameraError('')
    }
    controlsRef.current = null
    try {
      readerRef.current?.reset()
    } catch {
      setCameraError('')
    }
    readerRef.current = null
    if (videoRef.current) videoRef.current.srcObject = null
  }, [])

  const stopCamera = useCallback(({ withCooldown = true } = {}) => {
    const hadCameraSession = cameraSessionRef.current
    setCameraRequested(false)
    setCameraActive(false)
    setCameraOpening(false)
    releaseCamera()
    if (withCooldown && hadCameraSession) startCameraCooldown()
  }, [releaseCamera, startCameraCooldown])

  const openCamera = useCallback(async () => {
    if (!videoRef.current) return

    clearCameraCooldown()
    setCameraOpening(true)
    handledScanRef.current = false
    cameraSessionRef.current = true
    const runId = cameraRunRef.current + 1
    cameraRunRef.current = runId
    const reader = new BrowserMultiFormatReader()
    readerRef.current = reader

    try {
      const controls = await reader.decodeFromConstraints(
        { video: { facingMode: { ideal: 'environment' } }, audio: false },
        videoRef.current,
        (result) => {
          if (!result || cameraRunRef.current !== runId || handledScanRef.current) return
          const value = result.getText()
          if (!value) return
          handledScanRef.current = true
          setCameraError('')
          setIsbn(value)
          stopCamera({ withCooldown: true })
          onScan(value)
        }
      )
      if (cameraRunRef.current !== runId) {
        controls.stop()
        return
      }
      controlsRef.current = controls
      await videoRef.current?.play()
      if (cameraRunRef.current !== runId) {
        controls.stop()
        return
      }
      setCameraOpening(false)
      setCameraActive(true)
    } catch {
      if (cameraRunRef.current !== runId) return
      stopCamera({ withCooldown: false })
      setCameraError('Không thể mở hoặc đọc mã từ camera. Hãy cấp quyền camera hoặc nhập ISBN thủ công.')
    }
  }, [clearCameraCooldown, onScan, stopCamera])

  const startCamera = useCallback(() => {
    if (cameraCoolingDown) return
    clearCameraCooldown()
    setCameraError('')
    onCameraStart?.()
    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraError('Trình duyệt không cho phép truy cập camera. Bạn có thể nhập ISBN thủ công.')
      return
    }

    setCameraStarted(true)
    setCameraOpening(true)
    setCameraRequested(true)
  }, [cameraCoolingDown, clearCameraCooldown, onCameraStart])

  useEffect(() => () => {
    releaseCamera()
    if (cooldownTimerRef.current) {
      window.clearTimeout(cooldownTimerRef.current)
    }
    cooldownTimerRef.current = null
    cooldownUntilRef.current = 0
  }, [releaseCamera])

  useEffect(() => {
    if (!cameraCoolingDown) return undefined
    const remaining = Math.max(cooldownUntilRef.current - Date.now(), 0)
    const recoveryTimer = window.setTimeout(() => {
      setCameraCoolingDown(false)
      cooldownUntilRef.current = 0
    }, remaining)
    return () => window.clearTimeout(recoveryTimer)
  }, [cameraCoolingDown])

  useEffect(() => {
    if (!cameraRequested || readerRef.current || !videoRef.current) return undefined
    const startupTimer = window.setTimeout(() => {
      openCamera()
    }, 0)
    return () => window.clearTimeout(startupTimer)
  }, [cameraRequested, openCamera])

  const handleSubmit = (event) => {
    event.preventDefault()
    if (isbn.trim()) {
      setCameraError('')
      stopCamera({ withCooldown: true })
      onScan(isbn.trim())
    }
  }

  const handleHistoryToggle = () => {
    stopCamera({ withCooldown: false })
    onHistoryToggle?.()
  }

  const historyButton = historyCount > 0 ? (
    <button
      type="button"
      className="isbn-lookup-secondary isbn-lookup-history-toggle"
      onClick={handleHistoryToggle}
      aria-label={`Lịch sử tra cứu, ${historyCount} mục`}
      aria-expanded={historyOpen}
      title="Lịch sử tra cứu"
    >
      <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
        <path d="M13 3a9 9 0 1 0 8.94 10h-2.02A7 7 0 1 1 13 5c1.93 0 3.68.78 4.95 2.05L15 10h6V4l-1.64 1.64A8.96 8.96 0 0 0 13 3Zm-1 5v5l4.25 2.52 1-1.64L14 12.05V8h-2Z" />
      </svg>
    </button>
  ) : null

  const handleImageUpload = async (event) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return

    setCameraError('')
    setImageLoading(true)
    const imageUrl = URL.createObjectURL(file)
    const image = new Image()
    const reader = new BrowserMultiFormatReader()
    let imageDecoded = false
    try {
      await new Promise((resolve, reject) => {
        image.onload = resolve
        image.onerror = reject
        image.src = imageUrl
      })
      const result = await reader.decodeFromImageElement(image)
      const value = result?.getText()
      if (!value) throw new Error('EMPTY_RESULT')
      imageDecoded = true
      setIsbn(value)
      stopCamera({ withCooldown: true })
      onScan(value)
    } catch {
      setCameraError('Không đọc được mã ISBN trong ảnh. Hãy tải ảnh rõ hơn, chụp thẳng mã vạch hoặc nhập ISBN thủ công.')
    } finally {
      try {
        reader.reset()
      } catch {
        if (!imageDecoded) {
          setCameraError('Không thể hoàn tất việc đọc ảnh. Bạn có thể thử ảnh khác hoặc nhập ISBN thủ công.')
        }
      }
      URL.revokeObjectURL(imageUrl)
      setImageLoading(false)
    }
  }

  return (
    <div className="isbn-scanner">
      <form className="isbn-scanner-form" onSubmit={handleSubmit}>
        <input
          type="text"
          value={isbn}
          onChange={(event) => setIsbn(event.target.value)}
          placeholder="Nhập ISBN-13 hoặc dùng máy quét"
          aria-label="ISBN cần tra cứu"
           disabled={disabled || cameraActive || cameraOpening}
        />
        <button type="submit" disabled={disabled || cameraActive || cameraOpening || imageLoading || !isbn.trim()}>Tra cứu</button>
        {historyButton}
      </form>
      <div className="isbn-scanner-camera-actions">
        {!cameraActive && !cameraOpening ? (
          <button type="button" onClick={startCamera} disabled={disabled || imageLoading || cameraCoolingDown}>
            {cameraCoolingDown ? 'Đang ổn định...' : cameraStarted ? 'Mở lại' : 'Mở camera'}
          </button>
        ) : (
          <button type="button" onClick={() => stopCamera({ withCooldown: true })} disabled={disabled}>
            <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
              <path d="M6 6h12v12H6z" />
            </svg>
            Dừng
          </button>
        )}
        <button type="button" onClick={() => imageInputRef.current?.click()} disabled={disabled || imageLoading}>
          <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
            <path d="M19 5h-1.17l-1.41-1.41A2 2 0 0 0 15 3h-6a2 2 0 0 0-1.41.59L6.17 5H5a3 3 0 0 0-3 3v9a3 3 0 0 0 3 3h14a3 3 0 0 0 3-3V8a3 3 0 0 0-3-3Zm1 12a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1h2a1 1 0 0 0 1-.41L9.41 5h5.18l1.41 1.59A1 1 0 0 0 17 7h2a1 1 0 0 1 1 1v9ZM12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8Zm0 6a2 2 0 1 1 0-4 2 2 0 0 1 0 4Z" />
          </svg>
          {imageLoading ? 'Đang đọc...' : 'Tải ảnh'}
        </button>
        {cameraActive ? <span className="isbn-scanner-camera-status">Đang quét</span> : cameraOpening ? <span className="isbn-scanner-camera-status">Đang mở camera...</span> : cameraCoolingDown ? <span className="isbn-scanner-camera-status">Đang ổn định camera</span> : null}
        <input
          ref={imageInputRef}
          className="isbn-scanner-file-input"
          type="file"
          accept="image/*"
          onChange={handleImageUpload}
          disabled={disabled || imageLoading}
          aria-label="Tải ảnh mã vạch ISBN"
        />
      </div>
      {cameraStarted && !collapseCamera ? (
        <div className="isbn-scanner-video-frame" data-camera-active={cameraActive}>
          <video
            ref={videoRef}
            className="isbn-scanner-video"
            muted
            autoPlay
            playsInline
            aria-label="Camera quét ISBN"
          />
           {!cameraActive ? <span className="isbn-scanner-video-placeholder">{cameraOpening ? 'Đang mở camera...' : 'Camera đã dừng'}</span> : null}
        </div>
      ) : null}
      {cameraError ? <p className="isbn-scanner-error" role="alert">{cameraError}</p> : null}
    </div>
  )
}

export default IsbnScanner

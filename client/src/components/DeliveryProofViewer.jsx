import { useEffect, useState } from 'react'
import { MaterialCommunityIcon } from './common/Icons'
import './DeliveryProofViewer.css'

export default function DeliveryProofViewer({
  imageUrl,
  title = 'Ảnh minh chứng giao hàng',
  emptyText = null,
  compact = false,
}) {
  const [lightboxOpen, setLightboxOpen] = useState(false)

  useEffect(() => {
    if (!lightboxOpen) return undefined
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') {
        setLightboxOpen(false)
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [lightboxOpen])

  if (!imageUrl) {
    if (!emptyText) return null
    return (
      <div className={`delivery-proof-viewer empty ${compact ? 'compact' : ''}`}>
        <span className="delivery-proof-label">
          <MaterialCommunityIcon name="image-outline" size={16} />
          {title}
        </span>
        <p className="delivery-proof-empty-text">{emptyText}</p>
      </div>
    )
  }

  return (
    <>
      <div className={`delivery-proof-viewer ${compact ? 'compact' : ''}`}>
        <span className="delivery-proof-label">
          <MaterialCommunityIcon name="image-outline" size={16} />
          {title}
        </span>
        <button
          type="button"
          className="delivery-proof-thumb-btn"
          onClick={() => setLightboxOpen(true)}
          aria-label="Xem ảnh minh chứng giao hàng ở kích thước lớn"
          title="Nhấn để xem ảnh lớn hơn"
        >
          <img
            src={imageUrl}
            alt={title}
            className="delivery-proof-thumb-img"
            loading="lazy"
          />
          <span className="delivery-proof-zoom-hint">
            <MaterialCommunityIcon name="magnify-plus-outline" size={15} />
            Xem ảnh lớn
          </span>
        </button>
      </div>

      {lightboxOpen && (
        <div
          className="delivery-proof-lightbox-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label={title}
          onClick={() => setLightboxOpen(false)}
        >
          <div
            className="delivery-proof-lightbox-content"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="delivery-proof-lightbox-header">
              <span>{title}</span>
              <button
                type="button"
                className="delivery-proof-lightbox-close"
                onClick={() => setLightboxOpen(false)}
                aria-label="Đóng xem ảnh"
              >
                ×
              </button>
            </div>
            <img
              src={imageUrl}
              alt={title}
              className="delivery-proof-lightbox-img"
            />
          </div>
        </div>
      )}
    </>
  )
}

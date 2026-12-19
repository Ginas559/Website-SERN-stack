import { useEffect } from 'react'
import { MaterialCommunityIcon } from './Icons.jsx'
import './StaffDetailModal.css'

export default function StaffDetailModal({ open, title, onClose, children }) {
  useEffect(() => {
    if (!open) return undefined
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') onClose?.()
    }
    document.addEventListener('keydown', handleKeyDown)
    return () => document.removeEventListener('keydown', handleKeyDown)
  }, [open, onClose])

  if (!open) return null

  return (
    <div
      className="staff-detail-backdrop"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose?.()
      }}
    >
      <div className="staff-detail-modal" role="dialog" aria-modal="true" aria-label={title}>
        <div className="staff-detail-modal__heading">
          <h2 className="staff-detail-modal__title">{title}</h2>
          <button type="button" className="staff-detail-modal__close" onClick={() => onClose?.()}>
            <MaterialCommunityIcon name="close" size={16} />
            Đóng
          </button>
        </div>
        <div className="staff-detail-modal__body">{children}</div>
      </div>
    </div>
  )
}

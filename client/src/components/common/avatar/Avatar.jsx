import { useState } from 'react'
import './Avatar.css'

function getInitial(name) {
  return [...(name || '').trim()][0]?.toUpperCase() || '?'
}

export default function Avatar({
  src,
  name = '',
  alt = '',
  size = 40,
  fallback = null,
  className = '',
}) {
  const [imageState, setImageState] = useState({ src, failed: false })
  const hasImage = Boolean(src) && !(imageState.src === src && imageState.failed)
  const avatarClassName = ['shared-avatar', className].filter(Boolean).join(' ')
  const avatarStyle = { '--shared-avatar-size': `${size}px` }

  if (hasImage) {
    return (
      <img
        className={avatarClassName}
        src={src}
        alt={alt}
        style={avatarStyle}
        onError={() => setImageState({ src, failed: true })}
      />
    )
  }

  return (
    <div
      className={`${avatarClassName} shared-avatar-fallback`}
      style={avatarStyle}
      role={alt ? 'img' : undefined}
      aria-label={alt || undefined}
      aria-hidden={alt ? undefined : true}
    >
      {fallback ?? getInitial(name)}
    </div>
  )
}

function StatusBadge({ label, variant, className = 'admin-badge', style }) {
  return (
    <span className={variant ? `${className} ${variant}` : className} style={style}>
      {label}
    </span>
  )
}

export default StatusBadge

function EmptyState({
  variant,
  icon,
  title,
  description,
  actionLabel = 'Tiếp tục mua sắm',
  onAction,
}) {
  return (
    <div className={`${variant}-empty-container`}>
      <div className={`${variant}-empty-icon-wrap`}>
        <span className={`${variant}-empty-icon`}>{icon}</span>
      </div>
      <h2 className={`${variant}-empty-title`}>{title}</h2>
      <p className={`${variant}-empty-desc`}>{description}</p>
      <button
        type="button"
        className={`${variant}-empty-explore-btn`}
        onClick={onAction}
      >
        {actionLabel}
      </button>
    </div>
  )
}

export default EmptyState

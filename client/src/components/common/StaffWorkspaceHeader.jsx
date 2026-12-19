import './StaffWorkspaceHeader.css'

export default function StaffWorkspaceHeader({
  eyebrow,
  title,
  titleId,
  description,
  stats = [],
  actions = null,
}) {
  return (
    <header className="staff-workspace-header">
      <div className="staff-workspace-header__intro">
        {eyebrow && <p className="staff-workspace-eyebrow">{eyebrow}</p>}
        <h1 id={titleId} className="staff-workspace-title">{title}</h1>
        {description && <p className="staff-workspace-description">{description}</p>}
      </div>
      {actions && <div className="staff-workspace-actions">{actions}</div>}
      {stats.length > 0 && (
        <ul className="staff-workspace-stats">
          {stats.map((stat) => (
            <li key={stat.label} className={`staff-workspace-stat tone-${stat.tone || 'neutral'}`}>
              <span className="staff-workspace-stat__value">{stat.value}</span>
              <span className="staff-workspace-stat__label">{stat.label}</span>
            </li>
          ))}
        </ul>
      )}
    </header>
  )
}

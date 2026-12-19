import '../AdminDashboard.css'

export default function AdminDashboardShell({
  brandTitle,
  tabs,
  activeTab,
  onTabChange,
  title,
  stats = [],
  overlay = null,
  footer = null,
  children,
}) {
  return (
    <div className="admin-container">
      {overlay}

      <div className="admin-layout">
        <aside className="admin-sidebar">
          <div className="admin-sidebar-brand">
            <span className="admin-sidebar-mark">B</span>
            <div>
              <strong>BookWeb</strong>
              <span>{brandTitle}</span>
            </div>
          </div>
          <div className="admin-sidebar-label">Điều hướng</div>
          <nav className="admin-navigation-tabs" aria-label="Điều hướng quản trị">
            {tabs.map((tab) => {
              const Icon = tab.icon
              return (
                <button
                  key={tab.id}
                  type="button"
                  className={`admin-nav-tab ${activeTab === tab.id ? 'active' : ''}`}
                  title={tab.title || tab.label}
                  onClick={() => onTabChange(tab.id)}
                >
                  <Icon size={tab.iconSize || 16} />
                  <span>{tab.label}</span>
                </button>
              )
            })}
          </nav>
        </aside>

        <main className="admin-main-content">
          <div className="admin-header">
            <h1 className="admin-title">{title}</h1>
            {stats.length > 0 && (
              <div className="admin-stat-chips">
                {stats.map((stat) => (
                  <span className="admin-stat-chip" key={stat.label}>
                    {stat.label}
                    <strong className={stat.success ? 'is-success' : undefined}>{stat.value}</strong>
                  </span>
                ))}
              </div>
            )}
          </div>

          <section className="admin-management-content">
            {children}
          </section>
        </main>
      </div>

      {footer}
    </div>
  )
}

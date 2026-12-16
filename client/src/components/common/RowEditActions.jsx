function RowEditActions({
  className = 'admin-action-buttons',
  hidden = false,
  stopPropagation = false,
  onEdit,
  onToggle,
}) {
  const guard = (handler) =>
    stopPropagation
      ? (event) => {
          event.stopPropagation()
          handler()
        }
      : () => handler()

  return (
    <div className={className}>
      <button
        type="button"
        className="admin-btn-action edit"
        onClick={guard(onEdit)}
      >
        Sửa
      </button>
      <button
        type="button"
        className={`admin-btn-action ${hidden ? 'restore' : 'hide'}`}
        onClick={guard(onToggle)}
      >
        {hidden ? 'Hiện' : 'Ẩn'}
      </button>
    </div>
  )
}

export default RowEditActions

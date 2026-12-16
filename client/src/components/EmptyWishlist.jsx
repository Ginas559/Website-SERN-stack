import { HeartIcon } from './common/Icons'
import EmptyState from './common/EmptyState'

function EmptyWishlist({ onExploreBooks }) {
  return (
    <EmptyState
      variant="wishlist"
      icon={<HeartIcon size={42} />}
      title="Danh sách yêu thích đang trống"
      description="Chưa có sản phẩm nào trong danh sách yêu thích của bạn."
      onAction={onExploreBooks}
    />
  )
}

export default EmptyWishlist

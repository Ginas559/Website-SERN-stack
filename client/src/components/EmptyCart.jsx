import { MaterialCommunityIcon } from './common/Icons'
import EmptyState from './common/EmptyState'

function EmptyCart({ onExploreBooks }) {
  return (
    <EmptyState
      variant="cart"
      icon={<MaterialCommunityIcon name="cart" size={42} />}
      title="Giỏ hàng đang trống"
      description="Chưa có sản phẩm nào trong giỏ hàng của bạn."
      onAction={onExploreBooks}
    />
  )
}

export default EmptyCart

import { addToWishlist, removeFromWishlist } from '../store/slices/wishlistSlice'

export function applyWishlistToggle({ dispatch, isAuthenticated, book, nextState, price, discount, stock }) {
  if (isAuthenticated) {
    if (nextState) {
      dispatch(addToWishlist(book.id));
    } else {
      dispatch(removeFromWishlist(book.id));
    }
    return;
  }

  try {
    const current = JSON.parse(localStorage.getItem('guestWishlist') || '[]');
    if (nextState) {
      if (!current.some((it) => (it.bookId || it.id) === book.id)) {
        current.push({
          id: book.id,
          bookId: book.id,
          title: book.title,
          author: book.author,
          price,
          discount,
          stock,
          image: book.image
        });
      }
    } else {
      const filtered = current.filter((it) => (it.bookId || it.id) !== book.id);
      localStorage.setItem('guestWishlist', JSON.stringify(filtered));
      return;
    }
    localStorage.setItem('guestWishlist', JSON.stringify(current));
  } catch {
    return;
  }
}

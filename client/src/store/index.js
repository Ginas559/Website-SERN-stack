import { configureStore } from '@reduxjs/toolkit'
import bookReducer from './slices/bookSlice'
import categoryReducer from './slices/categorySlice'
import cartReducer from './slices/cartSlice'
import wishlistReducer from './slices/wishlistSlice'
import notificationReducer from './slices/notificationSlice'

const store = configureStore({
  reducer: {
    books: bookReducer,
    categories: categoryReducer,
    cart: cartReducer,
    wishlist: wishlistReducer,
    notifications: notificationReducer,
  },
  middleware: (getDefaultMiddleware) => getDefaultMiddleware({
    serializableCheck: {
      ignoredActionPaths: ['meta.arg.imageFile'],
    },
  }),
})

export default store

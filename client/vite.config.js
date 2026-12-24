import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  test: {
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.js'],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'html', 'json-summary'],
      include: [
        'src/components/CartSummary.jsx',
        'src/components/EmptyCart.jsx',
        'src/components/BookCard.jsx',
        'src/components/AdminFlashSalePanel.jsx',
        'src/components/AdminShippingPolicyCard.jsx',
        'src/store/slices/cartSlice.js',
        'src/utils/pricing.js',
      ],
    },
  },
})

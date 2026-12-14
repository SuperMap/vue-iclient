import { defineConfig } from 'vitest/config'
import vue from '@vitejs/plugin-vue'

export default defineConfig({
  plugins: [vue()],
  test: {
    environment: 'jsdom',
    include: ['packages/common/components/range-picker/__tests__/**/*.spec.ts'],
    globals: false
  }
})

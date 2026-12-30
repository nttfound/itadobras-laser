module.exports = {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      fontFamily: { sans: ['"Segoe UI Variable"', '"Segoe UI"', 'Inter', 'system-ui', 'sans-serif'] },
      boxShadow: {
        node: '0 1px 2px rgba(15,23,42,.06), 0 6px 18px rgba(15,23,42,.07)',
        panel: '0 1px 2px rgba(15,23,42,.06), 0 10px 30px rgba(15,23,42,.10)'
      }
    }
  },
  plugins: []
}

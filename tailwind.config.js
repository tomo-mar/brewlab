/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ["./index.html", "./app.js", "./storage.js", "./gist-sync.js", "./ai-import.js"],
  theme: {
    extend: {
      colors: {
        espresso: {
          50: '#FAF7F5',
          100: '#F2EBE5',
          200: '#E3D5CA',
          300: '#CBB29E',
          400: '#A68369',
          500: '#855E42',
          600: '#6B4831',
          700: '#523624',
          800: '#3E2723',
          900: '#271714',
        },
        ambercraft: '#D97706',
      },
      fontFamily: {
        sans: ['"Noto Sans JP"', '"Hiragino Kaku Gothic ProN"', 'Roboto', 'sans-serif'],
        mono: ['"Roboto Mono"', 'ui-monospace', 'SFMono-Regular', 'monospace'],
      }
    }
  },
  plugins: []
};

/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,jsx,ts,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['"Plus Jakarta Sans"', 'Inter', '"Noto Sans Devanagari"', '"Noto Sans Telugu"', 'system-ui', 'sans-serif'],
        mono: ['"JetBrains Mono"', 'ui-monospace', 'SFMono-Regular', 'monospace'],
      },
      colors: {
        obsidian: '#101010',
        sidebar: '#191919',
        card: '#242424',
        surface: '#1F1F1F',
        elevated: '#2C2C2C',
        gold: {
          DEFAULT: '#D6B77B',
          hover: '#E2C896',
          dim: '#A88E5B',
          soft: 'rgba(214, 183, 123, 0.14)',
        },
        cream: '#F5F1E8',
        muted: '#A5A5A5',
        ok: '#4ADE80',
        warn: '#FBBF24',
        bad: '#F87171',
      },
      boxShadow: {
        obsidian: '0 2px 12px rgba(0, 0, 0, 0.35)',
      },
    },
  },
  plugins: [],
};

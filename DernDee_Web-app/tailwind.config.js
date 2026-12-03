/** @type {import('tailwindcss').Config} */
export default {
  darkMode: 'class',
  content: [
    "./apps/**/*.{html,js,ts,jsx,tsx}",
    "./shared/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      fontFamily: {
        sans: ['Prompt', 'Noto Sans Thai', '-apple-system', 'BlinkMacSystemFont', 'sans-serif'],
      },
    },
  },
  plugins: [],
}

/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  darkMode: "class",
  theme: {
    extend: {
      colors: {
        vault: {
          50: "#f4f7fa",
          100: "#e6edf4",
          200: "#cbdae8",
          300: "#a3bcd4",
          500: "#3f6491",
          600: "#33557f",
          700: "#2b4a6f",
          800: "#1e3350",
          900: "#152538",
          950: "#0c1624",
        },
      },
    },
  },
  plugins: [],
};

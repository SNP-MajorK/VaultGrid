/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        vault: {
          50: "#f4f7fa",
          100: "#e6edf4",
          700: "#2b4a6f",
          800: "#1e3350",
          900: "#152538",
        },
      },
    },
  },
  plugins: [],
};

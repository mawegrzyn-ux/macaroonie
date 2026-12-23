import plugin from 'tailwindcss/plugin'
import palette from 'tailwindcss/colors'

// A palette family the office draws in its own shades: red is late, amber is
// due, green and emerald are done (index.css, :root[data-office]). Each shade
// falls back to Tailwind's own, so the phone app and the installer keep theirs.
const status = (family, role) => Object.fromEntries(Object.entries(palette[family]).map(([shade, hex]) => [
  shade, 'rgb(var(--' + role + '-' + shade + ', ' + [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16)).join(' ') + ') / <alpha-value>)',
]))

/** @type {import('tailwindcss').Config} */
export default {
  // src/demo is the kiosk designer demo's (vite.demo.config.js reads it).
  content: ['./index.html', './src/**/*.{js,jsx}', '!./src/demo/**'],
  theme: {
    extend: {
      colors: {
        page:       'hsl(var(--page))',
        // What the page lies on, and what a designer shows its preview on. In
        // the office the page is a white tray on it; elsewhere they are one.
        ground:     'hsl(var(--ground, var(--page)) / <alpha-value>)',
        border:     'hsl(var(--border))',
        background: 'hsl(var(--background))',
        card:       'hsl(var(--background))',
        foreground: 'hsl(var(--foreground))',
        primary: {
          DEFAULT:    'hsl(var(--primary))',
          foreground: 'hsl(var(--on-primary, var(--primary-foreground)) / <alpha-value>)',
        },
        red:     status('red', 'late'),
        amber:   status('amber', 'due'),
        green:   status('green', 'done'),
        emerald: status('emerald', 'done'),
        muted: {
          DEFAULT:    'hsl(var(--muted))',
          foreground: 'hsl(var(--muted-foreground))',
        },
        accent: {
          DEFAULT:    'hsl(var(--accent))',
          foreground: 'hsl(var(--accent-foreground))',
        },
        destructive: {
          DEFAULT:    'hsl(var(--destructive))',
          foreground: 'hsl(var(--destructive-foreground))',
        },
      },
      // The words' own primary: the theme colour darkened until it reads on
      // white, in the office (index.css); the theme colour itself elsewhere.
      // <alpha-value> is needed on a variable with a fallback: without it
      // Tailwind leaves out text-primary/70 and the like, without a word.
      textColor: {
        primary: {
          DEFAULT:    'hsl(var(--primary-ink, var(--primary)) / <alpha-value>)',
          foreground: 'hsl(var(--on-primary, var(--primary-foreground)) / <alpha-value>)',
        },
      },
      // A line in the theme colour, which in the office still shows when that
      // colour is close to white (officeColours().edge).
      borderColor: {
        primary: 'hsl(var(--primary-edge, var(--primary)) / <alpha-value>)',
      },
      // Sizes and corners the office sets for itself (index.css,
      // :root[data-office], docs/OFFICE_UI.md). Each falls back to Tailwind's
      // own value, so the phone app and the installer are as they were.
      fontSize: {
        xs:   ['var(--text-xs, 0.75rem)',    { lineHeight: 'var(--text-xs-line, 1rem)' }],
        sm:   ['var(--text-sm, 0.875rem)',   { lineHeight: 'var(--text-sm-line, 1.25rem)' }],
        base: ['var(--text-base, 1rem)',     { lineHeight: 'var(--text-base-line, 1.5rem)' }],
        lg:   ['var(--text-lg, 1.125rem)',   { lineHeight: 'var(--text-lg-line, 1.75rem)' }],
      },
      fontWeight: {
        medium:   'var(--weight-medium, 500)',
        semibold: 'var(--weight-semibold, 600)',
      },
      borderRadius: {
        DEFAULT: 'var(--radius-box, 0.25rem)',
        lg: 'var(--radius)',
        md: 'calc(var(--radius) - 2px)',
        sm: 'calc(var(--radius) - 4px)',
        xl: 'var(--radius-xl, 0.75rem)',
        '2xl': 'var(--radius-2xl, 1rem)',
      },
    },
  },
  plugins: [
    // `notouch:` applies only on non-touch devices. main.jsx sets
    // <html data-touch> when navigator.maxTouchPoints > 0 (the same IS_TOUCH
    // test AppShell uses), so this matches AppShell's sidebar behaviour
    // exactly. Main use: `max-lg:notouch:pl-14` reserves room for the
    // floating hamburger, which only exists on non-touch screens below lg
    // (touch devices get a dedicated burger rail instead).
    // `touch:` is the other half: only on touch devices. Main use:
    // `touch:max-[700px]:bottom-[4.5rem]` lifts something pinned to the foot
    // of a page above the floating Mobile view button, which shows on touch
    // screens up to 700px wide (MobileViewToggle.jsx).
    plugin(({ addVariant }) => {
      addVariant('notouch', ':root:not([data-touch]) &')
      addVariant('touch', ':root[data-touch] &')
      // `office:` applies only in the office (AppShell puts data-office on
      // <html>, index.css): how the kit's parts (components/kit) look there
      // while the phone app, which shares them, keeps its look.
      addVariant('office', ':root[data-office] &')
    }),
  ],
}

# Design System: The Cinematic Stage & Resonance Archive
**Project:** Aniket Patel & Band — Complete Premium Redesign  
**Version:** 2026.1  
**Aesthetic:** Live Music × Concert Cinema × Editorial Heritage × Event Experience  

---

## 1. Core Brand Identity & Art Direction

The visual identity for **Aniket Patel & Band** moves away from generic wedding musician templates, clichéd mandalas, neon purple gradients, and bloated SaaS UI cards. 

Instead, it embodies the visceral presence of standing in front of an electrified concert stage:
- **Atmosphere:** Deep theatrical stage black punctuated by warm tungsten spotlights, velvety burgundy textiles, burnished gold accents, and warm ivory typography.
- **Rhythm & Cadence:** Alternating high-voltage concert explosion scenes with intimate editorial monograph pauses.
- **Craftsmanship:** Hairline precision, concert-poster typography hierarchy, tactile grain texture, and fluid motion inspired by audio waveforms.
- **Authority:** 10+ Years, 1000+ Shows across Ahmedabad and India, presented not as corporate boasts but as a curated archive of unforgettable nights.

---

## 2. Color Palette & Material Tokens

The palette is derived directly from Aniket's real concert photography, stage lighting, and royal textile drapery.

### Base Canvas
- **`--bg-stage-black` (`#080808`):** Deepest theatrical abyss, used for full-bleed hero and cinematic acts.
- **`--bg-stage-charcoal` (`#111111`):** Subtle surface tone for elevated containers and interactive cards.
- **`--bg-stage-elevated` (`#181818`):** Focused card surface with subtle radial highlight simulating top-stage light.
- **`--bg-editorial-ivory` (`#f6f2ea`):** Warm parchment canvas used for the calm editorial chapters and booking contrast.
- **`--bg-editorial-card` (`#ede8de`):** Secondary editorial tone.

### Accents & Highlights
- **`--accent-amber` (`#d9913b`):** The signature warm tungsten spotlight. Used for primary CTAs, active badges, and highlights.
- **`--accent-amber-glow` (`rgba(217, 145, 59, 0.25)`): Soft outer bloom for spotlight focus.
- **`--accent-gold` (`#c8aa76`):** Burnished champagne gold for fine border hairlines, subheadings, and icons.
- **`--accent-burgundy` (`#5c1322`):** Deep royal velvet wine, representing performance curtains and royal heritage.
- **`--accent-burgundy-soft` (`rgba(92, 19, 34, 0.35)`): Subtle atmospheric tint for badges and mood selectors.
- **`--accent-smoke` (`#192938`):** Midnight blue/smoke stage haze.

### Typography Colors
- **`--text-primary` (`#f8f6f0`):** High-contrast warm ivory for maximum legibility on dark backgrounds (Contrast Ratio > 15:1).
- **`--text-muted` (`#a8a092`):** Muted champagne-taupe for metadata, captions, and secondary copy (Contrast Ratio > 5.5:1).
- **`--text-dim` (`#6c665d`):** Fine details, timestamps, and inactive track indicators.
- **`--text-dark` (`#111111`):** Ink black text on ivory parchment chapters.
- **`--text-dark-muted` (`#55514a`):** Secondary text on ivory parchment chapters.

### Hairlines & Borders
- **`--border-hairline-dark` (`rgba(248, 246, 240, 0.12)`): Fine 1px stage wire separator.
- **`--border-hairline-gold` (`rgba(200, 170, 118, 0.35)`): Accent framing.
- **`--border-hairline-light` (`rgba(17, 17, 17, 0.14)`): Fine separator on parchment.

### Semantic Status Colors (Booking System)
- **`--status-available` (`#6ba97c`):** Date available for enquiry.
- **`--status-booked` (`#c4604c`):** Date reserved/confirmed.
- **`--status-blocked` (`#8f7c4a`):** Date unavailable.

---

## 3. Typography Hierarchy

The typographic system pairs an expressive, high-fashion display serif with an authoritative condensed sans and a modern legible grotesque.

### Font Families
- **Display Serif:** `"Playfair Display"`, `"Cormorant Garamond"`, Georgia, serif.
  - Used for concert headlines, emotional act titles, pull quotes, and hero statements.
- **Condensed Display Sans:** `"Barlow Condensed"`, `"Oswald"`, sans-serif.
  - Used for category tags, act numbering (`ACT 01`), track numbers, buttons, and navigation.
- **Interface / Body Sans:** `"DM Sans"`, `"Inter"`, system-ui, sans-serif.
  - Used for lede paragraphs, form controls, calendar labels, and long-form descriptions.
- **Data / Tabular:** Tabular lining numerals for counters and date pickers.

### Type Scale
- **`--type-display-hero`:** `clamp(3.8rem, 9.5vw, 9.2rem)` | Line-height: `0.84` | Tracking: `-0.035em` | Weight: `600`
- **`--type-display-section`:** `clamp(2.8rem, 6.2vw, 6.5rem)` | Line-height: `0.9` | Tracking: `-0.03em` | Weight: `500`
- **`--type-headline`:** `clamp(2.0rem, 3.8vw, 3.6rem)` | Line-height: `1.05` | Tracking: `-0.02em` | Weight: `500`
- **`--type-subhead`:** `clamp(1.2rem, 1.8vw, 1.6rem)` | Line-height: `1.3` | Tracking: `0.02em` | Weight: `400`
- **`--type-lede`:** `clamp(1.05rem, 1.4vw, 1.25rem)` | Line-height: `1.65` | Weight: `400`
- **`--type-body`:** `1rem (16px)` | Line-height: `1.6` | Weight: `400`
- **`--type-caps-label`:** `0.78rem (12.5px)` | Letter-spacing: `0.16em` | Text-transform: `uppercase` | Weight: `600`

---

## 4. Layout & Grid Architecture

### Container Widths
- **Shell Standard:** `min(1360px, calc(100vw - 48px))`
- **Shell Narrow (Editorial/Story):** `min(980px, calc(100vw - 48px))`
- **Shell Full-Bleed (Hero & Filmstrip):** `100vw` with internal gutters

### Breakpoints
- **Desktop Wide:** `1440px+`
- **Laptop / Desktop:** `1024px – 1439px`
- **Tablet:** `768px – 1023px`
- **Mobile Standard:** `390px – 767px`
- **Mobile Compact:** `< 390px`

### Section Padding
- **Desktop Sections:** `clamp(96px, 10vw, 160px) 0`
- **Mobile Sections:** `clamp(64px, 12vw, 88px) 0`

---

## 5. UI Components

### Buttons & Interactive Controls
- **Primary Stage Button (`.button--amber`):** Tungsten amber fill (`#d9913b`), stage black text (`#080808`), subtle 1px border. Hover: `-3px` translateY, soft spotlight glow.
- **Secondary Cinema Button (`.button--outline`):** Transparent fill, 1px gold/ivory hairline border, ivory text. Hover: fills with ivory, text flips to ink.
- **Editorial Paper Button (`.button--paper`):** Ivory fill on dark chapters, ink text.
- **Magnetic Interaction:** On desktop pointers, primary buttons exhibit subtle magnetic attraction (`max 6px` offset) on mouse approach.
- **Minimum Touch Targets:** `48px × 48px` minimum bounding box on all mobile and interactive targets.

### The Stage Navigation
- **Initial State:** 100% transparent overlay resting over the cinematic hero.
- **Scrolled State:** Transition to compact blurred dark bar (`rgba(8, 8, 8, 0.92)`, `backdrop-filter: blur(20px)`, `1px solid rgba(248, 246, 240, 0.1)`).
- **Mobile Navigation:** High-fashion full-screen drawer with stage typography, artist portrait, quick contact, and direct booking trigger.
- **Mobile Floating Pill:** Discreet sticky `BOOK ANIKET ↗` pill pinned to bottom-center of viewport, auto-hiding when the Backstage Booking Desk is in view.

### The Sound (Acoustic Mood Selector)
- Interactive tabs for: **Retro Bollywood**, **Sufi Mysticism**, **Urdu Ghazal**, **Unplugged Intimacy**, **Peppy Contemporary**, and **Garba Night**.
- Selecting a mood updates:
  - Background lighting ambiance and accent tone.
  - Curated musical descriptor and evocative lyrics/tagline.
  - Featured live audio snippet / performance video card.

### Visual Archive & Horizontal Filmstrip Rail
- High-craft performance rail featuring real gig photography and videos.
- Filmstrip sprocket/counter indicators (`01 / 09`, etc.).
- Video cards featuring custom circular play triggers (`▶ PLAY`).
- Photo cards opening the accessible high-resolution lightbox with keyboard navigation (`ArrowLeft`, `ArrowRight`, `Escape`).
- Smooth touch-swipe and drag support with visual progress tracking.

### Performance Reel Theatre Mode
- Dedicated cinematic modal with darkened backdrop (`rgba(0, 0, 0, 0.94)`).
- Escape key and backdrop click dismissal.
- Native keyboard focus trapping and aria-modal attributes.

### 1000+ Nights Story Chapters
- Sticky visual canvas on desktop: left column scrolls through performance categories (Imperial Weddings, Corporate Galas, Private Arenas, Navratri Garba), while the right stage dynamically reveals the matching real photo.
- Degrades into a clean vertical masonry stack on mobile.

### Backstage Desk (5-Step Booking Experience)
- Step 1: **Occasion / Celebration** (Weddings, Corporate, Private, Anniversaries, Garba, Cultural, Clubs).
- Step 2: **Date & Live Availability** (Month/year calendar hooked to Supabase Edge Functions with real-time available/booked indicators and roving tabindex).
- Step 3: **Event City / Venue Location**.
- Step 4: **Client Contact Information** (Name, Phone, Email).
- Step 5: **Custom Repertoire & Celebration Notes**.
- Instant feedback validation, honeypot spam protection, and accessible confirmation card with booking reference summary.

### Audience Voices (Documentary Testimonials)
- Real customer reaction videos (`customer-feedback-01` to `03`) presented in documentary editorial film-strip cards with direct playback modal.

### Creative Family (Academies)
- Distinctive dual cards for **Suket Music Academy** and **Suket Dance Academy** with verified Instagram links.

---

## 6. Motion & Animation Tokens

Motion is purposeful, rhythmic, and never blocks user interaction.
- **Micro-Interactions (Hover, Focus):** `140ms – 220ms` | `cubic-bezier(0.2, 0.8, 0.2, 1)`
- **Interface Transitions (Drawer, Tabs, Modals):** `300ms – 420ms` | `cubic-bezier(0.22, 1, 0.36, 1)`
- **Cinematic Reveals & Scene Cuts:** `600ms – 850ms` | `cubic-bezier(0.16, 1, 0.3, 1)`
- **Prefers-Reduced-Motion:** Strictly respected; animations zeroed out, immediate states applied.

---

## 7. Accessibility & Performance Guardrails

- **WCAG 2.1 AA Compliance:** Minimum contrast ratio 4.5:1 for body copy, 3:1 for large display headers.
- **Keyboard Navigation:** Full focus rings (`outline: 2px solid var(--accent-amber); outline-offset: 4px`), focus trapping inside modals, Escape key handlers.
- **Zero Heavy WebGL:** All effects built using high-performance CSS GPU transforms, SVG filters, and IntersectionObservers.
- **Content Security Policy:** Strict adherence to zero inline scripts, zero inline styles, zero unauthorized origins.

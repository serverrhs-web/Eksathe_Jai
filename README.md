# Eksathe Jai — AIUB Ride Share

A responsive campus ride-sharing web application for students from AIUB, NSU, IUB, UIU, and other Dhaka universities.

## Features
- **Authentication & Verification**: Google Sign-In and Email/Password authentication via Firebase Authentication, with email verification enforced before publishing, accepting, chatting, or reviewing rides.
- **Ride Discovery & Publishing**: Real-time Firestore ride listings (`rides`), gender-preference & university filters, route distance/ETA calculation, and interactive pickup/destination map selection.
- **Private Contact & Live Chat**: Contact phone/WhatsApp details are stored privately in `rideContacts` and `bookings`, unlocked only between the ride owner and accepted partner alongside real-time booking chat (`messages`) and notifications (`notifications`).
- **Ratings & Profiles**: Split public profiles (`publicProfiles`) and private owner PII (`users`), with post-trip reviews (`reviews`) unlocked once a ride closes.
- **Google Maps Platform Integration**: Interactive maps via Maps JavaScript API (`AdvancedMarkerElement`), routing via Routes API v2 (`/api/route`), geocoding/reverse-geocoding via Geocoding API v4 (`/api/geocode`, `/api/reverse-geocode`), and pickup weather forecasts via Weather API (`/api/weather`).

## Firebase Configuration & Security Rules
- Firebase configuration is loaded from `/firebase-applet-config.json` (project `smiling-arcadia-rdrm3`, Firestore database `ai-studio-eksathejai-71e24364-27f3-492b-8cee-ce50fa66f633`).
- Strict Firestore security rules live in `/firestore.rules` (enforcing PII isolation, verified-user writes, field allowlists, immutable timestamps/ownership, terminal state locking, and query-scoped reads).
- Lint rules with `npm run lint` before deploying changes to `/firestore.rules`.

## Local Development & Deployment
1. Configure environment variables in `.env` based on `/.env.example` (`GOOGLE_MAPS_API_KEY`, optional `WHATSAPP_BASE_URL`).
2. Install dependencies: `npm install`
3. Start the server on port `3000`: `npm start` (or `npm run dev`)

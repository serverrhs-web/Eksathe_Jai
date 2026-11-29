# Eksathe Jai — Firebase Ride Share (AIUB)

A responsive, single-page ride-sharing starter for students from AIUB, NSU, IUB and UIU, covering Dhaka-area pickup and destination locations.

## Included
- Login-first flow: users must sign in (Google or email/password, with sign-in / create-account tabs) before they can see or use anything. Logging out returns to the login screen.
- Firestore ride publishing, live ride listing, filtering and own-ride management.
- Real-time sync (onSnapshot): every signed-in member sees new, closed and deleted rides instantly without refreshing, plus a "Live records" page with live counts and the full ride history.
- Ride close: after reaching the destination the driver taps "Reached · Close ride"; the ride is marked closed, removed from Available rides, and kept in My rides as "Trip completed".
- Pickup and destination dropdowns include AIUB Kuratoli, NSU Bashundhara, IUB Bashundhara, UIU Madani Avenue, Bailey Road, and other Dhaka locations. The same list is used for both pickup and destination.
- Responsive layout.
- Firestore security rules.

## 1. Create Firebase project
1. Open https://console.firebase.google.com/ and create a project.
2. Add a Web App from Project Overview.
3. Copy the Firebase web configuration.
4. Open `index.html` and replace the `YOUR_...` values in `firebaseConfig`.

## 2. Enable authentication
Firebase Console → Build → Authentication → Get started:
- Enable Google provider.
- Enable Email/Password provider.
- Add your deployed domain under Authentication → Settings → Authorized domains.

Google sign-in requires a browser environment and an authorized domain. Do not open the file directly with `file://`.

## 3. Create Firestore
Firebase Console → Build → Firestore Database → Create database.
Then open Rules and paste the contents of `firestore.rules`, and publish.

## 4. Run locally
Use VS Code Live Server, or from this folder run:
`python -m http.server 5500`
Then open http://localhost:5500

## 5. Deploy
Deploy the folder to Netlify, Firebase Hosting, or another static host. Add the deployed hostname to Firebase Authentication's authorized domains.

## Important production notes
- Firebase web config is intended to be public; Firestore rules are the security boundary. Never put service-account credentials in browser code.
- This starter accepts regular Gmail/Google accounts. It does not yet prove that a user is an AIUB student. If access must be restricted to AIUB students, add a student-ID verification workflow and have a trusted admin approve accounts before ride publishing.
- The current “Request seat” action opens an email request to the ride poster; it is not an in-app booking/seat reservation. A production booking workflow should use a Cloud Function/transaction to prevent double booking.
- The reference site could not be loaded in this environment, so this is a functionally similar branded implementation, not a verified pixel-for-pixel clone.


## Firebase configuration integrated
The supplied Firebase Web App configuration is now inserted in `index.html` for project `eksathe-jai-with-wizard`.

Before using authentication and rides:
1. In Firebase Console → Authentication → Sign-in method, enable Google and Email/Password.
2. In Authentication → Settings → Authorized domains, add your deployed domain (and `localhost` for local testing if needed).
3. Create/enable Cloud Firestore.
4. Publish the included `firestore.rules` in Firestore → Rules.
5. Serve the site using Live Server or a hosting provider; do not open it with `file://`.

The web configuration (including `apiKey`) is client-side configuration, not a service-account secret. Keep Firestore rules and Authentication controls properly configured. The current women-only matching in this starter is prototype-level and should not be treated as secure verification until enforced with trusted server-side identity/profile checks.

## Driver contact details (updated)
When publishing a ride, the driver must provide a contact phone number and may provide a separate WhatsApp number. If the WhatsApp field is left blank, the contact phone number is used for WhatsApp. Other signed-in users see **Call** and **WhatsApp** actions on the ride card, plus the existing email-based **Request seat** action. Existing rides created before this update will not have contact buttons until the driver republishes them with contact details.

Phone numbers are displayed to signed-in members who can view rides. Drivers should only publish a number they are comfortable sharing with the Eksathe Jai community.


## University and location updates
- Added United International University (UIU) to the student community labels and page copy.
- Added campus locations for AIUB (Kuratoli), NSU (Bashundhara), IUB (Bashundhara), and UIU (Madani Avenue).
- Added Bailey Road as a selectable pickup and destination location.
- All these locations are available in both ride search and ride publishing because both dropdowns use the shared location list.

## University and ride discovery filters

The ride form now supports AIUB, NSU, IUB, UIU, AUST, East West University, BRAC University, MIST, BUP, UAP and BUBT, plus a manual institute entry. Pickup and destination each include an “Other / Enter manually” option. Ride listings can be filtered by university/institute, female driver only, and travel date; “All dates” clears the date restriction. New ride documents save `university` and `driverGender` alongside the existing ride fields. Older ride documents remain readable; rides without these fields appear as “Institute not specified” and will not match the female-only filter.


## Animated background (sign-in screen only)
The sign-in screen has a full-screen animated day scene (sky, sun, drifting clouds, birds, scrolling hills, moving road and a driving car). It is pure CSS/SVG with no extra files or libraries.
Inside the app there is no animation: the scene objects are hidden and only the scene's sky colours remain as a plain, still background, with dark high-contrast panels on top so text stays readable.
Animations are also switched off for users who enable "reduce motion" on their device. The mode switch happens in `showAuth()` / `showApp()` by toggling `mode-auth` / `mode-app` on `<body>`; the styles are the "Animated background scene" block at the end of the `<style>` in `index.html`.

## Map features added (only these were added; nothing else was changed)
- Satellite maps (Esri imagery, no API key) with a destination close-up; route + alternative roads (OSRM), travel time and ETA from the ride's date/time, weather at pickup (Open-Meteo).
- **Pick on satellite map** buttons for pickup and destination (tap or drag the pin; reverse geocoding by OpenStreetMap Nominatim).
- Alternative roads preview opens automatically once pickup and destination are both set; the selected road is saved on the ride.
- Live location (blue dot) on the preview map, the map picker and the ride's route window.
- `firestore.rules` is the original, simple version that matches this `index.html`. (The previous rules file in this folder required fields such as `womenOnly` that this page never writes, which blocks publishing and reading rides.) Publish it in Firebase → Firestore → Rules.

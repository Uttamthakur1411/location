# Locally — India Location Finder

A small Node.js app for finding an Indian location with browser GPS or by
selecting a state, city, and locality.

## Run locally

1. Install Node.js 18 or newer.
2. From this folder, run `npm start` (in Windows PowerShell, use `npm.cmd start`).
3. Open `http://localhost:3000`.

No npm packages are required. GPS works on localhost and on HTTPS deployments;
other network addresses need HTTPS for browser location permission.

City lists come from CountriesNow. Address lookup, locality suggestions, nearby
shops and services, and the interactive map use OpenStreetMap, so those
features need an internet connection. Drag the map pin or click the map to
choose an exact spot, then filter nearby places within 1, 2, or 5 km. Place
coverage depends on OpenStreetMap data. GPS is only requested after the user
presses the location button, and the app does not store location data.

Run the backend tests with `npm test` (in Windows PowerShell, use `npm.cmd test`).

## Deploy on Render

The Render Blueprint is in `render.yaml`. This project is in the
`OneDrive/Desktop/Location` subdirectory of its Git repository, so when creating
a Blueprint in Render, set the Blueprint file path to
`OneDrive/Desktop/Location/render.yaml`. The Blueprint sets the service root
directory, Node build/start commands, health check, and Singapore region.

Only publish this project directory to the connected Git repository; do not
include unrelated files from the parent directory. Once the project is committed
and pushed, create or sync the Blueprint in Render. The included configuration
uses Render's free plan, which may spin down after inactivity and take longer to
respond on the first request.

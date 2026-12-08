const http = require("node:http");
const fs = require("node:fs/promises");
const path = require("node:path");
const { URL } = require("node:url");

const publicDirectory = path.join(__dirname, "public");
const states = [
  "Andhra Pradesh",
  "Arunachal Pradesh",
  "Assam",
  "Bihar",
  "Chhattisgarh",
  "Goa",
  "Gujarat",
  "Haryana",
  "Himachal Pradesh",
  "Jharkhand",
  "Karnataka",
  "Kerala",
  "Madhya Pradesh",
  "Maharashtra",
  "Manipur",
  "Meghalaya",
  "Mizoram",
  "Nagaland",
  "Odisha",
  "Punjab",
  "Rajasthan",
  "Sikkim",
  "Tamil Nadu",
  "Telangana",
  "Tripura",
  "Uttar Pradesh",
  "Uttarakhand",
  "West Bengal",
  "Andaman and Nicobar Islands",
  "Chandigarh",
  "Dadra and Nagar Haveli and Daman and Diu",
  "Delhi",
  "Jammu and Kashmir",
  "Ladakh",
  "Lakshadweep",
  "Puducherry",
];
const mimeTypes = {
  ".css": "text/css; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
};

function sendJson(response, statusCode, payload) {
  response.writeHead(statusCode, {
    "Cache-Control": "no-store",
    "Content-Type": "application/json; charset=utf-8",
  });
  response.end(JSON.stringify(payload));
}

async function fetchJson(fetchImpl, url, options = {}) {
  const { timeoutMs = 8000, ...fetchOptions } = options;
  const response = await fetchImpl(url, {
    ...fetchOptions,
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!response.ok) {
    throw new Error(`Location service returned ${response.status}`);
  }
  return response.json();
}

function cityFromAddress(address) {
  return (
    address.city ||
    address.town ||
    address.village ||
    address.municipality ||
    address.city_district ||
    address.county ||
    address.suburb ||
    ""
  );
}

function localityFromAddress(address) {
  return (
    address.suburb ||
    address.neighbourhood ||
    address.residential ||
    address.hamlet ||
    address.quarter ||
    address.village ||
    ""
  );
}

function distanceBetween(lat1, lon1, lat2, lon2) {
  const radians = (degrees) => (degrees * Math.PI) / 180;
  const latitudeDelta = radians(lat2 - lat1);
  const longitudeDelta = radians(lon2 - lon1);
  const haversine =
    Math.sin(latitudeDelta / 2) ** 2 +
    Math.cos(radians(lat1)) * Math.cos(radians(lat2)) * Math.sin(longitudeDelta / 2) ** 2;
  return Math.round(6371000 * 2 * Math.atan2(Math.sqrt(haversine), Math.sqrt(1 - haversine)));
}

function nearbyCategory(tags) {
  if (tags.shop) return "shops";
  if (["restaurant", "cafe", "fast_food", "food_court", "bar"].includes(tags.amenity)) return "food";
  if (["pharmacy", "clinic", "hospital", "doctors", "dentist"].includes(tags.amenity)) return "health";
  if (["bank", "atm", "fuel", "post_office", "police"].includes(tags.amenity)) return "services";
  return "";
}

async function handleApi(requestUrl, response, fetchImpl) {
  if (requestUrl.pathname === "/api/states" && requestUrl.search === "") {
    return sendJson(response, 200, { states });
  }

  if (requestUrl.pathname === "/api/cities") {
    const state = requestUrl.searchParams.get("state")?.trim();
    if (!state || !states.includes(state)) {
      return sendJson(response, 400, { error: "Select a valid Indian state or union territory." });
    }

    try {
      const result = await fetchJson(
        fetchImpl,
        "https://countriesnow.space/api/v0.1/countries/state/cities",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ country: "India", state }),
        },
      );
      if (result.error || !Array.isArray(result.data)) {
        throw new Error("The city list is currently unavailable.");
      }
      return sendJson(response, 200, { cities: result.data });
    } catch (error) {
      return sendJson(response, 502, {
        error: "Could not load cities right now. Please try again.",
      });
    }
  }

  if (requestUrl.pathname === "/api/geocode") {
    const state = requestUrl.searchParams.get("state")?.trim();
    const city = requestUrl.searchParams.get("city")?.trim();
    if (!state || !states.includes(state) || !city || city.length > 100) {
      return sendJson(response, 400, { error: "Select a valid state and city." });
    }

    const search = new URL("https://nominatim.openstreetmap.org/search");
    search.searchParams.set("q", `${city}, ${state}, India`);
    search.searchParams.set("countrycodes", "in");
    search.searchParams.set("format", "jsonv2");
    search.searchParams.set("addressdetails", "1");
    search.searchParams.set("limit", "1");

    try {
      const results = await fetchJson(fetchImpl, search, {
        headers: { "User-Agent": "LocationFinder/1.0 (location lookup)" },
      });
      if (!Array.isArray(results) || !results.length) {
        return sendJson(response, 404, { error: "Could not find this city on the map." });
      }
      const latitude = Number(results[0].lat);
      const longitude = Number(results[0].lon);
      if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) {
        throw new Error("The city lookup returned invalid coordinates.");
      }
      return sendJson(response, 200, {
        latitude,
        longitude,
        address: results[0].display_name || `${city}, ${state}, India`,
      });
    } catch (error) {
      return sendJson(response, 502, { error: "Could not find this city on the map right now." });
    }
  }

  if (requestUrl.pathname === "/api/nearby") {
    const latitude = Number(requestUrl.searchParams.get("lat"));
    const longitude = Number(requestUrl.searchParams.get("lon"));
    const radius = Number(requestUrl.searchParams.get("radius") || 2000);
    if (
      !Number.isFinite(latitude) ||
      !Number.isFinite(longitude) ||
      latitude < -90 ||
      latitude > 90 ||
      longitude < -180 ||
      longitude > 180 ||
      ![1000, 2000, 5000].includes(radius)
    ) {
      return sendJson(response, 400, { error: "Choose valid coordinates and a supported search radius." });
    }

    const query = [
      "[out:json][timeout:12];",
      "(",
      `nwr(around:${radius},${latitude},${longitude})["name"]["shop"];`,
      `nwr(around:${radius},${latitude},${longitude})["name"]["amenity"~"restaurant|cafe|fast_food|food_court|bar|pharmacy|clinic|hospital|doctors|dentist|bank|atm|fuel|post_office|police"];`,
      ");",
      "out tags 120 center;",
    ].join("");

    try {
      const result = await fetchJson(
        fetchImpl,
        "https://overpass-api.de/api/interpreter",
        {
          method: "POST",
          headers: {
            "Content-Type": "application/x-www-form-urlencoded",
            "User-Agent": "LocallyLocationFinder/1.0 (nearby places lookup)",
          },
          body: `data=${encodeURIComponent(query)}`,
          timeoutMs: 16000,
        },
      );
      if (!Array.isArray(result.elements)) {
        throw new Error("The nearby places service returned an invalid response.");
      }

      const places = result.elements
        .map((element) => {
          const tags = element.tags || {};
          const category = nearbyCategory(tags);
          const placeLatitude = Number(element.lat ?? element.center?.lat);
          const placeLongitude = Number(element.lon ?? element.center?.lon);
          if (!category || !Number.isFinite(placeLatitude) || !Number.isFinite(placeLongitude)) {
            return null;
          }
          const categoryLabel = {
            shops: "Shop",
            food: "Food & drink",
            health: "Health",
            services: "Service",
          }[category];
          const name = tags["name:en"] || tags.name || tags.brand || "";
          return {
            id: `${element.type}/${element.id}`,
            name: name || `${categoryLabel} nearby`,
            category,
            categoryLabel,
            latitude: placeLatitude,
            longitude: placeLongitude,
            distanceMeters: distanceBetween(latitude, longitude, placeLatitude, placeLongitude),
          };
        })
        .filter((place) => place && place.distanceMeters <= radius)
        .sort((a, b) => a.distanceMeters - b.distanceMeters)
        .slice(0, 50);

      return sendJson(response, 200, { places, radius });
    } catch (error) {
      return sendJson(response, 502, {
        error: "Nearby places could not be loaded right now. Please try again.",
      });
    }
  }

  if (requestUrl.pathname === "/api/localities") {
    const state = requestUrl.searchParams.get("state")?.trim();
    const city = requestUrl.searchParams.get("city")?.trim();
    const query = requestUrl.searchParams.get("q")?.trim();
    if (!state || !states.includes(state) || !city || !query || query.length < 2 || query.length > 100) {
      return sendJson(response, 400, {
        error: "Choose a state and city, then enter at least two characters.",
      });
    }

    const search = new URL("https://nominatim.openstreetmap.org/search");
    search.searchParams.set("q", `${query}, ${city}, ${state}, India`);
    search.searchParams.set("countrycodes", "in");
    search.searchParams.set("format", "jsonv2");
    search.searchParams.set("addressdetails", "1");
    search.searchParams.set("limit", "6");

    try {
      const results = await fetchJson(fetchImpl, search, {
        headers: { "User-Agent": "LocationFinder/1.0 (location lookup)" },
      });
      if (!Array.isArray(results)) {
        throw new Error("The locality search returned an invalid response.");
      }
      return sendJson(
        response,
        200,
        {
          localities: results.map((item) => ({
            name: item.name || item.address?.suburb || item.address?.neighbourhood || item.display_name,
            address: item.display_name,
            latitude: Number(item.lat),
            longitude: Number(item.lon),
          })),
        },
      );
    } catch (error) {
      return sendJson(response, 502, {
        error: "Could not search localities right now. Please try again.",
      });
    }
  }

  if (requestUrl.pathname === "/api/reverse") {
    const latitude = Number(requestUrl.searchParams.get("lat"));
    const longitude = Number(requestUrl.searchParams.get("lon"));
    if (
      !Number.isFinite(latitude) ||
      !Number.isFinite(longitude) ||
      latitude < -90 ||
      latitude > 90 ||
      longitude < -180 ||
      longitude > 180
    ) {
      return sendJson(response, 400, { error: "The location coordinates are invalid." });
    }

    const reverse = new URL("https://nominatim.openstreetmap.org/reverse");
    reverse.searchParams.set("lat", String(latitude));
    reverse.searchParams.set("lon", String(longitude));
    reverse.searchParams.set("format", "jsonv2");
    reverse.searchParams.set("addressdetails", "1");
    reverse.searchParams.set("zoom", "16");

    try {
      const result = await fetchJson(fetchImpl, reverse, {
        headers: { "User-Agent": "LocationFinder/1.0 (location lookup)" },
      });
      const address = result.address || {};
      if (
        !address.state ||
        !states.includes(address.state) ||
        !cityFromAddress(address) ||
        (address.country && address.country.toLowerCase() !== "india")
      ) {
        return sendJson(response, 404, {
          error: "Could not identify an Indian state and city for this location. Please choose another spot.",
        });
      }
      return sendJson(response, 200, {
        state: address.state,
        city: cityFromAddress(address),
        locality: localityFromAddress(address),
        address: result.display_name || "",
        latitude,
        longitude,
      });
    } catch (error) {
      return sendJson(response, 502, {
        error: "Could not look up this location right now. Please enter it manually.",
      });
    }
  }

  return sendJson(response, 404, { error: "API endpoint not found." });
}

async function serveStatic(requestUrl, response) {
  const pathname = requestUrl.pathname === "/" ? "/index.html" : requestUrl.pathname;
  let decodedPath;
  try {
    decodedPath = decodeURIComponent(pathname);
  } catch (error) {
    response.writeHead(400);
    response.end("Invalid path");
    return;
  }

  const filePath = path.resolve(publicDirectory, `.${decodedPath}`);
  if (!filePath.startsWith(`${publicDirectory}${path.sep}`)) {
    response.writeHead(403);
    response.end("Forbidden");
    return;
  }

  try {
    const contents = await fs.readFile(filePath);
    response.writeHead(200, {
      "Cache-Control": "no-cache",
      "Content-Type": mimeTypes[path.extname(filePath)] || "application/octet-stream",
      "X-Content-Type-Options": "nosniff",
    });
    response.end(contents);
  } catch (error) {
    response.writeHead(404);
    response.end("Not found");
  }
}

function createServer({ fetchImpl = globalThis.fetch } = {}) {
  return http.createServer(async (request, response) => {
    const requestUrl = new URL(request.url, "http://localhost");
    if (request.method !== "GET") {
      response.writeHead(405, { Allow: "GET" });
      response.end("Method not allowed");
      return;
    }
    if (requestUrl.pathname.startsWith("/api/")) {
      await handleApi(requestUrl, response, fetchImpl);
      return;
    }
    await serveStatic(requestUrl, response);
  });
}

if (require.main === module) {
  const port = Number(process.env.PORT) || 3000;
  createServer().listen(port, "0.0.0.0", () => {
    console.log(`Location Finder is running at http://localhost:${port}`);
  });
}

module.exports = { createServer };

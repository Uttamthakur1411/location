const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const { createServer } = require("../server");

let server;
let baseUrl;
const requestedUrls = [];
const requestedBodies = [];

before(async () => {
  server = createServer({
    fetchImpl: async (url, options) => {
      requestedUrls.push(new URL(url));
      requestedBodies.push(options?.body || "");
      const parsedUrl = new URL(url);
      let payload;
      if (parsedUrl.hostname === "countriesnow.space") {
        payload = { error: false, data: ["Mumbai", "Pune"] };
      } else if (parsedUrl.hostname === "overpass-api.de") {
        payload = {
          elements: [
            {
              type: "node",
              id: 1,
              lat: 12.9784,
              lon: 77.6408,
              tags: { name: "Central Market", shop: "supermarket" },
            },
            {
              type: "way",
              id: 2,
              center: { lat: 12.9794, lon: 77.6408 },
              tags: { name: "Corner Cafe", amenity: "cafe" },
            },
            {
              type: "node",
              id: 3,
              lat: 13.2,
              lon: 77.6408,
              tags: { name: "Far Shop", shop: "convenience" },
            },
          ],
        };
      } else if (parsedUrl.pathname === "/reverse") {
        payload =
          parsedUrl.searchParams.get("lat") === "0"
            ? {
                display_name: "Austin, Texas, United States",
                address: { state: "Texas", city: "Austin", country: "United States" },
              }
            : {
                display_name: "Indiranagar, Bengaluru, Karnataka, India",
                address: {
                  state: "Karnataka",
                  city: "Bengaluru",
                  suburb: "Indiranagar",
                  country: "India",
                },
              };
      } else {
        payload = [
          {
            name: "Indiranagar",
            display_name: "Indiranagar, Bengaluru, Karnataka, India",
            lat: "12.9784",
            lon: "77.6408",
          },
        ];
      }
      return { ok: true, json: async () => payload };
    },
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  await new Promise((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  });
});

test("serves the location finder page", async () => {
  const response = await fetch(baseUrl);
  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-type"), /text\/html/);
  assert.match(await response.text(), /Choose your location/);
});

test("lists Indian states and union territories", async () => {
  const response = await fetch(`${baseUrl}/api/states`);
  const payload = await response.json();
  assert.equal(response.status, 200);
  assert.equal(payload.states.length, 36);
  assert.ok(payload.states.includes("Karnataka"));
  assert.ok(payload.states.includes("Delhi"));
});

test("rejects unknown states instead of querying the city service", async () => {
  const requestCount = requestedUrls.length;
  const response = await fetch(`${baseUrl}/api/cities?state=Unknown`);
  assert.equal(response.status, 400);
  assert.equal(requestedUrls.length, requestCount);
});

test("loads cities for a valid state", async () => {
  const response = await fetch(`${baseUrl}/api/cities?state=Maharashtra`);
  const payload = await response.json();
  assert.equal(response.status, 200);
  assert.deepEqual(payload.cities, ["Mumbai", "Pune"]);
  const request = requestedUrls.at(-1);
  assert.equal(request.hostname, "countriesnow.space");
});

test("geocodes a valid city for map centering", async () => {
  const response = await fetch(`${baseUrl}/api/geocode?state=Karnataka&city=Bengaluru`);
  const payload = await response.json();
  assert.equal(response.status, 200);
  assert.equal(payload.latitude, 12.9784);
  assert.equal(payload.longitude, 77.6408);
  assert.equal(requestedUrls.at(-1).searchParams.get("q"), "Bengaluru, Karnataka, India");
});

test("rejects invalid city geocoding requests", async () => {
  const requestCount = requestedUrls.length;
  const response = await fetch(`${baseUrl}/api/geocode?state=Unknown&city=Bengaluru`);
  assert.equal(response.status, 400);
  assert.equal(requestedUrls.length, requestCount);
});

test("returns nearby shops and services ordered by distance", async () => {
  const response = await fetch(
    `${baseUrl}/api/nearby?lat=12.9784&lon=77.6408&radius=1000`,
  );
  const payload = await response.json();
  assert.equal(response.status, 200);
  assert.equal(payload.radius, 1000);
  assert.deepEqual(payload.places.map((place) => place.name), ["Central Market", "Corner Cafe"]);
  assert.equal(payload.places[0].category, "shops");
  assert.equal(payload.places[0].distanceMeters, 0);
  assert.equal(requestedUrls.at(-1).hostname, "overpass-api.de");
  assert.match(decodeURIComponent(requestedBodies.at(-1)), /out tags 120 center;/);
});

test("rejects unsupported nearby search radii", async () => {
  const requestCount = requestedUrls.length;
  const response = await fetch(
    `${baseUrl}/api/nearby?lat=12.9784&lon=77.6408&radius=25000`,
  );
  assert.equal(response.status, 400);
  assert.equal(requestedUrls.length, requestCount);
});

test("returns locality suggestions with coordinates", async () => {
  const response = await fetch(
    `${baseUrl}/api/localities?state=Karnataka&city=Bengaluru&q=Indiranagar`,
  );
  const payload = await response.json();
  assert.equal(response.status, 200);
  assert.equal(payload.localities[0].name, "Indiranagar");
  assert.equal(payload.localities[0].latitude, 12.9784);
});

test("rejects invalid coordinates before reverse geocoding", async () => {
  const requestCount = requestedUrls.length;
  const response = await fetch(`${baseUrl}/api/reverse?lat=91&lon=0`);
  assert.equal(response.status, 400);
  assert.equal(requestedUrls.length, requestCount);
});

test("reverse geocodes coordinates to a city, state, and locality", async () => {
  const response = await fetch(`${baseUrl}/api/reverse?lat=12.97&lon=77.64`);
  const payload = await response.json();
  assert.equal(response.status, 200);
  assert.equal(payload.city, "Bengaluru");
  assert.equal(payload.state, "Karnataka");
  assert.equal(payload.locality, "Indiranagar");
});

test("does not accept map coordinates outside India", async () => {
  const response = await fetch(`${baseUrl}/api/reverse?lat=0&lon=0`);
  assert.equal(response.status, 404);
  assert.match((await response.json()).error, /Indian state and city/);
});

const stateSelect = document.querySelector("#state-select");
const citySelect = document.querySelector("#city-select");
const localityInput = document.querySelector("#locality-input");
const localitySuggestions = document.querySelector("#locality-suggestions");
const mapSection = document.querySelector("#map-section");
const mapAddress = document.querySelector("#map-address");
const nearbyRadius = document.querySelector("#nearby-radius");
const nearbyStatus = document.querySelector("#nearby-status");
const nearbyList = document.querySelector("#nearby-list");
const categoryFilters = [...document.querySelectorAll(".category-filter")];
const manualForm = document.querySelector("#manual-form");
const saveButton = document.querySelector("#save-button");
const locateButton = document.querySelector("#locate-button");
const statusMessage = document.querySelector("#status-message");
const welcomeDialog = document.querySelector("#welcome-dialog");
const locationResult = document.querySelector("#location-result");
const resultTitle = document.querySelector("#result-title");
const resultAddress = document.querySelector("#result-address");

let searchTimer;
let searchController;
let selectedLocality = null;
let lookupInProgress = false;
let locationRequestId = 0;
let cityRequestId = 0;
let cityMapRequestId = 0;
let mapSelectionRequestId = 0;
let locationMap;
let locationMarker;
let nearbyLayer;
let nearbyMarkers = new Map();
let nearbyPlaces = [];
let nearbyController;
let nearbyRequestId = 0;
let selectedNearbyCategory = "all";
let selectedMapLocation = null;

function setStatus(message, kind = "") {
  statusMessage.textContent = message;
  if (kind) {
    statusMessage.dataset.kind = kind;
  } else {
    delete statusMessage.dataset.kind;
  }
}

async function requestJson(url, options = {}) {
  const response = await fetch(url, options);
  const result = await response.json();
  if (!response.ok) {
    throw new Error(result.error || "Request failed. Please try again.");
  }
  return result;
}

function setOptions(select, values, placeholder) {
  select.replaceChildren(new Option(placeholder, ""));
  for (const value of values) {
    select.add(new Option(value, value));
  }
}

function initializeMap() {
  mapSection.hidden = false;
  if (!window.L) {
    mapAddress.textContent = "The map could not load. Check your internet connection.";
    return false;
  }
  if (!locationMap) {
    const indiaBounds = [[6.5, 68], [37.6, 97.5]];
    locationMap = window.L.map("location-map", {
      maxBounds: indiaBounds,
      maxBoundsViscosity: 1,
      minZoom: 4,
      maxZoom: 19,
      scrollWheelZoom: false,
    }).setView([22.5, 79], 4);
    window.L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      attribution: "&copy; OpenStreetMap contributors",
      maxZoom: 19,
    }).addTo(locationMap);
    nearbyLayer = window.L.layerGroup().addTo(locationMap);
    locationMap.on("click", ({ latlng }) => {
      selectMapPoint(latlng);
    });
  }
  requestAnimationFrame(() => locationMap.invalidateSize());
  return true;
}

function moveMapMarker(latitude, longitude, zoom) {
  if (!initializeMap()) return false;
  if (!locationMarker) {
    locationMarker = window.L.marker([latitude, longitude], { draggable: true }).addTo(locationMap);
    locationMarker.on("dragend", () => selectMapPoint(locationMarker.getLatLng()));
  } else {
    locationMarker.setLatLng([latitude, longitude]);
  }
  locationMap.setView([latitude, longitude], zoom);
  return true;
}

function clearNearby(message) {
  nearbyRequestId += 1;
  if (nearbyController) nearbyController.abort();
  nearbyPlaces = [];
  nearbyMarkers.clear();
  if (nearbyLayer) nearbyLayer.clearLayers();
  nearbyList.replaceChildren();
  nearbyStatus.textContent = message;
}

function visibleNearbyPlaces() {
  return selectedNearbyCategory === "all"
    ? nearbyPlaces
    : nearbyPlaces.filter((place) => place.category === selectedNearbyCategory);
}

function formatDistance(distanceMeters) {
  return distanceMeters < 1000
    ? `${Math.max(10, Math.round(distanceMeters / 10) * 10)} m`
    : `${(distanceMeters / 1000).toFixed(1)} km`;
}

function renderNearbyPlaces() {
  if (nearbyLayer) nearbyLayer.clearLayers();
  nearbyMarkers.clear();
  nearbyList.replaceChildren();

  const places = visibleNearbyPlaces();
  if (nearbyPlaces.length && !places.length) {
    const categoryName = categoryFilters.find(
      (filter) => filter.dataset.category === selectedNearbyCategory,
    )?.textContent?.toLowerCase() || "places";
    nearbyStatus.textContent = `No ${categoryName} found within this radius.`;
    return;
  }

  const colors = {
    shops: "#3d7354",
    food: "#b77539",
    health: "#b34e4e",
    services: "#506a9b",
  };
  const symbols = { shops: "S", food: "F", health: "+", services: "i" };

  for (const place of places) {
    const marker = window.L.circleMarker([place.latitude, place.longitude], {
      bubblingMouseEvents: false,
      color: "#ffffff",
      fillColor: colors[place.category],
      fillOpacity: 1,
      radius: 8,
      weight: 2,
    }).addTo(nearbyLayer);
    const popup = document.createElement("div");
    const popupName = document.createElement("strong");
    const popupCategory = document.createElement("div");
    popupName.textContent = place.name;
    popupCategory.textContent = `${place.categoryLabel} · ${formatDistance(place.distanceMeters)}`;
    popup.append(popupName, popupCategory);
    marker.bindPopup(popup);
    nearbyMarkers.set(place.id, marker);

    const button = document.createElement("button");
    button.className = "place-result";
    button.type = "button";
    const symbol = document.createElement("span");
    symbol.className = "place-symbol";
    symbol.dataset.category = place.category;
    symbol.textContent = symbols[place.category];
    const copy = document.createElement("span");
    copy.className = "place-copy";
    const name = document.createElement("strong");
    name.textContent = place.name;
    const category = document.createElement("small");
    category.textContent = place.categoryLabel;
    copy.append(name, category);
    const distance = document.createElement("span");
    distance.className = "place-distance";
    distance.textContent = formatDistance(place.distanceMeters);
    button.append(symbol, copy, distance);
    button.addEventListener("click", () => {
      locationMap.setView([place.latitude, place.longitude], Math.max(locationMap.getZoom(), 16));
      nearbyMarkers.get(place.id)?.openPopup();
    });
    nearbyList.append(button);
  }

  const radiusKm = Number(nearbyRadius.value) / 1000;
  if (!places.length) {
    nearbyStatus.textContent = `No places listed in OpenStreetMap within ${radiusKm} km.`;
  } else {
    nearbyStatus.textContent = `${places.length} nearby places within ${radiusKm} km. Select one to view it on the map.`;
  }
}

async function loadNearbyPlaces(latitude, longitude) {
  const requestId = ++nearbyRequestId;
  if (nearbyController) nearbyController.abort();
  nearbyController = new AbortController();
  nearbyPlaces = [];
  nearbyMarkers.clear();
  if (nearbyLayer) nearbyLayer.clearLayers();
  nearbyList.replaceChildren();

  const radius = Number(nearbyRadius.value);
  nearbyStatus.textContent = `Searching for places within ${radius / 1000} km...`;
  const params = new URLSearchParams({
    lat: String(latitude),
    lon: String(longitude),
    radius: String(radius),
  });

  try {
    const result = await requestJson(`/api/nearby?${params}`, {
      signal: nearbyController.signal,
    });
    if (requestId !== nearbyRequestId) return;
    nearbyPlaces = result.places;
    renderNearbyPlaces();
  } catch (error) {
    if (requestId !== nearbyRequestId || error.name === "AbortError") return;
    nearbyStatus.textContent = error.message;
  }
}

function hideMap() {
  cityMapRequestId += 1;
  mapSelectionRequestId += 1;
  mapSection.hidden = true;
  selectedMapLocation = null;
  clearNearby("Choose a location to see nearby places.");
}

async function centerMapOnCity(state, city) {
  const requestId = ++cityMapRequestId;
  selectedMapLocation = null;
  if (locationMarker) {
    locationMap.removeLayer(locationMarker);
    locationMarker = null;
  }
  if (!initializeMap()) return;
  mapAddress.textContent = `Finding ${city} on the map...`;
  clearNearby(`Finding places near ${city}...`);

  try {
    const result = await requestJson(
      `/api/geocode?state=${encodeURIComponent(state)}&city=${encodeURIComponent(city)}`,
    );
    if (requestId !== cityMapRequestId) return;
    selectedMapLocation = {
      latitude: result.latitude,
      longitude: result.longitude,
      address: result.address,
    };
    moveMapMarker(result.latitude, result.longitude, 12);
    mapAddress.textContent = `${result.address}. Drag the pin or click the map to refine it.`;
    loadNearbyPlaces(result.latitude, result.longitude);
  } catch (error) {
    if (requestId === cityMapRequestId) {
      mapAddress.textContent = error.message;
      setStatus(error.message, "error");
    }
  }
}

async function selectMapPoint(coordinates) {
  const requestId = ++mapSelectionRequestId;
  cityMapRequestId += 1;
  const previousLocation = selectedMapLocation;
  const latitude = coordinates.lat;
  const longitude = coordinates.lng;
  moveMapMarker(latitude, longitude, Math.max(locationMap.getZoom(), 14));
  mapAddress.textContent = "Finding the address for this pin...";
  clearNearby("Finding places near this pin...");
  setStatus("Looking up the selected map location...");

  try {
    const result = await requestJson(
      `/api/reverse?lat=${encodeURIComponent(latitude)}&lon=${encodeURIComponent(longitude)}`,
    );
    if (requestId !== mapSelectionRequestId) return;
    const matchingState = [...stateSelect.options].find(
      (option) => option.value.toLowerCase() === result.state.toLowerCase(),
    );
    if (!matchingState) {
      throw new Error("This map location could not be matched to an Indian state.");
    }

    if (stateSelect.value !== matchingState.value || citySelect.value !== result.city) {
      stateSelect.value = matchingState.value;
      await loadCities(matchingState.value, result.city);
    }
    if (requestId !== mapSelectionRequestId) return;

    localityInput.disabled = false;
    localityInput.value = result.locality || "";
    selectedLocality = {
      name: result.locality || "Map pin",
      address: result.address,
      latitude,
      longitude,
    };
    selectedMapLocation = { latitude, longitude, address: result.address };
    mapAddress.textContent = result.address;
    updateSaveButton();
    showLocation({ ...result, locality: result.locality || "Map pin" }, "map");
    loadNearbyPlaces(latitude, longitude);
  } catch (error) {
    if (requestId !== mapSelectionRequestId) return;
    if (previousLocation) {
      moveMapMarker(previousLocation.latitude, previousLocation.longitude, locationMap.getZoom());
    }
    mapAddress.textContent = error.message;
    setStatus(error.message, "error");
  }
}

async function loadStates() {
  try {
    const { states } = await requestJson("/api/states");
    setOptions(stateSelect, states, "Select a state");
  } catch (error) {
    setStatus(error.message, "error");
  }
}

async function loadCities(state, preferredCity = "") {
  const requestId = ++cityRequestId;
  citySelect.disabled = true;
  setOptions(citySelect, [], "Loading cities...");
  localityInput.disabled = true;
  localityInput.value = "";
  selectedLocality = null;
  localitySuggestions.hidden = true;
  updateSaveButton();
  setStatus("Loading cities for this state...");

  try {
    const result = await requestJson(`/api/cities?state=${encodeURIComponent(state)}`);
    if (requestId !== cityRequestId) return;
    const cities = result.cities
      .filter((city) => typeof city === "string" && city.trim())
      .map((city) => city.trim());
    if (!cities.length) {
      throw new Error("No cities were found for this state. Try another state or use GPS.");
    }
    if (preferredCity && !cities.some((city) => city.toLowerCase() === preferredCity.toLowerCase())) {
      cities.unshift(preferredCity);
    }
    setOptions(citySelect, [...new Set(cities)], "Select a city");
    citySelect.disabled = false;
    if (preferredCity) {
      citySelect.value = preferredCity;
      if (!citySelect.value) {
        citySelect.add(new Option(preferredCity, preferredCity, true, true));
      }
      localityInput.disabled = false;
      localityInput.placeholder = "e.g. Indiranagar, Bandra West...";
    }
    setStatus(preferredCity ? "City selected. You can add an area." : "");
  } catch (error) {
    if (requestId !== cityRequestId) return;
    setOptions(citySelect, [], "Could not load cities");
    setStatus(error.message, "error");
  }
  if (requestId === cityRequestId) updateSaveButton();
}

function updateSaveButton() {
  saveButton.disabled = lookupInProgress || !stateSelect.value || !citySelect.value;
}

function formatTitle(city, state, locality) {
  return [locality, city, state].filter(Boolean).join(", ");
}

function showLocation({ state, city, locality = "", address = "" }, method) {
  const selectedAddress = address || formatTitle(city, state, locality);
  locationResult.hidden = false;
  resultTitle.textContent = formatTitle(city, state, locality);
  resultAddress.textContent = selectedAddress;
  setStatus(
    method === "gps"
      ? "Current location found."
      : method === "map"
        ? "Map pin selected."
        : "Your location is set.",
    "success",
  );
  if (welcomeDialog.open) {
    welcomeDialog.close();
  }
}

function findCurrentLocation() {
  if (!navigator.geolocation) {
    setStatus("GPS is not available in this browser. Choose your location manually below.", "error");
    return;
  }
  if (lookupInProgress) return;

  const requestId = ++locationRequestId;
  lookupInProgress = true;
  locateButton.disabled = true;
  document.querySelector("#dialog-locate").disabled = true;
  locateButton.textContent = "Finding your location...";
  setStatus("Waiting for location permission...");

  navigator.geolocation.getCurrentPosition(
    async ({ coords }) => {
      if (requestId !== locationRequestId) return;
      setStatus("Location found. Looking up your address...");
      try {
        const result = await requestJson(
          `/api/reverse?lat=${encodeURIComponent(coords.latitude)}&lon=${encodeURIComponent(coords.longitude)}`,
        );
        if (requestId !== locationRequestId) return;
        const matchingState = [...stateSelect.options].find(
          (option) => option.value.toLowerCase() === result.state.toLowerCase(),
        );
        if (!matchingState) {
          throw new Error("Your location was found, but its state was not recognized. Choose it manually.");
        }
        stateSelect.value = matchingState.value;
        await loadCities(matchingState.value, result.city);
        if (requestId !== locationRequestId) return;
        if (citySelect.value) {
          localityInput.value = result.locality || "";
          selectedLocality = result.locality
            ? {
                name: result.locality,
                address: result.address,
                latitude: coords.latitude,
                longitude: coords.longitude,
              }
            : null;
          selectedMapLocation = {
            latitude: coords.latitude,
            longitude: coords.longitude,
            address: result.address,
          };
          moveMapMarker(coords.latitude, coords.longitude, 16);
          mapAddress.textContent = result.address;
          loadNearbyPlaces(coords.latitude, coords.longitude);
          updateSaveButton();
          showLocation(
            {
              ...result,
              state: matchingState.value,
              latitude: coords.latitude,
              longitude: coords.longitude,
            },
            "gps",
          );
        }
      } catch (error) {
        if (requestId === locationRequestId) {
          setStatus(`${error.message} You can choose your location manually below.`, "error");
          welcomeDialog.close();
        }
      } finally {
        if (requestId === locationRequestId) {
          lookupInProgress = false;
          locateButton.disabled = false;
          document.querySelector("#dialog-locate").disabled = false;
          locateButton.innerHTML = "<span>⌖</span> Use current location";
          updateSaveButton();
        }
      }
    },
    (error) => {
      if (requestId !== locationRequestId) return;
      const message =
        error.code === 1
          ? "Location permission was denied. Allow it in your browser settings or choose manually."
          : error.code === 2
            ? "Your location could not be found. Check your GPS or choose manually."
            : "The location request timed out. Try again or choose manually.";
      setStatus(message, "error");
      welcomeDialog.close();
      lookupInProgress = false;
      locateButton.disabled = false;
      document.querySelector("#dialog-locate").disabled = false;
      locateButton.innerHTML = "<span>⌖</span> Use current location";
      updateSaveButton();
    },
    { enableHighAccuracy: true, timeout: 12000, maximumAge: 60000 },
  );
}

function cancelLocationLookup() {
  if (!lookupInProgress) return;
  locationRequestId += 1;
  lookupInProgress = false;
  locateButton.disabled = false;
  document.querySelector("#dialog-locate").disabled = false;
  locateButton.innerHTML = "<span>⌖</span> Use current location";
  updateSaveButton();
}

function renderSuggestions(localities) {
  localitySuggestions.replaceChildren();
  if (!localities.length) {
    const empty = document.createElement("div");
    empty.className = "suggestion";
    empty.textContent = "No matching areas found. You can still enter your area manually.";
    localitySuggestions.append(empty);
    localitySuggestions.hidden = false;
    return;
  }

  for (const locality of localities) {
    const button = document.createElement("button");
    button.className = "suggestion";
    button.type = "button";
    button.setAttribute("role", "option");
    const name = document.createElement("strong");
    name.textContent = locality.name;
    const address = document.createElement("small");
    address.textContent = locality.address;
    button.append(name, address);
    button.addEventListener("click", () => {
      selectedLocality = locality;
      localityInput.value = locality.name;
      localitySuggestions.hidden = true;
      if (Number.isFinite(locality.latitude) && Number.isFinite(locality.longitude)) {
        cityMapRequestId += 1;
        selectedMapLocation = {
          latitude: locality.latitude,
          longitude: locality.longitude,
          address: locality.address,
        };
        moveMapMarker(locality.latitude, locality.longitude, 15);
        mapAddress.textContent = locality.address;
        loadNearbyPlaces(locality.latitude, locality.longitude);
      }
      setStatus("Area selected.", "success");
      updateSaveButton();
    });
    localitySuggestions.append(button);
  }
  localitySuggestions.hidden = false;
}

async function searchLocalities(query, signal) {
  const params = new URLSearchParams({
    state: stateSelect.value,
    city: citySelect.value,
    q: query,
  });
  const result = await requestJson(`/api/localities?${params}`);
  if (!signal.aborted) {
    renderSuggestions(result.localities);
    setStatus(
      result.localities.length
        ? "Choose a suggestion or enter your area manually."
        : "No matching areas found.",
    );
  }
}

stateSelect.addEventListener("change", () => {
  cancelLocationLookup();
  hideMap();
  locationResult.hidden = true;
  selectedLocality = null;
  citySelect.value = "";
  localityInput.value = "";
  if (stateSelect.value) {
    loadCities(stateSelect.value);
  } else {
    citySelect.disabled = true;
    setOptions(citySelect, [], "Select a state first");
    localityInput.disabled = true;
    updateSaveButton();
  }
});

citySelect.addEventListener("change", () => {
  cancelLocationLookup();
  locationResult.hidden = true;
  localityInput.value = "";
  selectedLocality = null;
  localitySuggestions.hidden = true;
  localityInput.disabled = !citySelect.value;
  setStatus(citySelect.value ? "Enter an area, or set the location to this city." : "");
  if (citySelect.value) {
    centerMapOnCity(stateSelect.value, citySelect.value);
  } else {
    hideMap();
  }
  updateSaveButton();
});

nearbyRadius.addEventListener("change", () => {
  if (selectedMapLocation) {
    loadNearbyPlaces(selectedMapLocation.latitude, selectedMapLocation.longitude);
  }
});

for (const filter of categoryFilters) {
  filter.addEventListener("click", () => {
    selectedNearbyCategory = filter.dataset.category;
    for (const button of categoryFilters) {
      const active = button === filter;
      button.classList.toggle("is-active", active);
      button.setAttribute("aria-pressed", String(active));
    }
    renderNearbyPlaces();
  });
}

localityInput.addEventListener("input", () => {
  cancelLocationLookup();
  locationResult.hidden = true;
  selectedLocality = null;
  updateSaveButton();
  if (searchTimer) clearTimeout(searchTimer);
  if (searchController) searchController.abort();

  const query = localityInput.value.trim();
  if (query.length < 2 || !stateSelect.value || !citySelect.value) {
    localitySuggestions.hidden = true;
    setStatus("");
    return;
  }

  setStatus("Searching nearby areas...");
  searchTimer = setTimeout(() => {
    searchController = new AbortController();
    searchLocalities(query, searchController.signal).catch((error) => {
      if (error.name !== "AbortError") {
        localitySuggestions.hidden = true;
        setStatus(error.message, "error");
      }
    });
  }, 450);
});

localityInput.addEventListener("keydown", (event) => {
  if (event.key === "Escape") localitySuggestions.hidden = true;
});

document.addEventListener("click", (event) => {
  if (!localitySuggestions.contains(event.target) && event.target !== localityInput) {
    localitySuggestions.hidden = true;
  }
});

manualForm.addEventListener("submit", (event) => {
  event.preventDefault();
  if (!stateSelect.value || !citySelect.value) return;
  const typedLocality = localityInput.value.trim();
  if (typedLocality && !selectedLocality) {
    selectedLocality = { name: typedLocality, address: "" };
  }
  showLocation({
    state: stateSelect.value,
    city: citySelect.value,
    locality: selectedLocality?.name || "",
    address: selectedLocality?.address || "",
    latitude: selectedLocality?.latitude,
    longitude: selectedLocality?.longitude,
  }, "manual");
  localitySuggestions.hidden = true;
});

locateButton.addEventListener("click", findCurrentLocation);
document.querySelector("#dialog-locate").addEventListener("click", findCurrentLocation);
document.querySelector("#dialog-skip").addEventListener("click", () => welcomeDialog.close());
document.querySelector("#edit-location").addEventListener("click", () => {
  locationResult.hidden = true;
  stateSelect.focus();
});

loadStates();
if (typeof welcomeDialog.showModal === "function") {
  welcomeDialog.showModal();
}

export const SUPPORTED_CITIES = [
  "Bengaluru",
  "Mumbai",
  "Delhi",
  "Hyderabad",
  "Chennai",
  "Pune",
] as const;

export type SupportedCity = (typeof SUPPORTED_CITIES)[number];

export interface CityCentre {
  city: SupportedCity;
  lat: number;
  lng: number;
  addressLine: string;
}

/**
 * City-centre coordinates aligned with the seeded dataset centroids
 * so Haversine travel times are realistic for every city.
 */
export const CITY_CENTRES: Record<SupportedCity, CityCentre> = {
  Bengaluru: {
    city: "Bengaluru",
    lat: 12.96801,
    lng: 77.5871,
    addressLine: "MG Road City Centre, Bengaluru",
  },
  Mumbai: {
    city: "Mumbai",
    lat: 19.05897,
    lng: 72.87822,
    addressLine: "Bandra Kurla Complex City Centre, Mumbai",
  },
  Delhi: {
    city: "Delhi",
    lat: 28.62248,
    lng: 77.21457,
    addressLine: "Connaught Place City Centre, Delhi",
  },
  Hyderabad: {
    city: "Hyderabad",
    lat: 17.38923,
    lng: 78.48036,
    addressLine: "Banjara Hills City Centre, Hyderabad",
  },
  Chennai: {
    city: "Chennai",
    lat: 13.06893,
    lng: 80.27467,
    addressLine: "Anna Salai City Centre, Chennai",
  },
  Pune: {
    city: "Pune",
    lat: 18.51159,
    lng: 73.87447,
    addressLine: "Shivajinagar City Centre, Pune",
  },
};

const EARTH_RADIUS_KM = 6371;
const DEFAULT_TRAVEL_SPEED_KMH = 24;
const MIN_TRAVEL_MINUTES = 4;

export function haversineDistanceKm(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return EARTH_RADIUS_KM * c;
}

export function getTravelSpeedKmh(): number {
  const raw = Number(process.env.TRAVEL_SPEED_KMH);
  return Number.isFinite(raw) && raw > 0 ? raw : DEFAULT_TRAVEL_SPEED_KMH;
}

/**
 * Computes delivery travel minutes from Haversine distance at documented speed
 * (default 24 km/h urban courier average, minimum 4 minutes dispatch/handoff).
 */
export function calculateTravelMinutes(
  fromLat: number,
  fromLng: number,
  toLat: number,
  toLng: number
): number {
  const distanceKm = haversineDistanceKm(fromLat, fromLng, toLat, toLng);
  const speedKmh = getTravelSpeedKmh();
  const rawMinutes = (distanceKm / speedKmh) * 60;
  return Math.max(MIN_TRAVEL_MINUTES, Math.round(rawMinutes));
}

export function calculateEtaMinutes(
  maxPrepMinutes: number,
  restaurantLat: number,
  restaurantLng: number,
  userLat: number,
  userLng: number
): number {
  const travel = calculateTravelMinutes(
    restaurantLat,
    restaurantLng,
    userLat,
    userLng
  );
  return Math.max(1, Math.round(maxPrepMinutes)) + travel;
}

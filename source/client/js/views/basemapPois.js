// Businesses and landmarks that come with the basemap (OpenStreetMap data via
// OpenMapTiles), so they can be tapped like on Google Maps and pinned in one step.

// The basemap style's point-of-interest layers, by rank (most important first)
export const POI_LAYERS = ['poi_r1', 'poi_r7', 'poi_r20', 'poi_transit'];

// The style only shows POIs from zoom 15-17; show each rank one level earlier
const EARLIER = { poi_r1: 14, poi_r7: 15, poi_r20: 16 };

export function showPoisEarlier(map) {
  for (const [id, minzoom] of Object.entries(EARLIER)) {
    if (map.getLayer(id)) map.setLayerZoomRange(id, minzoom, 24);
  }
}

// OpenMapTiles class/subclass → Pinty category
const CATEGORY_BY_CLASS = {
  food: ['restaurant', 'fast_food', 'food_court', 'ice_cream', 'bakery', 'deli', 'bar', 'pub', 'beer', 'biergarten', 'confectionery'],
  cafe: ['cafe', 'coffee', 'tea'],
  study: ['library', 'college', 'school', 'university', 'kindergarten'],
  outdoor: ['park', 'garden', 'sports_centre', 'playground', 'pitch', 'sports', 'stadium', 'swimming', 'golf', 'campsite', 'attraction',
    'viewpoint', 'beach', 'zoo', 'theme_park', 'picnic_site', 'nature_reserve'],
  shopping: ['shop', 'grocery', 'supermarket', 'convenience', 'clothing_store', 'mall', 'department_store', 'marketplace',
    'alcohol_shop', 'books', 'florist', 'furniture', 'jewelry', 'shoes', 'gift', 'mobile_phone', 'electronics', 'hairdresser',
    'cosmetics', 'chemist', 'pharmacy', 'optician', 'bicycle', 'car', 'hardware', 'stationery', 'toys', 'music'],
};

// The subclass is more specific (a "books" shop has class "library"), so it wins
function categoryFor(cls, subclass) {
  for (const key of [subclass, cls]) {
    const match = Object.entries(CATEGORY_BY_CLASS).find(([, keys]) => keys.includes(key));
    if (match) return match[0];
  }
  return 'other';
}

const humanize = (value) => String(value || '').replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase());

// What to show for a tapped POI, and what to prefill when pinning it
export function poiInfo(feature) {
  const p = feature.properties || {};
  const name = String(p.name || p['name:latin'] || p.name_en || '').trim();
  const english = String(p['name:en'] || p.name_en || '').trim();
  return {
    name,
    // Hong Kong names often already include the English one ("商務印書館 The Commercial Press")
    altName: english && !name.includes(english) ? english : '',
    kind: humanize(p.subclass && p.subclass !== p.class ? p.subclass : p.class),
    category: categoryFor(p.class, p.subclass),
    lngLat: { lng: feature.geometry.coordinates[0], lat: feature.geometry.coordinates[1] },
    // Stable OpenStreetMap id: links this shop across everyone's maps for public averages
    osmId: Number.isSafeInteger(feature.id) && feature.id > 0 ? feature.id : null,
  };
}
